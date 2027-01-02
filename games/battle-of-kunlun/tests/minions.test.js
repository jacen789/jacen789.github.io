import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_FOUNTAINS, ARENA_OBSTACLES, LANES, MATCH_DAY_SECONDS, TURRET_HEAT_CONFIG, viewLane, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { FISH_WAKE, isWingfish, isShellGuard, laneLength, lanePoint, laneProjection, laneWaypoint } from '../js/core/lanes.js';
import { lineBlockedByWalls } from '../js/core/math.js';
import { isMechIntangible } from '../js/core/skill-targeting.js';
import { stepMechSkillTimers } from '../js/engine/skills.js';
import { hasSiegeWave, isTankingTower, lockHeat, needsTowerShield, siegeHint, towerShotDue } from '../js/core/siege.js';
import { battleGoal, protectsJade, visibleApproachingWave } from '../js/core/battle-guide.js';
import { SimulationWorld } from '../js/engine/world.js';
import { damageFieldTarget, damageStructure, stepStructuresAndNeutrals, getTeamBase, getTeamTurret } from '../js/engine/objectives.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { deployFormation, deployWave, stepLane, MAX_MINIONS } from '../js/engine/minions.js';
import { encodeStateBin, decodeStateBin, validEvent, validWorld } from '../js/net/codec-snapshot.js';
import { MAX_AREAS } from '../js/net/snapshot-decode.js';
import { processNetEvents } from '../js/net/events.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { teamPoint, isOnWater } from '../js/core/valley.js';
import { teamPalette } from '../js/core/roster.js';
import { encodeWorldSnapshot, prepareBroadcastContext, GuestSyncState } from '../js/net/sync.js';

function lane() {
  const world = new SimulationWorld();
  world.startSolo({});
  world.mechs = [];
  stepStructuresAndNeutrals(world, .05);
  return world;
}

test('tower, jade and fountain finishes count as defense, with a clean slate next match', () => {
  for (const team of [0, 1]) for (const kind of ['turret', 'base', 'fountain']) {
    const w = new SimulationWorld();
    const enemy = w.startSolo({ team: 1 - team, heroIdx: 1 });
    const source = kind === 'fountain' ? ARENA_FOUNTAINS[team] :
      kind === 'base' ? getTeamBase(w, team) : getTeamTurret(w, team);
    Object.assign(w, { mechs: [enemy], nextWave: Infinity, obstacles: [], bushes: [] });
    const offset = kind === 'fountain' ? 0 : team ? -160 : 160;
    Object.assign(enemy, { x: source.x + offset, y: source.y, hp: 1, spawnProtectTimer: 0 });
    for (let i = 0; i < 100 && !enemy.dead; i++) stepStructuresAndNeutrals(w, .02);
    assert.ok(enemy.dead, kind);
    assert.match(enemy.deathReason, { turret: /开明兽/, base: /木禾/, fountain: /泉水/ }[kind]);
    assert.equal(w.teamKills[team], 1);
    assert.deepEqual(w.fieldScore[team], { minionKills: 0, defenseKills: 1, wildDeaths: 0 });
    w.startSolo({});
    assert.equal(w.fieldScore[team].defenseKills, 0);
  }
});

test('three mirrored lanes trade damage, respect pause and restart with the match', () => {
  const world = lane();
  assert.equal(world.minions.length, 30);
  assert.equal(world.minions.filter(u => u.ranged).length, 6);
  assert.equal(world.minions.filter(isWingfish).length, 12);
  assert.equal(world.minions.filter(isShellGuard).length, 12);
  for (const lane of LANES) for (const team of [0, 1]) {
    const wave = world.minions.filter(m => m.lane === lane && m.team === team);
    assert.deepEqual(wave.map(m => m.ranged ? 'stone' : isWingfish(m) ? 'water' : 'shield'),
      ['shield', 'shield', 'water', 'water', 'stone']);
  }
  const before = world.minions[0].x;
  world.state = 'paused';
  world.simulate(.1);
  assert.equal(world.minions[0].x, before);
  world.state = 'playing';
  for (let i = 0; i < 125; i++) {
    world.simTime += .05;
    stepStructuresAndNeutrals(world, .05);
  }
  assert.ok(world.minions[0].x > before);
  assert.ok(world.minions.every(u => u.hp === u.maxHp));
  while (world.simTime < 16) {
    world.simTime += .05;
    stepStructuresAndNeutrals(world, .05);
  }
  assert.ok(world.minions.some(u => u.hp < u.maxHp));
  assert.equal(world.wave, 1);
  assert.equal(world.nextWave, 24);
  world.simTime = world.nextWave;
  stepStructuresAndNeutrals(world, .05);
  assert.equal(world.wave, 2);
  world.startSolo({});
  assert.equal(world.minions.length, 0);
  assert.equal(world.wave, 0);
});

test('the first and later processions start on the same ground and tighten only on departure', () => {
  const world = lane();
  const start = () => world.minions.map(({ x, y, lane, team }) => [x, y, lane, team]);
  const first = start();
  for (const [time, interval] of [[24, 24], [MATCH_DAY_SECONDS - 1, 24],
    [MATCH_DAY_SECONDS, 18], [MATCH_DAY_SECONDS * 2 - 1, 18], [MATCH_DAY_SECONDS * 2, 12]]) {
    world.minions.length = 0;
    world.simTime = world.nextWave = time;
    stepStructuresAndNeutrals(world, .05);
    assert.deepEqual(start(), first);
    for (const lane of LANES) for (const team of [0, 1]) {
      const row = world.minions.filter(u => u.lane === lane && u.team === team);
      assert.equal(row.length, 5);
      assert.equal(row.filter(isWingfish).length, 2);
      assert.equal(row.filter(isShellGuard).length, 2);
      assert.equal(row.filter(u => u.ranged).length, 1);
      const fish = row.find(isWingfish);
      for (const u of row) {
        if (isShellGuard(u)) assert.ok(u.along > fish.along);
        if (u.ranged) assert.ok(u.along < fish.along);
      }
    }
    assert.equal(world.nextWave, time + interval);
  }
});

