import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { DatabaseSettingsPage } from './DatabaseSettingsPage';

/*
 * 数据与备份页的账单导入是第二条导入入口。
 * 这里钉住它与交易页导入相同的口径:只有真正写进账本且采用来源分类的行
 * 才累计规则应用次数;连续选文件时旧文件解析晚到不能覆盖/写入新导入。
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

const header =
  '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注';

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
        createdAt: '2026-11-01T00:00:00.000Z',
        lastAppliedAt: '2026-11-01T00:00:00.000Z'
      }
    ],
    categoryLearningEvents: []
  });
}

function makeCsvFile(text: string, name = 'wechat-bill.csv') {
  return {
    name,
    arrayBuffer: async () => new TextEncoder().encode(text).buffer
  } as unknown as File;
}

function openBillImportTab() {
  render(<DatabaseSettingsPage />);
  fireEvent.click(screen.getByRole('button', { name: '账单导入' }));
  return screen.getByLabelText('导入账单文件') as HTMLInputElement;
}

describe('数据与备份页 · 账单导入', () => {
  beforeEach(() => {
    resetStore();
  });

  it('规则应用次数只计入实际采用来源分类的新增行', async () => {
    useFinanceStore.setState({
      transactions: [
        {
          id: 'tx-existing',
          type: 'expense',
          categoryId: 'cat-food',
          accountId: 'acc-cash',
          amount: 120,
          date: '2026-11-24',
          note: '旧备注',
          source: 'wechat',
          orderNo: 'A2',
          merchantOrderNo: 'B2',
          tags: ['微信导入'],
          status: 'completed',
          adjustmentKind: 'normal'
        }
      ]
    });
    const input = openBillImportTab();
    const csv = [
      header,
      '2026-11-24 18:46:13,商户消费,永辉超市,日用品,支出,88.00,零钱,支付成功,A1,B1,周末采购',
      '2026-11-24 12:00:00,商户消费,永辉超市,日用品,支出,120.00,零钱,支付成功,A2,B2,新备注'
    ].join('\n');

    fireEvent.click(screen.getByRole('button', { name: '导入微信账单' }));
    fireEvent.change(input, { target: { files: [makeCsvFile(csv)] } });

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(2);
    });
    const saved = useFinanceStore.getState().transactions;
    expect(saved.find((item) => item.orderNo === 'A1')?.categoryId).toBe('cat-shopping');
    // 更新已有流水保留原分类:来源规则没有决定这行的分类,不能计数。
    expect(saved.find((item) => item.id === 'tx-existing')?.categoryId).toBe('cat-food');
    expect(useFinanceStore.getState().categoryLearningRules[0].appliedCount).toBe(1);
    expect(await screen.findByText(/微信账单导入成功：新增 1 条，更新 1 条/)).toBeTruthy();
  });

  it('旧文件解析晚到时不写入账本,也不覆盖新文件的导入结果', async () => {
    const input = openBillImportTab();
    let releaseFirst: (() => void) | null = null;
    const firstBuffer = new TextEncoder().encode(
      [
        header,
        '2026-11-24 18:46:13,商户消费,第一家商户,日用品,支出,66.00,零钱,支付成功,C1,D1,旧文件'
      ].join('\n')
    ).buffer as ArrayBuffer;
    const slowFile = {
      name: 'slow.csv',
      arrayBuffer: () =>
        new Promise<ArrayBuffer>((resolve) => {
          releaseFirst = () => resolve(firstBuffer);
        })
    } as unknown as File;

    fireEvent.click(screen.getByRole('button', { name: '导入微信账单' }));
    fireEvent.change(input, { target: { files: [slowFile] } });
    await waitFor(() => expect(releaseFirst).not.toBeNull());

    fireEvent.click(screen.getByRole('button', { name: '导入支付宝账单' }));
    const fastCsv = [
      header,
      '2026-11-25 09:00:00,商户消费,第二家商户,日用品,支出,20.00,零钱,支付成功,E1,F1,新文件'
    ].join('\n');
    fireEvent.change(input, { target: { files: [makeCsvFile(fastCsv, 'fast.csv')] } });

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(1);
    });
    expect(useFinanceStore.getState().transactions[0].note).toContain('第二家商户');

    await act(async () => {
      releaseFirst?.();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(useFinanceStore.getState().transactions).toHaveLength(1);
    expect(useFinanceStore.getState().transactions[0].note).toContain('第二家商户');
  });

  it('备份恢复期间禁用账单导入与导出入口,完成后恢复', async () => {
    let releaseRead: ((text: string) => void) | null = null;
    const backupFile = {
      name: 'backup.json',
      size: 16,
      type: 'application/json',
      text: () =>
        new Promise<string>((resolve) => {
          releaseRead = resolve;
        })
    } as unknown as File;
    render(<DatabaseSettingsPage />);
    const backupInput = screen.getByLabelText('导入 JSON 备份') as HTMLInputElement;
    fireEvent.change(backupInput, { target: { files: [backupFile] } });
    await waitFor(() => expect(releaseRead).not.toBeNull());
    expect(screen.getByRole('button', { name: '导出备份文件' })).toBeDisabled();

    // 备份读取还在途时切到账单导入页:导入入口与模式选择都应禁用,避免并发写入。
    fireEvent.click(screen.getByRole('button', { name: '账单导入' }));
    expect(screen.getByRole('button', { name: '导入微信账单' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '导入支付宝账单' })).toBeDisabled();
    expect(screen.getByLabelText('账单导入模式')).toBeDisabled();

    await act(async () => {
      releaseRead?.('{}');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '导入微信账单' })).toBeEnabled();
    });
    expect(screen.getByRole('button', { name: '导入支付宝账单' })).toBeEnabled();
    expect(screen.getByLabelText('账单导入模式')).toBeEnabled();
  });

  it('WebDAV 备份失败时把状态提示放入状态区', async () => {
    render(<DatabaseSettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'WebDAV' }));
    fireEvent.click(screen.getByRole('button', { name: '展开配置' }));
    fireEvent.click(screen.getByRole('button', { name: '立即备份' }));

    const status = await screen.findByText('备份失败');
    expect(status).toHaveAttribute('role', 'status');
  });
});
