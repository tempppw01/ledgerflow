import type { BalanceChangeType } from '../../../entities/transaction/types';

/**
 * 余额变动类型的**唯一口径**。
 *
 * 以前这份映射只活在余额变动页里(筛选下拉的顺序 + i18n key 后缀),
 * 而 AI 助手要回答「余额为什么少了 500」时也需要同一套分类与中文名 ——
 * 两处各写一份,就会出现「页面写手动调整、助手说其它调整」这种两套说法。
 */

/** 页面筛选项的顺序(同时也是列表里可能出现的全部类型)。 */
export const BALANCE_CHANGE_TYPES: readonly BalanceChangeType[] = [
  'transaction-income',
  'transaction-expense',
  'transaction-budget',
  'transaction-repayment',
  'transaction-refund',
  'manual-adjustment'
];

/** 类型 → i18n key 后缀(`balanceChanges.typeLabels.*`),界面用。 */
export const BALANCE_CHANGE_TYPE_KEYS: Record<BalanceChangeType, string> = {
  'transaction-income': 'transactionIncome',
  'transaction-expense': 'transactionExpense',
  'transaction-budget': 'transactionBudget',
  'transaction-repayment': 'transactionRepayment',
  'transaction-refund': 'transactionRefund',
  'manual-adjustment': 'manualAdjustment'
};

/**
 * 类型 → 中文文案,**给 AI 助手的工具结果用**(助手不走 i18n)。
 * 与 zh 的 `balanceChanges.typeLabels.*` 必须逐字一致 —— 有测试钉住。
 */
export const BALANCE_CHANGE_TYPE_LABELS: Record<BalanceChangeType, string> = {
  'transaction-income': '收入入账',
  'transaction-expense': '支出扣减',
  'transaction-budget': '预算变动',
  'transaction-repayment': '还款扣减',
  'transaction-refund': '退款回补',
  'manual-adjustment': '手动调整'
};

/** 未知类型的兜底文案(与 i18n 的 typeLabels.unknown 对齐)。 */
export const UNKNOWN_BALANCE_CHANGE_LABEL = '其他变动';
