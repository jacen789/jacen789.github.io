import test from 'node:test';
import assert from 'node:assert/strict';

import { SimulationWorld } from '../js/engine/world.js';
import { handleSnakeDeath } from '../js/engine/combat.js';
import { stepBarrageArrows, stepSniperBeams } from '../js/engine/projectiles.js';
import { MultiplayerController } from '../js/net/multiplayer.js';
import { processNetEvents } from '../js/net/events.js';
import { handleNetMessage } from '../js/net/messages.js';
import { GuestSyncState, encodeWorldSnapshot } from '../js/net/sync.js';
import { HudView } from '../js/ui/hud.js';
import { InputController } from '../js/ui/input.js';
import { CameraApp } from '../../../camera-pwa/js/camera-app.js';

function createFakeEl() {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  return {
    dataset: {},
    style: { setProperty: () => {} },
    textContent: '',
    innerHTML: '',
    hidden: false,
    disabled: false,
    children: [],
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) ?? null,
    addEventListener: (t, fn) => {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const list = listeners.get(t);
      if (list) listeners.set(t, list.filter((x) => x !== fn));
    },
    dispatch: (t, ev) => {
      for (const fn of listeners.get(t) || []) fn(ev);
    },
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1600, bottom: 900, width: 1600, height: 900 }),
  };
}

test('solo winning kill awards killer combo/feed and skips victim respawn when match ends', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false, winKills: 20 });
  const local = world.getLocalSnake();
  const redBot = world.snakes.find((s) => s.team === 1 && s.kind === 'bot');
  world.snakes = [local, redBot];
  world.pendingSpawns = [];
  world.teamKills = [19, 19];
  world.drainEvents();

  handleSnakeDeath(world, redBot, local.id, '被击杀');
  assert.equal(world.state, 'gameover');
  assert.equal(world.gameoverVictory, true);
  assert.equal(world.comboCount, 1);
  assert.equal(world.maxCombo, 1);
  assert.equal(world.pendingSpawns.length, 0);
  const evA = world.drainEvents();
  assert.equal(evA.killFeedEvents.length, 1);

  const world2 = new SimulationWorld();
  world2.startSolo({ heroIdx: 4, team: 0, aiEnabled: false, winKills: 20 });
  const local2 = world2.getLocalSnake();
  const bot2 = world2.snakes.find((s) => s.team === 1 && s.kind === 'bot');
  local2.x = 123;
  local2.y = 456;
  world2.snakes = [local2, bot2];
  world2.pendingSpawns = [];
  world2.teamKills = [19, 19];
  world2.firstBloodDone = true;
  world2.drainEvents();

  handleSnakeDeath(world2, local2, bot2.id, '被击杀');
  assert.equal(world2.state, 'gameover');
  assert.equal(world2.gameoverVictory, false);
  assert.equal(local2.x, 123);
  assert.equal(local2.y, 456);
  assert.equal(world2.banner, null);
  const evB = world2.drainEvents();
  assert.equal(evB.soundEvents.filter((s) => s.type === 'gameover').length, 1);
});