test('separate wingbeats can restore neutral water on a real dry lane for either army', () => {
  for (const team of [0, 1]) for (const blocked of [false, true]) {
    const w = lane();
    const fish = w.minions.find(u => u.team === team && isWingfish(u));
    const enemy = w.minions.find(u => u.team !== team && isShellGuard(u));
    Object.assign(w, { obstacles: [], minions: [fish, enemy], structures: [], neutrals: [] });
    Object.assign(fish, { x: 1230, y: 2270 });
    Object.assign(enemy, { x: 1290, y: 2270 });
    const mid = { x: 1260, y: 2270 };
    assert.ok(!isOnWater(w, mid));
    if (blocked) w.zones.push({ ...mid, radius: 64, kind: 'bank', life: 2, delay: 0, team: -1 });
    const hit = () => stepLane(w, .01, null, null);
    hit();
    assert.ok(enemy.hp < enemy.maxHp && fish.hp < fish.maxHp);
    assert.equal(isOnWater(w, mid), !blocked);
    const wake = w.zones.find(z => z.artId === FISH_WAKE.id);
    if (blocked) assert.ok(!wake);
    else {
      assert.equal(wake.team, -1);
      assert.equal(wake.life, FISH_WAKE.duration);
      assert.ok(isOnWater(w, fish) && isOnWater(w, enemy));
      assert.ok(!isOnWater(w, { x: mid.x + FISH_WAKE.radius + 1, y: mid.y }));
    }
    w.simTime += FISH_WAKE.duration + .05;
    stepBeastSkills(w, FISH_WAKE.duration + .05);
    assert.ok(!isOnWater(w, mid));
    fish.cooldown = 0;
    hit();
    assert.ok(!isOnWater(w, mid), 'one wing cannot keep the same patch wet through the ebb');
    w.simTime += 2.5;
    fish.cooldown = 0;
    hit();
    assert.ok(isOnWater(w, mid), 'a fresh wingbeat can refill even after the first was sealed');
  }
});

test('both wings lay distinct neutral pools before the lone stone lands, regardless of march order', () => {
  for (const team of [0, 1]) for (const near of [false, true]) {
    const w = lane();
    const row = w.minions.filter(u => u.team === team && u.lane === 'mid');
    const fish = row.filter(isWingfish);
    const ape = row.find(u => u.ranged);
    const foes = w.minions.filter(u => u.team !== team && u.lane === 'mid' && isShellGuard(u));
    const direction = team ? -1 : 1;
    const place = (unit, d, y) => Object.assign(unit, { x: 1200 + d * direction, y: 2270 + y });
    place(ape, 0, 0);
    fish.forEach((u, i) => {
      const y = (near ? 23 : 43) * (i ? 1 : -1);
      place(u, 62, y);
      place(foes[i], 170, y);
      foes[i].cooldown = 1;
    });
    const army = [ape, ...fish, ...foes];
    Object.assign(w, { obstacles: [], structures: [], neutrals: [], nextWave: Infinity,
      minions: team ? army.reverse() : army });
    assert.ok(foes.every(u => !isOnWater(w, u)));
    stepLane(w, .01, null, null);
    assert.equal(w.zones.filter(z => z.artId === FISH_WAKE.id).length, near ? 1 : 2);
    assert.equal(fish.filter(u => u.nextSplash).length, near ? 1 : 2);
    assert.ok(foes.every(u => isOnWater(w, u)));
    const [stone] = w.barrageArrows;
    assert.ok(stone.lowCast > 0);
    stepBarrageArrows(w, .7);
    assert.equal(stone.skipped, true);
    assert.equal(foes.reduce((n, u) => n + u.maxHp - u.hp, 0), 2 * 10 + 12);
    if (near) {
      w.simTime += FISH_WAKE.duration;
      stepBeastSkills(w, FISH_WAKE.duration);
      fish.forEach(u => { u.cooldown = 0; });
      stepLane(w, .01, null, null);
      assert.ok(fish.every(u => u.nextSplash));
      assert.equal(w.zones.filter(z => z.artId === FISH_WAKE.id).length, 1);
    }
  }
});

test('an escorted wave attacks buildings and draws fire, a diving hero takes aggro', () => {
  const world = new SimulationWorld();
  const hero = world.startSolo({ team: 0 });
  world.mechs = [hero];
  stepStructuresAndNeutrals(world, .05);
  const tower = getTeamTurret(world, 1);
  const soldier = world.minions[0];
  world.minions = [soldier];
  soldier.x = tower.x - 50;
  soldier.y = tower.y + 50;
  hero.x = tower.x - 120;
  hero.y = tower.y + 120;
  hero.spawnProtectTimer = hero.ghostTimer = tower.atkCd = 0;
  stepStructuresAndNeutrals(world, .05);
  assert.ok(tower.hp < tower.maxHp && soldier.hp < soldier.maxHp);
  assert.equal(tower.lockedTargetId, soldier.id);
  Object.assign(hero, { lastHeroDmgTime: world.simTime, lastHeroDmgVictimTeam: 1,
    lastHeroDmgX: tower.x, lastHeroDmgY: tower.y });
  stepStructuresAndNeutrals(world, .05);
  assert.equal(tower.lockedTargetId, hero.id);
});

test('hero attacks hit enemy soldiers without friendly fire or hero kills', () => {
  const world = new SimulationWorld();
  const hero = world.startSolo({ team: 0 });
  world.mechs = [hero];
  stepStructuresAndNeutrals(world, .05);
  const friend = world.minions[0];
  const enemy = world.minions.find(u => u.team !== hero.team);
  friend.cooldown = enemy.cooldown = 1;
  Object.assign(hero, { x: 1400, y: 1400, attackCd: 0 });
  Object.assign(friend, { x: 1430, y: 1400 });
  Object.assign(enemy, { x: 1460, y: 1400 });
  const kills = hero.kills;
  assert.ok(performBasicAttack(world, hero, 0));
  for (let i = 0; i < 8; i++) world.simulate(.02);
  assert.ok(enemy.hp < enemy.maxHp);
  assert.equal(friend.hp, friend.maxHp);
  const before = hero.powerLen;
  damageFieldTarget(world, enemy, 200, hero.id, { ownerTeam: 0 });
  assert.equal(hero.powerLen, before + 1);
  damageFieldTarget(world, enemy, 200, hero.id, { ownerTeam: 0 });
  assert.equal(hero.powerLen, before + 1, 'a defeated unit cannot grant growth twice');
  assert.ok(!enemy.alive);
  assert.equal(hero.kills, kills);
});

