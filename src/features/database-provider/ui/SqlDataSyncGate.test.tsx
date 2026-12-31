import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SqlDataSyncGate } from './SqlDataSyncGate';

const mocks = vi.hoisted(() => {
  const demoState = { isDemo: false };
  const financeState = {
    transactions: [{ id: 'old-transaction' }] as unknown[],
    categories: [] as unknown[],
    accounts: [] as unknown[],
    subscriptions: [] as unknown[],
    trashedTransactions: [] as unknown[],
    trashedCategories: [] as unknown[],
    trashedAccounts: [] as unknown[],
    balanceChangeEntries: [] as unknown[],
    trashedSubscriptions: [] as unknown[],
    categoryLearningRules: [] as unknown[],
    categoryLearningEvents: [] as unknown[],
    hasHydrated: true,
    replaceAllData: vi.fn()
  };
  const preferencesState = {
    rssSubscriptions: [] as unknown[],
    investmentPositions: [] as unknown[],
    investmentPositionHistory: [] as unknown[],
    investmentGoals: [] as unknown[],
    investmentWatchlist: [] as unknown[],
    investmentAiMessages: [] as unknown[],
    debts: [] as unknown[],
    repaymentRecords: [] as unknown[],
    creditDrafts: [] as unknown[],
    monthlyIncome: 0,
    /*
     * 只存在浏览器里的 UI 偏好。它们和账本数据同在一个 store,
     * 所以 "订阅了这个 store" 不等于 "账本变了" —— 这正是下面那组测试要钉住的事。
     */
    theme: 'system' as string,
    accentTheme: 'amber' as string,
    defaultLandingPath: '' as string
  };
  const memoryState = { memories: [] as unknown[], replaceAllData: vi.fn() };
  const smartBudgetState = {
    confirmedPlan: null as unknown,
    history: [] as unknown[],
    replaceAllData: vi.fn()
  };

  const financeListeners: Array<() => void> = [];
  const useFinanceStore = Object.assign(
    (selector: (state: typeof financeState) => unknown) => selector(financeState),
    {
      getState: () => financeState,
      setState: vi.fn(),
      subscribe: (listener: () => void) => {
        financeListeners.push(listener);
        return () => {
          const index = financeListeners.indexOf(listener);
          if (index >= 0) financeListeners.splice(index, 1);
        };
      }
    }
  );
  let preferencesListener: ((state: typeof preferencesState) => void) | null = null;
  /*
   * zustand 的 set() 会**换一个新对象**(浅合并),留下来的旧对象保持原样 ——
   * 按引用比较"变没变"就建立在这个前提上。所以这里也必须换对象:
   * 如果就地改同一个对象,两边引用相同,任何按引用的比较都会得出"没变",
   * 测试就会把实现里的 bug 掩盖成一个"看起来通过"的假象。
   */
  let currentPreferencesState: typeof preferencesState = { ...preferencesState };
  const useAppPreferences = Object.assign(
    (selector: (state: typeof preferencesState) => unknown) => selector(preferencesState),
    {
      getState: () => currentPreferencesState,
      setState: vi.fn(),
      subscribe: (listener: (state: typeof preferencesState) => void) => {
        preferencesListener = listener;
        return () => {
          if (preferencesListener === listener) preferencesListener = null;
        };
      }
    }
  );
  const useGlobalMemoryStore = Object.assign(
    (selector: (state: typeof memoryState) => unknown) => selector(memoryState),
    {
      getState: () => memoryState,
      replaceAllData: memoryState.replaceAllData,
      subscribe: () => () => undefined
    }
  );
  const useSmartBudgetStore = Object.assign(
    (selector: (state: typeof smartBudgetState) => unknown) => selector(smartBudgetState),
    {
      getState: () => smartBudgetState,
      setState: vi.fn(),
      subscribe: () => () => undefined,
      replaceAllData: smartBudgetState.replaceAllData
    }
  );

  return {
    demoState,
    financeState,
    preferencesState,
    memoryState,
    smartBudgetState,
    useFinanceStore,
    useAppPreferences,
    useGlobalMemoryStore,
    useSmartBudgetStore,
    /** 模拟一次 store 变更:改字段 + 换新对象 + 通知订阅者(和 zustand set 一致)。 */
    emitPreferencesChange: (patch: Partial<typeof preferencesState>) => {
      Object.assign(preferencesState, patch);
      currentPreferencesState = { ...preferencesState };
      preferencesListener?.(currentPreferencesState);
    },
    beforeUnloadListenerCount: 0,
    getRelationalBootstrap: vi.fn(),
    emitFinanceChange: () => {
      financeListeners.slice().forEach((listener) => listener());
    },
    importRelationalData: vi.fn(),
    clearScopedBrowserData: vi.fn()
  };
});

vi.mock('../../auth/ui/demoMode', async () => {
  const actual =
    await vi.importActual<typeof import('../../auth/ui/demoMode')>('../../auth/ui/demoMode');
  return { ...actual, useDemoMode: () => ({ ...mocks.demoState }) };
});

