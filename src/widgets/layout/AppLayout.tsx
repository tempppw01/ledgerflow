import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  Blocks,
  BadgeDollarSign,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  CircleHelp,
  CreditCard,
  DatabaseBackup,
  HandCoins,
  Info,
  Keyboard,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Newspaper,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ReceiptText,
  Search,
  Settings,
  TrendingUp,
  Trash,
  Trash2,
  WalletCards,
  X,
  ArrowLeftRight,
  History,
  type LucideIcon
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useTFallback } from '../../shared/lib/useTFallback';
import {
  ASSISTANT_MODE_CHANGED_EVENT,
  getAssistantModeSpark,
  getAssistantModeLabel,
  readAssistantModeFromSessionStorage
} from '../../features/assistant/shared/assistantMode';
import { ThemeSwitcher } from '../../features/theme-switcher/ThemeSwitcher';
import { LanguageSwitcher } from '../../features/language-switcher/LanguageSwitcher';
import { getDateLocale } from '../../shared/lib/i18nDate';
import { useAuth } from '../../features/auth/ui/authContext';
import { useDemoMode } from '../../features/auth/ui/demoMode';
import { useMenuKeyboard } from '../../shared/lib/useMenuKeyboard';
import { useDialogFocus } from '../../shared/lib/useDialogFocus';
import { resolvePageTitle, useDocumentTitle } from '../../shared/lib/documentTitle';
/*
 * 设置页按需加载:它只在「设置浮层」打开时才渲染,却因为静态 import 进了入口 chunk
 * (实测入口里有整个 SettingsPage 及其面板)。浮层由用户动作触发,晚一个 chunk 可以接受。
 */
const SettingsPage = lazy(() =>
  import('../../pages/settings/SettingsPage').then((module) => ({ default: module.SettingsPage }))
);
import { APP_LOGO_URL } from '../../shared/config/app';
import {
  CHEVRON_DOWN_ICON_URL,
  DEFAULT_ANIME_AVATAR_URL,
  SETTINGS_ICON_URL
} from '../../shared/config/brandAssets';
import { formatCurrency } from '../../shared/lib/format';
import {
  filterCountableTransactions,
  summarizeTransactions
} from '../../shared/lib/transactionMetrics';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { ScrollProgressBar } from './ScrollProgressBar';
import { NavIcon } from './NavIcon';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';
import { RouteLoadingSkeleton } from '../../shared/ui/RouteLoadingSkeleton';
import { resolveGlobalShortcut } from '../../shared/config/keyboardShortcuts';
import { CommandPalette } from './CommandPalette';
import { COMMAND_PALETTE_ROUTE_KEYWORDS, type CommandPaletteEntry } from './commandPaletteModel';

type NavItem = { label: string; to: string; icon: LucideIcon; end?: boolean };
const SIDEBAR_KEY = 'ledgerflow-sidebar-v1';

const SIDEBAR_COLLAPSED_WIDTH = 76;
const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 420;
/* 键盘调宽的步长:细调 16px,按住 Shift 粗调 48px。 */
const SIDEBAR_KEYBOARD_STEP = 16;
const SIDEBAR_KEYBOARD_COARSE_STEP = 48;

function readSidebar() {
  try {
    const settings = JSON.parse(localStorage.getItem(SIDEBAR_KEY) || '{}');
    if (Number.isFinite(settings.width)) {
      return {
        collapsed: settings.collapsed === true,
        width: Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, settings.width))
      };
    }
  } catch {
    // Storage is optional in private browsing.
  }
  return { collapsed: false, width: 232 };
}

