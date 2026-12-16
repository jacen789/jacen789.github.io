import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraMessage } from '../js/camera-app.js';
import { applyPixelLook, frameFor } from '../js/photo.js';

test('camera and imported photos preserve native pixels and center each crop', () => {
  assert.deepEqual(frameFor(1920, 1080, 0), { sx: 0, sy: 0, sw: 1920, sh: 1080 });
  assert.deepEqual(frameFor(1920, 1080, 1), { sx: 420, sy: 0, sw: 1080, sh: 1080 });
  assert.deepEqual(frameFor(1080, 1920, 2), { sx: 0, sy: 240, sw: 1080, sh: 1440 });
  assert.deepEqual(frameFor(1200, 1600, 3), { sx: 150, sy: 0, sw: 900, sh: 1600 });
  assert.deepEqual(frameFor(0, 0, 3), { sx: 0, sy: 0, sw: 0, sh: 0 });
});

test('without canvas filters the pixel fallback preserves alpha and supports all three looks', () => {
  const data = new Uint8ClampedArray([200, 50, 25, 90]);
  const ctx = { getImageData: () => ({ data }), putImageData: out => assert.equal(out.data, data) };
  assert.equal(applyPixelLook(ctx, 1, 1, 'natural'), false);
  assert.equal(data[0], 200);
  applyPixelLook(ctx, 1, 1, 'mono');
  assert.equal(data[0], data[1]);
  assert.equal(data[1], data[2]);
  applyPixelLook(ctx, 1, 1, 'brass');
  assert.ok(data[0] > data[2]);
  assert.equal(data[3], 90);
});

test('camera error guidance distinguishes blocked, missing and busy devices', () => {
  assert.match(cameraMessage({ name: 'NotAllowedError' }), /允许/);
  assert.match(cameraMessage({ name: 'NotFoundError' }), /没有找到/);
  assert.match(cameraMessage({ name: 'NotReadableError' }), /占用/);
});
