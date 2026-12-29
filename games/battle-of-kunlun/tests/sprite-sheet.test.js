import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { artRevision, sheetReady, SpriteSheet } from '../js/render/sprite-sheet.js';
import { drawBeast, drawFigure, prepareFigures, releaseFigures, terrainSheet } from '../js/render/sprites.js';

const url = new URL('../art/five-tails.webp?v=196', import.meta.url);

// Before the service worker takes control these are regular HTTP cache
// keys. A separate release number on a preview downloads the whole atlas again.
test('the guide, roster and renderer reuse the same URL for each shared atlas', () => {
  const root = new URL('../', import.meta.url);
  const references = new Map();
  // Check every shipped chunk. A cold lobby need not contain a single
  // field image URL. All field references still need the same content key.
  const { outputs } = JSON.parse(readFileSync(new URL('dist/build.json', root), 'utf8'));
  const scripts = Object.keys(outputs).filter(name => name.startsWith('dist/js/'));
  assert.ok(scripts.includes('dist/js/app.js'));
  assert.ok(scripts.some(name => name.startsWith('dist/js/battle-runtime-')));
  for (const files of [scripts, ['index.html'], ['dist/app.css']]) {
    const source = files.map(file => readFileSync(new URL(file, root), 'utf8')).join('\n');
    const file = files.join(', ');
    let count = 0;
    for (const [, atlas, query] of source.matchAll(/\/art\/([\w/-]+\.webp)(\?v=[\da-f]+)?/g)) {
      if (!references.has(atlas)) {
        const data = readFileSync(new URL('art/' + atlas, root));
        references.set(atlas, '?v=' + createHash('sha256').update(data).digest('hex').slice(0, 16));
      }
      assert.equal(query, references.get(atlas), file + ' uses a different cache key for ' + atlas);
      count++;
    }
    assert.ok(count > 0, file);
    if (files === scripts) {
      for (const atlas of ['portraits.webp', 'valley.webp', 'stone-ford.webp']) {
        assert.ok(references.has(atlas), 'missing bundled atlas ' + atlas);
      }
    }
  }
});

function install(t, name, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  });
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}

function browser(t) {
  const requests = [], native = [], images = [], closed = [];
  install(t, 'Image', class {
    width = 1584;
    naturalWidth = 1584;
    set src(value) {
      if (new URL(value).pathname.endsWith('/art/portraits.webp')) {
        this.width = this.naturalWidth = 1800;
        this.height = 1440;
      } else if (new URL(value).pathname.endsWith('/art/valley.webp')) {
        this.width = this.naturalWidth = 4096;
        this.height = 3523;
      }
      images.push(this);
      native.push(value);
      queueMicrotask(() => this.onload());
    }
  });
  install(t, 'fetch', async (file, options) => {
    requests.push({ path: file.pathname, signal: options.signal });
    return { ok: true, async blob() { return file.pathname; } };
  });
  install(t, 'createImageBitmap', async path => ({
    width: 1584, close() { closed.push(path); },
  }));
  return { requests, native, images, closed };
}

test('the lobby requests only portraits and each battlefield sheet loads on first use', async t => {
  const { requests, native } = browser(t);
  const scene = await import('../js/render/sprites.js?guide');
  const paths = () => native.map(value => new URL(value).pathname.split('/').at(-1));
  const routine = 'wild-habits.webp';
  assert.deepEqual(paths(), ['portraits.webp']);
  assert.equal(requests.length, 0);
  const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, moveTo() {},
    lineTo() {}, closePath() {}, fill() {}, stroke() {} };
  scene.terrainSheet();
  scene.drawSmallFigure({}, { row: 0, pose: 0 });
  scene.drawSmallFigure({}, { row: 60, pose: 0 });
  scene.drawFigure(ctx, 'overlord', 0, 0);
  scene.drawFigure(ctx, 'tyrant', 0, 0);
  assert.ok(!paths().includes(routine));
  scene.drawSmallFigure({}, { daily: { col: 0, row: 0 } });
  await new Promise(resolve => setImmediate(resolve));
  for (const art of [routine, 'heluo.webp', 'spirits.webp', 'shrines.webp', 'torch-dragon.webp',
    'winged-tiger.webp', 'valley.webp', 'portraits.webp']) {
    assert.equal(paths().filter(name => name === art).length, 1, art);
    assert.ok(!requests.some(req => req.path.endsWith('/' + art)), art);
  }
});

