import test from 'node:test';
import assert from 'node:assert/strict';
import { HEAD_R, MATCH_DAY_SECONDS, STONE_SOURCE, STONE_SPEED, STONE_SKIP_SPEED, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { isWingfish, WINGED_FILE } from '../js/core/lanes.js';
import { isOnWater, projectileHeight } from '../js/core/valley.js';
import { damageMech } from '../js/engine/damage.js';
import { damageMinion, deployFormation, stepLane } from '../js/engine/minions.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { checkClosingPhase, damageStructure, getTeamTurret, stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { SimulationWorld } from '../js/engine/world.js';
import { encodeStateBin, decodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
import { validEvent } from '../js/net/codec.js';
import { processNetEvents, flushWorldNetEvents } from '../js/net/events.js';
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
  const [shield] = w.minions;
  const thrower = w.minions.find(u => u.ranged);
  w.minions = [thrower];
  Object.assign(thrower, { x: 1300, y: roadY });
  Object.assign(pilot, { x: 1520, y: siege ? roadY + 190 : roadY, spawnProtectTimer: 0, ghostTimer: 0 });
  if (siege) {
    Object.assign(tower, { x: 1520, y: roadY });
    w.structures = [tower];
  }
  const shoot = () => {
    stepLane(w, 1 / 60, damageMech, damageStructure);
    assert.equal(w.barrageArrows.length, 1);
    const shot = w.barrageArrows[0];
    assert.equal(shot.ownerIdx, STONE_SOURCE);
    assert.equal(shot.style, 'stone');
    assert.equal(shot.ownerTeam, 1 - team);
    assert.equal(thrower.hitX, 1520);
    assert.equal(thrower.hitY, roadY);
    return shot;
  };
  const fly = dt => stepBarrageArrows(w, dt);
  return { w, pilot, mate, tower, shield, thrower, shoot, fly };
}

test('a shot is independent of its thrower and damages a stationary pilot only when the stone arrives', () => {
  for (const team of [0, 1]) {
    const { w, thrower, pilot, shoot, fly } = firingLine({ team });
    const health = pilot.hp;
    const shot = shoot();
    assert.equal(pilot.hp, health);
    const hitAt = (pilot.x - thrower.x - HEAD_R - shot.radius) / shot.speed;
    fly(hitAt - .01);
    assert.equal(pilot.hp, health);
    assert.ok(shot.x > pilot.x - 30 && shot.x < pilot.x - HEAD_R - shot.radius);
    damageMinion(w, thrower, 999, team);
    w.minions = [];
    fly(.02);
    assert.equal(pilot.hp, health - 5);
    assert.equal(w.barrageArrows.length, 0);
    fly(.4);
    assert.equal(pilot.hp, health - 5);
  }
});

test('closing on the thrower takes away the time to react', () => {
  for (const team of [0, 1]) {
    const { w, pilot, thrower, fly } = firingLine({ team });
    pilot.x = thrower.x + 96;
    stepLane(w, 1 / 60, damageMech, damageStructure);
    assert.equal(pilot.hp, pilot.maxHp);
    fly(.2);
    assert.equal(pilot.hp, pilot.maxHp - 5);
    assert.equal(w.barrageArrows.length, 0);
  }
});

test('a lethal stone credits the firing team only at contact, even if the thrower has fallen', () => {
  for (const team of [0, 1]) {
    const { w, thrower, pilot, shoot, fly } = firingLine({ team });
    pilot.hp = 1;
    shoot();
    thrower.alive = false;
    assert.equal(w.fieldScore[1 - team].minionKills, 0);
    fly(.46);
    assert.ok(pilot.dead);
    assert.match(pilot.deathReason, /举父/);
    assert.equal(w.teamKills[1 - team], 1);
    assert.equal(w.fieldScore[1 - team].minionKills, 1);
    assert.equal(w.fieldScore[team].wildDeaths, 0);
    fly(.32);
    assert.equal(w.fieldScore[1 - team].minionKills, 1);
  }
});

test('a life bond cast after the stone leaves the hand prevents both death and team credit', () => {
  const { w, pilot, shoot, fly } = firingLine();
  pilot.hp = 1;
  shoot();
  fly(.2);
  Object.assign(pilot, { graceTimer: 2.4, graceHp: 24 });
  fly(.26);
  assert.equal(pilot.graceTimer, 0);
  assert.equal(pilot.hp, 24);
  assert.ok(!pilot.dead && !pilot.deaths);
  assert.deepEqual(w.teamKills, [0, 0]);
  assert.equal(w.fieldScore[1 - pilot.team].minionKills, 0);
});

test('a sidestep, phasing and terrain can defeat the flight, and stones do not retarget', () => {
  for (const escape of ['sidestep', 'ghost', 'wall']) {
    const { w, pilot, shoot, fly } = firingLine();
    const shot = shoot();
    if (escape === 'wall') w.obstacles.push({ x: 1415, y: roadY, r: 22 });
    fly(.08);
    if (escape === 'ghost') pilot.ghostTimer = 1;
    if (escape === 'sidestep') pilot.y += 35;
    fly(.4);
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(pilot.hp, pilot.maxHp);
    assert.equal(shot.y, roadY);
    if (escape === 'wall') assert.ok(shot.x < 1415);
    else assert.equal(shot.x, 1520);
  }
});

test('a thrower leads a runner but cannot correct after release or reach outside the map', () => {
  for (const turn of [false, true]) {
    const { w, pilot, thrower, fly } = firingLine();
    Object.assign(pilot, { dirX: 0, dirY: 1, lastSpeed: 175 });
    stepLane(w, 1 / 60, damageMech, damageStructure);
    const rock = w.barrageArrows[0];
    assert.ok(thrower.hitY > pilot.y + 30);
    const bearing = rock.angle;
    for (let i = 0; i < 30; i++) {
      pilot.y += (turn && i >= 5 ? -175 : 175) / 60;
      fly(1 / 60);
      assert.equal(rock.angle, bearing);
    }
    assert.equal(pilot.hp, pilot.maxHp - (turn ? 0 : 5));
  }
  const { w, pilot, thrower } = firingLine();
  Object.assign(pilot, { x: 1070, y: 23, dirX: 0, dirY: -1, lastSpeed: 220 });
  Object.assign(thrower, { y: 25 });
  stepLane(w, 1 / 60, damageMech, damageStructure);
  assert.equal(thrower.hitY, 0);
});

test('a shield at contact absorbs a stone, only the turtle sends a single scute back', () => {
  for (const heroIdx of [1, 2]) {
    const { w, thrower, pilot, shoot, fly } = firingLine({ heroIdx });
    shoot();
    fly(.18);
    Object.assign(pilot, { shieldTimer: 1, shieldCharges: 1 });
    fly(.28);
    assert.equal(pilot.hp, pilot.maxHp);
    assert.equal(pilot.shieldCharges, 0);
    assert.equal(w.barrageArrows.length, heroIdx === 2 ? 1 : 0);
    if (heroIdx !== 2) continue;
    const back = w.barrageArrows[0];
    assert.equal(back.style, 'scute');
    assert.equal(back.owner, pilot.id);
    assert.equal(back.dirX, -1);
    assert.equal(back.dmg, 5);
    const hp = thrower.hp;
    fly(.34);
    assert.equal(thrower.hp, hp - 5);
    assert.equal(w.barrageArrows.length, 0);
  }
});

test('a defender or soldier crossing a siege stone takes the correct damage even in one long frame', () => {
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
    assert.equal(tower.hp, hp - (block === 'ally' || block === 'none' ? 78 : 0));
    assert.equal(pilot.hp, pilot.maxHp - (block === 'defender' ? 5 : 0));
    assert.equal(shield.hp, shield.maxHp - (block === 'soldier' ? 12 : 0));
    if (block === 'soldier') assert.ok(shot.x < shield.x);
    assert.equal(w.barrageArrows.length, 0);
  }
});

