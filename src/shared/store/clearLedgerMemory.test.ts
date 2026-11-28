import { beforeEach, describe, expect, it } from 'vitest';
import { useAppPreferences } from './useAppPreferences';
import { useFinanceStore } from './useFinanceStore';
import { useGlobalMemoryStore } from './useGlobalMemoryStore';
import { useSmartBudgetStore } from './useSmartBudgetStore';
import { clearLedgerMemory } from './clearLedgerMemory';

/**
 * 退出登录 / 进演示 / 出演示 都要把**账本数据**从内存里清干净,只留本机 UI 偏好。
 *
 * 为什么这条值得单独钉住:这些 store 里同时装着两类东西 ——
 *   · 会写进数据库的账本数据(账户、流水、负债、持仓、全局记忆、智能预算方案);
 *   · 只在本机、而且**故意**不进快照的 UI 偏好(主题、色调、默认落地页、本位币)。
 * 一次「清空」如果少清一类,退出登录后下一个用户就会看到别人的账本;
 * 如果多清了一类,用户切个账号主题就没了 —— 两个方向都有人受伤,所以两边都要断言。
 */
function seedLedgerData() {
  useFinanceStore.setState({
    hasHydrated: true,
    transactions: [
      {
        id: 'tx-1',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-1',
        amount: 100,
        date: '2026-11-01T12:00:00.000Z',
        note: '午餐',
        tags: [],
        source: 'manual',
        status: 'completed'
      }
    ],
    categories: [{ id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 }],
    accounts: [
      { id: 'acc-1', name: '现金', type: 'cash', initialBalance: 1000, balance: 900, sortOrder: 1 }
    ],
    subscriptions: [],
    trashedTransactions: [],
    trashedCategories: [],
    trashedAccounts: [],
    balanceChangeEntries: [],
    trashedSubscriptions: [],
    categoryLearningRules: [
      { id: 'rule-1', pattern: '午餐', categoryId: 'cat-food', confidence: 1, source: 'manual' }
    ] as never[],
    categoryLearningEvents: [{ id: 'evt-1', note: '午餐', categoryId: 'cat-food' }] as never[]
  });

  useGlobalMemoryStore.setState({ memories: [{ id: 'mem-1', content: '偏好现金' }] as never[] });

  useSmartBudgetStore.setState({
    confirmedPlan: { id: 'plan-1' } as never,
    history: [{ id: 'history-1' }] as never[]
  });

  useAppPreferences.setState((current) => ({
    ...current,
    debts: [{ id: 'debt-1' }] as never[],
    repaymentRecords: [{ id: 'repayment-1' }] as never[],
    investmentPositions: [{ id: 'position-1' }] as never[],
    investmentGoals: [{ id: 'goal-1' }] as never[],
    investmentWatchlist: [{ id: 'watch-1' }] as never[],
    creditDrafts: [{ id: 'draft-1' }] as never[],
    forecastBills: [{ id: 'bill-1' }] as never[],
    monthlyIncome: 26000,
    rssSubscriptions: [
      { id: 'rss-1', title: '某博客', url: 'https://example.com/rss', enabled: true }
    ]
  }));
}

describe('clearLedgerMemory', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppPreferences.setState((current) => ({
      ...current,
      theme: 'system',
      accentTheme: 'amber',
      defaultLandingPath: '',
      baseCurrency: 'CNY'
    }));
    seedLedgerData();
  });

  it('清掉会写进数据库的账本数据', () => {
    clearLedgerMemory();

    const finance = useFinanceStore.getState();
    expect(finance.transactions).toEqual([]);
    // 空账本不是全空:默认账户与分类骨架要留下,否则演示态连一笔都记不下来
    expect(finance.categories.length).toBeGreaterThan(1);
    expect(finance.categories.some((item) => item.id === 'cat-food')).toBe(true);
    expect(finance.accounts.length).toBeGreaterThan(0);
    expect(finance.accounts.every((item) => item.balance === 0)).toBe(true);
    expect(finance.categoryLearningRules).toEqual([]);
    expect(finance.categoryLearningEvents).toEqual([]);
    expect(useGlobalMemoryStore.getState().memories).toEqual([]);
    expect(useSmartBudgetStore.getState().confirmedPlan).toBeNull();
    expect(useSmartBudgetStore.getState().history).toEqual([]);

    const preferences = useAppPreferences.getState();
    expect(preferences.debts).toEqual([]);
    expect(preferences.repaymentRecords).toEqual([]);
    expect(preferences.investmentPositions).toEqual([]);
    expect(preferences.investmentGoals).toEqual([]);
    expect(preferences.investmentWatchlist).toEqual([]);
    expect(preferences.creditDrafts).toEqual([]);
    expect(preferences.forecastBills).toEqual([]);
    expect(preferences.monthlyIncome).toBe(0);
  });

  it('保留只在本机的 UI 偏好(主题、色调、默认落地页、本位币)', () => {
    useAppPreferences.setState({
      theme: 'dark',
      accentTheme: 'blue',
      defaultLandingPath: '/transactions',
      baseCurrency: 'USD'
    });

    clearLedgerMemory();

    const preferences = useAppPreferences.getState();
    expect(preferences.theme).toBe('dark');
    expect(preferences.accentTheme).toBe('blue');
    expect(preferences.defaultLandingPath).toBe('/transactions');
    // 币种是账本级的显示选择,但它只在本机;主题类的本机选择一起保留
    expect(preferences.baseCurrency).toBe('USD');
  });

  it('账本清空后助手与图表读到的是空账本,不是上一个人的数据', () => {
    clearLedgerMemory();

    const finance = useFinanceStore.getState();
    const balance = finance.accounts.reduce(
      (sum, account) => sum + Number(account.balance ?? 0),
      0
    );
    expect(finance.transactions).toHaveLength(0);
    expect(balance).toBe(0);
  });

  it('账本回到「一册新账本」:默认账户与分类骨架在,流水与余额为空', () => {
    clearLedgerMemory();

    const finance = useFinanceStore.getState();
    expect(finance.transactions).toHaveLength(0);
    // 「能记一笔」是演示模式的全部意义:分类下拉必须有可选项,否则会卡在「请选择分类。」
    expect(finance.categories.length).toBeGreaterThan(0);
    expect(finance.accounts.length).toBeGreaterThan(0);
    expect(finance.accounts.every((account) => Number(account.balance ?? 0) === 0)).toBe(true);
  });

  it('重复清空是安全的空操作', () => {
    clearLedgerMemory();
    expect(() => clearLedgerMemory()).not.toThrow();
    expect(useFinanceStore.getState().transactions).toEqual([]);
    expect(useAppPreferences.getState().theme).toBe('system');
  });
});
