import { Plus, FileUp, FilterX, ChevronRight } from 'lucide-react';
import {
  ChangeEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent
} from 'react';
import { useTranslation } from 'react-i18next';
import { useTFallback, type TfFallback } from '../../shared/lib/useTFallback';
import { preferredScrollBehavior, prefersReducedMotion } from '../../shared/lib/motion';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { sendAiChat } from '../../features/assistant/api/openaiCompatibleClient';
import {
  applyKeepOpen,
  buildQuickAddTransaction,
  validateQuickAddDraft,
  type QuickAddValidationError
} from '../../features/transactions/model/quickAddForm';

/**
 * 校验原因 → i18n 键。文案键留在页面层(逻辑层只给原因码)。
 * 写成 { key: '…' } 而不是裸字符串映射:i18n 静态检查器认这个形状,
 * 否则这些键会被误判成没人用,把界面上的报错文案当成死键删掉。
 */
const QUICK_ADD_ERROR_KEYS: Record<QuickAddValidationError, { key: string }> = {
  selectCategory: { key: 'transactions.quickAdd.error.selectCategory' },
  selectAccount: { key: 'transactions.quickAdd.error.selectAccount' },
  invalidAmount: { key: 'transactions.quickAdd.error.invalidAmount' }
};

/* 表格区/侧栏分栏的宽度约束(原来这两个数字散在三处 560/320,提出来一份)。 */
const SPLIT_MIN_LEFT_WIDTH = 560;
const SPLIT_MIN_RIGHT_WIDTH = 320;
/*
 * 分栏里「不是面板」的那部分宽度:中间分隔条 28px + 两个 grid gap 各 16px
 * (对应 global.css 的 .transactions-split-layout)。
 *
 * 算左侧面板上限时必须把它一起扣掉,否则左侧宽度 + 分隔条 + 右侧最小宽度会超过容器:
 * 1440 视口下容器 1084,旧算法给出 1084-320=764,而 764+28+320+32=1144 ——
 * 多出来的 60px 正好顶出容器外,被 .transactions-page 的 overflow-x:hidden 裁掉,
 * 表现就是右侧「当前交易视图」最右边约 60px 一直看不见。
 */
const SPLIT_CHROME_WIDTH = 28 + 16 * 2;
/*
 * 分栏改为堆叠的视口断点,必须和 global.css 里同名媒体查询一致。
 * 非堆叠最少需要 560 + 28 + 320 + 32 = 940 的容器宽,而容器 ≈ 视口 − 292,
 * 所以 1240 是这条线(旧的 1100 会让 1101~1231 这一段既不堆叠又摆不下)。
 */
const SPLIT_STACK_MEDIA_QUERY = '(max-width: 1270px)';
/* 键盘调分栏的步长:细调 24px,按住 Shift 粗调 64px。 */
const SPLIT_KEYBOARD_STEP = 24;
const SPLIT_KEYBOARD_COARSE_STEP = 64;
import { extractJsonString } from '../../features/assistant/workbench/workbenchUtils';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { exportTransactionsCsv } from '../../shared/lib/csv';
import { escapeHtml } from '../../shared/lib/escapeHtml';
import {
  applyBillImportMode,
  ApplyBillImportModeResult,
  BillCategoryInference,
  BillImportMode,
  BillImportParseSummary,
  parseBillFileToTransactionsDetailed
} from '../../shared/lib/billImport';
import { buildDuplicateGroups } from '../../features/transactions/model/duplicateGroups';
import { formatCurrency, formatCurrencyAuto, formatDate } from '../../shared/lib/format';
import { resolveTransactionLocalDay, toLocalDateKey } from '../../shared/lib/localDate';
import {
  getSignedAmount,
  getTransactionDirection,
  isTransactionRefundLike,
  summarizeTransactions
} from '../../shared/lib/transactionMetrics';
import { AmountBreakdown } from '../../shared/ui/AmountBreakdown';
import { buildTransactionRowComparator } from '../../features/transactions/model/rowSort';
import {
  clampColumnWidth,
  type TransactionColumnKey
} from '../../features/transactions/model/transactionColumns';
import { resolveImportDefaultAccountId } from '../../shared/lib/importAccount';
import { Toast, ToastVariant } from '../../shared/ui/Toast';
import { DatePicker } from '../../shared/ui/DatePicker';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { TransactionDetailDrawer } from '../../features/transactions/components/TransactionDetailDrawer';
import { TransactionFilters } from '../../features/transactions/components/TransactionFilters';
import { BillImportCenterDialog } from '../../features/transactions/components/BillImportCenterDialog';
import { AmountKeypad } from '../../features/transactions/components/AmountKeypad';
import {
  TransactionQuickFilters,
  TransactionRowView,
  TransactionSortDirection,
  TransactionSortKey,
  TransactionTable
} from '../../features/transactions/components/TransactionTable';
import {
  EMPTY_CATEGORY_FILTER_VALUE,
  matchesCategoryQuickFilter
} from '../../features/transactions/model/categoryQuickFilter';
import { matchesStatusQuickFilter } from '../../features/transactions/model/statusQuickFilter';
import { CategoryLabel } from '../../features/transactions/components/CategoryLabel';
import { buildCategoryLabels, buildCategoryLabelIndex } from '../../shared/lib/categoryLabels';
import { suggestCategoryFromRules } from '../../shared/lib/categoryLearning';
import {
  exportTransactionsPdf,
  type BulkPrintTemplate
} from '../../features/transactions/model/exportTransactionsPdf';
import { evaluateCalculatorExpression } from '../../features/transactions/model/calculator';
import { buildPieGradient } from '../../features/transactions/model/chartUtils';
import {
  getDailyFlexibleBudget,
  getQuickAddDailySpending
} from '../../features/transactions/model/quickAddSummary';
import {
  buildBulkPrintStyles,
  printHtmlWithIframe
} from '../../features/transactions/model/printUtils';
import { PrintPreviewDialog } from '../../features/transactions/ui/PrintPreviewDialog';
import {
  txTypeLabel,
  txStatusLabel,
  maskShareText,
  buildTransactionShareText,
  type BillShareTemplate
} from '../../features/transactions/model/shareUtils';
import {
  buildTransactionFilterParams,
  resolveDateRange,
  useTransactionFilters
} from '../../features/transactions/hooks/useTransactionFilters';
import { Category } from '../../entities/category/types';
import {
  TransactionAttachmentItem,
  TransactionItem,
  TransactionSource,
  TransactionType
} from '../../entities/transaction/types';
import { useAiSettings } from '../../shared/store/useAiSettings';
import { useSmartBudgetStore } from '../../shared/store/useSmartBudgetStore';
import { useAuth } from '../../features/auth/ui/authContext';
import {
  clearQuickTransactionDraft,
  readQuickTransactionDraft,
  writeQuickTransactionDraft,
  type QuickTransactionDraft
} from '../transaction-edit/transactionDraft';
import { useDialogFocus } from '../../shared/lib/useDialogFocus';
import { roundMoney } from '../../shared/lib/money';

const DEFAULT_PAGE_SIZE = 8;
const PAGE_SIZE_OPTIONS = [8, 20, 50, 100] as const;
const TX_PAGE_SIZE_KEY = 'ledgerflow.transactions.pageSize';
type BillSource = 'wechat' | 'alipay';

const DEFAULT_QUICK_FILTERS: TransactionQuickFilters = {
  date: '',
  type: 'all',
  status: 'all',
  category: '',
  account: '',
  amountMin: '',
  amountMax: '',
  tags: '',
  merchant: '',
  location: '',
  orderNo: '',
  merchantOrderNo: '',
  note: ''
};

const TX_SEARCH_HISTORY_KEY = 'ledgerflow.transactions.searchHistory';
const TX_SIDE_PANEL_VISIBLE_KEY = 'ledgerflow.transactions.sidePanelVisible';

function easeOutCubic(t: number) {
  const p = Math.min(Math.max(t, 0), 1);
  return 1 - (1 - p) ** 3;
}

function extractLocation(note: string): string {
  const match = note.match(/(?:@|在|于|地点[:：])\s*([\u4e00-\u9fa5A-Za-z0-9·\-\s]{2,20})/);
  return match?.[1]?.trim() || '';
}

const DEFAULT_VISIBLE_COLUMNS: Record<TransactionColumnKey, boolean> = {
  date: true,
  type: true,
  status: true,
  category: true,
  account: true,
  amount: true,
  orderNo: false,
  merchantOrderNo: false,
  note: true
};

const DEFAULT_COLUMN_ORDER: TransactionColumnKey[] = [
  'date',
  'type',
  'status',
  'category',
  'account',
  'amount',
  'orderNo',
  'merchantOrderNo',
  'note'
];

const buildColumnOptions = (
  tf: TfFallback
): Array<{ key: TransactionColumnKey; label: string }> => [
  { key: 'date', label: tf('transactions.table.col.date', '日期') },
  { key: 'type', label: tf('transactions.table.col.type', '类型') },
  { key: 'status', label: tf('transactions.table.col.status', '交易状态') },
  { key: 'category', label: tf('transactions.table.col.category', '分类') },
  { key: 'account', label: tf('transactions.table.col.account', '账户') },
  { key: 'amount', label: tf('transactions.table.col.amount', '金额') },
  { key: 'orderNo', label: tf('transactions.table.col.orderNo', '交易订单号') },
  { key: 'merchantOrderNo', label: tf('transactions.table.col.merchantOrderNo', '商家订单号') },
  { key: 'note', label: tf('transactions.table.col.note', '备注') }
];

const TX_VISIBLE_COLUMNS_KEY = 'ledgerflow.transactions.visibleColumns';
const TX_COLUMN_ORDER_KEY = 'ledgerflow.transactions.columnOrder';
const TX_COLUMN_WIDTHS_KEY = 'ledgerflow.transactions.columnWidths';

function restoreRecordState<K extends string>(
  storageKey: string,
  defaults: Record<K, boolean>
): Record<K, boolean> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<K, boolean>>;
    const next = { ...defaults };
    (Object.keys(defaults) as K[]).forEach((key) => {
      if (typeof parsed[key] === 'boolean') {
        next[key] = Boolean(parsed[key]);
      }
    });
    return next;
  } catch {
    return defaults;
  }
}

function restorePageSize(): number {
  try {
    const raw = window.localStorage.getItem(TX_PAGE_SIZE_KEY);
    if (!raw) return DEFAULT_PAGE_SIZE;
    const parsed = Number(raw);
    return PAGE_SIZE_OPTIONS.includes(parsed as (typeof PAGE_SIZE_OPTIONS)[number])
      ? parsed
      : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

function restoreSidePanelVisible(): boolean {
  try {
    const raw = window.localStorage.getItem(TX_SIDE_PANEL_VISIBLE_KEY);
    if (raw === null) {
      return false;
    }
    return raw !== '0';
  } catch {
    return false;
  }
}

function restoreColumnOrder(storageKey: string): TransactionColumnKey[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return DEFAULT_COLUMN_ORDER;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_COLUMN_ORDER;
    const valid = parsed.filter((item): item is TransactionColumnKey =>
      DEFAULT_COLUMN_ORDER.includes(item as TransactionColumnKey)
    );
    if (valid.length !== DEFAULT_COLUMN_ORDER.length) return DEFAULT_COLUMN_ORDER;
    return valid;
  } catch {
    return DEFAULT_COLUMN_ORDER;
  }
}

function restoreColumnWidths(storageKey: string): Partial<Record<TransactionColumnKey, number>> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next: Partial<Record<TransactionColumnKey, number>> = {};
    DEFAULT_COLUMN_ORDER.forEach((key) => {
      const value = Number(parsed[key]);
      if (Number.isFinite(value) && value === clampColumnWidth(key, value)) {
        next[key] = Math.round(value);
      }
    });
    return next;
  } catch {
    return {};
  }
}

/**
 * 只做兜底校验:解析器已经依次用「用户规则 → 关键词 → 默认分类」算出了 categoryId,
 * 这里不能再跑第二套规则覆盖它。只确认该分类仍存在,否则回退到默认分类。
 *
 * 旧实现在这里又跑了一份三关键词规则,结果学习规则刚命中的分类会被静态关键词覆盖,
 * 导入预检看到的是 A、真正写入的却是 B。
 */
function resolveImportedCategoryId(
  item: { categoryId?: string },
  categories: Category[],
  fallbackCategoryId: string
): string {
  if (item.categoryId && categories.some((category) => category.id === item.categoryId)) {
    return item.categoryId;
  }
  return fallbackCategoryId;
}

function detectSource(
  source: TransactionSource | undefined,
  note: string,
  tags: string[] | undefined
): TransactionSource {
  if (source) {
    return source;
  }
  const combined = `${note} ${(tags || []).join(' ')}`;
  if (/微信|wechat/i.test(combined)) {
    return 'wechat';
  }
  if (/支付宝|alipay/i.test(combined)) {
    return 'alipay';
  }
  if (/AI|识别/i.test(combined)) {
    return 'ai';
  }
  return 'manual';
}

function getQuickAddAmountFontSize(value: string) {
  const characterCount = value.replace(/\s/g, '').length;
  return Math.max(20, Math.min(48, Math.floor(340 / Math.max(1, characterCount))));
}

function inferCategoryIdByTransaction(
  transaction: { note: string; tags: string[]; type: string },
  categories: Category[],
  fallbackCategoryId?: string
) {
  const text = `${transaction.note || ''} ${(transaction.tags || []).join(' ')}`.toLowerCase();
  const rules: Array<{ pattern: RegExp; names: string[] }> = [
    { pattern: /餐|外卖|奶茶|咖啡|food|meal|restaurant/, names: ['餐饮', '美食'] },
    { pattern: /地铁|公交|打车|滴滴|交通|taxi|metro|bus/, names: ['交通', '出行', '打车'] },
    { pattern: /电影|影院|演出|娱乐|movie|cinema/, names: ['电影', '娱乐'] }
  ];

  for (const rule of rules) {
    if (!rule.pattern.test(text)) continue;
    const matched = categories.find((item) =>
      rule.names.some((name) => item.name.toLowerCase().includes(name.toLowerCase()))
    );
    if (matched) return matched.id;
  }

  if (transaction.type === 'income') {
    const income = categories.find((item) => /收入|工资/.test(item.name));
    if (income) return income.id;
  }

  return fallbackCategoryId || categories[0]?.id || '';
}

function parseAiCategoryName(raw: string): string {
  try {
    const parsed = JSON.parse(extractJsonString(raw)) as { category?: unknown };
    if (typeof parsed?.category === 'string') {
      return parsed.category.trim();
    }
  } catch {
    // ignore
  }
  return '';
}

