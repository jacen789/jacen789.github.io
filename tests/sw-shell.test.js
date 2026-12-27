import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../shared/sw-shell.js', import.meta.url), 'utf8');
const scope = 'https://games.example.test/arena/';
const image = scope + 'beasts.webp';
const files = ['./', './beasts.webp', './art.js', './index.html'];

function install({ fail, online = true, existing = [] }) {
  const saved = new Set(existing), added = [], removed = [], listeners = {};
  const cache = {
    async keys() { return [...saved]; },
    async add(request) {
      assert.equal(request.cache, 'reload');
      added.push(request.url);
      const error = fail?.(request.url, added.filter(url => url === request.url).length);
      if (error) throw error;
      saved.add(request.url);
    },
    async addAll(requests) {
      // Like the native batch, do not write any file if one response fails.
      const error = requests.map(request => fail?.(request.url, 1)).find(Boolean);
      if (error) throw error;
      for (const request of requests) saved.add(request.url);
    },
  };
  const context = {
    URL, Request, setTimeout: fn => queueMicrotask(fn),
    self: {
      registration: { scope }, navigator: { onLine: online },
      addEventListener(type, listener) { listeners[type] = listener; },
    },
    caches: {
      async open(name) { assert.equal(name, 'arena-v2'); return cache; },
      async delete(name) { removed.push(name); saved.clear(); return true; },
    },
  };
  runInNewContext(source, context);
  context.registerAppShell('arena-', 'arena-v2', files);
  let done;
  listeners.install({ waitUntil(pending) { done = pending; } });
  return { done, saved, added, removed };
}

test('a single late response is retried before the portal sees the entry', async () => {
  const run = install({ fail: (url, n) => url === image && n === 1 && new TypeError('503') });
  await run.done;
  assert.equal(run.added.at(-1), scope);
  assert.equal(run.added.filter(url => url === image).length, 2);
  assert.equal(run.added.length, files.length + 1);
  assert.equal(run.saved.size, files.length);
  assert.deepEqual(run.removed, []);
});

test('a missing image or entry discards just the unfinished version, with no retry loop', async () => {
  for (const bad of [image, scope]) {
    const run = install({ fail: url => url === bad && new TypeError('offline file') });
    await assert.rejects(run.done, /offline file/);
    assert.deepEqual(run.removed, ['arena-v2']);
    assert.equal(run.added.filter(url => url === bad).length, 2);
    if (bad !== scope) assert.ok(!run.added.includes(scope));
    assert.equal(run.saved.size, 0);
  }
});

test('offline and storage errors do not trigger extra downloads', async () => {
  for (const [online, error] of [[false, new TypeError('offline')], [true, new DOMException('full', 'QuotaExceededError')]]) {
    const run = install({ fail: url => url === image && error, online });
    await assert.rejects(run.done, error);
    assert.equal(run.added.filter(url => url === image).length, 1);
    assert.deepEqual(run.removed, ['arena-v2']);
  }
});

test('an attempted reinstall into an existing version cannot erase the working cache', async () => {
  const run = install({ existing: [scope, image], fail: url => url === image && new TypeError('unavailable') });
  await assert.rejects(run.done, /unavailable/);
  assert.deepEqual([...run.saved], [scope, image]);
  assert.deepEqual(run.removed, []);
  assert.deepEqual(run.added, []);
});
