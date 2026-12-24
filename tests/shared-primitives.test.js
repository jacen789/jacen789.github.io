import test from 'node:test';
import assert from 'node:assert/strict';

import { Synth, pentatonicFreq, AUDIO_MUTE_KEY } from '../shared/synth.js';
import { hashSeed, hashCoords, createMulberry32 } from '../shared/rng.js';
import { closeDialogSmooth } from '../shared/dialog.js';
import {
  clamp, lerp, registerServiceWorker, downloadBlob, copyText, el, svgEl, shareContent,
  watchReducedMotion, openDialog, closeDialog, isOutsideDialog, bindDialogFallback,
} from '../shared/app-kit.js';
import { roundedRectPath } from '../shared/canvas-path.js';
import { readJson, writeJson } from '../shared/game-storage.js';

test('shared/synth Synth is Node-safe, tracks mute/throttle state, and computes rising pentatonic pitches', () => {
  const synth = new Synth({ gain: 0.4 });
  assert.equal(synth.isMuted(), false);
  assert.equal(synth.toggleMute(), true);
  assert.equal(synth.setMuted(false), false);
  // Safe no-ops without browser AudioContext
  synth.tone({ freq: 440, dur: 0.1 });
  synth.noise({ dur: 0.05 });
  synth.arp([440, 554, 659]);
  synth.dispose();

  assert.equal(synth.throttle('hit', 1000), true);
  assert.equal(synth.throttle('hit', 1000), false);

  const c4 = pentatonicFreq(0, 261.63);
  const c5 = pentatonicFreq(5, 261.63);
  assert.ok(Math.abs(c5 - c4 * 2) < 0.01, '5 pentatonic steps should equal one octave');
});

test('Deterministic FNV-1a hashing and Mulberry32 sequences', () => {
  assert.equal(hashSeed('alpha'), hashSeed('alpha'));
  assert.notEqual(hashSeed('alpha'), hashSeed('beta'));

  const r1 = createMulberry32('same-seed');
  const r2 = createMulberry32('same-seed');
  const seq1 = [r1(), r1(), r1(), r1()];
  const seq2 = [r2(), r2(), r2(), r2()];
  assert.deepEqual(seq1, seq2);
});

test('closeDialogSmooth has a synchronous fallback in Node', async () => {
  let closed = false;
  await closeDialogSmooth({
    open: true,
    close() { closed = true; },
  });
  assert.equal(closed, true);
});

test('shared/app-kit primitives work deterministically and safely in Node', async () => {
  assert.equal(clamp(-5, 0, 10), 0);
  assert.equal(clamp(42, 0, 10), 10);
  assert.equal(lerp(10, 20, 0.25), 12.5);
  registerServiceWorker();
  assert.equal(downloadBlob(null, 'a.txt'), false);
  assert.equal(await copyText('hi'), false);
  assert.equal(typeof el, 'function');
  const stopMotion = watchReducedMotion(() => {});
  assert.equal(typeof stopMotion, 'function');
  stopMotion();
  bindDialogFallback(null);

  const fakeDialog = { getBoundingClientRect: () => ({ top: 10, left: 10, width: 100, height: 100 }) };
  assert.equal(isOutsideDialog(fakeDialog, { target: fakeDialog, clientX: 5, clientY: 50 }), true);
  assert.equal(isOutsideDialog(fakeDialog, { target: fakeDialog, clientX: 50, clientY: 50 }), false);
  assert.equal(isOutsideDialog(fakeDialog, { target: {}, clientX: 5, clientY: 50 }), false);

  const h1 = hashCoords(12, -7, 3);
  assert.equal(h1, hashCoords(12, -7, 3));
  assert.ok(h1 >= 0 && h1 < 1);
  assert.equal(new Synth().ready('test', 50), false);
});

test('opening a dialog clears stale return values', () => {
  const mockDialog = {
    open: false,
    returnValue: 'stale',
    showModal() { this.open = true; },
    close(val) { this.open = false; if (val !== undefined) this.returnValue = val; },
  };
  openDialog(mockDialog);
  assert.equal(mockDialog.open, true);
  assert.equal(mockDialog.returnValue, '');
  closeDialog(mockDialog, 'ok');
  assert.equal(mockDialog.open, false);
  assert.equal(mockDialog.returnValue, 'ok');
});

