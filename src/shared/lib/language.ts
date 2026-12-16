export const locales = {
  zh: 'zh-CN',
  'zh-TW': 'zh-TW',
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR'
} as const;

export type Language = keyof typeof locales;

export function resolveLanguage(value?: string | null): Language {
  const [language, region] = (value ?? '').toLowerCase().split(/[-_]/);
  if (language === 'zh' && ['hant', 'tw', 'hk', 'mo'].includes(region)) return 'zh-TW';
  if (language === 'en' || language === 'ja' || language === 'ko') return language;
  return 'zh';
}
