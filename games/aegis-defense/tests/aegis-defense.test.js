import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GRID_COLS,
  GRID_ROWS,
  MAP_LIST,
  isBuildableTile,
  isPathTile,
  samplePathAtDistance,
  tileKey,
  tileToWorld,
} from '../js/maps.js';
import {
  AegisDefenseGame,
  HANDCRAFTED_WAVES,
  MAX_CAMPAIGN_WAVES,
  ORBITAL_STRIKE_CONFIG,
  SELL_REFUND_RATE,
  TOWER_DEFS,
  getTowerStats,
  getWaveSpec,
} from '../js/engine.js';
import { renderGame } from '../js/render.js';
import { AegisAudio } from '../js/audio.js';
import {
  STORAGE_KEY,
  createDefaultProgress,
  loadProgress,
  recordRunProgress,
  saveProgress,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_DIR = path.resolve(__dirname, '..');

function findFirstBuildableTile(map) {
  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      if (isBuildableTile(map, col, row)) return { col, row };
    }
  }
  throw new Error(`No buildable tile on map ${map.id}`);
}

function findPrimeBuildTile(map) {
  return map.primePads[0] || findFirstBuildableTile(map);
}

test('all 3 maps have valid orthogonal non-overlapping in-bounds paths and clean buildable tile helpers', () => {
  assert.equal(MAP_LIST.length, 3);
  assert.deepEqual(
    MAP_LIST.map((m) => m.name),
    ['矿脉峡谷', '双子星桥', '熔岩枢纽']
  );

  for (const map of MAP_LIST) {
    assert.ok(map.waypoints.length >= 5, `${map.id} should have multiple waypoints`);
    assert.ok(map.pathTiles.length >= 22, `${map.id} should have sufficient path length`);

    const seen = new Set();
    for (let i = 0; i < map.waypoints.length; i++) {
      const wp = map.waypoints[i];
      assert.ok(wp.col >= 0 && wp.col < GRID_COLS, `${map.id} wp col in bounds`);
      assert.ok(wp.row >= 0 && wp.row < GRID_ROWS, `${map.id} wp row in bounds`);
      if (i > 0) {
        const prev = map.waypoints[i - 1];
        const sameCol = wp.col === prev.col;
        const sameRow = wp.row === prev.row;
        assert.ok(sameCol !== sameRow, `${map.id} segment ${i - 1}->${i} must be strictly orthogonal`);
      }
    }

    // Verify exact tile expansion has zero overlaps
    let expectedCount = 1;
    seen.add(tileKey(map.waypoints[0].col, map.waypoints[0].row));
    for (let i = 1; i < map.waypoints.length; i++) {
      const a = map.waypoints[i - 1];
      const b = map.waypoints[i];
      const dc = Math.sign(b.col - a.col);
      const dr = Math.sign(b.row - a.row);
      const steps = Math.max(Math.abs(b.col - a.col), Math.abs(b.row - a.row));
      for (let s = 1; s <= steps; s++) {
        const key = tileKey(a.col + dc * s, a.row + dr * s);
        assert.equal(seen.has(key), false, `${map.id} path must not self-overlap at ${key}`);
        seen.add(key);
        expectedCount++;
      }
    }
    assert.equal(map.pathTiles.length, expectedCount);

    // Every tile in 16x10 is exclusively path OR buildable
    for (let row = 0; row < GRID_ROWS; row++) {
      for (let col = 0; col < GRID_COLS; col++) {
        const onPath = isPathTile(map, col, row);
        const buildable = isBuildableTile(map, col, row);
        assert.notEqual(onPath, buildable, `${map.id} (${col},${row}) must be path XOR buildable`);
      }
    }

    const startPt = samplePathAtDistance(map, 0);
    const endPt = samplePathAtDistance(map, map.totalLength);
    assert.equal(startPt.finished, false);
    assert.equal(endPt.finished, true);
    assert.deepEqual(
      { x: startPt.x, y: startPt.y },
      tileToWorld(map.spawnTile.col, map.spawnTile.row)
    );
    assert.deepEqual(
      { x: endPt.x, y: endPt.y },
      tileToWorld(map.baseTile.col, map.baseTile.row)
    );
  }
});

