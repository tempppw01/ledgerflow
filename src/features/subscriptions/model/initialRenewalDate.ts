import type { SubscriptionBillingCycle } from '../../../entities/subscription/types';
import { todayLocalDateKey } from '../../../shared/lib/localDate';
import { advanceSubscriptionDate } from '../../../shared/lib/subscriptionSchedule';

/**
 * 给「加入订阅管理」出来的订阅一个初始的**下次扣费日**。
 *
 * 为什么需要:订阅页的状态(正常 / 即将到期 / 已逾期)是拿 `expireDate || renewalDate`
 * 算的,两个都空就永远是「正常」—— 首页「未来与待办」也不会提醒。也就是说从账单识别
 * 加进来的订阅是**不会响的**:用户以为加进去了就有提醒,实际上什么都不会发生。
 *
 * 规则(用户可以在订阅页改):
 *   1. **先推进一期**。账单日那天记的这笔钱就是这一期,下一次扣费在下一期;
 *      把今天当成下次扣费日的话,首页当场就会提示「今天要续费」。
 *   2. **继续推进到不早于今天**。补记三个月前的老账单时,续费日不能停在过去,
 *      否则这条订阅一进订阅页就是「已逾期」。取第一个还没到的那一期。
 *
 * 这个日期是**推算**出来的,所以调用方要如实告诉用户(订阅备注 + 提示条),
 * 而不是伪装成用户填的。
 */
const MAX_CYCLES = 240;

export function resolveInitialRenewalDate(params: {
  /** 账单日,`YYYY-MM-DD`。 */
  from: string;
  billingCycle?: SubscriptionBillingCycle;
  customCycleDays?: number;
  /** 便于测试注入「今天」;缺省用本地日历日。 */
  today?: string;
}): string | undefined {
  const from = String(params.from || '')
    .trim()
    .slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return undefined;

  const billingCycle = params.billingCycle || 'monthly';
  const today = (params.today || todayLocalDateKey()).slice(0, 10);

  let next = advanceSubscriptionDate(from, billingCycle, params.customCycleDays);
  // advanceSubscriptionDate 对非法输入原样返回:那说明日期推不动,别硬给一个扣费日。
  if (!next || next === from) return undefined;

  /*
   * 循环有上限:自定义周期可能只有 1 天(甚至被填成 0.5),不设上限就是死循环。
   * 到了上限就返回当时的值 —— 一个稍旧的日期好过把界面卡住。
   */
  let guard = 0;
  while (next.slice(0, 10) < today && guard < MAX_CYCLES) {
    const advanced = advanceSubscriptionDate(next, billingCycle, params.customCycleDays);
    if (!advanced || advanced === next) break;
    next = advanced;
    guard += 1;
  }

  return next.slice(0, 10);
}
