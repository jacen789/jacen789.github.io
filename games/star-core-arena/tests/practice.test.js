import test from 'node:test';
import assert from 'node:assert/strict';
import { fangControl, hasSiegeWave, pilotFeat, pilotSummary } from '../js/core/battle-guide.js';
import { HEAD_R, HERO_ROSTER, TEAM_BLUE, TEAM_RED, WORLD_W, WORLD_H, isInRiver } from '../js/core/constants.js';
import { getMechTier } from '../js/core/roster.js';
import { getSkillAimSpec, launchEchoes, salvoTarget, steerEcho } from '../js/core/skill-targeting.js';
import { basicAttackPlan } from '../js/engine/basic-attack.js';
import { stepDecoys } from '../js/engine/hazards.js';
import { fireBarrageSalvo, queueSniperShot } from '../js/engine/projectiles.js';
import { predictKnockback } from '../js/core/valley.js';
import { createPracticeWorld, castPracticeSkill, placePracticeTarget, stopPracticePush } from '../js/engine/practice.js';
import { advancePulseKnockback, queuePulseKnockback } from '../js/engine/unit.js';
import { exposedArcs } from '../js/render/effects-guides.js';

function createTrial(skill, team = TEAM_BLUE) {
  return createPracticeWorld({ heroIdx: HERO_ROSTER.findIndex(h => h.skill === skill), team, coreMod: 0 });
}

function advance(world, frames) {
  for (let i = 0; i < frames; i++) world.simulate(1 / 60);
}

test('a practice target can be moved between banks, never into a wall or onto the pilot', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = createTrial('pulse', team);
    const [p, e] = w.mechs;
    const start = { x: e.x, y: e.y };
    assert.equal(isInRiver(e.x, e.y), true);
    placePracticeTarget(w, e, p.x, p.y);
    assert.deepEqual({ x: e.x, y: e.y }, start);
    const wall = w.obstacles[0];
    placePracticeTarget(w, e, wall.x, wall.y);
    assert.ok(Math.hypot(e.x - wall.x, e.y - wall.y) >= wall.r + HEAD_R - .01);
    placePracticeTarget(w, e, -999, 9999);
    assert.ok(e.x >= HEAD_R && e.x <= WORLD_W - HEAD_R && e.y <= WORLD_H - HEAD_R);
    placePracticeTarget(w, e, start.x, start.y);
    castPracticeSkill(w, 0);
    advance(w, 2);
    assert.ok(e.pulsePushTime > 0);
    placePracticeTarget(w, e, team ? WORLD_W - 1147 : 1147, team ? WORLD_H - 1487 : 1487);
    stopPracticePush(e);
    assert.equal(isInRiver(e.x, e.y), false);
    assert.equal(w.mechs[1].waterThreshold, null);
    const at = [e.x, e.y];
    advance(w, 20);
    assert.deepEqual([e.x, e.y], at);
    castPracticeSkill(w, 0);
    advance(w, 20);
    assert.ok(Math.hypot(e.x - at[0], e.y - at[1]) > 100);
    assert.equal(p.waterPushes, 0);
  }
});

test('one target and one cast are required for a multi-hit. Blocks never award a feat', () => {
  for (const shield of [true, false]) {
    for (const [skill, order, hits] of [['barrage', [0, 0], 3], ['barrage', [2], 3],
      ['decoy', [2, 1], 3], ['decoy', [0, 1], 2], ['ghost', [2, 0], 1]]) {
      const w = createTrial(skill);
      const [p, e] = w.mechs;
      placePracticeTarget(w, e, p.x + (skill === 'ghost' ? 105 : 70), p.y);
      if (shield) Object.assign(e, { shieldTimer: 3, shieldCharges: 9 });
      for (const slot of order) castPracticeSkill(w, slot, 0);
      advance(w, 36);
      assert.equal(p.featHits || 0, shield ? 0 : hits, skill);
      if (shield) assert.equal(pilotFeat(p), '');
      else assert.match(pilotSummary(p, true), new RegExp(String(hits)));
      if (skill === 'ghost') {
        assert.equal(p._ghostSiphonRefunds || 0, shield ? 0 : 1);
        assert.equal(e.woundTimer > 0, !shield);
      }
    }
  }
  const w = createTrial('decoy');
  castPracticeSkill(w, 1);
  assert.equal(pilotFeat(w.getLocalMech()), '');
});

