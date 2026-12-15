import { ENV } from '../config/env';

export interface AuthUser {
  id: string;
  ledgerUserId: string;
  email: string;
  displayName: string;
  status: string;
  createdAt: string | null;
  lastLoginAt: string | null;
}

export interface AuthStatusResponse {
  ok: boolean;
  authenticated: boolean;
  registrationOpen: boolean;
  /**
   * 这台实例上是否已经有账号。用来区分「首次运行」与「已有人用、只是注册还开着」——
   * 只有前者才该把「创建第一个账号」摆在第一屏。后端没这个字段(旧版本)时按 false 处理。
   */
  hasAccounts?: boolean;
  user: AuthUser | null;
}

export interface AuthSession {
  id: string;
  deviceName: string;
  /** 登录设备记录的来源 IP;取不到可信地址时为 null。 */
  ip: string | null;
  createdAt: string | null;
  lastSeenAt: string | null;
  expiresAt: string | null;
  current: boolean;
}

function getUrl(path: string) {
  const base = ENV.apiBaseUrl.endsWith('/') ? ENV.apiBaseUrl.slice(0, -1) : ENV.apiBaseUrl;
  return `${base}${path}`;
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(body.message || `HTTP ${response.status}`);
  return body;
}

async function request<T>(path: string, init?: RequestInit) {
  return readResponse<T>(
    await fetch(getUrl(path), {
      credentials: 'same-origin',
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers
      }
    })
  );
}

export function passkeyRequest<T>(action: string, input: unknown = {}) {
  return request<T>('/auth/passkeys/' + action, { method: 'POST', body: JSON.stringify(input) });
}

export function getAuthStatus() {
  return request<AuthStatusResponse>('/auth/status');
}

export function registerAccount(input: { email: string; password: string; displayName?: string }) {
  return request<{ ok: boolean; user: AuthUser; claimedLegacyData: boolean }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function loginAccount(input: { email: string; password: string }) {
  return request<{ ok: boolean; user: AuthUser }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function logoutAccount() {
  return request<{ ok: boolean }>('/auth/logout', { method: 'POST' });
}

export function requestAccountPasswordReset(input: { email: string }) {
  return request<{ ok: boolean; message: string }>('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function resetAccountPassword(input: { token: string; newPassword: string }) {
  return request<{ ok: boolean }>('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function updateAccountProfile(input: { displayName: string }) {
  return request<{ ok: boolean; user: AuthUser }>('/auth/profile', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function changeAccountPassword(input: { currentPassword: string; newPassword: string }) {
  return request<{ ok: boolean }>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function verifyAccountPassword(input: { currentPassword: string }) {
  return request<{ ok: boolean }>('/auth/verify-password', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function revokeOtherAccountSessions() {
  return request<{ ok: boolean }>('/auth/revoke-sessions', { method: 'POST' });
}

export function getAccountSessions() {
  return request<{ ok: boolean; sessions: AuthSession[] }>('/auth/sessions');
}

export function revokeAccountSession(sessionId: string) {
  return request<{ ok: boolean }>(`/auth/sessions/${encodeURIComponent(sessionId)}/revoke`, {
    method: 'POST'
  });
}
