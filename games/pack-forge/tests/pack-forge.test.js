import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BASE_STAMINA_REGEN,
  COMMANDERS,
  GRID_COLS,
  GRID_ROWS,
  ITEMS,
  ITEM_LIST,
  RECIPES,
  REROLL_COST,
  RIVALS,
  VICTORY_WINS,
} from '../js/data.js';
import {
  BattleSession,
  PackForgeGame,
  canApplyBag,
  canPlaceItem,
  computeBuildStats,
  computeStaminaTelemetry,
  countUnlockedCells,
  createFullUnlockedGrid,
  createInitialUnlockedGrid,
  findSynthesisPairs,
  getBlueprintStatuses,
  getItemFootprint,
  getItemStarCells,
  getMissingBaseIngredients,
  getRotatedShape,
  getSellValue,
  getShopWeights,
  simulateBattle,
} from '../js/engine.js';
import { PackForgeAudio } from '../js/audio.js';
import {
  STORAGE_KEY,
  createDefaultCareer,
  isDailyCleared,
  loadCareer,
  recordRunResult,
  saveCareer,
} from '../js/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_DIR = path.resolve(__dirname, '..');

test('Node imports all modules cleanly and audio synthesizer is Node-safe', () => {
  const audio = new PackForgeAudio();
  assert.equal(audio.isMuted(), false);
  audio.playSnap(true);
  audio.playRotate();
  audio.playForge();
  audio.playHit(true, true);
  audio.playShield();
  audio.playHeal();
  audio.playStatus('burn');
  audio.playStatus('frost');
  audio.playStatus('poison');
  audio.playVictory();
  audio.setMuted(true);
  assert.equal(audio.isMuted(), true);
});

test('Data catalog integrity: 28+ modules, 12+ recipes, 3 commanders, 10 rivals, zero self-overlapping stars or starter/rival collisions', () => {
  assert.ok(ITEM_LIST.length >= 28, `Expected >= 28 modules, got ${ITEM_LIST.length}`);
  assert.ok(RECIPES.length >= 12, `Expected >= 12 synthesis recipes, got ${RECIPES.length}`);
  assert.equal(COMMANDERS.length, 3);
  assert.equal(RIVALS.length, 10);

  // Verify no star offset overlaps the module's own cells in any rotation
  for (const item of ITEM_LIST) {
    for (let rot = 0; rot < 4; rot += 1) {
      const shape = getRotatedShape(item, rot);
      const cellKeys = new Set(shape.cells.map(([x, y]) => `${x},${y}`));
      assert.equal(cellKeys.size, item.cells.length, `Duplicate cell in ${item.id} rot=${rot}`);
      for (const st of shape.stars) {
        assert.ok(
          !cellKeys.has(`${st.dx},${st.dy}`),
          `Star (${st.dx},${st.dy}) overlaps own cell on ${item.id} rot=${rot}`
        );
      }
    }
  }

  // Verify every recipe's ingredients and result exist
  for (const recipe of RECIPES) {
    assert.equal(recipe.ingredients.length, 2);
    for (const ing of recipe.ingredients) {
      assert.ok(ITEMS[ing], `Missing ingredient ${ing} in recipe ${recipe.id}`);
    }
    assert.ok(ITEMS[recipe.result], `Missing result ${recipe.result} in recipe ${recipe.id}`);
  }

  // Verify all 3 commanders' starter gear fits cleanly inside initial 5x4 unlocked center
  const initialGrid = createInitialUnlockedGrid();
  assert.equal(countUnlockedCells(initialGrid), 20);
  for (const cmd of COMMANDERS) {
    const placed = [];
    for (const entry of cmd.starterItems) {
      const check = canPlaceItem(initialGrid, placed, entry.itemId, entry.x, entry.y, entry.rotation);
      assert.equal(check.valid, true, `Commander ${cmd.id} starter ${entry.itemId} invalid: ${check.reason}`);
      placed.push({ instanceId: `s_${placed.length}`, ...entry });
    }
  }

  // Verify all 10 rival templates have zero collisions and stay within 8x6 bounds
  const fullGrid = createFullUnlockedGrid();
  for (const rival of RIVALS) {
    const placed = [];
    for (const entry of rival.items) {
      const check = canPlaceItem(fullGrid, placed, entry.itemId, entry.x, entry.y, entry.rotation);
      assert.equal(
        check.valid,
        true,
        `Rival round ${rival.round} (${rival.name}) item ${entry.itemId} invalid: ${check.reason}`
      );
      placed.push({ instanceId: `r_${placed.length}`, ...entry });
    }
  }
});

