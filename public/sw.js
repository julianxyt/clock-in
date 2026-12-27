// Saves the app on the phone so it opens with no signal. "npm run stamp" updates VERSION,
// which is how phones learn that there is a new version.
const VERSION = 'ae74d7549e50';
const FILES = ['./', 'app.js', 'store.js', 'storage.js', 'dictate.js', 'time.js', 'style.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const CACHE = 'clock-' + VERSION;

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('clock-') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(e.request, { ignoreSearch: true }) ?? fetch(e.request);
  })());
});
