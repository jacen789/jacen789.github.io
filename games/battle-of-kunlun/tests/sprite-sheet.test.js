import test from 'node:test';
import assert from 'node:assert/strict';
import { artRevision, sheetReady, SpriteSheet } from '../js/render/sprite-sheet.js';
import { drawFigure, prepareFigures, releaseFigures } from '../js/render/sprites.js';

const url = new URL('../art/five-tails.webp?v=168', import.meta.url);

function install(t, name, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  });
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}

function browser(t) {
  const requests = [], native = [], closed = [];
  install(t, 'Image', class {
    width = 1584;
    naturalWidth = 1584;
    set src(value) {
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
  return { requests, native, closed };
}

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
