// Wizardo: keeps the game on the device so it can be played with no internet.
// Put this file in the same folder as index.html. You do not need to edit it
// when you upload a new build: the newest index.html is fetched by itself.

const CACHE = 'wizardo-offline-v2';
const PAGE = new URL('./index.html', self.registration.scope).href;
const EXTRAS = ['./wizardo.webmanifest', './favicon%202.png', './apple-touch-icon%202.png',
  './icon-192%203.png', './icon-512%203.png', './icon-maskable-512%203.png']
  .map(f => new URL(f, self.registration.scope).href);

// How long to wait for a newer build before starting the saved one.
const WAIT = 5000;

// Downloads the newest game, and saves it only if the whole file arrived.
// If nothing changed since last time, GitHub says so and nothing is downloaded.
async function freshPage() {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(PAGE);
  const tag = saved && saved.headers.get('ETag');
  const res = await fetch(PAGE, tag
    ? { cache: 'no-store', headers: { 'If-None-Match': tag } }
    : { cache: 'no-cache' });
  if (res.status === 304 && saved) return saved;
  if (!res.ok) throw new Error('page answered ' + res.status);
  const body = await res.text();
  if (!/<\/html>\s*$/i.test(body)) throw new Error('page was cut short');
  const headers = { 'Content-Type': 'text/html; charset=utf-8' };
  if (res.headers.get('ETag')) headers.ETag = res.headers.get('ETag');
  try { await cache.put(PAGE, new Response(body, { headers })); } catch (e) { /* storage full */ }
  return new Response(body, { headers });
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    await freshPage();
    const cache = await caches.open(CACHE);
    // The icons are nice to have. A missing one must not stop offline play.
    await Promise.allSettled(EXTRAS.map(url => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Only Wizardo's own old caches are cleared, never those of other games
    // on the same GitHub Pages address.
    for (const name of await caches.keys())
      if (name.startsWith('wizardo-offline-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.search = ''; url.hash = '';

  // The game itself: newest build if it comes in time, otherwise the saved one.
  if (req.mode === 'navigate' && (url.href === self.registration.scope || url.href === PAGE)) {
    const fresh = freshPage();
    event.waitUntil(fresh.catch(() => {}));
    event.respondWith((async () => {
      const saved = await (await caches.open(CACHE)).match(PAGE);
      if (!saved) return fresh.catch(() => fetch(PAGE));
      const late = new Promise(done => setTimeout(done, WAIT, saved));
      return Promise.race([fresh.catch(() => saved), late]);
    })());
    return;
  }

  // The icons and the manifest.
  if (EXTRAS.includes(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (res.ok) event.waitUntil(cache.put(url.href, res.clone()).catch(() => {}));
        return res;
      } catch (e) {
        return (await cache.match(url.href)) || Response.error();
      }
    })());
  }
  // Everything else, online play included, goes straight to the network.
});
