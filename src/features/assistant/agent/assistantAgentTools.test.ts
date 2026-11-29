import { describe, expect, it, vi } from 'vitest';
import type { Account } from '../../../entities/account/types';
import type { Category } from '../../../entities/category/types';
import type { TransactionItem } from '../../../entities/transaction/types';
import type { BalanceChangeEntry } from '../../../entities/transaction/types';
import type { SubscriptionItem } from '../../../entities/subscription/types';
import type { ChatToolCall } from '../api/openaiCompatibleClient';
import {
  ASSISTANT_AGENT_INSTRUCTIONS,
  ASSISTANT_AGENT_TOOLS,
  executeAssistantToolCall,
  type AgentToolContext
} from './assistantAgentTools';

function createCall(name: string, args: Record<string, unknown>): ChatToolCall {
  return { id: `call-${name}`, name, arguments: JSON.stringify(args) };
}

function createContext() {
  const categories: Category[] = [
    { id: 'cat-food', name: '餐饮' },
    { id: 'cat-salary', name: '工资' }
  ];
  const accounts: Account[] = [
    { id: 'acc-wechat', name: '微信钱包', type: 'virtual', balance: 200 },
    { id: 'acc-card', name: '招商银行卡', type: 'debit', balance: 5000 }
  ];
  const trashedAccounts: Account[] = [
    { id: 'acc-old', name: '旧钱包', type: 'virtual', trashedAt: '2026-11-01T00:00:00.000Z' }
  ];
  const transactions: TransactionItem[] = [
    {
      id: 'tx-lunch',
      type: 'expense',
      categoryId: 'cat-food',
      accountId: 'acc-wechat',
      amount: 28,
      date: '2026-11-09',
      note: '午餐',
      tags: []
    }
  ];
  const trashed: TransactionItem[] = [];
  const trashedCategories: Category[] = [];

  /*
   * 订阅夹具:刻意混了币种、周期和状态,因为这正是「每月订阅要扣多少」最容易算错的三处 ——
   * 年付/季付要折算、外币不能和人民币相加、已暂停的不能计入。
   */
  const subscriptions: SubscriptionItem[] = [
    {
      id: 'sub-netflix',
      name: 'Netflix 高级会员',
      kind: 'digital',
      amount: 68,
      currency: 'CNY',
      billingCycle: 'monthly',
      accountId: 'acc-card',
      renewalDate: '2026-12-08',
      status: 'active',
      autoRenew: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-11-08T00:00:00.000Z'
    },
    {
      id: 'sub-cloud',
      name: '云盘年费',
      kind: 'digital',
      provider: 'CloudDrive',
      amount: 240,
      currency: 'CNY',
      billingCycle: 'yearly',
      renewalDate: '2026-12-01',
      status: 'active',
      autoRenew: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z'
    },
    {
      id: 'sub-spotify',
      name: 'Spotify',
      kind: 'digital',
      amount: 15,
      currency: 'USD',
      billingCycle: 'monthly',
      renewalDate: '2026-11-30',
      status: 'due-soon',
      autoRenew: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z'
    },
    {
      id: 'sub-gym',
      name: '健身房季卡',
      kind: 'membership',
      amount: 300,
      currency: 'CNY',
      billingCycle: 'quarterly',
      expireDate: '2027-03-01',
      status: 'paused',
      autoRenew: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z'
    },
    {
      id: 'sub-wps',
      name: 'WPS 会员',
      kind: 'digital',
      note: '去年买的,已过期',
      amount: 300,
      currency: 'CNY',
      billingCycle: 'yearly',
      expireDate: '2026-10-01',
      status: 'expired',
      autoRenew: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z'
    }
  ];

  /* 回收站里的订阅:找回入口的夹具(不计入月成本合计)。 */
  const trashedSubscriptions: SubscriptionItem[] = [
    {
      id: 'sub-deleted',
      name: '已删除的视频会员',
      kind: 'membership',
      amount: 25,
      currency: 'CNY',
      billingCycle: 'monthly',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      trashedAt: '2026-11-20T00:00:00.000Z'
    }
  ];

  /* 余额变动:助手据此回答「余额为什么变了」(手动调整只在记录里,账单流水看不到)。 */
  const balanceChangeEntries: BalanceChangeEntry[] = [
    {
      id: 'bc-1',
      accountId: 'acc-card',
      type: 'transaction-expense',
      amount: -28,
      beforeBalance: 5028,
      afterBalance: 5000,
      createdAt: '2026-11-09T12:00:00.000Z',
      note: '午餐'
    },
    {
      id: 'bc-2',
      accountId: 'acc-card',
      type: 'manual-adjustment',
      amount: -500,
      beforeBalance: 5500,
      afterBalance: 5000,
      createdAt: '2026-11-20T09:00:00.000Z',
      note: '手动校准'
    }
  ];

  const ctx: AgentToolContext = {
    // 工作副本:与 store 数组分离,由工具执行时同步更新。
    categories: [...categories],
    trashedCategories: [...trashedCategories],
    accounts: [...accounts],
    trashedAccounts: [...trashedAccounts],
    transactions: [...transactions],
    trashedTransactions: [...trashed],
    subscriptions: [...subscriptions],
    trashedSubscriptions: [...trashedSubscriptions],
    balanceChangeEntries: [...balanceChangeEntries],
    restoreSubscription: vi.fn((id: string) => {
      const index = trashedSubscriptions.findIndex((item) => item.id === id);
      if (index >= 0) {
        const [restored] = trashedSubscriptions.splice(index, 1);
        subscriptions.push({ ...restored, trashedAt: undefined });
      }
    }),
    /*
     * 已确认的预算方案:分类名要与账本分类对得上(餐饮),否则跟踪行会是空的。
     * 预算合计 3400,当月只有那笔 28 元的午餐 —— 数字小但够验口径。
     */
    budgetRecommendation: {
      monthlyIncome: 12000,
      monthlyFixedExpense: 4000,
      disposableIncome: 8000,
      savingsAmount: 2000,
      flexibleBudget: 6000,
      categoryBudgets: [
        { category: '餐饮', amount: 1800, ratio: 0.15 },
        { category: '交通', amount: 600, ratio: 0.05 },
        { category: '购物', amount: 1000, ratio: 0.0833 }
      ]
    },
    // 新建订阅的 mock:store 只回 id,行由工具自己组装(与真实 store 的契约一致)
    addSubscription: vi.fn((payload) => {
      const id = `sub-new-${subscriptions.length + 1}`;
      subscriptions.push({
        ...payload,
        id,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      return id;
    }),
    removeSubscription: vi.fn((id: string) => {
      const index = subscriptions.findIndex((item) => item.id === id);
      if (index >= 0) subscriptions.splice(index, 1);
    }),
    // store 的修改是全量覆盖:mock 照这个来,少合并字段的 bug 才会在测试里露出来
    updateSubscription: vi.fn((id, payload) => {
      const index = subscriptions.findIndex((item) => item.id === id);
      if (index >= 0) {
        subscriptions[index] = {
          ...payload,
          id,
          createdAt: subscriptions[index].createdAt,
          updatedAt: new Date().toISOString()
        };
      }
    }),
    /*
     * store 的复合写:插一条流水 + 推进续费日。mock 也照这个行为做——
     * 同一天第二次调用返回 duplicated(真实 store 就是这样兜底的)。
     */
    generateSubscriptionCharge: vi.fn((id: string) => {
      const target = subscriptions.find((item) => item.id === id);
      if (!target) throw new Error('未找到订阅项目。');
      const transactionId = `tx-charge-${id}`;
      if (transactions.some((row) => row.id === transactionId)) {
        return { transactionId, duplicated: true };
      }
      const now = new Date().toISOString();
      const transaction: TransactionItem = {
        id: transactionId,
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-card',
        amount: target.amount,
        date: '2026-11-30',
        note: `订阅支出:${target.name}`,
        tags: ['订阅', target.name],
        source: 'manual',
        status: 'completed',
        updatedAt: now
      };
      transactions.push(transaction);
      const advanced = {
        ...target,
        renewalDate: '2027-01-08',
        prevRenewalDate: target.renewalDate,
        lastGeneratedAt: now,
        lastGeneratedTransactionId: transactionId,
        updatedAt: now
      };
      const index = subscriptions.findIndex((item) => item.id === id);
      subscriptions[index] = advanced;
      return { transactionId, duplicated: false, transaction, subscription: advanced };
    }),
    addCategory: vi.fn((name: string, options?: { parentId?: string; kind?: Category['kind'] }) => {
      const existing = categories.find(
        (item) => item.name === name && (item.parentId || '') === (options?.parentId || '')
      );
      if (existing) return existing.id;
      const id = `cat-${categories.length + 1}`;
      categories.push({ id, name, parentId: options?.parentId, kind: options?.kind });
      return id;
    }),
    updateCategory: vi.fn((id, payload) => {
      const index = categories.findIndex((item) => item.id === id);
      if (index >= 0) categories[index] = { ...categories[index], ...payload };
    }),
    removeCategory: vi.fn((id) => {
      const index = categories.findIndex((item) => item.id === id);
      if (index >= 0) {
        const [removed] = categories.splice(index, 1);
        trashedCategories.push({ ...removed, trashedAt: new Date().toISOString() });
      }
    }),
    restoreCategory: vi.fn((id) => {
      const index = trashedCategories.findIndex((item) => item.id === id);
      if (index >= 0) {
        const [restored] = trashedCategories.splice(index, 1);
        categories.push({ ...restored, trashedAt: undefined });
      }
    }),
    addAccount: vi.fn((name: string, type?: Account['type']) => {
      const id = `acc-${accounts.length + 1}`;
      accounts.push({ id, name, type });
      return id;
    }),
    updateAccount: vi.fn((id, payload) => {
      const index = accounts.findIndex((item) => item.id === id);
      if (index >= 0) accounts[index] = { ...accounts[index], ...payload };
    }),
    updateAccountBalance: vi.fn((id, balance) => {
      const index = accounts.findIndex((item) => item.id === id);
      if (index >= 0) accounts[index] = { ...accounts[index], balance };
    }),
    removeAccount: vi.fn((id) => {
      const index = accounts.findIndex((item) => item.id === id);
      if (index >= 0) {
        trashedAccounts.push({ ...accounts[index], trashedAt: new Date().toISOString() });
        accounts.splice(index, 1);
      }
    }),
    restoreAccount: vi.fn((id) => {
      const index = trashedAccounts.findIndex((item) => item.id === id);
      if (index >= 0) {
        accounts.push({ ...trashedAccounts[index], trashedAt: undefined });
        trashedAccounts.splice(index, 1);
      }
    }),
    addTransaction: vi.fn((payload) => {
      const id = `tx-${transactions.length + 1}`;
      transactions.push({ id, ...(payload as Omit<TransactionItem, 'id'>) });
      return id;
    }) as unknown as AgentToolContext['addTransaction'],
    updateTransaction: vi.fn((id, payload) => {
      const index = transactions.findIndex((item) => item.id === id);
      if (index >= 0) transactions[index] = { id, ...payload };
    }),
    removeTransaction: vi.fn((id) => {
      const index = transactions.findIndex((item) => item.id === id);
      if (index >= 0) trashed.push(...transactions.splice(index, 1));
    }),
    restoreTransaction: vi.fn((id) => {
      const index = trashed.findIndex((item) => item.id === id);
      if (index < 0) return { restoredCount: 0, uncategorizedCount: 0 };
      transactions.push(...trashed.splice(index, 1));
      return { restoredCount: 1, uncategorizedCount: 0 };
    })
  };

  return {
    ctx,
    categories,
    accounts,
    trashedAccounts,
    transactions,
    trashed,
    trashedCategories
  };
}

describe('assistantAgentTools', () => {
  it('暴露查账与增删改账本的工具', () => {
    const names = ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'list_accounts',
        'create_account',
        'update_account',
        'adjust_account_balance',
        'delete_account',
        'restore_account',
        'list_categories',
        'create_category',
        'update_category',
        'delete_category',
        'restore_category',
        'query_transactions',
        'summarize_transactions',
        'create_transactions',
        'update_transaction',
        'delete_transaction',
        'restore_transaction'
      ])
    );
    expect(new Set(names).size).toBe(names.length);
    ASSISTANT_AGENT_TOOLS.forEach((tool) => {
      expect(tool.function.parameters).toMatchObject({ type: 'object' });
    });
  });

  it('账户场景提示词覆盖查询、开户、修改、校准、删除确认和恢复', () => {
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('list_accounts');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('create_account');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('update_account');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('adjust_account_balance');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('delete_account');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('restore_account');
    // 改/删账单必须点名工具:只说「调用工具」模型会自己挑,挑成 create 就多记一笔
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('update_transaction');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('delete_transaction');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('linkedTransactionCount');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('confirmLinkedTransactions=true');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('校准实际余额');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('负债模式');
  });

  it('分类与找回的提示词写清了新工具、两级限制和删除影响', () => {
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('create_category');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('update_category');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('delete_category');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('restore_category');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('restore_transaction');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('includeTrashed=true');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('confirmImpact=true');
    // 两级限制与「删分类会改到账单」这两条是产品语义,提示词里不能漏
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('最多两级');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('未分类');
  });

  it('list_accounts 返回账户余额、关联流水和汇总,并可查看回收站', () => {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(
      createCall('list_accounts', { includeTrashed: true }),
      ctx
    );
    const payload = JSON.parse(result.content) as {
      summary: { accountCount: number; trashedCount: number; netTotal: number };
      accounts: Array<{ name: string; transactionCount: number }>;
      trashedAccounts: Array<{ name: string }>;
    };

    expect(payload.summary).toMatchObject({ accountCount: 2, trashedCount: 1, netTotal: 5200 });
    expect(payload.accounts.find((item) => item.name === '微信钱包')?.transactionCount).toBe(1);
    expect(payload.trashedAccounts[0].name).toBe('旧钱包');
  });

  it('create_account 新建资金账户并可撤销', () => {
    const { ctx, accounts } = createContext();
    const result = executeAssistantToolCall(
      createCall('create_account', {
        name: '日常储蓄卡',
        type: 'savings',
        initialBalance: 3200
      }),
      ctx
    );
    const payload = JSON.parse(result.content) as { ok: boolean; createdId: string };

    expect(payload.ok).toBe(true);
    expect(ctx.accounts.find((item) => item.name === '日常储蓄卡')).toMatchObject({
      type: 'savings',
      balance: 3200
    });
    expect(result.views[0]).toMatchObject({ kind: 'create', undoable: true });

    result.undo[0].run();
    expect(ctx.accounts.some((item) => item.name === '日常储蓄卡')).toBe(false);
    expect(accounts.some((item) => item.name === '日常储蓄卡')).toBe(false);
  });

  it('update_account 支持按名称改名和改类型,并可撤销', () => {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(
      createCall('update_account', {
        name: '微信钱包',
        newName: '微信零钱',
        type: 'virtual'
      }),
      ctx
    );

    expect(JSON.parse(result.content)).toMatchObject({ ok: true, updatedId: 'acc-wechat' });
    expect(ctx.accounts[0]).toMatchObject({ name: '微信零钱', type: 'virtual' });
    result.undo[0].run();
    expect(ctx.accounts[0]).toMatchObject({ name: '微信钱包', type: 'virtual' });
  });

  it('adjust_account_balance 校准账户余额并可撤销', () => {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(
      createCall('adjust_account_balance', { name: '招商银行卡', balance: 880.5 }),
      ctx
    );
    const payload = JSON.parse(result.content) as { ok: boolean; balance: number };

    expect(payload).toMatchObject({ ok: true, balance: 880.5 });
    expect(ctx.accounts.find((item) => item.id === 'acc-card')?.balance).toBe(880.5);
    result.undo[0].run();
    expect(ctx.accounts.find((item) => item.id === 'acc-card')?.balance).toBe(5000);
  });

  it('delete_account 对有关联流水的账户先要求确认', () => {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(
      createCall('delete_account', { name: '微信钱包' }),
      ctx
    );
    const payload = JSON.parse(result.content) as {
      ok: boolean;
      requiresConfirmation: boolean;
      linkedTransactionCount: number;
    };

    expect(payload).toMatchObject({
      ok: false,
      requiresConfirmation: true,
      linkedTransactionCount: 1
    });
    expect(ctx.accounts.some((item) => item.id === 'acc-wechat')).toBe(true);
    expect(result.views).toHaveLength(0);
  });

  it('用户确认后 delete_account 可删除有关联流水的账户并撤销', () => {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(
      createCall('delete_account', {
        name: '微信钱包',
        confirmLinkedTransactions: true
      }),
      ctx
    );

    expect(JSON.parse(result.content)).toMatchObject({
      ok: true,
      linkedTransactionCount: 1,
      movedToTrash: true
    });
    expect(ctx.accounts.some((item) => item.id === 'acc-wechat')).toBe(false);
    result.undo[0].run();
    expect(ctx.accounts.some((item) => item.id === 'acc-wechat')).toBe(true);
  });

  it('delete_account 删除空账户后可撤销,restore_account 可恢复回收站账户', () => {
    const { ctx } = createContext();
    const deleted = executeAssistantToolCall(
      createCall('delete_account', { name: '招商银行卡' }),
      ctx
    );
    expect(JSON.parse(deleted.content)).toMatchObject({ ok: true, linkedTransactionCount: 0 });
    expect(ctx.accounts.some((item) => item.id === 'acc-card')).toBe(false);
    deleted.undo[0].run();
    expect(ctx.accounts.some((item) => item.id === 'acc-card')).toBe(true);

    const restored = executeAssistantToolCall(
      createCall('restore_account', { id: 'acc-old' }),
      ctx
    );
    expect(JSON.parse(restored.content)).toMatchObject({ ok: true, restoredId: 'acc-old' });
    expect(ctx.accounts.some((item) => item.id === 'acc-old')).toBe(true);
    expect(ctx.trashedAccounts.some((item) => item.id === 'acc-old')).toBe(false);
  });

  it('create_transactions 按备注推断分类与账户,并可撤销', () => {
    const { ctx, transactions } = createContext();
    const result = executeAssistantToolCall(
      createCall('create_transactions', {
        transactions: [{ type: 'expense', amount: 15, date: '2026-11-10', note: '午餐 支付宝' }]
      }),
      ctx
    );

    expect(transactions).toHaveLength(2);
    const created = transactions[1];
    expect(created.amount).toBe(15);
    expect(created.date).toBe('2026-11-10');
    expect(created.type).toBe('expense');
    expect(result.views).toHaveLength(1);
    expect(result.views[0].kind).toBe('create');
    expect(result.undo).toHaveLength(1);

    result.undo[0].run();
    expect(transactions.map((item) => item.id)).toEqual(['tx-lunch']);
  });

  it('create_transactions 拒绝无效金额但不影响其他条目', () => {
    const { ctx, transactions } = createContext();
    const result = executeAssistantToolCall(
      createCall('create_transactions', {
        transactions: [
          { type: 'expense', amount: 0, note: '无效' },
          { type: 'income', amount: 12000, note: '工资', category: '工资' }
        ]
      }),
      ctx
    );

    expect(JSON.parse(result.content)).toMatchObject({ createdCount: 1 });
    expect(transactions).toHaveLength(2);
    expect(transactions[1].type).toBe('income');
    expect(result.views).toHaveLength(1);
  });

  it('query_transactions 支持关键词与类型过滤', () => {
    const { ctx } = createContext();
    const lunch = executeAssistantToolCall(
      createCall('query_transactions', { keyword: '午餐' }),
      ctx
    );
    expect(JSON.parse(lunch.content).transactions).toHaveLength(1);

    const income = executeAssistantToolCall(
      createCall('query_transactions', { type: 'income' }),
      ctx
    );
    expect(JSON.parse(income.content).transactions).toHaveLength(0);
  });

  it('update_transaction 修改后可撤销回原值', () => {
    const { ctx, transactions } = createContext();
    const result = executeAssistantToolCall(
      createCall('update_transaction', { id: 'tx-lunch', amount: 42, note: '午餐(改)' }),
      ctx
    );

    expect(transactions[0]).toMatchObject({ amount: 42, note: '午餐(改)' });
    expect(result.views[0].kind).toBe('update');

    result.undo[0].run();
    expect(transactions[0]).toMatchObject({ amount: 28, note: '午餐' });
  });

  it('delete_transaction 移入回收站并可恢复', () => {
    const { ctx, transactions, trashed } = createContext();
    const result = executeAssistantToolCall(
      createCall('delete_transaction', { id: 'tx-lunch' }),
      ctx
    );

    expect(transactions).toHaveLength(0);
    expect(trashed).toHaveLength(1);
    expect(result.views[0].kind).toBe('delete');

    result.undo[0].run();
    expect(transactions.map((item) => item.id)).toEqual(['tx-lunch']);
  });

  it('未知工具与不存在的账单会返回失败结果而不是抛错', () => {
    const { ctx } = createContext();
    const unknown = executeAssistantToolCall(createCall('drop_database', {}), ctx);
    expect(JSON.parse(unknown.content)).toMatchObject({ ok: false });

    const missing = executeAssistantToolCall(
      createCall('delete_transaction', { id: 'tx-missing' }),
      ctx
    );
    expect(JSON.parse(missing.content)).toMatchObject({ ok: false });
  });

  it('summarize_transactions 汇总区间收支', () => {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(
      createCall('summarize_transactions', {
        startDate: '2026-11-01',
        endDate: '2026-11-30',
        groupBy: 'category'
      }),
      ctx
    );
    expect(JSON.parse(result.content)).toMatchObject({
      expenseTotal: 28,
      incomeTotal: 0,
      count: 1
    });
  });

  /*
   * 助手说「这个月花了多少」必须和页面同一个口径:
   *   · 退款/冲正要**抵减**,不是又加一笔 —— 原先这里无条件 current.expense += row.amount,
   *     于是多算 2×退款(演示账本 11 月会多报 ¥781.10,和「资金动态看板」那次是同一个 bug);
   *   · 待处理 / 已关闭 / 失败的行走账户余额那边一直是排除的,这里也要排除,
   *     否则会出现「助手说花了 X,账户只少了 Y」。
   */
  it('summarize_transactions 把退款抵减掉,并排除不计入余额的行', () => {
    const { ctx } = createContext();
    ctx.transactions.push(
      {
        id: 'tx-big',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-wechat',
        amount: 100,
        date: '2026-11-10',
        note: '大件',
        tags: []
      },
      {
        id: 'tx-refund',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-wechat',
        amount: 40,
        date: '2026-11-11',
        note: '退款:大件',
        tags: [],
        adjustmentKind: 'refund',
        refundOfTransactionId: 'tx-big'
      },
      {
        id: 'tx-pending',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-wechat',
        amount: 30,
        date: '2026-11-12',
        note: '待付',
        tags: [],
        status: 'pending'
      }
    );

    const result = executeAssistantToolCall(
      createCall('summarize_transactions', {
        startDate: '2026-11-01',
        endDate: '2026-11-30',
        groupBy: 'category'
      }),
      ctx
    );
    const payload = JSON.parse(result.content);

    // 28(午餐) + 100(大件) − 40(退款) = 88;待处理那 30 不计
    expect(payload.expenseTotal).toBe(88);
    // 不抵减退款、也不排除待处理的话会是 198
    expect(payload.expenseTotal).not.toBe(198);
    expect(payload.count).toBe(3);
  });

  it('同一轮对话内新增的账单能被后续查询与汇总看到', () => {
    const { ctx } = createContext();
    executeAssistantToolCall(
      createCall('create_transactions', {
        transactions: [{ type: 'expense', amount: 56, date: '2026-11-10', note: '买菜' }]
      }),
      ctx
    );

    const queried = executeAssistantToolCall(
      createCall('query_transactions', { keyword: '买菜' }),
      ctx
    );
    expect(JSON.parse(queried.content).transactions).toHaveLength(1);

    const summary = executeAssistantToolCall(
      createCall('summarize_transactions', {
        startDate: '2026-11-10',
        endDate: '2026-11-10',
        groupBy: 'category'
      }),
      ctx
    );
    expect(JSON.parse(summary.content)).toMatchObject({ expenseTotal: 56, count: 1 });
  });

  it('同一轮新增、修改和删除流水后账户余额始终同步', () => {
    const { ctx } = createContext();
    const created = executeAssistantToolCall(
      createCall('create_transactions', {
        transactions: [
          {
            type: 'expense',
            amount: 25,
            account: '微信钱包',
            category: '餐饮',
            note: '余额同步测试'
          }
        ]
      }),
      ctx
    );
    const createdId = (JSON.parse(created.content) as { createdIds: string[] }).createdIds[0];

    const afterCreate = executeAssistantToolCall(createCall('list_accounts', {}), ctx);
    expect(
      (
        JSON.parse(afterCreate.content) as { accounts: Array<{ id: string; balance: number }> }
      ).accounts.find((item) => item.id === 'acc-wechat')?.balance
    ).toBe(175);

    executeAssistantToolCall(createCall('update_transaction', { id: createdId, amount: 40 }), ctx);
    const afterUpdate = executeAssistantToolCall(createCall('list_accounts', {}), ctx);
    expect(
      (
        JSON.parse(afterUpdate.content) as { accounts: Array<{ id: string; balance: number }> }
      ).accounts.find((item) => item.id === 'acc-wechat')?.balance
    ).toBe(160);

    executeAssistantToolCall(createCall('delete_transaction', { id: createdId }), ctx);
    const afterDelete = executeAssistantToolCall(createCall('list_accounts', {}), ctx);
    expect(
      (
        JSON.parse(afterDelete.content) as { accounts: Array<{ id: string; balance: number }> }
      ).accounts.find((item) => item.id === 'acc-wechat')?.balance
    ).toBe(200);
  });
});

