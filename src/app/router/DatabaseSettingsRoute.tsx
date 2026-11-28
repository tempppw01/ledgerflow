import { useDemoMode } from '../../features/auth/ui/demoMode';
import { useTFallback } from '../../shared/lib/useTFallback';
import { DatabaseSettingsPage } from './lazyPages';

/**
 * `/database-settings` 的入口(路由层,不是页面层)。
 *
 * 为什么要在路由层分叉:这个页面里有**五条写库路径** —— 导出 SQL 转储、备份文件导入、
 * WebDAV 恢复、本地恢复、快照恢复,还有 MySQL 手动快照面板。演示模式没有数据库,
 * 让用户进到那里,轻则每个按钮都失败,重则某条路径真的写进去(那正是演示模式最不该发生的事)。
 *
 * 做成路由层的包装组件而不是在页面内部加判断,是因为那个页面有 1965 行、几十个 hook:
 * 在演示态整页不渲染,连它的副作用(读取快照、读取数据库状态)都不存在。
 */
export function DatabaseSettingsRoute() {
  const { isDemo, exitDemo } = useDemoMode();
  const tf = useTFallback();

  if (!isDemo) {
    return <DatabaseSettingsPage />;
  }

  return (
    <section className="auth-gate">
      <div className="auth-card">
        <div className="auth-card-head">
          <div>
            <h1>{tf('demo.databaseTitle', '演示模式没有数据库')}</h1>
            <p>
              {tf(
                'demo.databaseBody',
                '导出、导入、备份与恢复都要读写数据库,演示模式下不可用。登录后就能用。'
              )}
            </p>
          </div>
        </div>
        <button type="button" className="primary auth-submit" onClick={exitDemo}>
          {tf('demo.signIn', '登录以使用你的账本')}
        </button>
      </div>
    </section>
  );
}
