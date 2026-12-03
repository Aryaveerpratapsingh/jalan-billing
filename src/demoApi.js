// The DEMO plug: same screens, a pretend database kept in memory, with the
// same rules as the real one. Nothing is saved; reloading starts fresh.
// "Simulate no internet" (Help panel) makes every call fail like a lost connection.
import { todayIST } from './util.js';
import { setTypes } from './types.js';

export const isDemo = true;
const round2 = (n) => Math.round(n * 100) / 100;
const daysAgo = (n) => { const d = new Date(Date.now() - n * 864e5); return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); };

const db = {
  types: [
    { code: 'RETAIL', name: 'Retail', name_hi: 'खुदरा', sort_order: 1, active: true },
    { code: 'UPPER_BAZAR', name: 'Upper Bazar', name_hi: 'अपर बाज़ार', sort_order: 2, active: true },
    { code: 'DISTRIBUTOR', name: 'Distributor', name_hi: 'वितरक', sort_order: 3, active: true },
    { code: 'PANDRA', name: 'Pandra Shop', name_hi: 'पंडरा दुकान', sort_order: 4, active: true },
  ],
  factor: { RETAIL: 1.0, UPPER_BAZAR: 0.92, DISTRIBUTOR: 0.88, PANDRA: 0.95 },  // DUMMY rates
  rateOverride: {},                                                            // "pid|type" -> rate set by owner
  products: [
    { id: 1, name: 'Chana Besan', pack_size: '1 kg', unit: 'pcs', base: 120, pack_per_carton: 20, category: 'besan', barcode: null, active: true },
    { id: 2, name: 'Chana Besan', pack_size: '500 g', unit: 'pcs', base: 62, pack_per_carton: 40, category: 'besan', barcode: null, active: true },
    { id: 3, name: 'Chana Besan', pack_size: '200 g', unit: 'pcs', base: 26, pack_per_carton: null, category: 'besan', barcode: null, active: true },
    { id: 4, name: 'Sattu Pro', pack_size: '500 g', unit: 'pcs', base: 99, pack_per_carton: 24, category: 'sattu', barcode: null, active: true },
    { id: 5, name: 'Sattu Pro', pack_size: '200 g', unit: 'pcs', base: 45, pack_per_carton: null, category: 'sattu', barcode: null, active: true },
    { id: 6, name: 'Lal Ghora Special Sattu', pack_size: '500 g', unit: 'pcs', base: 70, pack_per_carton: null, category: 'lalghora', barcode: null, active: true },
    { id: 7, name: 'Lal Ghora Special Sattu', pack_size: '10 kg bag', unit: 'bag', base: 1300, pack_per_carton: null, category: 'lalghora', barcode: null, active: true },
    { id: 8, name: 'Maida', pack_size: '500 g', unit: 'pcs', base: 28, pack_per_carton: null, category: 'flour', barcode: null, active: true },
    { id: 9, name: 'Sooji', pack_size: '500 g', unit: 'pcs', base: 30, pack_per_carton: null, category: 'flour', barcode: null, active: true },
    { id: 10, name: 'Khaman Dhokla Mix', pack_size: '200 g', unit: 'pcs', base: 60, pack_per_carton: null, category: 'mix', barcode: null, active: true },
  ],
  customers: [
    { id: 1, name: 'Cash customer', phone: null, customer_type: 'RETAIL', credit_allowed: false, credit_limit: null, approved: true, active: true, past: 0 },
    { id: 2, name: 'Sharma Traders (DUMMY)', phone: '9000000001', customer_type: 'DISTRIBUTOR', credit_allowed: true, credit_limit: 20000, approved: true, active: true, past: 14 },
    { id: 3, name: 'Gupta Stores (DUMMY)', phone: '9000000002', customer_type: 'UPPER_BAZAR', credit_allowed: true, credit_limit: 5000, approved: true, active: true, past: 9 },
    { id: 4, name: 'Agarwal Kirana (DUMMY)', phone: null, customer_type: 'UPPER_BAZAR', credit_allowed: false, credit_limit: null, approved: true, active: true, past: 3 },
    { id: 5, name: 'Pandra Shop (JFM)', phone: null, customer_type: 'PANDRA', credit_allowed: true, credit_limit: null, approved: true, active: true, past: 20 },
    { id: 6, name: 'Shiv Mishthan Bhandar (DUMMY)', phone: null, customer_type: 'UPPER_BAZAR', credit_allowed: true, credit_limit: 8000, approved: true, active: true, past: 7 },
    { id: 7, name: 'Ramesh Kumar (DUMMY)', phone: '9000000003', customer_type: 'RETAIL', credit_allowed: false, credit_limit: null, approved: true, active: true, past: 5 },
    { id: 8, name: 'Sunita Devi (DUMMY)', phone: null, customer_type: 'RETAIL', credit_allowed: false, credit_limit: null, approved: true, active: true, past: 2 },
    { id: 9, name: 'Sharma General Store (DUMMY)', phone: null, customer_type: 'RETAIL', credit_allowed: false, credit_limit: null, approved: true, active: true, past: 1 },
  ],
  settings: { max_staff_discount_pct: 5, big_discount_alert_pct: 3, low_stock_level: 10, upi_id: 'jalan-demo@example', upi_name: 'Jalan Flour Mills (DEMO)' },
  schemes: [{ id: 1, name: 'Besan 1 kg: 10 + 1 free', product_id: 1, customer_type: null, buy_qty: 10, free_product_id: null, free_qty: 1, valid_from: daysAgo(30), valid_to: null, active: true }],
  salesmen: [
    { id: 1, name: 'Raju (DUMMY)', phone: '9000000011', rate_type: 'RETAIL', active: true },
    { id: 2, name: 'Sonu (DUMMY)', phone: null, rate_type: 'UPPER_BAZAR', active: true },
  ],
  stock: { 1: 100, 2: 100, 3: 100, 4: 100, 5: 100, 6: 8, 7: 20, 8: 100, 9: 100, 10: 60 },
  moves: [], bills: [], items: [], returns: [], payments: [], paycancel: {}, trips: [], tripMoves: [], settlements: {},
  closings: {}, problems: [], seq: 0,
};

