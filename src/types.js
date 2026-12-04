import { ENGLISH_ONLY } from './appmode.js';
// Customer types come from the database, so the owner/CMA can add, rename
// or remove them. Every screen reads their names from here.
import { t } from './i18n.js';

let TYPES = [];

export function setTypes(list) {
  TYPES = (list || []).slice().sort((a, b) => a.sort_order - b.sort_order);
}

export function allTypes() { return TYPES; }
export function activeTypes() { return TYPES.filter((x) => x.active); }

// "Distributor / वितरक"
export function typeLabel(code) {
  const x = TYPES.find((y) => y.code === code);
  if (!x) {
    const fixed = t('type_' + code);
    return fixed === 'type_' + code ? code : fixed;
  }
  return x.name_hi && !ENGLISH_ONLY ? `${x.name} / ${x.name_hi}` : x.name;
}

// The four original types keep their colours; new ones get a neutral chip
const COLOURED = ['RETAIL', 'DISTRIBUTOR', 'UPPER_BAZAR', 'PANDRA'];
export function typeClass(code) {
  return 'type-chip ' + (COLOURED.includes(code) ? 'type-' + code : 'type-OTHER');
}