test('the feat distinguishes a direct hit from a shot through the mountain', () => {
  for (const behind of [true, false]) for (const slot of [0, 2]) {
    const w = createTrial('sniper');
    const [p, e] = w.mechs;
    const wall = w.obstacles[0];
    if (behind) {
      p.x = e.x = wall.x;
      p.y = wall.y - 130;
      e.y = wall.y + 130;
    }
    const hp = e.hp;
    castPracticeSkill(w, slot, Math.atan2(e.y - p.y, e.x - p.x));
    advance(w, 54);
    assert.ok(e.hp < hp);
    assert.equal(pilotFeat(p), behind ? '隔墙命中 1 次' : '');
  }
});

test('real deflections, mine detonations, ally healing and water travel reach the debrief', () => {
  for (const [skill, slot, expected] of [
    ['shield', 2, /格挡 1 次/], ['blaze', 1, /火雷命中/],
    ['pulse', 2, /借水击退/], ['frost', 1, /借水击退/],
    ['frenzy', 2, /为队友恢复/], ['greed', 2, /为队友恢复/],
  ]) {
    const w = createTrial(skill);
    const [p, e] = w.mechs;
    castPracticeSkill(w, slot);
    if (skill === 'blaze') {
      assert.equal(pilotFeat(p), '', 'the initial push was not a mine');
      advance(w, 15);
      const mine = w.blazeZones[0];
      placePracticeTarget(w, e, mine.x + (mine.x - p.x) * .5, mine.y + (mine.y - p.y) * .5);
      stopPracticePush(e);
    }
    advance(w, 36);
    assert.match(pilotSummary(p, true), expected, skill);
  }
});

test('the opening drum strike can show the entire water bonus before any other body intervenes', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const [land, water] = [false, true].map(wet => {
      const w = createTrial('pulse', team);
      const [pilot, turtle, archer] = w.mechs;
      if (!wet) {
        placePracticeTarget(w, turtle, turtle.x + (team === TEAM_BLUE ? -274 : 274), turtle.y);
        stopPracticePush(turtle);
      }
      assert.equal(isInRiver(turtle.x, turtle.y), wet);
      const { x, y } = turtle;
      const archerAt = [archer.x, archer.y];
      castPracticeSkill(w, 0);
      const distance = Math.hypot(turtle.pulsePushX, turtle.pulsePushY);
      advance(w, 40);
      const actual = Math.hypot(turtle.x - x, turtle.y - y);
      assert.ok(actual > 0 && Math.abs(distance - actual) < .001);
      assert.deepEqual([archer.x, archer.y], archerAt);
      assert.equal(pilot.waterPushes, Number(wet));
      return actual;
    });
    assert.ok(Math.abs(water / land - 1.6) < .001);
  }
});

test('jumping over a stationary opponent lands behind it without shoving it forward in midair', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (const rate of [20, 30, 60, 120]) {
      const w = createTrial('pulse', team);
      const [bull, turtle, archer] = w.mechs;
      assert.ok(isInRiver(turtle.x, turtle.y));
      assert.ok(!isInRiver(archer.x, archer.y));
      castPracticeSkill(w, 1);
      const end = bull.landing;
      const dest = predictKnockback(w, turtle, end, end.skill.push, end.radius);
      const startX = turtle.x;
      const direction = Math.sign(bull.x - startX);
      for (let i = 0; i < rate; i++) {
        w.simulate(1 / rate);
        if (bull.landing) assert.equal(turtle.x, startX);
      }
      assert.equal(Math.sign(turtle.x - startX), direction);
      assert.ok(Math.hypot(bull.x - end.x, bull.y - end.y) < .001);
      assert.ok(Math.hypot(turtle.x - dest.x, turtle.y - dest.y) < .001);
      assert.equal(bull.waterPushes, 1);
    }
  }
});

