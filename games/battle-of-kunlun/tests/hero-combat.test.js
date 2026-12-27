import test from 'node:test';
import assert from 'node:assert/strict';
import { HEAD_R, HERO_ROSTER, LENGTH_TIERS } from '../js/core/constants.js';
import { isOnWater, predictKnockback } from '../js/core/valley.js';
import { damageMech } from '../js/engine/damage.js';
import { SimulationWorld } from '../js/engine/world.js';
import { syncMechMaxHp } from '../js/engine/progression.js';
import { assistPilot } from '../js/engine/solo-assist.js';
import { basicAttackPlan, performBasicAttack } from '../js/engine/basic-attack.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { wildFootprint } from '../js/engine/wild-hunt.js';
import { queuePulseKnockback } from '../js/engine/unit-motion.js';

function duel(heroIdx, guard = 1, team = 0, length = 5) {
  const w = new SimulationWorld();
  w.startMultiplayer({ localPlayerId: 0, rosterSeed: 73, players: [
    { id: 0, team, heroIdx }, { id: 1, team: 1 - team, heroIdx: guard },
  ] });
  const [p, foe] = [w.getHumanMech(0), w.getHumanMech(1)];
  const reserve = w.mechs.filter(m => m !== p && m !== foe);
  const sign = team ? -1 : 1;
  Object.assign(w, { state: 'playing', mechs: [p, foe], obstacles: [], bushes: [],
    structures: [], neutrals: [], minions: [], nextWave: Infinity });
  w._stepPendingSpawns = () => {};
  for (const [i, m] of [p, foe].entries()) {
    const angle = Math.PI * (i + team);
    Object.assign(m, { x: team ? 2800 - i * 210 : 800 + i * 210, y: team ? 2210 : 1390,
      angle, targetAngle: angle, dirX: sign * (1 - 2 * i), dirY: 0,
      moveThrottle: 0, spawnProtectTimer: 0, coreMod: 0, powerLen: length });
    syncMechMaxHp(m, true);
  }
  return { w, p, foe, sign, reserve };
}

test('auto aim, bot and assisted melee use the actual contact edge including a coiled tail and a third swing', () => {
  for (const hero of HERO_ROSTER.filter(unit => unit.attack.melee)) {
    for (const team of [0, 1]) for (const ready of [false, true]) for (const step of [0, 1]) {
      const { w, p, foe, sign } = duel(hero.idx, 1, team);
      Object.assign(p, { attackCombo: ready ? 2 : 0, tailReadyTimer: ready ? 1 : 0,
        targetAngle: p.angle + Math.PI / 2, skillCooldowns: [9, 9, 9], moveThrottle: 1 });
      const { attack } = hero;
      const length = ready ? attack.coiledRange || attack.empoweredRange || attack.range : attack.range;
      foe.x = p.x + sign * (length + HEAD_R + 4 + step);
      const plan = basicAttackPlan(w, p);
      assert.equal(plan.range, length);
      assert.equal(Math.cos(plan.angle - p.angle) > .999, step === 0);
      assert.equal(w.ai.decideForMech(w, p).attack, step === 0);
      Object.assign(w, { duelMode: false, aiEnabled: false, soloAssist: true });
      assistPilot(w, p, 1 / 60);
      assert.equal(foe.hp < foe.maxHp, step === 0);
      assert.equal(p.attackCd > 0, step === 0);
    }
  }
});

test('a low-health enemy just out of reach cannot pull a bite away from a reachable flank', () => {
  for (const team of [0, 1]) for (const manual of [false, true]) {
    const { w, p, foe, sign, reserve } = duel(17, 1, team);
    Object.assign(foe, { hp: 1, x: p.x + sign * 145 });
    const side = reserve.find(m => m.team === foe.team);
    Object.assign(side, { x: p.x, y: p.y - sign * 96, spawnProtectTimer: 0 });
    w.mechs.push(side);
    const hp = side.hp;
    performBasicAttack(w, p, manual ? p.angle : null);
    assert.equal(foe.hp, 1);
    assert.equal(side.hp < hp, !manual);
  }
});

