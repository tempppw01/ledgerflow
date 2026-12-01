import assert from 'node:assert/strict';
import test from 'node:test';
import { createLedgerFlowServer } from './mysqlSnapshotServer.js';

async function closeServer(server) {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
}

test('fund realtime endpoint falls back to Tonghuashun when Eastmoney is unavailable', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (input) => {
    const url = String(input);
    if (url.includes('eastmoney.com')) {
      throw new Error('Eastmoney network error');
    }
    if (url.includes('fund.10jqka.com.cn')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              code: '004856',
              name: '广发中证全指建筑材料指数A',
              enddate: '2026-07-31',
              net: '0.8040',
              rate: '-0.20'
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected upstream: ${url}`);
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/market/fund-realtime?code=004856`
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body.data, {
      fundcode: '004856',
      name: '广发中证全指建筑材料指数A',
      jzrq: '2026-07-31',
      dwjz: '0.8040',
      gsz: '0.8040',
      gszzl: '-0.20',
      gztime: '2026-07-31'
    });
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});

test('GitHub releases endpoint proxies the public release list and clamps page size', async () => {
  const originalFetch = global.fetch;
  let upstreamUrl;
  global.fetch = async (input, options) => {
    upstreamUrl = String(input);
    assert.equal(options.headers.Accept, 'application/vnd.github+json');
    assert.equal(options.headers['User-Agent'], 'LedgerFlow');
    return new Response(JSON.stringify([{ tag_name: 'v1.2.3' }]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/github/releases?per_page=999`
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
    assert.deepEqual(await response.json(), [{ tag_name: 'v1.2.3' }]);
    assert.equal(
      upstreamUrl,
      'https://api.github.com/repos/tempppw01/ledgerflow/releases?per_page=100'
    );
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});

test('global market endpoint aggregates US, Japan and Korea indexes through Yahoo Finance', async () => {
  const originalFetch = global.fetch;
  // 指数与 ETF 都会被请求(美股指数没有盘前/盘后,改用对应 ETF),所以两种 URL 都要接受
  const etfSymbols = new Set(['DIA', 'SPY', 'QQQ']);
  const etfRequests = [];
  global.fetch = async (input) => {
    const url = String(input);
    assert.match(url, /query1\.finance\.yahoo\.com\/v8\/finance\/chart\//i);
    const symbol = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');

    if (etfSymbols.has(symbol)) {
      etfRequests.push(symbol);
      assert.match(url, /includePrePost=true/, 'ETF 请求必须带 includePrePost=true,否则拿不到盘前/盘后');
      // 用相对当前时间构造窗口,保证 now 落在盘前时段内 —— 结果确定,不依赖运行时刻
      const now = Math.floor(Date.now() / 1000);
      return new Response(
        JSON.stringify({
          chart: {
            result: [
              {
                meta: {
                  chartPreviousClose: 90,
                  currentTradingPeriod: {
                    pre: { start: now - 600, end: now + 600 },
                    regular: { start: now + 600, end: now + 3600 },
                    post: { start: now + 3600, end: now + 7200 }
                  }
                },
                timestamp: [now - 60, now - 30],
                indicators: { quote: [{ close: [91, 92] }] }
              }
            ]
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const names = {
      '^DJI': 'Dow Jones Industrial Average',
      '^GSPC': 'S&P 500',
      '^IXIC': 'NASDAQ Composite',
      '^NDX': 'NASDAQ 100',
      '^N225': 'Nikkei 225',
      '^KS11': 'KOSPI Composite Index'
    };
    return new Response(
      JSON.stringify({
        chart: {
          result: [
            {
              meta: {
                shortName: names[symbol],
                regularMarketPrice: 100,
                regularMarketChange: 1.5,
                regularMarketChangePercent: 1.5,
                chartPreviousClose: 98.5,
                regularMarketDayHigh: 101,
                regularMarketDayLow: 97
              },
              timestamp: [Date.parse('2026-08-07T08:00:00Z') / 1000],
              indicators: { quote: [{ close: [100], high: [101], low: [97] }] }
            }
          ]
        }
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/market/global-quotes`
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.source, 'Yahoo Finance');
    assert.equal(body.data.quotes.length, 6);
    assert.deepEqual(body.data.quotes[0], {
      id: 'us-dow',
      market: '美股',
      name: 'Dow Jones Industrial Average',
      symbol: '^DJI',
      value: 100,
      change: 1.5,
      changePercent: 1.5,
      high: 101,
      low: 97,
      previousClose: 98.5,
      updatedAt: '2026-08-07T08:00:00.000Z',
      source: 'Yahoo Finance',
      // 盘前/盘后:美股指数用对应 ETF 的价格代替(mock 里 now 落在盘前窗口内)
      extended: {
        session: 'pre',
        symbol: 'DIA',
        price: 92,
        change: 2,
        changePercent: (2 / 90) * 100,
        previousClose: 90,
        updatedAt: new Date((Math.floor(Date.now() / 1000) - 30) * 1000).toISOString()
      }
    });

    // 四个美股指数各拉一次对应 ETF;日经/韩国综合不是美股,不发 ETF 请求
    assert.deepEqual([...etfRequests].sort(), ['DIA', 'QQQ', 'QQQ', 'SPY']);
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});

test('global sector endpoint aggregates Yahoo industry ETFs', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (input) => {
    const url = String(input);
    assert.match(url, /query1\.finance\.yahoo\.com\/v8\/finance\/chart\/XL/i);
    const symbol = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    return new Response(
      JSON.stringify({
        chart: {
          result: [
            {
              meta: {
                shortName: symbol,
                regularMarketPrice: 200,
                regularMarketChange: 2.5,
                regularMarketChangePercent: 1.25,
                chartPreviousClose: 197.5,
                regularMarketDayHigh: 201,
                regularMarketDayLow: 198
              },
              timestamp: [Date.parse('2026-08-07T20:00:00Z') / 1000],
              indicators: { quote: [{ close: [200], high: [201], low: [198] }] }
            }
          ]
        }
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/market/global-sectors`
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.meta.source, 'Yahoo Finance 行业 ETF');
    assert.equal(body.data.total, 11);
    assert.deepEqual(body.data.diff[0].f12, 'YF:XLK');
    assert.deepEqual(body.data.diff[0].f14, '科技');
    assert.equal(typeof body.data.diff[0].f2, 'number');
    assert.equal(typeof body.data.diff[0].f3, 'number');
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});

test('industry board endpoint falls back to Yahoo sector ETFs when Eastmoney is unavailable', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (input) => {
    const url = String(input);
    if (url.includes('eastmoney.com')) {
      throw new Error('Eastmoney unavailable');
    }
    assert.match(url, /query1\.finance\.yahoo\.com\/v8\/finance\/chart\/XL/i);
    const symbol = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    return new Response(
      JSON.stringify({
        chart: {
          result: [
            {
              meta: {
                shortName: symbol,
                regularMarketPrice: 200,
                regularMarketChange: 2.5,
                regularMarketChangePercent: 1.25,
                chartPreviousClose: 197.5
              },
              timestamp: [Date.parse('2026-08-07T20:00:00Z') / 1000],
              indicators: { quote: [{ close: [200] }] }
            }
          ]
        }
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/market/eastmoney/boards?type=industry&pageSize=199`
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.meta.fallback, true);
    assert.equal(body.meta.source, 'Yahoo Finance 行业 ETF');
    assert.equal(body.data.total, 11);
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});

test('global market history endpoint proxies Yahoo daily candles for simulation', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (input) => {
    const url = String(input);
    assert.match(url, /query1\.finance\.yahoo\.com\/v8\/finance\/chart\/%5EDJI/);
    assert.match(url, /interval=1d/);
    return new Response(
      JSON.stringify({
        chart: {
          result: [
            {
              timestamp: [Date.parse('2026-01-02T21:00:00Z') / 1000, Date.parse('2026-01-05T21:00:00Z') / 1000],
              indicators: {
                quote: [
                  {
                    open: [100, 105],
                    close: [102, 107],
                    high: [103, 108],
                    low: [99, 104],
                    volume: [1000, 1200]
                  }
                ]
              }
            }
          ]
        }
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/market/global-history?id=us-dow&start=2026-01-01&end=2026-01-05`
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.meta.symbol, '^DJI');
    assert.deepEqual(body.data.points, [
      {
        date: '2026-01-02',
        value: 102,
        open: 100,
        high: 103,
        low: 99,
        changePercent: null,
        volume: 1000,
        amount: null
      },
      {
        date: '2026-01-05',
        value: 107,
        open: 105,
        high: 108,
        low: 104,
        changePercent: (107 - 102) / 102 * 100,
        volume: 1200,
        amount: null
      }
    ]);
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});

test('A-share market history endpoint proxies daily kline ranges', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (input) => {
    const url = String(input);
    assert.match(url, /push2his\.eastmoney\.com\/api\/qt\/stock\/kline\/get/);
    assert.match(url, /secid=1\.000001/);
    assert.match(url, /beg=20260101/);
    assert.match(url, /end=20260807/);
    return new Response(
      JSON.stringify({
        data: {
          code: '000001',
          name: '上证指数',
          klines: ['2026-08-07,3980,4000,4010,3970,120000,300000000,1.00,0.50,20,0.80']
        }
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/market/eastmoney/history?secid=1.000001&start=2026-01-01&end=2026-08-07`
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.meta.secId, '1.000001');
    assert.equal(body.meta.start, '20260101');
    assert.equal(body.meta.end, '20260807');
    assert.equal(body.data.data.klines.length, 1);
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});

test('Eastmoney board stocks endpoint proxies constituents for a board', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (input) => {
    const url = String(input);
    assert.match(url, /push2\.eastmoney\.com\/api\/qt\/clist\/get/);
    assert.match(url, /fs=b%3ABK9999|fs=b:BK9999/);
    assert.match(url, /pz=3/);
    return new Response(
      JSON.stringify({
        data: {
          diff: [{ f12: '300001', f14: '示例公司', f2: 20, f3: 3.2, f4: 0.62 }]
        }
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/market/eastmoney/board-stocks?code=bk9999&pageSize=3`
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body.data.data.diff, [
      { f12: '300001', f14: '示例公司', f2: 20, f3: 3.2, f4: 0.62 }
    ]);
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});

test('Eastmoney board trend endpoint proxies intraday industry line data', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (input) => {
    const url = String(input);
    assert.match(url, /push2\.eastmoney\.com\/api\/qt\/stock\/trends2\/get\?secid=90\.BK9999/);
    return new Response(
      JSON.stringify({ data: { code: 'BK9999', trends: ['09:30,1000', '09:31,1002'] } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/market/eastmoney/board-trend?code=bk9999`
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.data.data.trends, ['09:30,1000', '09:31,1002']);
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});

test('global market trend parser omits Yahoo null candle values instead of drawing fake zero candles', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (input) => {
    const url = String(input);
    assert.match(url, /query1\.finance\.yahoo\.com\/v8\/finance\/chart\/%5EDJI\?interval=5m&range=1d/);
    return new Response(
      JSON.stringify({
        chart: {
          result: [{
            timestamp: [Date.parse('2026-09-24T13:30:00Z') / 1000, Date.parse('2026-09-24T13:35:00Z') / 1000, Date.parse('2026-09-24T13:40:00Z') / 1000],
            indicators: { quote: [{
              open: [100, null, 102],
              high: [101, null, 103],
              low: [99, null, 101],
              close: [100.5, null, 102.5],
              volume: [1000, null, 1500]
            }] }
          }]
        }
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const server = createLedgerFlowServer();
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/market/global-trend?id=us-dow`
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.points.length, 2);
    assert.deepEqual(body.data.points.map((point) => point.value), [100.5, 102.5]);
    assert.ok(body.data.points.every((point) => point.high >= point.low));
  } finally {
    global.fetch = originalFetch;
    await closeServer(server);
  }
});
