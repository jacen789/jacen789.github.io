import test from 'node:test';
import assert from 'node:assert/strict';
import { HEAD_R, HERO_ROSTER } from '../js/core/constants.js';
import { beastMotion, foxMotion } from '../js/core/beast-motion.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { stepMechTurnAndMove } from '../js/engine/unit.js';
import { heroActor } from '../js/render/entities.js';
import { sceneForTeam } from '../js/render/team-view.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, [a, b].join(' vs '));

test('the same distance gives the same gait on a slow stick, a full stick and either camera', () => {
  for (const hero of HERO_ROSTER) {
    const m = { x: 0, y: 0, heroIdx: hero.idx, ownSkill: hero.skill, angle: 0 };
    const start = beastMotion(m, 1);
    // Airborne creatures flap even when their feet do not move.
    if (start.height > 0) {
      assert.notEqual(start.pose, beastMotion(m, 1.25).pose);
      continue;
    }
    function run(hz, seconds, sign) {
      const state = {};
      m.angle = sign === 1 ? 0 : Math.PI;
      m.lastSpeed = 144 / seconds;
      for (let k = 0; k <= hz * seconds; k++) {
        m.x = sign * m.lastSpeed * k / hz;
        const before = state.stride ?? 0;
        const step = beastMotion(m, 1 + k / hz, null, state, m.angle + Math.PI / 2);
        assert.ok(step.pose >= 1 && step.pose <= 6);
        assert.ok(state.stride >= before && state.stride <= before + 2);
      }
      return state.stride;
    }
    const reference = run(60, 1, 1);
    assert.ok(reference > 6, hero.name);
    for (const hz of [20, 30, 60, 120]) {
      close(run(hz, .5, 1), reference);
      close(run(hz, 2, -1), reference);
    }
  }
});

test('one footfall covers its stride in the projected scale of each spectator and growth stage', () => {
  for (const [heroIdx, step] of [[6, 8], [14, 8.5], [15, 9.6]]) {
    const w = createPracticeWorld({ heroIdx, team: 0, coreMod: 0 });
    const m = w.mechs[0];
    m.lastSpeed = 160;
    for (const team of [0, 1]) for (const length of [1, 250]) {
      m.powerLen = length;
      const view = { team, facing: new WeakMap(), time: 1 };
      function sample() {
        view.world = sceneForTeam(w, team);
        view.local = view.world.mechs[team];
        return heroActor(view.world.mechs[0], view);
      }
      const { size } = sample();
      view.time += .08;
      m.x += step * size;
      sample();
      close(view.facing.get(m).stride, 1);
    }
  }
});

test('no running in place against a wall or during a frozen preview, knockback, leap or warp', () => {
  const w = createPracticeWorld({ heroIdx: 14, team: 0, coreMod: 0 });
  const [pilot] = w.mechs;
  w.mechs = [pilot];
  const x = pilot.x + HEAD_R + 32;
  w.obstacles = [{ x1: x, y1: pilot.y - 150, x2: x, y2: pilot.y + 150, r: 32 }];
  const state = {};
  beastMotion(pilot, 1, null, state);
  stepMechTurnAndMove(pilot, .04, 180, null, Math.PI / 4, 1, [], w);
  beastMotion(pilot, 1.04, null, state);
  const planted = state.stride;
  assert.ok(planted > 0);
  stepMechTurnAndMove(pilot, .04, 180, null, 0, 1, [], w);
  assert.equal(beastMotion(pilot, 1.08, null, state).pose, 0);
  Object.assign(pilot, { lastSpeed: 155, x: pilot.x - 4 });
  beastMotion(pilot, 1.08, null, state, -1, 1.33);
  for (const [t, dx, push, dash] of [[1.12, -8, .15, 0], [1.16, 20, 0, .1],
    [1.2, 650, 0, 0], [1.25, -420, 0, 0], [2, 42, 0, 0], [2.05, 0, 0, 0]]) {
    Object.assign(pilot, { x: pilot.x + dx, pulsePushTime: push, dashTimer: dash, dashMaxTimer: .2 });
    beastMotion(pilot, t, null, state);
    close(state.stride, planted);
  }
  pilot.x += 32;
  beastMotion(pilot, 2.15, null, state);
  close(state.stride, planted + 2);
});

test('each fox spirit follows its own displacement when it bounces on a mirrored map', () => {
  const w = createPracticeWorld({ heroIdx: 7, team: 1, coreMod: 0 });
  w.decoys = [{ x: 60, y: 60, angle: Math.PI }, { x: 400, y: 80, angle: 0 }];
  const states = new WeakMap();
  for (const echo of w.decoys) states.set(echo, { scale: .78 });
  const sample = t => sceneForTeam(w, 1).decoys.map(d => foxMotion(d, t, states.get(d.worldActor)));
  sample(1);
  // The simulation already has the reflected angle on arrival at the rim.
  w.decoys[0].x -= 7;
  w.decoys[0].angle = 0;
  w.decoys[1].x += 5;
  const [first, second] = sample(1.03);
  close(Math.cos(first.angle), 1);
  close(Math.cos(second.angle), -1);
  assert.notEqual(first.pose, second.pose);
  w.decoys[0].x += 6;
  close(Math.cos(sample(1.06)[0].angle), -1);
});

