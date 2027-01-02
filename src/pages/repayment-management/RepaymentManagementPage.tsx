import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { todayLocalDateKey } from '../../shared/lib/localDate';
import { useTranslation } from 'react-i18next';
import { useMenuKeyboard } from '../../shared/lib/useMenuKeyboard';
import { useDialogFocus } from '../../shared/lib/useDialogFocus';
import { useRovingTabNavigation } from '../../shared/hooks/useRovingTabNavigation';
import { useStatusTimers } from '../../shared/lib/useStatusTimers';
import { useTFallback, type TfFallback } from '../../shared/lib/useTFallback';
import { useLocation } from 'react-router-dom';
import { formatMonthKey, getDateLocale } from '../../shared/lib/i18nDate';
import { sendAiChat } from '../../features/assistant/api/openaiCompatibleClient';
import { RepaymentAgentBar } from '../../features/debt/components/RepaymentAgentBar';
import {
  calculateDebtDerivedMetrics,
  calculateDebtHealthScore,
  calculateDebtMinimumPayment,
  calculateDebtSummary,
  DebtItem,
  DebtLifecycleStatus,
  DebtRateSource,
  DebtRepaymentMethod,
  DebtRepaymentRecordMode,
  DebtType,
  ManualRepaymentItem
} from '../../features/debt/model/debtMetrics';
import { useAiSettings } from '../../shared/store/useAiSettings';
import { useAppPreferences } from '../../shared/store/useAppPreferences';
import {
  ANYIHUA_ICON_URL,
  BAITIAO_ICON_URL,
  FANGXINJIE_ICON_URL,
  IMAGE_ICON_URL,
  JIEBEI_ICON_URL,
  QIFUJIETIAO_ICON_URL,
  WEBANK_ICON_URL
} from '../../shared/config/brandAssets';
import {
  formatCurrency,
  formatCurrencyFixed2,
  formatDate,
  formatNumberFixed2
} from '../../shared/lib/format';
import { AmountBreakdown } from '../../shared/ui/AmountBreakdown';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { Toast } from '../../shared/ui/Toast';
import { DatePicker } from '../../shared/ui/DatePicker';
import { RepaymentDashboard } from '../../features/debt/components/RepaymentDashboard';
import {
  buildDebtPressureSchedule,
  getManualScheduleStartPeriod
} from '../../features/debt/model/debtPressureSchedule';
import { resolveDebtRepaymentDueDisplay } from '../../features/debt/model/repaymentCycle';
import { roundMoney } from '../../shared/lib/money';

/** 数据模型在缺少日期时输出的中文占位;渲染层按语言判定是否隐藏。 */
const CHART_DATE_PLACEHOLDER = '日期待填';

const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
const REPAYMENT_CACHE_KEY = 'ledgerflow-repayment-advice-cache-v1';
const REPAYMENT_COLLAPSE_STATE_KEY = 'ledgerflow-repayment-collapse-state-v1';
const SIMPLE_DEBT_DRAFT_KEY = 'ledgerflow-simple-repayment-draft-v1';

function readSimpleDebtDraft(): { name: string; dueDate: string; amount: string } | null {
  try {
    const raw = window.localStorage.getItem(SIMPLE_DEBT_DRAFT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<{ name: string; dueDate: string; amount: string }>;
    return {
      name: typeof value.name === 'string' ? value.name : '',
      dueDate: typeof value.dueDate === 'string' ? value.dueDate : '',
      amount: typeof value.amount === 'string' ? value.amount : ''
    };
  } catch {
    return null;
  }
}

interface RepaymentAdviceCacheItem {
  key: string;
  advice: string;
  reasoning: string;
  createdAt: string;
}

type RepaymentAdviceCache = Record<string, RepaymentAdviceCacheItem>;

type RepaymentCollapseState = {
  aiDetailsOpen: boolean;
  debtMoreDetailsOpenById: Record<string, boolean>;
  debtFormMoreSettingsOpen: boolean;
  reasoningOpen: boolean;
};

const DEFAULT_REPAYMENT_COLLAPSE_STATE: RepaymentCollapseState = {
  aiDetailsOpen: false,
  debtMoreDetailsOpenById: {},
  debtFormMoreSettingsOpen: false,
  reasoningOpen: false
};

type ParsedDebtItem = {
  name: string;
  type: DebtType;
  balance: number;
  annualRate?: number;
  remainingMonths?: number;
  totalPeriods?: number;
  paidPeriods?: number;
  loanPrincipal?: number;
  totalRepayment?: number;
  repaymentDay?: number;
};

type RepaymentPrefillDebt = {
  name?: string;
  type?: DebtType;
  balance?: string;
  annualRate?: string;
  remainingMonths?: string;
  totalPeriods?: string;
  paidPeriods?: string;
  loanPrincipal?: string;
  totalRepayment?: string;
  repaymentDay?: string;
  source?: string;
};

type RepaymentStrategyType = 'avalanche' | 'snowball' | 'ladder';

type DebtPlanMode = 'structured' | 'manual';
type DebtEntryMode = 'standard' | 'simple';
const DEBT_ENTRY_MODE_TABS = ['simple', 'standard'] as const;
const DEBT_PLAN_MODE_TABS = ['structured', 'manual'] as const;

type DebtPreset = {
  id: string;
  name: string;
  /** 模板说明的 i18n key:常量在模块级,取不到 t(),渲染时再翻译。 */
  descriptionKey: string;
  type: DebtType;
  iconUrl?: string;
  mark: string;
  matchTerms: string[];
};

const DEBT_PRESETS: DebtPreset[] = [
  {
    id: 'weilidai',
    name: '微粒贷',
    descriptionKey: 'repayment.presets.loanTemplateNote',
    type: 'loan',
    iconUrl: WEBANK_ICON_URL,
    mark: '微',
    matchTerms: ['微粒贷', '微众银行', 'we2000']
  },
  {
    id: 'jiebei',
    name: '借呗',
    descriptionKey: 'repayment.presets.loanTemplateNote',
    type: 'loan',
    iconUrl: JIEBEI_ICON_URL,
    mark: '借',
    matchTerms: ['借呗', '蚂蚁借呗']
  },
  {
    id: 'huabei',
    name: '花呗',
    descriptionKey: 'repayment.presets.consumerCreditNote',
    type: 'consumer-loan',
    mark: '花',
    matchTerms: ['花呗', '蚂蚁花呗']
  },
  {
    id: 'jd-baitiao',
    name: '京东白条',
    descriptionKey: 'repayment.presets.consumerCreditNote',
    type: 'consumer-loan',
    iconUrl: BAITIAO_ICON_URL,
    mark: '白',
    matchTerms: ['京东白条', '白条']
  },
  {
    id: 'jd-jintiao',
    name: '京东金条',
    descriptionKey: 'repayment.presets.loanTemplateNote',
    type: 'loan',
    mark: '金',
    matchTerms: ['京东金条', '金条']
  },
  {
    id: 'anyihua',
    name: '安逸花',
    descriptionKey: 'repayment.presets.loanTemplateNote',
    type: 'loan',
    iconUrl: ANYIHUA_ICON_URL,
    mark: '安',
    matchTerms: ['安逸花', '马上消费金融', '马上金融', 'msxf']
  },
  {
    id: 'fangxinjie',
    name: '抖音放心借',
    descriptionKey: 'repayment.presets.loanTemplateNote',
    type: 'loan',
    iconUrl: FANGXINJIE_ICON_URL,
    mark: '抖',
    matchTerms: ['抖音放心借', '放心借']
  },
  {
    id: 'qifu-jietiao',
    name: '奇富借条',
    descriptionKey: 'repayment.presets.loanTemplateNote',
    type: 'loan',
    iconUrl: QIFUJIETIAO_ICON_URL,
    mark: '奇',
    matchTerms: ['奇富借条', '奇富', '360借条', '360借款']
  },
  {
    id: 'credit-card-installment',
    name: '信用卡分期',
    descriptionKey: 'repayment.presets.installmentNote',
    type: 'loan',
    mark: '分',
    matchTerms: ['信用卡分期', '账单分期', '消费分期']
  },
  {
    id: 'consumer-loan',
    name: '通用消费贷',
    descriptionKey: 'repayment.presets.manualLoanNote',
    type: 'loan',
    mark: '贷',
    matchTerms: ['消费贷', '贷款', '借款']
  }
];

function getNextRepaymentDate(repaymentDay?: number, referenceDate = new Date()): Date {
  const safeDay =
    typeof repaymentDay === 'number' &&
    Number.isInteger(repaymentDay) &&
    repaymentDay >= 1 &&
    repaymentDay <= 31
      ? repaymentDay
      : referenceDate.getDate();
  const thisMonthDate = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    clampDayInMonthValue(referenceDate.getFullYear(), referenceDate.getMonth(), safeDay)
  );
  return thisMonthDate >=
    new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())
    ? thisMonthDate
    : shiftMonthWithDay(thisMonthDate, 1, safeDay);
}

