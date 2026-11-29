import type { SubscriptionItem } from '../../../entities/subscription/types';
import { roundMoney } from '../../../shared/lib/money';

/**
 * 「这笔订阅是不是已经有了」—— 订阅唯一的去重口径。
 *
 * 为什么要抽出来:同一个规则本来有两份实现,而且**不一致** ——
 *   · AI 助手 create_subscription:名称比对**忽略大小写**;
 *   · 账单识别后的「加入订阅管理」按钮:名称比对**区分大小写**。
 * 于是「netflix 会员」和「Netflix 会员」(同币种同金额)在按钮那边能加进第二条,
 * 在助手这边会被拒。用户看到的后果很具体:订阅页多出一条一模一样的记录,
 * 「预计月度固定成本」直接翻倍。
 *
 * 所以规则只留这一份,两处都调它:同名(忽略大小写)+ 同币种 + 同金额。
 * 只比名称会把「同一个 Netflix 涨价了」误判成重复 —— 那是合法的新记录,不能拦。
 */

/** 币种比较大小时统一三位大写代码;缺省按人民币。 */
export function normalizeSubscriptionCurrency(currency?: string): string {
  return (
    String(currency || 'CNY')
      .trim()
      .toUpperCase() || 'CNY'
  );
}

/** 名称比较前统一去空格 + 转小写:「Netflix」和「netflix 」是同一个订阅。 */
export function normalizeSubscriptionName(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase();
}

export interface SubscriptionDuplicateCandidate {
  name: string;
  amount: number;
  currency?: string;
}

/**
 * 在已有订阅里找「和候选完全一样」的那一条;没有就返回 undefined。
 *
 * `excludeId` 是给「修改订阅」用的:改自己的金额/名称时,不能把自己算成撞车。
 */
export function findDuplicateSubscription(
  items: readonly SubscriptionItem[],
  candidate: SubscriptionDuplicateCandidate,
  options: { excludeId?: string } = {}
): SubscriptionItem | undefined {
  const name = normalizeSubscriptionName(candidate.name);
  if (!name) return undefined;
  const currency = normalizeSubscriptionCurrency(candidate.currency);
  const amount = roundMoney(Number(candidate.amount || 0));

  return items.find(
    (item) =>
      item.id !== options.excludeId &&
      normalizeSubscriptionName(item.name) === name &&
      normalizeSubscriptionCurrency(item.currency) === currency &&
      roundMoney(Number(item.amount || 0)) === amount
  );
}