test('a living front rank doubles the stone only on its own road and on arrival after the three-minute mark', () => {
  for (const team of [0, 1]) for (const mode of ['opening', 'escort', 'arriving', 'fallen', 'far', 'enemy', 'back', 'fish', 'road', 'wall', 'fang', 'intercept']) {
    const { w, shield, mate, pilot, tower, shoot, fly } = firingLine({ team, siege: true });
    const escort = { x: tower.x, y: tower.y - 140 };
    if (mode === 'fang') {
      Object.assign(mate, { x: 1310, y: roadY + 70, spawnProtectTimer: 0, overlordBuffTimer: 5 });
      w.mechs.push(mate);
    }
    if (mode !== 'arriving') {
      Object.assign(shield, escort);
      w.minions.push(shield);
    }
    w.simTime = MATCH_DAY_SECONDS * 2 - .1;
    const stone = shoot();
    assert.equal(stone.lane, 'mid');
    const start = tower.hp;
    fly(.05);
    assert.equal(tower.hp, start);
    if (mode === 'arriving') {
      Object.assign(shield, escort);
      w.minions.push(shield);
    }
    if (mode === 'fallen') shield.alive = false;
    if (mode === 'far') shield.y = tower.y - tower.attackRange - 1;
    if (mode === 'enemy') shield.team = team;
    if (mode === 'back') shield.ranged = true;
    if (mode === 'fish') shield.serial |= WINGED_FILE;
    if (mode === 'road') shield.lane = 'top';
    if (mode === 'wall') w.obstacles = [{ x: tower.x, y: tower.y - 70, r: 18 }];
    if (mode === 'intercept') Object.assign(pilot, { x: 1440, y: roadY });
    w.simTime = MATCH_DAY_SECONDS * 2 - (mode === 'opening' ? .01 : 0);
    checkClosingPhase(w);
    assert.equal(w.overdrivePhaseActive, mode !== 'opening');
    fly(.5);
    const doubled = ['escort', 'arriving', 'fang'].includes(mode);
    assert.equal(start - tower.hp, mode === 'intercept' ? 0 : doubled ? 78 : 39, mode);
    assert.equal(pilot.maxHp - pilot.hp, mode === 'intercept' ? 5 : 0);
    assert.equal(w.barrageArrows.length, 0);
  }
});

