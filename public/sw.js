/* Keeps a copy of the app shell so the attendance screen opens with no network.
   API calls are never cached: the page decides what to do when they fail. */
const CACHE = 'cs-shell-v1';

self.addEventListener('install', function () { self.skipWaiting(); });

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.indexOf('/api/') === 0) return;
  if (url.pathname === '/healthz') return;

  if (req.mode === 'navigate') {
    event.respondWith((async function () {
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          const cache = await caches.open(CACHE);
          cache.put('/', res.clone());
        }
        return res;
      } catch (e) {
        const cache = await caches.open(CACHE);
        const hit = (await cache.match('/')) || (await cache.match('/index.html'));
        if (hit) return hit;
        return new Response('<!doctype html><meta charset="utf-8"><title>مفيش اتصال</title><p style="font:18px sans-serif;padding:40px;text-align:center">مفيش اتصال بالنت، والشاشة دي مش محفوظة على الجهاز.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  event.respondWith((async function () {
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') {
        const cache = await caches.open(CACHE);
        cache.put(req, res.clone());
      }
      return res;
    } catch (e) {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      return Response.error();
    }
  })());
});