test('Polyomino rotation, L-shape corner tucking, and bag expansion up to 48 cells', () => {
  // 1x3 spear rotates to 3x1 and returns cleanly after 4 rotations
  const s0 = getRotatedShape('rail_spear', 0);
  const s1 = getRotatedShape('rail_spear', 1);
  const s4 = getRotatedShape('rail_spear', 4);
  assert.equal(s0.width, 1);
  assert.equal(s0.height, 3);
  assert.equal(s1.width, 3);
  assert.equal(s1.height, 1);
  assert.deepEqual(s4.cells, s0.cells);
  assert.deepEqual(s4.stars, s0.stars);

  // L-shape inner corner tucking: flame_nozzle at (1,1) occupies (1,1),(1,2),(2,2), leaving (2,1) free!
  const unlocked = createInitialUnlockedGrid();
  const nozzle = { instanceId: 'n1', itemId: 'flame_nozzle', x: 1, y: 1, rotation: 0 };
  const tuckCheck = canPlaceItem(unlocked, [nozzle], 'whetstone_gem', 2, 1, 0);
  assert.equal(tuckCheck.valid, true, '1x1 gem should tuck cleanly into L-shape elbow');
  const overlapCheck = canPlaceItem(unlocked, [nozzle], 'whetstone_gem', 2, 2, 0);
  assert.equal(overlapCheck.valid, false);
  assert.equal(overlapCheck.reason, 'collision');

  // Locked cell rejection
  const lockedCheck = canPlaceItem(unlocked, [], 'whetstone_gem', 0, 0, 0);
  assert.equal(lockedCheck.valid, false);
  assert.equal(lockedCheck.reason, 'locked_cell');

  // Bag expansion: pouch_2x2 adjacent to unlocked center expands cells
  const badBag = canApplyBag(unlocked, 'pouch_2x2', 1, 1, 0); // entirely already unlocked
  assert.equal(badBag.valid, false);
  assert.equal(badBag.reason, 'no_locked_cells');

  const goodBag = canApplyBag(unlocked, 'pouch_2x2', 0, 0, 0); // unlocks (0,0),(1,0),(0,1) while touching (1,1)
  assert.equal(goodBag.valid, true);
  assert.equal(goodBag.newCells.length, 3);

  const longBag = canApplyBag(unlocked, 'pouch_1x3', 6, 1, 0); // col 6 touches unlocked col 5!
  assert.equal(longBag.valid, true);
  assert.equal(longBag.newCells.length, 3);
});

