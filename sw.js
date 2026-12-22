// Offline support. App files: network first (so updates show up), cache as fallback.
// Fonts and the map library: cache first. Strava and map tiles: never cached here.
const CACHE = 'run-up-v25';
const SHELL = [
  './', './index.html', './css/app.css', './manifest.webmanifest',
  './js/app.js', './js/calc.js', './js/db.js', './js/strava.js', './js/charts.js', './js/importer.js', './js/exercises.js',
  './icons/bolt-192.png', './icons/bolt-512.png', './icons/bolt-180.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('strava.com') || url.hostname.endsWith('tile.openstreetmap.org')) return;

  if (url.origin === location.origin) {
    e.respondWith(
      // no-cache: always ask the server whether a file changed, so updates show up right away
      fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
    );
    return;
  }
  if (/fonts\.(googleapis|gstatic)\.com$|unpkg\.com$/.test(url.hostname)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res;
      }))
    );
  }
});
