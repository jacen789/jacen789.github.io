import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER } from '../js/core/constants.js';
import { botCoreMod, buildBalanced5v5Roster } from '../js/core/roster.js';
import { createMech } from '../js/engine/unit.js';
import { SimulationWorld } from '../js/engine/world.js';
import { convertRemoteHumanToBot, queueBotRespawn, stepPendingSpawns } from '../js/engine/world-spawner.js';
import { acrossPass, MOUNTAIN_PASSES } from '../js/core/mountain-passes.js';
import { openShortcut } from '../js/engine/pass-tactics.js';

const idx = key => HERO_ROSTER.findIndex(h => h.skill === key);

test('roster seeds pick a seal by role independently of colour and combat difficulty', () => {
  const byRole = new Map();
  for (let seed = 0; seed < 40; seed++) {
    const { bots } = buildBalanced5v5Roster([], seed);
    for (const b of bots) {
      const { role, coreMod } = b;
      assert.equal(coreMod, botCoreMod(b.heroIdx, seed));
      if (!byRole.has(role)) byRole.set(role, new Set());
      byRole.get(role).add(coreMod);
    }
  }
  assert.deepEqual(byRole.get('warrior'), new Set([1]));
  assert.deepEqual(byRole.get('support'), new Set([1, 2]));
  for (const role of ['assassin', 'mage', 'marksman']) assert.deepEqual(byRole.get(role), new Set([0, 2]));
  for (const difficulty of ['casual', 'standard', 'expert']) {
    const w = new SimulationWorld();
    w.startSolo({ rosterSeed: 12, difficulty, coreMod: 2 });
    assert.equal(w.getLocalMech().coreMod, 2);
    const bots = w.mechs.filter(m => m.kind === 'bot');
    assert.equal(bots.length, 9);
    for (const bot of bots) assert.equal(bot.coreMod, botCoreMod(bot.heroIdx, 12));
    assert.deepEqual(new Set(bots.map(m => m.coreMod)), new Set([0, 1, 2]));
  }
});

test('a waiting or respawning bot and a disconnected player never reroll their seal', () => {
  const w = new SimulationWorld();
  w.startMultiplayer({ players: [
    { id: 0, heroIdx: 4, coreMod: 0, team: 0 },
    { id: 1, heroIdx: idx('shield'), coreMod: 2, team: 1 },
  ] });
  convertRemoteHumanToBot(w, 1);
  for (const bot of [w.mechs.find(m => m.heroIdx === idx('shield') && m.team === 1),
    w.mechs.find(m => m.role === 'warrior' && m.team === 0)]) {
    const { heroIdx, team, coreMod } = bot;
    assert.equal(coreMod, team === 1 ? 2 : 1);
    const same = m => m.heroIdx === heroIdx && m.team === team;
    const seal = () => w.getLeaderboardEntries().find(same).coreMod;
    w.mechs.splice(w.mechs.indexOf(bot), 1);
    assert.equal(seal(), coreMod);
    queueBotRespawn(w, heroIdx, team, .1);
    assert.equal(seal(), coreMod);
    stepPendingSpawns(w, .2);
    assert.equal(w.mechs.find(same).coreMod, coreMod);
    assert.equal(seal(), coreMod);
  }
});

function encounter(skill, difficulty = 'expert') {
  const w = new SimulationWorld();
  w.startSolo({ difficulty, heroIdx: idx('pulse'), rosterSeed: 12 });
  const foe = w.getLocalMech();
  const bot = createMech({ id: 'reader', team: 1, heroIdx: idx(skill), x: 1550, y: 1510 });
  Object.assign(foe, { x: 1390, y: 1510, spawnProtectTimer: 0, abilityWindup: .9 });
  Object.assign(bot, { spawnProtectTimer: 0, skillCooldowns: [0, 0, 8], shieldTimer: 0 });
  Object.assign(w, { mechs: [foe, bot], obstacles: [], structures: [], minions: [], simTime: 136 });
  w.neutrals = [];
  w.hasSight = () => true;
  return { w, bot, foe, choose: () => w.ai.decideForMech(w, bot) };
}

test('expert reads the rendered blast before spending a shield or a sidestep', () => {
  for (const skill of ['shield', 'stone', 'barrage', 'ghost']) {
    const { w, choose, foe } = encounter(skill);
    assert.doesNotMatch(choose().reason, /听势护身|避开蓄势/);
    let order;
    for (let frame = 1; frame <= 22; frame++) {
      w.simTime += 1 / 30;
      foe.abilityWindup -= 1 / 30;
      order = choose();
      if (frame === 6) assert.equal(skill === 'ghost' ? order.skill1 : order.skill2, false);
      if (/听势护身|避开蓄势/.test(order.reason)) break;
    }
    assert.ok(foe.abilityWindup < .53);
    assert.equal(order.reason, skill === 'shield' ? '听势护身' : '避开蓄势');
    const slot = skill === 'ghost' ? 1 : 2;
    assert.equal(order['skill' + slot], true);
    if (skill !== 'shield') assert.ok(Math.cos(order['skillAim' + slot]) > .5);
  }
});

test('expert cannot read windup in cover or instantly react to a newly visible threat', () => {
  const { w, choose, foe } = encounter('shield');
  w.hasSight = () => false;
  for (let i = 0; i < 8; i++) {
    w.simTime += .04;
    foe.abilityWindup = .46 - i * .04;
    assert.notEqual(choose().reason, '听势护身');
  }
  w.hasSight = () => true;
  assert.notEqual(choose().reason, '听势护身');
});

test('only a healthy expert with an ally at the lair diverts from the lane for a distant visible boss', () => {
  for (const level of ['standard', 'expert']) for (const kind of ['tyrant', 'overlord']) {
    const { w, bot, choose } = encounter('frost', level);
    const camp = { x: 2450, y: bot.y, kind, alive: true, isBoss: true, hp: 128, maxHp: 640 };
    w.neutrals = [camp];
    w.mechs = [bot];
    assert.notEqual(choose().target?.kind, 'neutral_boss');
    const ally = createMech({ id: 'ally', team: bot.team, heroIdx: idx('ghost'), x: 2290, y: bot.y });
    w.mechs.push(ally);
    assert.equal(choose().target?.kind === 'neutral_boss', level === 'expert');
    w.hasSight = () => false;
    assert.notEqual(choose().target?.kind, 'neutral_boss');
    Object.assign(camp, { alive: false, kind: 'overlord', dropTime: 8 });
    w.mechs.pop();
    assert.equal(choose().target?.kind === 'drop', level === 'expert');
    camp.dropTime = 1;
    assert.notEqual(choose().target?.kind, 'drop');
  }
});

test('expert may open a contested pass for a fang, never through an exposed enemy tower', () => {
  const { w, bot } = encounter('flood');
  const pass = MOUNTAIN_PASSES[0];
  Object.assign(bot, acrossPass(pass, -171), { angle: Math.atan2(pass.dx, -pass.dy), skillCooldowns: [0, 0, 0] });
  w.mechs = [bot];
  w.obstacles[pass.wall.id] = pass.wall;
  const target = { ...acrossPass(pass, 215), kind: 'drop' };
  const plan = { target, blockedByWall: true, nearestOppDist: Infinity };
  const threats = { arrows: [], mineZones: [], bossAoes: [], sniperRays: [] };
  const cut = () => openShortcut(w, bot, plan, threats);
  assert.equal(cut(), undefined);
  threats.expert = true;
  assert.ok(cut()?.skill2 || cut()?.phase);
  w.structures.push({ team: 0, ...target, attackRange: 300 });
  assert.equal(cut(), undefined);
});
