import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { registerApiTranslator } from '../shared/lib/apiErrorTranslator';
import { setFormattingLocale } from '../shared/lib/format';
import { locales, resolveLanguage } from '../shared/lib/language';
import zhTranslation from './locales/zh/translation.json';

const initialLanguage = resolveLanguage(
  typeof window === 'undefined' ? null : window.localStorage.getItem('i18nextLng')
);

function applyDocumentLanguage(language: string) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : language;
}

/**
 * 语言切换后同步 <html lang>,避免浏览器/字体回退策略仍按旧语言渲染,
 * 也让需要区分中英文的输入法、朗读工具拿到正确语言。
 */
function handleLanguageChanged(language: string) {
  applyDocumentLanguage(language);
  // 文档标题不在这里改:它要跟着**路由**走(WCAG 2.4.2 要求每个页面有自己的标题),
  // 由 src/shared/lib/documentTitle.ts 的 useDocumentTitle 统一写入,
  // 那里同时依赖 i18n.language —— 切语言时会跟着重算,不需要第二个写入方。
  // 金额简写(万/亿 与 K/M/B)跟随界面语言,避免英文界面里出现「¥1.84万」。
  setFormattingLocale(language);
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    lng: initialLanguage,
    fallbackLng: { ja: ['en', 'zh'], ko: ['en', 'zh'], default: ['zh'] },
    resources: {
      zh: { translation: zhTranslation }
    },
    initImmediate: false,
    supportedLngs: Object.keys(locales),
    load: 'currentOnly',
    ns: ['translation'],
    defaultNS: 'translation',
    debug: import.meta.env.DEV,
    interpolation: {
      escapeValue: false
    },
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: 'i18nextLng',
      caches: ['localStorage']
    },
    react: {
      useSuspense: false
    }
  });

applyDocumentLanguage(i18n.language || initialLanguage);
setFormattingLocale(i18n.language || initialLanguage);
i18n.off('languageChanged', handleLanguageChanged);
i18n.on('languageChanged', handleLanguageChanged);

// 只转换静态译文，保留键名，插值和账本数据不参与转换。
async function traditionalChinese() {
  const { Converter } = await import('opencc-js/cn2t');
  const convert = Converter({ from: 'cn', to: 'twp' });
  return JSON.parse(JSON.stringify(zhTranslation), (_, value) =>
    typeof value === 'string' ? convert(value).replaceAll('賬', '帳') : value
  );
}

export async function ensureLanguageResources(language?: string): Promise<void> {
  const target = resolveLanguage(language || i18n.language);
  if (i18n.hasResourceBundle(target, 'translation')) return;
  if (target === 'zh-TW') {
    i18n.addResourceBundle(target, 'translation', await traditionalChinese());
  } else if (target === 'en') {
    const en = await import('./locales/en/translation.json');
    i18n.addResourceBundle(target, 'translation', en.default);
  } else if (target === 'ja' || target === 'ko') {
    const [resource] = await Promise.all([
      target === 'ja'
        ? import('./locales/ja/translation.json')
        : import('./locales/ko/translation.json'),
      ensureLanguageResources('en')
    ]);
    i18n.addResourceBundle(target, 'translation', resource.default);
  }
}

// 初次加载时 i18next 可能已解析到兜底语言，挂载前重新解析一次。
export const languageResourcesReady = ensureLanguageResources(initialLanguage)
  .then(async () => {
    if (i18n.resolvedLanguage !== initialLanguage) await i18n.changeLanguage(initialLanguage);
  })
  .catch(async () => {
    await i18n.changeLanguage('zh');
  });
// API 层的错误文案走同一个 i18n 实例(那边不在模块顶层引入 i18n,避免影响初始化顺序)
registerApiTranslator((key, options) => i18n.t(key, options));

export default i18n;
