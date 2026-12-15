import http from 'node:http';
import { passkeyAction, passkeySite } from './passkeys.js';
import { fundSuggestions, sinaIndustries } from './marketSuggestions.js';
import { fetchNewsExcerpt } from './newsExcerpt.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { URL } from 'node:url';
import { pathToFileURL } from 'node:url';
import { withMysqlConnection } from './databaseConnection.js';
import { getDatabaseSetupStatus, initializeDatabaseProvider } from './databaseProvider.js';
import { getRelationalDatabaseStatus, migrateRelationalDatabase } from './relationalDatabase.js';
import { createMysqlSqlExport, createSqliteDatabaseExport } from './sqlDatabaseExport.js';
import {
  getRelationalBootstrap,
  getRelationalDataStatus,
  resetRelationalData,
  replaceRelationalData
} from './relationalDataRepository.js';
import {
  MARKET_HISTORY_CACHE_TTL_MS,
  readMarketHistoryCache,
  writeMarketHistoryCache
} from './marketHistoryCache.js';
import {
  authenticateSession,
  changePassword,
  discardPasswordResetToken,
  getAuthStatus,
  getUserSessions,
  loginUser,
  logoutSession,
  normalizeClientIp,
  registerUser,
  requestPasswordReset,
  resetPasswordWithToken,
  revokeOtherSessions,
  revokeUserSession,
  updateUserProfile,
  verifyCurrentPassword
} from './authService.js';
import { isPasswordResetEmailConfigured, sendPasswordResetEmail } from './emailService.js';

const DEFAULT_PORT = 8787;
const DEFAULT_HOST = '127.0.0.1';
const MAX_BODY_BYTES = Number(process.env.LEDGERFLOW_MAX_BODY_BYTES || 50 * 1024 * 1024);
const API_TOKEN = String(process.env.LEDGERFLOW_API_TOKEN || '').trim();
const GLOBAL_TREND_CACHE_TTL_MS = 30 * 1000;
const MARKET_SNAPSHOT_CACHE_TTL_MS = 3 * 60 * 1000;
const WEBDAV_ALLOWED_HOSTS = String(process.env.LEDGERFLOW_WEBDAV_ALLOWED_HOSTS || '')
  .split(',')
  .map((item) => item.trim().toLowerCase())
  .filter(Boolean);
const WEBDAV_PROXY_METHODS = new Set(['GET', 'PUT', 'DELETE', 'MKCOL', 'MOVE', 'PROPFIND']);
let sqliteDatabaseModulePromise;
const eastmoneyStockQuoteCache = new Map();
const eastmoneyStockSearchCache = new Map();
const globalMarketQuoteCache = new Map();
const globalMarketSectorCache = new Map();
let globalMarketSectorSnapshotCache = null;
const globalMarketHistoryCache = new Map();
const globalMarketTrendCache = new Map();
const eastmoneyMarketProxyCache = new Map();
const eastmoneyMarketSnapshotCache = new Map();

function readMemoryMarketHistory(cache, cacheKey) {
  const entry = cache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(cacheKey);
    return null;
  }
  return entry.value;
}

function writeMemoryMarketHistory(cache, cacheKey, value) {
  cache.set(cacheKey, {
    value,
    expiresAt: Date.now() + MARKET_HISTORY_CACHE_TTL_MS
  });
}

const GLOBAL_MARKET_INDEXES = [
  // extendedSymbol:美股指数本身**没有**盘前/盘后交易,但对应的 ETF 有 —— 盘前/盘后时段
  // 显示该 ETF 的价格(界面上会标注 ETF 代码,避免与指数本身混淆)。
  //
  // 纳斯达克综合(^IXIC)理论上对应 ONEQ,但 Yahoo 的 ONEQ 分时**没有数据**(实测 0 点),
  // 所以这里用追踪纳斯达克 100 的 QQQ 代替 —— 界面上写的就是 QQQ,不会冒充指数本身。
  { id: 'us-dow', market: '美股', name: '道琼斯', symbol: '^DJI', extendedSymbol: 'DIA' },
  { id: 'us-sp500', market: '美股', name: '标普 500', symbol: '^GSPC', extendedSymbol: 'SPY' },
  { id: 'us-nasdaq', market: '美股', name: '纳斯达克', symbol: '^IXIC', extendedSymbol: 'QQQ' },
  {
    id: 'us-nasdaq100',
    market: '美股',
    name: '纳斯达克 100',
    symbol: '^NDX',
    extendedSymbol: 'QQQ'
  },
  { id: 'jp-nikkei', market: '日股', name: '日经 225', symbol: '^N225' },
  { id: 'kr-kospi', market: '韩股', name: '韩国综合', symbol: '^KS11' }
];

// Yahoo's liquid sector ETFs provide a compact, comparable international-sector
// reference. A-share industry and concept classifications remain sourced from
// Eastmoney because those China-specific taxonomies are not available on Yahoo.
/*
 * 故障转移用的代码映射。
 *
 * 全球行情原来只有 Yahoo 一个源,它慢或挂的时候整块就空了 —— 所以按下面的顺序退:
 *   1. Yahoo(主源):数据最全,还带盘前/盘后
 *   2. 东方财富  :实测 20~110ms,覆盖全部 6 个指数(含日经/韩国),但**没有**盘前/盘后
 *   3. 新浪      :只覆盖美股那几个;用 GBK 编码,所以只解析数字、不碰名称
 *
 * 东财与新浪的取价都用 fltt=2 —— 不加这个参数,价格是 ×100 的整数(实测:
 * 道琼斯 4959531 vs 49595.31),缩放错了就是 100 倍的错价。
 */
const EASTMONEY_GLOBAL_SECIDS = {
  'us-dow': '100.DJIA',
  'us-sp500': '100.SPX',
  // 注意:东财的 100.NDX 是「纳斯达克综合」,100.NDX100 才是「纳斯达克100」(实测名称与数值都对得上)
  'us-nasdaq': '100.NDX',
  'us-nasdaq100': '100.NDX100',
  'jp-nikkei': '100.N225',
  'kr-kospi': '100.KS11'
};

/** 新浪只有美股这几个;日经/韩国综指用 int_ 前缀实测拿不到,所以不列。 */
const SINA_GLOBAL_CODES = {
  'us-dow': 'gb_$dji',
  'us-sp500': 'gb_$inx',
  'us-nasdaq': 'gb_$ixic',
  'us-nasdaq100': 'gb_$ndx'
};

const GLOBAL_PROVIDER_TIMEOUT_MS = 4000;

/** 东方财富:单只指数取价(批量接口对指数不给价格字段,实测)。 */
async function fetchEastmoneyGlobalQuote(index, signal) {
  const secid = EASTMONEY_GLOBAL_SECIDS[index.id];
  if (!secid) return null;
  try {
    const response = await fetch(
      `https://push2.eastmoney.com/api/qt/stock/get?secid=${secid}&fields=f43,f57,f58,f60,f169,f170&fltt=2&invt=2&_=1`,
      {
        headers: {
          Referer: 'https://quote.eastmoney.com/',
          'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
        },
        signal
      }
    );
    if (!response.ok) return null;
    const quote = (await response.json())?.data;
    if (!quote) return null;
    const value = Number(quote.f43);
    const previousClose = Number(quote.f60);
    if (!Number.isFinite(value) || value <= 0) return null;
    const change = Number(quote.f169);
    const changePercent = Number(quote.f170);
    return {
      id: index.id,
      market: index.market,
      name: index.name,
      symbol: index.symbol,
      value,
      change: Number.isFinite(change)
        ? change
        : Number.isFinite(previousClose)
          ? value - previousClose
          : null,
      changePercent: Number.isFinite(changePercent)
        ? changePercent
        : Number.isFinite(previousClose) && previousClose !== 0
          ? ((value - previousClose) / previousClose) * 100
          : null,
      high: null,
      low: null,
      previousClose: Number.isFinite(previousClose) ? previousClose : null,
      updatedAt: new Date().toISOString(),
      source: '东方财富'
    };
  } catch {
    return null;
  }
}

/**
 * 新浪:一次请求拿多只(`list=gb_$dji,gb_$inx`),响应是 GBK 文本。
 * 只按逗号切数字字段,不解析名称 —— 名称是 GBK,按 UTF-8 读会成乱码。
 * 字段顺序:名称,最新价,涨跌幅%,时间,涨跌额,昨收,...
 */
async function fetchSinaGlobalQuotes(indices, signal) {
  const wanted = indices.filter((index) => SINA_GLOBAL_CODES[index.id]);
  if (wanted.length === 0) return [];
  try {
    const response = await fetch(
      `https://hq.sinajs.cn/list=${wanted.map((index) => SINA_GLOBAL_CODES[index.id]).join(',')}`,
      {
        headers: {
          Referer: 'https://finance.sina.com.cn/',
          'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
        },
        signal
      }
    );
    if (!response.ok) return [];
    const body = await response.text();
    const byCode = new Map();
    for (const line of body.split(/\r?\n/)) {
      const key = (line.match(/hq_str_([a-z0-9_$]+)=/) || [])[1];
      const fields = (line.split('"')[1] || '').split(',');
      if (key) byCode.set(key, fields);
    }
    return wanted.flatMap((index) => {
      const fields = byCode.get(SINA_GLOBAL_CODES[index.id]);
      if (!fields) return [];
      const value = Number(fields[1]);
      const changePercent = Number(fields[2]);
      const change = Number(fields[4]);
      const previousClose = Number(fields[5]);
      if (!Number.isFinite(value) || value <= 0) return [];
      return [
        {
          id: index.id,
          market: index.market,
          name: index.name,
          symbol: index.symbol,
          value,
          change: Number.isFinite(change) ? change : null,
          changePercent: Number.isFinite(changePercent) ? changePercent : null,
          high: null,
          low: null,
          previousClose: Number.isFinite(previousClose) ? previousClose : null,
          updatedAt: new Date().toISOString(),
          source: '新浪财经'
        }
      ];
    });
  } catch {
    return [];
  }
}

const GLOBAL_MARKET_SECTORS = [
  { id: 'us-technology', market: '美股行业', name: '科技', symbol: 'XLK' },
  { id: 'us-communication', market: '美股行业', name: '通信服务', symbol: 'XLC' },
  { id: 'us-consumer-discretionary', market: '美股行业', name: '可选消费', symbol: 'XLY' },
  { id: 'us-consumer-staples', market: '美股行业', name: '必选消费', symbol: 'XLP' },
  { id: 'us-health-care', market: '美股行业', name: '医疗保健', symbol: 'XLV' },
  { id: 'us-financials', market: '美股行业', name: '金融', symbol: 'XLF' },
  { id: 'us-industrials', market: '美股行业', name: '工业', symbol: 'XLI' },
  { id: 'us-materials', market: '美股行业', name: '原材料', symbol: 'XLB' },
  { id: 'us-energy', market: '美股行业', name: '能源', symbol: 'XLE' },
  { id: 'us-utilities', market: '美股行业', name: '公用事业', symbol: 'XLU' },
  { id: 'us-real-estate', market: '美股行业', name: '房地产', symbol: 'XLRE' }
];

async function getSqliteDatabaseModule() {
  sqliteDatabaseModulePromise ||= import('./sqliteDatabase.js');
  return sqliteDatabaseModulePromise;
}

async function getActiveDatabaseProvider() {
  const setup = await getDatabaseSetupStatus();
  return setup.provider || 'mysql';
}

const SESSION_COOKIE_NAME = 'ledgerflow_session';
const loginFailures = new Map();
const passwordResetRequestLimits = new Map();
const passwordResetSubmitLimits = new Map();

function corsHeaders(req) {
  const requestOrigin = String(req.headers.origin || '').trim();
  const allowedOrigins = String(process.env.LEDGERFLOW_CORS_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const headers = {
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,MKCOL,MOVE,PROPFIND,OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, X-LedgerFlow-Api-Token, X-WebDAV-Endpoint, Depth, Destination, Overwrite'
  };
  if (!requestOrigin || allowedOrigins.length === 0) return headers;
  if (allowedOrigins.includes('*')) {
    return { ...headers, 'Access-Control-Allow-Origin': '*' };
  }
  if (allowedOrigins.includes(requestOrigin)) {
    return {
      ...headers,
      'Access-Control-Allow-Origin': requestOrigin,
      'Access-Control-Allow-Credentials': 'true',
      Vary: 'Origin'
    };
  }
  return { ...headers, Vary: 'Origin' };
}

function jsonResponse(res, status, body, extraHeaders = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    ...(res.ledgerflowCorsHeaders || {}),
    ...extraHeaders
  });
  res.end(text);
}

