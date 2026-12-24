import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationWorld } from '../js/engine/world.js';
import { damageFieldTarget, damageStructure, stepStructuresAndNeutrals, getTeamBase, getTeamTurret } from '../js/engine/objectives.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { MAX_MINIONS, WAVE_SECONDS } from '../js/engine/minions.js';
import { encodeStateBin, decodeStateBin, validEvent, validWorld } from '../js/net/codec-snapshot.js';
import { processNetEvents } from '../js/net/events.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { teamPoint } from '../js/core/valley.js';
import { teamPalette } from '../js/core/roster.js';
import { encodeWorldSnapshot, prepareBroadcastContext, GuestSyncState } from '../js/net/sync.js';

function lane() {
  const world = new SimulationWorld();
  world.startSolo({});
  world.mechs = [];
  stepStructuresAndNeutrals(world, .05);
  return world;
}

test('two mirrored waves trade damage, respect pause and restart with the match', () => {
  const world = lane();
  assert.equal(world.minions.length, 6);
  assert.equal(world.minions.filter(u => u.ranged).length, 2);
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
  assert.ok(world.minions.some(u => u.hp < u.maxHp));
  world.simTime += WAVE_SECONDS;
  stepStructuresAndNeutrals(world, .05);
  assert.equal(world.wave, 2);
  world.startSolo({});
  assert.equal(world.minions.length, 0);
  assert.equal(world.wave, 0);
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
  const enemy = world.minions[3];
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
    damageStructure(host, tower, 1, me.id);
    relay('siege');
    assert.equal(host.banner, null);
    assert.equal(ally.banner, null);
    assert.match(enemy.banner.text, /守护塔正遭攻击/);
    damageStructure(host, tower, 1, me.id);
    assert.ok(!host.drainEvents().netEvents.some(e => e.fx === 'siege'));
    damageStructure(host, tower, 50000, me.id);
    relay('breach');
    assert.match(host.banner.text, /我方破塔 · 敌方/);
    assert.equal(ally.banner.text, host.banner.text);
    assert.match(enemy.banner.text, /敌方破塔 · 我方/);
    assert.equal(enemy.banner.color, teamPalette(team, 1 - team).light);
    assert.equal(ally.banner.color, teamPalette(team, team).light);
    assert.ok(!getTeamTurret(enemy, 1 - team).destroyed, 'cues never write to the authoritative health snapshot');
    damageStructure(host, getTeamBase(host, team), 4, host.getHumanMech(1).id);
    relay('siege');
    assert.match(ally.banner.text, /灵玉告急/);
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
    }
  }
});

test('a tower locks a guest in either world corner, fires once and shows the same shot to both teams', () => {
  for (const team of [0, 1]) {
    const players = [{ id: 0, heroIdx: 4, team: 1 - team }, { id: 7, heroIdx: 6, team }];
    const host = new SimulationWorld();
    host.startMultiplayer({ players, localPlayerId: 0 });
    const tower = getTeamTurret(host, 1 - team);
    const target = host.getHumanMech(7);
    Object.assign(target, { x: tower.x + 125, y: tower.y, spawnProtectTimer: 0 });
    tower.atkCd = 0;
    stepStructuresAndNeutrals(host, .05);
    const index = host.structures.indexOf(tower);
    assert.equal(tower.lockedTargetId, target.id);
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
