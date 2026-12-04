import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { LOGO } from '../brand.js';
import { SHOP } from '../config.js';
import { APP_VERSION } from '../offline.js';
import { IS_POS, IS_ALL } from '../appmode.js';
import { deviceName, setDeviceName } from '../posdevice.js';

// Small line icons (drawn here so nothing loads from the internet)
const Icon = {
  user: <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>,
  lock: <svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2.5" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>,
  mail: <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m4 7 8 6 8-6" /></svg>,
  phone: <svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></svg>,
  id: <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5" /><circle cx="9" cy="11" r="2.2" /><path d="M6 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14.5 10h4M14.5 13.5h3" /></svg>,
  key: <svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l2 2M15 8l2 2" /></svg>,
  check: <svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>,
  eye: <svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></svg>,
  eyeOff: <svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 6.1A9.7 9.7 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.2 3.8M6.6 7.6C4 9.3 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>,
};

function Field({ icon, label, children, hint }) {
  return (
    <label className="af">
      <span className="af-label">{label}</span>
      <span className="af-box">
        <span className="af-icon" aria-hidden="true">{icon}</span>
        {children}
      </span>
      {hint && <span className="af-hint">{hint}</span>}
    </label>
  );
}

function PasswordInput({ value, onChange, auto, placeholder }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <input type={show ? 'text' : 'password'} autoComplete={auto} value={value} placeholder={placeholder}
             onChange={(e) => onChange(e.target.value)} required minLength={auto === 'current-password' ? undefined : 8} />
      <button type="button" className="af-eye" onClick={() => setShow(!show)} tabIndex={-1} title={show ? t('hidePw') : t('showPw')} aria-label={show ? t('hidePw') : t('showPw')}>
        {show ? Icon.eyeOff : Icon.eye}
      </button>
    </>
  );
}

// The branded frame shared by every screen before the app opens
export function AuthFrame({ children, actions, cardKey }) {
  const appKey = IS_POS ? 'appPos' : 'appAdmin';
  return (
    <div className="auth">
      <div className="auth-bg" aria-hidden="true">
        <span className="glow g1" /><span className="glow g2" /><span className="glow g3" />
        <span className="grain" />
        {Array.from({ length: 10 }).map((_, i) => <span key={i} className={'seed s' + i} />)}
      </div>
      {actions && <div className="auth-actions">{actions}</div>}
      <main className="auth-card" key={cardKey}>
        <div className="auth-logo-wrap">
          <img src={LOGO} alt="Jalan" className="auth-logo" />
          <span className="auth-shine" aria-hidden="true" />
        </div>
        {IS_ALL ? <div className="auth-sub">{t('billingSystem')}</div>
          : <div className={'auth-app ' + (IS_POS ? 'pos' : 'admin')}>{IS_POS ? '🖥️' : '📱'} {t(appKey)} · {t(IS_POS ? 'appPosSub' : 'appAdminSub').split(' / ')[0]}</div>}
        <div className="auth-since">{SHOP.since} · Upper Bazar, Ranchi</div>
        {children}
      </main>
      <footer className="auth-foot">{SHOP.name} · {t('version')} {APP_VERSION}</footer>
    </div>
  );
}

function Spinner() { return <span className="spin" aria-hidden="true" />; }