test('stepBarrageArrows and stepSniperBeams halt immediately after a match-ending kill', () => {
  const w1 = new SimulationWorld();
  w1.startSolo({ heroIdx: 1, team: 0, aiEnabled: false, winKills: 20 });
  const local1 = w1.getLocalSnake();
  const bots1 = w1.snakes.filter((s) => s.team === 1 && s.kind === 'bot').slice(0, 2);
  w1.snakes = [local1, ...bots1];
  w1.pendingSpawns = [];
  w1.teamKills = [19, 0];
  bots1[0].x = local1.x + 80;
  bots1[0].y = local1.y;
  bots1[0].hp = 5;
  bots1[0].shieldTimer = 0;
  bots1[0].spawnProtectTimer = 0;
  bots1[1].x = local1.x + 180;
  bots1[1].y = local1.y;
  bots1[1].hp = 50;
  bots1[1].shieldTimer = 0;
  bots1[1].spawnProtectTimer = 0;

  w1.barrageArrows = [{
    x: local1.x + 20,
    y: local1.y,
    dirX: 1,
    dirY: 0,
    angle: 0,
    dist: 0,
    maxRange: 500,
    speed: 900,
    radius: 14,
    dmg: 30,
    pierce: true,
    owner: local1.id,
    ownerTeam: 0,
    style: 'javelin',
  }];
  stepBarrageArrows(w1, 0.25);
  assert.equal(w1.state, 'gameover');
  assert.equal(bots1[1].hp, 50);

  const w2 = new SimulationWorld();
  w2.startSolo({ heroIdx: 1, team: 0, aiEnabled: false, winKills: 20 });
  const local2 = w2.getLocalSnake();
  const bots2 = w2.snakes.filter((s) => s.team === 1 && s.kind === 'bot').slice(0, 2);
  w2.snakes = [local2, ...bots2];
  w2.pendingSpawns = [];
  w2.teamKills = [19, 0];
  bots2[0].x = local2.x + 100;
  bots2[0].y = local2.y;
  bots2[0].hp = 5;
  bots2[0].shieldTimer = 0;
  bots2[0].spawnProtectTimer = 0;
  bots2[1].x = local2.x + 220;
  bots2[1].y = local2.y;
  bots2[1].hp = 50;
  bots2[1].shieldTimer = 0;
  bots2[1].spawnProtectTimer = 0;

  w2.sniperBeams = [{
    x1: local2.x,
    y1: local2.y,
    x2: local2.x + 400,
    y2: local2.y,
    angle: 0,
    range: 500,
    width: 18,
    windup: 0.01,
    life: 0.2,
    fired: false,
    owner: local2.id,
    ownerIdx: 0,
    ownerTeam: 0,
  }];
  stepSniperBeams(w2, 0.05);
  assert.equal(w2.state, 'gameover');
  assert.equal(bots2[1].hp, 50);
});

test('convertRemoteHumanToBot registers bot slot in activeBotSpecs', () => {
  const world = new SimulationWorld();
  world.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 0,
  });
  const before = world.activeBotSpecs.length;
  assert.equal(world.convertRemoteHumanToBot(1), true);
  assert.equal(world.activeBotSpecs.length, before + 1);
});

test('processNetEvents uses custom roomRules.winKills and normalized killFeed shape for botKill', () => {
  const world = new SimulationWorld();
  world.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 1,
    winKills: 15,
  });
  world.teamKills = [2, 7];
  const ctrl = new MultiplayerController({ world, bindDom: false });
  ctrl.roomRules = { winKills: 15, allowAI: true };
  ctrl.localId = 1;
  ctrl.players = [
    { id: 0, name: 'Host', color: 4, team: 0 },
    { id: 1, name: 'Guest', color: 1, team: 1 },
  ];

  processNetEvents(ctrl, [
    { id: 1, k: 'kill', killer: 1, victim: 'opp', x: 500, y: 500, combo: 2 },
    { id: 2, k: 'fx', fx: 'botKill', who: -1, x: 400, y: 400, c: (1 << 4) | 2 },
  ]);

  const killPopup = world.popups.find((p) => p.text.includes('击杀对手'));
  assert.ok(killPopup?.text.includes('(7/15)'), `expected (7/15), got ${killPopup?.text}`);
  assert.equal(ctrl.killFeed.length, 2);
  assert.equal(ctrl.killFeed[1].id, 2);
  assert.equal(typeof ctrl.killFeed[1].msg, 'string');
  assert.equal(Number.isFinite(ctrl.killFeed[1].time), true);
});

test('GuestSyncState snaps camera on >350px respawn/portal jump even with finite localAimAngle', () => {
  const hostWorld = new SimulationWorld();
  hostWorld.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 0,
  });

  const guestWorld = new SimulationWorld();
  guestWorld.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 1,
  });
  const sync = new GuestSyncState();
  const hostGuestSnake = hostWorld.getHumanSnake(1);
  hostGuestSnake.x = 500;
  hostGuestSnake.y = 500;
  const snap1 = encodeWorldSnapshot(hostWorld, { includeSlow: true }, 1);
  sync.applyWorldToSimulation(guestWorld, snap1, { localId: 1, localAimAngle: 0.25, localMoveThrottle: 1 });

  guestWorld.camX = 500;
  guestWorld.camY = 500;
  hostGuestSnake.x = 2400;
  hostGuestSnake.y = 1800;
  hostGuestSnake.angle = 1.1;
  const snap2 = encodeWorldSnapshot(hostWorld, { includeSlow: false }, 1);
  const me = sync.applyWorldToSimulation(guestWorld, snap2, { localId: 1, localAimAngle: 0.25, localMoveThrottle: 0 });
  assert.ok(Math.abs(me.targetAngle - 1.1) < 0.01);
  assert.ok(guestWorld.camX > 1500);
});

