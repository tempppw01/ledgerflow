/**
 * 共享账务内核:账户排序、余额重算、复式分录投影与账本审计。
 *
 * 目标是把「钱从哪里来、到哪里去」收敛成一份纯函数实现:
 *   · 账户余额仍由 `computeAccountBalances` 统一计算,store 不再自己维护一份;
 *   · `buildLedgerJournals` 把每条计入余额的交易投影成一张借贷平衡的复式分录;
 *   · `auditLedger` 检查重复、孤儿退款、超额退款、未知账户与余额漂移。
 *
 * 这里不读写数据库、不依赖浏览器 API,前端、Node 脚本和后续导出器都可以复用。
 */

import type { Account } from '../../entities/account/types';
import type { Category } from '../../entities/category/types';
import type {
  TransactionItem,
  TransactionSource,
  TransactionType
} from '../../entities/transaction/types';
import { roundMoney } from './money';
import {
  getSignedAmount,
  isCountableTransaction,
  isTransactionRefundLike
} from './transactionMetrics';

export type LedgerAccountKind = 'asset' | TransactionType;
export type LedgerPostingDirection = 'debit' | 'credit';

export interface LedgerPosting {
  /** 稳定的逻辑科目键,例如 `asset:acc-cash`、`expense:cat-food`。 */
  account: string;
  kind: LedgerAccountKind;
  accountId?: string;
  categoryId?: string;
  direction: LedgerPostingDirection;
  /** 非负金额,单位为分;同一分录内借方合计必须等于贷方合计。 */
  amountMinor: number;
  /** 非负金额,单位为元(保留两位小数)。 */
  amount: number;
}

export interface LedgerJournal {
  id: string;
  transactionId: string;
  date: string;
  type: TransactionType;
  status?: TransactionItem['status'];
  adjustmentKind?: TransactionItem['adjustmentKind'];
  note: string;
  source?: TransactionSource;
  postings: [LedgerPosting, LedgerPosting];
}

export type LedgerIssueCode =
  | 'EMPTY_ACCOUNT_ID'
  | 'DUPLICATE_ACCOUNT_ID'
  | 'INVALID_AMOUNT'
  | 'DUPLICATE_TRANSACTION_ID'
  | 'UNKNOWN_ACCOUNT'
  | 'UNKNOWN_CATEGORY'
  | 'UNBALANCED_JOURNAL'
  | 'ORPHAN_REFUND'
  | 'REFUND_OF_REFUND'
  | 'UNLINKED_REFUND'
  | 'OVER_REFUNDED'
  | 'ACCOUNT_BALANCE_MISMATCH'
  | 'LEDGER_BALANCE_DRIFT';

export interface LedgerIssue {
  code: LedgerIssueCode;
  severity: 'error' | 'warning';
  message: string;
  transactionId?: string;
  accountId?: string;
  categoryId?: string;
}

export interface LedgerAuditReport {
  ok: boolean;
  transactionCount: number;
  skippedTransactionCount: number;
  journalCount: number;
  postingCount: number;
  errorCount: number;
  warningCount: number;
  issues: LedgerIssue[];
  totals: {
    debitMinor: number;
    creditMinor: number;
  };
  /** 按账户 id 重算后的期末余额(元)。 */
  accountBalances: Record<string, number>;
}

export interface LedgerAuditInput {
  accounts: Account[];
  transactions: TransactionItem[];
  /** 传入时额外检查交易引用的分类是否存在。 */
  categories?: Category[];
}

/**
 * 账户排序与字段归一化。
 *
 * 注意:`balance` 这里先保留传入值,`computeAccountBalances` 才会按流水重算;
 * 这样调用方可以先排序/去重,再用审计对比「传入余额」与「重算余额」。
 */
