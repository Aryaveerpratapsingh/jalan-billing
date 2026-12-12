import { useEffect, useState } from 'react';
import * as api from '@api';
import Sheet from '../../Sheet.jsx';
import { Skeleton, Empty } from '../../feel.jsx';
import { errorText } from '../../i18n.js';
import { money } from '../../util.js';
import { openBill, openCustomer } from '../../open.js';

export const KIND = {
  BILL: ['Bill', 'k-bill'], CANCEL: ['Cancelled', 'k-bad'], PAYMENT: ['Payment', 'k-good'], RETURN: ['Return', 'k-warn'],
  DAMAGE: ['Damage', 'k-bad'], STOCK_IN: ['Stock in', 'k-info'], HISAB: ['Hisab', 'k-info'], DAY_CLOSE: ['Day close', 'k-info'],
  ACCOUNT: ['Account', 'k-muted'], PROBLEM: ['Problem', 'k-warn'],
  CORRECTION: ['Stock corrected', 'k-warn'], EXPENSE: ['Expense', 'k-warn'], EXPENSE_CANCEL: ['Expense cancelled', 'k-muted'],
  RATE: ['Rate set', 'k-info'], PRODUCT: ['Product changed', 'k-muted'], CHECKIN: ['Opened app', 'k-good'],
};
const when = (at) => {
  const d = new Date(at); const mins = Math.round((Date.now() - d) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + ' min ago';
  if (mins < 24 * 60 && d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
};
const NO_RUPEE = new Set(['STOCK_IN', 'DAMAGE', 'CORRECTION']);
const qtyTxt = (x) => {
  const n = Number(x.amount); const signed = x.kind === 'CORRECTION' ? (n > 0 ? '+' : '') + n.toLocaleString('en-IN') : '×' + Math.abs(n).toLocaleString('en-IN');
  return x.unit === 'kg' ? signed.replace('×', '') + ' kg' : signed;
};

export function ActivityRow({ x }) {
  const [label, cls] = KIND[x.kind] || [x.kind, 'k-muted'];
  const go = x.ref && (['BILL', 'CANCEL', 'RETURN'].includes(x.kind) ? () => openBill(x.ref) : x.kind === 'PAYMENT' ? () => openCustomer(x.ref) : null);
  return (
    <button className="act-row" onClick={go || undefined} disabled={!go}>
      <span className={'act-dot ' + cls} />
      <span className="act-main">
        <span className="act-top"><span className={'act-kind ' + cls}>{label}</span><span className="act-title">{x.title}</span></span>
        <span className="act-detail">{x.detail}{x.actor ? ' · ' + x.actor : ''}</span>
      </span>
      <span className="act-right">
        {x.amount != null && <b className={x.kind === 'CANCEL' ? 'strike' : ''}>{NO_RUPEE.has(x.kind) ? qtyTxt(x) : money(x.amount)}</b>}
        <span className="act-when">{when(x.at)}</span>
      </span>
    </button>
  );
}

// Everything that happened, newest first
export default function ActivitySheet({ onClose }) {
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load(before) {
    setBusy(true);
    try {
      const r = await api.activityFeed(30, before);
      setRows((old) => (before ? [...(old || []), ...r] : r)); setMore(r.length === 30);
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }
  useEffect(() => { load(); }, []);
  return (
    <Sheet title="Activity" onClose={onClose} tall>
      {error && <p className="error">{error}</p>}
      {!rows && !error && <Skeleton lines={5} />}
      {rows && rows.length === 0 && <Empty icon="pulse" title="Nothing yet" text="Bills, payments and changes will show here." />}
      {rows && rows.length > 0 && <div className="act-list">{rows.map((x, i) => <ActivityRow key={x.kind + x.at + i} x={x} />)}</div>}
      {rows && more && <button className="btn wide" disabled={busy} onClick={() => load(rows[rows.length - 1].at)}>{busy ? 'Loading…' : 'Load more'}</button>}
    </Sheet>
  );
}
