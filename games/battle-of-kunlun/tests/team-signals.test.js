import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_W, WORLD_H } from '../js/core/constants.js';
import { bindSignalFlag } from '../js/ui/signals.js';
import { acceptSignal, signalFor } from '../js/engine/team-signals.js';
import { SimulationWorld } from '../js/engine/world.js';
import { handleNetMessage } from '../js/net/messages.js';
import { receiveSignal, requestSignal } from '../js/net/team-signals.js';
import { observedField } from '../js/render/scouting.js';
import { sceneForTeam } from '../js/render/team-view.js';

const marker = { kind: 'rally', x: 1660, y: 1860 };

function lane() {
  const world = new SimulationWorld();
  const me = world.startSolo({ team: 0, heroIdx: 6, rosterSeed: 12, assist: true, waitForInput: true });
  world.simTime = 54;
  world.mechs = world.mechs.filter(m => m.team === 0);
  const mates = world.mechs.slice(1);
  Object.assign(world, { structures: [], obstacles: [], neutrals: [], minions: [] });
  for (const [i, m] of world.mechs.entries()) Object.assign(m, { x: 1310 - i * 50, y: 1930, spawnProtectTimer: 0 });
  return { world, me, mates, plan: m => world.ai.decideForMech(world, m).target };
}

test('gather calls the two closest healthy teammates without dragging back a healer or exposing a hidden point', () => {
  const { world, me, mates, plan } = lane();
  mates[0].hp = mates[0].maxHp * .17;
  mates[1].returningToSpring = true;
  mates[1].hp = mates[1].maxHp * .43;
  world.hasSight = () => false;
  assert.ok(acceptSignal(world, me, marker));
  assert.equal(world.awaitingPilot, false);
  assert.deepEqual(mates.map(m => plan(m).kind), ['fountain', 'fountain', 'rally', 'rally']);
  assert.equal(observedField(world, 0).minimapPings.length, 1);
  world.hasSight = () => true;
  assert.equal(observedField(world, 1).minimapPings.length, 0);
  assert.equal(world.soundEvents.filter(e => e.type === 'signal_rally').length, 1);
  assert.ok(!acceptSignal(world, me, marker));
  world.simTime += 6;
  assert.equal(signalFor(world, mates[2]), null);
  assert.notEqual(plan(mates[2]).kind, 'rally');
  mates[1].hp = mates[1].maxHp * .73;
  assert.notEqual(plan(mates[1]).kind, 'fountain');
  assert.ok(acceptSignal(world, me, { ...marker, kind: 'retreat' }));
  assert.equal(plan(mates[1]).kind, 'withdraw');
  assert.equal(plan(mates[2]).kind, 'withdraw');
  assert.equal(plan(mates[0]).kind, 'fountain');
});

test('a signal points at a place, then only a visible monster can become an attack target', () => {
  const { world, me, mates, plan } = lane();
  const boss = { ...marker, kind: 'tyrant', homeX: marker.x, homeY: marker.y, name: '烛龙',
    alive: true, isBoss: true, r: 40, hp: 900, maxHp: 900 };
  world.neutrals.push(boss);
  world.hasSight = () => false;
  assert.ok(acceptSignal(world, me, { ...marker, kind: 'attack' }));
  assert.equal(world.teamSignals[0].units.length, 2);
  assert.equal(plan(mates[0]).campObj, undefined);
  assert.equal(plan(mates[0]).kind, 'rally');
  world.hasSight = () => true;
  assert.equal(plan(mates[0]).campObj, boss);
  assert.equal(plan(mates[1]).campObj, boss);
  assert.equal(signalFor(world, mates[2]), null);
  world.neutrals = [];
  const gun = { ...marker, kind: 'turret', team: 1, r: 46, lane: 'mid', attackRange: 330, hp: 2000, maxHp: 2000 };
  world.structures = [gun];
  const goal = plan(mates[0]);
  assert.equal(goal.kind, 'rally');
  assert.ok(Math.hypot(goal.x - gun.x, goal.y - gun.y) > gun.attackRange);
});

function lobby(localId) {
  const world = new SimulationWorld();
  const players = [
    { id: 0, team: 0, heroIdx: 3 }, { id: 1, team: 1, heroIdx: 4 },
    { id: 2, team: 1, heroIdx: 2 }, { id: 3, team: 0, heroIdx: 9 },
  ];
  world.startMultiplayer({ localPlayerId: localId, players, rosterSeed: 12 });
  world.simTime = 90;
  const sent = [];
  const transport = {
    clients: new Map(players.slice(1).map(p => [p.id, { id: p.id }])),
    sendOnChannel(c, p, urgent) { sent.push({ id: c.id, p, urgent }); },
    send(p) { sent.push({ id: 0, p }); },
  };
  return { connected: true, host: localId === 0, localId, world, sent, transport,
    round: 4, match: { phase: 'playing', simTime: 90000, inputEpoch: 6 } };
}

