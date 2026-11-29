import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../../entities/account/types';
import type { Category } from '../../../entities/category/types';
import type { TransactionItem } from '../../../entities/transaction/types';
import type { SubscriptionItem } from '../../../entities/subscription/types';
import { analyzeFinancialOverview } from './analysis';

describe('analyzeFinancialOverview', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-21T08:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('在消费样本不足时返回明确的门槛说明', () => {
    const categories: Category[] = [
      { id: 'cat-food', name: '餐饮', kind: 'expense', color: '#f97316', icon: '🍜', sortOrder: 1 },
      { id: 'cat-salary', name: '工资', kind: 'income', color: '#16a34a', icon: '💵', sortOrder: 2 }
    ];
    const accounts: Account[] = [
      { id: 'acc-cash', name: '现金', type: 'cash', initialBalance: 100, balance: 60, sortOrder: 1 },
      { id: 'acc-bank', name: '银行卡', type: 'debit', initialBalance: 1000, balance: 5200, sortOrder: 2 }
    ];
    const transactions: TransactionItem[] = [
      {
        id: 'tx-exp-1',
        date: '2026-04-21',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-cash',
        amount: 18,
        note: '早餐',
        tags: []
      },
      {
        id: 'tx-exp-2',
        date: '2026-04-20',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-cash',
        amount: 22,
        note: '午餐',
        tags: []
      },
      {
        id: 'tx-income-1',
        date: '2026-04-19',
        type: 'income',
        categoryId: 'cat-salary',
        accountId: 'acc-bank',
        amount: 4200,
        note: '工资',
        tags: []
      }
    ];

    const result = analyzeFinancialOverview({
      range: { key: '30d', label: '近 30 天', days: 30 },
      transactions,
      categories,
      accounts,
      subscriptions: [],
      debts: [],
      repaymentRecords: [],
      monthlyIncome: 8000
    });

    expect(result.behavior.habits).toHaveLength(1);
    expect(result.behavior.habits[0]?.title).toBe('行为样本不足');
    expect(result.behavior.habits[0]?.detail).toContain('至少记录 3 笔支出');
    expect(result.behavior.habits[0]?.detail).toContain('覆盖 7 天并累计 5 笔以上交易');
  });
});

/*
 * 订阅月成本的口径。
 *
 * 这一页原来是把 `amount` 面值直接相加,于是年付 240 的订阅在这里被算成「月成本 240」,
 * 而订阅页写的是 20 —— 同一句话差了 12 倍,而且它还往下渗进「固定支出」和「可支配收入」。
 * 现在三处(订阅页、助手、这里)共用 toMonthlyAmount,所以把这个相等关系钉住。
 */
describe('订阅月成本与订阅页同一口径', () => {
  const base: SubscriptionItem = {
    id: 'sub-1',
    name: '示例订阅',
    kind: 'digital',
    amount: 20,
    currency: 'CNY',
    billingCycle: 'monthly',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };

  function analyze(subs: SubscriptionItem[]) {
    return analyzeFinancialOverview({
      range: { key: '30d', label: '近 30 天', days: 30 },
      transactions: [],
      categories: [],
      accounts: [],
      subscriptions: subs,
      debts: [],
      repaymentRecords: [],
      monthlyIncome: 8000
    });
  }

  it('年付/季付折算到每月,不再按面值当月成本', () => {
    const result = analyze([
      { ...base, id: 'sub-year', amount: 240, billingCycle: 'yearly' },
      { ...base, id: 'sub-quarter', amount: 300, billingCycle: 'quarterly' }
    ]);

    // 以前是 240 + 300 = 540;订阅页对这两条写的是 20 + 100
    expect(result.present.subscriptionMonthlyCost).toBe(120);
  });

  it('已暂停的订阅不计入(暂停了就不会再扣)', () => {
    const result = analyze([{ ...base, id: 'sub-paused', amount: 68, status: 'paused' }]);

    expect(result.present.subscriptionMonthlyCost).toBe(0);
  });

  it('已到期但没清理的仍计入,与订阅页一致', () => {
    const result = analyze([
      { ...base, id: 'sub-expired', amount: 240, billingCycle: 'yearly', status: 'expired' }
    ]);

    expect(result.present.subscriptionMonthlyCost).toBe(20);
  });
});
