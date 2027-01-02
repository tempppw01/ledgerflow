import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../entities/account/types';
import type { TransactionItem } from '../../entities/transaction/types';
import { InvestmentChatPanel } from '../../features/assistant/investment-chat/InvestmentChatPanel';
import { INVESTMENT_HERO_ILLUSTRATION_URL } from '../../shared/config/brandAssets';
import { useAiSettings } from '../../shared/store/useAiSettings';
import { useAppPreferences } from '../../shared/store/useAppPreferences';
import { InvestmentsPage } from './InvestmentsPage';

type FinanceStoreState = {
  accounts: Account[];
  transactions: TransactionItem[];
};

const financeStoreMock = vi.hoisted(() => ({
  state: {
    accounts: [],
    transactions: []
  } as FinanceStoreState
}));

const navigateMock = vi.hoisted(() => vi.fn());
const sendAiChatStreamMock = vi.hoisted(() => vi.fn());
const sendAiChatMock = vi.hoisted(() => vi.fn());
const fetchAiModelsMock = vi.hoisted(() => vi.fn());

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock
  };
});

vi.mock('../../shared/store/useFinanceStore', () => ({
  useFinanceStore: (selector: (state: typeof financeStoreMock.state) => unknown) =>
    selector(financeStoreMock.state)
}));

vi.mock('../../features/assistant/api/openaiCompatibleClient', () => ({
  fetchAiModels: (...args: unknown[]) => fetchAiModelsMock(...args),
  sendAiChat: (...args: unknown[]) => sendAiChatMock(...args),
  sendAiChatStream: (...args: unknown[]) => sendAiChatStreamMock(...args)
}));

vi.mock('../../features/assistant/workbench/workbenchUtils', () => ({
  buildTimeContext: vi.fn().mockResolvedValue('当前中国标准时间：2026-07-16 09:30:00（来源：测试）')
}));

