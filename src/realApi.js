// The REAL plug: talks to JFM's Supabase database.
// Every action goes through the database's own buttons (functions) or its
// read/write rules, which check the role themselves.
import { createClient } from '@supabase/supabase-js';
import { APP, IS_POS } from './appmode.js';
import { deviceToken } from './posdevice.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
import { setTypes } from './types.js';

const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  // The POS keeps its login apart from the Admin app, even on the same machine
  auth: { persistSession: true, autoRefreshToken: true, ...(IS_POS ? { storageKey: 'jalan-pos-auth' } : {}) },
});

function check({ data, error }) {
  if (error) throw error;
  return data;
}
const one = (x) => (Array.isArray(x) ? x[0] || null : x || null);

export const isDemo = false;

// ---------- login ----------
// Recovery link from a "forgot password" email: remember it so the app shows "set a new password"
let recovery = typeof window !== 'undefined' && /type=recovery/.test(window.location.hash || '');
let linkError = null;
if (typeof window !== 'undefined') {
  const h = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
  if (h.get('error_code') || h.get('error')) {
    linkError = h.get('error_code') || h.get('error');
    window.history.replaceState(null, '', window.location.pathname);
  }
}
const recoveryListeners = new Set();
sb.auth.onAuthStateChange((e) => {
  if (e === 'PASSWORD_RECOVERY') { recovery = true; recoveryListeners.forEach((cb) => cb(true)); }
});
export function isRecovery() { return recovery; }
export function onRecovery(cb) { recoveryListeners.add(cb); return () => recoveryListeners.delete(cb); }
export function takeLinkError() { const e = linkError; linkError = null; return e; }

