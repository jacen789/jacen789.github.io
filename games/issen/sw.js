const CACHE_PREFIX = 'issen-';
const CACHE_NAME = `${CACHE_PREFIX}v8`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/issen.css',
  './css/lanterns.css',
  './css/tactics.css',
  './js/tactics.js',
  './js/tactics-render.js',
  './js/tactics-view.js',
  './js/lanterns.js',
  './js/lantern-input.js',
  './js/lantern-art.js',
  './js/lantern-view.js',
  './js/main.js',
  './js/constants.js',
  './js/math.js',
  './js/ambient.js',
  './js/waves.js',
  './js/enemy-ai.js',
  './js/combat.js',
  './js/engine.js',
  './js/trial.js',
  './js/audio.js',
  './js/art-backdrop.js',
  './js/art-ronin.js',
  './js/art-enemies.js',
  './js/art-fx.js',
  './js/art.js',
  './js/controls.js',
  './icons/issen.svg',
  './moon.webp',
  './dusk.webp',
  './court.webp',
  './js/render-overlays.js',
  './js/render.js',
  './icons/icon.svg',
];

// Cache the whole release together. Do not mix a new document with old modules.
const shellUrls = new Set(APP_SHELL.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([...shellUrls].map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const obsolete = names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME);
    await Promise.all(obsolete.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  if (!shellUrls.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(url.href) || fetch(event.request);
  })());
});
