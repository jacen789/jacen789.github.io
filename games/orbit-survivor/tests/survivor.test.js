import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BOSS_SCHEDULE,
  MAX_PASSIVE_LEVEL,
  MAX_WEAPON_LEVEL,
  PASSIVES,
  SHIPS,
  SPRINT_DURATION,
  SurvivorEngine,
  WEAPONS,
} from '../js/engine.js';
import { STORAGE_KEY, formatClock, loadRecords, saveRecords } from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function stepSeconds(engine, seconds, dt = 1 / 60) {
  const steps = Math.ceil(seconds / dt);
  const events = [];
  for (let i = 0; i < steps; i++) {
    if (engine.state !== 'playing') break;
    engine.step(dt);
    events.push(...engine.drainEvents());
  }
  return events;
}

test('Catalog & all 4 pilot ships initialize with expected starter weapons and bonuses', () => {
  assert.equal(SHIPS.length, 4);
  assert.equal(WEAPONS.length, 6);
  assert.equal(PASSIVES.length, 5);
  assert.deepEqual([...BOSS_SCHEDULE], [60, 120, 180]);

  const sky = new SurvivorEngine().start({ shipId: 'skywalker', mode: 'sprint', seed: 101 });
  assert.equal(sky.state, 'playing');
  assert.equal(sky.getWeaponLevel('blades'), 1);
  assert.equal(sky.blades.length, 2);

  const thunder = new SurvivorEngine().start({ shipId: 'thunder', seed: 102 });
  assert.equal(thunder.getWeaponLevel('arc'), 1);
  assert.ok(thunder.getStats().fireRateMul >= 1.18, 'Thunderbolt must get +18% fire rate');

  const swarm = new SurvivorEngine().start({ shipId: 'swarm', seed: 103 });
  assert.equal(swarm.getWeaponLevel('missiles'), 1);
  assert.equal(swarm.getStats().extraProjectiles, 1, 'Swarmwing must get +1 projectile bonus');

  const bastion = new SurvivorEngine().start({ shipId: 'bastion', seed: 104 });
  assert.equal(bastion.getWeaponLevel('nova'), 1);
  assert.ok(bastion.getStats().maxHp >= Math.round(sky.getStats().maxHp * 1.34), 'Bastion must get +35% Max HP');
  assert.ok(bastion.getStats().magnetRadius >= sky.getStats().magnetRadius * 1.24, 'Bastion must get +25% magnet radius');
});

test('Zero-aiming movement steers ship smoothly and auto-weapons fire and kill enemies', () => {
  const g = new SurvivorEngine().start({ shipId: 'thunder', mode: 'endless', seed: 42 });
  g.enemies = [];
  g.gems = [];

  // Move right using analog input vector
  g.setInput(1, 0);
  stepSeconds(g, 0.5);
  assert.ok(g.player.x > 80, 'Player ship should move right under input');
  assert.ok(Math.abs(g.player.y) < 5);

  // Place nearby scouts within Pulse Arc range and let auto-fire clear them
  g.setInput(0, 0);
  g.spawnEnemy('scout', g.player.x + 110, g.player.y, { hp: 20 });
  g.spawnEnemy('scout', g.player.x + 145, g.player.y + 30, { hp: 20 });
  g.spawnEnemy('scout', g.player.x + 175, g.player.y - 25, { hp: 20 });

  const events = stepSeconds(g, 2.5);
  const firedArc = events.some((e) => e.type === 'weapon_arc');
  const killed = events.filter((e) => e.type === 'enemy_kill').length;
  assert.equal(firedArc, true, 'Pulse Arc must auto-fire without manual aiming');
  assert.ok(killed >= 3, `Auto-firing Pulse Arc should kill placed enemies (got ${killed})`);
  assert.ok(g.kills >= 3);
  assert.ok(g.gems.length >= 1, 'Killed enemies must drop XP gems');
});