test('tower placement deducts credits, rejects path tiles, occupied tiles, and insufficient funds', () => {
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  const initialCredits = game.credits;
  const pathTile = game.map.pathTiles[3];
  const buildTile = findPrimeBuildTile(game.map);

  // Reject building on path
  const onPath = game.buildTower('railgun', pathTile.col, pathTile.row);
  assert.equal(onPath.ok, false);
  assert.equal(onPath.reason, 'blocked_tile');
  assert.equal(game.credits, initialCredits);

  // Valid build deducts exact cost
  const placed = game.buildTower('railgun', buildTile.col, buildTile.row);
  assert.equal(placed.ok, true);
  assert.equal(game.credits, initialCredits - TOWER_DEFS.railgun.cost);
  assert.equal(game.towers.length, 1);

  // Reject building on occupied tile
  const dup = game.buildTower('cryo', buildTile.col, buildTile.row);
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'blocked_tile');

  // Reject building when credits insufficient
  game.credits = 20;
  const secondTile = findFirstBuildableTile(game.map);
  const broke = game.buildTower('mortar', secondTile.col, secondTile.row);
  assert.equal(broke.ok, false);
  assert.equal(broke.reason, 'insufficient_credits');
});

test('undefended wave enemies march to base and leak, while defended wave kills award bounty and wave clear bonus', () => {
  // 1. Undefended leak test
  const leakGame = new AegisDefenseGame({ mapId: 'magma_core' });
  const livesBefore = leakGame.lives;
  const waveRes = leakGame.startNextWave();
  assert.equal(waveRes.ok, true);
  assert.equal(waveRes.wave, 1);

  for (let i = 0; i < 600; i++) {
    leakGame.step(0.1);
    if (leakGame.lives < livesBefore) break;
  }
  assert.ok(leakGame.lives < livesBefore, 'undefended enemies must leak into base core');
  const leakEvents = leakGame.drainEvents();
  assert.ok(leakEvents.some((e) => e.type === 'enemy_leak'));

  // 2. Defended kill + bounty + wave clear test
  const defGame = new AegisDefenseGame({ mapId: 'canyon' });
  defGame.credits = 500;
  // Build railgun + tesla near central choke pads
  const pads = defGame.map.primePads.slice(0, 3);
  assert.equal(defGame.buildTower('railgun', pads[0].col, pads[0].row).ok, true);
  assert.equal(defGame.buildTower('tesla', pads[1].col, pads[1].row).ok, true);
  assert.equal(defGame.buildTower('railgun', pads[2].col, pads[2].row).ok, true);
  const creditsAfterBuild = defGame.credits;
  defGame.drainEvents();

  assert.equal(defGame.startNextWave().ok, true);
  for (let i = 0; i < 600 && defGame.waveActive; i++) {
    defGame.step(0.1);
  }
  assert.equal(defGame.waveActive, false, 'defenses should clear Wave 1');
  assert.equal(defGame.lives, defGame.maxLives, 'no enemies should leak');
  assert.ok(defGame.kills >= 9, 'all Wave 1 enemies should be killed');
  assert.ok(defGame.credits > creditsAfterBuild + 80, 'kills + wave clear bonus should award credits');

  const events = defGame.drainEvents();
  assert.ok(events.some((e) => e.type === 'enemy_kill'));
  assert.ok(events.some((e) => e.type === 'wave_clear'));

  // Calling next wave early immediately during bonus window awards bonus energy
  const earlyBonusPreview = defGame.getEarlyCallBonus();
  assert.ok(earlyBonusPreview > 0, 'early call bonus should be positive after clearing wave');
  const creditsBeforeWave2 = defGame.credits;
  const w2 = defGame.startNextWave();
  assert.equal(w2.ok, true);
  assert.equal(w2.earlyBonus, earlyBonusPreview);
  assert.equal(defGame.credits, creditsBeforeWave2 + earlyBonusPreview);
});

