import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { qtyText, dateIST } from '../../util.js';
import { activeTypes, typeLabel } from '../../types.js';

// Owner / CMA: "buy X get Y free" schemes, applied automatically on every bill
export default function Schemes({ active }) {
  const [list, setList] = useState(null);
  const [products, setProducts] = useState([]);
  const blank = { name: '', product_id: '', customer_type: '', buy_qty: '', free_product_id: '', free_qty: '', valid_to: '' };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setError('');
    try {
      await api.listCustomerTypes();
      const [s, p] = await Promise.all([api.listSchemes(), api.listProducts()]);
      setList(s); setProducts(p.filter((x) => x.active));
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) load(); }, [active]);
  const pname = (id) => { const p = products.find((x) => x.id === Number(id)); return p ? `${p.name} ${p.pack_size}` : '#' + id; };

  async function run(fn, ok) {
    setBusy(true); setError(''); setMsg('');
    try { await fn(); await load(); setMsg(ok); return true; } catch (e) { setError(errorText(e)); return false; } finally { setBusy(false); }
  }

  if (!list) return <div className="panel muted">{error || t('loading')}</div>;
  const ok = f.name.trim() && f.product_id && Number(f.buy_qty) > 0 && Number(f.free_qty) > 0;

  return (
    <div>
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}
      <section className="panel">
        <h2>{t('schemes')}</h2>
        {list.length === 0 && <p className="muted">—</p>}
        {list.map((s) => (
          <div key={s.id} className={'mrow' + (s.active ? '' : ' off')}>
            <div>
              <div className="bold">{s.name}</div>
              <div className="muted small">
                {t('buyQty')} {qtyText(s.buy_qty)} × {pname(s.product_id)} → {qtyText(s.free_qty)} × {s.free_product_id ? pname(s.free_product_id) : t('sameProduct')} {t('free')}
                {' · '}{s.customer_type ? typeLabel(s.customer_type) : t('allTypes')}
                {' · '}{dateIST(s.valid_from)}{s.valid_to ? ` → ${dateIST(s.valid_to)}` : ''}
              </div>
            </div>
            <button className={'btn small' + (s.active ? ' ghost danger' : '')} disabled={busy}
                    onClick={() => run(() => api.updateScheme(s.id, { active: !s.active }), t('saved'))}>
              {s.active ? t('activeOff') : t('activeOn')}
            </button>
          </div>
        ))}
        <div className="madd">
          <div className="label">{t('addScheme')}</div>
          <input placeholder={t('schemeName') + ' (e.g. Besan 1 kg: 10 + 1)'} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <div className="madd-grid">
            <select value={f.product_id} onChange={(e) => setF({ ...f, product_id: e.target.value })}>
              <option value="">{t('selectProduct')}</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} {p.pack_size}</option>)}
            </select>
            <input inputMode="decimal" placeholder={t('buyQty')} value={f.buy_qty} onChange={(e) => setF({ ...f, buy_qty: e.target.value.replace(/[^0-9.]/g, '') })} />
            <select value={f.free_product_id} onChange={(e) => setF({ ...f, free_product_id: e.target.value })}>
              <option value="">{t('freeProduct')}: {t('sameProduct')}</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} {p.pack_size}</option>)}
            </select>
            <input inputMode="decimal" placeholder={t('freeQty')} value={f.free_qty} onChange={(e) => setF({ ...f, free_qty: e.target.value.replace(/[^0-9.]/g, '') })} />
            <select value={f.customer_type} onChange={(e) => setF({ ...f, customer_type: e.target.value })}>
              <option value="">{t('allTypes')}</option>
              {activeTypes().map((x) => <option key={x.code} value={x.code}>{typeLabel(x.code)}</option>)}
            </select>
            <label>{t('validTo')}<input type="date" value={f.valid_to} onChange={(e) => setF({ ...f, valid_to: e.target.value })} /></label>
          </div>
          <button className="btn primary" disabled={busy || !ok}
                  onClick={async () => {
                    const done = await run(() => api.addScheme({
                      name: f.name.trim(), product_id: Number(f.product_id), customer_type: f.customer_type || null,
                      buy_qty: Number(f.buy_qty), free_product_id: f.free_product_id ? Number(f.free_product_id) : null,
                      free_qty: Number(f.free_qty), valid_to: f.valid_to || null,
                    }), t('saved') + ': ' + f.name.trim());
                    if (done) setF(blank);
                  }}>{t('addScheme')}</button>
        </div>
      </section>
    </div>
  );
}