test('Star adjacency synergies boost stats, respect rotation, and prevent multi-cell double-dipping', () => {
  // Whetstone boosts adjacent pulse_dagger (+3 dmg, +5% crit)
  const items = [
    { instanceId: 'd1', itemId: 'pulse_dagger', x: 2, y: 1, rotation: 0 },
    { instanceId: 'w1', itemId: 'whetstone_gem', x: 3, y: 1, rotation: 0 },
    { instanceId: 'c1', itemId: 'cryo_cell', x: 1, y: 1, rotation: 0 },
  ];
  const build = computeBuildStats(items, 'volt_striker');
  const dagger = build.itemStats.d1;
  // Base 6 + 3 (whetstone) = 9
  assert.equal(dagger.damage, 9);
  // Base 10% + 15% (volt_striker) + 5% (whetstone) = 30%
  assert.equal(dagger.critChance, 0.3);
  // Cryo capacitor grants +25% speed -> effectiveCd = 1.8 / 1.25 = 1.44
  assert.equal(dagger.speedMult, 1.25);
  assert.equal(dagger.effectiveCd, 1.44);
  assert.ok(build.links.length >= 2);

  // Vampire fang grants lifesteal to starred weapon
  const vampBuild = computeBuildStats(
    [
      { instanceId: 'd1', itemId: 'pulse_dagger', x: 2, y: 1, rotation: 0 },
      { instanceId: 'v1', itemId: 'vampire_fang', x: 3, y: 1, rotation: 0 },
    ],
    null
  );
  assert.equal(vampBuild.itemStats.d1.lifesteal, 0.22);
  assert.equal(vampBuild.itemStats.d1.damage, 8);

  // Deduplication: aegis_matrix has TWO top stars (0,-1) and (1,-1); placing ONE 2x2 light_shield above it
  // should only buff aegis_matrix ONCE for that shield, not twice!
  const dedupBuild = computeBuildStats(
    [
      { instanceId: 'aeg', itemId: 'aegis_matrix', x: 2, y: 2, rotation: 0 },
      { instanceId: 'shd', itemId: 'light_shield', x: 2, y: 0, rotation: 0 },
    ],
    null
  );
  assert.equal(dedupBuild.itemStats.aeg.block, 15 + 4);

  // Rotating rail_spear moves its front star from (x, y-1) to (x+3, y) at rot=1
  const spearStarsRot0 = getItemStarCells('rail_spear', 2, 2, 0);
  const spearStarsRot1 = getItemStarCells('rail_spear', 2, 2, 1);
  assert.deepEqual({ x: spearStarsRot0[0].x, y: spearStarsRot0[0].y }, { x: 2, y: 1 });
  assert.deepEqual({ x: spearStarsRot1[0].x, y: spearStarsRot1[0].y }, { x: 5, y: 2 });
});

test('All 12 adjacent synthesis recipes detect & forge cleanly (including Tier-2 Astral Twinblades)', () => {
  const fullGrid = createFullUnlockedGrid();

  for (const recipe of RECIPES) {
    const game = new PackForgeGame();
    game.state.unlocked = fullGrid;
    const [ingA, ingB] = recipe.ingredients;
    const cellsA = getItemFootprint(ingA, 1, 1, 0);
    // Pick the rightmost cell of ingA and place ingB directly to its right so even L-shapes are orthogonally adjacent
    const rightCell = cellsA.reduce((best, c) => (c.x > best.x ? c : best), cellsA[0]);
    game.state.gridItems = [
      { instanceId: 'a1', itemId: ingA, x: 1, y: 1, rotation: 0 },
      { instanceId: 'b1', itemId: ingB, x: rightCell.x + 1, y: rightCell.y, rotation: 0 },
    ];

    const pairs = findSynthesisPairs(game.state.gridItems, game.state.unlocked);
    assert.equal(pairs.length, 1, `Recipe ${recipe.id} should be detected when adjacent`);
    assert.equal(pairs[0].recipe.id, recipe.id);

    const forged = game.forgeAllReady();
    assert.equal(forged.length, 1, `Recipe ${recipe.id} should forge`);
    assert.equal(forged[0].resultDef.id, recipe.result);
    assert.equal(game.state.gridItems.length, 1);
    assert.equal(game.state.gridItems[0].itemId, recipe.result);
  }

  // Non-adjacent pair should NOT forge, and blueprint status should report 'owned_both'
  const game = new PackForgeGame();
  game.state.gridItems = [
    { instanceId: 'a1', itemId: 'pulse_dagger', x: 1, y: 1, rotation: 0 },
    { instanceId: 'b1', itemId: 'whetstone_gem', x: 4, y: 3, rotation: 0 },
  ];
  assert.equal(findSynthesisPairs(game.state.gridItems, game.state.unlocked).length, 0);
  const statuses = getBlueprintStatuses(game.state);
  const gilded = statuses.find((s) => s.recipe.id === 'r_gilded_piercer');
  assert.equal(gilded.status, 'owned_both');

  // Tier-2 recursive missing base ingredients for Astral Twinblades
  const missingForAstral = getMissingBaseIngredients('r_astral_twinblades', ['frost_cleaver']);
  assert.deepEqual(missingForAstral.sort(), ['flame_nozzle', 'pulse_dagger']);
});

