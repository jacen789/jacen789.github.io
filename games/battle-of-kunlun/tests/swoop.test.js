import test from 'node:test';
import assert from 'node:assert/strict';
import { CORE_MODULES, getHeroKit, SKILL_CONFIG, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { getSkillAimSpec, shotEnd, shotOrigin, swoopProgress } from '../js/core/skill-targeting.js';
import { isOnWater } from '../js/core/valley.js';
import { collectLocalThreats, createThreatScratch } from '../js/engine/ai-perception.js';
import { activateHeroSkill, activateRecover, stepMechSkillTimers } from '../js/engine/skills.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { basicAttackPlan, performBasicAttack } from '../js/engine/basic-attack.js';
import { stepGroundSkills } from '../js/engine/ground-skills.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { stepSwoops } from '../js/engine/swoop.js';
import { advancePulseKnockback } from '../js/engine/unit-motion.js';
import { SimulationWorld } from '../js/engine/world.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec.js';
import { GuestSyncState, encodeWorldSnapshot } from '../js/net/sync.js';

const close = (value, expected) => assert.ok(Math.abs(value - expected) < .001, value + ' != ' + expected);

// Keep the real hero kits, timers, map conventions and hit logic. Each case
// below moves only the actors / terrain involved in a single decision.
function crossing(team = 0) {
  const w = createPracticeWorld({ heroIdx: 1, team, coreMod: 0 });
  const [hunter, prey, other, ally] = w.mechs;
  const camp = w.neutrals[0];
  const tower = w.structures.find(s => s.kind === 'turret' && s.team !== team && s.role === 'outer');
  w.obstacles = [];
  w.structures = [];
  w.neutrals = [];
  const sign = team ? -1 : 1, angle = team ? Math.PI : 0;
  const at = (x, y = 0) => ({
    x: team ? WORLD_W - 430 - x : 430 + x,
    y: team ? WORLD_H - 1710 - y : 1710 + y,
  });
  function place(unit, x, y) {
    Object.assign(unit, at(x, y), { combatDelay: 8, lastSpeed: 0, body: [] });
  }
  place(hunter, 0);
  place(prey, 440);
  place(other, 520, 210);
  place(ally, 130);
  const cast = slot => assert.ok(activateHeroSkill(w, hunter, slot, angle));
  function release() {
    cast(2);
    stepMechSkillTimers(w, hunter, 1 / 60);
    assert.equal(w.swoops.length, 1);
    return w.swoops[0];
  }
  function surface(kind, unit = prey) {
    w.zones.push({ kind, team: unit.team, x: unit.x, y: unit.y, radius: 100, delay: 0, life: 4 });
  }
  return { w, hunter, prey, other, ally, camp, tower, sign, angle, at, place, cast, release, surface };
}

test('dry feathers pierce two bodies but stop at stone, wet feathers clear it only if launched from water', () => {
  for (const side of [0, 1]) for (const mode of ['dry', 'wet', 'bank', 'basic', 'open']) {
    const { w, hunter, prey, other, angle, at, place, cast, surface } = crossing(side);
    place(prey, 270);
    place(other, 365);
    if (mode !== 'open') w.obstacles = [{ ...at(124), r: 26 }];
    if (mode !== 'dry' && mode !== 'open') surface('flood', hunter);
    if (mode === 'bank') surface('bank', hunter);
    const basic = mode === 'basic';
    const spec = basic ? basicAttackPlan(w, hunter, angle) : getSkillAimSpec(hunter, 0, w);
    const radius = basic ? spec.radius : getHeroKit(hunter.heroIdx)[0].radius;
    const aim = shotEnd(w, shotOrigin(hunter, angle, basic), angle, spec.maxRange ?? spec.range, radius, spec.wallPierce);
    assert.equal(aim.hit, mode !== 'wet' && mode !== 'open', mode);
    if (basic) assert.ok(performBasicAttack(w, hunter, angle));
    else cast(0);
    const hp = [prey.hp, other.hp];
    const cd = hunter.skillCooldowns[0];
    // Flooding / drying the launch point after release cannot change the flight.
    if (mode === 'dry') surface('flood', hunter);
    else w.zones.length = 0;
    for (let i = 0; i < 55; i++) stepBarrageArrows(w, 1 / 60);
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(prey.hp === hp[0], aim.hit, mode);
    assert.equal(other.hp === hp[1], aim.hit, mode);
    close(hunter.skillCooldowns[0], cd - (aim.hit ? 0 : 1.5));
  }
});

test('a swoop can be intercepted after takeoff, even by a shield, at slow and fast frame rates', () => {
  for (const team of [0, 1]) for (const hz of [10, 24, 60, 120]) for (const shield of [true, false]) {
    const { w, hunter, prey, other, ally, place, release } = crossing(team);
    const shot = release();
    const hp = [prey.hp, other.hp, ally.hp];
    stepSwoops(w, SKILL_CONFIG.sniperWindup);
    assert.ok(shot.fired);
    assert.equal(swoopProgress(shot), 0);
    assert.equal(prey.hp, hp[0]);
    place(other, 345);
    if (shield) Object.assign(other, { shieldTimer: 1, shieldCharges: 1 });
    for (let i = 0; i < hz; i++) stepSwoops(w, 1 / hz);
    assert.equal(w.swoops.length, 0);
    assert.equal(prey.hp, hp[0]);
    assert.equal(other.hp === hp[1], shield);
    assert.equal(other.shieldCharges, 0);
    assert.equal(ally.hp, hp[2]);
    assert.equal(hunter.hp, hunter.maxHp);
  }
});

test('the prey can leave water or make a shoal mid-flight, and a saved recovery breaks the slow combo', () => {
  for (const team of [0, 1]) for (const play of ['dry', 'flood', 'bank', 'ward', 'slow', 'recover', 'drought']) {
    const { w, prey, sign, surface, release } = crossing(team);
    assert.equal(isOnWater(w, prey), false);
    if (['ward', 'bank', 'drought'].includes(play)) surface('flood');
    if (play === 'slow' || play === 'recover') prey.voltStunTimer = .9;
    const origin = prey.x, hp = prey.hp;
    release();
    stepSwoops(w, SKILL_CONFIG.sniperWindup + .07);
    assert.equal(prey.hp, hp);
    if (play === 'flood' || play === 'ward' || play === 'bank') surface(play);
    if (play === 'drought') surface('dry');
    if (play === 'recover') assert.ok(activateRecover(w, prey));
    stepSwoops(w, .4);
    assert.ok(prey.hp < hp && prey.voltStunTimer > 0);
    advancePulseKnockback(prey, .3, w.mechs, w.structures, w);
    const factor = play === 'flood' ? 1.6 : play === 'slow' ? 1 : 0;
    close((origin - prey.x) * sign, SKILL_CONFIG.swoopPull * factor);
  }
});

test('a precisely timed long feather or hunting cry can set up a catch on dry ground', () => {
  for (const slot of [0, 1]) {
    const { w, cast, release, prey, other, place } = crossing();
    place(other, 750, 360);
    prey.hp -= 31;
    const hp = prey.hp;
    cast(slot);
    if (slot === 0) {
      for (let i = 0; i < 32; i++) stepBarrageArrows(w, 1 / 60);
    } else stepGroundSkills(w, .8);
    assert.ok(prey.hp < hp && prey.voltStunTimer > 0);
    release();
    for (let i = 0; i < 50; i++) {
      stepMechSkillTimers(w, prey, 1 / 60);
      stepSwoops(w, 1 / 60);
    }
    assert.ok(prey.pulsePushX < 0, 'Q or E landed before R, slot ' + slot);
  }
});

test('field targets along the path take one hit each and the front hero protects those behind', () => {
  for (const hz of [10, 60, 144]) {
    const { w, camp, prey, release, at } = crossing();
    Object.assign(camp, at(300), { hp: 240, alive: true });
    w.neutrals = [camp];
    const soldier = x => ({ ...at(x), hp: 112, r: 14, kind: 'minion', team: prey.team, alive: true });
    const front = soldier(137), back = soldier(522);
    w.minions = [back, front];
    const shot = release();
    const hp = prey.hp;
    for (let i = 0; i < hz; i++) stepSwoops(w, 1 / hz);
    const fieldHit = 32 + shot.evoStage * 4;
    assert.equal(112 - front.hp, fieldHit);
    assert.equal(240 - camp.hp, Math.round(fieldHit * CORE_MODULES[w.getLocalMech().coreMod].dmgMult));
    assert.equal(back.hp, 112);
    assert.ok(prey.hp < hp);
  }
});

test('a tower must still have cover at contact and an intact protected tower does not stop a flying shadow', () => {
  for (const cover of [false, true]) {
    const { w, tower, prey, hunter, at, place, release } = crossing();
    place(prey, 610);
    Object.assign(tower, at(405));
    w.structures = [tower];
    const before = [tower.hp, prey.hp];
    release();
    stepSwoops(w, SKILL_CONFIG.sniperWindup + .06);
    if (cover) w.minions = [{ kind: 'minion', ...at(380, 60), team: hunter.team, alive: true, r: 12, hp: 92 }];
    stepSwoops(w, .5);
    assert.equal(tower.hp < before[0], cover);
    assert.equal(prey.hp < before[1], !cover);
  }
});

test('a late sidestep or crossing behind the shadow is safe, including for the steering AI', () => {
  const { w, prey, place, release } = crossing();
  const hp = prey.hp;
  const shot = release();
  stepSwoops(w, SKILL_CONFIG.sniperWindup + .135);
  const { sniperRays } = collectLocalThreats(createThreatScratch(), { swoops: [shot] }, prey, prey.x, prey.y, 600);
  assert.equal(sniperRays.length, 1);
  assert.ok(sniperRays[0].x1 >= shot.x1 + .135 * SKILL_CONFIG.swoopSpeed - .001);
  place(prey, 92);
  stepSwoops(w, .4);
  assert.equal(prey.hp, hp);
  assert.equal(w.swoops.length, 0);
});

test('the guest receives the same moving head in full and fast snapshots and clears it on impact', () => {
  for (const team of [0, 1]) {
    const { w, release } = crossing(team);
    w.duelMode = true;
    const guest = new SimulationWorld(), sync = new GuestSyncState();
    const shot = release();
    let tick = 0;
    const relay = includeSlow => {
      const raw = encodeWorldSnapshot(w, { includeSlow }, 1);
      assert.ok(validWorld(raw));
      const packet = encodeStateBin({ meta: { round: 1, tick: ++tick, simTime: tick * 67 }, world: raw });
      const decoded = decodeStateBin(packet).world;
      assert.ok(validWorld(decoded));
      sync.applyWorldToSimulation(guest, decoded);
      return guest.swoops[0];
    };
    assert.equal(relay(true).fired, false);
    stepSwoops(w, SKILL_CONFIG.sniperWindup + .12);
    for (const includeSlow of [false, true]) {
      const seen = relay(includeSlow);
      assert.equal(seen.ownerTeam, team);
      assert.equal(seen.width, shot.width);
      assert.equal(seen.fired, true);
      assert.ok(Math.abs(swoopProgress(shot) - swoopProgress(seen)) < .019);
    }
    stepSwoops(w, .45);
    assert.equal(relay(false), undefined);
  }
});
