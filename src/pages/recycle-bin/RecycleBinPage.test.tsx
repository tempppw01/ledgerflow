import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../entities/account/types';
import type { TransactionItem } from '../../entities/transaction/types';
import '../../i18n';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { RecycleBinPage } from './RecycleBinPage';

/**
 * 清空回收站「跳过了几个账户」必须说出来。
 *
 * store 那一层会跳过仍被交易引用的账户(见 shared/store/clearRecycleBin.test.ts),
 * 但页面上如果不说,用户以为全清了 —— 那正是这条规则被绕过的样子。
 */
function category(id: string, name = id) {
  return {
    id,
    name,
    kind: 'expense' as const,
    sortOrder: 1,
    trashedAt: '2026-11-25T00:00:00.000Z'
  };
}

function account(id: string): Account {
  return {
    id,
    name: '账户 ' + id,
    type: 'cash',
    initialBalance: 0,
    balance: 0,
    sortOrder: 1,
    trashedAt: '2026-11-01T00:00:00.000Z'
  };
}

function transaction(id: string, accountId: string): TransactionItem {
  return {
    id,
    type: 'expense',
    categoryId: 'cat-1',
    accountId,
    amount: 10,
    date: '2026-11-24',
    note: '测试',
    tags: [],
    status: 'completed'
  };
}

