// Which app is this?
//   "pos"   = counter machine (/pos/): billing work only, machine must be approved
//   "admin" = owners' phones (/): home, bills, reports, control
//   "all"   = DEMO ONLY: every screen together, used for testing and the demo page
// The demo page can pick with ?app=pos or ?app=admin
function detect() {
  if (typeof window === 'undefined') return 'admin';
  const demo = import.meta.env && String(import.meta.env.MODE).includes('demo');
  const q = new URLSearchParams(window.location.search).get('app');
  if (q === 'pos' || q === 'admin' || (demo && q === 'all')) return q;
  if (demo) return 'all';
  if (window.location.pathname === '/pos' || window.location.pathname.startsWith('/pos/')) return 'pos';
  return document.documentElement.dataset.app === 'pos' ? 'pos' : 'admin';
}
export const APP = detect();
export const IS_POS = APP === 'pos';
export const IS_ALL = APP === 'all';
export const IS_ADMIN = APP === 'admin';
// The phone app (Jalan App) is used by the owner, CMA and Titu: English only.
// The counter POS keeps English / हिन्दी for the staff.
export const ENGLISH_ONLY = IS_ADMIN;
