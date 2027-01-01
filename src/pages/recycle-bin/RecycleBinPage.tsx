import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AWESOME_ILLUSTRATION_URL } from '../../shared/config/brandAssets';
import { formatCurrencyFixed2, formatDateTime } from '../../shared/lib/format';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { EmptyState } from '../../shared/ui/EmptyState';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';

const PAGE_SIZE = 10;

type RecycleBinEntryKind = 'transaction' | 'category' | 'account' | 'subscription';

interface RecycleBinEntry {
  id: string;
  kind: RecycleBinEntryKind;
  kindLabel: string;
  title: string;
  meta: string[];
  sortTime: number;
}

export function RecycleBinPage() {
  const { t } = useTranslation();
  const trashedTransactions = useFinanceStore((s) => s.trashedTransactions);
  const trashedCategories = useFinanceStore((s) => s.trashedCategories);
  const trashedAccounts = useFinanceStore((s) => s.trashedAccounts);
  const trashedSubscriptions = useFinanceStore((s) => s.trashedSubscriptions);
  const restoreTransaction = useFinanceStore((s) => s.restoreTransaction);
  const permanentlyDeleteTransaction = useFinanceStore((s) => s.permanentlyDeleteTransaction);
  const restoreCategory = useFinanceStore((s) => s.restoreCategory);
  const permanentlyDeleteCategory = useFinanceStore((s) => s.permanentlyDeleteCategory);
  const restoreAccount = useFinanceStore((s) => s.restoreAccount);
  const permanentlyDeleteAccount = useFinanceStore((s) => s.permanentlyDeleteAccount);
  const restoreSubscription = useFinanceStore((s) => s.restoreSubscription);
  const permanentlyDeleteSubscription = useFinanceStore((s) => s.permanentlyDeleteSubscription);
  const clearRecycleBin = useFinanceStore((s) => s.clearRecycleBin);
  /*
   * 只用来算「彻底删除某个账户会连带影响多少笔交易」。
   * 之所以要算:账户被彻底删除后,引用它的交易在**下一次同步**时会被服务端静默丢弃
   * (导入器会丢掉引用无法解析的行),这是用户在回收站里看不到的后果。
   */
  const transactions = useFinanceStore((s) => s.transactions);
  const [page, setPage] = useState(1);
  /*
   * 页面内提示,替代原来的 window.alert:那四句话都是「看着列表读」的信息
   * (恢复成未分类、账户被跳过…),弹一个阻塞对话框反而把它和列表分开了。
   */
  const [notice, setNotice] = useState<string | null>(null);
  /*
   * 彻底删除与清空回收站都是不可逆操作,原先弹原生确认框。
   * 换成 ConfirmDialog 之后:焦点被收进弹层、Esc 能关、样式与全站一致,
   * 而且「待确认的是哪一项」变成了页面状态 —— 用户能边看列表边确认。
   */
  const [pendingPermanentDelete, setPendingPermanentDelete] = useState<RecycleBinEntry | null>(
    null
  );
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  /*
   * 恢复成功后那一行会从列表里消失,焦点如果留在被移除的按钮上就会掉回 body。
   * 记下原位置,渲染完成后把焦点交给接替它的那一行「恢复」按钮;列表已空则交给提示。
   */
  const listRef = useRef<HTMLDivElement | null>(null);
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  const restoreFocusIndexRef = useRef<number | null>(null);
  /** 彻底删除/清空/被拦截后,提示更新时把焦点交给提示。 */
  const focusNoticeRef = useRef(false);

  const totalCount =
    trashedTransactions.length +
    trashedCategories.length +
    trashedAccounts.length +
    trashedSubscriptions.length;

  const allItems = useMemo<RecycleBinEntry[]>(
    () =>
      [
        ...trashedTransactions.map((item) => ({
          id: item.id,
          kind: 'transaction' as const,
          kindLabel: t('recycleBin.kinds.transaction'),
          title: item.note || t('recycleBin.transaction.unnamed'),
          meta: [
            t(`recycleBin.transactionTypes.${item.type}`, { defaultValue: item.type }),
            formatCurrencyFixed2(item.amount),
            t('recycleBin.transaction.deletedAt', {
              date: formatDateTime(item.trashedAt || item.updatedAt || item.date)
            })
          ],
          sortTime: new Date(item.trashedAt || item.updatedAt || item.date).getTime()
        })),
        ...trashedCategories.map((item) => ({
          id: item.id,
          kind: 'category' as const,
          kindLabel: t('recycleBin.kinds.category'),
          title: `${item.icon ? `${item.icon} ` : ''}${item.name}`,
          meta: [
            item.kind || t('recycleBin.category.unsetKind'),
            t('recycleBin.category.deletedAt', {
              date: formatDateTime(item.trashedAt || new Date().toISOString())
            })
          ],
          sortTime: new Date(item.trashedAt || 0).getTime()
        })),
        ...trashedAccounts.map((item) => ({
          id: item.id,
          kind: 'account' as const,
          kindLabel: t('recycleBin.kinds.account'),
          title: item.name,
          meta: [
            formatCurrencyFixed2(Number(item.balance ?? item.initialBalance ?? 0)),
            t('recycleBin.account.deletedAt', {
              date: formatDateTime(item.trashedAt || new Date().toISOString())
            })
          ],
          sortTime: new Date(item.trashedAt || 0).getTime()
        })),
        ...trashedSubscriptions.map((item) => ({
          id: item.id,
          kind: 'subscription' as const,
          kindLabel: t('recycleBin.kinds.subscription'),
          title: item.name,
          meta: [
            `${formatCurrencyFixed2(Number(item.amount ?? 0))} ${item.currency || 'CNY'}`,
            item.provider || t('recycleBin.subscription.unsetProvider'),
            t('recycleBin.subscription.deletedAt', {
              date: formatDateTime(item.trashedAt || item.updatedAt || new Date().toISOString())
            })
          ],
          sortTime: new Date(item.trashedAt || 0).getTime()
        }))
      ].sort((a, b) => b.sortTime - a.sortTime),
    [t, trashedAccounts, trashedCategories, trashedSubscriptions, trashedTransactions]
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const pagedItems = allItems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pageStart = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const pageEnd = Math.min(page * PAGE_SIZE, totalCount);

  useEffect(() => {
    setPage((current) => Math.min(current, totalPages));
  }, [totalPages]);

  useEffect(() => {
    if (restoreFocusIndexRef.current === null) return;
    const index = restoreFocusIndexRef.current;
    restoreFocusIndexRef.current = null;
    const restoreButtons = listRef.current?.querySelectorAll<HTMLButtonElement>(
      '.recycle-bin-actions button:first-child'
    );
    if (restoreButtons && restoreButtons.length > 0) {
      restoreButtons[Math.min(index, restoreButtons.length - 1)]?.focus();
    } else {
      noticeRef.current?.focus();
    }
  }, [pagedItems]);

  useEffect(() => {
    if (!focusNoticeRef.current || !notice) return;
    focusNoticeRef.current = false;
    noticeRef.current?.focus();
  }, [notice, pagedItems]);

  const handleRestore = (item: RecycleBinEntry) => {
    const index = pagedItems.findIndex((entry) => entry.kind === item.kind && entry.id === item.id);
    restoreFocusIndexRef.current = index >= 0 ? index : null;
    let message = t('recycleBin.restoreSuccess', { name: item.title });
    switch (item.kind) {
      case 'transaction': {
        /*
         * 恢复时 store 会把「分类已不在启用列表」的引用按“未分类”补回来
         * (见 shared/store/restoreCategoryReference.test.ts),这里必须说出来 ——
         * 用户点了恢复,却发现自己刚选的分类不见了,不说清就成了静默改口径。
         */
        const result = restoreTransaction(item.id);
        if (result.uncategorizedCount > 0) {
          message = t('recycleBin.restoreUncategorized', { count: result.uncategorizedCount });
        }
        break;
      }
      case 'category':
        restoreCategory(item.id);
        break;
      case 'account':
        restoreAccount(item.id);
        break;
      case 'subscription':
        restoreSubscription(item.id);
        break;
      default:
        return;
    }
    setNotice(message);
  };

  const handlePermanentDelete = (item: RecycleBinEntry) => {
    /*
     * 彻底删除**不可逆**,所以要先确认 —— 移入回收站、清空回收站本来都确认,
     * 只有这一条路径原先点一下就直接删掉了。
     *
     * 账户要单独处理:只要它还被交易引用就**拒绝删除**,并说清有几笔挡着。
     * 原因是账户一旦真的消失,那些交易会在下一次同步时被服务端静默丢弃
     * (导入器丢掉引用无法解析的行),而 `account_id` 是 NOT NULL、外键也不允许悬垂引用 ——
     * 「保留交易」在当前数据模型里表达不出来。回收站里那句「交易仍会保留」说的是**移入回收站**
     * 那一步(那一步确实是准的),但用户接着点彻底删除时并不知道交易也要跟着没。
     */
    const affectedTransactions =
      item.kind === 'account'
        ? transactions.filter((transaction) => transaction.accountId === item.id).length
        : 0;
    if (affectedTransactions > 0) {
      focusNoticeRef.current = true;
      setNotice(t('recycleBin.accountDeleteBlocked', { count: affectedTransactions }));
      return;
    }

    setPendingPermanentDelete(item);
  };

  /** 真正执行彻底删除(用户在弹层里确认之后才走到这里)。 */
  const confirmPermanentDelete = () => {
    const item = pendingPermanentDelete;
    setPendingPermanentDelete(null);
    if (!item) {
      return;
    }

    switch (item.kind) {
      case 'transaction':
        permanentlyDeleteTransaction(item.id);
        break;
      case 'category':
        permanentlyDeleteCategory(item.id);
        break;
      case 'account': {
        const result = permanentlyDeleteAccount(item.id);
        // 兜底:上面的预检查已经挡过,但store 也可能因为别的原因拒绝
        if (!result.ok) {
          focusNoticeRef.current = true;
          setNotice(t('recycleBin.accountDeleteBlocked', { count: result.count }));
          return;
        }
        break;
      }
      case 'subscription':
        permanentlyDeleteSubscription(item.id);
        break;
      default:
        return;
    }
    focusNoticeRef.current = true;
    setNotice(t('recycleBin.permanentDeleteSuccess', { name: item.title }));
  };

  const handleClearRecycleBin = () => {
    if (totalCount === 0) {
      return;
    }
    setClearConfirmOpen(true);
  };

  const confirmClearRecycleBin = () => {
    setClearConfirmOpen(false);

    /*
     * 清空回收站也会跳过「名下还有交易的账户」(与逐个彻底删除同一条规则)——
     * 跳过了就必须说出来,否则用户以为全清了,实际那几个账户还在,
     * 而且它们引用着的交易也没了着落。
     */
    const result = clearRecycleBin();
    setPage(1);
    focusNoticeRef.current = true;
    if (result.blockedAccountCount > 0) {
      setNotice(
        t('recycleBin.clearBlocked', {
          accounts: result.blockedAccountCount,
          transactions: result.blockedTransactionCount
        })
      );
    } else {
      setNotice(t('recycleBin.clearSuccess'));
    }
  };

  return (
    <section className="panel recycle-bin-page vi-page">
      <div className="recycle-bin-header">
        <div>
          <h2>{t('recycleBin.title')}</h2>
        </div>
        <div className="recycle-bin-header-actions">
          <span className="metric-chip">
            {t(totalCount === 1 ? 'recycleBin.countOne' : 'recycleBin.count', {
              count: totalCount
            })}
          </span>
          <button
            type="button"
            className="danger"
            disabled={totalCount === 0}
            onClick={handleClearRecycleBin}
          >
            {t('recycleBin.clear')}
          </button>
        </div>
      </div>

      {notice ? (
        <p ref={noticeRef} tabIndex={-1} className="recycle-bin-notice" role="status">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label={t('recycleBin.dismissNotice')}
          >
            ×
          </button>
        </p>
      ) : null}

      {totalCount === 0 ? (
        <EmptyState
          className="recycle-bin-empty-state"
          title={t('recycleBin.emptyTitle')}
          description={t('recycleBin.emptyDescription')}
          icon={
            <img className="recycle-bin-empty-illustration" src={AWESOME_ILLUSTRATION_URL} alt="" />
          }
        />
      ) : (
        <>
          <div className="recycle-bin-summary" aria-label={t('recycleBin.summaryAria')}>
            <article className="recycle-bin-stat">
              <span>{t('recycleBin.kinds.transaction')}</span>
              <strong>{trashedTransactions.length}</strong>
            </article>
            <article className="recycle-bin-stat">
              <span>{t('recycleBin.kinds.category')}</span>
              <strong>{trashedCategories.length}</strong>
            </article>
            <article className="recycle-bin-stat">
              <span>{t('recycleBin.kinds.account')}</span>
              <strong>{trashedAccounts.length}</strong>
            </article>
            <article className="recycle-bin-stat">
              <span>{t('recycleBin.kinds.subscription')}</span>
              <strong>{trashedSubscriptions.length}</strong>
            </article>
          </div>

          <div ref={listRef} className="recycle-bin-list" aria-label={t('recycleBin.listAria')}>
            {pagedItems.map((item) => (
              <article key={`${item.kind}-${item.id}`} className="recycle-bin-item">
                <div className="recycle-bin-item-main">
                  <span className={`recycle-bin-tag is-${item.kind}`}>{item.kindLabel}</span>
                  <strong>{item.title}</strong>
                  <div className="recycle-bin-meta">
                    {item.meta.map((meta, index) => (
                      <span key={`${item.id}-meta-${index}`}>{meta}</span>
                    ))}
                  </div>
                </div>
                <div className="recycle-bin-actions">
                  <button type="button" onClick={() => handleRestore(item)}>
                    {t('recycleBin.restore')}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => handlePermanentDelete(item)}
                  >
                    {t('recycleBin.deletePermanently')}
                  </button>
                </div>
              </article>
            ))}
          </div>

          <div className="recycle-bin-pagination">
            <small className="muted">
              {t('recycleBin.paginationSummary', {
                start: pageStart,
                end: pageEnd,
                total: totalCount,
                pageSize: PAGE_SIZE
              })}
            </small>
            <div className="recycle-bin-pagination-controls">
              <button type="button" disabled={page === 1} onClick={() => setPage(1)}>
                {t('recycleBin.firstPage')}
              </button>
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                {t('recycleBin.previousPage')}
              </button>
              <small className="muted">{t('recycleBin.page', { page, total: totalPages })}</small>
              <button
                type="button"
                disabled={page === totalPages}
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              >
                {t('recycleBin.nextPage')}
              </button>
              <button
                type="button"
                disabled={page === totalPages}
                onClick={() => setPage(totalPages)}
              >
                {t('recycleBin.lastPage')}
              </button>
            </div>
          </div>
        </>
      )}
      <ConfirmDialog
        open={Boolean(pendingPermanentDelete)}
        title={t('recycleBin.deletePermanently')}
        description={
          pendingPermanentDelete
            ? t('recycleBin.deletePermanentlyConfirm', { title: pendingPermanentDelete.title })
            : ''
        }
        confirmText={t('recycleBin.deletePermanently')}
        danger
        onConfirm={confirmPermanentDelete}
        onCancel={() => setPendingPermanentDelete(null)}
      />
      <ConfirmDialog
        open={clearConfirmOpen}
        title={t('recycleBin.clear')}
        description={t(
          totalCount === 1 ? 'recycleBin.clearConfirmOne' : 'recycleBin.clearConfirm',
          { count: totalCount }
        )}
        confirmText={t('recycleBin.clear')}
        danger
        onConfirm={confirmClearRecycleBin}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </section>
  );
}
