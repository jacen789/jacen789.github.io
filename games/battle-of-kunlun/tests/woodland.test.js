import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_BUSHES, HERO_ROSTER, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { THICKET, RIPE, dryReeds, leafCover, reedsAt } from '../js/core/reeds.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { cutaway, trackScenery } from '../js/core/valley-shots.js';
import { predictKnockback } from '../js/core/valley.js';
import { feedingGrounds } from '../js/core/wild-habits.js';
import { kindle } from '../js/core/world-reactions.js';
import { reliableCover, shelterAhead } from '../js/engine/ai-perception.js';
import { stepNeutrals } from '../js/engine/neutrals.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { advancePulseKnockback, queuePulseKnockback } from '../js/engine/unit.js';
import { SimulationWorld } from '../js/engine/world.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
import { GuestSyncState, encodeWorldSnapshot, prepareBroadcastContext } from '../js/net/sync.js';
import { observedField } from '../js/render/scouting.js';
import { sceneForTeam } from '../js/render/team-view.js';

function clearing() {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0, heroIdx: 0, aiEnabled: false, rosterSeed: 1 });
  w.mechs = [];
  w.weather = updateMatchWeather({}, 4);
  const den = w.neutrals.find(c => c.hasYoung && c.homeX < WORLD_W / 2 && c.kind === 'blue_buff');
  const meals = [];
  w.onFieldEvent = e => {
    if (e.kind === 'browse' && e.subject === den.id) meals.push([e.x, e.y]);
  };
  const run = (seconds, cycle = false) => {
    for (let i = 0; i < 30 * seconds; i++) {
      w.simTime += 1 / 30;
      if (cycle) updateMatchWeather(w.weather, w.simTime);
      stepNeutrals(w, 1 / 30);
    }
  };
  return { w, pilot, den, meals, run, root: feedingGrounds(den)[0].root };
}

test('a family opens a path, moves on to the next plot with its young, and can be drawn back by water', () => {
  for (const irrigate of [false, true]) {
    const { w, den, meals, run, root } = clearing();
    run(2);
    assert.equal(den.habit, 'eat');
    assert.equal(leafCover(w, root), RIPE);
    w.hasSight = () => true;
    assert.equal(reliableCover(w, root, 0), false, 'visible feeding is about to open the cover');
    w.hasSight = () => false;
    assert.equal(reliableCover(w, root, 0), true, 'no reading the hidden meal');
    run(2);
    assert.deepEqual(meals, [[root.x, root.y]]);
    assert.ok(!reedsAt(w, root.x, root.y));
    assert.equal(dryReeds(w, root), null);
    if (irrigate) w.zones.push({ ...root, kind: 'flood', radius: 64, delay: 0, life: 4, team: 1 });
    run(4);
    w.zones.length = 0;
    assert.equal(!!reedsAt(w, root.x, root.y), irrigate);
    run(5.5);
    assert.equal(den.habit, 'eat');
    const plot = reedsAt(w, den.x, den.y);
    assert.ok(plot?.wood);
    assert.equal(plot === root, irrigate, 'same den and same sun, different second route');
    for (const n of w.neutrals.filter(n => n.parentId === den.id)) {
      assert.ok(Math.hypot(n.x - den.x, n.y - den.y) < 73);
    }
    run(2);
    assert.equal(meals.length, 2);
    assert.equal(meals[0][0] === meals[1][0], irrigate);
  }
});

test('a valley gust covers a sandy approach and changes the next meal. Rain reopens it and a bank holds it', () => {
  for (const raised of [false, true]) {
    const { w, den, meals, run } = clearing();
    const [first, sandy, high] = feedingGrounds(den);
    const events = [];
    const note = w.onFieldEvent;
    w.onFieldEvent = e => { note(e); if (e.kind === 'bury') events.push(e.x); };
    if (raised) w.zones.push({ ...sandy.root, kind: 'bank', delay: 0, radius: 64, life: 20, team: -1 });
    run(16, true);
    const next = raised ? sandy.root : high.root;
    assert.deepEqual(meals, [[first.root.x, first.root.y], [next.x, next.y]]);
    assert.ok(events.length >= 2 && events.length <= 4);
    const buried = w.bushes.find(b => b.x === events[0]);
    assert.ok(leafCover(w, buried) < THICKET);
    run(10, true);
    assert.equal(leafCover(w, buried), RIPE);
  }
});

