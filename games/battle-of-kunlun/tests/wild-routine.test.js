import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER } from '../js/core/constants.js';
import { alertRadius } from '../js/core/wild-strike.js';
import { validHabit } from '../js/core/wild-habits.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { visitSite } from '../js/engine/roaming.js';
import { watchTerritory } from '../js/engine/wild-hunt.js';
import { damageNeutral } from '../js/engine/neutrals.js';
import { stepRoutine } from '../js/engine/wild-routine.js';
import { SimulationWorld } from '../js/engine/world.js';
import { encodeWorldSnapshot, GuestSyncState, prepareBroadcastContext } from '../js/net/sync.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';

function trip(key, site, hour, team = 0) {
  const heroIdx = HERO_ROSTER.find(h => h.skill === key).idx;
  const w = createPracticeWorld({ scene: 'roam', heroIdx, team, coreMod: 0 });
  if (site) visitSite(w, site);
  Object.assign(w.practice.roam, { hour, hold: true });
  const pilot = w.getLocalMech();
  const closest = kind => w.neutrals.filter(n => n.kind === kind)
    .sort((a, b) => Math.hypot(a.x - pilot.x, a.y - pilot.y) - Math.hypot(b.x - pilot.x, b.y - pilot.y))[0];
  const go = n => { for (let i = 0; i < n; ++i) w.advanceFrame(1 / 60); };
  go(25);
  return { w, pilot, closest, go };
}

test('the shadow can divert foraging walkers, never the birds of Qingqiu, young, sleeping or feeding animals', () => {
  for (const team of [0, 1]) {
    for (const [site, hour, kind, activity] of [
      ['grove', 74, 'red_buff', 'listen'], ['grove', 4, 'red_buff', 'sleep'],
      ['grove', 46, 'red_buff', 'shelter'], ['jade', 4, 'blue_buff', 'seek'],
    ]) {
      const { w, closest, go } = trip('decoy', site, hour, team);
      const parent = closest(kind);
      assert.ok(castPracticeSkill(w, 2));
      go(21);
      assert.equal(parent.habit, activity);
      assert.equal(parent.aggroTargetId, null);
      assert.ok(!w.neutrals.some(n => (n.parentId || n.isBoss) && n.habit === 'listen'));
      if (activity !== 'listen') continue;
      const before = { x: parent.x, y: parent.y };
      go(31);
      assert.ok(Math.hypot(parent.x - before.x, parent.y - before.y) > 12);
      assert.ok(Math.hypot(parent.x - parent.homeX, parent.y - parent.homeY) < 100);
      w.decoys.length = 0;
      go(1);
      assert.equal(parent.habit, 'seek');
    }
    const { w, closest, go } = trip('decoy', 'grove', 78, team);
    const feeding = closest('red_buff');
    go(126);
    assert.equal(feeding.habit, 'eat');
    assert.ok(castPracticeSkill(w, 2));
    go(16);
    assert.equal(feeding.habit, 'eat');
  }
});

test('an echo cannot divert a worker through a ridge or out of its working hours', () => {
  for (const [kind, hour, other] of [['earth_boar', 4, 46], ['flood_ape', 46, 4]]) {
    const { w, closest } = trip('decoy', 'ford', hour);
    const animal = closest(kind);
    const x = animal.x + 110, y = animal.y;
    w.decoys.push({ x, y, life: 1.8 });
    w.obstacles = [{ x: x - 55, y, r: 32 }];
    stepRoutine(w, animal, .035);
    assert.equal(animal.habit, 'seek');
    w.obstacles = [];
    stepRoutine(w, animal, .035);
    assert.equal(animal.habit, 'listen');
    updateMatchWeather(w.weather, other);
    stepRoutine(w, animal, .035);
    assert.notEqual(animal.habit, 'listen');
  }
});

test('peace feathers open a three-second way for both teams but never pardon a hit or cancel an attack', () => {
  for (const team of [0, 1]) {
    const { w, pilot, closest, go } = trip('frenzy', 'jade', 4, team);
    const parent = closest('blue_buff');
    assert.ok(castPracticeSkill(w, 1));
    assert.equal(parent.habit, 'calm');
    assert.equal(alertRadius(parent), 0);
    go(172);
    assert.equal(parent.habit, 'calm');
    const other = { ...pilot, x: parent.homeX + 89, y: parent.homeY, team: 1 - team };
    const field = { ...w, practice: null, mechs: [other], isMechStealthedFrom: () => false };
    assert.equal(watchTerritory(field, parent, 20), null);
    go(13);
    assert.equal(parent.habit, 'seek');
    assert.equal(watchTerritory(field, parent, 20), other);
    pilot.skillCooldowns[1] = 0;
    assert.ok(castPracticeSkill(w, 1));
    assert.equal(parent.habit, 'calm');
    damageNeutral(w, parent, 1, pilot.id);
    assert.equal(parent.aggroTargetId, pilot.id);
    assert.equal(parent.habit, null);
    pilot.skillCooldowns[1] = 0;
    assert.ok(castPracticeSkill(w, 1));
    assert.equal(parent.aggroTargetId, pilot.id);
    assert.equal(parent.habit, null);
  }
});