test('only the additional distance actually travelled counts as a river push', () => {
  const w = createTrial('frost');
  const [p, target] = w.mechs;
  p.frostTimer = 2;
  Object.assign(p, { x: 525, y: 1830 });
  Object.assign(target, { x: 525, y: 1880 });
  queuePulseKnockback(target, p, 100, 170, p.id, w);
  advancePulseKnockback(target, .24, w.mechs, w.structures);
  assert.equal(p.waterPushes, 0, 'a ridge stopped the push early');
  target.x = 1400;
  target.y = 1400;
  queuePulseKnockback(target, { x: 1300, y: 1400 }, 100, 170, p.id, w);
  advancePulseKnockback(target, .12, w.mechs, w.structures);
  assert.equal(p.waterPushes, 0, 'too early to credit a push');
  advancePulseKnockback(target, .1, w.mechs, w.structures);
  advancePulseKnockback(target, .1, w.mechs, w.structures);
  assert.equal(p.waterPushes, 1);
  assert.match(pilotSummary(p, true), /借水击退 1 次/);
  p.damageDealt = 800;
  assert.match(pilotSummary(p, false, true, { hp: 157, maxHp: 2400 }), /7%.*灵玉/);
});

test('every kit can be rehearsed repeatedly with a wounded ally, an answering archer and no lane waves', () => {
  for (const hero of HERO_ROSTER) {
    const w = createTrial(hero.skill);
    const [pilot, , archer, ally] = w.mechs;
    assert.equal(new Set(w.mechs.map(m => m.heroIdx)).size, 4);
    assert.equal(pilot.team, ally.team);
    assert.ok(ally.hp < ally.maxHp);
    for (const slot of [-1, 0, 1, 2, 2]) {
      castPracticeSkill(w, slot);
      assert.ok((slot < 0 ? pilot.attackCd : pilot.skillCooldowns[slot]) > 0);
      for (let i = 0; i < 20; i++) w.simulate(.025);
      if (slot < 0) assert.ok(archer.attackCd > 0);
    }
    assert.equal(w.minions.length, 0);
    assert.equal(w.state, 'playing');
    assert.equal(w.mechs.length, 4);
    assert.equal(w.mechs.some(m => !Number.isFinite(m.hp + m.x + m.y)), false);
  }
});

test('resonance shows only the exterior edges of identical, overlapping and separate echoes', () => {
  const full = Math.PI * 2;
  const origin = { x: 0, y: 0 };
  assert.deepEqual(exposedArcs([origin, origin], 0, 100), [[0, full]]);
  assert.deepEqual(exposedArcs([origin, origin], 1, 100), []);
  assert.deepEqual(exposedArcs([origin, { x: 201, y: 0 }], 0, 100), [[0, full]]);
  const overlap = [origin, { x: 100, y: 0 }, { x: -100, y: 0 }];
  const arcs = exposedArcs(overlap, 0, 100);
  assert.equal(arcs.length, 2);
  const length = arcs.reduce((n, [a, b]) => n + b - a, 0);
  assert.ok(Math.abs(length - full / 3) < 1e-6);
});

test('previewing the empowered third hit costs nothing and matches the resulting arc or bolt', () => {
  for (const hero of HERO_ROSTER) {
    const w = createTrial(hero.skill);
    const p = w.getLocalMech();
    p.attackCombo = 2;
    p.spellbladeTimer = 1;
    const plan = basicAttackPlan(w, p);
    assert.ok(plan.empowered && plan.hasSpellblade);
    assert.equal(p.attackCombo, 2);
    assert.equal(p.spellbladeTimer, 1);
    castPracticeSkill(w, -1);
    const attack = plan.cfg.melee ? w.slashArcs[0] : w.barrageArrows[0];
    assert.equal(attack.angle, plan.angle);
    assert.equal(attack.radius, plan.cfg.melee ? plan.range : plan.radius);
    if (!plan.cfg.melee) assert.equal(attack.maxRange, plan.maxRange);
    assert.equal(p.attackCombo, 0);
    assert.equal(p.spellbladeTimer, 0);
  }
});

