import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { activeTypes, typeLabel } from '../../types.js';
import { pctText } from '../../gst.js';

const UNITS = [['pcs', 'Pack / piece'], ['bag', 'Bag'], ['kg', 'Kg (loose, by weight)']];
const gstIn = (v) => v.replace(/[^0-9.]/g, '').slice(0, 5);

const CATS = ['besan', 'sattu', 'lalghora', 'flour', 'mix', 'other'];

// Owner / CMA: products (carton size, category, barcode) and the rate grid
export default function Products({ active }) {
  const [products, setProducts] = useState(null);
  const [rates, setRates] = useState({});      // "pid|type" -> rate in the database
  const [edits, setEdits] = useState({});      // "pid|type" -> typed value
  const [row, setRow] = useState(null);        // product being edited
  const [add, setAdd] = useState({ name: '', pack_size: '', unit: 'pcs', category: 'other', pack_per_carton: '', gst_rate: '', hsn_code: '' });
  const [changes, setChanges] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setError('');
    try {
      await api.listCustomerTypes();
      const [p, pr, ch] = await Promise.all([api.listProducts(), api.allPrices(), api.productChanges ? api.productChanges(20).catch(() => []) : []]);
      setProducts(p); setChanges(ch || []);
      const m = {};
      pr.forEach((x) => { m[x.product_id + '|' + x.customer_type] = Number(x.rate); });
      setRates(m);
      setEdits({});
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) load(); }, [active]);

  async function run(fn, ok) {
    setBusy(true); setError(''); setMsg('');
    try { await fn(); await load(); setMsg(ok); return true; } catch (e) { setError(errorText(e)); return false; } finally { setBusy(false); }
  }

  if (!products) return <div className="panel muted">{error || t('loading')}</div>;
  const types = activeTypes();
  const changed = Object.entries(edits).filter(([k, v]) => v !== '' && Number(v) > 0 && Number(v) !== rates[k]);

  return (
    <div>
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}
      <section className="panel">
        <h2>{t('rate')}</h2>
        <p className="muted small">{t('ratesNote')}</p>
        <div className="table-scroll">
          <table className="stock-table rate-grid">
            <thead><tr><th>{t('product')}</th>{types.map((x) => <th key={x.code}>{typeLabel(x.code)}</th>)}</tr></thead>
            <tbody>
              {products.filter((p) => p.active).map((p) => (
                <tr key={p.id}>
                  <td>{p.name} <b>{p.pack_size}</b></td>
                  {types.map((x) => {
                    const k = p.id + '|' + x.code;
                    const v = k in edits ? edits[k] : (rates[k] != null ? String(rates[k]) : '');
                    return (
                      <td key={x.code}>
                        <input className={'rate-in' + (k in edits && Number(edits[k]) !== rates[k] ? ' dirty' : '')} inputMode="decimal"
                               placeholder={t('noRate')} value={v} onChange={(e) => setEdits({ ...edits, [k]: e.target.value.replace(/[^0-9.]/g, '') })} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="btn primary" disabled={busy || changed.length === 0}
                onClick={() => run(async () => { for (const [k, v] of changed) { const [pid, type] = k.split('|'); await api.setRate(Number(pid), type, Number(v)); } }, t('ratesSaved'))}>
          {t('saveRates')} {changed.length > 0 ? `(${changed.length})` : ''}
        </button>
      </section>

      <section className="panel">
        <h2>{t('productsRates')}</h2>
        {row ? (
          <div className="medit">
            <label>{t('productName')}<input value={row.name} onChange={(e) => setRow({ ...row, name: e.target.value })} /></label>
            <label>{t('packSize')}<input value={row.pack_size} onChange={(e) => setRow({ ...row, pack_size: e.target.value })} /></label>
            <label>{t('category')}
              <select value={row.category || 'other'} onChange={(e) => setRow({ ...row, category: e.target.value })}>
                {CATS.map((c) => <option key={c} value={c}>{t('fam_' + c)}</option>)}
              </select>
            </label>
            <label>Sold as
              <select value={row.unit || 'pcs'} onChange={(e) => setRow({ ...row, unit: e.target.value })}>
                {UNITS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label>{t('gstPct')}<input inputMode="decimal" placeholder="e.g. 5" value={row.gst_rate == null ? '' : String(row.gst_rate)} onChange={(e) => setRow({ ...row, gst_rate: gstIn(e.target.value) })} /></label>
            <label>{t('hsnCode')}<input inputMode="numeric" value={row.hsn_code || ''} onChange={(e) => setRow({ ...row, hsn_code: e.target.value.replace(/[^0-9]/g, '').slice(0, 8) })} /></label>
            <label>{t('cartonSize')}<input inputMode="numeric" value={row.pack_per_carton || ''} onChange={(e) => setRow({ ...row, pack_per_carton: e.target.value.replace(/[^0-9]/g, '') })} /></label>
            <label>{t('barcode')}<input value={row.barcode || ''} onChange={(e) => setRow({ ...row, barcode: e.target.value.trim() })} /></label>
            <label className="check"><input type="checkbox" checked={row.active} onChange={(e) => setRow({ ...row, active: e.target.checked })} /> {t('activeLabel')}</label>
            <div className="row-btns">
              <button className="btn ghost" onClick={() => setRow(null)}>{t('cancel')}</button>
              <button className="btn primary" disabled={busy || !row.name.trim() || !row.pack_size.trim() || (row.gst_rate !== '' && row.gst_rate != null && Number(row.gst_rate) > 28)}
                      onClick={async () => {
                        const ok = await run(() => api.updateProduct(row.id, {
                          name: row.name.trim(), pack_size: row.pack_size.trim(), category: row.category || null, active: row.active,
                          pack_per_carton: Number(row.pack_per_carton) > 1 ? Number(row.pack_per_carton) : null, barcode: row.barcode || null,
                          unit: row.unit || 'pcs', gst_rate: row.gst_rate === '' || row.gst_rate == null ? null : Number(row.gst_rate), hsn_code: row.hsn_code || null,
                        }), t('saved'));
                        if (ok) setRow(null);
                      }}>{t('save')}</button>
            </div>
          </div>
        ) : (
          <div className="bill-list">
            {products.map((p) => (
              <button key={p.id} className={'bill-row' + (p.active ? '' : ' cancelled')} onClick={() => { setMsg(''); setRow({ ...p }); }}>
                <div className="bill-left"><div className="bold">{p.name} {p.pack_size}</div>
                  <div className="muted small">{t('fam_' + (p.category || 'other'))} · {p.unit === 'kg' ? 'by kg' : p.unit === 'bag' ? 'bag' : 'pack'} · GST {p.gst_rate == null ? 'not set' : pctText(p.gst_rate)}{p.hsn_code ? ` · HSN ${p.hsn_code}` : ''}{p.pack_per_carton ? ` · ${t('carton')} ${p.pack_per_carton}` : ''}{p.barcode ? ` · ${p.barcode}` : ''}</div>
                </div>
                <div className="right muted small">{t('edit')}</div>
              </button>
            ))}
          </div>
        )}
        <div className="madd">
          <div className="label">{t('addProduct')}</div>
          <div className="madd-grid">
            <input placeholder={t('productName')} value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
            <input placeholder={t('packSize')} value={add.pack_size} onChange={(e) => setAdd({ ...add, pack_size: e.target.value })} />
            <select value={add.category} onChange={(e) => setAdd({ ...add, category: e.target.value })}>
              {CATS.map((c) => <option key={c} value={c}>{t('fam_' + c)}</option>)}
            </select>
            <input inputMode="numeric" placeholder={t('cartonSize')} value={add.pack_per_carton} onChange={(e) => setAdd({ ...add, pack_per_carton: e.target.value.replace(/[^0-9]/g, '') })} />
            <select value={add.unit} onChange={(e) => setAdd({ ...add, unit: e.target.value })} aria-label="Sold as">
              {UNITS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <input inputMode="decimal" placeholder={t('gstPct')} value={add.gst_rate} onChange={(e) => setAdd({ ...add, gst_rate: gstIn(e.target.value) })} />
            <input inputMode="numeric" placeholder={t('hsnCode')} value={add.hsn_code} onChange={(e) => setAdd({ ...add, hsn_code: e.target.value.replace(/[^0-9]/g, '').slice(0, 8) })} />
          </div>
          <button className="btn primary" disabled={busy || !add.name.trim() || !add.pack_size.trim()}
                  onClick={async () => {
                    const ok = await run(() => api.addProduct({
                      name: add.name.trim(), pack_size: add.pack_size.trim(), unit: add.unit, category: add.category,
                      pack_per_carton: Number(add.pack_per_carton) > 1 ? Number(add.pack_per_carton) : null,
                      gst_rate: add.gst_rate === '' ? null : Number(add.gst_rate), hsn_code: add.hsn_code || null,
                    }), t('saved') + ': ' + add.name.trim());
                    if (ok) setAdd({ name: '', pack_size: '', unit: 'pcs', category: 'other', pack_per_carton: '', gst_rate: '', hsn_code: '' });
                  }}>{t('addProduct')}</button>
        </div>
      </section>

      {changes.length > 0 && (
        <section className="panel">
          <h2>{t('productChangesLbl')}</h2>
          {changes.map((c) => {
            const p = products.find((x) => x.id === c.product_id);
            return (
              <div key={c.id} className="change-row">
                <div><b>{p ? `${p.name} ${p.pack_size}` : '#' + c.product_id}</b> · {c.field}: {c.old_value || '—'} → <b>{c.new_value || '—'}</b></div>
                <div className="muted small">{c.by_name || ''} · {new Date(c.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}</div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