const rate = (pid, type) => {
  const o = db.rateOverride[pid + '|' + type];
  if (o != null) return o;
  const p = db.products.find((x) => x.id === pid);
  const f = db.factor[type];
  return p && f ? round2(p.base * f) : null;
};

// Two old credit bills for Sharma Traders so the credit ledger and ageing have something to show
[[95, [[1, 30], [4, 10]]], [40, [[1, 20], [4, 12]]]].forEach(([d, lines], i) => {
  db.seq += 1;
  const items = lines.map(([pid, qty]) => { const r = rate(pid, 'DISTRIBUTOR'); return { bill_id: db.seq, product_id: pid, qty, rate: r, amount: round2(qty * r), is_free: false }; });
  const total = round2(items.reduce((s2, it) => s2 + it.amount, 0));
  db.bills.push({ id: db.seq, bill_no: 'JFM/26-27/' + String(db.seq).padStart(6, '0'), bill_time: new Date(Date.now() - d * 864e5).toISOString(),
    bill_date: daysAgo(d), customer_id: 2, customer_type: 'DISTRIBUTOR', customer_name: 'Sharma Traders (DUMMY)', billed_by_name: 'Counter staff (demo)',
    payment_mode: 'UDHAAR', subtotal: total, discount: 0, discount_reason: null, total, status: 'ACTIVE', cancel_reason: null, client_ref: 'seed' + i, offline_at: null });
  db.items.push(...items);
});
db.payments.push({ id: 1, customer_id: 2, amount: 2000, mode: 'CASH', note: 'part payment', pay_date: daysAgo(20) });

let session = null;
let profile = null;
let offline = false;
const listeners = new Set();
const emit = () => listeners.forEach((cb) => cb(session));
const fail = (msg) => { throw new Error(msg); };
const pause = async () => {
  await new Promise((r) => setTimeout(r, 150));
  if (offline) { const e = new Error('TypeError: Failed to fetch'); e.isOffline = true; throw e; }
};
const isBoss = () => profile && ['cma', 'owner'].includes(profile.role);
const needStaff = () => { if (!profile) fail('Not allowed: please log in with an active staff account'); };
const needBoss = (what) => { if (!isBoss()) fail(what || 'Only the CMA or owner can do this'); };
const cleanName = (s) => (s || '').trim().replace(/\s+/g, ' ');
const typeActive = (code) => { const x = db.types.find((y) => y.code === code); return !!(x && x.active); };
const publishTypes = () => { const list = db.types.map((x) => ({ ...x })); setTypes(list); return list; };
const dayClosed = (d) => !!db.closings[d || todayIST()];
const stockMove = (product_id, qty, reason, note) => { db.stock[product_id] = round2((db.stock[product_id] || 0) + qty); db.moves.push({ product_id, qty, reason, note, at: new Date().toISOString() }); };

export function setSimulatedOffline(v) { offline = !!v; }
export function getSimulatedOffline() { return offline; }

// ---------- login ----------
export async function getSession() { return session; }
export function onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }
export async function signInAs(role) {
  profile = role === 'owner' ? { full_name: 'Titu (demo)', role: 'owner', active: true } : { full_name: 'Counter staff (demo)', role: 'staff', active: true };
  session = { user: { id: role } };
  emit();
}
export async function signIn() { fail('Invalid login credentials'); }
export async function signOut() { session = null; profile = null; emit(); }
export async function getMyProfile() { await pause(); return profile; }
export async function ping() { await pause(); return true; }

