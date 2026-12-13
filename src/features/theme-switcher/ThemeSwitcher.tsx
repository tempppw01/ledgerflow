import { useEffect, useId, useRef, useState } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useMenuKeyboard } from '../../shared/lib/useMenuKeyboard';
import { useAppPreferences } from '../../shared/store/useAppPreferences';
import './theme-switcher.css';

const OPTIONS = [
  { value: 'system', icon: Monitor, label: 'theme.system' },
  { value: 'light', icon: Sun, label: 'theme.light' },
  { value: 'dark', icon: Moon, label: 'theme.dark' }
] as const;

export function ThemeSwitcher() {
  const { t } = useTranslation();
  const theme = useAppPreferences((state) => state.theme);
  const setTheme = useAppPreferences((state) => state.setTheme);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = OPTIONS.find((option) => option.value === theme) ?? OPTIONS[0];
  const label = `${t('theme.switchLabel')}: ${t(current.label)}`;
  useMenuKeyboard(open, menu, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    function closeOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  return (
    <div
      ref={root}
      className="theme-switcher"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false);
      }}
    >
      <button
        type="button"
        className="theme-icon-btn"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? id : undefined}
        title={label}
        aria-label={label}
      >
        <current.icon size={18} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menu}
          className="theme-options"
          role="menu"
          id={id}
          aria-label={t('theme.switchLabel')}
        >
          {OPTIONS.map((option) => (
            <button
              type="button"
              key={option.value}
              role="menuitemradio"
              tabIndex={-1}
              aria-checked={theme === option.value}
              onClick={() => {
                setTheme(option.value);
                setOpen(false);
              }}
            >
              <option.icon size={16} aria-hidden="true" />
              {t(option.label)}
              {theme === option.value && <Check size={16} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
