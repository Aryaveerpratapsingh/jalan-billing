import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { dateIST, timeIST } from '../../util.js';

const when = (ts) => (ts ? `${dateIST(ts)} ${timeIST(ts)}` : t('never'));

// Owner: approve / rename / turn off counter POS machines
export default function Devices({ active }) {
  const [list, setList] = useState(null);
  const [names, setNames] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function load() {
    try { setList(await api.listDevices()); setError(''); } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) load(); }, [active]);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(load, 15000); // new machines show up without refreshing
    return () => clearInterval(id);
  }, [active]);

  async function run(fn) {
    setBusy(true); setMsg(''); setError('');
    try { await fn(); await load(); setMsg(t('saved')); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  if (!list) return <div className="panel muted">{error || t('loading')}</div>;
  return (
    <div>
      <div className="warn-note">{t('devicesNote')}</div>
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}
      {list.length === 0 && <div className="panel muted">{t('noDevices')}</div>}
      {list.map((d) => (
        <section key={d.id} className={'panel device-card ' + d.status}>
          <div className="device-head">
            <span className="device-ico">🖥️</span>
            <div className="device-main">
              <div className="user-name">{d.name} <span className={'badge ' + (d.status === 'approved' ? 'green' : d.status === 'revoked' ? 'red' : 'amber')}>{t(d.status)}</span></div>
              <div className="muted small">{t('lastUsed')}: {when(d.last_seen_at)}{d.last_user ? ' · ' + d.last_user : ''}</div>
            </div>
            {d.status === 'pending' && <div className="pair-code small-code">{d.pair_code}</div>}
          </div>
          <div className="user-actions">
            <input placeholder={t('pairNameLabel')} value={names[d.id] ?? d.name} onChange={(e) => setNames({ ...names, [d.id]: e.target.value })} />
            {d.status !== 'approved' && <button className="btn primary" disabled={busy} onClick={() => run(() => api.setDevice(d.id, 'approved', names[d.id] ?? d.name))}>✅ {t('approve')}</button>}
            {d.status === 'approved' && <button className="btn" disabled={busy || (names[d.id] ?? d.name) === d.name} onClick={() => run(() => api.setDevice(d.id, 'approved', names[d.id]))}>{t('rename')}</button>}
            {d.status !== 'revoked' && <button className="btn danger" disabled={busy} onClick={() => run(() => api.setDevice(d.id, 'revoked'))}>⛔ {t('turnOff')}</button>}
          </div>
        </section>
      ))}
    </div>
  );
}
