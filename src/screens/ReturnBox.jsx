import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { money, qtyText } from '../util.js';

// Owner / CMA: take back some packs from a saved bill (refund in cash, UPI, or as a credit note)
export default function ReturnBox({ bill, items, productName, isBoss, onDone }) {
  const [returns, setReturns] = useState([]);
  const [qty, setQty] = useState({});
  const [mode, setMode] = useState('CASH');
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    try { setReturns(await api.getBillReturns(bill.id)); } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { load(); }, [bill.id]);

  const paid = items.filter((i) => !i.is_free);
  const back = (pid) => returns.filter((r) => r.product_id === pid).reduce((s, r) => s + Number(r.qty), 0);
  const chosen = paid.map((i) => ({ product_id: i.product_id, qty: Number(qty[i.product_id] || 0) })).filter((x) => x.qty > 0);

  async function submit() {
    setBusy(true); setError(''); setMsg('');
    try {
      await api.returnItems(bill.id, chosen, reason.trim(), mode, restock);
      setQty({}); setReason('');
      setMsg(t('itemsReturned'));
      await load();
      if (onDone) onDone();
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  return (
    <div className="return-box no-print">
      {returns.length > 0 && (
        <div>
          <div className="label">{t('returnsDone')}</div>
          {returns.map((r, i) => (
            <div key={i} className="muted small">
              {productName(r.product_id)} × {qtyText(r.qty)} · {t('refund')} {money(r.amount)} ({t(r.refund_mode === 'CREDIT' ? 'creditNote' : r.refund_mode)}) · {r.reason}
            </div>
          ))}
        </div>
      )}
      {isBoss && bill.status === 'ACTIVE' && !bill.provisional && (
        <>
          <div className="label">{t('returnItems')}</div>
          {paid.map((i) => {
            const left = Number(i.qty) - back(i.product_id);
            return (
              <div key={i.product_id} className="return-row">
                <span>{productName(i.product_id)} <span className="muted small">(max {qtyText(left)})</span></span>
                <input className="qty" inputMode="decimal" placeholder="0" disabled={left <= 0} value={qty[i.product_id] || ''}
                       onChange={(e) => setQty({ ...qty, [i.product_id]: e.target.value.replace(/[^0-9.]/g, '') })} />
              </div>
            );
          })}
          <label>{t('refundBy')}
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="CASH">{t('CASH')}</option>
              <option value="UPI">{t('UPI')}</option>
              <option value="CREDIT">{t('CREDIT')}</option>
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} /> {t('goodCondition')}</label>
          <input placeholder={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn danger" disabled={busy || !chosen.length || !reason.trim()} onClick={submit}>{t('returnItems')}</button>
        </>
      )}
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
