import type { LucideIcon } from 'lucide-react';

/**
 * 命令面板(Ctrl/⌘+K)的数据模型与搜索。
 *
 * 只做纯数据逻辑,不碰 DOM —— 键盘选择、焦点、渲染都在 CommandPalette.tsx 里,
 * 这样过滤规则可以直接单测。
 */
export type CommandPaletteAction = 'newTransaction' | 'settings' | 'showShortcuts';

export interface CommandPaletteEntry {
  id: string;
  group: 'actions' | 'pages';
  label: string;
  /** 副标题:页面所属分组 / 操作说明。 */
  subtitle?: string;
  /** 额外交付检索的关键词(路径、英文别名、常见中文别名)。 */
  keywords?: string[];
  icon?: LucideIcon;
  /** 行尾键帽提示,例如 N / ?。 */
  shortcut?: string;
  /** 跳转目标;与 action 二选一。 */
  to?: string;
  action?: CommandPaletteAction;
}

/**
 * 按空白分词,每个词都要命中(标题 / 副标题 / 关键词,忽略大小写与首尾空格)。
 * 空查询返回全部条目。
 */
export function filterCommandPaletteEntries(
  entries: readonly CommandPaletteEntry[],
  query: string
): CommandPaletteEntry[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...entries];
  return entries.filter((entry) => {
    const haystack = [entry.label, entry.subtitle ?? '', ...(entry.keywords ?? [])]
      .join(' ')
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

/** 各路由的额外检索词:路径、英文名、常见中文别称,方便不记得页面全名时也能搜到。 */
export const COMMAND_PALETTE_ROUTE_KEYWORDS: Record<string, string[]> = {
  '/': ['home', 'dashboard', 'overview', 'homepage', 'shouye', '概览', '首页', '总览'],
  '/transactions': [
    'transactions',
    'records',
    'bills',
    'ledger',
    'liushui',
    'zhangdan',
    '流水',
    '账单',
    '记录'
  ],
  '/subscriptions': ['subscriptions', 'recurring', 'renewals', 'dingyue', '订阅', '续费', '会员'],
  '/financial-analysis': [
    'analysis',
    'reports',
    'charts',
    'statistics',
    'fenxi',
    '分析',
    '报表',
    '图表'
  ],
  '/categories-accounts': [
    'accounts',
    'categories',
    'tags',
    'wallets',
    'zhanghu',
    'fenlei',
    '账户',
    '分类',
    '标签',
    '银行卡'
  ],
  '/balance-changes': ['balance', 'changes', 'history', 'yuebiandong', '余额', '变动', '明细'],
  '/investments': [
    'investments',
    'stocks',
    'funds',
    'portfolio',
    'touzi',
    'licai',
    '投资',
    '理财',
    '股票',
    '基金'
  ],
  '/repayment-management': [
    'repayment',
    'debt',
    'credit',
    'loans',
    'huankuan',
    'fuzhai',
    '还款',
    '负债',
    '借贷',
    '信用卡'
  ],
  '/assistant': ['assistant', 'ai', 'chat', 'copilot', 'zhushou', '助手', '对话', '问答'],
  '/smart-budget': ['budget', 'budgeting', 'plan', 'yusuan', '预算', '智能预算', '月度预算'],
  '/exchange': ['exchange', 'currency', 'fx', 'rates', 'huilv', '汇率', '货币', '换算'],
  '/salary-tools': ['salary', 'tax', 'payroll', 'gongzi', 'geshui', '工资', '个税', '薪资', '税后'],
  '/finance': ['finance', 'news', 'market', 'headlines', 'zixun', '资讯', '市场', '新闻', '快讯'],
  '/database-settings': [
    'backup',
    'database',
    'sync',
    'webdav',
    'restore',
    'beifen',
    'shujuku',
    '备份',
    '数据库',
    '同步',
    '恢复'
  ],
  '/recycle-bin': [
    'trash',
    'recycle',
    'deleted',
    'restore',
    'huishouzhan',
    '回收站',
    '删除',
    '恢复'
  ],
  '/help': ['help', 'guide', 'faq', 'docs', 'bangzhu', '帮助', '指南', '说明'],
  '/about': ['about', 'version', 'releases', 'changelog', 'guanyu', '关于', '版本', '更新'],
  '/global-memory': ['memory', 'memories', 'recall', 'jiyi', '记忆', '全局记忆']
};
