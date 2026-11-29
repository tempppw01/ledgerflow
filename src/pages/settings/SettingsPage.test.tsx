import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppPreferences } from '../../shared/store/useAppPreferences';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { useGlobalMemoryStore } from '../../shared/store/useGlobalMemoryStore';
import { useSmartBudgetStore } from '../../shared/store/useSmartBudgetStore';
import { SettingsPage } from './SettingsPage';

const apiMocks = vi.hoisted(() => ({
  getAccountSessions: vi.fn(),
  resetRelationalData: vi.fn(),
  getRelationalDataStatus: vi.fn()
}));

const settingsDemoState = vi.hoisted(() => ({ isDemo: false }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { resolvedLanguage: 'zh' }
  })
}));

/*
 * 页面在切换语言时会先 await `ensureLanguageResources`(英文包是按需 chunk),
 * 那会**加载真实的 i18n 模块** —— 而本文件把 react-i18next 整个 mock 掉了,
 * 真模块初始化时会因为拿不到真实实例而报错。这里把它挡掉,只留一个可 await 的空实现。
 */
vi.mock('../../i18n', () => ({
  ensureLanguageResources: () => Promise.resolve(),
  default: { changeLanguage: () => Promise.resolve() }
}));

vi.mock('../../features/auth/ui/authContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      email: 'owner@example.com',
      displayName: 'Owner'
    },
    updateProfile: vi.fn()
  })
}));

vi.mock('../../shared/api/authClient', () => ({
  changeAccountPassword: vi.fn(),
  verifyAccountPassword: vi.fn(),
  getAccountSessions: apiMocks.getAccountSessions,
  revokeAccountSession: vi.fn(),
  revokeOtherAccountSessions: vi.fn()
}));

vi.mock('../../features/auth/ui/demoMode', async () => {
  const actual = await vi.importActual<typeof import('../../features/auth/ui/demoMode')>(
    '../../features/auth/ui/demoMode'
  );
  return { ...actual, useDemoMode: () => ({ ...settingsDemoState }) };
});

vi.mock('../../shared/api/relationalDataClient', () => ({
  getRelationalDataStatus: apiMocks.getRelationalDataStatus,
  resetRelationalData: apiMocks.resetRelationalData
}));

describe('SettingsPage data reset', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    settingsDemoState.isDemo = false;
    window.localStorage.clear();
    apiMocks.getAccountSessions.mockReset().mockResolvedValue({ sessions: [] });
    apiMocks.getRelationalDataStatus.mockReset().mockResolvedValue({
      ok: true,
      hasData: true,
      counts: {
        accounts: 1,
        categories: 2,
        transactions: 3,
        subscriptions: 0,
        debts: 1,
        investment_positions: 1,
        investment_watchlists: 1
      },
      updatedAt: '2026-11-11T00:00:00.000Z'
    });
    apiMocks.resetRelationalData.mockReset().mockResolvedValue({
      ok: true,
      hasData: false,
      counts: {},
      updatedAt: null
    });
  });

  it('confirms the reset, clears every local ledger cache, and reloads', async () => {
    const reloadPage = vi.fn();
    const financeClear = vi.spyOn(useFinanceStore.persist, 'clearStorage');
    const preferencesClear = vi.spyOn(useAppPreferences.persist, 'clearStorage');
    const memoriesClear = vi.spyOn(useGlobalMemoryStore.persist, 'clearStorage');
    const budgetClear = vi.spyOn(useSmartBudgetStore.persist, 'clearStorage');

    render(
      <MemoryRouter>
        <SettingsPage reloadPage={reloadPage} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('tab', { name: 'settings.workspaces.data' }));

    await waitFor(() => expect(apiMocks.getRelationalDataStatus).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'settings.data.resetButton' }));

    expect(
      screen.getByRole('dialog', { name: 'settings.data.resetConfirmTitle' })
    ).toBeInTheDocument();
    expect(apiMocks.resetRelationalData).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'settings.data.resetConfirmButton' }));

    await waitFor(() => expect(apiMocks.resetRelationalData).toHaveBeenCalledTimes(1));
    expect(financeClear).toHaveBeenCalledTimes(1);
    expect(preferencesClear).toHaveBeenCalledTimes(1);
    expect(memoriesClear).toHaveBeenCalledTimes(1);
    expect(budgetClear).toHaveBeenCalledTimes(1);
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });
});

/*
 * 演示模式的设置页:账号栏与数据栏都要消失。
 *
 * 为什么必须藏起来而不是"点了报错":这两栏里有 getAccountSessions / getRelationalDataStatus
 * 两个**自动请求**(挂载即发),以及 resetRelationalData 这条会清库的按钮 ——
 * 演示模式没有数据库,让它们发出去就是「演示态碰到了数据库」。
 */
describe('SettingsPage 在演示模式下藏起账号与数据两栏', () => {
  beforeEach(() => {
    settingsDemoState.isDemo = true;
    apiMocks.getAccountSessions.mockReset().mockResolvedValue({ sessions: [] });
    apiMocks.getRelationalDataStatus.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('只留本机与 AI 相关的栏,默认落在偏好栏', () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    expect(
      screen.queryByRole('tab', { name: 'settings.workspaces.account' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'settings.workspaces.data' })).not.toBeInTheDocument();
    // 偏好栏是默认落点
    expect(screen.getByRole('tab', { name: 'settings.workspaces.preferences' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('不因为挂载就请求账号会话或数据库状态', async () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    // 给那两个 effect 一个真的跑起来的机会
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(apiMocks.getAccountSessions).not.toHaveBeenCalled();
    expect(apiMocks.getRelationalDataStatus).not.toHaveBeenCalled();
  });
});