// ---------- catalog ----------
const billsFor = (cid) => db.bills.filter((b) => b.customer_id === cid && b.status === 'ACTIVE' && b.bill_date >= daysAgo(90)).length;
export async function loadCatalog() {
  await pause();
  const types = publishTypes();
  return {
    customers: db.customers.filter((c) => c.active).map(({ past, ...c }) => ({ ...c, bills_90d: past + billsFor(c.id) }))
      .sort((a, b) => b.bills_90d - a.bills_90d || a.name.localeCompare(b.name)),
    products: db.products.filter((p) => p.active).map(({ base, ...p }) => p),
    prices: db.products.flatMap((p) => Object.keys(db.factor).map((tp) => ({ product_id: p.id, customer_type: tp, rate: rate(p.id, tp) }))),
    stock: Object.entries(db.stock).map(([id, qty]) => ({ product_id: Number(id), qty })),
    types, schemes: db.schemes.filter((s) => s.active).map((s) => ({ ...s })), settings: { ...db.settings },
    maxStaffDiscountPct: db.settings.max_staff_discount_pct,
  };
}

// ---------- ledger helpers ----------
function ledgerFor(c) {
  const billed = db.bills.filter((b) => b.customer_id === c.id && b.status === 'ACTIVE' && b.payment_mode === 'UDHAAR')
    .sort((a, b) => a.bill_date.localeCompare(b.bill_date) || a.id - b.id);
  const paid = db.payments.filter((p) => p.customer_id === c.id && !db.paycancel[p.id]).reduce((s, p) => s + p.amount, 0)
    + db.returns.filter((r) => r.refund_mode === 'CREDIT' && db.bills.find((b) => b.id === r.bill_id).customer_id === c.id).reduce((s, r) => s + r.amount, 0);
  let cum = 0;
  const buckets = { due_0_30: 0, due_31_60: 0, due_61_90: 0, due_over_90: 0 };
  let oldest = null;
  const today = new Date(todayIST());
  billed.forEach((b) => {
    cum += b.total;
    const due = Math.max(0, Math.min(b.total, cum - paid));
    if (due > 0) {
      const age = Math.round((today - new Date(b.bill_date)) / 864e5);
      const k = age <= 30 ? 'due_0_30' : age <= 60 ? 'due_31_60' : age <= 90 ? 'due_61_90' : 'due_over_90';
      buckets[k] = round2(buckets[k] + due);
      if (!oldest) oldest = b.bill_date;
    }
  });
  const pays = db.payments.filter((p) => p.customer_id === c.id && !db.paycancel[p.id]).map((p) => p.pay_date).sort();
  return { customer_id: c.id, name: c.name, customer_type: c.customer_type, phone: c.phone, credit_allowed: c.credit_allowed,
    credit_limit: c.credit_limit, active: c.active, credit_billed: round2(cum), paid_or_returned: round2(paid), balance: round2(cum - paid),
    ...buckets, oldest_due_date: oldest, last_payment_date: pays.length ? pays[pays.length - 1] : null };
}