test('Lv.2 and Lv.3 branching upgrades work cleanly and unlock distinct specializations', () => {
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  game.credits = 1500;

  const padA = game.map.primePads[0];
  const padB = game.map.primePads[1];
  const tA = game.buildTower('railgun', padA.col, padA.row).tower;
  const tB = game.buildTower('railgun', padB.col, padB.row).tower;

  // Upgrade to Lv.2
  const up2 = game.upgradeTower(tA.id);
  assert.equal(up2.ok, true);
  assert.equal(tA.level, 2);

  // Lv.2 -> Lv.3 without branch is rejected
  const missingBranch = game.upgradeTower(tA.id);
  assert.equal(missingBranch.ok, false);
  assert.equal(missingBranch.reason, 'branch_required');

  // Branch A: Gatling Storm
  const up3A = game.upgradeTower(tA.id, 'A');
  assert.equal(up3A.ok, true);
  assert.equal(tA.level, 3);
  assert.equal(tA.branch, 'A');
  assert.equal(getTowerStats(tA).name, '加特林风暴');

  // Cannot upgrade past Lv.3
  const pastMax = game.upgradeTower(tA.id, 'B');
  assert.equal(pastMax.ok, false);
  assert.equal(pastMax.reason, 'max_level');

  // Branch B: Armor Piercer
  assert.equal(game.upgradeTower(tB.id).ok, true);
  assert.equal(game.upgradeTower(tB.id, 'B').ok, true);
  assert.equal(getTowerStats(tB).name, '穿甲重炮');
  assert.ok(getTowerStats(tA).fireRate > getTowerStats(tB).fireRate * 3, 'Gatling fire rate far exceeds Piercer');
  assert.ok(getTowerStats(tB).armorPierce >= 0.85, 'Piercer has 85%+ armor pierce');
});

test('Cryo beacon slows enemies, Lv.3B Brittle Field grants +35% damage vulnerability, and Lv.3A freezes', () => {
  // 1. Slow + Brittle Field (+35% damage)
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  game.credits = 1000;
  // Place cryo right beside first straight segment (col 2, row 1 is above road row 2)
  const cryo = game.buildTower('cryo', 2, 1).tower;
  assert.equal(game.upgradeTower(cryo.id).ok, true);
  assert.equal(game.upgradeTower(cryo.id, 'B').ok, true);
  assert.equal(getTowerStats(cryo).name, '脆化力场');

  const enemy = game._spawnEnemy({ type: 'crab', hpScale: 3, distance: 100 });
  const unbuffedDist = 100;
  // Step once to let cryo pulse hit
  game.step(0.05);
  assert.ok(enemy.slowTimer > 0 && enemy.slowFactor >= 0.5, 'cryo pulse should slow enemy');
  assert.ok(enemy.vulnTimer > 0 && Math.abs(enemy.vulnBonus - 0.35) < 1e-6, 'Brittle Field should apply +35% vulnerability');

  // Verify slowed movement speed is significantly reduced vs baseSpeed
  const distBefore = enemy.distance;
  game.step(0.5);
  const moved = enemy.distance - distBefore;
  assert.ok(moved < enemy.baseSpeed * 0.55, `slowed enemy moved ${moved}px, expected < ${enemy.baseSpeed * 0.55}px`);

  // Verify +35% damage multiplier on subsequent hit
  const controlGame = new AegisDefenseGame({ mapId: 'canyon' });
  const controlEnemy = controlGame._spawnEnemy({ type: 'trooper', hpScale: 5, distance: unbuffedDist });
  const testEnemy = game._spawnEnemy({ type: 'trooper', hpScale: 5, distance: 100 });
  testEnemy.vulnBonus = 0.35;
  testEnemy.vulnTimer = 3.0;

  const baseHit = controlGame._damageEnemy(controlEnemy, 100, { armorPierce: 1 });
  const brittleHit = game._damageEnemy(testEnemy, 100, { armorPierce: 1 });
  assert.ok(Math.abs(brittleHit.dealt - baseHit.dealt * 1.35) < 0.01, 'Brittle Field must amplify incoming damage by +35%');

  // 2. Lv.3A Absolute Zero deep freezes every 3rd pulse
  const freezeGame = new AegisDefenseGame({ mapId: 'canyon' });
  freezeGame.credits = 1000;
  const fCryo = freezeGame.buildTower('cryo', 2, 1).tower;
  assert.equal(freezeGame.upgradeTower(fCryo.id).ok, true);
  assert.equal(freezeGame.upgradeTower(fCryo.id, 'A').ok, true);
  assert.equal(getTowerStats(fCryo).name, '绝对零度');

  const target = freezeGame._spawnEnemy({ type: 'crab', hpScale: 10, distance: 70 });
  let froze = false;
  for (let i = 0; i < 80; i++) {
    freezeGame.step(0.05);
    if (target.freezeTimer > 0) {
      froze = true;
      break;
    }
  }
  assert.equal(froze, true, 'Absolute Zero must trigger deep freeze on 3rd pulse');
});

