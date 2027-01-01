import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { toLocalDateKey } from '../../shared/lib/localDate';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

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

vi.mock('../../features/auth/ui/authContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'test@example.com' }, isDemo: false })
}));

function resetStore() {
  localStorage.clear();
  const today = toLocalDateKey(new Date());
  useFinanceStore.setState({
    hasHydrated: true,
    transactions: [
      {
        id: 'tx-1',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-cash',
        amount: 10,
        date: today,
        note: '永辉超市日用品',
        tags: [],
        status: 'completed',
        adjustmentKind: 'normal'
      },
      {
        id: 'tx-2',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-cash',
        amount: 20,
        date: today,
        note: '美团外卖午餐',
        tags: [],
        status: 'completed',
        adjustmentKind: 'normal'
      }
    ],
    trashedTransactions: [],
    trashedAccounts: [],
    trashedCategories: [],
    trashedSubscriptions: [],
    balanceChangeEntries: [],
    subscriptions: [],
    accounts: [
      { id: 'acc-cash', name: '现金', type: 'cash', initialBalance: 100, balance: 70, sortOrder: 1 }
    ],
    categories: [
      { id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 },
      { id: 'cat-shopping', name: '购物', kind: 'expense', sortOrder: 2 }
    ],
    categoryLearningRules: [],
    categoryLearningEvents: []
  });
}

describe('交易页 · 批量编辑', () => {
  beforeEach(() => {
    resetStore();
  });

  it('批量修改分类后余额保持正确并逐条学习规则', async () => {
    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: '批量操作' }));
    fireEvent.click((await screen.findAllByLabelText('全选当前页'))[0]);
    const categorySelect = document.querySelector(
      '.transaction-bulk-actions select'
    ) as HTMLSelectElement;
    expect(categorySelect).toBeTruthy();
    fireEvent.change(categorySelect, { target: { value: 'cat-shopping' } });

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions.map((item) => item.categoryId)).toEqual([
        'cat-shopping',
        'cat-shopping'
      ]);
    });
    const state = useFinanceStore.getState();
    expect(state.accounts[0].balance).toBe(70);
    expect(state.categoryLearningRules).toHaveLength(2);
    expect(state.categoryLearningEvents).toHaveLength(2);
    expect(screen.getByText('已批量更新 2 条交易的分类。')).toBeTruthy();
  });
});
