import type { SubscriptionItem } from '../../../entities/subscription/types';

/**
 * 把一条订阅折算成「每月多少钱」。
 *
 * 为什么放在 model 里而不是页面里:订阅页要用它算「预计月度固定成本」,
 * AI 助手也要用它回答「我这个月订阅要扣多少」—— 两处各写一份,改一处漏一处。
 * 口径必须一致,否则同一个问题页面和助手会给两个数。
 *
 * 货币**不做折算**:订阅可能是 USD/HKD 等外币,而账本只记人民币金额,
 * 这里只按月折算周期,汇率折算交给调用方(界面按币种分组显示,助手也照此说明)。
 */
export function toMonthlyAmount(
  item: Pick<SubscriptionItem, 'amount' | 'billingCycle' | 'customCycleDays'>
) {
  const amount = Number(item.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (item.billingCycle === 'monthly') return amount;
  if (item.billingCycle === 'quarterly') return amount / 3;
  if (item.billingCycle === 'semiannual') return amount / 6;
  if (item.billingCycle === 'yearly') return amount / 12;
  if (item.billingCycle === 'custom' && item.customCycleDays && item.customCycleDays > 0) {
    return (amount / item.customCycleDays) * 30;
  }
  // 走到这里的是「自定义周期但没填天数」的历史数据 —— 界面已不再允许保存这种
  // 状态(见 handleSubmit 的校验),这里按「每月」处理只是兜底,并不准确。
  // 没有改成 0 或抛错,是因为那会静默改动既有用户的月合计。
  return amount;
}

export const BILLING_CYCLE_DAYS: Record<string, number> = {
  monthly: 30,
  quarterly: 91,
  semiannual: 182,
  yearly: 365
};

/**
 * 助手工具回传的周期文案。
 *
 * **必须和 zh 的 `subscriptions.cycle.*` 逐字一致**(上面那张表就是它):界面用 i18n,
 * 助手不走 i18n,但两者说的是同一件事 —— 页面写「每半年」、助手回一句「半年一次」,
 * 用户就得自己判断是不是同一个口径。改这里之前先改 i18n,别让两边漂移。
 */
export const BILLING_CYCLE_LABELS: Record<string, string> = {
  monthly: '每月',
  quarterly: '每季度',
  semiannual: '每半年',
  yearly: '每年',
  custom: '自定义'
};

/** 同上:与 zh 的 `subscriptions.kind.*` 逐字一致。 */
export const SUBSCRIPTION_KIND_LABELS: Record<string, string> = {
  digital: '数字订阅',
  mobile: '话费/通信',
  membership: '会员卡',
  other: '其他'
};
