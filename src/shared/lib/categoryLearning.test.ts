import { describe, expect, it } from 'vitest';
import type { TransactionItem } from '../../entities/transaction/types';
import {
  applyCategoryCorrection,
  buildLearningTokens,
  compareCategoryLearningRules,
  explainCategoryRules,
  planCategoryRuleBackfill,
  suggestCategoryFromRules,
  upsertCategoryLearningRule,
  type CategoryLearningRule
} from './categoryLearning';

/**
 * 分类学习的三块逻辑。这套东西在 store 里原本是空壳(返回 null / noop),
 * 这里把行为钉住,免得以后又变成"看起来有、其实没做"。
 */

const baseRule = (over: Partial<CategoryLearningRule> = {}): CategoryLearningRule => ({
  id: 'rule-1',
  token: '稻家乐社区厨房',
  type: 'expense',
  categoryId: 'cat-food',
  hitCount: 1,
  createdAt: '2026-11-01T00:00:00.000Z',
  lastAppliedAt: '2026-11-01T00:00:00.000Z',
  ...over
});

describe('buildLearningTokens', () => {
  it('去掉括号里的分店名、数字与标点', () => {
    const tokens = buildLearningTokens({
      note: '稻家乐社区厨房(寮步坑口店) · 稻家乐寮步坑口店 · /',
      orderNo: '4200003234202611248610141021'
    });
    expect(tokens).toContain('稻家乐社区厨房');
    expect(tokens).toContain('稻家乐寮步坑口店');
    // 分店名被括号剔除后不该出现
    expect(tokens.some((token) => token.includes('寮步坑口店)'))).toBe(false);
  });

  it('单字 token 被丢掉(太泛,会误伤)', () => {
    expect(buildLearningTokens({ note: '餐 麦当劳' })).toEqual(['麦当劳']);
  });

  it('空输入返回空数组', () => {
    expect(buildLearningTokens({ note: '' })).toEqual([]);
    expect(buildLearningTokens({ note: '   ' })).toEqual([]);
  });
});