describe('Investment assistant chat', () => {
  afterEach(() => {
    useAppPreferences.setState({ investmentAiMessages: [] });
    useAppPreferences.persist.clearStorage();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    navigateMock.mockReset();
    localStorage.clear();
    sessionStorage.clear();

    financeStoreMock.state = {
      accounts: [
        {
          id: 'acc-1',
          name: '招商储蓄卡',
          type: 'savings',
          balance: 28000,
          initialBalance: 12000,
          sortOrder: 1
        }
      ],
      transactions: [
        {
          id: 'tx-income-1',
          date: '2026-05-08T10:00:00.000Z',
          type: 'income',
          categoryId: 'cat-salary',
          accountId: 'acc-1',
          amount: 12000,
          note: '工资',
          tags: []
        },
        {
          id: 'tx-expense-1',
          date: '2026-05-10T10:00:00.000Z',
          type: 'expense',
          categoryId: 'cat-living',
          accountId: 'acc-1',
          amount: 5000,
          note: '生活支出',
          tags: []
        }
      ]
    };

    useAppPreferences.setState({
      investmentPositions: [
        {
          id: 'pos-1',
          name: '沪深 300 ETF',
          category: 'index-fund',
          platform: '支付宝',
          investedAmount: 10000,
          currentValue: 10880,
          monthlyContribution: 1200,
          targetAllocation: 40,
          riskLevel: 'medium',
          note: '长期底仓',
          isActive: true,
          createdAt: '2026-05-01T00:00:00.000Z',
          updatedAt: '2026-05-20T00:00:00.000Z'
        }
      ],
      investmentPositionHistory: [],
      investmentGoals: [],
      investmentWatchlist: [],
      investmentAiMessages: [],
      debts: [],
      monthlyIncome: 12000
    });

    useAiSettings.setState({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test',
      model: 'gpt-5.4',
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
    });
  });

  it('puts the current time into the investment chat system prompt', async () => {
    sendAiChatStreamMock.mockResolvedValue({ content: '测试回复', reasoning: '' });

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('基金分析输入框'), {
      target: { value: '请看一下这个基金' }
    });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => expect(sendAiChatStreamMock).toHaveBeenCalled());
    const request = sendAiChatStreamMock.mock.calls[0]?.[0] as { systemPrompt?: string };
    expect(request.systemPrompt).toContain('当前中国标准时间：2026-07-16 09:30:00（来源：测试）');
  });

  it('shows the web status icon for the current network verification state', () => {
    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    const webButton = screen.getByRole('button', { name: '开启联网核验' });
    expect(webButton.querySelector('svg')).toHaveAttribute('data-icon', 'chat-globe-off');

    fireEvent.click(webButton);
    expect(
      screen.getByRole('button', { name: '关闭联网核验' }).querySelector('svg')
    ).toHaveAttribute('data-icon', 'chat-globe');
  });

  it('collapses reasoning and auxiliary investment details in assistant messages', () => {
    useAppPreferences.setState({
      investmentAiMessages: [
        {
          id: 'assistant-1',
          role: 'assistant',
          text: '建议小额试。',
          reasoning: '模型思考内容',
          webTrace: '联网过程：已开启联网核验',
          auxiliaryInfo: '相关资讯数据：\n测试资讯',
          createdAt: '2026-07-16T09:31:00.000Z'
        }
      ]
    });

    render(
      <MemoryRouter>
        <InvestmentChatPanel showHero={false} />
      </MemoryRouter>
    );

    expect(screen.getByText('思考过程')).toBeInTheDocument();
    expect(screen.getByText('联网过程')).toBeInTheDocument();
    expect(screen.getByText('相关资讯数据')).toBeInTheDocument();
    expect(screen.getByText('模型推理摘要')).toBeInTheDocument();
    expect(screen.getByText('检索与核验状态')).toBeInTheDocument();
    expect(screen.getByText('新闻、政策与市场上下文')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '返回页面顶部' })).toBeInTheDocument();
  });

  it('hides structured JSON left in a persisted investment reply', () => {
    useAppPreferences.setState({
      investmentAiMessages: [
        {
          id: 'assistant-json',
          role: 'assistant',
          text: [
            '建议继续观察，不要一次性重仓。',
            '```json',
            JSON.stringify({
              fundName: '测试基金',
              fundCode: '161723',
              verdict: '继续观察',
              summary: '等待实时数据恢复后再判断。',
              riskLevel: 'medium',
              highlights: [],
              risks: [],
              actions: []
            })
          ].join('\n'),
          createdAt: '2026-07-16T09:31:00.000Z'
        }
      ]
    });

    render(
      <MemoryRouter>
        <InvestmentChatPanel showHero={false} />
      </MemoryRouter>
    );

    expect(screen.getByText('建议继续观察，不要一次性重仓。')).toBeInTheDocument();
    expect(screen.queryByText(/"fundName"/)).not.toBeInTheDocument();
    expect(screen.queryByText('```json')).not.toBeInTheDocument();
  });

  it('shows an illustration before the first investment chat message', () => {
    const { container } = render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    const welcomeIllustration = container.querySelector<HTMLImageElement>(
      '.chat-investment-welcome img'
    );

    expect(screen.getByRole('region', { name: 'AI 投资助手' })).toBeInTheDocument();
    // 用 getAttribute 而不是 .src:插图走同源相对路径(/cdn/...),而 img.src 的
    // getter 会按文档 base URL 把它解析成绝对地址,直接比相对常量会假失败。
    expect(welcomeIllustration?.getAttribute('src')).toBe(INVESTMENT_HERO_ILLUSTRATION_URL);
  });

  it('centers the compact empty state and shows a prompt', () => {
    const { container } = render(
      <MemoryRouter>
        <InvestmentChatPanel showHero={false} />
      </MemoryRouter>
    );

    expect(screen.getByText('先丢一个基金问题给我')).toBeInTheDocument();
    expect(screen.getByText('例如：这只基金现在适合继续定投吗？')).toBeInTheDocument();
    expect(container.querySelector('.chat-investment-panel')).toHaveClass('is-empty');
    expect(container.querySelector('.investments-ai-empty-compact img')?.getAttribute('src')).toBe(
      INVESTMENT_HERO_ILLUSTRATION_URL
    );
  });

  it('collapses the floating investment chat into an AI launcher', () => {
    const { container } = render(
      <MemoryRouter>
        <InvestmentChatPanel showHero={false} floating />
      </MemoryRouter>
    );

    const launcher = screen.getByRole('button', { name: '打开 AI 投资助手' });
    expect(launcher).toBeInTheDocument();
    expect(launcher).toHaveAttribute('aria-expanded', 'false');
    expect(launcher).toHaveAttribute('aria-controls', 'investment-chat-floating-panel');
    const floatingPanel = document.getElementById('investment-chat-floating-panel');
    expect(floatingPanel).toHaveClass('is-floating-hidden');
    expect(container.querySelector('.chat-investment-panel')).toHaveClass('is-floating-hidden');

    fireEvent.click(launcher);

    expect(screen.getByText('已同步持仓、自选与今日行情')).toBeInTheDocument();
    expect(screen.getByLabelText('基金分析输入框')).toBeInTheDocument();
    expect(document.getElementById('investment-chat-floating-panel')).toBe(floatingPanel);
    expect(floatingPanel).not.toHaveClass('is-floating-hidden');
    expect(screen.queryByRole('button', { name: '打开 AI 投资助手' })).not.toBeInTheDocument();

    fireEvent.pointerDown(document.body);

    expect(screen.getByRole('button', { name: '打开 AI 投资助手' })).toBeInTheDocument();
    expect(floatingPanel).toHaveClass('is-floating-hidden');

    fireEvent.click(screen.getByRole('button', { name: '打开 AI 投资助手' }));
    const pinButton = screen.getByRole('button', { name: '置顶 AI 投资助手' });
    fireEvent.click(pinButton);
    expect(pinButton).toHaveAttribute('aria-pressed', 'true');

    fireEvent.pointerDown(document.body);

    expect(screen.getByText('已同步持仓、自选与今日行情')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '打开 AI 投资助手' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '收起 AI 投资助手' }));

    expect(screen.getByRole('button', { name: '打开 AI 投资助手' })).toBeInTheDocument();
    expect(container.querySelector('.chat-investment-panel')).toHaveClass('is-floating-hidden');
  });

  /*
   * WCAG 2.1.1(键盘可达):浮窗原来 8 个调节手柄全是纯指针的,外面还套着 aria-hidden,
   * 键盘用户既够不到、读屏也不知道它可调。
   *
   * jsdom 里 getBoundingClientRect 恒为 0,所以桩一个"跟随内联样式"的矩形 ——
   * 组件把 left/top/width/height 写成内联样式,读回来就等价于真实布局跟随变化。
   * 用固定值桩的话,每按一下方向键读到的都是同一个基准,反而测不出真实行为。
   */
  const CHAT_PANEL_FALLBACK = { width: 500, height: 600, left: 100, top: 100 };
  const stubChatPanelRect = () => {
    const original = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      if (this instanceof HTMLElement && this.classList.contains('chat-investment-panel')) {
        const width = parseFloat(this.style.width) || CHAT_PANEL_FALLBACK.width;
        const height = parseFloat(this.style.height) || CHAT_PANEL_FALLBACK.height;
        const left = parseFloat(this.style.left) || CHAT_PANEL_FALLBACK.left;
        const top = parseFloat(this.style.top) || CHAT_PANEL_FALLBACK.top;
        return {
          width,
          height,
          left,
          top,
          right: left + width,
          bottom: top + height,
          x: left,
          y: top,
          toJSON: () => ({})
        } as DOMRect;
      }
      return original.call(this);
    });
  };

  it('浮窗的右/下边缘可用键盘调尺寸(WCAG 2.1.1)', () => {
    stubChatPanelRect();
    const { container } = render(
      <MemoryRouter>
        <InvestmentChatPanel showHero={false} floating />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 投资助手' }));

    const widthEdge = screen.getByRole('separator', { name: '调整 AI 助手浮窗宽度' });
    const heightEdge = screen.getByRole('separator', { name: '调整 AI 助手浮窗高度' });
    const value = (el: HTMLElement) => Number(el.getAttribute('aria-valuenow'));
    const panel = container.querySelector('.chat-investment-panel') as HTMLElement;

    // 两条边各管一根轴:一角同时改宽高在 ARIA 里没有对应的单轴语义。
    expect(widthEdge).toHaveAttribute('tabindex', '0');
    expect(widthEdge).toHaveAttribute('aria-orientation', 'vertical');
    expect(heightEdge).toHaveAttribute('aria-orientation', 'horizontal');

    // 上限必须算上"当前位置到视口边缘":只按视口宽算会报出拖不到的读数。
    const maxWidth = Math.max(
      320,
      Math.min(Math.max(320, window.innerWidth - 32), window.innerWidth - 100 - 16)
    );
    const maxHeight = Math.max(
      360,
      Math.min(Math.max(360, window.innerHeight - 32), window.innerHeight - 100 - 16)
    );
    expect(widthEdge).toHaveAttribute('aria-valuemax', String(maxWidth));
    expect(heightEdge).toHaveAttribute('aria-valuemax', String(maxHeight));

    // 初值是面板真实尺寸,不是 0(报 0 而 min 是 320 会自相矛盾)
    expect(value(widthEdge)).toBe(500);
    expect(value(heightEdge)).toBe(600);

    // 第一下必须从真实尺寸起算 —— 用陈旧测量值当基准的话面板会先缩再涨。
    fireEvent.keyDown(widthEdge, { key: 'ArrowRight' });
    expect(value(widthEdge)).toBe(516);
    expect(panel.style.width).toBe('516px');

    fireEvent.keyDown(widthEdge, { key: 'ArrowRight' });
    expect(value(widthEdge)).toBe(532);

    fireEvent.keyDown(widthEdge, { key: 'ArrowRight', shiftKey: true });
    expect(value(widthEdge)).toBe(580);

    fireEvent.keyDown(widthEdge, { key: 'End' });
    expect(value(widthEdge)).toBe(maxWidth);
    expect(panel.style.width).toBe(`${maxWidth}px`);

    fireEvent.keyDown(widthEdge, { key: 'Home' });
    expect(value(widthEdge)).toBe(320);
    expect(panel.style.width).toBe('320px');

    fireEvent.keyDown(heightEdge, { key: 'ArrowDown' });
    expect(value(heightEdge)).toBe(616);
    expect(panel.style.height).toBe('616px');

    fireEvent.keyDown(heightEdge, { key: 'Home' });
    expect(value(heightEdge)).toBe(360);
    expect(panel.style.height).toBe('360px');
  });

  it('opens the floating assistant and sends a prompt requested by the investment page', async () => {
    sendAiChatStreamMock.mockResolvedValue({ content: '已收到你的自选问题。', reasoning: '' });

    render(
      <MemoryRouter>
        <InvestmentChatPanel
          showHero={false}
          floating
          requestedPrompt={{ text: '请重点分析我自选里的沪深 300 ETF', token: 1 }}
        />
      </MemoryRouter>
    );

    await waitFor(() => expect(sendAiChatStreamMock).toHaveBeenCalled());
    const request = sendAiChatStreamMock.mock.calls[0]?.[0] as {
      messages: Array<{ text: string }>;
    };
    expect(request.messages.at(-1)?.text).toBe('请重点分析我自选里的沪深 300 ETF');
    expect(screen.getByLabelText('基金分析输入框')).toBeInTheDocument();
  });

  it('runs investment agent tools and shows the executed action', async () => {
    sendAiChatStreamMock
      .mockResolvedValueOnce({
        content: '',
        reasoning: '',
        toolCalls: [{ id: 'call-1', name: 'get_portfolio_snapshot', arguments: '{}' }]
      })
      .mockResolvedValueOnce({ content: '你的组合我已经核对过了。', reasoning: '' });

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('基金分析输入框'), {
      target: { value: '帮我核对一下持仓' }
    });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => expect(sendAiChatStreamMock).toHaveBeenCalledTimes(2));
    const secondRequest = sendAiChatStreamMock.mock.calls[1]?.[0] as {
      messages: Array<{ role: string; text: string; toolCallId?: string }>;
      tools?: unknown[];
    };
    expect(secondRequest.messages.some((message) => message.role === 'tool')).toBe(true);
    expect(secondRequest.tools).toBeTruthy();
    expect(await screen.findByText('已读取 1 笔持仓、0 个目标')).toBeInTheDocument();
  });

  it('retries without tools when the model rejects tool calling', async () => {
    sendAiChatStreamMock
      .mockRejectedValueOnce(new Error('AI 服务请求失败(错误码:AI_CHAT_STREAM_HTTP_400)'))
      .mockResolvedValueOnce({ content: '已切换到普通回答模式。', reasoning: '' });
    sendAiChatMock.mockRejectedValueOnce(new Error('AI 服务请求失败(错误码:AI_CHAT_HTTP_400)'));

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('基金分析输入框'), {
      target: { value: '帮我看看当前持仓' }
    });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    expect(await screen.findByText('已切换到普通回答模式。')).toBeInTheDocument();
    await waitFor(() => expect(sendAiChatStreamMock).toHaveBeenCalledTimes(2));
    expect(sendAiChatMock).toHaveBeenCalledTimes(1);
    expect(
      (sendAiChatStreamMock.mock.calls[1]?.[0] as { tools?: unknown } | undefined)?.tools
    ).toBeUndefined();
  });

  it('浮动 AI 投资助手滚动时不会带动背后的投资页面', () => {
    useAppPreferences.setState({
      investmentAiMessages: [
        {
          id: 'assistant-scroll-test',
          role: 'assistant',
          text: '这是一段足够长的回答，用于验证快捷问答窗口内部滚动不会传递给背后的页面。',
          createdAt: '2026-07-16T09:30:00.000Z'
        }
      ]
    });

    const { container } = render(
      <MemoryRouter>
        <div className="investments-support-column">
          <InvestmentChatPanel showHero={false} floating />
        </div>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: '打开 AI 投资助手' }));
    const messageArea = container.querySelector<HTMLElement>('.investments-ai-messages-area');
    const supportColumn = container.querySelector<HTMLElement>('.investments-support-column');
    if (!messageArea || !supportColumn) {
      throw new Error('未找到 AI 投资助手或投资页面滚动容器');
    }
    Object.defineProperties(messageArea, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 400 },
      scrollTop: { configurable: true, writable: true, value: 0 }
    });
    Object.defineProperty(supportColumn, 'scrollTop', {
      configurable: true,
      writable: true,
      value: 0
    });

    fireEvent.wheel(messageArea, { deltaY: 120 });

    expect(messageArea.scrollTop).toBe(120);
    expect(supportColumn.scrollTop).toBe(0);
  });

  it('clears the composer immediately after sending a typed question', async () => {
    sendAiChatStreamMock.mockReturnValue(new Promise(() => undefined));

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    const input = screen.getByLabelText('基金分析输入框');
    fireEvent.change(input, { target: { value: '美国' } });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => expect(sendAiChatStreamMock).toHaveBeenCalled());
    expect(input).toHaveValue('');
    expect(screen.getByText('美国')).toBeInTheDocument();
  });

  it('ignores a second submission while the first request is still in flight', async () => {
    sendAiChatStreamMock.mockReturnValue(new Promise(() => undefined));

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('基金分析输入框'), {
      target: { value: '连续提交测试' }
    });
    const form = screen.getByLabelText('基金分析输入框').closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => expect(sendAiChatStreamMock).toHaveBeenCalledTimes(1));
  });

  it('hides the investment welcome illustration after a conversation has started', () => {
    useAppPreferences.setState({
      investmentAiMessages: [
        { id: 'user-1', role: 'user', text: '最近美股趋势', createdAt: '2026-07-16T09:00:00.000Z' }
      ]
    });

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    expect(screen.queryByRole('region', { name: 'AI 投资助手' })).not.toBeInTheDocument();
    expect(screen.getByText('最近美股趋势')).toBeInTheDocument();
  });

  it('keeps the composer compact until the input is focused', () => {
    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    const input = screen.getByLabelText('基金分析输入框');
    const composer = input.closest('form');

    expect(composer).toHaveClass('is-compact');
    // 展开/收缩只是聚焦驱动的视觉状态,form 角色也不支持 aria-expanded,不能冒充可展开控件。
    expect(composer).not.toHaveAttribute('aria-expanded');
    fireEvent.focus(input);
    expect(composer).toHaveClass('is-expanded');
    expect(composer).not.toHaveAttribute('aria-expanded');
    fireEvent.blur(input);
    expect(composer).toHaveClass('is-compact');
    expect(composer).not.toHaveAttribute('aria-expanded');
  });

  it('scrolls the newly sent message into view and collapses the composer', async () => {
    sendAiChatStreamMock.mockReturnValue(new Promise(() => undefined));
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    const input = screen.getByLabelText('基金分析输入框');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '分析当前持仓' } });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    });
    expect(input.closest('form')).toHaveClass('is-compact');
    expect(input.closest('.chat-investment-panel')).toHaveClass('has-active-turn');

    Element.prototype.scrollIntoView = originalScrollIntoView;
  });

  it('provides direct navigation for long investment chat histories', () => {
    useAppPreferences.setState({
      investmentAiMessages: [
        { id: 'user-1', role: 'user', text: '第一轮问题', createdAt: '2026-07-16T09:00:00.000Z' },
        {
          id: 'assistant-1',
          role: 'assistant',
          text: '第一轮回复',
          createdAt: '2026-07-16T09:01:00.000Z'
        },
        { id: 'user-2', role: 'user', text: '第二轮问题', createdAt: '2026-07-16T09:02:00.000Z' },
        {
          id: 'assistant-2',
          role: 'assistant',
          text: '第二轮回复',
          createdAt: '2026-07-16T09:03:00.000Z'
        },
        { id: 'user-3', role: 'user', text: '第三轮问题', createdAt: '2026-07-16T09:04:00.000Z' },
        {
          id: 'assistant-3',
          role: 'assistant',
          text: '第三轮回复',
          createdAt: '2026-07-16T09:05:00.000Z'
        }
      ]
    });
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;

    render(
      <MemoryRouter>
        <InvestmentChatPanel showHero={false} />
      </MemoryRouter>
    );

    const historySelect = screen.getByLabelText('跳转到历史提问');
    expect(historySelect).toHaveValue('user-3');
    fireEvent.change(historySelect, { target: { value: 'user-1' } });
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    fireEvent.click(screen.getByRole('button', { name: '回到最新消息' }));
    expect(scrollIntoView).toHaveBeenLastCalledWith({ behavior: 'smooth', block: 'end' });

    Element.prototype.scrollIntoView = originalScrollIntoView;
  });

  it('clears persisted investment chat context from the message area', () => {
    useAppPreferences.setState({
      investmentAiMessages: [
        { id: 'user-1', role: 'user', text: '第一轮问题', createdAt: '2026-07-16T09:00:00.000Z' },
        {
          id: 'assistant-1',
          role: 'assistant',
          text: '第一轮回答',
          createdAt: '2026-07-16T09:01:00.000Z'
        }
      ]
    });

    render(
      <MemoryRouter>
        <InvestmentChatPanel showHero={false} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: '清空上下文' }));

    expect(screen.getByRole('dialog', { name: '清空聊天上下文' })).toBeInTheDocument();
    expect(useAppPreferences.getState().investmentAiMessages).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: '清空' }));

    expect(useAppPreferences.getState().investmentAiMessages).toEqual([]);
    expect(screen.queryByText('第一轮问题')).not.toBeInTheDocument();
    const clearedToast = document.querySelector('.toast') as HTMLElement;
    expect(clearedToast).toHaveTextContent('已清空聊天上下文。');
    expect(clearedToast).toHaveFocus();
  });

  it('shows a progress stage while the investment answer is being generated', async () => {
    sendAiChatStreamMock.mockReturnValue(new Promise(() => undefined));

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('基金分析输入框'), {
      target: { value: '分析当前市场风格' }
    });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('正在思考投资结论'));
  });

  it('can stop a streaming investment analysis request', async () => {
    let abortSignal: AbortSignal | null = null;
    sendAiChatStreamMock.mockImplementation(
      async (input: { signal?: AbortSignal }, handlers: { onDelta: (delta: string) => void }) => {
        abortSignal = input.signal ?? null;
        return new Promise((_, reject) => {
          input.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError'))
          );
          handlers.onDelta('模型思考中');
        });
      }
    );

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('基金分析输入框'), {
      target: { value: '美国' }
    });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    expect(await screen.findByRole('button', { name: '停止生成' })).toBeInTheDocument();
    await waitFor(() => expect(abortSignal).not.toBeNull());

    fireEvent.click(screen.getByRole('button', { name: '停止生成' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '开始分析' })).toBeInTheDocument();
    });
  });

  it('sends attached screenshots with the investment prompt', async () => {
    sendAiChatStreamMock.mockResolvedValue({ content: '先观察。', reasoning: '' });
    const imageFile = new File(['fund-image'], 'fund.png', { type: 'image/png' });
    const originalFileReader = window.FileReader;

    class MockFileReader {
      result: string | ArrayBuffer | null = 'data:image/png;base64,ZmFrZQ==';
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;

      readAsDataURL() {
        this.onload?.();
      }
    }

    Object.defineProperty(window, 'FileReader', {
      writable: true,
      value: MockFileReader
    });

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    fireEvent.change(screen.getAllByLabelText('上传基金截图')[0]!, {
      target: { files: [imageFile] }
    });
    await screen.findByLabelText('待分析图片');
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => expect(sendAiChatStreamMock).toHaveBeenCalled());
    const request = sendAiChatStreamMock.mock.calls[0]?.[0] as {
      messages: Array<{ text: string; imageDataUrls?: string[] }>;
    };
    expect(request.messages.at(-1)?.text).toBe('请基于这些基金或持仓截图做投资分析。');
    expect(request.messages.at(-1)?.imageDataUrls).toEqual(['data:image/png;base64,ZmFrZQ==']);

    Object.defineProperty(window, 'FileReader', {
      writable: true,
      value: originalFileReader
    });
  });

  it('retries a failed turn with its original text and screenshots', async () => {
    sendAiChatStreamMock
      .mockRejectedValueOnce(new Error('network failed'))
      .mockResolvedValueOnce({ content: '重试成功。', reasoning: '' });
    const imageFile = new File(['fund-image'], 'fund.png', { type: 'image/png' });
    const originalFileReader = window.FileReader;

    class MockFileReader {
      result: string | ArrayBuffer | null = 'data:image/png;base64,ZmFrZQ==';
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;

      readAsDataURL() {
        this.onload?.();
      }
    }

    Object.defineProperty(window, 'FileReader', {
      writable: true,
      value: MockFileReader
    });

    try {
      render(
        <MemoryRouter>
          <InvestmentChatPanel />
        </MemoryRouter>
      );

      fireEvent.change(screen.getByLabelText('基金分析输入框'), {
        target: { value: '分析这张持仓截图' }
      });
      fireEvent.change(screen.getAllByLabelText('上传基金截图')[0]!, {
        target: { files: [imageFile] }
      });
      await screen.findByLabelText('待分析图片');
      fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

      fireEvent.click(await screen.findByRole('button', { name: '重试本次' }));

      await waitFor(() => expect(sendAiChatStreamMock).toHaveBeenCalledTimes(2));
      const retryRequest = sendAiChatStreamMock.mock.calls[1]?.[0] as {
        messages: Array<{ text: string; imageDataUrls?: string[] }>;
      };
      expect(retryRequest.messages.at(-1)?.text).toBe('分析这张持仓截图');
      expect(retryRequest.messages.at(-1)?.imageDataUrls).toEqual([
        'data:image/png;base64,ZmFrZQ=='
      ]);
    } finally {
      Object.defineProperty(window, 'FileReader', {
        writable: true,
        value: originalFileReader
      });
    }
  });

  it('keeps the hidden screenshot input out of keyboard navigation', () => {
    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    const fileInput = screen.getAllByLabelText('上传基金截图')[0]!;
    expect(fileInput).toHaveAttribute('hidden');
    expect(fileInput).toHaveAttribute('tabindex', '-1');
    expect(fileInput).toHaveAttribute('aria-hidden', 'true');
  });

  it('没有追问建议时不渲染无效的建议开关', () => {
    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    expect(
      screen.queryByRole('button', { name: /收起追问建议|展开追问建议/ })
    ).not.toBeInTheDocument();
  });

  it('追问建议开关只在列表展开时声明 aria-controls', () => {
    useAppPreferences.setState({
      investmentAiMessages: [
        {
          id: 'assistant-follow-up-toggle',
          role: 'assistant',
          text: '可以继续看基金持仓。',
          createdAt: '2026-05-20T00:00:00.000Z',
          followUpPrompts: ['这只基金的行业集中度怎么样?']
        }
      ]
    });
    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    const toggle = screen.getByRole('button', { name: '收起追问建议' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', 'investments-ai-suggestions');
    expect(document.getElementById('investments-ai-suggestions')).toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toHaveAccessibleName('展开追问建议');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('investments-ai-suggestions')).toBeNull();

    fireEvent.click(toggle);

    expect(toggle).toHaveAccessibleName('收起追问建议');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', 'investments-ai-suggestions');
    expect(document.getElementById('investments-ai-suggestions')).toBeInTheDocument();
  });

  it('keeps attached screenshots when sending a follow-up prompt', async () => {
    sendAiChatStreamMock.mockResolvedValue({ content: '先观察。', reasoning: '' });
    useAppPreferences.setState({
      investmentAiMessages: [
        {
          id: 'assistant-follow-up',
          role: 'assistant',
          text: '可以继续看基金持仓。',
          createdAt: '2026-05-20T00:00:00.000Z',
          followUpPrompts: ['这只基金的行业集中度怎么样?']
        }
      ]
    });
    const imageFile = new File(['fund-image'], 'fund.png', { type: 'image/png' });
    const originalFileReader = window.FileReader;

    class MockFileReader {
      result: string | ArrayBuffer | null = 'data:image/png;base64,ZmFrZQ==';
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;

      readAsDataURL() {
        this.onload?.();
      }
    }

    Object.defineProperty(window, 'FileReader', {
      writable: true,
      value: MockFileReader
    });

    try {
      render(
        <MemoryRouter>
          <InvestmentChatPanel />
        </MemoryRouter>
      );

      fireEvent.change(screen.getAllByLabelText('上传基金截图')[0]!, {
        target: { files: [imageFile] }
      });
      await screen.findByLabelText('待分析图片');
      fireEvent.click(screen.getByRole('button', { name: '这只基金的行业集中度怎么样?' }));

      await waitFor(() => expect(sendAiChatStreamMock).toHaveBeenCalled());
      const request = sendAiChatStreamMock.mock.calls[0]?.[0] as {
        messages: Array<{ text: string; imageDataUrls?: string[] }>;
      };
      expect(request.messages.at(-1)?.text).toBe('这只基金的行业集中度怎么样?');
      expect(request.messages.at(-1)?.imageDataUrls).toEqual(['data:image/png;base64,ZmFrZQ==']);
    } finally {
      Object.defineProperty(window, 'FileReader', {
        writable: true,
        value: originalFileReader
      });
    }
  });

  it('clears staged images and draft text when clearing the context', async () => {
    useAppPreferences.setState({
      investmentAiMessages: [
        {
          id: 'assistant-clear',
          role: 'assistant',
          text: '已有上下文。',
          createdAt: '2026-05-20T00:00:00.000Z'
        }
      ]
    });
    const imageFile = new File(['fund-image'], 'fund.png', { type: 'image/png' });
    const originalFileReader = window.FileReader;

    class MockFileReader {
      result: string | ArrayBuffer | null = 'data:image/png;base64,ZmFrZQ==';
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;

      readAsDataURL() {
        this.onload?.();
      }
    }

    Object.defineProperty(window, 'FileReader', {
      writable: true,
      value: MockFileReader
    });

    try {
      render(
        <MemoryRouter>
          <InvestmentChatPanel />
        </MemoryRouter>
      );

      fireEvent.change(screen.getAllByLabelText('上传基金截图')[0]!, {
        target: { files: [imageFile] }
      });
      const input = screen.getByLabelText('基金分析输入框');
      fireEvent.change(input, { target: { value: '还没发送的草稿' } });
      await screen.findByLabelText('待分析图片');
      fireEvent.click(screen.getByRole('button', { name: '清空上下文' }));
      fireEvent.click(screen.getByRole('button', { name: '清空' }));

      await waitFor(() => {
        expect(screen.queryByLabelText('待分析图片')).not.toBeInTheDocument();
        expect(input).toHaveValue('');
      });
    } finally {
      Object.defineProperty(window, 'FileReader', {
        writable: true,
        value: originalFileReader
      });
    }
  });

  it('scrolls the investment message area back to the top', async () => {
    useAppPreferences.setState({
      investmentAiMessages: [
        {
          id: 'user-scroll',
          role: 'user',
          text: '第一轮问题',
          createdAt: '2026-05-20T00:00:00.000Z'
        },
        {
          id: 'assistant-scroll',
          role: 'assistant',
          text: '第一轮回答',
          createdAt: '2026-05-20T00:01:00.000Z'
        }
      ]
    });
    const windowScrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    try {
      const { container } = render(
        <MemoryRouter>
          <InvestmentChatPanel />
        </MemoryRouter>
      );

      const messagesArea = container.querySelector<HTMLElement>(
        '.chat-investment-panel .investments-ai-messages-area'
      );
      expect(messagesArea).not.toBeNull();
      const scrollSpy = vi.fn();
      messagesArea!.scrollTo = scrollSpy;

      fireEvent.click(screen.getByRole('button', { name: '返回页面顶部' }));

      expect(scrollSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
      expect(windowScrollSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    } finally {
      windowScrollSpy.mockRestore();
    }
  });

  it('refreshes available models every time the picker opens', async () => {
    fetchAiModelsMock.mockResolvedValue(['gpt-5.4', 'remote-investment-model']);

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    const trigger = await screen.findByRole('button', { name: /当前模型/ });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).not.toHaveAttribute('aria-controls');
    fireEvent.click(trigger);

    // 模型列表现在是 role="menu"(下拉列表不该冒充 dialog),选项是 menuitem。
    const option = await screen.findByRole('menuitem', { name: 'remote-investment-model' });
    const menu = screen.getByRole('menu');
    expect(menu).toContainElement(option);
    expect(menu).toHaveAttribute('id');
    expect(trigger).toHaveAttribute('aria-controls', menu.id);
    expect(fetchAiModelsMock).toHaveBeenCalledWith('https://api.example.com/v1', 'sk-test');
  });

  it('adds a watchlist card to focus follow status', () => {
    useAppPreferences.setState({
      investmentWatchlist: [
        {
          id: 'watch-1',
          name: '招商优质成长混合(LOF)',
          code: '161706',
          platform: '蚂蚁基金',
          tags: ['高波动'],
          fundHoldings: ['紫金矿业 6.2%', '宁德时代 4.8%'],
          assetAllocation: ['股票 93%', '现金 5%'],
          netValue: '4.1708',
          addedReturn: '+1.25%',
          createdAt: '2026-05-28T01:47:00.000Z',
          updatedAt: '2026-05-28T01:47:00.000Z'
        }
      ]
    });

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: '基金自选' }));
    fireEvent.click(screen.getByRole('button', { name: '添加关注' }));

    expect(useAppPreferences.getState().investmentWatchlist[0]?.tags).toContain('关注中');
    expect(useAppPreferences.getState().investmentWatchlist[0]?.investmentAdvice).toContain(
      '先加入关注列表'
    );
  });

  it('shows a settings hint when the AI key is missing', async () => {
    useAiSettings.setState({ apiKey: '' });

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('基金分析输入框'), {
      target: { value: '看看这个基金' }
    });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    expect(
      await screen.findByText('请先在设置中配置可用的 AI Key，问题已保留在输入框。')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('基金分析输入框')).toHaveValue('看看这个基金');
    expect(screen.getByRole('link', { name: '去设置' })).toHaveAttribute('href', '/settings');
    expect(sendAiChatStreamMock).not.toHaveBeenCalled();
  });

  it('marks the agent as offline until an AI key is configured', () => {
    useAiSettings.setState({ apiKey: '' });

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    expect(screen.getByText('待配置 AI Key')).toBeInTheDocument();
    expect(screen.queryByText('Agent 已连接')).not.toBeInTheDocument();
  });

  it('lets the user undo an agent update to watchlist holdings', async () => {
    useAppPreferences.setState({
      investmentWatchlist: [
        {
          id: 'watch-1',
          name: '沪深 300 ETF',
          code: '510300',
          tags: [],
          holdingShares: 0,
          createdAt: '2026-05-28T01:47:00.000Z',
          updatedAt: '2026-05-28T01:47:00.000Z'
        }
      ]
    });

    sendAiChatStreamMock
      .mockResolvedValueOnce({
        content: '',
        reasoning: '',
        toolCalls: [
          {
            id: 'call-1',
            name: 'update_watch_holding_shares',
            arguments: JSON.stringify({ id: 'watch-1', shares: 1500 })
          }
        ]
      })
      .mockResolvedValueOnce({ content: '已经帮你记录 1500 份。', reasoning: '' });

    render(
      <MemoryRouter>
        <InvestmentChatPanel />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('基金分析输入框'), {
      target: { value: '把沪深 300 ETF 的持有份额记成 1500' }
    });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() =>
      expect(useAppPreferences.getState().investmentWatchlist[0]?.holdingShares).toBe(1500)
    );

    fireEvent.click(await screen.findByRole('button', { name: '撤销' }));

    await waitFor(() =>
      expect(useAppPreferences.getState().investmentWatchlist[0]?.holdingShares).toBe(0)
    );
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  });

  /*
   * WCAG 2.5.7(拖拽移动,AA):这个浮窗有宽度和高度**两个独立值**,
   * 给两条边各配一对按钮就是 4 个。尺寸档位一次点击同时定下两个维度,一步到位,
   * 而且走的是与拖拽/键盘同一套钳位。
   *
   * 入口从「小 / 中 / 大三个按钮」收敛成**一个循环按钮**:三个带文字的按钮摊在标题栏里
   * 太抢眼(2026-11-29 按反馈改的)。收敛动作不改 2.5.7 —— 它要的是"单指、非拖拽"的入口,
   * 一个能点的按钮同样是入口;但**删掉入口**就不行,所以这条用例同时钉住"入口还在"。
   */
  it('尺寸按钮循环切换三档,并且会被容器上限钳住', () => {
    stubChatPanelRect();
    const { container } = render(
      <MemoryRouter>
        <InvestmentChatPanel showHero={false} floating />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 投资助手' }));

    const panel = container.querySelector('.chat-investment-panel') as HTMLElement;
    // 三个文字按钮已经收掉了,别再长回来
    expect(screen.queryByRole('group', { name: '浮窗大小' })).not.toBeInTheDocument();
    // 桩的初始宽度是 500,不落在任何档位上
    expect(panel.getBoundingClientRect().width).toBe(500);
    const sizeButton = screen.getByRole('button', {
      name: '调整浮窗尺寸(依次:小 → 中 → 大)'
    });

    // 第一下取"比它宽的第一档"= 中
    fireEvent.click(sizeButton);
    expect(panel.style.width).toBe('520px');
    expect(panel.style.height).toBe('640px');

    // 再到最大档:上限按"当前位置到视口边缘"算,768 - 100 - 16 = 652,820 要被钳到这里
    fireEvent.click(sizeButton);
    expect(panel.style.width).toBe('720px');
    expect(panel.style.height).toBe('652px');

    // 到最大档后回到最小档 —— 连点一定走完一圈,不会卡在同一档
    fireEvent.click(sizeButton);
    expect(panel.style.width).toBe('380px');
    expect(panel.style.height).toBe('480px');
  });
});
