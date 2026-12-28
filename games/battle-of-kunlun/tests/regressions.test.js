import test from 'node:test';
import assert from 'node:assert/strict';

import { WORLD_W, WORLD_H } from '../js/core/constants.js';
import { SimulationWorld } from '../js/engine/world.js';
import { handleMechDeath } from '../js/engine/combat.js';
import { stepBarrageArrows, stepSwoops } from '../js/engine/projectiles.js';
import { MultiplayerController } from '../js/net/multiplayer.js';
import { processNetEvents } from '../js/net/events.js';
import { handleNetMessage } from '../js/net/messages.js';
import { GuestSyncState, encodeWorldSnapshot } from '../js/net/sync.js';
import { HudView } from '../js/ui/hud.js';
import { InputController } from '../js/ui/input.js';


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

test('Base Crystal destruction ends match cleanly while hero kills start Fountain respawn countdown', async () => {
  const { damageStructure, getTeamBase, getTeamTurret } = await import('../js/engine/objectives.js');

  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalMech();
  const redBot = world.mechs.find((s) => s.team === 1 && s.kind === 'bot');
  world.mechs = [local, redBot];
  world.pendingSpawns = [];
  world.drainEvents();

  handleMechDeath(world, redBot, local.id, '被击杀');
  assert.equal(world.state, 'playing');
  assert.equal(redBot.dead, true);
  assert.ok(redBot.respawnTimer >= 4.0);
  assert.equal(world.comboCount, 1);
  assert.equal(world.maxCombo, 1);
  assert.equal(world.pendingSpawns.length, 0);
  const evA = world.drainEvents();
  assert.equal(evA.killFeedEvents.length, 1);

  const redTurret = getTeamTurret(world, 1);
  const redBase = getTeamBase(world, 1);
  Object.assign(local, { x: redTurret.x - 150, y: redTurret.y + 150 });
  const redTurretWave = { alive: true, x: local.x, y: local.y, team: local.team };
  world.minions.push(redTurretWave);
  assert.ok(damageStructure(world, redTurret, 5000, local.id).destroyed);
  damageStructure(world, redBase, 50000, local.id);
  assert.equal(world.state, 'playing', 'an intact inner tower still protects the jade');
  for (const role of ['inner', 'high']) {
    const target = getTeamTurret(world, 1);
    assert.equal(target.role, role);
    Object.assign(local, { x: target.x - 135, y: target.y + 135 });
    Object.assign(redTurretWave, { x: local.x, y: local.y });
    assert.ok(damageStructure(world, target, 5000, local.id).destroyed);
  }
  damageStructure(world, redBase, 5000, local.id);
  assert.equal(world.state, 'gameover');
  assert.equal(world.gameoverVictory, true);
  assert.equal(world.winnerTeam, 0);

  const world2 = new SimulationWorld();
  world2.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local2 = world2.getLocalMech();
  const bot2 = world2.mechs.find((s) => s.team === 1 && s.kind === 'bot');
  world2.mechs = [local2, bot2];
  world2.pendingSpawns = [];
  world2.drainEvents();

  const blueTurret = getTeamTurret(world2, 0);
  const blueBase = getTeamBase(world2, 0);
  Object.assign(bot2, { x: blueTurret.x + 150, y: blueTurret.y - 150 });
  const blueTurretWave = { alive: true, x: bot2.x, y: bot2.y, team: bot2.team };
  world2.minions.push(blueTurretWave);
  assert.ok(damageStructure(world2, blueTurret, 5000, bot2.id).destroyed);
  for (const role of ['inner', 'high']) {
    const target = getTeamTurret(world2, 0);
    assert.equal(target.role, role);
    Object.assign(bot2, { x: target.x + 135, y: target.y - 135 });
    Object.assign(blueTurretWave, { x: bot2.x, y: bot2.y });
    assert.ok(damageStructure(world2, target, 5000, bot2.id).destroyed);
  }
  damageStructure(world2, blueBase, 5000, bot2.id);
  assert.equal(world2.state, 'gameover');
  assert.equal(world2.gameoverVictory, false);
  assert.equal(world2.winnerTeam, 1);
  const evB = world2.drainEvents();
  assert.equal(evB.soundEvents.filter((s) => s.type === 'gameover').length, 1);
});

