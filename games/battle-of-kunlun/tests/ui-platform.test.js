import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { CareerStore, CAREER_STORAGE_KEY } from '../js/platform/career.js';
import { readStorageItem, removeStorageItem, writeStorageItem } from '../js/platform/storage.js';
import { loadPlayerProfile, savePlayerProfile } from '../js/platform/profile-store.js';
import { InputController } from '../js/ui/input.js';
import { CORE_MODULES, HERO_ROSTER, ROLE_BASIC_ATTACK, getHeroKit, getHeroMaxHp } from '../js/core/constants.js';
import { handlingHint } from '../js/ui/hero-grid.js';
import { LobbyView } from '../js/ui/lobby.js';
import { BattleOfKunlunApp } from '../js/game-controller.js';

test('slow frames report the actual rate while long gaps cannot advance a whole fight', () => {
  const previous = globalThis.requestAnimationFrame;
  let next;
  const ticks = [];
  globalThis.requestAnimationFrame = callback => { next = callback; };
  try {
    const app = { fps: 60, _tick: dt => ticks.push(dt) };
    BattleOfKunlunApp.prototype._startLoop.call(app);
    for (let ms = 0; ms <= 1000; ms += 100) next(ms);
    assert.equal(app.fps, 10);
    next(8000);
    assert.equal(app.fps, 10);
    for (let ms = 8020; ms <= 9000; ms += 20) next(ms);
    assert.equal(app.fps, 50);
    assert.ok(ticks.every(t => t >= 0 && t <= .05));
    assert.equal(ticks[0], 0);
    assert.equal(ticks[1], .05);
    assert.equal(ticks.at(-1), .02);
  } finally {
    if (previous) globalThis.requestAnimationFrame = previous;
    else delete globalThis.requestAnimationFrame;
  }
});

test('every pilot and skill has a field tip paired with the selected skill’s actual statistics', () => {
  const names = HERO_ROSTER.flatMap(hero => [hero.attack, ...hero.skills].map(skill => skill.name));
  assert.equal(new Set(names).size, HERO_ROSTER.length * 4);
  const fields = new Map();
  const doc = {
    getElementById(id) {
      if (!id.startsWith('hero-spot-') && !id.startsWith('hero-kit-')) return null;
      if (!fields.has(id)) fields.set(id, {});
      return fields.get(id);
    },
  };
  const lobby = new LobbyView(doc);
  const text = id => doc.getElementById(id).textContent;
  for (const hero of HERO_ROSTER) {
    fields.clear();
    lobby.updateHeroSelection(hero.idx);
    assert.ok(text('hero-spot-title'));
    const profile = { ghost: [164, .45], coil: [207, .47], hunt: [124, .43] }[hero.skill];
    if (profile) {
      assert.ok(hero.attack.melee);
      assert.deepEqual([hero.attack.range, hero.attack.cd], profile);
    } else {
      assert.equal(hero.attack.cd, ROLE_BASIC_ATTACK[hero.role].cd);
      assert.equal(hero.attack.range, ROLE_BASIC_ATTACK[hero.role].range);
    }
    const kit = [hero.attack, ...getHeroKit(hero.idx)];
    for (const [index, skill] of kit.entries()) {
      lobby.setActiveSkillSlot(index ? index - 1 : 'aa');
      const id = 'hero-kit-' + ['aa', 'q', 'e', 'f'][index];
      assert.equal(text(id + '-name'), skill.name);
      assert.ok(text(id + '-desc')?.length > 10);
      assert.doesNotMatch(text(id + '-desc'), /px|CD|HP/);
      for (const [seal, core] of CORE_MODULES.entries()) {
        lobby.updateCoreModSelection(seal);
        const stats = text('hero-spot-stats');
        const interval = index ? Number((skill.cd * (core.cdrMult || 1)).toFixed(2)) : skill.cd;
        assert.ok(stats.includes(interval + ' 秒'), skill.name + ' ' + stats);
        assert.doesNotMatch(stats, /px|undefined|NaN|HP/);
        if (skill.stoneReach) assert.ok(stats.includes('借石 ' + skill.stoneReach));
        if (!index && !skill.coiledRange) assert.ok(stats.includes((skill.melee ? '攻击距离 ' : '射程 ') + skill.range));
        if (skill.coiledRange) assert.ok(stats.includes('盘尾 ' + skill.coiledRange));
        assert.ok(text('hero-spot-hp').startsWith('生命 ' + getHeroMaxHp(hero.idx, 5, seal)));
      }
      assert.equal(text('hero-spot-details'), index ? skill.summary : skill.desc);
      assert.equal(fields.get('hero-spot-ult').hidden, index !== 3);
      if (index === 3) {
        assert.ok(text('hero-spot-counter').includes(skill.counter));
        for (let tier = 2; tier <= 5; tier++) {
          assert.ok(text('hero-spot-ms-' + tier).includes(skill.milestones[tier]));
        }
      }
    }
  }
});

