// Keeps both apps (Admin at / and POS at /pos/) on the device so they open even without internet.
// Bills are kept separately by the app (see offline.js); this file only stores the app's own files.
const CACHE = 'jalan-app-v22';
const pageFor = (path) => (path === '/pos' || path.startsWith('/pos/') ? '/pos/index.html' : '/index.html');
// On install, also save this version's app files (named in index.html) so the first open after an update is instant
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    await c.addAll(['/index.html', '/pos/index.html', '/manifest.webmanifest', '/pos/manifest.webmanifest', '/icon-192.png']);
    const html = await (await c.match('/index.html')).text();
    const files = [...new Set((html.match(/\/assets\/[^"']+\.(?:js|css|png|svg|woff2?)/g) || []))];
    await c.addAll(files);
  }).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
const wait = (ms) => new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // database calls always go to the internet
  if (url.searchParams.has('check')) return; // "is there a new version?" checks: straight to the internet, never saved
  if (e.request.mode === 'navigate') {
    const page = pageFor(url.pathname);
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const saved = await cache.match(page);
      const fresh = fetch(e.request).then((r) => { if (r.ok) cache.put(page, r.clone()); return r; });
      // Normal open: show the saved copy at once, refresh it quietly. "Update ready" (?fresh=) waits for the new copy.
      if (saved && !url.searchParams.has('fresh')) { e.waitUntil(fresh.catch(() => {})); return saved; }
      try { return await Promise.race([fresh, wait(saved ? 8000 : 15000)]); }
      catch (err) { return saved || (await cache.match(page)) || Response.error(); }
    })());
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  })));
});

// Phone notifications (alerts from the shop)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: 'Jalan App', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Jalan App', {
    body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: d.tag || undefined,
    data: { url: d.url || '/' }, vibrate: [80, 40, 80],
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const mine = list.find((c) => new URL(c.url).pathname === '/' || new URL(c.url).pathname === '/index.html');
    if (mine) { mine.postMessage({ type: 'open', url }); return mine.focus(); }
    return self.clients.openWindow(url);
  }));
});
