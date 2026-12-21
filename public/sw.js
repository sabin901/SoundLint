const CACHE_NAME = 'soundlint-v4';
const SHELL_ASSETS = [
  '/',
  '/styles.css',
  '/airpods-static-one-side',
  '/bluetooth-muffled-on-calls',
  '/app.js',
  '/state.js',
  '/audio.js',
  '/probes.js',
  '/render.js',
  '/mic-processor.js',
  '/listening.js',
  '/reviews.js',
  '/icons.svg',
  '/mark.svg',
  '/assets/device-speaker.jpg',
  '/engine.mjs',
  '/manifest.json',
  '/assets/hero-wireless.jpg',
  '/assets/device-headphones.jpg',
  '/assets/device-earbuds.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS.map((asset) => new Request(asset, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => (k.startsWith('soundlint-') || k.startsWith('idiagnose-')) && k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin ||
      !SHELL_ASSETS.includes(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    let response;
    try {
      response = await fetch(url.pathname, { cache: 'no-cache' });
    } catch {
      return (await cache.match(url.pathname)) || Response.error();
    }
    if (response.ok) {
      await cache.put(url.pathname, response.clone()).catch(() => {});
    }
    return response;
  })());
});