test('stepBarrageArrows and stepSwoops halt immediately after Base-destroying hit', async () => {
  const { getTeamBase } = await import('../js/engine/objectives.js');

  const w1 = new SimulationWorld();
  w1.startSolo({ heroIdx: 1, team: 0, aiEnabled: false });
  const local1 = w1.getLocalMech();
  const bots1 = w1.mechs.filter((s) => s.team === 1 && s.kind === 'bot').slice(0, 1);
  w1.mechs = [local1, ...bots1];
  w1.pendingSpawns = [];
  const redBase1 = getTeamBase(w1, 1);
  for (const s of w1.structures) if (s.team === 1 && s.lane === 'mid') Object.assign(s, { destroyed: true, hp: 0 });
  redBase1.hp = 5;
  bots1[0].x = 1200;
  bots1[0].y = 1400;
  bots1[0].hp = 50;
  bots1[0].shieldTimer = 0;
  bots1[0].spawnProtectTimer = 0;

  w1.barrageArrows = [
    {
      x: 1185,
      y: 1400,
      dirX: 1,
      dirY: 0,
      angle: 0,
      dist: 0,
      maxRange: 500,
      speed: 900,
      radius: 14,
      dmg: 30,
      pierce: true,
      wallPierce: true,
      owner: local1.id,
      ownerTeam: 0,
      style: 'javelin',
    },
    {
      x: redBase1.x - 10,
      y: redBase1.y,
      dirX: 1,
      dirY: 0,
      angle: 0,
      dist: 0,
      maxRange: 500,
      speed: 900,
      radius: 14,
      dmg: 30,
      pierce: false,
      wallPierce: true,
      owner: local1.id,
      ownerTeam: 0,
      style: 'javelin',
    },
  ];
  stepBarrageArrows(w1, 0.05);
  assert.equal(w1.state, 'gameover');
  assert.equal(redBase1.destroyed, true);
  assert.equal(bots1[0].hp, 50);

  const w2 = new SimulationWorld();
  w2.startSolo({ heroIdx: 1, team: 0, aiEnabled: false });
  const local2 = w2.getLocalMech();
  const bots2 = w2.mechs.filter((s) => s.team === 1 && s.kind === 'bot').slice(0, 1);
  w2.mechs = [local2, ...bots2];
  w2.pendingSpawns = [];
  const redBase2 = getTeamBase(w2, 1);
  for (const s of w2.structures) if (s.team === 1 && s.lane === 'mid') Object.assign(s, { destroyed: true, hp: 0 });
  local2.x = redBase2.x - 100;
  local2.y = redBase2.y;
  redBase2.hp = 5;
  bots2[0].x = 1260;
  bots2[0].y = 1400;
  bots2[0].hp = 50;
  bots2[0].shieldTimer = 0;
  bots2[0].spawnProtectTimer = 0;

  w2.swoops = [
    {
      x1: 1200,
      y1: 1400,
      x2: 1450,
      y2: 1400,
      angle: 0,
      range: 500,
      width: 18,
      windup: 0.01,
      life: 0.2,
      fired: false,
      manualAim: true,
      owner: local2.id,
      ownerIdx: 0,
      ownerTeam: 0,
    },
    {
      x1: local2.x,
      y1: local2.y,
      x2: redBase2.x + 80,
      y2: local2.y,
      angle: 0,
      range: 500,
      width: 18,
      windup: 0.01,
      life: 0.2,
      fired: false,
      manualAim: true,
      owner: local2.id,
      ownerIdx: 0,
      ownerTeam: 0,
    },
  ];
  stepSwoops(w2, 0.05);
  assert.equal(w2.state, 'gameover');
  assert.equal(redBase2.destroyed, true);
  assert.equal(bots2[0].hp, 50);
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

test('processNetEvents formats team-kill popup and normalized killFeed shape for botKill', () => {
  const world = new SimulationWorld();
  world.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 1,
  });
  world.teamKills = [2, 7];
  const ctrl = new MultiplayerController({ world, bindDom: false });
  ctrl.roomRules = { allowAI: true };
  ctrl.localId = 1;
  ctrl.players = [
    { id: 0, name: 'Host', color: 4, team: 0 },
    { id: 1, name: 'Guest', color: 1, team: 1 },
  ];

  processNetEvents(ctrl, [
    { id: 1, k: 'kill', killer: 1, victim: 'opp', x: 500, y: 500, combo: 2 },
    { id: 2, k: 'fx', fx: 'botKill', who: -1, x: 400, y: 400, c: { killerHeroIdx: 19, killerTeam: 1, victimHeroIdx: 18, victimTeam: 0 } },
  ]);

  const killPopup = world.popups.find((p) => p.text.includes('击杀对手'));
  assert.ok(killPopup?.text.includes('团队 7 击杀'), `expected 团队 7 击杀, got ${killPopup?.text}`);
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
  const hostGuestMech = hostWorld.getHumanMech(1);
  hostGuestMech.x = 500;
  hostGuestMech.y = 500;
  const snap1 = encodeWorldSnapshot(hostWorld, { includeSlow: true }, 1);
  sync.applyWorldToSimulation(guestWorld, snap1, { localId: 1, localAimAngle: 0.25, localMoveThrottle: 1 });

  guestWorld.camX = 500;
  guestWorld.camY = 500;
  hostGuestMech.x = 2400;
  hostGuestMech.y = 1800;
  hostGuestMech.angle = 1.1;
  const snap2 = encodeWorldSnapshot(hostWorld, { includeSlow: false }, 1);
  const me = sync.applyWorldToSimulation(guestWorld, snap2, { localId: 1, localAimAngle: 0.25, localMoveThrottle: 0 });
  assert.ok(Math.abs(me.targetAngle - 1.1) < 0.01);
  assert.ok(guestWorld.camX > 1500);
});

