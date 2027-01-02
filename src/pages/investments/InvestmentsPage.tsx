import { toLocalDateKey } from '../../shared/lib/localDate';
import { roundMoney } from '../../shared/lib/money';
import { calculateMonthlyCashflow } from '../../features/investments/model/monthlyCashflow';
import {
  type CSSProperties,
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent,
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import type {
  InvestmentCategory,
  InvestmentFundAnalysis,
  InvestmentPosition,
  InvestmentWatchItem
} from '../../entities/investment/types';
import { sendAiChatStream } from '../../features/assistant/api/openaiCompatibleClient';
import { useTranslation } from 'react-i18next';
import { ChartNoAxesCombined, Layers, Star, Newspaper, Search, X } from 'lucide-react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MarketFlag } from './MarketFlag';
import { useTFallback, type TfFallback } from '../../shared/lib/useTFallback';
import { useRovingTabNavigation } from '../../shared/hooks/useRovingTabNavigation';
import { describeRequestFailure } from '../../shared/lib/requestErrorText';

/**
 * 行情/资讯类请求失败时的可读文案。
 *
 * 这几处原来是 `error instanceof Error ? error.message : '兜底文案'` ——
 * 于是断网时把浏览器内部的 `Failed to fetch` 直接显示在空状态里(以及 toast 上),
 * 与登录页是同一个缺陷。统一走 describeRequestFailure:
 * 服务端给的业务文案保留,网络层失败换成可读文案。
 */
function describeMarketFailure(
  reason: unknown,
  tf: TfFallback,
  copy: { network: [string, string]; httpStatus: [string, string] }
): string {
  return describeRequestFailure(reason, tf, {
    networkKey: copy.network[0],
    networkFallback: copy.network[1],
    httpStatusKey: copy.httpStatus[0],
    httpStatusFallback: copy.httpStatus[1]
  });
}

/** 跟随界面语言的日期时间 locale(从 useTranslation() 取语言,避免模块级 i18n 单例副作用) */
function toLocaleLanguage(language: string | undefined): string {
  return String(language || '').startsWith('en') ? 'en-US' : 'zh-CN';
}
import { InvestmentChatPanel } from '../../features/assistant/investment-chat/InvestmentChatPanel';
import { ChatSparklesIcon } from '../../features/assistant/ui/chatIcons';
import { DatePicker } from '../../shared/ui/DatePicker';
import { PlainMarketBriefingPanel, type MarketInsightStatus } from './PlainMarketBriefingPanel';
import { isPolicySignal } from '../../features/investments/model/plainBriefing';
import { formatMarketPercent } from './marketFormat';
import {
  fetchEastmoneyFundSnapshot,
  fetchEastmoneyHoldingStockQuotes,
  type EastmoneyHoldingStockQuote
} from '../../features/investments/api/eastmoneyFundClient';
import {
  EASTMONEY_MARKET_INDEXES,
  EASTMONEY_MARKET_NEWS_CATEGORIES,
  EASTMONEY_MARKET_THEMES,
  GLOBAL_MARKET_INDEXES,
  fetchEastmoneyMarketBoardsSnapshot,
  fetchEastmoneyMarketThemeBoardsSnapshot,
  fetchGlobalMarketSectorBoards,
  fetchEastmoneyMarketBoardConstituents,
  fetchEastmoneyMarketBoardTrend,
  fetchEastmoneyIndexHistory,
  fetchEastmoneyMarketOverview,
  fetchEastmoneyMarketNews,
  fetchEastmoneyStockSearch,
  fetchGlobalMarketHistory,
  fetchGlobalMarketOverview,
  fetchGlobalMarketTrend,
  type EastmoneyMarketBoard,
  type EastmoneyMarketConstituent,
  type EastmoneyMarketHistoryPoint,
  type EastmoneyMarketHistoryRange,
  type EastmoneyMarketOverview,
  type EastmoneyMarketNewsItem,
  type EastmoneyMarketQuote,
  type EastmoneyStockSearchResult,
  type EastmoneyMarketTheme,
  type EastmoneyMarketTrendPoint,
  type GlobalMarketTrendPoint,
  type GlobalMarketQuote,
  type MarketDataMeta
} from '../../features/investments/api/eastmoneyMarketClient';
import {
  simulateInvestmentPlan,
  type InvestmentSimulationFrequency,
  type InvestmentSimulationResult
} from '../../features/investments/model/investmentSimulator';
import { INFO_ICON_URL, ROTATE_CCW_ICON_URL } from '../../shared/config/brandAssets';
import { formatCurrencyAuto } from '../../shared/lib/format';
import { useAiSettings } from '../../shared/store/useAiSettings';
import { useAppPreferences } from '../../shared/store/useAppPreferences';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { Toast, type ToastVariant } from '../../shared/ui/Toast';
import {
  INVESTMENT_NEWS_DIGEST_LIMIT,
  buildInvestmentHoldingAskPrompt,
  buildInvestmentMarketInsightPrompt,
  buildInvestmentMarketAskPrompt,
  buildInvestmentNewsAskPrompt,
  buildInvestmentNewsDigestPrompt,
  buildInvestmentWatchAskPrompt,
  extractInvestmentMarketInsight,
  type InvestmentMarketInsight
} from './investmentAi';
import { buildTimeContext } from '../../features/assistant/workbench/workbenchUtils';
import { UsExtendedSessionStrip } from '../../features/investments/components/UsExtendedSessionStrip';
import { US_OVERNIGHT_START } from '../../features/investments/model/usExtendedSession';
import { writeCachedMarketContext } from '../../features/investments/model/investmentMarketContext';
import {
  getTimeZoneOffsetMinutes,
  getZonedClock
} from '../../features/investments/model/marketClock';

const POSITION_CATEGORY_LABELS: Record<InvestmentCategory, string> = {
  cash: '现金理财',
  'fixed-income': '固收',
  'index-fund': '指数基金',
  'active-fund': '主动基金',
  stock: '股票',
  gold: '黄金',
  other: '其他'
};

const POSITION_CATEGORY_KEYS: Record<InvestmentCategory, string> = {
  cash: 'investments.detail.category.cash',
  'fixed-income': 'investments.detail.category.fixedIncome',
  'index-fund': 'investments.detail.category.indexFund',
  'active-fund': 'investments.detail.category.activeFund',
  stock: 'investments.detail.category.stock',
  gold: 'investments.detail.category.gold',
  other: 'investments.detail.category.other'
};

function getPositionCategoryLabel(category: InvestmentCategory, tf: TfFallback): string {
  return tf(POSITION_CATEGORY_KEYS[category], POSITION_CATEGORY_LABELS[category]);
}

type WatchCategoryFilterId =
  | 'all'
  | 'stock'
  | 'index-fund'
  | 'active-fund'
  | 'fixed-income'
  | 'cash'
  | 'other';

const WATCH_CATEGORY_FILTERS: Array<{
  id: WatchCategoryFilterId;
  label: string;
  labelKey: string;
  mark: string;
  markKey: string;
}> = [
  {
    id: 'all',
    label: '全部',
    labelKey: 'investments.watchFilter.all',
    mark: '全',
    markKey: 'investments.watchFilter.allShort'
  },
  {
    id: 'stock',
    label: '个股',
    labelKey: 'investments.watchFilter.stock',
    mark: '股',
    markKey: 'investments.watchFilter.stockShort'
  },
  {
    id: 'index-fund',
    label: '指数',
    labelKey: 'investments.watchFilter.index-fund',
    mark: '指',
    markKey: 'investments.watchFilter.index-fundShort'
  },
  {
    id: 'active-fund',
    label: '主动',
    labelKey: 'investments.watchFilter.active-fund',
    mark: '主',
    markKey: 'investments.watchFilter.active-fundShort'
  },
  {
    id: 'fixed-income',
    label: '债券',
    labelKey: 'investments.watchFilter.fixed-income',
    mark: '债',
    markKey: 'investments.watchFilter.fixed-incomeShort'
  },
  {
    id: 'cash',
    label: '货币',
    labelKey: 'investments.watchFilter.cash',
    mark: '货',
    markKey: 'investments.watchFilter.cashShort'
  },
  {
    id: 'other',
    label: '其他',
    labelKey: 'investments.watchFilter.other',
    mark: '其',
    markKey: 'investments.watchFilter.otherShort'
  }
];

const WATCH_GRID_COLUMN_OPTIONS = [1, 2, 3] as const;
const NEWS_CATEGORY_KEYS: Record<string, string> = {
  'all-day': 'investments.news.catAllDay',
  focus: 'investments.news.catFocus',
  'listed-company': 'investments.news.catListedCompany',
  'china-market': 'investments.news.catChinaMarket',
  'global-market': 'investments.news.catGlobalMarket',
  commodity: 'investments.news.catCommodity',
  forex: 'investments.news.catForex',
  bond: 'investments.news.catBond',
  fund: 'investments.news.catFund'
};

const MARKET_THEME_STORAGE_KEY = 'ledgerflow-investment-market-themes-v1';

type WatchGridColumnCount = (typeof WATCH_GRID_COLUMN_OPTIONS)[number];
type WatchDisplayMode = 'grid' | 'list';
type InvestmentWorkspace = 'overview' | 'boards' | 'watchlist' | 'news';

const EMPTY_MARKET_DATA_META: MarketDataMeta = {
  // 数据占位值(不是界面文案),渲染处再做本地化
  source: '',
  updatedAt: '',
  freshness: 'stale'
};

/** 市场数据来源名;数据端未返回时用本地化占位文案 */
function formatMarketDataSource(source: string | undefined, tf: TfFallback) {
  const value = String(source || '').trim();
  return value || tf('investments.market.source.waiting', '等待行情');
}

function normalizeTrackedMarketThemes(value: unknown): EastmoneyMarketTheme[] {
  if (!Array.isArray(value)) return EASTMONEY_MARKET_THEMES;
  const themes = value
    .map((item) => {
      const source = item as Partial<EastmoneyMarketTheme>;
      const code = String(source?.code || '')
        .trim()
        .toUpperCase();
      const name = String(source?.name || '').trim();
      return /^BK\d{4}$/.test(code) && name ? { code, name } : null;
    })
    .filter((item): item is EastmoneyMarketTheme => Boolean(item));
  return Array.from(new Map(themes.map((item) => [item.code, item])).values()).slice(0, 16);
}

function readTrackedMarketThemes() {
  try {
    const stored = localStorage.getItem(MARKET_THEME_STORAGE_KEY);
    if (!stored) return EASTMONEY_MARKET_THEMES;
    return normalizeTrackedMarketThemes(JSON.parse(stored));
  } catch {
    return EASTMONEY_MARKET_THEMES;
  }
}

function formatDateTimeLabel(value?: string) {
  if (!value) return '';
  try {
    return new Date(value).toLocaleString('zh-CN', {
      hour12: false,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return value;
  }
}

function formatFundDataFreshness(value: string | undefined, tf: TfFallback) {
  if (!value) return tf('investments.detail.time.unavailable', '数据更新时间暂不可用');
  const normalizedValue = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value)
    ? value.replace(' ', 'T')
    : value;
  const date = new Date(normalizedValue);
  if (!Number.isFinite(date.getTime()))
    return tf('investments.detail.time.rawPrefix', '数据时间：{value}').replace('{value}', value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return tf('investments.detail.time.navDate', '净值日期 {year}年{month}月{day}日')
      .replace('{year}', String(date.getFullYear()))
      .replace('{month}', String(date.getMonth() + 1))
      .replace('{day}', String(date.getDate()));
  }
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const dayLabel =
    date.toDateString() === now.toDateString()
      ? tf('investments.detail.time.today', '今天')
      : date.toDateString() === yesterday.toDateString()
        ? tf('investments.detail.time.yesterday', '昨天')
        : tf('investments.detail.time.monthDay', '{month}月{day}日')
            .replace('{month}', String(date.getMonth() + 1))
            .replace('{day}', String(date.getDate()));
  const time = date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  return tf('investments.detail.time.estimateUpdated', '估值更新至{day} {time}')
    .replace('{day}', dayLabel)
    .replace('{time}', time);
}

function getAnalysisRiskLabel(
  riskLevel: InvestmentFundAnalysis['riskLevel'] | undefined,
  tf: TfFallback
) {
  if (riskLevel === 'low') return tf('investments.detail.risk.low', '偏稳');
  if (riskLevel === 'medium') return tf('investments.detail.risk.medium', '均衡');
  if (riskLevel === 'high') return tf('investments.detail.risk.high', '进取');
  return '';
}

function getAnalysisRiskClass(riskLevel?: InvestmentFundAnalysis['riskLevel']) {
  if (riskLevel === 'low') return 'is-low';
  if (riskLevel === 'medium') return 'is-medium';
  if (riskLevel === 'high') return 'is-high';
  return 'is-unknown';
}

type WatchDetailSection = {
  id:
    | 'performance'
    | 'analysis'
    | 'holdings'
    | 'assetAllocation'
    | 'industryAllocation'
    | 'buyFee'
    | 'company'
    | 'reasons'
    | 'riskNotes';
  title: string;
  kind: 'chart' | 'chips' | 'stat' | 'text';
  items: string[];
};

function compactWatchDetailSections(
  item: InvestmentWatchItem,
  tf: TfFallback
): WatchDetailSection[] {
  return [
    {
      id: 'performance' as const,
      title: tf('investments.detail.sections.performance', '历史业绩'),
      kind: 'chart' as const,
      items: item.performanceHistory || []
    },
    {
      id: 'analysis' as const,
      title: tf('investments.detail.sections.analysis', '基金分析'),
      kind: 'text' as const,
      items: item.fundAnalysis || []
    },
    {
      id: 'holdings' as const,
      title: tf('investments.detail.sections.holdings', '基金持仓'),
      kind: 'chips' as const,
      items: item.fundHoldings || []
    },
    {
      id: 'assetAllocation' as const,
      title: tf('investments.detail.sections.assetAllocation', '基金资产分布'),
      kind: 'chips' as const,
      items: item.assetAllocation || []
    },
    {
      id: 'industryAllocation' as const,
      title: tf('investments.detail.sections.industryAllocation', '行业分布'),
      kind: 'chips' as const,
      items: item.industryAllocation || []
    },
    {
      id: 'buyFee' as const,
      title: tf('investments.detail.sections.buyFee', '买入费率'),
      kind: 'stat' as const,
      items: item.buyFeeRate ? [item.buyFeeRate] : []
    },
    {
      id: 'company' as const,
      title: tf('investments.detail.sections.company', '基金公司'),
      kind: 'stat' as const,
      items: item.fundCompany ? [item.fundCompany] : []
    },
    {
      id: 'reasons' as const,
      title: tf('investments.detail.sections.reasons', '判断依据'),
      kind: 'text' as const,
      items: item.adviceReasons || []
    },
    {
      id: 'riskNotes' as const,
      title: tf('investments.detail.sections.riskNotes', '风险提示'),
      kind: 'text' as const,
      items: item.riskNotes || []
    }
  ].filter((section) => section.items.length > 0);
}

type WatchPerformancePoint = {
  label: string;
  value: number;
  caption: string;
};

type MarketTrendChartPoint = EastmoneyMarketTrendPoint & {
  x: number;
  y: number;
  index: number;
};

type GlobalMarketTrendChartPoint = GlobalMarketTrendPoint & {
  x: number;
  y: number;
  index: number;
};

type GlobalKlineChartPoint = {
  label: string;
  value: number;
  open: number;
  high: number;
  low: number;
  volume: number | null;
  x: number;
  bodyWidth: number;
  openY: number;
  highY: number;
  lowY: number;
  closeY: number;
  tone: 'is-positive' | 'is-negative' | 'is-flat';
};

function formatWatchPerformanceCaption(value: number) {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

function parseWatchPerformancePoints(items: string[]): WatchPerformancePoint[] {
  return items
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .map((item) => {
      const periodMatch = item.match(/^(近\s*\d+\s*[月周日年])\s+(-?\d+(?:\.\d+)?)%?$/);
      if (periodMatch) {
        const value = Number(periodMatch[2] || 0);
        return {
          label: periodMatch[1].replace(/\s+/g, ''),
          value,
          caption: formatWatchPerformanceCaption(value)
        };
      }

      const timestampMatch = item.match(/^(\d{10,13})\s+(-?\d+(?:\.\d+)?)%?$/);
      if (timestampMatch) {
        const timestamp = Number(timestampMatch[1]);
        const value = Number(timestampMatch[2] || 0);
        const date = new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp);
        const label = Number.isNaN(date.getTime())
          ? item
          : date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
        return {
          label,
          value,
          caption: formatWatchPerformanceCaption(value)
        };
      }

      const valueMatch = item.match(/(-?\d+(?:\.\d+)?)%$/);
      const value = valueMatch ? Number(valueMatch[1] || 0) : 0;

      return {
        label: item.slice(0, 4),
        value,
        caption: item
      };
    })
    .filter((point) => Number.isFinite(point.value));
}

function WatchPerformanceLineChart({ points }: { points: WatchPerformancePoint[] }) {
  const tf = useTFallback();
  const width = 420;
  const height = 150;
  const paddingX = 18;
  const paddingTop = 16;
  const paddingBottom = 24;
  const values = points.map((point) => point.value);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const spread = Math.max(max - min, 0.01);
  const plotHeight = height - paddingTop - paddingBottom;
  const plotWidth = width - paddingX * 2;
  const coords = points.map((point, index) => ({
    ...point,
    x: paddingX + (index / Math.max(points.length - 1, 1)) * plotWidth,
    y: paddingTop + (1 - (point.value - min) / spread) * plotHeight
  }));
  const zeroY = paddingTop + (1 - (0 - min) / spread) * plotHeight;
  const linePath = coords
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ');
  const areaPath = linePath
    ? `${linePath} L ${coords[coords.length - 1].x} ${zeroY} L ${coords[0].x} ${zeroY} Z`
    : '';

  return (
    <div className="investments-watch-performance-line">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={tf('investments.watch.performanceLineAria', '历史业绩走线图')}
      >
        <line
          className="investments-watch-performance-zero-line"
          x1={paddingX}
          x2={width - paddingX}
          y1={zeroY}
          y2={zeroY}
        />
        <path className="investments-watch-performance-area" d={areaPath} />
        <path className="investments-watch-performance-line-path" d={linePath} />
        {coords.map((point, index) => (
          <g key={`${point.label}-${index}`}>
            <circle cx={point.x} cy={point.y} r="4" />
            <text x={point.x} y={height - 6} textAnchor="middle">
              {point.label}
            </text>
          </g>
        ))}
      </svg>
      <div
        className="investments-watch-performance-values"
        aria-label={tf('investments.watch.performanceValuesAria', '历史业绩数值')}
      >
        {points.map((point, index) => (
          <span
            className={point.value >= 0 ? 'is-positive' : 'is-negative'}
            key={`${point.label}-${index}`}
          >
            <strong>{point.label}</strong>
            <em>{point.caption}</em>
          </span>
        ))}
      </div>
    </div>
  );
}

function getWatchSectionClassName(kind: WatchDetailSection['kind']) {
  if (kind === 'chart') return 'is-chart';
  if (kind === 'chips') return 'is-chips';
  if (kind === 'stat') return 'is-stat';
  return 'is-text';
}

function formatWatchPreviewItem(value: string) {
  const text = String(value || '').trim();
  if (!text) return '';

  const timestampMatch = text.match(/^(\d{10,13})\s+(-?\d+(?:\.\d+)?)%?$/);
  if (timestampMatch) {
    const timestamp = Number(timestampMatch[1]);
    const metric = Number(timestampMatch[2] || 0);
    const date = new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp);
    if (!Number.isNaN(date.getTime())) {
      return `${date.toLocaleDateString('zh-CN', {
        month: '2-digit',
        day: '2-digit'
      })} ${metric.toFixed(2)}`;
    }
  }

  return text;
}

function getFundHoldingStockCode(value: string) {
  const match = String(value || '').match(/(?:\(|（)?(\d{6})(?:\)|）)?/);
  return match?.[1] || '';
}

function formatFundHoldingStockName(value: string, quote?: EastmoneyHoldingStockQuote) {
  const original = formatWatchPreviewItem(value);
  const code = getFundHoldingStockCode(original);
  const withoutCode = original
    .replace(new RegExp(`[（(]?${code || '\\d{6}'}[）)]?`), '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!quote?.name) return withoutCode || original;
  if (!withoutCode || withoutCode === quote.name) return quote.name;
  if (withoutCode.startsWith(quote.name)) return withoutCode;
  return `${quote.name} ${withoutCode}`.trim();
}

function getFundHoldingStockSecId(code: string) {
  if (!/^\d{6}$/.test(code)) return '';
  return /^(600|601|603|605|688|689|900)/.test(code) ? `1.${code}` : `0.${code}`;
}

function formatHoldingStockChange(value?: number | null) {
  if (typeof value !== 'number') return '--';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function WatchHoldingQuoteList({
  holdings,
  quotesByCode
}: {
  holdings: string[];
  quotesByCode: Map<string, EastmoneyHoldingStockQuote>;
}) {
  const tf = useTFallback();

  return (
    <div
      className="investments-watch-holding-quote-list"
      aria-label={tf('investments.watch.holdingQuotesAria', '基金持仓实时涨跌')}
    >
      {holdings.map((value) => {
        const stockCode = getFundHoldingStockCode(value);
        const quote = stockCode ? quotesByCode.get(stockCode) : undefined;
        const displayValue = formatFundHoldingStockName(value, quote);
        const changePercent = quote?.changePercent ?? null;
        const changeClass =
          changePercent === null
            ? 'is-unavailable'
            : changePercent > 0
              ? 'is-positive'
              : changePercent < 0
                ? 'is-negative'
                : 'is-flat';

        return (
          <span key={`${stockCode || value}-${value}`} title={displayValue}>
            <strong>{displayValue}</strong>
            <em className={changeClass}>{formatHoldingStockChange(changePercent)}</em>
          </span>
        );
      })}
    </div>
  );
}

function formatMarketIndexValue(value?: number | null) {
  return typeof value === 'number' ? value.toFixed(2) : '--';
}

function compactMarketIndexName(name: string) {
  return name === '纳斯达克 100' ? '纳指100' : name;
}

function formatMarketAmount(value: number | null | undefined, tf: TfFallback) {
  if (typeof value !== 'number' || value <= 0) return '--';
  const trillion = tf('investments.market.amount.trillion', '万亿');
  const hundredMillion = tf('investments.market.amount.hundredMillion', '亿');
  const tenThousand = tf('investments.market.amount.tenThousand', '万');
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)}${trillion}`;
  if (value >= 1e8) return `${(value / 1e8).toFixed(value >= 1e10 ? 0 : 1)}${hundredMillion}`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(0)}${tenThousand}`;
  return value.toFixed(0);
}

function formatMarketNewsTime(value: string | undefined, tf: TfFallback, language?: string) {
  if (!value) return tf('investments.market.newsTime.justNow', '刚刚');
  const timePart = value.match(/(\d{2}:\d{2})(?::\d{2})?$/)?.[1];
  if (timePart) return timePart;

  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) {
    return date.toLocaleTimeString(toLocaleLanguage(language), {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  }

  return value;
}

function formatMarketTimestamp(value: string | undefined, language?: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(toLocaleLanguage(language), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date);
}

function getMarketTone(value?: number | null) {
  if (typeof value !== 'number') return 'is-flat';
  if (value > 0) return 'is-positive';
  if (value < 0) return 'is-negative';
  return 'is-flat';
}

/*
 * 「大盘」那个百分数 = **指数涨跌幅的平均值**,不是用户自己的当日盈亏。
 *
 * 这一点在界面上必须说清楚:页头那行是「0 只自选 · 大盘 +8.36%」,而同一块里的大数字是
 * 用户持仓市值 —— 标签只写「今日」时,读起来就成了「我今天赚了 8.36%」(实测示例账本
 * 0 持仓时显示的是 +8.36%,而它就是五只指数的平均:(3.73+7.24+11.61+15.07+4.17)/5)。
 * 所以标签用「大盘 / Index」,和 AI 播报里那句「大盘 {index}」保持同一套说法。
 *
 * ⚠ 这里对 `overview.quotes` **全部**取平均,前提是它们都是指数
 * (客户端请求的就是 1.000001 / 0.399001 / 0.399006 / 1.000688 / 1.000300)。
 * 哪天把自选基金或个股混进这个列表,这个数就不再是「大盘」,标签也就跟着失真。
 */
function getAverageMarketChange(overview: EastmoneyMarketOverview | null) {
  const changes = (overview?.quotes || [])
    .map((quote) => quote.changePercent)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));

  if (!changes.length) return null;
  return changes.reduce((sum, value) => sum + value, 0) / changes.length;
}

function getMovementEmoji(value?: number | null) {
  if (typeof value !== 'number') return '😐';
  if (value >= 0.5) return '🔥';
  if (value <= -0.5) return '💧';
  return '😐';
}

function getBoardHealth(change: number | null | undefined, tf: TfFallback) {
  if (typeof change !== 'number') {
    return {
      emoji: '⚪',
      label: tf('investments.boards.health.waiting', '数据等待中'),
      className: 'is-neutral'
    };
  }
  if (change >= 1)
    return {
      emoji: '🟢',
      label: tf('investments.boards.health.strong', '偏强，别追高'),
      className: 'is-green'
    };
  if (change <= -1)
    return {
      emoji: '🔴',
      label: tf('investments.boards.health.weak', '偏弱，先等等'),
      className: 'is-red'
    };
  return {
    emoji: '🟡',
    label: tf('investments.boards.health.neutral', '观望一下'),
    className: 'is-yellow'
  };
}
type MarketAlgorithmSignals = {
  score: number;
  riskScore: number;
  regime: string;
  breadth: string;
  strongestTheme: string;
  weakestTheme: string;
  newsSignal: string;
  concentration: string;
  formula: string;
};

type WatchHoldingSnapshot = {
  id: string;
  name: string;
  category: string;
  shares: number;
  currentValue: number;
  marketChange: number | null;
  estimatedTodayProfit: number | null;
};

