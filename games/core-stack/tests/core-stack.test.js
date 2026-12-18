import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BOARD_SIZE,
  FEVER_MULTIPLIER,
  FEVER_THRESHOLD,
  HAMMER_CHARGE_LINES,
  INITIAL_UNDO_CHARGES,
  MAX_TOOL_CHARGES,
  MAX_UNDO_CHARGES,
  PERFECT_CLEAR_BONUS,
  ROTATE_CHARGE_LINES,
  SHAPES,
  SHAPE_MAP,
  UNDO_CHARGE_LINES,
  CoreStackGame,
  getDailyKey,
  makePieceFromShape,
  rotateCellsCW,
} from '../js/engine.js';
import { CoreStackAudio } from '../js/audio.js';
import { CoreStackRenderer } from '../js/render.js';
import {
  CORE_STACK_STORAGE_KEY,
  findBestSnapPlacement,
  findTapPlacement,
  loadProgress,
  saveProgress,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function createEmptyGame(opts = {}) {
  return new CoreStackGame({ seed: 424242, skipInitialTray: true, ...opts });
}

function fillCell(game, r, c, color = 'ice') {
  game.board[r][c] = { color, uid: 999 };
}

test('SHAPES exposes ~22 normalized polyomino shapes and all modules import cleanly in Node', () => {
  assert.ok(SHAPES.length >= 20 && SHAPES.length <= 24, `expected ~22 shapes, got ${SHAPES.length}`);
  for (const s of SHAPES) {
    assert.ok(s.id && s.name && Array.isArray(s.cells) && s.cells.length >= 1);
    const minR = Math.min(...s.cells.map(([r]) => r));
    const minC = Math.min(...s.cells.map(([, c]) => c));
    assert.equal(minR, 0, `${s.id} should be row-normalized`);
    assert.equal(minC, 0, `${s.id} should be col-normalized`);
  }
  assert.ok(new CoreStackAudio());
  assert.ok(new CoreStackRenderer(null));
});

test('valid and invalid placements respect board bounds and occupied cells', () => {
  const game = createEmptyGame();
  const bar3 = makePieceFromShape(SHAPE_MAP.bar3_h, 'amber', 1);
  game.tray = [bar3, makePieceFromShape(SHAPE_MAP.dot1, 'ice', 2), null];

  assert.equal(game.canPlace(0, 0, 0), true);
  assert.equal(game.canPlace(0, 0, 5), true);
  assert.equal(game.canPlace(0, 0, 6), false, '3-wide piece at col 6 overflows 8x8 board');
  assert.equal(game.canPlace(0, -1, 0), false);
  assert.equal(game.canPlace(0, 8, 0), false);

  fillCell(game, 2, 2);
  assert.equal(game.canPlace(0, 2, 0), false, 'overlaps occupied cell (2,2)');
  assert.equal(game.canPlace(0, 2, 3), true);

  const bad = game.placePiece(0, 2, 0);
  assert.equal(bad.ok, false);
  assert.equal(game.tray[0], bar3, 'invalid placement leaves tray unchanged');

  const ok = game.placePiece(0, 2, 3);
  assert.equal(ok.ok, true);
  assert.equal(game.tray[0], null);
  assert.equal(game.score, 30, '3-cell placement gives +30 base points');
  assert.notEqual(game.board[2][3], null);
  assert.notEqual(game.board[2][4], null);
  assert.notEqual(game.board[2][5], null);
});

test('simultaneous row + column Cross-Blast preview and scoring work accurately', () => {
  const game = createEmptyGame();
  // Fill row 3 except col 4, and fill col 4 except row 3
  for (let c = 0; c < BOARD_SIZE; c++) {
    if (c !== 4) fillCell(game, 3, c, 'ice');
  }
  for (let r = 0; r < BOARD_SIZE; r++) {
    if (r !== 3) fillCell(game, r, 4, 'jade');
  }
  // Keep one extra block elsewhere so this tests Cross-Blast separately from Perfect Clear
  fillCell(game, 0, 0, 'coral');

  game.tray = [makePieceFromShape(SHAPE_MAP.dot1, 'amber', 1), makePieceFromShape(SHAPE_MAP.dot1, 'ice', 2), null];

  const preview = game.previewClear(0, 3, 4);
  assert.equal(preview.valid, true);
  assert.deepEqual(preview.rows, [3]);
  assert.deepEqual(preview.cols, [4]);
  assert.equal(preview.lineCount, 2);
  assert.equal(preview.isCrossBlast, true);
  assert.equal(preview.isPerfectClear, false);
  assert.equal(preview.clearedCells.length, 15, '8 + 8 - 1 shared intersection cell = 15');

  const res = game.placePiece(0, 3, 4);
  assert.equal(res.ok, true);
  assert.equal(res.isCrossBlast, true);
  assert.equal(res.lineCount, 2);
  assert.equal(res.streak, 1);
  assert.equal(res.lineScore, 300, '2 lines = 300 base x streak 1');
  assert.equal(res.crossBlastBonus, 100, 'cross-blast resonance bonus');
  assert.equal(res.totalPoints, 10 + 300 + 100);
  assert.equal(game.crossBlasts, 1);
  assert.equal(game.linesCleared, 2);
  // Row 3 and Col 4 cleared; (0,0) preserved
  assert.equal(game.board[3][4], null);
  assert.equal(game.board[3][1], null);
  assert.equal(game.board[6][4], null);
  assert.notEqual(game.board[0][0], null);
});

test('combo streak escalates within 3 placements and resets after 3 non-clearing placements', () => {
  const game = createEmptyGame();

  // Clear #1 -> streak 1
  for (let c = 0; c < 7; c++) fillCell(game, 0, c);
  fillCell(game, 7, 7); // prevent perfect clear
  game.tray = [
    makePieceFromShape(SHAPE_MAP.dot1, 'amber', 1),
    makePieceFromShape(SHAPE_MAP.dot1, 'ice', 2),
    makePieceFromShape(SHAPE_MAP.dot1, 'jade', 3),
  ];
  const m1 = game.placePiece(0, 0, 7);
  assert.equal(m1.streak, 1);
  assert.equal(m1.lineScore, 100);

  // Two non-clearing placements (within 3-placement streak window)
  const idle1 = game.placePiece(1, 5, 0);
  assert.equal(idle1.lineCount, 0);
  assert.equal(game.streak, 1);
  assert.equal(game.placementsSinceClear, 1);

  const idle2 = game.placePiece(2, 5, 1);
  assert.equal(idle2.lineCount, 0);
  assert.equal(game.streak, 1);
  assert.equal(game.placementsSinceClear, 2);

  // 3rd placement after previous clear clears a row -> streak escalates to 2!
  for (let c = 0; c < 7; c++) fillCell(game, 1, c);
  game.tray = [
    makePieceFromShape(SHAPE_MAP.dot1, 'amber', 4),
    makePieceFromShape(SHAPE_MAP.dot1, 'ice', 5),
    makePieceFromShape(SHAPE_MAP.dot1, 'jade', 6),
  ];
  const m2 = game.placePiece(0, 1, 7);
  assert.equal(m2.streak, 2, 'clearing on 3rd placement keeps & increments streak');
  assert.equal(m2.lineScore, 200, '100 x streak 2');

  // Immediate next placement clears 2 rows -> streak 3 -> 300 x 3 = 900!
  for (let c = 0; c < 7; c++) {
    fillCell(game, 2, c);
    fillCell(game, 3, c);
  }
  game.tray[1] = makePieceFromShape(SHAPE_MAP.domino_v, 'coral', 7);
  const m3 = game.placePiece(1, 2, 7);
  assert.equal(m3.lineCount, 2);
  assert.equal(m3.streak, 3);
  assert.equal(m3.lineScore, 900, '300 x streak 3');
  assert.equal(game.bestCombo, 3);

  // Now do 3 consecutive non-clearing placements -> streak resets to 0
  game.tray = [
    makePieceFromShape(SHAPE_MAP.dot1, 'amber', 8),
    makePieceFromShape(SHAPE_MAP.dot1, 'ice', 9),
    makePieceFromShape(SHAPE_MAP.dot1, 'jade', 10),
  ];
  game.placePiece(0, 6, 0);
  game.placePiece(1, 6, 1);
  game.placePiece(2, 6, 2);
  assert.equal(game.streak, 0, 'streak expires after 3 non-clearing placements');
});

test('Perfect Clear awards +600 bonus when wiping the entire 8x8 board clean', () => {
  const game = createEmptyGame();
  for (let c = 0; c < 6; c++) fillCell(game, 4, c, 'jade');
  game.tray = [
    makePieceFromShape(SHAPE_MAP.domino_h, 'amber', 1),
    makePieceFromShape(SHAPE_MAP.dot1, 'ice', 2),
    null,
  ];

  const prev = game.previewClear(0, 4, 6);
  assert.equal(prev.isPerfectClear, true);

  const res = game.placePiece(0, 4, 6);
  assert.equal(res.ok, true);
  assert.equal(res.isPerfectClear, true);
  assert.equal(res.perfectClearBonus, PERFECT_CLEAR_BONUS);
  assert.equal(res.totalPoints, 20 + 100 + 600);
  assert.equal(game.getOccupiedCount(), 0);
  assert.equal(game.perfectClears, 1);
});

test('Rotate tool rotates tray piece 90° CW, deducts charge, and refuses symmetric pieces without wasting charge', () => {
  const game = createEmptyGame();
  game.tray = [
    makePieceFromShape(SHAPE_MAP.bar3_h, 'ice', 1),
    makePieceFromShape(SHAPE_MAP.sq2, 'amber', 2),
    makePieceFromShape(SHAPE_MAP.l_shape, 'coral', 3),
  ];
  assert.equal(game.tools.rotate, 1);

  // Symmetric 2x2 square must not waste charge
  const sym = game.rotateTrayPiece(1);
  assert.equal(sym.ok, false);
  assert.equal(sym.reason, 'symmetric');
  assert.equal(game.tools.rotate, 1);

  // Rotate 1x3 horizontal bar -> 3x1 vertical bar
  const rot = game.rotateTrayPiece(0);
  assert.equal(rot.ok, true);
  assert.equal(game.tools.rotate, 0);
  assert.equal(game.tray[0].rows, 3);
  assert.equal(game.tray[0].cols, 1);
  assert.deepEqual(game.tray[0].cells, [[0, 0], [1, 0], [2, 0]]);

  // Cannot rotate again when out of charges
  const empty = game.rotateTrayPiece(2);
  assert.equal(empty.ok, false);
  assert.equal(empty.reason, 'no_charges');

  // Verify 4 consecutive 90° CW rotations return L-shape to original orientation
  let cells = SHAPE_MAP.l_shape.cells;
  for (let i = 0; i < 4; i++) cells = rotateCellsCW(cells);
  assert.deepEqual(cells, SHAPE_MAP.l_shape.cells);
});

test('3x3 Hammer tool shatters cluster, clamps at edges, guards empty targets, and deducts charge', () => {
  const game = createEmptyGame();
  game.tray = [makePieceFromShape(SHAPE_MAP.dot1, 'amber', 1), null, null];
  assert.equal(game.tools.hammer, 1);

  // Refuses empty 3x3 region without wasting charge
  const miss = game.useHammer(4, 4);
  assert.equal(miss.ok, false);
  assert.equal(miss.reason, 'empty_target');
  assert.equal(game.tools.hammer, 1);

  // Fill a 3x3 cluster around (0, 0) (corner clamped to 2x2) + 1 block outside at (2, 2)
  fillCell(game, 0, 0, 'amber');
  fillCell(game, 0, 1, 'ice');
  fillCell(game, 1, 0, 'jade');
  fillCell(game, 1, 1, 'coral');
  fillCell(game, 2, 2, 'amber');

  const hit = game.useHammer(0, 0);
  assert.equal(hit.ok, true);
  assert.equal(hit.shatteredBlocks.length, 4);
  assert.equal(game.tools.hammer, 0);
  assert.equal(game.board[0][0], null);
  assert.equal(game.board[1][1], null);
  assert.notEqual(game.board[2][2], null, 'cell outside 3x3 blast radius survives');
  assert.equal(game.score, 4 * 15);
});

test('clearing lines recharges Rotate and Hammer tools up to MAX_TOOL_CHARGES (2)', () => {
  const game = createEmptyGame();
  game.tools = { rotate: 0, hammer: 0 };
  game.toolProgress = { rotate: 0, hammer: 0 };

  // Clear 3 rows at once -> charges Rotate (+1), Hammer progress = 3/5
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 7; c++) fillCell(game, r, c);
  }
  fillCell(game, 7, 7);
  game.tray = [makePieceFromShape(SHAPE_MAP.bar3_v, 'amber', 1), makePieceFromShape(SHAPE_MAP.domino_v, 'ice', 2), null];

  const r1 = game.placePiece(0, 0, 7);
  assert.equal(r1.lineCount, ROTATE_CHARGE_LINES);
  assert.equal(game.tools.rotate, 1);
  assert.equal(game.tools.hammer, 0);
  assert.deepEqual(r1.earnedTools, ['rotate']);

  // Clear 2 more rows -> total 5 lines -> Hammer charges (+1)
  for (let r = 4; r < 6; r++) {
    for (let c = 0; c < 7; c++) fillCell(game, r, c);
  }
  const r2 = game.placePiece(1, 4, 7);
  assert.equal(r2.lineCount, HAMMER_CHARGE_LINES - ROTATE_CHARGE_LINES);
  assert.equal(game.tools.hammer, 1);
  assert.ok(r2.earnedTools.includes('hammer'));

  // Hammer and Rotate never exceed MAX_TOOL_CHARGES
  game.tools = { rotate: MAX_TOOL_CHARGES, hammer: MAX_TOOL_CHARGES };
  for (let c = 0; c < 7; c++) fillCell(game, 6, c);
  game.tray = [makePieceFromShape(SHAPE_MAP.dot1, 'jade', 3), makePieceFromShape(SHAPE_MAP.dot1, 'ice', 4), null];
  game.placePiece(0, 6, 7);
  assert.equal(game.tools.rotate, MAX_TOOL_CHARGES);
  assert.equal(game.tools.hammer, MAX_TOOL_CHARGES);
});

