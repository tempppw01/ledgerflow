import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { withMysqlConnection } from './databaseConnection.js';
import { openSqliteDatabase } from './sqliteDatabase.js';

const DEFAULT_LEDGER_USER_ID = 'default';
const SESSION_LAST_SEEN_WRITE_INTERVAL_MS = 15 * 60 * 1000;
const DEFAULT_PASSWORD_RESET_MINUTES = 30;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$hqRyMfmgQumKSccMCzv9xg$JB5-EWa-z2Z1FImUDvQvZbJmkxDlj2ar8e_Jg9VHIsp2bRc9B2VTAYcwZo3QvLraEpc59BacSG8yGmyaJhWnNA';

function now() {
  return new Date().toISOString();
}

function toMysqlDate(value) {
  return new Date(value).toISOString().replace('T', ' ').replace('Z', '');
}

function fromDbDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const source = String(value);
  const parsed = new Date(source.includes('T') ? source : `${source.replace(' ', 'T')}Z`);
  return Number.isNaN(parsed.getTime()) ? source : parsed.toISOString();
}

function scryptAsync(password, salt) {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, SCRYPT_KEY_LENGTH, SCRYPT_OPTIONS, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export function normalizeEmail(value) {
  const email = String(value || '')
    .trim()
    .toLowerCase();
  if (email.length < 3 || email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('请输入有效的邮箱地址。');
  }
  return email;
}

function normalizeDisplayName(value, email) {
  const displayName = String(value || '')
    .trim()
    .slice(0, 80);
  return displayName || email.split('@')[0] || 'LedgerFlow 用户';
}

function validatePassword(password) {
  const value = String(password || '');
  if (value.length < 10) throw new Error('密码至少需要 10 个字符。');
  if (value.length > 200) throw new Error('密码不能超过 200 个字符。');
  return value;
}

export async function hashPassword(password) {
  const value = validatePassword(password);
  const salt = randomBytes(16);
  const derivedKey = await scryptAsync(value, salt);
  return [
    'scrypt',
    SCRYPT_OPTIONS.N,
    SCRYPT_OPTIONS.r,
    SCRYPT_OPTIONS.p,
    salt.toString('base64url'),
    derivedKey.toString('base64url')
  ].join('$');
}

export async function verifyPassword(password, encodedHash) {
  const parts = String(encodedHash || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltText, hashText] = parts;
  const salt = Buffer.from(saltText, 'base64url');
  const expected = Buffer.from(hashText, 'base64url');
  if (expected.length !== SCRYPT_KEY_LENGTH) return false;

  const derivedKey = await new Promise((resolve, reject) => {
    scrypt(
      String(password || ''),
      salt,
      expected.length,
      {
        N: Number(n),
        r: Number(r),
        p: Number(p),
        maxmem: SCRYPT_OPTIONS.maxmem
      },
      (error, value) => {
        if (error) reject(error);
        else resolve(value);
      }
    );
  });
  return derivedKey.length === expected.length && timingSafeEqual(derivedKey, expected);
}

function sessionDurationMs(env) {
  const days = Number(env.LEDGERFLOW_SESSION_DAYS || 30);
  const safeDays = Number.isFinite(days) ? Math.min(Math.max(days, 1), 365) : 30;
  return safeDays * 24 * 60 * 60 * 1000;
}

function passwordResetDurationMs(env) {
  const configuredMinutes = Number(
    env.LEDGERFLOW_PASSWORD_RESET_MINUTES || DEFAULT_PASSWORD_RESET_MINUTES
  );
  const minutes = Number.isFinite(configuredMinutes)
    ? Math.min(Math.max(Math.round(configuredMinutes), 10), 120)
    : DEFAULT_PASSWORD_RESET_MINUTES;
  return {
    minutes,
    milliseconds: minutes * 60 * 1000
  };
}

function registrationMode(env) {
  const mode = String(env.LEDGERFLOW_REGISTRATION_MODE || 'first-user')
    .trim()
    .toLowerCase();
  return ['open', 'closed', 'first-user'].includes(mode) ? mode : 'first-user';
}

export async function withAuthDatabase(provider, handler, env = process.env) {
  if (provider === 'sqlite') {
    const database = openSqliteDatabase(env);
    try {
      return await handler({
        dialect: 'sqlite',
        query: async (sql, params = []) => database.prepare(sql).all(...params),
        get: async (sql, params = []) => database.prepare(sql).get(...params),
        run: async (sql, params = []) => database.prepare(sql).run(...params),
        begin: async () => database.exec('BEGIN IMMEDIATE'),
        commit: async () => database.exec('COMMIT'),
        rollback: async () => database.exec('ROLLBACK'),
        date: (value) => new Date(value).toISOString()
      });
    } finally {
      database.close();
    }
  }

  if (provider !== 'mysql') throw new Error(`Unsupported authentication provider: ${provider}.`);
  return withMysqlConnection(
    async (connection) =>
      handler({
        dialect: 'mysql',
        query: async (sql, params = []) => {
          const [rows] = await connection.execute(sql, params);
          return rows;
        },
        get: async (sql, params = []) => {
          const [rows] = await connection.execute(sql, params);
          return Array.isArray(rows) ? rows[0] : undefined;
        },
        run: async (sql, params = []) => {
          const [result] = await connection.execute(sql, params);
          return result;
        },
        begin: async () => connection.beginTransaction(),
        commit: async () => connection.commit(),
        rollback: async () => connection.rollback(),
        date: toMysqlDate
      }),
    env
  );
}

function publicUser(row) {
  return {
    id: row.id,
    ledgerUserId: row.ledger_user_id,
    email: row.email,
    displayName: row.display_name,
    status: row.status,
    createdAt: fromDbDate(row.created_at),
    lastLoginAt: fromDbDate(row.last_login_at)
  };
}

function hashSessionToken(token) {
  return createHash('sha256')
    .update(String(token || ''))
    .digest('hex');
}

function normalizePasswordResetToken(token) {
  const value = String(token || '').trim();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(value)) {
    throw new Error('密码重置链接无效或已过期。');
  }
  return value;
}

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const MAX_CLIENT_IP_LENGTH = 45;

