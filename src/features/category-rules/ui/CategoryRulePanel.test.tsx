import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TransactionItem } from '../../../entities/transaction/types';
import type { CategoryLearningRule } from '../../../shared/lib/categoryLearning';
import { downloadCategoryRulesFile } from '../../../shared/lib/categoryRulesTransfer';
import { useFinanceStore } from '../../../shared/store/useFinanceStore';
import { CategoryRulePanel } from './CategoryRulePanel';

vi.mock('../../../shared/lib/categoryRulesTransfer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../shared/lib/categoryRulesTransfer')>();
  return { ...actual, downloadCategoryRulesFile: vi.fn() };
});

function rule(overrides: Partial<CategoryLearningRule> = {}): CategoryLearningRule {
  return {
    id: 'rule-1',
    token: '永辉超市',
    type: 'expense',
    categoryId: 'cat-food',
    hitCount: 2,
    createdAt: '2026-11-01T00:00:00.000Z',
    lastAppliedAt: '2026-11-01T00:00:00.000Z',
    ...overrides
  };
}

function backfillTx(overrides: Partial<TransactionItem> = {}): TransactionItem {
  return {
    id: 'tx-1',
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'acc-cash',
    amount: 50,
    date: '2026-11-01',
    note: '永辉超市日用品',
    tags: [],
    status: 'completed',
    adjustmentKind: 'normal',
    ...overrides
  };
}

function reset(rules: CategoryLearningRule[] = [], transactions: TransactionItem[] = []) {
  localStorage.clear();
  useFinanceStore.setState({
    hasHydrated: true,
    transactions,
    trashedTransactions: [],
    accounts: [],
    trashedAccounts: [],
    balanceChangeEntries: [],
    subscriptions: [],
    trashedSubscriptions: [],
    categories: [
      { id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 },
      { id: 'cat-shopping', name: '购物', kind: 'expense', sortOrder: 2 },
      { id: 'cat-salary', name: '工资', kind: 'income', sortOrder: 3 }
    ],
    trashedCategories: [],
    categoryLearningRules: rules,
    categoryLearningEvents: []
  });
}