/*
 * 分类管理 + 回收站找回。这两块以前完全没有工具:助手能记账却建不出分类,也不能把删错的账单找回来。
 * 每组都钉住「做了什么」和「说了什么」——影响面必须出现在工具结果里,否则模型没法如实转述。
 */
describe('assistantAgentTools:分类与找回', () => {
  it('create_category 能建一级分类,也能挂到一级分类下(最多两级)', () => {
    const { ctx } = createContext();

    const created = executeAssistantToolCall(createCall('create_category', { name: '宠物' }), ctx);
    const createdPayload = JSON.parse(created.content) as {
      ok: boolean;
      createdId: string;
      category: { name: string; kind: string; parentName: string | null };
    };
    expect(createdPayload.ok).toBe(true);
    expect(createdPayload.category.parentName).toBeNull();

    const child = executeAssistantToolCall(
      createCall('create_category', { name: '猫粮', parent: '宠物' }),
      ctx
    );
    const childPayload = JSON.parse(child.content) as {
      ok: boolean;
      category: { parentName: string | null };
    };
    expect(childPayload.ok).toBe(true);
    expect(childPayload.category.parentName).toBe('宠物');

    // 三级:不允许,而且要给出原因,不能静默建成一级分类
    const grandChild = executeAssistantToolCall(
      createCall('create_category', { name: '冻干', parent: '猫粮' }),
      ctx
    );
    expect(JSON.parse(grandChild.content)).toMatchObject({ ok: false });
    expect(grandChild.content).toContain('两级');
  });

  it('create_category 同级同名直接复用,并如实说明', () => {
    const { ctx, categories } = createContext();
    const before = categories.length;

    const reused = executeAssistantToolCall(createCall('create_category', { name: '餐饮' }), ctx);

    expect(JSON.parse(reused.content)).toMatchObject({ ok: true, reused: true });
    expect(reused.views[0].label).toContain('已存在');
    expect(categories.length).toBe(before);
  });

  it('create_category 撤销后分类消失', () => {
    const { ctx, categories } = createContext();
    const created = executeAssistantToolCall(createCall('create_category', { name: '健身' }), ctx);
    const { createdId } = JSON.parse(created.content) as { createdId: string };
    expect(categories.some((item) => item.id === createdId)).toBe(true);

    created.undo[0].run();

    expect(categories.some((item) => item.id === createdId)).toBe(false);
  });

  it('update_category 改名与换上级都生效,并在撤销时回到原值', () => {
    const { ctx, categories } = createContext();
    const created = executeAssistantToolCall(createCall('create_category', { name: '外卖' }), ctx);
    const { createdId } = JSON.parse(created.content) as { createdId: string };

    const renamed = executeAssistantToolCall(
      createCall('update_category', { id: createdId, newName: '外食', parent: '餐饮' }),
      ctx
    );
    const payload = JSON.parse(renamed.content) as {
      ok: boolean;
      category: { name: string; parentName: string | null };
    };
    expect(payload.category).toMatchObject({ name: '外食', parentName: '餐饮' });
    expect(renamed.views[0].label).toContain('外食');
    expect(renamed.views[0].label).toContain('餐饮');

    renamed.undo[0].run();

    const afterUndo = categories.find((item) => item.id === createdId);
    expect(afterUndo).toMatchObject({ name: '外卖' });
    expect(afterUndo?.parentId).toBeUndefined();
  });

  it('update_category 同级重名会被挡下,而不是造出两个同名分类', () => {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(
      createCall('update_category', { name: '工资', newName: '餐饮' }),
      ctx
    );
    expect(JSON.parse(result.content)).toMatchObject({ ok: false });
    expect(result.content).toContain('已经有分类');
  });

  it('delete_category 命中账单时先要确认,确认后才移入回收站,并如实说明影响', () => {
    const { ctx, categories, trashedCategories } = createContext();

    const blocked = executeAssistantToolCall(createCall('delete_category', { name: '餐饮' }), ctx);
    expect(JSON.parse(blocked.content)).toMatchObject({ ok: false });
    expect(blocked.content).toContain('未分类');
    expect(categories.some((item) => item.name === '餐饮')).toBe(true);

    const deleted = executeAssistantToolCall(
      createCall('delete_category', { name: '餐饮', confirmImpact: true }),
      ctx
    );
    expect(JSON.parse(deleted.content)).toMatchObject({
      ok: true,
      impact: { transactions: 1, children: 0 }
    });
    expect(categories.some((item) => item.name === '餐饮')).toBe(false);
    expect(trashedCategories.map((item) => item.name)).toContain('餐饮');
    // 与页面同一句承诺:这类账单变成「未分类」。查工作副本 —— 同一轮里后续工具读的是它。
    expect(ctx.transactions.find((item) => item.id === 'tx-lunch')?.categoryId).toBe('');

    deleted.undo[0].run();

    expect(categories.some((item) => item.name === '餐饮')).toBe(true);
    expect(ctx.transactions.find((item) => item.id === 'tx-lunch')?.categoryId).toBe('cat-food');
  });

  it('delete_category 会把子分类提升为一级,并在影响说明里写出来', () => {
    const { ctx } = createContext();
    const parent = executeAssistantToolCall(createCall('create_category', { name: '宠物' }), ctx);
    const { createdId } = JSON.parse(parent.content) as { createdId: string };
    executeAssistantToolCall(createCall('create_category', { name: '猫粮', parent: '宠物' }), ctx);

    const blocked = executeAssistantToolCall(createCall('delete_category', { id: createdId }), ctx);
    expect(blocked.content).toContain('子分类会被提升为一级分类');

    const deleted = executeAssistantToolCall(
      createCall('delete_category', { id: createdId, confirmImpact: true }),
      ctx
    );
    expect(JSON.parse(deleted.content)).toMatchObject({ ok: true, impact: { children: 1 } });
    // store 会连带处理(提升子分类、把账单归到未分类),工作副本必须同步到同一状态,
    // 否则同一轮里后面的工具读到的是另一份账本。
    expect(ctx.categories.find((item) => item.name === '猫粮')?.parentId).toBeUndefined();
    expect(ctx.removeCategory).toHaveBeenCalledWith(createdId);
  });

  it('restore_category 把分类找回;上级还在回收站时按一级分类恢复', () => {
    const { ctx, categories } = createContext();

    executeAssistantToolCall(
      createCall('delete_category', { name: '餐饮', confirmImpact: true }),
      ctx
    );
    const listed = executeAssistantToolCall(
      createCall('list_categories', { includeTrashed: true }),
      ctx
    );
    const trashedList = (
      JSON.parse(listed.content) as {
        trashedCategories: Array<{ id: string; name: string }>;
      }
    ).trashedCategories;
    expect(trashedList.map((item) => item.name)).toContain('餐饮');

    const restored = executeAssistantToolCall(
      createCall('restore_category', { id: 'cat-food' }),
      ctx
    );
    expect(JSON.parse(restored.content)).toMatchObject({ ok: true, restoredId: 'cat-food' });
    expect(categories.some((item) => item.id === 'cat-food')).toBe(true);
  });

  it('restore_transaction:先能查到回收站里的那笔,恢复后回到账本,撤销再回去', () => {
    const { ctx, transactions } = createContext();

    executeAssistantToolCall(createCall('delete_transaction', { id: 'tx-lunch' }), ctx);
    const listed = executeAssistantToolCall(
      createCall('query_transactions', { includeTrashed: true }),
      ctx
    );
    const rows = (
      JSON.parse(listed.content) as {
        transactions: Array<{ id: string; trashed: boolean }>;
      }
    ).transactions;
    expect(rows.find((item) => item.id === 'tx-lunch')?.trashed).toBe(true);

    const restored = executeAssistantToolCall(
      createCall('restore_transaction', { id: 'tx-lunch' }),
      ctx
    );
    expect(JSON.parse(restored.content)).toMatchObject({ ok: true, restoredCount: 1 });
    expect(transactions.some((item) => item.id === 'tx-lunch')).toBe(true);

    restored.undo[0].run();

    expect(transactions.some((item) => item.id === 'tx-lunch')).toBe(false);
  });

  it('restore_transaction 找不到目标时说清下一步,而不是静默成功', () => {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(
      createCall('restore_transaction', { id: 'tx-not-exist' }),
      ctx
    );
    expect(JSON.parse(result.content)).toMatchObject({ ok: false });
    expect(result.content).toContain('includeTrashed=true');
  });
});