/** 将交易按“可判重 key”分组：订单号 > 商家订单号 > 内容指纹。 */
export function TransactionsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const tf = useTFallback();
  const columnOptions = useMemo(() => buildColumnOptions(tf), [tf]);
  const { user } = useAuth();
  const transactions = useFinanceStore((s) => s.transactions);
  const categories = useFinanceStore((s) => s.categories);
  const categoryLearningRules = useFinanceStore((s) => s.categoryLearningRules);
  /** 一级分类筛选时,把子分类的交易一起算进来。 */
  const childCategoryIdsByParent = useMemo(() => {
    const map = new Map<string, string[]>();
    categories.forEach((item) => {
      if (!item.parentId) return;
      const list = map.get(item.parentId) || [];
      list.push(item.id);
      map.set(item.parentId, list);
    });
    return map;
  }, [categories]);
  const accounts = useFinanceStore((s) => s.accounts);
  const addTransaction = useFinanceStore((s) => s.addTransaction);
  const updateTransaction = useFinanceStore((s) => s.updateTransaction);
  const recordCategoryCorrection = useFinanceStore((s) => s.recordCategoryCorrection);
  const removeTransaction = useFinanceStore((s) => s.removeTransaction);
  const restoreTransaction = useFinanceStore((s) => s.restoreTransaction);
  const refundTransaction = useFinanceStore((s) => s.refundTransaction);
  const clearAllAccountBills = useFinanceStore((s) => s.clearAllAccountBills);
  const recordCategoryRuleApplications = useFinanceStore((s) => s.recordCategoryRuleApplications);
  const confirmedSmartBudgetPlan = useSmartBudgetStore((s) => s.confirmedPlan);

  const aiBaseUrl = useAiSettings((s) => s.baseUrl);
  const aiApiKey = useAiSettings((s) => s.apiKey);
  const aiModel = useAiSettings((s) => s.model);
  const bulkRecategorizeConcurrency = useAiSettings((s) => s.bulkRecategorizeConcurrency);

  const {
    filters,
    isFiltered,
    setKeyword,
    setType,
    setSource,
    setDatePreset,
    setDateFrom,
    setDateTo,
    setPage,
    clearFilters
  } = useTransactionFilters();

  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [importSource, setImportSource] = useState<BillSource | null>(null);
  const [importMode, setImportMode] = useState<BillImportMode>('incremental');
  const [importCenterOpen, setImportCenterOpen] = useState(false);
  const [importHighlight, setImportHighlight] = useState<BillSource | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [pendingRefundTransactionId, setPendingRefundTransactionId] = useState<string | null>(null);
  /** 空字符串表示「退剩余全部」,填了数字则按部分退款处理。 */
  const [pendingRefundAmountInput, setPendingRefundAmountInput] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  /** 批量打印的预览内容:先生成 HTML 给用户看,确认后才真正打印。 */
  const [printPreview, setPrintPreview] = useState<{ html: string; preferPdf: boolean } | null>(
    null
  );
  const [aiRecategorizingId, setAiRecategorizingId] = useState<string | null>(null);
  const [bulkAiRecategorizing, setBulkAiRecategorizing] = useState(false);
  const [bulkAiProgress, setBulkAiProgress] = useState<{
    visible: boolean;
    processed: number;
    total: number;
    changed: number;
    fallbackChanged: number;
    aborted: number;
  }>({
    visible: false,
    processed: 0,
    total: 0,
    changed: 0,
    fallbackChanged: 0,
    aborted: 0
  });
  const [bulkSelectionEnabled, setBulkSelectionEnabled] = useState(false);
  const [highlightId, setHighlightId] = useState<string>('');
  const [privacyMode, setPrivacyMode] = useState(false);
  const [bulkPrintTemplate, setBulkPrintTemplate] = useState<BulkPrintTemplate>('full');
  const [bulkExportingPdf, setBulkExportingPdf] = useState(false);
  const [bulkPrintFields, setBulkPrintFields] = useState({
    includeAccount: true,
    includeNote: true,
    includeOrderNo: false,
    includeTags: false
  });
  const [importNotice, setImportNotice] = useState<{
    visible: boolean;
    message: string;
    variant: ToastVariant;
  }>({
    visible: false,
    message: '',
    variant: 'success'
  });
  const [importReportText, setImportReportText] = useState('');
  const [toast, setToast] = useState<{
    visible: boolean;
    message: string;
    variant: ToastVariant;
    /** 仅删除 / 撤销这类让原按钮或行消失的操作，才把焦点交给提示。 */
    focus: boolean;
  }>({
    visible: false,
    message: '',
    variant: 'success',
    focus: false
  });
  /*
   * 提示条上的「撤销」到底撤销什么。以前只记了「刚新增的那一笔」,
   * 删除交易只弹一句「已移入回收站」,想反悔只能自己去回收站翻。
   */
  const [toastUndo, setToastUndo] = useState<
    { kind: 'add'; transactionId: string } | { kind: 'delete'; transactionIds: string[] } | null
  >(null);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    source: BillSource;
    mode: BillImportMode;
    normalizedParsed: Omit<TransactionItem, 'id'>[];
    categoryInferences: BillCategoryInference[];
    result: ApplyBillImportModeResult;
    parseSummary: BillImportParseSummary;
  } | null>(null);
  const [importPreviewQuery, setImportPreviewQuery] = useState('');
  const [importPreviewSourceFilter, setImportPreviewSourceFilter] = useState<
    'all' | 'rule' | 'keyword' | 'default' | 'preserved'
  >('all');
  /*
   * 「检查重复账单」是两步选择,原来靠两个 window.confirm 承担,而且第一个的
   * 「取消」其实是「进入下一步」。现在改成两步弹层:按钮直接写清动作。
   */
  const [dedupeGroups, setDedupeGroups] = useState<string[][]>([]);
  const [dedupeCount, setDedupeCount] = useState(0);
  const [dedupeStep, setDedupeStep] = useState<'idle' | 'overwrite' | 'delete'>('idle');
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [shareTemplate, setShareTemplate] = useState<BillShareTemplate>('full');
  const [shareIncludeNote, setShareIncludeNote] = useState(true);
  const [shareIncludeAttachments, setShareIncludeAttachments] = useState(true);
  const [shareIncludeAccount, setShareIncludeAccount] = useState(true);

  const [quickFilters, setQuickFilters] = useState<TransactionQuickFilters>(DEFAULT_QUICK_FILTERS);
  const [columnFiltersOpen, setColumnFiltersOpen] = useState(false);

  useEffect(() => {
    const note = searchParams.get('note') ?? '';
    const tags = searchParams.get('tags') ?? '';
    if (!note && !tags) {
      return;
    }

    setQuickFilters((prev) => {
      const nextNote = note || prev.note;
      const nextTags = tags || prev.tags;
      if (prev.note === nextNote && prev.tags === nextTags) {
        return prev;
      }
      return {
        ...prev,
        note: nextNote,
        tags: nextTags
      };
    });
    setPage(1);
  }, [searchParams, setPage]);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(TX_SEARCH_HISTORY_KEY);
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      return Array.isArray(parsed) ? parsed.filter(Boolean).slice(0, 8) : [];
    } catch {
      return [];
    }
  });
  const [sortKey, setSortKey] = useState<TransactionSortKey>('date');
  const [sortDirection, setSortDirection] = useState<TransactionSortDirection>('desc');
  const [visibleColumns, setVisibleColumns] = useState<Record<TransactionColumnKey, boolean>>(() =>
    restoreRecordState<TransactionColumnKey>(TX_VISIBLE_COLUMNS_KEY, DEFAULT_VISIBLE_COLUMNS)
  );
  const [columnOrder, setColumnOrder] = useState<TransactionColumnKey[]>(() =>
    restoreColumnOrder(TX_COLUMN_ORDER_KEY)
  );
  const [columnWidths, setColumnWidths] = useState<Partial<Record<TransactionColumnKey, number>>>(
    () => restoreColumnWidths(TX_COLUMN_WIDTHS_KEY)
  );
  // 页大小允许用户按账单密度自由切换，长列表下减少翻页成本。
  const [pageSize, setPageSize] = useState<number>(() => restorePageSize());
  const initialQuickDraft = useMemo(
    () => readQuickTransactionDraft(user.ledgerUserId),
    [user.ledgerUserId]
  );
  const quickAddDefaultDate = useMemo(() => toLocalDateKey(new Date()), []);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddType, setQuickAddType] = useState<TransactionType>(
    initialQuickDraft?.type ?? 'expense'
  );
  const [quickAddCategoryId, setQuickAddCategoryId] = useState(initialQuickDraft?.categoryId ?? '');
  const [quickAddAccountId, setQuickAddAccountId] = useState(initialQuickDraft?.accountId ?? '');
  const [quickAddAmount, setQuickAddAmount] = useState('');
  const [quickAddExpression, setQuickAddExpression] = useState(initialQuickDraft?.expression ?? '');
  const [quickAddCalculatedAmount, setQuickAddCalculatedAmount] = useState<number | null>(null);
  const [quickAddDate, setQuickAddDate] = useState(initialQuickDraft?.date ?? quickAddDefaultDate);
  const [quickAddNote, setQuickAddNote] = useState(initialQuickDraft?.note ?? '');
  const [quickAddRuleAppliedId, setQuickAddRuleAppliedId] = useState('');
  const [quickAddErrorKey, setQuickAddErrorKey] = useState('');
  const [quickAddDraftStatus, setQuickAddDraftStatus] = useState(
    initialQuickDraft ? tf('txPage.quickAdd.draftRestored', '已恢复未完成草稿') : ''
  );
  const quickAddAmountInputRef = useRef<HTMLTextAreaElement | null>(null);
  const quickAddDrawerRef = useRef<HTMLElement | null>(null);
  const shareDialogRef = useRef<HTMLElement | null>(null);
  const saveQuickAddRef = useRef<(keepOpen?: boolean) => void>(() => {});
  const [tablePanelWidth, setTablePanelWidth] = useState(860);
  /* 分栏上限跟着容器宽度变(右侧至少留 SPLIT_MIN_RIGHT_WIDTH),
     键盘调宽时要用它当 aria-valuemax,所以单独记一份。 */
  const [splitMaxLeftWidth, setSplitMaxLeftWidth] = useState(1200);
  const [sidePanelVisible, setSidePanelVisible] = useState(() => restoreSidePanelVisible());
  const [pieAnimationProgress, setPieAnimationProgress] = useState(1);
  const [splitLayoutStacked, setSplitLayoutStacked] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(SPLIT_STACK_MEDIA_QUERY).matches : false
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const splitLayoutRef = useRef<HTMLDivElement | null>(null);
  const importSourceRef = useRef<BillSource | null>(null);
  const importFileRequestRef = useRef(0);
  const bulkAiRecategorizingRef = useRef(false);
  const bulkAiCancelRequestedRef = useRef(false);
  const bulkAiAbortControllersRef = useRef<Set<AbortController>>(new Set());
  const singleAiRequestRef = useRef(0);

  const dateRange = useMemo(() => resolveDateRange(filters), [filters]);

  useEffect(() => {
    if (
      filters.datePreset === 'custom' &&
      dateRange.from &&
      dateRange.to &&
      dateRange.from > dateRange.to
    ) {
      setErrorMessage(
        tf('txPage.error.invalidDateRange', '自定义日期范围无效：开始日期不能晚于结束日期。')
      );
      return;
    }
    setErrorMessage('');
  }, [filters.datePreset, dateRange.from, dateRange.to, tf]);

  useEffect(() => {
    setLoading(true);
    const timer = window.setTimeout(() => setLoading(false), 180);
    return () => window.clearTimeout(timer);
  }, [
    filters.keyword,
    filters.type,
    filters.source,
    filters.datePreset,
    filters.dateFrom,
    filters.dateTo,
    filters.page
  ]);

  useEffect(() => {
    if (!importNotice.visible) {
      return;
    }
    const timer = window.setTimeout(() => {
      setImportNotice((prev) => ({ ...prev, visible: false }));
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [importNotice.visible]);

  useEffect(() => {
    window.localStorage.setItem(TX_VISIBLE_COLUMNS_KEY, JSON.stringify(visibleColumns));
  }, [visibleColumns]);

  useEffect(() => {
    window.localStorage.setItem(TX_COLUMN_ORDER_KEY, JSON.stringify(columnOrder));
  }, [columnOrder]);

  useEffect(() => {
    window.localStorage.setItem(TX_PAGE_SIZE_KEY, String(pageSize));
  }, [pageSize]);

  useEffect(() => {
    window.localStorage.setItem(TX_COLUMN_WIDTHS_KEY, JSON.stringify(columnWidths));
  }, [columnWidths]);

  useEffect(() => {
    window.localStorage.setItem(TX_SEARCH_HISTORY_KEY, JSON.stringify(searchHistory));
  }, [searchHistory]);

  useEffect(() => {
    window.localStorage.setItem(TX_SIDE_PANEL_VISIBLE_KEY, sidePanelVisible ? '1' : '0');
  }, [sidePanelVisible]);

  useEffect(() => {
    const categoryId = searchParams.get('categoryId') ?? '';
    if (!categoryId) {
      return;
    }

    // 「未分类」是列表里的一个正式筛选项(哨兵值),它不对应任何分类 id ——
    // 之前这里只认真实分类,于是助手「待分类交易」卡片点过来是没反应的。
    const hasCategory = categories.some((item) => item.id === categoryId);
    if (!hasCategory && categoryId !== EMPTY_CATEGORY_FILTER_VALUE) {
      return;
    }

    setQuickFilters((prev) =>
      prev.category === categoryId ? prev : { ...prev, category: categoryId }
    );
    setPage(1);
  }, [categories, searchParams, setPage]);

  useEffect(() => {
    if (quickAddOpen) {
      return;
    }

    const quickAddFlag = searchParams.get('quickAdd');
    if (quickAddFlag !== '1') {
      return;
    }

    setSelectedId(null);
    setQuickAddErrorKey('');
    setQuickAddOpen(true);

    const next = new URLSearchParams(searchParams);
    next.delete('quickAdd');
    setSearchParams(next, { replace: true });
  }, [quickAddOpen, searchParams, setSearchParams]);

  useEffect(() => {
    const importTarget = searchParams.get('import');
    if (!importTarget) return;
    setImportHighlight(
      importTarget === 'wechat' || importTarget === 'alipay' ? importTarget : null
    );
    setImportCenterOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('import');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const filteredRows = useMemo(() => {
    return transactions.filter((item) => {
      const byType = filters.type === 'all' ? true : item.type === filters.type;
      const source = detectSource(item.source, item.note, item.tags);
      const bySource = filters.source === 'all' ? true : source === filters.source;
      const byKeyword =
        filters.keyword.trim().length === 0 ||
        item.note.toLowerCase().includes(filters.keyword.toLowerCase()) ||
        (item.tags || []).join(',').toLowerCase().includes(filters.keyword.toLowerCase());

      let byDate = true;
      if (dateRange.from && dateRange.to) {
        const day = resolveTransactionLocalDay(item.date);
        byDate = day >= dateRange.from && day <= dateRange.to;
      }

      return byType && bySource && byKeyword && byDate;
    });
  }, [transactions, filters.type, filters.source, filters.keyword, dateRange.from, dateRange.to]);

  const mappedRows: TransactionRowView[] = useMemo(() => {
    // 每行都 categories.find / accounts.find 是 O(流水 × 分类);改成先建 Map 再查。
    const categoryNameById = new Map(categories.map((item) => [item.id, item.name]));
    const accountNameById = new Map(accounts.map((item) => [item.id, item.name]));
    return filteredRows.map((item) => ({
      item,
      // 分类被删除后引用会被清成 '',这类记录在导出与图表里都显示「未分类」,
      // 列表此前显示 '-' —— 与确认弹层的承诺(「归入未分类」)和导出对不上。
      categoryName:
        categoryNameById.get(item.categoryId) ||
        tf('transactions.table.filter.uncategorized', '未分类'),
      accountName: accountNameById.get(item.accountId) ?? '-'
    }));
  }, [accounts, categories, filteredRows, tf]);

  const quickFilteredRows = useMemo(() => {
    const dateFilter = quickFilters.date.trim().toLowerCase();
    const categoryFilter = quickFilters.category.trim();
    const statusFilter = quickFilters.status;
    const accountFilter = quickFilters.account.trim().toLowerCase();
    const amountMinRaw = quickFilters.amountMin.trim();
    const amountMin = Number(amountMinRaw);
    /**
     * 根因说明：
     * Number('') === 0，之前在“金额筛选框留空”时被误判为有效条件，
     * 导致列表隐式追加“金额必须等于 0”，于是出现“交易记录为空”。
     */
    const hasAmountMin = amountMinRaw.length > 0 && Number.isFinite(amountMin);
    const amountMaxRaw = quickFilters.amountMax.trim();
    const amountMax = Number(amountMaxRaw);
    const hasAmountMax = amountMaxRaw.length > 0 && Number.isFinite(amountMax);
    const tagsFilter = quickFilters.tags.trim().toLowerCase();
    const merchantFilter = quickFilters.merchant.trim().toLowerCase();
    const locationFilter = quickFilters.location.trim().toLowerCase();
    const orderNoFilter = quickFilters.orderNo.trim().toLowerCase();
    const merchantOrderNoFilter = quickFilters.merchantOrderNo.trim().toLowerCase();
    const noteFilter = quickFilters.note.trim().toLowerCase();

    return mappedRows.filter((row) => {
      const rowDay = resolveTransactionLocalDay(row.item.date);
      const typePass = quickFilters.type === 'all' ? true : row.item.type === quickFilters.type;
      const statusPass = matchesStatusQuickFilter(statusFilter, row.item.status);
      const categoryPass = matchesCategoryQuickFilter(
        categoryFilter,
        row.item.categoryId,
        childCategoryIdsByParent.get(categoryFilter) || []
      );
      const accountPass = !accountFilter || row.item.accountId === accountFilter;
      const orderNoPass =
        !orderNoFilter || (row.item.orderNo || '').toLowerCase().includes(orderNoFilter);
      const merchantOrderNoPass =
        !merchantOrderNoFilter ||
        (row.item.merchantOrderNo || '').toLowerCase().includes(merchantOrderNoFilter);
      const tagsPass =
        !tagsFilter || (row.item.tags || []).join(',').toLowerCase().includes(tagsFilter);
      const merchantPass =
        !merchantFilter ||
        (row.item.note || '').toLowerCase().includes(merchantFilter) ||
        (row.item.merchantOrderNo || '').toLowerCase().includes(merchantFilter);
      const locationText = extractLocation(row.item.note).toLowerCase();
      const locationPass =
        !locationFilter ||
        locationText.includes(locationFilter) ||
        (row.item.note || '').toLowerCase().includes(`在${locationFilter}`);
      const notePass = !noteFilter || (row.item.note || '').toLowerCase().includes(noteFilter);
      const amountPass =
        (!hasAmountMin || row.item.amount >= amountMin) &&
        (!hasAmountMax || row.item.amount <= amountMax);

      return (
        (!dateFilter || rowDay === dateFilter) &&
        typePass &&
        statusPass &&
        categoryPass &&
        accountPass &&
        amountPass &&
        tagsPass &&
        merchantPass &&
        locationPass &&
        orderNoPass &&
        merchantOrderNoPass &&
        notePass
      );
    });
  }, [childCategoryIdsByParent, mappedRows, quickFilters]);

  const sortedRows = useMemo(() => {
    const rows = [...quickFilteredRows];
    // 排序键只算一次(原先把 new Date()/localeCompare 放在比较函数里,1 万条约 12 万次比较),
    // 规则不变,见 features/transactions/model/rowSort.ts。
    rows.sort(buildTransactionRowComparator(rows, sortKey, sortDirection));
    return rows;
  }, [quickFilteredRows, sortDirection, sortKey]);

  const pages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const page = Math.min(filters.page, pages);

  useEffect(() => {
    if (filters.page > pages) {
      setPage(pages);
    }
  }, [filters.page, pages, setPage]);

  const viewRows = sortedRows.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    const highlight = searchParams.get('highlight') ?? '';
    if (!highlight) {
      return;
    }

    const targetIndex = sortedRows.findIndex((row) => row.item.id === highlight);
    if (targetIndex >= 0) {
      const targetPage = Math.floor(targetIndex / pageSize) + 1;
      if (targetPage !== page && targetPage <= pages) {
        const next = buildTransactionFilterParams({ ...filters, page: targetPage });
        next.set('highlight', highlight);
        setSearchParams(next, { replace: true });
      }
    }
    setHighlightId(highlight);
    const rowTimer = window.setTimeout(
      () => {
        const row = document.getElementById(`transaction-row-${highlight}`);
        row?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'center' });
      },
      targetIndex >= 0 ? 240 : 180
    );

    const clearTimer = window.setTimeout(() => {
      setHighlightId('');
      const next = new URLSearchParams(searchParams);
      next.delete('highlight');
      setSearchParams(next, { replace: true });
    }, 1200);

    return () => {
      window.clearTimeout(rowTimer);
      window.clearTimeout(clearTimer);
    };
  }, [filters, page, pageSize, pages, searchParams, setSearchParams, sortedRows]);

  const currentBillSummary = useMemo<{
    income: number;
    expense: number;
    net: number;
    count: number;
    maxExpense: TransactionRowView | null;
  }>(() => {
    const summary = summarizeTransactions(sortedRows.map((row) => row.item));
    let maxExpense: TransactionRowView | null = null;

    sortedRows.forEach((row) => {
      const amount = Number(row.item.amount || 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return;
      }
      if (
        (row.item.type === 'expense' ||
          row.item.type === 'repayment' ||
          row.item.type === 'budget') &&
        row.item.adjustmentKind !== 'refund' &&
        row.item.adjustmentKind !== 'reversal'
      ) {
        if (!maxExpense || amount > maxExpense.item.amount) {
          maxExpense = row;
        }
      }
    });

    return {
      income: summary.incomeTotal,
      expense: summary.expenseTotal,
      net: summary.netTotal,
      count: sortedRows.length,
      maxExpense
    };
  }, [sortedRows]);

  const selected = useMemo(
    () => transactions.find((item) => item.id === selectedId) ?? null,
    [transactions, selectedId]
  );

  const selectedRelatedOrigin = useMemo(() => {
    if (!selected?.refundOfTransactionId) {
      return null;
    }
    return transactions.find((item) => item.id === selected.refundOfTransactionId) ?? null;
  }, [selected, transactions]);

  const pendingRefundTransaction = useMemo(() => {
    if (!pendingRefundTransactionId) {
      return null;
    }
    return transactions.find((item) => item.id === pendingRefundTransactionId) ?? null;
  }, [pendingRefundTransactionId, transactions]);

  const pendingRefundedAmount = useMemo(() => {
    if (!pendingRefundTransaction) {
      return 0;
    }
    return transactions.reduce((sum, item) => {
      if (
        item.refundOfTransactionId !== pendingRefundTransaction.id ||
        (item.adjustmentKind !== 'refund' && item.adjustmentKind !== 'reversal')
      ) {
        return sum;
      }
      return sum + (Number(item.amount) || 0);
    }, 0);
  }, [pendingRefundTransaction, transactions]);

  const pendingRefundRemainingAmount = useMemo(() => {
    if (!pendingRefundTransaction) {
      return 0;
    }
    return Math.max(
      0,
      roundMoney(Number(pendingRefundTransaction.amount || 0) - pendingRefundedAmount)
    );
  }, [pendingRefundTransaction, pendingRefundedAmount]);

  /**
   * 本次实际退款金额。留空表示退「剩余可退」全部;填了就按部分退款,
   * 并夹在 (0, 剩余可退] 之间,避免超出可退额度。
   */
  const pendingRefundThisAmount = useMemo(() => {
    const parsed = Number(pendingRefundAmountInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return pendingRefundRemainingAmount;
    }
    return Math.min(pendingRefundRemainingAmount, roundMoney(parsed));
  }, [pendingRefundAmountInput, pendingRefundRemainingAmount]);

  const selectedRefundChildren = useMemo(() => {
    if (!selected) {
      return [];
    }
    return transactions.filter(
      (item) => item.refundOfTransactionId === selected.id && isTransactionRefundLike(item)
    );
  }, [selected, transactions]);

  const selectedCategoryName = selected
    ? (categories.find((item) => item.id === selected.categoryId)?.name ?? '-')
    : '-';
  const selectedAccountName = selected
    ? (accounts.find((item) => item.id === selected.accountId)?.name ?? '-')
    : '-';

  /**
   * 这里同时写 state + ref：
   * state 用于 UI，ref 用于规避“点击后立即选文件”时的异步时序竞态。
   */
  const openImport = (source: BillSource) => {
    setImportCenterOpen(false);
    setImportHighlight(null);
    importSourceRef.current = source;
    setImportSource(source);
    fileInputRef.current?.click();
  };

  const openImportCenter = (source?: BillSource | null) => {
    setImportHighlight(source ?? null);
    setImportCenterOpen(true);
  };

  const closeImportCenter = () => {
    setImportCenterOpen(false);
    setImportHighlight(null);
  };

  const showToast = useCallback((message: string, variant: ToastVariant, focus = false) => {
    setToastUndo(null);
    setToast({ visible: true, message, variant, focus });
  }, []);

  /**
   * 编辑页保存成功后通过路由 state 传来一条提示(见 TransactionEditPage 的保存逻辑)。
   *
   * 编辑页原来保存成功只是跳回列表、没有任何反馈,用户只能自己翻找那笔改没改;
   * 而失败时反而有提示 —— 成功路径比失败路径还安静,是不对的。
   *
   * 消费后立刻把 state 清掉:否则浏览器后退/前进回到这条历史记录时,toast 会重复弹。
   */
  useEffect(() => {
    const notice = (location.state as { notice?: string } | null)?.notice;
    if (!notice) return;
    showToast(notice, 'success');
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location.state, location.pathname, location.search, navigate, showToast]);

  /**
   * 全局快捷键「/」把焦点交给关键词搜索框:跳到交易页只是第一步,
   * 用户按 / 的意图是立刻输入关键词。消费后清掉 state,避免后退时再次抢焦点。
   */
  useEffect(() => {
    const focusKeyword = (location.state as { focusKeyword?: boolean } | null)?.focusKeyword;
    if (!focusKeyword) return;
    const keywordInput = document.getElementById('tx-filter-keyword');
    if (keywordInput instanceof HTMLInputElement) {
      keywordInput.focus();
      keywordInput.select();
    }
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location.state, location.pathname, location.search, navigate]);

  const handleAttachmentUploaded = useCallback(
    (attachment: TransactionAttachmentItem) => {
      if (!selected) {
        return;
      }
      updateTransaction(selected.id, {
        ...selected,
        attachments: [attachment, ...(selected.attachments || [])]
      });
    },
    [selected, updateTransaction]
  );

  const handleAttachmentUploadStatus = useCallback(
    (message: string, tone: 'success' | 'error' | 'warning') => {
      showToast(message, tone);
    },
    [showToast]
  );

  const quickAddCategoryOptions = useMemo(() => {
    const matched = categories.filter(
      (item) => !item.kind || item.kind === (quickAddType === 'income' ? 'income' : 'expense')
    );
    return matched.length > 0 ? matched : categories;
  }, [categories, quickAddType]);
  const quickCategoryLabels = useMemo(
    () => buildCategoryLabels(quickAddCategoryOptions, tf('txPage.chart.uncategorized', '未分类')),
    [quickAddCategoryOptions, tf]
  );
  const quickAddRuleSuggestion = useMemo(() => {
    if (!quickAddOpen || !quickAddNote.trim()) return null;
    const numericAmount = Number(quickAddAmount);
    const suggestion = suggestCategoryFromRules(
      {
        type: quickAddType,
        note: quickAddNote,
        amount: Number.isFinite(numericAmount) && numericAmount > 0 ? numericAmount : undefined
      },
      categoryLearningRules
    );
    if (!suggestion || suggestion.categoryId === quickAddCategoryId) return null;
    const category = quickAddCategoryOptions.find((item) => item.id === suggestion.categoryId);
    if (!category) return null;
    return {
      categoryId: suggestion.categoryId,
      categoryName: quickCategoryLabels.get(suggestion.categoryId) || category.name,
      token: suggestion.token,
      ruleId: suggestion.ruleId
    };
  }, [
    categoryLearningRules,
    quickAddAmount,
    quickAddCategoryId,
    quickAddCategoryOptions,
    quickAddNote,
    quickAddOpen,
    quickAddType,
    quickCategoryLabels
  ]);

  useEffect(() => {
    if (quickAddCategoryOptions.length === 0) {
      setQuickAddCategoryId('');
      return;
    }
    if (!quickAddCategoryOptions.some((item) => item.id === quickAddCategoryId)) {
      setQuickAddCategoryId(quickAddCategoryOptions[0].id);
    }
  }, [quickAddCategoryId, quickAddCategoryOptions]);

  useEffect(() => {
    if (!accounts.length) {
      setQuickAddAccountId('');
      return;
    }
    if (!accounts.some((item) => item.id === quickAddAccountId)) {
      setQuickAddAccountId(accounts[0].id);
    }
  }, [accounts, quickAddAccountId]);

  const quickAddDraftHasContent = Boolean(
    quickAddExpression.trim() ||
    quickAddNote.trim() ||
    quickAddType !== 'expense' ||
    quickAddCategoryId !== (quickAddCategoryOptions[0]?.id ?? '') ||
    quickAddAccountId !== (accounts[0]?.id ?? '') ||
    quickAddDate !== quickAddDefaultDate
  );

  useEffect(() => {
    if (!quickAddDraftHasContent) {
      clearQuickTransactionDraft(user.ledgerUserId);
      return;
    }
    const draft: QuickTransactionDraft = {
      type: quickAddType === 'income' ? 'income' : 'expense',
      categoryId: quickAddCategoryId,
      accountId: quickAddAccountId,
      expression: quickAddExpression,
      date: quickAddDate,
      note: quickAddNote
    };
    writeQuickTransactionDraft(user.ledgerUserId, draft);
    setQuickAddDraftStatus(tf('txPage.quickAdd.draftSaved', '草稿已自动保存'));
  }, [
    accounts,
    quickAddAccountId,
    quickAddCategoryId,
    quickAddDate,
    quickAddDefaultDate,
    quickAddDraftHasContent,
    quickAddExpression,
    quickAddNote,
    quickAddType,
    quickAddCategoryOptions,
    user.ledgerUserId,
    tf
  ]);

  const resetQuickAddForm = () => {
    setQuickAddType('expense');
    setQuickAddAmount('');
    setQuickAddExpression('');
    setQuickAddCalculatedAmount(null);
    setQuickAddDate(quickAddDefaultDate);
    setQuickAddNote('');
    setQuickAddRuleAppliedId('');
    setQuickAddErrorKey('');
    setQuickAddDraftStatus('');
    clearQuickTransactionDraft(user.ledgerUserId);
  };

  const openQuickAddDrawer = () => {
    setSelectedId(null);
    setQuickAddErrorKey('');
    setQuickAddOpen(true);
  };

  const closeQuickAddDrawer = useCallback(() => {
    setQuickAddOpen(false);
    setQuickAddErrorKey('');
  }, []);

  // 抽屉的焦点与 Escape 都交给 useDialogFocus:焦点收进抽屉、Tab 循环、关闭后还给「记一笔」
  // 按钮;Escape 也由它统一处理,所以焦点在备注、日期、账户等字段里时同样能退出抽屉。
  useDialogFocus(quickAddOpen, quickAddDrawerRef, closeQuickAddDrawer);

  const handleQuickAddKeypadInput = useCallback((key: string) => {
    setQuickAddExpression((prev) => {
      if (key === 'clear') return '';
      if (key === 'backspace') return prev.slice(0, -1);
      if (key === '=') {
        const evaluated = evaluateCalculatorExpression(prev);
        return evaluated === null ? prev : String(evaluated);
      }
      if (key === '00') {
        if (!prev || prev === '0') return prev;
        return `${prev}00`;
      }
      return `${prev}${key}`;
    });
    setQuickAddErrorKey('');
  }, []);

  useLayoutEffect(() => {
    const input = quickAddAmountInputRef.current;
    if (!input) return;

    const resizeAmountInput = () => {
      input.style.height = 'auto';
      const lineHeight = Number.parseFloat(window.getComputedStyle(input).lineHeight) || 58;
      const maxHeight = lineHeight * 3 + 8;
      input.style.height = `${Math.min(Math.max(input.scrollHeight, lineHeight), maxHeight)}px`;
      input.style.overflowY = input.scrollHeight > maxHeight ? 'auto' : 'hidden';
    };

    resizeAmountInput();
    const resizeObserver = new ResizeObserver(resizeAmountInput);
    resizeObserver.observe(input);
    return () => resizeObserver.disconnect();
  }, [quickAddExpression, quickAddOpen]);

  useEffect(() => {
    const evaluated = evaluateCalculatorExpression(quickAddExpression);
    setQuickAddCalculatedAmount(evaluated);
    // 金额也是规则命中条件(金额区间)的一部分。改了金额之后,之前采用建议时
    // 记下的待计数规则不再能代表最终落库的交易,先清掉,避免保存时多计一次。
    setQuickAddRuleAppliedId('');
    if (evaluated === null) {
      setQuickAddAmount(quickAddExpression.trim());
      return;
    }
    setQuickAddAmount(String(evaluated));
  }, [quickAddExpression]);

  const quickAddBudgetSummary = useMemo(() => {
    const proposedExpense = quickAddType === 'expense' ? Number(quickAddAmount) : 0;
    const spending = getQuickAddDailySpending({
      transactions,
      date: quickAddDate,
      proposedExpense
    });
    const dailyBudget = getDailyFlexibleBudget(
      confirmedSmartBudgetPlan?.recommendation.flexibleBudget ?? null,
      quickAddDate
    );

    return {
      ...spending,
      dailyBudget,
      remaining: dailyBudget === null ? null : roundMoney(dailyBudget - spending.projected)
    };
  }, [confirmedSmartBudgetPlan, quickAddAmount, quickAddDate, quickAddType, transactions]);

  useEffect(() => {
    if (!quickAddOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      // 焦点在备注/日期/账户里时也允许 Ctrl(⌘)+Enter 直接完成记账,不用一路 Tab 到页脚。
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        saveQuickAddRef.current(false);
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      if (
        active?.tagName === 'INPUT' ||
        active?.tagName === 'TEXTAREA' ||
        active?.tagName === 'SELECT'
      ) {
        const id = active.getAttribute('id') || '';
        if (id && id !== 'quick-add-expression') {
          return;
        }
      }

      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      if (event.key === 'Enter') {
        if (active?.tagName === 'BUTTON') return;
        event.preventDefault();
        handleQuickAddKeypadInput('=');
        return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        handleQuickAddKeypadInput('backspace');
        return;
      }
      if (event.key === '=') {
        event.preventDefault();
        handleQuickAddKeypadInput('=');
        return;
      }

      if (/^[0-9.+\-*/()]$/.test(event.key)) {
        event.preventDefault();
        handleQuickAddKeypadInput(event.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickAddOpen, handleQuickAddKeypadInput]);

  /**
   * 保存快速记账。
   *
   * keepOpen=true 就是「再记一笔」:存下这一笔,但**不关弹层、不清上下文** ——
   * 类型、分类、账户、日期都留着,只清空金额与备注,连着记多笔时不用重开弹层。
   */
  const handleSaveQuickAdd = (keepOpen = false) => {
    // 校验与「再记一笔保留什么」都在 features/transactions/model/quickAddForm.ts 里,
    // 那两段逻辑原先只能靠手点验证,现在有单测钉着。
    const draft = {
      type: quickAddType,
      categoryId: quickAddCategoryId,
      accountId: quickAddAccountId,
      amount: quickAddAmount,
      date: quickAddDate,
      note: quickAddNote
    };

    const validation = validateQuickAddDraft(draft);
    if (!validation.ok) {
      setQuickAddErrorKey(QUICK_ADD_ERROR_KEYS[validation.reason].key);
      if (validation.reason === 'invalidAmount') quickAddAmountInputRef.current?.focus();
      else
        document
          .getElementById(
            validation.reason === 'selectCategory' ? 'quick-add-category' : 'quick-add-account'
          )
          ?.focus();
      return;
    }

    const amount = Number(quickAddAmount);
    const transactionId = addTransaction(
      buildQuickAddTransaction(draft, t('transactions.quickAdd.defaultNote'))
    );
    if (quickAddRuleAppliedId) {
      recordCategoryRuleApplications([quickAddRuleAppliedId]);
      setQuickAddRuleAppliedId('');
    }

    setPage(1);
    setToastUndo({ kind: 'add', transactionId });

    if (keepOpen) {
      // 再记一笔:保留类型/分类/账户/日期,只清金额、备注与错误提示
      const nextDraft = applyKeepOpen(draft);
      setQuickAddAmount(nextDraft.amount);
      setQuickAddNote(nextDraft.note);
      setQuickAddExpression('');
      setQuickAddCalculatedAmount(null);
      setQuickAddErrorKey('');
      clearQuickTransactionDraft(user.ledgerUserId);
      // 焦点回到金额框:键盘用户连记下一笔时可以直接输入金额,不用再次 Tab 回来。
      quickAddAmountInputRef.current?.focus();
      setToast({
        visible: true,
        message: `${t('transactions.quickAdd.saved')} · ${formatCurrency(amount)}`,
        variant: 'success',
        focus: false
      });
      return;
    }

    closeQuickAddDrawer();
    resetQuickAddForm();
    setToast({
      visible: true,
      message: `${t('transactions.quickAdd.saved')} · ${formatCurrency(amount)} · ${quickAddNote.trim() || t('transactions.quickAdd.defaultNote')}`,
      variant: 'success',
      focus: false
    });
  };

  // 快捷键监听在 effect 里注册一次,通过 ref 拿到最新的保存函数(避免闭包里的旧金额/分类)。
  saveQuickAddRef.current = handleSaveQuickAdd;

  const undoLastQuickAdd = () => {
    if (toastUndo?.kind !== 'add') return;
    removeTransaction(toastUndo.transactionId);
    showToast(tf('txPage.undo.single', '已撤销这笔记账，可在回收站恢复。'), 'warning', true);
  };

  /**
   * 删除后的「撤销」:把刚才移入回收站的交易逐条恢复。
   * 恢复的是删除操作本身(含随原交易一起进回收站的退款/冲正),不是重新记一笔。
   */
  const undoLastDelete = () => {
    if (toastUndo?.kind !== 'delete') return;
    let restored = 0;
    let uncategorized = 0;
    toastUndo.transactionIds.forEach((id) => {
      const result = restoreTransaction(id);
      restored += result.restoredCount;
      uncategorized += result.uncategorizedCount;
    });
    if (restored === 0) {
      showToast(
        tf('txPage.undo.nothingToRestore', '没有可恢复的交易，可能已不在回收站。'),
        'warning',
        true
      );
      return;
    }
    const message =
      uncategorized > 0
        ? tf(
            restored === 1
              ? 'txPage.undo.restoredUncategorizedOne'
              : 'txPage.undo.restoredUncategorized',
            '已恢复 {{count}} 条交易，其中 {{uncategorized}} 条因原分类不可用恢复为未分类。'
          )
            .split('{{count}}')
            .join(String(restored))
            .split('{{uncategorized}}')
            .join(String(uncategorized))
        : tf(
            restored === 1 ? 'txPage.undo.restoredOne' : 'txPage.undo.restored',
            '已恢复 {{count}} 条交易。'
          )
            .split('{{count}}')
            .join(String(restored));
    showToast(message, uncategorized > 0 ? 'warning' : 'success', true);
  };

  const showImportNotice = (message: string, variant: ToastVariant) => {
    setImportNotice({ visible: true, message, variant });
  };

  const copyImportReport = async () => {
    if (!importReportText) {
      showToast(tf('txPage.import.noReport', '暂无可复制的导入报告。'), 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(importReportText);
      showToast(tf('txPage.import.reportCopied', '导入报告已复制。'), 'success');
    } catch {
      showToast(tf('txPage.error.copyFailed', '复制失败，请检查浏览器权限。'), 'error');
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const activeSource = importSourceRef.current || importSource;
    if (!file || !activeSource) {
      return;
    }
    const requestId = importFileRequestRef.current + 1;
    importFileRequestRef.current = requestId;
    // 上一次导入完成报告只属于那一次导入;新一次文件一旦开始处理就清掉,
    // 否则新的预检/失败提示条上仍会出现「复制报告」,复制到的却是旧报告。
    setImportReportText('');
    setImportPreviewQuery('');
    setImportPreviewSourceFilter('all');

    try {
      const defaultCategoryId = categories[0]?.id;
      const fallbackAccountId = accounts[0]?.id;
      const defaultAccountId = resolveImportDefaultAccountId(
        accounts,
        activeSource,
        fallbackAccountId
      );

      if (!defaultCategoryId || !defaultAccountId) {
        const message = tf(
          'txPage.import.needCategoryAndAccount',
          '导入失败：请先创建分类和账户。'
        );
        showToast(message, 'warning');
        showImportNotice(message, 'warning');
        return;
      }

      const parsedResult = await parseBillFileToTransactionsDetailed({
        file,
        source: activeSource,
        defaultCategoryId,
        defaultAccountId,
        // 把现有分类传进去,让每一行按内容推断分类(不传就等于全用默认分类)
        categories,
        // 用户改分类学出来的规则,优先级高于关键词
        categoryLearningRules
      });
      // 用户可能在慢文件解析期间又选了另一个文件;旧请求晚到时直接丢弃,
      // 既不能覆盖新文件的预检,也不能用旧结果弹提示。
      if (requestId !== importFileRequestRef.current) return;
      const parsed = parsedResult.rows;

      if (parsed.length === 0) {
        const summary = parsedResult.summary;
        const message = summary.headerDetected
          ? `${tf('txPage.import.noBillHead', `未识别到可导入账单（数据行 `)}${summary.dataLines}${tf('txPage.import.skippedMiddle', `，跳过 `)}${summary.skippedCount}${tf('txPage.import.noBillTail', `）。`)}`
          : tf('txPage.import.noHeader', '未识别到可导入账单：未找到有效表头，请检查账单格式。');
        showToast(message, 'warning');
        showImportNotice(message, 'warning');
        return;
      }

      const normalizedParsed = parsed.map((item) => ({
        ...item,
        categoryId: resolveImportedCategoryId(item, categories, defaultCategoryId)
      }));
      const categoryInferences = parsed.map((item, index) => {
        const inference = parsedResult.categoryInferences[index] ?? { source: 'default' as const };
        // 万一目标分类在解析后被删掉、行被兜底到默认分类,来源也要跟着改成默认,
        // 不能在预检里还显示「规则命中」。
        return normalizedParsed[index]?.categoryId === item.categoryId
          ? inference
          : { source: 'default' as const };
      });
      const result = applyBillImportMode({
        mode: importMode,
        existing: transactions,
        incoming: normalizedParsed
      });
      setPendingImport({
        fileName: file.name,
        source: activeSource,
        mode: importMode,
        normalizedParsed,
        categoryInferences,
        result,
        parseSummary: parsedResult.summary
      });

      const previewMessage = `${tf('txPage.import.step2Head', `第 2 步（预检完成）：识别 `)}${normalizedParsed.length}${tf('txPage.import.rowsMiddle', ` 条（数据行 `)}${parsedResult.summary.dataLines}${tf('txPage.import.skippedMiddleStep2', `，跳过 `)}${parsedResult.summary.skippedCount}${tf('txPage.import.step2Tail', `）。请确认后写入。`)}`;
      showToast(previewMessage, 'success');
      showImportNotice(previewMessage, 'success');
    } catch (error) {
      if (requestId !== importFileRequestRef.current) return;
      const detail =
        error instanceof Error ? error.message : tf('txPage.error.unknown', '未知异常');
      const message = `${tf('txPage.import.failedPrefix', `导入失败：`)}${detail}`;
      showToast(message, 'error');
      showImportNotice(message, 'error');
    } finally {
      event.target.value = '';
      if (requestId === importFileRequestRef.current) {
        setImportSource(null);
        importSourceRef.current = null;
      }
    }
  };

  const handleConfirmPendingImport = () => {
    if (!pendingImport) {
      return;
    }

    const { result, mode, categoryInferences } = pendingImport;

    if (result.shouldClearBeforeImport) {
      clearAllAccountBills();
    }

    // 导入/恢复写的是既有数据:允许「已退金额 > 原交易金额」这种历史状态通过,
    // 否则一份含该状态的文件会整批导入失败(用户无法自愈)。
    // 同样批量写(批量形态直接 merge,不经过退款校验);只提交仍然存在的行,
    // 避免批量路径对「目标不存在」直接抛错而中断整次导入。
    const pendingUpdates = result.update
      .map((row, index) => ({ row, sourceIndex: result.updateSourceIndices[index] }))
      .filter(({ row }) => transactions.some((item) => item.id === row.id));
    if (pendingUpdates.length > 0) {
      addTransaction(
        pendingUpdates.map(({ row }) => ({
          operation: 'update' as const,
          id: row.id,
          payload: row.payload
        }))
      );
    }
    // 一次批量写,而不是逐条 addTransaction:后者每次都会对**全部流水**重算账户余额,
    // 1 万条存量下每条约 80ms,导入 500 行就要 40 秒(实测)。批量形态只走一次 set()。
    const insertedIds =
      result.append.length > 0
        ? addTransaction(result.append.map((payload) => ({ operation: 'add' as const, payload })))
            .addedIds
        : [];
    const newestId = insertedIds[insertedIds.length - 1];
    // 确认时目标流水可能已被删除/被同步移除:没写成的更新不能计入结果,
    // 也不能把它的来源规则算成已应用。新增行与最终存在的更新行才在集合中。
    const writtenUpdateSourceIndices = new Set(
      pendingUpdates.map(({ sourceIndex }) => sourceIndex)
    );
    const updateSourceIndexSet = new Set(result.updateSourceIndices);
    const writtenSourceIndexSet = new Set(
      result.appliedSourceIndices.filter(
        (index) => !updateSourceIndexSet.has(index) || writtenUpdateSourceIndices.has(index)
      )
    );
    const writtenCategoryAppliedIndices = result.categoryAppliedSourceIndices.filter((index) =>
      writtenSourceIndexSet.has(index)
    );
    const appliedRuleIds = writtenCategoryAppliedIndices.flatMap((index) => {
      const inference = categoryInferences[index];
      return inference?.source === 'rule' && inference.ruleId ? [inference.ruleId] : [];
    });
    const changedCount = result.append.length + pendingUpdates.length;
    if (changedCount > 0 && appliedRuleIds.length > 0) {
      recordCategoryRuleApplications(appliedRuleIds);
    }
    const expectedIndex = Math.max(0, filteredRows.length + result.append.length - 1);
    const expectedPage = Math.floor(expectedIndex / pageSize) + 1;
    setPage(expectedPage);

    const inferenceCounts = { rule: 0, keyword: 0, default: 0 };
    // 报告描述的是「这次真正写入账本的行」。增量模式下被跳过的重复行
    // 虽然在预检里展示过分类来源,但它们没有写入,不能算进完成报告。
    for (const sourceIndex of writtenCategoryAppliedIndices) {
      const inference = pendingImport.categoryInferences[sourceIndex];
      if (!inference) continue;
      inferenceCounts[inference.source] += 1;
    }
    const preservedCategoryCount =
      writtenSourceIndexSet.size - writtenCategoryAppliedIndices.length;
    const categorySummaryLine =
      writtenCategoryAppliedIndices.length > 0
        ? tf(
            'txPage.import.reportCategorySummary',
            '写入分类来源：规则 {rule} 条 · 关键词 {keyword} 条 · 默认 {default} 条'
          )
            .replace('{rule}', String(inferenceCounts.rule))
            .replace('{keyword}', String(inferenceCounts.keyword))
            .replace('{default}', String(inferenceCounts.default))
        : '';
    const preservedCategoryLine =
      preservedCategoryCount > 0
        ? tf('txPage.import.reportPreservedCategory', `保留原分类：{count} 条`).replace(
            '{count}',
            String(preservedCategoryCount)
          )
        : '';

    if (changedCount === 0) {
      const message =
        result.skipped > 0
          ? `${tf('txPage.import.completedPrefix', `导入完成：`)}${result.skipped}${tf('txPage.import.duplicatesSkipped', ` 条重复记录已跳过（增量模式）。`)}`
          : tf('txPage.import.resultNoChange', `结果：无新增或更新`);
      const neutralSkipped = pendingImport.parseSummary.skippedBreakdown?.neutral ?? 0;
      const neutralSkippedLine =
        neutralSkipped > 0
          ? `${tf('txPage.import.neutralSkippedLabel', `不计收支/转账跳过：`)}${neutralSkipped}${tf('txPage.import.unitInline', ` 条`)}`
          : '';
      const report = [
        tf('txPage.import.reportTitle', `导入报告`),
        `${tf('txPage.import.fileLabel', `文件：`)}${pendingImport.fileName}`,
        `${tf('txPage.import.modeLabel', `模式：`)}${mode === 'overwrite' ? tf('txPage.import.modeOverwrite', '覆盖') : mode === 'merge' ? tf('txPage.import.modeMerge', '合并') : tf('txPage.import.modeIncremental', '增量')}`,
        tf('txPage.import.resultNoChange', `结果：无新增或更新`),
        `${tf('txPage.import.skippedLabel', `跳过重复：`)}${result.skipped}${tf('txPage.import.unitInline', ` 条`)}`,
        ...(categorySummaryLine ? [categorySummaryLine] : []),
        ...(preservedCategoryLine ? [preservedCategoryLine] : []),
        ...(neutralSkippedLine ? [neutralSkippedLine] : [])
      ].join('\n');
      setImportReportText(report);
      showToast(message, 'warning');
      showImportNotice(message, 'warning');
      setPendingImport(null);
      return;
    }

    const actionLabel =
      mode === 'overwrite'
        ? tf('txPage.import.actionOverwrite', '覆盖')
        : mode === 'merge'
          ? tf('txPage.import.actionMerge', '合并')
          : tf('txPage.import.actionIncrementalImport', '增量导入');
    const message = `${tf('txPage.import.step3Head', `第 3 步（导入完成）：新增 `)}${result.append.length}${tf('txPage.import.updatedMiddle', ` 条，更新 `)}${pendingUpdates.length}${tf('txPage.import.unitMiddleStep3', ` 条`)}${result.skipped ? `${tf('txPage.import.skippedMiddleStep3', `，跳过 `)}${result.skipped}${tf('txPage.import.unitTailStep3', ` 条`)}` : ''}}${tf('txPage.import.step3OpenParen', '（')}${actionLabel}${tf('txPage.import.step3Tail', `）。`)}`;
    const report = [
      tf('txPage.import.reportTitleStep3', `导入报告`),
      `${tf('txPage.import.fileLabelStep3', `文件：`)}${pendingImport.fileName}`,
      `${tf('txPage.import.sourceLabel', `来源：`)}${pendingImport.source === 'wechat' ? tf('txPage.import.sourceWechat', '微信') : tf('txPage.import.sourceAlipay', '支付宝')}`,
      `${tf('txPage.import.modeLabelStep3', `模式：`)}${mode === 'overwrite' ? tf('txPage.import.modeOverwriteFull', '覆盖（清空后导入）') : mode === 'merge' ? tf('txPage.import.modeMergeFull', '合并（覆盖重复）') : tf('txPage.import.modeIncrementalFull', '增量（跳过重复）')}`,
      `${tf('txPage.import.parsedLabel', `识别：`)}${pendingImport.parseSummary.parsedCount}${tf('txPage.import.rowsMiddleReport', ` 条（数据行 `)}${pendingImport.parseSummary.dataLines}${tf('txPage.import.skippedMiddleReport', `，跳过 `)}${pendingImport.parseSummary.skippedCount}）`,
      ...(categorySummaryLine ? [categorySummaryLine] : []),
      ...(preservedCategoryLine ? [preservedCategoryLine] : []),
      ...((pendingImport.parseSummary.skippedBreakdown?.neutral ?? 0) > 0
        ? [
            `${tf('txPage.import.neutralSkippedLabel', `不计收支/转账跳过：`)}${pendingImport.parseSummary.skippedBreakdown.neutral}${tf('txPage.import.unitInline', ` 条`)}`
          ]
        : []),
      `${tf('txPage.import.resultAdded', `结果：新增 `)}${result.append.length}${tf('txPage.import.updatedMiddleReport', ` 条，更新 `)}${pendingUpdates.length}${tf('txPage.import.skippedRepeatsMiddle', ` 条，跳过重复 `)}${result.skipped}${tf('txPage.import.unitTailReport', ` 条`)}`,
      `${tf('txPage.import.timeLabel', `时间：`)}${new Date().toLocaleString()}`
    ].join('\n');
    setImportReportText(report);
    showToast(message, 'success');
    showImportNotice(
      `${message}${tf('txPage.import.autoLocated', ` 已自动定位到最新一条。`)}`,
      'success'
    );

    if (newestId) {
      const next = new URLSearchParams(searchParams);
      next.set('highlight', newestId);
      setSearchParams(next, { replace: true });
    }

    setPendingImport(null);
  };

  const handleDeleteConfirm = () => {
    if (pendingDeleteIds.length === 0) {
      return;
    }

    const deletedIds = [...pendingDeleteIds];
    deletedIds.forEach((id) => removeTransaction(id));

    if (selectedId && pendingDeleteIds.includes(selectedId)) {
      setSelectedId(null);
    }

    setSelectedIds((prev) => prev.filter((id) => !pendingDeleteIds.includes(id)));
    setToastUndo({ kind: 'delete', transactionIds: deletedIds });
    setToast({
      visible: true,
      variant: 'success',
      focus: true,
      message:
        deletedIds.length > 1
          ? `${tf('txPage.undo.movedPrefix', `已将 `)}${deletedIds.length}${tf('txPage.undo.movedSuffix', ` 条交易移入回收站。`)}`
          : tf('txPage.undo.movedSingle', '交易已移入回收站。')
    });
    setPendingDeleteIds([]);
  };

  const handleRefundConfirm = () => {
    if (!pendingRefundTransaction) {
      return;
    }

    try {
      if (pendingRefundThisAmount <= 0) {
        showToast(tf('txPage.refund.amountRequired', '请填写大于 0 的退款金额。'), 'error');
        return;
      }
      const refundResult = refundTransaction({
        transactionId: pendingRefundTransaction.id,
        amount: pendingRefundThisAmount,
        note: `${tf('txPage.refund.notePrefix', `退款：`)}${pendingRefundTransaction.note || tf('txPage.refund.originalTransaction', '原始交易')}`
      });

      showToast(
        refundResult.fullyRefunded
          ? `${tf('txPage.refund.createdFullHead', `退款已成功创建，`)}${pendingRefundThisAmount.toFixed(2)}${tf('txPage.refund.creditedFullTail', ` 元已回补到原账户，原单已标记为已退款。`)}`
          : `${tf('txPage.refund.createdRemainingHead', `退款已成功创建，`)}${pendingRefundThisAmount.toFixed(2)}${tf('txPage.refund.creditedRemainingMiddle', ` 元已回补到原账户，剩余可退 ¥`)}${refundResult.remainingRefundableAmount.toFixed(2)}${tf('txPage.refund.period', `。`)}`,
        'success'
      );
      setSelectedId(refundResult.refundTransactionId);
      setPendingRefundTransactionId(null);
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : tf('txPage.refund.failed', '退款失败，请稍后重试。'),
        'error'
      );
    }
  };

  const fallbackCopyText = useCallback((text: string) => {
    if (typeof document === 'undefined') {
      throw new Error('document unavailable');
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const succeeded = document.execCommand('copy');
    document.body.removeChild(textarea);
    if (!succeeded) {
      throw new Error('execCommand copy failed');
    }
  }, []);

  const copyText = useCallback(
    async (text: string, successMessage: string) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          fallbackCopyText(text);
        }
        showToast(successMessage, 'success');
      } catch {
        try {
          fallbackCopyText(text);
          showToast(successMessage, 'success');
        } catch {
          showToast(tf('txPage.share.copyFailed', '复制失败，请检查浏览器权限。'), 'error');
        }
      }
    },
    [fallbackCopyText, showToast, tf]
  );

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => transactions.some((item) => item.id === id)));
  }, [transactions]);

  useEffect(() => {
    if (!bulkSelectionEnabled) {
      setSelectedIds([]);
    }
  }, [bulkSelectionEnabled]);

  const pageRowIds = viewRows.map((row) => row.item.id);
  const canSelectAllOnPage = bulkSelectionEnabled && pageRowIds.length > 0;
  const allPageSelected = canSelectAllOnPage && pageRowIds.every((id) => selectedIds.includes(id));

  const handleToggleSelect = (id: string, selected: boolean) => {
    setSelectedIds((prev) => {
      if (selected) {
        return Array.from(new Set([...prev, id]));
      }
      return prev.filter((itemId) => itemId !== id);
    });
  };

  const handleToggleSelectPage = (selected: boolean) => {
    setSelectedIds((prev) => {
      if (!selected) {
        return prev.filter((itemId) => !pageRowIds.includes(itemId));
      }
      return Array.from(new Set([...prev, ...pageRowIds]));
    });
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) {
      return;
    }
    setPendingDeleteIds(selectedIds);
  };

  /**
   * 删除原交易会连带把挂在它上面的退款/冲正一起移入回收站(否则退款会变成
   * 凭空多出来的收入)。这里先数一下,好在确认框里说清楚「还会少几条」。
   */
  const pendingDeleteCascadeRefundCount = (() => {
    if (pendingDeleteIds.length === 0) {
      return 0;
    }
    const selected = new Set(pendingDeleteIds);
    return transactions.filter(
      (item) =>
        !selected.has(item.id) &&
        Boolean(item.refundOfTransactionId) &&
        selected.has(item.refundOfTransactionId as string) &&
        isTransactionRefundLike(item)
    ).length;
  })();

  const applyBulkUpdate = (payload: { categoryId?: string; accountId?: string }) => {
    if (selectedIds.length === 0) {
      return;
    }

    const operations: Array<{
      operation: 'update';
      id: string;
      payload: Omit<TransactionItem, 'id'>;
    }> = [];
    const corrections: Array<{
      type: TransactionItem['type'];
      note: string;
      merchantOrderNo?: string;
      orderNo?: string;
      fromCategoryId: string;
      toCategoryId: string;
    }> = [];
    selectedIds.forEach((id) => {
      const tx = transactions.find((item) => item.id === id);
      if (!tx) return;

      const nextCategoryId = payload.categoryId ?? tx.categoryId;
      const nextAccountId = payload.accountId ?? tx.accountId;
      if (nextCategoryId === tx.categoryId && nextAccountId === tx.accountId) {
        return;
      }

      operations.push({
        operation: 'update',
        id,
        payload: {
          ...tx,
          categoryId: nextCategoryId,
          accountId: nextAccountId
        }
      });
      if (nextCategoryId !== tx.categoryId) {
        corrections.push({
          type: tx.type,
          note: tx.note || '',
          merchantOrderNo: tx.merchantOrderNo,
          orderNo: tx.orderNo,
          fromCategoryId: tx.categoryId,
          toCategoryId: nextCategoryId
        });
      }
    });

    const changed = operations.length;
    if (changed > 0) {
      // 一次批量写只重算一次全部账户余额(逐条 updateTransaction 在 1 万条存量下
      // 每条约 80ms,批量改几百条会明显卡顿);分类变化仍按原语义逐条学习。
      addTransaction(operations);
      corrections.forEach((correction) => recordCategoryCorrection(correction));
    }

    if (changed > 0) {
      const changedLabel = [
        payload.categoryId ? tf('txPage.bulk.labelCategory', '分类') : '',
        payload.accountId ? tf('txPage.bulk.labelAccount', '账户') : ''
      ]
        .filter(Boolean)
        .join(tf('txPage.bulk.labelAnd', '和'));
      showToast(
        `${tf('txPage.bulk.updatedPrefix', `已批量更新 `)}${changed}${tf('txPage.bulk.updatedMiddle', ` 条交易的`)}${changedLabel}${tf('txPage.punct.period', `。`)}`,
        'success'
      );
    }
  };

  const handleBulkEditCategory = (categoryId: string) => {
    applyBulkUpdate({ categoryId });
  };

  const handleBulkEditAccount = (accountId: string) => {
    applyBulkUpdate({ accountId });
  };

  const handleBulkExportPdf = async () => {
    if (bulkExportingPdf) {
      showToast(tf('txPage.pdf.exporting', 'PDF 正在导出中，请稍候。'), 'warning');
      return;
    }

    // 勾选是**跨页**的(工具栏显示的是总数,批量删除也按总数走),
    // 所以导出/打印必须从整份筛选结果里取,不能只用当前页 —— 否则「已选 6 条」只导出当前页那几条。
    const selectedRows = sortedRows.filter((row) => selectedIds.includes(row.item.id));
    if (selectedRows.length === 0) {
      showToast(tf('txPage.pdf.selectFirst', '请先勾选要导出 PDF 的交易。'), 'warning');
      return;
    }

    setBulkExportingPdf(true);
    showToast(tf('txPage.pdf.generating', '正在生成 PDF，请稍候…'), 'warning');

    try {
      await exportTransactionsPdf({
        rows: selectedRows,
        privacyMode,
        bulkPrintTemplate,
        bulkPrintFields,
        maskShareText
      });
      showToast(tf('txPage.pdf.downloadStarted', 'PDF 已开始下载。'), 'success');
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : tf('txPage.pdf.failed', '导出 PDF 失败。'),
        'error'
      );
    } finally {
      setBulkExportingPdf(false);
    }
  };

  const handleBulkPrintA4 = (options?: { preferPdf?: boolean }) => {
    // 勾选是**跨页**的(工具栏显示的是总数,批量删除也按总数走),
    // 所以导出/打印必须从整份筛选结果里取,不能只用当前页 —— 否则「已选 6 条」只导出当前页那几条。
    const selectedRows = sortedRows.filter((row) => selectedIds.includes(row.item.id));
    if (selectedRows.length === 0) {
      showToast(tf('txPage.print.selectFirst', '请先勾选要打印的交易。'), 'warning');
      return;
    }

    const printSummary = summarizeTransactions(selectedRows.map((row) => row.item));
    const totalAmount = printSummary.overallTotal;
    const incomeTotal = printSummary.incomeTotal;
    const expenseTotal = printSummary.expenseTotal;
    const maskAmountText = (value: number) => (privacyMode ? '¥••••' : formatCurrency(value));
    const maskPrintText = (value?: string) => {
      if (!value?.trim()) return '—';
      return privacyMode ? maskShareText(value) : value;
    };
    const dateTimestamps = selectedRows
      .map((row) => new Date(row.item.date).getTime())
      .filter((value) => Number.isFinite(value));
    const dateRangeText = dateTimestamps.length
      ? `${formatDate(new Date(Math.min(...dateTimestamps)).toISOString())} ～ ${formatDate(
          new Date(Math.max(...dateTimestamps)).toISOString()
        )}`
      : '—';
    const generatedAtText = new Date().toLocaleString(
      i18n.language?.startsWith('en') ? 'en-US' : 'zh-CN',
      { hour12: false }
    );

    const tableRows = selectedRows
      .map(({ item, categoryName, accountName }) => {
        const direction = getTransactionDirection(item);
        const typeLabel = isTransactionRefundLike(item)
          ? item.adjustmentKind === 'refund'
            ? tf('txExport.type.refund', '退款')
            : tf('txExport.type.reversal', '冲正')
          : txTypeLabel(item.type);
        const amountText = `${direction === 'inflow' ? '+' : '-'}${maskAmountText(item.amount)}`;
        const safeCategory = maskPrintText(
          categoryName || tf('txExport.value.uncategorized', '未分类')
        );
        const safeAccount = maskPrintText(
          accountName || tf('txExport.value.noAccount', '未指定账户')
        );
        const safeNote = maskPrintText(item.note || '—');
        const safeOrderNo = maskPrintText(item.orderNo || '—');
        const safeMerchantOrderNo = maskPrintText(item.merchantOrderNo || '—');
        const safeTags = maskPrintText((item.tags || []).join(' / ') || '—');
        return bulkPrintTemplate === 'summary'
          ? `
          <tr>
            <td class="col-date">${escapeHtml(formatDate(item.date))}</td>
            <td class="col-type">${escapeHtml(typeLabel)}</td>
            <td class="col-category">${escapeHtml(safeCategory)}</td>
            <td class="col-amount ${direction === 'inflow' ? 'amount-income' : 'amount-expense'}">${escapeHtml(amountText)}</td>
            <td class="col-status">${escapeHtml(txStatusLabel(item.status))}</td>
          </tr>
        `
          : `
          <tr>
            <td class="col-date">${escapeHtml(formatDate(item.date))}</td>
            <td class="col-type">${escapeHtml(typeLabel)}</td>
            <td class="col-category">${escapeHtml(safeCategory)}</td>
            ${bulkPrintFields.includeAccount ? `<td class="col-account">${escapeHtml(safeAccount)}</td>` : ''}
            <td class="col-amount ${direction === 'inflow' ? 'amount-income' : 'amount-expense'}">${escapeHtml(amountText)}</td>
            <td class="col-status">${escapeHtml(txStatusLabel(item.status))}</td>
            ${bulkPrintFields.includeNote ? `<td class="col-note">${escapeHtml(safeNote)}</td>` : ''}
            ${bulkPrintFields.includeOrderNo ? `<td class="col-order">${escapeHtml(safeOrderNo)} / ${escapeHtml(safeMerchantOrderNo)}</td>` : ''}
            ${bulkPrintFields.includeTags ? `<td class="col-tags">${escapeHtml(safeTags)}</td>` : ''}
          </tr>
        `;
      })
      .join('');

    const html = `
      <!doctype html>
      <html lang="${i18n.language?.startsWith('en') ? 'en' : 'zh-CN'}">
        <head>
          <meta charset="utf-8" />
          <title>${tf('txPage.print.docTitle', '批量交易打印（A4）')}</title>
          <style>${buildBulkPrintStyles()}</style>
        </head>
        <body>
          <main class="sheet">
            <h1 class="title">${tf('txPage.print.heading', '批量交易清单')}</h1>
            <p class="meta">
              ${tf('txPage.print.dateRange', '时间范围')} ${escapeHtml(dateRangeText)} ${tf('txPage.print.generatedAt', '｜ 生成时间')} ${escapeHtml(generatedAtText)}
            </p>
            <section class="summary-grid" aria-label="${tf('txPage.print.summaryAria', '打印统计摘要')}">
              <div class="summary-card">
                <div class="summary-label">${tf('txPage.print.count', '交易条数')}</div>
                <div class="summary-value">${selectedRows.length} ${tf('txPage.print.countUnit', '条')}</div>
              </div>
              <div class="summary-card">
                <div class="summary-label">${tf('txPage.print.amountTotal', '金额合计')}</div>
                <div class="summary-value">${escapeHtml(maskAmountText(totalAmount))}</div>
              </div>
              <div class="summary-card">
                <div class="summary-label">${tf('txPage.print.incomeTotal', '收入合计')}</div>
                <div class="summary-value">${escapeHtml(maskAmountText(incomeTotal))}</div>
              </div>
              <div class="summary-card">
                <div class="summary-label">${tf('txPage.print.expenseTotal', '支出合计')}</div>
                <div class="summary-value">${escapeHtml(maskAmountText(expenseTotal))}</div>
              </div>
            </section>
            <table>
              <thead>
                <tr>
                  <th scope="col">${tf('transactions.table.col.date', '日期')}</th>
                  <th scope="col">${tf('transactions.table.col.type', '类型')}</th>
                  <th scope="col">${tf('transactions.table.col.category', '分类')}</th>
                  ${bulkPrintTemplate === 'summary' ? '' : bulkPrintFields.includeAccount ? `<th scope="col">${tf('transactions.table.col.account', '账户')}</th>` : ''}
                  <th scope="col">${tf('transactions.table.col.amount', '金额')}</th>
                  <th scope="col">${tf('txPage.print.colStatus', '状态')}</th>
                  ${bulkPrintTemplate === 'summary' ? '' : bulkPrintFields.includeNote ? `<th scope="col">${tf('transactions.table.col.note', '备注')}</th>` : ''}
                  ${bulkPrintTemplate === 'summary' ? '' : bulkPrintFields.includeOrderNo ? `<th scope="col">${tf('txPage.print.colOrderNo', '订单号')}</th>` : ''}
                  ${bulkPrintTemplate === 'summary' ? '' : bulkPrintFields.includeTags ? `<th scope="col">${tf('txPage.print.colTags', '标签')}</th>` : ''}
                </tr>
              </thead>
              <tbody>${tableRows}</tbody>
            </table>
            <footer class="footer">
              <span>${privacyMode ? tf('txPage.print.privacyNotice', '当前为隐私模式打印，金额/账户/备注等内容已脱敏。') : tf('txPage.print.popupHint', '提示：若未弹出系统打印框，请检查浏览器是否拦截弹窗或静默打印策略。')}</span>
              <span>LedgerFlow ${tf('txPage.print.footerLabel', '· 批量打印')}${privacyMode ? tf('txPage.print.privacySuffix', '（隐私模式）') : ''}</span>
            </footer>
          </main>
        </body>
      </html>
    `;

    // 先给用户看预览,确认后再打印:不再直接弹系统打印框,也不再误报「弹窗被拦截」。
    setPrintPreview({ html, preferPdf: Boolean(options?.preferPdf) });
  };

  const recategorizeByAi = async (
    tx: TransactionItem,
    signal?: AbortSignal
  ): Promise<'changed' | 'unchanged' | 'fallback-changed' | 'aborted'> => {
    const fallbackRecategorize = () => {
      // AI 请求期间流水可能已被编辑或删除:回退推断与写回都以最新行内容为准,
      // 不能用发起请求时的旧快照覆盖用户刚保存的修改。
      const latest = useFinanceStore.getState().transactions.find((item) => item.id === tx.id);
      if (!latest) return false;
      // 回退推断必须和导入、单条建议共用同一套用户规则;旧的静态关键词表
      // 只作为规则未命中时的兜底,不能反过来覆盖用户明确教过的分类。
      const ruleSuggestion = suggestCategoryFromRules(
        {
          type: latest.type,
          note: latest.note || '',
          merchantOrderNo: latest.merchantOrderNo,
          orderNo: latest.orderNo,
          amount: latest.amount
        },
        categoryLearningRules
      );
      const ruleCategoryId =
        ruleSuggestion && categories.some((item) => item.id === ruleSuggestion.categoryId)
          ? ruleSuggestion.categoryId
          : '';
      const nextCategoryId =
        ruleCategoryId || inferCategoryIdByTransaction(latest, categories, latest.categoryId);
      if (!nextCategoryId || nextCategoryId === latest.categoryId) {
        return false;
      }
      const appliedRuleId = ruleCategoryId ? ruleSuggestion?.ruleId || '' : '';
      updateTransaction(
        latest.id,
        { ...latest, categoryId: nextCategoryId },
        { skipCategoryLearning: true }
      );
      if (appliedRuleId) {
        // AI 回退真正采用用户规则改了分类:这是一次实际应用,但不要写学习事件。
        recordCategoryRuleApplications([appliedRuleId]);
      }
      return true;
    };

    const hasAiConfig =
      Boolean(aiApiKey.trim()) && Boolean(aiModel.trim()) && Boolean(aiBaseUrl.trim());
    if (!hasAiConfig) {
      return fallbackRecategorize() ? 'fallback-changed' : 'unchanged';
    }

    if (signal?.aborted) {
      return 'aborted';
    }

    const txTypeLabel =
      tx.type === 'income'
        ? tf('txExport.type.income', '收入')
        : tx.type === 'budget'
          ? tf('txExport.type.budget', '预算')
          : tx.type === 'repayment'
            ? tf('txExport.type.repayment', '还款')
            : tf('txExport.type.expense', '支出');
    // 交给 AI 的选择列表必须是**能唯一确定分类**的名字:同名子分类(餐饮/其他 与 交通/其他)
    // 直接给两个「其他」会让它无从区分,回来后再按名字 find 只会随机命中一个。
    const categoryLabelIndex = buildCategoryLabelIndex(
      categories,
      tf('txExport.value.uncategorized', '未分类')
    );
    const availableCategories = categoryLabelIndex.labels;
    const currentCategoryName =
      categories.find((item) => item.id === tx.categoryId)?.name ||
      tf('txExport.value.uncategorized', '未分类');

    try {
      const reply = await sendAiChat({
        baseUrl: aiBaseUrl,
        apiKey: aiApiKey,
        model: aiModel,
        signal,
        systemPrompt: `${tf('txPage.ai.systemPromptIntro', '你是交易重分类助手。请根据交易信息，从给定分类列表中选择最匹配的一项。仅返回 JSON：')}{"category":"${tf('txPage.ai.systemPromptCategoryName', '分类名')}"}${tf('txPage.ai.systemPromptTail', '。禁止输出解释。若不确定，返回当前分类。')}`,
        messages: [
          {
            role: 'user',
            text: `${tf('txPage.ai.promptInfo', '交易信息：')}\n- ${tf('txPage.ai.promptType', '类型')}: ${txTypeLabel}${tf('txPage.ai.promptAmount', `\n- 金额: `)}${tx.amount}${tf('txPage.ai.promptNote', `\n- 备注: `)}${tx.note || tf('txPage.ai.promptNone', '无')}${tf('txPage.ai.promptTags', `\n- 标签: `)}${(tx.tags || []).join(',') || tf('txPage.ai.promptNone', '无')}${tf('txPage.ai.promptCurrentCategory', `\n- 当前分类: `)}${currentCategoryName}${tf('txPage.ai.promptAvailableCategories', `\n可选分类：`)}${JSON.stringify(availableCategories)}`
          }
        ]
      });

      const suggestedName = parseAiCategoryName(reply.content);
      // 名字 → id 走唯一索引;拿不到唯一 id 就交给 fallback,不猜。
      const matchedId = suggestedName ? categoryLabelIndex.labelToId.get(suggestedName) : undefined;
      if (!suggestedName || !matchedId) {
        return fallbackRecategorize() ? 'fallback-changed' : 'unchanged';
      }
      const latest = useFinanceStore.getState().transactions.find((item) => item.id === tx.id);
      if (!latest) {
        return 'unchanged';
      }
      // 大模型明确选中了交易当前分类(提示词也要求不确定时返回当前分类),
      // 这是「保持不变」的有效答案,不能再用回退规则把它改到别的分类。
      if (matchedId === latest.categoryId) {
        return 'unchanged';
      }

      updateTransaction(
        latest.id,
        { ...latest, categoryId: matchedId },
        { skipCategoryLearning: true }
      );
      return 'changed';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'aborted';
      }
      return fallbackRecategorize() ? 'fallback-changed' : 'unchanged';
    }
  };

  const handleBulkAiRecategorize = async () => {
    if (selectedIds.length === 0) {
      return;
    }

    if (bulkAiRecategorizingRef.current) {
      bulkAiCancelRequestedRef.current = true;
      bulkAiAbortControllersRef.current.forEach((controller) => controller.abort());
      showToast(tf('txPage.ai.stoppingBulk', '正在停止批量 AI 重分类…'), 'warning');
      return;
    }

    bulkAiRecategorizingRef.current = true;
    bulkAiCancelRequestedRef.current = false;
    setBulkAiRecategorizing(true);

    const txMap = new Map(transactions.map((item) => [item.id, item]));
    const selectedTransactions = selectedIds
      .map((id) => txMap.get(id))
      .filter((item): item is TransactionItem => Boolean(item));

    if (selectedTransactions.length === 0) {
      bulkAiRecategorizingRef.current = false;
      setBulkAiRecategorizing(false);
      setBulkAiProgress((prev) => ({ ...prev, visible: false }));
      return;
    }

    setBulkAiProgress({
      visible: true,
      processed: 0,
      total: selectedTransactions.length,
      changed: 0,
      fallbackChanged: 0,
      aborted: 0
    });

    let processed = 0;
    let changed = 0;
    let fallbackChanged = 0;
    let aborted = 0;
    let cursor = 0;

    const runWorker = async () => {
      while (!bulkAiCancelRequestedRef.current) {
        const tx = selectedTransactions[cursor];
        cursor += 1;
        if (!tx) {
          return;
        }

        const controller = new AbortController();
        bulkAiAbortControllersRef.current.add(controller);
        try {
          const result = await recategorizeByAi(tx, controller.signal);
          if (result === 'changed') {
            changed += 1;
          }
          if (result === 'fallback-changed') {
            fallbackChanged += 1;
          }
          if (result === 'aborted') {
            aborted += 1;
          }
          processed += 1;
          setBulkAiProgress({
            visible: true,
            processed,
            total: selectedTransactions.length,
            changed,
            fallbackChanged,
            aborted
          });
        } finally {
          bulkAiAbortControllersRef.current.delete(controller);
        }
      }
    };

    try {
      const workers = Array.from({
        length: Math.min(bulkRecategorizeConcurrency, selectedTransactions.length)
      }).map(() => runWorker());
      await Promise.all(workers);

      if (bulkAiCancelRequestedRef.current) {
        showToast(
          `${tf('txPage.ai.stoppedHead', `批量 AI 重分类已停止（大模型 `)}${changed}${tf('txPage.ai.stoppedFallback', ` 条，规则回退 `)}${fallbackChanged}${tf('txPage.ai.stoppedCancelled', ` 条，已取消 `)}${aborted}${tf('txPage.ai.stoppedTail', ` 条）。`)}`,
          'warning'
        );
      } else if (changed > 0) {
        showToast(
          `${tf('txPage.ai.bulkDoneHead', `已按大模型建议完成 `)}${changed}${tf('txPage.ai.bulkDoneTail', ` 条交易重分类。`)}`,
          'success'
        );
      } else if (fallbackChanged > 0) {
        showToast(
          `${tf('txPage.ai.bulkFallbackHead', `已按账单信息完成 `)}${fallbackChanged}${tf('txPage.ai.bulkFallbackTail', ` 条交易重分类。`)}`,
          'success'
        );
      } else {
        showToast(tf('txPage.ai.bulkUnchanged', 'AI 分类建议未变化，无需替换。'), 'warning');
      }
    } finally {
      bulkAiAbortControllersRef.current.clear();
      bulkAiCancelRequestedRef.current = false;
      bulkAiRecategorizingRef.current = false;
      setBulkAiRecategorizing(false);
      setBulkAiProgress((prev) => ({ ...prev, visible: false }));
    }
  };

  useEffect(() => {
    if (!sidePanelVisible) {
      document.body.classList.remove('transactions-split-resizing');
    }
  }, [sidePanelVisible]);

  useEffect(() => {
    if (!splitLayoutRef.current) {
      return;
    }
    const container = splitLayoutRef.current;

    /*
     * 判"要不要堆叠"必须和 CSS 用同一个尺子。
     * CSS 是按**视口**宽度切的(SPLIT_STACK_MEDIA_QUERY 里 grid 变单列、分隔条 display:none),
     * 这里原来按**容器**宽度算(total <= 1100)。视口 1440 时容器正好 1084,于是:
     * CSS 照常显示分隔条 + col-resize 光标,JS 却认为"已堆叠"把调整逻辑关掉 ——
     * 结果分隔条看得见、也有手型光标,拖拽毫无反应(实测 mainW 720 拖完还是 720)。
     * 现在两边都按视口媒体查询判断,容器宽度只用来算宽度上限。
     */
    const compute = () => {
      const total = container.getBoundingClientRect().width;
      const shouldStack = window.matchMedia(SPLIT_STACK_MEDIA_QUERY).matches;
      setSplitLayoutStacked(shouldStack);
      if (shouldStack) {
        return;
      }
      const maxLeft = Math.max(
        SPLIT_MIN_LEFT_WIDTH,
        total - SPLIT_MIN_RIGHT_WIDTH - SPLIT_CHROME_WIDTH
      );
      setSplitMaxLeftWidth(maxLeft);
      setTablePanelWidth((prev) => Math.min(Math.max(prev, SPLIT_MIN_LEFT_WIDTH), maxLeft));
    };

    const resizeObserver = new ResizeObserver(compute);
    resizeObserver.observe(container);

    // 容器没变、只有视口跨过 1100 时,ResizeObserver 不一定触发,所以媒体查询也监听一份。
    const stackingQuery = window.matchMedia(SPLIT_STACK_MEDIA_QUERY);
    stackingQuery.addEventListener('change', compute);
    compute();

    return () => {
      resizeObserver.disconnect();
      stackingQuery.removeEventListener('change', compute);
    };
  }, []);

  const splitDragged = useRef(false);
  const handleSplitDividerMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (splitLayoutStacked) {
      return;
    }
    event.preventDefault();
    splitDragged.current = false;
    const container = splitLayoutRef.current;
    if (!container) {
      return;
    }

    const rect = container.getBoundingClientRect();
    const minLeft = SPLIT_MIN_LEFT_WIDTH;
    const minRight = SPLIT_MIN_RIGHT_WIDTH;
    /* 与 compute() 用同一把尺子:分隔条 + 两个 grid gap 也要占宽。 */
    const maxLeft = Math.max(minLeft, rect.width - minRight - SPLIT_CHROME_WIDTH);

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!splitDragged.current && Math.abs(moveEvent.clientX - event.clientX) < 4) return;
      splitDragged.current = true;
      const nextWidth = Math.min(Math.max(moveEvent.clientX - rect.left, minLeft), maxLeft);
      setTablePanelWidth(nextWidth);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.body.classList.remove('transactions-split-resizing');
    };

    document.body.classList.add('transactions-split-resizing');
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleQuickFilterChange = <K extends keyof TransactionQuickFilters>(
    key: K,
    value: TransactionQuickFilters[K]
  ) => {
    setQuickFilters((prev) => ({ ...prev, [key]: value }));
    if (key === 'merchant') {
      const keyword = String(value || '').trim();
      if (keyword) {
        setSearchHistory((prev) =>
          [keyword, ...prev.filter((item) => item !== keyword)].slice(0, 8)
        );
      }
    }
    setPage(1);
  };

  const handleSortChange = (nextKey: TransactionSortKey) => {
    if (nextKey === sortKey) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(nextKey);
    setSortDirection('desc');
  };

  const clearAllFilters = () => {
    clearFilters();
    setQuickFilters(DEFAULT_QUICK_FILTERS);
  };

  const handleCheckDuplicates = () => {
    // 仅针对当前筛选结果做判重，避免对全量历史做破坏性处理。
    const duplicateGroups = buildDuplicateGroups(sortedRows.map((row) => row.item));
    const duplicateCount = duplicateGroups.reduce((sum, group) => sum + group.length, 0);

    if (duplicateCount === 0) {
      showToast(tf('txPage.dedupe.none', '检测完成：未发现重复账单。'), 'success');
      return;
    }

    setDedupeGroups(duplicateGroups);
    setDedupeCount(duplicateCount);
    setDedupeStep('overwrite');
  };

  /** 覆盖策略:每组保留最新一条,并把其他重复条目的补充信息并入后删除。 */
  const applyDedupeOverwrite = () => {
    dedupeGroups.forEach((group) => {
      const txs = group
        .map((id) => transactions.find((item) => item.id === id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .sort((a, b) => +new Date(b.date) - +new Date(a.date));
      const keeper = txs[0];
      const duplicates = txs.slice(1);
      if (!keeper || duplicates.length === 0) return;

      const merged = duplicates.reduce(
        (acc, item) => ({
          ...acc,
          note: acc.note || item.note,
          orderNo: acc.orderNo || item.orderNo,
          merchantOrderNo: acc.merchantOrderNo || item.merchantOrderNo,
          tags: Array.from(new Set([...(acc.tags || []), ...(item.tags || [])]))
        }),
        keeper
      );

      updateTransaction(keeper.id, {
        ...merged,
        amount: roundMoney(Number(merged.amount || 0))
      });
      duplicates.forEach((item) => removeTransaction(item.id));
    });

    showToast(tf('txPage.dedupe.overwritten', '已完成覆盖去重（每组保留最新一条）。'), 'success');
    closeDedupeDialog(false);
  };

  /** 删除策略:每组保留最早一条,删除其余重复条目。 */
  const applyDedupeDelete = () => {
    dedupeGroups.forEach((group) => {
      const txs = group
        .map((id) => transactions.find((item) => item.id === id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .sort((a, b) => +new Date(a.date) - +new Date(b.date));
      txs.slice(1).forEach((item) => removeTransaction(item.id));
    });
    showToast(tf('txPage.dedupe.deleted', '已删除重复账单（每组保留最早一条）。'), 'success');
    closeDedupeDialog(false);
  };

  /**
   * 关掉这套弹层。`cancelled` 为真时给「已取消」提示 —— 与原行为一致:
   * 两步都退出来才算取消。
   */
  const closeDedupeDialog = (cancelled: boolean) => {
    setDedupeGroups([]);
    setDedupeCount(0);
    setDedupeStep('idle');
    if (cancelled) {
      showToast(tf('txPage.dedupe.cancelled', '已取消重复账单处理。'), 'warning');
    }
  };

  const handleToggleColumn = (key: TransactionColumnKey) => {
    setVisibleColumns((prev) => {
      const next = !prev[key];
      if (!next) {
        const enabledCount = Object.values(prev).filter(Boolean).length;
        if (enabledCount <= 1) {
          return prev;
        }
      }
      return { ...prev, [key]: next };
    });
  };

  const handleColumnReorder = (fromKey: TransactionColumnKey, toKey: TransactionColumnKey) => {
    setColumnOrder((prev) => {
      const fromIndex = prev.indexOf(fromKey);
      const toIndex = prev.indexOf(toKey);
      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return prev;
      const next = [...prev];
      next.splice(fromIndex, 1);
      next.splice(toIndex, 0, fromKey);
      return next;
    });
  };

  const handleColumnResize = (key: TransactionColumnKey, width: number) => {
    setColumnWidths((prev) => ({
      ...prev,
      [key]: clampColumnWidth(key, width)
    }));
  };

  const hasQuickFilters =
    quickFilters.date.trim().length > 0 ||
    quickFilters.type !== 'all' ||
    quickFilters.status !== 'all' ||
    quickFilters.category.trim().length > 0 ||
    quickFilters.account.trim().length > 0 ||
    quickFilters.amountMin.trim().length > 0 ||
    quickFilters.amountMax.trim().length > 0 ||
    quickFilters.tags.trim().length > 0 ||
    quickFilters.merchant.trim().length > 0 ||
    quickFilters.location.trim().length > 0 ||
    quickFilters.orderNo.trim().length > 0 ||
    quickFilters.merchantOrderNo.trim().length > 0 ||
    quickFilters.note.trim().length > 0;

  const selectedSource = selected
    ? detectSource(selected.source, selected.note, selected.tags)
    : 'manual';

  const shareText = useMemo(() => {
    if (!selected) {
      return '';
    }
    return buildTransactionShareText({
      transaction: selected,
      categoryName: selectedCategoryName,
      accountName: selectedAccountName,
      source: selectedSource,
      template: shareTemplate,
      includeNote: shareIncludeNote,
      includeAttachments: shareIncludeAttachments,
      includeAccount: shareIncludeAccount
    });
  }, [
    selected,
    selectedCategoryName,
    selectedAccountName,
    selectedSource,
    shareTemplate,
    shareIncludeNote,
    shareIncludeAttachments,
    shareIncludeAccount
  ]);

  const handleCopyShareText = useCallback(async () => {
    if (!shareText) {
      return;
    }
    await copyText(shareText, tf('txPage.share.copied', '分享文案已复制。'));
  }, [copyText, shareText, tf]);

  const handleOpenShareDialog = useCallback(() => {
    if (!selected) {
      return;
    }
    setShareDialogOpen(true);
  }, [selected]);

  const handleOpenShareDialogForId = useCallback((id: string) => {
    setSelectedId(id);
    setShareDialogOpen(true);
  }, []);

  const handleCloseShareDialog = useCallback(() => {
    setShareDialogOpen(false);
  }, []);

  // 分享弹层是 aria-modal:焦点收进来、关闭后还给触发按钮。
  useDialogFocus(shareDialogOpen, shareDialogRef, handleCloseShareDialog);

  const availableDateBounds = useMemo(() => {
    let min = '';
    let max = '';
    transactions.forEach((item) => {
      const day = resolveTransactionLocalDay(item.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        return;
      }
      if (!min || day < min) {
        min = day;
      }
      if (!max || day > max) {
        max = day;
      }
    });
    return { min, max };
  }, [transactions]);

  const pieRef = useRef<HTMLDivElement>(null);
  const curveRef = useRef<HTMLDivElement>(null);
  const [showPie, setShowPie] = useState(false);
  const [showCurve, setShowCurve] = useState(false);
  useEffect(() => {
    if (!sidePanelVisible) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShowPie(true);
      setShowCurve(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        if (entry.target === pieRef.current) setShowPie(true);
        if (entry.target === curveRef.current) setShowCurve(true);
        observer.unobserve(entry.target);
      }
    });
    if (pieRef.current) observer.observe(pieRef.current);
    if (curveRef.current) observer.observe(curveRef.current);
    return () => observer.disconnect();
  }, [sidePanelVisible]);
  const categoryPieData = useMemo(() => {
    if (!showPie) return [];
    const map = new Map<string, number>();
    viewRows.forEach((row) => {
      const amount = Math.abs(Number(row.item.amount) || 0);
      map.set(
        row.categoryName || tf('txPage.chart.uncategorized', '未分类'),
        (map.get(row.categoryName || tf('txPage.chart.uncategorized', '未分类')) || 0) + amount
      );
    });
    const colors = ['#4f8cff', '#6ad7b9', '#f6a623', '#ff6b6b', '#9b6bff', '#14b8a6', '#64748b'];
    const ranked = Array.from(map.entries())
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 7)
      .map((item, index) => ({
        ...item,
        color: colors[index % colors.length]
      }));
    const total = ranked.reduce((sum, value) => sum + value.amount, 0);
    return ranked.map((item) => ({
      ...item,
      percent: total > 0 ? (item.amount / total) * 100 : 0
    }));
  }, [tf, viewRows, showPie]);

  useEffect(() => {
    if (!categoryPieData.length) return;
    if (prefersReducedMotion()) {
      setPieAnimationProgress(1);
      return;
    }
    let raf = 0;
    let start = 0;
    const duration = 420;
    setPieAnimationProgress(0);

    const tick = (now: number) => {
      if (!start) {
        start = now;
      }
      const progress = Math.min(1, (now - start) / duration);
      setPieAnimationProgress(easeOutCubic(progress));
      if (progress < 1) {
        raf = window.requestAnimationFrame(tick);
      }
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [categoryPieData]);

  const curveData = useMemo(() => {
    if (!showCurve) return [];
    let running = 0;
    return [...viewRows]
      .map((row) => row.item)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .map((item) => {
        const signed = getSignedAmount(item);
        running += Number.isFinite(signed) ? signed : 0;
        return {
          label: formatDate(item.date),
          value: running
        };
      });
  }, [viewRows, showCurve]);

  const curveMaxAbs = useMemo(() => {
    const values = curveData.map((item) => Math.abs(item.value));
    return Math.max(1, ...values);
  }, [curveData]);

  const pieGradient = useMemo(
    () =>
      buildPieGradient(
        categoryPieData.map((item) => ({
          color: item.color,
          percent: item.percent
        }))
      ),
    [categoryPieData]
  );

  const pieFallbackColor = categoryPieData[0]?.color || 'var(--color-bg-subtle)';
  const pieOpacity = Number.isFinite(pieAnimationProgress)
    ? 0.7 + Math.min(1, Math.max(0, pieAnimationProgress)) * 0.3
    : 1;

  const pendingImportPreview = useMemo(() => {
    if (!pendingImport) {
      return null;
    }

    const modeLabel =
      pendingImport.mode === 'overwrite'
        ? tf('txPage.import.previewModeOverwrite', '覆盖（清空后导入）')
        : pendingImport.mode === 'merge'
          ? tf('txPage.import.previewModeMerge', '合并（覆盖重复）')
          : tf('txPage.import.previewModeIncremental', '增量（跳过重复）');

    const modeHint =
      pendingImport.mode === 'overwrite'
        ? `${tf('txPage.import.overwriteHintHead', `⚠️ 覆盖模式将先清空当前账本的 `)}${transactions.length}${tf('txPage.import.overwriteHintTail', ` 条交易，再导入新记录。`)}`
        : pendingImport.mode === 'merge'
          ? tf('txPage.import.mergeHint', '合并模式会覆盖已存在的重复账单。')
          : tf('txPage.import.incrementalHint', '增量模式会跳过已存在的重复账单。');

    const inferenceCounts = { rule: 0, keyword: 0, default: 0 };
    for (const inference of pendingImport.categoryInferences ?? []) {
      inferenceCounts[inference.source] += 1;
    }
    const categoryAppliedSourceSet = new Set(pendingImport.result.categoryAppliedSourceIndices);
    const preservedCategoryBySourceIndex = new Map<number, string>();
    pendingImport.result.updateSourceIndices.forEach((sourceIndex, updateIndex) => {
      if (categoryAppliedSourceSet.has(sourceIndex)) return;
      preservedCategoryBySourceIndex.set(
        sourceIndex,
        pendingImport.result.update[updateIndex]?.payload.categoryId || ''
      );
    });
    // 先为全部解析行建立筛选所需的轻量展示信息,界面渲染时再截断到 200 条,
    // 否则第 201 行之后的关键词会「搜不到」,让用户误以为账单里没有那一行。
    const allRows = pendingImport.normalizedParsed.map((item, index) => {
      const inference = pendingImport.categoryInferences[index];
      const preservedCategoryId = preservedCategoryBySourceIndex.get(index);
      const isPreserved = preservedCategoryId !== undefined;
      const source = isPreserved ? 'preserved' : (inference?.source ?? 'default');
      const categoryId = isPreserved ? preservedCategoryId : item.categoryId;
      const categoryName =
        categories.find((category) => category.id === categoryId)?.name ||
        categoryId ||
        tf('txPage.import.uncategorized', '未分类');
      const categoryOriginText =
        source === 'preserved'
          ? tf('txPage.import.categoryOriginPreserved', '保留原分类 → {category}').replace(
              '{category}',
              categoryName
            )
          : source === 'rule'
            ? inference?.ruleToken
              ? tf('txPage.import.categoryOriginRule', '规则命中“{token}” → {category}')
                  .replace('{token}', inference.ruleToken)
                  .replace('{category}', categoryName)
              : tf('txPage.import.categoryOriginRuleNoToken', '规则命中 → {category}').replace(
                  '{category}',
                  categoryName
                )
            : source === 'keyword'
              ? tf('txPage.import.categoryOriginKeyword', '关键词推断 → {category}').replace(
                  '{category}',
                  categoryName
                )
              : tf('txPage.import.categoryOriginDefault', '默认分类 → {category}').replace(
                  '{category}',
                  categoryName
                );
      return { ...item, rowNumber: index + 1, categorySource: source, categoryOriginText };
    });
    const previewLines = allRows.slice(0, 5);
    const allRowsTotal = pendingImport.normalizedParsed.length;
    const categorySummary = tf(
      'txPage.import.previewCategorySummary',
      '分类来源：规则 {rule} 条 · 关键词 {keyword} 条 · 默认 {default} 条'
    )
      .replace('{rule}', String(inferenceCounts.rule))
      .replace('{keyword}', String(inferenceCounts.keyword))
      .replace('{default}', String(inferenceCounts.default));
    const neutralSkipped = pendingImport.parseSummary.skippedBreakdown?.neutral ?? 0;
    const preservedCategoryCount =
      pendingImport.result.appliedSourceIndices.length -
      pendingImport.result.categoryAppliedSourceIndices.length;
    const preservedCategoryNote =
      preservedCategoryCount > 0
        ? tf(
            'txPage.import.previewPreservedCategory',
            '其中 {count} 条更新会保留原分类，不采用来源分类。'
          ).replace('{count}', String(preservedCategoryCount))
        : '';
    const skippedNeutralText =
      neutralSkipped > 0
        ? tf(
            'txPage.import.previewSkippedNeutral',
            '其中 {count} 条为不计收支/转账行，已跳过。'
          ).replace('{count}', String(neutralSkipped))
        : '';
    const appendLines = pendingImport.result.append.slice(0, 3);
    const updateLines = pendingImport.result.update.slice(0, 3);

    return {
      fileName: pendingImport.fileName,
      sourceLabel:
        pendingImport.source === 'wechat'
          ? tf('txPage.import.previewSourceWechat', '微信')
          : tf('txPage.import.previewSourceAlipay', '支付宝'),
      modeLabel,
      modeHint,
      parsedCount: pendingImport.parseSummary.parsedCount,
      dataLines: pendingImport.parseSummary.dataLines,
      skippedCount: pendingImport.parseSummary.skippedCount,
      appendCount: pendingImport.result.append.length,
      updateCount: pendingImport.result.update.length,
      skippedDuplicateCount: pendingImport.result.skipped,
      categorySummary,
      preservedCategoryCount,
      preservedCategoryNote,
      neutralSkipped,
      skippedNeutralText,
      previewLines,
      allRows,
      allRowsTotal,
      appendLines,
      updateLines
    };
  }, [categories, pendingImport, tf, transactions.length]);

  const filteredImportPreviewRows = useMemo(() => {
    if (!pendingImportPreview) return [];
    const query = importPreviewQuery.trim().toLowerCase();
    return pendingImportPreview.allRows.filter((item) => {
      if (
        importPreviewSourceFilter !== 'all' &&
        item.categorySource !== importPreviewSourceFilter
      ) {
        return false;
      }
      if (!query) return true;
      return `${item.note || ''} ${item.categoryOriginText}`.toLowerCase().includes(query);
    });
  }, [importPreviewQuery, importPreviewSourceFilter, pendingImportPreview]);

  const pendingImportDescription = useMemo(() => {
    if (!pendingImportPreview) {
      return '';
    }

    const renderLine = (
      item: {
        date: string;
        type: TransactionType;
        amount: number;
        note?: string | null;
        categoryOriginText?: string;
      },
      index: number,
      marker?: string
    ) => {
      const sign = item.type === 'income' ? '+' : '-';
      const origin = item.categoryOriginText ? ` [${item.categoryOriginText}]` : '';
      return `${marker || `${index + 1}.`} ${resolveTransactionLocalDay(item.date)} ${sign}${formatCurrencyAuto(item.amount)} ${item.note || tf('txPage.import.noNote', '无备注')}${origin}`;
    };

    return [
      `${tf('txPage.import.previewFileLabel', `文件：`)}${pendingImportPreview.fileName}`,
      `${tf('txPage.import.previewSourceLabel', `来源：`)}${pendingImportPreview.sourceLabel}`,
      `${tf('txPage.import.previewModeLabel', `模式：`)}${pendingImportPreview.modeLabel}`,
      pendingImportPreview.modeHint,
      '',
      `${tf('txPage.import.previewParsedLabel', `识别结果：`)}${pendingImportPreview.parsedCount}${tf('txPage.import.previewRowsMiddle', ` 条（数据行 `)}${pendingImportPreview.dataLines}${tf('txPage.import.previewSkippedMiddle', `，跳过 `)}${pendingImportPreview.skippedCount}）`,
      `${tf('txPage.import.previewImpactHead', `执行影响：新增 `)}${pendingImportPreview.appendCount}${tf('txPage.import.previewUpdatedMiddle', ` 条，更新 `)}${pendingImportPreview.updateCount}${tf('txPage.import.previewSkippedRepeatsMiddle', ` 条，跳过重复 `)}${pendingImportPreview.skippedDuplicateCount}${tf('txPage.import.previewUnitTail', ` 条`)}`,
      pendingImportPreview.categorySummary,
      pendingImportPreview.preservedCategoryNote,
      pendingImportPreview.skippedNeutralText,
      '',
      pendingImportPreview.previewLines.length
        ? `${tf('txPage.import.previewSampleHead', `预检样例（前 5 条）：\n`)}${pendingImportPreview.previewLines.map((item, index) => renderLine(item, index)).join('\n')}`
        : '',
      pendingImportPreview.appendLines.length
        ? `${tf('txPage.import.previewAppendHead', `\n将新增（前 3 条）：\n`)}${pendingImportPreview.appendLines.map((item, index) => renderLine(item, index, `+${index + 1}.`)).join('\n')}`
        : '',
      pendingImportPreview.updateLines.length
        ? `${tf('txPage.import.previewUpdateHead', `\n将更新（前 3 条）：\n`)}${pendingImportPreview.updateLines
            .map(({ payload }, index) => renderLine(payload, index, `~${index + 1}.`))
            .join('\n')}`
        : ''
    ]
      .filter(Boolean)
      .join('\n');
  }, [pendingImportPreview, tf]);

  const pendingImportDialogDescription = pendingImportPreview ? (
    <div className="import-confirm-dialog">
      <section className="import-confirm-hero">
        <div>
          <div className="import-confirm-eyebrow">
            {tf('txPage.import.previewEyebrow', `导入预检`)}
          </div>
          <strong>{pendingImportPreview.fileName}</strong>
          <p>{pendingImportPreview.modeHint}</p>
        </div>
        <span
          className={`import-confirm-mode-badge ${pendingImport?.mode === 'overwrite' ? 'danger' : pendingImport?.mode === 'merge' ? 'warning' : 'safe'}`}
        >
          {pendingImportPreview.modeLabel}
        </span>
      </section>

      <section className="import-confirm-meta-grid">
        <div className="import-confirm-meta-card">
          <span>{tf('txPage.import.cardSource', `来源`)}</span>
          <strong>{pendingImportPreview.sourceLabel}</strong>
        </div>
        <div className="import-confirm-meta-card">
          <span>{tf('txPage.import.cardDetected', `识别`)}</span>
          <strong>
            {pendingImportPreview.parsedCount} {tf('txPage.import.cardUnit', `条`)}
          </strong>
          <small>
            {tf('txPage.import.cardDataLines', `数据行`)} {pendingImportPreview.dataLines}{' '}
            {tf('txPage.import.cardSkipped', `· 跳过`)} {pendingImportPreview.skippedCount}
          </small>
        </div>
        <div className="import-confirm-meta-card import-confirm-meta-card-accent">
          <span>{tf('txPage.import.cardAppend', `新增`)}</span>
          <strong>
            {pendingImportPreview.appendCount} {tf('txPage.import.cardUnit', `条`)}
          </strong>
        </div>
        <div className="import-confirm-meta-card">
          <span>{tf('txPage.import.cardUpdate', `更新`)}</span>
          <strong>
            {pendingImportPreview.updateCount} {tf('txPage.import.cardUnit', `条`)}
          </strong>
        </div>
        <div className="import-confirm-meta-card">
          <span>{tf('txPage.import.cardSkippedDuplicates', `跳过重复`)}</span>
          <strong>
            {pendingImportPreview.skippedDuplicateCount} {tf('txPage.import.cardUnit', `条`)}
          </strong>
        </div>
      </section>

      <p className="import-confirm-category-summary">{pendingImportPreview.categorySummary}</p>
      {pendingImportPreview.preservedCategoryCount > 0 ? (
        <p className="import-confirm-skip-note" role="note">
          {pendingImportPreview.preservedCategoryNote}
        </p>
      ) : null}
      {pendingImportPreview.neutralSkipped > 0 ? (
        <p className="import-confirm-skip-note" role="note">
          {pendingImportPreview.skippedNeutralText}
        </p>
      ) : null}

      <section className="import-confirm-section">
        <div className="import-confirm-section-head">
          <strong>{tf('txPage.import.sampleHeading', `预检样例`)}</strong>
          <span>
            {tf('txPage.import.sampleBefore', `前`)} {pendingImportPreview.previewLines.length}{' '}
            {tf('txPage.import.sampleUnit', `条`)}
          </span>
        </div>
        <div className="import-confirm-list">
          {pendingImportPreview.previewLines.length ? (
            pendingImportPreview.previewLines.map((item, index) => {
              const sign = item.type === 'income' ? '+' : '-';
              return (
                <div
                  key={`preview-${index}-${item.date}-${item.amount}`}
                  className="import-confirm-row"
                >
                  <span className="import-confirm-row-index">{index + 1}</span>
                  <div className="import-confirm-row-main">
                    <strong>{item.note || tf('txPage.import.noNote', '无备注')}</strong>
                    <div className="import-confirm-row-meta">
                      <small>{resolveTransactionLocalDay(item.date)}</small>
                      <span className={`import-confirm-row-origin is-${item.categorySource}`}>
                        {item.categoryOriginText}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`import-confirm-row-amount ${item.type === 'income' ? 'income' : 'expense'}`}
                  >
                    {sign}
                    {formatCurrencyAuto(item.amount)}
                  </span>
                </div>
              );
            })
          ) : (
            <div className="import-confirm-empty">
              {tf('txPage.import.noSamples', `暂无可展示样例`)}
            </div>
          )}
        </div>
        {pendingImportPreview.allRowsTotal > 5 ? (
          <details className="import-confirm-all">
            <summary>
              {tf('txPage.import.showAllRows', '查看全部 {total} 条解析结果').replace(
                '{total}',
                String(pendingImportPreview.allRowsTotal)
              )}
            </summary>
            <div className="import-confirm-all-filters">
              <input
                type="search"
                value={importPreviewQuery}
                onChange={(event) => setImportPreviewQuery(event.target.value)}
                placeholder={tf('txPage.import.filterRowsPlaceholder', '按备注或分类筛选')}
                aria-label={tf('txPage.import.filterRowsAria', '筛选解析结果')}
              />
              <select
                value={importPreviewSourceFilter}
                onChange={(event) =>
                  setImportPreviewSourceFilter(
                    event.target.value as 'all' | 'rule' | 'keyword' | 'default' | 'preserved'
                  )
                }
                aria-label={tf('txPage.import.filterSourceAria', '按分类来源筛选')}
              >
                <option value="all">{tf('txPage.import.filterSourceAll', '全部来源')}</option>
                <option value="rule">{tf('txPage.import.filterSourceRule', '规则命中')}</option>
                <option value="keyword">
                  {tf('txPage.import.filterSourceKeyword', '关键词推断')}
                </option>
                <option value="default">
                  {tf('txPage.import.filterSourceDefault', '默认分类')}
                </option>
                <option value="preserved">
                  {tf('txPage.import.filterSourcePreserved', '保留原分类')}
                </option>
              </select>
              <span className="import-confirm-all-count">
                {tf('txPage.import.filterRowsCount', '显示 {shown} / {total} 条')
                  .replace('{shown}', String(filteredImportPreviewRows.length))
                  .replace('{total}', String(pendingImportPreview.allRowsTotal))}
              </span>
            </div>
            {filteredImportPreviewRows.length > 0 ? (
              <div className="import-confirm-all-list">
                {filteredImportPreviewRows.slice(0, 200).map((item) => {
                  const sign = item.type === 'income' ? '+' : '-';
                  return (
                    <div
                      key={`all-${item.rowNumber}-${item.date}-${item.amount}`}
                      className="import-confirm-all-row"
                    >
                      <span className="import-confirm-all-index">{item.rowNumber}</span>
                      <div className="import-confirm-all-main">
                        <strong>{item.note || tf('txPage.import.noNote', '无备注')}</strong>
                        <small>{resolveTransactionLocalDay(item.date)}</small>
                        <span className={`import-confirm-row-origin is-${item.categorySource}`}>
                          {item.categoryOriginText}
                        </span>
                      </div>
                      <span
                        className={`import-confirm-all-amount ${item.type === 'income' ? 'income' : 'expense'}`}
                      >
                        {sign}
                        {formatCurrencyAuto(item.amount)}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="import-confirm-all-empty">
                {tf('txPage.import.filterRowsEmpty', '没有符合筛选条件的解析结果。')}
              </p>
            )}
            {filteredImportPreviewRows.length > 200 ? (
              <p className="import-confirm-all-more">
                {tf('txPage.import.allRowsTruncated', '仅显示前 {shown} 条，共 {total} 条。')
                  .replace('{shown}', '200')
                  .replace('{total}', String(filteredImportPreviewRows.length))}
              </p>
            ) : null}
          </details>
        ) : null}
      </section>

      {pendingImportPreview.appendLines.length || pendingImportPreview.updateLines.length ? (
        <section className="import-confirm-impact-grid">
          <div className="import-confirm-section">
            <div className="import-confirm-section-head">
              <strong>{tf('txPage.import.appendHeading', `将新增`)}</strong>
              <span>
                {pendingImportPreview.appendLines.length}{' '}
                {tf('txPage.import.sampleCountUnit', `条样例`)}
              </span>
            </div>
            <div className="import-confirm-list compact">
              {pendingImportPreview.appendLines.length ? (
                pendingImportPreview.appendLines.map((item, index) => (
                  <div
                    key={`append-${index}-${item.date}-${item.amount}`}
                    className="import-confirm-row compact"
                  >
                    <span className="import-confirm-row-index positive">+{index + 1}</span>
                    <div className="import-confirm-row-main">
                      <strong>{item.note || tf('txPage.import.noNote', '无备注')}</strong>
                      <small>{resolveTransactionLocalDay(item.date)}</small>
                    </div>
                    <span
                      className={`import-confirm-row-amount ${item.type === 'income' ? 'income' : 'expense'}`}
                    >
                      {item.type === 'income' ? '+' : '-'}
                      {formatCurrencyAuto(item.amount)}
                    </span>
                  </div>
                ))
              ) : (
                <div className="import-confirm-empty">
                  {tf('txPage.import.noAppendSamples', `无新增样例`)}
                </div>
              )}
            </div>
          </div>

          <div className="import-confirm-section">
            <div className="import-confirm-section-head">
              <strong>{tf('txPage.import.updateHeading', `将更新`)}</strong>
              <span>
                {pendingImportPreview.updateLines.length}{' '}
                {tf('txPage.import.sampleCountUnitUpdate', `条样例`)}
              </span>
            </div>
            <div className="import-confirm-list compact">
              {pendingImportPreview.updateLines.length ? (
                pendingImportPreview.updateLines.map(({ payload }, index) => (
                  <div
                    key={`update-${index}-${payload.date}-${payload.amount}`}
                    className="import-confirm-row compact"
                  >
                    <span className="import-confirm-row-index neutral">~{index + 1}</span>
                    <div className="import-confirm-row-main">
                      <strong>{payload.note || tf('txPage.import.noNote', '无备注')}</strong>
                      <small>{resolveTransactionLocalDay(payload.date)}</small>
                    </div>
                    <span
                      className={`import-confirm-row-amount ${payload.type === 'income' ? 'income' : 'expense'}`}
                    >
                      {payload.type === 'income' ? '+' : '-'}
                      {formatCurrencyAuto(payload.amount)}
                    </span>
                  </div>
                ))
              ) : (
                <div className="import-confirm-empty">
                  {tf('txPage.import.noUpdateSamples', `无更新样例`)}
                </div>
              )}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  ) : (
    pendingImportDescription
  );

  return (
    <div className="transactions-page vi-page">
      <div className="transactions-filter-sticky-wrap">
        <TransactionFilters
          filters={filters}
          onKeywordChange={setKeyword}
          onTypeChange={setType}
          onSourceChange={setSource}
          onDatePresetChange={setDatePreset}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          onClear={clearAllFilters}
          onOpenImportCenter={() => openImportCenter()}
          importCenterOpen={importCenterOpen}
          columnOptions={columnOptions}
          columnOrder={columnOrder}
          visibleColumns={visibleColumns}
          onToggleColumn={handleToggleColumn}
          /* 列序原来只能在表头拖拽;设置面板里的上移/下移走同一条处理函数,
             保证两条路径改的是同一处状态。 */
          onColumnReorder={handleColumnReorder}
          columnWidths={columnWidths}
          onColumnResize={handleColumnResize}
          bulkSelectionEnabled={bulkSelectionEnabled}
          onToggleBulkSelection={() => setBulkSelectionEnabled((prev) => !prev)}
          minAvailableDate={availableDateBounds.min}
          maxAvailableDate={availableDateBounds.max}
          onQuickAdd={openQuickAddDrawer}
          privacyMode={privacyMode}
          onTogglePrivacy={() => setPrivacyMode((prev) => !prev)}
          sidePanelVisible={sidePanelVisible}
          onToggleSidePanel={() => setSidePanelVisible((prev) => !prev)}
          columnFiltersOpen={columnFiltersOpen}
          columnFiltersActive={hasQuickFilters}
          onToggleColumnFilters={() => setColumnFiltersOpen((open) => !open)}
        />
      </div>

      {bulkAiProgress.visible ? (
        <section
          className="import-result-banner ai-progress-banner"
          role="status"
          aria-live="polite"
        >
          <strong>{t('transactions.ui.aiRecategorize')}：</strong>
          <div className="ai-progress-main">
            <div className="ai-progress-text">
              <span>
                {t('transactions.ui.processed')} {bulkAiProgress.processed} / {bulkAiProgress.total}
              </span>
              <span>
                {t('transactions.ui.modelCount')} {bulkAiProgress.changed} ·{' '}
                {t('transactions.ui.fallbackCount')} {bulkAiProgress.fallbackChanged}
                {bulkAiProgress.aborted > 0
                  ? ` · ${t('transactions.ui.cancelled')} ${bulkAiProgress.aborted}`
                  : ''}
              </span>
            </div>
            <div className="ai-progress-track" aria-label={t('transactions.ui.aiProgress')}>
              <span
                className="ai-progress-fill"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((bulkAiProgress.processed / Math.max(1, bulkAiProgress.total)) * 100)
                  )}%`
                }}
              />
            </div>
          </div>
        </section>
      ) : null}

      {importNotice.visible ? (
        <section
          className={`import-result-banner import-result-${importNotice.variant}`}
          role="status"
          aria-live="polite"
        >
          <strong>{t('transactions.ui.importResult')}：</strong>
          <span>{importNotice.message}</span>
          {importReportText ? (
            <button type="button" onClick={() => void copyImportReport()}>
              {t('transactions.ui.copyReport')}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setImportNotice((prev) => ({ ...prev, visible: false }))}
          >
            {t('transactions.ui.gotIt')}
          </button>
        </section>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        aria-label={t('transactions.ui.importBillFile')}
        accept=".csv,text/csv,.txt,text/plain,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        style={{ display: 'none' }}
        onChange={(event) => void handleImportFile(event)}
      />

      <div
        className={`transactions-split-layout ${sidePanelVisible ? '' : 'transactions-split-layout-no-side'}`.trim()}
        ref={splitLayoutRef}
        style={sidePanelVisible ? { scrollbarGutter: 'stable' } : undefined}
      >
        <section
          className="transactions-split-main"
          style={
            splitLayoutStacked || !sidePanelVisible
              ? { width: '100%', maxWidth: '100%', minWidth: 0 }
              : { width: tablePanelWidth, maxWidth: '100%', minWidth: 560 }
          }
        >
          <TransactionTable
            showColumnFilters={columnFiltersOpen}
            showTaskSummary={false}
            onImportBill={(source) => openImport(source)}
            pageSize={pageSize}
            pageSizeOptions={[...PAGE_SIZE_OPTIONS]}
            rows={viewRows}
            total={transactions.length}
            filteredTotal={sortedRows.length}
            page={page}
            pages={pages}
            loading={loading}
            errorMessage={errorMessage}
            hasFilters={isFiltered || hasQuickFilters}
            highlightId={highlightId}
            onRetry={() => setErrorMessage('')}
            privacyMode={privacyMode}
            onClearFilters={clearAllFilters}
            sortKey={sortKey}
            sortDirection={sortDirection}
            quickFilters={quickFilters}
            onSortChange={handleSortChange}
            onQuickFilterChange={handleQuickFilterChange}
            onFirstPage={() => setPage(1)}
            onPrevPage={() => setPage(Math.max(1, page - 1))}
            onNextPage={() => setPage(Math.min(pages, page + 1))}
            onLastPage={() => setPage(pages)}
            onPageSizeChange={(size) => {
              // 切换页大小后重置到第一页，避免超页码导致用户误解“数据丢失”。
              setPageSize(size);
              setPage(1);
            }}
            onCreate={() => navigate('/transactions/new')}
            onOpenDetail={setSelectedId}
            onShare={handleOpenShareDialogForId}
            selectedIds={selectedIds}
            bulkSelectionEnabled={bulkSelectionEnabled}
            canSelectAllOnPage={canSelectAllOnPage}
            allPageSelected={allPageSelected}
            onDelete={(id) => setPendingDeleteIds([id])}
            onDeleteSelected={handleDeleteSelected}
            onBulkEditCategory={handleBulkEditCategory}
            onBulkAiRecategorize={() => void handleBulkAiRecategorize()}
            bulkAiRecategorizing={bulkAiRecategorizing}
            onBulkEditAccount={handleBulkEditAccount}
            onBulkPrintA4={handleBulkPrintA4}
            onBulkExportPdf={handleBulkExportPdf}
            bulkExportingPdf={bulkExportingPdf}
            bulkPrintTemplate={bulkPrintTemplate}
            onBulkPrintTemplateChange={setBulkPrintTemplate}
            bulkPrintFields={bulkPrintFields}
            onBulkPrintFieldsChange={setBulkPrintFields}
            categoryOptions={categories.map((item) => ({ id: item.id, name: item.name }))}
            accountOptions={accounts.map((item) => ({ id: item.id, name: item.name }))}
            onClearSelection={() => setSelectedIds([])}
            onToggleSelect={handleToggleSelect}
            onToggleSelectPage={handleToggleSelectPage}
            visibleColumns={visibleColumns}
            columnOrder={columnOrder}
            onColumnReorder={handleColumnReorder}
            columnWidths={columnWidths}
            onColumnResize={handleColumnResize}
            minAvailableDate={availableDateBounds.min}
            maxAvailableDate={availableDateBounds.max}
          />
        </section>

        {sidePanelVisible ? (
          <>
            <div className="transactions-split-divider-wrap">
              <div
                className="transactions-split-divider"
                role="separator"
                aria-label={t('transactions.ui.resizePanels')}
                aria-orientation="vertical"
                aria-valuenow={Math.round(tablePanelWidth)}
                aria-valuemin={SPLIT_MIN_LEFT_WIDTH}
                aria-valuemax={Math.round(splitMaxLeftWidth)}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (splitLayoutStacked) return;
                  const step = event.shiftKey ? SPLIT_KEYBOARD_COARSE_STEP : SPLIT_KEYBOARD_STEP;
                  let next: number | null = null;
                  if (event.key === 'ArrowLeft') next = tablePanelWidth - step;
                  else if (event.key === 'ArrowRight') next = tablePanelWidth + step;
                  else if (event.key === 'Home') next = SPLIT_MIN_LEFT_WIDTH;
                  else if (event.key === 'End') next = splitMaxLeftWidth;
                  if (next === null) return;
                  event.preventDefault();
                  setTablePanelWidth(
                    Math.min(Math.max(next, SPLIT_MIN_LEFT_WIDTH), splitMaxLeftWidth)
                  );
                }}
                onMouseDown={handleSplitDividerMouseDown}
                onClick={() => {
                  if (!splitDragged.current && !splitLayoutStacked) {
                    setTablePanelWidth(
                      tablePanelWidth >= splitMaxLeftWidth
                        ? SPLIT_MIN_LEFT_WIDTH
                        : splitMaxLeftWidth
                    );
                  }
                }}
              />
            </div>
            <aside
              className="transactions-split-side panel"
              aria-label={t('transactions.ui.currentBillChartView')}
            >
              <div className="transactions-current-bill-panel">
                <div className="transactions-insight-head">
                  <h3>{t('transactions.ui.currentBillOverview')}</h3>
                  <div className="transactions-current-bill-actions">
                    <button type="button" className="primary" onClick={openQuickAddDrawer}>
                      <Plus size={15} aria-hidden="true" />
                      {t('transactions.ui.addTransaction')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openImportCenter()}
                      aria-haspopup="dialog"
                      aria-controls={importCenterOpen ? 'bill-import-center-dialog' : undefined}
                    >
                      <FileUp size={15} aria-hidden="true" />
                      {t('transactions.ui.importBill')}
                    </button>
                    <button type="button" onClick={clearAllFilters}>
                      <FilterX size={15} aria-hidden="true" />
                      {t('transactions.ui.clearFilters')}
                    </button>
                  </div>
                </div>
                <div className="transactions-current-bill-grid">
                  <div>
                    <small>{t('transactions.ui.periodIncome')}</small>
                    <strong>{formatCurrencyAuto(currentBillSummary.income)}</strong>
                  </div>
                  <div>
                    <small>{t('transactions.ui.periodExpense')}</small>
                    <strong>{formatCurrencyAuto(currentBillSummary.expense)}</strong>
                  </div>
                  <div>
                    <small>{t('transactions.ui.periodNet')}</small>
                    <strong>{formatCurrencyAuto(currentBillSummary.net)}</strong>
                  </div>
                  <div>
                    <small>{t('transactions.ui.transactionCount')}</small>
                    <strong>{currentBillSummary.count}</strong>
                  </div>
                </div>

                <div
                  className="transactions-side-quick-filters"
                  aria-label={tf('txPage.insights.quickFiltersAria', '洞察侧栏快速筛选')}
                >
                  <div className="transactions-side-quick-filter-row">
                    <small className="muted">{tf('txPage.insights.quickDate', `快速日期`)}</small>
                    <div className="transactions-side-quick-filter-buttons">
                      <button
                        type="button"
                        aria-pressed={filters.datePreset === 'all'}
                        className={filters.datePreset === 'all' ? 'active' : ''}
                        onClick={() => setDatePreset('all')}
                      >
                        {tf('txPage.insights.dateAll', `全部`)}
                      </button>
                      <button
                        type="button"
                        aria-pressed={filters.datePreset === 'thisMonth'}
                        className={filters.datePreset === 'thisMonth' ? 'active' : ''}
                        onClick={() => setDatePreset('thisMonth')}
                      >
                        {tf('txPage.insights.dateThisMonth', `本月`)}
                      </button>
                      <button
                        type="button"
                        aria-pressed={filters.datePreset === 'last30'}
                        className={filters.datePreset === 'last30' ? 'active' : ''}
                        onClick={() => setDatePreset('last30')}
                      >
                        {tf('txPage.insights.dateLast30Days', `近30天`)}
                      </button>
                    </div>
                  </div>

                  <div className="transactions-side-quick-filter-row">
                    <small className="muted">{tf('txPage.insights.quickType', `快速类型`)}</small>
                    <div className="transactions-side-quick-filter-buttons">
                      <button
                        type="button"
                        aria-pressed={filters.type === 'all'}
                        className={filters.type === 'all' ? 'active' : ''}
                        onClick={() => setType('all')}
                      >
                        {tf('txPage.insights.typeAll', `全部`)}
                      </button>
                      <button
                        type="button"
                        aria-pressed={filters.type === 'expense'}
                        className={filters.type === 'expense' ? 'active' : ''}
                        onClick={() => setType('expense')}
                      >
                        {tf('txPage.insights.typeExpense', `支出`)}
                      </button>
                      <button
                        type="button"
                        aria-pressed={filters.type === 'income'}
                        className={filters.type === 'income' ? 'active' : ''}
                        onClick={() => setType('income')}
                      >
                        {tf('txPage.insights.typeIncome', `收入`)}
                      </button>
                    </div>
                  </div>
                </div>

                {currentBillSummary.maxExpense ? (
                  <button
                    type="button"
                    className="transactions-current-bill-max"
                    onClick={() => setSelectedId(currentBillSummary.maxExpense?.item.id || null)}
                  >
                    {t('transactions.ui.maxExpense')}: {currentBillSummary.maxExpense.categoryName}{' '}
                    · {formatCurrencyAuto(currentBillSummary.maxExpense.item.amount)}
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                ) : (
                  <small className="muted">{t('transactions.ui.noExpenseData')}</small>
                )}
              </div>

              <div className="transactions-insight-charts">
                <div className="transactions-side-chart-card" ref={pieRef}>
                  <h4>{tf('txPage.insights.pieTitle', `分类占比`)}</h4>
                  {showPie ? (
                    <div className="transactions-pie-wrap">
                      <div
                        className="transactions-pie"
                        style={{
                          background: pieGradient !== 'none' ? pieGradient : pieFallbackColor,
                          opacity: pieOpacity
                        }}
                      />
                      <div className="transactions-pie-legend">
                        {categoryPieData.length === 0 ? (
                          <p className="muted">{tf('txPage.insights.noData', `暂无数据`)}</p>
                        ) : null}
                        {categoryPieData.map((item) => (
                          <p key={item.name}>
                            <i style={{ background: item.color }} />
                            <span>{item.name}</span>
                            <small>{item.percent.toFixed(1)}%</small>
                            <strong>{formatCurrencyAuto(item.amount)}</strong>
                          </p>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div style={{ minHeight: 240 }} />
                  )}
                </div>

                <div className="transactions-side-chart-card" ref={curveRef}>
                  <h4>{tf('txPage.insights.curveTitle', `累计净额`)}</h4>
                  {showCurve ? (
                    <div className="transactions-curve-list">
                      {curveData.length === 0 ? (
                        <p className="muted">{tf('txPage.insights.noData', `暂无数据`)}</p>
                      ) : null}
                      {curveData.map((point, index) => (
                        <div
                          key={`${point.label}-${index}`}
                          className="transactions-curve-row"
                          data-negative={point.value < 0}
                        >
                          <span>{point.label}</span>
                          <div>
                            <i
                              style={{
                                width: `${(Math.abs(point.value) / curveMaxAbs) * 100}%`
                              }}
                            />
                          </div>
                          <strong>{formatCurrencyAuto(point.value)}</strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ minHeight: 180 }} />
                  )}
                </div>
              </div>
            </aside>
          </>
        ) : null}
      </div>

      <TransactionDetailDrawer
        open={Boolean(selected)}
        transaction={selected}
        categoryName={selectedCategoryName}
        accountName={selectedAccountName}
        source={selectedSource}
        relatedOrigin={selectedRelatedOrigin}
        relatedRefunds={selectedRefundChildren}
        onClose={() => setSelectedId(null)}
        onCopyNote={() => void copyText(selected?.note ?? '', tf('txPage.copy.note', '备注已复制'))}
        onCopyJson={() =>
          void copyText(JSON.stringify(selected, null, 2), tf('txPage.copy.generic', 'JSON 已复制'))
        }
        onShareBill={handleOpenShareDialog}
        onDelete={() => {
          if (!selected) {
            return;
          }
          setPendingDeleteIds([selected.id]);
        }}
        onRefund={() => {
          if (!selected) {
            return;
          }
          setPendingRefundTransactionId(selected.id);
        }}
        onAiRecategorize={() => {
          if (!selected) return;

          const targetId = selected.id;
          const requestId = singleAiRequestRef.current + 1;
          singleAiRequestRef.current = requestId;
          setAiRecategorizingId(targetId);

          void recategorizeByAi(selected)
            .then((result) => {
              // 请求期间目标流水被删除时,不提示「已完成重分类」。
              if (!useFinanceStore.getState().transactions.some((item) => item.id === targetId)) {
                return;
              }
              if (result === 'changed') {
                showToast(tf('txPage.ai.singleApplied', '已按大模型建议完成重分类。'), 'success');
                return;
              }
              if (result === 'fallback-changed') {
                showToast(
                  tf('txPage.ai.singleAppliedFallback', '已按账单信息完成 AI 重分类。'),
                  'success'
                );
                return;
              }
              showToast(
                tf('txPage.ai.singleUnchanged', 'AI 分类建议未变化，无需替换。'),
                'warning'
              );
            })
            .finally(() => {
              // 用户可能已关闭详情并给另一条流水发起 AI 重分类;旧请求结束
              // 不能把新请求的加载状态清掉。
              if (requestId === singleAiRequestRef.current) {
                setAiRecategorizingId(null);
              }
            });
        }}
        onAttachmentUploaded={handleAttachmentUploaded}
        onAttachmentUploadStatus={handleAttachmentUploadStatus}
        aiRecategorizing={selected ? aiRecategorizingId === selected.id : false}
        privacyMode={privacyMode}
        onQuickAdd={openQuickAddDrawer}
      />

      {quickAddOpen ? (
        <div className="quick-add-overlay" role="presentation" onClick={closeQuickAddDrawer}>
          <aside
            ref={quickAddDrawerRef}
            className="quick-add-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={tf('txPage.quickAdd.aria', '快速新增账目')}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="quick-add-header">
              <button
                type="button"
                className="quick-add-header-action"
                onClick={closeQuickAddDrawer}
                aria-label={tf('txPage.quickAdd.cancelAria', '取消快速记账')}
              >
                {tf('txPage.common.cancel', `取消`)}
              </button>
              <h3>{tf('txPage.quickAdd.title', `记一笔`)}</h3>
            </header>

            <div className="quick-add-body">
              <section className="quick-add-main">
                <div
                  className="quick-add-type-tabs"
                  role="group"
                  aria-label={tf('txPage.quickAdd.typeGroupAria', '账目类型')}
                >
                  <button
                    type="button"
                    className={quickAddType === 'expense' ? 'is-active' : ''}
                    aria-pressed={quickAddType === 'expense'}
                    onClick={() => {
                      setQuickAddType('expense');
                      setQuickAddRuleAppliedId('');
                      setQuickAddErrorKey('');
                    }}
                  >
                    {tf('txPage.quickAdd.expense', `支出`)}
                  </button>
                  <button
                    type="button"
                    className={quickAddType === 'income' ? 'is-active' : ''}
                    aria-pressed={quickAddType === 'income'}
                    onClick={() => {
                      setQuickAddType('income');
                      setQuickAddRuleAppliedId('');
                      setQuickAddErrorKey('');
                    }}
                  >
                    {tf('txPage.quickAdd.income', `收入`)}
                  </button>
                </div>
                <div className="quick-add-budget-hint" id="quick-add-budget-hint">
                  {quickAddBudgetSummary.dailyBudget === null ? (
                    <span>
                      {tf('txPage.quickAdd.todaySpent', `当日已支出`)}{' '}
                      <strong>{formatCurrency(quickAddBudgetSummary.spent)}</strong>
                      {quickAddType === 'expense' &&
                      quickAddBudgetSummary.projected !== quickAddBudgetSummary.spent
                        ? `${tf('txPage.quickAdd.afterEntry', `，记入后 `)}${formatCurrency(quickAddBudgetSummary.projected)}`
                        : ''}
                    </span>
                  ) : (
                    <>
                      <span>
                        {tf('txPage.quickAdd.dailyBudget', `当日参考预算`)}{' '}
                        <strong>{formatCurrency(quickAddBudgetSummary.dailyBudget)}</strong>
                      </span>
                      <span>
                        {tf('txPage.quickAdd.spent', `已支出`)}{' '}
                        {formatCurrency(quickAddBudgetSummary.spent)}
                        {tf('txPage.quickAdd.afterEntryRemaining', `，记入后剩余`)}{' '}
                        <strong
                          className={
                            quickAddBudgetSummary.remaining !== null &&
                            quickAddBudgetSummary.remaining < 0
                              ? 'is-over'
                              : ''
                          }
                        >
                          {formatCurrency(quickAddBudgetSummary.remaining ?? 0)}
                        </strong>
                      </span>
                    </>
                  )}
                  <i
                    className="quick-add-budget-progress"
                    hidden={quickAddBudgetSummary.dailyBudget === null}
                    style={{
                      width: `${Math.min(
                        100,
                        quickAddBudgetSummary.dailyBudget
                          ? (quickAddBudgetSummary.projected / quickAddBudgetSummary.dailyBudget) *
                              100
                          : 0
                      )}%`
                    }}
                  />
                </div>

                <div
                  id="quick-add-category"
                  className="quick-category-picker"
                  role="radiogroup"
                  tabIndex={-1}
                  aria-label={tf('txPage.quickAdd.category', '分类')}
                  aria-invalid={
                    quickAddErrorKey === QUICK_ADD_ERROR_KEYS.selectCategory.key || undefined
                  }
                  aria-describedby={
                    quickAddErrorKey === QUICK_ADD_ERROR_KEYS.selectCategory.key
                      ? 'quick-add-error'
                      : undefined
                  }
                >
                  <div className="quick-category-heading">
                    {tf('txPage.quickAdd.category', '分类')}
                    <strong>{quickCategoryLabels.get(quickAddCategoryId)}</strong>
                  </div>
                  <div className="quick-category-options" key={quickAddType}>
                    {quickAddCategoryOptions.map((item) => {
                      const name = quickCategoryLabels.get(item.id) || item.name;
                      return (
                        <label key={item.id} title={name}>
                          <input
                            type="radio"
                            name="quick-category"
                            checked={quickAddCategoryId === item.id}
                            value={item.id}
                            onChange={() => {
                              setQuickAddCategoryId(item.id);
                              setQuickAddRuleAppliedId('');
                              setQuickAddErrorKey('');
                            }}
                          />
                          <CategoryLabel name={name} />
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div className="quick-add-meta-grid">
                  <div className="quick-add-meta-field">
                    <label htmlFor="quick-add-account">
                      {tf('txPage.quickAdd.account', `账户`)}
                    </label>
                    <select
                      id="quick-add-account"
                      value={quickAddAccountId}
                      aria-invalid={
                        quickAddErrorKey === QUICK_ADD_ERROR_KEYS.selectAccount.key || undefined
                      }
                      aria-describedby={
                        quickAddErrorKey === QUICK_ADD_ERROR_KEYS.selectAccount.key
                          ? 'quick-add-error'
                          : undefined
                      }
                      onChange={(event) => {
                        setQuickAddAccountId(event.target.value);
                        setQuickAddErrorKey('');
                      }}
                    >
                      {accounts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="quick-add-meta-field">
                    <label htmlFor="quick-add-date">{tf('txPage.quickAdd.date', `日期`)}</label>
                    <DatePicker
                      id="quick-add-date"
                      value={quickAddDate}
                      onChange={setQuickAddDate}
                      ariaLabel={tf('txPage.quickAdd.dateAria', '日期')}
                    />
                  </div>
                  <div className="quick-add-meta-field is-note">
                    <label htmlFor="quick-add-note">{tf('txPage.quickAdd.note', `备注`)}</label>
                    <input
                      id="quick-add-note"
                      placeholder={tf('txPage.quickAdd.optional', '可选')}
                      value={quickAddNote}
                      onChange={(event) => {
                        setQuickAddNote(event.target.value);
                        setQuickAddRuleAppliedId('');
                      }}
                    />
                  </div>
                </div>

                {quickAddRuleSuggestion ? (
                  <div className="quick-add-rule-suggestion" role="status" aria-live="polite">
                    <span>
                      {tf('txPage.quickAdd.ruleSuggestion', '规则建议：{category}（命中“{token}”）')
                        .replace('{category}', quickAddRuleSuggestion.categoryName)
                        .replace('{token}', quickAddRuleSuggestion.token)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickAddCategoryId(quickAddRuleSuggestion.categoryId);
                        setQuickAddRuleAppliedId(quickAddRuleSuggestion.ruleId);
                        setQuickAddErrorKey('');
                      }}
                    >
                      {tf('txPage.quickAdd.ruleApply', '使用')}
                    </button>
                  </div>
                ) : null}

                {quickAddErrorKey ? (
                  <small id="quick-add-error" className="error" role="alert">
                    {t(quickAddErrorKey)}
                  </small>
                ) : null}
              </section>

              <section
                className="quick-add-keypad-panel"
                role="group"
                aria-label={tf('txPage.quickAdd.keypadAria', '金额键盘')}
              >
                <div className="quick-add-amount-stage">
                  <label htmlFor="quick-add-expression">
                    {tf('txPage.quickAdd.amount', `金额`)}
                  </label>
                  <div className="quick-add-amount-input">
                    <span aria-hidden="true">¥</span>
                    <textarea
                      id="quick-add-expression"
                      ref={quickAddAmountInputRef}
                      aria-invalid={
                        quickAddErrorKey === QUICK_ADD_ERROR_KEYS.invalidAmount.key || undefined
                      }
                      autoFocus
                      inputMode="decimal"
                      placeholder="0"
                      rows={1}
                      value={quickAddExpression}
                      style={{ fontSize: `${getQuickAddAmountFontSize(quickAddExpression)}px` }}
                      onChange={(event) => {
                        setQuickAddExpression(event.target.value);
                        setQuickAddErrorKey('');
                      }}
                      aria-describedby={
                        quickAddErrorKey === QUICK_ADD_ERROR_KEYS.invalidAmount.key
                          ? 'quick-add-error quick-add-budget-hint'
                          : 'quick-add-budget-hint'
                      }
                    />
                  </div>
                  {quickAddExpression &&
                  quickAddCalculatedAmount !== null &&
                  quickAddExpression !== String(quickAddCalculatedAmount) ? (
                    <small>
                      {tf('txPage.quickAdd.total', `合计 ¥`)}
                      {quickAddCalculatedAmount}
                    </small>
                  ) : null}
                </div>
                <AmountKeypad onKey={handleQuickAddKeypadInput} />
              </section>
            </div>

            <footer className="quick-add-footer">
              {/*
                「再记一笔」借鉴自同类记账 App 的记一笔界面:连着记多笔时不用反复重开弹层。
                类型/分类/账户/日期保留,只清金额与备注(备注属于单笔,留着会误记到下一笔)。
              */}
              <button
                type="button"
                className="quick-add-save-next"
                onClick={() => handleSaveQuickAdd(true)}
              >
                {tf('txPage.quickAdd.saveAndNext', `再记一笔`)}
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => handleSaveQuickAdd(false)}
                title={tf('txPage.quickAdd.saveShortcutHint', '完成记账（Ctrl / ⌘ + Enter）')}
                aria-keyshortcuts="Control+Enter Meta+Enter"
              >
                {tf('txPage.quickAdd.save', `完成记账`)}
              </button>
              <small role="status">{quickAddDraftStatus}</small>
            </footer>
          </aside>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingImport)}
        title={tf('txPage.import.confirmStep2Title', '第 2 步：导入预检确认')}
        description={pendingImportDialogDescription}
        confirmText={
          pendingImport?.mode === 'overwrite'
            ? tf('txPage.import.confirmOverwrite', '确认进入第 3 步（覆盖写入）')
            : tf('txPage.import.confirmWrite', '确认进入第 3 步（写入账本）')
        }
        cancelText={tf('txPage.common.cancel', '取消')}
        danger={pendingImport?.mode === 'overwrite'}
        onConfirm={handleConfirmPendingImport}
        onCancel={() => setPendingImport(null)}
      />

      <BillImportCenterDialog
        open={importCenterOpen}
        onClose={closeImportCenter}
        highlightSource={importHighlight}
        importMode={importMode}
        onImportModeChange={setImportMode}
        onImport={(source) => openImport(source)}
        onExport={() => {
          closeImportCenter();
          exportTransactionsCsv(filteredRows);
        }}
        onCheckDuplicates={() => {
          closeImportCenter();
          handleCheckDuplicates();
        }}
      />

      {shareDialogOpen && selected ? (
        <div className="dialog-overlay" role="presentation" onClick={handleCloseShareDialog}>
          <section
            ref={shareDialogRef}
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-label={tf('txPage.share.title', '分享账单')}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="dialog-header">{tf('txPage.share.dialogTitle', `分享账单`)}</header>
            <div className="dialog-body" style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'grid', gap: 8 }}>
                <strong>{tf('txPage.share.template', `分享模板`)}</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={shareTemplate === 'full' ? 'primary' : ''}
                    onClick={() => setShareTemplate('full')}
                  >
                    {tf('txPage.share.templateFull', `完整`)}
                  </button>
                  <button
                    type="button"
                    className={shareTemplate === 'masked' ? 'primary' : ''}
                    onClick={() => setShareTemplate('masked')}
                  >
                    {tf('txPage.share.templateMasked', `脱敏`)}
                  </button>
                  <button
                    type="button"
                    className={shareTemplate === 'summary' ? 'primary' : ''}
                    onClick={() => setShareTemplate('summary')}
                  >
                    {tf('txPage.share.templateSummary', `摘要`)}
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gap: 8 }}>
                <strong>{tf('txPage.share.fields', `包含字段`)}</strong>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={shareIncludeAccount}
                    onChange={(event) => setShareIncludeAccount(event.target.checked)}
                    disabled={shareTemplate === 'summary'}
                  />
                  <span>{tf('txPage.share.fieldAccount', `账户`)}</span>
                </label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={shareIncludeNote}
                    onChange={(event) => setShareIncludeNote(event.target.checked)}
                  />
                  <span>{tf('txPage.share.fieldNote', `备注`)}</span>
                </label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={shareIncludeAttachments}
                    onChange={(event) => setShareIncludeAttachments(event.target.checked)}
                    disabled={shareTemplate === 'summary'}
                  />
                  <span>{tf('txPage.share.attachmentHint', `附件提示`)}</span>
                </label>
              </div>

              <div style={{ display: 'grid', gap: 8 }}>
                <strong>{tf('txPage.share.preview', `预览`)}</strong>
                <textarea
                  readOnly
                  value={shareText}
                  rows={12}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
            </div>
            <footer className="dialog-footer">
              <button type="button" onClick={handleCloseShareDialog}>
                {tf('txPage.share.close', `关闭`)}
              </button>
              <button type="button" className="primary" onClick={() => void handleCopyShareText()}>
                {tf('txPage.share.copyText', `复制文案`)}
              </button>
            </footer>
          </section>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingRefundTransaction)}
        title={tf('txPage.refund.confirmTitle', '确认退款并回补账户')}
        description={
          pendingRefundTransaction ? (
            <div className="confirm-flow-copy">
              <p>
                {tf('txPage.refund.confirmWillCreatePrefix', `将为“`)}
                {pendingRefundTransaction.note ||
                  tf('txPage.refund.confirmThisTransaction', '该交易')}
                {tf('txPage.refund.confirmWillCreateSuffix', `”创建退款记录。`)}
              </p>
              <AmountBreakdown
                rows={[
                  {
                    label: tf('txPage.refund.originalAmount', '原交易金额'),
                    amount: formatCurrency(Number(pendingRefundTransaction.amount) || 0)
                  },
                  {
                    label: tf('txPage.refund.refundedAmount', '已退款金额'),
                    amount: formatCurrency(pendingRefundedAmount),
                    tone: 'neutral'
                  },
                  {
                    label: tf('txPage.refund.thisRefundAmount', '本次退款金额'),
                    amount: formatCurrency(pendingRefundThisAmount),
                    tone: 'warning'
                  }
                ]}
                total={{
                  label: tf('txPage.refund.afterRefundAccount', '退款后回补账户'),
                  amount: formatCurrency(pendingRefundThisAmount),
                  tone: 'success'
                }}
              />
              {pendingRefundRemainingAmount > 0 ? (
                <label className="confirm-flow-field">
                  <span>
                    {tf('txPage.refund.amountInputLabel', '本次退款金额(可改小做部分退款)')}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0.01}
                    max={pendingRefundRemainingAmount}
                    step="0.01"
                    value={pendingRefundAmountInput}
                    placeholder={pendingRefundRemainingAmount.toFixed(2)}
                    onChange={(event) => setPendingRefundAmountInput(event.target.value)}
                    aria-label={tf('txPage.refund.amountInputAria', '本次退款金额')}
                  />
                  <small className="muted">
                    {tf('txPage.refund.remainingHint', '最多可退')}{' '}
                    {formatCurrency(pendingRefundRemainingAmount)}
                  </small>
                </label>
              ) : null}
              <p className="muted">
                {tf(
                  'txPage.refund.detailHint',
                  `退款记录会写入余额变动明细，原交易的可退款金额会同步更新。`
                )}
              </p>
            </div>
          ) : (
            ''
          )
        }
        confirmText={`${tf('txPage.refund.confirmPrefix', `确认退款（`)}${formatCurrency(pendingRefundThisAmount)}）`}
        cancelText={tf('txPage.common.cancel', '取消')}
        danger
        onConfirm={handleRefundConfirm}
        onCancel={() => {
          setPendingRefundTransactionId(null);
          setPendingRefundAmountInput('');
        }}
      />

      <ConfirmDialog
        open={pendingDeleteIds.length > 0}
        title={
          pendingDeleteIds.length > 1
            ? tf('txPage.confirm.bulkDeleteTitle', '确认批量移入回收站')
            : tf('txPage.confirm.deleteTitle', '确认移入回收站')
        }
        description={
          <>
            {pendingDeleteIds.length > 1
              ? `${tf('txPage.confirm.bulkDeleteHead', `即将把 `)}${pendingDeleteIds.length}${tf('txPage.confirm.bulkDeleteTail', ` 条交易移入回收站。你之后仍可在回收站恢复或彻底删除。是否继续？`)}`
              : tf(
                  'txPage.confirm.deleteDescription',
                  '该交易将先移入回收站。你之后仍可在回收站恢复或彻底删除。是否继续？'
                )}
            {pendingDeleteCascadeRefundCount > 0 ? (
              <span className="dialog-cascade-note">
                {tf(
                  'txPage.confirm.refundCascade',
                  '其中 {count} 笔退款/冲正会一并移入回收站。'
                ).replace('{count}', String(pendingDeleteCascadeRefundCount))}
              </span>
            ) : null}
          </>
        }
        confirmText={
          pendingDeleteIds.length > 1
            ? tf('txPage.confirm.bulkDeleteConfirm', '确认移入回收站')
            : tf('txPage.confirm.deleteConfirm', '移入回收站')
        }
        cancelText={tf('txPage.confirm.cancel', '取消')}
        danger
        onConfirm={handleDeleteConfirm}
        onCancel={() => setPendingDeleteIds([])}
      />

      <PrintPreviewDialog
        open={printPreview !== null}
        html={printPreview?.html ?? ''}
        onCancel={() => setPrintPreview(null)}
        onPrint={() => {
          const preview = printPreview;
          setPrintPreview(null);
          if (!preview) {
            return;
          }
          try {
            printHtmlWithIframe(preview.html);
            if (preview.preferPdf) {
              showToast(
                tf('txPage.print.savePdfHint', '请在系统打印框里选择“保存为 PDF”完成导出。'),
                'success'
              );
            }
          } catch (error) {
            showToast(
              error instanceof Error
                ? error.message
                : tf('txPage.print.failed', '打印失败,请检查浏览器权限。'),
              'error'
            );
          }
        }}
      />

      <ConfirmDialog
        open={dedupeStep === 'overwrite'}
        title={tf('txPage.dedupe.foundTitle', '发现疑似重复账单')}
        description={
          <>
            <p>
              {`${tf('txPage.dedupe.foundHead', '检测完成:发现 ')}${dedupeCount}${tf(
                'txPage.dedupe.foundTail',
                '条疑似重复账单。'
              )}`}
            </p>
            <p>
              {tf(
                'txPage.dedupe.overwriteBody',
                '覆盖:每组保留最新一条,其余删除,并把它们的信息(备注、单号、标签)并入保留的那条。'
              )}
            </p>
          </>
        }
        confirmText={tf('txPage.dedupe.overwriteAction', '覆盖并合并')}
        cancelText={tf('txPage.dedupe.overwriteSkip', '先不覆盖')}
        onConfirm={applyDedupeOverwrite}
        onCancel={() => setDedupeStep('delete')}
      />
      <ConfirmDialog
        open={dedupeStep === 'delete'}
        title={tf('txPage.dedupe.deleteTitle', '删除重复账单?')}
        description={tf(
          'txPage.dedupe.deleteBody',
          '不覆盖的话,每组保留最早一条,其余重复条目移入回收站(之后仍可恢复)。'
        )}
        confirmText={tf('txPage.dedupe.deleteAction', '删除重复')}
        cancelText={tf('txPage.dedupe.deleteSkip', '不处理')}
        danger
        onConfirm={applyDedupeDelete}
        onCancel={() => closeDedupeDialog(true)}
      />
      <Toast
        visible={toast.visible}
        message={toast.message}
        variant={toast.variant}
        focusOnShow={toast.focus}
        duration={toastUndo && toast.variant === 'success' ? 6000 : 2200}
        actionLabel={
          toastUndo && toast.variant === 'success' ? tf('txPage.toast.undo', '撤销') : undefined
        }
        onAction={toastUndo?.kind === 'delete' ? undoLastDelete : undoLastQuickAdd}
        onClose={() => {
          setToast((prev) => ({ ...prev, visible: false }));
          setToastUndo(null);
        }}
      />
    </div>
  );
}