function truncateMobileInsightText(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1)).trim()}…`;
}

export function AppLayout() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { isDemo, exitDemo, setNoticeHost } = useDemoMode();
  const tFallback = useCallback(
    (key: string, fallback: string) => {
      const translated = t(key);
      return translated === key ? fallback : translated;
    },
    [t]
  );
  const tf = useTFallback();
  const navigate = useNavigate();
  const location = useLocation();
  const [initialSidebar] = useState(readSidebar);
  const [collapsed, setCollapsed] = useState(initialSidebar.collapsed);
  const [sidebarWidth, setSidebarWidth] = useState(initialSidebar.width);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(SIDEBAR_KEY, JSON.stringify({ collapsed, width: sidebarWidth }));
      } catch {
        // The current session still retains the chosen layout.
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [collapsed, sidebarWidth]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsDialogOpen, setShortcutsDialogOpen] = useState(false);
  const [settingsOverlayOpen, setSettingsOverlayOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'memory' | 'skills' | undefined>();
  const settingsOverlayDialogRef = useRef<HTMLElement | null>(null);
  const mobileNavDrawerRef = useRef<HTMLElement | null>(null);
  // 设置浮层与移动端导航抽屉都是 aria-modal:焦点收进来、关闭后还给触发按钮。
  useDialogFocus(settingsOverlayOpen, settingsOverlayDialogRef, () =>
    setSettingsOverlayOpen(false)
  );
  useDialogFocus(mobileNavOpen, mobileNavDrawerRef, () => setMobileNavOpen(false));
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false
  );
  const [assistantWorkspaceMode, setAssistantWorkspaceMode] = useState(() =>
    readAssistantModeFromSessionStorage()
  );
  const assistantWorkspaceTitle = useMemo(
    () => getAssistantModeLabel(assistantWorkspaceMode, t),
    [assistantWorkspaceMode, t]
  );
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuListRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const hasTrash = useFinanceStore((state) =>
    Boolean(
      state.trashedTransactions.length ||
      state.trashedCategories.length ||
      state.trashedAccounts.length ||
      state.trashedSubscriptions.length
    )
  );

  const navSections = useMemo(() => {
    const sections: Array<{ title: string; items: NavItem[] }> = [
      {
        title: tFallback('nav.incomeExpense', '收支管理'),
        items: [
          {
            to: '/',
            label: tFallback('nav.dashboard', '财务概览'),
            icon: LayoutDashboard,
            end: true
          },
          {
            to: '/transactions',
            label: tFallback('nav.transactions', '交易流水'),
            icon: ReceiptText
          },
          {
            to: '/subscriptions',
            label: tFallback('nav.subscriptions', '订阅管理'),
            icon: CalendarDays
          },
          {
            to: '/financial-analysis',
            label: tFallback('nav.financialAnalysis', '财务分析'),
            icon: ChartNoAxesCombined
          }
        ]
      },
      {
        title: tFallback('nav.assetsDebt', '资产负债'),
        items: [
          {
            to: '/categories-accounts',
            label: tFallback('nav.categoriesAccounts', '账户与分类'),
            icon: WalletCards
          },
          {
            to: '/balance-changes',
            label: tFallback('nav.balanceChanges', '余额变动'),
            icon: History
          },
          { to: '/investments', label: tFallback('nav.investments', '投资理财'), icon: TrendingUp },
          {
            to: '/repayment-management',
            label: tFallback('nav.repayment', '还款管理'),
            icon: CreditCard
          }
        ]
      },
      {
        title: tFallback('nav.aiTools', 'AI 工具'),
        items: [
          { to: '/assistant', label: assistantWorkspaceTitle, icon: MessageSquareText },
          { to: '/smart-budget', label: tFallback('nav.smartBudget', '智能预算'), icon: HandCoins }
        ]
      },
      {
        title: tFallback('nav.toolsInfo', '工具资讯'),
        items: [
          { to: '/exchange', label: tFallback('nav.exchange', '汇率工具'), icon: ArrowLeftRight },
          {
            to: '/salary-tools',
            label: tFallback('nav.salaryTools', '工资工具'),
            icon: BadgeDollarSign
          },
          { to: '/finance', label: tFallback('nav.finance', '市场资讯'), icon: Newspaper }
        ]
      }
    ];
    return sections;
  }, [assistantWorkspaceTitle, tFallback]);

  const accountLinks: NavItem[] = [
    {
      to: '/database-settings',
      label: tFallback('nav.dbSettings', '备份设置'),
      icon: DatabaseBackup
    },
    {
      to: '/recycle-bin',
      label: tFallback('nav.recycleBin', '回收站'),
      icon: hasTrash ? Trash2 : Trash
    },
    { to: '/help', label: tFallback('nav.help', '帮助'), icon: CircleHelp },
    { to: '/about', label: tFallback('nav.about', '关于'), icon: Info }
  ].filter((item) => !isDemo || item.to !== '/database-settings');

  function renderNavIcon(item: NavItem, className: string) {
    return (
      <span className={className} aria-hidden="true">
        <item.icon size={18} strokeWidth={1.8} />
      </span>
    );
  }

  const isAssistantWorkspace = location.pathname.startsWith('/assistant');

  // WCAG 2.4.2(Page Titled,Level A):每个路由要有自己的文档标题。
  // 这里是唯一写入 document.title 的地方(原先 i18n 初始化里那次已删掉)。
  //
  // 助手工作区要额外把**当前工作区的名字**传进去:模式按标签页存在 sessionStorage 里,
  // 两个标签可以停在不同的工作区,而路由表里 /assistant 只有一个名字(「AI 助手」)——
  // 不传的话那两个标签会同名,恰好是这条准则要避免的。
  useDocumentTitle(location.pathname, isAssistantWorkspace ? assistantWorkspaceTitle : undefined);

  /*
   * 顶栏这个 h1 就是**当前页面的名字**,所以它和 document.title 走同一张路由表
   * (resolvePageTitle)。2026-11-28 之前这里按侧栏导航前缀自己猜,子路由会漂:
   * 「记一笔」(/transactions/new)与「编辑流水」(/transactions/:id)在顶栏都显示成
   * 「交易流水」,而 /settings 显示成页签名「账号设置」—— 文档标题一直是对的。
   */
  const currentWorkspaceTitle = useMemo(() => {
    // 助手工作区的名字跟着当前工作区变(AI 助手 / AI 信贷管家 / AI 投资助手),
    // 它是动态的,不在路由表里,所以单独走一条。
    if (isAssistantWorkspace) {
      return assistantWorkspaceTitle;
    }

    return resolvePageTitle(location.pathname, tFallback);
  }, [assistantWorkspaceTitle, isAssistantWorkspace, location.pathname, tFallback]);
  const isInvestmentsRoute = location.pathname.startsWith('/investments');

  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(navSections.map((section, index) => [section.title, index < 2]))
  );

  useEffect(() => {
    setExpandedSections((prev) => {
      return Object.fromEntries(
        navSections.map((section, index) => [
          section.title,
          section.items.some((item) => item.to === location.pathname) ||
            (prev[section.title] ?? index < 2)
        ])
      );
    });
  }, [navSections, location.pathname]);

  useEffect(() => {
    const syncAssistantWorkspaceMode = () => {
      const mode = readAssistantModeFromSessionStorage();
      setAssistantWorkspaceMode(mode);
    };

    syncAssistantWorkspaceMode();
    window.addEventListener(ASSISTANT_MODE_CHANGED_EVENT, syncAssistantWorkspaceMode);

    return () => {
      window.removeEventListener(ASSISTANT_MODE_CHANGED_EVENT, syncAssistantWorkspaceMode);
    };
  }, []);

  const draggingRef = useRef(false);
  const transactions = useFinanceStore((s) => s.transactions);

  const monthLabel = new Intl.DateTimeFormat(getDateLocale(i18n.language), {
    year: 'numeric',
    month: 'long'
  }).format(new Date());

  const todayLabel = new Intl.DateTimeFormat(getDateLocale(i18n.language), {
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

  const thisMonth = new Date();
  const monthTransactions = filterCountableTransactions(transactions).filter((item) => {
    const date = new Date(item.date);
    return (
      date.getMonth() === thisMonth.getMonth() && date.getFullYear() === thisMonth.getFullYear()
    );
  });
  const monthSummary = summarizeTransactions(monthTransactions);
  const monthIncome = monthSummary.incomeTotal;
  const monthExpense = monthSummary.expenseTotal;
  const monthBalance = monthSummary.netTotal;
  const monthTransactionCount = monthTransactions.length;
  const latestMonthTransaction = useMemo(
    () =>
      [...monthTransactions].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      )[0] ?? null,
    [monthTransactions]
  );
  const isEnglish = i18n.language === 'en';
  const mobileNavInsight = useMemo(() => {
    const defaultReviewTo = location.pathname.startsWith('/assistant')
      ? '/transactions?datePreset=thisMonth'
      : '/assistant';
    const defaultReviewAction = location.pathname.startsWith('/assistant')
      ? tf('navMobile.reviewMonth', '查看本月流水')
      : tf('navMobile.askAi', '去 AI 复盘');

    if (monthTransactionCount === 0) {
      return {
        tone: 'idle',
        icon: '🧾',
        eyebrow: tf('navMobile.thisMonth', '本月动态'),
        title: tf('navMobile.noRecordsYet', '本月还没有新流水'),
        description: tf(
          'navMobile.addOneFirst',
          '先补一笔真实支收，再回来追问或复盘，会比固定提示更有参考价值。'
        ),
        actionLabel: tf('navMobile.quickAddOne', '去补一笔'),
        to: '/transactions?quickAdd=1&entry=layout'
      };
    }

    if (monthBalance < 0) {
      return {
        tone: 'warning',
        icon: '⚠️',
        eyebrow: tf('navMobile.cashFlow', '资金提醒'),
        title: tf('navMobile.monthlyBalanceNegative', '本月结余 {{amount}}')
          .split('{{amount}}')
          .join(formatCurrency(monthBalance)),
        description: tf(
          monthTransactionCount === 1
            ? 'navMobile.warningDescriptionOne'
            : 'navMobile.warningDescription',
          '本月已记录 {{count}} 笔，当前已经偏紧，先看看预算或高频支出会更稳。'
        )
          .split('{{count}}')
          .join(String(monthTransactionCount)),
        actionLabel: tf('navMobile.openBudget', '去看预算'),
        to: '/smart-budget'
      };
    }

    if (monthIncome === 0 && monthExpense > 0) {
      return {
        tone: 'focus',
        icon: '💸',
        eyebrow: tf('navMobile.incomeGap', '记录提醒'),
        title: tf('navMobile.monthlyExpense', '本月支出 {{amount}}')
          .split('{{amount}}')
          .join(formatCurrency(monthExpense)),
        description: tf(
          'navMobile.incomeGapDescription',
          '支出已经开始累积，但收入侧还是空白，补齐之后月度结余会更准确。'
        ),
        actionLabel: tf('navMobile.continueBookkeeping', '继续记账'),
        to: '/transactions?quickAdd=1&entry=layout'
      };
    }

    const latestSummary = latestMonthTransaction?.note?.trim()
      ? truncateMobileInsightText(latestMonthTransaction.note.trim(), isEnglish ? 36 : 18)
      : latestMonthTransaction
        ? latestMonthTransaction.type === 'income'
          ? tf('navMobile.latestIncome', '最近一笔是收入记录')
          : latestMonthTransaction.type === 'repayment'
            ? tf('navMobile.latestRepayment', '最近一笔是还款记录')
            : tf('navMobile.latestExpense', '最近一笔是支出记录')
        : '';

    return {
      tone: 'positive',
      icon: '✨',
      eyebrow: tf('navMobile.latestUpdate', '最近更新'),
      title: tf(
        monthTransactionCount === 1 ? 'navMobile.monthlyRecordsOne' : 'navMobile.monthlyRecords',
        '本月已记录 {{count}} 笔'
      )
        .split('{{count}}')
        .join(String(monthTransactionCount)),
      description: latestSummary
        ? tf(
            'navMobile.positiveDescriptionWithSummary',
            '{{summary}}。继续补齐，或者让 AI 直接帮你做一轮复盘。'
          )
            .split('{{summary}}')
            .join(latestSummary)
        : tf(
            'navMobile.positiveDescriptionEmpty',
            '这个月已经有连续记录了，继续补齐，或者让 AI 帮你做一轮复盘。'
          ),
      actionLabel: defaultReviewAction,
      to: defaultReviewTo
    };
  }, [
    isEnglish,
    latestMonthTransaction,
    tf,
    location.pathname,
    monthBalance,
    monthExpense,
    monthIncome,
    monthTransactionCount
  ]);

  useEffect(() => {
    const onMouseMove = (event: MouseEvent) => {
      if (!draggingRef.current || collapsed) {
        return;
      }

      const nextWidth = Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, event.clientX));
      setSidebarWidth(nextWidth);
    };

    const onMouseUp = () => {
      draggingRef.current = false;
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [collapsed]);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;

      // Ctrl/⌘+K:命令面板。在输入框里也生效(搜索页边输边跳),但任何弹层/菜单打开时不叠加。
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        if (document.querySelector('[aria-modal="true"], [role="menu"]')) return;
        event.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }

      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isTypingTarget(event.target) ||
        document.querySelector('[aria-modal="true"], [role="menu"]')
      ) {
        return;
      }

      /*
       * 键位表在 shared/config/keyboardShortcuts.ts,不要在这里再加 if 分支 ——
       * 「?」打开的说明弹层和账号菜单入口都从同一张表生成。
       */
      // 标准键盘上 Shift+/ 的 event.key 就是 '?',但部分布局/合成事件仍报 '/' + shiftKey;
      // 两种都认,免得「? 打开快捷键说明」在那些环境下悄悄失效。
      const normalizedKey = event.key === '/' && event.shiftKey ? '?' : event.key;
      const shortcut = resolveGlobalShortcut(normalizedKey, { isDemo });
      if (!shortcut) return;
      event.preventDefault();
      if (shortcut.action === 'showShortcuts') {
        setShortcutsDialogOpen(true);
        return;
      }
      if (shortcut.to) {
        // 「/」的意图是搜索。已经在交易页时直接聚焦并全选关键词,保留现有筛选;
        // 从别的页面过来则带上 state,由交易页挂载后把焦点交给关键词输入框。
        if (shortcut.id === 'transactions' && location.pathname === '/transactions') {
          const keywordInput = document.getElementById('tx-filter-keyword');
          if (keywordInput instanceof HTMLInputElement) {
            keywordInput.focus();
            keywordInput.select();
          }
          return;
        }
        navigate(
          shortcut.to,
          shortcut.id === 'transactions' ? { state: { focusKeyword: true } } : undefined
        );
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDemo, navigate, location.pathname]);

  useEffect(() => {
    if (mobileNavOpen || settingsOverlayOpen || shortcutsDialogOpen || commandPaletteOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileNavOpen, settingsOverlayOpen, shortcutsDialogOpen, commandPaletteOpen]);

  useEffect(() => {
    setSettingsOverlayOpen(false);
    setAccountMenuOpen(false);
    setCommandPaletteOpen(false);
  }, [location.pathname]);

  /*
   * 路由切换后把焦点交回正文。
   * 不做这一步时,点完导航 activeElement 会变成 <body>(被点的链接卸载了):
   * 读屏用户听不到"已经换页了",键盘用户再按 Tab 又得从文档最顶部(跳转链接)
   * 重新走一遍,而不是接着看新页面的内容。
   * 首次挂载**不**抢焦点 —— 刚打开页面时焦点该留在地址栏/页面开头。
   *
   * 用"比较上一次路径"而不是"首渲染标志位":StrictMode 在开发环境下会把
   * effect 连跑两次,标志位只能挡住第一次,第二次照样把焦点抢走(实测踩到)。
   * 比较路径是幂等的,跑几次都不会多聚焦一次。
   */
  const lastFocusedPathRef = useRef(location.pathname);
  useEffect(() => {
    if (lastFocusedPathRef.current === location.pathname) {
      return;
    }
    lastFocusedPathRef.current = location.pathname;
    if (workspaceRef.current) workspaceRef.current.scrollTop = 0;
    // 「/」跳转时目标页会把焦点交给搜索框,这里不要再把焦点抢回正文。
    const focusRequested = Boolean(
      (location.state as { focusKeyword?: boolean } | null)?.focusKeyword
    );
    if (focusRequested) return;
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [location.pathname, location.state]);

  useEffect(() => {
    if (!accountMenuOpen) {
      return;
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen]);

  // role="menu" 的方向键导航 + 关闭后归还焦点。
  useMenuKeyboard(accountMenuOpen, accountMenuListRef, () => setAccountMenuOpen(false));

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 768px)');
    const onViewportChange = (event: MediaQueryListEvent) => {
      setIsMobileViewport(event.matches);
    };

    setIsMobileViewport(mediaQuery.matches);
    mediaQuery.addEventListener('change', onViewportChange);

    return () => {
      mediaQuery.removeEventListener('change', onViewportChange);
    };
  }, []);

  useEffect(() => {
    if (!settingsOverlayOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSettingsOverlayOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOverlayOpen]);

  const openSettingsOverlay = (tab?: 'memory' | 'skills') => {
    setSettingsTab(tab);
    setMobileNavOpen(false);
    setAccountMenuOpen(false);
    setSettingsOverlayOpen(true);
  };

  const closeSettingsOverlay = () => {
    setSettingsOverlayOpen(false);
  };

  const paletteShortcutLabel =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad|iPod/i.test(`${navigator.platform || ''} ${navigator.userAgent || ''}`)
      ? '⌘K'
      : 'Ctrl K';

  /*
   * 命令面板条目:顶部是快捷操作,下面是侧栏与账号菜单里的全部页面。
   * 每个页面带上所属分组做副标题,并补充路径、英文名与常见中文别称做检索词。
   */
  const commandPaletteEntries: CommandPaletteEntry[] = [
    {
      id: 'action-new-transaction',
      group: 'actions',
      label: tf('layout.palette.newTransaction', '记一笔'),
      subtitle: tf('layout.palette.newTransactionHint', '打开快速记账抽屉'),
      keywords: ['new', 'add', 'quick', 'transaction', 'jizhang', '记一笔', '记账', '快速记账'],
      icon: Plus,
      shortcut: 'N',
      action: 'newTransaction'
    },
    ...(!isDemo
      ? [
          {
            id: 'action-settings',
            group: 'actions' as const,
            label: tf('layout.palette.settings', '账号设置'),
            subtitle: tf('layout.palette.settingsHint', '个人资料、账户安全与偏好设置'),
            keywords: [
              'settings',
              'preferences',
              'account',
              'profile',
              'security',
              'shezhi',
              '设置',
              '账号',
              '偏好'
            ],
            icon: Settings,
            action: 'settings' as const
          }
        ]
      : []),
    {
      id: 'action-shortcuts',
      group: 'actions',
      label: tf('layout.palette.shortcutsAction', '键盘快捷键'),
      subtitle: tf('layout.palette.shortcutsActionHint', '查看全部快捷键'),
      keywords: ['shortcuts', 'keyboard', 'keys', 'kuaijiejian', '快捷键', '键盘'],
      icon: Keyboard,
      shortcut: '?',
      action: 'showShortcuts'
    },
    ...navSections.flatMap((section) =>
      section.items.map((item) => ({
        id: `page-${item.to}`,
        group: 'pages' as const,
        label: item.label,
        subtitle: section.title,
        keywords: [item.to, ...(COMMAND_PALETTE_ROUTE_KEYWORDS[item.to] ?? [])],
        icon: item.icon,
        to: item.to
      }))
    ),
    ...accountLinks.map((item) => ({
      id: `page-${item.to}`,
      group: 'pages' as const,
      label: item.label,
      subtitle: tf('layout.palette.more', '更多'),
      keywords: [item.to, ...(COMMAND_PALETTE_ROUTE_KEYWORDS[item.to] ?? [])],
      icon: item.icon,
      to: item.to
    })),
    {
      id: 'page-/global-memory',
      group: 'pages',
      label: tf('nav.globalMemory', '全局记忆'),
      subtitle: tf('nav.aiTools', 'AI 工具'),
      keywords: ['/global-memory', ...(COMMAND_PALETTE_ROUTE_KEYWORDS['/global-memory'] ?? [])],
      icon: Archive,
      to: '/global-memory'
    }
  ];

  return (
    <div
      className={`layout-shell ${collapsed ? 'sidebar-is-collapsed' : ''}`.trim()}
      style={{
        ['--sidebar-width' as string]: `${collapsed ? SIDEBAR_COLLAPSED_WIDTH : sidebarWidth}px`
      }}
    >
      {/* WCAG 2.4.1(跳过重复导航块,Level A):键盘用户 Tab 到的第一个元素就能跳过侧边导航,
          直达 <main>。平时视觉隐藏,聚焦时才出现(清单要求"聚焦时必须可见")。 */}
      <a className="skip-to-content" href="#main-content">
        {tFallback('a11y.skipToContent', '跳到主内容')}
      </a>
      <aside className={collapsed ? 'sidebar collapsed' : 'sidebar'}>
        <div className="sidebar-header">
          {!collapsed ? (
            <Link to="/" className="brand" title={tFallback('layout.brand', 'LedgerFlow')}>
              <img className="brand-logo" src={APP_LOGO_URL} alt="" />
              <span>{tFallback('layout.brand', 'LedgerFlow')}</span>
            </Link>
          ) : null}
          {/*
           * 侧栏头部原先还有一对 −/+ 按钮(收窄 / 加宽侧栏),2026-11-30 按用户反馈删掉了
           * —— 那两个按钮没有存在的必要,头部只留品牌名与「折叠侧边栏」。
           *
           * 宽度仍然可调:右缘那条手柄支持拖拽,也能 Tab 聚焦后用 ←/→(Shift 加大步长)、
           * Home/End 调到最窄/最宽。
           * ⚠ 代价:WCAG 2.5.7(拖拽移动,AA)要的是**单指、非拖拽**的入口,删掉按钮后
           * 这里只剩拖拽与键盘,重新落回「仍缺」。详见 docs/a11y-focus-and-contrast.md。
           */}
          <button
            type="button"
            className="icon-btn sidebar-collapse-btn"
            title={
              collapsed
                ? tFallback('layout.toggleSidebarExpand', '展开侧边栏')
                : tFallback('layout.toggleSidebarCollapse', '折叠侧边栏')
            }
            onClick={() => setCollapsed((v) => !v)}
            aria-label={
              collapsed
                ? tFallback('layout.toggleSidebarExpand', '展开侧边栏')
                : tFallback('layout.toggleSidebarCollapse', '折叠侧边栏')
            }
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>

        <nav className="sidebar-nav">
          {navSections.map((section, index) => {
            const itemsId = `sidebar-section-items-${index}`;
            return (
              <div key={section.title} className="sidebar-section">
                {collapsed ? null : (
                  <button
                    type="button"
                    className={`sidebar-section-toggle${expandedSections[section.title] ? ' is-expanded' : ''}`}
                    aria-expanded={expandedSections[section.title]}
                    aria-controls={expandedSections[section.title] ? itemsId : undefined}
                    onClick={() =>
                      setExpandedSections((prev) => ({
                        ...prev,
                        [section.title]: !prev[section.title]
                      }))
                    }
                  >
                    <span className="sidebar-section-title">{section.title}</span>
                    <span className="sidebar-section-chevron" aria-hidden="true">
                      <ChevronDown size={14} />
                    </span>
                  </button>
                )}
                {collapsed || expandedSections[section.title] ? (
                  <div id={collapsed ? undefined : itemsId} className="sidebar-section-items">
                    {section.items.map((item) => {
                      const link = (
                        <NavLink
                          key={`${section.title}-${item.label}`}
                          to={item.to}
                          end={item.end}
                          className={({ isActive }) =>
                            isActive
                              ? 'sidebar-link active motion-pill-btn'
                              : 'sidebar-link motion-pill-btn'
                          }
                          title={item.label}
                          aria-label={item.label}
                        >
                          {renderNavIcon(item, 'sidebar-link-icon')}
                          {collapsed ? null : (
                            <span className="sidebar-link-label">{item.label}</span>
                          )}
                        </NavLink>
                      );
                      if (collapsed || item.to !== '/transactions') return link;
                      const params = new URLSearchParams(
                        location.pathname === item.to ? location.search : ''
                      );
                      params.set('quickAdd', '1');
                      return (
                        <div key={item.to} className="sidebar-transactions">
                          {link}
                          <Link
                            className="sidebar-quick-add"
                            to={{ pathname: item.to, search: params.toString() }}
                            replace={location.pathname === item.to}
                            aria-label={tf('dashboard.ui.addTransaction', '记一笔')}
                            title={tf('dashboard.ui.addTransaction', '记一笔')}
                          >
                            <Plus size={15} aria-hidden="true" />
                          </Link>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>

        {!collapsed ? (
          /*
           * WCAG 2.5.7(拖拽移动,AA):侧栏宽度原来只能拖,键盘和只用单指的人改不了。
           * 按 ARIA Window Splitter 模式补一个等价入口:手柄本身可聚焦,
           * ←/→ 调宽(Shift 加大步长),Home/End 直接到最窄/最宽。
           * role=separator + aria-valuenow 让读屏能念出「当前 260,范围 220 到 420」。
           * 拖拽照旧可用,这里只是加了一条不依赖拖拽的路。
           */
          <div
            className="sidebar-resize-handle"
            onMouseDown={() => (draggingRef.current = true)}
            role="separator"
            aria-orientation="vertical"
            aria-label={tFallback('layout.sidebarResize', '调整侧边栏宽度')}
            aria-valuenow={sidebarWidth}
            aria-valuemin={SIDEBAR_MIN_WIDTH}
            aria-valuemax={SIDEBAR_MAX_WIDTH}
            tabIndex={0}
            onKeyDown={(event) => {
              const step = event.shiftKey ? SIDEBAR_KEYBOARD_COARSE_STEP : SIDEBAR_KEYBOARD_STEP;
              let next: number | null = null;
              if (event.key === 'ArrowLeft') next = sidebarWidth - step;
              else if (event.key === 'ArrowRight') next = sidebarWidth + step;
              else if (event.key === 'Home') next = SIDEBAR_MIN_WIDTH;
              else if (event.key === 'End') next = SIDEBAR_MAX_WIDTH;
              if (next === null) {
                return;
              }
              event.preventDefault();
              setSidebarWidth(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, next)));
            }}
          />
        ) : null}
      </aside>

      <div className="workspace" ref={workspaceRef}>
        <ScrollProgressBar targetRef={workspaceRef} />
        <header className="workspace-topbar">
          <div className="topbar-left">
            {isMobileViewport ? (
              <button
                type="button"
                className="icon-btn mobile-nav-toggle"
                onClick={() => setMobileNavOpen(true)}
                aria-label={tFallback('layout.openDrawer', '打开功能抽屉')}
              >
                <Menu size={21} aria-hidden="true" />
              </button>
            ) : null}
            {collapsed && !isMobileViewport ? (
              <div className="topbar-brand-copy compact">
                <img className="brand-logo compact" src={APP_LOGO_URL} alt="" />
                {/* 品牌名不是标题:页面标题是右边那个 h1。这里原来也写成 h1,
                    侧栏一折叠就变成两个 h1(WCAG 2.4.6 要求每页一个主标题)。 */}
                <span className="topbar-brand-name">{tFallback('layout.brand', 'LedgerFlow')}</span>
              </div>
            ) : null}
            <div className="workspace-topbar-title" title={currentWorkspaceTitle}>
              {location.pathname.startsWith('/assistant') ? (
                <span
                  className="workspace-title-spark"
                  key={assistantWorkspaceMode}
                  aria-hidden="true"
                >
                  {getAssistantModeSpark(assistantWorkspaceMode)}
                </span>
              ) : null}
              {/* 顶栏这个标题就是当前页面的名字,所以它是文档里唯一的 <h1>;
                  正文各区块的 h2/h3 是它的下级。样式在 global.css 里拉回原样。
                  id 给下面 <main> 的 aria-labelledby 用:焦点落到 main 时会念出页面名。 */}
              <h1 id="workspace-title">{currentWorkspaceTitle}</h1>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="topbar-palette-trigger"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label={tf('layout.palette.open', '搜索或跳转')}
              title={tf('layout.palette.openTitle', '搜索或跳转（Ctrl / ⌘ + K）')}
              aria-keyshortcuts="Control+K Meta+K"
            >
              <Search size={16} aria-hidden="true" />
              <span className="topbar-palette-label">
                {tf('layout.palette.open', '搜索或跳转')}
              </span>
              <kbd className="topbar-palette-kbd" aria-hidden="true">
                {paletteShortcutLabel}
              </kbd>
            </button>
            {location.pathname !== '/' && !location.pathname.startsWith('/transactions') ? (
              <button
                type="button"
                className="primary workspace-add"
                onClick={() => navigate('/transactions?quickAdd=1')}
                aria-label={tf('dashboard.ui.addTransaction', '记一笔')}
                title={tf('dashboard.ui.addTransaction', '记一笔')}
              >
                <Plus size={15} aria-hidden="true" />
                <span>{tf('dashboard.ui.addTransaction', '记一笔')}</span>
              </button>
            ) : null}
            <div className="topbar-account" ref={accountMenuRef}>
              <button
                type="button"
                className={`topbar-account-trigger motion-pill-btn ${accountMenuOpen ? 'active' : ''}`.trim()}
                onClick={() => setAccountMenuOpen((open) => !open)}
                aria-haspopup="menu"
                aria-controls={accountMenuOpen ? 'topbar-account-menu' : undefined}
                aria-expanded={accountMenuOpen}
                aria-label={isDemo ? tf('demo.label', '演示模式') : user.displayName || user.email}
              >
                <span className="topbar-account-avatar" aria-hidden="true">
                  <NavIcon
                    src={DEFAULT_ANIME_AVATAR_URL}
                    fallback={(user.displayName || user.email).slice(0, 1)}
                  />
                </span>
                <span
                  className="topbar-account-name"
                  title={isDemo ? tf('demo.label', '演示模式') : user.email}
                >
                  {isDemo ? tf('demo.label', '演示模式') : user.displayName}
                </span>
                <img
                  className={`topbar-account-chevron ${accountMenuOpen ? 'is-open' : ''}`.trim()}
                  src={CHEVRON_DOWN_ICON_URL}
                  alt=""
                  aria-hidden="true"
                />
              </button>

              {accountMenuOpen ? (
                <div
                  ref={accountMenuListRef}
                  id="topbar-account-menu"
                  className="topbar-account-menu"
                  role="menu"
                  aria-label={tFallback('layout.accountMenuAria', '账号菜单')}
                >
                  <div className="topbar-account-menu-head">
                    <span className="topbar-account-menu-avatar" aria-hidden="true">
                      <NavIcon
                        src={DEFAULT_ANIME_AVATAR_URL}
                        fallback={(user.displayName || user.email).slice(0, 1)}
                      />
                    </span>
                    <div className="topbar-account-menu-identity">
                      <small>{tFallback('layout.currentAccount', '当前账号')}</small>
                      <strong>{isDemo ? tf('demo.label', '演示模式') : user.displayName}</strong>
                      <span>
                        {isDemo ? tf('demo.notSignedIn', '未登录 · 数据仅在本页有效') : user.email}
                      </span>
                    </div>
                  </div>
                  <div className="topbar-account-menu-divider" />
                  {accountLinks.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      role="menuitem"
                      className="topbar-account-menu-item"
                      onClick={() => setAccountMenuOpen(false)}
                    >
                      {renderNavIcon(item, 'topbar-account-menu-symbol')}
                      <span className="topbar-account-menu-item-copy">
                        <strong>{item.label}</strong>
                      </span>
                    </NavLink>
                  ))}
                  <button
                    type="button"
                    className="topbar-account-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setShortcutsDialogOpen(true);
                    }}
                  >
                    <span className="topbar-account-menu-symbol" aria-hidden="true">
                      <Keyboard size={18} />
                    </span>
                    <span className="topbar-account-menu-item-copy">
                      <strong>{tf('layout.shortcuts.openMenuItem', '键盘快捷键')}</strong>
                      <small>{tf('layout.shortcuts.openMenuHint', '按 ? 随时打开')}</small>
                    </span>
                  </button>
                  <div className="topbar-account-menu-divider is-compact" />
                  {(
                    [
                      ['memory', Archive, tFallback('nav.globalMemory', '全局记忆')],
                      ['skills', Blocks, tFallback('skills.title', '助手技能')]
                    ] as const
                  ).map(([key, Icon, label]) => (
                    <button
                      type="button"
                      className="topbar-account-menu-item"
                      role="menuitem"
                      key={key}
                      onClick={() => openSettingsOverlay(key)}
                    >
                      <span className="topbar-account-menu-symbol" aria-hidden="true">
                        <Icon size={18} />
                      </span>
                      <span className="topbar-account-menu-item-copy">
                        <strong>{label}</strong>
                      </span>
                    </button>
                  ))}
                  {!isDemo ? (
                    <>
                      <button
                        type="button"
                        className="topbar-account-menu-item"
                        role="menuitem"
                        onClick={() => openSettingsOverlay()}
                      >
                        <span className="topbar-account-menu-item-icon" aria-hidden="true">
                          <img src={SETTINGS_ICON_URL} alt="" />
                        </span>
                        <span className="topbar-account-menu-item-copy">
                          <strong>{tFallback('layout.accountSettings', '账号设置')}</strong>
                          <small>
                            {tFallback('layout.accountSettingsHint', '个人资料与账户安全')}
                          </small>
                        </span>
                        <img
                          className="topbar-account-menu-item-chevron"
                          src={CHEVRON_DOWN_ICON_URL}
                          alt=""
                          aria-hidden="true"
                        />
                      </button>
                      <div className="topbar-account-menu-divider is-compact" />
                      <button
                        type="button"
                        className="topbar-account-menu-item is-danger"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          void logout();
                        }}
                      >
                        <span className="topbar-account-menu-symbol" aria-hidden="true">
                          <svg viewBox="0 0 24 24" focusable="false">
                            <path d="M10 7V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2v-2" />
                            <path d="M3 12h11" />
                            <path d="m7 8-4 4 4 4" />
                          </svg>
                        </span>
                        <span className="topbar-account-menu-item-copy">
                          <strong>{tFallback('layout.logout', '退出登录')}</strong>
                        </span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="topbar-account-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        exitDemo();
                      }}
                    >
                      <span className="topbar-account-menu-item-copy">
                        <strong>{tf('demo.signIn', '登录以使用你的账本')}</strong>
                        <small>{tf('demo.signInHint', '演示数据不会带入账号')}</small>
                      </span>
                    </button>
                  )}
                </div>
              ) : null}
            </div>
            <LanguageSwitcher />
            <ThemeSwitcher />
          </div>
        </header>

        <main
          id="main-content"
          // 用顶栏标题当名字:焦点落到 main(跳转链接、或换页后自动聚焦)时,
          // 读屏会念出「交易流水, main」,而不是干巴巴一个 "main"。
          aria-labelledby="workspace-title"
          // tabIndex=-1 让跳转链接真的能把焦点移进来(只加 id 的话焦点留在原地,
          // 键盘用户按 Enter 后 Tab 还会从导航继续走)。-1 不进入 Tab 序列,符合要求。
          tabIndex={-1}
          className={isInvestmentsRoute ? 'content content-investments' : 'content'}
        >
          {isDemo ? <div className="workspace-notice" ref={setNoticeHost} /> : null}
          <Suspense fallback={<RouteLoadingSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      {settingsOverlayOpen ? (
        <div className="settings-overlay" role="presentation" onClick={closeSettingsOverlay}>
          <section
            ref={settingsOverlayDialogRef}
            className="settings-overlay-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={tf('nav.settings', '设置')}
            onClick={(event) => event.stopPropagation()}
          >
            <Suspense fallback={null}>
              <SettingsPage
                variant="overlay"
                initialWorkspace={settingsTab}
                onClose={closeSettingsOverlay}
              />
            </Suspense>
          </section>
        </div>
      ) : null}

      {mobileNavOpen ? (
        <div
          className="mobile-nav-overlay"
          role="presentation"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            ref={mobileNavDrawerRef}
            className="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={tf('layout.drawerAria', '功能抽屉')}
            onClick={(e) => e.stopPropagation()}
          >
            <header className="mobile-nav-header mobile-nav-profile">
              <div className="mobile-nav-profile-copy">
                <img
                  className="mobile-nav-profile-mark"
                  src={DEFAULT_ANIME_AVATAR_URL}
                  alt=""
                  aria-hidden="true"
                />
                <div>
                  <p className="mobile-nav-name">
                    {isDemo ? tf('demo.label', '演示模式') : user.displayName}
                  </p>
                  <p className="mobile-nav-subtitle">
                    {tf('layout.drawerSubtitle', '{{today}} · 让今天的账目保持清晰')
                      .split('{{today}}')
                      .join(todayLabel)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setMobileNavOpen(false)}
                aria-label={tf('layout.closeDrawer', '关闭功能抽屉')}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </header>

            <section className="mobile-nav-summary-card">
              <h3>{monthLabel}</h3>
              <p>
                {tf('layout.monthlyBalance', '结余 {{amount}}')
                  .split('{{amount}}')
                  .join(formatCurrency(monthBalance))}
              </p>
              <p>
                {tf('layout.monthlyIncomeExpense', '收入 {{income}} · 支出 {{expense}}')
                  .split('{{income}}')
                  .join(formatCurrency(monthIncome))
                  .split('{{expense}}')
                  .join(formatCurrency(monthExpense))}
              </p>
            </section>

            <section className={`mobile-nav-insight-card is-${mobileNavInsight.tone}`}>
              <div className="mobile-nav-insight-head">
                <span className="mobile-nav-insight-icon" aria-hidden="true">
                  {mobileNavInsight.icon}
                </span>
                <div className="mobile-nav-insight-copy">
                  <small>{mobileNavInsight.eyebrow}</small>
                  <strong>{mobileNavInsight.title}</strong>
                  <p>{mobileNavInsight.description}</p>
                </div>
              </div>
              <Link
                to={mobileNavInsight.to}
                className="mobile-nav-insight-link motion-pill-btn"
                onClick={() => setMobileNavOpen(false)}
              >
                {mobileNavInsight.actionLabel}
              </Link>
            </section>

            {navSections.map((group) => (
              <section key={group.title} className="mobile-nav-grid-card">
                <h3>{group.title}</h3>
                <div className="mobile-nav-grid">
                  {group.items.map((item) => (
                    <NavLink
                      key={`${group.title}-${item.label}`}
                      to={item.to}
                      end={item.end}
                      className="mobile-nav-grid-item motion-pill-btn"
                      onClick={() => setMobileNavOpen(false)}
                    >
                      {renderNavIcon(item, 'mobile-nav-grid-icon')}
                      <strong>{item.label}</strong>
                    </NavLink>
                  ))}
                </div>
              </section>
            ))}
          </aside>
        </div>
      ) : null}

      <KeyboardShortcutsDialog
        open={shortcutsDialogOpen}
        isDemo={Boolean(isDemo)}
        onClose={() => setShortcutsDialogOpen(false)}
      />

      <CommandPalette
        open={commandPaletteOpen}
        entries={commandPaletteEntries}
        onClose={() => setCommandPaletteOpen(false)}
        onSelect={(entry) => {
          setCommandPaletteOpen(false);
          if (entry.to) {
            navigate(entry.to);
            return;
          }
          if (entry.action === 'newTransaction') {
            navigate('/transactions?quickAdd=1&entry=palette');
            return;
          }
          if (entry.action === 'settings') {
            openSettingsOverlay();
            return;
          }
          if (entry.action === 'showShortcuts') {
            setShortcutsDialogOpen(true);
          }
        }}
      />
    </div>
  );
}
