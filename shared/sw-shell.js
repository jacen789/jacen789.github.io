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

async function fetchVerified(file, retry = false) {
  const response = await fetch(file.request, { cache: retry ? 'reload' : 'default' });
  if (!await matchesDigest(response, file.hash)) throw new TypeError('Incomplete file: ' + file.url);
  return response;
}

async function installShell(cacheName, shellUrls, entry, bundles) {
  const cache = await caches.open(cacheName);
  const files = [...shellUrls].map(url => new Request(url, { cache: 'reload' }));
  const root = files.find(file => file.url === entry);
  const existing = !root || (await cache.keys()).length > 0;
  // Use exactly the URL already fetched by the page. A stale HTTP hit
  // cannot contaminate this release or complete an invalid install.
  const pending = existing ? [] : files.filter(file => file !== root).map(file => async () => {
    const bundle = bundles.get(file.url);
    if (!bundle) return retryFile(() => cache.add(file));
    const response = await retryFile(retry => fetchVerified(bundle, retry));
    await cache.put(file.url, response);
  });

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

// Only the active worker writes media. A release can install while another tab
// still has a match in progress. Never fetch art on install or activation.
async function activateMedia(media, names, oldName) {
  if (!media.files.size) return;
  const live = new Set([...media.files.values()].map(file => file.key));
  if (names.includes(media.name)) {
    const store = await caches.open(media.name);
    for (const request of await store.keys()) if (!live.has(request.url)) await store.delete(request);
  } else if (oldName) {
    // Reuse any matching bytes from a pre-split version without going online.
    const legacy = await caches.open(oldName);
    const store = await caches.open(media.name);
    for (const file of media.files.values()) {
      const response = await legacy.match(file.url);
      if (await matchesDigest(response, file.hash)) await store.put(file.key, response);
    }
  }
}

function mediaRequests(media) {
  const pending = new Map();
  let job;
  // A match can start while a download is running. Share the transfer, never
  // fail a playable response just because Cache Storage ran out of space.
  async function load(file) {
    const store = await caches.open(media.name).catch(() => null);
    const previous = await store?.match(file.key).catch(() => null);
    if (previous) return { response: previous, saved: true };
    const response = await retryFile(retry => fetchVerified(file, retry));
    if (store) {
      try {
        await store.put(file.key, response.clone());
        return { response, saved: true };
      } catch { /* The caller may still use the network response. */ }
    }
    return { response, saved: false };
  }
  function get(file) {
    if (!pending.has(file)) pending.set(file, load(file).finally(() => pending.delete(file)));
    return pending.get(file);
  }
  async function status() {
    const store = await caches.open(media.name);
    const keys = new Set((await store.keys()).map(request => request.url));
    return [...media.files.values()].filter(file => !keys.has(file.key));
  }
  async function complete(missing, update) {
    let count = media.files.size - missing.length;
    update(count);
    let error;
    async function next() {
      while (!error && !job.paused && missing.length) {
        try {
          const { saved } = await get(missing.shift());
          if (!saved) throw new Error('Storage unavailable');
          update(++count);
        } catch (e) { error = e; }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, missing.length) }, next));
    if (error) throw error;
  }
  function progress(count) {
    job.progress = { state: 'progress', count, total: media.files.size, paused: job.paused };
    for (const notify of job.ports) notify(job.progress);
  }
  // Let the four workers finish files already shared with a running match.
  // A delayed message on an old port must not pause a later transfer.
  function pause(task) {
    if (job !== task || task.action !== 'download' || task.paused) return;
    task.paused = true;
    if (task.progress) progress(task.progress.count);
  }
  async function manage(action, send) {
    if (job) {
      if (action !== 'status' && action !== job.action) {
        pause(job);
        await job.finished;
        return manage(action, send);
      }
      job.ports.add(send);
      if (job.progress) send(job.progress);
      return job.finished;
    }
    const total = media.files.size;
    const ports = new Set([send]);
    const report = (state, missing) => {
      const bytes = missing ? missing.reduce((sum, file) => sum + file.bytes, 0) : 0;
      const count = missing ? total - missing.length : 0;
      for (const notify of ports) notify({ state, count, total, bytes });
    };
    if (action === 'status') return report('ready', await status());
    job = { ports, action, paused: false };
    job.finished = (async () => {
      try {
        if (action === 'clear') {
          await Promise.allSettled([...pending.values()]);
          await caches.delete(media.name);
        } else {
          await complete(await status(), progress);
        }
        const missing = await status();
        const incomplete = action === 'download' && !job.paused && missing.length;
        report(incomplete ? 'failed' : 'ready', missing);
      } catch {
        report('failed', await status().catch(() => null));
      } finally { job = null; }
    })();
    return job.finished;
  }
  self.addEventListener('message', event => {
    const { type, action } = event.data || {};
    const port = event.ports?.[0];
    if (type !== 'offline-media' || !port || !['status', 'download', 'clear'].includes(action)) return;
    if (event.source?.url && !event.source.url.startsWith(self.registration.scope)) return;
    event.waitUntil(manage(action, result => {
      if (result.state === 'progress' && !port.onmessage) {
        const task = job;
        port.onmessage = ({ data }) => { if (data === 'pause') pause(task); };
      }
      port.postMessage(result);
    }).catch(() => port.postMessage({ state: 'unavailable' }))
      .finally(() => { port.onmessage = null; }));
  });
  return async file => (await get(file)).response.clone();
}

