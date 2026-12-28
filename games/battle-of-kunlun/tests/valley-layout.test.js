import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_BASES, ARENA_BUSHES, ARENA_FOUNTAINS, ARENA_NEUTRAL_CAMPS, ARENA_OBSTACLES,
  ARENA_PORTALS, ARENA_TURRETS, BEAST_SPACING, HEAD_R, LANES, laneHalfWidth, WORLD_H, WORLD_W,
} from '../js/core/constants.js';
import { laneLength, lanePoint, laneProjection } from '../js/core/lanes.js';
import { lineBlockedByWalls } from '../js/core/math.js';
import { SimulationWorld } from '../js/engine/world.js';
import { readFileSync } from 'node:fs';
import { RIDGE_LEVELS, RIDGE_STEP, prepareRidges, ridgeRegions } from '../js/render/ridges.js';

const { sections: ridges } = JSON.parse(readFileSync(new URL('../art/relief.json', import.meta.url), 'utf8'));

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
  for (const wall of ARENA_OBSTACLES) {
    assert.ok(ridges.some(section => {
      const x = Math.round((wall.x - section.x) / RIDGE_STEP);
      const y = Math.round((wall.y - section.y) / RIDGE_STEP);
      return RIDGE_LEVELS.indexOf(section.closed[y]?.[x]) > 0;
    }), 'missing ridge ' + wall.id);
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

test('the projected ridges have a clear contour border and a matching cut at every seam', () => {
  const seams = ridges.filter(s => s.bit).map(s => s.bit);
  assert.deepEqual(seams.sort((a, b) => a - b), [1, 2, 4, 8, 16, 32, 64, 128]);
  for (const section of ridges) {
    assert.equal(Boolean(section.bit), Boolean(section.open));
    if (section.bit) assert.equal(section.closed.length, section.open.length);
    for (const rows of [section.closed, section.open].filter(Boolean)) {
      assert.equal(rows[0] + rows.at(-1), '');
      for (const row of rows) {
        assert.ok(row.length < section.width && (!row || row[0] === '0'));
        assert.ok([...row].every(symbol => RIDGE_LEVELS.includes(symbol)));
      }
    }
  }
});

test('late relief can retry after malformed data and two pilots share a single load', async () => {
  const response = data => ({ ok: true, json: () => data });
  assert.equal(ridgeRegions.length, 0);
  assert.equal(await prepareRidges(() => ({ ok: false })), false);
  const incomplete = { step: RIDGE_STEP, sections: [ridges[0], { ...ridges[1], closed: ['A'] }] };
  assert.equal(await prepareRidges(() => response(incomplete)), false);
  assert.equal(ridgeRegions.length, 0);
  let reads = 0;
  const read = url => {
    reads++;
    assert.ok(url.pathname.endsWith('/art/relief.json'));
    return response(JSON.parse(readFileSync(url, 'utf8')));
  };
  assert.deepEqual(await Promise.all([prepareRidges(read), prepareRidges(read)]), [true, true]);
  assert.equal(reads, 1);
  assert.equal(ridgeRegions.length, ridges.length);
});
