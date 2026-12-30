// Stockly's offline helper: keeps the app itself on the phone so it opens without signal.
// Household data always comes fresh from the server (never cached here).
const CACHE = 'stockly-shell-v2';
const SHELL = ['/apps/stockly/', '/apps/stockly/manifest.webmanifest', '/apps/stockly/icon-192.png', '/apps/stockly/icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  // Newest version first; the saved copy only when offline.
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && (SHELL.includes(u.pathname) || u.pathname === '/vendor/zxing/zxing.min.js')) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/apps/stockly/') : Response.error()))));
});
