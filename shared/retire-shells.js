// The site shares an origin with independent projects. A cache name alone
// never identifies an installation. Verify the shell and a live 404 first.
export async function retireMissingShells(
  { live, storage = globalThis.caches, workers = globalThis.navigator?.serviceWorker,
    base = new URL('../', import.meta.url), check = fetch } = {}
) {
  if (!live || !storage || !workers || globalThis.navigator?.onLine === false || base.protocol === 'file:') return;
  const url = path => new URL(path, base).href;
  const names = await storage.keys();
  await Promise.allSettled(names.map(async cacheName => {
    const slug = /^([a-z][a-z0-9-]*)-v[0-9]+$/.exec(cacheName)?.[1];
    if (!slug) return;
    const has = path => storage.match(url(path), { cacheName });
    if (!await has('shared/mobile.js') || !await has('shared/fx.css')) return;
    for (const dir of ['games', 'tools']) {
      const scope = url(dir + '/' + slug + '/');
      if (scope === live || !await has(scope) || !await has(scope + 'manifest.webmanifest')) continue;
      const response = await check(scope, { method: 'HEAD', cache: 'no-store', redirect: 'error' });
      if (response.status !== 404) return;
      const reg = await workers.getRegistration(scope);
      if (reg && (reg.scope !== scope || reg.active?.scriptURL !== scope + 'sw.js' || reg.installing || reg.waiting)) return;
      if (reg && !await reg.unregister()) return;
      await storage.delete(cacheName);
      return;
    }
  }));
}