function sqlExportResponse(res, exportFile, provider) {
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  const filename = `ledgerflow-${timestamp}.${exportFile.extension}`;
  res.writeHead(200, {
    'Content-Type': exportFile.contentType,
    'Content-Length': exportFile.content.length,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'X-LedgerFlow-Database-Provider': provider,
    'Cache-Control': 'no-store',
    ...(res.ledgerflowCorsHeaders || {})
  });
  res.end(exportFile.content);
}

function normalizePath(pathname) {
  return pathname.startsWith('/api/') ? pathname.slice(4) : pathname;
}

function readCookies(req) {
  const source = String(req.headers.cookie || '');
  return Object.fromEntries(
    source
      .split(';')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const separator = item.indexOf('=');
        const key = separator >= 0 ? item.slice(0, separator) : item;
        const value = separator >= 0 ? item.slice(separator + 1) : '';
        try {
          return [key, decodeURIComponent(value)];
        } catch {
          return [key, ''];
        }
      })
  );
}

function readSessionToken(req) {
  return String(readCookies(req)[SESSION_COOKIE_NAME] || '');
}

function secureCookiesEnabled(req) {
  if (process.env.LEDGERFLOW_COOKIE_SECURE === 'true') return true;
  if (process.env.LEDGERFLOW_COOKIE_SECURE === 'false') return false;
  const forwardedProtocol = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwardedProtocol === 'https' || process.env.NODE_ENV === 'production';
}

function sessionCookie(req, token, expiresAt) {
  const expires = new Date(expiresAt);
  const maxAge = Math.max(0, Math.floor((expires.getTime() - Date.now()) / 1000));
  return [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
    `Expires=${expires.toUTCString()}`,
    secureCookiesEnabled(req) ? 'Secure' : ''
  ]
    .filter(Boolean)
    .join('; ');
}

function clearedSessionCookie(req) {
  return [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    secureCookiesEnabled(req) ? 'Secure' : ''
  ]
    .filter(Boolean)
    .join('; ');
}

/**
 * 取这次请求的客户端 IP。
 *
 * 优先级和下面的登录限流保持一致:nginx 注入的 x-real-ip 最可信,其次是
 * X-Forwarded-For 的第一跳(后面几段是各级代理),最后才是 socket 对端地址。
 * 任何一段都先过 normalizeClientIp 校验,畸形/缺失一律返回 null ——
 * 宁可这一条会话没有 IP,也不把不可信的请求头原样写进数据库。
 */
function clientIpFromRequest(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const forwardedFirst = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return (
    normalizeClientIp(req.headers['x-real-ip']) ??
    normalizeClientIp(forwardedFirst) ??
    normalizeClientIp(req.socket?.remoteAddress)
  );
}

function requestClientInfo(req) {
  return { userAgent: req.headers['user-agent'], ip: clientIpFromRequest(req) };
}

function loginRateLimitKey(req, email) {
  const remoteIp = clientIpFromRequest(req) || 'unknown';
  const emailHash = createHash('sha256')
    .update(
      String(email || '')
        .trim()
        .toLowerCase()
    )
    .digest('hex');
  return `${remoteIp}:${emailHash}`;
}

function loginRateLimit(req, email) {
  const key = loginRateLimitKey(req, email);
  const nowMs = Date.now();
  const maxFailures = 8;
  const entry = loginFailures.get(key);
  if (!entry || entry.resetAt <= nowMs) {
    loginFailures.delete(key);
    return { key, blocked: false, retryAfter: 0 };
  }
  return {
    key,
    blocked: entry.failures >= maxFailures,
    retryAfter: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000))
  };
}

function recordLoginFailure(key) {
  const nowMs = Date.now();
  if (loginFailures.size >= 10_000 && !loginFailures.has(key)) {
    for (const [storedKey, entry] of loginFailures) {
      if (entry.resetAt <= nowMs) loginFailures.delete(storedKey);
    }
    while (loginFailures.size >= 10_000) {
      const oldestKey = loginFailures.keys().next().value;
      if (!oldestKey) break;
      loginFailures.delete(oldestKey);
    }
  }
  const current = loginFailures.get(key);
  loginFailures.set(key, {
    failures: current && current.resetAt > nowMs ? current.failures + 1 : 1,
    resetAt: current && current.resetAt > nowMs ? current.resetAt : nowMs + 15 * 60 * 1000
  });
}

function consumeFixedWindowLimit(store, key, limit, windowMs) {
  const nowMs = Date.now();
  const entry = store.get(key);
  if (!entry || entry.resetAt <= nowMs) {
    if (store.size >= 10_000 && !store.has(key)) {
      for (const [storedKey, stored] of store) {
        if (stored.resetAt <= nowMs) store.delete(storedKey);
      }
      while (store.size >= 10_000) {
        const oldestKey = store.keys().next().value;
        if (!oldestKey) break;
        store.delete(oldestKey);
      }
    }
    store.set(key, { attempts: 1, resetAt: nowMs + windowMs });
    return { blocked: false, retryAfter: 0 };
  }

  if (entry.attempts >= limit) {
    return {
      blocked: true,
      retryAfter: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000))
    };
  }

  entry.attempts += 1;
  return { blocked: false, retryAfter: 0 };
}

async function requireUserSession(req, res, provider) {
  const session = await authenticateSession(
    provider,
    readSessionToken(req),
    process.env,
    requestClientInfo(req)
  );
  if (!session) {
    jsonResponse(res, 401, { ok: false, message: '请先登录 LedgerFlow。' });
    return null;
  }
  return session;
}

function normalizeFundCode(value) {
  const code = String(value || '')
    .replace(/\D/g, '')
    .slice(0, 6);
  if (!/^\d{6}$/.test(code)) {
    throw new Error('Fund code must contain exactly six digits.');
  }
  return code;
}

function normalizeStockSecIds(value) {
  const secIds = String(value || '')
    .split(',')
    .map((item) => item.trim())
    // 原来只放行 A 股([01].六位数字),美股(105.AAPL)、港股(116.00700)全被挡在外面 ——
    // 用户加了美股个股却看不到任何行情,根子在这里。东财的 secid 是「市场.代码」,
    // 代码未必是纯数字,所以放宽到这个形状。
    .filter((item) => /^\d+\.[A-Za-z0-9]+$/.test(item));
  const uniqueSecIds = [...new Set(secIds)].slice(0, 32);

  if (uniqueSecIds.length === 0) {
    throw new Error('Stock secids must contain one or more valid security identifiers.');
  }

  return uniqueSecIds;
}

async function getEastmoneyFundRealtimePrimary(code, signal) {
  const headers = {
    Referer: `https://fund.eastmoney.com/${code}.html`,
    'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
  };
  const [profileResponse, netValueResponse] = await Promise.all([
    fetch(`https://fund.eastmoney.com/pingzhongdata/${code}.js`, { headers, signal }),
    fetch(
      `https://api.fund.eastmoney.com/f10/lsjz?fundCode=${code}&pageIndex=1&pageSize=1&startDate=&endDate=`,
      { headers, signal }
    )
  ]);

  if (!profileResponse.ok || !netValueResponse.ok) {
    throw new Error('Eastmoney fund endpoint is unavailable.');
  }

  const [profileScript, netValuePayload] = await Promise.all([
    profileResponse.text(),
    netValueResponse.json()
  ]);
  const readProfileString = (key) => {
    const match = profileScript.match(new RegExp(`var\\s+${key}\\s*=\\s*"([^"]*)"`));
    return match?.[1]?.trim() || '';
  };
  const netValue = netValuePayload?.Data?.LSJZList?.[0];
  const name = readProfileString('fS_name');
  if (!name || !netValue) {
    throw new Error('Eastmoney fund response format is invalid.');
  }

  return {
    fundcode: readProfileString('fS_code') || code,
    name,
    jzrq: String(netValue.FSRQ || ''),
    dwjz: String(netValue.DWJZ || ''),
    gsz: String(netValue.DWJZ || ''),
    gszzl: String(netValue.JZZZL || ''),
    gztime: String(netValue.FSRQ || '')
  };
}

async function getTonghuashunFundRealtime(code, signal) {
  const response = await fetch(`https://fund.10jqka.com.cn/data/client/myfund/${code}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy' },
    signal
  });
  if (!response.ok) {
    throw new Error('Tonghuashun fund endpoint is unavailable.');
  }

  const payload = await response.json();
  const fund = payload?.data?.[0];
  const name = String(fund?.name || '').trim();
  const netValue = String(fund?.net || '').trim();
  if (!name || !netValue) {
    throw new Error('Tonghuashun fund response format is invalid.');
  }

  return {
    fundcode: String(fund?.code || code).trim(),
    name,
    jzrq: String(fund?.enddate || '').trim(),
    dwjz: netValue,
    gsz: netValue,
    gszzl: String(fund?.rate || '').trim(),
    gztime: String(fund?.enddate || '').trim()
  };
}

async function getEastmoneyFundRealtime(code) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    try {
      return await getEastmoneyFundRealtimePrimary(code, controller.signal);
    } catch (primaryError) {
      try {
        return await getTonghuashunFundRealtime(code, controller.signal);
      } catch {
        throw primaryError;
      }
    }
  } finally {
    clearTimeout(timeout);
  }
}

function getTencentStockSymbol(secId) {
  const [market, code] = secId.split('.');
  if (!code) return '';
  if (market === '1') return `sh${code}`;
  return /^(4|8|9)/.test(code) ? `bj${code}` : `sz${code}`;
}

async function getTencentStockQuotes(secIds) {
  const symbols = secIds.map(getTencentStockSymbol).filter(Boolean);
  if (symbols.length === 0) return [];

  const response = await fetch(`https://qt.gtimg.cn/q=${encodeURIComponent(symbols.join(','))}`, {
    headers: {
      Referer: 'https://gu.qq.com/',
      'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
    }
  });
  if (!response.ok) {
    throw new Error('Tencent stock quote endpoint is unavailable.');
  }

  const body = await response.text();
  return body
    .split(';')
    .map((line) => {
      const match = String(line || '')
        .trim()
        .match(/^v_([^=]+)="([\s\S]*)"$/);
      if (!match?.[2]) return null;
      const fields = match[2].split('~');
      const code = String(fields[2] || '').trim();
      const name = String(fields[1] || '').trim();
      const changePercent = Number(fields[32]);
      const secId = secIds.find((item) => item.endsWith(`.${code}`)) || '';
      if (!code || !secId) return null;

      return {
        secId,
        code,
        name: name || code,
        changePercent: Number.isFinite(changePercent) ? changePercent : null
      };
    })
    .filter(Boolean);
}