// ---------- bills ----------
export async function createBill({ customerId, newCustomer, paymentMode, items, discount, discountReason, clientRef, offlineAt }) {
  await pause();
  needStaff();
  if (clientRef) { const same = db.bills.find((b) => b.client_ref === clientRef); if (same) return { ...same }; }
  if (offlineAt && (new Date(offlineAt) < Date.now() - 18 * 3600e3)) fail('Offline bill is too old to send. Ask the owner.');
  if (!['CASH', 'UPI', 'UDHAAR'].includes(paymentMode)) fail('Payment mode must be CASH, UPI or UDHAAR');
  if (!items || items.length === 0) fail('The bill has no items');
  const day = offlineAt ? new Date(offlineAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : todayIST();
  if (dayClosed(day)) fail("Today's day-end is already closed. Ask the owner to reopen it.");

  let cust;
  if (customerId) {
    cust = db.customers.find((c) => c.id === customerId && c.active);
    if (!cust) fail('Customer not found or inactive');
  } else {
    const name = cleanName(newCustomer && newCustomer.name);
    if (!name) fail('Choose a customer or type a name');
    const type = (newCustomer && newCustomer.type) || 'RETAIL';
    if (!typeActive(type)) fail('Unknown customer type ' + type);
    cust = db.customers.find((c) => c.name.toLowerCase() === name.toLowerCase() && c.customer_type === type);
    if (!cust) {
      cust = { id: Math.max(...db.customers.map((c) => c.id)) + 1, name, phone: (newCustomer && newCustomer.phone) || null, customer_type: type,
        credit_allowed: false, credit_limit: null, approved: type === 'RETAIL' || isBoss(), active: true, past: 0 };
      db.customers.push(cust);
    }
  }
  if (paymentMode === 'UDHAAR' && !(cust.credit_allowed && cust.approved)) fail('Udhaar is not allowed for ' + cust.name);

  const lines = items.map((it) => {
    if (!(Number(it.qty) > 0)) fail('Quantity must be more than 0');
    const r = rate(it.product_id, cust.customer_type);
    if (r == null) fail('No rate set for product');
    return { product_id: it.product_id, qty: Number(it.qty), rate: r, amount: round2(Number(it.qty) * r), is_free: false };
  });
  const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0));
  const disc = round2(Number(discount || 0));
  if (disc < 0) fail('Discount cannot be negative');
  if (disc > subtotal) fail('Discount cannot be more than the bill amount');
  if (profile.role === 'staff') {
    const pct = db.settings.max_staff_discount_pct;
    if (disc > round2(subtotal * pct / 100)) fail(`Discount above ${pct} percent needs the owner or CMA`);
  }
  if (paymentMode === 'UDHAAR' && cust.credit_limit != null && profile.role === 'staff') {
    const bal = ledgerFor(cust).balance;
    if (bal + subtotal - disc > cust.credit_limit) fail(`Credit limit crossed for ${cust.name}: limit ${cust.credit_limit}, already due ${bal}`);
  }

  db.seq += 1;
  const bill = {
    id: db.seq, bill_no: 'JFM/26-27/' + String(db.seq).padStart(6, '0'), bill_time: new Date().toISOString(), bill_date: day,
    customer_id: cust.id, customer_type: cust.customer_type, customer_name: cust.name, billed_by_name: profile.full_name,
    payment_mode: paymentMode, subtotal, discount: disc, discount_reason: disc > 0 && discountReason ? discountReason : null,
    total: round2(subtotal - disc), status: 'ACTIVE', cancel_reason: null, client_ref: clientRef || null, offline_at: offlineAt || null,
  };
  db.bills.push(bill);
  lines.forEach((l) => {
    db.items.push({ ...l, bill_id: bill.id });
    stockMove(l.product_id, -l.qty, 'SALE');
    db.schemes.filter((s) => s.active && s.product_id === l.product_id && (!s.customer_type || s.customer_type === cust.customer_type)
      && s.valid_from <= day && (!s.valid_to || s.valid_to >= day)).forEach((s) => {
      const sets = Math.floor(l.qty / s.buy_qty);
      if (sets > 0) {
        const fp = s.free_product_id || s.product_id;
        db.items.push({ bill_id: bill.id, product_id: fp, qty: sets * s.free_qty, rate: 0, amount: 0, is_free: true });
        stockMove(fp, -(sets * s.free_qty), 'SALE', 'Free: ' + s.name);
      }
    });
  });
  return { ...bill };
}
export async function getBillItems(billId) {
  await pause();
  return db.items.filter((i) => i.bill_id === billId).map(({ bill_id, ...i }) => i);
}
export async function listBillsForDate(date) {
  await pause();
  return db.bills.filter((b) => b.bill_date === date).sort((a, b) => b.id - a.id)
    .map((b) => ({ ...b, customer_approved: db.customers.find((c) => c.id === b.customer_id).approved }));
}
export async function cancelBill(billId, reason) {
  await pause();
  needBoss('Only the CMA or owner can cancel a bill');
  if (!reason || !reason.trim()) fail('A reason is required to cancel a bill');
  const b = db.bills.find((x) => x.id === billId);
  if (!b) fail('Bill not found');
  if (b.status === 'CANCELLED') fail('Bill ' + b.bill_no + ' is already cancelled');
  if (dayClosed(b.bill_date)) fail('The day is already closed. Ask the owner to reopen it first.');
  db.items.filter((i) => i.bill_id === billId).forEach((i) => stockMove(i.product_id, i.qty, 'CANCEL'));
  b.status = 'CANCELLED'; b.cancel_reason = reason; b.cancelled_at = new Date().toISOString();
  return { ...b };
}
export async function usualItems(customerId) {
  await pause();
  const map = {};
  db.bills.filter((b) => b.customer_id === customerId && b.status === 'ACTIVE').forEach((b) => {
    db.items.filter((i) => i.bill_id === b.id && !i.is_free).forEach((i) => {
      map[i.product_id] = map[i.product_id] || { product_id: i.product_id, times: 0, qty: 0 };
      map[i.product_id].times += 1; map[i.product_id].qty += i.qty;
    });
  });
  const list = Object.values(map).sort((a, b) => b.times - a.times || b.qty - a.qty).slice(0, 8);
  if (list.length === 0 && customerId === 2) return [{ product_id: 1, times: 9, qty: 200 }, { product_id: 4, times: 6, qty: 96 }, { product_id: 7, times: 3, qty: 6 }];
  return list;
}
export async function lastBillItems(customerId) {
  await pause();
  const b = db.bills.filter((x) => x.customer_id === customerId && x.status === 'ACTIVE').sort((a, c) => c.id - a.id)[0];
  if (!b) return customerId === 2 ? [{ product_id: 1, qty: 20 }, { product_id: 4, qty: 12 }] : [];
  return db.items.filter((i) => i.bill_id === b.id && !i.is_free).map((i) => ({ product_id: i.product_id, qty: i.qty }));
}
export async function getBillReturns(billId) { await pause(); return db.returns.filter((r) => r.bill_id === billId).map((r) => ({ ...r })); }
export async function returnItems(billId, items, reason, refundMode, restock) {
  await pause();
  needBoss('Only the CMA or owner can take back items');
  if (!reason || !reason.trim()) fail('A reason is required');
  if (dayClosed()) fail("Today's day-end is already closed. Ask the owner to reopen it.");
  const b = db.bills.find((x) => x.id === billId);
  if (!b || b.status !== 'ACTIVE') fail('Bill not found or cancelled');
  if (!items || items.length === 0) fail('Choose what is coming back');
  const out = [];
  items.forEach(({ product_id, qty }) => {
    const sold = db.items.filter((i) => i.bill_id === billId && i.product_id === product_id && !i.is_free);
    const done = db.returns.filter((r) => r.bill_id === billId && r.product_id === product_id).reduce((s, r) => s + r.qty, 0);
    const soldQty = sold.reduce((s, i) => s + i.qty, 0);
    if (!(qty > 0)) fail('Quantity must be more than 0');
    if (!sold.length || qty > soldQty - done) fail('Cannot take back more than was sold on this bill');
    const r = Math.max(...sold.map((i) => i.rate));
    const row = { bill_id: billId, product_id, qty, amount: round2(qty * r * (b.subtotal > 0 ? b.total / b.subtotal : 1)), refund_mode: refundMode,
      restocked: !!restock, reason: reason.trim(), return_date: todayIST(), created_at: new Date().toISOString() };
    db.returns.push(row); out.push(row);
    if (restock) stockMove(product_id, qty, 'RETURN', reason);
  });
  return out;
}

