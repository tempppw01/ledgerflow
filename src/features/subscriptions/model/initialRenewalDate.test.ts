import { describe, expect, it } from 'vitest';
import { resolveInitialRenewalDate } from './initialRenewalDate';

/**
 * 「加入订阅管理」时的初始续费日推算。
 *
 * 两条底线:账单日那一期**已经扣过**,所以至少推到下一期;补记的老账单不能给出
 * 一个已经过去的日期(那会让订阅一进页面就是「已逾期」)。
 */
describe('resolveInitialRenewalDate', () => {
  it('从账单日推到下一期', () => {
    expect(resolveInitialRenewalDate({ from: '2026-11-15', today: '2026-11-20' })).toBe(
      '2026-12-15'
    );
  });

  it('账单日就是今天,也推到下一期', () => {
    // 否则首页会当场提示「今天要续费」,而用户刚刚才记过这笔支出
    expect(resolveInitialRenewalDate({ from: '2026-11-30', today: '2026-11-30' })).toBe(
      '2026-12-30'
    );
  });

  it('补记的老账单推到第一个还没到的期', () => {
    expect(resolveInitialRenewalDate({ from: '2026-08-15', today: '2026-11-20' })).toBe(
      '2026-12-15'
    );
    expect(
      resolveInitialRenewalDate({ from: '2024-03-05', today: '2026-11-20', billingCycle: 'yearly' })
    ).toBe('2027-03-05');
    expect(
      resolveInitialRenewalDate({
        from: '2026-01-10',
        today: '2026-11-20',
        billingCycle: 'quarterly'
      })
    ).toBe('2027-01-10');
  });

  it('月尾按目标月的最后一天夹取', () => {
    // 2026 不是闰年:1月31日 + 1个月 = 2月28日,不是 3月3日
    expect(resolveInitialRenewalDate({ from: '2026-01-31', today: '2026-01-31' })).toBe(
      '2026-02-28'
    );
  });

  it('自定义周期按天数推进', () => {
    expect(
      resolveInitialRenewalDate({
        from: '2026-11-01',
        today: '2026-11-20',
        billingCycle: 'custom',
        customCycleDays: 7
      })
    ).toBe('2026-11-22');
  });

  it('推不动就返回 undefined,不硬编一个日期', () => {
    // 自定义周期没天数:advanceSubscriptionDate 会原样返回
    expect(
      resolveInitialRenewalDate({ from: '2026-11-01', billingCycle: 'custom', today: '2026-11-20' })
    ).toBeUndefined();
    expect(resolveInitialRenewalDate({ from: '', today: '2026-11-20' })).toBeUndefined();
    expect(resolveInitialRenewalDate({ from: 'not-a-date', today: '2026-11-20' })).toBeUndefined();
  });
});
