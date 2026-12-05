import { useEffect, useState } from 'react';
import * as api from '@api';
import { FullPage } from '../Sheet.jsx';
import Icon from '../icons.jsx';
import { errorText } from '../i18n.js';
import { can } from '../perms.js';
import { haptic } from '../feel.jsx';
import { KINDS, pushSupport, currentSubscription, enablePush, disablePush } from '../push.js';

// Profile → Notifications: switch on for this phone, choose which alerts, send a test
export default function Notifications({ profile, onClose }) {
  const [on, setOn] = useState(null);           // is this phone switched on?
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [prefs, setPrefs] = useState(() => ({ ...((profile.prefs && profile.prefs.notify) || {}) }));
  const support = pushSupport();
  const getsAlerts = can(profile, 'alerts');

  useEffect(() => { (async () => { try { setOn(!!(await currentSubscription())); } catch (e) { setOn(false); } })(); }, []);

  async function run(fn, done) {
    setBusy(true); setError(''); setMsg('');
    try { await fn(); haptic(12); if (done) setMsg(done); } catch (e) { setError(e && e.message && !e.code ? e.message : errorText(e)); }
    setBusy(false);
  }
  async function flip(kind) {
    const next = { ...prefs, [kind]: prefs[kind] === false };
    setPrefs(next); haptic();
    try {
      await api.updateMyPrefs({ notify: next });
      profile.prefs = { ...(profile.prefs || {}), notify: next }; // keep the app's copy in step, so reopening shows the saved choice
    } catch (e) { setError(errorText(e)); setPrefs(prefs); }
  }

  return (
    <FullPage title="Notifications" onClose={onClose}>
      <div className="pform">
        <section className="pf-card notif-hero">
          <div className={'notif-ico' + (on ? ' on' : '')}><Icon name="bell" size={28} /></div>
          <div className="pf-title">{on ? 'On for this phone' : 'Off for this phone'}</div>
          <div className="muted small">
            {getsAlerts ? 'Get shop alerts on this phone, even when Jalan App is closed.' : 'Your role does not get shop alerts. You can still switch on and send yourself a test.'}
          </div>
          {!support.ok && <p className="error">{support.why}</p>}
          {error && <p className="error">{error}</p>}
          {msg && <div className="success">✔ {msg}</div>}
          {support.ok && on === false && (
            <button className="btn primary big" disabled={busy} onClick={() => run(async () => { await enablePush(); setOn(true); }, 'Switched on. Tap “Send me a test” to check.')}>
              <Icon name="bell" size={18} /> Switch on for this phone
            </button>
          )}
          {on && (
            <div className="row-btns">
              <button className="btn primary" disabled={busy} onClick={() => run(() => api.testPush(), 'Test sent — it should arrive in a few seconds.')}>Send me a test</button>
              <button className="btn ghost" disabled={busy} onClick={() => run(async () => { await disablePush(); setOn(false); }, 'Switched off for this phone.')}>Switch off</button>
            </div>
          )}
        </section>

        {getsAlerts && (
          <section className="pf-card">
            <div className="pf-title">Which alerts</div>
            <div className="muted small">These choices follow you on every phone you log in on.</div>
            {KINDS.map(([k, label, sub]) => (
              <label key={k} className="pf-switch notif-row">
                <span><b>{label}</b><span className="muted small">{sub}</span></span>
                <button type="button" role="switch" aria-checked={prefs[k] !== false} aria-label={label}
                        className={'switch' + (prefs[k] !== false ? ' on' : '')} onClick={() => flip(k)}><span /></button>
              </label>
            ))}
          </section>
        )}
        <p className="muted small center-text">Not arriving? Check the phone isn't on battery saver, and that Chrome is allowed to show notifications.</p>
      </div>
    </FullPage>
  );
}
