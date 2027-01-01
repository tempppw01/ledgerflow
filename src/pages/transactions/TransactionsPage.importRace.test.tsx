import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

const parseBillMock = vi.hoisted(() => vi.fn());

vi.mock('../../shared/lib/billImport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../shared/lib/billImport')>();
  return { ...actual, parseBillFileToTransactionsDetailed: parseBillMock };
});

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

const header =
  '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注';
const firstCsv = [
  header,
  '2026-11-24 18:46:13,商户消费,第一家商户,日用品,支出,120.00,零钱,支付成功,F1,FB1,第一笔'
].join('\n');
const secondCsv = [
  header,
  '2026-11-23 12:10:00,商户消费,第二家商户,停车费,支出,8.00,零钱,支付成功,S1,SB1,第二笔'
].join('\n');

function makeFile(name: string, csv: string) {
  return {
    name,
    arrayBuffer: async () => new TextEncoder().encode(csv).buffer
  } as unknown as File;
}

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
      { id: 'cat-shopping', name: '购物', kind: 'expense', sortOrder: 2 },
      { id: 'cat-transport', name: '交通', kind: 'expense', sortOrder: 3 }
    ],
    categoryLearningRules: [],
    categoryLearningEvents: []
  });
}

describe('交易页 · 连续选择导入文件的竞态', () => {
  beforeEach(() => {
    parseBillMock.mockReset();
    resetStore();
  });

  it('较慢的旧文件解析晚到时不覆盖新文件的预检', async () => {
    const actualBillImport = await vi.importActual<typeof import('../../shared/lib/billImport')>(
      '../../shared/lib/billImport'
    );
    let releaseFirst: () => void = () => undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    vi.mocked(parseBillMock).mockImplementation(
      async (input: Parameters<typeof actualBillImport.parseBillFileToTransactionsDetailed>[0]) => {
        if (input.file.name === 'first.csv') {
          await firstGate;
        }
        return actualBillImport.parseBillFileToTransactionsDetailed(input);
      }
    );

    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <TransactionsPage />
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole('button', { name: '导入账单' }));
    fireEvent.click(screen.getByRole('button', { name: '导入微信' }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;

    fireEvent.change(fileInput, { target: { files: [makeFile('first.csv', firstCsv)] } });
    await waitFor(() => {
      expect(parseBillMock).toHaveBeenCalledTimes(1);
    });
    fireEvent.change(fileInput, { target: { files: [makeFile('second.csv', secondCsv)] } });

    const dialog = await screen.findByRole('dialog', { name: '第 2 步：导入预检确认' });
    expect(dialog.textContent).toContain('second.csv');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认进入第 3 步（写入账本）' }));
    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(1);
    });
    expect(useFinanceStore.getState().transactions[0].note).toContain('第二家商户');

    await act(async () => {
      releaseFirst();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('dialog', { name: '第 2 步：导入预检确认' })).toBeNull();
    expect(useFinanceStore.getState().transactions[0].note).toContain('第二家商户');
  });
});
