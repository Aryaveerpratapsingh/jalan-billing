import { useEffect, useMemo, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { activeTypes, typeLabel } from '../../types.js';
import { pctText } from '../../gst.js';
import { money } from '../../util.js';
import { FullPage } from '../../Sheet.jsx';
import { ENGLISH_ONLY } from '../../appmode.js';

// Products & rates — one card per product; tap it to change everything about it in one form.
// Made simple after the CMA's first try (4 Dec 2026): no separate rate grid, a clear Stop selling vs Delete.

const L = (en, hi) => (ENGLISH_ONLY ? en : `${en} / ${hi}`);
const SOLD_AS = [['pcs', L('Pack', 'पैक'), L('Rate per pack', 'प्रति पैक दर')], ['bag', L('Bag', 'बोरी'), L('Rate per bag', 'प्रति बोरी दर')], ['kg', L('Loose (kg)', 'खुला (किलो)'), L('Rate per kg', 'प्रति किलो दर')]];
const PACKS = ['200 g', '500 g', '1 kg', '2 kg', '5 kg', '10 kg', '25 kg', '50 kg'];
const GSTS = [0, 5, 12, 18];
const CATS = ['besan', 'sattu', 'lalghora', 'flour', 'mix', 'other'];
const num = (v) => String(v).replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 9);
const unitWord = (u) => (u === 'kg' ? L('per kg', 'प्रति किलो') : u === 'bag' ? L('per bag', 'प्रति बोरी') : L('per pack', 'प्रति पैक'));

function friendly(e) {
  const m = (e && e.message) || '';
  if (m.includes('DUPLICATE_PRODUCT')) return L('A product with this name and pack size already exists.', 'इस नाम और पैक का उत्पाद पहले से है।');
  if (m.includes('PRODUCT_USED')) return L('This product is already on bills or stock, so it can only be stopped, not deleted.', 'यह उत्पाद बिल/स्टॉक में है, इसे केवल बंद किया जा सकता है।');
  return errorText(e);
}

