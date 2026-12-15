import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound, Trash2 } from 'lucide-react';
import {
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON
} from '@simplewebauthn/browser';
import { passkeyRequest } from '../../../shared/api/authClient';
import { PasswordInput } from '../../../shared/ui/PasswordInput';

type Key = { id: string; label: string; createdAt: string };
const list = () => passkeyRequest<{ keys: Key[] }>('list');
export function PasskeyPanel() {
  const { t } = useTranslation();
  const [keys, setKeys] = useState<Key[]>([]);
  const [action, setAction] = useState('');
  const [label, setLabel] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const available =
    window.isSecureContext &&
    !!window.PublicKeyCredential &&
    (location.hostname === 'localhost' || location.protocol === 'https:');
  useEffect(() => {
    if (!available) return;
    let active = true;
    list()
      .then((data) => {
        if (active) setKeys(data.keys);
      })
      .catch(() => {
        if (active) setMessage('auth.keyConfig');
      });
    return () => {
      active = false;
    };
  }, [available]);
  function select(value: string) {
    setAction(value);
    setPassword('');
    setLabel('');
    setMessage('');
  }
  async function save() {
    setBusy(true);
    setMessage('');
    try {
      if (action === 'add') {
        const { options } = await passkeyRequest<{
          options: PublicKeyCredentialCreationOptionsJSON;
        }>('register-options', { currentPassword: password, label });
        setPassword('');
        const response = await startRegistration({ optionsJSON: options });
        await passkeyRequest('register', { response });
      } else await passkeyRequest('remove', { id: action, currentPassword: password });
      select('');
      setKeys((await list()).keys);
      setMessage(action === 'add' ? 'auth.keyAdded' : 'auth.keyRemoved');
    } catch (err) {
      setMessage(
        err instanceof Error && err.message === 'PASSKEY_ORIGIN'
          ? 'auth.keyConfig'
          : err instanceof Error && err.name === 'NotAllowedError'
            ? 'auth.keyCancel'
            : 'auth.keyError'
      );
    } finally {
      setPassword('');
      setBusy(false);
    }
  }
  return (
    <section className="settings-account-panel passkey-panel">
      <div className="settings-account-panel-head">
        <div>
          <h4>
            <KeyRound size={17} /> {t('auth.keyTitle')}
          </h4>
          <p>{t(available ? 'auth.keyHelp' : 'auth.keyUnavailable')}</p>
        </div>
      </div>
      {keys.map((key) => (
        <div className="passkey-row" key={key.id}>
          <span>
            {key.label} · {new Date(key.createdAt).toLocaleDateString()}
          </span>
          <button
            type="button"
            disabled={!!action}
            title={t('auth.keyRemove')}
            aria-label={t('auth.keyRemove') + ' ' + key.label}
            onClick={() => select(key.id)}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      {available &&
        (action ? (
          <form
            className="settings-password-form"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {action === 'add' ? (
              <label className="field">
                {t('auth.keyName')}
                <input
                  value={label}
                  placeholder="1Password / iCloud"
                  maxLength={60}
                  onChange={(event) => setLabel(event.target.value)}
                />
              </label>
            ) : (
              <strong>
                {t('auth.keyRemove')} · {keys.find((key) => key.id === action)?.label}
              </strong>
            )}
            <label className="field">
              {t('auth.keyConfirm')}
              <PasswordInput
                value={password}
                autoComplete="current-password"
                required
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <div className="passkey-row">
              <button type="button" disabled={busy} onClick={() => select('')}>
                {t('confirmDialog.cancel')}
              </button>
              <button
                className={action === 'add' ? 'primary' : 'danger'}
                disabled={busy || !password}
              >
                {t(action === 'add' ? 'auth.keyAdd' : 'auth.keyRemove')}
              </button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => select('add')}>
            {t('auth.keyAdd')}
          </button>
        ))}
      {message && <small role="status">{t(message)}</small>}
    </section>
  );
}
