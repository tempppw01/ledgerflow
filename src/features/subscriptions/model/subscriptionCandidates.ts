import type { Category } from '../../../entities/category/types';
import type { SubscriptionItem } from '../../../entities/subscription/types';
import type { TransactionItem } from '../../../entities/transaction/types';
import { resolveTransactionLocalDay, todayLocalDateKey } from '../../../shared/lib/localDate';
import { roundMoney } from '../../../shared/lib/money';
import { filterCountableTransactions } from '../../../shared/lib/transactionMetrics';
import { detectSubscriptionSuggestion } from '../../assistant/workbench/workbenchUtils';
import { normalizeSubscriptionName } from './subscriptionDuplicate';
import { SUBSCRIPTION_KIND_LABELS } from './subscriptionCost';

/**
 * 找出「像是订阅、但订阅管理里还没登记」的支出。
 *
 * 这条规则有两个消费者,所以只能有一份实现:
 *   · AI 助手的 `find_subscription_candidates`(用户问「我有哪些订阅没登记」);
 *   · 订阅页的入口(用户不看助手、直接在页面上找)。
 * 两处判断不一致,用户会看到「助手说没有、页面列出三条」。
 *
 * 判断「像不像订阅」用的是账单预览卡那套关键词规则(同一份 `detectSubscriptionSuggestion`),
 * 所以预览卡上出现「可加入订阅管理」的账单,这里也应该出现。
 */
export interface SubscriptionCandidate {
  /** 订阅类型枚举值(界面写回订阅用);`kind` 是中文标签,给界面与模型看。 */
  kindValue: string;
  name: string;
  occurrences: number;
  averageAmount: number;
  firstDate: string;
  lastDate: string;
  kind: string;
  reason: string;
  alreadyTracked: boolean;
  existingSubscriptionId: string | null;
}

export interface SubscriptionCandidateResult {
  months: number;
  windowStart: string;
  candidates: SubscriptionCandidate[];
  untrackedCount: number;
}

/** 往回数几个月的本地日历日,用作时间窗起点。 */
function monthsAgoDateKey(months: number, today: string): string {
  const [year, month, day] = today.split('-').map(Number);
  const date = new Date(year, month - 1 - months, day);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function findSubscriptionCandidates(input: {
  transactions: readonly TransactionItem[];
  categories: readonly Category[];
  subscriptions: readonly SubscriptionItem[];
  /** 往回看几个月,默认 6,收在 1..12。 */
  months?: number;
  /** 便于测试注入「今天」。 */
  today?: string;
}): SubscriptionCandidateResult {
  const months = Math.min(Math.max(Math.trunc(input.months ?? 6) || 6, 1), 12);
  const today = input.today || todayLocalDateKey();
  const windowStart = monthsAgoDateKey(months, today);
  const categoryNameById = new Map(input.categories.map((item) => [item.id, item.name]));

  const groups = new Map<
    string,
    { name: string; items: TransactionItem[]; kind: string; kindValue: string; reason: string }
  >();

  filterCountableTransactions([...input.transactions])
    .filter((item) => item.type === 'expense' && !item.trashedAt)
    .filter((item) => resolveTransactionLocalDay(item.date) >= windowStart)
    .forEach((item) => {
      const categoryName = categoryNameById.get(item.categoryId) || '';
      const suggestion = detectSubscriptionSuggestion({
        type: item.type,
        note: item.note,
        category: categoryName,
        tags: item.tags
      });
      if (!suggestion) return;

      const name = String(item.note || '').trim() || categoryName;
      if (!name) return;
      const key = normalizeSubscriptionName(name);
      const current = groups.get(key);
      if (current) {
        current.items.push(item);
        return;
      }
      groups.set(key, {
        name,
        items: [item],
        kind: SUBSCRIPTION_KIND_LABELS[suggestion.kind] || suggestion.kind,
        kindValue: suggestion.kind,
        reason: suggestion.reason
      });
    });

  const candidates = Array.from(groups.values())
    .map((group) => {
      const amounts = group.items.map((item) => Math.max(0, Number(item.amount) || 0));
      const averageAmount = roundMoney(
        amounts.reduce((sum, amount) => sum + amount, 0) / Math.max(amounts.length, 1)
      );
      const dates = group.items
        .map((item) => resolveTransactionLocalDay(item.date))
        .sort((a, b) => a.localeCompare(b));
      // 名称归一后互相包含就算「已登记」:订阅页里可能叫「Netflix 高级会员」,账单备注是「Netflix」
      const tracked = input.subscriptions.find((item) => {
        const existing = normalizeSubscriptionName(item.name);
        const candidate = normalizeSubscriptionName(group.name);
        return existing === candidate || existing.includes(candidate);
      });
      return {
        name: group.name,
        occurrences: group.items.length,
        averageAmount,
        firstDate: dates[0] || '',
        lastDate: dates[dates.length - 1] || '',
        kind: group.kind,
        kindValue: group.kindValue,
        reason: group.reason,
        alreadyTracked: Boolean(tracked),
        existingSubscriptionId: tracked?.id ?? null
      };
    })
    .sort((a, b) =>
      a.alreadyTracked === b.alreadyTracked
        ? b.occurrences - a.occurrences
        : a.alreadyTracked
          ? 1
          : -1
    )
    .slice(0, 15);

  return {
    months,
    windowStart,
    candidates,
    untrackedCount: candidates.filter((item) => !item.alreadyTracked).length
  };
}