// ---------- customers and types ----------
export async function approveCustomer(customerId) {
  await pause();
  needBoss('Only the CMA or owner can approve a customer');
  const c = db.customers.find((x) => x.id === customerId);
  if (c) c.approved = true;
}
export async function listCustomerTypes() { await pause(); return publishTypes(); }
export async function addCustomerType(name, nameHi, copyFrom) {
  await pause();
  needBoss('Only the CMA or owner can change customer types');
  const n = cleanName(name); const hi = (nameHi || '').trim();
  if (!n || !hi) fail('Customer type name is required in English and Hindi');
  if (db.types.some((x) => x.name.toLowerCase() === n.toLowerCase())) fail('A customer type with this name already exists');
  if (!db.types.some((x) => x.code === copyFrom)) fail('Choose which type to copy rates from');
  const base = n.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'TYPE';
  let code = base;
  for (let i = 2; db.types.some((x) => x.code === code); i += 1) code = base + '_' + i;
  const row = { code, name: n, name_hi: hi, sort_order: Math.max(...db.types.map((x) => x.sort_order)) + 1, active: true };
  db.types.push(row);
  db.factor[code] = db.factor[copyFrom];
  db.products.forEach((p) => { const o = db.rateOverride[p.id + '|' + copyFrom]; if (o != null) db.rateOverride[p.id + '|' + code] = o; });
  publishTypes();
  return { ...row };
}
export async function updateCustomerType(code, fields) {
  await pause();
  needBoss('Only the CMA or owner can change customer types');
  const x = db.types.find((y) => y.code === code);
  if (!x) fail('Unknown customer type ' + code);
  const next = { ...x, ...fields };
  next.name = cleanName(next.name);
  next.name_hi = (next.name_hi || '').trim() || null;
  if (!next.name) fail('Customer type name is required');
  if (db.types.some((y) => y.code !== code && y.name.toLowerCase() === next.name.toLowerCase())) fail('duplicate key value violates unique constraint "customer_types_name_uniq"');
  if (x.active && !next.active) {
    const n = db.customers.filter((c) => c.customer_type === code && c.active).length;
    if (n > 0) fail(`This customer type still has ${n} active customers. Move them to another type first.`);
  }
  Object.assign(x, next);
  publishTypes();
}
export async function listAllCustomers() { await pause(); return db.customers.map(({ past, ...c }) => ({ ...c })).sort((a, b) => a.name.localeCompare(b.name)); }
export async function updateCustomer(id, fields) {
  await pause();
  needBoss('Only the CMA or owner can edit a customer');
  const c = db.customers.find((x) => x.id === id);
  if (!c) fail('Customer not found');
  const next = { ...c, ...fields };
  if ('name' in fields) next.name = cleanName(fields.name);
  if (!next.name) fail('Choose a customer or type a name');
  if (next.active && !typeActive(next.customer_type)) fail('That customer type has been removed');
  if (db.customers.some((x) => x.id !== id && x.customer_type === next.customer_type && x.name.toLowerCase() === next.name.toLowerCase())) {
    fail('duplicate key value violates unique constraint "customers_name_type_uniq"');
  }
  Object.assign(c, next);
}