describe('suggestCategoryFromRules', () => {
  it('命中规则时给出分类', () => {
    const result = suggestCategoryFromRules(
      { type: 'expense', note: '稻家乐社区厨房(寮步坑口店)' },
      [baseRule()]
    );
    expect(result).toMatchObject({ categoryId: 'cat-food', token: '稻家乐社区厨房' });
    expect(result?.confidence).toBeGreaterThan(0.5);
  });

  it('类型不同不命中', () => {
    expect(
      suggestCategoryFromRules({ type: 'income', note: '稻家乐社区厨房' }, [baseRule()])
    ).toBeNull();
  });

  it('没有命中返回 null', () => {
    expect(
      suggestCategoryFromRules({ type: 'expense', note: '完全不同的商家' }, [baseRule()])
    ).toBeNull();
  });

  it('多条命中取次数最高的', () => {
    const rules = [
      baseRule({ id: 'r1', token: '厨房', categoryId: 'cat-food', hitCount: 1 }),
      baseRule({ id: 'r2', token: '稻家乐社区厨房', categoryId: 'cat-shopping', hitCount: 5 })
    ];
    const result = suggestCategoryFromRules({ type: 'expense', note: '稻家乐社区厨房' }, rules);
    expect(result?.categoryId).toBe('cat-shopping');
  });

  it('更具体的关键词优先于命中次数更多的泛词', () => {
    const rules = [
      baseRule({ id: 'r1', token: '超市', categoryId: 'cat-shopping', hitCount: 99 }),
      baseRule({ id: 'r2', token: '永辉超市', categoryId: 'cat-food', hitCount: 1 })
    ];
    const result = suggestCategoryFromRules({ type: 'expense', note: '永辉超市日用品' }, rules);
    expect(result).toMatchObject({
      categoryId: 'cat-food',
      token: '永辉超市',
      priority: 0,
      specificity: 4,
      matchedToken: '永辉超市日用品'
    });
  });

  it('显式优先级高于关键词具体度', () => {
    const rules = [
      baseRule({ id: 'r1', token: '超市', categoryId: 'cat-shopping', priority: 5 }),
      baseRule({ id: 'r2', token: '永辉超市', categoryId: 'cat-food', priority: 0 })
    ];
    expect(suggestCategoryFromRules({ type: 'expense', note: '永辉超市' }, rules)?.categoryId).toBe(
      'cat-shopping'
    );
  });

  it('停用的规则不参与匹配,但会在试算中被说明', () => {
    const rule = baseRule({ enabled: false, hitCount: 20 });
    const result = explainCategoryRules({ type: 'expense', note: '稻家乐社区厨房' }, [rule]);
    expect(result.suggestion).toBeNull();
    expect(result.decisions).toEqual([
      expect.objectContaining({ ruleId: 'rule-1', status: 'disabled' })
    ]);
  });

  it('命中排除词时跳过该规则,并继续考虑其它规则', () => {
    const rules = [
      baseRule({
        id: 'r1',
        token: '美团',
        categoryId: 'cat-food',
        priority: 5,
        excludeTokens: ['单车']
      }),
      baseRule({ id: 'r2', token: '美团单车', categoryId: 'cat-transport' })
    ];
    const result = explainCategoryRules({ type: 'expense', note: '美团单车月卡' }, rules);
    expect(result.suggestion?.categoryId).toBe('cat-transport');
    expect(result.decisions.find((item) => item.ruleId === 'r1')).toMatchObject({
      status: 'excluded',
      excludedBy: ['单车']
    });
  });

  it('同优先级、同具体度时按 id 稳定排序', () => {
    const rules = [
      baseRule({ id: 'rule-b', token: '咖啡', categoryId: 'cat-food' }),
      baseRule({ id: 'rule-a', token: '咖啡', categoryId: 'cat-shopping' })
    ];
    expect([...rules].sort(compareCategoryLearningRules)[0].id).toBe('rule-a');
    expect(
      suggestCategoryFromRules({ type: 'expense', note: '咖啡店' }, [...rules].reverse())
        ?.categoryId
    ).toBe('cat-shopping');
    expect(suggestCategoryFromRules({ type: 'expense', note: '咖啡店' }, rules)?.categoryId).toBe(
      'cat-shopping'
    );
  });

  it('多词关键词兼容带空格与不带空格的写法', () => {
    const rule = baseRule({ token: '永辉 超市', categoryId: 'cat-shopping' });
    expect(
      suggestCategoryFromRules({ type: 'expense', note: '永辉超市(大朗店)' }, [rule])?.categoryId
    ).toBe('cat-shopping');
  });

  it('实际应用次数会提高置信度并在建议里返回', () => {
    const withoutApplied = suggestCategoryFromRules({ type: 'expense', note: '永辉超市' }, [
      baseRule({ token: '永辉超市', hitCount: 1 })
    ]);
    const withApplied = suggestCategoryFromRules({ type: 'expense', note: '永辉超市' }, [
      baseRule({ token: '永辉超市', hitCount: 1, appliedCount: 4 })
    ]);
    expect(withoutApplied?.appliedCount).toBe(0);
    expect(withApplied?.appliedCount).toBe(4);
    expect(withApplied!.confidence).toBeGreaterThan(withoutApplied!.confidence);
  });

  it('金额上下限是闭区间,缺少金额时不命中带金额条件的规则', () => {
    const rule = baseRule({ token: '永辉超市', minAmount: 100, maxAmount: 200 });
    expect(
      suggestCategoryFromRules({ type: 'expense', note: '永辉超市', amount: 99.99 }, [rule])
    ).toBeNull();
    expect(
      suggestCategoryFromRules({ type: 'expense', note: '永辉超市', amount: 100 }, [rule])
        ?.categoryId
    ).toBe('cat-food');
    expect(
      suggestCategoryFromRules({ type: 'expense', note: '永辉超市', amount: 200 }, [rule])
        ?.categoryId
    ).toBe('cat-food');
    expect(
      suggestCategoryFromRules({ type: 'expense', note: '永辉超市', amount: 200.01 }, [rule])
    ).toBeNull();
    expect(suggestCategoryFromRules({ type: 'expense', note: '永辉超市' }, [rule])).toBeNull();
  });
});