function isValidIpv4(value) {
  const match = value.match(IPV4_PATTERN);
  if (!match) return false;
  // 同时拒绝 01.2.3.4 这类带前导零的写法,避免同一地址出现多种字符串形式。
  return match.slice(1).every((part) => Number(part) <= 255 && String(Number(part)) === part);
}

function isValidIpv6(value) {
  // 至少要两段冒号(::1 / fe80::1 / 2001:db8::1),并且只能是十六进制与冒号。
  return (
    value.length <= MAX_CLIENT_IP_LENGTH &&
    value.split(':').length >= 3 &&
    /^[0-9a-f:]+$/i.test(value)
  );
}

/**
 * 把请求里各种形态的来源地址收敛成一个可以直接入库、可以直接展示的 IP。
 *
 * X-Forwarded-For 可能是「客户端, 代理1, 代理2」,取第一段才是真实客户端;
 * nginx 的 $remote_addr 会带端口或被 [] 包住;Node 在 IPv6 监听下会把 IPv4
 * 客户端写成 ::ffff:1.2.3.4。这些形态都要先归一,否则同一台设备每次登录
 * 会记成不同的字符串。解析不出来(缺头、'unknown'、畸形值)时返回 null,
 * 由调用方决定要不要落库,而不是把原始请求头直接写进数据库。
 */
export function normalizeClientIp(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;

  let candidate = raw.split(',')[0].trim();
  const bracketed = candidate.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketed) {
    candidate = bracketed[1];
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    candidate = candidate.slice(0, candidate.lastIndexOf(':'));
  }
  candidate = candidate.replace(/%.+$/, '').trim();

  const mapped = candidate.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) candidate = mapped[1];

  if (isValidIpv4(candidate)) return candidate;
  if (isValidIpv6(candidate)) return candidate.toLowerCase();
  return null;
}

