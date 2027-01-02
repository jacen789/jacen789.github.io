import test from 'node:test';
import assert from 'node:assert/strict';
import { drillHint } from '../js/ui/field-drills.js';
import { isWingfish } from '../js/core/lanes.js';
import { hasSiegeWave } from '../js/core/siege.js';
import { battleGoal, fangControl, pilotFeat, pilotSummary } from '../js/core/battle-guide.js';
import { ARENA_WILDLIFE, ARENA_OBSTACLES, BEAST_SPACING, HEAD_R, HERO_ROSTER, TEAM_BLUE, TEAM_RED, WORLD_W, WORLD_H, isInRiver } from '../js/core/constants.js';
import { getMechTier } from '../js/core/roster.js';
import { getSkillAimSpec, launchEchoes, salvoTarget, steerEcho } from '../js/core/skill-targeting.js';
import { basicAttackPlan } from '../js/engine/basic-attack.js';
import { deployFormation } from '../js/engine/minions.js';
import { getTeamTurret } from '../js/engine/objectives.js';
import { stepDecoys } from '../js/engine/hazards.js';
import { fireBarrageSalvo, queueSwoop } from '../js/engine/projectiles.js';
import { isOnWater, predictKnockback, teamAngle } from '../js/core/valley.js';
import { createPracticeWorld, castPracticeSkill, placePracticeTarget, stoppedByRival, stopPracticePush } from '../js/engine/practice.js';
import { advancePulseKnockback, queuePulseKnockback } from '../js/engine/unit.js';
import { TrainingGround } from '../js/ui/practice.js';
import { drawObjectiveCue } from '../js/render/edge-indicators.js';
import { exposedArcs } from '../js/render/aim-guides.js';

function createTrial(skill, team = TEAM_BLUE) {
  return createPracticeWorld({ heroIdx: HERO_ROSTER.findIndex(h => h.skill === skill), team, coreMod: 0 });
}

function advance(world, frames) {
  for (let i = 0; i < frames; i++) world.simulate(1 / 60);
}

test('practice only explains a real head-on block, not a sidestep, a pause or a leap', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = createTrial('pulse', team);
    const [pilot, rival] = w.mechs;
    pilot.targetAngle = Math.atan2(rival.y - pilot.y, rival.x - pilot.x);
    pilot.moveThrottle = 1;
    advance(w, 30);
    assert.equal(stoppedByRival(w, pilot), true);
    pilot.moveThrottle = 0;
    advance(w, 1);
    assert.equal(stoppedByRival(w, pilot), false);
    pilot.moveThrottle = 1;
    pilot.targetAngle += Math.PI / 2;
    advance(w, 2);
    assert.equal(stoppedByRival(w, pilot), false);
    castPracticeSkill(w, 1);
    advance(w, 6);
    assert.ok(pilot.overfly);
    assert.equal(stoppedByRival(w, pilot), false);
  }
});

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
    placePracticeTarget(w, e, WORLD_W / 2 + (team ? 253 : -253), WORLD_H / 2 + (team ? -87 : 87));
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
      // Isolate the chosen shield. An unguarded archer in a second
      // echo is a legitimate multi-hit, even when this defender blocks.
      placePracticeTarget(w, w.mechs[2], p.x + 640, p.y + 415);
      placePracticeTarget(w, e, p.x + (skill === 'ghost' ? 105 : BEAST_SPACING), p.y);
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

test('real river walls distinguish blocked feathers, water launches and hunting shadows', () => {
  for (const route of ['clear', 'wet', 'dry']) for (const slot of [0, 2]) {
    const w = createTrial('sniper');
    const [p, e] = w.mechs;
    // A tower at the dry wall would also wound this enemy and mask a miss.
    w.structures = [];
    w.neutrals = [];
    const behind = route !== 'clear';
    if (behind) {
      const wall = w.obstacles.find(o => isInRiver(o.x, o.y - 130) === (route === 'wet'));
      p.x = e.x = wall.x;
      p.y = wall.y - 130;
      e.y = wall.y + 130;
    }
    const hp = e.hp;
    castPracticeSkill(w, slot, Math.atan2(e.y - p.y, e.x - p.x));
    advance(w, 54);
    const blocked = route === 'dry' && slot === 0;
    assert.equal(e.hp < hp, !blocked);
    assert.equal(pilotFeat(p), behind && !blocked ? '隔墙命中 1 次' : '');
  }
});

