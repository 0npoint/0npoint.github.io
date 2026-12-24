// Fresh files when there is reception, the last good ones when there is none.
const C = 'twinghini', F = ['./', 'style.css', 'bridge.js', 'app.js', 'worklet.js', 'engine.wasm', 'icon.svg', 'icon-180.png', 'icon-512.png', 'manifest.json'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => c.addAll(F))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(C), old = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((r) => { if (r.ok && !r.redirected && r.type === 'basic') c.put(e.request, r.clone()); return r; });
    if (!old) return net;
    return Promise.race([net.catch(() => old), new Promise((r) => setTimeout(() => r(old), 2500))]);   // a weak signal must not block the start
  })());
});
