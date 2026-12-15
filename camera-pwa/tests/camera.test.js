import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ASPECT_RATIOS,
  OPTICAL_PROFILES,
  applyProfileToImageData,
  computeAspectCrop,
  computeHistogram,
  computeOpticalAssists,
} from '../js/optics.js';
import { CameraApp } from '../js/camera-app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

function makeStubEl() {
  const classes = new Set();
  const attrs = new Map();
  return {
    hidden: false,
    disabled: false,
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) ?? null,
    addEventListener: () => {},
  };
}

test('computeHistogram calculates accurate Rec.709 luminance, EV offset, and shadow/highlight clipping', () => {
  // 4x4 uniform bright white frame -> highlightClipPct = 100%, meanLuma = 255
  const bright = new Uint8ClampedArray(16 * 4);
  for (let i = 0; i < bright.length; i += 4) {
    bright[i] = 255;
    bright[i + 1] = 255;
    bright[i + 2] = 255;
    bright[i + 3] = 255;
  }
  const hBright = computeHistogram(bright, 4, 4, 64);
  assert.ok(Math.abs(hBright.meanLuma - 255) < 0.01);
  assert.equal(hBright.highlightClipPct, 100);
  assert.equal(hBright.shadowClipPct, 0);
  assert.ok(hBright.evOffset > 1.0);

  // 4x4 deep black frame -> shadowClipPct = 100%, meanLuma = 0
  const dark = new Uint8ClampedArray(16 * 4);
  for (let i = 0; i < dark.length; i += 4) {
    dark[i + 3] = 255;
  }
  const hDark = computeHistogram(dark, 4, 4, 64);
  assert.equal(hDark.meanLuma, 0);
  assert.equal(hDark.shadowClipPct, 100);
  assert.equal(hDark.evOffset, -4);
});

test('computeOpticalAssists detects Sobel high-contrast edges and zebra highlight stripes cleanly', () => {
  const w = 16;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4);

  // Left half dark (0), right half clipped highlight (252) -> sharp vertical edge at x=8 + bright highlight on right
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const v = x < 8 ? 10 : 252;
      rgba[idx] = v;
      rgba[idx + 1] = v;
      rgba[idx + 2] = v;
      rgba[idx + 3] = 255;
    }
  }

  const res = computeOpticalAssists(rgba, w, h, { peaking: true, zebra: true, phase: 0 });
  assert.ok(res.peakedPixels >= 20, `Expected sharp edge pixels detected, got ${res.peakedPixels}`);
  assert.equal(res.clippedPixels, 8 * h, 'All right-half pixels >= 242 should be flagged clipped');

  // Verify flat mid-gray triggers neither peaking nor zebra
  const flat = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < flat.length; i += 4) {
    flat[i] = 120;
    flat[i + 1] = 120;
    flat[i + 2] = 120;
    flat[i + 3] = 255;
  }
  const flatRes = computeOpticalAssists(flat, w, h, { peaking: true, zebra: true });
  assert.equal(flatRes.peakedPixels, 0);
  assert.equal(flatRes.clippedPixels, 0);
});

test('computeAspectCrop and applyProfileToImageData match optical specifications', () => {
  assert.ok(ASPECT_RATIOS.length >= 5);
  assert.ok(OPTICAL_PROFILES.length >= 5);

  const sq = computeAspectCrop(1280, 720, '1:1');
  assert.equal(sq.sw, 720);
  assert.equal(sq.sh, 720);
  assert.equal(sq.sx, 280);
  assert.equal(sq.sy, 0);

  const full = computeAspectCrop(1280, 720, 'full');
  assert.deepEqual(full, { sx: 0, sy: 0, sw: 1280, sh: 720, outW: 1280, outH: 720 });

  const sample = {
    data: new Uint8ClampedArray([
      220, 40, 20, 255,
      40, 200, 120, 255,
    ]),
  };
  applyProfileToImageData(sample, 'mono');
  assert.equal(sample.data[0], sample.data[1]);
  assert.equal(sample.data[1], sample.data[2]);
  assert.equal(sample.data[4], sample.data[5]);
  assert.equal(sample.data[5], sample.data[6]);
  // Pixel 1 had higher Rec.709 green luminance than pixel 0
  assert.ok(sample.data[4] > sample.data[0]);
});

test('camera-pwa icons and manifest contain zero legacy purple hexes and use relative paths', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.background_color, '#060b12');
  assert.equal(manifest.theme_color, '#060b12');
  assert.ok(!manifest.start_url.startsWith('/'));

  const iconDir = path.join(APP_ROOT, 'icons');
  const iconFiles = fs.readdirSync(iconDir).filter((f) => f.endsWith('.svg'));
  assert.equal(iconFiles.length, 8);
  for (const f of iconFiles) {
    const svg = fs.readFileSync(path.join(iconDir, f), 'utf8').toLowerCase();
    assert.equal(svg.includes('#667eea'), false, `${f} must not contain legacy purple #667eea`);
    assert.equal(svg.includes('#764ba2'), false, `${f} must not contain legacy purple #764ba2`);
  }
});

test('CameraApp supports Optical Test Card demo mode, mirror toggle, peaking/zebra, and profile switching cleanly', () => {
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevDoc = hadDoc ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;
  const els = new Map([
    ['video', makeStubEl()],
    ['main-btn', makeStubEl()],
    ['mirror-btn', makeStubEl()],
    ['demo-canvas', makeStubEl()],
  ]);
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById: (id) => els.get(id) || null,
      querySelectorAll: () => [],
      createElement: () => makeStubEl(),
    },
  });

  try {
    const app = new CameraApp();
    app.startDemoMode();
    assert.equal(app.isDemoMode, true);
    assert.equal(app.isRunning, true);
    assert.equal(els.get('mirror-btn').disabled, false);

    app.toggleMirror();
    assert.equal(app.isMirrored, true);
    assert.equal(els.get('mirror-btn').textContent, '镜像');

    app.setProfile('brass');
    assert.equal(app.profile, 'brass');
    assert.equal(app.cycleGridMode() || app.gridMode, 'thirds');
    app.togglePeaking();
    app.toggleZebra();
    assert.equal(app.peakingEnabled, true);
    assert.equal(app.zebraEnabled, true);

    app.stopCamera();
    assert.equal(app.isDemoMode, false);
    assert.equal(app.isRunning, false);
  } finally {
    if (hadDoc && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
  }
});