test('smart fair tray generator guarantees at least 1 fitting piece on a tight non-empty board', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const game = createEmptyGame({ seed });
    // Fill entire board except two isolated 1x1 holes at (0,0) and (7,7)
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if ((r === 0 && c === 0) || (r === 7 && c === 7)) continue;
        fillCell(game, r, c);
      }
    }
    game.refillTray();
    assert.equal(game.hasAnyMove(), true, `seed ${seed}: fair tray must contain at least one fitting piece`);
  }
});

test('no-move detection triggers rescueNeeded when tools remain and gameover when out of moves & tools', () => {
  const fillCheckerLockedBoard = (g) => {
    // Leave (r, r) and (r, (r + 1) % 8) empty: every row/col has 2 empty cells (no accidental clears),
    // and no 3x3 square can possibly fit anywhere on the board.
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (c === r || c === (r + 1) % BOARD_SIZE) continue;
        fillCell(g, r, c);
      }
    }
  };

  // Case 1: With hammer/rotate still available -> rescueNeeded!
  const game = createEmptyGame();
  fillCheckerLockedBoard(game);
  game.tray = [
    makePieceFromShape(SHAPE_MAP.dot1, 'amber', 1),
    makePieceFromShape(SHAPE_MAP.sq3, 'coral', 2),
    null,
  ];
  const step1 = game.placePiece(0, 0, 0);
  assert.equal(step1.ok, true);
  assert.equal(step1.lineCount, 0);
  assert.equal(game.hasAnyMove(), false);
  assert.equal(game.rescueNeeded, true, 'hammer charge allows rescue');
  assert.equal(game.state, 'playing');

  // Case 2: With zero tools remaining -> immediate gameover!
  const game2 = createEmptyGame();
  game2.tools = { rotate: 0, hammer: 0 };
  fillCheckerLockedBoard(game2);
  game2.tray = [
    makePieceFromShape(SHAPE_MAP.dot1, 'amber', 1),
    makePieceFromShape(SHAPE_MAP.sq3, 'coral', 2),
    null,
  ];
  const step2 = game2.placePiece(0, 0, 0);
  assert.equal(step2.ok, true);
  assert.equal(step2.lineCount, 0);
  assert.equal(game2.hasAnyMove(), false);
  assert.equal(game2.state, 'gameover');
});

