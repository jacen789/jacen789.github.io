import { BattleTraces } from '../js/render/battle-traces.js';
import { drawWear } from '../js/render/kunlun-gates.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLight, drawLight } from '../js/render/valley-light.js';
import { drawForeground } from '../js/render/weather-effects.js';

test('weather grading reuses five small plates and yields the paint budget to crowded player views', t => {
  const saved = globalThis.document;
  t.after(() => { if (saved === undefined) delete globalThis.document; else globalThis.document = saved; });
  let canvases = 0, gradients = 0;
  function gradient() { gradients++; return { addColorStop() {} }; }
  const draw = { globalAlpha: 1, createLinearGradient: gradient, createRadialGradient: gradient,
    save() {}, restore() {}, transform() {}, scale() {}, fillRect() {}, drawImage() {} };
  globalThis.document = { createElement() { canvases++; return { getContext: () => draw }; } };
  const calls = [];
  const ctx = { globalAlpha: .75, drawImage(image, x) { calls.push({ image, x, opacity: this.globalAlpha }); } };
  const view = { detail: true, width: 1280, height: 720, time: 3, camera: { camX: 1500, camY: 2200, camZoom: 1 } };
  prepareLight();
  const created = gradients;
  assert.equal(canvases, 5);
  drawLight(ctx, view, {});
  assert.equal(calls.length, 1);
  view.crowded = true;
  drawLight(ctx, view, {});
  view.crowded = false;
  view.highContrast = true;
  drawLight(ctx, view, {});
  view.highContrast = false;
  view.detail = false;
  drawLight(ctx, view, {});
  assert.equal(calls.length, 1);
  view.cinema = true;
  for (const sky of [{}, { dawn: 1 }, { night: 1 }, { condition: 'storm', strength: 1 }, { condition: 'snow', strength: 1 }]) {
    prepareLight();
    drawLight(ctx, view, sky);
  }
  assert.ok(calls[1].opacity > calls[0].opacity);
  assert.equal(new Set(calls.map(c => c.image)).size, 5);
  assert.equal(gradients, created);
  assert.equal(canvases, 5);
  assert.equal(ctx.globalAlpha, .75);
});

test('no foreground passes the frame centre, enters manual play or survives reduced motion', t => {
  const saved = globalThis.document;
  t.after(() => { if (saved === undefined) delete globalThis.document; else globalThis.document = saved; });
  const brush = { globalAlpha: 1, drawImage() {}, fillRect() {}, createRadialGradient: () => ({ addColorStop() {} }) };
  globalThis.document = { createElement: () => ({ getContext: () => brush }) };
  const view = { width: 1280, height: 720, world: { weather: {} }, time: 12,
    detail: true, camera: { camX: 1800, camY: 1800, camZoom: 1 } };
  const points = [];
  const ctx = { ...brush, save() {}, restore() {}, rotate() {}, translate(x, y) {
    const edge = Math.max(Math.abs(x / view.width - .5), Math.abs(y / view.height - .5));
    assert.ok(edge >= .32);
    points.push({ x, y, edge });
  } };
  drawForeground(ctx, view);
  view.cinema = view.reduced = true;
  drawForeground(ctx, view);
  assert.equal(points.length, 0);
  view.reduced = false;
  drawForeground(ctx, view);
  // Particles may enter or leave the fade band as the camera moves.
  const tracked = points.splice(0).filter(p => p.edge > .33 && p.edge < .63);
  assert.ok(tracked.length > 0);
  view.camera.camX += 4;
  drawForeground(ctx, view);
  for (const p of tracked) {
    assert.ok(points.some(q => q.y === p.y && Math.abs(p.x - q.x - 5) < .001));
  }
});

test('only damaged visible structures smoulder and reduced motion keeps a static crack', t => {
  const saved = globalThis.document;
  t.after(() => { if (saved === undefined) delete globalThis.document; else globalThis.document = saved; });
  const ctx = new Proxy({ globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) },
    { get: (target, k) => target[k] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  for (const [kind, threshold] of [['turret', 50], ['base', 30]]) {
    let halos = 0, leaves = 0;
    ctx.drawImage = () => halos++;
    ctx.fill = () => leaves++;
    const s = { kind, role: 'high', maxHp: 100, hp: threshold };
    const view = { detail: true, time: 1.4 };
    drawWear(ctx, s, true, view);
    s.hp--;
    drawWear(ctx, { ...s, obscured: true }, true, view);
    drawWear(ctx, { ...s, destroyed: true }, true, view);
    assert.equal(halos, 0);
    drawWear(ctx, s, true, { ...view, reduced: true });
    assert.equal(halos, 1);
    assert.equal(leaves, 0);
    drawWear(ctx, s, true, view);
    assert.ok(kind === 'base' ? leaves > 0 : halos > 2);
  }
});

test('traces require two visible teams, are bounded, and disappear after seven simulation seconds', t => {
  const saved = globalThis.document;
  t.after(() => { if (saved === undefined) delete globalThis.document; else globalThis.document = saved; });
  let draws = 0;
  const brush = new Proxy({ globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) },
    { get: (target, k) => target[k] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => brush }) };
  const ctx = { ...brush, drawImage: () => draws++, save() {}, restore() {}, translate() {}, rotate() {} };
  const heroes = [0, 0, 0].map(team => ({ x: 106, y: 2, team }));
  const wave = Object.freeze({ x: 110, y: 0, style: 'blaze' });
  const world = { shockwaves: [wave], simTime: 0 };
  const view = { world, visible: heroes, inView: () => true, detail: true };
  const traces = new BattleTraces();
  traces.draw(ctx, view);
  assert.equal(draws, 0);
  heroes[2].team = 1;
  world.simTime = .12;
  traces.draw(ctx, view);
  world.simTime = .3;
  traces.draw(ctx, view);
  assert.equal(traces.count, 1);
  assert.equal(draws, 2);
  world.shockwaves = [];
  world.simTime = 7.13;
  traces.draw(ctx, view);
  assert.equal(draws, 2);
  assert.equal(traces.count, 0);
  for (let i = 0; i < 30; i++) traces.add(wave, 1, 8 + i * 2, heroes);
  assert.equal(traces.count, 16);
  traces.reset();
  assert.equal(traces.count, 0);
});
