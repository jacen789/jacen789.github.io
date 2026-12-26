import test from 'node:test';
import assert from 'node:assert/strict';
import { canTravel, portalAt } from '../js/core/battle-guide.js';
import { WORLD_W, WORLD_H } from '../js/core/constants.js';
import { planCrossing } from '../js/engine/ai.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { assistPilot } from '../js/engine/solo-assist.js';
import { queuePulseKnockback } from '../js/engine/unit.js';
import { SimulationWorld } from '../js/engine/world.js';
import { handleNetMessage } from '../js/net/messages.js';
import { MultiplayerController } from '../js/net/multiplayer.js';
import { sceneForTeam } from '../js/render/team-view.js';

const stand = (m, gate, dx = 0, dy = 0) => Object.assign(m, {
  x: gate.x + dx, y: gate.y + dy, targetAngle: 0, angle: 0, moveThrottle: 0, spawnProtectTimer: 0,
});
const steps = (w, n) => { for (let i = 0; i < n; i++) w.simulate(1 / 60); };

test('only an explicit action travels. The exit and destination stay paired in both views', () => {
  for (const team of [0, 1]) {
    const w = createPracticeWorld({ team, heroIdx: 6, scene: 'portal' });
    const m = w.getLocalMech(), g = portalAt(w, m), exit = w.portals[1 - g.id];
    const scene = sceneForTeam(w, team);
    const turn = scene.portals.find(p => p.id === g.id);
    assert.ok(turn.x < WORLD_W / 2 && turn.y < WORLD_H / 2);
    const boss = w.neutrals.find(c => c.name === exit.lair);
    assert.ok(Math.hypot(exit.x - boss.x, exit.y - boss.y) < boss.leashDist);
    const start = [m.x, m.y];
    steps(w, 60);
    assert.deepEqual([m.x, m.y], start);
    assert.equal(w.requestPortal(m, exit.id), false);
    assert.ok(w.requestPortal(m, g.id));
    assert.equal(portalAt(w, m), exit);
    assert.equal(w.requestPortal(m, exit.id), false);
    const landed = [m.x, m.y];
    steps(w, 340);
    assert.deepEqual([m.x, m.y], landed, 'cooldown is not an action');
    assert.ok(w.requestPortal(m, exit.id));
    assert.equal(portalAt(w, m), g);
  }
});

test('walking, a midair crossing, a real knockback and an invalid press cannot buffer travel', () => {
  const w = createPracticeWorld({ team: 0, heroIdx: 6, scene: 'portal' });
  const m = w.getLocalMech(), g = w.portals[0];
  stand(m, g, -120);
  m.moveThrottle = 1;
  steps(w, 100);
  assert.ok(m.x > g.x + g.r && m.x < WORLD_W / 2 && !g.cd);
  stand(m, g, -135);
  assert.ok(w.requestSkill(m, 1, 0));
  steps(w, 13);
  assert.equal(portalAt(w, m), g);
  assert.equal(w.requestPortal(m, g.id), false);
  steps(w, 20);
  assert.equal(portalAt(w, m), g);
  stand(m, g, -120);
  assert.ok(queuePulseKnockback(m, { x: m.x - 100, y: m.y }, 90, 180, null, w));
  steps(w, 8);
  assert.equal(portalAt(w, m), g);
  assert.equal(w.requestPortal(m, g.id), false);
  steps(w, 60);
  assert.equal(portalAt(w, m), g);
  for (const [k, v] of [['ghostTimer', .4], ['dead', true], ['hp', 0]]) {
    const old = m[k];
    m[k] = v;
    assert.equal(w.requestPortal(m, g.id), false);
    m[k] = old;
  }
  w.state = 'paused';
  assert.equal(w.requestPortal(m, g.id), false);
  assert.equal(g.cd, 0);
});

test('auto-follow and takeover never take a gate. An independent bot can choose to reinforce, but yields to a pilot', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0, heroIdx: 0, assist: true });
  const [a, b] = w.portals;
  const bot = w.mechs.find(m => m.kind === 'bot' && m.team === pilot.team);
  const target = { x: b.x, y: b.y, kind: 'neutral_boss' };
  stand(bot, a);
  assert.deepEqual(planCrossing(w, bot, target), { portal: a.id });
  assert.equal(planCrossing(w, bot, { ...target, kind: 'intercept' }), undefined);
  assert.equal(planCrossing(w, bot, { ...target, x: a.x, y: a.y }), undefined);
  stand(pilot, a, -96);
  assert.equal(planCrossing(w, bot, target), undefined);
  assert.equal(planCrossing(w, pilot, target), undefined);
  pilot.autoFollow = true;
  steps(w, 2);
  w.aiEnabled = true;
  steps(w, 2);
  assert.equal(portalAt(w, pilot), a);
  assert.equal(a.cd, 0);
});

