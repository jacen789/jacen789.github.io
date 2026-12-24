import test from 'node:test';
import assert from 'node:assert/strict';
import { retireMissingShells } from '../shared/retire-shells.js';

function fixture() {
  const base = new URL('https://example.test/site/');
  const live = new URL('games/live/', base).href;
  const entries = new Map(), requests = [], unregistered = [], deleted = [];
  function install(slug, options = {}) {
    const scope = new URL((options.folder || 'games') + '/' + slug + '/', base).href;
    const cache = options.name || slug + '-v7';
    const files = new Set([scope, scope + 'manifest.webmanifest',
      base + 'shared/mobile.js', base + 'shared/fx.css']);
    if (options.missing) files.delete(new URL(options.missing, base).href);
    const reg = {
      scope, active: { scriptURL: scope + 'sw.js' },
      async unregister() {
        unregistered.push(cache);
        return !options.refuse;
      },
      ...options.registration,
    };
    entries.set(cache, { scope, files, reg: options.orphan ? null : reg, status: options.status ?? 404 });
  }
  const entry = scope => [...entries.values()].find(item => item.scope === scope);
  const run = () => retireMissingShells({
    base, live,
    workers: { getRegistration: scope => entry(scope).reg },
    storage: {
      keys: () => [...entries.keys()],
      match: (path, { cacheName }) => entries.get(cacheName).files.has(path),
      delete: name => deleted.push(name),
    },
    async check(scope, options) {
      requests.push({ scope, options });
      const { status } = entry(scope);
      if (status === 'offline') throw new TypeError('Offline');
      return { status };
    },
  });
  return { install, requests, unregistered, deleted, run };
}

test('only an explicit network 404 for an owned, retired scope removes its worker and cache', async () => {
  const { install, requests, unregistered, deleted, run } = fixture();
  install('live');
  install('retired');
  install('unused', { orphan: true, folder: 'tools' });
  install('unrelated', { missing: 'shared/fx.css' });
  install('incomplete', { missing: 'games/incomplete/manifest.webmanifest' });
  install('renamed', { name: 'misc-v7-archive' });
  await run();
  assert.deepEqual(unregistered, ['retired-v7']);
  assert.deepEqual(deleted.sort(), ['retired-v7', 'unused-v7']);
  assert.equal(requests.length, 2);
  for (const { options } of requests) {
    assert.deepEqual(options, { method: 'HEAD', cache: 'no-store', redirect: 'error' });
  }
});

test('a partial outage, pending updates or unrelated registrations leave installed data intact', async () => {
  const { install, unregistered, deleted, run } = fixture();
  for (const status of [200, 301, 403, 503, 'offline']) install('status-' + status, { status });
  install('waiting', { registration: { waiting: {} } });
  install('installing', { registration: { installing: {} } });
  install('parent', { registration: { scope: 'https://example.test/' } });
  install('different', { registration: { active: { scriptURL: 'https://example.test/sw.js' } } });
  install('refused', { refuse: true });
  await run();
  assert.deepEqual(unregistered, ['refused-v7']);
  assert.deepEqual(deleted, []);
});
