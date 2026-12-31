import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_FOUNTAINS, ENEMY_ABILITY_TIMING } from '../js/core/constants.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { canFinishHunt } from '../js/engine/beast-tactics.js';
import { activateHeroSkill } from '../js/engine/skills.js';

function practice(team, gap, kind = 'bot') {
  const world = createPracticeWorld({ heroIdx: 17, team, coreMod: 0, scene: 'combo' });
  const [hunter, rival] = world.mechs;
  const sign = team ? -1 : 1;
  hunter.x = rival.x - gap * sign;
  hunter.kind = kind;
  hunter.skillCooldowns = [0, 4, 6];
  hunter.combatDelay = rival.combatDelay = 4;
  world.aiEnabled = kind === 'local';
  const tick = () => world.advanceFrame(1 / 60);
  return { world, hunter, rival, sign, tick };
}

test('bot and autopilot save the empowered bite for the landing against healthy prey', () => {
  for (const team of [0, 1]) for (const kind of ['bot', 'local']) for (const gap of [95, 160, 210, 285]) {
    const { world, hunter, rival, tick } = practice(team, gap, kind);
    tick();
    assert.equal(hunter.landing?.skill.id, 'hunt_q');
    for (let i = 0; i < 20 && hunter.landing; i++) {
      assert.equal(rival.hp, rival.maxHp);
      assert.ok(hunter.spellbladeTimer > 0);
      tick();
    }
    assert.ok(hunter.preyUntil?.get(rival) > world.simTime);
    const afterLeap = rival.hp;
    tick();
    assert.equal(hunter.spellbladeTimer, 0);
    assert.equal(hunter.preyUntil.has(rival), false);
    assert.ok(afterLeap - rival.hp >= 28);
  }
});

test('a bite before landing can enable the half-health strike and heal through return fire', () => {
  for (const team of [0, 1]) for (const kind of ['bot', 'local']) {
    const { hunter, rival, tick } = practice(team, 210, kind);
    hunter.hp = 110;
    rival.hp = 85;
    for (let i = 0; i < 14; i++) tick();
    assert.ok(hunter.landing && rival.hp <= rival.maxHp / 2 && hunter.spellbladeTimer === 0);
    const bite = hunter.healingDone;
    assert.equal(bite, Math.round(19 * .2), 'the airborne bite drew life before landing');
    tick();
    assert.equal(hunter.healingDone - bite, 19, 'the leap retains its separate fixed heal');
    assert.ok(Math.abs(hunter.hp - (110 + 19 * .2 - 12 + 19)) < 1e-6);
    assert.equal(rival.healingDone, Math.round(12 * .4), 'the opposing water shot also drew life');
    assert.ok(rival.woundTimer > 0);
  }
});

test('manual input can still attack mid-leap against a full-health defender', () => {
  const { world, hunter, rival, tick } = practice(0, 95, 'local');
  world.aiEnabled = false;
  assert.ok(activateHeroSkill(world, hunter, 0, 0));
  assert.ok(world.triggerBasicAttack(hunter, 0));
  tick();
  assert.ok(hunter.landing && rival.hp < rival.maxHp);
});

test('the last windup tick checks cover, visibility, recovery and range without returning the cooldown', () => {
  for (const team of [0, 1]) for (const escape of ['none', 'grass', 'lost', 'healed', 'tower', 'ghost']) {
    const { world, hunter, rival, sign, tick } = practice(team, 335);
    hunter.skillCooldowns = [4, 4, 0];
    rival.hp = 60;
    tick();
    assert.equal(hunter.abilityWindup, ENEMY_ABILITY_TIMING.windup);
    // Keep the last simulation step identical except for the defender's escape.
    hunter.abilityWindup = 1 / 120;
    if (escape === 'grass') {
      rival.combatDelay = 0;
      world.bushes = [{ x: rival.x, y: rival.y, r: 80 }];
    }
    if (escape === 'lost') rival.x += 200 * sign;
    if (escape === 'healed') rival.hp = rival.maxHp;
    if (escape === 'ghost') rival.ghostTimer = .9;
    if (escape === 'tower') {
      const tower = world.structures.find(s => s.kind === 'turret' && s.team === rival.team);
      Object.assign(tower, { x: rival.x + 160 * sign, y: rival.y, destroyed: false, hp: tower.maxHp });
    }
    tick();
    assert.equal(hunter.abilityWindup, 0);
    assert.equal(hunter.landing?.skill.id, escape === 'none' ? 'hunt' : undefined, escape);
    assert.ok(hunter.skillCooldowns[2] > 10);
    assert.equal(hunter.abilityCooldown, hunter.skillCooldowns[2]);
    if (escape === 'none') continue;
    assert.equal(hunter.spellbladeTimer, 0);
    assert.equal(hunter.dashTimer, 0);
  }
});

test('a wounded defender inside its own fountain is unsafe to chase from outside', () => {
  for (const team of [0, 1]) {
    const { world, hunter, rival, sign } = practice(team, 300);
    const spring = ARENA_FOUNTAINS[rival.team];
    world.obstacles = world.structures = [];
    rival.hp = 40;
    hunter.y = rival.y = spring.y;
    rival.x = spring.x;
    hunter.x = rival.x - sign * 310;
    assert.equal(canFinishHunt(world, hunter), false);
    rival.x = spring.x - sign * (spring.r + 30);
    assert.equal(canFinishHunt(world, hunter), true);
  }
});