export function normalizeAccountOrder(accounts: Account[]): Account[] {
  const uniqueIds = new Set<string>();
  const ordered = [...accounts]
    .map((item, index) => {
      const safeId = String(item.id || '').trim();
      if (!safeId || uniqueIds.has(safeId)) {
        return null;
      }
      uniqueIds.add(safeId);
      const sortOrder = Number(item.sortOrder);
      return {
        ...item,
        initialBalance: roundMoney(Number(item.initialBalance ?? 0)),
        balance: roundMoney(Number(item.balance ?? item.initialBalance ?? 0)),
        sortOrder: Number.isFinite(sortOrder) && sortOrder > 0 ? sortOrder : index + 1
      } as Account;
    })
    .filter(Boolean) as Account[];

  return ordered
    .sort((a, b) => {
      const orderDiff =
        Number(a.sortOrder ?? Number.MAX_SAFE_INTEGER) -
        Number(b.sortOrder ?? Number.MAX_SAFE_INTEGER);
      if (orderDiff !== 0) {
        return orderDiff;
      }
      return a.name.localeCompare(b.name, 'zh-CN');
    })
    .map((item, index) => ({
      ...item,
      sortOrder: index + 1
    }));
}

/**
 * 按流水重算账户余额(单趟累加,O(流水 + 账户))。
 *
 * 语义与重构前完全一致:只统计未删除、状态影响余额且账户存在的流水;
 * 同一账户内先求和再取整;结果统一走 `roundMoney`(四舍五入到分,负数远离零)。
 */
export function computeAccountBalances(
  accounts: Account[],
  transactions: TransactionItem[]
): Account[] {
  const normalizedAccounts = normalizeAccountOrder(accounts);
  const accountIds = new Set(normalizedAccounts.map((item) => item.id));
  const deltas = new Map<string, number>();
  for (const item of transactions) {
    const accountId = item.accountId;
    if (!accountId || !accountIds.has(accountId)) continue;
    if (!isCountableTransaction(item)) continue;
    deltas.set(accountId, (deltas.get(accountId) ?? 0) + getSignedAmount(item));
  }

  return normalizedAccounts.map((account) => {
    const base = roundMoney(Number(account.initialBalance ?? 0));
    return {
      ...account,
      initialBalance: base,
      balance: roundMoney(base + (deltas.get(account.id) ?? 0))
    };
  });
}

/** 元 → 分。先走统一取整,避免 1.005 一类浮点值在不同路径得到不同分值。 */
export function toMinorUnits(value: number): number {
  const minor = Math.round(roundMoney(value) * 100);
  return minor === 0 ? 0 : minor;
}

function getContraCategoryId(tx: TransactionItem): string {
  return String(tx.categoryId || '').trim() || 'uncategorized';
}

/**
 * 把计入余额的交易投影成复式分录。
 *
 * 每条流水对应一借一贷:
 *   · 收入:借 资产账户 / 贷 收入科目
 *   · 支出、还款、预算:借 支出(或还款/预算)科目 / 贷 资产账户
 *   · 退款、冲正:沿用原交易类型与分类,但方向相反
 *
 * 被回收站移除、待支付、已关闭、失败的流水不进入分录(它们本就不影响余额)。
 */
export function buildLedgerJournals(transactions: TransactionItem[]): LedgerJournal[] {
  const journals: LedgerJournal[] = [];
  for (const tx of transactions) {
    if (!isCountableTransaction(tx)) continue;

    const signedMinor = toMinorUnits(getSignedAmount(tx));
    const magnitude = Math.abs(signedMinor);
    const categoryId = getContraCategoryId(tx);
    const accountId = String(tx.accountId || '').trim();
    const contraKind: LedgerAccountKind = tx.type;

    const assetDirection: LedgerPostingDirection = signedMinor >= 0 ? 'debit' : 'credit';
    const contraDirection: LedgerPostingDirection = signedMinor >= 0 ? 'credit' : 'debit';

    journals.push({
      id: `journal:${tx.id}`,
      transactionId: tx.id,
      date: tx.date,
      type: tx.type,
      status: tx.status,
      adjustmentKind: tx.adjustmentKind,
      note: tx.note || '',
      source: tx.source,
      postings: [
        {
          account: `asset:${accountId || 'unassigned'}`,
          kind: 'asset',
          accountId,
          direction: assetDirection,
          amountMinor: magnitude,
          amount: magnitude / 100
        },
        {
          account: `${contraKind}:${categoryId}`,
          kind: contraKind,
          categoryId,
          direction: contraDirection,
          amountMinor: magnitude,
          amount: magnitude / 100
        }
      ]
    });
  }
  return journals;
}

