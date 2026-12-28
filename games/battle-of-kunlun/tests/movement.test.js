import test from 'node:test';
import assert from 'node:assert/strict';

import { ARENA_FOUNTAINS, BEAST_SPACING, HEAD_R, MECH_BASE_SPEED, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { SimulationWorld } from '../js/engine/world.js';
import { markMechDeadForRespawn, respawnHumanMech } from '../js/engine/combat.js';
import { getFountainSpawnPoint } from '../js/core/valley.js';
import { computeMechSpeed, stepMechTurnAndMove } from '../js/engine/unit.js';
import { findAutoAimAngle } from '../js/engine/skills.js';
import { findBasicAttackAngle } from '../js/engine/basic-attack.js';
import { ArenaAI } from '../js/engine/ai.js';

test('human hero starts stationary and remains still without movement input', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalMech();

  assert.ok(local, 'local mech should exist');
  assert.equal(local.moveThrottle, 0);
  assert.equal(local.lastSpeed, 0);
  assert.equal(local.input.moveThrottle, 0);

  const startX = local.x;
  const startY = local.y;
  for (let i = 0; i < 30; i++) {
    world.simulate(1 / 60);
  }
  assert.equal(local.x, startX);
  assert.equal(local.y, startY);
  assert.equal(local.lastSpeed, 0);
});

test('human hero can turn in place without moving forward', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalMech();
  world.mechs = [local];
  const startX = local.x;
  const startY = local.y;
  const initialAngle = local.angle;

  local.targetAngle = initialAngle + 1.2;
  local.moveThrottle = 0;
  for (let i = 0; i < 12; i++) {
    world.simulate(1 / 60);
  }

  assert.equal(local.x, startX);
  assert.equal(local.y, startY);
  assert.notEqual(local.angle, initialAngle);
});

test('holding movement moves proportionally to throttle and releasing stops immediately', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalMech();

  local.x = 1200;
  local.y = 1200;
  local.angle = 0;

  const fullStartX = local.x;
  stepMechTurnAndMove(local, 0.2, MECH_BASE_SPEED, { frosted: false, slowMult: 1 }, 0, 1);
  const fullDist = local.x - fullStartX;
  assert.ok(fullDist > 20, 'full throttle should move significantly');

  const halfStartX = local.x;
  stepMechTurnAndMove(local, 0.2, MECH_BASE_SPEED, { frosted: false, slowMult: 1 }, 0, 0.5);
  const halfDist = local.x - halfStartX;
  assert.ok(Math.abs(halfDist - fullDist * 0.5) < 0.5, 'half throttle should move ~half distance');

  const stopX = local.x;
  const stopY = local.y;
  stepMechTurnAndMove(local, 0.2, MECH_BASE_SPEED, { frosted: false, slowMult: 1 }, Math.PI / 2, 0);
  assert.equal(local.x, stopX);
  assert.equal(local.y, stopY);
  assert.equal(local.lastSpeed, 0);
});

test('human boundary clamping slides smoothly along arena edges without taking wall damage', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalMech();
  world.mechs = [local];
  local.x = WORLD_W - HEAD_R - 6;
  local.y = WORLD_H * 0.5;
  local.hp = local.maxHp;

  const startY = local.y;
  local.targetAngle = Math.PI * 0.25; // down-right into right wall
  local.moveThrottle = 1;
  for (let i = 0; i < 20; i++) {
    world.simulate(1 / 60);
  }

  assert.equal(local.x, WORLD_W - HEAD_R - 6);
  assert.ok(local.y > startY, 'should slide smoothly along vertical boundary');
  assert.equal(local.hp, local.maxHp, 'sliding on boundary should not deal wall damage');
});

test('respawnHumanMech resets movement throttle and speed to stationary', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalMech();
  local.moveThrottle = 1;
  local.lastSpeed = 200;
  local.input.moveThrottle = 1;

  respawnHumanMech(world, local, '测试复活');
  assert.equal(local.moveThrottle, 0);
  assert.equal(local.lastSpeed, 0);
  assert.equal(local.input.moveThrottle, 0);
});

test('stationary targets produce zero velocity lead in auto-aim and AI intercept', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: 0, aiEnabled: false });
  const local = world.getLocalMech();
  const enemy = world.mechs.find((s) => s.team !== local.team);
  assert.ok(enemy);
  world.mechs = [local, enemy];

  local.x = 1000;
  local.y = 1000;
  enemy.x = 1300;
  enemy.y = 1000;
  enemy.dirX = 0;
  enemy.dirY = 1;
  enemy.lastSpeed = 0;
  enemy.ghostTimer = 0;
  enemy.spawnProtectTimer = 0;

  const skillAng = findAutoAimAngle(world, local, 500, 740);
  const basicAng = findBasicAttackAngle(world, local, 500, 940);
  assert.ok(Math.abs(skillAng) < 1e-6, 'findAutoAimAngle should aim directly at stationary enemy');
  assert.ok(Math.abs(basicAng) < 1e-6, 'findBasicAttackAngle should aim directly at stationary enemy');

  const ai = new ArenaAI();
  enemy.kind = 'human';
  enemy.speed = 0;
  const plan = ai.decideForMech(world, local, { recomputeSteer: true });
  assert.ok(plan && Number.isFinite(plan.angle));
});