test('MultiplayerController swap/stall/allowAI/guest-AI-attack behaviors behave properly', () => {
  const world = new SimulationWorld();
  world.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 0,
  });
  const ctrl = new MultiplayerController({ world, bindDom: false });
  ctrl.active = true;
  ctrl.connected = true;
  ctrl.host = true;
  ctrl.localId = 0;
  ctrl.players = [
    { id: 0, name: 'Host', color: 4, team: 0, ready: false, isHost: true },
    { id: 1, name: 'Guest', color: 1, team: 1, ready: false, isHost: false },
  ];
  ctrl.roomRules = { winKills: 20, allowAI: false };
  ctrl.match = {
    round: 1,
    tick: 10,
    simTime: 5000,
    inputEpoch: 0,
    phase: 'playing',
    countdown: 0,
    paused: false,
    events: [],
    eventSeq: 0,
    isTeamWin: true,
    winnerTeam: 1,
    winner: 1,
    reason: '红队获胜',
    summary: {
      duration: 5000,
      mvpId: 1,
      svpId: 0,
      players: [
        { id: 0, name: 'Host', color: 4, team: 0, kills: 1, deaths: 2, assists: 0, maxLen: 8, maxCombo: 1, pvpKills: 0, botKills: 1 },
        { id: 1, name: 'Guest', color: 1, team: 1, kills: 5, deaths: 0, assists: 1, maxLen: 15, maxCombo: 3, pvpKills: 2, botKills: 3 },
      ],
    },
  };

  // Host enforces allowAI: false on incoming guest input
  handleNetMessage(ctrl, {
    type: 'input',
    _fromId: 1,
    round: 1,
    epoch: 0,
    angle: 0.4,
    move: 1,
    boost: false,
    phase: 0,
    aiAuto: true,
  });
  assert.equal(world.getHumanSnake(1).aiAuto, false);

  // _applyHostSwap keeps winnerTeam (winner === 1) when isTeamWin, and swaps mvpId/svpId
  ctrl.match.phase = 'over';
  ctrl._applyHostSwap(false);
  assert.equal(ctrl.match.winner, 1);
  assert.equal(ctrl.match.winnerTeam, 1);
  assert.equal(ctrl.match.summary.mvpId, 0);
  assert.equal(ctrl.match.summary.svpId, 1);

  // syncState clears _stallPaused on resume
  ctrl._stallPaused = true;
  ctrl.match.phase = 'playing';
  ctrl.match.paused = false;
  ctrl.syncState();
  assert.equal(ctrl._stallPaused, false);

  // Guest AI triggers basic attack when allowAI is true and plan.attack is true
  const guestCtrl = new MultiplayerController({
    world,
    bindDom: false,
    isAIEnabled: () => true,
  });
  guestCtrl.active = true;
  guestCtrl.connected = true;
  guestCtrl.host = false;
  guestCtrl.localId = 1;
  world.localSnakeId = 'remote_1';
  guestCtrl.roomRules = { winKills: 20, allowAI: true };
  guestCtrl.match = { round: 1, tick: 1, simTime: 100, inputEpoch: 0, phase: 'playing', countdown: 0, paused: false, events: [] };
  guestCtrl.sync.interpolatedWorld = () => null;
  world.ai.decideForSnake = () => ({ angle: 0.2, attack: true, skill1: false, skill2: false, phase: false });
  let attacked = 0;
  guestCtrl.triggerBasicAttack = () => { attacked++; };
  guestCtrl.update(0.016, 60);
  assert.equal(attacked, 1);
});

