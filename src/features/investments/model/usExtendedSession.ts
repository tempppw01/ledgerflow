/**
 * 美股盘前 / 盘后时段的判定与倒计时。
 *
 * 为什么需要它:后端已经在盘前/盘后时段给出 `extended` 行情(见
 * eastmoneyMarketClient 里的说明 —— 美股指数本身没有这两段交易,用对应 ETF 代替),
 * 但界面上只在那张卡片上出现一个「盘前 / 盘后」标签,**没有任何时间感**:
 * 不知道现在离收盘还有多久、下一段什么时候开始。这一段就是补这个。
 *
 * 判据来源:美东时间的常规交易时段与扩展时段是交易所公开规则 ——
 *   盘前 04:00–09:30、常规 09:30–16:00、盘后 16:00–20:00。
 * 全部按 **America/New_York** 的本地分钟数比较,夏令时由 Intl 自己换算,
 * 所以 3 月与 11 月的切换不需要任何特殊处理(切换发生在周日凌晨,本就不在交易周内)。
 *
 * 刻意不做的一件事:**不算节假日**。仓库里唯一的节假日表(MARKET_HOLIDAY_NOTICES)
 * 只有几个中国节日与圣诞,`getGlobalMarketState` 本身也只按"工作日"判断。
 * 倒计时如果自己另搞一套节假日,就会出现"页面说未开盘、倒计时说还有 2 小时开盘"
 * 这种自相矛盾。所以这里与既有口径保持一致:周一~周五视为交易日。
 */

import { getTimeZoneOffsetMinutes, getZonedClock, type ZonedClock } from './marketClock';

// Nasdaq DN2026-8: planned Sunday night start. Reference hours, not a quote feed.
export const US_OVERNIGHT_START = Date.parse('2026-12-07T02:00:00Z');
const zone = 'America/New_York';

/** 全部是美东时间的「当天第几分钟」 */
export const US_EXTENDED_WINDOWS = {
  overnight: { start: -180, end: 240 }, // relative to the following trading day
  pre: { start: 4 * 60, end: 9 * 60 + 30 },
  regular: { start: 9 * 60 + 30, end: 16 * 60 },
  after: { start: 16 * 60, end: 20 * 60 }
} as const;

export type UsExtendedSessionId = 'pre' | 'after' | 'overnight';

/**
 * - `active`:这一段正在进行,倒计时数到**结束**
 * - `today` :今天这段还没开始,倒计时数到**开始**
 * - `later` :今天这段已经过去(或今天不是交易日),倒计时数到**下一个交易日**的开始
 */
export type UsExtendedSlotState = 'active' | 'today' | 'later';

export interface UsExtendedSlot {
  session: UsExtendedSessionId;
  startMinute: number;
  endMinute: number;
  state: UsExtendedSlotState;
  /** 距目标还有多少毫秒(永远是正数) */
  countdownMs: number;
}

export interface UsExtendedView {
  /** 美东当天的星期(0 = 周日) */
  weekday: number;
  /** 当前处于盘前或盘后 —— 有值就说明扩展时段正在交易 */
  activeSession: UsExtendedSessionId | null;
  /** 当前是否在常规时段内 */
  inRegularSession: boolean;
  /** 周五收盘之后、或周六周日:两个倒计时都指向下一个交易日 */
  nextTradingDay: boolean;
  overnight: UsExtendedSlot | null;
  pre: UsExtendedSlot;
  after: UsExtendedSlot;
}

function resolveSlot(session: UsExtendedSessionId, now: Date, clock: ZonedClock): UsExtendedSlot {
  const { start, end } = US_EXTENDED_WINDOWS[session];
  let days = clock.minutes >= end ? 1 : 0;
  while ([0, 6].includes((clock.weekday + days) % 7)) days++;
  const startAt = days * 1440 + start;
  const active = clock.minutes >= startAt;
  const target = active ? days * 1440 + end : startAt;
  // Use the target's UTC offset, since the weekend may contain a DST change.
  const wall = Date.UTC(clock.year, clock.month - 1, clock.day, 0, target);
  const offset = getTimeZoneOffsetMinutes(new Date(wall + 4 * 3600000), zone);
  return {
    session,
    startMinute: (start + 1440) % 1440,
    endMinute: end,
    state: active ? 'active' : startAt < 1440 ? 'today' : 'later',
    countdownMs: wall - offset * 60000 - now.getTime()
  };
}

export function resolveUsExtendedView(now: Date, includeNight = true): UsExtendedView {
  const clock = getZonedClock(now, zone);
  const { minutes, weekday } = clock;
  const isTradingDay = weekday >= 1 && weekday <= 5;
  const inRegularSession =
    isTradingDay &&
    minutes >= US_EXTENDED_WINDOWS.regular.start &&
    minutes < US_EXTENDED_WINDOWS.regular.end;
  const pre = resolveSlot('pre', now, clock);
  const after = resolveSlot('after', now, clock);
  const overnight =
    includeNight && now.getTime() >= US_OVERNIGHT_START
      ? resolveSlot('overnight', now, clock)
      : null;
  const activeSession =
    [overnight, pre, after].find((slot) => slot?.state === 'active')?.session ?? null;

  return {
    weekday,
    activeSession,
    inRegularSession,
    nextTradingDay:
      !activeSession && ((weekday === 5 && minutes >= 1200) || weekday === 6 || weekday === 0),
    overnight,
    pre,
    after
  };
}

/**
 * 倒计时文本。小时可以超过 24(周五收盘后到周一盘前是 56 小时),
 * 所以不做「取模到一天内」的处理 —— 56:00:00 就是 56 小时后,不会误导。
 *
 * 用 `Math.ceil`:最后 0.4 秒应该显示 00:00:01 而不是 00:00:00,
 * 否则倒计时会提前一秒显示成 0。
 */
export function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
}

/** 把「当天第几分钟」写成 04:00 这样的展示文本 */
export function formatWindowMinute(minute: number): string {
  const normalized = ((minute % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
