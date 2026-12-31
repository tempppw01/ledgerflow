import { describe, expect, it } from 'vitest';
import {
  normalizeCategoryLearningEvents,
  normalizeCategoryLearningRules
} from './categoryLearning';

const EPOCH = new Date(0).toISOString();

describe('normalizeCategoryLearningRules', () => {
  it('过滤坏条目,并把旧版/脏数据修成引擎期望的形状', () => {
    const result = normalizeCategoryLearningRules([
      null,
      'oops',
      [],
      { id: 'missing-token', type: 'expense', categoryId: 'cat-food' },
      { id: 'bad-type', token: '超市', type: 'transfer', categoryId: 'cat-food' },
      { id: 'missing-category', token: '超市', type: 'expense' },
      { id: 'digits-only', token: '12345', type: 'expense', categoryId: 'cat-food' },
      {
        id: 'legacy',
        token: ' 永辉超市(大朗店) ',
        type: 'expense',
        categoryId: ' cat-food ',
        hitCount: -3,
        priority: 12,
        excludeTokens: ['停车', '停车', '12'],
        enabled: 'yes',
        appliedCount: 4.9,
        minAmount: 50,
        maxAmount: 20,
        createdAt: 123,
        lastAppliedAt: 'not-a-date'
      },
      {
        id: 'manual',
        token: '美团',
        type: 'income',
        categoryId: 'cat-salary',
        hitCount: 2.9,
        priority: '-2',
        excludeTokens: 'not-array',
        enabled: false,
        source: 'manual',
        appliedCount: -2,
        minAmount: 100,
        maxAmount: 200.005,
        createdAt: '2026-11-20T00:00:00.000Z',
        lastAppliedAt: '2026-11-21T00:00:00.000Z'
      }
    ]);

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: 'legacy',
      token: '永辉超市',
      categoryId: 'cat-food',
      hitCount: 0,
      priority: 9,
      excludeTokens: ['停车'],
      enabled: true,
      source: 'learned',
      appliedCount: 4,
      createdAt: EPOCH,
      lastAppliedAt: EPOCH
    });
    expect(result[1]).toMatchObject({
      id: 'manual',
      token: '美团',
      hitCount: 2,
      priority: 0,
      excludeTokens: [],
      enabled: false,
      source: 'manual',
      appliedCount: 0,
      minAmount: 100,
      maxAmount: 200.01,
      createdAt: '2026-11-20T00:00:00.000Z',
      lastAppliedAt: '2026-11-21T00:00:00.000Z'
    });
  });

  it('重复 id 或同类型同关键词只保留排序更靠前的一条', () => {
    const result = normalizeCategoryLearningRules([
      { id: 'low', token: '超市', type: 'expense', categoryId: 'cat-food', priority: 1 },
      { id: 'dup', token: '超市', type: 'expense', categoryId: 'cat-shopping', priority: 5 },
      { id: 'dup', token: '超市', type: 'expense', categoryId: 'cat-food', priority: 8 },
      { id: 'other', token: '超市', type: 'expense', categoryId: 'cat-food', priority: 9 },
      { id: 'income', token: '超市', type: 'income', categoryId: 'cat-salary' }
    ]);

    expect(result.map((rule) => rule.id)).toEqual(['other', 'income']);
    expect(result.find((rule) => rule.id === 'other')?.categoryId).toBe('cat-food');

    const withDuplicateId = normalizeCategoryLearningRules([
      { id: 'same', token: '超市', type: 'expense', categoryId: 'cat-food', priority: 1 },
      { id: 'same', token: '咖啡', type: 'expense', categoryId: 'cat-food', priority: 9 }
    ]);
    expect(withDuplicateId).toHaveLength(1);
    expect(withDuplicateId[0].token).toBe('咖啡');
  });

  it('非数组输入返回空数组,归一化结果幂等', () => {
    expect(normalizeCategoryLearningRules(undefined)).toEqual([]);
    expect(normalizeCategoryLearningRules('oops')).toEqual([]);
    expect(normalizeCategoryLearningRules({ rules: [] })).toEqual([]);

    const once = normalizeCategoryLearningRules([
      {
        id: 'r1',
        token: '永辉超市',
        type: 'expense',
        categoryId: 'cat-food',
        excludeTokens: ['停车']
      },
      { id: 'r2', token: '美团', type: 'expense', categoryId: 'cat-shopping', enabled: false }
    ]);
    expect(normalizeCategoryLearningRules(once)).toEqual(once);
  });
});

describe('normalizeCategoryLearningEvents', () => {
  it('过滤坏事件并清洗令牌、规则 id 与时间', () => {
    const result = normalizeCategoryLearningEvents([
      null,
      { id: 'missing-type', toCategoryId: 'cat-food' },
      { id: 'bad-type', type: 'transfer', toCategoryId: 'cat-food' },
      { id: 'missing-target', type: 'expense', fromCategoryId: 'cat-food' },
      {
        id: 'event-1',
        createdAt: 'bad-date',
        type: 'expense',
        fromCategoryId: ' cat-food ',
        toCategoryId: ' cat-shopping ',
        tokens: ['永辉超市', '永辉超市', null, ' 日用品 '],
        ruleIds: ['rule-1', 'rule-1', 123, '  ']
      },
      { id: 'event-1', createdAt: '2026-11-01T00:00:00.000Z', type: 'expense', toCategoryId: 'x' }
    ]);

    expect(result).toEqual([
      {
        id: 'event-1',
        createdAt: EPOCH,
        type: 'expense',
        fromCategoryId: 'cat-food',
        toCategoryId: 'cat-shopping',
        tokens: ['永辉超市', '日用品'],
        ruleIds: ['rule-1']
      }
    ]);
  });

  it('最多保留最近 200 条,非数组返回空数组', () => {
    const events = Array.from({ length: 205 }, (_, index) => ({
      id: `event-${index}`,
      createdAt: '2026-11-01T00:00:00.000Z',
      type: 'expense',
      fromCategoryId: 'cat-food',
      toCategoryId: 'cat-shopping',
      tokens: ['永辉超市'],
      ruleIds: ['rule-1']
    }));

    const result = normalizeCategoryLearningEvents(events);
    expect(result).toHaveLength(200);
    expect(result[0].id).toBe('event-0');
    expect(result[199].id).toBe('event-199');
    expect(normalizeCategoryLearningEvents({})).toEqual([]);
    expect(normalizeCategoryLearningEvents(undefined)).toEqual([]);
  });
});
