import { useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { roleLabel } from '../perms.js';

// My account: see my username / role, fix my name or phone, change my password
export default function Account({ profile, onClose, onSaved, onLogout }) {
  const [name, setName] = useState(profile.full_name || '');
  const [phone, setPhone] = useState(profile.phone || '');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function run(fn, okText) {
    setBusy(true); setMsg(''); setError('');
    try { await fn(); setMsg(okText); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }
  const saveDetails = () => run(async () => {
    await api.updateMyDetails(name.trim(), phone.trim());
    onSaved({ full_name: name.trim(), phone: phone.trim() });
  }, t('saved'));
  const savePw = () => {
    if (pw !== pw2) { setError(t('passwordsDiffer')); return; }
    run(async () => { await api.setNewPassword(pw); setPw(''); setPw2(''); }, t('passwordChanged'));
  };

  return (
    <div className="modal-back no-print" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>👤 {t('myAccount')}</h2>
          <button className="btn small ghost" onClick={onClose}>✕ {t('close')}</button>
        </div>
        <div className="acct-card">
          <div className="who-avatar big">{(profile.full_name || '?').slice(0, 1).toUpperCase()}</div>
          <div>
            <div className="acct-name">{profile.full_name}</div>
            <div className="muted small">@{profile.username || '—'} · {profile.email || ''}</div>
            <span className="badge">{roleLabel(profile)}</span>
          </div>
        </div>

        <section className="panel">
          <label>{t('fullName')}<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>{t('phoneOptional')}<input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          <button className="btn" disabled={busy || !name.trim()} onClick={saveDetails}>{t('save')}</button>
        </section>

        <section className="panel">
          <div className="label">🔒 {t('changePassword')}</div>
          <label>{t('newPassword')}<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
          <div className="muted small">{t('passwordRule')}</div>
          <label>{t('confirmPassword')}<input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
          <button className="btn primary" disabled={busy || pw.length < 8} onClick={savePw}>{t('changePassword')}</button>
        </section>
        {msg && <div className="success">✔ {msg}</div>}
        {error && <p className="error">{error}</p>}
        <button className="btn danger big" onClick={onLogout}>⏻ {t('logout')}</button>
      </div>
    </div>
  );
}
