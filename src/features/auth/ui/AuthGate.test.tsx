import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from './AuthGate';
import { useAuth } from './authContext';
import { DemoModeProvider } from './DemoModeProvider';

const mocks = vi.hoisted(() => ({
  getAuthStatus: vi.fn(),
  loginAccount: vi.fn(),
  logoutAccount: vi.fn(),
  registerAccount: vi.fn(),
  requestAccountPasswordReset: vi.fn(),
  resetAccountPassword: vi.fn(),
  updateAccountProfile: vi.fn()
}));

vi.mock('../../../shared/api/authClient', () => mocks);

const user = {
  id: 'auth-user',
  ledgerUserId: 'default',
  email: 'owner@example.com',
  displayName: 'Owner',
  status: 'active',
  createdAt: '2026-08-01T00:00:00.000Z',
  lastLoginAt: '2026-08-01T00:00:00.000Z'
};

describe('AuthGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('shows first-account registration when no account exists', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: true,
      user: null
    });

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );

    expect(await screen.findByRole('heading', { name: '创建第一个账号' })).toBeInTheDocument();
    expect(screen.queryByText('账本内容')).not.toBeInTheDocument();
  });

  it('renders protected content for an authenticated account', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: true,
      registrationOpen: false,
      user
    });

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );

    expect(await screen.findByText('账本内容')).toBeInTheDocument();
  });

  it('does not render protected content while the server session is being checked', () => {
    localStorage.setItem('ledgerflow-auth-user-cache', JSON.stringify(user));
    mocks.getAuthStatus.mockReturnValue(new Promise(() => undefined));

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );

    expect(screen.queryByText('账本内容')).not.toBeInTheDocument();
    expect(screen.getByText('正在检查账号状态...')).toBeInTheDocument();
  });

  it('does not render protected content when session revalidation fails', async () => {
    localStorage.setItem('ledgerflow-auth-user-cache', JSON.stringify(user));
    mocks.getAuthStatus.mockRejectedValue(new Error('network unavailable'));

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );

    expect(screen.queryByText('账本内容')).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.getAuthStatus).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('heading', { name: '登录 LedgerFlow' })).toBeInTheDocument();
  });

  it('logs in and then renders protected content', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: false,
      user: null
    });
    localStorage.setItem('ledgerflow-prefer-login', '1');
    mocks.loginAccount.mockResolvedValue({ ok: true, user });
    const actor = userEvent.setup();

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );
    await screen.findByRole('heading', { name: '登录 LedgerFlow' });
    await actor.type(screen.getByLabelText('邮箱'), 'owner@example.com');
    await actor.type(screen.getByLabelText('密码'), 'a-secure-password');
    await actor.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByText('账本内容')).toBeInTheDocument();
    expect(mocks.loginAccount).toHaveBeenCalledWith({
      email: 'owner@example.com',
      password: 'a-secure-password'
    });
  });

  it('requests a password reset email from the login form', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: false,
      user: null
    });
    localStorage.setItem('ledgerflow-prefer-login', '1');
    mocks.requestAccountPasswordReset.mockResolvedValue({
      ok: true,
      message: '如果该邮箱已注册,密码重置邮件将在几分钟内送达。'
    });
    const actor = userEvent.setup();

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );
    await screen.findByRole('heading', { name: '登录 LedgerFlow' });
    await actor.click(screen.getByRole('button', { name: '忘记密码？' }));
    expect(await screen.findByRole('heading', { name: '找回密码' })).toBeInTheDocument();

    await actor.type(screen.getByLabelText('邮箱'), 'owner@example.com');
    await actor.click(screen.getByRole('button', { name: '发送重置邮件' }));

    expect(mocks.requestAccountPasswordReset).toHaveBeenCalledWith({
      email: 'owner@example.com'
    });
    expect(
      await screen.findByText('如果该邮箱已注册,密码重置邮件将在几分钟内送达。')
    ).toBeInTheDocument();
  });

  it('sets a new password from a reset link and returns to login', async () => {
    window.history.replaceState({}, '', '/?resetToken=reset-token-from-email');
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: false,
      user: null
    });
    mocks.resetAccountPassword.mockResolvedValue({ ok: true });
    const actor = userEvent.setup();

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );
    expect(await screen.findByRole('heading', { name: '设置新密码' })).toBeInTheDocument();

    await actor.type(screen.getByLabelText('新密码'), 'new-secure-password');
    await actor.type(screen.getByLabelText('确认新密码'), 'new-secure-password');
    await actor.click(screen.getByRole('button', { name: '保存新密码' }));

    expect(mocks.resetAccountPassword).toHaveBeenCalledWith({
      token: 'reset-token-from-email',
      newPassword: 'new-secure-password'
    });
    expect(await screen.findByRole('heading', { name: '登录 LedgerFlow' })).toBeInTheDocument();
    expect(screen.getByText('密码已重置\uFF0C请使用新密码登录。')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });
  /*
   * 账号错误**大多是表单级**的:describeAuthError 那些是凭据不对/网络不通/服务不可用 ——
   * 分不清是邮箱还是密码错,挂到某个字段上反而是错的。
   * 唯一字段级的是「两次新密码不一致」,它明确指向确认密码框。
   */
  it('两次新密码不一致时,错误关联到确认密码框', async () => {
    window.history.replaceState({}, '', '/?resetToken=reset-token-from-email');
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: false,
      user: null
    });
    mocks.resetAccountPassword.mockResolvedValue({ ok: true });
    const actor = userEvent.setup();

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );
    expect(await screen.findByRole('heading', { name: '设置新密码' })).toBeInTheDocument();

    const confirmation = screen.getByLabelText('确认新密码');
    await actor.type(screen.getByLabelText('新密码'), 'new-secure-password');
    await actor.type(confirmation, 'different-password');
    await actor.click(screen.getByRole('button', { name: '保存新密码' }));

    expect(screen.getByText('两次输入的新密码不一致。')).toBeInTheDocument();
    expect(confirmation).toHaveAttribute('aria-invalid', 'true');
    expect(confirmation).toHaveAttribute('aria-describedby', 'auth-error');
    expect(confirmation).toHaveFocus();
    // 本地就拦下了,不该发请求
    expect(mocks.resetAccountPassword).not.toHaveBeenCalled();
  });
});

