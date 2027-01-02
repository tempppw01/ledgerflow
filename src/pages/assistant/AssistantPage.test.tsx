import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendAiChat } from '../../features/assistant/api/openaiCompatibleClient';
import { AssistantPage } from './AssistantPage';

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  }))
});

Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', {
  writable: true,
  value: vi.fn()
});

const navigateMock = vi.fn();
const useAssistantWorkbenchMock = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock
  };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'assistant.ui.bookkeepingMode': 'AI 记账',
        'assistant.ui.assistantMode': 'AI 助手',
        'assistant.ui.creditMode': 'AI 信贷管家',
        'assistant.ui.investmentMode': 'AI 投资助手',
        'assistant.ui.bookkeepingAssistant': 'AI 记账助手',
        'assistant.ui.qaAssistant': 'AI 助手',
        'assistant.ui.quickAdd': '快速记一笔',
        'assistant.ui.clearContext': '清空上下文',
        'assistant.ui.selectModel': '选择模型',
        'assistant.ui.loadingModels': '加载中',
        'assistant.ui.refreshModels': '刷新模型',
        'assistant.ui.emptyModels': '暂无模型',
        'assistant.ui.needApiKeyTitle': '请先配置 API Key',
        'assistant.ui.needApiKeyDesc': '需要先配置模型能力',
        'assistant.ui.goSettings': '前往设置',
        'assistant.placeholders.assistantHint': '问点财务问题',
        'assistant.placeholders.bookkeepingHint': '记一笔',
        'assistant.placeholders.readyAssistant': '助手就绪',
        'assistant.placeholders.readyBookkeeping': '记账就绪',
        'assistant.placeholders.idleBookkeeping': '空闲记账',
        'assistant.placeholders.recognizing': '识别中',
        'assistant.placeholders.preview': '预览中',
        'assistant.placeholders.saving': '保存中',
        'assistant.placeholders.saved': '已保存',
        'assistant.placeholders.error': '出错了',
        'assistant.placeholders.needApiKey': '缺少 Key',
        'assistant.chatActions.like': '点赞这条回复',
        'assistant.chatActions.dislike': '点踩这条回复'
      };
      return map[key] || key;
    }
  })
}));

beforeEach(() => {
  navigateMock.mockReset();
  useAssistantWorkbenchMock.mockReset();
  appPreferencesMocks.removeCreditDraftMock.mockClear();
  window.sessionStorage.clear();
  vi.mocked(sendAiChat).mockReset();
  vi.mocked(sendAiChat).mockResolvedValue({
    content: JSON.stringify([
      '先帮我拆出最近两周涨得最快的分类？',
      '如果只能先压一项支出，你会先动哪一项？',
      '把这波预算压力按短期和长期分开看？'
    ])
  });
  appPreferencesMocks.state.investmentAiMessages = [];
  appPreferencesMocks.state.creditDrafts = [];
});

const aiSettingsMocks = vi.hoisted(() => {
  const setModelMock = vi.fn();
  const state = {
    baseUrl: 'https://example.com/v1',
    apiKey: 'test-key',
    model: 'gpt-test',
    setModel: setModelMock,
    showEmbeddingSummary: false,
    showEmbeddingDebug: false,
    embeddingModel: '',
    embedding: { enabled: false, baseUrl: '', apiKey: '', model: '' },
    enableEmbeddingModel: false,
    webSearch: {
      provider: 'tavily',
      credentials: {
        tavily: { apiKey: '', baseUrl: 'https://api.tavily.com', engineId: '' },
        brave: { apiKey: '', baseUrl: 'https://api.search.brave.com', engineId: '' },
        serper: { apiKey: '', baseUrl: 'https://google.serper.dev', engineId: '' },
        exa: { apiKey: '', baseUrl: 'https://api.exa.ai', engineId: '' },
        google: { apiKey: '', baseUrl: 'https://www.googleapis.com', engineId: '' }
      },
      localEndpoint: '',
      maxResults: 5
    }
  };
  return { setModelMock, state };
});

vi.mock('../../shared/store/useAiSettings', () => ({
  useAiSettings: (selector?: (state: Record<string, unknown>) => unknown) =>
    selector ? selector(aiSettingsMocks.state) : aiSettingsMocks.state
}));

const appPreferencesMocks = vi.hoisted(() => {
  const addDebtMock = vi.fn();
  const updateDebtMock = vi.fn();
  const removeDebtMock = vi.fn();
  const addRepaymentRecordMock = vi.fn();
  const removeCreditDraftMock = vi.fn();
  const state = {
    addDebt: addDebtMock,
    updateDebt: updateDebtMock,
    removeDebt: removeDebtMock,
    addRepaymentRecord: addRepaymentRecordMock,
    creditDrafts: [] as Array<Record<string, unknown>>,
    upsertCreditDraft: vi.fn(() => 'draft-credit'),
    removeCreditDraft: removeCreditDraftMock,
    monthlyIncome: 0,
    investmentPositions: [],
    investmentGoals: [],
    investmentWatchlist: [],
    investmentAiMessages: [] as Array<Record<string, unknown>>,
    setInvestmentAiMessages: vi.fn(),
    debts: [
      {
        id: 'saved-debt-1',
        name: '京东白条分期',
        type: 'consumer-loan',
        balance: 5200,
        annualRate: 12.8,
        remainingMonths: 9,
        repaymentDay: 8,
        paymentAccount: '招商银行卡'
      }
    ],
    repaymentRecords: [
      {
        debtId: 'saved-debt-1',
        amount: 666,
        paidAt: '2026-03-05',
        paymentAccount: '招商银行卡',
        recordMode: 'manual',
        note: '3月已还'
      }
    ]
  };
  const useAppPreferences = Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) => selector(state),
    { getState: () => state }
  );
  return {
    addDebtMock,
    updateDebtMock,
    removeDebtMock,
    addRepaymentRecordMock,
    removeCreditDraftMock,
    state,
    useAppPreferences
  };
});

