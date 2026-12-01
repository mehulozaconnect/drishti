const V = 'drishti-v34';
const SHELL = ['./', 'index.html', 'css/paper.css', 'js/main.js', 'js/paper.js', 'js/layout.js', 'js/vendor/pdf.min.mjs', 'js/vendor/pdf.worker.min.mjs', 'fonts/carlito-latin-400-normal.woff2', 'fonts/carlito-latin-700-normal.woff2', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // ask the server first (skipping the browser's cache), fall back to the saved copy offline
  const net = e.request.mode === 'navigate' ? fetch(u.href, { cache: 'no-cache' }) : fetch(e.request, { cache: 'no-cache' });
  e.respondWith(net.then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((ca) => ca.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((m) => m || caches.match('index.html'))));
});