test('a stone can land on the frame the phase starts, never early and never twice', () => {
  for (const hz of [24, 30, 60]) for (const offset of [0, .01]) {
    const { w, tower, shield, shoot } = firingLine({ siege: true });
    const shot = shoot();
    Object.assign(shield, { x: tower.x, y: tower.y - 140 });
    w.minions.push(shield);
    // Set up the last five units of travel on this step.
    shot.x = tower.x - tower.r - shot.radius - 5;
    w.simTime = MATCH_DAY_SECONDS * 2 - 1 / hz - offset;
    w.simulate(1 / hz);
    assert.equal(w.overdrivePhaseActive, !offset);
    assert.equal(tower.maxHp - tower.hp, offset ? 39 : 78);
    assert.equal(w.barrageArrows.length, 0);
  }
});

test('both flanks can protect a stone at the jade without bypassing its shield floor', () => {
  for (const team of [0, 1]) for (const lane of ['bottom', 'top']) for (const closed of [false, true]) {
    const { w, shield, tower, shoot, fly } = firingLine({ team, siege: true });
    const stone = shoot();
    w.overdrivePhaseActive = true;
    stone.lane = lane;
    Object.assign(shield, { x: tower.x, y: tower.y - 140, lane });
    w.minions.push(shield);
    const all = new SimulationWorld();
    all.startSolo({ team, heroIdx: 0 });
    const jade = all.structures.find(s => s.kind === 'base' && s.team === team);
    assert.equal(jade.maxHp, 1200);
    Object.assign(jade, { x: tower.x, y: tower.y, hp: closed ? 2 : 200 });
    w.structures = closed ? all.structures : [jade];
    fly(.5);
    assert.equal(jade.hp, closed ? 1 : 200 - 2 * 39);
    assert.ok(!jade.destroyed);
  }
});

