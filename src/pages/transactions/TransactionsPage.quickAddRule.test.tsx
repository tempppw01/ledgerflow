import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

/*
 * 快速记账里的规则建议:
 * 备注命中学习/手动规则时,在不自动改分类的前提下给出一键采用入口。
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
    categoryLearningRules: [
      {
        id: 'rule-supermarket',
        token: '永辉超市',
        type: 'expense',
        categoryId: 'cat-shopping',
        hitCount: 2,
        minAmount: 40,
        maxAmount: 200,
        createdAt: '2026-11-01T00:00:00.000Z',
        lastAppliedAt: '2026-11-01T00:00:00.000Z'
      }
    ],
    categoryLearningEvents: []
  });
}

describe('交易页 · 快速记账规则建议', () => {
  it('输入备注后展示命中规则的分类建议,点击使用才切换分类', async () => {
    resetStore();
    render(
      <MemoryRouter initialEntries={['/transactions?quickAdd=1']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    const dialog = await screen.findByRole('dialog', { name: '快速新增账目' });
    const foodRadio = dialog.querySelector(
      'input[name="quick-category"][value="cat-food"]'
    ) as HTMLInputElement;
    const shoppingRadio = dialog.querySelector(
      'input[name="quick-category"][value="cat-shopping"]'
    ) as HTMLInputElement;
    expect(foodRadio.checked).toBe(true);
    expect(shoppingRadio.checked).toBe(false);

    fireEvent.change(within(dialog).getByLabelText('金额'), {
      target: { value: '20' }
    });
    fireEvent.change(within(dialog).getByLabelText('备注'), {
      target: { value: '永辉超市日用品' }
    });
    expect(within(dialog).queryByText(/规则建议：/)).toBeNull();

    fireEvent.change(within(dialog).getByLabelText('金额'), {
      target: { value: '50' }
    });
    expect(await within(dialog).findByText('规则建议：购物（命中“永辉超市”）')).toBeTruthy();
    // 只是建议,用户没点「使用」之前分类不变
    expect(foodRadio.checked).toBe(true);
    expect(shoppingRadio.checked).toBe(false);

    fireEvent.click(within(dialog).getByRole('button', { name: '使用' }));
    expect(shoppingRadio.checked).toBe(true);
    expect(foodRadio.checked).toBe(false);
    expect(within(dialog).queryByText(/规则建议：/)).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: '完成记账' }));
    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(1);
    });
    expect(useFinanceStore.getState().categoryLearningRules[0].appliedCount).toBe(1);
  });

  it('采用金额区间规则后改到区间外,保存时不再累计应用次数', async () => {
    resetStore();
    render(
      <MemoryRouter initialEntries={['/transactions?quickAdd=1']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    const dialog = await screen.findByRole('dialog', { name: '快速新增账目' });
    const shoppingRadio = dialog.querySelector(
      'input[name="quick-category"][value="cat-shopping"]'
    ) as HTMLInputElement;
    fireEvent.change(within(dialog).getByLabelText('金额'), { target: { value: '50' } });
    fireEvent.change(within(dialog).getByLabelText('备注'), {
      target: { value: '永辉超市日用品' }
    });
    expect(await within(dialog).findByText('规则建议：购物（命中“永辉超市”）')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '使用' }));
    expect(shoppingRadio.checked).toBe(true);

    fireEvent.change(within(dialog).getByLabelText('金额'), { target: { value: '500' } });
    expect(within(dialog).queryByText(/规则建议：/)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: '完成记账' }));

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(1);
    });
    expect(useFinanceStore.getState().categoryLearningRules[0].appliedCount).toBeUndefined();
  });

  it('打开抽屉时焦点落在金额框,保存后「再记一笔」把焦点交回金额框', async () => {
    resetStore();
    render(
      <MemoryRouter initialEntries={['/transactions?quickAdd=1']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    const dialog = await screen.findByRole('dialog', { name: '快速新增账目' });
    const amount = within(dialog).getByLabelText('金额');
    expect(document.activeElement).toBe(amount);

    fireEvent.change(amount, { target: { value: '18' } });
    const saveNext = within(dialog).getByRole('button', { name: '再记一笔' });
    saveNext.focus();
    fireEvent.click(saveNext);

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(1);
    });
    expect(document.activeElement).toBe(amount);
  });

  it('焦点在备注里按 Escape 也能关闭抽屉', async () => {
    resetStore();
    render(
      <MemoryRouter initialEntries={['/transactions?quickAdd=1']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    const dialog = await screen.findByRole('dialog', { name: '快速新增账目' });
    const note = within(dialog).getByLabelText('备注') as HTMLTextAreaElement;
    note.focus();
    fireEvent.change(note, { target: { value: '写了一半的备注' } });
    expect(document.activeElement).toBe(note);

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(useFinanceStore.getState().transactions).toHaveLength(0);
  });

  it('焦点在备注里按 Ctrl+Enter 直接完成记账', async () => {
    resetStore();
    render(
      <MemoryRouter initialEntries={['/transactions?quickAdd=1']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    const dialog = await screen.findByRole('dialog', { name: '快速新增账目' });
    fireEvent.change(within(dialog).getByLabelText('金额'), { target: { value: '18' } });
    const note = within(dialog).getByLabelText('备注') as HTMLTextAreaElement;
    note.focus();
    fireEvent.change(note, { target: { value: '外卖' } });

    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(1);
    });
    expect(useFinanceStore.getState().transactions[0]).toMatchObject({ amount: 18, note: '外卖' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
