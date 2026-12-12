import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { can } from '../perms.js';
import { qtyText } from '../util.js';
import { isKg, qtyWithUnit } from '../units.js';
import Sheet from '../Sheet.jsx';
import { haptic } from '../feel.jsx';

// Owner / CMA: fix a wrong stock figure. Type the REAL stock; the server records the difference
// as a correction (never deletes anything), with a reason from the list.
const REASONS = [['WRONG_ENTRY', 'Wrong entry earlier'], ['WEIGHT_ERROR', 'Weight error'], ['SHELF_COUNT', 'Shelf count different'], ['LOST', 'Spilled / lost'], ['OTHER', 'Other']];
function CorrectSheet({ item, onClose, onDone }) {
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const now = Number(item.qty);
  const kg = isKg(item);
  const unit = kg ? ' kg' : '';
  const diff = qty === '' ? null : Math.round((Number(qty) - now) * 1000) / 1000;
  const ok = qty !== '' && !Number.isNaN(Number(qty)) && diff !== 0 && reason && (reason !== 'OTHER' || note.trim());
  async function save() {
    setBusy(true); setError('');
    try { await api.correctStock(item.product_id, Number(qty), reason, note.trim()); haptic(12); onDone(`${item.name} ${item.pack_size}: ${now}${unit} → ${Number(qty)}${unit}`); }
    catch (e) { setError(errorText(e)); }
    setBusy(false);
  }
  return (
    <Sheet title={'Correct stock · ' + item.name + ' ' + item.pack_size} onClose={onClose}
           footer={<button className="btn primary big wide correct-save" disabled={!ok || busy} onClick={save}>{busy ? 'Saving…' : 'Save correction'}</button>}>
      <div className="correct-now">Stock in the app now: <b>{now.toLocaleString('en-IN')}{unit}</b></div>
      <label>Correct stock{kg ? ' (kg)' : ''}
        <input className="correct-qty" inputMode="decimal" autoFocus placeholder={String(now)} value={qty}
               onChange={(e) => setQty(e.target.value.replace(/[^0-9.]/g, ''))} />
      </label>
      {diff !== null && diff !== 0 && (
        <div className={'correct-diff ' + (diff < 0 ? 'neg' : 'pos')}>{diff > 0 ? '+' : ''}{diff.toLocaleString('en-IN')}{unit} will be {diff > 0 ? 'added' : 'taken off'}</div>
      )}
      {diff === 0 && <div className="muted small">That's the same as now.</div>}
      <div className="field-label">Why is it being changed?</div>
      <div className="chips correct-reasons">
        {REASONS.map(([k, l]) => <button key={k} type="button" className={'chip' + (reason === k ? ' on' : '')} aria-pressed={reason === k} data-reason={k} onClick={() => { haptic(); setReason(k); }}>{l}</button>)}
      </div>
      <label>{reason === 'OTHER' ? 'Note (needed)' : 'Note (optional)'}
        <input className="correct-note" value={note} maxLength={160} placeholder="e.g. typed 1300, should be 1000" onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className="muted small">Nothing is deleted: the old entry and this correction both stay in the stock history and Activity, and owners get a phone alert.</p>
      {error && <p className="error">{error}</p>}
    </Sheet>
  );
}

// Quantity box: says "kg" for kilo products (the shop counts everything in kg)
function QtyBoxes({ product, kg, onKg, placeholder }) {
  return (
    <label className="qb">{placeholder}{product ? (isKg(product) ? ' (kg)' : ' (packs)') : ''}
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
  const [fixing, setFixing] = useState(null);
  const [fixMsg, setFixMsg] = useState('');
  const canFix = can(profile, 'stock_adjust');
  const [lowLevel, setLowLevel] = useState(10);
  useEffect(() => { api.getSettings().then((x) => { if (x && x.low_stock_level != null) setLowLevel(Number(x.low_stock_level)); }).catch(() => {}); }, []);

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
    <div className="stock-screen">
      <div className="stock-forms">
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
        <label>{t('product')}
          <select value={dPid} onChange={(e) => setDPid(e.target.value)}>
            <option value="">{t('selectProduct')}</option>
            {stock.map((x) => <option key={x.product_id} value={x.product_id}>{x.name} {x.pack_size}</option>)}
          </select>
        </label>
        <QtyBoxes product={stock.find((x) => x.product_id === Number(dPid))} kg={dQty} onKg={setDQty} placeholder={t('qty')} />
        <input placeholder={t('reason')} value={dReason} onChange={(e) => setDReason(e.target.value)} aria-label={t('reason')} />
        {dErr && <p className="error">{dErr}</p>}
        {dMsg && <div className="success">✔ {dMsg}</div>}
        <button className="btn danger" disabled={busy || !dPid || !(Number(dQty) > 0) || !dReason.trim()}>{t('recordDamage')}</button>
      </form>}
      </div>

      <section className="panel">
        <div className="label">{t('currentStock')}</div>
        {canFix && <div className="muted small">Wrong figure? Tap ✎ to correct it.</div>}
        {fixMsg && <div className="success">✔ Stock corrected: {fixMsg}</div>}
        <table className="stock-table">
          <tbody>
            {stock.map((s) => (
              <tr key={s.product_id}>
                <td>{s.name} {s.pack_size}</td>
                <td className={'num stock-q' + (Number(s.qty) <= 0 ? ' low' : Number(s.qty) <= lowLevel ? ' warn' : '')}>{qtyWithUnit(s, s.qty, qtyText)}
                  {canFix && <button className="btn small ghost stock-fix" aria-label={'Correct stock of ' + s.name + ' ' + s.pack_size}
                                     onClick={() => { setFixMsg(''); setFixing(s); }}>✎</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {fixing && <CorrectSheet item={fixing} onClose={() => setFixing(null)} onDone={async (m) => { setFixing(null); await load(); setFixMsg(m); }} />}
      </section>
    </div>
  );
}