/*
 * 订阅查询(list_subscriptions)。
 *
 * 这块能力的价值全在口径上:订阅页的「预计月度固定成本」和助手回答同一个问题,
 * 两处必须给同一个数。所以这里钉三件事 —— 周期折算、币种不混算、暂停不计入。
 */
describe('助手查订阅', () => {
  function run(args: Record<string, unknown>) {
    const { ctx } = createContext();
    return JSON.parse(
      executeAssistantToolCall(createCall('list_subscriptions', args), ctx).content
    );
  }

  it('工具与提示词都暴露了订阅能力', () => {
    const names = ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name);
    expect(names).toContain('list_subscriptions');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('list_subscriptions');
    // 说明「订阅不在流水里」,否则模型会去 summarize_transactions 凑一个数出来
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('summarize_transactions');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('monthlyAmount');
  });

  it('年付/季付折算到每月,外币单独成组不折算汇率', () => {
    const payload = run({});

    expect(payload.ok).toBe(true);
    expect(payload.totalCount).toBe(5);
    expect(payload.count).toBe(5);
    // 68 + 240/12 + 300/12 = 113;15 USD 不与人民币相加
    expect(payload.monthlyByCurrency).toEqual([
      { currency: 'CNY', amount: 113 },
      { currency: 'USD', amount: 15 }
    ]);

    const byId = new Map(payload.subscriptions.map((item: { id: string }) => [item.id, item]));
    expect(byId.get('sub-cloud')).toMatchObject({ billingCycle: '每年', monthlyAmount: 20 });
    expect(byId.get('sub-netflix')).toMatchObject({
      billingCycle: '每月',
      monthlyAmount: 68,
      statusLabel: '正常',
      accountName: '招商银行卡',
      kind: '数字订阅'
    });
    expect(byId.get('sub-spotify')).toMatchObject({ currency: 'USD', statusLabel: '即将到期' });
  });

  it('已暂停的订阅不计入月成本,但仍列出来并单独报数量', () => {
    const payload = run({});

    expect(payload.pausedCount).toBe(1);
    // 季卡 300/3 = 100;算进去会是 213 —— 页面口径只为「还要扣的钱」服务,暂停的不算
    expect(payload.monthlyByCurrency).toEqual([
      { currency: 'CNY', amount: 113 },
      { currency: 'USD', amount: 15 }
    ]);
    expect(payload.subscriptions.map((item: { id: string }) => item.id)).toContain('sub-gym');
  });

  it('已到期但未暂停的订阅仍计入(只有暂停才排除,与订阅页一致)', () => {
    const payload = run({ status: 'expired' });

    expect(payload.count).toBe(1);
    expect(payload.subscriptions[0]).toMatchObject({ id: 'sub-wps', monthlyAmount: 25 });
    // 合计始终是全部未暂停订阅,不跟着筛选走
    expect(
      payload.monthlyByCurrency.find((e: { currency: string }) => e.currency === 'CNY')
    ).toEqual({
      currency: 'CNY',
      amount: 113
    });
    expect(payload.matchedMonthlyByCurrency).toEqual([{ currency: 'CNY', amount: 25 }]);
  });

  it('按关键词命中名称、服务商和备注', () => {
    expect(run({ keyword: '云盘' }).count).toBe(1);
    expect(run({ keyword: 'clouddrive' }).count).toBe(1);
    expect(run({ keyword: '去年买的' }).subscriptions[0].id).toBe('sub-wps');

    const miss = run({ keyword: '这个订不存在的' });
    expect(miss.ok).toBe(true);
    expect(miss.count).toBe(0);
    // 没查到也要把账本口径带回去,模型才能说清「账本里一共几个订阅」
    expect(miss.monthlyByCurrency).toEqual([
      { currency: 'CNY', amount: 113 },
      { currency: 'USD', amount: 15 }
    ]);
  });

  it('是只读操作:没有撤销项,也不改动订阅数据', () => {
    const { ctx } = createContext();
    const before = JSON.stringify(ctx.subscriptions);

    const result = executeAssistantToolCall(createCall('list_subscriptions', {}), ctx);

    expect(result.undo).toEqual([]);
    expect(result.views[0].kind).toBe('read');
    expect(result.views[0].undoable).toBe(false);
    expect(JSON.stringify(ctx.subscriptions)).toBe(before);
  });
});