test('only defenders hear a siege alarm, and all seats see tower and boss claims in their own colours', () => {
  for (const team of [0, 1]) {
    const players = [team, 1 - team, team].map((side, id) => ({ id, heroIdx: [6, 4, 8][id], team: side }));
    const [host, enemy, ally] = players.map(({ id }) => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId: id });
      w.state = 'playing';
      w.banner = null;
      return w;
    });
    const guests = [enemy, ally].map((world, i) => ({ world, localId: i + 1, seenEventId: 0 }));
    let id = 0;
    function relay(fx) {
      const event = host.drainEvents().netEvents.find(e => e.fx === fx);
      assert.ok(event, fx);
      const msg = { k: 'fx', fx, id: ++id, x: event.x, y: event.y, who: event.pid, c: event.val };
      assert.ok(validEvent(msg));
      assert.equal(validEvent({ ...msg, c: -10 }), false);
      for (const guest of guests) processNetEvents(guest, [msg]);
      return msg;
    }
    const tower = getTeamTurret(host, 1 - team);
    const me = host.getLocalMech();
    Object.assign(me, { x: tower.x - 160, y: tower.y + 160 });
    const lead = laneProjection(tower, tower.lane, team).along - 140;
    deployFormation(host, team, lead, tower.lane);
    damageStructure(host, tower, 1, me.id);
    relay('siege');
    assert.equal(host.banner, null);
    assert.equal(ally.banner, null);
    assert.match(enemy.banner.text, /外门正遭攻击/);
    damageStructure(host, tower, 1, me.id);
    assert.ok(!host.drainEvents().netEvents.some(e => e.fx === 'siege'));
    damageStructure(host, tower, 50000, me.id);
    relay('breach');
    assert.equal(host.banner.text, '击破敌方中路外门');
    assert.equal(ally.banner.text, host.banner.text);
    assert.equal(enemy.banner.text, '我方中路外门失守');
    assert.equal(enemy.banner.color, teamPalette(team, 1 - team).light);
    assert.equal(ally.banner.color, teamPalette(team, team).light);
    assert.ok(!getTeamTurret(enemy, 1 - team).destroyed, 'cues never write to the authoritative health snapshot');
    damageStructure(host, getTeamBase(host, team), 4, host.getHumanMech(1).id);
    relay('siege');
    assert.match(ally.banner.text, /木禾告急/);
    assert.equal(host.banner.text, ally.banner.text);
    for (const camp of host.neutrals.filter(c => c.isBoss)) {
      camp.respawnTimer = 10;
      stepStructuresAndNeutrals(host, .05);
      relay('boss');
      assert.ok(enemy.banner.text.startsWith(camp.name));
      camp.respawnTimer = .02;
      stepStructuresAndNeutrals(host, .05);
      relay('boss');
      assert.equal(ally.banner.text, camp.name + '已现身');
      damageFieldTarget(host, camp, 50000, me.id, { ownerTeam: team });
      const claim = relay('boss');
      assert.equal(validEvent({ ...claim, c: { ...claim.c, team: 2 } }), false);
      assert.equal(ally.banner.text, host.banner.text);
      assert.ok(host.banner.text.startsWith('我方击败' + camp.name));
      assert.ok(enemy.banner.text.startsWith('敌方击败' + camp.name));
      if (camp.kind === 'overlord') {
        Object.assign(me, { x: camp.x, y: camp.y, spawnProtectTimer: 0 });
        for (let i = 0; i < 26; i++) stepStructuresAndNeutrals(host, .05);
        const msg = relay('boss');
        assert.equal(msg.c.phase, 'fang');
        assert.match(host.banner.text, /我方夺牙/);
        assert.equal(ally.banner.text, host.banner.text);
        assert.match(enemy.banner.text, /敌方夺牙/);
        const tyrant = host.neutrals.findIndex(n => n.kind === 'tyrant');
        assert.equal(validEvent({ ...msg, c: { ...msg.c, index: tyrant } }), false);
        assert.equal(validEvent({ ...msg, c: { ...msg.c, team: -1 } }), false);
      }
    }
  }
});

