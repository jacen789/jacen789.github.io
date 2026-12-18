import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SweepZeroGame,
  DIFFICULTIES,
  DAILY_DIFFICULTY,
  getDailyKey,
  createRng,
} from '../js/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

test('guaranteed 3×3 mine-free first click across all 3 difficulties and positions', () => {
  const configs = [
    { difficulty: 'easy', clicks: [[0, 0], [4, 4], [8, 8]] },
    { difficulty: 'medium', clicks: [[0, 11], [6, 5], [11, 0]] },
    { difficulty: 'hard', clicks: [[0, 0], [8, 8], [15, 15]] },
  ];

  for (const cfg of configs) {
    const preset = DIFFICULTIES[cfg.difficulty];
    for (const [r, c] of cfg.clicks) {
      const game = new SweepZeroGame();
      game.start({ difficulty: cfg.difficulty, seed: `safe-first-${cfg.difficulty}-${r}-${c}` });
      assert.equal(game.minesPlaced, false);
      assert.equal(game.status, 'ready');

      const res = game.reveal(r, c);
      assert.equal(res.ok, true);
      assert.equal(res.action, 'reveal');
      assert.equal(game.minesPlaced, true);
      assert.equal(game.status, 'playing');

      // 校验总雷数准确
      const actualMines = game.cells.filter((cell) => cell.isMine).length;
      assert.equal(actualMines, preset.mines);

      // 校验首击点及其完整 3×3 邻域 100% 无雷
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const nb = game.getCell(r + dr, c + dc);
          if (!nb) continue;
          assert.equal(nb.isMine, false, `3×3 cell (${nb.row},${nb.col}) must be mine-free`);
        }
      }

      assert.equal(game.getCell(r, c).adjacentMines, 0);
      assert.ok(res.revealedCells.length >= 4, 'first click must cascade-open safe zone');
    }
  }
});

test('flood-fill BFS reveal computes wave distances and counts revealed safe cells accurately', () => {
  // 5×5 棋盘，仅在右下角 (4,4) 放 1 颗雷
  const game = new SweepZeroGame();
  game.start({
    rows: 5,
    cols: 5,
    presetMines: [[4, 4]],
  });

  const res = game.reveal(0, 0);
  assert.equal(res.ok, true);
  assert.equal(res.action, 'reveal');
  // 仅剩 (4,4) 一颗雷，因此全部 24 个安全格都应被 BFS 展开并直接获胜！
  assert.equal(res.revealedCells.length, 24);
  assert.equal(game.getCell(0, 0).wave, 0);
  assert.equal(game.getCell(1, 1).wave, 1);
  assert.equal(game.getCell(2, 2).wave, 2);
  assert.equal(game.getCell(3, 3).wave, 3);
  assert.ok(res.maxWave >= 3);
  assert.equal(game.status, 'won');
  assert.equal(game.getCell(4, 4).flagged, true, 'victory should auto-flag remaining mines');
  assert.equal(game.minesLeft, 0);
});

