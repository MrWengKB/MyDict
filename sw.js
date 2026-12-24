/*
 * Offline support.
 * - Pages, scripts, styles: network first, cache when offline or slow, so updates arrive by themselves.
 * - The headword list is stored on install; opened shards are kept; "Simpan untuk luar talian" saves everything.
 * - Dictionary data (URL with ?v=...): cache first, one version never changes.
 */
const CORE = 'mydict-core';
const DATA = 'mydict-data-';
const TIMEOUT_MS = 3000;
const FILES = ['./', 'about.html', 'style.css', 'js/app.js', 'js/norm.js', 'js/deinflect.js', 'js/forms.js', 'data/index.json',
  'manifest.webmanifest', 'favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/icon-512-maskable.png'];

self.addEventListener('install', event => event.waitUntil((async () => {
  const core = await caches.open(CORE);
  await core.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  const { version } = await (await core.match('data/index.json')).json();
  const data = await caches.open(DATA + version);
  for (const f of ['words.txt'].map(f => `data/${f}?v=${version}`)) if (!(await data.match(f))) await data.add(f);
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const v = url.searchParams.get('v');
  event.respondWith(v && url.pathname.includes('/data/') ? cacheFirst(req, v) : networkFirst(event));
});

async function cacheFirst(req, v) {
  const cache = await caches.open(DATA + v);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function networkFirst(event) {
  const req = event.request, cache = await caches.open(CORE);
  const net = fetch(req).then(async res => {
    if (res.ok) {
      const copy = res.clone();
      if (req.url.includes('/data/index.json')) await dropOld(res.clone());
      await cache.put(req, copy).catch(() => {});
    }
    return res;
  });
  event.waitUntil(net.catch(() => {}));
  const slow = new Promise(r => setTimeout(r, TIMEOUT_MS));
  const first = await Promise.race([net.catch(() => null), slow]);
  if (first) return first;
  return (await cache.match(req, { ignoreSearch: true })) || net;
}

// a new dictionary version replaces the old one
async function dropOld(res) {
  const { version } = await res.json();
  for (const k of await caches.keys()) if (k.startsWith(DATA) && k !== DATA + version) await caches.delete(k);
}
