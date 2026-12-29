import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER } from '../js/core/constants.js';
import { botCoreMod, buildBalanced5v5Roster } from '../js/core/roster.js';
import { createMech } from '../js/engine/unit.js';
import { SimulationWorld } from '../js/engine/world.js';
import { convertRemoteHumanToBot, queueBotRespawn, stepPendingSpawns } from '../js/engine/world-spawner.js';
import { acrossPass, MOUNTAIN_PASSES } from '../js/core/mountain-passes.js';
import { openShortcut } from '../js/engine/pass-tactics.js';
import { readCounter } from '../js/engine/expert-counter.js';
import { blastWarning } from '../js/core/skill-targeting.js';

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

function readThreat(skill, { caster = 'pulse', ally = false, health = 1, experience = 5, guarded = false, spent = false } = {}) {
  const { w, bot, foe } = encounter(skill);
  Object.assign(foe, { ownSkill: caster, heroIdx: idx(caster), powerLen: experience });
  bot.hp = health * bot.maxHp;
  if (spent) bot.skillCooldowns[1] = 5;
  const enemy = { id: foe.id, dist: 160, shield: guarded };
  const enemies = [enemy];
  if (ally) enemies.push({ id: 'guard', x: foe.x - 100, y: foe.y, dist: 260 });
  const state = {};
  let reserve = null;
  for (let frame = 0; frame < 25; frame++) {
    foe.abilityWindup = .9 - frame / 30;
    w.simTime += 1 / 30;
    enemy.blast = blastWarning(foe);
    const order = readCounter(w, bot, { enemies, sniperRays: [] }, state, () => false);
    if (order?.reason) return order.reason;
    if (order?.reserve != null) reserve = order.reserve;
  }
  return reserve;
}

test('a single unguarded opponent is worth trading a hit, a second attacker or low health is not', () => {
  for (const skill of ['hunt', 'coil']) {
    assert.equal(readThreat(skill), null);
    for (const danger of [{ ally: true }, { health: .5 }, { guarded: true }]) {
      assert.equal(readThreat(skill, danger), '避开蓄势');
    }
  }
});

test('an isolated shade can pursue under its own phasing after the ranged strike, but never into a pair', () => {
  assert.equal(readThreat('ghost', { spent: true }), null);
  assert.equal(readThreat('ghost', { spent: true, ally: true }), '避开蓄势');
  assert.equal(readThreat('ghost', { spent: true, health: .4 }), '避开蓄势');
});

