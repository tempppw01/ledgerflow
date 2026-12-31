import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import type { TransactionItem } from '../../../entities/transaction/types';
import { computeAccountBalances } from '../../../shared/lib/ledgerCore';
import { useFinanceStore } from '../../../shared/store/useFinanceStore';
import { useAppPreferences } from '../../../shared/store/useAppPreferences';
import { downloadBeancountFile } from '../../../shared/lib/beancountExport';
import { downloadLedgerAuditFile } from '../../../shared/lib/ledgerAuditExport';
import { LedgerHealthPanel } from './LedgerHealthPanel';

vi.mock('../../../shared/lib/beancountExport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../shared/lib/beancountExport')>();
  return { ...actual, downloadBeancountFile: vi.fn() };
});

vi.mock('../../../shared/lib/ledgerAuditExport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../shared/lib/ledgerAuditExport')>();
  return { ...actual, downloadLedgerAuditFile: vi.fn() };
});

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
    status: 'completed',
    adjustmentKind: 'normal',
    ...overrides
  };
}

function setup(transactions: TransactionItem[]) {
  const rawAccounts = [
    { id: 'acc-cash', name: '现金', type: 'cash' as const, initialBalance: 1000, sortOrder: 1 }
  ];
  useFinanceStore.setState({
    hasHydrated: true,
    accounts: computeAccountBalances(rawAccounts, transactions),
    categories: [{ id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 }],
    transactions,
    trashedTransactions: []
  });
  useAppPreferences.setState({ baseCurrency: 'CNY' });
}

describe('LedgerHealthPanel', () => {
  beforeEach(() => {
    vi.mocked(downloadBeancountFile).mockClear();
    vi.mocked(downloadLedgerAuditFile).mockClear();
    localStorage.clear();
  });

  it('健康账本显示通过,并可下载 .beancount 文件', () => {
    setup([tx()]);
    render(<LedgerHealthPanel />);

    expect(screen.getByText('账本健康检查')).toBeTruthy();
    expect(screen.getByText('通过')).toBeTruthy();
    expect(screen.getByText('已核对 1 张复式分录与 1 个账户余额。')).toBeTruthy();

    const exportButton = screen.getByRole('button', { name: '导出 Beancount' });
    expect((exportButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(exportButton);

    expect(downloadBeancountFile).toHaveBeenCalledTimes(1);
    const result = vi.mocked(downloadBeancountFile).mock.calls[0][0];
    expect(result.filename).toMatch(/^ledgerflow-\d{4}-\d{2}-\d{2}\.beancount$/);
    expect(result.text).toContain('option "operating_currency" "CNY"');
    expect(
      screen.getAllByRole('status').some((node) => /已导出/.test(node.textContent || ''))
    ).toBe(true);
  });

  it('发现审计错误时列出问题并禁用导出', () => {
    setup([
      tx({ id: 'orphan', adjustmentKind: 'refund', refundOfTransactionId: 'missing', amount: 10 })
    ]);
    render(<LedgerHealthPanel />);

    expect(screen.getByText('发现 1 个错误')).toBeTruthy();
    expect(screen.getByText('错误')).toBeTruthy();
    expect(screen.getByText(/退款\/冲正引用的原交易不存在/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '查看交易：午餐' }).getAttribute('href')).toBe(
      '/transactions?highlight=orphan'
    );
    const exportButton = screen.getByRole('button', {
      name: '导出 Beancount'
    }) as HTMLButtonElement;
    expect(exportButton.disabled).toBe(true);
    expect(exportButton.title).toContain('请先修正审计错误');

    const auditButton = screen.getByRole('button', {
      name: '下载审计报告'
    }) as HTMLButtonElement;
    expect(auditButton.disabled).toBe(false);
    fireEvent.click(auditButton);
    expect(downloadLedgerAuditFile).toHaveBeenCalledTimes(1);
    const auditResult = vi.mocked(downloadLedgerAuditFile).mock.calls[0][0];
    expect(auditResult.filename).toMatch(/^ledgerflow-audit-\d{4}-\d{2}-\d{2}\.json$/);
    expect(auditResult.text).toContain('"ok": false');
    expect(
      screen.getAllByRole('status').some((node) => /已导出审计报告/.test(node.textContent || ''))
    ).toBe(true);
  });

  it('只有提醒时仍算通过并允许导出', () => {
    setup([tx({ id: 'unlinked', adjustmentKind: 'refund', amount: 10 })]);
    render(<LedgerHealthPanel />);

    expect(screen.getByText('通过（1 条提醒）')).toBeTruthy();
    expect(screen.getByText('提醒')).toBeTruthy();
    expect(screen.getByText(/退款\/冲正未关联原交易/)).toBeTruthy();
    const exportButton = screen.getByRole('button', {
      name: '导出 Beancount'
    }) as HTMLButtonElement;
    expect(exportButton.disabled).toBe(false);
  });

  it('问题超过 5 项时可展开查看其余全部问题', () => {
    setup(
      Array.from({ length: 7 }, (_, index) =>
        tx({ id: `tx-${index}`, categoryId: 'cat-missing', note: `记录${index}` })
      )
    );
    render(<LedgerHealthPanel />);

    expect(screen.getByText('通过（7 条提醒）')).toBeTruthy();
    expect(screen.getByText('查看其余 2 项问题')).toBeTruthy();
    expect(screen.getByText('交易引用了不存在的分类：“记录0”')).toBeTruthy();
    expect(
      document.querySelectorAll('.ledger-health-more-details .ledger-health-issues li')
    ).toHaveLength(2);
  });

  it('账户类问题显示账户名称而不是内部 id', () => {
    setup([tx()]);
    useFinanceStore.setState({
      accounts: useFinanceStore.getState().accounts.map((item) => ({
        ...item,
        balance: 123
      }))
    });
    render(<LedgerHealthPanel />);

    expect(screen.getByText('发现 1 个错误')).toBeTruthy();
    expect(screen.getByText('账户余额与流水重算结果不一致：“现金”')).toBeTruthy();
    expect(screen.getByRole('link', { name: '查看账户：现金' }).getAttribute('href')).toBe(
      '/categories-accounts?highlight=acc-cash'
    );
  });
});