test('daily mode produces identical deterministic sequences for the same UTC date key', () => {
  const key = getDailyKey(new Date('2026-12-18T11:45:00Z'));
  assert.equal(key, '2026-12-18');

  const g1 = new CoreStackGame({ mode: 'daily', dailyKey: key });
  const g2 = new CoreStackGame({ mode: 'daily', dailyKey: key });
  const gOther = new CoreStackGame({ mode: 'daily', dailyKey: '2026-12-19' });

  const sig = (tray) => tray.map((p) => `${p.shapeId}:${p.color}`).join('|');
  assert.equal(sig(g1.tray), sig(g2.tray), 'same dailyKey yields identical opening tray');

  // Place all 3 pieces identically in both games and verify refilled tray also matches
  for (let i = 0; i < 3; i++) {
    const p = g1.tray[i];
    let placed = false;
    for (let r = 0; r < BOARD_SIZE && !placed; r++) {
      for (let c = 0; c < BOARD_SIZE && !placed; c++) {
        if (g1.canPlace(i, r, c)) {
          assert.equal(g1.placePiece(i, r, c).ok, true);
          assert.equal(g2.placePiece(i, r, c).ok, true);
          placed = true;
        }
      }
    }
    assert.equal(placed, true);
  }
  assert.equal(sig(g1.tray), sig(g2.tray), 'refilled tray stays deterministic in daily mode');
  assert.notEqual(g1.seed, gOther.seed, 'different UTC date yields different daily seed');
});

