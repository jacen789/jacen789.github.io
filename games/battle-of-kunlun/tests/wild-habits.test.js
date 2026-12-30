import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_H, WORLD_W } from '../js/core/constants.js';
import { lineBlockedByWalls } from '../js/core/math.js';
import { isNight, isRaining, updateMatchWeather } from '../js/core/river-weather.js';
import { hasWaterPath, isOnWater } from '../js/core/valley.js';
import { feedingChannel, feedingSite, habitText, resting, shoalActivity, WILD_HABITS } from '../js/core/wild-habits.js';
import { alertRadius } from '../js/core/wild-strike.js';
import { damageNeutral, stepNeutrals } from '../js/engine/neutrals.js';
import { changeSky } from '../js/engine/observation.js';
import { observationKind, viewingOrder } from '../js/core/landmarks.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { SimulationWorld } from '../js/engine/world.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
import { GuestSyncState, encodeWorldSnapshot, prepareBroadcastContext } from '../js/net/sync.js';
import { wildMotion } from '../js/core/field-motion.js';
import { sceneForTeam } from '../js/render/team-view.js';

test('the first two bosses arrive separately at dusk and after the first rain', () => {
  const world = new SimulationWorld();
  world.startSolo({ assist: true });
  const [dragon, beast] = ['tyrant', 'overlord'].map(kind => world.neutrals.find(c => c.kind === kind));
  assert.ok(!dragon.alive && !beast.alive);
  world.neutrals = [dragon, beast];
  for (let i = 1; i <= 256; i++) {
    world.simTime = i / 4;
    updateMatchWeather(world.weather, world.simTime);
    stepNeutrals(world, .25);
    assert.equal(dragon.alive, world.simTime >= 42);
    assert.equal(beast.alive, world.simTime >= 64);
    if (world.simTime === 42) assert.ok(isRaining(world.weather) && isNight(world.weather));
    if (world.simTime === 64) assert.ok(!isRaining(world.weather) && isNight(world.weather));
  }
});

const clearing = (campKind, skyIndex, team = 0) =>
  createPracticeWorld({ heroIdx: 8, team, coreMod: 0, campKind, skyIndex, scene: 'observe' });

function advance(w, seconds) {
  for (let i = 0; i < seconds * 30; i++) w.advanceFrame(1 / 30);
}

test('[slow] all observation clearings are in sight, out of tower fire and quiet through every change of sky', () => {
  for (const team of [0, 1]) for (const kind of viewingOrder) {
    const w = clearing(kind, undefined, team);
    const { camp, observation } = w.practice;
    const me = w.getLocalMech();
    const seen = new Set();
    const start = [me.x, me.y, observation.index];
    assert.equal(observationKind(camp.name), kind);
    for (const _ of observation.skies) {
      for (let k = 0; k < 21; k++) {
        advance(w, .5);
        assert.ok(w.hasSight(team, camp) && !me.dead && me.hp === me.maxHp, camp.id);
        assert.equal(camp.aggroTargetId, null);
        seen.add(kind === 'heluo' ? shoalActivity(w, camp) : camp.habit);
        if (camp.habit === 'eat' || camp.habit === 'work') {
          const point = feedingSite(camp);
          assert.ok(Math.hypot(camp.x - point.x, camp.y - point.y) <= .25);
        }
        if (camp.habit === 'share') {
          assert.equal(w.neutrals.filter(n => n.parentId === camp.id && n.habit === 'share').length, 2);
        }
      }
      const old = [camp.x, camp.y, camp.hp, w.simTime];
      changeSky(w);
      assert.deepEqual([camp.x, camp.y, camp.hp, w.simTime], old);
    }
    assert.deepEqual([me.x, me.y, observation.index], start);
    if (kind === 'heluo') {
      for (const activity of ['cruise', 'seek', 'feed']) assert.ok(seen.has(activity), activity);
      continue;
    }
    assert.ok(seen.has(kind === 'tyrant' ? 'vigil' : 'sleep'));
    if (camp.isBoss) assert.ok(seen.has('prowl'));
    else if (camp.hasYoung) {
      for (const action of ['eat', 'carry', 'share', 'shelter']) assert.ok(seen.has(action), camp.id + action);
    } else assert.ok(seen.has('work'));
  }
});