test('Stamina telemetry detects overload accurately and recovers with reactors', () => {
  // 3 Heavy Plasma Cleavers massively overload base 2.2/s regen!
  const heavyItems = [
    { instanceId: 'h1', itemId: 'plasma_cleaver', x: 0, y: 0, rotation: 0 },
    { instanceId: 'h2', itemId: 'plasma_cleaver', x: 2, y: 0, rotation: 0 },
    { instanceId: 'h3', itemId: 'plasma_cleaver', x: 4, y: 0, rotation: 0 },
    { instanceId: 'h4', itemId: 'plasma_cleaver', x: 6, y: 0, rotation: 0 },
  ];
  const overloaded = computeStaminaTelemetry(heavyItems, 'aegis_engineer');
  assert.equal(overloaded.baseRegen, BASE_STAMINA_REGEN);
  assert.equal(overloaded.status, 'overload');
  assert.ok(overloaded.totalDemand > overloaded.totalSupply);
  assert.ok(overloaded.efficiency < 100);
  assert.match(overloaded.warningText, /耐力过载/);

  // Adding two Zero-Point Reactors brings supply back above demand
  const recovered = computeStaminaTelemetry(
    [
      ...heavyItems.slice(0, 2),
      { instanceId: 'r1', itemId: 'zero_point_reactor', x: 0, y: 3, rotation: 0 },
    ],
    'aegis_engineer'
  );
  assert.equal(recovered.status, 'optimal');
  assert.equal(recovered.efficiency, 100);
});