export default function Login({ actions, recovery, linkError, onRecoveryDone, onDeviceRefused }) {
  const [mode, setMode] = useState(recovery ? 'reset' : 'login');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [f, setF] = useState({ full_name: '', username: '', email: '', phone: '', code: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(linkError ? t('linkExpired') : '');
  const [done, setDone] = useState(() => {
    try { if (sessionStorage.getItem('jalan.signedOut')) { sessionStorage.removeItem('jalan.signedOut'); return t('loggedOutSafely'); } } catch (e) { /* ignore */ }
    return '';
  });
  const [shake, setShake] = useState(0);

  const go = (m) => { setMode(m); setError(''); setDone(''); setPassword(''); setPassword2(''); };
  const oops = (msg) => { setError(msg); setShake((n) => n + 1); };

  async function run(fn) {
    setBusy(true); setError(''); setDone('');
    try { await fn(); } catch (err) {
      if (String(err && err.message).includes('DEVICE_NOT_APPROVED') && onDeviceRefused) { onDeviceRefused(); return; }
      oops(errorText(err));
    }
    setBusy(false);
  }

  const doLogin = (e) => { e.preventDefault(); run(() => api.signIn(login.trim(), password)); };
  const doSignup = (e) => {
    e.preventDefault();
    if (password !== password2) { oops(t('passwordsDiffer')); return; }
    run(async () => {
      await api.signUp({ ...f, username: f.username.trim().toLowerCase(), password });
      setDone(t('accountCreated'));
      setLogin(f.username.trim().toLowerCase());
      setF({ full_name: '', username: '', email: '', phone: '', code: '' }); setPassword(''); setPassword2('');
    });
  };
  const doForgot = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await api.forgotPassword(login.trim());
      setDone((r && r.hint ? `${t('resetSentTo')}: ${r.hint}` : t('resetSentGeneric')) + '\n' + t('resetCheckSpam'));
    });
  };
  const doReset = (e) => {
    e.preventDefault();
    if (password !== password2) { oops(t('passwordsDiffer')); return; }
    run(async () => { await api.setNewPassword(password); setDone(t('passwordChanged')); setTimeout(() => onRecoveryDone && onRecoveryDone(), 900); });
  };

  const msgs = (
    <>
      {error && <p className="auth-error" key={'e' + shake}>{error}</p>}
      {done && <div className="auth-done">{Icon.check}<span>{done}</span></div>}
    </>
  );
  const submit = (label) => (
    <button className="auth-btn" disabled={busy}>{busy ? <Spinner /> : null}<span>{busy ? t('loading') : label}</span></button>
  );

  let body;
  if (mode === 'reset') {
    body = (
      <form onSubmit={doReset} className={'auth-form' + (shake ? ' shake-' + (shake % 2) : '')}>
        <h1 className="auth-h">{t('setNewPasswordTitle')}</h1>
        <Field icon={Icon.lock} label={t('newPassword')} hint={t('passwordRule')}>
          <PasswordInput value={password} onChange={setPassword} auto="new-password" />
        </Field>
        <Field icon={Icon.lock} label={t('confirmPassword')}>
          <PasswordInput value={password2} onChange={setPassword2} auto="new-password" />
        </Field>
        {msgs}
        {!done && submit(t('save'))}
      </form>
    );
  } else if (mode === 'signup') {
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
    body = (
      <form onSubmit={doSignup} className={'auth-form' + (shake ? ' shake-' + (shake % 2) : '')}>
        <h1 className="auth-h">{t('createAccountTitle')}</h1>
        <p className="auth-p">{t('createAccountNote')}</p>
        {done ? null : (
          <>
            <Field icon={Icon.id} label={t('fullName')}><input value={f.full_name} onChange={set('full_name')} autoComplete="name" required /></Field>
            <Field icon={Icon.user} label={t('username')} hint={t('usernameRule')}>
              <input value={f.username} autoCapitalize="none" autoComplete="username" spellCheck={false} required
                     onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, '') })} maxLength={20} />
            </Field>
            <Field icon={Icon.mail} label={t('emailForReset')}><input type="email" value={f.email} onChange={set('email')} autoComplete="email" required /></Field>
            <Field icon={Icon.phone} label={t('phoneOptional')}><input inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" /></Field>
            <Field icon={Icon.lock} label={t('password')} hint={t('passwordRule')}>
              <PasswordInput value={password} onChange={setPassword} auto="new-password" />
            </Field>
            <Field icon={Icon.lock} label={t('confirmPassword')}>
              <PasswordInput value={password2} onChange={setPassword2} auto="new-password" />
            </Field>
            <Field icon={Icon.key} label={t('shopCode')}>
              <input inputMode="numeric" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, '') })} maxLength={12} required />
            </Field>
          </>
        )}
        {msgs}
        {!done && submit(t('createAccount'))}
        <button type="button" className="auth-link center" onClick={() => go('login')}>← {t('backToLogin')}</button>
      </form>
    );
  } else if (mode === 'forgot') {
    body = (
      <form onSubmit={doForgot} className={'auth-form' + (shake ? ' shake-' + (shake % 2) : '')}>
        <h1 className="auth-h">{t('forgotTitle')}</h1>
        <p className="auth-p">{t('forgotNote')}</p>
        <Field icon={Icon.user} label={t('loginIdHint')}>
          <input value={login} onChange={(e) => setLogin(e.target.value)} autoCapitalize="none" spellCheck={false} required />
        </Field>
        {msgs}
        {!done && submit(t('sendResetLink'))}
        <button type="button" className="auth-link center" onClick={() => go('login')}>← {t('backToLogin')}</button>
      </form>
    );
  } else {
    body = (
      <form onSubmit={doLogin} className={'auth-form' + (shake ? ' shake-' + (shake % 2) : '')}>
        <h1 className="auth-h">{t('welcome')}</h1>
        <p className="auth-p">{t('loginToContinue')}</p>
        <Field icon={Icon.user} label={t('loginId')}>
          <input value={login} onChange={(e) => setLogin(e.target.value)} autoCapitalize="none" autoComplete="username"
                 spellCheck={false} required autoFocus />
        </Field>
        <Field icon={Icon.lock} label={t('password')}>
          <PasswordInput value={password} onChange={setPassword} auto="current-password" />
        </Field>
        <div className="auth-row">
          <button type="button" className="auth-link" onClick={() => go('forgot')}>{t('forgotPassword')}</button>
        </div>
        {msgs}
        {submit(t('login'))}
        <div className="auth-divider"><span>{t('newHere')}</span></div>
        <button type="button" className="auth-btn ghost" onClick={() => go('signup')}>{t('createAccount')}</button>
        {api.isDemo && (
          <div className="auth-demo">
            <div>Demo: <b>titu</b> / <b>demo1234</b> · shop code <b>482913</b></div>
            <div className="auth-demo-btns">
              <button type="button" className="btn small" onClick={() => run(() => api.signInAs('owner'))}>{t('role_owner')}</button>
              <button type="button" className="btn small" onClick={() => run(() => api.signInAs('staff'))}>{t('role_staff')}</button>
            </div>
          </div>
        )}
      </form>
    );
  }

  return <AuthFrame actions={actions} cardKey={mode}>{body}</AuthFrame>;
}

