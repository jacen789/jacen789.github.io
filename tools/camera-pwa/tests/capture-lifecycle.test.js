import test from 'node:test';
import assert from 'node:assert/strict';

import { CameraApp } from '../js/app.js';

function createFakeEl() {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  return {
    dataset: {},
    style: { setProperty: () => {} },
    textContent: '',
    innerHTML: '',
    hidden: false,
    disabled: false,
    children: [],
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) ?? null,
    addEventListener: (t, fn) => {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const list = listeners.get(t);
      if (list) listeners.set(t, list.filter((x) => x !== fn));
    },
    dispatch: (t, ev) => {
      for (const fn of listeners.get(t) || []) fn(ev);
    },
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1600, bottom: 900, width: 1600, height: 900 }),
  };
}

test('CameraApp guards 0x0 takePhoto, leaked getUserMedia abort, and awaits video.play()', async () => {
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const hadNav = Object.prototype.hasOwnProperty.call(globalThis, 'navigator');
  const prevDoc = hadDoc ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;
  const prevNav = hadNav ? Object.getOwnPropertyDescriptor(globalThis, 'navigator') : null;

  const videoEl = createFakeEl();
  videoEl.videoWidth = 0;
  videoEl.videoHeight = 0;
  let playCalls = 0;
  videoEl.play = async () => { playCalls++; };
  const mainBtn = createFakeEl();
  const mirrorBtn = createFakeEl();
  let canvasCreated = 0;

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById: (id) => (id === 'video' ? videoEl : id === 'main-btn' ? mainBtn : id === 'mirror-btn' ? mirrorBtn : null),
      createElement: () => { canvasCreated++; return createFakeEl(); },
    },
  });

  let stoppedCount = 0;
  let resolveStream;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: () => new Promise((res) => { resolveStream = res; }),
      },
    },
  });

  try {
    const app = new CameraApp();
    app.isRunning = true;
    await app.takePhoto();
    assert.equal(canvasCreated, 0, '0x0 videoWidth should skip canvas creation');

    app.stopCamera();
    const startProm = app.startCamera();
    assert.equal(app.isStarting, true);
    app.stopCamera();
    resolveStream({ getTracks: () => [{ stop: () => { stoppedCount++; } }] });
    await startProm;
    assert.equal(stoppedCount, 1, 'aborted stream tracks should be stopped cleanly');
    assert.equal(app.isRunning, false);

    // Normal start resolves onloadedmetadata via awaited video.play()
    const startProm2 = app.startCamera();
    resolveStream({ getTracks: () => [{ stop: () => { stoppedCount++; } }] });
    await startProm2;
    await videoEl.onloadedmetadata();
    assert.equal(playCalls, 1);
    assert.equal(app.isRunning, true);
    assert.equal(mirrorBtn.disabled, false);
    assert.equal(mainBtn.textContent, '拍照');

    const blob = new Blob(['first photo'], { type: 'image/jpeg' });
    const meta = { width: 840, height: 560, format: { label: 'JPEG', ext: 'jpg' } };
    app._setReview(blob, { sw: 840, sh: 560 }, meta);
    assert.equal(stoppedCount, 2, 'review must switch the physical camera off');
    assert.equal(app.stream, null);
    assert.equal(videoEl.srcObject, null);
    assert.equal(app.reviewBlob, blob);
    app.stopCamera();
    assert.equal(stoppedCount, 2, 'closing a review must not stop the same stream twice');
    assert.equal(app.reviewUrl, null);
  } finally {
    if (hadDoc && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
    if (hadNav && prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
    else delete globalThis.navigator;
  }
});