/*
 * 新建订阅(create_subscription)。
 *
 * 校验口径照订阅页的表单抄:名称必填、金额 > 0、自定义周期必须给天数、
 * 「同名 + 同币种 + 同金额」才判重复。这几条都是页面已经在守的线,助手不能比界面更松。
 */
describe('助手新建订阅', () => {
  function create(args: Record<string, unknown>) {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(createCall('create_subscription', args), ctx);
    return { ctx, result, payload: JSON.parse(result.content) };
  }

  it('工具与提示词都暴露了新建订阅,并提醒「已经花掉的钱是账单」', () => {
    expect(ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name)).toContain(
      'create_subscription'
    );
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('create_subscription');
    // 否则模型会把「这个月 Netflix 花了 68」也记成订阅,同一个月两处口径
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('create_transactions');
  });

  it('建出来的订阅字段齐全,同一轮里立刻查得到', () => {
    const { ctx, result, payload } = create({
      name: '腾讯视频超级影视VIP',
      amount: 258,
      currency: 'cny',
      billingCycle: 'yearly',
      kind: 'membership',
      account: '招商银行卡',
      // 用远期日期是为了让状态稳定落在「正常」,不随跑测试的日期漂移
      renewalDate: '2099-12-31'
    });

    expect(payload.ok).toBe(true);
    expect(payload.subscription).toMatchObject({
      name: '腾讯视频超级影视VIP',
      currency: 'CNY',
      kind: '会员卡',
      billingCycle: '每年',
      monthlyAmount: 21.5,
      accountName: '招商银行卡',
      statusLabel: '正常',
      autoRenew: true
    });
    expect(result.views[0]).toMatchObject({ kind: 'create', undoable: true });

    // 同一轮对话内再查:新订阅必须已经在列表和月成本里(113 + 258/12 = 134.5)
    const listed = JSON.parse(
      executeAssistantToolCall(createCall('list_subscriptions', {}), ctx).content
    );
    expect(listed.count).toBe(6);
    expect(listed.monthlyByCurrency).toEqual([
      { currency: 'CNY', amount: 134.5 },
      { currency: 'USD', amount: 15 }
    ]);
    expect(listed.subscriptions.map((item: { id: string }) => item.id)).toContain(
      payload.createdId
    );
  });

  it('撤销会把这条订阅移走,并调用 store 的删除', () => {
    const { ctx, result, payload } = create({
      name: '得到会员',
      amount: 148,
      billingCycle: 'yearly'
    });

    expect(ctx.subscriptions.some((item) => item.id === payload.createdId)).toBe(true);
    result.undo[0].run();
    expect(ctx.removeSubscription).toHaveBeenCalledWith(payload.createdId);
    expect(ctx.subscriptions.some((item) => item.id === payload.createdId)).toBe(false);
  });

  it('校验不通过时什么也不写:名称、金额、自定义周期天数、日期、币种', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ amount: 30 }, '订阅名称不能为空'],
      [{ name: '某会员', amount: 0 }, '订阅金额必须是大于 0 的数字'],
      [{ name: '某会员', amount: -1 }, '订阅金额必须是大于 0 的数字'],
      [{ name: '某会员', amount: 30, billingCycle: 'custom' }, '必须同时给出大于 0 的天数'],
      [{ name: '某会员', amount: 30, renewalDate: '12/20/2026' }, 'YYYY-MM-DD'],
      [{ name: '某会员', amount: 30, expireDate: '2026-02-31' }, '日期不存在'],
      [{ name: '某会员', amount: 30, currency: '人民币' }, '三位字母代码']
    ];

    cases.forEach(([args, expected]) => {
      const { ctx, payload } = create(args);
      expect(payload.ok).toBe(false);
      expect(payload.error).toContain(expected);
      // 失败必须是「什么都没发生」:订阅数量还是夹具那 5 条
      expect(ctx.subscriptions).toHaveLength(5);
    });
  });

  it('同名 + 同币种 + 同金额的订阅会被拒绝,不重复建两条', () => {
    const { ctx, payload } = create({ name: 'Netflix 高级会员', amount: 68, currency: 'CNY' });

    expect(payload.ok).toBe(false);
    expect(payload.error).toContain('已存在同名同币种同金额的订阅');
    expect(ctx.subscriptions).toHaveLength(5);

    // 涨价了就是合法的新记录(同名同币种但金额不同)
    const raised = create({ name: 'Netflix 高级会员', amount: 78, currency: 'CNY' });
    expect(raised.payload.ok).toBe(true);
  });

  it('扣费账户写错时先失败,别把订阅挂到查无此账户上', () => {
    const { ctx, payload } = create({ name: '某会员', amount: 30, account: '不存在的银行卡' });

    expect(payload.ok).toBe(false);
    expect(payload.error).toContain('list_accounts');
    expect(ctx.subscriptions).toHaveLength(5);
  });
});

