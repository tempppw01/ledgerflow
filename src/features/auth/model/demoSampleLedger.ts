import type { Account } from '../../../entities/account/types';
import type { Category } from '../../../entities/category/types';
import type { SubscriptionItem } from '../../../entities/subscription/types';
import type { TransactionItem } from '../../../entities/transaction/types';
import type { DebtItem, RepaymentRecord } from '../../debt/model/debtMetrics';
import type {
  InvestmentGoal,
  InvestmentPosition,
  InvestmentWatchItem
} from '../../../entities/investment/types';
import { roundMoney } from '../../../shared/lib/money';
import { useAppPreferences } from '../../../shared/store/useAppPreferences';
import { type FinanceDataSnapshot, useFinanceStore } from '../../../shared/store/useFinanceStore';

/**
 * 演示模式的**示例账本**:一份写死在本地、按当前日期生成的小账本。
 *
 * 为什么要有:演示模式默认落在一册**空**账本上(那是刻意选的默认),但所有图表都是 ¥0.00 /
 * 「暂无数据」时,演示其实什么也没演示出来 —— 而演示模式存在的全部意义就是让人看到这个账本能做什么。
 * 所以给一个**显式**的入口(角标上的「载入示例账本」),点一下就有能看的收支、账户余额、
 * 分类占比、订阅与续费日;不点就仍然是干净的空账本。
 *
 * 三条硬约束:
 *   1. **绝不写库**。它只改内存里的 store,而演示态根本没有同步层(见 DatabaseIntegrationGate
 *      的 isDemo 分支与 SqlDataSyncGate 自己的守卫)。这份数据从没进过数据库,刷新就没了。
 *   2. **不产生悬垂引用**。分类只从**当前账本里真实存在的分类**里挑;挑不到就不写那一笔 ——
 *      悬垂的 categoryId 会让列表、筛选、助手计数、首页占比四处口径互相矛盾(见
 *      `store/restoreCategoryReference.test.ts`)。
 *   3. **可重复**:同一个 now 生成的结果逐字节一致(测试用固定 now 钉死),载入是整份替换,
 *      点第二次不会叠加出双份流水。
 *
 * 时间口径:`date` 写成**本地墙上时间**(`YYYY-MM-DDTHH:mm:ss`,不带 Z)——
 * 这样「昨天」在任何时区都显示成昨天,不会被 UTC 偏移推到前两天或后两天。
 */

/** 示例账本的账户。id 固定,便于测试与「点两次不会翻倍」的核对。 */
const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: 'demo-acc-bank',
    name: '招商银行储蓄卡',
    type: 'debit',
    initialBalance: 12_000,
    sortOrder: 1
  },
  { id: 'demo-acc-wallet', name: '微信钱包', type: 'ewallet', initialBalance: 1_500, sortOrder: 2 },
  { id: 'demo-acc-cash', name: '现金', type: 'cash', initialBalance: 400, sortOrder: 3 }
];

/**
 * 示例流水。`dayOffset` 是「今天往前几天」,`hour` 只用于让同一天的几笔有先后顺序
 * (列表按日期排序,同一时刻的先后会不稳定)。金额单位元,已含正负号。
 */
interface SampleTransactionSeed {
  id: string;
  type: TransactionItem['type'];
  categoryId: string;
  accountId: string;
  amount: number;
  note: string;
  tags: string[];
  /** 相对基准日往前几天(本月的那些)。 */
  dayOffset?: number;
  /** 或:往前几个月 + 当月第几日(上月的那些)。日历口径,不受基准日是几号影响。 */
  monthsAgo?: number;
  dayOfMonth?: number;
  hour: number;
}