test('HudView renders team-accurate orbs for Red Team and updates .lb-goal-hint', () => {
  const byId = new Map();
  const bySel = new Map();
  const makeTrackedEl = () => createFakeEl();
  for (const id of [
    'overlay-gameover', 'gameover-reason', 'go-score', 'go-slays', 'go-length',
    'go-chain', 'go-mvp-table', 'go-team-summary', 'go-new-best', 'arena-leaderboard', 'lb-body',
  ]) {
    byId.set(id, makeTrackedEl());
  }
  const lbGoalHint = makeTrackedEl();
  bySel.set('.lb-goal-hint', lbGoalHint);

  const fakeDoc = {
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => bySel.get(sel) || null,
  };
  const hud = new HudView(fakeDoc);
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 1, aiEnabled: false, winKills: 15 });
  hud.syncHUD(world, { multiplayerActive: false, bestKills: 0 });
  assert.equal(lbGoalHint.textContent, '先达 15 杀获胜');

  world.state = 'gameover';
  world.gameoverVictory = true;
  hud.showGameOver(world, 0, false);
  const mvpHtml = byId.get('go-mvp-table').innerHTML;
  assert.ok(mvpHtml.includes('🔴 '), 'expected Red team entries to render 🔴');
  assert.ok(mvpHtml.includes('🔵 '), 'expected Blue team entries to render 🔵');
});

test('InputController _bindAimSkillPad handles touch PointerEvent when activeTouchId is null', () => {
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevWin = hadWindow ? Object.getOwnPropertyDescriptor(globalThis, 'window') : null;
  const prevDoc = hadDocument ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;

  const winEl = createFakeEl();
  winEl.ontouchstart = null;
  globalThis.window = winEl;
  globalThis.document = createFakeEl();

  const btn = createFakeEl();
  let firedSlot = -1;
  let ctrl = null;
  try {
    ctrl = new InputController({
      skillButtons: [btn],
      getState: () => 'playing',
      onSkill: (slot) => { firedSlot = slot; },
    });
    btn.dispatch('pointerdown', {
      pointerType: 'touch',
      pointerId: 5,
      clientX: 50,
      clientY: 50,
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    btn.dispatch('pointerup', {
      pointerType: 'touch',
      pointerId: 5,
    });
    assert.equal(firedSlot, 0);
  } finally {
    ctrl?.destroy();
    if (hadWindow && prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete globalThis.window;
    if (hadDocument && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
  }
});

test('CameraApp guards 0x0 takePhoto, leaked getUserMedia abort, and awaits video.play()', async () => {
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const hadNav = Object.prototype.hasOwnProperty.call(globalThis, 'navigator');
  const prevDoc = hadDoc ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;
  const prevNav = hadNav ? Object.getOwnPropertyDescriptor(globalThis, 'navigator') : null;

  const videoEl = createFakeEl();
  videoEl.videoWidth = 0;
  videoEl.videoHeight = 0;
  let playCalls = 0;
  videoEl.play = async () => { playCalls++; };
  const mainBtn = createFakeEl();
  const mirrorBtn = createFakeEl();
  let canvasCreated = 0;

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById: (id) => (id === 'video' ? videoEl : id === 'main-btn' ? mainBtn : id === 'mirror-btn' ? mirrorBtn : null),
      createElement: () => { canvasCreated++; return createFakeEl(); },
    },
  });

  let stoppedCount = 0;
  let resolveStream;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: () => new Promise((res) => { resolveStream = res; }),
      },
    },
  });

  try {
    const app = new CameraApp();
    app.isRunning = true;
    await app.takePhoto();
    assert.equal(canvasCreated, 0, '0x0 videoWidth should skip canvas creation');

    app.stopCamera();
    const startProm = app.startCamera();
    assert.equal(app.isStarting, true);
    app.stopCamera();
    resolveStream({ getTracks: () => [{ stop: () => { stoppedCount++; } }] });
    await startProm;
    assert.equal(stoppedCount, 1, 'aborted stream tracks should be stopped cleanly');
    assert.equal(app.isRunning, false);

    // Normal start resolves onloadedmetadata via awaited video.play()
    const startProm2 = app.startCamera();
    resolveStream({ getTracks: () => [{ stop: () => { stoppedCount++; } }] });
    await startProm2;
    await videoEl.onloadedmetadata();
    assert.equal(playCalls, 1);
    assert.equal(app.isRunning, true);
    assert.equal(mirrorBtn.disabled, false);
    assert.equal(mainBtn.textContent, '拍照');
  } finally {
    if (hadDoc && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
    if (hadNav && prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
    else delete globalThis.navigator;
  }
});