vi.mock('../../../shared/api/relationalDataClient', () => ({
  getRelationalBootstrap: () => mocks.getRelationalBootstrap(),
  importRelationalData: (payload: unknown) => mocks.importRelationalData(payload)
}));

vi.mock('../model/deploymentScope', () => ({
  clearScopedBrowserData: () => mocks.clearScopedBrowserData()
}));

vi.mock('../../../shared/store/useFinanceStore', () => ({
  useFinanceStore: mocks.useFinanceStore
}));

vi.mock('../../../shared/store/useAppPreferences', () => ({
  useAppPreferences: mocks.useAppPreferences
}));

vi.mock('../../../shared/store/useGlobalMemoryStore', () => ({
  useGlobalMemoryStore: mocks.useGlobalMemoryStore
}));

vi.mock('../../../shared/store/useSmartBudgetStore', () => ({
  useSmartBudgetStore: mocks.useSmartBudgetStore
}));

function emptyBootstrap() {
  return {
    ok: true,
    hasData: false,
    counts: {},
    updatedAt: null,
    data: { finance: {}, preferences: {}, globalMemories: [] }
  };
}

describe('SqlDataSyncGate initial cloud handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.demoState.isDemo = false;
    mocks.financeState.transactions = [{ id: 'old-transaction' }];
    mocks.financeState.hasHydrated = true;
    mocks.memoryState.memories = [];
    mocks.getRelationalBootstrap.mockResolvedValue(emptyBootstrap());
    mocks.importRelationalData.mockResolvedValue({ ok: true });
  });

  it('does not auto-import stale browser data into an empty cloud ledger', async () => {
    render(
      <SqlDataSyncGate>
        <div>应用内容</div>
      </SqlDataSyncGate>
    );

    expect(
      await screen.findByRole('heading', { name: '当前部署的云端账本为空' })
    ).toBeInTheDocument();
    expect(screen.queryByText('应用内容')).not.toBeInTheDocument();
    expect(mocks.importRelationalData).not.toHaveBeenCalled();
  });

  it('continues normally when the browser has no meaningful ledger data', async () => {
    mocks.financeState.transactions = [];

    render(
      <SqlDataSyncGate>
        <div>应用内容</div>
      </SqlDataSyncGate>
    );

    expect(await screen.findByText('应用内容')).toBeInTheDocument();
    await waitFor(() => expect(mocks.importRelationalData).toHaveBeenCalledTimes(1));
  });
});

describe('SqlDataSyncGate 分类规则归一化', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.demoState.isDemo = false;
    mocks.financeState.transactions = [];
    mocks.financeState.hasHydrated = true;
    mocks.memoryState.memories = [];
    mocks.importRelationalData.mockResolvedValue({ ok: true });
  });

  it('载入云端账本时丢弃损坏规则,并把有效规则与事件填成完整结构', async () => {
    mocks.getRelationalBootstrap.mockResolvedValue({
      ok: true,
      hasData: true,
      counts: {},
      updatedAt: 'rev-1',
      data: {
        finance: {
          transactions: [],
          categories: [],
          accounts: [],
          subscriptions: [],
          trashedTransactions: [],
          trashedCategories: [],
          trashedAccounts: [],
          balanceChangeEntries: [],
          trashedSubscriptions: [],
          categoryLearningRules: [
            null,
            { id: 'rule-bad', token: '12345', type: 'expense', categoryId: 'cat-food' },
            {
              id: 'rule-good',
              token: '永辉超市',
              type: 'expense',
              categoryId: 'cat-food',
              hitCount: 1,
              priority: 12,
              createdAt: '2026-11-01T00:00:00.000Z',
              lastAppliedAt: '2026-11-01T00:00:00.000Z'
            }
          ],
          categoryLearningEvents: [
            null,
            {
              id: 'event-good',
              type: 'expense',
              fromCategoryId: 'cat-food',
              toCategoryId: 'cat-shopping',
              tokens: ['永辉超市'],
              ruleIds: ['rule-good'],
              createdAt: '2026-11-01T00:00:00.000Z'
            }
          ]
        },
        preferences: {},
        globalMemories: []
      }
    });

    render(
      <SqlDataSyncGate>
        <div>应用内容</div>
      </SqlDataSyncGate>
    );

    expect(await screen.findByText('应用内容')).toBeInTheDocument();
    await waitFor(() => expect(mocks.useFinanceStore.setState).toHaveBeenCalled());
    const payload = mocks.useFinanceStore.setState.mock.calls
      .map((call) => call[0] as Record<string, unknown> | undefined)
      .find((item) => item && Array.isArray(item.categoryLearningRules));

    expect(payload?.categoryLearningRules).toEqual([
      {
        id: 'rule-good',
        token: '永辉超市',
        type: 'expense',
        categoryId: 'cat-food',
        hitCount: 1,
        createdAt: '2026-11-01T00:00:00.000Z',
        lastAppliedAt: '2026-11-01T00:00:00.000Z',
        enabled: true,
        priority: 9,
        excludeTokens: [],
        source: 'learned',
        appliedCount: 0
      }
    ]);
    expect(payload?.categoryLearningEvents).toEqual([
      {
        id: 'event-good',
        createdAt: '2026-11-01T00:00:00.000Z',
        type: 'expense',
        fromCategoryId: 'cat-food',
        toCategoryId: 'cat-shopping',
        tokens: ['永辉超市'],
        ruleIds: ['rule-good']
      }
    ]);
  });
});