test('XP gem magnetic pickup swirls gems into player and triggers 3-choose-1 level-up draft', () => {
  const g = new SurvivorEngine().start({ shipId: 'skywalker', mode: 'sprint', seed: 77 });
  g.enemies = [];
  g.gems = [];
  g.spawnTimer = 999;

  // Drop gems just inside magnet radius
  const magR = g.getStats().magnetRadius;
  g._spawnGem(g.player.x + magR * 0.72, g.player.y, 10, 1);
  g._spawnGem(g.player.x - magR * 0.65, g.player.y + 10, 12, 2);

  const events = stepSeconds(g, 1.8);
  const xpPickups = events.filter((e) => e.type === 'xp_pickup');
  assert.ok(xpPickups.length >= 2, 'Both gems should magnetically pull in and be collected');
  assert.equal(g.state, 'levelup', 'Collecting >= xpNext must enter levelup draft state');
  assert.equal(g.player.level, 2);
  assert.equal(g.upgradeChoices.length, 3, 'Level-up draft must present 3 choices');

  const firstChoice = g.upgradeChoices[0];
  assert.equal(g.pickUpgrade('non_existent_id'), false);
  assert.equal(g.pickUpgrade(firstChoice.id), true);
  assert.equal(g.state, 'playing', 'Picking valid upgrade must resume playing');
});

test('Weapon upgrades reach Lv.6 ★进化 across weapon archetypes', () => {
  const g = new SurvivorEngine().start({ shipId: 'skywalker', mode: 'endless', seed: 2026 });
  g.enemies = [];
  g.gems = [];
  g.spawnTimer = 999;

  // Bring blades to Lv.5, then trigger level-up -> Lv.6 evolution MUST be offered!
  g.weapons.blades = 5;
  g.player.xp = g.player.xpNext;
  g.step(1 / 60);
  assert.equal(g.state, 'levelup');

  const evoChoice = g.upgradeChoices.find((c) => c.id === 'blades');
  assert.ok(evoChoice, 'Lv.5 weapon must be guaranteed in evolution draft');
  assert.equal(evoChoice.isEvolution, true);
  assert.equal(evoChoice.nextLevel, MAX_WEAPON_LEVEL);
  assert.equal(evoChoice.name, '日冕光轮');

  assert.equal(g.pickUpgrade('blades'), true);
  const evs = g.drainEvents();
  assert.ok(evs.some((e) => e.type === 'weapon_evolved'), 'Evolution must emit weapon_evolved event');
  assert.equal(g.getWeaponLevel('blades'), 6);
  assert.equal(g.blades.length, 8, 'Evolved 日冕光轮 deploys 8 permanent saw blades');
  assert.equal(g.blades[0].evolved, true);

  // Verify Lv.6 evolutions for Nova (double blast), Lance (plasma pillar), Drone (twin turrets)
  g.weapons.nova = 6;
  g.weaponTimers.nova = 0.01;
  g.weapons.lance = 6;
  g.weaponTimers.lance = 0.01;
  g.weapons.drone = 6;
  g.weaponTimers.drone = 0.01;
  g.weapons.missiles = 6;
  g.weaponTimers.missiles = 0.01;
  g.spawnEnemy('tank', g.player.x + 120, g.player.y, { hp: 5000 });

  const combatEvents = stepSeconds(g, 0.7);
  assert.ok(g.drones.length >= 2, 'Evolved 哨戒舰队 deploys twin drones');
  assert.ok(combatEvents.some((e) => e.type === 'weapon_nova' && e.secondary === true), 'Evolved 超新星脉动 triggers secondary blast wave');
  assert.ok(g.plasmaPillars.length >= 1, 'Evolved 天穹审判 leaves burning plasma pillar');

  // Verify passive max cap
  g.passives.armor = MAX_PASSIVE_LEVEL;
  const armorDrafts = g._buildEligibleUpgrades().filter((u) => u.id === 'armor');
  assert.equal(armorDrafts.length, 0, 'Maxed passive must not appear in eligible upgrade pool');
});

