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
  function release(version, files, reply, build = {}) {
    const listeners = {};
    const context = {
      URL, Request, caches, crypto: webcrypto, setTimeout: fn => queueMicrotask(fn),
      async fetch(href, opts) {
        const path = './' + new URL(href).pathname.slice(new URL(scope).pathname.length);
        requested.push([path, opts.cache]);
        if (path === './app.js') assert.equal(href, url(path) + '?v=' + version);
        else assert.equal(href, url(path) + '?v=' + digest(files[path]).slice(0, 16));
        return new Response(reply?.(path) ?? files[path]);
      },
      self: {
        registration: { scope }, clients: { claim() {} },
        addEventListener(type, handler) { listeners[type] = handler; },
      },
    };
    runInNewContext(source, context);
    const assets = Object.fromEntries(Object.entries(files).map(([key, value]) =>
      [key, [digest(value), Buffer.byteLength(value)]]));
    context.registerAppShell('arena-', 'arena-v' + version, ['./', './app.js'], assets, build);
    return {
      run(type) { return new Promise((resolve, reject) => listeners[type]({ waitUntil: task => task.then(resolve, reject) })); },
      async manage(action = 'status', receive) {
        const updates = [];
        let job;
        listeners.message({ data: { type: 'offline-media', action },
          source: { url: scope }, ports: [{ postMessage(result) {
            updates.push({ ...result });
            receive?.(result, data => this.onmessage?.({ data }));
          } }],
          waitUntil(task) { job = task; } });
        assert.ok(job);
        await job;
        return updates;
      },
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
  assert.deepEqual(requested, []);
  assert.deepEqual(await previous.manage(), [{ state: 'ready', count: 0, total: 2, bytes: 16 }]);
  const first = await previous.manage('download');
  assert.deepEqual(first.map(item => item.count), [0, 1, 2, 2]);
  assert.equal(first.at(-1).state, 'ready');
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
  assert.deepEqual(requested, []);
  assert.equal(await (await same.get(asset + '?old')).text(), 'first image');
  assert.equal(await (await next.get(asset)).text(), 'new image');
  assert.deepEqual(requested, [[asset, 'default']]);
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
  await app.run('activate');
  assert.deepEqual(requested, []);
  assert.equal((await app.manage())[0].count, 1);
  await app.manage('download');
  assert.deepEqual(requested, [[clip, 'default'], [clip, 'reload']]);
  assert.equal(await (await app.get(asset)).text(), 'land');
  assert.equal(await (await app.get(clip)).text(), 'call');
  assert.equal(await legacy.get(url(clip)).text(), 'old call');
});

test('a corrupt file cannot complete the media pack or block the shell and retry only fetches the missing bytes', async () => {
  const { cache, storage, requested, release } = browser();
  const before = release(2, { [asset]: 'a' });
  await before.run('install');
  await before.run('activate');
  const files = { [asset]: 'b', [clip]: 'call' };
  const after = release(3, files, path => path === clip ? 'bad' : null);
  await after.run('install');
  assert.ok(storage.has('arena-v3'));
  assert.deepEqual(requested, []);
  assert.equal(await (await before.get(asset)).text(), 'a');
  await after.run('activate');
  const steps = await after.manage('download');
  assert.equal(steps.at(-1).state, 'failed');
  assert.equal(steps.at(-1).count, 1);
  assert.equal(steps.at(-1).bytes, 4);
  assert.ok(cache('arena-v3').has(scope));
  assert.ok(!storage.has('arena-v2'));
  requested.length = 0;
  const fixed = release(3, files);
  await fixed.run('activate');
  const retry = await fixed.manage('download');
  assert.equal(retry.at(-1).state, 'ready');
  assert.equal(retry.at(-1).count, 2);
  assert.deepEqual(requested, [[clip, 'default']]);
  cache('arena-media').clear();
  assert.equal(await (await fixed.get(clip + '?v=1')).text(), 'call');
  assert.equal(cache('arena-media').size, 1);
});

