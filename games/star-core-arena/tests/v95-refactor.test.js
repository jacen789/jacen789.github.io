import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA_OBSTACLES,
  APP_VERSION,
  HERO_ROSTER,
  SKILL_TIMER_KEYS,
  TEAM_BLUE,
  TEAM_RED,
  getHeroMaxHp,
} from '../js/core/constants.js';
import { computeMatchScore } from '../js/core/match-score.js';
import {
  decodeInputBin,
  decodeStateBin,
  encodeInputBin,
  encodeStateBin,
  validWorld,
} from '../js/net/codec.js';
import { buildMatchSummary } from '../js/net/match-summary.js';
import { GuestSyncState, encodeWorldSnapshot } from '../js/net/sync.js';
import { SimulationWorld } from '../js/engine/world.js';
import { SoundEngine } from '../js/audio/sound-engine.js';
import { loadPlayerProfile, savePlayerProfile } from '../js/platform/profile-store.js';
import { LobbyView } from '../js/ui/lobby.js';
import { HudView } from '../js/ui/hud.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function createDomStub(ids = []) {
  const byId = new Map();
  const makeNode = (tagName = 'div') => {
    const classes = new Set();
    const attrs = new Map();
    const node = {
      tagName: String(tagName).toUpperCase(),
      className: '',
      dataset: {},
      style: { setProperty: () => {} },
      textContent: '',
      children: [],
      get firstChild() {
        return node.children[0] || null;
      },
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) || null,
      append: (...kids) => {
        for (const k of kids) {
          if (k) {
            k.remove = () => {
              const i = node.children.indexOf(k);
              if (i >= 0) node.children.splice(i, 1);
            };
            node.children.push(k);
          }
        }
      },
      appendChild: (k) => node.append(k),
      replaceChildren: (...kids) => {
        node.children = [];
        node.append(...kids);
      },
      remove: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    return node;
  };
  for (const id of ids) byId.set(id, makeNode('div'));
  return {
    byId,
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
    createElement: (tag) => makeNode(tag),
  };
}

test('v95 codec supports 17B/19B/21B attackAim inputs, two-range timers, and EXT_MAGIC metadata', () => {
  const pkt17 = encodeInputBin({ round: 1, epoch: 2, angle: 0.5, move: 1, phase: 0 });
  assert.equal(pkt17.byteLength, 17);
  const d17 = decodeInputBin(pkt17);
  assert.equal(d17.aim, undefined);
  assert.equal(d17.attackAim, undefined);

  const pkt21OnlyAttack = encodeInputBin({ round: 1, epoch: 2, angle: 0.5, move: 1, phase: 0, attack: true, attackAim: -1.25 });
  assert.equal(pkt21OnlyAttack.byteLength, 21);
  const d21a = decodeInputBin(pkt21OnlyAttack);
  assert.equal(d21a.aim, undefined);
  assert.ok(Math.abs((d21a.attackAim || 0) - -1.25) < 0.01);

  const pkt21Both = encodeInputBin({ round: 1, epoch: 2, angle: 0.5, move: 1, phase: 0, aim: 0.75, attackAim: 1.5 });
  assert.equal(pkt21Both.byteLength, 21);
  const d21b = decodeInputBin(pkt21Both);
  assert.ok(Math.abs((d21b.aim || 0) - 0.75) < 0.01);
  assert.ok(Math.abs((d21b.attackAim || 0) - 1.5) < 0.01);

  const timers = new Array(SKILL_TIMER_KEYS.length).fill(0);
  const blueIdx = SKILL_TIMER_KEYS.indexOf('blueBuffTimer');
  const overlordIdx = SKILL_TIMER_KEYS.indexOf('overlordBuffTimer');
  timers[blueIdx] = 35;
  timers[overlordIdx] = 68;

  const world = {
    h: { x: 400, y: 2200, a: 0, b: [380, 2200], t: timers, en: 100, tm: 0, rm: 4, cm: 2, k: 3, d: 1, len: 12 },
    r: { x: 2400, y: 600, a: 3, b: [2420, 600], t: 0, en: 100, tm: 1, rm: 1, cm: 1, k: 2, d: 0, len: 10 },
    en: [{ i: 2, s: 2, p: 0, x: 900, y: 1800, a: 1, b: [900, 1820], t: 0, tm: 0, hp: 90, k: 0, d: 0, len: 8, cm: 1 }],
    d: [],
    z: [],
    ar: new Array(60 * 4).fill(0).map((_, idx) => (idx % 4 === 3 ? (1 | (5 << 5)) : 1200)),
    stM: [2, 3, 1, 950, 1840],
    od: 1,
  };
  assert.equal(validWorld(world), true);

  const bin = encodeStateBin({
    wins: [0, 0],
    meta: { round: 1, tick: 120, simTime: 182000, inputEpoch: 1, phase: 'playing', paused: false, countdown: 0, events: [] },
    world,
  });
  const dec = decodeStateBin(bin);
  assert.ok(dec);
  assert.equal(dec.world.od, 1);
  assert.equal(dec.world.h.cm, 2);
  assert.equal(dec.world.r.cm, 1);
  assert.equal(dec.world.en[0].cm, 1);
  assert.equal(dec.world.h.t[blueIdx], 35);
  assert.equal(dec.world.h.t[overlordIdx], 68);
  assert.equal(dec.world.ar.length, 60 * 4);
  assert.deepEqual(dec.world.stM, [2, 3, 1, 950, 1840]);
});