/*
 * 生成订阅支出(generate_subscription_charge)。
 *
 * 这是助手第一个**复合写**:store 里同时插流水、推进订阅续费日。所以除了「记上了」,
 * 还钉住「同一轮里后面的查询和汇总看得到」「撤销能把两件事都退回去」。
 */
describe('助手生成订阅支出', () => {
  function generate(args: Record<string, unknown>) {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(createCall('generate_subscription_charge', args), ctx);
    return { ctx, result, payload: JSON.parse(result.content) };
  }

  it('工具与提示词都暴露了生成订阅支出', () => {
    expect(ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name)).toContain(
      'generate_subscription_charge'
    );
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('generate_subscription_charge');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('duplicated');
  });

  it('按名称定位:记出一笔支出并推进续费日,同一轮里两处都看得到', () => {
    const { ctx, result, payload } = generate({ name: 'Netflix 高级会员' });

    expect(payload.ok).toBe(true);
    expect(payload.duplicated).toBe(false);
    expect(payload.subscription).toMatchObject({ renewalDate: '2027-01-08', monthlyAmount: 68 });
    expect(result.views[0]).toMatchObject({ kind: 'create', undoable: true });

    // 同一轮里再查订阅:要看到推进后的续费日,而不是本轮开头的工作副本
    const listed = JSON.parse(
      executeAssistantToolCall(createCall('list_subscriptions', {}), ctx).content
    );
    expect(
      listed.subscriptions.find((item: { id: string }) => item.id === 'sub-netflix').renewalDate
    ).toBe('2027-01-08');

    // 同一轮里再汇总:新记的 68 必须算进来(夹具原有 28 支出)
    const summary = JSON.parse(
      executeAssistantToolCall(createCall('summarize_transactions', {}), ctx).content
    );
    expect(summary.expenseTotal).toBe(96);
  });

  it('撤销把流水删掉、续费日退回上一期', () => {
    const { ctx, result } = generate({ name: 'Netflix 高级会员' });

    result.undo[0].run();

    expect(ctx.removeTransaction).toHaveBeenCalledWith('tx-charge-sub-netflix');
    expect(ctx.transactions.some((item) => item.id === 'tx-charge-sub-netflix')).toBe(false);
    expect(ctx.subscriptions.find((item) => item.id === 'sub-netflix')?.renewalDate).toBe(
      '2026-12-08'
    );
  });

  it('同一天第二次不重复记账,并说明那笔已经存在', () => {
    const { ctx } = createContext();
    const args = { name: 'Netflix 高级会员' };
    executeAssistantToolCall(createCall('generate_subscription_charge', args), ctx);
    const second = executeAssistantToolCall(createCall('generate_subscription_charge', args), ctx);

    const payload = JSON.parse(second.content);
    expect(payload.ok).toBe(true);
    expect(payload.duplicated).toBe(true);
    expect(payload.message).toContain('没有重复记账');
    // 没有新写一笔,所以没有可撤销的东西
    expect(second.undo).toEqual([]);
    expect(ctx.transactions.filter((item) => item.id === 'tx-charge-sub-netflix')).toHaveLength(1);
  });

  it('找不到或找到多条时先失败,不猜着记', () => {
    const missing = generate({ name: '不存在的订阅' });
    expect(missing.payload.ok).toBe(false);
    expect(missing.payload.error).toContain('未找到订阅');
    expect(missing.ctx.transactions).toHaveLength(1);

    // 「会员」同时命中 Netflix 高级会员 与 WPS 会员,不许猜
    const ambiguous = generate({ name: '会员' });
    expect(ambiguous.payload.ok).toBe(false);
    expect(ambiguous.payload.error).toContain('多个匹配订阅');
    expect(ambiguous.payload.candidates.length).toBeGreaterThan(1);
  });

  it('没给名称也没给 id 时说清先查哪一步', () => {
    const { payload } = generate({});
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain('list_subscriptions');
  });
});

