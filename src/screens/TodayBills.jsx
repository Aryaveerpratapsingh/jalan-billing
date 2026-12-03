import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText, customerLabel } from '../i18n.js';
import { can } from '../perms.js';
import { money, timeIST, todayIST, printBill } from '../util.js';
import Receipt from './Receipt.jsx';
import ReturnBox from './ReturnBox.jsx';
import { typeLabel, typeClass } from '../types.js';

// Every bill lives in one register. Counter staff see today;
// owner and CMA can pick any date. Search by name or bill number.
export default function TodayBills({ active, profile }) {
  const today = todayIST();
  const isBoss = can(profile, 'customers') || can(profile, 'cancel_bill') || can(profile, 'returns');
  const [date, setDate] = useState(today);
  const [search, setSearch] = useState('');
  const [bills, setBills] = useState(null);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);       // { bill, items }
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [printNote, setPrintNote] = useState(false);

  async function load(d = date) {
    setError('');
    try {
      const [b, cat] = await Promise.all([api.listBillsForDate(d), api.loadCatalog()]);
      setBills(b);
      setProducts(cat.products);
      return b;
    } catch (e) { setError(errorText(e)); return null; }
  }
  useEffect(() => { if (active) { setOpen(null); setMsg(''); load(); } }, [active]);

  function changeDate(d) {
    if (!d) return;
    setDate(d); setOpen(null); setMsg(''); setBills(null);
    load(d);
  }

  const productName = (pid) => {
    const p = products.find((x) => x.id === pid);
    return p ? `${p.name} ${p.pack_size}` : '#' + pid;
  };

  async function openBill(b) {
    setReason(''); setMsg(''); setError(''); setPrintNote(false);
    try { setOpen({ bill: b, items: await api.getBillItems(b.id) }); }
    catch (e) { setError(errorText(e)); }
  }

  async function doCancel() {
    setBusy(true); setError('');
    try {
      await api.cancelBill(open.bill.id, reason);
      setMsg(t('billCancelled') + ': ' + open.bill.bill_no);
      setOpen(null);
      await load();
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  async function doApprove() {
    setBusy(true); setError('');
    try {
      await api.approveCustomer(open.bill.customer_id);
      const fresh = await load();
      const b = fresh && fresh.find((x) => x.id === open.bill.id);
      if (b) setOpen({ ...open, bill: b });
      setMsg(t('customerApproved') + ': ' + open.bill.customer_name);
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  if (open) {
    const b = open.bill;
    return (
      <div className="panel">
        <button className="btn small ghost no-print" onClick={() => setOpen(null)}>← {t('back')}</button>
        {msg && <div className="success no-print">✔ {msg}</div>}
        <Receipt bill={b} items={open.items} productName={productName} />
        {b.discount > 0 && b.discount_reason && (
          <p className="muted no-print">{t('discount')}: {b.discount_reason}</p>
        )}
        {b.status === 'CANCELLED' && b.cancel_reason && (
          <p className="muted no-print">{t('reason')}: {b.cancel_reason}</p>
        )}
        <div className="row-btns no-print">
          <button className="btn" onClick={() => printBill(api.isDemo, () => setPrintNote(true))}>{t('print')}</button>
          {can(profile, 'customers') && b.customer_approved === false && (
            <button className="btn primary" disabled={busy} onClick={doApprove}>{t('approveCustomer')}</button>
          )}
        </div>
        {printNote && <p className="muted small no-print">{t('printDemo')}</p>}
        <ReturnBox bill={b} items={open.items} productName={productName} isBoss={can(profile, 'returns')} />
        {can(profile, 'cancel_bill') && b.status === 'ACTIVE' && (
          <div className="cancel-box no-print">
            <div className="label">{t('cancelBill')}</div>
            <input placeholder={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
            <button className="btn danger" disabled={busy || !reason.trim()} onClick={doCancel}>{t('confirmCancel')}</button>
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  const sq = search.trim().toLowerCase();
  const shown = (bills || []).filter((b) => !sq
    || b.bill_no.toLowerCase().includes(sq)
    || customerLabel(b.customer_name).toLowerCase().includes(sq)
    || (b.billed_by_name || '').toLowerCase().includes(sq));
  const activeBills = (bills || []).filter((b) => b.status === 'ACTIVE');
  const sum = (m) => activeBills.filter((b) => b.payment_mode === m).reduce((s, b) => s + Number(b.total), 0);
  const discTotal = activeBills.reduce((s, b) => s + Number(b.discount || 0), 0);

  return (
    <div>
      {msg && <div className="success">✔ {msg}</div>}
      <section className="panel">
        <div className="bills-filter">
          {isBoss ? (
            <label className="date-pick">
              {t('date')}
              <input type="date" value={date} max={today} onChange={(e) => changeDate(e.target.value)} />
            </label>
          ) : (
            <div className="label">{t('todaysBills')}</div>
          )}
          <input className="bill-search" placeholder={t('searchBills')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {error ? <p className="error">{error}</p> : !bills ? <p className="muted">{t('loading')}</p> : (
          <div className="summary">
            <div><div className="muted small">{t('bills')}</div><div className="big-num">{activeBills.length}</div></div>
            <div><div className="muted small">{t('cashTotal')}</div><div className="big-num">{money(sum('CASH'))}</div></div>
            <div><div className="muted small">{t('upiTotal')}</div><div className="big-num">{money(sum('UPI'))}</div></div>
            <div><div className="muted small">{t('creditTotal')}</div><div className="big-num">{money(sum('UDHAAR'))}</div></div>
            <div><div className="muted small">{t('discount')}</div><div className="big-num">{money(discTotal)}</div></div>
          </div>
        )}
        <button className="btn small ghost" onClick={() => load()}>{t('refresh')}</button>
      </section>
      {bills && (
        <section className="panel">
          {shown.length === 0 ? <p className="muted">{date === today ? t('noBillsToday') : t('noBillsOnDate')}</p> : (
            <div className="bill-list">
              {shown.map((b) => (
                <button key={b.id} className={'bill-row' + (b.status === 'CANCELLED' ? ' cancelled' : '')} onClick={() => openBill(b)}>
                  <div className="bill-left">
                    <div className="bold">{b.bill_no}</div>
                    <div className="muted small">🕒 {timeIST(b.offline_at || b.bill_time)} · {customerLabel(b.customer_name)}{b.offline_at ? ' · 📴' : ''}</div>
                    {b.billed_by_name && <div className="muted small">{t('billedBy')}: {b.billed_by_name}</div>}
                    <div className="chips">
                      <span className={typeClass(b.customer_type)}>{typeLabel(b.customer_type)}</span>
                      {b.customer_approved === false && <span className="pending-chip">{t('pendingApproval')}</span>}
                    </div>
                  </div>
                  <div className="right">
                    <div className="bold">{money(b.total)}</div>
                    <div className="muted small">{b.status === 'CANCELLED' ? t('CANCELLED') : t(b.payment_mode)}</div>
                    {Number(b.discount) > 0 && <div className="muted small">{t('discount')} {money(b.discount)}</div>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
