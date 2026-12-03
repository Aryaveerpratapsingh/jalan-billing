// Light / dark look, remembered on this device
const KEY = 'jfm_theme_v1';

export function getTheme() {
  try { return window.localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; }
}
export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', theme);
}
export function setTheme(theme) {
  try { window.localStorage.setItem(KEY, theme); } catch (e) { /* storage blocked: still switch for now */ }
  applyTheme(theme);
}
