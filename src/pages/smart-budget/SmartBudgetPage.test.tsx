import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category } from '../../entities/category/types';
import type { TransactionItem } from '../../entities/transaction/types';
import { sendAiChat } from '../../features/assistant/api/openaiCompatibleClient';
import { useSmartBudgetStore } from '../../shared/store/useSmartBudgetStore';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { SmartBudgetPage } from './SmartBudgetPage';

vi.mock('../../shared/store/useAiSettings', () => ({
  useAiSettings: () => ({
    baseUrl: 'https://example.com/v1',
    apiKey: 'test-key',
    model: 'gpt-test'
  })
}));

vi.mock('../../features/assistant/api/openaiCompatibleClient', () => ({
  sendAiChat: vi.fn()
}));

const expenseCategories: Category[] = [
  { id: 'cat-1', name: '餐饮', kind: 'expense' },
  { id: 'cat-2', name: '交通', kind: 'expense' },
  { id: 'cat-3', name: '购物日用', kind: 'expense' },
  { id: 'cat-4', name: '保险', kind: 'expense' },
  { id: 'cat-income', name: '工资', kind: 'income' }
];

const monthTransactions: TransactionItem[] = [
  {
    id: 'tx-1',
    type: 'expense',
    categoryId: 'cat-1',
    accountId: 'acc-1',
    amount: 320,
    date: '2026-10-05',
    note: '午餐',
    tags: []
  } as TransactionItem
];

function renderPage() {
  return render(
    <MemoryRouter>
      <SmartBudgetPage />
    </MemoryRouter>
  );
}

function readBoardCategoryBudgets() {
  return screen.getAllByRole('button', { name: /已花费/ }).map((card) => {
    const name = within(card).getByRole('heading').textContent || '';
    const budget = card.querySelector('.sb-category-amounts > div:last-child strong');
    return { name, budget: budget?.textContent || '' };
  });
}

function createConfirmedPlan() {
  return {
    answers: {
      identity: 'employee' as const,
      monthlyIncome: 10000,
      monthlyFixedExpense: 3000,
      savingsRatio: 0.3
    },
    recommendation: {
      monthlyIncome: 10000,
      monthlyFixedExpense: 3000,
      disposableIncome: 7000,
      savingsAmount: 2000,
      flexibleBudget: 5000,
      categoryBudgets: [
        { category: '固定支出', amount: 3000, ratio: 0.3 },
        { category: '储蓄/投资', amount: 2000, ratio: 0.2 },
        { category: '餐饮', amount: 2000, ratio: 0.2 },
        { category: '交通', amount: 1200, ratio: 0.12 },
        { category: '购物日用', amount: 800, ratio: 0.08 },
        { category: '保险', amount: 1000, ratio: 0.1 }
      ]
    },
    confirmedAt: '2026-10-01T00:00:00.000Z'
  };
}

