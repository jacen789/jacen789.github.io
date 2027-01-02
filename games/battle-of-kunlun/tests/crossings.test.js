import test from 'node:test';
import assert from 'node:assert/strict';
import { canTravel, portalAt } from '../js/core/battle-guide.js';
import { WORLD_W, WORLD_H } from '../js/core/constants.js';
import { scoutLairs } from '../js/engine/farming.js';
import { acceptSignal } from '../js/engine/team-signals.js';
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
  assert.equal(planCrossing(w, bot, { ...target, kind: 'clear_wave' }), undefined);
  for (const job of [{ kind: 'clear_wave', defending: true }, { kind: 'defend_base' }, { kind: 'rally' }]) {
    assert.deepEqual(planCrossing(w, bot, { ...target, ...job }), { portal: a.id });
  }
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
    stand(bot, a, 500);
    assert.deepEqual(planCrossing(w, bot, target), { angle: Math.PI });
    assert.equal(planCrossing(w, bot, target, Infinity, [b]), undefined);
    assert.equal(planCrossing(w, bot, { ...target, kind: 'escort' }), undefined);
    stand(bot, a, 226);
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

test('public lairs, a distant rally and a threatened pass choose a real crossing before walking', () => {
  for (const team of [0, 1]) for (const goal of ['neutral_boss', 'rally', 'defend_tower']) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 1, rosterSeed: 72, assist: false });
    const scout = w.mechs.find(m => m.role === 'assassin' && m.team === team);
    const entry = w.portals[team], exit = w.portals[1 - team], s = team ? -1 : 1;
    const boss = w.neutrals.find(n => n.name === exit.lair);
    Object.assign(w, { mechs: [pilot, scout], neutrals: [], state: 'playing', simTime: 172, nextWave: Infinity });
    stand(scout, entry, -131 * s, 50 * s);
    if (goal === 'neutral_boss') {
      w.neutrals.push(boss);
      Object.assign(boss, { hp: boss.maxHp, alive: true, aggroTargetId: null });
      assert.equal(w.hasSight(team, boss), false);
    } else if (goal === 'rally') {
      assert.ok(acceptSignal(w, pilot, { kind: 'rally', x: exit.x + 285 * s, y: exit.y + 225 * s }));
    } else {
      const gate = role => w.structures.find(g => g.team === team && g.lane === (team ? 'top' : 'bottom') && g.role === role);
      gate('outer').destroyed = true;
      gate('inner').underAttackCd = 2;
      // A healthy teammate is closer by foot, but further by the crossing.
      stand(pilot, gate('inner'), 0, -1340 * s);
      pilot.kind = 'bot';
    }
    const plan = w.ai.decideForMech(w, scout);
    assert.equal(plan.target.kind, goal);
    assert.equal(plan.reason, '借道传送');
    if (goal === 'neutral_boss') assert.equal(plan.target.campObj, undefined);
    for (let i = 0; i < 40 && !entry.cd; i++) w.simulate(1 / 30);
    assert.ok(entry.cd > 0);
    assert.equal(portalAt(w, scout), exit);
  }
});

test('a signal can use a single shared crossing, honour a visible sentry and still fall for real concealment', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0, heroIdx: 1, assist: false });
  const [a, b] = w.portals;
  const bots = w.mechs.filter(m => m.kind === 'bot' && m.team === pilot.team);
  const foe = w.mechs.find(m => m.team !== pilot.team);
  w.mechs = [pilot, bots[0], bots[1], foe];
  stand(bots[0], a, 5);
  stand(bots[1], a, -118);
  stand(foe, b, 14);
  const mark = { kind: 'rally', x: b.x + 350, y: b.y + 200 };
  w.hasSight = () => true;
  w.isMechStealthedFrom = () => false;
  assert.ok(acceptSignal(w, pilot, mark));
  assert.deepEqual(w.teamSignals[0].units, []);
  w.simTime += 6;
  w.isMechStealthedFrom = unit => unit === foe;
  assert.ok(acceptSignal(w, pilot, mark));
  assert.deepEqual(w.teamSignals[0].units, [bots[0].id]);
  assert.equal(w.ai.decideForMech(w, bots[0]).portal, a.id);
  w.isMechStealthedFrom = () => false;
  assert.equal(w.ai.decideForMech(w, bots[0]).portal, undefined);
  w.isMechStealthedFrom = unit => unit === foe;
  const tell = { x: b.x, y: b.y, radius: 90, team: 1, delay: .4, life: .9 };
  w.zones.push(tell);
  assert.equal(w.ai.decideForMech(w, bots[0]).portal, undefined);
  w.hasSight = (team, item) => item !== tell;
  assert.equal(w.ai.decideForMech(w, bots[0]).portal, a.id, 'fog still permits an ambush');
  a.cd = b.cd = 3;
  assert.notEqual(w.ai.decideForMech(w, bots[0]).target.kind, 'rally');
});

test('a scout prices the trail to a public home, never the state of a hidden animal', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    w.startSolo({ team, heroIdx: 1, rosterSeed: 72, assist: false });
    const scout = w.mechs.find(m => m.team === team && m.role === 'assassin');
    const camp = w.neutrals.find(n => n.id === 'red_buff_' + team);
    const gate = w.portals[team];
    stand(scout, gate);
    w.neutrals = [camp];
    w.hasSight = () => false;
    const scoutOrder = () => {
      let move;
      scoutLairs(w, scout, {}, goal => { move = goal; }, []);
      return move;
    };
    const order = scoutOrder();
    assert.ok(order.scouting && order.dist > 1720);
    assert.equal(planCrossing(w, scout, order, Infinity, []).portal, gate.id);
    Object.assign(camp, { alive: false, respawnTimer: 7, x: gate.x, y: gate.y });
    assert.deepEqual(scoutOrder(), order);
    gate.cd = 1;
    assert.equal(scoutOrder(), undefined);
  }
});
