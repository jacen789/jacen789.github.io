import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_BASES, ARENA_BUSHES, ARENA_FOUNTAINS, ARENA_NEUTRAL_CAMPS, ARENA_OBSTACLES,
  ARENA_PORTALS, ARENA_TURRETS, BEAST_SPACING, HEAD_R, LANES, laneHalfWidth, WORLD_H, WORLD_W,
} from '../js/core/constants.js';
import { laneLength, lanePoint, laneProjection } from '../js/core/lanes.js';
import { lineBlockedByWalls } from '../js/core/math.js';
import { SimulationWorld } from '../js/engine/world.js';
import { RIDGE_PATHS } from '../js/render/ridges.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clear = (point, r) => !lineBlockedByWalls(point.x, point.y, point.x, point.y, ARENA_OBSTACLES, r);

test('successive guns leave distinct attack positions, a neutral ford and unguarded brush', () => {
  const guns = [...ARENA_BASES, ...ARENA_TURRETS];
  for (const gun of guns) {
    for (const next of guns) {
      if (gun === next) continue;
      const space = distance(gun, next) - gun.attackRange - next.attackRange;
      assert.ok(space >= (gun.team === next.team ? 10 : 2 * BEAST_SPACING), [gun.id, next.id, space].join('/'));
    }
    for (const point of [...ARENA_BUSHES, ...ARENA_NEUTRAL_CAMPS, ...ARENA_PORTALS]) {
      assert.ok(distance(gun, point) >= gun.attackRange + point.r + HEAD_R, [gun.id, point.id].join('/'));
    }
  }
  for (const tower of ARENA_TURRETS) {
    assert.ok(laneProjection(tower, tower.lane).offsetSq < 1e-6);
    const opposite = ARENA_TURRETS.find(t => t.team !== tower.team && t.role === tower.role &&
      t.x === WORLD_W - tower.x && t.y === WORLD_H - tower.y);
    assert.equal(opposite?.attackRange, tower.attackRange);
  }
});

test('each stone curb, camp, gate and hiding place stays clear of the baked ridges', () => {
  assert.equal(RIDGE_PATHS.length, ARENA_OBSTACLES.length);
  for (const o of ARENA_OBSTACLES) {
    const points = [...RIDGE_PATHS[o.id].matchAll(/(\d+) (\d+)/g)];
    assert.ok(points.some(([, x, y]) => distance(o, { x, y }) < o.r * 2), 'missing ridge ' + o.id);
  }
  for (const lane of LANES) {
    for (let along = 0; along <= laneLength(lane); along += 4) {
      const p = lanePoint(lane, 0, along);
      assert.ok(clear(p, laneHalfWidth(lane, p) + HEAD_R), [lane, along].join('/'));
    }
  }
  for (const p of [...ARENA_NEUTRAL_CAMPS, ...ARENA_BUSHES, ...ARENA_PORTALS]) {
    assert.ok(clear(p, p.r + HEAD_R), p.id);
  }
});

test('both starts fit all ten beasts without a wall, pad or neighbour moving their feet', () => {
  for (const team of [0, 1]) for (const assist of [true, false]) {
    const world = new SimulationWorld();
    world.startSolo({ team, heroIdx: 7, assist, aiEnabled: false });
    assert.equal(world.mechs.length, 10);
    for (const u of world.mechs) {
      assert.ok(clear(u, BEAST_SPACING / 2));
      assert.ok(Math.min(u.x, u.y, WORLD_W - u.x, WORLD_H - u.y) > HEAD_R);
      if (!assist) assert.ok(distance(u, ARENA_FOUNTAINS[u.team]) < ARENA_FOUNTAINS[u.team].r);
      for (const s of world.structures) assert.ok(distance(s, u) > s.r + BEAST_SPACING / 2);
      for (const v of world.mechs) if (u !== v) assert.ok(distance(u, v) >= BEAST_SPACING);
    }
  }
});
