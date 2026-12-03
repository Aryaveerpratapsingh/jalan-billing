// Tells the app when a newer version has gone live, so the installed icon on a phone/POS
// can reload itself with one tap. It compares the script file name in the live page with
// the one this copy was started from (Vite gives every build a new file name).
function currentScript() {
  const s = document.querySelector('script[type="module"][src*="/assets/"]');
  return s ? new URL(s.getAttribute('src'), location.href).pathname : null;
}
export async function newVersionLive() {
  const mine = currentScript();
  if (!mine || !navigator.onLine) return false;
  try {
    const page = location.pathname.startsWith('/pos') ? '/pos/index.html' : '/index.html';
    const r = await fetch(page + '?check=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return false;
    const html = await r.text();
    const m = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/) || html.match(/<script[^>]+src="([^"]+\/assets\/[^"]+)"/);
    return !!(m && new URL(m[1], location.href).pathname !== mine);
  } catch (e) { return false; }
}
export function watchForUpdates(onNew) {
  if (typeof window === 'undefined' || !('fetch' in window)) return () => {};
  let stopped = false;
  const check = async () => { if (!stopped && await newVersionLive()) onNew(); };
  const vis = () => { if (document.visibilityState === 'visible') check(); };
  document.addEventListener('visibilitychange', vis);
  window.addEventListener('online', check);
  const timer = setInterval(check, 5 * 60 * 1000);
  setTimeout(check, 4000);
  return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', check); };
}