test('a song calls a real meal forward only when the young reach their parent', () => {
  for (const [site, hour, kind] of [['jade', 4, 'blue_buff'], ['grove', 76, 'red_buff']]) {
    for (const team of [0, 1]) for (const answer of [true, false]) {
      const { w, go, closest } = trip('greed', site, hour, team);
      const parent = closest(kind);
      const young = w.neutrals.filter(n => n.parentId === parent.id);
      assert.equal(young.length, 2);
      if (!answer) for (const child of young) Object.assign(child, { alive: false, respawnTimer: 20 });
      assert.ok(castPracticeSkill(w, 1));
      const history = [];
      for (let i = 0; i < 252 && parent.habit !== 'share'; i++) {
        if (history.at(-1) !== parent.habit) history.push(parent.habit);
        go(1);
      }
      if (answer) {
        assert.deepEqual(history, ['seek', 'eat', 'carry']);
        assert.equal(parent.habit, 'share');
        assert.ok(young.every(n => n.habit === 'share'));
        assert.ok(Math.hypot(parent.x - parent.homeX, parent.y - parent.homeY) > 55);
      } else {
        assert.equal(parent.habit, 'home');
        assert.ok(!history.includes('share'));
      }
    }
  }
});

test('each local dancer at the grass slope has exactly three real beats and stays clear of the nest', () => {
  for (const team of [0, 1]) for (const hour of [4, 46, 64, 89]) {
    const { w, go, pilot } = trip('dance', 'grove', hour, team);
    assert.ok(castPracticeSkill(w, 2));
    const rhythm = [];
    for (let tick = 1; tick <= 235; tick++) {
      w.soundEvents.length = 0;
      go(1);
      if (w.soundEvents.some(e => e.type === 'danceStep')) {
        rhythm.push(tick);
        assert.equal(pilot.skillCooldowns[0], 0);
        pilot.skillCooldowns[0] = 6;
      }
    }
    assert.deepEqual(rhythm, [72, 144, 216]);
    assert.ok(w.neutrals.every(n => !n.aggroTargetId && (!n.alive || n.hp === n.maxHp)));
  }
});

test('a shared packet never tells another team about a hidden reaction, and rejects impossible species', () => {
  const players = [{ id: 0, team: 0, heroIdx: 0 }, { id: 1, team: 1, heroIdx: 7 }, { id: 2, team: 0, heroIdx: 2 }];
  const [host, ...guests] = players.map(({ id }) => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    w.state = 'playing';
    return w;
  });
  const sync = guests.map(() => new GuestSyncState());
  const at = type => host.neutrals.findIndex(n => n.kind === type);
  const bird = at('blue_buff'), walker = at('red_buff');
  host.neutrals[bird].habit = 'calm';
  host.neutrals[walker].habit = 'listen';
  host.hasSight = team => team === 1;
  for (const full of [false, true]) {
    const opts = { includeSlow: full };
    const sharedCtx = prepareBroadcastContext(host, opts);
    for (const id of [2, 1, 2]) {
      const world = encodeWorldSnapshot(host, { ...opts, sharedCtx }, id);
      const bytes = encodeStateBin({ meta: { round: 1, tick: 5 }, world }, opts);
      const state = decodeStateBin(bytes).world;
      assert.ok(validWorld(state));
      assert.deepEqual(state.hunts[walker], id === 2 ? null : { phase: 'listen' });
      assert.deepEqual(state.hunts[bird], id === 2 ? null : { phase: 'calm' });
      const guest = guests[id - 1];
      sync[id - 1].applyWorldToSimulation(guest, state, { localId: id, dt: .04 });
      assert.equal(guest.neutrals[walker].habit, id === 2 ? null : 'listen');
      state.hunts[bird] = { phase: 'listen' };
      assert.equal(validWorld(state), false);
    }
  }
  for (const animal of host.neutrals.filter(n => n.isBoss || n.parentId || n.kind === 'heluo')) {
    for (const phase of ['listen', 'calm']) assert.equal(validHabit(animal, phase), false);
  }
});