function createEmptyManualRepayment(
  previous?: ManualRepaymentItem,
  repaymentDay?: number
): ManualRepaymentItem {
  const today = new Date();
  const previousDueDate = previous?.dueDate ? new Date(`${previous.dueDate}T00:00:00`) : null;
  const hasValidPreviousDate = previousDueDate && !Number.isNaN(previousDueDate.getTime());
  const nextDueDate = hasValidPreviousDate
    ? shiftMonthWithDay(previousDueDate, 1, repaymentDay ?? previousDueDate.getDate())
    : getNextRepaymentDate(repaymentDay, today);

  return {
    id: `manual-repayment-temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    dueDate: toISODate(nextDueDate),
    // The due date can safely follow the previous period, but the amount is a
    // user decision. Keep a new row blank; “同额” remains the explicit opt-in.
    amount: 0,
    label: ''
  };
}

function toISODate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function clampDayInMonthValue(year: number, month: number, day: number): number {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return Math.min(Math.max(1, day), lastDay);
}

function shiftMonthWithDay(base: Date, offset: number, day?: number): Date {
  const targetYear = base.getFullYear();
  const targetMonth = base.getMonth() + offset;
  const targetDay = day ?? base.getDate();
  return new Date(
    targetYear,
    targetMonth,
    clampDayInMonthValue(targetYear, targetMonth, targetDay)
  );
}

/**
 * 图表 X 轴月份刻度跟随界面语言:中文 `11月`,英文 `Nov`。
 * 统一走 shared/lib/i18nDate 里基于 Intl.DateTimeFormat 的实现,不维护中英映射表。
 */
function formatMonthAxisTick(monthKey: string, language?: string) {
  return formatMonthKey(monthKey, language);
}

/** 数据模型里“没有日期”的占位文案也需要跟随语言,不能把中文 `日期待填` 漏到英文界面。 */
function isEmptyChartDate(dateValue: string) {
  return !dateValue || dateValue === CHART_DATE_PLACEHOLDER;
}

/** 期次标签(`第 3 期`)由数据模型生成,渲染时按语言改写。 */
function formatPeriodLabel(period: string, tf: TfFallback) {
  const matched = /^第\s*(\d+)\s*期$/.exec(period.trim());
  if (!matched) return period;
  return tf('repayment.chart.periodIndex', '第 {count} 期').replace('{count}', matched[1]);
}

/** 英文序号后缀:1st / 2nd / 3rd / 4th,11~13 一律 th。 */
function ordinalDaySuffix(day: number) {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][day % 10] ?? 'th';
}

/** 每月还款日:中文 `25 日`,英文 `25th`。 */
function formatRepaymentDay(day: number | undefined, language: string | undefined, tf: TfFallback) {
  if (!day) return `--${tf('repayment.chart.daySuffix', '日')}`;
  if (language?.startsWith('en')) return `${day}${ordinalDaySuffix(day)}`;
  return `${day}${tf('repayment.chart.daySuffix', '日')}`;
}

function formatShortDate(dateValue: string, language?: string): string {
  if (!dateValue || dateValue === CHART_DATE_PLACEHOLDER) return dateValue;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return dateValue;
  return new Intl.DateTimeFormat(getDateLocale(language), {
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function formatChartDate(dateValue: string, language: string): string {
  if (isEmptyChartDate(dateValue)) return dateValue;
  const date = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateValue;
  const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  const monthTick = formatMonthAxisTick(monthKey, language);
  // 跨年的期次必须带上年份,否则看不出落在哪一年。
  if (date.getFullYear() !== new Date().getFullYear()) {
    return `${date.getFullYear()}/${monthTick}`;
  }
  return monthTick;
}

function DebtPressureChart({
  points,
  ariaLabel,
  compact = false
}: {
  points: Array<{
    period: string;
    dueDate: string;
    amount: number;
    principal: number;
    interest: number;
    remaining: number;
  }>;
  ariaLabel?: string;
  compact?: boolean;
}) {
  const tf = useTFallback();
  const { i18n } = useTranslation();
  const [metric, setMetric] = useState<'amount' | 'remaining'>('amount');
  const [selected, setSelected] = useState(0);
  const [showTooltip, setShowTooltip] = useState(false);
  const activeIndex = Math.min(selected, Math.max(0, points.length - 1));
  const active = points[activeIndex];
  const width = 680;
  const height = compact ? 150 : 200;
  const paddingX = compact ? 24 : 44;
  const paddingY = compact ? 18 : 24;
  const maxAmount = Math.max(1, ...points.map((item) => item.amount));
  const maxRemaining = Math.max(1, ...points.map((item) => item.remaining));
  const totalPayment = points.reduce((sum, item) => sum + item.amount, 0);
  const totalInterest = points.reduce((sum, item) => sum + item.interest, 0);
  const interestRatio = totalPayment > 0 ? (totalInterest / totalPayment) * 100 : 0;

  if (points.length === 0) {
    return (
      <div className="debt-pressure-empty">
        {tf('repayment.chart.emptyHint', '暂无足够的计划数据，请填写还款日期和金额后再查看曲线。')}
      </div>
    );
  }

  const xFor = (index: number) =>
    points.length === 1
      ? width / 2
      : paddingX + ((width - paddingX * 2) * index) / (points.length - 1);
  const yForAmount = (value: number) =>
    height - paddingY - (value / maxAmount) * (height - paddingY * 2);
  const yForRemaining = (value: number) =>
    height - paddingY - (value / maxRemaining) * (height - paddingY * 2);
  const remainingPoints = points
    .map((item, index) => `${xFor(index)},${yForRemaining(item.remaining)}`)
    .join(' ');
  const remainingAreaPath = `${remainingPoints} L ${xFor(points.length - 1)},${height - paddingY} L ${xFor(0)},${height - paddingY} Z`;

  return (
    <div className="debt-pressure-chart debt-pressure-chart--readable">
      <div
        className="debt-pressure-controls"
        role="group"
        aria-label={tf('repayment.chart.metricsAria', '走势指标')}
      >
        <button
          type="button"
          aria-pressed={metric === 'amount'}
          onClick={() => setMetric('amount')}
        >
          {tf('repayment.chart.metricAmount', '每期还款')}
        </button>
        <button
          type="button"
          aria-pressed={metric === 'remaining'}
          onClick={() => setMetric('remaining')}
        >
          {tf('repayment.chart.metricRemaining', '还款后本金')}
        </button>
      </div>
      <div className="debt-pressure-readout" aria-live="polite">
        <div>
          <span>
            {formatPeriodLabel(active.period, tf)} · {active.dueDate}
          </span>
          <strong>{formatCurrency(active[metric])}</strong>
        </div>
        {metric === 'amount' ? (
          <div
            className="debt-pressure-interest-readout"
            aria-label={`${tf('repayment.chart.interestLabel', '其中利息')} ${formatCurrency(active.interest)}`}
          >
            <span>{tf('repayment.chart.interestLabel', '其中利息')}</span>
            <strong>{formatCurrency(active.interest)}</strong>
            <em>
              {active.amount > 0
                ? `${((active.interest / active.amount) * 100).toFixed(1)}%`
                : '0.0%'}
            </em>
          </div>
        ) : null}
      </div>
      <div className="debt-pressure-plot" onPointerLeave={() => setShowTooltip(false)}>
        {showTooltip ? (
          <div
            role="tooltip"
            className="debt-pressure-tooltip"
            style={{ [activeIndex < points.length / 2 ? 'right' : 'left']: 0 }}
          >
            <span>
              {formatPeriodLabel(active.period, tf)} · {active.dueDate}
            </span>
            <strong>
              {metric === 'amount'
                ? tf('repayment.chart.periodAmount', '本期还款')
                : tf('repayment.chart.principalAfter', '还款后本金')}{' '}
              {formatCurrency(active[metric])}
            </strong>
          </div>
        ) : null}
        <div className="debt-pressure-scale">
          <span>{formatCurrency(metric === 'amount' ? maxAmount : maxRemaining)}</span>
          <span>0</span>
        </div>
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="debt-pressure-remaining-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.26" />
              <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.01" />
            </linearGradient>
            <filter id="debt-pressure-soft-glow" x="-20%" y="-40%" width="140%" height="180%">
              <feGaussianBlur stdDeviation="4" />
            </filter>
          </defs>
          <line
            x1={paddingX}
            y1={paddingY}
            x2={width - paddingX}
            y2={paddingY}
            className="debt-pressure-axis"
          />
          <line
            x1={paddingX}
            y1={height / 2}
            x2={width - paddingX}
            y2={height / 2}
            className="debt-pressure-axis"
          />
          <line
            x1={paddingX}
            y1={height - paddingY}
            x2={width - paddingX}
            y2={height - paddingY}
            className="debt-pressure-axis"
          />
          {metric === 'remaining' ? (
            <>
              <path d={remainingAreaPath} className="debt-pressure-remaining-area" />
              <polyline
                points={remainingPoints}
                className="debt-pressure-remaining-glow"
                filter="url(#debt-pressure-soft-glow)"
              />
              <polyline points={remainingPoints} className="debt-pressure-remaining-line" />
            </>
          ) : null}
          {points.map((item, index) => (
            <g
              key={`${item.period}-${item.dueDate}-${index}`}
              opacity={index === activeIndex ? 1 : 0.55}
            >
              {metric === 'amount' ? (
                <>
                  <rect
                    x={xFor(index) - Math.min(18, 200 / points.length)}
                    y={yForAmount(item.amount)}
                    width={Math.min(36, 400 / points.length)}
                    height={height - paddingY - yForAmount(item.amount)}
                    rx="5"
                    className="debt-pressure-amount-base"
                  />
                  <rect
                    x={xFor(index) - Math.min(18, 200 / points.length)}
                    y={yForAmount(item.amount)}
                    width={Math.min(36, 400 / points.length)}
                    height={
                      (item.interest / Math.max(1, item.amount)) *
                      (height - paddingY - yForAmount(item.amount))
                    }
                    rx="5"
                    className="debt-pressure-interest-bar"
                  />
                </>
              ) : (
                <circle
                  cx={xFor(index)}
                  cy={yForRemaining(item.remaining)}
                  r={3}
                  className="debt-pressure-principal-dot"
                />
              )}
            </g>
          ))}
          {points.map((item, index) => {
            const left = index === 0 ? 0 : (xFor(index - 1) + xFor(index)) / 2;
            const right = index === points.length - 1 ? width : (xFor(index) + xFor(index + 1)) / 2;
            const reveal = () => {
              setSelected(index);
              setShowTooltip(true);
            };
            return (
              <rect
                key={`hit-${index}`}
                x={left}
                y={0}
                width={right - left}
                height={height}
                fill="transparent"
                className="debt-pressure-hit-area"
                onPointerEnter={reveal}
                onPointerMove={reveal}
                onPointerDown={reveal}
                aria-label={`${formatPeriodLabel(item.period, tf)}，${item.dueDate}，${formatCurrency(item[metric])}`}
              />
            );
          })}
        </svg>
      </div>
      <div className="debt-pressure-dates">
        <span>{formatChartDate(points[0].dueDate, i18n.language)}</span>
        <span>
          {points.length > 1
            ? formatChartDate(points[points.length - 1].dueDate, i18n.language)
            : ''}
        </span>
      </div>
      {metric === 'amount' ? (
        <div
          className="debt-pressure-interest-summary"
          aria-label={`${tf('repayment.chart.interestSummaryAria', '未来利息估算')} ${formatCurrency(totalInterest)},
            ${tf('repayment.chart.interestShareAria', '占计划还款')} ${interestRatio.toFixed(1)}%`}
        >
          <div>
            <span className="debt-pressure-interest-legend">
              <i />
              {tf('repayment.chart.principal', '本金')}
            </span>
            <span className="debt-pressure-interest-legend is-interest">
              <i />
              {tf('repayment.chart.interest', '利息')}
            </span>
          </div>
          <strong>
            {tf('repayment.chart.futureInterest', '未来利息约')} {formatCurrency(totalInterest)}{' '}
            <em>· {interestRatio.toFixed(1)}%</em>
          </strong>
        </div>
      ) : null}
      <label className="debt-pressure-period">
        <span>{tf('repayment.chart.viewPeriod', '查看期次')}</span>
        <input
          type="range"
          min="0"
          max={points.length - 1}
          value={activeIndex}
          disabled={points.length === 1}
          onChange={(event) => setSelected(Number(event.target.value))}
          aria-label={tf('repayment.chart.viewPeriodAria', '查看还款期次')}
          aria-valuetext={`${formatPeriodLabel(active.period, tf)},${active.dueDate},${formatCurrency(active[metric])}`}
        />
        <span>
          {activeIndex + 1}/{points.length}
        </span>
      </label>
      <div className="debt-pressure-footnote">
        {metric === 'remaining'
          ? tf('repayment.chart.principalCurveHint', '曲线为按计划扣减本金的估算，实际以账单为准')
          : tf('repayment.chart.footnoteTotal', '共 {count} 期 · 合计 {total}')
              .replace('{count}', String(points.length))
              .replace('{total}', formatCurrency(totalPayment))}
      </div>
    </div>
  );
}

type RepaymentDebtStatusTone = 'safe' | 'warning' | 'danger' | 'muted';

const REPAYMENT_STRATEGY_LABELS: Record<RepaymentStrategyType, string> = {
  avalanche: '雪崩法（先高利率）',
  snowball: '雪球法（先小余额）',
  ladder: '阶梯法（利率与余额加权）'
};

const REPAYMENT_METHOD_LABELS: Record<DebtRepaymentMethod, string> = {
  'minimum-payment': '最低还款',
  'equal-installment': '等额本息',
  'equal-principal': '等额本金',
  custom: '自定义'
};

const REPAYMENT_RECORD_MODE_LABELS: Record<DebtRepaymentRecordMode, string> = {
  manual: '手动登记',
  'transaction-match': '交易匹配',
  'auto-debit': '自动扣款'
};

const REPAYMENT_RECORD_MODE_KEYS: Record<DebtRepaymentRecordMode, string> = {
  manual: 'repayment.record.modeManual',
  'transaction-match': 'repayment.record.modeMatch',
  'auto-debit': 'repayment.record.modeAuto'
};

const DEBT_STATUS_KEYS: Record<DebtLifecycleStatus, string> = {
  active: 'repayment.form.statusActive',
  settled: 'repayment.form.statusSettled',
  closed: 'repayment.form.statusClosed',
  paused: 'repayment.form.statusPaused'
};

function isFixedInstallmentLoan(debt: Pick<DebtItem, 'type'>): boolean {
  return debt.type === 'loan';
}

function getDebtDueAmountLabel(debt: Pick<DebtItem, 'type'>, tf: TfFallback): string {
  return isFixedInstallmentLoan(debt)
    ? tf('repayment.detail.paymentDue', '本期应还')
    : tf('repayment.detail.minimumPayment', '最低还款');
}

function getDebtPaymentMethodLabel(
  debt: Pick<DebtItem, 'type' | 'repaymentMethod'>,
  tf: TfFallback
): string {
  if (isFixedInstallmentLoan(debt) && debt.repaymentMethod === 'minimum-payment') {
    return tf('repayment.form.fixedMonthly', '按月固定扣款');
  }
  const method = debt.repaymentMethod || 'minimum-payment';
  const keys: Record<DebtRepaymentMethod, string> = {
    'minimum-payment': 'repayment.detail.minimumPayment',
    'equal-installment': 'repayment.form.equalPayment',
    'equal-principal': 'repayment.form.equalPrincipal',
    custom: 'repayment.form.custom'
  };
  return tf(keys[method], REPAYMENT_METHOD_LABELS[method]);
}

function estimateRemainingPrincipal(input: {
  loanPrincipal: number;
  totalPeriods: number;
  paidPeriods: number;
  annualRate?: number;
  repaymentMethod: DebtRepaymentMethod;
}): number | null {
  const principal = Number(input.loanPrincipal);
  const total = Math.floor(Number(input.totalPeriods));
  const paid = Math.floor(Number(input.paidPeriods));
  if (!Number.isFinite(principal) || principal <= 0 || !Number.isInteger(total) || total <= 0) {
    return null;
  }
  const completed = Math.min(total, Math.max(0, Number.isFinite(paid) ? paid : 0));
  const remaining = total - completed;
  if (remaining <= 0) return 0;

  // 有明确年化利率时按等额本息摊销，否则用本金按期数比例估算，避免伪造精确利息。
  const monthlyRate = Number(input.annualRate || 0) / 12 / 100;
  if (input.repaymentMethod === 'equal-installment' && monthlyRate > 0) {
    const payment =
      (principal * (monthlyRate * Math.pow(1 + monthlyRate, total))) /
      (Math.pow(1 + monthlyRate, total) - 1);
    const balance =
      principal * Math.pow(1 + monthlyRate, completed) -
      payment * ((Math.pow(1 + monthlyRate, completed) - 1) / monthlyRate);
    return Math.max(0, roundMoney(balance));
  }
  return Math.max(0, roundMoney((principal * remaining) / total));
}

const DEBT_STATUS_LABELS: Record<DebtLifecycleStatus, string> = {
  active: '进行中',
  settled: '已结清',
  closed: '已关闭',
  paused: '暂缓处理'
};

function normalizeDebtLifecycleStatus(
  status: DebtItem['status'],
  balance: number
): DebtLifecycleStatus {
  if (status === 'settled' || status === 'closed' || status === 'paused' || status === 'active') {
    return status;
  }
  return balance <= 0 ? 'settled' : 'active';
}

function isDebtInactive(status: DebtLifecycleStatus): boolean {
  return status === 'settled' || status === 'closed' || status === 'paused';
}

function isSimpleRepaymentReminder(item?: DebtItem): boolean {
  return item?.entryMode === 'simple';
}

function getSimpleReminderDueDate(item: DebtItem): Date | null {
  if (!item.simpleDueDate) return null;
  const value = new Date(`${item.simpleDueDate}T00:00:00`);
  return Number.isNaN(value.getTime()) ? null : value;
}

function getCalendarDayDifference(from: Date, to: Date): number {
  const startOfFrom = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const startOfTo = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((startOfTo.getTime() - startOfFrom.getTime()) / (1000 * 60 * 60 * 24));
}

function buildRepaymentSnapshotKey(input: {
  monthlyIncome: number;
  debts: DebtItem[];
  model: string;
}): string {
  const normalizedDebts = [...input.debts]
    .map((item) => ({ ...item, name: item.name.trim() }))
    .sort((a, b) =>
      `${a.type}-${a.name}-${a.id}`.localeCompare(`${b.type}-${b.name}-${b.id}`, 'zh-CN')
    );

  return JSON.stringify({
    monthlyIncome: Number(input.monthlyIncome.toFixed(2)),
    model: input.model.trim(),
    debts: normalizedDebts
  });
}

function readCache(): RepaymentAdviceCache {
  try {
    const raw = window.localStorage.getItem(REPAYMENT_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as RepaymentAdviceCache;
  } catch {
    return {};
  }
}

function writeCache(next: RepaymentAdviceCache) {
  try {
    window.localStorage.setItem(REPAYMENT_CACHE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

function readRepaymentCollapseState(): RepaymentCollapseState {
  try {
    const raw = window.localStorage.getItem(REPAYMENT_COLLAPSE_STATE_KEY);
    if (!raw) return DEFAULT_REPAYMENT_COLLAPSE_STATE;
    const parsed = JSON.parse(raw) as Partial<RepaymentCollapseState> | null;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_REPAYMENT_COLLAPSE_STATE;

    const debtMoreDetailsOpenById =
      parsed.debtMoreDetailsOpenById && typeof parsed.debtMoreDetailsOpenById === 'object'
        ? Object.entries(parsed.debtMoreDetailsOpenById).reduce<Record<string, boolean>>(
            (result, [id, isOpen]) => {
              if (typeof isOpen === 'boolean') result[id] = isOpen;
              return result;
            },
            {}
          )
        : {};

    return {
      aiDetailsOpen: parsed.aiDetailsOpen === true,
      debtMoreDetailsOpenById,
      debtFormMoreSettingsOpen: parsed.debtFormMoreSettingsOpen === true,
      reasoningOpen: parsed.reasoningOpen === true
    };
  } catch {
    return DEFAULT_REPAYMENT_COLLAPSE_STATE;
  }
}

function writeRepaymentCollapseState(next: RepaymentCollapseState) {
  try {
    window.localStorage.setItem(REPAYMENT_COLLAPSE_STATE_KEY, JSON.stringify(next));
  } catch {
    // The page remains fully usable when storage is unavailable or full.
  }
}

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('图片读取失败，请重试。'));
    reader.readAsDataURL(file);
  });
}

function extractJsonObject(content: string): string {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start >= 0 && end > start) return content.slice(start, end + 1);
  return content;
}

function normalizeDebtType(value: unknown): DebtType {
  if (value === 'huabei' || value === 'consumer-loan') return 'consumer-loan';
  if (value === 'credit-card' || value === 'loan') return value;
  return 'credit-card';
}

function normalizeOptionalParsedNumber(value: unknown, minimum = 0): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= minimum ? numeric : undefined;
}

function findDebtPreset(name: string): DebtPreset | undefined {
  const normalizedName = name.trim().toLowerCase();
  if (!normalizedName) return undefined;
  return DEBT_PRESETS.find((preset) =>
    preset.matchTerms.some((term) => normalizedName.includes(term.toLowerCase()))
  );
}

function resolveDebtIconUrl(item: Pick<DebtItem, 'name' | 'iconUrl'>): string | undefined {
  return item.iconUrl || findDebtPreset(item.name)?.iconUrl;
}

function getDebtPresetMatchLabel(name: string): string {
  return findDebtPreset(name)?.name || '';
}

function buildRecognizedDebtPayload(item: ParsedDebtItem): Omit<DebtItem, 'id'> {
  const preset = findDebtPreset(item.name);
  return {
    name: item.name,
    iconUrl: resolveDebtIconUrl(item),
    type: preset?.type || item.type,
    status: 'active',
    balance: item.balance,
    annualRate: item.annualRate,
    remainingMonths: item.remainingMonths,
    totalPeriods: item.totalPeriods,
    paidPeriods: item.paidPeriods,
    loanPrincipal: item.loanPrincipal,
    totalRepayment: item.totalRepayment,
    repaymentDay: item.repaymentDay,
    repaymentMethod: 'custom',
    repaymentRecordMode: 'manual'
  };
}

function parseDebtExtraction(content: string): { debts: ParsedDebtItem[] } {
  const parsed = JSON.parse(extractJsonObject(content)) as {
    debts?: unknown;
  };

  const debts = Array.isArray(parsed.debts)
    ? parsed.debts
        .map((item): ParsedDebtItem | null => {
          if (!item || typeof item !== 'object') return null;
          const row = item as Record<string, unknown>;
          const name = String(row.name || '').trim();
          const balance = Number(row.balance || 0);
          if (!name || !Number.isFinite(balance) || balance <= 0) return null;

          const preset = findDebtPreset(name);
          const type = preset?.type || normalizeDebtType(row.type);
          const annualRate = normalizeOptionalParsedNumber(row.annualRate, 0);
          const monthValue = Math.floor(Number(row.remainingMonths || 0));
          const remainingMonths =
            type !== 'credit-card' && Number.isFinite(monthValue) && monthValue > 0
              ? monthValue
              : undefined;
          const totalPeriods = normalizeOptionalParsedNumber(row.totalPeriods, 1);
          const paidPeriods = normalizeOptionalParsedNumber(row.paidPeriods, 0);
          const loanPrincipal = normalizeOptionalParsedNumber(row.loanPrincipal, 0);
          const totalRepayment = normalizeOptionalParsedNumber(row.totalRepayment, 0);
          const repaymentDayValue = Math.floor(Number(row.repaymentDay || 0));
          const repaymentDay =
            Number.isInteger(repaymentDayValue) && repaymentDayValue >= 1 && repaymentDayValue <= 31
              ? repaymentDayValue
              : undefined;

          return {
            name,
            type,
            balance,
            annualRate,
            remainingMonths: type !== 'credit-card' ? remainingMonths : undefined,
            totalPeriods,
            paidPeriods,
            loanPrincipal,
            totalRepayment,
            repaymentDay
          };
        })
        .filter((item): item is ParsedDebtItem => item !== null)
    : [];

  return { debts };
}

function renderAiStructuredText(content: string): JSX.Element[] {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line, index, arr) => !(line === '' && arr[index - 1] === ''));

  const nodes: JSX.Element[] = [];
  let listBuffer: string[] = [];
  let listOrdered = false;

  const flushList = () => {
    if (listBuffer.length === 0) return;
    if (listOrdered) {
      nodes.push(
        <ol key={`ol-${nodes.length}`} className="finance-ai-rich-list">
          {listBuffer.map((item, index) => (
            <li key={`${item}-${index}`}>{item}</li>
          ))}
        </ol>
      );
    } else {
      nodes.push(
        <ul key={`ul-${nodes.length}`} className="finance-ai-rich-list">
          {listBuffer.map((item, index) => (
            <li key={`${item}-${index}`}>{item}</li>
          ))}
        </ul>
      );
    }
    listBuffer = [];
    listOrdered = false;
  };

  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) {
      flushList();
      return;
    }

    const heading3 = line.match(/^###\s+(.+)/);
    const heading2 = line.match(/^##\s+(.+)/);
    const heading1 = line.match(/^#\s+(.+)/);
    const ordered = line.match(/^\d+[.、)]\s+(.+)/);
    const unordered = line.match(/^[-*•]\s+(.+)/);

    if (heading3 || heading2 || heading1) {
      flushList();
      const text = heading3?.[1] || heading2?.[1] || heading1?.[1] || line;
      nodes.push(
        <h4 key={`h-${index}`} className="finance-ai-rich-title">
          {text}
        </h4>
      );
      return;
    }

    if (ordered) {
      if (listBuffer.length > 0 && !listOrdered) {
        flushList();
      }
      listOrdered = true;
      listBuffer.push(ordered[1]);
      return;
    }

    if (unordered) {
      if (listBuffer.length > 0 && listOrdered) {
        flushList();
      }
      listOrdered = false;
      listBuffer.push(unordered[1]);
      return;
    }

    flushList();
    nodes.push(
      <p key={`p-${index}`} className="finance-ai-rich-paragraph">
        {line}
      </p>
    );
  });

  flushList();
  return nodes;
}

function getPressureLevel(ratio: number): {
  tone: 'safe' | 'warning' | 'danger';
  label: string;
  labelKey: string;
} {
  if (ratio < 0.3) {
    return { tone: 'safe', label: '健康', labelKey: 'repayment.card.pressureHealthy' };
  }
  if (ratio < 0.6) {
    return { tone: 'warning', label: '关注', labelKey: 'repayment.card.pressureWatch' };
  }
  return { tone: 'danger', label: '偏高', labelKey: 'repayment.card.pressureHigh' };
}

function getDebtAssumedAnnualRate(
  type: DebtType,
  annualRate?: number,
  loanPrincipal?: number,
  totalRepayment?: number,
  totalPeriods?: number
): number {
  const explicit = Math.max(0, Number(annualRate || 0));
  if (explicit > 0) {
    return explicit;
  }
  if (type === 'loan') {
    const principal = Number(loanPrincipal || 0);
    const total = Number(totalRepayment || 0);
    const periods = Number(totalPeriods || 0);
    if (principal > 0 && total > principal && periods > 0) {
      const inferred = ((total - principal) / principal) * (12 / periods) * 100;
      return Number.isFinite(inferred) && inferred > 0 ? inferred : 0;
    }
    return 0;
  }
  return type === 'credit-card' ? 18 : 12;
}

function getStrategySortedDebts<T extends { annualRate: number; balance: number }>(
  debts: T[],
  strategy: RepaymentStrategyType
): T[] {
  if (strategy === 'snowball') {
    return [...debts].sort((a, b) => a.balance - b.balance || b.annualRate - a.annualRate);
  }
  if (strategy === 'ladder') {
    return [...debts].sort((a, b) => {
      const scoreA = a.annualRate * 0.65 + (1 / Math.max(1, a.balance)) * 1000;
      const scoreB = b.annualRate * 0.65 + (1 / Math.max(1, b.balance)) * 1000;
      return scoreB - scoreA;
    });
  }
  return [...debts].sort((a, b) => b.annualRate - a.annualRate || a.balance - b.balance);
}

type RepaymentContextSnapshot = {
  debtId: string;
  debtName: string;
  plannedRepaymentDay?: number;
  actualRepaymentCount: number;
  latestActualRepaymentAt?: string;
};

type DebtRiskTagTone = 'info' | 'warning' | 'danger';

type DebtRiskTag = {
  id: string;
  debtId?: string;
  label: string;
  tone: DebtRiskTagTone;
  explanation: string;
  dimension: 'rate' | 'schedule' | 'actual' | 'data';
};

function simulateRepaymentPlan(input: {
  debts: {
    id: string;
    name: string;
    type: DebtType;
    balance: number;
    annualRate?: number;
    loanPrincipal?: number;
    totalRepayment?: number;
    totalPeriods?: number;
  }[];
  extraPayment: number;
  strategy: RepaymentStrategyType;
}): { months: number; totalInterest: number } {
  const snapshot = input.debts
    .map((item) => ({
      id: item.id,
      name: item.name,
      type: item.type,
      balance: Math.max(0, Number(item.balance) || 0),
      annualRate: getDebtAssumedAnnualRate(
        item.type,
        item.annualRate,
        item.loanPrincipal,
        item.totalRepayment,
        item.totalPeriods
      )
    }))
    .filter((item) => item.balance > 0);

  if (snapshot.length === 0) {
    return { months: 0, totalInterest: 0 };
  }

  let months = 0;
  let totalInterest = 0;
  const maxMonths = 1200;

  while (months < maxMonths && snapshot.some((item) => item.balance > 0.01)) {
    months += 1;

    for (const debt of snapshot) {
      if (debt.balance <= 0) continue;
      const monthlyRate = debt.annualRate / 12 / 100;
      const interest = debt.balance * monthlyRate;
      if (interest > 0) {
        debt.balance += interest;
        totalInterest += interest;
      }
    }

    let totalPaymentBudget =
      snapshot.reduce(
        (sum, debt) => sum + calculateDebtMinimumPayment({ ...debt, remainingMonths: 12 }),
        0
      ) + Math.max(0, input.extraPayment);

    for (const debt of snapshot) {
      if (debt.balance <= 0 || totalPaymentBudget <= 0) continue;
      const minPay = Math.min(
        debt.balance,
        calculateDebtMinimumPayment({ ...debt, remainingMonths: 12 })
      );
      debt.balance -= minPay;
      totalPaymentBudget -= minPay;
    }

    const strategySortedDebts = getStrategySortedDebts(snapshot, input.strategy);
    for (const debt of strategySortedDebts) {
      if (debt.balance <= 0 || totalPaymentBudget <= 0) continue;
      const extra = Math.min(debt.balance, totalPaymentBudget);
      debt.balance -= extra;
      totalPaymentBudget -= extra;
    }
  }

  return {
    months,
    totalInterest
  };
}

function RepaymentUnitInput(props: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  unit: string;
  placeholder: string;
  ariaLabel: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  min?: number;
  max?: number;
  step?: string | number;
  inputMode?: 'decimal' | 'numeric';
  disabled?: boolean;
}) {
  const {
    id,
    value,
    onChange,
    unit,
    ariaLabel,
    ariaInvalid,
    ariaDescribedBy,
    min,
    max,
    step,
    inputMode,
    disabled
  } = props;
  return (
    <label
      className={`finance-unit-input ${disabled ? 'is-disabled' : ''} ${value.trim() ? 'is-filled' : ''}`}
    >
      <span className="finance-input-floating-label">{ariaLabel}</span>
      <input
        id={id}
        className="finance-debt-form-control"
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        inputMode={inputMode}
        placeholder=""
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid || undefined}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
      />
      <span>{unit}</span>
    </label>
  );
}

function normalizeDebtAmountInput(value: string): string {
  const normalized = value.replace(/[^\d.]/g, '');
  if (!normalized) return '';

  const [integerPart, ...decimalParts] = normalized.split('.');
  const integer = integerPart.replace(/^0+(?=\d)/, '');
  if (decimalParts.length === 0) return integer || '0';

  return `${integer || '0'}.${decimalParts.join('')}`;
}

function getDebtAmountInputValue(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw || !Number.isFinite(Number(raw)) || Number(raw) <= 0) return '';
  return normalizeDebtAmountInput(raw);
}

/*
 * 债务表单的错误关联。错误文案本来就点名字段了(如「剩余本金(¥)必须是大于 0 的数字」),
 * 缺的是程序化关联 —— 读屏用户逐字段 Tab 过去时听不到它。
 * 字段由校验分支自己给出,组件不重新判断一遍。
 */
type DebtFormErrorField =
  | 'name'
  | 'balance'
  | 'repaymentDay'
  | 'totalPeriods'
  | 'paidPeriods'
  | 'remainingMonths'
  | 'apr'
  | 'loanAmount'
  | 'totalRepayment'
  | 'simple';

const DEBT_FORM_ERROR_ID = 'debt-form-error';
const REPAYMENT_RECORD_ERROR_ID = 'repayment-record-error';
const DEBT_FORM_HINT_ID = 'debt-form-hint';

export function RepaymentManagementPage() {
  const tf = useTFallback();
  /*
   * 出错的那个输入框自己声明关联。
   * **用 debtFormError 做守卫**:清除错误的路径有 29 处,与其在每处都记得重置字段,
   * 不如"没有错误就不标注" —— 这样字段的唯一来源就是那 12 个校验分支,不会漏。
   */
  /* DatePicker 这类组件 props 是封闭的,展开进不去,只能单独传值。 */
  const debtFieldHasError = (field: DebtFormErrorField) =>
    Boolean(debtFormError && debtFormErrorField.includes(field));
  const debtErrorProps = (field: DebtFormErrorField) =>
    debtFormError && debtFormErrorField.includes(field)
      ? { 'aria-invalid': true as const, 'aria-describedby': DEBT_FORM_ERROR_ID }
      : {};
  /*
   * 刻意**不**把「还差:…」挂到每个字段的 aria-describedby 上:那会让每进一个字段
   * 都念一整串缺项,比不念更吵。那行提示改用 role="status" 在缺项变化时播报一次。
   */
  const { i18n } = useTranslation();
  const location = useLocation();
  const {
    debts,
    repaymentRecords,
    monthlyIncome,
    setMonthlyIncome,
    addDebt,
    addRepaymentRecord,
    replaceDebts,
    removeDebt,
    removeRepaymentRecord,
    updateDebt,
    creditDrafts,
    upsertCreditDraft,
    removeCreditDraft
  } = useAppPreferences();
  const { baseUrl, apiKey, model } = useAiSettings();
  const [error, setError] = useState('');
  const [debtName, setDebtName] = useState(() => readSimpleDebtDraft()?.name || '');
  const [debtEntryMode, setDebtEntryMode] = useState<DebtEntryMode>('standard');
  const [simpleDueDate, setSimpleDueDate] = useState(() => readSimpleDebtDraft()?.dueDate || '');
  const [simpleAmount, setSimpleAmount] = useState(() => readSimpleDebtDraft()?.amount || '');
  const [simpleDebtDraftStatus, setSimpleDebtDraftStatus] = useState(() =>
    readSimpleDebtDraft() ? tf('repayment.form.simpleDraftRestored', '已恢复未完成草稿') : ''
  );
  const [debtType, setDebtType] = useState<DebtType>('credit-card');
  const [debtPlanMode, setDebtPlanMode] = useState<DebtPlanMode>('structured');
  const [debtBalance, setDebtBalance] = useState('');
  const [debtBalanceManuallyEdited, setDebtBalanceManuallyEdited] = useState(false);
  const [debtAnnualRate, setDebtAnnualRate] = useState('');
  const [debtMonths, setDebtMonths] = useState('');
  const [debtTotalPeriods, setDebtTotalPeriods] = useState('');
  const [debtPaidPeriods, setDebtPaidPeriods] = useState('');
  const [debtLoanPrincipal, setDebtLoanPrincipal] = useState('');
  const [debtTotalRepayment, setDebtTotalRepayment] = useState('');
  const [debtManualRepayments, setDebtManualRepayments] = useState<ManualRepaymentItem[]>([]);
  const [debtRepaymentDay, setDebtRepaymentDay] = useState('');
  const [debtRepaymentMethod, setDebtRepaymentMethod] =
    useState<DebtRepaymentMethod>('minimum-payment');
  const [debtRepaymentRecordMode, setDebtRepaymentRecordMode] =
    useState<DebtRepaymentRecordMode>('manual');
  const [debtStatus, setDebtStatus] = useState<DebtLifecycleStatus>('active');
  const [repaymentAdvice, setRepaymentAdvice] = useState('');
  const [repaymentReasoning, setRepaymentReasoning] = useState('');
  const [repaymentLoading, setRepaymentLoading] = useState(false);
  const [repaymentCacheHint, setRepaymentCacheHint] = useState('');
  const repaymentAdviceRequestRef = useRef(0);
  const repaymentAdviceSnapshotKey = useMemo(
    () => buildRepaymentSnapshotKey({ debts, monthlyIncome, model }),
    [debts, monthlyIncome, model]
  );
  // 负债/收入/模型任一变化后,旧建议(以及仍在途的旧请求)都不再对应当前数据:
  // 立即清掉旧建议并让旧请求作废,避免按新负债展示旧方案。
  useEffect(() => {
    repaymentAdviceRequestRef.current += 1;
    setRepaymentAdvice('');
    setRepaymentReasoning('');
    setRepaymentCacheHint('');
    setRepaymentLoading(false);
  }, [repaymentAdviceSnapshotKey]);
  const [extractLoading, setExtractLoading] = useState(false);
  const [extractSuccess, setExtractSuccess] = useState(false);
  const [incomeSourceTag, setIncomeSourceTag] = useState<'manual' | 'unknown'>(
    monthlyIncome > 0 ? 'manual' : 'unknown'
  );
  const [manualIncomeInput, setManualIncomeInput] = useState(
    monthlyIncome > 0 ? String(Math.round(monthlyIncome)) : ''
  );
  const [debtImagePreview, setDebtImagePreview] = useState('');
  const [debtFormError, setDebtFormError] = useState('');
  /* 错误出在哪个字段上;null 表示没有单一字段(例如「手动还款计划一条都没填」)。 */
  const [debtFormErrorField, setDebtFormErrorField] = useState<DebtFormErrorField[]>([]);
  const [debtToastVisible, setDebtToastVisible] = useState(false);
  /** 删除/结清负债后的结果反馈;触发按钮(或整张卡片)会消失,所以让提示接管焦点。 */
  const [debtActionToast, setDebtActionToast] = useState({ visible: false, message: '' });
  const [repaymentRecordToastVisible, setRepaymentRecordToastVisible] = useState(false);
  const [repaymentRecordToastMessage, setRepaymentRecordToastMessage] = useState('还款记录已添加');
  const [repaymentRecordToastVariant, setRepaymentRecordToastVariant] = useState<
    'success' | 'warning'
  >('success');
  const [quickRepaymentPending, setQuickRepaymentPending] = useState<{
    debtId: string;
    amount: number;
  } | null>(null);
  const [addDebtSuccess, setAddDebtSuccess] = useState(false);
  const [showDebtPressurePreview, setShowDebtPressurePreview] = useState(false);
  const [debtPressurePreview, setDebtPressurePreview] = useState<
    Array<{
      period: string;
      dueDate: string;
      amount: number;
      principal: number;
      interest: number;
      remaining: number;
    }>
  >([]);
  const [repaymentDebtId, setRepaymentDebtId] = useState('');
  const [repaymentAmount, setRepaymentAmount] = useState('');
  const [repaymentPaidAt, setRepaymentPaidAt] = useState(() => todayLocalDateKey());
  const [repaymentNote, setRepaymentNote] = useState('');
  const [editingDebtId, setEditingDebtId] = useState('');
  const [repaymentRecordModeInput, setRepaymentRecordModeInput] =
    useState<DebtRepaymentRecordMode>('manual');
  const [repaymentRecordError, setRepaymentRecordError] = useState('');
  const [repaymentRecordErrorField, setRepaymentRecordErrorField] = useState<
    '' | 'debt' | 'amount' | 'date' | 'generic'
  >('');
  const clearRepaymentRecordError = () => {
    setRepaymentRecordError('');
    setRepaymentRecordErrorField('');
  };
  const [simulatorExtraPayment, setSimulatorExtraPayment] = useState('1000');
  const [prefillHint, setPrefillHint] = useState('');
  const [selectedDebtId, setSelectedDebtId] = useState('');
  const [debtFilter, setDebtFilter] = useState<'all' | 'active' | 'missing' | 'inactive'>('all');
  const [debtSort, setDebtSort] = useState<'due' | 'balance' | 'apr' | 'payment' | 'name'>('due');
  const [debtContextMenu, setDebtContextMenu] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const [debtPendingDeletion, setDebtPendingDeletion] = useState<DebtItem | null>(null);
  const [debtPendingSettlement, setDebtPendingSettlement] = useState<DebtItem | null>(null);
  const [showAddDebtModal, setShowAddDebtModal] = useState(false);
  const [showDebtHealthInfo, setShowDebtHealthInfo] = useState(false);
  const [repaymentCollapseState, setRepaymentCollapseState] = useState<RepaymentCollapseState>(
    readRepaymentCollapseState
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const debtContextMenuRef = useRef<HTMLDivElement | null>(null);
  const debtModalRef = useRef<HTMLDivElement | null>(null);
  const debtHealthTriggerRef = useRef<HTMLButtonElement | null>(null);
  const debtHealthPopoverRef = useRef<HTMLElement | null>(null);
  // 「识别成功」提示 1.4 秒后自动收起。用共享的受管理定时器,卸载时会被清掉。
  const { schedule: scheduleStatusClear } = useStatusTimers();
  // 新增/编辑负债的弹层:焦点收进来、关闭后还给触发按钮。
  useDialogFocus(showAddDebtModal, debtModalRef, () => setShowAddDebtModal(false));
  // role="menu" 的方向键导航 + 关闭后归还焦点。
  useMenuKeyboard(Boolean(debtContextMenu), debtContextMenuRef, () => setDebtContextMenu(null));

  const closeDebtHealthInfo = useCallback(() => {
    setShowDebtHealthInfo(false);
    debtHealthTriggerRef.current?.focus({ preventScroll: true });
  }, []);

  // 健康度说明是浮层:Esc（输入法组词时除外）或点击外部关闭,关闭后焦点回到 ⓘ 按钮。
  useEffect(() => {
    if (!showDebtHealthInfo) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        debtHealthPopoverRef.current?.contains(target) ||
        debtHealthTriggerRef.current?.contains(target)
      ) {
        return;
      }
      setShowDebtHealthInfo(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') closeDebtHealthInfo();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showDebtHealthInfo, closeDebtHealthInfo]);

  useEffect(() => {
    writeRepaymentCollapseState(repaymentCollapseState);
  }, [repaymentCollapseState]);

  useEffect(() => {
    if (debtEntryMode !== 'simple' || editingDebtId) return;
    if (!debtName.trim() && !simpleDueDate && !simpleAmount.trim()) {
      window.localStorage.removeItem(SIMPLE_DEBT_DRAFT_KEY);
      setSimpleDebtDraftStatus('');
      return;
    }
    try {
      window.localStorage.setItem(
        SIMPLE_DEBT_DRAFT_KEY,
        JSON.stringify({ name: debtName, dueDate: simpleDueDate, amount: simpleAmount })
      );
      setSimpleDebtDraftStatus(tf('repayment.form.simpleDraftSaving', '输入内容会自动保存'));
    } catch {
      // Keep the entry form usable when browser storage is unavailable.
    }
  }, [debtEntryMode, debtName, editingDebtId, simpleDueDate, simpleAmount, tf]);

  const startEditingDebt = useCallback((item: DebtItem) => {
    setEditingDebtId(item.id);
    setDebtName(item.name || '');
    setDebtEntryMode(item.entryMode === 'simple' ? 'simple' : 'standard');
    setSimpleDueDate(item.simpleDueDate || '');
    setSimpleAmount(
      item.entryMode === 'simple' &&
        Number.isFinite(item.simpleAmount) &&
        (item.simpleAmount ?? 0) > 0
        ? String(item.simpleAmount)
        : ''
    );
    setDebtType(item.type === 'consumer-loan' ? 'credit-card' : item.type || 'credit-card');
    setDebtPlanMode(
      Array.isArray(item.manualRepayments) && item.manualRepayments.length > 0
        ? 'manual'
        : 'structured'
    );
    setDebtBalance(
      item.entryMode === 'simple'
        ? getDebtAmountInputValue(item.simpleAmount)
        : getDebtAmountInputValue(item.balance)
    );
    setDebtBalanceManuallyEdited(true);
    setDebtAnnualRate(item.annualRate !== undefined ? String(item.annualRate) : '');
    setDebtMonths(item.remainingMonths !== undefined ? String(item.remainingMonths) : '');
    setDebtTotalPeriods(item.totalPeriods !== undefined ? String(item.totalPeriods) : '');
    setDebtPaidPeriods(item.paidPeriods !== undefined ? String(item.paidPeriods) : '');
    setDebtLoanPrincipal(item.loanPrincipal !== undefined ? String(item.loanPrincipal) : '');
    setDebtTotalRepayment(item.totalRepayment !== undefined ? String(item.totalRepayment) : '');
    setDebtManualRepayments(
      Array.isArray(item.manualRepayments)
        ? item.manualRepayments.map((row) => ({
            ...row,
            amount: row.amount || 0,
            dueDate: row.dueDate || '',
            label: row.label || ''
          }))
        : []
    );
    setShowDebtPressurePreview(false);
    setDebtPressurePreview([]);
    setDebtRepaymentDay(item.repaymentDay !== undefined ? String(item.repaymentDay) : '');
    setDebtRepaymentMethod(
      item.type === 'loan' ? 'equal-installment' : item.repaymentMethod || 'minimum-payment'
    );
    setDebtRepaymentRecordMode(item.repaymentRecordMode || 'manual');
    setDebtStatus(normalizeDebtLifecycleStatus(item.status, item.balance));
    setDebtFormError('');
    setPrefillHint(`正在编辑“${item.name}”，保存后会直接更新原负债条目。`);
    setShowAddDebtModal(true);
  }, []);

  useEffect(() => {
    const locationState =
      (location.state as { prefillDebt?: RepaymentPrefillDebt; editingDebtId?: string } | null) ||
      null;
    const prefillDebt = locationState?.prefillDebt;
    if (!prefillDebt) return;

    setEditingDebtId(locationState?.editingDebtId || '');
    setDebtName(prefillDebt.name || '');
    setDebtEntryMode('standard');
    setSimpleDueDate('');
    setDebtType(prefillDebt.type || 'credit-card');
    setDebtPlanMode('structured');
    setDebtBalance(getDebtAmountInputValue(prefillDebt.balance));
    setDebtBalanceManuallyEdited(Number(prefillDebt.balance || 0) > 0);
    setDebtAnnualRate(prefillDebt.annualRate || '');
    setDebtMonths(prefillDebt.remainingMonths || '');
    setDebtTotalPeriods(prefillDebt.totalPeriods || '');
    setDebtPaidPeriods(prefillDebt.paidPeriods || '');
    setDebtLoanPrincipal(prefillDebt.loanPrincipal || '');
    setDebtTotalRepayment(prefillDebt.totalRepayment || '');
    setDebtRepaymentDay(prefillDebt.repaymentDay || '');
    setDebtStatus('active');
    setDebtFormError('');
    setPrefillHint(
      locationState?.editingDebtId
        ? `已从 AI 信贷管家带入“${prefillDebt.name || '待确认负债'}”并进入编辑模式，请核对后保存。`
        : `已从 AI 信贷管家带入“${prefillDebt.name || '待确认负债'}”的识别结果，请核对后再保存。`
    );
    setShowAddDebtModal(true);
  }, [location.state]);

  const debtsWithStatus = useMemo(
    () =>
      debts.map((item) => ({
        ...item,
        iconUrl: resolveDebtIconUrl(item),
        status: normalizeDebtLifecycleStatus(item.status, item.balance)
      })),
    [debts]
  );

  const activeDebts = useMemo(
    () =>
      debtsWithStatus.filter((item) => !isDebtInactive(item.status) && item.entryMode !== 'simple'),
    [debtsWithStatus]
  );

  const archivedDebts = useMemo(
    () => debtsWithStatus.filter((item) => isDebtInactive(item.status)),
    [debtsWithStatus]
  );

  const debtSummary = useMemo(
    () => calculateDebtSummary(activeDebts, monthlyIncome),
    [activeDebts, monthlyIncome]
  );
  const pressureLevel = useMemo(
    () => getPressureLevel(debtSummary.pressureRatio),
    [debtSummary.pressureRatio]
  );
  const debtHealthScore = useMemo(
    () => calculateDebtHealthScore(debtSummary, monthlyIncome),
    [debtSummary, monthlyIncome]
  );
  const debtHealthExplanation = useMemo(() => {
    if (monthlyIncome <= 0) {
      return '尚未设置月收入，暂时无法判断现金流压力，因此显示 0/100。';
    }
    if (debtHealthScore >= 80) {
      return '当前月供占收入的比例较低，现金流压力相对可控。';
    }
    if (debtHealthScore >= 60) {
      return '当前有一定还款压力，建议为每月应还预留稳定资金。';
    }
    return '当前还款压力偏高，建议先降低高利率负债或增加可用月收入。';
  }, [debtHealthScore, monthlyIncome]);
  const debtToIncomeRatio = useMemo(() => {
    if (monthlyIncome <= 0) return 0;
    return debtSummary.totalDebt / (monthlyIncome * 12);
  }, [debtSummary.totalDebt, monthlyIncome]);

  const strategyReadiness = useMemo(() => {
    const missing = activeDebts.flatMap((item) => {
      const derived = calculateDebtDerivedMetrics(item);
      const fields: string[] = [];
      if (derived.rateSource === 'missing') fields.push(tf('repayment.form.apr', '年化利率'));
      if (!item.repaymentDay) fields.push('还款日');
      if (calculateDebtMinimumPayment(item) <= 0) fields.push(getDebtDueAmountLabel(item, tf));
      return fields.length ? [`${item.name}：${fields.join('、')}`] : [];
    });
    return {
      isReady: activeDebts.length > 0 && missing.length === 0,
      missing
    };
  }, [activeDebts, tf]);

  const repaymentPriority = useMemo(() => {
    const ranked = activeDebts
      .map((item) => {
        const derived = calculateDebtDerivedMetrics(item);
        const annualRate = derived.apr;
        const balance = Math.max(0, item.balance);
        return {
          id: item.id,
          name: item.name,
          balance,
          type: item.type,
          annualRate,
          minimumPayment: derived.minimumPayment,
          remainingInterestCost: derived.remainingInterestCost,
          priorityScore: annualRate * 0.7 + Math.log10(balance + 1) * 15
        };
      })
      .sort((a, b) => b.priorityScore - a.priorityScore || b.annualRate - a.annualRate);

    return ranked.map((item, index) => ({
      ...item,
      recommendationTone: index === 0 ? 'danger' : index <= 2 ? 'warning' : 'safe'
    }));
  }, [activeDebts]);

  const annualRateRankings = useMemo(() => {
    const ranked = activeDebts
      .map((item) => {
        const derived = calculateDebtDerivedMetrics(item);
        return { id: item.id, annualRate: derived.apr, rateSource: derived.rateSource };
      })
      .filter((item) => item.annualRate > 0)
      .sort((a, b) => b.annualRate - a.annualRate);
    const rankings = new Map<string, { rank: number; total: number; rateSource: DebtRateSource }>();
    let currentRank = 0;
    let previousRate: number | null = null;

    ranked.forEach((item, index) => {
      if (previousRate === null || item.annualRate !== previousRate) {
        currentRank = index + 1;
        previousRate = item.annualRate;
      }
      rankings.set(item.id, {
        rank: currentRank,
        total: ranked.length,
        rateSource: item.rateSource
      });
    });

    return rankings;
  }, [activeDebts]);

  const simulatorResult = useMemo(() => {
    const extraPayment = Math.max(0, Number(simulatorExtraPayment) || 0);
    if (!strategyReadiness.isReady) {
      return { extraPayment, strategyComparison: [], best: null };
    }
    const strategyComparison = (Object.keys(REPAYMENT_STRATEGY_LABELS) as RepaymentStrategyType[])
      .map((strategy) => {
        const baseline = simulateRepaymentPlan({ debts: activeDebts, extraPayment: 0, strategy });
        const accelerated = simulateRepaymentPlan({ debts: activeDebts, extraPayment, strategy });
        return {
          strategy,
          baseline,
          accelerated,
          savedMonths: Math.max(0, baseline.months - accelerated.months),
          savedInterest: Math.max(0, baseline.totalInterest - accelerated.totalInterest)
        };
      })
      .sort((a, b) => b.savedInterest - a.savedInterest || b.savedMonths - a.savedMonths);

    return {
      extraPayment,
      strategyComparison,
      best: strategyComparison[0]
    };
  }, [activeDebts, simulatorExtraPayment, strategyReadiness.isReady]);

  const overviewTotalDebt = debtSummary.totalDebt;
  const archivedTotalDebt = archivedDebts.reduce((sum, item) => sum + Math.max(0, item.balance), 0);

  const repaymentLedgerPreview = useMemo(() => {
    const now = new Date();
    const today = now.getDate();
    return debtsWithStatus
      .map((item) => {
        const isSimpleReminder = isSimpleRepaymentReminder(item);
        const simpleDueAt = isSimpleReminder ? getSimpleReminderDueDate(item) : null;
        const derived = calculateDebtDerivedMetrics(item);
        const minimumPayment = derived.minimumPayment;
        const annualRate = derived.apr;
        const lifecycleStatus = normalizeDebtLifecycleStatus(item.status, item.balance);
        const dueInDays =
          lifecycleStatus !== 'active'
            ? Number.POSITIVE_INFINITY
            : isSimpleReminder
              ? simpleDueAt
                ? getCalendarDayDifference(now, simpleDueAt)
                : Number.POSITIVE_INFINITY
              : typeof item.repaymentDay === 'number'
                ? (item.repaymentDay - today + 31) % 31
                : Number.POSITIVE_INFINITY;
        const dueDisplay =
          !isSimpleReminder && typeof item.repaymentDay === 'number'
            ? resolveDebtRepaymentDueDisplay(item, minimumPayment, repaymentRecords, now)
            : null;
        const isRepaidThisCycle = dueDisplay?.isPaid ?? false;
        const nextCycleDueInDays = isRepaidThisCycle ? (dueDisplay?.daysUntil ?? null) : null;
        const statusTone: RepaymentDebtStatusTone =
          lifecycleStatus === 'settled'
            ? 'safe'
            : lifecycleStatus === 'closed'
              ? 'muted'
              : lifecycleStatus === 'paused'
                ? 'warning'
                : isRepaidThisCycle
                  ? 'safe'
                  : !Number.isFinite(dueInDays) ||
                      (!isSimpleReminder && typeof item.repaymentDay !== 'number')
                    ? 'muted'
                    : dueInDays === 0
                      ? 'danger'
                      : dueInDays <= 7
                        ? 'warning'
                        : 'safe';
        const statusLabel =
          lifecycleStatus === 'settled'
            ? tf('repayment.form.statusSettled', '已结清')
            : lifecycleStatus === 'closed'
              ? tf('repayment.form.statusClosed', '已关闭')
              : lifecycleStatus === 'paused'
                ? tf('repayment.form.statusPaused', '暂缓处理')
                : isRepaidThisCycle
                  ? nextCycleDueInDays !== null && nextCycleDueInDays >= 0
                    ? tf(
                        'repayment.status.paidWithNextCycle',
                        '本期已还 · 下期 {days} 天后'
                      ).replace('{days}', String(nextCycleDueInDays))
                    : tf('repayment.status.paidThisCycle', '本期已还')
                  : !Number.isFinite(dueInDays) ||
                      (!isSimpleReminder && typeof item.repaymentDay !== 'number')
                    ? tf('repayment.status.missingDate', '待补日期')
                    : isSimpleReminder && dueInDays < 0
                      ? tf('repayment.status.overdue', '已逾期 {days} 天').replace(
                          '{days}',
                          String(Math.abs(dueInDays))
                        )
                      : dueInDays === 0
                        ? isSimpleReminder
                          ? tf('repayment.status.dueTodayPending', '今日待处理')
                          : tf('repayment.status.dueToday', '今日应还')
                        : dueInDays <= 7
                          ? tf('repayment.status.dueSoon', '{days} 天后到期').replace(
                              '{days}',
                              String(dueInDays)
                            )
                          : tf('repayment.status.dueInDays', '本期待还 · {days} 天后').replace(
                              '{days}',
                              String(dueInDays)
                            );

        return {
          id: item.id,
          name: item.name,
          iconUrl: item.iconUrl,
          type: item.type,
          isSimpleReminder,
          simpleDueDate: item.simpleDueDate,
          simpleAmount: item.simpleAmount,
          annualRate,
          apr: derived.apr,
          monthlyRate: derived.monthlyRate,
          dailyRate: derived.dailyRate,
          rateSource: derived.rateSource,
          minimumPayment,
          estimatedMonthlyPayment: derived.estimatedMonthlyPayment,
          totalInterest: derived.totalInterest,
          remainingInterestCost: derived.remainingInterestCost,
          remainingTotalCost: derived.remainingTotalCost,
          repaymentDay: item.repaymentDay,
          repaymentMethod:
            item.type === 'loan'
              ? item.repaymentMethod === 'custom'
                ? 'custom'
                : 'equal-installment'
              : item.repaymentMethod || 'minimum-payment',
          repaymentRecordMode: item.repaymentRecordMode || 'manual',
          lifecycleStatus,
          lifecycleStatusLabel: tf(
            DEBT_STATUS_KEYS[lifecycleStatus],
            DEBT_STATUS_LABELS[lifecycleStatus]
          ),
          dueInDays,
          statusTone,
          statusLabel,
          isRepaidThisCycle,
          remainingMonths: item.remainingMonths,
          paidPeriods: item.paidPeriods,
          totalPeriods: item.totalPeriods,
          principal: item.balance,
          missingFields: isSimpleReminder
            ? []
            : [
                !item.repaymentDay ? '还款日' : '',
                !item.repaymentRecordMode ? tf('repayment.form.recordMode', '记录方式') : '',
                item.type === 'loan' && !item.annualRate && !item.totalRepayment ? '计算依据' : ''
              ].filter(Boolean)
        };
      })
      .sort((a, b) => a.dueInDays - b.dueInDays);
  }, [debtsWithStatus, repaymentRecords, tf]);

  const visibleRepaymentLedgerPreview = useMemo(() => {
    const filtered = repaymentLedgerPreview.filter((item) => {
      if (debtFilter === 'active') return item.lifecycleStatus === 'active';
      if (debtFilter === 'missing') return item.missingFields.length > 0;
      if (debtFilter === 'inactive') return item.lifecycleStatus !== 'active';
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (debtSort === 'balance') return b.principal - a.principal;
      if (debtSort === 'apr') return b.apr - a.apr;
      if (debtSort === 'payment') return b.minimumPayment - a.minimumPayment;
      if (debtSort === 'name') return a.name.localeCompare(b.name, 'zh-CN');
      return a.dueInDays - b.dueInDays;
    });
  }, [debtFilter, debtSort, repaymentLedgerPreview]);

  function requestDebtDeletion(debtId: string): void {
    const debt = debtsWithStatus.find((item) => item.id === debtId);
    if (debt) setDebtPendingDeletion(debt);
    setDebtContextMenu(null);
  }

  function confirmDebtDeletion(): void {
    if (!debtPendingDeletion) return;
    const deletedDebtId = debtPendingDeletion.id;
    const deletedDebtName = debtPendingDeletion.name;
    removeDebt(deletedDebtId);
    if (selectedDebtId === deletedDebtId) setSelectedDebtId('');
    setDebtPendingDeletion(null);
    setDebtActionToast({
      visible: true,
      message: tf('repayment.deleteDebt.success', '已删除负债记录“{name}”。').replace(
        '{name}',
        deletedDebtName
      )
    });
  }

  /*
   * 结清 = 这笔债已经还完,剩余本金归零。
   *
   * 原先两个入口做的事不一样:右键菜单里的「结清」把本金清成 0,
   * 详情面板里的「结清」只改了状态 —— 于是卡片上写着「已结清」,
   * 下面却还挂着 ¥12,860.40 剩余本金和一整张 12 期还款表,自相矛盾。
   *
   * 现在两个入口都走这里:口径统一为「清零」,并且先确认 —— 本金一旦清零
   * 界面上没有撤回入口,不该是一个没有提示的单击。
   */
  function requestDebtSettlement(debtId: string): void {
    const debt = debtsWithStatus.find((item) => item.id === debtId);
    if (debt) setDebtPendingSettlement(debt);
    setDebtContextMenu(null);
  }

  function confirmDebtSettlement(): void {
    if (!debtPendingSettlement) return;
    const settledDebtName = debtPendingSettlement.name;
    updateDebt(debtPendingSettlement.id, {
      ...debtPendingSettlement,
      status: 'settled',
      balance: 0
    });
    setDebtPendingSettlement(null);
    setDebtActionToast({
      visible: true,
      message: tf('repayment.settleDebt.success', '已结清“{name}”。').replace(
        '{name}',
        settledDebtName
      )
    });
  }

  useEffect(() => {
    const closeMenu = () => setDebtContextMenu(null);
    const closeMenuOnKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
    };
    document.addEventListener('click', closeMenu);
    document.addEventListener('keydown', closeMenuOnKey);
    return () => {
      document.removeEventListener('click', closeMenu);
      document.removeEventListener('keydown', closeMenuOnKey);
    };
  }, []);

  const repaymentAuditItems = useMemo(() => {
    return repaymentLedgerPreview.flatMap((item) => {
      if (item.isSimpleReminder) return [];
      const issues: { id: string; tone: 'warning' | 'danger' | 'info'; text: string }[] = [];
      if (!item.repaymentDay) {
        issues.push({
          id: `${item.id}-day`,
          tone: 'danger',
          text: tf(
            'repayment.ai.auditMissingDueDate',
            '{p0} 未设置还款日，无法进行严谨提醒。'
          ).replace('{p0}', String(item.name))
        });
      }
      if (item.type === 'loan' && item.annualRate <= 0) {
        issues.push({
          id: `${item.id}-formula`,
          tone: 'warning',
          text: tf(
            'repayment.ai.auditMissingBasis',
            '{p0} 缺少明确年化/总还款依据，当前计算解释性不足。'
          ).replace('{p0}', String(item.name))
        });
      }
      if (!item.repaymentRecordMode) {
        issues.push({
          id: `${item.id}-record`,
          tone: 'info',
          text: tf('repayment.ai.auditMissingRecordMode', '{p0} 尚未明确还款记录方式。').replace(
            '{p0}',
            String(item.name)
          )
        });
      }
      return issues;
    });
  }, [repaymentLedgerPreview, tf]);

  const repaymentContextSnapshots = useMemo<RepaymentContextSnapshot[]>(() => {
    return debtsWithStatus
      .filter((debt) => !isSimpleRepaymentReminder(debt))
      .map((debt) => {
        const linkedRecords = repaymentRecords
          .filter((record) => record.debtId === debt.id)
          .sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());
        return {
          debtId: debt.id,
          debtName: debt.name,
          plannedRepaymentDay: debt.repaymentDay,
          actualRepaymentCount: linkedRecords.length,
          latestActualRepaymentAt: linkedRecords[0]?.paidAt
        };
      });
  }, [debtsWithStatus, repaymentRecords]);

  const debtRiskTags = useMemo<DebtRiskTag[]>(() => {
    const tags: DebtRiskTag[] = [];
    const dueSoonItems = repaymentLedgerPreview.filter(
      (item) => Number.isFinite(item.dueInDays) && item.dueInDays <= 7
    );
    if (dueSoonItems.length >= 3) {
      tags.push({
        id: 'clustered-due-dates',
        label: tf('repayment.ai.tagClusteredDueDates', '还款日集中'),
        tone: 'warning',
        dimension: 'schedule',
        explanation: tf(
          'repayment.ai.tagClusteredDueDatesExplanation',
          '未来 7 天内有 {p0} 笔负债集中到期，建议提前准备账户余额。'
        ).replace('{p0}', String(dueSoonItems.length))
      });
    }

    repaymentLedgerPreview.forEach((item) => {
      if (item.isSimpleReminder) return;
      const ctx = repaymentContextSnapshots.find((entry) => entry.debtId === item.id);
      if (item.apr >= 24) {
        tags.push({
          id: `${item.id}-high-rate`,
          debtId: item.id,
          label: tf('repayment.ai.tagHighRate', '高利率'),
          tone: 'danger',
          dimension: 'rate',
          explanation: tf(
            'repayment.ai.tagHighRateExplanation',
            '{p0} 的 APR/年化约 {p1}%，属于优先压降利息成本的对象。'
          )
            .replace('{p0}', String(item.name))
            .replace('{p1}', String(item.apr.toFixed(2)))
        });
      } else if (item.apr >= 15) {
        tags.push({
          id: `${item.id}-rate-watch`,
          debtId: item.id,
          label: tf('repayment.ai.tagRateWatch', '利率偏高'),
          tone: 'warning',
          dimension: 'rate',
          explanation: tf(
            'repayment.ai.tagRateWatchExplanation',
            '{p0} 的 APR/年化约 {p1}%，建议和其他负债比较后决定是否提前还。'
          )
            .replace('{p0}', String(item.name))
            .replace('{p1}', String(item.apr.toFixed(2)))
        });
      }
      if (item.lifecycleStatus === 'paused') {
        tags.push({
          id: `${item.id}-paused`,
          debtId: item.id,
          label: tf('repayment.ai.tagPaused', '已暂缓处理'),
          tone: 'info',
          dimension: 'schedule',
          explanation: tf(
            'repayment.ai.tagPausedExplanation',
            '{p0} 当前已标记为暂缓处理，默认不会再参与优先还款推荐。'
          ).replace('{p0}', String(item.name))
        });
      }
      if (!ctx || ctx.actualRepaymentCount === 0) {
        tags.push({
          id: `${item.id}-missing-actual-record`,
          debtId: item.id,
          label: tf('repayment.ai.tagMissingActual', '缺少已还流水'),
          tone: 'info',
          dimension: 'actual',
          explanation: tf(
            'repayment.ai.tagMissingActualExplanation',
            '{p0} 当前只有计划信息，没有已发生还款流水，后续查询时需区分“计划应还”和“实际已还”。'
          ).replace('{p0}', String(item.name))
        });
      }
      if (item.missingFields.length >= 2) {
        tags.push({
          id: `${item.id}-missing-fields`,
          debtId: item.id,
          label: tf('repayment.ai.tagMissingFields', '信息缺失'),
          tone: 'warning',
          dimension: 'data',
          explanation: tf(
            'repayment.ai.tagMissingFieldsExplanation',
            '{p0} 还缺少 {p1}，当前测算和提醒都偏保守。'
          )
            .replace('{p0}', String(item.name))
            .replace('{p1}', String(item.missingFields.join('、')))
        });
      }
      if (item.statusTone === 'danger') {
        tags.push({
          id: `${item.id}-due-today`,
          debtId: item.id,
          label: tf('repayment.ai.tagDueToday', '今日到期'),
          tone: 'danger',
          dimension: 'schedule',
          explanation: tf(
            'repayment.ai.tagDueTodayExplanation',
            '{p0} 今日应还，若账户余额不足，优先处理这一笔。'
          ).replace('{p0}', String(item.name))
        });
      }
    });

    return tags;
  }, [repaymentContextSnapshots, repaymentLedgerPreview, tf]);

  const selectedDebt = useMemo(
    () => repaymentLedgerPreview.find((item) => item.id === selectedDebtId) || null,
    [repaymentLedgerPreview, selectedDebtId]
  );

  const selectedDebtOriginal = useMemo(
    () => debtsWithStatus.find((item) => item.id === selectedDebtId) || null,
    [debtsWithStatus, selectedDebtId]
  );

  const selectedDebtPressurePoints = useMemo(() => {
    if (!selectedDebtOriginal || isSimpleRepaymentReminder(selectedDebtOriginal)) return [];
    const dueDisplay = resolveDebtRepaymentDueDisplay(
      selectedDebtOriginal,
      calculateDebtMinimumPayment(selectedDebtOriginal),
      repaymentRecords
    );
    return buildDebtPressureSchedule(selectedDebtOriginal, {
      startOffsetMonths: dueDisplay?.isPaid ? 1 : 0
    }).slice(0, 12);
  }, [selectedDebtOriginal, repaymentRecords]);

  const selectedDebtRecords = useMemo(() => {
    if (!selectedDebtId) return [];
    return repaymentRecords
      .filter((record) => record.debtId === selectedDebtId)
      .sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());
  }, [repaymentRecords, selectedDebtId]);

  useEffect(() => {
    if (selectedDebtId && repaymentLedgerPreview.some((item) => item.id === selectedDebtId)) {
      return;
    }
    const firstActive = repaymentLedgerPreview.find((item) => item.lifecycleStatus === 'active');
    setSelectedDebtId(firstActive?.id || repaymentLedgerPreview[0]?.id || '');
  }, [repaymentLedgerPreview, selectedDebtId]);

  useEffect(() => {
    if (selectedDebtId) {
      setRepaymentDebtId(selectedDebtId);
    }
  }, [selectedDebtId]);

  const incomeConfidenceTag =
    incomeSourceTag === 'manual'
      ? tf('repayment.card.incomeSourceManual', '👤 你手动输入')
      : tf('repayment.card.incomeSourceUnknown', '— 未确定');
  const isLoanType = debtType === 'loan';

  function fillDebtPeriodGap(source: 'total' | 'remaining' | 'paid', nextValue: string): void {
    const totalRaw = source === 'total' ? nextValue : debtTotalPeriods;
    const remainingRaw = source === 'remaining' ? nextValue : debtMonths;
    const paidRaw = source === 'paid' ? nextValue : debtPaidPeriods;
    const total = Number(totalRaw);
    const remaining = Number(remainingRaw);
    const paid = Number(paidRaw);

    if (source === 'total') setDebtTotalPeriods(nextValue);
    if (source === 'remaining') setDebtMonths(nextValue);
    if (source === 'paid') setDebtPaidPeriods(nextValue);

    if (source === 'total' && Number.isInteger(total) && total > 0) {
      if (paidRaw.trim().length > 0 && Number.isInteger(paid) && paid >= 0 && paid <= total) {
        setDebtMonths(String(Math.max(0, total - paid)));
        return;
      }
      if (
        remainingRaw.trim().length > 0 &&
        Number.isInteger(remaining) &&
        remaining >= 0 &&
        remaining <= total
      ) {
        setDebtPaidPeriods(String(Math.max(0, total - remaining)));
        return;
      }
    }

    if (source === 'paid' && totalRaw.trim().length > 0 && Number.isInteger(paid) && paid >= 0) {
      if (Number.isInteger(total) && paid <= total) {
        setDebtMonths(String(Math.max(0, total - paid)));
        return;
      }
    }

    if (
      source === 'remaining' &&
      totalRaw.trim().length > 0 &&
      Number.isInteger(remaining) &&
      remaining >= 0
    ) {
      if (Number.isInteger(total) && remaining <= total) {
        setDebtPaidPeriods(String(Math.max(0, total - remaining)));
      }
    }
  }

  function addManualRepaymentRow(): void {
    const previous = debtManualRepayments.at(-1);
    setDebtManualRepayments((current) => [
      ...current,
      createEmptyManualRepayment(previous, repaymentDayValid ? repaymentDay : undefined)
    ]);
    setDebtFormError('');
  }

  /*
   * 负债弹窗里的两组标签页(录入方式 / 还款计划方式):
   * 与全站其它 tablist 一致支持 ←/→/Home/End,只有选中项占 Tab 停靠点。
   */
  const selectDebtEntryMode = (mode: DebtEntryMode) => {
    if (mode === 'simple') {
      setDebtEntryMode('simple');
      setDebtFormError('');
      return;
    }
    setDebtEntryMode('standard');
    if (editingDebtId && simpleAmount.trim().length > 0) {
      setDebtBalance(getDebtAmountInputValue(simpleAmount));
    }
    if (editingDebtId && /^\d{4}-\d{2}-\d{2}$/.test(simpleDueDate)) {
      setDebtRepaymentDay(String(Number(simpleDueDate.slice(-2))));
    }
    setDebtFormError('');
  };
  const selectDebtPlanMode = (mode: DebtPlanMode) => {
    setDebtPlanMode(mode);
    if (mode === 'manual' && debtManualRepayments.length === 0) addManualRepaymentRow();
    setDebtFormError('');
  };
  const debtEntryModeTabs = useRovingTabNavigation<DebtEntryMode>({
    values: DEBT_ENTRY_MODE_TABS,
    activeValue: debtEntryMode,
    onSelect: selectDebtEntryMode
  });
  const debtPlanModeTabs = useRovingTabNavigation<DebtPlanMode>({
    values: DEBT_PLAN_MODE_TABS,
    activeValue: debtPlanMode,
    onSelect: selectDebtPlanMode
  });

  function updateManualRepaymentRow(index: number, patch: Partial<ManualRepaymentItem>): void {
    setDebtManualRepayments((current) =>
      current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item))
    );
    setDebtFormError('');
  }

  function removeManualRepaymentRow(index: number): void {
    setDebtManualRepayments((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setDebtFormError('');
  }

  function resetDebtForm(afterEdit = false): void {
    setDebtName('');
    setDebtEntryMode('standard');
    setSimpleDueDate('');
    setSimpleAmount('');
    setDebtType('credit-card');
    setDebtPlanMode('structured');
    setDebtBalance('');
    setDebtBalanceManuallyEdited(false);
    setDebtAnnualRate('');
    setDebtMonths('');
    setDebtTotalPeriods('');
    setDebtPaidPeriods('');
    setDebtLoanPrincipal('');
    setDebtTotalRepayment('');
    setDebtManualRepayments([]);
    setDebtRepaymentDay('');
    setDebtRepaymentMethod('minimum-payment');
    setDebtRepaymentRecordMode('manual');
    setDebtStatus('active');
    setDebtFormError('');
    setPrefillHint('');
    window.localStorage.removeItem(SIMPLE_DEBT_DRAFT_KEY);
    setSimpleDebtDraftStatus('');
    setShowDebtPressurePreview(false);
    setDebtPressurePreview([]);
    if (afterEdit) setEditingDebtId('');
  }

  function applyDebtPreset(preset: DebtPreset): void {
    setEditingDebtId('');
    setDebtEntryMode('standard');
    setDebtName(preset.name);
    setDebtType(preset.type);
    setDebtPlanMode('structured');
    setDebtBalance('');
    setDebtBalanceManuallyEdited(false);
    setDebtAnnualRate('');
    setDebtMonths('');
    setDebtTotalPeriods('');
    setDebtPaidPeriods('');
    setDebtLoanPrincipal('');
    setDebtTotalRepayment('');
    setDebtManualRepayments([]);
    setDebtRepaymentDay('');
    setDebtRepaymentMethod(preset.type === 'loan' ? 'equal-installment' : 'custom');
    setDebtRepaymentRecordMode('manual');
    setDebtStatus('active');
    setDebtFormError('');
    setPrefillHint(
      `${preset.name}模板已带入。请按实际账单补充剩余本金、利率、剩余期数和还款日；模板不代表官方产品条款。`
    );
  }

  function applyRecognizedDebtToForm(item: ParsedDebtItem): void {
    const preset = findDebtPreset(item.name);
    setEditingDebtId('');
    setDebtEntryMode('standard');
    setDebtName(item.name);
    setDebtType(preset?.type || item.type);
    setDebtPlanMode('structured');
    setDebtBalance(getDebtAmountInputValue(item.balance));
    setDebtBalanceManuallyEdited(true);
    setDebtAnnualRate(item.annualRate !== undefined ? String(item.annualRate) : '');
    setDebtMonths(item.remainingMonths !== undefined ? String(item.remainingMonths) : '');
    setDebtTotalPeriods(item.totalPeriods !== undefined ? String(item.totalPeriods) : '');
    setDebtPaidPeriods(item.paidPeriods !== undefined ? String(item.paidPeriods) : '');
    setDebtLoanPrincipal(item.loanPrincipal !== undefined ? String(item.loanPrincipal) : '');
    setDebtTotalRepayment(item.totalRepayment !== undefined ? String(item.totalRepayment) : '');
    setDebtManualRepayments([]);
    setDebtRepaymentDay(item.repaymentDay !== undefined ? String(item.repaymentDay) : '');
    setDebtRepaymentMethod((preset?.type || item.type) === 'loan' ? 'equal-installment' : 'custom');
    setDebtRepaymentRecordMode('manual');
    setDebtStatus('active');
    setDebtFormError('');
    setPrefillHint(
      preset
        ? `已识别“${item.name}”，自动推荐${preset.name}模板；识别到的字段已带入，请按实际账单核对。`
        : `已识别“${item.name}”，识别到的字段已带入，请按实际账单核对。`
    );
  }

  const trimmedDebtName = debtName.trim();
  const simpleAmountValue = Number(simpleAmount);
  const simpleAmountValid =
    simpleAmount.trim().length === 0 ||
    (Number.isFinite(simpleAmountValue) && simpleAmountValue > 0);
  const canSubmitSimpleDebt =
    trimmedDebtName.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(simpleDueDate) && simpleAmountValid;
  const balance = Number(debtBalance);
  const annualRate = Number(debtAnnualRate);
  const months = Number(debtMonths);
  const totalPeriods = Number(debtTotalPeriods);
  const paidPeriods = Number(debtPaidPeriods);
  const loanPrincipal = Number(debtLoanPrincipal);
  const totalRepayment = Number(debtTotalRepayment);
  const annualRateRaw = debtAnnualRate.trim();
  const totalPeriodsRaw = debtTotalPeriods.trim();
  const paidPeriodsRaw = debtPaidPeriods.trim();
  const loanPrincipalRaw = debtLoanPrincipal.trim();
  const totalRepaymentRaw = debtTotalRepayment.trim();
  const paidPeriodsForEstimate =
    paidPeriodsRaw.length > 0
      ? paidPeriods
      : totalPeriodsRaw.length > 0 && debtMonths.trim().length > 0
        ? Math.max(0, totalPeriods - months)
        : 0;
  const calculatedRemainingPrincipal = useMemo(
    () =>
      isLoanType
        ? estimateRemainingPrincipal({
            loanPrincipal,
            totalPeriods,
            paidPeriods: paidPeriodsForEstimate,
            annualRate: annualRateRaw.length > 0 ? annualRate : undefined,
            repaymentMethod: debtRepaymentMethod
          })
        : null,
    [
      annualRate,
      annualRateRaw.length,
      debtRepaymentMethod,
      isLoanType,
      loanPrincipal,
      paidPeriodsForEstimate,
      totalPeriods
    ]
  );
  const effectiveBalance =
    Number.isFinite(balance) && balance > 0 ? balance : (calculatedRemainingPrincipal ?? balance);

  useEffect(() => {
    if (
      calculatedRemainingPrincipal !== null &&
      calculatedRemainingPrincipal > 0 &&
      !debtBalanceManuallyEdited
    ) {
      setDebtBalance(String(calculatedRemainingPrincipal));
    }
  }, [calculatedRemainingPrincipal, debtBalanceManuallyEdited]);

  const repaymentDay = Number(debtRepaymentDay);
  const isAnnualRateNumeric = annualRateRaw === '' || /^\d+(\.\d+)?$/.test(annualRateRaw);
  const repaymentDayValid =
    debtRepaymentDay.trim().length === 0 ||
    (Number.isInteger(repaymentDay) && repaymentDay >= 1 && repaymentDay <= 31);
  const canInferAnnualRateByFormula =
    isLoanType &&
    loanPrincipalRaw.length > 0 &&
    totalRepaymentRaw.length > 0 &&
    totalPeriodsRaw.length > 0 &&
    Number.isFinite(loanPrincipal) &&
    Number.isFinite(totalRepayment) &&
    Number.isFinite(totalPeriods) &&
    loanPrincipal > 0 &&
    totalRepayment > loanPrincipal &&
    totalPeriods > 0;

  const hasExplicitAnnualRate =
    annualRateRaw.length > 0 &&
    isAnnualRateNumeric &&
    Number.isFinite(annualRate) &&
    annualRate >= 0;

  const totalPeriodsValid =
    totalPeriodsRaw.length === 0 ||
    (Number.isFinite(totalPeriods) && Number.isInteger(totalPeriods) && totalPeriods > 0);
  const paidPeriodsValid =
    paidPeriodsRaw.length === 0 ||
    (Number.isFinite(paidPeriods) && Number.isInteger(paidPeriods) && paidPeriods >= 0);
  const hasManualRepaymentSchedule = debtManualRepayments.some(
    (item) => Number.isFinite(Number(item.amount)) && Number(item.amount) > 0
  );
  const manualRepaymentTotal = debtManualRepayments.reduce(
    (sum, item) => sum + Math.max(0, Number(item.amount) || 0),
    0
  );
  const manualRepaymentCount = debtManualRepayments.length;
  const manualScheduleStartPeriod = getManualScheduleStartPeriod({
    paidPeriods: paidPeriodsRaw.length > 0 ? paidPeriods : undefined,
    totalPeriods: totalPeriodsRaw.length > 0 ? totalPeriods : undefined,
    remainingMonths: debtMonths.trim().length > 0 ? months : undefined
  });

  const canSubmitDebt =
    trimmedDebtName.length > 0 &&
    Number.isFinite(effectiveBalance) &&
    effectiveBalance > 0 &&
    repaymentDayValid &&
    totalPeriodsValid &&
    paidPeriodsValid &&
    (!isLoanType ||
      debtPlanMode === 'manual' ||
      hasExplicitAnnualRate ||
      canInferAnnualRateByFormula) &&
    (!isLoanType ||
      debtPlanMode === 'manual' ||
      (debtMonths.trim().length > 0 &&
        Number.isFinite(months) &&
        Number.isInteger(months) &&
        months > 0)) &&
    (debtPlanMode !== 'manual' || hasManualRepaymentSchedule);
  const missingDebtFields = canSubmitDebt
    ? []
    : [
        trimmedDebtName.length === 0 ? tf('repayment.form.nameAria', '负债名称') : '',
        !Number.isFinite(effectiveBalance) || effectiveBalance <= 0 ? '剩余本金' : '',
        isLoanType && debtPlanMode === 'structured' && !debtMonths.trim() ? '剩余期数' : '',
        isLoanType && debtPlanMode === 'manual' && !hasManualRepaymentSchedule ? '手动还款计划' : ''
      ].filter(Boolean);

  function onAddDebt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (debtEntryMode === 'simple') {
      if (!canSubmitSimpleDebt) {
        setDebtFormError('请填写还款项目和还款日期；金额如填写，需为大于 0 的数字。');
        setDebtFormErrorField(['simple']);
        return;
      }
      const simplePayload = {
        name: trimmedDebtName,
        type: 'credit-card' as DebtType,
        status: 'active' as DebtLifecycleStatus,
        balance: 0,
        entryMode: 'simple' as const,
        simpleDueDate,
        simpleAmount: simpleAmount.trim().length > 0 ? roundMoney(simpleAmountValue) : undefined
      };
      if (editingDebtId) {
        updateDebt(editingDebtId, simplePayload);
      } else {
        addDebt(simplePayload);
      }
      window.localStorage.removeItem(SIMPLE_DEBT_DRAFT_KEY);
      setSimpleDebtDraftStatus('');
      resetDebtForm(true);
      setSelectedDebtId(editingDebtId || '');
      setDebtToastVisible(true);
      setAddDebtSuccess(true);
      scheduleStatusClear('addDebtSuccess', () => setAddDebtSuccess(false), 800);
      setError('');
      setShowAddDebtModal(false);
      return;
    }

    if (!trimmedDebtName || (!debtBalance.trim() && calculatedRemainingPrincipal === null)) {
      setDebtFormError('请先填写“负债名称”和“剩余本金(¥)”。');
      /* 这条提示同时点了两个字段,两个都要标。 */
      setDebtFormErrorField(['name', 'balance']);
      return;
    }
    if (!Number.isFinite(effectiveBalance) || effectiveBalance <= 0) {
      setDebtFormError('“剩余本金(¥)”必须是大于 0 的数字。');
      setDebtFormErrorField(['balance']);
      return;
    }
    if (!repaymentDayValid) {
      setDebtFormError('还款日需在 1~31 之间，可留空。');
      setDebtFormErrorField(['repaymentDay']);
      return;
    }
    if (!totalPeriodsValid || !paidPeriodsValid) {
      setDebtFormError('“总期数/已还期数”需为非负整数，且总期数需大于 0。');
      setDebtFormErrorField(['totalPeriods']);
      return;
    }
    if (paidPeriodsRaw && totalPeriodsRaw && paidPeriods > totalPeriods) {
      setDebtFormError('“已还期数”不能大于“总期数”。');
      setDebtFormErrorField(['paidPeriods']);
      return;
    }
    if (debtPlanMode === 'manual') {
      if (!hasManualRepaymentSchedule) {
        setDebtFormError('请至少填写一条手动还款计划，用来计算还款压力。');
        return;
      }
    } else if (isLoanType) {
      if (!debtMonths.trim()) {
        setDebtFormError('当前计划方式为“按期数管理”，请填写“剩余期数(月)”。');
        setDebtFormErrorField(['remainingMonths']);
        return;
      }
      if (!Number.isInteger(months) || months <= 0) {
        setDebtFormError('“剩余期数(月)”需为大于 0 的整数。');
        setDebtFormErrorField(['remainingMonths']);
        return;
      }
      if (!hasExplicitAnnualRate && !canInferAnnualRateByFormula) {
        setDebtFormError('贷款请填写年化利率，或补充借款金额、总还款、总期数用于反推。');
        setDebtFormErrorField(['apr']);
        return;
      }
    }

    if (loanPrincipalRaw && (!Number.isFinite(loanPrincipal) || loanPrincipal <= 0)) {
      setDebtFormError('“借款金额(¥)”需为大于 0 的数字。');
      setDebtFormErrorField(['loanAmount']);
      return;
    }
    if (totalRepaymentRaw && (!Number.isFinite(totalRepayment) || totalRepayment <= 0)) {
      setDebtFormError('“总还款(¥)”需为大于 0 的数字。');
      setDebtFormErrorField(['totalRepayment']);
      return;
    }

    const inferredAnnualRate =
      isLoanType && canInferAnnualRateByFormula
        ? ((totalRepayment - loanPrincipal) / loanPrincipal) * (12 / totalPeriods) * 100
        : undefined;

    const manualRepaymentRows = debtManualRepayments
      .map((item) => ({
        id: item.id,
        dueDate: item.dueDate?.trim() || undefined,
        amount: Number(item.amount),
        label: item.label?.trim() || undefined
      }))
      .filter((item) => Number.isFinite(item.amount) && item.amount > 0)
      .sort((a, b) => {
        const aDate = a.dueDate ? new Date(a.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
        const bDate = b.dueDate ? new Date(b.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
        return aDate - bDate;
      });
    const nextRemainingMonths = isLoanType
      ? debtPlanMode === 'manual'
        ? manualRepaymentRows.length
        : debtMonths.trim().length > 0 && Number.isFinite(months) && months > 0
          ? months
          : undefined
      : undefined;

    const debtPayload = {
      name: trimmedDebtName,
      iconUrl: resolveDebtIconUrl({ name: trimmedDebtName }),
      type: debtType,
      status: debtStatus,
      balance: effectiveBalance,
      annualRate: hasExplicitAnnualRate
        ? annualRate
        : isLoanType && inferredAnnualRate && inferredAnnualRate > 0
          ? inferredAnnualRate
          : undefined,
      remainingMonths: nextRemainingMonths,
      totalPeriods: totalPeriodsRaw.length > 0 ? totalPeriods : undefined,
      paidPeriods: paidPeriodsRaw.length > 0 ? paidPeriods : undefined,
      loanPrincipal: loanPrincipalRaw.length > 0 ? loanPrincipal : undefined,
      totalRepayment: totalRepaymentRaw.length > 0 ? totalRepayment : undefined,
      repaymentDay: debtRepaymentDay.trim().length > 0 ? repaymentDay : undefined,
      repaymentMethod: isLoanType ? 'equal-installment' : debtRepaymentMethod,
      repaymentRecordMode: debtRepaymentRecordMode,
      manualRepayments: manualRepaymentRows
    };

    const debtPreviewTotal = effectiveBalance;
    if (editingDebtId) {
      updateDebt(editingDebtId, debtPayload);
    } else {
      addDebt(debtPayload);
    }
    setShowDebtPressurePreview(true);
    setDebtPressurePreview(
      buildDebtPressureSchedule({
        ...debtPayload,
        id: editingDebtId || '',
        name: trimmedDebtName,
        type: debtType,
        balance: debtPreviewTotal
      } as DebtItem)
    );

    resetDebtForm(true);
    setSelectedDebtId(editingDebtId || '');
    setDebtToastVisible(true);
    setAddDebtSuccess(true);
    setShowDebtPressurePreview(false);
    setShowAddDebtModal(false);
    scheduleStatusClear('addDebtSuccess', () => setAddDebtSuccess(false), 800);
    setError('');
  }

  function onAddRepaymentRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const amount = Number(repaymentAmount);
    if (!repaymentDebtId) {
      setRepaymentRecordErrorField('debt');
      setRepaymentRecordError('请先选择要登记还款的负债。');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setRepaymentRecordErrorField('amount');
      setRepaymentRecordError('还款金额必须是大于 0 的数字。');
      document.getElementById('repayment-actual-amount')?.focus();
      return;
    }
    if (!repaymentPaidAt) {
      setRepaymentRecordErrorField('date');
      setRepaymentRecordError('请填写实际还款日期。');
      document.getElementById('repayment-paid-at')?.focus();
      return;
    }

    const targetDebt = debts.find((item) => item.id === repaymentDebtId);
    if (!targetDebt) {
      setRepaymentRecordErrorField('generic');
      setRepaymentRecordError('未找到对应负债，请刷新后重试。');
      return;
    }

    const scheduledPayment = calculateDebtMinimumPayment(targetDebt);
    const paymentLabel = getDebtDueAmountLabel(targetDebt, tf);
    const nextBalance = Math.max(0, roundMoney(targetDebt.balance - amount));
    const shouldAdvancePeriod = amount >= Math.max(1, scheduledPayment * 0.98);
    const nextPaidPeriods = targetDebt.totalPeriods
      ? Math.min(
          targetDebt.totalPeriods,
          (targetDebt.paidPeriods || 0) + (shouldAdvancePeriod ? 1 : 0)
        )
      : targetDebt.paidPeriods;
    const nextRemainingMonths =
      typeof targetDebt.remainingMonths === 'number'
        ? Math.max(0, targetDebt.remainingMonths - (shouldAdvancePeriod ? 1 : 0))
        : targetDebt.remainingMonths;
    const resultTag =
      amount > targetDebt.balance
        ? 'overpayment'
        : amount + 0.01 < Math.max(1, scheduledPayment * 0.98)
          ? 'partial'
          : 'normal';
    const resultMessage =
      resultTag === 'overpayment'
        ? `${targetDebt.name} 已登记超额还款，剩余本金已归零。`
        : resultTag === 'partial'
          ? `${targetDebt.name} 已登记部分还款，未达到${paymentLabel}金额。`
          : `${targetDebt.name} 已登记正常还款，台账已同步更新。`;

    addRepaymentRecord({
      debtId: repaymentDebtId,
      amount,
      paidAt: repaymentPaidAt,
      note: repaymentNote.trim() || undefined,
      recordMode: repaymentRecordModeInput,
      // 记录扣减前的状态,删除这笔记录时才能精确还原(尤其是足额还清、
      // 登记时把余额截断到 0 的情况)。
      balanceBefore: targetDebt.balance,
      paidPeriodsBefore: targetDebt.paidPeriods,
      remainingMonthsBefore: targetDebt.remainingMonths
    });

    updateDebt(repaymentDebtId, {
      ...targetDebt,
      balance: nextBalance,
      paidPeriods: nextPaidPeriods,
      remainingMonths: nextRemainingMonths,
      repaymentRecordMode: repaymentRecordModeInput
    });

    setRepaymentRecordToastMessage(resultMessage);
    setRepaymentRecordToastVariant(resultTag === 'partial' ? 'warning' : 'success');
    setRepaymentDebtId('');
    setRepaymentAmount('');
    setRepaymentPaidAt(todayLocalDateKey());
    setRepaymentNote('');
    setRepaymentRecordModeInput('manual');
    clearRepaymentRecordError();
    setRepaymentRecordToastVisible(true);
  }

  function onMarkCurrentPayment(debtId: string, requestedAmount: number) {
    const targetDebt = debts.find((item) => item.id === debtId);
    if (!targetDebt) {
      setRepaymentRecordToastMessage('未找到对应负债，请刷新后重试。');
      setRepaymentRecordToastVariant('warning');
      setRepaymentRecordToastVisible(true);
      return;
    }

    const amount = Math.min(
      Math.max(0, Number(requestedAmount) || 0),
      Math.max(0, targetDebt.balance)
    );
    if (amount <= 0) {
      setRepaymentRecordToastMessage(`${targetDebt.name} 当前无需继续还款。`);
      setRepaymentRecordToastVariant('warning');
      setRepaymentRecordToastVisible(true);
      return;
    }

    setQuickRepaymentPending({ debtId, amount });
  }

  function confirmQuickRepayment(): void {
    if (!quickRepaymentPending) return;

    const { debtId, amount } = quickRepaymentPending;
    const targetDebt = debts.find((item) => item.id === debtId);
    if (!targetDebt) {
      setQuickRepaymentPending(null);
      setRepaymentRecordToastMessage('未找到对应负债，请刷新后重试。');
      setRepaymentRecordToastVariant('warning');
      setRepaymentRecordToastVisible(true);
      return;
    }

    const now = new Date();
    const paidAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const alreadyPaidThisMonth = repaymentRecords
      .filter((record) => {
        if (record.debtId !== debtId) return false;
        const paidDate = new Date(record.paidAt);
        return (
          paidDate.getFullYear() === now.getFullYear() && paidDate.getMonth() === now.getMonth()
        );
      })
      .reduce((sum, record) => sum + Math.max(0, Number(record.amount) || 0), 0);
    const scheduledPayment = calculateDebtMinimumPayment(targetDebt);
    const shouldAdvancePeriod =
      alreadyPaidThisMonth + amount >= Math.max(1, scheduledPayment * 0.98);
    const nextBalance = Math.max(0, roundMoney(targetDebt.balance - amount));
    const nextPaidPeriods = targetDebt.totalPeriods
      ? Math.min(
          targetDebt.totalPeriods,
          (targetDebt.paidPeriods || 0) + (shouldAdvancePeriod ? 1 : 0)
        )
      : targetDebt.paidPeriods;
    const nextRemainingMonths =
      typeof targetDebt.remainingMonths === 'number'
        ? Math.max(0, targetDebt.remainingMonths - (shouldAdvancePeriod ? 1 : 0))
        : targetDebt.remainingMonths;

    addRepaymentRecord({
      debtId,
      amount,
      paidAt,
      note: '从未来还款快捷标记为本期已还',
      recordMode: targetDebt.repaymentRecordMode || 'manual',
      balanceBefore: targetDebt.balance,
      paidPeriodsBefore: targetDebt.paidPeriods,
      remainingMonthsBefore: targetDebt.remainingMonths
    });
    updateDebt(debtId, {
      ...targetDebt,
      balance: nextBalance,
      paidPeriods: nextPaidPeriods,
      remainingMonths: nextRemainingMonths
    });

    setRepaymentRecordToastMessage(
      `${targetDebt.name} 本期已还 ${formatCurrency(amount)}，余额与还款进度已同步。`
    );
    setRepaymentRecordToastVariant('success');
    setRepaymentRecordToastVisible(true);
    setQuickRepaymentPending(null);
  }

  function onSetRepaymentDay(debtId: string, day: number) {
    const targetDebt = debts.find((item) => item.id === debtId);
    if (!targetDebt || !Number.isInteger(day) || day < 1 || day > 31) return;
    updateDebt(debtId, { ...targetDebt, repaymentDay: day });
    setRepaymentRecordToastMessage(`${targetDebt.name} 还款日已设置为每月 ${day} 日。`);
    setRepaymentRecordToastVariant('success');
    setRepaymentRecordToastVisible(true);
  }

  const onManualIncomeSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextIncome = Number(manualIncomeInput || 0);
    if (!Number.isFinite(nextIncome) || nextIncome <= 0) {
      setError('请输入有效的月收入金额（大于 0）。');
      return;
    }
    setMonthlyIncome(nextIncome);
    setIncomeSourceTag('manual');
    setError('');
  };

  async function onExtractDebtFromScreenshot(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!apiKey.trim()) {
      setError('请先在设置页配置 AI API Key。');
      return;
    }

    if (!file.type.startsWith('image/')) {
      setError('仅支持上传图片文件。');
      return;
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      const maxSizeMb = Math.round(MAX_IMAGE_SIZE_BYTES / (1024 * 1024));
      setError(`图片过大，请上传不超过 ${maxSizeMb}MB 的截图。`);
      return;
    }

    setExtractLoading(true);
    setError('');

    try {
      const imageDataUrl = await readImageAsDataUrl(file);
      setDebtImagePreview(imageDataUrl);

      const result = await sendAiChat({
        baseUrl,
        apiKey,
        model,
        systemPrompt:
          '你是负债信息识别助手。请从截图中提取负债数据，只输出 JSON，不要输出额外说明。',
        messages: [
          {
            role: 'user',
            text: '请识别截图中的负债信息，并按以下 JSON 输出：{"debts": [{"name": string, "type": "credit-card"|"consumer-loan"|"loan", "balance": number, "annualRate": number, "remainingMonths": number, "totalPeriods": number, "paidPeriods": number, "loanPrincipal": number, "totalRepayment": number, "repaymentDay": number}] }。\n要求：\n1) 未提及的字段必须省略，不要猜测；\n2) 金额使用数字；\n3) 识别到花呗、借呗、微粒贷、京东白条、京东金条、安逸花、抖音放心借、奇富借条、信用卡分期等名称时保留原名称；\n4) 如果无法确定 type，默认 credit-card。',
            imageDataUrl
          }
        ]
      });

      const payload = parseDebtExtraction(result.content);
      if (payload.debts.length === 0) {
        setError('未识别到有效负债数据，请更换更清晰的截图再试。');
        return;
      }

      const recognizedPayload = payload.debts.map(buildRecognizedDebtPayload);
      if (showAddDebtModal && payload.debts.length === 1) {
        applyRecognizedDebtToForm(payload.debts[0]);
      } else {
        replaceDebts(recognizedPayload);
      }
      setExtractSuccess(true);
      scheduleStatusClear('extractSuccess', () => setExtractSuccess(false), 1400);
      setRepaymentAdvice('');
      setRepaymentReasoning('');
      const matchedPresets = Array.from(
        new Set(payload.debts.map((item) => getDebtPresetMatchLabel(item.name)).filter(Boolean))
      );
      setRepaymentCacheHint(
        showAddDebtModal && payload.debts.length === 1
          ? matchedPresets.length > 0
            ? `已推荐模板：${matchedPresets.join('、')}，识别到的字段已带入新增表单，请核对后保存。`
            : '识别到的字段已带入新增表单，请核对后保存。'
          : matchedPresets.length > 0
            ? `已根据截图更新负债信息，并推荐模板：${matchedPresets.join('、')}。已带入识别到的金额、利率、期数和还款日，请核对后再生成建议。`
            : '已根据截图更新负债信息。未匹配到常用模板，已保留识别到的字段，请核对后再生成建议。'
      );
      if (!(showAddDebtModal && payload.debts.length === 1)) {
        setPrefillHint(
          matchedPresets.length > 0
            ? `截图识别完成，已推荐：${matchedPresets.join('、')}；识别到的字段已带入，请按账单核对。`
            : '截图识别完成，已带入识别到的字段；请按账单核对。'
        );
      }
    } catch (err) {
      setError((err as Error).message || '截图识别失败，请稍后再试。');
    } finally {
      setExtractLoading(false);
    }
  }

  async function onGenerateRepaymentAdvice() {
    if (debts.length === 0) {
      setError('请先新增至少一条负债记录，再让 AI 生成建议。');
      return;
    }

    if (!strategyReadiness.isReady) {
      setError(
        tf(
          'repayment.ai.avalancheNeedsDetails',
          '暂不生成雪崩/雪球还款方案，请先补齐：{p0}。'
        ).replace('{p0}', strategyReadiness.missing.join('；'))
      );
      return;
    }

    const activeIncome = monthlyIncome;
    if (!activeIncome || activeIncome <= 0) {
      setError('请先手动填写有效月收入，再生成还款建议。');
      return;
    }

    const requestId = repaymentAdviceRequestRef.current + 1;
    repaymentAdviceRequestRef.current = requestId;
    setError('');
    setRepaymentAdvice('');
    setRepaymentReasoning('');
    setRepaymentCacheHint('');

    const summary = calculateDebtSummary(debts, activeIncome);

    const snapshotKey = buildRepaymentSnapshotKey({
      debts,
      monthlyIncome: activeIncome,
      model
    });
    const cache = readCache();
    const cached = cache[snapshotKey];
    if (cached) {
      setRepaymentAdvice(cached.advice);
      setRepaymentReasoning(cached.reasoning);
      setRepaymentCacheHint(`已命中缓存（${new Date(cached.createdAt).toLocaleString()} 生成）`);
      return;
    }

    setRepaymentLoading(true);

    try {
      const debtLines = activeDebts
        .map((item) => {
          const minimum = calculateDebtMinimumPayment(item);
          const typeLabel =
            item.type === 'credit-card'
              ? '信用卡'
              : item.type === 'consumer-loan'
                ? '消费贷'
                : '贷款';
          const annualRateValue = getDebtAssumedAnnualRate(
            item.type,
            item.annualRate,
            item.loanPrincipal,
            item.totalRepayment,
            item.totalPeriods
          );
          const months = item.type === 'loan' ? `，剩余期数 ${item.remainingMonths || 12}` : '';
          return `${item.name}（${typeLabel}）：本金 ¥${item.balance.toFixed(2)}，最低/期供 ¥${minimum.toFixed(2)}，年化利率 ${annualRateValue.toFixed(2)}%，还款日每月 ${item.repaymentDay} 日${months}`;
        })
        .join('\n');

      const result = await sendAiChat({
        baseUrl,
        apiKey,
        model,
        systemPrompt:
          '你是资深个人财务顾问，请用简体中文给出可执行的还款管理建议。只基于给定数据，优先考虑现金流安全、降低利息、避免逾期；不要编造节省金额、缩短月份或未给出的条款，并给出分步骤计划。',
        messages: [
          {
            role: 'user',
            text: `请基于以下负债情况给我一个未来 3 个月还款方案，并输出：\n1) 优先级排序\n2) 每月执行动作\n3) 风险提醒\n\n月收入（AI 估算）：¥${activeIncome.toFixed(2)}\n总负债：¥${summary.totalDebt.toFixed(2)}\n每月最低还款：¥${summary.totalMinimumPayment.toFixed(2)}\n负债压力：${(summary.pressureRatio * 100).toFixed(1)}%\n\n负债列表：\n${debtLines}`
          }
        ]
      });

      if (requestId !== repaymentAdviceRequestRef.current) return;
      setRepaymentAdvice(result.content);
      setRepaymentReasoning(result.reasoning || '');

      const nextCache: RepaymentAdviceCache = {
        ...cache,
        [snapshotKey]: {
          key: snapshotKey,
          advice: result.content,
          reasoning: result.reasoning || '',
          createdAt: new Date().toISOString()
        }
      };
      writeCache(nextCache);
    } catch (err) {
      if (requestId !== repaymentAdviceRequestRef.current) return;
      setError((err as Error).message || 'AI 还款建议生成失败，请检查模型配置。');
    } finally {
      if (requestId === repaymentAdviceRequestRef.current) {
        setRepaymentLoading(false);
      }
    }
  }

  return (
    <div className="page-stack finance-page vi-page repayment-management-page">
      <section className="repayment-console">
        <header className="repayment-console-header">
          <div>
            <p className="repayment-console-eyebrow">
              {tf('repayment.eyebrow', '资产负债 / 还款管理')}
            </p>
            <h2>{tf('repayment.title', '还款管理')}</h2>
          </div>
          <div
            className="repayment-console-status"
            aria-label={tf('repayment.statusAria', '还款管理概况')}
          >
            <strong>{debts.length}</strong>
            <span>{tf('repayment.debtUnit', '笔负债')}</span>
          </div>
        </header>

        <RepaymentAgentBar
          baseUrl={baseUrl}
          apiKey={apiKey}
          model={model}
          debts={debts}
          repaymentRecords={repaymentRecords}
          monthlyIncome={monthlyIncome}
          addDebt={addDebt}
          updateDebt={updateDebt}
          removeDebt={removeDebt}
          addRepaymentRecord={addRepaymentRecord}
          removeRepaymentRecord={removeRepaymentRecord}
          creditDrafts={creditDrafts}
          upsertCreditDraft={upsertCreditDraft}
          removeCreditDraft={removeCreditDraft}
        />

        <RepaymentDashboard
          debts={debtsWithStatus}
          repaymentRecords={repaymentRecords}
          onMarkCurrentPayment={onMarkCurrentPayment}
          onSetRepaymentDay={onSetRepaymentDay}
        />

        {debts.length > 0 ? (
          <div className="repayment-overview-band">
            <article className="repayment-overview-stat">
              <p className="finance-overview-label">
                {tf('repayment.card.totalDebt', '💰 总负债')}
              </p>
              <p className="finance-overview-value">
                <span className="finance-overview-number">
                  {formatNumberFixed2(overviewTotalDebt)}
                </span>
                <span className="finance-overview-unit">¥</span>
              </p>
            </article>
            <article className="repayment-overview-stat">
              <p className="finance-overview-label">
                {tf('repayment.card.monthlyDue', '📉 每月应还')}
              </p>
              <p className="finance-overview-value">
                <span className="finance-overview-number">
                  {formatNumberFixed2(debtSummary.totalMinimumPayment)}
                </span>
                <span className="finance-overview-unit">¥</span>
              </p>
            </article>
            <article
              className={`repayment-overview-stat repayment-overview-pressure-${pressureLevel.tone}`}
            >
              <p className="finance-overview-label">
                {tf('repayment.card.pressureLevel', '⚠️ 负债率（{level}）').replace(
                  '{level}',
                  tf(pressureLevel.labelKey, pressureLevel.label)
                )}
              </p>
              <p className="finance-overview-value">
                <span className="finance-overview-number">
                  {(debtSummary.pressureRatio * 100).toFixed(1)}
                </span>
                <span className="finance-overview-unit">%</span>
              </p>
            </article>
            <article className="repayment-overview-stat repayment-overview-health">
              <p className="finance-overview-label">
                {tf('repayment.card.health', '🩺 负债健康度')}
                <button
                  ref={debtHealthTriggerRef}
                  type="button"
                  className="finance-metric-help"
                  aria-label={tf('repayment.health.aria', '负债健康度说明')}
                  aria-expanded={showDebtHealthInfo}
                  aria-controls={showDebtHealthInfo ? 'debt-health-explanation' : undefined}
                  title={tf('repayment.health.show', '查看负债健康度说明')}
                  onClick={() => setShowDebtHealthInfo((visible) => !visible)}
                >
                  ⓘ
                </button>
              </p>
              <p className="finance-overview-value">
                <span className="finance-overview-number">{debtHealthScore}</span>
                <span className="finance-overview-unit">/100</span>
              </p>
              {showDebtHealthInfo ? (
                <aside
                  ref={debtHealthPopoverRef}
                  id="debt-health-explanation"
                  className="repayment-health-explanation"
                  role="dialog"
                  aria-label={tf('repayment.health.aria', '负债健康度说明')}
                >
                  <div className="repayment-health-explanation-head">
                    <strong>{tf('repayment.health.title', '负债健康度')}</strong>
                    <button
                      type="button"
                      aria-label={tf('repayment.health.close', '关闭负债健康度说明')}
                      onClick={closeDebtHealthInfo}
                    >
                      ×
                    </button>
                  </div>
                  <p>{debtHealthExplanation}</p>
                  <dl>
                    <div>
                      <dt>{tf('repayment.health.scope', '计算对象')}</dt>
                      <dd>
                        {tf(
                          'repayment.health.scopeDesc',
                          '仅统计进行中的负债，不含已结清、关闭、暂缓和简单提醒。'
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>{tf('repayment.health.dimensions', '评估维度')}</dt>
                      <dd>
                        {tf(
                          'repayment.health.dimensionsDesc',
                          '负债总额相对年收入，以及每月应还相对月收入的压力。'
                        )}
                      </dd>
                    </div>
                  </dl>
                  <small>
                    {tf(
                      'repayment.health.disclaimer',
                      '这是现金流参考指标，不是征信评分或授信结论。'
                    )}
                  </small>
                </aside>
              ) : null}
            </article>
            <article className="repayment-overview-stat">
              <p className="finance-overview-label">
                {tf('repayment.card.archived', '🗂️ 历史负债')}
              </p>
              <p className="finance-overview-value">
                <span className="finance-overview-number">{archivedDebts.length}</span>
                <span className="finance-overview-unit">{tf('repayment.unitDebtShort', '笔')}</span>
              </p>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                {tf('repayment.card.archivedTotal', '余额合计')}{' '}
                {formatCurrencyFixed2(archivedTotalDebt)}
              </p>
            </article>
            <article className="repayment-overview-stat repayment-overview-income">
              <p className="finance-overview-label">{tf('repayment.card.income', '💼 月收入')}</p>
              <p className="finance-overview-value">
                <span className="finance-overview-number">
                  {/*
                   * 这里必须用 formatNumberFixed2,不能用 formatCurrencyFixed2。
                   *
                   * 这是「大号数字 + 小号单位」的布局:货币符号由下面那个 finance-overview-unit
                   * 单独渲染。用 formatCurrencyFixed2 会自带一个 ¥,渲染成「¥26,000.00 ¥」——
                   * 符号重复了一次,而且多出的那个 ¥ 让数字宽了 8px,在 6 格并排的窄列里
                   * 被 text-overflow: ellipsis 截成「¥26,000...」(实测 clientWidth 136 / scrollWidth 144)。
                   * 同一排的「总负债 / 每月应还」用的就是 formatNumberFixed2。
                   */}
                  {monthlyIncome > 0 ? formatNumberFixed2(monthlyIncome) : '--'}
                </span>
                <span className="finance-overview-unit">¥</span>
              </p>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                {tf('repayment.card.incomeSource', '来源：')}
                {incomeConfidenceTag}
              </p>
            </article>
          </div>
        ) : null}

        <div className="finance-overview-income-actions repayment-income-toolbar">
          <div className="repayment-income-toolbar-copy">
            <strong>{tf('repayment.income.title', '月收入设置')}</strong>
          </div>
          <form className="repayment-income-editor" onSubmit={onManualIncomeSubmit}>
            <label className="repayment-income-field">
              <span className="repayment-income-currency" aria-hidden="true">
                ¥
              </span>
              <input
                type="number"
                min="0"
                step="1"
                inputMode="decimal"
                value={manualIncomeInput}
                onChange={(event) => setManualIncomeInput(event.target.value)}
                placeholder={tf('repayment.income.placeholder', '每月税后收入')}
                aria-label={tf('repayment.income.aria', '手动月收入')}
              />
            </label>
            <button type="submit" className="primary repayment-income-save-button">
              {tf('repayment.income.save', '保存收入')}
            </button>
          </form>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          title={tf('repayment.upload.aria', '上传负债截图')}
          aria-label={tf('repayment.upload.aria', '上传负债截图')}
          accept="image/*"
          style={{ display: 'none' }}
          onChange={onExtractDebtFromScreenshot}
        />
        <div className="repayment-list-detail-layout">
          <div className="repayment-debt-list-panel">
            <div className="repayment-debt-list-header">
              <h3>
                {tf('repayment.list.title', '负债列表')}
                <span className="muted">({debts.length})</span>
              </h3>
              <div className="repayment-debt-list-actions">
                <button
                  type="button"
                  className="repayment-debt-list-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={extractLoading}
                  /* 按钮文案会切换成「识别中...」,aria-busy 让读屏器知道它正忙。 */
                  aria-busy={extractLoading}
                >
                  {extractLoading
                    ? tf('repayment.extract.running', '识别中…')
                    : tf('repayment.extract.action', '📷 识别')}
                </button>
                <button
                  type="button"
                  className="primary repayment-debt-list-btn"
                  onClick={() => {
                    const simpleDraft = readSimpleDebtDraft();
                    setEditingDebtId('');
                    setDebtEntryMode(simpleDraft ? 'simple' : 'standard');
                    setSimpleDueDate(simpleDraft?.dueDate || '');
                    setSimpleAmount(simpleDraft?.amount || '');
                    setDebtName(simpleDraft?.name || '');
                    setDebtBalance('');
                    setDebtBalanceManuallyEdited(false);
                    setDebtAnnualRate('');
                    setDebtMonths('');
                    setDebtTotalPeriods('');
                    setDebtPaidPeriods('');
                    setDebtLoanPrincipal('');
                    setDebtTotalRepayment('');
                    setDebtRepaymentDay('');
                    setDebtRepaymentMethod('minimum-payment');
                    setDebtRepaymentRecordMode('manual');
                    setDebtStatus('active');
                    setDebtFormError('');
                    setPrefillHint('');
                    setShowAddDebtModal(true);
                  }}
                  aria-haspopup="dialog"
                  aria-controls={showAddDebtModal ? 'repayment-debt-dialog' : undefined}
                >
                  {tf('repayment.add.action', '+ 新增')}
                </button>
              </div>
            </div>

            <div
              className="repayment-debt-list-tools"
              role="group"
              aria-label={tf('repayment.list.toolsAria', '负债筛选和排序')}
            >
              <label>
                <span>{tf('repayment.list.filter', '筛选')}</span>
                <select
                  value={debtFilter}
                  onChange={(event) => setDebtFilter(event.target.value as typeof debtFilter)}
                >
                  <option value="all">{tf('repayment.list.filterAll', '全部')}</option>
                  <option value="active">{tf('repayment.list.filterActive', '活跃负债')}</option>
                  <option value="missing">{tf('repayment.list.filterMissing', '待补信息')}</option>
                  <option value="inactive">
                    {tf('repayment.list.filterInactive', '已结清/关闭')}
                  </option>
                </select>
              </label>
              <label>
                <span>{tf('repayment.list.sort', '排序')}</span>
                <select
                  value={debtSort}
                  onChange={(event) => setDebtSort(event.target.value as typeof debtSort)}
                >
                  <option value="due">{tf('repayment.list.sortDue', '还款日')}</option>
                  <option value="balance">
                    {tf('repayment.detail.remainingPrincipal', '剩余本金')}
                  </option>
                  <option value="apr">APR</option>
                  <option value="payment">{tf('repayment.detail.paymentDue', '本期应还')}</option>
                  <option value="name">{tf('repayment.list.sortName', '名称')}</option>
                </select>
              </label>
            </div>

            {visibleRepaymentLedgerPreview.length === 0 ? (
              <div className="repayment-debt-list-empty">
                <span className="repayment-debt-list-empty-icon" aria-hidden>
                  📋
                </span>
                <p className="muted" style={{ margin: '4px 0 0 0' }}>
                  {tf('repayment.list.emptyTitle', '还没有负债记录')}
                </p>
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                  {tf('repayment.list.emptyDesc', '点击「新增」或「识别」开始')}
                </p>
              </div>
            ) : (
              <div
                className="repayment-debt-list"
                role="group"
                aria-label={tf('repayment.list.title', '负债列表')}
              >
                {visibleRepaymentLedgerPreview.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`repayment-debt-list-item${selectedDebtId === item.id ? ' is-selected' : ''}${item.iconUrl ? ' has-brand-icon' : ''}`}
                    aria-pressed={selectedDebtId === item.id}
                    onClick={() => setSelectedDebtId(item.id)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setDebtContextMenu({ id: item.id, x: event.clientX, y: event.clientY });
                    }}
                  >
                    <span className={`repayment-debt-status-dot tone-${item.statusTone}`} />
                    {item.iconUrl ? (
                      <img
                        className="repayment-debt-brand-icon"
                        src={item.iconUrl}
                        alt=""
                        aria-hidden="true"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    ) : null}
                    <div className="repayment-debt-list-item-main">
                      <strong>{item.name}</strong>
                      <span className="muted">
                        {item.isSimpleReminder ? (
                          `还款提醒 · ${item.simpleDueDate || tf('repayment.card.datePending', '日期待补')}`
                        ) : (
                          <>
                            {item.type === 'credit-card'
                              ? tf('repayment.type.creditCard', '信用卡')
                              : item.type === 'consumer-loan'
                                ? tf('repayment.type.consumerLoan', '消费贷')
                                : tf('repayment.type.loan', '贷款')}
                            {' · '}
                            {formatCurrencyFixed2(item.principal)}
                          </>
                        )}
                      </span>
                      <span className="repayment-debt-list-payment">
                        {item.isSimpleReminder
                          ? item.simpleAmount !== undefined
                            ? `${tf('repayment.card.thisDue', '本次待还')} ${formatCurrency(item.simpleAmount)}`
                            : tf('repayment.card.amountPending', '金额待补')
                          : `${tf('repayment.detail.paymentDue', '本期应还')} ${formatCurrency(item.minimumPayment)}`}
                      </span>
                    </div>
                    <span className={`repayment-debt-due-badge tone-${item.statusTone}`}>
                      {item.statusLabel}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {debtContextMenu ? (
              <div
                ref={debtContextMenuRef}
                className="repayment-debt-context-menu"
                style={{ left: debtContextMenu.x, top: debtContextMenu.y }}
                role="menu"
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    const item = debtsWithStatus.find((debt) => debt.id === debtContextMenu.id);
                    if (item) startEditingDebt(item);
                    setDebtContextMenu(null);
                  }}
                >
                  {tf('repayment.card.edit', '编辑')}
                </button>
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setSelectedDebtId(debtContextMenu.id);
                    const item = debtsWithStatus.find((debt) => debt.id === debtContextMenu.id);
                    if (item) startEditingDebt(item);
                    setDebtContextMenu(null);
                  }}
                >
                  {isSimpleRepaymentReminder(
                    debtsWithStatus.find((debt) => debt.id === debtContextMenu.id) as DebtItem
                  )
                    ? tf('repayment.card.editReminder', '编辑提醒时间')
                    : tf('repayment.card.setDueDate', '设置还款日')}
                </button>
                {!isSimpleRepaymentReminder(
                  debtsWithStatus.find((debt) => debt.id === debtContextMenu.id) as DebtItem
                ) ? (
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setSelectedDebtId(debtContextMenu.id);
                      setRepaymentDebtId(debtContextMenu.id);
                      setRepaymentAmount('');
                      setDebtContextMenu(null);
                      window.setTimeout(
                        () => document.getElementById('repayment-actual-amount')?.focus(),
                        0
                      );
                    }}
                  >
                    {tf('repayment.card.registerPayment', '登记还款')}
                  </button>
                ) : null}
                <button type="button" onClick={() => requestDebtSettlement(debtContextMenu.id)}>
                  {tf('repayment.card.settle', '结清')}
                </button>
                <button
                  type="button"
                  className="is-danger"
                  onClick={() => requestDebtDeletion(debtContextMenu.id)}
                >
                  {tf('repayment.card.delete', '删除')}
                </button>
              </div>
            ) : null}
          </div>

          <div className="repayment-debt-detail-panel">
            {selectedDebt && selectedDebtOriginal ? (
              <>
                <div className="repayment-debt-detail-header">
                  <div>
                    <div className="repayment-debt-detail-title">
                      {selectedDebtOriginal.iconUrl ? (
                        <img
                          className="repayment-debt-detail-brand-icon"
                          src={selectedDebtOriginal.iconUrl}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      ) : null}
                      <h3 style={{ margin: 0 }}>{selectedDebt.name}</h3>
                    </div>
                    <p className="muted" style={{ margin: '4px 0 0 0' }}>
                      {selectedDebt.isSimpleReminder
                        ? tf('repayment.card.reminder', '还款提醒')
                        : selectedDebt.type === 'credit-card'
                          ? tf('repayment.type.creditCard', '信用卡')
                          : selectedDebt.type === 'consumer-loan'
                            ? tf('repayment.type.consumerLoan', '消费贷')
                            : tf('repayment.type.loan', '贷款')}
                      {' · '}
                      {selectedDebt.lifecycleStatusLabel}
                      {Number.isFinite(selectedDebt.dueInDays)
                        ? ` · ${selectedDebt.statusLabel}`
                        : ''}
                    </p>
                  </div>
                  <div className="repayment-debt-detail-actions">
                    <button type="button" onClick={() => startEditingDebt(selectedDebtOriginal)}>
                      {tf('repayment.card.editInline', '✏️ 编辑')}
                    </button>
                    {(['active', 'settled', 'closed', 'paused'] as DebtLifecycleStatus[])
                      .filter((s) => s !== selectedDebt.lifecycleStatus)
                      .map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() =>
                            s === 'settled'
                              ? requestDebtSettlement(selectedDebtId)
                              : updateDebt(selectedDebtId, { ...selectedDebtOriginal, status: s })
                          }
                        >
                          {s === 'active'
                            ? tf('repayment.card.restore', '恢复')
                            : s === 'settled'
                              ? tf('repayment.card.settle', '结清')
                              : s === 'closed'
                                ? tf('repayment.card.close', '关闭')
                                : tf('repayment.card.pause', '暂缓')}
                        </button>
                      ))}
                    <button type="button" onClick={() => requestDebtDeletion(selectedDebtId)}>
                      {tf('repayment.card.deleteInline', '🗑 删除')}
                    </button>
                  </div>
                </div>

                {selectedDebt.isSimpleReminder ? (
                  <div className="repayment-debt-detail-metrics repayment-debt-detail-metrics-core">
                    <div className="repayment-debt-metric">
                      <span className="repayment-debt-metric-label">
                        {tf('repayment.detail.dueDate', '还款日期')}
                      </span>
                      <span className="repayment-debt-metric-value">
                        {selectedDebt.simpleDueDate || tf('repayment.detail.pending', '待补充')}
                      </span>
                    </div>
                    <div className="repayment-debt-metric">
                      <span className="repayment-debt-metric-label">
                        {tf('repayment.detail.amount', '金额')}
                      </span>
                      <span className="repayment-debt-metric-value">
                        {selectedDebt.simpleAmount !== undefined
                          ? formatCurrencyFixed2(selectedDebt.simpleAmount)
                          : tf('repayment.detail.pending', '待补充')}
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="repayment-debt-detail-metrics repayment-debt-detail-metrics-core">
                      <div className="repayment-debt-metric">
                        <span className="repayment-debt-metric-label">
                          {tf('repayment.detail.remainingPrincipal', '剩余本金')}
                        </span>
                        <span className="repayment-debt-metric-value">
                          {formatCurrencyFixed2(selectedDebt.principal)}
                        </span>
                      </div>
                      <div className="repayment-debt-metric">
                        <span className="repayment-debt-metric-label">
                          {isFixedInstallmentLoan(selectedDebt)
                            ? tf('repayment.detail.paymentDue', '本期应还')
                            : tf('repayment.detail.minimumPayment', '最低还款')}
                        </span>
                        <span className="repayment-debt-metric-value">
                          {formatCurrencyFixed2(selectedDebt.minimumPayment)}
                        </span>
                      </div>
                      <div className="repayment-debt-metric">
                        <span className="repayment-debt-metric-label">
                          {tf('repayment.detail.apr', '年化利率（APR）')}
                        </span>
                        <span className="repayment-debt-metric-value">
                          {selectedDebt.apr > 0
                            ? `${selectedDebt.apr.toFixed(2)}%`
                            : tf('repayment.detail.pending', '待补充')}
                        </span>
                        {selectedDebt.apr > 0 ? (
                          <span className="repayment-debt-rate-rank">
                            {annualRateRankings.get(selectedDebtId)
                              ? tf('repayment.chart.annualRank', '年化排名 第 {rank} / {total}')
                                  .replace(
                                    '{rank}',
                                    String(annualRateRankings.get(selectedDebtId)?.rank)
                                  )
                                  .replace(
                                    '{total}',
                                    String(annualRateRankings.get(selectedDebtId)?.total)
                                  )
                              : '当前状态不参与排名'}
                            {annualRateRankings.get(selectedDebtId)?.rateSource === 'inferred'
                              ? tf('repayment.chart.rateSourceInferred', ' · 按合同金额推算')
                              : ''}
                          </span>
                        ) : null}
                      </div>
                      {!isFixedInstallmentLoan(selectedDebt) ? (
                        <div className="repayment-debt-metric">
                          <span className="repayment-debt-metric-label">
                            {tf('repayment.chart.estimatedMonthly', '预计月供')}
                          </span>
                          <span className="repayment-debt-metric-value">
                            {formatCurrencyFixed2(selectedDebt.estimatedMonthlyPayment)}
                          </span>
                        </div>
                      ) : (
                        <div className="repayment-debt-metric">
                          <span className="repayment-debt-metric-label">
                            {tf('repayment.cost.remainingTerms', '剩余期数')}
                          </span>
                          <span className="repayment-debt-metric-value">
                            {selectedDebt.remainingMonths && selectedDebt.remainingMonths > 0
                              ? `${selectedDebt.remainingMonths} 期`
                              : selectedDebt.totalPeriods
                                ? `${Math.max(0, selectedDebt.totalPeriods - (selectedDebt.paidPeriods || 0))} 期`
                                : tf('repayment.detail.pending', '待补充')}
                          </span>
                        </div>
                      )}
                      <div className="repayment-debt-metric">
                        <span className="repayment-debt-metric-label">
                          {tf('repayment.list.sortDue', '还款日')}
                        </span>
                        <span className="repayment-debt-metric-value">
                          {formatRepaymentDay(selectedDebt.repaymentDay, i18n.language, tf)}
                        </span>
                      </div>
                    </div>

                    <section
                      className="repayment-debt-trend"
                      aria-label={`${selectedDebt.name}${tf('repayment.chart.trendAriaSuffix', '还款走势')}`}
                    >
                      <div className="repayment-debt-trend-header">
                        <div>
                          <strong>{tf('repayment.chart.futureTrend', '未来还款走势')}</strong>
                          <span>
                            {selectedDebtPressurePoints.length > 0
                              ? tf('repayment.chart.futurePeriods', '未来 {count} 期').replace(
                                  '{count}',
                                  String(selectedDebtPressurePoints.length)
                                )
                              : tf('repayment.chart.trendEmpty', '补齐期数或逐期计划后显示走势')}
                          </span>
                        </div>
                        {selectedDebtPressurePoints.length > 0 ? (
                          <span className="repayment-debt-trend-next">
                            {tf('repayment.chart.firstPeriodAmount', '首期')}{' '}
                            {formatCurrencyFixed2(selectedDebtPressurePoints[0]?.amount ?? 0)}
                          </span>
                        ) : null}
                      </div>
                      <DebtPressureChart
                        points={selectedDebtPressurePoints}
                        ariaLabel={`${selectedDebt.name}${tf('repayment.chart.trendAriaSuffix', '还款走势')}`}
                        compact
                      />
                    </section>

                    <details
                      className="repayment-debt-more-details"
                      open={repaymentCollapseState.debtMoreDetailsOpenById[selectedDebtId] === true}
                      onToggle={(event) => {
                        const isOpen = event.currentTarget.open;
                        setRepaymentCollapseState((current) => ({
                          ...current,
                          debtMoreDetailsOpenById: {
                            ...current.debtMoreDetailsOpenById,
                            [selectedDebtId]: isOpen
                          }
                        }));
                      }}
                    >
                      <summary>{tf('repayment.chart.moreDetails', '更多详情')} </summary>
                      <div className="repayment-debt-detail-metrics repayment-debt-detail-metrics-secondary">
                        <div className="repayment-debt-metric">
                          <span className="repayment-debt-metric-label">
                            {tf('repayment.cost.monthlyRate', '月利率')}
                          </span>
                          <span className="repayment-debt-metric-value">
                            {selectedDebt.monthlyRate > 0
                              ? `${selectedDebt.monthlyRate.toFixed(3)}%`
                              : '—'}
                          </span>
                        </div>
                        <div className="repayment-debt-metric">
                          <span className="repayment-debt-metric-label">
                            {tf('repayment.cost.dailyRate', '日利率')}
                          </span>
                          <span className="repayment-debt-metric-value">
                            {selectedDebt.dailyRate > 0
                              ? `${selectedDebt.dailyRate.toFixed(4)}%`
                              : '—'}
                          </span>
                        </div>
                        <div className="repayment-debt-metric">
                          <span className="repayment-debt-metric-label">
                            {tf('repayment.cost.remainingInterest', '剩余利息')}
                          </span>
                          <span className="repayment-debt-metric-value">
                            {selectedDebt.remainingInterestCost !== null
                              ? formatCurrencyFixed2(selectedDebt.remainingInterestCost)
                              : tf('repayment.detail.pending', '待补充')}
                          </span>
                        </div>
                        <div className="repayment-debt-metric">
                          <span className="repayment-debt-metric-label">
                            {tf('repayment.cost.remainingTotalCost', '剩余总成本')}
                          </span>
                          <span className="repayment-debt-metric-value">
                            {selectedDebt.remainingTotalCost !== null
                              ? formatCurrencyFixed2(selectedDebt.remainingTotalCost)
                              : tf('repayment.detail.pending', '待补充')}
                          </span>
                        </div>
                        <div className="repayment-debt-metric">
                          <span className="repayment-debt-metric-label">
                            {tf('repayment.form.paymentMethod', '还款方式')}
                          </span>
                          <span className="repayment-debt-metric-value">
                            {getDebtPaymentMethodLabel(selectedDebt, tf)}
                          </span>
                        </div>
                        <div className="repayment-debt-metric">
                          <span className="repayment-debt-metric-label">
                            {tf('repayment.form.recordMode', '记录方式')}
                          </span>
                          <span className="repayment-debt-metric-value">
                            {tf(
                              REPAYMENT_RECORD_MODE_KEYS[selectedDebt.repaymentRecordMode],
                              REPAYMENT_RECORD_MODE_LABELS[selectedDebt.repaymentRecordMode]
                            )}
                          </span>
                        </div>
                        <div className="repayment-debt-metric">
                          <span className="repayment-debt-metric-label">
                            {tf('repayment.cost.terms', '期数')}
                          </span>
                          <span className="repayment-debt-metric-value">
                            {selectedDebt.totalPeriods
                              ? `${selectedDebt.paidPeriods || 0}/${selectedDebt.totalPeriods}`
                              : selectedDebt.remainingMonths
                                ? `剩余 ${selectedDebt.remainingMonths} 期`
                                : '--'}
                          </span>
                        </div>
                      </div>
                    </details>
                  </>
                )}

                {selectedDebt.missingFields.length > 0 ? (
                  <p className="muted" style={{ margin: '8px 0 0 0' }}>
                    待补字段：{selectedDebt.missingFields.join('、')}
                  </p>
                ) : null}

                {!selectedDebt.isSimpleReminder ? (
                  <div className="repayment-debt-detail-repay">
                    <div className="repayment-record-heading">
                      <div>
                        <h4>{tf('repayment.record.heading', '登记本期还款')}</h4>
                      </div>
                      <button
                        type="button"
                        className="repayment-plan-fill-button repayment-record-icon-button"
                        aria-label={tf('repayment.record.fillPlanned', '带入计划金额')}
                        onClick={() => {
                          setRepaymentAmount(String(selectedDebt.minimumPayment || ''));
                          clearRepaymentRecordError();
                        }}
                        disabled={!selectedDebtOriginal || selectedDebt.minimumPayment <= 0}
                      >
                        <span aria-hidden="true">↓</span>
                        <span className="repayment-record-button-label">
                          {tf('repayment.record.fillPlanned', '带入计划金额')}
                        </span>
                      </button>
                    </div>
                    <form onSubmit={onAddRepaymentRecord} className="repayment-record-form">
                      <div className="repayment-record-primary-fields">
                        <RepaymentUnitInput
                          id="repayment-actual-amount"
                          value={repaymentAmount}
                          onChange={(value) => {
                            setRepaymentAmount(value);
                            clearRepaymentRecordError();
                          }}
                          unit="¥"
                          min={0}
                          step="0.01"
                          placeholder={tf('repayment.form.actualAmountAria', '实际还款金额')}
                          ariaLabel={tf('repayment.form.actualAmountAria', '实际还款金额')}
                          ariaInvalid={repaymentRecordErrorField === 'amount'}
                          ariaDescribedBy={
                            repaymentRecordErrorField === 'amount'
                              ? REPAYMENT_RECORD_ERROR_ID
                              : undefined
                          }
                        />
                        <DatePicker
                          id="repayment-paid-at"
                          className="finance-debt-form-control"
                          value={repaymentPaidAt}
                          onChange={(value) => {
                            setRepaymentPaidAt(value);
                            clearRepaymentRecordError();
                          }}
                          aria-label={tf('repayment.record.dateAria', '实际还款日期')}
                          ariaInvalid={repaymentRecordErrorField === 'date'}
                          ariaDescribedBy={
                            repaymentRecordErrorField === 'date'
                              ? REPAYMENT_RECORD_ERROR_ID
                              : undefined
                          }
                        />
                        <button
                          type="button"
                          className="repayment-today-button repayment-record-icon-button"
                          aria-label={tf('repayment.record.todayAria', '设为今天')}
                          onClick={() => {
                            setRepaymentPaidAt(todayLocalDateKey());
                            clearRepaymentRecordError();
                          }}
                        >
                          <span aria-hidden="true">●</span>
                          <span className="repayment-record-button-label">
                            {tf('repayment.record.today', '今天')}
                          </span>
                        </button>
                      </div>
                      <div className="repayment-record-secondary-fields">
                        <select
                          className="finance-debt-form-control"
                          value={repaymentRecordModeInput}
                          onChange={(event) => {
                            setRepaymentRecordModeInput(
                              event.target.value as DebtRepaymentRecordMode
                            );
                            clearRepaymentRecordError();
                          }}
                          aria-label={tf('repayment.record.modeAria', '还款记录方式')}
                        >
                          <option value="manual">
                            {tf('repayment.record.modeManual', '手动登记')}
                          </option>
                          <option value="transaction-match">
                            {tf('repayment.record.modeMatch', '交易匹配')}
                          </option>
                          <option value="auto-debit">
                            {tf('repayment.record.modeAuto', '自动扣款')}
                          </option>
                        </select>
                        <input
                          className="finance-debt-form-control"
                          value={repaymentNote}
                          onChange={(event) => {
                            setRepaymentNote(event.target.value);
                            clearRepaymentRecordError();
                          }}
                          placeholder={tf('repayment.record.notePlaceholder', '备注（可选）')}
                          aria-label={tf('repayment.noteAria', '备注')}
                        />
                        <button
                          type="submit"
                          className="primary repayment-record-submit"
                          disabled={!selectedDebtOriginal}
                        >
                          {tf('repayment.record.submit', '记录还款')}
                        </button>
                      </div>
                    </form>
                    {repaymentRecordError ? (
                      <p
                        id={REPAYMENT_RECORD_ERROR_ID}
                        className="muted finance-debt-form-error"
                        role="alert"
                      >
                        {repaymentRecordError}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {!selectedDebt.isSimpleReminder ? (
                  <div className="repayment-debt-detail-records">
                    <h4 style={{ margin: '0 0 8px 0' }}>
                      {tf('repayment.record.headingWithCount', '📜 还款记录')} (
                      {selectedDebtRecords.length})
                    </h4>
                    {selectedDebtRecords.length === 0 ? (
                      <p className="muted">
                        {tf('repayment.record.empty', '还没有还款记录，先登记一笔。')}
                      </p>
                    ) : (
                      <div className="finance-debt-recent-list">
                        {selectedDebtRecords.map((item) => (
                          <div key={item.id} className="finance-debt-item">
                            <div>
                              <strong>{formatCurrency(item.amount)}</strong>
                              <p className="muted" style={{ margin: 0 }}>
                                {formatDate(item.paidAt)} ·{' '}
                                {tf(
                                  REPAYMENT_RECORD_MODE_KEYS[item.recordMode],
                                  REPAYMENT_RECORD_MODE_LABELS[item.recordMode]
                                )}
                              </p>
                              {item.note ? (
                                <p className="muted" style={{ margin: '4px 0 0 0' }}>
                                  {tf('repayment.record.notePrefix', '备注:')} {item.note}
                                </p>
                              ) : null}
                            </div>
                            <button type="button" onClick={() => removeRepaymentRecord(item.id)}>
                              {tf('repayment.card.delete', '删除')}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="repayment-debt-detail-empty">
                <span className="repayment-debt-detail-empty-icon" aria-hidden>
                  📋
                </span>
                <p className="muted">
                  {tf('repayment.detail.selectPrompt', '从左侧列表选择一笔负债查看详情')}
                </p>
              </div>
            )}
          </div>
        </div>

        <section className="repayment-ai-section">
          <div className="repayment-ai-header">
            <div>
              <span className="repayment-ai-eyebrow">{tf('repayment.ai.eyebrow', '智能策略')}</span>
              <h3>{tf('repayment.ai.title', '🤖 AI 还款策略')}</h3>
            </div>
            <button type="button" onClick={onGenerateRepaymentAdvice} disabled={repaymentLoading}>
              {repaymentLoading
                ? tf('repayment.ai.generating', '生成中…')
                : repaymentAdvice
                  ? tf('repayment.ai.updateAdvice', '更新建议')
                  : tf('repayment.ai.generateAdvice', '生成建议')}
            </button>
          </div>

          <div
            className="repayment-ai-summary"
            aria-label={tf('repayment.ai.summaryTitle', 'AI 还款策略摘要')}
          >
            <div className="repayment-ai-summary-item">
              <span>{tf('repayment.ai.priorityHeading', '优先处理')}</span>
              <strong>
                {strategyReadiness.isReady
                  ? repaymentPriority[0]?.name || tf('repayment.ai.noDebts', '暂无负债')
                  : tf('repayment.ai.fillDetailsFirst', '先补齐资料')}
              </strong>
              <small>
                {!strategyReadiness.isReady
                  ? strategyReadiness.missing.slice(0, 2).join(' · ')
                  : repaymentPriority[0]
                    ? `APR ${repaymentPriority[0].annualRate.toFixed(1)}% · ¥${repaymentPriority[0].balance.toFixed(0)}`
                    : tf('repayment.ai.autoSortHint', '录入负债后自动排序')}
              </small>
            </div>
            <div className={`repayment-ai-summary-item tone-${pressureLevel.tone}`}>
              <span>{tf('repayment.ai.burdenHeading', '月供压力')}</span>
              <strong>{(debtSummary.pressureRatio * 100).toFixed(1)}%</strong>
              <small>
                {tf(pressureLevel.labelKey, pressureLevel.label)} ·{' '}
                {tf('repayment.ai.debtToIncome', '负债/年收入')}{' '}
                {(debtToIncomeRatio * 100).toFixed(1)}%
              </small>
            </div>
            <div className="repayment-ai-summary-item">
              <span>{tf('repayment.ai.planHeading', '推荐方案')}</span>
              <strong>
                {strategyReadiness.isReady && simulatorResult.best
                  ? REPAYMENT_STRATEGY_LABELS[simulatorResult.best.strategy].split('（')[0]
                  : tf('repayment.ai.notEstimated', '暂不测算')}
              </strong>
              <small>
                {strategyReadiness.isReady && simulatorResult.best
                  ? `少 ${simulatorResult.best.savedMonths} 个月 · 省 ¥${simulatorResult.best.savedInterest.toFixed(0)}`
                  : tf('repayment.ai.completeThenCompare', '年化利率、还款日和期供完整后再比较')}
              </small>
            </div>
            <label className="repayment-ai-extra" htmlFor="simulator-extra">
              <span>{tf('repayment.ai.extraHeading', '每月多还')}</span>
              <div className="repayment-ai-extra-input">
                <span>¥</span>
                <input
                  id="simulator-extra"
                  type="number"
                  min={0}
                  step="1"
                  value={simulatorExtraPayment}
                  onChange={(event) => setSimulatorExtraPayment(event.target.value)}
                  disabled={!strategyReadiness.isReady}
                />
              </div>
            </label>
          </div>

          {repaymentCacheHint ? (
            <p className="muted repayment-ai-hint">{repaymentCacheHint}</p>
          ) : null}

          <details
            className="repayment-ai-details"
            open={repaymentCollapseState.aiDetailsOpen}
            onToggle={(event) => {
              const isOpen = event.currentTarget.open;
              setRepaymentCollapseState((current) => ({
                ...current,
                aiDetailsOpen: isOpen
              }));
            }}
          >
            <summary>
              <span>{tf('repayment.ai.viewFullAnalysis', '查看完整分析')}</span>
            </summary>
            <div className="repayment-ai-details-body">
              <section className="repayment-ai-detail-block">
                <h4>{tf('repayment.ai.recommendedOrder', '推荐还款优先级')}</h4>
                {!strategyReadiness.isReady ? (
                  <p className="muted">
                    {tf(
                      'repayment.ai.priorityNeedsDetails',
                      '当前不使用默认利率推断优先级。请先补齐 {p0}。'
                    ).replace('{p0}', strategyReadiness.missing.join('；'))}
                  </p>
                ) : repaymentPriority.length === 0 ? (
                  <p className="muted">
                    {tf('repayment.ai.createDebtFirst', '请先创建至少一笔负债。')}
                  </p>
                ) : (
                  <ol className="repayment-ai-priority-list">
                    {repaymentPriority.map((item) => (
                      <li key={item.id}>
                        <strong>{item.name}</strong>
                        <span>
                          APR {item.annualRate.toFixed(1)}% · 余额{' '}
                          {formatCurrencyFixed2(item.balance)} · 最低
                          {formatCurrencyFixed2(item.minimumPayment)}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section className="repayment-ai-detail-block">
                <h4>{tf('repayment.ai.comparisonHeading', '策略对比')}</h4>
                {!strategyReadiness.isReady ? (
                  <p className="muted">
                    {tf('repayment.ai.incompleteNote', '资料不完整，暂不展示可能误导的节省金额。')}
                  </p>
                ) : (
                  <div className="repayment-ai-comparison">
                    {simulatorResult.strategyComparison.map((result) => (
                      <div key={result.strategy}>
                        <strong>{REPAYMENT_STRATEGY_LABELS[result.strategy]}</strong>
                        <span>加速后 {result.accelerated.months} 个月</span>
                        <span>
                          省 {result.savedMonths} 个月 /{' '}
                          {formatCurrencyFixed2(result.savedInterest)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="repayment-ai-detail-block">
                <h4>{tf('repayment.ai.riskHeading', '风险标签与解释')}</h4>
                {debtRiskTags.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>
                    {tf(
                      'repayment.ai.riskNone',
                      '当前未发现明显的高利率、到期集中或已还流水缺口。'
                    )}
                  </p>
                ) : (
                  <div className="finance-risk-tag-grid">
                    {debtRiskTags.map((tag) => (
                      <div
                        key={tag.id}
                        className={`finance-risk-tag-card finance-risk-tag-${tag.tone}`}
                      >
                        <div className="finance-risk-tag-head">
                          <strong>{tag.label}</strong>
                          <span>
                            {tag.dimension === 'rate'
                              ? tf('repayment.ai.chipInterest', '利率')
                              : tag.dimension === 'schedule'
                                ? tf('repayment.ai.chipPlan', '计划')
                                : tag.dimension === 'actual'
                                  ? tf('repayment.ai.chipHistory', '流水')
                                  : tf('repayment.ai.chipDetails', '资料')}
                          </span>
                        </div>
                        <p className="muted" style={{ margin: '8px 0 0' }}>
                          {tag.explanation}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="repayment-ai-detail-block">
                <h4>{tf('repayment.ai.auditHeading', '严谨性审计提醒')}</h4>
                {repaymentAuditItems.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>
                    {tf('repayment.ai.auditOk', '当前负债条目已具备基础的还款日期与计算依据字段。')}
                  </p>
                ) : (
                  <ul className="finance-audit-list">
                    {repaymentAuditItems.map((item) => (
                      <li key={item.id} className={`finance-audit-item finance-audit-${item.tone}`}>
                        {item.text}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="repayment-ai-detail-block">
                <h4>{tf('repayment.ai.planHistoryHeading', '还款计划与已还流水')}</h4>
                {repaymentContextSnapshots.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>
                    {tf('repayment.ai.enterDebtFirst', '请先录入至少一笔负债。')}
                  </p>
                ) : (
                  <div className="finance-risk-tag-grid">
                    {repaymentContextSnapshots.slice(0, 6).map((item) => (
                      <div
                        key={item.debtId}
                        className="finance-risk-tag-card finance-risk-tag-info"
                      >
                        <div className="finance-risk-tag-head">
                          <strong>{item.debtName}</strong>
                          <span>{tf('repayment.ai.reserved', '3.4 预留')}</span>
                        </div>
                        <p className="muted" style={{ margin: '8px 0 0' }}>
                          计划还款日：{item.plannedRepaymentDay || '--'} 日
                        </p>
                        <p className="muted" style={{ margin: '4px 0 0' }}>
                          已发生还款：{item.actualRepaymentCount} 笔
                          {item.latestActualRepaymentAt
                            ? ` · 最近一次 ${item.latestActualRepaymentAt}`
                            : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="repayment-ai-detail-block">
                <h4>{tf('repayment.ai.dueReminderHeading', '到期提醒')}</h4>
                {repaymentLedgerPreview.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>
                    {tf('repayment.ai.createRecordFirst', '请先在负债列表中创建至少一条记录。')}
                  </p>
                ) : (
                  <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                    {repaymentLedgerPreview.slice(0, 5).map((item) => (
                      <li key={item.id}>
                        {item.isSimpleReminder ? (
                          <>
                            {item.name}：
                            {item.simpleDueDate || tf('repayment.ai.datePending', '日期待补充')}，
                            {Number.isFinite(item.dueInDays)
                              ? item.dueInDays < 0
                                ? `已逾期 ${Math.abs(item.dueInDays)} 天`
                                : item.dueInDays === 0
                                  ? tf('repayment.ai.dueTodayAction', '今天待处理')
                                  : `${item.dueInDays} 天后待处理`
                              : tf('repayment.ai.dueDateMissing', '待补还款日期')}
                            （
                            {item.simpleAmount !== undefined
                              ? formatCurrencyFixed2(item.simpleAmount)
                              : tf('repayment.ai.amountPending', '金额待补充')}
                            ）
                          </>
                        ) : (
                          <>
                            {item.name}：还款日 {item.repaymentDay || '--'} 日，
                            {Number.isFinite(item.dueInDays)
                              ? item.dueInDays === 0
                                ? tf('repayment.ai.dueToday', '今天到期')
                                : `${item.dueInDays} 天后到期`
                              : tf('repayment.ai.repaymentDayMissing', '待补还款日')}
                            （最低 {formatCurrencyFixed2(item.minimumPayment)}）
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {repaymentAdvice ? (
                <>
                  <p className="finance-generate-done">
                    {tf('repayment.ai.adviceReady', '✅ AI建议已生成，可继续调整参数后重新生成。')}
                  </p>
                  <div className="finance-ai-result">{renderAiStructuredText(repaymentAdvice)}</div>
                </>
              ) : (
                <p className="muted" style={{ marginBottom: 0 }}>
                  {tf('repayment.ai.adviceEmpty', '还没有策略建议，点击“生成 AI 还款建议”继续。')}
                </p>
              )}
              {repaymentReasoning ? (
                <details
                  style={{ marginTop: 10 }}
                  open={repaymentCollapseState.reasoningOpen}
                  onToggle={(event) => {
                    const isOpen = event.currentTarget.open;
                    setRepaymentCollapseState((current) => ({
                      ...current,
                      reasoningOpen: isOpen
                    }));
                  }}
                >
                  <summary style={{ cursor: 'pointer' }}>
                    {tf('repayment.ai.viewReasoning', '查看模型思考摘要')}
                  </summary>
                  <div className="finance-ai-result">
                    {renderAiStructuredText(repaymentReasoning)}
                  </div>
                </details>
              ) : null}
            </div>
          </details>
        </section>

        {showAddDebtModal ? (
          <div
            className="dialog-overlay"
            onClick={(event) => {
              if (event.target === event.currentTarget) setShowAddDebtModal(false);
            }}
          >
            <div
              ref={debtModalRef}
              id="repayment-debt-dialog"
              className="dialog repayment-debt-modal"
              role="dialog"
              aria-modal="true"
              aria-label={
                editingDebtId
                  ? tf('repayment.form.editTitle', '编辑负债')
                  : tf('repayment.form.addTitle', '新增负债')
              }
            >
              <div className="dialog-header">
                <span>
                  {editingDebtId
                    ? tf('repayment.form.editTitle', '编辑负债')
                    : tf('repayment.form.addTitle', '新增负债')}
                </span>
                <button
                  type="button"
                  className="repayment-modal-close"
                  onClick={() => setShowAddDebtModal(false)}
                  aria-label={tf('repayment.card.close', '关闭')}
                >
                  ✕
                </button>
              </div>
              <div className="dialog-body">
                {!editingDebtId || debtEntryMode === 'simple' ? (
                  <div
                    className="debt-entry-mode-switch"
                    role="tablist"
                    aria-label={tf('repayment.form.modeAria', '录入方式')}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={debtEntryMode === 'simple'}
                      tabIndex={debtEntryModeTabs.tabIndexFor('simple')}
                      className={debtEntryMode === 'simple' ? 'is-active' : ''}
                      onKeyDown={(event) => debtEntryModeTabs.onTabKeyDown(event, 'simple')}
                      onClick={() => selectDebtEntryMode('simple')}
                    >
                      {tf('repayment.form.modeSimple', '简单录入')}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={debtEntryMode === 'standard'}
                      tabIndex={debtEntryModeTabs.tabIndexFor('standard')}
                      className={debtEntryMode === 'standard' ? 'is-active' : ''}
                      onKeyDown={(event) => debtEntryModeTabs.onTabKeyDown(event, 'standard')}
                      onClick={() => selectDebtEntryMode('standard')}
                    >
                      {tf('repayment.form.modeFull', '完整录入')}
                    </button>
                  </div>
                ) : null}

                {!editingDebtId && debtEntryMode === 'standard' ? (
                  <section
                    className="repayment-debt-presets"
                    aria-label={tf('repayment.form.presetsAria', '常用贷款模板')}
                  >
                    <div className="repayment-debt-presets-heading">
                      <strong>{tf('repayment.form.presetsTitle', '常用贷款')}</strong>
                    </div>
                    <div className="repayment-debt-preset-list">
                      {DEBT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          className="repayment-debt-preset"
                          onClick={() => applyDebtPreset(preset)}
                          aria-label={`使用${preset.name}模板`}
                        >
                          <span className="repayment-debt-preset-icon" aria-hidden="true">
                            {preset.iconUrl ? (
                              <img
                                src={preset.iconUrl}
                                alt=""
                                loading="lazy"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              preset.mark
                            )}
                          </span>
                          <span className="repayment-debt-preset-copy">
                            <strong>{preset.name}</strong>
                            <small>{tf(preset.descriptionKey, '贷款模板 · 按账单补充参数')}</small>
                          </span>
                          <span className="repayment-debt-preset-arrow" aria-hidden="true">
                            →
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}

                {debtEntryMode === 'standard' ? (
                  <>
                    <div className="finance-debt-dual-entry">
                      <button
                        type="button"
                        className="finance-debt-entry-action button-with-icon"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={extractLoading}
                      >
                        <img src={IMAGE_ICON_URL} alt="" aria-hidden="true" />
                        {extractLoading
                          ? tf('repayment.form.extracting', '正在识别…')
                          : extractSuccess
                            ? tf('repayment.form.extracted', '识别完成')
                            : tf('repayment.form.uploadRecognize', '上传账单自动识别')}
                      </button>
                    </div>

                    {debtImagePreview ? (
                      <img
                        src={debtImagePreview}
                        alt={tf('repayment.form.imagePreviewAlt', '负债截图预览')}
                        style={{
                          marginTop: 10,
                          maxWidth: 260,
                          borderRadius: 8,
                          border: '1px solid var(--color-border-light)',
                          boxShadow:
                            '0 6px 16px color-mix(in srgb, var(--color-text) 8%, transparent)'
                        }}
                      />
                    ) : null}

                    {prefillHint ? (
                      <div className="finance-prefill-hint" role="status">
                        {prefillHint}
                      </div>
                    ) : null}

                    <form onSubmit={onAddDebt} className="debt-form-line">
                      <div className="debt-form-core">
                        <label className="debt-form-field">
                          <span className="debt-form-field-label">
                            {tf('repayment.list.sortName', '名称')}
                          </span>
                          <input
                            className="debt-form-input"
                            value={debtName}
                            onChange={(event) => {
                              setDebtName(event.target.value);
                              setDebtFormError('');
                            }}
                            placeholder={tf('repayment.form.namePlaceholder', '招商信用卡')}
                            aria-label={tf('repayment.form.nameAria', '负债名称')}
                            {...debtErrorProps('name')}
                          />
                        </label>
                        <label className="debt-form-field">
                          <span className="debt-form-field-label">
                            {tf('repayment.form.type', '类型')}
                          </span>
                          <select
                            className="debt-form-input"
                            value={debtType}
                            onChange={(event) => setDebtType(event.target.value as DebtType)}
                            aria-label={tf('repayment.form.typeAria', '负债类型')}
                          >
                            <option value="credit-card">
                              {tf('repayment.form.typeCredit', '信用类负债')}
                            </option>
                            <option value="consumer-loan">
                              {tf('repayment.form.typeConsumer', '消费/信用分期')}
                            </option>
                            <option value="loan">{tf('repayment.type.loan', '贷款')}</option>
                          </select>
                        </label>
                        <label className="debt-form-field">
                          <span className="debt-form-field-label">
                            {tf('repayment.detail.remainingPrincipal', '剩余本金')}
                          </span>
                          <span className="debt-form-money">
                            <span className="debt-form-money-unit">¥</span>
                            <input
                              className="debt-form-input debt-form-input-money"
                              type="number"
                              min={0}
                              step="0.01"
                              inputMode="decimal"
                              value={debtBalance}
                              onChange={(event) => {
                                const nextValue = normalizeDebtAmountInput(event.target.value);
                                setDebtBalanceManuallyEdited(nextValue.trim().length > 0);
                                setDebtBalance(nextValue);
                                setDebtFormError('');
                              }}
                              placeholder={tf('repayment.form.balancePlaceholder', '输入剩余本金')}
                              aria-label={tf('repayment.detail.remainingPrincipal', '剩余本金')}
                              {...debtErrorProps('balance')}
                            />
                          </span>
                          {calculatedRemainingPrincipal !== null ? (
                            <span className="debt-form-auto-hint">
                              {tf('repayment.form.estimatedPrefix', '已自动估算：')}¥
                              {calculatedRemainingPrincipal.toFixed(2)}
                              {debtBalanceManuallyEdited
                                ? `（${tf('repayment.form.manualAmountKept', '已保留手动填写金额')}）`
                                : ''}
                            </span>
                          ) : null}
                        </label>
                      </div>

                      {isLoanType ? (
                        <section className="debt-plan-mode">
                          <div className="debt-plan-mode-copy">
                            <strong>{tf('repayment.form.planMode', '还款计划方式')}</strong>
                          </div>
                          <div
                            className="debt-plan-mode-switch"
                            role="tablist"
                            aria-label={tf('repayment.form.planMode', '还款计划方式')}
                          >
                            <button
                              type="button"
                              role="tab"
                              aria-selected={debtPlanMode === 'structured'}
                              tabIndex={debtPlanModeTabs.tabIndexFor('structured')}
                              className={`debt-plan-mode-option ${debtPlanMode === 'structured' ? 'is-active' : ''}`}
                              onKeyDown={(event) =>
                                debtPlanModeTabs.onTabKeyDown(event, 'structured')
                              }
                              onClick={() => selectDebtPlanMode('structured')}
                            >
                              {tf('repayment.form.planStructured', '按总期数')}
                            </button>
                            <button
                              type="button"
                              role="tab"
                              aria-selected={debtPlanMode === 'manual'}
                              tabIndex={debtPlanModeTabs.tabIndexFor('manual')}
                              className={`debt-plan-mode-option ${debtPlanMode === 'manual' ? 'is-active' : ''}`}
                              onKeyDown={(event) => debtPlanModeTabs.onTabKeyDown(event, 'manual')}
                              onClick={() => selectDebtPlanMode('manual')}
                            >
                              {tf('repayment.form.planManual', '手动逐期')}
                            </button>
                          </div>
                        </section>
                      ) : null}

                      <div className="debt-form-fields debt-form-fields--conditional">
                        <details
                          className="debt-form-extra"
                          open={repaymentCollapseState.debtFormMoreSettingsOpen}
                          onToggle={(event) => {
                            const isOpen = event.currentTarget.open;
                            setRepaymentCollapseState((current) => ({
                              ...current,
                              debtFormMoreSettingsOpen: isOpen
                            }));
                          }}
                        >
                          <summary>{tf('repayment.form.moreSettings', '更多设置')}</summary>
                          <div className="debt-form-extra-grid">
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.list.sortDue', '还款日')}
                              </span>
                              <span className="debt-form-money">
                                <input
                                  className="debt-form-input debt-form-input-money"
                                  type="number"
                                  min={1}
                                  max={31}
                                  value={debtRepaymentDay}
                                  onChange={(event) => {
                                    setDebtRepaymentDay(event.target.value);
                                    setDebtFormError('');
                                  }}
                                  placeholder="—"
                                  aria-label={tf('repayment.list.sortDue', '还款日')}
                                  {...debtErrorProps('repaymentDay')}
                                />
                                <span className="debt-form-money-unit">
                                  {tf('repayment.form.dayUnit', '日')}
                                </span>
                              </span>
                            </label>
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.form.paymentMethod', '还款方式')}
                              </span>
                              {isLoanType ? (
                                <span className="debt-form-fixed-payment-note">
                                  {tf(
                                    'repayment.form.fixedMonthly',
                                    '按月固定扣款(期数和具体金额见下方)'
                                  )}
                                </span>
                              ) : (
                                <select
                                  className="debt-form-input"
                                  value={debtRepaymentMethod}
                                  onChange={(event) => {
                                    setDebtRepaymentMethod(
                                      event.target.value as DebtRepaymentMethod
                                    );
                                    setDebtFormError('');
                                  }}
                                  aria-label={tf('repayment.form.paymentMethod', '还款方式')}
                                >
                                  <option value="minimum-payment">
                                    {tf('repayment.detail.minimumPayment', '最低还款')}
                                  </option>
                                  <option value="equal-installment">
                                    {tf('repayment.form.equalPayment', '等额本息')}
                                  </option>
                                  <option value="equal-principal">
                                    {tf('repayment.form.equalPrincipal', '等额本金')}
                                  </option>
                                  <option value="custom">
                                    {tf('repayment.form.custom', '自定义')}
                                  </option>
                                </select>
                              )}
                            </label>
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.form.recordMode', '记录方式')}
                              </span>
                              <select
                                className="debt-form-input"
                                value={debtRepaymentRecordMode}
                                onChange={(event) => {
                                  setDebtRepaymentRecordMode(
                                    event.target.value as DebtRepaymentRecordMode
                                  );
                                  setDebtFormError('');
                                }}
                                aria-label={tf('repayment.form.recordMode', '记录方式')}
                              >
                                <option value="manual">
                                  {tf('repayment.record.modeManual', '手动登记')}
                                </option>
                                <option value="transaction-match">
                                  {tf('repayment.record.modeMatch', '交易匹配')}
                                </option>
                                <option value="auto-debit">
                                  {tf('repayment.record.modeAuto', '自动扣款')}
                                </option>
                              </select>
                            </label>
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.form.status', '状态')}
                              </span>
                              <select
                                className="debt-form-input"
                                value={debtStatus}
                                onChange={(event) => {
                                  setDebtStatus(event.target.value as DebtLifecycleStatus);
                                  setDebtFormError('');
                                }}
                                aria-label={tf('repayment.form.statusAria', '负债状态')}
                              >
                                <option value="active">
                                  {tf('repayment.form.statusActive', '进行中')}
                                </option>
                                <option value="settled">
                                  {tf('repayment.form.statusSettled', '已结清')}
                                </option>
                                <option value="closed">
                                  {tf('repayment.form.statusClosed', '已关闭')}
                                </option>
                                <option value="paused">
                                  {tf('repayment.form.statusPaused', '暂缓处理')}
                                </option>
                              </select>
                            </label>
                          </div>
                        </details>
                        {!isLoanType && debtPlanMode === 'structured' ? (
                          <label className="debt-form-field">
                            <span className="debt-form-field-label">
                              {tf('repayment.form.apr', '年化利率')}
                            </span>
                            <span className="debt-form-money">
                              <input
                                className="debt-form-input debt-form-input-money"
                                type="number"
                                min={0}
                                step="0.01"
                                inputMode="decimal"
                                value={debtAnnualRate}
                                onChange={(event) => {
                                  setDebtAnnualRate(event.target.value);
                                  setDebtFormError('');
                                }}
                                placeholder={tf(
                                  'repayment.form.aprPlaceholder',
                                  '可留空，如 18.25'
                                )}
                                aria-label={tf('repayment.form.apr', '年化利率')}
                                {...debtErrorProps('apr')}
                              />
                              <span className="debt-form-money-unit">%</span>
                            </span>
                          </label>
                        ) : null}
                        {isLoanType && debtPlanMode === 'structured' ? (
                          <>
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.form.apr', '年化利率')}
                              </span>
                              <span className="debt-form-money">
                                <input
                                  className="debt-form-input debt-form-input-money"
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  inputMode="decimal"
                                  value={debtAnnualRate}
                                  onChange={(event) => {
                                    setDebtAnnualRate(event.target.value);
                                    setDebtFormError('');
                                  }}
                                  placeholder={tf('repayment.form.aprOptional', '可留空')}
                                  aria-label={tf('repayment.form.apr', '年化利率')}
                                  {...debtErrorProps('apr')}
                                />
                                <span className="debt-form-money-unit">%</span>
                              </span>
                            </label>
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.form.remainingMonths', '剩余期数')}
                              </span>
                              <span className="debt-form-money">
                                <input
                                  className="debt-form-input debt-form-input-money"
                                  type="number"
                                  min={1}
                                  value={debtMonths}
                                  onChange={(event) => {
                                    fillDebtPeriodGap('remaining', event.target.value);
                                    setDebtFormError('');
                                  }}
                                  placeholder="—"
                                  aria-label={tf('repayment.form.remainingMonths', '剩余期数')}
                                  {...debtErrorProps('remainingMonths')}
                                />
                                <span className="debt-form-money-unit">
                                  {tf('repayment.form.monthsUnit', '月')}
                                </span>
                              </span>
                            </label>
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.form.totalPeriodsLabel', '总期数')}
                              </span>
                              <span className="debt-form-money">
                                <input
                                  className="debt-form-input debt-form-input-money"
                                  type="number"
                                  min={1}
                                  value={debtTotalPeriods}
                                  onChange={(event) => {
                                    fillDebtPeriodGap('total', event.target.value);
                                    setDebtFormError('');
                                  }}
                                  placeholder="—"
                                  aria-label={tf('repayment.form.totalPeriodsLabel', '总期数')}
                                  {...debtErrorProps('totalPeriods')}
                                />
                                <span className="debt-form-money-unit">
                                  {tf('repayment.form.periodsUnit', '期')}
                                </span>
                              </span>
                            </label>
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.form.paidPeriods', '已还期数')}
                              </span>
                              <span className="debt-form-money">
                                <input
                                  className="debt-form-input debt-form-input-money"
                                  type="number"
                                  min={0}
                                  value={debtPaidPeriods}
                                  onChange={(event) => {
                                    fillDebtPeriodGap('paid', event.target.value);
                                    setDebtFormError('');
                                  }}
                                  placeholder="—"
                                  aria-label={tf('repayment.form.paidPeriods', '已还期数')}
                                  {...debtErrorProps('paidPeriods')}
                                />
                                <span className="debt-form-money-unit">
                                  {tf('repayment.form.periodsUnit', '期')}
                                </span>
                              </span>
                            </label>
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.form.loanAmount', '借款金额')}
                              </span>
                              <span className="debt-form-money">
                                <span className="debt-form-money-unit">¥</span>
                                <input
                                  className="debt-form-input debt-form-input-money"
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  inputMode="decimal"
                                  value={debtLoanPrincipal}
                                  onChange={(event) => {
                                    setDebtLoanPrincipal(event.target.value);
                                    setDebtFormError('');
                                  }}
                                  placeholder="—"
                                  aria-label={tf('repayment.form.loanAmount', '借款金额')}
                                  {...debtErrorProps('loanAmount')}
                                />
                              </span>
                            </label>
                            <label className="debt-form-field">
                              <span className="debt-form-field-label">
                                {tf('repayment.form.totalRepaymentLabel', '总还款')}
                              </span>
                              <span className="debt-form-money">
                                <span className="debt-form-money-unit">¥</span>
                                <input
                                  className="debt-form-input debt-form-input-money"
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  inputMode="decimal"
                                  value={debtTotalRepayment}
                                  onChange={(event) => {
                                    setDebtTotalRepayment(event.target.value);
                                    setDebtFormError('');
                                  }}
                                  placeholder="—"
                                  aria-label={tf('repayment.form.totalRepaymentLabel', '总还款')}
                                  {...debtErrorProps('totalRepayment')}
                                />
                              </span>
                            </label>
                          </>
                        ) : null}

                        {isLoanType && debtPlanMode === 'manual' ? (
                          <div className="debt-form-manual-schedule debt-form-manual-schedule--focus">
                            <div className="debt-form-manual-schedule-header">
                              <div>
                                <span className="debt-form-field-label">
                                  {tf('repayment.form.manualScheduleTitle', '手动还款计划')}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="debt-form-add-period"
                                onClick={addManualRepaymentRow}
                              >
                                {tf('repayment.form.addPeriod', '+ 添加期数')}
                              </button>
                            </div>

                            {debtManualRepayments.length > 0 ? (
                              <>
                                <div className="debt-form-manual-summary">
                                  <span>
                                    {tf(
                                      'repayment.form.manualSummaryPeriods',
                                      '共 {count} 期'
                                    ).replace('{count}', String(manualRepaymentCount))}
                                  </span>
                                  <strong>{formatCurrency(manualRepaymentTotal)}</strong>
                                  <small>
                                    {tf('repayment.form.manualSummaryRemaining', '剩余')}{' '}
                                    {formatCurrency(
                                      Math.max(0, effectiveBalance - manualRepaymentTotal)
                                    )}
                                  </small>
                                </div>
                                <div className="debt-form-manual-rows">
                                  {debtManualRepayments.map((row, index) => (
                                    <div className="debt-form-manual-row" key={row.id || index}>
                                      <div className="debt-form-manual-index">
                                        {manualScheduleStartPeriod + index}
                                      </div>
                                      <label className="debt-form-field">
                                        <span className="debt-form-field-label">
                                          {tf('repayment.form.periodLabelField', '期数标签')}
                                        </span>
                                        <input
                                          className="debt-form-input"
                                          value={row.label || ''}
                                          onChange={(event) => {
                                            updateManualRepaymentRow(index, {
                                              label: event.target.value
                                            });
                                          }}
                                          placeholder={tf(
                                            'repayment.chart.periodIndex',
                                            '第 {count} 期'
                                          ).replace(
                                            '{count}',
                                            String(manualScheduleStartPeriod + index)
                                          )}
                                          aria-label={tf(
                                            'repayment.form.periodLabelField',
                                            '期数标签'
                                          )}
                                        />
                                      </label>
                                      <label className="debt-form-field">
                                        <span className="debt-form-field-label">
                                          {tf('repayment.form.dateLabel', '日期')}
                                        </span>
                                        <DatePicker
                                          className="debt-form-input"
                                          value={row.dueDate || ''}
                                          onChange={(value) => {
                                            updateManualRepaymentRow(index, {
                                              dueDate: value
                                            });
                                          }}
                                          ariaLabel={tf('repayment.detail.dueDate', '还款日期')}
                                        />
                                      </label>
                                      <label className="debt-form-field">
                                        <span className="debt-form-field-label">
                                          {tf('repayment.detail.amount', '金额')}
                                        </span>
                                        <span className="debt-form-money">
                                          <span className="debt-form-money-unit">¥</span>
                                          <input
                                            className="debt-form-input debt-form-input-money"
                                            type="number"
                                            min={0}
                                            step="0.01"
                                            inputMode="decimal"
                                            value={row.amount || ''}
                                            onChange={(event) => {
                                              updateManualRepaymentRow(index, {
                                                amount: Number(event.target.value)
                                              });
                                            }}
                                            placeholder="0.00"
                                            aria-label={tf(
                                              'repayment.form.rowAmountAria',
                                              '还款金额'
                                            )}
                                          />
                                        </span>
                                      </label>
                                      <button
                                        type="button"
                                        className="debt-form-copy-period"
                                        onClick={() => {
                                          const previous = debtManualRepayments[index - 1];
                                          if (previous) {
                                            updateManualRepaymentRow(index, {
                                              amount: previous.amount
                                            });
                                          }
                                        }}
                                        aria-label={tf(
                                          'repayment.form.reusePrevAmount',
                                          '沿用上一期金额'
                                        )}
                                        title={tf(
                                          'repayment.form.reusePrevAmount',
                                          '沿用上一期金额'
                                        )}
                                      >
                                        {tf('repayment.form.sameAmount', '同额')}
                                      </button>
                                      <button
                                        type="button"
                                        className="debt-form-remove-period"
                                        onClick={() => removeManualRepaymentRow(index)}
                                        aria-label={tf(
                                          'repayment.form.removePeriodAria',
                                          '删除该期'
                                        )}
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </>
                            ) : (
                              <p className="debt-form-schedule-empty">
                                {tf(
                                  'repayment.form.manualEmpty',
                                  '还没有手动计划。若不清楚总还款，建议从“下一期”开始逐期填写。'
                                )}
                              </p>
                            )}
                          </div>
                        ) : null}
                      </div>
                      {!canSubmitDebt && missingDebtFields.length > 0 ? (
                        /*
                         * 缺项提示:**主动**告诉用户还差什么(按钮已经可点,不靠它拦提交)。
                         * 原来它既没有 id 也没被任何字段描述,逐字段 Tab 的读屏用户完全听不到;
                         * role="status" 让它在缺项变化时被播报一次(polite,不打断输入)。
                         */
                        <p id={DEBT_FORM_HINT_ID} className="debt-form-helper" role="status">
                          {tf('repayment.form.missingFields', '还差：{fields}').replace(
                            '{fields}',
                            missingDebtFields.join(
                              tf('repayment.form.missingFieldsSeparator', '、')
                            )
                          )}
                        </p>
                      ) : null}
                      {debtFormError ? (
                        <p id={DEBT_FORM_ERROR_ID} className="debt-form-error" role="alert">
                          {debtFormError}
                        </p>
                      ) : null}
                      <div className="debt-form-actions">
                        {/*
                         * 按钮**保持可点**。原来这里是 disabled={!canSubmitDebt},
                         * 但禁用按钮只会被读成"不可用"、**不说明为什么** —— 读屏用户
                         * 和不清楚缺什么的人都拿不到信息。
                         * 现在点击一定会走到 onAddDebt 的校验,给出**具体哪一项不对**,
                         * 并把错误关联到出错的那个输入框(见 debtErrorProps)。
                         */}
                        <button type="submit" className="primary">
                          {addDebtSuccess
                            ? editingDebtId
                              ? tf('repayment.form.saved', '✔ 已更新')
                              : tf('repayment.form.addedSuccess', '✔ 已添加')
                            : editingDebtId
                              ? tf('repayment.form.saveChanges', '保存修改')
                              : tf('repayment.form.addDebt', '+ 添加负债')}
                        </button>
                        {editingDebtId ? (
                          <button
                            type="button"
                            className="debt-form-cancel-btn"
                            onClick={() => resetDebtForm(true)}
                          >
                            {tf('repayment.form.cancelEdit', '取消编辑')}
                          </button>
                        ) : null}
                      </div>

                      {showDebtPressurePreview ? (
                        <section
                          className="debt-pressure-preview"
                          aria-label={tf('repayment.chart.previewAria', '还款压力预览')}
                        >
                          <div className="debt-pressure-preview-header">
                            <div>
                              <strong>{tf('repayment.chart.previewTitle', '还款压力曲线')}</strong>
                            </div>
                            <span className="debt-pressure-preview-tag">
                              {tf('repayment.chart.previewTag', '已生成')}
                            </span>
                          </div>
                          <div className="debt-pressure-preview-summary">
                            <span>
                              {tf('repayment.chart.previewPeriods', '计划期数 {count} 期').replace(
                                '{count}',
                                String(debtPressurePreview.length)
                              )}
                            </span>
                            <span>
                              {tf('repayment.chart.previewTotal', '总计划还款')}{' '}
                              {formatCurrency(
                                debtPressurePreview.reduce((sum, item) => sum + item.amount, 0)
                              )}
                            </span>
                            <span>
                              {tf('repayment.chart.previewFirst', '首期压力')}{' '}
                              {formatCurrency(debtPressurePreview[0]?.amount || 0)}
                            </span>
                          </div>
                          <DebtPressureChart
                            points={debtPressurePreview}
                            ariaLabel={tf('repayment.chart.pressureAria', '还款压力曲线')}
                          />
                          <div className="debt-pressure-table">
                            {debtPressurePreview.slice(0, 6).map((item, index) => (
                              <div
                                className="debt-pressure-table-row"
                                key={`${item.period}-${index}`}
                              >
                                <span>{item.period}</span>
                                <span>{formatShortDate(item.dueDate, i18n.language)}</span>
                                <strong>{formatCurrency(item.amount)}</strong>
                                <small>
                                  {tf('repayment.chart.previewRemaining', '剩余')}{' '}
                                  {formatCurrency(item.remaining)}
                                </small>
                              </div>
                            ))}
                          </div>
                          <div className="debt-pressure-actions">
                            <button
                              type="button"
                              className="primary"
                              onClick={() => {
                                resetDebtForm(false);
                                setAddDebtSuccess(false);
                              }}
                            >
                              {tf('repayment.form.continueAdding', '继续添加负债')}
                            </button>
                            <button
                              type="button"
                              className="debt-form-cancel-btn"
                              onClick={() => {
                                setAddDebtSuccess(false);
                                setShowDebtPressurePreview(false);
                                setDebtPressurePreview([]);
                                setShowAddDebtModal(false);
                              }}
                            >
                              {tf('repayment.form.doneAndClose', '完成并关闭')}
                            </button>
                          </div>
                        </section>
                      ) : null}
                    </form>
                  </>
                ) : (
                  <form onSubmit={onAddDebt} className="debt-form-line debt-simple-form">
                    <small className="debt-simple-draft-status" role="status">
                      {simpleDebtDraftStatus}
                    </small>
                    <div className="debt-simple-form-fields">
                      <label className="debt-form-field debt-simple-form-project">
                        <span className="debt-form-field-label">
                          {tf('repayment.form.simpleProject', '还款项目')}
                        </span>
                        <input
                          className="debt-form-input"
                          value={debtName}
                          onChange={(event) => {
                            setDebtName(event.target.value);
                            setDebtFormError('');
                          }}
                          placeholder={tf(
                            'repayment.form.simpleProjectPlaceholder',
                            '例如：9 月信用卡账单'
                          )}
                          aria-label={tf('repayment.form.simpleProject', '还款项目')}
                          {...debtErrorProps('simple')}
                        />
                      </label>
                      <label className="debt-form-field">
                        <span className="debt-form-field-label">
                          {tf('repayment.detail.dueDate', '还款日期')}
                        </span>
                        <DatePicker
                          className="debt-form-input"
                          value={simpleDueDate}
                          onChange={(value) => {
                            setSimpleDueDate(value);
                            setDebtFormError('');
                          }}
                          /* 这个组件的 props 是封闭的:传 aria-label 会被忽略(它只认 ariaLabel),
                             展开进来的 aria-* 也一样会被丢掉,所以只能显式传。 */
                          ariaLabel={tf('repayment.form.simpleDateAria', '简单还款日期')}
                          ariaInvalid={debtFieldHasError('simple') || undefined}
                          ariaDescribedBy={
                            debtFieldHasError('simple') ? DEBT_FORM_ERROR_ID : undefined
                          }
                        />
                      </label>
                      <label className="debt-form-field">
                        <span className="debt-form-field-label">
                          {tf('repayment.form.simpleAmount', '本期应还金额')}
                        </span>
                        <span className="debt-form-money">
                          <span className="debt-form-money-unit">¥</span>
                          <input
                            className="debt-form-input debt-form-input-money"
                            type="number"
                            min={0}
                            step="0.01"
                            inputMode="decimal"
                            value={simpleAmount}
                            onChange={(event) => {
                              setSimpleAmount(event.target.value);
                              setDebtFormError('');
                            }}
                            placeholder={tf('repayment.form.simpleAmountPlaceholder', '可选')}
                            aria-label={tf('repayment.form.simpleAmount', '本期应还金额')}
                            {...debtErrorProps('simple')}
                          />
                        </span>
                      </label>
                    </div>
                    {debtFormError ? (
                      <p id={DEBT_FORM_ERROR_ID} className="debt-form-error" role="alert">
                        {debtFormError}
                      </p>
                    ) : null}
                    <div className="debt-form-actions">
                      <button type="submit" className="primary">
                        {addDebtSuccess
                          ? tf('repayment.form.addedSuccess', '✔ 已添加')
                          : tf('repayment.form.addReminder', '添加还款提醒')}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {error ? <p className="muted">{error}</p> : null}
        <Toast
          visible={debtToastVisible}
          message={tf('repayment.form.debtAddedToast', '负债已添加')}
          variant="success"
          duration={1200}
          onClose={() => setDebtToastVisible(false)}
        />
        <Toast
          visible={repaymentRecordToastVisible}
          message={repaymentRecordToastMessage}
          variant={repaymentRecordToastVariant}
          duration={1600}
          onClose={() => setRepaymentRecordToastVisible(false)}
        />
        <Toast
          visible={debtActionToast.visible}
          message={debtActionToast.message}
          variant="success"
          duration={2600}
          focusOnShow
          onClose={() => setDebtActionToast((prev) => ({ ...prev, visible: false }))}
        />
        <ConfirmDialog
          open={quickRepaymentPending !== null}
          title={tf('repayment.quickConfirm.title', '确认登记本期还款')}
          description={
            quickRepaymentPending ? (
              <div className="confirm-flow-copy">
                <p>
                  {tf('repayment.quickConfirm.description', '将为“{name}”登记本期还款。').replace(
                    '{name}',
                    debts.find((item) => item.id === quickRepaymentPending.debtId)?.name ||
                      tf('repayment.quickConfirm.thisDebt', '该负债')
                  )}
                </p>
                <AmountBreakdown
                  rows={[
                    {
                      label: tf('repayment.quickConfirm.planned', '本期计划还款'),
                      amount: formatCurrency(quickRepaymentPending.amount)
                    },
                    {
                      label: tf('repayment.quickConfirm.registered', '本次登记金额'),
                      amount: formatCurrency(quickRepaymentPending.amount),
                      tone: 'warning'
                    }
                  ]}
                  total={{
                    label: tf('repayment.quickConfirm.totalLabel', '登记后同步扣减'),
                    amount: formatCurrency(quickRepaymentPending.amount),
                    tone: 'success'
                  }}
                />
                <p className="muted">
                  {tf('repayment.quickConfirm.afterHint', '登记后会同步更新剩余本金与还款期数。')}
                </p>
              </div>
            ) : null
          }
          confirmText={
            quickRepaymentPending
              ? tf('repayment.quickConfirm.confirmWithAmount', '确认登记 {amount}').replace(
                  '{amount}',
                  formatCurrency(quickRepaymentPending.amount)
                )
              : tf('repayment.quickConfirm.confirm', '确认登记')
          }
          cancelText={tf('repayment.quickConfirm.cancel', '暂不登记')}
          onConfirm={confirmQuickRepayment}
          onCancel={() => setQuickRepaymentPending(null)}
        />
        <ConfirmDialog
          open={debtPendingDeletion !== null}
          title={tf('repayment.deleteDebt.title', '删除负债记录')}
          description={
            debtPendingDeletion
              ? tf(
                  'repayment.deleteDebt.description',
                  '确定删除“{name}”吗?删除后无法恢复。'
                ).replace('{name}', debtPendingDeletion.name)
              : null
          }
          confirmText={tf('repayment.deleteDebt.confirm', '确认删除')}
          cancelText={tf('repayment.deleteDebt.cancel', '取消')}
          danger
          onConfirm={confirmDebtDeletion}
          onCancel={() => setDebtPendingDeletion(null)}
        />
        <ConfirmDialog
          open={debtPendingSettlement !== null}
          title={tf('repayment.settleDebt.title', '结清这笔负债')}
          description={
            debtPendingSettlement
              ? tf(
                  'repayment.settleDebt.description',
                  '确定把“{name}”标记为已结清吗?剩余本金 {amount} 会清零,且不能撤回。'
                )
                  .replace('{name}', debtPendingSettlement.name)
                  .replace('{amount}', formatCurrency(Number(debtPendingSettlement.balance) || 0))
              : null
          }
          confirmText={tf('repayment.settleDebt.confirm', '确认结清')}
          cancelText={tf('repayment.deleteDebt.cancel', '取消')}
          danger
          onConfirm={confirmDebtSettlement}
          onCancel={() => setDebtPendingSettlement(null)}
        />
      </section>
    </div>
  );
}