test('room authority, results and AI rules survive a device change and a stalled connection', () => {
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
  ctrl.roomRules = { allowAI: false };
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
    reason: '木禾被斩断',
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
  assert.equal(world.getHumanMech(1).aiAuto, false);

  // A desktop joining a touch host must not take its seat or leave the
  // invitation code attached to a peer that no longer accepts new players.
  const result = ctrl.match;
  ctrl.round = 0;
  ctrl.match = null;
  ctrl.lastAction = { mode: 'auto', code: 'A32' };
  handleNetMessage(ctrl, { type: 'device', score: 110, label: 'desktop', _fromId: 1 });
  assert.equal(ctrl.host, true);
  assert.equal(ctrl.localId, 0);
  assert.equal(ctrl.players[0].team, 0);
  ctrl.match = result;
  ctrl.match.phase = 'over';
  handleNetMessage(ctrl, { type: 'swap_host_req', _fromId: 1 });
  assert.equal(ctrl.host, true);
  assert.deepEqual(ctrl.players.map(p => p.id), [0, 1]);
  assert.equal(ctrl.match.winner, 1);
  assert.equal(ctrl.match.winnerTeam, 1);
  assert.equal(ctrl.match.summary.mvpId, 1);
  assert.equal(ctrl.match.summary.svpId, 0);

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
  world.localMechId = 'remote_1';
  guestCtrl.roomRules = { allowAI: true };
  guestCtrl.match = { round: 1, tick: 1, simTime: 100, inputEpoch: 0, phase: 'playing', countdown: 0, paused: false, events: [] };
  guestCtrl.sync.interpolatedWorld = () => null;
  world.ai.decideForMech = () => ({ angle: 0.2, attack: true, skill1: false, skill2: false, phase: false });
  let attacked = 0;
  guestCtrl.triggerBasicAttack = () => { attacked++; };
  guestCtrl.update(0.016, 60);
  assert.equal(attacked, 1);
});