test('Bosses spawn at 60s / 120s / 180s, drop Golden Supply Chest triggering triple-upgrade jackpot, and Sprint wins at 180s', () => {
  const g = new SurvivorEngine().start({ shipId: 'bastion', mode: 'sprint', seed: 999 });
  g.enemies = [];
  g.spawnTimer = 999;
  g.wavePulseTimer = 999;

  // Jump right before 60s boss milestone
  g.elapsed = 59.95;
  let events = stepSeconds(g, 0.2);
  assert.ok(events.some((e) => e.type === 'boss_spawn' && e.bossTier === 1), 'Boss 1 must spawn at 60s');
  const boss1 = g.getActiveBoss();
  assert.ok(boss1);
  assert.equal(boss1.bossName, '赤曜督军');

  // Defeat Boss 1 -> drops Golden Supply Chest
  const totalLevelsBefore = Object.values(g.weapons).reduce((a, b) => a + b, 0)
    + Object.values(g.passives).reduce((a, b) => a + b, 0);
  g._damageEnemy(boss1, boss1.hp + 999, g.player.x, g.player.y, 0, g.getStats());
  g.drainEvents();
  assert.equal(g.bossesDefeated, 1);
  assert.equal(g.chests.length, 1, 'Defeating a Boss must drop a Golden Supply Chest');

  // Move player onto chest to trigger instant triple-upgrade jackpot burst
  const chest = g.chests[0];
  g.player.x = chest.x;
  g.player.y = chest.y;
  g.player.hp = Math.floor(g.player.maxHp * 0.5);
  const hpBeforeChest = g.player.hp;
  g.step(1 / 60);
  const chestEvents = g.drainEvents();
  const jackpot = chestEvents.find((e) => e.type === 'chest_jackpot');
  assert.ok(jackpot, 'Picking up Golden Supply Chest must emit chest_jackpot');
  assert.equal(jackpot.items.length, 3, 'Golden Supply Chest must award 3 instant upgrades');
  assert.ok(g.player.hp > hpBeforeChest, 'Golden Supply Chest must restore HP');
  const totalLevelsAfter = Object.values(g.weapons).reduce((a, b) => a + b, 0)
    + Object.values(g.passives).reduce((a, b) => a + b, 0);
  assert.equal(totalLevelsAfter, totalLevelsBefore + 3, 'Total upgrade levels must increase by 3');

  // Clear pending level-up if boss gems triggered one, then check 120s and 180s milestones
  g.gems = [];
  if (g.state === 'levelup') g.pickUpgrade(g.upgradeChoices[0].id);

  g.elapsed = 119.95;
  events = stepSeconds(g, 0.2);
  assert.ok(events.some((e) => e.type === 'boss_spawn' && e.bossTier === 2), 'Boss 2 must spawn at 120s');

  g.elapsed = SPRINT_DURATION - 0.04;
  events = stepSeconds(g, 0.15);
  assert.ok(events.some((e) => e.type === 'boss_spawn' && e.bossTier === 3), 'Boss 3 must spawn at 180s');
  assert.equal(g.state, 'victory', '3-minute sprint mode must reach victory at 180s');
  assert.equal(g.continueEndless(), true, 'Victory must allow continuing into Endless mode');
  assert.equal(g.mode, 'endless');
  assert.equal(g.state, 'playing');
});

test('Contact damage respects iFrames and triggers gameover cleanly at 0 HP', () => {
  const g = new SurvivorEngine().start({ shipId: 'thunder', mode: 'endless', seed: 55 });
  g.enemies = [];
  g.spawnTimer = 999;
  g.weapons = {}; // Disable auto-weapons to isolate contact damage
  g.player.hp = 25;

  const heavy = g.spawnEnemy('tank', g.player.x + 6, g.player.y, { dmg: 15, hp: 500 });
  g.step(1 / 60);
  assert.ok(g.player.hp >= 9.9 && g.player.hp <= 10.1, `First contact should deal 15 damage (got ${g.player.hp})`);
  assert.ok(g.player.iFrames > 0.35, 'Player should gain brief invulnerability frames');
  assert.ok(g.damageFlash > 0.8, 'Directional damage flash should trigger');

  // Next frame inside iFrames must NOT deal additional damage
  const hpAfterFirst = g.player.hp;
  g.step(1 / 60);
  assert.ok(g.player.hp >= hpAfterFirst, 'iFrames must prevent repeated contact damage');

  // Expire iFrames and collide again -> lethal gameover
  g.player.iFrames = 0;
  heavy.x = g.player.x + 4;
  heavy.y = g.player.y;
  g.step(1 / 60);
  const events = g.drainEvents();
  assert.equal(g.player.hp, 0);
  assert.equal(g.state, 'gameover');
  assert.ok(events.some((e) => e.type === 'gameover'));
});