test('real deflections, mine detonations, ally healing and water travel reach the debrief', () => {
  for (const [skill, slot, expected] of [
    ['shield', 2, /格挡 1 次/], ['blaze', 1, /火雷命中/],
    ['pulse', 2, /借水击退/],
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
      assert.ok(isInRiver(archer.x, archer.y));
      castPracticeSkill(w, 1);
      const end = bull.landing;
      assert.ok(Math.hypot(archer.x - end.x, archer.y - end.y) > end.radius);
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
  const ridge = ARENA_OBSTACLES[0];
  Object.assign(p, { x: ridge.x, y: ridge.y - 130 });
  Object.assign(target, { x: ridge.x, y: ridge.y - 80 });
  queuePulseKnockback(target, p, 100, 170, p.id, w);
  advancePulseKnockback(target, .24, w.mechs, w.structures);
  assert.equal(p.waterPushes, 0, 'a ridge stopped the push early');
  target.x = WORLD_W / 2;
  target.y = WORLD_H / 2;
  queuePulseKnockback(target, { x: target.x - 100, y: target.y }, 100, 170, p.id, w);
  advancePulseKnockback(target, .12, w.mechs, w.structures);
  assert.equal(p.waterPushes, 0, 'too early to credit a push');
  advancePulseKnockback(target, .1, w.mechs, w.structures);
  advancePulseKnockback(target, .1, w.mechs, w.structures);
  assert.equal(p.waterPushes, 1);
  assert.match(pilotSummary(p, true), /借水击退 1 次/);
  p.damageDealt = 800;
  assert.match(pilotSummary(p, false, true, { hp: 157, maxHp: 2400 }), /7%.*木禾/);
});

test('[slow] every kit can be rehearsed repeatedly with a wounded ally, an answering archer and no lane waves', () => {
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
    // An incoming volley may already be in the air in the bird drill.
    const shots = plan.cfg.melee ? w.slashArcs : w.barrageArrows.filter(a => a.owner === p.id);
    assert.equal(shots.length, 1);
    const [attack] = shots;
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
        queueSwoop(w, p);
        assert.equal(w.swoops[0].angle, expected);
        assert.equal(w.swoops[0].range, range);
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

test('[slow] drills use the real arena on both sides and never quietly add bots after three seconds', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (const [scene, seats] of [['river', 4], ['siege', 2], ['jungle', 1]]) {
      const w = createPracticeWorld({ scene, heroIdx: 6, team, coreMod: 0 });
      assert.equal(w.structures.length, 20);
      assert.equal(w.neutrals.length, ARENA_WILDLIFE.length);
      assert.equal(w.portals.length, 2);
      if (scene === 'siege') {
        const tower = w.structures.find(s => s.team !== team && s.lane === 'mid' && s.role === 'outer');
        assert.equal(tower.hp, 960);
        assert.equal(tower.maxHp, 3000);
        assert.equal(w.minions.length, 5);
        assert.equal(hasSiegeWave(w, tower), false);
        advance(w, 150);
        assert.ok(hasSiegeWave(w, tower));
        assert.equal(tower.hp, 960, 'shield bearers enter before the first strike');
        advance(w, 45);
        assert.ok(tower.hp < 960);
        assert.ok(w.minions.some(m => m.id === tower.lockedTargetId));
        const p = w.getLocalMech();
        p.targetAngle = Math.atan2(tower.y - p.y, tower.x - p.x);
        p.moveThrottle = 1;
        for (let i = 0; i < 60 && Math.hypot(tower.x - p.x, tower.y - p.y) > 220; i++) advance(w, 1);
        p.moveThrottle = 0;
        p.input.attackHeld = true;
        advance(w, 60 * 3);
        p.input.attackHeld = false;
      }
      advance(w, 60 * 14);
      assert.equal(w.mechs.length, seats);
      assert.equal(w.pendingSpawns.length, 0);
      assert.ok(!w.mechs.some(m => m.kind === 'bot'));
      if (scene !== 'siege') assert.equal(w.minions.length, 0);
      // The pilot joins the push only after the shields enter the ring.
      if (scene === 'siege') assert.ok(w.getLocalMech().siegeDamage > 0);
      if (scene === 'siege') assert.equal(w.structures.filter(s => s.destroyed).length, 1);
      assert.equal(w.getLocalMech().powerLen, scene === 'siege' ? 7 : 5);
    }
  }
});

test('[slow] every beast earns the bird effect without walking to the camp, in both orientations', () => {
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
      assert.ok(w.minions.length === 5 && w.minions.every(s => s.team === team && s.lane === tower.lane));
      assert.equal(tower.hp, 960);
      assert.equal(tower.maxHp, 3000);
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
        // Leave by the end of the lair wall, then turn behind the
        // outer rampart. The escort reaches the archers without aggro.
        p.moveThrottle = 1;
        for (const [dx, dy] of [[-386, -92], [-372, 181], [-162, 274]]) {
          const x = tower.x + (team ? dy : dx), y = tower.y + (team ? dx : dy);
          const gap = () => Math.hypot(x - p.x, y - p.y);
          for (let i = 0; i < 180 && gap() > 8; i++) {
            p.targetAngle = Math.atan2(y - p.y, x - p.x);
            advance(w, 1);
            assert.ok(Math.hypot(tower.x - p.x, tower.y - p.y) > tower.attackRange);
          }
          assert.ok(gap() <= 8);
        }
        p.moveThrottle = 0;
        assert.ok(w.simTime < 8.8);
      }
      // The nearer thrower on either curved approach must hit before comparing.
      while (w.simTime < 9) advance(w, 1);
      results.push(960 - tower.hp);
      assert.ok(!p.siegeDamage && !p.dead);
      assert.equal(w.mechs.length, 2);
      assert.deepEqual(w.mechs.map(m => m.kind), ['local', 'remote']);
      assert.equal(w.pendingSpawns.length, 0);
      while (w.simTime < 16) advance(w, 1);
      assert.equal(tower.destroyed, collect);
      assert.equal(camp.dropTime, 0);
    }
    assert.deepEqual(results, [4 * 11 + 39, 2 * (4 * 11 + 39)]);
  }
});