function ProductForm({ product, rates, uses, changes, onClose, onSaved }) {
  const types = activeTypes();
  const isNew = !product;
  const [f, setF] = useState(() => (product
    ? { name: product.name, pack_size: product.pack_size, unit: product.unit || 'pcs', category: product.category || 'other',
        gst_rate: product.gst_rate == null ? '' : String(Number(product.gst_rate)), hsn_code: product.hsn_code || '',
        pack_per_carton: product.pack_per_carton ? String(product.pack_per_carton) : '', barcode: product.barcode || '', gst_on: product.gst_on !== false }
    : { name: '', pack_size: '', unit: 'pcs', category: 'other', gst_rate: '', hsn_code: '', pack_per_carton: '', barcode: '', gst_on: true }));
  const [r, setR] = useState(() => Object.fromEntries(types.map((x) => [x.code, rates[x.code] != null ? String(rates[x.code]) : ''])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
  const customGst = f.gst_rate !== '' && !GSTS.includes(Number(f.gst_rate));
  const [gstOther, setGstOther] = useState(customGst);
  const filled = types.filter((x) => Number(r[x.code]) > 0);
  const firstRate = filled.length ? r[filled[0].code] : '';
  const soldAs = SOLD_AS.find(([k]) => k === f.unit) || SOLD_AS[0];
  const problems = [];
  if (!f.name.trim()) problems.push(L('Type the product name', 'उत्पाद का नाम लिखें'));
  if (!f.pack_size.trim()) problems.push(L('Choose or type the pack size', 'पैक साइज़ चुनें या लिखें'));
  if (filled.length === 0) problems.push(L('Give at least one rate', 'कम से कम एक दर दें'));
  if (f.gst_on && f.gst_rate === '') problems.push(L('Choose the GST % (or switch GST off)', 'GST % चुनें (या GST बंद करें)'));
  if (f.gst_rate !== '' && Number(f.gst_rate) > 28) problems.push(L('GST % must be 28 or less', 'GST % 28 या कम हो'));

  async function save() {
    setBusy(true); setError('');
    try {
      await api.saveProduct(product ? product.id : null, { ...f, category: f.category === 'other' ? 'other' : f.category }, r);
      onSaved(isNew ? L(`Added ${f.name.trim()} ${f.pack_size.trim()}`, `${f.name.trim()} ${f.pack_size.trim()} जोड़ा गया`) : L('Saved', 'सेव हो गया'));
    } catch (e) { setError(friendly(e)); setBusy(false); }
  }
  async function setActive(on) {
    setBusy(true); setError('');
    try { await api.updateProduct(product.id, { active: on }); onSaved(on ? L('Selling again', 'फिर से बिक्री में') : L('Stopped — hidden from billing', 'बंद — बिलिंग में नहीं दिखेगा')); }
    catch (e) { setError(friendly(e)); setBusy(false); }
  }
  async function del() {
    setBusy(true); setError('');
    try { await api.deleteProduct(product.id); onSaved(L(`Deleted ${product.name} ${product.pack_size}`, `${product.name} ${product.pack_size} हटाया गया`)); }
    catch (e) { setError(friendly(e)); setBusy(false); setConfirmDel(false); }
  }

  return (
    <FullPage title={isNew ? L('Add product', 'उत्पाद जोड़ें') : L('Edit product', 'उत्पाद बदलें')} onClose={onClose}
              onSave={save} saveDisabled={busy || problems.length > 0}
              saveLabel={busy ? '…' : L('Save', 'सेव')}>
      <div className="pform">
        {error && <p className="error">{error}</p>}
        {product && !product.active && <div className="pf-stopped">⏸ {L('Stopped — not shown in billing', 'बंद — बिलिंग में नहीं दिखता')}</div>}

        <section className="pf-card">
        <div className="pf-title">{L('Product details', 'उत्पाद विवरण')}</div>
        <label className="pf-field">{L('Name', 'नाम')}
          <input value={f.name} placeholder={L('e.g. Besan', 'जैसे बेसन')} onChange={(e) => set('name', e.target.value)} enterKeyHint="next" autoCapitalize="words" />
        </label>
        <div className="pf-field">{L('Pack size', 'पैक साइज़')}
          <div className="chips">
            {PACKS.map((p) => <button key={p} type="button" className={'chip' + (f.pack_size === p ? ' on' : '')} onClick={() => set('pack_size', p)}>{p}</button>)}
          </div>
          <input value={f.pack_size} placeholder={L('or type, e.g. 750 g', 'या लिखें, जैसे 750 g')} onChange={(e) => set('pack_size', e.target.value)} aria-label="Pack size" />
        </div>
        <div className="pf-field">{L('Sold as', 'कैसे बिकता है')}
          <div className="seg3">
            {SOLD_AS.map(([k, l]) => <button key={k} type="button" className={'seg-btn' + (f.unit === k ? ' on' : '')} onClick={() => set('unit', k)}>{l}</button>)}
          </div>
          {f.unit === 'kg' && <div className="muted small">{L('Loose: weighed on the scale; quantity can be 2.5 kg etc.', 'खुला: तराज़ू पर तौलकर; मात्रा 2.5 किलो आदि हो सकती है')}</div>}
        </div>
        <div className="pf-field">{L('Group', 'समूह')}
          <div className="chips">
            {CATS.map((c) => <button key={c} type="button" className={'chip' + (f.category === c ? ' on' : '')} onClick={() => set('category', c)}>{t('fam_' + c)}</button>)}
          </div>
        </div>

        </section>

        <section className="pf-card">
        <div className="pf-title">{L('Rates', 'दरें')} <span className="muted small">· {soldAs[2]}</span></div>
        <p className="muted small pf-hint">{L('Fill the rate for each type of customer. Leave empty if you don\'t sell to them.', 'हर प्रकार के ग्राहक की दर भरें। जिसे नहीं बेचते, खाली छोड़ें।')}</p>
        <div className="pf-rates">
          {types.map((x) => (
            <label key={x.code} className={'pf-rate' + (Number(r[x.code]) > 0 ? ' set' : '')}>
              <span className="pf-rate-type">{typeLabel(x.code)}</span>
              <span className="pf-rate-in"><span>₹</span>
                <input inputMode="decimal" value={r[x.code]} placeholder={L('not sold', 'नहीं बिकता')}
                       onChange={(e) => setR({ ...r, [x.code]: num(e.target.value) })} aria-label={`${typeLabel(x.code)} rate`} />
              </span>
              {rates[x.code] != null && Number(r[x.code]) !== Number(rates[x.code]) && (
                <span className="pf-was">{L('was', 'पहले')} {money(rates[x.code])}</span>
              )}
            </label>
          ))}
        </div>
        {firstRate && filled.length < types.length && (
          <button type="button" className="btn small ghost" onClick={() => setR(Object.fromEntries(types.map((x) => [x.code, r[x.code] || firstRate])))}>
            {L(`Use ₹${firstRate} for the empty ones`, `खाली में ₹${firstRate} भरें`)}
          </button>
        )}

        </section>

        <section className="pf-card">
        <div className="pf-title">GST</div>
        <label className="pf-switch">
          <span><b>{L('Charge GST on this product', 'इस उत्पाद पर GST लगाएँ')}</b>
            <span className="muted small">{f.gst_on ? L('GST is added on top of the rate on the bill', 'बिल पर दर के ऊपर GST जुड़ेगा') : L('No GST on this product (bill shows 0%)', 'इस उत्पाद पर GST नहीं (बिल पर 0%)')}</span></span>
          <button type="button" role="switch" aria-checked={f.gst_on} aria-label="Charge GST" className={'switch' + (f.gst_on ? ' on' : '')} onClick={() => set('gst_on', !f.gst_on)}><span /></button>
        </label>
        {f.gst_on && (
          <>
            <div className="chips">
              {GSTS.map((g) => <button key={g} type="button" className={'chip' + (!gstOther && f.gst_rate !== '' && Number(f.gst_rate) === g ? ' on' : '')} onClick={() => { setGstOther(false); set('gst_rate', String(g)); }}>{g}%</button>)}
              <button type="button" className={'chip' + (gstOther ? ' on' : '')} onClick={() => { setGstOther(true); set('gst_rate', ''); }}>{L('Other', 'अन्य')}</button>
            </div>
            {gstOther && <input inputMode="decimal" value={f.gst_rate} placeholder="GST %" onChange={(e) => set('gst_rate', num(e.target.value).slice(0, 5))} aria-label="GST %" />}
          </>
        )}
        <label className="pf-field">{L('HSN code (from the CMA)', 'HSN कोड (CMA से)')}
          <input inputMode="numeric" value={f.hsn_code} placeholder={L('e.g. 11061000', 'जैसे 11061000')} onChange={(e) => set('hsn_code', e.target.value.replace(/[^0-9]/g, '').slice(0, 8))} />
        </label>

        </section>

        <details className="pf-more pf-card">
          <summary>{L('More (optional): carton size, barcode', 'और (वैकल्पिक): कार्टन, बारकोड')}</summary>
          <label className="pf-field">{t('cartonSize')}<input inputMode="numeric" value={f.pack_per_carton} onChange={(e) => set('pack_per_carton', e.target.value.replace(/[^0-9]/g, ''))} /></label>
          <label className="pf-field">{t('barcode')}<input value={f.barcode} onChange={(e) => set('barcode', e.target.value.trim())} /></label>
        </details>

        {error && <p className="error">{error}</p>}
        {problems.length > 0 && !busy && <div className="muted small pf-todo">{L('To save:', 'सेव करने के लिए:')} {problems.join(' · ')}</div>}
        <div className="pf-actions">
          <button className="btn ghost" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={busy || problems.length > 0} onClick={save}>{busy ? '…' : isNew ? L('Add product', 'उत्पाद जोड़ें') : L('Save changes', 'बदलाव सेव करें')}</button>
        </div>

        {product && (
          <div className="pf-danger pf-card">
            <div className="pf-title">{L('Stop selling or delete', 'बिक्री बंद या हटाएँ')}</div>
            {product.active ? (
              <div className="pf-opt">
                <div><b>{L('Stop selling', 'बिक्री बंद करें')}</b><div className="muted small">{L('Hides it from billing. Old bills and stock stay. You can start again any time.', 'बिलिंग से हट जाएगा। पुराने बिल/स्टॉक रहेंगे। कभी भी फिर शुरू कर सकते हैं।')}</div></div>
                <button className="btn" disabled={busy} onClick={() => setActive(false)}>⏸ {L('Stop', 'बंद करें')}</button>
              </div>
            ) : (
              <div className="pf-opt">
                <div><b>{L('Start selling again', 'फिर से बेचें')}</b><div className="muted small">{L('Shows it in billing again with its saved rates.', 'सेव दरों के साथ बिलिंग में फिर दिखेगा।')}</div></div>
                <button className="btn primary" disabled={busy} onClick={() => setActive(true)}>▶ {L('Start', 'शुरू करें')}</button>
              </div>
            )}
            <div className="pf-opt">
              <div><b>{L('Delete product', 'उत्पाद हटाएँ')}</b>
                <div className="muted small">{uses > 0
                  ? L(`Can't delete: it is used in ${uses} bill/stock entr${uses === 1 ? 'y' : 'ies'} (needed for records). Use Stop instead.`, `नहीं हटा सकते: ${uses} बिल/स्टॉक में है। इसे बंद करें।`)
                  : L('Removes it completely. Only for products never billed (e.g. added by mistake).', 'पूरी तरह हटाता है। केवल कभी न बिके उत्पाद के लिए।')}</div></div>
              {uses === 0 && !confirmDel && <button className="btn danger" disabled={busy} onClick={() => setConfirmDel(true)}>🗑 {L('Delete', 'हटाएँ')}</button>}
            </div>
            {confirmDel && (
              <div className="pf-confirm">
                <b>{L(`Delete ${product.name} ${product.pack_size} forever?`, `${product.name} ${product.pack_size} हमेशा के लिए हटाएँ?`)}</b>
                <div className="muted small">{L('Its rates go too. This cannot be undone.', 'इसकी दरें भी हटेंगी। वापस नहीं होगा।')}</div>
                <div className="row-btns">
                  <button className="btn ghost" onClick={() => setConfirmDel(false)}>{L('Keep it', 'रहने दें')}</button>
                  <button className="btn danger" disabled={busy} onClick={del}>{L('Yes, delete', 'हाँ, हटाएँ')}</button>
                </div>
              </div>
            )}
          </div>
        )}

        {changes.length > 0 && (
          <div className="pf-history pf-card">
            <div className="pf-title">{L('Changes to this product', 'इस उत्पाद के बदलाव')}</div>
            {changes.slice(0, 8).map((c) => (
              <div key={c.id} className="muted small">{c.field}: {c.old_value || '—'} → <b>{c.new_value || '—'}</b> · {c.by_name || ''} · {new Date(c.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}</div>
            ))}
          </div>
        )}
      </div>
    </FullPage>
  );
}

// Owner / CMA: all products with their rates
export default function Products({ active }) {
  const [products, setProducts] = useState(null);
  const [rates, setRates] = useState({});   // pid -> { TYPE: rate }
  const [usage, setUsage] = useState({});   // pid -> uses
  const [stock, setStock] = useState({});   // pid -> qty on hand
  const [changes, setChanges] = useState([]);
  const [q, setQ] = useState('');
  const [show, setShow] = useState('selling');
  const [open, setOpen] = useState(null);   // product object, or 'new'
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setError('');
    try {
      await api.listCustomerTypes();
      const [p, pr, u, ch, st] = await Promise.all([api.listProducts(), api.allPrices(), api.productUsage().catch(() => []), api.productChanges(200).catch(() => []), api.getStock().catch(() => [])]);
      setStock(Object.fromEntries((st || []).map((x) => [x.product_id, Number(x.qty)])));
      const m = {};
      pr.forEach((x) => { (m[x.product_id] = m[x.product_id] || {})[x.customer_type] = Number(x.rate); });
      setProducts(p); setRates(m); setChanges(ch || []);
      setUsage(Object.fromEntries((u || []).map((x) => [x.product_id, Number(x.uses)])));
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) load(); }, [active]);

  const types = activeTypes();
  const missing = (p) => types.filter((x) => !(rates[p.id] && rates[p.id][x.code] > 0));
  const list = useMemo(() => {
    if (!products) return [];
    const s = q.trim().toLowerCase();
    return products
      .filter((p) => (show === 'stopped' ? !p.active : show === 'missing' ? p.active && missing(p).length > 0 : show === 'oos' ? p.active && !((stock[p.id] ?? 0) > 0) : p.active))
      .filter((p) => !s || `${p.name} ${p.pack_size} ${p.hsn_code || ''} ${p.barcode || ''}`.toLowerCase().includes(s))
      .sort((a, b) => a.name.localeCompare(b.name) || a.pack_size.localeCompare(b.pack_size, undefined, { numeric: true }));
  }, [products, rates, stock, q, show]);

  if (!products) return <div className="panel muted">{error || t('loading')}</div>;
  const nSelling = products.filter((p) => p.active).length;
  const nStopped = products.length - nSelling;
  const nMissing = products.filter((p) => p.active && missing(p).length > 0).length;
  const nOos = products.filter((p) => p.active && !((stock[p.id] ?? 0) > 0)).length;

  return (
    <div className="prods">
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}
      <div className="prods-top">
        <input className="prods-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Search products', 'उत्पाद खोजें')} aria-label="Search products" />
        <button className="btn primary prods-add" onClick={() => { setMsg(''); setOpen('new'); }}>＋ {L('Add product', 'उत्पाद जोड़ें')}</button>
      </div>
      <div className="fam-chips">
        <button className={'fam-chip' + (show === 'selling' ? ' on' : '')} onClick={() => setShow('selling')}>{L('Selling', 'बिक्री में')} ({nSelling})</button>
        {nMissing > 0 && <button className={'fam-chip warn' + (show === 'missing' ? ' on' : '')} onClick={() => setShow('missing')}>⚠ {L('Missing rates', 'दर बाकी')} ({nMissing})</button>}
        {nOos > 0 && <button className={'fam-chip' + (show === 'oos' ? ' on' : '')} onClick={() => setShow('oos')}>{L('Out of stock', 'स्टॉक खत्म')} ({nOos})</button>}
        <button className={'fam-chip' + (show === 'stopped' ? ' on' : '')} onClick={() => setShow('stopped')}>{L('Stopped', 'बंद')} ({nStopped})</button>
      </div>

      {list.length === 0 && (
        <div className="panel muted center-text">
          {products.length === 0 ? L('No products yet. Tap “Add product” to start.', 'अभी कोई उत्पाद नहीं। “उत्पाद जोड़ें” दबाएँ।')
            : show === 'stopped' ? L('No stopped products.', 'कोई बंद उत्पाद नहीं।') : L('Nothing matches.', 'कुछ नहीं मिला।')}
        </div>
      )}

      <div className="prod-cards">
        {list.map((p) => {
          const miss = missing(p);
          return (
            <button key={p.id} className={'prod-card' + (p.active ? '' : ' stopped')} onClick={() => { setMsg(''); setOpen(p); }}>
              <div className="pc-head">
                <span className="pc-name">{p.name} <b>{p.pack_size}</b></span>
                <span className="pc-tags">
                  <span className="tag">{(SOLD_AS.find(([k]) => k === p.unit) || SOLD_AS[0])[1]}</span>
                  <span className={'tag' + (p.gst_on !== false && p.gst_rate == null ? ' warn' : '')}>{p.gst_on === false ? L('No GST', 'GST नहीं') : `GST ${p.gst_rate == null ? '—' : pctText(p.gst_rate)}`}</span>
                  {p.active && <span className={'tag ' + ((stock[p.id] ?? 0) > 0 ? 'ok-tag' : 'bad-tag')}>{(stock[p.id] ?? 0) > 0 ? L(`Stock ${stock[p.id]}`, `स्टॉक ${stock[p.id]}`) : L('Out of stock', 'स्टॉक खत्म')}</span>}
                  {!p.active && <span className="tag muted-tag">{L('Stopped', 'बंद')}</span>}
                </span>
              </div>
              <div className="pc-rates">
                {types.map((x) => {
                  const v = rates[p.id] && rates[p.id][x.code];
                  return <span key={x.code} className={'pc-rate' + (v ? '' : ' none')}><span>{typeLabel(x.code).split(' / ')[0]}</span><b>{v ? money(v) : '—'}</b></span>;
                })}
              </div>
              <div className="muted small">{unitWord(p.unit)}{p.hsn_code ? ` · HSN ${p.hsn_code}` : ''}{p.active && miss.length > 0 ? ` · ⚠ ${L('no rate for', 'दर नहीं')} ${miss.map((x) => typeLabel(x.code).split(' / ')[0]).join(', ')}` : ''}</div>
            </button>
          );
        })}
      </div>

      {open && (
        <ProductForm
          product={open === 'new' ? null : open}
          rates={open === 'new' ? {} : (rates[open.id] || {})}
          uses={open === 'new' ? 0 : (usage[open.id] ?? 1)}
          changes={open === 'new' ? [] : changes.filter((c) => c.product_id === open.id)}
          onClose={() => setOpen(null)}
          onSaved={async (m) => { setOpen(null); await load(); setMsg(m); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
        />
      )}
    </div>
  );
}
