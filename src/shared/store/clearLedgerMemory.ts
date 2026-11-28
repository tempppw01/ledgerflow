import { useAppPreferences } from './useAppPreferences';
import { useFinanceStore } from './useFinanceStore';
import { useGlobalMemoryStore } from './useGlobalMemoryStore';
import { useSmartBudgetStore } from './useSmartBudgetStore';

/**
 * 把账本恢复到**这台应用刚启动时的样子**:什么人都没登录、也没有任何人的数据。
 *
 * 为什么需要:账本数据只活在内存里(`sqlOnlyStorage` 是空实现),而「退出登录」只清 user、
 * 不动这些 store。于是「A 退出登录 → B 点演示模式」会让 B 看到 A 的账户与流水。
 * 演示模式在两个方向都用它:
 *   · 进入演示:演示账本从这个起点开始,不会显示上一个账号的数据;
 *   · 退出演示(去登录):演示期间录入的东西**留在演示里**,不会被带进随后的真实账号。
 *
 * 为什么是「恢复默认」而不是「清成空数组」——这一点踩过坑:
 * 账本的空状态**不是全空**,而是一册新账本的默认骨架(默认账户「现金 / 银行卡」+
 * 20 个默认分类)。把它清成 `[]` 之后,记一笔的弹层里分类下拉是空的,于是**什么都记不下来**
 * (`请选择分类。`),演示模式就成了一个只能看不能动的壳 —— 而「能录入」正是演示模式的全部意义。
 *
 * 所以这里取每个 store 自己的 `getInitialState()`,而不是在这里再抄一份默认值:
 * 默认值将来变了(加一个默认分类、改一个默认账户),这里自动跟上,不会再漂开。
 * 只清「会写进数据库」的那些切片;只在本机的 UI 偏好(主题、色调、默认落地页、本位币)原样保留。
 */
export function clearLedgerMemory(): void {
  const initialFinance = useFinanceStore.getInitialState();
  const initialPreferences = useAppPreferences.getInitialState();

  useFinanceStore.setState({
    transactions: [],
    categories: initialFinance.categories,
    accounts: initialFinance.accounts,
    subscriptions: [],
    trashedTransactions: [],
    trashedCategories: [],
    trashedAccounts: [],
    balanceChangeEntries: [],
    trashedSubscriptions: [],
    // 分类学习是从流水里长出来的,跟着一起清(引导时的写入口径也是这两项单独处理)
    categoryLearningRules: [],
    categoryLearningEvents: []
  });

  useGlobalMemoryStore.setState({ memories: [] });
  useSmartBudgetStore.setState({ confirmedPlan: null, history: [] });

  useAppPreferences.setState((current) => ({
    ...current,
    rssSubscriptions: initialPreferences.rssSubscriptions,
    investmentPositions: [],
    investmentPositionHistory: [],
    investmentGoals: [],
    investmentWatchlist: [],
    investmentAiMessages: [],
    debts: [],
    repaymentRecords: [],
    monthlyIncome: 0,
    creditDrafts: [],
    forecastBills: []
  }));
}