test('either carrier can follow the displayed turns out of the lair to a complete siege without taking fire', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = createPracticeWorld({ scene: 'fang', team, heroIdx: 6, coreMod: 0 });
    const p = w.getLocalMech();
    const tower = getTeamTurret(w, 1 - team, 'bottom');
    const camp = w.practice.camp;
    let angle;
    const ctx = new Proxy({ rotate(a) { angle = a; } }, { get: (t, k) => t[k] ?? (() => {}) });
    const cue = () => {
      angle = null;
      drawObjectiveCue(ctx, w, p, w.elapsed);
      return angle;
    };
    assert.equal(cue(), null);
    w.setBasicAttackHold(true, p);
    for (let i = 0; i < 240 && camp.alive; i++) advance(w, 1);
    w.setBasicAttackHold(false, p);
    p.targetAngle = Math.atan2(camp.y - p.y, camp.x - p.x);
    p.moveThrottle = 1;
    advance(w, 42);
    p.moveThrottle = 0;
    advance(w, 40);
    assert.ok(p.overlordBuffTimer > 0);
    assert.equal(battleGoal(w.structures, p, w).label, team ? '护送上路' : '护送下路');
    assert.ok(Number.isFinite(cue()));
    w._camPeek = { active: true };
    assert.equal(cue(), null);
    w._camPeek = null;
    while (w.simTime < 16 && !tower.destroyed) {
      const turn = cue();
      p.moveThrottle = turn == null ? 0 : 1;
      if (turn != null) p.targetAngle = teamAngle(turn, p.team);
      advance(w, 12);
      assert.ok(Math.hypot(p.x - tower.x, p.y - tower.y) > tower.attackRange);
    }
    assert.ok(tower.destroyed);
    assert.ok(!p.siegeDamage && !p.dead);
    assert.equal(cue(), null, 'the next tower is outside this drill');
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

test('the drill credits actual drum and claw hits, not an empty leap or the number of tails launched', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = createTrial('pulse', team);
    castPracticeSkill(w, 1);
    castPracticeSkill(w, 0);
    advance(w, 15);
    assert.equal(pilotFeat(w.getLocalMech()), '');
    advance(w, 17);
    assert.match(pilotFeat(w.getLocalMech()), /重鼓命中/);

    const claw = createTrial('ghost', team);
    const [p, rival] = claw.mechs;
    castPracticeSkill(claw, 1, Math.atan2(rival.y - p.y, rival.x - p.x));
    assert.equal(pilotFeat(p), '');
    advance(claw, 20);
    assert.equal(pilotFeat(p), '五尾合刃 · 5 刃齐中');
    assert.equal(p.featHits || 0, 0);
  }
});