test('the parent turns to each visible recipient as it takes food, including a sole survivor', () => {
  for (const kind of ['blue_buff', 'red_buff']) for (const team of [0, 1]) {
    for (const absent of [-1, 0, 1]) {
      const w = clearing(kind, undefined, team);
      const keeper = w.practice.camp;
      if (absent >= 0) {
        const young = w.neutrals.filter(n => n.parentId === keeper.id);
        Object.assign(young[absent], { alive: false, hp: 0 });
      }
      const seen = new Set();
      const march = new Map();
      for (let i = 0; i < 360; i++) {
        advance(w, 1 / 30);
        if (keeper.habit !== 'share') {
          if (seen.size) break;
          continue;
        }
        const world = sceneForTeam(w, team);
        const view = { world, time: w.elapsed, team, visible: w.mechs, march };
        const parent = world.neutrals.find(n => n.id === keeper.id);
        const head = wildMotion(parent, view);
        const taking = world.neutrals.filter(n => n.parentId === parent.id && n.alive &&
          wildMotion(n, view).habit === 6);
        assert.ok(taking.length <= 1);
        if (!taking.length) continue;
        const child = taking[0];
        seen.add(child.id);
        const direction = Math.atan2(child.y - parent.y, child.x - parent.x);
        assert.ok(Math.cos(head.angle - direction) > .99);
        assert.equal(head.habit, 2);
      }
      assert.equal(seen.size, absent < 0 ? 2 : 1);
    }
  }
});

test('a feeding fish holds its head upstream in either view, but drops the fruit on attack', () => {
  for (const team of [0, 1]) {
    const w = clearing('heluo', 3, team);
    const march = new Map();
    const poses = new Set();
    advance(w, 3);
    for (let i = 0; i < 120; i++) {
      const world = sceneForTeam(w, team);
      const view = { team, world, time: world.elapsed, march, visible: world.mechs };
      const fish = world.neutrals.find(n => n.id === w.practice.camp.id);
      const { mouth, pool } = feedingChannel(fish);
      const motion = wildMotion(fish, view);
      assert.equal(motion.activity, 'feed');
      assert.equal(motion.angle, Math.atan2(pool.y - mouth.y, pool.x - mouth.x));
      poses.add(motion.pose);
      if (!i) {
        assert.equal(wildMotion(fish, { ...view, reduced: true }).pose, 8);
        for (const state of [{ alive: false }, { obscured: true }, { pushTime: .5 }]) {
          assert.equal(shoalActivity(world, { ...fish, ...state }), null);
        }
      }
      advance(w, 1 / 30);
    }
    for (const pose of [6, 7, 8, 9]) assert.ok(poses.has(pose));
    const fish = w.practice.camp;
    damageNeutral(w, fish, 1, w.getLocalMech().id);
    assert.equal(shoalActivity(w, fish), null);
    assert.ok(wildMotion(fish, { world: w, visible: w.mechs }).pose < 6);
  }
});

