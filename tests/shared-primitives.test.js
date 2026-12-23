import test from 'node:test';
import assert from 'node:assert/strict';

import { Synth, pentatonicFreq, AUDIO_MUTE_KEY } from '../shared/synth.js';
import { hashSeed, hashCoords, createMulberry32, createRngToolkit, formatUtcDateKey, formatLocalDateKey } from '../shared/rng.js';
import { JuiceBox, damp } from '../shared/juice.js';
import { runViewTransition } from '../shared/view-transition.js';
import { celebrate } from '../shared/celebrate.js';
import { readJpegExifRaw } from '../shared/exif.js';
import { closeDialogSmooth } from '../shared/dialog.js';
import {
  clamp, lerp, prefersReducedMotion, watchReducedMotion, registerServiceWorker,
  downloadBlob, downloadText, copyText, formatBytes, formatClock, createToast, resizeCanvasDpr,
  el, svgEl, bindIds, bindTablist, bindRadioGroup, openDialog, closeDialog, createStateMachine, createOverlayController,
  watchAutoHideBar, bindDialogFallback, bindDialogFallbacks, isImeEvent, isOutsideDialog,
  compressToUrlToken, decompressFromUrlToken, shareContent, handoffSend, handoffReceive, readImageHandoff,
  bindGlobalDropAndPaste, consumeLaunchFiles,
} from '../shared/app-kit.js';
import { roundedRectPath } from '../shared/canvas-path.js';
import { readJson, writeJson } from '../shared/game-storage.js';
import { createCanvasGame, bindMuteToggle, bindTouchPads } from '../shared/game-shell.js';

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

test('shared/rng provides deterministic FNV-1a hashing, Mulberry32 sequences, toolkit state save/restore, and date keys', () => {
  assert.equal(hashSeed('alpha'), hashSeed('alpha'));
  assert.notEqual(hashSeed('alpha'), hashSeed('beta'));

  const r1 = createMulberry32('same-seed');
  const r2 = createMulberry32('same-seed');
  const seq1 = [r1(), r1(), r1(), r1()];
  const seq2 = [r2(), r2(), r2(), r2()];
  assert.deepEqual(seq1, seq2);

  const tk = createRngToolkit(42);
  const snap = tk.getState();
  const a = tk.next();
  const b = tk.int(1, 6);
  tk.setState(snap);
  assert.equal(tk.next(), a);
  assert.equal(tk.int(1, 6), b);
  assert.deepEqual(tk.shuffle([1, 2, 3, 4]).sort((x, y) => x - y), [1, 2, 3, 4]);

  const fixed = new Date(Date.UTC(2026, 6, 4, 12, 0, 0));
  assert.equal(formatUtcDateKey(fixed), '2026-07-04');
  assert.match(formatLocalDateKey(fixed), /^\d{4}-\d{2}-\d{2}$/);
});

test('shared/juice JuiceBox handles hitstop, trauma shake decay, bursts, rings, and damping', () => {
  const juice = new JuiceBox({ maxParticles: 20 });
  juice.hitstop(0.05);
  assert.equal(juice.step(0.03), 0, 'hitstop should freeze simulation dt');
  assert.ok(juice.step(0.03) > 0, 'step resumes after hitstop expires');

  juice.shake(0.5, 12);
  juice.burst(100, 100, { count: 8, life: 0.2 });
  juice.ring(100, 100, { maxRadius: 48, life: 0.2 });
  juice.floatText(100, 90, '+100');
  juice.flash('#fde047', 0.2);

  assert.equal(juice.particles.length, 8);
  assert.equal(juice.rings.length, 1);
  assert.equal(juice.texts.length, 1);

  for (let i = 0; i < 20; i += 1) juice.step(0.05);
  assert.equal(juice.particles.length, 0);
  assert.equal(juice.rings.length, 0);
  assert.equal(juice.texts.length, 0);
  assert.equal(juice.trauma, 0);

  const mid = damp(0, 100, 10, 0.1);
  assert.ok(mid > 50 && mid < 100);
});