test('a wall blocks ordinary contact without cancelling a visible thunder strike', () => {
  for (const team of [0, 1]) for (const index of [17, 6]) {
    const { w, p, foe, sign } = duel(index, 1, team);
    foe.x = p.x + sign * 136;
    p.targetAngle = p.angle + Math.PI / 2;
    p.skillCooldowns = [9, 9, 9];
    w.obstacles = [{ x: p.x + sign * 68, y: p.y, r: 22 }];
    // An ally can see the far side but cannot remove the wall.
    w.hasSight = () => true;
    assert.equal(Math.cos(basicAttackPlan(w, p).angle - p.angle) > .999, index === 6);
    assert.equal(w.ai.decideForMech(w, p).attack, index === 6);
    performBasicAttack(w, p, p.angle);
    assert.equal(foe.hp < foe.maxHp, index === 6);
  }
});

test('a full pounce chain can take a full-health marksman, with concrete answers at every tier', () => {
  for (const team of [0, 1]) for (const hz of [30, 60]) for (const tier of [0, 10, 24]) {
    for (const answer of ['none', 'frontline', 'block', 'sidestep', 'miss', 'no basics']) {
      const { w, p, foe } = duel(17, answer === 'frontline' ? 2 : 1, team, LENGTH_TIERS[tier].minLen);
      if (answer === 'block') Object.assign(foe, { shieldTimer: .5, shieldCharges: 1 });
      if (answer === 'sidestep') Object.assign(foe.input, { moveThrottle: 1, angle: Math.PI / 2 });
      assert.equal(foe.hp, foe.maxHp);
      const at = seconds => Math.round(seconds * hz);
      const basics = [.26, .73, 1.18, 1.7].map(at);
      for (let i = 0; i < hz * 2 && !foe.dead; i++) {
        const direction = Math.atan2(foe.y - p.y, foe.x - p.x);
        if (!i) assert.ok(w.requestSkill(p, 0, direction, 120));
        if (basics.includes(i) && answer !== 'no basics') performBasicAttack(w, p, direction);
        if (i === at(.8)) {
          const misses = answer === 'miss';
          assert.ok(w.requestSkill(p, 2, direction + (misses ? Math.PI / 2 : 0), misses ? 450 : 70));
        }
        if (i === at(1.21)) w.requestSkill(p, 0, direction, 67);
        w.simulate(1 / hz);
      }
      assert.equal(foe.dead, answer === 'none', [team, hz, tier, answer, foe.hp].join('/'));
      if (foe.dead) assert.ok(w.simTime > 1 && w.simTime < 1.85);
    }
  }
});

test('only simultaneous opponents share protection, a lane hit cannot dull a solo combo', () => {
  const { w, p, foe, reserve } = duel(2);
  const ally = reserve.find(m => m.team === p.team);
  w.mechs.push(ally);
  const strike = owner => damageMech(w, foe, 29, owner.id, 'hit', { dmgSource: 'basic', ignoreCoreMod: true }).dmg;
  assert.equal(strike(p), 29);
  damageMech(w, foe, 2, null, 'ram', { dmgSource: 'env' });
  assert.equal(strike(p), 29);
  const third = strike(ally);
  assert.ok(third > 0 && third < 10);
  assert.equal(strike(p), third);
  w.simTime += .61;
  assert.equal(strike(ally), 29);
});

test('assassin pursuit needs an unblocked skill and an enchanted hit on the same opponent in time', () => {
  for (const idx of [3, 7, 16, 17]) for (const answer of ['block', 'weave', 'late', 'swap', 'ordinary']) {
    const { w, p, foe, reserve } = duel(idx);
    const other = reserve.find(m => m.team === foe.team);
    w.mechs.push(other);
    if (answer === 'block') Object.assign(foe, { shieldTimer: 1, shieldCharges: 1 });
    damageMech(w, answer === 'swap' ? other : foe, 11, p.id, 'skill');
    w.simTime = answer === 'late' ? 1.61 : .8;
    const hit = () => damageMech(w, foe, 10, p.id, 'strike', {
      dmgSource: 'basic', spellblade: answer !== 'ordinary', ignoreCoreMod: true,
    }).dmg;
    assert.equal(hit(), answer === 'weave' ? 20 : 10);
    assert.equal(hit(), 10);
  }
});

