import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ensureLanguageResources } from '../../i18n';
import { resolveLanguage, type Language } from '../../shared/lib/language';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { Toast } from '../../shared/ui/Toast';
import { useMenuKeyboard } from '../../shared/lib/useMenuKeyboard';
import './language-switcher.css';

const LANGUAGES: Array<{ value: Language; label: string; shortLabel: string; badge?: string }> = [
  { value: 'zh', label: '简体中文', shortLabel: '中文' },
  { value: 'zh-TW', label: '繁體中文', shortLabel: '繁中' },
  { value: 'ja', label: '日本語', shortLabel: '日本語', badge: 'beta' },
  { value: 'ko', label: '한국어', shortLabel: '한국어', badge: 'beta' },
  { value: 'en', label: 'English', shortLabel: 'EN', badge: 'beta' }
];

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const activeLanguage = resolveLanguage(i18n.language || i18n.resolvedLanguage);
  const requestId = useRef(0);
  // role="menu" 的方向键导航 + 关闭后归还焦点(下面自己的 Escape 处理保持不变)。
  useMenuKeyboard(open, menuRef, () => setOpen(false));
  const current = LANGUAGES.find((language) => language.value === activeLanguage) ?? LANGUAGES[0];
  const title = t('layout.languageSwitch', { defaultValue: '切换语言' });
  const visibleLabel = t('layout.language', { defaultValue: '语言' });

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const activeOption = menuRef.current?.querySelector<HTMLButtonElement>('[data-active="true"]');
    activeOption?.focus();
  }, [open]);

  const selectLanguage = useCallback(
    async (language: Language) => {
      setOpen(false);
      setLoadFailed(false);
      triggerRef.current?.focus();
      const id = ++requestId.current;
      if (language !== activeLanguage) {
        try {
          await ensureLanguageResources(language);
          if (requestId.current === id) await i18n.changeLanguage(language);
        } catch {
          if (requestId.current === id) setLoadFailed(true);
        }
      }
    },
    [activeLanguage, i18n]
  );

  return (
    <div className="language-switcher" ref={rootRef} data-open={open ? 'true' : 'false'}>
      <button
        ref={triggerRef}
        type="button"
        className="language-switcher-trigger"
        onClick={() => setOpen((value) => !value)}
        title={`${title}: ${current.shortLabel}`}
        aria-label={`${title}：${current.shortLabel}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-language={activeLanguage}
      >
        <span className="language-switcher-icon-shell" aria-hidden="true">
          <Globe size={16} aria-hidden />
        </span>
        <span className="language-switcher-copy">
          <span className="language-switcher-label">{visibleLabel}</span>
          <strong className="language-switcher-current">{current.shortLabel}</strong>
        </span>
        <ChevronDown className="language-switcher-chevron" aria-hidden />
      </button>
      <Toast
        visible={loadFailed}
        message={t('layout.languageLoadFailed')}
        variant="error"
        onClose={() => setLoadFailed(false)}
      />

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          className="language-switcher-menu"
          role="menu"
          aria-label={title}
        >
          <div className="language-switcher-menu-title" aria-hidden="true">
            {title}
          </div>
          {LANGUAGES.map((language) => {
            const isActive = language.value === activeLanguage;
            return (
              <button
                key={language.value}
                lang={language.value}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                data-active={isActive}
                className={
                  isActive ? 'language-switcher-option is-active' : 'language-switcher-option'
                }
                onClick={() => selectLanguage(language.value)}
              >
                <span className="language-switcher-option-label">{language.label}</span>
                {language.badge ? (
                  <span className="language-switcher-option-badge">{language.badge}</span>
                ) : null}
                {isActive ? <Check className="language-switcher-check" aria-hidden /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
