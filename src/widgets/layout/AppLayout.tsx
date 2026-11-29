import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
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
  ARCHIVE_ICON_URL,
  BADGE_DOLLAR_SIGN_ICON_URL,
  BRAIN_ICON_URL,
  CALENDAR_ICON_URL,
  CARD_SD_ICON_URL,
  CHAT_ICON_URL,
  CHEVRON_DOWN_ICON_URL,
  CHEVRONS_LEFT_RIGHT_ICON_URL,
  CHEVRONS_RIGHT_LEFT_ICON_URL,
  CREDIT_CARDS_ICON_URL,
  DASHBOARD_ICON_URL,
  DATA_INPUT_ILLUSTRATION_URL,
  DATABASE_ICON_URL,
  DEFAULT_ANIME_AVATAR_URL,
  GLOBE_ICON_URL,
  INFO_ICON_URL,
  INVESTMENTS_ICON_URL,
  QUESTION_ICON_URL,
  SCALE_ICON_URL,
  SETTINGS_ICON_URL,
  TRASH_2_ICON_URL,
  TRASH_ICON_URL,
  WALLET_CARDS_ICON_URL
} from '../../shared/config/brandAssets';
import { formatCurrency } from '../../shared/lib/format';
import {
  filterCountableTransactions,
  summarizeTransactions
} from '../../shared/lib/transactionMetrics';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { NavIcon } from './NavIcon';
import { ScrollProgressBar } from './ScrollProgressBar';

type NavItem = {
  label: string;
  icon: string;
  iconSrc?: string;
  to?: string;
  end?: boolean;
  disabled?: boolean;
};

type QuickEntry = {
  label: string;
  icon: string;
  iconSrc?: string;
  to: string;
  end?: boolean;
};

const SIDEBAR_COLLAPSED_WIDTH = 76;
const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 420;
/* 键盘调宽的步长:细调 16px,按住 Shift 粗调 48px。 */
const SIDEBAR_KEYBOARD_STEP = 16;
const SIDEBAR_KEYBOARD_COARSE_STEP = 48;