function sessionClientIp(clientInfo) {
  return normalizeClientIp(clientInfo?.ip);
}

function deviceNameFromUserAgent(value) {
  const userAgent = String(value || '').slice(0, 512);
  const browser = /edg\//i.test(userAgent)
    ? 'Microsoft Edge'
    : /firefox\//i.test(userAgent)
      ? 'Firefox'
      : /chrome\//i.test(userAgent) || /crios\//i.test(userAgent)
        ? 'Chrome'
        : /safari\//i.test(userAgent)
          ? 'Safari'
          : 'Web 浏览器';
  const platform = /iphone/i.test(userAgent)
    ? 'iPhone'
    : /ipad/i.test(userAgent)
      ? 'iPad'
      : /android/i.test(userAgent)
        ? 'Android'
        : /windows/i.test(userAgent)
          ? 'Windows'
          : /mac os|macintosh/i.test(userAgent)
            ? 'macOS'
            : /linux/i.test(userAgent)
              ? 'Linux'
              : '';
  return platform ? `${browser} · ${platform}` : browser;
}

function sessionDeviceName(clientInfo) {
  return deviceNameFromUserAgent(clientInfo?.userAgent);
}

async function createSession(database, userId, env, clientInfo) {
  const token = randomBytes(32).toString('base64url');
  const createdAt = now();
  const expiresAt = new Date(Date.now() + sessionDurationMs(env)).toISOString();
  await database.run(
    `INSERT INTO auth_sessions
       (id, user_id, token_hash, expires_at, last_seen_at, revoked_at, created_at, device_name, client_ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      userId,
      hashSessionToken(token),
      database.date(expiresAt),
      database.date(createdAt),
      null,
      database.date(createdAt),
      sessionDeviceName(clientInfo),
      sessionClientIp(clientInfo)
    ]
  );
  return { token, expiresAt };
}

export async function getAuthStatus(provider, token = '', env = process.env, clientInfo) {
  const session = token ? await authenticateSession(provider, token, env, clientInfo) : null;
  const accountCount = await withAuthDatabase(
    provider,
    async (database) => {
      const row = await database.get('SELECT COUNT(*) AS count FROM auth_users');
      return Number(row?.count || 0);
    },
    env
  );
  const mode = registrationMode(env);
  return {
    authenticated: Boolean(session),
    registrationOpen: mode === 'open' || (mode === 'first-user' && accountCount === 0),
    /*
     * 「注册还开着」不等于「这台实例还没人用」:REGISTRATION_MODE=open 时 registrationOpen 恒为真。
     * 前端要靠这个字段区分「首次运行(该引导注册)」与「已有账号(该引导登录)」。
     */
    hasAccounts: accountCount > 0,
    user: session?.user || null
  };
}

export async function registerUser(provider, input, env = process.env, clientInfo) {
  const email = normalizeEmail(input?.email);
  const passwordHash = await hashPassword(input?.password);
  const displayName = normalizeDisplayName(input?.displayName, email);

  return withAuthDatabase(
    provider,
    async (database) => {
      await database.begin();
      try {
        const countRow = await database.get('SELECT COUNT(*) AS count FROM auth_users');
        const accountCount = Number(countRow?.count || 0);
        const mode = registrationMode(env);
        if (mode === 'closed' || (mode === 'first-user' && accountCount > 0)) {
          throw new Error('当前部署未开放新账号注册。');
        }
        const existing = await database.get('SELECT id FROM auth_users WHERE email = ?', [email]);
        if (existing) throw new Error('该邮箱无法注册。');

        const timestamp = now();
        let ledgerUserId = accountCount === 0 ? DEFAULT_LEDGER_USER_ID : randomUUID();
        const ledgerUser = await database.get('SELECT id FROM ledger_users WHERE id = ?', [
          ledgerUserId
        ]);
        if (!ledgerUser) {
          await database.run(
            'INSERT INTO ledger_users (id, display_name, created_at, updated_at) VALUES (?, ?, ?, ?)',
            [ledgerUserId, displayName, database.date(timestamp), database.date(timestamp)]
          );
        } else {
          await database.run(
            'UPDATE ledger_users SET display_name = ?, updated_at = ? WHERE id = ?',
            [displayName, database.date(timestamp), ledgerUserId]
          );
        }

        const authUserId = randomUUID();
        await database.run(
          `INSERT INTO auth_users
           (id, ledger_user_id, email, password_hash, display_name, status, password_updated_at, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            authUserId,
            ledgerUserId,
            email,
            passwordHash,
            displayName,
            'active',
            database.date(timestamp),
            database.date(timestamp),
            database.date(timestamp),
            database.date(timestamp)
          ]
        );
        const session = await createSession(database, authUserId, env, clientInfo);
        await database.commit();
        return {
          user: {
            id: authUserId,
            ledgerUserId,
            email,
            displayName,
            status: 'active',
            createdAt: timestamp,
            lastLoginAt: timestamp
          },
          session,
          claimedLegacyData: ledgerUserId === DEFAULT_LEDGER_USER_ID
        };
      } catch (error) {
        await database.rollback();
        throw error;
      }
    },
    env
  );
}

