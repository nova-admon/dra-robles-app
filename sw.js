// Caché de la app para que abra rápido y funcione con mala señal. Los datos clínicos NO se cachean aquí.
const V = 'v4';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'historia.js', 'config.js', 'logo.png', 'manifest.json',
  'vendor/docx.js', 'vendor/jspdf.js', 'vendor/DejaVuSans.ttf', 'vendor/DejaVuSans-Bold.ttf', 'icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // APIs de Google y del asistente van directo
  e.respondWith(fetch(e.request).then((r) => { const cp = r.clone(); caches.open(V).then((c) => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request)));
});
