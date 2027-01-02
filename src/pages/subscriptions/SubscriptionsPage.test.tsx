import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubscriptionItem } from '../../entities/subscription/types';
import type { Category } from '../../entities/category/types';
import type { TransactionItem } from '../../entities/transaction/types';
import { SubscriptionsPage } from './SubscriptionsPage';

/**
 * 订阅管理页原来没有测试。这里钉住本次调整的四处行为:
 *
 * 1. 概览药丸从「死统计」变成**可点筛选**(点「已到期」只显示已到期)
 * 2. 「只看待处理」筛出已到期 + 即将到期
 * 3. 筛选无匹配时给专门空态,并能一键回到全部
 * 4. 卡片操作收敛:默认只有主操作 + 「更多」;表单默认收起
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { resolvedLanguage: 'zh' }, t: (key: string) => key })
}));

const financeStoreMock = vi.hoisted(() => ({
  state: {
    subscriptions: [] as SubscriptionItem[],
    accounts: [] as never[],
    transactions: [] as TransactionItem[],
    categories: [] as Category[],
    addSubscription: vi.fn(),
    updateSubscription: vi.fn(),
    removeSubscription: vi.fn(),
    restoreSubscription: vi.fn(),
    generateSubscriptionTransaction: vi.fn()
  }
}));

vi.mock('../../shared/store/useFinanceStore', () => ({
  useFinanceStore: (selector: (state: typeof financeStoreMock.state) => unknown) =>
    selector(financeStoreMock.state)
}));

function subscription(
  id: string,
  name: string,
  status: SubscriptionItem['status'],
  overrides: Partial<SubscriptionItem> = {}
): SubscriptionItem {
  return {
    id,
    name,
    kind: 'digital',
    amount: 15,
    currency: 'CNY',
    billingCycle: 'monthly',
    status,
    renewalDate: '2026-11-20',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides
  };
}

function renderPage() {
  return render(
    <MemoryRouter>
      <SubscriptionsPage />
    </MemoryRouter>
  );
}

describe('SubscriptionsPage', () => {
  beforeEach(() => {
    financeStoreMock.state = {
      transactions: [] as TransactionItem[],
      categories: [] as Category[],
      subscriptions: [
        subscription('sub-expired', 'Spotify Premium', 'expired'),
        subscription('sub-due', 'iCloud+ 200GB', 'due-soon'),
        subscription('sub-active', 'Netflix 标准版', 'active')
      ],
      accounts: [],
      addSubscription: vi.fn(),
      updateSubscription: vi.fn(),
      removeSubscription: vi.fn(),
      restoreSubscription: vi.fn(),
      generateSubscriptionTransaction: vi.fn()
    };
  });

  it('概览药丸是可点的筛选按钮,点击后只显示该状态的订阅', () => {
    renderPage();

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('当前显示 3 条订阅');

    const summaryGroup = screen.getByRole('group', { name: '订阅概览' });
    const expiredPill = within(summaryGroup).getByRole('button', { name: /已到期/ });
    expect(expiredPill).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('region', { name: '订阅快速概览' })).toBeInTheDocument();
    expect(screen.getAllByRole('group', { name: '订阅摘要' })).toHaveLength(3);
    expect(screen.getByText('Spotify Premium')).toBeInTheDocument();
    expect(screen.getByText('Netflix 标准版')).toBeInTheDocument();

    fireEvent.click(expiredPill);

    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('当前显示 1 条订阅');
    expect(screen.getByRole('button', { name: /已到期/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Spotify Premium')).toBeInTheDocument();
    expect(screen.queryByText('Netflix 标准版')).not.toBeInTheDocument();
  });

  it('「只看待处理」会筛出已到期与即将到期', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: '只看待处理' }));

    expect(screen.getByText('Spotify Premium')).toBeInTheDocument();
    expect(screen.getByText('iCloud+ 200GB')).toBeInTheDocument();
    expect(screen.queryByText('Netflix 标准版')).not.toBeInTheDocument();
  });

  it('筛选无匹配时给出专门空态,并可一键回到全部', () => {
    financeStoreMock.state.subscriptions = [subscription('sub-active', 'Netflix 标准版', 'active')];

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /已到期/ }));

    expect(screen.getByRole('status')).toHaveTextContent('当前显示 0 条订阅');
    expect(screen.getByText('这个状态暂时没有订阅')).toBeInTheDocument();
    expect(screen.queryByText('还没有订阅项目')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '看全部订阅' }));
    expect(screen.getByText('Netflix 标准版')).toBeInTheDocument();
  });

  it('卡片默认只有主操作与「更多」,低频操作在菜单里', () => {
    renderPage();

    const card = screen.getByText('Spotify Premium').closest('.subscriptions-card');
    expect(card).not.toBeNull();
    const buttons = within(card as HTMLElement).getAllByRole('button');
    expect(buttons.map((b) => (b.textContent || '').trim())).toEqual(['生成支出', '⋯']);
    expect(within(card as HTMLElement).queryByText('删除')).not.toBeInTheDocument();

    fireEvent.click(
      within(card as HTMLElement).getByRole('button', { name: '更多操作:Spotify Premium' })
    );

    expect(within(card as HTMLElement).getByText('查看支出')).toBeInTheDocument();
    expect(within(card as HTMLElement).getByText('编辑')).toBeInTheDocument();
    expect(within(card as HTMLElement).getByText('删除')).toBeInTheDocument();
  });

  it('「更多」菜单:打开聚焦第一项,方向键移动,Escape 关闭并归还焦点,点击外部关闭', () => {
    renderPage();

    const card = screen.getByText('Spotify Premium').closest('.subscriptions-card') as HTMLElement;
    const trigger = within(card).getByRole('button', { name: '更多操作:Spotify Premium' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    trigger.focus();
    fireEvent.click(trigger);

    const menu = screen.getByRole('menu', { name: '更多操作' });
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((item) => item.textContent?.trim())).toEqual(['查看支出', '编辑', '删除']);
    expect(document.activeElement).toBe(items[0]);

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // 再次打开后,点击菜单外的任意位置也应收起。
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('删除订阅后提示已移入回收站,并可在提示消失前撤销恢复', () => {
    renderPage();

    const card = screen.getByText('Spotify Premium').closest('.subscriptions-card') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: '更多操作:Spotify Premium' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '删除' }));

    const dialog = screen.getByRole('dialog', { name: '移入回收站' });
    fireEvent.click(within(dialog).getByRole('button', { name: '移入回收站' }));

    expect(financeStoreMock.state.removeSubscription).toHaveBeenCalledWith('sub-expired');
    // 清单标题下常驻结果计数状态区,提示条的断言需要限定到 .toast 节点。
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveAttribute('role', 'status');
    expect(toast).toHaveTextContent('“Spotify Premium”已移入回收站。');
    expect(toast).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));

    expect(financeStoreMock.state.restoreSubscription).toHaveBeenCalledWith('sub-expired');
    expect(toast).toHaveTextContent('已恢复“Spotify Premium”。');
    expect(toast).toHaveFocus();
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull();
  });

  it('校验失败时用 alert 播报错误,并把焦点和 aria-invalid 落到出错字段', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '新增订阅' }));
    const form = document.querySelector('form.subscriptions-form') as HTMLFormElement;
    const nameInput = screen.getByLabelText('名称');
    const amountInput = screen.getByLabelText('金额');

    fireEvent.submit(form);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('请输入订阅名称。');
    expect(alert).toHaveAttribute('id', 'subscription-form-error');
    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
    expect(nameInput).toHaveAttribute('aria-describedby', 'subscription-form-error');
    expect(nameInput).toHaveFocus();

    // 开始输入后错误提示与 aria-invalid 一起消失,不留下过期报错。
    fireEvent.change(nameInput, { target: { value: 'Spotify' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(nameInput).not.toHaveAttribute('aria-invalid');

    fireEvent.submit(form);

    expect(screen.getByRole('alert')).toHaveTextContent('订阅金额必须大于 0。');
    expect(amountInput).toHaveAttribute('aria-invalid', 'true');
    expect(amountInput).toHaveFocus();
    expect(nameInput).not.toHaveAttribute('aria-invalid');
  });

  it('新增表单默认收起,点开后才出现模板与字段', () => {
    renderPage();

    expect(screen.queryByText('从常用模板开始')).not.toBeInTheDocument();
    const expandButton = screen.getByRole('button', { name: '新增订阅' });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    expect(expandButton).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('subscription-form-region')).toBeNull();

    fireEvent.click(expandButton);

    expect(screen.getByText('从常用模板开始')).toBeInTheDocument();
    const region = document.getElementById('subscription-form-region');
    expect(region).toHaveClass('subscriptions-form-region');
    expect(region).toContainElement(screen.getByText('从常用模板开始'));
    expect(region?.querySelector('form.subscriptions-form')).toBeTruthy();
    const collapseButton = screen.getByRole('button', { name: '收起表单' });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
    expect(collapseButton).toHaveAttribute('aria-controls', 'subscription-form-region');

    fireEvent.click(collapseButton);
    expect(screen.queryByText('从常用模板开始')).not.toBeInTheDocument();
    expect(document.getElementById('subscription-form-region')).toBeNull();
    const collapsedButton = screen.getByRole('button', { name: '新增订阅' });
    expect(collapsedButton).toHaveAttribute('aria-expanded', 'false');
    expect(collapsedButton).not.toHaveAttribute('aria-controls');
  });

  it('新增与编辑订阅成功后给出就地状态提示', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '新增订阅' }));
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'ChatGPT Plus' } });
    fireEvent.change(screen.getByLabelText('金额'), { target: { value: '20' } });
    fireEvent.submit(document.querySelector('form.subscriptions-form') as HTMLFormElement);

    expect(financeStoreMock.state.addSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'ChatGPT Plus', amount: 20 })
    );
    expect(screen.getByText('已新增订阅“ChatGPT Plus”。')).toHaveAttribute('role', 'status');
    expect(screen.getByLabelText('名称')).toHaveValue('');

    const card = Array.from(document.querySelectorAll<HTMLElement>('.subscriptions-card')).find(
      (node) => node.textContent?.includes('Netflix 标准版')
    ) as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: '更多操作:Netflix 标准版' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '编辑' }));
    const nameInput = screen.getByLabelText('名称');
    expect(nameInput).toHaveValue('Netflix 标准版');
    fireEvent.change(nameInput, { target: { value: 'Netflix 高级版' } });
    fireEvent.submit(document.querySelector('form.subscriptions-form') as HTMLFormElement);

    expect(financeStoreMock.state.updateSubscription).toHaveBeenCalledWith(
      'sub-active',
      expect.objectContaining({ name: 'Netflix 高级版' })
    );
    expect(screen.getByText('已保存“Netflix 高级版”的修改。')).toHaveAttribute('role', 'status');
  });

  it('订阅目录支持搜索、分类筛选并把图标与价格预填到表单', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '新增订阅' }));
    expect(screen.getByText(/价格核对：2027-01-01/)).toBeInTheDocument();
    const catalog = screen.getByLabelText('订阅预设模板');
    expect(catalog).toHaveAttribute('role', 'group');

    const search = screen.getByLabelText('搜索订阅服务');
    fireEvent.change(search, { target: { value: 'ChatGPT' } });
    expect(within(catalog).getByRole('button', { name: /ChatGPT Plus/ })).toBeInTheDocument();
    expect(
      within(catalog).queryByRole('button', { name: /Netflix 标准版/ })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /ChatGPT Plus/ }));
    expect(screen.getByLabelText('名称')).toHaveValue('ChatGPT Plus');
    expect(screen.getByLabelText('币种')).toHaveValue('USD');
    expect(screen.getByLabelText('金额')).toHaveValue(20);

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('按订阅类别筛选'), { target: { value: 'ai' } });
    expect(screen.getByText('共 4 个服务')).toBeInTheDocument();
    expect(within(catalog).getByRole('button', { name: /Claude Pro/ })).toBeInTheDocument();
    expect(
      within(catalog).queryByRole('button', { name: /Netflix 标准版/ })
    ).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'zzzz' } });
    expect(screen.getByText('没有匹配的订阅服务，试试其他关键词或类别。')).toBeInTheDocument();
  });

  /*
   * store 的重复保护是对的(同一天同一订阅只记一次),但它返回的是**已有那笔**的 id。
   * 页面原先不区分 duplicated,直接导航到那笔交易的**编辑页** —— 用户双击一下
   * 就被丢进一个已有记录的编辑表单,既没被告知「没有重复记账」,也容易顺手改掉它。
   */
  it('重复生成时说明「今天已经生成过」,不再静默跳进那笔交易的编辑页', () => {
    financeStoreMock.state.generateSubscriptionTransaction.mockReturnValue({
      transactionId: 'tx-existing',
      duplicated: true
    });

    renderPage();
    fireEvent.click(screen.getAllByRole('button', { name: '生成支出' })[0]);

    expect(
      screen.getByText(/今天已经为「Spotify Premium」生成过支出,没有重复记账。/)
    ).toBeInTheDocument();
    // 没有跳走:订阅清单还在页面上。
    expect(screen.getByText('Spotify Premium')).toBeInTheDocument();
  });

  it('正常生成后不显示「已生成过」提示', () => {
    financeStoreMock.state.generateSubscriptionTransaction.mockReturnValue({
      transactionId: 'tx-new',
      duplicated: false
    });

    renderPage();
    fireEvent.click(screen.getAllByRole('button', { name: '生成支出' })[0]);

    expect(screen.queryByText(/已经为「Spotify Premium」生成过支出/)).not.toBeInTheDocument();
  });
});

