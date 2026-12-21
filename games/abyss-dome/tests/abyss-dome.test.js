import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DOMES,
  DOME_LIST,
  ORE_TYPE,
  STRATA,
  TILE_TYPE,
  UPGRADES,
  WORLD,
} from '../js/data.js';
import { AbyssDomeGame, PHASES, getDailyKey } from '../js/engine.js';
import { AbyssDomeRenderer } from '../js/render.js';
import { AbyssDomeAudio } from '../js/audio.js';
import {
  STORAGE_KEY,
  createDefaultCareer,
  loadCareer,
  recordRunResult,
  saveCareer,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

test('all JS modules import cleanly in Node without DOM globals', () => {
  assert.equal(DOME_LIST.length, 3);
  assert.equal(STRATA.length, 4);
  assert.equal(STORAGE_KEY, 'abyss_dome_v1');

  const renderer = new AbyssDomeRenderer(null);
  assert.ok(renderer);
  const audio = new AbyssDomeAudio();
  assert.equal(audio.isMuted(), false);
  // Node-safe SFX calls should no-op gracefully
  audio.playSonar(true);
  audio.playWarp();
  audio.playVictory();
});

test('deterministic world & daily seed generate identical 25x34 strata, ores, and 3 Relic Vaults', () => {
  const fixedDate = new Date('2026-12-19T00:00:00Z');
  const g1 = new AbyssDomeGame({ daily: true, dailyDate: fixedDate });
  const g2 = new AbyssDomeGame({ daily: true, dailyDate: fixedDate });

  assert.equal(g1.dailyKey, '2026-12-19');
  assert.equal(g1.seed, g2.seed);
  assert.equal(g1.grid.length, WORLD.ROWS);
  assert.equal(g1.grid[0].length, WORLD.COLS);
  assert.equal(g1.relicLocations.length, WORLD.RELIC_GOAL);
  assert.deepEqual(g1.relicLocations, g2.relicLocations);

  for (let r = 0; r < WORLD.ROWS; r += 1) {
    for (let c = 0; c < WORLD.COLS; c += 1) {
      assert.equal(g1.grid[r][c].type, g2.grid[r][c].type);
      assert.equal(g1.grid[r][c].ore, g2.grid[r][c].ore);
    }
  }
});

test('drilling rock tiles breaks blocks, spawns loose ore, collects into cargo, and deposits at Dome Hopper', () => {
  const game = new AbyssDomeGame({ seed: 'drill-test-1' });
  const target = game.getTile(WORLD.SHAFT_COL - 2, 3);
  assert.equal(target.type, TILE_TYPE.ROCK);
  assert.equal(target.ore, ORE_TYPE.IRON);

  const initialIron = game.resources.iron;
  // Position miner in alcove right beside (SHAFT_COL - 2, 3) and push left
  const alcove = game.tileCenter(WORLD.SHAFT_COL - 1, 3);
  game.miner.x = alcove.x;
  game.miner.y = alcove.y;
  game.input.moveX = -1;
  game.input.moveY = 0;

  for (let i = 0; i < 90; i += 1) {
    game.step(1 / 60);
  }

  assert.equal(game.getTile(WORLD.SHAFT_COL - 2, 3).type, TILE_TYPE.EMPTY);
  assert.ok(game.tilesDug >= 1);
  assert.ok(game.miner.carrying.length >= 1 || game.looseOres.length >= 1);

  // Move miner to the newly spawned ore if not already picked up
  if (game.miner.carrying.length === 0 && game.looseOres.length > 0) {
    game.miner.x = game.looseOres[0].x;
    game.miner.y = game.looseOres[0].y;
    game.input.moveX = 0;
    game.step(1 / 60);
  }
  assert.ok(game.miner.carrying.length >= 1);

  // Return to dome hopper and deposit
  game.miner.x = WORLD.DOME_X;
  game.miner.y = -12;
  game.input.moveX = 0;
  game.input.moveY = 0;
  game.step(1 / 60);

  assert.equal(game.miner.carrying.length, 0);
  assert.ok(game.resources.iron > initialIron);
});

test('Criticism #1: Magnetic Central Shaft boosts ascent, floats tossed ore upward, and Tier-1 Haul Drone ferries loose ore', () => {
  const game = new AbyssDomeGame({ seed: 'logistics-test' });
  // Dig down central shaft to row 8
  for (let r = 0; r <= 8; r += 1) {
    game._clearTileRaw(WORLD.SHAFT_COL, r);
  }

  // Verify magnetic shaft rapid lift vs regular climb speed
  const deepY = 8 * WORLD.TILE + 18;
  game.miner.x = WORLD.DOME_X;
  game.miner.y = deepY;
  game.input.moveX = 0;
  game.input.moveY = -1;
  for (let i = 0; i < 30; i += 1) {
    game.step(1 / 60);
  }
  assert.ok(game.miner.inShaft);
  assert.ok(deepY - game.miner.y > 140, 'Magnetic shaft should rapidly propel miner upward');

  // Test Ore Toss (F) into magnetic shaft lifts ore automatically into Dome Hopper
  game.miner.x = WORLD.DOME_X;
  game.miner.y = 4 * WORLD.TILE;
  game.miner.carrying.push({ id: 9001, type: ORE_TYPE.COBALT, x: game.miner.x, y: game.miner.y });
  const prevCobalt = game.resources.cobalt;
  const tossRes = game.tossCarriedOre();
  assert.equal(tossRes.ok, true);
  assert.equal(tossRes.count, 1);
  assert.equal(game.miner.carrying.length, 0);

  game.miner.x = WORLD.DOME_X - 4 * WORLD.TILE; // move miner away so miner doesn't re-grab it
  game.input.moveX = 0;
  game.input.moveY = 0;
  for (let i = 0; i < 120; i += 1) {
    game.step(1 / 60);
  }
  assert.equal(game.resources.cobalt, prevCobalt + 1, 'Tossed ore in magnetic shaft should float up and auto-deposit');

  // Test Tier-1 Haul Drone (3 Iron) flying down dug tunnel, picking up loose ore & depositing
  game.resources.iron = 3;
  const buy = game.purchaseUpgrade('drone');
  assert.equal(buy.ok, true);
  assert.equal(game.drones.length, 1);

  // Carve side tunnel at row 6 and drop loose Iron chunk there
  game._clearTileRaw(WORLD.SHAFT_COL - 1, 6);
  game._clearTileRaw(WORLD.SHAFT_COL - 2, 6);
  const dropPos = game.tileCenter(WORLD.SHAFT_COL - 2, 6);
  game.looseOres.push({
    id: 9555,
    type: ORE_TYPE.IRON,
    x: dropPos.x,
    y: dropPos.y,
    vx: 0,
    vy: 0,
    age: 0,
    pickupLock: 0,
    claimedBy: null,
  });

  // Park miner in dome so miner doesn't touch loose ore; freeze timer so wave doesn't end during drone run
  game.miner.x = WORLD.DOME_X;
  game.miner.y = -16;
  const ironBeforeDrone = game.resources.iron;
  for (let i = 0; i < 360; i += 1) {
    game.phaseTimer = 40;
    game.step(1 / 60);
  }
  assert.equal(game.resources.iron, ironBeforeDrone + 1, 'Haul Drone should autonomously collect and deposit loose ore');
});

test('Criticism #2: Live Return ETA calculation, safety-line danger warning chime, and Emergency Warp Recall (Q)', () => {
  const game = new AbyssDomeGame({ seed: 'eta-warp-test' });
  assert.equal(game.computeReturnEta().state, 'in_dome');

  // Move miner deep underground with cargo
  game.miner.x = 3 * WORLD.TILE;
  game.miner.y = 20 * WORLD.TILE;
  game.miner.carrying.push({ id: 777, type: ORE_TYPE.COBALT, x: game.miner.x, y: game.miner.y });
  const deepEta = game.computeReturnEta();
  assert.ok(deepEta.eta > 3.0, `Expected significant return ETA at row 20, got ${deepEta.eta}`);

  // Set phaseTimer inside danger threshold (eta + 2s) and verify warning event fires once
  let warningCount = 0;
  game.onEvent((ev) => {
    if (ev.type === 'eta_warning') warningCount += 1;
  });
  game.phaseTimer = deepEta.eta + 2.0;
  game.step(1 / 60);
  assert.equal(game.lastEta.state, 'danger');
  assert.equal(warningCount, 1);

  // Trigger Emergency Warp Recall (Q): teleports miner + deposits cargo immediately
  const cobaltBefore = game.resources.cobalt;
  const warpRes = game.triggerWarpRecall();
  assert.equal(warpRes.ok, true);
  assert.equal(warpRes.deposited, 1);
  assert.equal(game.warpCharges, 0);
  assert.equal(game.isMinerInDome(), true);
  assert.equal(game.resources.cobalt, cobaltBefore + 1);

  // Second warp without upgrade fails cleanly
  const secondWarp = game.triggerWarpRecall();
  assert.equal(secondWarp.ok, false);
  assert.equal(secondWarp.reason, 'empty');
});

test('Criticism #3: Seismic Sonar Pulse (E) reveals buried ores and Relic Vault silhouettes through solid rock', () => {
  const game = new AbyssDomeGame({ seed: 'sonar-test' });
  const relic = game.relicLocations[0];
  const relicCenter = game.tileCenter(relic.c, relic.r);

  // Position miner within sonar radius of Relic #1
  game.miner.x = relicCenter.x - WORLD.TILE * 2;
  game.miner.y = relicCenter.y;
  const res = game.triggerSonar();
  assert.equal(res.ok, true);
  assert.ok(res.relicsRevealed >= 1, 'Sonar should detect nearby buried Relic Vault');
  assert.ok(game.getTile(relic.c, relic.r).sonarTimer > 5, 'Relic tile should have active sonar silhouette timer');
  assert.ok(game.sonarCooldown > 0);

  // Immediate re-trigger blocked by cooldown
  const blocked = game.triggerSonar();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'cooldown');
});