test('magnetic snap helpers and localStorage progress persistence work cleanly', () => {
  const game = createEmptyGame();
  const bar3 = makePieceFromShape(SHAPE_MAP.bar3_h, 'amber', 1);
  fillCell(game, 3, 2);

  // Near blocked cell (3,2), drag snap should magnetically settle to adjacent valid (2,2) or (4,2)
  const snap = findBestSnapPlacement(game, bar3, 2.6, 2.0);
  assert.deepEqual(snap, { row: 2, col: 2 });

  // Tap-to-place near right edge finds valid placement covering tapped cell (0,7)
  const tap = findTapPlacement(game, bar3, 0, 7);
  assert.deepEqual(tap, { row: 0, col: 5 });

  // Persistence round-trip under core_stack_v1
  const store = new Map();
  const fakeStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };
  saveProgress(
    { bestScore: 4250, bestCombo: 5, bestLines: 31, daily: { '2026-12-18': { bestScore: 2100 } }, muted: true },
    fakeStorage
  );
  assert.equal(store.has(CORE_STACK_STORAGE_KEY), true);
  const loaded = loadProgress(fakeStorage);
  assert.equal(loaded.bestScore, 4250);
  assert.equal(loaded.bestCombo, 5);
  assert.equal(loaded.bestLines, 31);
  assert.equal(loaded.daily['2026-12-18'].bestScore, 2100);
  assert.equal(loaded.muted, true);
});

