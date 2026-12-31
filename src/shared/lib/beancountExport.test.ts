import { describe, expect, it } from 'vitest';
import type { Account } from '../../entities/account/types';
import type { Category } from '../../entities/category/types';
import type { TransactionItem } from '../../entities/transaction/types';
import { buildBeancountExport } from './beancountExport';
import { computeAccountBalances, toMinorUnits } from './ledgerCore';

function tx(overrides: Partial<TransactionItem> = {}): TransactionItem {
  return {
    id: 'tx-1',
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'acc-cash',
    amount: 100,
    date: '2026-12-01',
    note: '午餐',
    tags: [],
    source: 'manual',
    status: 'completed',
    adjustmentKind: 'normal',
    ...overrides
  };
}

const rawAccounts: Account[] = [
  { id: 'acc-cash', name: '现金', type: 'cash', initialBalance: 1000, sortOrder: 1 },
  { id: 'acc-card', name: '信用卡', type: 'credit', initialBalance: -200, sortOrder: 2 }
];
const categories: Category[] = [
  { id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 },
  { id: 'cat-salary', name: '工资', kind: 'income', sortOrder: 2 }
];

function sampleTransactions(): TransactionItem[] {
  return [
    tx({ id: 't1', note: '午餐 "A"\n加一行' }),
    tx({ id: 't2', adjustmentKind: 'refund', refundOfTransactionId: 't1', amount: 30 }),
    tx({ id: 't3', type: 'income', categoryId: 'cat-salary', amount: 500 }),
    tx({ id: 't4', type: 'budget', amount: 200 }),
    tx({ id: 't5', type: 'repayment', accountId: 'acc-card', amount: 50 }),
    tx({ id: 't6', status: 'pending', amount: 999 }),
    tx({ id: 't7', trashedAt: '2026-12-02T00:00:00.000Z', amount: 888 })
  ];
}

function exportSample() {
  const transactions = sampleTransactions();
  const accounts = computeAccountBalances(rawAccounts, transactions);
  return {
    transactions,
    accounts,
    result: buildBeancountExport({
      accounts,
      categories,
      transactions,
      currency: 'usd',
      exportedAt: new Date(2027, 0, 1, 12, 0, 0)
    })
  };
}

function transactionBlocks(text: string): string[][] {
  return text
    .split(/\r?\n\r?\n/)
    .map((block) => block.split(/\r?\n/))
    .filter((lines) => lines.some((line) => /^\d{4}-\d{2}-\d{2} \*/.test(line)));
}

function blockById(blocks: string[][], id: string): string[] {
  const found = blocks.find((lines) => lines.includes(`  lf-id: "${id}"`));
  if (!found) throw new Error(`missing block ${id}`);
  return found;
}

function postingAmounts(
  block: string[],
  currency = 'USD'
): Array<{ account: string; minor: number }> {
  const re = new RegExp(`^  (\\S+)\\s+(-?\\d+\\.\\d{2}) ${currency}$`);
  return block.flatMap((line) => {
    const match = re.exec(line);
    return match ? [{ account: match[1], minor: toMinorUnits(Number(match[2])) }] : [];
  });
}

