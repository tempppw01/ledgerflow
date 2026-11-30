import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  getDatabaseSetupStatus,
  type DatabaseSetupStatus
} from '../../../shared/api/databaseProviderClient';
import { DatabaseProviderSetupPanel } from './DatabaseProviderSetupPanel';
import { SqlDataSyncGate } from './SqlDataSyncGate';
import { AuthGate } from '../../auth/ui/AuthGate';
import { useDemoMode } from '../../auth/ui/demoMode';
import { ensureDeploymentScope } from '../model/deploymentScope';
import { useTFallback } from '../../../shared/lib/useTFallback';
import { APP_LOGO_URL } from '../../../shared/config/app';

interface DatabaseInitializationGateProps {
  children: ReactNode;
}

const DATABASE_STATUS_CACHE_KEY = 'ledgerflow-database-status-cache';
const DATABASE_STATUS_RETRY_DELAYS_MS = [250, 750];

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function readCachedStatus(): DatabaseSetupStatus | null {
  try {
    const raw =
      window.localStorage.getItem(DATABASE_STATUS_CACHE_KEY) ||
      window.sessionStorage.getItem(DATABASE_STATUS_CACHE_KEY);
    if (!raw) return null;
    const status = JSON.parse(raw) as DatabaseSetupStatus;
    if (!status.initialized || status.configurationMismatch) return null;
    window.localStorage.setItem(DATABASE_STATUS_CACHE_KEY, JSON.stringify(status));
    window.sessionStorage.removeItem(DATABASE_STATUS_CACHE_KEY);
    return status;
  } catch {
    return null;
  }
}

function writeCachedStatus(status: DatabaseSetupStatus) {
  try {
    if (status.initialized && !status.configurationMismatch) {
      window.localStorage.setItem(DATABASE_STATUS_CACHE_KEY, JSON.stringify(status));
      window.sessionStorage.removeItem(DATABASE_STATUS_CACHE_KEY);
    } else {
      window.localStorage.removeItem(DATABASE_STATUS_CACHE_KEY);
      window.sessionStorage.removeItem(DATABASE_STATUS_CACHE_KEY);
    }
  } catch {
    // The setup endpoint remains authoritative when browser storage is unavailable.
  }
}

function cachedStatusIdentity(status: DatabaseSetupStatus | null) {
  if (!status) return null;
  if (status.deploymentId) return status.deploymentId;
  return status.provider && status.initializedAt
    ? `${status.provider}:${status.initializedAt}`
    : null;
}

