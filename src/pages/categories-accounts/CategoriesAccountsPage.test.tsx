import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CategoriesAccountsPage } from './CategoriesAccountsPage';
import { GENERAL_ACCOUNT_TYPES } from '../../features/accounts/model/accountTypes';
import { ALIPAY_LOGO_URL, WECHAT_LOGO_URL } from '../../shared/config/brandAssets';

const financeStoreMock = {
  state: {
    categories: [],
    accounts: [
      {
        id: 'acc-alipay',
        name: '支付宝',
        type: 'virtual',
        initialBalance: 630.73,
        balance: 630.73,
        sortOrder: 1
      },
      {
        id: 'acc-wechat',
        name: '微信',
        type: 'virtual',
        initialBalance: 901.53,
        balance: 901.53,
        sortOrder: 2
      },
      {
        id: 'acc-bank',
        name: '邮政银行卡',
        type: 'debit',
        initialBalance: 3756.59,
        balance: 3756.59,
        sortOrder: 3
      }
    ],
    transactions: [],
    addCategory: vi.fn(),
    updateCategory: vi.fn(),
    reorderCategories: vi.fn(),
    removeCategory: vi.fn(),
    restoreCategory: vi.fn(),
    addAccount: vi.fn(),
    addTransaction: vi.fn(),
    updateTransaction: vi.fn(),
    updateAccountBalance: vi.fn(),
    reorderAccounts: vi.fn(),
    removeAccount: vi.fn(),
    restoreAccount: vi.fn()
  }
};

vi.mock('../../shared/store/useFinanceStore', async () => {
  // 重名判定要用真实实现:这条逻辑一旦和 store 走偏,
  // 界面就会在「没创建成功」的时候清空输入框,让人以为建好了。
  const actual = await vi.importActual<typeof import('../../shared/store/useFinanceStore')>(
    '../../shared/store/useFinanceStore'
  );
  return {
    findDuplicateCategory: actual.findDuplicateCategory,
    useFinanceStore: (selector: (state: typeof financeStoreMock.state) => unknown) =>
      selector(financeStoreMock.state)
  };
});

