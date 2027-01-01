import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject
} from 'react';
import { ArrowDown, ArrowUp, CornerDownLeft, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDialogFocus } from '../../shared/lib/useDialogFocus';
import { filterCommandPaletteEntries, type CommandPaletteEntry } from './commandPaletteModel';

interface CommandPaletteProps {
  open: boolean;
  entries: readonly CommandPaletteEntry[];
  onClose: () => void;
  onSelect: (entry: CommandPaletteEntry) => void;
}

/**
 * 全局命令面板(Ctrl/⌘+K):搜页面、搜操作、键盘直达。
 * 关闭时整体卸载,下次打开查询词与选中项自动归零。
 */
export function CommandPalette(props: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  /*
   * 焦点管理必须由**常驻**的外层持有:useFocusOrigin 要在弹层打开前就记录「是谁打开的」
   * (点击顶栏按钮 / Ctrl+K 时的当前焦点)。如果把 hook 放进只在打开时才挂载的内层,
   * 输入框 autoFocus 会先发生,来源元素就丢了,关闭后焦点只能掉回 body。
   */
  useDialogFocus(props.open, dialogRef, props.onClose);
  if (!props.open) return null;
  return <CommandPalettePanel {...props} dialogRef={dialogRef} />;
}

function CommandPalettePanel({
  entries,
  onClose,
  onSelect,
  dialogRef
}: CommandPaletteProps & { dialogRef: RefObject<HTMLDivElement> }) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const visible = useMemo(() => filterCommandPaletteEntries(entries, query), [entries, query]);

  // 列表因输入变短时,保证选中项仍落在有效范围内。
  useEffect(() => {
    setActiveIndex((index) => (visible.length === 0 ? 0 : Math.min(index, visible.length - 1)));
  }, [visible.length]);

  const activeEntry = visible[activeIndex] ?? null;
  const activeOptionId = activeEntry ? `command-option-${activeEntry.id}` : undefined;

  // 键盘移动选中项时,把它滚进可视区域。
  useEffect(() => {
    if (!activeOptionId) return;
    const node = document.getElementById(activeOptionId);
    node?.scrollIntoView?.({ block: 'nearest' });
  }, [activeOptionId]);

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (visible.length > 0) setActiveIndex((index) => (index + 1) % visible.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (visible.length > 0) {
        setActiveIndex((index) => (index - 1 + visible.length) % visible.length);
      }
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(Math.max(0, visible.length - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeEntry) onSelect(activeEntry);
    }
  };

  return (
    <div className="command-palette-overlay" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label={t('layout.palette.title', '搜索或跳转')}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="command-palette-search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            aria-label={t('layout.palette.placeholder', '搜索页面或操作…')}
            placeholder={t('layout.palette.placeholder', '搜索页面或操作…')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            className="command-palette-close"
            onClick={onClose}
            aria-label={t('layout.palette.close', '关闭搜索')}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div
          id="command-palette-listbox"
          className="command-palette-list"
          role="listbox"
          aria-label={t('layout.palette.title', '搜索或跳转')}
        >
          {visible.length === 0 ? (
            <div className="command-palette-empty" role="status">
              <strong>{t('layout.palette.empty', '没有找到匹配的页面或操作')}</strong>
              <p>{t('layout.palette.emptyHint', '换个关键词试试，或按 Esc 关闭。')}</p>
            </div>
          ) : (
            visible.map((entry, index) => {
              const previousGroup = index > 0 ? visible[index - 1].group : null;
              const isActive = index === activeIndex;
              return (
                <Fragment key={entry.id}>
                  {previousGroup !== entry.group ? (
                    <div className="command-palette-group" role="presentation">
                      {entry.group === 'actions'
                        ? t('layout.palette.groupActions', '快捷操作')
                        : t('layout.palette.groupPages', '页面')}
                    </div>
                  ) : null}
                  <div
                    id={`command-option-${entry.id}`}
                    role="option"
                    aria-selected={isActive}
                    className={`command-palette-option${isActive ? ' is-active' : ''}`}
                    onMouseMove={() => {
                      if (!isActive) setActiveIndex(index);
                    }}
                    onClick={() => onSelect(entry)}
                  >
                    {entry.icon ? (
                      <span className="command-palette-option-icon" aria-hidden="true">
                        <entry.icon size={17} />
                      </span>
                    ) : null}
                    <span className="command-palette-option-copy">
                      <strong>{entry.label}</strong>
                      {entry.subtitle ? <small>{entry.subtitle}</small> : null}
                    </span>
                    {entry.shortcut ? (
                      <kbd className="command-palette-kbd">{entry.shortcut}</kbd>
                    ) : null}
                  </div>
                </Fragment>
              );
            })
          )}
        </div>

        <footer className="command-palette-footer" aria-hidden="true">
          <span className="command-palette-footer-item">
            <kbd>
              <ArrowUp size={12} />
            </kbd>
            <kbd>
              <ArrowDown size={12} />
            </kbd>
            {t('layout.palette.footerNavigate', '选择')}
          </span>
          <span className="command-palette-footer-item">
            <kbd>
              <CornerDownLeft size={12} />
            </kbd>
            {t('layout.palette.footerSelect', '打开')}
          </span>
          <span className="command-palette-footer-item">
            <kbd>Esc</kbd>
            {t('layout.palette.footerClose', '关闭')}
          </span>
        </footer>
      </div>
    </div>
  );
}
