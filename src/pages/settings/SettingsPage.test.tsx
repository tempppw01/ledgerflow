import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppPreferences } from '../../shared/store/useAppPreferences';
import { useAiSettings } from '../../shared/store/useAiSettings';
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
const authMocks = vi.hoisted(() => ({ updateProfile: vi.fn() }));
const aiMocks = vi.hoisted(() => ({
  fetchAiModels: vi.fn(),
  sendAiChat: vi.fn()
}));
const embeddingMocks = vi.hoisted(() => ({
  fetchEmbeddings: vi.fn(),
  fetchRerank: vi.fn()
}));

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
    updateProfile: authMocks.updateProfile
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

vi.mock('../../features/assistant/api/openaiCompatibleClient', () => ({
  fetchAiModels: aiMocks.fetchAiModels,
  sendAiChat: aiMocks.sendAiChat
}));

vi.mock('../../features/assistant/api/openaiEmbeddingClient', () => ({
  fetchEmbeddings: embeddingMocks.fetchEmbeddings,
  fetchRerank: embeddingMocks.fetchRerank
}));

describe('SettingsPage data reset', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    settingsDemoState.isDemo = false;
    authMocks.updateProfile.mockReset().mockImplementation(async (payload) => payload);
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

  it('保存个人资料后状态提示可被读屏播报', async () => {
    settingsDemoState.isDemo = false;
    authMocks.updateProfile.mockResolvedValue({ displayName: '新昵称' });
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    const input = screen.getByLabelText('settings.account.displayName');
    fireEvent.change(input, { target: { value: '新昵称' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    await waitFor(() =>
      expect(authMocks.updateProfile).toHaveBeenCalledWith({ displayName: '新昵称' })
    );
    const status = await screen.findByText('settings.account.profileSaved');
    expect(status).toHaveAttribute('role', 'status');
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

describe('SettingsPage AI 模型设置', () => {
  beforeEach(() => {
    settingsDemoState.isDemo = true;
    aiMocks.fetchAiModels.mockReset();
    aiMocks.sendAiChat.mockReset();
    useAiSettings.setState({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-6.3-astra',
      rememberApiKey: false
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function openAiSettings() {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('tab', { name: 'settings.workspaces.openai' }));
  }

  it('展示当前模型，并能切换到从服务商拉取的模型', async () => {
    aiMocks.fetchAiModels.mockResolvedValue(['gpt-6.3-astra', 'gpt-6.2-sol', 'deepseek-v4-pro']);

    openAiSettings();

    const modelSelect = screen.getByLabelText('settings.openai.currentModel.selectLabel');
    expect(modelSelect).toHaveValue('gpt-6.3-astra');
    expect(screen.getByText('settings.openai.currentModel.active')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'settings.openai.fetchModels.button' }));

    await waitFor(() =>
      expect(aiMocks.fetchAiModels).toHaveBeenCalledWith('https://api.openai.com/v1', undefined)
    );
    await screen.findByRole('option', { name: 'gpt-6.2-sol' });
    expect(screen.getByText('settings.openai.fetchModels.success')).toBeInTheDocument();
    expect(screen.getByText('settings.openai.currentModel.remoteOptions')).toBeInTheDocument();

    fireEvent.change(modelSelect, { target: { value: 'gpt-6.2-sol' } });

    expect(useAiSettings.getState().model).toBe('gpt-6.2-sol');
    expect(modelSelect).toHaveValue('gpt-6.2-sol');
  });

  it('拉取到单个模型时使用单数文案', async () => {
    aiMocks.fetchAiModels.mockResolvedValue(['deepseek-v4-pro']);

    openAiSettings();
    fireEvent.click(screen.getByRole('button', { name: 'settings.openai.fetchModels.button' }));

    expect(await screen.findByText('settings.openai.fetchModels.successOne')).toBeInTheDocument();
    expect(screen.getByText('settings.openai.currentModel.remoteOptionsOne')).toBeInTheDocument();
  });

  it('未选择模型时展示空状态，并禁用模型测试', () => {
    useAiSettings.setState({ model: '' });

    openAiSettings();

    expect(screen.getByText('settings.openai.currentModel.emptyTitle')).toBeInTheDocument();
    expect(screen.getByText('settings.openai.currentModel.empty')).toBeInTheDocument();
    expect(screen.getByLabelText('settings.openai.currentModel.selectLabel')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'settings.openai.testModel.button' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'settings.openai.fetchModels.button' })
    ).toBeEnabled();
  });

  it('拉取模型失败时在模型区展示可读错误', async () => {
    aiMocks.fetchAiModels.mockRejectedValue(new Error('offline'));

    openAiSettings();
    fireEvent.click(screen.getByRole('button', { name: 'settings.openai.fetchModels.button' }));

    expect(await screen.findByText('settings.openai.fetchModels.failed')).toBeInTheDocument();
  });

  it('修改配置后忽略在途的旧模型连通性测试结果', async () => {
    let releaseFirst: ((value: { content: string }) => void) | null = null;
    aiMocks.sendAiChat.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        })
    );
    openAiSettings();
    fireEvent.click(screen.getByRole('button', { name: 'settings.openai.testModel.button' }));
    expect(
      screen.getByRole('button', { name: 'settings.openai.testModel.testing' })
    ).toBeDisabled();

    // 测试还在途时修改地址:旧配置的测试结果晚到后不能显示成新配置已连通。
    fireEvent.change(screen.getByLabelText('settings.baseUrl'), {
      target: { value: 'https://api.deepseek.com/v1' }
    });
    expect(screen.getByRole('button', { name: 'settings.openai.testModel.button' })).toBeEnabled();
    await act(async () => {
      releaseFirst?.({ content: 'OK' });
      await Promise.resolve();
    });
    expect(screen.queryByText('settings.openai.testModel.success')).not.toBeInTheDocument();
  });

  it('修改配置后忽略在途的旧模型列表结果', async () => {
    let releaseFirst: ((value: string[]) => void) | null = null;
    aiMocks.fetchAiModels.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        })
    );
    openAiSettings();
    fireEvent.click(screen.getByRole('button', { name: 'settings.openai.fetchModels.button' }));
    expect(
      screen.getByRole('button', { name: 'settings.openai.fetchModels.loading' })
    ).toBeDisabled();

    fireEvent.change(screen.getByLabelText('settings.baseUrl'), {
      target: { value: 'https://api.deepseek.com/v1' }
    });
    expect(
      screen.getByRole('button', { name: 'settings.openai.fetchModels.button' })
    ).toBeEnabled();
    await act(async () => {
      releaseFirst?.(['old-provider-model']);
      await Promise.resolve();
    });
    expect(screen.queryByText('old-provider-model')).not.toBeInTheDocument();
    expect(screen.queryByText('settings.openai.fetchModels.success')).not.toBeInTheDocument();
  });

  it('设置工作区标签支持方向键/Home/End 切换,并只有一个 Tab 停靠点', () => {
    useAiSettings.setState({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-6.3-astra',
      rememberApiKey: false
    });
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    const preferencesTab = screen.getByRole('tab', { name: 'settings.workspaces.preferences' });
    expect(preferencesTab).toHaveAttribute('aria-selected', 'true');
    expect(preferencesTab).toHaveAttribute('tabindex', '0');
    expect(preferencesTab).toHaveAttribute('aria-controls', 'settings-panel-preferences');
    expect(screen.getByRole('tab', { name: 'settings.workspaces.advanced' })).toHaveAttribute(
      'tabindex',
      '-1'
    );
    expect(screen.getByRole('tab', { name: 'settings.workspaces.advanced' })).not.toHaveAttribute(
      'aria-controls'
    );

    // ← 从第一项循环到最后一项(advanced)
    preferencesTab.focus();
    fireEvent.keyDown(preferencesTab, { key: 'ArrowLeft' });
    const advancedTab = screen.getByRole('tab', { name: 'settings.workspaces.advanced' });
    expect(advancedTab).toHaveAttribute('aria-selected', 'true');
    expect(advancedTab).toHaveAttribute('tabindex', '0');
    expect(advancedTab).toHaveAttribute('aria-controls', 'settings-panel-advanced');
    expect(preferencesTab).not.toHaveAttribute('aria-controls');
    expect(document.activeElement).toBe(advancedTab);
    expect(document.getElementById('settings-panel-advanced')).toHaveAttribute('role', 'tabpanel');
    expect(document.getElementById('settings-panel-advanced')).toHaveAttribute(
      'aria-labelledby',
      'settings-tab-advanced'
    );

    // → 从最后一项回到第一项
    fireEvent.keyDown(advancedTab, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'settings.workspaces.preferences' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(document.activeElement).toBe(preferencesTab);
    expect(document.getElementById('settings-panel-preferences')).toHaveAttribute(
      'role',
      'tabpanel'
    );

    // End / Home 到首尾
    fireEvent.keyDown(preferencesTab, { key: 'End' });
    const advancedAgain = screen.getByRole('tab', { name: 'settings.workspaces.advanced' });
    expect(document.activeElement).toBe(advancedAgain);
    fireEvent.keyDown(advancedAgain, { key: 'Home' });
    expect(document.activeElement).toBe(preferencesTab);
  });

  it('修改嵌入配置后忽略在途的旧连接测试结果', async () => {
    useAiSettings.setState({
      embedding: {
        enabled: true,
        baseUrl: 'https://api.jina.ai/v1',
        apiKey: 'jina-key',
        model: 'jina-embeddings-v3'
      },
      enableEmbeddingModel: true,
      enableRerankModel: false
    });
    embeddingMocks.fetchEmbeddings.mockReset();
    let releaseFirst: ((value: number[][]) => void) | null = null;
    embeddingMocks.fetchEmbeddings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        })
    );
    openAiSettings();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.workspaces.embedding' }));
    fireEvent.click(screen.getByRole('button', { name: 'settings.embeddingChannel.testButton' }));
    expect(screen.getByRole('button', { name: 'settings.model.refreshing' })).toBeDisabled();

    // 测试在途时修改嵌入服务地址:旧配置的结果晚到后不能显示成新配置已连通。
    fireEvent.change(screen.getByPlaceholderText('https://api.example.com/v1'), {
      target: { value: 'https://api.example.com/v1' }
    });
    expect(
      screen.getByRole('button', { name: 'settings.embeddingChannel.testButton' })
    ).toBeEnabled();
    await act(async () => {
      releaseFirst?.([[0.1, 0.2, 0.3]]);
      await Promise.resolve();
    });
    expect(screen.queryByText('settings.embeddingChannel.test.success')).not.toBeInTheDocument();
  });

  it('嵌入连接测试完成后以状态区播报结果', async () => {
    useAiSettings.setState({
      embedding: {
        enabled: true,
        baseUrl: 'https://api.jina.ai/v1',
        apiKey: 'jina-key',
        model: 'jina-embeddings-v3'
      },
      enableEmbeddingModel: true,
      enableRerankModel: false
    });
    embeddingMocks.fetchEmbeddings.mockReset().mockResolvedValue([[0.1, 0.2, 0.3]]);
    openAiSettings();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.workspaces.embedding' }));
    fireEvent.click(screen.getByRole('button', { name: 'settings.embeddingChannel.testButton' }));

    const status = await screen.findByText('settings.embeddingChannel.test.success');
    expect(status).toHaveAttribute('role', 'status');
  });

  it('嵌入服务子面板的展开与收起按钮关联被折叠的内容区', () => {
    useAiSettings.setState({
      embedding: { enabled: false, baseUrl: '', apiKey: '', model: '' },
      enableEmbeddingModel: false,
      enableRerankModel: false
    });
    openAiSettings();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.workspaces.embedding' }));

    const titleToggle = screen.getByRole('button', { name: 'settings.embeddingChannel.title' });
    const expandToggle = screen.getByRole('button', { name: 'settings.embeddingChannel.expand' });
    expect(titleToggle).toHaveAttribute('aria-expanded', 'false');
    expect(expandToggle).toHaveAttribute('aria-expanded', 'false');
    expect(titleToggle).not.toHaveAttribute('aria-controls');
    expect(expandToggle).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('settings-embedding-panel-body')).toBeNull();

    fireEvent.click(expandToggle);
    const collapseToggle = screen.getByRole('button', {
      name: 'settings.embeddingChannel.collapse'
    });
    const body = document.getElementById('settings-embedding-panel-body');
    expect(body).toHaveClass('settings-subpanel-body');
    expect(titleToggle).toHaveAttribute('aria-expanded', 'true');
    expect(titleToggle).toHaveAttribute('aria-controls', 'settings-embedding-panel-body');
    expect(collapseToggle).toHaveAttribute('aria-controls', 'settings-embedding-panel-body');

    fireEvent.click(titleToggle);
    expect(titleToggle).toHaveAttribute('aria-expanded', 'false');
    expect(titleToggle).not.toHaveAttribute('aria-controls');
    expect(
      screen.getByRole('button', { name: 'settings.embeddingChannel.expand' })
    ).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('settings-embedding-panel-body')).toBeNull();
  });
});