test('a blocked storage getter never prevents boot, first selection or a career in memory', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new DOMException('Access denied', 'SecurityError'); },
  });
  try {
    assert.equal(readStorageItem('blocked'), null);
    assert.equal(writeStorageItem('blocked', 'value'), false);
    assert.equal(removeStorageItem('blocked'), false);
    assert.equal(loadPlayerProfile().heroIdx, null);
    assert.equal(savePlayerProfile({ hero: 1 }).heroIdx, 1);
    assert.equal(new CareerStore().data.matches, 0);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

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

test('storage helpers read and write the current key', () => {
  const mem = createMemoryStorage();
  assert.equal(writeStorageItem('battle_of_kunlun_test', '42', mem), true);
  assert.equal(readStorageItem('battle_of_kunlun_test', mem), '42');
});

test('each selectable beast has a first-exchange difficulty independent of its mastery', () => {
  const hints = HERO_ROSTER.map(hero => handlingHint(hero.skill));
  assert.equal(new Set(hints.map(h => h.tip)).size, HERO_ROSTER.length);
  assert.deepEqual([...new Set(hints.map(h => h.label))].sort(), ['上手易', '上手适中', '上手难'].sort());
});

test('CareerStore persists match progress', () => {
  const mem = createMemoryStorage({
    [CAREER_STORAGE_KEY]: JSON.stringify({ v: 1, matches: 2, wins: 1, totalKills: 12 }),
  });
  const store = new CareerStore(mem);
  assert.equal(store.data.matches, 2);
  assert.deepEqual(store.data.recentMatches, []);

  const rec = store.recordMatch({ heroIdx: 4, win: true, kills: 7, deaths: 1, assists: 3, maxCombo: 3, isMvp: true });
  assert.equal(store.data.matches, 3);
  assert.ok(rec.gainedExp > 0);

  assert.equal(new CareerStore(mem).data.totalKills, 19);
});

test('career keeps older totals separate and grants expert victory only to an pilot who never used AI takeover', () => {
  const mem = createMemoryStorage({
    [CAREER_STORAGE_KEY]: JSON.stringify({ v: 1, matches: 5, wins: 3 }),
  });
  const store = new CareerStore(mem);
  assert.equal(store.getSummary().soloLevels.standard.matches, 0);
  for (const opts of [{ usedAI: true }, { isMultiplayer: true }, { difficulty: 'casual' }, { win: false }]) {
    const rec = store.recordMatch({ difficulty: 'expert', win: true, ...opts });
    assert.ok(!rec.newlyUnlocked.some(ach => ach.id === 'expert_win'));
  }
  for (const first of [true, false]) {
    const rec = store.recordMatch({ difficulty: 'expert', win: true });
    assert.equal(rec.newlyUnlocked.some(a => a.id === 'expert_win'), first);
  }
  const summary = new CareerStore(mem).getSummary();
  assert.equal(summary.matches, 11);
  assert.equal(summary.wins, 8);
  assert.deepEqual(summary.soloLevels.expert, { matches: 3, wins: 2 });
  assert.deepEqual(summary.soloLevels.casual, { matches: 1, wins: 1 });
  assert.deepEqual(summary.soloLevels.standard, { matches: 0, wins: 0 });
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

test('arena simulation and data modules import cleanly in Node', async () => {
  const jsRoot = fileURLToPath(new URL('../js/', import.meta.url));
  const files = [];
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile() && ent.name.endsWith('.js')) files.push(p);
    }
  }
  for (const dir of ['core', 'engine']) walk(path.join(jsRoot, dir));
  assert.ok(files.length);

  for (const file of files) {
    const mod = await import(pathToFileURL(file).href);
    assert.ok(mod, `module ${path.relative(process.cwd(), file)} should import cleanly`);
  }
});