test('the quiet lens catches an actual meal, yields to a duel and never makes the fruit ripen', () => {
  const { w, den, pilot, root, run } = clearing();
  run(2);
  assert.equal(den.habit, 'eat');
  w.mechs.push(pilot);
  const film = { pure: true, held: 5, clock: 10, nextView: 0 };
  for (const mode of [{ pure: false }, { reduced: true }]) {
    const blocked = { ...film, ...mode };
    cutaway(blocked, w);
    assert.ok(!blocked.scenery);
  }
  cutaway(film, w);
  assert.deepEqual([film.scenery.x, film.scenery.y], [den.x, den.y]);
  assert.ok(trackScenery(film, w, .3));
  w.mechs.push({ x: pilot.x + 160, y: pilot.y, team: 1 });
  assert.ok(!trackScenery(film, w, .05));
  assert.equal(leafCover(w, root), RIPE);
  assert.equal(den.habit, 'eat');
});

test('fire mid-meal prevents a harvest and a den with no remaining fruit cannot conjure a meal', () => {
  const { w, den, meals, run, root } = clearing();
  run(2);
  assert.equal(den.habit, 'eat');
  kindle(w, root);
  assert.equal(leafCover(w, root), 0);
  for (const plot of feedingGrounds(den)) {
    if (plot.root !== root) w.foliage[plot.root.id] = THICKET;
  }
  run(10);
  assert.deepEqual(meals, []);
  assert.equal(den.habit, 'home');
  assert.ok(Math.hypot(den.x - den.homeX, den.y - den.homeY) < .3);
});

test('terrain under a real drought loses cover, a spring regrows a trampled floor equally on both banks', () => {
  for (const team of [0, 1]) for (const skill of ['drought', 'flood']) {
    const heroIdx = HERO_ROSTER.findIndex(h => h.skill === skill);
    const w = createPracticeWorld({ heroIdx, scene: 'roam', team, coreMod: 0 });
    const root = ARENA_BUSHES.find(b => b.wood && (b.id & 1) === team);
    const hero = w.getLocalMech();
    const sign = team ? -1 : 1;
    w.neutrals = [];
    Object.assign(w.practice.roam, { hold: true, hour: 4 });
    Object.assign(hero, { x: root.x + sign * 164, y: root.y });
    w.foliage[root.id] = skill === 'flood' ? 24 : RIPE;
    const before = !!w.isMechInBush(root);
    assert.equal(before, skill === 'drought');
    assert.ok(castPracticeSkill(w, 1, sign > 0 ? Math.PI : 0, 164));
    for (let i = 0; i < 90; i++) w.advanceFrame(1 / 30);
    assert.ok(w.zones.some(z => z.kind === (before ? 'dry' : 'flood')));
    assert.equal(!!w.isMechInBush(root), !before);
    assert.equal(reliableCover(w, root, team), !before);
  }
});