/*
 * 工具清单与系统提示词必须一一对得上。
 *
 * 这个测试是给「下一个人」写的:往 ASSISTANT_AGENT_TOOLS 里加工具很容易,
 * 忘了在提示词里说清「什么时候用它、别用它做什么」却很难被发现 —— 模型只会
 * 在一半情况下想起来用。反过来,提示词里提了一个不存在的工具名更糟:
 * 模型会去调一个不存在的函数,用户看到的是「助手好像傻了」。
 */
describe('工具与系统提示词一一对应', () => {
  const toolNames = ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name);

  it('能力自述要覆盖每一类数据,否则模型自己都答不上「你能做什么」', () => {
    const capabilityLine = ASSISTANT_AGENT_INSTRUCTIONS.split('\n')[0];
    ['账户', '分类', '订阅', '预算', '回收站'].forEach((domain) => {
      expect(capabilityLine).toContain(domain);
    });
  });

  it('不会再把订阅说成「只能查」', () => {
    /*
     * 规则 14 原本写着「订阅只能查」,那是只读订阅时留下的;后来加了
     * create_subscription / update_subscription / generate_subscription_charge,
     * 这句话会让模型把「帮我把它记成订阅」答成「我只能查询」。
     */
    expect(ASSISTANT_AGENT_INSTRUCTIONS).not.toContain('订阅只能查');
  });

  it('每个工具都在提示词里有对应规则', () => {
    const missing = toolNames.filter((name) => !ASSISTANT_AGENT_INSTRUCTIONS.includes(name));
    expect(missing).toEqual([]);
  });

  it('提示词里提到的工具名都真实存在', () => {
    const mentioned = new Set(ASSISTANT_AGENT_INSTRUCTIONS.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []);
    const unknown = [...mentioned].filter((name) => !toolNames.includes(name));
    expect(unknown).toEqual([]);
  });

  it('工具名不重复,且每个都带 description 和 object 入参', () => {
    expect(new Set(toolNames).size).toBe(toolNames.length);
    ASSISTANT_AGENT_TOOLS.forEach((tool) => {
      expect(tool.function.description?.trim().length ?? 0).toBeGreaterThan(0);
      expect(tool.function.parameters).toMatchObject({ type: 'object' });
    });
  });
});

/*
 * 修改订阅(update_subscription)。
 *
 * 这里最容易写错的是「全量覆盖」:store 的 updateSubscription 不是 patch,
 * 少合并一个字段就等于把用户没提过的东西清空。所以测试专门盯着「没说的字段保持不变」。
 */
describe('助手修改订阅', () => {
  function update(args: Record<string, unknown>) {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(createCall('update_subscription', args), ctx);
    return { ctx, result, payload: JSON.parse(result.content) };
  }

  it('工具与提示词都暴露了修改订阅', () => {
    expect(ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name)).toContain(
      'update_subscription'
    );
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('update_subscription');
  });

  it('只改说到的字段:改金额时周期、币种、服务商、续费日、扣费账户都不动', () => {
    const { result, payload } = update({
      name: '云盘年费',
      amount: 300,
      note: '涨价了'
    });

    expect(payload.ok).toBe(true);
    expect(payload.changes.join('|')).toContain('金额 → 300.00');
    expect(payload.subscription).toMatchObject({
      name: '云盘年费',
      amount: 300,
      // 年付 300 折合每月 25,周期没被顺手改掉
      monthlyAmount: 25,
      billingCycle: '每年',
      currency: 'CNY',
      provider: 'CloudDrive',
      kind: '数字订阅',
      renewalDate: '2026-12-01',
      note: '涨价了'
    });
    expect(result.views[0]).toMatchObject({ kind: 'update', undoable: true });
  });

  it('暂停与恢复:暂停是写死的状态,恢复要按日期重新算', () => {
    const paused = update({ id: 'sub-netflix', status: 'paused' });
    expect(paused.payload.subscription).toMatchObject({ status: 'paused', statusLabel: '已暂停' });

    const resumed = update({ id: 'sub-gym', status: 'active' });
    // 不能停在 paused:恢复后由日期决定是正常/即将到期/已到期
    expect(resumed.payload.subscription.status).not.toBe('paused');
  });

  it('自定义周期必须连着给天数,给了就把月成本算对', () => {
    const missingDays = update({ id: 'sub-netflix', billingCycle: 'custom' });
    expect(missingDays.payload.ok).toBe(false);
    expect(missingDays.payload.error).toContain('天数');

    const withDays = update({ id: 'sub-netflix', billingCycle: 'custom', customCycleDays: 45 });
    expect(withDays.payload.ok).toBe(true);
    // 68 / 45 天 × 30 ≈ 45.33
    expect(withDays.payload.subscription.monthlyAmount).toBeCloseTo(45.33, 2);
  });

  it('空字符串表示清空,而不是「没传这个字段」', () => {
    const { payload } = update({
      name: '云盘年费',
      renewalDate: '',
      provider: '',
      account: ''
    });

    expect(payload.ok).toBe(true);
    expect(payload.subscription).toMatchObject({ renewalDate: null, provider: null });
    expect(payload.changes.join('|')).toContain('下次扣费日已清空');
  });

  it('不能手写「已到期/即将到期」这类算出来的状态', () => {
    const { payload } = update({ id: 'sub-netflix', status: 'expired' });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain('由系统按日期计算');
  });

  it('没说改什么、或改完会撞成重复的两条,都先失败', () => {
    const nothing = update({ id: 'sub-netflix' });
    expect(nothing.payload.ok).toBe(false);
    expect(nothing.payload.error).toContain('没有说要改哪个字段');

    // 把云盘年费改成「Netflix 高级会员 + 68 CNY」会与已有那条完全一样
    const clashing = update({ id: 'sub-cloud', newName: 'Netflix 高级会员', amount: 68 });
    expect(clashing.payload.ok).toBe(false);
    expect(clashing.payload.error).toContain('同名同币种同金额');
  });

  it('撤销把这一行退回修改前', () => {
    const { ctx, result, payload } = update({ id: 'sub-cloud', amount: 300 });

    expect(ctx.subscriptions.find((item) => item.id === 'sub-cloud')?.amount).toBe(300);
    result.undo[0].run();
    expect(ctx.updateSubscription).toHaveBeenLastCalledWith(
      'sub-cloud',
      expect.objectContaining({ amount: 240, billingCycle: 'yearly' })
    );
    expect(ctx.subscriptions.find((item) => item.id === 'sub-cloud')?.amount).toBe(240);
    expect(payload.ok).toBe(true);
  });

  it('账户写错时先失败,不会把订阅挂到查无此账户上', () => {
    const { payload } = update({ id: 'sub-cloud', account: '不存在的卡' });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain('list_accounts');
  });
});

/*
 * 预算执行情况(get_budget_status)。
 *
 * 预算是最容易被「聪明的助手」编出来的东西:用户问「我还能花多少」,模型完全可以
 * 拿收入乘个比例就给个数。所以这里钉的是「数只能来自已确认的方案」——
 * 没设置就如实说做不了。
 */
describe('助手查预算', () => {
  function budget(args: Record<string, unknown> = {}) {
    const { ctx } = createContext();
    const result = executeAssistantToolCall(createCall('get_budget_status', args), ctx);
    return { ctx, result, payload: JSON.parse(result.content) };
  }

  it('工具与提示词都暴露了预算查询,并禁止自己推算', () => {
    expect(ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name)).toContain('get_budget_status');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('get_budget_status');
    // 必须出现「智能预算」这个唯一来源,否则模型会拿收入自己乘
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('智能预算');
  });

  it('按已确认方案报数:预算、已用、还能花、分类用量', () => {
    const { result, payload } = budget({ month: '2026-11' });

    expect(payload.ok).toBe(true);
    expect(payload.monthKey).toBe('2026-11');
    /*
     * 总预算等于方案里的 flexibleBudget(6000),不是夹具那三个分类的 3400:
     * 与页面一样先跑 syncRecommendationWithExpenseCategories —— 它把同一笔总预算
     * 按**账本现有分类**重新分配(所以上面那三个分类名只是摆设,金额会被重算)。
     * 这里钉的正是「数来自方案」:不管怎么分配,总额还是方案那一笔。
     */
    expect(payload.totalBudget).toBe(6000);
    expect(
      payload.categories.reduce(
        (sum: number, row: { budgetAmount: number }) => sum + row.budgetAmount,
        0
      )
    ).toBe(6000);
    expect(payload.totalSpent).toBe(28);
    expect(payload.remainingAmount).toBe(5972);
    expect(payload.executionPercent).toBe(0.5);
    expect(payload.overspentCount).toBe(0);
    expect(payload.categories[0]).toMatchObject({
      category: '餐饮',
      spentAmount: 28,
      overspent: false
    });
    expect(result.views[0]).toMatchObject({ kind: 'read', undoable: false });
  });

  it('没做过预算设置就如实说做不了,不自己编一个预算', () => {
    const { ctx } = createContext();
    ctx.budgetRecommendation = null;

    const payload = JSON.parse(
      executeAssistantToolCall(createCall('get_budget_status', {}), ctx).content
    );

    expect(payload.ok).toBe(false);
    expect(payload.error).toContain('智能预算');
  });

  it('未来的月份标出来,不当成已经走完的月份', () => {
    const { payload } = budget({ month: '2099-12' });

    expect(payload.ok).toBe(true);
    expect(payload.totalSpent).toBe(0);
    expect(payload.pacing).toMatchObject({ isFutureMonth: true, daysRemaining: 31 });
  });

  it('月份格式不对时先失败,而不是猜成这个月', () => {
    const { payload } = budget({ month: '2026/11' });

    expect(payload.ok).toBe(false);
    expect(payload.error).toContain('YYYY-MM');
  });
});

