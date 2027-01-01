import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { toLocalDateKey } from '../../shared/lib/localDate';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

/*
 * 删除交易后的「撤销」:移入回收站后可以在提示条上直接恢复,
 * 恢复的是原交易(含随原交易一起进回收站的退款),不是重新记一笔。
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
        note: '早餐',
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
        note: '午餐',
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

describe('交易页 · 删除后撤销', () => {
  beforeEach(() => {
    resetStore();
  });

  it('批量移入回收站后,提示条上的「撤销」把交易原样恢复', async () => {
    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: '批量操作' }));
    fireEvent.click((await screen.findAllByLabelText('全选当前页'))[0]);
    fireEvent.click(screen.getByRole('button', { name: '删除所选' }));

    const confirmDialog = await screen.findByRole('dialog', { name: '确认批量移入回收站' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '确认移入回收站' }));

    await waitFor(() => expect(useFinanceStore.getState().transactions).toHaveLength(0));
    expect(useFinanceStore.getState().trashedTransactions).toHaveLength(2);
    expect(screen.getByText('已将 2 条交易移入回收站。')).toBeTruthy();
    const removedToast = document.querySelector('.toast') as HTMLElement;
    expect(removedToast).toHaveTextContent('已将 2 条交易移入回收站。');
    expect(removedToast).toHaveFocus();

    const undoButton = screen.getByRole('button', { name: '撤销' });
    fireEvent.click(undoButton);

    await waitFor(() => expect(useFinanceStore.getState().transactions).toHaveLength(2));
    const state = useFinanceStore.getState();
    expect(state.trashedTransactions).toHaveLength(0);
    expect(state.accounts[0].balance).toBe(70);
    expect(screen.getByText('已恢复 2 条交易。')).toBeTruthy();
    const restoredToast = document.querySelector('.toast') as HTMLElement;
    expect(restoredToast).toHaveTextContent('已恢复 2 条交易。');
    expect(restoredToast).toHaveFocus();
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull();
  });
});
