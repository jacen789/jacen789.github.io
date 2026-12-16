const CACHE_PREFIX = 'issen-';
const CACHE_NAME = `${CACHE_PREFIX}v4`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/issen.css',
  './js/main.js',
  './js/constants.js',
  './js/math.js',
  './js/ambient.js',
  './js/waves.js',
  './js/enemy-ai.js',
  './js/combat.js',
  './js/engine.js',
  './js/audio.js',
  './js/art-backdrop.js',
  './js/art-ronin.js',
  './js/art-enemies.js',
  './js/art-fx.js',
  './js/art.js',
  './js/render-title.js',
  './js/render-overlays.js',
  './js/render.js',
  './icons/icon.svg',
];

function normalizeCacheKey(reqUrl) {
  const clean = new URL(reqUrl.href);
  clean.search = '';
  clean.hash = '';
  return clean.href;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.map((name) =>
            name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME ? caches.delete(name) : null
          )
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.open(CACHE_NAME).then((cache) => cache.match('./index.html')))
    );
    return;
  }

  const cacheKey = normalizeCacheKey(reqUrl);
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(cacheKey).then((cached) => {
        const netFetch = fetch(event.request)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              cache.put(cacheKey, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);

        return cached || netFetch;
      })
    )
  );
});