test('Criticism #4: Upgrade tree across 3 branches, dome repair, and 3-Relic Awakening Victory + Endless', () => {
  const game = new AbyssDomeGame({ seed: 'relic-victory-test' });
  game.resources.iron = 40;
  game.resources.cobalt = 20;
  game.resources.energy = 10;

  assert.equal(game.purchaseUpgrade('drill').ok, true);
  assert.equal(game.upgradeLevels.drill, 2);
  assert.equal(game.purchaseUpgrade('shield').ok, true);
  assert.ok(game.domeMaxHp > DOMES.laser.baseHp);
  assert.equal(game.purchaseUpgrade('autoturret').ok, true);
  assert.equal(game.getUpgradeStats('autoturret').turrets, 1);

  // Repair dome when damaged
  game.domeHp = 50;
  const rep = game.repairDome();
  assert.equal(rep.ok, true);
  assert.ok(game.domeHp > 50);

  // Excavate all 3 Relic Vaults -> activates 3 unique Gadgets & triggers Relic Victory!
  for (const loc of game.relicLocations) {
    const tile = game.getTile(loc.c, loc.r);
    game._breakTile(tile, false);
  }
  assert.equal(game.relicsFound, WORLD.RELIC_GOAL);
  assert.equal(game.activeGadgets.length, 3);
  assert.equal(game.status, 'victory');
  assert.equal(game.victoryReason, 'relics');

  // Continue Endless Mode seamlessly
  assert.equal(game.continueEndless(), true);
  assert.equal(game.status, 'playing');
  assert.equal(game.endlessMode, true);
});