describe('CategoryRulePanel', () => {
  beforeEach(() => {
    vi.mocked(downloadCategoryRulesFile).mockClear();
    reset();
  });

  it('可以手动添加规则,关键词按同一套规则归一化', () => {
    render(<CategoryRulePanel />);

    expect(
      screen.getByText('还没有规则。在交易里修改分类会自动学习，也可以在上方手动添加。')
    ).toBeTruthy();
    expect(screen.getByText('0 条规则 · 0 条启用')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('关键词 / 商户名'), {
      target: { value: '永辉超市(大朗店)' }
    });
    fireEvent.change(screen.getByLabelText('目标分类'), {
      target: { value: 'cat-shopping' }
    });
    fireEvent.change(screen.getByLabelText('排除词'), {
      target: { value: '停车，单车' }
    });
    fireEvent.change(screen.getByLabelText('优先级'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('金额下限'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('金额上限'), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: '添加规则' }));

    expect(screen.getByText('已保存规则“永辉超市”')).toBeTruthy();
    const saved = useFinanceStore.getState().categoryLearningRules;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      token: '永辉超市',
      categoryId: 'cat-shopping',
      excludeTokens: ['停车', '单车'],
      priority: 4,
      minAmount: 20,
      maxAmount: 200,
      source: 'manual',
      enabled: true
    });
    expect(screen.getByText('1 条规则 · 1 条启用')).toBeTruthy();
    expect(screen.getByText('手动')).toBeTruthy();
  });

  it('规则金额区间参与试算,缺少金额时不命中', () => {
    reset([
      rule({
        id: 'r-amount',
        token: '永辉超市',
        categoryId: 'cat-shopping',
        minAmount: 100,
        maxAmount: 200
      })
    ]);
    render(<CategoryRulePanel />);

    fireEvent.change(screen.getByLabelText('试算备注'), {
      target: { value: '永辉超市日用品' }
    });
    expect(screen.getByText('未命中任何规则，导入时将继续使用关键词推断或默认分类。')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('金额（可选）'), { target: { value: '150' } });
    expect(screen.getByText('命中规则“永辉超市”')).toBeTruthy();
    expect(screen.getByText('金额条件：100 – 200')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('金额（可选）'), { target: { value: '250' } });
    expect(screen.getByText('未命中任何规则，导入时将继续使用关键词推断或默认分类。')).toBeTruthy();
  });

  it('试算按具体度优先,并显示被排除规则的原因', () => {
    reset([
      rule({
        id: 'r-generic',
        token: '美团',
        categoryId: 'cat-food',
        priority: 5,
        excludeTokens: ['单车'],
        hitCount: 3
      }),
      rule({
        id: 'r-specific',
        token: '美团单车',
        categoryId: 'cat-shopping',
        hitCount: 1
      })
    ]);
    render(<CategoryRulePanel />);

    fireEvent.change(screen.getByLabelText('试算备注'), {
      target: { value: '美团单车月卡' }
    });

    const preview = screen
      .getByText('命中规则“美团单车”')
      .closest('.category-rules-preview-result');
    expect(preview?.textContent).toContain('归类到 购物');
    expect(preview?.textContent).toContain('置信度 55% · 优先级 0 · 关键词具体度 4');
    expect(screen.getByText('已排除规则“美团”：包含排除词 单车')).toBeTruthy();
  });

  it('列表支持停用、改分类、改优先级、排除词失焦保存与删除', () => {
    reset([rule({ hitCount: 2, enabled: true })]);
    render(<CategoryRulePanel />);

    fireEvent.click(screen.getByLabelText('启用或停用规则 永辉超市'));
    expect(useFinanceStore.getState().categoryLearningRules[0].enabled).toBe(false);
    expect(screen.getByText('已停用')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('修改规则 永辉超市 的目标分类'), {
      target: { value: 'cat-shopping' }
    });
    expect(useFinanceStore.getState().categoryLearningRules[0]).toMatchObject({
      categoryId: 'cat-shopping',
      hitCount: 1
    });

    fireEvent.change(screen.getByLabelText('设置规则 永辉超市 的优先级'), {
      target: { value: '7' }
    });
    expect(useFinanceStore.getState().categoryLearningRules[0].priority).toBe(7);

    const excludeInput = screen.getByLabelText('设置规则 永辉超市 的排除词');
    fireEvent.change(excludeInput, { target: { value: '停车，单车' } });
    fireEvent.blur(excludeInput);
    expect(useFinanceStore.getState().categoryLearningRules[0].excludeTokens).toEqual([
      '停车',
      '单车'
    ]);

    fireEvent.click(screen.getByLabelText('删除规则 永辉超市'));
    expect(useFinanceStore.getState().categoryLearningRules).toHaveLength(0);
    expect(
      screen.getByText('还没有规则。在交易里修改分类会自动学习，也可以在上方手动添加。')
    ).toBeTruthy();
  });

  it('无效关键词给出提示且不写入,未命中时说明将回退关键词推断', () => {
    render(<CategoryRulePanel />);

    fireEvent.change(screen.getByLabelText('关键词 / 商户名'), {
      target: { value: '12345' }
    });
    fireEvent.click(screen.getByRole('button', { name: '添加规则' }));
    expect(screen.getByText(/关键词无效/)).toBeTruthy();
    expect(useFinanceStore.getState().categoryLearningRules).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('关键词 / 商户名'), {
      target: { value: '永辉超市' }
    });
    fireEvent.change(screen.getByLabelText('金额下限'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('金额上限'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: '添加规则' }));
    expect(screen.getByText(/金额范围无效/)).toBeTruthy();
    expect(useFinanceStore.getState().categoryLearningRules).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('试算备注'), {
      target: { value: '某不知名小店' }
    });
    expect(screen.getByText('未命中任何规则，导入时将继续使用关键词推断或默认分类。')).toBeTruthy();
  });

  it('预览并确认按规则回填现有交易分类,不改退款行也不新增规则', () => {
    reset(
      [rule({ id: 'rule-1', token: '永辉超市', categoryId: 'cat-shopping' })],
      [
        backfillTx({ id: 'tx-change' }),
        backfillTx({ id: 'tx-same', categoryId: 'cat-shopping', note: '永辉超市已归类' }),
        backfillTx({
          id: 'tx-refund',
          refundOfTransactionId: 'tx-change',
          adjustmentKind: 'refund',
          note: '退款：永辉超市'
        })
      ]
    );
    render(<CategoryRulePanel />);

    fireEvent.click(screen.getByRole('button', { name: '预览重分类（1 笔）' }));
    expect(
      screen.getByText('将更正 1 笔交易；已跳过 1 笔（退款/冲正或目标分类不可用）。')
    ).toBeTruthy();
    expect(screen.getByText('餐饮 → 购物')).toBeTruthy();
    expect(screen.getByText('规则“永辉超市”')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '确认应用 1 笔' }));

    const state = useFinanceStore.getState();
    expect(state.transactions.find((item) => item.id === 'tx-change')?.categoryId).toBe(
      'cat-shopping'
    );
    expect(state.transactions.find((item) => item.id === 'tx-refund')?.categoryId).toBe('cat-food');
    expect(state.categoryLearningRules).toHaveLength(1);
    expect(state.categoryLearningEvents).toHaveLength(0);
    expect(state.categoryLearningRules[0].appliedCount).toBe(1);
    expect(screen.getByText('已按规则更新 1 笔交易的分类。')).toBeTruthy();
    expect(screen.getByText('已应用 ×1')).toBeTruthy();
    expect(screen.getByText('当前没有需要按规则更正的交易。')).toBeTruthy();
  });

  it('支持搜索与启停筛选,并可撤销删除恢复完整规则', () => {
    reset([
      rule({
        id: 'rule-1',
        token: '永辉超市',
        categoryId: 'cat-food',
        hitCount: 3,
        appliedCount: 2
      }),
      rule({
        id: 'rule-2',
        token: '美团',
        categoryId: 'cat-shopping',
        enabled: false
      })
    ]);
    render(<CategoryRulePanel />);

    const search = screen.getByLabelText('搜索规则');
    fireEvent.change(search, { target: { value: '美团' } });
    expect(screen.queryByLabelText('启用或停用规则 永辉超市')).toBeNull();
    expect(screen.getByLabelText('启用或停用规则 美团')).toBeTruthy();

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('按启停状态筛选'), {
      target: { value: 'disabled' }
    });
    expect(screen.queryByLabelText('启用或停用规则 永辉超市')).toBeNull();
    expect(screen.getByLabelText('启用或停用规则 美团')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('按启停状态筛选'), {
      target: { value: 'all' }
    });
    fireEvent.click(screen.getByLabelText('删除规则 永辉超市'));
    expect(useFinanceStore.getState().categoryLearningRules.map((item) => item.id)).toEqual([
      'rule-2'
    ]);
    expect(screen.getByText('已删除规则“永辉超市”。')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(
      useFinanceStore.getState().categoryLearningRules.find((item) => item.id === 'rule-1')
    ).toMatchObject({
      token: '永辉超市',
      categoryId: 'cat-food',
      hitCount: 3,
      appliedCount: 2
    });
    expect(screen.getByText('已恢复规则“永辉超市”。')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('搜索规则'), { target: { value: '不存在' } });
    expect(screen.getByText('没有符合筛选条件的规则。')).toBeTruthy();
  });

  it('删除后重新添加同关键词规则时,旧的撤销入口失效且不覆盖新规则', () => {
    reset([rule({ id: 'rule-old', token: '永辉超市', categoryId: 'cat-food', hitCount: 5 })]);
    render(<CategoryRulePanel />);

    fireEvent.click(screen.getByLabelText('删除规则 永辉超市'));
    expect(screen.getByRole('button', { name: '撤销' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('关键词 / 商户名'), {
      target: { value: '永辉超市' }
    });
    fireEvent.change(screen.getByLabelText('目标分类'), {
      target: { value: 'cat-shopping' }
    });
    fireEvent.click(screen.getByRole('button', { name: '添加规则' }));

    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull();
    const current = useFinanceStore.getState().categoryLearningRules;
    expect(current).toHaveLength(1);
    expect(current[0]).toMatchObject({
      token: '永辉超市',
      categoryId: 'cat-shopping',
      source: 'manual',
      hitCount: 0
    });
    expect(current[0].id).not.toBe('rule-old');
  });

  it('支持导出规则 JSON 并按 id 或类型+关键词合并导入', async () => {
    reset([
      rule({
        id: 'rule-1',
        token: '永辉超市',
        categoryId: 'cat-food',
        priority: 3
      })
    ]);
    render(<CategoryRulePanel />);

    fireEvent.click(screen.getByRole('button', { name: '导出规则' }));
    expect(downloadCategoryRulesFile).toHaveBeenCalledTimes(1);
    const exported = vi.mocked(downloadCategoryRulesFile).mock.calls[0][0];
    expect(exported.filename).toMatch(/^ledgerflow-category-rules-\d{4}-\d{2}-\d{2}\.json$/);
    expect(exported.text).toContain('"schema": "ledgerflow-category-rules@1"');

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      text: async () =>
        JSON.stringify({
          rules: [
            {
              id: 'rule-1',
              token: '永辉超市',
              type: 'expense',
              categoryId: 'cat-shopping',
              priority: 5
            },
            {
              id: 'rule-2',
              token: '美团',
              type: 'expense',
              categoryId: 'cat-food'
            }
          ]
        })
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const dialog = await screen.findByRole('dialog', { name: '确认导入分类规则' });
    expect(dialog.textContent).toContain('将新增 1 条、更新 1 条规则');
    expect(within(dialog).getByText('永辉超市')).toBeTruthy();
    expect(within(dialog).getByText('美团')).toBeTruthy();
    expect(within(dialog).getByText('更新')).toBeTruthy();
    expect(within(dialog).getByText('新增')).toBeTruthy();
    // 确认前不写回 store
    expect(useFinanceStore.getState().categoryLearningRules).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }));

    await waitFor(() => {
      expect(screen.getByText('已导入规则：新增 1 条，更新 1 条')).toBeTruthy();
    });
    const saved = useFinanceStore.getState().categoryLearningRules;
    expect(saved).toHaveLength(2);
    expect(saved.find((item) => item.id === 'rule-1')).toMatchObject({
      token: '永辉超市',
      categoryId: 'cat-shopping',
      priority: 5
    });
    expect(saved.find((item) => item.id === 'rule-2')).toMatchObject({
      token: '美团',
      categoryId: 'cat-food'
    });
  });

  it('一条导入规则同时覆盖两条本地规则时预览注明受影响数量', async () => {
    reset([
      rule({ id: 'rule-1', token: '星巴克', categoryId: 'cat-food' }),
      rule({ id: 'local-key', token: '外卖', categoryId: 'cat-food' })
    ]);
    render(<CategoryRulePanel />);

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      text: async () =>
        JSON.stringify({
          rules: [
            {
              id: 'rule-1',
              token: '外卖',
              type: 'expense',
              categoryId: 'cat-shopping'
            }
          ]
        })
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const dialog = await screen.findByRole('dialog', { name: '确认导入分类规则' });
    expect(dialog.textContent).toContain('将新增 0 条、更新 2 条规则');
    expect(within(dialog).getByText('更新 2 条本地')).toBeTruthy();
  });

  it('旧规则文件读取晚到时不覆盖新文件的导入预览', async () => {
    reset([rule({ id: 'rule-1', token: '永辉超市' })]);
    render(<CategoryRulePanel />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    let releaseFirst: (value: string) => void = () => undefined;
    const firstFile = {
      text: () =>
        new Promise<string>((resolve) => {
          releaseFirst = resolve;
        })
    } as unknown as File;
    const secondFile = {
      text: async () =>
        JSON.stringify({
          rules: [{ id: 'rule-new', token: '美团', type: 'expense', categoryId: 'cat-food' }]
        })
    } as unknown as File;

    fireEvent.change(fileInput, { target: { files: [firstFile] } });
    fireEvent.change(fileInput, { target: { files: [secondFile] } });
    const dialog = await screen.findByRole('dialog', { name: '确认导入分类规则' });
    expect(within(dialog).getByText('美团')).toBeTruthy();

    await act(async () => {
      releaseFirst(
        JSON.stringify({
          rules: [{ id: 'rule-stale', token: '星巴克', type: 'expense', categoryId: 'cat-food' }]
        })
      );
      await Promise.resolve();
    });
    expect(within(dialog).getByText('美团')).toBeTruthy();
    expect(within(dialog).queryByText('星巴克')).toBeNull();
  });

  it('回填变更超过 5 笔时可展开查看其余变更', () => {
    reset(
      [rule({ id: 'rule-1', token: '永辉超市', categoryId: 'cat-shopping' })],
      Array.from({ length: 7 }, (_, index) =>
        backfillTx({ id: `tx-${index}`, note: '永辉超市日用品' })
      )
    );
    render(<CategoryRulePanel />);

    fireEvent.click(screen.getByRole('button', { name: '预览重分类（7 笔）' }));
    expect(screen.getByText('查看其余 2 笔变更')).toBeTruthy();
    expect(
      document.querySelectorAll('.category-rules-backfill-more .category-rules-backfill-row')
    ).toHaveLength(2);
  });

  it('回填可选择仅处理未分类交易,不覆盖已分类流水', () => {
    reset(
      [rule({ id: 'rule-1', token: '永辉超市', categoryId: 'cat-shopping' })],
      [
        backfillTx({ id: 'tx-empty', categoryId: '', note: '永辉超市日用品' }),
        backfillTx({ id: 'tx-categorized', categoryId: 'cat-food', note: '永辉超市日用品' })
      ]
    );
    render(<CategoryRulePanel />);

    expect(screen.getByRole('button', { name: '预览重分类（2 笔）' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: '仅处理未分类交易' }));
    fireEvent.click(screen.getByRole('button', { name: '预览重分类（1 笔）' }));
    fireEvent.click(screen.getByRole('button', { name: '确认应用 1 笔' }));

    const state = useFinanceStore.getState();
    expect(state.transactions.find((item) => item.id === 'tx-empty')?.categoryId).toBe(
      'cat-shopping'
    );
    expect(state.transactions.find((item) => item.id === 'tx-categorized')?.categoryId).toBe(
      'cat-food'
    );
  });
});
