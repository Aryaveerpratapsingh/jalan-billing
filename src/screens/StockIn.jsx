import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { can } from '../perms.js';
import { qtyText } from '../util.js';
import { isKg, qtyWithUnit } from '../units.js';

// Quantity box: says "kg" for kilo products (the shop counts everything in kg)
function QtyBoxes({ product, kg, onKg, placeholder }) {
  return (
    <label className="qb">{isKg(product) ? 'Kg' : placeholder}
      <input inputMode="decimal" placeholder={isKg(product) ? '0 kg' : '0'} value={kg} required aria-label={placeholder}
             onChange={(e) => onKg(e.target.value.replace(/[^0-9.]/g, ''))} />
    </label>
  );
}

export default function StockIn({ active, profile }) {
  const [stock, setStock] = useState(null);
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [dPid, setDPid] = useState('');
  const [dQty, setDQty] = useState('');
  const [dReason, setDReason] = useState('');
  const [dMsg, setDMsg] = useState('');
  const [dErr, setDErr] = useState('');

  async function load() {
    try { setStock(await api.getStock()); } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) { setMsg(''); load(); } }, [active]);

  async function submit(e) {
    e.preventDefault();
    setError(''); setMsg('');
    if (!productId) { setError(t('selectProduct')); return; }
    setBusy(true);
    try {
      await api.stockIn(Number(productId), Number(qty), note.trim());
      const p = stock.find((s) => s.product_id === Number(productId));
      const added = `${t('stockAdded')}: ${p ? p.name + ' ' + p.pack_size : ''} +${qtyWithUnit(p, qty, qtyText)}`;
      await load();               // show the new stock first...
      setMsg(added);              // ...then the confirmation
      setQty(''); setNote('');
    } catch (err) { setError(errorText(err)); }
    setBusy(false);
  }

  async function damage(e) {
    e.preventDefault();
    setDErr(''); setDMsg('');
    setBusy(true);
    try {
      await api.recordDamage(Number(dPid), Number(dQty), dReason.trim());
      const p = stock.find((x) => x.product_id === Number(dPid));
      await load();
      setDMsg(`${t('damageSaved')}: ${p ? p.name + ' ' + p.pack_size : ''} −${qtyWithUnit(p, dQty, qtyText)}`);
      setDQty(''); setDReason('');
    } catch (err) { setDErr(errorText(err)); }
    setBusy(false);
  }

  if (!stock) return <div className="panel muted">{error || t('loading')}</div>;

  return (
    <div>
      {can(profile, 'stock_in') && <form className="panel" onSubmit={submit}>
        <label>
          {t('product')}
          <select value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">{t('selectProduct')}</option>
            {stock.map((s) => (
              <option key={s.product_id} value={s.product_id}>{s.name} {s.pack_size}</option>
            ))}
          </select>
        </label>
        <div className="field-label">{t('quantityReceived')}</div>
        <QtyBoxes product={stock.find((x) => x.product_id === Number(productId))} kg={qty} onKg={setQty} placeholder={t('quantityReceived')} />
        <label>
          {t('note')}
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Tatisilwai" />
        </label>
        {error && <p className="error">{error}</p>}
        {msg && <div className="success">✔ {msg}</div>}
        <button className="btn primary big" disabled={busy}>{busy ? t('saving') : t('addStock')}</button>
      </form>}

      {can(profile, 'damage') && <form className="panel" onSubmit={damage}>
        <div className="label">⚠️ {t('damagedPacks')}</div>
        <select value={dPid} onChange={(e) => setDPid(e.target.value)}>
          <option value="">{t('selectProduct')}</option>
          {stock.map((x) => <option key={x.product_id} value={x.product_id}>{x.name} {x.pack_size}</option>)}
        </select>
        <QtyBoxes product={stock.find((x) => x.product_id === Number(dPid))} kg={dQty} onKg={setDQty} placeholder={t('qty')} />
        <input placeholder={t('reason')} value={dReason} onChange={(e) => setDReason(e.target.value)} aria-label={t('reason')} />
        {dErr && <p className="error">{dErr}</p>}
        {dMsg && <div className="success">✔ {dMsg}</div>}
        <button className="btn danger" disabled={busy || !dPid || !(Number(dQty) > 0) || !dReason.trim()}>{t('recordDamage')}</button>
      </form>}

      <section className="panel">
        <div className="label">{t('currentStock')}</div>
        <table className="stock-table">
          <tbody>
            {stock.map((s) => (
              <tr key={s.product_id}>
                <td>{s.name} {s.pack_size}</td>
                <td className={'num' + (Number(s.qty) <= 0 ? ' low' : '')}>{qtyWithUnit(s, s.qty, qtyText)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
