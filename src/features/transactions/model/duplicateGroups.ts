import type { TransactionItem } from '../../../entities/transaction/types';
import { resolveTransactionLocalDay } from '../../../shared/lib/localDate';
import { roundMoney } from '../../../shared/lib/money';

/**
 * 判重:哪些账单是「疑似重复」的。
 *
 * 这份规则原本只活在交易页里(`检查重复账单` 按钮)。AI 助手也要能回答
 * 「我是不是重复记了一笔」,而**两处口径必须相同**:助手说「没有重复」、页面却列出三组,
 * 用户不知道该信谁。所以规则搬到这里,页面与助手共用。
 *
 * 三条分组依据,按优先级:
 *   1. 订单号 `orderNo` 相同 —— 最硬的证据;
 *   2. 商户单号 `merchantOrderNo` 相同;
 *   3. 以上都没有时,用「内容签名」:同一天 + 同金额(取两位小数)+ 同方向 + 同备注。
 *
 * 注意第 3 条**不看分类和账户**:同一笔钱换个分类记两遍,仍然是重复;
 * 反过来同一天在同一家店吃两顿、金额一样,也会被判成一组 —— 这正是「疑似」的含义:
 * 页面给出的是候选,删不删由用户确认。
 */
export function buildDuplicateSignature(
  item: Pick<TransactionItem, 'date' | 'amount' | 'type' | 'note'>
): string {
  return `${resolveTransactionLocalDay(item.date)}|${roundMoney(Number(item.amount || 0))}|${item.type}|${String(
    item.note || ''
  ).trim()}`;
}

/** 返回**分组后的账单 id**:每组 2 条以上,条数从多到少,组内按日期从早到晚。 */
export function buildDuplicateGroups(items: readonly TransactionItem[]): string[][] {
  const groups = new Map<string, TransactionItem[]>();

  items.forEach((item) => {
    const key = item.orderNo
      ? `order:${item.orderNo}`
      : item.merchantOrderNo
        ? `merchant:${item.merchantOrderNo}`
        : `content:${buildDuplicateSignature(item)}`;
    groups.set(key, [...(groups.get(key) || []), item]);
  });

  return Array.from(groups.values())
    .filter((group) => group.length > 1)
    .map((group) =>
      [...group]
        .sort((a, b) =>
          resolveTransactionLocalDay(a.date).localeCompare(resolveTransactionLocalDay(b.date))
        )
        .map((item) => item.id)
    )
    .sort((a, b) => b.length - a.length);
}