test('two inner bends have a live feeding channel that a dry patch can cut without hurting the fish', () => {
  assert.equal(observationKind('1'), 'blue_buff');
  assert.equal(observationKind('何罗鱼'), 'heluo');
  assert.equal(observationKind('何罗'), undefined);
  for (const team of [0, 1]) for (const [heroIdx, slot] of [[10, 0], [13, 1]]) {
    const w = createPracticeWorld({ heroIdx, team, coreMod: 0, scene: 'observe', campKind: 'heluo' });
    const fish = w.practice.camp;
    const { pool, mouth } = feedingChannel(fish);
    const pilot = w.getLocalMech();
    const distance = () => Math.hypot(fish.x - mouth.x, fish.y - mouth.y);
    const fishInBends = w.neutrals.filter(n => feedingChannel(n));
    assert.equal(fishInBends.length, 2);
    assert.equal(w.weather.phase, '夜雨');
    advance(w, 1.4);
    assert.equal(isOnWater(w, pilot), false);
    const aim = Math.atan2(pool.y - pilot.y, pool.x - pilot.x);
    assert.ok(castPracticeSkill(w, slot, aim));
    assert.ok(hasWaterPath(w, fish, pool));
    advance(w, .65);
    assert.equal(hasWaterPath(w, fish, pool), false);
    changeSky(w);
    assert.equal(w.weather.phase, '雨歇');
    assert.ok(w.weather.foraging > .95);
    advance(w, 1.9);
    assert.equal(shoalActivity(w, fish), 'cruise');
    assert.ok(distance() > 32);
    advance(w, 5.3);
    assert.ok(hasWaterPath(w, fish, pool));
    assert.equal(shoalActivity(w, fish), 'feed');
    assert.ok(distance() < 28);
    assert.equal(fish.hp, fish.maxHp);
    assert.equal(fish.aggroTargetId, null);
    changeSky(w);
    advance(w, 3.2);
    assert.equal(w.weather.level, 0);
    assert.equal(shoalActivity(w, fish), 'cruise');
    assert.ok(distance() > 32);
    assert.equal(pilot.hp, pilot.maxHp);
  }
});

test('a closed eye and a folded wing narrow the watch until daybreak, nightfall or an attack', () => {
  for (const [kind, sky, sign] of [['tyrant', 3, '瞑目'], ['overlord', 1, '伏眠']]) {
    for (const team of [0, 1]) for (const disturb of [false, true]) {
      const w = clearing(kind, sky, team);
      const camp = w.practice.camp, me = w.getLocalMech();
      advance(w, .5);
      const gap = Math.hypot(me.x - camp.x, me.y - camp.y);
      me.x = camp.x + (me.x - camp.x) * 175 / gap;
      me.y = camp.y + (me.y - camp.y) * 175 / gap;
      advance(w, .5);
      assert.equal(habitText(camp), sign);
      assert.equal(camp.aggroTargetId, null);
      assert.ok(alertRadius(camp) < 175);
      const view = { march: new Map(), world: w, visible: w.mechs, time: w.elapsed };
      assert.ok(wildMotion(camp, view).pose >= 10);
      if (disturb) damageNeutral(w, camp, 8, me.id);
      else changeSky(w);
      advance(w, .1);
      assert.equal(camp.aggroTargetId, me.id, kind);
      assert.ok(!camp.habit && alertRadius(camp) > 175);
      assert.ok(wildMotion(camp, view).pose < 8);
    }
  }
});

test('watching a guardian rise and settle shows intermediate poses unless motion is reduced', () => {
  for (const [kind, sky] of [['tyrant', 3], ['overlord', 1]]) {
    const w = clearing(kind, sky);
    const camp = w.practice.camp;
    const view = { world: w, march: new Map(), visible: w.mechs };
    const reduced = { ...view, march: new Map(), reduced: true };
    function sample(count) {
      const poses = new Set();
      for (let i = 0; i < count; i++) {
        advance(w, 1 / 30);
        view.time = reduced.time = w.elapsed;
        poses.add(wildMotion(camp, view).pose);
        assert.equal(wildMotion(camp, reduced).pose, resting(camp) ? 10 : 0);
      }
      return poses;
    }
    assert.ok([...sample(15)].every(pose => pose >= 10));
    changeSky(w);
    const up = sample(30);
    assert.equal(camp.habit, 'prowl');
    assert.ok(up.has(8) && up.has(9) && [...up].some(pose => pose < 8));
    while (w.practice.observation.index !== sky) changeSky(w);
    const down = sample(50);
    assert.ok(resting(camp) && down.has(8) && down.has(9) && [...down].some(pose => pose >= 10));
  }
});