// ---------- credit ledger ----------
export async function listLedger() {
  await pause();
  return db.customers.map(ledgerFor).sort((a, b) => b.balance - a.balance);
}
export async function customerStatement(customerId) {
  await pause();
  return {
    bills: db.bills.filter((b) => b.customer_id === customerId && b.status === 'ACTIVE' && b.payment_mode === 'UDHAAR')
      .map((b) => ({ id: b.id, bill_no: b.bill_no, bill_date: b.bill_date, total: b.total })),
    payments: db.payments.filter((p) => p.customer_id === customerId).map((p) => ({ ...p, cancelled: !!db.paycancel[p.id], cancel_reason: db.paycancel[p.id] })),
    returns: db.returns.filter((r) => r.refund_mode === 'CREDIT' && db.bills.find((b) => b.id === r.bill_id).customer_id === customerId)
      .map((r) => ({ amount: r.amount, return_date: r.return_date, reason: r.reason, bill_no: db.bills.find((b) => b.id === r.bill_id).bill_no })),
  };
}
export async function recordPayment(customerId, amount, mode, note) {
  await pause();
  needStaff();
  if (!(Number(amount) > 0)) fail('Amount must be more than 0');
  if (!['CASH', 'UPI', 'CHEQUE', 'BANK'].includes(mode)) fail('Payment mode must be CASH, UPI, CHEQUE or BANK');
  if (dayClosed()) fail("Today's day-end is already closed. Ask the owner to reopen it.");
  const p = { id: db.payments.length + 1, customer_id: customerId, amount: round2(Number(amount)), mode, note: note || null, pay_date: todayIST() };
  db.payments.push(p);
  return { ...p };
}
export async function cancelPayment(paymentId, reason) {
  await pause();
  needBoss('Only the CMA or owner can cancel a payment');
  if (!reason || !reason.trim()) fail('A reason is required');
  const p = db.payments.find((x) => x.id === paymentId);
  if (!p) fail('Payment not found');
  if (db.paycancel[paymentId]) fail('Payment already cancelled');
  if (dayClosed(p.pay_date)) fail('That day is already closed. Ask the owner to reopen it first.');
  db.paycancel[paymentId] = reason.trim();
}

// ---------- salesman ----------
export async function listSalesmen() { await pause(); return db.salesmen.map((s) => ({ ...s })); }
export async function addSalesman(fields) {
  await pause();
  needBoss('Only the CMA or owner can edit a salesman');
  if (!cleanName(fields.name)) fail('Name is required');
  if (db.salesmen.some((s) => s.name.toLowerCase() === cleanName(fields.name).toLowerCase())) fail('duplicate key value violates unique constraint "salesmen_name_uniq"');
  db.salesmen.push({ id: db.salesmen.length + 1, active: true, rate_type: 'RETAIL', phone: null, ...fields, name: cleanName(fields.name) });
}
export async function updateSalesman(id, fields) {
  await pause();
  needBoss('Only the CMA or owner can edit a salesman');
  Object.assign(db.salesmen.find((s) => s.id === id), fields);
}
export async function tripsForDate(date) {
  await pause();
  return db.trips.filter((t) => t.trip_date === date).map((t) => ({
    ...t, trip_moves: db.tripMoves.filter((m) => m.trip_id === t.id).map((m) => ({ ...m })), settlement: db.settlements[t.id] || null,
  }));
}
export async function tripLoad(salesmanId, items) {
  await pause();
  needStaff();
  if (dayClosed()) fail("Today's day-end is already closed. Ask the owner to reopen it.");
  if (!items || !items.length) fail('The load has no items');
  let t = db.trips.find((x) => x.salesman_id === salesmanId && x.trip_date === todayIST() && !db.settlements[x.id]);
  if (!t) { t = { id: db.trips.length + 1, salesman_id: salesmanId, trip_date: todayIST() }; db.trips.push(t); }
  items.forEach(({ product_id, qty }) => {
    if (!(qty > 0)) fail('Quantity must be more than 0');
    db.tripMoves.push({ trip_id: t.id, product_id, qty, kind: 'OUT' });
    stockMove(product_id, -qty, 'SALESMAN_OUT');
  });
  return { ...t };
}
export async function tripSettle(tripId, returns, cash, upi, credit, creditDetails, note) {
  await pause();
  needStaff();
  if (db.settlements[tripId]) fail('This trip is already settled');
  if (dayClosed()) fail("Today's day-end is already closed. Ask the owner to reopen it.");
  if (cash < 0 || upi < 0 || credit < 0) fail('Amounts cannot be negative');
  const t = db.trips.find((x) => x.id === tripId);
  const sm = db.salesmen.find((s) => s.id === t.salesman_id);
  const outOf = (pid) => db.tripMoves.filter((m) => m.trip_id === tripId && m.product_id === pid && m.kind === 'OUT').reduce((s, m) => s + m.qty, 0);
  (returns || []).forEach(({ product_id, qty }) => { if (qty > outOf(product_id)) fail('Cannot return more than was loaded'); });
  (returns || []).forEach(({ product_id, qty }) => {
    if (qty > 0) { db.tripMoves.push({ trip_id: tripId, product_id, qty, kind: 'RETURN' }); stockMove(product_id, qty, 'SALESMAN_RETURN'); }
  });
  const sold = {};
  db.tripMoves.filter((m) => m.trip_id === tripId).forEach((m) => { sold[m.product_id] = (sold[m.product_id] || 0) + (m.kind === 'OUT' ? m.qty : -m.qty); });
  const expected = round2(Object.entries(sold).reduce((s, [pid, q]) => s + (q > 0 ? round2(q * rate(Number(pid), sm.rate_type)) : 0), 0));
  const row = { trip_id: tripId, expected_value: expected, cash: round2(cash), upi: round2(upi), credit_amount: round2(credit),
    credit_details: creditDetails || null, note: note || null, difference: round2(cash + upi + credit - expected), settled_at: new Date().toISOString() };
  db.settlements[tripId] = row;
  return { ...row };
}

