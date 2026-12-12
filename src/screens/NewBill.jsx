import { useEffect, useMemo, useRef, useState } from 'react';
import * as api from '@api';
import { t, errorText, customerLabel } from '../i18n.js';
import { can } from '../perms.js';
import { money, qtyText, printBill, todayIST } from '../util.js';
import Receipt from './Receipt.jsx';
import { computeBill, gstMode, pctText } from '../gst.js';
import { isKg, qtyWithUnit, bagKg } from '../units.js';
import { productFamily } from '../brand.js';
import { activeTypes, typeLabel, typeClass, setTypes } from '../types.js';
import {
  deviceId, uuid, withTimeout, isNetworkError, addPending, addJournal, saveDraft, loadDraft, clearDraft,
  listHeld, addHeld, removeHeld, saveCatalog, loadCatalogCache, getAutoPrint, onSafetyChange, pendingCount,
} from '../offline.js';

const PAY_MODES = ['CASH', 'UPI', 'UDHAAR'];
const FAMILY_ORDER = ['besan', 'sattu', 'lalghora', 'flour', 'mix', 'other'];
const WALK_IN_TYPE = 'RETAIL';
const round2 = (n) => Math.round(n * 100) / 100;
const famOf = (p) => p.category || productFamily(p.name);

export default function NewBill({ active, profile }) {
  const [cat, setCat] = useState(null);
  const [cachedAt, setCachedAt] = useState(null);     // set when using saved rates (no internet)
  const [loadErr, setLoadErr] = useState('');

  const [selType, setSelType] = useState(WALK_IN_TYPE);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(null);
  const [newPhone, setNewPhone] = useState('');

  const [fam, setFam] = useState('all');
  const [prodSearch, setProdSearch] = useState('');
  const [qtyPick, setQtyPick] = useState(null);       // quantity pop-up: { pid, val, fresh }
  const [cart, setCart] = useState([]);               // [{ product_id, qty }]
  const [payment, setPayment] = useState('CASH');
  const [discInput, setDiscInput] = useState('');
  const [discMode, setDiscMode] = useState('AMT');
  const [discReason, setDiscReason] = useState('');
  const [cashGiven, setCashGiven] = useState('');
  const [usual, setUsual] = useState([]);
  const [qr, setQr] = useState('');
  const [held, setHeld] = useState(listHeld());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [done, setDone] = useState(null);             // { bill, items, offline }
  const [printNote, setPrintNote] = useState(false);
  const restored = useRef(false);
  const isStaff = !can(profile, 'discount_over');

  async function load() {
    setLoadErr('');
    try {
      const c = await withTimeout(api.loadCatalog(), 12000);
      saveCatalog(c);
      setCat(c);
      setCachedAt(null);
    } catch (e) {
      if (isNetworkError(e)) {
        const cc = loadCatalogCache();
        if (cc) {
          setTypes(cc.cat.types);
          setCat((cur) => cur || cc.cat);
          setCachedAt(cc.at);
          return;
        }
      }
      setLoadErr(errorText(e));
    }
  }
  useEffect(() => { if (active) load(); }, [active]);
  const cachedRef = useRef(null);
  cachedRef.current = cachedAt;
  // When the waiting bills have gone through, leave offline mode and reload fresh rates
  useEffect(() => onSafetyChange(() => {
    setHeld(listHeld());
    if (cachedRef.current && pendingCount() === 0) load();
  }), []);

  const priceMap = useMemo(() => {
    const m = {};
    if (cat) cat.prices.forEach((p) => { if (p.rate != null) m[p.product_id + '|' + p.customer_type] = Number(p.rate); });
    return m;
  }, [cat]);
  const stockMap = useMemo(() => {
    const m = {};
    if (cat) cat.stock.forEach((s) => { m[s.product_id] = Number(s.qty); });
    return m;
  }, [cat]);

  // ---- customer ----
  const walkIn = cat ? cat.customers.find((c) => c.name === 'Cash customer') : null;
  const typed = query.trim().replace(/\s+/g, ' ');
  const q = typed.toLowerCase();
  const named = cat ? cat.customers.filter((c) => c.name !== 'Cash customer') : [];
  const sameName = typed ? named.filter((c) => c.name.toLowerCase() === q) : [];
  const exact = sameName.find((c) => c.customer_type === selType) || (sameName.length === 1 ? sameName[0] : null);
  const chosen = picked || exact || (!typed && selType === WALK_IN_TYPE ? walkIn : null);
  const chosenId = chosen ? chosen.id : null;
  const regular = chosen && chosen !== walkIn;

  // A saved customer's usual items (from past bills)
  useEffect(() => {
    let live = true;
    setUsual([]);
    if (regular && !cachedAt) api.usualItems(chosenId).then((u) => { if (live) setUsual(u || []); }).catch(() => {});
    return () => { live = false; };
  }, [chosenId, cachedAt]);

  // Bring back a bill that was being typed before a reload / crash
  useEffect(() => {
    if (!cat || restored.current) return;
    restored.current = true;
    const d = loadDraft();
    if (d && d.cart && d.cart.length) {
      applyState(d);
      setNote(t('draftRestored'));
    }
  }, [cat]);
  const snapshot = () => ({ selType, query, pickedId: picked ? picked.id : null, cart, payment, discInput, discMode, discReason, newPhone });
  useEffect(() => {
    if (!restored.current) return;
    if (cart.length === 0 && !query) clearDraft(); else saveDraft(snapshot());
  }, [selType, query, picked, cart, payment, discInput, discMode, discReason, newPhone]);

  function applyState(d) {
    setSelType(d.selType || WALK_IN_TYPE);
    setQuery(d.query || '');
    setPicked(d.pickedId && cat ? cat.customers.find((c) => c.id === d.pickedId) || null : null);
    setCart(d.cart || []);
    setPayment(d.payment || 'CASH');
    setDiscInput(d.discInput || '');
    setDiscMode(d.discMode || 'AMT');
    setDiscReason(d.discReason || '');
    setNewPhone(d.newPhone || '');
  }

  const custType = chosen ? chosen.customer_type : selType;
  const typeLocked = !!chosen && chosen !== walkIn;
  const creditOk = !!(chosen && chosen.credit_allowed && chosen.approved);
  const needName = !typed && selType !== WALK_IN_TYPE;

  const rateOf = (pid) => priceMap[pid + '|' + custType];
  const prod = (pid) => (cat ? cat.products.find((x) => x.id === pid) : null);
  const productName = (pid) => { const p = prod(pid); return p ? `${p.name} ${p.pack_size}` : '#' + pid; };
  const cartQty = (pid) => { const l = cart.find((x) => x.product_id === pid); return l ? Number(l.qty || 0) : 0; };

  // Free goods from schemes (the database applies the same rule when saving)
  const today = todayIST();
  const freeFor = (pid, qty) => (cat && cat.schemes ? cat.schemes : [])
    .filter((s) => s.product_id === pid && (!s.customer_type || s.customer_type === custType)
      && s.valid_from <= today && (!s.valid_to || s.valid_to >= today))
    .map((s) => ({ product_id: s.free_product_id || s.product_id, qty: Math.floor(qty / Number(s.buy_qty)) * Number(s.free_qty), name: s.name }))
    .filter((f) => f.qty > 0);

  const lines = cart.map((l) => {
    const r = rateOf(l.product_id);
    const qn = Number(l.qty);
    return { ...l, rate: r, amount: r != null && qn > 0 ? round2(qn * r) : 0, free: qn > 0 ? freeFor(l.product_id, qn) : [] };
  });
  const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0));
  const discNum = Number(discInput || 0);
  const discount = round2(discMode === 'PCT' ? subtotal * discNum / 100 : discNum);
  // GST: same maths as the database; GST % per product is set by Admins in Manage
  const mode = gstMode(cat && cat.settings);
  const roundOn = !(cat && cat.settings && Number(cat.settings.round_bills) === 0);
  const paid = lines.filter((l) => Number(l.qty) > 0 && l.rate != null);
  const gstOf = (pid) => { const p = prod(pid); return p && p.gst_on !== false && p.gst_rate != null ? Number(p.gst_rate) : 0; };
  const calc = computeBill(paid.map((l) => ({ amount: l.amount, gst_rate: gstOf(l.product_id) })), discount, mode, roundOn);
  const total = calc.total;
  // Laptop: when the total / Save Bill box is scrolled out of sight, a small bar at the bottom shows the
  // total and jumps to it, so the cashier never hunts for the Save button (12 Dec polish)
  const [payVisible, setPayVisible] = useState(true);
  const payObs = useRef(null);
  const payRef = useRef(null);
  const setPayEl = (el) => {
    if (payObs.current) { payObs.current.disconnect(); payObs.current = null; }
    payRef.current = el;
    if (el && typeof IntersectionObserver !== 'undefined') {
      payObs.current = new IntersectionObserver(([e]) => setPayVisible(e.isIntersecting), { threshold: 0.35 });
      payObs.current.observe(el);
    }
  };
  const halfGst = round2(calc.gst / 2);
  const maxPct = Number(cat ? cat.maxStaffDiscountPct || 0 : 0);
  const staffMax = round2(subtotal * maxPct / 100);
  const overLimit = isStaff && discount > staffMax;
  // Lines asking for more than the stock (paid + free goods of the same product added together)
  const overStock = (() => {
    const need = {};
    lines.forEach((l) => {
      need[l.product_id] = (need[l.product_id] || 0) + Number(l.qty || 0);
      (l.free || []).forEach((f) => { need[f.product_id] = (need[f.product_id] || 0) + Number(f.qty || 0); });
    });
    return Object.entries(need).filter(([pid, q]) => q > 0 && q > (stockMap[pid] ?? 0) + 1e-9)
      .map(([pid, q]) => ({ pid: Number(pid), want: q, have: Math.max(0, stockMap[pid] ?? 0) }));
  })();
  const stockMsg = overStock.length ? overStock.map((o) => {
    const p = prod(o.pid);
    return t('onlyInStock').replace('{n}', qtyWithUnit(p, o.have, qtyText)).replace('{p}', productName(o.pid));
  }).join(' · ') : '';
  const stockBlocked = false; // billing is never blocked by stock (Titu, 5 Dec): stock goes negative
  const overBill = discount > subtotal;
  const missingRate = lines.some((l) => l.rate == null);
  const change = cashGiven !== '' ? round2(Number(cashGiven) - total) : null;
  const upiId = cat && cat.settings ? cat.settings.upi_id : null;
  const upiName = cat && cat.settings ? cat.settings.upi_name : '';

  // UPI QR with the exact amount
  useEffect(() => {
    let live = true;
    if (payment === 'UPI' && upiId && total > 0) {
      const url = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(upiName || 'Jalan Flour Mills')}&am=${total.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Jalan bill')}`;
      import('qrcode').then((m) => m.default.toDataURL(url, { margin: 1, width: 200 })).then((d) => { if (live) setQr(d); }).catch(() => setQr(''));
    } else setQr('');
    return () => { live = false; };
  }, [payment, upiId, total]);

  if (loadErr && !cat) return <div className="panel"><p className="error">{loadErr}</p><button className="btn" onClick={load}>{t('refresh')}</button></div>;
  if (!cat) return <div className="panel muted">{t('loading')}</div>;

  function addProduct(pid, n = 1) {
    setError('');
    if (rateOf(pid) == null) { setError(errorText(new Error('No rate set for product'))); return; }
    // out of stock: never blocks billing (Titu, 5 Dec) - stock just goes negative; a warning only.
    if ((stockMap[pid] ?? 0) <= 0) {
      const p = prod(pid); const nm = p ? `${p.name} ${p.pack_size}` : '';
      setNote(t('outOfStockAdmin').replace('{p}', nm));
    }
    setCart((c) => {
      const found = c.find((l) => l.product_id === pid);
      if (found) return c.map((l) => (l.product_id === pid ? { ...l, qty: String(round2(Number(l.qty || 0) + n)) } : l));
      return [...c, { product_id: pid, qty: String(n) }];
    });
  }
  const setQty = (pid, qty) => setCart((c) => c.map((l) => (l.product_id === pid ? { ...l, qty } : l)));
  const bump = (pid, d) => setCart((c) => c.map((l) => {
    if (l.product_id !== pid) return l;
    let q = Math.max(0, Math.round((Number(l.qty || 0) + d) * 1000) / 1000);
    return { ...l, qty: String(q) };
  }));
  const removeLine = (pid) => setCart((c) => c.filter((l) => l.product_id !== pid));

  // Tapping a product asks how many to add (default 1). A barcode scan still adds 1 straight away.
  function openQty(pid) {
    setError('');
    if (rateOf(pid) == null) { setError(errorText(new Error('No rate set for product'))); return; }
    setQtyPick({ pid, val: '1', fresh: true });
  }
  function confirmQty() {
    if (!qtyPick) return;
    const n = round2(Number(qtyPick.val || 0));
    if (!(n > 0)) return;
    addProduct(qtyPick.pid, n);
    setQtyPick(null);
  }
  function keypad(k) {
    setQtyPick((q) => {
      if (!q) return q;
      let v = q.fresh ? '' : q.val;
      if (k === 'back') v = v.slice(0, -1);
      else if (k === '.') { if (!v.includes('.')) v = (v || '0') + '.'; }
      else if (v.replace('.', '').length < 6) v = (v === '0' ? '' : v) + k;
      return { ...q, val: v, fresh: false };
    });
  }

  function dropCreditIfNotAllowed(c) { if (payment === 'UDHAAR' && !(c && c.credit_allowed && c.approved)) setPayment('CASH'); }
  function changeType(v) { setSelType(v); setPicked(null); dropCreditIfNotAllowed(null); }
  function pick(c) { setPicked(c); setQuery(c.name); setSelType(c.customer_type); dropCreditIfNotAllowed(c); }
  function clearCustomer() {
    setPicked(null); setQuery(''); setNewPhone(''); setSelType(WALK_IN_TYPE);
    if (payment === 'UDHAAR') setPayment('CASH');
  }
  function onType(v) { setQuery(v); if (picked) setPicked(null); if (payment === 'UDHAAR') setPayment('CASH'); }
  function resetAll() {
    setCart([]); setPayment('CASH'); clearCustomer(); setDiscInput(''); setDiscMode('AMT'); setDiscReason('');
    setCashGiven(''); setFam('all'); setProdSearch(''); setError(''); clearDraft();
  }

  async function repeatLast() {
    setError('');
    try {
      const items = await withTimeout(api.lastBillItems(chosenId), 10000);
      const ok = items.filter((i) => rateOf(i.product_id) != null);
      if (ok.length) setCart(ok.map((i) => ({ product_id: i.product_id, qty: String(Number(i.qty)) })));
    } catch (e) { setError(errorText(e)); }
  }

  function holdBill() {
    if (cart.length === 0) return;
    addHeld({ label: chosen ? customerLabel(chosen.name) : typed || t('walkIn'), total, state: snapshot() });
    resetAll();
  }
  function resumeHeld(h) { applyState(h.state); removeHeld(h.id); }

  function localItems() {
    const out = [];
    lines.filter((l) => Number(l.qty) > 0).forEach((l) => {
      const k = paid.indexOf(l); const g = k >= 0 ? calc.per[k] : { rate: 0, taxable: l.amount, gst: 0 };
      out.push({ product_id: l.product_id, qty: Number(l.qty), rate: l.rate, amount: l.amount, is_free: false, gst_rate: g.rate, taxable: g.taxable, gst_amount: g.gst });
      l.free.forEach((f) => out.push({ product_id: f.product_id, qty: f.qty, rate: 0, amount: 0, is_free: true }));
    });
    return out;
  }

  function finish(bill, items, offline) {
    setDone({ bill, items, offline });
    resetAll();
    if (!offline) load();
    if (getAutoPrint()) setTimeout(() => printBill(api.isDemo, () => setPrintNote(true)), 300);
  }

  async function save() {
    setError(''); setNote('');
    const items = cart.filter((l) => Number(l.qty) > 0).map((l) => ({ product_id: l.product_id, qty: Number(l.qty) }));
    if (items.length === 0) { setError(errorText(new Error('The bill has no items'))); return; }
    if (needName) { setError(t('nameNeeded')); return; }
    if (overBill) { setError(t('overBill')); return; }
    if (overLimit) { setError(t('overLimit')); return; }
    if (stockBlocked) { setError(stockMsg); return; }
    setSaving(true);
    const clientRef = `${deviceId()}-${uuid()}`;
    const payload = {
      customerId: chosen ? chosen.id : null,
      newCustomer: chosen ? null : { name: typed, type: selType, phone: newPhone.trim() },
      paymentMode: payment, items, discount, discountReason: discReason.trim(), device: deviceId(),
    };
    try {
      const bill = await withTimeout(api.createBill({ ...payload, clientRef }), 15000);
      let billItems;
      try { billItems = await withTimeout(api.getBillItems(bill.id), 8000); } catch (e) { billItems = localItems(); }
      addJournal(bill, billItems, { clientRef, synced: true });
      finish(bill, billItems, false);
    } catch (e) {
      if (!isNetworkError(e)) { setError(errorText(e)); setSaving(false); return; }
      // No internet: keep the bill on this machine; it is sent automatically later
      const offlineAt = new Date().toISOString();
      const receipt = {
        bill_no: '', bill_time: offlineAt, customer_name: chosen ? chosen.name : typed, customer_type: custType,
        payment_mode: payment, subtotal, discount, total, billed_by_name: profile.full_name, status: 'ACTIVE', provisional: true,
        taxable: calc.taxable, gst_amount: calc.gst, round_off: calc.roundOff, gst_mode: mode,
      };
      const p = addPending({ clientRef, payload, offlineAt, receipt });
      setCachedAt(offlineAt);
      receipt.bill_no = p.provisional;
      const its = localItems();
      addJournal(receipt, its, { clientRef, synced: false });
      finish(receipt, its, true);
    }
    setSaving(false);
  }

  if (done) {
    return (
      <div className="panel">
        {done.offline
          ? <div className="warn-note no-print">⏳ {t('savedOnDevice')} <b>{done.bill.bill_no}</b></div>
          : <div className="success no-print">✔ {t('billSaved')}: <b>{done.bill.bill_no}</b></div>}
        <Receipt bill={done.bill} items={done.items} productName={productName} />
        <div className="row-btns no-print">
          <button className="btn" onClick={() => printBill(api.isDemo, () => setPrintNote(true))}>{t('print')}</button>
          <button className="btn primary" onClick={() => { setDone(null); setPrintNote(false); }}>{t('newBill')}</button>
        </div>
        {printNote && <p className="muted small no-print">{t('printDemo')}</p>}
      </div>
    );
  }

  // Products: family chips + search, grouped by product name with one button per pack size
  const families = FAMILY_ORDER.filter((f) => cat.products.some((p) => famOf(p) === f));
  const ps = prodSearch.trim().toLowerCase();
  const shown = cat.products.filter((p) => (fam === 'all' || famOf(p) === fam)
    && (!ps || (p.name + ' ' + p.pack_size).toLowerCase().includes(ps) || (p.barcode && p.barcode === prodSearch.trim())));
  const groups = [];
  shown.forEach((p) => {
    let g = groups.find((x) => x.name === p.name);
    if (!g) { g = { name: p.name, family: famOf(p), items: [] }; groups.push(g); }
    g.items.push(p);
  });
  function onSearchKey(e) {
    if (e.key !== 'Enter') return;
    const code = prodSearch.trim();
    const byCode = cat.products.find((p) => p.barcode && p.barcode === code);
    const target = byCode || (shown.length === 1 ? shown[0] : null);
    if (byCode) { addProduct(byCode.id); setProdSearch(''); }
    else if (target) { openQty(target.id); setProdSearch(''); }
  }

  const types = activeTypes();
  const suggestions = typed && !picked
    ? named.filter((c) => c.name.toLowerCase().includes(q))
        .sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q))
          || ((b.customer_type === selType) - (a.customer_type === selType))
          || (Number(b.bills_90d) - Number(a.bills_90d)) || a.name.localeCompare(b.name))
        .slice(0, 8)
    : [];
  const showSuggestions = suggestions.length > 0 && !(chosen && suggestions.length === 1 && suggestions[0].id === chosen.id);

  return (
    <div className="bill">
      {/* 1. Customer: type first, then name */}
      <section className="panel">
        {cachedAt && <div className="warn-note">📴 {t('offlineMode')}</div>}
        {note && <div className="success">↩ {note}</div>}
        {held.length > 0 && (
          <div className="held">
            <span className="label">{t('heldBills')}:</span>
            {held.map((h) => (
              <span key={h.id} className="held-chip">
                <button className="btn small" onClick={() => resumeHeld(h)}>▶ {h.label} · {money(h.total)}</button>
                <button className="btn small ghost" aria-label="remove held" onClick={() => removeHeld(h.id)}>✕</button>
              </span>
            ))}
          </div>
        )}
        <label className="field-label" htmlFor="cust-type">{t('customerType')}</label>
        <select id="cust-type" value={custType} disabled={typeLocked} onChange={(e) => changeType(e.target.value)}>
          {types.map((x) => <option key={x.code} value={x.code}>{typeLabel(x.code)}</option>)}
          {!types.some((x) => x.code === custType) && <option value={custType}>{typeLabel(custType)}</option>}
        </select>
        {typeLocked && <div className="muted small type-note">🔒 {t('savedTypeFor')}</div>}

        <label className="field-label name-label" htmlFor="cust-name">{t('customerName')}</label>
        <div className="cust-input-row">
          <input id="cust-name" autoComplete="off" placeholder={t('namePlaceholder')} value={query} onChange={(e) => onType(e.target.value)} />
          {(query || selType !== WALK_IN_TYPE) && <button className="btn small ghost" onClick={clearCustomer}>{t('clear')}</button>}
        </div>

        {chosen && (
          <div className="cust-chosen">
            <span className="cust-name">{customerLabel(chosen.name)}</span>
            <span className={typeClass(chosen.customer_type)}>{typeLabel(chosen.customer_type)}</span>
            {chosen.phone && <span className="muted small">📞 {chosen.phone}</span>}
            {!chosen.approved && <span className="pending-chip">{t('pendingApproval')}</span>}
          </div>
        )}
        {needName && <div className="warn-note">{t('nameNeeded')}</div>}

        {showSuggestions && (
          <div className="pick-list">
            {suggestions.map((c) => (
              <button key={c.id} className="pick" onClick={() => pick(c)}>
                <span className="pick-name">{c.name}</span>
                <span className="pick-meta">
                  <span className={typeClass(c.customer_type)}>{typeLabel(c.customer_type)}</span>
                  {Number(c.bills_90d) > 0 && <span className="muted small">{c.bills_90d} {t('billsCount')}</span>}
                  {c.phone && <span className="muted small">📞 {c.phone}</span>}
                </span>
              </button>
            ))}
          </div>
        )}

        {typed.length >= 3 && !chosen && (
          <div className="new-cust">
            <div>{t('newCustomer')}: <b>{typed}</b></div>
            <div className="small">{t('willBeSavedAs')}: <span className={typeClass(selType)}>{typeLabel(selType)}</span></div>
            <input inputMode="tel" placeholder={t('phoneOptional')} value={newPhone} onChange={(e) => setNewPhone(e.target.value.replace(/[^0-9+ ]/g, ''))} />
            {selType !== WALK_IN_TYPE && isStaff && <div className="warn-note">{t('needsApproval')}</div>}
          </div>
        )}

        {regular && (usual.length > 0 || !cachedAt) && (
          <div className="usual">
            <button className="btn small" onClick={repeatLast}>🔁 {t('repeatLast')}</button>
            {usual.length > 0 && <span className="label">{t('usuallyBuys')}:</span>}
            {usual.filter((u) => prod(u.product_id) && rateOf(u.product_id) != null).map((u) => (
              <button key={u.product_id} className="btn small usual-chip" onClick={() => addProduct(u.product_id)}>+ {productName(u.product_id)}</button>
            ))}
          </div>
        )}
      </section>

      {/* 2. Products */}
      <section className="panel">
        <div className="fam-chips">
          <button className={'fam-chip' + (fam === 'all' ? ' on' : '')} onClick={() => setFam('all')}>{t('allProducts')}</button>
          {families.map((f) => (
            <button key={f} className={'fam-chip' + (fam === f ? ' on' : '')} onClick={() => setFam(f)}>{t('fam_' + f)}</button>
          ))}
        </div>
        <input className="prod-search" placeholder={t('scanOrSearch')} value={prodSearch}
               onChange={(e) => setProdSearch(e.target.value)} onKeyDown={onSearchKey} />
        <div className="pgroups">
          {groups.map((g) => (
            <div key={g.name} className={'pgroup fam-' + g.family}>
              <div className="pgroup-name">{g.name}</div>
              <div className="packs">
                {g.items.map((p) => {
                  const r = rateOf(p.id);
                  const s = stockMap[p.id] ?? 0;
                  const n = cartQty(p.id);
                  return (
                    <button key={p.id} className={'pack' + (n > 0 ? ' in' : '') + (s <= 0 ? ' oos' : '')} onClick={() => openQty(p.id)}
                            disabled={r == null} aria-label={`${p.name} ${p.pack_size}`}>
                      {n > 0 && <span className="pack-badge">×{qtyText(n)}</span>}
                      <span className="pack-size">{p.pack_size}</span>
                      <span className="pack-rate">{r != null ? money(r) + (isKg(p) ? '/kg' : '') : t('noRate')}</span>
                      <span className={'pack-stock' + (s <= 0 ? ' low' : '')}>{s <= 0 ? t('outOfStock') : `📦 ${qtyWithUnit(p, s, qtyText)}`}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Items on this bill */}
      <section className="panel">
        <div className="label">{t('items')}</div>
        {lines.length === 0 ? <p className="muted">{t('noItems')}</p> : (
          <div className="lines">
            {lines.map((l) => {
              const p = prod(l.product_id);
              return (
                <div className="line" key={l.product_id}>
                  <div className="line-name">
                    {productName(l.product_id)}
                    {Number(l.qty) > (stockMap[l.product_id] ?? 0) && <div className="warn-note">{t('moreThanStock').replace('{n}', qtyText(Math.max(0, stockMap[l.product_id] ?? 0)))}</div>}
                    <div className="muted small">{l.rate != null ? money(l.rate) + (isKg(p) ? '/kg' : '') : t('noRate')} × {qtyWithUnit(p, l.qty || 0, qtyText)}{mode !== 'OFF' ? ` · GST ${pctText(gstOf(l.product_id))}` : ''}</div>
                    {l.free.map((f, i) => (
                      <div key={i} className="free-note">🎁 +{qtyText(f.qty)} {productName(f.product_id)} {t('free')}</div>
                    ))}
                  </div>
                  <div className="stepper">
                    <button className="btn small" onClick={() => bump(l.product_id, -1)} aria-label="minus">−</button>
                    <input className="qty" inputMode="decimal" value={l.qty} onChange={(e) => setQty(l.product_id, e.target.value.replace(/[^0-9.]/g, ''))} />
                    <button className="btn small" onClick={() => bump(l.product_id, 1)} aria-label="plus">+</button>
                  </div>
                  <div className="line-amt">{money(l.amount)}</div>
                  <button className="btn small ghost danger" onClick={() => removeLine(l.product_id)}>{t('remove')}</button>
                  <div className="quick-qty">
                    <button className="btn small" onClick={() => bump(l.product_id, 5)}>+5{isKg(p) ? ' kg' : ''}</button>
                    <button className="btn small" onClick={() => bump(l.product_id, 10)}>+10{isKg(p) ? ' kg' : ''}</button>
                    {p && p.pack_per_carton && (
                      <button className="btn small" onClick={() => bump(l.product_id, p.pack_per_carton)}>+1 {t('carton')} ({p.pack_per_carton})</button>
                    )}
                    {bagKg(p) > 0 && <button className="btn small bag-btn" onClick={() => bump(l.product_id, bagKg(p))}>+1 {t('bag')} ({bagKg(p)} kg)</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quantity pop-up: opens when a product is tapped */}
      {qtyPick && (() => {
        const p = prod(qtyPick.pid);
        const r = rateOf(qtyPick.pid) || 0;
        const have = cartQty(qtyPick.pid);
        const n = Number(qtyPick.val || 0);
        const st = stockMap[qtyPick.pid] ?? 0;
        const quick = [1, 2, 5, 10, 25, 50];
        return (
          <div className="modal-back qty-back no-print" onClick={() => setQtyPick(null)}>
            <div className="modal qty-modal" role="dialog" aria-label={t('qty')} onClick={(e) => e.stopPropagation()}>
              <div className="qty-title">
                <b>{p ? `${p.name} ${p.pack_size}` : ''}</b>
                <span className="muted">{money(r)}{isKg(p) ? ' /kg' : ''} · {t('stock')}: {qtyWithUnit(p, st, qtyText)}</span>
              </div>
              {have > 0 && <div className="muted small">{t('alreadyOnBill')}: {qtyWithUnit(p, have, qtyText)} → {qtyWithUnit(p, round2(have + n), qtyText)}</div>}
              <div className="qty-entry">
                <input className="qty-big" inputMode="decimal" autoFocus value={qtyPick.val} aria-label={t('qty')}
                       onFocus={(e) => e.target.select()}
                       onChange={(e) => setQtyPick({ ...qtyPick, val: e.target.value.replace(/[^0-9.]/g, ''), fresh: false })}
                       onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirmQty(); } if (e.key === 'Escape') setQtyPick(null); }} />
                <span className="qty-amt">= {money(round2(n * r))}</span>
              </div>
              {have + n > st && <div className="warn-note">{t('moreThanStock').replace('{n}', qtyWithUnit(p, Math.max(0, st), qtyText))}</div>}
              <div className="qty-quick">
                {quick.map((q) => (
                  <button key={q} className={'btn small' + (n === q ? ' on' : '')} onClick={() => setQtyPick({ ...qtyPick, val: String(q), fresh: true })}>{q}{isKg(p) ? ' kg' : ''}</button>
                ))}
                {p && p.pack_per_carton && (
                  <button className="btn small" onClick={() => setQtyPick({ ...qtyPick, val: String(p.pack_per_carton), fresh: true })}>1 {t('carton')} ({p.pack_per_carton})</button>
                )}
                {bagKg(p) > 0 && [1, 2, 5].map((b) => (
                  <button key={'bag' + b} className={'btn small bag-btn' + (n === b * bagKg(p) ? ' on' : '')} onClick={() => setQtyPick({ ...qtyPick, val: String(b * bagKg(p)), fresh: true })}>{b} {t(b === 1 ? 'bag' : 'bags')} ({b * bagKg(p)} kg)</button>
                ))}
              </div>
              <div className="keypad">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'].map((k) => (
                  <button key={k} className="btn key" onClick={() => keypad(k)} aria-label={k === 'back' ? 'delete' : k}>{k === 'back' ? '⌫' : k}</button>
                ))}
              </div>
              <div className="qty-actions">
                <button className="btn ghost" onClick={() => setQtyPick(null)}>{t('cancel')}</button>
                <button className="btn primary big qty-add" disabled={!(n > 0)} onClick={confirmQty}>{t('addToBill')}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 4. Discount + payment + total + save */}
      <section className="panel paybar" ref={setPayEl}>
        <div className="sum-row"><span>{t('subtotal')}</span><span className="num">{money(subtotal)}</span></div>
        <div className="disc-row">
          <span>{t('discount')}</span>
          <div className="disc-box">
            <input className="disc-input" inputMode="decimal" placeholder="0" value={discInput} onChange={(e) => setDiscInput(e.target.value.replace(/[^0-9.]/g, ''))} />
            <div className="seg">
              <button className={discMode === 'AMT' ? 'on' : ''} onClick={() => setDiscMode('AMT')}>₹</button>
              <button className={discMode === 'PCT' ? 'on' : ''} onClick={() => setDiscMode('PCT')}>%</button>
            </div>
          </div>
          <span className="num disc-amt">− {money(discount)}</span>
        </div>
        {mode !== 'OFF' && subtotal > 0 && (
          <div className="gst-box">
            <div className="sum-row"><span>{t('taxableValue')}</span><span className="num">{money(calc.taxable)}</span></div>
            <div className="sum-row"><span>CGST</span><span className="num">{money(halfGst)}</span></div>
            <div className="sum-row"><span>SGST</span><span className="num">{money(round2(calc.gst - halfGst))}</span></div>
            {mode === 'INCL' && <div className="muted small">{t('gstIncluded')}</div>}
          </div>
        )}
        {calc.roundOff !== 0 && <div className="sum-row muted"><span>{t('roundOff')}</span><span className="num">{calc.roundOff > 0 ? '+' : '−'} {money(Math.abs(calc.roundOff))}</span></div>}
        {isStaff && <div className="muted small">{t('maxDiscount')}: {maxPct}% ({money(staffMax)})</div>}
        {discount > 0 && <input placeholder={t('discountReason')} value={discReason} onChange={(e) => setDiscReason(e.target.value)} />}
        {(overLimit || overBill) && <p className="error">{overBill ? t('overBill') : t('overLimit')}</p>}
        {overStock.length > 0 && <p className={stockBlocked ? 'error' : 'warn-note'}>{stockMsg}{stockBlocked ? '' : ' — ' + t('adminOverStock')}</p>}

        <div className="label pay-label">{t('payment')}</div>
        <div className="pay-modes">
          {PAY_MODES.map((m) => {
            const blocked = m === 'UDHAAR' && !creditOk;
            return (
              <button key={m} className={'pay' + (payment === m ? ' on' : '')} disabled={blocked} onClick={() => setPayment(m)} title={blocked ? t('creditNotAllowed') : ''}>
                {t(m)}
              </button>
            );
          })}
        </div>
        {!creditOk && <div className="muted small">{t('creditNotAllowed')}</div>}
        {payment === 'CASH' && total > 0 && (
          <div className="cash-row">
            <label>{t('cashReceived')}
              <input inputMode="decimal" value={cashGiven} onChange={(e) => setCashGiven(e.target.value.replace(/[^0-9.]/g, ''))} />
            </label>
            {change != null && <div className={'change ' + (change < 0 ? 'bad' : 'good')}>{t('giveBack')}: {money(Math.max(change, 0))}{change < 0 ? ` (${money(change)})` : ''}</div>}
          </div>
        )}
        {qr && (
          <div className="upi-qr">
            <img src={qr} alt="UPI QR" />
            <div>{t('scanToPay')}<br /><b>{money(total)}</b><br /><span className="muted small">{upiId}</span></div>
          </div>
        )}
        <div className="total-row">
          <span>{t('total')}</span>
          <span className="total">{money(total)}</span>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="row-btns">
          <button className="btn ghost" onClick={resetAll} disabled={saving || cart.length === 0}>{t('clear')}</button>
          <button className="btn" onClick={holdBill} disabled={saving || cart.length === 0}>⏸ {t('hold')}</button>
          <button className="btn primary big" onClick={save} disabled={saving || cart.length === 0 || overLimit || overBill || needName || missingRate || stockBlocked}>
            {saving ? t('saving') : t('saveBill')}
          </button>
        </div>
      </section>
      {lines.length > 0 && !payVisible && (
        <button type="button" className="pay-mini no-print" aria-label={t("total") + " " + money(total)} onClick={() => payRef.current && payRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' })}>
          <span>{lines.length} {t('items')}</span><b>{money(total)}</b><span className="pay-mini-go">{t('saveBill')} ↓</span>
        </button>
      )}
    </div>
  );
}
