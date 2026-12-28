/**
 * Each shell belongs to one release. The media store is shared only within
 * this work and addresses immutable bytes. Old clients keep their own keys.
 */
async function retryFile(load) {
  try {
    return await load(false);
  } catch (error) {
    if (error.name !== 'TypeError' || self.navigator?.onLine === false) throw error;
    await new Promise(resolve => setTimeout(resolve, 500));
    return load(true);
  }
}

async function matchesDigest(response, expected) {
  if (!response?.ok || response.status === 206) return false;
  const bytes = await response.clone().arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('') === expected;
}

async function fetchMedia(file, retry = false) {
  const response = await fetch(file.request, { cache: retry ? 'reload' : 'default' });
  if (!await matchesDigest(response, file.hash)) throw new TypeError('Incomplete media: ' + file.url);
  return response;
}

async function installShell(cacheName, shellUrls, entry, media) {
  const cache = await caches.open(cacheName);
  const files = [...shellUrls].map(url => new Request(url, { cache: 'reload' }));
  const root = files.find(file => file.url === entry);
  const existing = !root || (await cache.keys()).length > 0;
  const pending = existing ? [] : files.filter(file => file !== root).map(file =>
    () => retryFile(() => cache.add(file)));
  if (media.files.size) {
    const store = await caches.open(media.name);
    // A player can update straight from a single-bucket release. Only trust
    // those unversioned bytes after verifying them against today's manifest.
    const previous = (await caches.keys()).reverse().find(name => name !== cacheName && media.ownsVersion(name));
    const legacy = previous && await caches.open(previous);
    for (const file of media.files.values()) {
      pending.push(async () => {
        if (await store.match(file.key)) return;
        const prior = await legacy?.match(file.url);
        const response = await matchesDigest(prior, file.hash) ? prior : await retryFile(retry => fetchMedia(file, retry));
        await store.put(file.key, response);
      });
    }
  }

  let failure;
  async function download() {
    while (pending.length && !failure) {
      try { await pending.shift()(); }
      catch (error) { failure = error; }
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(8, pending.length) }, download));
    if (failure) throw failure;
    // The portal looks up the exact scope URL. Commit it last. A same-name
    // reinstall may be replacing a live cache, so use an atomic batch.
    if (existing) await cache.addAll(files);
    else await retryFile(() => cache.add(root));
  } catch (error) {
    if (!existing) await caches.delete(cacheName);
    throw error;
  }
}

function registerAppShell(cachePrefix, cacheName, appShell, hashes = {}) {
  if (typeof self === 'undefined' || !self.registration) return;
  const scope = self.registration.scope;
  const absolute = path => new URL(path, scope).href;
  const shellUrls = new Set(appShell.map(absolute));
  const media = {
    name: cachePrefix + 'media',
    ownsVersion: name => name.startsWith(cachePrefix) && /^v\d+$/.test(name.slice(cachePrefix.length)),
    files: new Map(),
  };
  for (const [path, hash] of Object.entries(hashes)) {
    const url = absolute(path);
    media.files.set(url, { url, hash, key: url + '?sha256=' + hash, request: url + '?v=' + hash.slice(0, 16) });
  }

  self.addEventListener('install', event => {
    event.waitUntil(installShell(cacheName, shellUrls, scope, media));
  });

  // No skipWaiting. A match in a second tab still needs its exact assets.
  self.addEventListener('activate', event => {
    event.waitUntil((async () => {
      const names = await caches.keys();
      const obsolete = names.filter(name => media.ownsVersion(name) && name !== cacheName);
      await Promise.all(obsolete.map(name => caches.delete(name)));
      if (names.includes(media.name)) {
        const store = await caches.open(media.name);
        const live = new Set([...media.files.values()].map(file => file.key));
        for (const key of await store.keys()) if (!live.has(key.url)) await store.delete(key);
      }
      await self.clients.claim();
    })());
  });

  self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    url.search = '';
    url.hash = '';
    const file = media.files.get(url.href);
    if (!file && !shellUrls.has(url.href)) return;
    event.respondWith((async () => {
      const store = await caches.open(file ? media.name : cacheName);
      const key = file?.key || url.href;
      const cached = await store.match(key);
      if (cached) return cached;
      const fresh = file ? await fetchMedia(file) : await fetch(event.request);
      if (fresh.ok) await store.put(key, fresh.clone()).catch(() => {});
      return fresh;
    })());
  });
}

if (typeof globalThis !== 'undefined') {
  globalThis.registerAppShell = registerAppShell;
}
