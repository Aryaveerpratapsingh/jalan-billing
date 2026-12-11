import { ENGLISH_ONLY } from './appmode.js';
// Who may do what. The database checks every action itself; this file only
// decides which tabs and buttons to SHOW, so people don't see things they can't use.
export const PERM_GROUPS = [
  ['permGroupCounter', ['bill_new', 'bills_view', 'stock_in', 'damage', 'credit', 'salesman', 'close_day', 'expenses']],
  ['permGroupPowers', ['discount_over', 'credit_over', 'cancel_bill', 'returns', 'cancel_payment', 'reopen_day', 'stock_adjust']],
  ['permGroupManage', ['reports', 'alerts', 'rates', 'customers', 'schemes', 'salesmen_manage', 'settings', 'backup', 'users', 'devices']],
];
export const ALL_PERMS = PERM_GROUPS.flatMap(([, keys]) => keys);

export function can(profile, key) {
  if (!profile) return false;
  if (profile.role === 'owner') return true;
  return Array.isArray(profile.permissions) && profile.permissions.includes(key);
}
export const canAny = (profile, keys) => keys.some((k) => can(profile, k));

// Old saved profiles (before roles became editable) had only a role name
export function withPermissions(p) {
  if (!p || Array.isArray(p.permissions)) return p;
  const base = {
    owner: ALL_PERMS,
    cma: ALL_PERMS.filter((k) => !['settings', 'users', 'reopen_day'].includes(k)),
    staff: ['bill_new', 'bills_view', 'stock_in', 'damage', 'credit', 'salesman', 'close_day', 'expenses'],
  };
  return { ...p, permissions: base[p.role] || [] };
}

export function roleLabel(profile) {
  if (!profile) return '';
  if (profile.role_name) return profile.role_name_hi && !ENGLISH_ONLY ? `${profile.role_name} / ${profile.role_name_hi}` : profile.role_name;
  return profile.role || '';
}

// Which permission each Manage section needs
export const MANAGE_SECTIONS = {
  alertsTab: 'alerts', productsRates: 'rates', schemes: 'schemes', customers: 'customers',
  salesmen: 'salesmen_manage', settingsTab: 'settings', backupTab: 'backup', usersTab: 'users', devicesTab: 'devices',
};
