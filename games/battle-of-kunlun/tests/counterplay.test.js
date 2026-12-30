import test from 'node:test';
import assert from 'node:assert/strict';
import { createMulberry32 } from '../../../shared/rng.js';
import { getTeamTurret } from '../js/engine/objectives.js';
import { SimulationWorld } from '../js/engine/world.js';
import { drawPursuit } from '../js/engine/counterplay.js';

function chase(team = 0, gate = false) {
  const sign = team ? -1 : 1;
  const point = (x, y) => ({ x: 1400 + sign * x, y: 1400 + sign * y });
  const self = { ...point(0, 0), team, role: 'marksman', hp: 101, maxHp: 145, attackCd: .27, angle: team ? Math.PI : 0 };
  const foe = { id: 'hunter', role: 'warrior', hpPct: 1, team: 1 - team };
  const guard = gate ? { ...point(40, 150), id: 'tower', team, kind: 'turret', attackRange: 265, r: 45 }
    : { ...point(161, 149), id: 'partner', team, heroIdx: 4, role: 'mage', angle: self.angle + Math.PI, hp: 132, maxHp: 158 };
  const world = { obstacles: [], minions: [], mechs: gate ? [self] : [self, guard], structures: gate ? [guard] : [] };
  const threats = { enemies: [foe], allies: gate ? [] : [{ id: guard.id, hpPct: .84, dist: 219 }] };
  const state = {};
  function step(frame, dist = 321 - 3 * frame, order = 'intercept') {
    world.simTime = 10 + frame / 60;
    Object.assign(foe, point(-dist, 0));
    foe.dist = Math.hypot(self.x - foe.x, self.y - foe.y);
    const plan = { target: { kind: order, foe }, nearestOpp: threats.enemies[0], kiting: false, reason: order };
    drawPursuit(world, self, threats, plan, state);
    return plan;
  }
  function start() {
    for (let i = 0; i < 9; i++) assert.equal(step(i).kiting, false);
    return step(9);
  }
  return { world, step, start, foe, self, guard, sign, state, threats };
}

test('a sustained visible chase can draw towards a second shot, in either orientation, without steering the pursuer', () => {
  for (const team of [0, 1]) for (const gate of [false, true]) {
    const { start, step, state, sign, guard, foe } = chase(team, gate);
    const first = start();
    assert.equal(first.reason, 'intercept');
    assert.equal(state.coverRoute.id, guard.id);
    assert.ok(sign * Math.cos(first.desiredAngle) > .85 && sign * Math.sin(first.desiredAngle) > 0);
    assert.equal(step(9).desiredAngle, first.desiredAngle);
    assert.equal(step(10).desiredAngle, first.desiredAngle);
    assert.equal(foe.x, 1400 - sign * 291);
    assert.equal(step(11, 293).kiting, false);
    assert.equal(state.coverRoute, null);
    for (let f = 12; f <= 28; f++) assert.equal(step(f).kiting, false);
  }
});

test('the observer sees a real step, not a one-frame turn, and an approaching partner may cross first', () => {
  const c = chase();
  assert.ok(c.start().kiting);
  for (let i = 10; i <= 18; i++) assert.equal(c.step(i).coverReason, undefined);
  c.self.x += 22;
  const plan = c.step(19);
  assert.equal(plan.coverReason, '引向同伴');
  const meet = chase();
  assert.ok(meet.start().kiting);
  Object.assign(meet.guard, { lastSpeed: 310, strideAngle: Math.atan2(-149, -120) });
  assert.equal(meet.step(10).kiting, false);
});

test('a missing sighting, disabled ally, new ridge or change of mission ends the invitation immediately', () => {
  for (const change of [
    c => { c.threats.enemies = []; }, c => { c.guard.hp = 9; },
    c => { c.guard.returningToSpring = true; }, c => { c.guard.voltStunTimer = .25; },
    c => { c.guard.lastSpeed = 155; c.guard.strideAngle = 0; },
    c => { c.foe.frosted = true; }, c => { c.foe.intangible = true; },
    c => { c.self.hp = 12; }, c => { c.threats.enemies.push({ dist: 167 }); },
    c => { c.world.obstacles = [{ x1: 1450, y1: 1330, x2: 1450, y2: 1510, r: 22 }]; },
    c => { c.order = 'defend_base'; }, c => { c.order = 'withdraw'; },
  ]) {
    const c = chase();
    assert.ok(c.start().kiting);
    change(c);
    assert.equal(c.step(10, 291, c.order).kiting, false, String(change));
    assert.equal(c.state.coverRoute, null);
  }
});

