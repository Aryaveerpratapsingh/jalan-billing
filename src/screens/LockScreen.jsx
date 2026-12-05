import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { LOGO } from '../brand.js';
import Icon from '../icons.jsx';
import { unlock } from '../applock.js';

// Covers the whole app until the phone confirms the fingerprint / face
export default function LockScreen({ profile, onUnlocked, onUsePassword }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true); setError('');
    try { if (await unlock(profile.id)) { onUnlocked(); return; } }
    catch (e) { setError(e && e.name === 'NotAllowedError' ? 'Not unlocked. Try again, or use your password.' : 'Could not check fingerprint. Use your password.'); }
    setBusy(false);
  }
  useEffect(() => { const t = setTimeout(go, 350); return () => clearTimeout(t); }, []);
  return createPortal(
    <div className="lockscreen" role="dialog" aria-modal="true" aria-label="Jalan App is locked">
      <img src={LOGO} alt="Jalan" className="lock-logo" />
      <div className="lock-title">Jalan App is locked</div>
      <div className="lock-sub">{profile.full_name}</div>
      <button className="lock-btn" disabled={busy} onClick={go} aria-label="Unlock with fingerprint or face"><Icon name="lock" size={30} /></button>
      <div className="lock-hint">{busy ? 'Waiting for fingerprint / face…' : 'Tap to unlock with fingerprint or face'}</div>
      {error && <div className="lock-error">{error}</div>}
      <button className="lock-pass" onClick={onUsePassword}>Use password instead</button>
    </div>,
    document.body,
  );
}