function parseStoredPercent(value?: string) {
  const match = String(value || '')
    .replace(/,/g, '')
    .match(/[-+]?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function getWatchHoldingSnapshot(
  item: InvestmentWatchItem,
  tf: TfFallback
): WatchHoldingSnapshot | null {
  if (typeof item.holdingShares !== 'number' || item.holdingShares <= 0) return null;
  const netValue = Number(String(item.netValue || '').replace(/,/g, ''));
  /*
   * 单价取「基金净值」或「个股最新价」。
   *
   * 这里原来**只认净值** —— 个股没有净值,于是加了美股/港股个股、填了持有份额,
   * 市值也永远算不出来(整条快照直接返回 null,界面上就是看不到)。
   */
  const unitPrice = Number.isFinite(netValue) && netValue > 0 ? netValue : Number(item.lastPrice);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) return null;

  const currentValue = roundMoney(item.holdingShares * unitPrice);
  const marketChange = parseStoredPercent(item.addedReturn);
  return {
    id: `watch-${item.id}`,
    name: item.name,
    category: item.tags?.[0] || tf('investments.tab.watchlist', '基金自选'),
    shares: item.holdingShares,
    currentValue,
    marketChange,
    estimatedTodayProfit:
      marketChange === null ? null : roundMoney((currentValue * marketChange) / 100)
  };
}

function rankWatchHoldingsByTodayChange(holdings: WatchHoldingSnapshot[]) {
  return [...holdings]
    .sort((a, b) => {
      if (a.marketChange === null && b.marketChange === null) return 0;
      if (a.marketChange === null) return 1;
      if (b.marketChange === null) return -1;
      return b.marketChange - a.marketChange || b.currentValue - a.currentValue;
    })
    .map((holding, index) => ({
      ...holding,
      todayRank: holding.marketChange === null ? null : index + 1
    }));
}

function clampSignal(value: number, min = -100, max = 100) {
  return Math.max(min, Math.min(max, value));
}

function buildMarketAlgorithmSignals({
  marketChange,
  themeBoards,
  industryBoards,
  news,
  positions,
  watchlist,
  totalCurrentValue,
  tf
}: {
  marketChange: number | null;
  themeBoards: EastmoneyMarketBoard[];
  industryBoards: EastmoneyMarketBoard[];
  news: EastmoneyMarketNewsItem[];
  positions: InvestmentPosition[];
  watchlist: InvestmentWatchItem[];
  totalCurrentValue: number;
  tf: TfFallback;
}): MarketAlgorithmSignals {
  const boards = [...themeBoards, ...industryBoards].filter(
    (item) => typeof item.changePercent === 'number' && Number.isFinite(item.changePercent)
  );
  const upBoards = boards.filter((item) => (item.changePercent || 0) > 0).length;
  const downBoards = boards.filter((item) => (item.changePercent || 0) < 0).length;
  const boardCount = boards.length || 1;
  const breadthScore = ((upBoards - downBoards) / boardCount) * 100;
  const averageBoardChange = boards.length
    ? boards.reduce((sum, item) => sum + (item.changePercent || 0), 0) / boards.length
    : 0;
  const indexScore = (marketChange || 0) * 22;
  const momentumScore = clampSignal(
    indexScore * 0.45 + breadthScore * 0.35 + averageBoardChange * 12 * 0.2
  );

  const newsText = news
    .slice(0, 12)
    .map((item) => `${item.title} ${item.summary}`)
    .join(' ');
  const positiveNewsCount = (
    newsText.match(/利好|增长|回暖|突破|支持|订单|创新|扩产|降息|降准/g) || []
  ).length;
  const negativeNewsCount = (
    newsText.match(/风险|下滑|承压|处罚|监管|冲突|亏损|下跌|减持|加息/g) || []
  ).length;
  const newsScore = clampSignal((positiveNewsCount - negativeNewsCount) * 12, -30, 30);

  const strongest = [...boards].sort(
    (a, b) =>
      (b.changePercent || Number.NEGATIVE_INFINITY) - (a.changePercent || Number.NEGATIVE_INFINITY)
  )[0];
  const weakest = [...boards].sort(
    (a, b) =>
      (a.changePercent || Number.POSITIVE_INFINITY) - (b.changePercent || Number.POSITIVE_INFINITY)
  )[0];
  const watchHoldingValue = watchlist.reduce((sum, item) => {
    const snapshot = getWatchHoldingSnapshot(item, tf);
    return sum + (snapshot?.currentValue || 0);
  }, 0);
  const portfolioValue = totalCurrentValue + watchHoldingValue;
  const largestPositionShare = portfolioValue
    ? Math.max(
        ...positions.map((item) => item.currentValue),
        ...watchlist.map((item) => getWatchHoldingSnapshot(item, tf)?.currentValue || 0),
        0
      ) / portfolioValue
    : 0;
  const volatilityScore = Math.min(
    40,
    Math.abs(marketChange || 0) * 18 + Math.abs(averageBoardChange) * 8
  );
  const score = Math.round(
    clampSignal(momentumScore * 0.58 + newsScore * 0.22 - volatilityScore * 0.2)
  );
  const riskScore = Math.round(
    clampSignal(50 - score * 0.35 + volatilityScore * 0.65 + largestPositionShare * 25, 0, 100)
  );

  return {
    score,
    riskScore,
    regime:
      score >= 35
        ? tf('investments.boards.regime.strong', '偏强但需防追高')
        : score <= -35
          ? tf('investments.boards.regime.weak', '偏弱，优先控风险')
          : tf('investments.boards.regime.chop', '震荡分化，精选板块'),
    breadth: boards.length
      ? tf('investments.boards.breadth.summary', '上涨 {up} / 下跌 {down} / 样本 {total}')
          .replace('{up}', String(upBoards))
          .replace('{down}', String(downBoards))
          .replace('{total}', String(boards.length))
      : tf('investments.boards.breadth.insufficient', '板块数据不足'),
    strongestTheme: strongest
      ? `${strongest.name} ${formatMarketPercent(strongest.changePercent)}`
      : tf('investments.boards.strongest.empty', '暂无强势板块'),
    weakestTheme: weakest
      ? `${weakest.name} ${formatMarketPercent(weakest.changePercent)}`
      : tf('investments.boards.weakest.empty', '暂无弱势板块'),
    newsSignal:
      positiveNewsCount || negativeNewsCount
        ? tf('investments.boards.newsSignal.summary', '利好词 {positive} / 风险词 {negative}')
            .replace('{positive}', String(positiveNewsCount))
            .replace('{negative}', String(negativeNewsCount))
        : tf('investments.boards.newsSignal.insufficient', '新闻信号不足'),
    concentration: tf(
      'investments.boards.concentration.maxShare',
      '{percent}% 最大仓位占比'
    ).replace('{percent}', (largestPositionShare * 100).toFixed(0)),
    formula: tf(
      'investments.boards.formula',
      '综合分 = 指数动量×45% + 板块广度×35% + 板块均值×20%；再叠加新闻信号、波动率和集中度计算风险分。'
    )
  };
}

function HoldingsTodayPanel({
  positions,
  watchlist,
  totalCurrentValue,
  totalProfit,
  profitRate,
  marketChange,
  onAskAi
}: {
  positions: InvestmentPosition[];
  watchlist: InvestmentWatchItem[];
  totalCurrentValue: number;
  totalProfit: number;
  profitRate: number;
  marketChange: number | null;
  onAskAi?: (
    prompt: string,
    focus?: { type: 'position' | 'watch' | 'market' | 'news'; label: string; detail?: string }
  ) => void;
}) {
  const tf = useTFallback();
  const watchHoldings = watchlist
    .map((item) => getWatchHoldingSnapshot(item, tf))
    .filter((item): item is WatchHoldingSnapshot => Boolean(item));
  const rankedWatchHoldings = rankWatchHoldingsByTodayChange(watchHoldings);
  const estimatedPositionProfit =
    marketChange === null ? null : (totalCurrentValue * marketChange) / 100;
  const estimatedWatchProfit = watchHoldings.reduce(
    (sum, item) => sum + (item.estimatedTodayProfit || 0),
    0
  );
  const hasEstimatedWatchProfit = watchHoldings.some((item) => item.estimatedTodayProfit !== null);
  const estimatedTodayProfit =
    estimatedPositionProfit === null && !hasEstimatedWatchProfit
      ? null
      : roundMoney((estimatedPositionProfit || 0) + estimatedWatchProfit);
  const estimatedValueBase =
    (estimatedPositionProfit === null ? 0 : totalCurrentValue) +
    watchHoldings.reduce(
      (sum, item) => sum + (item.estimatedTodayProfit === null ? 0 : item.currentValue),
      0
    );
  const effectiveMarketChange =
    estimatedTodayProfit !== null && estimatedValueBase > 0
      ? (estimatedTodayProfit / estimatedValueBase) * 100
      : marketChange;
  const holdingCount = positions.length + watchHoldings.length;
  const hasKnownCost = positions.length > 0;

  return (
    <section
      className="panel investments-today-holdings-panel"
      aria-label={tf('investments.holdings.title', '今日持仓')}
    >
      <div className="investments-today-panel-head">
        <div>
          <h2>{tf('investments.holdings.title', '今日持仓')}</h2>
        </div>
        <div className="investments-panel-head-actions">
          <button
            type="button"
            className="investments-ai-inline-btn"
            onClick={() =>
              onAskAi?.(
                '请帮我做一次持仓体检：看整体盈亏、仓位集中度、风险暴露和目标缺口，告诉我最优先要调整的一到两项，并给出具体金额或比例。'
              )
            }
            aria-label={tf(
              'investments.holdings.aiCheckupAria',
              tf('investments.holdings.aiCheckupAria', '让 AI 体检我的持仓')
            )}
          >
            <ChatSparklesIcon className="chat-svg-icon" />
            {tf('investments.holdings.aiCheckup', 'AI 体检')}
          </button>
          <span className="badge">
            {tf('investments.holdings.count', '{count} 笔').replace(
              '{count}',
              String(holdingCount)
            )}
          </span>
        </div>
      </div>

      <div className="investments-today-summary">
        <div className={totalProfit >= 0 ? 'is-positive' : 'is-negative'}>
          <span className="investments-key-label">
            {tf('investments.holdings.unrealizedPl', '账面盈亏')}
          </span>
          <strong className="investments-key-number">
            {hasKnownCost ? formatCurrencyAuto(totalProfit) : '--'}
          </strong>
          <em>
            {hasKnownCost
              ? `${(profitRate * 100).toFixed(1)}%`
              : tf('investments.holdings.costPending', '成本待录入')}
          </em>
        </div>
        <div className={getMarketTone(effectiveMarketChange)}>
          <span className="investments-key-label">
            {tf('investments.holdings.todayEstimate', '今日市场估算')}
          </span>
          <strong className="investments-key-number">
            {estimatedTodayProfit === null ? '--' : formatCurrencyAuto(estimatedTodayProfit)}
          </strong>
          <em>
            {effectiveMarketChange === null
              ? tf('investments.holdings.waitingQuotes', '等待行情')
              : `${getMovementEmoji(effectiveMarketChange)} ${formatMarketPercent(effectiveMarketChange)}`}
          </em>
        </div>
      </div>

      <p className="investments-today-note">
        {tf(
          'investments.holdings.estimateHint',
          '自选持仓按今日涨跌幅从高到低排列，TOP 3 仅标记有行情的基金；没有基金行情时再按主要指数平均涨跌估算。'
        )}
      </p>

      <div className="investments-position-glance-list">
        {positions.slice(0, 6).map((position) => {
          const profit = position.currentValue - position.investedAmount;
          const positionProfitRate =
            position.investedAmount > 0 ? profit / position.investedAmount : 0;
          const allocationShare =
            totalCurrentValue > 0 ? (position.currentValue / totalCurrentValue) * 100 : null;
          return (
            <article key={position.id} className="investments-position-glance-row">
              <span className="investments-position-glance-emoji" aria-hidden="true">
                {getMovementEmoji(positionProfitRate * 100)}
              </span>
              <div className="investments-position-glance-name">
                <div className="investments-position-name-line">
                  <strong title={position.name}>{position.name}</strong>
                  <button
                    type="button"
                    className="investments-position-ai-btn"
                    aria-label={tf('investments.holdings.askAiNamed', '让 AI 分析 {name}').replace(
                      '{name}',
                      position.name
                    )}
                    title={tf('investments.holdings.askAiTitle', '让 AI 分析这只持仓')}
                    onClick={() =>
                      onAskAi?.(
                        buildInvestmentHoldingAskPrompt({
                          name: position.name,
                          profitRate: positionProfitRate * 100,
                          allocationShare,
                          currentValue: position.currentValue,
                          riskLevel: getAnalysisRiskLabel(position.riskLevel, tf) || undefined,
                          monthlyContribution: position.monthlyContribution
                        }),
                        { type: 'position', label: position.name }
                      )
                    }
                  >
                    <ChatSparklesIcon className="chat-svg-icon" />
                  </button>
                </div>
                <span>{getPositionCategoryLabel(position.category, tf)}</span>
              </div>
              <div>
                <span>{tf('investments.holdings.marketValue', '当前市值')}</span>
                <strong>{formatCurrencyAuto(position.currentValue)}</strong>
              </div>
              <div>
                <span>{tf('investments.holdings.costBasis', '持仓成本')}</span>
                <strong>{formatCurrencyAuto(position.investedAmount)}</strong>
              </div>
              <div className={profit >= 0 ? 'is-positive' : 'is-negative'}>
                <span>{tf('investments.holdings.floatingPl', '浮盈浮亏')}</span>
                <strong>{formatCurrencyAuto(profit)}</strong>
                <em>{(positionProfitRate * 100).toFixed(1)}%</em>
              </div>
            </article>
          );
        })}
        {rankedWatchHoldings.slice(0, Math.max(0, 6 - positions.length)).map((holding) => (
          <article key={holding.id} className="investments-position-glance-row is-watch-holding">
            <span className="investments-position-glance-emoji" aria-hidden="true">
              {getMovementEmoji(holding.marketChange)}
            </span>
            <div className="investments-position-glance-name">
              <div className="investments-position-glance-title-line">
                <strong title={holding.name}>{holding.name}</strong>
                {holding.todayRank !== null && holding.todayRank <= 3 ? (
                  <b className={`investments-holding-rank is-rank-${holding.todayRank}`}>
                    TOP {holding.todayRank}
                  </b>
                ) : null}
              </div>
              <span>
                {holding.category} · {tf('investments.holdings.watchLabel', '自选持仓')}
              </span>
            </div>
            <div>
              <span>{tf('investments.holdings.marketValue', '当前市值')}</span>
              <strong>{formatCurrencyAuto(holding.currentValue)}</strong>
            </div>
            <div>
              <span>{tf('investments.holdings.shares', '持有份额')}</span>
              <strong>{formatHoldingShares(holding.shares)}</strong>
            </div>
            <div className={getMarketTone(holding.marketChange)}>
              <span>{tf('investments.holdings.todayEstimateShort', '今日估算')}</span>
              <strong>
                {holding.estimatedTodayProfit === null
                  ? '--'
                  : formatCurrencyAuto(holding.estimatedTodayProfit)}
              </strong>
              <em>{formatMarketPercent(holding.marketChange)}</em>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

type GlobalMarketDefinition = {
  id: string;
  name: string;
  nameKey?: string;
  shortName: string;
  shortNameKey?: string;
  flag: string;
  timeZone: string;
  color: string;
  sessions: Array<{ start: number; end: number }>;
  /**
   * 盘前/盘后等扩展时段。只有美股有(指数没有这两段交易,后端用对应 ETF 代替)。
   * 时间轴会把它们画成浅色段,和常规时段的实心段区分开。
   */
  extendedSessions?: Array<{ start: number; end: number; session: 'pre' | 'after' }>;
};

const GLOBAL_MARKETS: GlobalMarketDefinition[] = [
  {
    id: 'cn',
    name: 'A 股',
    nameKey: 'investments.markets.cn',
    shortName: '沪深',
    shortNameKey: 'investments.markets.cnShort',
    flag: '🇨🇳',
    timeZone: 'Asia/Shanghai',
    color: '#f59e0b',
    sessions: [
      { start: 9 * 60 + 30, end: 11 * 60 + 30 },
      { start: 13 * 60, end: 15 * 60 }
    ]
  },
  {
    id: 'hk',
    name: '港股',
    nameKey: 'investments.markets.hk',
    shortName: '香港',
    shortNameKey: 'investments.markets.hkShort',
    flag: '🇭🇰',
    timeZone: 'Asia/Hong_Kong',
    color: '#e879f9',
    sessions: [
      { start: 9 * 60 + 30, end: 12 * 60 },
      { start: 13 * 60, end: 16 * 60 }
    ]
  },
  {
    id: 'jp',
    name: '日股',
    nameKey: 'investments.markets.jp',
    shortName: '东京',
    shortNameKey: 'investments.markets.jpShort',
    flag: '🇯🇵',
    timeZone: 'Asia/Tokyo',
    color: '#ef4444',
    sessions: [
      { start: 9 * 60, end: 11 * 60 + 30 },
      { start: 12 * 60 + 30, end: 15 * 60 + 30 }
    ]
  },
  {
    id: 'kr',
    name: '韩股',
    nameKey: 'investments.markets.kr',
    shortName: '首尔',
    shortNameKey: 'investments.markets.krShort',
    flag: '🇰🇷',
    timeZone: 'Asia/Seoul',
    color: '#22c55e',
    sessions: [{ start: 9 * 60, end: 15 * 60 + 30 }]
  },
  {
    id: 'uk',
    name: '英股',
    nameKey: 'investments.markets.uk',
    shortName: '伦敦',
    shortNameKey: 'investments.markets.ukShort',
    flag: '🇬🇧',
    timeZone: 'Europe/London',
    color: '#f97316',
    sessions: [{ start: 8 * 60, end: 16 * 60 + 30 }]
  },
  {
    id: 'de',
    name: '德股',
    nameKey: 'investments.markets.de',
    shortName: '法兰克福',
    shortNameKey: 'investments.markets.deShort',
    flag: '🇩🇪',
    timeZone: 'Europe/Berlin',
    color: '#8b5cf6',
    sessions: [{ start: 9 * 60, end: 17 * 60 + 30 }]
  },
  {
    id: 'us',
    name: '美股',
    nameKey: 'investments.markets.us',
    shortName: '纽约',
    shortNameKey: 'investments.markets.usShort',
    flag: '🇺🇸',
    timeZone: 'America/New_York',
    color: '#3b82f6',
    sessions: [{ start: 9 * 60 + 30, end: 16 * 60 }],
    // 与 model/usExtendedSession.ts 里的 US_EXTENDED_WINDOWS 保持一致
    extendedSessions: [
      { start: 4 * 60, end: 9 * 60 + 30, session: 'pre' },
      { start: 16 * 60, end: 20 * 60, session: 'after' }
    ]
  }
];

const AUTO_REFRESH_MARKET_IDS = new Set(['cn', 'jp', 'kr', 'us']);

/* getZonedClock / getTimeZoneOffsetMinutes 已抽到 model/marketClock.ts ——
 * 美股的盘前盘后倒计时也要用同一套换算,复制一份就会出现"时区算得不一样"。 */

function getGlobalMarketState(market: GlobalMarketDefinition, now: Date, tf: TfFallback) {
  const clock = getZonedClock(now, market.timeZone);
  const isWeekend = clock.weekday === 0 || clock.weekday === 6;
  const activeSession = isWeekend
    ? null
    : market.sessions.find(
        (session) => clock.minutes >= session.start && clock.minutes < session.end
      );
  const nextSession = market.sessions.find((session) => clock.minutes < session.start);
  const isLunchBreak =
    !isWeekend &&
    !activeSession &&
    market.sessions.length > 1 &&
    clock.minutes >= market.sessions[0].end &&
    clock.minutes < market.sessions[1].start;
  const label = activeSession
    ? tf('investments.state.trading', '交易中')
    : isWeekend
      ? tf('investments.state.weekend', '周末休市')
      : isLunchBreak
        ? tf('investments.state.lunchBreak', '午间休市')
        : nextSession
          ? tf('investments.state.preOpen', '未开盘')
          : tf('investments.state.closed', '已收盘');

  return {
    ...market,
    isOpen: Boolean(activeSession),
    isLunchBreak,
    label,
    localTime: `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}`
  };
}

function isLiveMarketPollingTime(tf: TfFallback, now = new Date()) {
  return GLOBAL_MARKETS.some(
    (market) =>
      AUTO_REFRESH_MARKET_IDS.has(market.id) && getGlobalMarketState(market, now, tf).isOpen
  );
}

const MARKET_HOLIDAY_NOTICES: Array<{
  start: string;
  end: string;
  label: string;
  labelKey: string;
}> = [
  {
    start: '2026-01-01',
    end: '2026-01-01',
    label: '元旦',
    labelKey: 'investments.holidays.newYear'
  },
  {
    start: '2026-05-01',
    end: '2026-05-05',
    label: '劳动节',
    labelKey: 'investments.holidays.labour'
  },
  {
    start: '2026-10-01',
    end: '2026-10-07',
    label: '国庆节',
    labelKey: 'investments.holidays.national'
  },
  {
    start: '2026-12-25',
    end: '2026-12-25',
    label: '圣诞节（部分海外市场）',
    labelKey: 'investments.holidays.christmas'
  }
];

function getMarketClosureNotice(
  now: Date,
  marketStates: Array<ReturnType<typeof getGlobalMarketState>>,
  tf: TfFallback
) {
  const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
  const clock = getZonedClock(now, viewerZone);
  const dateKey = `${clock.year}-${String(clock.month).padStart(2, '0')}-${String(clock.day).padStart(2, '0')}`;
  const holiday = MARKET_HOLIDAY_NOTICES.find(
    (item) => dateKey >= item.start && dateKey <= item.end
  );
  const isWeekend = clock.weekday === 0 || clock.weekday === 6;

  if (marketStates.some((market) => market.isOpen)) return null;
  if (holiday) {
    return {
      eyebrow: tf('investments.notice.holidayEyebrow', '休市公告'),
      title: `${tf(holiday.labelKey, holiday.label)}${tf('investments.notice.holidayTitleSuffix', ' · 今日主要市场休市')}`,
      detail: tf(
        'investments.notice.holidayDetail',
        '{date} 为{holiday}休市日，行情将保留最近收盘数据，自动轮询会在下一交易时段恢复。'
      )
        .replace('{date}', dateKey)
        .replace('{holiday}', tf(holiday.labelKey, holiday.label))
    };
  }
  if (isWeekend) {
    return {
      eyebrow: tf('investments.notice.weekendEyebrow', '休市提醒'),
      title: tf('investments.notice.weekendTitle', '周末休市 · 暂无实时行情'),
      detail: tf(
        'investments.notice.weekendDetail',
        '{date} 为周末，A 股、日韩及美股均不进行常规交易。页面展示最近收盘数据，下一交易日开盘后自动恢复更新。'
      ).replace('{date}', dateKey)
    };
  }
  return {
    eyebrow: tf('investments.notice.noOpenEyebrow', '交易时段提醒'),
    title: tf('investments.notice.noOpenTitle', '当前没有市场处于交易中'),
    detail: tf(
      'investments.notice.noOpenDetail',
      '各市场会按当地交易日历分别开闭市；休市期间不刷新实时价格，走势图仍可查看最近行情。'
    )
  };
}

/**
 * 把「交易所当地当天第几分钟」的时间段换算成「当前时区当天第几分钟」。
 *
 * 跨日要画三份(-1440 / 0 / +1440)再裁到 0–1440:否则「纽约 09:30」在 UTC+8 会落到
 * 前一天的 22:30,时间轴上直接看不见。常规时段和盘前盘后走的是同一套换算,
 * 所以抽出来 —— 两份实现迟早会有一份忘了跨日。
 */
function toViewerDaySegments(
  sessions: Array<{ key: string; start: number; end: number }>,
  shift: number
) {
  return sessions.flatMap((session) =>
    [-1440, 0, 1440]
      .map((dayShift) => ({
        key: `${session.key}-${dayShift}`,
        start: session.start + shift + dayShift,
        end: session.end + shift + dayShift
      }))
      .filter((segment) => segment.end > 0 && segment.start < 1440)
      .map((segment) => ({
        ...segment,
        start: Math.max(0, segment.start),
        end: Math.min(1440, segment.end)
      }))
  );
}

function viewerShiftMinutes(now: Date, market: GlobalMarketDefinition, viewerTimeZone: string) {
  return (
    getTimeZoneOffsetMinutes(now, viewerTimeZone) - getTimeZoneOffsetMinutes(now, market.timeZone)
  );
}

function buildViewerTimelineSegments(
  market: GlobalMarketDefinition,
  now: Date,
  viewerTimeZone: string
) {
  return toViewerDaySegments(
    market.sessions.map((session, index) => ({ key: `s${index}`, ...session })),
    viewerShiftMinutes(now, market, viewerTimeZone)
  );
}

/** 盘前/盘后的浅色段(只有美股有;没有扩展时段的市场返回空数组) */
function buildViewerExtendedSegments(
  market: GlobalMarketDefinition,
  now: Date,
  viewerTimeZone: string,
  includeNight: boolean
) {
  const extended = market.extendedSessions ?? [];
  if (!extended.length) return [];
  return toViewerDaySegments(
    [
      ...extended.map((session) => ({ key: `x-${session.session}`, ...session })),
      ...(includeNight && market.id === 'us' && now.getTime() >= US_OVERNIGHT_START
        ? [
            { key: 'night-am', start: 0, end: 240 },
            { key: 'night-pm', start: 1260, end: 1440 }
          ]
        : [])
    ],
    viewerShiftMinutes(now, market, viewerTimeZone)
  );
}

function GlobalMarketClock({ onChinaFirst }: { onChinaFirst: (first: boolean) => void }) {
  const tf = useTFallback();
  const [now, setNow] = useState(() => new Date());
  const [timelineExpanded, setTimelineExpanded] = useState(false);
  const [includeNight, setIncludeNight] = useState(() => {
    try {
      return localStorage.getItem('ledgerflow.us-night') !== 'off';
    } catch {
      return true;
    }
  });
  const viewerTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
  const viewerClock = getZonedClock(now, viewerTimeZone);
  const isWeekend = viewerClock.weekday === 0 || viewerClock.weekday === 6;
  const marketStates = GLOBAL_MARKETS.map((market) => getGlobalMarketState(market, now, tf));
  const openMarkets = marketStates.filter((market) => market.isOpen);
  const chinaFirst = marketStates.some(
    (market) => market.id === 'cn' && (market.isOpen || market.isLunchBreak)
  );
  useEffect(() => {
    onChinaFirst(chinaFirst);
  }, [chinaFirst, onChinaFirst]);
  const closureNotice = getMarketClosureNotice(now, marketStates, tf);
  const currentPosition = Math.min(100, Math.max(0, (viewerClock.minutes / 1440) * 100));
  const viewerZoneLabel = new Intl.DateTimeFormat('zh-CN', {
    timeZone: viewerTimeZone,
    timeZoneName: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="investments-global-clock" data-testid="market-session-status">
      <div className="investments-global-clock-head">
        <div>
          <span className="investments-global-clock-eyebrow">
            {tf('investments.clock.eyebrow', '全球市场接力')}
          </span>
          <strong>
            {openMarkets.length > 0
              ? `${openMarkets
                  .map((market) => tf(market.nameKey || '', market.name))
                  .join(tf('investments.clock.nameSeparator', '、'))}${tf(
                  'investments.clock.tradingSuffix',
                  '正在交易'
                )}`
              : tf('investments.clock.allClosed', '当前常规交易时段均已休市')}
          </strong>
        </div>
        <div className="investments-global-clock-actions">
          <span className="investments-global-clock-zone">
            {tf('investments.clock.viewerZonePrefix', '当前时区')} · {viewerTimeZone} ·{' '}
            {viewerZoneLabel}
          </span>
          <button
            type="button"
            aria-expanded={timelineExpanded}
            aria-controls="investments-global-timeline"
            onClick={() => setTimelineExpanded((current) => !current)}
          >
            {timelineExpanded
              ? tf('investments.clock.hideTimeline', '收起时间轴')
              : tf('investments.clock.showTimeline', '展开时间轴')}
          </button>
        </div>
      </div>

      {closureNotice && timelineExpanded ? (
        <aside className="investments-market-closure-notice" aria-label={closureNotice.eyebrow}>
          <span className="investments-market-closure-icon" aria-hidden="true">
            !
          </span>
          <div>
            <span className="investments-market-closure-eyebrow">{closureNotice.eyebrow}</span>
            <strong>{closureNotice.title}</strong>
            <p>{closureNotice.detail}</p>
          </div>
        </aside>
      ) : null}

      <div
        className="investments-global-market-statuses"
        aria-label={tf('investments.clock.statusesAria', '全球股市开闭市状态')}
      >
        {marketStates.map((market) => (
          <div
            key={market.id}
            className={`investments-global-market-status ${market.isOpen ? 'is-open' : 'is-closed'}`}
            style={{ '--market-color': market.color } as CSSProperties}
          >
            <span aria-hidden="true">
              <MarketFlag flag={market.flag} />
            </span>
            <div>
              <strong>{tf(market.nameKey || '', market.name)}</strong>
              <small>{market.localTime}</small>
            </div>
            <b>{market.label}</b>
          </div>
        ))}
      </div>

      {timelineExpanded ? (
        <div
          id="investments-global-timeline"
          className="investments-global-timeline"
          aria-label={tf('investments.clock.timelineAria', '按当前时区显示的全球市场时间轴')}
        >
          <div className="investments-global-timeline-axis" aria-hidden="true">
            {[0, 4, 8, 12, 16, 20, 24].map((hour) => (
              <span key={hour} style={{ left: `${(hour / 24) * 100}%` }}>
                {String(hour).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          {!isWeekend ? (
            <div
              className="investments-global-timeline-now"
              style={{ left: `calc(84px + ${currentPosition}% - ${currentPosition * 0.84}px)` }}
              aria-hidden="true"
            >
              <span>{tf('investments.clock.now', '现在')}</span>
            </div>
          ) : null}
          {marketStates.map((market) => (
            <div
              className={`investments-global-timeline-lane ${market.isOpen ? 'is-open' : ''}`}
              key={market.id}
              style={{ '--market-color': market.color } as CSSProperties}
            >
              <span className="investments-global-timeline-label">
                <MarketFlag flag={market.flag} /> {tf(market.nameKey || '', market.name)}
              </span>
              <div className="investments-global-timeline-track">
                {buildViewerExtendedSegments(market, now, viewerTimeZone, includeNight).map(
                  (segment) => (
                    <i
                      key={segment.key}
                      className="is-extended"
                      style={{
                        left: `${(segment.start / 1440) * 100}%`,
                        width: `${((segment.end - segment.start) / 1440) * 100}%`
                      }}
                    />
                  )
                )}
                {buildViewerTimelineSegments(market, now, viewerTimeZone).map((segment) => (
                  <i
                    key={segment.key}
                    style={{
                      left: `${(segment.start / 1440) * 100}%`,
                      width: `${((segment.end - segment.start) / 1440) * 100}%`
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div
          id="investments-global-timeline"
          className="investments-global-timeline-summary"
          role="group"
          tabIndex={0}
          aria-label={tf('investments.clock.summaryAria', '折叠的全球市场时间轴')}
        >
          <strong>{tf('investments.clock.timelineTitle', '交易时间轴')}</strong>
          {marketStates.map((market) => (
            <span
              className={market.isOpen ? 'is-open' : ''}
              key={market.id}
              style={{ '--market-color': market.color } as CSSProperties}
            >
              <MarketFlag flag={market.flag} /> {tf(market.nameKey || '', market.name)}{' '}
              {market.localTime}
            </span>
          ))}
        </div>
      )}
      {timelineExpanded && (
        <p className="investments-global-clock-note">
          {tf(
            'investments.clock.timelineHint',
            '常规交易时段 · 已换算当前时区 · 美股另标盘前盘后倒计时'
          )}
        </p>
      )}
      <UsExtendedSessionStrip
        now={now}
        includeNight={includeNight}
        onChange={(value) => {
          setIncludeNight(value);
          try {
            localStorage.setItem('ledgerflow.us-night', value ? 'on' : 'off');
          } catch {
            /* session only */
          }
        }}
      />
    </div>
  );
}

function buildMarketTrendGeometry(points: EastmoneyMarketTrendPoint[]) {
  const width = 560;
  const height = 224;
  const paddingLeft = 46;
  const paddingRight = 10;
  const paddingTop = 16;
  const paddingBottom = 18;
  const usableWidth = width - paddingLeft - paddingRight;
  const usableHeight = height - paddingTop - paddingBottom;
  const values = points.map((item) => item.value).filter((value) => Number.isFinite(value));

  if (values.length < 2) {
    return {
      width,
      height,
      linePath: '',
      areaPath: '',
      min: null as number | null,
      max: null as number | null,
      mid: null as number | null,
      plotLeft: paddingLeft,
      plotRight: width - paddingRight,
      plotTop: paddingTop,
      plotBottom: height - paddingBottom,
      points: [] as MarketTrendChartPoint[],
      labels: [] as string[]
    };
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = Math.max(max - min, 0.01);
  const coords = points.map((point, index) => {
    const x = paddingLeft + (index / Math.max(points.length - 1, 1)) * usableWidth;
    const y = paddingTop + (1 - (point.value - min) / spread) * usableHeight;
    return { ...point, x, y, index };
  });
  const linePath = coords
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${(height - paddingBottom).toFixed(
    2
  )} L ${first.x.toFixed(2)} ${(height - paddingBottom).toFixed(2)} Z`;
  const middle = points[Math.floor(points.length / 2)];

  return {
    width,
    height,
    linePath,
    areaPath,
    min,
    max,
    mid: min + spread / 2,
    plotLeft: paddingLeft,
    plotRight: width - paddingRight,
    plotTop: paddingTop,
    plotBottom: height - paddingBottom,
    points: coords,
    labels: [points[0]?.label, middle?.label, points[points.length - 1]?.label].filter(Boolean)
  };
}

function MarketClosureBanner() {
  const tf = useTFallback();
  const [now, setNow] = useState(() => new Date());
  const marketStates = GLOBAL_MARKETS.map((market) => getGlobalMarketState(market, now, tf));
  const notice = getMarketClosureNotice(now, marketStates, tf);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!notice) return null;

  return (
    <aside className="investments-market-closure-banner" aria-label={notice.eyebrow}>
      <span className="investments-market-closure-icon" aria-hidden="true">
        !
      </span>
      <div>
        <details>
          <summary>{notice.title}</summary>
          <p>{notice.detail}</p>
        </details>
      </div>
    </aside>
  );
}

const GLOBAL_CHART_WIDTH = 560;
const GLOBAL_CHART_HEIGHT = 224;
const GLOBAL_CHART_PADDING = {
  left: 46,
  right: 10,
  top: 16,
  bottom: 18
};

type GlobalTrendRange = 'intraday' | EastmoneyMarketHistoryRange;

function buildGlobalTrendChartGeometry(points: GlobalMarketTrendPoint[]) {
  const width = GLOBAL_CHART_WIDTH;
  const height = GLOBAL_CHART_HEIGHT;
  const paddingLeft = GLOBAL_CHART_PADDING.left;
  const paddingRight = GLOBAL_CHART_PADDING.right;
  const paddingTop = GLOBAL_CHART_PADDING.top;
  const paddingBottom = GLOBAL_CHART_PADDING.bottom;
  const usableWidth = width - paddingLeft - paddingRight;
  const usableHeight = height - paddingTop - paddingBottom;
  const values = points.map((item) => item.value).filter((value) => Number.isFinite(value));

  if (values.length < 2) {
    return {
      width,
      height,
      linePath: '',
      areaPath: '',
      min: null as number | null,
      max: null as number | null,
      mid: null as number | null,
      plotLeft: paddingLeft,
      plotRight: width - paddingRight,
      plotTop: paddingTop,
      plotBottom: height - paddingBottom,
      points: [] as GlobalMarketTrendChartPoint[],
      labels: [] as string[]
    };
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = Math.max(max - min, 0.01);
  const coords = points.map((point, index) => {
    const x = paddingLeft + (index / Math.max(points.length - 1, 1)) * usableWidth;
    const y = paddingTop + (1 - (point.value - min) / spread) * usableHeight;
    return { ...point, x, y, index };
  });
  const linePath = coords
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${(height - paddingBottom).toFixed(
    2
  )} L ${first.x.toFixed(2)} ${(height - paddingBottom).toFixed(2)} Z`;
  const middle = points[Math.floor(points.length / 2)];

  return {
    width,
    height,
    linePath,
    areaPath,
    min,
    max,
    mid: min + spread / 2,
    plotLeft: paddingLeft,
    plotRight: width - paddingRight,
    plotTop: paddingTop,
    plotBottom: height - paddingBottom,
    points: coords,
    labels: [points[0]?.label, middle?.label, points[points.length - 1]?.label].filter(Boolean)
  };
}

function buildGlobalKlineChartGeometry(points: GlobalMarketTrendPoint[]) {
  const width = GLOBAL_CHART_WIDTH;
  const height = GLOBAL_CHART_HEIGHT + 58;
  const paddingLeft = GLOBAL_CHART_PADDING.left;
  const paddingRight = GLOBAL_CHART_PADDING.right;
  const paddingTop = GLOBAL_CHART_PADDING.top;
  const paddingBottom = 18;
  const usableWidth = width - paddingLeft - paddingRight;
  const priceBottom = height - 84;
  const usableHeight = priceBottom - paddingTop;
  const chartPoints = points
    .map((point, index) => ({
      point,
      index,
      open: point.open,
      high: point.high,
      low: point.low,
      close: point.value
    }))
    .filter(
      (
        item
      ): item is {
        point: GlobalMarketTrendPoint;
        index: number;
        open: number;
        high: number;
        low: number;
        close: number;
      } =>
        Number.isFinite(item.open) &&
        Number.isFinite(item.high) &&
        Number.isFinite(item.low) &&
        Number.isFinite(item.close)
    );

  if (chartPoints.length === 0) {
    return {
      width,
      height,
      min: null as number | null,
      max: null as number | null,
      plotLeft: paddingLeft,
      plotRight: width - paddingRight,
      plotTop: paddingTop,
      plotBottom: priceBottom,
      volumeTop: height - 62,
      volumeBottom: height - paddingBottom,
      candles: [] as GlobalKlineChartPoint[],
      volumeBars: [] as Array<{
        x: number;
        y: number;
        height: number;
        tone: string;
        label: string;
        volume: number;
      }>,
      labels: [] as string[]
    };
  }

  const min = Math.min(...chartPoints.map((item) => item.low));
  const max = Math.max(...chartPoints.map((item) => item.high));
  const spread = Math.max(max - min, 0.01);
  const maxVolume = Math.max(1, ...chartPoints.map((item) => item.point.volume || 0));
  const volumeTop = height - 62;
  const volumeBottom = height - paddingBottom;
  const slotWidth = usableWidth / Math.max(chartPoints.length, 1);
  const candles = chartPoints.map((item, index) => {
    const x = paddingLeft + (index / Math.max(chartPoints.length - 1, 1)) * usableWidth;
    const y = (value: number) => paddingTop + (1 - (value - min) / spread) * usableHeight;
    const openY = y(item.open);
    const closeY = y(item.close);
    const tone =
      item.close > item.open ? 'is-positive' : item.close < item.open ? 'is-negative' : 'is-flat';
    return {
      label: item.point.label,
      value: item.close,
      open: item.open,
      high: item.high,
      low: item.low,
      volume: item.point.volume,
      x,
      bodyWidth: Math.max(2, Math.min(10, slotWidth * 0.58)),
      openY,
      highY: y(item.high),
      lowY: y(item.low),
      closeY,
      tone
    };
  });
  const volumeBars = chartPoints.flatMap((item, index) => {
    const volume = item.point.volume;
    if (volume === null || !Number.isFinite(volume) || volume <= 0) return [];
    const barHeight = Math.max(2, (volume / maxVolume) * (volumeBottom - volumeTop));
    const x = paddingLeft + (index / Math.max(chartPoints.length - 1, 1)) * usableWidth;
    const tone =
      item.close > item.open ? 'is-positive' : item.close < item.open ? 'is-negative' : 'is-flat';
    return [
      { x, y: volumeBottom - barHeight, height: barHeight, tone, label: item.point.label, volume }
    ];
  });
  const firstPoint = chartPoints[0].point;
  const middlePoint = chartPoints[Math.floor(chartPoints.length / 2)].point;
  const lastPoint = chartPoints[chartPoints.length - 1].point;

  return {
    width,
    height,
    min,
    max,
    plotLeft: paddingLeft,
    plotRight: width - paddingRight,
    plotTop: paddingTop,
    plotBottom: priceBottom,
    volumeTop,
    volumeBottom,
    candles,
    volumeBars,
    labels: [firstPoint.label, middlePoint.label, lastPoint.label].filter(Boolean)
  };
}

const MARKET_HISTORY_RANGES: Array<{
  id: EastmoneyMarketHistoryRange;
  label: string;
}> = [
  { id: '1m', label: '近 1 月' },
  { id: '3m', label: '近 3 月' },
  { id: '6m', label: '近 6 月' },
  { id: '1y', label: '近 1 年' },
  { id: '3y', label: '近 3 年' }
];
const MARKET_HISTORY_RANGE_IDS = MARKET_HISTORY_RANGES.map((item) => item.id);
const MARKET_NEWS_CATEGORY_IDS = EASTMONEY_MARKET_NEWS_CATEGORIES.map((item) => item.id);

const SIMULATION_WEEKDAYS = [
  { value: 1, label: '周一' },
  { value: 2, label: '周二' },
  { value: 3, label: '周三' },
  { value: 4, label: '周四' },
  { value: 5, label: '周五' },
  { value: 6, label: '周六' },
  { value: 7, label: '周日' }
];
const SIMULATION_MONTH_DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

type MarketHistoryTarget = {
  id: string;
  provider: 'eastmoney' | 'yahoo';
  identifier: string;
  label: string;
};

const MARKET_HISTORY_TARGETS: MarketHistoryTarget[] = [
  ...EASTMONEY_MARKET_INDEXES.map((item) => ({
    id: `cn:${item.secId}`,
    provider: 'eastmoney' as const,
    identifier: item.secId,
    label: `A 股 · ${item.name}`
  })),
  ...GLOBAL_MARKET_INDEXES.map((item) => ({
    id: `global:${item.id}`,
    provider: 'yahoo' as const,
    identifier: item.id,
    label: `${item.market} · ${item.name}`
  }))
];

function formatDateInputValue(date: Date) {
  // 本地日期,不用 toISOString:东时区清晨会退到前一天。
  return toLocalDateKey(date);
}

function shiftDateByYears(date: Date, years: number) {
  const shifted = new Date(date);
  shifted.setUTCFullYear(shifted.getUTCFullYear() - years);
  return shifted;
}

function formatHistoryDateLabel(value: string) {
  return value.slice(0, 7).replace('-', '/');
}

function getDateInputWeekday(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  const weekday = date.getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

function MarketHistoryAndSimulator({ secId, indexName }: { secId: string; indexName: string }) {
  const tf = useTFallback();
  const today = useMemo(() => new Date(), []);
  const defaultStartDate = formatDateInputValue(shiftDateByYears(today, 1));
  const [historyRange, setHistoryRange] = useState<EastmoneyMarketHistoryRange>('1y');
  const historyRangeTabs = useRovingTabNavigation<EastmoneyMarketHistoryRange>({
    values: MARKET_HISTORY_RANGE_IDS,
    activeValue: historyRange,
    onSelect: setHistoryRange
  });
  const [historyTargetId, setHistoryTargetId] = useState(`cn:${secId}`);
  const [historyPoints, setHistoryPoints] = useState<EastmoneyMarketHistoryPoint[]>([]);
  const [historyStatus, setHistoryStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [historyError, setHistoryError] = useState('');
  const [simulationFrequency, setSimulationFrequency] =
    useState<InvestmentSimulationFrequency>('monthly');
  const [simulationWeekday, setSimulationWeekday] = useState(() =>
    getDateInputWeekday(defaultStartDate)
  );
  const [simulationDayOfMonth, setSimulationDayOfMonth] = useState(() =>
    Number(defaultStartDate.slice(-2))
  );
  const [simulationAmount, setSimulationAmount] = useState('1000');
  const [simulationStartDate, setSimulationStartDate] = useState(() => defaultStartDate);
  const [simulationEndDate, setSimulationEndDate] = useState(() => formatDateInputValue(today));
  const [simulationStatus, setSimulationStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [simulationError, setSimulationError] = useState('');
  const [simulationResult, setSimulationResult] = useState<InvestmentSimulationResult | null>(null);
  const historyTarget = MARKET_HISTORY_TARGETS.find((item) => item.id === historyTargetId) || {
    id: `cn:${secId}`,
    provider: 'eastmoney' as const,
    identifier: secId,
    label: `A 股 · ${indexName}`
  };

  useEffect(() => {
    setHistoryTargetId((current) => (current.startsWith('cn:') ? `cn:${secId}` : current));
  }, [secId]);

  useEffect(() => {
    let cancelled = false;
    setHistoryStatus('loading');
    setHistoryError('');
    const fetchHistory =
      historyTarget.provider === 'yahoo' ? fetchGlobalMarketHistory : fetchEastmoneyIndexHistory;
    void fetchHistory(historyTarget.identifier, { range: historyRange })
      .then((points) => {
        if (cancelled) return;
        setHistoryPoints(points);
        setHistoryStatus('idle');
      })
      .catch((error) => {
        if (cancelled) return;
        setHistoryPoints([]);
        setHistoryStatus('error');
        setHistoryError(
          describeMarketFailure(error, tf, {
            network: [
              'investments.market.history.network',
              '连不上行情服务(请检查网络)，稍后重试。'
            ],
            httpStatus: [
              'investments.market.history.httpStatus',
              '行情服务暂时不可用，请稍后重试。'
            ]
          })
        );
      });
    return () => {
      cancelled = true;
    };
  }, [historyRange, historyTarget.identifier, historyTarget.provider, tf]);

  const historyTrend = useMemo<EastmoneyMarketTrendPoint[]>(
    () =>
      historyPoints.map((point) => ({
        time: `${point.date} 00:00`,
        label: formatHistoryDateLabel(point.date),
        value: point.value,
        volume: point.volume,
        amount: point.amount,
        average: null
      })),
    [historyPoints]
  );
  const historyChart = buildMarketTrendGeometry(historyTrend);
  const firstHistoryPoint = historyPoints[0];
  const lastHistoryPoint = historyPoints.at(-1);
  const historyChange =
    firstHistoryPoint && lastHistoryPoint && firstHistoryPoint.value > 0
      ? (lastHistoryPoint.value - firstHistoryPoint.value) / firstHistoryPoint.value
      : null;
  const historyTone = getMarketTone(historyChange === null ? null : historyChange * 100);

  async function runSimulation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSimulationStatus('loading');
    setSimulationError('');
    setSimulationResult(null);
    try {
      const fetchHistory =
        historyTarget.provider === 'yahoo' ? fetchGlobalMarketHistory : fetchEastmoneyIndexHistory;
      const points = await fetchHistory(historyTarget.identifier, {
        startDate: simulationStartDate,
        endDate: simulationEndDate
      });
      const result = simulateInvestmentPlan({
        points,
        startDate: simulationStartDate,
        endDate: simulationEndDate,
        amount: Number(simulationAmount),
        frequency: simulationFrequency,
        weekday: simulationWeekday,
        dayOfMonth: simulationDayOfMonth
      });
      if (!result) {
        throw new Error('所选区间没有足够的交易日数据，请调整日期或金额。');
      }
      setSimulationResult(result);
      setSimulationStatus('idle');
    } catch (error) {
      setSimulationStatus('error');
      setSimulationError(
        describeMarketFailure(error, tf, {
          network: ['investments.simulation.network', '连不上行情服务(请检查网络)，稍后重试。'],
          httpStatus: ['investments.simulation.httpStatus', '行情服务暂时不可用，请稍后重试。']
        })
      );
    }
  }

  return (
    <section
      className="investments-market-history-section"
      aria-label={tf('investments.marketHistoryAria', '大盘历史行情和投资模拟')}
    >
      <div className="investments-market-history-head">
        <div>
          <h4>{historyTarget.label.replace(/^.+?·\s*/, '')}历史走势</h4>
          <p>
            {historyTarget.provider === 'yahoo' ? 'Yahoo Finance 日线数据' : '东方财富日线数据'} ·
            按需获取；优先内存缓存，配置 MySQL/SQLite 后落库 7 天，长期未访问自动清理
          </p>
        </div>
        <div className="investments-market-history-controls">
          <label className="investments-market-history-target">
            <span>{tf('investments.marketHistoryTarget', '历史模拟标的')}</span>
            <select
              value={historyTargetId}
              onChange={(event) => {
                setHistoryTargetId(event.target.value);
                setSimulationResult(null);
              }}
              aria-label={tf('investments.marketHistoryTarget', '历史模拟标的')}
            >
              {MARKET_HISTORY_TARGETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <div
            className="investments-market-history-range-tabs"
            role="tablist"
            aria-label={tf('investments.marketHistoryRange', '历史行情区间')}
          >
            {MARKET_HISTORY_RANGES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={historyRange === item.id}
                tabIndex={historyRangeTabs.tabIndexFor(item.id)}
                onKeyDown={(event) => historyRangeTabs.onTabKeyDown(event, item.id)}
                onClick={() => setHistoryRange(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="investments-market-history-grid">
        <div className="investments-market-history-chart-card">
          {historyChart.linePath ? (
            <>
              <div className="investments-market-history-summary">
                <span>
                  {tf('investments.simulation.start', '起点')}{' '}
                  <strong>{formatMarketIndexValue(firstHistoryPoint?.value)}</strong>
                </span>
                <span>
                  {tf('investments.market.latest', '最新')}
                  <strong>{formatMarketIndexValue(lastHistoryPoint?.value)}</strong>
                </span>
                <strong className={historyTone}>
                  {historyChange === null ? '--' : formatMarketPercent(historyChange * 100)}
                </strong>
              </div>
              <svg
                className={`investments-market-history-chart ${historyTone}`}
                viewBox={`0 0 ${historyChart.width} ${historyChart.height}`}
                role="img"
                aria-label={`${historyTarget.label.replace(/^.+?·\s*/, '')}${MARKET_HISTORY_RANGES.find((item) => item.id === historyRange)?.label || ''}历史走势`}
              >
                <defs>
                  <linearGradient id="investments-market-history-area" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="currentColor" stopOpacity="0.2" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {[0, 0.5, 1].map((ratio) => (
                  <line
                    key={ratio}
                    className="investments-market-chart-grid"
                    x1={historyChart.plotLeft}
                    x2={historyChart.plotRight}
                    y1={
                      historyChart.plotTop +
                      (historyChart.plotBottom - historyChart.plotTop) * ratio
                    }
                    y2={
                      historyChart.plotTop +
                      (historyChart.plotBottom - historyChart.plotTop) * ratio
                    }
                  />
                ))}
                <path className="investments-market-chart-area" d={historyChart.areaPath} />
                <path className="investments-market-chart-line" d={historyChart.linePath} />
                {[historyChart.min, historyChart.mid, historyChart.max].map((value, index) => (
                  <text
                    key={`${value}-${index}`}
                    className="investments-market-chart-axis-label"
                    x="2"
                    y={
                      historyChart.plotBottom -
                      (index / 2) * (historyChart.plotBottom - historyChart.plotTop)
                    }
                    dominantBaseline="middle"
                  >
                    {formatMarketIndexValue(value)}
                  </text>
                ))}
              </svg>
              <div className="investments-market-history-axis" aria-hidden="true">
                {historyChart.labels.map((label, index) => (
                  <span key={`${label}-${index}`}>{label}</span>
                ))}
              </div>
            </>
          ) : (
            <div className="investments-market-chart-empty" role="status">
              <strong>
                {historyStatus === 'loading'
                  ? tf('investments.market.historyLoading', '历史数据加载中')
                  : tf('investments.market.historyEmpty', '暂无历史数据')}
              </strong>
              <span>{historyError || '选择区间后会显示日线走势。'}</span>
            </div>
          )}
        </div>

        <form className="investments-simulation-panel" onSubmit={runSimulation}>
          <div>
            <h4>{tf('investments.simulation.title', '定投模拟')}</h4>
            <p>
              {tf(
                'investments.simulation.subtitle',
                '用历史收盘价估算：按计划投入后，期末大约剩多少。'
              )}
            </p>
          </div>
          <div className="investments-simulation-fields">
            <label>
              <span>{tf('investments.simulation.frequency', '频率')}</span>
              <select
                value={simulationFrequency}
                onChange={(event) =>
                  setSimulationFrequency(event.target.value as InvestmentSimulationFrequency)
                }
              >
                <option value="trading-daily">
                  {tf('investments.simulation.everyTradingDay', '每个交易日')}
                </option>
                <option value="monthly">{tf('investments.simulation.monthly', '每月')}</option>
                <option value="weekly">{tf('investments.simulation.weekly', '每周')}</option>
              </select>
            </label>
            {simulationFrequency === 'weekly' ? (
              <label>
                <span>{tf('investments.simulation.weekly', '每周')}几</span>
                <select
                  value={simulationWeekday}
                  onChange={(event) => setSimulationWeekday(Number(event.target.value))}
                  aria-label={tf('investments.planWeekday', '定投每周几')}
                >
                  {SIMULATION_WEEKDAYS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {simulationFrequency === 'monthly' ? (
              <label>
                <span>{tf('investments.simulation.monthly', '每月')}几号</span>
                <select
                  value={simulationDayOfMonth}
                  onChange={(event) => setSimulationDayOfMonth(Number(event.target.value))}
                  aria-label={tf('investments.planMonthDay', '定投每月几号')}
                >
                  {SIMULATION_MONTH_DAYS.map((day) => (
                    <option key={day} value={day}>
                      {day} 号
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              <span>{tf('investments.market.sim.amount', '每期金额')}</span>
              <input
                type="number"
                min="1"
                step="1"
                value={simulationAmount}
                onChange={(event) => setSimulationAmount(event.target.value)}
                aria-label={tf('investments.market.sim.amountAria', '定投每期金额')}
              />
            </label>
            <label>
              <span>{tf('investments.market.sim.startDate', '开始日期')}</span>
              <DatePicker
                value={simulationStartDate}
                onChange={setSimulationStartDate}
                ariaLabel={tf(
                  'investments.market.sim.startDateAria',
                  tf('investments.market.sim.startDateAria', '定投开始日期')
                )}
              />
            </label>
            <label>
              <span>{tf('investments.market.sim.endDate', '结束日期')}</span>
              <DatePicker
                value={simulationEndDate}
                onChange={setSimulationEndDate}
                ariaLabel={tf(
                  'investments.market.sim.endDateAria',
                  tf('investments.market.sim.endDateAria', '定投结束日期')
                )}
              />
            </label>
          </div>
          <button
            type="submit"
            className="primary investments-simulation-submit"
            disabled={simulationStatus === 'loading'}
          >
            {simulationStatus === 'loading'
              ? tf('investments.market.sim.running', '模拟中…')
              : tf('investments.market.sim.run', '开始模拟')}
          </button>
          {simulationError ? (
            <p className="investments-market-error" role="alert">
              {simulationError}
            </p>
          ) : null}
          {simulationResult ? (
            <div
              className="investments-simulation-result"
              aria-label={tf('investments.market.sim.resultAria', '定投模拟结果')}
            >
              <div>
                <span>{tf('investments.market.sim.contributed', '累计投入')}</span>
                <strong>{formatCurrencyAuto(simulationResult.investedAmount)}</strong>
              </div>
              <div>
                <span>{tf('investments.market.sim.finalValue', '期末资产')}</span>
                <strong>{formatCurrencyAuto(simulationResult.endingValue)}</strong>
              </div>
              <div className={simulationResult.profit >= 0 ? 'is-positive' : 'is-negative'}>
                <span>{tf('investments.market.sim.profit', '模拟盈亏')}</span>
                <strong>{formatCurrencyAuto(simulationResult.profit)}</strong>
              </div>
              <div className={simulationResult.returnRate >= 0 ? 'is-positive' : 'is-negative'}>
                <span>{tf('investments.market.sim.returnRate', '收益率')}</span>
                <strong>{formatMarketPercent(simulationResult.returnRate * 100)}</strong>
              </div>
              <small>
                共 {simulationResult.contributionCount} 次 · {simulationResult.firstBuyDate} 至{' '}
                {simulationResult.lastBuyDate} · 估值日 {simulationResult.valuationDate}
              </small>
            </div>
          ) : null}
        </form>
      </div>
      <p className="investments-market-source-note investments-simulation-method-note">
        计算口径：按计划日在历史日线中顺延到下一个可用交易日买入，期末按结束日前最后收盘价估值；
        {tf('investments.metric.return', '收益')}率为模拟盈亏 ÷
        累计投入，未年化。仅模拟指数点位，不代表实际基金收益，且不含申购费、分红、税费和滑点。
      </p>
    </section>
  );
}

function MarketOverviewPanel({
  overview,
  globalQuotes,
  globalStatus,
  globalError,
  selectedSecId,
  status,
  error,
  onSelect
}: {
  overview: EastmoneyMarketOverview | null;
  globalQuotes: GlobalMarketQuote[];
  globalStatus: 'idle' | 'loading' | 'error';
  globalError: string;
  selectedSecId: string;
  status: 'idle' | 'loading' | 'error';
  error: string;
  onSelect: (secId: string) => void;
}) {
  const tf = useTFallback();
  const quotes = useMemo(() => overview?.quotes || [], [overview?.quotes]);
  const [chinaFirst, setChinaFirst] = useState(false);
  const quoteGrid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (quoteGrid.current) quoteGrid.current.scrollLeft = 0;
  }, [chinaFirst]);
  const chinaCards = EASTMONEY_MARKET_INDEXES.map((index) => ({ kind: 'china' as const, index }));
  const globalCards = GLOBAL_MARKET_INDEXES.map((index) => ({ kind: 'global' as const, index }));
  const cards = chinaFirst ? [...chinaCards, ...globalCards] : [...globalCards, ...chinaCards];
  const quoteBySecId = new Map(quotes.map((quote) => [quote.secId, quote]));
  const activeIndex = EASTMONEY_MARKET_INDEXES.find((item) => item.secId === selectedSecId);
  const selectedQuote =
    quoteBySecId.get(selectedSecId) ||
    quotes.find((quote) => quote.code === activeIndex?.code) ||
    quotes[0] ||
    EASTMONEY_MARKET_INDEXES.find((item) => item.secId === selectedSecId);
  const isTrendCurrent = overview?.selectedSecId === selectedSecId;
  const selectedTrend = isTrendCurrent ? overview?.trend || [] : [];
  const chart = buildMarketTrendGeometry(selectedTrend);
  const [hoveredTrendIndex, setHoveredTrendIndex] = useState<number | null>(null);
  const [flashingQuoteIds, setFlashingQuoteIds] = useState<Set<string>>(() => new Set());
  const previousQuoteValuesRef = useRef<Map<string, string>>(new Map());
  const flashTimerRef = useRef<number | null>(null);
  const totalAmount = quotes.reduce((sum, item) => sum + (item.amount || 0), 0);
  const selectedQuoteData =
    selectedQuote && 'amount' in selectedQuote ? (selectedQuote as EastmoneyMarketQuote) : null;
  const updatedAt = overview?.updatedAt ? formatDateTimeLabel(overview.updatedAt) : '';
  const isSwitchingTrend = status === 'loading' && !isTrendCurrent;
  const activeTrendPoint =
    chart.points[hoveredTrendIndex ?? chart.points.length - 1] ||
    chart.points[chart.points.length - 1] ||
    null;
  const hoveredTrendPoint = hoveredTrendIndex === null ? null : activeTrendPoint;
  const globalQuoteById = useMemo(
    () => new Map(globalQuotes.map((quote) => [quote.id, quote])),
    [globalQuotes]
  );
  const globalQuotesRef = useRef(globalQuotes);
  globalQuotesRef.current = globalQuotes;
  const isAnyMarketOpen = isLiveMarketPollingTime(tf);
  const [selectedGlobalId, setSelectedGlobalId] = useState<string | null>(null);
  const [globalChartMode, setGlobalChartMode] = useState<'line' | 'kline'>('line');
  const [globalTrendPoints, setGlobalTrendPoints] = useState<GlobalMarketTrendPoint[]>([]);
  const [globalKlinePoints, setGlobalKlinePoints] = useState<GlobalMarketTrendPoint[]>([]);
  const [globalTrendRange, setGlobalTrendRange] = useState<GlobalTrendRange>('intraday');
  const [globalPreviousCloseDate, setGlobalPreviousCloseDate] = useState('');
  const [globalChartStatus, setGlobalChartStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [globalChartError, setGlobalChartError] = useState('');
  const [hoveredGlobalPointIndex, setHoveredGlobalPointIndex] = useState<number | null>(null);
  const selectedGlobalIndex = GLOBAL_MARKET_INDEXES.find((item) => item.id === selectedGlobalId);
  const selectedGlobalQuote =
    selectedGlobalId === null ? undefined : globalQuoteById.get(selectedGlobalId);
  const globalTrendChart = buildGlobalTrendChartGeometry(globalTrendPoints);
  const globalKlineChart = buildGlobalKlineChartGeometry(globalKlinePoints);
  const hoveredGlobalCandle =
    hoveredGlobalPointIndex === null
      ? null
      : globalKlineChart.candles[hoveredGlobalPointIndex] || null;
  const globalActiveTrendPoint =
    globalTrendChart.points[hoveredGlobalPointIndex ?? globalTrendChart.points.length - 1] ||
    globalTrendChart.points[globalTrendChart.points.length - 1] ||
    null;
  const globalHoveredTrendPoint = hoveredGlobalPointIndex === null ? null : globalActiveTrendPoint;
  const quoteUpdateSignature = [
    ...quotes.map((quote) => `cn:${quote.secId}:${quote.value ?? ''}:${quote.changePercent ?? ''}`),
    ...globalQuotes.map(
      (quote) => `global:${quote.id}:${quote.value ?? ''}:${quote.changePercent ?? ''}`
    )
  ].join('|');

  useEffect(() => {
    setHoveredTrendIndex(null);
  }, [selectedSecId]);

  useEffect(() => {
    if (!selectedGlobalId) {
      setGlobalTrendPoints([]);
      setGlobalKlinePoints([]);
      setGlobalTrendRange('intraday');
      setGlobalChartStatus('idle');
      setGlobalChartError('');
      setHoveredGlobalPointIndex(null);
      return;
    }

    let cancelled = false;
    setGlobalChartStatus('loading');
    setGlobalChartError('');
    setHoveredGlobalPointIndex(null);

    const historyRange = globalTrendRange === 'intraday' ? '1m' : globalTrendRange;
    const request = Promise.allSettled([
      globalTrendRange === 'intraday'
        ? fetchGlobalMarketTrend(selectedGlobalId)
        : Promise.resolve([] as GlobalMarketTrendPoint[]),
      fetchGlobalMarketHistory(selectedGlobalId, { range: historyRange })
    ]).then(([trendResult, historyResult]) => {
      if (trendResult.status === 'rejected') throw trendResult.reason;
      if (!cancelled) {
        const trend = trendResult.value;
        const history = historyResult.status === 'fulfilled' ? historyResult.value : [];
        const historyPoints: GlobalMarketTrendPoint[] = history.map((point) => ({
          dateTime: `${point.date}T12:00:00`,
          label: point.date.slice(5),
          value: point.value,
          open: point.open ?? point.value,
          high: point.high ?? point.value,
          low: point.low ?? point.value,
          average: point.value,
          changePercent: point.changePercent,
          volume: point.volume,
          amount: point.amount
        }));
        setGlobalTrendPoints(globalTrendRange === 'intraday' ? trend : historyPoints);
        setGlobalKlinePoints(globalTrendRange === 'intraday' ? trend : historyPoints);
        const quoteDate = globalQuotesRef.current
          .find((quote) => quote.id === selectedGlobalId)
          ?.updatedAt.slice(0, 10);
        setGlobalPreviousCloseDate(
          history.at(-1)?.date === quoteDate
            ? history.at(-2)?.date || ''
            : history.at(-1)?.date || ''
        );
      }
    });

    request
      .then(() => {
        if (!cancelled) setGlobalChartStatus('idle');
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setGlobalChartStatus('error');
        setGlobalChartError(
          reason instanceof Error
            ? reason.message
            : tf('investments.market.globalTrendError', '国际大盘走势加载失败，请稍后重试。')
        );
      });

    return () => {
      cancelled = true;
    };
  }, [globalChartMode, globalTrendRange, selectedGlobalId, tf]);

  useEffect(() => {
    if (!selectedGlobalId || globalChartMode !== 'kline') return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      if (globalTrendRange !== 'intraday') {
        fetchGlobalMarketHistory(selectedGlobalId, { range: globalTrendRange })
          .then((history) => {
            if (cancelled) return;
            setGlobalKlinePoints(
              history.map((point) => ({
                dateTime: `${point.date}T12:00:00`,
                label: point.date.slice(5),
                value: point.value,
                open: point.open ?? point.value,
                high: point.high ?? point.value,
                low: point.low ?? point.value,
                average: point.value,
                changePercent: point.changePercent,
                volume: point.volume,
                amount: point.amount
              }))
            );
          })
          .catch(() => undefined);
        return;
      }
      fetchGlobalMarketTrend(selectedGlobalId)
        .then((points) => {
          if (!cancelled) setGlobalKlinePoints(points);
        })
        .catch(() => {
          // Keep the last complete candle snapshot visible through brief provider hiccups.
        });
    }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [globalChartMode, globalTrendRange, selectedGlobalId, tf]);

  useEffect(() => {
    const currentValues = new Map<string, string>();
    quotes.forEach((quote) => {
      currentValues.set(`cn:${quote.secId}`, `${quote.value ?? ''}:${quote.changePercent ?? ''}`);
    });
    globalQuotes.forEach((quote) => {
      currentValues.set(`global:${quote.id}`, `${quote.value ?? ''}:${quote.changePercent ?? ''}`);
    });

    const previousValues = previousQuoteValuesRef.current;
    const changedIds = new Set<string>();
    if (previousValues.size > 0) {
      currentValues.forEach((value, id) => {
        if (previousValues.has(id) && previousValues.get(id) !== value) changedIds.add(id);
      });
    }
    previousQuoteValuesRef.current = currentValues;

    if (changedIds.size === 0) return;
    setFlashingQuoteIds(changedIds);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setFlashingQuoteIds(new Set());
      flashTimerRef.current = null;
    }, 920);
  }, [globalQuotes, quoteUpdateSignature, quotes]);

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    },
    []
  );

  function handleChartPointerMove(event: MouseEvent<HTMLDivElement>) {
    if (!chart.points.length) return;

    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;

    const x = ((event.clientX - rect.left) / rect.width) * chart.width;
    let closestIndex = 0;
    let closestDistance = Number.POSITIVE_INFINITY;

    chart.points.forEach((point, index) => {
      const distance = Math.abs(point.x - x);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    });

    setHoveredTrendIndex(closestIndex);
  }

  function handleGlobalCardSelect(indexId: string) {
    setSelectedGlobalId((current) => (current === indexId ? null : indexId));
    setGlobalChartMode('line');
    setGlobalTrendRange('intraday');
    setGlobalTrendPoints([]);
    setGlobalKlinePoints([]);
    setGlobalChartStatus('idle');
    setGlobalChartError('');
    setHoveredGlobalPointIndex(null);
  }

  function handleGlobalTrendPointerMove(
    event: Pick<ReactPointerEvent<HTMLDivElement>, 'currentTarget' | 'clientX'>
  ) {
    if (!globalTrendChart.points.length) return;

    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;

    const x = ((event.clientX - rect.left) / rect.width) * globalTrendChart.width;
    let closestIndex = 0;
    let closestDistance = Number.POSITIVE_INFINITY;

    globalTrendChart.points.forEach((point, index) => {
      const distance = Math.abs(point.x - x);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    });

    setHoveredGlobalPointIndex(closestIndex);
  }

  function handleGlobalKlinePointerMove(
    event: Pick<ReactPointerEvent<HTMLDivElement>, 'currentTarget' | 'clientX'>
  ) {
    if (!globalKlineChart.candles.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * globalKlineChart.width;
    let closestIndex = 0;
    let closestDistance = Number.POSITIVE_INFINITY;
    globalKlineChart.candles.forEach((candle, index) => {
      const distance = Math.abs(candle.x - x);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    });
    setHoveredGlobalPointIndex(closestIndex);
  }

  const activeTrendText =
    activeTrendPoint && Number.isFinite(activeTrendPoint.value)
      ? `${activeTrendPoint.label || tf('investments.market.current', '当前')} · ${formatMarketIndexValue(activeTrendPoint.value)}`
      : tf('investments.market.waitingTrend', '等待分时线');

  return (
    <section
      className={`panel investments-market-panel ${status === 'loading' ? 'is-loading' : ''}`}
      data-investment-support-title={tf('investments.market.overviewTitle', '大盘概览')}
    >
      <div className="investments-market-head">
        <div>
          <h3>{tf('investments.market.overviewTitle', '大盘概览')}</h3>
          <p>
            {updatedAt
              ? `${tf('investments.market.eastmoney', '东方财富行情')} · ${updatedAt}`
              : tf('investments.market.eastmoney', '东方财富行情')}
          </p>
        </div>
        <div
          className="investments-market-live-status"
          aria-label={tf('investments.market.liveStatusAria', '大盘自动更新状态')}
        >
          <span className="investments-market-live-dot" aria-hidden="true" />
          <div>
            <strong>{tf('investments.market.livePolling', '实时轮询')}</strong>
            <small>
              {isAnyMarketOpen
                ? tf('investments.market.liveTrading', '交易中 · 每 10 秒自动更新')
                : tf('investments.market.liveClosed', '非交易时段 · 保留最近行情')}
            </small>
          </div>
        </div>
      </div>

      <GlobalMarketClock onChinaFirst={setChinaFirst} />

      <div
        className="investments-global-quotes"
        aria-label={tf(
          'investments.market.globalQuotesAria',
          tf('investments.market.globalQuotesAria', '全球主要指数行情')
        )}
      >
        <div className="investments-global-quotes-head">
          <div>
            <strong>{tf('investments.market.globalQuotesTitle', '全球主要指数')}</strong>
          </div>
          {globalStatus === 'loading' ? (
            <small>{tf('investments.market.updating', '更新中…')}</small>
          ) : null}
          {globalStatus === 'error' ? (
            <small>{globalError || tf('investments.market.updateFailed', '暂时无法更新')}</small>
          ) : null}
        </div>
        <div className="investments-global-quote-grid" ref={quoteGrid}>
          {cards.map(({ kind, index }) => {
            if (kind === 'china') {
              const quote = quoteBySecId.get(index.secId);
              const tone = getMarketTone(quote?.changePercent ?? null);
              return (
                <article
                  key={`cn:${index.secId}`}
                  className={`investments-global-quote-card ${tone} ${
                    flashingQuoteIds.has(`cn:${index.secId}`) ? 'is-updating' : ''
                  } ${!selectedGlobalId && selectedSecId === index.secId ? 'is-selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={!selectedGlobalId && selectedSecId === index.secId}
                  onClick={() => {
                    setSelectedGlobalId(null);
                    onSelect(index.secId);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setSelectedGlobalId(null);
                      onSelect(index.secId);
                    }
                  }}
                >
                  <div className="investments-global-quote-name">
                    <span>
                      <MarketFlag flag="🇨🇳" />
                      {tf('investments.market.aShares', 'A 股')}
                    </span>
                    <strong>
                      <span className="investments-index-name-full">{index.name}</span>
                      <span className="investments-index-name-short">
                        {compactMarketIndexName(index.name)}
                      </span>
                    </strong>
                  </div>
                  <b>{formatMarketIndexValue(quote?.value)}</b>
                  <time
                    className="investments-global-quote-time"
                    dateTime={overview?.updatedAt || undefined}
                  >
                    {tf('investments.market.quoteTimePrefix', '行情')}{' '}
                    {formatMarketTimestamp(overview?.updatedAt) ||
                      tf('investments.market.quoteTimeUnavailable', '时间未知')}
                  </time>
                  <span className={tone}>{formatMarketPercent(quote?.changePercent ?? null)}</span>
                </article>
              );
            }
            const quote = globalQuoteById.get(index.id);
            const tone = getMarketTone(quote?.changePercent ?? null);
            return (
              <article
                key={index.id}
                className={`investments-global-quote-card ${tone} ${
                  flashingQuoteIds.has(`global:${index.id}`) ? 'is-updating' : ''
                } ${selectedGlobalId === index.id ? 'is-selected' : ''}`}
                role="button"
                tabIndex={0}
                aria-pressed={selectedGlobalId === index.id}
                onClick={() => handleGlobalCardSelect(index.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    handleGlobalCardSelect(index.id);
                  }
                }}
              >
                <div className="investments-global-quote-name">
                  <span>
                    <MarketFlag flag={index.flag} />
                    {index.market}
                  </span>
                  <strong>
                    <span className="investments-index-name-full">{index.name}</span>
                    <span className="investments-index-name-short">
                      {compactMarketIndexName(index.name)}
                    </span>
                  </strong>
                </div>
                <b>{quote ? formatMarketIndexValue(quote.value) : '--'}</b>
                <time
                  className="investments-global-quote-time"
                  dateTime={quote?.updatedAt || undefined}
                >
                  {tf('investments.market.quoteTimePrefix', '行情')}{' '}
                  {formatMarketTimestamp(quote?.updatedAt) ||
                    tf('investments.market.quoteTimeUnavailable', '时间未知')}
                </time>
                <span className={tone}>{formatMarketPercent(quote?.changePercent ?? null)}</span>
                {/*
                  盘前/盘后:美股指数本身没有这两段交易,服务端用对应 ETF 的价格代替,
                  所以这里**必须把 ETF 代码显示出来**,否则会被当成指数本身在动。
                  只在当前确实处于盘前/盘后时段时才有值(`extended` 为 null 时不渲染)。
                */}
                {quote?.extended ? (
                  <span className="investments-global-quote-extended">
                    <em>
                      {tf(
                        quote.extended.session === 'pre'
                          ? 'investments.market.extendedPre'
                          : 'investments.market.extendedPost',
                        quote.extended.session === 'pre' ? '盘前' : '盘后'
                      )}
                    </em>
                    <span className="investments-global-quote-extended-symbol">
                      {quote.extended.symbol}
                    </span>
                    <span>{formatMarketIndexValue(quote.extended.price)}</span>
                    <span
                      className={
                        quote.extended.changePercent > 0
                          ? 'is-up'
                          : quote.extended.changePercent < 0
                            ? 'is-down'
                            : ''
                      }
                    >
                      {formatMarketPercent(quote.extended.changePercent)}
                    </span>
                  </span>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>

      {selectedGlobalId && selectedGlobalIndex ? (
        <section
          className="investments-global-trend-panel"
          aria-label={tf(
            'investments.market.globalTrendAria',
            tf('investments.market.globalTrendAria', '国际大盘走势图')
          )}
        >
          <div className="investments-global-trend-head">
            <div>
              <strong>
                <MarketFlag flag={selectedGlobalIndex.flag} /> {selectedGlobalIndex.market} ·{' '}
                <span className="investments-index-name-full">{selectedGlobalIndex.name}</span>
                <span className="investments-index-name-short">
                  {compactMarketIndexName(selectedGlobalIndex.name)}
                </span>
              </strong>
              <span>
                {selectedGlobalQuote
                  ? `${formatMarketIndexValue(selectedGlobalQuote.value)} · ${
                      globalPreviousCloseDate
                        ? `${globalPreviousCloseDate}${tf('investments.market.closeSuffix', ' 收盘')}`
                        : tf('investments.market.lastSessionClose', '最近交易日收盘')
                    } ${formatMarketIndexValue(selectedGlobalQuote.previousClose)}`
                  : tf('investments.market.yahooRealtime', 'Yahoo Finance 实时走势')}
              </span>
            </div>
            <div
              className="investments-global-trend-toggle"
              role="group"
              aria-label={tf('investments.market.chartModeAria', '走势图模式')}
            >
              <button
                type="button"
                className={globalChartMode === 'line' ? 'is-active' : ''}
                aria-pressed={globalChartMode === 'line'}
                onClick={() => setGlobalChartMode('line')}
              >
                {tf('investments.market.modeIntraday', '分时')}
              </button>
              <button
                type="button"
                className={globalChartMode === 'kline' ? 'is-active' : ''}
                aria-pressed={globalChartMode === 'kline'}
                onClick={() => setGlobalChartMode('kline')}
              >
                {tf('investments.market.modeCandle', 'K 线')}
              </button>
              <div
                className="investments-global-trend-range"
                role="group"
                aria-label={tf('investments.market.chartRangeAria', '历史趋势范围')}
              >
                {(
                  [
                    ['1w', tf('investments.market.rangeWeek', '1 周')],
                    ['1m', tf('investments.market.rangeMonth', '1 月')],
                    ['1y', tf('investments.market.rangeYear', '1 年')]
                  ] as const
                ).map(([range, label]) => (
                  <button
                    key={range}
                    type="button"
                    className={globalTrendRange === range ? 'is-active' : ''}
                    aria-pressed={globalTrendRange === range}
                    onClick={() => {
                      setGlobalTrendRange(range);
                      setGlobalChartMode('line');
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="investments-global-trend-stage">
            {globalChartMode === 'line' ? (
              globalTrendChart.linePath ? (
                <div
                  className="investments-market-chart-wrap"
                  onMouseLeave={() => setHoveredGlobalPointIndex(null)}
                  onPointerLeave={() => setHoveredGlobalPointIndex(null)}
                >
                  <div
                    className="investments-market-chart-stage"
                    onMouseMove={handleGlobalTrendPointerMove}
                    onPointerMove={handleGlobalTrendPointerMove}
                  >
                    <svg
                      className={`investments-market-chart ${getMarketTone(
                        selectedGlobalQuote?.changePercent
                      )}`}
                      viewBox={`0 0 ${globalTrendChart.width} ${globalTrendChart.height}`}
                      role="img"
                      aria-label={`${selectedGlobalIndex.name}${tf('investments.market.realtimeTrendSuffix', '实时走势')}`}
                    >
                      <defs>
                        <linearGradient
                          id="investments-global-market-area"
                          x1="0"
                          x2="0"
                          y1="0"
                          y2="1"
                        >
                          <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
                          <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      <path
                        className="investments-market-chart-area"
                        d={globalTrendChart.areaPath}
                      />
                      {[0, 0.5, 1].map((ratio) => (
                        <line
                          key={ratio}
                          className="investments-market-chart-grid"
                          x1={globalTrendChart.plotLeft}
                          x2={globalTrendChart.plotRight}
                          y1={
                            globalTrendChart.plotTop +
                            (globalTrendChart.plotBottom - globalTrendChart.plotTop) * ratio
                          }
                          y2={
                            globalTrendChart.plotTop +
                            (globalTrendChart.plotBottom - globalTrendChart.plotTop) * ratio
                          }
                        />
                      ))}
                      {[0, 0.5, 1].map((ratio) => (
                        <line
                          key={`baseline-${ratio}`}
                          className="investments-market-chart-baseline"
                          x1={globalTrendChart.plotLeft}
                          x2={globalTrendChart.plotRight}
                          y1={
                            globalTrendChart.plotTop +
                            (globalTrendChart.plotBottom - globalTrendChart.plotTop) * ratio
                          }
                          y2={
                            globalTrendChart.plotTop +
                            (globalTrendChart.plotBottom - globalTrendChart.plotTop) * ratio
                          }
                        />
                      ))}
                      {[
                        { label: globalTrendChart.max, y: globalTrendChart.plotTop },
                        {
                          label: globalTrendChart.mid,
                          y: (globalTrendChart.plotTop + globalTrendChart.plotBottom) / 2
                        },
                        { label: globalTrendChart.min, y: globalTrendChart.plotBottom }
                      ].map((axis) => (
                        <text
                          key={`${axis.label}-${axis.y}`}
                          className="investments-market-chart-axis-label"
                          x="2"
                          y={axis.y}
                          dominantBaseline="middle"
                        >
                          {axis.label === null ? '' : formatMarketIndexValue(axis.label)}
                        </text>
                      ))}
                      {globalHoveredTrendPoint ? (
                        <>
                          <line
                            className="investments-market-chart-cursor"
                            x1={globalHoveredTrendPoint.x}
                            x2={globalHoveredTrendPoint.x}
                            y1={globalTrendChart.plotTop}
                            y2={globalTrendChart.plotBottom}
                          />
                          <circle
                            className="investments-market-chart-point"
                            cx={globalHoveredTrendPoint.x}
                            cy={globalHoveredTrendPoint.y}
                            r="4.5"
                          />
                        </>
                      ) : null}
                      <path
                        className="investments-market-chart-line"
                        d={globalTrendChart.linePath}
                      />
                    </svg>
                    {globalHoveredTrendPoint ? (
                      <div
                        className="investments-market-chart-tooltip"
                        style={{
                          left: `${(globalHoveredTrendPoint.x / globalTrendChart.width) * 100}%`,
                          top: `${Math.max(
                            8,
                            ((globalHoveredTrendPoint.y - 14) / globalTrendChart.height) * 100
                          )}%`
                        }}
                        aria-hidden="true"
                      >
                        <strong>{globalHoveredTrendPoint.label}</strong>
                        <span>{formatMarketIndexValue(globalHoveredTrendPoint.value)}</span>
                      </div>
                    ) : null}
                  </div>
                  {globalTrendChart.labels.length ? (
                    <div className="investments-market-time-axis" aria-hidden="true">
                      {globalTrendChart.labels.map((label, index) => (
                        <span key={`${label}-${index}`}>{label}</span>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="investments-market-chart-empty">
                  <strong>
                    {globalChartStatus === 'error'
                      ? tf('investments.market.trendDisconnected', '走势暂时没有连上')
                      : globalChartStatus === 'loading'
                        ? tf('investments.market.trendLoading', '正在加载实时走势')
                        : tf('investments.market.trendWaiting', '等待实时走势')}
                  </strong>
                  <span>
                    {globalChartError ||
                      tf(
                        'investments.market.trendHint',
                        'Yahoo Finance 分时数据加载后会显示在这里。'
                      )}
                  </span>
                </div>
              )
            ) : globalKlineChart.candles.length ? (
              <div
                className="investments-global-kline-wrap"
                onMouseMove={handleGlobalKlinePointerMove}
                onPointerMove={handleGlobalKlinePointerMove}
                onMouseLeave={() => setHoveredGlobalPointIndex(null)}
                onPointerLeave={() => setHoveredGlobalPointIndex(null)}
              >
                {hoveredGlobalCandle ? (
                  <div
                    className="investments-global-kline-tooltip"
                    role="status"
                    aria-label={tf(
                      'investments.market.candleDetailAria',
                      tf('investments.market.candleDetailAria', 'K线详情')
                    )}
                  >
                    <strong>{hoveredGlobalCandle.label}</strong>
                    <span>
                      {tf('investments.market.candle.open', '开')}
                      <b>{formatMarketIndexValue(hoveredGlobalCandle.open)}</b>
                    </span>
                    <span>
                      {tf('investments.market.candle.high', '高')}
                      <b>{formatMarketIndexValue(hoveredGlobalCandle.high)}</b>
                    </span>
                    <span>
                      {tf('investments.market.candle.low', '低')}
                      <b>{formatMarketIndexValue(hoveredGlobalCandle.low)}</b>
                    </span>
                    <span>
                      {tf('investments.market.candle.close', '收')}
                      <b>{formatMarketIndexValue(hoveredGlobalCandle.value)}</b>
                    </span>
                    <span>
                      {tf('investments.market.candle.volume', '量')}
                      <b>{formatMarketAmount(hoveredGlobalCandle.volume, tf)}</b>
                    </span>
                  </div>
                ) : null}
                <svg
                  className={`investments-global-kline-svg ${getMarketTone(
                    selectedGlobalQuote?.changePercent
                  )}`}
                  viewBox={`0 0 ${globalKlineChart.width} ${globalKlineChart.height}`}
                  role="img"
                  aria-label={`${selectedGlobalIndex.name}${tf('investments.market.candleChartSuffix', 'K线图')}`}
                >
                  {[0, 0.5, 1].map((ratio) => (
                    <line
                      key={ratio}
                      className="investments-market-chart-grid"
                      x1={globalKlineChart.plotLeft}
                      x2={globalKlineChart.plotRight}
                      y1={
                        globalKlineChart.plotTop +
                        (globalKlineChart.plotBottom - globalKlineChart.plotTop) * ratio
                      }
                      y2={
                        globalKlineChart.plotTop +
                        (globalKlineChart.plotBottom - globalKlineChart.plotTop) * ratio
                      }
                    />
                  ))}
                  <line
                    className="investments-market-chart-grid investments-global-kline-volume-divider"
                    x1={globalKlineChart.plotLeft}
                    x2={globalKlineChart.plotRight}
                    y1={globalKlineChart.volumeTop}
                    y2={globalKlineChart.volumeTop}
                  />
                  {[
                    { label: globalKlineChart.max, y: globalKlineChart.plotTop },
                    {
                      label:
                        (globalKlineChart.min ?? 0) +
                        (globalKlineChart.max && globalKlineChart.min !== null
                          ? (globalKlineChart.max - globalKlineChart.min) / 2
                          : 0),
                      y: (globalKlineChart.plotTop + globalKlineChart.plotBottom) / 2
                    },
                    { label: globalKlineChart.min, y: globalKlineChart.plotBottom }
                  ].map((axis) => (
                    <text
                      key={`${axis.label}-${axis.y}`}
                      className="investments-market-chart-axis-label"
                      x="2"
                      y={axis.y}
                      dominantBaseline="middle"
                    >
                      {axis.label === null ? '' : formatMarketIndexValue(axis.label)}
                    </text>
                  ))}
                  {globalKlineChart.candles.map((candle) => {
                    const bodyTop = Math.min(candle.openY, candle.closeY);
                    const bodyHeight = Math.max(2, Math.abs(candle.closeY - candle.openY));
                    return (
                      <g
                        className={`investments-global-kline-candle ${candle.tone} ${hoveredGlobalCandle?.label === candle.label ? 'is-hovered' : ''}`}
                        key={candle.label}
                      >
                        <line x1={candle.x} x2={candle.x} y1={candle.highY} y2={candle.lowY} />
                        <rect
                          x={candle.x - candle.bodyWidth / 2}
                          y={bodyTop}
                          width={candle.bodyWidth}
                          height={bodyHeight}
                          rx="1"
                        />
                      </g>
                    );
                  })}
                  {hoveredGlobalCandle ? (
                    <line
                      className="investments-market-chart-cursor"
                      x1={hoveredGlobalCandle.x}
                      x2={hoveredGlobalCandle.x}
                      y1={globalKlineChart.plotTop}
                      y2={globalKlineChart.volumeBottom}
                    />
                  ) : null}
                  {globalKlineChart.volumeBars.map((bar) => (
                    <rect
                      key={`volume:${bar.label}`}
                      className={`investments-global-kline-volume-bar ${bar.tone}`}
                      x={
                        bar.x -
                        Math.max(
                          1,
                          Math.min(
                            5,
                            ((globalKlineChart.plotRight - globalKlineChart.plotLeft) /
                              Math.max(globalKlineChart.volumeBars.length, 1)) *
                              0.32
                          )
                        )
                      }
                      y={bar.y}
                      width={Math.max(
                        2,
                        Math.min(
                          10,
                          ((globalKlineChart.plotRight - globalKlineChart.plotLeft) /
                            Math.max(globalKlineChart.candles.length, 1)) *
                            0.58
                        )
                      )}
                      height={bar.height}
                      rx="1"
                    >
                      <title>{`${bar.label} · ${tf('investments.market.volume', '成交量')} ${formatMarketAmount(bar.volume, tf)}`}</title>
                    </rect>
                  ))}
                  <text
                    className="investments-market-chart-axis-label investments-global-kline-volume-label"
                    x={globalKlineChart.plotLeft}
                    y={globalKlineChart.volumeTop + 12}
                  >
                    {tf('investments.market.volume', '成交量')}
                  </text>
                </svg>
                {globalKlineChart.labels.length ? (
                  <div className="investments-market-time-axis" aria-hidden="true">
                    {globalKlineChart.labels.map((label, index) => (
                      <span key={`${label}-${index}`}>{label}</span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="investments-market-chart-empty">
                <strong>
                  {globalChartStatus === 'error'
                    ? tf('investments.market.candleDisconnected', 'K 线暂时没有连上')
                    : globalChartStatus === 'loading'
                      ? tf('investments.market.candleLoading', '正在加载 K 线')
                      : tf('investments.market.candleWaiting', '等待 K 线数据')}
                </strong>
                <span>
                  {globalChartError ||
                    tf(
                      'investments.market.candleHint',
                      'Yahoo Finance 历史 K 线加载后会显示在这里。'
                    )}
                </span>
              </div>
            )}
          </div>
        </section>
      ) : null}

      {!selectedGlobalId ? (
        <div className="investments-market-body">
          <div className="investments-market-main">
            <div
              className="investments-market-mini-stats"
              aria-label={`${activeIndex?.name || tf('investments.market.marketFallback', '大盘')}关键数据`}
            >
              <span>
                {tf('investments.market.latest', '最新')}
                <strong>{formatMarketIndexValue(selectedQuoteData?.value)}</strong>
                {overview?.updatedAt ? (
                  <time dateTime={overview.updatedAt}>
                    {tf('investments.market.quoteTimePrefix', '行情')}{' '}
                    {formatMarketTimestamp(overview.updatedAt)}
                  </time>
                ) : null}
              </span>
              <span>
                {tf('investments.market.high', '最高')}
                <strong>{formatMarketIndexValue(selectedQuoteData?.high)}</strong>
              </span>
              <span>
                {tf('investments.market.low', '最低')}
                <strong>{formatMarketIndexValue(selectedQuoteData?.low)}</strong>
              </span>
              <span>
                {tf('investments.market.turnover', '成交额')}
                <strong>{formatMarketAmount(selectedQuoteData?.amount, tf)}</strong>
              </span>
            </div>

            <div
              className="investments-market-chart-wrap"
              key={selectedSecId}
              onMouseLeave={() => setHoveredTrendIndex(null)}
            >
              {chart.linePath ? (
                <div
                  className="investments-market-chart-stage"
                  onMouseMove={handleChartPointerMove}
                >
                  <svg
                    className={`investments-market-chart ${getMarketTone(
                      selectedQuoteData?.changePercent
                    )}`}
                    viewBox={`0 0 ${chart.width} ${chart.height}`}
                    role="img"
                    aria-label={`${activeIndex?.name || tf('investments.market.indexFallback', '指数')}${tf('investments.market.intradayTrendAria', '分时走势')}`}
                  >
                    <defs>
                      <linearGradient id="investments-market-area" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
                        <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>
                    <path className="investments-market-chart-area" d={chart.areaPath} />
                    {[0, 0.5, 1].map((ratio) => (
                      <line
                        key={ratio}
                        className="investments-market-chart-grid"
                        x1={chart.plotLeft}
                        x2={chart.plotRight}
                        y1={chart.plotTop + (chart.plotBottom - chart.plotTop) * ratio}
                        y2={chart.plotTop + (chart.plotBottom - chart.plotTop) * ratio}
                      />
                    ))}
                    {chart.mid !== null ? (
                      <line
                        className="investments-market-chart-baseline"
                        x1={chart.plotLeft}
                        x2={chart.plotRight}
                        y1={(chart.plotTop + chart.plotBottom) / 2}
                        y2={(chart.plotTop + chart.plotBottom) / 2}
                      />
                    ) : null}
                    {[
                      { label: chart.max, y: chart.plotTop },
                      { label: chart.mid, y: (chart.plotTop + chart.plotBottom) / 2 },
                      { label: chart.min, y: chart.plotBottom }
                    ].map((axis) => (
                      <text
                        key={`${axis.label}-${axis.y}`}
                        className="investments-market-chart-axis-label"
                        x="2"
                        y={axis.y}
                        dominantBaseline="middle"
                      >
                        {axis.label === null ? '' : formatMarketIndexValue(axis.label)}
                      </text>
                    ))}
                    {hoveredTrendPoint ? (
                      <>
                        <line
                          className="investments-market-chart-cursor"
                          x1={hoveredTrendPoint.x}
                          x2={hoveredTrendPoint.x}
                          y1={chart.plotTop}
                          y2={chart.plotBottom}
                        />
                        <circle
                          className="investments-market-chart-point"
                          cx={hoveredTrendPoint.x}
                          cy={hoveredTrendPoint.y}
                          r="4.5"
                        />
                      </>
                    ) : null}
                    <path className="investments-market-chart-line" d={chart.linePath} />
                  </svg>
                  {hoveredTrendPoint ? (
                    <div
                      className="investments-market-chart-tooltip"
                      style={{
                        left: `${(hoveredTrendPoint.x / chart.width) * 100}%`,
                        top: `${Math.max(8, ((hoveredTrendPoint.y - 14) / chart.height) * 100)}%`
                      }}
                      aria-hidden="true"
                    >
                      <strong>{hoveredTrendPoint.label}</strong>
                      <span>{formatMarketIndexValue(hoveredTrendPoint.value)}</span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="investments-market-chart-empty">
                  <strong>
                    {status === 'error'
                      ? tf('investments.market.quoteDisconnected', '行情暂时没有连上')
                      : isSwitchingTrend
                        ? tf('investments.market.switchingIndex', '正在切换指数')
                        : tf('investments.market.waitingTrend', '等待分时线')}
                  </strong>
                  <span>
                    {error ||
                      `${activeIndex?.name || tf('investments.market.indexFallback', '指数')}${tf('investments.market.intradayHintSuffix', '分时线加载后会显示在这里。')}`}
                  </span>
                </div>
              )}

              {chart.labels.length ? (
                <div className="investments-market-time-axis" aria-hidden="true">
                  {chart.labels.map((label, index) => (
                    <span key={`${label}-${index}`}>{label}</span>
                  ))}
                </div>
              ) : null}

              <div className="investments-market-chart-foot">
                <div>
                  <strong>{activeTrendText}</strong>
                  <span>
                    {activeTrendPoint
                      ? `${tf('investments.market.averagePrefix', '均价')} ${formatMarketIndexValue(activeTrendPoint.average)}`
                      : tf('investments.market.intradayPoint', '分时点位')}
                  </span>
                </div>
                <div>
                  <span>
                    {tf('investments.market.turnover', '成交额')}
                    <strong>{formatMarketAmount(activeTrendPoint?.amount, tf)}</strong>
                  </span>
                  <span>
                    {tf('investments.market.volume', '成交量')}
                    <strong>{formatMarketAmount(activeTrendPoint?.volume, tf)}</strong>
                  </span>
                </div>
              </div>
            </div>
          </div>

          <aside
            className="investments-market-side"
            aria-label={tf('investments.market.turnoverAria', '大盘成交概览')}
          >
            <div className="investments-market-turnover-card">
              <span>{tf('investments.market.topIndicesTurnover', '四大指数成交额')}</span>
              <strong>{formatMarketAmount(totalAmount, tf)}</strong>
              <em>
                {activeIndex?.shortName || tf('investments.market.indexFallback', '指数')}{' '}
                {formatMarketPercent(selectedQuoteData?.changePercent)}
              </em>
            </div>
            <div className="investments-market-side-grid">
              <span>
                {tf('investments.market.selectedIndex', '选中指数')}
                <strong>{formatMarketAmount(selectedQuoteData?.amount, tf)}</strong>
              </span>
              <span>
                {tf('investments.market.previousClose', '昨收')}
                <strong>{formatMarketIndexValue(selectedQuoteData?.previousClose)}</strong>
              </span>
            </div>
          </aside>
        </div>
      ) : null}

      {!selectedGlobalId ? (
        <details className="investments-market-history-disclosure">
          <summary>
            {tf('investments.market.historyToggle', '查看历史走势与定投模拟')}
            <span>
              {tf('investments.market.historyToggleHint', '按需展开，不打断当前行情判断')}
            </span>
          </summary>
          <MarketHistoryAndSimulator
            secId={selectedSecId}
            indexName={activeIndex?.name || tf('investments.market.indexNameFallback', '大盘指数')}
          />
        </details>
      ) : null}

      {error && status === 'error' ? (
        <p className="investments-market-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

type MarketBoardView = string;

function IndustrySparkline({ board }: { board: EastmoneyMarketBoard }) {
  const tf = useTFallback();
  const [points, setPoints] = useState<number[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetchEastmoneyMarketBoardTrend(board.code)
      .then((trend) => {
        if (!cancelled) setPoints(trend.map((point) => point.value));
      })
      .catch(() => {
        if (!cancelled) setPoints([]);
      });
    return () => {
      cancelled = true;
    };
  }, [board.code]);
  if (points.length < 2) return <span className="investments-industry-sparkline-empty">—</span>;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const coordinates = points.map((point, index) => ({
    x: 2 + (index / (points.length - 1)) * 96,
    y: 24 - ((point - min) / range) * 19
  }));
  const line = coordinates
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(' ');
  return (
    <svg
      className={`investments-industry-sparkline ${getMarketTone(board.changePercent)}`}
      viewBox="0 0 100 28"
      aria-label={`${board.name}${tf('investments.market.boardTrendSuffix', '走势示意')}`}
      role="img"
    >
      <path d={line} />
      <circle
        cx={coordinates[coordinates.length - 1].x}
        cy={coordinates[coordinates.length - 1].y}
        r="1.8"
      />
    </svg>
  );
}

const HOT_INDUSTRY_FILTERS: Array<{ id: string; label: string; keywords?: string[] }> = [
  { id: 'all', label: '全部热门', keywords: undefined },
  { id: 'bank', label: '银行', keywords: ['银行'] },
  { id: 'technology', label: '科技', keywords: ['科技', '软件', '计算机'] },
  { id: 'semiconductor', label: '半导体', keywords: ['半导体', '芯片'] },
  { id: 'storage', label: '存储', keywords: ['存储', '存储器'] }
];

type MarketBreadth = {
  up: number;
  flat: number;
  down: number;
};

function getMarketBreadth(boards: EastmoneyMarketBoard[]): MarketBreadth {
  return boards.reduce(
    (total, board) => ({
      up: total.up + (board.upCount || 0),
      flat: total.flat + (board.flatCount || 0),
      down: total.down + (board.downCount || 0)
    }),
    { up: 0, flat: 0, down: 0 }
  );
}

function MarketBreadthDonut({ breadth, label }: { breadth: MarketBreadth; label: string }) {
  // 独立子组件:顶层的 tf 不在作用域里,自己取一次。
  const tf = useTFallback();
  const total = breadth.up + breadth.flat + breadth.down;
  const segments = [
    { id: 'up', value: breadth.up, color: 'var(--color-danger)' },
    { id: 'flat', value: breadth.flat, color: 'var(--color-text-tertiary)' },
    { id: 'down', value: breadth.down, color: 'var(--color-success)' }
  ];
  let offset = 0;

  return (
    <div className="investments-market-breadth-chart" aria-label={`${label}涨跌分布`}>
      <div className="investments-market-breadth-donut">
        <svg viewBox="0 0 100 100" role="img" aria-label={`${label}涨平跌占比`}>
          <circle className="investments-market-breadth-track" cx="50" cy="50" r="38" />
          {total > 0
            ? segments.map((segment) => {
                const percentage = (segment.value / total) * 100;
                const currentOffset = offset;
                offset += percentage;
                if (percentage <= 0) return null;
                return (
                  <circle
                    key={segment.id}
                    cx="50"
                    cy="50"
                    r="38"
                    pathLength="100"
                    stroke={segment.color}
                    strokeDasharray={`${percentage} ${100 - percentage}`}
                    strokeDashoffset={-currentOffset}
                    transform="rotate(-90 50 50)"
                  />
                );
              })
            : null}
        </svg>
        <div>
          <strong>{total || '--'}</strong>
          <span>{tf('investments.simulation.samples', '样本')}</span>
        </div>
      </div>
      <div className="investments-market-breadth-legend">
        <span className="is-up">
          {tf('investments.quote.up', '涨')} <b>{breadth.up || '--'}</b>
        </span>
        <span>
          {tf('investments.quote.flat', '平')} <b>{breadth.flat || '--'}</b>
        </span>
        <span className="is-down">
          {tf('investments.quote.down', '跌')} <b>{breadth.down || '--'}</b>
        </span>
      </div>
    </div>
  );
}

function MarketBoardsPanel({
  industryBoards,
  globalSectorBoards,
  globalSectorMeta,
  trackedThemes,
  conceptBoards,
  constituents,
  constituentStatus,
  industryMeta,
  view,
  selectedThemeCode,
  status,
  error,
  onSelectTheme,
  onAddTheme,
  onRenameTheme,
  onRemoveTheme,
  onRefresh,
  onLoadConstituents,
  onAskAi
}: {
  industryBoards: EastmoneyMarketBoard[];
  globalSectorBoards: EastmoneyMarketBoard[];
  globalSectorMeta: MarketDataMeta;
  trackedThemes: EastmoneyMarketTheme[];
  conceptBoards: EastmoneyMarketBoard[];
  constituents: Record<string, EastmoneyMarketConstituent[]>;
  constituentStatus: Record<string, 'idle' | 'loading' | 'error'>;
  industryMeta: MarketDataMeta;
  view: MarketBoardView;
  selectedThemeCode: string;
  status: 'idle' | 'loading' | 'error';
  error: string;
  onSelectTheme: (code: string) => void;
  onAddTheme: (code: string) => void;
  onRenameTheme: (code: string, name: string) => void;
  onRemoveTheme: (code: string) => void;
  onRefresh: () => void;
  onLoadConstituents: (code: string, force?: boolean) => void;
  onAskAi?: (prompt: string) => void;
}) {
  const tf = useTFallback();
  const [newThemeCode, setNewThemeCode] = useState('');
  const [editingThemeCode, setEditingThemeCode] = useState('');
  const [editingThemeName, setEditingThemeName] = useState('');
  const [expandedBoardCode, setExpandedBoardCode] = useState('');
  const [hotIndustry, setHotIndustry] = useState('all');
  const availableConceptBoards = conceptBoards.filter(
    (board) => !trackedThemes.some((theme) => theme.code === board.code)
  );
  const boardUniverse = [...industryBoards]
    .filter((board) => board.code)
    .sort(
      (a, b) =>
        (b.changePercent ?? Number.NEGATIVE_INFINITY) -
        (a.changePercent ?? Number.NEGATIVE_INFINITY)
    );
  const activeHotFilter = HOT_INDUSTRY_FILTERS.find((item) => item.id === hotIndustry);
  const activeKeywords = activeHotFilter?.keywords;
  const filteredBoards =
    view === 'industry' && activeKeywords
      ? boardUniverse.filter((board) =>
          activeKeywords.some((keyword) => board.name.includes(keyword))
        )
      : boardUniverse;
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(0);
  const lastPage = Math.max(0, Math.ceil(filteredBoards.length / 8) - 1);
  const currentPage = Math.min(page, lastPage);
  const ranked = ascending ? [...filteredBoards].reverse() : filteredBoards;
  const visibleBoards = ranked.slice(currentPage * 8, currentPage * 8 + 8);
  const up = filteredBoards.filter((b) => (b.changePercent ?? 0) > 0).length;
  const down = filteredBoards.filter((b) => (b.changePercent ?? 0) < 0).length;
  const breadth = getMarketBreadth(boardUniverse);
  const activeMeta = industryMeta;

  return (
    <section
      className={`panel investments-market-boards-panel ${status === 'loading' ? 'is-loading' : ''}`}
      aria-label={tf('investments.boards.aria', 'A股行业涨跌监控')}
    >
      <div className="investments-market-news-head">
        <div>
          <h3>{tf('investments.boards.title', 'A 股行业涨跌')}</h3>
        </div>
        <div className="investments-panel-head-actions">
          <button
            type="button"
            className="investments-ai-inline-btn"
            onClick={() =>
              onAskAi?.(
                buildInvestmentMarketAskPrompt({
                  themes: boardUniverse.slice(0, 3).map((board) => board.name)
                })
              )
            }
            aria-label={tf('investments.boards.aiAria', '让 AI 分析板块强弱')}
          >
            <ChatSparklesIcon className="chat-svg-icon" />
            {tf('investments.boards.aiAction', 'AI 看板块')}
          </button>
          <button type="button" onClick={onRefresh} disabled={status === 'loading'}>
            {status === 'loading'
              ? tf('investments.refreshing', '刷新中')
              : tf('investments.refresh', '刷新')}
          </button>
        </div>
      </div>

      {view === 'industry' ? (
        <div
          className="investments-market-sector-summary"
          aria-label={tf('investments.boards.globalAria', '全球行业交叉参照')}
        >
          <div className="investments-market-sector-summary-head">
            <div>
              <strong>{tf('investments.boards.globalTitle', '海外行业参考')}</strong>
              <span>{tf('investments.boards.globalSource', 'Yahoo Finance 行业 ETF 涨跌')}</span>
            </div>
            <small>
              {globalSectorBoards.length
                ? `${tf('investments.boards.sectorCount', '{count} 个').replace(
                    '{count}',
                    String(globalSectorBoards.length)
                  )} · ${
                    globalSectorMeta.freshness === 'stale'
                      ? tf('investments.boards.cached', '缓存')
                      : tf('investments.boards.updated', '更新')
                  }`
                : tf('investments.empty.generic', '暂无数据')}
            </small>
          </div>
          <div className="investments-market-sector-strip">
            {globalSectorBoards.length ? (
              globalSectorBoards.map((sector) => (
                <span key={sector.code} className="investments-market-sector-item">
                  <b>{sector.name}</b>
                  <em className={getMarketTone(sector.changePercent)}>
                    {formatMarketPercent(sector.changePercent)}
                  </em>
                </span>
              ))
            ) : (
              <span className="investments-market-sector-empty">
                {tf('investments.boards.globalUnavailable', '海外行业行情暂时不可用。')}
              </span>
            )}
          </div>
        </div>
      ) : null}

      {error && status === 'error' ? (
        <p className="investments-market-news-error" role="alert">
          {error}
        </p>
      ) : null}

      {view === 'theme' ? (
        <>
          <label className="investments-market-theme-select">
            <span>{tf('investments.boards.trackedLabel', '跟踪题材')}</span>
            <select
              aria-label={tf('investments.boards.trackedAria', '选择热门题材')}
              value={selectedThemeCode}
              onChange={(event) => onSelectTheme(event.target.value)}
            >
              {trackedThemes.length === 0 ? (
                <option value="">{tf('investments.boards.noTracked', '暂未跟踪题材')}</option>
              ) : null}
              {trackedThemes.map((theme) => (
                <option key={theme.code} value={theme.code}>
                  {theme.name}
                </option>
              ))}
            </select>
          </label>

          <div className="investments-market-theme-actions">
            <select
              aria-label={tf('investments.boards.addAria', '添加可跟踪题材')}
              value={newThemeCode}
              onChange={(event) => setNewThemeCode(event.target.value)}
            >
              <option value="">
                {tf('investments.boards.addPlaceholder', '从东方财富概念板块中选择')}
              </option>
              {availableConceptBoards.map((theme) => (
                <option key={theme.code} value={theme.code}>
                  {theme.name} · {theme.code}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!newThemeCode}
              onClick={() => {
                onAddTheme(newThemeCode);
                setNewThemeCode('');
              }}
            >
              {tf('investments.boards.add', '添加')}
            </button>
          </div>

          <details className="investments-market-theme-manager">
            <summary>{tf('investments.boards.manage', '管理已跟踪题材')}</summary>
            <div>
              {trackedThemes.map((theme) => (
                <div className="investments-market-theme-manager-row" key={theme.code}>
                  {editingThemeCode === theme.code ? (
                    <input
                      aria-label={tf(
                        'investments.boards.renameAria',
                        '修改 {name} 的显示名称'
                      ).replace('{name}', theme.name)}
                      value={editingThemeName}
                      onChange={(event) => setEditingThemeName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          onRenameTheme(theme.code, editingThemeName);
                          setEditingThemeCode('');
                        }
                        if (event.key === 'Escape') setEditingThemeCode('');
                      }}
                    />
                  ) : (
                    <span>
                      <strong>{theme.name}</strong>
                      <small>{theme.code}</small>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (editingThemeCode === theme.code) {
                        onRenameTheme(theme.code, editingThemeName);
                        setEditingThemeCode('');
                        return;
                      }
                      setEditingThemeCode(theme.code);
                      setEditingThemeName(theme.name);
                    }}
                  >
                    {editingThemeCode === theme.code
                      ? tf('investments.boards.save', '保存')
                      : tf('investments.boards.rename', '修改')}
                  </button>
                  <button type="button" onClick={() => onRemoveTheme(theme.code)}>
                    {tf('investments.boards.delete', '删除')}
                  </button>
                </div>
              ))}
            </div>
          </details>

          <div className="investments-market-board-overview">
            <MarketBreadthDonut
              breadth={breadth}
              label={tf('investments.boards.hotThemes', '热门题材')}
            />
            <div>
              <strong>
                {visibleBoards.length || '--'}
                {tf('investments.boards.boardCountSuffix', ' 个板块')}
              </strong>
              <span>
                {tf(
                  'investments.boards.breadthSummary',
                  '涨 {up} · 平 {flat} · 跌 {down}，按涨跌幅展示前 8 个'
                )
                  .replace('{up}', String(breadth.up))
                  .replace('{flat}', String(breadth.flat))
                  .replace('{down}', String(breadth.down))}
              </span>
            </div>
          </div>
          <div className="investments-market-board-grid">
            {visibleBoards.map((board, index) => {
              const boardConstituents = constituents[board.code] || [];
              const boardDetailId = `investments-board-constituents-${board.code || index}`;
              const health = getBoardHealth(board.changePercent, tf);
              return (
                <article
                  className={`investments-market-board-card ${
                    board.code === selectedThemeCode ? 'is-selected' : ''
                  }`}
                  key={board.code || `${board.name}-${index}`}
                >
                  <button
                    className="investments-market-board-card-head"
                    type="button"
                    aria-expanded={expandedBoardCode === board.code}
                    aria-controls={expandedBoardCode === board.code ? boardDetailId : undefined}
                    onClick={() => {
                      const nextExpanded = expandedBoardCode === board.code ? '' : board.code;
                      setExpandedBoardCode(nextExpanded);
                      if (nextExpanded) onLoadConstituents(nextExpanded);
                    }}
                  >
                    <div>
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      <strong title={board.name}>{board.name}</strong>
                    </div>
                    <b className={getMarketTone(board.changePercent)}>
                      {formatMarketPercent(board.changePercent)}
                    </b>
                    <span className="investments-board-expand-mark" aria-hidden="true">
                      {expandedBoardCode === board.code ? '−' : '+'}
                    </span>
                  </button>
                  <div className="investments-market-board-card-meta">
                    <span>{formatMarketIndexValue(board.value)}</span>
                    <em className={`investments-board-health ${health.className}`}>
                      {health.emoji} {health.label}
                    </em>
                  </div>
                  {expandedBoardCode === board.code ? (
                    <div
                      id={boardDetailId}
                      className="investments-market-board-card-stocks"
                      aria-live="polite"
                    >
                      <small>{tf('investments.boards.topMovers', '领涨公司')}</small>
                      {constituentStatus[board.code] === 'loading' ? (
                        <span className="investments-market-board-card-loading">
                          {tf('investments.boards.companiesLoading', '正在同步公司行情…')}
                        </span>
                      ) : constituentStatus[board.code] === 'error' ? (
                        <span className="investments-market-board-card-loading">
                          {tf(
                            'investments.boards.companiesUnavailable',
                            '公司行情暂时不可用，稍后重试。'
                          )}
                        </span>
                      ) : boardConstituents.length > 0 ? (
                        boardConstituents.slice(0, 3).map((stock) => (
                          <div key={stock.code || stock.name}>
                            <span title={stock.name}>{stock.name}</span>
                            <b className={getMarketTone(stock.changePercent)}>
                              {formatMarketPercent(stock.changePercent)}
                            </b>
                          </div>
                        ))
                      ) : (
                        <span className="investments-market-board-card-loading">
                          {tf('investments.boards.noConstituents', '该板块暂未返回成分股。')}
                        </span>
                      )}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
          <p className="investments-market-source-note">
            {tf('investments.boards.dataSourcePrefix', '数据源：')}
            {formatMarketDataSource(activeMeta.source, tf)} ·{' '}
            {activeMeta.freshness === 'stale'
              ? tf('investments.boards.snapshotStale', '最近有效快照')
              : tf('investments.boards.snapshotLive', '实时快照')}{' '}
            · {tf('investments.boards.updatedAtPrefix', '更新于')}{' '}
            {formatDateTimeLabel(activeMeta.updatedAt)}
          </p>
        </>
      ) : industryBoards.length === 0 ? (
        <div className="investments-market-news-empty">
          <strong>
            {status === 'loading'
              ? tf('investments.refreshing', '刷新中')
              : tf('investments.boards.emptyTitle', '暂无行业数据')}
          </strong>
        </div>
      ) : (
        <>
          <div
            className="investments-hot-industry-filters"
            role="toolbar"
            aria-label={tf('investments.boards.filterAria', '热门行业筛选')}
          >
            {HOT_INDUSTRY_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className={hotIndustry === filter.id ? 'is-active' : ''}
                aria-pressed={hotIndustry === filter.id}
                onClick={() => {
                  setExpandedBoardCode('');
                  setPage(0);
                  setHotIndustry(filter.id);
                }}
              >
                {filter.label}
              </button>
            ))}
          </div>
          <div className="sector-toolbar">
            {!filteredBoards.length && <span>{tf('investments.empty.generic', '暂无数据')}</span>}
            <strong>
              {filteredBoards.length}
              {tf('investments.boards.summary', ' 个行业 · 涨 {up} / 跌 {down}')
                .replace('{up}', String(up))
                .replace('{down}', String(down))}
            </strong>
            <small>
              {formatMarketDataSource(activeMeta.source, tf)} ·{' '}
              {activeMeta.freshness === 'stale' ? tf('investments.boards.cached', '缓存') : null}{' '}
              {formatMarketTimestamp(activeMeta.updatedAt)}
            </small>
            <button
              type="button"
              onClick={() => {
                setAscending(!ascending);
                setPage(0);
              }}
            >
              {ascending
                ? tf('investments.boards.losers', '跌幅优先')
                : tf('investments.boards.gainers', '涨幅优先')}
            </button>
            {lastPage > 0 && (
              <>
                <button
                  type="button"
                  disabled={!currentPage}
                  onClick={() => setPage(currentPage - 1)}
                  aria-label={tf('investments.boards.previous', '上一页')}
                >
                  <ChevronLeft size={16} />
                </button>
                {currentPage + 1}/{lastPage + 1}
                <button
                  type="button"
                  disabled={currentPage === lastPage}
                  onClick={() => setPage(currentPage + 1)}
                  aria-label={tf('investments.boards.next', '下一页')}
                >
                  <ChevronRight size={16} />
                </button>
              </>
            )}
          </div>
          <div className="investments-market-board-grid">
            {visibleBoards.map((board, index) => {
              const boardConstituents = constituents[board.code] || [];
              const boardDetailId = `investments-board-constituents-${board.code || index}`;
              if (board.code.startsWith('sina:'))
                return (
                  <article key={board.code} className="sector-sina">
                    <strong>{board.name}</strong>
                    <b className={getMarketTone(board.changePercent)}>
                      {formatMarketPercent(board.changePercent)}
                    </b>
                  </article>
                );
              return (
                <article
                  className={`investments-market-board-card ${expandedBoardCode === board.code ? 'is-expanded' : ''}`}
                  key={board.code || `${board.name}-${index}`}
                >
                  <button
                    className="investments-market-board-card-head"
                    type="button"
                    aria-expanded={expandedBoardCode === board.code}
                    aria-controls={expandedBoardCode === board.code ? boardDetailId : undefined}
                    onClick={() => {
                      const nextExpanded = expandedBoardCode === board.code ? '' : board.code;
                      setExpandedBoardCode(nextExpanded);
                      if (nextExpanded) onLoadConstituents(nextExpanded);
                    }}
                  >
                    <div>
                      <span>{String(currentPage * 8 + index + 1).padStart(2, '0')}</span>
                      <strong title={board.name}>{board.name}</strong>
                    </div>
                    <b className={getMarketTone(board.changePercent)}>
                      {formatMarketPercent(board.changePercent)}
                    </b>
                    <span className="investments-board-expand-mark" aria-hidden="true">
                      {expandedBoardCode === board.code ? '−' : '+'}
                    </span>
                  </button>
                  <div className="investments-market-board-card-meta">
                    <span>
                      {tf('investments.boards.indexPrefix', '指数')}{' '}
                      {formatMarketIndexValue(board.value)}
                    </span>
                    <IndustrySparkline board={board} />
                  </div>
                  {expandedBoardCode === board.code ? (
                    <div
                      id={boardDetailId}
                      className="investments-market-board-card-stocks"
                      aria-live="polite"
                    >
                      <small>{tf('investments.boards.topMovers', '领涨公司')}</small>
                      {constituentStatus[board.code] === 'loading' ? (
                        <span className="investments-market-board-card-loading">
                          {tf('investments.boards.companiesLoading', '正在同步公司行情…')}
                        </span>
                      ) : constituentStatus[board.code] === 'error' ? (
                        <span className="investments-market-board-card-loading">
                          {tf(
                            'investments.boards.companiesUnavailable',
                            '公司行情暂时不可用，稍后重试。'
                          )}
                        </span>
                      ) : boardConstituents.length > 0 ? (
                        boardConstituents.slice(0, 3).map((stock) => (
                          <div key={stock.code || stock.name}>
                            <span title={stock.name}>{stock.name}</span>
                            <b className={getMarketTone(stock.changePercent)}>
                              {formatMarketPercent(stock.changePercent)}
                            </b>
                          </div>
                        ))
                      ) : (
                        <span className="investments-market-board-card-loading">
                          {tf('investments.boards.noConstituents', '该板块暂未返回成分股。')}
                        </span>
                      )}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function MarketNewsPanel({
  news,
  selectedCategoryId,
  status,
  error,
  onSelectCategory,
  onRefresh,
  onAskAi
}: {
  news: EastmoneyMarketNewsItem[];
  selectedCategoryId: string;
  status: 'idle' | 'loading' | 'error';
  error: string;
  onSelectCategory: (categoryId: string) => void;
  onRefresh: () => void;
  onAskAi?: (prompt: string, focus?: { type: 'news'; label: string }) => void;
}) {
  const tf = useTFallback();
  const { i18n: languageSource } = useTranslation();
  const language = languageSource.resolvedLanguage || languageSource.language;
  const digestLimit = INVESTMENT_NEWS_DIGEST_LIMIT;
  const digestItems = news.slice(0, digestLimit);
  const newsCategoryTabs = useRovingTabNavigation<string>({
    values: MARKET_NEWS_CATEGORY_IDS,
    activeValue: selectedCategoryId,
    onSelect: onSelectCategory
  });
  const selectedCategory = EASTMONEY_MARKET_NEWS_CATEGORIES.find(
    (item) => item.id === selectedCategoryId
  );
  const categoryLabel = selectedCategory
    ? tf(NEWS_CATEGORY_KEYS[selectedCategory.id] || '', selectedCategory.label)
    : undefined;
  return (
    <section
      className={`panel investments-market-news-panel ${status === 'loading' ? 'is-loading' : ''}`}
      data-investment-support-title={tf('investments.news.title', '快讯')}
    >
      <div className="investments-market-news-head">
        <div>
          <h3>
            {tf('investments.news.title', '快讯')}
            <span>7x24</span>
          </h3>
        </div>
        <div className="investments-panel-head-actions">
          {digestItems.length ? (
            <button
              type="button"
              className="investments-ai-inline-btn"
              onClick={() => {
                const prompt = buildInvestmentNewsDigestPrompt({
                  items: digestItems.map((item) => ({
                    title: item.title,
                    summary: item.summary,
                    stocks: item.stocks
                  })),
                  categoryLabel
                });
                if (!prompt) return;
                onAskAi?.(prompt, {
                  type: 'news',
                  label: tf('investments.news.focusDigest', '最近 {count} 条快讯').replace(
                    '{count}',
                    String(digestItems.length)
                  )
                });
              }}
              aria-label={tf('investments.news.aiDigestAria', '让 AI 解读最近几条快讯')}
            >
              <ChatSparklesIcon className="chat-svg-icon" />
              {tf('investments.news.aiDigestAction', '解读最近几条')}
            </button>
          ) : null}
          <button type="button" onClick={onRefresh} disabled={status === 'loading'}>
            {status === 'loading'
              ? tf('investments.refreshing', '刷新中')
              : tf('investments.refresh', '刷新')}
          </button>
        </div>
      </div>

      <div
        className="investments-market-news-tabs"
        role="tablist"
        aria-label={tf('investments.news.tabsAria', '快讯分类')}
      >
        {EASTMONEY_MARKET_NEWS_CATEGORIES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selectedCategoryId === item.id}
            tabIndex={newsCategoryTabs.tabIndexFor(item.id)}
            className={selectedCategoryId === item.id ? 'is-active' : ''}
            onKeyDown={(event) => newsCategoryTabs.onTabKeyDown(event, item.id)}
            onClick={() => onSelectCategory(item.id)}
          >
            {tf(NEWS_CATEGORY_KEYS[item.id] || '', item.label)}
          </button>
        ))}
      </div>

      {error && status === 'error' ? (
        <p className="investments-market-news-error" role="alert">
          {error}
        </p>
      ) : null}

      {news.length === 0 && status !== 'loading' ? (
        <div className="investments-market-news-empty">
          <strong>{tf('investments.news.emptyTitle', '暂无快讯')}</strong>
          <span>{tf('investments.news.emptyDesc', '稍后刷新，或切换其他分类看看。')}</span>
        </div>
      ) : (
        <div
          className="investments-market-news-list"
          aria-label={tf('investments.tab.news', '市场快讯')}
        >
          {news.slice(0, 8).map((item) => (
            /*
             * 每一行都有自己的「AI 解读」,绑定这一条的标题/摘要/关联标的。
             * 原来整行是一个 <a>、解读入口只有面板顶上那一个 —— 而那个按钮**永远**
             * 只把 news[0] 发出去,想看的是第 5 条也只能解读第一条。
             * 按钮不能放进 <a> 里(交互元素不能嵌套),所以这里拆成"行容器 + 链接 + 按钮"。
             */
            <article key={item.id} className="investments-market-news-item">
              <div className="investments-market-news-meta">
                <span className="investments-market-news-time">
                  {formatMarketNewsTime(item.time, tf, language)}
                </span>
                <button
                  type="button"
                  className="investments-market-news-ai"
                  onClick={() =>
                    onAskAi?.(
                      buildInvestmentNewsAskPrompt({
                        title: item.title,
                        summary: item.summary,
                        stocks: item.stocks
                      }),
                      { type: 'news', label: item.title }
                    )
                  }
                  aria-label={tf('investments.news.aiItemAria', 'AI 解读：{title}').replace(
                    '{title}',
                    item.title
                  )}
                >
                  <ChatSparklesIcon className="chat-svg-icon" />
                  {tf('investments.news.aiAction', 'AI 解读')}
                </button>
              </div>
              <a
                className="investments-market-news-link"
                href={item.link}
                target="_blank"
                rel="noreferrer"
              >
                <strong>{item.title}</strong>
                {item.summary ? <p>{item.summary}</p> : null}
                {item.stocks.length ? (
                  <div
                    className="investments-market-news-tags"
                    aria-label={tf('investments.news.tagsAria', '关联代码')}
                  >
                    {item.stocks.map((stock) => (
                      <em key={stock}>{stock}</em>
                    ))}
                  </div>
                ) : null}
              </a>
            </article>
          ))}
        </div>
      )}
      <p className="investments-market-source-note">
        {tf(
          'investments.news.sourceNote',
          '数据源：东方财富 7×24 快讯 · 服务端同源代理，避免部署环境浏览器跨域拦截'
        )}
      </p>
    </section>
  );
}

function getWatchItemCategoryId(item: InvestmentWatchItem): WatchCategoryFilterId {
  const searchText = [
    item.name,
    item.code,
    item.platform,
    item.lastVerdict,
    item.lastSummary,
    item.investmentAdvice,
    item.note,
    ...(item.tags || []),
    ...(item.fundAnalysis || []),
    ...(item.fundHoldings || []),
    ...(item.assetAllocation || []),
    ...(item.industryAllocation || [])
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/(指数|etf|lof|联接|index|宽基|沪深|中证|上证|深证|创业板|科创)/i.test(searchText)) {
    return 'index-fund';
  }

  if (/(债|固收|纯债|短债|可转债|利率|信用债|fixed)/i.test(searchText)) {
    return 'fixed-income';
  }

  if (/(货币|现金|添利|余额|money|cash)/i.test(searchText)) {
    return 'cash';
  }

  if (/(个股|股票|stock)/i.test(searchText)) {
    return 'stock';
  }

  if (/(主动|混合|股票型|灵活配置|成长|价值|精选|消费|医药|新能源|红利)/i.test(searchText)) {
    return 'active-fund';
  }

  return 'other';
}

function formatHoldingShares(value?: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return '';
  }

  const rounded = Number(value.toFixed(2));
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(2)} 份`;
}

export function InvestmentsPage() {
  const { i18n: languageSource } = useTranslation();
  const language = languageSource.resolvedLanguage || languageSource.language;
  const tf = useTFallback();
  const transactions = useFinanceStore((state) => state.transactions);
  const positions = useAppPreferences((state) => state.investmentPositions);
  const investmentWatchlist = useAppPreferences((state) => state.investmentWatchlist);
  const monthlyIncome = useAppPreferences((state) => state.monthlyIncome);
  const removeInvestmentWatchItem = useAppPreferences((state) => state.removeInvestmentWatchItem);
  const setInvestmentWatchlist = useAppPreferences((state) => state.setInvestmentWatchlist);
  const upsertInvestmentWatchItem = useAppPreferences((state) => state.upsertInvestmentWatchItem);
  const { baseUrl, apiKey, model } = useAiSettings();

  const [fundLookupCode, setFundLookupCode] = useState('');
  const [fundLookupStatus, setFundLookupStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [fundLookupError, setFundLookupError] = useState('');
  const [stockLookupQuery, setStockLookupQuery] = useState('');
  const [stockLookupResults, setStockLookupResults] = useState<EastmoneyStockSearchResult[]>([]);
  const [stockLookupStatus, setStockLookupStatus] = useState<
    'idle' | 'loading' | 'empty' | 'error'
  >('idle');
  const [stockLookupError, setStockLookupError] = useState('');
  const stockLookupRequestRef = useRef(0);
  const stockInputRef = useRef<HTMLInputElement>(null);
  const [addingStockCode, setAddingStockCode] = useState<string | null>(null);
  const [selectedWatchCategoryId, setSelectedWatchCategoryId] =
    useState<WatchCategoryFilterId>('all');
  const [watchGridColumns, setWatchGridColumns] = useState<WatchGridColumnCount>(3);
  const [watchDisplayMode, setWatchDisplayMode] = useState<WatchDisplayMode>('grid');
  const [refreshingWatchItemId, setRefreshingWatchItemId] = useState<string | null>(null);
  const [refreshingAllWatchItems, setRefreshingAllWatchItems] = useState(false);
  const [editingWatchHoldingId, setEditingWatchHoldingId] = useState<string | null>(null);
  const [editingWatchHoldingValue, setEditingWatchHoldingValue] = useState('');
  const [toast, setToast] = useState<{
    visible: boolean;
    message: string;
    variant: ToastVariant;
    /** 仅当操作让原输入框/按钮消失时（如保存份额、加入个股自选），才把焦点交给提示。 */
    focus: boolean;
  }>({
    visible: false,
    message: '',
    variant: 'success',
    focus: false
  });
  /** 待确认移除的自选卡片；确认后移入提示条，提示消失前可撤销恢复。 */
  const [pendingRemoveWatchItem, setPendingRemoveWatchItem] = useState<InvestmentWatchItem | null>(
    null
  );
  const [watchRemoveToast, setWatchRemoveToast] = useState<{
    visible: boolean;
    message: string;
    undo: InvestmentWatchItem | null;
  }>({ visible: false, message: '', undo: null });
  const [aiPromptRequest, setAiPromptRequest] = useState<{
    text: string;
    token: number;
  } | null>(null);
  const [aiFocus, setAiFocus] = useState<{
    type: 'position' | 'watch' | 'market' | 'news';
    label: string;
    detail?: string;
  } | null>(null);
  const aiPromptTokenRef = useRef(0);
  const [expandedWatchItemId, setExpandedWatchItemId] = useState<string | null>(null);
  const [selectedMarketSecId, setSelectedMarketSecId] = useState(EASTMONEY_MARKET_INDEXES[0].secId);
  const [marketOverview, setMarketOverview] = useState<EastmoneyMarketOverview | null>(null);
  const [marketStatus, setMarketStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [marketError, setMarketError] = useState('');
  const [globalMarketQuotes, setGlobalMarketQuotes] = useState<GlobalMarketQuote[]>([]);
  const [globalMarketStatus, setGlobalMarketStatus] = useState<'idle' | 'loading' | 'error'>(
    'idle'
  );
  const [globalMarketError, setGlobalMarketError] = useState('');
  const hasMarketOverviewRef = useRef(false);
  const hasGlobalMarketQuotesRef = useRef(false);
  const [selectedNewsCategoryId, setSelectedNewsCategoryId] = useState(
    EASTMONEY_MARKET_NEWS_CATEGORIES[0].id
  );
  const [investmentWorkspace, setInvestmentWorkspace] = useState<InvestmentWorkspace>('overview');
  const [marketNews, setMarketNews] = useState<EastmoneyMarketNewsItem[]>([]);
  const [marketNewsStatus, setMarketNewsStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [marketNewsError, setMarketNewsError] = useState('');
  const marketBoardView: MarketBoardView = 'industry';
  const [trackedMarketThemes, setTrackedMarketThemes] =
    useState<EastmoneyMarketTheme[]>(readTrackedMarketThemes);
  const [selectedMarketThemeCode, setSelectedMarketThemeCode] = useState(
    () => readTrackedMarketThemes()[0]?.code || ''
  );
  const [marketThemeBoards, setMarketThemeBoards] = useState<EastmoneyMarketBoard[]>([]);
  const [marketIndustryBoards, setMarketIndustryBoards] = useState<EastmoneyMarketBoard[]>([]);
  const [marketConceptBoards, setMarketConceptBoards] = useState<EastmoneyMarketBoard[]>([]);
  const [marketIndustryMeta, setMarketIndustryMeta] =
    useState<MarketDataMeta>(EMPTY_MARKET_DATA_META);
  const [globalSectorBoards, setGlobalSectorBoards] = useState<EastmoneyMarketBoard[]>([]);
  const [globalSectorMeta, setGlobalSectorMeta] = useState<MarketDataMeta>(EMPTY_MARKET_DATA_META);
  const [marketBoardConstituents, setMarketBoardConstituents] = useState<
    Record<string, EastmoneyMarketConstituent[]>
  >({});
  const [marketBoardConstituentStatus, setMarketBoardConstituentStatus] = useState<
    Record<string, 'idle' | 'loading' | 'error'>
  >({});
  const [marketBoardsStatus, setMarketBoardsStatus] = useState<'idle' | 'loading' | 'error'>(
    'idle'
  );
  const [marketBoardsError, setMarketBoardsError] = useState('');
  const [holdingStockQuotes, setHoldingStockQuotes] = useState<
    Map<string, EastmoneyHoldingStockQuote>
  >(() => new Map());
  const [marketInsight, setMarketInsight] = useState<InvestmentMarketInsight | null>(null);
  const [marketInsightStatus, setMarketInsightStatus] = useState<MarketInsightStatus>('disabled');
  const [marketInsightRetryVersion, setMarketInsightRetryVersion] = useState(0);
  const marketInsightRequestAtRef = useRef(0);
  const marketInsightRequestInFlightRef = useRef(false);
  const marketInsightForceRetryRef = useRef(false);
  const trackedMarketThemesKey = trackedMarketThemes
    .map((theme) => `${theme.code}:${theme.name}`)
    .join('|');

  const activePositions = useMemo(() => positions.filter((item) => item.isActive), [positions]);

  /*
   * 口径统一交给 calculateMonthlyCashflow:原先这里自己求和,没有排除退款,
   * 退款被当成又花一笔(演示账本 2026-11 多算一整笔 ¥390.55)。
   */
  const monthlyCashflow = useMemo(
    () => calculateMonthlyCashflow({ transactions, monthlyIncome }),
    [transactions, monthlyIncome]
  );

  const positionSummary = useMemo(() => {
    const totalInvested = activePositions.reduce((sum, item) => sum + item.investedAmount, 0);
    const totalCurrentValue = activePositions.reduce((sum, item) => sum + item.currentValue, 0);
    const totalMonthlyContribution = activePositions.reduce(
      (sum, item) => sum + (item.monthlyContribution || 0),
      0
    );
    const totalProfit = totalCurrentValue - totalInvested;
    const profitRate = totalInvested > 0 ? totalProfit / totalInvested : 0;

    const allocationRows = Object.keys(POSITION_CATEGORY_LABELS)
      .map((category) => {
        const value = activePositions
          .filter((item) => item.category === category)
          .reduce((sum, item) => sum + item.currentValue, 0);
        const share = totalCurrentValue > 0 ? value / totalCurrentValue : 0;
        return {
          category: category as InvestmentCategory,
          label: getPositionCategoryLabel(category as InvestmentCategory, tf),
          value,
          share
        };
      })
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);

    return {
      totalInvested,
      totalCurrentValue,
      totalMonthlyContribution,
      totalProfit,
      profitRate,
      allocationRows
    };
  }, [activePositions, tf]);

  const monthlyInvestableCash = monthlyCashflow.investableCash;

  const averageMarketChange = useMemo(
    () => getAverageMarketChange(marketOverview),
    [marketOverview]
  );

  const marketAlgorithmSignals = useMemo(
    () =>
      buildMarketAlgorithmSignals({
        tf,
        marketChange: averageMarketChange,
        themeBoards: marketThemeBoards,
        industryBoards: marketIndustryBoards,
        news: marketNews,
        positions: activePositions,
        watchlist: investmentWatchlist,
        totalCurrentValue: positionSummary.totalCurrentValue
      }),
    [
      activePositions,
      averageMarketChange,
      investmentWatchlist,
      marketIndustryBoards,
      marketNews,
      marketThemeBoards,
      positionSummary.totalCurrentValue,
      tf
    ]
  );

  const marketInsightFingerprint = useMemo(
    () =>
      JSON.stringify({
        marketChange: averageMarketChange,
        signals: marketAlgorithmSignals,
        marketQuotes: (marketOverview?.quotes || []).map((item) => [
          item.secId,
          item.value,
          item.changePercent
        ]),
        themes: marketThemeBoards.map((item) => [item.code, item.changePercent]),
        industries: marketIndustryBoards.map((item) => [item.code, item.changePercent]),
        news: marketNews.slice(0, 8).map((item) => [item.id, item.title, item.summary]),
        positions: activePositions.map((item) => [item.id, item.currentValue, item.investedAmount]),
        watchlist: investmentWatchlist.map((item) => [
          item.id,
          item.holdingShares,
          item.netValue,
          item.addedReturn
        ])
      }),
    [
      activePositions,
      averageMarketChange,
      investmentWatchlist,
      marketAlgorithmSignals,
      marketIndustryBoards,
      marketNews,
      marketOverview?.quotes,
      marketThemeBoards
    ]
  );
  const marketInsightProfileKey = useMemo(
    () =>
      JSON.stringify({
        positions: activePositions.map((item) => item.id),
        watchlist: investmentWatchlist.map((item) => item.id)
      }),
    [activePositions, investmentWatchlist]
  );

  const watchCategoryCounts = useMemo<Record<WatchCategoryFilterId, number>>(() => {
    const counts: Record<WatchCategoryFilterId, number> = {
      all: investmentWatchlist.length,
      stock: 0,
      'index-fund': 0,
      'active-fund': 0,
      'fixed-income': 0,
      cash: 0,
      other: 0
    };

    investmentWatchlist.forEach((item) => {
      counts[getWatchItemCategoryId(item)] += 1;
    });

    return counts;
  }, [investmentWatchlist]);

  const filteredInvestmentWatchlist = useMemo(
    () =>
      selectedWatchCategoryId === 'all'
        ? investmentWatchlist
        : investmentWatchlist.filter(
            (item) => getWatchItemCategoryId(item) === selectedWatchCategoryId
          ),
    [investmentWatchlist, selectedWatchCategoryId]
  );

  const holdingStockSecIds = useMemo(
    () =>
      Array.from(
        new Set(
          investmentWatchlist
            .flatMap((item) => item.fundHoldings || [])
            .map(getFundHoldingStockCode)
            .map(getFundHoldingStockSecId)
            .filter(Boolean)
        )
      ).slice(0, 32),
    [investmentWatchlist]
  );
  const holdingStockSecIdsKey = holdingStockSecIds.join(',');

  const marketContextSummary = useMemo(() => {
    const selectedTheme =
      marketThemeBoards.find((item) => item.code === selectedMarketThemeCode) ||
      marketThemeBoards[0] ||
      null;
    const toBoardContext = (board: EastmoneyMarketBoard) => ({
      name: board.name,
      code: board.code,
      value: board.value,
      changePercent: board.changePercent,
      amount: board.amount,
      upCount: board.upCount,
      flatCount: board.flatCount,
      downCount: board.downCount
    });
    const recentMarketNews = marketNews.slice(0, 5).map((item) => ({
      time: formatMarketNewsTime(item.time, tf, language),
      title: item.title,
      summary: item.summary,
      stocks: item.stocks.slice(0, 4)
    }));
    const policySignals = marketNews
      .filter((item) => isPolicySignal(`${item.title} ${item.summary}`))
      .slice(0, 5)
      .map((item) => ({
        time: formatMarketNewsTime(item.time, tf, language),
        title: item.title,
        summary: item.summary
      }));

    return JSON.stringify(
      {
        source: '东方财富实时行情',
        updatedAt: marketOverview?.updatedAt || '',
        marketIndexes: (marketOverview?.quotes || []).slice(0, 4).map((quote) => ({
          name: quote.name,
          code: quote.code,
          value: quote.value,
          changePercent: quote.changePercent,
          amount: quote.amount
        })),
        globalIndexes: globalMarketQuotes.map((quote) => ({
          market: quote.market,
          name: quote.name,
          symbol: quote.symbol,
          value: quote.value,
          changePercent: quote.changePercent,
          updatedAt: quote.updatedAt,
          source: quote.source
        })),
        selectedHotTheme: selectedTheme ? toBoardContext(selectedTheme) : null,
        hotThemes: marketThemeBoards.slice(0, 8).map(toBoardContext),
        industryLeaders: marketIndustryBoards.slice(0, 5).map(toBoardContext),
        socialNews: recentMarketNews,
        policySignals,
        newsCategory:
          EASTMONEY_MARKET_NEWS_CATEGORIES.find((item) => item.id === selectedNewsCategoryId)
            ?.label || ''
      },
      null,
      2
    );
  }, [
    marketIndustryBoards,
    globalMarketQuotes,
    marketNews,
    marketOverview,
    marketThemeBoards,
    selectedMarketThemeCode,
    selectedNewsCategoryId,
    language,
    tf
  ]);

  const retryMarketInsight = useCallback(() => {
    marketInsightForceRetryRef.current = true;
    setMarketInsightRetryVersion((version) => version + 1);
  }, []);

  // 把最新行情快照共享给独立打开的 AI 投资助手,让两个入口看到同一份数据。
  useEffect(() => {
    if (!marketContextSummary) return;
    writeCachedMarketContext(marketContextSummary);
  }, [marketContextSummary]);

  useEffect(() => {
    const minimumIntervalMs = 15 * 60 * 1000;
    const forceRetry = marketInsightForceRetryRef.current;
    marketInsightForceRetryRef.current = false;

    if (!apiKey.trim() || !baseUrl.trim()) {
      setMarketInsightStatus('disabled');
      return;
    }
    if (!model.trim()) {
      setMarketInsightStatus('model-missing');
      return;
    }
    const hasAnyMarketContext = Boolean(
      marketOverview || marketThemeBoards.length || marketIndustryBoards.length || marketNews.length
    );
    if (
      !hasAnyMarketContext &&
      (marketStatus === 'loading' ||
        marketBoardsStatus === 'loading' ||
        marketNewsStatus === 'loading')
    ) {
      setMarketInsightStatus('waiting');
      return;
    }

    const cacheKey = 'ledgerflow-investment-market-insight-v1';
    if (!forceRetry) {
      try {
        const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null') as {
          generatedAt?: string;
          profileKey?: string;
          marketInsightFingerprint?: string;
          insight?: InvestmentMarketInsight;
        } | null;
        const generatedAt = cached?.generatedAt ? Date.parse(cached.generatedAt) : 0;
        if (
          cached?.insight &&
          cached.profileKey === marketInsightProfileKey &&
          cached.marketInsightFingerprint === marketInsightFingerprint &&
          generatedAt > 0 &&
          Date.now() - generatedAt < minimumIntervalMs
        ) {
          setMarketInsight({
            ...cached.insight,
            source: 'ai',
            generatedAt: cached.generatedAt
          });
          setMarketInsightStatus('ready');
          marketInsightRequestAtRef.current = generatedAt;
          return;
        }
      } catch {
        // Ignore malformed session cache and continue with a fresh, rate-limited request.
      }
    }

    if (
      marketInsightRequestInFlightRef.current ||
      (!forceRetry && Date.now() - marketInsightRequestAtRef.current < minimumIntervalMs)
    ) {
      setMarketInsightStatus((current) => {
        if (marketInsight) return 'ready';
        return current === 'error' || current === 'loading' ? current : 'waiting';
      });
      return;
    }

    setMarketInsightStatus('waiting');
    const timer = window.setTimeout(() => {
      if (marketInsightRequestInFlightRef.current) return;
      marketInsightRequestInFlightRef.current = true;
      marketInsightRequestAtRef.current = Date.now();
      setMarketInsightStatus('loading');

      void (async () => {
        try {
          const timeContext = await buildTimeContext();
          let fullContent = '';
          const result = await sendAiChatStream(
            {
              baseUrl,
              apiKey,
              model,
              systemPrompt: buildInvestmentMarketInsightPrompt({
                marketContext: marketContextSummary,
                algorithmSignals: JSON.stringify(marketAlgorithmSignals, null, 2),
                positions: activePositions,
                watchlist: investmentWatchlist,
                monthlyInvestableCash,
                timeContext
              }),
              messages: [
                {
                  role: 'user',
                  text: '请生成今天的市场简报和今天怎么做，必须结合最新新闻、热点和板块数据。'
                }
              ]
            },
            {
              onDelta: (delta) => {
                fullContent += delta;
              }
            }
          );

          const insight = extractInvestmentMarketInsight(result.content || fullContent);
          if (!insight) {
            setMarketInsightStatus('error');
            return;
          }
          const generatedAt = new Date().toISOString();
          const nextInsight = { ...insight, source: 'ai' as const, generatedAt };
          setMarketInsight(nextInsight);
          setMarketInsightStatus('ready');
          try {
            sessionStorage.setItem(
              cacheKey,
              JSON.stringify({
                generatedAt,
                profileKey: marketInsightProfileKey,
                marketInsightFingerprint,
                insight: nextInsight
              })
            );
          } catch {
            // Ignore storage quota or privacy-mode errors; the current page still shows the result.
          }
        } catch {
          setMarketInsightStatus('error');
          // Keep the local algorithm visible when the configured model is unavailable.
        } finally {
          marketInsightRequestInFlightRef.current = false;
        }
      })();
    }, 700);

    return () => window.clearTimeout(timer);
  }, [
    activePositions,
    apiKey,
    baseUrl,
    marketAlgorithmSignals,
    marketBoardsStatus,
    marketContextSummary,
    marketIndustryBoards,
    marketNewsStatus,
    marketNews,
    marketStatus,
    marketInsight,
    marketInsightProfileKey,
    marketOverview,
    marketThemeBoards,
    model,
    monthlyInvestableCash,
    investmentWatchlist,
    marketInsightFingerprint,
    marketInsightRetryVersion
  ]);

  useEffect(() => {
    let cancelled = false;
    let requestInFlight = false;

    async function loadMarketData(showLoading = false) {
      if (requestInFlight) return;
      requestInFlight = true;
      if (showLoading) {
        setMarketStatus('loading');
        setGlobalMarketStatus('loading');
      }
      setMarketError('');
      setGlobalMarketError('');

      const [marketResult, globalResult] = await Promise.allSettled([
        fetchEastmoneyMarketOverview(selectedMarketSecId),
        fetchGlobalMarketOverview()
      ]);
      if (cancelled) return;

      if (marketResult.status === 'fulfilled') {
        setMarketOverview(marketResult.value);
        hasMarketOverviewRef.current = true;
        setMarketStatus('idle');
      } else if (!hasMarketOverviewRef.current) {
        setMarketError(
          marketResult.reason instanceof Error
            ? marketResult.reason.message
            : '大盘行情加载失败，请稍后重试。'
        );
        setMarketStatus('error');
      }

      if (globalResult.status === 'fulfilled' && globalResult.value.quotes.length > 0) {
        setGlobalMarketQuotes(globalResult.value.quotes);
        hasGlobalMarketQuotesRef.current = true;
        setGlobalMarketStatus('idle');
      } else if (!hasGlobalMarketQuotesRef.current) {
        setGlobalMarketError(
          globalResult.status === 'rejected' && globalResult.reason instanceof Error
            ? globalResult.reason.message
            : '美日韩大盘暂时无法更新。'
        );
        setGlobalMarketStatus('error');
      }
      requestInFlight = false;
    }

    void loadMarketData(true);
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'hidden' && isLiveMarketPollingTime(tf)) {
        void loadMarketData();
      }
    }, 10_000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [selectedMarketSecId, tf]);

  useEffect(() => {
    let cancelled = false;
    const category = EASTMONEY_MARKET_NEWS_CATEGORIES.find(
      (item) => item.id === selectedNewsCategoryId
    );

    async function loadMarketNews() {
      setMarketNewsStatus('loading');
      setMarketNewsError('');

      try {
        const nextNews = await fetchEastmoneyMarketNews(category?.column);
        if (cancelled) return;
        setMarketNews(nextNews);
        setMarketNewsStatus('idle');
      } catch (error) {
        if (cancelled) return;
        const message = describeMarketFailure(error, tf, {
          network: ['investments.market.news.network', '连不上资讯服务(请检查网络)，稍后重试。'],
          httpStatus: ['investments.market.news.httpStatus', '资讯服务暂时不可用，请稍后重试。']
        });
        setMarketNewsError(message);
        setMarketNewsStatus('error');
      }
    }

    loadMarketNews();

    return () => {
      cancelled = true;
    };
  }, [selectedNewsCategoryId, tf]);

  useEffect(() => {
    try {
      localStorage.setItem(MARKET_THEME_STORAGE_KEY, JSON.stringify(trackedMarketThemes));
    } catch {
      // The current session still keeps the customized list when storage is unavailable.
    }
    if (
      trackedMarketThemes.length > 0 &&
      !trackedMarketThemes.some((theme) => theme.code === selectedMarketThemeCode)
    ) {
      setSelectedMarketThemeCode(trackedMarketThemes[0].code);
    }
  }, [selectedMarketThemeCode, trackedMarketThemes, trackedMarketThemesKey]);

  useEffect(() => {
    let cancelled = false;

    async function loadMarketBoards() {
      setMarketBoardsStatus('loading');
      setMarketBoardsError('');

      try {
        const [themesResult, industriesResult, conceptsResult, globalSectorsResult] =
          await Promise.allSettled([
            fetchEastmoneyMarketThemeBoardsSnapshot(trackedMarketThemes),
            fetchEastmoneyMarketBoardsSnapshot('industry', 600),
            fetchEastmoneyMarketBoardsSnapshot('concept', 200),
            fetchGlobalMarketSectorBoards()
          ]);
        if (cancelled) return;
        if (themesResult.status === 'fulfilled') {
          setMarketThemeBoards(themesResult.value.boards);
        }
        if (industriesResult.status === 'fulfilled' && !industriesResult.value.meta.fallback) {
          setMarketIndustryBoards(industriesResult.value.boards);
          setMarketIndustryMeta(industriesResult.value.meta);
        } else {
          setMarketIndustryMeta((prev) => ({ ...prev, freshness: 'stale' }));
        }
        if (conceptsResult.status === 'fulfilled') {
          setMarketConceptBoards(conceptsResult.value.boards);
        }
        if (globalSectorsResult.status === 'fulfilled') {
          setGlobalSectorBoards(globalSectorsResult.value.boards);
          setGlobalSectorMeta(globalSectorsResult.value.meta);
        }

        if (
          themesResult.status === 'rejected' &&
          industriesResult.status === 'rejected' &&
          conceptsResult.status === 'rejected'
        ) {
          throw new Error('板块行情加载失败，请稍后重试。');
        }

        setMarketBoardsStatus('idle');
      } catch (error) {
        if (cancelled) return;
        const message = describeMarketFailure(error, tf, {
          network: ['investments.market.boards.network', '连不上板块行情(请检查网络)，稍后重试。'],
          httpStatus: [
            'investments.market.boards.httpStatus',
            '板块行情服务暂时不可用，请稍后重试。'
          ]
        });
        setMarketBoardsError(message);
        setMarketBoardsStatus('error');
      }
    }

    void loadMarketBoards();
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'hidden' && isLiveMarketPollingTime(tf)) {
        void loadMarketBoards();
      }
    }, 180_000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [trackedMarketThemes, trackedMarketThemesKey, tf]);

  useEffect(() => {
    if (holdingStockSecIds.length === 0) {
      setHoldingStockQuotes(new Map());
      return;
    }

    let cancelled = false;

    async function loadHoldingStockQuotes() {
      try {
        const quotes = await fetchEastmoneyHoldingStockQuotes(holdingStockSecIds);
        if (cancelled) return;
        setHoldingStockQuotes(new Map(quotes.map((quote) => [quote.code, quote])));
      } catch {
        // Preserve the last successful quote while the upstream market feed recovers.
      }
    }

    void loadHoldingStockQuotes();
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'hidden' && isLiveMarketPollingTime(tf)) {
        void loadHoldingStockQuotes();
      }
    }, 10_000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [holdingStockSecIds, holdingStockSecIdsKey, tf]);

  function setToastState(message: string, variant: ToastVariant = 'success', focus = false) {
    setToast({ visible: true, message, variant, focus });
  }

  function confirmWatchItemRemoval() {
    const target = pendingRemoveWatchItem;
    setPendingRemoveWatchItem(null);
    if (!target) return;
    removeInvestmentWatchItem(target.id);
    if (expandedWatchItemId === target.id) setExpandedWatchItemId(null);
    if (editingWatchHoldingId === target.id) {
      setEditingWatchHoldingId(null);
      setEditingWatchHoldingValue('');
    }
    setWatchRemoveToast({
      visible: true,
      message: tf('investments.watch.removedToast', '已移除自选“{name}”。').replace(
        '{name}',
        target.name
      ),
      undo: target
    });
  }

  function handleUndoWatchRemoval() {
    const undo = watchRemoveToast.undo;
    if (!undo) return;
    setInvestmentWatchlist([undo, ...investmentWatchlist.filter((item) => item.id !== undo.id)]);
    setWatchRemoveToast({
      visible: true,
      message: tf('investments.watch.restoredToast', '已恢复自选“{name}”。').replace(
        '{name}',
        undo.name
      ),
      undo: null
    });
  }

  function askInvestmentAi(
    prompt: string,
    focus?: {
      type: 'position' | 'watch' | 'market' | 'news';
      label: string;
      detail?: string;
    }
  ) {
    aiPromptTokenRef.current += 1;
    setAiFocus(focus || null);
    setAiPromptRequest({ text: prompt, token: aiPromptTokenRef.current });
  }

  async function refreshMarketNews() {
    if (marketNewsStatus === 'loading') return;

    const category = EASTMONEY_MARKET_NEWS_CATEGORIES.find(
      (item) => item.id === selectedNewsCategoryId
    );
    setMarketNewsStatus('loading');
    setMarketNewsError('');

    try {
      const nextNews = await fetchEastmoneyMarketNews(category?.column);
      setMarketNews(nextNews);
      setMarketNewsStatus('idle');
    } catch (error) {
      const message = describeMarketFailure(error, tf, {
        network: ['investments.market.news.network', '连不上资讯服务(请检查网络)，稍后重试。'],
        httpStatus: ['investments.market.news.httpStatus', '资讯服务暂时不可用，请稍后重试。']
      });
      setMarketNewsError(message);
      setMarketNewsStatus('error');
      setToastState(message, 'warning');
    }
  }

  async function refreshMarketBoards() {
    if (marketBoardsStatus === 'loading') return;

    setMarketBoardsStatus('loading');
    setMarketBoardsError('');

    try {
      const [themesResult, industriesResult, conceptsResult, globalSectorsResult] =
        await Promise.allSettled([
          fetchEastmoneyMarketThemeBoardsSnapshot(trackedMarketThemes),
          fetchEastmoneyMarketBoardsSnapshot('industry', 600),
          fetchEastmoneyMarketBoardsSnapshot('concept', 200),
          fetchGlobalMarketSectorBoards()
        ]);
      if (themesResult.status === 'fulfilled') {
        setMarketThemeBoards(themesResult.value.boards);
      }
      if (industriesResult.status === 'fulfilled' && !industriesResult.value.meta.fallback) {
        setMarketIndustryBoards(industriesResult.value.boards);
        setMarketIndustryMeta(industriesResult.value.meta);
      } else {
        setMarketIndustryMeta((prev) => ({ ...prev, freshness: 'stale' }));
      }
      if (conceptsResult.status === 'fulfilled') {
        setMarketConceptBoards(conceptsResult.value.boards);
      }
      if (globalSectorsResult.status === 'fulfilled') {
        setGlobalSectorBoards(globalSectorsResult.value.boards);
        setGlobalSectorMeta(globalSectorsResult.value.meta);
      }
      if (
        themesResult.status === 'rejected' &&
        industriesResult.status === 'rejected' &&
        conceptsResult.status === 'rejected'
      ) {
        throw new Error('板块行情加载失败，请稍后重试。');
      }
      setMarketBoardsStatus('idle');
    } catch (error) {
      const message = describeMarketFailure(error, tf, {
        network: ['investments.market.boards.network', '连不上板块行情(请检查网络)，稍后重试。'],
        httpStatus: ['investments.market.boards.httpStatus', '板块行情服务暂时不可用，请稍后重试。']
      });
      setMarketBoardsError(message);
      setMarketBoardsStatus('error');
      setToastState(message, 'warning');
    }
  }

  function handleAddMarketTheme(code: string) {
    const theme = marketConceptBoards.find((item) => item.code === code);
    if (!theme || trackedMarketThemes.some((item) => item.code === code)) return;
    setTrackedMarketThemes((current) => [...current, { code: theme.code, name: theme.name }]);
    setSelectedMarketThemeCode(theme.code);
    setToastState(`已添加题材“${theme.name}”。`);
  }

  function handleRenameMarketTheme(code: string, name: string) {
    const normalizedName = name.trim().slice(0, 24);
    if (!normalizedName) return;
    setTrackedMarketThemes((current) =>
      current.map((item) => (item.code === code ? { ...item, name: normalizedName } : item))
    );
  }

  function handleRemoveMarketTheme(code: string) {
    const target = trackedMarketThemes.find((item) => item.code === code);
    const nextThemes = trackedMarketThemes.filter((item) => item.code !== code);
    setTrackedMarketThemes(nextThemes);
    if (selectedMarketThemeCode === code) {
      setSelectedMarketThemeCode(nextThemes[0]?.code || '');
    }
    if (target) setToastState(`已移除题材“${target.name}”。`);
  }

  function toggleWatchItemDetails(itemId: string) {
    setExpandedWatchItemId((current) => (current === itemId ? null : itemId));
  }

  function handleWatchCardKeyDown(event: ReactKeyboardEvent<HTMLElement>, itemId: string) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    toggleWatchItemDetails(itemId);
  }

  function handleStartEditingWatchHoldingShares(item: InvestmentWatchItem) {
    setEditingWatchHoldingId(item.id);
    setEditingWatchHoldingValue(
      typeof item.holdingShares === 'number' && Number.isFinite(item.holdingShares)
        ? String(item.holdingShares)
        : ''
    );
  }

  function handleCommitWatchHoldingShares(item: InvestmentWatchItem) {
    const cleaned = editingWatchHoldingValue.trim();
    const shares = cleaned ? Number(cleaned.replace(/[，,\s]/g, '')) : undefined;
    if (cleaned && (!Number.isFinite(shares as number) || (shares as number) < 0)) {
      setToastState('请输入有效的持有份额。', 'warning');
      return;
    }

    upsertInvestmentWatchItem({
      ...item,
      holdingShares: shares === undefined ? undefined : Number((shares as number).toFixed(2)),
      updatedAt: new Date().toISOString()
    });
    setEditingWatchHoldingId(null);
    setEditingWatchHoldingValue('');
    setToastState(
      shares === undefined
        ? `已清空“${item.name}”的持有份额。`
        : `已更新“${item.name}”持有 ${formatHoldingShares(shares)}。`,
      'success',
      true
    );
  }

  function handleCancelEditingWatchHoldingShares() {
    setEditingWatchHoldingId(null);
    setEditingWatchHoldingValue('');
  }

  function handleFollowWatchItem(item: InvestmentWatchItem) {
    const nextTags = Array.from(
      new Set([tf('investments.watch.following', '关注中'), ...(item.tags || [])])
    ).slice(0, 6);
    upsertInvestmentWatchItem({
      ...item,
      tags: nextTags,
      lastVerdict: item.lastVerdict || '已加入关注',
      investmentAdvice: item.investmentAdvice || '先加入关注列表，后续再决定是否加仓。',
      updatedAt: new Date().toISOString()
    });
    setToastState(`已把“${item.name}”加入关注。`);
  }

  /** 这条自选是不是个股(基金走净值,个股走最新价)。 */
  function isStockWatchItem(item: InvestmentWatchItem) {
    if (item.secId) return true;
    return (item.tags || []).some((tag) => /个股|股票|stock/i.test(tag));
  }

  /**
   * 取这条自选的证券标识。
   *
   * 老数据里 secId 只被**拼进 note**(形如「… · 105.AAPL」),新数据才存成字段 ——
   * 这里兜一下,已经加过的个股不用重新添加也能取到行情。
   */
  function resolveWatchItemSecId(item: InvestmentWatchItem): string | null {
    if (item.secId && /^\d+\.[A-Za-z0-9]+$/.test(item.secId)) return item.secId;
    const matched = String(item.note || '').match(/\b(\d{1,3}\.[A-Za-z0-9]{1,10})\b/);
    return matched ? matched[1] : null;
  }

  async function refreshWatchItemSnapshot(item: InvestmentWatchItem) {
    // 个股走行情接口,不能走基金快照 —— 原来不区分,所以个股刷新必然失败
    if (isStockWatchItem(item)) {
      const secId = resolveWatchItemSecId(item);
      if (!secId) {
        throw new Error('这条自选没有证券标识,重新添加一次即可取到行情。');
      }
      const [quote] = await fetchEastmoneyHoldingStockQuotes([secId]);
      if (!quote || quote.price == null) {
        throw new Error('暂时取不到这只股票的行情,稍后再试。');
      }
      upsertInvestmentWatchItem({
        ...item,
        secId,
        lastPrice: quote.price,
        name: quote.name || item.name,
        addedReturn:
          quote.changePercent == null
            ? item.addedReturn
            : `${quote.changePercent >= 0 ? '+' : ''}${quote.changePercent.toFixed(2)}%`,
        lastSummary: `最新价 ${quote.price} · 涨跌 ${(quote.changePercent ?? 0).toFixed(2)}%`,
        lastDataAt: new Date().toISOString()
      });
      return quote.name || item.name;
    }

    if (!item.code) throw new Error('这只基金没有代码，暂时无法刷新。');

    const snapshot = await fetchEastmoneyFundSnapshot(item.code);
    const estimatedChange = snapshot.estimatedChangePercent
      ? `${Number(snapshot.estimatedChangePercent) >= 0 ? '+' : ''}${snapshot.estimatedChangePercent}%`
      : '';

    upsertInvestmentWatchItem({
      ...item,
      name: snapshot.name || item.name,
      code: snapshot.code || item.code,
      platform: item.platform || '东方财富',
      lastSummary:
        [
          snapshot.netValue ? `单位净值 ${snapshot.netValue}` : '',
          estimatedChange ? `估算涨跌 ${estimatedChange}` : '',
          snapshot.buyFeeRate ? `申购费率 ${snapshot.buyFeeRate}` : ''
        ]
          .filter(Boolean)
          .join(' · ') || item.lastSummary,
      performanceHistory: snapshot.performanceHistory.length
        ? snapshot.performanceHistory
        : item.performanceHistory,
      fundAnalysis: snapshot.fundAnalysis.length ? snapshot.fundAnalysis : item.fundAnalysis,
      fundHoldings: snapshot.fundHoldings.length ? snapshot.fundHoldings : item.fundHoldings,
      assetAllocation: snapshot.assetAllocation.length
        ? snapshot.assetAllocation
        : item.assetAllocation,
      netValue: snapshot.netValue || item.netValue,
      addedReturn: estimatedChange || item.addedReturn,
      buyFeeRate: snapshot.buyFeeRate || item.buyFeeRate,
      lastAnalysisAt: new Date().toISOString(),
      lastDataAt: snapshot.estimatedAt || snapshot.netValueDate || item.lastDataAt
    });

    return snapshot.name || item.name;
  }

  async function handleRefreshWatchItem(item: InvestmentWatchItem) {
    if (refreshingAllWatchItems || refreshingWatchItemId === item.id) return;

    setRefreshingWatchItemId(item.id);

    try {
      const refreshedName = await refreshWatchItemSnapshot(item);
      setToastState(`已刷新“${refreshedName}”。`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '获取更新失败，请稍后再试。';
      setToastState(message, 'warning');
    } finally {
      setRefreshingWatchItemId((current) => (current === item.id ? null : current));
    }
  }

  async function handleRefreshAllWatchItems() {
    if (refreshingAllWatchItems || refreshingWatchItemId || investmentWatchlist.length === 0) {
      return;
    }

    setRefreshingAllWatchItems(true);

    try {
      const results = await Promise.allSettled(
        investmentWatchlist.map((item) => refreshWatchItemSnapshot(item))
      );
      const successCount = results.filter((result) => result.status === 'fulfilled').length;
      const failedCount = results.length - successCount;

      setToastState(
        failedCount > 0
          ? `已刷新 ${successCount} 只，${failedCount} 只未能更新。`
          : `已刷新全部 ${successCount} 只自选基金。`,
        failedCount > 0 ? 'warning' : 'success'
      );
    } finally {
      setRefreshingAllWatchItems(false);
    }
  }

  async function loadMarketBoardConstituents(code: string, force = false) {
    if (!code || marketBoardConstituentStatus[code] === 'loading') return;
    if (!force && marketBoardConstituents[code]) return;

    setMarketBoardConstituentStatus((current) => ({ ...current, [code]: 'loading' }));
    try {
      const stocks = await fetchEastmoneyMarketBoardConstituents(code, 8);
      setMarketBoardConstituents((current) => ({ ...current, [code]: stocks }));
      setMarketBoardConstituentStatus((current) => ({ ...current, [code]: 'idle' }));
    } catch {
      setMarketBoardConstituentStatus((current) => ({ ...current, [code]: 'error' }));
    }
  }

  function changeStockQuery(query: string) {
    stockLookupRequestRef.current += 1;
    setStockLookupQuery(query);
    setStockLookupResults([]);
    setStockLookupError('');
    setStockLookupStatus('idle');
  }

  const searchStock = useCallback(
    async (query: string) => {
      const requestId = stockLookupRequestRef.current + 1;
      stockLookupRequestRef.current = requestId;
      setStockLookupStatus('loading');
      setStockLookupError('');
      setStockLookupResults([]);

      try {
        const results = await fetchEastmoneyStockSearch(query);
        if (stockLookupRequestRef.current !== requestId) return;
        setStockLookupResults(results);
        setStockLookupStatus(results.length > 0 ? 'idle' : 'empty');
        if (results.length === 0) {
          setStockLookupError(
            tf('investments.watchlist.stockNoResults', '没有搜到匹配个股，换个名称或代码试试。')
          );
        }
      } catch (error) {
        if (stockLookupRequestRef.current !== requestId) return;
        const message = describeMarketFailure(error, tf, {
          network: ['investments.stockSearch.network', '连不上行情服务(请检查网络)，稍后重试。'],
          httpStatus: ['investments.stockSearch.httpStatus', '行情服务暂时不可用，请稍后重试。']
        });
        setStockLookupError(message);
        setStockLookupStatus('error');
      }
    },
    [tf]
  );
  const stockTimer = useRef<number>();
  useEffect(() => {
    if (investmentWorkspace !== 'watchlist' || !stockLookupQuery.trim()) return;
    stockTimer.current = window.setTimeout(() => void searchStock(stockLookupQuery.trim()), 350);
    return () => window.clearTimeout(stockTimer.current);
  }, [investmentWorkspace, stockLookupQuery, searchStock]);
  function handleStockLookupSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    window.clearTimeout(stockTimer.current);
    if (stockLookupQuery.trim() && stockLookupStatus !== 'loading')
      void searchStock(stockLookupQuery.trim());
  }
  const [fundMatches, setFundMatches] = useState<{ name: string; code: string }[]>([]);
  useEffect(() => {
    const query = fundLookupCode.trim();
    if (!query || investmentWorkspace !== 'watchlist' || /^[0-9]{6}$/.test(query)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/market/fund-search?query=' + encodeURIComponent(query), {
          signal: controller.signal
        });
        if (!response.ok) throw Error();
        const { results } = await response.json();
        if (controller.signal.aborted) return;
        setFundMatches(results);
        if (!results.length)
          setFundLookupError(tf('investments.watchlist.noFund', '没有匹配的基金'));
      } catch {
        if (!controller.signal.aborted)
          setFundLookupError(
            tf('investments.watchlist.fundOffline', '联想暂不可用，可输入六位基金代码')
          );
      }
    }, 350);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [fundLookupCode, investmentWorkspace, tf]);

  /** 取个股最新价;失败就返回 undefined(不阻塞添加)。 */
  async function fetchStockPriceForWatch(secId: string | undefined): Promise<number | undefined> {
    if (!secId || !/^\d+\.[A-Za-z0-9]+$/.test(secId)) return undefined;
    try {
      const [quote] = await fetchEastmoneyHoldingStockQuotes([secId]);
      return quote?.price ?? undefined;
    } catch {
      return undefined;
    }
  }

  async function handleAddStockWatchItem(result: EastmoneyStockSearchResult) {
    if (addingStockCode) return;
    const requestId = stockLookupRequestRef.current;
    setAddingStockCode(result.code);
    const secIdForStock = result.secId || undefined;
    const existing = investmentWatchlist.find(
      (item) =>
        item.code === result.code ||
        (item.tags.includes(tf('investments.watchlist.stockFallback', '个股')) &&
          item.name === result.name)
    );

    try {
      upsertInvestmentWatchItem({
        id: existing?.id,
        name: result.name,
        code: result.code,
        platform: existing?.platform || '东方财富',
        tags: existing?.tags?.length
          ? Array.from(
              new Set([tf('investments.watchlist.stockFallback', '个股'), ...existing.tags])
            ).slice(0, 8)
          : [tf('investments.watchlist.stockFallback', '个股'), '东方财富'],
        note:
          existing?.note ||
          [result.securityTypeName, result.market ? `市场 ${result.market}` : '', result.secId]
            .filter(Boolean)
            .join(' · '),
        lastVerdict: existing?.lastVerdict || '已加入个股自选',
        lastSummary: existing?.lastSummary || '手动添加的个股自选，可在卡片中记录持有份额。',
        investmentAdvice: existing?.investmentAdvice || '先观察行情与异动，再决定是否建仓。',
        adviceReasons: existing?.adviceReasons || [],
        riskNotes: existing?.riskNotes || [],
        nextActions: existing?.nextActions || [],
        holdingShares: existing?.holdingShares,
        // 存成字段:取个股行情要用它(以前只拼进 note,所以永远取不到价)
        secId: result.secId || existing?.secId,
        // 顺手取一次最新价 —— 否则要等用户手动点刷新才看得到数值
        lastPrice: (await fetchStockPriceForWatch(secIdForStock)) ?? existing?.lastPrice,
        lastAnalysisAt: existing?.lastAnalysisAt || new Date().toISOString()
      });

      setSelectedWatchCategoryId('stock');
      if (requestId === stockLookupRequestRef.current) changeStockQuery('');
      setToastState(
        tf('investments.watchlist.stockAdded', '已将「{{name}}」加入自选。').replace(
          '{{name}}',
          result.name
        ),
        'success',
        true
      );
    } finally {
      setAddingStockCode(null);
    }
  }

  async function handleFundLookupSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fundLookupStatus === 'loading') return;

    const code = fundLookupCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setFundLookupStatus('error');
      setFundLookupError('请输入 6 位基金代码。');
      return;
    }

    setFundLookupStatus('loading');
    setFundLookupError('');

    try {
      const snapshot = await fetchEastmoneyFundSnapshot(code);
      const existing = investmentWatchlist.find((item) => item.code === snapshot.code);
      const estimatedChange = snapshot.estimatedChangePercent
        ? `${Number(snapshot.estimatedChangePercent) >= 0 ? '+' : ''}${snapshot.estimatedChangePercent}%`
        : '';

      upsertInvestmentWatchItem({
        id: existing?.id,
        name: snapshot.name,
        code: snapshot.code,
        platform: existing?.platform || '东方财富',
        tags: existing?.tags?.length ? existing.tags : ['东方财富'],
        note: snapshot.estimatedAt ? `东方财富更新于 ${snapshot.estimatedAt}` : existing?.note,
        lastVerdict: existing?.lastVerdict || '已接入东方财富资料',
        lastSummary:
          [
            snapshot.netValue ? `单位净值 ${snapshot.netValue}` : '',
            estimatedChange ? `估算涨跌 ${estimatedChange}` : '',
            snapshot.buyFeeRate ? `申购费率 ${snapshot.buyFeeRate}` : ''
          ]
            .filter(Boolean)
            .join(' · ') || existing?.lastSummary,
        lastRiskLevel: existing?.lastRiskLevel || 'unknown',
        investmentAdvice: existing?.investmentAdvice || '',
        adviceReasons: existing?.adviceReasons || [],
        riskNotes: existing?.riskNotes || [],
        nextActions: existing?.nextActions || [],
        holdingShares: existing?.holdingShares,
        performanceHistory: snapshot.performanceHistory.length
          ? snapshot.performanceHistory
          : existing?.performanceHistory,
        fundAnalysis: snapshot.fundAnalysis.length ? snapshot.fundAnalysis : existing?.fundAnalysis,
        fundHoldings: snapshot.fundHoldings.length
          ? snapshot.fundHoldings
          : existing?.fundHoldings || [],
        assetAllocation: snapshot.assetAllocation.length
          ? snapshot.assetAllocation
          : existing?.assetAllocation || [],
        industryAllocation: existing?.industryAllocation || [],
        netValue: snapshot.netValue || existing?.netValue,
        addedReturn: estimatedChange || existing?.addedReturn,
        holdingReturn: existing?.holdingReturn,
        buyFeeRate: snapshot.buyFeeRate || existing?.buyFeeRate,
        fundCompany: existing?.fundCompany,
        lastAnalysisAt: new Date().toISOString(),
        lastDataAt: snapshot.estimatedAt || snapshot.netValueDate || existing?.lastDataAt,
        createdAt: existing?.createdAt,
        updatedAt: existing?.updatedAt
      });

      setFundLookupCode('');
      setFundLookupStatus('idle');
      setToastState(`已从东方财富添加“${snapshot.name}”。`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '基金资料获取失败，请稍后重试。';
      setFundLookupStatus('error');
      setFundLookupError(message);
      setToastState(message, 'warning');
    }
  }

  return (
    <div className="page-stack investments-page investments-management-page investments-console-page vi-page">
      <header className="investments-console-header">
        <h2>{tf('investments.title', '投资理财')}</h2>
        <dl
          className="investments-console-stat"
          aria-label={tf('investments.overviewAria', '当前投资概览')}
        >
          <div>
            <dt>{tf('investments.holdings.marketValue', '当前市值')}</dt>
            <dd>{formatCurrencyAuto(positionSummary.totalCurrentValue)}</dd>
          </div>
          <div>
            <dt>{tf('investments.tab.watchlist', '自选')}</dt>
            <dd>{investmentWatchlist.length}</dd>
          </div>
          <div>
            <dt>{tf('investments.indexMean', 'A 股指数平均涨跌')}</dt>
            <dd className={getMarketTone(averageMarketChange)}>
              {formatMarketPercent(averageMarketChange)}
            </dd>
          </div>
          <div>
            <dt>{tf('investments.dataUpdatedPrefix', '数据更新')}</dt>
            <dd>
              <time dateTime={marketOverview?.updatedAt}>
                {formatMarketTimestamp(marketOverview?.updatedAt, language) ||
                  tf('investments.refreshPending', '待刷新')}
              </time>
            </dd>
          </div>
        </dl>
      </header>

      <MarketClosureBanner />

      <nav
        className="investments-console-tabs"
        aria-label={tf('investments.tabsAria', '投资理财板块')}
      >
        {(
          [
            [
              'overview',
              tf('investments.tab.overview', '今日总览 & 大盘行情'),
              ChartNoAxesCombined
            ],
            ['boards', tf('investments.tab.boards', '板块监控'), Layers],
            ['watchlist', tf('investments.tab.watchlist', '基金自选'), Star],
            ['news', tf('investments.tab.news', '市场快讯'), Newspaper]
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            className={investmentWorkspace === key ? 'is-active' : undefined}
            aria-current={investmentWorkspace === key ? 'page' : undefined}
            onClick={() => setInvestmentWorkspace(key)}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>

      <section className="investments-console-workspace">
        {investmentWorkspace === 'overview' ? (
          <>
            <section
              className="investments-core-grid investments-workspace-overview"
              aria-label={tf('investments.panels.todayAria', '今日投资看板')}
            >
              <HoldingsTodayPanel
                positions={activePositions}
                watchlist={investmentWatchlist}
                totalCurrentValue={positionSummary.totalCurrentValue}
                totalProfit={positionSummary.totalProfit}
                profitRate={positionSummary.profitRate}
                marketChange={averageMarketChange}
                onAskAi={askInvestmentAi}
              />
              <PlainMarketBriefingPanel
                marketChange={averageMarketChange}
                themeBoards={marketThemeBoards}
                news={marketNews}
                insight={marketInsight}
                insightStatus={marketInsightStatus}
                onRetryInsight={retryMarketInsight}
                onAskAi={askInvestmentAi}
              />
            </section>
            <section
              className="investments-workspace-market"
              aria-label={tf('investments.panels.marketAria', '大盘和市场监控')}
            >
              <MarketOverviewPanel
                overview={marketOverview}
                globalQuotes={globalMarketQuotes}
                globalStatus={globalMarketStatus}
                globalError={globalMarketError}
                selectedSecId={selectedMarketSecId}
                status={marketStatus}
                error={marketError}
                onSelect={setSelectedMarketSecId}
              />
            </section>
          </>
        ) : null}

        {investmentWorkspace === 'boards' ? (
          <section
            className="investments-workspace-boards"
            aria-label={tf('investments.watchlist.boardsAria', 'A股行业监控')}
          >
            <MarketBoardsPanel
              industryBoards={marketIndustryBoards}
              globalSectorBoards={globalSectorBoards}
              globalSectorMeta={globalSectorMeta}
              trackedThemes={trackedMarketThemes}
              conceptBoards={marketConceptBoards}
              constituents={marketBoardConstituents}
              constituentStatus={marketBoardConstituentStatus}
              industryMeta={marketIndustryMeta}
              view={marketBoardView}
              selectedThemeCode={selectedMarketThemeCode}
              status={marketBoardsStatus}
              error={marketBoardsError}
              onSelectTheme={setSelectedMarketThemeCode}
              onAddTheme={handleAddMarketTheme}
              onRenameTheme={handleRenameMarketTheme}
              onRemoveTheme={handleRemoveMarketTheme}
              onRefresh={refreshMarketBoards}
              onLoadConstituents={loadMarketBoardConstituents}
              onAskAi={askInvestmentAi}
            />
          </section>
        ) : null}

        {investmentWorkspace === 'news' ? (
          <section
            className="investments-workspace-news"
            aria-label={tf('investments.tab.news', '市场快讯')}
          >
            <MarketNewsPanel
              news={marketNews}
              selectedCategoryId={selectedNewsCategoryId}
              status={marketNewsStatus}
              error={marketNewsError}
              onSelectCategory={setSelectedNewsCategoryId}
              onRefresh={refreshMarketNews}
              onAskAi={askInvestmentAi}
            />
          </section>
        ) : null}

        {investmentWorkspace === 'watchlist' ? (
          <section
            className="investments-workspace-watchlist"
            aria-label={tf('investments.tab.watchlist', '基金自选')}
          >
            <aside
              className="panel investments-watchlist-panel"
              data-investment-support-title={tf('investments.tab.watchlist', '基金自选')}
            >
              <div className="investments-section-head investments-watchlist-head">
                <div>
                  <h3>{tf('investments.tab.watchlist', '基金自选')}</h3>
                </div>
                <div className="investments-watchlist-actions">
                  <span className="badge">
                    {tf('investments.watchlist.count', '{count} 只').replace(
                      '{count}',
                      String(investmentWatchlist.length)
                    )}
                  </span>
                  <button
                    type="button"
                    className={`investments-watchlist-refresh-all-btn ${refreshingAllWatchItems ? 'is-loading' : ''}`}
                    onClick={() => void handleRefreshAllWatchItems()}
                    disabled={
                      refreshingAllWatchItems ||
                      refreshingWatchItemId !== null ||
                      investmentWatchlist.length === 0
                    }
                    aria-label={tf('investments.watchlist.refreshAll', '刷新全部自选基金资料')}
                    title={tf('investments.watchlist.refreshAll', '刷新全部自选基金资料')}
                  >
                    <img src={ROTATE_CCW_ICON_URL} alt="" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="investments-lookups">
                <form className="investments-fund-lookup" onSubmit={handleFundLookupSubmit}>
                  <label htmlFor="investment-fund-code">
                    {tf('investments.watchlist.addFundLabel', '添加基金自选')}
                  </label>
                  <div className="investments-fund-lookup-row">
                    <input
                      id="investment-fund-code"
                      autoComplete="off"
                      maxLength={32}
                      value={fundLookupCode}
                      placeholder={tf(
                        'investments.watchlist.addFundPlaceholder',
                        tf('investments.watchlist.addFundPlaceholder', '例如 161725')
                      )}
                      onChange={(event) => {
                        setFundMatches([]);
                        setFundLookupCode(event.target.value);
                        if (fundLookupError) setFundLookupError('');
                        if (fundLookupStatus === 'error') setFundLookupStatus('idle');
                      }}
                      disabled={fundLookupStatus === 'loading'}
                    />
                    <button
                      type="submit"
                      className="button-with-icon primary"
                      disabled={
                        fundLookupStatus === 'loading' || !/^[0-9]{6}$/.test(fundLookupCode.trim())
                      }
                    >
                      <img src={INFO_ICON_URL} alt="" aria-hidden="true" />
                      {fundLookupStatus === 'loading'
                        ? tf('investments.watchlist.fundLookupLoading', '获取中')
                        : tf('investments.watchlist.fundLookup', '获取资料')}
                    </button>
                  </div>
                  {fundMatches.length > 0 && (
                    <div className="investments-stock-lookup-results">
                      {fundMatches.map((item) => (
                        <button
                          key={item.code}
                          type="button"
                          className="investments-stock-lookup-result"
                          onClick={() => {
                            setFundLookupCode(item.code);
                            setFundMatches([]);
                            setFundLookupError('');
                          }}
                        >
                          <strong>{item.name}</strong>
                          <span>{item.code}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {fundLookupError ? (
                    <p className="investments-fund-lookup-error" role="alert">
                      {fundLookupError}
                    </p>
                  ) : null}
                </form>

                <form
                  className="investments-fund-lookup investments-stock-lookup"
                  onSubmit={handleStockLookupSubmit}
                >
                  <label htmlFor="investment-stock-query">
                    {tf('investments.watchlist.addStockLabel', '添加个股自选')}
                  </label>
                  <div className="investments-fund-lookup-row">
                    <input
                      id="investment-stock-query"
                      ref={stockInputRef}
                      type="search"
                      autoComplete="off"
                      value={stockLookupQuery}
                      placeholder={tf(
                        'investments.watchlist.addStockPlaceholder',
                        tf('investments.watchlist.addStockPlaceholder', '搜索股票名、代码或拼音')
                      )}
                      onChange={(event) => changeStockQuery(event.target.value)}
                    />
                    {stockLookupQuery ? (
                      <button
                        type="button"
                        className="investments-stock-lookup-clear"
                        aria-label={tf('investments.watchlist.clearStockQuery', '清除股票搜索')}
                        title={tf('investments.watchlist.clearStockQuery', '清除股票搜索')}
                        onClick={() => {
                          changeStockQuery('');
                          stockInputRef.current?.focus();
                        }}
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    ) : null}
                    <button
                      type="submit"
                      className="button-with-icon primary"
                      disabled={stockLookupStatus === 'loading' || !stockLookupQuery.trim()}
                    >
                      <Search size={15} aria-hidden="true" />
                      {stockLookupStatus === 'loading'
                        ? tf('investments.watchlist.stockSearching', '搜索中')
                        : tf('investments.watchlist.searchStock', '搜索个股')}
                    </button>
                  </div>
                  {stockLookupError ? (
                    <p
                      className={
                        stockLookupStatus === 'error'
                          ? 'investments-fund-lookup-message is-error'
                          : 'investments-fund-lookup-message'
                      }
                      role={stockLookupStatus === 'error' ? 'alert' : 'status'}
                    >
                      {stockLookupError}
                    </p>
                  ) : null}
                  {stockLookupResults.length > 0 ? (
                    <div
                      className="investments-stock-lookup-results"
                      aria-label={tf(
                        'investments.watchlist.stockResultsAria',
                        tf('investments.watchlist.stockResultsAria', '个股搜索结果')
                      )}
                    >
                      {stockLookupResults.map((result) => (
                        <button
                          key={result.secId}
                          type="button"
                          className="investments-stock-lookup-result"
                          disabled={addingStockCode !== null}
                          aria-busy={addingStockCode === result.code}
                          onClick={() => handleAddStockWatchItem(result)}
                        >
                          <span>
                            <strong>{result.name}</strong>
                            <small>{result.code}</small>
                          </span>
                          <em>
                            {result.securityTypeName ||
                              tf('investments.watchlist.stockFallback', '个股')}{' '}
                            · {result.secId}
                          </em>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </form>
              </div>
              {investmentWatchlist.length === 0 && stockLookupResults.length === 0 ? (
                <div className="investments-watchlist-empty">
                  <strong>{tf('investments.watchlist.emptyTitle', '还没有自选基金或个股')}</strong>
                  <p>
                    {tf(
                      'investments.watchlist.emptyDesc',
                      '搜索后觉得值得跟踪，就把基金或股票加入这里。'
                    )}
                  </p>
                </div>
              ) : (
                <>
                  <div className="investments-watchlist-tools">
                    <label className="investments-watch-category-select">
                      <span>{tf('investments.watchlist.categoryLabel', '分类')}</span>
                      <select
                        aria-label={tf(
                          'investments.watchlist.categoryAria',
                          tf('investments.watchlist.categoryAria', '自选基金分类')
                        )}
                        value={selectedWatchCategoryId}
                        onChange={(event) =>
                          setSelectedWatchCategoryId(event.target.value as WatchCategoryFilterId)
                        }
                      >
                        {WATCH_CATEGORY_FILTERS.map((category) => {
                          const count = watchCategoryCounts[category.id];

                          return (
                            <option
                              key={category.id}
                              disabled={count === 0 && category.id !== 'all'}
                              value={category.id}
                            >
                              {tf(category.labelKey, category.label)} {count}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                    <div
                      className="investments-watch-grid-controls"
                      aria-label={tf(
                        'investments.watchlist.gridColumnsAria',
                        tf('investments.watchlist.gridColumnsAria', '每行卡片数量')
                      )}
                    >
                      <button
                        type="button"
                        className={watchDisplayMode === 'grid' ? 'is-active' : ''}
                        onClick={() => setWatchDisplayMode('grid')}
                        aria-label={tf('investments.watchlist.gridView', '卡片监控视图')}
                        aria-pressed={watchDisplayMode === 'grid'}
                        title={tf('investments.watchlist.gridView', '卡片监控视图')}
                      >
                        <span aria-hidden="true">&#9638;</span>
                      </button>
                      <button
                        type="button"
                        className={watchDisplayMode === 'list' ? 'is-active' : ''}
                        onClick={() => setWatchDisplayMode('list')}
                        aria-label={tf('investments.watchlist.listView', '列表监控视图')}
                        aria-pressed={watchDisplayMode === 'list'}
                        title={tf('investments.watchlist.listView', '列表监控视图')}
                      >
                        <span aria-hidden="true">&#9779;</span>
                      </button>
                      {watchDisplayMode === 'grid'
                        ? WATCH_GRID_COLUMN_OPTIONS.map((count) => (
                            <button
                              key={count}
                              type="button"
                              className={watchGridColumns === count ? 'is-active' : ''}
                              onClick={() => setWatchGridColumns(count)}
                              aria-pressed={watchGridColumns === count}
                            >
                              {count}
                            </button>
                          ))
                        : null}
                    </div>
                  </div>

                  {filteredInvestmentWatchlist.length === 0 ? (
                    <div className="investments-watchlist-empty investments-watchlist-filter-empty">
                      <strong>
                        {tf('investments.watchlist.emptyCategoryTitle', '当前分类没有自选基金')}
                      </strong>
                      <p>
                        {tf(
                          'investments.watchlist.emptyCategoryDesc',
                          '切换到其他分类，或用基金代码添加一只新的。'
                        )}
                      </p>
                    </div>
                  ) : (
                    <div
                      className={`investments-watchlist-list is-${watchDisplayMode} is-columns-${watchGridColumns}`}
                    >
                      {filteredInvestmentWatchlist.map((item) => {
                        const isExpanded = expandedWatchItemId === item.id;
                        const watchDetailId = `investments-watch-details-${item.id}`;
                        const detailSections = compactWatchDetailSections(item, tf);
                        const performanceSection = detailSections.find(
                          (section) => section.id === 'performance'
                        );
                        const otherDetailSections = detailSections.filter(
                          (section) => section.id !== 'performance'
                        );
                        const investmentAdvice = item.investmentAdvice?.trim();
                        const showInvestmentAdvice = Boolean(
                          investmentAdvice &&
                          !/先加入自选观察|先加入关注列表/.test(investmentAdvice)
                        );
                        const holdingsPreview = item.fundHoldings?.slice(0, 3) || [];
                        const assetAllocationPreview = item.assetAllocation?.slice(0, 3) || [];
                        const performancePoints = parseWatchPerformancePoints(
                          performanceSection?.items || []
                        );
                        const watchCategory =
                          WATCH_CATEGORY_FILTERS.find(
                            (category) => category.id === getWatchItemCategoryId(item)
                          ) || WATCH_CATEGORY_FILTERS[WATCH_CATEGORY_FILTERS.length - 1];
                        const isRefreshing =
                          refreshingAllWatchItems || refreshingWatchItemId === item.id;
                        const isFollowing = item.tags.includes(
                          tf('investments.watch.following', '关注中')
                        );

                        return (
                          <article
                            key={item.id}
                            className={`investments-watch-card ${isExpanded ? 'is-expanded' : ''}`}
                            tabIndex={0}
                            aria-expanded={isExpanded}
                            aria-controls={isExpanded ? watchDetailId : undefined}
                            onClick={() => toggleWatchItemDetails(item.id)}
                            onKeyDown={(event) => handleWatchCardKeyDown(event, item.id)}
                          >
                            <div className="investments-watch-card-head">
                              <div>
                                <strong>{item.name}</strong>
                                <p>
                                  {item.code || tf('investments.watch.noCode', '未记录代码')}
                                  {item.platform ? ` · ${item.platform}` : ''}
                                </p>
                              </div>
                              <div className="investments-watch-card-actions">
                                <span className="investments-watch-card-category">
                                  {watchCategory.label}
                                </span>
                                {item.lastRiskLevel &&
                                getAnalysisRiskLabel(item.lastRiskLevel, tf) ? (
                                  <span
                                    className={`investments-analysis-risk ${getAnalysisRiskClass(
                                      item.lastRiskLevel
                                    )}`}
                                  >
                                    {getAnalysisRiskLabel(item.lastRiskLevel, tf)}
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  className="danger investments-watch-card-remove"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setPendingRemoveWatchItem(item);
                                  }}
                                  aria-label={`移除 ${item.name}`}
                                >
                                  {tf('investments.watch.remove', '移除')}
                                </button>
                              </div>
                            </div>
                            {showInvestmentAdvice ? (
                              <div className="investments-watch-card-brief">
                                <strong>{investmentAdvice}</strong>
                              </div>
                            ) : null}
                            <div
                              className="investments-watch-card-mini-stats"
                              aria-label={tf('investments.fundKeyData', '基金关键数据')}
                            >
                              <span>
                                {/*
                                  个股没有「净值」这个概念,但**有最新价** —— 就显示现价。
                                  原来这里一律写着「净值 / 待更新」,于是加了美股个股之后
                                  那一格永远是「待更新」,看起来像是没数据。
                                */}
                                <em>
                                  {item.lastPrice != null && item.netValue == null
                                    ? tf('investments.metric.lastPrice', '现价')
                                    : tf('investments.metric.netValue', '净值')}
                                </em>
                                <strong>
                                  {item.netValue ||
                                    (item.lastPrice != null ? String(item.lastPrice) : '') ||
                                    tf('investments.watch.pendingValue', '待更新')}
                                </strong>
                              </span>
                              <span>
                                <em>{tf('investments.metric.return', '收益')}</em>
                                <strong>
                                  {item.addedReturn ||
                                    tf('investments.watch.pendingValue', '待更新')}
                                </strong>
                              </span>
                              <span className="is-holding">
                                <em>{tf('investments.metric.holding', '持有')}</em>
                                {editingWatchHoldingId === item.id ? (
                                  <input
                                    autoFocus
                                    aria-label={`${item.name}持有份额`}
                                    className="investments-watch-holding-input"
                                    inputMode="decimal"
                                    onChange={(event) =>
                                      setEditingWatchHoldingValue(event.target.value)
                                    }
                                    onClick={(event) => event.stopPropagation()}
                                    onKeyDown={(event) => {
                                      event.stopPropagation();
                                      if (event.nativeEvent.isComposing) return;
                                      if (event.key === 'Enter') {
                                        event.preventDefault();
                                        handleCommitWatchHoldingShares(item);
                                      }
                                      if (event.key === 'Escape') {
                                        event.preventDefault();
                                        handleCancelEditingWatchHoldingShares();
                                      }
                                    }}
                                    placeholder={tf('investments.shares', '份额')}
                                    type="text"
                                    value={editingWatchHoldingValue}
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    className={`investments-watch-holding-btn ${
                                      item.holdingShares ? 'has-value' : 'is-empty'
                                    }`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      handleStartEditingWatchHoldingShares(item);
                                    }}
                                    title={tf(
                                      'investments.watch.sharesInputHint',
                                      '点击填写持有份额'
                                    )}
                                  >
                                    {formatHoldingShares(item.holdingShares) ||
                                      tf('investments.watch.pendingInput', '待填写')}
                                  </button>
                                )}
                              </span>
                            </div>
                            <div className="investments-watch-card-ai-actions">
                              <button
                                type="button"
                                className="investments-watch-analyze-btn"
                                aria-label={`让 AI 分析 ${item.name}`}
                                title={tf('investments.watch.analyzeAria', '让 AI 分析这只自选')}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  askInvestmentAi(
                                    buildInvestmentWatchAskPrompt({
                                      name: item.name,
                                      code: item.code,
                                      riskLevel:
                                        getAnalysisRiskLabel(item.lastRiskLevel, tf) || undefined,
                                      advice: item.investmentAdvice,
                                      netValue: item.netValue,
                                      addedReturn: item.addedReturn,
                                      holdingShares: item.holdingShares
                                    }),
                                    {
                                      type: 'watch',
                                      label: item.name,
                                      detail: item.code ? `基金代码 ${item.code}` : undefined
                                    }
                                  );
                                }}
                              >
                                <ChatSparklesIcon className="chat-svg-icon" />
                              </button>
                              {!isFollowing ? (
                                <button
                                  type="button"
                                  className="investments-watch-follow-btn"
                                  aria-label={tf('investments.watch.add', '添加关注')}
                                  title={tf('investments.watch.add', '添加关注')}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleFollowWatchItem(item);
                                  }}
                                >
                                  <span aria-hidden="true">+</span>
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className={`investments-watch-refresh-btn ${isRefreshing ? 'is-loading' : ''}`}
                                aria-label={`刷新 ${item.name} 基金资料`}
                                title={tf('investments.refreshFundProfile', '刷新基金资料')}
                                disabled={isRefreshing}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleRefreshWatchItem(item);
                                }}
                              >
                                <img src={ROTATE_CCW_ICON_URL} alt="" aria-hidden="true" />
                              </button>
                            </div>
                            <div className="investments-watch-card-meta">
                              <span>{formatFundDataFreshness(item.lastDataAt, tf)}</span>
                            </div>

                            {isExpanded ? (
                              <div id={watchDetailId} className="investments-watch-card-details">
                                {item.lastSummary ? (
                                  <section className="investments-watch-card-expanded-summary">
                                    <span>{tf('investments.watch.summaryTitle', '分析摘要')}</span>
                                    <p>{item.lastSummary}</p>
                                  </section>
                                ) : null}
                                {detailSections.length > 0 ? (
                                  <>
                                    {performanceSection && performancePoints.length > 0 ? (
                                      <section className="investments-watch-performance-panel">
                                        <div className="investments-watch-detail-head">
                                          <span>{performanceSection.title}</span>
                                          <small>
                                            {tf(
                                              'investments.watch.performanceHint',
                                              '按不同时间区间连接走势'
                                            )}
                                          </small>
                                        </div>
                                        <WatchPerformanceLineChart points={performancePoints} />
                                      </section>
                                    ) : null}

                                    <div className="investments-watch-card-split-grid">
                                      <section className="investments-watch-card-split is-holdings">
                                        <span>
                                          {tf('investments.watch.topHoldingsTitle', '重仓股票')}
                                        </span>
                                        {holdingsPreview.length > 0 ? (
                                          <WatchHoldingQuoteList
                                            holdings={holdingsPreview}
                                            quotesByCode={holdingStockQuotes}
                                          />
                                        ) : (
                                          <p>{tf('investments.watch.pendingValue', '待更新')}</p>
                                        )}
                                      </section>
                                      <section className="investments-watch-card-split is-assets">
                                        <span>
                                          {tf('investments.watch.assetAllocationTitle', '资产分布')}
                                        </span>
                                        {assetAllocationPreview.length > 0 ? (
                                          <div
                                            className="investments-watch-chip-list"
                                            aria-label={tf(
                                              'investments.watch.assetAllocationAria',
                                              '基金资产分布'
                                            )}
                                          >
                                            {assetAllocationPreview.map((value) => {
                                              const displayValue = formatWatchPreviewItem(value);
                                              return (
                                                <strong
                                                  key={`${item.id}-asset-${value}`}
                                                  title={displayValue}
                                                >
                                                  {displayValue}
                                                </strong>
                                              );
                                            })}
                                          </div>
                                        ) : (
                                          <p>{tf('investments.watch.pendingValue', '待更新')}</p>
                                        )}
                                      </section>
                                    </div>

                                    <div className="investments-watch-detail-grid">
                                      {otherDetailSections.map((section) => (
                                        <section
                                          key={`${item.id}-${section.title}`}
                                          className={`investments-watch-detail-card ${getWatchSectionClassName(
                                            section.kind
                                          )}`}
                                        >
                                          <div className="investments-watch-detail-head">
                                            <span>{section.title}</span>
                                            {section.kind === 'chips' ? (
                                              <small>
                                                {tf('investments.watch.pickedSummary', '精选摘要')}
                                              </small>
                                            ) : null}
                                          </div>
                                          {section.title === '基金持仓' ? (
                                            <WatchHoldingQuoteList
                                              holdings={section.items}
                                              quotesByCode={holdingStockQuotes}
                                            />
                                          ) : section.kind === 'chips' ? (
                                            <div className="investments-watch-chip-list">
                                              {section.items.map((value) => (
                                                <strong
                                                  key={`${item.id}-${section.title}-${value}`}
                                                  title={value}
                                                >
                                                  {value}
                                                </strong>
                                              ))}
                                            </div>
                                          ) : section.kind === 'stat' ? (
                                            <strong className="investments-watch-detail-stat">
                                              {section.items[0]}
                                            </strong>
                                          ) : (
                                            <div className="investments-watch-detail-copy">
                                              {section.items.map((value) => (
                                                <p key={`${item.id}-${section.title}-${value}`}>
                                                  {value}
                                                </p>
                                              ))}
                                            </div>
                                          )}
                                        </section>
                                      ))}
                                    </div>
                                  </>
                                ) : (
                                  <p className="investments-watch-card-empty-detail">
                                    {tf('investments.empty.moreProfile', '暂无更多资料。')}
                                  </p>
                                )}
                              </div>
                            ) : null}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </aside>
          </section>
        ) : null}
      </section>

      <InvestmentChatPanel
        showHero={false}
        floating
        defaultWebEnabled
        contextNote={marketContextSummary}
        focus={aiFocus}
        requestedPrompt={aiPromptRequest}
      />

      <ConfirmDialog
        open={pendingRemoveWatchItem !== null}
        title={tf('investments.watch.removeConfirmTitle', '移除自选')}
        description={
          pendingRemoveWatchItem
            ? tf(
                'investments.watch.removeConfirmDescription',
                '确定移除自选“{name}”吗？移除后仍可在提示消失前撤销恢复。'
              ).replace('{name}', pendingRemoveWatchItem.name)
            : null
        }
        confirmText={tf('investments.watch.removeConfirmAction', '确认移除')}
        cancelText={tf('investments.watch.removeConfirmCancel', '取消')}
        danger
        onConfirm={confirmWatchItemRemoval}
        onCancel={() => setPendingRemoveWatchItem(null)}
      />
      <Toast
        visible={toast.visible}
        message={toast.message}
        variant={toast.variant}
        focusOnShow={toast.focus}
        onClose={() => setToast((prev) => ({ ...prev, visible: false }))}
      />
      <Toast
        visible={watchRemoveToast.visible}
        message={watchRemoveToast.message}
        focusOnShow
        duration={watchRemoveToast.undo ? 6000 : 2600}
        actionLabel={watchRemoveToast.undo ? tf('investments.watch.undo', '撤销') : undefined}
        onAction={watchRemoveToast.undo ? handleUndoWatchRemoval : undefined}
        onClose={() => setWatchRemoveToast((prev) => ({ ...prev, visible: false, undo: null }))}
      />
    </div>
  );
}
