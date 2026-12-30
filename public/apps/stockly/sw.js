// Stockly's offline helper: keeps the app itself on the phone so it opens without signal.
// Household data always comes fresh from the server (never cached here).
const CACHE = 'stockly-shell-v2';
const SHELL = ['/apps/stockly/', '/apps/stockly/manifest.webmanifest', '/apps/stockly/icon-192.png', '/apps/stockly/icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== 'stockly-cutout-v1').map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  // The photo helper's model is big and never changes at this address: download it once
  if (u.pathname.startsWith('/vendor/cutout/')) { e.respondWith(caches.open('stockly-cutout-v1').then(async (c) => { const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; })); return; }
  // Newest version first; the saved copy only when offline.
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && (SHELL.includes(u.pathname) || u.pathname === '/vendor/zxing/zxing.min.js')) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/apps/stockly/') : Response.error()))));
});
