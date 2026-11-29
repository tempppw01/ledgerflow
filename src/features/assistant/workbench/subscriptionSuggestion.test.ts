import { describe, expect, it } from 'vitest';
import { normalizeAiBill } from './workbenchUtils';

/**
 * 账单预览卡上「加入订阅管理」的建议。
 *
 * 这个建议一直是**没有测试**的,于是两个「词里套词」的误报活了很久:
 * 裸的 `pro` 命中 improve/property/process,裸的「移动」命中移动硬盘、移动电源。
 * 误报的代价不是多一个按钮 —— 用户被标错两次之后就不信这个提示了。
 */
function suggestionOf(entry: Record<string, unknown>) {
  const result = normalizeAiBill({ transactions: [entry] });
  return result?.transactions[0]?.subscriptionSuggestion;
}

describe('订阅建议', () => {
  it('认得常见数字服务与会员/通信支出', () => {
    expect(suggestionOf({ type: 'expense', amount: 68, note: 'Netflix' })?.kind).toBe('digital');
    expect(suggestionOf({ type: 'expense', amount: 25, note: '腾讯视频' })?.kind).toBe('digital');
    expect(suggestionOf({ type: 'expense', amount: 15, note: '网易云音乐' })?.kind).toBe('digital');
    expect(suggestionOf({ type: 'expense', amount: 88, note: '京东PLUS会员' })?.kind).toBe(
      'membership'
    );
    expect(suggestionOf({ type: 'expense', amount: 39, note: '中国移动 话费充值' })?.kind).toBe(
      'mobile'
    );
  });

  it('不会把「词里套词」当成订阅', () => {
    // improve / property / process 都含 pro
    expect(
      suggestionOf({ type: 'expense', amount: 200, note: 'improve 健身房私教课' })
    ).toBeUndefined();
    expect(suggestionOf({ type: 'expense', amount: 300, note: 'property tax' })).toBeUndefined();
    expect(suggestionOf({ type: 'expense', amount: 100, note: 'process fee' })).toBeUndefined();
    // 移动硬盘不是话费
    expect(suggestionOf({ type: 'expense', amount: 399, note: '移动硬盘 2TB' })).toBeUndefined();
  });

  it('收入不进订阅建议', () => {
    expect(suggestionOf({ type: 'income', amount: 100, note: 'Netflix 退款' })).toBeUndefined();
  });
});