test('both fountain formations let a held diagonal pass the crystal and tower without steering assistance', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 2 });
    const f = ARENA_FOUNTAINS[team];
    const occupied = [];
    for (let slot = 0; slot < 5; slot++) {
      const point = getFountainSpawnPoint(team, slot);
      assert.ok(Math.hypot(point.x - f.x, point.y - f.y) + HEAD_R <= f.r);
      assert.ok(occupied.every(o => Math.hypot(point.x - o.x, point.y - o.y) >= BEAST_SPACING));
      occupied.push(point);
      Object.assign(pilot, point, { spawnProtectTimer: 0 });
      const travel = Math.hypot(WORLD_W / 2 - point.x, WORLD_H / 2 - point.y);
      for (let frame = 0; frame < Math.ceil(travel * 30 / MECH_BASE_SPEED); frame++) {
        stepMechTurnAndMove(pilot, 1 / 30, MECH_BASE_SPEED, null, point.angle, 1, w.structures);
      }
      assert.ok(Math.hypot(pilot.x - WORLD_W / 2, pilot.y - WORLD_H / 2) < 440, 'clear route to the ford');
    }
  }
});

test('the line-up is separated before the first tick, including six full spawn slots and an occupied aisle', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    w.startSolo({ team, heroIdx: 2 });
    for (const a of w.mechs) for (const b of w.mechs) {
      if (a !== b) assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= BEAST_SPACING);
    }
    const seats = Array.from({ length: 6 }, (_, i) => getFountainSpawnPoint(team, i));
    const f = ARENA_FOUNTAINS[team];
    const claimed = [0, 1, 4, 5].map((i, j) => ({
      x: (seats[i].x + seats[2 + j % 2].x) / 2,
      y: (seats[i].y + seats[2 + j % 2].y) / 2,
    }));
    claimed.push(f);
    const next = getFountainSpawnPoint(team, 0, claimed);
    assert.ok(Math.hypot(next.x - f.x, next.y - f.y) <= f.r);
    assert.ok(claimed.every(p => Math.hypot(next.x - p.x, next.y - p.y) >= BEAST_SPACING));
  }
});

test('simultaneous returns use different spots at home, including a replacement bot', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0, heroIdx: 2 });
  const ally = w.mechs.find(m => m.team === pilot.team && m !== pilot);
  const missing = w.mechs.find(m => m.team === pilot.team && m !== pilot && m !== ally);
  w.mechs.splice(w.mechs.indexOf(missing), 1);
  w.queueBotRespawn(missing.heroIdx, missing.team, .01);
  for (const actor of [pilot, ally]) markMechDeadForRespawn(w, actor);
  for (const actor of [pilot, ally]) respawnHumanMech(w, actor);
  w.simulate(.02);
  const replacement = w.mechs.find(m => m.team === missing.team && m.heroIdx === missing.heroIdx);
  assert.ok(replacement);
  const f = ARENA_FOUNTAINS[pilot.team];
  const squad = [pilot, ally, replacement];
  for (const actor of squad) {
    assert.ok(Math.hypot(actor.x - f.x, actor.y - f.y) < f.r);
    for (const other of squad) {
      if (actor !== other) assert.ok(Math.hypot(actor.x - other.x, actor.y - other.y) >= BEAST_SPACING - 1e-6);
    }
  }
});

test('an exact frontal approach skirts the friendly tree without a speed gain or an enemy shortcut', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 2 });
    const tree = w.bases[team];
    const sign = team ? -1 : 1;
    const angle = Math.atan2(-sign, sign);
    const radius = tree.r + HEAD_R;
    const start = { x: tree.x - radius * Math.cos(angle), y: tree.y - radius * Math.sin(angle) };
    for (const friendly of [false, true]) {
      Object.assign(pilot, start, { angle, spawnProtectTimer: 0 });
      for (let i = 0; i < 65; i++) {
        const { x, y } = pilot;
        stepMechTurnAndMove(pilot, 1 / 30, MECH_BASE_SPEED, null, angle, 1, [{ ...tree, team: friendly ? team : 1 - team }]);
        assert.ok(Math.hypot(pilot.x - tree.x, pilot.y - tree.y) >= radius - .001);
        assert.ok(Math.hypot(pilot.x - x, pilot.y - y) <= computeMechSpeed(pilot, MECH_BASE_SPEED, null) / 30 + .001);
      }
      const forward = (pilot.x - tree.x) * Math.cos(angle) + (pilot.y - tree.y) * Math.sin(angle);
      if (friendly) assert.ok(forward > radius);
      else assert.ok(forward <= -radius + .001);
    }
  }
});