test('a long shot uses the flight from release, and the automatic fan takes several volleys', () => {
  for (const idx of [1, 8, 10, 11]) for (const gap of [180, 360]) {
    const { w, p, foe } = duel(idx, 2);
    foe.x = p.x + gap;
    assert.ok(performBasicAttack(w, p, 0));
    p.x += gap === 180 ? -170 : 170;
    for (let n = 0; n < 45; n++) stepBarrageArrows(w, 1 / 60);
    assert.equal(foe.maxHp - foe.hp, gap === 180 ? 12 : 16);
  }
  for (const tier of [0, 5, 15, 24]) {
    const { w, p, foe } = duel(8, 1, 0, LENGTH_TIERS[tier].minLen);
    foe.x = p.x + 85;
    assert.ok(w.requestSkill(p, 2, 0));
    for (let n = 0; n < 120; n++) w.simulate(1 / 60);
    assert.ok(foe.hp > 0 && foe.hp < foe.maxHp);
  }
});

test('water, a temporary bank and its expiry change the next spell for both kinds of mage', () => {
  for (const idx of [4, 5, 12, 13]) {
    const { w, p, foe } = duel(idx, 2);
    const field = kind => ({ kind, x: foe.x, y: foe.y, team: 1, life: 3, delay: 0, radius: 95 });
    w.zones = [field('flood'), field('bank')];
    const wet = idx === 4 || idx === 12;
    const hit = () => damageMech(w, foe, 20, p.id, 'spell', { ignoreCoreMod: true }).dmg;
    assert.equal(isOnWater(w, foe), false);
    assert.equal(hit(), wet ? 20 : 24);
    w.zones[1].life = 0;
    assert.equal(isOnWater(w, foe), true);
    assert.equal(hit(), wet ? 24 : 20);
  }
});

test('warriors get one impact only if the body really reaches the wall, including over water', () => {
  for (const idx of [2, 6, 14, 15]) for (const outcome of ['rock', 'ridge', 'wet', 'dry', 'escape', 'shield', 'body']) {
    const { w, p, foe, reserve } = duel(idx);
    const x = foe.x + (['wet', 'dry'].includes(outcome) ? 226 : 142);
    const y = foe.y;
    w.obstacles = [outcome === 'rock' ? { x, y, r: 22 } : { x1: x, y1: y - 120, x2: x, y2: y + 120, r: 22 }];
    if (outcome === 'wet') w.zones = [wildFootprint('flood_ape', 'pool', foe)];
    const dest = predictKnockback(w, foe, p, 130, 250);
    assert.equal(Boolean(dest.wall), outcome !== 'dry');
    assert.ok(queuePulseKnockback(foe, p, 130, 250, p.id, w));
    assert.equal(foe.hp, foe.maxHp);
    if (outcome === 'escape') foe.y += 230;
    if (outcome === 'shield') Object.assign(foe, { shieldTimer: 2, shieldCharges: 1 });
    if (outcome === 'body') {
      const blocker = reserve[0];
      Object.assign(blocker, { kind: 'remote', x: foe.x + 90, y, moveThrottle: 0 });
      w.mechs.push(blocker);
    }
    for (let n = 0; n < 40; n++) w.simulate(1 / 60);
    assert.equal(foe.maxHp - foe.hp, ['rock', 'ridge', 'wet'].includes(outcome) ? 14 : 0, outcome);
    assert.equal(foe.wallImpact, null);
  }
});

test('a support intercepts a pursuer to free a wounded teammate even when lower on health', () => {
  for (const idx of [0, 9, 18, 19]) for (const enhanced of [true, false]) {
    const { w, p, foe, reserve } = duel(idx);
    const ally = reserve.find(m => m.team === p.team);
    w.mechs.push(ally);
    Object.assign(ally, { x: foe.x, y: foe.y + 135, hp: 90, voltStunTimer: 1, hasteTimer: 0 });
    Object.assign(p, { hp: 32, attackCombo: enhanced ? 0 : 2, spellbladeTimer: enhanced ? 2 : 0 });
    assert.ok(performBasicAttack(w, p, 0));
    for (let n = 0; n < 45; n++) stepBarrageArrows(w, 1 / 60);
    assert.ok(ally.hp > 90 && ally.hasteTimer > 0);
    assert.equal(ally.voltStunTimer, 0);
    assert.equal(p.hp, 32);
  }
});