test('Beam tower ramps DPS exponentially on locked Boss and Lv.3B splits beam to 2nd target', () => {
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  game.credits = 1200;
  const beam = game.buildTower('beam', 2, 1).tower;
  assert.equal(game.upgradeTower(beam.id).ok, true);
  assert.equal(game.upgradeTower(beam.id, 'A').ok, true);
  assert.equal(getTowerStats(beam).name, '熔核光束');

  const boss = game._spawnEnemy({ type: 'boss', hpScale: 5, shieldScale: 0, distance: 90 });
  boss.baseSpeed = 0; // pin in range to measure pure ramp curve

  const hp0 = boss.hp;
  game.step(1.0);
  const dmgFirstSec = hp0 - boss.hp;
  const ramp1 = beam.beamRamp;

  const hp1 = boss.hp;
  game.step(1.0);
  const hp2 = boss.hp;
  game.step(1.0);
  const dmgThirdSec = hp2 - boss.hp;
  const ramp3 = beam.beamRamp;

  assert.ok(ramp1 > 1.2 && ramp3 > ramp1, `beam ramp should grow monotonically (${ramp1} -> ${ramp3})`);
  assert.ok(dmgThirdSec > dmgFirstSec * 1.5, `3rd second beam dmg (${dmgThirdSec}) should vastly exceed 1st second (${dmgFirstSec})`);
  assert.ok(ramp3 <= 3.01 && ramp3 >= 2.6, 'Lv.3A Meltdown ramps toward 3x max');

  // Lv.3B Dual Refraction splits to 2nd enemy
  const splitGame = new AegisDefenseGame({ mapId: 'canyon' });
  splitGame.credits = 1200;
  const splitBeam = splitGame.buildTower('beam', 2, 1).tower;
  assert.equal(splitGame.upgradeTower(splitBeam.id).ok, true);
  assert.equal(splitGame.upgradeTower(splitBeam.id, 'B').ok, true);
  const e1 = splitGame._spawnEnemy({ type: 'crab', hpScale: 4, distance: 90 });
  const e2 = splitGame._spawnEnemy({ type: 'crab', hpScale: 4, distance: 120 });
  const hp1Before = e1.hp;
  const hp2Before = e2.hp;
  splitGame.step(0.2);
  assert.equal(splitBeam.activeBeams.length, 2, 'Dual Refraction should emit 2 simultaneous beams');
  assert.ok(e1.hp < hp1Before && e2.hp < hp2Before, 'both primary and secondary targets should take beam damage');
});