test('the same shore defender moves much farther after water reaches its feet, from either seat', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const distances = [];
    for (const layWater of [false, true]) {
      const w = createTrial('frost', team);
      const [pilot, turtle] = w.mechs;
      assert.equal(isOnWater(w, turtle), false);
      const { x, y } = turtle;
      if (layWater) {
        castPracticeSkill(w, 0);
        assert.equal(isOnWater(w, turtle), false);
        advance(w, 20);
        assert.equal(isOnWater(w, turtle), true);
      }
      castPracticeSkill(w, 1);
      advance(w, 30);
      distances.push(Math.hypot(x - turtle.x, y - turtle.y));
      assert.equal(/借水击退/.test(pilotSummary(pilot, true)), layWater);
    }
    assert.ok(distances[0] > 80);
    assert.ok(Math.abs(distances[1] / distances[0] - 1.6) < .001);
  }
});

test('leaving the echo behind lets a single resonance move the two sparring partners in opposite ways', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = createTrial('decoy', team);
    const [fox, turtle, archer] = w.mechs;
    castPracticeSkill(w, 0);
    advance(w, 18);
    const [echo] = w.decoys;
    const near = () => Math.hypot(fox.x - turtle.x, fox.y - turtle.y);
    const far = () => Math.hypot(echo.x - archer.x, echo.y - archer.y);
    const [before, outside] = [near(), far()];
    castPracticeSkill(w, 1);
    advance(w, 20);
    assert.ok(near() > before + 60);
    assert.ok(far() < outside - 60);
    assert.match(pilotFeat(fox), /共鸣叠加 2 重/);
  }
});

test('a dive scores only when it lands, and a close fan can hit three times without overlap', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = createTrial('sniper', team);
    const [eagle] = w.mechs;
    castPracticeSkill(w, 1);
    advance(w, 20);
    assert.equal(pilotFeat(eagle), '');
    advance(w, 30);
    assert.match(pilotFeat(eagle), /啼猎命中 1 次/);
    const f = createTrial('barrage', team);
    const [fish, foe] = f.mechs;
    assert.ok(Math.hypot(fish.x - foe.x, fish.y - foe.y) >= BEAST_SPACING);
    castPracticeSkill(f, 0);
    advance(f, 20);
    assert.match(pilotFeat(fish), /3 箭齐中/);
  }
});