test('each outer and inner tower warns a guest, fires once and shows the same shot to both teams', () => {
  for (const team of [0, 1]) for (const lane of LANES) for (const role of ['outer', 'inner']) {
    const players = [{ id: 0, heroIdx: 4, team: 1 - team }, { id: 7, heroIdx: 6, team }];
    const host = new SimulationWorld();
    host.startMultiplayer({ players, localPlayerId: 0 });
    const tower = host.structures.find(s => s.team !== team && s.lane === lane && s.role === role);
    host.nextWave = Infinity;
    const target = host.getHumanMech(7);
    Object.assign(target, { x: tower.x + 125, y: tower.y, spawnProtectTimer: 0 });
    tower.atkCd = 0;
    stepStructuresAndNeutrals(host, .05);
    const index = host.structures.indexOf(tower);
    assert.equal(tower.lockedTargetId, target.id);
    assert.equal(target.hp, target.maxHp);
    assert.equal(tower.atkCd, TURRET_HEAT_CONFIG.firstLockSeconds);
    stepStructuresAndNeutrals(host, tower.atkCd);
    // An overlapping pair can both fire. Count each exactly once.
    const total = host.structures.filter(s => s.lockedTargetId === target.id)
      .reduce((dmg, s) => dmg + Math.round(s.attackDmg * 1.5), 0);
    assert.equal(target.hp, target.maxHp - total);
    const shot = host.drainEvents().netEvents.find(e => e.fx === 'towerShot' && e.val === index);
    const event = { k: 'fx', fx: shot.fx, who: shot.pid, id: 1, x: shot.x, y: shot.y, c: shot.val };
    assert.ok(validEvent(event));
    assert.equal(validEvent({ ...event, c: -1 }), false);
    const guest = new SimulationWorld();
    guest.startMultiplayer({ players, localPlayerId: 7 });
    const sync = new GuestSyncState();
    const ctrl = { world: guest, localId: 7, seenEventId: 0 };
    const apply = (includeSlow, dt) => {
      const sharedCtx = prepareBroadcastContext(host, { includeSlow });
      const world = encodeWorldSnapshot(host, { sharedCtx, includeSlow }, 7);
      const bytes = encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow });
      sync.applyWorldToSimulation(guest, decodeStateBin(bytes).world, { localId: 7, dt });
    };
    apply(true, .05);
    const local = guest.getLocalMech();
    const building = guest.structures[index];
    assert.ok(isTankingTower(host, tower));
    assert.ok(isTankingTower(guest, building));
    assert.equal(building.targetHeatStacks, 0);
    assert.equal(building.lockedTargetId, local.id);
    const hp = local.hp;
    processNetEvents(ctrl, [event]);
    assert.equal(local.hp, hp, 'replaying the beam cannot damage the guest again');
    const onScreen = sceneForTeam(guest, team).structures[index];
    const end = teamPoint(target.x, target.y, team);
    assert.deepEqual([onScreen.laserTargetX, onScreen.laserTargetY], [end.x, end.y]);
    assert.ok(onScreen.laserBeamTimer > 0);
    apply(false, .12);
    processNetEvents(ctrl, [event]);
    apply(true, .13);
    assert.equal(building.laserBeamTimer, 0);
    assert.equal(building.lockedTargetId, local.id);
    assert.equal(guest.drainEvents().soundEvents.filter(e => e.type === 'turretLock').length, 1);
    stepStructuresAndNeutrals(host, tower.atkCd);
    apply(false, .05);
    assert.ok(isTankingTower(guest, building));
    assert.equal(building.targetHeatStacks, 1);
    target.x = tower.x + tower.attackRange + 1;
    stepStructuresAndNeutrals(host, .05);
    apply(false, .05);
    assert.equal(isTankingTower(host, tower), false);
    assert.equal(isTankingTower(guest, building), false);
    assert.equal(building.targetHeatStacks, 1, 'heat must not hold armour open');
  }
});

test('fast and full host packets reproduce lane troops, shots and removals on guest', () => {
  const players = [{ id: 0, heroIdx: 4, team: 0 }, { id: 1, heroIdx: 1, team: 1 }];
  const host = new SimulationWorld();
  const guest = new SimulationWorld();
  host.startMultiplayer({ players, localPlayerId: 0 });
  guest.startMultiplayer({ players, localPlayerId: 1 });
  host.simulate(.05);
  const sync = new GuestSyncState();
  host.structures[0].lockedTargetId = host.minions[3].id;
  Object.assign(host.minions[0], { flash: .19, hitX: 1260, hitY: 1510 });
  for (const includeSlow of [true, false, true]) {
    const sharedCtx = prepareBroadcastContext(host, { includeSlow });
    const world = encodeWorldSnapshot(host, { playerId: 1, includeSlow, sharedCtx });
    const bytes = encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow });
    const packet = decodeStateBin(bytes);
    assert.deepEqual(packet.world.minions, world.minions);
    assert.equal(validWorld({ ...packet.world, minions: Array(MAX_MINIONS + 1).fill({}) }), false);
    sync.applyWorldToSimulation(guest, packet.world, { localId: 1 });
    assert.equal(guest.minions.length, host.minions.length);
    assert.equal(guest.structures[0].lockedTargetId, 'wave_tanking');
    if (guest.minions.length) {
      assert.equal(guest.minions[0].hitX, 1260);
      assert.equal(guest.minions[0].hp, host.minions[0].hp);
      assert.equal(decodeStateBin(bytes.slice(0, -1)), null);
    }
    if (!includeSlow) host.minions = [];
  }
});

test('each path from both gates has room for the whole formation, including bends and tower detours', () => {
  const w = lane();
  for (const lane of LANES) for (const team of [0, 1]) {
    const road = laneLength(lane);
    for (let distance = 212; distance < road - 200; distance += 11) {
      w.minions.length = 0;
      deployFormation(w, team, distance, lane);
      deployFormation(w, 1 - team, distance, viewLane(lane, 1));
      for (const [i, unit] of w.minions.slice(0, 5).entries()) {
        const opposite = w.minions[i + 5];
        assert.ok(Math.hypot(unit.x + opposite.x - WORLD_W, unit.y + opposite.y - WORLD_H) < 1e-6);
        assert.ok(!lineBlockedByWalls(unit.x, unit.y, unit.x, unit.y, ARENA_OBSTACLES, unit.r));
        for (const obstacle of w.structures.filter(s => s.team === team).concat(w.minions.slice(i + 1, 5))) {
          assert.ok(Math.hypot(obstacle.x - unit.x, obstacle.y - unit.y) > obstacle.r + unit.r);
        }
      }
    }
  }
});

test('the red and blue pilot see their own upper lane, and the next bend before the distant gate', () => {
  for (const team of [0, 1]) {
    const world = new SimulationWorld();
    const hero = world.startSolo({ team });
    for (const [lane, name] of [['top', '上路'], ['bottom', '下路']]) {
      const side = viewLane(lane, team);
      const tower = getTeamTurret(world, team, side);
      Object.assign(hero, { x: tower.x, y: tower.y });
      const enemy = getTeamTurret(world, 1 - team, side);
      const goal = battleGoal(world.structures, hero);
      assert.equal(goal.target, enemy);
      assert.equal(goal.label, name + '外门');
      const next = laneWaypoint(hero, enemy);
      const from = laneProjection(hero, side, team);
      assert.ok(Math.abs(laneProjection(next, side, team).along - from.along - 300) < .001);
      assert.equal(lineBlockedByWalls(hero.x, hero.y, next.x, next.y, world.obstacles), false);
      const view = sceneForTeam(world, team);
      const projected = view.mechs.find(m => m.id === hero.id);
      assert.equal(battleGoal(view.structures, projected).label, goal.label);
    }
  }
});