async function getEastmoneyStockQuotes(secIds) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(
      `https://push2.eastmoney.com/api/qt/ulist.np/get?secids=${encodeURIComponent(
        secIds.join(',')
      )}&fields=f12,f13,f14,f2,f3&fltt=2&invt=2`,
      {
        headers: {
          Referer: 'https://quote.eastmoney.com/',
          'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
        },
        signal: controller.signal
      }
    );

    if (!response.ok) {
      throw new Error('Eastmoney stock quote endpoint is unavailable.');
    }

    const payload = await response.json();
    const quotes = (payload?.data?.diff || []).map((item) => {
      const code = String(item?.f12 || '').trim();
      const market = String(item?.f13 ?? '').trim();
      const value = Number(item?.f3);
      const price = Number(item?.f2);
      return {
        secId: market && code ? `${market}.${code}` : '',
        code,
        name: String(item?.f14 || '').trim() || code,
        // f2 = 最新价。这一路原来只取涨跌幅,所以「持有份额 × 价格」根本没法算 —— 个股自选
        // 只能显示净值(基金才有),于是永远停在「待更新」。
        price: Number.isFinite(price) && price > 0 ? price : null,
        changePercent: Number.isFinite(value) ? value : null
      };
    });
    quotes.forEach((quote) => {
      if (quote.secId) eastmoneyStockQuoteCache.set(quote.secId, quote);
    });
    return quotes;
  } catch (error) {
    try {
      const fallbackQuotes = await getTencentStockQuotes(secIds);
      if (fallbackQuotes.length > 0) {
        fallbackQuotes.forEach((quote) => eastmoneyStockQuoteCache.set(quote.secId, quote));
        return fallbackQuotes;
      }
    } catch {
      // The cache below is the final recovery path for a temporary upstream outage.
    }

    const cachedQuotes = secIds.flatMap((secId) => {
      const quote = eastmoneyStockQuoteCache.get(secId);
      return quote ? [quote] : [];
    });
    if (cachedQuotes.length > 0) return cachedQuotes;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeEastmoneyStockSearchQuery(value) {
  const query = String(value || '')
    .trim()
    .slice(0, 32);
  return query.replace(/\s+/g, ' ');
}

async function getEastmoneyStockSearchResults(query, pageSize) {
  if (!query) return [];

  const cacheKey = `${query}:${pageSize}`;
  const cached = eastmoneyStockSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const upstreamUrl =
    'https://searchapi.eastmoney.com/api/suggest/get?input=' +
    encodeURIComponent(query) +
    '&type=14&token=D43BF722C8E33BBA7C38C4B8B92F62CC&count=' +
    encodeURIComponent(String(pageSize));

  try {
    const response = await fetch(upstreamUrl, {
      headers: {
        Accept: 'application/json,text/plain,*/*',
        Referer: 'https://quote.eastmoney.com/',
        'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Eastmoney stock search endpoint returned HTTP ${response.status}.`);
    }

    const payload = await response.json();
    const results = (payload?.QuotationCodeTable?.Data || [])
      .map((item) => {
        const code = String(item?.Code || '').trim();
        const market = String(item?.MktNum ?? item?.MarketType ?? '').trim();
        return {
          code,
          name: String(item?.Name || '').trim() || code,
          secId: String(item?.QuoteID || (market && code ? `${market}.${code}` : '')).trim(),
          market,
          securityType: String(item?.SecurityType || '').trim(),
          securityTypeName: String(item?.SecurityTypeName || '').trim(),
          pinyin: String(item?.PinYin || '').trim()
        };
      })
      .filter((item) => item.code && item.name && item.secId);

    const value = results.slice(0, pageSize);
    eastmoneyStockSearchCache.set(cacheKey, {
      value,
      expiresAt: Date.now() + 2 * 60 * 1000
    });
    return value;
  } catch (error) {
    if (cached) return cached.value;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeEastmoneyMarketSecIds(value, maxItems = 32) {
  return Array.from(
    new Set(
      String(value || '')
        .split(',')
        .map((item) => item.trim())
        .filter((item) => /^(?:0|1|90)\.[A-Za-z0-9]+$/.test(item))
    )
  ).slice(0, maxItems);
}

function normalizeEastmoneyThemeCodes(value) {
  return Array.from(
    new Set(
      String(value || '')
        .split(',')
        .map((item) => item.trim().toUpperCase())
        .filter((item) => /^BK\d{4}$/.test(item))
    )
  ).slice(0, 24);
}

function normalizeEastmoneyBoardCode(value) {
  const code = String(value || '')
    .trim()
    .toUpperCase();
  return /^BK\d{4}$/.test(code) ? code : '';
}

const EASTMONEY_HISTORY_RANGE_DAYS = {
  '1w': 7,
  '1m': 31,
  '3m': 93,
  '6m': 186,
  '1y': 366,
  '3y': 1098
};

function formatEastmoneyHistoryDate(date) {
  return date.toISOString().slice(0, 10).replaceAll('-', '');
}

function normalizeEastmoneyHistoryDate(value) {
  const normalized = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return '';
  const date = new Date(`${normalized}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== normalized) return '';
  return normalized.replaceAll('-', '');
}

function resolveEastmoneyHistoryDates(searchParams) {
  const requestedEnd = normalizeEastmoneyHistoryDate(searchParams.get('end'));
  const endDate = requestedEnd
    ? new Date(
        `${requestedEnd.slice(0, 4)}-${requestedEnd.slice(4, 6)}-${requestedEnd.slice(6)}T00:00:00.000Z`
      )
    : new Date();
  const requestedStart = normalizeEastmoneyHistoryDate(searchParams.get('start'));
  const range = String(searchParams.get('range') || '1y').trim();
  const days = EASTMONEY_HISTORY_RANGE_DAYS[range] || EASTMONEY_HISTORY_RANGE_DAYS['1y'];
  const startDate = requestedStart
    ? new Date(
        `${requestedStart.slice(0, 4)}-${requestedStart.slice(4, 6)}-${requestedStart.slice(6)}T00:00:00.000Z`
      )
    : new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);
  const earliestAllowed = new Date(endDate);
  earliestAllowed.setUTCFullYear(earliestAllowed.getUTCFullYear() - 10);
  if (startDate > endDate || startDate < earliestAllowed) return null;
  return {
    start: formatEastmoneyHistoryDate(startDate),
    end: formatEastmoneyHistoryDate(endDate),
    range
  };
}

async function getEastmoneyMarketProxyPayload(cacheKey, upstreamUrl) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(upstreamUrl, {
      headers: {
        Accept: 'application/json,text/plain,*/*',
        Referer: 'https://quote.eastmoney.com/',
        'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
      },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`Eastmoney market endpoint returned HTTP ${response.status}.`);
    }
    const payload = await response.json();
    eastmoneyMarketProxyCache.set(cacheKey, payload);
    return payload;
  } catch (error) {
    if (eastmoneyMarketProxyCache.has(cacheKey)) {
      return eastmoneyMarketProxyCache.get(cacheKey);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchEastmoneyMarketPayload(upstreamUrl) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(upstreamUrl, {
      headers: {
        Accept: 'application/json,text/plain,*/*',
        Referer: 'https://quote.eastmoney.com/',
        'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
      },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`Eastmoney market endpoint returned HTTP ${response.status}.`);
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function getResilientEastmoneyMarketSnapshot({
  cacheKey,
  upstreamUrl,
  targetId,
  load = fetchEastmoneyMarketPayload
}) {
  try {
    const payload = await load(upstreamUrl);
    const fetchedAt = new Date().toISOString();
    const snapshot = { payload, fetchedAt };
    eastmoneyMarketSnapshotCache.set(cacheKey, snapshot);
    await writeMarketHistoryCache({
      cacheKey: `market-snapshot:${cacheKey}`,
      provider: 'eastmoney',
      targetId,
      rangeStart: fetchedAt.slice(0, 10),
      rangeEnd: fetchedAt.slice(0, 10),
      payload: snapshot,
      ttlMs: MARKET_SNAPSHOT_CACHE_TTL_MS
    });
    return { ...snapshot, freshness: 'live' };
  } catch (error) {
    const memorySnapshot = eastmoneyMarketSnapshotCache.get(cacheKey);
    if (memorySnapshot?.payload) {
      return { ...memorySnapshot, freshness: 'stale' };
    }

    const persistedSnapshot = await readMarketHistoryCache(`market-snapshot:${cacheKey}`, {
      allowExpired: true
    });
    if (persistedSnapshot?.payload?.payload) {
      const snapshot = persistedSnapshot.payload;
      eastmoneyMarketSnapshotCache.set(cacheKey, snapshot);
      return {
        payload: snapshot.payload,
        fetchedAt: String(snapshot.fetchedAt || persistedSnapshot.fetchedAt),
        freshness: 'stale'
      };
    }
    throw error;
  }
}

const TONGHUASHUN_NEWS_CACHE = new Map();
const TONGHUASHUN_NEWS_PATHS = {
  today: 'today_list',
  yaowen: 'today_list',
  macro: 'cjzx_list',
  industry: 'cjkx_list',
  global: 'guojicj_list',
  market: 'jrsc_list',
  commentary: 'fortune_list'
};

function normalizeTonghuashunNewsCategory(value) {
  const category = String(value || '')
    .trim()
    .toLowerCase();
  return TONGHUASHUN_NEWS_PATHS[category] || 'today_list';
}

function decodeTonghuashunHtml(buffer) {
  return new TextDecoder('gbk').decode(buffer);
}

function decodeHtmlEntities(value) {
  return value
    .replace(/&ensp;/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTonghuashunNewsHtml(html) {
  const itemBlocks = Array.from(html.matchAll(/<li>([\s\S]*?)<\/li>/gi)).map((match) => match[1]);
  const news = [];

  for (const block of itemBlocks) {
    if (!block.includes('arc-title')) continue;

    const titleAnchor = block.match(/<a\b[^>]*class="[^"]*news-link[^"]*"[^>]*>[\s\S]*?<\/a>/i);
    if (!titleAnchor) continue;

    const titleAnchorMarkup = titleAnchor[0];
    const titleHref = titleAnchorMarkup.match(/\bhref=["']([^"']+)["']/i);
    if (!titleHref) continue;
    const link = String(titleHref[1] || '')
      .trim()
      .replace(/^http:/i, 'https:');
    const title = decodeHtmlEntities(
      titleAnchorMarkup.replace(/^<[\s\S]*?>|<\/a>$/gi, '').replace(/<[^>]+>/g, '')
    );
    const timeMatch = block.match(/<span[^>]*>([^<]*)<\/span>/i);
    const publishedAt = decodeHtmlEntities(String(timeMatch?.[1] || ''));
    const summaryAnchor = block.match(/<a\b[^>]*class="[^"]*arc-cont[^"]*"[^>]*>[\s\S]*?<\/a>/i);
    const summary = decodeHtmlEntities(
      String(summaryAnchor?.[0] || '')
        .replace(/^<[\s\S]*?>|<\/a>$/gi, '')
        .replace(/<[^>]+>/g, '')
    );
    const id = `${decodeHtmlEntities(title)}-${link}`;

    if (!title || !link) continue;
    news.push({
      id,
      title,
      source: '同花顺财经',
      link,
      publishedAt,
      summary
    });
    if (news.length >= 24) break;
  }

  return news;
}

async function fetchTonghuashunNews(category) {
  const cacheKey = `tonghuashun-news:${category}`;
  const cached = TONGHUASHUN_NEWS_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const upstreamUrl = `https://news.10jqka.com.cn/${category}/`;
    const response = await fetch(upstreamUrl, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        Referer: 'https://news.10jqka.com.cn/',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'
      },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`Tonghuashun news endpoint returned HTTP ${response.status}.`);
    }

    const html = decodeTonghuashunHtml(await response.arrayBuffer());
    const news = parseTonghuashunNewsHtml(html);
    if (news.length === 0) {
      throw new Error('Tonghuashun news endpoint returned no news items.');
    }
    TONGHUASHUN_NEWS_CACHE.set(cacheKey, {
      value: news,
      expiresAt: Date.now() + 60 * 1000
    });
    return news;
  } catch (error) {
    if (cached) return cached.value;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * 从 Yahoo chart 响应里取「当前时段」的盘前/盘后数据。
 *
 * 美股**指数**没有盘前/盘后交易,所以这里抓的是对应 ETF(DIA/SPY/ONEQ/QQQ)的 chart,
 * 并带 includePrePost=true —— 这样 timestamp 里就包含盘前/盘后分钟点。
 * `meta.currentTradingPeriod` 给出 pre / regular / post 三个窗口,用它判断**现在**在哪个时段;
 * 不在盘前也不在盘后时返回 null(界面就不显示,避免展示过时数据)。
 */
/** 清空全球行情的内存缓存(测试用;也可在排查数据陈旧时手动调用)。 */
export function clearGlobalMarketQuoteCache() {
  globalMarketQuoteCache.clear();
}

export function parseYahooExtendedSession(index, payload, nowSeconds) {
  const result = payload?.chart?.result?.[0];
  const meta = result?.meta || {};
  const periods = meta.currentTradingPeriod || {};
  const now = Number.isFinite(nowSeconds) ? nowSeconds : Date.now() / 1000;

  const windowOf = (name) => {
    const period = periods[name];
    const start = Number(period?.start);
    const end = Number(period?.end);
    return Number.isFinite(start) && Number.isFinite(end) ? { start, end } : null;
  };
  const inWindow = (window) => window && now >= window.start && now < window.end;

  const preWindow = windowOf('pre');
  const postWindow = windowOf('post');
  const session = inWindow(preWindow) ? 'pre' : inWindow(postWindow) ? 'post' : null;
  if (!session) return null;
  const sessionWindow = session === 'pre' ? preWindow : postWindow;

  const timestamps = Array.isArray(result?.timestamp) ? result.timestamp : [];
  const closes = (() => {
    const quote = result?.indicators?.quote?.[0] || {};
    return Array.isArray(quote.close) ? quote.close : [];
  })();

  // 取「本时段内」最后一个有效收盘价:既要落在窗口里,也不能太旧(避免展示隔夜残留)
  let price = null;
  let priceAt = null;
  for (let i = timestamps.length - 1; i >= 0; i -= 1) {
    const ts = Number(timestamps[i]);
    const close = Number(closes[i]);
    if (!Number.isFinite(ts) || !Number.isFinite(close)) continue;
    if (ts < sessionWindow.start || ts > now) continue;
    price = close;
    priceAt = ts;
    break;
  }
  if (!Number.isFinite(price)) return null;

  // 盘前/盘后的涨跌以**上一交易日收盘**为基准
  const previousClose = Number(meta.chartPreviousClose ?? meta.previousClose);
  if (!Number.isFinite(previousClose) || previousClose === 0) return null;

  const change = price - previousClose;
  return {
    session,
    symbol: index.extendedSymbol,
    price,
    change,
    changePercent: (change / previousClose) * 100,
    previousClose,
    updatedAt: new Date(priceAt * 1000).toISOString()
  };
}

/** 抓对应 ETF 的盘前/盘后行情;失败或不适用时返回 null(不影响主行情)。 */
async function fetchYahooExtendedSessionQuote(index, signal) {
  try {
    const response = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        index.extendedSymbol
      )}?interval=1m&range=1d&includePrePost=true`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
        },
        signal
      }
    );
    if (!response.ok) return null;
    return parseYahooExtendedSession(index, await response.json());
  } catch {
    return null;
  }
}

function parseYahooMarketQuote(index, payload) {
  const result = payload?.chart?.result?.[0];
  const meta = result?.meta || {};
  const quote = result?.indicators?.quote?.[0] || {};
  const closes = Array.isArray(quote.close) ? quote.close : [];
  const latestClose = [...closes].reverse().find((value) => Number.isFinite(Number(value)));
  const value = Number(meta.regularMarketPrice ?? latestClose);
  const previousClose = Number(meta.chartPreviousClose ?? meta.previousClose);
  if (!Number.isFinite(value) || !Number.isFinite(previousClose)) {
    throw new Error(`Yahoo Finance response for ${index.symbol} is invalid.`);
  }

  const change = Number(meta.regularMarketChange ?? value - previousClose);
  const changePercent = Number(meta.regularMarketChangePercent ?? (change / previousClose) * 100);
  const highs = (Array.isArray(quote.high) ? quote.high : []).map(Number).filter(Number.isFinite);
  const lows = (Array.isArray(quote.low) ? quote.low : []).map(Number).filter(Number.isFinite);
  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const lastTimestamp = [...timestamps]
    .reverse()
    .find((timestamp) => Number.isFinite(Number(timestamp)));

  return {
    id: index.id,
    market: index.market,
    name: String(meta.longName || meta.shortName || index.name),
    symbol: index.symbol,
    value,
    change: Number.isFinite(change) ? change : value - previousClose,
    changePercent: Number.isFinite(changePercent)
      ? changePercent
      : ((value - previousClose) / previousClose) * 100,
    high: Number(meta.regularMarketDayHigh ?? (highs.length ? Math.max(...highs) : NaN)),
    low: Number(meta.regularMarketDayLow ?? (lows.length ? Math.min(...lows) : NaN)),
    previousClose,
    updatedAt: lastTimestamp
      ? new Date(Number(lastTimestamp) * 1000).toISOString()
      : new Date().toISOString(),
    source: 'Yahoo Finance'
  };
}

function parseYahooMarketHistory(payload) {
  const result = payload?.chart?.result?.[0];
  const timestamps = Array.isArray(result?.timestamp) ? result.timestamp : [];
  const quote = result?.indicators?.quote?.[0] || {};
  const closes = Array.isArray(quote.close) ? quote.close : [];
  const opens = Array.isArray(quote.open) ? quote.open : [];
  const highs = Array.isArray(quote.high) ? quote.high : [];
  const lows = Array.isArray(quote.low) ? quote.low : [];
  const volumes = Array.isArray(quote.volume) ? quote.volume : [];

  return timestamps
    .map((timestamp, index) => {
      const date = new Date(Number(timestamp) * 1000);
      const rawValue = closes[index];
      const value = rawValue === null || rawValue === undefined ? NaN : Number(rawValue);
      if (!Number.isFinite(date.getTime()) || !Number.isFinite(value)) return null;
      const rawPreviousValue = closes[index - 1];
      const previousValue =
        rawPreviousValue === null || rawPreviousValue === undefined
          ? NaN
          : Number(rawPreviousValue);
      const changePercent =
        Number.isFinite(previousValue) && previousValue !== 0
          ? ((value - previousValue) / previousValue) * 100
          : null;
      return {
        date: date.toISOString().slice(0, 10),
        value,
        open:
          opens[index] != null && Number.isFinite(Number(opens[index]))
            ? Number(opens[index])
            : null,
        high:
          highs[index] != null && Number.isFinite(Number(highs[index]))
            ? Number(highs[index])
            : null,
        low:
          lows[index] != null && Number.isFinite(Number(lows[index])) ? Number(lows[index]) : null,
        changePercent,
        volume: Number.isFinite(Number(volumes[index])) ? Number(volumes[index]) : null,
        amount: null
      };
    })
    .filter(Boolean);
}

function parseYahooMarketTrend(index, payload) {
  const result = payload?.chart?.result?.[0];
  const timestamps = Array.isArray(result?.timestamp) ? result.timestamp : [];
  const quote = result?.indicators?.quote?.[0] || {};
  const closes = Array.isArray(quote.close) ? quote.close : [];
  const opens = Array.isArray(quote.open) ? quote.open : [];
  const highs = Array.isArray(quote.high) ? quote.high : [];
  const lows = Array.isArray(quote.low) ? quote.low : [];
  const volumes = Array.isArray(quote.volume) ? quote.volume : [];

  return timestamps
    .map((timestamp, pointIndex) => {
      const date = new Date(Number(timestamp) * 1000);
      const rawValue = closes[pointIndex];
      const value = rawValue === null || rawValue === undefined ? NaN : Number(rawValue);
      if (!Number.isFinite(date.getTime()) || !Number.isFinite(value)) return null;
      const rawPreviousValue = closes[pointIndex - 1];
      const previousValue =
        rawPreviousValue === null || rawPreviousValue === undefined
          ? NaN
          : Number(rawPreviousValue);
      const changePercent =
        Number.isFinite(previousValue) && previousValue !== 0
          ? ((value - previousValue) / previousValue) * 100
          : null;
      const label = `${String(date.getHours()).padStart(2, '0')}:${String(
        date.getMinutes()
      ).padStart(2, '0')}`;

      return {
        dateTime: date.toISOString(),
        label,
        value,
        open:
          opens[pointIndex] != null && Number.isFinite(Number(opens[pointIndex]))
            ? Number(opens[pointIndex])
            : value,
        high:
          highs[pointIndex] != null && Number.isFinite(Number(highs[pointIndex]))
            ? Number(highs[pointIndex])
            : value,
        low:
          lows[pointIndex] != null && Number.isFinite(Number(lows[pointIndex]))
            ? Number(lows[pointIndex])
            : value,
        average: null,
        changePercent,
        volume: Number.isFinite(Number(volumes[pointIndex])) ? Number(volumes[pointIndex]) : null,
        amount: null
      };
    })
    .filter(Boolean);
}

async function getYahooSectorBoards() {
  const cacheKey = 'global-market-sectors:yahoo';
  const now = Date.now();
  if (globalMarketSectorSnapshotCache?.expiresAt > now) {
    return globalMarketSectorSnapshotCache.value;
  }

  if (!globalMarketSectorSnapshotCache) {
    const persisted = await readMarketHistoryCache(cacheKey);
    if (persisted?.payload?.data?.diff?.length === GLOBAL_MARKET_SECTORS.length) {
      globalMarketSectorSnapshotCache = {
        value: {
          data: persisted.payload.data,
          meta: {
            ...persisted.payload.meta,
            freshness: 'live'
          }
        },
        expiresAt: now + MARKET_SNAPSHOT_CACHE_TTL_MS
      };
      return globalMarketSectorSnapshotCache.value;
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const results = await Promise.allSettled(
      GLOBAL_MARKET_SECTORS.map(async (sector) => {
        const response = await fetch(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
            sector.symbol
          )}?interval=1d&range=5d`,
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
            },
            signal: controller.signal
          }
        );
        if (!response.ok) {
          throw new Error(`Yahoo Finance sector ${sector.symbol} is unavailable.`);
        }
        return { sector, quote: parseYahooMarketQuote(sector, await response.json()) };
      })
    );

    const liveIds = new Set();
    results.forEach((result) => {
      if (result.status !== 'fulfilled') return;
      globalMarketSectorCache.set(result.value.sector.id, result.value.quote);
      liveIds.add(result.value.sector.id);
    });

    const merged = GLOBAL_MARKET_SECTORS.flatMap((sector) => {
      const quote = globalMarketSectorCache.get(sector.id);
      if (!quote) return [];
      return [
        {
          f12: `YF:${sector.symbol}`,
          f14: sector.name,
          f2: quote.value,
          f3: quote.changePercent,
          f4: quote.change,
          f5: null,
          f6: null,
          f104: null,
          f105: null,
          f106: null
        }
      ];
    });

    if (merged.length > 0) {
      const updatedAt =
        GLOBAL_MARKET_SECTORS.map((sector) => globalMarketSectorCache.get(sector.id)?.updatedAt)
          .filter(Boolean)
          .sort()
          .at(-1) || new Date().toISOString();
      const value = {
        data: { total: merged.length, diff: merged },
        meta: {
          source: 'Yahoo Finance 行业 ETF',
          updatedAt,
          freshness: liveIds.size === GLOBAL_MARKET_SECTORS.length ? 'live' : 'stale'
        }
      };
      globalMarketSectorSnapshotCache = {
        value,
        expiresAt: now + MARKET_SNAPSHOT_CACHE_TTL_MS
      };
      if (liveIds.size > 0) {
        await writeMarketHistoryCache({
          cacheKey,
          provider: 'yahoo',
          targetId: 'global-sectors',
          rangeStart: updatedAt.slice(0, 10),
          rangeEnd: updatedAt.slice(0, 10),
          payload: value,
          ttlMs: MARKET_SNAPSHOT_CACHE_TTL_MS
        });
      }
      return value;
    }
  } catch {
    // Fall through to the last persisted snapshot below.
  } finally {
    clearTimeout(timeout);
  }

  const fallback =
    globalMarketSectorSnapshotCache?.value ||
    (await readMarketHistoryCache(cacheKey, { allowExpired: true }))?.payload;
  if (fallback?.data?.diff?.length) {
    const value = {
      data: fallback.data,
      meta: {
        ...fallback.meta,
        source: fallback.meta?.source || 'Yahoo Finance 行业 ETF',
        freshness: 'stale'
      }
    };
    globalMarketSectorSnapshotCache = {
      value,
      expiresAt: now + MARKET_SNAPSHOT_CACHE_TTL_MS
    };
    return value;
  }
  throw new Error('Yahoo Finance sector data is unavailable.');
}