test('repeated draws queue one decode and publish once to a stationary practice scene', async t => {
  const { requests, closed } = browser(t);
  const before = artRevision;
  const sheet = new SpriteSheet(url, { deferred: true });
  assert.equal(requests.length, 0);
  assert.equal(sheetReady(sheet), false);
  assert.equal(sheetReady(sheet), false);
  assert.equal(requests.length, 1);
  assert.equal(artRevision, before);
  await sheet.prepare();
  assert.ok(sheetReady(sheet));
  assert.equal(sheet.width, 1584);
  assert.equal(artRevision, before + 1);
  sheet.release();
  sheet.release();
  assert.deepEqual(closed, [url.pathname]);
  assert.equal(sheetReady(sheet), false);
  assert.equal(requests.length, 1);
});

test('returning to the menu during decode frees the late bitmap without repainting a different scene', async t => {
  const { requests, native } = browser(t);
  let deliver, closed = 0, decoding;
  const started = new Promise(resolve => { decoding = resolve; });
  install(t, 'createImageBitmap', () => new Promise(resolve => {
    deliver = resolve;
    decoding();
  }));
  const before = artRevision;
  const sheet = new SpriteSheet(url);
  await started;
  sheet.release();
  assert.ok(requests[0].signal.aborted);
  deliver({ width: 1584, close() { closed++; } });
  await sheet.prepare();
  assert.equal(closed, 1);
  assert.equal(artRevision, before);
  assert.equal(sheet.source, null);
  assert.deepEqual(native, []);
});

test('unsupported blob or image decoding falls back to the loaded image and shared portraits skip fetch', async t => {
  const { requests, native } = browser(t);
  install(t, 'createImageBitmap', async () => { throw new Error('Unsupported codec'); });
  Image.prototype.decode = async () => { throw new Error('No decode promise'); };
  const shared = new SpriteSheet(url, { shared: true });
  await shared.prepare();
  assert.equal(requests.length, 0);
  const fallback = new SpriteSheet(url);
  await fallback.prepare();
  assert.equal(requests.length, 1);
  assert.ok(sheetReady(fallback) && sheetReady(shared));
  assert.deepEqual(native, [url.href, url.href]);
  install(t, 'createImageBitmap', undefined);
  const legacy = new SpriteSheet(url);
  await legacy.prepare();
  assert.ok(sheetReady(legacy));
  assert.equal(requests.length, 1);
});

test('only the pilot warms both poses immediately, and rematches keep just the current lineup', async t => {
  const { requests, closed } = browser(t);
  t.after(releaseFigures);
  const actors = Array.from({ length: 10 }, (_, heroIdx) => ({ heroIdx }));
  const pilot = actors[3];
  prepareFigures(actors, pilot);
  assert.equal(requests.length, 2);
  assert.ok(requests[0].path.endsWith('/art/five-tails.webp'));
  assert.ok(requests[1].path.endsWith('/art/turns/five-tails.webp'));
  const painted = [];
  const ctx = { save() {}, restore() {}, drawImage(image) { painted.push(image.width); } };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  drawFigure(ctx, pilot.heroIdx, 0, 0);
  drawFigure(ctx, pilot.heroIdx, 0, 0, 1, 1);
  assert.deepEqual(painted, [1584, 1584]);
  prepareFigures(actors, actors[0]);
  await settle();
  assert.equal(requests.length, 4);
  assert.equal(closed.length, 0);
  prepareFigures(actors.slice(0, 3), actors[0]);
  assert.equal(closed.length, 2);
  releaseFigures();
  assert.equal(closed.length, 4);
});