export async function loginUser(provider, input, env = process.env, clientInfo) {
  const email = normalizeEmail(input?.email);
  const password = String(input?.password || '');
  return withAuthDatabase(
    provider,
    async (database) => {
      const row = await database.get('SELECT * FROM auth_users WHERE email = ?', [email]);
      const valid = await verifyPassword(password, row?.password_hash || DUMMY_PASSWORD_HASH);
      if (!row || !valid || row.status !== 'active') {
        throw new Error('邮箱或密码不正确。');
      }

      return finishLogin(database, row, env, clientInfo);
    },
    env
  );
}

export async function finishLogin(database, row, env, clientInfo, beforeLogin) {
  const timestamp = now();
  await database.begin();
  try {
    if (beforeLogin) await beforeLogin();
    await database.run('UPDATE auth_users SET last_login_at = ?, updated_at = ? WHERE id = ?', [
      database.date(timestamp),
      database.date(timestamp),
      row.id
    ]);
    const session = await createSession(database, row.id, env, clientInfo);
    await database.commit();
    return { user: { ...publicUser(row), lastLoginAt: timestamp }, session };
  } catch (error) {
    await database.rollback();
    throw error;
  }
}

export async function authenticateSession(provider, token, env = process.env, clientInfo) {
  const tokenHash = hashSessionToken(token);
  if (!token || tokenHash.length !== 64) return null;
  return withAuthDatabase(
    provider,
    async (database) => {
      const current = now();
      const row = await database.get(
        `SELECT u.*, s.id AS session_id, s.expires_at, s.last_seen_at, s.device_name, s.client_ip
       FROM auth_sessions s
       JOIN auth_users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.status = 'active'`,
        [tokenHash, database.date(current)]
      );
      if (!row) return null;

      const lastSeen = fromDbDate(row.last_seen_at);
      const deviceName = row.device_name || sessionDeviceName(clientInfo);
      if (!row.device_name && deviceName) {
        await database.run('UPDATE auth_sessions SET device_name = ? WHERE id = ?', [
          deviceName,
          row.session_id
        ]);
      }
      // 本次改动之前建立的会话没有 IP,这里在下次带 Cookie 的请求里补上。
      // 只补空值:已经记过登录 IP 的会话保持原值,不会因为换网络被改写。
      const clientIp = row.client_ip || sessionClientIp(clientInfo);
      if (!row.client_ip && clientIp) {
        await database.run('UPDATE auth_sessions SET client_ip = ? WHERE id = ?', [
          clientIp,
          row.session_id
        ]);
      }
      if (
        !lastSeen ||
        Date.now() - new Date(lastSeen).getTime() >= SESSION_LAST_SEEN_WRITE_INTERVAL_MS
      ) {
        await database.run('UPDATE auth_sessions SET last_seen_at = ? WHERE id = ?', [
          database.date(current),
          row.session_id
        ]);
      }
      return {
        sessionId: row.session_id,
        expiresAt: fromDbDate(row.expires_at),
        deviceName,
        clientIp,
        user: publicUser(row)
      };
    },
    env
  );
}

