import { useMemo, useState } from 'react';
import { useFinanceStore } from '../../../shared/store/useFinanceStore';
import { useAppPreferences } from '../../../shared/store/useAppPreferences';
import { useTFallback, type TfFallback } from '../../../shared/lib/useTFallback';
import { auditLedger } from '../../../shared/lib/ledgerCore';
import { buildBeancountExport, downloadBeancountFile } from '../../../shared/lib/beancountExport';
import {
  buildLedgerAuditExport,
  downloadLedgerAuditFile
} from '../../../shared/lib/ledgerAuditExport';

const MAX_VISIBLE_ISSUES = 5;

function formatIssueMessage(
  tf: TfFallback,
  issue: {
    code: string;
    message: string;
    transactionId?: string;
    accountId?: string;
    categoryId?: string;
  },
  targets: { transactions: Map<string, string>; accounts: Map<string, string> }
): string {
  const rawId = issue.transactionId || issue.accountId || issue.categoryId || '';
  let label = rawId;
  if (issue.transactionId) {
    const transactionLabel = targets.transactions.get(issue.transactionId);
    if (transactionLabel) label = `“${transactionLabel}”`;
  } else if (issue.accountId) {
    const accountLabel = targets.accounts.get(issue.accountId);
    if (accountLabel) label = `“${accountLabel}”`;
  }
  return tf(`dataBackup.ledger.issueMessages.${issue.code}`, issue.message).replace('{id}', label);
}

/**
 * 「数据与备份」里的账本健康检查:
 *   · 实时用共享账务内核重算余额、核对复式分录;
 *   · 把审计发现直接列出来,不静默;
 *   · 只有无 error 时才允许导出标准 Beancount 文件。
 */
