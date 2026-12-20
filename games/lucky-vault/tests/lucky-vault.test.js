import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GRID_SIZE,
  RELICS,
  RELIC_LIST,
  RENT_SCHEDULE,
  REROLL_COST,
  SPINS_PER_CYCLE,
  SYMBOLS,
  SYMBOL_LIST,
  getDailyKey,
} from '../js/data.js';
import { LuckyVaultGame, getAdjacentIndices, getCrossIndices, getRentTargetForCycle } from '../js/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function makeGame(seed = 20261218) {
  const g = new LuckyVaultGame();
  g.start({ mode: 'classic', seed });
  return g;
}

function setupDeckAndSpin(game, layoutSpec) {
  game.deck = [];
  const fixedLayout = {};
  for (const [idxStr, symId] of Object.entries(layoutSpec)) {
    const inst = game.addSymbolToDeck(symId);
    fixedLayout[Number(idxStr)] = inst;
  }
  game.phase = 'ready';
  game.spinsLeft = SPINS_PER_CYCLE;
  return { result: game.spin({ fixedLayout }), fixedLayout };
}

test('data integrity: 24 symbols across all rarities, 10 relics, 8 escalating rent targets, custom glyphs', () => {
  assert.equal(SYMBOL_LIST.length, 24);
  const expectedSymbolIds = [
    'coin', 'ore', 'miner', 'cat', 'milk', 'sun', 'gem', 'ruby',
    'magnet', 'safe', 'key', 'chest', 'gear', 'bee', 'flower', 'pearl',
    'diver', 'bomb', 'crown', 'prism_core', 'clover', 'anvil', 'crystal_vein', 'phoenix',
  ];
  for (const id of expectedSymbolIds) {
    assert.ok(SYMBOLS[id], `missing symbol: ${id}`);
    assert.ok(Array.isArray(SYMBOLS[id].glyph) && SYMBOLS[id].glyph.length >= 2, `${id} must define vector glyph`);
  }

  assert.equal(RELIC_LIST.length, 10);
  for (const relic of RELIC_LIST) {
    assert.ok(RELICS[relic.id], `missing relic map entry: ${relic.id}`);
    assert.ok(Array.isArray(relic.glyph) && relic.glyph.length >= 2, `${relic.id} must define vector glyph`);
  }

  assert.deepEqual([...RENT_SCHEDULE], [25, 60, 120, 220, 380, 620, 980, 1500]);
  assert.equal(getRentTargetForCycle(7), 1500);
  assert.ok(getRentTargetForCycle(8) > 1500, 'Endless rent cycle 9 must escalate beyond 1500');
  assert.equal(GRID_SIZE, 20);
  assert.equal(getAdjacentIndices(0).length, 3);
  assert.equal(getAdjacentIndices(6).length, 8);
  assert.equal(getCrossIndices(6).length, 7); // 4 in same row + 3 in same col
});

test('deterministic seeded RNG and daily challenge (?mode=daily) reproducibility', () => {
  const dayA = new Date('2026-12-18T10:00:00Z');
  const dayB = new Date('2026-12-19T10:00:00Z');
  assert.equal(getDailyKey(dayA), '2026-12-18');

  const g1 = new LuckyVaultGame();
  const g2 = new LuckyVaultGame();
  const g3 = new LuckyVaultGame();

  g1.start({ mode: 'daily', date: dayA });
  g2.start({ mode: 'daily', date: dayA });
  g3.start({ mode: 'daily', date: dayB });

  assert.equal(g1.seed, g2.seed);
  assert.notEqual(g1.seed, g3.seed);

  const s1 = g1.spin();
  const s2 = g2.spin();
  assert.equal(s1.totalPayout, s2.totalPayout);
  assert.deepEqual(
    s1.cells.map((c) => (c ? c.id : null)),
    s2.cells.map((c) => (c ? c.id : null))
  );
  assert.deepEqual(g1.draftChoices, g2.draftChoices);
});