test('one full lane opens the jade, two or even three scattered outer towers do not', () => {
  for (const team of [0, 1]) for (const lane of LANES) {
    const world = new SimulationWorld();
    const pilot = world.startSolo({ team });
    const enemy = 1 - team;
    const jade = getTeamBase(world, enemy);
    const first = getTeamTurret(world, enemy, lane);
    assert.equal(first.role, 'outer');
    const take = tower => {
      const along = laneProjection(tower, tower.lane, team).along;
      Object.assign(pilot, lanePoint(tower.lane, team, along - 190));
      world.minions.length = 0;
      deployFormation(world, team, along - 130, tower.lane);
      damageStructure(world, tower, 9999, pilot.id);
      assert.ok(tower.destroyed);
    };
    take(first);
    if (lane === 'mid') {
      for (const flank of ['top', 'bottom']) take(getTeamTurret(world, enemy, flank));
    }
    assert.ok(protectsJade(world.structures, enemy));
    damageStructure(world, jade, 50000, pilot.id);
    assert.equal(jade.hp, 1);
    assert.equal(world.state, 'playing');
    const inner = getTeamTurret(world, enemy, lane);
    assert.equal(inner.role, 'inner');
    take(inner);
    const high = getTeamTurret(world, enemy, lane);
    assert.equal(high.role, 'high');
    assert.equal(protectsJade(world.structures, enemy), true);
    damageStructure(world, jade, 500, pilot.id);
    assert.equal(jade.hp, 1);
    assert.equal(world.state, 'playing');
    take(high);
    assert.equal(getTeamTurret(world, enemy, lane), null);
    assert.equal(protectsJade(world.structures, enemy), false);
    assert.equal(protectsJade(world.structures, team), true);
    damageStructure(world, jade, 5, pilot.id);
    assert.equal(world.state, 'gameover');
    assert.equal(world.winnerTeam, team);
  }
});

test('only a living attacker inside the tower ring breaks armour, and the first lock can be dodged', () => {
  const world = new SimulationWorld();
  const hero = world.startSolo({ team: 0, coreMod: 1 });
  const tower = getTeamTurret(world, 1, 'top');
  world.mechs = [hero];
  world.nextWave = Infinity;
  const along = laneProjection(tower, tower.lane, hero.team).along;
  const place = dist => lanePoint(tower.lane, hero.team, along - dist);
  Object.assign(hero, place(tower.attackRange - 1), { spawnProtectTimer: 0 });
  stepStructuresAndNeutrals(world, .05);
  assert.equal(tower.lockedTargetId, hero.id);
  stepStructuresAndNeutrals(world, TURRET_HEAT_CONFIG.firstLockSeconds - .01);
  Object.assign(hero, place(tower.attackRange + 2));
  stepStructuresAndNeutrals(world, .1);
  assert.equal(tower.lockedTargetId, null);
  assert.equal(hero.hp, hero.maxHp);
  const hit = () => damageStructure(world, tower, 100, hero.id).dmg;
  assert.equal(hit(), 0, 'dodging the lock grants no free shot');
  Object.assign(hero, place(tower.attackRange - 1));
  stepStructuresAndNeutrals(world, .01);
  assert.equal(hit(), 0, 'the lock is only a warning');
  stepStructuresAndNeutrals(world, tower.atkCd);
  assert.ok(hero.hp < hero.maxHp);
  const u = { alive: true, team: 0, ...place(tower.attackRange + 2) };
  world.minions.push(u);
  assert.equal(hit(), 35);
  Object.assign(u, place(tower.attackRange - 1));
  assert.ok(hasSiegeWave(world, tower));
  assert.equal(hit(), 100);
  u.team = tower.team;
  assert.equal(hit(), 35);
  u.team = 0;
  u.alive = false;
  assert.equal(hit(), 35);
});

test('a wingbeat and its water survive both snapshot speeds, without exporting a hidden wake', () => {
  for (const team of [0, 1]) {
    const players = [{ id: 0, heroIdx: 4, team: 1 - team }, { id: 1, heroIdx: 1, team }];
    const [host, guest] = players.map(({ id }) => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId: id });
      return w;
    });
    host.simulate(.05);
    const fish = host.minions.find(u => u.team !== team && isWingfish(u));
    const guard = host.minions.find(u => u.team === team && isShellGuard(u));
    host.minions = [fish, guard];
    Object.assign(fish, { x: 1230, y: 2270 });
    Object.assign(guard, { x: 1290, y: 2270 });
    stepLane(host, .01, null, null);
    const wake = host.zones.find(z => z.artId === FISH_WAKE.id);
    assert.ok(wake && fish.flash > 0);
    const sync = new GuestSyncState();
    const hidden = host.hasSight.bind(host);
    let visible = true;
    host.hasSight = (t, p) => p === wake ? visible : hidden(t, p);
    for (const includeSlow of [true, false, false]) {
      const shared = { includeSlow, sharedCtx: prepareBroadcastContext(host, { includeSlow }) };
      const world = encodeWorldSnapshot(host, shared, 1);
      const bytes = encodeStateBin({ meta: { round: 1, tick: 1 }, world }, shared);
      const copy = decodeStateBin(bytes).world;
      assert.ok(validWorld(copy));
      sync.applyWorldToSimulation(guest, copy, { localId: 1 });
      const scene = sceneForTeam(guest, team);
      const local = scene.minions.find(isWingfish);
      assert.equal(local.hp, fish.hp);
      assert.equal(local.maxHp, 58);
      assert.ok(local.flash > 0);
      const p = teamPoint(wake.x, wake.y, team);
      assert.equal(isOnWater(scene, p), visible);
      const area = copy.areas.find(a => a.artId === FISH_WAKE.id);
      if (visible) {
        assert.equal(area.team, -1);
        assert.equal(area.wakeFile, undefined);
        for (const spoof of [{ team: 0 }, { radius: area.radius + 1 }, { kind: 'marsh' }, { maxLife: 4 }]) {
          assert.equal(validWorld({ ...copy, areas: [{ ...area, ...spoof }] }), false);
        }
        assert.equal(validWorld({ ...copy, areas: Array(FISH_WAKE.limit).fill(area) }), true);
        assert.equal(validWorld({ ...copy, areas: Array(FISH_WAKE.limit + 1).fill(area) }), false);
        const overflow = { ...world, areas: Array(MAX_AREAS + 1).fill(area) };
        assert.equal(encodeStateBin({ world: overflow }, shared), null);
      } else assert.equal(area, undefined);
      if (!includeSlow) visible = false;
    }
  }
});

