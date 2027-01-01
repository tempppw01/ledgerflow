import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { useAiSettings } from '../../shared/store/useAiSettings';
import { toLocalDateKey } from '../../shared/lib/localDate';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { TransactionsPage } from './TransactionsPage';

const sendAiChatMock = vi.hoisted(() => vi.fn());

vi.mock('../../features/assistant/api/openaiCompatibleClient', () => ({
  sendAiChat: sendAiChatMock
}));

/*
 * 批量 AI 重分类在没有可用大模型建议时走回退推断:
 * 必须先采用用户的学习/手动规则;内置静态关键词表只作兜底。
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
  sendAiChatMock.mockReset();
  useAiSettings.setState({ baseUrl: '', apiKey: '', model: '' });
  useFinanceStore.setState({
    hasHydrated: true,
    transactions: [
      {
        id: 'tx-starbucks',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-cash',
        amount: 32,
        date: toLocalDateKey(new Date()),
        note: '星巴克咖啡',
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
      { id: 'acc-cash', name: '现金', type: 'cash', initialBalance: 0, balance: -32, sortOrder: 1 }
    ],
    categories: [
      { id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 },
      { id: 'cat-shopping', name: '购物', kind: 'expense', sortOrder: 2 }
    ],
    categoryLearningRules: [
      {
        id: 'rule-starbucks',
        token: '星巴克',
        type: 'expense',
        categoryId: 'cat-shopping',
        hitCount: 3,
        createdAt: '2026-11-01T00:00:00.000Z',
        lastAppliedAt: '2026-11-01T00:00:00.000Z'
      }
    ],
    categoryLearningEvents: []
  });
}

describe('交易页 · AI 重分类规则回退', () => {
  it('无可用 AI 配置时用户规则优先于静态“咖啡→餐饮”关键词', async () => {
    resetStore();
    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: '批量操作' }));
    fireEvent.click((await screen.findAllByLabelText('全选当前页'))[0]);
    fireEvent.click(screen.getByRole('button', { name: /AI 重分类/ }));

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions[0].categoryId).toBe('cat-shopping');
    });
    expect(useFinanceStore.getState().categoryLearningRules[0].appliedCount).toBe(1);
    expect(screen.getByText(/已按账单信息完成 1 条交易重分类/)).toBeTruthy();
  });

  it('大模型明确返回当前分类时不再触发回退把分类改走', async () => {
    resetStore();
    useAiSettings.setState({
      baseUrl: 'https://ai.example.test',
      apiKey: 'test-key',
      model: 'test-model'
    });
    sendAiChatMock.mockResolvedValue({ content: '{"category":"餐饮"}' });
    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: '批量操作' }));
    fireEvent.click((await screen.findAllByLabelText('全选当前页'))[0]);
    fireEvent.click(screen.getByRole('button', { name: /AI 重分类/ }));

    await waitFor(() => {
      expect(sendAiChatMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText('AI 分类建议未变化，无需替换。')).toBeTruthy();
    });
    expect(useFinanceStore.getState().transactions[0].categoryId).toBe('cat-food');
    expect(useFinanceStore.getState().categoryLearningRules[0].appliedCount).toBeUndefined();
  });

  async function startAiRecategorizeFromRow(rowId: string) {
    const row = await waitFor(() => {
      const element = document.getElementById(`transaction-row-${rowId}`);
      expect(element).toBeTruthy();
      return element as HTMLElement;
    });
    fireEvent.click(row);
    fireEvent.click(screen.getByLabelText('更多'));
    fireEvent.click(screen.getByRole('button', { name: /AI 重分类/ }));
  }

  it('单条 AI 重分类期间修改流水,结果不会用旧快照覆盖新内容', async () => {
    resetStore();
    useAiSettings.setState({
      baseUrl: 'https://ai.example.test',
      apiKey: 'test-key',
      model: 'test-model'
    });
    let releaseFirst: ((value: { content: string }) => void) | null = null;
    sendAiChatMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        })
    );
    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    await startAiRecategorizeFromRow('tx-starbucks');
    expect(screen.getByRole('button', { name: 'AI 重分类中…' })).toBeDisabled();

    // 请求在途时用户在别处修改了这笔流水的备注。
    await act(async () => {
      useFinanceStore.setState({
        transactions: useFinanceStore
          .getState()
          .transactions.map((item) =>
            item.id === 'tx-starbucks' ? { ...item, note: '星巴克咖啡 已改备注' } : item
          )
      });
    });
    await act(async () => {
      releaseFirst?.({ content: '{"category":"购物"}' });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(useFinanceStore.getState().transactions[0].categoryId).toBe('cat-shopping');
    });
    expect(useFinanceStore.getState().transactions[0].note).toBe('星巴克咖啡 已改备注');
  });

  it('旧单条 AI 请求结束不会解除另一条流水的加载状态', async () => {
    resetStore();
    useAiSettings.setState({
      baseUrl: 'https://ai.example.test',
      apiKey: 'test-key',
      model: 'test-model'
    });
    const today = toLocalDateKey(new Date());
    useFinanceStore.setState({
      transactions: [
        {
          id: 'tx-starbucks',
          type: 'expense',
          categoryId: 'cat-food',
          accountId: 'acc-cash',
          amount: 32,
          date: today,
          note: '星巴克咖啡',
          tags: [],
          status: 'completed',
          adjustmentKind: 'normal'
        },
        {
          id: 'tx-luckin',
          type: 'expense',
          categoryId: 'cat-food',
          accountId: 'acc-cash',
          amount: 18,
          date: today,
          note: '瑞幸咖啡',
          tags: [],
          status: 'completed',
          adjustmentKind: 'normal'
        }
      ]
    });
    const releases: Array<(value: { content: string }) => void> = [];
    sendAiChatMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          releases.push(resolve);
        })
    );
    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    await startAiRecategorizeFromRow('tx-starbucks');
    await waitFor(() => expect(sendAiChatMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    await startAiRecategorizeFromRow('tx-luckin');
    await waitFor(() => expect(sendAiChatMock).toHaveBeenCalledTimes(2));

    await act(async () => {
      releases[0]({ content: '{"category":"购物"}' });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(
        useFinanceStore.getState().transactions.find((item) => item.id === 'tx-starbucks')
          ?.categoryId
      ).toBe('cat-shopping');
    });
    // 第二条流水的请求还在途,不能被第一条请求的 finally 清掉加载状态。
    expect(screen.getByRole('button', { name: 'AI 重分类中…' })).toBeDisabled();

    await act(async () => {
      releases[1]({ content: '{"category":"购物"}' });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(
        useFinanceStore.getState().transactions.find((item) => item.id === 'tx-luckin')?.categoryId
      ).toBe('cat-shopping');
    });
    expect(screen.getByRole('button', { name: 'AI 重分类' })).toBeEnabled();
  });

  it('单条 AI 重分类期间目标流水被删除后不再提示成功', async () => {
    resetStore();
    useAiSettings.setState({
      baseUrl: 'https://ai.example.test',
      apiKey: 'test-key',
      model: 'test-model'
    });
    let releaseFirst: ((value: { content: string }) => void) | null = null;
    sendAiChatMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        })
    );
    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <TransactionsPage />
      </MemoryRouter>
    );

    await startAiRecategorizeFromRow('tx-starbucks');
    await act(async () => {
      useFinanceStore.setState({ transactions: [] });
    });
    await act(async () => {
      releaseFirst?.({ content: '{"category":"购物"}' });
      await Promise.resolve();
    });
    expect(screen.queryByText('已按大模型建议完成重分类。')).toBeNull();
    expect(screen.queryByText('AI 分类建议未变化，无需替换。')).toBeNull();
  });
});