test('core synergies: Miner+Ore/CrystalVein spawn gems, Cat+Milk & Diver+Pearl permanent scaling, Key+Chest burst', () => {
  // 1. Miner + Ore & Crystal Vein
  const g1 = makeGame(1001);
  const { result: r1 } = setupDeckAndSpin(g1, { 0: 'miner', 1: 'ore', 5: 'crystal_vein' });
  assert.equal(r1.ok, true);
  // Miner (2) + Ore burst (15) + Crystal Vein burst (25) = 42
  assert.equal(r1.totalPayout, 42);
  assert.equal(r1.destroyedCount, 2);
  assert.equal(r1.spawnedCount, 2);
  assert.ok(r1.synergyArcs.some((a) => a.fromIdx === 0 && a.toIdx === 1 && a.type === 'destroy' && a.delta === 15 && a.mult === 1));
  assert.ok(r1.synergyArcs.some((a) => a.fromIdx === 0 && a.toIdx === 5 && a.type === 'destroy' && a.delta === 25 && a.mult === 1));
  // Deck now has Miner + 2 spawned gems (ore & crystal_vein removed)
  assert.equal(g1.deck.length, 3);
  assert.ok(g1.deck.some((d) => d.id === 'ruby'));

  // 2. Cat + Milk permanent +3 scaling persists across spins
  const g2 = makeGame(1002);
  const { result: r2, fixedLayout: fl2 } = setupDeckAndSpin(g2, { 6: 'cat', 7: 'milk' });
  const catInst = fl2[6];
  assert.equal(catInst.permBonus, 3);
  // Cat: (base 2 + perm 3 + burst 4) = 9, Milk consumed = 0
  assert.equal(r2.totalPayout, 9);
  assert.equal(g2.deck.length, 1); // milk removed
  assert.ok(r2.synergyArcs.some((a) => a.fromIdx === 6 && a.toIdx === 7 && a.type === 'consume' && a.delta === 4));

  // Verify permanent bonus persists on next spin!
  g2.skipDraft();
  const r2Next = g2.spin({ fixedLayout: { 6: catInst } });
  assert.equal(r2Next.totalPayout, 5); // 2 base + 3 permBonus

  // 3. Diver + Pearl permanent +4 scaling
  const g3 = makeGame(1003);
  const { result: r3, fixedLayout: fl3 } = setupDeckAndSpin(g3, { 10: 'diver', 11: 'pearl' });
  assert.equal(fl3[10].permBonus, 4);
  assert.equal(r3.totalPayout, 11); // (2 + 4) + 5 burst
  assert.equal(g3.deck.length, 1);

  // 4. Key + Chest (+25 burst, both consumed)
  const g4 = makeGame(1004);
  const { result: r4 } = setupDeckAndSpin(g4, { 2: 'key', 3: 'chest' });
  assert.equal(r4.totalPayout, 25);
  assert.equal(r4.destroyedCount, 2);
  assert.equal(g4.deck.length, 0);
  assert.ok(r4.synergyArcs.some((a) => a.fromIdx === 2 && a.toIdx === 3 && a.type === 'unlock' && a.delta === 25));
});

