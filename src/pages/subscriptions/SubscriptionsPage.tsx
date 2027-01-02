import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type {
  SubscriptionBillingCycle,
  SubscriptionItem,
  SubscriptionKind,
  SubscriptionStatus
} from '../../entities/subscription/types';
import { formatDate, formatMoneyByCurrency } from '../../shared/lib/format';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { EmptyState } from '../../shared/ui/EmptyState';
import {
  findSubscriptionCandidates,
  type SubscriptionCandidate
} from '../../features/subscriptions/model/subscriptionCandidates';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { Toast } from '../../shared/ui/Toast';
import { DatePicker } from '../../shared/ui/DatePicker';
import { useTFallback, type TfFallback } from '../../shared/lib/useTFallback';
import { useMenuKeyboard } from '../../shared/lib/useMenuKeyboard';
import { resolveBrandMark } from '../../features/subscriptions/model/brandMark';
import { toMonthlyAmount } from '../../features/subscriptions/model/subscriptionCost';
import { SubscriptionBrandLogo } from '../../features/subscriptions/ui/SubscriptionBrandLogo';
import {
  SUBSCRIPTION_CATALOG,
  SUBSCRIPTION_CATALOG_CATEGORIES,
  SUBSCRIPTION_CATALOG_VERIFIED_AT,
  filterSubscriptionCatalog,
  type SubscriptionCategory,
  type SubscriptionTemplate
} from '../../features/subscriptions/model/subscriptionCatalog';

/**
 * 认不出品牌时按订阅类型退回通用图标(手机/会员/数字订阅)。
 */
type TemplateLogoKind = 'apple' | 'music' | 'cloud' | 'netflix' | 'mobile' | 'member';

function kindLogoKind(kind: SubscriptionKind): TemplateLogoKind {
  if (kind === 'mobile') return 'mobile';
  if (kind === 'membership') return 'member';
  return 'music';
}

const KIND_LABEL_ENTRIES: Record<SubscriptionKind, { key: string; fallback: string }> = {
  digital: { key: 'subscriptions.kind.digital', fallback: '数字订阅' },
  mobile: { key: 'subscriptions.kind.mobile', fallback: '话费/通信' },
  membership: { key: 'subscriptions.kind.membership', fallback: '会员卡' },
  other: { key: 'subscriptions.kind.other', fallback: '其他' }
};

const CYCLE_LABEL_ENTRIES: Record<SubscriptionBillingCycle, { key: string; fallback: string }> = {
  monthly: { key: 'subscriptions.cycle.monthly', fallback: '每月' },
  quarterly: { key: 'subscriptions.cycle.quarterly', fallback: '每季度' },
  semiannual: { key: 'subscriptions.cycle.semiannual', fallback: '每半年' },
  yearly: { key: 'subscriptions.cycle.yearly', fallback: '每年' },
  custom: { key: 'subscriptions.cycle.custom', fallback: '自定义' }
};

const STATUS_LABEL_ENTRIES: Record<SubscriptionStatus, { key: string; fallback: string }> = {
  active: { key: 'subscriptions.status.active', fallback: '正常' },
  'due-soon': { key: 'subscriptions.status.dueSoon', fallback: '即将到期' },
  expired: { key: 'subscriptions.status.expired', fallback: '已到期' },
  paused: { key: 'subscriptions.status.paused', fallback: '已暂停' }
};

function labelOf(
  entries: Record<string, { key: string; fallback: string }>,
  tf: TfFallback,
  value: string | undefined,
  fallbackText = ''
): string {
  const entry = value ? entries[value] : undefined;
  return entry ? tf(entry.key, entry.fallback) : fallbackText;
}
const STATUS_CLASS: Record<SubscriptionStatus, string> = {
  active: 'badge',
  'due-soon': 'badge badge-warning',
  expired: 'badge badge-danger',
  paused: 'badge'
};

const DEFAULT_FORM = {
  name: '',
  kind: 'digital' as SubscriptionKind,
  amount: '0',
  currency: 'CNY',
  billingCycle: 'monthly' as SubscriptionBillingCycle,
  customCycleDays: '',
  accountId: '',
  provider: '',
  note: '',
  renewalDate: '',
  expireDate: '',
  autoRenew: true,
  status: 'active' as SubscriptionStatus
};

const SUBSCRIPTIONS_DEMO_SEEDED_KEY = 'ledgerflow-subscriptions-demo-seeded';

function formatDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDate(base: Date, days: number) {
  const next = new Date(base);
  next.setDate(next.getDate() + days);
  return next;
}

function createDemoSubscriptions(defaultAccountId?: string) {
  const seedTime = new Date();

  return [
    {
      name: 'Spotify Premium',
      kind: 'digital' as const,
      amount: 15,
      currency: 'CNY',
      billingCycle: 'monthly' as const,
      accountId: defaultAccountId,
      provider: 'Spotify',
      renewalDate: formatDateInputValue(shiftDate(seedTime, 4)),
      expireDate: formatDateInputValue(shiftDate(seedTime, 4)),
      autoRenew: true
    },
    {
      name: '中国移动 5G 套餐',
      kind: 'mobile' as const,
      amount: 59,
      currency: 'CNY',
      billingCycle: 'monthly' as const,
      accountId: defaultAccountId,
      provider: '中国移动',
      renewalDate: formatDateInputValue(shiftDate(seedTime, 12)),
      expireDate: formatDateInputValue(shiftDate(seedTime, 12)),
      autoRenew: true
    },
    {
      name: 'iCloud+ 200GB',
      kind: 'digital' as const,
      amount: 21,
      currency: 'CNY',
      billingCycle: 'monthly' as const,
      accountId: defaultAccountId,
      provider: 'Apple',
      renewalDate: formatDateInputValue(shiftDate(seedTime, 19)),
      expireDate: formatDateInputValue(shiftDate(seedTime, 19)),
      autoRenew: true
    }
  ];
}