test('a redirected siege shot still needs an origin in both the tower ring and its stone road', () => {
  for (const team of [0, 1]) for (const side of ['ring', 'road', 'inside']) {
    const { w, tower, thrower, shield, pilot, fly } = firingLine({ team, siege: true });
    // Approach across the lane edge or along the road just outside
    // the tower. A nearby ally is already holding its armour open.
    const gap = side === 'ring' ? tower.attackRange + 1 : 199;
    const ux = Math.SQRT1_2, uy = (side === 'road' ? 1 : -1) * ux;
    const place = (unit, d) => Object.assign(unit, { x: tower.x + ux * d, y: tower.y + uy * d });
    Object.assign(tower, { x: WORLD_W / 2, y: WORLD_H / 2 });
    place(thrower, gap);
    place(shield, -80);
    shield.cooldown = 3;
    w.minions.push(shield);
    place(pilot, 75);
    // A runner retreating behind the tower makes the thrower lead past
    // its rim even though the pilot's present feet still clear it.
    Object.assign(pilot, { lastSpeed: 175, dirX: -ux, dirY: -uy });
    const hp = tower.hp;
    stepLane(w, 1 / 60, damageMech, damageStructure);
    const stone = w.barrageArrows[0];
    assert.ok(stone);
    if (side === 'inside') assert.equal(thrower.hitX, tower.x);
    else assert.notEqual(thrower.hitX, tower.x);
    assert.ok(stone.maxRange + stone.lowCast >= gap - tower.r - stone.radius);
    // The pilot phases out, and the thrower is moved to the opposite
    // side of the eligibility boundary before the stone lands.
    pilot.ghostTimer = 2;
    Object.assign(thrower, { x: tower.x + (side === 'inside' ? 250 : 100), y: tower.y - (side === 'inside' ? 250 : 100) });
    fly(.5);
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(tower.hp, hp - (side === 'inside' ? 39 : 0));
  }
});

test('when a wave is cleared after release, cover is checked again at impact', () => {
  const { w, tower, thrower, shoot, fly } = firingLine({ siege: true });
  shoot();
  fly(.08);
  const hp = tower.hp;
  thrower.alive = false;
  w.minions = [];
  fly(.35);
  assert.equal(tower.hp, hp);
  assert.equal(w.barrageArrows.length, 0);
});

test('both seats see the same airborne stone on fast and full snapshots after the thrower dies', () => {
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
    const thrower = host.minions.find(m => m.ranged);
    Object.assign(thrower, { x: 1300, y: 1400 });
    host.minions = [thrower];
    stepLane(host, 1 / 60, damageMech, damageStructure);
    stepBarrageArrows(host, .12);
    host.minions = [];
    const state = send();
    assert.equal(guest.barrageArrows.length, 1);
    const missile = sceneForTeam(guest, team).barrageArrows[0];
    assert.equal(missile.ownerIdx, STONE_SOURCE);
    assert.equal(missile.style, 'stone');
    assert.ok(Math.abs(missile.height - projectileHeight(host.barrageArrows[0])) < 1);
    assert.equal(missile.ownerTeam, 1 - team);
    const travelX = 1300 + STONE_SPEED * .12;
    assert.ok(Math.abs(missile.x - (team ? WORLD_W - travelX : travelX)) < 1);
    assert.equal(missile.y, team ? WORLD_H - 1400 : 1400);
    assert.ok(Math.cos(missile.angle) * (team ? -1 : 1) > .99);
    if (team) {
      assert.ok(missile.dirX < -.99 && Math.abs(missile.dirY) < .01);
      const origin = sceneForTeam(host, team).barrageArrows[0].origin;
      assert.deepEqual({ x: origin.x, y: origin.y }, { x: WORLD_W - 1300, y: WORLD_H - 1400 });
    }
    assert.equal(guest.getLocalMech().hp, pilot.hp);
    stepBarrageArrows(host, .4);
    send();
    assert.equal(guest.getLocalMech().hp, pilot.hp);
    assert.equal(guest.barrageArrows.length, 0);
    assert.ok(pilot.hp < pilot.maxHp);
    assert.equal(state.ar.length, 4);
    for (const bit of [32, 256, 16384, 32768]) {
      const ar = [...state.ar];
      ar[3] |= bit;
      assert.equal(validWorld({ ...state, ar }), false);
    }
  }
});

