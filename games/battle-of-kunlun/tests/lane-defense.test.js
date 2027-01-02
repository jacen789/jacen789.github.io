import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_TURRETS, HEAD_R, LANES } from '../js/core/constants.js';
import { canMarchFast, laneLength, lanePoint, laneProjection } from '../js/core/lanes.js';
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
  const [front, other] = w.minions;
  const bow = w.minions.find(u => u.ranged);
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

test('only a completely open enemy lane speeds the march after dawn. A live interception is unchanged', () => {
  for (const team of [0, 1]) for (const lane of LANES) {
    const drill = open => {
      const { w, enemy, front, other, bow, place, step } = setup(team, lane);
      place(900);
      w.structures = ARENA_TURRETS.map(t => ({ ...t, hp: t.maxHp, destroyed: false }));
      const gates = w.structures.filter(t => t.lane === lane && t.team !== team);
      const missing = gates.find(t => t.role === 'outer');
      for (const gate of gates) gate.destroyed = gate !== missing;
      missing.obscured = true;
      missing.hp = 0;
      w.overdrivePhaseActive = true;
      assert.equal(canMarchFast(w, team, lane), false);
      missing.destroyed = true;
      w.overdrivePhaseActive = false;
      step();
      const pace = front.lastSpeed;
      assert.ok(pace > 0);
      w.overdrivePhaseActive = open;
      assert.equal(canMarchFast(w, 1 - team, lane), false);
      for (const side of LANES.filter(name => name !== lane)) assert.equal(canMarchFast(w, team, side), false);
      other.slowTimer = .5;
      step();
      assert.equal(front.lastSpeed > pace, open);
      assert.equal(bow.lastSpeed, front.lastSpeed);
      assert.ok(other.lastSpeed < pace);
      Object.assign(enemy, { x: front.x + front.dirX * 110, y: front.y + front.dirY * 110 });
      step();
      assert.ok(front.intercept && bow.flash > 0);
      return [front.lastSpeed, bow.cooldown];
    };
    const normal = drill(false), open = drill(true);
    assert.ok(Math.abs(open[0] - normal[0]) < 1e-6);
    assert.equal(open[1], normal[1]);
  }
});

test('on both sides late reinforcements accelerate only on a fully open road and lose the bonus on contact', () => {
  for (const team of [0, 1]) for (const lane of LANES) {
    const { w, front, other, bow, enemy, place, step } = setup(team, lane);
    w.structures = ARENA_TURRETS.filter(t => t.team !== team && t.lane === lane)
      .map(t => ({ ...t, destroyed: true }));
    w.overdrivePhaseActive = true;
    place(900);
    other.slowTimer = .5;
    for (const [time, speed] of [[419, 212], [420, 212], [450, 234], [480, 256], [720, 256]]) {
      w.simTime = time - 1 / 60;
      step();
      assert.equal(front.lastSpeed, speed);
      assert.equal(bow.lastSpeed, speed);
      assert.equal(other.lastSpeed, speed * .58);
    }
    const blocked = w.structures.find(t => t.role === 'high');
    blocked.destroyed = false;
    step();
    assert.equal(front.lastSpeed, 148);
    blocked.destroyed = true;
    Object.assign(enemy, { x: front.x + front.dirX * 110, y: front.y + front.dirY * 110 });
    step();
    assert.ok(front.intercept && bow.flash > 0);
    assert.ok(Math.abs(front.lastSpeed - 148) < 1e-6);
    assert.equal(bow.lastSpeed, 0);
  }
});

// These targets stand still. Check the frame before contact as well
// as the first frame that reaches the target's footprint.
function framesToContact(shot, radius) {
  return Math.ceil(60 * (shot.maxRange - shot.radius - radius) / shot.speed);
}