test('Dome Defense combat works across all 3 Domes (Laser, Flak, Arc Blade) and Wave 10 Boss kill wins the run', () => {
  // 1. Laser Dome overdrive & beam kill
  const laserGame = new AbyssDomeGame({ domeId: 'laser', seed: 'combat-laser' });
  laserGame.startDefenseEarly();
  assert.equal(laserGame.phase, PHASES.DEFENSE);
  laserGame.enemies.length = 0;
  laserGame.spawnQueue.length = 0;
  const target = laserGame._spawnEnemy('swarmer', 1, 1, { x: WORLD.DOME_X, y: -200 });
  laserGame.input.aimMode = 'pointer';
  laserGame.input.aimX = target.x;
  laserGame.input.aimY = target.y;
  laserGame.input.fire = true;

  for (let i = 0; i < 80; i += 1) {
    laserGame.step(1 / 60);
  }
  assert.ok(laserGame.totalKills >= 1, 'Laser beam should destroy aimed swarmer');

  // 2. Flak Mortar AoE + knockback + Overcharge
  const flakGame = new AbyssDomeGame({ domeId: 'flak', seed: 'combat-flak' });
  flakGame.startDefenseEarly();
  flakGame.enemies.length = 0;
  flakGame.spawnQueue.length = 0;
  const bug = flakGame._spawnEnemy('charger', 1, 1, { x: WORLD.DOME_X + 180, y: -14 });
  flakGame.input.aimMode = 'pointer';
  flakGame.input.aimX = bug.x;
  flakGame.input.aimY = bug.y;
  flakGame.resources.energy = 2;
  assert.equal(flakGame.triggerOvercharge().ok, true);
  assert.equal(flakGame.projectiles.length, 5);
  for (let i = 0; i < 70; i += 1) {
    flakGame.step(1 / 60);
  }
  assert.ok(bug.hp < bug.maxHp || bug.dead, 'Flak shells should damage enemies');

  // 3. Arc Blade parries incoming acid mortar projectile & Wave 10 Leviathan Boss defeat wins!
  const arcGame = new AbyssDomeGame({ domeId: 'arc', seed: 'combat-arc' });
  arcGame.wave = WORLD.WIN_WAVE;
  arcGame.startDefenseEarly();
  arcGame.enemyProjectiles.push({
    id: 9999,
    x: WORLD.DOME_X,
    y: -130,
    vx: 0,
    vy: 60,
    gravity: 0,
    damage: 10,
    radius: 7,
    age: 0,
  });
  arcGame.input.aimMode = 'pointer';
  arcGame.input.aimX = WORLD.DOME_X;
  arcGame.input.aimY = -160;
  arcGame.step(1 / 60);
  assert.equal(arcGame.enemyProjectiles.length, 0, 'Arc Blade should automatically parry acid projectiles');

  // Spawn Wave 10 Boss (Abyss Leviathan) and kill it -> Boss Victory!
  arcGame.enemies.length = 0;
  arcGame.spawnQueue.length = 0;
  const boss = arcGame._spawnEnemy('leviathan', 1, 1);
  assert.equal(boss.boss, true);
  arcGame._damageEnemy(boss, boss.maxHp + 50, 'weapon');
  assert.equal(arcGame.status, 'victory');
  assert.equal(arcGame.victoryReason, 'boss');

  // 4. Defeat when Dome HP reaches 0
  const loseGame = new AbyssDomeGame({ seed: 'defeat-test' });
  loseGame._damageDome(9999, null);
  assert.equal(loseGame.status, 'defeat');
  assert.equal(loseGame.domeHp, 0);
});