test('a low throw seeks visible water on either side, a live mound or body can still stop it', () => {
  for (const team of [0, 1]) for (const mode of ['wet', 'dry', 'bank', 'catch', 'hidden']) {
    const { w, pilot, thrower, shoot, fly } = firingLine({ team });
    const point = { x: pilot.x - 58, y: pilot.y, radius: 33, team: -1, delay: 0, life: 2 };
    const water = { ...point, kind: 'flood' };
    w.zones.push(water);
    if (mode === 'hidden') w.hasSight = (side, p) => !(side === 1 - team && p.x === point.x);
    const shot = shoot();
    assert.equal(shot.maxRange + shot.lowCast, pilot.x - thrower.x);
    assert.equal(shot.lowCast, mode === 'hidden' ? 0 : 58);
    const hp = pilot.hp;
    fly(.12);
    if (mode === 'dry') water.life = 0;
    if (mode === 'bank') w.zones.push({ ...point, kind: 'bank' });
    if (mode === 'catch') pilot.x -= 90;
    fly(1);
    assert.equal(hp - pilot.hp, ['bank', 'dry'].includes(mode) ? 0 : 5);
    assert.equal(!!shot.skipped, mode === 'wet');
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(w.shockwaves.filter(z => z.style === 'skip').length, mode === 'wet' ? 1 : 0);
  }
});

test('a flat stone touches live water once, shedding height and speed before a second interception', () => {
  for (const team of [0, 1]) for (const singleStep of [true, false]) {
    const { w, pilot, shoot, fly, thrower } = firingLine({ team });
    const stone = shoot();
    const time = stone.maxRange / stone.speed;
    const origin = { ...stone.origin };
    assert.equal(projectileHeight(stone), 39);
    assert.ok(projectileHeight({ ...stone, dist: stone.maxRange / 2 }) > 66);
    assert.equal(projectileHeight({ ...stone, dist: stone.maxRange }), 7);
    w.zones.push({ kind: 'flood', team: -1, artId: 'flood_ape',
      x: pilot.x, y: pilot.y, delay: 0, radius: 103, life: 3.8, maxLife: 3.8 });
    pilot.y += 105;
    const victim = { ...pilot, x: 1606, y: roadY, id: 'trailer', body: [] };
    w.mechs.push(victim);
    thrower.alive = false;
    if (singleStep) fly(.8);
    else {
      fly(time + .06);
      assert.equal(stone.skipped, true);
      assert.equal(stone.speed, STONE_SKIP_SPEED);
      assert.ok(STONE_SKIP_SPEED < STONE_SPEED);
      assert.ok(Math.abs(stone.x - (pilot.x + STONE_SKIP_SPEED * .06)) < 1e-6);
      assert.ok(projectileHeight(stone) > 16 && projectileHeight(stone) < 30);
      fly(.22);
    }
    assert.deepEqual(stone.origin, origin);
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(w.shockwaves.filter(wave => wave.style === 'skip').length, 1);
    assert.equal(pilot.hp, pilot.maxHp);
    assert.equal(victim.hp, victim.maxHp - 5);
  }
});

