import { useEffect, useState } from 'react';
import { FullPage } from '../Sheet.jsx';
import Icon from '../icons.jsx';
import { haptic } from '../feel.jsx';
import { LOCK_AFTER, lockSupported, getLock, enableLock, disableLock, setLockAfter } from '../applock.js';

// Profile → App lock
export default function AppLock({ profile, onClose }) {
  const [ok, setOk] = useState(null);
  const [lock, setLock] = useState(() => getLock(profile.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { lockSupported().then(setOk); }, []);
  async function turnOn() {
    setBusy(true); setError('');
    try { await enableLock(profile, 60); setLock(getLock(profile.id)); haptic(12); }
    catch (e) { setError(e && e.name === 'NotAllowedError' ? 'Fingerprint was not confirmed. Try again.' : (e && e.message) || 'Could not set up the lock on this phone.'); }
    setBusy(false);
  }
  return (
    <FullPage title="App lock" onClose={onClose}>
      <div className="pform">
        <section className="pf-card notif-hero">
          <div className={'notif-ico' + (lock ? ' on' : '')}><Icon name="lock" size={28} /></div>
          <div className="pf-title">{lock ? 'Locked with fingerprint / face' : 'Lock is off'}</div>
          <div className="muted small">Keeps sales and rates private if someone else picks up your phone. Your fingerprint never leaves the phone.</div>
          {ok === false && <p className="error">This phone has no fingerprint / face unlock set up, or this browser can't use it. Set a screen lock with fingerprint in the phone's settings, then come back.</p>}
          {error && <p className="error">{error}</p>}
          {ok && !lock && <button className="btn primary big" disabled={busy} onClick={turnOn}><Icon name="lock" size={18} /> Lock with fingerprint / face</button>}
          {lock && <button className="btn ghost" onClick={() => { disableLock(profile.id); setLock(null); haptic(); }}>Turn lock off</button>}
        </section>
        {lock && (
          <section className="pf-card">
            <div className="pf-title">When to lock</div>
            {LOCK_AFTER.map(([secs, label]) => (
              <label key={secs} className="radio-row">
                <input type="radio" name="lockafter" checked={(lock.after || 0) === secs}
                       onChange={() => { setLockAfter(profile.id, secs); setLock(getLock(profile.id)); haptic(); }} />
                <span>{label}</span>
              </label>
            ))}
          </section>
        )}
        <p className="muted small center-text">Forgot to bring your finger? “Use password instead” on the lock screen logs you out so you can log in again.</p>
      </div>
    </FullPage>
  );
}