test('concurrent play and download share a request, and explicit clear leaves code and other works alone', async () => {
  const { cache, requested, release } = browser();
  const app = release(4, { [asset]: 'a', [clip]: 'b' });
  cache('other-media').set(scope, new Response('other'));
  await app.run('install');
  await app.run('activate');
  const [a, b, batch, joined] = await Promise.all([
    app.get(asset), app.get(asset), app.manage('download'), app.manage('download'),
  ]);
  assert.deepEqual(await Promise.all([a.text(), b.text()]), ['a', 'a']);
  assert.deepEqual(batch.at(-1), joined.at(-1));
  assert.equal(batch.at(-1).count, 2);
  assert.equal(requested.length, 2);
  assert.equal((await app.manage('clear')).at(-1).count, 0);
  assert.ok(cache('arena-v4').has(scope));
  assert.ok(cache('other-media').has(scope));
  assert.equal(requested.length, 2);
  assert.equal(await (await app.get(clip)).text(), 'b');
  assert.equal(requested.length, 3);
  assert.equal((await app.manage())[0].count, 1);
});

test('pause finishes only requests already shared with play and resume fetches each remaining file once', async () => {
  const { requested, release } = browser();
  const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['./part' + i, 'sample' + i]));
  const app = release(6, files);
  let pause;
  const first = await app.manage('download', (status, send) => {
    if (status.state === 'progress' && status.count === 1 && !status.paused && !pause) {
      pause = send;
      send('pause');
    }
  });
  assert.ok(first.some(s => s.paused));
  assert.equal(first.at(-1).state, 'ready');
  assert.equal(first.at(-1).count, 4);
  assert.equal(first.at(-1).bytes, 8 * 7 + 2);
  assert.equal(requested.length, 4);
  const rest = await app.manage('download', () => pause('pause'));
  assert.equal(rest.at(-1).count, 12);
  assert.equal(rest.at(-1).bytes, 0);
  assert.equal(requested.length, 12);
  assert.equal(new Set(requested.map(([url]) => url)).size, 12);
});

test('a confirmed clear from a second tab waits for in-flight media before deleting it', async () => {
  const { requested, release, cache } = browser();
  const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['./part' + i, 'sample' + i]));
  const app = release(6, files);
  await app.run('install');
  let clearing;
  await app.manage('download', s => {
    if (s.state === 'progress' && s.count === 1 && !s.paused && !clearing) clearing = app.manage('clear');
  });
  assert.equal((await clearing).at(-1).count, 0);
  assert.equal((await app.manage()).at(-1).count, 0);
  assert.equal(requested.length, 4);
  assert.ok(cache('arena-v6').has(scope));
});

test('fresh shell reuses the page URL, retries only stale code, and never publishes a mixed build', async () => {
  const { storage, requested, release } = browser();
  const good = release(7, {}, () => 'seven', { './app.js?v=7': digest('seven') });
  await good.run('install');
  assert.deepEqual(requested, [['./app.js', 'default']]);
  assert.equal(await (await good.get('./app.js?v=7')).text(), 'seven');
  requested.length = 0;
  let first = true;
  const stale = release(8, {}, () => {
    if (!first) return 'eight';
    first = false;
    return 'seven';
  }, { './app.js?v=8': digest('eight') });
  await stale.run('install');
  assert.deepEqual(requested, [['./app.js', 'default'], ['./app.js', 'reload']]);
  assert.equal(await (await stale.get('./app.js?v=8')).text(), 'eight');
  const failed = release(9, {}, () => 'eight', { './app.js?v=9': digest('nine') });
  await assert.rejects(failed.run('install'), /Incomplete file/);
  assert.ok(!storage.has('arena-v9'));
  assert.equal(await (await stale.get('./app.js?v=8')).text(), 'eight');
});