/*
 * 预算健康度:分数必须来自页面那份算法,而且必须带着扣分项。
 *
 * 只报一个「75 分」对用户没有用 —— 他不知道该改什么;带上「收支平衡扣了 25 分」才知道
 * 这个月根本没记收入。
 */
describe('助手报预算健康度', () => {
  function health(month = '2026-11') {
    const { ctx } = createContext();
    const payload = JSON.parse(
      executeAssistantToolCall(createCall('get_budget_status', { month }), ctx).content
    );
    return payload.health;
  }

  it('分数与扣分项来自智能预算同一套算法', () => {
    const result = health();

    // 本月记了 28 元支出、没有收入进账 → 收支平衡扣满 25 分;超支与节奏都不扣
    expect(result).toMatchObject({ score: 75, level: 'good', levelLabel: '状态良好' });
    expect(result.factors).toHaveLength(3);

    const balance = result.factors.find((item: { label: string }) => item.label === '收支平衡');
    expect(balance.penalty).toBe(25);
    expect(balance.detail).toContain('收入');
  });

  it('提示词要求连扣分项一起说,不许只甩一个分数', () => {
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('health.score');
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('扣分');
  });
});

/*
 * 找回删掉的订阅。
 *
 * 与账户/分类/账单的找回同一条规则:只在回收站里找,不按名字在在用列表里猜。
 * 另外月成本必须只算在用的 —— 否则「删掉」这个动作等于无效。
 */
describe('助手找回订阅', () => {
  function context() {
    return createContext();
  }

  function listOn(
    ctx: ReturnType<typeof createContext>['ctx'],
    args: Record<string, unknown> = {}
  ) {
    return JSON.parse(
      executeAssistantToolCall(createCall('list_subscriptions', args), ctx).content
    );
  }

  it('默认查不到回收站里的订阅,includeTrashed 才查得到,而且不计入月成本', () => {
    const { ctx } = context();

    const activeOnly = listOn(ctx);
    expect(activeOnly.count).toBe(5);
    expect(activeOnly.subscriptions.map((item: { id: string }) => item.id)).not.toContain(
      'sub-deleted'
    );

    const withTrashed = listOn(ctx, { includeTrashed: true });
    expect(withTrashed.trashedCount).toBe(1);
    // 总数/暂停数只算在用的,不把回收站里的混进来
    expect(withTrashed.totalCount).toBe(5);
    expect(withTrashed.pausedCount).toBe(1);
    const deleted = withTrashed.subscriptions.find(
      (item: { id: string }) => item.id === 'sub-deleted'
    );
    expect(deleted).toMatchObject({ trashed: true, name: '已删除的视频会员' });
    // 月成本还是只算在用的:68 + 240/12 + 300/12 = 113,25 元的已删订阅不算
    expect(withTrashed.monthlyByCurrency).toEqual([
      { currency: 'CNY', amount: 113 },
      { currency: 'USD', amount: 15 }
    ]);
  });

  it('恢复后回到在用列表并重新计入月成本,撤销再放回回收站', () => {
    const { ctx } = context();

    const result = executeAssistantToolCall(
      createCall('restore_subscription', { id: 'sub-deleted' }),
      ctx
    );
    const payload = JSON.parse(result.content);
    expect(payload.ok).toBe(true);
    expect(payload.subscription).toMatchObject({ name: '已删除的视频会员', trashed: false });
    expect(result.views[0]).toMatchObject({ kind: 'update', undoable: true });

    // 同一轮里再查:它已经在用,月成本重新算上 25 → 138
    const listed = listOn(ctx);
    expect(listed.totalCount).toBe(6);
    expect(listed.monthlyByCurrency).toEqual([
      { currency: 'CNY', amount: 138 },
      { currency: 'USD', amount: 15 }
    ]);

    result.undo[0].run();
    expect(ctx.restoreSubscription).toHaveBeenCalledWith('sub-deleted');
    expect(ctx.subscriptions.some((item) => item.id === 'sub-deleted')).toBe(false);
    expect(ctx.trashedSubscriptions.some((item) => item.id === 'sub-deleted')).toBe(true);
  });

  it('不在回收站里的 id 说清下一步,而不是去在用列表里猜', () => {
    const { ctx } = context();

    const missing = JSON.parse(
      executeAssistantToolCall(createCall('restore_subscription', { id: 'sub-not-exist' }), ctx)
        .content
    );
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('includeTrashed=true');

    // 在用的订阅 id 也不能被当成回收站条目「恢复」
    const active = JSON.parse(
      executeAssistantToolCall(createCall('restore_subscription', { id: 'sub-netflix' }), ctx)
        .content
    );
    expect(active.ok).toBe(false);
  });
});

/*
 * 找重复记账(find_duplicate_transactions)。
 *
 * 关键是**口径**:它必须和交易页「检查重复账单」用同一份规则
 * (features/transactions/model/duplicateGroups.ts)。助手说「没有重复」、
 * 页面却列出三组,用户不知道该信谁 —— 所以这里也顺手断言了「只读」:
 * 删哪一笔是用户的价值判断,助手只能把候选摆清楚。
 */
describe('助手找重复记账', () => {
  function duplicateRows() {
    return [
      {
        id: 'dup-late',
        type: 'expense' as const,
        categoryId: 'cat-food',
        accountId: 'acc-card',
        amount: 68,
        date: '2026-11-20',
        note: 'Netflix',
        tags: [],
        status: 'completed' as const,
        orderNo: 'ORDER-9'
      },
      {
        id: 'dup-early',
        type: 'expense' as const,
        categoryId: 'cat-food',
        accountId: 'acc-card',
        amount: 68,
        date: '2026-11-18',
        note: 'Netflix',
        tags: [],
        status: 'completed' as const,
        orderNo: 'ORDER-9'
      }
    ];
  }

  it('工具与提示词都暴露了它', () => {
    expect(ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name)).toContain(
      'find_duplicate_transactions'
    );
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('find_duplicate_transactions');
    // 提示词里必须写清「只报告,删除要用户确认」,否则模型可能直接批量删
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('delete_transaction');
  });

  it('按订单号找出一组重复,并且一行都不改', () => {
    const { ctx } = createContext();
    ctx.transactions.push(...duplicateRows());
    const before = JSON.stringify(ctx.transactions);

    const result = executeAssistantToolCall(createCall('find_duplicate_transactions', {}), ctx);
    const payload = JSON.parse(result.content);

    expect(payload).toMatchObject({ ok: true, groupCount: 1, duplicateCount: 2 });
    expect(payload.groups[0]).toMatchObject({ index: 1, count: 2, reason: '订单号相同' });
    // 组内按日期从早到晚,模型才能一眼说清「保留哪一笔」
    expect(payload.groups[0].transactions.map((item: { id: string }) => item.id)).toEqual([
      'dup-early',
      'dup-late'
    ]);
    expect(result.undo).toEqual([]);
    expect(result.views[0]).toMatchObject({ kind: 'read', undoable: false });
    expect(JSON.stringify(ctx.transactions)).toBe(before);
  });

  it('没有重复时如实说没有,不硬凑一组', () => {
    const { ctx } = createContext();

    const payload = JSON.parse(
      executeAssistantToolCall(createCall('find_duplicate_transactions', {}), ctx).content
    );

    expect(payload).toMatchObject({ ok: true, groupCount: 0, duplicateCount: 0, groups: [] });
  });

  it('includeTrashed 才把回收站里的那笔算进来', () => {
    const { ctx } = createContext();
    const [late] = duplicateRows();
    ctx.transactions.push(late);
    ctx.trashedTransactions.push({ ...duplicateRows()[1], trashedAt: '2026-11-21T00:00:00.000Z' });

    const withoutTrashed = JSON.parse(
      executeAssistantToolCall(createCall('find_duplicate_transactions', {}), ctx).content
    );
    expect(withoutTrashed.groupCount).toBe(0);

    const withTrashed = JSON.parse(
      executeAssistantToolCall(
        createCall('find_duplicate_transactions', { includeTrashed: true }),
        ctx
      ).content
    );
    expect(withTrashed).toMatchObject({ groupCount: 1, duplicateCount: 2 });
  });
});

/*
 * 找「像订阅但还没登记」的支出(find_subscription_candidates)。
 *
 * 它的价值全在两条复用:判断「像不像订阅」用账单预览卡那套关键词规则,
 * 判断「登没登记」用订阅去重的名称归一。规则一旦分叉,用户会看到
 * 「预览卡说可加入订阅管理,助手却说没有」。
 */
