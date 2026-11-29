import { describe, expect, it } from 'vitest';
import type { Category } from '../../../entities/category/types';
import type { TransactionItem } from '../../../entities/transaction/types';
import type { RepaymentRecord } from '../../debt/model/debtMetrics';
import { analyzeFinancialOverview, FINANCIAL_ANALYSIS_RANGE_OPTIONS } from './analysis';

/**
 * 英文「当前」段的单复数。
 *
 * 实测:示例账本里恰好是 1 个活跃账户 + 1 笔还款,英文界面于是渲染成
 * > Fixed costs are about 42.3% of current spending. **There are 1 active asset accounts,
 * > and 1 repayments were recorded** this period.
 *
 * 这段文案在 `analysis.ts` 里是**代码内的两套 deck**(zhMessages / enMessages),
 * 不走 i18n 资源 —— 所以 `src/i18n` 下的复数审计(和那几条 i18n 闸门)都扫不到它。
 * 中文侧没有单复数问题(「账户 1 个,还款 1 笔」),修的只是英文。
 */

const categories: Category[] = [
  { id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 },
  { id: 'cat-salary', name: '工资', kind: 'income', sortOrder: 2 }
];

function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

function row(overrides: Partial<TransactionItem> & { id: string }): TransactionItem {
  return {
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'acc-1',
    amount: 100,
    date: daysAgo(1),
    note: '',
    tags: [],
    source: 'manual',
    status: 'completed',
    ...overrides
  } as TransactionItem;
}

function repayment(id: string): RepaymentRecord {
  return {
    id,
    debtId: 'debt-1',
    amount: 500,
    paidAt: daysAgo(2),
    recordMode: 'manual',
    createdAt: daysAgo(2)
  } as RepaymentRecord;
}

function analyze(options: { accounts: number; repayments: number }) {
  const transactions: TransactionItem[] = [
    row({ id: 'e1', amount: 120 }),
    row({ id: 'e2', amount: 80, date: daysAgo(2) }),
    row({ id: 'e3', amount: 90, date: daysAgo(3) }),
    row({ id: 'i1', type: 'income', categoryId: 'cat-salary', amount: 10000, date: daysAgo(4) })
  ];

  return analyzeFinancialOverview({
    range: FINANCIAL_ANALYSIS_RANGE_OPTIONS.find((item) => item.key === '30d')!,
    transactions,
    categories,
    accounts: Array.from({ length: options.accounts }, (_, index) => ({
      id: `acc-${index + 1}`,
      name: `账户${index + 1}`,
      type: 'cash' as const,
      initialBalance: 1000,
      balance: 1000,
      sortOrder: index + 1
    })),
    subscriptions: [],
    debts: [],
    repaymentRecords: Array.from({ length: options.repayments }, (_, index) =>
      repayment(`rep-${index + 1}`)
    ),
    monthlyIncome: 10000,
    locale: 'en'
  });
}

describe('财务分析「当前」段:英文单复数', () => {
  it('1 个账户 + 1 笔还款时读作 there is / was,而不是 there are / were', () => {
    const insight = analyze({ accounts: 1, repayments: 1 }).present.insight;

    expect(insight).toContain('There is 1 active asset account,');
    expect(insight).toContain('1 repayment was recorded');
    // 具体回归项:这两处曾经一起写成复数
    expect(insight).not.toMatch(/1 active asset accounts/);
    expect(insight).not.toMatch(/1 repayments/);
  });

  it('多个账户 / 多笔还款时仍然是复数,没有把单数写法推广过头', () => {
    const insight = analyze({ accounts: 2, repayments: 3 }).present.insight;

    expect(insight).toContain('There are 2 active asset accounts,');
    expect(insight).toContain('3 repayments were recorded');
  });
});