test('a near-vertical stride and a row boundary tolerate small input noise without delaying a reversal', () => {
  const w = createPracticeWorld({ heroIdx: 3, team: 0, coreMod: 0 });
  const m = w.mechs[0];
  for (let seam = 0; seam < 32; seam++) {
    const view = { world: w, team: 0, local: m, facing: new WeakMap() };
    let heading;
    for (let n = 0; n < 16; n++) {
      const a = seam * Math.PI / 16 + (n % 2 ? .019 : -.019) + (n === 15 ? Math.PI : 0);
      Object.assign(m, { angle: a, strideAngle: a, lastSpeed: 180,
        x: m.x + 3 * Math.cos(a), y: m.y + 3 * Math.sin(a) });
      view.time = view.now = 1 + n / 60;
      const { spriteAngle } = heroActor(m, view);
      heading ??= spriteAngle;
      assert.ok(Math.cos(spriteAngle - a) > .96);
      if (n < 15) close(spriteAngle, heading);
      else assert.ok(Math.cos(spriteAngle - heading) < -.96);
    }
  }
});

test('an attack keeps the same shoulder when the feet weave under it', () => {
  const state = {};
  const m = { heroIdx: 3, ownSkill: 'ghost', angle: 0, x: 0, y: 0, lastSpeed: 160, attackAimAngle: .26 };
  let first;
  for (const [i, angle] of [-2.62, -2.32, 2.06, 2.75, -.1].entries()) {
    Object.assign(m, { strideAngle: angle, attackAnimTimer: .15 - i / 60,
      x: m.x + 2.6 * Math.cos(angle), y: m.y + 2.6 * Math.sin(angle) });
    const pose = beastMotion(m, 1 + i / 60, null, state);
    first ??= pose.turn;
    assert.equal(pose.turn, first);
    close(pose.angle + pose.turn * Math.PI / 4, m.attackAimAngle);
  }
});

test('a creature casts with its own posture, leaving the overhead label fixed even on the downstroke', () => {
  const shapes = new Map();
  for (const { idx, skill } of HERO_ROSTER) {
    const unit = { angle: .3, lastSpeed: 0, heroIdx: idx, ownSkill: skill, castAimAngle: .3 };
    const sequence = [];
    let peak = 0;
    for (let k = 22; k >= 7; k--) {
      unit.castAnimTimer = k / 100;
      const full = beastMotion(unit, 1.3 - k / 100);
      const quiet = beastMotion(unit, 1.3 - k / 100, null, null, null, 1, false, true);
      assert.ok(full.pose >= 7 && full.pose <= 11 && full.height >= 0);
      assert.equal(full.pose, quiet.pose);
      close(full.nameHeight, quiet.nameHeight);
      close(full.nameHeight, beastMotion({ ...unit, castAnimTimer: 0 }, 0).nameHeight);
      const delta = full.height - quiet.height;
      if (Math.abs(delta) > Math.abs(peak)) peak = delta;
      if (sequence.at(-1) !== full.pose) sequence.push(full.pose);
    }
    assert.ok(sequence.length >= 2, skill);
    shapes.set(skill, { sequence, peak });
  }
  assert.ok(shapes.get('stone').peak < 0 && shapes.get('frenzy').peak > 0);
  assert.equal(shapes.get('shield').peak, 0);
  assert.notDeepEqual(shapes.get('venom').sequence, shapes.get('drought').sequence);
  assert.notDeepEqual(shapes.get('ghost').sequence, shapes.get('decoy').sequence);
});

test('attack weight follows the cast shoulder without moving the feet, depth or nameplate', () => {
  const w = createPracticeWorld({ heroIdx: 14, team: 0, coreMod: 0 });
  const m = w.getLocalMech(), { x, y } = m;
  for (const team of [0, 1]) {
    const pose = (left, reduced = false) => {
      Object.assign(m, { angle: 0, castAimAngle: 0, castAnimTimer: left });
      const fields = sceneForTeam(w, team);
      return heroActor(fields.mechs[0], { world: fields, reduced, time: 1, team });
    };
    const enter = pose(.22), up = pose(.18), hit = pose(.13), end = pose(0), still = pose(.13, true);
    close(enter.lean, 0);
    close(end.lean, 0);
    close(still.lean, 0);
    assert.ok(hit.lean * (team ? -1 : 1) > .04 && up.lean * hit.lean < 0);
    assert.equal(hit.pose, still.pose);
    for (const actor of [enter, up, hit, end, still]) {
      assert.deepEqual([actor.height, actor.nameHeight], [0, 0]);
      assert.deepEqual([m.x, m.y], [x, y]);
    }
  }
});
