/**
 * Beancount 导出:把 LedgerFlow 的账本投影成人可读、Fava/Beancount 可加载的复式账本。
 *
 * 设计取舍:
 *   · 只有 `auditLedger` 通过(无 error)才允许生成,避免导出带着孤儿退款/余额漂移的账;
 *   · 账户与分类使用稳定的 ASCII 科目名(如 `Assets:Account1-acc-cash`),中文原名写在文件头注释里;
 *   · 预算型交易在 LedgerFlow 里不是实际支出,因此记入 `Equity:Budget:*`,而不是 `Expenses:*`;
 *   · 还款记入 `Expenses:Repayment:*`,与 LedgerFlow 的支出口径保持一致;
 *   · 这是派生导出,不包含成本、批次、多币种折算等完整 Beancount 语义。
 */

import type { Account } from '../../entities/account/types';
import type { Category } from '../../entities/category/types';
import type { TransactionItem } from '../../entities/transaction/types';
import { auditLedger, buildLedgerJournals, toMinorUnits } from './ledgerCore';
import { resolveTransactionLocalDay, toLocalDateKey } from './localDate';

export interface BeancountExportInput {
  accounts: Account[];
  categories: Category[];
  transactions: TransactionItem[];
  currency?: string;
  exportedAt?: Date | string | number;
}

export interface BeancountExportResult {
  text: string;
  filename: string;
  journalCount: number;
  accountCount: number;
}

const DEFAULT_CURRENCY = 'CNY';

