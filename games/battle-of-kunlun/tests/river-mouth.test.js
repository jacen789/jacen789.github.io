import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_BUSHES, ARENA_NEUTRAL_CAMPS, ARENA_PORTALS, ARENA_TURRETS, HEAD_R, LANES,
  isInRiver, laneHalfWidth,
} from '../js/core/constants.js';
import { isWingfish, laneLength, laneProjection } from '../js/core/lanes.js';
import { isOnWater, teamPoint } from '../js/core/valley.js';
import { alertRadius } from '../js/core/wild-strike.js';
import { deployFormation } from '../js/engine/minions.js';
import { SimulationWorld } from '../js/engine/world.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const banks = ARENA_NEUTRAL_CAMPS.filter(c => c.kind === 'earth_boar' || c.kind === 'flood_ape');

test('each river ambush has a safe approach outside tower fire and every other camp', () => {
  assert.equal(banks.length, 4);
  for (const camp of banks) {
    const alert = alertRadius(camp);
    for (const lane of LANES) {
      assert.ok(Math.sqrt(laneProjection(camp, lane).offsetSq) > alert + laneHalfWidth(lane, camp) + HEAD_R);
    }
    for (const tower of ARENA_TURRETS) assert.ok(distance(tower, camp) > alert + tower.attackRange);
    for (const gate of ARENA_PORTALS) assert.ok(distance(gate, camp) > alert + gate.r);
    for (const other of ARENA_NEUTRAL_CAMPS) {
      if (other !== camp) assert.ok(distance(other, camp) > alert + alertRadius(other));
    }
    for (const bush of ARENA_BUSHES) assert.ok(distance(bush, camp) > bush.r + camp.r + HEAD_R);
  }
});

// No manufactured fields, forced aggro, instant casts or planting a thrower in
// the jungle. Start just inside an alert area and meet a full enemy file on
// its march. An empty, respawning camp is the control for the same manoeuvre.
function baitAtFord(team, hz, kind, alive) {
  const w = new SimulationWorld();
  const hero = w.startSolo({ heroIdx: 10, team, assist: false, aiEnabled: false });
  const boar = kind === 'earth_boar';
  const foot = boar ? teamPoint(1720, 1514, team) : teamPoint(1490, 1754, team);
  const camp = w.neutrals.filter(n => n.kind === kind)[team];
  assert.equal(isInRiver(foot.x, foot.y), boar);
  assert.ok(distance(camp, foot) < alertRadius(camp));
  Object.assign(w, { state: 'playing', mechs: [hero], minions: [], nextWave: Infinity, simTime: 20 });
  Object.assign(hero, foot, { spawnProtectTimer: 0, lastSpeed: 0 });
  if (!alive) Object.assign(camp, { alive: false, hp: 0, respawnTimer: camp.respawnCd });

  const tick = () => w.simulate(1 / hz);
  function walk(throttle, back = false) {
    hero.input.moveThrottle = hero.moveThrottle = throttle;
    hero.input.angle = hero.targetAngle = (boar ? 3 : -1) * Math.PI / 4 + (team + Number(back)) * Math.PI;
  }
  if (alive) {
    for (let i = 0; !camp.strike && i < 2 * hz; i++) tick();
    assert.ok(camp.strike && distance(camp.strike, foot) < 1);
  }
  walk(1);
  const steps = Math.round(.48 * hz);
  for (let i = 0; i < steps; i++) tick();
  walk(0);
  for (let i = 0; i < Math.round(.35 * hz); i++) tick();
  walk(1, true);
  for (let i = 0; i < steps; i++) tick();
  walk(0);
  tick();
  tick();
  assert.ok(distance(hero, foot) < 1);
  assert.equal(w.zones.some(z => z.originCamp === camp.id), alive);
  assert.equal(isOnWater(w, hero), alive ? !boar : boar);

  const lead = laneLength('mid') / 2 + (boar ? -95 : 95) + 108;
  deployFormation(w, 1 - team, lead);
  for (let i = 0; i < hz / 2 && !w.barrageArrows.length; i++) tick();
  const stone = w.barrageArrows[0];
  assert.equal(stone?.style, 'stone');
  const rear = w.minions.filter(m => m.ranged);
  assert.equal(rear.length, 1);
  assert.equal(stone.owner, rear[0].id);
  assert.equal(w.minions.filter(isWingfish).length, 2);
  assert.equal(w.minions.length, 5);
  for (let i = 0; i < Math.round(.2 * hz); i++) tick();
  assert.ok(w.barrageArrows.includes(stone));
  walk(1);
  for (let i = 0; i < hz && w.barrageArrows.includes(stone); i++) tick();
  assert.ok(!w.barrageArrows.includes(stone));
  assert.equal(hero.hp, hero.maxHp);
  assert.equal(Boolean(stone.skipped), alive ? !boar : boar);
  assert.ok(Math.abs(stone.dist - stone.maxRange) < .01);
}

test('[slow] ordinary wild strikes can both start and stop a skipped stone at real lane range', () => {
  for (const team of [0, 1]) for (const hz of [15, 60, 120]) {
    for (const kind of ['earth_boar', 'flood_ape']) {
      baitAtFord(team, hz, kind, false);
      baitAtFord(team, hz, kind, true);
    }
  }
});