// ---------- stock ----------
export async function stockIn(productId, qty) {
  await pause();
  needStaff();
  if (!(Number(qty) > 0)) fail('Quantity must be more than 0');
  if (!db.products.find((p) => p.id === productId && p.active)) fail('Product not found or inactive');
  stockMove(productId, Number(qty), 'STOCK_IN');
}
export async function recordDamage(productId, qty, reason) {
  await pause();
  needStaff();
  if (!(Number(qty) > 0)) fail('Quantity must be more than 0');
  if (!reason || !reason.trim()) fail('A reason is required');
  stockMove(productId, -Number(qty), 'DAMAGE', reason.trim());
}
export async function getStock() {
  await pause();
  return db.products.map((p) => ({ product_id: p.id, name: p.name, pack_size: p.pack_size, unit: p.unit, qty: db.stock[p.id] || 0 }));
}

// ---------- day close ----------
function summary(date) {
  const b = db.bills.filter((x) => x.bill_date === date && x.status === 'ACTIVE');
  const sum = (arr) => round2(arr.reduce((s, x) => s + x, 0));
  return {
    count: b.length,
    cashBills: sum(b.filter((x) => x.payment_mode === 'CASH').map((x) => x.total)),
    upi: sum(b.filter((x) => x.payment_mode === 'UPI').map((x) => x.total)),
    udhaar: sum(b.filter((x) => x.payment_mode === 'UDHAAR').map((x) => x.total)),
    cashPayments: sum(db.payments.filter((p) => p.pay_date === date && p.mode === 'CASH' && !db.paycancel[p.id]).map((p) => p.amount)),
    cashRefunds: sum(db.returns.filter((r) => r.return_date === date && r.refund_mode === 'CASH').map((r) => r.amount)),
    salesmanCash: sum(db.trips.filter((t) => t.trip_date === date && db.settlements[t.id]).map((t) => db.settlements[t.id].cash)),
  };
}
export async function getDaySummary(date) { await pause(); return summary(date); }
export async function getDayClosing(date) { await pause(); return db.closings[date] || null; }
export async function closeDay(countedCash, note) {
  await pause();
  needStaff();
  if (countedCash == null || Number(countedCash) < 0 || Number.isNaN(Number(countedCash))) fail('Enter the cash counted in the galla');
  const today = todayIST();
  if (db.closings[today]) fail('Today is already closed');
  const s = summary(today);
  const expected = round2(s.cashBills + s.cashPayments + s.salesmanCash - s.cashRefunds);
  const row = { close_date: today, bills_count: s.count, expected_cash: expected, counted_cash: Number(countedCash),
    difference: round2(Number(countedCash) - expected), upi_total: s.upi, udhaar_total: s.udhaar, note: note || null,
    cash_bills: s.cashBills, cash_payments: s.cashPayments, cash_refunds: s.cashRefunds, salesman_cash: s.salesmanCash, closed_at: new Date().toISOString() };
  db.closings[today] = row;
  return row;
}
export async function reopenDay(date) {
  await pause();
  if (!profile || profile.role !== 'owner') fail('Only the owner can reopen a closed day');
  if (!db.closings[date]) fail('That day was not closed');
  delete db.closings[date];
}

// ---------- owner / CMA: products, rates, schemes, settings ----------
export async function listProducts() { await pause(); return db.products.map(({ base, ...p }) => ({ ...p })); }
export async function addProduct(fields) {
  await pause();
  needBoss('Only the CMA or owner can edit products');
  if (db.products.some((p) => p.name === fields.name && p.pack_size === fields.pack_size)) fail('duplicate key value violates unique constraint "products_name_pack_size_key"');
  const id = Math.max(...db.products.map((p) => p.id)) + 1;
  db.products.push({ id, unit: 'pcs', pack_per_carton: null, category: null, barcode: null, active: true, ...fields, base: 0 });
  db.stock[id] = 0;
  Object.keys(db.factor).forEach((tp) => { db.rateOverride[id + '|' + tp] = null; });
}
export async function updateProduct(id, fields) {
  await pause();
  needBoss('Only the CMA or owner can edit products');
  if (fields.barcode && db.products.some((p) => p.id !== id && p.barcode === fields.barcode)) fail('duplicate key value violates unique constraint "products_barcode_uniq"');
  Object.assign(db.products.find((p) => p.id === id), fields);
}
export async function allPrices() {
  await pause();
  return db.products.flatMap((p) => db.types.map((tp) => ({ product_id: p.id, customer_type: tp.code, rate: rate(p.id, tp.code) }))).filter((x) => x.rate != null);
}
export async function setRate(productId, type, value) {
  await pause();
  needBoss('Only the CMA or owner can change rates');
  if (!(Number(value) > 0)) fail('Rate must be more than 0');
  db.rateOverride[productId + '|' + type] = round2(Number(value));
}
export async function listSchemes() { await pause(); return db.schemes.map((s) => ({ ...s })).sort((a, b) => b.id - a.id); }
export async function addScheme(fields) {
  await pause();
  needBoss('Only the CMA or owner can change schemes');
  db.schemes.push({ id: db.schemes.length + 1, customer_type: null, free_product_id: null, valid_from: todayIST(), valid_to: null, active: true, ...fields });
}
export async function updateScheme(id, fields) {
  await pause();
  needBoss('Only the CMA or owner can change schemes');
  Object.assign(db.schemes.find((s) => s.id === id), fields);
}
export async function getSettings() { await pause(); return { ...db.settings }; }
export async function updateSetting(key, value) {
  await pause();
  if (!profile || profile.role !== 'owner') fail('Only the owner can change settings');
  db.settings[key] = value;
}

