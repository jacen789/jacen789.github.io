import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../shared/sw-shell.js', import.meta.url), 'utf8');
const scope = 'https://games.example.test/arena/';
const asset = './art/atlas.webp';
const clip = './audio/call.wav';
const url = path => new URL(path, scope).href;
const digest = value => createHash('sha256').update(value).digest('hex');

function browser() {
  const storage = new Map(), requested = [];
  const cache = name => {
    if (!storage.has(name)) storage.set(name, new Map());
    return storage.get(name);
  };
  const caches = {
    async keys() { return [...storage.keys()]; },
    async delete(name) { return storage.delete(name); },
    async open(name) {
      const entries = cache(name);
      return {
        async keys() { return [...entries.keys()].map(key => new Request(key)); },
        async delete(key) { return entries.delete(key.url); },
        async add(key) { entries.set(key.url, new Response(name)); },
        async match(key) { return entries.get(key)?.clone(); },
        async put(key, data) { entries.set(key, data); },
      };
    },
  };
  function release(version, files, reply) {
    const listeners = {};
    const context = {
      URL, Request, caches, crypto: webcrypto, setTimeout: fn => queueMicrotask(fn),
      async fetch(href, opts) {
        const path = './' + new URL(href).pathname.slice(new URL(scope).pathname.length);
        requested.push([path, opts.cache]);
        assert.equal(href, url(path) + '?v=' + digest(files[path]).slice(0, 16));
        return new Response(reply?.(path) ?? files[path]);
      },
      self: {
        registration: { scope }, clients: { claim() {} },
        addEventListener(type, handler) { listeners[type] = handler; },
      },
    };
    runInNewContext(source, context);
    const hashes = Object.fromEntries(Object.entries(files).map(([key, value]) => [key, digest(value)]));
    context.registerAppShell('arena-', 'arena-v' + version, ['./', './app.js'], hashes);
    return {
      run(type) { return new Promise((resolve, reject) => listeners[type]({ waitUntil: task => task.then(resolve, reject) })); },
      get(path) {
        let response;
        listeners.fetch({ request: new Request(url(path)), respondWith(value) { response = value; } });
        return response;
      },
    };
  }
  return { storage, cache, requested, release };
}

test('a code-only release reuses every file, changed art waits for activation and does not affect the live tab', async () => {
  const { storage, cache, requested, release } = browser();
  const files = { [asset]: 'first image', [clip]: 'sound' };
  const previous = release(2, files);
  await previous.run('install');
  await previous.run('activate');
  assert.equal(requested.length, 2);
  requested.length = 0;
  const same = release(3, files);
  await same.run('install');
  assert.deepEqual(requested, []);
  await same.run('activate');
  assert.ok(!storage.has('arena-v2'));
  const other = cache('arena-test-v4');
  other.set(scope, new Response('unrelated'));
  const next = release(4, { ...files, [asset]: 'new image' });
  await next.run('install');
  assert.deepEqual(requested, [[asset, 'default']]);
  assert.equal(await (await same.get(asset + '?old')).text(), 'first image');
  assert.equal(await (await next.get(asset)).text(), 'new image');
  assert.equal(cache('arena-media').size, 3);
  await next.run('activate');
  assert.equal(cache('arena-media').size, 2);
  assert.ok(storage.has('arena-test-v4'));
  assert.equal(await (await next.get('./?demo=1')).text(), 'arena-v4');
  assert.equal(next.get('../unrelated/art/atlas.webp'), undefined);
  assert.equal(next.get('https://elsewhere.test/arena/art/atlas.webp'), undefined);
});

test('migrate identical bytes from a single-bucket install and retry a stale media response without reloading the rest', async () => {
  const { cache, requested, release } = browser();
  const legacy = cache('arena-v1');
  legacy.set(url(asset), new Response('land'));
  legacy.set(url(clip), new Response('old call'));
  let stale = true;
  const app = release(2, { [asset]: 'land', [clip]: 'call' }, () => {
    if (stale) { stale = false; return 'stale'; }
  });
  await app.run('install');
  assert.deepEqual(requested, [[clip, 'default'], [clip, 'reload']]);
  assert.equal(await (await app.get(asset)).text(), 'land');
  assert.equal(await (await app.get(clip)).text(), 'call');
  assert.equal(await legacy.get(url(clip)).text(), 'old call');
});

test('a corrupt new file never publishes the entry and retry reuses the other downloads', async () => {
  const { cache, storage, requested, release } = browser();
  const before = release(2, { [asset]: 'a' });
  await before.run('install');
  await before.run('activate');
  const files = { [asset]: 'b', [clip]: 'call' };
  const after = release(3, files, path => path === clip ? 'bad' : null);
  await assert.rejects(after.run('install'), /Incomplete media/);
  assert.ok(!storage.has('arena-v3'));
  assert.ok(cache('arena-v2').has(scope));
  assert.equal(await (await before.get(asset)).text(), 'a');
  requested.length = 0;
  const fixed = release(3, files);
  await fixed.run('install');
  assert.deepEqual(requested, [[clip, 'default']]);
  await fixed.run('activate');
  cache('arena-media').clear();
  assert.equal(await (await fixed.get(clip + '?v=1')).text(), 'call');
  assert.equal(cache('arena-media').size, 1);
});
