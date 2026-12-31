import test from 'node:test';
import assert from 'node:assert/strict';
import { EYE_HEIGHT, RIDGE_TRAILS } from '../../../shared/kunlun-map.js';
import {
  ARENA_OBSTACLES, ARENA_TURRETS, BEAST_SPACING, HEAD_R, HERO_ROSTER, STONE_SOURCE, WORLD_H, WORLD_W,
} from '../js/core/constants.js';
import { lineBlockedByWalls, nearbyRidges, pointToSegmentDistSq, sightBlocked } from '../js/core/math.js';
import { passObstacles } from '../js/core/mountain-passes.js';
import { onTowerRoad, towerRoadArcs } from '../js/core/lanes.js';
import { getSkillAimSpec, shotEnd, volleyPath } from '../js/core/skill-targeting.js';
import { projectileHeight } from '../js/core/flight.js';
import { hiddenFrom } from '../js/core/team-sight.js';
import { acceptSignal } from '../js/engine/team-signals.js';
import { SimulationWorld } from '../js/engine/world.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { encodeWorldSnapshot, GuestSyncState } from '../js/net/sync.js';
import { decodeStateBin, encodeStateBin } from '../js/net/codec-snapshot.js';
import { observedField } from '../js/render/scouting.js';

test('short lookout rays and steering fans retain every reachable ridge in order after a breach', () => {
  const radius = 195 + HEAD_R + 10 + 28;
  const custom = [{ x: 500, y: 540, r: 24 }];
  assert.equal(nearbyRidges(custom, 520, 535, radius), custom);
  for (const mask of [0, 1, 2, 255]) {
    const all = passObstacles(mask);
    const plain = all.slice();
    assert.equal(nearbyRidges(all, 1800, 1800, 800), all);
    assert.equal(nearbyRidges(all, -1, 640, radius), all);
    assert.ok(nearbyRidges(all, 1800, 1800, radius).length < all.length);
    for (const x of [0, 319.99, 320, 1759, 1920, 3210, WORLD_W]) {
      for (const y of [312, 640, 1788, 1920, WORLD_H]) {
        const within = s => pointToSegmentDistSq(x, y, s.x1, s.y1, s.x2, s.y2) <= (radius + s.r) ** 2;
        assert.deepEqual(nearbyRidges(all, x, y, radius).filter(within), all.filter(within));
        for (const [a, b] of [[-80, 300], [200, -300], [0, 0], [720, 630]]) {
          assert.equal(sightBlocked(x, y, x + a, y + b, all), sightBlocked(x, y, x + a, y + b, plain));
        }
      }
    }
  }
});

test('each height has a matching footprint on the far bank and the detours take a body in either direction', () => {
  const seen = new Set();
  for (const b of ARENA_OBSTACLES) {
    seen.add(b.height);
    const opposite = ARENA_OBSTACLES[b.id ^ 1];
    assert.deepEqual([b.x + opposite.x, b.y + opposite.y, b.r, b.height],
      [WORLD_W, WORLD_H, opposite.r, opposite.height]);
    const a = Math.atan2(b.y2 - b.y1, b.x2 - b.x1);
    const dx = 103 * Math.sin(a), dy = -103 * Math.cos(a);
    const ray = [b.x - dx, b.y - dy, b.x + dx, b.y + dy, [b]];
    assert.ok(lineBlockedByWalls(...ray));
    assert.equal(sightBlocked(...ray), b.height >= EYE_HEIGHT);
  }
  assert.equal(seen.size, 3);
  for (const path of RIDGE_TRAILS) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      assert.ok(!lineBlockedByWalls(a.x, a.y, b.x, b.y, ARENA_OBSTACLES, BEAST_SPACING / 2),
        'blocked trail ' + a.x + ',' + a.y);
    }
  }
});

test('a teammate reaches a rally beyond a live gate by the cliff, both ways and in either half', () => {
  for (const team of [1, 0]) for (const forward of [true, false]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 6, rosterSeed: 12, assist: false });
    const runner = w.mechs.find(m => m.kind === 'bot' && m.team === team && m.role === 'mage');
    const bank = (x, y) => team ? { x, y } : { x: WORLD_W - x, y: WORLD_H - y };
    const entry = bank(214, 1370), exit = bank(245, 2110);
    const start = forward ? entry : exit, goal = forward ? exit : entry;
    const angle = Math.sign(goal.y - start.y) * Math.PI / 2;
    const midway = bank(90, 1770);
    Object.assign(w, { simTime: 54, mechs: [pilot, runner], neutrals: [], minions: [], nextWave: Infinity,
      portals: [], awaitingPilot: false, pendingSpawns: [] });
    Object.assign(runner, start, { angle, targetAngle: angle, spawnProtectTimer: 0 });
    Object.assign(pilot, bank(400, 2200));
    assert.ok(acceptSignal(w, pilot, { kind: 'rally', ...goal }));
    let outside = false;
    for (let i = 0; i < 140; i++) {
      const { x, y } = runner;
      w.simulate(1 / 30);
      assert.ok(!lineBlockedByWalls(x, y, runner.x, runner.y, w.obstacles, HEAD_R));
      if (Math.hypot(runner.x - midway.x, runner.y - midway.y) < 26) outside = true;
    }
    assert.ok(outside);
    assert.equal(runner.hp, runner.maxHp);
    assert.ok(Math.hypot(runner.x - goal.x, runner.y - goal.y) < 110);
  }
});