function truncateMobileInsightText(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1)).trim()}…`;
}

function renderNavIcon(item: { icon: string; iconSrc?: string }, className: string) {
  if (item.iconSrc) {
    return (
      <span className={`${className} nav-icon-frame`} aria-hidden="true">
        {/* 图标文件在 CDN 上,失败时退回这一项自带的字形 —— 不能只留一个空框 */}
        <NavIcon src={item.iconSrc} fallback={item.icon} />
      </span>
    );
  }

  return <span className={className}>{item.icon}</span>;
}

export function AppLayout() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { isDemo, exitDemo } = useDemoMode();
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
  const [collapsed, setCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [settingsOverlayOpen, setSettingsOverlayOpen] = useState(false);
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
  const recycleBinItemCount = useFinanceStore(
    (state) =>
      state.trashedTransactions.length +
      state.trashedCategories.length +
      state.trashedAccounts.length +
      state.trashedSubscriptions.length
  );
  const recycleBinIconUrl = recycleBinItemCount > 0 ? TRASH_2_ICON_URL : TRASH_ICON_URL;
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuListRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);

  const navSections: Array<{ title: string; items: NavItem[] }> = useMemo(() => {
    const sections: Array<{ title: string; items: NavItem[] }> = [
      {
        /*
         * 组名不能和组内第一项同名:助手项的名字是**动态**的(getAssistantModeLabel),
         * 默认模式下正好也叫「AI 助手」—— 实测渲染出来就是"AI 助手"标题下面再来一个"AI 助手"。
         * 这组三项(助手 / 智能预算 / 全局记忆)的共同点是"AI 工具",组名用类别,项名留给具体的助手。
         */
        title: tFallback('nav.aiTools', 'AI 工具'),
        items: [
          {
            to: '/assistant',
            label: getAssistantModeLabel(assistantWorkspaceMode, t),
            icon: '🤖',
            iconSrc: CHAT_ICON_URL
          },
          {
            to: '/smart-budget',
            label: tFallback('nav.smartBudget', '智能预算'),
            icon: '🧠',
            iconSrc: BRAIN_ICON_URL
          },
          {
            to: '/global-memory',
            label: tFallback('nav.globalMemory', '全局记忆'),
            icon: '🗃️',
            iconSrc: ARCHIVE_ICON_URL
          }
        ]
      },
      {
        title: tFallback('nav.incomeExpense', '收支管理'),
        items: [
          {
            to: '/transactions',
            label: tFallback('nav.transactions', '交易流水'),
            icon: '📋',
            iconSrc: DATA_INPUT_ILLUSTRATION_URL
          },
          {
            to: '/',
            label: tFallback('nav.dashboard', '数据概览'),
            icon: '📊',
            iconSrc: DASHBOARD_ICON_URL,
            end: true
          },
          {
            to: '/financial-analysis',
            label: tFallback('nav.financialAnalysis', '财务分析'),
            icon: '🧠',
            iconSrc: SCALE_ICON_URL
          }
        ]
      },
      {
        title: tFallback('nav.assetsDebt', '资产负债'),
        items: [
          {
            to: '/categories-accounts',
            label: tFallback('nav.categoriesAccounts', '账户与分类'),
            icon: '🗂️',
            iconSrc: WALLET_CARDS_ICON_URL
          },
          {
            to: '/balance-changes',
            label: tFallback('nav.balanceChanges', '余额明细'),
            icon: '📚',
            iconSrc: CARD_SD_ICON_URL
          },
          {
            to: '/investments',
            label: tFallback('nav.investments', '投资理财'),
            icon: '📈',
            iconSrc: INVESTMENTS_ICON_URL
          },
          {
            to: '/subscriptions',
            label: tFallback('nav.subscriptions', '订阅管理'),
            icon: '🧾',
            iconSrc: CALENDAR_ICON_URL
          },
          {
            to: '/repayment-management',
            label: tFallback('nav.repayment', '还款管理'),
            icon: '💳',
            iconSrc: CREDIT_CARDS_ICON_URL
          }
        ]
      },
      {
        title: tFallback('nav.toolsInfo', '工具资讯'),
        items: [
          {
            to: '/help',
            label: tFallback('nav.help', '帮助'),
            icon: '❓',
            iconSrc: QUESTION_ICON_URL
          },
          {
            to: '/database-settings',
            label: tFallback('nav.dbSettings', '备份设置'),
            icon: '🗄️',
            iconSrc: DATABASE_ICON_URL
          },
          {
            to: '/recycle-bin',
            label: tFallback('nav.recycleBin', '回收站'),
            icon: '🗑️',
            iconSrc: recycleBinIconUrl
          },
          {
            to: '/exchange',
            label: tFallback('nav.exchange', '汇率工具'),
            icon: '💱',
            iconSrc: GLOBE_ICON_URL
          },
          {
            to: '/salary-tools',
            label: tFallback('nav.salaryTools', '工资工具'),
            icon: '💼',
            iconSrc: BADGE_DOLLAR_SIGN_ICON_URL
          },
          {
            to: '/finance',
            label: tFallback('nav.finance', '市场资讯'),
            icon: '📰',
            iconSrc: GLOBE_ICON_URL
          },
          {
            to: '/about',
            label: tFallback('nav.about', '关于'),
            icon: 'ℹ️',
            iconSrc: INFO_ICON_URL
          }
        ]
      }
    ];

    /*
     * 演示模式没有数据库,「备份设置」那一页在演示态只是一句说明,侧栏里留着它
     * 只会让人点进去发现是空的。入口藏掉,说明交给常驻角标和那个页面本身。
     */
    return isDemo
      ? sections.map((section) => ({
          ...section,
          items: section.items.filter((item) => item.to !== '/database-settings')
        }))
      : sections;
  }, [assistantWorkspaceMode, isDemo, recycleBinIconUrl, t, tFallback]);

  const mobileQuickGroups: Array<{ title: string; items: QuickEntry[] }> = useMemo(() => {
    const groups: Array<{ title: string; items: QuickEntry[] }> = [
      {
        title: tFallback('nav.commonFeatures', '常用功能'),
        items: [
          {
            label: getAssistantModeLabel(assistantWorkspaceMode, t),
            icon: '🤖',
            iconSrc: CHAT_ICON_URL,
            to: '/assistant'
          },
          {
            label: tFallback('nav.financialAnalysis', '财务分析'),
            icon: '🧠',
            iconSrc: SCALE_ICON_URL,
            to: '/financial-analysis'
          },
          {
            label: tFallback('nav.subscriptions', '订阅管理'),
            icon: '🧾',
            iconSrc: CALENDAR_ICON_URL,
            to: '/subscriptions'
          },
          {
            label: tFallback('nav.transactions', '交易流水'),
            icon: '📋',
            iconSrc: DATA_INPUT_ILLUSTRATION_URL,
            to: '/transactions'
          },
          {
            label: tFallback('nav.dashboard', '数据概览'),
            icon: '📊',
            iconSrc: DASHBOARD_ICON_URL,
            to: '/',
            end: true
          },
          {
            label: tFallback('nav.categoriesAccounts', '账户与分类'),
            icon: '🗂️',
            iconSrc: WALLET_CARDS_ICON_URL,
            to: '/categories-accounts'
          },
          {
            label: tFallback('nav.balanceChanges', '余额明细'),
            icon: '📚',
            iconSrc: CARD_SD_ICON_URL,
            to: '/balance-changes'
          },
          {
            label: tFallback('nav.investments', '投资理财'),
            icon: '📈',
            iconSrc: INVESTMENTS_ICON_URL,
            to: '/investments'
          },
          {
            label: tFallback('nav.smartBudget', '智能预算'),
            icon: '🧠',
            iconSrc: BRAIN_ICON_URL,
            to: '/smart-budget'
          },
          {
            label: tFallback('nav.globalMemory', '全局记忆'),
            icon: '🗃️',
            iconSrc: ARCHIVE_ICON_URL,
            to: '/global-memory'
          },
          {
            label: tFallback('nav.repayment', '还款管理'),
            icon: '💳',
            iconSrc: CREDIT_CARDS_ICON_URL,
            to: '/repayment-management'
          },
          {
            label: tFallback('nav.salaryTools', '工资工具'),
            icon: '💼',
            iconSrc: BADGE_DOLLAR_SIGN_ICON_URL,
            to: '/salary-tools'
          },
          {
            label: tFallback('nav.finance', '市场资讯'),
            icon: '📰',
            iconSrc: GLOBE_ICON_URL,
            to: '/finance'
          },
          {
            label: tFallback('nav.exchange', '汇率工具'),
            icon: '💱',
            iconSrc: GLOBE_ICON_URL,
            to: '/exchange'
          }
        ]
      },
      {
        title: tFallback('nav.systemFeatures', '系统功能'),
        items: [
          {
            label: tFallback('nav.help', '帮助'),
            icon: '❓',
            iconSrc: QUESTION_ICON_URL,
            to: '/help'
          },
          {
            label: tFallback('nav.dbSettings', '备份设置'),
            icon: '🗄️',
            iconSrc: DATABASE_ICON_URL,
            to: '/database-settings'
          },
          {
            label: tFallback('nav.recycleBin', '回收站'),
            icon: '🗑️',
            iconSrc: recycleBinIconUrl,
            to: '/recycle-bin'
          },
          {
            label: tFallback('nav.about', '关于'),
            icon: 'ℹ️',
            iconSrc: INFO_ICON_URL,
            to: '/about'
          }
        ]
      }
    ];

    return isDemo
      ? groups.map((group) => ({
          ...group,
          items: group.items.filter((item) => item.to !== '/database-settings')
        }))
      : groups;
  }, [assistantWorkspaceMode, isDemo, recycleBinIconUrl, t, tFallback]);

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
    Object.fromEntries(navSections.map((section) => [section.title, true]))
  );

  useEffect(() => {
    setExpandedSections((prev) => {
      const next = Object.fromEntries(navSections.map((section) => [section.title, true]));
      for (const section of navSections) {
        if (prev[section.title] !== undefined) {
          next[section.title] = prev[section.title];
        }
      }
      return next;
    });
  }, [navSections]);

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

  const monthLabel = new Intl.DateTimeFormat(i18n.language === 'en' ? 'en-US' : 'zh-CN', {
    year: 'numeric',
    month: 'long'
  }).format(new Date());

  const todayLabel = new Intl.DateTimeFormat(i18n.language === 'en' ? 'en-US' : 'zh-CN', {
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
      return tag === 'input' || tag === 'textarea' || target.isContentEditable;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) {
        return;
      }

      if (event.key === 'N' || event.key === 'n') {
        event.preventDefault();
        navigate('/transactions?quickAdd=1&entry=layout');
      }

      if (event.key === 'B' || event.key === 'b') {
        event.preventDefault();
        navigate('/smart-budget');
      }

      if (event.key === 'A' || event.key === 'a') {
        event.preventDefault();
        navigate('/assistant');
      }

      if (event.key === 'G' || event.key === 'g') {
        event.preventDefault();
        navigate('/');
      }

      if (event.key === 'H' || event.key === 'h') {
        event.preventDefault();
        navigate('/help');
      }

      if (!isDemo && (event.key === 'D' || event.key === 'd')) {
        event.preventDefault();
        navigate('/database-settings');
      }

      if (event.key === '/') {
        event.preventDefault();
        navigate('/transactions');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDemo, navigate]);

  useEffect(() => {
    if (mobileNavOpen || settingsOverlayOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileNavOpen, settingsOverlayOpen]);

  useEffect(() => {
    setSettingsOverlayOpen(false);
    setAccountMenuOpen(false);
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
    document.getElementById('main-content')?.focus();
  }, [location.pathname]);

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

  const openSettingsOverlay = () => {
    setMobileNavOpen(false);
    setAccountMenuOpen(false);
    setSettingsOverlayOpen(true);
  };

  const closeSettingsOverlay = () => {
    setSettingsOverlayOpen(false);
  };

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
           * WCAG 2.5.7(拖拽移动,AA):侧栏宽度原来只有拖拽和方向键改得了。
           * 方向键解决的是 2.1.1,2.5.7 要的是**单指、非拖拽**的入口。
           *
           * 放在侧栏头部而不是那条 8px 的手柄上:手柄贴在侧栏右缘、浮在正文之上,
           * 往它上面塞 24×24 的按钮会盖住正文;头部本来就有品牌名和折叠按钮,
           * 是天然的落脚处。
           */}
          {!collapsed ? (
            <span
              className="sidebar-width-actions"
              role="group"
              aria-label={tFallback('layout.sidebarWidthGroup', '侧栏宽度')}
            >
              <button
                type="button"
                className="sidebar-width-btn"
                aria-label={tFallback('layout.sidebarNarrow', '收窄侧栏')}
                disabled={sidebarWidth <= SIDEBAR_MIN_WIDTH}
                onClick={() =>
                  setSidebarWidth(Math.max(SIDEBAR_MIN_WIDTH, sidebarWidth - SIDEBAR_KEYBOARD_STEP))
                }
              >
                −
              </button>
              <button
                type="button"
                className="sidebar-width-btn"
                aria-label={tFallback('layout.sidebarWiden', '加宽侧栏')}
                disabled={sidebarWidth >= SIDEBAR_MAX_WIDTH}
                onClick={() =>
                  setSidebarWidth(Math.min(SIDEBAR_MAX_WIDTH, sidebarWidth + SIDEBAR_KEYBOARD_STEP))
                }
              >
                ＋
              </button>
            </span>
          ) : null}
          <button
            type="button"
            className="icon-btn sidebar-collapse-btn"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={
              collapsed
                ? tFallback('layout.toggleSidebarExpand', '展开侧边栏')
                : tFallback('layout.toggleSidebarCollapse', '折叠侧边栏')
            }
          >
            <img
              className="sidebar-collapse-icon"
              src={collapsed ? CHEVRONS_LEFT_RIGHT_ICON_URL : CHEVRONS_RIGHT_LEFT_ICON_URL}
              alt=""
              aria-hidden="true"
            />
          </button>
        </div>

        <nav className="sidebar-nav">
          {navSections.map((section) => (
            <div key={section.title} className="sidebar-section">
              {collapsed ? null : (
                <button
                  type="button"
                  className={`sidebar-section-toggle${expandedSections[section.title] ? ' is-expanded' : ''}`}
                  aria-expanded={expandedSections[section.title]}
                  onClick={() =>
                    setExpandedSections((prev) => ({
                      ...prev,
                      [section.title]: !prev[section.title]
                    }))
                  }
                >
                  <span className="sidebar-section-title">{section.title}</span>
                  <span className="sidebar-section-chevron" aria-hidden="true">
                    <svg viewBox="0 0 16 16" focusable="false">
                      <path d="m4 6 4 4 4-4" />
                    </svg>
                  </span>
                </button>
              )}
              {(collapsed || expandedSections[section.title]) &&
                section.items.map((item) => {
                  if (!item.to || item.disabled) {
                    return (
                      <div
                        key={`${section.title}-${item.label}`}
                        className="sidebar-link disabled"
                        title={item.label}
                      >
                        {renderNavIcon(item, 'sidebar-link-icon')}
                        {collapsed ? null : (
                          <span className="sidebar-link-label">{item.label}</span>
                        )}
                      </div>
                    );
                  }

                  return (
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
                    >
                      {renderNavIcon(item, 'sidebar-link-icon')}
                      {collapsed ? null : <span className="sidebar-link-label">{item.label}</span>}
                    </NavLink>
                  );
                })}
            </div>
          ))}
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
                <img
                  className="sidebar-collapse-icon"
                  src={CHEVRONS_LEFT_RIGHT_ICON_URL}
                  alt=""
                  aria-hidden="true"
                />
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
            <div className="topbar-account" ref={accountMenuRef}>
              <button
                type="button"
                className={`topbar-account-trigger motion-pill-btn ${accountMenuOpen ? 'active' : ''}`.trim()}
                onClick={() => setAccountMenuOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
              >
                <span className="topbar-account-avatar" aria-hidden="true">
                  <img src={DEFAULT_ANIME_AVATAR_URL} alt="" />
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
                  className="topbar-account-menu"
                  role="menu"
                  aria-label={tFallback('layout.accountMenuAria', '账号菜单')}
                >
                  <div className="topbar-account-menu-head">
                    <span className="topbar-account-menu-avatar" aria-hidden="true">
                      <img src={DEFAULT_ANIME_AVATAR_URL} alt="" />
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
                  {!isDemo ? (
                    <>
                      <button
                        type="button"
                        className="topbar-account-menu-item"
                        role="menuitem"
                        onClick={openSettingsOverlay}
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
          <Outlet />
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
              <SettingsPage variant="overlay" onClose={closeSettingsOverlay} />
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
                ✕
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

            {mobileQuickGroups.map((group) => (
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
    </div>
  );
}
