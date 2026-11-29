import { describe, expect, it } from 'vitest';
import type { SubscriptionItem } from '../../../entities/subscription/types';
import type { TransactionItem } from '../../../entities/transaction/types';
import { findSubscriptionCandidates } from './subscriptionCandidates';

/**
 * 「像订阅但还没登记」的候选。
 *
 * 这条规则现在有两个消费者:AI 助手的工具与订阅页的入口 —— 所以把边界钉在这里,
 * 而不是散在两条调用链上。判断「像不像订阅」用的是账单预览卡那套关键词规则,
 * 「登没登记」用的是订阅去重的名称归一。
 */
function expense(id: string, note: string, date: string, amount = 68): TransactionItem {
  return {
    id,
    type: 'expense',
    categoryId: 'cat-digital',
    accountId: 'acc-1',
    amount,
    date,
    note,
    tags: [],
    status: 'completed'
  } as TransactionItem;
}

function subscription(name: string, amount = 68): SubscriptionItem {
  return {
    id: `sub-${name}`,
    name,
    kind: 'digital',
    amount,
    currency: 'CNY',
    billingCycle: 'monthly',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };
}

// 分类名本身也参与判断(与预览卡同一套规则),所以这里用中性名 —— 叫「数字订阅」的分类
// 会让里面每一笔都像订阅,那是规则本身,不是 bug。
const categories = [{ id: 'cat-digital', name: '餐饮' }];

describe('findSubscriptionCandidates', () => {
  it('按备注聚合,给出次数、平均金额与首末日期', () => {
    const result = findSubscriptionCandidates({
      transactions: [
        expense('a', '某某视频会员', '2026-11-15', 68),
        expense('b', '某某视频会员', '2026-10-15', 78),
        expense('c', '某某视频会员', '2026-09-15', 68)
      ],
      categories,
      subscriptions: [],
      today: '2026-11-30'
    });

    expect(result.months).toBe(6);
    expect(result.windowStart).toBe('2026-05-30');
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      name: '某某视频会员',
      occurrences: 3,
      averageAmount: 71.33,
      firstDate: '2026-09-15',
      lastDate: '2026-11-15',
      alreadyTracked: false,
      existingSubscriptionId: null
    });
    expect(result.untrackedCount).toBe(1);
  });

  it('months 收窄时间窗,窗口外的不算', () => {
    const input = {
      transactions: [
        expense('a', '某某视频会员', '2026-11-15'),
        expense('b', '某某视频会员', '2026-06-01')
      ],
      categories,
      subscriptions: [],
      today: '2026-11-30'
    };

    expect(findSubscriptionCandidates(input).candidates[0].occurrences).toBe(2);
    expect(findSubscriptionCandidates({ ...input, months: 2 }).candidates[0].occurrences).toBe(1);
    // 上限 12、下限 1:传离谱的值也不会把窗口拉爆
    expect(findSubscriptionCandidates({ ...input, months: 99 }).months).toBe(12);
    expect(findSubscriptionCandidates({ ...input, months: 0 }).months).toBe(6);
  });

  it('订阅管理里名称互相包含就算已登记(Netflix / Netflix 高级会员)', () => {
    const result = findSubscriptionCandidates({
      transactions: [expense('a', 'Netflix', '2026-11-15'), expense('b', 'Netflix', '2026-10-15')],
      categories,
      subscriptions: [subscription('Netflix 高级会员')],
      today: '2026-11-30'
    });

    expect(result.untrackedCount).toBe(0);
    expect(result.candidates[0]).toMatchObject({
      alreadyTracked: true,
      existingSubscriptionId: 'sub-Netflix 高级会员'
    });
  });

  it('一次性消费不是候选(关键词规则说了算)', () => {
    const result = findSubscriptionCandidates({
      transactions: [expense('a', '买了一台显示器', '2026-11-15', 1299)],
      categories,
      subscriptions: [],
      today: '2026-11-30'
    });

    expect(result.candidates).toEqual([]);
  });

  it('未登记的排在前面,组间按次数从多到少', () => {
    const result = findSubscriptionCandidates({
      transactions: [
        expense('a', '已登记会员', '2026-11-15'),
        expense('b', '已登记会员', '2026-10-15'),
        expense('c', '已登记会员', '2026-09-15'),
        expense('d', '没登记会员', '2026-11-15')
      ],
      categories,
      subscriptions: [subscription('已登记会员')],
      today: '2026-11-30'
    });

    expect(result.candidates.map((item) => item.name)).toEqual(['没登记会员', '已登记会员']);
  });
});