export async function logoutSession(provider, token, env = process.env) {
  if (!token) return;
  await withAuthDatabase(
    provider,
    async (database) => {
      await database.run('UPDATE auth_sessions SET revoked_at = ? WHERE token_hash = ?', [
        database.date(now()),
        hashSessionToken(token)
      ]);
    },
    env
  );
}

export async function requestPasswordReset(provider, input, env = process.env) {
  const email = normalizeEmail(input?.email);
  const token = randomBytes(32).toString('base64url');
  const resetDuration = passwordResetDurationMs(env);

  return withAuthDatabase(
    provider,
    async (database) => {
      const user = await database.get('SELECT id, email, status FROM auth_users WHERE email = ?', [
        email
      ]);
      if (!user || user.status !== 'active') return null;

      const timestamp = now();
      const expiresAt = new Date(Date.now() + resetDuration.milliseconds).toISOString();
      await database.begin();
      try {
        await database.run(
          'UPDATE auth_password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
          [database.date(timestamp), user.id]
        );
        await database.run(
          `INSERT INTO auth_password_reset_tokens
           (id, user_id, token_hash, expires_at, used_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
          [
            randomUUID(),
            user.id,
            hashSessionToken(token),
            database.date(expiresAt),
            null,
            database.date(timestamp)
          ]
        );
        await database.commit();
      } catch (error) {
        await database.rollback();
        throw error;
      }

      return {
        token,
        email: user.email,
        expiresAt,
        expiresMinutes: resetDuration.minutes
      };
    },
    env
  );
}

export async function discardPasswordResetToken(provider, token, env = process.env) {
  let tokenHash;
  try {
    tokenHash = hashSessionToken(normalizePasswordResetToken(token));
  } catch {
    return;
  }
  await withAuthDatabase(
    provider,
    async (database) => {
      await database.run('DELETE FROM auth_password_reset_tokens WHERE token_hash = ?', [
        tokenHash
      ]);
    },
    env
  );
}

export async function resetPasswordWithToken(provider, input, env = process.env) {
  const token = normalizePasswordResetToken(input?.token);
  const passwordHash = await hashPassword(input?.newPassword);
  const tokenHash = hashSessionToken(token);

  return withAuthDatabase(
    provider,
    async (database) => {
      const timestamp = now();
      await database.begin();
      try {
        const resetToken = await database.get(
          `SELECT t.id AS token_id, t.user_id, u.email
         FROM auth_password_reset_tokens t
         JOIN auth_users u ON u.id = t.user_id
         WHERE t.token_hash = ?
           AND t.used_at IS NULL
           AND t.expires_at > ?
           AND u.status = 'active'`,
          [tokenHash, database.date(timestamp)]
        );
        if (!resetToken) throw new Error('密码重置链接无效或已过期。');

        await database.run(
          'UPDATE auth_users SET password_hash = ?, password_updated_at = ?, updated_at = ? WHERE id = ?',
          [passwordHash, database.date(timestamp), database.date(timestamp), resetToken.user_id]
        );
        await database.run(
          'UPDATE auth_password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
          [database.date(timestamp), resetToken.user_id]
        );
        await database.run(
          'UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
          [database.date(timestamp), resetToken.user_id]
        );
        await database.commit();
        return { ok: true, email: resetToken.email };
      } catch (error) {
        await database.rollback();
        throw error;
      }
    },
    env
  );
}

export async function changePassword(provider, auth, input, env = process.env) {
  const nextPasswordHash = await hashPassword(input?.newPassword);
  return withAuthDatabase(
    provider,
    async (database) => {
      const user = await database.get('SELECT password_hash FROM auth_users WHERE id = ?', [
        auth.user.id
      ]);
      if (!user || !(await verifyPassword(input?.currentPassword, user.password_hash))) {
        throw new Error('当前密码不正确。');
      }
      const timestamp = now();
      await database.begin();
      try {
        await database.run(
          'UPDATE auth_users SET password_hash = ?, password_updated_at = ?, updated_at = ? WHERE id = ?',
          [nextPasswordHash, database.date(timestamp), database.date(timestamp), auth.user.id]
        );
        await database.run(
          'UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ?',
          [database.date(timestamp), auth.user.id, auth.sessionId]
        );
        await database.commit();
        return { ok: true };
      } catch (error) {
        await database.rollback();
        throw error;
      }
    },
    env
  );
}

export async function verifyCurrentPassword(provider, auth, input, env = process.env) {
  return withAuthDatabase(
    provider,
    async (database) => {
      const user = await database.get('SELECT password_hash FROM auth_users WHERE id = ?', [
        auth.user.id
      ]);
      if (!user || !(await verifyPassword(input?.currentPassword, user.password_hash))) {
        throw new Error('当前密码不正确。');
      }
      return { ok: true };
    },
    env
  );
}

export async function updateUserProfile(provider, auth, input, env = process.env) {
  return withAuthDatabase(
    provider,
    async (database) => {
      const currentUser = await database.get(
        'SELECT * FROM auth_users WHERE id = ? AND status = ?',
        [auth.user.id, 'active']
      );
      if (!currentUser) throw new Error('当前账号不可用，请重新登录。');

      const displayName = normalizeDisplayName(input?.displayName, currentUser.email);
      const timestamp = now();
      await database.begin();
      try {
        await database.run('UPDATE auth_users SET display_name = ?, updated_at = ? WHERE id = ?', [
          displayName,
          database.date(timestamp),
          auth.user.id
        ]);
        await database.run(
          'UPDATE ledger_users SET display_name = ?, updated_at = ? WHERE id = ?',
          [displayName, database.date(timestamp), currentUser.ledger_user_id]
        );
        await database.commit();
        return {
          ok: true,
          user: {
            ...publicUser(currentUser),
            displayName
          }
        };
      } catch (error) {
        await database.rollback();
        throw error;
      }
    },
    env
  );
}

export async function revokeOtherSessions(provider, auth, env = process.env) {
  await withAuthDatabase(
    provider,
    async (database) => {
      await database.run(
        'UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL',
        [database.date(now()), auth.user.id, auth.sessionId]
      );
    },
    env
  );
  return { ok: true };
}

export async function getUserSessions(provider, auth, env = process.env) {
  return withAuthDatabase(
    provider,
    async (database) => {
      const rows = await database.query(
        `SELECT id, device_name, client_ip, expires_at, last_seen_at, created_at
       FROM auth_sessions
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
       ORDER BY last_seen_at DESC, created_at DESC`,
        [auth.user.id, database.date(now())]
      );
      return {
        ok: true,
        sessions: rows.map((row) => ({
          id: row.id,
          deviceName: row.device_name || 'Web 浏览器',
          ip: row.client_ip || null,
          createdAt: fromDbDate(row.created_at),
          lastSeenAt: fromDbDate(row.last_seen_at),
          expiresAt: fromDbDate(row.expires_at),
          current: row.id === auth.sessionId
        }))
      };
    },
    env
  );
}

export async function revokeUserSession(provider, auth, sessionId, env = process.env) {
  const targetSessionId = String(sessionId || '').trim();
  if (!targetSessionId || targetSessionId === auth.sessionId) {
    throw new Error('当前设备不能从此处退出。');
  }
  return withAuthDatabase(
    provider,
    async (database) => {
      const result = await database.run(
        `UPDATE auth_sessions
       SET revoked_at = ?
       WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
        [database.date(now()), targetSessionId, auth.user.id]
      );
      if (!Number(result?.changes || result?.affectedRows || 0)) {
        throw new Error('该登录设备不存在或已退出。');
      }
      return { ok: true };
    },
    env
  );
}

export async function deleteExpiredSessions(provider, env = process.env) {
  return withAuthDatabase(
    provider,
    async (database) =>
      database.run('DELETE FROM auth_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL', [
        database.date(now())
      ]),
    env
  );
}