test('the practice readout waits for a splash or converging volley and reports the current move', () => {
  function drill(skill, sequence) {
    const world = createTrial(skill);
    const help = { textContent: '' };
    const trial = Object.assign(Object.create(TrainingGround.prototype), {
      app: { vibrate() {} }, world, help, running: 0, feat: '', pushes: 0, healing: 0,
    });
    const changes = [];
    for (const [slot, frames] of sequence) {
      assert.ok(trial.cast(slot, null));
      for (let i = 0; i < frames; i++) {
        world.simulate(1 / 60);
        trial.feedback(world.getLocalMech());
        if (changes[changes.length - 1] !== help.textContent) changes.push(help.textContent);
      }
    }
    return changes.filter(Boolean);
  }
  assert.deepEqual(drill('frost', [[1, 45]]), ['试试引水再推']);
  assert.deepEqual(drill('frost', [[0, 24], [1, 45]]), ['水到脚下再用回澜', '借水击退 1 次']);
  assert.deepEqual(drill('ghost', [[1, 45]]), ['五尾合刃 · 5 刃齐中']);
  assert.deepEqual(drill('shield', [[1, 45]]), ['格挡成功 · 飞箭弹回']);
  assert.deepEqual(drill('blaze', [[1, 10], [0, 45]]), ['火雷命中 1 次']);
  // The practice archer fires one ordinary arrow in answer to the initial screen.
  assert.deepEqual(drill('frenzy', [[1, 1], [1, 1], [1, 1]]), ['截住 3 支飞箭', '截住 1 支飞箭', '等箭进圈再展羽']);
  assert.deepEqual(drill('barrage', [[0, 12], [1, 45]]), ['一轮 3 箭齐中', '3 箭齐中 · 借水长跃']);
});

test('all ten new opening lessons can be completed by tapping their real skills from either bank', () => {
  const routines = [
    ['stone', '借石得盾', [[0, 21], [1, 25]]],
    ['quill', '收毫命中', [[0, 20], [2, 47]]],
    ['venom', '借水噬敌', [[0, 23], [2, 55]]],
    ['drought', '双身交击', [[0, 16]]],
    ['warden', '九尾逐敌', [[0, 25], [2, 23]]],
    ['flood', '涉水角抵', [[1, 21], [0, 30]]],
    ['coil', '盘尾钩中', [[null, 36], [0, 26]]],
    ['hunt', '御兵拦箭', [[1, 19], [2, 27], [0, 27]]],
    ['dance', '舞步救援 3 次', [[2, 225]]],
    ['longevity', '挡下致命一击', [[1, 49]]],
  ];
  for (const team of [TEAM_BLUE, TEAM_RED]) for (const [skill, feat, steps] of routines) {
    const world = createTrial(skill, team);
    const [pilot, , , ally] = world.mechs;
    const trial = Object.assign(Object.create(TrainingGround.prototype), {
      world, app: { vibrate() {} }, help: { textContent: '' }, running: 0, feat: '', pushes: 0, healing: 0,
    });
    const hints = new Set();
    assert.equal(pilotFeat(pilot), '');
    for (const [slot, frames] of steps) {
      if (slot != null) assert.ok(trial.cast(slot, null), skill);
      for (let i = 0; i < frames; i++) {
        world.simulate(1 / 60);
        trial.feedback(pilot);
        hints.add(trial.help.textContent);
      }
    }
    const result = pilotFeat(pilot);
    assert.ok(result.includes(feat), skill);
    assert.ok(hints.has(result), skill);
    if (skill === 'hunt') {
      assert.ok(hints.has('逐豹命中 · 试试虎搏'));
      assert.equal(trial.help.textContent, '虎搏命中');
    }
    if (skill === 'warden') assert.ok(world.mechs[1].hp < world.mechs[1].maxHp - 42);
    if (skill === 'longevity') assert.deepEqual([ally.hp, ally.dead, ally.graceTimer], [24, false, 0]);
  }
});

