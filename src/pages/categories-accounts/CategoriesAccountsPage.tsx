import {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useRovingTabNavigation } from '../../shared/hooks/useRovingTabNavigation';
import {
  Ellipsis,
  LayoutGrid,
  List,
  Layers,
  Tags,
  Wallet,
  Search,
  Pencil,
  Plus,
  Landmark
} from 'lucide-react';
import { AccountPresetPicker } from '../../features/accounts/ui/AccountPresetPicker';
import './workspace.css';
import { findDuplicateCategory, useFinanceStore } from '../../shared/store/useFinanceStore';
import { formatCurrencyFixed2 } from '../../shared/lib/format';
import { useTFallback } from '../../shared/lib/useTFallback';
import { preferredScrollBehavior } from '../../shared/lib/motion';
import { EmptyState } from '../../shared/ui/EmptyState';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { Toast } from '../../shared/ui/Toast';
import { ALIPAY_LOGO_URL, WECHAT_LOGO_URL } from '../../shared/config/brandAssets';
import {
  ACCOUNT_PRESETS,
  GENERAL_ACCOUNT_TYPES,
  getAccountDisplayIconKind,
  getAccountDisplayIconUrl,
  getAccountTypeLabel,
  isAlipayAccountName,
  isWechatAccountName
} from '../../features/accounts/model/accountTypes';
import { AccountIcon } from '../../features/accounts/ui/accountIcons';
import type { AccountType } from '../../features/accounts/model/accountTypes';
import type { Category } from '../../entities/category/types';
import { roundMoney } from '../../shared/lib/money';

function normalizeNameInput(raw: string) {
  return raw.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
}

function isValidName(name: string) {
  return name.length >= 1 && name.length <= 24;
}

const CATEGORY_COLORS = [
  '#f97316',
  '#ec4899',
  '#8b5cf6',
  '#22c55e',
  '#06b6d4',
  '#ef4444',
  '#6366f1'
];
const CATEGORY_ICONS = ['🍜', '💰', '🛍️', '🏠', '🚇', '🎁', '📚', '💡', '📦'];

/** 折叠状态要记住:以前是纯 useState,刷新或离开再回来又全展开了。 */
const CATEGORY_COLLAPSE_STATE_KEY = 'ledgerflow-category-collapse-state-v1';

