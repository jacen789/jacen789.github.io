const CACHE_PREFIX = 'goldhand-';
const CACHE_NAME = `${CACHE_PREFIX}v12`;
const APP_SHELL = [
  '../../shared/hand-types.js',
  '../../shared/mobile.js',
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './icons/icon.svg',
  './css/goldhand.css',
  './js/hands.js',
  './js/jokers.js',
  './js/engine.js',
  './js/audio.js',
  './js/app.js',
];

const shellUrls = new Set(APP_SHELL.map((path) => new URL(path, self.registration.scope).href));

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
    const obsolete = names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME);
    await Promise.all(obsolete.map((name) => caches.delete(name)));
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
    return (await cache.match(url.href)) || fetch(event.request);
  })());
});
