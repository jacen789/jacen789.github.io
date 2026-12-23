import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CameraApp } from '../js/app.js';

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

test('camera-pwa icons and manifest declare theme colors and local assets', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.ok(manifest.background_color?.trim());
  assert.ok(manifest.theme_color?.trim());
  assert.ok(!manifest.start_url.startsWith('/'));

  const iconDir = path.join(APP_ROOT, 'icons');
  const iconFiles = fs.readdirSync(iconDir).filter((f) => f.endsWith('.svg'));
  assert.equal(iconFiles.length, 8);
  for (const f of iconFiles) {
    const svg = fs.readFileSync(path.join(iconDir, f), 'utf8').toLowerCase();
    assert.match(svg, /<svg\b/);
  }
});

test('camera-pwa index.html, gl-preview.js, and sw.js wire new grading controls, LUT export, palette frame, and a versioned cache', () => {
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('data-grade="shadowTint"'));
  assert.ok(html.includes('data-grade="highlightTint"'));
  assert.ok(html.includes('data-grade="halation"'));
  assert.ok(html.includes('id="btn-export-lut"'));
  assert.ok(html.includes('data-frame-id="palette"'));
  assert.match(html, /href="\.\/css\/camera\.css\?v=\d+"/);
  assert.match(html, /src="\.\/js\/app\.js\?v=\d+"/);
  assert.equal(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\.0)?\b/i.test(html), false);

  const glSrc = fs.readFileSync(path.join(APP_ROOT, 'js', 'gl-preview.js'), 'utf8');
  assert.ok(glSrc.includes('uniform float uHalation;'));
  assert.ok(glSrc.includes('uSplitShadow'));
  assert.ok(glSrc.includes('uSplitHighlight'));
  assert.ok(glSrc.includes('this.u.uHalation, p.halation'));

  const sw = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'camera-pwa-'"));
  assert.match(sw, /CACHE_PREFIX\}v\d+/);
  assert.equal(/\bcaches\.match\s*\(/.test(sw), false);

  const appSrc = fs.readFileSync(path.join(APP_ROOT, 'js', 'app.js'), 'utf8');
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

test('camera-pwa recipes.js persists, caps at MAX_RECIPES, truncates names, and filters malformed entries', async () => {
  const { MAX_RECIPES, loadRecipes, saveRecipes } = await import('../js/recipes.js');
  const store = new Map();
  const hadStorage = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
  const prevStorage = hadStorage ? Object.getOwnPropertyDescriptor(globalThis, 'localStorage') : null;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
  });

  try {
    assert.deepEqual(loadRecipes(), []);
    const many = Array.from({ length: MAX_RECIPES + 3 }, (_, i) => ({
      name: `VeryLongRecipeTitleNumber_${i}`,
      lookId: 'brass',
      grade: { exposure: 0.25, contrast: i * 2 },
    }));
    saveRecipes(many);
    const loaded = loadRecipes();
    assert.equal(loaded.length, MAX_RECIPES);
    assert.equal(loaded[0].name.length, 18);
    assert.equal(loaded[0].lookId, 'brass');
    assert.equal(loaded[0].grade.exposure, 0.25);

    store.set('trueview_recipes_v1', JSON.stringify([
      null,
      { name: 123, lookId: 'brass' },
      { name: 'Valid', lookId: 'mono', grade: { grain: 22 } },
    ]));
    const filtered = loadRecipes();
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].name, 'Valid');
    assert.equal(filtered[0].grade.grain, 22);
  } finally {
    if (hadStorage && prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
    else delete globalThis.localStorage;
  }
});

test('camera-pwa ShutterAudio uses only canonical Synth option keys and handles mute/throttle', async () => {
  const { ShutterAudio } = await import('../js/shutter-audio.js');
  const canonicalKeys = new Set([
    'freq', 'endFreq', 'type', 'dur', 'duration', 'gain', 'delay',
    'attack', 'ramp', 'detune', 'filterFreq', 'endFilterFreq', 'filterType', 'q', 'step',
  ]);
  const calls = [];
  const audio = new ShutterAudio();
  audio.muted = false;
  audio.ctx = { state: 'running' };
  audio.ensure = () => audio.ctx;
  audio.noise = (opts) => { calls.push({ fn: 'noise', opts }); };
  audio.tone = (opts) => { calls.push({ fn: 'tone', opts }); };

  assert.equal(audio.masterGain, 0.85);
  audio.playShutter();
  audio.playDetent();
  audio.playDetent(); // throttled within 45ms
  audio.playTick(false);
  audio.playTick(true);

  assert.equal(calls.length, 6, 'shutter(3) + detent(1, second throttled) + ticks(2)');
  for (const { fn, opts } of calls) {
    for (const key of Object.keys(opts)) {
      assert.ok(canonicalKeys.has(key), `ShutterAudio.${fn} used non-canonical Synth key "${key}"`);
    }
    assert.ok(Number.isFinite(opts.gain) && opts.gain > 0, `ShutterAudio.${fn} must specify positive gain`);
  }
});