describe('CategoriesAccountsPage', () => {
  beforeEach(() => {
    financeStoreMock.state.updateAccountBalance.mockClear();
  });

  it('includes hidden accounts in totals and searches beyond the first eight', async () => {
    const previous = financeStoreMock.state.accounts;
    try {
      financeStoreMock.state.accounts = Array.from({ length: 9 }, (_, i) => ({
        ...previous[0],
        id: String(i),
        sortOrder: i,
        name: 'Bank' + i,
        balance: i === 8 ? -1 : 10
      }));
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <CategoriesAccountsPage />
        </MemoryRouter>
      );
      await user.click(screen.getByRole('button', { name: /资金账户 9/ }));
      expect(screen.queryByText('Bank8')).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.getByText('¥79.00')).toBeInTheDocument();
      await user.type(screen.getByRole('searchbox'), 'Bank8');
      expect(screen.getByText('Bank8')).toBeInTheDocument();
      expect(screen.getByText('¥79.00')).toBeInTheDocument();
      const status = screen.getByRole('status');
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(status).toHaveTextContent('找到 1 个匹配结果');
      await user.clear(screen.getByRole('searchbox'));
      await user.type(screen.getByRole('searchbox'), 'zzzz-no-match');
      expect(screen.getByRole('status')).toHaveTextContent('找到 0 个匹配结果');
      expect(screen.getByText(/没有匹配结果/)).toBeInTheDocument();
    } finally {
      financeStoreMock.state.accounts = previous;
    }
  });

  it('validates duplicate names and precise opening balances with offline presets', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    try {
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <CategoriesAccountsPage />
        </MemoryRouter>
      );
      await user.click(screen.getByRole('button', { name: /资金账户 3/ }));
      await user.click(screen.getByRole('button', { name: /新增账户/ }));
      const save = screen.getByRole('button', { name: '保存账户' });
      const nameInput = screen.getByLabelText('账户名称');
      await user.click(screen.getByRole('button', { name: '支付宝' }));
      await user.click(save);
      expect(screen.getByRole('alert')).toHaveTextContent('已存在');
      expect(screen.getByRole('alert')).toHaveAttribute('id', 'account-create-error');
      expect(nameInput).toHaveAttribute('aria-invalid', 'true');
      expect(nameInput).toHaveAttribute('aria-describedby', 'account-create-error');
      expect(nameInput).toHaveFocus();
      await user.click(screen.getByRole('button', { name: '招商银行' }));
      const amount = screen.getByLabelText('初始余额');
      await user.type(amount, '123.456');
      await user.click(save);
      expect(screen.getByRole('alert')).toHaveTextContent('小数');
      expect(amount).toHaveAttribute('aria-invalid', 'true');
      expect(amount).toHaveAttribute('aria-describedby', 'account-create-error');
      expect(amount).toHaveFocus();
      await user.type(amount, '{Backspace}');
      await user.click(save);
      expect(financeStoreMock.state.addAccount).toHaveBeenCalledWith('招商银行', 'debit', 123.45);
      const toast = document.querySelector('.toast') as HTMLElement;
      expect(toast).toHaveTextContent('已新增账户“招商银行”。');
      expect(toast).toHaveFocus();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('新增账户未选类型时标出类型字段并聚焦', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    try {
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <CategoriesAccountsPage />
        </MemoryRouter>
      );
      await user.click(screen.getByRole('button', { name: /资金账户 3/ }));
      await user.click(screen.getByRole('button', { name: /新增账户/ }));
      await user.type(screen.getByLabelText('账户名称'), '测试新账户');
      await user.click(screen.getByRole('button', { name: '保存账户' }));

      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('请选择账户类型后再添加账户。');
      expect(alert).toHaveAttribute('id', 'account-create-error');
      const typeSelect = screen.getByLabelText('账户类型');
      expect(typeSelect).toHaveAttribute('aria-invalid', 'true');
      expect(typeSelect).toHaveAttribute('aria-describedby', 'account-create-error');
      expect(typeSelect).toHaveFocus();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses the top-right balance as the only balance edit entry', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: /资金账户 3/ }));

    await screen.findByRole(
      'button',
      { name: 'account-balance-display-acc-alipay' },
      { timeout: 10000 }
    );

    expect(screen.getAllByText('¥630.73')).toHaveLength(1);
    expect(document.querySelector('.account-card-brand-icon')).toHaveAttribute(
      'src',
      ALIPAY_LOGO_URL
    );
    expect(document.querySelectorAll('.account-card-brand-icon')[1]).toHaveAttribute(
      'src',
      WECHAT_LOGO_URL
    );

    await user.dblClick(screen.getByRole('button', { name: 'account-balance-display-acc-alipay' }));

    expect(
      screen.getByRole('spinbutton', { name: 'account-balance-editor-acc-alipay' })
    ).toHaveValue(630.73);
    expect(screen.getByText('保存')).toBeInTheDocument();
    expect(screen.getByText('取消')).toBeInTheDocument();
  });

  it('保存账户余额后给出提示并接管焦点', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: /资金账户 3/ }));
    const display = await screen.findByRole(
      'button',
      { name: 'account-balance-display-acc-alipay' },
      { timeout: 10000 }
    );
    await user.dblClick(display);
    const editor = screen.getByRole('spinbutton', { name: 'account-balance-editor-acc-alipay' });
    await user.clear(editor);
    await user.type(editor, '700');
    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(financeStoreMock.state.updateAccountBalance).toHaveBeenCalledWith('acc-alipay', 700);
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已保存“支付宝”的余额。');
    expect(toast).toHaveFocus();
  });

  it('添加单笔调整后给出提示，缺少分类时说明原因', async () => {
    const originalCategories = financeStoreMock.state.categories;
    const originalTransactions = financeStoreMock.state.transactions;
    const user = userEvent.setup();
    financeStoreMock.state.addTransaction.mockClear();
    try {
      financeStoreMock.state.categories = [
        { id: 'cat-food', name: '餐饮', kind: 'expense' }
      ] as never;
      financeStoreMock.state.transactions = [] as never;
      render(
        <MemoryRouter>
          <CategoriesAccountsPage />
        </MemoryRouter>
      );

      await user.click(screen.getByRole('button', { name: /资金账户 3/ }));
      const tools = document.querySelectorAll(
        'details.account-card-tools'
      )[0] as HTMLDetailsElement;
      tools.open = true;
      const input = within(tools).getByLabelText('单笔调整');
      await user.type(input, '-100');
      await user.click(within(tools).getByRole('button', { name: '添加单笔调整' }));

      expect(financeStoreMock.state.addTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'expense', amount: 100 })
      );
      let toast = document.querySelector('.toast') as HTMLElement;
      expect(toast).toHaveTextContent('已为“支付宝”记录单笔调整 -¥100.00。');
      expect(toast).not.toHaveFocus();

      financeStoreMock.state.categories = [] as never;
      await user.type(input, '20');
      await user.click(within(tools).getByRole('button', { name: '添加单笔调整' }));

      toast = document.querySelector('.toast') as HTMLElement;
      expect(toast).toHaveTextContent('还没有可用的收入或支出分类，请先创建分类。');
      expect(financeStoreMock.state.addTransaction).toHaveBeenCalledTimes(1);
    } finally {
      financeStoreMock.state.categories = originalCategories;
      financeStoreMock.state.transactions = originalTransactions;
    }
  });

  it('uses top tabs to switch between the category and account workspaces', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: '分类与标签管理' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '账户管理' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /资金账户 3/ }));

    expect(screen.getByRole('heading', { name: '账户管理' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '分类与标签管理' })).not.toBeInTheDocument();
  });

  it('新增一级分类表单默认收起,通过紧凑入口展开并创建', async () => {
    const user = userEvent.setup();
    financeStoreMock.state.categories = [];
    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    expect(screen.queryByLabelText('新增分类名称')).not.toBeInTheDocument();
    const expandButton = within(
      document.querySelector('.category-root-create-tools') as HTMLElement
    ).getByRole('button');
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    expect(expandButton).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('category-root-create-form')).toBeNull();
    await user.click(expandButton);
    expect(expandButton).toHaveAttribute('aria-expanded', 'true');
    expect(expandButton).toHaveAttribute('aria-controls', 'category-root-create-form');
    expect(document.getElementById('category-root-create-form')).toHaveClass(
      'category-root-create-form'
    );
    const input = screen.getByLabelText('新增分类名称');
    await user.type(input, '出行');
    await user.click(screen.getByRole('button', { name: '添加' }));

    expect(financeStoreMock.state.addCategory).toHaveBeenCalledWith(
      '出行',
      expect.objectContaining({ kind: 'expense', parentId: undefined })
    );
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已新增分类“出行”。');
    expect(toast).toHaveFocus();
    expect(document.getElementById('category-root-create-form')).toBeNull();
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    expect(expandButton).not.toHaveAttribute('aria-controls');
  });

  it('创建重复分类时播报错误、标出字段并把焦点移回输入框', async () => {
    const originalCategories = financeStoreMock.state.categories;
    const originalTransactions = financeStoreMock.state.transactions;
    const user = userEvent.setup();
    try {
      financeStoreMock.state.categories = [
        { id: 'cat-food', name: '餐饮', kind: 'expense', icon: '🍜' }
      ] as never;
      financeStoreMock.state.transactions = [] as never;
      render(
        <MemoryRouter>
          <CategoriesAccountsPage />
        </MemoryRouter>
      );

      await user.click(
        within(document.querySelector('.category-root-create-tools') as HTMLElement).getByRole(
          'button'
        )
      );
      const input = screen.getByLabelText('新增分类名称');
      await user.type(input, '餐饮');
      await user.click(screen.getByRole('button', { name: '添加' }));

      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('已存在');
      expect(alert).toHaveAttribute('id', 'category-create-error');
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAttribute('aria-describedby', 'category-create-error');
      expect(input).toHaveFocus();

      await user.type(input, '店');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(input).not.toHaveAttribute('aria-invalid');
    } finally {
      financeStoreMock.state.categories = originalCategories;
      financeStoreMock.state.transactions = originalTransactions;
    }
  });

  it('分类按收支分组,并支持给一级分类添加子分类', async () => {
    const user = userEvent.setup();
    financeStoreMock.state.categories = [
      { id: 'cat-food', name: '餐饮', kind: 'expense', icon: '🍜' },
      { id: 'cat-food-takeout', name: '外卖', kind: 'expense', parentId: 'cat-food' },
      { id: 'cat-salary', name: '工资', kind: 'income', icon: '💰' }
    ] as never;
    financeStoreMock.state.transactions = [
      {
        id: 'tx-takeout',
        type: 'expense',
        categoryId: 'cat-food-takeout',
        accountId: 'acc-alipay',
        amount: 36,
        date: '2026-11-10',
        note: '外卖',
        tags: [],
        source: 'manual',
        status: 'completed'
      }
    ] as never;

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('餐饮')).toBeInTheDocument();
    expect(screen.getByText('外卖')).toBeInTheDocument();
    // 一级分类显示子分类的合计,并和点击后的筛选结果一致。
    expect(screen.getByRole('button', { name: '查看分类 餐饮 的 1 条交易' })).toBeInTheDocument();
    expect(screen.queryByText('工资')).not.toBeInTheDocument();

    // 方向键也能在「支出分类 / 收入分类」之间切换,焦点跟随选中项,且只有一个 Tab 停靠点。
    const expenseTab = screen.getByRole('tab', { name: '支出分类' });
    const incomeTab = screen.getByRole('tab', { name: '收入分类' });
    expect(expenseTab).toHaveAttribute('tabindex', '0');
    expect(incomeTab).toHaveAttribute('tabindex', '-1');
    expenseTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(incomeTab).toHaveAttribute('aria-selected', 'true');
    expect(incomeTab).toHaveAttribute('tabindex', '0');
    expect(incomeTab).toHaveFocus();
    expect(screen.getByText('工资')).toBeInTheDocument();
    expect(screen.queryByText('餐饮')).not.toBeInTheDocument();

    await user.keyboard('{ArrowLeft}');
    expect(expenseTab).toHaveAttribute('aria-selected', 'true');
    expect(expenseTab).toHaveFocus();
    await user.click(screen.getByRole('button', { name: '新建子分类' }));
    /*
     * 「+子分类」不再把父级塞进页面顶部的表单再让人滚回去输入 ——
     * 现在点一下就在该分类下方展开输入框,原地输入、提交即建。
     */
    const inlineInput = screen.getByLabelText('在 餐饮 下新增子分类');
    expect(inlineInput).toHaveFocus();

    await user.type(inlineInput, '咖啡奶茶');
    await user.click(screen.getByRole('button', { name: '确认添加子分类' }));

    expect(financeStoreMock.state.addCategory).toHaveBeenCalledWith(
      '咖啡奶茶',
      expect.objectContaining({ parentId: 'cat-food', kind: 'expense' })
    );
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已新增子分类“咖啡奶茶”。');
    expect(toast).not.toHaveFocus();
    expect(screen.getByLabelText('在 餐饮 下新增子分类')).toBeInTheDocument();
  });

  it('内联新增子分类时,输入法组词期间按 Escape 不会关闭输入框', async () => {
    const user = userEvent.setup();
    financeStoreMock.state.categories = [
      { id: 'cat-food', name: '餐饮', kind: 'expense', icon: '🍜' }
    ] as never;
    financeStoreMock.state.transactions = [] as never;

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: '新建子分类' }));
    const inlineInput = screen.getByLabelText('在 餐饮 下新增子分类');
    await user.type(inlineInput, '咖啡');

    fireEvent.keyDown(inlineInput, { key: 'Escape', isComposing: true });
    expect(screen.getByLabelText('在 餐饮 下新增子分类')).toBeInTheDocument();

    fireEvent.keyDown(inlineInput, { key: 'Escape' });
    expect(screen.queryByLabelText('在 餐饮 下新增子分类')).not.toBeInTheDocument();
  });

  it('一级分类重名时给出提示,而不是清空输入框假装成功', async () => {
    const user = userEvent.setup();
    financeStoreMock.state.categories = [
      { id: 'cat-food', name: '餐饮', kind: 'expense', icon: '🍜' }
    ] as never;
    financeStoreMock.state.transactions = [] as never;
    financeStoreMock.state.addCategory.mockClear();

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await screen.findByText('餐饮');
    await user.click(
      within(document.querySelector('.category-root-create-tools') as HTMLElement).getByRole(
        'button'
      )
    );
    const input = screen.getByLabelText('新增分类名称');
    await user.type(input, '餐饮');
    await user.click(screen.getByRole('button', { name: '添加' }));

    /*
     * store 对「同名 + 同父级」是静默复用:过去这里照样清空输入框、
     * 不报任何错,用户会以为自己刚建好了一个分类。
     */
    expect(financeStoreMock.state.addCategory).not.toHaveBeenCalled();
    expect(screen.getByText(/已存在/)).toBeInTheDocument();
    expect(input).toHaveValue('餐饮');
  });

  it('子分类重名时在行内提示,并保留已输入的名字', async () => {
    const user = userEvent.setup();
    financeStoreMock.state.categories = [
      { id: 'cat-food', name: '餐饮', kind: 'expense', icon: '🍜' },
      { id: 'cat-food-takeout', name: '外卖', kind: 'expense', parentId: 'cat-food' }
    ] as never;
    financeStoreMock.state.transactions = [] as never;
    financeStoreMock.state.addCategory.mockClear();

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await screen.findByText('外卖');
    await user.click(screen.getByRole('button', { name: '新建子分类' }));
    const inlineInput = screen.getByLabelText('在 餐饮 下新增子分类');
    await user.type(inlineInput, '外卖');
    await user.click(screen.getByRole('button', { name: '确认添加子分类' }));

    expect(financeStoreMock.state.addCategory).not.toHaveBeenCalled();
    expect(screen.getByText(/已存在/)).toBeInTheDocument();
    expect(inlineInput).toHaveValue('外卖');
  });

  it('分类支持行内改名并调整上级', async () => {
    const user = userEvent.setup();
    financeStoreMock.state.categories = [
      { id: 'cat-food', name: '餐饮', kind: 'expense', icon: '🍜' },
      { id: 'cat-transport', name: '交通', kind: 'expense', icon: '🚇' },
      { id: 'cat-food-takeout', name: '外卖', kind: 'expense', parentId: 'cat-food' }
    ] as never;

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await screen.findByText('外卖');
    await user.click(screen.getAllByRole('button', { name: '编辑' })[1]);
    const nameInput = screen.getByLabelText('重命名分类 外卖');
    expect(nameInput).toHaveValue('外卖');

    await user.clear(nameInput);
    await user.type(nameInput, '外食');
    await user.selectOptions(screen.getByLabelText('设置分类 外卖 的上级'), 'cat-transport');
    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(financeStoreMock.state.updateCategory).toHaveBeenCalledWith('cat-food-takeout', {
      name: '外食',
      parentId: 'cat-transport'
    });
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已保存分类“外食”。');
    expect(toast).toHaveFocus();
  });

  it('改名撞上同级已有分类时拦下来,不做静默合并', async () => {
    const user = userEvent.setup();
    financeStoreMock.state.categories = [
      { id: 'cat-other', name: '其他', kind: 'expense', icon: '📦' },
      { id: 'cat-lunch', name: '午餐外卖', kind: 'expense', icon: '🍜' }
    ] as never;
    financeStoreMock.state.transactions = [] as never;
    financeStoreMock.state.updateCategory.mockClear();

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    const node = (await screen.findByText('午餐外卖')).closest('.category-node') as HTMLElement;
    await user.click(within(node).getByRole('button', { name: '编辑' }));
    const nameInput = screen.getByLabelText('重命名分类 午餐外卖');
    await user.clear(nameInput);
    await user.type(nameInput, '其他');
    await user.click(within(node).getByRole('button', { name: '保存' }));

    /*
     * 过去这里直接写库:界面上立刻出现两个「其他」,
     * 下次载入时 sanitizeCategoriesAndTransactions 再把它俩静默合并,
     * 被合并那个分类下的交易也跟着换了归属。
     */
    expect(financeStoreMock.state.updateCategory).not.toHaveBeenCalled();
    expect(screen.getByText(/已存在/)).toBeInTheDocument();
    // 仍停在改名状态,用户改个名字就能继续。
    expect(screen.getByLabelText('重命名分类 午餐外卖')).toBeInTheDocument();
  });

  it('把子分类挪到已经有同名子分类的上级下时也拦下来', async () => {
    const user = userEvent.setup();
    financeStoreMock.state.categories = [
      { id: 'cat-food', name: '餐饮', kind: 'expense', icon: '🍜' },
      { id: 'cat-food-takeout', name: '外卖', kind: 'expense', parentId: 'cat-food' },
      { id: 'cat-work', name: '工作餐', kind: 'expense', icon: '💼' },
      { id: 'cat-work-takeout', name: '外卖', kind: 'expense', parentId: 'cat-work' }
    ] as never;
    financeStoreMock.state.transactions = [] as never;
    financeStoreMock.state.updateCategory.mockClear();

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await screen.findByText('工作餐');
    const node = screen.getByText('工作餐').closest('.category-node') as HTMLElement;
    const child = Array.from(document.querySelectorAll('.category-node')).find(
      (el) => el.textContent?.includes('外卖') && el !== node
    ) as HTMLElement | undefined;
    if (!child) throw new Error('child category node not found');

    await user.click(within(child).getByRole('button', { name: '编辑' }));
    await user.selectOptions(screen.getByLabelText('设置分类 外卖 的上级'), 'cat-work');
    await user.click(within(child).getByRole('button', { name: '保存' }));

    expect(financeStoreMock.state.updateCategory).not.toHaveBeenCalled();
    expect(screen.getByText(/已存在/)).toBeInTheDocument();
  });

  it('标签支持重命名并同步到交易', async () => {
    const user = userEvent.setup();
    financeStoreMock.state.categories = [] as never;
    financeStoreMock.state.transactions = [
      {
        id: 'tx-coffee',
        type: 'expense',
        categoryId: '',
        accountId: 'acc-alipay',
        amount: 28,
        date: '2026-11-10',
        note: '咖啡',
        tags: ['咖啡', '下午'],
        source: 'manual',
        status: 'completed'
      },
      {
        id: 'tx-food',
        type: 'expense',
        categoryId: '',
        accountId: 'acc-alipay',
        amount: 30,
        date: '2026-11-10',
        note: '午饭',
        tags: ['餐饮'],
        source: 'manual',
        status: 'completed'
      }
    ] as never;

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: /标签库/ }));
    const coffeeLabel = await screen.findByText('#咖啡');
    const coffeeRow = coffeeLabel.closest('li');
    expect(coffeeRow).not.toBeNull();
    await user.click(within(coffeeRow as HTMLElement).getByRole('button', { name: '重命名' }));

    const input = screen.getByLabelText('重命名标签 咖啡');
    await user.clear(input);
    await user.type(input, '下午茶');
    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(financeStoreMock.state.updateTransaction).toHaveBeenCalledWith(
      'tx-coffee',
      expect.objectContaining({ tags: ['下午茶', '下午'] })
    );
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已将标签“咖啡”重命名为“下午茶”。');
    expect(toast).toHaveFocus();
  });

  it('合并标签前未选目标会提示，合并后说明影响了多少条交易', async () => {
    const originalCategories = financeStoreMock.state.categories;
    const originalTransactions = financeStoreMock.state.transactions;
    const user = userEvent.setup();
    financeStoreMock.state.updateTransaction.mockClear();
    try {
      financeStoreMock.state.categories = [] as never;
      financeStoreMock.state.transactions = [
        {
          id: 'tx-a',
          type: 'expense',
          categoryId: '',
          accountId: 'acc-alipay',
          amount: 28,
          date: '2026-11-10',
          note: '咖啡',
          tags: ['咖啡', '下午'],
          source: 'manual',
          status: 'completed'
        },
        {
          id: 'tx-b',
          type: 'expense',
          categoryId: '',
          accountId: 'acc-alipay',
          amount: 18,
          date: '2026-11-10',
          note: '奶茶',
          tags: ['咖啡'],
          source: 'manual',
          status: 'completed'
        },
        {
          id: 'tx-c',
          type: 'expense',
          categoryId: '',
          accountId: 'acc-alipay',
          amount: 12,
          date: '2026-11-10',
          note: '点心',
          tags: ['下午'],
          source: 'manual',
          status: 'completed'
        }
      ] as never;

      render(
        <MemoryRouter>
          <CategoriesAccountsPage />
        </MemoryRouter>
      );

      await user.click(screen.getByRole('button', { name: /标签库/ }));
      const coffeeRow = (await screen.findByText('#咖啡')).closest('li') as HTMLElement;
      const mergeButton = within(coffeeRow).getByRole('button', { name: '合并' });

      await user.click(mergeButton);
      expect(document.querySelector('.toast')).toHaveTextContent('请先选择要合并到的标签。');
      expect(document.querySelector('.toast')).not.toHaveFocus();
      expect(financeStoreMock.state.updateTransaction).not.toHaveBeenCalled();

      await user.selectOptions(screen.getByLabelText('选择 咖啡 的合并目标'), '下午');
      await user.click(mergeButton);

      expect(financeStoreMock.state.updateTransaction).toHaveBeenCalledWith(
        'tx-a',
        expect.objectContaining({ tags: ['下午'] })
      );
      expect(financeStoreMock.state.updateTransaction).toHaveBeenCalledWith(
        'tx-b',
        expect.objectContaining({ tags: ['下午'] })
      );
      expect(financeStoreMock.state.updateTransaction).not.toHaveBeenCalledWith(
        'tx-c',
        expect.anything()
      );
      const toast = document.querySelector('.toast') as HTMLElement;
      expect(toast).toHaveTextContent('已将标签“咖啡”合并到“下午”，影响 2 条交易。');
      expect(toast).toHaveFocus();
      expect(screen.getByLabelText('选择 咖啡 的合并目标')).toHaveValue('');
    } finally {
      financeStoreMock.state.categories = originalCategories;
      financeStoreMock.state.transactions = originalTransactions;
    }
  });

  it('移除标签后提示影响了多少条交易,并把焦点收到提示上', async () => {
    const originalCategories = financeStoreMock.state.categories;
    const originalTransactions = financeStoreMock.state.transactions;
    const user = userEvent.setup();
    financeStoreMock.state.updateTransaction.mockClear();
    try {
      financeStoreMock.state.categories = [] as never;
      financeStoreMock.state.transactions = [
        {
          id: 'tx-coffee',
          type: 'expense',
          categoryId: '',
          accountId: 'acc-alipay',
          amount: 28,
          date: '2026-11-10',
          note: '咖啡',
          tags: ['咖啡', '下午'],
          source: 'manual',
          status: 'completed'
        },
        {
          id: 'tx-tea',
          type: 'expense',
          categoryId: '',
          accountId: 'acc-alipay',
          amount: 18,
          date: '2026-11-10',
          note: '奶茶',
          tags: ['咖啡'],
          source: 'manual',
          status: 'completed'
        }
      ] as never;

      render(
        <MemoryRouter>
          <CategoriesAccountsPage />
        </MemoryRouter>
      );

      await user.click(screen.getByRole('button', { name: /标签库/ }));
      const coffeeLabel = await screen.findByText('#咖啡');
      const coffeeRow = coffeeLabel.closest('li') as HTMLElement;
      await user.click(within(coffeeRow).getByRole('button', { name: '删除标签 咖啡' }));
      const dialog = screen.getByRole('dialog', { name: '确认移除标签' });
      await user.click(within(dialog).getByRole('button', { name: '确认移除' }));

      expect(financeStoreMock.state.updateTransaction).toHaveBeenCalledWith(
        'tx-coffee',
        expect.objectContaining({ tags: ['下午'] })
      );
      expect(financeStoreMock.state.updateTransaction).toHaveBeenCalledWith(
        'tx-tea',
        expect.objectContaining({ tags: [] })
      );
      expect(document.querySelector('.toast')).toHaveTextContent('已从 2 条交易中移除标签“咖啡”。');
      expect(document.querySelector('.toast')).toHaveFocus();
    } finally {
      financeStoreMock.state.categories = originalCategories;
      financeStoreMock.state.transactions = originalTransactions;
    }
  });
  describe('两级分类的折叠', () => {
    const rootCategory = {
      id: 'cat-food',
      name: '餐饮',
      kind: 'expense',
      icon: '🍜',
      sortOrder: 1
    };
    const childCategory = {
      id: 'cat-lunch',
      name: '午餐外卖',
      kind: 'expense',
      parentId: 'cat-food',
      sortOrder: 2
    };
    const plainCategory = { id: 'cat-traffic', name: '交通', kind: 'expense', sortOrder: 3 };

    beforeEach(() => {
      window.localStorage.clear();
      financeStoreMock.state.categories = [rootCategory, childCategory, plainCategory] as never;
    });

    function renderTreePage() {
      return render(
        <MemoryRouter>
          <CategoriesAccountsPage />
        </MemoryRouter>
      );
    }

    it('分类较多时切换布局保留折叠状态，按子分类搜索时展开匹配组', async () => {
      const user = userEvent.setup();
      financeStoreMock.state.categories = [
        rootCategory,
        childCategory,
        ...Array.from({ length: 20 }, (_, i) => ({
          ...plainCategory,
          id: `other-${i}`,
          name: `其他${i}`,
          sortOrder: i + 3
        }))
      ] as never;
      const { container } = renderTreePage();
      expect(await screen.findByRole('button', { name: '分栏视图' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      await user.click(screen.getByRole('button', { name: '收起 餐饮 的子分类' }));
      await user.click(screen.getByRole('button', { name: '列表视图' }));
      expect(container.querySelector('.category-tree')).toHaveClass('is-list');
      expect(screen.queryByText('午餐外卖')).toBeNull();
      await user.type(screen.getByRole('searchbox'), '外卖');
      expect(container.querySelectorAll('.category-group')).toHaveLength(1);
      expect(screen.getByText('午餐外卖')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('找到 1 个匹配结果');
      await user.click(screen.getByRole('button', { name: '分栏视图' }));
      await user.clear(screen.getByRole('searchbox'));
      expect(screen.queryByRole('status')).toBeNull();
      expect(container.querySelectorAll('.category-group')).toHaveLength(21);
      expect(screen.queryByText('午餐外卖')).toBeNull();
    });

    it('有子分类的一级分类是整行可点的折叠控件', async () => {
      const user = userEvent.setup();
      renderTreePage();

      // 页面用 120ms 的骨架屏计时器,这里要等它结束
      const toggle = await screen.findByRole('button', { name: '收起 餐饮 的子分类' });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(toggle).toHaveAttribute('aria-controls', 'category-children-cat-food');
      expect(screen.getByText('午餐外卖')).toBeInTheDocument();

      await user.click(toggle);

      expect(screen.getByRole('button', { name: '展开 餐饮 的子分类' })).toHaveAttribute(
        'aria-expanded',
        'false'
      );
      expect(screen.queryByText('午餐外卖')).not.toBeInTheDocument();
    });

    it('没有子分类的分类默认收起,但仍可点开', async () => {
      renderTreePage();
      expect(await screen.findByText('交通')).toBeInTheDocument();
      /*
       * 有意的行为变更:一级分类**一律**可点开,即使当前没有子分类 ——
       * 否则「想给交通加子分类」只能跑回页面顶部,而这一行既不可点、
       * 也看不出能往下挂东西。没有子分类的默认收起,点开才展开并给出提示。
       */
      expect(screen.getByRole('button', { name: '展开 交通 的子分类' })).toHaveAttribute(
        'aria-expanded',
        'false'
      );
    });

    it('折叠状态写入本地,重新进入页面仍然收起', async () => {
      const user = userEvent.setup();
      renderTreePage();

      await user.click(await screen.findByRole('button', { name: '收起 餐饮 的子分类' }));
      expect(window.localStorage.getItem('ledgerflow-category-collapse-state-v1')).toBe(
        JSON.stringify(['cat-food'])
      );

      cleanup();
      renderTreePage();

      expect(await screen.findByRole('button', { name: '展开 餐饮 的子分类' })).toHaveAttribute(
        'aria-expanded',
        'false'
      );
      expect(screen.queryByText('午餐外卖')).not.toBeInTheDocument();
    });

    it('本地存了非数组的脏数据也不会崩', async () => {
      window.localStorage.setItem('ledgerflow-category-collapse-state-v1', '{"not":"an array"}');
      renderTreePage();
      expect(await screen.findByText('午餐外卖')).toBeInTheDocument();
    });
  });
});

/*
 * 电子钱包必须出现在「资金账户」列表里。
 *
 * 这条盯的是一个真实漏网:页面用 GENERAL_ACCOUNT_TYPES 过滤列表,而它是在
 * 2026-02 写的(当时把 credit/liability/receivable 移到还款页),ewallet 是
 * 2026-11 才补进域类型的 —— 于是支付宝、微信钱包这类账户在「账户与分类」里
 * 完全不显示:看不到、改不了名、也删不掉。
 *
 * 原有用例的 fixture 把支付宝/微信写成 type: 'virtual'(在允许列表内),
 * 正好掩盖了这个问题,所以这里显式用 'ewallet'。
 */
it('电子钱包(ewallet)账户出现在资金账户列表里', async () => {
  const user = userEvent.setup();
  const originalAccounts = financeStoreMock.state.accounts;
  financeStoreMock.state.accounts = [
    {
      id: 'acc-ewallet',
      name: '支付宝',
      type: 'ewallet',
      initialBalance: 100,
      balance: 100,
      sortOrder: 1
    },
    {
      id: 'acc-cash',
      name: '现金',
      type: 'cash',
      initialBalance: 50,
      balance: 50,
      sortOrder: 2
    }
  ] as never;

  try {
    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    // 两个都算「资金账户」,tab 上的计数应当为 2
    await user.click(await screen.findByRole('button', { name: /资金账户 2/ }));
    expect(await screen.findByText('支付宝')).toBeInTheDocument();
    // 「现金」既是账户名也是类型标签,用 getAllByText 避免重名歧义
    expect(screen.getAllByText('现金').length).toBeGreaterThan(0);
    // 类型标签用「电子钱包」,而不是原始英文枚举
    expect(screen.getByText('电子钱包')).toBeInTheDocument();
  } finally {
    financeStoreMock.state.accounts = originalAccounts;
  }
});

/*
 * 「新增账户」下拉必须包含所有能被管理的账户类型。
 *
 * 这条盯的是反方向的漏网:列表按 GENERAL_ACCOUNT_TYPES 过滤,而下拉是手写的四个
 * <option>,少了 ewallet —— 于是这类账户看得见、能改名、能删除,却**没有任何入口
 * 能新建**(2026-11-29 修:下拉改为由那份清单生成)。
 */
it('新增账户的下拉能选到所有可管理的账户类型', async () => {
  const user = userEvent.setup();

  render(
    <MemoryRouter>
      <CategoriesAccountsPage />
    </MemoryRouter>
  );

  await user.click(await screen.findByRole('button', { name: /资金账户 3/ }));
  await user.click(await screen.findByRole('button', { name: /新增账户/ }));

  const select = screen.getByRole('combobox', { name: '账户类型' });
  const optionValues = within(select)
    .getAllByRole('option')
    .map((option) => (option as HTMLOptionElement).value);

  // 第一项是「请选择类型」的占位空值;其余必须与可管理类型一一对应、顺序一致
  expect(optionValues).toEqual(['', ...GENERAL_ACCOUNT_TYPES]);
  // 具体回归项:电子钱包曾经只出现在列表里、不在这个下拉里
  expect(screen.getByRole('option', { name: /电子钱包/ })).toBeInTheDocument();
});

it('带 highlight 参数时自动切到资金账户、展开全部并高亮定位目标卡片', async () => {
  const originalAccounts = financeStoreMock.state.accounts;
  const originalScroll = Element.prototype.scrollIntoView;
  const scrollMock = vi.fn();
  Element.prototype.scrollIntoView = scrollMock;
  try {
    financeStoreMock.state.accounts = Array.from({ length: 9 }, (_, index) => ({
      id: `acc-${index}`,
      name: `Bank${index}`,
      type: 'virtual',
      initialBalance: 10,
      balance: 10,
      sortOrder: index + 1
    }));
    render(
      <MemoryRouter initialEntries={['/categories-accounts?highlight=acc-8']}>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(document.getElementById('account-card-acc-8')).toBeTruthy();
    });
    expect(screen.getByText('Bank8')).toBeInTheDocument();
    expect(document.getElementById('account-card-acc-8')?.className).toContain('is-highlighted');
    await waitFor(() => {
      expect(scrollMock).toHaveBeenCalled();
    });
  } finally {
    financeStoreMock.state.accounts = originalAccounts;
    Element.prototype.scrollIntoView = originalScroll;
  }
});

it('删除账户后提示已移入回收站,并可在提示消失前撤销恢复', async () => {
  const user = userEvent.setup();
  financeStoreMock.state.removeAccount.mockClear();
  financeStoreMock.state.restoreAccount.mockClear();

  render(
    <MemoryRouter>
      <CategoriesAccountsPage />
    </MemoryRouter>
  );

  await user.click(await screen.findByRole('button', { name: /资金账户 3/ }));
  const card = document.getElementById('account-card-acc-alipay') as HTMLElement;
  await user.click(within(card).getByText('管理'));
  await user.click(within(card).getByRole('button', { name: '删除' }));

  const dialog = screen.getByRole('dialog', { name: '确认移入回收站' });
  await user.click(within(dialog).getByRole('button', { name: '移入回收站' }));

  expect(financeStoreMock.state.removeAccount).toHaveBeenCalledWith('acc-alipay');
  expect(document.querySelector('.toast')).toHaveTextContent('“支付宝”已移入回收站。');
  expect(document.querySelector('.toast')).toHaveFocus();

  await user.click(screen.getByRole('button', { name: '撤销' }));

  expect(financeStoreMock.state.restoreAccount).toHaveBeenCalledWith('acc-alipay');
  expect(document.querySelector('.toast')).toHaveTextContent('已恢复“支付宝”。');
  expect(document.querySelector('.toast')).toHaveFocus();
  expect(screen.queryByRole('button', { name: '撤销' })).toBeNull();
});

it('删除没有子分类和交易的分类可直接撤销恢复', async () => {
  const originalCategories = financeStoreMock.state.categories;
  const originalTransactions = financeStoreMock.state.transactions;
  const user = userEvent.setup();
  financeStoreMock.state.removeCategory.mockClear();
  financeStoreMock.state.restoreCategory.mockClear();
  try {
    financeStoreMock.state.categories = [
      { id: 'cat-travel', name: '出行', kind: 'expense', icon: '🚗' }
    ] as never;
    financeStoreMock.state.transactions = [] as never;

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    const moreToggle = screen.getByRole('button', { name: '出行 的更多操作' });
    expect(moreToggle).toHaveAttribute('aria-expanded', 'false');
    expect(moreToggle).not.toHaveAttribute('aria-controls');
    await user.click(moreToggle);
    expect(moreToggle).toHaveAttribute('aria-expanded', 'true');
    expect(moreToggle).toHaveAttribute('aria-controls', 'category-secondary-actions-cat-travel');
    expect(
      screen.getByRole('button', { name: '删除' }).closest('.category-secondary-actions')
    ).toHaveAttribute('id', 'category-secondary-actions-cat-travel');
    await user.click(screen.getByRole('button', { name: '删除' }));
    const dialog = screen.getByRole('dialog', { name: '确认移入回收站' });
    await user.click(within(dialog).getByRole('button', { name: '移入回收站' }));

    expect(financeStoreMock.state.removeCategory).toHaveBeenCalledWith('cat-travel');
    expect(document.querySelector('.toast')).toHaveTextContent('“出行”已移入回收站。');
    await user.click(screen.getByRole('button', { name: '撤销' }));
    expect(financeStoreMock.state.restoreCategory).toHaveBeenCalledWith('cat-travel');
    expect(document.querySelector('.toast')).toHaveTextContent('已恢复“出行”。');
  } finally {
    financeStoreMock.state.categories = originalCategories;
    financeStoreMock.state.transactions = originalTransactions;
  }
});

it('删除带子分类的分类时不提供一键撤销,避免只恢复父分类造成误解', async () => {
  const originalCategories = financeStoreMock.state.categories;
  const originalTransactions = financeStoreMock.state.transactions;
  const user = userEvent.setup();
  financeStoreMock.state.removeCategory.mockClear();
  financeStoreMock.state.restoreCategory.mockClear();
  try {
    financeStoreMock.state.categories = [
      { id: 'cat-food', name: '餐饮', kind: 'expense', icon: '🍜' },
      { id: 'cat-food-takeout', name: '外卖', kind: 'expense', parentId: 'cat-food' }
    ] as never;
    financeStoreMock.state.transactions = [] as never;

    render(
      <MemoryRouter>
        <CategoriesAccountsPage />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: '餐饮 的更多操作' }));
    await user.click(screen.getByRole('button', { name: '删除' }));
    const dialog = screen.getByRole('dialog', { name: '确认移入回收站' });
    await user.click(within(dialog).getByRole('button', { name: '移入回收站' }));

    expect(financeStoreMock.state.removeCategory).toHaveBeenCalledWith('cat-food');
    expect(document.querySelector('.toast')).toHaveTextContent('“餐饮”已移入回收站。');
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull();
    expect(financeStoreMock.state.restoreCategory).not.toHaveBeenCalled();
  } finally {
    financeStoreMock.state.categories = originalCategories;
    financeStoreMock.state.transactions = originalTransactions;
  }
});
