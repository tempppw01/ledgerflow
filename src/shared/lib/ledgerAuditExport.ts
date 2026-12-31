/**
 * 账本审计报告导出(JSON):供排查、存档或交给支持人员定位问题。
 *
 * 与 Beancount 导出不同,这个报告**在审计有 error 时也允许导出** ——
 * 排查问题时最需要看的就是错误账本的状态;是否允许导出标准账本仍由
 * `buildBeancountExport` 单独把关(必须无 error)。
 */

import type { Account } from '../../entities/account/types';
import type { Category } from '../../entities/category/types';
import type { TransactionItem } from '../../entities/transaction/types';
import { auditLedger, type LedgerAuditReport } from './ledgerCore';
import { toLocalDateKey } from './localDate';

export interface LedgerAuditExportInput {
  accounts: Account[];
  categories?: Category[];
  transactions: TransactionItem[];
  currency?: string;
  exportedAt?: Date | string | number;
}

export interface LedgerAuditExportResult {
  text: string;
  filename: string;
  report: LedgerAuditReport;
}

function resolveExportDate(value: Date | string | number | undefined): Date {
  const date = value === undefined ? new Date() : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export function buildLedgerAuditExport(input: LedgerAuditExportInput): LedgerAuditExportResult {
  const exportedAt = resolveExportDate(input.exportedAt);
  const report = auditLedger({
    accounts: input.accounts,
    categories: input.categories,
    transactions: input.transactions
  });
  const payload = {
    schema: 'ledgerflow-audit-report@1',
    generatedAt: exportedAt.toISOString(),
    currency: input.currency || 'CNY',
    ok: report.ok,
    counts: {
      transactions: report.transactionCount,
      skippedTransactions: report.skippedTransactionCount,
      journals: report.journalCount,
      postings: report.postingCount,
      errors: report.errorCount,
      warnings: report.warningCount
    },
    totals: report.totals,
    issues: report.issues,
    accountBalances: report.accountBalances
  };

  return {
    text: JSON.stringify(payload, null, 2) + '\n',
    filename: `ledgerflow-audit-${toLocalDateKey(exportedAt)}.json`,
    report
  };
}

export function downloadLedgerAuditFile(
  result: Pick<LedgerAuditExportResult, 'text' | 'filename'>
): void {
  const blob = new Blob([result.text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = result.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