function normalizeShortcutDateInput(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';

  const match = trimmed.match(/^(\d{1,4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return trimmed;

  const [, rawYear, rawMonth, rawDay] = match;
  const month = Number(rawMonth);
  const day = Number(rawDay);
  if (
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return trimmed;
  }

  let year = Number(rawYear);
  if (!Number.isInteger(year)) {
    return trimmed;
  }

  if (rawYear.length <= 2 || year < 100) {
    year += 2000;
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function SubscriptionTemplateLogo({ kind }: { kind: TemplateLogoKind }) {
  if (kind === 'apple') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M17.05 20.28c-.98.95-2.05.86-3.08.36-1.09-.5-2.08-.52-3.21 0-1.41.65-2.16.47-3-.36C3.78 16.61 4.25 9.58 8.42 9.31c1.03.06 1.72.6 2.55.65.84.05 1.86-.38 2.88-.5 1.21-.03 1.87.26 2.56.68-.49.65-.9 1.28-1.05 2.12.58-.14 1.11-.37 1.69-.68Z" />
        <path d="M14.96 5.6c.53-.66.79-1.56.67-2.6-.6.03-1.28.4-1.68.9-.41.51-.64 1.21-.54 1.95.66.05 1.3-.07 1.55.75Z" />
      </svg>
    );
  }

  if (kind === 'music') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M10 3.5c.2-1.7 1.5-3.06 3.25-3 1.2.04 2.05 1.02 2 2.2-.05 1.48-1.24 2.72-3.35 2.6V13H8.04v6.7c0 1.84-1.32 3.04-3.09 2.96-1.72-.08-2.95-1.32-2.95-3.03 0-1.72 1.25-2.96 2.97-2.88V7.45C5.08 4.83 7.05 3.63 10 5.72V3.5Zm3.7 9.73v5.78c0 1.68 1.05 2.88 2.68 2.8 1.64-.08 2.72-1.18 2.72-2.82 0-1.63-1.19-2.77-2.82-2.7-.31.02-.63.07-.92.15v-6.36c-.01-2.03 1.2-3.32 3.35-3.27.14.02.28.04.41.07-.34 1.37-1.24 2.4-2.5 3.2-.82.52-1.56 1.05-2.42 1.57Z" />
      </svg>
    );
  }

  if (kind === 'cloud') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M18.8 15.02c1.02-.87 1.68-2.17 1.68-3.71 0-2.66-2.01-4.73-4.53-4.79C15.24 4.13 13.17 2.8 10.86 2.8c-2.88 0-5.18 1.89-5.88 4.52C2.73 7.7 1 9.73 1 12.09c0 2.7 2.13 4.83 4.83 4.83h11.25c1.13 0 2.04-.41 2.72-1.9Z" />
      </svg>
    );
  }

  if (kind === 'netflix') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 4.7h4.05l4.45 9.04h.05L16 4.7h4.2v14.6h-3.45V9.84h-.05l-4.6 9.46H9.9L5.3 9.84h-.05v9.46H3V4.7Z" />
      </svg>
    );
  }

  if (kind === 'mobile') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7.06 2h9.88A1.97 1.97 0 0 1 19 3.98v16.04a1.97 1.97 0 0 1-2.06 1.98H7.06A1.97 1.97 0 0 1 5 20.02V3.98A1.97 1.97 0 0 1 7.06 2Zm3.08 17.2h3.72v-1.14h-3.72v1.14Z" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5.6 3h12.8A1.65 1.65 0 0 1 20 4.62v9.36c0 1.83-1.28 3.04-3.18 3.04H8.03l-3.36 3.06c-.54.5-1.07.37-1.07-.43V6.04A1.86 1.86 0 0 1 5.6 3Z" />
      <path d="m8.87 10.04 2.14-1.35a.48.48 0 0 1 .5 0l2.13 1.35-1.9 2.52V15.3h-1.46v-2.74l-1.9-2.52h.49Z" />
    </svg>
  );
}

/**
 * 填充占位符。项目里的 key 用 i18next 的 `{{value}}` 风格,而 `tf()` 只接 key + 兜底字符串:
 * 直接 `.replace('{value}', ...)` 会把 `{{value}}` 变成 `{3}}`。同时匹配两种写法更稳。
 */
function fill(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replace(new RegExp(`\\{\\{?${key}\\}?\\}`, 'g'), String(value)),
    template
  );
}