test('Mortar Lv.3A spawns cluster bomblets, Mortar Lv.3B creates burn zone, and Splitter splits into 2 scouts', () => {
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  game.credits = 2000;
  const mA = game.buildTower('mortar', 2, 1).tower;
  assert.equal(game.upgradeTower(mA.id).ok, true);
  assert.equal(game.upgradeTower(mA.id, 'A').ok, true);

  const mB = game.buildTower('mortar', 3, 1).tower;
  assert.equal(game.upgradeTower(mB.id).ok, true);
  assert.equal(game.upgradeTower(mB.id, 'B').ok, true);

  const splitter = game._spawnEnemy({ type: 'splitter', hpScale: 0.6, distance: 110 });
  assert.ok(splitter);

  let sawBomblets = false;
  let sawBurnZone = false;
  let sawSplit = false;
  for (let i = 0; i < 40; i++) {
    game.step(0.05);
    if (game.bomblets.length > 0) sawBomblets = true;
    if (game.burnZones.length > 0) sawBurnZone = true;
    const evs = game.drainEvents();
    if (evs.some((e) => e.type === 'enemy_split')) sawSplit = true;
  }
  assert.equal(sawBomblets, true, 'Mortar Lv.3A Cluster should spawn secondary bomblets');
  assert.equal(sawBurnZone, true, 'Mortar Lv.3B Thermite should spawn persistent burning zone');
  assert.equal(sawSplit, true, 'Splitter death should emit enemy_split and spawn 2 scouts');
});

test('Orbital Strike deals massive AoE kills, stuns survivors, and enforces 22s cooldown', () => {
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  const e1 = game._spawnEnemy({ type: 'scout', hpScale: 1, distance: 120 });
  const e2 = game._spawnEnemy({ type: 'scout', hpScale: 1, distance: 135 });
  const boss = game._spawnEnemy({ type: 'boss', hpScale: 2, shieldScale: 0, distance: 125 });

  const res = game.triggerOrbitalStrike(e1.x, e1.y);
  assert.equal(res.ok, true);
  assert.equal(res.hits, 3);
  assert.equal(res.kills, 2, 'scouts inside blast radius should be obliterated');
  assert.ok(e1.dead && e2.dead);
  assert.ok(!boss.dead && boss.stunTimer > 0, 'surviving boss should be stunned');
  assert.equal(game.orbitalCooldown, ORBITAL_STRIKE_CONFIG.cooldown);

  // Immediate recast blocked by cooldown
  const blocked = game.triggerOrbitalStrike(boss.x, boss.y);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'cooldown');

  // After 22s, ready again
  game.step(ORBITAL_STRIKE_CONFIG.cooldown);
  assert.equal(game.orbitalCooldown, 0);
});

test('sellTower refunds 100% before Wave 1 starts and exact 75% once waves begin', () => {
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  game.credits = 500;
  const tile = findPrimeBuildTile(game.map);
  const preWaveTower = game.buildTower('railgun', tile.col, tile.row).tower;
  const creditsAfterBuild = game.credits;
  assert.equal(game.wave, 0);
  assert.equal(game.getSellRefund(preWaveTower), TOWER_DEFS.railgun.cost);
  const preSold = game.sellTower(preWaveTower.id);
  assert.equal(preSold.ok, true);
  assert.equal(preSold.refund, TOWER_DEFS.railgun.cost);
  assert.equal(game.credits, creditsAfterBuild + TOWER_DEFS.railgun.cost);
  assert.equal(game.canBuildAt(tile.col, tile.row), true, 'sold Wave-0 tile must be buildable again');

  // Once Wave 1 starts, selling refunds 75% of totalSpent
  const tower = game.buildTower('tesla', tile.col, tile.row).tower;
  assert.equal(game.upgradeTower(tower.id).ok, true);
  assert.equal(game.upgradeTower(tower.id, 'B').ok, true);
  assert.equal(game.startNextWave().ok, true);
  assert.equal(game.wave, 1);

  const expectedSpent =
    TOWER_DEFS.tesla.cost +
    TOWER_DEFS.tesla.levels[1].cost +
    TOWER_DEFS.tesla.branches.B.cost;
  assert.equal(tower.totalSpent, expectedSpent);

  const creditsBeforeSell = game.credits;
  const sold = game.sellTower(tower.id);
  const expectedRefund = Math.round(expectedSpent * SELL_REFUND_RATE);
  assert.equal(sold.ok, true);
  assert.equal(sold.refund, expectedRefund);
  assert.equal(game.credits, creditsBeforeSell + expectedRefund);
  assert.equal(game.canBuildAt(tile.col, tile.row), true, 'sold tile must be buildable again');
});