test('Shop economy: free first reroll, lock persistence, 60% sell refund, Aegis Round 3 pouch, and Blueprint Wish weighting', () => {
  const game = new PackForgeGame();
  game.startRun({ commanderId: 'aegis_engineer', mode: 'standard', seed: 'shop-test-1' });
  const initialGold = game.state.gold;

  // Lock slot 0 and use Free First Reroll
  const lockedItemId = game.state.shop[0].itemId;
  assert.equal(game.toggleShopLock(0), true);
  assert.equal(game.state.freeRerollAvailable, true);

  const freeRoll = game.rollShop({ free: false, initial: false });
  assert.equal(freeRoll.ok, true);
  assert.equal(game.state.gold, initialGold, 'First reroll should be free (0 gold)');
  assert.equal(game.state.freeRerollAvailable, false);
  assert.equal(game.state.shop[0].itemId, lockedItemId, 'Locked slot must stay unchanged');

  // Second reroll costs REROLL_COST (2 gold)
  const paidRoll = game.rollShop({ free: false, initial: false });
  assert.equal(paidRoll.ok, true);
  assert.equal(game.state.gold, initialGold - REROLL_COST);

  // Sell value is 60% rounded
  assert.equal(getSellValue('light_shield'), 3); // 5 * 0.6 = 3
  assert.equal(getSellValue('plasma_cleaver'), 5); // 8 * 0.6 = 4.8 -> 5

  // Blueprint Wish dramatically increases missing ingredient shop weight & appearance frequency
  game.state.gridItems = [{ instanceId: 'd1', itemId: 'pulse_dagger', x: 2, y: 1, rotation: 0 }];
  game.state.bench = Array(6).fill(null);

  const unwishedWeights = getShopWeights(game.state);
  const whetUnwished = unwishedWeights.find((w) => w.item.id === 'whetstone_gem').weight;

  game.setWishedRecipe('r_gilded_piercer');
  const wishedWeights = getShopWeights(game.state);
  const whetWished = wishedWeights.find((w) => w.item.id === 'whetstone_gem').weight;
  assert.ok(whetWished >= whetUnwished * 4, 'Wish must boost missing ingredient weight >= 4x');

  // Statistical verification over 300 shop rolls
  let unwishedHits = 0;
  let wishedHits = 0;
  const g1 = new PackForgeGame();
  g1.startRun({ commanderId: 'volt_striker', mode: 'standard', seed: 'stat-wish-a' });
  g1.state.gridItems = [{ instanceId: 'd1', itemId: 'pulse_dagger', x: 2, y: 1, rotation: 0 }];
  for (let i = 0; i < 300; i += 1) {
    g1.rollShop({ free: true });
    for (const s of g1.state.shop) if (s.itemId === 'whetstone_gem') unwishedHits += 1;
  }

  const g2 = new PackForgeGame();
  g2.startRun({ commanderId: 'volt_striker', mode: 'standard', seed: 'stat-wish-a' });
  g2.state.gridItems = [{ instanceId: 'd1', itemId: 'pulse_dagger', x: 2, y: 1, rotation: 0 }];
  g2.setWishedRecipe('r_gilded_piercer');
  for (let i = 0; i < 300; i += 1) {
    g2.rollShop({ free: true });
    for (const s of g2.state.shop) if (s.itemId === 'whetstone_gem') wishedHits += 1;
  }
  assert.ok(
    wishedHits > unwishedHits * 2.2,
    `Expected wished hits (${wishedHits}) > 2.2x unwished (${unwishedHits})`
  );

  // Aegis Engineer receives bonus 2x2 pouch entering Round 3
  const aegis = new PackForgeGame();
  aegis.startRun({ commanderId: 'aegis_engineer', mode: 'standard', seed: 'aegis-r3' });
  aegis.state.round = 2;
  aegis.state.phase = 'battle_done';
  const adv = aegis.advanceToNextShop();
  assert.equal(adv.round, 3);
  assert.equal(adv.bonusGranted?.id, 'pouch_2x2');
  assert.ok(aegis.state.bench.some((b) => b && b.itemId === 'pouch_2x2'));
});