test('Undo restores board, tray, score, streak, fever, tools, and deterministic RNG across place/rotate/hammer and recharges every 6 lines', () => {
  const game = createEmptyGame({ seed: 7777 });
  assert.equal(game.undoCharges, INITIAL_UNDO_CHARGES);
  assert.equal(game.canUndo(), false);
  assert.equal(game.undo().reason, 'no_snapshot');

  // 1. Place piece that clears a row AND triggers tray refill -> undo restores exact pre-move state & RNG
  for (let c = 0; c < 7; c++) fillCell(game, 0, c, 'ice');
  fillCell(game, 7, 7, 'coral');
  game.tray = [makePieceFromShape(SHAPE_MAP.dot1, 'amber', 10), null, null];
  game.streak = 2;
  game.feverStreak = 2;

  const snapBoardBefore = JSON.stringify(game.board);
  const snapTrayBefore = JSON.stringify(game.tray);
  const placed = game.placePiece(0, 0, 7);
  assert.equal(placed.ok, true);
  assert.equal(placed.refilled, true);
  assert.equal(placed.feverActive, true);
  assert.equal(game.feverActive, true);
  assert.equal(game.canUndo(), true);
  const refilledSigFirst = game.tray.map((p) => `${p.shapeId}:${p.color}`).join('|');

  // Invalid placement must NOT clobber the valid undo snapshot
  assert.equal(game.placePiece(0, -1, 0).ok, false);

  const u1 = game.undo();
  assert.equal(u1.ok, true);
  assert.equal(u1.type, 'undo');
  assert.equal(game.undoCharges, 0);
  assert.equal(JSON.stringify(game.board), snapBoardBefore);
  assert.equal(JSON.stringify(game.tray), snapTrayBefore);
  assert.equal(game.score, 0);
  assert.equal(game.streak, 2);
  assert.equal(game.feverStreak, 2);
  assert.equal(game.feverActive, false);
  assert.equal(game.linesCleared, 0);
  assert.equal(game.placements, 0);

  // Repeating the same placement produces the exact same refilled tray (RNG restored!)
  const placedAgain = game.placePiece(0, 0, 7);
  assert.equal(placedAgain.ok, true);
  const refilledSigSecond = game.tray.map((p) => `${p.shapeId}:${p.color}`).join('|');
  assert.equal(refilledSigSecond, refilledSigFirst, 'Undo must restore deterministic RNG state');

  // Cannot undo with 0 charges
  assert.equal(game.canUndo(), false);
  assert.equal(game.undo().reason, 'no_charges');

  // 2. Undo recharge every 6 lines cleared, capped at MAX_UNDO_CHARGES (2)
  const g2 = createEmptyGame({ seed: 8888 });
  g2.undoCharges = 0;
  g2.undoProgress = 0;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 7; c++) fillCell(g2, r, c);
  }
  for (let r = 4; r < 7; r++) {
    for (let c = 0; c < 7; c++) fillCell(g2, r, c);
  }
  fillCell(g2, 7, 7);
  g2.tray = [
    makePieceFromShape(SHAPE_MAP.bar3_v, 'amber', 1),
    makePieceFromShape(SHAPE_MAP.bar3_v, 'ice', 2),
    makePieceFromShape(SHAPE_MAP.dot1, 'jade', 3),
  ];

  const c1 = g2.placePiece(0, 0, 7);
  assert.equal(c1.lineCount, 3);
  assert.equal(g2.undoCharges, 0);
  assert.equal(g2.undoProgress, 3);

  const c2 = g2.placePiece(1, 4, 7);
  assert.equal(c2.lineCount, 3);
  assert.equal(g2.linesCleared, UNDO_CHARGE_LINES);
  assert.equal(g2.undoCharges, 1, '6 lines cleared must grant +1 undo charge');
  assert.ok(c2.earnedTools.includes('undo'));

  // 3. Undo after rotateTrayPiece restores original piece orientation and rotate charge
  g2.undoCharges = MAX_UNDO_CHARGES;
  g2.tools.rotate = 1;
  g2.tray = [makePieceFromShape(SHAPE_MAP.bar3_h, 'ice', 11), null, null];
  assert.equal(g2.rotateTrayPiece(0).ok, true);
  assert.equal(g2.tray[0].rows, 3);
  assert.equal(g2.tools.rotate, 0);
  assert.equal(g2.undo().ok, true);
  assert.equal(g2.tray[0].rows, 1);
  assert.equal(g2.tray[0].cols, 3);
  assert.equal(g2.tools.rotate, 1);
  assert.equal(g2.undoCharges, MAX_UNDO_CHARGES - 1);

  // 4. Undo after useHammer restores shattered blocks, score, and hammer charge
  g2.tools.hammer = 1;
  g2.board = Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(null));
  fillCell(g2, 2, 2, 'coral');
  fillCell(g2, 2, 3, 'amber');
  const scoreBeforeHammer = g2.score;
  assert.equal(g2.useHammer(2, 2).ok, true);
  assert.equal(g2.board[2][2], null);
  assert.equal(g2.tools.hammer, 0);
  assert.equal(g2.score, scoreBeforeHammer + 30);
  assert.equal(g2.undo().ok, true);
  assert.equal(g2.board[2][2].color, 'coral');
  assert.equal(g2.board[2][3].color, 'amber');
  assert.equal(g2.tools.hammer, 1);
  assert.equal(g2.score, scoreBeforeHammer);
  assert.equal(g2.undo().reason, 'no_snapshot', 'single-step undo clears snapshot after use');
});

