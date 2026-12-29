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