test('smart chording and quick auto-flag work seamlessly on numbered cells', () => {
  // 4×4 棋盘，雷在 (0,0) 和 (0,2)
  const game = new SweepZeroGame();
  game.start({
    rows: 4,
    cols: 4,
    presetMines: [[0, 0], [0, 2]],
    shieldEnabled: false,
  });

  // 揭开 (1,1)：周围 2 雷 (0,0) 与 (0,2)
  assert.equal(game.reveal(1, 1).ok, true);
  assert.equal(game.getCell(1, 1).adjacentMines, 2);
  assert.equal(game.isChordReady(1, 1), false);

  // 未标够旗时禁止连锁展开
  const badChord = game.chord(1, 1);
  assert.equal(badChord.ok, false);
  assert.equal(badChord.reason, 'flags_mismatch');

  // 揭开 (0,1)（数字 2，周边仅剩未开格 (0,0),(0,2) 和其他已揭格）
  // 先揭开 (1,0) 和 (1,2) 让 (0,1) 仅剩 2 个未开格 -> 测试 Quick Auto-Flag!
  assert.equal(game.reveal(1, 0).ok, true);
  assert.equal(game.reveal(1, 2).ok, true);
  assert.equal(game.reveal(0, 1).ok, true);
  assert.equal(game.getCell(0, 1).adjacentMines, 2);
  assert.equal(game.isQuickFlagReady(0, 1), true);

  const autoFlag = game.quickAutoFlag(0, 1);
  assert.equal(autoFlag.ok, true);
  assert.equal(autoFlag.action, 'auto_flag');
  assert.equal(autoFlag.flaggedCells.length, 2);
  assert.equal(game.getCell(0, 0).flagged, true);
  assert.equal(game.getCell(0, 2).flagged, true);

  // 此时 (1,1) 的「2」已满足，可以一键连锁展开！
  assert.equal(game.isChordReady(1, 1), true);
  const chordRes = game.chord(1, 1);
  assert.equal(chordRes.ok, true);
  assert.equal(chordRes.action, 'chord');
  assert.ok(chordRes.revealedCells.length >= 3);
  assert.equal(game.chordsCount, 1);

  // (1,2) 的「1」也已由 (0,2) 标旗满足，连锁展开右上角 (0,3) 后清空全盘获胜！
  assert.equal(game.isChordReady(1, 2), true);
  const finalChord = game.chord(1, 2);
  assert.equal(finalChord.ok, true);
  assert.equal(game.chordsCount, 2);
  assert.equal(game.status, 'won');
});

test('energy shield absorbs 1 accidental mine click and locks flag; unprotected mode detonates immediately', () => {
  // 1) 开启能量护盾：吸收第 1 次雷击并锁定旗帜，第 2 次才引爆
  const shielded = new SweepZeroGame();
  shielded.start({
    rows: 4,
    cols: 4,
    presetMines: [[0, 0], [0, 3]],
    shieldEnabled: true,
  });

  assert.equal(shielded.shieldsLeft, 1);
  assert.equal(shielded.isPureExpert, false);

  const hit1 = shielded.reveal(0, 0);
  assert.equal(hit1.ok, true);
  assert.equal(hit1.action, 'shield_absorb');
  assert.equal(shielded.status, 'playing');
  assert.equal(shielded.shieldsLeft, 0);
  assert.equal(shielded.shieldUsedCount, 1);
  assert.equal(shielded.getCell(0, 0).flagged, true);
  assert.equal(shielded.getCell(0, 0).shieldSaved, true);

  // 护盾锁定的雷不可被误撤旗
  const unflagLocked = shielded.toggleFlag(0, 0);
  assert.equal(unflagLocked.ok, false);
  assert.equal(unflagLocked.reason, 'shield_locked');

  // 护盾耗尽后再次误触地雷立即引爆失败
  const hit2 = shielded.reveal(0, 3);
  assert.equal(hit2.ok, true);
  assert.equal(hit2.action, 'detonate');
  assert.equal(shielded.status, 'lost');
  assert.equal(shielded.getCell(0, 3).detonated, true);

  // 2) 关闭能量护盾：首次触雷即刻失败；无护盾通关享有纯粹专家标识
  const pureFail = new SweepZeroGame();
  pureFail.start({
    rows: 4,
    cols: 4,
    presetMines: [[0, 0]],
    shieldEnabled: false,
  });
  assert.equal(pureFail.isPureExpert, true);
  const boom = pureFail.reveal(0, 0);
  assert.equal(boom.action, 'detonate');
  assert.equal(pureFail.status, 'lost');

  const pureWin = new SweepZeroGame();
  pureWin.start({
    rows: 4,
    cols: 4,
    presetMines: [[3, 3]],
    shieldEnabled: false,
  });
  pureWin.reveal(0, 0);
  assert.equal(pureWin.status, 'won');
  assert.equal(pureWin.isPureExpert, true);
});