test('target priority modes (first, strong, weak) select expected enemy', () => {
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  game.credits = 500;
  const tower = game.buildTower('railgun', 2, 1).tower;

  const frontWeak = game._spawnEnemy({ type: 'scout', hpScale: 1, distance: 150 });
  const midStrong = game._spawnEnemy({ type: 'crab', hpScale: 4, distance: 100 });
  frontWeak.hp = 15;
  midStrong.hp = 600;

  assert.equal(game.setTargeting(tower.id, 'first').ok, true);
  assert.equal(game._selectTarget(tower, 160).id, frontWeak.id);

  assert.equal(game.setTargeting(tower.id, 'strong').ok, true);
  assert.equal(game._selectTarget(tower, 160).id, midStrong.id);

  assert.equal(game.setTargeting(tower.id, 'weak').ok, true);
  assert.equal(game._selectTarget(tower, 160).id, frontWeak.id);
});

test('victory on Wave 20 awards stars, supports Endless Wave 21+, and gameover triggers at 0 lives', () => {
  assert.equal(HANDCRAFTED_WAVES.length, MAX_CAMPAIGN_WAVES);
  for (const w of [5, 10, 15, 20]) {
    assert.equal(getWaveSpec(w).isBossWave, true, `Wave ${w} must be a Boss wave`);
  }

  // Victory + Endless
  const winGame = new AegisDefenseGame({ mapId: 'canyon' });
  winGame.wave = MAX_CAMPAIGN_WAVES;
  winGame.waveActive = true;
  winGame.spawnQueue = [];
  winGame.enemies = [];
  winGame.lives = 19;
  winGame.step(0.05);

  assert.equal(winGame.status, 'victory');
  assert.equal(winGame.stars, 3);
  assert.ok(winGame.drainEvents().some((e) => e.type === 'victory'));

  assert.equal(winGame.continueEndless().ok, true);
  assert.equal(winGame.status, 'playing');
  assert.equal(winGame.endless, true);
  const w21 = winGame.startNextWave();
  assert.equal(w21.ok, true);
  assert.equal(w21.wave, 21);

  // Game Over when lives reach 0
  const loseGame = new AegisDefenseGame({ mapId: 'twin_bridge' });
  loseGame.lives = 1;
  loseGame._spawnEnemy({ type: 'scout', hpScale: 1, distance: loseGame.map.totalLength - 2 });
  loseGame.step(0.1);
  assert.equal(loseGame.lives, 0);
  assert.equal(loseGame.status, 'gameover');
  assert.ok(loseGame.drainEvents().some((e) => e.type === 'gameover'));
});