describe('SmartBudgetPage', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useSmartBudgetStore.setState({ confirmedPlan: null, history: [] });
    useFinanceStore.setState({
      transactions: monthTransactions,
      categories: expenseCategories
    });
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('walks through the wizard and confirms a plan into the board', () => {
    renderPage();

    expect(screen.getByText('第 1 / 5 步')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));
    expect(screen.getByText('第 2 / 5 步')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));
    expect(screen.getByText('第 3 / 5 步')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));
    expect(screen.getByText('第 4 / 5 步')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /生成预算推荐/ }));
    expect(screen.getByText('第 5 / 5 步')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /就用这份预算/ }));

    expect(screen.getByRole('heading', { name: '分类预算执行' })).toBeInTheDocument();
    expect(useSmartBudgetStore.getState().confirmedPlan).not.toBeNull();
    const feedback = document.querySelector('.sb-feedback') as HTMLElement;
    expect(feedback).toHaveTextContent('预算计划已保存，可在下方按月份与分类调整。');
    expect(feedback).toHaveFocus();
  });

  it('快捷选择按钮用 aria-pressed 表达当前收入、固定支出与储蓄比例', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));
    const incomeGroup = screen.getByRole('group', { name: '收入快捷选择' });
    const income10000 = within(incomeGroup).getByRole('button', { name: /10,000/ });
    const income8000 = within(incomeGroup).getByRole('button', { name: /8,000/ });
    expect(income10000).toHaveAttribute('aria-pressed', 'true');
    expect(income8000).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(income8000);
    expect(income8000).toHaveAttribute('aria-pressed', 'true');
    expect(income10000).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));
    const fixedGroup = screen.getByRole('group', { name: '固定支出快捷选择' });
    const fixed3000 = within(fixedGroup).getByRole('button', { name: /3,000/ });
    const fixed1500 = within(fixedGroup).getByRole('button', { name: /1,500/ });
    expect(fixed3000).toHaveAttribute('aria-pressed', 'true');
    expect(fixed1500).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(fixed1500);
    expect(fixed1500).toHaveAttribute('aria-pressed', 'true');
    expect(fixed3000).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));
    const ratioGroup = screen.getByRole('group', { name: '储蓄比例快捷选择' });
    const ratio30 = within(ratioGroup).getByRole('button', { name: '30%' });
    const ratio40 = within(ratioGroup).getByRole('button', { name: '40%' });
    expect(ratio30).toHaveAttribute('aria-pressed', 'true');
    expect(ratio40).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(ratio40);
    expect(ratio40).toHaveAttribute('aria-pressed', 'true');
    expect(ratio30).toHaveAttribute('aria-pressed', 'false');
  });

  it('re-distributes a legacy plan so no ledger category shows a zero budget', () => {
    useSmartBudgetStore.setState({
      confirmedPlan: {
        answers: {
          identity: 'employee',
          monthlyIncome: 10000,
          monthlyFixedExpense: 3000,
          savingsRatio: 0.3
        },
        recommendation: {
          monthlyIncome: 10000,
          monthlyFixedExpense: 3000,
          disposableIncome: 7000,
          savingsAmount: 2000,
          flexibleBudget: 5000,
          categoryBudgets: [
            { category: '固定支出', amount: 3000, ratio: 0.3 },
            { category: '储蓄/投资', amount: 2000, ratio: 0.2 },
            { category: '餐饮', amount: 2000, ratio: 0.2 },
            { category: '交通', amount: 1200, ratio: 0.12 },
            { category: '购物日用', amount: 0, ratio: 0 },
            { category: '保险', amount: 0, ratio: 0 }
          ]
        },
        confirmedAt: '2026-10-01T00:00:00.000Z'
      }
    });

    renderPage();

    const rows = readBoardCategoryBudgets();
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((row) => {
      expect(row.budget).not.toBe('¥0.00');
    });

    const plan = useSmartBudgetStore.getState().confirmedPlan;
    expect(plan?.recommendation.categoryBudgets.every((item) => item.amount > 0)).toBe(true);
  });

  it('状态筛选药丸用 aria-pressed 表达当前筛选条件', () => {
    useSmartBudgetStore.setState({ confirmedPlan: createConfirmedPlan(), history: [] });
    useFinanceStore.setState({
      transactions: [
        ...monthTransactions,
        {
          id: 'tx-overspent',
          type: 'expense',
          categoryId: 'cat-1',
          accountId: 'acc-1',
          amount: 1800,
          date: '2026-10-06',
          note: '聚餐',
          tags: []
        } as TransactionItem
      ],
      categories: expenseCategories
    });

    renderPage();

    const group = screen.getByRole('group', { name: '预算状态过滤' });
    const all = within(group).getByRole('button', { name: /全部/ });
    const overspent = within(group).getByRole('button', { name: /已超支/ });
    const safe = within(group).getByRole('button', { name: /正常/ });

    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(overspent).toHaveAttribute('aria-pressed', 'false');
    expect(safe).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(overspent);

    expect(overspent).toHaveAttribute('aria-pressed', 'true');
    expect(overspent).toHaveClass('is-active');
    expect(all).toHaveAttribute('aria-pressed', 'false');
    expect(safe).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(safe);

    expect(safe).toHaveAttribute('aria-pressed', 'true');
    expect(overspent).toHaveAttribute('aria-pressed', 'false');
  });

  it('persists a manual budget adjustment to the confirmed plan', () => {
    useSmartBudgetStore.setState({
      confirmedPlan: {
        answers: {
          identity: 'employee',
          monthlyIncome: 10000,
          monthlyFixedExpense: 3000,
          savingsRatio: 0.3
        },
        recommendation: {
          monthlyIncome: 10000,
          monthlyFixedExpense: 3000,
          disposableIncome: 7000,
          savingsAmount: 2000,
          flexibleBudget: 5000,
          distributionVersion: 2,
          flexibleWeights: {
            餐饮: 0.26,
            交通: 0.16,
            通讯网络: 0.12,
            家庭生活: 0.24,
            娱乐社交: 0.12,
            学习成长: 0.1
          },
          categoryBudgets: [
            { category: '固定支出', amount: 3000, ratio: 0.3 },
            { category: '储蓄/投资', amount: 2000, ratio: 0.2 },
            { category: '餐饮', amount: 1300, ratio: 0.13 },
            { category: '交通', amount: 800, ratio: 0.08 },
            { category: '购物日用', amount: 1450, ratio: 0.145 },
            { category: '保险', amount: 1450, ratio: 0.145 }
          ]
        },
        confirmedAt: '2026-10-01T00:00:00.000Z'
      }
    });

    renderPage();

    const diningCard = screen
      .getAllByRole('button', { name: /已花费/ })
      .find((card) => within(card).getByRole('heading').textContent === '餐饮');
    expect(diningCard).toBeDefined();

    act(() => {
      fireEvent.click(within(diningCard as HTMLElement).getByRole('button', { name: /调整预算/ }));
    });

    const input = screen.getByLabelText('餐饮预算金额');
    act(() => {
      fireEvent.change(input, { target: { value: '1500' } });
      fireEvent.blur(input);
    });

    const plan = useSmartBudgetStore.getState().confirmedPlan;
    const dining = plan?.recommendation.categoryBudgets.find((item) => item.category === '餐饮');
    expect(dining?.amount).toBe(1500);

    const total = plan?.recommendation.categoryBudgets.reduce((sum, item) => sum + item.amount, 0);
    expect(total).toBe(plan?.recommendation.monthlyIncome);
  });

  /*
   * 「错误要关联到出错的字段」。
   *
   * 向导原来只有底部一句 role="alert":读屏用户 Tab 到输入框时听不到哪里错了。
   * 每步只渲染一个输入框,所以就要标**那一个** —— 标错字段比不标更糟。
   */
  it('收入不合法时把错误标到收入框上', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));

    const income = document.getElementById('sb-income') as HTMLInputElement;
    fireEvent.change(income, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));

    expect(screen.getByText('每月收入必须大于 0。')).toBeInTheDocument();
    expect(income).toHaveAttribute('aria-invalid', 'true');
    expect(income).toHaveAttribute('aria-describedby', 'sb-wizard-error');
    expect(document.getElementById('sb-wizard-error')?.textContent).toContain('每月收入必须大于 0');
  });

  it('固定支出不合法时标到固定支出框上,而不是收入框', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));
    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));

    const fixed = document.getElementById('sb-fixed') as HTMLInputElement;
    // 固定支出 >= 月收入
    fireEvent.change(fixed, { target: { value: '999999' } });
    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));

    expect(fixed).toHaveAttribute('aria-invalid', 'true');
    expect(fixed).toHaveAttribute('aria-describedby', 'sb-wizard-error');
    expect(document.getElementById('sb-wizard-error')?.textContent).toContain(
      '固定支出需要小于月收入'
    );
  });

  it('切换月份后清除旧月份 AI 建议并忽略在途旧请求', async () => {
    const now = new Date();
    const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const previousDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousKey = `${previousDate.getFullYear()}-${String(
      previousDate.getMonth() + 1
    ).padStart(2, '0')}`;
    useFinanceStore.setState({
      transactions: [
        { ...monthTransactions[0], id: 'tx-prev', date: `${previousKey}-05` },
        { ...monthTransactions[0], id: 'tx-current', date: `${currentKey}-05` }
      ],
      categories: expenseCategories
    });
    useSmartBudgetStore.setState({
      confirmedPlan: {
        answers: {
          identity: 'employee',
          monthlyIncome: 10000,
          monthlyFixedExpense: 3000,
          savingsRatio: 0.3
        },
        recommendation: {
          monthlyIncome: 10000,
          monthlyFixedExpense: 3000,
          disposableIncome: 7000,
          savingsAmount: 2000,
          flexibleBudget: 5000,
          categoryBudgets: [
            { category: '固定支出', amount: 3000, ratio: 0.3 },
            { category: '储蓄/投资', amount: 2000, ratio: 0.2 },
            { category: '餐饮', amount: 2000, ratio: 0.2 },
            { category: '交通', amount: 1200, ratio: 0.12 },
            { category: '购物日用', amount: 800, ratio: 0.08 },
            { category: '保险', amount: 1000, ratio: 0.1 }
          ]
        },
        confirmedAt: '2026-10-01T00:00:00.000Z'
      },
      history: []
    });
    let releaseFirst: ((value: { content: string }) => void) | null = null;
    vi.mocked(sendAiChat).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        })
    );
    renderPage();
    const monthSelect = document.getElementById('sb-month') as HTMLSelectElement;
    fireEvent.change(monthSelect, { target: { value: previousKey } });
    fireEvent.click(screen.getByRole('button', { name: '重新分析' }));
    expect(screen.getByText('正在看哪几类支出最需要留意...')).toBeInTheDocument();

    // 请求还在途时切换到当前月份:旧请求的结果到达后不能显示在新月份下。
    fireEvent.change(monthSelect, { target: { value: currentKey } });
    await act(async () => {
      releaseFirst?.({
        content: JSON.stringify({ summary: '旧月份建议', suggestions: ['旧建议'] })
      });
      await Promise.resolve();
    });
    expect(screen.queryByText('旧月份建议')).toBeNull();

    vi.mocked(sendAiChat).mockResolvedValueOnce({
      content: JSON.stringify({ summary: '当前月份建议', suggestions: ['新建议'] })
    });
    fireEvent.click(screen.getByRole('button', { name: '重新分析' }));
    expect(await screen.findByText('当前月份建议')).toBeInTheDocument();

    // 已完成的建议同样只属于生成时的月份,切换月份后应立即清除。
    fireEvent.change(monthSelect, { target: { value: previousKey } });
    expect(screen.queryByText('当前月份建议')).toBeNull();
    expect(
      screen.getByText('点击「重新分析」，让 AI 结合本月数据给出调整建议。')
    ).toBeInTheDocument();
  });

  it('调整预算后清除旧 AI 建议并忽略在途旧请求', async () => {
    vi.mocked(sendAiChat).mockReset();
    useSmartBudgetStore.setState({ confirmedPlan: createConfirmedPlan(), history: [] });
    vi.mocked(sendAiChat).mockResolvedValueOnce({
      content: JSON.stringify({ summary: '调整前建议', suggestions: ['旧建议'] })
    });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '重新分析' }));
    expect(await screen.findByText('调整前建议')).toBeInTheDocument();

    const adjustBudget = (amount: string) => {
      const diningCard = screen
        .getAllByRole('button', { name: /已花费/ })
        .find((card) => within(card).getByRole('heading').textContent === '餐饮');
      expect(diningCard).toBeDefined();
      act(() => {
        fireEvent.click(
          within(diningCard as HTMLElement).getByRole('button', { name: /调整预算/ })
        );
      });
      const input = screen.getByLabelText('餐饮预算金额');
      act(() => {
        fireEvent.change(input, { target: { value: amount } });
        fireEvent.blur(input);
      });
    };

    // 调整预算后,旧建议不再对应当前预算方案,应立即清除。
    adjustBudget('1500');
    expect(screen.queryByText('调整前建议')).not.toBeInTheDocument();

    let releaseFirst: ((value: { content: string }) => void) | null = null;
    vi.mocked(sendAiChat).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        })
    );
    fireEvent.click(screen.getByRole('button', { name: '重新分析' }));
    expect(screen.getByRole('button', { name: '分析中' })).toBeDisabled();

    // 请求在途时再次调整预算:旧请求作废,按钮恢复可用,晚到的结果不再显示。
    adjustBudget('1600');
    expect(screen.getByRole('button', { name: '重新分析' })).toBeEnabled();
    await act(async () => {
      releaseFirst?.({
        content: JSON.stringify({ summary: '过期建议', suggestions: ['不应显示'] })
      });
      await Promise.resolve();
    });
    expect(screen.queryByText('过期建议')).toBeNull();
  });
});
