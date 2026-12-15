import assert from 'node:assert/strict';
import test from 'node:test';
import { passkeySite, passkeyAction } from './passkeys.js';

test('passkeys use the configured HTTPS site or local development origin', () => {
  const origin = 'https://ledger.example:8443';
  assert.deepEqual(passkeySite(origin, origin + '/'), { origin, rpID: 'ledger.example' });
  assert.equal(passkeySite('http://localhost:5173', '').rpID, 'localhost');
  assert.throws(() => passkeySite('http://ledger.example', 'http://ledger.example'));
  assert.throws(() => passkeySite('https://ledger.example', origin));
  assert.throws(() => passkeySite(origin, ''));
});

test('discoverable passkey sign-in requires user verification and expires in two minutes', async () => {
  const site = passkeySite('http://localhost:5173', '');
  const { options } = await passkeyAction({ action: 'login-options', site });
  assert.equal(options.userVerification, 'required');
  assert.equal(options.rpId, 'localhost');
  assert.equal(options.timeout, 120000);
  assert.equal(options.allowCredentials?.length ?? 0, 0);
});
