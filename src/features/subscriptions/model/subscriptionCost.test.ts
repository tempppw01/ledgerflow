import { describe, expect, it } from 'vitest';
import zh from '../../../i18n/locales/zh/translation.json';
import {
  BILLING_CYCLE_LABELS,
  SUBSCRIPTION_KIND_LABELS,
  toMonthlyAmount
} from './subscriptionCost';
import { SUBSCRIPTION_STATUS_LABELS } from './subscriptionStatus';

/**
 * 这个文件既是折算口径的测试,也是「界面和助手说同一句话」的钉子。
 *
 * 订阅页的「预计月度固定成本」和 AI 助手回答「每月订阅要扣多少」读的是同一份实现;
 * 文案则分两套(界面走 i18n,助手走 model 里的中文表)。两套文案一旦漂移,
 * 同一个订阅会在页面上叫「数字订阅」、在助手嘴里叫「数字服务」——所以下面逐字比对。
 */
describe('toMonthlyAmount', () => {
  it('把各种计费周期折算成等效月成本', () => {
    expect(toMonthlyAmount({ amount: 68, billingCycle: 'monthly' })).toBe(68);
    expect(toMonthlyAmount({ amount: 300, billingCycle: 'quarterly' })).toBe(100);
    expect(toMonthlyAmount({ amount: 600, billingCycle: 'semiannual' })).toBe(100);
    expect(toMonthlyAmount({ amount: 240, billingCycle: 'yearly' })).toBe(20);
  });

  it('自定义周期按天数折算(一年按 365 天算的近似值就是 30 天/月)', () => {
    expect(
      toMonthlyAmount({ amount: 30, billingCycle: 'custom', customCycleDays: 90 })
    ).toBeCloseTo(10, 6);
    expect(
      toMonthlyAmount({ amount: 100, billingCycle: 'custom', customCycleDays: 30 })
    ).toBeCloseTo(100, 6);
  });

  it('自定义周期缺天数时按每月兜底,而不是算成 0', () => {
    // 历史数据里有这种;改成 0 会静默改小既有用户的月合计。
    expect(toMonthlyAmount({ amount: 25, billingCycle: 'custom' })).toBe(25);
    expect(toMonthlyAmount({ amount: 25, billingCycle: 'custom', customCycleDays: 0 })).toBe(25);
  });

  it('金额为 0、负数或非法时是 0,不会污染合计', () => {
    expect(toMonthlyAmount({ amount: 0, billingCycle: 'monthly' })).toBe(0);
    expect(toMonthlyAmount({ amount: -50, billingCycle: 'monthly' })).toBe(0);
    expect(toMonthlyAmount({ amount: Number.NaN, billingCycle: 'yearly' })).toBe(0);
  });
});

describe('助手用的订阅文案', () => {
  const kindMap = zh.subscriptions.kind as Record<string, string>;
  const cycleMap = zh.subscriptions.cycle as Record<string, string>;
  const statusMap = zh.subscriptions.status as Record<string, string>;

  it('周期文案与中文界面的 subscriptions.cycle.* 逐字一致', () => {
    expect(Object.keys(BILLING_CYCLE_LABELS).sort()).toEqual(Object.keys(cycleMap).sort());
    Object.entries(cycleMap).forEach(([key, label]) => {
      expect(BILLING_CYCLE_LABELS[key]).toBe(label);
    });
  });

  it('订阅类型文案与 subscriptions.kind.* 逐字一致', () => {
    expect(Object.keys(SUBSCRIPTION_KIND_LABELS).sort()).toEqual(Object.keys(kindMap).sort());
    Object.entries(kindMap).forEach(([key, label]) => {
      expect(SUBSCRIPTION_KIND_LABELS[key]).toBe(label);
    });
  });

  it('状态文案与 subscriptions.status.* 逐字一致(due-soon 对应 dueSoon)', () => {
    expect(SUBSCRIPTION_STATUS_LABELS.active).toBe(statusMap.active);
    expect(SUBSCRIPTION_STATUS_LABELS.expired).toBe(statusMap.expired);
    expect(SUBSCRIPTION_STATUS_LABELS.paused).toBe(statusMap.paused);
    expect(SUBSCRIPTION_STATUS_LABELS['due-soon']).toBe(statusMap.dueSoon);
  });
});
