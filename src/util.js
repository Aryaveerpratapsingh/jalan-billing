// Small helpers used by every screen

// Today's date in India as YYYY-MM-DD (matches the database's bill_date)
export function todayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function money(n) {
  const v = Number(n || 0);
  return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function timeIST(ts) {
  return new Date(ts).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit',
  });
}

export function dateIST(ts) {
  return new Date(ts).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
  });
}

export function qtyText(q) {
  const n = Number(q);
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

// Print the bill. The demo page can't print (the preview window blocks it).
export function printBill(isDemo, showNote) {
  if (isDemo) { showNote(); return; }
  window.print();
}