test('findLogicalMove performs single-cell, coupled-subset (1-1, 1-2-1, non-subset), global, contradiction, and lowest-risk deductions', () => {
  // 0) 开局前提示首击中央
  const readyGame = new SweepZeroGame();
  readyGame.start({ difficulty: 'easy', seed: 'ready-hint' });
  const firstHint = readyGame.findLogicalMove();
  assert.equal(firstHint.rule, 'first_click');
  assert.equal(firstHint.deterministic, true);
  assert.deepEqual({ row: firstHint.row, col: firstHint.col }, { row: 4, col: 4 });

  // 1) 单格直接安全推导 (single_safe)
  const gSingleSafe = new SweepZeroGame();
  gSingleSafe.start({ rows: 3, cols: 3, presetMines: [[0, 0]] });
  gSingleSafe.reveal(1, 1); // 数字 1
  gSingleSafe.toggleFlag(0, 0);
  const m1 = gSingleSafe.findLogicalMove();
  assert.equal(m1.type, 'safe');
  assert.equal(m1.rule, 'single_safe');
  assert.equal(m1.deterministic, true);
  assert.ok(m1.reason.includes('(2,2)'));

  // 2) 单格直接必雷推导 (single_mine)
  // 4×3 棋盘：雷在 (0,0), (0,1), (0,2), (3,0), (3,2)，揭开第 1、2 行全部 6 格（均非 0，不会自动展开第 3 行）
  // (1,1)=3 周围仅剩 (0,0),(0,1),(0,2) 三个未开格，必定全为地雷！
  const gSingleMine = new SweepZeroGame();
  gSingleMine.start({ rows: 4, cols: 3, presetMines: [[0, 0], [0, 1], [0, 2], [3, 0], [3, 2]] });
  gSingleMine.reveal(1, 0);
  gSingleMine.reveal(1, 1);
  gSingleMine.reveal(1, 2);
  gSingleMine.reveal(2, 0);
  gSingleMine.reveal(2, 1);
  gSingleMine.reveal(2, 2);
  assert.equal(gSingleMine.status, 'playing');
  const m2 = gSingleMine.findLogicalMove();
  assert.equal(m2.type, 'mine');
  assert.equal(m2.rule, 'single_mine');
  assert.equal(m2.deterministic, true);
  assert.ok(m2.targets.length >= 2);

  // 3) 联立子集差集推导：经典贴边 1-1 推出第 3 格必安全 (subset_safe)
  // 3×4 棋盘：雷在 (1,0) 与 (2,3)（避免全局余雷抢先命中），揭开第 0 行 (0,0)=1, (0,1)=1
  // (0,0) 的未开邻格={(1,0),(1,1)}, rem=1；(0,1) 的未开邻格={(1,0),(1,1),(1,2)}, rem=1
  // 差集推出 (1,2) 必定安全！
  const gSubset11 = new SweepZeroGame();
  gSubset11.start({ rows: 3, cols: 4, presetMines: [[1, 0], [2, 3]] });
  gSubset11.reveal(0, 0);
  gSubset11.reveal(0, 1);
  assert.equal(gSubset11.getCell(0, 0).adjacentMines, 1);
  assert.equal(gSubset11.getCell(0, 1).adjacentMines, 1);
  const mSubset = gSubset11.findLogicalMove();
  assert.equal(mSubset.type, 'safe');
  assert.equal(mSubset.rule, 'subset_safe');
  assert.equal(mSubset.deterministic, true);
  assert.ok(
    mSubset.targets.some((t) => t.row === 1 && t.col === 2),
    'subset difference must deduce (1,2) as guaranteed safe'
  );
  assert.ok(
    mSubset.targets.some((t) => t.row === 0 && t.col === 2),
    'subset difference must deduce (0,2) as guaranteed safe'
  );

  // 4) 经典 1-2-1 贴墙联立差集推导必雷 (coupled_mine)
  // 3×3 棋盘：雷在 (1,0), (1,2), (2,1)，揭开顶行 (0,0)=1, (0,1)=2, (0,2)=1
  // 单格均无法直接推导，联立 (0,0) 与 (0,1) 差集必推出 (1,2) 为地雷！
  const g121 = new SweepZeroGame();
  g121.start({ rows: 3, cols: 3, presetMines: [[1, 0], [1, 2], [2, 1]] });
  g121.reveal(0, 0);
  g121.reveal(0, 1);
  g121.reveal(0, 2);
  assert.equal(g121.getCell(0, 0).adjacentMines, 1);
  assert.equal(g121.getCell(0, 1).adjacentMines, 2);
  assert.equal(g121.getCell(0, 2).adjacentMines, 1);
  const m121 = g121.findLogicalMove();
  assert.equal(m121.type, 'mine');
  assert.equal(m121.rule, 'coupled_mine');
  assert.equal(m121.deterministic, true);
  assert.ok(
    (m121.row === 1 && m121.col === 2) || (m121.row === 1 && m121.col === 0),
    `1-2-1 must deduce outer mine at (1,0) or (1,2), got (${m121.row},${m121.col})`
  );

  // 5) 一般非子集联立差集推导 (coupled_safe):
  // 3×4 棋盘：雷在 (1,2), (1,3), (2,0)
  // 揭开 (0,1)=1 (未开={ (1,0),(1,1),(1,2) }), (0,2)=2 (未开={ (1,1),(1,2),(1,3) })
  // 联立差集 diff = 2 - 1 = 1 = |onlyB| => onlyA={(1,0)} 必定安全，onlyB={(1,3)} 必为地雷！
  const gCoupledGeneral = new SweepZeroGame();
  gCoupledGeneral.start({ rows: 3, cols: 4, presetMines: [[1, 2], [1, 3], [2, 0]] });
  gCoupledGeneral.getCell(0, 0).revealed = true;
  gCoupledGeneral.getCell(0, 3).revealed = true;
  gCoupledGeneral.revealedSafeCount += 2;
  gCoupledGeneral.reveal(0, 1);
  gCoupledGeneral.reveal(0, 2);
  gCoupledGeneral.getCell(0, 0).adjacentMines = 0;
  gCoupledGeneral.getCell(0, 3).adjacentMines = 0;
  const mCoupled = gCoupledGeneral.findLogicalMove();
  assert.equal(mCoupled.type, 'safe');
  assert.equal(mCoupled.rule, 'coupled_safe');
  assert.equal(mCoupled.deterministic, true);
  assert.deepEqual({ row: mCoupled.row, col: mCoupled.col }, { row: 1, col: 0 });

  // 6) 全局余雷归零推导 (global_zero)
  const gGlobalZero = new SweepZeroGame();
  gGlobalZero.start({ rows: 3, cols: 3, presetMines: [[0, 0]] });
  gGlobalZero.reveal(0, 1); // 数字 1，(0,0) 在旁
  gGlobalZero.toggleFlag(0, 0); // 标完唯一地雷，再把 (0,1) 周围全揭完只剩远端 (2,2)
  gGlobalZero.reveal(1, 0);
  gGlobalZero.reveal(1, 1);
  gGlobalZero.reveal(1, 2);
  gGlobalZero.reveal(0, 2);
  gGlobalZero.reveal(2, 0);
  gGlobalZero.reveal(2, 1);
  // 若 (2,2) 还没因为 BFS 被揭开，手动构造仅剩孤立外围安全格场景：
  const gGlobalIso = new SweepZeroGame();
  gGlobalIso.start({ rows: 4, cols: 4, presetMines: [[0, 0]] });
  gGlobalIso.status = 'playing';
  gGlobalIso.toggleFlag(0, 0);
  const mGlobal = gGlobalIso.findLogicalMove();
  assert.equal(mGlobal.type, 'safe');
  assert.equal(mGlobal.rule, 'global_zero');
  assert.equal(mGlobal.deterministic, true);

  // 7) 误标冲突检测 (contradiction)
  const gConflict = new SweepZeroGame();
  gConflict.start({ rows: 3, cols: 3, presetMines: [[0, 0]] });
  gConflict.reveal(1, 1); // 数字 1
  gConflict.toggleFlag(0, 0);
  gConflict.toggleFlag(0, 1); // 多标 1 旗
  const mConflict = gConflict.findLogicalMove();
  assert.equal(mConflict.type, 'contradiction');

  // 8) 真实概率边界诚实返回最低风险估算 (lowest_risk)
  const gGuess = new SweepZeroGame();
  gGuess.start({ rows: 3, cols: 3, presetMines: [[0, 0], [2, 2]] });
  gGuess.reveal(0, 1); // 邻接 (0,0) 雷 => adjacentMines = 1
  const mGuess = gGuess.findLogicalMove();
  assert.equal(mGuess.type, 'guess');
  assert.equal(mGuess.rule, 'lowest_risk');
  assert.equal(mGuess.deterministic, false);
  assert.ok(mGuess.safePercent >= 70 && mGuess.safePercent <= 85, `expected ~80% safe, got ${mGuess.safePercent}%`);
});

