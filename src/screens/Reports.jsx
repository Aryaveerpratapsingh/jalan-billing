import { openCustomer } from '../open.js';
import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { money, todayIST } from '../util.js';
import { typeLabel } from '../types.js';
import { toCsv, downloadText } from '../offline.js';

const shift = (d, days) => new Date(new Date(d + 'T12:00:00Z').getTime() + days * 864e5).toISOString().slice(0, 10);
const monthStart = (d) => d.slice(0, 8) + '01';
const MODE = { CASH: 'cashLbl', UPI: 'upiLbl', UDHAAR: 'creditLbl' };

// Sales reports for any dates: totals, day by day, products, customers, payment, staff, salesmen
export default function Reports({ active }) {
  const today = todayIST();
  const [from, setFrom] = useState(shift(today, -6));
  const [to, setTo] = useState(today);
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState('byDay');

  async function load(f = from, tt = to) {
    setBusy(true); setError('');
    try { setR(await api.salesReport(f, tt)); } catch (e) { setError(errorText(e)); setR(null); }
    setBusy(false);
  }
  useEffect(() => { if (active) load(); }, [active]);

  const quick = (f, tt) => { setFrom(f); setTo(tt); load(f, tt); };
  const lastMonthEnd = shift(monthStart(today), -1);

  function download() {
    if (!r) return;
    const rows = [
      ...r.by_day.map((x) => ({ section: 'day', name: x.date, bills: x.bills, qty: '', amount: x.total })),
      ...r.by_product.map((x) => ({ section: 'product', name: x.name, bills: '', qty: x.qty, amount: x.amount })),
      ...r.by_customer.map((x) => ({ section: 'customer', name: x.name + ' (' + x.type + ')', bills: x.bills, qty: '', amount: x.total })),
      ...r.by_mode.map((x) => ({ section: 'payment', name: x.mode, bills: x.bills, qty: '', amount: x.total })),
      ...r.by_staff.map((x) => ({ section: 'staff', name: x.name, bills: x.bills, qty: '', amount: x.total })),
    ];
    downloadText(`jalan-sales-${r.from}-to-${r.to}.csv`, toCsv(rows));
  }

  const sections = r ? [
    ['byDay', r.by_day.length, () => (
      <table className="rep-table"><tbody>
        {r.by_day.map((x) => <tr key={x.date}><td>{x.date}</td><td className="num muted">{x.bills}</td><td className="num"><b>{money(x.total)}</b></td></tr>)}
      </tbody></table>)],
    ['byProduct', r.by_product.length, () => (
      <table className="rep-table"><thead><tr><th /><th className="num">{t('qtyLbl')}</th><th className="num">{t('freeLbl')}</th><th className="num">{t('amountLbl')}</th></tr></thead><tbody>
        {r.by_product.map((x) => <tr key={x.name}><td>{x.name}</td><td className="num">{Number(x.qty || 0)}</td><td className="num muted">{Number(x.free || 0) || ''}</td><td className="num"><b>{money(x.amount)}</b></td></tr>)}
      </tbody></table>)],
    ['byCustomer', r.by_customer.length, () => (
      <table className="rep-table"><tbody>
        {r.by_customer.map((x) => <tr key={x.name + x.type} className={x.id ? 'tap' : ''} onClick={() => x.id && openCustomer(x.id)}><td>{x.id ? <span className="linkish">{x.name}</span> : x.name}<div className="muted small">{typeLabel(x.type)}</div></td><td className="num muted">{x.bills}</td><td className="num"><b>{money(x.total)}</b></td></tr>)}
      </tbody></table>)],
    ['byMode', r.by_mode.length, () => (
      <table className="rep-table"><tbody>
        {r.by_mode.map((x) => <tr key={x.mode}><td>{MODE[x.mode] ? t(MODE[x.mode]) : x.mode}</td><td className="num muted">{x.bills}</td><td className="num"><b>{money(x.total)}</b></td></tr>)}
      </tbody></table>)],
    ['byType', r.by_type.length, () => (
      <table className="rep-table"><tbody>
        {r.by_type.map((x) => <tr key={x.type}><td>{typeLabel(x.type)}</td><td className="num muted">{x.bills}</td><td className="num"><b>{money(x.total)}</b></td></tr>)}
      </tbody></table>)],
    ['byStaff', r.by_staff.length, () => (
      <table className="rep-table"><tbody>
        {r.by_staff.map((x) => <tr key={x.name}><td>{x.name}</td><td className="num muted">{x.bills}</td><td className="num"><b>{money(x.total)}</b></td></tr>)}
      </tbody></table>)],
    ['bySalesman', r.salesmen.length, () => (
      <table className="rep-table"><thead><tr><th /><th className="num">{t('tripsLbl')}</th><th className="num">{t('soldLbl')}</th><th className="num">{t('differenceLbl')}</th></tr></thead><tbody>
        {r.salesmen.map((x) => <tr key={x.name}><td>{x.name}</td><td className="num">{x.trips}</td><td className="num">{money(x.sold)}</td>
          <td className={'num ' + (Number(x.difference) < 0 ? 'neg' : '')}>{money(x.difference)}</td></tr>)}
      </tbody></table>)],
  ] : [];

  return (
    <div className="reports">
      <section className="panel">
        <div className="date-range">
          <label>{t('fromDate')}<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>{t('toDate')}<input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} /></label>
          <button className="btn primary" disabled={busy} onClick={() => load()}>{busy ? t('loading') : t('refresh')}</button>
        </div>
        <div className="fam-chips">
          <button className="fam-chip" onClick={() => quick(today, today)}>{t('todayBtn')}</button>
          <button className="fam-chip" onClick={() => quick(shift(today, -6), today)}>{t('thisWeek')}</button>
          <button className="fam-chip" onClick={() => quick(monthStart(today), today)}>{t('thisMonth')}</button>
          <button className="fam-chip" onClick={() => quick(monthStart(lastMonthEnd), lastMonthEnd)}>{t('lastMonth')}</button>
        </div>
      </section>
      {error && <p className="error">{error}</p>}
      {r && (
        <>
          <div className="kpi-grid">
            <div className="kpi big"><div className="kpi-l">{t('totalSales')}</div><div className="kpi-v">{money(r.totals.total)}</div><div className="kpi-note">{r.totals.bills} {t('billsCount')}</div></div>
            <div className="kpi"><div className="kpi-l">{t('avgBill')}</div><div className="kpi-v">{money(r.totals.avg_bill)}</div></div>
            <div className="kpi"><div className="kpi-l">{t('receivedLbl')}</div><div className="kpi-v">{money(r.received)}</div></div>
            <div className="kpi"><div className="kpi-l">{t('discountLbl')}</div><div className="kpi-v">{money(r.totals.discount)}</div></div>
            <div className="kpi"><div className="kpi-l">{t('returnsLbl')}</div><div className="kpi-v">{money(r.returns)}</div></div>
            <div className="kpi"><div className="kpi-l">{t('cancelledLbl')}</div><div className={'kpi-v' + (r.cancelled ? ' warn' : '')}>{r.cancelled}</div></div>
          </div>
          {r.totals.bills === 0 && <div className="panel muted">{t('noSales')}</div>}
          {sections.filter(([, n]) => n > 0).map(([k, n, body]) => (
            <section key={k} className="panel rep-section">
              <button className="rep-head" onClick={() => setOpen(open === k ? null : k)}>
                <span>{t(k)}</span><span className="muted small">{n}</span><span>{open === k ? '▲' : '▼'}</span>
              </button>
              {open === k && body()}
            </section>
          ))}
          {r.totals.bills > 0 && <button className="btn" onClick={download}>⬇ {t('downloadCsv')}</button>}
        </>
      )}
    </div>
  );
}