/*
 * 「加了订阅就有提醒」是个很容易产生的误解:状态是拿 `expireDate || renewalDate` 算的,
 * 两个都空就永远是「正常」,首页「未来与待办」也会跳过它(那里要求有日期才排期)。
 * 所以表单在日期都空时要讲清后果 —— 但不挡保存,用户有权只记成本。
 */
describe('订阅表单的日期提醒', () => {
  beforeEach(() => {
    financeStoreMock.state = {
      transactions: [] as TransactionItem[],
      categories: [] as Category[],
      subscriptions: [subscription('sub-active', 'Netflix 标准版', 'active')],
      accounts: [],
      addSubscription: vi.fn(),
      updateSubscription: vi.fn(),
      removeSubscription: vi.fn(),
      restoreSubscription: vi.fn(),
      generateSubscriptionTransaction: vi.fn()
    };
  });

  it('两个日期都空时说清「没有日期就不会提醒」', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: '新增订阅' }));

    expect(screen.getByText(/没有日期就不会提醒/)).toBeInTheDocument();
  });

  it('表单里已经有日期时不再出现这句话', () => {
    renderPage();

    const card = screen.getByText('Netflix 标准版').closest('.subscriptions-card');
    fireEvent.click(
      within(card as HTMLElement).getByRole('button', { name: '更多操作:Netflix 标准版' })
    );
    fireEvent.click(within(card as HTMLElement).getByText('编辑'));

    // 夹具的续费日是 2026-11-20,不该再提示「没有日期就不会提醒」
    expect(screen.queryByText(/没有日期就不会提醒/)).not.toBeInTheDocument();
  });

  /*
   * 「从账单里找没登记的订阅」入口。
   *
   * 判定用的是共享模型(与助手 find_subscription_candidates 同一份规则)——
   * 所以这里只钉「接线」:按钮能算出候选、加入时会写回订阅、没有候选时说清楚。
   */
  describe('订阅页 · 从账单找没登记的订阅', () => {
    function expense(id: string, note: string, amount = 68) {
      return {
        id,
        type: 'expense' as const,
        categoryId: 'cat-1',
        accountId: 'acc-1',
        amount,
        date: '2026-11-15',
        note,
        tags: [],
        status: 'completed' as const
      };
    }

    it('列出候选,点「加入订阅」后写回订阅并从候选里移除', async () => {
      financeStoreMock.state.transactions = [
        expense('tx-1', '某某视频会员'),
        expense('tx-2', '某某视频会员', 78)
      ];
      renderPage();

      fireEvent.click(screen.getByRole('button', { name: '从账单里找没登记的订阅' }));

      expect(screen.getByText(/某某视频会员/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '加入订阅' }));

      expect(financeStoreMock.state.addSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          name: '某某视频会员',
          kind: 'membership',
          billingCycle: 'monthly'
        })
      );
      // 加过之后就从候选里消失了(不需要用户再点一次关闭)
      await waitFor(() => expect(screen.queryByText(/某某视频会员/)).not.toBeInTheDocument());
    });

    it('没有候选时说清楚,而不是留一个空面板', () => {
      financeStoreMock.state.transactions = [expense('tx-3', '买了一台显示器', 1299)];
      renderPage();

      fireEvent.click(screen.getByRole('button', { name: '从账单里找没登记的订阅' }));

      expect(screen.getByText(/没有找到像订阅/)).toBeInTheDocument();
    });
  });

  it('候选面板可以关掉,关掉后不再占位', () => {
    financeStoreMock.state.transactions = [
      {
        id: 'tx-4',
        type: 'expense' as const,
        categoryId: 'cat-1',
        accountId: 'acc-1',
        amount: 68,
        date: '2026-11-15',
        note: '某某视频会员',
        tags: [],
        status: 'completed' as const
      }
    ];
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: '从账单里找没登记的订阅' }));
    expect(screen.getByText(/某某视频会员/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '关闭' }));

    expect(screen.queryByText(/某某视频会员/)).not.toBeInTheDocument();
  });
});
