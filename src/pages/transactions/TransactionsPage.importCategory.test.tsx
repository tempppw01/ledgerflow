import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

/*
 * 导入预检的页面级回归:
 * 旧实现解析完账单后,又用交易页里一份静态关键词表覆盖了分类,
 * 导致「规则命中 A → 预检展示 B → 写入 B」。
 * 这里从上传文件一路走到确认写入,钉住分类与来源不被二次覆盖。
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

const header =
  '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注';
const csv = [
  header,
  '2026-11-24 18:46:13,商户消费,永辉超市,日用品,支出,120.00,零钱,支付成功,A1,B1,周末采购',
  '2026-11-23 12:10:00,商户消费,智慧停车,停车费,支出,8.00,零钱,支付成功,A2,B2,/',
  '2026-11-22 09:00:00,商户消费,某不知名小店,说不清,支出,5.00,零钱,支付成功,A3,B3,/',
  '2026-11-21 08:00:00,转账,某人,零钱提现,/,50.00,零钱,支付成功,A4,B4,/'
].join('\n');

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

function renderPage() {
  return render(
    <MemoryRouter>
      <TransactionsPage />
    </MemoryRouter>
  );
}

describe('交易页 · 账单导入分类与来源', () => {
  beforeEach(() => {
    resetStore();
  });

  it('学习规则在预检和写入时都不会被旧关键词表覆盖,并显示分类来源统计', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: '导入账单' }));
    fireEvent.click(screen.getByRole('button', { name: '导入微信' }));

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    const file = {
      name: 'wechat-bill.csv',
      arrayBuffer: async () => new TextEncoder().encode(csv).buffer
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const dialog = await screen.findByRole('dialog', { name: '第 2 步：导入预检确认' });
    expect(within(dialog).getByText('规则命中“永辉超市” → 购物')).toBeTruthy();
    expect(within(dialog).getByText('关键词推断 → 交通')).toBeTruthy();
    expect(within(dialog).getByText('默认分类 → 餐饮')).toBeTruthy();
    expect(within(dialog).getByText('分类来源：规则 1 条 · 关键词 1 条 · 默认 1 条')).toBeTruthy();
    expect(within(dialog).getByText('其中 1 条为不计收支/转账行，已跳过。')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: '确认进入第 3 步（写入账本）' }));

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(3);
    });
    const saved = useFinanceStore.getState().transactions;
    expect(saved.find((item) => item.note?.includes('永辉超市'))?.categoryId).toBe('cat-shopping');
    expect(saved.find((item) => item.note?.includes('智慧停车'))?.categoryId).toBe('cat-transport');
    expect(saved.find((item) => item.note?.includes('某不知名小店'))?.categoryId).toBe('cat-food');
    expect(useFinanceStore.getState().categoryLearningRules[0].appliedCount).toBe(1);

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });
    fireEvent.click(screen.getByRole('button', { name: '复制报告' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const report = String(writeText.mock.calls[0][0]);
    expect(report).toContain('写入分类来源：规则 1 条 · 关键词 1 条 · 默认 1 条');
    expect(report).toContain('不计收支/转账跳过：1 条');
  });

  it('导入完成报告只统计实际写入行的分类来源,不含跳过的重复行', async () => {
    useFinanceStore.setState({
      transactions: [
        {
          id: 'tx-existing-row',
          type: 'expense',
          categoryId: 'cat-food',
          accountId: 'acc-cash',
          amount: 120,
          date: '2026-11-24',
          note: '永辉超市 · 日用品 · 周末采购',
          source: 'wechat',
          orderNo: 'A1',
          merchantOrderNo: 'B1',
          tags: ['微信导入'],
          status: 'completed',
          adjustmentKind: 'normal'
        }
      ]
    });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '导入账单' }));
    fireEvent.click(screen.getByRole('button', { name: '导入微信' }));

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      name: 'wechat-bill.csv',
      arrayBuffer: async () => new TextEncoder().encode(csv).buffer
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const dialog = await screen.findByRole('dialog', { name: '第 2 步：导入预检确认' });
    // 预检仍展示所有解析行的来源:规则 1 / 关键词 1 / 默认 1
    expect(within(dialog).getByText('分类来源：规则 1 条 · 关键词 1 条 · 默认 1 条')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '确认进入第 3 步（写入账本）' }));

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(3);
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });
    fireEvent.click(screen.getByRole('button', { name: '复制报告' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const report = String(writeText.mock.calls[0][0]);
    // 首行重复被跳过,只有关键词行与默认行真正写入
    expect(report).toContain('写入分类来源：规则 0 条 · 关键词 1 条 · 默认 1 条');
    expect(report).toContain('跳过重复 1 条');
  });

  it('更新已有流水保留原分类时不计规则应用次数,报告单列保留原分类', async () => {
    useFinanceStore.setState({
      transactions: [
        {
          id: 'tx-existing-row',
          type: 'expense',
          categoryId: 'cat-food',
          accountId: 'acc-cash',
          amount: 120,
          date: '2026-11-24',
          note: '旧备注',
          source: 'wechat',
          orderNo: 'A1',
          merchantOrderNo: 'B1',
          tags: ['微信导入'],
          status: 'completed',
          adjustmentKind: 'normal'
        }
      ]
    });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '导入账单' }));
    fireEvent.click(screen.getByRole('button', { name: '导入微信' }));

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      name: 'wechat-bill.csv',
      arrayBuffer: async () => new TextEncoder().encode(csv).buffer
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const dialog = await screen.findByRole('dialog', { name: '第 2 步：导入预检确认' });
    expect(within(dialog).getByText('其中 1 条更新会保留原分类，不采用来源分类。')).toBeTruthy();
    expect(within(dialog).getByText('保留原分类 → 餐饮')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '确认进入第 3 步（写入账本）' }));

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(3);
    });
    const existing = useFinanceStore
      .getState()
      .transactions.find((item) => item.id === 'tx-existing-row');
    expect(existing?.categoryId).toBe('cat-food');
    expect(useFinanceStore.getState().categoryLearningRules[0].appliedCount).toBeUndefined();

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });
    fireEvent.click(screen.getByRole('button', { name: '复制报告' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const report = String(writeText.mock.calls[0][0]);
    expect(report).toContain('写入分类来源：规则 0 条 · 关键词 1 条 · 默认 1 条');
    expect(report).toContain('保留原分类：1 条');
  });

  it('预检解析结果可按“保留原分类”来源筛选', async () => {
    useFinanceStore.setState({
      transactions: [
        {
          id: 'tx-keep-category',
          type: 'expense',
          categoryId: 'cat-food',
          accountId: 'acc-cash',
          amount: 120,
          date: '2026-11-24',
          note: '旧备注',
          source: 'wechat',
          orderNo: 'A1',
          merchantOrderNo: 'B1',
          tags: ['微信导入'],
          status: 'completed',
          adjustmentKind: 'normal'
        }
      ]
    });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '导入账单' }));
    fireEvent.click(screen.getByRole('button', { name: '导入微信' }));

    const sixRowsCsv = [
      header,
      '2026-11-24 18:46:13,商户消费,永辉超市,日用品,支出,120.00,零钱,支付成功,A1,B1,周末采购',
      ...Array.from(
        { length: 5 },
        (_, index) =>
          `2026-11-${String(23 - index).padStart(2, '0')} 12:10:00,商户消费,商家${index},商品,支出,${10 + index}.00,零钱,支付成功,D${index},E${index},备注${index}`
      )
    ].join('\n');
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      name: 'six-rows.csv',
      arrayBuffer: async () => new TextEncoder().encode(sixRowsCsv).buffer
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const dialog = await screen.findByRole('dialog', { name: '第 2 步：导入预检确认' });
    fireEvent.change(within(dialog).getByLabelText('按分类来源筛选'), {
      target: { value: 'preserved' }
    });
    expect(within(dialog).getByText('显示 1 / 6 条')).toBeTruthy();
    const rows = dialog.querySelectorAll('.import-confirm-all-row');
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector('.import-confirm-all-index')?.textContent).toBe('1');
    expect(rows[0].textContent).toContain('保留原分类 → 餐饮');
  });

  it('确认时待更新流水已消失则不计更新与规则应用', async () => {
    useFinanceStore.setState({
      transactions: [
        {
          id: 'tx-vanished',
          type: 'expense',
          categoryId: '',
          accountId: 'acc-cash',
          amount: 120,
          date: '2026-11-24',
          note: '旧备注',
          source: 'wechat',
          orderNo: 'A1',
          merchantOrderNo: 'B1',
          tags: ['微信导入'],
          status: 'completed',
          adjustmentKind: 'normal'
        }
      ]
    });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '导入账单' }));
    fireEvent.click(screen.getByRole('button', { name: '导入微信' }));

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      name: 'wechat-bill.csv',
      arrayBuffer: async () => new TextEncoder().encode(csv).buffer
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const dialog = await screen.findByRole('dialog', { name: '第 2 步：导入预检确认' });
    // 模拟预览期间目标流水被删除/被同步移除
    await act(async () => {
      useFinanceStore.setState({ transactions: [] });
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '确认进入第 3 步（写入账本）' }));

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(2);
    });
    expect(useFinanceStore.getState().categoryLearningRules[0].appliedCount).toBeUndefined();

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });
    fireEvent.click(screen.getByRole('button', { name: '复制报告' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const report = String(writeText.mock.calls[0][0]);
    expect(report).toContain('结果：新增 2 条，更新 0 条');
    expect(report).toContain('写入分类来源：规则 0 条 · 关键词 1 条 · 默认 1 条');
  });

  it('超过 5 条时提供可展开的全部解析结果,并保留每行分类来源', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '导入账单' }));
    fireEvent.click(screen.getByRole('button', { name: '导入微信' }));

    const manyCsv = [
      header,
      ...Array.from(
        { length: 7 },
        (_, index) =>
          `2026-11-${String(20 - index).padStart(2, '0')} 10:00:00,商户消费,商家${index},商品,支出,${10 + index}.00,零钱,支付成功,B${index},C${index},备注${index}`
      )
    ].join('\n');
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      name: 'many-rows.csv',
      arrayBuffer: async () => new TextEncoder().encode(manyCsv).buffer
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const dialog = await screen.findByRole('dialog', { name: '第 2 步：导入预检确认' });
    expect(within(dialog).getByText('查看全部 7 条解析结果')).toBeTruthy();
    expect(within(dialog).queryByText('仅显示前 7 条，共 7 条。')).toBeNull();
    expect(dialog.querySelectorAll('.import-confirm-all-row')).toHaveLength(7);
    expect(
      dialog.querySelectorAll('.import-confirm-all-row .import-confirm-row-origin')
    ).toHaveLength(7);

    fireEvent.change(within(dialog).getByLabelText('筛选解析结果'), {
      target: { value: '备注1' }
    });
    expect(within(dialog).getByText('显示 1 / 7 条')).toBeTruthy();
    expect(dialog.querySelectorAll('.import-confirm-all-row')).toHaveLength(1);
    expect(
      dialog.querySelector('.import-confirm-all-row .import-confirm-all-index')?.textContent
    ).toBe('2');

    fireEvent.change(within(dialog).getByLabelText('筛选解析结果'), {
      target: { value: '' }
    });
    fireEvent.change(within(dialog).getByLabelText('按分类来源筛选'), {
      target: { value: 'rule' }
    });
    expect(within(dialog).getByText('显示 0 / 7 条')).toBeTruthy();
    expect(within(dialog).getByText('没有符合筛选条件的解析结果。')).toBeTruthy();
  });

  it('超过 200 条时仍可在全部解析结果中筛选,并保留原始行号', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '导入账单' }));
    fireEvent.click(screen.getByRole('button', { name: '导入微信' }));

    const manyCsv = [
      header,
      ...Array.from(
        { length: 205 },
        (_, index) =>
          `2026-11-20 10:00:00,商户消费,商家${index},商品,支出,${10 + index}.00,零钱,支付成功,B${index},C${index},备注${index}`
      )
    ].join('\n');
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      name: 'many-rows.csv',
      arrayBuffer: async () => new TextEncoder().encode(manyCsv).buffer
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const dialog = await screen.findByRole('dialog', { name: '第 2 步：导入预检确认' });
    fireEvent.change(within(dialog).getByLabelText('筛选解析结果'), {
      target: { value: '备注204' }
    });

    expect(within(dialog).getByText('显示 1 / 205 条')).toBeTruthy();
    const rows = dialog.querySelectorAll('.import-confirm-all-row');
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector('.import-confirm-all-index')?.textContent).toBe('205');
    expect(rows[0].textContent).toContain('备注204');
  });

  it('开始新的导入后不再提供复制上一次的成功报告', async () => {
    renderPage();
    const importOnce = async () => {
      fireEvent.click(screen.getByRole('button', { name: '导入账单' }));
      fireEvent.click(screen.getByRole('button', { name: '导入微信' }));
      const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
      const file = {
        name: 'wechat-bill.csv',
        arrayBuffer: async () => new TextEncoder().encode(csv).buffer
      } as unknown as File;
      fireEvent.change(fileInput, { target: { files: [file] } });
      return screen.findByRole('dialog', { name: '第 2 步：导入预检确认' });
    };

    const firstDialog = await importOnce();
    fireEvent.click(
      within(firstDialog).getByRole('button', { name: '确认进入第 3 步（写入账本）' })
    );
    await waitFor(() => {
      expect(useFinanceStore.getState().transactions).toHaveLength(3);
    });
    expect(screen.getByRole('button', { name: '复制报告' })).toBeTruthy();

    await importOnce();
    expect(screen.queryByRole('button', { name: '复制报告' })).toBeNull();
  });
});