test('multipliers & scaling synergies: Sun 2x, Magnet 2x, Bee+Flower bidirectional 2x, Safe, Anvil, Gear, Bomb, Crown, Prism Core cross 2x', () => {
  // 1. Sun 2x on Flower + Gem + Ruby + Prism Core
  const g1 = makeGame(2001);
  const { result: r1 } = setupDeckAndSpin(g1, { 6: 'sun', 1: 'flower', 7: 'gem' });
  // Sun: 3; Flower: 2 * 2 = 4; Gem: 3 * 2 = 6 -> total 13
  assert.equal(r1.totalPayout, 13);
  assert.ok(r1.synergyArcs.some((a) => a.fromIdx === 6 && a.toIdx === 1 && a.type === 'mult' && a.mult === 2));
  assert.ok(r1.synergyArcs.some((a) => a.fromIdx === 6 && a.toIdx === 7 && a.type === 'mult' && a.mult === 2));

  // 2. Safe permanent scaling + Magnet 2x
  const g2 = makeGame(2002);
  const { result: r2, fixedLayout: fl2 } = setupDeckAndSpin(g2, { 6: 'safe', 7: 'magnet', 8: 'coin' });
  // Safe scales 2 -> 3, multiplied by Magnet x2 = 6; Magnet = 2; Coin = 1 * 2 = 2 -> total 10
  assert.equal(fl2[6].permBonus, 1);
  assert.equal(r2.totalPayout, 10);
  g2.skipDraft();
  const r2b = g2.spin({ fixedLayout: { 6: fl2[6] } });
  assert.equal(fl2[6].permBonus, 2);
  assert.equal(r2b.totalPayout, 4); // 2 + 2

  // 3. Bee + Flower bidirectional x2
  const g3 = makeGame(2003);
  const { result: r3 } = setupDeckAndSpin(g3, { 0: 'bee', 1: 'flower' });
  // Bee: 2 * 2 = 4; Flower: 2 * 2 = 4 -> total 8
  assert.equal(r3.totalPayout, 8);

  // 4. Anvil permanently buffs adjacent Gear (+2) + Gear-Gear chain (+3 each)
  const g4 = makeGame(2004);
  const { result: r4, fixedLayout: fl4 } = setupDeckAndSpin(g4, { 0: 'anvil', 1: 'gear', 2: 'gear' });
  // Anvil (idx 0) is adjacent to idx 1 (gear) only, NOT idx 2.
  // Gear@1: base 2 + anvil perm 2 + chain 3 = 7
  // Gear@2: base 2 + chain 3 = 5
  // Anvil@0: base 2 -> total 14
  assert.equal(fl4[1].permBonus, 2);
  assert.equal(fl4[2].permBonus, 0);
  assert.equal(r4.totalPayout, 14);

  // 5. Bomb auto-detonates adjacent clutter (coin) for +12 and removes both
  const g5 = makeGame(2005);
  const { result: r5 } = setupDeckAndSpin(g5, { 6: 'bomb', 7: 'coin', 12: 'sun' });
  assert.equal(r5.destroyedCount, 2); // bomb + coin removed, sun untouched
  assert.equal(g5.deck.length, 1);
  assert.equal(g5.deck[0].id, 'sun');
  assert.equal(r5.totalPayout, 15); // bomb burst 12 + sun 3

  // 6. Prism Core full cross-beam (row + col) 2x + Crown board-wide rare/legendary aura
  const g6 = makeGame(2006);
  // idx 6 is (row 1, col 1). Cross cells include idx 9 (row 1, col 4) and idx 16 (row 3, col 1).
  // idx 19 (row 3, col 4) is NOT in cross of idx 6.
  const { result: r6 } = setupDeckAndSpin(g6, { 6: 'prism_core', 9: 'coin', 16: 'crown', 19: 'ruby' });
  // Prism Core (5) — unaffected
  // Coin@9 (in row 1 -> x2): 1 * 2 = 2
  // Crown@16 (in col 1 -> x2): base 4 + 2 (prism_core legendary) + 2 (ruby rare) = 8, * 2 = 16!
  // Ruby@19 (not in cross): 4
  // Total = 5 + 2 + 16 + 4 = 27
  assert.equal(r6.totalPayout, 27);
  assert.ok(r6.synergyArcs.some((a) => a.fromIdx === 6 && a.toIdx === 9 && a.type === 'cross_mult' && a.mult === 2));
  assert.ok(r6.synergyArcs.some((a) => a.fromIdx === 6 && a.toIdx === 16 && a.type === 'cross_mult' && a.mult === 2));
});

test('draft 1-of-3, skip, reroll (paid & free relic), deck synergy hints, and removal token thinning', () => {
  const g = makeGame(3001);
  const initialDeckLen = g.deck.length;
  const spinRes = g.spin();
  assert.equal(spinRes.ok, true);
  assert.equal(g.phase, 'draft');
  assert.equal(g.draftChoices.length, 3);

  // Deck synergy matcher spots partners for 'sun' or 'ore'
  assert.ok(g.getDeckSynergyMatches('ore').includes('矿工'));

  // Reroll requires coins (3); top up and test paid reroll
  g.coins = 10;
  const reroll1 = g.rerollDraft();
  assert.equal(reroll1.ok, true);
  assert.equal(reroll1.cost, REROLL_COST);
  assert.equal(g.coins, 7);

  // Pick symbol 0
  const pickedId = g.draftChoices[0];
  const pickRes = g.draftSymbol(0);
  assert.equal(pickRes.ok, true);
  assert.equal(pickRes.added.id, pickedId);
  assert.equal(g.phase, 'ready');

  // Removal token removes a specific deck instance
  const tokensBefore = g.removalTokens;
  const lenBefore = g.deck.length;
  const victimUid = g.deck[0].uid;
  const rmRes = g.removeSymbol(victimUid);
  assert.equal(rmRes.ok, true);
  assert.equal(g.removalTokens, tokensBefore - 1);
  assert.equal(g.deck.length, lenBefore - 1);
  assert.equal(g.deck.some((d) => d.uid === victimUid), false);

  // Free reroll gear relic makes first reroll per draft free
  g.addRelic('free_reroll_gear');
  g.spin();
  assert.equal(g.getRerollCost(), 0);
  const freeReroll = g.rerollDraft();
  assert.equal(freeReroll.ok, true);
  assert.equal(freeReroll.cost, 0);
  assert.equal(g.getRerollCost(), REROLL_COST);
  assert.ok(initialDeckLen >= 6);
});