test('Fever Mode activates on 3+ consecutive clears for 2x score multiplier and resets on a non-clearing move', () => {
  const game = createEmptyGame({ seed: 5555 });
  assert.equal(game.feverStreak, 0);
  assert.equal(game.feverActive, false);

  const setupRowClear = (rowIdx) => {
    for (let c = 0; c < 7; c++) fillCell(game, rowIdx, c, 'ice');
  };
  fillCell(game, 7, 0, 'coral'); // keep board non-empty to isolate from Perfect Clear

  game.tray = [
    makePieceFromShape(SHAPE_MAP.dot1, 'amber', 1),
    makePieceFromShape(SHAPE_MAP.dot1, 'ice', 2),
    makePieceFromShape(SHAPE_MAP.dot1, 'jade', 3),
  ];

  // Clear #1 -> feverStreak 1, 1x
  setupRowClear(0);
  const m1 = game.placePiece(0, 0, 7);
  assert.equal(m1.feverStreak, 1);
  assert.equal(m1.feverActive, false);
  assert.equal(m1.feverMultiplier, 1);
  assert.equal(m1.totalPoints, 10 + 100);

  // Clear #2 -> feverStreak 2, 1x
  setupRowClear(1);
  const m2 = game.placePiece(1, 1, 7);
  assert.equal(m2.feverStreak, 2);
  assert.equal(m2.feverActive, false);
  assert.equal(m2.feverMultiplier, 1);
  assert.equal(m2.totalPoints, 10 + 200);

  // Clear #3 -> feverStreak 3 (FEVER_THRESHOLD), feverActive = true, 2x multiplier!
  setupRowClear(2);
  const m3 = game.placePiece(2, 2, 7);
  assert.equal(m3.feverStreak, FEVER_THRESHOLD);
  assert.equal(m3.feverActive, true);
  assert.equal(m3.feverJustActivated, true);
  assert.equal(m3.feverMultiplier, FEVER_MULTIPLIER);
  assert.equal(m3.totalPoints, (10 + 300) * FEVER_MULTIPLIER, '3rd consecutive clear doubles score via 2x Fever');
  assert.equal(game.feverActive, true);

  // Clear #4 -> stays in Fever Mode (2x)
  game.tray = [
    makePieceFromShape(SHAPE_MAP.dot1, 'amber', 4),
    makePieceFromShape(SHAPE_MAP.dot1, 'ice', 5),
    null,
  ];
  setupRowClear(3);
  const m4 = game.placePiece(0, 3, 7);
  assert.equal(m4.feverStreak, 4);
  assert.equal(m4.feverActive, true);
  assert.equal(m4.feverJustActivated, false);
  assert.equal(m4.feverMultiplier, FEVER_MULTIPLIER);
  assert.equal(m4.totalPoints, (10 + 400) * FEVER_MULTIPLIER);

  // Non-clearing move resets Fever Mode immediately
  const m5 = game.placePiece(1, 6, 6);
  assert.equal(m5.lineCount, 0);
  assert.equal(m5.feverStreak, 0);
  assert.equal(m5.feverActive, false);
  assert.equal(m5.feverMultiplier, 1);
  assert.equal(game.feverActive, false);
  assert.equal(game.feverStreak, 0);
});

