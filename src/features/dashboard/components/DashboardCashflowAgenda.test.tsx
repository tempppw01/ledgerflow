import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SubscriptionItem } from '../../../entities/subscription/types';
import { DashboardCashflowAgenda } from './DashboardCashflowAgenda';

/*
 * 用 key 回显代替真实文案:断言的是「取了哪个 key、count 传了多少」,与语言无关。
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      options && options.count !== undefined ? `${key}:${options.count}` : key,
    i18n: { resolvedLanguage: 'zh' }
  })
}));

function sub(id: string, daysFromNow: number, overrides: Partial<SubscriptionItem> = {}) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + daysFromNow);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    id,
    name: `订阅 ${id}`,
    kind: 'digital' as const,
    amount: 20,
    currency: 'CNY',
    billingCycle: 'monthly' as const,
    status: 'active' as const,
    renewalDate: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides
  } as SubscriptionItem;
}

function renderAgenda(subscriptions: SubscriptionItem[]) {
  return render(
    <DashboardCashflowAgenda
      debts={[]}
      subscriptions={subscriptions}
      transactions={[]}
      onNavigateToRepayments={() => {}}
      onNavigateToSubscriptions={() => {}}
      onNavigateToTransactions={() => {}}
    />
  );
}

/**
 * 首页「未来与待办」的计数与截断。
 *
 * 时间线只列前 5 条(`agenda = items.slice(0, 5)`),而标题原先用的是 `agenda.length`
 * —— 未来 30 天有 9 项安排时,标题写「5 项安排」:数字少报,另外 4 项连「存在过」的
 * 痕迹都没有。这类缺陷平时看不出来(要恰好超过 5 项),所以钉一条测试。
 */
describe('未来与待办的计数与截断', () => {
  it('标题报的是真实总数,不是被截断后的 5 条', () => {
    const subscriptions = Array.from({ length: 9 }, (_, index) => sub(`sub-${index}`, index + 1));

    renderAgenda(subscriptions);

    expect(screen.getByText('dashboard.ui.cashflow.manyPlans:9')).toBeInTheDocument();
  });

  it('只列最近 5 项,并说明还有几项没列出', () => {
    const subscriptions = Array.from({ length: 9 }, (_, index) => sub(`sub-${index}`, index + 1));

    renderAgenda(subscriptions);

    const events = screen
      .getAllByRole('button')
      .filter((button) => button.className.includes('dashboard-cashflow-event'));
    expect(events).toHaveLength(5);
    expect(screen.getByText('dashboard.ui.cashflow.moreHidden:4')).toBeInTheDocument();
  });

  it('没被截断时不出说明行,计数用单数写法', () => {
    renderAgenda([sub('sub-only', 3)]);

    expect(screen.getByText('dashboard.ui.cashflow.onePlan:1')).toBeInTheDocument();
    expect(screen.queryByText(/moreHidden/)).not.toBeInTheDocument();
  });
});