async function getYahooGlobalMarketQuotes() {
  const controller = new AbortController();
  // 主源超时收紧到 4s:Yahoo 慢的时候要尽快让给备用源,而不是让用户干等 8s
  const timeout = setTimeout(() => controller.abort(), GLOBAL_PROVIDER_TIMEOUT_MS);
  try {
    const results = await Promise.allSettled(
      GLOBAL_MARKET_INDEXES.map(async (index) => {
        const response = await fetch(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(index.symbol)}?interval=1m&range=1d`,
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
            },
            signal: controller.signal
          }
        );
        if (!response.ok) throw new Error(`Yahoo Finance ${index.symbol} is unavailable.`);
        const parsed = parseYahooMarketQuote(index, await response.json());
        // 美股指数没有盘前/盘后交易,用对应 ETF 的盘前/盘后补上(失败不影响主行情)
        if (index.extendedSymbol) {
          parsed.extended = await fetchYahooExtendedSessionQuote(index, controller.signal);
        }
        return parsed;
      })
    );

    const freshQuotes = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : []
    );
    const providersUsed = new Set(freshQuotes.map((quote) => quote.source || 'Yahoo Finance'));

    /*
     * 故障转移:Yahoo 没给出来的指数,依次问东方财富、新浪。
     * 只补缺的,不覆盖已拿到的 —— 主源数据更全(还带盘前/盘后)。
     */
    const missingAfterYahoo = GLOBAL_MARKET_INDEXES.filter(
      (index) => !freshQuotes.some((quote) => quote.id === index.id)
    );

    if (missingAfterYahoo.length > 0) {
      const eastmoneyQuotes = (
        await Promise.all(
          missingAfterYahoo.map((index) =>
            fetchEastmoneyGlobalQuote(index, AbortSignal.timeout(GLOBAL_PROVIDER_TIMEOUT_MS)).catch(
              () => null
            )
          )
        )
      ).filter(Boolean);
      freshQuotes.push(...eastmoneyQuotes);
      if (eastmoneyQuotes.length > 0) providersUsed.add('东方财富');
    }

    const missingAfterEastmoney = GLOBAL_MARKET_INDEXES.filter(
      (index) => !freshQuotes.some((quote) => quote.id === index.id)
    );
    if (missingAfterEastmoney.length > 0) {
      const sinaQuotes = await fetchSinaGlobalQuotes(
        missingAfterEastmoney,
        AbortSignal.timeout(GLOBAL_PROVIDER_TIMEOUT_MS)
      ).catch(() => []);
      freshQuotes.push(...sinaQuotes);
      if (sinaQuotes.length > 0) providersUsed.add('新浪财经');
    }

    freshQuotes.forEach((quote) => globalMarketQuoteCache.set(quote.id, quote));

    const merged = GLOBAL_MARKET_INDEXES.flatMap((index) =>
      globalMarketQuoteCache.has(index.id) ? [globalMarketQuoteCache.get(index.id)] : []
    );
    if (merged.length === 0) {
      throw new Error('全球市场行情暂时无法更新。');
    }
    const source = [...providersUsed].join(' · ') || 'Yahoo Finance';
    return { quotes: merged, updatedAt: new Date().toISOString(), source };
  } finally {
    clearTimeout(timeout);
  }
}

async function getYahooGlobalMarketHistory(index, dates) {
  const cacheKey = `global-history:${index.id}:${dates.start}:${dates.end}`;
  const memoryCached = readMemoryMarketHistory(globalMarketHistoryCache, cacheKey);
  if (memoryCached) return memoryCached;
  const persistedCached = await readMarketHistoryCache(cacheKey);
  if (persistedCached?.payload) {
    writeMemoryMarketHistory(globalMarketHistoryCache, cacheKey, persistedCached.payload);
    return persistedCached.payload;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const startDate = new Date(
      `${dates.start.slice(0, 4)}-${dates.start.slice(4, 6)}-${dates.start.slice(6)}T00:00:00.000Z`
    );
    const endDate = new Date(
      `${dates.end.slice(0, 4)}-${dates.end.slice(4, 6)}-${dates.end.slice(6)}T00:00:00.000Z`
    );
    endDate.setUTCDate(endDate.getUTCDate() + 1);
    const response = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(index.symbol)}?interval=1d&period1=${Math.floor(startDate.getTime() / 1000)}&period2=${Math.floor(endDate.getTime() / 1000)}`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
        },
        signal: controller.signal
      }
    );
    if (!response.ok) throw new Error(`Yahoo Finance history ${index.symbol} is unavailable.`);
    const points = parseYahooMarketHistory(await response.json());
    if (points.length === 0) throw new Error(`Yahoo Finance history ${index.symbol} is empty.`);
    const result = { points, updatedAt: new Date().toISOString(), source: 'Yahoo Finance' };
    writeMemoryMarketHistory(globalMarketHistoryCache, cacheKey, result);
    await writeMarketHistoryCache({
      cacheKey,
      provider: 'yahoo',
      targetId: index.id,
      rangeStart: dates.start,
      rangeEnd: dates.end,
      payload: result
    });
    return result;
  } catch (error) {
    const memoryFallback = readMemoryMarketHistory(globalMarketHistoryCache, cacheKey);
    if (memoryFallback) return memoryFallback;
    const persistedFallback = await readMarketHistoryCache(cacheKey, { allowExpired: true });
    if (persistedFallback?.payload) return persistedFallback.payload;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function getYahooGlobalMarketTrend(index) {
  const cacheKey = `global-trend:${index.id}`;
  const memoryCachedEntry = globalMarketTrendCache.get(cacheKey);
  if (memoryCachedEntry?.expiresAt > Date.now()) return memoryCachedEntry.value;
  if (memoryCachedEntry) globalMarketTrendCache.delete(cacheKey);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        index.symbol
      )}?interval=5m&range=1d`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 LedgerFlow market-data-proxy'
        },
        signal: controller.signal
      }
    );
    if (!response.ok) throw new Error(`Yahoo Finance trend ${index.symbol} is unavailable.`);
    const points = parseYahooMarketTrend(index, await response.json());
    if (points.length === 0) throw new Error(`Yahoo Finance trend ${index.symbol} is empty.`);
    const result = { points, updatedAt: new Date().toISOString(), source: 'Yahoo Finance' };
    globalMarketTrendCache.set(cacheKey, {
      value: result,
      expiresAt: Date.now() + GLOBAL_TREND_CACHE_TTL_MS
    });
    return result;
  } catch (error) {
    const memoryFallbackEntry = globalMarketTrendCache.get(cacheKey);
    if (memoryFallbackEntry?.value) return memoryFallbackEntry.value;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function readRequestToken(req) {
  const explicitToken = req.headers['x-ledgerflow-api-token'];
  if (Array.isArray(explicitToken)) {
    return explicitToken[0] || '';
  }
  if (typeof explicitToken === 'string' && explicitToken.trim()) {
    return explicitToken.trim();
  }

  const authorization = req.headers.authorization || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function safeTokenEquals(received, expected) {
  const receivedBuffer = Buffer.from(received);
  const expectedBuffer = Buffer.from(expected);
  return (
    receivedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(receivedBuffer, expectedBuffer)
  );
}

function requireApiToken(req, res) {
  if (!API_TOKEN) {
    jsonResponse(res, 503, {
      ok: false,
      message: 'MySQL snapshot API token is not configured.'
    });
    return false;
  }

  if (!safeTokenEquals(readRequestToken(req), API_TOKEN)) {
    jsonResponse(res, 401, {
      ok: false,
      message: 'Invalid MySQL snapshot API token.'
    });
    return false;
  }

  return true;
}

function ipv4ToInt(hostname) {
  const parts = hostname.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((item) => Number(item));
  if (nums.some((item) => !Number.isInteger(item) || item < 0 || item > 255)) {
    return null;
  }
  return ((nums[0] << 24) >>> 0) + (nums[1] << 16) + (nums[2] << 8) + nums[3];
}

function isPrivateIpv4(address) {
  const value = ipv4ToInt(address);
  if (value === null) return false;
  return [
    [0x00000000, 0x00ffffff],
    [0x0a000000, 0x0affffff],
    [0x64400000, 0x647fffff],
    [0x7f000000, 0x7fffffff],
    [0xa9fe0000, 0xa9feffff],
    [0xac100000, 0xac1fffff],
    [0xc0000000, 0xc00000ff],
    [0xc0000200, 0xc00002ff],
    [0xc0a80000, 0xc0a8ffff],
    [0xc6336400, 0xc63364ff],
    [0xcb007100, 0xcb0071ff],
    [0xe0000000, 0xffffffff]
  ].some(([start, end]) => value >= start && value <= end);
}

function isPrivateIpv6(address) {
  const lower = address.toLowerCase();
  return (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80:') ||
    lower.startsWith('ff') ||
    lower.startsWith('2001:db8')
  );
}

function isBlockedNetworkAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return false;
}

async function assertPublicHttpsUrl(value, label = 'WebDAV endpoint') {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} is not a valid URL.`);
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} must use HTTPS.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label} must not contain credentials.`);
  }
  if (parsed.search) {
    throw new Error(`${label} must not contain query parameters.`);
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    (WEBDAV_ALLOWED_HOSTS.length > 0 && !WEBDAV_ALLOWED_HOSTS.includes(hostname))
  ) {
    throw new Error(`${label} host is not allowed.`);
  }

  const directIpFamily = net.isIP(hostname);
  if (directIpFamily && isBlockedNetworkAddress(hostname)) {
    throw new Error(`${label} must not point to a private or local address.`);
  }

  if (!directIpFamily) {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (records.length === 0 || records.some((record) => isBlockedNetworkAddress(record.address))) {
      throw new Error(`${label} must resolve to public addresses only.`);
    }
  }

  parsed.hash = '';
  return parsed;
}

function assertSafeRemotePath(encodedRemotePath) {
  if (!encodedRemotePath) return;
  const segments = encodedRemotePath.split('/').map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      throw new Error('WebDAV path contains invalid encoding.');
    }
  });

  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error('WebDAV path must not contain empty, . or .. segments.');
  }
}

async function readJsonBody(req) {
  let size = 0;
  const chunks = [];

  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new Error(`Request body is too large. Limit is ${MAX_BODY_BYTES} bytes.`);
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  return JSON.parse(raw);
}

async function readRawBody(req) {
  let size = 0;
  const chunks = [];

  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new Error(`Request body is too large. Limit is ${MAX_BODY_BYTES} bytes.`);
    }
    chunks.push(chunk);
  }

  return Buffer.concat(chunks);
}

async function ensureSnapshotTable(connection) {
  await connection.execute(`
    CREATE TABLE IF NOT EXISTS ledger_snapshots (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id VARCHAR(128) NOT NULL,
      schema_version INT NOT NULL,
      payload_json JSON NOT NULL,
      checksum CHAR(64) NOT NULL,
      payload_bytes INT UNSIGNED NOT NULL,
      source VARCHAR(32) NOT NULL DEFAULT 'manual',
      exported_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uniq_ledger_snapshots_user_checksum (user_id, checksum),
      KEY idx_ledger_snapshots_user_created (user_id, created_at, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

function parseDateOrNull(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function testConnection() {
  const start = Date.now();

  return withMysqlConnection(async (connection) => {
    await connection.query('SELECT 1 AS ok');
    return {
      ok: true,
      message: 'MySQL connection is available.',
      detail: `SELECT 1 completed in ${Date.now() - start}ms`
    };
  });
}

async function testActiveDatabaseConnection() {
  if ((await getActiveDatabaseProvider()) === 'sqlite') {
    const { testSqliteDatabase } = await getSqliteDatabaseModule();
    return testSqliteDatabase();
  }
  return testConnection();
}

async function validateDatabaseProvider(provider) {
  if (provider === 'mysql') {
    await testConnection();
    await migrateRelationalDatabase('mysql');
    return;
  }

  const { ensureSqliteDatabase } = await getSqliteDatabaseModule();
  await ensureSqliteDatabase();
  await migrateRelationalDatabase('sqlite');
}

async function saveSnapshot(body, userId) {
  if (!body || typeof body !== 'object' || !body.payload) {
    throw new Error('Missing snapshot payload.');
  }

  const payloadText = JSON.stringify(body.payload);
  const checksum = sha256(payloadText);
  if (body.checksum && body.checksum !== checksum) {
    throw new Error('Snapshot checksum mismatch.');
  }

  const payloadBytes = Buffer.byteLength(payloadText);
  const schemaVersion = Number(body.schemaVersion || 1);
  const source = String(body.source || 'manual').slice(0, 32);
  const exportedAt = parseDateOrNull(body.payload.exportedAt);

  if ((await getActiveDatabaseProvider()) === 'sqlite') {
    const { saveSqliteSnapshot } = await getSqliteDatabaseModule();
    return saveSqliteSnapshot({
      userId,
      schemaVersion,
      payloadText,
      checksum,
      payloadBytes,
      source,
      exportedAt: body.payload.exportedAt || null
    });
  }

  return withMysqlConnection(async (connection) => {
    await ensureSnapshotTable(connection);
    const [result] = await connection.execute(
      `
        INSERT INTO ledger_snapshots
          (user_id, schema_version, payload_json, checksum, payload_bytes, source, exported_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)
      `,
      [userId, schemaVersion, payloadText, checksum, payloadBytes, source, exportedAt]
    );

    return {
      ok: true,
      id: Number(result.insertId || 0),
      userId,
      schemaVersion,
      checksum,
      payloadBytes,
      exportedAt: body.payload.exportedAt || null,
      message: 'Snapshot saved to MySQL.'
    };
  });
}

function normalizeSnapshotRow(row) {
  const payload =
    typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json;
  return {
    id: Number(row.id),
    userId: row.user_id,
    schemaVersion: Number(row.schema_version),
    payload,
    checksum: row.checksum,
    payloadBytes: Number(row.payload_bytes),
    source: row.source,
    exportedAt: row.exported_at ? new Date(row.exported_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null
  };
}

async function getLatestSnapshot(userId) {
  if ((await getActiveDatabaseProvider()) === 'sqlite') {
    const { getLatestSqliteSnapshot } = await getSqliteDatabaseModule();
    return getLatestSqliteSnapshot(userId);
  }

  return withMysqlConnection(async (connection) => {
    await ensureSnapshotTable(connection);
    const [rows] = await connection.execute(
      `
        SELECT id, user_id, schema_version, payload_json, checksum, payload_bytes, source, exported_at, created_at
        FROM ledger_snapshots
        WHERE user_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      `,
      [userId]
    );

    if (!Array.isArray(rows) || rows.length === 0) {
      return {
        ok: false,
        message: 'No MySQL snapshot found for this user.',
        snapshot: null
      };
    }

    const snapshot = normalizeSnapshotRow(rows[0]);
    return {
      ok: true,
      message: 'Latest MySQL snapshot loaded.',
      snapshot
    };
  });
}

function getHeaderValue(req, name) {
  const value = req.headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] || '';
  return typeof value === 'string' ? value : '';
}

function copyHeaderIfPresent(req, target, reqName, upstreamName = reqName) {
  const value = getHeaderValue(req, reqName);
  if (value) {
    target[upstreamName] = value;
  }
}

async function proxyWebdavRequest(req, res, url, pathname) {
  if (!WEBDAV_PROXY_METHODS.has(req.method || '')) {
    jsonResponse(res, 405, { ok: false, message: 'WebDAV proxy method is not allowed.' });
    return;
  }

  const endpointHeader = getHeaderValue(req, 'x-webdav-endpoint');
  const endpoint = await assertPublicHttpsUrl(endpointHeader, 'WebDAV endpoint');
  const pathPrefix = '/webdav/';
  const encodedRemotePath = pathname.startsWith(pathPrefix)
    ? pathname.slice(pathPrefix.length)
    : '';
  assertSafeRemotePath(encodedRemotePath);
  const target = new URL(endpoint.toString().replace(/\/+$/, '/') + encodedRemotePath);
  target.search = url.search;

  const upstreamHeaders = {};
  copyHeaderIfPresent(req, upstreamHeaders, 'authorization', 'Authorization');
  copyHeaderIfPresent(req, upstreamHeaders, 'depth', 'Depth');
  copyHeaderIfPresent(req, upstreamHeaders, 'overwrite', 'Overwrite');
  copyHeaderIfPresent(req, upstreamHeaders, 'content-type', 'Content-Type');

  const destination = getHeaderValue(req, 'destination');
  if (destination) {
    const destinationUrl = await assertPublicHttpsUrl(destination, 'WebDAV destination');
    const endpointBase = endpoint.toString().replace(/\/+$/, '/');
    if (
      destinationUrl.origin !== endpoint.origin ||
      !destinationUrl.toString().startsWith(endpointBase)
    ) {
      throw new Error('WebDAV destination must stay under the configured endpoint.');
    }
    upstreamHeaders.Destination = destinationUrl.toString();
  }

  const body = ['GET', 'HEAD'].includes(req.method || '') ? undefined : await readRawBody(req);
  const upstream = await fetch(target, {
    method: req.method,
    headers: upstreamHeaders,
    body: body && body.length > 0 ? body : undefined
  });

  const responseHeaders = {
    'Access-Control-Allow-Origin': process.env.LEDGERFLOW_CORS_ORIGIN || '*'
  };
  ['content-type', 'etag', 'last-modified', 'location'].forEach((header) => {
    const value = upstream.headers.get(header);
    if (value) responseHeaders[header] = value;
  });

  const responseBody = Buffer.from(await upstream.arrayBuffer());
  responseHeaders['Content-Length'] = responseBody.length;
  res.writeHead(upstream.status, responseHeaders);
  res.end(responseBody);
}

function statusForError(error) {
  const message = error instanceof Error ? error.message : '';
  if (Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode <= 599) {
    return error.statusCode;
  }
  if (/SQLITE_BUSY|SQLITE_LOCKED|database is locked/i.test(message)) return 503;
  if (/邮箱或密码不正确|当前密码不正确/.test(message)) return 401;
  if (/未开放新账号注册/.test(message)) return 403;
  if (/该邮箱无法注册/.test(message)) return 409;
  if (/密码重置链接无效|请输入有效|至少需要|不能超过/.test(message)) return 400;
  return 500;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// 账本导入是整表替换(先清空再写入),残缺的 payload 会静默清空用户数据,
// 所以顶层三个分组必须完整且类型正确才允许写入。
function relationalImportPayloadError(payload) {
  if (!isPlainObject(payload)) return '导入数据必须是 JSON 对象。';
  if (!isPlainObject(payload.finance)) return '导入数据缺少 finance 分组。';
  if (!isPlainObject(payload.preferences)) return '导入数据缺少 preferences 分组。';
  if (!Array.isArray(payload.globalMemories)) return '导入数据缺少 globalMemories 列表。';
  return '';
}

// 同库多账本时,本地种子数据使用固定 ID(acc-cash、cat-food 等)。第二个账本
// 首次导入会撞上其他账本占用的主键,raw 500 既无法诊断也会让前端进入重试风暴。
// 这里把它归类成 409,并带上冲突表名,便于用户理解为什么没有写进去。
function relationalImportConflictMessage(error) {
  const raw = String(error?.message || '');
  const uniqueViolation = /UNIQUE constraint failed/i.test(raw) || /Duplicate entry/i.test(raw);
  if (!uniqueViolation) return '';
  const table = raw.match(/UNIQUE constraint failed:\s*([A-Za-z0-9_]+)/)?.[1];
  const suffix = table ? `(冲突表:${table})` : '';
  return `该账号的数据 ID 与数据库中其他账本重复${suffix},为避免互相覆盖已拒绝写入。`;
}

export async function handleRequest(req, res) {
  res.ledgerflowCorsHeaders = corsHeaders(req);
  if (req.method === 'OPTIONS') {
    jsonResponse(res, 204, {});
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = normalizePath(url.pathname);

  try {
    if (req.method === 'GET' && pathname === '/health') {
      jsonResponse(res, 200, { ok: true, service: 'ledgerflow-mysql-snapshot' });
      return;
    }

    if (req.method === 'GET' && pathname === '/setup/status') {
      const setup = await getDatabaseSetupStatus();
      const schema = setup.initialized ? await migrateRelationalDatabase(setup.provider) : null;
      jsonResponse(res, 200, { ok: true, ...setup, schema });
      return;
    }

    if (req.method === 'GET' && pathname === '/github/releases') {
      const upstreamUrl = new URL('https://api.github.com/repos/tempppw01/ledgerflow/releases');
      const requestedLimit = Number(url.searchParams.get('per_page') || 20);
      upstreamUrl.searchParams.set('per_page', String(Math.min(100, Math.max(1, requestedLimit))));
      const response = await fetch(upstreamUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'LedgerFlow'
        }
      });
      if (!response.ok) {
        jsonResponse(res, response.status, {
          ok: false,
          message: `GitHub releases request failed (HTTP ${response.status}).`
        });
        return;
      }
      jsonResponse(res, 200, await response.json(), { 'Cache-Control': 'public, max-age=300' });
      return;
    }

    if (req.method === 'GET' && pathname === '/github/releases/latest') {
      const response = await fetch(
        'https://api.github.com/repos/tempppw01/ledgerflow/releases/latest',
        { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LedgerFlow' } }
      );
      if (!response.ok) {
        jsonResponse(res, response.status, {
          ok: false,
          message: `GitHub latest release request failed (HTTP ${response.status}).`
        });
        return;
      }
      jsonResponse(res, 200, await response.json(), { 'Cache-Control': 'public, max-age=300' });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/fund-realtime') {
      const code = normalizeFundCode(url.searchParams.get('code'));
      jsonResponse(res, 200, { ok: true, data: await getEastmoneyFundRealtime(code) });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/stock-quotes') {
      const secIds = normalizeStockSecIds(url.searchParams.get('secids'));
      jsonResponse(res, 200, { ok: true, data: { quotes: await getEastmoneyStockQuotes(secIds) } });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/fund-search') {
      const query = normalizeEastmoneyStockSearchQuery(url.searchParams.get('query'));
      jsonResponse(res, 200, { ok: true, results: await fundSuggestions(query) });
      return;
    }
    if (req.method === 'GET' && pathname === '/market/eastmoney/stock-search') {
      const query = normalizeEastmoneyStockSearchQuery(url.searchParams.get('query'));
      const pageSize = Math.min(
        12,
        Math.max(1, Number(url.searchParams.get('pageSize') || 8) || 8)
      );
      if (!query) {
        jsonResponse(res, 400, { ok: false, message: 'Missing stock search query.' });
        return;
      }
      jsonResponse(res, 200, {
        ok: true,
        data: {
          results: await getEastmoneyStockSearchResults(query, pageSize)
        }
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/eastmoney/quotes') {
      const secIds = normalizeEastmoneyMarketSecIds(url.searchParams.get('secids'));
      if (secIds.length === 0) {
        jsonResponse(res, 400, { ok: false, message: 'Missing Eastmoney market secids.' });
        return;
      }
      const upstreamUrl =
        'https://push2.eastmoney.com/api/qt/ulist.np/get?secids=' +
        encodeURIComponent(secIds.join(',')) +
        '&fields=f12,f13,f14,f2,f3,f4,f5,f6,f15,f16,f17,f18,f104,f105,f106&fltt=2&invt=2';
      const payload = await getEastmoneyMarketProxyPayload(
        'quotes:' + secIds.join(','),
        upstreamUrl
      );
      jsonResponse(res, 200, { ok: true, data: payload });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/eastmoney/trend') {
      const secId = normalizeEastmoneyMarketSecIds(url.searchParams.get('secid'), 1)[0];
      if (!secId) {
        jsonResponse(res, 400, { ok: false, message: 'Missing Eastmoney market secid.' });
        return;
      }
      const upstreamUrl =
        'https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid=' +
        encodeURIComponent(secId) +
        '&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11&fields2=f51,f52,f53,f54,f55,f56,f57,f58&iscr=0&iscca=0&ndays=1';
      const payload = await getEastmoneyMarketProxyPayload('trend:' + secId, upstreamUrl);
      jsonResponse(res, 200, { ok: true, data: payload });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/eastmoney/history') {
      const secId = normalizeEastmoneyMarketSecIds(url.searchParams.get('secid'), 1)[0];
      const dates = resolveEastmoneyHistoryDates(url.searchParams);
      if (!secId || !dates) {
        jsonResponse(res, 400, {
          ok: false,
          message: 'Missing or invalid Eastmoney market history parameters.'
        });
        return;
      }
      const upstreamUrl =
        'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=' +
        encodeURIComponent(secId) +
        '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61' +
        '&klt=101&fqt=1&beg=' +
        dates.start +
        '&end=' +
        dates.end;
      const cacheKey = `history:${secId}:${dates.start}:${dates.end}`;
      let payload = readMemoryMarketHistory(eastmoneyMarketProxyCache, cacheKey);
      if (!payload) {
        const persistedCached = await readMarketHistoryCache(cacheKey);
        payload = persistedCached?.payload || null;
        if (payload) writeMemoryMarketHistory(eastmoneyMarketProxyCache, cacheKey, payload);
      }
      if (!payload) {
        try {
          payload = await getEastmoneyMarketProxyPayload(cacheKey, upstreamUrl);
          writeMemoryMarketHistory(eastmoneyMarketProxyCache, cacheKey, payload);
          await writeMarketHistoryCache({
            cacheKey,
            provider: 'eastmoney',
            targetId: secId,
            rangeStart: dates.start,
            rangeEnd: dates.end,
            payload
          });
        } catch (error) {
          const persistedFallback = await readMarketHistoryCache(cacheKey, { allowExpired: true });
          if (!persistedFallback?.payload) throw error;
          payload = persistedFallback.payload;
        }
      }
      jsonResponse(res, 200, {
        ok: true,
        data: payload,
        meta: { secId, start: dates.start, end: dates.end, range: dates.range }
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/news-excerpt') {
      const excerpt = await fetchNewsExcerpt(url.searchParams.get('id') || '').catch(() => '');
      jsonResponse(res, 200, { ok: true, data: { excerpt } });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/eastmoney/fast-news') {
      const column =
        String(url.searchParams.get('column') || '102').match(/^\d{1,4}$/)?.[0] || '102';
      const pageSize = Math.min(
        32,
        Math.max(1, Number(url.searchParams.get('pageSize') || 12) || 12)
      );
      const trace = String(Date.now()) + Math.random().toString(16).slice(2);
      const upstreamUrl =
        'https://np-weblist.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=' +
        encodeURIComponent(column) +
        '&sortEnd=&pageSize=' +
        pageSize +
        '&req_trace=' +
        encodeURIComponent(trace);
      const payload = await getEastmoneyMarketProxyPayload(
        'news:' + column + ':' + pageSize,
        upstreamUrl
      );
      jsonResponse(res, 200, { ok: true, data: payload });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/tonghuashun/news') {
      const category = normalizeTonghuashunNewsCategory(url.searchParams.get('category'));
      const pageSize = Math.min(
        24,
        Math.max(1, Number(url.searchParams.get('pageSize') || 12) || 12)
      );
      const news = (await fetchTonghuashunNews(category)).slice(0, pageSize);
      jsonResponse(res, 200, {
        ok: true,
        data: {
          news,
          category,
          updatedAt: new Date().toISOString()
        }
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/eastmoney/boards') {
      const type = url.searchParams.get('type') === 'concept' ? 'concept' : 'industry';
      const pageSize = Math.min(
        type === 'industry' ? 600 : 200,
        Math.max(1, Number(url.searchParams.get('pageSize') || 8) || 8)
      );
      const sectorType = type === 'concept' ? '3' : '2';
      const upstreamUrl =
        'https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=' +
        pageSize +
        '&po=1&np=1&fltt=2&invt=2&fid=f3&fs=m:90+t:' +
        sectorType +
        '&fields=f12,f14,f2,f3,f4,f5,f6,f104,f105,f106';
      try {
        const snapshot = await getResilientEastmoneyMarketSnapshot({
          cacheKey: 'boards:' + type + ':' + pageSize,
          upstreamUrl,
          targetId: `boards:${type}`,
          load:
            type === 'industry' && pageSize > 100
              ? async (url) => {
                  // Page by code so price changes cannot move rows between requests.
                  const pageUrl = url
                    .replace('fid=f3', 'fid=f12')
                    .replace('pz=' + pageSize, 'pz=100');
                  const first = await fetchEastmoneyMarketPayload(pageUrl);
                  const total = Number(first.data.total);
                  const count = Math.ceil(Math.min(total, pageSize) / 100);
                  if (!Number.isFinite(count) || count < 1)
                    throw new Error('Missing industry count');
                  const rest = await Promise.all(
                    Array.from({ length: count - 1 }, (_, i) =>
                      fetchEastmoneyMarketPayload(pageUrl.replace('pn=1', 'pn=' + (i + 2)))
                    )
                  );
                  const rows = [first, ...rest].flatMap((p) => p.data.diff);
                  const diff = [...new Map(rows.map((row) => [row.f12, row])).values()];
                  if (diff.length < Math.min(total, pageSize))
                    throw new Error('Incomplete industry snapshot');
                  diff.sort((a, b) => Number(b.f3) - Number(a.f3));
                  return { data: { total, diff: diff.slice(0, pageSize) } };
                }
              : undefined
        });
        const diff = snapshot.payload?.data?.diff;
        if (!Array.isArray(diff) || diff.length === 0) {
          throw new Error('Eastmoney returned an empty board snapshot.');
        }
        jsonResponse(res, 200, {
          ok: true,
          data: snapshot.payload,
          meta: {
            source: '东方财富公开板块行情',
            updatedAt: snapshot.fetchedAt,
            freshness: snapshot.freshness
          }
        });
      } catch (error) {
        if (type !== 'industry') throw error;
        const domestic = await sinaIndustries(pageSize).catch(() => null);
        if (domestic) {
          jsonResponse(res, 200, { ok: true, ...domestic });
          return;
        }
        const fallback = await getYahooSectorBoards();
        jsonResponse(res, 200, {
          ok: true,
          data: fallback.data,
          meta: {
            ...fallback.meta,
            fallback: true
          }
        });
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/market/eastmoney/board-stocks') {
      const code = normalizeEastmoneyBoardCode(url.searchParams.get('code'));
      const pageSize = Math.min(8, Math.max(1, Number(url.searchParams.get('pageSize') || 3) || 3));
      if (!code) {
        jsonResponse(res, 400, { ok: false, message: 'Missing Eastmoney board code.' });
        return;
      }
      const upstreamUrl =
        'https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=' +
        pageSize +
        '&po=1&np=1&fltt=2&invt=2&fid=f3&fs=b:' +
        code +
        '&fields=f12,f14,f2,f3,f4';
      const snapshot = await getResilientEastmoneyMarketSnapshot({
        cacheKey: 'board-stocks:' + code + ':' + pageSize,
        upstreamUrl,
        targetId: `board-stocks:${code}`
      });
      jsonResponse(res, 200, {
        ok: true,
        data: snapshot.payload,
        meta: {
          source: '东方财富公开成分股行情',
          updatedAt: snapshot.fetchedAt,
          freshness: snapshot.freshness
        }
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/eastmoney/board-trend') {
      const code = normalizeEastmoneyBoardCode(url.searchParams.get('code'));
      if (!code) {
        jsonResponse(res, 400, { ok: false, message: 'Missing Eastmoney board code.' });
        return;
      }
      const upstreamUrl =
        'https://push2.eastmoney.com/api/qt/stock/trends2/get?secid=90.' +
        encodeURIComponent(code) +
        '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58&iscr=0&iscca=0&ndays=1';
      const payload = await getEastmoneyMarketProxyPayload('board-trend:' + code, upstreamUrl);
      jsonResponse(res, 200, { ok: true, data: payload });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/eastmoney/theme-quotes') {
      const codes = normalizeEastmoneyThemeCodes(url.searchParams.get('codes'));
      if (codes.length === 0) {
        jsonResponse(res, 400, { ok: false, message: 'Missing Eastmoney theme codes.' });
        return;
      }
      const secIds = codes.map((code) => '90.' + code).join(',');
      const upstreamUrl =
        'https://push2.eastmoney.com/api/qt/ulist.np/get?secids=' +
        encodeURIComponent(secIds) +
        '&fields=f12,f13,f14,f2,f3,f4,f5,f6,f104,f105,f106&fltt=2&invt=2';
      const snapshot = await getResilientEastmoneyMarketSnapshot({
        cacheKey: 'themes:' + codes.join(','),
        upstreamUrl,
        targetId: 'themes'
      });
      jsonResponse(res, 200, {
        ok: true,
        data: snapshot.payload,
        meta: {
          source: '东方财富公开题材行情',
          updatedAt: snapshot.fetchedAt,
          freshness: snapshot.freshness
        }
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/global-quotes') {
      jsonResponse(res, 200, { ok: true, data: await getYahooGlobalMarketQuotes() });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/global-sectors') {
      const data = await getYahooSectorBoards();
      jsonResponse(res, 200, { ok: true, data: data.data, meta: data.meta });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/global-history') {
      const index = GLOBAL_MARKET_INDEXES.find(
        (item) => item.id === String(url.searchParams.get('id') || '').trim()
      );
      const dates = resolveEastmoneyHistoryDates(url.searchParams);
      if (!index || !dates) {
        jsonResponse(res, 400, {
          ok: false,
          message: 'Missing or invalid global market history parameters.'
        });
        return;
      }
      const data = await getYahooGlobalMarketHistory(index, dates);
      jsonResponse(res, 200, {
        ok: true,
        data,
        meta: {
          id: index.id,
          symbol: index.symbol,
          start: dates.start,
          end: dates.end,
          range: dates.range
        }
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/market/global-trend') {
      const index = GLOBAL_MARKET_INDEXES.find(
        (item) => item.id === String(url.searchParams.get('id') || '').trim()
      );
      if (!index) {
        jsonResponse(res, 400, {
          ok: false,
          message: 'Missing or invalid global market trend parameters.'
        });
        return;
      }
      const data = await getYahooGlobalMarketTrend(index);
      jsonResponse(res, 200, {
        ok: true,
        data,
        meta: { id: index.id, symbol: index.symbol, interval: '5m', range: '1d' }
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/setup/initialize') {
      const currentSetup = await getDatabaseSetupStatus();
      if (currentSetup.initialized && !requireApiToken(req, res)) {
        return;
      }

      const body = await readJsonBody(req);
      const initialization = await initializeDatabaseProvider({
        provider: body.provider,
        validateProvider: validateDatabaseProvider
      });
      const setup = await getDatabaseSetupStatus();
      jsonResponse(res, 200, { ok: true, ...setup, created: initialization.created });
      return;
    }

    if (
      pathname === '/auth/status' ||
      pathname.startsWith('/auth/passkeys/') ||
      pathname === '/auth/me' ||
      pathname === '/auth/register' ||
      pathname === '/auth/login' ||
      pathname === '/auth/logout' ||
      pathname === '/auth/forgot-password' ||
      pathname === '/auth/reset-password' ||
      pathname === '/auth/profile' ||
      pathname === '/auth/change-password' ||
      pathname === '/auth/verify-password' ||
      pathname === '/auth/revoke-sessions' ||
      pathname === '/auth/sessions' ||
      pathname.startsWith('/auth/sessions/')
    ) {
      const setup = await getDatabaseSetupStatus();
      if (!setup.initialized || setup.configurationMismatch) {
        jsonResponse(res, 409, { ok: false, message: '请先完成数据库初始化。' });
        return;
      }
      await migrateRelationalDatabase(setup.provider);
      const provider = setup.provider;

      if (req.method === 'POST' && pathname.startsWith('/auth/passkeys/')) {
        const action = pathname.slice('/auth/passkeys/'.length);
        let site;
        try {
          site = passkeySite(req.headers.origin);
        } catch {
          jsonResponse(res, 403, { ok: false, message: 'PASSKEY_ORIGIN' });
          return;
        }
        const login = action === 'login' || action === 'login-options';
        const session = login ? undefined : await requireUserSession(req, res, provider);
        if (!login && !session) return;
        const limit = loginRateLimit(req, 'passkeys:' + (session?.user.id || 'login'));
        if (limit.blocked) {
          jsonResponse(res, 429, { ok: false, message: 'PASSKEY_LIMIT' });
          return;
        }
        const input = await readJsonBody(req);
        const cookieName = site.origin.startsWith('https:') ? '__Host-lf-passkey' : 'lf-passkey';
        const headers = { 'Cache-Control': 'no-store' };
        try {
          const result = await passkeyAction({
            action,
            site,
            provider,
            session,
            input,
            ticket: readCookies(req)[cookieName],
            clientInfo: requestClientInfo(req)
          });
          if (result.ticket) {
            headers['Set-Cookie'] =
              cookieName +
              '=' +
              result.ticket +
              '; Path=/; Max-Age=120; HttpOnly; SameSite=Strict' +
              (site.origin.startsWith('https:') ? '; Secure' : '');
            jsonResponse(res, 200, { options: result.options }, headers);
          } else if (result.session) {
            headers['Set-Cookie'] = sessionCookie(
              req,
              result.session.token,
              result.session.expiresAt
            );
            loginFailures.delete(limit.key);
            jsonResponse(res, 200, { ok: true, user: result.user }, headers);
          } else jsonResponse(res, 200, result, headers);
        } catch {
          recordLoginFailure(limit.key);
          jsonResponse(res, 400, { ok: false, message: 'PASSKEY_FAILED' });
        }
        return;
      }

      if (req.method === 'GET' && pathname === '/auth/status') {
        jsonResponse(res, 200, {
          ok: true,
          ...(await getAuthStatus(
            provider,
            readSessionToken(req),
            process.env,
            requestClientInfo(req)
          ))
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/auth/me') {
        const session = await requireUserSession(req, res, provider);
        if (!session) return;
        jsonResponse(res, 200, { ok: true, user: session.user });
        return;
      }

      if (req.method === 'POST' && pathname === '/auth/register') {
        const result = await registerUser(
          provider,
          await readJsonBody(req),
          process.env,
          requestClientInfo(req)
        );
        jsonResponse(
          res,
          200,
          { ok: true, user: result.user, claimedLegacyData: result.claimedLegacyData },
          {
            'Set-Cookie': sessionCookie(req, result.session.token, result.session.expiresAt)
          }
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/auth/login') {
        const body = await readJsonBody(req);
        const limit = loginRateLimit(req, body?.email);
        if (limit.blocked) {
          jsonResponse(
            res,
            429,
            { ok: false, message: '登录尝试过于频繁，请稍后再试。' },
            { 'Retry-After': String(limit.retryAfter) }
          );
          return;
        }
        try {
          const result = await loginUser(provider, body, process.env, requestClientInfo(req));
          loginFailures.delete(limit.key);
          jsonResponse(
            res,
            200,
            { ok: true, user: result.user },
            {
              'Set-Cookie': sessionCookie(req, result.session.token, result.session.expiresAt)
            }
          );
        } catch (error) {
          recordLoginFailure(limit.key);
          throw error;
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/auth/logout') {
        await logoutSession(provider, readSessionToken(req));
        jsonResponse(res, 200, { ok: true }, { 'Set-Cookie': clearedSessionCookie(req) });
        return;
      }

      if (req.method === 'POST' && pathname === '/auth/forgot-password') {
        const body = await readJsonBody(req);
        const limit = consumeFixedWindowLimit(
          passwordResetRequestLimits,
          loginRateLimitKey(req, body?.email),
          5,
          60 * 60 * 1000
        );
        if (limit.blocked) {
          jsonResponse(
            res,
            429,
            { ok: false, message: '密码重置请求过于频繁,请稍后再试。' },
            { 'Retry-After': String(limit.retryAfter) }
          );
          return;
        }
        if (!isPasswordResetEmailConfigured(process.env)) {
          jsonResponse(res, 503, {
            ok: false,
            message: '密码重置邮件服务尚未配置,请联系管理员。'
          });
          return;
        }

        const resetRequest = await requestPasswordReset(provider, body);
        if (resetRequest) {
          try {
            await sendPasswordResetEmail({
              to: resetRequest.email,
              token: resetRequest.token,
              expiresMinutes: resetRequest.expiresMinutes
            });
          } catch (error) {
            await discardPasswordResetToken(provider, resetRequest.token);
            throw error;
          }
        }
        jsonResponse(res, 200, {
          ok: true,
          message: '如果该邮箱已注册,密码重置邮件将在几分钟内送达。'
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/auth/reset-password') {
        const body = await readJsonBody(req);
        const limit = consumeFixedWindowLimit(
          passwordResetSubmitLimits,
          loginRateLimitKey(req, body?.token),
          10,
          15 * 60 * 1000
        );
        if (limit.blocked) {
          jsonResponse(
            res,
            429,
            { ok: false, message: '密码重置尝试过于频繁,请稍后再试。' },
            { 'Retry-After': String(limit.retryAfter) }
          );
          return;
        }
        await resetPasswordWithToken(provider, body);
        jsonResponse(res, 200, { ok: true }, { 'Set-Cookie': clearedSessionCookie(req) });
        return;
      }

      const session = await requireUserSession(req, res, provider);
      if (!session) return;

      if (req.method === 'GET' && pathname === '/auth/sessions') {
        jsonResponse(res, 200, await getUserSessions(provider, session));
        return;
      }

      const revokeSessionMatch = pathname.match(/^\/auth\/sessions\/([^/]+)\/revoke$/);
      if (req.method === 'POST' && revokeSessionMatch) {
        jsonResponse(res, 200, await revokeUserSession(provider, session, revokeSessionMatch[1]));
        return;
      }

      if (req.method === 'POST' && pathname === '/auth/profile') {
        jsonResponse(res, 200, await updateUserProfile(provider, session, await readJsonBody(req)));
        return;
      }

      if (req.method === 'POST' && pathname === '/auth/change-password') {
        jsonResponse(res, 200, await changePassword(provider, session, await readJsonBody(req)));
        return;
      }

      if (req.method === 'POST' && pathname === '/auth/verify-password') {
        jsonResponse(
          res,
          200,
          await verifyCurrentPassword(provider, session, await readJsonBody(req))
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/auth/revoke-sessions') {
        jsonResponse(res, 200, await revokeOtherSessions(provider, session));
        return;
      }

      jsonResponse(res, 405, { ok: false, message: 'Auth method is not allowed.' });
      return;
    }

    // SQL is the application's source of truth. Business data requires a user
    // session; the service API token remains reserved for infrastructure routes.
    if (req.method === 'GET' && pathname === '/data/bootstrap') {
      const setup = await getDatabaseSetupStatus();
      if (!setup.initialized || setup.configurationMismatch) {
        jsonResponse(res, 409, {
          ok: false,
          message: 'Database provider has not been initialized.'
        });
        return;
      }
      await migrateRelationalDatabase(setup.provider);
      const session = await requireUserSession(req, res, setup.provider);
      if (!session) return;
      jsonResponse(
        res,
        200,
        await getRelationalBootstrap(setup.provider, process.env, session.user.ledgerUserId)
      );
      return;
    }

    if (req.method === 'GET' && pathname === '/data/status') {
      const setup = await getDatabaseSetupStatus();
      if (!setup.initialized || setup.configurationMismatch) {
        jsonResponse(res, 409, {
          ok: false,
          message: 'Database provider has not been initialized.'
        });
        return;
      }
      await migrateRelationalDatabase(setup.provider);
      const session = await requireUserSession(req, res, setup.provider);
      if (!session) return;
      jsonResponse(
        res,
        200,
        await getRelationalDataStatus(setup.provider, process.env, session.user.ledgerUserId)
      );
      return;
    }

    if (req.method === 'POST' && pathname === '/data/reset') {
      const setup = await getDatabaseSetupStatus();
      if (!setup.initialized || setup.configurationMismatch) {
        jsonResponse(res, 409, {
          ok: false,
          message: 'Database provider has not been initialized.'
        });
        return;
      }
      await migrateRelationalDatabase(setup.provider);
      const session = await requireUserSession(req, res, setup.provider);
      if (!session) return;
      try {
        const result = await resetRelationalData(
          setup.provider,
          process.env,
          session.user.ledgerUserId
        );
        jsonResponse(res, 200, result);
      } catch (error) {
        console.error('[/api/data/reset] Error during database reset:', error);
        jsonResponse(res, 500, {
          ok: false,
          message: '重置数据库失败,请稍后重试。'
        });
      }
      return;
    }

    if ((req.method === 'PUT' || req.method === 'POST') && pathname === '/data/import') {
      const setup = await getDatabaseSetupStatus();
      if (!setup.initialized || setup.configurationMismatch) {
        jsonResponse(res, 409, {
          ok: false,
          message: 'Database provider has not been initialized.'
        });
        return;
      }
      await migrateRelationalDatabase(setup.provider);
      const session = await requireUserSession(req, res, setup.provider);
      if (!session) return;
      /*
       * 乐观并发:客户端把「它加载时看到的版本」(bootstrap 里的 updatedAt)随上传一起带来。
       * 如果服务端现在的版本已经不是那个,说明**另一个窗口/设备在这个窗口里写过** ——
       * 而导入是「整份替换」(先删光该用户的行再按快照重插),照收就会把那边的改动删掉,
       * 且不会有任何报错。所以这里直接拒绝,让客户端刷新后重来。
       *
       * 不带头部的调用方(旧客户端、脚本、测试)保持原行为 —— 这是**可选**的防护,不是强制协议。
       */
      const baseRevision = String(req.headers['x-ledger-base-revision'] || '').trim();
      if (baseRevision) {
        const currentStatus = await getRelationalDataStatus(
          setup.provider,
          process.env,
          session.user.ledgerUserId
        );
        const currentRevision = String(currentStatus?.updatedAt || '').trim();
        if (currentRevision && currentRevision !== baseRevision) {
          jsonResponse(res, 409, {
            ok: false,
            message:
              '账本已被另一个窗口或设备改动,本次上传已拒绝,以免覆盖那些改动。请刷新页面后再继续。'
          });
          return;
        }
      }
      try {
        let payload;
        try {
          payload = await readJsonBody(req);
        } catch {
          jsonResponse(res, 400, {
            ok: false,
            message: '请求体不是合法的 JSON,已拒绝导入。'
          });
          return;
        }
        const payloadError = relationalImportPayloadError(payload);
        if (payloadError) {
          jsonResponse(res, 400, {
            ok: false,
            message: `${payloadError}已拒绝写入以避免清空账本。`
          });
          return;
        }
        const result = await replaceRelationalData(
          setup.provider,
          payload,
          process.env,
          session.user.ledgerUserId
        );
        jsonResponse(res, 200, result);
      } catch (error) {
        const conflictMessage = relationalImportConflictMessage(error);
        if (conflictMessage) {
          console.warn(
            '[/api/data/import] Ledger id conflict, rejected without writing:',
            error?.message
          );
          jsonResponse(res, 409, { ok: false, message: conflictMessage });
          return;
        }
        console.error('[/api/data/import] Error during data import:', error);
        jsonResponse(res, 500, {
          ok: false,
          message: '导入账本数据失败,请稍后重试。'
        });
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/data/export/sql') {
      const setup = await getDatabaseSetupStatus();
      if (!setup.initialized || setup.configurationMismatch) {
        jsonResponse(res, 409, {
          ok: false,
          message: 'Database provider has not been initialized.'
        });
        return;
      }
      await migrateRelationalDatabase(setup.provider);
      const session = await requireUserSession(req, res, setup.provider);
      if (!session) return;
      const exportFile =
        setup.provider === 'sqlite'
          ? await createSqliteDatabaseExport(process.env, session.user.ledgerUserId)
          : await createMysqlSqlExport(process.env, session.user.ledgerUserId);
      sqlExportResponse(res, exportFile, setup.provider);
      return;
    }

    if (
      (req.method === 'POST' || req.method === 'PUT') &&
      ['/snapshots', '/snapshots/upload', '/mysql/snapshots', '/mysql/snapshots/upload'].includes(
        pathname
      )
    ) {
      const provider = await getActiveDatabaseProvider();
      const session = await requireUserSession(req, res, provider);
      if (!session) return;
      jsonResponse(
        res,
        200,
        await saveSnapshot(await readJsonBody(req), session.user.ledgerUserId)
      );
      return;
    }

    if (
      req.method === 'GET' &&
      ['/snapshots/latest', '/mysql/snapshots/latest'].includes(pathname)
    ) {
      const provider = await getActiveDatabaseProvider();
      const session = await requireUserSession(req, res, provider);
      if (!session) return;
      jsonResponse(res, 200, await getLatestSnapshot(session.user.ledgerUserId));
      return;
    }

    if (!requireApiToken(req, res)) {
      return;
    }

    if (req.method === 'GET' && pathname === '/database/schema-status') {
      const provider = await getActiveDatabaseProvider();
      jsonResponse(res, 200, {
        ok: true,
        ...(await getRelationalDatabaseStatus(provider))
      });
      return;
    }

    if (pathname === '/webdav' || pathname.startsWith('/webdav/')) {
      await proxyWebdavRequest(req, res, url, pathname);
      return;
    }

    if (
      (req.method === 'POST' || req.method === 'PUT') &&
      ['/conn/test', '/connection/test', '/db/connection/test'].includes(pathname)
    ) {
      jsonResponse(res, 200, await testActiveDatabaseConnection());
      return;
    }

    jsonResponse(res, 404, { ok: false, message: 'Route not found.' });
  } catch (error) {
    jsonResponse(res, statusForError(error), {
      ok: false,
      message: error instanceof Error ? error.message : 'Unexpected server error.'
    });
  }
}

export function createLedgerFlowServer() {
  return http.createServer(handleRequest);
}

export function resolveApiPort(env = process.env) {
  for (const value of [env.LEDGERFLOW_API_PORT, env.PORT, DEFAULT_PORT]) {
    const port = Number(value);
    if (Number.isInteger(port) && port > 0 && port <= 65535) return port;
  }
  return DEFAULT_PORT;
}

const entryUrl = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (import.meta.url === entryUrl) {
  const port = resolveApiPort();
  const host = String(process.env.LEDGERFLOW_API_HOST || DEFAULT_HOST).trim() || DEFAULT_HOST;
  createLedgerFlowServer().listen(port, host, () => {
    console.log(`LedgerFlow API listening on http://${host}:${port}`);
  });
}
