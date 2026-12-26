import test from 'node:test';
import assert from 'node:assert/strict';
import { ARCHER_SOURCE, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { damageMech } from '../js/engine/damage.js';
import { damageMinion, deployFormation, stepLane } from '../js/engine/minions.js';
import { damageStructure, getTeamTurret } from '../js/engine/objectives.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { SimulationWorld } from '../js/engine/world.js';
import { encodeStateBin, decodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
import { encodeWorldSnapshot, GuestSyncState } from '../js/net/sync.js';
import { sceneForTeam } from '../js/render/team-view.js';

const roadY = WORLD_H - 1400;

function firingLine({ heroIdx = 1, team = 1, siege = false } = {}) {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team, heroIdx, coreMod: 1 });
  const tower = getTeamTurret(w, team, 'mid');
  const mate = w.mechs.find(m => m.team !== team);
  Object.assign(w, { state: 'playing', mechs: [pilot], obstacles: [], bushes: [], structures: [], minions: [],
    neutrals: [], nextWave: Infinity, aiEnabled: false, soloAssist: false });
  deployFormation(w, 1 - team, 1280);
  const [shield, , bow] = w.minions;
  w.minions = [bow];
  Object.assign(bow, { x: 1300, y: roadY });
  Object.assign(pilot, { x: 1520, y: siege ? roadY + 190 : roadY, spawnProtectTimer: 0, ghostTimer: 0 });
  if (siege) {
    Object.assign(tower, { x: 1520, y: roadY });
    w.structures = [tower];
  }
  const shoot = () => {
    stepLane(w, 1 / 60, damageMech, damageStructure);
    assert.equal(w.barrageArrows.length, 1);
    const shot = w.barrageArrows[0];
    assert.equal(shot.ownerIdx, ARCHER_SOURCE);
    assert.equal(shot.ownerTeam, 1 - team);
    assert.equal(bow.hitX, 1520);
    assert.equal(bow.hitY, roadY);
    return shot;
  };
  const fly = dt => stepBarrageArrows(w, dt);
  return { w, pilot, mate, tower, shield, bow, shoot, fly };
}

test('a shot is independent of its archer and damages a stationary pilot only when the tip arrives', () => {
  for (const team of [0, 1]) {
    const { w, bow, pilot, shoot, fly } = firingLine({ team });
    const health = pilot.hp;
    const shot = shoot();
    assert.equal(pilot.hp, health);
    fly(.2);
    assert.equal(pilot.hp, health);
    assert.ok(shot.x > bow.x + 125 && shot.x < pilot.x - 30);
    damageMinion(w, bow, 999, team);
    w.minions = [];
    fly(.1);
    assert.equal(pilot.hp, health - 5);
    assert.equal(w.barrageArrows.length, 0);
    fly(.4);
    assert.equal(pilot.hp, health - 5);
  }
});

test('a lethal arrow credits the firing team only at contact, even if the archer has fallen', () => {
  for (const team of [0, 1]) {
    const { w, bow, pilot, shoot, fly } = firingLine({ team });
    pilot.hp = 1;
    shoot();
    bow.alive = false;
    assert.equal(w.fieldScore[1 - team].minionKills, 0);
    fly(.32);
    assert.ok(pilot.dead);
    assert.match(pilot.deathReason, /弓兵/);
    assert.equal(w.teamKills[1 - team], 1);
    assert.equal(w.fieldScore[1 - team].minionKills, 1);
    assert.equal(w.fieldScore[team].wildDeaths, 0);
    fly(.32);
    assert.equal(w.fieldScore[1 - team].minionKills, 1);
  }
});

test('a life bond cast after the arrow leaves the bow prevents both death and team credit', () => {
  const { w, pilot, shoot, fly } = firingLine();
  pilot.hp = 1;
  shoot();
  fly(.2);
  Object.assign(pilot, { graceTimer: 2.4, graceHp: 24 });
  fly(.12);
  assert.equal(pilot.graceTimer, 0);
  assert.equal(pilot.hp, 24);
  assert.ok(!pilot.dead && !pilot.deaths);
  assert.deepEqual(w.teamKills, [0, 0]);
  assert.equal(w.fieldScore[1 - pilot.team].minionKills, 0);
});

