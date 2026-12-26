import test from 'node:test';
import assert from 'node:assert/strict';
import { LANES } from '../js/core/constants.js';
import { laneLength, lanePoint, laneProjection } from '../js/core/lanes.js';
import { damageMinion, deployFormation, stepLane } from '../js/engine/minions.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { damageMech } from '../js/engine/damage.js';
import { SimulationWorld } from '../js/engine/world.js';

function setup(team, lane = 'mid') {
  const w = new SimulationWorld();
  const enemy = w.startSolo({ team: 1 - team, heroIdx: 6 });
  Object.assign(w, { mechs: [enemy], structures: [], obstacles: [], bushes: [], neutrals: [], nextWave: Infinity });
  enemy.spawnProtectTimer = 0;
  const distance = laneLength(lane) * .34;
  deployFormation(w, team, distance, lane);
  const [front, other, bow] = w.minions;
  const place = (d, across = -42, who = enemy) => Object.assign(who, lanePoint(lane, team, distance + d, across));
  const step = (frames = 1, siege = () => {}) => {
    for (let i = 0; i < frames; i++) {
      w.simTime += 1 / 60;
      stepBarrageArrows(w, 1 / 60);
      stepLane(w, 1 / 60, damageMech, siege);
    }
  };
  return { w, enemy, front, other, bow, place, step };
}

test('each lane engages a stationary intruder before being hit, with the shield advancing and the bow covering', () => {
  for (const lane of LANES) for (const team of [0, 1]) {
    const { enemy, front, bow, place, step } = setup(team, lane);
    place(110);
    const hp = enemy.hp, start = { x: front.x, y: front.y };
    step();
    assert.ok(bow.flash > 0 && bow.hitX === enemy.x && bow.hitY === enemy.y);
    assert.ok(front.lastSpeed > 0 && front.intercept);
    assert.equal(enemy.hp, hp, 'the bow has fired but its arrow is still in flight');
    step(19);
    assert.equal(front.hitX, enemy.x);
    assert.equal(front.hitY, enemy.y);
    assert.ok(Math.hypot(start.x - front.x, start.y - front.y) > 20);
    assert.ok(enemy.hp < hp - 5, 'both the bow and the blade connected');
  }
});

test('nearby soldiers interrupt a skirmish to protect an attacked companion without targeting their own team', () => {
  for (const victim of ['soldier', 'hero']) {
    const { w, enemy, front, other, bow, place, step } = setup(0);
    place(-113);
    const rival = { ...other, id: 'foe', team: 1, cooldown: 2 };
    place(43, -42, rival);
    w.minions.push(rival);
    if (victim === 'soldier') damageMinion(w, other, 1, enemy.team, enemy);
    else Object.assign(enemy, {
      lastHeroDmgTime: w.simTime, lastHeroDmgVictimTeam: 0, lastHeroDmgX: other.x, lastHeroDmgY: other.y,
    });
    const hp = enemy.hp;
    step();
    assert.ok(bow.flash > 0 && bow.hitX === enemy.x);
    assert.ok(front.intercept);
    step(24);
    assert.equal(front.hitX, enemy.x);
    assert.ok(enemy.hp < hp);
    assert.equal(front.hp, front.maxHp);
    assert.equal(rival.hp, rival.maxHp, 'a close enemy soldier did not take the retaliation');
  }
});

test('pursuit ends when the attacker retreats. A new attack does not pull the wave into a jungle', () => {
  for (const team of [0, 1]) {
    const { w, enemy, front, place, step } = setup(team);
    w.minions = [front];
    const start = front.along;
    place(-188);
    damageMinion(w, front, 1, enemy.team, enemy);
    step(25);
    assert.ok(front.intercept);
    place(-410);
    step(64);
    assert.ok(!front.intercept && front.along > start + 145);
    const hp = enemy.hp;
    // Move outward on the SAME side of the road, beyond the blade's
    // reach even at the curb. An opponent across the road is reachable.
    const side = team ? 131 : -131;
    Object.assign(enemy, { x: front.x + side, y: front.y + side });
    assert.ok(laneProjection(enemy, 'mid').offsetSq > 220 ** 2);
    damageMinion(w, front, 1, enemy.team, enemy);
    step(26);
    assert.equal(enemy.hp, hp);
    assert.ok(!front.intercept && front.along > start + 194);
  }
});

test('archers stay on siege duty under fire, and neither kind shoots through a wall or into concealment', () => {
  for (const team of [0, 1]) {
    const { w, enemy, front, bow, place, step } = setup(team);
    w.minions = [bow];
    place(12);
    const tower = place(82, 0, { kind: 'turret', lane: 'mid', team: enemy.team, r: 40, hp: 770, maxHp: 770, attackRange: 265 });
    w.structures.push(tower);
    damageMinion(w, bow, 1, enemy.team, enemy);
    step();
    assert.equal(bow.hitX, tower.x);
    assert.equal(bow.hitY, tower.y);
    assert.equal(tower.hp, 770);
    step(15);
    assert.equal(tower.hp, 714);
    w.structures = [];
    for (const u of [front, bow]) {
      w.minions = [u];
      place(52);
      u.cooldown = u.flash = 0;
      w.obstacles = [{ x: (enemy.x + u.x) / 2, y: (enemy.y + u.y) / 2, r: 10 }];
      step();
      assert.equal(u.flash, 0);
      w.obstacles = [];
      w.bushes = [{ x: enemy.x, y: enemy.y, r: 48 }];
      enemy.combatDelay = 0;
      step();
      assert.equal(u.flash, 0);
      assert.equal(enemy.hp, enemy.maxHp);
      w.bushes = [];
    }
  }
});
