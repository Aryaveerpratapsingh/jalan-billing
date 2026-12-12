// The DEMO plug: same screens, a pretend database kept in memory, with the
// same rules as the real one. Nothing is saved; reloading starts fresh.
// "Simulate no internet" (Help panel) makes every call fail like a lost connection.
import { computeBill, gstMode } from './gst.js';
import { todayIST } from './util.js';
import { APP, IS_POS, IS_ALL } from './appmode.js';
import { setTypes } from './types.js';

export const isDemo = true;
const round2 = (n) => Math.round(n * 100) / 100;
const ddmmyy = (day) => day.slice(8, 10) + day.slice(5, 7) + day.slice(2, 4);
// Bill number restarts every day: JFM/DDMMYY/NNN (CMA, 4 Dec 2026)
const dayCounters = {};
const nextBillNo = (day) => { dayCounters[day] = (dayCounters[day] || 0) + 1; return 'JFM/' + ddmmyy(day) + '/' + String(dayCounters[day]).padStart(3, '0'); };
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
    { id: 1, name: 'Chana Besan', pack_size: '1 kg', unit: 'pcs', base: 120, pack_per_carton: 20, category: 'besan', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 2, name: 'Chana Besan', pack_size: '500 g', unit: 'pcs', base: 62, pack_per_carton: 40, category: 'besan', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 3, name: 'Chana Besan', pack_size: '200 g', unit: 'pcs', base: 26, pack_per_carton: null, category: 'besan', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 4, name: 'Sattu Pro', pack_size: '500 g', unit: 'pcs', base: 99, pack_per_carton: 24, category: 'sattu', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 5, name: 'Sattu Pro', pack_size: '200 g', unit: 'pcs', base: 45, pack_per_carton: null, category: 'sattu', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 6, name: 'Lal Ghora Special Sattu', pack_size: '500 g', unit: 'pcs', base: 70, pack_per_carton: null, category: 'lalghora', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 7, name: 'Lal Ghora Special Sattu', pack_size: '10 kg bag', unit: 'bag', base: 1300, pack_per_carton: null, category: 'lalghora', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 8, name: 'Maida', pack_size: '500 g', unit: 'pcs', base: 28, pack_per_carton: null, category: 'flour', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 9, name: 'Sooji', pack_size: '500 g', unit: 'pcs', base: 30, pack_per_carton: null, category: 'flour', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 10, name: 'Khaman Dhokla Mix', pack_size: '200 g', unit: 'pcs', base: 60, pack_per_carton: null, category: 'mix', barcode: null, active: true, gst_rate: 5, hsn_code: null },
    { id: 11, name: 'Besan', pack_size: '10 kg', unit: 'kg', base: 101, pack_per_carton: null, category: 'besan', barcode: null, active: true, gst_rate: 5, hsn_code: null },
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
  settings: { max_staff_discount_pct: 5, big_discount_alert_pct: 3, low_stock_level: 10, big_expense_alert: 500, upi_id: 'jalan-demo@example', upi_name: 'Jalan Flour Mills (DEMO)', monthly_target: 150000, gst_mode: 'ADD', round_bills: 1 },
  schemes: [{ id: 1, name: 'Besan 1 kg: 10 + 1 free', product_id: 1, customer_type: null, buy_qty: 10, free_product_id: null, free_qty: 1, valid_from: daysAgo(30), valid_to: null, active: true }],
  salesmen: [
    { id: 1, name: 'Raju (DUMMY)', phone: '9000000011', rate_type: 'RETAIL', active: true },
    { id: 2, name: 'Sonu (DUMMY)', phone: null, rate_type: 'UPPER_BAZAR', active: true },
  ],
  stock: { 1: 100, 2: 100, 3: 100, 4: 100, 5: 100, 6: 8, 7: 20, 8: 100, 9: 100, 10: 60, 11: 500 },
  moves: [], bills: [], items: [], returns: [], payments: [], paycancel: {}, trips: [], tripMoves: [], settlements: {},
  closings: {}, problems: [], seq: 0, expenses: [],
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
  db.bills.push({ id: db.seq, bill_no: nextBillNo(daysAgo(d)), bill_time: new Date(Date.now() - d * 864e5).toISOString(),
    bill_date: daysAgo(d), customer_id: 2, customer_type: 'DISTRIBUTOR', customer_name: 'Sharma Traders (DUMMY)', billed_by_name: 'Counter staff (demo)',
    payment_mode: 'UDHAAR', subtotal: total, discount: 0, discount_reason: null, total, status: 'ACTIVE', cancel_reason: null, client_ref: 'seed' + i, offline_at: null });
  db.items.push(...items);
});
db.payments.push({ id: 1, customer_id: 2, amount: 2000, mode: 'CASH', note: 'part payment', pay_date: daysAgo(20) });
// Five weeks of past cash/UPI sales (never today) so Home trends and customer pages have something to show
(() => {
  let n = 0; let seed = 7;
  const rnd = (k) => { seed = (seed * 9301 + 49297) % 233280; return Math.floor((seed / 233280) * k); };
  const who = [[1, 'RETAIL'], [1, 'RETAIL'], [7, 'RETAIL'], [3, 'UPPER_BAZAR'], [4, 'UPPER_BAZAR'], [6, 'UPPER_BAZAR'], [8, 'RETAIL']];
  for (let d = 35; d >= 1; d--) {
    const count = 3 + rnd(4) + (d % 7 === 0 ? 3 : 0);
    for (let k = 0; k < count; k++) {
      n += 1; const id = 9000 + n;
      const [cid, type] = who[rnd(who.length)];
      const lines = []; const m = 1 + rnd(3);
      for (let j = 0; j < m; j++) { const pid = 1 + rnd(10); if (!lines.some((x) => x[0] === pid)) lines.push([pid, 1 + rnd(type === 'RETAIL' ? 4 : 15)]); }
      const items = lines.map(([pid, qty]) => { const r = rate(pid, type) || rate(pid, 'RETAIL'); return { bill_id: id, product_id: pid, qty, rate: r, amount: round2(qty * r), is_free: false }; });
      const total = round2(items.reduce((s2, it) => s2 + it.amount, 0));
      const c = db.customers.find((x) => x.id === cid);
      db.bills.push({ id, bill_no: nextBillNo(daysAgo(d)), bill_time: new Date(Date.now() - d * 864e5 - (count - k) * 1800e3).toISOString(),
        bill_date: daysAgo(d), customer_id: cid, customer_type: type, customer_name: c.name, billed_by_name: 'Counter staff (demo)',
        payment_mode: rnd(3) === 0 ? 'UPI' : 'CASH', subtotal: total, discount: 0, discount_reason: null, total, status: 'ACTIVE', cancel_reason: null, client_ref: 'hist' + n, offline_at: null });
      db.items.push(...items);
    }
  }
})();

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
const hasPerm = (k) => !!profile && profile.active && (profile.role === 'owner' || (profile.permissions || []).includes(k));
const isBoss = () => hasPerm('customers');
const needPerm = (k) => { needStaff(); if (!hasPerm(k)) fail('Not allowed for your role: ' + k); };
const needStaff = () => { if (!profile) fail('Not allowed: please log in with an active staff account'); };
const cleanName = (s) => (s || '').trim().replace(/\s+/g, ' ');
const typeActive = (code) => { const x = db.types.find((y) => y.code === code); return !!(x && x.active); };
const publishTypes = () => { const list = db.types.map((x) => ({ ...x })); setTypes(list); return list; };
const dayClosed = (d) => !!db.closings[d || todayIST()];
const stockMove = (product_id, qty, reason, note) => { db.stock[product_id] = round2((db.stock[product_id] || 0) + qty); db.moves.push({ product_id, qty, reason, note, at: new Date().toISOString(), by: session ? session.user.id : null }); };

