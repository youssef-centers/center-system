/* Keeps a copy of the app shell so the attendance screen opens with no network.
   The shell is copied at install time, so the very first offline open works even
   though the page that installed it was not yet controlled by this worker.
   API calls are never cached: the page decides what to do when they fail. */
const CACHE = 'cs-shell-v2';

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch('/', { cache: 'reload' });
      if (res && res.ok) {
        await cache.put('/', res.clone());
        const html = await res.text();
        const urls = [];
        const re = /(?:src|href)="([^"]+)"/g;
        let m;
        while ((m = re.exec(html))) {
          const u = m[1];
          if (u.charAt(0) === '/' && u.indexOf('//') !== 0) urls.push(u);
        }
        urls.push('/manifest.webmanifest');
        // the Arabic webfonts live inside the stylesheet
        try {
          const cssUrl = urls.filter(function (u) { return u.indexOf('/app.css') === 0; })[0];
          if (cssUrl) {
            const cssRes = await fetch(cssUrl);
            if (cssRes && cssRes.ok) {
              const css = await cssRes.text();
              const fre = /url\((\/fonts\/[^)]+)\)/g;
              let f;
              while ((f = fre.exec(css))) urls.push(f[1]);
            }
          }
        } catch (e) { /* fonts are a nicety */ }
        await Promise.all(urls.map(function (u) {
          return fetch(u).then(function (r) {
            return r && r.ok ? cache.put(u, r.clone()) : null;
          }).catch(function () { return null; });
        }));
      }
    } catch (e) { /* first install offline: nothing to copy yet */ }
    await self.skipWaiting();
  })());
});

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
      const hit = (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true }));
      if (hit) return hit;
      return Response.error();
    }
  })());
});
