import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

test('camera-pwa CameraApp supports mirror toggle, look cycle, grid cycle, and 0x0 guard', async () => {
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevDoc = hadDoc ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;
  const video = makeStubEl();
  video.videoWidth = 0;
  video.videoHeight = 0;
  const mainBtn = makeStubEl();
  const mirrorBtn = makeStubEl();
  const gridBtn = makeStubEl();
  const lookBtn = makeStubEl();
  let canvasCount = 0;

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById: (id) =>
        ({ video, 'main-btn': mainBtn, 'mirror-btn': mirrorBtn, 'btn-grid': gridBtn, 'btn-look': lookBtn }[id] || null),
      createElement: () => {
        canvasCount++;
        return makeStubEl();
      },
    },
  });

  try {
    const app = new CameraApp();
    assert.equal(canvasCount, 0);
    app.isRunning = true;
    await app.takePhoto();
    assert.equal(canvasCount, 0, '0x0 video dimensions should skip canvas allocation');

    app.toggleMirror();
    assert.equal(app.isMirrored, true);
    assert.equal(mirrorBtn.textContent, '镜像');

    app.cycleLook();
    assert.equal(lookBtn.textContent, '黑白');

    app.cycleGrid();
    assert.equal(gridBtn.textContent, '三分法');

    app.handleError(new Error('Permission denied'));
    assert.equal(mainBtn.textContent, '启动');
  } finally {
    if (hadDoc && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
  }
});

test('camera-pwa icons and manifest keep dark neutral surface and zero banned purples', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.background_color, '#090b0f');
  assert.equal(manifest.theme_color, '#090b0f');
  assert.ok(!manifest.start_url.startsWith('/'));

  const iconDir = path.join(APP_ROOT, 'icons');
  const iconFiles = fs.readdirSync(iconDir).filter((f) => f.endsWith('.svg'));
  assert.equal(iconFiles.length, 8);
  for (const f of iconFiles) {
    const svg = fs.readFileSync(path.join(iconDir, f), 'utf8').toLowerCase();
    assert.equal(svg.includes('#667eea'), false);
    assert.equal(svg.includes('#764ba2'), false);
  }
});

test('camera-pwa index.html, gl-preview.js, and sw.js wire new grading controls, LUT export, palette frame, and v10 cache', () => {
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('data-grade="shadowTint"'));
  assert.ok(html.includes('data-grade="highlightTint"'));
  assert.ok(html.includes('data-grade="halation"'));
  assert.ok(html.includes('id="btn-export-lut"'));
  assert.ok(html.includes('data-frame-id="palette"'));
  assert.ok(html.includes('./css/camera.css?v=10'));
  assert.ok(html.includes('./js/camera-app.js?v=10'));
  assert.equal(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\.0)?\b/i.test(html), false);

  const glSrc = fs.readFileSync(path.join(APP_ROOT, 'js', 'gl-preview.js'), 'utf8');
  assert.ok(glSrc.includes('uniform float uHalation;'));
  assert.ok(glSrc.includes('uSplitShadow'));
  assert.ok(glSrc.includes('uSplitHighlight'));
  assert.ok(glSrc.includes('this.u.uHalation, p.halation'));

  const sw = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'camera-pwa-'"));
  assert.ok(sw.includes('v10'));
  assert.equal(/\bcaches\.match\s*\(/.test(sw), false);

  const appSrc = fs.readFileSync(path.join(APP_ROOT, 'js', 'camera-app.js'), 'utf8');
  assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(appSrc), false);
});

test('camera-pwa CameraApp.exportCubeLut serializes active look and grading sliders cleanly', () => {
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevDoc = hadDoc ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;
  let downloaded = null;
  const anchor = {
    href: '',
    download: '',
    click: () => { downloaded = anchor.download; },
    remove: () => {},
  };

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById: () => null,
      createElement: (tag) => (tag === 'a' ? anchor : makeStubEl()),
      body: { appendChild: () => {} },
    },
  });

  try {
    const app = new CameraApp();
    app.lookIndex = 2; // brass / GOLD 200
    app.grade.shadowTint = -35;
    app.grade.highlightTint = 40;
    app.grade.halation = 30;
    const cube = app.exportCubeLut();
    assert.ok(cube.includes('TITLE "TrueView GOLD 200"'));
    assert.ok(cube.includes('LUT_3D_SIZE 17'));
    assert.equal(downloaded, 'TrueView-brass-17.cube');
  } finally {
    if (hadDoc && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
  }
});
