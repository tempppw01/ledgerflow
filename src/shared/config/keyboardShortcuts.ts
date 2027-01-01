/**
 * 全站单键快捷键的唯一清单。
 *
 * 同一份数据同时驱动三处:
 *  - AppLayout 的键盘事件分发(按哪个键跳哪里);
 *  - 快捷键说明弹层(「?」打开的列表);
 *  - 「账号菜单」里的入口文案。
 * 以前这些键只存在于 AppLayout 的 if 分支里,界面上没有任何地方写得出来。
 */
export interface GlobalShortcut {
  id:
    | 'newTransaction'
    | 'smartBudget'
    | 'assistant'
    | 'home'
    | 'transactions'
    | 'help'
    | 'databaseSettings'
    | 'showShortcuts';
  /** 显示用键帽,与 event.key 比较时不区分大小写。 */
  key: string;
  /** i18n key,位于 layout.shortcuts.* 下。 */
  labelKey: string;
  /** 中文兜底文案,i18n 缺键时仍可读。 */
  defaultLabel: string;
  /** 跳转目标;与 action 二选一。 */
  to?: string;
  action?: 'showShortcuts';
  /** 演示模式下不提供(没有真实的备份设置页)。 */
  demoHidden?: boolean;
}

/**
 * 组合键快捷键的展示条目:与单键快捷键共用同一张「快捷键说明」列表,
 * 但不参与 resolveGlobalShortcut 的单键匹配(由 AppLayout 单独处理 Ctrl/⌘+K)。
 */
export interface ShortcutGuideItem {
  id: string;
  key: string;
  labelKey: string;
  defaultLabel: string;
}

export const PALETTE_SHORTCUT: ShortcutGuideItem = {
  id: 'commandPalette',
  key: 'Ctrl / ⌘ + K',
  labelKey: 'layout.palette.open',
  defaultLabel: '搜索或跳转'
};

export const GLOBAL_SHORTCUTS: readonly GlobalShortcut[] = [
  {
    id: 'newTransaction',
    key: 'N',
    labelKey: 'layout.shortcuts.newTransaction',
    defaultLabel: '记一笔',
    to: '/transactions?quickAdd=1&entry=layout'
  },
  {
    id: 'smartBudget',
    key: 'B',
    labelKey: 'layout.shortcuts.smartBudget',
    defaultLabel: '智能预算',
    to: '/smart-budget'
  },
  {
    id: 'assistant',
    key: 'A',
    labelKey: 'layout.shortcuts.assistant',
    defaultLabel: 'AI 助手',
    to: '/assistant'
  },
  {
    id: 'home',
    key: 'G',
    labelKey: 'layout.shortcuts.home',
    defaultLabel: '财务概览',
    to: '/'
  },
  {
    id: 'transactions',
    key: '/',
    labelKey: 'layout.shortcuts.transactions',
    defaultLabel: '搜索交易',
    to: '/transactions'
  },
  {
    id: 'help',
    key: 'H',
    labelKey: 'layout.shortcuts.help',
    defaultLabel: '使用指南',
    to: '/help'
  },
  {
    id: 'databaseSettings',
    key: 'D',
    labelKey: 'layout.shortcuts.databaseSettings',
    defaultLabel: '备份设置',
    to: '/database-settings',
    demoHidden: true
  },
  {
    id: 'showShortcuts',
    key: '?',
    labelKey: 'layout.shortcuts.showShortcuts',
    defaultLabel: '打开本快捷键说明',
    action: 'showShortcuts'
  }
];

/**
 * 把一个 `event.key` 解析成快捷键。只做纯映射,不读 DOM ——
 * 「焦点在输入框里不触发」由调用方(AppLayout)判断。
 */
export function resolveGlobalShortcut(
  key: string,
  options: { isDemo: boolean }
): GlobalShortcut | null {
  if (key.length !== 1) return null;
  const normalized = key.toLowerCase();
  const shortcut = GLOBAL_SHORTCUTS.find((item) => item.key.toLowerCase() === normalized);
  if (!shortcut) return null;
  if (shortcut.demoHidden && options.isDemo) return null;
  return shortcut;
}

/** 说明弹层里实际展示的条目:演示模式隐藏「备份设置」。 */
export function listVisibleShortcuts(options: { isDemo: boolean }): GlobalShortcut[] {
  return GLOBAL_SHORTCUTS.filter((item) => !(item.demoHidden && options.isDemo));
}

/** 快捷键说明(帮助页与「?」弹层)展示的完整列表:组合键在前,单键在后。 */
export function listGuideShortcuts(options: { isDemo: boolean }): ShortcutGuideItem[] {
  return [PALETTE_SHORTCUT, ...listVisibleShortcuts(options)];
}