test('small cameras share one resized ground, zoom uses the original and late bitmaps are released', async t => {
  const { images, native, requests } = browser(t);
  const jobs = [], closed = [];
  install(t, 'createImageBitmap', (input, options) => {
    return new Promise((resolve, reject) => jobs.push({ input, options, resolve, reject }));
  });
  const image = id => ({ width: 2048, height: 1762, close: () => closed.push(id) });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  assert.equal(terrainSheet(.38), null);
  await settle();
  assert.equal(images.length, 1);
  assert.ok(native[0].includes('/art/valley.webp'));
  const source = images[0];
  assert.equal(terrainSheet(.51), source);
  assert.equal(jobs.length, 0);
  for (const scale of [.5, .45, .3]) assert.equal(terrainSheet(scale), source);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].input, source);
  assert.deepEqual(jobs[0].options, { resizeWidth: 2048, resizeHeight: 1762, resizeQuality: 'high' });
  const small = image('ready');
  jobs[0].resolve(small);
  await settle();
  assert.equal(terrainSheet(.45), small);
  assert.equal(terrainSheet(.75), source);
  assert.equal(terrainSheet(.5), small);
  releaseFigures({ changingDrill: true });
  assert.equal(terrainSheet(.4), small);
  assert.equal(jobs.length, 1);
  releaseFigures();
  assert.deepEqual(closed, ['ready']);
  assert.equal(terrainSheet(.4), source);
  releaseFigures();
  assert.equal(terrainSheet(.4), source);
  jobs[1].resolve(image('late'));
  jobs[2].resolve({ ...image('ignored'), width: 4096, height: 3523 });
  await settle();
  assert.deepEqual(closed, ['ready', 'late', 'ignored']);
  assert.equal(terrainSheet(.4), source);
  releaseFigures();
  assert.equal(terrainSheet(.4), source);
  jobs[3].reject(new Error('Unsupported resize'));
  await settle();
  assert.equal(terrainSheet(.4), source);
  assert.equal(jobs.length, 4);
  assert.equal(native.length, 1);
  assert.equal(requests.length, 0);
  releaseFigures();
});

test('edge warnings and the tactical map share one reduced atlas with the same twenty cells', async t => {
  const { native, requests } = browser(t);
  t.after(releaseFigures);
  const jobs = [], closed = [], stamps = [];
  install(t, 'createImageBitmap', (source, options) =>
    new Promise((resolve, reject) => jobs.push({ source, options, resolve, reject })));
  const ctx = {
    save() {}, restore() {}, beginPath() {}, arc() {}, stroke() {}, fill() {}, clip() {}, fillText() {},
    drawImage(...stamp) { stamps.push(stamp); },
  };
  const draw = (idx, size) => drawBeast(ctx, size, { idx, name: '鸾鸟' }, '#fff');
  const image = id => ({ width: 320, height: 256, close() { closed.push(id); } });
  const settle = () => new Promise(resolve => setImmediate(resolve));

  draw(0, 7.7);
  await settle();
  assert.equal(requests.length, 0);
  assert.equal(native.length, 1);
  assert.equal(new URL(native[0]).pathname.endsWith('/art/portraits.webp'), true);
  draw(19, 12.5);
  draw(0, 7.7);
  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0].options, { resizeWidth: 320, resizeHeight: 256, resizeQuality: 'high' });
  const original = jobs[0].source;
  assert.deepEqual(stamps[0], [original, 1440, 1080, 360, 360, -12.5, -12.5, 25, 25]);
  assert.equal(stamps[1][0], original);

  const small = image('atlas');
  jobs[0].resolve(small);
  await settle();
  for (let i = 0; i < 20; i++) {
    for (const r of [7.7, 12.5]) {
      draw(i, r);
      assert.deepEqual(stamps.at(-1), [small, (i % 5) * 64, Math.floor(i / 5) * 64,
        64, 64, -r, -r, 2 * r, 2 * r]);
    }
  }
  assert.equal(jobs.length, 1);
  releaseFigures();
  assert.deepEqual(closed, ['atlas']);

  draw(12, 7.7);
  releaseFigures();
  draw(3, 7.7);
  jobs[1].resolve(image('stale'));
  jobs[2].resolve({ ...image('ignored'), width: 1800, height: 1440 });
  await settle();
  draw(17, 12.5);
  assert.equal(stamps.at(-1)[0], original);
  assert.deepEqual(closed, ['atlas', 'stale', 'ignored']);
  assert.equal(jobs.length, 3);
  releaseFigures();
  install(t, 'createImageBitmap', undefined);
  draw(1, 12.5);
  assert.equal(stamps.at(-1)[0], original);
  assert.equal(native.length, 1);
});