// Shown while the app starts or checks the login
export function Splash() {
  return (
    <div className="splash">
      <div className="splash-mark">
        <img src={LOGO} alt="Jalan" />
        <span className="auth-shine" aria-hidden="true" />
      </div>
      <div className="splash-bar"><span /></div>
      <div className="splash-text">{SHOP.since} · Upper Bazar, Ranchi</div>
    </div>
  );
}

// POS only: a new counter machine must be approved by the owner before anyone can log in on it
export function PosPairing({ actions, onApproved }) {
  const [state, setState] = useState({ status: 'checking' });
  const [name, setName] = useState(deviceName());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function check() {
    try {
      const s = await api.deviceStatus();
      setState(s);
      if (s.status === 'approved') onApproved();
    } catch (e) { setError(errorText(e)); setState((x) => (x.status === 'checking' ? { status: 'unknown' } : x)); }
  }
  useEffect(() => { check(); }, []);
  useEffect(() => {
    if (state.status !== 'pending') return undefined;
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, [state.status]);

  async function register(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { setDeviceName(name.trim()); setState(await api.deviceRegister(name.trim())); } catch (err) { setError(errorText(err)); }
    setBusy(false);
  }

  return (
    <AuthFrame actions={actions} cardKey={'pair-' + state.status} title="appPos">
      <div className="auth-form">
        <h1 className="auth-h">{t('pairTitle')}</h1>
        {state.status === 'checking' && <div className="pair-wait"><span className="spin dark" /> {t('loading')}</div>}
        {state.status === 'unknown' && (
          <form onSubmit={register} className="auth-form">
            <Field icon={Icon.id} label={t('pairNameLabel')} hint={t('pairNameHint')}>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoFocus />
            </Field>
            <button className="auth-btn" disabled={busy || !name.trim()}>{busy ? <Spinner /> : null}<span>{t('pairStart')}</span></button>
          </form>
        )}
        {state.status === 'pending' && (
          <>
            <div className="pair-label">{t('pairCodeIs')}</div>
            <div className="pair-code">{String(state.pair_code).replace(/(\d{3})(\d{3})/, '$1 $2')}</div>
            <div className="muted small center">{t('thisMachine')}: <b>{state.name}</b></div>
            <p className="auth-p">{t('pairSteps')}</p>
            <div className="pair-wait"><span className="pulse-dot" /> {t('pairWaiting')}</div>
            {api.isDemo && api.demoApproveThisDevice && (
              <button type="button" className="btn small" onClick={async () => { await api.demoApproveThisDevice(); check(); }}>{t('pairDemoApprove')}</button>
            )}
          </>
        )}
        {state.status === 'revoked' && <p className="auth-error">{t('pairRevoked')}</p>}
        {error && <p className="auth-error">{error}</p>}
      </div>
    </AuthFrame>
  );
}
