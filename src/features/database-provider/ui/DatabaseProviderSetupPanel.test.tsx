import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { DatabaseProviderSetupPanel } from './DatabaseProviderSetupPanel';

const getDatabaseSetupStatusMock = vi.hoisted(() => vi.fn());
const initializeProviderMock = vi.hoisted(() => vi.fn());

vi.mock('../../../shared/api/databaseProviderClient', () => ({
  getDatabaseSetupStatus: () => getDatabaseSetupStatusMock(),
  initializeDatabaseProvider: (input: unknown) => initializeProviderMock(input)
}));

describe('DatabaseProviderSetupPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('disables MySQL before initialization when its connection is not configured', async () => {
    getDatabaseSetupStatusMock.mockResolvedValue({
      initialized: false,
      provider: null,
      deploymentId: null,
      initializedAt: null,
      allowedProviders: ['sqlite', 'mysql'],
      providerAvailability: {
        sqlite: { configured: true, message: '' },
        mysql: {
          configured: false,
          message: '未检测到 MySQL 配置，请先设置 MYSQL_URL 或 MYSQL_HOST。'
        }
      },
      configuredProvider: null,
      configurationMismatch: false
    });

    render(<DatabaseProviderSetupPanel />);

    expect(await screen.findByRole('radio', { name: /SQLite/ })).toBeEnabled();
    expect(screen.getByRole('radio', { name: /MySQL/ })).toBeDisabled();
    expect(
      screen.getByText('未检测到 MySQL 配置，请先设置 MYSQL_URL 或 MYSQL_HOST。')
    ).toBeVisible();
    expect(screen.getByRole('button', { name: '初始化 SQLite' })).toBeEnabled();
  });

  /*
   * 初始化是**不可逆**的(初始化后不能直接切换数据存储类型),所以它值得一次确认。
   * 换成 ConfirmDialog 之后:弹层里能看到「确定初始化为 SQLite」,取消则一个字节都不改。
   */
  const uninitializedStatus = {
    initialized: false,
    provider: null,
    deploymentId: null,
    initializedAt: null,
    allowedProviders: ['sqlite', 'mysql'],
    providerAvailability: {
      sqlite: { configured: true, message: '' },
      mysql: {
        configured: false,
        message: '未检测到 MySQL 配置,请先设置 MYSQL_URL 或 MYSQL_HOST。'
      }
    },
    configuredProvider: null,
    configurationMismatch: false
  };

  it('初始化前先弹确认,取消则什么都不做', async () => {
    getDatabaseSetupStatusMock.mockResolvedValue(uninitializedStatus);

    render(<DatabaseProviderSetupPanel />);
    // 先等状态读完:按钮在读到 availability 之前是 disabled 的,点了不会打开弹层
    await screen.findByRole('radio', { name: /SQLite/ });
    fireEvent.click(screen.getByRole('button', { name: '初始化 SQLite' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('确定初始化为 SQLite');
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));

    expect(initializeProviderMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('确认之后才真的初始化,并显示已锁定', async () => {
    getDatabaseSetupStatusMock.mockResolvedValue(uninitializedStatus);
    initializeProviderMock.mockResolvedValue({
      ...uninitializedStatus,
      initialized: true,
      provider: 'sqlite',
      configuredProvider: 'sqlite'
    });

    render(<DatabaseProviderSetupPanel />);
    // 先等状态读完:按钮在读到 availability 之前是 disabled 的,点了不会打开弹层
    await screen.findByRole('radio', { name: /SQLite/ });
    fireEvent.click(screen.getByRole('button', { name: '初始化 SQLite' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '确认' }));

    await waitFor(() =>
      expect(initializeProviderMock).toHaveBeenCalledWith({ provider: 'sqlite' })
    );
    expect(await screen.findByText('已锁定为 SQLite。')).toBeVisible();
  });
});