test('preview and normal feet leave a canopy alone. Only a real strong landing breaks stealth and the escape route', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const m = w.startSolo({ heroIdx: 1, team, aiEnabled: false });
    const root = w.bushes.find(b => b.wood && (b.id & 1) === team);
    const sign = team ? -1 : 1;
    const at = d => ({ x: root.x - sign * d, y: root.y });
    Object.assign(m, at(62), { body: [], spawnProtectTimer: 0, combatDelay: 0 });
    Object.assign(w, { mechs: [m], structures: [], neutrals: [], weather: updateMatchWeather({}, 4) });
    assert.ok(w.isMechStealthedFrom(m, 1 - team));
    const angle = team ? Math.PI : 0;
    const source = at(182);
    assert.equal(shelterAhead(w, m, [], angle), root);
    for (let i = 0; i < 30; i++) {
      assert.ok(predictKnockback(w, m, source, 64, 145, team)?.tramples);
    }
    assert.equal(leafCover(w, root), RIPE);
    w.hasSight = () => false;
    assert.ok(!predictKnockback(w, m, source, 64, 145, team)?.tramples);
    delete w.hasSight;
    assert.ok(queuePulseKnockback(m, source, 64, 145, null, w));
    advancePulseKnockback(m, .25, [m], [], w);
    assert.ok(Math.hypot(m.x - root.x, m.y - root.y) < 6);
    assert.equal(w.isMechStealthedFrom(m, 1 - team), false);
    assert.ok(leafCover(w, root) < THICKET);
    Object.assign(m, at(62));
    assert.notEqual(shelterAhead(w, m, [], angle), root);
  }
});

test('a turned view, full and lean packets and reacquiring sight agree without sending a hidden forest or flock', () => {
  const players = [{ id: 0, team: 0, heroIdx: 2 }, { id: 1, team: 1, heroIdx: 8 }];
  const [host, guest] = players.map(({ id }) => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    w.state = 'playing';
    return w;
  });
  const sync = new GuestSyncState();
  const index = host.neutrals.findIndex(n => n.hasYoung);
  const parent = host.neutrals[index], plant = feedingGrounds(parent)[0].root;
  host.hasSight = () => false;
  parent.strike = { x: parent.x + 25, y: parent.y, remaining: .3 };
  const packetForGuest = () => encodeWorldSnapshot(host, {}, 1).hunts[index];
  assert.equal(packetForGuest(), null, 'a hunt on another bank reveals no position');
  const visitor = host.getHumanMech(1);
  const { x, y } = visitor;
  Object.assign(visitor, { x: parent.x, y: parent.y });
  assert.equal(packetForGuest().phase, 'strike', 'a real incoming attack keeps its warning');
  Object.assign(visitor, { x, y });
  parent.strike = null;
  parent.habit = 'seek';
  parent.x += 49;
  host.foliage[plant.id] = 23;
  host.foliage[plant.id + 1] = 148;
  for (const includeSlow of [false, true]) {
    const sharedCtx = prepareBroadcastContext(host, { includeSlow });
    for (const visible of [true, false, true]) {
      host.hasSight = (_, p) => visible && (p === plant || p === parent);
      const view = observedField(host, 1);
      const growth = visible ? 23 : RIPE;
      assert.equal(view.foliage[plant.id], growth);
      assert.equal(view.foliage[plant.id + 1], RIPE);
      const world = encodeWorldSnapshot(host, { includeSlow, sharedCtx }, 1);
      assert.deepEqual(world.leaves, visible ? [plant.id, 23] : undefined);
      const send = data => decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 1 }, world: data }, { includeSlow }));
      const packet = send(world);
      assert.ok(packet && validWorld(packet.world));
      assert.deepEqual(packet.world.leaves, world.leaves);
      sync.applyWorldToSimulation(guest, packet.world, { localId: 1, dt: .04 });
      const turned = sceneForTeam(guest, 1);
      const root = turned.bushes[plant.id];
      assert.deepEqual([root.x, root.y], [WORLD_W - plant.x, WORLD_H - plant.y]);
      assert.equal(turned.foliage[plant.id], growth);
      assert.equal(!!reedsAt(turned, root.x, root.y), !visible);
      assert.equal(turned.neutrals[index].habit, visible ? 'seek' : null);
      assert.equal(guest.neutrals[index].masked, !visible);
      for (const leaves of [[0, 255], [ARENA_BUSHES.length, 6], [3, 8, 3, 2], [2, 6, 1, 6]]) {
        assert.equal(validWorld({ ...world, leaves }), false);
        assert.equal(send({ ...world, leaves }), null);
      }
      for (const leaves of [[], [1], [-1, 0], [1, .5], [1, NaN]]) assert.equal(validWorld({ ...world, leaves }), false);
    }
  }
});