test('a sidestep, phasing and terrain can defeat the flight, and arrows do not retarget', () => {
  for (const escape of ['sidestep', 'ghost', 'wall']) {
    const { w, pilot, shoot, fly } = firingLine();
    const shot = shoot();
    if (escape === 'wall') w.obstacles.push({ x: 1415, y: roadY, r: 22 });
    fly(.08);
    if (escape === 'ghost') pilot.ghostTimer = 1;
    if (escape === 'sidestep') pilot.y += 35;
    fly(.35);
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(pilot.hp, pilot.maxHp);
    assert.equal(shot.y, roadY);
    if (escape === 'wall') assert.ok(shot.x < 1415);
    else assert.equal(shot.x, 1520);
  }
});

test('a bow leads a runner but cannot correct after release or reach outside the map', () => {
  for (const turn of [false, true]) {
    const { w, pilot, bow, fly } = firingLine();
    Object.assign(pilot, { dirX: 0, dirY: 1, lastSpeed: 175 });
    stepLane(w, 1 / 60, damageMech, damageStructure);
    const shaft = w.barrageArrows[0];
    assert.ok(bow.hitY > pilot.y + 30);
    const bearing = shaft.angle;
    for (let i = 0; i < 25; i++) {
      pilot.y += (turn && i >= 5 ? -175 : 175) / 60;
      fly(1 / 60);
      assert.equal(shaft.angle, bearing);
    }
    assert.equal(pilot.hp, pilot.maxHp - (turn ? 0 : 5));
  }
  const { w, pilot, bow } = firingLine();
  Object.assign(pilot, { x: 1070, y: 23, dirX: 0, dirY: -1, lastSpeed: 220 });
  Object.assign(bow, { y: 25 });
  stepLane(w, 1 / 60, damageMech, damageStructure);
  assert.equal(bow.hitY, 0);
});

test('a shield at contact absorbs an arrow, only the turtle sends a single scute back', () => {
  for (const heroIdx of [1, 2]) {
    const { w, bow, pilot, shoot, fly } = firingLine({ heroIdx });
    shoot();
    fly(.18);
    Object.assign(pilot, { shieldTimer: 1, shieldCharges: 1 });
    fly(.14);
    assert.equal(pilot.hp, pilot.maxHp);
    assert.equal(pilot.shieldCharges, 0);
    assert.equal(w.barrageArrows.length, heroIdx === 2 ? 1 : 0);
    if (heroIdx !== 2) continue;
    const back = w.barrageArrows[0];
    assert.equal(back.style, 'scute');
    assert.equal(back.owner, pilot.id);
    assert.equal(back.dirX, -1);
    assert.equal(back.dmg, 5);
    const hp = bow.hp;
    fly(.34);
    assert.equal(bow.hp, hp - 5);
    assert.equal(w.barrageArrows.length, 0);
  }
});

test('a defender or soldier crossing a siege arrow takes the correct damage even in one long frame', () => {
  for (const team of [0, 1]) for (const block of ['defender', 'soldier', 'ally', 'none']) {
    const { w, pilot, tower, shield, mate, shoot, fly } = firingLine({ team, siege: true });
    Object.assign(mate, { x: 1310, y: roadY + 70, spawnProtectTimer: 0, overlordBuffTimer: 5 });
    w.mechs.push(mate);
    const shot = shoot();
    mate.overlordBuffTimer = 0;
    const hp = tower.hp;
    if (block === 'defender' || block === 'soldier') Object.assign(pilot, { x: 1440, y: roadY });
    if (block === 'soldier' || block === 'ally') {
      Object.assign(shield, { x: 1360, y: roadY, team: block === 'ally' ? 1 - team : team });
      w.minions.push(shield);
    }
    fly(.5);
    assert.equal(tower.hp, hp - (block === 'ally' || block === 'none' ? 112 : 0));
    assert.equal(pilot.hp, pilot.maxHp - (block === 'defender' ? 5 : 0));
    assert.equal(shield.hp, shield.maxHp - (block === 'soldier' ? 25 : 0));
    if (block === 'soldier') assert.ok(shot.x < shield.x);
    assert.equal(w.barrageArrows.length, 0);
  }
});

