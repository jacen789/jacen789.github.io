import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationWorld } from '../js/engine/world.js';
import { damageFieldTarget, stepStructuresAndNeutrals, getTeamTurret } from '../js/engine/objectives.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { MAX_MINIONS, WAVE_SECONDS } from '../js/engine/minions.js';
import { encodeStateBin, decodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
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