test('Deterministic auto-battle simulator: repeatability, win/loss, stamina starvation, specials, fatigue, and Endless Mode', () => {
  const strongPlayer = {
    name: '测试旗舰',
    commanderId: 'volt_striker',
    maxHp: 90,
    items: [
      { instanceId: 'p1', itemId: 'astral_twinblades', x: 1, y: 1, rotation: 0 },
      { instanceId: 'p2', itemId: 'zero_point_reactor', x: 2, y: 1, rotation: 0 },
      { instanceId: 'p3', itemId: 'orbital_laser_swarm', x: 4, y: 1, rotation: 0 },
    ],
  };
  const weakRival = {
    name: '靶舰',
    maxHp: 60,
    staminaRegenBonus: 0,
    items: [{ instanceId: 'r1', itemId: 'pulse_dagger', x: 1, y: 1, rotation: 0 }],
  };

  // Exact determinism across repeated runs with same seed
  const run1 = simulateBattle(strongPlayer, weakRival, 'det-seed-42');
  const run2 = simulateBattle(strongPlayer, weakRival, 'det-seed-42');
  assert.deepEqual(run1, run2);
  assert.equal(run1.victory, true);
  assert.ok(run1.dps > 10);
  assert.equal(run1.breakdown.length, 3);

  // Empty player loses cleanly
  const lossRun = simulateBattle(
    { name: '空舰', commanderId: 'aegis_engineer', maxHp: 35, items: [] },
    weakRival,
    'loss-seed'
  );
  assert.equal(lossRun.victory, false);
  assert.equal(lossRun.playerHp, 0);

  // Stamina-overloaded build records starvedSec > 0 during battle
  const starvedPlayer = {
    name: '过载舰',
    commanderId: 'aegis_engineer',
    maxHp: 140,
    items: [
      { instanceId: 'a1', itemId: 'plasma_cleaver', x: 0, y: 0, rotation: 0 },
      { instanceId: 'a2', itemId: 'plasma_cleaver', x: 2, y: 0, rotation: 0 },
      { instanceId: 'a3', itemId: 'plasma_cleaver', x: 4, y: 0, rotation: 0 },
      { instanceId: 'a4', itemId: 'plasma_cleaver', x: 6, y: 0, rotation: 0 },
    ],
  };
  const tankRival = {
    name: '重盾靶舰',
    maxHp: 260,
    staminaRegenBonus: 0,
    items: [
      { instanceId: 't1', itemId: 'immortal_aegis', x: 1, y: 1, rotation: 0 },
      { instanceId: 't2', itemId: 'immortal_aegis', x: 3, y: 1, rotation: 0 },
    ],
  };
  const starveRes = simulateBattle(starvedPlayer, tankRival, 'starve-seed');
  const totalStarved = starveRes.breakdown.reduce((acc, b) => acc + b.starvedSec, 0);
  assert.ok(totalStarved > 0.5, `Expected stamina starvation > 0.5s, got ${totalStarved}s`);

  // Tank vs Tank ends cleanly via Overheat Fatigue (never infinite loop)
  const fatigueRes = simulateBattle(
    { name: '盾舰A', maxHp: 120, items: [{ instanceId: 'f1', itemId: 'immortal_aegis', x: 1, y: 1, rotation: 0 }] },
    { name: '盾舰B', maxHp: 120, items: [{ instanceId: 'f2', itemId: 'immortal_aegis', x: 1, y: 1, rotation: 0 }] },
    'fatigue-seed'
  );
  assert.ok(fatigueRes.duration >= 20 && fatigueRes.duration <= 60);

  // Victory at 10 wins transitions to victory_choice and unlocks Endless Mode
  const run = new PackForgeGame();
  run.startRun({ commanderId: 'volt_striker', seed: 'endless-check' });
  run.state.round = 10;
  run.state.wins = VICTORY_WINS - 1;
  run.state.gridItems = strongPlayer.items;
  run.startBattle();
  run.battle.rival.hp = 1; // Ensure decisive win on Round 10
  run.battle.resolveAll();
  const sum = run.completeBattle();
  assert.equal(sum.victory, true);
  assert.equal(run.state.phase, 'victory_choice');

  const endlessRes = run.enterEndlessMode();
  assert.equal(endlessRes.ok, true);
  assert.equal(run.state.endless, true);
  assert.equal(run.state.round, 11);
  const endlessRival = run.getRivalForRound(11);
  assert.match(endlessRival.name, /无尽星主/);
  assert.ok(endlessRival.maxHp > RIVALS[9].hp);
});

test('Daily mode determinism produces identical shops and battles for the same seed', () => {
  const gA = new PackForgeGame();
  const gB = new PackForgeGame();
  gA.startRun({ commanderId: 'cryo_alchemist', mode: 'daily', seed: 'pack-forge-daily-2026-12-19' });
  gB.startRun({ commanderId: 'cryo_alchemist', mode: 'daily', seed: 'pack-forge-daily-2026-12-19' });
  assert.deepEqual(
    gA.state.shop.map((s) => s.itemId),
    gB.state.shop.map((s) => s.itemId)
  );
  gA.startBattle();
  gB.startBattle();
  assert.deepEqual(gA.battle.resolveAll(), gB.battle.resolveAll());
});