function pushIssue(issues: LedgerIssue[], issue: LedgerIssue): void {
  issues.push(issue);
}

/**
 * 账本完整性审计。只读、不抛异常;问题通过 `issues` 返回,由调用方决定如何展示。
 */
export function auditLedger(input: LedgerAuditInput): LedgerAuditReport {
  const accounts = Array.isArray(input.accounts) ? input.accounts : [];
  const transactions = Array.isArray(input.transactions) ? input.transactions : [];
  const issues: LedgerIssue[] = [];

  // 1. 账户 id:空 id 与重复 id。
  const validAccountIds = new Set<string>();
  for (const account of accounts) {
    const id = String(account?.id || '').trim();
    if (!id) {
      pushIssue(issues, {
        code: 'EMPTY_ACCOUNT_ID',
        severity: 'error',
        message: '存在缺少 id 的账户。'
      });
      continue;
    }
    if (validAccountIds.has(id)) {
      pushIssue(issues, {
        code: 'DUPLICATE_ACCOUNT_ID',
        severity: 'error',
        accountId: id,
        message: `账户 id 重复:${id}`
      });
      continue;
    }
    validAccountIds.add(id);
  }

  // 2. 计入余额的流水:重复 id、非法金额、未知账户/分类。
  const countable = transactions.filter(isCountableTransaction);
  const activeById = new Map<string, TransactionItem>();
  const categoryIds =
    input.categories === undefined ? null : new Set(input.categories.map((item) => item.id));

  for (const tx of countable) {
    if (activeById.has(tx.id)) {
      pushIssue(issues, {
        code: 'DUPLICATE_TRANSACTION_ID',
        severity: 'error',
        transactionId: tx.id,
        message: `交易 id 重复:${tx.id}`
      });
    } else {
      activeById.set(tx.id, tx);
    }

    const rawAmount = Number(tx.amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      pushIssue(issues, {
        code: 'INVALID_AMOUNT',
        severity: 'error',
        transactionId: tx.id,
        message: `交易金额必须为正数:${tx.id}`
      });
    }

    if (!tx.accountId || !validAccountIds.has(tx.accountId)) {
      pushIssue(issues, {
        code: 'UNKNOWN_ACCOUNT',
        severity: 'error',
        transactionId: tx.id,
        accountId: tx.accountId,
        message: `交易引用了不存在的账户:${tx.id}`
      });
    }

    if (categoryIds && tx.categoryId && !categoryIds.has(tx.categoryId)) {
      pushIssue(issues, {
        code: 'UNKNOWN_CATEGORY',
        severity: 'warning',
        transactionId: tx.id,
        categoryId: tx.categoryId,
        message: `交易引用了不存在的分类:${tx.id}`
      });
    }
  }

  // 3. 退款/冲正关联:孤儿退款、对退款的退款、未关联原交易、超额退款。
  const refundedByOriginal = new Map<string, number>();
  for (const tx of countable) {
    if (!isTransactionRefundLike(tx)) continue;
    if (!tx.refundOfTransactionId) {
      pushIssue(issues, {
        code: 'UNLINKED_REFUND',
        severity: 'warning',
        transactionId: tx.id,
        message: `退款/冲正未关联原交易:${tx.id}`
      });
      continue;
    }
    const original = activeById.get(tx.refundOfTransactionId);
    if (!original) {
      pushIssue(issues, {
        code: 'ORPHAN_REFUND',
        severity: 'error',
        transactionId: tx.id,
        message: `退款/冲正引用的原交易不存在或已不在有效账本中:${tx.id}`
      });
      continue;
    }
    if (isTransactionRefundLike(original)) {
      pushIssue(issues, {
        code: 'REFUND_OF_REFUND',
        severity: 'warning',
        transactionId: tx.id,
        message: `退款/冲正指向了另一笔退款:${tx.id}`
      });
      continue;
    }
    const amountMinor = toMinorUnits(Math.abs(Number(tx.amount) || 0));
    refundedByOriginal.set(original.id, (refundedByOriginal.get(original.id) ?? 0) + amountMinor);
  }
  for (const [originalId, refundedMinor] of refundedByOriginal) {
    const original = activeById.get(originalId);
    const originalMinor = Math.abs(toMinorUnits(Number(original?.amount) || 0));
    if (refundedMinor > originalMinor) {
      pushIssue(issues, {
        code: 'OVER_REFUNDED',
        severity: 'error',
        transactionId: originalId,
        message: `已退金额超过原交易金额:${originalId}`
      });
    }
  }

  // 4. 复式分录:逐张借贷平衡,并汇总发生额。
  const journals = buildLedgerJournals(transactions);
  let debitMinor = 0;
  let creditMinor = 0;
  const ledgerDeltas = new Map<string, number>();
  for (const journal of journals) {
    let journalDebit = 0;
    let journalCredit = 0;
    for (const posting of journal.postings) {
      if (posting.direction === 'debit') {
        journalDebit += posting.amountMinor;
        if (posting.kind === 'asset' && posting.accountId) {
          ledgerDeltas.set(
            posting.accountId,
            (ledgerDeltas.get(posting.accountId) ?? 0) + posting.amountMinor
          );
        }
      } else {
        journalCredit += posting.amountMinor;
        if (posting.kind === 'asset' && posting.accountId) {
          ledgerDeltas.set(
            posting.accountId,
            (ledgerDeltas.get(posting.accountId) ?? 0) - posting.amountMinor
          );
        }
      }
    }
    debitMinor += journalDebit;
    creditMinor += journalCredit;
    if (journalDebit !== journalCredit) {
      pushIssue(issues, {
        code: 'UNBALANCED_JOURNAL',
        severity: 'error',
        transactionId: journal.transactionId,
        message: `分录借贷不平衡:${journal.transactionId}`
      });
    }
  }

  // 5. 账户余额:传入余额 vs 纯函数重算;分录推导余额 vs 重算余额。
  const computedAccounts = computeAccountBalances(accounts, transactions);
  const statedById = new Map<string, number>();
  for (const account of accounts) {
    if (account?.balance !== undefined && Number.isFinite(Number(account.balance))) {
      statedById.set(account.id, Number(account.balance));
    }
  }
  for (const account of computedAccounts) {
    const expectedMinor = toMinorUnits(Number(account.balance ?? 0));
    const stated = statedById.get(account.id);
    if (stated !== undefined && toMinorUnits(stated) !== expectedMinor) {
      pushIssue(issues, {
        code: 'ACCOUNT_BALANCE_MISMATCH',
        severity: 'error',
        accountId: account.id,
        message: `账户余额与流水重算结果不一致:${account.id}`
      });
    }
    const expectedLedgerMinor =
      toMinorUnits(Number(account.initialBalance ?? 0)) + (ledgerDeltas.get(account.id) ?? 0);
    if (expectedLedgerMinor !== expectedMinor) {
      pushIssue(issues, {
        code: 'LEDGER_BALANCE_DRIFT',
        severity: 'error',
        accountId: account.id,
        message: `复式分录推导余额与账户余额不一致:${account.id}`
      });
    }
  }

  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const warningCount = issues.filter((issue) => issue.severity === 'warning').length;
  return {
    ok: errorCount === 0,
    transactionCount: countable.length,
    skippedTransactionCount: transactions.length - countable.length,
    journalCount: journals.length,
    postingCount: journals.length * 2,
    errorCount,
    warningCount,
    issues,
    totals: { debitMinor, creditMinor },
    accountBalances: Object.fromEntries(
      computedAccounts.map((account) => [account.id, Number(account.balance ?? 0)])
    )
  };
}