test('nests rest at opposite hours, closing in or hitting a youngster wakes them even in the rain', () => {
  for (const kind of ['blue_buff', 'red_buff']) {
    const nightHunter = kind === 'red_buff';
    const w = clearing(kind, nightHunter ? 0 : 3);
    const c = w.practice.camp, me = w.getLocalMech();
    advance(w, 1);
    assert.equal(c.habit, 'sleep');
    assert.ok(alertRadius(c) < 141);
    Object.assign(me, { x: c.homeX + 141, y: c.homeY });
    advance(w, .5);
    assert.equal(c.aggroTargetId, null);
    me.x = c.homeX + 90;
    advance(w, .1);
    assert.equal(c.aggroTargetId, me.id);
    assert.ok(!resting(c) && alertRadius(c) > 141);

    const rain = clearing(kind, nightHunter ? 2 : 1);
    advance(rain, 1);
    const { camp } = rain.practice;
    const family = rain.neutrals.filter(n => n === camp || n.parentId === camp.id);
    assert.ok(family.every(n => n.habit === 'shelter'));
    damageNeutral(rain, family[1], 2, rain.getLocalMech().id);
    assert.ok(family.every(n => !n.habit && n.aggroTargetId === rain.getLocalMech().id));
    for (let i = 0; i < 120 && !camp.strike; i++) rain.advanceFrame(1 / 30);
    assert.ok(camp.strike);
    const intent = camp.strike;
    changeSky(rain);
    advance(rain, .1);
    assert.equal(camp.strike, intent);
    assert.equal(camp.habit, null);
  }
});

test('a weather change interrupts gathering without teleportation, orphans and empty nests never stage a feeding', () => {
  const w = clearing('blue_buff', 0);
  const c = w.practice.camp;
  advance(w, 2.5);
  assert.equal(c.habit, 'eat');
  const old = c.y;
  changeSky(w);
  advance(w, .25);
  assert.ok(c.y > c.homeY && c.y < old);
  assert.equal(c.habit, 'home');
  advance(w, 2);
  assert.equal(c.habit, 'shelter');
  for (const young of [true, false]) {
    const empty = clearing('red_buff', 3);
    const parent = empty.practice.camp;
    const family = empty.neutrals.filter(n => n === parent || n.parentId === parent.id);
    for (const n of family) {
      if (Boolean(n.parentId) === young) damageNeutral(empty, n, 999);
    }
    for (let i = 0; i < 40; i++) {
      advance(empty, .25);
      assert.ok(!family.some(n => n.habit === 'carry' || n.habit === 'share'));
    }
  }
});

test('one natural day moves both families symmetrically, keeps solid feet and really changes both banks', () => {
  const w = new SimulationWorld();
  w.startSolo({ team: 0, heroIdx: 0, aiEnabled: false });
  w.mechs = [];
  const actions = new Set(), changes = new Set(), footprints = new Set();
  const pairs = w.neutrals.filter(n => !n.isBoss && !n.parentId && n.homeX < WORLD_W / 2).map(n =>
    [n, w.neutrals.find(m => m.kind === n.kind &&
      Math.abs(n.homeX + m.homeX - WORLD_W) < .01 && Math.abs(n.homeY + m.homeY - WORLD_H) < .01)]);
  assert.equal(pairs.filter(([a]) => a.kind === 'heluo').length, 2);
  const dt = 1 / 30;
  for (let k = 1; k <= 128 * 30; k++) {
    w.simTime = k * dt;
    updateMatchWeather(w.weather, w.simTime);
    w.zones = w.zones.filter(z => (z.life -= dt) > 0);
    stepNeutrals(w, dt);
    for (const z of w.zones) {
      if (footprints.has(z)) continue;
      footprints.add(z);
      assert.equal(z.team, -1);
      assert.equal(isOnWater(w, z), z.kind === 'flood');
      assert.notEqual(isOnWater({ weather: w.weather }, z), isOnWater(w, z));
      changes.add(z.originCamp);
    }
    for (const [a, b] of pairs) {
      assert.equal(a.habit, b.habit);
      assert.ok(Math.abs(a.x + b.x - WORLD_W) < .01 && Math.abs(a.y + b.y - WORLD_H) < .01);
    }
    for (const [i, a] of w.neutrals.entries()) {
      if (!a.alive) continue;
      if (a.habit) {
        actions.add(a.kind + '/' + a.habit);
        assert.equal(lineBlockedByWalls(a.homeX, a.homeY, a.x, a.y, w.obstacles, a.r - .01), false, a.id);
        if (a.habit === 'eat' || a.habit === 'prowl') {
          const night = a.kind === 'red_buff' || a.kind === 'young_ape' || a.kind === 'overlord';
          assert.equal(w.weather.night >= .5, night, a.id);
          if (a.habit === 'eat') assert.ok(w.weather.rain < .25);
        }
      }
      for (let j = 0; j < i; j++) {
        const b = w.neutrals[j];
        if (!b.alive || Math.abs(a.x - b.x) > a.r + b.r) continue;
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - .01, a.id + '/' + b.id);
      }
    }
  }
  assert.deepEqual([...changes].sort(), ['earth_boar_0', 'earth_boar_1', 'flood_ape_0', 'flood_ape_1']);
  for (const kind of ['tyrant', 'overlord']) {
    assert.ok(actions.has(kind + '/prowl'));
    assert.ok(actions.has(kind + (kind === 'tyrant' ? '/vigil' : '/sleep')));
  }
  for (const kind of ['blue_buff', 'red_buff', 'fledgling', 'young_ape']) {
    assert.ok(actions.has(kind + '/eat') && actions.has(kind + '/share'));
  }
});

