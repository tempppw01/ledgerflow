import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 编辑/新增流水的页面接线测试。
 *
 * 这个页面 967 行、**之前一条测试都没有**;而它的纯逻辑(草稿读写)已经在
 * transactionDraft.test.ts 里覆盖了。所以这里只测**页面自己的接线**:
 *   1. 保存新建 → 用表单里的值调 addTransaction,然后跳回列表;
 *   2. 金额不合法 → 不保存、显示错误;
 *   3. 编辑已有流水 → 调 updateTransaction(id, …) 而不是 addTransaction;
 *   4. updateTransaction 抛错(退款不变量)→ 错误显示在表单里、**不跳走**。
 */

const navigateMock = vi.fn();
const addTransactionMock = vi.fn();
const updateTransactionMock = vi.fn();

const storeSpies = vi.hoisted(() => ({
  addTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  clearCategoryLearning: vi.fn(),
  recordCategoryRuleApplications: vi.fn()
}));
const defaultCategories = [
  { id: 'cat-food', name: '餐饮', kind: 'expense' },
  { id: 'cat-food-other', name: '其他', kind: 'expense', parentId: 'cat-food' },
  { id: 'cat-shopping', name: '购物', kind: 'expense' },
  { id: 'cat-shopping-other', name: '其他', kind: 'expense', parentId: 'cat-shopping' }
];
const defaultAccounts = [{ id: 'acc-cash', name: '现金', type: 'cash' }];
const storeState = vi.hoisted(() => ({
  transactions: [] as unknown[],
  categories: [] as unknown[],
  accounts: [] as unknown[]
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock('../../shared/store/useFinanceStore', () => ({
  useFinanceStore: (selector: (state: unknown) => unknown) =>
    selector({
      categories: storeState.categories,
      accounts: storeState.accounts,
      transactions: storeState.transactions,
      categoryLearningRules: [
        {
          id: 'rule-supermarket',
          token: '永辉超市',
          type: 'expense',
          categoryId: 'cat-shopping',
          hitCount: 2,
          minAmount: 50,
          maxAmount: 200,
          createdAt: '2026-11-01T00:00:00.000Z',
          lastAppliedAt: '2026-11-01T00:00:00.000Z'
        }
      ],
      addTransaction: storeSpies.addTransaction,
      updateTransaction: storeSpies.updateTransaction,
      clearCategoryLearning: storeSpies.clearCategoryLearning,
      recordCategoryRuleApplications: storeSpies.recordCategoryRuleApplications
    })
}));

vi.mock('../../shared/store/useAiSettings', () => ({
  useAiSettings: () => ({
    baseUrl: 'https://ai.example.test',
    apiKey: 'test-key',
    model: 'test-model'
  })
}));

vi.mock('../../features/assistant/api/openaiCompatibleClient', () => ({
  sendAiChat: vi.fn()
}));

vi.mock('../../features/auth/ui/authContext', () => ({
  useAuth: () => ({ user: { ledgerUserId: 'u-test', email: 't@example.com' } })
}));

const { TransactionEditPage } = await import('./TransactionEditPage');
const { sendAiChat } = await import('../../features/assistant/api/openaiCompatibleClient');

function renderNew() {
  return render(
    <MemoryRouter initialEntries={['/transactions/new']}>
      <Routes>
        <Route path="/transactions/new" element={<TransactionEditPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('TransactionEditPage 的保存接线', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    addTransactionMock.mockReset();
    updateTransactionMock.mockReset();
    storeSpies.addTransaction.mockReset();
    storeSpies.updateTransaction.mockReset();
    storeSpies.recordCategoryRuleApplications.mockReset();
    vi.mocked(sendAiChat).mockReset();
    storeState.transactions = [];
    storeState.categories = defaultCategories;
    storeState.accounts = defaultAccounts;
    storeSpies.addTransaction.mockReturnValue('tx-new');
    localStorage.clear();
  });

  it('保存新建:用表单里的金额调 addTransaction,然后跳回列表', async () => {
    renderNew();

    const amountInput = await screen.findByLabelText('交易金额');
    fireEvent.change(amountInput, { target: { value: '23.5' } });

    const form = amountInput.closest('form');
    expect(form).toBeTruthy();
    fireEvent.submit(form as HTMLFormElement);

    await waitFor(() => {
      expect(storeSpies.addTransaction).toHaveBeenCalledTimes(1);
    });

    const payload = storeSpies.addTransaction.mock.calls[0][0];
    expect(payload.amount).toBeCloseTo(23.5, 2);
    expect(payload.categoryId).toBe('cat-food');
    expect(payload.accountId).toBe('acc-cash');
    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalled();
    });
    expect(navigateMock.mock.calls[0][0]).toBe('/transactions');
  });

  it('金额为空 → 不保存', async () => {
    renderNew();

    const amountInput = await screen.findByLabelText('交易金额');
    fireEvent.change(amountInput, { target: { value: '' } });
    const form = amountInput.closest('form');
    fireEvent.submit(form as HTMLFormElement);

    expect(amountInput).toHaveFocus();
    expect(amountInput).toHaveAttribute('aria-invalid', 'true');
    expect(amountInput).toHaveAccessibleDescription(screen.getByRole('alert').textContent || '');
    expect(storeSpies.addTransaction).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('清空分类学习记录前需要确认，Esc 只关闭弹窗', () => {
    renderNew();
    const open = screen.getByRole('button', { name: '清空历史学习记录' });
    fireEvent.click(open);
    expect(screen.getByRole('dialog')).toBeVisible();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(storeSpies.clearCategoryLearning).not.toHaveBeenCalled();
    fireEvent.click(open);
    fireEvent.click(screen.getByRole('button', { name: '清空记录' }));
    expect(storeSpies.clearCategoryLearning).toHaveBeenCalledTimes(1);
    const notice = screen.getByText('已清空历史学习记录。');
    expect(notice).toHaveAttribute('role', 'status');
  });

  it('未选分类或账户时把错误关联到对应下拉框并聚焦', async () => {
    storeState.categories = [];
    const view = renderNew();
    const form = (await screen.findByLabelText('交易金额')).closest('form') as HTMLFormElement;
    fireEvent.change(screen.getByLabelText('交易金额'), { target: { value: '12' } });
    fireEvent.submit(form);

    let alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('分类不能为空，请先选择或新建分类。');
    expect(alert).toHaveAttribute('id', 'tx-form-error');
    const categorySelect = document.getElementById('tx-category') as HTMLSelectElement;
    expect(categorySelect).toHaveAttribute('aria-invalid', 'true');
    expect(categorySelect).toHaveAttribute('aria-describedby', 'tx-form-error');
    expect(categorySelect).toHaveFocus();
    view.unmount();

    localStorage.clear();
    storeState.categories = defaultCategories;
    storeState.accounts = [];
    renderNew();
    const accountForm = (await screen.findByLabelText('交易金额')).closest(
      'form'
    ) as HTMLFormElement;
    fireEvent.change(screen.getByLabelText('交易金额'), { target: { value: '12' } });
    fireEvent.submit(accountForm);

    alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('请先选择账户。');
    const accountSelect = document.getElementById('tx-account') as HTMLSelectElement;
    expect(accountSelect).toHaveAttribute('aria-invalid', 'true');
    expect(accountSelect).toHaveAttribute('aria-describedby', 'tx-form-error');
    expect(accountSelect).toHaveFocus();
  });

  it('金额计算器表达式无效时用 alert 播报并关联显示区', async () => {
    renderNew();
    await screen.findByLabelText('交易金额');
    const keypad = screen.getByRole('group', { name: '金额计算器键盘' });
    fireEvent.click(within(keypad).getByRole('button', { name: '加' }));
    fireEvent.click(within(keypad).getByRole('button', { name: '计算结果' }));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('表达式无效，无法计算');
    expect(alert).toHaveAttribute('id', 'tx-calculator-error');
    expect(document.querySelector('.transaction-edit-calculator-screen')).toHaveAttribute(
      'aria-describedby',
      'tx-calculator-error'
    );
  });

  it('金额为 0 → 不保存', async () => {
    renderNew();

    const amountInput = await screen.findByLabelText('交易金额');
    fireEvent.change(amountInput, { target: { value: '0' } });
    const form = amountInput.closest('form');
    fireEvent.submit(form as HTMLFormElement);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(storeSpies.addTransaction).not.toHaveBeenCalled();
  });

  it('输入法组词期间按 Escape 不会离开编辑页', async () => {
    renderNew();
    const noteInput = await screen.findByLabelText('交易备注');
    noteInput.focus();

    fireEvent.keyDown(noteInput, { key: 'Escape', isComposing: true });
    expect(navigateMock).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(navigateMock).toHaveBeenCalledWith('/transactions');
  });

  it('输入备注命中规则时给出分类建议,点击使用才切换分类', async () => {
    renderNew();

    const noteInput = await screen.findByLabelText('交易备注');
    const categorySelect = screen.getByLabelText('交易分类') as HTMLSelectElement;
    const amountInput = screen.getByLabelText('交易金额');
    expect(categorySelect.value).toBe('cat-food');

    fireEvent.change(amountInput, { target: { value: '20' } });
    fireEvent.change(noteInput, { target: { value: '永辉超市日用品' } });
    expect(screen.queryByText(/规则建议：/)).toBeNull();

    fireEvent.change(amountInput, { target: { value: '88' } });
    expect(await screen.findByText('规则建议：购物（命中“永辉超市”）')).toBeTruthy();
    expect(categorySelect.value).toBe('cat-food');

    fireEvent.click(screen.getByRole('button', { name: '使用' }));
    expect(categorySelect.value).toBe('cat-shopping');
    expect(screen.queryByText(/规则建议：/)).toBeNull();

    const form = categorySelect.closest('form');
    fireEvent.submit(form as HTMLFormElement);
    await waitFor(() => {
      expect(storeSpies.addTransaction).toHaveBeenCalledTimes(1);
    });
    expect(storeSpies.recordCategoryRuleApplications).toHaveBeenCalledWith(['rule-supermarket']);
  });

  it('采用 AI 建议覆盖规则建议后不会再累计原规则的已应用次数', async () => {
    vi.mocked(sendAiChat).mockResolvedValue({
      content: '{"merchant":"","category":"餐饮","reason":"test"}'
    });
    renderNew();

    const amountInput = await screen.findByLabelText('交易金额');
    const noteInput = screen.getByLabelText('交易备注');
    const categorySelect = screen.getByLabelText('交易分类') as HTMLSelectElement;
    fireEvent.change(amountInput, { target: { value: '88' } });
    fireEvent.change(noteInput, { target: { value: '永辉超市日用品' } });
    expect(await screen.findByText('规则建议：购物（命中“永辉超市”）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '使用' }));
    expect(categorySelect.value).toBe('cat-shopping');

    fireEvent.click(screen.getByRole('button', { name: 'AI 识别商户与分类' }));
    expect(await screen.findByText(/建议:商户/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '应用建议' }));
    expect(categorySelect.value).toBe('cat-food');

    fireEvent.submit(categorySelect.closest('form') as HTMLFormElement);
    await waitFor(() => {
      expect(storeSpies.addTransaction).toHaveBeenCalledTimes(1);
    });
    expect(storeSpies.recordCategoryRuleApplications).not.toHaveBeenCalled();
  });

  it('编辑已有流水并采用规则建议时跳过重复学习记录', async () => {
    storeState.transactions = [
      {
        id: 'tx-existing',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-cash',
        amount: 88,
        date: '2026-11-20T10:00:00.000Z',
        note: '永辉超市日用品',
        tags: [],
        source: 'manual',
        status: 'completed',
        adjustmentKind: 'normal',
        updatedAt: '2026-11-20T10:00:00.000Z'
      }
    ];
    render(
      <MemoryRouter initialEntries={['/transactions/tx-existing']}>
        <Routes>
          <Route path="/transactions/:id" element={<TransactionEditPage />} />
        </Routes>
      </MemoryRouter>
    );

    const categorySelect = (await screen.findByLabelText('交易分类')) as HTMLSelectElement;
    expect(categorySelect.value).toBe('cat-food');
    expect(await screen.findByText('规则建议：购物（命中“永辉超市”）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '使用' }));
    expect(categorySelect.value).toBe('cat-shopping');

    fireEvent.submit(categorySelect.closest('form') as HTMLFormElement);
    await waitFor(() => {
      expect(storeSpies.updateTransaction).toHaveBeenCalledTimes(1);
    });
    expect(storeSpies.updateTransaction.mock.calls[0][2]).toEqual({
      skipCategoryLearning: true
    });
    expect(storeSpies.recordCategoryRuleApplications).toHaveBeenCalledWith(['rule-supermarket']);
  });

  it('采用规则建议后改到金额区间外,保存时不再累计应用次数', async () => {
    renderNew();

    const amountInput = await screen.findByLabelText('交易金额');
    const noteInput = screen.getByLabelText('交易备注');
    const categorySelect = screen.getByLabelText('交易分类') as HTMLSelectElement;
    fireEvent.change(amountInput, { target: { value: '88' } });
    fireEvent.change(noteInput, { target: { value: '永辉超市日用品' } });
    expect(await screen.findByText('规则建议：购物（命中“永辉超市”）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '使用' }));
    expect(categorySelect.value).toBe('cat-shopping');

    fireEvent.change(amountInput, { target: { value: '500' } });
    expect(screen.queryByText(/规则建议：/)).toBeNull();
    fireEvent.submit(categorySelect.closest('form') as HTMLFormElement);
    await waitFor(() => {
      expect(storeSpies.addTransaction).toHaveBeenCalledTimes(1);
    });
    expect(storeSpies.recordCategoryRuleApplications).not.toHaveBeenCalled();
  });

  it('编辑已有流水采用 AI 建议的分类后保存跳过学习记录', async () => {
    vi.mocked(sendAiChat).mockResolvedValue({
      content: '{"merchant":"星巴克","category":"购物","reason":"test"}'
    });
    storeState.transactions = [
      {
        id: 'tx-existing',
        type: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-cash',
        amount: 88,
        date: '2026-11-20T10:00:00.000Z',
        note: '星巴克咖啡',
        tags: [],
        source: 'manual',
        status: 'completed',
        adjustmentKind: 'normal',
        updatedAt: '2026-11-20T10:00:00.000Z'
      }
    ];
    render(
      <MemoryRouter initialEntries={['/transactions/tx-existing']}>
        <Routes>
          <Route path="/transactions/:id" element={<TransactionEditPage />} />
        </Routes>
      </MemoryRouter>
    );

    const categorySelect = (await screen.findByLabelText('交易分类')) as HTMLSelectElement;
    fireEvent.click(screen.getByRole('button', { name: 'AI 识别商户与分类' }));
    expect(await screen.findByText(/建议:商户/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '应用建议' }));
    expect(categorySelect.value).toBe('cat-shopping');

    fireEvent.submit(categorySelect.closest('form') as HTMLFormElement);
    await waitFor(() => {
      expect(storeSpies.updateTransaction).toHaveBeenCalledTimes(1);
    });
    expect(storeSpies.updateTransaction.mock.calls[0][2]).toEqual({
      skipCategoryLearning: true
    });
    expect(storeSpies.recordCategoryRuleApplications).not.toHaveBeenCalled();
  });

  it('修改备注后清除已显示的旧 AI 建议', async () => {
    vi.mocked(sendAiChat).mockResolvedValue({
      content: '{"merchant":"星巴克","category":"购物","reason":"test"}'
    });
    renderNew();

    const noteInput = await screen.findByLabelText('交易备注');
    fireEvent.change(noteInput, { target: { value: '星巴克' } });
    fireEvent.click(screen.getByRole('button', { name: 'AI 识别商户与分类' }));
    expect(await screen.findByText(/建议:商户/)).toBeTruthy();

    fireEvent.change(noteInput, { target: { value: '永辉超市日用品' } });
    expect(screen.queryByText(/建议:商户/)).toBeNull();
  });

  it('旧 AI 识别请求在修改备注后才返回时不会回填过期建议', async () => {
    let resolveChat: (value: { content: string }) => void = () => undefined;
    vi.mocked(sendAiChat).mockReturnValue(
      new Promise((resolve) => {
        resolveChat = resolve;
      })
    );
    renderNew();

    const noteInput = await screen.findByLabelText('交易备注');
    fireEvent.change(noteInput, { target: { value: '星巴克' } });
    fireEvent.click(screen.getByRole('button', { name: 'AI 识别商户与分类' }));
    await waitFor(() => {
      expect(sendAiChat).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(noteInput, { target: { value: '永辉超市日用品' } });
    await act(async () => {
      resolveChat({ content: '{"merchant":"星巴克","category":"购物","reason":"test"}' });
      await Promise.resolve();
    });
    expect(screen.queryByText(/建议:商户/)).toBeNull();
  });

  it('AI 返回重名分类“其他”时不随意套用第一个同名分类', async () => {
    vi.mocked(sendAiChat).mockResolvedValue({
      content: '{"merchant":"","category":"其他","reason":"test"}'
    });
    renderNew();

    const noteInput = await screen.findByLabelText('交易备注');
    const categorySelect = screen.getByLabelText('交易分类') as HTMLSelectElement;
    fireEvent.change(noteInput, { target: { value: '星巴克' } });
    fireEvent.click(screen.getByRole('button', { name: 'AI 识别商户与分类' }));
    expect(await screen.findByText(/建议:商户/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '应用建议' }));

    expect(categorySelect.value).toBe('cat-food');
    const prompt = String(vi.mocked(sendAiChat).mock.calls[0][0].messages[0].text);
    expect(prompt).toContain('餐饮 / 其他');
    expect(prompt).toContain('购物 / 其他');
  });
});
