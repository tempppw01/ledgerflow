import { fetchEastmoneyMarketNews } from '../../investments/api/eastmoneyMarketClient';
import {
  fetchTonghuashunNews,
  type TonghuashunNewsCategory,
  type TonghuashunNewsItem
} from './tonghuashunNewsClient';

const columns = {
  today: '102',
  yaowen: '101',
  industry: '103',
  market: '104',
  global: '105',
  macro: '102',
  commentary: '101'
};

export async function loadMarketFeed(category: TonghuashunNewsCategory, signal: AbortSignal) {
  const request = new AbortController();
  const abort = () => request.abort();
  if (signal.aborted) abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 6000);
  const deadline = request.signal;
  const feeds = await Promise.allSettled([
    fetchTonghuashunNews(category, 16, deadline),
    fetchEastmoneyMarketNews(columns[category], 16, deadline).then((items) =>
      items
        .filter((item) => {
          if (category === 'macro')
            return /经济|央行|利率|通胀|财政|就业|货币|GDP|CPI|PPI/i.test(
              item.title + item.summary
            );
          if (category === 'commentary')
            return /观点|研报|分析|评论|机构|解读|预计|认为/.test(item.title + item.summary);
          return true;
        })
        .map((item) => ({ ...item, publishedAt: item.time, source: '东方财富' }))
    )
  ]).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  });
  if (feeds.every((feed) => feed.status === 'rejected')) throw new Error('News unavailable');
  const seen = new Set<string>();
  const result: TonghuashunNewsItem[] = [];
  for (let i = 0; i < 16 && result.length < 16; i++) {
    for (const [source, feed] of feeds.entries()) {
      const item = feed.status === 'fulfilled' ? feed.value[i] : null;
      if (!item || !/^https?:\/\//i.test(item.link)) continue;
      const title = item.title.replace(/[\s\p{P}]/gu, '').toLowerCase();
      if (!title || seen.has(title) || seen.has(item.link)) continue;
      seen.add(title);
      seen.add(item.link);
      result.push({ ...item, id: `${source}:${item.id}` });
    }
  }
  return result.slice(0, 16);
}
