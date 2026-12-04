// Any screen can ask the app to open a bill or a customer page in a sheet.
export function openBill(id) { window.dispatchEvent(new CustomEvent('jalan-open', { detail: { kind: 'bill', id } })); }
export function openCustomer(id) { window.dispatchEvent(new CustomEvent('jalan-open', { detail: { kind: 'customer', id } })); }

// Phone number → links that open the dialer / WhatsApp
export function phoneDigits(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (d.length === 10) return '91' + d;
  if (d.length === 12 && d.startsWith('91')) return d;
  if (d.length === 11 && d.startsWith('0')) return '91' + d.slice(1);
  return d.length >= 10 ? d : '';
}
export const telLink = (p) => (phoneDigits(p) ? 'tel:+' + phoneDigits(p) : '');
export const waLink = (p, text) => (phoneDigits(p) ? 'https://wa.me/' + phoneDigits(p) + (text ? '?text=' + encodeURIComponent(text) : '') : '');