test('light rain cannot spend the counter shield, a visible high-level stun can still call for a dash', () => {
  assert.equal(readThreat('shield', { caster: 'frost', health: .55 }), '避开蓄势');
  assert.equal(readThreat('blaze', { caster: 'frost', health: .55 }), null);
  assert.equal(readThreat('shield', { caster: 'pulse', health: .55 }), '听势护身');
  assert.equal(readThreat('hunt', { caster: 'frost' }), null);
  assert.equal(readThreat('hunt', { caster: 'frost', experience: 120 }), '避开蓄势');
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

test('an expert intercepts the visible escort under friendly fire while keeping wounded raiders within reach', () => {
  for (const kind of ['base', 'turret']) {
    const { w, foe, choose } = encounter('frost');
    const gate = { kind, team: 1, x: 1590, y: 1510, hp: 800, maxHp: 900, attackRange: 340,
      lane: 'mid', role: 'high', underAttackCd: .5, r: 45 };
    const wave = { alive: true, team: 0, hp: 90, x: gate.x, y: gate.y + 120, lane: 'mid', serial: 1 };
    w.structures = [gate];
    w.minions = [wave];
    foe.abilityWindup = 0;
    function headsFor(unit) {
      const goal = choose().target;
      assert.equal(goal.kind, kind === 'base' ? 'defend_base' : 'defend_tower');
      assert.deepEqual([goal.x, goal.y], [unit.x, unit.y]);
    }
    headsFor(wave);
    w.difficulty = 'standard';
    headsFor(foe);
    w.difficulty = 'expert';
    w.hasSight = (team, target) => target !== wave;
    headsFor(foe);
    w.hasSight = () => true;
    w.obstacles = [{ x1: 1540, x2: 1640, y1: 1570, y2: 1570, r: 6 }];
    headsFor(foe);
    w.obstacles = [];
    wave.y = gate.y + gate.attackRange + 1;
    headsFor(foe);
    wave.y = gate.y + 120;
    headsFor(wave);
    foe.hp = foe.maxHp * .25;
    headsFor(foe);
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

function counterTrial(prepare, hero = 'shield') {
  const { w, bot, foe } = encounter(hero);
  foe.abilityWindup = 0;
  const advance = prepare(w, bot, foe);
  const state = {};
  return dt => {
    w.simTime += dt;
    advance?.(dt);
    const threats = w.ai._collectLocalThreats(w, bot, bot.x, bot.y, 650, true);
    return readCounter(w, bot, threats, state, () => false);
  };
}

test('expert reacts to the moving front of a visible dangerous shot, not a passing or expired one', () => {
  const reader = (overrides, visible = true) => counterTrial((w, bot, foe) => {
    const arrow = { ownerTeam: foe.team, owner: foe.id, x: bot.x - 260, y: bot.y, speed: 750, dirX: 1, dirY: 0,
      dist: 0, maxRange: 450, radius: 8, slowDur: .8, dmg: 26, ...overrides };
    w.barrageArrows = [arrow];
    w.hasSight = () => visible;
    return dt => { arrow.x += arrow.dirX * arrow.speed * dt; arrow.dist += arrow.speed * dt; };
  });
  const watch = reader({});
  assert.equal(watch(0), undefined);
  assert.equal(watch(.08), undefined);
  assert.ok(watch(.08)?.skill2);
  for (const options of [{ dirX: -1 }, { maxRange: 130 }, { y: 1600 }, { slowDur: .25 }, { ownerTeam: 1 }, null]) {
    const ignore = reader(options || {}, !!options);
    for (const dt of [0, .08, .08]) assert.equal(ignore(dt), undefined);
  }
});

test('the hook has a visible coil, not a projectile or privileged aim information', () => {
  const face = dir => counterTrial((w, bot, foe) => {
    Object.assign(foe, { ownSkill: 'coil', heroIdx: idx('coil'), coilRest: .18, angle: dir, dirX: Math.cos(dir), dirY: 0 });
    return dt => { foe.coilRest += dt; };
  });
  for (const dir of [0, Math.PI]) {
    const watch = face(dir);
    watch(0); watch(.08);
    assert.equal(Boolean(watch(.08)?.skill2), dir === 0);
  }
});

test('boss and path warnings can spend a spare ultimate but never a hidden or spent footprint', () => {
  for (const kind of ['boss', 'flood', 'venom', 'spent', 'hidden']) {
    const watch = counterTrial((w, bot, foe) => {
      bot.hp = bot.maxHp * .36;
      bot.skillCooldowns = [8, 8, 0];
      const camp = { x: bot.x + 32, y: bot.y, alive: true, aoeWindup: .32, aoeRadius: 162 };
      const zone = { x: bot.x, y: bot.y, team: foe.team, artId: kind === 'spent' ? 'flood' : kind, radius: 88, delay: .32 };
      if (kind === 'spent') zone.seen = new Set([bot.id]);
      if (kind === 'hidden') w.hasSight = () => false;
      if (kind === 'boss' || kind === 'hidden') w.neutrals = [camp];
      else w.zones = [zone];
      return dt => { camp.aoeWindup -= dt; zone.delay -= dt; };
    });
    watch(0); watch(.08);
    assert.equal(Boolean(watch(.08)?.phase), !['spent', 'hidden'].includes(kind), kind);
  }
});
