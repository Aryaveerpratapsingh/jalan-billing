// Bill safety on THIS device (the counter machine).
// 1. Pending queue: a bill that could not reach the database (no internet) is kept
//    here with its own ID and sent automatically later. The database ignores a
//    second copy with the same ID, so a bill is never saved twice.
// 2. Journal: a copy of every bill made on this device (last 3 days).
// 3. Draft: the bill being typed is saved on every change (survives a reload or crash).
// 4. Held bills, saved rates/customers for offline use, recent errors for troubleshooting.
export const APP_VERSION = '9.5.1';

const K = {
  pending: 'jfm_pending_v1', journal: 'jfm_journal_v1', draft: 'jfm_draft_v1', held: 'jfm_held_v1',
  errors: 'jfm_errors_v1', device: 'jfm_device_v1', catalog: 'jfm_catalog_v1', profile: 'jfm_profile_v1',
  outbox: 'jfm_outbox_v1', seq: 'jfm_offseq_v1', lastSync: 'jfm_lastsync_v1', autoprint: 'jfm_autoprint_v1',
};
const mem = {};

function read(k, dflt) {
  try { const v = window.localStorage.getItem(k); return v ? JSON.parse(v) : dflt; }
  catch (e) { return k in mem ? mem[k] : dflt; }
}
function write(k, v) {
  mem[k] = v;
  try { window.localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
}
export function storageOk() {
  try { window.localStorage.setItem('jfm_t', '1'); window.localStorage.removeItem('jfm_t'); return true; }
  catch (e) { return false; }
}

export function uuid() {
  try { if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID(); } catch (e) { /* older browser */ }
  return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}
export function deviceId() {
  let d = read(K.device, null);
  if (!d) { d = 'D' + uuid().replace(/-/g, '').slice(0, 6).toUpperCase(); write(K.device, d); }
  return d;
}

// Is this a "could not reach the server" problem (keep the bill) or a rule the
// database refused (show the message)?
export function isNetworkError(e) {
  if (!e) return false;
  if (e.isTimeout || e.isOffline) return true;
  if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return false;
  const m = (e.message || String(e)) + '';
  return /Failed to fetch|NetworkError|Load failed|network request failed|ERR_|timeout|fetch/i.test(m);
}
export function withTimeout(promise, ms) {
  let t;
  const timer = new Promise((_, reject) => {
    t = setTimeout(() => { const e = new Error('timeout'); e.isTimeout = true; reject(e); }, ms);
  });
  return Promise.race([promise, timer]).finally(() => clearTimeout(t));
}

// ---------- listeners (header badge, help panel) ----------
const listeners = new Set();
export function onSafetyChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }
function notify() { listeners.forEach((cb) => { try { cb(); } catch (e) { /* ignore */ } }); }

// ---------- pending queue ----------
export function listPending() { return read(K.pending, []); }
export function pendingCount() { return listPending().length; }
export function addPending({ clientRef, payload, offlineAt, receipt }) {
  const n = read(K.seq, 0) + 1;
  write(K.seq, n);
  const provisional = `OFF-${deviceId()}-${String(n).padStart(4, '0')}`;
  const item = { clientRef, payload, offlineAt, provisional, receipt, attempts: 0, status: 'PENDING', lastError: null, createdAt: new Date().toISOString() };
  write(K.pending, [...listPending(), item]);
  notify();
  return item;
}
function savePending(list) { write(K.pending, list); notify(); }
export function lastSyncTime() { return read(K.lastSync, null); }

let syncing = false;
// Send every waiting bill. Stops at the first "no internet"; a bill the database
// refuses is kept and marked for the owner.
export async function syncPending(api) {
  if (syncing) return { sent: 0 };
  syncing = true;
  let sent = 0;
  try {
    for (const item of listPending()) {
      if (item.status !== 'PENDING') continue;
      try {
        const bill = await withTimeout(api.createBill({ ...item.payload, clientRef: item.clientRef, offlineAt: item.offlineAt }), 15000);
        savePending(listPending().filter((x) => x.clientRef !== item.clientRef));
        markJournalSynced(item.clientRef, bill);
        sent += 1;
      } catch (e) {
        const list = listPending().map((x) => (x.clientRef === item.clientRef
          ? { ...x, attempts: x.attempts + 1, lastError: (e && e.message) || String(e), status: isNetworkError(e) ? 'PENDING' : 'FAILED' } : x));
        savePending(list);
        if (isNetworkError(e)) break;
        import('./autoreport.js').then((m) => m.autoReport('A waiting bill was refused by the server: ' + ((e && e.message) || e), { clientRef: item.clientRef })).catch(() => {});
      }
    }
    if (sent > 0 || listPending().length === 0) write(K.lastSync, new Date().toISOString());
  } finally {
    syncing = false;
    notify();
  }
  return { sent };
}
export function retryFailed(clientRef) {
  savePending(listPending().map((x) => (x.clientRef === clientRef ? { ...x, status: 'PENDING' } : x)));
}