test('localStorage persistence under abyss_dome_v1 records bestWave, bestScore, wins, relicsFound, dailyCleared', () => {
  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  let career = loadCareer(fakeStorage);
  assert.deepEqual(career, createDefaultCareer());

  const { career: updated, isNewBest } = recordRunResult(career, {
    wave: 10,
    score: 2850,
    victory: true,
    relicsFound: 3,
    daily: true,
    dailyKey: '2026-12-19',
  });
  assert.equal(isNewBest, true);
  assert.equal(saveCareer(updated, fakeStorage), true);
  assert.ok(mem.has('abyss_dome_v1'));

  const reloaded = loadCareer(fakeStorage);
  assert.equal(reloaded.bestWave, 10);
  assert.equal(reloaded.bestScore, 2850);
  assert.equal(reloaded.wins, 1);
  assert.equal(reloaded.relicsFound, 3);
  assert.equal(reloaded.dailyCleared, '2026-12-19');
  assert.equal(getDailyKey(new Date('2026-12-19T12:00:00Z')), '2026-12-19');
});

test('strict repo invariants: zero innerHTML, zero root-absolute paths, SW & cover preserved', () => {

  // Existing cover.webp must remain intact
  const coverStat = fs.statSync(path.join(GAME_ROOT, 'cover.webp'));
  assert.ok(coverStat.size > 10000, 'cover.webp must remain intact');

  const filesToScan = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'icons/icon.svg',
    'css/abyss-dome.css',
    'js/data.js',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/app.js',
  ];

  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.join(GAME_ROOT, rel), 'utf8');


    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=/.test(content), false, `Forbidden .innerHTML assignment in ${rel}`);
    }
  }

  // Verify index.html constraints
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'), 'Back link to ../../index.html required');
  assert.ok(html.includes('closedby="any"'), 'Native dialog closedby="any" required');
  assert.equal(/user-scalable\s*=\s*no/i.test(html), false, 'Must not disable viewport scaling');
  assert.equal(/maximum-scale\s*=\s*1(\.0)?/i.test(html), false, 'Must not set maximum-scale=1');
  assert.equal(/(?:href|src)=["']\/(?!\/)/.test(html), false, 'No root-absolute href/src in index.html');

  // Verify sw.js constraints
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("CACHE_PREFIX = 'abyss-dome-'"), 'SW must define CACHE_PREFIX = abyss-dome-');
  assert.equal(/\bcaches\.match\s*\(/.test(sw), false, 'SW must not use unscoped caches.match');
  assert.ok(sw.includes('./cover.webp'), 'SW must precache ./cover.webp');
  assert.ok(sw.includes('./js/data.js'), 'SW must precache ./js/data.js');
  assert.ok(sw.includes('./js/engine.js'), 'SW must precache ./js/engine.js');
  assert.ok(sw.includes('./js/render.js'), 'SW must precache ./js/render.js');
  assert.ok(sw.includes('./js/audio.js'), 'SW must precache ./js/audio.js');
  assert.ok(sw.includes('./js/app.js'), 'SW must precache ./js/app.js');
  assert.ok(sw.includes('./css/abyss-dome.css'), 'SW must precache ./css/abyss-dome.css');
  assert.ok(sw.includes('./icons/icon.svg'), 'SW must precache ./icons/icon.svg');
  assert.ok(sw.includes('./manifest.webmanifest'), 'SW must precache ./manifest.webmanifest');
});

