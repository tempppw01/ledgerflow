import { afterEach, describe, expect, it } from 'vitest';
import { formatCurrencyAuto } from '../shared/lib/format';
import { getDateLocale } from '../shared/lib/i18nDate';
import { resolveLanguage } from '../shared/lib/language';
import i18n, { ensureLanguageResources, languageResourcesReady } from './index';

describe('language selection', () => {
  afterEach(async () => {
    await i18n.changeLanguage('zh');
  });

  it.each([
    ['ja-JP', 'ja', 'ja-JP', '取引履歴', '¥1億'],
    ['ko-KR', 'ko', 'ko-KR', '거래 내역', '¥1억'],
    ['zh-Hant-HK', 'zh-TW', 'zh-TW', '交易流水', '¥1億']
  ])('loads and remembers %s', async (alias, language, locale, title, amount) => {
    await languageResourcesReady;
    expect(resolveLanguage(alias)).toBe(language);
    await ensureLanguageResources(alias);
    await i18n.changeLanguage(language);
    expect(i18n.resolvedLanguage).toBe(language);
    expect(document.documentElement.lang).toBe(language);
    expect(localStorage.getItem('i18nextLng')).toBe(language);
    expect(i18n.t('nav.transactions')).toBe(title);
    expect(getDateLocale(alias)).toBe(locale);
    expect(formatCurrencyAuto(100000000)).toBe(amount);
  });

  it('converts only UI strings and leaves interpolated names and Simplified Chinese intact', async () => {
    await ensureLanguageResources('zh-TW');
    await i18n.changeLanguage('zh-TW');
    expect(i18n.t('nav.categoriesAccounts')).toBe('帳戶與分類');
    expect(i18n.t('accounts.presetQuickAddTitle', { name: '我的账户' })).toContain('我的账户');
    await i18n.changeLanguage('zh');
    expect(i18n.t('nav.categoriesAccounts')).toBe('账户与分类');
  });
});