test('a guest gets one private echo at the rotated marker and no rival gets the marker or sound', () => {
  const host = lobby(0), guest = lobby(1), ally = lobby(2), rival = lobby(3);
  assert.ok(requestSignal(guest, marker));
  assert.equal(guest.world.minimapPings.length, 0);
  const msg = { ...guest.sent[0].p, _fromId: 1, from: 3, team: 0, message: 'ignored' };
  for (const patch of [{ x: -1 }, { y: WORLD_H + 1 }, { x: NaN }, { kind: '__proto__' },
    { _fromId: 8 }, { _fromId: undefined }, { epoch: 35 }, { round: 0 }, { at: 90001 }, { at: 1 }]) {
    handleNetMessage(host, { ...msg, ...patch });
  }
  assert.equal(host.sent.length, 0);
  handleNetMessage(host, msg);
  handleNetMessage(host, msg);
  assert.deepEqual(host.sent.map(s => s.id), [1, 2]);
  const packet = host.sent[0].p;
  assert.equal(packet.from, 1);
  assert.equal(packet.message, undefined);
  assert.equal(host.world.minimapPings.length, 0);
  assert.equal(host.world.soundEvents.some(e => e.type === 'signal_rally'), false);
  for (const local of [guest, ally]) {
    assert.ok(receiveSignal(local, packet));
    assert.equal(receiveSignal(local, packet), false);
    const view = sceneForTeam(observedField(local.world, 1), 1);
    assert.equal(view.minimapPings.length, 1);
    const [ping] = view.minimapPings;
    assert.deepEqual([ping.x, ping.y, ping.signal], [WORLD_W - marker.x, WORLD_H - marker.y, '集']);
  }
  assert.equal(receiveSignal(rival, packet), false);
  assert.ok(requestSignal(host, { ...marker, kind: 'retreat' }));
  assert.equal(host.sent[2].id, 3);
  assert.equal(host.world.minimapPings[0].signal, '撤');
  host.world.startSolo({ heroIdx: 1 });
  assert.deepEqual(host.world.teamSignals, [null, null]);
});

test('a fallen teammate can call from the minimap during the countdown without bypassing cooldowns', () => {
  const guest = lobby(1);
  const caller = guest.world.getLocalMech();
  Object.assign(caller, { dead: true, respawnTimer: 8 });
  guest.world.setCameraPeek({ active: true, ...marker });
  const { x, y } = guest.world._camPeek;
  assert.ok(requestSignal(guest, { kind: 'attack', x, y }));
  assert.equal(guest.sent.length, 1);
  assert.deepEqual([guest.sent[0].p.x, guest.sent[0].p.y], [marker.x, marker.y]);
  assert.equal(requestSignal(guest, marker), false);
  assert.equal(caller.respawnTimer, 8);
});

test('a flag tap, three drag sectors and cancelled or interrupted gestures never double-send', () => {
  const listeners = {};
  const app = { _listen(node, event, fn) { listeners[event] = fn; }, input: { _resetters: [] } };
  const flag = { dataset: {} };
  const sent = [];
  bindSignalFlag(app, flag, kind => sent.push(kind));
  const start = { clientX: 120, clientY: 78, pointerId: 1, button: 0, preventDefault() {} };
  for (const [x, y, action] of [[0, 0], [-36, -32], [-54, 0], [-40, 40], [-44, 0, 'return'],
    [-136, 20], [-42, 10, 'pointercancel'], [-33, 0, 'lostpointercapture'], [-18, 30, 'pause']]) {
    listeners.pointerdown(start);
    const end = { ...start, clientX: start.clientX + x, clientY: start.clientY + y };
    listeners.pointermove(end);
    listeners.pointerup({ ...start, pointerId: 2 });
    if (action === 'pause') app.input._resetters[0]();
    else if (listeners[action]) listeners[action](end);
    listeners.pointerup(action === 'return' ? start : end);
    listeners.click({ detail: 1 });
    assert.equal(flag.dataset.pick, undefined);
  }
  assert.deepEqual(sent, ['rally', 'attack', 'rally', 'retreat']);
});