function resolveExportDate(value: Date | string | number | undefined): Date {
  const date = value === undefined ? new Date() : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function sanitizeCurrency(value: string | undefined): string {
  const currency = String(value || '')
    .trim()
    .toUpperCase();
  return /^[A-Z][A-Z0-9_]{1,11}$/.test(currency) ? currency : DEFAULT_CURRENCY;
}

function accountComponent(prefix: string, rawId: string, index: number): string {
  const cleaned = String(rawId || '')
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  return `${prefix}${index + 1}${cleaned ? `-${cleaned}` : ''}`;
}

function escapeNarration(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeComment(value: string): string {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function formatMinorAsMajor(minor: number): string {
  const normalized = minor === 0 ? 0 : minor;
  const sign = normalized < 0 ? '-' : '';
  const absolute = Math.abs(normalized);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

function shiftCalendarDay(day: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function transactionDay(dateValue: string, fallback: string): string {
  const day = resolveTransactionLocalDay(dateValue);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : fallback;
}

/**
 * 生成 Beancount 文本。审计失败的账本会抛出错误,由调用方转成提示。
 */
export function buildBeancountExport(input: BeancountExportInput): BeancountExportResult {
  const accounts = Array.isArray(input.accounts) ? input.accounts : [];
  const categories = Array.isArray(input.categories) ? input.categories : [];
  const transactions = Array.isArray(input.transactions) ? input.transactions : [];
  const currency = sanitizeCurrency(input.currency);
  const exportedAt = resolveExportDate(input.exportedAt);
  const exportedDay = toLocalDateKey(exportedAt);

  const audit = auditLedger({ accounts, categories, transactions });
  if (!audit.ok) {
    throw new Error(`账本审计未通过(${audit.errorCount} 个错误),已停止导出以避免生成无效账本。`);
  }
  const journals = buildLedgerJournals(transactions);

  // 账户名:资产/负债按账户类型分开;用序号保证即使 id 清洗后相同也不冲突。
  const accountNames = new Map<string, string>();
  const accountComments: string[] = [];
  const orderedAccounts = [...accounts]
    .filter((item) => item && String(item.id || '').trim())
    .sort((a, b) => String(a.id).localeCompare(String(b.id), 'en'));
  orderedAccounts.forEach((account, index) => {
    if (accountNames.has(account.id)) return;
    const root =
      account.type === 'credit' || account.type === 'liability' ? 'Liabilities' : 'Assets';
    const name = `${root}:${accountComponent('Account', account.id, index)}`;
    accountNames.set(account.id, name);
    accountComments.push(`;   ${escapeComment(account.name || account.id)} => ${name}`);
  });

  const categoryComponents = new Map<string, string>();
  const categoryComments: string[] = [];
  const orderedCategories = [...categories]
    .filter((item) => item && String(item.id || '').trim())
    .sort((a, b) => String(a.id).localeCompare(String(b.id), 'en'));
  orderedCategories.forEach((category, index) => {
    if (categoryComponents.has(category.id)) return;
    const component = accountComponent('Category', category.id, index);
    categoryComponents.set(category.id, component);
    categoryComments.push(`;   ${escapeComment(category.name || category.id)} => ${component}`);
  });

  function contraAccount(kind: string, categoryId: string | undefined): string {
    const id = String(categoryId || '').trim();
    const component = id && id !== 'uncategorized' ? categoryComponents.get(id) : undefined;
    if (kind === 'income') {
      return `Income:${component || 'Uncategorized'}`;
    }
    if (kind === 'repayment') {
      return `Expenses:Repayment:${component || 'Uncategorized'}`;
    }
    if (kind === 'budget') {
      return `Equity:Budget:${component || 'Uncategorized'}`;
    }
    return `Expenses:${component || 'Uncategorized'}`;
  }

  const usedBeancountAccounts = new Set<string>(accountNames.values());
  usedBeancountAccounts.add('Equity:Opening-Balances');
  for (const journal of journals) {
    const contra = journal.postings[1];
    usedBeancountAccounts.add(contraAccount(contra.kind, contra.categoryId));
  }

  const earliestJournalDay = journals
    .map((journal) => transactionDay(journal.date, exportedDay))
    .sort()[0];
  const openingDay = earliestJournalDay ? shiftCalendarDay(earliestJournalDay, -1) : exportedDay;

  const lines: string[] = [];
  lines.push('; LedgerFlow Beancount export');
  lines.push(`; Generated at ${exportedAt.toISOString()}`);
  lines.push(`; Currency: ${currency}`);
  lines.push(
    "; Opening balances use each account's initialBalance, dated one day before the earliest journal."
  );
  lines.push(
    '; Budget transactions post to Equity:Budget:* (not Expenses) to preserve LedgerFlow semantics.'
  );
  lines.push(
    '; Repayments post to Expenses:Repayment:*; refunds/reversals reverse the original contra account.'
  );
  lines.push(
    '; This is a derived export for auditing and interoperability, not a full Beancount source of truth.'
  );
  lines.push(';');
  lines.push('; Account map:');
  if (accountComments.length > 0) lines.push(...accountComments);
  else lines.push(';   (none)');
  lines.push('; Category map:');
  if (categoryComments.length > 0) lines.push(...categoryComments);
  else lines.push(';   (none)');
  lines.push('');
  lines.push('option "title" "LedgerFlow"');
  lines.push(`option "operating_currency" "${currency}"`);
  lines.push('');

  for (const name of [...usedBeancountAccounts].sort()) {
    lines.push(`${openingDay} open ${name} ${currency}`);
  }
  lines.push('');

  // 期初余额:每个账户单独一张分录,借方资产 / 贷方权益。
  for (const account of orderedAccounts) {
    const initialMinor = toMinorUnits(Number(account.initialBalance ?? 0));
    if (initialMinor === 0) continue;
    const name = accountNames.get(account.id);
    if (!name) continue;
    lines.push(`${openingDay} * "Opening balance: ${escapeNarration(account.name || account.id)}"`);
    lines.push(`  ${name}  ${formatMinorAsMajor(initialMinor)} ${currency}`);
    lines.push(`  Equity:Opening-Balances  ${formatMinorAsMajor(-initialMinor)} ${currency}`);
    lines.push('');
  }

  const maxAccountWidth = Math.max(
    0,
    ...journals.flatMap((journal) => [
      accountNames.get(journal.postings[0].accountId || '')?.length || 0,
      contraAccount(journal.postings[1].kind, journal.postings[1].categoryId).length
    ])
  );
  const postingLine = (name: string, minor: number) =>
    `  ${name.padEnd(maxAccountWidth)}  ${formatMinorAsMajor(minor)} ${currency}`;

  for (const journal of journals) {
    const day = transactionDay(journal.date, exportedDay);
    const narration = escapeNarration(journal.note || `LedgerFlow ${journal.type}`);
    const assetPosting = journal.postings[0];
    const contraPosting = journal.postings[1];
    const assetName = accountNames.get(assetPosting.accountId || '');
    if (!assetName) {
      // 正常路径已被 audit 拦住;这里兜底成未知资产科目,保证不会静默丢失分录。
      throw new Error(`发现未知账户,无法导出:${assetPosting.accountId || '(empty)'}`);
    }
    const signedAsset =
      assetPosting.direction === 'debit' ? assetPosting.amountMinor : -assetPosting.amountMinor;
    const contraName = contraAccount(contraPosting.kind, contraPosting.categoryId);
    const signedContra =
      contraPosting.direction === 'debit' ? contraPosting.amountMinor : -contraPosting.amountMinor;

    lines.push(`${day} * "${narration}"`);
    lines.push(`  lf-id: "${escapeNarration(journal.transactionId)}"`);
    lines.push(`  lf-type: "${escapeNarration(journal.type)}"`);
    if (journal.source) lines.push(`  lf-source: "${escapeNarration(journal.source)}"`);
    if (journal.adjustmentKind) {
      lines.push(`  lf-adjustment: "${escapeNarration(journal.adjustmentKind)}"`);
    }
    lines.push(postingLine(assetName, signedAsset));
    lines.push(postingLine(contraName, signedContra));
    lines.push('');
  }

  return {
    text: `${lines.join('\n').trimEnd()}\n`,
    filename: `ledgerflow-${exportedDay}.beancount`,
    journalCount: journals.length,
    accountCount: usedBeancountAccounts.size
  };
}

/** 在浏览器中下载生成的 Beancount 文本。 */
export function downloadBeancountFile(
  result: Pick<BeancountExportResult, 'text' | 'filename'>
): void {
  const blob = new Blob([result.text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = result.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