test('maximum-size wave and all twenty simultaneous locks survive both kinds of network packet', () => {
  const players = [{ id: 0, heroIdx: 4, team: 0 }, { id: 1, heroIdx: 8, team: 1 }];
  const [host, guest] = players.map(({ id }) => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    return w;
  });
  assert.equal(host.structures.length, 20);
  assert.equal(MAX_MINIONS, 120);
  while (host.minions.length < MAX_MINIONS) deployWave(host);
  assert.equal(new Set(host.minions.map(m => m.serial)).size, MAX_MINIONS);
  const sync = new GuestSyncState();
  for (const [i, s] of host.structures.entries()) {
    Object.assign(s, { lockedTargetId: host.minions[i].id, lockX: s.x + 1, lockY: s.y - 1, targetHeatStacks: i % 4 });
  }
  for (const includeSlow of [true, false]) {
    for (const [i, s] of host.structures.entries()) s.hp -= i + 1;
    const world = encodeWorldSnapshot(host, { includeSlow }, 1);
    const bytes = encodeStateBin({ meta: { round: 1, tick: 2 }, world }, { includeSlow });
    const copy = decodeStateBin(bytes).world;
    assert.ok(validWorld(copy));
    assert.equal(copy.stM.length, host.structures.length * 5);
    assert.equal(copy.minions.length, MAX_MINIONS);
    sync.applyWorldToSimulation(guest, copy, { localId: 1 });
    assert.equal(guest.minions.length, MAX_MINIONS);
    const fish = guest.minions.filter(isWingfish);
    assert.equal(fish.length, 48);
    assert.ok(fish.every(u => !u.ranged && u.hp <= u.maxHp && u.maxHp === 58));
    assert.equal(validWorld({ ...copy, minions: [{ ...fish[0], ranged: true, hp: 43 }] }), false);
    for (const [i, s] of guest.structures.entries()) {
      assert.equal(s.hp, host.structures[i].hp);
      assert.equal(s.targetHeatStacks, i % 4);
      assert.equal(s.lockedTargetId, 'wave_tanking');
    }
  }
});

test('a guest turtle can take the first shot on its shell without losing the lock or the opening', () => {
  for (const team of [0, 1]) {
    const players = [{ id: 0, heroIdx: 1, team: 1 - team }, { id: 7, heroIdx: 2, team }];
    const host = new SimulationWorld(), guest = new SimulationWorld();
    host.startMultiplayer({ players, localPlayerId: 0 });
    guest.startMultiplayer({ players, localPlayerId: 7 });
    const tower = getTeamTurret(host, 1 - team);
    const target = host.getHumanMech(7);
    const sign = team ? 1 : -1;
    Object.assign(target, {
      x: tower.x + sign * 118, y: tower.y - sign * 118, coreMod: 1,
      spawnProtectTimer: 0, shieldTimer: 2, shieldCharges: 1,
    });
    tower.atkCd = 0;
    host.nextWave = Infinity;
    const hit = () => damageStructure(host, tower, 100, target.id).dmg;
    stepStructuresAndNeutrals(host, .05);
    assert.equal(hit(), 0, 'the warning cannot open the tower');
    stepStructuresAndNeutrals(host, tower.atkCd);
    assert.equal(target.hp, target.maxHp);
    assert.equal(target.shieldCharges, 0);
    assert.ok(isMechIntangible(target));
    stepStructuresAndNeutrals(host, .05);
    assert.equal(tower.lockedTargetId, target.id);
    assert.equal(hit(), 35);
    const world = encodeWorldSnapshot(host, { includeSlow: true }, 7);
    const packet = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 1 }, world })).world;
    assert.ok(validWorld(packet));
    new GuestSyncState().applyWorldToSimulation(guest, packet, { localId: 7, dt: .05 });
    const local = guest.getLocalMech(), mirrored = getTeamTurret(guest, 1 - team);
    assert.ok(local.shellGuardTimer > 0);
    assert.equal(local.spawnProtectTimer, 0);
    assert.equal(mirrored.lockedTargetId, local.id);
    assert.ok(isTankingTower(guest, mirrored));
    stepMechSkillTimers(host, target, .30);
    assert.equal(isMechIntangible(target), false);
    assert.equal(hit(), 35, 'the opening outlasts the brief shell recovery');
    target.spawnProtectTimer = 1;
    assert.equal(hit(), 0);
  }
});

test('a guest and host both send a guard to the second tower, and stand down after a quiet pass', () => {
  const players = [{ id: 0, heroIdx: 4, team: 0 }, { id: 1, heroIdx: 8, team: 1 }];
  const [host, guest] = players.map(({ id }) => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    return w;
  });
  const sync = new GuestSyncState();
  const outer = getTeamTurret(host, 1);
  const guard = host.getHumanMech(1);
  guard.aiAuto = true;
  guest.aiEnabled = true;
  deployFormation(host, 0, laneProjection(outer, 'mid', 0).along - 80);
  assert.ok(damageStructure(host, outer, 5000, null, { ownerTeam: 0 }).destroyed);
  host.minions = [];
  const inner = getTeamTurret(host, 1);
  assert.equal(inner.role, 'inner');
  Object.assign(guard, { x: inner.x + 80, y: inner.y - 80 });
  for (let tick = 0; tick <= 28; tick++) {
    if (tick) {
      host.simTime += .25;
      stepStructuresAndNeutrals(host, .25);
    }
    const opts = { includeSlow: tick % 3 === 0 };
    const world = encodeWorldSnapshot(host, opts, 1);
    const copy = decodeStateBin(encodeStateBin({ meta: { round: 1, tick }, world }, opts)).world;
    assert.ok(validWorld(copy));
    sync.applyWorldToSimulation(guest, copy, { localId: 1, dt: .25 });
    if (tick !== 0 && tick !== 12 && tick !== 28) continue;
    for (const w of [host, guest]) {
      const goal = w.ai.decideForMech(w, w.getHumanMech(1)).target;
      assert.equal(goal.kind === 'defend_tower', tick !== 28);
      if (tick !== 28) assert.deepEqual([goal.x, goal.y], [inner.x, inner.y]);
    }
  }
});

