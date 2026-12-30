import test from 'node:test';
import assert from 'node:assert/strict';
import { BEAST_SPACING, HEAD_R } from '../js/core/constants.js';
import { lineBlockedByWalls } from '../js/core/math.js';
import { retreatBearing } from '../js/core/siege.js';
import { collectLocalThreats, createThreatScratch } from '../js/engine/ai-perception.js';
import { nearLiveGun, pickBestAngle } from '../js/engine/ai-steering.js';
import { towerFooting, veilStep } from '../js/engine/tower-footing.js';

function approach(obstacles = []) {
  const gun = { kind: 'turret', lane: 'mid', id: 'gate', x: 1000, y: 1000, attackRange: 270, r: 52, team: 1 };
  const world = { structures: [gun], obstacles, simTime: 20 };
  const unit = { id: 'scout', team: 0, x: 1000, y: 672.5 };
  const state = {}, threats = { blockers: [], allies: [] };
  const plan = { target: { kind: 'intercept' }, kiting: true };
  const step = (turn = 0, warning = null, inReach = true) => {
    const angle = Math.atan2(gun.y - unit.y, gun.x - unit.x) + turn;
    const footing = towerFooting(world, unit, state, plan, { angle }, threats, 0, inReach, warning);
    world.simTime += 1 / 60;
    return footing || { angle, throttle: 1 };
  };
  return { gun, world, unit, step, threats, plan };
}

test('a tight turn near a gate follows the open shoulder even when the desired step crosses the rim repeatedly', () => {
  for (const side of [1, -1]) for (const kind of ['rock', 'ally', 'warning']) {
    const wall = 1000 - side * 66;
    const { gun, world, unit, step, threats } = approach(kind === 'rock'
      ? [{ x1: wall, y1: 510, x2: wall, y2: 818, r: 24 }] : []);
    if (kind === 'ally') threats.blockers.push({ x: 1000 - side * 91, y: unit.y, team: 0 });
    const warning = kind === 'warning' ? p => side * (p.x - 1000) < -15 : null;
    const label = [kind, side].join('/');
    for (let i = 0; i < 52; i++) {
      const { angle, throttle } = step(side * .02, warning);
      assert.ok(throttle && Math.cos(angle) * side > 0, label);
      const x = unit.x + Math.cos(angle) * 3.6, y = unit.y + Math.sin(angle) * 3.6;
      assert.ok(!lineBlockedByWalls(unit.x, unit.y, x, y, world.obstacles, HEAD_R - .01), label);
      assert.ok(threats.blockers.every(a => Math.hypot(x - a.x, y - a.y) >= BEAST_SPACING), label);
      assert.ok(!warning?.({ x, y }), label);
      assert.ok(Math.hypot(x - gun.x, y - gun.y) > gun.attackRange, label);
      Object.assign(unit, { x, y });
    }
    assert.ok(side * (unit.x - 1000) > 140, label);
  }
});

test('an escort deflects outwards past a volley before taking the opposite tangent', () => {
  for (const sign of [1, -1]) {
    const { plan, step, unit, gun } = approach();
    plan.kiting = false;
    plan.target = { kind: 'escort' };
    plan.desiredAngle = sign === 1 ? Math.PI : 0;
    const volley = p => sign * (unit.x - p.x) > 0 && p.y > unit.y - 15;
    const cmd = step(-sign * .2, volley, false);
    const to = { x: unit.x + Math.cos(cmd.angle) * 54, y: unit.y + Math.sin(cmd.angle) * 54 };
    assert.ok(cmd.throttle && sign * (unit.x - to.x) > 15 && to.y < unit.y);
    assert.equal(volley(to), false);
    assert.ok(Math.hypot(to.x - gun.x, to.y - gun.y) > gun.attackRange + HEAD_R);
  }
});

test('a second tower on the outside of the bend rules out an otherwise open escape', () => {
  const { world, gun, step, unit, plan } = approach();
  plan.target = { kind: 'escort' };
  plan.desiredAngle = Math.PI;
  world.structures.push({ ...gun, id: 'next', x: unit.x - 163, y: unit.y - 260, attackRange: 249 });
  const cmd = step(.15, p => p.x < unit.x && p.y >= unit.y - 10, false);
  assert.ok(cmd.throttle && Math.cos(cmd.angle) > .5);
  const end = { x: unit.x + Math.cos(cmd.angle) * 54, y: unit.y + Math.sin(cmd.angle) * 54 };
  assert.ok(world.structures.every(s => Math.hypot(end.x - s.x, end.y - s.y) > s.attackRange + HEAD_R));
});

test('a closed aisle lets the archer shoot in place but a live warning underfoot still forces an exit', () => {
  const { unit, step } = approach([934, 1066].map(x => ({ x1: x, y1: 510, x2: x, y2: 818, r: 24 })));
  for (let i = 0; i < 52; i++) {
    const cmd = step(.02);
    assert.equal(cmd.throttle, 0);
    assert.equal(cmd.angle, 0);
  }
  const flee = step(.02, p => p === unit);
  assert.ok(flee.throttle && Math.sin(flee.angle) < 0);
});

