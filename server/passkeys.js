import { createHash, randomUUID } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from '@simplewebauthn/server';
import { withAuthDatabase, finishLogin, verifyCurrentPassword } from './authService.js';

const pending = new Map();
const digest = (id) => createHash('sha256').update(id).digest('hex');
const ttl = 120000;

export function passkeySite(origin, configured = process.env.LEDGERFLOW_APP_URL) {
  const url = new URL(origin);
  if (
    origin !== url.origin ||
    (configured ? new URL(configured).origin !== origin : url.hostname !== 'localhost') ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost'))
  )
    throw new Error('Invalid passkey origin');
  return { origin, rpID: url.hostname };
}

// Bind each single-use ceremony to the browser and, for enrollment, the signed-in session.
function issue(options, site, session, label) {
  const now = Date.now();
  for (const [key, value] of pending) if (value.until <= now) pending.delete(key);
  if (pending.size >= 4096) throw new Error('Too many pending requests');
  const ticket = randomUUID();
  pending.set(ticket, {
    challenge: options.challenge,
    origin: site.origin,
    sessionId: session?.sessionId,
    until: now + ttl,
    label
  });
  return { ticket, options };
}
function consume(ticket, site, session) {
  const value = pending.get(ticket);
  pending.delete(ticket);
  if (
    !value ||
    value.until <= Date.now() ||
    value.origin !== site.origin ||
    value.sessionId !== session?.sessionId
  )
    throw new Error('Invalid ceremony');
  return {
    expectedChallenge: value.challenge,
    expectedOrigin: site.origin,
    expectedRPID: site.rpID,
    requireUserVerification: true
  };
}

export async function passkeyAction({
  action,
  provider,
  site,
  session,
  input,
  ticket,
  clientInfo
}) {
  const { rpID } = site;
  if (action === 'login-options')
    return issue(
      await generateAuthenticationOptions({ rpID, userVerification: 'required', timeout: ttl }),
      site
    );
  if (action === 'login') {
    const checks = consume(ticket, site);
    const response = input.response;
    return withAuthDatabase(provider, async (db) => {
      const id = digest(response.id);
      const key = await db.get('SELECT * FROM auth_passkeys WHERE id=? AND rp=?', [id, rpID]);
      if (!key || response.response.userHandle !== Buffer.from(key.user_id).toString('base64url'))
        throw new Error('Invalid passkey');
      const result = await verifyAuthenticationResponse({
        ...checks,
        response,
        credential: {
          id: key.credential,
          publicKey: new Uint8Array(Buffer.from(key.public_key, 'base64url')),
          counter: Number(key.counter)
        }
      });
      if (!result.verified) throw new Error('Invalid signature');
      const row = await db.get("SELECT * FROM auth_users WHERE id=? AND status='active'", [
        key.user_id
      ]);
      if (!row) throw new Error('Inactive user');
      return finishLogin(db, row, process.env, clientInfo, async () => {
        const updated = await db.run(
          'UPDATE auth_passkeys SET counter=?,last_used_at=? WHERE id=? AND counter=? AND user_id=?',
          [result.authenticationInfo.newCounter, db.date(new Date()), id, key.counter, row.id]
        );
        if (!(updated.changes ?? updated.affectedRows)) throw new Error('Credential unavailable');
      });
    });
  }
  const { user } = session;
  if (action === 'list')
    return withAuthDatabase(provider, async (db) => ({
      keys: await db.query(
        'SELECT id,label,created_at AS createdAt FROM auth_passkeys WHERE user_id=? AND rp=? ORDER BY created_at DESC',
        [user.id, rpID]
      )
    }));
  if (action === 'register-options' || action === 'remove') {
    await verifyCurrentPassword(provider, session, input);
    if (action === 'remove') {
      if (!/^[a-f0-9]{64}$/.test(input.id)) throw new Error('Invalid key');
      await withAuthDatabase(provider, (db) =>
        db.run('DELETE FROM auth_passkeys WHERE user_id=? AND id=? AND rp=?', [
          user.id,
          input.id,
          rpID
        ])
      );
      return { ok: true };
    }
    const label = String(input.label || '')
      .trim()
      .slice(0, 60);
    const existing = await withAuthDatabase(provider, (db) =>
      db.query('SELECT credential FROM auth_passkeys WHERE user_id=? AND rp=?', [user.id, rpID])
    );
    const options = await generateRegistrationOptions({
      rpID,
      rpName: 'LedgerFlow',
      userID: new TextEncoder().encode(user.id),
      userName: user.email,
      userDisplayName: user.displayName || user.email,
      timeout: ttl,
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      excludeCredentials: existing.map((row) => ({ id: row.credential }))
    });
    return issue(options, site, session, label);
  }
  if (action === 'register') {
    const label = pending.get(ticket)?.label;
    const result = await verifyRegistrationResponse({
      ...consume(ticket, site, session),
      response: input.response
    });
    if (!result.verified) throw new Error('Invalid registration');
    const { credential } = result.registrationInfo;
    await withAuthDatabase(provider, (db) =>
      db.run(
        'INSERT INTO auth_passkeys (id,user_id,rp,credential,public_key,counter,label,created_at) VALUES (?,?,?,?,?,?,?,?)',
        [
          digest(credential.id),
          user.id,
          rpID,
          credential.id,
          Buffer.from(credential.publicKey).toString('base64url'),
          credential.counter,
          label || 'Passkey ' + digest(credential.id).slice(0, 6),
          db.date(new Date())
        ]
      )
    );
    return { ok: true };
  }
  throw new Error('Unknown action');
}
