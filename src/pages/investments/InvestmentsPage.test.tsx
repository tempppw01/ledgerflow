import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../entities/account/types';
import type { TransactionItem } from '../../entities/transaction/types';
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

const eastmoneyClientMock = vi.hoisted(() => ({
  fetchEastmoneyFundSnapshot: vi.fn(),
  fetchEastmoneyHoldingStockQuotes: vi.fn(),
  fetchEastmoneyStockSearch: vi.fn(),
  fetchEastmoneyIndexHistory: vi.fn(),
  fetchGlobalMarketHistory: vi.fn(),
  fetchGlobalMarketTrend: vi.fn(),
  fetchEastmoneyMarketBoards: vi.fn(),
  fetchEastmoneyMarketBoardsSnapshot: vi.fn(),
  fetchEastmoneyMarketBoardConstituents: vi.fn(),
  fetchEastmoneyMarketBoardTrend: vi.fn(),
  fetchEastmoneyMarketOverview: vi.fn(),
  fetchEastmoneyMarketNews: vi.fn(),
  fetchEastmoneyMarketThemeBoards: vi.fn(),
  fetchEastmoneyMarketThemeBoardsSnapshot: vi.fn(),
  fetchGlobalMarketSectorBoards: vi.fn(),
  fetchGlobalMarketOverview: vi.fn()
}));

vi.mock('../../shared/store/useFinanceStore', () => ({
  useFinanceStore: (selector: (state: typeof financeStoreMock.state) => unknown) =>
    selector(financeStoreMock.state)
}));

vi.mock('../../features/investments/api/eastmoneyFundClient', () => ({
  fetchEastmoneyFundSnapshot: eastmoneyClientMock.fetchEastmoneyFundSnapshot,
  fetchEastmoneyHoldingStockQuotes: eastmoneyClientMock.fetchEastmoneyHoldingStockQuotes
}));

vi.mock('../../features/investments/api/eastmoneyMarketClient', () => ({
  EASTMONEY_MARKET_INDEXES: [
    { secId: '1.000001', code: '000001', name: '上证指数', shortName: '上证' },
    { secId: '0.399001', code: '399001', name: '深证成指', shortName: '深证' },
    { secId: '0.399006', code: '399006', name: '创业板指', shortName: '创业板' },
    { secId: '1.000688', code: '000688', name: '科创50', shortName: '科创50' },
    { secId: '1.000300', code: '000300', name: '沪深300', shortName: '沪深300' }
  ],
  EASTMONEY_MARKET_NEWS_CATEGORIES: [
    { id: 'all-day', label: '7×24', column: '102' },
    { id: 'focus', label: '焦点', column: '101' },
    { id: 'listed-company', label: '上市公司', column: '103' },
    { id: 'china-market', label: '中国股市', column: '104' },
    { id: 'global-market', label: '全球股市', column: '105' },
    { id: 'commodity', label: '商品', column: '106' },
    { id: 'forex', label: '外汇', column: '107' },
    { id: 'bond', label: '债券', column: '108' },
    { id: 'fund', label: '基金', column: '109' }
  ],
  EASTMONEY_MARKET_THEMES: [
    { code: 'BK1106', name: '创新药' },
    { code: 'BK1128', name: 'CPO概念' },
    { code: 'BK0877', name: 'PCB概念' }
  ],
  GLOBAL_MARKET_INDEXES: [
    { id: 'us-dow', market: '美股', name: '道琼斯', symbol: '^DJI', flag: '🇺🇸' },
    { id: 'us-sp500', market: '美股', name: '标普 500', symbol: '^GSPC', flag: '🇺🇸' },
    { id: 'us-nasdaq', market: '美股', name: '纳斯达克', symbol: '^IXIC', flag: '🇺🇸' },
    { id: 'us-nasdaq100', market: '美股', name: '纳斯达克 100', symbol: '^NDX', flag: '🇺🇸' },
    { id: 'jp-nikkei', market: '日股', name: '日经 225', symbol: '^N225', flag: '🇯🇵' },
    { id: 'kr-kospi', market: '韩股', name: '韩国综合', symbol: '^KS11', flag: '🇰🇷' }
  ],
  fetchEastmoneyMarketBoards: eastmoneyClientMock.fetchEastmoneyMarketBoards,
  fetchEastmoneyMarketBoardsSnapshot: eastmoneyClientMock.fetchEastmoneyMarketBoardsSnapshot,
  fetchEastmoneyMarketBoardConstituents: eastmoneyClientMock.fetchEastmoneyMarketBoardConstituents,
  fetchEastmoneyMarketBoardTrend: eastmoneyClientMock.fetchEastmoneyMarketBoardTrend,
  fetchEastmoneyIndexHistory: eastmoneyClientMock.fetchEastmoneyIndexHistory,
  fetchGlobalMarketHistory: eastmoneyClientMock.fetchGlobalMarketHistory,
  fetchGlobalMarketTrend: eastmoneyClientMock.fetchGlobalMarketTrend,
  fetchEastmoneyMarketOverview: eastmoneyClientMock.fetchEastmoneyMarketOverview,
  fetchEastmoneyMarketNews: eastmoneyClientMock.fetchEastmoneyMarketNews,
  fetchEastmoneyMarketThemeBoards: eastmoneyClientMock.fetchEastmoneyMarketThemeBoards,
  fetchEastmoneyMarketThemeBoardsSnapshot:
    eastmoneyClientMock.fetchEastmoneyMarketThemeBoardsSnapshot,
  fetchGlobalMarketSectorBoards: eastmoneyClientMock.fetchGlobalMarketSectorBoards,
  fetchGlobalMarketOverview: eastmoneyClientMock.fetchGlobalMarketOverview,
  fetchEastmoneyStockSearch: eastmoneyClientMock.fetchEastmoneyStockSearch
}));

