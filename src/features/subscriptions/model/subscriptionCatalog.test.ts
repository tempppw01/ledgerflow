import { describe, expect, it } from 'vitest';
import { resolveBrandMark } from './brandMark';
import {
  SUBSCRIPTION_CATALOG,
  SUBSCRIPTION_CATALOG_CATEGORIES,
  SUBSCRIPTION_CATALOG_VERIFIED_AT,
  filterSubscriptionCatalog
} from './subscriptionCatalog';

describe('subscriptionCatalog', () => {
  it('目录条目完整且价格口径可追溯', () => {
    expect(SUBSCRIPTION_CATALOG.length).toBeGreaterThanOrEqual(40);
    expect(new Set(SUBSCRIPTION_CATALOG.map((item) => item.id)).size).toBe(
      SUBSCRIPTION_CATALOG.length
    );

    const categoryIds = new Set(SUBSCRIPTION_CATALOG_CATEGORIES.map((item) => item.id));
    for (const item of SUBSCRIPTION_CATALOG) {
      expect(item.name.trim()).not.toBe('');
      expect(item.provider.trim()).not.toBe('');
      expect(item.amount).toBeGreaterThan(0);
      expect(['CNY', 'USD']).toContain(item.currency);
      expect(item.priceNote.trim()).not.toBe('');
      expect(item.verifiedAt).toBe(SUBSCRIPTION_CATALOG_VERIFIED_AT);
      expect(item.sourceUrl).toMatch(/^https:\/\//);
      expect(categoryIds.has(item.category)).toBe(true);
      // 每个条目都必须能命中内置品牌标识(图标或品牌色文字瓦片),不能只剩通用占位图。
      expect(resolveBrandMark(item.name, item.provider)).not.toBeNull();
    }
  });

  it('关键服务的价格与公开渠道核对值一致', () => {
    const byId = new Map(SUBSCRIPTION_CATALOG.map((item) => [item.id, item]));
    expect(byId.get('apple-music-individual')).toMatchObject({ amount: 12, currency: 'CNY' });
    expect(byId.get('icloud-plus-200gb')).toMatchObject({ amount: 21, currency: 'CNY' });
    expect(byId.get('microsoft-365-personal')).toMatchObject({ amount: 39, currency: 'CNY' });
    expect(byId.get('chatgpt-plus')).toMatchObject({ amount: 20, currency: 'USD' });
    expect(byId.get('claude-pro')).toMatchObject({ amount: 20, currency: 'USD' });
    expect(byId.get('github-copilot-pro')).toMatchObject({ amount: 10, currency: 'USD' });
    expect(byId.get('netflix-standard')).toMatchObject({ amount: 19.99, currency: 'USD' });
    expect(byId.get('spotify-premium-individual')).toMatchObject({
      amount: 12.99,
      currency: 'USD'
    });
    expect(byId.get('tencent-video-vip')).toMatchObject({ amount: 25, currency: 'CNY' });
    expect(byId.get('baidu-netdisk-svip')).toMatchObject({ amount: 30, currency: 'CNY' });
  });

  it('可以按关键词与类别筛选,且大小写与首尾空格不敏感', () => {
    const aiItems = filterSubscriptionCatalog(SUBSCRIPTION_CATALOG, '', 'ai');
    expect(aiItems.map((item) => item.id).sort()).toEqual(
      ['chatgpt-plus', 'claude-pro', 'github-copilot-pro', 'perplexity-pro'].sort()
    );

    expect(
      filterSubscriptionCatalog(SUBSCRIPTION_CATALOG, '  chatgpt ', 'all').map((item) => item.id)
    ).toEqual(['chatgpt-plus']);
    expect(filterSubscriptionCatalog(SUBSCRIPTION_CATALOG, 'netflix', 'music')).toEqual([]);
    expect(filterSubscriptionCatalog(SUBSCRIPTION_CATALOG, '不存在的服务', 'all')).toEqual([]);
    expect(
      filterSubscriptionCatalog(SUBSCRIPTION_CATALOG, '2026-08', 'streaming').map((item) => item.id)
    ).toEqual(['apple-tv-plus']);
  });
});
