import type { Account } from '../../../entities/account/types';
import type { Category } from '../../../entities/category/types';
import type { BalanceChangeEntry } from '../../../entities/transaction/types';
import {
  BALANCE_CHANGE_TYPE_LABELS,
  UNKNOWN_BALANCE_CHANGE_LABEL
} from '../../balance-changes/model/balanceChangeLabels';
import type { TransactionItem, TransactionType } from '../../../entities/transaction/types';
import type { SubscriptionItem } from '../../../entities/subscription/types';
import { ACCOUNT_TYPE_LABELS } from '../../accounts/model/accountTypes';
import {
  BILLING_CYCLE_LABELS,
  SUBSCRIPTION_KIND_LABELS,
  toMonthlyAmount
} from '../../subscriptions/model/subscriptionCost';
import {
  SUBSCRIPTION_STATUS_LABELS,
  resolveSubscriptionStatus
} from '../../subscriptions/model/subscriptionStatus';
import { detectSubscriptionSuggestion } from '../workbench/workbenchUtils';
import { buildDuplicateGroups } from '../../transactions/model/duplicateGroups';
import {
  findDuplicateSubscription,
  normalizeSubscriptionName
} from '../../subscriptions/model/subscriptionDuplicate';
import type { BudgetRecommendation } from '../../smart-budget/model/budgetPlanner';
import { syncRecommendationWithExpenseCategories } from '../../smart-budget/model/budgetPlan';
import {
  buildBudgetTrackingRows,
  formatMonthKey,
  parseDateInput
} from '../../smart-budget/model/budgetInsights';
import { buildBudgetOverview } from '../../smart-budget/model/budgetOverview';
import { calculateBudgetHealth } from '../../smart-budget/model/budgetHealth';
import {
  calculateBudgetPacing,
  type BudgetPacingStatus
} from '../../smart-budget/model/budgetPacing';
import type {
  AccountUpdatePayload,
  AddTransactionAction,
  RestoreTransactionResult
} from '../../../shared/store/useFinanceStore';
import { isBalanceAffectingStatus, todayLocalDateKey } from '../../../shared/lib/localDate';
import {
  filterCountableTransactions,
  getSignedAmount,
  isTransactionRefundLike,
  summarizeTransactions
} from '../../../shared/lib/transactionMetrics';
import type { ChatToolCall, ChatToolDefinition } from '../api/openaiCompatibleClient';
import {
  type AccountResolveSource,
  ensureAccountId,
  ensureCategoryId,
  inferCategoryFromText,
  inferSourceFromText,
  normalizeMoney,
  resolveDraftAccountTarget
} from '../workbench/workbenchMapping';
import { resolveTransactionLocalDay } from '../../../shared/lib/localDate';

export interface AgentToolContext {
  categories: Category[];
  trashedCategories: Category[];
  accounts: Account[];
  trashedAccounts: Account[];
  transactions: TransactionItem[];
  trashedTransactions: TransactionItem[];
  /**
   * 订阅。查是只读的;新建会落到订阅列表(可撤销),但助手**不改不删**已有订阅 ——
   * 改周期/金额要在订阅页里看清楚再改,这里只做「把刚说的这条记成订阅」。
   */
  subscriptions: SubscriptionItem[];
  /** 回收站里的订阅:用户说「把我删掉的订阅找回来」时要能查到它们(不计入月成本)。 */
  trashedSubscriptions: SubscriptionItem[];
  /** 余额变动记录(含手动调整):账单流水解释不了「余额为什么变了」。 */
  balanceChangeEntries: BalanceChangeEntry[];
  addSubscription: (
    payload: Omit<SubscriptionItem, 'id' | 'createdAt' | 'updatedAt' | 'status'>
  ) => string;
  removeSubscription: (id: string) => void;
  /** 从回收站恢复订阅(store 的 restoreSubscription)。 */
  restoreSubscription: (id: string) => void;
  /** 全量覆盖式更新(store 的契约),所以调用方必须先把原行合并好再传。 */
  updateSubscription: (
    id: string,
    payload: Omit<SubscriptionItem, 'id' | 'createdAt' | 'updatedAt'>
  ) => void;
  /**
   * 把某个订阅的这一期记成支出流水(store 同时推进续费日)。
   * 失败时抛错(账户被删、订阅不存在),由工具转成给模型看的 error。
   */
  generateSubscriptionCharge: (id: string) => GeneratedSubscriptionCharge;
  /**
   * 已确认的预算方案;用户没做过预算设置时是 null。
   *
   * 预算数**必须来自这里**,不能让模型拿「收入 × 某个比例」自己算:智能预算页的
   * 「本月预算 / 已经用掉」是这套方案 + 账本分类算出来的,助手另算一套,
   * 同一屏就会出现两个预算数。
   */
  budgetRecommendation: BudgetRecommendation | null;
  addCategory: (name: string, options?: { kind?: Category['kind']; parentId?: string }) => string;
  updateCategory: (id: string, payload: Partial<Omit<Category, 'id'>>) => void;
  removeCategory: (id: string) => void;
  restoreCategory: (id: string) => void;
  addAccount: (name: string, type?: Account['type'], initialBalance?: number) => string;
  updateAccount: (id: string, payload: AccountUpdatePayload) => void;
  updateAccountBalance: (id: string, balance: number) => void;
  removeAccount: (id: string) => void;
  restoreAccount: (id: string) => void;
  addTransaction: AddTransactionAction;
  updateTransaction: (id: string, payload: Omit<TransactionItem, 'id'>) => void;
  removeTransaction: (id: string) => void;
  /** 返回恢复结果:退款/冲正会随原交易一起回来,所以是「恢复了几笔」而不是 void。 */
  restoreTransaction: (id: string) => RestoreTransactionResult;
}

export type AgentActionKind = 'read' | 'create' | 'update' | 'delete';

/** 可持久化到会话记录里的操作摘要。 */
export interface AgentActionView {
  id: string;
  kind: AgentActionKind;
  label: string;
  undoable: boolean;
}

export interface AgentUndoEntry {
  id: string;
  run: () => void;
}

/**
 * 生成订阅支出的结果。
 *
 * store 的 action 只回 `transactionId`,那是**不够的**:它同时写了流水(insert)、
 * 又推进了订阅的续费日(update),而工具上下文里的两份数组是本轮开头拍的工作副本。
 * 不把这两行带回来,同一轮里接着问「本月花了多少」就会漏掉刚记的那笔、
 * 「下次什么时候扣」也还是旧日期 —— 同一个回答里两套数。
 */
export interface GeneratedSubscriptionCharge {
  transactionId: string;
  duplicated: boolean;
  transaction?: TransactionItem;
  subscription?: SubscriptionItem;
}

export interface AgentToolExecution {
  /** 回传给模型的工具结果(JSON 文本)。 */
  content: string;
  views: AgentActionView[];
  undo: AgentUndoEntry[];
}

const MAX_QUERY_LIMIT = 50;

const TRANSACTION_TYPES: TransactionType[] = ['expense', 'income', 'budget', 'repayment'];
const FUND_ACCOUNT_TYPES = ['cash', 'debit', 'savings', 'virtual'] as const;
type FundAccountType = (typeof FUND_ACCOUNT_TYPES)[number];
const ACCOUNT_TYPE_OPTIONS = [
  'cash',
  'debit',
  'savings',
  'credit',
  'virtual',
  'liability',
  'receivable'
] as const;

