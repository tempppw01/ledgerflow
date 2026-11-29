import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFinanceStore } from '../../../shared/store/useFinanceStore';
import { DemoModeProvider } from './DemoModeProvider';
import { PREFER_LOGIN_STORAGE_KEY, useDemoMode } from './demoMode';

/**
 * 演示模式的状态机:谁有权进去、进去之后数据怎么处理、以及怎么回到登录。
 *
 * 「不写数据库」那条不是靠这里保证的(由 DatabaseInitializationGate 不挂同步层 +
 * SqlDataSyncGate 自己的守卫钉住),这里管的是**进入/退出的副作用**:
 *   · 进入前清空账本内存 —— 否则「A 退出登录 → B 点演示模式」会看到 A 的账本;
 *   · 退出时也清空 —— 演示期间录的东西不该混进随后登录的真实账号;
 *   · 退出时记下「我要用真账号」—— 否则用户每次访问都要先被带进演示一次。
 */
function DemoProbe() {
  const { isDemo, enterDemo, exitDemo, autoEnterDemo } = useDemoMode();
  return (
    <div>
      <p>{isDemo ? '当前:演示' : '当前:非演示'}</p>
      <button type="button" onClick={enterDemo}>
        进演示
      </button>
      <button type="button" onClick={autoEnterDemo}>
        自动进演示
      </button>
      <button type="button" onClick={exitDemo}>
        退出演示
      </button>
      <div>业务内容</div>
    </div>
  );
}