describe('助手找没登记的订阅', () => {
  function monthsAgoKey(months: number) {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth() - months, 15);
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function expense(id: string, note: string, monthsAgo: number, amount = 68) {
    return {
      id,
      type: 'expense' as const,
      categoryId: 'cat-food',
      accountId: 'acc-card',
      amount,
      date: monthsAgoKey(monthsAgo),
      note,
      tags: [],
      status: 'completed' as const
    };
  }

  it('工具与提示词都暴露了它', () => {
    expect(ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name)).toContain(
      'find_subscription_candidates'
    );
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('find_subscription_candidates');
    // 提示词要写清「只报告,加不加由用户决定」
    expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('create_subscription');
  });

  it('按备注聚合:出现几次、大概每月多少', () => {
    const { ctx } = createContext();
    ctx.transactions.push(
      expense('sub-1', '某某视频会员', 0),
      expense('sub-2', '某某视频会员', 1),
      expense('sub-3', '某某视频会员', 2, 78)
    );

    const payload = JSON.parse(
      executeAssistantToolCall(createCall('find_subscription_candidates', {}), ctx).content
    );

    expect(payload).toMatchObject({ ok: true, candidateCount: 1, untrackedCount: 1 });
    expect(payload.candidates[0]).toMatchObject({
      name: '某某视频会员',
      occurrences: 3,
      alreadyTracked: false,
      existingSubscriptionId: null
    });
    // 三次分别 68 / 68 / 78,平均取两位小数
    expect(payload.candidates[0].averageAmount).toBeCloseTo(71.33, 2);
    expect(payload.candidates[0].lastDate).toBe(monthsAgoKey(0));
  });

  it('订阅管理里已经有同名的,就标成已登记(不再劝用户重复加)', () => {
    const { ctx } = createContext();
    // 夹具里已有「Netflix 高级会员」,这里的备注是「Netflix」
    ctx.transactions.push(expense('nf-1', 'Netflix', 0), expense('nf-2', 'Netflix', 1));

    const payload = JSON.parse(
      executeAssistantToolCall(createCall('find_subscription_candidates', {}), ctx).content
    );

    expect(payload.untrackedCount).toBe(0);
    expect(payload.candidates[0]).toMatchObject({
      name: 'Netflix',
      alreadyTracked: true,
      existingSubscriptionId: 'sub-netflix'
    });
  });

  it('一次性消费不算候选(关键词规则由预览卡那套决定)', () => {
    const { ctx } = createContext();
    ctx.transactions.push(expense('one-off', '买了一台显示器', 0, 1299));

    const payload = JSON.parse(
      executeAssistantToolCall(createCall('find_subscription_candidates', {}), ctx).content
    );

    expect(payload.candidateCount).toBe(0);
  });

  it('months 收窄时间窗,窗口外的不再算', () => {
    const { ctx } = createContext();
    ctx.transactions.push(
      expense('v-1', '某某视频会员', 0),
      expense('v-2', '某某视频会员', 1),
      expense('v-3', '某某视频会员', 5)
    );

    const defaultWindow = JSON.parse(
      executeAssistantToolCall(createCall('find_subscription_candidates', {}), ctx).content
    );
    expect(defaultWindow.candidates[0].occurrences).toBe(3);

    const narrow = JSON.parse(
      executeAssistantToolCall(createCall('find_subscription_candidates', { months: 2 }), ctx)
        .content
    );
    expect(narrow).toMatchObject({ months: 2 });
    expect(narrow.candidates[0].occurrences).toBe(2);
  });

  /*
   * 余额变动(list_balance_changes)。
   *
   * 这一层是「账户余额与账单流水之间」的记录:手动调整、退款回补都在这里,
   * 而账单流水里看不到。助手原先只有前两者,于是「余额怎么少了 500」这种问题
   * 一旦涉及手动调整就答不出来 —— 用户只能自己去翻余额变动页。
   */
  describe('助手查余额变动', () => {
    function changes(args: Record<string, unknown> = {}) {
      const { ctx } = createContext();
      return JSON.parse(
        executeAssistantToolCall(createCall('list_balance_changes', args), ctx).content
      );
    }

    it('工具与提示词都暴露了它,并点明「手动调整不在流水里」', () => {
      expect(ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name)).toContain(
        'list_balance_changes'
      );
      expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('list_balance_changes');
      expect(ASSISTANT_AGENT_INSTRUCTIONS).toContain('手动调整');
    });

    it('按时间倒序返回,并给出净变化与中文类型', () => {
      const payload = changes();

      expect(payload).toMatchObject({ ok: true, count: 2, netChange: -528 });
      expect(payload.entries[0]).toMatchObject({
        id: 'bc-2',
        account: '招商银行卡',
        type: 'manual-adjustment',
        typeLabel: '手动调整',
        amount: -500,
        beforeBalance: 5500,
        afterBalance: 5000,
        date: '2026-11-20'
      });
      expect(payload.entries[1]).toMatchObject({ typeLabel: '支出扣减' });
    });

    it('可以只看手动调整(这是账单流水答不了的那一类)', () => {
      const payload = changes({ type: 'manual-adjustment' });

      expect(payload.count).toBe(1);
      expect(payload.entries[0].id).toBe('bc-2');
      expect(payload.netChange).toBe(-500);
    });

    it('账户名写错时先失败,不静默返回全部', () => {
      const payload = changes({ account: '不存在的卡' });

      expect(payload.ok).toBe(false);
      expect(payload.error).toContain('list_accounts');
    });

    it('是只读操作:没有撤销项', () => {
      const { ctx } = createContext();
      const before = JSON.stringify(ctx.balanceChangeEntries);

      const result = executeAssistantToolCall(createCall('list_balance_changes', {}), ctx);

      expect(result.undo).toEqual([]);
      expect(result.views[0]).toMatchObject({ kind: 'read', undoable: false });
      expect(JSON.stringify(ctx.balanceChangeEntries)).toBe(before);
    });
  });

  /*
   * 可选数字参数的默认值。
   *
   * `toNumber(undefined)` 返回 **0** 而不是 null(`Number('') === 0`),于是
   * `toNumber(args.limit) ?? 10` 这种写法里默认值**永远不生效** —— 不传 limit 就被当成
   * limit=1。这个坑在本文件里实际咬过两次:订阅候选的时间窗变成 1 个月、
   * 余额变动的 limit 变成 1 条;修的时候还发现 list_accounts 与 query_transactions
   * 也中了同一招(助手列账户只看得到 1 个、查账单只拿到 1 条)。
   *
   * 所以这里直接用「不传参数时的条数」把它钉住。
   */
  describe('可选数字参数的默认值', () => {
    it('list_accounts 不传 limit 时返回全部账户,而不是 1 个', () => {
      const { ctx } = createContext();

      const payload = JSON.parse(
        executeAssistantToolCall(createCall('list_accounts', {}), ctx).content
      );

      expect(payload.accounts).toHaveLength(2);
    });

    it('query_transactions 不传 limit 时返回 10 条,而不是 1 条', () => {
      const { ctx } = createContext();
      for (let index = 0; index < 12; index += 1) {
        ctx.transactions.push({
          id: `extra-${index}`,
          type: 'expense',
          categoryId: 'cat-food',
          accountId: 'acc-card',
          amount: 10 + index,
          date: `2026-11-${String(index + 1).padStart(2, '0')}`,
          note: `第 ${index} 笔`,
          tags: [],
          status: 'completed'
        });
      }

      const payload = JSON.parse(
        executeAssistantToolCall(createCall('query_transactions', {}), ctx).content
      );

      expect(payload.count).toBe(10);
    });

    it('list_balance_changes 不传 limit 时返回 20 条,并标出被截断', () => {
      const { ctx } = createContext();
      ctx.balanceChangeEntries.length = 0;
      for (let index = 0; index < 25; index += 1) {
        ctx.balanceChangeEntries.push({
          id: `bc-extra-${index}`,
          accountId: 'acc-card',
          type: 'manual-adjustment',
          amount: -1,
          beforeBalance: 100,
          afterBalance: 99,
          createdAt: `2026-11-${String((index % 28) + 1).padStart(2, '0')}T00:00:00.000Z`
        });
      }

      const payload = JSON.parse(
        executeAssistantToolCall(createCall('list_balance_changes', {}), ctx).content
      );

      expect(payload.count).toBe(25);
      expect(payload.entries).toHaveLength(20);
      expect(payload.truncated).toBe(true);
    });
  });

  /*
   * 全工具冒烟:26 个工具在**不传参数**时都不能崩。
   *
   * 为什么值得一条:工具面已经长到 26 个,而每个工具都会读上下文里的一堆字段 ——
   * 少判一个空值就是「助手用着用着报错」。这条测试用一份真实形状的夹具把所有工具
   * 各调一次,只要求:不抛异常、返回合法 JSON、带 boolean 的 ok。
   *
   * 另外把**只读工具**挑出来要求 ok: true:不开源数据、不该缺参数,所以它们必须能直接用。
   * 写入类工具（create_/update_/delete_/restore_…）缺参数时返回 ok:false 是**预期**行为
   * —— 它们要的是「先问一句」,不是崩掉。
   */
  describe('全工具冒烟', () => {
    const READ_TOOL_PREFIXES = ['list_', 'query_', 'summarize_', 'find_', 'get_'];

    it('每个工具都不抛异常,并返回带 ok 的 JSON', () => {
      const { ctx } = createContext();

      ASSISTANT_AGENT_TOOLS.forEach((tool) => {
        const name = tool.function.name;
        let content = '';
        expect(() => {
          content = executeAssistantToolCall(createCall(name, {}), ctx).content;
        }, `${name} 不该抛异常`).not.toThrow();
        expect(() => JSON.parse(content), `${name} 的返回必须是合法 JSON`).not.toThrow();
        expect(typeof JSON.parse(content).ok, `${name} 必须回 ok`).toBe('boolean');
      });
    });

    it('只读工具在真实形状的账本上必须成功(不缺参数、不该失败)', () => {
      const { ctx } = createContext();
      const readTools = ASSISTANT_AGENT_TOOLS.map((tool) => tool.function.name).filter((name) =>
        READ_TOOL_PREFIXES.some((prefix) => name.startsWith(prefix))
      );
      expect(readTools.length).toBeGreaterThan(8);

      const failures = readTools.filter((name) => {
        const payload = JSON.parse(executeAssistantToolCall(createCall(name, {}), ctx).content);
        return payload.ok !== true;
      });

      expect(failures).toEqual([]);
    });
  });
});
