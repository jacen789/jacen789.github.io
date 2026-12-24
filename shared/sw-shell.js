/**
 * Shared classic Service Worker app-shell lifecycle helper.
 * Imported by the game’s sw.js.
 * Keeps every work's cache isolated by CACHE_PREFIX and avoids unscoped cache lookups.
 */

function registerAppShell(cachePrefix, cacheName, appShell) {
  if (typeof self === 'undefined' || !self.registration) return;

  const shellUrls = new Set(
    appShell.map((assetPath) => new URL(assetPath, self.registration.scope).href),
  );

  self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll([...shellUrls].map((url) => new Request(url, { cache: 'reload' })));
    })());
  });

  // Let the browser wait until clients using the old shell have left.
  // Taking over mid-navigation could mix two versions of the module graph.
  self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
      const names = await caches.keys();
      const obsolete = names.filter((name) => name.startsWith(cachePrefix) && name !== cacheName);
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
      const cache = await caches.open(cacheName);
      const cached = await cache.match(url.href);
      if (cached) return cached;
      const fresh = await fetch(event.request);
      if (fresh && fresh.ok) {
        cache.put(url.href, fresh.clone()).catch(() => {});
      }
      return fresh;
    })());
  });
}

if (typeof globalThis !== 'undefined') {
  globalThis.registerAppShell = registerAppShell;
}