test('marsh, bank, wall, an early catch and a dry landing give different outcomes with no extra hit', () => {
  for (const mode of ['marsh', 'bank', 'wall', 'farWall', 'contact', 'dry']) {
    const { w, pilot, shoot, fly } = firingLine();
    const landing = { x: pilot.x, y: pilot.y, radius: 250, delay: 0, life: 2 };
    assert.equal(isOnWater(w, landing), false);
    if (mode === 'farWall') w.obstacles.push({ x: 1580, y: roadY, r: 14 });
    const stone = shoot();
    if (mode === 'wall') w.obstacles.push({ x: 1400, y: roadY, r: 14 });
    if (mode !== 'contact') pilot.y -= 80;
    fly(.1);
    w.zones.push({ ...landing, kind: 'marsh', team: 0 });
    if (mode === 'dry') w.zones[0].life = 0;
    if (mode === 'bank') w.zones.push({ ...landing, kind: 'bank', team: -1, artId: 'earth_boar', radius: 96 });
    fly(.7);
    const skipped = mode === 'marsh' || mode === 'farWall';
    assert.equal(Boolean(stone.skipped), skipped, mode);
    assert.equal(w.shockwaves.filter(z => z.style === 'skip').length, Number(skipped), mode);
    assert.equal(w.shockwaves.filter(z => z.style === 'grit').length, Number(mode === 'bank'), mode);
    if (mode === 'marsh') assert.equal(stone.x, landing.x + 102);
    if (mode === 'farWall') assert.ok(stone.x > landing.x && stone.x < 1580);
    if (mode === 'bank' || mode === 'dry') assert.equal(stone.x, landing.x);
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(pilot.hp, pilot.maxHp - (mode === 'contact' ? 5 : 0));
  }
});

test('the first stone settles visibly on a live bank at both ends of a room, once and without damage', () => {
  for (const mode of ['wild', 'hero', 'expired', 'forming', 'dry', 'wall', 'caught', 'second']) {
    const { w, pilot, shoot, fly } = firingLine();
    const { w: other } = firingLine({ team: 0 });
    const guest = { world: other, seenEventId: 0 };
    const bank = {
      x: pilot.x, y: pilot.y, radius: 96, delay: 0, life: 3, kind: 'bank',
      team: mode === 'hero' ? 0 : -1, artId: mode === 'hero' ? 'stone_q' : 'earth_boar',
    };
    w.duelMode = true;
    const stone = shoot();
    if (mode !== 'caught') pilot.y -= 80;
    if (mode === 'wall') w.obstacles.push({ x: bank.x - 38, y: bank.y, r: 8 });
    fly(.12);
    w.zones.push({ ...bank, kind: 'flood', radius: 180 });
    if (mode === 'expired') bank.life = 0;
    if (mode === 'forming') bank.delay = .2;
    if (mode === 'dry') bank.kind = 'dry';
    if (mode === 'second') bank.x += 102;
    w.zones.push(bank);
    fly(.88);
    assert.equal(Boolean(stone.skipped), ['expired', 'forming', 'second'].includes(mode), mode);
    assert.equal(w.barrageArrows.length, 0);
    const packets = [];
    flushWorldNetEvents({
      host: true,
      pushFx(fx, who, x, y, c) {
        if (fx !== 'wave') return;
        const event = { id: packets.length + 1, k: 'fx', fx, who, x, y, c };
        assert.ok(validEvent(event));
        packets.push(event);
      },
    }, w.drainEvents().netEvents);
    processNetEvents(guest, packets);
    processNetEvents(guest, packets);
    const expect = mode === 'wild' || mode === 'hero' ? [[bank.x, bank.y]] : [];
    for (const world of [w, other]) {
      const grit = world.shockwaves.filter(z => z.style === 'grit');
      assert.deepEqual(grit.map(z => [z.x, z.y]), expect, mode);
    }
    assert.equal(pilot.hp, pilot.maxHp - (mode === 'caught' ? stone.dmg : 0));
    assert.equal(other.getLocalMech().hp, other.getLocalMech().maxHp);
  }
});