export function setSimulatedOffline(v) { offline = !!v; }
export function getSimulatedOffline() { return offline; }

// ---------- login, users & roles (same rules as the real database) ----------
const ALL = ['bill_new','bills_view','stock_in','damage','credit','salesman','close_day','discount_over','credit_over','cancel_bill',
  'returns','cancel_payment','reopen_day','stock_adjust','rates','customers','schemes','salesmen_manage','settings','alerts','backup','users','reports','devices','expenses'];
db.roles = [
  { code: 'owner', name: 'Admin (full control)', name_hi: 'एडमिन (पूर्ण नियंत्रण)', permissions: ALL, is_system: true, active: true, sort_order: 1, app_access: 'both' },
  { code: 'cma', name: 'CMA', name_hi: 'सीएमए', permissions: ALL.filter((k) => !['settings', 'users', 'reopen_day', 'devices'].includes(k)), is_system: false, active: true, sort_order: 2, app_access: 'both' },
  { code: 'staff', name: 'Counter staff', name_hi: 'काउंटर स्टाफ', permissions: ['bill_new','bills_view','stock_in','damage','credit','salesman','close_day','expenses'], is_system: false, active: true, sort_order: 3, app_access: 'pos' },
  { code: 'cashier', name: 'Cashier', name_hi: 'कैशियर', permissions: ['bill_new','bills_view','credit','close_day','expenses'], is_system: false, active: true, sort_order: 4, app_access: 'pos' },
];
const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();
db.users = [
  { id: 'u-owner', username: 'titu', full_name: 'Titu (demo)', email: 'titu@example.com', phone: null, role: 'owner', active: true, pending: false, created_at: ago(500), approved_at: ago(500), last_sign_in_at: ago(1) },
  { id: 'u-cma', username: 'cma', full_name: 'CMA (DUMMY)', email: 'cma@example.com', phone: null, role: 'cma', active: true, pending: false, created_at: ago(400), approved_at: ago(400), last_sign_in_at: ago(30) },
  { id: 'u-staff', username: 'counter', full_name: 'Counter staff (demo)', email: 'counter@example.com', phone: null, role: 'staff', active: true, pending: false, created_at: ago(300), approved_at: ago(300), last_sign_in_at: ago(2) },
  { id: 'u-new', username: 'ramesh', full_name: 'Ramesh (DUMMY)', email: 'ramesh@example.com', phone: '9000000000', role: null, active: false, pending: true, created_at: ago(3), approved_at: null, last_sign_in_at: null },
];
db.settings.signup_code = '482913';
db.changes = [];
const DEMO_PASSWORD = 'demo1234';
const accFail = (code) => fail('ACC:' + code);
// The demo has one pretend POS machine (when opened with ?app=pos)
db.devices = [];
const onPos = () => IS_ALL || (IS_POS && db.devices.some((d) => d.mine && d.status === 'approved'));
function accessOf(u) {
  const r = db.roles.find((x) => x.code === u.role);
  const access = r ? r.app_access || 'both' : 'both';
  const placeOk = access !== 'pos' || onPos();
  const on = u.active && !!r && r.active;
  return { id: u.id, username: u.username, full_name: u.full_name, email: u.email, phone: u.phone, avatar_url: u.avatar_url || null, prefs: { ...(u.prefs || {}) },
    role: u.role, role_name: r ? r.name : null,
    role_name_hi: r ? r.name_hi : null, app_access: access, on_pos: onPos(), wrong_app: access === 'pos' && !onPos(),
    active: on, pending: u.pending, permissions: u.role === 'owner' ? ALL.slice() : on && placeOk ? r.permissions.slice() : [] };
}
function loginAs(u) { profile = accessOf(u); session = { user: { id: u.id } }; emit(); }
const me = () => db.users.find((u) => session && u.id === session.user.id);
const logChange = (target, action, detail) => db.changes.unshift({ at: new Date().toISOString(), by_name: me() ? me().full_name : '', target, action, detail });
function touchable(id) {
  if (!hasPerm('users')) fail('Not allowed for your role: users');
  const v = db.users.find((u) => u.id === id);
  if (!v) fail('Account not found');
  if (v.id === me().id) fail('You cannot change your own account here');
  if (v.role === 'owner' && profile.role !== 'owner') fail('Only the owner can change an owner account');
  return v;
}
const owners = (exceptId) => db.users.filter((u) => u.role === 'owner' && u.active && u.id !== exceptId).length;

