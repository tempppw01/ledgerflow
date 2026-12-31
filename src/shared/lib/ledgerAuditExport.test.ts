import { describe, expect, it } from 'vitest';
import type { Account } from '../../entities/account/types';
import type { Category } from '../../entities/category/types';
import type { TransactionItem } from '../../entities/transaction/types';
import { computeAccountBalances } from './ledgerCore';
import { buildLedgerAuditExport } from './ledgerAuditExport';

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acc-cash',
    name: '现金',
    type: 'cash',
    initialBalance: 1000,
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
    date: '2026-12-01',
    note: '午餐',
    tags: [],
    source: 'manual',
    status: 'completed',
    adjustmentKind: 'normal',
    ...overrides
  };
}

const categories: Category[] = [{ id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 }];

describe('buildLedgerAuditExport', () => {
  it('健康账本导出包含计数、借贷合计、问题与账户余额的确定性 JSON', () => {
    const transactions = [tx()];
    const accounts = computeAccountBalances([account()], transactions);
    const result = buildLedgerAuditExport({
      accounts,
      categories,
      transactions,
      currency: 'USD',
      exportedAt: new Date(2027, 0, 2, 12, 0, 0)
    });

    expect(result.filename).toBe('ledgerflow-audit-2027-01-02.json');
    expect(result.report.ok).toBe(true);
    expect(result.text.endsWith('\n')).toBe(true);
    expect(JSON.parse(result.text)).toMatchObject({
      schema: 'ledgerflow-audit-report@1',
      generatedAt: new Date(2027, 0, 2, 12, 0, 0).toISOString(),
      currency: 'USD',
      ok: true,
      counts: {
        transactions: 1,
        skippedTransactions: 0,
        journals: 1,
        postings: 2,
        errors: 0,
        warnings: 0
      },
      accountBalances: { 'acc-cash': 900 }
    });
  });

  it('审计有错误时仍导出报告,方便排查坏账', () => {
    const transactions = [
      tx({
        id: 'orphan-refund',
        adjustmentKind: 'refund',
        refundOfTransactionId: 'missing-original',
        amount: 10
      })
    ];
    const accounts = computeAccountBalances([account()], transactions);
    const result = buildLedgerAuditExport({
      accounts,
      categories,
      transactions,
      exportedAt: new Date(2027, 0, 2, 12, 0, 0)
    });

    expect(result.report.ok).toBe(false);
    const payload = JSON.parse(result.text);
    expect(payload.ok).toBe(false);
    expect(payload.counts.errors).toBeGreaterThanOrEqual(1);
    expect(payload.issues).toContainEqual(
      expect.objectContaining({ code: 'ORPHAN_REFUND', severity: 'error' })
    );
  });
});
