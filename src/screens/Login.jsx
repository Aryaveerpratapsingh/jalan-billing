import { useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { LOGO } from '../brand.js';
import { SHOP } from '../config.js';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.signIn(email.trim(), password);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  if (api.isDemo) {
    return (
      <div className="login">
        <div className="card">
        <div className="login-head">
          <img src={LOGO} alt="Jalan" className="login-logo" />
          <div className="login-title">{t('billingSystem')}</div>
          <div className="muted small">{SHOP.since} · Upper Bazar, Ranchi</div>
        </div>
          <p className="muted">
            Try the app as / इस रूप में ऐप आज़माएँ:
          </p>
          <button className="btn primary big" onClick={() => api.signInAs('staff')}>
            {t('role_staff')}
          </button>
          <button className="btn big" onClick={() => api.signInAs('owner')}>
            {t('role_owner')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <div className="login-head">
          <img src={LOGO} alt="Jalan" className="login-logo" />
          <div className="login-title">{t('billingSystem')}</div>
          <div className="muted small">{SHOP.since} · Upper Bazar, Ranchi</div>
        </div>
        <label>
          {t('email')}
          <input type="email" autoComplete="username" value={email}
                 onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          {t('password')}
          <input type="password" autoComplete="current-password" value={password}
                 onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary big" disabled={busy}>
          {busy ? t('loading') : t('login')}
        </button>
      </form>
    </div>
  );
}
