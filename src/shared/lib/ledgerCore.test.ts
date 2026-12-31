import { describe, expect, it } from 'vitest';
import type { Account } from '../../entities/account/types';
import type { Category } from '../../entities/category/types';
import type { TransactionItem } from '../../entities/transaction/types';
import {
  auditLedger,
  buildLedgerJournals,
  computeAccountBalances,
  normalizeAccountOrder,
  toMinorUnits
} from './ledgerCore';

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acc-cash',
    name: '现金',
    type: 'cash',
    initialBalance: 1000,
    balance: 1000,
    sortOrder: 1,
    ...overrides
  };
}

function tx(overrides: Partial<TransactionItem> = {}): TransactionItem {
  return {
    id: 'tx-1',
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'acc-cash',
    amount: 100,
    date: '2026-12-01T12:00:00.000Z',
    note: '午餐',
    tags: [],
    source: 'manual',
    status: 'completed',
    adjustmentKind: 'normal',
    ...overrides
  };
}

const categories: Category[] = [
  { id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 },
  { id: 'cat-salary', name: '工资', kind: 'income', sortOrder: 2 }
];

function auditInput(transactions: TransactionItem[], accounts?: Account[]) {
  return {
    accounts: accounts ?? computeAccountBalances([account()], transactions),
    categories,
    transactions
  };
}

describe('共享账务内核:账户余额', () => {
  it('按流水方向重算余额,并忽略待支付、失败、回收站与未知账户', () => {
    const rows = [
      tx({ id: 'expense', amount: 100 }),
      tx({ id: 'income', type: 'income', categoryId: 'cat-salary', amount: 500 }),
      tx({
        id: 'expense-refund',
        adjustmentKind: 'refund',
        refundOfTransactionId: 'expense',
        amount: 30
      }),
      tx({
        id: 'income-refund',
        type: 'income',
        categoryId: 'cat-salary',
        adjustmentKind: 'refund',
        refundOfTransactionId: 'income',
        amount: 50
      }),
      tx({ id: 'pending', status: 'pending', amount: 999 }),
      tx({ id: 'failed', status: 'failed', amount: 999 }),
      tx({ id: 'trashed', trashedAt: '2026-12-02T00:00:00.000Z', amount: 999 }),
      tx({ id: 'unknown-account', accountId: 'acc-deleted', amount: 999 })
    ];
    const computed = computeAccountBalances([account()], rows);
    // 1000 - 100 + 500 + 30 - 50 = 1380
    expect(computed[0].balance).toBe(1380);
    expect(computed[0].sortOrder).toBe(1);
  });

  it('金额先求和再统一取整,与旧 store 实现一致', () => {
    const rows = [
      tx({ id: 'a', amount: 0.1 }),
      tx({ id: 'b', amount: 0.2 }),
      tx({ id: 'c', amount: 0.3 })
    ];
    // 1000 - (0.1 + 0.2 + 0.3) = 999.4
    expect(computeAccountBalances([account()], rows)[0].balance).toBe(999.4);
  });

  it('账户排序去重并补齐 sortOrder', () => {
    const ordered = normalizeAccountOrder([
      account({ id: 'b', name: 'B', sortOrder: undefined }),
      account({ id: 'a', name: 'A', sortOrder: 2 }),
      account({ id: 'b', name: 'B duplicate', sortOrder: 3 }),
      account({ id: '', name: 'blank' })
    ]);
    // 与旧实现一致:未提供 sortOrder 的账户按传入位置补号,因此 b 排在前面。
    expect(ordered.map((item) => item.id)).toEqual(['b', 'a']);
    expect(ordered.map((item) => item.sortOrder)).toEqual([1, 2]);
  });

  it('元转分走统一取整,负数与 -0 归一', () => {
    expect(toMinorUnits(1.005)).toBe(101);
    expect(toMinorUnits(-1.005)).toBe(-101);
    expect(toMinorUnits(-0.001)).toBe(0);
    expect(Object.is(toMinorUnits(-0.001), 0)).toBe(true);
  });
});

describe('复式分录投影', () => {
  it('收入借记资产、贷记收入科目', () => {
    const [journal] = buildLedgerJournals([
      tx({ id: 'salary', type: 'income', categoryId: 'cat-salary', amount: 500 })
    ]);
    expect(journal.postings[0]).toMatchObject({
      account: 'asset:acc-cash',
      kind: 'asset',
      direction: 'debit',
      amountMinor: 50000
    });
    expect(journal.postings[1]).toMatchObject({
      account: 'income:cat-salary',
      kind: 'income',
      direction: 'credit',
      amountMinor: 50000
    });
  });

  it('支出、还款、预算分别借记各自科目、贷记资产', () => {
    const journals = buildLedgerJournals([
      tx({ id: 'expense', type: 'expense', amount: 100 }),
      tx({ id: 'repayment', type: 'repayment', amount: 50 }),
      tx({ id: 'budget', type: 'budget', amount: 200 })
    ]);
    expect(journals.map((item) => [item.postings[0].direction, item.postings[1].account])).toEqual([
      ['credit', 'expense:cat-food'],
      ['credit', 'repayment:cat-food'],
      ['credit', 'budget:cat-food']
    ]);
    for (const journal of journals) {
      expect(journal.postings[0].direction).not.toBe(journal.postings[1].direction);
      expect(journal.postings[0].amountMinor).toBe(journal.postings[1].amountMinor);
    }
  });

  it('支出退款与收入退款都反向冲回原科目', () => {
    const expenseRefund = buildLedgerJournals([
      tx({ id: 'refund-expense', type: 'expense', adjustmentKind: 'refund', amount: 30 })
    ])[0];
    expect(expenseRefund.postings[0]).toMatchObject({ kind: 'asset', direction: 'debit' });
    expect(expenseRefund.postings[1]).toMatchObject({
      kind: 'expense',
      direction: 'credit',
      amountMinor: 3000
    });

    const incomeReversal = buildLedgerJournals([
      tx({
        id: 'reversal-income',
        type: 'income',
        categoryId: 'cat-salary',
        adjustmentKind: 'reversal',
        amount: 50
      })
    ])[0];
    expect(incomeReversal.postings[0]).toMatchObject({ kind: 'asset', direction: 'credit' });
    expect(incomeReversal.postings[1]).toMatchObject({
      kind: 'income',
      direction: 'debit',
      amountMinor: 5000
    });
  });

  it('空分类归入 uncategorized,未计入余额的流水不生成分录', () => {
    const journals = buildLedgerJournals([
      tx({ id: 'uncategorized', categoryId: '' }),
      tx({ id: 'pending', status: 'pending' }),
      tx({ id: 'closed', status: 'closed' }),
      tx({ id: 'trashed', trashedAt: '2026-12-02T00:00:00.000Z' })
    ]);
    expect(journals).toHaveLength(1);
    expect(journals[0].postings[1].account).toBe('expense:uncategorized');
  });
});