test('no feint on a single sighting, a standing opponent, an occupied gun, a blocked path or late reinforcements', () => {
  for (const gate of [true, false]) {
    const c = chase(0, gate);
    for (let f = 0; f < 20; f++) assert.equal(c.step(f, 294).kiting, false);
    assert.equal(c.step(21, 119).kiting, false);
  }
  for (const change of [
    c => { c.guard.lockedTargetId = 'wave_1'; },
    c => { c.guard.lockedTargetId = 0; },
    c => { c.guard.destroyed = true; },
    c => { c.guard.atkCd = 2; },
    c => { c.world.minions.push({ ...c.guard, alive: true, team: 1 }); },
  ]) {
    const c = chase(0, true);
    change(c);
    assert.equal(c.start().kiting, false);
  }
  for (const change of [
    c => { c.guard.angle = 0; }, c => { c.guard.attackCd = 2; },
    c => { c.guard.lastSpeed = 155; c.guard.strideAngle = 0; },
    c => { c.guard.x = 1700; }, c => { c.self.dashTimer = .18; },
    c => { c.world.obstacles = [{ x1: 1499, y1: 1490, x2: 1499, y2: 1555, r: 17 }]; },
  ]) {
    const c = chase();
    change(c);
    assert.equal(c.start().kiting, false, String(change));
  }
});

// A pilot holds the chase input. The other side retains its normal
// movement, aim, attack and defense. Mirror both lanes for the return leg.
function runPastGate(team, lane, stopAt) {
  const world = new SimulationWorld({ random: createMulberry32(3) });
  const hunter = world.startSolo({ team, heroIdx: 16, rosterSeed: 3, assist: false });
  const archer = world.mechs.find(m => m.team !== team && m.role === 'marksman');
  const tower = getTeamTurret(world, archer.team, lane);
  // Measure from the gate, not the curved road. Keep a straight, clear
  // 302-step chase in both directions at the original opening range.
  const sign = team ? -1 : 1;
  for (const unit of [hunter, archer]) {
    const offset = unit === archer ? 65 : 367;
    Object.assign(unit, {
      x: tower.x - sign * offset, y: tower.y + sign * 175,
      lane, skillCooldowns: [8, 8, 8], abilityCooldown: 8, spawnProtectTimer: 0, attackCd: 0, lastSpeed: 0,
    });
  }
  assert.equal(Math.hypot(hunter.x - archer.x, hunter.y - archer.y), 302);
  const aim = () => Math.atan2(archer.y - hunter.y, archer.x - hunter.x);
  for (const unit of [hunter, archer]) unit.angle = unit.targetAngle = aim();
  Object.assign(world, {
    mechs: [hunter, archer], activeBotSpecs: [{ heroIdx: archer.heroIdx, team: archer.team }],
    pendingSpawns: [], minions: [], nextWave: Infinity, neutrals: [], portals: [], simTime: 80, awaitingPilot: false,
  });
  const state = world.ai._getMechState(archer.id);
  let steps = 0;
  for (let i = 0; i < 106; i++) {
    hunter.moveThrottle = i < stopAt ? 1 : 0;
    hunter.targetAngle = i < stopAt ? aim() : aim() + Math.PI;
    if (i < stopAt && Math.hypot(hunter.x - archer.x, hunter.y - archer.y) < 222) {
      world.triggerBasicAttack(hunter, hunter.targetAngle);
    }
    world.simulate(1 / 60);
    if (state.coverRoute) {
      assert.equal(state.coverRoute.id, tower.id);
      assert.ok(i <= stopAt + 1);
      steps++;
    }
  }
  return { steps, shot: tower.lastTargetId === hunter.id, hp: hunter.hp, unharmed: archer.hp === archer.maxHp };
}

test('a pursuer can follow the archer into the gate or stop short without a forced tower shot', () => {
  for (const [team, lane] of [[0, 'top'], [1, 'bottom']]) {
    const follow = runPastGate(team, lane, Infinity);
    const stop = runPastGate(team, lane, 28);
    assert.ok(stop.steps > 5 && follow.steps > stop.steps);
    assert.ok(follow.shot && follow.unharmed);
    assert.ok(!stop.shot && stop.hp > follow.hp);
  }
});
