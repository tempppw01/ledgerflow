import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import type { TransactionItem } from '../../entities/transaction/types';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

/*
 * 账本健康检查里的「查看交易」链接会带 ?highlight=<id>。
 * 目标交易可能不在第一页;页面应先翻到它所在页,再定位 DOM 行。
 */

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  }))
});

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const scrollIntoViewMock = vi.fn();
Element.prototype.scrollIntoView = scrollIntoViewMock;

vi.mock('../../features/auth/ui/authContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'test@example.com' }, isDemo: false })
}));

function transaction(index: number): TransactionItem {
  return {
    id: `tx-${index}`,
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'acc-cash',
    amount: 10 + index,
    date: `2026-11-${String(30 - index).padStart(2, '0')}`,
    note: `记录${index}`,
    tags: [],
    status: 'completed',
    adjustmentKind: 'normal',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };
}

describe('交易页 · highlight 跨页定位', () => {
  beforeEach(() => {
    localStorage.clear();
    scrollIntoViewMock.mockClear();
    useFinanceStore.setState({
      hasHydrated: true,
      transactions: Array.from({ length: 9 }, (_, index) => transaction(index + 1)),
      trashedTransactions: [],
      trashedAccounts: [],
      trashedCategories: [],
      trashedSubscriptions: [],
      balanceChangeEntries: [],
      subscriptions: [],
      accounts: [
        { id: 'acc-cash', name: '现金', type: 'cash', initialBalance: 0, balance: 0, sortOrder: 1 }
      ],
      categories: [{ id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 }],
      categoryLearningRules: [],
      categoryLearningEvents: []
    });
  });

  it('目标交易在第二页时自动翻页并滚动到对应行', async () => {
    render(
      <MemoryRouter initialEntries={['/transactions?highlight=tx-9']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(document.getElementById('transaction-row-tx-9')).toBeTruthy();
    });
    await waitFor(() => {
      expect(scrollIntoViewMock).toHaveBeenCalled();
    });
    expect(document.getElementById('transaction-row-tx-9')?.textContent).toContain('记录9');
  });
});