describe('applyCategoryCorrection', () => {
  it('首次修正生成规则与事件', () => {
    const { rules, event } = applyCategoryCorrection(
      [],
      {
        type: 'expense',
        note: '稻家乐社区厨房',
        fromCategoryId: 'cat-default',
        toCategoryId: 'cat-food'
      },
      '2026-11-24T00:00:00.000Z'
    );

    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      token: '稻家乐社区厨房',
      categoryId: 'cat-food',
      hitCount: 1
    });
    expect(event).toMatchObject({
      fromCategoryId: 'cat-default',
      toCategoryId: 'cat-food',
      tokens: ['稻家乐社区厨房'],
      ruleIds: [rules[0].id]
    });
  });

  it('改到同一分类时次数累加', () => {
    const { rules } = applyCategoryCorrection(
      [baseRule({ hitCount: 3 })],
      {
        type: 'expense',
        note: '稻家乐社区厨房',
        fromCategoryId: 'cat-food',
        toCategoryId: 'cat-food'
      },
      '2026-11-24T00:00:00.000Z'
    );
    expect(rules[0].hitCount).toBe(4);
    expect(rules[0].lastAppliedAt).toBe('2026-11-24T00:00:00.000Z');
  });

  it('改到另一个分类时次数重置为 1(旧偏好不再成立)', () => {
    const { rules } = applyCategoryCorrection(
      [baseRule({ hitCount: 7, categoryId: 'cat-food' })],
      {
        type: 'expense',
        note: '稻家乐社区厨房',
        fromCategoryId: 'cat-food',
        toCategoryId: 'cat-shopping'
      },
      '2026-11-24T00:00:00.000Z'
    );
    expect(rules[0].categoryId).toBe('cat-shopping');
    // 这一条曾经写成「先赋值再比较」,条件恒真,于是永远累加 —— 这条测试就是为了钉住它
    expect(rules[0].hitCount).toBe(1);
  });

  it('规则与事件都不重复堆积:同 token 只维护一条规则', () => {
    let state = applyCategoryCorrection(
      [],
      { type: 'expense', note: '某超市', fromCategoryId: 'a', toCategoryId: 'cat-shopping' },
      '2026-11-24T00:00:00.000Z'
    );
    state = applyCategoryCorrection(
      state.rules,
      { type: 'expense', note: '某超市', fromCategoryId: 'a', toCategoryId: 'cat-shopping' },
      '2026-11-24T01:00:00.000Z'
    );
    expect(state.rules).toHaveLength(1);
    expect(state.rules[0].hitCount).toBe(2);
  });

  it('学习更新保留已有优先级、排除词与停用状态,且不修改传入数组', () => {
    const original = baseRule({
      priority: 4,
      excludeTokens: ['停车'],
      enabled: false,
      hitCount: 3
    });
    const { rules } = applyCategoryCorrection(
      [original],
      {
        type: 'expense',
        note: '稻家乐社区厨房',
        fromCategoryId: 'cat-food',
        toCategoryId: 'cat-food'
      },
      '2026-11-25T00:00:00.000Z'
    );
    expect(rules[0]).toMatchObject({
      hitCount: 4,
      priority: 4,
      excludeTokens: ['停车'],
      enabled: false
    });
    expect(original.hitCount).toBe(3);
  });
});

describe('upsertCategoryLearningRule', () => {
  it('清洗并规范化手动规则,新规则默认启用且命中次数为 0', () => {
    const result = upsertCategoryLearningRule(
      [],
      {
        token: '永辉超市(大朗店)',
        type: 'expense',
        categoryId: 'cat-shopping',
        excludeTokens: ['停车', '停车', ' 单车 '],
        priority: 12,
        minAmount: 20,
        maxAmount: 200
      },
      '2026-11-26T00:00:00.000Z'
    );
    expect(result?.rules).toHaveLength(1);
    expect(result?.rules[0]).toMatchObject({
      token: '永辉超市',
      categoryId: 'cat-shopping',
      hitCount: 0,
      priority: 9,
      excludeTokens: ['停车', '单车'],
      minAmount: 20,
      maxAmount: 200,
      enabled: true,
      source: 'manual'
    });
  });

  it('拒绝无效关键词与不存在的规则 id', () => {
    expect(
      upsertCategoryLearningRule([], { token: '123', type: 'expense', categoryId: 'cat-food' })
    ).toBeNull();
    expect(
      upsertCategoryLearningRule([], { token: '超市', type: 'expense', categoryId: '' })
    ).toBeNull();
    expect(
      upsertCategoryLearningRule([], {
        id: 'missing',
        token: '超市',
        type: 'expense',
        categoryId: 'cat-shopping'
      })
    ).toBeNull();
    expect(
      upsertCategoryLearningRule([], {
        token: '超市',
        type: 'expense',
        categoryId: 'cat-shopping',
        minAmount: 200,
        maxAmount: 100
      })
    ).toBeNull();
    expect(
      upsertCategoryLearningRule([], {
        token: '超市',
        type: 'expense',
        categoryId: 'cat-shopping',
        minAmount: -1
      })
    ).toBeNull();
  });

  it('同类型同关键词再次添加时更新原规则而不是堆积', () => {
    const first = upsertCategoryLearningRule(
      [],
      { token: '永辉超市', type: 'expense', categoryId: 'cat-food', priority: 1 },
      '2026-11-26T00:00:00.000Z'
    )!;
    const second = upsertCategoryLearningRule(
      first.rules,
      { token: '永辉超市', type: 'expense', categoryId: 'cat-shopping', priority: 3 },
      '2026-11-26T01:00:00.000Z'
    )!;
    expect(second.id).toBe(first.id);
    expect(second.rules).toHaveLength(1);
    expect(second.rules[0]).toMatchObject({
      categoryId: 'cat-shopping',
      priority: 3,
      hitCount: 0,
      lastAppliedAt: '2026-11-26T01:00:00.000Z'
    });
  });

  it('更改目标分类会重置学习次数;仅改配置保留次数', () => {
    const learned = baseRule({ id: 'r1', hitCount: 6, categoryId: 'cat-food' });
    const reconfigured = upsertCategoryLearningRule(
      [learned],
      { id: 'r1', token: '稻家乐社区厨房', type: 'expense', categoryId: 'cat-food', priority: 2 },
      '2026-11-26T00:00:00.000Z'
    )!;
    expect(reconfigured.rules[0].hitCount).toBe(6);
    expect(reconfigured.rules[0].priority).toBe(2);

    const moved = upsertCategoryLearningRule(
      reconfigured.rules,
      { id: 'r1', token: '稻家乐社区厨房', type: 'expense', categoryId: 'cat-shopping' },
      '2026-11-26T02:00:00.000Z'
    )!;
    expect(moved.rules[0].hitCount).toBe(1);
    expect(moved.rules[0].lastAppliedAt).toBe('2026-11-26T02:00:00.000Z');
  });
});

