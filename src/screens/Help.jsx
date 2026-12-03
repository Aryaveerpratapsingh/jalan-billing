import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { money, dateIST, timeIST, todayIST } from '../util.js';
import {
  APP_VERSION, deviceId, deviceInfo, storageOk, listPending, syncPending, retryFailed, lastSyncTime, onSafetyChange,
  recentErrors, isNetworkError, addOutbox, journalCsv, downloadText, getAutoPrint, setAutoPrint, listOutbox, withTimeout,
} from '../offline.js';

// Troubleshooting: is the internet working, are bills waiting, quick fixes, report a problem
export default function Help({ profile, screen, onClose, onRefresh }) {
  const [, setTick] = useState(0);
  const [conn, setConn] = useState(null);     // null = checking, true / false
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [autoPrint, setAuto] = useState(getAutoPrint());
  const [simOff, setSimOff] = useState(api.isDemo && api.getSimulatedOffline ? api.getSimulatedOffline() : false);

  useEffect(() => onSafetyChange(() => setTick((n) => n + 1)), []);
  async function check() {
    setConn(null);
    try { await withTimeout(api.ping(), 8000); setConn(true); } catch (e) { setConn(false); }
  }
  useEffect(() => { check(); }, []);

  const pending = listPending();
  const last = lastSyncTime();

  async function sendNow() {
    setBusy(true); setMsg(''); setError('');
    const r = await syncPending(api);
    setBusy(false);
    if (listPending().length === 0) setMsg(t('allSent'));
    else if (r.sent > 0) setMsg(`${r.sent} ✔`);
    check();
  }

  async function report() {
    setBusy(true); setMsg(''); setError('');
    const r = {
      reporter_name: profile.full_name, message: text.trim(), screen, device_info: `${deviceId()} · ${deviceInfo()}`,
      app_version: APP_VERSION, details: { errors: recentErrors().slice(-10), pending: pending.map((p) => ({ provisional: p.provisional, status: p.status, error: p.lastError })) },
    };
    try { await withTimeout(api.reportProblem(r), 10000); setMsg(t('reportSent')); setText(''); }
    catch (e) {
      if (isNetworkError(e)) { addOutbox(r); setMsg(t('reportQueued')); setText(''); }
      else setError(errorText(e));
    }
    setBusy(false);
  }

  return (
    <div className="modal-back no-print" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>🛟 {t('help')}</h2>
          <button className="btn small ghost" onClick={onClose}>✕ {t('close')}</button>
        </div>
        {msg && <div className="success">✔ {msg}</div>}
        {error && <p className="error">{error}</p>}

        <section className="help-sec">
          <div className="label">{t('connection')}</div>
          <div className="help-row">
            <span className={'dot ' + (conn === true ? 'ok' : conn === false ? 'bad' : '')}>●</span>
            <b>{conn === null ? t('loading') : conn ? t('online') : t('offlineLabel')}</b>
            <button className="btn small" onClick={check}>{t('checkNow')}</button>
          </div>
          {api.isDemo && api.setSimulatedOffline && (
            <label className="check"><input type="checkbox" checked={simOff}
              onChange={(e) => { api.setSimulatedOffline(e.target.checked); setSimOff(e.target.checked); check(); }} /> {t('simulateOffline')}</label>
          )}
        </section>

        <section className="help-sec">
          <div className="label">{pending.length} {t('pendingBills')}</div>
          {pending.map((p) => (
            <div key={p.clientRef} className="help-row small">
              <span className="bold">{p.provisional}</span>
              <span>{p.receipt ? money(p.receipt.total) : ''}</span>
              <span className="muted">{timeIST(p.offlineAt)}</span>
              {p.status === 'FAILED' && (
                <>
                  <span className="error-inline">{t('failedBill')}: {errorText({ message: p.lastError })}</span>
                  <button className="btn small" onClick={() => retryFailed(p.clientRef)}>{t('tryAgain')}</button>
                </>
              )}
            </div>
          ))}
          <div className="help-row">
            <button className="btn primary" disabled={busy || pending.length === 0} onClick={sendNow}>{t('sendNow')}</button>
            <span className="muted small">{t('lastSent')}: {last ? `${dateIST(last)} ${timeIST(last)}` : t('never')}</span>
          </div>
          {listOutbox().length > 0 && <div className="muted small">{t('reportQueued')} ({listOutbox().length})</div>}
        </section>

        <section className="help-sec">
          <div className="label">{t('quickFixes')}</div>
          <div className="row-btns wrap">
            <button className="btn" onClick={onRefresh}>🔄 {t('refreshData')}</button>
            <button className="btn" onClick={() => window.location.reload()}>♻️ {t('reloadApp')}</button>
            <button className="btn" onClick={() => downloadText(`jalan-bills-this-machine-${todayIST()}.csv`, journalCsv())}>⬇️ {t('downloadDeviceBills')}</button>
          </div>
          <label className="check"><input type="checkbox" checked={autoPrint}
            onChange={(e) => { setAutoPrint(e.target.checked); setAuto(e.target.checked); }} /> {t('autoPrint')}</label>
          <div className="label">{t('tips')}</div>
          <ul className="tips">
            <li>{t('tip1')}</li>
            <li>{t('tip2')}</li>
            <li>{t('tip3')}</li>
          </ul>
        </section>

        <section className="help-sec">
          <div className="label">{t('reportProblem')}</div>
          <textarea rows={3} placeholder={t('problemPlaceholder')} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn primary" disabled={busy || !text.trim()} onClick={report}>{t('send')}</button>
        </section>

        <div className="muted small help-foot">
          {t('thisDevice')}: {deviceId()} · {t('version')}: {APP_VERSION}{storageOk() ? '' : ' · ⚠ storage blocked'}
        </div>
      </div>
    </div>
  );
}
