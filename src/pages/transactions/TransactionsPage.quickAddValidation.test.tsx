import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

/*
 * 快速记账的三个校验失败路径:
 * 错误要用 role="alert" 播报、字段要带 aria-invalid 并关联错误文案,
 * 焦点要真的落到出错的分类 / 账户 / 金额上。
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

function resetStore(overrides: Record<string, unknown> = {}) {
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
    categories: [
      { id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 },
      { id: 'cat-shopping', name: '购物', kind: 'expense', sortOrder: 2 }
    ],
    categoryLearningRules: [],
    categoryLearningEvents: [],
    ...overrides
  } as never);
}

async function openQuickAdd() {
  render(
    <MemoryRouter initialEntries={['/transactions?quickAdd=1']}>
      <TransactionsPage />
    </MemoryRouter>
  );
  return screen.findByRole('dialog', { name: '快速新增账目' });
}

describe('交易页 · 快速记账校验无障碍', () => {
  it('未选分类时把焦点移到分类选择组并关联错误说明', async () => {
    resetStore({ categories: [] });
    const dialog = await openQuickAdd();

    fireEvent.click(within(dialog).getByRole('button', { name: '完成记账' }));

    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent('请选择分类。');
    expect(alert).toHaveAttribute('id', 'quick-add-error');
    const group = within(dialog).getByRole('radiogroup', { name: '分类' });
    expect(group).toHaveAttribute('id', 'quick-add-category');
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(group).toHaveAttribute('aria-describedby', 'quick-add-error');
    expect(group).toHaveFocus();
  });

  it('未选账户时把焦点移到账户选择框并关联错误说明', async () => {
    resetStore({ accounts: [] });
    const dialog = await openQuickAdd();

    fireEvent.click(within(dialog).getByRole('button', { name: '完成记账' }));

    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent('请选择账户。');
    const select = within(dialog).getByLabelText('账户');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select).toHaveAttribute('aria-describedby', 'quick-add-error');
    expect(select).toHaveFocus();
  });

  it('金额无效时聚焦金额输入并同时关联错误与预算提示', async () => {
    resetStore();
    const dialog = await openQuickAdd();
    const amount = within(dialog).getByLabelText('金额');
    fireEvent.change(amount, { target: { value: '' } });

    fireEvent.click(within(dialog).getByRole('button', { name: '完成记账' }));

    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent('请输入有效金额（大于 0）。');
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(amount).toHaveAttribute('aria-describedby', 'quick-add-error quick-add-budget-hint');
    expect(amount).toHaveFocus();

    fireEvent.change(amount, { target: { value: '12' } });
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(amount).not.toHaveAttribute('aria-invalid');
    expect(amount).toHaveAttribute('aria-describedby', 'quick-add-budget-hint');
  });
});