function backfillTx(overrides: Partial<TransactionItem> = {}): TransactionItem {
  return {
    id: 'tx-1',
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'acc-cash',
    amount: 100,
    date: '2026-12-01T12:00:00.000Z',
    note: '永辉超市日用品',
    tags: [],
    status: 'completed',
    adjustmentKind: 'normal',
    ...overrides
  };
}

describe('planCategoryRuleBackfill', () => {
  it('只列出需要改分类的普通交易,跳过退款、已一致与未命中行', () => {
    const plan = planCategoryRuleBackfill(
      [
        backfillTx({ id: 'tx-change' }),
        backfillTx({ id: 'tx-same', categoryId: 'cat-shopping' }),
        backfillTx({
          id: 'tx-refund',
          adjustmentKind: 'refund',
          refundOfTransactionId: 'tx-change',
          note: '退款：永辉超市'
        }),
        backfillTx({ id: 'tx-unknown', note: '某不知名小店' })
      ],
      [baseRule({ token: '永辉超市', categoryId: 'cat-shopping' })],
      new Set(['cat-food', 'cat-shopping'])
    );

    expect(plan.scannedCount).toBe(4);
    expect(plan.skippedRefundCount).toBe(1);
    expect(plan.skippedMissingCategoryCount).toBe(0);
    expect(plan.changes).toEqual([
      expect.objectContaining({
        transactionId: 'tx-change',
        fromCategoryId: 'cat-food',
        toCategoryId: 'cat-shopping',
        ruleToken: '永辉超市'
      })
    ]);
  });

  it('目标分类已不存在时跳过并计数', () => {
    const plan = planCategoryRuleBackfill(
      [backfillTx()],
      [baseRule({ token: '永辉超市', categoryId: 'cat-deleted' })],
      new Set(['cat-food'])
    );
    expect(plan.changes).toEqual([]);
    expect(plan.skippedMissingCategoryCount).toBe(1);
  });

  it('退款行即使未标记 adjustmentKind、只带原交易关联也会被跳过', () => {
    const plan = planCategoryRuleBackfill(
      [backfillTx({ id: 'tx-refund', adjustmentKind: undefined, refundOfTransactionId: 'tx-1' })],
      [baseRule({ token: '永辉超市', categoryId: 'cat-shopping' })],
      new Set(['cat-food', 'cat-shopping'])
    );
    expect(plan.changes).toEqual([]);
    expect(plan.skippedRefundCount).toBe(1);
  });

  it('回填计划把交易金额传给规则的金额上下限', () => {
    const plan = planCategoryRuleBackfill(
      [backfillTx({ id: 'tx-low', amount: 50 }), backfillTx({ id: 'tx-high', amount: 150 })],
      [baseRule({ token: '永辉超市', categoryId: 'cat-shopping', minAmount: 100 })],
      new Set(['cat-food', 'cat-shopping'])
    );
    expect(plan.changes.map((change) => change.transactionId)).toEqual(['tx-high']);
  });
});
