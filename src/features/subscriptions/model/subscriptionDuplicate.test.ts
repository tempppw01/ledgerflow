import { describe, expect, it } from 'vitest';
import type { SubscriptionItem } from '../../../entities/subscription/types';
import {
  findDuplicateSubscription,
  normalizeSubscriptionCurrency,
  normalizeSubscriptionName
} from './subscriptionDuplicate';

/**
 * 订阅去重口径的测试。
 *
 * 这份规则原本有两份实现且不一致:助手那边忽略大小写,「加入订阅管理」按钮那边区分
 * 大小写 ——「netflix 会员」和「Netflix 会员」能在按钮那边加成第二条,订阅页的
 * 「预计月度固定成本」直接翻倍。现在两边都调这里,所以这里把边界钉死。
 */
function item(overrides: Partial<SubscriptionItem> = {}): SubscriptionItem {
  return {
    id: 'sub-1',
    name: 'Netflix 会员',
    kind: 'digital',
    amount: 68,
    currency: 'CNY',
    billingCycle: 'monthly',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides
  };
}

describe('subscriptionDuplicate', () => {
  it('名称忽略大小写与首尾空格,算同一笔', () => {
    const rows = [item()];
    expect(findDuplicateSubscription(rows, { name: 'netflix 会员', amount: 68 })).toBeDefined();
    expect(findDuplicateSubscription(rows, { name: '  Netflix 会员 ', amount: 68 })).toBeDefined();
  });

  it('币种不同不算重复,缺省币种按人民币比', () => {
    const rows = [item()];
    expect(
      findDuplicateSubscription(rows, { name: 'Netflix 会员', amount: 68, currency: 'USD' })
    ).toBeUndefined();
    // 候选没写币种、已有记录是 CNY:按人民币比
    expect(findDuplicateSubscription(rows, { name: 'Netflix 会员', amount: 68 })).toBeDefined();
    // 已有记录是小写 usd,候选写 USD:同一笔
    expect(
      findDuplicateSubscription([item({ currency: 'usd' })], {
        name: 'Netflix 会员',
        amount: 68,
        currency: 'USD'
      })
    ).toBeDefined();
  });

  it('金额不同不算重复:涨价是合法的新记录', () => {
    expect(
      findDuplicateSubscription([item()], { name: 'Netflix 会员', amount: 78 })
    ).toBeUndefined();
  });

  it('金额按两位小数比,浮点误差不会漏掉真重复', () => {
    expect(
      findDuplicateSubscription([item({ amount: 0.1 + 0.2 })], {
        name: 'Netflix 会员',
        amount: 0.3
      })
    ).toBeDefined();
  });

  it('excludeId 让「改自己」不算撞车', () => {
    const rows = [item()];
    expect(findDuplicateSubscription(rows, { name: 'Netflix 会员', amount: 68 })).toBeDefined();
    expect(
      findDuplicateSubscription(rows, { name: 'Netflix 会员', amount: 68 }, { excludeId: 'sub-1' })
    ).toBeUndefined();
  });

  it('空名称永远不算重复', () => {
    expect(findDuplicateSubscription([item()], { name: '   ', amount: 68 })).toBeUndefined();
  });

  it('归一化函数单独可用', () => {
    expect(normalizeSubscriptionName('  Netflix 会员 ')).toBe('netflix 会员');
    expect(normalizeSubscriptionCurrency()).toBe('CNY');
    expect(normalizeSubscriptionCurrency(' usd ')).toBe('USD');
  });
});