export function DatabaseInitializationGate({ children }: DatabaseInitializationGateProps) {
  const { isDemo, enterDemo } = useDemoMode();
  const [status, setStatus] = useState<DatabaseSetupStatus | null>(() => readCachedStatus());
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(() => !readCachedStatus());
  const requestIdRef = useRef(0);
  const tf = useTFallback();

  const loadStatus = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(!readCachedStatus());
    setError('');

    let lastError: unknown = null;
    for (let attempt = 0; attempt <= DATABASE_STATUS_RETRY_DELAYS_MS.length; attempt += 1) {
      if (attempt > 0) {
        await wait(DATABASE_STATUS_RETRY_DELAYS_MS[attempt - 1]);
        if (requestId !== requestIdRef.current) return;
      }

      try {
        const nextStatus = await getDatabaseSetupStatus();
        if (requestId !== requestIdRef.current) return;
        if (
          ensureDeploymentScope(nextStatus.deploymentId, cachedStatusIdentity(readCachedStatus()))
        ) {
          window.location.reload();
          return;
        }
        writeCachedStatus(nextStatus);
        setStatus(nextStatus);
        setError('');
        setLoading(false);
        return;
      } catch (reason) {
        if (requestId !== requestIdRef.current) return;
        lastError = reason;
      }
    }

    if (requestId !== requestIdRef.current) return;
    setError(
      lastError instanceof Error
        ? lastError.message
        : tf('databaseSetup.statusFailed', '无法连接数据库初始化服务。')
    );
    setLoading(false);
  }, [tf]);

  useEffect(() => {
    // 演示模式不需要数据库:连初始化状态都不问(服务端连不上时演示模式也要能用)。
    if (isDemo) return;
    void loadStatus();
    return () => {
      requestIdRef.current += 1;
    };
  }, [isDemo, loadStatus]);

  const handleInitialized = (nextStatus: DatabaseSetupStatus) => {
    if (ensureDeploymentScope(nextStatus.deploymentId)) {
      window.location.reload();
      return;
    }
    writeCachedStatus(nextStatus);
    setStatus(nextStatus);
  };

  /*
   * 演示模式:**不挂 SqlDataSyncGate**,直接进 AuthGate。
   *
   * 这是演示模式「一次都不碰数据库」的结构性保证,而不是靠某个分支记得别写 ——
   * 整份快照的读取、初始导入与防抖推送都长在 SqlDataSyncGate 里,它不在这棵树里就没有了。
   * (数据库未初始化时也能进:演示模式本来就不需要数据库。)
   */
  if (isDemo) {
    return <AuthGate>{children}</AuthGate>;
  }

  if (status?.initialized && !status.configurationMismatch) {
    return (
      <>
        <AuthGate>
          <SqlDataSyncGate>{children}</SqlDataSyncGate>
        </AuthGate>
        {error ? (
          <div className="sql-sync-notice is-error" role="status" aria-live="polite">
            <span className="sql-sync-notice-dot" aria-hidden="true" />
            <span>
              {tf(
                'databaseSetup.statusCheckFailed',
                '数据库状态检查暂时失败，已继续使用上次确认的配置。'
              )}
            </span>
            <button type="button" onClick={() => void loadStatus()}>
              {tf('databaseSetup.retry', '重试')}
            </button>
          </div>
        ) : null}
      </>
    );
  }

  /*
   * 「连不上初始化服务」与底层那句原文(例如 HTTP 500)原本挤在同一行里:
   * 一句是给用户看的,一句是给排查看的。拆成标题 + 诊断详情之后,报错块才有主次。
   */
  const connectionFailedText = tf('databaseSetup.statusFailed', '无法连接数据库初始化服务。');
  const connectionDetail = error && error !== connectionFailedText ? error : '';

  return (
    <main className="database-initialization-gate">
      <div className="database-initialization-gate-inner">
        <header className="database-initialization-gate-head">
          <img className="database-initialization-logo" src={APP_LOGO_URL} alt="" />
          <p className="database-initialization-kicker">
            {tf('databaseSetup.kicker', 'LEDGERFLOW DATABASE')}
          </p>
          <h1>{tf('databaseSetup.initializationTitle', '初始化数据存储')}</h1>
          <p className="database-initialization-lede">
            {tf(
              'dataBackup.sync.initDescription',
              '完成数据库类型初始化后，才能使用 LedgerFlow 的记账、分析和备份功能。'
            )}
          </p>
        </header>

        {loading ? (
          <p className="sync-tip">
            {tf('databaseSetup.checkingStatus', '正在检查数据库初始化状态...')}
          </p>
        ) : null}
        {error ? (
          <section className="panel database-initialization-error" role="alert">
            <div className="database-initialization-error-body">
              <p className="database-initialization-error-title">{connectionFailedText}</p>
              {connectionDetail ? (
                <p className="database-initialization-error-detail">{connectionDetail}</p>
              ) : null}
            </div>
            <button type="button" onClick={() => void loadStatus()}>
              {tf('databaseSetup.retryCheck', '重新检查')}
            </button>
          </section>
        ) : null}
        {status?.configurationMismatch ? (
          <section className="panel database-initialization-error">
            <p>
              {tf(
                'databaseSetup.mismatch',
                '部署环境指定的数据库类型与已锁定类型不一致，必须恢复部署配置或迁移到新实例。'
              )}
            </p>
          </section>
        ) : null}
        {status && !status.initialized ? (
          <DatabaseProviderSetupPanel onInitialized={handleInitialized} />
        ) : null}

        {/*
          数据库还没初始化(或者初始化服务连不上)时也要能看这个应用:演示模式不走数据库。
          文案明说不写库,并且说明数据库相关的功能要等初始化之后。
        */}
        <section className="panel database-initialization-demo">
          <p>
            {tf(
              'demo.fromSetupHint',
              '还没初始化数据库也可以先看看这个账本:演示模式不会写入任何数据库。'
            )}
          </p>
          <button type="button" onClick={enterDemo}>
            {tf('demo.enterFromSetup', '进入演示模式')}
          </button>
        </section>
      </div>
    </main>
  );
}
