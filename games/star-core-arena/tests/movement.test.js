import test from 'node:test';
import assert from 'node:assert/strict';

import { HEAD_R, SNAKE_BASE_SPEED, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { SimulationWorld } from '../js/engine/world.js';
import { respawnHumanSnake } from '../js/engine/combat.js';
import { stepSnakeTurnAndMove } from '../js/engine/unit.js';
import { findAutoAimAngle } from '../js/engine/skills.js';
import { findBasicAttackAngle } from '../js/engine/basic-attack.js';
import { ArenaAI } from '../js/engine/ai.js';

test('human hero starts stationary and remains still without movement input', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalSnake();

  assert.ok(local, 'local snake should exist');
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
  const local = world.getLocalSnake();
  world.snakes = [local];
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
  const local = world.getLocalSnake();

  local.x = 1200;
  local.y = 1200;
  local.angle = 0;

  const fullStartX = local.x;
  stepSnakeTurnAndMove(local, 0.2, SNAKE_BASE_SPEED, { frosted: false, slowMult: 1 }, 0, 1);
  const fullDist = local.x - fullStartX;
  assert.ok(fullDist > 20, 'full throttle should move significantly');

  const halfStartX = local.x;
  stepSnakeTurnAndMove(local, 0.2, SNAKE_BASE_SPEED, { frosted: false, slowMult: 1 }, 0, 0.5);
  const halfDist = local.x - halfStartX;
  assert.ok(Math.abs(halfDist - fullDist * 0.5) < 0.5, 'half throttle should move ~half distance');

  const stopX = local.x;
  const stopY = local.y;
  stepSnakeTurnAndMove(local, 0.2, SNAKE_BASE_SPEED, { frosted: false, slowMult: 1 }, Math.PI / 2, 0);
  assert.equal(local.x, stopX);
  assert.equal(local.y, stopY);
  assert.equal(local.lastSpeed, 0);
});

test('human boundary clamping slides smoothly along arena edges without taking wall damage', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalSnake();
  world.snakes = [local];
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

test('respawnHumanSnake resets movement throttle and speed to stationary', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalSnake();
  local.moveThrottle = 1;
  local.lastSpeed = 200;
  local.input.moveThrottle = 1;

  respawnHumanSnake(world, local, '测试复活');
  assert.equal(local.moveThrottle, 0);
  assert.equal(local.lastSpeed, 0);
  assert.equal(local.input.moveThrottle, 0);
});

test('stationary targets produce zero velocity lead in auto-aim and AI intercept', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: 0, aiEnabled: false });
  const local = world.getLocalSnake();
  const enemy = world.snakes.find((s) => s.team !== local.team);
  assert.ok(enemy);
  world.snakes = [local, enemy];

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
  const plan = ai.decideForSnake(world, local, { recomputeSteer: true });
  assert.ok(plan && Number.isFinite(plan.angle));
});