test('a firing arc follows the real curve on both sides of every gate', () => {
  for (const gate of ARENA_TURRETS) {
    const arcs = towerRoadArcs(gate);
    assert.equal(arcs.length, 2);
    for (let deg = -180; deg < 180; deg++) {
      const a = deg * Math.PI / 180;
      const marked = arcs.some(([lo, hi]) => {
        const da = a - (lo + hi) / 2;
        return Math.abs(Math.atan2(Math.sin(da), Math.cos(da))) <= (hi - lo) / 2;
      });
      assert.equal(marked, onTowerRoad(gate, {
        x: gate.x + gate.attackRange * Math.cos(a), y: gate.y + gate.attackRange * Math.sin(a),
      }), gate.id + ' ' + deg);
    }
  }
});

test('a low lip admits sight but not a flat shot, with the same result in a guest view', () => {
  for (const team of [0, 1]) for (const height of [38, 80, 136]) {
    const players = [{ id: 0, team: 1 - team, heroIdx: 2 }, { id: 1, team, heroIdx: 1 }];
    const make = localPlayerId => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId, rosterSeed: 33 });
      w.state = 'playing';
      w.bushes = [];
      w.obstacles = [{ x1: 1800, x2: 1800, y1: 1650, y2: 1950, r: 32, height }];
      return w;
    };
    const host = make(0), guest = make(1);
    const sign = team ? -1 : 1;
    for (const m of host.mechs) Object.assign(m, {
      x: 1800 + (m.team === team ? -1 : 1) * 173 * sign, y: 1800,
      combatDelay: 0, spawnProtectTimer: 0, ghostTimer: 0,
    });
    const foe = host.mechs.find(m => m.team !== team);
    assert.equal(hiddenFrom(host, foe, team), height >= EYE_HEIGHT);
    assert.ok(shotEnd(host, foe, sign > 0 ? Math.PI : 0, 345, 7, false).hit);
    const opts = { includeSlow: true };
    const world = encodeWorldSnapshot(host, opts, 1);
    const bytes = encodeStateBin({ meta: { round: 1, tick: 2 }, world }, opts);
    new GuestSyncState().applyWorldToSimulation(guest, decodeStateBin(bytes).world, { localId: 1, dt: .04 });
    for (const w of [host, guest]) {
      assert.equal(observedField(w, team).mechs.some(m => m.team !== team), height < EYE_HEIGHT);
    }
  }
});

function ridge(x, r, height) {
  return { x1: x, x2: x, y1: 300, y2: 700, r, height };
}

test('both lips matter on ascent, descent and a recheck halfway through a flight', () => {
  const lob = { loft: 98, maxRange: 585 };
  const stone = { ownerIdx: STONE_SOURCE, maxRange: 234, speed: 480 };
  for (const sign of [-1, 1]) {
    const x = sign === 1 ? 500 : 3100;
    function fire(shot, distance, radius, h, dist = 0) {
      const route = { obstacles: [ridge(x + distance * sign, radius, h)] };
      return shotEnd(route, { ...shot, x: x + dist * sign, y: 500, dist }, sign === 1 ? 0 : Math.PI,
        shot.maxRange - dist, 14, false);
    }
    assert.ok(!fire(stone, 114, 21, 38).hit);
    assert.ok(fire(stone, 114, 32, 80).hit);
    assert.ok(fire({ ...stone, skipped: true, maxRange: 102, speed: 360 }, 53, 21, 38).hit);
    assert.ok(fire(lob, 60, 32, 80).hit);
    assert.ok(!fire(lob, 210, 32, 80).hit);
    assert.ok(fire(lob, 210, 40, 136).hit);
    assert.ok(!fire(lob, 435, 21, 80).hit);
    const thick = fire(lob, 435, 45, 80);
    assert.ok(thick.hit && thick.dist > 435);
    assert.ok(Math.abs(projectileHeight(lob, thick.dist) - (80 + 14 * .45)) < .01);
    assert.ok(Math.abs(fire(lob, 435, 45, 80, 200).dist + 200 - thick.dist) < .01);
  }
});

test('real lob previews and both live feathers reclip to a mountain repaired in flight', () => {
  const heroIdx = HERO_ROSTER.findIndex(h => h.skills.some(s => s.loft));
  const slot = HERO_ROSTER[heroIdx].skills.findIndex(s => s.loft);
  const skill = HERO_ROSTER[heroIdx].skills[slot];
  const w = new SimulationWorld();
  const m = w.startSolo({ heroIdx, rosterSeed: 35 });
  Object.assign(m, { x: 600, y: 500, spawnProtectTimer: 0 });
  Object.assign(w, { mechs: [m], minions: [], obstacles: [], structures: [], neutrals: [] });
  const spec = getSkillAimSpec(m, slot, w);
  assert.ok(activateHeroSkill(w, m, slot, 0));
  stepBarrageArrows(w, .2);
  assert.equal(w.barrageArrows.length, skill.count);
  for (const shot of w.barrageArrows) assert.equal(shot.stopDist, shot.maxRange);
  w.obstacles = [ridge(600 + 24 + 435, 45, 80)];
  w.openPasses ^= 1;
  stepBarrageArrows(w, .02);
  for (const [i, shot] of w.barrageArrows.entries()) {
    const guide = volleyPath(w, m, skill, 0, i, skill.count, spec.range);
    const end = shotEnd(w, guide, guide.angle, guide.range, skill.radius, spec.wallPierce);
    assert.ok(end.hit && end.dist > 435);
    assert.ok(Math.abs(shot.stopDist - end.dist) < .01);
  }
});
