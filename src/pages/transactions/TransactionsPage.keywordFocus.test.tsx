import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

/*
 * 全局快捷键「/」带着 { focusKeyword: true } 跳到交易页时,
 * 页面要把焦点交给关键词输入框,并清掉这次性 state(否则后退会再抢一次焦点)。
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

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-state">{JSON.stringify(location.state)}</output>;
}

describe('交易页 · 快捷键 / 聚焦搜索', () => {
  it('带着 focusKeyword 进入时聚焦并全选关键词输入框,随后清掉 state', async () => {
    localStorage.clear();
    useFinanceStore.setState({
      hasHydrated: true,
      transactions: [],
      trashedTransactions: [],
      trashedAccounts: [],
      trashedCategories: [],
      trashedSubscriptions: [],
      balanceChangeEntries: [],
      subscriptions: [],
      accounts: [
        { id: 'acc-cash', name: '现金', type: 'cash', initialBalance: 0, balance: 0, sortOrder: 1 }
      ],
      categories: [{ id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 }]
    });

    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/transactions', search: '', state: { focusKeyword: true } }]}
      >
        <TransactionsPage />
        <LocationProbe />
      </MemoryRouter>
    );

    const keywordInput = screen.getByLabelText('关键词') as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(keywordInput));
    expect(keywordInput.selectionStart).toBe(keywordInput.value.length);
    await waitFor(() => expect(screen.getByTestId('location-state').textContent).toBe('null'));
  });
});