describe('InvestmentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eastmoneyClientMock.fetchEastmoneyStockSearch.mockResolvedValue([]);
    eastmoneyClientMock.fetchEastmoneyHoldingStockQuotes.mockResolvedValue([]);
    eastmoneyClientMock.fetchEastmoneyMarketBoardConstituents.mockResolvedValue([]);
    eastmoneyClientMock.fetchEastmoneyMarketBoardTrend.mockResolvedValue([]);
    eastmoneyClientMock.fetchGlobalMarketTrend.mockResolvedValue([]);
    eastmoneyClientMock.fetchEastmoneyMarketBoardsSnapshot.mockImplementation(async (...args) => ({
      boards: await eastmoneyClientMock.fetchEastmoneyMarketBoards(...args),
      meta: {
        source: '东方财富公开板块行情',
        updatedAt: '2026-07-10T15:10:00.000Z',
        freshness: 'live'
      }
    }));
    eastmoneyClientMock.fetchEastmoneyMarketThemeBoardsSnapshot.mockImplementation(
      async (...args) => ({
        boards: await eastmoneyClientMock.fetchEastmoneyMarketThemeBoards(...args),
        meta: {
          source: '东方财富公开题材行情',
          updatedAt: '2026-07-10T15:10:00.000Z',
          freshness: 'live'
        }
      })
    );
    eastmoneyClientMock.fetchGlobalMarketSectorBoards.mockResolvedValue({
      boards: [],
      meta: {
        source: 'Yahoo Finance 行业 ETF',
        updatedAt: '2026-07-10T15:10:00.000Z',
        freshness: 'live'
      }
    });
    eastmoneyClientMock.fetchEastmoneyMarketOverview.mockResolvedValue({
      selectedSecId: '1.000001',
      updatedAt: '2026-07-10T15:10:00.000Z',
      quotes: [
        {
          secId: '1.000001',
          code: '000001',
          name: '上证指数',
          value: 3996.16,
          change: -40.43,
          changePercent: -1,
          high: 4074.83,
          low: 3995.81,
          open: 4031.54,
          previousClose: 4036.59,
          volume: 627450065,
          amount: 1563108691542.7
        }
      ],
      trend: [
        {
          time: '2026-07-10 09:30',
          label: '09:30',
          value: 4031.54,
          volume: 4279461,
          amount: 13614469632,
          average: 4033.65
        },
        {
          time: '2026-07-10 15:00',
          label: '15:00',
          value: 3996.16,
          volume: 5279461,
          amount: 23614469632,
          average: 4010.65
        }
      ]
    });
    eastmoneyClientMock.fetchEastmoneyIndexHistory.mockResolvedValue([
      {
        date: '2026-01-02',
        value: 3900,
        open: 3890,
        high: 3920,
        low: 3880,
        changePercent: 0.2,
        volume: 100,
        amount: 1000
      },
      {
        date: '2026-02-02',
        value: 4000,
        open: 3990,
        high: 4020,
        low: 3980,
        changePercent: 2.5,
        volume: 120,
        amount: 1200
      },
      {
        date: '2026-03-02',
        value: 4100,
        open: 4090,
        high: 4120,
        low: 4080,
        changePercent: 2.5,
        volume: 140,
        amount: 1400
      }
    ]);
    eastmoneyClientMock.fetchGlobalMarketHistory.mockResolvedValue([
      {
        date: '2026-01-02',
        value: 39000,
        open: 38900,
        high: 39100,
        low: 38800,
        changePercent: 0.2,
        volume: 100,
        amount: null
      },
      {
        date: '2026-02-02',
        value: 40000,
        open: 39900,
        high: 40100,
        low: 39800,
        changePercent: 2.5,
        volume: 120,
        amount: null
      }
    ]);
    eastmoneyClientMock.fetchGlobalMarketOverview.mockResolvedValue({
      updatedAt: '2026-07-10T15:10:00.000Z',
      source: 'Yahoo Finance',
      quotes: [
        {
          id: 'us-dow',
          market: '美股',
          name: '道琼斯',
          symbol: '^DJI',
          value: 44200,
          change: 120,
          changePercent: 0.27,
          high: 44300,
          low: 44000,
          previousClose: 44080,
          updatedAt: '2026-07-10T15:10:00.000Z',
          source: 'Yahoo Finance'
        }
      ]
    });
    eastmoneyClientMock.fetchEastmoneyMarketNews.mockResolvedValue([
      {
        id: 'news-1',
        title: '多元化突破，液化天然气制甲烷首次应用于长征系列火箭',
        summary: '记者从相关单位获悉，首次规模化应用带来产业链关注。',
        time: '2026-07-10 09:36:00',
        link: 'https://finance.eastmoney.com/a/news-1.html',
        stocks: ['中国石化']
      }
    ]);
    eastmoneyClientMock.fetchEastmoneyMarketThemeBoards.mockResolvedValue([
      {
        code: 'BK1106',
        name: '创新药',
        value: 1234.56,
        change: 12.34,
        changePercent: 1.02,
        volume: 1200000,
        amount: 987654321,
        upCount: 12,
        downCount: 3,
        flatCount: 1
      }
    ]);
    eastmoneyClientMock.fetchEastmoneyMarketBoards.mockResolvedValue([
      {
        code: 'BK0001',
        name: '测试细分行业',
        value: 1234.56,
        change: 12.34,
        changePercent: 1.02,
        volume: 1200000,
        amount: 987654321,
        upCount: 12,
        downCount: 3,
        flatCount: 1
      }
    ]);
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const year = now.getFullYear();

    financeStoreMock.state = {
      accounts: [
        {
          id: 'acc-savings',
          name: '招商储蓄卡',
          type: 'savings',
          balance: 25000,
          initialBalance: 12000,
          sortOrder: 1
        }
      ],
      transactions: [
        {
          id: 'tx-income-1',
          date: `${year}-${month}-08T10:00:00.000Z`,
          type: 'income',
          categoryId: 'cat-salary',
          accountId: 'acc-savings',
          amount: 12000,
          note: '工资',
          tags: []
        },
        {
          id: 'tx-expense-1',
          date: `${year}-${month}-15T10:00:00.000Z`,
          type: 'expense',
          categoryId: 'cat-living',
          accountId: 'acc-savings',
          amount: 5200,
          note: '生活支出',
          tags: []
        }
      ]
    };

    useAppPreferences.setState({
      monthlyIncome: 12000,
      debts: [],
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
      investmentWatchlist: [],
      investmentPositionHistory: [],
      investmentGoals: []
    });
  });

  function getMarketChartStage() {
    const stage = document.querySelector('.investments-market-chart-stage') as HTMLElement | null;
    expect(stage).toBeTruthy();
    Object.defineProperty(stage, 'getBoundingClientRect', {
      value: () =>
        ({
          left: 0,
          top: 0,
          right: 560,
          bottom: 176,
          width: 560,
          height: 224,
          x: 0,
          y: 0,
          toJSON: () => ({})
        }) as DOMRect
    });
    return stage as HTMLElement;
  }

  async function openInvestmentWorkspace(
    label: '今日总览' | '大盘行情' | '板块监控' | '基金自选' | '市场快讯'
  ) {
    const visibleLabel =
      label === '今日总览' || label === '大盘行情' ? '今日总览 & 大盘行情' : label;
    await userEvent.click(screen.getByRole('button', { name: visibleLabel }));
  }

  it.each([
    ['2026-12-14T01:30:00Z', '上证指数'],
    ['2026-12-14T03:39:00Z', '上证指数'],
    ['2026-12-14T06:59:00Z', '上证指数'],
    ['2026-12-14T14:30:00Z', '道琼斯'],
    ['2026-07-13T13:30:00Z', '道琼斯'],
    ['2026-12-13T02:00:00Z', '道琼斯']
  ])('全球指数在 %s 首位显示 %s', (time, first) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(time));
      render(
        <MemoryRouter>
          <InvestmentsPage />
        </MemoryRouter>
      );
      const quotes = screen.getByLabelText('全球主要指数行情');
      expect(within(quotes).getAllByRole('button')[0]).toHaveTextContent(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it('应展示今日持仓、通俗行情和规则提示', async () => {
    const { container } = render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: '投资理财' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '投资理财板块' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '今日持仓' })).toBeInTheDocument();
    expect(screen.getByText('今日市场估算')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '今日行情播报' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '今日行情播报' })).toBeInTheDocument();

    await openInvestmentWorkspace('大盘行情');
    expect(await screen.findByText('大盘概览')).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('上证指数关键数据')).getByText('1.56万亿')
    ).toBeInTheDocument();
    await openInvestmentWorkspace('板块监控');
    expect(screen.queryByLabelText('选择热门题材')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'A 股行业涨跌' })).toBeInTheDocument();

    await openInvestmentWorkspace('市场快讯');
    expect(await screen.findByText('快讯')).toBeInTheDocument();
    expect(screen.getByText(/液化天然气制甲烷/)).toBeInTheDocument();
    expect(screen.getByText('7x24')).toBeInTheDocument();

    await openInvestmentWorkspace('大盘行情');
    expect(screen.getByTestId('market-session-status')).toBeInTheDocument();
    expect(
      screen.getByTestId('market-session-status').querySelector('.investments-global-clock-zone')
    ).toBeInTheDocument();
    const timelineSummary = screen.getByRole('group', { name: '折叠的全球市场时间轴' });
    expect(timelineSummary).toBeInTheDocument();
    expect(timelineSummary).toHaveAttribute('tabindex', '0');
    const timelineToggle = screen.getByRole('button', { name: '展开时间轴' });
    expect(timelineToggle).toHaveAttribute('aria-expanded', 'false');
    expect(timelineToggle).toHaveAttribute('aria-controls', 'investments-global-timeline');
    expect(timelineSummary).toHaveAttribute('id', 'investments-global-timeline');
    await userEvent.click(timelineToggle);
    expect(timelineToggle).toHaveAccessibleName('收起时间轴');
    expect(timelineToggle).toHaveAttribute('aria-expanded', 'true');
    expect(timelineToggle).toHaveAttribute('aria-controls', 'investments-global-timeline');
    const expandedTimeline = screen.getByLabelText('按当前时区显示的全球市场时间轴');
    expect(expandedTimeline).toHaveAttribute('id', 'investments-global-timeline');
    expect(
      within(screen.getByLabelText('全球股市开闭市状态')).getByText('美股')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'AI 排序' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '打开投资风向' })).not.toBeInTheDocument();
    const marketPanel = screen.getByText('大盘概览').closest('section');
    expect(marketPanel).toBeInTheDocument();
    expect(
      within(marketPanel as HTMLElement).queryByRole('button', { name: '刷新' })
    ).not.toBeInTheDocument();
    expect(
      within(marketPanel as HTMLElement).queryByRole('button', { name: '问 AI 怎么看' })
    ).not.toBeInTheDocument();
    expect(within(marketPanel as HTMLElement).getByText('实时轮询')).toBeInTheDocument();
    expect(
      within(marketPanel as HTMLElement).getByLabelText('全球主要指数行情')
    ).toBeInTheDocument();
    expect(
      (marketPanel as HTMLElement).querySelectorAll('.investments-global-quote-card')
    ).toHaveLength(11);
    expect(
      within(marketPanel as HTMLElement).getAllByText(/^行情\s+\d{2}\/\d{2},?\s+\d{2}:\d{2}$/)
    ).toHaveLength(7);
    await userEvent.click(
      within(marketPanel as HTMLElement).getByRole('button', { name: /美股 道琼斯/ })
    );
    expect(marketPanel?.querySelector('.investments-global-trend-panel')).toBeInTheDocument();
    expect(marketPanel?.querySelector('.investments-market-body')).not.toBeInTheDocument();
    expect(
      marketPanel?.querySelector('.investments-market-history-disclosure')
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(marketPanel as HTMLElement).getByRole('button', { name: /A 股 上证指数/ })
    );
    expect(marketPanel?.querySelector('.investments-global-trend-panel')).not.toBeInTheDocument();
    expect(marketPanel?.querySelector('.investments-market-body')).toBeInTheDocument();
    expect(marketPanel?.querySelector('.investments-market-mini-stats time')).toHaveAttribute(
      'datetime',
      '2026-07-10T15:10:00.000Z'
    );
    const shanghaiIndexTab = within(marketPanel as HTMLElement).getByRole('button', {
      name: /A 股 上证指数/
    });
    expect(shanghaiIndexTab).toHaveClass('is-negative');
    expect(screen.getAllByText('¥1.09万').length).toBeGreaterThan(0);

    await openInvestmentWorkspace('基金自选');
    expect(screen.queryByText('6 个月应急金')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '基金自选' })).toBeInTheDocument();
    const quickChatLauncher = screen.getByRole('button', { name: '打开 AI 投资助手' });
    expect(quickChatLauncher).toBeInTheDocument();
    fireEvent.click(quickChatLauncher);
    expect(screen.getByLabelText('基金分析输入框')).toBeInTheDocument();
    expect(container.querySelector('.investments-console-page')).toBeInTheDocument();
  });

  it('行情数字变化时会短暂高亮对应指数格', async () => {
    eastmoneyClientMock.fetchEastmoneyMarketOverview
      .mockResolvedValueOnce({
        selectedSecId: '1.000001',
        updatedAt: '2026-07-10T15:10:00.000Z',
        quotes: [
          {
            secId: '1.000001',
            code: '000001',
            name: '上证指数',
            value: 3996.16,
            change: -40.43,
            changePercent: -1
          }
        ],
        trend: []
      })
      .mockResolvedValueOnce({
        selectedSecId: '0.399001',
        updatedAt: '2026-07-10T15:10:10.000Z',
        quotes: [
          {
            secId: '1.000001',
            code: '000001',
            name: '上证指数',
            value: 4002.88,
            change: 6.72,
            changePercent: 0.17
          },
          {
            secId: '0.399001',
            code: '399001',
            name: '深证成指',
            value: 12701.22,
            change: 24.12,
            changePercent: 0.19
          }
        ],
        trend: []
      });

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('大盘行情');
    const initialShanghaiTab = await screen.findByRole('button', { name: /A 股 上证指数/ });
    expect(initialShanghaiTab).not.toHaveClass('is-updating');

    await userEvent.click(screen.getByRole('button', { name: /A 股 深证成指/ }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /A 股 上证指数/ })).toHaveClass(
        'is-updating',
        'is-positive'
      );
    });
  });

  it('可以通过东方财富基金代码添加自选基金资料', async () => {
    eastmoneyClientMock.fetchEastmoneyFundSnapshot.mockResolvedValue({
      code: '161725',
      name: '招商中证白酒指数(LOF)A',
      netValue: '0.5162',
      netValueDate: '2026-06-25',
      estimatedValue: '0.5002',
      estimatedChangePercent: '-3.10',
      estimatedAt: '2026-06-26 15:00',
      buyFeeRate: '0.10%',
      sourceFeeRate: '1.00%',
      performanceHistory: ['近 1 月 -5.21%'],
      fundAnalysis: ['单位净值 0.5162（2026-06-25）'],
      fundHoldings: ['贵州茅台 8.4%', '五粮液 6.2%'],
      assetAllocation: ['股票 94%', '现金 6%']
    });

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('基金自选');
    await userEvent.type(screen.getByLabelText('添加基金自选'), '161725');
    await userEvent.click(screen.getByRole('button', { name: /获取资料/ }));

    await waitFor(() => {
      expect(eastmoneyClientMock.fetchEastmoneyFundSnapshot).toHaveBeenCalledWith('161725');
    });

    expect(await screen.findByText('招商中证白酒指数(LOF)A')).toBeInTheDocument();
    await userEvent.click(screen.getByText('招商中证白酒指数(LOF)A'));
    expect(screen.getByText('单位净值 0.5162（2026-06-25）')).toBeInTheDocument();
    expect(screen.getByText(/估算涨跌 -3\.10%/)).toBeInTheDocument();
    expect(screen.queryByText('待判断')).not.toBeInTheDocument();
    expect(screen.queryByText('自选记录')).not.toBeInTheDocument();
    expect(screen.queryByText(/先加入自选观察/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '添加关注' }));
    expect(screen.queryByRole('button', { name: '添加关注' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /刷新 招商中证白酒指数.*基金资料/ })
    ).toBeInTheDocument();

    expect(screen.getByText('招商中证白酒指数(LOF)A')).toBeInTheDocument();

    const watchItem = useAppPreferences.getState().investmentWatchlist[0];
    expect(watchItem).toMatchObject({
      code: '161725',
      platform: '东方财富',
      buyFeeRate: '0.10%',
      addedReturn: '-3.10%',
      netValue: '0.5162',
      lastDataAt: '2026-06-26 15:00'
    });
    expect(screen.getByText('估值更新至6月26日 15:00')).toBeInTheDocument();
  });

  it('可以一键刷新全部自选基金资料', async () => {
    useAppPreferences.getState().setInvestmentWatchlist([
      {
        id: 'watch-1',
        name: '测试指数基金',
        code: '000001',
        platform: '东方财富',
        tags: ['指数'],
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z'
      },
      {
        id: 'watch-2',
        name: '测试主动基金',
        code: '000002',
        platform: '东方财富',
        tags: ['主动'],
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z'
      }
    ]);
    eastmoneyClientMock.fetchEastmoneyFundSnapshot.mockImplementation(async (code: string) => ({
      code,
      name: code === '000001' ? '测试指数基金' : '测试主动基金',
      netValue: code === '000001' ? '1.1234' : '2.3456',
      netValueDate: '2026-07-13',
      estimatedValue: '',
      estimatedChangePercent: code === '000001' ? '1.20' : '-0.80',
      estimatedAt: '2026-07-13 15:00',
      buyFeeRate: '0.10%',
      sourceFeeRate: '1.00%',
      performanceHistory: [],
      fundAnalysis: [],
      fundHoldings: [],
      assetAllocation: []
    }));

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('基金自选');
    await userEvent.click(screen.getByRole('button', { name: '刷新全部自选基金资料' }));

    await waitFor(() => {
      expect(eastmoneyClientMock.fetchEastmoneyFundSnapshot).toHaveBeenCalledTimes(2);
    });
    expect(eastmoneyClientMock.fetchEastmoneyFundSnapshot).toHaveBeenCalledWith('000001');
    expect(eastmoneyClientMock.fetchEastmoneyFundSnapshot).toHaveBeenCalledWith('000002');
    await waitFor(() => {
      expect(useAppPreferences.getState().investmentWatchlist).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: '000001', netValue: '1.1234', addedReturn: '+1.20%' }),
          expect.objectContaining({ code: '000002', netValue: '2.3456', addedReturn: '-0.80%' })
        ])
      );
    });
  });

  it('可以在自选基金卡片内录入持有份额并持久化', async () => {
    useAppPreferences.getState().setInvestmentWatchlist([
      {
        id: 'watch-holding',
        name: '持有份额测试基金',
        code: '000004',
        platform: '东方财富',
        tags: ['指数'],
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z'
      }
    ]);

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('基金自选');
    await userEvent.click(screen.getByRole('button', { name: '待填写' }));
    const input = screen.getByLabelText('持有份额测试基金持有份额');
    await userEvent.type(input, '1234.56{Enter}');

    await waitFor(() => {
      expect(useAppPreferences.getState().investmentWatchlist[0]).toMatchObject({
        holdingShares: 1234.56
      });
    });
    expect(screen.getByRole('button', { name: '1234.56 份' })).toBeInTheDocument();
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已更新“持有份额测试基金”持有 1234.56 份。');
    expect(toast).toHaveFocus();
  });

  it('从搜索结果加入个股自选后提示并把焦点交给提示条', async () => {
    eastmoneyClientMock.fetchEastmoneyStockSearch.mockResolvedValue([
      {
        code: '600519',
        name: '贵州茅台',
        secId: '1.600519',
        market: '上海',
        securityType: '1',
        securityTypeName: '沪A',
        pinyin: 'GZMT'
      }
    ]);
    eastmoneyClientMock.fetchEastmoneyHoldingStockQuotes.mockResolvedValue([
      { secId: '1.600519', code: '600519', name: '贵州茅台', price: 1500, changePercent: 1.2 }
    ]);

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('基金自选');
    await userEvent.type(screen.getByLabelText('添加个股自选'), '茅台');
    const resultButton = await screen.findByRole('button', { name: /贵州茅台/ }, { timeout: 3000 });
    await userEvent.click(resultButton);

    await waitFor(() => {
      expect(useAppPreferences.getState().investmentWatchlist[0]).toMatchObject({
        name: '贵州茅台',
        code: '600519'
      });
    });
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已将「贵州茅台」加入自选。');
    expect(toast).toHaveFocus();
  });

  it('自选基金填写持有份额后会计入顶部今日持仓估算', async () => {
    useAppPreferences.setState({
      investmentPositions: [],
      investmentWatchlist: [
        {
          id: 'watch-estimate',
          name: '测试估值基金',
          code: '000009',
          platform: '东方财富',
          tags: ['指数'],
          holdingShares: 100,
          netValue: '2.0000',
          addedReturn: '+1.50%',
          createdAt: '2026-07-01T00:00:00.000Z',
          updatedAt: '2026-07-01T00:00:00.000Z'
        }
      ]
    });

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    const todayHoldings = screen.getByLabelText('今日持仓');
    await waitFor(() => {
      expect(within(todayHoldings).getByText('今日市场估算')).toBeInTheDocument();
    });
    expect(within(todayHoldings).getByText('1 笔')).toBeInTheDocument();
    expect(within(todayHoldings).getByText('¥200.00')).toBeInTheDocument();
    expect(within(todayHoldings).getAllByText('¥3.00')).toHaveLength(2);
    expect(within(todayHoldings).getByText('+1.50%')).toBeInTheDocument();
    expect(within(todayHoldings).getByText('成本待录入')).toBeInTheDocument();
    expect(within(todayHoldings).getByText('指数 · 自选持仓')).toBeInTheDocument();
  });

  it('今日持仓会按自选基金当日涨跌幅排序并标记前三名', async () => {
    useAppPreferences.setState({
      investmentPositions: [],
      investmentWatchlist: [
        {
          id: 'watch-middle',
          name: '中位涨幅基金',
          tags: ['指数'],
          holdingShares: 10,
          netValue: '10.00',
          addedReturn: '+0.80%',
          createdAt: '2026-07-01T00:00:00.000Z',
          updatedAt: '2026-07-01T00:00:00.000Z'
        },
        {
          id: 'watch-high',
          name: '第一涨幅基金',
          tags: ['指数'],
          holdingShares: 10,
          netValue: '10.00',
          addedReturn: '+2.40%',
          createdAt: '2026-07-01T00:00:00.000Z',
          updatedAt: '2026-07-01T00:00:00.000Z'
        },
        {
          id: 'watch-negative',
          name: '下跌基金',
          tags: ['指数'],
          holdingShares: 10,
          netValue: '10.00',
          addedReturn: '-0.35%',
          createdAt: '2026-07-01T00:00:00.000Z',
          updatedAt: '2026-07-01T00:00:00.000Z'
        },
        {
          id: 'watch-pending',
          name: '行情待更新基金',
          tags: ['指数'],
          holdingShares: 10,
          netValue: '10.00',
          createdAt: '2026-07-01T00:00:00.000Z',
          updatedAt: '2026-07-01T00:00:00.000Z'
        }
      ]
    });

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    const todayHoldings = screen.getByLabelText('今日持仓');
    await waitFor(() => {
      expect(within(todayHoldings).getByText('TOP 1')).toBeInTheDocument();
    });

    const displayedNames = Array.from(
      todayHoldings.querySelectorAll(
        '.investments-position-glance-row.is-watch-holding .investments-position-glance-title-line strong'
      )
    ).map((item) => item.textContent);
    expect(displayedNames).toEqual(['第一涨幅基金', '中位涨幅基金', '下跌基金', '行情待更新基金']);
    expect(within(todayHoldings).getByText('TOP 1')).toBeInTheDocument();
    expect(within(todayHoldings).getByText('TOP 2')).toBeInTheDocument();
    expect(within(todayHoldings).getByText('TOP 3')).toBeInTheDocument();
    expect(within(todayHoldings).getByText(/自选持仓按今日涨跌幅从高到低排列/)).toBeInTheDocument();
  });

  it('负收益历史业绩走线图显示负收益', async () => {
    useAppPreferences.getState().setInvestmentWatchlist([
      {
        id: 'watch-negative',
        name: '负收益测试基金',
        code: '000003',
        platform: '东方财富',
        tags: ['指数'],
        performanceHistory: ['近1月 -8.43%', '近3月 -17.10%', '近6月 -32.03%', '近1年 -33.52%'],
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z'
      }
    ]);

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('基金自选');
    const watchCard = screen
      .getByText('负收益测试基金')
      .closest('.investments-watch-card') as HTMLElement;
    expect(watchCard).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(screen.getByText('负收益测试基金'));
    expect(watchCard).toHaveAttribute('aria-expanded', 'true');
    const controls = watchCard.getAttribute('aria-controls');
    expect(controls).toBeTruthy();
    expect(document.getElementById(controls as string)).toBeTruthy();

    const chart = await screen.findByRole('img', { name: '历史业绩走线图' });
    expect(chart.querySelector('.investments-watch-performance-line-path')).toBeInTheDocument();
    expect(screen.getByLabelText('历史业绩数值')).toHaveTextContent('-8.43%');
  });

  it('鼠标悬停大盘分时图时会显示对应坐标的数值', async () => {
    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('大盘行情');
    expect(await screen.findByText('大盘概览')).toBeInTheDocument();
    const stage = getMarketChartStage();

    expect(
      document.querySelectorAll(
        '.investments-market-chart-stage .investments-market-chart-axis-label'
      )
    ).toHaveLength(3);
    expect(document.querySelector('.investments-market-chart-tooltip')).not.toBeInTheDocument();

    fireEvent.mouseMove(stage, { clientX: 20 });

    expect(await screen.findByText('09:30 · 4031.54')).toBeInTheDocument();
    expect(document.querySelector('.investments-market-chart-tooltip')).toBeInTheDocument();
    expect(screen.getByText(/均价 4033\.65/)).toBeInTheDocument();
  });

  it('可以从指数轨道切换到扩展的宽基指数', async () => {
    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('大盘行情');
    const indexTab = await screen.findByRole('button', { name: /A 股 沪深300/ });
    expect(screen.queryByRole('button', { name: /A 股 上证50/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '查看上一组指数' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '查看下一组指数' })).not.toBeInTheDocument();
    expect(screen.getByText('纳斯达克 100')).toHaveClass('investments-index-name-full');
    expect(screen.getByText('纳指100')).toHaveClass('investments-index-name-short');

    await userEvent.click(indexTab);

    await waitFor(() => {
      expect(eastmoneyClientMock.fetchEastmoneyMarketOverview).toHaveBeenLastCalledWith('1.000300');
    });
    expect(indexTab).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('沪深300关键数据')).toBeInTheDocument();
  });

  it('可以切换热门题材并更新题材数据图', async () => {
    eastmoneyClientMock.fetchEastmoneyMarketBoards.mockResolvedValueOnce([
      {
        code: 'BK1001',
        name: '银行',
        value: 1000,
        change: 10,
        changePercent: 1,
        volume: 100,
        amount: 10000,
        upCount: 20,
        downCount: 4,
        flatCount: 1
      }
    ]);
    eastmoneyClientMock.fetchEastmoneyMarketThemeBoards.mockResolvedValue([
      {
        code: 'BK1106',
        name: '创新药',
        value: 1500,
        change: 18,
        changePercent: 1.2,
        volume: 1000,
        amount: 100000000,
        upCount: 20,
        downCount: 4,
        flatCount: 1
      },
      {
        code: 'BK1128',
        name: 'CPO概念',
        value: 8800,
        change: -120,
        changePercent: -1.3,
        volume: 2000,
        amount: 200000000,
        upCount: 10,
        downCount: 30,
        flatCount: 1
      }
    ]);

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('板块监控');
    expect((await screen.findAllByText('银行')).length).toBeGreaterThan(1);
    expect(screen.getByRole('heading', { name: 'A 股行业涨跌' })).toBeInTheDocument();
    const industryFilters = screen.getByRole('toolbar', { name: '热门行业筛选' });
    const allHot = within(industryFilters).getByRole('button', { name: '全部热门' });
    const bankHot = within(industryFilters).getByRole('button', { name: '银行' });
    expect(allHot).toHaveAttribute('aria-pressed', 'true');
    expect(bankHot).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(bankHot);
    expect(bankHot).toHaveAttribute('aria-pressed', 'true');
    expect(allHot).toHaveAttribute('aria-pressed', 'false');
  });

  it('可以切换大盘历史区间并运行定投模拟', async () => {
    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('大盘行情');
    expect(await screen.findByRole('img', { name: /上证指数近 1 年历史走势/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: '近 3 月' }));
    await waitFor(() => {
      expect(eastmoneyClientMock.fetchEastmoneyIndexHistory).toHaveBeenCalledWith('1.000001', {
        range: '3m'
      });
    });

    const frequency = screen.getByLabelText('频率');
    expect(screen.getByLabelText('定投每月几号')).toBeInTheDocument();
    await userEvent.selectOptions(frequency, 'weekly');
    expect(screen.getByLabelText('定投每周几')).toBeInTheDocument();
    await userEvent.selectOptions(frequency, 'trading-daily');
    expect(screen.queryByLabelText('定投每周几')).not.toBeInTheDocument();
    await userEvent.selectOptions(frequency, 'monthly');

    await userEvent.selectOptions(screen.getByLabelText('历史模拟标的'), 'global:us-dow');
    await waitFor(() => {
      expect(eastmoneyClientMock.fetchGlobalMarketHistory).toHaveBeenCalledWith('us-dow', {
        range: '3m'
      });
    });
    expect(await screen.findByRole('img', { name: /道琼斯近 3 月历史走势/ })).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText('定投每期金额'));
    await userEvent.type(screen.getByLabelText('定投每期金额'), '1000');
    fireEvent.change(screen.getByLabelText('定投开始日期'), {
      target: { value: '2026-01-01' }
    });
    fireEvent.change(screen.getByLabelText('定投结束日期'), {
      target: { value: '2026-03-02' }
    });
    expect(screen.getByLabelText('定投开始日期')).toHaveValue('2026-01-01');
    expect(screen.getByLabelText('定投结束日期')).toHaveValue('2026-03-02');
    fireEvent.submit(screen.getByRole('button', { name: '开始模拟' }).closest('form')!);
    expect(await screen.findByLabelText('定投模拟结果')).toBeInTheDocument();
    expect(screen.getByText('累计投入')).toBeInTheDocument();
    expect(screen.getByText('模拟盈亏')).toBeInTheDocument();
  });

  it('国际 K 线同步显示盘中成交量柱', async () => {
    eastmoneyClientMock.fetchGlobalMarketTrend.mockResolvedValue([
      {
        dateTime: '2026-09-25T13:30:00.000Z',
        label: '09:30',
        value: 100.5,
        open: 100,
        high: 101,
        low: 99,
        average: null,
        changePercent: null,
        volume: 1200,
        amount: null
      },
      {
        dateTime: '2026-09-25T13:35:00.000Z',
        label: '09:35',
        value: 102.5,
        open: 100.5,
        high: 103,
        low: 100,
        average: null,
        changePercent: 1.99,
        volume: 2400,
        amount: null
      },
      {
        dateTime: '2026-09-25T13:40:00.000Z',
        label: '09:40',
        value: 101.5,
        open: 102.5,
        high: 103,
        low: 101,
        average: null,
        changePercent: -0.98,
        volume: 1800,
        amount: null
      }
    ]);

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );
    await openInvestmentWorkspace('大盘行情');
    await userEvent.click(await screen.findByRole('button', { name: /美股 道琼斯/ }));
    expect(
      within(screen.getByLabelText('全球主要指数行情')).getAllByRole('button', { pressed: true })
    ).toHaveLength(1);
    const chartModeGroup = screen.getByRole('group', { name: '走势图模式' });
    expect(within(chartModeGroup).getByRole('button', { name: '分时' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(within(chartModeGroup).getByRole('button', { name: 'K 线' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    await userEvent.click(screen.getByRole('button', { name: 'K 线' }));
    expect(within(chartModeGroup).getByRole('button', { name: 'K 线' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(within(chartModeGroup).getByRole('button', { name: '分时' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );

    const chart = await screen.findByRole('img', { name: '道琼斯K线图' });
    expect(chart.querySelectorAll('.investments-global-kline-volume-bar')).toHaveLength(3);
    expect(chart).toHaveTextContent('成交量');
    expect(chart.querySelectorAll('.investments-global-kline-candle rect')).toHaveLength(3);
    const chartWrap = chart.parentElement!;
    vi.spyOn(chartWrap, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 560,
      bottom: 282,
      width: 560,
      height: 282,
      toJSON: () => ({})
    } as DOMRect);
    fireEvent.mouseMove(chartWrap, { clientX: 280 });
    expect(await screen.findByRole('status', { name: 'K线详情' })).toHaveTextContent('开');
    expect(screen.getByRole('status', { name: 'K线详情' })).toHaveTextContent('高');
    expect(screen.getByRole('status', { name: 'K线详情' })).toHaveTextContent('低');
    expect(screen.getByRole('status', { name: 'K线详情' })).toHaveTextContent('量');

    const chartRangeGroup = screen.getByRole('group', { name: '历史趋势范围' });
    const oneMonth = within(chartRangeGroup).getByRole('button', { name: '1 月' });
    expect(oneMonth).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(oneMonth);
    expect(oneMonth).toHaveAttribute('aria-pressed', 'true');
    expect(within(chartModeGroup).getByRole('button', { name: '分时' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('可以增删改自选题材并保留数据来源', async () => {
    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('板块监控');
    expect(await screen.findByText('测试细分行业')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'A 股行业涨跌' })).toBeInTheDocument();
    expect(screen.getByText(/东方财富公开板块行情/)).toBeInTheDocument();

    const boardHead = document.querySelector(
      '.investments-market-board-card-head'
    ) as HTMLButtonElement;
    expect(boardHead).toBeTruthy();
    expect(boardHead).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(boardHead);
    expect(boardHead).toHaveAttribute('aria-expanded', 'true');
    const controls = boardHead.getAttribute('aria-controls');
    expect(controls).toBeTruthy();
    expect(document.getElementById(controls as string)).toBeTruthy();
    fireEvent.click(boardHead);
    expect(boardHead).toHaveAttribute('aria-expanded', 'false');
    expect(boardHead).not.toHaveAttribute('aria-controls');
  });

  it('录入持有份额时,输入法组词期间按 Enter 或 Escape 不会提交或取消', async () => {
    useAppPreferences.getState().setInvestmentWatchlist([
      {
        id: 'watch-ime',
        name: '输入法份额测试基金',
        code: '000008',
        platform: '东方财富',
        tags: ['指数'],
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z'
      }
    ]);

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('基金自选');
    await userEvent.click(screen.getByRole('button', { name: '待填写' }));
    const input = screen.getByLabelText('输入法份额测试基金持有份额');
    await userEvent.type(input, '123');

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    expect(screen.getByLabelText('输入法份额测试基金持有份额')).toBeInTheDocument();
    expect(useAppPreferences.getState().investmentWatchlist[0].holdingShares).toBeUndefined();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByLabelText('输入法份额测试基金持有份额')).not.toBeInTheDocument();
  });

  it('移除自选前先确认，取消时保留自选', async () => {
    useAppPreferences.getState().setInvestmentWatchlist([
      {
        id: 'watch-keep',
        name: '保留的自选基金',
        code: '000006',
        platform: '东方财富',
        tags: ['指数'],
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z'
      }
    ]);

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('基金自选');
    await userEvent.click(screen.getByRole('button', { name: '移除 保留的自选基金' }));

    const dialog = screen.getByRole('dialog', { name: '移除自选' });
    expect(dialog).toHaveTextContent('保留的自选基金');
    expect(useAppPreferences.getState().investmentWatchlist).toHaveLength(1);

    await userEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('dialog', { name: '移除自选' })).not.toBeInTheDocument();
    expect(useAppPreferences.getState().investmentWatchlist).toHaveLength(1);
    expect(screen.getByText('保留的自选基金')).toBeInTheDocument();
  });

  it('确认移除自选后给出可撤销提示，撤销可恢复原记录', async () => {
    useAppPreferences.getState().setInvestmentWatchlist([
      {
        id: 'watch-undo',
        name: '可撤销的自选基金',
        code: '000007',
        platform: '东方财富',
        tags: ['指数'],
        note: '长期观察',
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-02T00:00:00.000Z'
      }
    ]);

    render(
      <MemoryRouter>
        <InvestmentsPage />
      </MemoryRouter>
    );

    await openInvestmentWorkspace('基金自选');
    await userEvent.click(screen.getByRole('button', { name: '移除 可撤销的自选基金' }));
    const dialog = screen.getByRole('dialog', { name: '移除自选' });
    await userEvent.click(within(dialog).getByRole('button', { name: '确认移除' }));

    expect(useAppPreferences.getState().investmentWatchlist).toEqual([]);
    const removedToast = document.querySelector('.toast') as HTMLElement;
    expect(removedToast).toHaveTextContent('已移除自选“可撤销的自选基金”。');
    expect(removedToast).toHaveFocus();

    await userEvent.click(within(removedToast).getByRole('button', { name: '撤销' }));

    expect(useAppPreferences.getState().investmentWatchlist).toEqual([
      expect.objectContaining({
        id: 'watch-undo',
        name: '可撤销的自选基金',
        code: '000007',
        platform: '东方财富',
        tags: ['指数'],
        note: '长期观察',
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-02T00:00:00.000Z'
      })
    ]);
    const restoredToast = document.querySelector('.toast') as HTMLElement;
    expect(restoredToast).toHaveTextContent('已恢复自选“可撤销的自选基金”。');
    expect(restoredToast).toHaveFocus();
    expect(screen.getByText('可撤销的自选基金')).toBeInTheDocument();
  });
});