test('shared/view-transition, shared/celebrate, shared/exif, and closeDialogSmooth behave safely in Node', async () => {
  let ran = 0;
  runViewTransition(() => { ran += 1; });
  assert.equal(ran, 1);

  celebrate('win');
  assert.equal(readJpegExifRaw(new Uint8Array([0, 1, 2, 3])), null);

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
  assert.equal(prefersReducedMotion(), false);
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(1024 * 1024 * 2.5), '2.5 MB');
  registerServiceWorker();
  assert.equal(downloadBlob(null, 'a.txt'), false);
  assert.equal(downloadText('hi', 'a.txt'), false);
  assert.equal(await copyText('hi'), false);
  const toast = createToast(null);
  toast('ok');
  const fakeCanvas = { width: 0, height: 0 };
  const sized = resizeCanvasDpr(fakeCanvas, 320, 180);
  assert.deepEqual(sized, { width: 320, height: 180, dpr: 1 });
  assert.equal(fakeCanvas.width, 320);
  assert.equal(fakeCanvas.height, 180);

  assert.equal(typeof el, 'function');
  assert.equal(typeof bindTablist([], () => {}), 'function');
  const stopMotion = watchReducedMotion(() => {});
  assert.equal(typeof stopMotion, 'function');
  stopMotion();
  bindDialogFallback(null);
  bindDialogFallbacks(null);

  assert.equal(isImeEvent({ isComposing: true }), true);
  assert.equal(isImeEvent({ keyCode: 229 }), true);
  assert.equal(isImeEvent({ key: 'Enter', isComposing: false, keyCode: 13 }), false);

  const fakeDialog = { getBoundingClientRect: () => ({ top: 10, left: 10, width: 100, height: 100 }) };
  assert.equal(isOutsideDialog(fakeDialog, { target: fakeDialog, clientX: 5, clientY: 50 }), true);
  assert.equal(isOutsideDialog(fakeDialog, { target: fakeDialog, clientX: 50, clientY: 50 }), false);
  assert.equal(isOutsideDialog(fakeDialog, { target: {}, clientX: 5, clientY: 50 }), false);

  const h1 = hashCoords(12, -7, 3);
  assert.equal(h1, hashCoords(12, -7, 3));
  assert.ok(h1 >= 0 && h1 < 1);
  assert.equal(new Synth().ready('test', 50), false);

  const hiddenTarget = { hidden: true, textContent: '', dataset: {} };
  const showHiddenToast = createToast(hiddenTarget, 10, 'hidden');
  showHiddenToast('saved', 50, 'ok');
  assert.equal(hiddenTarget.hidden, false);
  assert.equal(hiddenTarget.textContent, 'saved');
  assert.equal(hiddenTarget.dataset.tone, 'ok');

  const shell = createCanvasGame({ canvas: fakeCanvas, onFrame: () => {}, registerSw: false });
  shell.syncAwake();
  shell.resetClock();
  shell.destroy();
  bindMuteToggle(null, null);
  bindTouchPads([], () => {});
});

test('shared/app-kit state machine, overlay mutex, dialog helpers, and formatters enforce invariants', () => {
  assert.equal(formatBytes(251904, 'adaptive'), '246 KB');
  assert.equal(formatBytes(1_929_379, 'adaptive'), '1.84 MB');
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(125.9), '02:05');
  assert.equal(formatClock(-5), '00:00');

  const log = [];
  const fsm = createStateMachine('lobby', {
    lobby: ['playing'],
    playing: ['paused', 'finished'],
    paused: ['playing', 'lobby'],
    finished: ['lobby'],
  }, (next, prev, payload) => log.push([prev, next, payload]));

  assert.equal(fsm.state, 'lobby');
  assert.equal(fsm.is('lobby'), true);
  assert.equal(fsm.can('finished'), false);
  assert.equal(fsm.transition('finished'), false);
  assert.equal(fsm.state, 'lobby');
  assert.equal(fsm.transition('playing', { id: 1 }), true);
  assert.equal(fsm.transition('paused'), true);
  assert.equal(fsm.transition('finished'), false);
  assert.equal(fsm.transition('playing'), true);
  assert.equal(fsm.transition('finished'), true);
  assert.deepEqual(log, [
    ['lobby', 'playing', { id: 1 }],
    ['playing', 'paused', undefined],
    ['paused', 'playing', undefined],
    ['playing', 'finished', undefined],
  ]);
  fsm.reset('lobby');
  assert.equal(fsm.state, 'lobby');

  const a = { hidden: true };
  const b = { hidden: true };
  const overlays = createOverlayController({ a, b });
  assert.equal(overlays.isOpen(), false);
  overlays.open('a');
  assert.equal(overlays.active, 'a');
  assert.equal(a.hidden, false);
  assert.equal(b.hidden, true);
  overlays.open('b');
  assert.equal(a.hidden, true);
  assert.equal(b.hidden, false);
  overlays.close('a');
  assert.equal(overlays.active, 'b');
  overlays.closeAll();
  assert.equal(overlays.active, null);
  assert.equal(a.hidden, true);
  assert.equal(b.hidden, true);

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

  const stopBar = watchAutoHideBar(null);
  assert.equal(typeof stopBar, 'function');
  stopBar();
});

