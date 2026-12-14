import { roundMoney } from '../lib/money';
import { setBaseCurrency as applyBaseCurrency, type LedgerBaseCurrency } from '../lib/format';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AppAccentTheme, AppTheme } from '../types/app';
import {
  InvestmentAiAgentAction,
  InvestmentAiMessage,
  InvestmentGoal,
  InvestmentFundAnalysis,
  InvestmentPosition,
  InvestmentPositionHistoryAction,
  InvestmentPositionHistoryEntry,
  InvestmentWatchItem
} from '../../entities/investment/types';
import {
  calculateDebtMinimumPayment,
  DebtItem,
  DebtLifecycleStatus,
  DebtType,
  ManualRepaymentItem,
  RepaymentRecord
} from '../../features/debt/model/debtMetrics';
import type { CreditDraft } from '../../features/debt/model/creditDrafts';
import type { ForecastBill } from '../../entities/forecast/types';
import {
  createCreditDraft,
  findCreditDraftForFragment,
  mergeCreditDraft
} from '../../features/debt/model/creditDrafts';

export type RssSubscription = {
  id: string;
  title: string;
  url: string;
  enabled: boolean;
};

const DEFAULT_RSS_SUBSCRIPTIONS: RssSubscription[] = [
  {
    id: 'rss-financial-times-markets',
    title: 'Financial Times · Markets',
    url: 'https://www.ft.com/markets?format=rss',
    enabled: true
  },
  {
    id: 'rss-yahoo-finance-top',
    title: 'Yahoo Finance · Top News',
    url: 'https://finance.yahoo.com/news/rssindex',
    enabled: true
  }
];

