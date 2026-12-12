// The shop sells and counts everything in kilos (Titu, 5 Dec): rates per kg, bills in kg, stock in kg.
// Packets are never counted. These helpers only add the "kg" word where a product is sold by weight.
export const isKg = (p) => !!p && p.unit === 'kg';
// One tap on the bill adds 1 (1 kg for kilo products — the smallest sale)
export const tapStep = () => 1;
// "5 kg" for kilo products, "5 pkt" for products sold as packs (Titu, 12 Dec: some are sold as packs)
export function qtyWithUnit(p, qty, qtyText) { return qtyText(qty) + (isKg(p) ? ' kg' : p ? ' pkt' : ''); }

// Kilo products packed in bags ("10 kg", "35kg", "50 kg bag"): kg in one bag, so the counter can bill
// "1 bag" in one tap (1 bag of Besan 10 kg = 10 kg x rate). 0 for packets of 1 kg or less.
export function bagKg(p) {
  if (!isKg(p)) return 0;
  const m = String(p.pack_size || '').match(/(\d+(?:\.\d+)?)\s*kg/i);
  const kg = m ? Number(m[1]) : 0;
  return kg > 1 ? kg : 0;
}
