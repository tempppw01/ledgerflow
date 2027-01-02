import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import type { DebtItem, RepaymentRecord } from '../model/debtMetrics';
import { RepaymentDashboard } from './RepaymentDashboard';

const originalMatchMedia = window.matchMedia;

function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('prefers-reduced-motion: reduce') ? matches : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  })) as unknown as typeof window.matchMedia;
}

const now = new Date();
const paidAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
  now.getDate()
).padStart(2, '0')}`;

const debt: DebtItem = {
  id: 'debt-1',
  name: '测试信用卡',
  type: 'credit-card',
  status: 'active',
  balance: 12000,
  annualRate: 18.25,
  repaymentDay: 12,
  totalPeriods: 12,
  paidPeriods: 0
};

const record: RepaymentRecord = {
  id: 'record-1',
  debtId: 'debt-1',
  amount: 500,
  paidAt,
  recordMode: 'manual',
  createdAt: `${paidAt}T10:00:00.000Z`
};

afterEach(() => {
  if (originalMatchMedia) {
    window.matchMedia = originalMatchMedia;
  } else {
    delete (window as { matchMedia?: typeof window.matchMedia }).matchMedia;
  }
  vi.restoreAllMocks();
});

describe('RepaymentDashboard reduced motion', () => {
  it('开启「减弱动态效果」时进度环直接落到终态,不播放 800ms 数字滚动', () => {
    mockReducedMotion(true);
    const { container } = render(<RepaymentDashboard debts={[debt]} repaymentRecords={[record]} />);
    const text = container.querySelector('.repayment-ring-progress-text')?.textContent ?? '';
    const percent = Number.parseInt(text, 10);
    expect(Number.isFinite(percent)).toBe(true);
    expect(percent).toBeGreaterThan(0);
  });
});