describe('DemoModeProvider', () => {
  beforeEach(() => {
    localStorage.clear();
    useFinanceStore.setState({
      hasHydrated: true,
      transactions: [
        {
          id: 'tx-from-previous-account',
          type: 'expense',
          categoryId: 'cat-1',
          accountId: 'acc-1',
          amount: 88,
          date: '2026-11-01T12:00:00.000Z',
          note: '上一个账号的流水',
          tags: [],
          source: 'manual',
          status: 'completed'
        }
      ],
      categories: [{ id: 'cat-1', name: '餐饮', kind: 'expense', sortOrder: 1 }],
      accounts: [
        { id: 'acc-1', name: '现金', type: 'cash', initialBalance: 0, balance: -88, sortOrder: 1 }
      ],
      trashedTransactions: [],
      trashedCategories: [],
      trashedAccounts: [],
      balanceChangeEntries: [],
      subscriptions: [],
      trashedSubscriptions: [],
      categoryLearningRules: [],
      categoryLearningEvents: []
    });
  });

  it('useDemoMode 在 provider 之外直接报错,不允许静默降级成"非演示"', () => {
    expect(() => render(<DemoProbe />)).toThrow(/DemoModeProvider/);
  });

  it('进入演示前清空账本内存:上一个账号的流水不会出现在演示里', async () => {
    const actor = userEvent.setup();
    render(
      <DemoModeProvider>
        <DemoProbe />
      </DemoModeProvider>
    );
    expect(useFinanceStore.getState().transactions).toHaveLength(1);

    await actor.click(screen.getByRole('button', { name: '进演示' }));

    expect(screen.getByText('当前:演示')).toBeInTheDocument();
    // 上一个账号的流水没了;留下的是「一册新账本」的默认账户骨架
    expect(useFinanceStore.getState().transactions).toEqual([]);
    expect(useFinanceStore.getState().accounts.every((account) => account.id !== 'acc-1')).toBe(
      true
    );
  });

  it('演示态显示常驻角标:说清数据去向,并给一条回真账号的路', async () => {
    const actor = userEvent.setup();
    render(
      <DemoModeProvider>
        <DemoProbe />
      </DemoModeProvider>
    );
    expect(screen.queryByText(/数据不会写入数据库/)).not.toBeInTheDocument();

    await actor.click(screen.getByRole('button', { name: '进演示' }));

    expect(screen.getByText(/数据不会写入数据库/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登录以使用你的账本' })).toBeInTheDocument();
  });

  it('退出演示会清掉演示数据,并记下「我要用真账号」', async () => {
    const actor = userEvent.setup();
    render(
      <DemoModeProvider>
        <DemoProbe />
      </DemoModeProvider>
    );
    await actor.click(screen.getByRole('button', { name: '进演示' }));

    // 演示期间录入一笔
    useFinanceStore.setState({
      transactions: [
        {
          id: 'tx-demo',
          type: 'expense',
          categoryId: '',
          accountId: 'acc-demo',
          amount: 12,
          date: '2026-11-29T00:00:00.000Z',
          note: '演示里记的一笔',
          tags: [],
          source: 'manual',
          status: 'completed'
        }
      ]
    });

    await actor.click(screen.getByRole('button', { name: '退出演示' }));

    expect(screen.getByText('当前:非演示')).toBeInTheDocument();
    expect(useFinanceStore.getState().transactions).toEqual([]);
    expect(localStorage.getItem(PREFER_LOGIN_STORAGE_KEY)).toBe('1');
  });

  it('用户表达过要用真账号之后,不再自动进演示', async () => {
    const actor = userEvent.setup();
    render(
      <DemoModeProvider>
        <DemoProbe />
      </DemoModeProvider>
    );

    await actor.click(screen.getByRole('button', { name: '自动进演示' }));
    expect(screen.getByText('当前:演示')).toBeInTheDocument();

    await actor.click(screen.getByRole('button', { name: '退出演示' }));
    await actor.click(screen.getByRole('button', { name: '自动进演示' }));

    expect(screen.getByText('当前:非演示')).toBeInTheDocument();
    expect(useFinanceStore.getState().transactions).toEqual([]);
  });

  it('没表过态时,自动进入与主动进入一样安全(同样先清账本)', async () => {
    const actor = userEvent.setup();
    render(
      <DemoModeProvider>
        <DemoProbe />
      </DemoModeProvider>
    );

    await actor.click(screen.getByRole('button', { name: '自动进演示' }));

    expect(screen.getByText('当前:演示')).toBeInTheDocument();
    expect(useFinanceStore.getState().transactions).toEqual([]);
  });
});

/*
 * 示例账本入口。空账本下所有图表都是 ¥0.00 /「暂无数据」,那什么也没演示出来;
 * 但它必须是**可选**的一步 —— 不点仍然是干净的空账本。
 */
describe('演示模式的「载入示例账本」入口', () => {
  beforeEach(() => {
    localStorage.clear();
    const initial = useFinanceStore.getInitialState();
    useFinanceStore.setState({
      hasHydrated: true,
      transactions: [],
      categories: initial.categories,
      accounts: initial.accounts,
      subscriptions: [],
      trashedTransactions: [],
      trashedCategories: [],
      trashedAccounts: [],
      balanceChangeEntries: [],
      trashedSubscriptions: [],
      categoryLearningRules: [],
      categoryLearningEvents: []
    });
  });

  async function enterDemo() {
    const actor = userEvent.setup();
    render(
      <DemoModeProvider>
        <DemoProbe />
      </DemoModeProvider>
    );
    await actor.click(screen.getByRole('button', { name: '进演示' }));
    return actor;
  }

  it('账本还是空的时候才显示入口', async () => {
    await enterDemo();

    expect(screen.getByRole('button', { name: '载入示例账本' })).toBeInTheDocument();
  });

  it('点了之后账本里真的有了流水与订阅,入口自己消失', async () => {
    const actor = await enterDemo();
    await actor.click(screen.getByRole('button', { name: '载入示例账本' }));

    // 示例数据是**按需 chunk**(不在首屏包里),所以点击后要等它加载完 ——
    // 这里必须等「状态真的变了」,而不是点击后立刻断言;否则不仅这条会偶发失败,
    // 迟到的加载还会污染下一条用例(beforeEach 已经把 store 清过)。
    await waitFor(() => expect(useFinanceStore.getState().transactions.length).toBeGreaterThan(0));
    const state = useFinanceStore.getState();
    expect(state.subscriptions.length).toBeGreaterThan(0);
    // 账户余额也重算过了
    expect(state.accounts.some((account) => Number(account.balance ?? 0) !== 0)).toBe(true);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '载入示例账本' })).not.toBeInTheDocument()
    );
    // 回真账号的入口不受影响
    expect(screen.getByRole('button', { name: '登录以使用你的账本' })).toBeInTheDocument();
  });

  it('自己记过一笔之后入口就不见了(示例不会覆盖用户自己记的)', async () => {
    await enterDemo();
    const store = useFinanceStore.getState();
    store.addTransaction({
      type: 'expense',
      categoryId: store.categories[0]?.id ?? '',
      accountId: store.accounts[0]?.id ?? '',
      amount: 9.9,
      date: '2026-11-29T12:00:00',
      note: '自己记的',
      tags: [],
      source: 'manual',
      status: 'completed'
    });

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '载入示例账本' })).not.toBeInTheDocument()
    );
    expect(useFinanceStore.getState().transactions).toHaveLength(1);
    expect(useFinanceStore.getState().transactions[0].note).toBe('自己记的');
  });
});
