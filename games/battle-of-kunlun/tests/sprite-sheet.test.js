import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { artRevision, sheetReady, SpriteSheet } from '../js/render/sprite-sheet.js';
import { drawBeast, drawFigure, prepareFigures, releaseFigures, terrainSheet } from '../js/render/sprites.js';

const url = new URL('../art/five-tails.webp?v=333', import.meta.url);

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
  const wingfish = scene.smallFrame(10, 0, 0);
  const heluo = scene.wildFrame(10, 0, 0, null);
  assert.equal(wingfish.row, heluo.row);
  assert.ok(!wingfish.shoal && heluo.shoal);
  scene.drawSmallFigure({}, wingfish);
  scene.drawSmallFigure({}, heluo);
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

test('a passing figure decodes only its stride, a returning turn uses its own atlas even after a missing stride', async t => {
  const { requests, images } = browser(t);
  const scene = await import('../js/render/sprites.js?encounter');
  const finish = () => new Promise(resolve => setImmediate(resolve));
  const painted = [];
  const ctx = { save() {}, restore() {}, scale() {}, drawImage(image) { painted.push(image.id); } };
  const encounter = (hero, turn = 1) => scene.drawSunShadow(ctx, hero, 0, 4, 1, 0, turn);
  const missing = '/art/scarlet-bird.webp';
  install(t, 'fetch', async file => {
    const path = file.pathname;
    requests.push(path);
    return { ok: !path.endsWith(missing), async blob() { return path; } };
  });
  install(t, 'createImageBitmap', async id => ({ id, width: id.includes('/turns/') ? 2160 : 1584 }));
  install(t, 'Image', class {
    set src(value) { images.push(value); queueMicrotask(() => this.onerror()); }
  });
  encounter(3);
  encounter(3, -1);
  encounter(0);
  await finish();
  assert.equal(requests.length, 2);
  assert.ok(!requests.some(p => p.includes('/turns/')));
  encounter(3, 0);
  assert.equal(requests.length, 2, 'an expired turn cannot trigger the second download');
  assert.ok(painted.at(-1).endsWith('/art/five-tails.webp'));
  encounter(0);
  encounter(3, -1);
  await finish();
  encounter(0);
  encounter(3);
  assert.equal(requests.length, 4);
  assert.ok(painted.at(-2).endsWith('/art/turns/scarlet-bird.webp'));
  assert.ok(painted.at(-1).endsWith('/art/turns/five-tails.webp'));
  scene.releaseFigures();
});

test('the pilot bypasses the crowd, poses precede turns and an aborted or failed decode cannot block the next', async t => {
  const { requests, native } = browser(t);
  const jobs = [];
  install(t, 'createImageBitmap', key => new Promise((resolve, reject) => jobs.push({ key, resolve, reject })));
  const sheet = (name, decodeGroup) => new SpriteSheet(new URL(name + '.webp', url), { decodeGroup });
  const first = sheet('first', 'pose');
  const second = sheet('second', 'pose');
  const turn = sheet('turn', 'turn');
  const gone = sheet('gone', 'pose');
  const next = sheet('next', 'pose');
  const own = sheet('own');
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const order = () => jobs.map(job => job.key.split('/').at(-1));
  await settle();
  assert.equal(requests.length, 6, 'network reads can overlap');
  assert.deepEqual(order(), ['first.webp', 'second.webp', 'own.webp']);
  gone.release();
  jobs[2].resolve({ width: 132 });
  await own.prepare();
  assert.equal(own.width, 132);
  first.release();
  let closed = false;
  jobs[0].resolve({ close() { closed = true; } });
  await settle();
  assert.ok(closed);
  assert.equal(gone.source, null);
  assert.deepEqual(order(), ['first.webp', 'second.webp', 'own.webp', 'next.webp']);
  jobs[3].reject(new Error('decoder unavailable'));
  await settle();
  assert.ok(native.some(path => path.endsWith('/next.webp')));
  assert.ok(next.source, 'the native image fallback is still playable');
  assert.equal(order().length, 4, 'the last pose still has priority over turns');
  jobs[1].resolve({ width: 144 });
  await second.prepare();
  await settle();
  assert.equal(order().at(-1), 'turn.webp');
  jobs[4].resolve({ width: 216 });
  await turn.prepare();
  assert.equal(turn.width, 216);
});

test('a small CPU serializes first sightings without blocking the pilot or losing a waiting turn', async t => {
  const { requests } = browser(t);
  install(t, 'window', { navigator: { hardwareConcurrency: 4 } });
  const { SpriteSheet: Limited } = await import('../js/render/sprite-sheet.js?four-cores');
  const jobs = [];
  install(t, 'createImageBitmap', key => new Promise(resolve => jobs.push({ key, resolve })));
  const load = (name, decodeGroup) => new Limited(new URL(name + '.webp', url), { decodeGroup });
  const first = load('first', 'pose'), turn = load('turn', 'turn');
  const second = load('next', 'pose'), own = load('own');
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const order = () => jobs.map(job => job.key.split('/').at(-1));
  await settle();
  assert.equal(requests.length, 4);
  assert.deepEqual(order(), ['first.webp', 'own.webp']);
  jobs[1].resolve({ width: 132 });
  await own.prepare();
  first.release();
  jobs[0].resolve({ width: 132 });
  await settle();
  assert.deepEqual(order(), ['first.webp', 'own.webp', 'next.webp']);
  jobs[2].resolve({ width: 132 });
  await second.prepare();
  await settle();
  assert.equal(order().at(-1), 'turn.webp');
  jobs[3].resolve({ width: 144 });
  await turn.prepare();
  assert.equal(turn.width, 144);
});