export function SubscriptionsPage() {
  const tf = useTFallback();
  const navigate = useNavigate();
  const subscriptions = useFinanceStore((s) => s.subscriptions);
  const transactions = useFinanceStore((s) => s.transactions);
  const categories = useFinanceStore((s) => s.categories);
  const accounts = useFinanceStore((s) => s.accounts);
  const addSubscription = useFinanceStore((s) => s.addSubscription);
  const updateSubscription = useFinanceStore((s) => s.updateSubscription);
  const removeSubscription = useFinanceStore((s) => s.removeSubscription);
  const restoreSubscription = useFinanceStore((s) => s.restoreSubscription);
  const generateSubscriptionTransaction = useFinanceStore((s) => s.generateSubscriptionTransaction);

  const [form, setForm] = useState(DEFAULT_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  /** 新增/保存订阅后的就地反馈;表单保持打开，焦点留在提交按钮上。 */
  const [saveNotice, setSaveNotice] = useState('');
  /** 移入回收站后的反馈提示;提示消失前点「撤销」可把这条订阅恢复回来。 */
  const [deleteToast, setDeleteToast] = useState<{
    visible: boolean;
    message: string;
    undo: { id: string; name: string } | null;
  }>({ visible: false, message: '', undo: null });
  const handleUndoDelete = () => {
    const undo = deleteToast.undo;
    if (!undo) return;
    restoreSubscription(undo.id);
    setDeleteToast({
      visible: true,
      message: fill(tf('subscriptions.card.restoredToast', '已恢复“{{name}}”。'), {
        name: undo.name
      }),
      undo: null
    });
  };
  /** 状态筛选:概览药丸点一下就过滤清单(原来药丸是死的,点了没反应)。 */
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'active' | 'due-soon' | 'expired' | 'attention'
  >('all');
  /** 同一时间只展开一张卡的「更多」,避免又变成一排按钮。 */
  const [openActionsId, setOpenActionsId] = useState<string | null>(null);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const actionsRootRef = useRef<HTMLDivElement | null>(null);
  // 「更多」菜单和其它下拉一致:打开聚焦第一项、↑↓/Home/End 移动、Escape 关闭并归还焦点。
  useMenuKeyboard(Boolean(openActionsId), actionsMenuRef, () => setOpenActionsId(null));
  useEffect(() => {
    if (!openActionsId) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!actionsRootRef.current?.contains(event.target as Node)) {
        setOpenActionsId(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [openActionsId]);
  /** 新增表单默认收起:管理页第一眼该看到清单。 */
  const [formOpen, setFormOpen] = useState(false);
  const [templateQuery, setTemplateQuery] = useState('');
  const [templateCategory, setTemplateCategory] = useState<SubscriptionCategory | 'all'>('all');
  const filteredTemplates = useMemo(
    () => filterSubscriptionCatalog(SUBSCRIPTION_CATALOG, templateQuery, templateCategory),
    [templateQuery, templateCategory]
  );
  const [error, setError] = useState('');
  /** 当前校验失败的是哪个字段:用于把 aria-invalid / aria-describedby 精确挂到对应输入框。 */
  const [errorField, setErrorField] = useState<'name' | 'amount' | 'customCycleDays' | null>(null);
  const nameFieldRef = useRef<HTMLInputElement | null>(null);
  const amountFieldRef = useRef<HTMLInputElement | null>(null);
  const customDaysFieldRef = useRef<HTMLInputElement | null>(null);
  const showFieldError = (field: 'name' | 'amount' | 'customCycleDays', message: string) => {
    setError(message);
    setErrorField(field);
    const refs = {
      name: nameFieldRef,
      amount: amountFieldRef,
      customCycleDays: customDaysFieldRef
    };
    refs[field].current?.focus();
  };
  const clearFieldError = (field: 'name' | 'amount' | 'customCycleDays') => {
    if (errorField !== field) return;
    setError('');
    setErrorField(null);
  };
  /** 「今天已经生成过」这类说明。form 收起时 error 那一行不可见,所以要一个页面级的位置。 */
  const [generateNotice, setGenerateNotice] = useState('');
  const [demoAvailable, setDemoAvailable] = useState(false);

  useEffect(() => {
    try {
      setDemoAvailable(window.localStorage.getItem(SUBSCRIPTIONS_DEMO_SEEDED_KEY) !== '1');
    } catch {
      setDemoAvailable(true);
    }
  }, []);

  const loadDemoSubscriptions = () => {
    const defaultAccountId = accounts.find((item) => item.id === 'acc-card')?.id || accounts[0]?.id;
    createDemoSubscriptions(defaultAccountId).forEach((item) => {
      addSubscription(item);
    });
    try {
      window.localStorage.setItem(SUBSCRIPTIONS_DEMO_SEEDED_KEY, '1');
    } catch {
      // ignore localStorage failures and keep the page usable
    }
    setDemoAvailable(false);
  };

  const pendingDeleteItem = useMemo(
    () => subscriptions.find((item) => item.id === pendingDeleteId) ?? null,
    [subscriptions, pendingDeleteId]
  );

  const summary = useMemo(() => {
    return {
      total: subscriptions.length,
      active: subscriptions.filter((item) => item.status === 'active').length,
      dueSoon: subscriptions.filter((item) => item.status === 'due-soon').length,
      expired: subscriptions.filter((item) => item.status === 'expired').length
    };
  }, [subscriptions]);

  const monthlySummaryByCurrency = useMemo(() => {
    const grouped = new Map<string, number>();
    subscriptions
      .filter((item) => item.status !== 'paused')
      .forEach((item) => {
        const currency = item.currency || 'CNY';
        grouped.set(currency, (grouped.get(currency) || 0) + toMonthlyAmount(item));
      });

    return Array.from(grouped.entries())
      .map(([currency, amount]) => ({ currency, amount }))
      .sort((a, b) => a.currency.localeCompare(b.currency));
  }, [subscriptions]);

  /*
   * 「从账单里找没登记的订阅」:判定用共享模型(subscriptionCandidates),
   * 与助手 find_subscription_candidates 是同一份规则 —— 页面与助手给同一个答案。
   */
  const [candidateList, setCandidateList] = useState<SubscriptionCandidate[] | null>(null);

  const findCandidatesFromLedger = () => {
    const result = findSubscriptionCandidates({ transactions, categories, subscriptions });
    setCandidateList(result.candidates.filter((item) => !item.alreadyTracked).slice(0, 5));
  };

  const addCandidate = (candidate: SubscriptionCandidate) => {
    addSubscription({
      name: candidate.name,
      kind: candidate.kindValue as SubscriptionKind,
      amount: candidate.averageAmount,
      currency: 'CNY',
      billingCycle: 'monthly',
      accountId: undefined,
      provider: undefined,
      note: '来自账单识别(订阅页)',
      renewalDate: undefined,
      expireDate: undefined,
      autoRenew: true
    });
    setCandidateList((prev) => (prev ? prev.filter((item) => item.name !== candidate.name) : prev));
  };
  const rows = useMemo(
    () =>
      [...subscriptions].sort((a, b) => {
        const aDate = new Date(a.expireDate || a.renewalDate || a.updatedAt).getTime();
        const bDate = new Date(b.expireDate || b.renewalDate || b.updatedAt).getTime();
        return aDate - bDate;
      }),
    [subscriptions]
  );

  const visibleRows = useMemo(() => {
    if (statusFilter === 'all') return rows;
    if (statusFilter === 'attention') {
      return rows.filter((item) => item.status === 'due-soon' || item.status === 'expired');
    }
    return rows.filter((item) => item.status === statusFilter);
  }, [rows, statusFilter]);

  const attentionItems = useMemo(
    () =>
      rows.filter((item) => item.status === 'due-soon' || item.status === 'expired').slice(0, 6),
    [rows]
  );

  const formMonthlyPreview = useMemo(
    () =>
      toMonthlyAmount({
        amount: Number(form.amount || '0'),
        billingCycle: form.billingCycle,
        customCycleDays: Number(form.customCycleDays || 0)
      }),
    [form.amount, form.billingCycle, form.customCycleDays]
  );

  const resetForm = () => {
    setForm(DEFAULT_FORM);
    setEditingId(null);
    setError('');
    setErrorField(null);
    setSaveNotice('');
    setFormOpen(true);
  };

  const applySubscriptionTemplate = (template: SubscriptionTemplate) => {
    const today = new Date();
    const renewalDate = formatDateInputValue(shiftDate(today, 30));
    setEditingId(null);
    setForm({
      ...DEFAULT_FORM,
      name: template.name,
      kind: template.kind,
      amount: String(template.amount),
      currency: template.currency,
      billingCycle: template.billingCycle,
      provider: template.provider,
      autoRenew: template.autoRenew,
      renewalDate,
      expireDate: renewalDate
    });
    setError('');
    setErrorField(null);
  };

  const handleDateFieldChange = (field: 'renewalDate' | 'expireDate', value: string) => {
    setForm((prev) => ({
      ...prev,
      [field]: normalizeShortcutDateInput(value)
    }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSaveNotice('');
    const name = form.name.trim();
    const amount = Number(form.amount || '0');
    if (!name) {
      showFieldError('name', tf('subscriptions.error.nameRequired', '请输入订阅名称。'));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      showFieldError('amount', tf('subscriptions.error.amountRequired', '订阅金额必须大于 0。'));
      return;
    }
    // 自定义周期必须给出天数:否则卡片只会渲染出「每 — 天」这种残句,
    // 而且折算月均会走 fallback 把整笔金额当成「每月」,把月合计放大好几倍。
    if (form.billingCycle === 'custom' && !(Number(form.customCycleDays) > 0)) {
      showFieldError(
        'customCycleDays',
        tf('subscriptions.error.customCycleDaysRequired', '选择自定义周期时,请填写大于 0 的天数。')
      );
      return;
    }

    const payload = {
      name,
      kind: form.kind,
      amount,
      currency: form.currency.trim().toUpperCase() || 'CNY',
      billingCycle: form.billingCycle,
      customCycleDays:
        form.billingCycle === 'custom' && Number(form.customCycleDays) > 0
          ? Number(form.customCycleDays)
          : undefined,
      accountId: form.accountId || undefined,
      provider: form.provider.trim() || undefined,
      note: form.note.trim() || undefined,
      renewalDate: form.renewalDate || undefined,
      expireDate: form.expireDate || undefined,
      autoRenew: form.autoRenew,
      status: form.status
    };

    const notice = fill(
      editingId
        ? tf('subscriptions.form.updatedNotice', '已保存“{{name}}”的修改。')
        : tf('subscriptions.form.createdNotice', '已新增订阅“{{name}}”。'),
      { name }
    );
    if (editingId) {
      updateSubscription(editingId, payload);
    } else {
      addSubscription(payload);
    }
    resetForm();
    setSaveNotice(notice);
  };

  const startEdit = (item: SubscriptionItem) => {
    setEditingId(item.id);
    setSaveNotice('');
    setForm({
      name: item.name,
      kind: item.kind,
      amount: String(item.amount),
      currency: item.currency,
      billingCycle: item.billingCycle,
      customCycleDays: item.customCycleDays ? String(item.customCycleDays) : '',
      accountId: item.accountId || '',
      provider: item.provider || '',
      note: item.note || '',
      renewalDate: item.renewalDate || '',
      expireDate: item.expireDate || '',
      autoRenew: item.autoRenew ?? true,
      status: item.status
    });
    setError('');
    setErrorField(null);
  };

  const handleGenerateTransaction = (item: SubscriptionItem) => {
    try {
      const result = generateSubscriptionTransaction(item.id);
      if (result.duplicated) {
        /*
         * store 的重复保护是对的(同一天同一订阅只记一次),但它返回的是**已有那笔**
         * 的 id。原先这里不区分,直接跳进那笔交易的**编辑页** —— 用户双击一下
         * 就会被丢进一个已有记录的编辑表单,既没被告知「没有重复记账」,
         * 也容易顺手改掉那笔已经记好的支出。
         */
        setGenerateNotice(
          tf(
            'subscriptions.notice.alreadyGenerated',
            '今天已经为「{name}」生成过支出,没有重复记账。'
          ).replace('{name}', item.name)
        );
        return;
      }
      setGenerateNotice('');
      navigate(`/transactions/${result.transactionId}`);
    } catch (error) {
      setErrorField(null);
      setError(
        error instanceof Error
          ? error.message
          : tf('subscriptions.error.generateFailed', '生成订阅支出失败，请稍后重试。')
      );
    }
  };

  /*
   * 「待处理提醒」那行名字是单行省略:提醒卡片只有 314px 宽,三条名字拼起来要 398px。
   * 这里先拼成一份完整文本,正文用它、同时挂到 title 上 —— 不给 title 的话,
   * 被省略掉的那部分在界面上没有任何出口(下方列表里有,但要用户自己找)。
   */
  const attentionNamesText = attentionItems
    .map((item) => `${item.name}(${labelOf(STATUS_LABEL_ENTRIES, tf, item.status)})`)
    .join('、');

  return (
    <div
      className={`subscriptions-page vi-page${formOpen || editingId ? '' : ' is-form-collapsed'}`}
    >
      <section className="subscriptions-hero vi-hero">
        <div className="subscriptions-header">
          <div className="subscriptions-hero-copy vi-hero-copy">
            <span className="vi-page-kicker">{tf('subscriptions.kicker', '周期支出总览')}</span>
            <h2>{tf('subscriptions.title', '订阅管理')}</h2>
            <div
              className="subscriptions-summary-strip"
              role="group"
              aria-label={tf('subscriptions.summaryAria', '订阅概览')}
            >
              {(
                [
                  ['all', tf('subscriptions.summary.total', '总数'), summary.total, ''],
                  ['active', tf('subscriptions.summary.active', '活跃中'), summary.active, ''],
                  [
                    'due-soon',
                    tf('subscriptions.summary.dueSoon', '即将到期'),
                    summary.dueSoon,
                    ' is-warning'
                  ],
                  [
                    'expired',
                    tf('subscriptions.summary.expired', '已到期'),
                    summary.expired,
                    ' is-danger'
                  ]
                ] as const
              ).map(([key, label, count, tone]) => (
                <button
                  key={key}
                  type="button"
                  className={`subscriptions-summary-pill${tone}${statusFilter === key ? ' is-active' : ''}`}
                  aria-pressed={statusFilter === key}
                  onClick={() => setStatusFilter(key)}
                >
                  <span>{label}</span>
                  <strong>{count}</strong>
                </button>
              ))}
            </div>
          </div>

          {monthlySummaryByCurrency.length > 0 || attentionItems.length > 0 ? (
            <div
              className="subscriptions-overview-stack"
              role="region"
              aria-label={tf('subscriptions.overviewAria', '订阅快速概览')}
            >
              {monthlySummaryByCurrency.length > 0 ? (
                <div className="subscriptions-compact-group">
                  <div className="dashboard-section-header">
                    <h3>{tf('subscriptions.overview.monthlyCost', '预计月度固定成本')}</h3>
                    <span>{tf('subscriptions.overview.groupedByCurrency', '按币种分组')}</span>
                  </div>
                  <div className="subscriptions-monthly-summary-list">
                    {monthlySummaryByCurrency.map((item) => (
                      <article key={item.currency} className="subscriptions-monthly-summary-card">
                        <span className="subscriptions-monthly-summary-currency">
                          {item.currency}
                        </span>
                        <strong>{formatMoneyByCurrency(item.amount, item.currency)}</strong>
                        <em>{tf('subscriptions.overview.normalizedMonthly', '折算到每月')}</em>
                      </article>
                    ))}
                  </div>
                </div>
              ) : null}

              {attentionItems.length > 0 ? (
                <div className="subscriptions-compact-group subscriptions-attention-compact">
                  {/* 原来是 3 张卡逐条重复清单里的内容(名字/到期日/状态/金额),
                      占 222px 却和下面的清单说同一件事。现在压成一行:名字都在,
                      点一下就只看待处理。 */}
                  <div className="subscriptions-attention-row">
                    <div className="subscriptions-attention-copy">
                      <strong>
                        {fill(tf('subscriptions.overview.reminders', '待处理提醒'), {})}
                        <span className="subscriptions-attention-count">
                          {attentionItems.length}
                        </span>
                      </strong>
                      <span className="subscriptions-attention-names" title={attentionNamesText}>
                        {attentionNamesText}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="subscriptions-attention-action"
                      aria-pressed={statusFilter === 'attention'}
                      onClick={() => setStatusFilter('attention')}
                    >
                      {tf('subscriptions.overview.onlyAttention', '只看待处理')}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      <div className="subscriptions-main-grid">
        <section className="subscriptions-form-panel vi-section">
          <div className="subscriptions-panel-head vi-section-head">
            <div className="vi-section-title">
              <h3>
                {editingId
                  ? tf('subscriptions.form.editTitle', '编辑订阅')
                  : tf('subscriptions.form.createTitle', '新增订阅')}
              </h3>
            </div>
            <div className="subscriptions-form-head-actions">
              {/* 表单还空着时显示「折算月均 ¥0.00」没有意义 */}
              {formOpen || editingId || Number(form.amount) > 0 ? (
                <div className="subscriptions-form-preview">
                  <span>{tf('subscriptions.form.monthlyAverage', '折算月均')}</span>
                  <strong>
                    {formatMoneyByCurrency(formMonthlyPreview, form.currency || 'CNY')}
                  </strong>
                  <em>
                    {form.billingCycle === 'custom'
                      ? tf('subscriptions.form.customCycleHint', '按自定义周期折算')
                      : labelOf(CYCLE_LABEL_ENTRIES, tf, form.billingCycle)}
                  </em>
                </div>
              ) : null}
              {editingId ? null : (
                <button
                  type="button"
                  className="subscriptions-form-toggle"
                  aria-expanded={formOpen}
                  aria-controls={formOpen ? 'subscription-form-region' : undefined}
                  onClick={() => setFormOpen((current) => !current)}
                >
                  {formOpen
                    ? tf('subscriptions.form.collapse', '收起表单')
                    : tf('subscriptions.form.expand', '新增订阅')}
                </button>
              )}
            </div>
          </div>

          {formOpen || editingId ? (
            <div id="subscription-form-region" className="subscriptions-form-region">
              <div
                className="subscriptions-template-panel"
                role="group"
                aria-label={tf('subscriptions.form.templatesAria', '订阅预设模板')}
              >
                <div className="subscriptions-template-copy">
                  <h4>{tf('subscriptions.form.templatesTitle', '从常用模板开始')}</h4>
                  <p>
                    {tf(
                      'subscriptions.form.catalogPriceVerified',
                      '价格核对：{date}，实际以官方结算页为准'
                    ).replace('{date}', SUBSCRIPTION_CATALOG_VERIFIED_AT)}
                  </p>
                </div>
                <div className="subscriptions-catalog-controls">
                  <input
                    type="search"
                    value={templateQuery}
                    onChange={(event) => setTemplateQuery(event.target.value)}
                    placeholder={tf(
                      'subscriptions.form.catalogSearchPlaceholder',
                      '搜索服务名称或平台'
                    )}
                    aria-label={tf('subscriptions.form.catalogSearchAria', '搜索订阅服务')}
                  />
                  <select
                    value={templateCategory}
                    onChange={(event) =>
                      setTemplateCategory(event.target.value as SubscriptionCategory | 'all')
                    }
                    aria-label={tf('subscriptions.form.catalogFilterAria', '按订阅类别筛选')}
                  >
                    <option value="all">
                      {tf('subscriptions.form.catalogCategoryAll', '全部')}
                    </option>
                    {SUBSCRIPTION_CATALOG_CATEGORIES.map((category) => (
                      <option key={category.id} value={category.id}>
                        {tf(category.labelKey, category.fallback)}
                      </option>
                    ))}
                  </select>
                  <span className="subscriptions-catalog-count" role="status">
                    {tf('subscriptions.form.catalogCount', '共 {count} 个服务').replace(
                      '{count}',
                      String(filteredTemplates.length)
                    )}
                  </span>
                </div>
                {filteredTemplates.length > 0 ? (
                  <div className="subscriptions-template-list">
                    {filteredTemplates.map((template) => (
                      <button
                        key={template.id}
                        type="button"
                        className="subscriptions-template-item"
                        onClick={() => applySubscriptionTemplate(template)}
                        title={`${template.provider} · ${template.priceNote}`}
                      >
                        <SubscriptionBrandLogo
                          mark={resolveBrandMark(template.name, template.provider)}
                          size="sm"
                          fallback={
                            <span className="subscriptions-template-logo">
                              <SubscriptionTemplateLogo kind={kindLogoKind(template.kind)} />
                            </span>
                          }
                        />
                        <span className="subscriptions-template-main">
                          <strong>{template.name}</strong>
                          <small title={template.priceNote}>
                            {template.provider} · {template.priceNote}
                          </small>
                        </span>
                        <span className="subscriptions-template-price">
                          {formatMoneyByCurrency(template.amount, template.currency)}
                          <small>{tf('subscriptions.card.perMonth', '/月')}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="subscriptions-catalog-empty">
                    {tf(
                      'subscriptions.form.catalogEmpty',
                      '没有匹配的订阅服务，试试其他关键词或类别。'
                    )}
                  </p>
                )}
              </div>

              <form className="subscriptions-form" onSubmit={handleSubmit}>
                <div className="subscriptions-form-section subscriptions-form-full">
                  <div className="subscriptions-form-section-head">
                    <h4>{tf('subscriptions.form.basicTitle', '基础信息')}</h4>
                  </div>
                  <div className="subscriptions-form-grid subscriptions-form-grid-primary">
                    <label className="subscriptions-field subscriptions-field-wide">
                      <span>{tf('subscriptions.form.name', '名称')}</span>
                      <input
                        ref={nameFieldRef}
                        value={form.name}
                        aria-invalid={errorField === 'name' || undefined}
                        aria-describedby={
                          errorField === 'name' ? 'subscription-form-error' : undefined
                        }
                        onChange={(e) => {
                          setForm((prev) => ({ ...prev, name: e.target.value }));
                          clearFieldError('name');
                        }}
                        placeholder={tf(
                          'subscriptions.form.namePlaceholder',
                          '例如：Spotify / 中国移动 / 健身月卡'
                        )}
                      />
                    </label>
                    <label className="subscriptions-field">
                      <span>{tf('subscriptions.form.kind', '类型')}</span>
                      <select
                        value={form.kind}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, kind: e.target.value as SubscriptionKind }))
                        }
                      >
                        <option value="digital">
                          {tf('subscriptions.kind.digital', '数字订阅')}
                        </option>
                        <option value="mobile">
                          {tf('subscriptions.kind.mobile', '话费/通信')}
                        </option>
                        <option value="membership">
                          {tf('subscriptions.kind.membership', '会员卡')}
                        </option>
                        <option value="other">{tf('subscriptions.kind.other', '其他')}</option>
                      </select>
                    </label>
                    <label className="subscriptions-field">
                      <span>{tf('subscriptions.form.amount', '金额')}</span>
                      <input
                        ref={amountFieldRef}
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.amount}
                        aria-invalid={errorField === 'amount' || undefined}
                        aria-describedby={
                          errorField === 'amount' ? 'subscription-form-error' : undefined
                        }
                        onChange={(e) => {
                          setForm((prev) => ({ ...prev, amount: e.target.value }));
                          clearFieldError('amount');
                        }}
                      />
                    </label>
                    <label className="subscriptions-field">
                      <span>{tf('subscriptions.form.currency', '币种')}</span>
                      <input
                        value={form.currency}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, currency: e.target.value.toUpperCase() }))
                        }
                        placeholder="CNY / USD / HKD"
                      />
                    </label>
                    <label className="subscriptions-field">
                      <span>{tf('subscriptions.form.cycle', '计费周期')}</span>
                      <select
                        value={form.billingCycle}
                        onChange={(e) => {
                          setForm((prev) => ({
                            ...prev,
                            billingCycle: e.target.value as SubscriptionBillingCycle
                          }));
                          clearFieldError('customCycleDays');
                        }}
                      >
                        <option value="monthly">{tf('subscriptions.cycle.monthly', '每月')}</option>
                        <option value="quarterly">
                          {tf('subscriptions.cycle.quarterly', '每季度')}
                        </option>
                        <option value="semiannual">
                          {tf('subscriptions.cycle.semiannual', '每半年')}
                        </option>
                        <option value="yearly">{tf('subscriptions.cycle.yearly', '每年')}</option>
                        <option value="custom">{tf('subscriptions.cycle.custom', '自定义')}</option>
                      </select>
                    </label>
                    {form.billingCycle === 'custom' ? (
                      <label className="subscriptions-field">
                        <span>{tf('subscriptions.form.customDays', '自定义天数')}</span>
                        <input
                          ref={customDaysFieldRef}
                          type="number"
                          min="1"
                          step="1"
                          value={form.customCycleDays}
                          aria-invalid={errorField === 'customCycleDays' || undefined}
                          aria-describedby={
                            errorField === 'customCycleDays' ? 'subscription-form-error' : undefined
                          }
                          onChange={(e) => {
                            setForm((prev) => ({ ...prev, customCycleDays: e.target.value }));
                            clearFieldError('customCycleDays');
                          }}
                        />
                      </label>
                    ) : null}
                  </div>
                </div>

                <div className="subscriptions-form-section subscriptions-form-full">
                  <div className="subscriptions-form-section-head">
                    <h4>{tf('subscriptions.form.billingTitle', '扣费与日期')}</h4>
                  </div>
                  <div className="subscriptions-form-grid">
                    <label className="subscriptions-field">
                      <span>{tf('subscriptions.form.account', '扣费账户')}</span>
                      <select
                        value={form.accountId}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, accountId: e.target.value }))
                        }
                      >
                        <option value="">{tf('subscriptions.form.accountNone', '未指定')}</option>
                        {accounts.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="subscriptions-field subscriptions-field-wide">
                      <span>{tf('subscriptions.form.provider', '所属平台 / 商户')}</span>
                      <input
                        value={form.provider}
                        onChange={(e) => setForm((prev) => ({ ...prev, provider: e.target.value }))}
                        placeholder={tf(
                          'subscriptions.form.providerPlaceholder',
                          '例如 Apple、腾讯视频、中国移动'
                        )}
                      />
                    </label>
                    <label className="subscriptions-field">
                      <span>{tf('subscriptions.form.renewalDate', '续费日')}</span>
                      <DatePicker
                        value={form.renewalDate}
                        onChange={(value) => handleDateFieldChange('renewalDate', value)}
                        ariaLabel={tf('subscriptions.form.renewalDate', '续费日')}
                      />
                    </label>
                    <label className="subscriptions-field">
                      <span>{tf('subscriptions.form.expireDate', '到期日')}</span>
                      <DatePicker
                        value={form.expireDate}
                        onChange={(value) => handleDateFieldChange('expireDate', value)}
                        ariaLabel={tf('subscriptions.form.expireDate', '到期日')}
                      />
                    </label>
                    {/*
                  两个日期都空时必须说清后果,而不是让用户以为「加了订阅就有提醒」:
                  订阅状态是拿 expireDate || renewalDate 算的,两个都空就永远是「正常」,
                  首页「未来与待办」也会跳过它(那里要求有日期才排期)。
                */}
                    {form.renewalDate || form.expireDate ? null : (
                      <p className="subscriptions-field-wide subscriptions-field-warning">
                        {tf(
                          'subscriptions.form.noDateWarning',
                          '没有日期就不会提醒:填上续费日或到期日,这条订阅才会出现在首页「未来与待办」。'
                        )}
                      </p>
                    )}
                    <label className="subscriptions-field">
                      <span>{tf('subscriptions.form.status', '状态')}</span>
                      <select
                        value={form.status}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            status: e.target.value as SubscriptionStatus
                          }))
                        }
                      >
                        <option value="active">{tf('subscriptions.status.active', '正常')}</option>
                        <option value="paused">
                          {tf('subscriptions.status.paused', '已暂停')}
                        </option>
                      </select>
                    </label>
                    <label className="subscriptions-checkbox subscriptions-field">
                      <input
                        type="checkbox"
                        checked={form.autoRenew}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, autoRenew: e.target.checked }))
                        }
                      />
                      <span>{tf('subscriptions.form.autoRenew', '自动续费')}</span>
                    </label>
                  </div>
                </div>

                <label className="subscriptions-field subscriptions-form-full">
                  <span>{tf('subscriptions.form.note', '备注')}</span>
                  <textarea
                    value={form.note}
                    onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
                    rows={4}
                    placeholder={tf(
                      'subscriptions.form.notePlaceholder',
                      '可记录套餐说明、会员权益、卡号尾号等'
                    )}
                  />
                </label>
                {error ? (
                  <p
                    id="subscription-form-error"
                    role="alert"
                    className="assistant-wb-issue error subscriptions-form-full"
                  >
                    {error}
                  </p>
                ) : null}
                <div className="subscriptions-actions subscriptions-form-full">
                  <button type="submit" className="primary">
                    {editingId
                      ? tf('subscriptions.form.saveEdit', '保存修改')
                      : tf('subscriptions.form.createTitle', '新增订阅')}
                  </button>
                  {editingId ? (
                    <button type="button" onClick={resetForm}>
                      {tf('subscriptions.form.cancelEdit', '取消编辑')}
                    </button>
                  ) : null}
                </div>
              </form>
              {saveNotice ? (
                <p className="subscriptions-notice" role="status">
                  {saveNotice}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        {generateNotice ? (
          <p className="subscriptions-notice vi-section" role="status">
            {generateNotice}
          </p>
        ) : null}

        <section className="subscriptions-list-panel vi-section">
          <div className="subscriptions-panel-head vi-section-head">
            <div className="vi-section-title">
              <h3>{tf('subscriptions.list.title', '订阅清单')}</h3>
              {/*
               * 状态药丸一改,清单就即时重排;这块常驻状态区把当前可见条数播报出来,
               * 筛选到 0 条时同样保持挂载并读成 0。
               */}
              <p role="status" aria-live="polite">
                {(visibleRows.length === 1
                  ? tf('subscriptions.list.visibleCountOne', '当前显示 {count} 条订阅')
                  : tf('subscriptions.list.visibleCount', '当前显示 {count} 条订阅')
                ).replace('{count}', String(visibleRows.length))}
              </p>
            </div>
            <button type="button" onClick={findCandidatesFromLedger}>
              {tf('subscriptions.candidates.find', '从账单里找没登记的订阅')}
            </button>
            {summary.total > 0 ? (
              <span className="metric-chip metric-chip-highlight">
                {tf('subscriptions.list.count', '已录入')}
                <strong>{summary.total}</strong>
              </span>
            ) : null}
          </div>

          {candidateList ? (
            <div className="subscriptions-notice" role="status">
              <div>
                <strong>
                  {tf('subscriptions.candidates.title', '账单里这几个像是订阅,还没登记:')}
                </strong>
                {candidateList.length === 0 ? (
                  <p>
                    {tf('subscriptions.candidates.empty', '没有找到像订阅、又还没登记的支出。')}
                  </p>
                ) : (
                  <ul>
                    {candidateList.map((candidate) => (
                      <li key={candidate.name}>
                        <span>
                          {candidate.name} ·{' '}
                          {tf('subscriptions.candidates.row', '近半年出现 {count} 次,平均 {amount}')
                            .replace('{count}', String(candidate.occurrences))
                            .replace('{amount}', `¥${candidate.averageAmount.toFixed(2)}`)}
                        </span>
                        <button type="button" onClick={() => addCandidate(candidate)}>
                          {tf('subscriptions.candidates.add', '加入订阅')}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCandidateList(null)}
                aria-label={tf('subscriptions.candidates.dismiss', '关闭')}
              >
                ×
              </button>
            </div>
          ) : null}
          {rows.length > 0 && visibleRows.length === 0 ? (
            <EmptyState
              title={tf('subscriptions.list.noMatchTitle', '这个状态暂时没有订阅')}
              description={tf(
                'subscriptions.list.noMatchDesc',
                '换一个状态筛选,或点「总数」看全部订阅。'
              )}
              icon="🔍"
              secondaryAction={{
                label: tf('subscriptions.list.showAll', '看全部订阅'),
                onClick: () => setStatusFilter('all')
              }}
            />
          ) : rows.length === 0 ? (
            <EmptyState
              title={tf('subscriptions.list.emptyTitle', '还没有订阅项目')}
              description={tf(
                'subscriptions.list.emptyDesc',
                '先添加第一个数字订阅、话费套餐或会员卡，后面就能统一看费用和到期情况。'
              )}
              icon="🧾"
              secondaryAction={
                demoAvailable
                  ? {
                      label: tf('subscriptions.list.loadDemo', '载入示例订阅'),
                      onClick: loadDemoSubscriptions
                    }
                  : undefined
              }
            />
          ) : (
            <div className="subscriptions-card-list">
              {visibleRows.map((item) => {
                const account = item.accountId
                  ? accounts.find((row) => row.id === item.accountId)
                  : null;
                const billingCycleText =
                  item.billingCycle === 'custom' && item.customCycleDays && item.customCycleDays > 0
                    ? tf('subscriptions.card.everyDays', '每 {days} 天').replace(
                        '{days}',
                        String(item.customCycleDays)
                      )
                    : labelOf(CYCLE_LABEL_ENTRIES, tf, item.billingCycle);
                // 到期日必须参与显示:状态徽章(normalizeSubscriptionStatus)与
                // 顶部告警列表都按「到期日优先」判断,只有主卡片原先按「续费日优先」,
                // 于是两个日期都填且到期日更早时,会出现「已到期」徽章旁边写着
                // 「续费 2026/12/15」这种自相矛盾的组合。两个日期都有时并列显示,
                // 既不矛盾也不丢信息;两者相同则只显示一次。
                const sameDates =
                  item.expireDate && item.renewalDate && item.expireDate === item.renewalDate;
                const expiryText = item.expireDate
                  ? tf('subscriptions.card.expireTag', '到期 {date}').replace(
                      '{date}',
                      formatDate(item.expireDate)
                    )
                  : '';
                const renewalText = item.renewalDate
                  ? `${tf(item.autoRenew ? 'subscriptions.card.renewTag' : 'subscriptions.card.remindTag', item.autoRenew ? '续费' : '提醒')} ${formatDate(item.renewalDate)}`
                  : '';
                const nextDateText = sameDates
                  ? renewalText || expiryText
                  : [expiryText, renewalText].filter(Boolean).join(' · ');

                return (
                  <article key={item.id} className="subscriptions-card">
                    <div className="subscriptions-card-head">
                      <div className="subscriptions-card-identity">
                        <SubscriptionBrandLogo
                          mark={resolveBrandMark(item.name, item.provider)}
                          fallback={
                            <span className="subscriptions-template-logo subscriptions-card-logo-fallback">
                              <SubscriptionTemplateLogo kind={kindLogoKind(item.kind)} />
                            </span>
                          }
                        />
                        <div className="subscriptions-card-title">
                          <h4>{item.name}</h4>
                          <p>
                            {item.provider
                              ? `${item.provider} · ${labelOf(KIND_LABEL_ENTRIES, tf, item.kind)}`
                              : labelOf(KIND_LABEL_ENTRIES, tf, item.kind)}
                          </p>
                        </div>
                      </div>
                      <div className="subscriptions-card-badges">
                        <span className={STATUS_CLASS[item.status]}>
                          {labelOf(STATUS_LABEL_ENTRIES, tf, item.status)}
                        </span>
                        {item.autoRenew ? (
                          <span className="badge">
                            {tf('subscriptions.card.autoBadge', '自动')}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div
                      className="subscriptions-card-summary"
                      role="group"
                      aria-label={tf('subscriptions.card.summaryAria', '订阅摘要')}
                    >
                      <span className="subscriptions-card-amount">
                        {formatMoneyByCurrency(item.amount, item.currency)}
                        <small>/ {billingCycleText}</small>
                      </span>
                      {nextDateText ? <span>{nextDateText}</span> : null}
                      {account ? <span>{account.name}</span> : null}
                    </div>

                    <div className="subscriptions-actions-inline">
                      <button
                        type="button"
                        className="primary"
                        onClick={() => handleGenerateTransaction(item)}
                      >
                        {tf('subscriptions.card.generateExpense', '生成支出')}
                      </button>
                      {/* 每张卡原来常显 4 个按钮(含红色的删除),20 条订阅就是 80 个按钮。
                          现在只留主操作「生成支出」,其余收进「更多」。 */}
                      <div
                        className="subscriptions-card-more"
                        ref={openActionsId === item.id ? actionsRootRef : undefined}
                      >
                        <button
                          type="button"
                          className={`subscriptions-more-toggle${openActionsId === item.id ? ' is-open' : ''}`}
                          aria-haspopup="menu"
                          aria-expanded={openActionsId === item.id}
                          aria-controls={
                            openActionsId === item.id
                              ? `subscription-actions-${item.id}`
                              : undefined
                          }
                          aria-label={tf('subscriptions.card.moreAria', '更多操作:{name}').replace(
                            '{name}',
                            String(item.name)
                          )}
                          onClick={() =>
                            setOpenActionsId((current) => (current === item.id ? null : item.id))
                          }
                        >
                          ⋯
                        </button>
                        {openActionsId === item.id ? (
                          <div
                            ref={actionsMenuRef}
                            id={`subscription-actions-${item.id}`}
                            className="subscriptions-more-menu"
                            role="menu"
                            aria-label={tf('subscriptions.card.moreMenuAria', '更多操作')}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenActionsId(null);
                                navigate(
                                  `/transactions?tags=${encodeURIComponent('订阅')}&note=${encodeURIComponent(item.name)}`
                                );
                              }}
                            >
                              {tf('subscriptions.card.viewExpense', '查看支出')}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenActionsId(null);
                                startEdit(item);
                              }}
                            >
                              {tf('subscriptions.card.edit', '编辑')}
                            </button>
                            <button
                              type="button"
                              className="danger"
                              role="menuitem"
                              onClick={() => {
                                setOpenActionsId(null);
                                setPendingDeleteId(item.id);
                              }}
                            >
                              {tf('subscriptions.card.delete', '删除')}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        title={tf('subscriptions.card.moveToTrash', '移入回收站')}
        description={
          pendingDeleteItem
            ? `确认将“${pendingDeleteItem.name}”移入回收站吗？后续仍可在回收站恢复或彻底删除。`
            : ''
        }
        confirmText={tf('subscriptions.card.moveToTrash', '移入回收站')}
        cancelText={tf('subscriptions.confirm.cancel', '取消')}
        onCancel={() => setPendingDeleteId(null)}
        onConfirm={() => {
          const target = pendingDeleteId
            ? subscriptions.find((item) => item.id === pendingDeleteId)
            : undefined;
          if (pendingDeleteId) removeSubscription(pendingDeleteId);
          setPendingDeleteId(null);
          if (editingId === pendingDeleteId) resetForm();
          if (target) {
            setDeleteToast({
              visible: true,
              message: fill(
                tf('subscriptions.card.movedToTrashToast', '“{{name}}”已移入回收站。'),
                { name: target.name }
              ),
              undo: { id: target.id, name: target.name }
            });
          }
        }}
      />
      <Toast
        visible={deleteToast.visible}
        message={deleteToast.message}
        focusOnShow
        duration={deleteToast.undo ? 6000 : 2400}
        actionLabel={deleteToast.undo ? tf('subscriptions.card.undo', '撤销') : undefined}
        onAction={deleteToast.undo ? handleUndoDelete : undefined}
        onClose={() => setDeleteToast((prev) => ({ ...prev, visible: false, undo: null }))}
      />
    </div>
  );
}