function registerAppShell(cachePrefix, cacheName, appShell, assets = {}, build = {}) {
  if (typeof self === 'undefined' || !self.registration) return;
  const scope = self.registration.scope;
  const absolute = path => new URL(path, scope).href;
  const shellUrls = new Set(appShell.map(absolute));
  const bundles = new Map();
  for (const [path, hash] of Object.entries(build)) {
    const request = absolute(path);
    const url = request.split('?')[0];
    bundles.set(url, { url, request, hash });
  }
  const media = {
    name: cachePrefix + 'media',
    ownsVersion: name => name.startsWith(cachePrefix) && /^v\d+$/.test(name.slice(cachePrefix.length)),
    files: new Map(),
  };
  for (const [path, [hash, bytes]] of Object.entries(assets)) {
    const url = absolute(path);
    media.files.set(url, { url, hash, bytes, key: url + '?sha256=' + hash, request: url + '?v=' + hash.slice(0, 16) });
  }

  const getMedia = mediaRequests(media);
  self.addEventListener('install', event => {
    event.waitUntil(installShell(cacheName, shellUrls, scope, bundles));
  });

  // No skipWaiting. A match in a second tab still needs its exact assets.
  self.addEventListener('activate', event => {
    event.waitUntil((async () => {
      const names = await caches.keys();
      const obsolete = names.filter(name => media.ownsVersion(name) && name !== cacheName);
      // Cache eviction must never make an otherwise valid shell unusable.
      await activateMedia(media, names, obsolete[obsolete.length - 1]).catch(() => {});
      await Promise.all(obsolete.map(name => caches.delete(name)));
      await self.clients.claim();
    })());
  });

  self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    url.search = '';
    url.hash = '';
    const file = media.files.get(url.href);
    if (file) return event.respondWith(getMedia(file));
    if (!shellUrls.has(url.href)) return;
    event.respondWith((async () => {
      const store = await caches.open(cacheName);
      const key = url.href;
      const cached = await store.match(key);
      if (cached) return cached;
      const bundle = bundles.get(key);
      const fresh = bundle ? await retryFile(retry => fetchVerified(bundle, retry)) : await fetch(event.request);
      if (fresh.ok) await store.put(key, fresh.clone()).catch(() => {});
      return fresh;
    })());
  });
}

if (typeof globalThis !== 'undefined') {
  globalThis.registerAppShell = registerAppShell;
}
