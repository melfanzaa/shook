// Offline support. The app shell and fonts are cached on install, so Shook
// opens without a connection. Pages: network first. Everything else: cache
// first (built files have hashed names, so they never go stale).
const CACHE = 'shook-v1';
const FONTS_CSS =
  'https://fonts.googleapis.com/css2?family=Geist:wght@400;500&family=Shantell+Sans:wght@300&display=swap';

async function precache() {
  const cache = await caches.open(CACHE);
  const page = await fetch('/', { cache: 'no-cache' });
  const html = await page.clone().text();
  await cache.put('/', page);
  const assets = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  await cache.addAll([...new Set(assets)]);
  // Fonts are a bonus: if they fail, the app still works.
  try {
    const css = await fetch(FONTS_CSS);
    const text = await css.clone().text();
    await cache.put(FONTS_CSS, css);
    await cache.addAll([...text.matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]));
  } catch {}
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === location.origin;
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !isFont) return;

  if (req.mode === 'navigate') {
    // Fresh when online, the cached shell when not.
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});