export async function getSession() {
  const { data } = await sb.auth.getSession();
  return data.session;
}
// The login saved on this phone, read without waiting for the internet (used only to open the app faster;
// every real data call still goes through Supabase, which renews the login first)
export function peekSession() {
  try {
    const key = IS_POS ? 'jalan-pos-auth' : `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
    const s = JSON.parse(localStorage.getItem(key) || 'null');
    return s && s.user && s.user.id && s.refresh_token ? s : null;
  } catch (e) { return null; }
}
export function onAuthChange(cb) {
  const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s));
  return () => data.subscription.unsubscribe();
}

// The "account" server function: username login, sign-up, forgot password, owner resets
const ACCOUNT_FN = SUPABASE_URL + '/functions/v1/account';
async function accountCall(body, withLogin) {
  const headers = { 'Content-Type': 'application/json' };
  if (withLogin) {
    const { data } = await sb.auth.getSession();
    if (data.session) headers.Authorization = 'Bearer ' + data.session.access_token;
  }
  const r = await fetch(ACCOUNT_FN, { method: 'POST', headers, body: JSON.stringify(body) });
  let j = {};
  try { j = await r.json(); } catch (e) { /* ignore */ }
  if (!r.ok || j.error) throw new Error('ACC:' + (j.error || 'SERVER_ERROR'));
  return j;
}
export async function signIn(login, password) {
  const body = { action: 'login', login, password, app: APP };
  if (IS_POS) body.device_token = deviceToken();
  const j = await accountCall(body);
  const { error } = await sb.auth.setSession({ access_token: j.access_token, refresh_token: j.refresh_token });
  if (error) throw error;
}
// POS machine pairing
export async function deviceRegister(name) {
  return accountCall({ action: 'device_register', device_token: deviceToken(), name });
}
export async function deviceStatus() {
  return accountCall({ action: 'device_status', device_token: deviceToken() });
}
export async function listDevices() { return check(await sb.rpc('list_devices')); }
export async function setDevice(id, status, name) { check(await sb.rpc('set_device', { p_id: id, p_status: status, p_name: name || null })); }
// Owner home + reports
export async function dashboard(date) { return check(await sb.rpc('dashboard', { p_date: date || null })); }
export async function insights(date) { return check(await sb.rpc('insights', { p_date: date || null })); }
// v15: everything every login did, filter by person / kinds
export async function activityLog(limit, before, actorId, kinds) {
  return check(await sb.rpc('activity_log', { p_limit: limit || 50, p_before: before || null, p_actor: actorId || null, p_kinds: kinds && kinds.length ? kinds : null }));
}
export async function activityPeople() { return check(await sb.rpc('activity_people')); }
export async function activityFeed(limit, before) { return check(await sb.rpc('activity_feed', { p_limit: limit || 40, p_before: before || null })); }
export async function customerProfile(id) { return check(await sb.rpc('customer_profile', { p_id: id })); }
export async function searchAll(q) { return check(await sb.rpc('search_all', { p_q: q })); }
export async function uploadAvatar(blob) {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('Log in first');
  const path = `${user.id}/${Date.now()}.jpg`;
  const up = await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
  if (up.error) throw up.error;
  const url = sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
  check(await sb.rpc('set_my_avatar', { p_url: url }));
  return url;
}
export async function removeAvatar() { check(await sb.rpc('set_my_avatar', { p_url: null })); }
export async function vapidPublicKey() { return check(await sb.rpc('vapid_public_key')); }
export async function savePushSubscription(endpoint, p256dh, auth, device) {
  check(await sb.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_device: device }));
}
export async function deletePushSubscription(endpoint) { check(await sb.rpc('delete_push_subscription', { p_endpoint: endpoint })); }
export async function testPush() { check(await sb.rpc('notify_me_test')); }
export async function staffCheckin() { return check(await sb.rpc('staff_checkin')); }
export async function updateMyPrefs(prefs) { return check(await sb.rpc('update_my_prefs', { p_prefs: prefs })); }
export async function getBill(id) {
  const row = check(await sb.from('bills')
    .select('id, bill_no, bill_time, bill_date, customer_id, customer_type, customer_name, billed_by_name, payment_mode, subtotal, discount, discount_reason, total, status, cancel_reason, offline_at, client_ref, taxable, gst_amount, round_off, gst_mode')
    .eq('id', id).maybeSingle());
  if (!row) throw new Error('Bill not found');
  return { ...row, customer_name: row.customer_name || 'Cash customer', items: await getBillItems(id) };
}
export async function salesReport(from, to) { return check(await sb.rpc('sales_report', { p_from: from, p_to: to })); }

export async function signUp(fields) { await accountCall({ action: 'signup', ...fields }); }
export async function forgotPassword(login) {
  return accountCall({ action: 'forgot', login, origin: window.location.origin });
}
export async function setNewPassword(password) {
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw error;
  recovery = false;
  if (/type=recovery|access_token/.test(window.location.hash || '')) window.history.replaceState(null, '', window.location.pathname);
}
export async function signOut() { recovery = false; await sb.auth.signOut(); }
export async function getMyProfile() {
  return check(await sb.rpc('my_access'));
}
export async function updateMyDetails(fullName, phone) {
  check(await sb.rpc('update_my_details', { p_full_name: fullName, p_phone: phone }));
}

// ---------- users & roles (owner / Users permission) ----------
export async function listUsers() { return check(await sb.rpc('list_users')); }
export async function approveUser(id, role) { check(await sb.rpc('approve_user', { p_user: id, p_role: role })); }
export async function setUserRole(id, role) { check(await sb.rpc('set_user_role', { p_user: id, p_role: role })); }
export async function setUserActive(id, active) { check(await sb.rpc('set_user_active', { p_user: id, p_active: active })); }
export async function updateUser(id, fullName, username, phone) {
  check(await sb.rpc('update_user', { p_user: id, p_full_name: fullName, p_username: username, p_phone: phone }));
}
export async function adminSetPassword(id, password) { await accountCall({ action: 'set_password', user_id: id, password }, true); }
export async function adminSetEmail(id, email) { await accountCall({ action: 'set_email', user_id: id, email }, true); }
export async function listRoles() {
  return check(await sb.from('roles').select('code, name, name_hi, permissions, is_system, active, sort_order, app_access').order('sort_order').order('name'));
}
export async function saveRole(code, name, nameHi, permissions, active, appAccess) {
  return check(await sb.rpc('save_role', { p_code: code || '', p_name: name, p_name_hi: nameHi, p_permissions: permissions, p_active: active, p_app_access: appAccess || 'both' }));
}
export async function listAccountChanges() {
  return check(await sb.from('account_changes').select('at, by_name, target, action, detail').order('id', { ascending: false }).limit(50));
}
export async function ping() {
  check(await sb.from('settings').select('key').limit(1));
  return true;
}

// ---------- catalog for the counter ----------
export async function loadCatalog() {
  const [customers, products, prices, stock, settings, types, schemes] = await Promise.all([
    sb.from('customer_list').select('id, name, phone, customer_type, credit_allowed, approved, bills_90d')
      .order('bills_90d', { ascending: false }).order('name'),
    sb.from('products').select('id, name, pack_size, unit, pack_per_carton, category, barcode, gst_rate, hsn_code, gst_on').eq('active', true).order('id'),
    sb.from('current_prices').select('product_id, customer_type, rate'),
    sb.from('stock_on_hand').select('product_id, qty'),
    sb.from('settings').select('key, num_value, text_value'),
    sb.from('customer_types').select('code, name, name_hi, sort_order, active').order('sort_order'),
    sb.from('schemes').select('id, name, product_id, customer_type, buy_qty, free_product_id, free_qty, valid_from, valid_to').eq('active', true),
  ]);
  const set = {};
  check(settings).forEach((x) => { set[x.key] = x.num_value != null ? Number(x.num_value) : x.text_value; });
  setTypes(check(types));
  return {
    customers: check(customers), products: check(products), prices: check(prices), stock: check(stock),
    types: check(types), schemes: check(schemes), settings: set,
    maxStaffDiscountPct: Number(set.max_staff_discount_pct || 0),
  };
}

// ---------- bills ----------
export async function createBill({ customerId, newCustomer, paymentMode, items, discount, discountReason, device, clientRef, offlineAt }) {
  return check(await sb.rpc('create_bill_v3', {
    p_customer_id: customerId || null,
    p_payment_mode: paymentMode,
    p_items: items,
    p_device: device || 'web',
    p_discount: discount || 0,
    p_discount_reason: discountReason || null,
    p_new_customer_name: newCustomer ? newCustomer.name : null,
    p_new_customer_type: newCustomer ? newCustomer.type : null,
    p_new_customer_phone: newCustomer ? newCustomer.phone || null : null,
    p_client_ref: clientRef || null,
    p_offline_at: offlineAt || null,
  }));
}
export async function getBillItems(billId) {
  return check(await sb.from('bill_items').select('product_id, qty, rate, amount, is_free, gst_rate, taxable, gst_amount, hsn_code').eq('bill_id', billId).order('id'));
}
export async function listBillsForDate(date) {
  const rows = check(await sb.from('bills')
    .select('id, bill_no, bill_time, bill_date, customer_id, customer_type, customer_name, billed_by_name, payment_mode, subtotal, discount, discount_reason, total, status, cancel_reason, offline_at, client_ref, taxable, gst_amount, round_off, gst_mode, customers(name, approved)')
    .eq('bill_date', date).order('id', { ascending: false }));
  return rows.map((r) => ({
    ...r,
    customer_name: r.customer_name || (r.customers ? r.customers.name : ''),
    customer_approved: r.customers ? r.customers.approved : true,
  }));
}
export async function cancelBill(billId, reason) {
  return check(await sb.rpc('cancel_bill', { p_bill_id: billId, p_reason: reason }));
}
export async function usualItems(customerId) {
  return check(await sb.rpc('usual_items', { p_customer_id: customerId }));
}
export async function lastBillItems(customerId) {
  const b = one(check(await sb.from('bills').select('id').eq('customer_id', customerId).eq('status', 'ACTIVE')
    .order('id', { ascending: false }).limit(1)));
  if (!b) return [];
  return check(await sb.from('bill_items').select('product_id, qty').eq('bill_id', b.id).eq('is_free', false));
}
export async function getBillReturns(billId) {
  return check(await sb.from('bill_returns').select('product_id, qty, amount, refund_mode, restocked, reason, return_date').eq('bill_id', billId).order('id'));
}
export async function returnItems(billId, items, reason, refundMode, restock) {
  return check(await sb.rpc('return_items', { p_bill_id: billId, p_items: items, p_reason: reason, p_refund_mode: refundMode, p_restock: restock }));
}

// ---------- customers and types ----------
export async function approveCustomer(customerId) {
  const rows = check(await sb.from('customers').update({ approved: true }).eq('id', customerId).select('id'));
  if (!rows || rows.length === 0) throw new Error('Not allowed for your role');
}
export async function listCustomerTypes() {
  const types = check(await sb.from('customer_types').select('code, name, name_hi, sort_order, active').order('sort_order'));
  setTypes(types);
  return types;
}
export async function addCustomerType(name, nameHi, copyFrom) {
  return check(await sb.rpc('add_customer_type', { p_name: name, p_name_hi: nameHi, p_copy_rates_from: copyFrom }));
}
export async function updateCustomerType(code, fields) {
  const rows = check(await sb.from('customer_types').update(fields).eq('code', code).select('code'));
  if (!rows || rows.length === 0) throw new Error('Not allowed for your role');
}
export async function listAllCustomers() {
  return check(await sb.from('customers').select('id, name, phone, customer_type, credit_allowed, credit_limit, approved, active').order('name'));
}
export async function updateCustomer(id, fields) {
  const rows = check(await sb.from('customers').update(fields).eq('id', id).select('id'));
  if (!rows || rows.length === 0) throw new Error('Not allowed for your role');
}

// ---------- credit ledger ----------
export async function listLedger() {
  return check(await sb.from('customer_ledger').select('*').order('balance', { ascending: false }));
}
export async function customerStatement(customerId) {
  const [bills, pays, rets] = await Promise.all([
    sb.from('bills').select('id, bill_no, bill_date, total').eq('customer_id', customerId).eq('status', 'ACTIVE').eq('payment_mode', 'UDHAAR'),
    sb.from('payments').select('id, amount, mode, note, pay_date, payment_cancellations(reason)').eq('customer_id', customerId),
    sb.from('bill_returns').select('id, amount, return_date, reason, bills!inner(customer_id, bill_no)').eq('bills.customer_id', customerId).eq('refund_mode', 'CREDIT'),
  ]);
  return {
    bills: check(bills),
    payments: check(pays).map((p) => ({ ...p, cancelled: !!one(p.payment_cancellations), cancel_reason: (one(p.payment_cancellations) || {}).reason })),
    returns: check(rets).map((r) => ({ ...r, bill_no: r.bills ? r.bills.bill_no : '' })),
  };
}
export async function recordPayment(customerId, amount, mode, note) {
  return check(await sb.rpc('record_payment', { p_customer_id: customerId, p_amount: amount, p_mode: mode, p_note: note || null }));
}
export async function cancelPayment(paymentId, reason) {
  return check(await sb.rpc('cancel_payment', { p_payment_id: paymentId, p_reason: reason }));
}

// ---------- salesman ----------
export async function listSalesmen() {
  return check(await sb.from('salesmen').select('id, name, phone, rate_type, active').order('name'));
}
export async function addSalesman(fields) { check(await sb.from('salesmen').insert(fields)); }
export async function updateSalesman(id, fields) {
  const rows = check(await sb.from('salesmen').update(fields).eq('id', id).select('id'));
  if (!rows || rows.length === 0) throw new Error('Not allowed for your role');
}
export async function tripsForDate(date) {
  const rows = check(await sb.from('trips').select('id, salesman_id, trip_date, trip_moves(product_id, qty, kind), trip_settlements(*)').eq('trip_date', date).order('id'));
  return rows.map((r) => ({ ...r, settlement: one(r.trip_settlements) }));
}
export async function tripLoad(salesmanId, items) {
  return check(await sb.rpc('trip_load', { p_salesman_id: salesmanId, p_items: items }));
}
export async function tripSettle(tripId, returns, cash, upi, credit, creditDetails, note) {
  return check(await sb.rpc('trip_settle', {
    p_trip_id: tripId, p_returns: returns, p_cash: cash, p_upi: upi, p_credit: credit,
    p_credit_details: creditDetails || null, p_note: note || null,
  }));
}

// ---------- stock ----------
export async function stockIn(productId, qty, note) {
  return check(await sb.rpc('stock_in', { p_product_id: productId, p_qty: qty, p_note: note || null }));
}
export async function recordDamage(productId, qty, reason) {
  return check(await sb.rpc('record_damage', { p_product_id: productId, p_qty: qty, p_reason: reason }));
}
// owner / CMA: set the real stock; the database records the difference as a correction (v15)
export const CORRECT_REASONS = ['WRONG_ENTRY', 'WEIGHT_ERROR', 'SHELF_COUNT', 'LOST', 'OTHER'];
export async function correctStock(productId, newQty, reason, note) {
  return check(await sb.rpc('correct_stock', { p_product_id: productId, p_new_qty: newQty, p_reason: reason, p_note: note || null }));
}
export async function getStock() {
  return check(await sb.from('stock_on_hand').select('product_id, name, pack_size, unit, qty').order('name').order('pack_size'));
}

// ---------- day close ----------
export async function getDaySummary(date) {
  const [bills, pays, rets, setts, exps] = await Promise.all([
    sb.from('bills').select('total, payment_mode').eq('bill_date', date).eq('status', 'ACTIVE'),
    sb.from('payments').select('amount, mode, payment_cancellations(reason)').eq('pay_date', date),
    sb.from('bill_returns').select('amount, refund_mode').eq('return_date', date),
    sb.from('trips').select('trip_settlements(cash, settled_at)').eq('trip_date', date),
    sb.from('cash_expenses').select('amount').eq('exp_date', date).is('cancelled_at', null),
  ]);
  const b = check(bills);
  const sum = (arr, f) => arr.reduce((s, x) => s + Number(f(x) || 0), 0);
  return {
    count: b.length,
    cashBills: sum(b.filter((x) => x.payment_mode === 'CASH'), (x) => x.total),
    upi: sum(b.filter((x) => x.payment_mode === 'UPI'), (x) => x.total),
    udhaar: sum(b.filter((x) => x.payment_mode === 'UDHAAR'), (x) => x.total),
    cashPayments: sum(check(pays).filter((p) => p.mode === 'CASH' && !one(p.payment_cancellations)), (p) => p.amount),
    cashRefunds: sum(check(rets).filter((r) => r.refund_mode === 'CASH'), (r) => r.amount),
    salesmanCash: sum(check(setts).map((t) => one(t.trip_settlements)).filter(Boolean), (s) => s.cash),
    // before the v14 database change the table doesn't exist yet: count 0 instead of failing
    cashExpenses: exps.error ? 0 : sum(exps.data || [], (x) => x.amount),
  };
}
export async function getDayClosing(date) {
  return check(await sb.from('day_closings').select('*').eq('close_date', date).maybeSingle());
}
export async function closeDay(countedCash, note) {
  return check(await sb.rpc('close_day', { p_counted_cash: countedCash, p_note: note || null }));
}
export async function reopenDay(date) { check(await sb.rpc('reopen_day', { p_date: date })); }

// ---------- cash expenses (money taken out of the galla) ----------
export const EXPENSE_CATS = ['SALARY', 'TEA', 'SUPPLIES', 'TRANSPORT', 'REPAIR', 'OTHER'];
export async function listExpenses(from, to) {
  return check(await sb.from('cash_expenses').select('*').gte('exp_date', from).lte('exp_date', to || from)
    .order('created_at', { ascending: false }));
}
export async function addExpense(category, amount, paidTo, note) {
  return check(await sb.rpc('add_expense', { p_category: category, p_amount: amount, p_paid_to: paidTo || null, p_note: note || null }));
}
export async function cancelExpense(id, reason) {
  return check(await sb.rpc('cancel_expense', { p_id: id, p_reason: reason }));
}

// ---------- owner / CMA: products, rates, schemes, settings ----------
export async function listProducts() {
  return check(await sb.from('products').select('id, name, pack_size, unit, pack_per_carton, category, barcode, active, gst_rate, hsn_code, gst_on').order('id'));
}
export async function addProduct(fields) { check(await sb.from('products').insert(fields)); }
export async function updateProduct(id, fields) {
  const rows = check(await sb.from('products').update(fields).eq('id', id).select('id'));
  if (!rows || rows.length === 0) throw new Error('Not allowed for your role');
}
export async function productChanges(limit = 30) {
  return check(await sb.from('product_changes').select('id, product_id, field, old_value, new_value, by_name, at').order('at', { ascending: false }).limit(limit));
}
export async function saveProduct(id, product, rates) {
  return check(await sb.rpc('save_product', { p_id: id, p_product: product, p_rates: rates }));
}
export async function deleteProduct(id) { check(await sb.rpc('delete_product', { p_id: id })); }
export async function productUsage() { return check(await sb.rpc('product_usage')); }
export async function allPrices() { return check(await sb.from('current_prices').select('product_id, customer_type, rate')); }
export async function setRate(productId, type, rate) {
  return check(await sb.rpc('set_rate', { p_product_id: productId, p_customer_type: type, p_rate: rate }));
}
export async function listSchemes() {
  return check(await sb.from('schemes').select('*').order('id', { ascending: false }));
}
export async function addScheme(fields) { check(await sb.from('schemes').insert(fields)); }
export async function updateScheme(id, fields) {
  const rows = check(await sb.from('schemes').update(fields).eq('id', id).select('id'));
  if (!rows || rows.length === 0) throw new Error('Not allowed for your role');
}
export async function getSettings() {
  const rows = check(await sb.from('settings').select('key, num_value, text_value'));
  const set = {};
  rows.forEach((x) => { set[x.key] = x.num_value != null ? Number(x.num_value) : x.text_value; });
  return set;
}
export async function updateSetting(key, value, isText) {
  const rows = check(await sb.from('settings').update(isText ? { text_value: value || null, updated_at: new Date().toISOString() }
    : { num_value: value, updated_at: new Date().toISOString() }).eq('key', key).select('key'));
  if (!rows || rows.length === 0) throw new Error('Not allowed for your role: settings');
}

// ---------- alerts, problem reports, backup ----------
export async function listAlerts() {
  return check(await sb.from('owner_alerts').select('*').order('at', { ascending: false }).limit(200));
}
export async function reportProblem(report) {
  check(await sb.from('problem_reports').insert(report));
}
export async function listProblems() {
  return check(await sb.from('problem_reports').select('id, reporter_name, message, screen, device_info, app_version, details, status, created_at')
    .order('id', { ascending: false }).limit(50));
}
export async function markProblemFixed(id) {
  const rows = check(await sb.from('problem_reports').update({ status: 'FIXED' }).eq('id', id).select('id'));
  if (!rows || rows.length === 0) throw new Error('Not allowed for your role');
}
export async function exportData(from, to) {
  const [bills, pays, rets] = await Promise.all([
    sb.from('bills').select('bill_no, bill_date, bill_time, offline_at, customer_name, customer_type, payment_mode, subtotal, discount, discount_reason, taxable, gst_amount, round_off, gst_mode, total, status, cancel_reason, billed_by_name, bill_items(product_id, qty, rate, amount, is_free, gst_rate, taxable, gst_amount, hsn_code)')
      .gte('bill_date', from).lte('bill_date', to).order('id'),
    sb.from('payments').select('pay_date, amount, mode, note, customers(name), payment_cancellations(reason)').gte('pay_date', from).lte('pay_date', to).order('id'),
    sb.from('bill_returns').select('return_date, qty, amount, refund_mode, restocked, reason, product_id, bills(bill_no)').gte('return_date', from).lte('return_date', to).order('id'),
  ]);
  return { bills: check(bills), payments: check(pays), returns: check(rets) };
}

// Only the demo can pretend the internet is off
export function setSimulatedOffline() {}
export function getSimulatedOffline() { return false; }
