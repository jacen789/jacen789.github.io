import test from 'node:test';
import assert from 'node:assert/strict';
import { TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { FORD, fordPoint } from '../js/core/stone-ford.js';
import { isOnWater } from '../js/core/valley.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { drawSnowTracks, surfaceContacts } from '../js/render/surface-trails.js';
import { SimulationWorld } from '../js/engine/world.js';

function path(ownSkill, rain = 0) {
  const unit = ownSkill ? { ownSkill } : { kind: 'heluo', alive: true };
  const view = {
    team: TEAM_BLUE, world: { weather: { level: 0, rain, front: 0 } },
    surfaces: new WeakMap(), surfaceFrame: 0, time: 0, local: ownSkill && unit,
  };
  function at(t, dt = 1 / 30, lifted = false) {
    view.time += dt;
    view.surfaceFrame++;
    Object.assign(unit, fordPoint(0, t));
    return surfaceContacts(view, unit, lifted);
  }
  function cross(to = 34) {
    for (let t = -126; t < to; t += 5) at(t);
    return at(to);
  }
  return { at, cross, view, unit };
}

test('a single hoof, alternating feet and a dragging belly leave distinct prints on dry stone', () => {
  for (const [skill, shape] of [['pulse', 'single'], ['hunt', 'hoof'], ['decoy', 'paw'], ['drought', 'belly']]) {
    const { cross, view, at } = path(skill);
    const steps = cross().filter(p => !p.water);
    assert.ok(steps.length >= 2);
    assert.ok(steps.every(p => p.shape === shape && !isOnWater(view.world, p)));
    const widths = steps.map(p => -.6 * (p.x - FORD.x) + .8 * (p.y - FORD.y));
    if (shape === 'paw' || shape === 'hoof') assert.ok(widths[0] * widths[1] < 0);
    else assert.ok(widths.every(width => Math.abs(width) < 1e-6));
    assert.ok(steps[0].strength > steps[1].strength);
    for (let i = 0; i < 9; i++) at(34, .21);
    assert.deepEqual(at(34), [], 'no new traces from standing still');
  }
});

test('both seats plant the same tracks in the projected view, independent of a new wrapper each frame', () => {
  const results = [];
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = new SimulationWorld();
    w.startSolo({ heroIdx: 6, team, coreMod: 0, rosterSeed: 17 });
    const pilot = w.getLocalMech();
    const view = { team, time: 0, surfaces: new WeakMap() };
    let marks;
    for (let t = -126; t < 40; t += 5) {
      Object.assign(pilot, fordPoint(0, t, team === TEAM_BLUE ? 1 : -1));
      view.time += .03;
      view.world = sceneForTeam(w, team);
      view.local = view.world.mechs.find(m => (m.worldActor ?? m) === pilot);
      marks = surfaceContacts(view, view.local);
    }
    assert.ok(marks.length >= 2);
    results.push(marks.map(m => [Math.round(m.x), Math.round(m.y), m.water, m.shape]));
  }
  assert.deepEqual(results[0], results[1]);
});

test('wet prints disappear in rain or rising water, and still feet cannot follow the ebb ashore', () => {
  const dry = path('pulse'), rain = path('pulse', 1);
  const duration = p => p.cross().find(m => !m.water).duration;
  assert.ok(duration(rain) < duration(dry));
  dry.view.world.weather.level = 1;
  assert.ok(!dry.at(34).some(m => !m.water));
  dry.view.world.weather.level = 0;
  dry.at(34);
  for (let t = 34; t > -42; t -= 5) assert.deepEqual(dry.at(t), []);
  const delayed = path('pulse');
  delayed.cross(-43);
  for (let i = 0; i < 10; i++) delayed.at(-43, .2);
  for (let t = -43; t < 25; t += 6) assert.deepEqual(delayed.at(t), []);
});

test('flight, a push, a warp, loss of sight and a change of camera never fabricate footsteps', () => {
  for (const role of ['frenzy', 'sniper', 'blaze', 'frost', 'barrage', 'stone', 'dance']) {
    assert.deepEqual(path(role).cross(), []);
  }
  for (const flag of ['dead', 'ghostTimer', 'dashTimer', 'pulsePushTime']) {
    const a = path('pulse');
    assert.ok(a.cross().length);
    a.unit[flag] = 1;
    assert.deepEqual(a.at(36), []);
    assert.ok(!a.view.surfaces.has(a.unit));
  }
  for (const flag of ['crowded', 'reduced']) {
    const a = path('pulse');
    a.cross();
    a.view[flag] = true;
    assert.deepEqual(a.at(35), []);
  }
  const a = path('pulse');
  a.cross();
  assert.deepEqual(a.at(-165), []);
  a.cross();
  assert.deepEqual(a.at(33, .3), []);
  a.cross();
  a.view.team = TEAM_RED;
  assert.deepEqual(a.at(33), []);
  a.cross();
  a.view.local = {};
  assert.deepEqual(a.at(33), []);
});