test('findBestPlacement() is pure, deterministic, prioritizes cross-clears & line clears, avoids holes, and matches actual scoreGain', () => {
  // 1. Cross-clear beats single-line clear and non-clear
  const game = createEmptyGame({ seed: 1234 });
  for (let c = 0; c < BOARD_SIZE; c++) {
    if (c !== 4) fillCell(game, 3, c, 'ice');
  }
  for (let r = 0; r < BOARD_SIZE; r++) {
    if (r !== 3) fillCell(game, r, 4, 'jade');
  }
  fillCell(game, 0, 0, 'coral');

  game.tray = [
    makePieceFromShape(SHAPE_MAP.sq2, 'ice', 1),
    makePieceFromShape(SHAPE_MAP.dot1, 'amber', 2),
    null,
  ];

  const boardSnap = JSON.stringify(game.board);
  const best1 = game.findBestPlacement();
  const best2 = game.findBestPlacement();
  assert.deepEqual(best1, best2, 'findBestPlacement must be deterministic');
  assert.equal(JSON.stringify(game.board), boardSnap, 'findBestPlacement must not mutate board');
  assert.equal(best1.slotIndex, 1);
  assert.equal(best1.row, 3);
  assert.equal(best1.col, 4);
  assert.deepEqual(best1.clearRows, [3]);
  assert.deepEqual(best1.clearCols, [4]);

  const actual = game.placePiece(best1.slotIndex, best1.row, best1.col);
  assert.equal(actual.totalPoints, best1.scoreGain, 'scoreGain must match exact placePiece score');

  // 2. Penalizes creating isolated 1x1 holes when a clean snug placement exists
  const gHole = createEmptyGame({ seed: 2345 });
  // Leave only (0,0) and (0,1) open in top-left corner enclosed by blocks on row 1 and col 2,
  // and open space elsewhere; placing dot1 at (0,1) would trap (0,0) as an isolated hole!
  fillCell(gHole, 1, 0);
  fillCell(gHole, 1, 1);
  fillCell(gHole, 1, 2);
  fillCell(gHole, 0, 2);
  gHole.tray = [makePieceFromShape(SHAPE_MAP.dot1, 'amber', 1), null, null];
  const holeChoice = gHole.findBestPlacement();
  assert.ok(holeChoice);
  assert.notEqual(
    `${holeChoice.row},${holeChoice.col}`,
    '0,1',
    'findBestPlacement should avoid trapping (0,0) as an isolated hole'
  );

  // 3. Returns null when no valid placement exists
  const gFull = createEmptyGame({ seed: 3456 });
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) fillCell(gFull, r, c);
  }
  gFull.tray = [makePieceFromShape(SHAPE_MAP.dot1, 'amber', 1), null, null];
  assert.equal(gFull.findBestPlacement(), null);
});

