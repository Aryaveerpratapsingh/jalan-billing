// This POS machine's own secret. Made once, kept on the machine. The server keeps only
// a fingerprint of it, and the owner approves the machine from the Admin app.
const KEY = 'jalan.posDevice';
const NAME_KEY = 'jalan.posDeviceName';
function random(n) {
  const a = new Uint8Array(n);
  (window.crypto || window.msCrypto).getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}
export function deviceToken() {
  let tk = null;
  try { tk = localStorage.getItem(KEY); } catch (e) { /* ignore */ }
  if (!tk || tk.length < 32) {
    tk = random(32);
    try { localStorage.setItem(KEY, tk); } catch (e) { /* ignore */ }
  }
  return tk;
}
export function deviceName() {
  try { return localStorage.getItem(NAME_KEY) || ''; } catch (e) { return ''; }
}
export function setDeviceName(n) {
  try { localStorage.setItem(NAME_KEY, n); } catch (e) { /* ignore */ }
}
