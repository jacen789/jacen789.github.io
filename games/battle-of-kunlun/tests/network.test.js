import test from 'node:test';
import assert from 'node:assert/strict';

import { parseRoomCode } from '../js/core/math.js';
import {
  decodeInputBin,
  decodePingBin,
  decodeStateBin,
  encodeInputBin,
  encodePingBin,
  encodeStateBin,
} from '../js/net/codec.js';
import {
  GuestSyncState,
  encodeWorldSnapshot,
  prepareBroadcastContext,
} from '../js/net/sync.js';
import { SimulationWorld } from '../js/engine/world.js';
import { buildRoomInviteUrl } from '../js/net/multiplayer.js';

test('binary input codec preserves 17B/19B size and 4-bit quantized move throttle', () => {
  const noAimBuf = encodeInputBin({
    round: 3,
    epoch: 7,
    angle: 1.25,
    move: 0,
    boost: false,
    aiAuto: false,
    attack: false,
    phase: 2,
    s1: 1,
    s2: 4,
    rec: 5,
  });
  assert.equal(noAimBuf.byteLength, 17);
  const decodedZero = decodeInputBin(noAimBuf);
  assert.equal(decodedZero.move, 0);
  assert.equal(decodedZero.round, 3);
  assert.equal(decodedZero.epoch, 7);

  const halfBuf = encodeInputBin({
    round: 1,
    epoch: 1,
    angle: -0.8,
    move: 0.533,
    boost: false,
    aiAuto: true,
    attack: true,
    phase: 9,
    s1: 2,
    s2: 3,
    rec: 1,
    aim: 0.45,
  });
  assert.equal(halfBuf.byteLength, 19);
  const decodedHalf = decodeInputBin(halfBuf);
  assert.ok(Math.abs(decodedHalf.move - 8 / 15) < 1e-6);
  assert.equal(decodedHalf.attack, true);
  assert.equal(decodedHalf.aiAuto, true);
  assert.ok(Math.abs(decodedHalf.aim - 0.45) < 0.002);
});

test('binary ping/pong and world snapshot codecs round-trip cleanly', () => {
  const pingBuf = encodePingBin('ping', 123456.75);
  assert.equal(pingBuf.byteLength, 9);
  assert.deepEqual(decodePingBin(pingBuf), { type: 'ping', time: 123456.75 });

  const pongBuf = encodePingBin('pong', 987654.25);
  assert.deepEqual(decodePingBin(pongBuf), { type: 'pong', time: 987654.25 });

  const world = new SimulationWorld();
  world.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 0,
    winKills: 20,
  });
  const ctx = prepareBroadcastContext(world, { round: 1, includeSlow: true, slowSeq: 1 });
  const snap = encodeWorldSnapshot(world, { playerId: 1, includeSlow: true, slowSeq: 1, context: ctx });
  const bin = encodeStateBin(
    {
      meta: { round: 1, tick: 12, simTime: 400, paused: false, inputEpoch: 0, blueKills: 0, redKills: 0, winKills: 20 },
      wins: [0, 0],
      world: snap,
    },
    { includeSlow: true, slowSeq: 1 }
  );
  const decoded = decodeStateBin(bin);
  assert.ok(decoded?.meta && decoded?.world?.h);
  assert.equal(decoded.meta.round, 1);
  assert.equal(decoded.meta.tick, 12);
});

test('GuestSyncState preserves localMoveThrottle and respects stationary guest prediction', () => {
  const hostWorld = new SimulationWorld();
  hostWorld.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 0,
  });
  const snap = encodeWorldSnapshot(hostWorld, { playerId: 1, includeSlow: true, slowSeq: 1 });

  const guestWorld = new SimulationWorld();
  guestWorld.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 1,
  });
  const sync = new GuestSyncState();
  const me = sync.applyWorldToSimulation(guestWorld, snap, {
    localId: 1,
    localAimAngle: 0.7,
    localMoveThrottle: 0,
  });
  assert.equal(me.moveThrottle, 0);
  const startX = me.x;
  const startY = me.y;
  sync.stepGuestPrediction(guestWorld, 0.05, startX, startY, me.angle, 30);
  assert.equal(me.lastSpeed, 0);
  assert.equal(me.x, startX);
  assert.equal(me.y, startY);
});

test('parseRoomCode normalizes current and historical peer names and URL room invites', () => {
  assert.equal(parseRoomCode('battle-of-kunlun-8888'), '8888');
  assert.equal(parseRoomCode('starcore-8888'), '8888');
  assert.equal(parseRoomCode('https://jacen789.github.io/games/battle-of-kunlun/#room=hero99'), 'HERO99');
  assert.equal(parseRoomCode('  666  '), '666');
});

test('buildRoomInviteUrl preserves web URLs and falls back to public HTTPS invite URL in Capacitor native shell', () => {
  assert.equal(
    buildRoomInviteUrl('AB12', '92', { href: 'https://jacen789.github.io/games/battle-of-kunlun/' }, null),
    'https://jacen789.github.io/games/battle-of-kunlun/?v=92#room=AB12'
  );
  assert.equal(
    buildRoomInviteUrl('AB12', '92', { href: 'http://localhost:8765/games/battle-of-kunlun/' }, null),
    'http://localhost:8765/games/battle-of-kunlun/?v=92#room=AB12'
  );
  assert.equal(
    buildRoomInviteUrl(
      'AB12',
      '92',
      { href: 'https://localhost/' },
      { Capacitor: { isNativePlatform: () => true } }
    ),
    'https://jacen789.github.io/games/battle-of-kunlun/?v=92#room=AB12'
  );
  assert.equal(
    buildRoomInviteUrl('AB12', '92', { href: 'capacitor://localhost/' }, null),
    'https://jacen789.github.io/games/battle-of-kunlun/?v=92#room=AB12'
  );
});

test('the guest defends the right crystal on damage and resumes the attack after the last hit', () => {
  const host = new SimulationWorld();
  const guest = new SimulationWorld();
  const players = [
    { id: 0, name: 'Host', heroIdx: 6, team: 0 },
    { id: 1, name: 'Guest', heroIdx: 2, team: 1 },
  ];
  host.startMultiplayer({ players, localPlayerId: 0 });
  guest.startMultiplayer({ players, localPlayerId: 1 });
  const sync = new GuestSyncState();
  const home = guest.structures.find(s => s.kind === 'base' && s.team === 1);
  const source = host.structures.find(s => s.kind === 'base' && s.team === 1);
  source.hp -= 60;
  const frame = encodeWorldSnapshot(host, { playerId: 1 });
  const step = () => sync.applyWorldToSimulation(guest, frame, { localId: 1, dt: .2 });
  step();
  assert.ok(home.underAttackCd > 0);
  for (let i = 0; i < 11; i++) step();
  assert.equal(home.underAttackCd, 0);
  assert.equal(home.hp, source.hp);
});
