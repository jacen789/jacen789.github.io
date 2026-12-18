import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOARD_SIZE,
  HAMMER_CHARGE_LINES,
  MAX_TOOL_CHARGES,
  PERFECT_CLEAR_BONUS,
  ROTATE_CHARGE_LINES,
  SHAPES,
  SHAPE_MAP,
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
