// Light / dark look, remembered on this device.
// "system" follows the phone's own setting (and changes when the phone changes).
const KEY = 'jfm_theme_v1';
let mode = 'light';
let mq = null;

function stored() {
  try { const v = window.localStorage.getItem(KEY); return v === 'dark' || v === 'light' || v === 'system' ? v : null; } catch (e) { return null; }
}
function systemDark() {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return false; }
}
function effective(m) { return m === 'system' ? (systemDark() ? 'dark' : 'light') : m; }

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', theme);
  const tc = document.querySelector('meta[name="theme-color"]');
  if (tc) tc.setAttribute('content', theme === 'dark' ? '#14152e' : '#282979');
}

// Start-up: defaultMode is used when the person never chose (phone app: "system")
export function initTheme(defaultMode = 'light') {
  mode = stored() || defaultMode;
  applyTheme(effective(mode));
  try {
    mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { if (mode === 'system') applyTheme(effective('system')); window.dispatchEvent(new Event('jalan-theme')); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else mq.addListener(onChange);
  } catch (e) { /* old browser */ }
}
export function getThemeMode() { return mode; }
export function getTheme() { return effective(mode); }
export function setThemeMode(m) {
  mode = m;
  try { window.localStorage.setItem(KEY, m); } catch (e) { /* storage blocked: still switch for now */ }
  applyTheme(effective(m));
  window.dispatchEvent(new Event('jalan-theme'));
}
// Old callers: setTheme('dark' | 'light')
export function setTheme(theme) { setThemeMode(theme); }