test('a guard follows the same front soldier after rounding a mirrored formation for the guest', () => {
  for (const team of [0, 1]) {
    const players = [{ id: 0, heroIdx: 13, team: 1 - team }, { id: 1, heroIdx: 1, team }];
    const [host, guest] = players.map(({ id }) => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId: id });
      return w;
    });
    const outer = getTeamTurret(host, team);
    Object.assign(outer, { destroyed: true, hp: 0 });
    const tower = getTeamTurret(host, team);
    const advance = laneProjection(tower, 'mid', 1 - team).along;
    const sync = new GuestSyncState();
    for (const [tick, gap] of [205, 184, 175, 115].entries()) {
      host.minions = [];
      deployFormation(host, 1 - team, advance - gap);
      const opts = { includeSlow: tick % 2 === 0 };
      const world = encodeWorldSnapshot(host, opts, 1);
      const copy = decodeStateBin(encodeStateBin({ meta: { round: 1, tick }, world }, opts)).world;
      sync.applyWorldToSimulation(guest, copy, { localId: 1, dt: .05 });
      const lead = w => visibleApproachingWave(w, getTeamTurret(w, team));
      const defender = lead(host);
      assert.equal(defender.ranged, false);
      assert.equal(lead(guest).serial, defender.serial);
      guest.minions.reverse();
      assert.equal(lead(guest).serial, defender.serial);
      defender.alive = false;
      assert.notEqual(lead(host).serial, defender.serial);
    }
  }
});

test('a guest sees the exact armour change when a guard takes half a step across the rim', () => {
  const players = [{ id: 0, heroIdx: 4, team: 0 }, { id: 1, heroIdx: 8, team: 1 }];
  const [host, guest] = players.map(({ id }) => {
    const world = new SimulationWorld();
    world.startMultiplayer({ players, localPlayerId: id });
    return world;
  });
  const sync = new GuestSyncState();
  const tower = getTeamTurret(host, 0), other = getTeamTurret(guest, 0);
  deployFormation(host, 1, 200);
  const guard = host.minions[0];
  host.minions = [guard];
  for (const [tick, gap] of [.25, -.25, -.1, .1].entries()) {
    // All four positions arrive at the exact same integer coordinate.
    // The minion arrives while a defender's attacker draws the fire.
    Object.assign(guard, { x: tower.x + tower.attackRange + gap, y: tower.y });
    const locked = tick >= 2 ? host.mechs.find(m => m.team === 1).id : null;
    Object.assign(tower, { lockedTargetId: locked, targetHeatStacks: locked ? 2 : 0 });
    const opts = { includeSlow: tick % 2 === 0 };
    const world = encodeWorldSnapshot(host, opts, 1);
    const copy = decodeStateBin(encodeStateBin({ meta: { round: 1, tick }, world }, opts)).world;
    assert.ok(validWorld(copy));
    sync.applyWorldToSimulation(guest, copy, { localId: 1 });
    assert.equal(guest.minions[0].x, tower.x + tower.attackRange);
    assert.equal(other.targetHeatStacks, tower.targetHeatStacks);
    assert.equal(hasSiegeWave(host, tower), gap < 0);
    assert.equal(hasSiegeWave(guest, other), gap < 0);
    assert.equal(isTankingTower(guest, other), false);
  }
});

test('a sustained siege keeps the three ranks in rhythm through uneven frames without banking shots on the march', () => {
  const w = lane();
  const tower = getTeamTurret(w, 1, 'mid');
  w.minions = [];
  w.structures = [tower];
  w.nextWave = Infinity;
  deployFormation(w, 0, laneProjection(tower, 'mid', 0).along - 34, 'mid');
  const times = [[], []];
  let elapsed = 0;
  const count = (world, structure, damage) => {
    assert.equal(structure, tower);
    assert.equal(damage, 11, 'only front and middle ranks hit without a projectile');
    times[0].push(elapsed);
  };
  const rates = [24, 50, 20, 75, 120];
  const advance = dt => {
    w.simTime = elapsed;
    stepBarrageArrows(w, dt);
    const flights = w.barrageArrows.length;
    stepLane(w, dt, null, count);
    if (w.barrageArrows.length > flights) {
      assert.equal(w.barrageArrows.length, flights + 1);
      times[1].push(elapsed);
    }
  };
  advance(1 / 60);
  for (let frame = 0; elapsed < 10; frame++) {
    const dt = 1 / rates[frame % rates.length];
    elapsed += dt;
    advance(dt);
  }
  for (const [ranged, period, number] of [[0, .95, 4], [1, 1.12, 1]]) {
    const shots = times[ranged];
    assert.equal(shots.length, (Math.floor(elapsed / period) + 1) * number);
    shots.forEach((time, i) => {
      const lag = time - Math.floor(i / number) * period;
      assert.ok(lag >= -1e-8 && lag <= .05 + 1e-8, [ranged, i, time, lag].join(' '));
    });
  }
  assert.equal(tower.hp, tower.maxHp - 39 * (times[1].length - w.barrageArrows.length));
  w.structures = [];
  for (let i = 0; i < 80; i++) advance(1 / 30);
  assert.equal(w.barrageArrows.length, 0);
  assert.ok(w.minions.every(soldier => soldier.cooldown === 0));
});