test('deterministic daily seed and daily key produce identical boards on identical first click', () => {
  const fixedDate = new Date(2026, 11, 18);
  const key = getDailyKey(fixedDate);
  assert.equal(key, 'sweep-zero-daily-2026-12-18');

  const rngA = createRng(key);
  const rngB = createRng(key);
  assert.deepEqual(
    [rngA(), rngA(), rngA()],
    [rngB(), rngB(), rngB()]
  );

  const g1 = new SweepZeroGame();
  const g2 = new SweepZeroGame();
  g1.start({ mode: 'daily', date: fixedDate });
  g2.start({ mode: 'daily', date: fixedDate });

  assert.equal(g1.difficulty, DAILY_DIFFICULTY);
  assert.equal(g1.rows, 12);
  assert.equal(g1.cols, 12);
  assert.equal(g1.mines, 22);
  assert.equal(g1.dailyKey, key);

  g1.reveal(5, 6);
  g2.reveal(5, 6);

  assert.deepEqual(
    g1.cells.map((c) => [c.isMine, c.adjacentMines, c.revealed]),
    g2.cells.map((c) => [c.isMine, c.adjacentMines, c.revealed])
  );
});

test('audio and app modules import safely in Node and persist stats under sweep_zero_v1', async () => {
  const audioMod = await import('../js/audio.js');
  const appMod = await import('../js/app.js');

  assert.equal(typeof audioMod.SweepZeroAudio, 'function');
  assert.equal(appMod.STORAGE_KEY, 'sweep_zero_v1');

  const audio = new audioMod.SweepZeroAudio();
  assert.doesNotThrow(() => {
    audio.playReveal(1, 0);
    audio.playReveal(14, 4);
    audio.playChord(6, 2);
    audio.playFlag(true);
    audio.playFlag(false);
    audio.playHint('safe');
    audio.playShieldAbsorb();
    audio.playDetonate();
    audio.playVictory();
    audio.playError();
  });

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };

  let stats = appMod.loadStats(mockStorage);
  assert.deepEqual(stats.bestTimes, { easy: null, medium: null, hard: null });
  assert.equal(stats.wins, 0);
  assert.equal(stats.streak, 0);
  assert.equal(stats.gamesPlayed, 0);

  // 赢一局 9×9 纯粹专家
  const r1 = appMod.recordGameResult(stats, {
    difficulty: 'easy',
    mode: 'standard',
    won: true,
    elapsedSeconds: 32.4,
    isPureExpert: true,
  });
  assert.equal(r1.isNewBest, true);
  assert.equal(r1.isNewPureBest, true);
  assert.equal(r1.stats.bestTimes.easy, 32.4);
  assert.equal(r1.stats.wins, 1);
  assert.equal(r1.stats.streak, 1);
  assert.equal(r1.stats.gamesPlayed, 1);

  // 赢一局每日挑战
  const r2 = appMod.recordGameResult(r1.stats, {
    difficulty: 'medium',
    mode: 'daily',
    dailyKey: 'sweep-zero-daily-2026-12-18',
    won: true,
    elapsedSeconds: 68.5,
    isPureExpert: false,
  });
  assert.equal(r2.isNewDailyBest, true);
  assert.equal(r2.stats.streak, 2);
  assert.equal(r2.stats.bestTimes.medium, 68.5);

  // 输一局重置连胜
  const r3 = appMod.recordGameResult(r2.stats, {
    difficulty: 'hard',
    mode: 'standard',
    won: false,
    elapsedSeconds: 45,
  });
  assert.equal(r3.stats.streak, 0);
  assert.equal(r3.stats.wins, 2);
  assert.equal(r3.stats.gamesPlayed, 3);
  assert.equal(r3.stats.bestTimes.hard, null);

  assert.equal(appMod.saveStats(r3.stats, mockStorage), true);
  const loaded = appMod.loadStats(mockStorage);
  assert.deepEqual(loaded.bestTimes, { easy: 32.4, medium: 68.5, hard: null });
  assert.equal(loaded.wins, 2);
  assert.equal(loaded.streak, 0);
  assert.equal(loaded.gamesPlayed, 3);
  assert.equal(appMod.formatTime(68.5), '01:08');
  assert.equal(appMod.formatTime(68.5, true), '01:08.5');
});

