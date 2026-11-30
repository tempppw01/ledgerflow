import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFinanceStore } from '../../../shared/store/useFinanceStore';
import { DemoModeProvider } from './DemoModeProvider';
import { useDemoMode } from './demoMode';

/* 与 demoMode.test.tsx 里的探针同形:只需要「进演示」这一个入口。 */
function DemoProbe() {
  const { enterDemo } = useDemoMode();
  return (
    <button type="button" onClick={enterDemo}>
      进演示
    </button>
  );
}

/*
 * 示例账本是**按需 chunk**(不在首屏包里)。它加载失败时不能什么都不发生 ——
 * 用户点了一下、界面没反应,会以为是按钮坏了;这正是「静默失败」那一类。
 *
 * 用 mock 让加载/应用过程抛错,验证界面给出可读的一句提示。
 */
vi.mock('../model/demoSampleLedger', () => ({
  applyDemoSampleLedger: () => {
    throw new Error('chunk load failed');
  }
}));

describe('示例账本加载失败时给提示', () => {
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

  it('点击「载入示例账本」失败后显示可读提示', async () => {
    const actor = userEvent.setup();
    render(
      <DemoModeProvider>
        <DemoProbe />
      </DemoModeProvider>
    );
    await actor.click(screen.getByRole('button', { name: '进演示' }));

    await actor.click(screen.getByRole('button', { name: '载入示例账本' }));

    await waitFor(() => expect(screen.getByText(/示例账本加载失败/)).toBeInTheDocument());
    // 账本仍然是空的 —— 提示与状态一致
    expect(useFinanceStore.getState().transactions).toEqual([]);
  });
});