test('a route round a surviving gate can take a narrow safe flank but still breaks a fresh lock', () => {
  const { step, plan, unit, gun } = approach();
  plan.target = { kind: 'siege_base', rejoining: true };
  unit.y = gun.y - gun.attackRange - 20;
  const flank = step(-Math.PI / 2);
  assert.ok(flank.throttle && Math.cos(flank.angle) > .99);
  gun.lockedTargetId = unit.id;
  const exit = step(-Math.PI / 2);
  assert.ok(exit.throttle && Math.sin(exit.angle) < -.9);
});

test('a phasing runner inside the gate body takes a step out before choosing a tangent', () => {
  const { gun, unit, world } = approach();
  for (const angle of [-.2, Math.PI * .75, Math.PI * .75 + .001, -2.6]) {
    const d = gun.r + HEAD_R - 6;
    unit.x = gun.x + Math.cos(angle) * d;
    unit.y = gun.y + Math.sin(angle) * d;
    unit.ghostTimer = .55;
    assert.equal(retreatBearing(world, gun, unit, angle), angle);
  }
});

test('an escape between overlapping guns checks both exits at equal angles and favours the way home', () => {
  const threats = createThreatScratch();
  threats.structureHazards = [750, 1250].map(x => ({ x, y: 1000, bodyR: 78, laserR: 270 }));
  for (const sign of [-1, 1]) for (const start of [990, 995, 1000, 1005, 1010]) {
    let x = start, y = 1000, heading = sign * .25;
    const angles = [], penalty = {};
    for (let frame = 0; frame < 55; frame++) {
      threats.escaping = nearLiveGun(x, y, threats);
      if (!threats.escaping) break;
      const { angle } = pickBestAngle(x, y, heading, sign * .25, 3600, 3600, false, threats, angles, penalty, 16, 1, []);
      assert.ok(Math.cos(angle - heading) > -.5);
      x += Math.cos(angle) * 3.3;
      y += Math.sin(angle) * 3.3;
      heading = angle;
    }
    assert.ok(sign * (y - 1000) > 120);
    assert.ok(threats.structureHazards.every(g => Math.hypot(x - g.x, y - g.y) > g.laserR));
  }
});

test('a phasing hunter changing lanes keeps a tangent past the old gate instead of chasing in and out', () => {
  const { gun, step, plan, unit, world } = approach();
  const far = { ...gun, id: 'other', lane: 'top', x: 2500, y: 2100 };
  world.structures.push(far);
  Object.assign(unit, { role: 'assassin', ghostTimer: 2.82, y: gun.y - gun.attackRange - 43 });
  plan.target = { kind: 'siege_turret', rejoining: true, structObj: far, dist: 2010 };
  plan.kiting = false;
  for (let i = 0; i < 90; i++) {
    const { throttle, angle } = step(.13, null, false);
    assert.ok(throttle && Math.cos(angle) < 0, [i, unit.x, unit.y, angle, throttle].join('/'));
    unit.x += Math.cos(angle) * 4;
    unit.y += Math.sin(angle) * 4;
    unit.ghostTimer -= 1 / 60;
    assert.ok(Math.hypot(unit.x - gun.x, unit.y - gun.y) > gun.attackRange);
  }
  assert.ok(unit.x < gun.x - 200);
});

test('nearby cover still tests the gate behind it without raycasting waves at unreachable gates', () => {
  const unit = { id: 'runner', x: 700, y: 750, hp: 39, maxHp: 100, team: 0 };
  const gate = { kind: 'turret', team: 1, x: 1310, y: unit.y, r: 41, attackRange: 270 };
  const far = { ...gate, x: 2430, get waveActive() { throw new Error('distant wave queried'); } };
  const w = { structures: [gate, far], mechs: [unit], zones: [], minions: [] };
  const threats = createThreatScratch();
  const sense = () => collectLocalThreats(threats, w, unit, unit.x, unit.y, 700);
  sense();
  assert.ok(!nearLiveGun(unit.x, unit.y, threats));
  assert.ok(nearLiveGun(unit.x + 310, unit.y, threats));
  gate.waveActive = true;
  sense();
  assert.ok(!nearLiveGun(unit.x + 310, unit.y, threats));
});

test('before the first beam a quiet bot may duck into visible steam, never through a witness or an active reveal', () => {
  const { gun, world, unit } = approach();
  Object.assign(unit, { y: 820, angle: -Math.PI / 2 });
  Object.assign(gun, { lockedTargetId: unit.id, atkCd: .4 });
  const cloud = { x: 1000, y: 689, radius: 102, life: 2.6, team: -1, kind: 'steam' };
  const threats = { blockers: [] };
  world.hasSight = () => true;
  const read = () => veilStep(world, unit, cloud, threats);
  const plan = read();
  assert.equal(plan.angle, -Math.PI / 2);
  assert.equal(plan.throttle, 1);
  assert.ok(!plan.attack && !plan.skill1 && !plan.skill2);
  unit.combatDelay = 2.6;
  assert.ok(!read());
  unit.combatDelay = 0;
  world.minions = [{ x: 1000, y: 715, alive: true, team: gun.team }];
  assert.ok(!read());
  world.hasSight = (_, p) => p !== world.minions[0];
  assert.ok(read(), 'an unobserved scout should not give away the ambush');
  world.hasSight = (_, p) => p !== cloud;
  assert.ok(!read());
  world.hasSight = () => true;
  world.minions = [];
  gun.atkCd = .12;
  assert.ok(!read());
  assert.equal(unit.combatDelay, 0);
});