test('the two ranged ultimates anticipate a visible target and respect a manual first shot', () => {
  for (const skill of ['sniper', 'barrage']) {
    for (const aim of [null, .7]) {
      const w = createTrial(skill);
      const [p, hidden, visible] = w.mechs;
      w.isMechStealthedFrom = target => target === hidden;
      const { range } = getSkillAimSpec(p, 2);
      const sniper = skill === 'sniper';
      const target = salvoTarget(w, p, range, sniper);
      assert.equal(target, visible);
      const expected = aim ?? Math.atan2(target.y - p.y, target.x - p.x);
      castPracticeSkill(w, 2, aim);
      if (sniper) {
        queueSniperShot(w, p);
        assert.equal(w.sniperBeams[0].angle, expected);
        assert.equal(w.sniperBeams[0].range, range);
      } else {
        fireBarrageSalvo(w, p);
        const arrows = w.barrageArrows;
        assert.ok(Math.abs((arrows[0].angle + arrows.at(-1).angle) / 2 - expected) < .00001);
        assert.equal(arrows[0].maxRange, range);
      }
    }
  }
});

test('fox preview and moving echoes follow the same opening path and ignore hidden units', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = createTrial('decoy', team);
    const [p, hidden, visible] = w.mechs;
    const aim = p.angle;
    const tier = getMechTier(p);
    w.isMechStealthedFrom = target => target === hidden;
    const ghosts = launchEchoes(p.x, p.y, aim, tier.decoyCount, tier.decoySpeedMult, p.id, team);
    assert.equal(w.decoys.length, 0);
    castPracticeSkill(w, 2, aim);
    for (let i = 0; i < 5; i++) {
      for (const echo of ghosts) assert.equal(steerEcho(w, echo, 1 / 30), visible);
      stepDecoys(w, 1 / 30);
      const points = echoes => echoes.map(e => [e.x, e.y, e.angle]);
      assert.deepEqual(points(ghosts), points(w.decoys));
    }
  }
});

test('drills use the real arena on both sides and never quietly add bots after three seconds', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (const [scene, seats] of [['river', 4], ['siege', 2], ['jungle', 1]]) {
      const w = createPracticeWorld({ scene, heroIdx: 6, team, coreMod: 0 });
      assert.equal(w.structures.length, 14);
      assert.equal(w.neutrals.length, 6);
      assert.equal(w.portals.length, 2);
      if (scene === 'siege') {
        const tower = w.structures.find(s => s.team !== team && s.lane === 'mid' && s.role === 'outer');
        assert.equal(w.minions.length, 3);
        assert.equal(hasSiegeWave(tower, w.minions), false);
        advance(w, 150);
        assert.ok(hasSiegeWave(tower, w.minions));
        assert.equal(tower.hp, tower.maxHp, 'shield bearers enter before the first strike');
        advance(w, 45);
        assert.ok(tower.hp < tower.maxHp);
        assert.ok(w.minions.some(m => m.id === tower.lockedTargetId));
      }
      advance(w, 60 * 14);
      assert.equal(w.mechs.length, seats);
      assert.equal(w.pendingSpawns.length, 0);
      assert.ok(!w.mechs.some(m => m.kind === 'bot'));
      if (scene !== 'siege') assert.equal(w.minions.length, 0);
      // Only siege earns the team reward when the unopposed wave takes the tower.
      if (scene === 'siege') assert.equal(w.structures.filter(s => s.destroyed).length, 1);
      assert.equal(w.getLocalMech().powerLen, scene === 'siege' ? 7 : 5);
    }
  }
});

test('every beast earns the bird effect without walking to the camp, in both orientations', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) for (const { idx: heroIdx } of HERO_ROSTER) {
    const w = createPracticeWorld({ scene: 'jungle', heroIdx, team, coreMod: 0 });
    const pilot = w.getLocalMech();
    const bird = w.neutrals.find(c => c.kind === 'blue_buff' && Math.hypot(c.x - pilot.x, c.y - pilot.y) < 200);
    assert.ok(bird.alive);
    w.setBasicAttackHold(true, pilot);
    for (let i = 0; i < 1000 && bird.alive; i++) w.simulate(1 / 60);
    w.setBasicAttackHold(false, pilot);
    assert.ok(!pilot.dead && !bird.alive && !bird.dropTime);
    assert.ok(pilot.blueBuffTimer > 24);
    const remaining = pilot.blueBuffTimer;
    assert.ok(Math.hypot(bird.x - pilot.x, bird.y - pilot.y) > 125);
    assert.equal(getMechTier(pilot).level, 2);
    pilot.moveThrottle = 1;
    pilot.targetAngle = Math.atan2(bird.y - pilot.y, bird.x - pilot.x);
    advance(w, 60);
    assert.equal(bird.dropTime, 0);
    assert.ok(Math.abs(pilot.blueBuffTimer - (remaining - 1)) < 1e-8, 'walking over the camp cannot renew the effect');
  }
});

