import { useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { todayIST, dateIST } from '../../util.js';
import { toCsv, downloadText, journalCsv } from '../../offline.js';

const KEY = 'jfm_lastbackup_v1';
const lastBackup = () => { try { return window.localStorage.getItem(KEY); } catch (e) { return null; } };
const firstOfMonth = () => todayIST().slice(0, 8) + '01';

// Owner / CMA: download every bill, payment and return as Excel-ready CSV files
export default function Backup() {
  const [from, setFrom] = useState(firstOfMonth());
  const [to, setTo] = useState(todayIST());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [last, setLast] = useState(lastBackup());

  async function download() {
    setBusy(true); setError(''); setMsg('');
    try {
      const [d, products] = await Promise.all([api.exportData(from, to), api.listProducts()]);
      const pname = (id) => { const p = products.find((x) => x.id === id); return p ? `${p.name} ${p.pack_size}` : '#' + id; };
      const billRows = [['Bill no', 'Date', 'Time', 'Made offline at', 'Customer', 'Type', 'Payment', 'Status', 'Subtotal', 'Discount', 'Discount reason', 'Total', 'Billed by', 'Cancel reason', 'Product', 'Qty', 'Rate', 'Amount', 'Free']];
      d.bills.forEach((b) => (b.bill_items.length ? b.bill_items : [{}]).forEach((i) => billRows.push([
        b.bill_no, b.bill_date, b.bill_time, b.offline_at || '', b.customer_name, b.customer_type, b.payment_mode, b.status,
        b.subtotal, b.discount, b.discount_reason || '', b.total, b.billed_by_name || '', b.cancel_reason || '',
        i.product_id ? pname(i.product_id) : '', i.qty, i.rate, i.amount, i.is_free ? 'yes' : '',
      ])));
      const payRows = [['Date', 'Customer', 'Amount', 'Mode', 'Note', 'Cancelled reason']];
      d.payments.forEach((p) => {
        const c = Array.isArray(p.payment_cancellations) ? p.payment_cancellations[0] : p.payment_cancellations;
        payRows.push([p.pay_date, p.customers ? p.customers.name : '', p.amount, p.mode, p.note || '', c ? c.reason : '']);
      });
      const retRows = [['Date', 'Bill no', 'Product', 'Qty', 'Refund', 'Refund by', 'Back in stock', 'Reason']];
      d.returns.forEach((r) => retRows.push([r.return_date, r.bills ? r.bills.bill_no : '', pname(r.product_id), r.qty, r.amount, r.refund_mode, r.restocked ? 'yes' : 'no', r.reason]));
      downloadText(`jalan-bills-${from}-to-${to}.csv`, toCsv(billRows));
      setTimeout(() => downloadText(`jalan-payments-${from}-to-${to}.csv`, toCsv(payRows)), 400);
      setTimeout(() => downloadText(`jalan-returns-${from}-to-${to}.csv`, toCsv(retRows)), 800);
      const now = new Date().toISOString();
      try { window.localStorage.setItem(KEY, now); } catch (e) { /* ignore */ }
      setLast(now);
      setMsg(`${t('backupDone')}: ${d.bills.length} ${t('billsCount')}`);
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  return (
    <section className="panel">
      <h2>{t('backupTab')}</h2>
      <ul className="tips">
        <li>{t('backupNote1')}</li>
        <li>{t('backupNote2')}</li>
      </ul>
      <div className="madd-grid">
        <label>{t('fromDate')}<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>{t('toDate')}<input type="date" value={to} max={todayIST()} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <button className="btn primary big" disabled={busy || !from || !to} onClick={download}>⬇️ {t('downloadBackup')}</button>
      <button className="btn" onClick={() => downloadText(`jalan-bills-this-machine-${todayIST()}.csv`, journalCsv())}>⬇️ {t('downloadDeviceBills')}</button>
      <div className="muted small">{t('lastBackup')}: {last ? dateIST(last) : t('never')}</div>
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
