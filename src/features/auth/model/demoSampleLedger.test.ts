import { beforeEach, describe, expect, it, vi } from 'vitest';
import { roundMoney } from '../../../shared/lib/money';
import { useAppPreferences } from '../../../shared/store/useAppPreferences';
import { useFinanceStore } from '../../../shared/store/useFinanceStore';
import { applyDemoSampleLedger, createDemoSampleLedger } from './demoSampleLedger';

/**
 * 示例账本要守住三件事:引用全都解析得开、金额算得对、点两次不会翻倍。
 *
 * 用固定的 now:日期是相对的(「今天往前 N 天」),不钉死的话测试会在别的日子算出别的日期串。
 * 2026-11-29 是周日,选它只是为了有个具体基准。
 */
const NOW = new Date(2026, 10, 29, 14, 0, 0);

/** 取一份「演示账本一开始的样子」:没有流水,但有默认账户与 20 个默认分类。 */
function resetToFreshLedger() {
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
}

describe('演示模式的示例账本', () => {
  beforeEach(() => {
    localStorage.clear();
    resetToFreshLedger();
  });

  it('每一笔的分类与账户都指向真实存在的记录(不留悬垂引用)', () => {
    const snapshot = createDemoSampleLedger({
      categories: useFinanceStore.getState().categories,
      now: NOW
    });
    const categoryIds = new Set(snapshot.categories.map((item) => item.id));
    const accountIds = new Set((snapshot.accounts ?? []).map((item) => item.id));

    expect(snapshot.transactions.length).toBeGreaterThan(0);
    for (const item of snapshot.transactions) {
      expect(categoryIds.has(item.categoryId), `${item.id} 的分类 ${item.categoryId}`).toBe(true);
      expect(accountIds.has(item.accountId), `${item.id} 的账户 ${item.accountId}`).toBe(true);
    }
    for (const item of snapshot.subscriptions ?? []) {
      expect(item.accountId && accountIds.has(item.accountId)).toBe(true);
    }
  });

  it('金额都是两位小数,收入/支出合计精确', () => {
    const snapshot = createDemoSampleLedger({
      categories: useFinanceStore.getState().categories,
      now: NOW
    });
    // 合计直接在这里算:这个数字是「示例内容」的一部分,改数字就该在这里看到变化
    const summary = snapshot.transactions.reduce(
      (acc, item) => {
        if (item.type === 'income') acc.income += item.amount;
        else acc.expense += item.amount;
        return acc;
      },
      { income: 0, expense: 0 }
    );

    expect({
      income: roundMoney(summary.income),
      expense: roundMoney(summary.expense),
      balance: roundMoney(summary.income - summary.expense),
      transactionCount: snapshot.transactions.length
    }).toEqual({
      income: 36126.35,
      expense: 9868.7,
      balance: 26257.65,
      transactionCount: 18
    });

    for (const item of snapshot.transactions) {
      expect(Math.abs(item.amount * 100 - Math.round(item.amount * 100))).toBeLessThan(1e-6);
    }
  });

  it('账户余额 = 初始余额 + 该账户流水净额(与 store 的重算口径一致)', () => {
    applyDemoSampleLedger(NOW);

    const state = useFinanceStore.getState();
    const expectedByAccount = new Map(
      (createDemoSampleLedger({ categories: state.categories, now: NOW }).accounts ?? []).map(
        (account) => [account.id, Number(account.initialBalance ?? 0)]
      )
    );
    for (const item of state.transactions) {
      const signed = item.type === 'income' ? item.amount : -item.amount;
      expectedByAccount.set(item.accountId, expectedByAccount.get(item.accountId)! + signed);
    }

    for (const account of state.accounts) {
      const expected = Math.round(expectedByAccount.get(account.id)! * 100) / 100;
      expect(account.balance, account.name).toBe(expected);
    }
    // 三个账户的总额应该正好等于「初始余额 + 全部流水净额」
    const totalBalance = state.accounts.reduce(
      (sum, account) => sum + Number(account.balance ?? 0),
      0
    );
    expect(Math.round(totalBalance * 100) / 100).toBe(13900 + 26257.65);
    // 净资产是正的:演示账本不该给人「负债压过资产」的错觉
    const debtTotal = useAppPreferences
      .getState()
      .debts.reduce((sum, item) => sum + item.balance, 0);
    expect(Math.round((totalBalance - debtTotal) * 100) / 100).toBeGreaterThan(0);
  });

  it('上个月的四笔按日历口径落在上个月(与今天是几号无关)', () => {
    const snapshot = createDemoSampleLedger({
      categories: useFinanceStore.getState().categories,
      now: NOW
    });
    const prevRows = snapshot.transactions.filter((item) => item.note.startsWith('上月'));

    expect(prevRows).toHaveLength(4);
    for (const item of prevRows) {
      expect(item.date.startsWith('2026-10'), item.note).toBe(true);
    }

    // 月初也成立:把基准日挪到 12 月 2 日,「上月」仍然是 11 月
    const earlyMonth = createDemoSampleLedger({
      categories: useFinanceStore.getState().categories,
      now: new Date(2026, 11, 2, 9, 0, 0)
    });
    for (const item of earlyMonth.transactions.filter((row) => row.note.startsWith('上月'))) {
      expect(item.date.startsWith('2026-11'), item.note).toBe(true);
    }
  });

  it('日期都在最近两个月内,最新一笔就是今天', () => {
    const snapshot = createDemoSampleLedger({
      categories: useFinanceStore.getState().categories,
      now: NOW
    });
    const dates = snapshot.transactions
      .map((item) => item.date)
      .sort()
      .reverse();

    expect(dates[0].startsWith('2026-11-29')).toBe(true);
    expect(dates[dates.length - 1].startsWith('2026-10')).toBe(true);
    // 本地墙上时间,不带 Z —— 否则「昨天」会被 UTC 偏移推到别的日子
    expect(dates.every((date) => !date.endsWith('Z'))).toBe(true);
  });

  it('同一个基准生成的结果完全一致(可重复),载入第二次不会叠加', () => {
    const first = createDemoSampleLedger({
      categories: useFinanceStore.getState().categories,
      now: NOW
    });
    const second = createDemoSampleLedger({
      categories: useFinanceStore.getState().categories,
      now: NOW
    });
    expect(second).toEqual(first);

    applyDemoSampleLedger(NOW);
    const afterFirst = useFinanceStore.getState().transactions.length;
    applyDemoSampleLedger(NOW);
    const afterSecond = useFinanceStore.getState().transactions.length;
    expect(afterSecond).toBe(afterFirst);
  });

  it('认不出分类时宁可少写一笔,也不留悬垂引用', () => {
    const snapshot = createDemoSampleLedger({ categories: [], now: NOW });

    expect(snapshot.transactions).toEqual([]);
    // 账户与订阅还在:它们是固定的,不依赖分类
    expect((snapshot.accounts ?? []).length).toBeGreaterThan(0);
  });

  it('分类被改名也不影响:按 id 取,取不到才退回同类第一个', () => {
    const categories = useFinanceStore
      .getState()
      .categories.map((item) =>
        item.id === 'cat-food' ? { ...item, name: '吃饭(改过名)' } : item
      );
    const snapshot = createDemoSampleLedger({ categories, now: NOW });
    const lunch = snapshot.transactions.find((item) => item.id === 'demo-tx-lunch');

    expect(lunch?.categoryId).toBe('cat-food');

    // 默认分类里没有 cat-housing 时(被删掉),那一笔会退到同类里第一个支出分类
    const withoutHousing = categories.filter((item) => item.id !== 'cat-housing');
    const fallback = createDemoSampleLedger({ categories: withoutHousing, now: NOW });
    const rent = fallback.transactions.find((item) => item.id === 'demo-tx-rent');
    expect(rent?.categoryId).toBeTruthy();
    expect(withoutHousing.some((item) => item.id === rent?.categoryId)).toBe(true);
  });

  it('示例里不含中性/转账与退款行 —— 这两类仍在待决策,示例不碰', () => {
    const snapshot = createDemoSampleLedger({
      categories: useFinanceStore.getState().categories,
      now: NOW
    });

    expect(
      snapshot.transactions.every((item) => item.type === 'expense' || item.type === 'income')
    ).toBe(true);
    expect(snapshot.transactions.some((item) => item.adjustmentKind)).toBe(false);
    expect(snapshot.transactions.some((item) => item.refundOfTransactionId)).toBe(false);
  });

  it('载入后订阅的续费日都在将来,且指向真实账户', ({ onTestFinished }) => {
    // Store hydration also checks renewals against the system clock.
    vi.useFakeTimers({ now: NOW });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    applyDemoSampleLedger(NOW);

    const state = useFinanceStore.getState();
    expect(state.subscriptions).toHaveLength(3);
    for (const item of state.subscriptions) {
      expect(item.renewalDate && item.renewalDate >= '2026-11-29').toBe(true);
      expect(item.accountId && state.accounts.some((a) => a.id === item.accountId)).toBe(true);
      expect(item.status).not.toBe('expired');
    }
  });

  /*
   * 「还款管理」页看的是负债与还款记录:只填流水的话那一页仍是「暂无数据」(探针实测)。
   */
  it('载入后负债与还款记录也齐了,而且金额自洽', () => {
    applyDemoSampleLedger(NOW);

    const preferences = useAppPreferences.getState();
    expect(preferences.debts).toHaveLength(2);
    expect(preferences.repaymentRecords).toHaveLength(1);
    expect(preferences.monthlyIncome).toBe(18000);

    const card = preferences.debts.find((item) => item.id === 'demo-debt-card');
    const record = preferences.repaymentRecords[0];
    expect(record.debtId).toBe(card?.id);
    // 记录里的「还款前余额」= 当前余额 + 这笔还款额,删掉记录才能精确还原
    expect(record.balanceBefore).toBe(roundMoney((card?.balance ?? 0) + record.amount));
    // 负债走的是 store 自己的 normalize:状态被补全
    expect(preferences.debts.every((item) => Boolean(item.status))).toBe(true);
    expect(preferences.debts.every((item) => item.entryMode === 'standard')).toBe(true);
    // 还款日与账单日都落在合理区间
    for (const item of preferences.debts) {
      if (item.billDay !== undefined) expect(item.billDay).toBeGreaterThanOrEqual(1);
      if (item.billDay !== undefined) expect(item.billDay).toBeLessThanOrEqual(31);
    }
  });

  it('示例负债总额写死在文档化的位置,改数字必须顺手改这里', () => {
    applyDemoSampleLedger(NOW);

    const total = useAppPreferences.getState().debts.reduce((sum, item) => sum + item.balance, 0);
    expect(roundMoney(total)).toBe(20640.5);
  });
});
