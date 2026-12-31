import { describe, expect, it } from 'vitest';
import type { CategoryLearningRule } from './categoryLearning';
import {
  buildCategoryRulesExport,
  mergeCategoryLearningRules,
  parseCategoryRulesImport
} from './categoryRulesTransfer';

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

describe('buildCategoryRulesExport', () => {
  it('导出带 schema 的确定性 JSON,并清洗规则字段', () => {
    const result = buildCategoryRulesExport(
      [rule({ priority: 12, token: ' 永辉超市(大朗店) ' })],
      new Date(2027, 0, 2, 12, 0, 0)
    );
    expect(result.filename).toBe('ledgerflow-category-rules-2027-01-02.json');
    expect(result.count).toBe(1);
    expect(result.text.endsWith('\n')).toBe(true);
    expect(JSON.parse(result.text)).toMatchObject({
      schema: 'ledgerflow-category-rules@1',
      exportedAt: new Date(2027, 0, 2, 12, 0, 0).toISOString(),
      rules: [
        {
          id: 'rule-1',
          token: '永辉超市',
          priority: 9,
          enabled: true,
          source: 'learned'
        }
      ]
    });
  });
});

describe('parseCategoryRulesImport', () => {
  it('支持完整导出对象与直接数组', () => {
    const exported = buildCategoryRulesExport([rule()]);
    expect(parseCategoryRulesImport(exported.text)).toHaveLength(1);
    expect(parseCategoryRulesImport(JSON.stringify([rule({ id: 'rule-2' })]))[0].id).toBe('rule-2');
    expect(parseCategoryRulesImport(JSON.stringify({ rules: [rule()] }))).toHaveLength(1);
  });

  it('损坏 JSON 或无效结构返回空数组', () => {
    expect(parseCategoryRulesImport('{oops')).toEqual([]);
    expect(parseCategoryRulesImport(JSON.stringify({ nope: true }))).toEqual([]);
    expect(parseCategoryRulesImport(JSON.stringify({ rules: [{ id: 'bad' }] }))).toEqual([]);
  });
});

describe('mergeCategoryLearningRules', () => {
  it('按 id 或类型+关键词覆盖匹配项,并保留本地未出现的规则', () => {
    const result = mergeCategoryLearningRules(
      [
        rule({ id: 'rule-1', token: '永辉超市', categoryId: 'cat-food', priority: 1 }),
        rule({ id: 'local', token: '本地小店', categoryId: 'cat-food' }),
        rule({ id: 'old-key', token: '超市', categoryId: 'cat-food' })
      ],
      [
        rule({ id: 'rule-1', token: '永辉超市', categoryId: 'cat-shopping', priority: 5 }),
        rule({ id: 'new-key', token: '超市', categoryId: 'cat-shopping' }),
        rule({ id: 'rule-2', token: '美团', categoryId: 'cat-food' })
      ]
    );

    expect(result.addedCount).toBe(1);
    expect(result.updatedCount).toBe(2);
    expect(result.rules).toHaveLength(4);
    expect(result.rules.find((item) => item.id === 'local')?.token).toBe('本地小店');
    expect(result.rules.find((item) => item.id === 'rule-1')).toMatchObject({
      categoryId: 'cat-shopping',
      priority: 5
    });
    expect(result.rules.some((item) => item.id === 'old-key')).toBe(false);
    expect(result.rules.find((item) => item.id === 'new-key')).toMatchObject({
      token: '超市',
      categoryId: 'cat-shopping'
    });
    expect(result.rules.find((item) => item.id === 'rule-2')?.token).toBe('美团');
  });

  it('重复 id 或同类型同关键词只保留一条,归一化后结果稳定', () => {
    const result = mergeCategoryLearningRules(
      [],
      [
        rule({ id: 'dup', token: '超市', priority: 1 }),
        rule({ id: 'dup', token: '超市', priority: 5 })
      ]
    );
    expect(result.rules).toHaveLength(1);
    expect(result.rules[0].priority).toBe(5);
    expect(mergeCategoryLearningRules(result.rules, result.rules).rules).toEqual(result.rules);
  });

  it('一条导入规则同时按 id 与关键词命中两条本地规则时按两条更新计数', () => {
    const result = mergeCategoryLearningRules(
      [
        rule({ id: 'rule-1', token: '星巴克', categoryId: 'cat-food' }),
        rule({ id: 'local-key', token: '外卖', categoryId: 'cat-food' })
      ],
      [rule({ id: 'rule-1', token: '外卖', categoryId: 'cat-shopping' })]
    );

    expect(result.rules).toHaveLength(1);
    expect(result.rules[0]).toMatchObject({
      id: 'rule-1',
      token: '外卖',
      categoryId: 'cat-shopping'
    });
    expect(result.addedCount).toBe(0);
    expect(result.updatedCount).toBe(2);
  });
});
