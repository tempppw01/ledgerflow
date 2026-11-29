import { describe, expect, it } from 'vitest';
import type { TransactionItem } from '../../../entities/transaction/types';
import { buildDuplicateGroups } from './duplicateGroups';

/**
 * 判重规则(页面与 AI 助手共用这一份)。
 *
 * 它决定用户看到哪几组「疑似重复」,所以边界要写清楚:什么算一组、什么不算、
 * 组内按什么排。这里钉住的是**规则本身**,页面接线在 TransactionsPage.dedupe.test.tsx。
 */
function tx(overrides: Partial<TransactionItem> & { id: string }): TransactionItem {
  return {
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'acc-1',
    amount: 68,
    date: '2026-11-09',
    note: '午餐',
    tags: [],
    status: 'completed',
    ...overrides
  };
}

describe('buildDuplicateGroups', () => {
  it('订单号相同算一组(最硬的证据,优先于其它依据)', () => {
    const groups = buildDuplicateGroups([
      tx({ id: 'a', orderNo: 'ORDER-1', amount: 10 }),
      tx({ id: 'b', orderNo: 'ORDER-1', amount: 999, note: '完全不同的备注' })
    ]);

    expect(groups).toEqual([['a', 'b']]);
  });

  it('没有订单号时用商户单号', () => {
    const groups = buildDuplicateGroups([
      tx({ id: 'a', merchantOrderNo: 'M-1' }),
      tx({ id: 'b', merchantOrderNo: 'M-1' })
    ]);

    expect(groups).toEqual([['a', 'b']]);
  });

  it('都没有单号时用「同一天 + 同金额 + 同方向 + 同备注」', () => {
    const groups = buildDuplicateGroups([
      tx({ id: 'a', date: '2026-11-09', amount: 28 }),
      // 同一天但写法带时间:仍算同一天
      tx({ id: 'b', date: '2026-11-09T12:30:00.000Z', amount: 28 }),
      // 金额相同但备注不同:不算重复
      tx({ id: 'c', date: '2026-11-09', amount: 28, note: '早餐' }),
      // 备注相同但金额不同:不算重复
      tx({ id: 'd', date: '2026-11-09', amount: 29 })
    ]);

    expect(groups).toEqual([['a', 'b']]);
  });

  it('方向不同不算重复(收了 28 又花了 28 是两件事)', () => {
    const groups = buildDuplicateGroups([
      tx({ id: 'a', amount: 28 }),
      tx({ id: 'b', amount: 28, type: 'income' })
    ]);

    expect(groups).toEqual([]);
  });

  it('没有重复时返回空数组', () => {
    expect(buildDuplicateGroups([tx({ id: 'only' })])).toEqual([]);
    expect(buildDuplicateGroups([])).toEqual([]);
  });

  it('组内按日期从早到晚,组之间按条数从多到少', () => {
    const groups = buildDuplicateGroups([
      tx({ id: 'late', orderNo: 'X', date: '2026-11-20' }),
      tx({ id: 'early', orderNo: 'X', date: '2026-11-01' }),
      tx({ id: 'y1', orderNo: 'Y', date: '2026-11-01' }),
      tx({ id: 'y2', orderNo: 'Y', date: '2026-11-02' }),
      tx({ id: 'y3', orderNo: 'Y', date: '2026-11-03' })
    ]);

    expect(groups).toEqual([
      ['y1', 'y2', 'y3'],
      ['early', 'late']
    ]);
  });
});
