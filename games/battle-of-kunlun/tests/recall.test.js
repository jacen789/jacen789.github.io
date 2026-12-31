import test from 'node:test';
import assert from 'node:assert/strict';
import { getSkillAimSpec } from '../js/core/skill-targeting.js';
import { BEAST_SPACING, ARENA_FOUNTAINS, HERO_ROSTER } from '../js/core/constants.js';
import { damageMech } from '../js/engine/damage.js';
import { healMech } from '../js/engine/progression.js';
import { inHomeSpring, stepRecall } from '../js/engine/recall.js';
import { acceptSignal } from '../js/engine/team-signals.js';
import { queuePulseKnockback } from '../js/engine/unit.js';
import { SimulationWorld } from '../js/engine/world.js';

function field(team, aiEnabled = false) {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ heroIdx: 2, team, aiEnabled, rosterSeed: 2213 });
  Object.assign(pilot, { x: 1800, y: 1800, hp: 51, spawnProtectTimer: 0, moveThrottle: 0, combatDelay: 8 });
  Object.assign(w, { neutralTimer: 0, minions: [], neutrals: [], nextWave: Infinity });
  // Keep the real terrain and buildings. Test each interruption in isolation.
  w._stepPendingSpawns = () => {};
  return { w, pilot };
}

function run(w, steps) {
  for (let i = 0; i < steps; i++) w.simulate(1 / 60);
}

test('three stationary seconds put both teams in separate spring seats with the same HP and running cooldowns', () => {
  const { w, pilot } = field(0);
  for (const [i, m] of w.mechs.entries()) {
    Object.assign(m, { kind: 'remote', x: 940 + 100 * i, y: 1830, hp: 63, spawnProtectTimer: 0, combatDelay: 10 });
    m.skillCooldowns.fill(40);
    assert.ok(w.requestRecall(m, true));
    assert.equal(w.requestRecall(m, true), false);
  }
  w.structures = [];
  run(w, 179);
  assert.ok(w.mechs.every(m => !inHomeSpring(m) && m.recallTimer > 0));
  w.state = 'paused';
  w.advanceFrame(.4);
  assert.ok(!inHomeSpring(pilot));
  w.resumeFromPause();
  run(w, 1);
  for (const m of w.mechs) {
    assert.ok(inHomeSpring(m), m.id);
    assert.equal(m.hp, 63);
    assert.equal(m.recallTimer, 0);
    assert.equal(m.spawnProtectTimer, 0);
    assert.ok(m.skillCooldowns.every(v => v > 35 && v < 40));
    assert.ok(w.mechs.every(q => m === q || Math.hypot(q.x - m.x, q.y - m.y) >= BEAST_SPACING - 1e-6));
    assert.equal(w.requestRecall(m), false, 'already in the spring');
  }
  run(w, 1);
  assert.ok(w.mechs.every(m => m.hp > 63));
});

test('a last-step hit, guard block, command, shove or cast cancels a recall before teleporting', () => {
  for (const interrupt of [
    (w, p) => { p.moveThrottle = 1; },
    (w, p) => w.triggerBasicAttack(p, 0),
    (w, p) => w.requestSkill(p, 1, 0),
    (w, p) => w.requestRecover(p),
    (w, p) => damageMech(w, p, 1),
    (w, p) => { p.shieldTimer = 1; p.shieldCharges = 1; damageMech(w, p, 1); },
    (w, p) => queuePulseKnockback(p, { x: p.x - 15, y: p.y }, 75, 80, null, w),
    (w, p) => w.requestRecall(p),
  ]) {
    const { w, pilot: p } = field(1);
    w.mechs = [p];
    assert.ok(w.requestRecall(p));
    run(w, 179);
    assert.ok(p.recallTimer > 0);
    interrupt(w, p);
    run(w, 3);
    assert.equal(p.recallTimer, 0, String(interrupt));
    assert.ok(!inHomeSpring(p));
  }
});