test('HudView shows the second side in blue and updates the objective and crystal health', () => {
  const byId = new Map();
  const bySel = new Map();
  const makeTrackedEl = () => createFakeEl();
  for (const id of [
    'overlay-gameover', 'gameover-reason', 'go-score', 'go-slays', 'go-length',
    'go-chain', 'go-mvp-table', 'go-team-summary', 'go-new-best', 'arena-leaderboard', 'lb-body',
    'hud-blue-base-bar', 'hud-blue-base-fill', 'hud-blue-base-hp',
    'hud-red-base-bar', 'hud-red-base-fill', 'hud-red-base-hp',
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
  world.startSolo({ heroIdx: 4, team: 1, aiEnabled: false });
  hud.syncHUD(world, { multiplayerActive: false, bestKills: 0 });
  assert.equal(lbGoalHint.textContent, '斩断敌方木禾获胜');
  assert.ok(byId.get('hud-blue-base-hp').textContent.includes('1200'));
  assert.ok(byId.get('hud-red-base-hp').textContent.includes('1200'));

  world.state = 'gameover';
  world.gameoverVictory = true;
  hud.showGameOver(world, 0, false);
  const mvpHtml = byId.get('go-mvp-table').innerHTML;
  for (const label of ['助疗', '攻城', '经验', '级 · ']) assert.ok(mvpHtml.includes(label));
  assert.match(mvpHtml, /is-self[^🔵🔴]*🔵/u, 'the local player is always blue');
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

test('AI prioritizes an exposed enemy jade over minor jungle camps', async () => {
  const { getTeamBase } = await import('../js/engine/objectives.js');

  for (const team of [0, 1]) {
    const world = new SimulationWorld();
    world.startSolo({ heroIdx: 8, team, aiEnabled: true });
    const enemyTeam = 1 - team;
    for (const s of world.structures) {
      if (s.team === enemyTeam && s.kind === 'turret' && s.lane === 'mid') {
        s.destroyed = true;
        s.hp = 0;
      }
    }
    const enemyBase = getTeamBase(world, enemyTeam);
    enemyBase.hp = 420;
    for (const m of world.mechs) {
      if (m.team === enemyTeam) m.dead = true;
    }
    const attacker = world.mechs.find((m) => m.team === team);
    const buffCamp = world.neutrals.find((c) => c.alive && (c.kind === 'blue_buff' || c.kind === 'red_buff'));
    assert.ok(buffCamp, 'expected minor buff camp');
    attacker.x = WORLD_W / 2;
    attacker.y = WORLD_H / 2;
    attacker.hp = attacker.maxHp;
    attacker.skillCooldowns = [5, 5, 10];
    attacker.lane = 'mid';

    const plan = world.ai.decideForMech(world, attacker);
    assert.equal(plan.target?.kind, 'siege_base', `team ${team} target ${plan.target?.kind} (${plan.reason})`);
    assert.equal(plan.reason, '强攻敌方木禾', `team ${team} got ${plan.reason}`);
  }
});

test('InputController blocks skill pre-aim while on cooldown or dead across touch, pointer and keyboard', async () => {
  const { HERO_ROSTER } = await import('../js/core/constants.js');
  const { getSkillAimSpec } = await import('../js/core/skill-targeting.js');

  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevWin = hadWindow ? Object.getOwnPropertyDescriptor(globalThis, 'window') : null;
  const prevDoc = hadDocument ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;

  const winEl = createFakeEl();
  winEl.ontouchstart = null;
  globalThis.window = winEl;
  globalThis.document = createFakeEl();

  const qBtn = createFakeEl();
  const cancelZone = createFakeEl();
  const localHero = {
    id: 'local',
    team: 0,
    heroIdx: 4,
    x: 1400,
    y: 1400,
    angle: 0,
    dead: false,
    skillCooldowns: [4.2, 0, 0],
    heroSkills: HERO_ROSTER[4].skills,
  };
  const aimEvents = [];
  const skillCalls = [];
  let ctrl = null;
  try {
    ctrl = new InputController({
      skillButtons: [qBtn],
      cancelZone,
      getState: () => 'playing',
      getLocalMech: () => localHero,
      getSkillAimSpec: (slot) => getSkillAimSpec(localHero, slot),
      onSkillAim: (ev) => aimEvents.push(ev),
      onSkill: (slot, ang) => skillCalls.push({ slot, ang }),
    });

    // Touch drag while Q is on cooldown: must NOT open cancel UI or aim preview; triggers immediate cooldown feedback once
    qBtn.dispatch('touchstart', {
      changedTouches: [{ identifier: 1, clientX: 200, clientY: 200 }],
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    qBtn.dispatch('touchmove', {
      changedTouches: [{ identifier: 1, clientX: 240, clientY: 160 }],
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    assert.equal(aimEvents.length, 0);
    assert.equal(cancelZone.classList.contains('visible'), false);
    assert.equal(qBtn.classList.contains('aiming'), false);
    assert.equal(skillCalls.length, 1);
    qBtn.dispatch('touchend', {
      changedTouches: [{ identifier: 1, clientX: 240, clientY: 160 }],
      preventDefault: () => {},
    });
    assert.equal(skillCalls.length, 1, 'release after cooldown press must not double-fire');

    // Ready cooldown -> dead hero: neither touch/pointer nor keyboard enters pre-aim or fires skill
    localHero.skillCooldowns[0] = 0;
    localHero.dead = true;
    winEl.dispatch('keydown', { key: 'q', code: 'KeyQ', repeat: false, preventDefault: () => {} });
    qBtn.dispatch('pointerdown', {
      pointerType: 'mouse',
      button: 0,
      pointerId: 2,
      clientX: 200,
      clientY: 200,
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    qBtn.dispatch('pointermove', { pointerType: 'mouse', pointerId: 2, clientX: 250, clientY: 180, preventDefault: () => {} });
    assert.equal(aimEvents.length, 0);
    assert.equal(cancelZone.classList.contains('visible'), false);
    assert.equal(qBtn.classList.contains('aiming'), false);
    assert.equal(skillCalls.length, 1);
  } finally {
    ctrl?.destroy();
    if (hadWindow && prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete globalThis.window;
    if (hadDocument && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
  }
});

test('fountain passive regeneration heals HP and cleanses debuffs without inflating healingDone', async () => {
  const { ARENA_FOUNTAINS } = await import('../js/core/constants.js');
  const { stepStructuresAndNeutrals } = await import('../js/engine/objectives.js');
  const { activateRecover } = await import('../js/engine/skills.js');

  const world = new SimulationWorld();
  const me = world.startSolo({ heroIdx: 13, team: 0, aiEnabled: false });
  world.duelStats = [{ healingDone: 0 }];
  me.playerId = 0;
  const fountain = ARENA_FOUNTAINS.find((f) => f.team === 0);
  Object.assign(me, {
    x: fountain.x,
    y: fountain.y,
    hp: 60,
    maxHp: 200,
    woundTimer: 2,
    voltStunTimer: 1,
    healingDone: 0,
  });
  stepStructuresAndNeutrals(world, 0.5);
  assert.ok(me.hp > 60);
  assert.equal(me.woundTimer, 0);
  assert.equal(me.voltStunTimer, 0);
  assert.equal(me.healingDone, 0);
  assert.equal(world.getHeroStat(0, 13)?.healingDone || 0, 0);
  assert.equal(world.duelStats[0].healingDone, 0);

  // Active combat recovery still counts toward healingDone
  me.x = 1200;
  me.y = 1200;
  me.hp = 80;
  me.recoverCd = 0;
  assert.equal(activateRecover(world, me), true);
  world.simulate(0.5);
  assert.ok(me.healingDone > 0);
});

test('scoreboard, gameover MVP rows, battle poster and lobby basic orb show clean beast identities', async () => {
  const { HERO_ROSTER } = await import('../js/core/constants.js');
  const { renderBattlePoster } = await import('../js/platform/poster.js');
  const { LobbyView } = await import('../js/ui/lobby.js');

  const byId = new Map();
  for (const id of [
    'overlay-gameover', 'gameover-reason', 'go-score', 'go-slays', 'go-length',
    'go-chain', 'go-mvp-table', 'go-team-summary', 'go-new-best', 'arena-leaderboard', 'lb-body',
    'orb-label-aa', 'orb-label-q', 'orb-label-e', 'orb-label-f',
    'hero-kit-aa-name', 'hero-spot-name',
  ]) {
    byId.set(id, createFakeEl());
  }
  const fakeDoc = {
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
  };

  // 1. Solo leaderboard & gameover MVP table show actual beast name instead of bare "我"
  const soloWorld = new SimulationWorld();
  soloWorld.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  soloWorld.getLocalMech().damageDealt = 320;
  const entries = soloWorld.getLeaderboardEntries();
  const validRoleIcons = new Set(HERO_ROSTER.map((h) => h.roleIcon));
  for (const entry of entries) {
    assert.ok(validRoleIcons.has(entry.icon), `unexpected mixed icon ${entry.icon} for ${entry.heroName}`);
  }
  const hud = new HudView(fakeDoc);
  hud.leaderboardExpanded = true;
  hud.syncLeaderboard(soloWorld, true);
  assert.match(byId.get('lb-body').innerHTML, /<span class="lb-team-badge">我<\/span>[\s\S]*?<span class="lb-name">🔮应龙<\/span>/u);
  soloWorld.state = 'gameover';
  soloWorld.structures.find(s => s.kind === 'base' && s.team === 1).hp = 427.1;
  hud.showGameOver(soloWorld, 0, false);
  assert.equal(byId.get('go-team-summary').textContent, '敌方木禾剩 428 点');
  assert.match(byId.get('go-mvp-table').innerHTML, /应龙 · 我/u);

  // 2. Multiplayer leaderboard shows "昵称 · 神兽名"
  const mpWorld = new SimulationWorld();
  mpWorld.startMultiplayer({
    players: [
      { id: 0, name: '阿泽', heroIdx: 4, team: 0 },
      { id: 1, name: '清风', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 0,
  });
  hud.syncLeaderboard(mpWorld, true);
  assert.match(byId.get('lb-body').innerHTML, /阿泽 · 应龙/u);
  assert.match(byId.get('lb-body').innerHTML, /清风 · 蛊雕/u);

  // 3. Battle poster omits redundant "我 · " and formats bots as "神兽 · 电脑"
  const posterTexts = [];
  renderBattlePoster({
    victory: true,
    heroIdx: 4,
    playerName: '我',
    fieldRows: [{ label: '小兵击败神兽', ours: 3, theirs: 1 }],
    players: [
      { name: '我', heroIdx: 4, team: 0, isSelf: true, kills: 5, deaths: 1, assists: 3 },
      { name: '电脑', heroIdx: 2, team: 0, isSelf: false, kills: 2, deaths: 2, assists: 4 },
    ],
  }, {
    createCanvas: (w, h) => ({
      width: w,
      height: h,
      getContext: () => ({
        save: () => {},
        restore: () => {},
        translate: () => {},
        rotate: () => {},
        scale: () => {},
        beginPath: () => {},
        closePath: () => {},
        arc: () => {},
        moveTo: () => {},
        lineTo: () => {},
        quadraticCurveTo: () => {},
        bezierCurveTo: () => {},
        rect: () => {},
        fill: () => {},
        stroke: () => {},
        fillRect: () => {},
        strokeRect: () => {},
        setLineDash: () => {},
        createLinearGradient: () => ({ addColorStop: () => {} }),
        createRadialGradient: () => ({ addColorStop: () => {} }),
        fillText: (t) => posterTexts.push(String(t)),
      }),
    }),
  });
  assert.equal(posterTexts.some((t) => t.includes('我 · 应龙')), false, `redundant self prefix in ${posterTexts.join(' | ')}`);
  assert.equal(posterTexts.some((t) => t.startsWith('应龙')), true);
  assert.equal(posterTexts.some((t) => t.includes('旋龟 · 电脑')), true);

  assert.ok(posterTexts.includes('小兵击败神兽'));
  assert.ok(posterTexts.includes('我方  3') && posterTexts.includes('敌方  1'));

  // 4. Lobby basic attack orb shows the beast's unique basic attack name
  const lobby = new LobbyView(fakeDoc);
  lobby.updateHeroSelection(4);
  assert.equal(byId.get('orb-label-aa').textContent, HERO_ROSTER[4].attack.name);
});

test('drawEdgeRadar pulls off-screen warning markers clear of HUD bounds', async () => {
  const { drawEdgeRadar } = await import('../js/render/edge-indicators.js');

  const translates = [];
  let depth = 0;
  const ctx = {
    save: () => { depth++; },
    restore: () => { depth--; },
    translate: (x, y) => {
      if (depth === 1) translates.push({ x, y });
    },
    rotate: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    fill: () => {},
    stroke: () => {},
    fillRect: () => {},
  };
  const skillCluster = { x: 1180, y: 560, w: 420, h: 340 };
  const world = {
    localMechId: 'me',
    structures: [],
    mechs: [
      { id: 'enemy1', team: 1, dead: false, x: 2400, y: 2050 },
    ],
  };
  drawEdgeRadar(ctx, world, 0, 1400, 1400, 1, 1600, 900, [skillCluster]);
  assert.equal(translates.length, 1);
  const { x, y } = translates[0];
  const insideSkillCluster =
    x + 18 > skillCluster.x &&
    x - 18 < skillCluster.x + skillCluster.w &&
    y + 18 > skillCluster.y &&
    y - 18 < skillCluster.y + skillCluster.h;
  assert.equal(insideSkillCluster, false, `marker (${x.toFixed(1)}, ${y.toFixed(1)}) overlapped HUD box`);
});