test('a fish leaves short waves behind its actual swim, never along a hidden gap or under an attack cue', () => {
  const { at, view, unit } = path();
  for (let t = -160; t < -75; t += 2) at(t);
  const waves = at(-75);
  assert.ok(waves.length > 0 && waves.length <= 5);
  assert.ok(waves.every(p => p.water && p.shape === 'fin' && p.x < unit.x));
  const first = { ...waves[0] };
  assert.deepEqual(at(-75, 0)[0], first);
  // The obscured landmark has no pointer to the animal.
  view.surfaceFrame++;
  assert.deepEqual(at(-73), []);
  for (let t = -73; t < -52; t += 2) at(t);
  assert.ok(at(-52).length);
  unit.strike = { remaining: .7 };
  assert.deepEqual(at(-51), []);
  unit.strike = null;
  unit.obscured = true;
  assert.deepEqual(at(-50), []);
  unit.obscured = false;
  for (let t = -42; t <= 35; t += 5) assert.deepEqual(at(t), []);
});

test('snow keeps only observed footsteps, never a line through an unseen turn or an actor to target', () => {
  for (const reduced of [true, false]) {
    const unit = { x: 450, y: 980, ownSkill: 'pulse', id: 1, team: TEAM_RED };
    const world = { weather: { condition: 'snow', strength: 1, front: 0 }, elapsed: 0, zones: [] };
    const view = { world, reduced, team: TEAM_BLUE, local: {}, visible: [unit], snow: { marks: [] },
      surfaces: new WeakMap(), surfaceFrame: 0, inView: () => true, time: 0 };
    const ctx = new Proxy({ globalAlpha: 1 }, { get: (obj, key) => obj[key] ?? (() => {}) });
    function step(dx) {
      world.elapsed += .05;
      view.time = reduced ? 0 : world.elapsed;
      unit.x += dx;
      view.surfaceFrame++;
      drawSnowTracks(ctx, view);
      if (view.visible.includes(unit)) surfaceContacts(view, unit);
    }
    for (let i = 0; i < 9; i++) step(10);
    const old = structuredClone(view.snow.marks);
    assert.equal(old.length, 1);
    assert.equal(old[0].shape, 'single');
    assert.deepEqual(Object.keys(old[0]).sort(), ['dx', 'dy', 'shape', 'time', 'x', 'y']);
    view.visible = [];
    for (let i = 0; i < 7; i++) step(-10);
    assert.deepEqual(view.snow.marks, old);
    view.visible = [unit];
    for (let i = 0; i < 4; i++) step(-10);
    assert.deepEqual(view.snow.marks, old, 'no interpolated step through concealment');
    for (let i = 0; i < 5; i++) step(-10);
    assert.equal(view.snow.marks.length, 2);
    assert.equal(view.snow.marks[1].dx, -1);
    view.team = TEAM_RED;
    step(1);
    assert.equal(view.snow.marks.length, 0);
    for (let i = 0; i < 10; i++) step(10);
    assert.ok(view.snow.marks.length);
    for (let i = 0; i < 28; i++) step(0);
    assert.equal(view.snow.marks.length, 0);
  }
});

test('the snow does not mark flight, a dash, a water crossing or footsteps out of frame', () => {
  const { view, unit } = path('hunt');
  const w = view.world;
  view.snow = { marks: [] };
  view.visible = [unit];
  view.inView = () => true;
  w.weather = { condition: 'snow', strength: 1 };
  unit.x = 1792;
  function walk() {
    for (let i = 0; i < 9; i++) {
      view.time += .05;
      unit.x += 11;
      view.surfaceFrame++;
      surfaceContacts(view, unit);
    }
  }
  unit.y = 1800;
  walk();
  unit.y = 2650;
  unit.dashTimer = 1;
  walk();
  unit.dashTimer = 0;
  unit.ownSkill = 'blaze';
  walk();
  unit.ownSkill = 'hunt';
  view.inView = () => false;
  walk();
  assert.equal(view.snow.marks.length, 0);
  view.inView = () => true;
  walk();
  assert.ok(view.snow.marks.length);
  w.weather.condition = null;
  drawSnowTracks(null, view);
  assert.equal(view.snow.marks.length, 0);
});