test('Full 180s deterministic sprint soak run completes cleanly with zero NaN and strong progression', () => {
  const g = new SurvivorEngine().start({ shipId: 'skywalker', mode: 'sprint', seed: 789 });
  let levelUps = 0;
  for (let frame = 0; frame < 60 * 190; frame++) {
    if (g.state === 'levelup') {
      levelUps += 1;
      assert.equal(g.pickUpgrade(g.upgradeChoices[0].id), true);
    }
    if (g.state !== 'playing') break;
    // Gentle circular evasion kite pattern
    const a = frame * 0.015;
    g.setInput(Math.cos(a), Math.sin(a));
    // Keep player alive during automated soak to test full 180s wave/boss progression
    if (g.player.hp < 40) g.player.hp = g.player.maxHp;
    g.step(1 / 60);
    g.drainEvents();
  }
  assert.equal(g.state, 'victory', 'Sprint soak run should finish in victory at 180s');
  assert.ok(Number.isFinite(g.player.x) && Number.isFinite(g.player.y), 'Player coords must stay finite');
  assert.ok(g.kills >= 40, `Auto-weapons should rack up significant kills (got ${g.kills})`);
  assert.ok(levelUps >= 3, `Player should level up multiple times (got ${levelUps})`);
});

test('Repository hygiene: zero innerHTML, scoped sw.js precaching cover.webp, zero circular render imports', () => {
  assert.equal(STORAGE_KEY, 'orbit_survivor_v1');
  assert.equal(formatClock(185), '03:05');
  assert.equal(loadRecords().bestLevel, 1);

  const filesToScan = [
    'index.html',
    'css/survivor.css',
    'icons/icon.svg',
    'manifest.webmanifest',
    'sw.js',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/app.js',
  ];

  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.join(GAME_ROOT, rel), 'utf8');
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must not use .innerHTML`);
    }
  }

  const renderSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/render.js'), 'utf8');
  assert.equal(/\bimport\b[\s\S]*engine\.js/.test(renderSrc), false, 'render.js must not import engine.js');

  const swSrc = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'orbit-survivor-';"));
  assert.ok(swSrc.includes('./cover.webp'), 'sw.js must precache ./cover.webp');
  assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false, 'sw.js must not use unscoped caches.match(...)');

  const htmlSrc = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(htmlSrc.includes('href="../../index.html"'), 'index.html must link back to portal');
  assert.equal(/maximum-scale|user-scalable\s*=\s*no/i.test(htmlSrc), false, 'index.html must not block zooming');
});

test('reroll keeps evolution, replaces other choices and spends only one charge', () => {
  const g = new SurvivorEngine().start({ shipId: 'skywalker', mode: 'endless', seed: 2026 });
  assert.equal(g.rerollUpgrades(), false);
  g.weapons.blades = 5;
  g.player.xp = g.player.xpNext;
  g.step(1 / 60);
  const initial = g.upgradeChoices.map(c => c.id);
  assert.ok(g.rerollUpgrades());
  assert.equal(g.upgradeChoices.length, 3);
  assert.deepEqual(g.upgradeChoices.filter(c => initial.includes(c.id)).map(c => c.id), ['blades']);
  assert.equal(g.rerollUpgrades(), false);
  assert.ok(g.pickUpgrade('blades'));
});

test('Overdrive fallback triggers when all weapons and passives are maxed', () => {
  const g = new SurvivorEngine().start({ shipId: 'skywalker', mode: 'endless', seed: 4040 });
  g.enemies = [];
  g.gems = [];
  g.spawnTimer = 999;

  for (const w of WEAPONS) g.weapons[w.id] = MAX_WEAPON_LEVEL;
  for (const p of PASSIVES) g.passives[p.id] = MAX_PASSIVE_LEVEL;
  assert.equal(g._buildEligibleUpgrades().length, 0, 'Eligible normal upgrade pool must be empty when all items maxed');

  // Trigger level-up -> must fall back to the 3 Overdrive choices
  g.player.hp = Math.max(1, g.player.maxHp - 60);
  g.player.xp = g.player.xpNext;
  g.step(1 / 60);
  assert.equal(g.state, 'levelup');
  assert.equal(g.upgradeChoices.length, 3);
  assert.deepEqual(
    g.upgradeChoices.map((c) => c.id),
    ['od_heal', 'od_fury', 'od_nova'],
    'Maxed build must offer all 3 emergency overdrive choices',
  );
  assert.equal(g.rerollPool().length, 0, 'Reroll pool must be empty when only overdrives remain');

  // Pick od_heal -> restores up to 45 HP
  const hpBefore = g.player.hp;
  assert.equal(g.pickUpgrade('od_heal'), true);
  assert.equal(g.state, 'playing');
  assert.equal(g.player.hp, Math.min(g.player.maxHp, hpBefore + 45));

  // Level up again and pick od_fury -> stacks +12% overdrive damage bonus
  const bonusBefore = g.overdriveDmgBonus;
  g.player.xp = g.player.xpNext;
  g.step(1 / 60);
  assert.equal(g.pickUpgrade('od_fury'), true);
  assert.ok(Math.abs(g.overdriveDmgBonus - (bonusBefore + 0.12)) < 1e-6);

  // Level up again and pick od_nova -> magnetizes gems and fires mega nova ring
  g._spawnGem(g.player.x + 500, g.player.y + 500, 5, 1);
  assert.equal(g.gems[0].magnetized, false);
  const ringsBefore = g.novaRings.length;
  g.player.xp = g.player.xpNext;
  g.step(1 / 60);
  assert.equal(g.pickUpgrade('od_nova'), true);
  assert.equal(g.gems[0].magnetized, true, 'Overdrive nova must magnetize all XP gems');
  assert.equal(g.novaRings.length, ringsBefore + 1, 'Overdrive nova must emit a shockwave ring');
});

test('Corrupt and partial orbit_survivor_v1 records recover safely without throwing', () => {
  const createStore = (initial) => {
    const map = new Map(initial ? [[STORAGE_KEY, initial]] : []);
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
    };
  };

  const defaults = { bestTime: 0, bestKills: 0, bestLevel: 1, wins: 0 };

  assert.deepEqual(loadRecords(createStore('{broken-json')), defaults);
  assert.deepEqual(loadRecords(createStore('[]')), defaults);
  assert.deepEqual(loadRecords(createStore('"corrupt"')), defaults);
  assert.deepEqual(loadRecords(createStore('null')), defaults);

  // Negative, NaN, and fractional values should be sanitized cleanly
  const partialStore = createStore(JSON.stringify({
    bestTime: -25,
    bestKills: 88.9,
    bestLevel: 0,
    wins: 'bad',
  }));
  assert.deepEqual(loadRecords(partialStore), {
    bestTime: 0,
    bestKills: 88,
    bestLevel: 1,
    wins: 0,
  });

  // Valid round-trip persistence via saveRecords/loadRecords
  const store = createStore();
  assert.equal(saveRecords({ bestTime: 184.7, bestKills: 312, bestLevel: 19, wins: 2 }, store), true);
  assert.deepEqual(loadRecords(store), {
    bestTime: 184,
    bestKills: 312,
    bestLevel: 19,
    wins: 2,
  });
});