test('a small heal and a shield preserve a retreat, then the patient stays in the spring to 90%', () => {
  for (const team of [0, 1]) for (const bot of [false, true]) for (const far of [false, true]) {
    const { w, pilot } = field(team, true);
    const m = bot ? w.mechs.find(q => q.kind === 'bot' && q.team === team) : pilot;
    const spring = ARENA_FOUNTAINS[team];
    if (far) Object.assign(m, { x: 1800, y: 1800 });
    else Object.assign(m, { x: team ? 2947 : 653, y: team ? 720 : 2880 });
    Object.assign(w, { mechs: [m] });
    Object.assign(m, { combatDelay: far ? 1.75 : 6, hp: m.maxHp * .24, recoverCd: 10, spawnProtectTimer: 0 });
    assert.equal(w.ai.decideForMech(w, m).target.kind, 'fountain');
    m.hp = m.maxHp * .36;
    m.shieldTimer = .85;
    let channel = false;
    for (let i = 0; i < 420 && !inHomeSpring(m); i++) {
      assert.equal(w.ai.decideForMech(w, m).target.kind, 'fountain');
      run(w, 1);
      channel ||= m.recallTimer > 0;
    }
    assert.equal(channel, far);
    assert.ok(inHomeSpring(m), [m.x, m.y, spring.x, spring.y].join('/'));
    for (let i = 0; i < 180 && m.hp < m.maxHp * .9; i++) {
      const plan = w.ai.decideForMech(w, m);
      assert.equal(plan.target.kind, 'fountain');
      assert.equal(plan.throttle, 0);
      assert.ok(!plan.attack && !plan.phase);
      run(w, 1);
      assert.ok(inHomeSpring(m));
    }
    assert.ok(m.hp >= m.maxHp * .9);
    assert.notEqual(w.ai.decideForMech(w, m).target.kind, 'fountain');
  }
});

test('outside the spring a real save releases both walkers and channeling AI at 48%, even in defensive stance', () => {
  for (const team of [0, 1]) for (const channel of [false, true]) for (const stance of ['aggressive', 'balanced', 'defensive']) {
    const { w, pilot: m } = field(team, true);
    const ally = w.mechs.find(q => q !== m && q.team === team);
    w.mechs = [m];
    w.aiStance = stance;
    Object.assign(m, { combatDelay: channel ? 0 : 8, recoverCd: 10, hp: m.maxHp * .2 });
    run(w, 3);
    assert.equal(m.recallTimer > 0, channel);
    assert.equal(w.aiPlan.target.kind, 'fountain');
    m.hp = m.maxHp * .46;
    assert.equal(w.ai.decideForMech(w, m).target.kind, 'fountain');
    healMech(w, m, m.maxHp * .48 - m.hp, undefined, ally);
    const saved = w.ai.decideForMech(w, m);
    assert.notEqual(saved.target.kind, 'fountain');
    assert.ok(!saved.recall && !m.recallTimer && !m.returningToSpring);
    for (const pct of [.45, .5, 1]) {
      m.hp = m.maxHp * pct;
      assert.notEqual(w.ai.decideForMech(w, m).target.kind, 'fountain');
    }
  }
});

test('a nearby healer can turn an actual recall into an immediate rally', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const medic = w.startSolo({ team, heroIdx: 9, rosterSeed: 2213 });
    const ally = w.mechs.find(m => m.team === team && m.kind === 'bot');
    Object.assign(w, { mechs: [medic, ally], neutrals: [], minions: [], nextWave: Infinity });
    w._stepPendingSpawns = () => {};
    const towardHome = team ? 1 : -1;
    Object.assign(medic, { x: 1800 - towardHome * 140, y: 1800, spawnProtectTimer: 0 });
    Object.assign(ally, { x: 1800, y: 1800, hp: ally.maxHp * .3, combatDelay: 0, recoverCd: 10, spawnProtectTimer: 0 });
    run(w, 2);
    assert.ok(ally.recallTimer > 0);
    ally.hp = ally.maxHp * .42;
    assert.ok(w.requestRecover(medic));
    assert.ok(ally.hp >= ally.maxHp * .5);
    run(w, 1);
    assert.ok(!ally.recallTimer && !ally.returningToSpring);
    assert.ok(acceptSignal(w, medic, { kind: 'rally', x: 1800 + towardHome * 310, y: 1800 }));
    assert.equal(w.ai.decideForMech(w, ally).target.kind, 'rally');
    run(w, 180);
    assert.ok(!inHomeSpring(ally) && (ally.x - 1800) * towardHome > 100);
  }
});

