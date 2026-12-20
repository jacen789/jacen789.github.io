const CACHE_PREFIX = 'orbit-metro-';
const CACHE_NAME = `${CACHE_PREFIX}v10`;
const APP_SHELL = [
  '../../shared/screen-awake.js',
  '../../shared/game-storage.js',
  '../../shared/canvas-path.js',
  '../../shared/mobile.js',
  './',
  './index.html',
  './cover.webp',
  './manifest.webmanifest',
  './icons/icon.svg',
  './css/orbit-metro.css',
  './js/maps.js',
  './js/routing.js',
  './js/engine.js',
  './js/render.js',
  './js/audio.js',
  './js/app.js',
];

const shellUrls = new Set(APP_SHELL.map((p) => new URL(p, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([...shellUrls].map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE_NAME)
        .map((n) => caches.delete(n))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  if (!shellUrls.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const fresh = await fetch(event.request);
      if (fresh && fresh.ok) {
        cache.put(url.href, fresh.clone());
      }
      return fresh;
    } catch {
      const cached = await cache.match(url.href);
      return cached || Response.error();
    }
  })());
});
