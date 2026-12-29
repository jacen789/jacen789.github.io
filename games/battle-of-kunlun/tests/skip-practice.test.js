import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, STONE_SOURCE } from '../js/core/constants.js';
import { isOnWater } from '../js/core/valley.js';
import { castPracticeSkill, createPracticeWorld, placePracticeTarget } from '../js/engine/practice.js';
import { firstThrowHint } from '../js/ui/field-drills.js';

function practice(heroIdx, team, bank = false) {
  const world = createPracticeWorld({ heroIdx, team, bank, scene: 'skip', coreMod: 0 });
  const [pilot, ally] = world.mechs;
  const shot = world.practice.firstStone;
  const hint = () => firstThrowHint(world, pilot);
  const setup = [pilot, ally, world.minions[0]].map(m => [m.x, m.y, m.hp]);
  const dodge = () => {
    pilot.moveThrottle = pilot.input.moveThrottle = 1;
    pilot.input.angle = pilot.targetAngle = team ? Math.PI : 0;
  };
  const untilLanding = (hz = 60) => {
    let frames = 0;
    while (world.barrageArrows.includes(shot) && frames++ < hz) world.simulate(1 / hz);
    assert.ok(!world.barrageArrows.includes(shot));
  };
  return { world, pilot, ally, shot, hint, setup, dodge, untilLanding };
}

test('[slow] every beast can let the first stone go by, but the same step only saves the ally on dry ground', () => {
  for (const team of [0, 1]) for (const hero of HERO_ROSTER) {
    const wet = practice(hero.idx, team);
    const dry = practice(hero.idx, team, true);
    assert.deepEqual(wet.setup, dry.setup);
    assert.deepEqual(wet.shot, dry.shot);
    for (const trial of [wet, dry]) {
      const { world, pilot, ally, shot, dodge, untilLanding } = trial;
      assert.equal(world.simTime, 0);
      assert.equal(world.minions.length, 1);
      assert.equal(shot.ownerIdx, STONE_SOURCE);
      assert.equal(shot.owner, world.minions[0].id);
      assert.equal(shot.dist, 0);
      assert.equal(ally.team, team);
      assert.equal(isOnWater(world, pilot), trial === wet);
      dodge();
      untilLanding(team ? 20 : 60);
      assert.equal(pilot.hp, pilot.maxHp);
    }
    assert.equal(wet.shot.skipped, true);
    assert.equal(wet.ally.maxHp - wet.ally.hp, 5);
    assert.match(wet.hint(), /水漂.*队友/);
    assert.ok(!dry.shot.skipped);
    assert.equal(dry.ally.hp, dry.ally.maxHp);
    assert.match(dry.hint(), /落地/);
  }
});

test('a visible release leaves time to react at the ford, but not for a late step', () => {
  for (const team of [0, 1]) for (const hz of [20, 30, 60, 120]) {
    for (const wait of [.2, .3]) {
      const { world, pilot, ally, dodge, shot } = practice(10, team);
      for (let i = 0; i < Math.round(wait * hz); i++) world.advanceFrame(1 / hz);
      assert.ok(shot.dist > 0 && world.barrageArrows.includes(shot));
      dodge();
      for (let i = 0; i < hz && world.barrageArrows.includes(shot); i++) world.advanceFrame(1 / hz);
      assert.equal(pilot.maxHp - pilot.hp, wait === .2 ? 0 : 5);
      assert.equal(ally.maxHp - ally.hp, wait === .2 ? 5 : 0);
    }
  }
});

test('the first contact can be taken, blocked or intercepted with real inputs', () => {
  for (const team of [0, 1]) {
    for (const [skill, slot, outcome, cost] of [
      ['stone', -1, /你被击中/, 5],
      ['shield', 1, /护盾/, 0],
      ['frenzy', 1, /截住/, 0],
    ]) {
      const { world, pilot, ally, hint, untilLanding } = practice(HERO_ROSTER.findIndex(h => h.skill === skill), team);
      assert.ok(castPracticeSkill(world, slot));
      untilLanding();
      assert.equal(pilot.maxHp - pilot.hp, cost);
      assert.equal(ally.hp, ally.maxHp);
      assert.match(hint(), outcome);
    }
  }
});

test('moving the ally out of line works, and later shots cannot rewrite the opening result', () => {
  for (const team of [0, 1]) {
    const { world, pilot, ally, hint, shot, dodge, untilLanding } = practice(10, team);
    const bearing = shot.angle;
    placePracticeTarget(world, ally, ally.x + (team ? -178 : 178), ally.y);
    dodge();
    untilLanding(24);
    assert.equal(shot.angle, bearing);
    assert.ok(shot.skipped && ally.hp === ally.maxHp && pilot.hp === pilot.maxHp);
    assert.match(hint(), /两人都躲开/);
    const first = hint();
    pilot.moveThrottle = pilot.input.moveThrottle = 0;
    for (let i = 0; i < 60; i++) world.simulate(1 / 30);
    assert.ok(pilot.hp < pilot.maxHp);
    assert.equal(hint(), first);
  }
});

test('a preview mound subsides on the same clock as a wild boar footprint', () => {
  const { world, pilot, dodge, untilLanding, hint } = practice(10, 0, true);
  const zone = world.zones.find(z => z.artId === 'earth_boar');
  assert.ok(zone && zone.team === -1);
  const landing = { x: pilot.x, y: pilot.y };
  dodge();
  untilLanding();
  const first = hint();
  pilot.moveThrottle = pilot.input.moveThrottle = 0;
  assert.equal(isOnWater(world, landing), false);
  for (let i = 0; i < 135; i++) world.simulate(1 / 30);
  assert.equal(isOnWater(world, landing), true);
  assert.equal(hint(), first);
});