describe('账本完整性审计', () => {
  it('正常账本(含退款、收入冲正、预算、还款)借贷平衡且无问题', () => {
    const rows = [
      tx({ id: 't1', amount: 100 }),
      tx({ id: 't2', adjustmentKind: 'refund', refundOfTransactionId: 't1', amount: 30 }),
      tx({ id: 't3', type: 'income', categoryId: 'cat-salary', amount: 500 }),
      tx({
        id: 't4',
        type: 'income',
        categoryId: 'cat-salary',
        adjustmentKind: 'reversal',
        refundOfTransactionId: 't3',
        amount: 100
      }),
      tx({ id: 't5', type: 'budget', amount: 200 }),
      tx({ id: 't6', type: 'repayment', amount: 50 }),
      tx({ id: 't7', status: 'pending', amount: 80 }),
      tx({ id: 't8', trashedAt: '2026-12-02T00:00:00.000Z', amount: 20 })
    ];
    const report = auditLedger(auditInput(rows));
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.transactionCount).toBe(6);
    expect(report.skippedTransactionCount).toBe(2);
    expect(report.journalCount).toBe(6);
    expect(report.postingCount).toBe(12);
    expect(report.totals.debitMinor).toBe(report.totals.creditMinor);
    // 1000 - 100 + 30 + 500 - 100 - 200 - 50 = 1080
    expect(report.accountBalances['acc-cash']).toBe(1080);
  });

  it('传入余额过期时报告账户余额不一致', () => {
    const rows = [tx({ amount: 100 })];
    const stale = [account({ balance: 1000 })];
    const report = auditLedger(auditInput(rows, stale));
    expect(report.ok).toBe(false);
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'ACCOUNT_BALANCE_MISMATCH', accountId: 'acc-cash' })
      ])
    );
  });

  it('孤儿退款、超额退款、未关联退款与对退款的退款都有明确问题码', () => {
    const rows = [
      tx({ id: 'original', amount: 100 }),
      tx({ id: 'over', adjustmentKind: 'refund', refundOfTransactionId: 'original', amount: 120 }),
      tx({ id: 'orphan', adjustmentKind: 'refund', refundOfTransactionId: 'missing', amount: 10 }),
      tx({ id: 'unlinked', adjustmentKind: 'refund', amount: 5 }),
      tx({ id: 'chain', adjustmentKind: 'reversal', refundOfTransactionId: 'over', amount: 10 })
    ];
    const report = auditLedger(auditInput(rows));
    const codes = report.issues.map((issue) => issue.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'OVER_REFUNDED',
        'ORPHAN_REFUND',
        'UNLINKED_REFUND',
        'REFUND_OF_REFUND'
      ])
    );
    expect(report.ok).toBe(false);
    expect(report.issues.find((issue) => issue.code === 'UNLINKED_REFUND')?.severity).toBe(
      'warning'
    );
  });

  it('重复交易 id、非法金额、未知账户与未知分类均可被审计发现', () => {
    const rows = [
      tx({ id: 'dup', amount: 10 }),
      tx({ id: 'dup', amount: 10 }),
      tx({ id: 'zero', amount: 0 }),
      tx({ id: 'negative', amount: -5 }),
      tx({ id: 'nan', amount: Number.NaN }),
      tx({ id: 'unknown-account', accountId: 'acc-missing' }),
      tx({ id: 'unknown-category', categoryId: 'cat-missing' })
    ];
    const baseAccounts = computeAccountBalances([account()], rows);
    const report = auditLedger({ accounts: baseAccounts, categories, transactions: rows });
    const codes = report.issues.map((issue) => issue.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'DUPLICATE_TRANSACTION_ID',
        'INVALID_AMOUNT',
        'UNKNOWN_ACCOUNT',
        'UNKNOWN_CATEGORY'
      ])
    );
    expect(report.issues.filter((issue) => issue.code === 'INVALID_AMOUNT')).toHaveLength(3);
    expect(report.issues.find((issue) => issue.code === 'UNKNOWN_CATEGORY')?.severity).toBe(
      'warning'
    );
    expect(report.issues.filter((issue) => issue.severity === 'error')).toHaveLength(5);
    expect(report.issues.filter((issue) => issue.severity === 'warning')).toHaveLength(1);
  });
});
