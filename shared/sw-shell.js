/**
 * Shared classic Service Worker app-shell lifecycle helper.
 * Imported by the game’s sw.js.
 * Keeps every work's cache isolated by CACHE_PREFIX and avoids unscoped cache lookups.
 */

async function installShell(cacheName, shellUrls, entry) {
  const cache = await caches.open(cacheName);
  const files = [...shellUrls].map(url => new Request(url, { cache: 'reload' }));
  const root = files.find(file => file.url === entry);
  // A same-name reinstall must never modify a live cache one file at a time.
  if (!root || (await cache.keys()).length) return cache.addAll(files);

  async function save(file) {
    try {
      await cache.add(file);
    } catch (error) {
      // Cache.add rejects HTTP and transport failures with TypeError.
      if (error.name !== 'TypeError' || self.navigator?.onLine === false) throw error;
      await new Promise(resolve => setTimeout(resolve, 500));
      await cache.add(file);
    }
  }

  const pending = files.filter(file => file !== root);
  let failure;
  async function download() {
    while (pending.length && !failure) {
      try { await save(pending.shift()); }
      catch (error) { failure = error; }
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(8, pending.length) }, download));
    if (failure) throw failure;
    // The portal checks for this exact URL before reporting an update ready.
    await save(root);
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
}

function registerAppShell(cachePrefix, cacheName, appShell) {
  if (typeof self === 'undefined' || !self.registration) return;

  const shellUrls = new Set(
    appShell.map((assetPath) => new URL(assetPath, self.registration.scope).href),
  );

  self.addEventListener('install', (event) => {
    event.waitUntil(installShell(cacheName, shellUrls, self.registration.scope));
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
