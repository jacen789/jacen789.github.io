import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_BUSHES, ARENA_OBSTACLES, HERO_ROSTER } from '../js/core/constants.js';
import { lineBlockedByWalls, sightBlocked } from '../js/core/math.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { teamPoint } from '../js/core/valley.js';
import { isOnWater, soilSlip } from '../js/core/water-surface.js';
import { SimulationWorld } from '../js/engine/world.js';
import { acceptSignal } from '../js/engine/team-signals.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { stepUnitDash } from '../js/engine/unit-motion.js';
import { collectLocalThreats, createThreatScratch } from '../js/engine/ai-perception.js';
import { pickBestAngle } from '../js/engine/ai-steering.js';
import { readGround } from '../js/engine/terrain-tactics.js';

function at(p, a, d) {
  return { x: p.x + d * Math.cos(a), y: p.y + d * Math.sin(a) };
}

function place(unit, point, angle) {
  Object.assign(unit, point, { angle, targetAngle: angle, dirX: Math.cos(angle),
    dirY: Math.sin(angle), lastSpeed: 0, spawnProtectTimer: 0 });
}

function valley(team, heroIdx = 3) {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx, team, rosterSeed: 90, assist: false });
  const mate = w.mechs.find(m => m.team === team && m !== me);
  const foe = w.mechs.find(m => m.team !== team);
  Object.assign(w, { state: 'playing', mechs: [me], neutrals: [], fountains: [], structures: [],
    minions: [], simTime: 32, nextWave: Infinity, portals: [], weather: updateMatchWeather({}, 6) });
  Object.assign(me, { kind: 'bot', skillCooldowns: [0, 0, 0] });
  return { w, me, mate, foe };
}