const SAMPLE_TRANSACTION_SEEDS: SampleTransactionSeed[] = [
  /*
   * 先放**上个月**的四笔。只留本月的话,「近 6 个月趋势」只有一根柱子,
   * 「较上月 +¥X」也永远是跟 0 比 —— 那张图等于没在演示。
   *
   * 上月这几笔按**日历**口径(往前一个月的第 N 日),所以「上月」永远是上个月,
   * 不会因为今天是月初就把它们算进本月;本月的那些按「往前 N 天」,
   * 备注里也就不写「本月」两个字(月初时它们可能落到上个月,写了就自相矛盾)。
   */
  {
    id: 'demo-tx-salary-prev',
    type: 'income',
    categoryId: 'cat-salary',
    accountId: 'demo-acc-bank',
    amount: 18_000,
    note: '上月工资',
    tags: ['工资'],
    monthsAgo: 1,
    dayOfMonth: 22,
    hour: 10
  },
  {
    id: 'demo-tx-rent-prev',
    type: 'expense',
    categoryId: 'cat-housing',
    accountId: 'demo-acc-bank',
    amount: 4_200,
    note: '上月房租',
    tags: ['固定支出'],
    monthsAgo: 1,
    dayOfMonth: 21,
    hour: 9
  },
  {
    id: 'demo-tx-utilities-prev',
    type: 'expense',
    categoryId: 'cat-utilities',
    accountId: 'demo-acc-bank',
    amount: 255.6,
    note: '上月水电燃气',
    tags: ['固定支出'],
    monthsAgo: 1,
    dayOfMonth: 19,
    hour: 20
  },
  {
    id: 'demo-tx-shopping-prev',
    type: 'expense',
    categoryId: 'cat-shopping',
    accountId: 'demo-acc-wallet',
    amount: 312.4,
    note: '上月超市采购',
    tags: [],
    monthsAgo: 1,
    dayOfMonth: 18,
    hour: 19
  },
  /* 本月(或最近这些天) */
  {
    id: 'demo-tx-salary',
    type: 'income',
    categoryId: 'cat-salary',
    accountId: 'demo-acc-bank',
    amount: 18_000,
    note: '工资',
    tags: ['工资'],
    dayOffset: 22,
    hour: 10
  },
  {
    id: 'demo-tx-rent',
    type: 'expense',
    categoryId: 'cat-housing',
    accountId: 'demo-acc-bank',
    amount: 4_200,
    note: '房租',
    tags: ['固定支出'],
    dayOffset: 21,
    hour: 9
  },
  {
    id: 'demo-tx-utilities',
    type: 'expense',
    categoryId: 'cat-utilities',
    accountId: 'demo-acc-bank',
    amount: 268.4,
    note: '水电燃气',
    tags: ['固定支出'],
    dayOffset: 19,
    hour: 20
  },
  {
    id: 'demo-tx-mobile',
    type: 'expense',
    categoryId: 'cat-utilities',
    accountId: 'demo-acc-wallet',
    amount: 59,
    note: '手机套餐',
    tags: ['固定支出'],
    dayOffset: 16,
    hour: 8
  },
  {
    id: 'demo-tx-shopping-daily',
    type: 'expense',
    categoryId: 'cat-shopping',
    accountId: 'demo-acc-cash',
    amount: 79.9,
    note: '日用品',
    tags: [],
    dayOffset: 14,
    hour: 18
  },
  {
    id: 'demo-tx-taxi',
    type: 'expense',
    categoryId: 'cat-transport',
    accountId: 'demo-acc-wallet',
    amount: 41.2,
    note: '打车',
    tags: [],
    dayOffset: 12,
    hour: 22
  },
  {
    id: 'demo-tx-invest-income',
    type: 'income',
    categoryId: 'cat-invest-income',
    accountId: 'demo-acc-bank',
    amount: 126.35,
    note: '货基收益',
    tags: [],
    dayOffset: 10,
    hour: 15
  },
  {
    id: 'demo-tx-pharmacy',
    type: 'expense',
    categoryId: 'cat-health',
    accountId: 'demo-acc-cash',
    amount: 56.5,
    note: '药店',
    tags: [],
    dayOffset: 7,
    hour: 19
  },
  {
    id: 'demo-tx-movie',
    type: 'expense',
    categoryId: 'cat-entertainment',
    accountId: 'demo-acc-wallet',
    amount: 88,
    note: '电影票',
    tags: ['周末'],
    dayOffset: 5,
    hour: 21
  },
  {
    id: 'demo-tx-supermarket',
    type: 'expense',
    categoryId: 'cat-shopping',
    accountId: 'demo-acc-wallet',
    amount: 236.7,
    note: '超市采购',
    tags: [],
    dayOffset: 3,
    hour: 19
  },
  {
    id: 'demo-tx-subscription',
    type: 'expense',
    categoryId: 'cat-entertainment',
    accountId: 'demo-acc-wallet',
    amount: 15,
    note: '音乐会员',
    tags: ['订阅'],
    dayOffset: 2,
    hour: 7
  },
  {
    id: 'demo-tx-metro',
    type: 'expense',
    categoryId: 'cat-transport',
    accountId: 'demo-acc-wallet',
    amount: 6,
    note: '地铁',
    tags: [],
    dayOffset: 1,
    hour: 8
  },
  {
    id: 'demo-tx-lunch',
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'demo-acc-wallet',
    amount: 32,
    note: '午餐',
    tags: [],
    dayOffset: 1,
    hour: 12
  },
  {
    id: 'demo-tx-coffee',
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'demo-acc-wallet',
    amount: 18,
    note: '咖啡',
    tags: ['提神'],
    dayOffset: 0,
    hour: 9
  }
];