test('tower armour, heat and the next shield cue follow the actual target through a handoff', () => {
  for (const team of [0, 1]) for (const heroIdx of [2, 14, 18]) {
    const players = [{ id: 0, heroIdx: 1, team }, { id: 1, heroIdx, team }, { id: 2, heroIdx: 6, team: 1 - team }];
    const [host, guest] = players.slice(0, 2).map(({ id }) => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId: id });
      return w;
    });
    host.nextWave = Infinity;
    const tower = getTeamTurret(host, 1 - team), gun = getTeamTurret(guest, 1 - team);
    const tank = host.getHumanMech(0), caster = host.getHumanMech(1);
    const sync = new GuestSyncState();
    const towardHome = team === 0 ? Math.PI * .75 : -Math.PI * .25;
    const place = (unit, d) => Object.assign(unit, {
      x: tower.x + Math.cos(towardHome) * d, y: tower.y + Math.sin(towardHome) * d,
      angle: towardHome, lastSpeed: 0, spawnProtectTimer: 0,
    });
    place(tank, 185);
    place(caster, 305);
    const stillHot = 'wave_6';
    Object.assign(tower, {
      lockedTargetId: stillHot, lastTargetId: stillHot,
      atkCd: .22, heatResetTimer: 1.2, targetHeatStacks: 2,
    });
    let tick = 0;
    const send = (heat, due) => {
      const opts = { includeSlow: tick % 2 === 0 };
      const world = encodeWorldSnapshot(host, opts, 1);
      const copy = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: ++tick }, world }, opts)).world;
      assert.ok(validWorld(copy));
      sync.applyWorldToSimulation(guest, copy, { localId: 1, dt: .05 });
      const ally = guest.getMechById(gun.lockedTargetId);
      assert.equal(lockHeat(tower), heat);
      assert.equal(gun.targetHeatStacks, heat);
      assert.equal(gun.shotDue, due);
      if (tower.lockedTargetId !== tank.id) return;
      assert.equal(towerShotDue(tower, tank), due);
      assert.equal(towerShotDue(gun, ally), due);
      assert.equal(Boolean(needsTowerShield(host, caster, 200)), due);
      assert.equal(Boolean(needsTowerShield(guest, guest.getLocalMech(), 200)), due);
    };
    send(2, false);
    stepStructuresAndNeutrals(host, .01);
    assert.equal(tower.lockedTargetId, tank.id);
    assert.equal(siegeHint(host, tower, tank), '红线锁定');
    send(0, false);
    assert.equal(host.ai.decideForMech(host, caster).skill2, false);
    stepStructuresAndNeutrals(host, .23);
    send(0, true);
    assert.equal(host.ai.decideForMech(host, caster).skill2, true);
    assert.equal(guest.ai.decideForMech(guest, guest.getLocalMech()).skill2, true);
    tank.shieldTimer = 1;
    assert.equal(host.ai.decideForMech(host, caster).skill2, false);
    tank.shieldTimer = 0;
    place(caster, tower.attackRange + 300);
    assert.equal(host.ai.decideForMech(host, caster).skill2, false);
    place(caster, 362);
    // The shot falls between steps. A beast still inside at the nominal
    // instant of firing can get out on the final movement step.
    const edge = tower.attackRange - 175 * (tower.atkCd + .005);
    place(tank, edge);
    tank.lastSpeed = 175;
    host.stepSeconds = 1 / 24;
    assert.ok(towerShotDue(tower, tank));
    assert.equal(towerShotDue(tower, tank, host.stepSeconds), false);
    assert.equal(needsTowerShield(host, caster, 200), null);
    host.stepSeconds = 0;
    place(tank, tower.attackRange - 6);
    tank.lastSpeed = 175;
    send(0, false);
    tank.lastSpeed = 0;
    send(0, true);
    stepStructuresAndNeutrals(host, tower.atkCd);
    assert.equal(tank.hp, tank.maxHp - Math.round(tower.attackDmg * 1.5), 'no stacks transferred from the soldier');
    send(0, false);
    stepStructuresAndNeutrals(host, tower.atkCd);
    send(1, false);
    place(caster, 139);
    place(tank, 305);
    stepStructuresAndNeutrals(host, .05);
    assert.equal(tower.lockedTargetId, caster.id);
    send(0, false);
    place(caster, 305);
    place(tank, 185);
    stepStructuresAndNeutrals(host, .05);
    assert.equal(tower.lockedTargetId, tank.id);
    send(1, false);
  }
});

test('outer tower fires 29, 41, 53, 66, keeps heat through a brief retreat and cools after 2.5 seconds', () => {
  for (const team of [0, 1]) {
    const world = new SimulationWorld();
    const hero = world.startSolo({ team, heroIdx: 0, coreMod: 1 });
    const tower = getTeamTurret(world, 1 - team);
    Object.assign(world, { mechs: [hero], structures: [tower], nextWave: Infinity, minions: [], obstacles: [], bushes: [], neutrals: [] });
    const place = gap => Object.assign(hero, { x: tower.x + gap, y: tower.y, spawnProtectTimer: 0 });
    const step = dt => stepStructuresAndNeutrals(world, dt);
    place(155);
    step(.05);
    assert.equal(tower.lockedTargetId, hero.id);
    assert.equal(tower.atkCd, .45);
    for (const amount of [29, 41, 53, 66, 66]) {
      hero.hp = hero.maxHp;
      step(tower.atkCd);
      assert.equal(hero.maxHp - hero.hp, amount);
      if (amount === 29) {
        place(320);
        step(.12);
        assert.equal(tower.lockedTargetId, null);
        place(145);
        step(.1);
        assert.equal(tower.atkCd, tower.attackInterval - .12 - .1);
      }
    }
    place(310);
    for (let i = 0; i < 25; i++) step(.1);
    assert.equal(tower.targetHeatStacks, 0);
    place(170);
    step(.05);
    step(tower.atkCd);
    assert.equal(hero.maxHp - hero.hp, 66 + 29);
  }
});