function readCollapsedCategoryIds(): string[] {
  try {
    const raw = window.localStorage.getItem(CATEGORY_COLLAPSE_STATE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function writeCollapsedCategoryIds(ids: string[]) {
  try {
    window.localStorage.setItem(CATEGORY_COLLAPSE_STATE_KEY, JSON.stringify(ids));
  } catch {
    // 存不了(隐私模式/配额满)也不影响使用,只是这一轮不记住。
  }
}

const CATEGORY_APPEARANCE_RULES: Array<{ pattern: RegExp; icon: string; color: string }> = [
  { pattern: /(工资|薪资|奖金|收入|salary|bonus|income)/i, icon: '💰', color: '#22c55e' },
  { pattern: /(餐|饭|外卖|奶茶|咖啡|food|meal|restaurant)/i, icon: '🍜', color: '#f97316' },
  { pattern: /(交通|地铁|公交|打车|加油|停车|taxi|metro|bus)/i, icon: '🚇', color: '#06b6d4' },
  { pattern: /(住房|房租|家居|物业|home|rent|house)/i, icon: '🏠', color: '#8b5cf6' },
  { pattern: /(购物|网购|衣服|日用|shopping|mall|store)/i, icon: '🛍️', color: '#ec4899' },
  { pattern: /(礼物|人情|gift|present|红包)/i, icon: '🎁', color: '#ef4444' },
  { pattern: /(学习|教育|课程|书|study|book|course)/i, icon: '📚', color: '#6366f1' }
];

function hashString(value: string) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function inferCategoryAppearance(name: string, kind: 'income' | 'expense') {
  const normalized = name.trim();
  if (normalized) {
    const matched = CATEGORY_APPEARANCE_RULES.find((rule) => rule.pattern.test(normalized));
    if (matched) {
      return { icon: matched.icon, color: matched.color };
    }
  }

  if (kind === 'income') {
    return { icon: '💰', color: '#22c55e' };
  }

  const seed = hashString(`${normalized}-${kind}`);
  return {
    icon: CATEGORY_ICONS[seed % CATEGORY_ICONS.length],
    color: CATEGORY_COLORS[seed % CATEGORY_COLORS.length]
  };
}

type CreateCategoryResult = 'created' | 'invalid' | 'duplicate';

const presets = ACCOUNT_PRESETS.filter((p) => GENERAL_ACCOUNT_TYPES.includes(p.type));
const bankAliases: Record<string, string> = {
  工行: '工商银行',
  建行: '建设银行',
  农行: '农业银行',
  中行: '中国银行',
  招行: '招商银行',
  交行: '交通银行',
  浦发: '浦发银行',
  邮储: '中国邮政储蓄银行',
  民生: '中国民生银行',
  兴业: '兴业银行',
  中信: '中信银行',
  光大: '中国光大银行',
  平安: '平安银行',
  广发: '广发银行',
  北京: '北京银行',
  上海: '上海银行'
};
const localBanks = Object.values(bankAliases);
const CATEGORY_KIND_TABS = ['expense', 'income'] as const;

function validAmount(raw: string) {
  return /^[+-]?(?:\d{1,12}(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw.trim());
}

export function CategoriesAccountsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightAccountId = searchParams.get('highlight') ?? '';
  const tf = useTFallback();
  const categories = useFinanceStore((s) => s.categories);
  const accounts = useFinanceStore((s) => s.accounts);
  const transactions = useFinanceStore((s) => s.transactions);
  const addCategory = useFinanceStore((s) => s.addCategory);
  const updateCategory = useFinanceStore((s) => s.updateCategory);
  const reorderCategories = useFinanceStore((s) => s.reorderCategories);
  const removeCategory = useFinanceStore((s) => s.removeCategory);
  const restoreCategory = useFinanceStore((s) => s.restoreCategory);
  const addAccount = useFinanceStore((s) => s.addAccount);
  const addTransaction = useFinanceStore((s) => s.addTransaction);
  const updateTransaction = useFinanceStore((s) => s.updateTransaction);
  const updateAccountBalance = useFinanceStore((s) => s.updateAccountBalance);
  const reorderAccounts = useFinanceStore((s) => s.reorderAccounts);
  const removeAccount = useFinanceStore((s) => s.removeAccount);
  const restoreAccount = useFinanceStore((s) => s.restoreAccount);

  const [categoryName, setCategoryName] = useState('');
  const [categoryKind, setCategoryKind] = useState<'income' | 'expense'>('expense');
  const [showRootCategoryForm, setShowRootCategoryForm] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editCategoryName, setEditCategoryName] = useState('');
  const [editCategoryParentId, setEditCategoryParentId] = useState('');
  const [categoryActionError, setCategoryActionError] = useState('');
  /** 收起的父级分类 id:让「两级结构」能一眼看清,而不是 16 行平铺。 */
  const [collapsedCategoryIds, setCollapsedCategoryIds] = useState<string[]>(() =>
    readCollapsedCategoryIds()
  );
  /** 展开的「更多操作」行;同一时间只开一行,避免又变回一排按钮。 */
  const [openCategoryActionId, setOpenCategoryActionId] = useState<string | null>(null);
  const categoryNameInputRef = useRef<HTMLInputElement | null>(null);
  const editCategoryNameInputRef = useRef<HTMLInputElement | null>(null);
  /**
   * 行内新增子分类。
   *
   * 原来「+子分类」只是把父级塞进页面顶部的表单并聚焦,用户得滚回顶部才能输入 ——
   * 想给「餐饮」加个子分类,视线要在列表和顶部之间来回跳。
   * 现在点一下就在该分类下方展开输入框,原地输入、回车即建。
   */
  /**
   * 没有子分类的一级分类默认收起。
   *
   * 折叠状态原本是「记住被收起的 id」,默认全展开 —— 于是 17 个分类全都显示
   * 「还没有子分类」的提示,纯噪音。有子分类的仍按原逻辑默认展开;
   * 没有子分类的要用户主动点开,展开时给出提示,这样「点开」才有意义。
   */
  const [expandedEmptyCategoryIds, setExpandedEmptyCategoryIds] = useState<string[]>([]);
  const [inlineChildParentId, setInlineChildParentId] = useState<string | null>(null);
  const [inlineChildName, setInlineChildName] = useState('');
  const [inlineChildError, setInlineChildError] = useState('');
  const inlineChildInputRef = useRef<HTMLInputElement | null>(null);

  // 折叠状态写回本地:下次进来保持原样。
  useEffect(() => {
    writeCollapsedCategoryIds(collapsedCategoryIds);
  }, [collapsedCategoryIds]);

  // 行内输入框一出现就聚焦。用 effect 而不是 requestAnimationFrame:
  // rAF 在测试环境(jsdom)不会同步触发,断言「已聚焦」会稳定失败。
  useEffect(() => {
    if (!inlineChildParentId) return;
    inlineChildInputRef.current?.focus();
  }, [inlineChildParentId]);
  useEffect(() => {
    if (showRootCategoryForm) categoryNameInputRef.current?.focus();
  }, [showRootCategoryForm]);
  const [accountName, setAccountName] = useState('');
  const [accountType, setAccountType] = useState<AccountType | ''>('');
  const [accountInitialBalance, setAccountInitialBalance] = useState('');
  const [adjustAmounts, setAdjustAmounts] = useState<Record<string, string>>({});
  const [pendingDeleteAccountId, setPendingDeleteAccountId] = useState<string | null>(null);
  const [pendingDeleteCategoryId, setPendingDeleteCategoryId] = useState<string | null>(null);
  const [pendingRemoveTagLabel, setPendingRemoveTagLabel] = useState<string | null>(null);
  const [editingBalances, setEditingBalances] = useState<Record<string, string>>({});
  const [showAllAccounts, setShowAllAccounts] = useState(false);
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [accountError, setAccountError] = useState('');
  const [accountErrorField, setAccountErrorField] = useState<'' | 'name' | 'type' | 'balance'>('');
  const clearAccountError = () => {
    setAccountError('');
    setAccountErrorField('');
  };
  const [mergeTargetByTag, setMergeTargetByTag] = useState<Record<string, string>>({});
  /** 分类/账户操作反馈;移入回收站可安全恢复时提供 6 秒撤销入口。 */
  const [actionToast, setActionToast] = useState<{
    visible: boolean;
    message: string;
    undo: { kind: 'category' | 'account'; id: string; name: string } | null;
    /** 仅当操作让原输入框/表单消失时才把焦点交给提示;内联新增子分类不抢输入焦点。 */
    focus: boolean;
  }>({ visible: false, message: '', undo: null, focus: true });
  const handleUndoTrash = () => {
    const undo = actionToast.undo;
    if (!undo) return;
    if (undo.kind === 'category') {
      restoreCategory(undo.id);
    } else {
      restoreAccount(undo.id);
    }
    setActionToast({
      visible: true,
      message: tf('categoriesAccounts.restoredToast', '已恢复“{name}”。').replace(
        '{name}',
        undo.name
      ),
      undo: null,
      focus: true
    });
  };

  useEffect(() => {
    if (!highlightAccountId) return;
    setWorkspace('accounts');
    setShowAllAccounts(true);
    const scrollTimer = window.setTimeout(() => {
      document
        .getElementById(`account-card-${highlightAccountId}`)
        ?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'center' });
    }, 180);
    const clearTimer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      next.delete('highlight');
      setSearchParams(next, { replace: true });
    }, 1200);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightAccountId, searchParams, setSearchParams]);
  const [editingTagKey, setEditingTagKey] = useState<string | null>(null);
  const [editTagName, setEditTagName] = useState('');
  const [editingBalanceAccountId, setEditingBalanceAccountId] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<'categories' | 'accounts' | 'tags'>('categories');
  const [query, setQuery] = useState('');
  const categoryKindTabs = useRovingTabNavigation<'expense' | 'income'>({
    values: CATEGORY_KIND_TABS,
    activeValue: categoryKind,
    onSelect: (nextKind) => {
      setQuery('');
      setCategoryKind(nextKind);
      setEditingCategoryId(null);
    }
  });
  const [categoryLayout, setCategoryLayout] = useState<'grid' | 'list'>('grid');
  const [banks, setBanks] = useState(localBanks);
  const [manualType, setManualType] = useState(false);
  const keyword = query.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(keyword);
  const ACCOUNT_COLLAPSE_THRESHOLD = 8;

  useEffect(() => {
    if (!showAccountForm || banks !== localBanks) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    // Only download a static directory. Account names and balances stay local.
    fetch('https://cdn.jsdelivr.net/npm/@ionepub/node-bank@1.0.1/list.json', {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    })
      .then((response) => (response.ok ? response.json() : []))
      .then((rows: unknown) => {
        if (!Array.isArray(rows) || controller.signal.aborted) return;
        const names = rows.flatMap((row) =>
          typeof row === 'string' ? (row.match(/^[一-龥]{2,20}银行(?=\(|$)/)?.[0] ?? []) : []
        );
        if (names.length) setBanks([...new Set([...localBanks, ...names])]);
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [showAccountForm, banks]);

  function closeAccountForm() {
    setAccountName('');
    setAccountInitialBalance('');
    setAccountType('');
    setManualType(false);
    clearAccountError();
    setShowAccountForm(false);
  }
  const amountError = tf('categoriesAccounts.invalidAmount', '金额最多 12 位整数、2 位小数。');

  /**
   * 真正落地一条分类。一级分类表单与行内「加子分类」共用同一条路径,
   * 免得两处的校验/图标推断各写一份、久了就走形。
   * 返回创建结果,调用方据此决定清空输入还是提示原因。
   */
  function createCategory(rawName: string, parentId: string): CreateCategoryResult {
    const normalized = normalizeNameInput(rawName);
    if (!isValidName(normalized)) {
      return 'invalid';
    }
    // 同级重名时 store 会静默复用已有分类:表单照样清空,却什么都没创建。
    // 这里先判一次,好把「没有创建」这件事明确说给用户。
    if (findDuplicateCategory(categories, normalized, parentId || undefined)) {
      return 'duplicate';
    }
    const appearance = inferCategoryAppearance(normalized, categoryKind);
    addCategory(normalized, {
      kind: categoryKind,
      color: appearance.color,
      icon: appearance.icon,
      parentId: parentId || undefined
    });
    return 'created';
  }

  /** 把创建失败的原因翻成一句用户看得懂的话。 */
  function describeCreateFailure(result: CreateCategoryResult, rawName: string): string {
    if (result === 'duplicate') {
      return tf(
        'categoriesAccounts.error.categoryExists',
        '分类「{name}」已存在\uFF0C换个名字试试。'
      ).replace('{name}', normalizeNameInput(rawName));
    }
    return tf(
      'categoriesAccounts.error.categoryName',
      '分类名称需为 1-24 个字符\uFF0C且不能包含 < 或 >。'
    );
  }

  function submitCategory(e: FormEvent) {
    e.preventDefault();
    const result = createCategory(categoryName, '');
    if (result !== 'created') {
      setCategoryError(describeCreateFailure(result, categoryName));
      categoryNameInputRef.current?.focus();
      return;
    }
    const createdName = normalizeNameInput(categoryName);
    setQuery('');
    setCategoryName('');
    setCategoryError('');
    setShowRootCategoryForm(false);
    setActionToast({
      visible: true,
      message: tf('categoriesAccounts.createdCategoryToast', '已新增分类“{name}”。').replace(
        '{name}',
        createdName
      ),
      undo: null,
      focus: true
    });
  }

  /** 展开某个父级分类(把它从「已收起」里移除)。 */
  function expandCategory(id: string) {
    setCollapsedCategoryIds((prev) => prev.filter((value) => value !== id));
    // 空分类默认收起,这里要显式记为展开,否则点「+子分类」看不到输入框。
    setExpandedEmptyCategoryIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }

  function openInlineChildForm(parentId: string) {
    setInlineChildParentId(parentId);
    setInlineChildName('');
    setInlineChildError('');
    expandCategory(parentId);
  }

  function closeInlineChildForm() {
    setInlineChildParentId(null);
    setInlineChildName('');
    setInlineChildError('');
  }

  function submitInlineChild(e?: FormEvent) {
    e?.preventDefault();
    if (!inlineChildParentId) return;
    const result = createCategory(inlineChildName, inlineChildParentId);
    if (result !== 'created') {
      setInlineChildError(describeCreateFailure(result, inlineChildName));
      inlineChildInputRef.current?.focus();
      return;
    }
    // 连续加子分类是很自然的操作:保留父级与焦点,只清空输入。
    const createdName = normalizeNameInput(inlineChildName);
    setInlineChildName('');
    setInlineChildError('');
    setActionToast({
      visible: true,
      message: tf('categoriesAccounts.createdChildToast', '已新增子分类“{name}”。').replace(
        '{name}',
        createdName
      ),
      undo: null,
      focus: false
    });
  }

  function submitAccount(e: FormEvent) {
    e.preventDefault();
    const normalized = normalizeNameInput(accountName);
    if (!isValidName(normalized) || /[<>]/.test(accountName)) {
      setAccountErrorField('name');
      setAccountError(
        tf('categoriesAccounts.error.accountName', '账户名称需为 1-24 个字符，且不能包含 < 或 >。')
      );
      document.getElementById('ledger-name')?.focus();
      return;
    }
    if (/\d{12,}/.test(normalized.replace(/[ -]/g, ''))) {
      setAccountErrorField('name');
      setAccountError(
        tf('categoriesAccounts.cardPrivacy', '请使用账户别名或尾号，不要填写完整卡号。')
      );
      document.getElementById('ledger-name')?.focus();
      return;
    }
    if (
      accounts.some(
        (item) => normalizeNameInput(item.name).toLowerCase() === normalized.toLowerCase()
      )
    ) {
      setAccountErrorField('name');
      setAccountError(tf('categoriesAccounts.duplicate', '账户名称已存在，可添加用途或尾号区分。'));
      document.getElementById('ledger-name')?.focus();
      return;
    }
    if (!accountType) {
      setAccountErrorField('type');
      setAccountError(tf('categoriesAccounts.error.accountType', '请选择账户类型后再添加账户。'));
      document.getElementById('ledger-type')?.focus();
      return;
    }
    if (accountInitialBalance && !validAmount(accountInitialBalance)) {
      setAccountErrorField('balance');
      setAccountError(amountError);
      document.getElementById('ledger-opening')?.focus();
      return;
    }
    addAccount(normalized, accountType, Number(accountInitialBalance));
    setQuery('');
    setShowAllAccounts(true);
    closeAccountForm();
    setActionToast({
      visible: true,
      message: tf('categoriesAccounts.createdAccountToast', '已新增账户“{name}”。').replace(
        '{name}',
        normalized
      ),
      undo: null,
      focus: true
    });
  }

  const managedAccounts = useMemo(
    () =>
      accounts
        .filter((item) => !item.type || GENERAL_ACCOUNT_TYPES.includes(item.type))
        .sort(
          (a, b) =>
            Number(a.sortOrder ?? Number.MAX_SAFE_INTEGER) -
              Number(b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
            a.name.localeCompare(b.name, 'zh-CN')
        ),
    [accounts]
  );

  const pendingDeleteLinkedCount = pendingDeleteAccountId
    ? transactions.filter((item) => item.accountId === pendingDeleteAccountId).length
    : 0;

  const pendingDeleteCategoryUsageCount = pendingDeleteCategoryId
    ? transactions.filter((item) => item.categoryId === pendingDeleteCategoryId).length
    : 0;

  const pendingDeleteCategoryChildCount = pendingDeleteCategoryId
    ? categories.filter((item) => item.parentId === pendingDeleteCategoryId).length
    : 0;

  const pendingRemoveTagUsageCount = pendingRemoveTagLabel
    ? transactions.reduce((count, tx) => {
        const exists = tx.tags.some(
          (tag) => tag.trim().toLowerCase() === pendingRemoveTagLabel.trim().toLowerCase()
        );
        return exists ? count + 1 : count;
      }, 0)
    : 0;

  const orderedCategories = useMemo(() => {
    return [...categories].sort(
      (a, b) => (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER)
    );
  }, [categories]);

  const tagGroups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    transactions.forEach((tx) => {
      tx.tags.forEach((raw) => {
        const label = String(raw || '').trim();
        if (!label) {
          return;
        }
        const key = label.toLowerCase();
        const found = map.get(key);
        if (found) {
          found.count += 1;
          return;
        }
        map.set(key, { key, label, count: 1 });
      });
    });
    return Array.from(map.values()).sort((a, b) => {
      if (b.count !== a.count) {
        return b.count - a.count;
      }
      return a.label.localeCompare(b.label, 'zh-CN');
    });
  }, [transactions]);

  const categoryUsageMap = useMemo(() => {
    const map = new Map<string, number>();
    transactions.forEach((tx) => {
      const prev = map.get(tx.categoryId) || 0;
      map.set(tx.categoryId, prev + 1);
    });
    return map;
  }, [transactions]);

  /** 当前收支类型下参与展示的分类。 */
  const activeKindCategories = useMemo(
    () => orderedCategories.filter((item) => (item.kind || 'expense') === categoryKind),
    [orderedCategories, categoryKind]
  );

  /** 只允许挂在一级分类下,保证最多两级。 */
  const rootCategoryOptions = useMemo(
    () => activeKindCategories.filter((item) => !item.parentId),
    [activeKindCategories]
  );

  const categoryTree = useMemo(() => {
    const knownIds = new Set(activeKindCategories.map((item) => item.id));
    const childrenByParent = new Map<string, Category[]>();
    activeKindCategories.forEach((item) => {
      const parentId = item.parentId && knownIds.has(item.parentId) ? item.parentId : '';
      if (!parentId) return;
      const list = childrenByParent.get(parentId) || [];
      list.push(item);
      childrenByParent.set(parentId, list);
    });

    return activeKindCategories
      .filter((item) => !item.parentId || !knownIds.has(item.parentId))
      .map((root) => {
        const children = childrenByParent.get(root.id) || [];
        const totalCount =
          (categoryUsageMap.get(root.id) || 0) +
          children.reduce((sum, child) => sum + (categoryUsageMap.get(child.id) || 0), 0);
        return { root, children, totalCount };
      });
  }, [activeKindCategories, categoryUsageMap]);

  const rootIds = categoryTree.map(({ root }) => root.id);
  const visibleTree = categoryTree.filter(
    ({ root, children }) => matches(root.name) || children.some((child) => matches(child.name))
  );
  const visibleTags = tagGroups.filter((tag) => matches(tag.label));

  const accountBalanceMap = useMemo(() => {
    const map = new Map<string, number>();
    accounts.forEach((account) => {
      const balance = Number(account.balance ?? account.initialBalance ?? 0);
      map.set(account.id, Number.isFinite(balance) ? balance : 0);
    });
    return map;
  }, [accounts]);

  const applyAccountBalance = (accountId: string) => {
    const current = accounts.find((item) => item.id === accountId);
    if (!current) {
      return;
    }
    const raw =
      editingBalances[accountId] ??
      Number(
        accountBalanceMap.get(accountId) ?? current.balance ?? current.initialBalance ?? 0
      ).toFixed(2);
    if (!validAmount(raw)) return;
    const normalized = roundMoney(Number(raw));
    updateAccountBalance(accountId, normalized);
    setEditingBalances((prev) => ({ ...prev, [accountId]: normalized.toFixed(2) }));
    setEditingBalanceAccountId((prev) => (prev === accountId ? null : prev));
    setActionToast({
      visible: true,
      message: tf('categoriesAccounts.updatedBalanceToast', '已保存“{name}”的余额。').replace(
        '{name}',
        String(current.name)
      ),
      undo: null,
      focus: true
    });
  };

  const startEditBalance = (accountId: string, computedBalance: number) => {
    setEditingBalanceAccountId(accountId);
    setEditingBalances((prev) => ({
      ...prev,
      [accountId]: Number.isFinite(computedBalance) ? computedBalance.toFixed(2) : '0.00'
    }));
  };

  const cancelEditBalance = (accountId: string, computedBalance: number) => {
    setEditingBalances((prev) => ({
      ...prev,
      [accountId]: Number.isFinite(computedBalance) ? computedBalance.toFixed(2) : '0.00'
    }));
    setEditingBalanceAccountId((prev) => (prev === accountId ? null : prev));
  };

  const handleBalanceInputKeyDown = (
    event: ReactKeyboardEvent<HTMLInputElement>,
    accountId: string,
    computedBalance: number
  ) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applyAccountBalance(accountId);
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      cancelEditBalance(accountId, computedBalance);
    }
  };

  const applySingleAdjustment = (accountId: string) => {
    const raw = adjustAmounts[accountId] || '';
    const value = Number(raw);
    if (!validAmount(raw) || value === 0) {
      return;
    }
    const category = categories.find((item) => item.kind === (value > 0 ? 'income' : 'expense'));
    if (!category) {
      setActionToast({
        visible: true,
        message: tf(
          'categoriesAccounts.singleAdjustmentNoCategory',
          '还没有可用的收入或支出分类，请先创建分类。'
        ),
        undo: null,
        focus: false
      });
      return;
    }
    const targetAccount = accounts.find((item) => item.id === accountId);
    addTransaction({
      type: value > 0 ? 'income' : 'expense',
      categoryId: category.id,
      accountId,
      amount: Math.abs(value),
      date: new Date().toISOString(),
      note: tf('categoriesAccounts.adjustmentNote', '账户单笔调整'),
      tags: [tf('categoriesAccounts.adjustmentTag', '账户校准')],
      source: 'manual',
      status: 'completed'
    });
    setAdjustAmounts((prev) => ({ ...prev, [accountId]: '' }));
    setActionToast({
      visible: true,
      message: tf(
        'categoriesAccounts.singleAdjustmentRecordedToast',
        '已为“{name}”记录单笔调整 {amount}。'
      )
        .replace('{name}', String(targetAccount?.name || ''))
        .replace('{amount}', `${value > 0 ? '+' : '-'}${formatCurrencyFixed2(Math.abs(value))}`),
      undo: null,
      focus: false
    });
  };

  /** 同一层级内上下移动:只和相邻的同级分类交换顺序,不会跨父级乱跳。 */
  const moveCategoryWithinSiblings = (
    categoryId: string,
    direction: -1 | 1,
    siblingIds: string[]
  ) => {
    const siblingIndex = siblingIds.indexOf(categoryId);
    const swapWithId = siblingIds[siblingIndex + direction];
    if (siblingIndex < 0 || !swapWithId) return;

    const orderedIds = [...categories]
      .sort(
        (a, b) =>
          (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER)
      )
      .map((item) => item.id);
    const currentIndex = orderedIds.indexOf(categoryId);
    const targetIndex = orderedIds.indexOf(swapWithId);
    if (currentIndex < 0 || targetIndex < 0) return;

    const next = [...orderedIds];
    [next[currentIndex], next[targetIndex]] = [next[targetIndex], next[currentIndex]];
    reorderCategories(next);
  };

  const startEditCategory = (item: Category) => {
    setEditingCategoryId(item.id);
    setEditCategoryName(item.name);
    setEditCategoryParentId(item.parentId || '');
    setCategoryActionError('');
  };

  const cancelEditCategory = () => {
    setEditingCategoryId(null);
    setEditCategoryName('');
    setEditCategoryParentId('');
    setCategoryActionError('');
  };

  const saveEditCategory = () => {
    if (!editingCategoryId) return;
    const normalized = normalizeNameInput(editCategoryName);
    if (!isValidName(normalized)) {
      setCategoryActionError(
        tf(
          'categoriesAccounts.error.categoryName',
          '分类名称需为 1-24 个字符\uFF0C且不能包含 < 或 >。'
        )
      );
      editCategoryNameInputRef.current?.focus();
      return;
    }
    // 父级留空表示提升为一级分类;禁止把自己设成自己的父级。
    const nextParentId =
      editCategoryParentId && editCategoryParentId !== editingCategoryId
        ? editCategoryParentId
        : undefined;
    /*
     * 改名或换上级都可能撞上已有的同级同名分类。
     * 过去这里直接写库:界面上先出现两个同名分类,下次载入时
     * sanitizeCategoriesAndTransactions 再把它俩静默合并 ——
     * 被合并那个分类下的交易也跟着换了归属,用户完全不知情。
     */
    if (findDuplicateCategory(categories, normalized, nextParentId, editingCategoryId)) {
      setCategoryActionError(
        tf(
          'categoriesAccounts.error.categoryExists',
          '分类「{name}」已存在\uFF0C换个名字试试。'
        ).replace('{name}', normalized)
      );
      editCategoryNameInputRef.current?.focus();
      return;
    }
    updateCategory(editingCategoryId, {
      name: normalized,
      parentId: nextParentId
    });
    cancelEditCategory();
    setActionToast({
      visible: true,
      message: tf('categoriesAccounts.updatedCategoryToast', '已保存分类“{name}”。').replace(
        '{name}',
        normalized
      ),
      undo: null,
      focus: true
    });
  };

  const moveAccount = (accountId: string, direction: -1 | 1) => {
    const orderedIds = managedAccounts.map((item) => item.id);
    const currentIndex = orderedIds.indexOf(accountId);
    const targetIndex = currentIndex + direction;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= orderedIds.length) {
      return;
    }
    const next = [...orderedIds];
    [next[currentIndex], next[targetIndex]] = [next[targetIndex], next[currentIndex]];
    reorderAccounts(next);
  };

  const accountCards = useMemo(
    () =>
      managedAccounts.map((item) => {
        const computedBalance =
          accountBalanceMap.get(item.id) ?? Number(item.balance ?? item.initialBalance ?? 0);
        return {
          ...item,
          computedBalance
        };
      }),
    [managedAccounts, accountBalanceMap]
  );
  const filteredAccounts = accountCards.filter(
    (item) => matches(item.name) || matches(getAccountTypeLabel(item.type))
  );
  const displayAccounts = showAllAccounts
    ? filteredAccounts
    : filteredAccounts.slice(0, ACCOUNT_COLLAPSE_THRESHOLD);
  const hiddenAccountCount = filteredAccounts.length - displayAccounts.length;
  const searchResultCount =
    workspace === 'categories'
      ? visibleTree.reduce(
          (sum, { root, children }) =>
            sum +
            (matches(root.name) ? 1 : 0) +
            children.filter((child) => matches(child.name)).length,
          0
        )
      : workspace === 'accounts'
        ? filteredAccounts.length
        : visibleTags.length;

  const removeTagFromAllTransactions = (tagLabel: string) => {
    const normalized = tagLabel.trim().toLowerCase();
    if (!normalized) {
      return;
    }
    transactions.forEach((tx) => {
      const nextTags = tx.tags.filter((t) => t.trim().toLowerCase() !== normalized);
      if (nextTags.length !== tx.tags.length) {
        updateTransaction(tx.id, { ...tx, tags: nextTags });
      }
    });
  };

  const startEditTag = (tag: { key: string; label: string }) => {
    setEditingTagKey(tag.key);
    setEditTagName(tag.label);
  };

  /** 把一个标签改名到新名字,同名标签自动去重。 */
  const renameTag = (fromLabel: string, toLabelRaw: string) => {
    const target = normalizeNameInput(toLabelRaw);
    const from = fromLabel.trim().toLowerCase();
    if (!target || !from) return;
    if (target.toLowerCase() === from) {
      setEditingTagKey(null);
      setEditTagName('');
      return;
    }
    transactions.forEach((tx) => {
      const hasTag = tx.tags.some((tag) => tag.trim().toLowerCase() === from);
      if (!hasTag) return;
      const seen = new Set<string>();
      const nextTags: string[] = [];
      tx.tags.forEach((tag) => {
        const value = tag.trim();
        if (!value) return;
        const next = value.toLowerCase() === from ? target : value;
        const key = next.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        nextTags.push(next);
      });
      updateTransaction(tx.id, { ...tx, tags: nextTags });
    });
    setEditingTagKey(null);
    setEditTagName('');
    setActionToast({
      visible: true,
      message: tf('categoriesAccounts.tagRenamedToast', '已将标签“{from}”重命名为“{to}”。')
        .replace('{from}', fromLabel.trim())
        .replace('{to}', target),
      undo: null,
      focus: true
    });
  };

  const mergeTagIntoAnother = (fromLabel: string, toLabel: string) => {
    const from = fromLabel.trim().toLowerCase();
    const to = toLabel.trim();
    if (!from) {
      return;
    }
    if (!to) {
      setActionToast({
        visible: true,
        message: tf('categoriesAccounts.mergeTargetRequired', '请先选择要合并到的标签。'),
        undo: null,
        focus: false
      });
      return;
    }
    if (from === to.toLowerCase()) {
      return;
    }
    let affectedCount = 0;
    transactions.forEach((tx) => {
      let touched = false;
      const normalizedSet = new Set<string>();
      const nextTags = tx.tags
        .map((tag) => {
          const key = tag.trim().toLowerCase();
          if (!key) {
            return '';
          }
          if (key === from) {
            touched = true;
            return to;
          }
          return tag.trim();
        })
        .filter((item) => {
          if (!item) return false;
          const key = item.toLowerCase();
          if (normalizedSet.has(key)) {
            return false;
          }
          normalizedSet.add(key);
          return true;
        });
      if (touched) {
        affectedCount += 1;
        updateTransaction(tx.id, { ...tx, tags: nextTags });
      }
    });
    setMergeTargetByTag((prev) => ({ ...prev, [from]: '' }));
    if (affectedCount > 0) {
      setActionToast({
        visible: true,
        message: tf(
          'categoriesAccounts.tagMergedToast',
          '已将标签“{from}”合并到“{to}”，影响 {count} 条交易。'
        )
          .replace('{from}', fromLabel.trim())
          .replace('{to}', to)
          .replace('{count}', String(affectedCount)),
        undo: null,
        focus: true
      });
    }
  };

  const totalBalance = useMemo(
    () => accountCards.reduce((sum, item) => sum + item.computedBalance, 0),
    [accountCards]
  );

  const negativeAccounts = useMemo(
    () => accountCards.filter((item) => item.computedBalance < 0).length,
    [accountCards]
  );

  const toggleCategoryCollapsed = (categoryId: string, hasChildren: boolean) => {
    if (!hasChildren) {
      // 空分类:切换的是「显式展开」集合,默认(不在集合里)即收起。
      setExpandedEmptyCategoryIds((prev) =>
        prev.includes(categoryId)
          ? prev.filter((idValue) => idValue !== categoryId)
          : [...prev, categoryId]
      );
      return;
    }
    setCollapsedCategoryIds((prev) =>
      prev.includes(categoryId)
        ? prev.filter((idValue) => idValue !== categoryId)
        : [...prev, categoryId]
    );
  };
  const renderCategoryNode = (
    item: Category,
    options: {
      isChild: boolean;
      siblingIds: string[];
      usage?: number;
      /** 一级分类下的子分类数量;大于 0 时显示折叠箭头与「N 个子分类」。 */
      childCount?: number;
      /** 该父级当前是否收起。 */
      collapsed?: boolean;
    }
  ) => {
    // 一级分类显示「自己 + 子分类」的合计,和点击后的筛选结果保持一致。
    const usage = options.usage ?? categoryUsageMap.get(item.id) ?? 0;

    if (editingCategoryId === item.id) {
      return (
        <li key={item.id} className="category-node is-editing">
          <form
            className="category-edit-form"
            onSubmit={(event) => {
              event.preventDefault();
              saveEditCategory();
            }}
          >
            <span className="category-node-icon" aria-hidden="true">
              {item.icon || '📁'}
            </span>
            <input
              ref={editCategoryNameInputRef}
              value={editCategoryName}
              onChange={(event) => setEditCategoryName(event.target.value)}
              maxLength={24}
              aria-invalid={Boolean(categoryActionError) || undefined}
              aria-describedby={categoryActionError ? 'category-edit-error' : undefined}
              aria-label={tf('categoriesAccounts.renameCategoryAria', '重命名分类 {name}').replace(
                '{name}',
                String(item.name)
              )}
              autoFocus
            />
            <select
              aria-label={tf('categoriesAccounts.setParentAria', '设置分类 {name} 的上级').replace(
                '{name}',
                String(item.name)
              )}
              value={editCategoryParentId}
              onChange={(event) => setEditCategoryParentId(event.target.value)}
            >
              <option value="">{tf('categoriesAccounts.parentNone', '作为一级分类')}</option>
              {rootCategoryOptions
                .filter((root) => root.id !== item.id)
                .map((root) => (
                  <option key={root.id} value={root.id}>
                    {tf('categoriesAccounts.parentIntoPrefix', '归入')} {root.name}
                  </option>
                ))}
            </select>
            <button className="primary" type="submit">
              {tf('common.save', '保存')}
            </button>
            <button type="button" onClick={cancelEditCategory}>
              {tf('confirmDialog.cancel', '取消')}
            </button>
          </form>
          {categoryActionError ? (
            <p id="category-edit-error" role="alert" className="category-action-error">
              {categoryActionError}
            </p>
          ) : null}
        </li>
      );
    }

    const childCount = options.childCount ?? 0;
    /*
     * 一级分类**总是**可点开 —— 即使现在还没有子分类。
     * 原来只有 childCount > 0 时才是按钮,于是「想给餐饮加子分类」只能跑回顶部表单,
     * 而这一行本身不可点、也看不出能往下挂东西。
     */
    const canExpand = !options.isChild;
    const isCollapsed = options.collapsed === true;
    const isActionOpen = openCategoryActionId === item.id;

    return (
      <li
        key={item.id}
        className={`category-node ${options.isChild ? 'is-child' : 'is-root'}${
          canExpand ? ' has-children' : ''
        }${isCollapsed ? ' is-collapsed' : ''}`}
      >
        {canExpand ? (
          <button
            type="button"
            className="category-node-main is-toggle"
            aria-expanded={!isCollapsed}
            aria-controls={`category-children-${item.id}`}
            aria-label={(isCollapsed
              ? tf('categoriesAccounts.expandCategoryAria', '展开 {name} 的子分类')
              : tf('categoriesAccounts.collapseCategoryAria', '收起 {name} 的子分类')
            ).replace('{name}', String(item.name))}
            onClick={() => toggleCategoryCollapsed(item.id, childCount > 0)}
          >
            <span className="category-node-caret" aria-hidden="true" />
            <span className="category-node-icon" aria-hidden="true">
              {item.icon || '📁'}
            </span>
            <span className="category-node-title" aria-hidden="true">
              <strong title={item.name}>{item.name}</strong>
              {/* 没有子分类时不显示「0 个子分类」这种噪音,靠箭头表达可展开。 */}
              {childCount > 0 ? (
                <small>
                  {tf('categoriesAccounts.childCountLabel', '{count} 个子分类').replace(
                    '{count}',
                    String(childCount)
                  )}
                </small>
              ) : null}
            </span>
          </button>
        ) : (
          <span className="category-node-main">
            <span className="category-node-caret-spacer" aria-hidden="true" />
            <span className="category-node-icon" aria-hidden="true">
              {item.icon || '📁'}
            </span>
            <span className="category-node-title">
              <strong title={item.name}>{item.name}</strong>
              {options.isChild ? (
                <small>{tf('categoriesAccounts.childBadge', '子分类')}</small>
              ) : null}
            </span>
          </span>
        )}
        <span className="category-node-actions">
          <button
            type="button"
            className="category-count-chip"
            onClick={() => navigate(`/transactions?categoryId=${encodeURIComponent(item.id)}`)}
            aria-label={tf(
              'categoriesAccounts.viewCategoryTxAria',
              '查看分类 {name} 的 {count} 条交易'
            )
              .replace('{name}', String(item.name))
              .replace('{count}', String(usage))}
          >
            {usage} {tf('categoriesAccounts.countItems', '条')}
          </button>
          {!options.isChild ? (
            <button
              type="button"
              className="category-action category-add-child-action"
              aria-label={tf('categoriesAccounts.addChildAria', '新建子分类')}
              title={tf('categoriesAccounts.addChildAria', '新建子分类')}
              onClick={() => openInlineChildForm(item.id)}
            >
              <Plus size={16} aria-hidden />
            </button>
          ) : null}
          <button
            type="button"
            className="category-action"
            title={tf('categoriesAccounts.edit', '编辑')}
            aria-label={tf('categoriesAccounts.edit', '编辑')}
            onClick={() => startEditCategory(item)}
          >
            <Pencil size={15} aria-hidden />
          </button>
          {/*
            排序与删除收进「更多操作」:原来每一行都平铺 +子分类 / 编辑 / ↑ / ↓ / 删除
            五个按钮,16 行就是 96 个按钮,整页 136 个 —— 这正是「凌乱」的来源。
            主操作(编辑、加子分类)保持常显,低频操作点一下再出现。
          */}
          <button
            type="button"
            className={`category-icon-action category-more-toggle${isActionOpen ? ' is-open' : ''}`}
            aria-expanded={isActionOpen}
            aria-controls={isActionOpen ? `category-secondary-actions-${item.id}` : undefined}
            title={tf('categoriesAccounts.moreActionsAria', '{name} 的更多操作').replace(
              '{name}',
              item.name
            )}
            aria-label={tf('categoriesAccounts.moreActionsAria', '{name} 的更多操作').replace(
              '{name}',
              String(item.name)
            )}
            onClick={() => setOpenCategoryActionId(isActionOpen ? null : item.id)}
          >
            <Ellipsis size={16} aria-hidden />
          </button>
        </span>
        {isActionOpen ? (
          <div id={`category-secondary-actions-${item.id}`} className="category-secondary-actions">
            <button
              type="button"
              className="category-action"
              onClick={() => {
                moveCategoryWithinSiblings(item.id, -1, options.siblingIds);
                setOpenCategoryActionId(null);
              }}
            >
              {tf('categoriesAccounts.moveUp', '↑ 上移')}
            </button>
            <button
              type="button"
              className="category-action"
              onClick={() => {
                moveCategoryWithinSiblings(item.id, 1, options.siblingIds);
                setOpenCategoryActionId(null);
              }}
            >
              {tf('categoriesAccounts.moveDown', '↓ 下移')}
            </button>
            <button
              type="button"
              className="category-action is-danger"
              onClick={() => {
                setPendingDeleteCategoryId(item.id);
                setOpenCategoryActionId(null);
              }}
            >
              {tf('categoriesAccounts.delete', '删除')}
            </button>
          </div>
        ) : null}
      </li>
    );
  };
  const searchLabel =
    workspace === 'categories'
      ? tf('categoriesAccounts.searchCategory', '搜索分类或子分类')
      : workspace === 'accounts'
        ? tf('categoriesAccounts.searchAccount', '搜索账户或类型')
        : tf('categoriesAccounts.searchTag', '搜索标签');
  function switchView(next: typeof workspace) {
    setWorkspace(next);
    setQuery('');
  }
  const noResults = (
    /* 零结果的播报交给搜索框旁的常驻状态区,这里不再作为 live region 重复播报。 */
    <div className="ledger-empty">
      {tf('categoriesAccounts.noMatch', '没有匹配结果')}{' '}
      <button type="button" onClick={() => setQuery('')}>
        {tf('categoriesAccounts.clear', '清除搜索')}
      </button>
    </div>
  );
  return (
    <div className="categories-accounts-page vi-page ledger-settings">
      <div className="ledger-nav">
        <nav
          className="categories-console-tabs"
          aria-label={tf('categoriesAccounts.tabsAria', '账户与分类工作区')}
        >
          <button
            type="button"
            className={workspace === 'categories' ? 'is-active' : undefined}
            aria-current={workspace === 'categories' ? 'page' : undefined}
            onClick={() => switchView('categories')}
          >
            <Layers size={17} />
            {tf('categoriesAccounts.categoryTab', '收支分类')} <span>{categories.length}</span>
          </button>
          <button
            type="button"
            className={workspace === 'tags' ? 'is-active' : undefined}
            aria-current={workspace === 'tags' ? 'page' : undefined}
            onClick={() => switchView('tags')}
          >
            <Tags size={17} />
            {tf('categoriesAccounts.tagLibraryTitle', '标签库')} <span>{tagGroups.length}</span>
          </button>
          <button
            type="button"
            className={workspace === 'accounts' ? 'is-active' : undefined}
            aria-current={workspace === 'accounts' ? 'page' : undefined}
            onClick={() => switchView('accounts')}
          >
            <Wallet size={17} />
            {tf('categoriesAccounts.tabAccounts', '资金账户')} <span>{managedAccounts.length}</span>
          </button>
        </nav>
        <label className="ledger-search">
          <Search size={16} />
          <input
            type="search"
            value={query}
            aria-label={searchLabel}
            placeholder={searchLabel}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {keyword ? (
          <span className="ledger-search-status" role="status" aria-live="polite">
            {(searchResultCount === 1
              ? tf('categoriesAccounts.searchResultCountOne', '找到 {count} 个匹配结果')
              : tf('categoriesAccounts.searchResultCount', '找到 {count} 个匹配结果')
            ).replace('{count}', String(searchResultCount))}
          </span>
        ) : null}
      </div>
      {workspace === 'categories' ? (
        <section className="categories-console-workspace">
          <h2 className="ledger-sr">
            {tf('categoriesAccounts.categoriesTitle', '分类与标签管理')}
          </h2>
          <div className="ledger-bar">
            <div
              className="category-kind-switch"
              role="tablist"
              aria-label={tf('categoriesAccounts.kindTabsAria', '分类收支类型')}
            >
              <button
                type="button"
                role="tab"
                aria-selected={categoryKind === 'expense'}
                tabIndex={categoryKindTabs.tabIndexFor('expense')}
                className={categoryKind === 'expense' ? 'is-active' : undefined}
                onKeyDown={(event) => categoryKindTabs.onTabKeyDown(event, 'expense')}
                onClick={() => {
                  setQuery('');
                  setCategoryKind('expense');
                  setEditingCategoryId(null);
                }}
              >
                {tf('categoriesAccounts.kindExpense', '支出分类')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={categoryKind === 'income'}
                tabIndex={categoryKindTabs.tabIndexFor('income')}
                className={categoryKind === 'income' ? 'is-active' : undefined}
                onKeyDown={(event) => categoryKindTabs.onTabKeyDown(event, 'income')}
                onClick={() => {
                  setQuery('');
                  setCategoryKind('income');
                  setEditingCategoryId(null);
                }}
              >
                {tf('categoriesAccounts.kindIncome', '收入分类')}
              </button>
            </div>

            <div className="category-root-create-tools">
              <button
                type="button"
                className="primary ledger-create"
                aria-expanded={showRootCategoryForm}
                aria-controls={showRootCategoryForm ? 'category-root-create-form' : undefined}
                onClick={() => setShowRootCategoryForm((value) => !value)}
              >
                <Plus size={16} aria-hidden />
                {tf('categoriesAccounts.addRoot', '一级分类')}
              </button>
            </div>
          </div>
          {showRootCategoryForm ? (
            <form
              id="category-root-create-form"
              onSubmit={submitCategory}
              className="category-root-create-form"
            >
              <input
                ref={categoryNameInputRef}
                placeholder={
                  categoryKind === 'expense'
                    ? tf('categoriesAccounts.newExpensePlaceholder', '新增支出分类')
                    : tf('categoriesAccounts.newIncomePlaceholder', '新增收入分类')
                }
                value={categoryName}
                onChange={(event) => {
                  setCategoryName(event.target.value);
                  if (categoryError) setCategoryError('');
                }}
                maxLength={24}
                aria-invalid={Boolean(categoryError) || undefined}
                aria-describedby={categoryError ? 'category-create-error' : undefined}
                aria-label={tf('categoriesAccounts.newCategoryNameAria', '新增分类名称')}
              />
              <button className="primary" type="submit">
                {tf('categoriesAccounts.add', '添加')}
              </button>
              <button type="button" onClick={() => setShowRootCategoryForm(false)}>
                {tf('confirmDialog.cancel', '取消')}
              </button>
              {categoryError ? (
                <small id="category-create-error" className="error" role="alert">
                  {categoryError}
                </small>
              ) : null}
            </form>
          ) : null}
          {keyword && !visibleTree.length ? (
            noResults
          ) : categoryTree.length === 0 ? (
            <EmptyState
              title={tf('categoriesAccounts.emptyCategoriesTitle', '暂无分类')}
              description={tf(
                'categoriesAccounts.emptyCategoriesDescription',
                '先添加一个一级分类\uFF0C再往下挂子分类。'
              )}
              icon="🧩"
            />
          ) : (
            <section className="categories-fold-block">
              <div className="ledger-caption">
                <strong>
                  {tf('categoriesAccounts.metricRoot', '一级分类')} {visibleTree.length} ·{' '}
                  {tf('categoriesAccounts.metricChild', '子分类')}{' '}
                  {visibleTree.reduce((sum, group) => sum + group.children.length, 0)}
                </strong>
                <div
                  className="category-layout-switch"
                  role="group"
                  aria-label={tf('categoriesAccounts.structureTitle', '分类结构')}
                >
                  <button
                    type="button"
                    aria-pressed={categoryLayout === 'grid'}
                    title={tf('categoriesAccounts.gridView', '分栏视图')}
                    aria-label={tf('categoriesAccounts.gridView', '分栏视图')}
                    onClick={() => setCategoryLayout('grid')}
                  >
                    <LayoutGrid size={16} aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-pressed={categoryLayout === 'list'}
                    title={tf('categoriesAccounts.listView', '列表视图')}
                    aria-label={tf('categoriesAccounts.listView', '列表视图')}
                    onClick={() => setCategoryLayout('list')}
                  >
                    <List size={17} aria-hidden />
                  </button>
                </div>
              </div>
              <ul className={`category-tree is-${categoryLayout}`}>
                {visibleTree.map(({ root, children, totalCount }) => {
                  const childIds = children.map((item) => item.id);
                  /*
                   * 有子分类:按「被收起的 id」判定(默认展开,保持原行为)。
                   * 没有子分类:默认收起,只有用户点开过才展开 —— 否则十几个空分类
                   * 同时显示「还没有子分类」,全是噪音。
                   */
                  const isCollapsed =
                    keyword && children.some((child) => matches(child.name))
                      ? false
                      : children.length > 0
                        ? collapsedCategoryIds.includes(root.id)
                        : !expandedEmptyCategoryIds.includes(root.id);
                  return (
                    <li key={root.id} className="category-group">
                      <ul className="category-group-list" id={`category-children-${root.id}`}>
                        {renderCategoryNode(root, {
                          isChild: false,
                          siblingIds: rootIds,
                          usage: totalCount,
                          childCount: children.length,
                          collapsed: isCollapsed
                        })}
                        {isCollapsed
                          ? null
                          : children.map((child) =>
                              renderCategoryNode(child, {
                                isChild: true,
                                siblingIds: childIds
                              })
                            )}
                        {/* 展开后原地新增子分类:不用再滚回页面顶部的表单。 */}
                        {isCollapsed || inlineChildParentId !== root.id ? null : (
                          <li className="category-node is-inline-add">
                            <form className="category-inline-add-form" onSubmit={submitInlineChild}>
                              <span className="category-node-caret-spacer" aria-hidden="true" />
                              <input
                                ref={inlineChildInputRef}
                                value={inlineChildName}
                                onChange={(event) => {
                                  setInlineChildName(event.target.value);
                                  if (inlineChildError) setInlineChildError('');
                                }}
                                onKeyDown={(event) => {
                                  if (event.nativeEvent.isComposing) return;
                                  if (event.key === 'Escape') closeInlineChildForm();
                                }}
                                maxLength={24}
                                aria-invalid={Boolean(inlineChildError) || undefined}
                                aria-describedby={
                                  inlineChildError ? 'inline-child-error' : undefined
                                }
                                placeholder={tf(
                                  'categoriesAccounts.inlineChildPlaceholder',
                                  '子分类名称,回车即添加'
                                )}
                                aria-label={tf(
                                  'categoriesAccounts.inlineChildAria',
                                  '在 {name} 下新增子分类'
                                ).replace('{name}', String(root.name))}
                              />
                              {/*
                                与页面顶部表单的「添加」同名会让读屏用户无法区分,
                                这里给一个明确的名称。
                              */}
                              <button
                                className="primary"
                                type="submit"
                                aria-label={tf(
                                  'categoriesAccounts.inlineChildSubmit',
                                  '确认添加子分类'
                                )}
                              >
                                {tf('categoriesAccounts.add', '添加')}
                              </button>
                              <button type="button" onClick={closeInlineChildForm}>
                                {tf('confirmDialog.cancel', '取消')}
                              </button>
                            </form>
                            {inlineChildError ? (
                              <small id="inline-child-error" className="error" role="alert">
                                {inlineChildError}
                              </small>
                            ) : null}
                          </li>
                        )}
                        {/* 展开后确实没有子分类时给个明确交代,否则「展开了却什么都没有」很像坏了。 */}
                        {isCollapsed ||
                        children.length > 0 ||
                        inlineChildParentId === root.id ? null : (
                          <li className="category-node is-child category-empty-children">
                            <span className="category-node-main">
                              <span className="category-node-caret-spacer" aria-hidden="true" />
                              <small>
                                {tf('categoriesAccounts.emptyChildrenHint', '暂无子分类')}
                              </small>
                            </span>
                          </li>
                        )}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </section>
      ) : workspace === 'tags' ? (
        <section className="categories-fold-block categories-fold-block-tags">
          <div className="category-block-head">
            <strong>{tf('categoriesAccounts.tagLibraryTitle', '标签库')}</strong>
          </div>
          {keyword && !visibleTags.length ? (
            noResults
          ) : tagGroups.length === 0 ? (
            <EmptyState
              title={tf('categoriesAccounts.emptyTagsTitle', '暂无标签')}
              description={tf(
                'categoriesAccounts.emptyTagsDescription',
                '在交易里加标签后会自动汇总到这里。'
              )}
              icon="🏷️"
            />
          ) : (
            <ul className="tag-manage-list">
              {visibleTags.map((tag) => (
                <li key={tag.key} className="tag-manage-item">
                  {editingTagKey === tag.key ? (
                    <form
                      className="tag-rename-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        renameTag(tag.label, editTagName);
                      }}
                    >
                      <input
                        value={editTagName}
                        onChange={(event) => setEditTagName(event.target.value)}
                        maxLength={24}
                        aria-label={tf(
                          'categoriesAccounts.renameTagAria',
                          '重命名标签 {name}'
                        ).replace('{name}', String(tag.label))}
                        autoFocus
                      />
                      <button className="primary" type="submit">
                        {tf('common.save', '保存')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTagKey(null);
                          setEditTagName('');
                        }}
                      >
                        {tf('confirmDialog.cancel', '取消')}
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className="tag-manage-name">#{tag.label}</span>
                      <button
                        type="button"
                        className="category-count-chip"
                        onClick={() =>
                          navigate(`/transactions?keyword=${encodeURIComponent(tag.label)}`)
                        }
                      >
                        {tag.count} {tf('categoriesAccounts.countItems', '条')}
                      </button>
                      <span className="tag-manage-actions">
                        <button
                          type="button"
                          className="category-action"
                          onClick={() => startEditTag(tag)}
                        >
                          {tf('categoriesAccounts.rename', '重命名')}
                        </button>
                        <select
                          aria-label={tf(
                            'categoriesAccounts.mergeTargetAria',
                            '选择 {name} 的合并目标'
                          ).replace('{name}', String(tag.label))}
                          value={mergeTargetByTag[tag.key] || ''}
                          onChange={(event) =>
                            setMergeTargetByTag((prev) => ({
                              ...prev,
                              [tag.key]: event.target.value
                            }))
                          }
                        >
                          <option value="">
                            {tf('categoriesAccounts.mergeIntoPlaceholder', '合并到…')}
                          </option>
                          {tagGroups
                            .filter((item) => item.key !== tag.key)
                            .map((item) => (
                              <option key={item.key} value={item.label}>
                                {item.label}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          className="category-action"
                          onClick={() =>
                            mergeTagIntoAnother(tag.label, mergeTargetByTag[tag.key] || '')
                          }
                        >
                          {tf('categoriesAccounts.merge', '合并')}
                        </button>
                        <button
                          type="button"
                          className="category-icon-action is-danger"
                          aria-label={tf(
                            'categoriesAccounts.deleteTagAria',
                            '删除标签 {name}'
                          ).replace('{name}', String(tag.label))}
                          onClick={() => setPendingRemoveTagLabel(tag.label)}
                        >
                          {tf('categoriesAccounts.delete', '删除')}
                        </button>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="accounts-console-workspace">
          <h2 className="ledger-sr">{tf('categoriesAccounts.accountsTitle', '账户管理')}</h2>
          <div className="ledger-bar">
            <dl className="ledger-totals">
              <div>
                <dt>{tf('categoriesAccounts.totalBalance', '当前总余额')}</dt>
                <dd>{formatCurrencyFixed2(totalBalance)}</dd>
              </div>
              <div>
                <dt>{tf('categoriesAccounts.negativeBalance', '负余额')}</dt>
                <dd>{negativeAccounts}</dd>
              </div>
            </dl>
            {!showAccountForm && (
              <button
                className="primary ledger-create"
                type="button"
                onClick={() => setShowAccountForm(true)}
              >
                <Plus size={16} aria-hidden />
                {tf('categoriesAccounts.newAccount', '新增账户')}
              </button>
            )}
          </div>

          {showAccountForm ? (
            <form onSubmit={submitAccount} className="account-create-form">
              <strong>{tf('categoriesAccounts.quickFill', '常用账户')}</strong>
              <AccountPresetPicker
                presets={presets}
                onSelect={(preset) => {
                  setAccountName(preset.name);
                  setAccountType(preset.type);
                  setManualType(false);
                  clearAccountError();
                }}
              />
              <div className="account-create-grid">
                <div className="field">
                  <label htmlFor="ledger-name">
                    {tf('categoriesAccounts.accountName', '账户名称')}
                  </label>
                  <input
                    autoFocus
                    id="ledger-name"
                    autoComplete="off"
                    aria-invalid={accountErrorField === 'name' || undefined}
                    aria-describedby={
                      accountErrorField === 'name' ? 'account-create-error' : undefined
                    }
                    placeholder={tf('categoriesAccounts.alias', '如：工资卡、招商银行 1234')}
                    value={accountName}
                    onChange={(e) => {
                      const name = e.target.value;
                      setAccountName(name);
                      if (!manualType)
                        setAccountType(
                          presets.find((p) => name.startsWith(p.name))?.type ??
                            (name.includes('银行') ? 'debit' : '')
                        );
                      if (accountError) clearAccountError();
                    }}
                    maxLength={24}
                  />
                  {accountName.trim() && !banks.includes(accountName.trim()) && (
                    <div className="ledger-bank-options">
                      {banks
                        .filter(
                          (bank) =>
                            bank.includes(accountName.trim()) ||
                            bankAliases[accountName.trim()] === bank
                        )
                        .sort(
                          (a, b) =>
                            Number(b === bankAliases[accountName.trim()]) -
                              Number(a === bankAliases[accountName.trim()]) || a.length - b.length
                        )
                        .slice(0, 5)
                        .map((bank) => (
                          <button
                            type="button"
                            key={bank}
                            onClick={() => {
                              setAccountName(bank);
                              if (!manualType) setAccountType('debit');
                              clearAccountError();
                            }}
                          >
                            <Landmark size={14} />
                            {bank}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
                <div className="field">
                  <label htmlFor="ledger-type">
                    {tf('categoriesAccounts.accountTypeLabel', '账户类型')}
                  </label>
                  <select
                    id="ledger-type"
                    aria-label={tf('categoriesAccounts.accountTypeLabel', '账户类型')}
                    aria-invalid={accountErrorField === 'type' || undefined}
                    aria-describedby={
                      accountErrorField === 'type' ? 'account-create-error' : undefined
                    }
                    value={accountType}
                    onChange={(e) => {
                      setManualType(Boolean(e.target.value));
                      setAccountType(e.target.value as AccountType | '');
                      clearAccountError();
                    }}
                  >
                    <option value="">
                      {tf('categoriesAccounts.accountTypePlaceholder', '请选择类型')}
                    </option>
                    {GENERAL_ACCOUNT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {tf(
                          `categoriesAccounts.accountTypeOption.${type}`,
                          getAccountTypeLabel(type)
                        )}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ledger-opening">
                    {tf('categoriesAccounts.initialBalance', '初始余额')}
                  </label>
                  <input
                    id="ledger-opening"
                    inputMode="decimal"
                    aria-invalid={accountErrorField === 'balance' || undefined}
                    aria-describedby={
                      accountErrorField === 'balance' ? 'account-create-error' : undefined
                    }
                    placeholder={tf('categoriesAccounts.optionalZero', '选填，默认 0.00')}
                    value={accountInitialBalance}
                    onChange={(e) => {
                      setAccountInitialBalance(e.target.value);
                      clearAccountError();
                    }}
                  />
                </div>
              </div>
              {accountError && (
                <small id="account-create-error" className="error" role="alert">
                  {accountError}
                </small>
              )}
              <div className="account-create-actions">
                <div>
                  <button type="button" onClick={closeAccountForm}>
                    {tf('confirmDialog.cancel', '取消')}
                  </button>
                  <button className="primary" type="submit">
                    {tf('categoriesAccounts.saveAccount', '保存账户')}
                  </button>
                </div>
              </div>
            </form>
          ) : null}
          {keyword && !filteredAccounts.length ? (
            noResults
          ) : managedAccounts.length === 0 ? (
            <EmptyState
              title={tf('categoriesAccounts.emptyAccountsTitle', '暂无账户')}
              description={tf(
                'categoriesAccounts.emptyAccountsDescription',
                '请添加第一个资金账户。'
              )}
              icon="💳"
            />
          ) : (
            <>
              <div className="account-card-grid">
                {displayAccounts.map((item) => {
                  const balanceValue =
                    editingBalances[item.id] ?? Number(item.computedBalance || 0).toFixed(2);
                  const isEditingBalance = editingBalanceAccountId === item.id;
                  const accountIconUrl = getAccountDisplayIconUrl(item.name, item.type);
                  return (
                    <article
                      key={item.id}
                      id={`account-card-${item.id}`}
                      className={`account-card${
                        highlightAccountId === item.id ? ' is-highlighted' : ''
                      }`}
                    >
                      <header className="account-card-head">
                        <span className="account-card-icon" aria-hidden="true">
                          {isAlipayAccountName(item.name) ? (
                            <img
                              className="account-card-brand-icon alipay-icon"
                              src={ALIPAY_LOGO_URL}
                              alt=""
                            />
                          ) : isWechatAccountName(item.name) ? (
                            <img
                              className="account-card-brand-icon wechat-icon"
                              src={WECHAT_LOGO_URL}
                              alt=""
                            />
                          ) : accountIconUrl ? (
                            <img className="account-card-brand-icon" src={accountIconUrl} alt="" />
                          ) : (
                            <AccountIcon
                              className="account-card-fallback-icon"
                              kind={getAccountDisplayIconKind(item.name, item.type)}
                            />
                          )}
                        </span>
                        <div className="account-card-main">
                          <strong>{item.name}</strong>
                          {item.type ? (
                            <span className="account-type-badge">
                              {tf(
                                `categoriesAccounts.accountType.${item.type}`,
                                getAccountTypeLabel(item.type)
                              )}
                            </span>
                          ) : null}
                          <small>
                            {tf('categoriesAccounts.initialPrefix', '初始：')}
                            {formatCurrencyFixed2(item.initialBalance ?? 0)}
                          </small>
                        </div>
                        <div className="account-card-balance-wrap">
                          {isEditingBalance ? (
                            <div className="account-card-balance-editor">
                              <input
                                className="account-balance-input account-card-balance-editor-input"
                                type="number"
                                step="0.01"
                                aria-invalid={!validAmount(balanceValue)}
                                inputMode="decimal"
                                aria-label={`account-balance-editor-${item.id}`}
                                placeholder={tf(
                                  'categoriesAccounts.balancePlaceholder',
                                  '输入余额'
                                )}
                                value={balanceValue}
                                onChange={(e) =>
                                  setEditingBalances((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value
                                  }))
                                }
                                onKeyDown={(event) =>
                                  handleBalanceInputKeyDown(event, item.id, item.computedBalance)
                                }
                                autoFocus
                              />
                              <div className="account-card-balance-editor-actions">
                                {!validAmount(balanceValue) && (
                                  <small className="error" role="alert">
                                    {amountError}
                                  </small>
                                )}
                                <button
                                  type="button"
                                  disabled={!validAmount(balanceValue)}
                                  onClick={() => applyAccountBalance(item.id)}
                                >
                                  {tf('common.save', '保存')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => cancelEditBalance(item.id, item.computedBalance)}
                                >
                                  {tf('confirmDialog.cancel', '取消')}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                className={`mono-inline account-card-balance account-card-balance-trigger ${
                                  item.computedBalance < 0
                                    ? 'account-card-balance-negative'
                                    : 'account-card-balance-positive'
                                }`}
                                onClick={() => startEditBalance(item.id, item.computedBalance)}
                                title={tf('categoriesAccounts.calibrate', '校准余额')}
                                aria-label={`account-balance-display-${item.id}`}
                              >
                                {formatCurrencyFixed2(item.computedBalance)}{' '}
                                <Pencil size={14} aria-hidden />
                              </button>
                            </>
                          )}
                        </div>
                      </header>

                      <details className="account-card-tools">
                        <summary>{tf('categoriesAccounts.toolsSummary', '管理')}</summary>
                        <div className="account-card-tools-body">
                          <label>
                            <span>{tf('categoriesAccounts.singleAdjustment', '单笔调整')}</span>
                            <input
                              className="account-balance-input"
                              type="number"
                              step="0.01"
                              placeholder={tf(
                                'categoriesAccounts.adjustmentPlaceholder',
                                '+收入 / -支出'
                              )}
                              value={adjustAmounts[item.id] || ''}
                              aria-invalid={
                                Boolean(adjustAmounts[item.id]) &&
                                !validAmount(adjustAmounts[item.id])
                                  ? true
                                  : undefined
                              }
                              aria-describedby={
                                adjustAmounts[item.id] && !validAmount(adjustAmounts[item.id])
                                  ? `account-adjust-error-${item.id}`
                                  : undefined
                              }
                              onChange={(e) =>
                                setAdjustAmounts((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value
                                }))
                              }
                            />
                          </label>
                          {adjustAmounts[item.id] && !validAmount(adjustAmounts[item.id]) && (
                            <small
                              id={`account-adjust-error-${item.id}`}
                              className="error"
                              role="alert"
                            >
                              {amountError}
                            </small>
                          )}
                          <button
                            type="button"
                            disabled={
                              !validAmount(adjustAmounts[item.id] || '') ||
                              !Number(adjustAmounts[item.id])
                            }
                            onClick={() => applySingleAdjustment(item.id)}
                          >
                            {tf('categoriesAccounts.addAdjustment', '添加单笔调整')}
                          </button>
                          <button
                            type="button"
                            onClick={() => moveAccount(item.id, -1)}
                            aria-label={tf(
                              'categoriesAccounts.moveAccountUpAria',
                              '上移账户 {name}'
                            ).replace('{name}', String(item.name))}
                          >
                            {tf('categoriesAccounts.moveUp', '↑ 上移')}
                          </button>
                          <button
                            type="button"
                            onClick={() => moveAccount(item.id, 1)}
                            aria-label={tf(
                              'categoriesAccounts.moveAccountDownAria',
                              '下移账户 {name}'
                            ).replace('{name}', String(item.name))}
                          >
                            {tf('categoriesAccounts.moveDown', '↓ 下移')}
                          </button>
                          <button
                            type="button"
                            className="danger"
                            onClick={() => setPendingDeleteAccountId(item.id)}
                          >
                            {tf('categoriesAccounts.delete', '删除')}
                          </button>
                        </div>
                      </details>
                    </article>
                  );
                })}
              </div>

              {filteredAccounts.length > ACCOUNT_COLLAPSE_THRESHOLD ? (
                <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
                  <small style={{ color: 'var(--color-text-secondary)' }}>
                    {tf('categoriesAccounts.shownPrefix', '已显示')} {displayAccounts.length}/
                    {filteredAccounts.length}
                  </small>
                  <button type="button" onClick={() => setShowAllAccounts((prev) => !prev)}>
                    {showAllAccounts
                      ? tf('categoriesAccounts.collapse', '收起')
                      : tf('categoriesAccounts.expandRemaining', '展开剩余 {count} 项').replace(
                          '{count}',
                          String(hiddenAccountCount)
                        )}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteCategoryId)}
        title={tf('categoriesAccounts.confirmTrashTitle', '确认移入回收站')}
        description={
          pendingDeleteCategoryUsageCount > 0
            ? `${tf('categoriesAccounts.confirm.categoryUsage', '该分类下存在 {count} 条交易记录,').replace('{count}', String(pendingDeleteCategoryUsageCount))}${pendingDeleteCategoryChildCount > 0 ? tf('categoriesAccounts.confirm.categoryChildren', '其中 {count} 个子分类会提升为一级分类,').replace('{count}', String(pendingDeleteCategoryChildCount)) : ''}${tf('categoriesAccounts.confirm.categoryTrashed', '移入回收站后这些交易会继续保留并归入“未分类”。是否继续?')}`
            : `${pendingDeleteCategoryChildCount > 0 ? tf('categoriesAccounts.confirm.categoryChildren', '其中 {count} 个子分类会提升为一级分类,').replace('{count}', String(pendingDeleteCategoryChildCount)) : ''}${tf('categoriesAccounts.confirm.categoryTrashedOnly', '该分类将先移入回收站\uFF0C你之后仍可恢复或彻底删除。是否继续?')}`
        }
        confirmText={tf('categoriesAccounts.moveToTrash', '移入回收站')}
        cancelText={tf('confirmDialog.cancel', '取消')}
        danger
        onConfirm={() => {
          if (!pendingDeleteCategoryId) return;
          const target = categories.find((item) => item.id === pendingDeleteCategoryId);
          /*
           * 删分类时子分类会被提升为一级、引用它的交易会归入未分类;
           * 只恢复分类本身补不回这两类改动,所以只有两者都为 0 时才提供一键撤销。
           */
          const canUndo =
            pendingDeleteCategoryUsageCount === 0 && pendingDeleteCategoryChildCount === 0;
          removeCategory(pendingDeleteCategoryId);
          setPendingDeleteCategoryId(null);
          if (target) {
            setActionToast({
              visible: true,
              message: tf('categoriesAccounts.movedToTrashToast', '“{name}”已移入回收站。').replace(
                '{name}',
                String(target.name)
              ),
              undo: canUndo ? { kind: 'category', id: target.id, name: target.name } : null,
              focus: true
            });
          }
        }}
        onCancel={() => setPendingDeleteCategoryId(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingRemoveTagLabel)}
        title={tf('categoriesAccounts.confirmRemoveTagTitle', '确认移除标签')}
        description={
          pendingRemoveTagUsageCount > 0
            ? tf(
                'categoriesAccounts.confirm.tagUsage',
                '该标签已用于 {count} 条交易，移除后将从这些交易中清除。是否继续？'
              ).replace('{count}', String(pendingRemoveTagUsageCount))
            : tf('categoriesAccounts.confirm.tagRemovePlain', '移除后将无法恢复，是否继续？')
        }
        confirmText={tf('categoriesAccounts.confirmRemove', '确认移除')}
        cancelText={tf('confirmDialog.cancel', '取消')}
        danger
        onConfirm={() => {
          if (!pendingRemoveTagLabel) return;
          const label = pendingRemoveTagLabel;
          const usage = pendingRemoveTagUsageCount;
          removeTagFromAllTransactions(label);
          setPendingRemoveTagLabel(null);
          setActionToast({
            visible: true,
            message:
              usage > 0
                ? tf(
                    'categoriesAccounts.tagRemovedToast',
                    '已从 {count} 条交易中移除标签“{label}”。'
                  )
                    .replace('{count}', String(usage))
                    .replace('{label}', label)
                : tf('categoriesAccounts.tagRemovedPlainToast', '已移除标签“{label}”。').replace(
                    '{label}',
                    label
                  ),
            undo: null,
            focus: true
          });
        }}
        onCancel={() => setPendingRemoveTagLabel(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteAccountId)}
        title={tf('categoriesAccounts.confirmTrashTitle', '确认移入回收站')}
        description={
          pendingDeleteLinkedCount > 0
            ? tf(
                'categoriesAccounts.confirm.accountUsage',
                '该账户下存在 {count} 条交易记录，移入回收站后仅移除账户本身，交易仍会保留。是否继续？'
              ).replace('{count}', String(pendingDeleteLinkedCount))
            : tf(
                'categoriesAccounts.confirm.accountTrashPlain',
                '该账户将先移入回收站，你之后仍可恢复或彻底删除。是否继续？'
              )
        }
        confirmText={tf('categoriesAccounts.moveToTrash', '移入回收站')}
        cancelText={tf('confirmDialog.cancel', '取消')}
        danger
        onConfirm={() => {
          if (!pendingDeleteAccountId) return;
          const target = accounts.find((item) => item.id === pendingDeleteAccountId);
          removeAccount(pendingDeleteAccountId);
          setPendingDeleteAccountId(null);
          if (target) {
            setActionToast({
              visible: true,
              message: tf('categoriesAccounts.movedToTrashToast', '“{name}”已移入回收站。').replace(
                '{name}',
                String(target.name)
              ),
              undo: { kind: 'account', id: target.id, name: target.name },
              focus: true
            });
          }
        }}
        onCancel={() => setPendingDeleteAccountId(null)}
      />
      <Toast
        visible={actionToast.visible}
        message={actionToast.message}
        focusOnShow={actionToast.focus}
        duration={actionToast.undo ? 6000 : 2800}
        actionLabel={actionToast.undo ? tf('categoriesAccounts.undo', '撤销') : undefined}
        onAction={actionToast.undo ? handleUndoTrash : undefined}
        onClose={() => setActionToast((prev) => ({ ...prev, visible: false, undo: null }))}
      />
    </div>
  );
}
