import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
});