/**
 * 示例里要用的分类。**按顺序取第一个在当前账本里真实存在的**:
 * 默认分类被改名或删掉时,这些 id 可能不存在,那时退回「同类的第一个」,
 * 再不行就不写这一笔(宁可少一笔,也不留悬垂引用)。
 */
const SAMPLE_CATEGORY_PREFERENCES: Record<
  string,
  { preferredId: string; kind: 'income' | 'expense' }
> = {
  'cat-salary': { preferredId: 'cat-salary', kind: 'income' },
  'cat-housing': { preferredId: 'cat-housing', kind: 'expense' },
  'cat-utilities': { preferredId: 'cat-utilities', kind: 'expense' },
  'cat-shopping': { preferredId: 'cat-shopping', kind: 'expense' },
  'cat-transport': { preferredId: 'cat-transport', kind: 'expense' },
  'cat-invest-income': { preferredId: 'cat-invest-income', kind: 'income' },
  'cat-health': { preferredId: 'cat-health', kind: 'expense' },
  'cat-entertainment': { preferredId: 'cat-entertainment', kind: 'expense' },
  'cat-food': { preferredId: 'cat-food', kind: 'expense' }
};

const SAMPLE_SUBSCRIPTIONS: Array<{
  id: string;
  name: string;
  amount: number;
  provider: string;
  /** 今天往后几天续费 */
  dueInDays: number;
}> = [
  {
    id: 'demo-sub-spotify',
    name: 'Spotify Premium',
    amount: 15,
    provider: 'Spotify',
    dueInDays: 4
  },
  {
    id: 'demo-sub-mobile',
    name: '中国移动 5G 套餐',
    amount: 59,
    provider: '中国移动',
    dueInDays: 12
  },
  { id: 'demo-sub-icloud', name: 'iCloud+ 200GB', amount: 21, provider: 'Apple', dueInDays: 19 }
];

/**
 * 示例负债:一张信用卡 + 一笔消费贷。
 *
 * 「还款管理」页看的是负债与还款记录 —— 只填流水的话那一页仍然是空的(探针实测:
 * 载入示例后 17 个页面里只有它还显示「暂无数据」),所以这里补上。
 * `balance` 是**当前**余额;还款记录里的 `balanceBefore` 是还款前的余额,两者必须自洽,
 * 否则「删除这笔记录」时会按错的基数还原本金(见 useAppPreferences 里那段注释)。
 */
const SAMPLE_DEBTS: DebtItem[] = [
  {
    id: 'demo-debt-card',
    name: '招行信用卡',
    type: 'credit-card',
    status: 'active',
    balance: 8_640.5,
    annualRate: 18.25,
    billDay: 5,
    repaymentDay: 20,
    repaymentMethod: 'minimum-payment',
    repaymentRecordMode: 'manual',
    paymentAccount: 'demo-acc-bank'
  },
  {
    id: 'demo-debt-loan',
    name: '消费贷(车贷)',
    type: 'consumer-loan',
    status: 'active',
    balance: 12_000,
    annualRate: 4.35,
    loanPrincipal: 20_000,
    totalPeriods: 24,
    paidPeriods: 18,
    remainingMonths: 6,
    repaymentMethod: 'equal-installment',
    repaymentRecordMode: 'manual',
    paymentAccount: 'demo-acc-bank'
  }
];

/** 信用卡那笔上个月还过 1,500(余额因此是还款后的 8,640.50)。 */
const SAMPLE_REPAYMENT_RECORDS: Array<
  Omit<RepaymentRecord, 'paidAt' | 'createdAt'> & { dayOffset: number }