/*
 * 演示模式:未登录也能用应用,但**一次都不碰数据库**。
 *
 * 这里钉住的是「谁能进去、进去之后会看到什么、以及怎么回到真账号」这三件事;
 * 「演示数据一个字节都不上传」由 SqlDataSyncGate.test.tsx 的演示用例钉住,
 * 「演示态不请求数据库」由 DatabaseInitializationGate.test.tsx 钉住。
 */
function demoProbe() {
  return function Probe() {
    const { user } = useAuth();
    return <div>账本身份:{user.ledgerUserId}</div>;
  };
}

describe('AuthGate 的演示模式', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('未登录、且这台实例已经有账号时,自动进演示模式', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: false,
      user: null
    });
    const Probe = demoProbe();

    render(
      <DemoModeProvider>
        <AuthGate>
          <Probe />
        </AuthGate>
      </DemoModeProvider>
    );

    expect(await screen.findByText('账本身份:demo-local')).toBeInTheDocument();
    // 演示数据不写库、刷新即丢 —— 这句话必须在界面上,不能只写在代码注释里
    expect(screen.getByText(/数据不会写入数据库/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '登录 LedgerFlow' })).not.toBeInTheDocument();
  });

  it('首次运行(一个账号都没有)不自动进演示,而是请用户创建第一个账号', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: true,
      user: null
    });

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );

    expect(await screen.findByRole('heading', { name: '创建第一个账号' })).toBeInTheDocument();
    expect(screen.queryByText('账本内容')).not.toBeInTheDocument();
    // 但入口仍然在:不想注册的人可以直接试
    expect(screen.getByRole('button', { name: '进入演示模式' })).toBeInTheDocument();
  });

  it('在登录卡上点演示入口就能进去,再从角标回到登录卡', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: true,
      user: null
    });
    const actor = userEvent.setup();

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );
    await screen.findByRole('heading', { name: '创建第一个账号' });

    await actor.click(screen.getByRole('button', { name: '进入演示模式' }));
    expect(await screen.findByText('账本内容')).toBeInTheDocument();

    await actor.click(screen.getByRole('button', { name: '登录以使用你的账本' }));
    expect(await screen.findByRole('heading', { name: '创建第一个账号' })).toBeInTheDocument();
    expect(screen.queryByText('账本内容')).not.toBeInTheDocument();
  });

  it('退出演示之后不会又被自动带回演示', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: false,
      user: null
    });
    const actor = userEvent.setup();

    const { container } = render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );

    // 第一次是自动进去的
    expect(await screen.findByText('账本内容')).toBeInTheDocument();
    await actor.click(screen.getByRole('button', { name: '登录以使用你的账本' }));

    expect(await screen.findByRole('heading', { name: '登录 LedgerFlow' })).toBeInTheDocument();
    expect(container.textContent).not.toContain('账本内容');
    // 用户表达过「我要用真账号」,这条标记必须落下来
    expect(localStorage.getItem('ledgerflow-prefer-login')).toBe('1');
  });

  it('演示态不因为挂载而再问一次账号服务', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: false,
      user: null
    });

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );
    await screen.findByText('账本内容');

    // 自动进演示只发生一次;演示期间不该再有账号请求
    await waitFor(() => expect(mocks.getAuthStatus).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mocks.getAuthStatus).toHaveBeenCalledTimes(1);
  });

  it('已有账号、但注册仍开放时,首屏是登录卡而不是「创建第一个账号」', async () => {
    mocks.getAuthStatus.mockResolvedValue({
      ok: true,
      authenticated: false,
      registrationOpen: true,
      hasAccounts: true,
      user: null
    });

    render(
      <DemoModeProvider>
        <AuthGate>
          <div>账本内容</div>
        </AuthGate>
      </DemoModeProvider>
    );

    expect(await screen.findByRole('heading', { name: '登录 LedgerFlow' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '创建第一个账号' })).not.toBeInTheDocument();
    // 注册还开着:登录卡上必须留一条去注册的路
    expect(screen.getByRole('button', { name: /去注册/ })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('密码'), 'local-test-only');
    expect(await screen.findByText(/密码强度/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '显示密码' }));
    await userEvent.click(screen.getByRole('button', { name: /去注册/ }));
    expect(screen.getByLabelText('密码')).toHaveAttribute('type', 'password');
    expect(screen.queryByText(/密码强度/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '创建账号' })).toBeInTheDocument();
    expect(screen.queryByLabelText('显示名称')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('邮箱'), 'sample@g');
    expect(document.querySelector('#email-domains option')).toHaveValue('sample@gmail.com');
    expect(screen.getByLabelText('密码')).toHaveValue('');
    expect(screen.queryByText(/接管/)).not.toBeInTheDocument();
  });
});
