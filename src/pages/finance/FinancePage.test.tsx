import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { FinancePage } from './FinancePage';
import { sendAiChat } from '../../features/assistant/api/openaiCompatibleClient';

const settings = { baseUrl: 'https://example.com', apiKey: '', model: 'test' };
vi.mock('../../shared/store/useAiSettings', () => ({
  useAiSettings: (select: (s: typeof settings) => unknown) => select(settings)
}));
vi.mock('../../features/assistant/api/openaiCompatibleClient', () => ({ sendAiChat: vi.fn() }));
const news = {
  id: '1',
  title: '财政部公告',
  link: 'https://news.10jqka.com.cn/example',
  source: '同花顺财经'
};
const east = {
  data: {
    code: '1',
    data: {
      fastNewsList: [
        { code: '2', title: '市场快讯一' },
        { code: '3', title: news.title }
      ]
    }
  }
};
describe('FinancePage', () => {
  beforeEach(() => {
    settings.apiKey = '';
    localStorage.clear();
    vi.resetAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        Response.json(url.includes('eastmoney') ? east : { data: { news: [news] } })
      )
    );
  });
  it('interleaves both providers, removes duplicates and opens the corresponding article', async () => {
    render(<FinancePage />);
    await screen.findByRole('heading', { name: news.title });
    expect(screen.getByRole('link', { name: /打开原文/ })).toHaveAttribute('href', news.link);
    const newsList = screen.getByRole('group', { name: '市场资讯列表' });
    const originButton = within(newsList).getByRole('button', { name: /财政部公告/ });
    const eastButton = within(newsList).getByRole('button', { name: /东方财富/ });
    expect(within(newsList).getAllByRole('button', { name: /财政部公告/ })).toHaveLength(1);
    expect(originButton).toHaveAttribute('aria-pressed', 'true');
    expect(originButton).toHaveAttribute('aria-controls', 'finance-news-lead');
    expect(eastButton).toHaveAttribute('aria-pressed', 'false');
    expect(document.getElementById('finance-news-lead')).toHaveTextContent(news.title);
    fireEvent.click(eastButton);
    expect(eastButton).toHaveAttribute('aria-pressed', 'true');
    expect(originButton).toHaveAttribute('aria-pressed', 'false');
    expect(document.getElementById('finance-news-lead')).toHaveTextContent('市场快讯一');
    expect(screen.getByRole('link', { name: /打开原文/ })).toHaveAttribute(
      'href',
      'https://finance.eastmoney.com/a/2.html'
    );
    expect(sendAiChat).not.toHaveBeenCalled();
  });
  it('分类标签通过 id 关联资讯面板,并随点击与方向键更新面板名称', async () => {
    render(<FinancePage />);
    await screen.findByRole('heading', { name: news.title });

    const tablist = screen.getByRole('tablist', { name: '资讯栏目' });
    expect(within(tablist).getAllByRole('tab')).toHaveLength(6);
    const yaowenTab = within(tablist).getByRole('tab', { name: '财经要闻' });
    expect(yaowenTab).toHaveAttribute('id', 'finance-category-tab-yaowen');
    expect(yaowenTab).toHaveAttribute('aria-controls', 'finance-category-panel');
    expect(yaowenTab).toHaveAttribute('aria-selected', 'true');

    const panel = screen.getByRole('tabpanel', { name: '财经要闻' });
    expect(panel).toHaveAttribute('id', 'finance-category-panel');
    expect(panel).toHaveAttribute('aria-labelledby', 'finance-category-tab-yaowen');
    expect(panel).toHaveAttribute('tabindex', '0');
    expect(within(panel).getByRole('group', { name: '市场资讯列表' })).toBeInTheDocument();

    fireEvent.click(within(tablist).getByRole('tab', { name: '宏观经济' }));

    const macroTab = within(tablist).getByRole('tab', { name: '宏观经济' });
    expect(macroTab).toHaveAttribute('aria-selected', 'true');
    expect(yaowenTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel', { name: '宏观经济' })).toHaveAttribute(
      'aria-labelledby',
      'finance-category-tab-macro'
    );

    fireEvent.keyDown(macroTab, { key: 'ArrowRight' });

    const industryTab = within(tablist).getByRole('tab', { name: '产经新闻' });
    expect(industryTab).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(industryTab);
    expect(screen.getByRole('tabpanel', { name: '产经新闻' })).toHaveAttribute(
      'aria-labelledby',
      'finance-category-tab-industry'
    );
  });
  it('keeps the feed summary if the longer preview fails', async () => {
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (String(url).includes('news-excerpt')) return new Response('', { status: 503 });
      if (String(url).includes('eastmoney')) return Response.json(east);
      return Response.json({
        data: {
          news: [
            {
              ...news,
              link: 'https://news.10jqka.com.cn/20261213/c682824771.shtml',
              summary: '原始摘要'
            }
          ]
        }
      });
    });
    render(<FinancePage />);
    await screen.findByText('原始摘要');
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining('news-excerpt'), expect.anything())
    );
    expect(screen.getByText('原始摘要')).toBeInTheDocument();
  });
  it('summarizes only public excerpts and reuses the result', async () => {
    settings.apiKey = 'configured';
    vi.mocked(sendAiChat).mockResolvedValue({ content: '来自两家媒体的摘要' });
    render(<FinancePage />);
    await screen.findByText('来自两家媒体的摘要');
    expect(JSON.parse(vi.mocked(sendAiChat).mock.calls[0][0].messages[0].text!)).toEqual([
      ['同花顺财经', news.title, ''],
      ['东方财富', '市场快讯一', '']
    ]);
    fireEvent.click(screen.getByRole('button', { name: '刷新' }));
    await screen.findByText('来自两家媒体的摘要');
    expect(sendAiChat).toHaveBeenCalledTimes(1);
  });
  it('keeps articles available when one provider and AI both fail', async () => {
    settings.apiKey = 'configured';
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    vi.mocked(sendAiChat).mockRejectedValue(new Error('unavailable'));
    render(<FinancePage />);
    await waitFor(() => expect(sendAiChat).toHaveBeenCalled());
    expect(screen.getByRole('heading', { name: '市场快讯一' })).toBeInTheDocument();
    expect(screen.queryByText(/AI 速览/)).toBeNull();
  });

  it('加载新闻时以状态区播报加载中', () => {
    vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
    render(<FinancePage />);

    const loading = screen.getByText('正在获取市场资讯…');
    expect(loading).toHaveAttribute('role', 'status');
    expect(loading).toHaveAttribute('aria-live', 'polite');
    const panel = screen.getByRole('tabpanel', { name: '财经要闻' });
    expect(panel).toHaveAttribute('id', 'finance-category-panel');
    expect(panel).toContainElement(loading);
  });
});