const addDebtMock = appPreferencesMocks.addDebtMock;
const updateDebtMock = appPreferencesMocks.updateDebtMock;

vi.mock('../../shared/store/useAppPreferences', () => ({
  useAppPreferences: appPreferencesMocks.useAppPreferences
}));

const financeStoreMocks = vi.hoisted(() => {
  const addCategoryMock = vi.fn();
  const addAccountMock = vi.fn();
  const addTransactionMock = vi.fn();
  const updateTransactionMock = vi.fn();
  const addSubscriptionMock = vi.fn();
  const state = {
    categories: [],
    accounts: [],
    transactions: [],
    subscriptions: [],
    addCategory: addCategoryMock,
    addAccount: addAccountMock,
    addTransaction: addTransactionMock,
    updateTransaction: updateTransactionMock,
    addSubscription: addSubscriptionMock
  };
  return {
    addCategoryMock,
    addAccountMock,
    addTransactionMock,
    updateTransactionMock,
    addSubscriptionMock,
    state
  };
});

vi.mock('../../shared/store/useFinanceStore', () => ({
  useFinanceStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector(financeStoreMocks.state)
}));

vi.mock('../../features/assistant/api/openaiCompatibleClient', () => ({
  sendAiChat: vi.fn()
}));

vi.mock('../../features/assistant/workbench/useAssistantWorkbench', () => ({
  useAssistantWorkbench: (...args: unknown[]) => useAssistantWorkbenchMock(...args)
}));

function createWorkbenchMock() {
  return {
    hasApiKey: true,
    loadingModels: false,
    handleLoadModels: vi.fn(),
    models: ['gpt-test'],
    status: 'idle',
    resetWorkbench: vi.fn(),
    imageDataUrls: [],
    pdfDataUrls: [],
    handleDropImage: vi.fn(),
    handleRecognizeWithPrompt: vi.fn(),
    stopRecognize: vi.fn(),
    setTextInput: vi.fn(),
    textInput: '',
    canRecognize: true,
    error: '',
    rawContent: '',
    rawReasoning: '',
    lastUsage: null,
    embeddingDebug: {
      enabled: false,
      used: false,
      downgraded: false,
      reason: '',
      latencyMs: 0,
      indexedDocs: 0,
      hitCount: 0,
      topScore: 0,
      averageScore: 0,
      hits: [],
      model: ''
    },
    semanticRecallCacheMeta: {
      exists: false,
      indexedDocs: 0,
      updatedAt: 0,
      model: ''
    },
    refreshSemanticRecallCacheMeta: vi.fn(),
    clearSemanticRecallIndex: vi.fn(() => true),
    setToastState: vi.fn(),
    entries: [],
    agentActions: [] as Array<{ id: string; kind: string; label: string; undoable: boolean }>,
    undoAgentAction: vi.fn(() => false),
    resetAgentActions: vi.fn(),
    saveSelected: vi.fn(() => true),
    setImageDataUrls: vi.fn(),
    setPdfDataUrls: vi.fn(),
    removeImageAt: vi.fn(),
    removePdfAt: vi.fn(),
    triggerImagePicker: vi.fn(),
    triggerPdfPicker: vi.fn(),
    handleImageInputChange: vi.fn(),
    handlePdfInputChange: vi.fn(),
    fileInputRef: { current: null },
    pdfInputRef: { current: null },
    textareaRef: { current: null },
    drawerOpen: false,
    setDrawerOpen: vi.fn(),
    toast: { visible: false, message: '', variant: 'success' }
  };
}

async function selectAssistantMode(mode: 'AI 助手' | 'AI 信贷管家') {
  await act(async () => {
    fireEvent.click(screen.getByRole('tab', { name: mode }));
  });
}