> = [
  {
    id: 'demo-repayment-card',
    debtId: 'demo-debt-card',
    amount: 1_500,
    paymentAccount: 'demo-acc-bank',
    note: '最低还款',
    recordMode: 'manual',
    balanceBefore: 10_140.5,
    dayOffset: 8
  }
];

/** 示例月收入:与流水里那笔工资一致,负债率才算得对。 */
const SAMPLE_MONTHLY_INCOME = 18_000;

function createDemoSampleInvestments(now: Date): {
  investmentPositions: InvestmentPosition[];
  investmentGoals: InvestmentGoal[];
  investmentWatchlist: InvestmentWatchItem[];
} {
  const stamp = now.toISOString();
  return {
    investmentPositions: [
      {
        id: 'demo-investment-index',
        name: '沪深300指数基金',
        category: 'index-fund',
        platform: '示例账户',
        linkedAccountId: 'demo-acc-bank',
        investedAmount: 18_000,
        currentValue: 19_260,
        fundCode: '510300',
        holdingShares: 12_000,
        monthlyContribution: 1_500,
        targetAllocation: 45,
        riskLevel: 'medium',
        note: '用于演示持仓、收益和定投信息。',
        isActive: true,
        createdAt: stamp,
        updatedAt: stamp
      },
      {
        id: 'demo-investment-bond',
        name: '短债基金',
        category: 'fixed-income',
        platform: '示例账户',
        linkedAccountId: 'demo-acc-bank',
        investedAmount: 12_000,
        currentValue: 12_168,
        fundCode: '006102',
        holdingShares: 11_500,
        targetAllocation: 30,
        riskLevel: 'low',
        note: '用于演示低风险资产。',
        isActive: true,
        createdAt: stamp,
        updatedAt: stamp
      },
      {
        id: 'demo-investment-gold',
        name: '黄金 ETF',
        category: 'gold',
        platform: '示例账户',
        linkedAccountId: 'demo-acc-bank',
        investedAmount: 6_000,
        currentValue: 6_372,
        fundCode: '518880',
        holdingShares: 2_100,
        targetAllocation: 15,
        riskLevel: 'medium',
        note: '用于演示分散配置。',
        isActive: true,
        createdAt: stamp,
        updatedAt: stamp
      }
    ],
    investmentGoals: [
      {
        id: 'demo-investment-goal',
        name: '三年备用金',
        kind: 'emergency',
        targetAmount: 60_000,
        currentAmount: 24_000,
        monthlyContribution: 2_000,
        targetDate: `${now.getFullYear() + 3}-12-31`,
        priority: 'high',
        note: '用于演示目标进度。',
        createdAt: stamp,
        updatedAt: stamp
      }
    ],
    investmentWatchlist: [
      {
        id: 'demo-watch-index',
        name: '中证红利 ETF',
        code: '515180',
        platform: '示例行情',
        tags: ['指数', '红利'],
        note: '演示自选基金。',
        lastRiskLevel: 'medium',
        createdAt: stamp,
        updatedAt: stamp
      },
      {
        id: 'demo-watch-tech',
        name: '科创板 50 ETF',
        code: '588000',
        platform: '示例行情',
        tags: ['指数', '成长'],
        note: '演示自选基金。',
        lastRiskLevel: 'high',
        createdAt: stamp,
        updatedAt: stamp
      }
    ]
  };
}

/** 本地墙上时间(不带 Z):「昨天」在任何时区都显示成昨天。 */
function toLocalIso(date: Date, hour: number): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const clock = `${String(hour).padStart(2, '0')}:00:00`;
  return `${year}-${month}-${day}T${clock}`;
}

function toLocalDateOnly(date: Date): string {
  return toLocalIso(date, 12).slice(0, 10);
}

function shiftDays(base: Date, days: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return next;
}

/**
 * 种子 → 具体日期。
 * 上月的那些按**日历**口径(往前一个月的第 N 日):「上月」永远是上个月;
 * 本月的那些按「往前 N 天」:备注里不带「本月」,月初落到上个月也不算自相矛盾。
 */
function resolveSeedDate(seed: SampleTransactionSeed, now: Date): Date {
  if (seed.monthsAgo !== undefined && seed.dayOfMonth !== undefined) {
    return new Date(now.getFullYear(), now.getMonth() - seed.monthsAgo, seed.dayOfMonth);
  }
  return shiftDays(now, -(seed.dayOffset ?? 0));
}