/*
 * 这两条是一对,必须一起看:
 *   · 第一条钉住"纯本地偏好不触发上传" —— 改之前它会失败(会多出第 2 次调用);
 *   · 第二条是它的反面,防止有人图省事把订阅整条摘掉(那样"不上传"这条会假绿)。
 * 同步的定时器是 500ms,所以断言前要等过它。
 */
describe('SqlDataSyncGate 的同步触发条件', () => {
  const SETTLE_MS = 700;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.financeState.transactions = [];
    mocks.financeState.hasHydrated = true;
    mocks.memoryState.memories = [];
    mocks.preferencesState.monthlyIncome = 0;
    mocks.preferencesState.theme = 'system';
    mocks.preferencesState.accentTheme = 'amber';
    mocks.preferencesState.defaultLandingPath = '';
    mocks.getRelationalBootstrap.mockResolvedValue(emptyBootstrap());
    mocks.importRelationalData.mockResolvedValue({ ok: true });
  });

  it('只改本地 UI 偏好(主题)时不重新上传账本', async () => {
    render(
      <SqlDataSyncGate>
        <div>应用内容</div>
      </SqlDataSyncGate>
    );
    expect(await screen.findByText('应用内容')).toBeInTheDocument();
    await waitFor(() => expect(mocks.importRelationalData).toHaveBeenCalledTimes(1));

    mocks.emitPreferencesChange({ theme: 'dark' });
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    expect(mocks.importRelationalData).toHaveBeenCalledTimes(1);
  });

  it('改真正进快照的偏好(月收入)时照旧上传', async () => {
    render(
      <SqlDataSyncGate>
        <div>应用内容</div>
      </SqlDataSyncGate>
    );
    expect(await screen.findByText('应用内容')).toBeInTheDocument();
    await waitFor(() => expect(mocks.importRelationalData).toHaveBeenCalledTimes(1));

    mocks.emitPreferencesChange({ monthlyIncome: 26000 });
    await waitFor(() => expect(mocks.importRelationalData).toHaveBeenCalledTimes(2));
  });
});

/*
 * 演示模式的纵深防御。演示态本来就不会挂这个组件(见 DatabaseInitializationGate 的 isDemo 分支),
 * 但整份快照的读取与写入都长在这里,所以它自己也必须认得演示态 ——
 * 万一以后有人把演示内容重新包进来,下面这些断言就是最后一道闸门。
 */
describe('SqlDataSyncGate 在演示模式下不碰数据库', () => {
  const SETTLE_MS = 700;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.demoState.isDemo = true;
    mocks.financeState.transactions = [{ id: 'demo-transaction' }];
    mocks.financeState.hasHydrated = true;
    mocks.memoryState.memories = [];
    mocks.preferencesState.monthlyIncome = 0;
    mocks.getRelationalBootstrap.mockResolvedValue(emptyBootstrap());
    mocks.importRelationalData.mockResolvedValue({ ok: true });
  });

  it('直接放行 children,连引导读取都不发', async () => {
    render(
      <SqlDataSyncGate>
        <div>演示内容</div>
      </SqlDataSyncGate>
    );

    expect(screen.getByText('演示内容')).toBeInTheDocument();
    // 载入卡与「云端账本为空」的导入卡都不该出现:它们会把用户引向数据库
    expect(screen.queryByRole('heading', { name: '正在载入账本' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: '当前部署的云端账本为空' })
    ).not.toBeInTheDocument();

    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    expect(mocks.getRelationalBootstrap).not.toHaveBeenCalled();
    expect(mocks.importRelationalData).not.toHaveBeenCalled();
  });

  it('录入数据(store 变更)之后仍然一个字节都不上传', async () => {
    render(
      <SqlDataSyncGate>
        <div>演示内容</div>
      </SqlDataSyncGate>
    );
    expect(await screen.findByText('演示内容')).toBeInTheDocument();

    mocks.financeState.transactions = [{ id: 'demo-transaction' }, { id: 'demo-transaction-2' }];
    mocks.emitFinanceChange();
    mocks.emitPreferencesChange({ monthlyIncome: 26000 });
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    expect(mocks.importRelationalData).not.toHaveBeenCalled();
  });

  it('不注册「离开页面」拦截:演示数据本来就不保存,拦不下来反而是骚扰', async () => {
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
    try {
      render(
        <SqlDataSyncGate>
          <div>演示内容</div>
        </SqlDataSyncGate>
      );
      expect(await screen.findByText('演示内容')).toBeInTheDocument();

      const beforeUnloadRegistrations = addEventListenerSpy.mock.calls.filter(
        ([eventName]) => eventName === 'beforeunload'
      );
      expect(beforeUnloadRegistrations).toHaveLength(0);
    } finally {
      addEventListenerSpy.mockRestore();
    }
  });
});