test('Arc Blade parry emits projectile_parried with coordinates and visual/audio feedback', () => {
  const game = new AbyssDomeGame({ domeId: 'arc', seed: 'parry-event-test' });
  game.startDefenseEarly();
  game.enemies.length = 0;
  game.spawnQueue = [{ delay: 10, type: 'walker', side: 1 }];

  const parried = [];
  game.onEvent((evt) => {
    if (evt.type === 'projectile_parried') parried.push(evt);
  });

  const scoreBefore = game.score;
  game.enemyProjectiles.push({
    id: 7777,
    x: WORLD.DOME_X,
    y: -130,
    vx: 0,
    vy: 60,
    gravity: 0,
    damage: 12,
    radius: 7,
    age: 0,
  });
  game.input.aimMode = 'pointer';
  game.input.aimX = WORLD.DOME_X;
  game.input.aimY = -160;
  game.step(1 / 60);

  assert.equal(parried.length, 1);
  assert.ok(Number.isFinite(parried[0].x) && Number.isFinite(parried[0].y));
  assert.equal(game.score, scoreBefore + 10);
  assert.ok(game.explosions.some((ex) => ex.kind === 'emp_ring'));
  assert.ok(game.floatingTexts.some((ft) => ft.text.includes('弹反')));

  const audio = new AbyssDomeAudio();
  audio.playParry();
  assert.equal(audio.isMuted(), false);
});

test('Endless continuation advances past Wave 10 and updates persistent career high scores without double-counting wins', () => {
  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  const game = new AbyssDomeGame({ domeId: 'laser', seed: 'endless-persist-test' });
  game.wave = WORLD.WIN_WAVE;
  game.startDefenseEarly();
  game.enemies.length = 0;
  game.spawnQueue.length = 0;
  const boss = game._spawnEnemy('leviathan', 1, 1);
  game._damageEnemy(boss, boss.maxHp + 100, 'weapon');
  assert.equal(game.status, 'victory');

  let career = loadCareer(fakeStorage);
  career = recordRunResult(career, {
    wave: game.wave,
    score: game.score,
    victory: true,
    relicsFound: game.relicsFound,
  }).career;
  saveCareer(career, fakeStorage);

  const initialScore = game.score;
  const initialWins = career.wins;
  assert.equal(game.continueEndless(), true);
  assert.equal(game.endlessMode, true);
  assert.equal(game.status, 'playing');
  assert.equal(game.wave, WORLD.WIN_WAVE + 1);

  // Simulate reaching a higher Endless wave & score then losing
  game.wave = 14;
  game.score = initialScore + 1800;
  game._damageDome(99999, null);
  assert.equal(game.status, 'defeat');

  const afterEndless = recordRunResult(loadCareer(fakeStorage), {
    wave: game.wave,
    score: game.score,
    victory: false,
    relicsFound: 0,
  });
  saveCareer(afterEndless.career, fakeStorage);

  const reloaded = loadCareer(fakeStorage);
  assert.equal(afterEndless.isNewBest, true);
  assert.equal(reloaded.bestWave, 14);
  assert.equal(reloaded.bestScore, initialScore + 1800);
  assert.equal(reloaded.wins, initialWins);

  // Verify browser controller resets runRecorded when continuing Endless
  const appSrc = fs.readFileSync(path.join(GAME_ROOT, 'js', 'app.js'), 'utf8');
  assert.match(appSrc, /summaryEndlessBtn[\s\S]*?runRecorded\s*=\s*false/);
});