test('Career persistence under pack_forge_v1 saves and reloads all required fields with date-scoped dailyClearedDate', () => {
  assert.equal(STORAGE_KEY, 'pack_forge_v1');
  const mem = new Map();
  const mockStore = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  let career = loadCareer(mockStore);
  assert.deepEqual(career, createDefaultCareer());
  assert.equal(career.dailyClearedDate, null);

  const res = recordRunResult(career, {
    runWins: 10,
    round: 11,
    peakDps: 42.6,
    forgedCount: 4,
    victory: true,
    daily: true,
    dailyKey: '2026-12-21',
  });
  assert.equal(saveCareer(res.career, mockStore), true);

  const loaded = loadCareer(mockStore);
  assert.deepEqual(loaded, {
    bestWins: 10,
    bestRound: 11,
    bestDps: 42.6,
    wins: 1,
    forgedCount: 4,
    dailyClearedDate: '2026-12-21',
  });
  assert.equal(isDailyCleared(loaded, '2026-12-21'), true);
  assert.equal(isDailyCleared(loaded, '2026-12-22'), false, 'Next day daily must not appear cleared');
});

test('Endless gameover updates best records without double-counting career.wins or forgedCount', () => {
  let career = createDefaultCareer();

  // 1. Player reaches 10 wins (victory_choice) -> records 1 win and 4 forged modules
  const winRes = recordRunResult(career, {
    runWins: 10,
    round: 10,
    peakDps: 45.2,
    forgedCount: 4,
    victory: true,
    daily: true,
    dailyKey: '2026-12-21',
    alreadyRecorded: false,
  });
  career = winRes.career;
  assert.equal(career.wins, 1);
  assert.equal(career.forgedCount, 4);
  assert.equal(career.bestWins, 10);
  assert.equal(career.bestRound, 10);
  assert.equal(career.dailyClearedDate, '2026-12-21');

  // 2. Player continues into Endless, wins 3 more rounds, forges more items, then hits gameover
  const endlessEndRes = recordRunResult(career, {
    runWins: 13,
    round: 15,
    peakDps: 71.8,
    forgedCount: 6,
    victory: true,
    daily: true,
    dailyKey: '2026-12-21',
    alreadyRecorded: true,
  });
  career = endlessEndRes.career;
  assert.equal(career.wins, 1, 'Endless gameover must NOT double-count career.wins');
  assert.equal(career.forgedCount, 4, 'Endless gameover must NOT re-add forgedCount');
  assert.equal(career.bestWins, 13, 'Endless gameover must update bestWins');
  assert.equal(career.bestRound, 15, 'Endless gameover must update bestRound');
  assert.equal(career.bestDps, 71.8, 'Endless gameover must update bestDps');
  assert.equal(career.dailyClearedDate, '2026-12-21');
});

test('Corrupt or legacy pack_forge_v1 storage recovers cleanly without throwing', () => {
  const makeStore = (raw) => ({
    getItem: () => raw,
    setItem: () => {},
  });
  assert.deepEqual(loadCareer(makeStore('{broken')), createDefaultCareer());
  assert.deepEqual(loadCareer(makeStore('[]')), createDefaultCareer());
  const legacy = loadCareer(makeStore(JSON.stringify({
    bestWins: 8,
    bestRound: 10,
    bestDps: 33.4,
    wins: 0,
    forgedCount: 2,
    dailyCleared: true,
  })));
  assert.equal(legacy.dailyClearedDate, null, 'Legacy boolean dailyCleared must not masquerade as a valid date');
  assert.equal(legacy.bestWins, 8);
});