test('guests see real habits and ground in both snapshots, reject impossible actions and clear them on alert', () => {
  const players = [{ id: 0, team: 0, heroIdx: 2 }, { id: 1, team: 1, heroIdx: 8 }];
  const [host, guest] = players.map(({ id }) => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    w.state = 'playing';
    return w;
  });
  const sync = new GuestSyncState();
  let visible = false;
  host.hasSight = () => visible;
  const phases = new Set();
  const send = includeSlow => {
    const sharedCtx = prepareBroadcastContext(host, { includeSlow });
    const world = encodeWorldSnapshot(host, { includeSlow, sharedCtx }, 1);
    const bytes = encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow });
    const packet = decodeStateBin(bytes);
    assert.ok(packet && validWorld(packet.world));
    assert.deepEqual(packet.world.hunts, world.hunts);
    sync.applyWorldToSimulation(guest, packet.world, { localId: 1, dt: .04 });
    const turned = sceneForTeam(guest, 1).neutrals;
    for (const [i, n] of host.neutrals.entries()) {
      if (n.habit) phases.add(n.habit);
      const hidden = !visible && n.alive && (n.hasYoung || n.parentId);
      if (hidden) {
        assert.equal(packet.world.hunts[i], null);
        assert.deepEqual(packet.world.nuP.slice(i * 2, i * 2 + 2), [0, 0]);
        assert.equal(turned[i].habit, null);
      } else assert.equal(turned[i].habit, n.habit);
      if (n.hasYoung && !hidden) {
        const a = feedingSite(n), b = feedingSite(turned[i]);
        assert.deepEqual([a.x + b.x, a.y + b.y], [WORLD_W, WORLD_H]);
      }
    }
    assert.equal(packet.world.areas.length, visible ? host.zones.length : 0);
    return packet.world;
  };
  for (let f = 1; f <= 128 * 30; f++) {
    host.simTime = f / 30;
    updateMatchWeather(host.weather, host.simTime);
    host.zones = host.zones.filter(z => (z.life -= 1 / 30) > 0);
    stepNeutrals(host, 1 / 30);
    if (f % 20 === 0) {
      visible = !visible;
      send(false);
      send(true);
    }
  }
  assert.deepEqual(phases, new Set(WILD_HABITS));
  const parent = host.neutrals.find(n => n.kind === 'blue_buff');
  damageNeutral(host, parent, 1, host.getLocalMech().id);
  const state = send(false);
  for (const [kind, phase] of [['fledgling', 'carry'], ['blue_buff', 'work'], ['heluo', 'shelter'],
    ['tyrant', 'sleep'], ['overlord', 'vigil'], ['blue_buff', 'vigil'],
    ['earth_boar', 'eat'], ['tyrant', 'share'], ['flood_ape', 'prowl']]) {
    const hunts = state.hunts.slice();
    hunts[host.neutrals.findIndex(n => n.kind === kind)] = { phase };
    assert.equal(validWorld({ ...state, hunts }), false);
  }
});