describe('AssistantPage', () => {
  it('合并后的 AI 助手首屏应展示导入插画与记账能力', async () => {
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    const { container } = render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 助手');

    expect(screen.getByText(/记一笔、查一笔/)).toBeInTheDocument();
    expect(screen.getByText('一句话记账')).toBeInTheDocument();
    expect(screen.getByText('查账改账')).toBeInTheDocument();
    const mergedIllustration = container.querySelector<HTMLImageElement>(
      '.chat-general-welcome .chat-mode-welcome-illustration'
    );
    expect(mergedIllustration?.src).toContain('/Illustrations/importing.svg');
  });

  it('旧记账模式缓存应迁移到 AI 助手,切换其他模式后不继承待确认状态', async () => {
    window.sessionStorage.setItem('ledgerflow.assistant.activeMode', 'bookkeeping');
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      status: 'preview',
      entries: [
        {
          id: 'preview-1',
          selected: true,
          type: 'expense',
          amount: 32.5,
          date: '2026-11-10',
          note: '午餐',
          category: '餐饮',
          account: '',
          tags: [],
          currency: 'CNY',
          issues: []
        }
      ]
    });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.getByLabelText('AI 助手输入')).toHaveAttribute('aria-placeholder', '预览中');
    expect(screen.getByLabelText('账单确认')).toBeInTheDocument();

    await selectAssistantMode('AI 信贷管家');

    expect(screen.getByLabelText('AI 信贷管家输入')).toHaveAttribute(
      'aria-placeholder',
      '直接说“花呗这个月还了 2000”,也可以问我账单和还款安排。'
    );
    expect(screen.queryByLabelText('账单确认')).not.toBeInTheDocument();
  });

  it('同批次重复账单也应计入预览重复提示', async () => {
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      entries: [
        {
          id: 'batch-1',
          selected: true,
          type: 'expense',
          amount: 28,
          date: '2026-09-26',
          note: '午餐',
          category: '餐饮',
          account: '',
          tags: [],
          currency: 'CNY',
          duplicateReason: 'batch',
          issues: [
            {
              field: 'duplicate',
              message: '与第 1 笔内容相同,疑似同批次重复,请删除或修改后再保存。'
            }
          ]
        }
      ]
    });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 助手');

    expect(screen.getByText(/有 1 笔可能已记过/)).toBeInTheDocument();
  });

  it('合并后的 AI 助手保存中应传入保存状态并阻止重复保存', async () => {
    const workbench = {
      ...createWorkbenchMock(),
      status: 'saving',
      entries: [
        {
          id: 'saving-entry-1',
          selected: true,
          type: 'expense',
          amount: 28,
          date: '2026-11-09',
          note: '午餐',
          category: '餐饮',
          account: '',
          tags: [],
          currency: 'CNY',
          issues: []
        }
      ]
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 助手');

    const saveButton = screen.getByRole('button', { name: '保存中' });
    expect(saveButton).toBeDisabled();
    fireEvent.click(saveButton);
    expect(workbench.saveSelected).not.toHaveBeenCalled();
  });

  it('合并后的 AI 助手回复遇到无效币种时应回退人民币格式化而不中断', async () => {
    window.sessionStorage.setItem('ledgerflow.assistant.activeMode', 'bookkeeping');
    const workbench = {
      ...createWorkbenchMock(),
      textInput: '记一笔',
      entries: [
        {
          id: 'invalid-currency-1',
          selected: true,
          type: 'expense',
          amount: 20,
          date: '2026-11-09',
          note: '币种异常账单',
          category: '餐饮',
          account: '',
          tags: [],
          currency: 'US',
          issues: [
            {
              field: 'currency',
              message: '币种 US 无效,请选择 3 位国际代码,如 USD、HKD、JPY。'
            }
          ]
        }
      ]
    };
    workbench.handleRecognizeWithPrompt = vi.fn(() => {
      workbench.status = 'success';
    });
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await act(async () => {
      fireEvent.click(screen.getByTitle('发送'));
    });

    await waitFor(() => {
      const assistantReply = Array.from(document.querySelectorAll<HTMLElement>('.chat-msg-content'))
        .map((node) => node.textContent?.replace(/\s+/g, '') || '')
        .find((text) => text.includes('币种异常账单'));
      expect(assistantReply).toContain('¥20.00');
    });
  });

  it('应支持切换到 AI 信贷管家并展示信贷首屏内容', async () => {
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    const { container } = render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');

    expect(screen.getAllByRole('tab', { name: 'AI 信贷管家' }).length).toBeGreaterThan(0);
    expect(await screen.findByText(/每一笔该还什么/)).toBeInTheDocument();
    const creditIllustration = container.querySelector<HTMLImageElement>(
      '.chat-credit-illustration'
    );
    expect(creditIllustration?.src).toContain('/Illustrations/importing.svg');
    expect(screen.queryByText('梳理本月应还')).not.toBeInTheDocument();
    expect(screen.queryByText('识别花呗与分期')).not.toBeInTheDocument();
    expect(screen.queryByText('🧭 优先处理')).not.toBeInTheDocument();
    expect(screen.queryByText('📌 这个模式适合什么')).not.toBeInTheDocument();
  });

  it('模式切换收敛为 AI 助手、信贷管家和投资助手三类', async () => {
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    const { container } = render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    const options = container.querySelector('.chat-mode-switch-options');
    expect(options?.querySelectorAll('button')).toHaveLength(3);
    expect(options).toHaveAttribute('role', 'tablist');
    expect(screen.getByRole('tab', { name: 'AI 助手' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'AI 投资助手' })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'AI 信贷管家' }));
    });

    expect(screen.getByRole('tab', { name: 'AI 信贷管家' })).toHaveClass('active');
    expect(screen.getByRole('tab', { name: 'AI 信贷管家' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('模式 tabs 支持方向键与 Home/End,并维持单一 Tab 停靠点', async () => {
    window.sessionStorage.setItem('ledgerflow.assistant.activeMode', 'assistant');
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    const assistantTab = screen.getByRole('tab', { name: 'AI 助手' });
    await act(async () => {
      fireEvent.keyDown(assistantTab, { key: 'ArrowRight' });
    });

    const creditTab = screen.getByRole('tab', { name: 'AI 信贷管家' });
    expect(creditTab).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(creditTab).toHaveFocus());
    expect(assistantTab).toHaveAttribute('tabindex', '-1');

    await act(async () => {
      fireEvent.keyDown(creditTab, { key: 'End' });
    });
    expect(screen.getByRole('tab', { name: 'AI 投资助手' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('投资助手复用其他助手的欢迎区和对话布局，同时保留投资专属会话', () => {
    window.sessionStorage.setItem('ledgerflow.assistant.activeMode', 'investment');
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    const { container } = render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('tab', { name: 'AI 投资助手' })).toHaveClass('active');
    expect(screen.getByRole('heading', { name: /投资上的问题/ })).toBeInTheDocument();
    expect(
      container.querySelector('.chat-investment-mode-content .chat-mode-welcome')
    ).not.toBeNull();
    const column = container.querySelector('.chat-investment-mode-content .chat-messages-inner');
    expect(column?.querySelectorAll('.chat-investment-starter-prompts button')).toHaveLength(4);
    expect(column?.querySelectorAll('.chat-mode-welcome-features b')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: '拉伸显示' }));
    expect(column).toHaveClass('is-wide');
    expect(
      container.querySelector('.chat-investment-mode-content .investments-ai-composer')
    ).not.toBeNull();
    expect(container.querySelector('.chat-general-welcome')).toBeNull();
  });

  it('AI 信贷管家首屏应展示结构化的工作说明', async () => {
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      textInput: '帮我看看这几笔分期'
    });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');

    expect(await screen.findByText('识别账单')).toBeInTheDocument();
    expect(screen.getByText('核对本期应还')).toBeInTheDocument();
    expect(screen.getByText('登记与核对')).toBeInTheDocument();
  });

  it('顶部不再显示快捷记一笔，清空上下文改到输入工具条', async () => {
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.queryByRole('button', { name: '快速记一笔' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清空上下文' })).toBeInTheDocument();
  });

  it('输入 @ 时应弹出模型列表并支持选中模型', async () => {
    const workbench = {
      ...createWorkbenchMock(),
      textInput: '@',
      setTextInput: vi.fn()
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(await screen.findByRole('menu', { name: '模型列表' })).toBeInTheDocument();
    expect(workbench.handleLoadModels).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'gpt-test' }));
    });

    expect(aiSettingsMocks.setModelMock).toHaveBeenCalledWith('gpt-test');
    expect(workbench.setTextInput).toHaveBeenCalledWith('@gpt-test ');
  });

  it('点击模型卡片时应自动刷新模型列表', async () => {
    const workbench = createWorkbenchMock();
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '当前模型：gpt-test' }));
    });

    expect(await screen.findByRole('menu', { name: '模型列表' })).toBeInTheDocument();
    expect(workbench.handleLoadModels).toHaveBeenCalledTimes(1);
  });

  it('主输入框有稳定名称,隐藏文件输入不进入辅助技术或 Tab 顺序', () => {
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    const { container } = render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('textbox', { name: 'AI 助手输入' })).toBeInTheDocument();
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).not.toBeNull();
    expect(fileInput).toHaveAttribute('hidden');
    expect(fileInput).toHaveAttribute('tabindex', '-1');
    expect(fileInput).toHaveAttribute('aria-hidden', 'true');
  });

  it('模型菜单支持方向键导航并在 Escape 后恢复触发器焦点', async () => {
    const workbench = {
      ...createWorkbenchMock(),
      models: ['gpt-test', 'gpt-next']
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    const trigger = screen.getByRole('button', { name: /当前模型.*gpt-test/ });
    await act(async () => {
      fireEvent.click(trigger);
    });
    const menu = await screen.findByRole('menu', { name: '模型列表' });
    const options = screen.getAllByRole('menuitemradio');
    await waitFor(() => expect(options[0]).toHaveFocus());

    await act(async () => {
      fireEvent.keyDown(options[0], { key: 'ArrowDown' });
    });
    expect(options[1]).toHaveFocus();

    const input = screen.getByRole('textbox', { name: 'AI 助手输入' });
    await act(async () => {
      fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true });
      fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    });
    expect(screen.getByRole('menu', { name: '模型列表' })).toBeInTheDocument();
    expect(options[1]).toHaveFocus();

    await act(async () => {
      fireEvent.keyDown(menu, { key: 'Escape' });
    });
    expect(screen.queryByRole('menu', { name: '模型列表' })).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('信贷识别结果应支持直接保存到还款管理', async () => {
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent: '已识别完成',
      status: 'ready'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.credit')) {
          return JSON.stringify([
            {
              id: 'credit-assistant-0',
              role: 'assistant',
              text: '这是识别后的结果',
              creditItems: [
                {
                  id: 'credit-0',
                  title: '招联消费贷',
                  productType: '消费贷',
                  dueAmount: '998',
                  totalDebt: '4200',
                  repaymentDate: '每月12日',
                  remainingPeriods: '5',
                  monthlyAmount: '998',
                  interest: '15.2',
                  pendingFields: [],
                  confidence: 'high'
                }
              ]
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '核对并保存' }));
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '确认保存到还款管理' }));
    });

    await waitFor(() => {
      expect(addDebtMock).toHaveBeenCalledWith(
        expect.objectContaining({
          name: '招联消费贷',
          type: 'consumer-loan',
          balance: 4200,
          customMinPayment: 998
        })
      );
    });

    sessionStorageGetItemSpy.mockRestore();
  });

  it('移除信贷草稿前先确认，确认后移除并由提示条接管焦点', async () => {
    appPreferencesMocks.state.creditDrafts = [
      {
        id: 'draft-remove',
        identityKey: 'credit-remove',
        name: '招联消费贷',
        balance: 4200,
        dueAmount: 998,
        remainingMonths: 5,
        monthlyAmount: 998,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
        sourceTurns: 1
      }
    ];
    const workbench = {
      ...createWorkbenchMock(),
      rawContent: '已识别完成',
      status: 'ready'
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    const view = render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');
    fireEvent.click(screen.getByRole('button', { name: '移除' }));

    const dialog = screen.getByRole('dialog', { name: '移除这笔信贷草稿？' });
    expect(dialog).toHaveTextContent('招联消费贷');
    expect(appPreferencesMocks.removeCreditDraftMock).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('dialog', { name: '移除这笔信贷草稿？' })).not.toBeInTheDocument();
    expect(appPreferencesMocks.removeCreditDraftMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '移除' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '移除这笔信贷草稿？' })).getByRole('button', {
        name: '确认移除'
      })
    );

    expect(appPreferencesMocks.removeCreditDraftMock).toHaveBeenCalledWith('draft-remove');
    expect(workbench.setToastState).toHaveBeenCalledWith('已删除草稿“招联消费贷”', 'warning', true);

    useAssistantWorkbenchMock.mockReturnValue({
      ...workbench,
      toast: {
        visible: true,
        message: '已删除草稿“招联消费贷”',
        variant: 'warning',
        focus: true
      }
    });
    view.rerender(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已删除草稿“招联消费贷”');
    expect(toast).toHaveFocus();
  });

  it('信贷草稿转为正式负债后由提示条接管焦点', async () => {
    appPreferencesMocks.state.creditDrafts = [
      {
        id: 'draft-promote',
        identityKey: 'credit-promote',
        name: '招联消费贷',
        balance: 4200,
        dueAmount: 998,
        remainingMonths: 5,
        monthlyAmount: 998,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
        sourceTurns: 1
      }
    ];
    addDebtMock.mockClear();
    const workbench = {
      ...createWorkbenchMock(),
      rawContent: '已识别完成',
      status: 'ready'
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    const view = render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');
    fireEvent.click(screen.getByRole('button', { name: '转为正式负债' }));

    expect(addDebtMock).toHaveBeenCalledWith(expect.objectContaining({ name: '招联消费贷' }));
    expect(appPreferencesMocks.removeCreditDraftMock).toHaveBeenCalledWith('draft-promote');
    expect(workbench.setToastState).toHaveBeenCalledWith(
      '已将“招联消费贷”转为正式负债',
      'success',
      true
    );

    useAssistantWorkbenchMock.mockReturnValue({
      ...workbench,
      toast: {
        visible: true,
        message: '已将“招联消费贷”转为正式负债',
        variant: 'success',
        focus: true
      }
    });
    view.rerender(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已将“招联消费贷”转为正式负债');
    expect(toast).toHaveFocus();
  });

  it('只有当前应还时不应把应还金额当作总负债直接保存', async () => {
    addDebtMock.mockClear();
    const workbench = {
      ...createWorkbenchMock(),
      rawContent: '已识别完成',
      status: 'ready'
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.credit')) {
          return JSON.stringify([
            {
              id: 'credit-assistant-due-only',
              role: 'assistant',
              text: '已识别当前应还,但总欠款还不明确。',
              creditItems: [
                {
                  id: 'credit-due-only',
                  title: '招商信用卡',
                  productType: '信用卡',
                  dueAmount: '1200',
                  repaymentDate: '每月25日',
                  pendingFields: ['剩余待还'],
                  confidence: 'medium'
                }
              ]
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '继续补充' }));
    });

    expect(addDebtMock).not.toHaveBeenCalled();
    expect(workbench.setTextInput).toHaveBeenCalledWith(expect.stringContaining('招商信用卡'));

    sessionStorageGetItemSpy.mockRestore();
  });

  it('信贷结果应展示补全进度并提示承接上轮补充', async () => {
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent: '已识别完成',
      status: 'idle'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.credit')) {
          return JSON.stringify([
            {
              id: 'credit-assistant-0',
              role: 'assistant',
              text: '这是识别后的结果',
              creditItems: [
                {
                  id: 'credit-0',
                  title: '招联消费贷',
                  productType: '消费贷',
                  dueAmount: '998',
                  totalDebt: '4200',
                  repaymentDate: '每月12日',
                  monthlyAmount: '998',
                  rateType: 'APR',
                  interest: '15.2%',
                  remainingPeriods: '6',
                  pendingFields: ['扣款账户'],
                  confidence: 'high',
                  mergedFromHistory: true,
                  completionRatio: 83,
                  completionLabel: '5/6 关键字段已补齐'
                }
              ]
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');

    expect(await screen.findByText('7/8 项字段已补齐')).toBeInTheDocument();
    expect(screen.getByText('88%')).toBeInTheDocument();
    expect(screen.getByText('已承接上轮补充')).toBeInTheDocument();

    sessionStorageGetItemSpy.mockRestore();
  });

  it('字段较完整的信贷结果应先进入核对保存态', async () => {
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent: '已识别完成',
      status: 'ready'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.credit')) {
          return JSON.stringify([
            {
              id: 'credit-assistant-confirm',
              role: 'assistant',
              text: '这是识别后的结果',
              creditItems: [
                {
                  id: 'credit-confirm-0',
                  title: '分期乐账单',
                  productType: '消费贷',
                  dueAmount: '666',
                  totalDebt: '3999',
                  repaymentDate: '每月10日',
                  remainingPeriods: '6',
                  monthlyAmount: '666',
                  interest: '18.6%',
                  rateType: 'APR',
                  pendingFields: ['扣款账户'],
                  confidence: 'high',
                  confirmationState: 'ready',
                  confirmationSummary: ['产品：分期乐账单']
                }
              ]
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '核对并保存' }));
    });

    expect(await screen.findByText('保存前确认')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认保存到还款管理' })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '确认保存到还款管理' }));
    });

    await waitFor(() => {
      expect(addDebtMock).toHaveBeenCalledWith(
        expect.objectContaining({
          name: '分期乐账单',
          balance: 3999,
          annualRate: 18.6,
          remainingMonths: 6,
          repaymentDay: 10
        })
      );
    });

    sessionStorageGetItemSpy.mockRestore();
  });

  it('信贷卡片应展示还款计划、账户与流水检索结果', async () => {
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent: '已识别完成',
      status: 'ready'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.credit')) {
          return JSON.stringify([
            {
              id: 'credit-assistant-lookup',
              role: 'assistant',
              text: '这是识别后的结果',
              creditItems: [
                {
                  id: 'credit-lookup-0',
                  title: '京东白条分期',
                  productType: '消费贷',
                  dueAmount: '666',
                  totalDebt: '3999',
                  repaymentDate: '每月8日',
                  remainingPeriods: '6',
                  monthlyAmount: '666',
                  interest: '18.6%',
                  rateType: 'APR',
                  pendingFields: [],
                  confidence: 'high'
                }
              ]
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');

    expect(await screen.findByText('还款检索结果')).toBeInTheDocument();
    expect(screen.getByText('计划中的应还')).toBeInTheDocument();
    expect(
      screen.getByText((content) => content.includes('每月8日') && content.includes('本期约666'))
    ).toBeInTheDocument();
    expect(screen.getByText('计划 / 实际账户')).toBeInTheDocument();
    expect(
      screen.getAllByText((content) => content.includes('招商') && content.includes('银行卡'))
        .length
    ).toBeGreaterThan(0);

    sessionStorageGetItemSpy.mockRestore();
  });

  it('保存前确认态应支持更新已有负债', async () => {
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent: '已识别完成',
      status: 'ready'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.credit')) {
          return JSON.stringify([
            {
              id: 'credit-assistant-update',
              role: 'assistant',
              text: '这是识别后的结果',
              creditItems: [
                {
                  id: 'credit-update-0',
                  title: '京东白条分期',
                  productType: '消费贷',
                  dueAmount: '666',
                  totalDebt: '3999',
                  repaymentDate: '每月10日',
                  remainingPeriods: '6',
                  monthlyAmount: '666',
                  interest: '18.6%',
                  rateType: 'APR',
                  pendingFields: [],
                  confidence: 'high',
                  confirmationState: 'ready',
                  confirmationSummary: ['产品：分期乐账单']
                }
              ]
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '核对并保存' }));
    });

    expect(await screen.findByText('与已保存负债的差异')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '更新已有负债' })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '更新已有负债' }));
    });

    await waitFor(() => {
      expect(updateDebtMock).toHaveBeenCalledWith(
        'saved-debt-1',
        expect.objectContaining({
          name: '京东白条分期',
          balance: 3999,
          annualRate: 18.6,
          remainingMonths: 6,
          repaymentDay: 10
        })
      );
    });

    sessionStorageGetItemSpy.mockRestore();
  });

  it('信贷识别结果应支持带去还款管理', async () => {
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent: '已识别完成',
      status: 'ready'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.credit')) {
          return JSON.stringify([
            {
              id: 'credit-assistant-1',
              role: 'assistant',
              text: '这是识别后的结果',
              creditItems: [
                {
                  id: 'credit-1',
                  title: '花呗分期',
                  productType: '消费贷',
                  dueAmount: '1288',
                  totalDebt: '5600',
                  repaymentDate: '每月8日',
                  remainingPeriods: '5',
                  monthlyAmount: '1288',
                  interest: '23',
                  pendingFields: ['扣款账户'],
                  confidence: 'high'
                }
              ]
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await selectAssistantMode('AI 信贷管家');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '去还款管理' }));
    });

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith('/repayment-management', {
        state: {
          prefillDebt: expect.objectContaining({
            name: '花呗分期',
            type: 'consumer-loan'
          })
        }
      });
    });

    sessionStorageGetItemSpy.mockRestore();
  });

  it('AI 助手提问时应注入稳定的行为约束而不是绑定固定文案', async () => {
    const workbench = {
      ...createWorkbenchMock(),
      textInput: '帮我看看最近支出趋势',
      handleRecognizeWithPrompt: vi.fn(),
      status: 'idle'
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    await act(async () => {
      fireEvent.click(screen.getByTitle('发送'));
    });

    const [prompt, payload, options] = workbench.handleRecognizeWithPrompt.mock.calls[0] || [];
    expect(typeof prompt).toBe('string');
    expect(String(prompt)).toContain('当前问题：帮我看看最近支出趋势');
    expect(String(prompt)).toContain('回答偏好：');
    expect(String(prompt)).toContain('趋势变化');
    expect(String(prompt)).toContain('回答原则：');
    expect(String(prompt)).toContain('不要套固定三段式');
    expect(String(prompt)).toContain('先抓变化，再解释驱动因素与后续影响');
    expect(payload).toEqual(
      expect.objectContaining({
        imageDataUrls: [],
        pdfDataUrls: []
      })
    );
    expect(options).toEqual({ task: 'chat', agent: true, userQuestion: workbench.textInput });
  });

  it('提交进行中时应忽略重复发送', async () => {
    const workbench = {
      ...createWorkbenchMock(),
      textInput: '帮我看看最近支出趋势',
      handleRecognizeWithPrompt: vi.fn(() => new Promise(() => undefined))
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    const sendButton = screen.getByTitle('发送');
    fireEvent.click(sendButton);
    fireEvent.click(sendButton);

    expect(workbench.handleRecognizeWithPrompt).toHaveBeenCalledTimes(1);
  });

  it('缺少 API Key 或模型时不应写入用户消息', async () => {
    const previousModel = aiSettingsMocks.state.model;
    const workbench = {
      ...createWorkbenchMock(),
      hasApiKey: false,
      textInput: '这条消息不应该出现'
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    const { unmount } = render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTitle('发送'));
    expect(workbench.setToastState).toHaveBeenCalledWith('请先配置 API Key', 'warning');
    expect(workbench.handleRecognizeWithPrompt).not.toHaveBeenCalled();
    expect(
      Array.from(document.querySelectorAll('.chat-msg-content')).some((node) =>
        node.textContent?.includes('这条消息不应该出现')
      )
    ).toBe(false);
    unmount();

    aiSettingsMocks.state.model = '';
    const modelWorkbench = {
      ...createWorkbenchMock(),
      textInput: '缺少模型时也不应该写入'
    };
    useAssistantWorkbenchMock.mockReturnValue(modelWorkbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTitle('发送'));
    expect(modelWorkbench.setToastState).toHaveBeenCalledWith('请先选择模型', 'warning');
    expect(modelWorkbench.handleRecognizeWithPrompt).not.toHaveBeenCalled();
    expect(
      Array.from(document.querySelectorAll('.chat-msg-content')).some((node) =>
        node.textContent?.includes('缺少模型时也不应该写入')
      )
    ).toBe(false);
    aiSettingsMocks.state.model = previousModel;
  });

  it('重试时应保留原附件且不重复追加用户消息', async () => {
    window.sessionStorage.setItem(
      'ledgerflow.assistant.chatHistory.assistant',
      JSON.stringify([
        {
          id: 'assistant-user-retry',
          role: 'user',
          text: '帮我识别附件',
          imageDataUrls: ['data:image/png;base64,retry'],
          pdfDataUrls: ['data:application/pdf;base64,retry']
        }
      ])
    );
    const workbench = {
      ...createWorkbenchMock(),
      textInput: ''
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.getAllByText('帮我识别附件')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '重新生成' }));

    expect(workbench.handleRecognizeWithPrompt).toHaveBeenCalledTimes(1);
    expect(workbench.handleRecognizeWithPrompt).toHaveBeenCalledWith(
      expect.stringContaining('帮我识别附件'),
      {
        imageDataUrls: ['data:image/png;base64,retry'],
        pdfDataUrls: ['data:application/pdf;base64,retry']
      },
      { task: 'bill', agent: false }
    );
    expect(screen.getAllByText('帮我识别附件')).toHaveLength(1);
  });

  it('AI 助手回复后应生成与主题相关的继续追问建议', async () => {
    vi.mocked(sendAiChat).mockResolvedValueOnce({
      content: JSON.stringify([
        '先帮我拆出最近两周涨得最快的分类？',
        '如果只能先压一项支出，你会先动哪一项？',
        '把这波预算压力按短期和长期分开看？'
      ])
    });

    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent:
        '最近餐饮和通勤支出一起抬升，本月预算压力主要来自高频小额消费。建议先收紧工作日外卖，再看通勤替代方案。',
      status: 'ready'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.assistant')) {
          return JSON.stringify([
            {
              id: 'assistant-user-0',
              role: 'user',
              text: '帮我看看最近支出趋势'
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('你可以顺手继续问：')).toBeInTheDocument();
    expect(await screen.findByText('先帮我拆出最近两周涨得最快的分类？')).toBeInTheDocument();
    expect(screen.getByText('如果只能先压一项支出，你会先动哪一项？')).toBeInTheDocument();
    expect(screen.getByText('把这波预算压力按短期和长期分开看？')).toBeInTheDocument();
    expect(sendAiChat).toHaveBeenCalledTimes(1);
    expect(sendAiChat).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: expect.arrayContaining([
          expect.objectContaining({
            text: expect.stringContaining('帮我看看最近支出趋势')
          })
        ])
      })
    );

    sessionStorageGetItemSpy.mockRestore();
  });

  it('长错误默认折叠显示摘要，展开后可查看完整错误并重试', () => {
    const detailedError = `请求失败（HTTP 503）：${'模型当前无可用渠道。'.repeat(20)}`;
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      error: detailedError
    });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    const details = screen.getByText('请求失败').closest('details');
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute('open');
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();

    fireEvent.click(screen.getByText('请求失败').closest('summary')!);
    expect(details).toHaveAttribute('open');
    expect(details?.querySelector('pre')?.textContent).toBe(detailedError);
  });

  it('账单识别遇到 JSON 解析失败时应显示可重试错误', () => {
    window.sessionStorage.setItem('ledgerflow.assistant.activeMode', 'bookkeeping');
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      status: 'error',
      error: 'Unexpected token < in JSON at position 0'
    });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.getByText('请求失败')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  });

  it('合并后的 AI 助手在工作流报错时应展示可重试错误', () => {
    window.sessionStorage.setItem('ledgerflow.assistant.activeMode', 'assistant');
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      status: 'error',
      error: 'Unexpected token < in JSON at position 0'
    });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.getByText('请求失败')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  });

  it('继续追问生成服务不可用时，回退建议仍应围绕当前对话动态生成', async () => {
    vi.mocked(sendAiChat).mockRejectedValueOnce(new Error('服务暂不可用'));
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent: '最近餐饮和通勤支出明显增加，其中工作日外卖是主要原因。',
      status: 'ready'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.assistant')) {
          return JSON.stringify([
            { id: 'follow-up-user', role: 'user', text: '最近支出趋势里，餐饮和通勤为什么上升？' }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect((await screen.findAllByRole('button', { name: /餐饮和通勤/ })).length).toBeGreaterThan(
      0
    );
    expect(
      screen.queryByText('把这个变化拆成几个阶段，我想看真正的拐点。')
    ).not.toBeInTheDocument();
    sessionStorageGetItemSpy.mockRestore();
  });

  it('回退追问主题应聚焦账务主题,而不是截断整句问题', async () => {
    vi.mocked(sendAiChat).mockRejectedValueOnce(new Error('服务暂不可用'));
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent: '本月收支基本平衡,餐饮支出最值得注意。',
      status: 'ready'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.assistant')) {
          return JSON.stringify([
            {
              id: 'topic-user',
              role: 'user',
              text: '帮我总结一下这个月的收支情况,并指出最值得注意的一项支出'
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    const followUps = await screen.findAllByRole('button', { name: /这个月收支/ });
    expect(followUps.length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('button', { name: /总结一下这个月/ })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /[“”]/ })).toHaveLength(0);
    sessionStorageGetItemSpy.mockRestore();
  });

  it('旧缓存中带引号的追问应在读取时按新文案重新生成', () => {
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.assistant')) {
          return JSON.stringify([
            {
              id: 'stale-user',
              role: 'user',
              text: '帮我总结一下这个月的收支情况,并指出最值得注意的一项支出'
            },
            {
              id: 'stale-assistant',
              role: 'assistant',
              text: '本月收支基本平衡,餐饮支出最值得注意。',
              followUpPrompts: ['“帮我总结一下这个月的收支情况,并指出”的判断依据具体来自哪里？']
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.queryAllByRole('button', { name: /[“”…]/ })).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: /这个月收支/ }).length).toBeGreaterThan(0);
    sessionStorageGetItemSpy.mockRestore();
  });

  it('输入工具条与消息操作栏的图标应使用内联 SVG 而不是外部图片', async () => {
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.assistant')) {
          return JSON.stringify([
            { id: 'icon-user', role: 'user', text: '本月餐饮花了多少？' },
            { id: 'icon-assistant', role: 'assistant', text: '本月餐饮共支出 860 元。' }
          ]);
        }
        return '[]';
      });

    const { container } = render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    const clearButton = screen.getByRole('button', { name: '清空上下文' });
    expect(clearButton.querySelector('svg')).toHaveAttribute('data-icon', 'chat-clear');
    expect(clearButton.querySelector('img')).toBeNull();

    const actionIcons = container.querySelectorAll('.chat-icon-action-svg');
    expect(actionIcons.length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.chat-icon-action-btn img')).toHaveLength(0);

    const like = screen.getByRole('button', { name: '点赞这条回复' });
    const dislike = screen.getByRole('button', { name: '点踩这条回复' });
    expect(like).toHaveAttribute('aria-pressed', 'false');
    expect(dislike).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(like);
    expect(like).toHaveAttribute('aria-pressed', 'true');
    expect(like).toHaveClass('is-active');
    expect(dislike).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(dislike);
    expect(dislike).toHaveAttribute('aria-pressed', 'true');
    expect(dislike).toHaveClass('is-active');
    expect(like).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(dislike);
    expect(dislike).toHaveAttribute('aria-pressed', 'false');
    expect(dislike).not.toHaveClass('is-active');

    sessionStorageGetItemSpy.mockRestore();
  });
  it('Agent 操作记录应展示并支持一键撤销', async () => {
    const undoAgentAction = vi.fn(() => true);
    const workbench = {
      ...createWorkbenchMock(),
      rawContent: '已经帮你记下这笔午饭。',
      status: 'ready',
      agentActions: [
        {
          id: 'agent-create-1',
          kind: 'create' as const,
          label: '已记账:午饭 -¥30.00',
          undoable: true
        }
      ],
      undoAgentAction
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.assistant')) {
          return JSON.stringify([{ id: 'agent-user', role: 'user', text: '午饭 30 元' }]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.getByText('本次操作结果')).toBeInTheDocument();
    expect(screen.getByText('已记账:午饭 -¥30.00')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    });

    expect(undoAgentAction).toHaveBeenCalledWith('agent-create-1');
    expect(screen.queryByText('已记账:午饭 -¥30.00')).not.toBeInTheDocument();

    sessionStorageGetItemSpy.mockRestore();
  });
  it('历史记录中的 Agent 操作在重载后不再提供不可用的撤销按钮', () => {
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.assistant')) {
          return JSON.stringify([
            { id: 'history-user', role: 'user', text: '删掉那笔测试账单' },
            {
              id: 'history-assistant',
              role: 'assistant',
              text: '已经删掉了。',
              agentActions: [
                {
                  id: 'history-action',
                  kind: 'delete',
                  label: '已删除:测试 ¥10.00',
                  undoable: true
                }
              ]
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.getByText('已删除:测试 ¥10.00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();

    sessionStorageGetItemSpy.mockRestore();
  });
  it('模型给出的专业术语追问应被过滤并回退到口语化建议', async () => {
    vi.mocked(sendAiChat).mockResolvedValueOnce({
      content: JSON.stringify(['账户口径要怎么修正?', '样本量是否足够?', '要不要看趋势反转信号?'])
    });
    useAssistantWorkbenchMock.mockReturnValue({
      ...createWorkbenchMock(),
      rawContent: '本月餐饮支出集中在工作日外卖。',
      status: 'ready'
    });

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.assistant')) {
          return JSON.stringify([
            { id: 'jargon-user', role: 'user', text: '帮我看看最近餐饮支出' }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(await screen.findByText(/你可以顺手继续问/)).toBeInTheDocument();
    expect(screen.queryByText(/口径/)).not.toBeInTheDocument();
    expect(screen.queryByText(/样本/)).not.toBeInTheDocument();
    expect(screen.queryByText(/趋势反转/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /餐饮/ }).length).toBeGreaterThan(0);

    sessionStorageGetItemSpy.mockRestore();
  });
  it('旧缓存里带专业术语的追问应在读取时换成口语版', () => {
    useAssistantWorkbenchMock.mockReturnValue(createWorkbenchMock());

    const sessionStorageGetItemSpy = vi
      .spyOn(window.sessionStorage.__proto__, 'getItem')
      .mockImplementation((key) => {
        if (String(key).includes('chatHistory.assistant')) {
          return JSON.stringify([
            { id: 'legacy-jargon-user', role: 'user', text: '帮我看看最近餐饮支出' },
            {
              id: 'legacy-jargon-assistant',
              role: 'assistant',
              text: '本月餐饮支出集中在工作日外卖。',
              followUpPrompts: ['账户口径要怎么修正?', '样本量是否足够?']
            }
          ]);
        }
        return '[]';
      });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    expect(screen.queryByRole('button', { name: /口径/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /样本/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /餐饮/ }).length).toBeGreaterThan(0);

    sessionStorageGetItemSpy.mockRestore();
  });

  it('语义召回按钮声明为对话框触发器并关联抽屉', async () => {
    const workbench = createWorkbenchMock();
    workbench.semanticRecallCacheMeta = {
      exists: true,
      indexedDocs: 3,
      updatedAt: 1760000000000,
      model: 'test-model'
    };
    useAssistantWorkbenchMock.mockReturnValue(workbench);

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    );

    const trigger = await screen.findByRole('button', { name: '语义召回' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).not.toHaveAttribute('aria-controls');

    fireEvent.click(trigger);
    const drawer = await screen.findByRole('dialog', { name: '语义召回详情' });
    expect(drawer).toHaveAttribute('id', 'assistant-semantic-drawer');
    expect(trigger).toHaveAttribute('aria-controls', 'assistant-semantic-drawer');

    fireEvent.click(within(drawer).getByRole('button', { name: '关闭' }));
    expect(screen.queryByRole('dialog', { name: '语义召回详情' })).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute('aria-controls');
  });
});