test('rent payment, Phoenix growth, relic effects (Compound Ledger, Master Pickaxe, Cat Bell, Resonance Coil, Removal Kit), Victory & Endless Mode', () => {
  const g = makeGame(4001);
  g.addRelic('removal_kit'); // +2 tokens immediately -> 4
  assert.equal(g.removalTokens, 4);
  g.addRelic('compound_ledger');
  g.addRelic('cat_bell');
  g.addRelic('master_pickaxe');
  g.addRelic('golden_mint');
  g.addRelic('resonance_coil');
  g.addRelic('royal_vault_key');

  const phoenix = g.addSymbolToDeck('phoenix');

  // Verify Master Pickaxe doubles Miner+Ore burst (30 instead of 15) + Resonance Coil
  const { result: mineRes } = setupDeckAndSpin(g, {
    0: 'miner',
    1: 'ore',
    5: 'coin',
    6: 'magnet',
    10: 'gear',
    11: 'gear',
  });
  // 4+ synergy arcs -> resonance_coil triggers +12!
  assert.ok(mineRes.synergyArcs.length >= 3);
  assert.ok(mineRes.relicBonus >= 12);
  assert.ok(mineRes.synergyArcs.some((a) => a.type === 'destroy' && a.delta === 30));

  // Re-add phoenix to deck and pay Cycle 1 rent (25) with 125 coins -> 100 left -> +25% interest = 125!
  const ph2 = g.addSymbolToDeck('phoenix');
  g.phase = 'rent';
  g.rentIndex = 0;
  g.rentsPaid = 0;
  g.coins = 125;
  const tokensBeforeRent = g.removalTokens;
  const rentRes = g.payRent();
  assert.equal(rentRes.ok, true);
  assert.equal(rentRes.paid, true);
  assert.equal(rentRes.interestEarned, 25); // 25% of 100
  assert.equal(g.coins, 125);
  // Phoenix scaled +3 +1 (cat_bell) = +4!
  assert.equal(ph2.permBonus, 4);
  // Removal tokens: +1 base +1 removal_kit = +2
  assert.equal(g.removalTokens, tokensBeforeRent + 2);
  assert.equal(g.phase, 'relic_draft');
  assert.ok(g.relicChoices.length > 0);

  // Pick a relic from draft -> back to ready
  const pickedRelic = g.relicChoices[0];
  const relicPick = g.pickRelic(pickedRelic);
  assert.equal(relicPick.ok, true);
  assert.equal(g.hasRelic(pickedRelic), true);
  assert.equal(g.phase, 'ready');

  // Test Cycle 8 Victory & Endless Mode continuation
  g.rentIndex = 7;
  g.rentsPaid = 7;
  g.phase = 'rent';
  g.coins = 2000;
  const winRes = g.payRent();
  assert.equal(winRes.ok, true);
  assert.equal(winRes.victory, true);
  assert.equal(g.phase, 'victory');

  const endlessRes = g.enterEndless();
  assert.equal(endlessRes.ok, true);
  assert.equal(g.endless, true);
  assert.equal(g.rentIndex, 8);
  assert.ok(g.getRentTarget() > 1500);

  // Test Bankruptcy gameover
  const loser = makeGame(4002);
  loser.phase = 'rent';
  loser.coins = 10; // needs 25
  const failRes = loser.payRent();
  assert.equal(failRes.ok, true);
  assert.equal(failRes.paid, false);
  assert.equal(failRes.bankrupt, true);
  assert.equal(failRes.shortfall, 15);
  assert.equal(loser.phase, 'gameover');
  assert.ok(phoenix.uid > 0);
});