test('localStorage persistence helpers, headless render/audio smoke, and static hygiene checks pass', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };

  let prog = loadProgress(mockStorage);
  assert.deepEqual(prog, createDefaultProgress());

  const rec = recordRunProgress(prog, { mapId: 'canyon', wave: 20, score: 12400, stars: 3, cleared: true });
  assert.equal(rec.isNewRecord, true);
  assert.equal(saveProgress(rec.progress, mockStorage), true);
  assert.ok(store.has(STORAGE_KEY));

  const reloaded = loadProgress(mockStorage);
  assert.equal(reloaded.bestWaves.canyon, 20);
  assert.equal(reloaded.mapStars.canyon, 3);
  assert.deepEqual(reloaded.clearedMaps, ['canyon']);
  assert.equal(reloaded.bestScore, 12400);

  // Smoke check audio & renderer with stub context
  const audio = new AegisAudio();
  assert.equal(audio.toggleMute(), true);
  const noop = () => {};
  const stubCtx = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return () => ({ addColorStop: noop });
      }
      return noop;
    },
  });
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  const pad = findPrimeBuildTile(game.map);
  game.buildTower('railgun', pad.col, pad.row);
  game.startNextWave();
  game.step(0.5);
  renderGame(stubCtx, game.getSnapshot(), { selectedTowerId: game.towers[0].id, selectedTowerRange: 145 });

  // Static check: zero .innerHTML = ""
  const checkFiles = [
    'index.html',
    'css/aegis-defense.css',
    'icons/icon.svg',
    'manifest.webmanifest',
    'sw.js',
    'js/maps.js',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/app.js',
  ];
  for (const rel of checkFiles) {
    const content = fs.readFileSync(path.join(GAME_DIR, rel), 'utf8');
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(content), false, `${rel} must not use .innerHTML = ""`);
    }
  }
});

test('recommended defense pays normal costs once and clears the first wave on every map', () => {
  for (const map of MAP_LIST) {
    const game = new AegisDefenseGame({ mapId: map.id });
    assert.equal(game.deployStarterDefense(), true);
    assert.equal(game.credits, map.startCredits - 135);
    assert.deepEqual(game.towers.map(tower => tower.type), ['railgun', 'cryo']);
    assert.equal(game.deployStarterDefense(), false);
    game.startNextWave();
    for (let frame = 0; frame < 3000 && game.waveActive; frame++) game.step(1 / 60);
    assert.equal(game.wave, 1);
    assert.equal(game.waveActive, false);
    assert.equal(game.lives, map.startLives);
  }
});

test('Endless mode progresses across multiple waves with escalating HP scale and 5-wave Boss cadence', () => {
  const game = new AegisDefenseGame({ mapId: 'canyon' });
  game.wave = MAX_CAMPAIGN_WAVES;
  game.waveActive = true;
  game.spawnQueue = [];
  game.enemies = [];
  game.step(0.05);
  assert.equal(game.status, 'victory');

  assert.equal(game.continueEndless().ok, true);
  assert.equal(game.endless, true);
  assert.equal(game.status, 'playing');

  let prevScale = getWaveSpec(MAX_CAMPAIGN_WAVES).hpScale;
  for (let expectedWave = 21; expectedWave <= 25; expectedWave++) {
    const spec = getWaveSpec(expectedWave);
    assert.ok(spec.hpScale > prevScale, `Wave ${expectedWave} hpScale must escalate`);
    prevScale = spec.hpScale;
    assert.equal(spec.isBossWave, expectedWave % 5 === 0);

    const startRes = game.startNextWave();
    assert.equal(startRes.ok, true);
    assert.equal(startRes.wave, expectedWave);
    assert.equal(startRes.isBossWave, expectedWave % 5 === 0);

    // Clear current Endless wave and confirm status remains playing (never re-triggers campaign victory)
    game.spawnQueue = [];
    game.enemies = [];
    game.step(0.05);
    assert.equal(game.waveActive, false);
    assert.equal(game.status, 'playing');
  }

  // Wave 30 (extra=10) scales to double bosses
  const w30 = getWaveSpec(30);
  assert.equal(w30.isBossWave, true);
  assert.equal(w30.groups.find((g) => g.type === 'boss')?.count, 2);
});