test('terrain chooses a single decode size up front and never resizes during a fight', async t => {
  const { images, native, requests } = browser(t);
  const jobs = [];
  install(t, 'createImageBitmap', async (input, options) => {
    jobs.push({ input, options });
    return { width: options.resizeWidth, height: options.resizeHeight };
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  assert.equal(terrainSheet(), null);
  await settle();
  assert.ok(native[0].includes('/art/valley.webp'));
  assert.equal(terrainSheet(), images[0]);
  assert.equal(jobs.length, 0, 'full-sized sheet uses the browser image cache');
  install(t, 'window', { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1 });
  const small = await import('../js/render/sprites.js?compact');
  assert.equal(small.terrainSheet(), null);
  await settle();
  const terrain = small.terrainSheet();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].input, requests[0].path);
  assert.match(jobs[0].input, /valley\.webp$/);
  assert.deepEqual(jobs[0].options, { resizeWidth: 2944, resizeHeight: 2532, resizeQuality: 'low' });
  assert.deepEqual(terrain, { width: 2944, height: 2532 });
  window.devicePixelRatio = 2;
  for (const changingDrill of [true, false]) {
    small.releaseFigures({ changingDrill });
    assert.equal(small.terrainSheet(), terrain);
  }
  assert.equal(jobs.length, 1);
  assert.equal(requests.length, 1);

  window.devicePixelRatio = 1;
  install(t, 'createImageBitmap', async () => { throw new Error('Unsupported resize'); });
  const fallback = await import('../js/render/sprites.js?noresize');
  assert.equal(fallback.terrainSheet(), null);
  await settle();
  assert.equal(fallback.terrainSheet().width, 4096);
  assert.equal(native.filter(url => url.includes('/art/valley.webp')).length, 2);
  assert.equal(requests.length, 2);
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

test('a short screen decodes the stride, turn and stem grids once, preserving integer shadow cells and 2x detail', async t => {
  browser(t);
  install(t, 'window', { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1 });
  const jobs = [];
  install(t, 'createImageBitmap', async (path, size) => {
    jobs.push([path.split('/').slice(-2).join('/'), size?.resizeWidth, size?.resizeHeight]);
    return { width: size?.resizeWidth ?? (path.includes('/turns/') ? 2160 : 1584) };
  });
  for (const dpr of [1, 2]) {
    window.devicePixelRatio = dpr;
    const scene = await import('../js/render/sprites.js?cell=' + dpr);
    const pilot = { heroIdx: 0 };
    scene.prepareFigures([pilot], pilot);
    scene.drawGardenBase({}, 1);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(jobs.splice(0), [
      ['art/scarlet-bird.webp', dpr === 1 ? 1152 : undefined, dpr === 1 ? 1056 : undefined],
      ['turns/scarlet-bird.webp', dpr === 1 ? 1728 : undefined, dpr === 1 ? 1056 : undefined],
      ['art/garden.webp', dpr === 1 ? 896 : undefined, dpr === 1 ? 672 : undefined],
    ]);
    const grid = [];
    const ctx = { globalAlpha: 1, drawImage(sheet, ...rect) { grid.push(rect.slice(0, 4)); } };
    for (const turn of [-1, 0, 1]) scene.drawSunShadow(ctx, 0, .81, 6, 1, 4, turn);
    assert.equal(grid.length, 3);
    assert.ok(grid.flat().every(Number.isInteger));
    assert.deepEqual(grid.map(r => r[2]), dpr === 1 ? [32, 32, 32] : [40, 44, 40]);
    assert.equal(jobs.length, 0);
  }
});

test('fresh camp atlases decode compressed bytes once while previously displayed guide cells reuse the exact image URL', async t => {
  const { native, requests } = browser(t);
  const seen = new Map(), jobs = [];
  install(t, 'window', { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1,
    performance: { getEntriesByName: (name, type) => type === 'resource' && seen.has(name) ? [seen.get(name)] : [] } });
  install(t, 'createImageBitmap', async (path, size) => {
    jobs.push([path.split('/').at(-1), size?.resizeWidth, size?.resizeHeight]);
    return { width: size?.resizeWidth, height: size?.resizeHeight };
  });
  const scene = await import('../js/render/sprites.js?shaded');
  const settle = () => new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.length, 0);
  const load = batch => {
    batch.drawSmallFigure({}, { row: 0, pose: 0 });
    batch.drawSmallFigure({}, { daily: { col: 0, row: 0 } });
  };
  seen.set(new URL('../art/shrines.webp?v=old', import.meta.url).href, { initiatorType: 'css' });
  load(scene);
  load(scene);
  await settle();
  assert.deepEqual(jobs, [['shrines.webp', 960, 2720], ['wild-habits.webp', 1280, 1800]]);
  for (const [key, initiatorType] of [['shrines.webp?v=333', 'css'], ['wild-habits.webp?v=333', 'img']]) {
    seen.set(new URL('../art/' + key, import.meta.url).href, { initiatorType });
  }
  const warm = await import('../js/render/sprites.js?from-guide');
  load(warm);
  await settle();
  assert.equal(requests.length, 2);
  assert.equal(native.filter(s => /\/(shrines|wild-habits)\.webp/.test(s)).length, 2);
});
