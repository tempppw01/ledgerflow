import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoModeProvider } from '../../features/auth/ui/DemoModeProvider';
import { PREFER_LOGIN_STORAGE_KEY } from '../../features/auth/ui/demoMode';
import { DatabaseSettingsRoute } from './DatabaseSettingsRoute';

/**
 * `/database-settings` 在演示态必须整页换掉,而不是进去之后让每个按钮各自失败。
 *
 * 这一页里有五条**写库**路径(导出 SQL 转储、备份文件导入、WebDAV 恢复、本地恢复、快照恢复)
 * 外加一个 MySQL 手动快照面板。演示模式没有数据库,让用户进到那里轻则处处失败,
 * 重则某条路径真的写进去 —— 那正是演示模式最不该发生的事。
 */
const demoState = vi.hoisted(() => ({ isDemo: false }));

vi.mock('./lazyPages', () => ({
  DatabaseSettingsPage: () => <div>真实的备份设置页</div>
}));

vi.mock('../../features/auth/ui/demoMode', async () => {
  const actual = await vi.importActual<typeof import('../../features/auth/ui/demoMode')>(
    '../../features/auth/ui/demoMode'
  );
  return { ...actual, useDemoMode: () => ({ ...demoState, exitDemo: vi.fn() }) };
});

describe('DatabaseSettingsRoute', () => {
  beforeEach(() => {
    demoState.isDemo = false;
    localStorage.clear();
  });

  it('非演示态照常渲染真实的备份设置页', () => {
    render(<DatabaseSettingsRoute />);

    expect(screen.getByText('真实的备份设置页')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '演示模式没有数据库' })).not.toBeInTheDocument();
  });

  it('演示态只给一句说明,连那个页面都不挂载', () => {
    demoState.isDemo = true;

    render(<DatabaseSettingsRoute />);

    expect(screen.getByRole('heading', { name: '演示模式没有数据库' })).toBeInTheDocument();
    expect(screen.queryByText('真实的备份设置页')).not.toBeInTheDocument();
  });

  it('演示态的说明页给出回到真账号的入口', () => {
    demoState.isDemo = true;

    render(
      <DemoModeProvider>
        <DatabaseSettingsRoute />
      </DemoModeProvider>
    );

    const exitLinks = screen.getAllByRole('button', { name: '登录以使用你的账本' });
    // 一个是说明页上的按钮,一个是常驻角标上的
    expect(exitLinks.length).toBeGreaterThanOrEqual(1);
  });

  it('演示标记只认 provider 的状态,不看 localStorage 里有没有偏好键', () => {
    localStorage.setItem(PREFER_LOGIN_STORAGE_KEY, '1');
    demoState.isDemo = true;

    render(<DatabaseSettingsRoute />);

    expect(screen.getByRole('heading', { name: '演示模式没有数据库' })).toBeInTheDocument();
  });
});