test('Node-safe module imports & career localStorage persistence under lucky_vault_v1', async () => {
  const audioMod = await import('../js/audio.js');
  const appMod = await import('../js/app.js');

  assert.equal(typeof audioMod.LuckyVaultAudio, 'function');
  const audio = new audioMod.LuckyVaultAudio();
  audio.playReelSpin();
  audio.playSynergyBoom(2, { isMult: true });
  audio.playRentPaid();

  assert.equal(appMod.STORAGE_KEY, 'lucky_vault_v1');

  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  let career = appMod.loadCareer(mockStorage);
  assert.deepEqual(career, { bestCoins: 0, bestSpin: 0, bestRent: 0, wins: 0, gamesPlayed: 0 });
  career = appMod.recordRunStats(
    career,
    { coins: 420, bestSpin: 168, rentsPaid: 8 },
    { isNewRun: true, isVictory: true }
  );
  appMod.saveCareer(career, mockStorage);
  const reloaded = appMod.loadCareer(mockStorage);
  assert.deepEqual(reloaded, { bestCoins: 420, bestSpin: 168, bestRent: 8, wins: 1, gamesPlayed: 1 });
});

test('static hygiene: zero innerHTML, closedby fallback, SW precache & relative paths', () => {
  const filesToScan = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/lucky-vault.css',
    'icons/icon.svg',
    'js/data.js',
    'js/engine.js',
    'js/audio.js',
    'js/app.js',
  ];

  for (const rel of filesToScan) {
    const abs = path.join(GAME_ROOT, rel);
    assert.ok(fs.existsSync(abs), `${rel} must exist`);
    const content = fs.readFileSync(abs, 'utf8');
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must NEVER use .innerHTML`);
    }
  }

  // Cover art preserved
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')), 'cover.webp must be preserved');

  // Service Worker precache & isolation
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'lucky-vault-';"));
  for (const asset of [
    './index.html',
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/lucky-vault.css',
    './js/data.js',
    './js/engine.js',
    './js/audio.js',
    './js/app.js',
  ]) {
    assert.ok(sw.includes(asset), `sw.js must precache ${asset}`);
  }
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not use unscoped caches.match(');

  // HTML checks
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('closedby="any"'));
  assert.ok(html.includes('src="./js/app.js?v=2"'));
  assert.ok(html.includes('name="color-scheme" content="dark"'));
  assert.equal(html.includes('user-scalable=no'), false);
  assert.equal(html.includes('maximum-scale'), false);
  assert.equal(/(?:src|href)=["']\/(?!\/)/.test(html), false, 'index.html must not contain root-absolute paths');

  // CSS checks
  const css = fs.readFileSync(path.join(GAME_ROOT, 'css/lucky-vault.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark'));

  // app.js dialog fallback & storage key
  const appJs = fs.readFileSync(path.join(GAME_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appJs.includes("'closedBy' in HTMLDialogElement.prototype"));
  assert.ok(appJs.includes("lucky_vault_v1"));
  assert.ok(appJs.includes("./sw.js"));
});

test('draft forecasts count relics, dilution and rent without spending coins or changing choices', () => {
  const game = new LuckyVaultGame();
  game.start({ seed: 'estimate' });
  game.addRelic('golden_mint');
  game.deck = [];
  for (let i = 0; i < GRID_SIZE; i++) game.addSymbolToDeck('coin', 1);
  game.draftChoices = ['coin'];
  game.coins = game.getRentTarget() - 7;
  game.spinsLeft = 3;
  const before = game.getSnapshot();
  const forecast = game.getDraftForecast();
  assert.equal(forecast.gap, 7);
  assert.equal(forecast.needed, 3);
  assert.equal(forecast.choices[0].base, SYMBOLS.coin.baseValue + 2);
  assert.ok(Math.abs(forecast.choices[0].change + GRID_SIZE / (GRID_SIZE + 1)) < 1e-8);
  assert.deepEqual(game.getSnapshot(), before);
  game.deck.pop();
  assert.equal(game.getDraftForecast().choices[0].change, SYMBOLS.coin.baseValue + 2);
});

test('removal preview accounts for dilution and permanent bonuses by instance', () => {
  const game = makeGame();
  game.deck = [];
  for (let i = 0; i < GRID_SIZE; i++) game.addSymbolToDeck('coin', 3);
  game.addSymbolToDeck('coin');
  const forecast = game.getRemovalForecast();
  assert.ok(forecast.get(game.deck.at(-1).uid) > 0);
  assert.ok(forecast.get(game.deck[0].uid) < 0);
  assert.equal(game.deck.length, GRID_SIZE + 1);
});
