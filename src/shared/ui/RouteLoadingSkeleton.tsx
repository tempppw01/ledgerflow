import { useTranslation } from 'react-i18next';

/**
 * 懒加载路由切换时的占位骨架。
 *
 * 原来 Suspense 的 fallback 只有一行裸文字,页面 chunk 到达后整块内容从左上角顶出来;
 * 现在用与正文同宽的卡片骨架占住首屏,加载完成的瞬间不发生整页跳动。
 * 读屏只听到一句「页面加载中…」(视觉骨架全部 aria-hidden)。
 */
export function RouteLoadingSkeleton() {
  const { t } = useTranslation();
  return (
    <div className="route-loading" role="status" aria-live="polite" aria-busy="true">
      <span className="visually-hidden">{t('common.pageLoading', '页面加载中…')}</span>
      <div className="route-loading-head" aria-hidden="true">
        <div className="skeleton route-loading-kicker" />
        <div className="skeleton route-loading-title" />
        <div className="skeleton route-loading-subtitle" />
      </div>
      <div className="route-loading-cards" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <div key={index} className="route-loading-card">
            <div className="skeleton route-loading-card-label" />
            <div className="skeleton route-loading-card-value" />
          </div>
        ))}
      </div>
      <div className="route-loading-panel" aria-hidden="true">
        <div className="skeleton route-loading-panel-head" />
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className="route-loading-row">
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        ))}
      </div>
    </div>
  );
}