function resetStore(input: { trashedAccounts: Account[]; transactions?: TransactionItem[] }) {
  useFinanceStore.setState({
    hasHydrated: true,
    transactions: input.transactions || [],
    trashedTransactions: [],
    trashedAccounts: input.trashedAccounts,
    categories: [{ id: 'cat-1', name: '餐饮', kind: 'expense', sortOrder: 1 }],
    accounts: [],
    balanceChangeEntries: [],
    subscriptions: [],
    trashedSubscriptions: [],
    trashedCategories: []
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * 清空是不可逆操作,现在是两步:先点页头按钮打开弹层,再在弹层里确认。
 * (页头按钮与弹层确认按钮文案相同,所以要按弹层范围查。)
 */
function confirmClear() {
  fireEvent.click(screen.getByRole('button', { name: /清空回收站/ }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: '清空回收站' }));
}

describe('回收站页面 · 清空', () => {
  it('有账户被跳过时在页面上给出说明,并且那个账户还在列表里', () => {
    resetStore({
      trashedAccounts: [account('acc-blocked')],
      transactions: [transaction('tx-1', 'acc-blocked')]
    });

    render(<RecycleBinPage />);
    confirmClear();

    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('1 个账户');
    expect(notice).toHaveTextContent('1 笔交易');
    expect(notice).toHaveFocus();
    // 账户仍在页面上(没被清掉)
    expect(screen.getByText(/账户 acc-blocked/)).toBeTruthy();
  });

  it('清空成功时给出提示、焦点交给提示,列表清空', () => {
    resetStore({ trashedAccounts: [account('acc-free')] });

    render(<RecycleBinPage />);
    confirmClear();

    expect(screen.getByRole('status')).toHaveTextContent('回收站已清空。');
    expect(screen.getByRole('status')).toHaveFocus();
    expect(useFinanceStore.getState().trashedAccounts).toEqual([]);
  });
});

/**
 * 恢复交易时如果原分类已不在启用列表,store 会按“未分类”恢复 —— 页面必须说出来。
 * 不说的话,用户点完「恢复」只会看到自己刚选的分类消失。
 */
describe('回收站页面 · 恢复交易', () => {
  function trashedTransaction(): TransactionItem {
    return {
      id: 'tx-1',
      type: 'expense',
      categoryId: 'cat-1',
      accountId: 'acc-1',
      amount: 12.5,
      date: '2026-11-24',
      note: '午餐',
      tags: [],
      status: 'completed',
      trashedAt: '2026-11-25T00:00:00.000Z'
    };
  }

  function restoreRow(): HTMLElement {
    const row = screen.getByText('午餐').closest('article');
    if (!row) throw new Error('找不到那笔交易的卡片');
    return row as HTMLElement;
  }

  it('原分类还在回收站:页面上给出说明,恢复回来的那笔归入未分类', () => {
    resetStore({ trashedAccounts: [] });
    useFinanceStore.setState({
      categories: [],
      trashedTransactions: [trashedTransaction()],
      trashedCategories: [
        {
          id: 'cat-1',
          name: '餐饮',
          kind: 'expense',
          sortOrder: 1,
          trashedAt: '2026-11-25T00:00:00.000Z'
        }
      ]
    });

    render(<RecycleBinPage />);
    fireEvent.click(within(restoreRow()).getByRole('button', { name: '恢复' }));

    expect(screen.getByRole('status')).toHaveTextContent('1 笔交易');
    expect(useFinanceStore.getState().transactions[0]?.categoryId).toBe('');
    expect(useFinanceStore.getState().trashedTransactions).toEqual([]);
  });

  it('原分类仍在启用列表:提示恢复成功,分类照旧保留', () => {
    resetStore({ trashedAccounts: [] });
    useFinanceStore.setState({ trashedTransactions: [trashedTransaction()] });

    render(<RecycleBinPage />);
    fireEvent.click(within(restoreRow()).getByRole('button', { name: '恢复' }));

    expect(screen.getByRole('status')).toHaveTextContent('已恢复“午餐”。');
    expect(useFinanceStore.getState().transactions[0]?.categoryId).toBe('cat-1');
  });

  it('恢复后把焦点交给接替位置的下一行恢复按钮', () => {
    resetStore({ trashedAccounts: [] });
    useFinanceStore.setState({
      trashedTransactions: [
        {
          ...trashedTransaction(),
          id: 'tx-lunch',
          note: '午餐',
          trashedAt: '2026-11-25T01:00:00.000Z'
        },
        {
          ...trashedTransaction(),
          id: 'tx-dinner',
          note: '晚餐',
          trashedAt: '2026-11-25T00:00:00.000Z'
        }
      ]
    });

    render(<RecycleBinPage />);
    const lunchRow = screen.getByText('午餐').closest('article') as HTMLElement;
    fireEvent.click(within(lunchRow).getByRole('button', { name: '恢复' }));

    expect(screen.getByRole('status')).toHaveTextContent('已恢复“午餐”。');
    const dinnerRow = screen.getByText('晚餐').closest('article') as HTMLElement;
    expect(within(dinnerRow).getByRole('button', { name: '恢复' })).toHaveFocus();
  });

  it('恢复最后一项后列表为空时,把焦点交给成功提示', () => {
    resetStore({ trashedAccounts: [] });
    useFinanceStore.setState({ trashedTransactions: [trashedTransaction()] });

    render(<RecycleBinPage />);
    fireEvent.click(within(restoreRow()).getByRole('button', { name: '恢复' }));

    expect(screen.getByRole('status')).toHaveTextContent('已恢复“午餐”。');
    expect(screen.getByRole('status')).toHaveFocus();
  });

  /*
   * 提示是页面内的一条,不是阻塞对话框 —— 所以它可以被关掉,
   * 而且关掉之后不留下占位(这是换成页面内提示之后新增的能力)。
   */
  it('说明可以关掉,关掉后不再占位', () => {
    resetStore({
      trashedAccounts: [account('acc-blocked')],
      transactions: [transaction('tx-1', 'acc-blocked')]
    });

    render(<RecycleBinPage />);
    confirmClear();
    expect(screen.getByRole('status')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('弹层里取消时什么都不发生', () => {
    resetStore({ trashedAccounts: [account('acc-free')] });

    render(<RecycleBinPage />);
    fireEvent.click(screen.getByRole('button', { name: /清空回收站/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useFinanceStore.getState().trashedAccounts).toHaveLength(1);
  });

  it('彻底删除也要先确认,确认后才真的删掉', () => {
    resetStore({ trashedAccounts: [] });
    useFinanceStore.setState({ trashedCategories: [category('cat-trash', '猫零食')] });

    render(<RecycleBinPage />);
    fireEvent.click(screen.getByRole('button', { name: '彻底删除' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('猫零食');
    expect(useFinanceStore.getState().trashedCategories).toHaveLength(1);

    fireEvent.click(within(dialog).getByRole('button', { name: '彻底删除' }));

    expect(useFinanceStore.getState().trashedCategories).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent('已彻底删除“猫零食”。');
    expect(screen.getByRole('status')).toHaveFocus();
  });
});
