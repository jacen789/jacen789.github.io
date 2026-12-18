import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DIRECTIONS,
  INITIAL_PURGE_CHARGES,
  INITIAL_SWAP_CHARGES,
  INITIAL_UNDO_CHARGES,
  MAX_PURGE_CHARGES,
  MAX_SWAP_CHARGES,
  MAX_UNDO_CHARGES,
  VICTORY_TILE,
  Fusion2048Game,
  getDailyKey,
} from '../js/engine.js';
import { Fusion2048Audio, computeMergeFrequency } from '../js/audio.js';
import {
  DEFAULT_PROGRESS,
  FUSION_2048_STORAGE_KEY,
  loadProgress,
  parseInitialMode,
  saveProgress,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function createSeededEmptyGame(opts = {}) {
  return new Fusion2048Game({ seed: 20482048, skipInitialSpawn: true, ...opts });
}

test('all Fusion 2048 modules import cleanly in Node and audio frequencies escalate with log2(value)', () => {
  const audio = new Fusion2048Audio();
  assert.equal(audio.isAvailable(), false);
  audio.playSlide();
  audio.playMerge(256, 2, 2);
  audio.play2048Fanfare();
  audio.playUndo();
  audio.playPurge();
  audio.playSwap();
  audio.playHint();
  audio.playGameOver();

  const f4 = computeMergeFrequency(4, 1);
  const f32 = computeMergeFrequency(32, 1);
  const f256 = computeMergeFrequency(256, 1);
  const f2048 = computeMergeFrequency(2048, 1);
  assert.ok(f4 < f32 && f32 < f256 && f256 < f2048, 'merge chimes must strictly ascend with log2(value)');
});

test('4-direction sliding obeys single-merge-per-tile rule and tracks tile IDs + mergedFrom coords', () => {
  // Left slide: [2, 2, 4, 0] -> [4, 4, 0, 0] (NOT [8, 0, 0, 0]) and [2, 2, 2, 2] -> [4, 4, 0, 0]
  const gLeft = createSeededEmptyGame();
  gLeft.loadValues([
    [2, 2, 4, 0],
    [2, 2, 2, 2],
    [4, 2, 2, 0],
    [0, 0, 0, 8],
  ]);
  const tile8Id = gLeft.getTileAt(3, 3).id;
  const resL = gLeft.move('left');
  assert.equal(resL.ok, true);
  assert.equal(resL.scoreGain, 4 + 4 + 4 + 4);
  assert.equal(resL.mergeCount, 4);

  // Check exact merged rows (ignoring the 1 newly spawned tile)
  const spawned = resL.spawned;
  assert.ok(spawned && (spawned.value === 2 || spawned.value === 4));

  const valAt = (r, c) => (spawned.r === r && spawned.c === c ? 0 : gLeft.getTileAt(r, c)?.value || 0);
  assert.deepEqual([valAt(0, 0), valAt(0, 1), valAt(0, 2), valAt(0, 3)], [4, 4, 0, 0]);
  assert.deepEqual([valAt(1, 0), valAt(1, 1), valAt(1, 2), valAt(1, 3)], [4, 4, 0, 0]);
  assert.deepEqual([valAt(2, 0), valAt(2, 1), valAt(2, 2), valAt(2, 3)], [4, 4, 0, 0]);
  assert.deepEqual([valAt(3, 0), valAt(3, 1), valAt(3, 2), valAt(3, 3)], [8, 0, 0, 0]);

  // Surviving moved tile keeps same ID & accurate prev coords for CSS glide
  const moved8 = gLeft.getTileAt(3, 0);
  assert.equal(moved8.id, tile8Id);
  assert.equal(moved8.prevR, 3);
  assert.equal(moved8.prevC, 3);

  // Merged tile tracks exact 2 source tiles
  const mergedTopLeft = gLeft.getTileAt(0, 0);
  assert.equal(mergedTopLeft.mergedFrom.length, 2);
  assert.equal(mergedTopLeft.mergedFrom[0].prevC, 0);
  assert.equal(mergedTopLeft.mergedFrom[1].prevC, 1);

  // Right slide: [0, 4, 2, 2] -> [0, 0, 4, 4]
  const gRight = createSeededEmptyGame();
  gRight.loadValues([
    [0, 4, 2, 2],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const resR = gRight.move('right');
  assert.equal(resR.ok, true);
  assert.equal(resR.scoreGain, 4);
  assert.equal(gRight.getTileAt(0, 2).value, 4);
  assert.equal(gRight.getTileAt(0, 3).value, 4);

  // Up & Down slides
  const gVert = createSeededEmptyGame();
  gVert.loadValues([
    [8, 0, 0, 0],
    [8, 0, 0, 0],
    [16, 0, 0, 0],
    [16, 0, 0, 0],
  ]);
  const resUp = gVert.move('up');
  assert.equal(resUp.ok, true);
  assert.equal(resUp.scoreGain, 16 + 32);
  assert.equal(gVert.getTileAt(0, 0).value, 16);
  assert.equal(gVert.getTileAt(1, 0).value, 32);

  const gDown = createSeededEmptyGame();
  gDown.loadValues([
    [8, 0, 0, 0],
    [8, 0, 0, 0],
    [16, 0, 0, 0],
    [16, 0, 0, 0],
  ]);
  const resDown = gDown.move('down');
  assert.equal(resDown.ok, true);
  assert.equal(resDown.scoreGain, 16 + 32);
  assert.equal(gDown.getTileAt(2, 0).value, 16);
  assert.equal(gDown.getTileAt(3, 0).value, 32);
});

test('no-change move does not mutate state, increment moves, or spawn tiles', () => {
  const game = createSeededEmptyGame();
  game.loadValues([
    [2, 4, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const snapBefore = JSON.stringify(game.getBoardValues());
  const bad = game.move('left');
  assert.equal(bad.ok, false);
  assert.equal(bad.moved, false);
  assert.equal(game.moves, 0);
  assert.equal(game.score, 0);
  assert.equal(JSON.stringify(game.getBoardValues()), snapBefore);
});

test('2048 milestone triggers once and allows seamless endless continuation to 4096+', () => {
  const game = createSeededEmptyGame();
  game.loadValues([
    [1024, 1024, 0, 0],
    [2048, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  // Reset reached2048 flag artificially to simulate first-time hitting 2048 from two 1024s
  game.board[1][0] = null;
  game.reached2048 = false;
  game.maxTile = 1024;

  const winMove = game.move('left');
  assert.equal(winMove.ok, true);
  assert.equal(winMove.justReached2048, true);
  assert.equal(game.reached2048, true);
  assert.equal(game.maxTile, VICTORY_TILE);
  assert.equal(game.score, 2048);

  // Seamless endless continuation -> forge 4096!
  game.continueEndless();
  assert.equal(game.endlessMode, true);
  game.setTile(0, 1, 2048);
  const endlessMove = game.move('left');
  assert.equal(endlessMove.ok, true);
  assert.equal(endlessMove.justReached2048, false, '2048 milestone should celebrate only once per run');
  assert.equal(game.maxTile, 4096);
  assert.equal(game.score, 2048 + 4096);
});

test('undo() restores exact board, score, combo & RNG state, respects 3-charge cap, and recharges on >=256 merge', () => {
  const game = new Fusion2048Game({ seed: 998877 });
  assert.equal(game.undoCharges, INITIAL_UNDO_CHARGES);
  assert.equal(game.canUndo(), false, 'cannot undo before any move');

  const initialBoard = JSON.stringify(game.getBoardValues());
  const initialRng = game.rngState;

  // Perform 3 valid moves
  let movesMade = 0;
  for (const dir of ['left', 'up', 'right', 'down', 'left', 'up']) {
    if (movesMade >= 3) break;
    const r = game.move(dir);
    if (r.ok) movesMade++;
  }
  assert.equal(movesMade, 3);

  // Undo all 3 moves -> charges 3 -> 2 -> 1 -> 0
  assert.equal(game.undo().ok, true);
  assert.equal(game.undoCharges, 2);
  assert.equal(game.undo().ok, true);
  assert.equal(game.undoCharges, 1);
  assert.equal(game.undo().ok, true);
  assert.equal(game.undoCharges, 0);

  assert.equal(JSON.stringify(game.getBoardValues()), initialBoard, 'board restored exactly');
  assert.equal(game.rngState, initialRng, 'RNG state restored exactly');
  assert.equal(game.score, 0);
  assert.equal(game.moves, 0);

  // Cannot undo with 0 charges
  game.move('left') || game.move('up') || game.move('right') || game.move('down');
  const blocked = game.undo();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'no-charges');

  // Merging >= 256 automatically grants +1 Undo charge (capped at 3)
  game.loadValues([
    [128, 128, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const r256 = game.move('left');
  assert.equal(r256.ok, true);
  assert.equal(r256.recharged.undo, 1);
  assert.equal(game.undoCharges, 1);

  // Cap at MAX_UNDO_CHARGES (3)
  game.undoCharges = MAX_UNDO_CHARGES;
  game.loadValues([
    [128, 128, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const rCap = game.move('left');
  assert.equal(rCap.recharged.undo, 0);
  assert.equal(game.undoCharges, MAX_UNDO_CHARGES);
});

test('purgeSmall() vaporizes 2 & 4 clutter safely, guards empty-board edge case, and recharges on >=512 merge', () => {
  const game = createSeededEmptyGame();
  assert.equal(game.purgeCharges, INITIAL_PURGE_CHARGES);

  // Board with ONLY 2 and 4 -> refused so board never becomes empty
  game.loadValues([
    [2, 4, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const refusedEmpty = game.purgeSmall();
  assert.equal(refusedEmpty.ok, false);
  assert.equal(refusedEmpty.reason, 'would-empty-board');
  assert.equal(game.purgeCharges, 1);

  // Board with NO 2 or 4 -> refused
  game.loadValues([
    [8, 16, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const refusedNone = game.purgeSmall();
  assert.equal(refusedNone.ok, false);
  assert.equal(refusedNone.reason, 'no-small-tiles');

  // Deadlocked board with 2/4 clutter -> Purge clears all 2 & 4 and unlocks the board!
  game.loadValues([
    [2, 8, 16, 32],
    [4, 16, 32, 64],
    [8, 32, 64, 128],
    [16, 64, 128, 4],
  ]);
  assert.equal(game.gameOver, true);
  const purged = game.purgeSmall();
  assert.equal(purged.ok, true);
  assert.equal(purged.removedCount, 3);
  assert.equal(game.purgeCharges, 0);
  assert.equal(game.getTileAt(0, 0), null);
  assert.equal(game.getTileAt(1, 0), null);
  assert.equal(game.getTileAt(3, 3), null);
  assert.equal(game.getTileAt(0, 1).value, 8);
  assert.equal(game.gameOver, false, 'purge revived deadlocked board');

  // Merging >= 512 auto-recharges Purge (+1 up to cap 2)
  game.loadValues([
    [256, 256, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const r512 = game.move('left');
  assert.equal(r512.recharged.purge, 1);
  assert.equal(game.purgeCharges, 1);

  game.purgeCharges = MAX_PURGE_CHARGES;
  game.loadValues([
    [256, 256, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const r512Cap = game.move('left');
  assert.equal(r512Cap.recharged.purge, 0);
  assert.equal(game.purgeCharges, MAX_PURGE_CHARGES);
});

test('swapTiles() swaps any two occupied tiles, validates errors, revives deadlocks, and recharges on >=1024 merge', () => {
  const game = createSeededEmptyGame();
  assert.equal(game.swapCharges, INITIAL_SWAP_CHARGES);

  // Deadlocked board where swapping (0,0)=2 and (0,2)=16 makes (0,1)=8 adjacent to nothing? Wait:
  // Swap (0,0)=2 with (1,1)=16 puts 16 next to (0,2)=16 -> immediate merge available!
  game.loadValues([
    [2, 8, 16, 32],
    [4, 16, 32, 64],
    [8, 32, 64, 128],
    [16, 64, 128, 256],
  ]);
  assert.equal(game.gameOver, true);

  // Invalid swaps
  assert.equal(game.swapTiles(0, 0, 0, 0).reason, 'same-cell');
  assert.equal(game.swapTiles(-1, 0, 0, 1).reason, 'out-of-bounds');

  // Valid rescue swap: swap (0,1)=8 with (1,1)=16 -> now (0,1)=16 is adjacent to (0,2)=16!
  const swapRes = game.swapTiles(0, 1, 1, 1);
  assert.equal(swapRes.ok, true);
  assert.equal(game.swapCharges, 0);
  assert.equal(game.getTileAt(0, 1).value, 16);
  assert.equal(game.getTileAt(1, 1).value, 8);
  assert.equal(game.getTileAt(0, 1).prevR, 1);
  assert.equal(game.getTileAt(0, 1).prevC, 1);
  assert.equal(game.getTileAt(1, 1).prevR, 0);
  assert.equal(game.getTileAt(1, 1).prevC, 1);
  assert.equal(game.gameOver, false, 'swap unlocked merge and cleared gameOver');

  // No charges left
  assert.equal(game.swapTiles(0, 0, 0, 1).reason, 'no-charges');

  // Merging >= 1024 auto-recharges Swap (+1 up to cap 2)
  game.loadValues([
    [512, 512, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const r1024 = game.move('left');
  assert.equal(r1024.recharged.swap, 1);
  assert.equal(game.swapCharges, 1);

  game.swapCharges = MAX_SWAP_CHARGES;
  game.loadValues([
    [512, 512, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const r1024Cap = game.move('left');
  assert.equal(r1024Cap.recharged.swap, 0);
  assert.equal(game.swapCharges, MAX_SWAP_CHARGES);
});

test('findBestDirection() is pure, deterministic, strictly avoids dead moves, and returns null on deadlock', () => {
  const game = createSeededEmptyGame();
  // Only 'right' and 'down' can move; 'left' and 'up' are completely dead!
  game.loadValues([
    [64, 32, 16, 0],
    [32, 16, 0, 0],
    [16, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const snap = JSON.stringify(game.getBoardValues());
  const h1 = game.findBestDirection();
  const h2 = game.findBestDirection();
  assert.deepEqual(h1, h2, 'findBestDirection must be 100% deterministic');
  assert.equal(JSON.stringify(game.getBoardValues()), snap, 'findBestDirection must not mutate board');
  assert.ok(h1 && DIRECTIONS.includes(h1.direction));
  assert.ok(
    h1.direction === 'right' || h1.direction === 'down',
    `expected legal move right/down, got dead move ${h1.direction}`
  );

  // Full board where ONLY vertical merge exists (up/down legal, left/right dead)
  game.loadValues([
    [2, 4, 8, 16],
    [32, 64, 128, 256],
    [512, 128, 64, 32],
    [16, 8, 4, 32],
  ]);
  const hOnlyVert = game.findBestDirection();
  assert.ok(hOnlyVert);
  assert.ok(
    hOnlyVert.direction === 'up' || hOnlyVert.direction === 'down',
    `must choose legal vertical merge, got ${hOnlyVert.direction}`
  );

  // Completely deadlocked board -> returns null
  game.loadValues([
    [2, 4, 8, 16],
    [32, 64, 128, 256],
    [512, 128, 64, 32],
    [16, 8, 4, 2],
  ]);
  assert.equal(game.hasMoves(), false);
  assert.equal(game.findBestDirection(), null);
});

test('5x5 wide mode works cleanly across sliding, merging, tools, and AI hint', () => {
  const g5 = new Fusion2048Game({ mode: 'wide', seed: 55555, skipInitialSpawn: true });
  assert.equal(g5.size, 5);
  assert.equal(g5.board.length, 5);
  assert.equal(g5.board[0].length, 5);

  g5.loadValues([
    [2, 2, 4, 4, 8],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
  ]);
  const res = g5.move('left');
  assert.equal(res.ok, true);
  assert.equal(res.scoreGain, 4 + 8);
  assert.equal(g5.getTileAt(0, 0).value, 4);
  assert.equal(g5.getTileAt(0, 1).value, 8);
  assert.equal(g5.getTileAt(0, 2).value, 8);

  const hint = g5.findBestDirection();
  assert.ok(hint && DIRECTIONS.includes(hint.direction));
});

test('deterministic daily seed produces identical openings and sequences for the same date key', () => {
  const key = getDailyKey(new Date('2026-12-18T12:00:00Z'));
  assert.match(key, /^\d{4}-\d{2}-\d{2}$/);

  const d1 = new Fusion2048Game({ mode: 'daily', dailyKey: '2026-12-18' });
  const d2 = new Fusion2048Game({ mode: 'daily', dailyKey: '2026-12-18' });
  const dOther = new Fusion2048Game({ mode: 'daily', dailyKey: '2026-12-19' });

  assert.deepEqual(d1.getBoardValues(), d2.getBoardValues(), 'same dailyKey must generate identical starting board');
  for (const dir of ['left', 'up', 'right', 'down', 'left']) {
    d1.move(dir);
    d2.move(dir);
  }
  assert.deepEqual(d1.getBoardValues(), d2.getBoardValues(), 'identical moves must yield identical daily spawns');
  assert.equal(d1.score, d2.score);
  assert.notEqual(d1.seed, dOther.seed, 'different days must yield distinct seeds');
});

test('localStorage persistence stores exact schema under fusion_2048_v1 and parseInitialMode handles query params', () => {
  assert.equal(FUSION_2048_STORAGE_KEY, 'fusion_2048_v1');
  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  assert.deepEqual(loadProgress(fakeStorage), DEFAULT_PROGRESS);
  const saved = saveProgress(
    { bestScore: 28400, bestTile: 2048, bestScore5: 64200, wins2048: 3, gamesPlayed: 14 },
    fakeStorage
  );
  assert.deepEqual(saved, {
    bestScore: 28400,
    bestTile: 2048,
    bestScore5: 64200,
    wins2048: 3,
    gamesPlayed: 14,
  });
  assert.deepEqual(loadProgress(fakeStorage), saved);
  assert.equal(mem.has('fusion_2048_v1'), true);

  assert.equal(parseInitialMode('?mode=daily'), 'daily');
  assert.equal(parseInitialMode('?mode=wide'), 'wide');
  assert.equal(parseInitialMode('?mode=classic'), 'classic');
  assert.equal(parseInitialMode(''), 'classic');
});

test('static hygiene: zero banned purple hexes, zero .innerHTML, SW precache completeness, relative paths & dialog fallback', () => {
  const bannedPurple = [
    '#667eea',
    '#764ba2',
    '#a855f7',
    '#c084fc',
    '#e879f9',
    '#818cf8',
    '#7c3aed',
    '#6366f1',
  ];
  const expectedFiles = [
    'index.html',
    'cover.webp',
    'manifest.webmanifest',
    'sw.js',
    'icons/icon.svg',
    'css/fusion-2048.css',
    'js/engine.js',
    'js/audio.js',
    'js/app.js',
  ];

  for (const rel of expectedFiles) {
    assert.equal(fs.existsSync(path.join(GAME_ROOT, rel)), true, `missing required file ${rel}`);
  }

  const textFiles = expectedFiles.filter((f) => !f.endsWith('.webp'));
  const segmentUnitRe = /(?:\d+\s*|\}\s*)节/;

  for (const rel of textFiles) {
    const content = fs.readFileSync(path.join(GAME_ROOT, rel), 'utf8');
    const lower = content.toLowerCase();
    for (const hex of bannedPurple) {
      assert.equal(lower.includes(hex), false, `${rel} must not contain banned purple hex ${hex}`);
    }
    assert.equal(segmentUnitRe.test(content), false, `${rel} should not contain digit+节 wording`);
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must not use .innerHTML`);
    }
  }

  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'), 'index.html must link back to ../../index.html');
  assert.ok(html.includes('./css/fusion-2048.css?v=1'));
  assert.ok(html.includes('./js/app.js?v=1'));
  assert.ok(html.includes('closedby="any"'), 'dialogs must use closedby="any"');
  assert.equal(/maximum-scale|user-scalable\s*=\s*no/i.test(html), false, 'viewport must not block zoom');
  assert.equal(/(?:src|href)=["']\/(?!\/)/i.test(html), false, 'index.html must not use root-absolute paths');

  const css = fs.readFileSync(path.join(GAME_ROOT, 'css/fusion-2048.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark'), 'CSS must declare color-scheme: dark');

  const appJs = fs.readFileSync(path.join(GAME_ROOT, 'js/app.js'), 'utf8');
  assert.ok(
    appJs.includes("'closedBy' in HTMLDialogElement.prototype"),
    'app.js must implement closedBy light-dismiss fallback'
  );
  assert.ok(appJs.includes("register('./sw.js')"), 'app.js must register ./sw.js');

  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'fusion-2048-';"), 'sw.js must set CACHE_PREFIX');
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not use unscoped caches.match(');
  for (const asset of [
    './',
    './index.html',
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/fusion-2048.css',
    './js/engine.js',
    './js/audio.js',
    './js/app.js',
  ]) {
    assert.ok(sw.includes(`'${asset}'`), `sw.js APP_SHELL must precache ${asset}`);
  }
});