export const ASSISTANT_AGENT_TOOLS: ChatToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'list_accounts',
      description:
        '查询资金账户的名称、id、类型、余额、关联流水数和汇总。新增账单、修改账户、校准余额或删除账户前先调用它确认目标;可同时查看回收站。',
      parameters: {
        type: 'object',
        properties: {
          keyword: { type: 'string', description: '账户名称或类型关键词,留空返回全部' },
          type: {
            type: 'string',
            enum: ACCOUNT_TYPE_OPTIONS,
            description: '只看某种账户类型'
          },
          includeTrashed: { type: 'boolean', description: '是否包含回收站中的账户' },
          limit: { type: 'number', description: '最多返回数量,默认 20,最大 50' }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_account',
      description:
        '新建现金、借记卡、储蓄卡或虚拟支付账户。用户明确说出账户名和类型后调用;创建前先 list_accounts 检查是否重名。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '账户名称,1-24 个字符' },
          type: {
            type: 'string',
            enum: FUND_ACCOUNT_TYPES,
            description: '资金账户类型'
          },
          initialBalance: { type: 'number', description: '开户时的初始余额,缺省为 0' }
        },
        required: ['name', 'type'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_account',
      description:
        '修改资金账户名称或类型。先 list_accounts 确认唯一 id;匹配多个账户时让用户选择。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '账户 id,优先使用' },
          name: { type: 'string', description: '没有 id 时用于匹配当前账户名称' },
          newName: { type: 'string', description: '新的账户名称,不修改时留空' },
          type: {
            type: 'string',
            enum: FUND_ACCOUNT_TYPES,
            description: '新的账户类型,不修改时留空'
          }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'adjust_account_balance',
      description:
        '把某个资金账户的当前余额校准到用户确认的数值。适用于“实际余额只剩多少”,不用于新增消费或收入账单。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '账户 id,优先使用' },
          name: { type: 'string', description: '没有 id 时用于匹配账户名称' },
          balance: { type: 'number', description: '校准后的当前余额,可为负数' }
        },
        required: ['balance'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_account',
      description:
        '把资金账户移入回收站。若账户仍有关联流水,首次调用会返回风险信息;只有用户明确确认后才能传 confirmLinkedTransactions=true。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '账户 id,优先使用' },
          name: { type: 'string', description: '没有 id 时用于匹配账户名称' },
          confirmLinkedTransactions: {
            type: 'boolean',
            description: '用户已明确确认连同关联流水影响一起删除时设为 true'
          }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'restore_account',
      description: '从回收站恢复账户。先用 list_accounts(includeTrashed=true)确认目标。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '回收站账户 id,优先使用' },
          name: { type: 'string', description: '没有 id 时用于匹配账户名称' }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_categories',
      description:
        '列出账本中的分类(id、名称、收支类型、上级分类)以及回收站里的分类。新增/移动/删除分类或需要确认分类归属前调用它。',
      parameters: {
        type: 'object',
        properties: {
          includeTrashed: { type: 'boolean', description: '是否同时返回回收站中的分类' },
          keyword: { type: 'string', description: '按分类名称筛选,留空返回全部' }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_category',
      description:
        '新建记账分类(可选作为某个一级分类的子分类)。用户说“给我加一个宠物/健身分类”这类要求时调用;创建前先 list_categories 看是否已存在同名。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '分类名称,1-24 个字符' },
          kind: {
            type: 'string',
            enum: ['expense', 'income'],
            description: '收支类型,缺省按支出'
          },
          parent: {
            type: 'string',
            description: '上级分类的名称或 id;留空表示一级分类。只能挂到一级分类下(最多两级)'
          }
        },
        required: ['name'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_category',
      description:
        '给分类改名,或把分类移到另一个一级分类下(也可移回一级)。用户说“把外卖改名叫外食”“把外卖归到餐饮下面”时调用。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '分类 id,优先使用(先用 list_categories 拿到)' },
          name: { type: 'string', description: '要修改的分类名称或 id(没有 id 时用名称定位)' },
          newName: { type: 'string', description: '新的分类名称,不改名时留空' },
          parent: {
            type: 'string',
            description: '目标上级分类的名称或 id;传空字符串表示移回一级分类;留空表示不改归属'
          }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_category',
      description:
        '把分类移入回收站(可恢复)。会影响历史账单:该分类下的账单会变成“未分类”,其子分类会被提升为一级分类。命中影响时先向用户说明并拿到确认,再带 confirmImpact=true 调一次。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '分类 id,优先使用' },
          name: { type: 'string', description: '分类名称(没有 id 时用名称定位)' },
          confirmImpact: {
            type: 'boolean',
            description: '该分类有账单或子分类时,用户确认影响后传 true'
          }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'restore_category',
      description:
        '把回收站里的分类恢复回来。用户说“把刚才删的分类找回来”时,先 list_categories(includeTrashed=true) 拿到 id,再调用它。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '回收站中分类的 id' },
          name: { type: 'string', description: '分类名称(没有 id 时用名称定位)' }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'query_transactions',
      description: '按条件检索账单明细,返回用于定位待修改/待删除账单的 id。',
      parameters: {
        type: 'object',
        properties: {
          keyword: { type: 'string', description: '备注、标签、分类或账户关键词' },
          type: { type: 'string', enum: TRANSACTION_TYPES },
          category: { type: 'string', description: '分类名称' },
          startDate: { type: 'string', description: '开始日期 YYYY-MM-DD' },
          endDate: { type: 'string', description: '结束日期 YYYY-MM-DD' },
          limit: { type: 'number', description: `返回条数,默认 10,最多 ${MAX_QUERY_LIMIT}` },
          includeTrashed: {
            type: 'boolean',
            description: '是否检索回收站里的账单(用于找回来删错的那笔)'
          }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'summarize_transactions',
      description: '按分类、账户或类型汇总区间内的账单金额,回答“花了多少”这类问题。',
      parameters: {
        type: 'object',
        properties: {
          startDate: { type: 'string', description: '开始日期 YYYY-MM-DD' },
          endDate: { type: 'string', description: '结束日期 YYYY-MM-DD' },
          groupBy: { type: 'string', enum: ['category', 'account', 'type'] }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_budget_status',
      description:
        '查询智能预算里「已确认方案」的执行情况:本月预算、已经用掉、还能花、各分类用量,以及按当前节奏推算的月底结果。回答「这个月预算还够吗」「哪个分类超了」时用它 —— 预算数只能来自这里,不要拿收入或历史支出自己推算。只读。',
      parameters: {
        type: 'object',
        properties: {
          month: { type: 'string', description: '月份 YYYY-MM,缺省为当前月' }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'restore_subscription',
      description:
        '把回收站里的订阅恢复回来。用户说「把删掉的那个订阅找回来」时,先用 list_subscriptions(includeTrashed=true) 拿到 id 再调用。可撤销(撤销会重新放回回收站)。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '回收站中订阅的 id' }
        },
        required: ['id'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_balance_changes',
      description:
        '查询账户余额的变动记录:每一笔是收入入账 / 支出扣减 / 预算变动 / 还款扣减 / 退款回补 / 手动调整,并给出变动前后余额。回答「余额为什么少了」「这笔调整是谁改的」时用它 —— 账单流水里**没有**手动调整,只查流水解释不了余额变化。只读。',
      parameters: {
        type: 'object',
        properties: {
          account: { type: 'string', description: '账户名称,缺省为全部账户' },
          type: {
            type: 'string',
            enum: [
              'transaction-income',
              'transaction-expense',
              'transaction-budget',
              'transaction-repayment',
              'transaction-refund',
              'manual-adjustment'
            ],
            description: '只看某种变动类型'
          },
          startDate: { type: 'string', description: '开始日期 YYYY-MM-DD' },
          endDate: { type: 'string', description: '结束日期 YYYY-MM-DD' },
          limit: { type: 'number', description: '返回条数,默认 20,最多 50' }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'find_subscription_candidates',
      description:
        '在账单流水里找「像是订阅、但订阅管理里还没登记」的支出:按备注聚合,用与账单预览卡相同的关键词规则判断像不像订阅,再与已有订阅按名称比对。回答「我有哪些订阅没登记」「每月还有哪些固定支出漏了」时用它。只读,不会创建订阅。',
      parameters: {
        type: 'object',
        properties: {
          months: {
            type: 'number',
            description: '往回看几个月,默认 6,最多 12'
          }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'find_duplicate_transactions',
      description:
        '找出疑似重复记账的账单:按订单号 / 商户单号,或「同一天 + 同金额 + 同方向 + 同备注」分组,返回每组条数与条目 id。与交易页「检查重复账单」用的是同一份规则。**只报告不删除** —— 要删必须先让用户逐组确认。',
      parameters: {
        type: 'object',
        properties: {
          includeTrashed: {
            type: 'boolean',
            description: '是否连回收站里的账单一起查'
          }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_subscriptions',
      description:
        '查询订阅服务:名称、金额、计费周期、下次续费/到期日、状态,以及按月折算后的月成本合计(按币种分组)。回答“我每月订阅要扣多少钱”“有哪些订阅快到期了”“XX 会员多少钱”这类问题时用它 —— 订阅数据不在账单流水里,不要用 summarize_transactions 猜。只读,不会改动订阅。',
      parameters: {
        type: 'object',
        properties: {
          keyword: { type: 'string', description: '订阅名称、服务商或备注关键词' },
          status: {
            type: 'string',
            enum: ['active', 'due-soon', 'expired', 'paused'],
            description: '只看某个状态的订阅;缺省返回全部'
          },
          billingCycle: {
            type: 'string',
            enum: ['monthly', 'quarterly', 'semiannual', 'yearly', 'custom'],
            description: '只看某种计费周期'
          },
          includeTrashed: {
            type: 'boolean',
            description: '是否连回收站里已删除的订阅一起查(用于找回删错的那条)'
          }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_subscription',
      description:
        '新增一个订阅(会员、话费套餐、包年服务等),记进订阅列表,之后由用户在订阅页续费/生成支出。只在用户明确要“记成订阅/加到订阅管理”时调用;如果只是「这个月 Netflix 花了 68」,那是账单,应该用 create_transactions。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '订阅名称,例如「Netflix 高级会员」' },
          amount: { type: 'number', description: '每期金额,正数' },
          currency: { type: 'string', description: '币种,默认 CNY;外币原样传入,不做汇率折算' },
          billingCycle: {
            type: 'string',
            enum: ['monthly', 'quarterly', 'semiannual', 'yearly', 'custom'],
            description: '计费周期,默认每月'
          },
          customCycleDays: {
            type: 'number',
            description: 'billingCycle=custom 时的天数,必须大于 0'
          },
          kind: {
            type: 'string',
            enum: ['digital', 'mobile', 'membership', 'other'],
            description: '订阅类型:数字订阅/话费通信/会员卡/其他,认不出就用 other'
          },
          account: {
            type: 'string',
            description: '扣费账户名称,可省略;给了就必须是账本里已有的账户'
          },
          provider: { type: 'string', description: '服务商' },
          note: { type: 'string', description: '备注' },
          renewalDate: { type: 'string', description: '下次扣费日 YYYY-MM-DD' },
          expireDate: { type: 'string', description: '到期日 YYYY-MM-DD' },
          autoRenew: { type: 'boolean', description: '是否自动续费,默认 true' }
        },
        required: ['name', 'amount'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_subscription',
      description:
        '修改一个已有订阅:金额、周期、币种、名称、扣费账户、下次扣费日、备注,或者暂停/恢复它(传 status)。只改用户说到的字段,其余保持不变;可撤销。「已到期/即将到期」是系统按日期算出来的,不能直接设置。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '订阅 id,来自 list_subscriptions' },
          name: { type: 'string', description: '订阅名称,没有 id 时用它定位' },
          newName: { type: 'string', description: '要改名时的新名称' },
          amount: { type: 'number', description: '新的每期金额,正数' },
          currency: { type: 'string', description: '新的币种,三位字母代码' },
          billingCycle: {
            type: 'string',
            enum: ['monthly', 'quarterly', 'semiannual', 'yearly', 'custom'],
            description: '新的计费周期'
          },
          customCycleDays: { type: 'number', description: 'billingCycle=custom 时的天数' },
          status: {
            type: 'string',
            enum: ['active', 'paused'],
            description: 'active=恢复,paused=暂停'
          },
          account: {
            type: 'string',
            description: '新的扣费账户名称(必须是已有账户);传空字符串表示清空'
          },
          provider: { type: 'string', description: '服务商' },
          note: { type: 'string', description: '备注' },
          renewalDate: {
            type: 'string',
            description: '下次扣费日 YYYY-MM-DD;传空字符串表示清空'
          },
          expireDate: { type: 'string', description: '到期日 YYYY-MM-DD;传空字符串表示清空' },
          autoRenew: { type: 'boolean', description: '是否自动续费' }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'generate_subscription_charge',
      description:
        '把某个订阅的这一期记成一条支出流水:金额取订阅金额,并自动把续费日推进到下一期(同一天同一订阅不会重复记账)。只在用户明确要求「把这期订阅记上/把扣费记下来」时调用;只是问「扣多少/什么时候扣」用 list_subscriptions。可撤销(撤销会删掉流水并把续费日退回上一期)。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '订阅 id,来自 list_subscriptions' },
          name: { type: 'string', description: '订阅名称,没有 id 时用它定位' }
        },
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_transactions',
      description: '新增一笔或多笔账单。金额始终为正数,收入/支出由 type 决定;日期缺省为今天。',
      parameters: {
        type: 'object',
        properties: {
          transactions: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['expense', 'income'], description: '支出或收入' },
                amount: { type: 'number', description: '正数金额' },
                date: { type: 'string', description: 'YYYY-MM-DD,缺省为今天' },
                category: { type: 'string', description: '分类名称,缺省时按备注推断' },
                account: { type: 'string', description: '账户名称,缺省时按来源推断' },
                note: { type: 'string', description: '备注' },
                tags: { type: 'array', items: { type: 'string' } }
              },
              required: ['type', 'amount'],
              additionalProperties: false
            }
          }
        },
        required: ['transactions'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_transaction',
      description: '按 id 修改一笔已有账单,只需传要改的字段。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '账单 id,可通过 query_transactions 获取' },
          type: { type: 'string', enum: TRANSACTION_TYPES },
          amount: { type: 'number' },
          date: { type: 'string', description: 'YYYY-MM-DD' },
          category: { type: 'string' },
          account: { type: 'string' },
          note: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } }
        },
        required: ['id'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_transaction',
      description: '按 id 删除一笔账单(进入回收站,可撤销)。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '账单 id,可通过 query_transactions 获取' }
        },
        required: ['id'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'restore_transaction',
      description:
        '把回收站里的账单恢复回账本。用户说“把刚才删的那笔找回来”时,先用 query_transactions(includeTrashed=true) 拿到 id,再调用它。可撤销。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '回收站中账单的 id' }
        },
        required: ['id'],
        additionalProperties: false
      }
    }
  }
];

export const ASSISTANT_COMMAND_VOCABULARY = {
  accountQuery: ['有多少钱', '余额', '卡里', '卡内', '钱包', '零钱', '总资产', '净资产', '额度'],
  category: [
    '分类',
    '新建分类',
    '加个分类',
    '改个名',
    '改名',
    '归类',
    '归到',
    '子分类',
    '并入',
    '删掉这个分类'
  ],
  recycle: ['找回', '恢复', '删错了', '误删', '回收站', '撤销删除'],
  subscriptionQuery: [
    '订阅',
    '会员',
    '续费',
    '月费',
    '年费',
    '包月',
    '自动续费',
    '扣费',
    '快要到期'
  ],
  createTransaction: ['花了', '买了', '付了', '扣了', '刷了', '支出', '消费', '转账', '付的'],
  createIncome: ['收到', '到账', '发了', '入账', '报销', '退款', '返现'],
  update: ['改成', '改一下', '不是', '应该是', '换成', '调整', '纠正', '记错了', '错了', '重新记'],
  delete: ['删掉', '去掉', '不要了', '取消这笔', '撤销', '移除', '清理', '撤掉', '清掉'],
  confirm: ['确认', '对', '没错', '可以', '是的', '删吧', '继续', '嗯', '行', '好的'],
  cancel: ['不对', '先别', '不要', '取消', '算了', '暂停', '不用了', '别记了', '先这样'],
  time: [
    '今天',
    '昨天',
    '前天',
    '这周',
    '上周',
    '本月',
    '上月',
    '月初',
    '月底',
    '号',
    '日',
    '昨晚',
    '上礼拜'
  ],
  amount: [
    '块',
    '元',
    '毛',
    '角',
    '半',
    '万',
    '千',
    '两百',
    '三百五十',
    '一百二',
    '50大洋',
    '五百整'
  ]
} as const;

export const ASSISTANT_AGENT_INSTRUCTIONS = [
  '你是可以直接操作账本的记账助手,支持查账、记账、改账、删账、从回收站找回,管理资金账户与记账分类,也支持订阅的查询、新建、修改、暂停与恢复、从回收站找回、把这一期的扣费记成支出,以及预算执行情况与健康度。',
  '规则:',
  '1. 需要账本事实(余额、金额、账户、分类、历史账单)时先调用工具,不要凭记忆或历史对话编造数据。账户余额和流水数每次回答前都要重新读取当前状态。',
  '2. 用户明确要求开户时调用 create_account;账户类型只使用现金、借记卡、储蓄卡或虚拟账户。信用卡、借款等负债请在负债模式处理。',
  '3. 用户要求给账户改名或改类型时调用 update_account;校准实际余额时调用 adjust_account_balance。操作前先调用 list_accounts 确认唯一账户;同一轮拿到明确 id 后直接复用,不要为每个后续动作重复查询同一账户。',
  '4. 用户说了明确的账目内容就调用 create_transactions 落账;信息不足时先问一句再动手。',
  '5. 改动已有账单前必须先 query_transactions 找到目标账单 id:改金额/分类/日期用 update_transaction,删除用 delete_transaction(进回收站,可撤销)。',
  '   如果匹配到多笔且无法确定,先列出候选让用户选择,不要批量删除。',
  '6. 删除账户前检查关联流水数。只要 linkedTransactionCount 大于 0,必须先向用户说明影响并等待明确确认,之后才能再次调用 delete_account 并传 confirmLinkedTransactions=true。',
  '7. 用户要找回已删除账户时,先调用 list_accounts(includeTrashed=true),再调用 restore_account。',
  '8. 金额一律为正数,收入/支出由 type 区分;日期缺省用今天。账户余额校准可以输入用户给出的实际余额数值。',
  '9. 始终使用简体中文回答。工具执行完成后,用一两句说明实际结果(账户、余额、金额、分类、时间),不要输出 JSON;禁止只回复“I will”“马上处理”等预告性空话。',
  '10. 涉及投资、信贷的深度分析仍交给对应模式,这里只做账本与资金账户操作和解释。',
  '11. 分类也归你管:用户要新建分类时调用 create_category(可用 parent 挂到已有的某个一级分类下,账本最多两级;同名同级会直接复用并如实说明);改名用 update_category,换上级分类也用它(parent 传名称,传空字符串表示移回一级)。',
  '12. 删除分类调用 delete_category:它会让该分类下的账单变成“未分类”、子分类被提升为一级分类。命中这两种影响时,必须先把这个影响告诉用户并等确认,再带 confirmImpact=true 调一次;删错了用 restore_category 找回(先 list_categories(includeTrashed=true))。',
  '13. 用户要找回已删除的账单时,先 query_transactions(includeTrashed=true) 拿到 id,再 restore_transaction。退款/冲正会随原账单一起回来,如实说明恢复了几笔、有没有转成未分类。',
  '14. 用户问“每月订阅要扣多少钱”“有哪些订阅要续费/快到期”“XX 会员多少钱”时调用 list_subscriptions。订阅费用**不在账单流水里**,不要用 summarize_transactions 或 query_transactions 去凑;没查到就直接说这个账本里没有匹配的订阅;要找回删掉的订阅时带上 includeTrashed=true。',
  '15. 说订阅金额时按工具结果的 monthlyAmount(已按月折算)讲,并说明这是「折算到每月」的口径;不同币种各自合计,**不做汇率折算**,不要把 USD/HKD 的数字和人民币加在一起。整个账本的月成本看 monthlyByCurrency(全部未暂停订阅),带筛选的一次提问看 matchedMonthlyByCurrency;已暂停(paused)的订阅不计入月成本,但要如实说出被排除在外。订阅的修改和删除仍在订阅页完成,你不改不删。',
  '16. 只有用户明确要把某个服务「记成订阅/加到订阅管理」时才调用 create_subscription:名称和金额必填,周期、币种、扣费账户、下次扣费日有就带上,不确定就不要编。用户只是在说一笔已经花掉的钱时,那是账单,用 create_transactions —— 不要把同一件事同时记成订阅和流水。若返回「已存在同名同币种同金额的订阅」,如实说明并让用户去订阅页改金额或改名,不要换个写法硬塞第二条。',
  '17. 用户明确要求「把这期订阅记上/把扣费记下来」时才调用 generate_subscription_charge(先用 list_subscriptions 确认是哪一个,名字对不上就先问)。返回 duplicated=true 表示今天已经记过,直接说「没有重复记账」,不要换个说法再试一次;成功时如实说出金额和推进后的续费日。这个订阅如果是「已暂停」,要顺口提醒一句用户自己暂停过。只是问「扣多少」「什么时候扣」时不要生成流水。',
  '18. 用户要改订阅时才调用 update_subscription,并且只传他要改的那几项 —— 没说的字段会保持原样,不要顺手补齐。暂停/恢复用 status(active/paused);「已到期」「即将到期」是按日期算出来的,不能手写。改完要说清改了什么(例如「Netflix 从 68 改成 78,折合每月不变仍是 78」),不要只说改好了。',
  '19. 预算只有一个来源:用户问「这个月预算还够吗」「哪个分类超了」「还能花多少」时调用 get_budget_status。如果它返回「还没有确认过预算方案」,就照原话让用户去「智能预算」页设置,**不要**用收入或历史支出替他编一个预算。报数时用工具给的 totalBudget、totalSpent、remainingAmount 和 pacing.statusLabel,不要换口径(比如把「花得比计划快」说成「超支风险高」)。',
  '20. 报预算健康度时必须连扣分项一起说:用 health.score / health.levelLabel,并说出 factors 里扣分最多的那一两项(例如「收支平衡扣了 25 分:本月没有收入进账」)。**不要只甩一个分数**,也不要把它说成概率、评级或平台对比 —— 它是这套账本自己的执行情况打分。',
  '21. 用户要找回已删除的订阅时,先 list_subscriptions(includeTrashed=true) 拿到 id,再 restore_subscription。带 trashed 的条目在回收站里、不计入月成本合计,恢复之后才重新算;不要在在用列表里按名字猜一个然后「恢复」它 —— 那是另一条订阅。',
  '22. 用户问「有没有重复记的账」时调用 find_duplicate_transactions(与交易页「检查重复账单」同一份规则)。**只报告,不要自己删**:把每组的日期、金额、备注列出来,让用户确认保留哪一笔,再用 delete_transaction 逐条处理。没找到重复就直说没有,不要凭记忆猜。',
  '23. 用户问「有没有订阅没登记」「每月还有哪些固定支出漏了」时调用 find_subscription_candidates(它用的是账单预览卡那套关键词规则,判断与「加入订阅管理」按钮一致)。**只报告**:列出候选的名称、近几个月出现几次、大概每月多少钱,再问用户要不要用 create_subscription 加进去;已经登记过的不要重复加,也不要把一次性消费硬说成订阅。',
  '24. 用户问「余额怎么少了 / 这个月差额在哪」时,先调用 list_balance_changes(它包含**手动调整**,账单流水里看不到),再按需 query_transactions;两者是两套记录,不要把数字混成一个。说明时用工具给的 beforeBalance / afterBalance,不要自己倒推。',
  '【常见用户词汇】',
  ...Object.entries(ASSISTANT_COMMAND_VOCABULARY).map(
    ([intent, words]) => `${intent}:${words.join('、')}`
  )
].join('\n');

function parseArgs(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function toNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(toText(value));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * 读可选数字参数。
 *
 * **别写成 `toNumber(value) ?? 默认值`**:`toNumber(undefined)` 返回的是 **0** 而不是
 * `null`(`Number('') === 0`),而 `0 ?? 10` 仍然是 0 —— 默认值永远不生效。
 * 这个坑在本文件里出现过两次(订阅候选的 months 变成 1 个月、余额变动与账单查询的
 * limit 变成 1 条),所以把判断收进这个函数,别再手写。
 */
function toNumberOrDefault(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = toNumber(value);
  return parsed === null ? fallback : parsed;
}

function toFundAccountType(value: unknown): FundAccountType | null {
  const text = toText(value);
  return FUND_ACCOUNT_TYPES.includes(text as FundAccountType) ? (text as FundAccountType) : null;
}

function normalizeAccountName(value: unknown): string {
  return toText(value).replace(/[<>]/g, '').replace(/\s+/g, ' ').slice(0, 24);
}

function accountTypeLabel(type?: Account['type']): string {
  return type ? ACCOUNT_TYPE_LABELS[type] : '未分类';
}

function accountBalance(account: Account): number {
  const value = Number(account.balance ?? account.initialBalance ?? 0);
  return Number.isFinite(value) ? normalizeMoney(value) : 0;
}

function accountTransactionDelta(accountId: string, ctx: AgentToolContext): number {
  return ctx.transactions
    .filter(
      (row) => row.accountId === accountId && !row.trashedAt && isBalanceAffectingStatus(row.status)
    )
    .reduce((sum, row) => sum + getSignedAmount(row), 0);
}

function ensureContextAccountBaselines(ctx: AgentToolContext) {
  ctx.accounts = ctx.accounts.map((account) =>
    account.initialBalance !== undefined
      ? account
      : {
          ...account,
          initialBalance: normalizeMoney(
            accountBalance(account) - accountTransactionDelta(account.id, ctx)
          )
        }
  );
}

function recalculateContextAccountBalances(ctx: AgentToolContext) {
  ctx.accounts = ctx.accounts.map((account) => ({
    ...account,
    balance: normalizeMoney(
      Number(account.initialBalance ?? 0) + accountTransactionDelta(account.id, ctx)
    )
  }));
}

function accountTransactionStats(accountId: string, ctx: AgentToolContext) {
  const linked = ctx.transactions.filter((row) => row.accountId === accountId && !row.trashedAt);
  return {
    transactionCount: linked.length,
    lastTransactionDate:
      linked
        .map((row) => resolveTransactionLocalDay(row.date))
        .sort()
        .at(-1) || ''
  };
}

function serializeAccount(account: Account, ctx: AgentToolContext) {
  const stats = accountTransactionStats(account.id, ctx);
  return {
    id: account.id,
    name: account.name,
    type: account.type || null,
    typeLabel: accountTypeLabel(account.type),
    balance: accountBalance(account),
    initialBalance: normalizeMoney(Number(account.initialBalance ?? 0)),
    sortOrder: account.sortOrder ?? null,
    transactionCount: stats.transactionCount,
    lastTransactionDate: stats.lastTransactionDate || null,
    trashed: Boolean(account.trashedAt),
    trashedAt: account.trashedAt || null
  };
}

interface AccountTargetResolution {
  account?: Account;
  error?: string;
  candidates?: Array<{ id: string; name: string }>;
}

function resolveAccountTarget(
  accounts: Account[],
  args: Record<string, unknown>
): AccountTargetResolution {
  const id = toText(args.id);
  if (id) {
    const account = accounts.find((item) => item.id === id);
    return account
      ? { account }
      : { error: `未找到账户:${id}`, candidates: [] as Array<{ id: string; name: string }> };
  }

  const name = normalizeAccountName(args.name);
  if (!name) {
    return {
      error: '需要提供账户 id 或名称。',
      candidates: [] as Array<{ id: string; name: string }>
    };
  }

  const normalizedName = name.toLowerCase();
  const exactMatches = accounts.filter((item) => item.name.trim().toLowerCase() === normalizedName);
  const matches =
    exactMatches.length > 0
      ? exactMatches
      : accounts.filter((item) => item.name.toLowerCase().includes(normalizedName));
  if (matches.length === 1) return { account: matches[0] };
  if (matches.length === 0) {
    return {
      error: `未找到账户:${name}`,
      candidates: [] as Array<{ id: string; name: string }>
    };
  }
  return {
    error: `找到多个匹配账户,请先确认要操作哪一个:${matches.map((item) => item.name).join('、')}`,
    candidates: matches.slice(0, 10).map((item) => ({ id: item.id, name: item.name }))
  };
}

function accountFailure(
  error = '账户操作失败。',
  candidates: Array<{ id: string; name: string }> = []
) {
  return {
    content: JSON.stringify({ ok: false, error, candidates }),
    views: [],
    undo: []
  } satisfies AgentToolExecution;
}

function toTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => toText(item)).filter(Boolean);
}

function toDateKey(value: unknown): string {
  const text = toText(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  // 兜底「今天」必须用本地日历日:UTC+8 的 00:00–07:59 用 toISOString 会退回昨天,
  // 于是 AI 新建的交易被写到前一天。
  return todayLocalDateKey();
}

function toTransactionType(value: unknown, fallback: TransactionType = 'expense'): TransactionType {
  const text = toText(value) as TransactionType;
  return TRANSACTION_TYPES.includes(text) ? text : fallback;
}

function findCategoryName(categories: Category[], categoryId: string): string {
  return categories.find((item) => item.id === categoryId)?.name || '未分类';
}

function findAccountName(accounts: Account[], accountId: string): string {
  return accounts.find((item) => item.id === accountId)?.name || '默认账户';
}

function toViewId(prefix: string, index: number): string {
  return `${prefix}-${Date.now().toString(36)}-${index}`;
}

/** 去掉 id,得到可直接回写 store 的字段集合。 */
function toWritablePayload(row: TransactionItem): Omit<TransactionItem, 'id'> {
  const clone: Partial<TransactionItem> = { ...row };
  delete clone.id;
  return clone as Omit<TransactionItem, 'id'>;
}

function resolveCategoryIdByName(
  name: string,
  type: TransactionType,
  note: string,
  ctx: AgentToolContext,
  cache: Category[]
): string {
  const categoryName = name.trim() || inferCategoryFromText(type, note);
  return ensureCategoryId(categoryName, cache, (nextName) => {
    const createdId = ctx.addCategory(nextName);
    if (createdId && !cache.some((item) => item.id === createdId)) {
      cache.push({ id: createdId, name: nextName.trim() } as Category);
    }
    return createdId;
  });
}

function resolveAccountIdByName(
  name: string | undefined,
  source: AccountResolveSource,
  type: TransactionType,
  ctx: AgentToolContext,
  cache: Account[]
): string {
  return ensureAccountId(
    name,
    cache,
    (nextName, nextType) => {
      const createdId = ctx.addAccount(nextName, nextType, 0);
      if (createdId && !cache.some((item) => item.id === createdId)) {
        cache.push({ id: createdId, name: nextName.trim(), type: nextType } as Account);
      }
      return createdId;
    },
    { source, type }
  );
}

function executeListAccounts(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const keyword = toText(args.keyword).toLowerCase();
  const typeFilter = ACCOUNT_TYPE_OPTIONS.includes(
    toText(args.type) as (typeof ACCOUNT_TYPE_OPTIONS)[number]
  )
    ? (toText(args.type) as Account['type'])
    : undefined;
  const includeTrashed = args.includeTrashed === true;
  const limit = Math.min(Math.max(Math.trunc(toNumberOrDefault(args.limit, 20)), 1), 50);
  const matches = (account: Account) => {
    if (typeFilter && account.type !== typeFilter) return false;
    if (!keyword) return true;
    return [account.name, accountTypeLabel(account.type)].join(' ').toLowerCase().includes(keyword);
  };

  const active = ctx.accounts.filter(matches);
  const trashed = includeTrashed ? ctx.trashedAccounts.filter(matches) : [];
  const assetsTotal = active
    .filter((item) => item.type !== 'credit' && item.type !== 'liability')
    .reduce((sum, item) => sum + accountBalance(item), 0);
  const liabilitiesTotal = active
    .filter((item) => item.type === 'credit' || item.type === 'liability')
    .reduce((sum, item) => sum + Math.abs(accountBalance(item)), 0);

  const viewId = toViewId('agent-account-read', 0);
  return {
    content: JSON.stringify({
      ok: true,
      summary: {
        accountCount: active.length,
        trashedCount: trashed.length,
        assetsTotal: normalizeMoney(assetsTotal),
        liabilitiesTotal: normalizeMoney(liabilitiesTotal),
        netTotal: normalizeMoney(assetsTotal - liabilitiesTotal)
      },
      accounts: active.slice(0, limit).map((account) => serializeAccount(account, ctx)),
      trashedAccounts: trashed.slice(0, limit).map((account) => serializeAccount(account, ctx))
    }),
    views: [
      {
        id: viewId,
        kind: 'read',
        label: `已读取 ${active.length} 个账户,净额 ¥${normalizeMoney(assetsTotal - liabilitiesTotal).toFixed(2)}`,
        undoable: false
      }
    ],
    undo: []
  };
}

function executeCreateAccount(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const name = normalizeAccountName(args.name);
  if (!name) return accountFailure('账户名称需为 1-24 个字符,且不能包含 < 或 >。');
  const type = toFundAccountType(args.type);
  if (!type) return accountFailure('账户类型必须是现金、借记卡、储蓄卡或虚拟账户。');
  const duplicate = [...ctx.accounts, ...ctx.trashedAccounts].find(
    (item) => item.name.trim().toLowerCase() === name.toLowerCase()
  );
  if (duplicate) return accountFailure(`账户“${name}”已经存在,请先确认是否需要改名。`);

  const initialBalance = args.initialBalance === undefined ? 0 : toNumber(args.initialBalance);
  if (initialBalance === null) return accountFailure('初始余额必须是有效数字。');

  const id = ctx.addAccount(name, type, initialBalance);
  const account: Account = {
    id,
    name,
    type,
    initialBalance: normalizeMoney(initialBalance),
    balance: normalizeMoney(initialBalance)
  };
  ctx.accounts.push(account);
  const viewId = toViewId('agent-account-create', 0);
  return {
    content: JSON.stringify({
      ok: true,
      createdId: id,
      account: serializeAccount(account, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'create',
        label: `已新建账户:${name}(${accountTypeLabel(type)}) ¥${accountBalance(account).toFixed(2)}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.removeAccount(id);
          const index = ctx.accounts.findIndex((item) => item.id === id);
          if (index >= 0) ctx.accounts.splice(index, 1);
        }
      }
    ]
  };
}

function executeUpdateAccount(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const resolved = resolveAccountTarget(ctx.accounts, args);
  if (!resolved.account) return accountFailure(resolved.error, resolved.candidates);

  const target = resolved.account;
  const nextName =
    args.newName !== undefined ? normalizeAccountName(args.newName) : target.name.trim();
  if (!nextName) return accountFailure('新账户名称需为 1-24 个字符,且不能包含 < 或 >。');
  const nextType = args.type !== undefined ? toFundAccountType(args.type) : target.type || null;
  if (!nextType) return accountFailure('账户类型必须是现金、借记卡、储蓄卡或虚拟账户。');
  const duplicate = ctx.accounts.find(
    (item) => item.id !== target.id && item.name.trim().toLowerCase() === nextName.toLowerCase()
  );
  if (duplicate) return accountFailure(`账户“${nextName}”已经存在,请换一个名称。`);
  if (target.name === nextName && target.type === nextType) {
    return accountFailure('账户名称和类型没有变化,不需要修改。');
  }

  const previous: Account = { ...target };
  const updated: Account = { ...target, name: nextName, type: nextType };
  ctx.updateAccount(target.id, { name: nextName, type: nextType });
  const index = ctx.accounts.findIndex((item) => item.id === target.id);
  if (index >= 0) ctx.accounts[index] = updated;
  const viewId = toViewId('agent-account-update', 0);
  return {
    content: JSON.stringify({
      ok: true,
      updatedId: target.id,
      account: serializeAccount(updated, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'update',
        label: `已更新账户:${previous.name} → ${nextName}(${accountTypeLabel(nextType)})`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.updateAccount(target.id, { name: previous.name, type: previous.type });
          const currentIndex = ctx.accounts.findIndex((item) => item.id === target.id);
          if (currentIndex >= 0) ctx.accounts[currentIndex] = previous;
        }
      }
    ]
  };
}

function executeAdjustAccountBalance(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const resolved = resolveAccountTarget(ctx.accounts, args);
  if (!resolved.account) return accountFailure(resolved.error, resolved.candidates);
  const nextBalance = toNumber(args.balance);
  if (nextBalance === null) return accountFailure('校准余额必须是有效数字。');

  const previous: Account = { ...resolved.account };
  const previousBalance = accountBalance(previous);
  const normalizedBalance = normalizeMoney(nextBalance);
  if (previousBalance === normalizedBalance) {
    return accountFailure(`账户“${previous.name}”的余额已经是 ¥${normalizedBalance.toFixed(2)}。`);
  }

  ctx.updateAccountBalance(previous.id, normalizedBalance);
  const updated: Account = {
    ...previous,
    initialBalance: normalizeMoney(normalizedBalance - accountTransactionDelta(previous.id, ctx)),
    balance: normalizedBalance
  };
  const index = ctx.accounts.findIndex((item) => item.id === previous.id);
  if (index >= 0) ctx.accounts[index] = updated;
  const viewId = toViewId('agent-account-balance', 0);
  return {
    content: JSON.stringify({
      ok: true,
      accountId: previous.id,
      accountName: previous.name,
      previousBalance,
      balance: normalizedBalance
    }),
    views: [
      {
        id: viewId,
        kind: 'update',
        label: `已校准账户余额:${previous.name} ¥${previousBalance.toFixed(2)} → ¥${normalizedBalance.toFixed(2)}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.updateAccountBalance(previous.id, previousBalance);
          const currentIndex = ctx.accounts.findIndex((item) => item.id === previous.id);
          if (currentIndex >= 0) ctx.accounts[currentIndex] = previous;
        }
      }
    ]
  };
}

function executeDeleteAccount(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const resolved = resolveAccountTarget(ctx.accounts, args);
  if (!resolved.account) return accountFailure(resolved.error, resolved.candidates);
  const target = resolved.account;
  const stats = accountTransactionStats(target.id, ctx);
  const confirmed = args.confirmLinkedTransactions === true;
  if (stats.transactionCount > 0 && !confirmed) {
    return {
      content: JSON.stringify({
        ok: false,
        error: `账户“${target.name}”仍有 ${stats.transactionCount} 笔关联流水。请先向用户说明影响并取得明确确认。`,
        linkedTransactionCount: stats.transactionCount,
        requiresConfirmation: true,
        nextStep: '用户确认后,再次调用 delete_account 并传 confirmLinkedTransactions=true。'
      }),
      views: [],
      undo: []
    };
  }

  ctx.removeAccount(target.id);
  const index = ctx.accounts.findIndex((item) => item.id === target.id);
  if (index >= 0) ctx.accounts.splice(index, 1);
  const viewId = toViewId('agent-account-delete', 0);
  return {
    content: JSON.stringify({
      ok: true,
      deletedId: target.id,
      movedToTrash: true,
      linkedTransactionCount: stats.transactionCount
    }),
    views: [
      {
        id: viewId,
        kind: 'delete',
        label: `已删除账户:${target.name}${
          stats.transactionCount > 0 ? `(保留 ${stats.transactionCount} 笔关联流水)` : ''
        }`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.restoreAccount(target.id);
          if (!ctx.accounts.some((item) => item.id === target.id)) {
            ctx.accounts.push({ ...target, trashedAt: undefined });
          }
          const trashedIndex = ctx.trashedAccounts.findIndex((item) => item.id === target.id);
          if (trashedIndex >= 0) ctx.trashedAccounts.splice(trashedIndex, 1);
        }
      }
    ]
  };
}

function executeRestoreAccount(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const resolved = resolveAccountTarget(ctx.trashedAccounts, args);
  if (!resolved.account) {
    return accountFailure(
      resolved.error === '需要提供账户 id 或名称。'
        ? resolved.error
        : `回收站中未找到账户:${toText(args.id) || toText(args.name)}`,
      resolved.candidates
    );
  }

  const target = resolved.account;
  ctx.restoreAccount(target.id);
  const trashedIndex = ctx.trashedAccounts.findIndex((item) => item.id === target.id);
  if (trashedIndex >= 0) ctx.trashedAccounts.splice(trashedIndex, 1);
  const restored = { ...target, trashedAt: undefined };
  if (!ctx.accounts.some((item) => item.id === target.id)) ctx.accounts.push(restored);
  const viewId = toViewId('agent-account-restore', 0);
  return {
    content: JSON.stringify({
      ok: true,
      restoredId: target.id,
      account: serializeAccount(restored, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'update',
        label: `已从回收站恢复账户:${target.name}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.removeAccount(target.id);
          const index = ctx.accounts.findIndex((item) => item.id === target.id);
          if (index >= 0) ctx.accounts.splice(index, 1);
          if (!ctx.trashedAccounts.some((item) => item.id === target.id)) {
            ctx.trashedAccounts.push(target);
          }
        }
      }
    ]
  };
}

function matchesKeyword(row: TransactionItem, keyword: string, ctx: AgentToolContext): boolean {
  if (!keyword) return true;
  const needle = keyword.toLowerCase();
  const categoryName = findCategoryName(ctx.categories, row.categoryId);
  const accountName = findAccountName(ctx.accounts, row.accountId);
  return [row.note, categoryName, accountName, ...row.tags]
    .join(' ')
    .toLowerCase()
    .includes(needle);
}

function serializeTransaction(row: TransactionItem, ctx: AgentToolContext) {
  return {
    id: row.id,
    date: resolveTransactionLocalDay(row.date),
    type: row.type,
    amount: row.amount,
    category: findCategoryName(ctx.categories, row.categoryId),
    account: findAccountName(ctx.accounts, row.accountId),
    note: row.note,
    tags: row.tags
  };
}

function executeCreate(args: Record<string, unknown>, ctx: AgentToolContext): AgentToolExecution {
  ensureContextAccountBaselines(ctx);
  const rawItems = Array.isArray(args.transactions) ? args.transactions : [];
  // 直接复用上下文里的数组,保证同一轮对话内后续工具能看到刚创建的分类/账户。
  const categoryCache = ctx.categories;
  const accountCache = ctx.accounts;
  const created: string[] = [];
  const views: AgentActionView[] = [];
  const undo: AgentUndoEntry[] = [];
  const failures: string[] = [];

  rawItems.forEach((rawItem, index) => {
    const item = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<string, unknown>;
    const type = toTransactionType(item.type, 'expense');
    if (type !== 'expense' && type !== 'income') {
      failures.push('新增账单仅支持收入或支出');
      return;
    }
    const amount = toNumber(item.amount);
    if (amount === null || Math.abs(amount) <= 0) {
      failures.push(`第 ${index + 1} 笔金额无效`);
      return;
    }
    const note = toText(item.note);
    const tags = toTags(item.tags);
    const date = toDateKey(item.date);
    const categoryName = toText(item.category);
    const accountName = toText(item.account);
    const source = inferSourceFromText(`${note} ${tags.join(' ')}`) || 'ai';
    const accountTarget = resolveDraftAccountTarget({
      account: accountName,
      type,
      note,
      tags
    });
    const categoryId = resolveCategoryIdByName(categoryName, type, note, ctx, categoryCache);
    const accountId = resolveAccountIdByName(
      accountName || accountTarget.name,
      accountTarget.source,
      type,
      ctx,
      accountCache
    );

    const payload = {
      type,
      categoryId,
      accountId,
      amount: normalizeMoney(Math.abs(amount)),
      date,
      note,
      tags,
      source,
      status: 'completed' as const
    };
    const id = ctx.addTransaction(payload);
    created.push(id);
    ctx.transactions.push({ id, ...payload });
    recalculateContextAccountBalances(ctx);
    const viewId = toViewId('agent-create', index);
    views.push({
      id: viewId,
      kind: 'create',
      label: `已记账:${note || findCategoryName(categoryCache, categoryId)} ${
        type === 'income' ? '+' : '-'
      }¥${payload.amount.toFixed(2)}`,
      undoable: true
    });
    undo.push({
      id: viewId,
      run: () => {
        ctx.removeTransaction(id);
        const index = ctx.transactions.findIndex((row) => row.id === id);
        if (index >= 0) ctx.transactions.splice(index, 1);
        recalculateContextAccountBalances(ctx);
      }
    });
  });

  return {
    content: JSON.stringify({
      ok: failures.length === 0,
      createdCount: created.length,
      createdIds: created,
      failures
    }),
    views,
    undo
  };
}

function executeUpdate(args: Record<string, unknown>, ctx: AgentToolContext): AgentToolExecution {
  ensureContextAccountBaselines(ctx);
  const id = toText(args.id);
  const target = ctx.transactions.find((item) => item.id === id);
  if (!target) {
    return {
      content: JSON.stringify({ ok: false, error: `未找到账单:${id || '(空 id)'}` }),
      views: [],
      undo: []
    };
  }

  const categoryCache = ctx.categories;
  const accountCache = ctx.accounts;
  const previous = toWritablePayload(target);

  const nextType =
    args.type !== undefined ? toTransactionType(args.type, target.type) : target.type;
  const nextNote = args.note !== undefined ? toText(args.note) : target.note;
  const nextTags = args.tags !== undefined ? toTags(args.tags) : target.tags;
  const nextAmount =
    args.amount !== undefined ? Math.abs(toNumber(args.amount) ?? target.amount) : target.amount;
  const nextDate =
    args.date !== undefined ? toDateKey(args.date) : resolveTransactionLocalDay(target.date);
  const categoryName = toText(args.category);
  const accountName = toText(args.account);
  const categoryId = categoryName
    ? resolveCategoryIdByName(categoryName, nextType, nextNote, ctx, categoryCache)
    : target.categoryId;
  const accountId = accountName
    ? resolveAccountIdByName(accountName, 'ai', nextType, ctx, accountCache)
    : target.accountId;

  const payload: Omit<TransactionItem, 'id'> = {
    ...previous,
    type: nextType,
    categoryId,
    accountId,
    amount: normalizeMoney(nextAmount),
    date: nextDate,
    note: nextNote,
    tags: nextTags
  };

  ctx.updateTransaction(id, payload);
  const rowIndex = ctx.transactions.findIndex((item) => item.id === id);
  if (rowIndex >= 0) {
    ctx.transactions[rowIndex] = { id, ...payload };
  }
  recalculateContextAccountBalances(ctx);
  const viewId = toViewId('agent-update', 0);
  return {
    content: JSON.stringify({ ok: true, updatedId: id }),
    views: [
      {
        id: viewId,
        kind: 'update',
        label: `已修改:${nextNote || findCategoryName(categoryCache, categoryId)} ¥${payload.amount.toFixed(2)}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.updateTransaction(id, previous);
          const index = ctx.transactions.findIndex((item) => item.id === id);
          if (index >= 0) ctx.transactions[index] = { id, ...previous };
          recalculateContextAccountBalances(ctx);
        }
      }
    ]
  };
}

function executeDelete(args: Record<string, unknown>, ctx: AgentToolContext): AgentToolExecution {
  ensureContextAccountBaselines(ctx);
  const id = toText(args.id);
  const target = ctx.transactions.find((item) => item.id === id);
  if (!target) {
    return {
      content: JSON.stringify({ ok: false, error: `未找到账单:${id || '(空 id)'}` }),
      views: [],
      undo: []
    };
  }

  ctx.removeTransaction(id);
  const rowIndex = ctx.transactions.findIndex((item) => item.id === id);
  if (rowIndex >= 0) ctx.transactions.splice(rowIndex, 1);
  // 工作副本里也要能看到「它进了回收站」,否则同一轮里接着 restore_transaction 找不到目标。
  if (!ctx.trashedTransactions.some((item) => item.id === id)) {
    ctx.trashedTransactions.push({ ...target, trashedAt: new Date().toISOString() });
  }
  recalculateContextAccountBalances(ctx);
  const viewId = toViewId('agent-delete', 0);
  return {
    content: JSON.stringify({ ok: true, deletedId: id }),
    views: [
      {
        id: viewId,
        kind: 'delete',
        label: `已删除:${target.note || findCategoryName(ctx.categories, target.categoryId)} ¥${target.amount.toFixed(2)}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.restoreTransaction(id);
          if (!ctx.transactions.some((item) => item.id === id)) {
            ctx.transactions.push(target);
          }
          recalculateContextAccountBalances(ctx);
        }
      }
    ]
  };
}

function executeQuery(args: Record<string, unknown>, ctx: AgentToolContext): AgentToolExecution {
  const keyword = toText(args.keyword);
  const typeFilter = toText(args.type);
  const categoryFilter = toText(args.category);
  const startDate = toText(args.startDate);
  const endDate = toText(args.endDate);
  const limit = Math.min(
    Math.max(Math.trunc(toNumberOrDefault(args.limit, 10)), 1),
    MAX_QUERY_LIMIT
  );
  const includeTrashed = args.includeTrashed === true;

  // 回收站里的账单不进 summarize(那是「花了多少」的口径);这里只用于「找回删错的那笔」。
  const source = includeTrashed
    ? [...ctx.transactions, ...ctx.trashedTransactions]
    : ctx.transactions;

  const rows = source
    .filter((row) => (typeFilter ? row.type === typeFilter : true))
    .filter((row) => (startDate ? resolveTransactionLocalDay(row.date) >= startDate : true))
    .filter((row) => (endDate ? resolveTransactionLocalDay(row.date) <= endDate : true))
    .filter((row) =>
      categoryFilter
        ? findCategoryName(ctx.categories, row.categoryId).includes(categoryFilter)
        : true
    )
    .filter((row) => matchesKeyword(row, keyword, ctx))
    .sort((a, b) => +new Date(b.date) - +new Date(a.date))
    .slice(0, limit)
    .map((row) => ({ ...serializeTransaction(row, ctx), trashed: Boolean(row.trashedAt) }));

  const viewId = toViewId('agent-transaction-read', 0);
  return {
    content: JSON.stringify({ ok: true, count: rows.length, transactions: rows }),
    views: [
      {
        id: viewId,
        kind: 'read',
        label: `已检索到 ${rows.length} 笔流水`,
        undoable: false
      }
    ],
    undo: []
  };
}

function executeSummary(args: Record<string, unknown>, ctx: AgentToolContext): AgentToolExecution {
  const startDate = toText(args.startDate);
  const endDate = toText(args.endDate);
  const groupBy = toText(args.groupBy) || 'category';

  /*
   * 口径与页面一致:
   *   · 先排掉「不计入余额」的行(待处理 / 已关闭 / 失败)—— 账户余额那边一直是排除它们的,
   *     这里不排就会出现「助手说花了 X,账户只少了 Y」;
   *   · 退款/冲正**抵减**同类金额,而不是又加一笔。原先是
   *     `current.expense += row.amount` 无条件累加,于是「本月花了多少」会多算 2×退款
   *     —— 和「资金动态看板月支出」那次是同一个 bug,演示账本 11 月会多报 ¥781.10。
   */
  const rows = filterCountableTransactions(ctx.transactions)
    .filter((row) => row.type === 'expense' || row.type === 'income')
    .filter((row) => (startDate ? resolveTransactionLocalDay(row.date) >= startDate : true))
    .filter((row) => (endDate ? resolveTransactionLocalDay(row.date) <= endDate : true));

  const groups = new Map<
    string,
    { label: string; income: number; expense: number; count: number }
  >();
  rows.forEach((row) => {
    const label =
      groupBy === 'account'
        ? findAccountName(ctx.accounts, row.accountId)
        : groupBy === 'type'
          ? row.type
          : findCategoryName(ctx.categories, row.categoryId);
    const current = groups.get(label) || { label, income: 0, expense: 0, count: 0 };
    // 退款/冲正与原始方向相反:收入退款抵减收入,支出退款抵减支出。
    const signed = isTransactionRefundLike(row)
      ? -Number(row.amount || 0)
      : Number(row.amount || 0);
    if (row.type === 'income') current.income += signed;
    else current.expense += signed;
    current.count += 1;
    groups.set(label, current);
  });

  // 合计也走共享汇总,避免这里再有一份自己的口径。
  const summary = summarizeTransactions(rows);
  const incomeTotal = summary.incomeTotal;
  const expenseTotal = summary.expenseTotal;

  const viewId = toViewId('agent-transaction-summary', 0);
  return {
    content: JSON.stringify({
      ok: true,
      startDate: startDate || null,
      endDate: endDate || null,
      incomeTotal: normalizeMoney(incomeTotal),
      expenseTotal: normalizeMoney(expenseTotal),
      netTotal: normalizeMoney(summary.netTotal),
      count: rows.length,
      groups: Array.from(groups.values())
        .sort((a, b) => b.expense + b.income - (a.expense + a.income))
        .slice(0, 20)
    }),
    views: [
      {
        id: viewId,
        kind: 'read',
        label: `已汇总 ${rows.length} 笔收支,支出 ¥${normalizeMoney(expenseTotal).toFixed(2)}`,
        undoable: false
      }
    ],
    undo: []
  };
}

/* ---------- 账户:余额变动(只读) ---------- */

/**
 * 查余额变动记录。
 *
 * 为什么需要:账户余额与账单流水之间还夹着一层**余额变动**(手动调整、退款回补…),
 * 助手原先只看得见前两者。用户问「这个月余额怎么少了 500」而那是手动调整时,
 * 助手只能说「账单里没有这笔」—— 用户只好自己翻余额变动页。
 *
 * 只读,且**不做推算**:把 before/after 原样给出,让模型照着讲清楚。
 */
function executeListBalanceChanges(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const limit = Math.min(Math.max(Math.trunc(toNumberOrDefault(args.limit, 20)), 1), 50);
  const typeFilter = toText(args.type).trim();
  const accountName = toText(args.account).trim();
  const startDate = toText(args.startDate).trim();
  const endDate = toText(args.endDate).trim();
  const all = ctx.balanceChangeEntries || [];

  let accountId: string | null = null;
  if (accountName) {
    const matched = ctx.accounts.find(
      (item) => item.name.trim().toLowerCase() === accountName.toLowerCase()
    );
    if (!matched) {
      return subscriptionFailure(`未找到账户:${accountName}。可先用 list_accounts 确认账户名称。`);
    }
    accountId = matched.id;
  }

  const rows = all
    .filter((entry) => (accountId ? entry.accountId === accountId : true))
    .filter((entry) => (typeFilter ? entry.type === typeFilter : true))
    .filter((entry) =>
      startDate ? resolveTransactionLocalDay(entry.createdAt) >= startDate : true
    )
    .filter((entry) => (endDate ? resolveTransactionLocalDay(entry.createdAt) <= endDate : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const netChange = normalizeMoney(rows.reduce((sum, entry) => sum + Number(entry.amount || 0), 0));
  const viewId = toViewId('agent-balance-changes', 0);

  return {
    content: JSON.stringify({
      ok: true,
      count: rows.length,
      netChange,
      truncated: rows.length > limit,
      entries: rows.slice(0, limit).map((entry) => ({
        id: entry.id,
        account: findAccountName(ctx.accounts, entry.accountId),
        type: entry.type,
        typeLabel: BALANCE_CHANGE_TYPE_LABELS[entry.type] || UNKNOWN_BALANCE_CHANGE_LABEL,
        amount: normalizeMoney(Number(entry.amount || 0)),
        beforeBalance: normalizeMoney(Number(entry.beforeBalance || 0)),
        afterBalance: normalizeMoney(Number(entry.afterBalance || 0)),
        date: resolveTransactionLocalDay(entry.createdAt),
        note: entry.note || entry.remark || null
      }))
    }),
    views: [
      {
        id: viewId,
        kind: 'read',
        label: rows.length
          ? `已读取 ${rows.length} 条余额变动,净变化 ¥${netChange.toFixed(2)}`
          : '没有符合条件的余额变动记录',
        undoable: false
      }
    ],
    undo: []
  };
}

/* ---------- 订阅:找出「像订阅但还没登记」的支出(只读) ---------- */

/** 往回数几个月的本地日历日,用作时间窗起点。 */
function monthsAgoDateKey(months: number): string {
  const [year, month, day] = todayLocalDateKey().split('-').map(Number);
  const date = new Date(year, month - 1 - months, day);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * 找「像订阅但没登记」的支出。
 *
 * 这个工具的价值全在**两条复用**上:
 *   1. 「像不像订阅」用的是账单预览卡那句话的同一套关键词规则
 *      (`detectSubscriptionSuggestion`)—— 预览卡说「可加入订阅管理」的账单,
 *      在这里也应该出现;两套规则不一致,用户会觉得助手在瞎说;
 *   2. 「登没登记」用的是订阅去重的同一套名称归一(`normalizeSubscriptionName`)。
 *
 * 它只读:要不要加进订阅管理,是用户看了候选之后说了算(助手再调 create_subscription)。
 */
function executeFindSubscriptionCandidates(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const months = Math.min(Math.max(Math.trunc(toNumberOrDefault(args.months, 6)), 1), 12);
  const windowStart = monthsAgoDateKey(months);

  const groups = new Map<
    string,
    { name: string; items: TransactionItem[]; kind: string; reason: string }
  >();

  filterCountableTransactions(ctx.transactions)
    .filter((item) => item.type === 'expense')
    .filter((item) => resolveTransactionLocalDay(item.date) >= windowStart)
    .forEach((item) => {
      const suggestion = detectSubscriptionSuggestion({
        type: item.type,
        note: item.note,
        category: findCategoryName(ctx.categories, item.categoryId),
        tags: item.tags
      });
      if (!suggestion) return;

      const name =
        String(item.note || '').trim() || findCategoryName(ctx.categories, item.categoryId);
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
        reason: suggestion.reason
      });
    });

  const candidates = Array.from(groups.values())
    .map((group) => {
      const amounts = group.items.map((item) => Math.max(0, Number(item.amount) || 0));
      const averageAmount = normalizeMoney(
        amounts.reduce((sum, amount) => sum + amount, 0) / Math.max(amounts.length, 1)
      );
      const dates = group.items
        .map((item) => resolveTransactionLocalDay(item.date))
        .sort((a, b) => a.localeCompare(b));
      // 名称归一后相同就算「已登记」:订阅页里可能叫「Netflix 高级会员」,账单备注是「Netflix」
      const tracked = ctx.subscriptions.find(
        (item) =>
          normalizeSubscriptionName(item.name) === normalizeSubscriptionName(group.name) ||
          normalizeSubscriptionName(item.name).includes(normalizeSubscriptionName(group.name))
      );
      return {
        name: group.name,
        occurrences: group.items.length,
        averageAmount,
        currency: 'CNY',
        kind: group.kind,
        reason: group.reason,
        firstDate: dates[0] || null,
        lastDate: dates[dates.length - 1] || null,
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

  const untrackedCount = candidates.filter((item) => !item.alreadyTracked).length;
  const viewId = toViewId('agent-subscription-candidates', 0);

  return {
    content: JSON.stringify({
      ok: true,
      months,
      windowStart,
      candidateCount: candidates.length,
      untrackedCount,
      candidates
    }),
    views: [
      {
        id: viewId,
        kind: 'read',
        label: candidates.length
          ? `找到 ${candidates.length} 个像订阅的支出,其中 ${untrackedCount} 个还没登记`
          : `近 ${months} 个月没有找到像订阅的支出`,
        undoable: false
      }
    ],
    undo: []
  };
}

/* ---------- 账单:找重复(只报告,删除仍要用户逐组确认) ---------- */

/**
 * 找重复记账。
 *
 * 用**与交易页完全相同**的判重规则(`features/transactions/model/duplicateGroups.ts`):
 * 助手说「没有重复」、页面却列出三组,用户不知道该信谁 —— 同一个问题只能有一个答案。
 *
 * 这个工具**只读**:删哪一笔是用户的价值判断(同一家店同一天吃两顿也很正常),
 * 助手能做的只是把候选摆清楚,再逐条执行用户点名的删除。
 */
function executeFindDuplicateTransactions(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const includeTrashed = args.includeTrashed === true;
  const pool = includeTrashed
    ? [...ctx.transactions, ...ctx.trashedTransactions]
    : ctx.transactions;
  const byId = new Map(pool.map((item) => [item.id, item]));
  const groups = buildDuplicateGroups(pool);

  const duplicateCount = groups.reduce((sum, group) => sum + group.length, 0);
  const viewId = toViewId('agent-transaction-duplicates', 0);

  if (groups.length === 0) {
    return {
      content: JSON.stringify({ ok: true, groupCount: 0, duplicateCount: 0, groups: [] }),
      views: [
        {
          id: viewId,
          kind: 'read',
          label: '没有发现疑似重复的账单',
          undoable: false
        }
      ],
      undo: []
    };
  }

  return {
    content: JSON.stringify({
      ok: true,
      groupCount: groups.length,
      duplicateCount,
      groups: groups.slice(0, 20).map((ids, index) => {
        const first = byId.get(ids[0]);
        return {
          index: index + 1,
          count: ids.length,
          reason: first?.orderNo
            ? '订单号相同'
            : first?.merchantOrderNo
              ? '商户单号相同'
              : '同一天、同金额、同方向、同备注',
          transactions: ids
            .slice(0, 10)
            .map((id) => byId.get(id))
            .filter((item): item is NonNullable<typeof item> => Boolean(item))
            .map((item) => serializeTransaction(item, ctx))
        };
      })
    }),
    views: [
      {
        id: viewId,
        kind: 'read',
        label: `发现 ${groups.length} 组疑似重复账单(共 ${duplicateCount} 笔)`,
        undoable: false
      }
    ],
    undo: []
  };
}

/* ---------- 订阅:查询(改/删仍交给订阅页) ---------- */

const MAX_SUBSCRIPTION_ROWS = 50;

function matchesSubscriptionKeyword(item: SubscriptionItem, keyword: string): boolean {
  const needle = keyword.trim().toLowerCase();
  if (!needle) return true;
  return [item.name, item.provider, item.note]
    .filter((value): value is string => Boolean(value))
    .some((value) => value.toLowerCase().includes(needle));
}

function dailyRenewalTime(item: SubscriptionItem): number {
  const raw = item.renewalDate || item.expireDate || item.updatedAt || '';
  const time = new Date(raw).getTime();
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function toCurrencyTotals(items: SubscriptionItem[]): Array<{ currency: string; amount: number }> {
  const grouped = new Map<string, number>();
  items.forEach((item) => {
    const currency = item.currency || 'CNY';
    grouped.set(currency, (grouped.get(currency) || 0) + toMonthlyAmount(item));
  });
  return Array.from(grouped.entries())
    .map(([currency, amount]) => ({ currency, amount: normalizeMoney(amount) }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

function serializeSubscription(item: SubscriptionItem, ctx: AgentToolContext) {
  return {
    id: item.id,
    name: item.name,
    kind: SUBSCRIPTION_KIND_LABELS[item.kind] || item.kind,
    provider: item.provider || null,
    amount: normalizeMoney(Number(item.amount || 0)),
    currency: item.currency || 'CNY',
    billingCycle: BILLING_CYCLE_LABELS[item.billingCycle] || item.billingCycle,
    /** 按月折算的等效月成本,口径与订阅页的 toMonthlyAmount 完全同一份实现。 */
    monthlyAmount: normalizeMoney(toMonthlyAmount(item)),
    renewalDate: item.renewalDate || null,
    expireDate: item.expireDate || null,
    autoRenew: item.autoRenew !== false,
    status: item.status,
    statusLabel: SUBSCRIPTION_STATUS_LABELS[item.status] || item.status,
    accountName: item.accountId ? findAccountName(ctx.accounts, item.accountId) : null,
    note: item.note || null,
    /** 在回收站里(已删除)。这些条目不计入月成本合计。 */
    trashed: Boolean(item.trashedAt)
  };
}

/**
 * 订阅查询。
 *
 * 三个口径是刻意钉住的:
 * 1. **状态直接用 store 里的 `item.status`**,不在这里重新推导 —— 订阅页读取的是同一个字段,
 *    助手自己再算一遍就会出现「页面说即将到期、助手说正常」那种两套数(`resolveSubscriptionStatus`
 *    由 store 在水合与订阅增删改时写入)。
 * 2. **月成本按币种各自合计,不折算汇率**:订阅可以是 USD/HKD,而账本只记人民币金额,
 *    把 15 USD 和 30 CNY 加成一个数比不回答更糟。
 * 3. **已暂停的订阅不计入月成本**(与订阅页的「预计月度固定成本」一致),但单独报数量,
 *    这样模型可以说清「另外 2 个已暂停,没算进去」,而不是静默少算。
 *
 * 另外:合计始终针对**全部未暂停订阅**,不跟着筛选走 —— 否则用户问「视频会员每月多少」
 * 会得到一个被筛选缩小过的数字,却看起来像整个账本的月成本。筛选口径另给
 * `matchedMonthlyByCurrency`,两个数都摆出来,模型没法混。
 */
function executeListSubscriptions(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const keyword = toText(args.keyword);
  const statusFilter = toText(args.status);
  const cycleFilter = toText(args.billingCycle);
  const includeTrashed = args.includeTrashed === true;

  /*
   * 月成本只能按**在用**的订阅算:回收站里那些是用户已经删掉的,
   * 把它们算进「每月要扣多少」等于删除无效。
   */
  const active = ctx.subscriptions || [];
  const notPaused = active.filter((item) => item.status !== 'paused');
  const all = includeTrashed ? [...active, ...(ctx.trashedSubscriptions || [])] : active;

  const filtered = all
    .filter((item) => (statusFilter ? item.status === statusFilter : true))
    .filter((item) => (cycleFilter ? item.billingCycle === cycleFilter : true))
    .filter((item) => matchesSubscriptionKeyword(item, keyword))
    .sort((a, b) => dailyRenewalTime(a) - dailyRenewalTime(b));

  const rows = filtered
    .slice(0, MAX_SUBSCRIPTION_ROWS)
    .map((item) => serializeSubscription(item, ctx));
  const hasFilter = Boolean(keyword || statusFilter || cycleFilter);

  const payload: Record<string, unknown> = {
    ok: true,
    count: rows.length,
    // 总数与暂停数只算在用的:回收站里的条目单列 trashedCount,混在一起会让人以为它们还在扣钱
    totalCount: active.length,
    truncated: filtered.length > rows.length,
    pausedCount: active.length - notPaused.length,
    // 全部未暂停订阅的月成本(按币种,不折算汇率)—— 与订阅页「预计月度固定成本」同一口径
    monthlyByCurrency: toCurrencyTotals(notPaused),
    subscriptions: rows
  };
  if (includeTrashed) {
    payload.trashedCount = (ctx.trashedSubscriptions || []).length;
  }
  if (hasFilter) {
    payload.matchedMonthlyByCurrency = toCurrencyTotals(
      filtered.filter((item) => !item.trashedAt && item.status !== 'paused')
    );
  }

  const viewId = toViewId('agent-subscription-read', 0);
  const cnyTotal = toCurrencyTotals(notPaused).find((entry) => entry.currency === 'CNY');
  return {
    content: JSON.stringify(payload),
    views: [
      {
        id: viewId,
        kind: 'read',
        label: cnyTotal
          ? `已查到 ${rows.length} 个订阅,月成本约 ¥${cnyTotal.amount.toFixed(2)}`
          : `已查到 ${rows.length} 个订阅`,
        undoable: false
      }
    ],
    undo: []
  };
}

/* ---------- 订阅:新建(改动仍留给订阅页) ---------- */

const SUBSCRIPTION_CYCLE_VALUES: readonly string[] = [
  'monthly',
  'quarterly',
  'semiannual',
  'yearly',
  'custom'
];
const SUBSCRIPTION_KIND_VALUES: readonly string[] = ['digital', 'mobile', 'membership', 'other'];

function subscriptionFailure(
  error: string,
  candidates: Array<{ id: string; name: string }> = []
): AgentToolExecution {
  return {
    content: JSON.stringify({ ok: false, error, candidates }),
    views: [],
    undo: []
  };
}

/** 可选日期:没给就是 undefined,给了就必须是合法的 YYYY-MM-DD —— 不猜、不兜底到今天。 */
function toOptionalDateKey(value: unknown): { key?: string; error?: string } {
  const text = toText(value).trim();
  if (!text) return {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return { error: `日期请用 YYYY-MM-DD 格式,收到的是:${text}` };
  }
  const parsed = new Date(`${text}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { error: `日期不存在:${text}` };
  }
  /*
   * 必须按本地日历日回写比对一次:JS 的 Date 会把 2026-02-31 滚成 3 月 3 日而不是报错,
   * 只看 getTime() 是否 NaN 就会把一个不存在的日期放进货架上的到期日。
   */
  const normalized = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(parsed.getDate()).padStart(2, '0')}`;
  if (normalized !== text) {
    return { error: `日期不存在:${text}` };
  }
  return { key: text };
}

/**
 * 新建订阅。
 *
 * 校验口径照订阅页的表单抄(名称必填、金额 > 0、自定义周期必须给天数):「自定义周期但没天数」
 * 的历史数据会让折算退化成「整笔金额当成每月」,把月合计放大好几倍 —— 界面已经不允许再存
 * 这种数据,助手也不该造出来。
 *
 * 重复保护也是页面的口径:名称 + 币种 + 金额三者都相同才拒绝。少比一个条件都不拒绝,
 * 因为「同一个 Netflix 涨价了」是合法的新记录。
 */
function executeCreateSubscription(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const name = toText(args.name).trim();
  if (!name) return subscriptionFailure('订阅名称不能为空。');
  if (name.length > 40) return subscriptionFailure('订阅名称不要超过 40 个字符。');
  if (/[<>]/.test(name)) return subscriptionFailure('订阅名称不能包含 < 或 >。');

  const rawAmount = toNumber(args.amount);
  if (rawAmount === null || !Number.isFinite(rawAmount) || rawAmount <= 0) {
    return subscriptionFailure('订阅金额必须是大于 0 的数字。');
  }
  const amount = normalizeMoney(rawAmount);

  const currency = (toText(args.currency).trim() || 'CNY').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    return subscriptionFailure(`币种请用三位字母代码(如 CNY、USD),收到的是:${currency}`);
  }

  const billingCycle = toText(args.billingCycle).trim() || 'monthly';
  if (!SUBSCRIPTION_CYCLE_VALUES.includes(billingCycle)) {
    return subscriptionFailure('计费周期必须是 monthly、quarterly、semiannual、yearly 或 custom。');
  }
  const customCycleDays = toNumber(args.customCycleDays);
  if (billingCycle === 'custom' && !(customCycleDays && customCycleDays > 0)) {
    return subscriptionFailure('选择自定义周期时必须同时给出大于 0 的天数(customCycleDays)。');
  }

  const kindInput = toText(args.kind).trim();
  const kind = SUBSCRIPTION_KIND_VALUES.includes(kindInput)
    ? (kindInput as SubscriptionItem['kind'])
    : 'other';

  const renewal = toOptionalDateKey(args.renewalDate);
  if (renewal.error) return subscriptionFailure(renewal.error);
  const expire = toOptionalDateKey(args.expireDate);
  if (expire.error) return subscriptionFailure(expire.error);

  /*
   * 扣费账户:给了就必须能在账本里找到。挂到一个不存在的账户上,用户在订阅页
   * 看到的是一个查无此账户的订阅 —— 所以这里失败并让他先确认账户名,而不是静默丢掉。
   */
  const accountName = toText(args.account).trim();
  let accountId: string | undefined;
  if (accountName) {
    const matched = ctx.accounts.find(
      (item) => item.name.trim().toLowerCase() === accountName.toLowerCase()
    );
    if (!matched) {
      return subscriptionFailure(
        `未找到账户:${accountName}。请先调用 list_accounts 确认账户名称,或省略账户。`
      );
    }
    accountId = matched.id;
  }

  const duplicate = findDuplicateSubscription(ctx.subscriptions, { name, amount, currency });
  if (duplicate) {
    return subscriptionFailure(
      `已存在同名同币种同金额的订阅「${duplicate.name}」,没有重复创建。要改金额或周期请去订阅页编辑。`
    );
  }

  const payload: Omit<SubscriptionItem, 'id' | 'createdAt' | 'updatedAt' | 'status'> = {
    name,
    kind,
    amount,
    currency,
    billingCycle: billingCycle as SubscriptionItem['billingCycle'],
    customCycleDays: billingCycle === 'custom' ? (customCycleDays as number) : undefined,
    accountId,
    provider: toText(args.provider).trim() || undefined,
    note: toText(args.note).trim() || undefined,
    renewalDate: renewal.key,
    expireDate: expire.key,
    autoRenew: args.autoRenew !== false
  };

  const id = ctx.addSubscription(payload);
  const now = new Date().toISOString();
  // 状态按 store 的同一套推导算一次,好让同一轮对话里的 list_subscriptions 立刻看到它。
  const row: SubscriptionItem = {
    ...payload,
    id,
    status: resolveSubscriptionStatus({ ...payload, status: 'active' }),
    createdAt: now,
    updatedAt: now
  };
  ctx.subscriptions.push(row);

  const monthly = normalizeMoney(toMonthlyAmount(row));
  const viewId = toViewId('agent-subscription-create', 0);
  return {
    content: JSON.stringify({
      ok: true,
      createdId: id,
      subscription: serializeSubscription(row, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'create',
        label: `已新建订阅:${name} ${currency} ${amount.toFixed(2)} / ${BILLING_CYCLE_LABELS[billingCycle]}(折合 ${currency} ${monthly.toFixed(2)}/月)`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.removeSubscription(id);
          const index = ctx.subscriptions.findIndex((item) => item.id === id);
          if (index >= 0) ctx.subscriptions.splice(index, 1);
        }
      }
    ]
  };
}

/* ---------- 订阅:修改(改金额/周期,暂停与恢复) ---------- */

function toSubscriptionPayload(
  row: SubscriptionItem
): Omit<SubscriptionItem, 'id' | 'createdAt' | 'updatedAt'> {
  const clone: Partial<SubscriptionItem> = { ...row };
  delete clone.id;
  delete clone.createdAt;
  delete clone.updatedAt;
  return clone as Omit<SubscriptionItem, 'id' | 'createdAt' | 'updatedAt'>;
}

/**
 * 修改订阅。
 *
 * 「只改说到的字段」是这里唯一容易写错的地方:store 的 updateSubscription 是**全量覆盖**
 * 而不是 patch,少合并一个字段就等于把它清空 —— 用户说「Netflix 改成 78」,结果币种、
 * 周期、扣费账户全没了。所以先把原行合并成完整负载,再交给 store。
 *
 * 状态在这里收窄成 active / paused:`expired`、`due-soon` 是 resolveSubscriptionStatus
 * 按日期算出来的,谁手动写进去,下一次重算就会被打回,用户看到的是「改了没反应」。
 */
function executeUpdateSubscription(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const resolved = resolveSubscriptionTarget(ctx, args);
  if (!resolved.item) {
    return subscriptionFailure(resolved.error || '未找到订阅。', resolved.candidates);
  }

  const target = resolved.item;
  const before = { ...target };
  const patch: Partial<SubscriptionItem> = {};
  const changes: string[] = [];

  if (args.amount !== undefined) {
    const rawAmount = toNumber(args.amount);
    if (rawAmount === null || !Number.isFinite(rawAmount) || rawAmount <= 0) {
      return subscriptionFailure('订阅金额必须是大于 0 的数字。');
    }
    patch.amount = normalizeMoney(rawAmount);
    changes.push(`金额 → ${patch.amount.toFixed(2)}`);
  }

  if (args.currency !== undefined) {
    const currency = toText(args.currency).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      return subscriptionFailure(`币种请用三位字母代码(如 CNY、USD),收到的是:${currency}`);
    }
    patch.currency = currency;
    changes.push(`币种 → ${currency}`);
  }

  if (args.billingCycle !== undefined) {
    const billingCycle = toText(args.billingCycle).trim();
    if (!SUBSCRIPTION_CYCLE_VALUES.includes(billingCycle)) {
      return subscriptionFailure(
        '计费周期必须是 monthly、quarterly、semiannual、yearly 或 custom。'
      );
    }
    patch.billingCycle = billingCycle as SubscriptionItem['billingCycle'];
    changes.push(`周期 → ${BILLING_CYCLE_LABELS[billingCycle]}`);
  }

  const nextCycle = patch.billingCycle ?? before.billingCycle;
  const nextCycleDays =
    args.customCycleDays !== undefined ? toNumber(args.customCycleDays) : before.customCycleDays;
  if (nextCycle === 'custom' && !(nextCycleDays && nextCycleDays > 0)) {
    return subscriptionFailure('选择自定义周期时必须同时给出大于 0 的天数(customCycleDays)。');
  }
  if (args.customCycleDays !== undefined) {
    patch.customCycleDays = nextCycle === 'custom' ? (nextCycleDays as number) : undefined;
    if (nextCycle === 'custom') changes.push(`周期天数 → ${nextCycleDays}`);
  }

  if (args.status !== undefined) {
    const status = toText(args.status).trim();
    if (status !== 'active' && status !== 'paused') {
      return subscriptionFailure(
        '只能把订阅设为 active(恢复)或 paused(暂停);「已到期」「即将到期」由系统按日期计算。'
      );
    }
    patch.status = status;
    changes.push(status === 'paused' ? '已暂停' : '已恢复');
  }

  if (args.newName !== undefined) {
    const newName = toText(args.newName).trim();
    if (!newName) return subscriptionFailure('新的订阅名称不能为空。');
    if (newName.length > 40) return subscriptionFailure('订阅名称不要超过 40 个字符。');
    if (/[<>]/.test(newName)) return subscriptionFailure('订阅名称不能包含 < 或 >。');
    patch.name = newName;
    changes.push(`名称 → ${newName}`);
  }

  const applyDate = (key: 'renewalDate' | 'expireDate', label: string): string | null => {
    const parsed = toOptionalDateKey(args[key]);
    if (parsed.error) return parsed.error;
    patch[key] = parsed.key;
    changes.push(parsed.key ? `${label} → ${parsed.key}` : `${label}已清空`);
    return null;
  };
  if (args.renewalDate !== undefined) {
    const error = applyDate('renewalDate', '下次扣费日');
    if (error) return subscriptionFailure(error);
  }
  if (args.expireDate !== undefined) {
    const error = applyDate('expireDate', '到期日');
    if (error) return subscriptionFailure(error);
  }

  if (args.account !== undefined) {
    const accountName = toText(args.account).trim();
    if (!accountName) {
      patch.accountId = undefined;
      changes.push('扣费账户已清空');
    } else {
      const matched = ctx.accounts.find(
        (item) => item.name.trim().toLowerCase() === accountName.toLowerCase()
      );
      if (!matched) {
        return subscriptionFailure(
          `未找到账户:${accountName}。请先调用 list_accounts 确认账户名称,或传空字符串清空扣费账户。`
        );
      }
      patch.accountId = matched.id;
      changes.push(`扣费账户 → ${matched.name}`);
    }
  }

  if (args.provider !== undefined) {
    patch.provider = toText(args.provider).trim() || undefined;
    changes.push(patch.provider ? `服务商 → ${patch.provider}` : '服务商已清空');
  }
  if (args.note !== undefined) {
    patch.note = toText(args.note).trim() || undefined;
    changes.push(patch.note ? '备注已更新' : '备注已清空');
  }
  if (args.autoRenew !== undefined) {
    patch.autoRenew = args.autoRenew === true;
    changes.push(patch.autoRenew ? '改为自动续费' : '改为不自动续费');
  }

  if (changes.length === 0) {
    return subscriptionFailure(
      '没有说要改哪个字段。请说明要改什么,例如「改成每月 78」「暂停这个订阅」。'
    );
  }

  /*
   * 改完不能变成「同名 + 同币种 + 同金额」的第二条:那是新建订阅那边拒绝的情形,
   * 从修改这条路绕进去,用户会在订阅列表里看到两条一模一样的。
   */
  const nextName = (patch.name ?? before.name).trim();
  const nextCurrency = String(patch.currency ?? before.currency ?? 'CNY').toUpperCase();
  const nextAmount = normalizeMoney(Number(patch.amount ?? before.amount ?? 0));
  // 用共享去重口径,并把「自己」排除掉:改自己的金额不能算成和自己撞车。
  const duplicate = findDuplicateSubscription(
    ctx.subscriptions,
    { name: nextName, amount: nextAmount, currency: nextCurrency },
    { excludeId: before.id }
  );
  if (duplicate) {
    return subscriptionFailure(
      `改完之后会和「${duplicate.name}」变成同名同币种同金额的两条订阅,请先确认要保留哪一条。`
    );
  }

  const merged: SubscriptionItem = { ...before, ...patch };
  ctx.updateSubscription(before.id, toSubscriptionPayload(merged));
  const updated: SubscriptionItem = {
    ...toSubscriptionPayload(merged),
    id: before.id,
    createdAt: before.createdAt,
    updatedAt: new Date().toISOString(),
    // 与 store 同一条口径:暂停保持暂停,其余按日期重算
    status: resolveSubscriptionStatus(merged)
  };
  const index = ctx.subscriptions.findIndex((item) => item.id === before.id);
  if (index >= 0) ctx.subscriptions[index] = updated;

  const viewId = toViewId('agent-subscription-update', 0);
  return {
    content: JSON.stringify({
      ok: true,
      changes,
      subscription: serializeSubscription(updated, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'update',
        label: `已更新订阅「${updated.name}」:${changes.join('、')}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.updateSubscription(before.id, toSubscriptionPayload(before));
          const restoreIndex = ctx.subscriptions.findIndex((item) => item.id === before.id);
          if (restoreIndex >= 0) ctx.subscriptions[restoreIndex] = { ...before };
        }
      }
    ]
  };
}

/* ---------- 订阅:从回收站找回 ---------- */

/**
 * 找回删掉的订阅。
 *
 * 和账户/分类/账单的找回一样:只在**回收站**里找,找不到就说清下一步,
 * 不要顺手在在用列表里模糊匹配一个同名订阅然后「恢复」它 —— 那是另一条记录。
 *
 * 恢复后工作副本要跟着动(回收站里移走、在用列表里加回),否则同一轮里紧接着
 * 问「现在每月订阅要扣多少」会得到还没恢复的那个数。
 */
function executeRestoreSubscription(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const id = toText(args.id).trim();
  if (!id) {
    return subscriptionFailure(
      '请提供要恢复的订阅 id(可先用 list_subscriptions(includeTrashed=true) 查)。'
    );
  }

  const target = (ctx.trashedSubscriptions || []).find((item) => item.id === id);
  if (!target) {
    return subscriptionFailure(
      `回收站里没有这个订阅 id:${id}。可先用 list_subscriptions(includeTrashed=true) 确认。`
    );
  }

  ctx.restoreSubscription(target.id);
  const trashedIndex = ctx.trashedSubscriptions.findIndex((item) => item.id === target.id);
  if (trashedIndex >= 0) ctx.trashedSubscriptions.splice(trashedIndex, 1);
  const restored: SubscriptionItem = { ...target, trashedAt: undefined };
  ctx.subscriptions.push(restored);

  const viewId = toViewId('agent-subscription-restore', 0);
  return {
    content: JSON.stringify({ ok: true, subscription: serializeSubscription(restored, ctx) }),
    views: [
      {
        id: viewId,
        kind: 'update',
        label: `已从回收站恢复订阅:${target.name}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          // 撤销 = 再放回回收站:store 的 removeSubscription 就是「移到回收站」
          ctx.removeSubscription(restored.id);
          const activeIndex = ctx.subscriptions.findIndex((item) => item.id === restored.id);
          if (activeIndex >= 0) ctx.subscriptions.splice(activeIndex, 1);
          ctx.trashedSubscriptions.push(target);
        }
      }
    ]
  };
}

/* ---------- 订阅:生成这一期的支出 ---------- */

interface SubscriptionTargetResolution {
  item?: SubscriptionItem;
  error?: string;
  candidates?: Array<{ id: string; name: string }>;
}

/**
 * 用 id 或名称定位订阅。
 *
 * 名称先精确后包含,和账户那边一个套路:包含匹配命中多条时**不猜**,把候选摆出来让用户选
 * ——「Netflix」「Netflix 高级会员」同时存在时猜错一次,就是多记一笔或少记一笔支出。
 */
function resolveSubscriptionTarget(
  ctx: AgentToolContext,
  args: Record<string, unknown>
): SubscriptionTargetResolution {
  const id = toText(args.id).trim();
  if (id) {
    const byId = ctx.subscriptions.find((item) => item.id === id);
    return byId ? { item: byId } : { error: `未找到订阅 id:${id}` };
  }

  const name = toText(args.name).trim();
  if (!name) {
    return { error: '请提供订阅名称或 id(可先用 list_subscriptions 查)。' };
  }
  const needle = name.toLowerCase();
  const exact = ctx.subscriptions.filter((item) => item.name.trim().toLowerCase() === needle);
  if (exact.length === 1) return { item: exact[0] };
  const pool =
    exact.length > 1
      ? exact
      : ctx.subscriptions.filter((item) => item.name.toLowerCase().includes(needle));
  if (pool.length === 1) return { item: pool[0] };
  if (pool.length === 0) return { error: `未找到订阅:${name}` };
  return {
    error: `找到多个匹配订阅,请确认是哪一个:${pool.map((item) => item.name).join('、')}`,
    candidates: pool.slice(0, 10).map((item) => ({ id: item.id, name: item.name }))
  };
}

/**
 * 生成订阅支出。
 *
 * 这个动作是**复合写**:store 里同时插入一条流水、又推进订阅的续费日。所以成功之后不能只回
 * 「记好了」:工作副本里的两份数组都要跟着改,否则同一轮里紧接着的 summarize_transactions
 * 会漏掉刚记的这笔、list_subscriptions 还会报上一期的日期。
 *
 * 重复记账由 store 兜底(同一天 + 同一账户 + 同一金额 + 带「订阅」标签 + 备注含订阅名),
 * 命中时它返回的是**已有那笔**,这里如实说明「今天已经记过」,不假装又记了一笔。
 */
function executeGenerateSubscriptionCharge(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const resolved = resolveSubscriptionTarget(ctx, args);
  if (!resolved.item) {
    // 把候选一起带回去,模型才能问「是哪一个」,而不是自己挑一个记错账。
    return subscriptionFailure(resolved.error || '未找到订阅。', resolved.candidates);
  }

  const target = resolved.item;
  const before = { ...target };

  let result: GeneratedSubscriptionCharge;
  try {
    result = ctx.generateSubscriptionCharge(target.id);
  } catch (error) {
    return subscriptionFailure(
      error instanceof Error && error.message ? error.message : '生成订阅支出失败,请稍后重试。'
    );
  }

  const viewId = toViewId('agent-subscription-charge', 0);

  if (result.duplicated) {
    return {
      content: JSON.stringify({
        ok: true,
        duplicated: true,
        transactionId: result.transactionId,
        subscription: serializeSubscription(before, ctx),
        message: '今天已经为这个订阅生成过支出,没有重复记账。'
      }),
      views: [
        {
          id: viewId,
          kind: 'read',
          label: `今天已为「${target.name}」生成过支出,未重复记账`,
          undoable: false
        }
      ],
      undo: []
    };
  }

  const generatedTransaction = result.transaction;
  const generatedSubscription = result.subscription;

  // 同一轮内保持一致:新流水进工作副本,订阅换成推进后的那一行。
  if (
    generatedTransaction &&
    !ctx.transactions.some((item) => item.id === generatedTransaction.id)
  ) {
    ctx.transactions.push(generatedTransaction);
  }
  if (generatedSubscription) {
    const index = ctx.subscriptions.findIndex((item) => item.id === generatedSubscription.id);
    if (index >= 0) ctx.subscriptions[index] = generatedSubscription;
  }

  const amountText = `${before.currency || 'CNY'} ${normalizeMoney(Number(before.amount || 0)).toFixed(2)}`;
  const nextDate = generatedSubscription?.renewalDate;
  return {
    content: JSON.stringify({
      ok: true,
      duplicated: false,
      transactionId: result.transactionId,
      subscription: generatedSubscription
        ? serializeSubscription(generatedSubscription, ctx)
        : serializeSubscription(before, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'create',
        label: nextDate
          ? `已生成订阅支出:${target.name} ${amountText},续费日推进到 ${nextDate}`
          : `已生成订阅支出:${target.name} ${amountText}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          // store 删流水时会顺带把续费日退回上一期(靠 prevRenewalDate),工作副本照做。
          ctx.removeTransaction(result.transactionId);
          const txIndex = ctx.transactions.findIndex((item) => item.id === result.transactionId);
          if (txIndex >= 0) ctx.transactions.splice(txIndex, 1);
          const subIndex = ctx.subscriptions.findIndex((item) => item.id === before.id);
          if (subIndex >= 0) ctx.subscriptions[subIndex] = { ...before };
        }
      }
    ]
  };
}

/* ---------- 预算:智能预算里已确认方案的执行情况(只读) ---------- */

/** 与智能预算页「按当前节奏」那几句同义:模型照着说,不要自己发明「超支风险高」这类口径。 */
const BUDGET_PACING_LABELS: Record<BudgetPacingStatus, string> = {
  safe: '节奏正常',
  warning: '花得比计划快',
  over: '预计超支'
};

/**
 * 预算执行情况。
 *
 * 数字**全部复用智能预算页的那条链**:同步分类 → 逐分类跟踪行 → 总览 → 节奏推算。
 * 自己再写一遍口径的后果很具体:页面说「本月预算 ¥6,000、已用 72%」,助手说
 * 「你还有 4,500 可以花」—— 用户没法判断该信哪个。
 *
 * 没做过预算设置就**如实说做不了**,不要拿收入×比例编一个预算出来。
 */
function executeGetBudgetStatus(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const rawMonth = toText(args.month).trim();
  if (rawMonth && !/^\d{4}-\d{2}$/.test(rawMonth)) {
    return subscriptionFailure(`月份请用 YYYY-MM 格式,收到的是:${rawMonth}`);
  }
  const monthKey = rawMonth || formatMonthKey(new Date());

  if (!ctx.budgetRecommendation) {
    return subscriptionFailure(
      '这个账本还没有确认过预算方案,我报不出预算数。请先在「智能预算」页完成一次预算设置。'
    );
  }

  const recommendation = syncRecommendationWithExpenseCategories(
    ctx.budgetRecommendation,
    ctx.categories
  );
  const rows = buildBudgetTrackingRows({
    recommendation,
    transactions: ctx.transactions,
    categories: ctx.categories,
    monthKey
  });
  if (rows.length === 0) {
    return subscriptionFailure(
      `预算方案里在 ${monthKey} 没有可跟踪的分类,先确认预算分类与账本分类是否对得上。`
    );
  }

  // 与页面同一条筛选:先排掉不计入余额的行,再按本地月份取当月。
  const monthTransactions = filterCountableTransactions(ctx.transactions).filter((item) => {
    const date = parseDateInput(item.date);
    return !Number.isNaN(date.getTime()) && formatMonthKey(date) === monthKey;
  });
  const monthSummary = summarizeTransactions(monthTransactions);

  const overview = buildBudgetOverview({
    rows,
    monthIncome: monthSummary.incomeTotal,
    monthExpense: monthSummary.expenseTotal
  });
  const pacing = calculateBudgetPacing({
    monthKey,
    totalBudget: overview.totalBudget,
    totalSpent: overview.totalSpent
  });

  /*
   * 健康度:连扣分项一起给。
   *
   * 这个分数页面已经在自己算,助手跟着同一份实现走(不传翻译器,用模型里那套中文兜底文案),
   * 关键是把 factors 也带回去:只甩一个「72 分」,用户没法判断该做什么;带上
   * 「分类超支 0 / 执行节奏 0 / 收支平衡 25 分」才知道问题在哪。
   */
  const health = calculateBudgetHealth({
    executionRate: overview.executionRate,
    overspentCount: overview.overspentCount,
    worstOverspendRatio: rows.reduce((max, row) => (row.ratio > max ? row.ratio : max), 0),
    projectedExecutionRate:
      pacing && overview.totalBudget > 0 ? pacing.projectedSpent / overview.totalBudget : undefined,
    monthIncome: overview.monthIncome,
    monthExpense: overview.monthExpense
  });

  const viewId = toViewId('agent-budget-status', 0);
  return {
    content: JSON.stringify({
      ok: true,
      monthKey,
      totalBudget: normalizeMoney(overview.totalBudget),
      totalSpent: normalizeMoney(overview.totalSpent),
      remainingAmount: normalizeMoney(overview.remainingAmount),
      executionPercent: Number((overview.executionRate * 100).toFixed(1)),
      overspentCount: overview.overspentCount,
      safeCount: overview.safeCount,
      monthIncome: normalizeMoney(overview.monthIncome),
      monthExpense: normalizeMoney(overview.monthExpense),
      pacing: pacing
        ? {
            status: pacing.status,
            statusLabel: BUDGET_PACING_LABELS[pacing.status],
            isCurrentMonth: pacing.isCurrentMonth,
            isFutureMonth: pacing.isFutureMonth,
            daysRemaining: pacing.daysRemaining,
            dailyAllowance: normalizeMoney(pacing.dailyAllowance),
            projectedSpent: normalizeMoney(pacing.projectedSpent),
            projectedOverspend: normalizeMoney(pacing.projectedOverspend)
          }
        : null,
      health: {
        score: health.score,
        level: health.level,
        levelLabel: health.label,
        summary: health.summary,
        // 扣分项:0 分的项也留着,模型才能说清「不是这里扣的」
        factors: health.factors.map((factor) => ({
          label: factor.label,
          penalty: factor.penalty,
          detail: factor.detail
        }))
      },
      categories: [...rows]
        .sort((a, b) => b.ratio - a.ratio)
        .slice(0, 10)
        .map((row) => ({
          category: row.category,
          budgetAmount: normalizeMoney(row.budgetAmount),
          spentAmount: normalizeMoney(row.spentAmount),
          remainingAmount: normalizeMoney(row.budgetAmount - row.spentAmount),
          usedPercent: Number((row.ratio * 100).toFixed(1)),
          overspent: row.isOverspent
        }))
    }),
    views: [
      {
        id: viewId,
        kind: 'read',
        label: `${monthKey} 预算 ¥${normalizeMoney(overview.totalBudget).toFixed(2)},已用 ¥${normalizeMoney(
          overview.totalSpent
        ).toFixed(2)}${pacing ? `(${BUDGET_PACING_LABELS[pacing.status]})` : ''}`,
        undoable: false
      }
    ],
    undo: []
  };
}

/* ---------- 分类:定位、影响面、增删改与找回 ---------- */

interface CategoryTargetResolution {
  category?: Category;
  error?: string;
  candidates?: Array<{ id: string; name: string }>;
}

function normalizeCategoryNameInput(value: unknown): string {
  return toText(value).replace(/[<>]/g, '').replace(/\s+/g, ' ').slice(0, 24);
}

function categoryKindLabel(kind?: Category['kind']): string {
  return kind === 'income' ? '收入' : '支出';
}

/**
 * 分类的影响面:挂了多少笔启用中的账单、有几个子分类。
 *
 * 删除分类在 store 里会做两件用户看不见的事 —— 把这批账单的 categoryId 清成 ''(未分类)、
 * 把子分类提升为一级分类。工具必须先把这个影响说清楚,再等用户确认(与删除账户同一个规矩)。
 */
function categoryUsage(categoryId: string, ctx: AgentToolContext) {
  return {
    transactionCount: ctx.transactions.filter(
      (row) => row.categoryId === categoryId && !row.trashedAt
    ).length,
    childCount: ctx.categories.filter((item) => item.parentId === categoryId).length
  };
}

function categoryParentName(category: Category, categories: Category[]): string | null {
  if (!category.parentId) return null;
  return categories.find((item) => item.id === category.parentId)?.name || null;
}

function serializeCategory(category: Category, ctx: AgentToolContext) {
  const usage = categoryUsage(category.id, ctx);
  return {
    id: category.id,
    name: category.name,
    kind: category.kind || 'expense',
    kindLabel: categoryKindLabel(category.kind),
    parentId: category.parentId || null,
    parentName: categoryParentName(category, ctx.categories),
    transactionCount: usage.transactionCount,
    childCount: usage.childCount,
    trashed: Boolean(category.trashedAt),
    trashedAt: category.trashedAt || null
  };
}

function resolveCategoryTarget(
  pool: Category[],
  args: Record<string, unknown>,
  label = '分类'
): CategoryTargetResolution {
  const id = toText(args.id);
  if (id) {
    const category = pool.find((item) => item.id === id);
    return category
      ? { category }
      : { error: `未找到${label}:${id}`, candidates: [] as Array<{ id: string; name: string }> };
  }

  const name = normalizeCategoryNameInput(args.name);
  if (!name) {
    return {
      error: `需要提供${label}的 id 或名称。`,
      candidates: [] as Array<{ id: string; name: string }>
    };
  }

  const normalized = name.toLowerCase();
  const exact = pool.filter((item) => item.name.trim().toLowerCase() === normalized);
  const matches = exact.length
    ? exact
    : pool.filter((item) => item.name.toLowerCase().includes(normalized));
  if (matches.length === 1) return { category: matches[0] };
  if (!matches.length) {
    return {
      error: `未找到${label}:${name}`,
      candidates: [] as Array<{ id: string; name: string }>
    };
  }
  return {
    error: `找到多个匹配的${label},请先确认要操作哪一个:${matches.map((item) => item.name).join('、')}`,
    candidates: matches.slice(0, 10).map((item) => ({ id: item.id, name: item.name }))
  };
}

function categoryFailure(
  error = '分类操作失败。',
  candidates: Array<{ id: string; name: string }> = []
) {
  return {
    content: JSON.stringify({ ok: false, error, candidates }),
    views: [],
    undo: []
  } satisfies AgentToolExecution;
}

type ParentResolution =
  | { changed: false }
  | {
      changed: true;
      parentId?: string;
      error?: string;
      candidates?: Array<{ id: string; name: string }>;
    };

/**
 * 解析「上级分类」参数:空字符串 = 移回一级分类;未传 = 不改归属。
 * 两级限制在这里把住 —— 账本只支持一级 + 子分类,挂到子分类下会让界面与筛选口径都乱。
 */
function resolveParentCategoryId(
  value: unknown,
  ctx: AgentToolContext,
  currentId?: string
): ParentResolution {
  if (value === undefined) return { changed: false };
  const text = toText(value);
  if (!text) return { changed: true, parentId: undefined };

  /*
   * parent 既可能是 id 也可能是名称,而 resolveCategoryTarget 会「先按 id 找」——
   * 直接把同一段文本同时当 id 和 name 传进去,名称就永远匹配不上(实测:parent='宠物' 报未找到)。
   * 所以只有文本真的等于某个 id 时才走 id 分支。
   */
  const parentLookup = {
    id: ctx.categories.some((item) => item.id === text) ? text : '',
    name: text
  };
  const resolved = resolveCategoryTarget(ctx.categories, parentLookup, '上级分类');
  if (!resolved.category) {
    return { changed: true, error: resolved.error, candidates: resolved.candidates };
  }
  const parent = resolved.category;
  if (currentId && parent.id === currentId) {
    return { changed: true, error: '分类不能作为自己的上级。' };
  }
  if (parent.parentId) {
    return {
      changed: true,
      error: `「${parent.name}」自己已经是子分类,账本最多支持两级,不能再往下挂。`
    };
  }
  if (currentId && ctx.categories.some((item) => item.parentId === currentId)) {
    return { changed: true, error: '这个分类下已经有子分类,不能再挂到别的分类下。' };
  }
  return { changed: true, parentId: parent.id };
}

function executeCreateCategory(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const name = normalizeCategoryNameInput(args.name);
  if (!name) return categoryFailure('分类名称需为 1-24 个字符,且不能包含 < 或 >。');
  const kind: Category['kind'] = toText(args.kind) === 'income' ? 'income' : 'expense';
  const parentResolution = resolveParentCategoryId(args.parent, ctx);
  if (parentResolution.changed && parentResolution.error) {
    return categoryFailure(parentResolution.error, parentResolution.candidates);
  }
  const parentId = parentResolution.changed ? parentResolution.parentId : undefined;
  const parentLabel = parentId
    ? ctx.categories.find((item) => item.id === parentId)?.name || ''
    : '';

  // 同级同名会被 store 静默复用,不如先在工具层说清楚:「已存在,直接复用」。
  const duplicate = ctx.categories.find(
    (item) =>
      item.name.trim().toLowerCase() === name.toLowerCase() &&
      (item.parentId || '') === (parentId || '')
  );
  if (duplicate) {
    return {
      content: JSON.stringify({
        ok: true,
        reused: true,
        createdId: duplicate.id,
        category: serializeCategory(duplicate, ctx)
      }),
      views: [
        {
          id: toViewId('agent-category-read', 0),
          kind: 'read',
          label: `已存在分类「${duplicate.name}」,直接复用`,
          undoable: false
        }
      ],
      undo: []
    };
  }

  const id = ctx.addCategory(name, { kind, parentId });
  const category: Category = { id, name, kind, parentId };
  ctx.categories.push(category);
  const viewId = toViewId('agent-category-create', ctx.categories.length);
  return {
    content: JSON.stringify({
      ok: true,
      createdId: id,
      category: serializeCategory(category, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'create',
        label: `已新建分类:${parentLabel ? `${parentLabel} / ` : ''}${name}(${categoryKindLabel(kind)})`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.removeCategory(id);
          const index = ctx.categories.findIndex((item) => item.id === id);
          if (index >= 0) ctx.categories.splice(index, 1);
        }
      }
    ]
  };
}

function executeUpdateCategory(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const resolved = resolveCategoryTarget(ctx.categories, args);
  if (!resolved.category) return categoryFailure(resolved.error, resolved.candidates);
  const target = resolved.category;

  const nextName = normalizeCategoryNameInput(args.newName);
  const parentResolution = resolveParentCategoryId(args.parent, ctx, target.id);
  if (parentResolution.changed && parentResolution.error) {
    return categoryFailure(parentResolution.error, parentResolution.candidates);
  }

  const payload: Partial<Omit<Category, 'id'>> = {};
  if (nextName) payload.name = nextName;
  if (parentResolution.changed) payload.parentId = parentResolution.parentId;
  if (!Object.keys(payload).length) {
    return categoryFailure('请说明要改什么:改名传 newName,换上级分类传 parent。');
  }

  const nextParentId = parentResolution.changed ? parentResolution.parentId : target.parentId;
  if (nextName) {
    const duplicate = ctx.categories.find(
      (item) =>
        item.id !== target.id &&
        item.name.trim().toLowerCase() === nextName.toLowerCase() &&
        (item.parentId || '') === (nextParentId || '')
    );
    if (duplicate) {
      return categoryFailure(`同级下已经有分类「${nextName}」,换个名字,或先把两者合并。`);
    }
  }

  const before: Partial<Omit<Category, 'id'>> = { name: target.name, parentId: target.parentId };
  ctx.updateCategory(target.id, payload);
  const index = ctx.categories.findIndex((item) => item.id === target.id);
  const after = { ...target, ...payload };
  if (index >= 0) ctx.categories[index] = after;

  const changes: string[] = [];
  if (nextName) changes.push(`改名为「${nextName}」`);
  if (parentResolution.changed) {
    const parentName = after.parentId
      ? ctx.categories.find((item) => item.id === after.parentId)?.name || ''
      : '';
    changes.push(parentName ? `归入「${parentName}」` : '移回一级分类');
  }

  const viewId = toViewId('agent-category-update', 0);
  return {
    content: JSON.stringify({
      ok: true,
      updatedId: target.id,
      category: serializeCategory(after, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'update',
        label: `已更新分类「${target.name}」:${changes.join('、')}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.updateCategory(target.id, before);
          const current = ctx.categories.findIndex((item) => item.id === target.id);
          if (current >= 0) ctx.categories[current] = { ...ctx.categories[current], ...before };
        }
      }
    ]
  };
}

function executeDeleteCategory(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const resolved = resolveCategoryTarget(ctx.categories, args);
  if (!resolved.category) return categoryFailure(resolved.error, resolved.candidates);
  const target = resolved.category;
  const usage = categoryUsage(target.id, ctx);
  const impactParts = [
    usage.transactionCount ? `${usage.transactionCount} 笔账单会变成「未分类」` : '',
    usage.childCount ? `${usage.childCount} 个子分类会被提升为一级分类` : ''
  ].filter(Boolean);

  if (impactParts.length && args.confirmImpact !== true) {
    return categoryFailure(
      `「${target.name}」还有${impactParts.join('、')}。请先向用户说明这个影响,确认后再调用一次并传 confirmImpact=true。`
    );
  }

  const affectedRows = ctx.transactions.filter((row) => row.categoryId === target.id);
  const childIds = ctx.categories
    .filter((item) => item.parentId === target.id)
    .map((item) => item.id);

  ctx.removeCategory(target.id);
  ctx.categories = ctx.categories
    .filter((item) => item.id !== target.id)
    .map((item) => (item.parentId === target.id ? { ...item, parentId: undefined } : item));
  ctx.trashedCategories = [
    ...ctx.trashedCategories.filter((item) => item.id !== target.id),
    { ...target, trashedAt: new Date().toISOString() }
  ];
  ctx.transactions = ctx.transactions.map((row) =>
    row.categoryId === target.id ? { ...row, categoryId: '' } : row
  );

  const viewId = toViewId('agent-category-delete', 0);
  return {
    content: JSON.stringify({
      ok: true,
      deletedId: target.id,
      impact: { transactions: usage.transactionCount, children: usage.childCount }
    }),
    views: [
      {
        id: viewId,
        kind: 'delete',
        label: `已把分类「${target.name}」移入回收站${impactParts.length ? `(${impactParts.join('、')})` : ''}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.restoreCategory(target.id);
          ctx.trashedCategories = ctx.trashedCategories.filter((item) => item.id !== target.id);
          if (!ctx.categories.some((item) => item.id === target.id)) {
            ctx.categories.push({ ...target, trashedAt: undefined });
          }
          ctx.categories = ctx.categories.map((item) =>
            childIds.includes(item.id) ? { ...item, parentId: target.id } : item
          );
          const affectedIds = new Set(affectedRows.map((row) => row.id));
          ctx.transactions = ctx.transactions.map((row) =>
            affectedIds.has(row.id) ? { ...row, categoryId: target.id } : row
          );
        }
      }
    ]
  };
}

function executeRestoreCategory(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const resolved = resolveCategoryTarget(ctx.trashedCategories, args);
  if (!resolved.category) return categoryFailure(resolved.error, resolved.candidates);
  const target = resolved.category;

  /*
   * 父分类可能还躺在回收站里:原样恢复会留下一个指向已删除分类的 parentId
   * (界面上看不出来、筛选与占比却会算错)。这种情况按一级分类恢复,并如实说明。
   */
  const parentMissing =
    Boolean(target.parentId) && !ctx.categories.some((item) => item.id === target.parentId);

  ctx.restoreCategory(target.id);
  if (parentMissing) ctx.updateCategory(target.id, { parentId: undefined });
  ctx.trashedCategories = ctx.trashedCategories.filter((item) => item.id !== target.id);
  const restored: Category = {
    ...target,
    trashedAt: undefined,
    parentId: parentMissing ? undefined : target.parentId
  };
  if (!ctx.categories.some((item) => item.id === target.id)) ctx.categories.push(restored);

  const viewId = toViewId('agent-category-restore', 0);
  return {
    content: JSON.stringify({
      ok: true,
      restoredId: target.id,
      parentPromoted: parentMissing,
      category: serializeCategory(restored, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'update',
        label: `已恢复分类「${target.name}」${parentMissing ? '(原上级分类已不在,恢复为一级分类)' : ''}`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.removeCategory(target.id);
          ctx.categories = ctx.categories.filter((item) => item.id !== target.id);
          if (!ctx.trashedCategories.some((item) => item.id === target.id)) {
            ctx.trashedCategories.push(target);
          }
        }
      }
    ]
  };
}

function executeRestoreTransaction(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const id = toText(args.id);
  const target = ctx.trashedTransactions.find((item) => item.id === id);
  if (!target) {
    return {
      content: JSON.stringify({
        ok: false,
        error: `回收站里没有这笔账单:${id || '(空 id)'}。可以先 query_transactions(includeTrashed=true) 找到 id。`
      }),
      views: [],
      undo: []
    };
  }

  const result = ctx.restoreTransaction(id);
  if (!result.restoredCount) {
    return {
      content: JSON.stringify({ ok: false, error: '恢复失败:这笔账单可能已被彻底删除。' }),
      views: [],
      undo: []
    };
  }

  /*
   * store 会把「退款/冲正」一起恢复(与删除时的承诺对称)。工作副本要跟上,
   * 否则同一轮里后续工具看到的仍是一份缺了退款行的账本。
   */
  const dependents = ctx.trashedTransactions.filter(
    (row) => row.id !== id && row.refundOfTransactionId === id && isTransactionRefundLike(row)
  );
  const restoredIds = new Set([id, ...dependents.map((row) => row.id)]);
  const restoredRows = ctx.trashedTransactions
    .filter((row) => restoredIds.has(row.id))
    .map((row) => ({ ...row, trashedAt: undefined }));
  ctx.trashedTransactions = ctx.trashedTransactions.filter((row) => !restoredIds.has(row.id));
  restoredRows.forEach((row) => {
    if (!ctx.transactions.some((item) => item.id === row.id)) ctx.transactions.push(row);
  });
  recalculateContextAccountBalances(ctx);

  const viewId = toViewId('agent-transaction-restore', 0);
  return {
    content: JSON.stringify({
      ok: true,
      restoredId: id,
      restoredCount: result.restoredCount,
      uncategorizedCount: result.uncategorizedCount,
      transaction: serializeTransaction(target, ctx)
    }),
    views: [
      {
        id: viewId,
        kind: 'update',
        label: `已从回收站恢复${result.restoredCount > 1 ? ` ${result.restoredCount} 笔账单` : `:${target.note || findCategoryName(ctx.categories, target.categoryId)} ¥${Number(target.amount).toFixed(2)}`}${
          result.uncategorizedCount
            ? `(${result.uncategorizedCount} 笔分类已不在,按未分类恢复)`
            : ''
        }`,
        undoable: true
      }
    ],
    undo: [
      {
        id: viewId,
        run: () => {
          ctx.removeTransaction(id);
          ctx.transactions = ctx.transactions.filter((row) => !restoredIds.has(row.id));
          restoredRows.forEach((row) => {
            if (!ctx.trashedTransactions.some((item) => item.id === row.id)) {
              ctx.trashedTransactions.push(row);
            }
          });
          recalculateContextAccountBalances(ctx);
        }
      }
    ]
  };
}

function executeListCategories(
  args: Record<string, unknown>,
  ctx: AgentToolContext
): AgentToolExecution {
  const keyword = toText(args.keyword).toLowerCase();
  const includeTrashed = args.includeTrashed === true;
  const match = (item: Category) => (keyword ? item.name.toLowerCase().includes(keyword) : true);

  const categories = ctx.categories.filter(match).map((item) => serializeCategory(item, ctx));
  const trashedCategories = includeTrashed
    ? ctx.trashedCategories.filter(match).map((item) => serializeCategory(item, ctx))
    : [];

  return {
    content: JSON.stringify({
      ok: true,
      count: categories.length,
      categories,
      trashedCategories
    }),
    views: [
      {
        id: toViewId('agent-category-read', 0),
        kind: 'read',
        label: `已读取 ${categories.length} 个分类${
          trashedCategories.length ? `(回收站里还有 ${trashedCategories.length} 个)` : ''
        }`,
        undoable: false
      }
    ],
    undo: []
  };
}

/** 执行一次模型工具调用,返回给模型的文本结果与可撤销的 UI 操作记录。 */
export function executeAssistantToolCall(
  call: ChatToolCall,
  ctx: AgentToolContext
): AgentToolExecution {
  const args = parseArgs(call.arguments);

  switch (call.name) {
    case 'list_accounts':
      return executeListAccounts(args, ctx);
    case 'list_categories':
      return executeListCategories(args, ctx);
    case 'create_category':
      return executeCreateCategory(args, ctx);
    case 'update_category':
      return executeUpdateCategory(args, ctx);
    case 'delete_category':
      return executeDeleteCategory(args, ctx);
    case 'restore_category':
      return executeRestoreCategory(args, ctx);
    case 'create_account':
      return executeCreateAccount(args, ctx);
    case 'update_account':
      return executeUpdateAccount(args, ctx);
    case 'adjust_account_balance':
      return executeAdjustAccountBalance(args, ctx);
    case 'delete_account':
      return executeDeleteAccount(args, ctx);
    case 'restore_account':
      return executeRestoreAccount(args, ctx);
    case 'query_transactions':
      return executeQuery(args, ctx);
    case 'summarize_transactions':
      return executeSummary(args, ctx);
    case 'list_balance_changes':
      return executeListBalanceChanges(args, ctx);
    case 'find_subscription_candidates':
      return executeFindSubscriptionCandidates(args, ctx);
    case 'find_duplicate_transactions':
      return executeFindDuplicateTransactions(args, ctx);
    case 'list_subscriptions':
      return executeListSubscriptions(args, ctx);
    case 'create_subscription':
      return executeCreateSubscription(args, ctx);
    case 'generate_subscription_charge':
      return executeGenerateSubscriptionCharge(args, ctx);
    case 'update_subscription':
      return executeUpdateSubscription(args, ctx);
    case 'restore_subscription':
      return executeRestoreSubscription(args, ctx);
    case 'get_budget_status':
      return executeGetBudgetStatus(args, ctx);
    case 'create_transactions':
      return executeCreate(args, ctx);
    case 'update_transaction':
      return executeUpdate(args, ctx);
    case 'delete_transaction':
      return executeDelete(args, ctx);
    case 'restore_transaction':
      return executeRestoreTransaction(args, ctx);
    default:
      return {
        content: JSON.stringify({ ok: false, error: `未知工具:${call.name}` }),
        views: [],
        undo: []
      };
  }
}