test('v95 GuestSyncState propagates coreMod maxHp, Overdrive phase, turret heat, and obstacle-clamped prediction', () => {
  const hostWorld = new SimulationWorld();
  hostWorld.startSolo({ heroIdx: 1, team: TEAM_BLUE, coreMod: 1 });
  hostWorld.simTime = 185;
  hostWorld.overdrivePhaseActive = true;
  const hostSnake = hostWorld.getLocalSnake();
  const rival = hostWorld.snakes.find((s) => s !== hostSnake);
  rival.playerId = 1;
  rival.kind = 'remote';
  rival.coreMod = 1;
  hostWorld.barrageArrows.push({
    x: rival.x + 20,
    y: rival.y,
    angle: 0,
    owner: rival.id,
    ownerTeam: rival.team,
    style: 'arrow',
  });
  const blueTurret = hostWorld.structures.find((s) => s.kind === 'turret');
  blueTurret.targetHeatStacks = 3;
  blueTurret.lockedTargetId = rival.id;
  blueTurret.lockX = rival.x;
  blueTurret.lockY = rival.y;

  const snap = encodeWorldSnapshot(hostWorld, hostSnake, rival, 100);
  const bin = encodeStateBin({
    wins: [0, 0],
    meta: { round: 1, tick: 30, simTime: 185000, inputEpoch: 1, phase: 'playing', paused: false, countdown: 0, events: [] },
    world: snap,
  });
  const decoded = decodeStateBin(bin);

  const guestWorld = new SimulationWorld();
  guestWorld.startSolo({ heroIdx: rival.heroIdx, team: rival.team, coreMod: 1 });
  const sync = new GuestSyncState();
  sync.recordStateFrame(decoded.meta, decoded.world, 1000);
  const view = sync.interpolatedWorld(0.016, { paused: false, phase: 'playing' });
  const me = sync.applyWorldToSimulation(guestWorld, view, {
    localId: 1,
    dt: 0.016,
  });

  assert.equal(guestWorld.overdrivePhaseActive, true);
  assert.equal(me.coreMod, 1);
  assert.equal(me.maxHp, getHeroMaxHp(me.heroIdx, me.netLen, 1));
  assert.equal(guestWorld.barrageArrows.length, 1);
  assert.equal(guestWorld.barrageArrows[0].ownerTeam, rival.team);
  const guestTurret = guestWorld.structures.find((s) => s.id === blueTurret.id);
  assert.equal(guestTurret.targetHeatStacks, 3);

  const wall = ARENA_OBSTACLES[0];
  me.moveThrottle = 1;
  me.targetAngle = 0;
  sync.stepGuestPrediction(guestWorld, 0.05, wall.x, wall.y, 0, 20);
  const distToWallCenter = Math.hypot(me.x - wall.x, me.y - wall.y);
  assert.ok(distToWallCenter > 10, 'stepGuestPrediction must push predicted head outside capsule walls');
});

test('v95 SoundEngine never calls unlock() in non-gesture SFX play* methods and supports pause/resumeForHidden', () => {
  const sfx = new SoundEngine();
  let unlockCalls = 0;
  let suspendCalls = 0;
  let resumeCalls = 0;
  sfx.unlock = () => {
    unlockCalls++;
  };
  sfx.enabled = true;
  sfx.ctx = {
    state: 'suspended',
    currentTime: 1,
    suspend: () => {
      suspendCalls++;
      sfx.ctx.state = 'suspended';
      return Promise.resolve();
    },
    resume: () => {
      resumeCalls++;
      sfx.ctx.state = 'running';
      return Promise.resolve();
    },
  };

  sfx.playBoostStart();
  sfx.playEat(0);
  sfx.playExplosion(1);
  sfx.playArrow();
  sfx.playHit(true);
  sfx.playTurretLock();
  sfx.playVictory();
  assert.equal(unlockCalls, 0, 'non-gesture SFX methods must never trigger AudioContext.unlock()');

  sfx.ctx.state = 'running';
  sfx._bgmWanted = true;
  sfx._bgmGain = { gain: { value: 0.5, cancelScheduledValues: () => {}, setValueAtTime: () => {}, linearRampToValueAtTime: () => {} } };
  sfx._ensureGraph = () => {};
  sfx._bgmTimer = setInterval(() => {}, 1000);
  sfx.pauseForHidden();
  assert.equal(suspendCalls, 1);
  assert.equal(sfx._bgmTimer, null);
  sfx.resumeFromHidden();
  assert.equal(resumeCalls, 1);
  assert.ok(sfx._bgmTimer !== null);
  sfx.stopBGM();
});