test('shared/app-kit shareContent uses navigator.share, handles AbortError, and falls back to copyText', async () => {
  const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setNav = (val) => Object.defineProperty(globalThis, 'navigator', { value: val, configurable: true, writable: true });
  try {
    let sharedPayload = null;
    setNav({
      canShare: ({ files }) => Array.isArray(files) && files.length === 1,
      share: async (p) => { sharedPayload = p; },
    });
    const fakeFile = { name: 'photo.png' };
    assert.equal(await shareContent({ title: 'Photo', text: 'hello', url: 'https://example.org', files: [fakeFile] }), 'shared');
    assert.deepEqual(sharedPayload, { title: 'Photo', text: 'hello', url: 'https://example.org', files: [fakeFile] });

    setNav({
      share: async () => {
        const err = new Error('User cancelled');
        err.name = 'AbortError';
        throw err;
      },
    });
    assert.equal(await shareContent({ title: 'Score', text: '100' }), 'cancelled');

    let copied = '';
    setNav({
      clipboard: { writeText: async (txt) => { copied = txt; } },
    });
    assert.equal(await shareContent({ title: 'Link', url: 'https://example.org/#share=u.abc' }), 'copied');
    assert.equal(copied, 'https://example.org/#share=u.abc');

    setNav({});
    assert.equal(await shareContent({ title: 'NoFallback' }), 'unsupported');
  } finally {
    if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc);
    else delete globalThis.navigator;
  }
});

test('svgEl builds namespaced elements and storage helpers handle missing storage', () => {
  const origDoc = globalThis.document;
  try {
    globalThis.document = {
      createElementNS: (ns, tag) => ({
        ns,
        tag,
        attrs: {},
        children: [],
        textContent: '',
        setAttribute(k, v) { this.attrs[k] = v; },
        append(...items) { this.children.push(...items); },
      }),
    };
    const pathNode = svgEl('path', { d: 'M0 0 L10 10', stroke: '#fff', ignored: false });
    const icon = svgEl('svg', { viewBox: '0 0 24 24', className: 'icon' }, pathNode, 'label');
    assert.equal(icon.ns, 'http://www.w3.org/2000/svg');
    assert.equal(icon.attrs.class, 'icon');
    assert.equal(pathNode.attrs.ignored, undefined);
    assert.deepEqual(icon.children, [pathNode, 'label']);
  } finally {
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
  }

  // Test readJson / writeJson explicit storage injection
  const map = new Map();
  const mockStore = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
  assert.equal(writeJson('demo_k', { ok: 42 }, { storage: mockStore }), true);
  assert.deepEqual(readJson('demo_k', null, { storage: mockStore }), { ok: 42 });
  assert.equal(readJson('demo_k', 'fallback', { storage: null }), 'fallback');
  assert.equal(writeJson('demo_k', { ok: 1 }, { storage: null }), false);
});

test('style objects and roundedRectPath work in browsers without roundRect', () => {
  const origDoc = globalThis.document;
  try {
    const propsSet = new Map();
    globalThis.document = {
      createElement: (tag) => ({
        tag,
        className: '',
        dataset: {},
        style: { setProperty: (k, v) => propsSet.set(k, v) },
        setAttribute() {},
        append() {},
      }),
    };
    const node = el('div', { style: { width: '50%', '--accent': '#e2a84b', ignored: null }, dataset: { id: 7, skip: null } });
    assert.equal(node.style.width, '50%');
    assert.equal(propsSet.get('--accent'), '#e2a84b');
    assert.equal(node.dataset.id, '7');
    assert.equal('skip' in node.dataset, false);
  } finally {
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
  }

  // roundedRectPath fallback without ctx.roundRect
  const calls = [];
  const pathCtx = {
    beginPath() { calls.push('begin'); },
    moveTo() { calls.push('move'); },
    arcTo() { calls.push('arcTo'); },
    closePath() { calls.push('close'); },
  };
  roundedRectPath(pathCtx, 0, 0, 100, 50, 10);
  assert.deepEqual(calls, ['begin', 'move', 'arcTo', 'arcTo', 'arcTo', 'arcTo', 'close']);
});

test('Synth persists mute when enabled', () => {
  const store = new Map();
  const origLs = globalThis.localStorage;
  try {
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    const s1 = new Synth();
    assert.equal(s1.isMuted(), false);
    s1.setMuted(true);
    assert.equal(store.get(AUDIO_MUTE_KEY), '1');

    const s2 = new Synth();
    assert.equal(s2.isMuted(), true, 'new Synth should restore persisted mute state');

    const sNoPersist = new Synth({ persist: false });
    assert.equal(sNoPersist.isMuted(), false);
  } finally {
    if (origLs === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLs;
  }
});
