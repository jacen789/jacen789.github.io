import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { CareerStore, CAREER_STORAGE_KEY } from '../js/platform/career.js';
import { readStorageItem, writeStorageItem } from '../js/platform/storage.js';
import { InputController } from '../js/ui/input.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function createFakeElement() {
  const listeners = new Map();
  const classes = new Set();
  return {
    dataset: {},
    style: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, force) => (force === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (force ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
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
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1600, bottom: 900, width: 1600, height: 900 }),
    querySelectorAll: () => [],
  };
}

test('storage helpers transparently migrate legacy keys to new keys', () => {
  const mem = createMemoryStorage({ prism_snake_prefs: '{"speedIdx":1}' });
  const val = readStorageItem('star_core_arena_prefs', 'prism_snake_prefs', mem);
  assert.equal(val, '{"speedIdx":1}');
  assert.equal(mem.dump().star_core_arena_prefs, '{"speedIdx":1}');

  assert.equal(writeStorageItem('star_core_arena_test', '42', mem), true);
  assert.equal(readStorageItem('star_core_arena_test', null, mem), '42');
});

test('CareerStore migrates legacy key, records matches, exports SC1-, and imports legacy PS1-', () => {
  const mem = createMemoryStorage({
    prism_snake_career_v1: JSON.stringify({ v: 1, matches: 2, wins: 1, totalKills: 12 }),
  });
  const store = new CareerStore(mem);
  assert.equal(store.data.matches, 2);
  assert.ok(mem.dump()[CAREER_STORAGE_KEY], 'legacy career data should migrate to new key');

  const rec = store.recordMatch({ heroIdx: 4, win: true, kills: 7, deaths: 1, assists: 3, maxCombo: 3, isMvp: true });
  assert.equal(store.data.matches, 3);
  assert.ok(rec.gainedExp > 0);

  const exported = store.exportCode();
  assert.ok(exported.startsWith('SC1-'), 'new export codes should use SC1- prefix');

  const store2 = new CareerStore(createMemoryStorage());
  assert.equal(store2.importCode(exported).ok, true);
  assert.equal(store2.data.matches, 3);

  const legacyCode = exported.replace(/^SC1-/, 'PS1-');
  const store3 = new CareerStore(createMemoryStorage());
  assert.equal(store3.importCode(legacyCode).ok, true);
  assert.equal(store3.data.totalKills, 19);
});

test('InputController handles hold-to-move, release-to-stop, mouse aim-attack, and skips idle DOM queries', () => {
  let state = 'playing';
  let qsaCalls = 0;
  const steerLog = [];
  const aimLog = [];
  let stopCount = 0;
  let tapCount = 0;

  const joyPad = createFakeElement();
  joyPad.querySelectorAll = () => {
    qsaCalls++;
    return [];
  };
  const canvas = createFakeElement();

  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevWindowDesc = hadWindow ? Object.getOwnPropertyDescriptor(globalThis, 'window') : null;
  const prevDocDesc = hadDocument ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;

  globalThis.window = createFakeElement();
  globalThis.document = createFakeElement();

  let ctrl = null;
  try {
    ctrl = new InputController({
      canvas,
      joyPad,
      getState: () => state,
      onSteerAngle: (ang, manual, throttle) => steerLog.push({ ang, manual, throttle }),
      onMoveStop: () => { stopCount++; },
      onAimAngle: (ang, manual) => aimLog.push({ ang, manual }),
      onAttackTap: () => { tapCount++; },
    });

    // Repeated idle applyHeldKeys should not query DOM
    for (let i = 0; i < 10; i++) ctrl.applyHeldKeys(false);
    assert.equal(qsaCalls, 0);

    // Simulate right-key hold -> release
    ctrl._keysHeld.right = true;
    ctrl.applyHeldKeys(true);
    assert.ok(steerLog.length >= 1);
    assert.equal(steerLog[steerLog.length - 1].throttle, 1);

    ctrl._keysHeld.right = false;
    ctrl.applyHeldKeys(false);
    assert.ok(stopCount >= 1);

    // Desktop left-click fires aim + basic attack without triggering movement
    const steerBeforeClick = steerLog.length;
    canvas.dispatch('pointerdown', {
      pointerType: 'mouse',
      button: 0,
      pointerId: 1,
      clientX: 1200,
      clientY: 450,
      preventDefault: () => {},
    });
    assert.equal(aimLog.length, 1);
    assert.equal(tapCount, 1);
    assert.equal(steerLog.length, steerBeforeClick);
  } finally {
    ctrl?.destroy();
    state = 'menu';
    if (hadWindow && prevWindowDesc) Object.defineProperty(globalThis, 'window', prevWindowDesc);
    else delete globalThis.window;
    if (hadDocument && prevDocDesc) Object.defineProperty(globalThis, 'document', prevDocDesc);
    else delete globalThis.document;
  }
});

test('every game ES module and camera-pwa ES module imports cleanly in Node without syntax or missing-import errors', async () => {
  const jsRoot = path.resolve('games/star-core-arena/js');
  const files = [path.resolve('camera-pwa/js/camera-app.js')];
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile() && ent.name.endsWith('.js')) files.push(p);
    }
  }
  walk(jsRoot);
  assert.ok(files.length >= 31);

  for (const file of files) {
    const mod = await import(pathToFileURL(file).href);
    assert.ok(mod, `module ${path.relative(process.cwd(), file)} should import cleanly`);
  }
});
