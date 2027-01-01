import { describe, expect, it } from 'vitest';
import {
  COMMAND_PALETTE_ROUTE_KEYWORDS,
  filterCommandPaletteEntries,
  type CommandPaletteEntry
} from './commandPaletteModel';

const entries: CommandPaletteEntry[] = [
  {
    id: 'action-new',
    group: 'actions',
    label: '记一笔',
    subtitle: '打开快速记账抽屉',
    keywords: ['new', 'quick', 'transaction']
  },
  {
    id: 'page-budget',
    group: 'pages',
    label: '智能预算',
    subtitle: 'AI 工具',
    keywords: ['/smart-budget', 'budget', '预算']
  },
  {
    id: 'page-transactions',
    group: 'pages',
    label: '交易流水',
    subtitle: '收支管理',
    keywords: ['/transactions', 'transactions', '账单']
  }
];

describe('命令面板搜索', () => {
  it('空查询与纯空白返回全部条目并保持原顺序', () => {
    expect(filterCommandPaletteEntries(entries, '').map((entry) => entry.id)).toEqual([
      'action-new',
      'page-budget',
      'page-transactions'
    ]);
    expect(filterCommandPaletteEntries(entries, '   ')).toHaveLength(3);
  });

  it('按标题匹配且忽略大小写', () => {
    expect(filterCommandPaletteEntries(entries, '预算').map((entry) => entry.id)).toEqual([
      'page-budget'
    ]);
    expect(filterCommandPaletteEntries(entries, 'SMART-BUDGET').map((entry) => entry.id)).toEqual([
      'page-budget'
    ]);
  });

  it('也能按副标题和关键词命中,多个词需要同时命中', () => {
    expect(filterCommandPaletteEntries(entries, '收支').map((entry) => entry.id)).toEqual([
      'page-transactions'
    ]);
    expect(filterCommandPaletteEntries(entries, '流水 账单').map((entry) => entry.id)).toEqual([
      'page-transactions'
    ]);
    expect(filterCommandPaletteEntries(entries, '流水 预算')).toEqual([]);
    expect(filterCommandPaletteEntries(entries, '  new  ').map((entry) => entry.id)).toEqual([
      'action-new'
    ]);
  });

  it('没有匹配项时返回空数组', () => {
    expect(filterCommandPaletteEntries(entries, '不存在的页面')).toEqual([]);
  });
});

describe('命令面板路由检索词', () => {
  it('每个路由的检索词都非空,并且覆盖了核心页面的英文别名', () => {
    for (const [route, keywords] of Object.entries(COMMAND_PALETTE_ROUTE_KEYWORDS)) {
      expect(keywords.length, route).toBeGreaterThan(0);
    }
    // 路径本身由 AppLayout 在组装条目时补进 keywords,这里只校验人工维护的别名。
    expect(COMMAND_PALETTE_ROUTE_KEYWORDS['/smart-budget']).toEqual(
      expect.arrayContaining(['budget', '预算'])
    );
    expect(COMMAND_PALETTE_ROUTE_KEYWORDS['/transactions']).toEqual(
      expect.arrayContaining(['transactions', '账单'])
    );
  });

  it('核心页面支持拼音检索', () => {
    expect(COMMAND_PALETTE_ROUTE_KEYWORDS['/smart-budget']).toContain('yusuan');
    expect(COMMAND_PALETTE_ROUTE_KEYWORDS['/transactions']).toContain('liushui');
    expect(COMMAND_PALETTE_ROUTE_KEYWORDS['/investments']).toContain('touzi');
    expect(COMMAND_PALETTE_ROUTE_KEYWORDS['/help']).toContain('bangzhu');
  });
});