describe('Beancount 标准导出', () => {
  it('生成带账户映射、期初余额和平衡复式分录的 .beancount 文件', () => {
    const { result } = exportSample();
    const { text } = result;

    expect(result.filename).toBe('ledgerflow-2027-01-01.beancount');
    expect(result.journalCount).toBe(5);
    expect(text).toContain('option "operating_currency" "USD"');
    expect(text).toContain('; Currency: USD');
    expect(text).toContain(';   现金 => Assets:Account2-acc-cash');
    expect(text).toContain(';   信用卡 => Liabilities:Account1-acc-card');
    expect(text).toContain(';   餐饮 => Category1-cat-food');
    expect(text).toContain(';   工资 => Category2-cat-salary');
    expect(text).toMatch(/2026-11-30 open Assets:Account2-acc-cash USD/);
    expect(text).toMatch(/2026-11-30 open Liabilities:Account1-acc-card USD/);
    expect(text).toContain('open Equity:Opening-Balances USD');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('NaN');

    const blocks = transactionBlocks(text);
    // 5 张流水 + 2 张期初余额
    expect(blocks).toHaveLength(7);
    for (const block of blocks) {
      const postings = postingAmounts(block);
      expect(postings).toHaveLength(2);
      expect(postings.reduce((sum, posting) => sum + posting.minor, 0)).toBe(0);
    }

    const openingCash = blocks.find((lines) =>
      lines.includes('  Assets:Account2-acc-cash  1000.00 USD')
    );
    expect(openingCash).toBeTruthy();
    expect(openingCash).toContain('  Equity:Opening-Balances  -1000.00 USD');
    const openingCard = blocks.find((lines) =>
      lines.includes('  Liabilities:Account1-acc-card  -200.00 USD')
    );
    expect(openingCard).toBeTruthy();
    expect(openingCard).toContain('  Equity:Opening-Balances  200.00 USD');
  });

  it('支出、退款、收入、预算、还款落到正确的 Beancount 科目与方向', () => {
    const { result } = exportSample();
    const blocks = transactionBlocks(result.text);

    const expense = postingAmounts(blockById(blocks, 't1'));
    expect(expense).toEqual(
      expect.arrayContaining([
        { account: 'Expenses:Category1-cat-food', minor: 10000 },
        expect.objectContaining({
          account: expect.stringMatching(/^Assets:Account2/),
          minor: -10000
        })
      ])
    );
    expect(blockById(blocks, 't1')).toContain('2026-12-01 * "午餐 \\"A\\" 加一行"');

    // 支出退款:借记资产、贷记原支出科目
    const refund = postingAmounts(blockById(blocks, 't2'));
    expect(refund).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          account: expect.stringMatching(/^Assets:Account2/),
          minor: 3000
        }),
        { account: 'Expenses:Category1-cat-food', minor: -3000 }
      ])
    );

    // 收入:借记资产、贷记收入科目
    const income = postingAmounts(blockById(blocks, 't3'));
    expect(income).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          account: expect.stringMatching(/^Assets:Account2/),
          minor: 50000
        }),
        { account: 'Income:Category2-cat-salary', minor: -50000 }
      ])
    );

    // 预算型在 LedgerFlow 里不算支出,不能落到 Expenses
    const budgetBlock = blockById(blocks, 't4');
    const budget = postingAmounts(budgetBlock);
    expect(budget).toEqual(
      expect.arrayContaining([
        { account: 'Equity:Budget:Category1-cat-food', minor: 20000 },
        expect.objectContaining({
          account: expect.stringMatching(/^Assets:Account2/),
          minor: -20000
        })
      ])
    );
    expect(budget.some((posting) => posting.account.startsWith('Expenses:'))).toBe(false);

    // 还款是支出类,落到 Expenses:Repayment
    const repayment = postingAmounts(blockById(blocks, 't5'));
    expect(repayment).toEqual(
      expect.arrayContaining([
        { account: 'Expenses:Repayment:Category1-cat-food', minor: 5000 },
        expect.objectContaining({
          account: expect.stringMatching(/^Liabilities:Account1/),
          minor: -5000
        })
      ])
    );

    expect(result.text).not.toContain('lf-id: "t6"');
    expect(result.text).not.toContain('lf-id: "t7"');
  });

  it('同一输入输出确定,支持默认币种与空账本', () => {
    const accounts = computeAccountBalances(rawAccounts, []);
    const input = {
      accounts,
      categories,
      transactions: [],
      exportedAt: new Date(2027, 0, 1, 12, 0, 0)
    };
    const first = buildBeancountExport(input);
    const second = buildBeancountExport(input);
    expect(first.text).toBe(second.text);
    expect(first.journalCount).toBe(0);
    expect(first.text).toContain('option "operating_currency" "CNY"');
    expect(first.text).toContain('open Equity:Opening-Balances CNY');
    expect(first.text).toContain('Assets:Account2-acc-cash  1000.00 CNY');
    expect(first.text).not.toContain('lf-id:');
  });

  it('账本审计发现错误时拒绝导出', () => {
    const transactions = [
      tx({ id: 'orphan', adjustmentKind: 'refund', refundOfTransactionId: 'missing', amount: 10 })
    ];
    const accounts = computeAccountBalances(rawAccounts, transactions);
    expect(() =>
      buildBeancountExport({
        accounts,
        categories,
        transactions,
        exportedAt: new Date(2027, 0, 1, 12, 0, 0)
      })
    ).toThrow(/账本审计未通过/);
  });

  it('传入余额过期时同样拒绝导出', () => {
    const transactions = [tx({ amount: 100 })];
    const stale = rawAccounts.map((account) => ({ ...account, balance: account.initialBalance }));
    expect(() =>
      buildBeancountExport({
        accounts: stale,
        categories,
        transactions,
        exportedAt: new Date(2027, 0, 1, 12, 0, 0)
      })
    ).toThrow(/账本审计未通过/);
  });
});