test('shared/app-kit compressToUrlToken / decompressFromUrlToken round-trips ASCII, Chinese, JSON, and rejects corrupt tokens', async () => {
  const payload = {
    title: '季度营收趋势 · 零后端分享',
    mode: 'deck',
    content: '# 离线分享演播\n\n'.repeat(30) + '测试数据：128, 256, 512',
  };
  const token = await compressToUrlToken(payload);
  assert.ok(token.startsWith('z.'), `long repetitive payload should use deflate-raw (z.), got ${token.slice(0, 6)}`);
  const rawLen = Buffer.byteLength(JSON.stringify(payload), 'utf8');
  assert.ok(token.length < rawLen, 'compressed URL token should be smaller than raw JSON');
  assert.deepEqual(JSON.parse(await decompressFromUrlToken(token)), payload);

  const tiny = await compressToUrlToken('ok');
  assert.equal(await decompressFromUrlToken(tiny), 'ok');

  assert.equal(await decompressFromUrlToken(''), null);
  assert.equal(await decompressFromUrlToken('x.abc'), null);
  assert.equal(await decompressFromUrlToken('z.!!!not-valid-base64!!!'), null);
  assert.equal(await decompressFromUrlToken(null), null);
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

test('shared/app-kit handoffSend / handoffReceive delivers one-shot local payloads and expires stale ones', async () => {
  const origStorage = globalThis.sessionStorage;
  try {
    const store = new Map();
    globalThis.sessionStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    };

    assert.equal(handoffSend('text-forge', { source: 'portal', data: 'a,b\n1,2' }), true);
    const first = handoffReceive('text-forge');
    assert.equal(first?.source, 'portal');
    assert.equal(first?.data, 'a,b\n1,2');
    assert.equal(handoffReceive('text-forge'), null, 'handoff payload must be consumed once');

    for (const at of [undefined, null, 'invalid', Date.now() + 60_000]) {
      store.set('jacen789_handoff_v1:pdf-forge', JSON.stringify({ at }));
      assert.equal(handoffReceive('pdf-forge'), null);
    }
    handoffSend('pixel-lab', { dataUrl: 'https://invalid.example/photo.png' });
    await assert.rejects(readImageHandoff('pixel-lab'), /本机图片/);
    assert.equal(await readImageHandoff('pixel-lab'), null);
    handoffSend('pdf-forge', { dataUrl: 'data:image/png;base64,iVBORw==', name: '山.png' });
    const image = await readImageHandoff('pdf-forge');
    assert.equal(image.name, '山.png');
    assert.equal(image.type, 'image/png');
    assert.deepEqual([...new Uint8Array(await image.arrayBuffer())], [137, 80, 78, 71]);
    assert.equal(await readImageHandoff('pdf-forge'), null);

    store.set('jacen789_handoff_v1:pdf-forge', JSON.stringify({ content: 'stale', at: Date.now() - 600000 }));
    assert.equal(handoffReceive('pdf-forge', 1000), null, 'expired handoff payload must be rejected');

    globalThis.sessionStorage = {
      getItem() { throw new Error('SecurityError'); },
      setItem() { throw new Error('SecurityError'); },
      removeItem() { throw new Error('SecurityError'); },
    };
    assert.equal(handoffSend('text-forge', { data: 'x' }), false);
    assert.equal(handoffReceive('text-forge'), null);
  } finally {
    if (origStorage === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = origStorage;
  }
});

test('shared/app-kit bindGlobalDropAndPaste and consumeLaunchFiles handle drop, paste, editable guard, and launchQueue', async () => {
  const listeners = new Map();
  const fakeTarget = {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
  };
  const dropped = [];
  const pasted = [];
  const dispose = bindGlobalDropAndPaste({
    target: fakeTarget,
    onFiles: (files) => dropped.push(...files),
    onText: (txt) => pasted.push(txt),
  });

  let prevented = false;
  listeners.get('dragover')({ dataTransfer: { types: ['Files'] }, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);

  listeners.get('drop')({ dataTransfer: { files: [{ name: 'data.csv' }] }, preventDefault: () => {} });
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].name, 'data.csv');

  // Paste inside TEXTAREA must be ignored
  listeners.get('paste')({
    target: { tagName: 'TEXTAREA' },
    clipboardData: { files: [], getData: () => 'ignored' },
    preventDefault: () => assert.fail('must not intercept paste in editable element'),
  });
  assert.equal(pasted.length, 0);

  // Paste outside editable targets should invoke onText
  listeners.get('paste')({
    target: { tagName: 'BODY' },
    clipboardData: { files: [], getData: () => 'month,val\n1,10' },
    preventDefault: () => {},
  });
  assert.deepEqual(pasted, ['month,val\n1,10']);

  dispose();
  assert.equal(listeners.size, 0);

  // Test consumeLaunchFiles with mock window.launchQueue
  const origWindow = globalThis.window;
  try {
    let consumer = null;
    globalThis.window = { launchQueue: { setConsumer: (fn) => { consumer = fn; } } };
    let launched = [];
    consumeLaunchFiles((files) => { launched = files; });
    assert.equal(typeof consumer, 'function');
    await consumer({
      files: [
        { getFile: async () => ({ name: 'ok.md' }) },
        { getFile: async () => { throw new Error('unreadable'); } },
      ],
    });
    assert.deepEqual(launched, [{ name: 'ok.md' }]);
  } finally {
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
  }
});

test('shared/app-kit svgEl, bindTablist ARIA keyboard navigation, and shared/game-storage readJson/writeJson storage injection work cleanly', () => {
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

  // Test bindTablist ArrowRight / ArrowLeft / Home / End focus & aria-selected invariants
  const makeTab = (id) => {
    const handlers = new Map();
    return {
      id,
      attrs: {},
      tabIndex: -1,
      focused: false,
      setAttribute(k, v) { this.attrs[k] = v; },
      focus() { this.focused = true; },
      addEventListener(type, fn) { handlers.set(type, fn); },
      fire(type, e) { handlers.get(type)?.(e); },
    };
  };
  const tabs = [makeTab('a'), makeTab('b'), makeTab('c')];
  const selected = [];
  bindTablist(tabs, (tab) => selected.push(tab.id));
  tabs[0].fire('keydown', { key: 'ArrowRight', preventDefault() {} });
  assert.equal(tabs[1].attrs['aria-selected'], 'true');
  assert.equal(tabs[1].tabIndex, 0);
  assert.equal(tabs[1].focused, true);
  tabs[1].fire('keydown', { key: 'End', preventDefault() {} });
  assert.equal(tabs[2].attrs['aria-selected'], 'true');
  tabs[2].fire('keydown', { key: 'Home', preventDefault() {} });
  assert.equal(tabs[0].attrs['aria-selected'], 'true');
  tabs[0].fire('keydown', { key: 'ArrowLeft', preventDefault() {} });
  assert.equal(tabs[2].attrs['aria-selected'], 'true');
  assert.deepEqual(selected, ['b', 'c', 'a', 'c']);
  tabs[2].hidden = true;
  tabs[0].fire('keydown', { key: 'End', preventDefault() {} });
  assert.equal(tabs[1].tabIndex, 0);
  tabs[1].fire('keydown', { key: 'ArrowRight', preventDefault() {} });
  assert.equal(tabs[0].tabIndex, 0);
  assert.deepEqual(selected.slice(-2), ['b', 'a']);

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

test('shared/app-kit bindIds & el style objects, JuiceBox delayed stroked floatText, and roundedRectPath work cleanly', () => {
  const fakeRoot = { getElementById: (id) => ({ id }) };
  const extraNode = { tag: 'EXTRA' };
  const bound = bindIds('ui-', 'panel infoDialog hpBar', { custom: 'other-id', raw: extraNode }, fakeRoot);
  assert.deepEqual(bound, {
    panel: { id: 'ui-panel' },
    infoDialog: { id: 'ui-info-dialog' },
    hpBar: { id: 'ui-hp-bar' },
    custom: { id: 'other-id' },
    raw: extraNode,
  });
  assert.deepEqual(bindIds('x-', 'a b', null, null), {});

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

  // JuiceBox delayed + stroked floatText
  const juice = new JuiceBox();
  juice.floatText(10, 20, '+1 撞击', { delay: 0.08, life: 0.5, stroke: true });
  let strokes = 0;
  let fills = 0;
  const mockCtx = {
    save() {}, restore() {},
    strokeText() { strokes += 1; },
    fillText() { fills += 1; },
  };
  juice.render(mockCtx);
  assert.equal(strokes, 0, 'delayed text should not render before delay expires');
  juice.step(0.05);
  juice.render(mockCtx);
  assert.equal(strokes, 0);
  juice.step(0.05);
  juice.render(mockCtx);
  assert.equal(strokes, 1, 'stroked text should strokeText once delay expires');
  assert.equal(fills, 1);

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

test('shared primitives persist Synth mute, sync mute toggle, cap URL decompression, and support clipboardData.items & radiogroup', async () => {
  // 1. Synth site-wide mute persistence & bindMuteToggle initial state sync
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

    const attrs = new Map();
    let clickFn = null;
    const mockBtn = {
      textContent: '🔊',
      title: '',
      setAttribute: (k, v) => attrs.set(k, v),
      addEventListener: (ev, fn) => { if (ev === 'click') clickFn = fn; },
    };
    const syncMute = bindMuteToggle(mockBtn, s2);
    assert.equal(mockBtn.textContent, '🔇', 'bindMuteToggle should sync muted icon immediately');
    assert.equal(attrs.get('aria-pressed'), 'true');
    assert.equal(attrs.get('aria-label'), '开启音效');
    clickFn();
    assert.equal(s2.isMuted(), false);
    assert.equal(mockBtn.textContent, '🔊');
    assert.equal(attrs.get('aria-pressed'), 'false');
    s2.setMuted(true);
    syncMute();
    assert.equal(mockBtn.textContent, '🔇');

    const sNoPersist = new Synth({ persist: false });
    assert.equal(sNoPersist.isMuted(), false);
  } finally {
    if (origLs === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLs;
  }

  // 2. decompressFromUrlToken enforces maxBytes against oversized payloads
  const big = 'A'.repeat(4096);
  const bigToken = await compressToUrlToken(big);
  assert.equal(await decompressFromUrlToken(bigToken, 1024), null, 'oversized inflated payload should be rejected');
  assert.equal(await decompressFromUrlToken(bigToken, 8192), big);

  // 3. bindGlobalDropAndPaste falls back to clipboardData.items for image pastes
  const listeners = new Map();
  let receivedFiles = null;
  const mockTarget = {
    addEventListener: (ev, fn) => listeners.set(ev, fn),
    removeEventListener: (ev) => listeners.delete(ev),
  };
  const stopDrop = bindGlobalDropAndPaste({
    target: mockTarget,
    onFiles: (files) => { receivedFiles = files; },
  });
  const fakeFile = { name: 'paste.png', type: 'image/png' };
  let prevented = false;
  listeners.get('paste')({
    target: { tagName: 'BODY', isContentEditable: false },
    clipboardData: {
      files: [],
      items: [{ kind: 'file', getAsFile: () => fakeFile }],
      getData: () => '',
    },
    preventDefault: () => { prevented = true; },
  });
  assert.equal(prevented, true);
  assert.deepEqual(receivedFiles, [fakeFile]);
  stopDrop();

  // 4. bindRadioGroup supports ArrowRight/Home/End and ignores IME
  let groupHandler = null;
  const makeRadio = (id, checked) => {
    const a = new Map([['aria-checked', String(checked)]]);
    return {
      id,
      tabIndex: 0,
      disabled: false,
      hidden: false,
      focused: false,
      clicked: 0,
      getAttribute: (k) => a.get(k),
      closest() { return this; },
      focus() { this.focused = true; },
      click() { this.clicked += 1; },
    };
  };
  const radios = [makeRadio('r0', true), makeRadio('r1', false), makeRadio('r2', false)];
  const container = {
    querySelectorAll: () => radios,
    addEventListener: (ev, fn) => { if (ev === 'keydown') groupHandler = fn; },
    removeEventListener: () => {},
  };
  const selected = [];
  const stopGroup = bindRadioGroup(container, (el) => selected.push(el.id));
  assert.deepEqual(radios.map((r) => r.tabIndex), [0, -1, -1]);
  groupHandler({ key: 'ArrowRight', isComposing: true, target: radios[0], preventDefault() {} });
  assert.deepEqual(selected, []);
  groupHandler({ key: 'ArrowRight', isComposing: false, target: radios[0], preventDefault() {} });
  assert.deepEqual(selected, ['r1']);
  assert.equal(radios[1].focused, true);
  assert.deepEqual(radios.map((r) => r.tabIndex), [-1, 0, -1]);
  groupHandler({ key: 'End', isComposing: false, target: radios[1], preventDefault() {} });
  assert.deepEqual(selected, ['r1', 'r2']);
  stopGroup();
});