for (const team of [0, 1]) {
  test('a rally across a ridge skips the detour with a safe, legal vault, team ' + team, () => {
    const { w, me, mate } = valley(team);
    const wall = ARENA_OBSTACLES[0];
    const center = teamPoint(wall.x, wall.y, team);
    const a = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1) + Math.PI / 2 + team * Math.PI;
    const start = at(center, a, -72), goal = at(center, a, 284);
    w.mechs.push(mate);
    mate.kind = 'local';
    place(me, start, a);
    place(mate, at(center, a, 380), a);
    acceptSignal(w, mate, { kind: 'rally', x: Math.round(goal.x), y: Math.round(goal.y) });
    me.skillCooldowns[0] = 4;
    assert.notEqual(w.ai.decideForMech(w, me).reason, '越岭抄近');
    me.skillCooldowns[0] = 0;
    w.ai.reset();
    const plan = w.ai.decideForMech(w, me);
    assert.equal(plan.reason, '越岭抄近');
    assert.ok(plan.skill1);
    activateHeroSkill(w, me, 0, plan.skillAim1, plan.skillDistance1);
    stepUnitDash(w, me, .3);
    assert.ok(lineBlockedByWalls(me.x, me.y, start.x, start.y, w.obstacles));
    assert.ok(Math.hypot(me.x - goal.x, me.y - goal.y) < 146);
  });

  test('approach a visible opponent through live cover, never home in on a hidden one, team ' + team, () => {
    const { w, me, foe } = valley(team);
    w.mechs.push(foe);
    const grass = ARENA_BUSHES[0];
    place(me, teamPoint(grass.x - 156, grass.y - 45, team), team * Math.PI);
    place(foe, teamPoint(grass.x + 300, grass.y - 45, team), (1 - team) * Math.PI);
    const plan = w.ai.decideForMech(w, me);
    assert.equal(plan.reason, '沿草接近');
    assert.equal(plan.attack, false);
    // No gap closer ready. Actually cross the edge, then lose contact.
    Object.assign(me, { skillCooldowns: [5, 5, 5], abilityCooldown: 5 });
    Object.assign(foe, { kind: 'remote', input: { throttle: 0 } });
    for (let i = 0; i < 24 && !w.isMechInBush(me); i++) w.simulate(1 / 30);
    assert.ok(w.isMechInBush(me) && w.isMechStealthedFrom(me, 1 - team));
    place(me, teamPoint(grass.x - 156, grass.y - 45, team), team * Math.PI);
    w.hasSight = () => false;
    w.ai.reset();
    assert.notEqual(w.ai.decideForMech(w, me).reason, '沿草接近');
  });

  test('compare actual landing surfaces along the assigned route, team ' + team, () => {
    function bend(x, y, heading, heroIdx, reason, rival, kiting = false) {
      const { w, me, foe } = valley(team, heroIdx);
      const a = heading + team * Math.PI;
      place(me, teamPoint(x, y, team), a);
      if (rival != null) {
        w.mechs.push(foe);
        Object.assign(foe, { heroIdx: rival, ownSkill: HERO_ROSTER[rival].skill, role: HERO_ROSTER[rival].role });
        place(foe, kiting ? teamPoint(811, 1550, team) : at(me, a, -244), a);
      }
      const threats = collectLocalThreats(createThreatScratch(), w, me, me.x, me.y, 320);
      const retreat = rival != null && !kiting;
      const plan = { target: { ...at(me, a, 690), dist: 690, kind: retreat ? 'fountain' : 'escort' },
        desiredAngle: a, kiting, nearestOpp: threats.enemies[0], nearestOppDist: threats.enemies[0]?.dist ?? Infinity };
      readGround(w, me, HERO_ROSTER[heroIdx], plan, threats, retreat);
      const step = pickBestAngle(me.x, me.y, a, a, 3600, 3600, false, threats, [], {}, 16, 1, w.obstacles);
      assert.equal(step.terrain, reason);
      assert.ok(Math.cos(step.angle - a) > .68);
      const d = reason === '绕开松土' ? 195 : 118;
      return { w, foe, direct: at(me, a, d), foot: at(me, step.angle, d) };
    }
    const silt = bend(3032, 2286, Math.PI * 5 / 4, 4, '绕开松土');
    assert.ok(soilSlip(silt.w, silt.foot) > soilSlip(silt.w, silt.direct));
    for (const [idx, why] of [[15, '借水赶路'], [8, '借水起飞']]) {
      const ford = bend(705, 976, 0, idx, why);
      assert.ok(!isOnWater(ford.w, ford.direct) && isOnWater(ford.w, ford.foot));
    }
    const bank = bend(775, 1096, Math.PI * 7 / 4, 11, '离水避击', 4);
    assert.ok(isOnWater(bank.w, bank.direct) && !isOnWater(bank.w, bank.foot));
    const wall = ARENA_OBSTACLES[8];
    const { w, foe, foot } = bend(648, 1510, Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1), 5, '隔岩还击', 1, true);
    assert.ok(lineBlockedByWalls(foe.x, foe.y, foot.x, foot.y, w.obstacles));
    assert.ok(!sightBlocked(foe.x, foe.y, foot.x, foot.y, w.obstacles));
  });
}

test('a water-borne cast can aim across the ridge while retreating, only with real water and sight', () => {
  for (const team of [0, 1]) {
    const { w, me, foe } = valley(team, 1);
    const wall = ARENA_OBSTACLES[8];
    const a = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1) + Math.PI / 2;
    place(me, at(wall, a, -168), a + Math.PI);
    place(foe, at(wall, a, 168), a);
    w.mechs.push(foe);
    Object.assign(me, { skillCooldowns: [0, 3, 3], attackCd: .6 });
    const read = () => {
      w.ai.reset();
      return w.ai.decideForMech(w, me);
    };
    assert.ok(w.hasSight(team, foe));
    assert.ok(lineBlockedByWalls(me.x, me.y, foe.x, foe.y, w.obstacles));
    assert.ok(!isOnWater(w, me) && !read().skill1);
    const pool = { x: me.x, y: me.y, team: -1, delay: 0, life: 5, radius: 80, kind: 'flood' };
    w.zones.push(pool);
    const shot = read();
    assert.ok(shot.skill1 && Math.cos(shot.skillAim1 - a) > .99);
    w.zones.push({ ...pool, kind: 'bank' });
    assert.ok(!read().skill1);
    w.zones.pop();
    w.hasSight = (viewer, point) => point !== pool;
    assert.ok(!read().skill1);
    w.hasSight = (viewer, point) => point !== foe;
    assert.ok(!read().skill1);
  }
});
