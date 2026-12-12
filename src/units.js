// The shop sells and counts everything in kilos (Titu, 5 Dec): rates per kg, bills in kg, stock in kg.
// Packets are never counted. These helpers only add the "kg" word where a product is sold by weight.
export const isKg = (p) => !!p && p.unit === 'kg';
// One tap on the bill adds 1 (1 kg for kilo products — the smallest sale)
export const tapStep = () => 1;
// "5 kg" for kilo products, "5 pkt" for products sold as packs (Titu, 12 Dec: some are sold as packs)
export function qtyWithUnit(p, qty, qtyText) { return qtyText(qty) + (isKg(p) ? ' kg' : p ? ' pkt' : ''); }