test('static hygiene: zero banned purple hexes, zero innerHTML, relative paths, SW precache, dialog fallback', () => {
  const filesToScan = [
    'index.html',
    'css/sweep-zero.css',
    'js/engine.js',
    'js/audio.js',
    'js/app.js',
    'icons/icon.svg',
    'manifest.webmanifest',
    'sw.js',
  ];

  const bannedTokens = [
    '#667eea',
    '#764ba2',
    '#a855f7',
    '#c084fc',
    '#e879f9',
    '#818cf8',
    '#7c3aed',
    '#6366f1',
    '棱镜',
    '装备',
    '紫穹',
    '紫电',
    '紫能',
    '幽靛',
  ];
  const segmentUnitRe = /(?:\d+\s*|\}\s*)节/;

  // 保留既有 cover.webp
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')), 'cover.webp must be preserved');

  for (const rel of filesToScan) {
    const abs = path.join(GAME_ROOT, rel);
    assert.ok(fs.existsSync(abs), `${rel} must exist`);
    const content = fs.readFileSync(abs, 'utf8');
    const lower = content.toLowerCase();
    for (const token of bannedTokens) {
      assert.equal(lower.includes(token.toLowerCase()), false, `${rel} must not contain "${token}"`);
    }
    assert.equal(segmentUnitRe.test(content), false, `${rel} must not contain digit+节`);
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must never use .innerHTML`);
    }
  }

  // Service Worker 规范与完整 precache 校验
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'sweep-zero-';"));
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not use unscoped caches.match(');
  for (const entry of [
    './',
    './index.html',
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/sweep-zero.css',
    './js/engine.js',
    './js/audio.js',
    './js/app.js',
  ]) {
    assert.ok(sw.includes(`'${entry}'`), `sw.js must precache ${entry}`);
  }

  // index.html 规范校验
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('closedby="any"'));
  assert.ok(html.includes('<script type="module" src="./js/app.js?v=1">'));
  assert.equal(html.includes('user-scalable=no'), false);
  assert.equal(html.includes('maximum-scale'), false);
  assert.equal(/(?:src|href)="\/[^/]/.test(html), false, 'index.html must use relative paths only');

  // CSS color-scheme 校验
  const css = fs.readFileSync(path.join(GAME_ROOT, 'css/sweep-zero.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));

  // app.js dialog closedBy fallback 与 SW 注册校验
  const appSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appSrc.includes("'closedBy' in HTMLDialogElement.prototype"));
  assert.ok(appSrc.includes("register('./sw.js')"));
});