export async function getSession() { return session; }
export function peekSession() { return null; }
export function onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }
export function isRecovery() { return false; }
export function onRecovery() { return () => {}; }
export function takeLinkError() { return null; }
export async function signInAs(role) {
  if (IS_POS && !onPos()) accFail('DEVICE_NOT_APPROVED');
  loginAs(db.users.find((u) => u.role === role && u.active));
}
// ---- POS machine pairing (demo) ----
export async function deviceRegister(name) {
  await pause();
  let d = db.devices.find((x) => x.mine);
  if (!d) {
    d = { id: db.devices.length + 1, mine: true, name: String(name || 'POS').slice(0, 40), pair_code: '381640', status: 'pending',
          created_at: new Date().toISOString(), approved_at: null, last_seen_at: null, last_user: null };
    db.devices.push(d);
  }
  return { status: d.status, pair_code: d.pair_code, name: d.name };
}
export async function deviceStatus() {
  await pause();
  const d = db.devices.find((x) => x.mine);
  return d ? { status: d.status, pair_code: d.pair_code, name: d.name } : { status: 'unknown' };
}
// Demo only: stands in for the owner approving this machine from their phone
export async function demoApproveThisDevice() {
  const d = db.devices.find((x) => x.mine);
  if (d) { d.status = 'approved'; d.approved_at = new Date().toISOString(); }
}
export async function listDevices() {
  await pause();
  needPerm('devices');
  return db.devices.map(({ mine, ...d }) => ({ ...d })).sort((a, b) => (b.status === 'pending') - (a.status === 'pending'));
}
export async function setDevice(id, status, name) {
  await pause();
  needPerm('devices');
  if (!['approved', 'revoked'].includes(status)) fail('Unknown device status');
  const d = db.devices.find((x) => x.id === id);
  if (!d) fail('Device not found');
  d.status = status; if (name && name.trim()) d.name = name.trim();
  if (status === 'approved') d.approved_at = new Date().toISOString();
  logChange(me().id, 'DEVICE_' + status.toUpperCase(), d.name);
  if (me()) profile = accessOf(me());
}
// ---- Owner home + reports (demo) ----
const activeBills = (from, to) => db.bills.filter((b) => b.status === 'ACTIVE' && b.bill_date >= from && b.bill_date <= to);
const sumBy = (arr, f) => round2(arr.reduce((t, x) => t + Number(f(x) || 0), 0));
const prodName = (id) => { const p = db.products.find((x) => x.id === id); return p ? p.name + ' ' + p.pack_size : '#' + id; };
export async function dashboard(date) {
  await pause();
  if (!(hasPerm('reports') || hasPerm('alerts'))) fail('Not allowed for your role: reports');
  const d = date || todayIST();
  const day = db.bills.filter((b) => b.bill_date === d);
  const act = day.filter((b) => b.status === 'ACTIVE');
  const week = [];
  for (let k = 6; k >= 0; k--) {
    const dd = new Date(new Date(d + 'T12:00:00Z').getTime() - k * 864e5).toISOString().slice(0, 10);
    week.push({ date: dd, total: sumBy(activeBills(dd, dd), (b) => b.total) });
  }
  const top = {};
  db.items.filter((i) => act.some((b) => b.id === i.bill_id)).forEach((i) => {
    const k = prodName(i.product_id); top[k] = top[k] || { name: k, qty: 0, amount: 0 };
    top[k].qty += i.qty; top[k].amount = round2(top[k].amount + i.amount);
  });
  const ledgers = db.customers.map((c) => ({ c, l: ledgerFor(c) }));
  const close = db.closings[d];
  return {
    date: d,
    sales: { bills: act.length, total: sumBy(act, (b) => b.total), cash: sumBy(act.filter((b) => b.payment_mode === 'CASH'), (b) => b.total),
      upi: sumBy(act.filter((b) => b.payment_mode === 'UPI'), (b) => b.total), credit: sumBy(act.filter((b) => b.payment_mode === 'UDHAAR'), (b) => b.total),
      discount: sumBy(act, (b) => b.discount), cancelled: day.filter((b) => b.status === 'CANCELLED').length, offline: day.filter((b) => b.offline_at).length },
    received: sumBy(db.payments.filter((p) => p.pay_date === d && !db.paycancel[p.id]), (p) => p.amount),
    returns: sumBy(db.returns.filter((r) => r.return_date === d), (r) => r.amount),
    closing: close ? { expected: close.expected_cash, counted: close.counted_cash, difference: close.difference, at: close.closed_at } : null,
    week,
    top_products: Object.values(top).sort((a, b) => b.amount - a.amount).slice(0, 5),
    credit_due: { total: sumBy(ledgers, (x) => Math.max(0, x.l.balance)), over_90: sumBy(ledgers, (x) => x.l.due_over_90),
      over_limit: ledgers.filter((x) => x.c.credit_limit != null && x.l.balance > x.c.credit_limit).length },
    low_stock: db.products.filter((p) => p.active && (db.stock[p.id] || 0) <= db.settings.low_stock_level).length,
    salesmen_out: db.trips.filter((t) => t.trip_date === d && !db.settlements[t.id]).length,
    pending_accounts: hasPerm('users') ? db.users.filter((u) => u.pending).length : null,
    pending_devices: hasPerm('devices') ? db.devices.filter((x) => x.status === 'pending').length : null,
    open_problems: db.problems.filter((x) => x.status === 'OPEN').length,
  };
}
export async function salesReport(from, to) {
  await pause();
  needPerm('reports');
  if (!from || !to || to < from) fail('Choose a correct date range');
  const b = activeBills(from, to);
  const ids = new Set(b.map((x) => x.id));
  const items = db.items.filter((i) => ids.has(i.bill_id));
  const group = (arr, key, val) => { const m = {}; arr.forEach((x) => { const k = key(x); m[k] = m[k] || { k, n: 0, t: 0 }; m[k].n += 1; m[k].t = round2(m[k].t + Number(val(x) || 0)); }); return Object.values(m).sort((p, q) => q.t - p.t); };
  const byDay = group(b, (x) => x.bill_date, (x) => x.total).sort((p, q) => p.k.localeCompare(q.k));
  const prod = {};
  items.forEach((i) => { const k = prodName(i.product_id); prod[k] = prod[k] || { name: k, qty: 0, free: 0, amount: 0 };
    if (i.is_free) prod[k].free += i.qty; else prod[k].qty += i.qty; prod[k].amount = round2(prod[k].amount + i.amount); });
  const sm = {};
  db.trips.filter((t) => t.trip_date >= from && t.trip_date <= to && db.settlements[t.id]).forEach((t) => {
    const s2 = db.settlements[t.id]; const nm = (db.salesmen.find((x) => x.id === t.salesman_id) || {}).name || '—';
    sm[nm] = sm[nm] || { name: nm, trips: 0, sold: 0, cash: 0, upi: 0, credit: 0, difference: 0 };
    const o = sm[nm]; o.trips += 1; o.sold += s2.expected_value || 0; o.cash += s2.cash || 0; o.upi += s2.upi || 0; o.credit += s2.credit_amount || 0; o.difference += s2.difference || 0;
  });
  return {
    from, to,
    totals: { bills: b.length, total: sumBy(b, (x) => x.total), discount: sumBy(b, (x) => x.discount), avg_bill: b.length ? round2(sumBy(b, (x) => x.total) / b.length) : 0 },
    cancelled: db.bills.filter((x) => x.status === 'CANCELLED' && x.bill_date >= from && x.bill_date <= to).length,
    returns: sumBy(db.returns.filter((r) => r.return_date >= from && r.return_date <= to), (r) => r.amount),
    received: sumBy(db.payments.filter((p) => p.pay_date >= from && p.pay_date <= to && !db.paycancel[p.id]), (p) => p.amount),
    by_day: byDay.map((x) => ({ date: x.k, bills: x.n, total: x.t })),
    by_mode: group(b, (x) => x.payment_mode, (x) => x.total).map((x) => ({ mode: x.k, bills: x.n, total: x.t })),
    by_type: group(b, (x) => x.customer_type, (x) => x.total).map((x) => ({ type: x.k, bills: x.n, total: x.t })),
    by_staff: group(b, (x) => x.billed_by_name || '—', (x) => x.total).map((x) => ({ name: x.k, bills: x.n, total: x.t })),
    by_product: Object.values(prod).sort((p, q) => q.amount - p.amount),
    by_customer: group(b, (x) => (x.customer_name || 'Cash customer') + '|' + x.customer_type + '|' + (x.customer_id || ''), (x) => x.total).slice(0, 50)
      .map((x) => { const [name, type, id] = x.k.split('|'); return { id: id ? Number(id) : null, name, type, bills: x.n, total: x.t }; }),
    salesmen: Object.values(sm),
  };
}
export async function signIn(login, password) {
  await pause();
  const l = String(login || '').trim().toLowerCase();
  const u = db.users.find((x) => x.username === l || x.email === l);
  if (!u || password !== (u.password || DEMO_PASSWORD)) accFail('WRONG_LOGIN');
  if (u.pending) accFail('PENDING');
  if (!u.active) accFail('DISABLED');
  const r = db.roles.find((x) => x.code === u.role);
  const access = r ? r.app_access || 'both' : 'both';
  if (APP === 'admin' && access === 'pos') accFail('POS_ONLY');
  if (APP === 'pos') {
    if (access === 'admin') accFail('PHONE_ONLY');
    if (!onPos()) accFail('DEVICE_NOT_APPROVED');
    const d = db.devices.find((x) => x.mine); d.last_seen_at = new Date().toISOString(); d.last_user = u.full_name;
  }
  u.last_sign_in_at = new Date().toISOString();
  loginAs(u);
}
export async function signUp(f) {
  await pause();
  const username = String(f.username || '').trim().toLowerCase();
  const email = String(f.email || '').trim().toLowerCase();
  if (String(f.full_name || '').trim().length < 2) accFail('NAME_REQUIRED');
  if (!/^[a-z0-9._]{3,20}$/.test(username)) accFail('BAD_USERNAME');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) accFail('BAD_EMAIL');
  if (String(f.password || '').length < 8) accFail('SHORT_PASSWORD');
  if (String(f.code || '').trim() !== db.settings.signup_code) accFail('WRONG_SHOP_CODE');
  if (db.users.some((u) => u.username === username)) accFail('USERNAME_TAKEN');
  if (db.users.some((u) => u.email === email)) accFail('EMAIL_TAKEN');
  db.users.push({ id: 'u-' + Date.now(), username, email, password: f.password, full_name: f.full_name.trim(), phone: f.phone || null, role: null,
    active: false, pending: true, created_at: new Date().toISOString(), approved_at: null, last_sign_in_at: null });
}
export async function forgotPassword(login) {
  await pause();
  const l = String(login || '').trim().toLowerCase();
  const u = db.users.find((x) => x.username === l || x.email === l);
  if (!u) return { ok: true, hint: null };
  const [a, d] = u.email.split('@');
  return { ok: true, hint: a.slice(0, 2) + '••••@' + d };
}
export async function setNewPassword(pw) {
  await pause();
  if (String(pw || '').length < 8) fail('Password should be at least 8 characters');
  if (me()) me().password = pw;
}
export async function signOut() { session = null; profile = null; emit(); }
export async function getMyProfile() { await pause(); return me() ? accessOf(me()) : null; }
export async function updateMyDetails(fullName, phone) {
  await pause();
  if (!String(fullName || '').trim()) fail('Name is required');
  Object.assign(me(), { full_name: fullName.trim(), phone: phone || null });
  profile = accessOf(me());
}
export async function listUsers() {
  await pause();
  if (!hasPerm('users')) fail('Not allowed for your role: users');
  return db.users.map((u) => { const r = db.roles.find((x) => x.code === u.role); return { ...u, role_name: r ? r.name : null, role_name_hi: r ? r.name_hi : null }; })
    .sort((a, b) => (b.pending - a.pending) || (b.active - a.active) || a.full_name.localeCompare(b.full_name));
}
export async function approveUser(id, role) {
  await pause();
  const v = touchable(id);
  if (!v.pending) fail('This account is not waiting for approval');
  if (!db.roles.some((r) => r.code === role && r.active)) fail('Unknown role');
  if (role === 'owner' && profile.role !== 'owner') fail('Only the owner can make someone an owner');
  Object.assign(v, { pending: false, active: true, role, approved_at: new Date().toISOString() });
  logChange(id, 'APPROVED', role);
}
export async function setUserRole(id, role) {
  await pause();
  const v = touchable(id);
  if (v.pending) fail('Approve the account first');
  if (!db.roles.some((r) => r.code === role && r.active)) fail('Unknown role');
  if (role === 'owner' && profile.role !== 'owner') fail('Only the owner can make someone an owner');
  if (v.role === 'owner' && role !== 'owner' && owners(id) === 0) fail('There must always be at least one owner');
  logChange(id, 'ROLE', (v.role || '-') + ' -> ' + role);
  v.role = role;
}
export async function setUserActive(id, active) {
  await pause();
  const v = touchable(id);
  if (active) {
    if (v.pending) fail('Approve the account first');
    v.active = true; logChange(id, 'ENABLED', null);
  } else {
    if (v.role === 'owner' && owners(id) === 0) fail('There must always be at least one owner');
    logChange(id, v.pending ? 'REJECTED' : 'DISABLED', null);
    v.active = false; v.pending = false;
  }
}
export async function updateUser(id, fullName, username, phone) {
  await pause();
  const v = touchable(id);
  const un = String(username || '').trim().toLowerCase();
  if (!String(fullName || '').trim()) fail('Name is required');
  if (!/^[a-z0-9._]{3,20}$/.test(un)) fail('Username: 3-20 letters, numbers, dot or underscore');
  if (db.users.some((u) => u.username === un && u.id !== id)) fail('Username already taken');
  logChange(id, 'DETAILS', v.username !== un ? 'username ' + v.username + ' -> ' + un : 'name/phone');
  Object.assign(v, { full_name: fullName.trim(), username: un, phone: phone || null });
}
export async function adminSetPassword(id, password) {
  await pause();
  const v = touchable(id);
  if (String(password || '').length < 8) accFail('SHORT_PASSWORD');
  v.password = password;
  logChange(id, 'PASSWORD_SET', null);
}
export async function adminSetEmail(id, email) {
  await pause();
  const v = touchable(id);
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) accFail('BAD_EMAIL');
  if (db.users.some((u) => u.email === e && u.id !== id)) accFail('EMAIL_TAKEN');
  v.email = e; logChange(id, 'EMAIL', e);
}
export async function listRoles() { await pause(); return db.roles.map((r) => ({ ...r, permissions: r.permissions.slice() })); }
export async function saveRole(code, name, nameHi, permissions, active, appAccess) {
  await pause();
  if (profile.role !== 'owner') fail('Only the owner can change roles');
  if (!String(name || '').trim()) fail('Role name is required');
  let c = String(code || '').trim().toLowerCase();
  if (c === 'owner') fail('The Owner role cannot be changed');
  const bad = (permissions || []).filter((k) => !ALL.includes(k));
  if (bad.length) fail('Unknown permission: ' + bad.join(', '));
  if (!['pos', 'admin', 'both'].includes(appAccess || 'both')) fail('Unknown app choice');
  if (active === false && db.users.some((u) => u.role === c && (u.active || u.pending))) fail('Move everyone off this role before removing it');
  const perms = [...new Set(permissions || [])];
  let r = db.roles.find((x) => x.code === c);
  if (!c || !r) {
    if (!c) { c = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'role'; while (db.roles.some((x) => x.code === c)) c += '_2'; }
    r = { code: c, is_system: false, sort_order: 100 }; db.roles.push(r);
  }
  Object.assign(r, { name: name.trim(), name_hi: String(nameHi || '').trim(), permissions: perms, active: active !== false, app_access: appAccess || 'both' });
  if (me()) profile = accessOf(me());
  return { ...r };
}
export async function listAccountChanges() { await pause(); return db.changes.slice(0, 50); }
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
    prices: db.products.flatMap((p) => Object.keys(db.factor).map((tp) => ({ product_id: p.id, customer_type: tp, rate: rate(p.id, tp) }))).filter((x) => x.rate > 0),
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
    if (!(r > 0)) fail('No rate set for product');
    return { product_id: it.product_id, qty: Number(it.qty), rate: r, amount: round2(Number(it.qty) * r), is_free: false };
  });
  const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0));
  const disc = round2(Number(discount || 0));
  if (disc < 0) fail('Discount cannot be negative');
  if (disc > subtotal) fail('Discount cannot be more than the bill amount');
  if (!hasPerm('discount_over')) {
    const pct = db.settings.max_staff_discount_pct;
    if (disc > round2(subtotal * pct / 100)) fail(`Discount above ${pct} percent needs the owner or CMA`);
  }
  const mode = gstMode(db.settings);
  const calc = computeBill(lines.map((l) => { const pr = db.products.find((p) => p.id === l.product_id) || {}; return { amount: l.amount, gst_rate: pr.gst_on === false ? 0 : pr.gst_rate }; }), disc, mode, Number(db.settings.round_bills) !== 0);
  lines.forEach((l, i) => { const g = calc.per[i]; const pr = db.products.find((p) => p.id === l.product_id) || {};
    Object.assign(l, { gst_rate: g.rate, taxable: g.taxable, gst_amount: g.gst, hsn_code: pr.hsn_code || null }); });
  if (paymentMode === 'UDHAAR' && cust.credit_limit != null && !hasPerm('credit_over')) {
    const bal = ledgerFor(cust).balance;
    if (bal + calc.total > cust.credit_limit) fail(`Credit limit crossed for ${cust.name}: limit ${cust.credit_limit}, already due ${bal}`);
  }

  db.seq += 1;
  const bill = {
    id: db.seq, bill_no: nextBillNo(day), bill_time: new Date().toISOString(), bill_date: day,
    customer_id: cust.id, customer_type: cust.customer_type, customer_name: cust.name, billed_by_name: profile.full_name,
    payment_mode: paymentMode, subtotal, discount: disc, discount_reason: disc > 0 && discountReason ? discountReason : null,
    total: calc.total, status: 'ACTIVE', cancel_reason: null, client_ref: clientRef || null, offline_at: offlineAt || null,
    taxable: calc.taxable, gst_amount: calc.gst, round_off: calc.roundOff, gst_mode: mode,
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
        db.items.push({ bill_id: bill.id, product_id: fp, qty: sets * s.free_qty, rate: 0, amount: 0, is_free: true, gst_rate: 0, taxable: 0, gst_amount: 0 });
        stockMove(fp, -(sets * s.free_qty), 'SALE', 'Free: ' + s.name);
      }
    });
  });
  return { ...bill };
}
// ---- v7: insights, activity, customer page, search, my choices (demo) ----
export async function uploadAvatar(blob) {
  await pause();
  const url = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  const u = me(); u.avatar_url = url; profile = accessOf(u); return url;
}
export async function removeAvatar() { await pause(); const u = me(); u.avatar_url = null; profile = accessOf(u); }
export async function vapidPublicKey() { return null; } // demo: no real notifications
export async function savePushSubscription() { fail('Notifications work in the real app, not in the demo'); }
export async function deletePushSubscription() {}
export async function testPush() { fail('Notifications work in the real app, not in the demo'); }
export async function staffCheckin() { window.__jfmCheckins = (window.__jfmCheckins || 0) + 1; return true; } // demo: counts calls, sends nothing
export async function updateMyPrefs(prefs) {
  await pause();
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) fail('Bad preferences');
  const u = me(); u.prefs = { ...(u.prefs || {}), ...prefs }; profile = accessOf(u);
  return { ...u.prefs };
}
const dayShift = (d, k) => new Date(new Date(d + 'T12:00:00Z').getTime() + k * 864e5).toISOString().slice(0, 10);
const dayTotal = (d) => sumBy(activeBills(d, d), (b) => b.total);
export async function insights(date) {
  await pause();
  if (!(hasPerm('reports') || hasPerm('alerts'))) fail('Not allowed for your role: reports');
  const d = date || todayIST();
  const m0 = d.slice(0, 8) + '01';
  const pmDate = new Date(new Date(m0 + 'T12:00:00Z').getTime() - 864e5);
  const pm0 = pmDate.toISOString().slice(0, 8) + '01';
  const dom = Number(d.slice(8, 10));
  const pmEnd = dayShift(pm0, Math.min(dom - 1, pmDate.getUTCDate() - 1));
  const dim = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate();
  const trend = []; for (let k = 29; k >= 0; k--) { const dd = dayShift(d, -k); trend.push({ date: dd, total: dayTotal(dd) }); }
  const ids = new Set(activeBills(dayShift(d, -29), d).map((b) => b.id));
  const mix = {};
  db.items.filter((i) => ids.has(i.bill_id)).forEach((i) => { const p = db.products.find((x) => x.id === i.product_id); const k = (p && (p.category || p.name)) || '—'; mix[k] = round2((mix[k] || 0) + i.amount); });
  const sorted = Object.entries(mix).sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 5).map(([name, amount]) => ({ name, amount }));
  const rest = sorted.slice(5).reduce((t, x) => t + x[1], 0);
  if (rest > 0) top.push({ name: 'Others', amount: round2(rest) });
  const mtdB = activeBills(m0, d);
  return { date: d, today: dayTotal(d), yesterday: dayTotal(dayShift(d, -1)), last_week_day: dayTotal(dayShift(d, -7)),
    mtd: sumBy(mtdB, (b) => b.total), mtd_bills: mtdB.length, last_mtd: sumBy(activeBills(pm0, pmEnd), (b) => b.total),
    target: Number(db.settings.monthly_target || 0), day_of_month: dom, days_in_month: dim, trend30: trend, mix30: top };
}
const nameOfUser = (id) => (db.users.find((u) => u.id === id) || {}).full_name || '';
export async function activityFeed(limit, before) {
  await pause();
  if (!(hasPerm('reports') || hasPerm('alerts'))) fail('Not allowed for your role: reports');
  const bef = before || new Date(Date.now() + 60000).toISOString();
  const pname = (id) => { const p = db.products.find((x) => x.id === id); return p ? p.name + ' ' + p.pack_size : '#' + id; };
  const out = [];
  db.bills.forEach((b) => {
    out.push({ at: b.bill_time, kind: 'BILL', title: b.bill_no, detail: (b.customer_name || 'Cash customer') + ' · ' + b.payment_mode, amount: b.total, actor: b.billed_by_name || '', ref: b.id });
    if (b.cancelled_at) out.push({ at: b.cancelled_at, kind: 'CANCEL', title: b.bill_no, detail: b.cancel_reason || '', amount: b.total, actor: '', ref: b.id });
  });
  db.payments.forEach((p) => out.push({ at: p.created_at || (p.pay_date + 'T06:30:00Z'), kind: 'PAYMENT', title: (db.customers.find((c) => c.id === p.customer_id) || {}).name || 'Customer', detail: p.mode + (p.note ? ' · ' + p.note : ''), amount: p.amount, actor: '', ref: p.customer_id }));
  db.returns.forEach((r) => out.push({ at: r.created_at || (r.return_date + 'T07:00:00Z'), kind: 'RETURN', title: pname(r.product_id), detail: r.reason || '', amount: r.amount, actor: '', ref: r.bill_id }));
  Object.entries(db.closings).forEach(([d, c]) => out.push({ at: c.closed_at || (d + 'T14:30:00Z'), kind: 'DAY_CLOSE', title: d, detail: 'expected ' + c.expected_cash + ' · counted ' + c.counted_cash, amount: c.difference, actor: '' }));
  db.changes.forEach((c) => out.push({ at: c.at, kind: 'ACCOUNT', title: nameOfUser(c.target), detail: c.action + (c.detail ? ': ' + c.detail : ''), amount: null, actor: c.by_name }));
  db.problems.forEach((x) => out.push({ at: x.created_at, kind: 'PROBLEM', title: String(x.message || '').slice(0, 80), detail: x.screen || '', amount: null, actor: x.reporter_name || '' }));
  return out.filter((x) => x.at && x.at < bef).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, Math.min(limit || 40, 200));
}
export async function activityPeople() {
  await pause();
  if (!(hasPerm('reports') || hasPerm('alerts'))) fail('Not allowed for your role: reports');
  return db.users.filter((u) => !u.pending).map((u) => ({ id: u.id, name: u.full_name, username: u.username, role_name: (db.roles.find((r) => r.code === u.role) || {}).name || '' }));
}
export async function activityLog(limit, before, actorId, kinds) {
  await pause();
  if (!(hasPerm('reports') || hasPerm('alerts'))) fail('Not allowed for your role: reports');
  const bef = before || new Date(Date.now() + 60000).toISOString();
  const byName = (n) => (db.users.find((u) => u.full_name === n) || {}).id || null;
  const pname = (id) => { const p = db.products.find((x) => x.id === id); return p ? p.name + ' ' + p.pack_size : '#' + id; };
  const punit = (id) => (db.products.find((x) => x.id === id) || {}).unit || null;
  const out = (await activityFeed(200)).filter((x) => !['STOCK_IN', 'DAMAGE'].includes(x.kind)).map((x) => ({ ...x, unit: null, actor_id: byName(x.actor) }));
  db.moves.filter((m) => ['STOCK_IN', 'DAMAGE', 'ADJUSTMENT', 'OPENING'].includes(m.reason)).forEach((m) => out.push({
    at: m.at, kind: m.reason === 'DAMAGE' ? 'DAMAGE' : m.reason === 'STOCK_IN' ? 'STOCK_IN' : 'CORRECTION', title: pname(m.product_id), detail: m.note || '',
    amount: m.qty, unit: punit(m.product_id), actor: nameOfUser(m.by), actor_id: m.by || null, ref: null }));
  db.expenses.forEach((e) => {
    out.push({ at: e.created_at, kind: 'EXPENSE', title: ({ SALARY: 'Salary / advance', TEA: 'Tea, coffee & snacks', SUPPLIES: 'Shop supplies', TRANSPORT: 'Transport', REPAIR: 'Repairs' })[e.category] || 'Other', detail: [e.paid_to, e.note].filter(Boolean).join(' · '), amount: e.amount, unit: null, actor: e.created_by_name, actor_id: e.created_by, ref: null });
    if (e.cancelled_at) out.push({ at: e.cancelled_at, kind: 'EXPENSE_CANCEL', title: 'Expense ₹' + e.amount + ' cancelled', detail: e.cancel_reason || '', amount: e.amount, unit: null, actor: e.created_by_name, actor_id: e.created_by, ref: null });
  });
  return out.filter((x) => x.at && x.at < bef && (!actorId || x.actor_id === actorId) && (!kinds || !kinds.length || kinds.includes(x.kind)))
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, Math.min(limit || 50, 200));
}
export async function customerProfile(id) {
  await pause();
  if (!(hasPerm('reports') || hasPerm('customers') || hasPerm('credit'))) fail('Not allowed for your role: reports');
  const c = db.customers.find((x) => x.id === id);
  if (!c) fail('Customer not found');
  const b = db.bills.filter((x) => x.customer_id === id && x.status === 'ACTIVE').sort((x, y) => String(y.bill_time).localeCompare(String(x.bill_time)));
  const ids = new Set(b.map((x) => x.id));
  const prod = {};
  db.items.filter((i) => ids.has(i.bill_id)).forEach((i) => { const p = db.products.find((x) => x.id === i.product_id); const k = p ? p.name + ' ' + p.pack_size : '#'; prod[k] = prod[k] || { name: k, qty: 0, amount: 0 }; prod[k].qty += i.qty; prod[k].amount = round2(prod[k].amount + i.amount); });
  const months = [];
  for (let k = 5; k >= 0; k--) { const dt = new Date(); dt.setUTCDate(1); dt.setUTCMonth(dt.getUTCMonth() - k); const key = dt.toISOString().slice(0, 7);
    months.push({ month: dt.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' }), total: sumBy(b.filter((x) => x.bill_date.startsWith(key)), (x) => x.total) }); }
  const total = sumBy(b, (x) => x.total);
  return { customer: { ...c }, stats: { bills: b.length, total, avg: b.length ? round2(total / b.length) : 0, first: b.length ? b[b.length - 1].bill_date : null, last: b.length ? b[0].bill_date : null },
    ledger: { customer_id: id, ...ledgerFor(c) }, recent: b.slice(0, 10).map((x) => ({ id: x.id, bill_no: x.bill_no, date: x.bill_date, total: x.total, mode: x.payment_mode })),
    top_products: Object.values(prod).sort((x, y) => y.amount - x.amount).slice(0, 8), monthly: months };
}
export async function searchAll(q) {
  await pause();
  needStaff();
  const t = String(q || '').trim().toLowerCase();
  if (t.length < 2) return { bills: [], customers: [], products: [] };
  return {
    bills: db.bills.filter((b) => b.bill_no.toLowerCase().includes(t) || String(b.customer_name || '').toLowerCase().includes(t))
      .sort((a, b) => String(b.bill_time).localeCompare(String(a.bill_time))).slice(0, 8)
      .map((b) => ({ id: b.id, bill_no: b.bill_no, bill_date: b.bill_date, customer_name: b.customer_name || 'Cash customer', total: b.total, status: b.status, payment_mode: b.payment_mode })),
    customers: db.customers.filter((c) => c.name.toLowerCase().includes(t) || String(c.phone || '').includes(t)).slice(0, 8)
      .map((c) => ({ id: c.id, name: c.name, customer_type: c.customer_type, phone: c.phone || null })),
    products: db.products.filter((p) => p.name.toLowerCase().includes(t) || p.barcode === q || String(p.category || '').toLowerCase().includes(t)).slice(0, 8)
      .map((p) => ({ id: p.id, name: p.name, pack_size: p.pack_size, barcode: p.barcode || null, active: p.active })),
  };
}
export async function getBill(id) {
  await pause();
  const b = db.bills.find((x) => x.id === id);
  if (!b) fail('Bill not found');
  return { ...b, customer_name: b.customer_name || 'Cash customer', items: db.items.filter((i) => i.bill_id === id).map(({ bill_id, ...i }) => i) };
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
  needPerm('cancel_bill');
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
  needPerm('returns');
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
  needPerm('customers');
  const c = db.customers.find((x) => x.id === customerId);
  if (c) c.approved = true;
}
export async function listCustomerTypes() { await pause(); return publishTypes(); }
export async function addCustomerType(name, nameHi, copyFrom) {
  await pause();
  needPerm('customers');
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
  needPerm('customers');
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
  needPerm('customers');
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
  needPerm('cancel_payment');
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
  needPerm('salesmen_manage');
  if (!cleanName(fields.name)) fail('Name is required');
  if (db.salesmen.some((s) => s.name.toLowerCase() === cleanName(fields.name).toLowerCase())) fail('duplicate key value violates unique constraint "salesmen_name_uniq"');
  db.salesmen.push({ id: db.salesmen.length + 1, active: true, rate_type: 'RETAIL', phone: null, ...fields, name: cleanName(fields.name) });
}
export async function updateSalesman(id, fields) {
  await pause();
  needPerm('salesmen_manage');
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
export const CORRECT_REASONS = ['WRONG_ENTRY', 'WEIGHT_ERROR', 'SHELF_COUNT', 'LOST', 'OTHER'];
const CORRECT_LABEL = { WRONG_ENTRY: 'Wrong entry earlier', WEIGHT_ERROR: 'Weight error', SHELF_COUNT: 'Shelf count different', LOST: 'Spilled / lost', OTHER: 'Other' };
export async function correctStock(productId, newQty, reason, note) {
  await pause();
  needPerm('stock_adjust');
  if (!db.products.find((p) => p.id === productId)) fail('Product not found');
  if (newQty == null || Number.isNaN(Number(newQty)) || Number(newQty) < 0) fail('Enter the correct stock (0 or more)');
  if (!CORRECT_LABEL[reason]) fail('Pick why the stock is being corrected');
  const nt = String(note || '').trim();
  if (reason === 'OTHER' && !nt) fail('Write why the stock is being corrected');
  const now = db.stock[productId] || 0;
  const diff = Math.round((Number(newQty) - now) * 1000) / 1000;
  if (diff === 0) fail('Stock is already ' + now);
  stockMove(productId, diff, 'ADJUSTMENT', CORRECT_LABEL[reason] + (nt ? ' · ' + nt : '') + ` (was ${now}, now ${Number(newQty)})`);
  return { product_id: productId, qty: diff, reason: 'ADJUSTMENT' };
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
    cashExpenses: sum(db.expenses.filter((x) => x.exp_date === date && !x.cancelled_at).map((x) => x.amount)),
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
  const expected = round2(s.cashBills + s.cashPayments + s.salesmanCash - s.cashRefunds - s.cashExpenses);
  const row = { close_date: today, bills_count: s.count, expected_cash: expected, counted_cash: Number(countedCash),
    difference: round2(Number(countedCash) - expected), upi_total: s.upi, udhaar_total: s.udhaar, note: note || null,
    cash_bills: s.cashBills, cash_payments: s.cashPayments, cash_refunds: s.cashRefunds, salesman_cash: s.salesmanCash, cash_expenses: s.cashExpenses, closed_at: new Date().toISOString() };
  db.closings[today] = row;
  return row;
}
// ---------- cash expenses (money taken out of the galla) - same rules as the database ----------
export const EXPENSE_CATS = ['SALARY', 'TEA', 'SUPPLIES', 'TRANSPORT', 'REPAIR', 'OTHER'];
export async function listExpenses(from, to) {
  await pause();
  if (!hasPerm('expenses') && !hasPerm('reports')) return [];
  return db.expenses.filter((x) => x.exp_date >= from && x.exp_date <= (to || from)).map((x) => ({ ...x }))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}
export async function addExpense(category, amount, paidTo, note) {
  await pause();
  needPerm('expenses');
  const to = String(paidTo || '').trim() || null; const nt = String(note || '').trim() || null;
  if (!EXPENSE_CATS.includes(category)) fail('Choose what the money was for');
  if (!(Number(amount) > 0)) fail('Amount must be more than 0');
  if (Number(amount) > 1000000) fail('Amount is too big');
  if (category === 'SALARY' && !to) fail('Write whose salary or advance this is');
  if (category === 'OTHER' && !nt) fail('Write what the money was for');
  if (dayClosed()) fail('Today is already closed. Ask an admin to reopen the day first');
  const u = me();
  const row = { id: db.expenses.length + 1, exp_date: todayIST(), category, amount: round2(Number(amount)), paid_to: to, note: nt,
    created_by: u ? u.id : null, created_by_name: u ? u.full_name : '', created_at: new Date().toISOString(), cancelled_at: null, cancel_reason: null };
  db.expenses.push(row);
  return { ...row };
}
export async function cancelExpense(id, reason) {
  await pause();
  needPerm('expenses');
  if (!String(reason || '').trim()) fail('A reason is required');
  const x = db.expenses.find((e) => e.id === id);
  if (!x) fail('Expense not found');
  if (x.cancelled_at) fail('This expense is already cancelled');
  if (x.exp_date !== todayIST()) fail("Only today's expenses can be cancelled");
  if (dayClosed(x.exp_date)) fail('Today is already closed. Ask an admin to reopen the day first');
  if (x.created_by !== (me() || {}).id && !hasPerm('cancel_bill')) fail('Not allowed: you can cancel only your own expenses');
  Object.assign(x, { cancelled_at: new Date().toISOString(), cancel_reason: String(reason).trim() });
  return { ...x };
}

export async function reopenDay(date) {
  await pause();
  needPerm('reopen_day');
  if (!db.closings[date]) fail('That day was not closed');
  delete db.closings[date];
}

// ---------- owner / CMA: products, rates, schemes, settings ----------
export async function listProducts() { await pause(); return db.products.map(({ base, ...p }) => ({ ...p })); }
export async function addProduct(fields) {
  await pause();
  needPerm('rates');
  if (db.products.some((p) => p.name === fields.name && p.pack_size === fields.pack_size)) fail('duplicate key value violates unique constraint "products_name_pack_size_key"');
  const id = Math.max(...db.products.map((p) => p.id)) + 1;
  db.products.push({ id, unit: 'pcs', pack_per_carton: null, category: null, barcode: null, active: true, gst_rate: null, hsn_code: null, ...fields, base: 0 });
  db.stock[id] = 0;
  Object.keys(db.factor).forEach((tp) => { db.rateOverride[id + '|' + tp] = null; });
}
const productLog = [];
export async function updateProduct(id, fields) {
  await pause();
  needPerm('rates');
  if (fields.barcode && db.products.some((p) => p.id !== id && p.barcode === fields.barcode)) fail('duplicate key value violates unique constraint "products_barcode_uniq"');
  if (fields.gst_rate != null && (fields.gst_rate < 0 || fields.gst_rate > 28)) fail('new row for relation "products" violates check constraint "products_gst_rate_ok"');
  const p = db.products.find((x) => x.id === id);
  const log = (field, o, n) => { if (String(o ?? '') !== String(n ?? '')) productLog.unshift({ id: productLog.length + 1, product_id: id, field, old_value: o == null ? null : String(o), new_value: n == null ? null : String(n), by_name: profile.full_name, at: new Date().toISOString() }); };
  if ('gst_rate' in fields) log('GST %', p.gst_rate, fields.gst_rate);
  if ('hsn_code' in fields) log('HSN', p.hsn_code, fields.hsn_code);
  if ('name' in fields || 'pack_size' in fields) log('Name / pack', p.name + ' ' + p.pack_size, (fields.name ?? p.name) + ' ' + (fields.pack_size ?? p.pack_size));
  Object.assign(p, fields);
}
export async function productChanges(limit = 30) { await pause(); return productLog.slice(0, limit).map((x) => ({ ...x })); }
// Products & rates in one go (same rules as save_product in the database)
export async function saveProduct(id, f, rates) {
  await pause();
  needPerm('rates');
  const name = String(f.name || '').trim().replace(/\s+/g, ' '); const pack = String(f.pack_size || '').trim().replace(/\s+/g, ' ');
  if (!name) fail('Type the product name');
  if (!pack) fail('Type the pack size (for example 1 kg)');
  const gst = f.gst_rate === '' || f.gst_rate == null ? null : Number(f.gst_rate);
  if (gst != null && (gst < 0 || gst > 28)) fail('GST % must be between 0 and 28');
  if (db.products.some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase() && p.pack_size.toLowerCase() === pack.toLowerCase())) fail('DUPLICATE_PRODUCT');
  const fields = { name, pack_size: pack, unit: f.unit || 'pcs', category: f.category || null, pack_per_carton: Number(f.pack_per_carton) > 1 ? Number(f.pack_per_carton) : null,
    barcode: f.barcode || null, gst_rate: gst, hsn_code: String(f.hsn_code || '').replace(/\D/g, '') || null, gst_on: f.gst_on == null ? true : !!f.gst_on };
  if (id == null) {
    id = Math.max(...db.products.map((p) => p.id)) + 1;
    db.products.push({ id, active: true, ...fields, base: 0 }); db.stock[id] = 0;
  } else {
    const p = db.products.find((x) => x.id === id); if (!p) fail('Product not found');
    const log = (field, o, n) => { if (String(o ?? '') !== String(n ?? '')) productLog.unshift({ id: productLog.length + 1, product_id: id, field, old_value: o == null ? null : String(o), new_value: n == null ? null : String(n), by_name: profile.full_name, at: new Date().toISOString() }); };
    log('GST %', p.gst_rate, fields.gst_rate); log('HSN', p.hsn_code, fields.hsn_code);
    if (f.gst_on == null) fields.gst_on = p.gst_on !== false; else log('GST charged', p.gst_on === false ? 'no' : 'yes', fields.gst_on ? 'yes' : 'no');
    log('Name / pack', p.name + ' ' + p.pack_size, name + ' ' + pack);
    Object.assign(p, fields);
  }
  Object.entries(rates || {}).forEach(([tp, v]) => {
    const n = v === '' || v == null ? 0 : round2(Number(v));
    if ((rate(id, tp) || 0) !== n) db.rateOverride[id + '|' + tp] = n > 0 ? n : 0;
  });
  return id;
}
export async function productUsage() {
  await pause();
  return db.products.map((p) => ({ product_id: p.id, uses: db.items.filter((x) => x.product_id === p.id).length + (db.stock[p.id] ? 1 : 0)
    + db.schemes.filter((s) => s.product_id === p.id || s.free_product_id === p.id).length }));
}
export async function deleteProduct(id) {
  await pause();
  needPerm('rates');
  const u = (await productUsage()).find((x) => x.product_id === id);
  if (!u) fail('Product not found');
  if (u.uses > 0) fail('PRODUCT_USED');
  db.products = db.products.filter((p) => p.id !== id);
  Object.keys(db.rateOverride).filter((k) => k.startsWith(id + '|')).forEach((k) => delete db.rateOverride[k]);
}
export async function allPrices() {
  await pause();
  return db.products.flatMap((p) => db.types.map((tp) => ({ product_id: p.id, customer_type: tp.code, rate: rate(p.id, tp.code) }))).filter((x) => x.rate > 0);
}
export async function setRate(productId, type, value) {
  await pause();
  needPerm('rates');
  if (!(Number(value) > 0)) fail('Rate must be more than 0');
  db.rateOverride[productId + '|' + type] = round2(Number(value));
}
export async function listSchemes() { await pause(); return db.schemes.map((s) => ({ ...s })).sort((a, b) => b.id - a.id); }
export async function addScheme(fields) {
  await pause();
  needPerm('schemes');
  db.schemes.push({ id: db.schemes.length + 1, customer_type: null, free_product_id: null, valid_from: todayIST(), valid_to: null, active: true, ...fields });
}
export async function updateScheme(id, fields) {
  await pause();
  needPerm('schemes');
  Object.assign(db.schemes.find((s) => s.id === id), fields);
}
export async function getSettings() { await pause(); return { ...db.settings }; }
export async function updateSetting(key, value) {
  await pause();
  needPerm('settings');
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
  if (hasPerm('users')) db.users.filter((u) => u.pending).forEach((u) => out.push({ kind: 'NEW_ACCOUNT', at: u.created_at, title: u.full_name, detail: u.username, amount: null }));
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
  needPerm('alerts');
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