test('no tower damage from a skip launched outside the ring or across the road edge', () => {
  for (const team of [0, 1]) for (const origin of ['road', 'rim', 'legal']) {
    const { w, tower, thrower, shield, pilot, fly } = firingLine({ team, siege: true });
    const c = Math.SQRT1_2;
    const place = (u, d) => Object.assign(u, { x: tower.x + c * d, y: tower.y + (origin === 'road' ? 1 : -1) * c * d });
    Object.assign(tower, { x: WORLD_W / 2, y: WORLD_H / 2 });
    place(thrower, origin === 'rim' ? tower.attackRange + 15 : 222);
    place(pilot, 116);
    place(shield, -120);
    shield.cooldown = 3;
    w.minions.push(shield);
    // Release towards the runner, then let the tower become targetable.
    const saved = w.structures;
    w.structures = [];
    stepLane(w, 1 / 60, damageMech, damageStructure);
    w.structures = saved;
    const [stone] = w.barrageArrows;
    assert.ok(stone);
    pilot.ghostTimer = 2;
    w.zones.push({ x: pilot.x, y: pilot.y, team: -1, kind: 'flood', radius: 103, life: 1, delay: 0 });
    const hp = tower.hp;
    fly(.6);
    assert.equal(stone.skipped, true);
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(hp - tower.hp, origin === 'legal' ? 39 : 0, origin);
  }
});

test('a wingfish can draw fire but neither sheds heat nor floods a building', () => {
  for (const team of [0, 1]) {
    const w = createPracticeWorld({ team, heroIdx: 10, coreMod: 0, scene: 'siege' });
    const tower = getTeamTurret(w, 1 - team, 'mid');
    const fish = w.minions.find(isWingfish);
    const side = team ? -1 : 1;
    Object.assign(fish, { x: tower.x - side * 52, y: tower.y + side * 52 });
    Object.assign(w, { mechs: [], neutrals: [], obstacles: [], structures: [tower], minions: [fish], nextWave: Infinity });
    for (let i = 0; i < 3; i++) {
      tower.atkCd = 0;
      stepStructuresAndNeutrals(w, .02);
      assert.equal(tower.targetHeatStacks, i);
    }
    assert.ok(tower.hp < 960);
    assert.ok(fish.flash > 0 && !fish.hasSplashed);
    assert.ok(!w.shockwaves.some(z => z.style === 'shellHeat'));
    assert.equal(w.zones.length, 0);
  }
});

test('at every tier both teams see the real heat cap and every shot a shield or thrower can take', () => {
  for (const team of [0, 1]) for (const role of ['outer', 'inner', 'high', 'base']) for (const ranged of [false, true]) {
    const w = createPracticeWorld({ team, heroIdx: 10, coreMod: 0, scene: 'siege' });
    const tower = w.structures.find(t => t.team !== team &&
      (role === 'base' ? t.kind === 'base' : t.lane === 'mid' && t.role === role));
    const unit = w.minions.find(u => u.ranged === ranged);
    const sign = team ? -1 : 1;
    Object.assign(w, { mechs: [], neutrals: [], obstacles: [], structures: [tower], minions: [unit], nextWave: Infinity });
    Object.assign(unit, { x: tower.x - sign * 106, y: tower.y + sign * 106, cooldown: 25 });
    const counts = { outer: [5, 2], inner: [4, 2], high: [4, 2], base: [3, 2] };
    const shots = counts[role][Number(ranged)];
    const cool = !ranged && role !== 'base';
    let oldHp = unit.hp;
    for (let i = 0; i < shots; i++) {
      tower.atkCd = 0;
      stepStructuresAndNeutrals(w, .02);
      assert.equal(tower.targetHeatStacks, Math.min(cool ? 1 : 3, i));
      assert.equal(unit.alive, i < shots - 1);
      assert.equal(oldHp - unit.hp, Math.min(oldHp, Math.round(tower.attackDmg * (1 + .28 * tower.targetHeatStacks))));
      oldHp = unit.hp;
    }
    assert.equal(w.shockwaves.filter(z => z.style === 'shellHeat').length, cool ? shots - 2 : 0);
  }
});
