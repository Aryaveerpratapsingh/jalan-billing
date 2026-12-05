// Keeps both apps (Admin at / and POS at /pos/) on the device so they open even without internet.
// Bills are kept separately by the app (see offline.js); this file only stores the app's own files.
const CACHE = 'jalan-app-v15';
const pageFor = (path) => (path === '/pos' || path.startsWith('/pos/') ? '/pos/index.html' : '/index.html');
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/index.html', '/pos/index.html', '/manifest.webmanifest', '/pos/manifest.webmanifest', '/icon-192.png']))
    .catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // database calls always go to the internet
  if (e.request.mode === 'navigate') {
    const page = pageFor(url.pathname);
    e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(page, copy)); } return r; })
      .catch(() => caches.match(page)));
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