test('a guest requests its visible gate once, with the current clock. Only the host moves the sender', () => {
  const world = new SimulationWorld();
  world.startMultiplayer({ players: [{ id: 0, team: 0, heroIdx: 6 }, { id: 1, team: 1, heroIdx: 3 }] });
  const me = world.getHumanMech(0), guest = world.getHumanMech(1);
  const [a, b] = world.portals;
  stand(me, a); stand(guest, b);
  const match = { phase: 'playing', simTime: 12345, inputEpoch: 5 };
  const host = { host: true, connected: true, world, match, round: 7, transport: { clients: new Map([[1, {}]]) } };
  let message;
  const client = { ...host, host: false, transport: { send(msg, reliable) { assert.ok(reliable); message = { ...msg, _fromId: 1 }; } } };
  assert.ok(MultiplayerController.prototype.triggerPortal.call(client, b.id));
  assert.equal(portalAt(world, guest), b);
  const send = patch => handleNetMessage(host, { ...message, ...patch });
  for (const invalid of [{ round: 6 }, { epoch: 4 }, { _fromId: 2 }, { at: 100 }, { at: 13000 }, { entryId: -1 }]) send(invalid);
  match.paused = true;
  send();
  match.paused = false;
  assert.equal(b.cd, 0);
  guest.ghostTimer = .15;
  send();
  guest.ghostTimer = 0;
  send();
  assert.equal(b.cd, 0, 'an earlier rejected request is consumed');
  send({ entryId: a.id, at: ++match.simTime });
  assert.equal(b.cd, 0);
  match.simTime += 75;
  send({ at: match.simTime });
  assert.equal(portalAt(world, guest), a);
  assert.equal(portalAt(world, me), a);
  assert.ok(!canTravel(me, a) && b.cd === a.cd);
});

test('assisted steering keeps a bush ambush until the pilot deliberately fires', () => {
  const w = createPracticeWorld({ team: 0, heroIdx: 4 });
  const [m, rival] = w.mechs;
  w.mechs.length = 2;
  const bush = w.bushes[0];
  stand(m, bush); stand(rival, bush, 267);
  w.soloAssist = true;
  m.moveThrottle = 1;
  assert.ok(w.isMechStealthedFrom(m, 1));
  assistPilot(w, m, .1);
  assert.equal(m.attackCd, 0);
  w.triggerBasicAttack(m, 0);
  assert.equal(w.barrageArrows[0].ambush, true);
  assert.equal(w.isMechStealthedFrom(m, 1), false);
  m.attackCd = 0;
  assistPilot(w, m, .1);
  assert.ok(m.attackCd > 0);
});

test('approaching a shortcut only changes a bot’s heading. A contested or blocked route cancels the detour', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 16, assist: true });
    const bot = w.mechs.find(m => m.kind === 'bot' && m.team === pilot.team);
    const a = w.portals[team], b = w.portals[1 - team];
    const target = { x: b.x, y: b.y, kind: 'defend_tower' };
    stand(bot, a, 226);
    w.obstacles = [];
    assert.deepEqual(planCrossing(w, bot, target), { angle: Math.PI });
    assert.equal(w.requestPortal(bot, a.id), false);
    assert.equal(a.cd, 0);
    assert.equal(planCrossing(w, bot, target, 235), undefined);
    // The shortcut saves 775 before subtracting the 120 left to walk.
    const ratio = .5 + 775 / (2 * Math.hypot(b.x - bot.x, b.y - bot.y));
    const short = { ...target, x: bot.x + (b.x - bot.x) * ratio, y: bot.y + (b.y - bot.y) * ratio };
    assert.equal(planCrossing(w, bot, short), undefined);
    w.obstacles = [{ x: a.x + 113, y: a.y, r: 45 }];
    assert.equal(planCrossing(w, bot, target), undefined);
    w.obstacles = [];
    bot.combatDelay = .5;
    assert.equal(planCrossing(w, bot, target), undefined);
    bot.combatDelay = 0;
    stand(bot, a);
    assert.equal(planCrossing(w, bot, target).portal, a.id);
    stand(pilot, b, 199);
    assert.equal(planCrossing(w, bot, target), undefined);
    assert.ok(!a.cd && !b.cd && !portalAt(w, pilot));
  }
});
