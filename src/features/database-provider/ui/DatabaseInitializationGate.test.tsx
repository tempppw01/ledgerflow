import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseInitializationGate } from './DatabaseInitializationGate';
import { DemoModeProvider } from '../../auth/ui/DemoModeProvider';

const { getDatabaseSetupStatusMock, demoState } = vi.hoisted(() => ({
  getDatabaseSetupStatusMock: vi.fn(),
  demoState: { isDemo: false }
}));

vi.mock('../../../shared/api/databaseProviderClient', () => ({
  getDatabaseSetupStatus: () => getDatabaseSetupStatusMock(),
  initializeDatabaseProvider: vi.fn()
}));

vi.mock('../../auth/ui/AuthGate', () => ({
  AuthGate: ({ children }: { children: ReactNode }) => children
}));

vi.mock('../../auth/ui/demoMode', async () => {
  const actual =
    await vi.importActual<typeof import('../../auth/ui/demoMode')>('../../auth/ui/demoMode');
  return { ...actual, useDemoMode: () => ({ ...demoState, enterDemo: vi.fn() }) };
});

vi.mock('./SqlDataSyncGate', () => ({
  SqlDataSyncGate: ({ children }: { children: ReactNode }) => children
}));

describe('DatabaseInitializationGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    demoState.isDemo = false;
    localStorage.clear();
    sessionStorage.clear();
  });

  it('demo mode bypasses database status checks and initialization', async () => {
    demoState.isDemo = true;

    render(
      <DemoModeProvider>
        <DatabaseInitializationGate>
          <div>应用内容</div>
        </DatabaseInitializationGate>
      </DemoModeProvider>
    );

    expect(await screen.findByText('应用内容')).toBeInTheDocument();
    expect(getDatabaseSetupStatusMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: '初始化数据存储' })).not.toBeInTheDocument();
  });

  it('blocks the application until a database provider is initialized', async () => {
    getDatabaseSetupStatusMock.mockResolvedValue({
      initialized: false,
      provider: null,
      deploymentId: null,
      initializedAt: null,
      allowedProviders: ['sqlite'],
      configuredProvider: 'sqlite',
      configurationMismatch: false
    });

    render(
      <DatabaseInitializationGate>
        <div>应用内容</div>
      </DatabaseInitializationGate>
    );

    expect(await screen.findByRole('heading', { name: '初始化数据存储' })).toBeInTheDocument();
    expect(screen.queryByText('应用内容')).not.toBeInTheDocument();
  });

  it('renders the application after a provider has been initialized', async () => {
    getDatabaseSetupStatusMock.mockResolvedValue({
      initialized: true,
      provider: 'sqlite',
      deploymentId: 'deployment-cached',
      initializedAt: '2026-07-17T00:00:00.000Z',
      allowedProviders: ['sqlite'],
      configuredProvider: 'sqlite',
      configurationMismatch: false
    });

    render(
      <DatabaseInitializationGate>
        <div>应用内容</div>
      </DatabaseInitializationGate>
    );

    await waitFor(() => expect(screen.getByText('应用内容')).toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: '初始化数据存储' })).not.toBeInTheDocument();
  });

  it('uses the cached initialized status while the server status is revalidated', () => {
    const cachedStatus = {
      initialized: true,
      provider: 'sqlite',
      deploymentId: 'deployment-cached',
      initializedAt: '2026-07-17T00:00:00.000Z',
      allowedProviders: ['sqlite'],
      configuredProvider: 'sqlite',
      configurationMismatch: false
    };
    localStorage.setItem('ledgerflow-database-status-cache', JSON.stringify(cachedStatus));
    getDatabaseSetupStatusMock.mockReturnValue(new Promise(() => undefined));

    render(
      <DatabaseInitializationGate>
        <div>应用内容</div>
      </DatabaseInitializationGate>
    );

    expect(screen.getByText('应用内容')).toBeInTheDocument();
    expect(screen.queryByText('正在检查数据库初始化状态...')).not.toBeInTheDocument();
  });

  it('keeps the application visible and retries before showing a status warning', async () => {
    const cachedStatus = {
      initialized: true,
      provider: 'sqlite',
      deploymentId: 'deployment-cached',
      initializedAt: '2026-07-17T00:00:00.000Z',
      allowedProviders: ['sqlite'],
      configuredProvider: 'sqlite',
      configurationMismatch: false
    };
    localStorage.setItem('ledgerflow-database-status-cache', JSON.stringify(cachedStatus));
    getDatabaseSetupStatusMock.mockRejectedValue(new Error('network unavailable'));

    render(
      <DatabaseInitializationGate>
        <div>应用内容</div>
      </DatabaseInitializationGate>
    );

    expect(screen.getByText('应用内容')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '初始化数据存储' })).not.toBeInTheDocument();
    await waitFor(() => expect(getDatabaseSetupStatusMock).toHaveBeenCalledTimes(3), {
      timeout: 3000
    });
    expect(
      await screen.findByText('数据库状态检查暂时失败，已继续使用上次确认的配置。')
    ).toBeInTheDocument();
  });

  it('does not show a warning when a retry succeeds', async () => {
    const cachedStatus = {
      initialized: true,
      provider: 'sqlite',
      deploymentId: 'deployment-cached',
      initializedAt: '2026-07-17T00:00:00.000Z',
      allowedProviders: ['sqlite'],
      configuredProvider: 'sqlite',
      configurationMismatch: false
    };
    localStorage.setItem('ledgerflow-database-status-cache', JSON.stringify(cachedStatus));
    getDatabaseSetupStatusMock
      .mockRejectedValueOnce(new Error('SQLITE_BUSY'))
      .mockResolvedValue(cachedStatus);

    render(
      <DatabaseInitializationGate>
        <div>应用内容</div>
      </DatabaseInitializationGate>
    );

    expect(screen.getByText('应用内容')).toBeInTheDocument();
    await waitFor(() => expect(getDatabaseSetupStatusMock).toHaveBeenCalledTimes(2));
    expect(
      screen.queryByText('数据库状态检查暂时失败,已继续使用上次确认的配置。')
    ).not.toBeInTheDocument();
  });

  it('reuses an initialized status after the gate is remounted', async () => {
    getDatabaseSetupStatusMock.mockResolvedValue({
      initialized: true,
      provider: 'sqlite',
      deploymentId: 'deployment-cached',
      initializedAt: '2026-07-17T00:00:00.000Z',
      allowedProviders: ['sqlite'],
      configuredProvider: 'sqlite',
      configurationMismatch: false
    });

    const firstRender = render(
      <DatabaseInitializationGate>
        <div>应用内容</div>
      </DatabaseInitializationGate>
    );
    await screen.findByText('应用内容');
    firstRender.unmount();

    getDatabaseSetupStatusMock.mockReturnValue(new Promise(() => undefined));
    render(
      <DatabaseInitializationGate>
        <div>应用内容</div>
      </DatabaseInitializationGate>
    );

    expect(screen.getByText('应用内容')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '初始化数据存储' })).not.toBeInTheDocument();
  });
});