export function LedgerHealthPanel() {
  const tf = useTFallback();
  const accounts = useFinanceStore((s) => s.accounts);
  const categories = useFinanceStore((s) => s.categories);
  const transactions = useFinanceStore((s) => s.transactions);
  const baseCurrency = useAppPreferences((s) => s.baseCurrency);
  const [status, setStatus] = useState('');

  const report = useMemo(
    () => auditLedger({ accounts, categories, transactions }),
    [accounts, categories, transactions]
  );
  const issueTargets = useMemo(
    () => ({
      transactions: new Map(
        transactions.map((item) => [item.id, (item.note || item.date || item.id).slice(0, 40)])
      ),
      accounts: new Map(accounts.map((item) => [item.id, item.name || item.id]))
    }),
    [accounts, transactions]
  );
  const visibleIssues = report.issues.slice(0, MAX_VISIBLE_ISSUES);
  const remainingIssues = report.issues.slice(MAX_VISIBLE_ISSUES);

  const badgeText = report.ok
    ? report.warningCount > 0
      ? tf('dataBackup.ledger.passedWithWarnings', '通过（{count} 条提醒）').replace(
          '{count}',
          String(report.warningCount)
        )
      : tf('dataBackup.ledger.passed', '通过')
    : tf('dataBackup.ledger.failed', '发现 {count} 个错误').replace(
        '{count}',
        String(report.errorCount)
      );

  const summaryText = tf(
    'dataBackup.ledger.summary',
    '已核对 {journals} 张复式分录与 {accounts} 个账户余额。'
  )
    .replace('{journals}', String(report.journalCount))
    .replace('{accounts}', String(Object.keys(report.accountBalances).length));

  const stats = [
    {
      key: 'posted',
      label: tf('dataBackup.ledger.posted', '计入余额交易'),
      value: report.transactionCount
    },
    {
      key: 'journals',
      label: tf('dataBackup.ledger.journals', '复式分录'),
      value: report.journalCount
    },
    {
      key: 'skipped',
      label: tf('dataBackup.ledger.skipped', '已忽略'),
      value: report.skippedTransactionCount
    }
  ];

  const handleExport = () => {
    if (!report.ok) {
      setStatus(tf('dataBackup.ledger.exportBlocked', '请先修正审计错误，再导出标准账本。'));
      return;
    }
    try {
      const result = buildBeancountExport({
        accounts,
        categories,
        transactions,
        currency: baseCurrency
      });
      downloadBeancountFile(result);
      setStatus(
        tf('dataBackup.ledger.exported', '已导出 {filename}').replace('{filename}', result.filename)
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(
        tf('dataBackup.ledger.exportFailed', '导出失败：{message}').replace('{message}', message)
      );
    }
  };

  const handleExportAudit = () => {
    try {
      const result = buildLedgerAuditExport({
        accounts,
        categories,
        transactions,
        currency: baseCurrency
      });
      downloadLedgerAuditFile(result);
      setStatus(
        tf('dataBackup.ledger.auditExported', '已导出审计报告 {filename}').replace(
          '{filename}',
          result.filename
        )
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(
        tf('dataBackup.ledger.auditExportFailed', '审计报告导出失败：{message}').replace(
          '{message}',
          message
        )
      );
    }
  };

  return (
    <section className="ledger-health-panel" aria-labelledby="ledger-health-title">
      <div className="ledger-health-head">
        <div className="ledger-health-heading">
          <span className="database-console-kicker">
            {tf('dataBackup.ledger.kicker', '复式校验与标准导出')}
          </span>
          <h3 id="ledger-health-title">{tf('dataBackup.ledger.title', '账本健康检查')}</h3>
        </div>
        <span
          className={`ledger-health-badge ${report.ok ? 'is-ok' : 'is-error'}`}
          role="status"
          aria-live="polite"
        >
          {badgeText}
        </span>
      </div>
      <p className="ledger-health-summary">{summaryText}</p>
      <dl className="ledger-health-stats">
        {stats.map((item) => (
          <div key={item.key} className="ledger-health-stat">
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>
      {visibleIssues.length > 0 ? (
        <ul
          className="ledger-health-issues"
          aria-label={tf('dataBackup.ledger.title', '账本健康检查')}
        >
          {visibleIssues.map((issue, index) => (
            <li key={`${issue.code}-${issue.transactionId || issue.accountId || index}`}>
              <span className={`ledger-health-severity is-${issue.severity}`}>
                {issue.severity === 'error'
                  ? tf('dataBackup.ledger.errorLabel', '错误')
                  : tf('dataBackup.ledger.warningLabel', '提醒')}
              </span>
              <span className="ledger-health-issue-message">
                {formatIssueMessage(tf, issue, issueTargets)}
              </span>
              {issue.transactionId ? (
                <a
                  className="ledger-health-issue-link"
                  href={`/transactions?highlight=${encodeURIComponent(issue.transactionId)}`}
                  aria-label={tf(
                    'dataBackup.ledger.viewTransactionAria',
                    '查看交易：{target}'
                  ).replace(
                    '{target}',
                    issueTargets.transactions.get(issue.transactionId) || issue.transactionId
                  )}
                >
                  {tf('dataBackup.ledger.viewTransaction', '查看交易')}
                </a>
              ) : issue.accountId ? (
                <a
                  className="ledger-health-issue-link"
                  href={`/categories-accounts?highlight=${encodeURIComponent(issue.accountId)}`}
                  aria-label={tf('dataBackup.ledger.viewAccountAria', '查看账户：{target}').replace(
                    '{target}',
                    issueTargets.accounts.get(issue.accountId) || issue.accountId
                  )}
                >
                  {tf('dataBackup.ledger.viewAccount', '查看账户')}
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {remainingIssues.length > 0 ? (
        <details className="ledger-health-more-details">
          <summary>
            {tf('dataBackup.ledger.moreIssuesExpand', '查看其余 {count} 项问题').replace(
              '{count}',
              String(remainingIssues.length)
            )}
          </summary>
          <ul
            className="ledger-health-issues"
            aria-label={tf('dataBackup.ledger.title', '账本健康检查')}
          >
            {remainingIssues.map((issue, index) => (
              <li key={`${issue.code}-${issue.transactionId || issue.accountId || index}`}>
                <span className={`ledger-health-severity is-${issue.severity}`}>
                  {issue.severity === 'error'
                    ? tf('dataBackup.ledger.errorLabel', '错误')
                    : tf('dataBackup.ledger.warningLabel', '提醒')}
                </span>
                <span className="ledger-health-issue-message">
                  {formatIssueMessage(tf, issue, issueTargets)}
                </span>
                {issue.transactionId ? (
                  <a
                    className="ledger-health-issue-link"
                    href={`/transactions?highlight=${encodeURIComponent(issue.transactionId)}`}
                    aria-label={tf(
                      'dataBackup.ledger.viewTransactionAria',
                      '查看交易：{target}'
                    ).replace(
                      '{target}',
                      issueTargets.transactions.get(issue.transactionId) || issue.transactionId
                    )}
                  >
                    {tf('dataBackup.ledger.viewTransaction', '查看交易')}
                  </a>
                ) : issue.accountId ? (
                  <a
                    className="ledger-health-issue-link"
                    href={`/categories-accounts?highlight=${encodeURIComponent(issue.accountId)}`}
                    aria-label={tf(
                      'dataBackup.ledger.viewAccountAria',
                      '查看账户：{target}'
                    ).replace(
                      '{target}',
                      issueTargets.accounts.get(issue.accountId) || issue.accountId
                    )}
                  >
                    {tf('dataBackup.ledger.viewAccount', '查看账户')}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="ledger-health-actions">
        <button
          type="button"
          onClick={handleExport}
          disabled={!report.ok}
          title={
            report.ok
              ? undefined
              : tf('dataBackup.ledger.exportBlocked', '请先修正审计错误，再导出标准账本。')
          }
        >
          {tf('dataBackup.ledger.export', '导出 Beancount')}
        </button>
        <button
          type="button"
          onClick={handleExportAudit}
          title={tf(
            'dataBackup.ledger.auditExportHint',
            'JSON 审计报告包含问题列表与账户余额，有错误时也可下载。'
          )}
        >
          {tf('dataBackup.ledger.auditExport', '下载审计报告')}
        </button>
        <p className="ledger-health-hint">
          {tf(
            'dataBackup.ledger.hint',
            '可在 Fava / Beancount 中打开；预算型交易记入权益科目，不计作支出。'
          )}
        </p>
      </div>
      <p className="ledger-health-status" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