test('the last tick honors late healing for every AI seat and never overrides manual recalls', () => {
  for (const seat of ['bot', 'spectator', 'guest-ai', 'disconnected', 'local', 'guest']) {
    for (const pct of [.5, 1]) {
      const { w, pilot: m } = field(0, seat === 'spectator');
      if (seat === 'bot') m.kind = 'bot';
      if (seat.startsWith('guest') || seat === 'disconnected') m.kind = 'remote';
      m.linkPilot = seat === 'disconnected';
      m.aiAuto = seat === 'guest-ai';
      const manual = seat === 'local' || seat === 'guest';
      m.hp = m.maxHp * .2;
      assert.ok(w.requestRecall(m, true));
      m.recallTimer = 1 / 60;
      healMech(w, m, m.maxHp * pct - m.hp);
      stepRecall(w, m, 1 / 60);
      assert.equal(inHomeSpring(m), manual, seat);
      assert.equal(m.recallTimer, 0);
    }
  }
});

test('a wounded auto pilot retreats under fire and tries the channel again in safety', () => {
  const { w, pilot: m } = field(0, true);
  Object.assign(m, { combatDelay: 0, recoverCd: 20 });
  const foe = w.mechs.find(q => q.team !== m.team);
  w.mechs = [m];
  run(w, 20);
  assert.ok(m.recallTimer > 0);
  Object.assign(foe, { x: m.x + 235, y: m.y, spawnProtectTimer: 0, kind: 'remote' });
  w.mechs.push(foe);
  damageMech(w, m, 2, foe.id);
  run(w, 1);
  assert.equal(m.recallTimer, 0);
  assert.ok(w.aiPlan.throttle && w.aiPlan.target.kind === 'fountain');
  w.mechs = [m];
  run(w, 75);
  assert.ok(m.recallTimer > 0);
  run(w, 180);
  assert.ok(inHomeSpring(m));
});

function pursuit(team) {
  const { w, pilot } = field(team, true);
  Object.assign(pilot, { combatDelay: 0, recoverCd: 20 });
  const foe = w.mechs.find(q => q.team !== team);
  const heroIdx = HERO_ROSTER.findIndex(hero => hero.skill === 'coil');
  Object.assign(foe, {
    kind: 'remote', heroIdx, ownSkill: 'coil', powerLen: 148, spawnProtectTimer: 0,
    x: pilot.x + (team ? -1 : 1) * 483, y: pilot.y, lastSpeed: 0, coilRest: .23, tailReadyTimer: 0,
  });
  w.mechs = [pilot, foe];
  w.obstacles = [];
  w.hasSight = () => true;
  return { w, foe, pilot, plan: () => w.ai.decideForMech(w, pilot) };
}

test('both teams keep moving beyond a visibly coiling tail, including the rounded tip of the hook', () => {
  for (const team of [0, 1]) {
    const { w, foe, pilot, plan } = pursuit(team);
    const hook = getSkillAimSpec(foe, 0).art;
    const dir = team ? -1 : 1;
    for (const dist of [483, hook.coiledRange + hook.radius - 1]) {
      foe.x = pilot.x + dir * dist;
      const step = plan();
      assert.equal(step.target.kind, 'fountain');
      assert.ok(step.throttle && !step.recall);
    }
    foe.x += 2 * dir;
    assert.equal(plan().recall, true);
    foe.x = pilot.x + dir * 483;
    w.obstacles = [{ x: pilot.x + dir * 200, y: pilot.y, r: 34 }];
    assert.equal(plan().recall, true);
    w.obstacles = [];
    w.hasSight = () => false;
    assert.equal(plan().recall, true);
  }
});

test('the visible windup can interrupt an early channel, but a running foe or a final beat cannot', () => {
  const { foe, pilot, plan } = pursuit(0);
  Object.assign(foe, { lastSpeed: 200, coilRest: 0 });
  assert.equal(plan().recall, true);
  pilot.recallTimer = 2.8;
  Object.assign(foe, { lastSpeed: 0, coilRest: .04 });
  assert.equal(plan().throttle, 0);
  foe.coilRest = .25;
  assert.ok(plan().throttle);
  Object.assign(foe, { lastSpeed: 180, coilRest: 0, tailReadyTimer: .4 });
  assert.ok(plan().throttle);
  pilot.recallTimer = .12;
  assert.equal(plan().throttle, 0);
});