test('Strict repository invariants: zero .innerHTML, zero root-absolute paths, valid viewport & SW', () => {

  const filesToCheck = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'icons/icon.svg',
    'css/pack-forge.css',
    'js/data.js',
    'js/engine.js',
    'js/audio.js',
    'js/app.js',
  ];

  // cover.webp preserved
  const coverStat = fs.statSync(path.join(GAME_DIR, 'cover.webp'));
  assert.ok(coverStat.size > 1000, 'cover.webp must exist and be non-empty');

  for (const rel of filesToCheck) {
    const full = path.join(GAME_DIR, rel);
    const content = fs.readFileSync(full, 'utf8');


    if (rel.endsWith('.js')) {
      assert.ok(!content.includes('.innerHTML'), `Disallowed .innerHTML found in ${rel}`);
    }
  }

  const html = fs.readFileSync(path.join(GAME_DIR, 'index.html'), 'utf8');
  assert.ok(!/user-scalable\s*=\s*no/i.test(html), 'index.html must not contain user-scalable=no');
  assert.ok(!/maximum-scale\s*=\s*1/i.test(html), 'index.html must not contain maximum-scale=1');
  assert.ok(html.includes('href="../../index.html"'), 'index.html must include relative back link');
  assert.ok(html.includes('closedby="any"'), 'index.html must use closedby="any" on dialogs');
  assert.ok(!/(href|src)="\/[^/]/i.test(html), 'index.html must not contain root-absolute paths');

  const sw = fs.readFileSync(path.join(GAME_DIR, 'sw.js'), 'utf8');
  assert.ok(sw.includes("CACHE_PREFIX = 'pack-forge-'"));
  assert.ok(!sw.includes('caches.match('), 'sw.js must not use unscoped caches.match()');
  for (const asset of [
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/pack-forge.css',
    './js/data.js',
    './js/engine.js',
    './js/audio.js',
    './js/app.js',
  ]) {
    assert.ok(sw.includes(`'${asset}'`), `sw.js must precache ${asset}`);
  }
});

test('快捷购买选择收益最大的扩容位置，满仓和重复购买都不扣费', () => {
  const game = new PackForgeGame();
  game.startRun({ seed: 'quick-pouch' });
  const s = game.state;
  const before = s.gold;
  s.shop[0] = { itemId: 'pouch_2x2', cost: 4 };
  s.shop[1] = { itemId: 'pouch_1x3', cost: 4 };
  assert.equal(game.equipShopSlot(0).expandedCells, 4);
  assert.equal(countUnlockedCells(s.unlocked), 24);
  assert.equal(game.equipShopSlot(0).ok, false);
  s.unlocked = createFullUnlockedGrid();
  assert.equal(game.equipShopSlot(1).ok, false);
  assert.equal(s.gold, before - 4);
  assert.ok(!s.shop[1].sold);
});

test('快捷装备直接参战，重复结算不发放第二次奖励', () => {
  const game = new PackForgeGame();
  game.startRun({ seed: 'quick-equip' });
  const s = game.state;
  s.shop[0] = { itemId: 'whetstone_gem', cost: 4 };
  const before = JSON.stringify(s);
  const spot = game.previewEquip(0);
  assert.equal(JSON.stringify(s), before);
  const purchase = game.equipShopSlot(0);
  assert.equal(purchase.instance.x, spot.x);
  assert.equal(purchase.instance.y, spot.y);
  assert.equal(game.previewEquip(0), null);
  assert.equal(purchase.zone, 'grid');
  assert.ok(s.gridItems.includes(purchase.instance));
  assert.ok(game.startBattle().ok);
  assert.ok(game.completeBattle());
  const rewardBalance = s.gold;
  assert.equal(game.completeBattle(), null);
  assert.equal(s.gold, rewardBalance);
  assert.ok(game.advanceToNextShop().ok);
  assert.equal(s.round, 2);
});

test('战败补给后再战同一敌舰，十胜后主动进入无尽才会遇到第一位星主', () => {
  const game = new PackForgeGame();
  game.startRun({ seed: 'retry-boss' });
  const s = game.state;
  s.round = 10;
  s.wins = 9;
  const boss = game.startBattle().rival;
  game.battle.player.hp = 0;
  assert.equal(game.completeBattle().victory, false);
  assert.equal(game.advanceToNextShop().ok, true);
  assert.equal(s.round, 11);
  assert.equal(game.getRivalForRound().name, boss.name);
  assert.equal(game.startBattle().rival.maxHp, boss.maxHp);
  game.battle.rival.hp = 0;
  assert.equal(game.completeBattle().victory, true);
  assert.equal(s.phase, 'victory_choice');
  assert.equal(game.advanceToNextShop().ok, false);
  assert.equal(game.enterEndlessMode().ok, true);
  assert.equal(game.getRivalForRound().name, '无尽星主 Mk.1');
});