test('v95 LobbyView._getHeroWallInfo distinguishes melee wall pierce vs ranged pierce', () => {
  const lobby = new LobbyView(null);
  const coral = HERO_ROSTER.find((h) => h.id === 'coral_pulse');
  const sniper = HERO_ROSTER.find((h) => h.id === 'violet_sniper');
  const decoy = HERO_ROSTER.find((h) => h.id === 'indigo_decoy');

  const coralInfo = lobby._getHeroWallInfo(coral);
  assert.ok(coralInfo.label.includes('隔墙近战'), `coral_pulse should display melee wall pierce, got ${coralInfo.label}`);
  assert.equal(lobby._getHeroWallInfo(sniper).label, '🎯 穿透弹道');
  assert.equal(lobby._getHeroWallInfo(decoy).label, '⚡ 穿墙弹 · 越墙');
});

test('v95 HudView clearKillFeed cancels active fade/remove timers cleanly without innerHTML', () => {
  const doc = createDomStub(['hud-kill-feed']);
  const hud = new HudView(doc);

  hud.pushKillFeed({ killerName: 'A', victimName: 'B', killerTeam: TEAM_BLUE, victimTeam: TEAM_RED });
  hud.pushKillFeed({ killerName: 'C', victimName: 'D', killerTeam: TEAM_RED, victimTeam: TEAM_BLUE });
  assert.equal(doc.byId.get('hud-kill-feed').children.length, 2);
  assert.equal(hud._killFeedTimers.size, 2);

  hud.clearKillFeed();
  assert.equal(doc.byId.get('hud-kill-feed').children.length, 0);
  assert.equal(hud._killFeedTimers.size, 0);
});

test('v95 computeMatchScore and profile-store produce consistent shared scoring and profile persistence', () => {
  const sample = { kills: 6, assists: 5, deaths: 2, damageDealt: 1100, healingDone: 520 };
  const expected = computeMatchScore(sample);
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: TEAM_BLUE, coreMod: 2 });
  const local = world.getLocalSnake();
  Object.assign(local, sample);
  const lb = world.getLeaderboardEntries();
  const selfLb = lb.find((e) => e.isSelf);
  assert.equal(selfLb.mvpScore, expected);

  const summaryWorld = {
    duelStats: {},
    getHumanSnake: (id) => (
      id === 0
        ? { ...sample, body: new Array(19), maxStreak: 3 }
        : { kills: 1, assists: 1, deaths: 5, damageDealt: 200, healingDone: 0, body: new Array(9), maxStreak: 0 }
    ),
  };
  const summary = buildMatchSummary({
    world: summaryWorld,
    players: [
      { id: 0, name: 'Host', color: 1, coreMod: 2, team: TEAM_BLUE },
      { id: 1, name: 'Guest', color: 4, coreMod: 0, team: TEAM_RED },
    ],
    match: { winnerTeam: TEAM_BLUE, simTime: 120 },
    playerName: (id) => (id === 0 ? 'Host' : 'Guest'),
  });
  assert.equal(summary.duration, 120);
  assert.equal(summary.mvpId, 0);
  assert.equal(summary.svpId, 1);
  assert.equal(summary.players[0].coreMod, 2);
  assert.equal(computeMatchScore(summary.players[0]), expected);

  const storage = createMemoryStorage();
  const saved = savePlayerProfile({ name: 'Commander\nAlpha', hero: 6, team: TEAM_RED, coreMod: 2 }, storage);
  assert.equal(saved.name, 'Commander Al');
  assert.equal(saved.heroIdx, 6);
  assert.equal(saved.team, TEAM_RED);
  assert.equal(saved.coreMod, 2);

  const loaded = loadPlayerProfile(storage);
  assert.deepEqual(loaded, saved);
  assert.equal(APP_VERSION, '95');
});