test('anti-deadlock refillTray() smartly replaces slot 0 with a fitting shape deterministically when rolls miss', () => {
  const buildSingleHoleBoard = (g) => {
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (r === 4 && c === 4) continue;
        fillCell(g, r, c);
      }
    }
  };

  let slot0FallbackVerified = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const gA = createEmptyGame({ seed });
    const gB = createEmptyGame({ seed });
    buildSingleHoleBoard(gA);
    buildSingleHoleBoard(gB);

    gA.refillTray();
    gB.refillTray();

    assert.equal(gA.hasAnyMove(), true, `seed ${seed}: must always deal a playable tray`);
    assert.deepEqual(
      gA.tray.map((p) => `${p.shapeId}:${p.color}`),
      gB.tray.map((p) => `${p.shapeId}:${p.color}`),
      'anti-deadlock refill must stay deterministic for same seed'
    );
    // If slots 1 and 2 cannot fit, slot 0 MUST be the rescued dot1 fitting piece
    if (!gA.canPieceFitAnywhere(gA.tray[1]) && !gA.canPieceFitAnywhere(gA.tray[2])) {
      assert.equal(gA.canPieceFitAnywhere(gA.tray[0]), true, 'fallback replacement must go into slot 0');
      assert.equal(gA.tray[0].shapeId, 'dot1');
      slot0FallbackVerified++;
    }
  }
  assert.ok(slot0FallbackVerified >= 15, `expected slot-0 fallback to trigger across seeds, got ${slot0FallbackVerified}`);
});

test('core-stack hygiene: zero banned purples, zero innerHTML, synced SW v2 & ?v=2, safe viewport', () => {
  const bannedPurple = ['#667eea', '#764ba2', '#a855f7', '#c084fc', '#e879f9', '#818cf8', '#7c3aed', '#6366f1'];
  const files = [
    'index.html',
    'css/core-stack.css',
    'icons/icon.svg',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/app.js',
    'sw.js',
    'manifest.webmanifest',
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.join(GAME_ROOT, rel), 'utf8');
    const lower = content.toLowerCase();
    for (const hex of bannedPurple) {
      assert.equal(lower.includes(hex), false, `${rel} must not contain banned purple hex ${hex}`);
    }
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must not use .innerHTML`);
    }
  }

  const swText = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(swText.includes("CACHE_PREFIX = 'core-stack-'"));
  assert.ok(swText.includes('v2'), 'sw.js cache version should be bumped to v2');
  assert.equal(swText.includes('caches.match('), false, 'sw.js must use scoped cache.match()');

  const htmlText = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(htmlText.includes('./css/core-stack.css?v=2'));
  assert.ok(htmlText.includes('./js/app.js?v=2'));
  assert.ok(htmlText.includes('id="cs-tool-undo"'));
  assert.ok(htmlText.includes('id="cs-tool-hint"'));
  assert.ok(htmlText.includes('id="cs-fever-badge"'));
  assert.equal(/maximum-scale|user-scalable\s*=\s*no/i.test(htmlText), false, 'viewport must not block zoom');
});

