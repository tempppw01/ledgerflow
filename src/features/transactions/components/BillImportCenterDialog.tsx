import { useRef } from 'react';
import {
  FileCheck2,
  FileUp,
  X,
  AlertTriangle,
  BookOpen,
  Download,
  SearchCheck
} from 'lucide-react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useDialogFocus } from '../../../shared/lib/useDialogFocus';
import { WECHAT_LOGO_URL, ALIPAY_LOGO_URL } from '../../../shared/config/brandAssets';
import type { BillImportMode } from '../../../shared/lib/billImport';
import { useTFallback } from '../../../shared/lib/useTFallback';

type BillSource = 'wechat' | 'alipay';

interface BillImportCenterDialogProps {
  open: boolean;
  onClose: () => void;
  highlightSource?: BillSource | null;
  importMode: BillImportMode;
  onImportModeChange: (mode: BillImportMode) => void;
  onImport: (source: BillSource) => void;
  onExport: () => void;
  onCheckDuplicates: () => void;
}

export function BillImportCenterDialog({
  open,
  onClose,
  highlightSource,
  importMode,
  onImportModeChange,
  onImport,
  onExport,
  onCheckDuplicates
}: BillImportCenterDialogProps) {
  const tf = useTFallback();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(open, dialogRef, onClose);
  if (!open) return null;
  const modeTitle = (mode: BillImportMode) =>
    tf(
      'transactions.importCenter.modes.' + mode + '.title',
      mode === 'incremental' ? '增量导入' : mode === 'merge' ? '合并覆盖' : '覆盖导入'
    );
  const modeDescription = (mode: BillImportMode) =>
    tf(
      'transactions.importCenter.modes.' + mode + '.description',
      mode === 'incremental'
        ? '跳过重复记录，保留已有账目。'
        : mode === 'merge'
          ? '相同记录以本次文件内容更新。'
          : '现有账单先移入回收站，再写入本次文件。'
    );
  const sourceCard = (source: BillSource, logo: string, title: string, description: string) => (
    <article
      className={'bill-import-source-card ' + (highlightSource === source ? 'is-highlighted' : '')}
    >
      <div className="bill-import-source-heading">
        <img src={logo} alt="" aria-hidden="true" />
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </div>
      <div className="bill-import-source-actions">
        <button type="button" className="primary" onClick={() => onImport(source)}>
          <FileUp size={16} aria-hidden="true" />
          {source === 'wechat'
            ? tf('transactions.importCenter.wechatAction', '导入微信')
            : tf('transactions.importCenter.alipayAction', '导入支付宝')}
        </button>
        <Link to={'/docs/bill-import#' + source} target="_blank" rel="noopener noreferrer">
          <BookOpen size={15} aria-hidden="true" />
          {tf('transactions.importCenter.readSourceGuide', '查看说明')}
        </Link>
      </div>
    </article>
  );
  return createPortal(
    <div className="bill-import-dialog-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        id="bill-import-center-dialog"
        className="bill-import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bill-import-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="bill-import-dialog-header">
          <div>
            <span className="bill-import-eyebrow">
              {tf('transactions.importCenter.eyebrow', '账单导入中心 · 本地解析')}
            </span>
            <h2 id="bill-import-dialog-title">
              {tf('transactions.importCenter.title', '导入账单')}
            </h2>
            <p>
              {tf(
                'transactions.importCenter.description',
                '选择账单来源与导入策略，文件会在当前浏览器中解析。'
              )}
            </p>
          </div>
          <button
            type="button"
            className="bill-import-dialog-close"
            aria-label={tf('transactions.importCenter.close', '关闭导入中心')}
            title={tf('transactions.importCenter.close', '关闭导入中心')}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="bill-import-dialog-body">
          <section className="bill-import-section" aria-labelledby="bill-import-sources-title">
            <div className="bill-import-section-heading">
              <span>01</span>
              <div>
                <h3 id="bill-import-sources-title">
                  {tf('transactions.importCenter.sourcesTitle', '选择账单来源')}
                </h3>
                <p>
                  {tf(
                    'transactions.importCenter.sourcesDescription',
                    '从官方账单文件开始，导入后可在预检步骤确认。'
                  )}
                </p>
              </div>
            </div>
            <div className="bill-import-source-grid">
              {sourceCard(
                'wechat',
                WECHAT_LOGO_URL,
                tf('transactions.importCenter.wechatTitle', '微信支付'),
                tf('transactions.importCenter.wechatDescription', '适合导入微信支付账单 CSV。')
              )}
              {sourceCard(
                'alipay',
                ALIPAY_LOGO_URL,
                tf('transactions.importCenter.alipayTitle', '支付宝'),
                tf('transactions.importCenter.alipayDescription', '适合导入支付宝账单 CSV。')
              )}
            </div>
          </section>
          <section className="bill-import-section" aria-labelledby="bill-import-mode-title">
            <div className="bill-import-section-heading">
              <span>02</span>
              <div>
                <h3 id="bill-import-mode-title">
                  {tf('transactions.importCenter.modeTitle', '确认导入策略')}
                </h3>
                <p>
                  {tf(
                    'transactions.importCenter.modeDescription',
                    '默认采用增量模式，已有记录会按唯一标识进行处理。'
                  )}
                </p>
              </div>
            </div>
            <div className="bill-import-mode-grid">
              {(['incremental', 'merge', 'overwrite'] as BillImportMode[]).map((mode) => (
                <label
                  key={mode}
                  className={
                    'bill-import-mode-option ' + (importMode === mode ? 'is-selected' : '')
                  }
                >
                  <input
                    type="radio"
                    name="bill-import-mode"
                    value={mode}
                    checked={importMode === mode}
                    onChange={() => onImportModeChange(mode)}
                  />
                  <span>
                    <strong>{modeTitle(mode)}</strong>
                    <small>{modeDescription(mode)}</small>
                  </span>
                </label>
              ))}
            </div>
            {importMode === 'overwrite' ? (
              <p className="bill-import-warning" role="alert">
                <AlertTriangle size={17} aria-hidden="true" />
                {tf(
                  'transactions.importCenter.overwriteWarning',
                  '覆盖模式会先将现有账单移入回收站，写入前仍需预检确认。'
                )}
              </p>
            ) : null}
          </section>
          <section className="bill-import-tools" aria-labelledby="bill-import-tools-title">
            <div>
              <span className="bill-import-tool-icon">
                <FileCheck2 size={18} aria-hidden="true" />
              </span>
              <div>
                <h3 id="bill-import-tools-title">
                  {tf('transactions.importCenter.toolsTitle', '整理与校验')}
                </h3>
                <p>
                  {tf(
                    'transactions.importCenter.toolsDescription',
                    '导入前后都可以导出当前结果或检查重复账单。'
                  )}
                </p>
              </div>
            </div>
            <div className="bill-import-tool-actions">
              <button type="button" onClick={onExport}>
                <Download size={16} aria-hidden="true" />
                {tf('transactions.importCenter.export', '导出当前结果 CSV')}
              </button>
              <button type="button" onClick={onCheckDuplicates}>
                <SearchCheck size={16} aria-hidden="true" />
                {tf('transactions.importCenter.duplicates', '检测重复账单')}
              </button>
            </div>
          </section>
        </div>
        <footer className="bill-import-dialog-footer">
          <Link to="/docs/bill-import" target="_blank" rel="noopener noreferrer">
            <BookOpen size={16} aria-hidden="true" />
            {tf('transactions.importCenter.fullGuide', '阅读完整导入指南')}
          </Link>
          <button type="button" onClick={onClose}>
            {tf('transactions.importCenter.done', '完成')}
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}