test('camera-pwa DarkroomPreview enforces maxTexSize downscale before texImage2D and recovers from webglcontextlost', async () => {
  const { DarkroomPreview } = await import('../js/gl-preview.js');
  const listeners = new Map();
  let uploadedSources = [];
  let drawCalls = 0;
  let initCount = 0;

  const makeFakeGl = () => {
    initCount += 1;
    return {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      MAX_TEXTURE_SIZE: 5,
      ARRAY_BUFFER: 6,
      STATIC_DRAW: 7,
      FLOAT: 8,
      TEXTURE_2D: 9,
      TEXTURE_WRAP_S: 10,
      TEXTURE_WRAP_T: 11,
      CLAMP_TO_EDGE: 12,
      TEXTURE_MIN_FILTER: 13,
      TEXTURE_MAG_FILTER: 14,
      LINEAR: 15,
      TEXTURE0: 16,
      TEXTURE1: 17,
      UNPACK_FLIP_Y_WEBGL: 18,
      RGBA: 19,
      UNSIGNED_BYTE: 20,
      TRIANGLE_STRIP: 21,
      createShader: () => ({}),
      shaderSource: () => {},
      compileShader: () => {},
      getShaderParameter: () => true,
      deleteShader: () => {},
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      deleteProgram: () => {},
      getParameter: () => 2048,
      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      getAttribLocation: () => 0,
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},
      createTexture: () => ({}),
      bindTexture: () => {},
      texParameteri: () => {},
      getUniformLocation: () => ({}),
      activeTexture: () => {},
      pixelStorei: () => {},
      texImage2D: (...args) => {
        if (args.length === 6) uploadedSources.push(args[5]);
      },
      viewport: () => {},
      useProgram: () => {},
      uniform1i: () => {},
      uniform1f: () => {},
      uniform2f: () => {},
      uniform3f: () => {},
      uniformMatrix3fv: () => {},
      drawArrays: () => { drawCalls += 1; },
      deleteTexture: () => {},
      deleteBuffer: () => {},
      isContextLost: () => false,
    };
  };

  const canvas = {
    width: 0,
    height: 0,
    getContext: (kind) => (kind === 'webgl' ? makeFakeGl() : null),
    addEventListener: (type, fn) => { listeners.set(type, fn); },
    removeEventListener: (type) => { listeners.delete(type); },
  };
  let downscaleCanvas = null;
  let restoredNotified = 0;
  const preview = new DarkroomPreview(canvas, {
    createCanvas: (w, h) => {
      downscaleCanvas = {
        width: w,
        height: h,
        getContext: () => ({
          imageSmoothingEnabled: true,
          imageSmoothingQuality: 'high',
          clearRect: () => {},
          drawImage: () => {},
        }),
      };
      return downscaleCanvas;
    },
    onContextRestored: () => { restoredNotified += 1; },
  });

  const hugePhoto = { naturalWidth: 6000, naturalHeight: 4000, src: 'huge.jpg' };
  const state = {
    crop: { sx: 0, sy: 0, sw: 6000, sh: 4000 },
    mirrored: false,
    flipY: false,
    rotate90: 0,
    straightenDeg: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
    lookId: 'natural',
    displayW: 640,
    displayH: 480,
  };
  preview.render(hugePhoto, state);
  assert.equal(uploadedSources.length, 1);
  assert.equal(uploadedSources[0], downscaleCanvas, 'oversized photo must be downscaled to maxTexSize canvas before texImage2D');
  assert.equal(downscaleCanvas.width, 2048);
  assert.equal(downscaleCanvas.height, 1365);
  assert.equal(drawCalls, 1);

  // Context lost prevents default and pauses rendering; context restored re-inits GL
  let prevented = false;
  listeners.get('webglcontextlost')({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  preview.render(hugePhoto, state);
  assert.equal(drawCalls, 1, 'render must skip GL draw while context is lost');

  listeners.get('webglcontextrestored')();
  assert.equal(initCount, 2, 'context restore should reinitialize WebGL program and textures');
  assert.equal(restoredNotified, 1);
  preview.render(hugePhoto, state);
  assert.equal(drawCalls, 2);

  preview.destroy();
  assert.equal(listeners.size, 0);
});

test('camera-pwa CameraApp transcodes JPEG to PNG on copyReviewPhoto, reframes selected roll photo, manages ScreenAwake/level teardown, and supports IME-safe Ctrl+Z', async () => {
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const hadWin = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const hadNav = Object.prototype.hasOwnProperty.call(globalThis, 'navigator');
  const hadClip = Object.prototype.hasOwnProperty.call(globalThis, 'ClipboardItem');
  const prevDoc = hadDoc ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;
  const prevWin = hadWin ? Object.getOwnPropertyDescriptor(globalThis, 'window') : null;
  const prevNav = hadNav ? Object.getOwnPropertyDescriptor(globalThis, 'navigator') : null;
  const prevClip = hadClip ? Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem') : null;

  const winListeners = new Map();
  let clipboardItems = null;
  let removedOrient = 0;

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: (t, fn) => {
        if (!winListeners.has(t)) winListeners.set(t, []);
        winListeners.get(t).push(fn);
      },
      removeEventListener: (t, fn) => {
        if (t === 'deviceorientation') removedOrient += 1;
        const list = winListeners.get(t);
        if (list) winListeners.set(t, list.filter((x) => x !== fn));
      },
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      hidden: false,
      getElementById: () => null,
      createElement: (tag) => {
        if (tag === 'canvas') {
          return {
            width: 0,
            height: 0,
            getContext: () => ({ drawImage: () => {} }),
            toBlob: (cb, mime) => cb(new Blob(['png-bytes'], { type: mime })),
          };
        }
        return makeStubEl();
      },
    },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        write: async (items) => { clipboardItems = items; },
      },
    },
  });
  Object.defineProperty(globalThis, 'ClipboardItem', {
    configurable: true,
    value: class FakeClipboardItem {
      constructor(map) { this.map = map; }
    },
  });

  try {
    const app = new CameraApp();
    // 1. copyReviewPhoto transcodes JPEG blob to image/png before ClipboardItem
    app._loadBlobImage = async () => ({ naturalWidth: 320, naturalHeight: 240 });
    app.reviewBlob = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
    await app.copyReviewPhoto();
    assert.ok(clipboardItems && clipboardItems.length === 1);
    assert.ok(clipboardItems[0].map['image/png'], 'ClipboardItem must receive image/png blob');
    assert.equal(clipboardItems[0].map['image/jpeg'], undefined);

    // 2. reencodeReview uses selected roll entry baseBlob, NOT activeSource
    let loadedBlob = null;
    const rollBase = new Blob(['selected-roll-image'], { type: 'image/jpeg' });
    app._loadBlobImage = async (b) => {
      loadedBlob = b;
      return { naturalWidth: 200, naturalHeight: 150 };
    };
    app.reviewEntry = { blob: rollBase, baseBlob: rollBase, lookId: 'brass', frameId: 'none', exif: null, caption: 'ROLL', frameNo: 2 };
    app.reviewBaseBlob = rollBase;
    app.reviewCrop = { sx: 0, sy: 0, sw: 200, sh: 150 };
    app.frameId = 'none';
    app.video = null;
    app.image = null;
    await app.reencodeReview();
    assert.equal(loadedBlob, rollBase, 'reencodeReview must encode selected roll photo rather than activeSource');

    // 3. ScreenAwake tracks live mode and releases on review / disconnect
    app.releaseReview();
    app.isRunning = true;
    app.fileUrl = null;
    app.sync();
    assert.equal(app.screenAwake.wanted, true, 'ScreenAwake should be wanted in live viewfinder');

    // 4. disconnect() tears down deviceorientation level listener and releases ScreenAwake
    app.levelActive = true;
    app._onOrient = () => {};
    app.disconnect();
    assert.equal(removedOrient, 1, 'disconnect() must remove deviceorientation listener');
    assert.equal(app.levelActive, false);
    assert.equal(app.screenAwake.wanted, false);

    // 5. Ctrl+Z undoes grade edits and IME events are ignored
    app.isRunning = true;
    app.reviewUrl = null;
    app._pushHistory();
    app.grade.contrast = 42;
    const keydowns = winListeners.get('keydown') || [];
    for (const fn of keydowns) {
      fn({ key: 'z', ctrlKey: true, isComposing: true, preventDefault: () => {} });
    }
    assert.equal(app.grade.contrast, 42, 'IME event must not trigger Ctrl+Z undo');
    for (const fn of keydowns) {
      fn({ key: 'z', ctrlKey: true, isComposing: false, preventDefault: () => {} });
    }
    assert.equal(app.grade.contrast, 0, 'Ctrl+Z should undo grade edit');

    app.destroy();
  } finally {
    if (hadDoc && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
    if (hadWin && prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete globalThis.window;
    if (hadNav && prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
    else delete globalThis.navigator;
    if (hadClip && prevClip) Object.defineProperty(globalThis, 'ClipboardItem', prevClip);
    else delete globalThis.ClipboardItem;
  }
});
