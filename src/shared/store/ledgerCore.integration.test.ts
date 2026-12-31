import { beforeEach, describe, expect, it } from 'vitest';
import { auditLedger } from '../lib/ledgerCore';
import { useFinanceStore } from './useFinanceStore';

describe('账务内核与 store 接线', () => {
  beforeEach(() => {
    localStorage.clear();
    useFinanceStore.setState({
      hasHydrated: true,
      transactions: [],
      trashedTransactions: [],
      accounts: [
        {
          id: 'acc-cash',
          name: '现金',
          type: 'cash',
          initialBalance: 1000,
          balance: 1000,
          sortOrder: 1
        }
      ],
      categories: [
        { id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 },
        { id: 'cat-salary', name: '工资', kind: 'income', sortOrder: 2 }
      ],
      trashedCategories: [],
      trashedAccounts: [],
      balanceChangeEntries: [],
      subscriptions: [],
      trashedSubscriptions: [],
      categoryLearningRules: [],
      categoryLearningEvents: []
    });
  });

  it('真实写入、退款、回收后,复式分录与账户余额审计保持通过', () => {
    const state = () => useFinanceStore.getState();
    const expenseId = state().addTransaction({
      type: 'expense',
      categoryId: 'cat-food',
      accountId: 'acc-cash',
      amount: 100,
      date: '2026-12-01T12:00:00.000Z',
      note: '午餐',
      tags: [],
      status: 'completed'
    });
    state().addTransaction({
      type: 'income',
      categoryId: 'cat-salary',
      accountId: 'acc-cash',
      amount: 500,
      date: '2026-12-02T12:00:00.000Z',
      note: '工资',
      tags: [],
      status: 'completed'
    });
    state().refundTransaction({ transactionId: expenseId, amount: 30 });
    const afterRefund = state();
    expect(afterRefund.accounts[0].balance).toBe(1430);
    expect(
      auditLedger({
        accounts: afterRefund.accounts,
        categories: afterRefund.categories,
        transactions: afterRefund.transactions
      })
    ).toMatchObject({ ok: true, issues: [], errorCount: 0, warningCount: 0, journalCount: 3 });

    const income = afterRefund.transactions.find((item) => item.type === 'income');
    expect(income).toBeTruthy();
    state().removeTransaction(income!.id);
    const afterTrash = state();
    expect(afterTrash.accounts[0].balance).toBe(930);
    expect(
      auditLedger({
        accounts: afterTrash.accounts,
        categories: afterTrash.categories,
        transactions: afterTrash.transactions
      })
    ).toMatchObject({ ok: true, issues: [], errorCount: 0, warningCount: 0, journalCount: 2 });
  });
});