// ---------- journal (copy of every bill made on this device, last 3 days) ----------
export function addJournal(bill, items, extra = {}) {
  const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
  const list = read(K.journal, []).filter((j) => new Date(j.savedAt).getTime() > cutoff);
  list.push({ bill, items, savedAt: new Date().toISOString(), ...extra });
  write(K.journal, list);
  notify();
}
function markJournalSynced(clientRef, bill) {
  write(K.journal, read(K.journal, []).map((j) => (j.clientRef === clientRef ? { ...j, synced: true, finalNo: bill.bill_no } : j)));
}
export function listJournal() { return read(K.journal, []); }

export function journalCsv() {
  const rows = [['Saved at', 'Bill no', 'Final bill no', 'Customer', 'Type', 'Payment', 'Subtotal', 'Discount', 'Total', 'Billed by', 'Product id', 'Qty', 'Rate', 'Free']];
  listJournal().forEach((j) => {
    const b = j.bill;
    (j.items.length ? j.items : [{}]).forEach((it) => rows.push([
      j.savedAt, b.bill_no, j.finalNo || (j.synced === false ? 'NOT SENT YET' : b.bill_no), b.customer_name, b.customer_type,
      b.payment_mode, b.subtotal, b.discount, b.total, b.billed_by_name, it.product_id, it.qty, it.rate, it.is_free ? 'yes' : '',
    ]));
  });
  return toCsv(rows);
}
export function toCsv(rows) {
  return rows.map((r) => r.map((v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\n');
}
export function downloadText(filename, text) {
  try {
    const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return true;
  } catch (e) { return false; }
}

// ---------- draft + held bills ----------
export function saveDraft(d) { write(K.draft, d); }
export function loadDraft() { return read(K.draft, null); }
export function clearDraft() { write(K.draft, null); }
export function listHeld() { return read(K.held, []); }
export function addHeld(h) { write(K.held, [...listHeld(), { ...h, id: uuid(), at: new Date().toISOString() }]); notify(); }
export function removeHeld(id) { write(K.held, listHeld().filter((h) => h.id !== id)); notify(); }

// ---------- offline copies of rates/customers and my login profile ----------
export function saveCatalog(cat) { write(K.catalog, { cat, at: new Date().toISOString() }); }
export function loadCatalogCache() { return read(K.catalog, null); }
export function saveProfile(userId, p) { write(K.profile, { userId, p }); }
export function loadProfileCache(userId) { const x = read(K.profile, null); return x && x.userId === userId ? x.p : null; }

// ---------- troubleshooting ----------
export function logError(message, extra) {
  const list = read(K.errors, []);
  list.push({ at: new Date().toISOString(), message: String(message).slice(0, 500), extra: extra ? String(extra).slice(0, 500) : undefined });
  write(K.errors, list.slice(-30));
}
export function recentErrors() { return read(K.errors, []); }
export function clearErrors() { write(K.errors, []); }
export function listOutbox() { return read(K.outbox, []); }
export function addOutbox(report) { write(K.outbox, [...listOutbox(), report]); notify(); }
export function setOutbox(list) { write(K.outbox, list); notify(); }
export function deviceInfo() {
  try { return `${navigator.userAgent} · ${window.innerWidth}x${window.innerHeight} · ${navigator.onLine ? 'online' : 'offline'}`; }
  catch (e) { return 'unknown'; }
}
export function getAutoPrint() { return !!read(K.autoprint, false); }
export function setAutoPrint(v) { write(K.autoprint, !!v); }