interface AppPreferencesState {
  theme: AppTheme;
  accentTheme: AppAccentTheme;
  /** 本位币(账本计价单位):只影响符号与小数位规则,不做换算。随账本同步。 */
  baseCurrency: LedgerBaseCurrency;
  /** 打开应用时默认进入的路径;空字符串表示用首页。**仅本地**(设备级偏好,像主题一样)。 */
  defaultLandingPath: string;
  dashboardDensity: 'core' | 'full';
  setDashboardDensity: (density: 'core' | 'full') => void;
  rssSubscriptions: RssSubscription[];
  investmentPositions: InvestmentPosition[];
  investmentPositionHistory: InvestmentPositionHistoryEntry[];
  investmentGoals: InvestmentGoal[];
  investmentWatchlist: InvestmentWatchItem[];
  investmentAiMessages: InvestmentAiMessage[];
  debts: DebtItem[];
  repaymentRecords: RepaymentRecord[];
  creditDrafts: CreditDraft[];
  forecastBills: ForecastBill[];
  monthlyIncome: number;
  setTheme: (theme: AppTheme) => void;
  setAccentTheme: (accentTheme: AppAccentTheme) => void;
  setBaseCurrency: (currency: LedgerBaseCurrency) => void;
  setDefaultLandingPath: (path: string) => void;
  addRssSubscription: (payload: { title: string; url: string }) => { ok: boolean; reason?: string };
  removeRssSubscription: (id: string) => void;
  toggleRssSubscription: (id: string) => void;
  addInvestmentPosition: (
    payload: Omit<InvestmentPosition, 'id' | 'createdAt' | 'updatedAt'>
  ) => void;
  updateInvestmentPosition: (
    id: string,
    payload: Omit<InvestmentPosition, 'id' | 'createdAt' | 'updatedAt'>
  ) => void;
  removeInvestmentPosition: (id: string) => void;
  ensureInvestmentPositionHistory: () => void;
  addInvestmentGoal: (payload: Omit<InvestmentGoal, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updateInvestmentGoal: (
    id: string,
    payload: Omit<InvestmentGoal, 'id' | 'createdAt' | 'updatedAt'>
  ) => void;
  removeInvestmentGoal: (id: string) => void;
  upsertInvestmentWatchItem: (
    payload: Omit<InvestmentWatchItem, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      createdAt?: string;
      updatedAt?: string;
    }
  ) => void;
  removeInvestmentWatchItem: (id: string) => void;
  setInvestmentWatchlist: (items: InvestmentWatchItem[]) => void;
  setInvestmentAiMessages: (messages: InvestmentAiMessage[]) => void;
  clearInvestmentAiMessages: () => void;
  replaceInvestmentData: (payload: {
    investmentPositions: InvestmentPosition[];
    investmentPositionHistory?: InvestmentPositionHistoryEntry[];
    investmentGoals: InvestmentGoal[];
    investmentWatchlist: InvestmentWatchItem[];
    investmentAiMessages: InvestmentAiMessage[];
  }) => void;
  setMonthlyIncome: (income: number) => void;
  setRepaymentState: (payload: { debts: DebtItem[]; monthlyIncome: number }) => void;
  addDebt: (payload: Omit<DebtItem, 'id'> & { id?: string }) => string;
  replaceDebts: (payload: Omit<DebtItem, 'id'>[]) => void;
  updateDebt: (id: string, payload: Omit<DebtItem, 'id'>) => void;
  removeDebt: (id: string) => void;
  addRepaymentRecord: (
    payload: Omit<RepaymentRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ) => string;
  removeRepaymentRecord: (id: string) => void;
  /** 备份恢复用:整批替换还款记录(逐条 add/remove 无法表达「恢复」)。 */
  replaceRepaymentRecords: (records: RepaymentRecord[]) => void;
  upsertCreditDraft: (payload: Partial<CreditDraft>) => string;
  removeCreditDraft: (id: string) => void;
  addForecastBill: (
    payload: Omit<ForecastBill, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => string;
  updateForecastBill: (
    id: string,
    payload: Omit<ForecastBill, 'id' | 'createdAt' | 'updatedAt'>
  ) => void;
  removeForecastBill: (id: string) => void;
}

function createDebtId(type: DebtType): string {
  return createScopedId(`debt-${type}`);
}

function createRepaymentRecordId(): string {
  return createScopedId('repayment-record');
}

function createInvestmentPositionId(): string {
  return createScopedId('investment-position');
}

function createInvestmentPositionHistoryId(): string {
  return createScopedId('investment-position-history');
}

function createInvestmentGoalId(): string {
  return createScopedId('investment-goal');
}

function createInvestmentWatchItemId(): string {
  return createScopedId('investment-watch');
}

function createInvestmentAiMessageId(): string {
  return createScopedId('investment-ai-message');
}

function createScopedId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createForecastBillId(): string {
  return createScopedId('forecast-bill');
}

/** YYYY-MM-DD;不合法或缺失时返回空串,由调用方决定是否丢弃这条记录。 */
function normalizeDateOnly(value: unknown): string {
  const raw = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
  const parsed = new Date(`${raw}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? '' : raw;
}

/**
 * 预测账单的归一化。金额恒为正数,方向由 direction 决定 ——
 * 这样「支出 -500」和「支出 500」不会在推演里一个加一个减。
 */
function normalizeForecastBill(item: {
  id?: string;
  name?: string;
  amount?: number;
  date?: string;
  direction?: string;
  repeat?: string;
  note?: string;
  createdAt?: string;
  updatedAt?: string;
}): ForecastBill {
  const now = new Date().toISOString();
  // 金额取绝对值:方向由 direction 表达。这里不能直接用 normalizePositiveNumber,
  // 它会把负数判成 0,账单就会变成「金额 0」而被推演静默忽略。
  const rawAmount = Number(item.amount);

  return {
    id: item.id || createForecastBillId(),
    name: String(item.name || '').trim() || '预测账单',
    amount: Number.isFinite(rawAmount) ? roundMoney(Math.abs(rawAmount)) : 0,
    date: normalizeDateOnly(item.date),
    direction: item.direction === 'income' ? 'income' : 'expense',
    repeat: item.repeat === 'monthly' ? 'monthly' : 'once',
    note: normalizeOptionalString(item.note),
    createdAt: item.createdAt || now,
    updatedAt: item.updatedAt || now
  };
}

function normalizeFeedUrl(rawUrl: string): string {
  return String(rawUrl || '').trim();
}

function normalizePositiveNumber(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return roundMoney(numeric);
}

function normalizePercentage(value: unknown): number | undefined {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
  return Math.min(100, Number(numeric.toFixed(1)));
}

function normalizeOptionalString(value: unknown): string | undefined {
  const text = String(value || '').trim();
  return text || undefined;
}

function normalizeOptionalNumber(value: unknown): number | undefined {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return undefined;
  return roundMoney(numeric);
}

function normalizeStringList(value: unknown, limit = 6): string[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, limit);
}

function normalizeInvestmentAttachmentImages(value: unknown): string[] {
  return normalizeStringList(value, 4).filter((item) => item.startsWith('data:image/'));
}

function normalizeDebtStatus(status: unknown, balance?: number): DebtLifecycleStatus {
  if (status === 'settled' || status === 'closed' || status === 'paused' || status === 'active') {
    return status;
  }
  return Number(balance || 0) <= 0 ? 'settled' : 'active';
}

function normalizeManualRepaymentItem(item: ManualRepaymentItem): ManualRepaymentItem {
  const numeric = Number(item.amount);
  const dueDate = normalizeOptionalString(item.dueDate);
  const label = normalizeOptionalString(item.label);
  return {
    ...item,
    dueDate,
    amount: Number.isFinite(numeric) && numeric > 0 ? roundMoney(numeric) : 0,
    label
  };
}

function normalizeManualRepayments(value: unknown): ManualRepaymentItem[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) =>
      normalizeManualRepaymentItem({
        ...item,
        amount: Number(item?.amount || 0)
      })
    )
    .filter((item) => Number.isFinite(item.amount) && item.amount > 0)
    .sort((a, b) => {
      const aDate = a.dueDate ? new Date(a.dueDate).getTime() : Number.POSITIVE_INFINITY;
      const bDate = b.dueDate ? new Date(b.dueDate).getTime() : Number.POSITIVE_INFINITY;
      return aDate - bDate;
    });
}

function normalizeDebtItem(item: DebtItem): DebtItem {
  const entryMode = item.entryMode === 'simple' ? 'simple' : 'standard';
  return {
    ...item,
    entryMode,
    simpleDueDate:
      entryMode === 'simple' && /^\d{4}-\d{2}-\d{2}$/.test(String(item.simpleDueDate || ''))
        ? String(item.simpleDueDate)
        : undefined,
    simpleAmount:
      entryMode === 'simple' && Number.isFinite(item.simpleAmount) && (item.simpleAmount ?? 0) > 0
        ? roundMoney(Number(item.simpleAmount))
        : undefined,
    manualRepayments: normalizeManualRepayments(item.manualRepayments),
    status:
      entryMode === 'simple'
        ? item.status || 'active'
        : normalizeDebtStatus(item.status, item.balance)
  };
}

function normalizeInvestmentPosition(
  item: Omit<InvestmentPosition, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: string;
    updatedAt?: string;
  }
): InvestmentPosition {
  const now = new Date().toISOString();

  return {
    id: item.id || createInvestmentPositionId(),
    name: String(item.name || '').trim() || '未命名持仓',
    category: item.category || 'other',
    platform: normalizeOptionalString(item.platform),
    linkedAccountId: normalizeOptionalString(item.linkedAccountId),
    investedAmount: normalizePositiveNumber(item.investedAmount),
    currentValue: normalizePositiveNumber(item.currentValue),
    fundCode: normalizeOptionalString(item.fundCode),
    holdingShares: normalizeOptionalNumber(item.holdingShares),
    monthlyContribution: normalizePositiveNumber(item.monthlyContribution) || undefined,
    targetAllocation: normalizePercentage(item.targetAllocation),
    riskLevel: item.riskLevel || 'medium',
    note: normalizeOptionalString(item.note),
    isActive: item.isActive !== false,
    createdAt: item.createdAt || now,
    updatedAt: item.updatedAt || now
  };
}

function normalizeDelta(value: unknown): number | undefined {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric === 0) return undefined;
  return roundMoney(numeric);
}

function buildInvestmentPositionHistoryEntry(
  position: InvestmentPosition,
  action: InvestmentPositionHistoryAction,
  previous?: InvestmentPosition | null
): InvestmentPositionHistoryEntry {
  const profit = position.currentValue - position.investedAmount;
  const profitRate = position.investedAmount > 0 ? profit / position.investedAmount : 0;
  const investedAmountDelta =
    action === 'snapshot'
      ? undefined
      : action === 'remove'
        ? -position.investedAmount
        : previous
          ? position.investedAmount - previous.investedAmount
          : position.investedAmount;
  const currentValueDelta =
    action === 'snapshot'
      ? undefined
      : action === 'remove'
        ? -position.currentValue
        : previous
          ? position.currentValue - previous.currentValue
          : position.currentValue;

  return {
    id: createInvestmentPositionHistoryId(),
    positionId: position.id,
    positionName: position.name,
    category: position.category,
    platform: position.platform,
    action,
    investedAmount: position.investedAmount,
    currentValue: position.currentValue,
    profit: roundMoney(profit),
    profitRate: Number(profitRate.toFixed(4)),
    investedAmountDelta: normalizeDelta(investedAmountDelta),
    currentValueDelta: normalizeDelta(currentValueDelta),
    isActive: position.isActive,
    note:
      action === 'snapshot'
        ? '从已有持仓生成历史快照'
        : action === 'remove'
          ? position.note || '持仓已删除'
          : position.note,
    createdAt: new Date().toISOString()
  };
}

function normalizeInvestmentPositionHistoryEntry(
  item: InvestmentPositionHistoryEntry
): InvestmentPositionHistoryEntry | null {
  if (!item || typeof item !== 'object') return null;
  const action =
    item.action === 'add' ||
    item.action === 'update' ||
    item.action === 'remove' ||
    item.action === 'snapshot'
      ? item.action
      : 'snapshot';
  const investedAmount = normalizePositiveNumber(item.investedAmount);
  const currentValue = normalizePositiveNumber(item.currentValue);
  const profit = Number.isFinite(Number(item.profit))
    ? roundMoney(Number(item.profit))
    : roundMoney(currentValue - investedAmount);
  const profitRate = Number.isFinite(Number(item.profitRate))
    ? Number(Number(item.profitRate).toFixed(4))
    : investedAmount > 0
      ? Number((profit / investedAmount).toFixed(4))
      : 0;

  return {
    id: item.id || createInvestmentPositionHistoryId(),
    positionId: String(item.positionId || '').trim() || createInvestmentPositionId(),
    positionName: String(item.positionName || '').trim() || '未命名持仓',
    category: item.category || 'other',
    platform: normalizeOptionalString(item.platform),
    action,
    investedAmount,
    currentValue,
    profit,
    profitRate,
    investedAmountDelta: normalizeDelta(item.investedAmountDelta),
    currentValueDelta: normalizeDelta(item.currentValueDelta),
    isActive: item.isActive !== false,
    note: normalizeOptionalString(item.note),
    createdAt: normalizeOptionalString(item.createdAt) || new Date().toISOString()
  };
}

function normalizeInvestmentPositionHistory(
  entries: InvestmentPositionHistoryEntry[]
): InvestmentPositionHistoryEntry[] {
  return entries
    .map((item) => normalizeInvestmentPositionHistoryEntry(item))
    .filter((item): item is InvestmentPositionHistoryEntry => Boolean(item))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 200);
}

function normalizeInvestmentGoal(
  item: Omit<InvestmentGoal, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: string;
    updatedAt?: string;
  }
): InvestmentGoal {
  const now = new Date().toISOString();

  return {
    id: item.id || createInvestmentGoalId(),
    name: String(item.name || '').trim() || '未命名目标',
    kind: item.kind || 'other',
    targetAmount: normalizePositiveNumber(item.targetAmount),
    currentAmount: Math.max(
      0,
      Number.isFinite(Number(item.currentAmount)) ? roundMoney(Number(item.currentAmount)) : 0
    ),
    monthlyContribution: normalizePositiveNumber(item.monthlyContribution) || undefined,
    targetDate: normalizeOptionalString(item.targetDate),
    priority: item.priority || 'medium',
    note: normalizeOptionalString(item.note),
    createdAt: item.createdAt || now,
    updatedAt: item.updatedAt || now
  };
}

function normalizeInvestmentFundAnalysis(value: unknown): InvestmentFundAnalysis | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const item = value as Partial<InvestmentFundAnalysis>;
  const verdict = String(item.verdict || '').trim();
  const summary = String(item.summary || '').trim();
  const riskLevel =
    item.riskLevel === 'low' ||
    item.riskLevel === 'medium' ||
    item.riskLevel === 'high' ||
    item.riskLevel === 'unknown'
      ? item.riskLevel
      : 'unknown';

  if (!verdict && !summary) {
    return undefined;
  }

  return {
    fundName: normalizeOptionalString(item.fundName),
    fundCode: normalizeOptionalString(item.fundCode),
    verdict: verdict || summary || '已完成分析',
    summary: summary || verdict || '已完成分析',
    riskLevel,
    highlights: normalizeStringList(item.highlights, 4),
    risks: normalizeStringList(item.risks, 4),
    actions: normalizeStringList(item.actions, 4),
    watchTags: normalizeStringList(item.watchTags, 4),
    performanceHistory: normalizeStringList(item.performanceHistory, 6),
    fundAnalysis: normalizeStringList(item.fundAnalysis, 6),
    fundHoldings: normalizeStringList(item.fundHoldings, 8),
    assetAllocation: normalizeStringList(item.assetAllocation, 6),
    industryAllocation: normalizeStringList(item.industryAllocation, 8),
    netValue: normalizeOptionalString(item.netValue),
    addedReturn: normalizeOptionalString(item.addedReturn),
    holdingReturn: normalizeOptionalString(item.holdingReturn),
    buyFeeRate: normalizeOptionalString(item.buyFeeRate),
    fundCompany: normalizeOptionalString(item.fundCompany),
    platform: normalizeOptionalString(item.platform),
    note: normalizeOptionalString(item.note)
  };
}

function normalizeInvestmentWatchItem(
  item: Omit<InvestmentWatchItem, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: string;
    updatedAt?: string;
  }
): InvestmentWatchItem {
  const now = new Date().toISOString();
  const riskLevel =
    item.lastRiskLevel === 'low' ||
    item.lastRiskLevel === 'medium' ||
    item.lastRiskLevel === 'high' ||
    item.lastRiskLevel === 'unknown'
      ? item.lastRiskLevel
      : undefined;

  return {
    id: item.id || createInvestmentWatchItemId(),
    name: String(item.name || '').trim() || '未命名自选',
    code: normalizeOptionalString(item.code),
    platform: normalizeOptionalString(item.platform),
    tags: normalizeStringList(item.tags, 4),
    note: normalizeOptionalString(item.note),
    lastVerdict: normalizeOptionalString(item.lastVerdict),
    lastSummary: normalizeOptionalString(item.lastSummary),
    lastRiskLevel: riskLevel,
    investmentAdvice: normalizeOptionalString(item.investmentAdvice),
    adviceReasons: normalizeStringList(item.adviceReasons, 6),
    riskNotes: normalizeStringList(item.riskNotes, 6),
    nextActions: normalizeStringList(item.nextActions, 6),
    holdingShares: normalizeOptionalNumber(item.holdingShares),
    performanceHistory: normalizeStringList(item.performanceHistory, 6),
    fundAnalysis: normalizeStringList(item.fundAnalysis, 6),
    fundHoldings: normalizeStringList(item.fundHoldings, 8),
    assetAllocation: normalizeStringList(item.assetAllocation, 6),
    industryAllocation: normalizeStringList(item.industryAllocation, 8),
    netValue: normalizeOptionalString(item.netValue),
    addedReturn: normalizeOptionalString(item.addedReturn),
    holdingReturn: normalizeOptionalString(item.holdingReturn),
    buyFeeRate: normalizeOptionalString(item.buyFeeRate),
    fundCompany: normalizeOptionalString(item.fundCompany),
    lastAnalysisAt: normalizeOptionalString(item.lastAnalysisAt),
    lastDataAt: normalizeOptionalString(item.lastDataAt),
    createdAt: item.createdAt || now,
    updatedAt: item.updatedAt || now
  };
}

function normalizeInvestmentAiMessage(item: InvestmentAiMessage): InvestmentAiMessage | null {
  const text = String(item.text || '')
    .trim()
    .slice(0, 6000);
  const analysis = normalizeInvestmentFundAnalysis(item.analysis);
  const attachmentImages = normalizeInvestmentAttachmentImages(item.attachmentImages);
  const followUpPrompts = normalizeStringList(item.followUpPrompts, 4);
  const agentActions: InvestmentAiAgentAction[] = Array.isArray(item.agentActions)
    ? item.agentActions.reduce<InvestmentAiAgentAction[]>((acc, action) => {
        if (!action || typeof action !== 'object') return acc;
        const label = String(action.label || '').trim();
        if (!label) return acc;
        acc.push({
          id: String(action.id || '').trim() || `investment-agent-action-${Date.now()}`,
          kind: action.kind === 'update' ? 'update' : 'read',
          label: label.slice(0, 120),
          undoable: action.undoable === true,
          undone: action.undone === true ? true : undefined
        });
        return acc;
      }, [])
    : [];
  if (!text && !analysis) {
    return null;
  }

  return {
    id: item.id || createInvestmentAiMessageId(),
    role: item.role === 'assistant' ? 'assistant' : 'user',
    text: text || (analysis?.summary ?? '已完成分析'),
    feedback: item.feedback === 'up' || item.feedback === 'down' ? item.feedback : undefined,
    reasoning: normalizeOptionalString(item.reasoning),
    webTrace: normalizeOptionalString(item.webTrace),
    auxiliaryInfo: normalizeOptionalString(item.auxiliaryInfo),
    followUpPrompts: followUpPrompts.length ? followUpPrompts : undefined,
    attachmentCount:
      attachmentImages.length ||
      Math.max(0, Math.floor(Number(item.attachmentCount || 0))) ||
      undefined,
    attachmentImages: attachmentImages.length ? attachmentImages : undefined,
    analysis,
    agentActions: agentActions.length ? agentActions : undefined,
    createdAt: normalizeOptionalString(item.createdAt) || new Date().toISOString()
  };
}

function normalizeInvestmentAiMessages(messages: InvestmentAiMessage[]): InvestmentAiMessage[] {
  return messages
    .map((item) => normalizeInvestmentAiMessage(item))
    .filter((item): item is InvestmentAiMessage => Boolean(item))
    .slice(-12);
}

function findMatchingWatchItemIndex(
  list: InvestmentWatchItem[],
  payload: Pick<InvestmentWatchItem, 'name' | 'code' | 'platform'> & { id?: string }
) {
  const code = String(payload.code || '')
    .trim()
    .toLowerCase();
  const name = String(payload.name || '')
    .trim()
    .toLowerCase();
  const platform = String(payload.platform || '')
    .trim()
    .toLowerCase();

  return list.findIndex((item) => {
    if (payload.id && item.id === payload.id) {
      return true;
    }

    const sameCode =
      code &&
      String(item.code || '')
        .trim()
        .toLowerCase() === code;
    const sameName =
      name &&
      String(item.name || '')
        .trim()
        .toLowerCase() === name;
    const samePlatform =
      platform ===
      String(item.platform || '')
        .trim()
        .toLowerCase();

    return sameCode || (sameName && (platform ? samePlatform : true));
  });
}

function createSubscriptionId(url: string): string {
  const normalized = normalizeFeedUrl(url)
    .toLocaleLowerCase('en-US')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `rss-${normalized || 'custom'}-${Date.now()}`;
}

function legacyDashboardDensity() {
  try {
    return localStorage.getItem('dashboard_density_v1') === 'full' ? 'full' : 'core';
  } catch {
    return 'core';
  }
}

export const useAppPreferences = create<AppPreferencesState>()(
  persist(
    (set, get) => ({
      theme: 'system',
      accentTheme: 'amber',
      baseCurrency: 'CNY',
      defaultLandingPath: '',
      dashboardDensity: legacyDashboardDensity(),
      setDashboardDensity: (dashboardDensity) => set({ dashboardDensity }),
      rssSubscriptions: DEFAULT_RSS_SUBSCRIPTIONS,
      investmentPositions: [],
      investmentPositionHistory: [],
      investmentGoals: [],
      investmentWatchlist: [],
      investmentAiMessages: [],
      debts: [],
      repaymentRecords: [],
      creditDrafts: [],
      forecastBills: [],
      monthlyIncome: 0,
      setTheme: (theme) => set({ theme }),
      setAccentTheme: (accentTheme) => set({ accentTheme }),
      setBaseCurrency: (currency) => set({ baseCurrency: currency }),
      setDefaultLandingPath: (path) => set({ defaultLandingPath: String(path || '') }),
      setMonthlyIncome: (income) => set({ monthlyIncome: Number.isFinite(income) ? income : 0 }),
      setRepaymentState: ({ debts, monthlyIncome }) =>
        set({
          debts: Array.isArray(debts)
            ? debts.map((item) =>
                normalizeDebtItem({
                  ...item,
                  id: item.id || createDebtId(item.type)
                })
              )
            : [],
          monthlyIncome: Number.isFinite(monthlyIncome) ? monthlyIncome : 0
        }),
      addRssSubscription: ({ title, url }) => {
        const normalizedUrl = normalizeFeedUrl(url);
        if (!normalizedUrl) return { ok: false, reason: '请输入 RSS 地址。' };

        let parsed: URL;
        try {
          parsed = new URL(normalizedUrl);
        } catch {
          return { ok: false, reason: 'RSS 地址格式无效。' };
        }

        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return { ok: false, reason: '仅支持 http/https 的 RSS 地址。' };
        }

        let isDuplicate = false;
        set((state) => {
          isDuplicate = state.rssSubscriptions.some(
            (item) =>
              item.url.toLocaleLowerCase('en-US') === normalizedUrl.toLocaleLowerCase('en-US')
          );
          if (isDuplicate) return state;

          const next = {
            id: createSubscriptionId(normalizedUrl),
            title: title.trim() || parsed.hostname,
            url: normalizedUrl,
            enabled: true
          };
          return { rssSubscriptions: [next, ...state.rssSubscriptions] };
        });

        if (isDuplicate) return { ok: false, reason: '该 RSS 已订阅。' };
        return { ok: true };
      },
      removeRssSubscription: (id) => {
        set((state) => ({
          rssSubscriptions: state.rssSubscriptions.filter((item) => item.id !== id)
        }));
      },
      toggleRssSubscription: (id) => {
        set((state) => ({
          rssSubscriptions: state.rssSubscriptions.map((item) =>
            item.id === id ? { ...item, enabled: !item.enabled } : item
          )
        }));
      },
      addInvestmentPosition: (payload) => {
        set((state) => {
          const position = normalizeInvestmentPosition(payload);
          const historyEntry = buildInvestmentPositionHistoryEntry(position, 'add');
          return {
            investmentPositions: [position, ...state.investmentPositions],
            investmentPositionHistory: normalizeInvestmentPositionHistory([
              historyEntry,
              ...state.investmentPositionHistory
            ])
          };
        });
      },
      updateInvestmentPosition: (id, payload) => {
        set((state) => {
          let historyEntry: InvestmentPositionHistoryEntry | null = null;
          const investmentPositions = state.investmentPositions.map((item) => {
            if (item.id !== id) return item;
            const next = normalizeInvestmentPosition({
              ...payload,
              id,
              createdAt: item.createdAt,
              updatedAt: new Date().toISOString()
            });
            historyEntry = buildInvestmentPositionHistoryEntry(next, 'update', item);
            return next;
          });

          return {
            investmentPositions,
            investmentPositionHistory: historyEntry
              ? normalizeInvestmentPositionHistory([
                  historyEntry,
                  ...state.investmentPositionHistory
                ])
              : state.investmentPositionHistory
          };
        });
      },
      removeInvestmentPosition: (id) => {
        set((state) => {
          const removed = state.investmentPositions.find((item) => item.id === id);
          return {
            investmentPositions: state.investmentPositions.filter((item) => item.id !== id),
            investmentPositionHistory: removed
              ? normalizeInvestmentPositionHistory([
                  buildInvestmentPositionHistoryEntry(removed, 'remove'),
                  ...state.investmentPositionHistory
                ])
              : state.investmentPositionHistory
          };
        });
      },
      ensureInvestmentPositionHistory: () => {
        set((state) => {
          if (
            state.investmentPositions.length === 0 ||
            state.investmentPositionHistory.length > 0
          ) {
            return state;
          }

          return {
            investmentPositionHistory: normalizeInvestmentPositionHistory(
              state.investmentPositions.map((item) =>
                buildInvestmentPositionHistoryEntry(item, 'snapshot')
              )
            )
          };
        });
      },
      addInvestmentGoal: (payload) => {
        set((state) => ({
          investmentGoals: [normalizeInvestmentGoal(payload), ...state.investmentGoals]
        }));
      },
      updateInvestmentGoal: (id, payload) => {
        set((state) => ({
          investmentGoals: state.investmentGoals.map((item) =>
            item.id === id
              ? normalizeInvestmentGoal({
                  ...payload,
                  id,
                  createdAt: item.createdAt,
                  updatedAt: new Date().toISOString()
                })
              : item
          )
        }));
      },
      removeInvestmentGoal: (id) => {
        set((state) => ({
          investmentGoals: state.investmentGoals.filter((item) => item.id !== id)
        }));
      },
      upsertInvestmentWatchItem: (payload) => {
        set((state) => {
          const existingIndex = findMatchingWatchItemIndex(state.investmentWatchlist, payload);
          if (existingIndex < 0) {
            return {
              investmentWatchlist: [
                normalizeInvestmentWatchItem(payload),
                ...state.investmentWatchlist
              ]
            };
          }

          const current = state.investmentWatchlist[existingIndex];
          const nextItem = normalizeInvestmentWatchItem({
            ...current,
            ...payload,
            id: current.id,
            createdAt: current.createdAt,
            updatedAt: new Date().toISOString()
          });

          return {
            investmentWatchlist: state.investmentWatchlist.map((item, index) =>
              index === existingIndex ? nextItem : item
            )
          };
        });
      },
      removeInvestmentWatchItem: (id) => {
        set((state) => ({
          investmentWatchlist: state.investmentWatchlist.filter((item) => item.id !== id)
        }));
      },
      setInvestmentWatchlist: (items) => {
        set({
          investmentWatchlist: Array.isArray(items)
            ? items.map((item) => normalizeInvestmentWatchItem(item))
            : []
        });
      },
      setInvestmentAiMessages: (messages) => {
        set({
          investmentAiMessages: normalizeInvestmentAiMessages(messages)
        });
      },
      clearInvestmentAiMessages: () => {
        set({ investmentAiMessages: [] });
      },
      replaceInvestmentData: (payload) => {
        const investmentPositions = Array.isArray(payload.investmentPositions)
          ? payload.investmentPositions.map((item) => normalizeInvestmentPosition(item))
          : [];
        const investmentPositionHistory = Array.isArray(payload.investmentPositionHistory)
          ? normalizeInvestmentPositionHistory(payload.investmentPositionHistory)
          : normalizeInvestmentPositionHistory(
              investmentPositions.map((item) =>
                buildInvestmentPositionHistoryEntry(item, 'snapshot')
              )
            );
        set({
          investmentPositions,
          investmentPositionHistory,
          investmentGoals: Array.isArray(payload.investmentGoals)
            ? payload.investmentGoals.map((item) => normalizeInvestmentGoal(item))
            : [],
          investmentWatchlist: Array.isArray(payload.investmentWatchlist)
            ? payload.investmentWatchlist.map((item) => normalizeInvestmentWatchItem(item))
            : [],
          investmentAiMessages: Array.isArray(payload.investmentAiMessages)
            ? normalizeInvestmentAiMessages(payload.investmentAiMessages)
            : []
        });
      },
      addDebt: (payload) => {
        const id = payload.id || createDebtId(payload.type);
        set((state) => ({
          debts: [normalizeDebtItem({ ...payload, id }), ...state.debts]
        }));
        return id;
      },
      replaceDebts: (payload) => {
        set({
          debts: payload.map((item) =>
            normalizeDebtItem({
              ...item,
              id: createDebtId(item.type)
            })
          )
        });
      },
      updateDebt: (id, payload) => {
        set((state) => ({
          debts: state.debts.map((item) =>
            item.id === id ? normalizeDebtItem({ ...payload, id }) : item
          )
        }));
      },
      removeDebt: (id) => {
        set((state) => ({
          debts: state.debts.filter((item) => item.id !== id),
          // Drop the debt's repayment history with it: the server already skips
          // records whose debt no longer exists, so keeping them here would only
          // make the local snapshot drift from what is actually stored.
          repaymentRecords: state.repaymentRecords.filter((item) => item.debtId !== id)
        }));
      },
      addRepaymentRecord: (payload) => {
        const id = payload.id || createRepaymentRecordId();
        const createdAt = payload.createdAt || new Date().toISOString();
        set((state) => {
          /*
           * 快照(扣减前的本金 / 期数)在这里补齐,而不是指望每个调用点都记得传。
           *
           * 调用方一律先 addRepaymentRecord、再 updateDebt,所以此刻 state 里读到的
           * 就是扣减前的值。助手那条路径当初漏传了快照,于是撤销这笔还款时走了
           * 估算分支:余额 100 的负债还了 150(登记时被夹到 0),撤销后变成
           * 0 + 150 = 150 —— 本金凭空多出 50,用户白赚一笔负债。
           */
          const debtBefore = state.debts.find((item) => item.id === payload.debtId);
          return {
            repaymentRecords: [
              {
                ...payload,
                balanceBefore: payload.balanceBefore ?? debtBefore?.balance,
                paidPeriodsBefore: payload.paidPeriodsBefore ?? debtBefore?.paidPeriods,
                remainingMonthsBefore: payload.remainingMonthsBefore ?? debtBefore?.remainingMonths,
                id,
                createdAt
              },
              ...state.repaymentRecords
            ]
          };
        });
        return id;
      },
      replaceRepaymentRecords: (records) =>
        set((state) => ({
          repaymentRecords: Array.isArray(records) ? records : state.repaymentRecords
        })),
      removeRepaymentRecord: (id) => {
        set((state) => {
          const record = state.repaymentRecords.find((item) => item.id === id);
          if (!record) return { repaymentRecords: state.repaymentRecords };

          // Recording a repayment also reduced the debt's principal and advanced
          // its period counters, so deleting the record has to undo exactly that.
          // Without this the principal stayed permanently understated and the
          // user "gained" debt reduction they never actually paid.
          //
          // Prefer the pre-recording snapshot: it is the only way to restore the
          // fully-paid case exactly, where recording clamped the balance at 0 and
          // threw away the surplus. Records written before the snapshot existed
          // fall back to the previous estimate.
          const amount = Math.max(0, Number(record.amount) || 0);
          const debts = state.debts.map((debt) => {
            if (debt.id !== record.debtId) return debt;

            const hasSnapshot =
              record.balanceBefore !== undefined || record.remainingMonthsBefore !== undefined;
            if (hasSnapshot) {
              return {
                ...debt,
                balance: Math.max(0, Number(record.balanceBefore ?? debt.balance + amount) || 0),
                paidPeriods: record.paidPeriodsBefore ?? debt.paidPeriods,
                remainingMonths: record.remainingMonthsBefore ?? debt.remainingMonths
              };
            }

            const shouldRestorePeriod =
              amount >= Math.max(1, calculateDebtMinimumPayment(debt) * 0.98);
            return {
              ...debt,
              balance: roundMoney(Math.max(0, Number(debt.balance) || 0) + amount),
              paidPeriods: debt.totalPeriods
                ? Math.max(0, (debt.paidPeriods || 0) - (shouldRestorePeriod ? 1 : 0))
                : debt.paidPeriods,
              remainingMonths:
                typeof debt.remainingMonths === 'number'
                  ? debt.remainingMonths + (shouldRestorePeriod ? 1 : 0)
                  : debt.remainingMonths
            };
          });

          return {
            debts,
            repaymentRecords: state.repaymentRecords.filter((item) => item.id !== id)
          };
        });
      },
      upsertCreditDraft: (payload) => {
        const state = get();
        const target = payload.id
          ? state.creditDrafts.find((item) => item.id === payload.id)
          : findCreditDraftForFragment(state.creditDrafts, payload);
        if (target) {
          const merged = mergeCreditDraft(target, payload);
          set({
            creditDrafts: state.creditDrafts.map((item) => (item.id === target.id ? merged : item))
          });
          return target.id;
        }

        if (!payload.name && payload.balance === undefined) return '';
        const draft = createCreditDraft(payload);
        set({ creditDrafts: [draft, ...state.creditDrafts] });
        return draft.id;
      },
      removeCreditDraft: (id) => {
        set((state) => ({
          creditDrafts: state.creditDrafts.filter((item) => item.id !== id)
        }));
      },
      addForecastBill: (payload) => {
        const bill = normalizeForecastBill(payload);
        set((state) => ({ forecastBills: [bill, ...state.forecastBills] }));
        return bill.id;
      },
      updateForecastBill: (id, payload) => {
        set((state) => ({
          forecastBills: state.forecastBills.map((item) =>
            item.id === id
              ? normalizeForecastBill({
                  ...payload,
                  id,
                  createdAt: item.createdAt,
                  updatedAt: new Date().toISOString()
                })
              : item
          )
        }));
      },
      removeForecastBill: (id) => {
        set((state) => ({
          forecastBills: state.forecastBills.filter((item) => item.id !== id)
        }));
      }
    }),
    {
      name: 'ledgerflow-preferences',
      partialize: (state) => ({
        theme: state.theme,
        accentTheme: state.accentTheme,
        dashboardDensity: state.dashboardDensity,
        defaultLandingPath: state.defaultLandingPath
      }),
      merge: (persisted, current) => {
        const source = (persisted || {}) as Partial<
          Pick<
            AppPreferencesState,
            'theme' | 'accentTheme' | 'defaultLandingPath' | 'dashboardDensity'
          >
        >;
        return {
          ...current,
          theme: source.theme === 'dark' || source.theme === 'light' ? source.theme : current.theme,
          accentTheme: source.accentTheme || current.accentTheme,
          dashboardDensity:
            source.dashboardDensity === 'full' || source.dashboardDensity === 'core'
              ? source.dashboardDensity
              : current.dashboardDensity,
          defaultLandingPath:
            typeof source.defaultLandingPath === 'string'
              ? source.defaultLandingPath
              : current.defaultLandingPath
        };
      }
    }
  )
);

/**
 * 把偏好里的本位币同步进格式化模块(模块级状态,业务代码不传参)。
 *
 * 一次订阅覆盖三条路径:本地水合完成、服务端账本载入后写入、以及用户在设置里修改。
 * 初始值也要同步一次 —— store 的初始默认是 CNY,而格式化模块自己的默认也是 CNY,两边一致;
 * 但水合是异步的,所以不能只靠那一行初始同步。
 */
applyBaseCurrency(useAppPreferences.getState().baseCurrency);
useAppPreferences.subscribe((state) => applyBaseCurrency(state.baseCurrency));