/**
 * 给每个示例分类 id 找一个**真实存在**的分类 id。
 * 优先用默认分类里那个同名 id;它不在了就退回同 kind 的第一个;都没有就返回空串(调用方跳过这一笔)。
 */
function resolveCategoryId(seedCategoryId: string, categories: Category[]): string {
  const preference = SAMPLE_CATEGORY_PREFERENCES[seedCategoryId];
  if (preference && categories.some((item) => item.id === preference.preferredId)) {
    return preference.preferredId;
  }
  const kind = preference?.kind ?? 'expense';
  return categories.find((item) => (item.kind ?? 'expense') === kind)?.id ?? '';
}

export interface DemoSampleLedgerInput {
  /** 当前账本里的分类;示例只引用它们里面的 id。 */
  categories: Category[];
  /** 生成日期的基准(测试传固定值)。 */
  now?: Date;
}

export function createDemoSampleLedger(input: DemoSampleLedgerInput): FinanceDataSnapshot {
  const now = input.now ?? new Date();
  const categories = Array.isArray(input.categories) ? input.categories : [];

  const transactions: TransactionItem[] = [];
  for (const seed of SAMPLE_TRANSACTION_SEEDS) {
    const categoryId = resolveCategoryId(seed.categoryId, categories);
    // 认不出分类就跳过这一笔 —— 留一笔悬垂引用比少一笔糟得多
    if (!categoryId) continue;
    const date = toLocalIso(resolveSeedDate(seed, now), seed.hour);
    transactions.push({
      id: seed.id,
      type: seed.type,
      categoryId,
      accountId: seed.accountId,
      amount: roundMoney(seed.amount),
      date,
      note: seed.note,
      tags: seed.tags,
      source: 'manual',
      status: 'completed',
      updatedAt: date
    });
  }

  const subscriptions: SubscriptionItem[] = SAMPLE_SUBSCRIPTIONS.map((seed) => {
    const renewalDate = toLocalDateOnly(shiftDays(now, seed.dueInDays));
    const stamp = toLocalIso(now, 8);
    return {
      id: seed.id,
      name: seed.name,
      kind: 'digital',
      amount: seed.amount,
      currency: 'CNY',
      billingCycle: 'monthly',
      accountId: 'demo-acc-wallet',
      provider: seed.provider,
      renewalDate,
      expireDate: renewalDate,
      autoRenew: true,
      // 真实状态由 store 的 normalize 按续费日重算(这里给个合法初值即可)
      status: 'active',
      createdAt: stamp,
      updatedAt: stamp
    };
  });

  return {
    transactions,
    categories,
    accounts: SAMPLE_ACCOUNTS,
    subscriptions,
    trashedTransactions: [],
    trashedCategories: [],
    trashedAccounts: [],
    balanceChangeEntries: [],
    trashedSubscriptions: []
  };
}

/**
 * 把示例账本装进内存里的 store。
 * 整份替换(与整份同步同一个动作),所以点第二次不会把流水翻倍。
 *
 * 负债与还款记录走 `useAppPreferences`:它们跟着账本同步,所以也算是账本数据的一部分。
 * 「还款管理」页靠它们才有东西可看 —— 只填流水的话那一页仍然是空的(实测过)。
 */
export function applyDemoSampleLedger(now?: Date): void {
  const baseDate = now ?? new Date();
  const finance = useFinanceStore.getState();
  const snapshot = createDemoSampleLedger({ categories: finance.categories, now: baseDate });
  finance.replaceAllData(snapshot);

  const stamp = toLocalIso(baseDate, 9);
  const debts: DebtItem[] = SAMPLE_DEBTS.map((seed) => ({ ...seed }));
  const repaymentRecords: RepaymentRecord[] = SAMPLE_REPAYMENT_RECORDS.map((seed) => ({
    ...seed,
    paidAt: toLocalIso(shiftDays(baseDate, -seed.dayOffset), 9),
    createdAt: stamp
  }));

  // 用 store 自己的动作写负债:它会走 normalizeDebtItem(补 entryMode / 修正状态)
  useAppPreferences.getState().setRepaymentState({
    debts,
    monthlyIncome: SAMPLE_MONTHLY_INCOME
  });
  useAppPreferences.setState({ repaymentRecords });
  const investments = createDemoSampleInvestments(baseDate);
  useAppPreferences.getState().replaceInvestmentData({
    ...investments,
    investmentAiMessages: []
  });
}
