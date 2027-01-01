import { useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDialogFocus } from '../../shared/lib/useDialogFocus';
import { listVisibleShortcuts } from '../../shared/config/keyboardShortcuts';

interface KeyboardShortcutsDialogProps {
  open: boolean;
  isDemo: boolean;
  onClose: () => void;
}

/**
 * 「?」打开的快捷键说明。之前这些快捷键只在 AppLayout 的键盘事件里存在,
 * 界面上找不到任何提示 —— 只有已经知道的人才会用。
 */
export function KeyboardShortcutsDialog({ open, isDemo, onClose }: KeyboardShortcutsDialogProps) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLElement | null>(null);
  // 焦点收进弹层、Tab 不跑到背后、Escape 关闭、关闭后还给打开它的元素。
  useDialogFocus(open, dialogRef, onClose);

  if (!open) return null;

  const shortcuts = listVisibleShortcuts({ isDemo });

  return (
    <div className="shortcuts-overlay" role="presentation" onClick={onClose}>
      <section
        ref={dialogRef}
        className="shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="keyboard-shortcuts-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="shortcuts-header">
          <span className="shortcuts-mark" aria-hidden="true">
            <Keyboard size={20} />
          </span>
          <div className="shortcuts-heading">
            <h2 id="keyboard-shortcuts-title">{t('layout.shortcuts.title')}</h2>
            <p>{t('layout.shortcuts.subtitle')}</p>
          </div>
          <button
            type="button"
            className="icon-btn shortcuts-close"
            onClick={onClose}
            aria-label={t('layout.shortcuts.close')}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <ul className="shortcuts-list">
          {shortcuts.map((item) => (
            <li key={item.id} className="shortcuts-row">
              <span className="shortcuts-label">{t(item.labelKey, item.defaultLabel)}</span>
              <kbd className="shortcuts-key">{item.key}</kbd>
            </li>
          ))}
        </ul>

        <footer className="shortcuts-footer">
          <p>{t('layout.shortcuts.pauseHint')}</p>
          <button type="button" className="primary shortcuts-done" onClick={onClose}>
            {t('layout.shortcuts.dismiss')}
          </button>
        </footer>
      </section>
    </div>
  );
}