test('each lane engages a stationary intruder before being hit, with the turtle advancing and the thrower covering', () => {
  for (const lane of LANES) for (const team of [0, 1]) {
    const { w, enemy, front, bow, place, step } = setup(team, lane);
    place(110);
    const hp = enemy.hp, start = { x: front.x, y: front.y };
    step();
    assert.ok(bow.flash > 0 && bow.hitX === enemy.x && bow.hitY === enemy.y);
    assert.ok(front.lastSpeed > 0 && front.intercept);
    assert.equal(enemy.hp, hp, 'the stone is still in flight');
    step(framesToContact(w.barrageArrows[0], HEAD_R) - 1);
    const afterCharge = enemy.hp;
    assert.ok(afterCharge < hp && w.barrageArrows.length === 1);
    assert.equal(front.hitX, enemy.x);
    assert.equal(front.hitY, enemy.y);
    assert.ok(Math.hypot(start.x - front.x, start.y - front.y) > 20);
    step();
    assert.equal(w.barrageArrows.length, 0);
    assert.ok(enemy.hp < afterCharge && hp - enemy.hp >= 5, 'both the stone and the shell connected');
  }
});

test('a life bond stops a ram once and only the next lethal hit scores', () => {
  const { w, front, enemy, place, step } = setup(1);
  w.minions = [front];
  place(48);
  Object.assign(enemy, { hp: 1, graceTimer: 2.4, graceHp: 24 });
  step(30);
  assert.equal(enemy.hp, 24);
  assert.equal(enemy.graceTimer, 0);
  assert.ok(!enemy.dead && !enemy.deaths);
  assert.deepEqual(w.teamKills, [0, 0]);
  assert.equal(w.fieldScore[1].minionKills, 0);
  enemy.hp = 1;
  step(90);
  assert.ok(enemy.dead);
  assert.match(enemy.deathReason, /蛫/);
  assert.deepEqual(w.teamKills, [0, 1]);
  assert.equal(w.fieldScore[1].minionKills, 1);
  assert.equal(w.fieldScore[1].defenseKills, 0);
});

test('a wave passes a hidden pilot at either bend but returns fire on its opening shot', () => {
  for (const lane of ['top', 'bottom']) for (const team of [0, 1]) for (const attack of [false, true]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ rosterSeed: 28, team: 1 - team, heroIdx: 1 });
    // Keep the map, its corner bushes and normal visibility rules.
    w.mechs = [pilot];
    w.nextWave = Infinity;
    const bend = laneLength(lane) / 2;
    const { x, y } = lanePoint(lane, team, bend + 58);
    Object.assign(pilot, { x, y, spawnProtectTimer: 0 });
    deployFormation(w, team, bend - 58, lane);
    const [front] = w.minions;
    const startingPoint = front.along;
    assert.ok(w.isMechStealthedFrom(pilot, team));
    if (attack) {
      pilot.input.attackAimAngle = Math.atan2(front.y - y, front.x - x);
      pilot.input.attackQueued = true;
    }
    const fired = new Set();
    for (let i = 0; i < 120; i++) {
      w.simulate(1 / 60);
      for (const soldier of w.minions) if (soldier.flash > 0) fired.add(soldier);
    }
    if (attack) {
      assert.ok(front.hp < front.maxHp);
      assert.equal(fired.size, 5);
      assert.ok(pilot.hp < pilot.maxHp);
    } else {
      assert.ok(front.along > startingPoint + 116);
      assert.equal(fired.size, 0);
      assert.equal(pilot.hp, pilot.maxHp);
    }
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
    // Move outward on the SAME side of the road, beyond the turtle's
    // reach even at the curb. An opponent across the road is reachable.
    const { along } = laneProjection(front, 'mid', team);
    Object.assign(enemy, lanePoint('mid', team, along, -249));
    assert.ok(laneProjection(enemy, 'mid').offsetSq > 220 ** 2);
    damageMinion(w, front, 1, enemy.team, enemy);
    step(26);
    assert.equal(enemy.hp, hp);
    assert.ok(!front.intercept && front.along > start + 194);
  }
});

test('throwers stay on siege duty under fire, and neither kind shoots through a wall or into concealment', () => {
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
    step(framesToContact(w.barrageArrows[0], tower.r) - 1);
    assert.equal(tower.hp, 770);
    step();
    assert.equal(tower.hp, 770 - 39);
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
