import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { can } from '../perms.js';
import { money, todayIST } from '../util.js';
import { pendingCount, onSafetyChange } from '../offline.js';

// Day end: the database works out the cash that SHOULD be in the galla
// (cash bills + udhaar paid in cash + cash from salesmen - cash refunds - cash expenses)
export default function CloseDay({ active, profile, goTo }) {
  const [closing, setClosing] = useState(undefined);  // undefined = loading, null = open day
  const [sum, setSum] = useState(null);
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [waiting, setWaiting] = useState(pendingCount());
  const today = todayIST();

  useEffect(() => onSafetyChange(() => setWaiting(pendingCount())), []);
  async function load() {
    setError('');
    try {
      const [c, s] = await Promise.all([api.getDayClosing(today), api.getDaySummary(today)]);
      setClosing(c);
      setSum(s);
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) { setConfirming(false); setMsg(''); load(); } }, [active]);

  async function doClose() {
    setBusy(true); setError('');
    try {
      await api.closeDay(Number(counted), note.trim());
      setMsg(t('dayClosed'));
      setCounted(''); setNote(''); setConfirming(false);
      await load();
    } catch (e) { setError(errorText(e)); setConfirming(false); }
    setBusy(false);
  }
  async function doReopen() {
    setBusy(true); setError('');
    try { await api.reopenDay(today); setMsg(t('dayReopened')); await load(); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  if (closing === undefined || !sum) return <div className="panel muted">{error || t('loading')}</div>;
  const mark = (d) => (d < 0 ? 'bad' : d > 0 ? 'warn' : 'good');
  const word = (d) => (d < 0 ? t('short') : d > 0 ? t('excess') : t('matched'));

  if (closing) {
    const d = Number(closing.difference);
    return (
      <section className="panel">
        {msg && <div className="success">✔ {msg}</div>}
        <h2>{t('closedAlready')}</h2>
        <table className="stock-table">
          <tbody>
            <tr><td>{t('bills')}</td><td className="num">{closing.bills_count}</td></tr>
            <tr><td>{t('cashBills')}</td><td className="num">{money(closing.cash_bills)}</td></tr>
            <tr><td>+ {t('cashPayments')}</td><td className="num">{money(closing.cash_payments)}</td></tr>
            <tr><td>+ {t('salesmanCash')}</td><td className="num">{money(closing.salesman_cash)}</td></tr>
            <tr><td>− {t('cashRefunds')}</td><td className="num">{money(closing.cash_refunds)}</td></tr>
            <tr><td>− {t('cashExpenses')}</td><td className="num">{money(closing.cash_expenses || 0)}</td></tr>
            <tr className="bold"><td>{t('expectedCash')}</td><td className="num">{money(closing.expected_cash)}</td></tr>
            <tr><td>{t('countedCash')}</td><td className="num">{money(closing.counted_cash)}</td></tr>
            <tr className={mark(d)}><td>{t('difference')} ({word(d)})</td><td className="num">{money(d)}</td></tr>
            <tr><td>{t('upiTotal')}</td><td className="num">{money(closing.upi_total)}</td></tr>
            <tr><td>{t('creditTotal')}</td><td className="num">{money(closing.udhaar_total)}</td></tr>
          </tbody>
        </table>
        {can(profile, 'reopen_day') && <button className="btn" disabled={busy} onClick={doReopen}>{t('reopenDay')}</button>}
        {error && <p className="error">{error}</p>}
      </section>
    );
  }

  const expected = Math.round((sum.cashBills + sum.cashPayments + sum.salesmanCash - sum.cashRefunds - (sum.cashExpenses || 0)) * 100) / 100;
  const diff = counted === '' ? null : Math.round((Number(counted) - expected) * 100) / 100;

  return (
    <section className="panel">
      {msg && <div className="success">✔ {msg}</div>}
      {waiting > 0 && <div className="warn-note">⏳ {t('sendPendingFirst')} ({waiting})</div>}
      <table className="stock-table">
        <tbody>
          <tr><td>{t('bills')}</td><td className="num">{sum.count}</td></tr>
          <tr><td>{t('cashBills')}</td><td className="num">{money(sum.cashBills)}</td></tr>
          <tr><td>+ {t('cashPayments')}</td><td className="num">{money(sum.cashPayments)}</td></tr>
          <tr><td>+ {t('salesmanCash')}</td><td className="num">{money(sum.salesmanCash)}</td></tr>
          <tr><td>− {t('cashRefunds')}</td><td className="num">{money(sum.cashRefunds)}</td></tr>
          <tr className="exp-line"><td>− {t('cashExpenses')}{goTo && can(profile, 'expenses') && <> <button className="link-btn" onClick={() => goTo('expensesTab')}>{t('expensesTab')} ›</button></>}</td><td className="num">{money(sum.cashExpenses || 0)}</td></tr>
          <tr className="bold"><td>{t('expectedCash')}</td><td className="num">{money(expected)}</td></tr>
          <tr><td>{t('upiTotal')}</td><td className="num">{money(sum.upi)}</td></tr>
          <tr><td>{t('creditTotal')}</td><td className="num">{money(sum.udhaar)}</td></tr>
        </tbody>
      </table>
      <label>{t('countedCash')}
        <input inputMode="decimal" value={counted} onChange={(e) => { setCounted(e.target.value.replace(/[^0-9.]/g, '')); setConfirming(false); }} />
      </label>
      {diff !== null && <div className={'diff ' + mark(diff)}>{t('difference')}: {money(diff)} ({word(diff)})</div>}
      <label>{t('note')}<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {error && <p className="error">{error}</p>}
      {!confirming ? (
        <button className="btn primary big" disabled={counted === '' || busy || waiting > 0} onClick={() => setConfirming(true)}>{t('closeDay')}</button>
      ) : (
        <div className="confirm-box">
          <p>{t('confirmClose')}</p>
          <div className="row-btns">
            <button className="btn ghost" onClick={() => setConfirming(false)}>{t('back')}</button>
            <button className="btn primary" disabled={busy} onClick={doClose}>{t('confirm')}</button>
          </div>
        </div>
      )}
    </section>
  );
}