test('a redirected siege shot still needs an origin in both the tower ring and its stone road', () => {
  for (const team of [0, 1]) for (const side of ['ring', 'road', 'inside']) {
    const { w, tower, bow, shield, pilot, fly } = firingLine({ team, siege: true });
    // Approach across the lane edge or along the road just outside
    // the tower. A nearby ally is already holding its armour open.
    const gap = side === 'ring' ? tower.attackRange + 1 : 199;
    const ux = Math.SQRT1_2, uy = (side === 'road' ? 1 : -1) * ux;
    const place = (unit, d) => Object.assign(unit, { x: tower.x + ux * d, y: tower.y + uy * d });
    Object.assign(tower, { x: WORLD_W / 2, y: WORLD_H / 2 });
    place(bow, gap);
    place(shield, -80);
    shield.cooldown = 3;
    w.minions.push(shield);
    place(pilot, 75);
    // A runner retreating behind the tower makes the bow lead past
    // its rim even though the pilot's present feet still clear it.
    Object.assign(pilot, { lastSpeed: 175, dirX: -ux, dirY: -uy });
    const hp = tower.hp;
    stepLane(w, 1 / 60, damageMech, damageStructure);
    const arrow = w.barrageArrows[0];
    assert.ok(arrow);
    if (side === 'inside') assert.equal(bow.hitX, tower.x);
    else assert.notEqual(bow.hitX, tower.x);
    assert.ok(arrow.maxRange >= gap - tower.r - arrow.radius);
    // The pilot phases out, and the archer is moved to the opposite
    // side of the eligibility boundary before the arrow lands.
    pilot.ghostTimer = 2;
    Object.assign(bow, { x: tower.x + (side === 'inside' ? 250 : 100), y: tower.y - (side === 'inside' ? 250 : 100) });
    fly(.5);
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(tower.hp, hp - (side === 'inside' ? 56 : 0));
  }
});

test('when a wave is cleared after release, cover is checked again at impact', () => {
  const { w, tower, bow, shoot, fly } = firingLine({ siege: true });
  shoot();
  fly(.08);
  const hp = tower.hp;
  bow.alive = false;
  w.minions = [];
  fly(.35);
  assert.equal(tower.hp, hp);
  assert.equal(w.barrageArrows.length, 0);
});

test('both seats see the same airborne arrow on fast and full snapshots after the archer dies', () => {
  for (const team of [0, 1]) for (const includeSlow of [true, false]) {
    const players = [{ id: 0, team: 1 - team, heroIdx: 2 }, { id: 1, team, heroIdx: 1 }];
    const [host, guest] = players.map(({ id }) => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId: id });
      w.state = 'playing';
      return w;
    });
    const sync = new GuestSyncState();
    const send = () => {
      const opts = { includeSlow };
      const world = encodeWorldSnapshot(host, opts, 1);
      const sample = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 2 }, world }, opts));
      assert.ok(validWorld(sample.world));
      sync.applyWorldToSimulation(guest, sample.world, { localId: 1, dt: .04 });
      return sample.world;
    };
    host.nextWave = Infinity;
    const pilot = host.getHumanMech(1);
    Object.assign(pilot, { x: 1520, y: 1400, spawnProtectTimer: 0 });
    deployFormation(host, 1 - team, 1400);
    const bow = host.minions.find(m => m.ranged);
    Object.assign(bow, { x: 1300, y: 1400 });
    host.minions = [bow];
    stepLane(host, 1 / 60, damageMech, damageStructure);
    stepBarrageArrows(host, .12);
    host.minions = [];
    const state = send();
    assert.equal(guest.barrageArrows.length, 1);
    const missile = sceneForTeam(guest, team).barrageArrows[0];
    assert.equal(missile.ownerIdx, ARCHER_SOURCE);
    assert.equal(missile.ownerTeam, 1 - team);
    assert.ok(Math.abs(missile.x - (team ? WORLD_W - 1388.8 : 1388.8)) < 1);
    assert.equal(missile.y, team ? WORLD_H - 1400 : 1400);
    assert.ok(Math.cos(missile.angle) * (team ? -1 : 1) > .99);
    if (team) {
      assert.ok(missile.dirX < -.99 && Math.abs(missile.dirY) < .01);
      const origin = sceneForTeam(host, team).barrageArrows[0].origin;
      assert.deepEqual({ x: origin.x, y: origin.y }, { x: WORLD_W - 1300, y: WORLD_H - 1400 });
    }
    assert.equal(guest.getLocalMech().hp, pilot.hp);
    stepBarrageArrows(host, .3);
    send();
    assert.equal(guest.getLocalMech().hp, pilot.hp);
    assert.equal(guest.barrageArrows.length, 0);
    assert.ok(pilot.hp < pilot.maxHp);
    assert.equal(state.ar.length, 4);
    for (const bit of [32, 256, 16384]) {
      const ar = [...state.ar];
      ar[3] |= bit;
      assert.equal(validWorld({ ...state, ar }), false);
    }
  }
});
