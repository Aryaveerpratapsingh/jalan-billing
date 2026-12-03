import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { can } from '../perms.js';
import { money, dateIST } from '../util.js';
import { typeLabel, typeClass } from '../types.js';

const MODES = ['CASH', 'UPI', 'CHEQUE', 'BANK'];

// Udhaar ledger: who owes how much, since when; take a payment; see the statement
export default function Credit({ active, profile }) {
  const isBoss = can(profile, 'cancel_payment');
  const [rows, setRows] = useState(null);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);         // ledger row
  const [stmt, setStmt] = useState(null);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('CASH');
  const [payNote, setPayNote] = useState('');
  const [cancelId, setCancelId] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setError('');
    try {
      const all = await api.listLedger();
      setRows(all.filter((r) => r.credit_allowed || Number(r.balance) !== 0));
      return all;
    } catch (e) { setError(errorText(e)); return null; }
  }
  async function openRow(r) {
    setOpen(r); setStmt(null); setMsg(''); setError(''); setAmount(''); setPayNote(''); setCancelId(null);
    try { setStmt(await api.customerStatement(r.customer_id)); } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) { setOpen(null); load(); } }, [active]);

  async function pay() {
    setBusy(true); setError(''); setMsg('');
    try {
      await api.recordPayment(open.customer_id, Number(amount), mode, payNote.trim());
      setMsg(`${t('paymentSaved')}: ${money(amount)}`);
      setAmount(''); setPayNote('');
      const all = await load();
      const fresh = all && all.find((x) => x.customer_id === open.customer_id);
      if (fresh) setOpen(fresh);
      setStmt(await api.customerStatement(open.customer_id));
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }
  async function cancelPay() {
    setBusy(true); setError('');
    try {
      await api.cancelPayment(cancelId, cancelReason.trim());
      setCancelId(null); setCancelReason('');
      const all = await load();
      const fresh = all && all.find((x) => x.customer_id === open.customer_id);
      if (fresh) setOpen(fresh);
      setStmt(await api.customerStatement(open.customer_id));
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  if (open) {
    // Statement: credit bills (+), payments (-), credit notes (-), running balance
    const entries = stmt ? [
      ...stmt.bills.map((b) => ({ date: b.bill_date, kind: 'bill', text: `${t('creditBill')} ${b.bill_no}`, plus: Number(b.total) })),
      ...stmt.payments.map((p) => ({ date: p.pay_date, kind: 'pay', id: p.id, cancelled: p.cancelled, text: `${t('paymentIn')} · ${t(p.mode)}${p.note ? ' · ' + p.note : ''}${p.cancelled ? ` · ${t('CANCELLED')}: ${p.cancel_reason}` : ''}`, minus: Number(p.amount) })),
      ...stmt.returns.map((r) => ({ date: r.return_date, kind: 'ret', text: `${t('creditNote')} ${r.bill_no} · ${r.reason}`, minus: Number(r.amount) })),
    ].sort((a, b) => a.date.localeCompare(b.date)) : [];
    let run = 0;
    const bal = Number(open.balance);
    return (
      <div className="panel">
        <button className="btn small ghost" onClick={() => { setOpen(null); load(); }}>← {t('back')}</button>
        <h2>{open.name} <span className={typeClass(open.customer_type)}>{typeLabel(open.customer_type)}</span></h2>
        <div className="summary">
          <div><div className="muted small">{t('outstanding')}</div><div className={'big-num' + (bal > 0 ? ' bad-text' : '')}>{bal < 0 ? `${t('advance')} ` : ''}{money(Math.abs(bal))}</div></div>
          <div><div className="muted small">{t('creditLimit')}</div><div className="big-num">{open.credit_limit != null ? money(open.credit_limit) : t('noLimit')}</div></div>
          <div><div className="muted small">{t('days0_30')}</div><div className="big-num">{money(open.due_0_30)}</div></div>
          <div><div className="muted small">{t('days31_60')}</div><div className="big-num">{money(open.due_31_60)}</div></div>
          <div><div className="muted small">{t('days61_90')} / {t('over90')}</div><div className="big-num">{money(open.due_61_90)} / <span className={Number(open.due_over_90) > 0 ? 'bad-text' : ''}>{money(open.due_over_90)}</span></div></div>
        </div>

        <div className="pay-box">
          <div className="label">{t('receivePayment')}</div>
          <div className="pay-grid">
            <input inputMode="decimal" placeholder={t('amount')} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} />
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              {MODES.map((m) => <option key={m} value={m}>{t(m)}</option>)}
            </select>
            <input placeholder={t('note')} value={payNote} onChange={(e) => setPayNote(e.target.value)} />
            <button className="btn primary" disabled={busy || !(Number(amount) > 0)} onClick={pay}>{t('receivePayment')}</button>
          </div>
        </div>
        {msg && <div className="success">✔ {msg}</div>}
        {error && <p className="error">{error}</p>}

        <div className="label">{t('statement')}</div>
        {!stmt ? <p className="muted">{t('loading')}</p> : (
          <table className="stock-table stmt">
            <tbody>
              {entries.map((e, i) => {
                if (!e.cancelled) run += (e.plus || 0) - (e.minus || 0);
                return (
                  <tr key={i} className={e.cancelled ? 'struck' : ''}>
                    <td className="small">{dateIST(e.date)}</td>
                    <td className="small">{e.text}
                      {isBoss && e.kind === 'pay' && !e.cancelled && (cancelId === e.id ? (
                        <span className="inline-cancel">
                          <input placeholder={t('reason')} value={cancelReason} onChange={(ev) => setCancelReason(ev.target.value)} />
                          <button className="btn small danger" disabled={busy || !cancelReason.trim()} onClick={cancelPay}>{t('confirm')}</button>
                        </span>
                      ) : <button className="btn small ghost danger" onClick={() => { setCancelId(e.id); setCancelReason(''); }}>{t('cancelPayment')}</button>)}
                    </td>
                    <td className="num">{e.plus ? money(e.plus) : ''}</td>
                    <td className="num">{e.minus ? '− ' + money(e.minus) : ''}</td>
                    <td className="num bold">{money(run)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    );
  }

  const sq = search.trim().toLowerCase();
  const shown = (rows || []).filter((r) => !sq || r.name.toLowerCase().includes(sq) || (r.phone || '').includes(sq));
  const total = (rows || []).reduce((s, r) => s + Math.max(0, Number(r.balance)), 0);
  const over90 = (rows || []).reduce((s, r) => s + Number(r.due_over_90 || 0), 0);

  return (
    <div>
      <section className="panel">
        <div className="summary two">
          <div><div className="muted small">{t('totalOutstanding')}</div><div className="big-num">{money(total)}</div></div>
          <div><div className="muted small">{t('over90')}</div><div className={'big-num' + (over90 > 0 ? ' bad-text' : '')}>{money(over90)}</div></div>
        </div>
        <input placeholder={t('searchCustomer')} value={search} onChange={(e) => setSearch(e.target.value)} />
        {error && <p className="error">{error}</p>}
      </section>
      <section className="panel">
        {!rows ? <p className="muted">{t('loading')}</p> : shown.length === 0 ? <p className="muted">{t('noCredit')}</p> : (
          <div className="bill-list">
            {shown.map((r) => {
              const over = r.credit_limit != null && Number(r.balance) > Number(r.credit_limit);
              return (
                <button key={r.customer_id} className="bill-row" onClick={() => openRow(r)}>
                  <div className="bill-left">
                    <div className="bold">{r.name}</div>
                    <div className="chips">
                      <span className={typeClass(r.customer_type)}>{typeLabel(r.customer_type)}</span>
                      {Number(r.due_over_90) > 0 && <span className="pending-chip">{t('over90')}: {money(r.due_over_90)}</span>}
                      {over && <span className="pending-chip">{t('alert_CREDIT_OVER_LIMIT')}</span>}
                    </div>
                  </div>
                  <div className="right">
                    <div className={'bold' + (Number(r.balance) > 0 ? ' bad-text' : '')}>{money(r.balance)}</div>
                    <div className="muted small">{t('creditLimit')}: {r.credit_limit != null ? money(r.credit_limit) : t('noLimit')}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