// ---------- alerts, problem reports, backup ----------
export async function listAlerts() {
  await pause();
  const out = [];
  const week = Date.now() - 7 * 864e5;
  db.bills.forEach((b) => {
    if (b.status === 'CANCELLED') out.push({ kind: 'CANCELLED_BILL', at: b.cancelled_at || b.bill_time, title: b.bill_no, detail: `${b.customer_name} · ${b.cancel_reason}`, amount: b.total });
    if (b.status === 'ACTIVE' && b.discount > 0 && b.discount * 100 / b.subtotal >= db.settings.big_discount_alert_pct) out.push({ kind: 'BIG_DISCOUNT', at: b.bill_time, title: b.bill_no, detail: `${b.customer_name} · ${b.billed_by_name} · ${b.discount_reason || ''}`, amount: b.discount });
    if (b.offline_at) out.push({ kind: 'LATE_SYNC', at: b.bill_time, title: b.bill_no, detail: `${b.customer_name} · ${b.billed_by_name}`, amount: b.total });
  });
  Object.values(db.closings).forEach((d) => { if (d.difference < 0) out.push({ kind: 'CASH_SHORT', at: d.closed_at, title: d.close_date, detail: d.note || '', amount: d.difference }); });
  Object.values(db.settlements).forEach((s) => {
    if (s.difference < 0) { const t = db.trips.find((x) => x.id === s.trip_id); out.push({ kind: 'SALESMAN_SHORT', at: s.settled_at, title: db.salesmen.find((m) => m.id === t.salesman_id).name, detail: s.note || '', amount: s.difference }); }
  });
  db.products.forEach((p) => { if (p.active && (db.stock[p.id] || 0) <= db.settings.low_stock_level) out.push({ kind: 'LOW_STOCK', at: new Date().toISOString(), title: `${p.name} ${p.pack_size}`, detail: '', amount: db.stock[p.id] || 0 }); });
  db.customers.forEach((c) => {
    if (c.active && !c.approved) out.push({ kind: 'PENDING_CUSTOMER', at: new Date().toISOString(), title: c.name, detail: c.customer_type, amount: null });
    const l = ledgerFor(c);
    if (c.active && c.credit_limit != null && l.balance > c.credit_limit) out.push({ kind: 'CREDIT_OVER_LIMIT', at: new Date().toISOString(), title: c.name, detail: '', amount: l.balance });
    if (l.due_over_90 > 0) out.push({ kind: 'OVERDUE_90', at: new Date().toISOString(), title: c.name, detail: '', amount: l.due_over_90 });
  });
  db.problems.filter((r) => r.status === 'OPEN').forEach((r) => out.push({ kind: 'PROBLEM_REPORT', at: r.created_at, title: r.reporter_name, detail: r.message, amount: null }));
  db.moves.filter((m) => m.reason === 'DAMAGE' && new Date(m.at) > week).forEach((m) => {
    const p = db.products.find((x) => x.id === m.product_id);
    out.push({ kind: 'DAMAGE', at: m.at, title: `${p.name} ${p.pack_size}`, detail: m.note, amount: -m.qty });
  });
  db.returns.forEach((r) => {
    const p = db.products.find((x) => x.id === r.product_id);
    out.push({ kind: 'RETURN', at: r.created_at, title: db.bills.find((b) => b.id === r.bill_id).bill_no, detail: `${p.name} ${p.pack_size} · ${r.reason}`, amount: r.amount });
  });
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
export async function reportProblem(report) {
  await pause();
  needStaff();
  db.problems.push({ id: db.problems.length + 1, status: 'OPEN', created_at: new Date().toISOString(), ...report });
}
export async function listProblems() { await pause(); return db.problems.map((p) => ({ ...p })).reverse(); }
export async function markProblemFixed(id) {
  await pause();
  needBoss();
  db.problems.find((p) => p.id === id).status = 'FIXED';
}
export async function exportData(from, to) {
  await pause();
  const inRange = (d) => d >= from && d <= to;
  return {
    bills: db.bills.filter((b) => inRange(b.bill_date)).map((b) => ({ ...b, bill_items: db.items.filter((i) => i.bill_id === b.id) })),
    payments: db.payments.filter((p) => inRange(p.pay_date)).map((p) => ({ ...p, customers: { name: db.customers.find((c) => c.id === p.customer_id).name }, payment_cancellations: db.paycancel[p.id] ? { reason: db.paycancel[p.id] } : null })),
    returns: db.returns.filter((r) => inRange(r.return_date)).map((r) => ({ ...r, bills: { bill_no: db.bills.find((b) => b.id === r.bill_id).bill_no } })),
  };
}