test('every beast defends its own tower against the same five enemies and an out-of-ring archer', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) for (const hero of HERO_ROSTER) {
    const w = createPracticeWorld({ heroIdx: hero.idx, team, coreMod: 1, scene: 'defense' });
    const [pilot, archer] = w.mechs;
    const home = getTeamTurret(w, team);
    assert.equal(pilot.heroIdx, hero.idx);
    assert.equal(pilot.coreMod, 1);
    assert.equal(pilot.team, home.team);
    assert.equal(archer.team, 1 - team);
    assert.equal(archer.ownSkill, 'sniper');
    assert.ok(archer.sniperTimer > 0);
    assert.ok(Math.hypot(home.x - archer.x, home.y - archer.y) > home.attackRange);
    assert.equal(w.minions.length, 5);
    assert.ok(w.minions.every(m => m.team === archer.team));
    assert.equal(w.minions.filter(m => m.ranged).length, 1);
    assert.ok(!hasSiegeWave(w, home));
    assert.equal(w.simTime, 0);
  }
});

test('the remaining fish is never mistaken for the shell guard in a defense drill', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const world = createPracticeWorld({ heroIdx: 2, team, coreMod: 0, scene: 'defense' });
    const tower = getTeamTurret(world, team);
    const hint = () => drillHint({ world, tower }, world.mechs[0]);
    world.swoops.length = 0;
    assert.match(hint(), /举父/);
    world.minions = world.minions.filter(m => !m.ranged);
    assert.match(hint(), /蠃鱼/);
    world.minions.find(isWingfish).alive = false;
    assert.match(hint(), /蠃鱼/);
    world.minions.find(m => m.alive && isWingfish(m)).alive = false;
    assert.match(hint(), /蛫/);
  }
});

test('[slow] sidestepping saves the tower by a sliver and clearing the wave saves over a third of the starting health', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) for (const hz of [24, 60]) for (const style of ['idle', 'dodge', 'clear']) {
    const w = createPracticeWorld({ heroIdx: 2, team, coreMod: 1, scene: 'defense' });
    const [pilot, archer] = w.mechs;
    const home = getTeamTurret(w, team);
    assert.equal(home.maxHp, 3000);
    assert.equal(home.hp, 960);
    const hp = pilot.hp;
    for (let i = 0; i < 18 * hz && !home.destroyed; i++) {
      const t = i / hz;
      pilot.input.attackHeld = style === 'clear';
      pilot.targetAngle = (team === TEAM_BLUE ? 0 : Math.PI) + Math.PI / 4;
      pilot.moveThrottle = style === 'dodge' && t >= .15 && t < .71 ? 1 : 0;
      w.simulate(1 / hz);
      if (i === Math.ceil(.55 * hz)) assert.equal(pilot.hp, hp, 'the eagle has launched but not arrived');
      if (i === Math.ceil(.92 * hz)) {
        assert.equal(home.hp, 960);
        assert.equal(pilot.hp === hp, style === 'dodge');
      }
      if (i === 3 * hz) {
        assert.ok(hasSiegeWave(w, home));
        assert.equal(archer.siegeDamage > 0, style !== 'dodge');
      }
    }
    assert.equal(home.destroyed, style === 'idle');
    if (style === 'idle') assert.equal(home.hp, 0);
    else {
      assert.equal(w.minions.length, 0);
      if (style === 'dodge') assert.equal(home.hp, 18);
      else assert.equal(home.hp, 668);
    }
  }
});

test('an unescorted five leaves the same sliver on consecutive waves without granting free experience', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (const wave of [1, 2]) {
      const w = createPracticeWorld({ heroIdx: 6, team, coreMod: 0, scene: 'siege' });
      const tower = getTeamTurret(w, 1 - team);
      if (wave === 2) {
        const lead = w.minions[0].along;
        w.minions.length = 0;
        w.wave = wave;
        deployFormation(w, team, lead);
      }
      assert.equal(w.minions.filter(isWingfish).length, 2);
      advance(w, 60 * 20);
      assert.equal(tower.maxHp, 3000);
      assert.equal(tower.hp, 18);
      assert.equal(tower.destroyed, false);
      assert.equal(w.minions.length, 0);
      assert.equal(w.getLocalMech().powerLen, 5);
    }
  }
});