test('the fang drill stages a live flank, awards nothing on entry and rewards an escort in either view', () => {
  for (const team of [0, 1]) {
    const results = [];
    for (const collect of [false, true]) {
      const w = createPracticeWorld({ scene: 'fang', team, heroIdx: 6, coreMod: 0 });
      const p = w.getLocalMech();
      const camp = w.neutrals.find(c => c.kind === 'overlord');
      const tower = w.structures.find(s => s.team !== team && s.lane === 'bottom' && s.role === 'outer');
      assert.ok(camp.alive && camp.hp > 0 && !camp.dropTime && !p.overlordBuffTimer);
      assert.ok(w.minions.length === 3 && w.minions.every(s => s.team === team && s.lane === tower.lane));
      w.setBasicAttackHold(true, p);
      for (let i = 0; i < 240 && camp.alive; i++) advance(w, 1);
      w.setBasicAttackHold(false, p);
      assert.ok(camp.dropTime && !p.overlordBuffTimer);
      if (collect) {
        p.targetAngle = Math.atan2(camp.y - p.y, camp.x - p.x);
        p.moveThrottle = 1;
        advance(w, 42);
        p.moveThrottle = 0;
        assert.equal(p.overlordBuffTimer, 0, 'the fang is still in flight');
        advance(w, 40);
        assert.ok(p.overlordBuffTimer > 44);
        // Leave the lair for the edge of the tower. The hero never attacks it.
        const target = team ? { x: 1830, y: 2300 } : { x: 2300, y: 1830 };
        p.moveThrottle = 1;
        p.targetAngle = Math.atan2(target.y - p.y, target.x - p.x);
        for (let i = 0; i < 200 && Math.hypot(target.x - p.x, target.y - p.y) > 8; i++) advance(w, 1);
        p.moveThrottle = 0;
      }
      while (w.simTime < 8.8) advance(w, 1);
      results.push(tower.maxHp - tower.hp);
      assert.ok(!p.siegeDamage && !p.dead);
      assert.equal(w.mechs.length, 2);
      assert.deepEqual(w.mechs.map(m => m.kind), ['local', 'remote']);
      assert.equal(w.pendingSpawns.length, 0);
      while (w.simTime < 14) advance(w, 1);
      assert.equal(tower.destroyed, collect);
      assert.equal(camp.dropTime, 0);
    }
    assert.deepEqual(results, [86, 172]);
  }
});

test('the fang drill lets either seat drag in a rival, hold the ring and knock them out', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = createPracticeWorld({ scene: 'fang', team, heroIdx: 6, coreMod: 0 });
    const [pilot, rival] = w.mechs;
    const camp = w.neutrals.find(c => c.kind === 'overlord');
    // Kui's third basic hit already knocks a peripheral target clear.
    // On the centre stone that first push still leaves the rival inside.
    placePracticeTarget(w, rival, camp.x, camp.y);
    stopPracticePush(rival);
    w.setBasicAttackHold(true, pilot);
    for (let i = 0; i < 240 && camp.alive; i++) advance(w, 1);
    w.setBasicAttackHold(false, pilot);
    assert.ok(camp.dropTime > 0 && !rival.overlordBuffTimer);
    pilot.targetAngle = Math.atan2(camp.y - pilot.y, camp.x - pilot.x);
    pilot.moveThrottle = 1;
    advance(w, 33);
    pilot.moveThrottle = 0;
    advance(w, 75);
    assert.ok(fangControl(camp, w.mechs).contested);
    assert.ok(castPracticeSkill(w, 0));
    advance(w, 20);
    assert.ok(pilot.overlordBuffTimer > 44 && !rival.overlordBuffTimer && !camp.dropTime);
  }
});
