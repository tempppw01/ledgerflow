import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionItem } from '../../entities/transaction/types';
import '../../i18n';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

/*
 * 交易页「检查重复账单」这条流程的页面级测试。
 *
 * 为什么值得写:这是这一页**最危险**的一条路径(覆盖会合并并删条、删除会把重复条目
 * 移入回收站),而它此前一条测试都没有。上一次改动把它从两个原生 window.confirm
 * 换成了两步 ConfirmDialog —— 原生框那版没法测试(读 mock 的实参不算测用户看到的东西),
 * 换成弹层之后才可能像下面这样按「用户点了什么、看到什么」来断言。
 *
 * 夹具用同一个 orderNo 造一组重复:分组键优先取 orderNo,最直白。
 */

// 页面需要这两样浏览器 API:matchMedia(响应式布局)与 ResizeObserver(表格列宽)。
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

// 页面要鉴权上下文;这里不测鉴权,给一个最小 user。
vi.mock('../../features/auth/ui/authContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'test@example.com' }, isDemo: false })
}));

function transaction(id: string, date: string, note: string): TransactionItem {
  return {
    id,
    type: 'expense',
    categoryId: '',
    accountId: '',
    amount: 68,
    date,
    note,
    tags: [],
    status: 'completed',
    orderNo: 'order-shared'
  };
}

function resetStore(transactions: TransactionItem[]) {
  useFinanceStore.setState({
    hasHydrated: true,
    transactions,
    trashedTransactions: [],
    trashedAccounts: [],
    trashedCategories: [],
    trashedSubscriptions: [],
    balanceChangeEntries: [],
    subscriptions: [],
    accounts: [],
    categories: []
  });
}

/** 打开导入中心 → 点「检测重复账单」。 */
function openDedupeDialog() {
  fireEvent.click(screen.getByRole('button', { name: '导入账单' }));
  fireEvent.click(screen.getByRole('button', { name: '检测重复账单' }));
}

function renderPage() {
  return render(
    <MemoryRouter>
      <TransactionsPage />
    </MemoryRouter>
  );
}

describe('交易页 · 重复账单处理', () => {
  beforeEach(() => {
    resetStore([
      transaction('tx-old', '2026-11-01', '旧的一条'),
      transaction('tx-new', '2026-11-20', '新的一条')
    ]);
  });

  it('第一步就把动作写在按钮上,而不是让人猜「确定/取消」分别代表什么', () => {
    renderPage();
    openDedupeDialog();

    // 按名字选:筛选弹层本身也是 role="dialog",只按 role 会命中两个
    const dialog = screen.getByRole('dialog', { name: '发现疑似重复账单' });
    expect(dialog).toHaveTextContent('2'); // 组内条数合计
    expect(within(dialog).getByRole('button', { name: '覆盖并合并' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '先不覆盖' })).toBeTruthy();
    // 没有任何一条数据被动过
    expect(useFinanceStore.getState().transactions).toHaveLength(2);
  });

  it('「先不覆盖」进第二步;「不处理」则什么都不发生', () => {
    renderPage();
    openDedupeDialog();
    fireEvent.click(screen.getByRole('button', { name: '先不覆盖' }));

    const dialog = screen.getByRole('dialog', { name: '删除重复账单?' });
    expect(within(dialog).getByRole('button', { name: '删除重复' })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: '不处理' }));

    expect(screen.queryByRole('dialog', { name: '删除重复账单?' })).toBeNull();
    expect(useFinanceStore.getState().transactions).toHaveLength(2);
    expect(screen.getByText(/已取消重复账单处理/)).toBeTruthy();
  });

  it('「覆盖并合并」保留最新一条,并把旧的删掉', () => {
    renderPage();
    openDedupeDialog();
    fireEvent.click(screen.getByRole('button', { name: '覆盖并合并' }));

    const remaining = useFinanceStore.getState().transactions;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('tx-new');
    expect(screen.getByText(/已完成覆盖去重/)).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: '发现疑似重复账单' })).toBeNull();
  });

  it('「删除重复」保留最早一条', () => {
    renderPage();
    openDedupeDialog();
    fireEvent.click(screen.getByRole('button', { name: '先不覆盖' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '删除重复账单?' })).getByRole('button', {
        name: '删除重复'
      })
    );

    const remaining = useFinanceStore.getState().transactions;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('tx-old');
    expect(screen.getByText(/已删除重复账单/)).toBeTruthy();
  });
});
