import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { can } from '../perms.js';
import { money, todayIST, timeIST } from '../util.js';

// Cash taken out of the galla for the shop: salary / advance, tea, coffee packs, auto fare...
// Each one is saved on the server, and Close Day expects that much LESS cash in the galla.
// Can't be edited or deleted: a wrong one is cancelled with a reason (same day, before Close Day).
export const CATS = ['SALARY', 'TEA', 'SUPPLIES', 'TRANSPORT', 'REPAIR', 'OTHER'];
const ICON = { SALARY: '👷', TEA: '☕', SUPPLIES: '🧴', TRANSPORT: '🛺', REPAIR: '🔧', OTHER: '📝' };

export default function Expenses({ active, profile }) {
  const [rows, setRows] = useState(null);
  const [closed, setClosed] = useState(false);
  const [cat, setCat] = useState('');
  const [amount, setAmount] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [cancelId, setCancelId] = useState(null);
  const [why, setWhy] = useState('');
  const today = todayIST();
  const myId = profile && profile.id;

  async function load() {
    try {
      const [r, c] = await Promise.all([api.listExpenses(today, today), api.getDayClosing(today)]);
      setRows(r); setClosed(!!c);
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) { setMsg(''); setError(''); load(); } }, [active]);

  const needTo = cat === 'SALARY';
  const needNote = cat === 'OTHER';
  const ready = cat && Number(amount) > 0 && (!needTo || paidTo.trim()) && (!needNote || note.trim());

  async function save() {
    setBusy(true); setError(''); setMsg('');
    try {
      const x = await api.addExpense(cat, Number(amount), paidTo.trim(), note.trim());
      setMsg(`${t('expenseSaved')}: ${t('exp_' + cat).split(' / ')[0]} ${money(x.amount)}`);
      setCat(''); setAmount(''); setPaidTo(''); setNote(''); setConfirming(false);
      await load();
    } catch (e) { setError(errorText(e)); setConfirming(false); }
    setBusy(false);
  }
  async function doCancel(id) {
    setBusy(true); setError(''); setMsg('');
    try { await api.cancelExpense(id, why.trim()); setCancelId(null); setWhy(''); await load(); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  if (!rows) return <div className="panel muted">{error || t('loading')}</div>;
  const live = rows.filter((x) => !x.cancelled_at);
  const total = Math.round(live.reduce((s, x) => s + Number(x.amount), 0) * 100) / 100;
  const mayCancel = (x) => !closed && !x.cancelled_at && x.exp_date === today && (x.created_by === myId || can(profile, 'cancel_bill'));

  return (
    <div className="expenses">
      {closed ? <div className="warn-note">🔒 {t('closedAlready')}</div> : (
        <section className="panel">
          <p className="muted small exp-help">{t('expenseHelp')}</p>
          <div className="field-label">{t('expenseFor')}</div>
          <div className="exp-cats">
            {CATS.map((c) => (
              <button key={c} type="button" className={'pay' + (cat === c ? ' on' : '')} aria-pressed={cat === c} data-cat={c}
                      onClick={() => { setCat(c); setConfirming(false); }}>
                <span aria-hidden="true">{ICON[c]}</span> {t('exp_' + c)}
              </button>
            ))}
          </div>
          <label>{t('expAmount')}
            <input inputMode="decimal" className="exp-amount" placeholder="₹ 0" value={amount}
                   onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, '')); setConfirming(false); }} />
          </label>
          <label>{needTo ? t('paidToSalary') : t('paidTo')}
            <input value={paidTo} placeholder={needTo ? '' : t('paidToHint')} onChange={(e) => setPaidTo(e.target.value)} maxLength={80} />
          </label>
          <label>{needNote ? t('expNoteOther') : t('expNote')}
            <input value={note} placeholder={t('expNoteHint')} onChange={(e) => setNote(e.target.value)} maxLength={160} />
          </label>
          {error && <p className="error">{error}</p>}
          {msg && <div className="success">✔ {msg}</div>}
          {!confirming ? (
            <button className="btn primary big" disabled={!ready || busy} onClick={() => setConfirming(true)}>{t('saveExpense')}</button>
          ) : (
            <div className="confirm-box">
              <p><b>{t('exp_' + cat)} · {money(Number(amount))}</b>{paidTo.trim() ? ' · ' + paidTo.trim() : ''}</p>
              <p className="muted small">{t('confirmExpense')}</p>
              <div className="row-btns">
                <button className="btn ghost" onClick={() => setConfirming(false)}>{t('back')}</button>
                <button className="btn primary" disabled={busy} onClick={save}>{busy ? t('saving') : t('confirm')}</button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="panel">
        <div className="label">{t('todaysExpenses')}</div>
        {rows.length === 0 && <div className="muted">{t('noExpenses')}</div>}
        {rows.length > 0 && (
          <table className="stock-table exp-table">
            <tbody>
              {rows.map((x) => (
                <tr key={x.id} className={x.cancelled_at ? 'strike' : ''}>
                  <td>
                    <b>{ICON[x.category]} {t('exp_' + x.category)}</b>
                    {(x.paid_to || x.note) && <div className="small">{[x.paid_to, x.note].filter(Boolean).join(' · ')}</div>}
                    <div className="muted small">{timeIST(x.created_at)} · {x.created_by_name || ''}
                      {x.cancelled_at && <> · {t('expCancelled')}: {x.cancel_reason}</>}</div>
                    {cancelId === x.id && (
                      <div className="exp-cancel">
                        <input autoFocus placeholder={t('cancelExpenseWhy')} value={why} onChange={(e) => setWhy(e.target.value)} aria-label={t('cancelExpenseWhy')} />
                        <div className="row-btns">
                          <button className="btn ghost" onClick={() => { setCancelId(null); setWhy(''); }}>{t('back')}</button>
                          <button className="btn danger" disabled={busy || !why.trim()} onClick={() => doCancel(x.id)}>{t('cancelExpense')}</button>
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="num">
                    {money(x.amount)}
                    {mayCancel(x) && cancelId !== x.id && (
                      <div><button className="btn small ghost exp-cancel-btn" onClick={() => { setCancelId(x.id); setWhy(''); }}>{t('cancelExpense')}</button></div>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="bold"><td>{t('expTotal')}</td><td className="num exp-total">{money(total)}</td></tr>
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
