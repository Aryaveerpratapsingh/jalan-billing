// GST on a bill — the same maths as the database (create_bill_v3), so the screen and the saved bill agree.
// mode: 'ADD' = rates are before GST (GST added at the end), 'INCL' = rates include GST, 'OFF' = no GST.
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const pgRound = (n) => (n < 0 ? -Math.round(-n) : Math.round(n)); // Postgres rounds .5 away from zero

export function gstMode(settings) {
  const m = settings && settings.gst_mode;
  return m === 'ADD' || m === 'INCL' ? m : 'OFF';
}

// lines: [{ amount, gst_rate }] (paid lines only, not free ones)
export function computeBill(lines, discount, mode, roundOn = true) {
  const subtotal = r2(lines.reduce((s, l) => s + Number(l.amount || 0), 0));
  const disc = r2(Number(discount || 0));
  let left = r2(subtotal - disc);
  const per = lines.map((l, i) => {
    let net;
    if (i === lines.length - 1) net = left;
    else if (subtotal > 0) { net = r2(r2(Number(l.amount || 0)) * (subtotal - disc) / subtotal); left = r2(left - net); }
    else net = 0;
    const rate = mode === 'OFF' ? 0 : Number(l.gst_rate || 0);
    const g = mode === 'INCL' ? r2(net - net / (1 + rate / 100)) : r2(net * rate / 100);
    return { rate, taxable: mode === 'INCL' ? r2(net - g) : net, gst: g };
  });
  const gst = r2(per.reduce((s, x) => s + x.gst, 0));
  const taxable = r2(per.reduce((s, x) => s + x.taxable, 0));
  const gross = r2(subtotal - disc + (mode === 'ADD' ? gst : 0));
  const roundOff = roundOn ? r2(pgRound(gross) - gross) : 0;
  return { subtotal, discount: disc, per, gst, taxable, roundOff, total: r2(gross + roundOff), mode };
}

// GST split by rate for the bill footer: [{ rate, taxable, gst }] (CGST and SGST are half each)
export function byRate(items) {
  const m = {};
  (items || []).filter((x) => !x.is_free && Number(x.gst_rate) > 0).forEach((x) => {
    const k = Number(x.gst_rate);
    m[k] = m[k] || { rate: k, taxable: 0, gst: 0 };
    m[k].taxable = r2(m[k].taxable + Number(x.taxable || 0));
    m[k].gst = r2(m[k].gst + Number(x.gst_amount || 0));
  });
  return Object.values(m).sort((a, b) => a.rate - b.rate);
}
export const pctText = (n) => (Number(n) % 1 === 0 ? String(Number(n)) : Number(n).toFixed(2).replace(/0$/, '')) + '%';
