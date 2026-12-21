import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GRID_SIZE,
  GEM_TYPES,
  SPECIAL_TYPES,
  BUFF_POOL,
  BLITZ_DURATION,
  BLITZ_BONUS_SEC,
  FEVER_MAX,
  StarMatchGame,
  detectMatches,
  getDailyKey,
} from '../js/engine.js';
import { StarMatchRenderer, GEM_PALETTE } from '../js/render.js';
import { StarMatchAudio } from '../js/audio.js';
import {
  STORAGE_KEY,
  createDefaultCareer,
  loadCareer,
  saveCareer,
  recordRunResult,
  parseInitialMode,
  StarMatchApp,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

/**
 * 辅助构造一个完全无初始三连的干净棋盘（默认交错分布，可覆写指定格子）
 */
function buildCleanGrid(game, overrides = []) {
  // 模式 (r * 2 + c) % 6 在 8x8 内横竖均不存在任何 3 连
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      game.grid[r][c] = { id: 100 + r * 8 + c, color: (r * 2 + c) % 6, special: null };
    }
  }
  game.ice = Array.from({ length: GRID_SIZE }, () => new Array(GRID_SIZE).fill(0));
  for (const [r, c, color, special = null] of overrides) {
    game.grid[r][c] = {
      id: 1000 + r * 8 + c,
      color: special === SPECIAL_TYPES.CORE ? -1 : color,
      special,
    };
  }
  assert.equal(detectMatches(game.grid).length, 0, 'test fixture grid must begin with 0 immediate matches');
}

test('6 colorblind-friendly gems have distinct colors & shapes, and initial boards always have 0 matches & >=1 valid swap', () => {
  assert.equal(GRID_SIZE, 8);
  assert.equal(GEM_TYPES.length, 6);
  assert.equal(GEM_PALETTE.length, 6);

  const uniqueColors = new Set(GEM_TYPES.map((g) => g.color.toLowerCase()));
  const uniqueShapes = new Set(GEM_TYPES.map((g) => g.shape));
  assert.equal(uniqueColors.size, 6, 'all 6 gem types must have distinct colors');
  assert.equal(uniqueShapes.size, 6, 'all 6 gem types must have distinct geometric shapes');

  for (let i = 0; i < 20; i += 1) {
    const game = new StarMatchGame();
    game.start({ mode: i % 2 === 0 ? 'campaign' : 'blitz', seed: `init-check-${i}` });
    assert.equal(detectMatches(game.grid).length, 0, `seed init-check-${i} must start with 0 matches`);
    assert.ok(game.findAllValidSwaps().length >= 1, `seed init-check-${i} must start with >= 1 valid move`);
  }
});

test('3-match, 4-match Line Beam, L/T Nova Bomb, and 5-match Solar Core creation', () => {
  // 1) 普通 3 连消除
  const g3 = new StarMatchGame();
  g3.start({ mode: 'campaign', seed: 'match3-seed' });
  buildCleanGrid(g3, [
    [3, 0, 5], [3, 1, 0], [3, 2, 0], [3, 3, 2], [3, 4, 0], [3, 5, 3],
    [2, 1, 3], [2, 2, 4], [2, 3, 5], [2, 4, 1],
    [4, 1, 4], [4, 2, 5], [4, 3, 1], [4, 4, 2],
  ]);
  const r3 = g3.swap(3, 3, 3, 4);
  assert.equal(r3.ok, true);
  assert.ok(r3.clearedCount >= 3);
  const w3 = r3.steps.find((s) => s.type === 'clear');
  assert.equal(w3.spawned.length, 0, '3-match must not spawn special gem');

  // 2) 横向 4 连 -> beam_h
  const g4h = new StarMatchGame();
  g4h.start({ mode: 'campaign', seed: 'match4h-seed' });
  buildCleanGrid(g4h, [
    [4, 0, 4], [4, 1, 1], [4, 2, 1], [4, 3, 3], [4, 4, 1], [4, 5, 2],
    [3, 3, 1],
    [5, 3, 4],
  ]);
  const r4h = g4h.swap(3, 3, 4, 3);
  assert.equal(r4h.ok, true);
  const w4h = r4h.steps.find((s) => s.type === 'clear');
  assert.equal(w4h.spawned.length, 1);
  assert.equal(w4h.spawned[0].special, SPECIAL_TYPES.BEAM_H);
  assert.equal(w4h.spawned[0].r, 4);
  assert.equal(w4h.spawned[0].c, 3);

  // 3) 纵向 4 连 -> beam_v
  const g4v = new StarMatchGame();
  g4v.start({ mode: 'campaign', seed: 'match4v-seed' });
  buildCleanGrid(g4v, [
    [0, 4, 3], [1, 4, 2], [2, 4, 2], [3, 4, 5], [4, 4, 2], [5, 4, 0],
    [3, 3, 2],
    [3, 5, 1],
  ]);
  const r4v = g4v.swap(3, 3, 3, 4);
  assert.equal(r4v.ok, true);
  const w4v = r4v.steps.find((s) => s.type === 'clear');
  assert.equal(w4v.spawned.length, 1);
  assert.equal(w4v.spawned[0].special, SPECIAL_TYPES.BEAM_V);

  // 4) L/T 型 5 连交叉 -> bomb (超新星核)
  const gLT = new StarMatchGame();
  gLT.start({ mode: 'campaign', seed: 'match-lt-seed' });
  buildCleanGrid(gLT, [
    // 第 3 行：(3,2)=0, (3,3)=0, (3,4)=5, (3,5)=0；第 4 列：(1,4)=0, (2,4)=0
    [0, 4, 4], [1, 4, 0], [2, 4, 0],
    [3, 1, 4], [3, 2, 0], [3, 3, 0], [3, 4, 5], [3, 5, 0], [3, 6, 2],
    [4, 4, 2], [5, 4, 3],
    [2, 2, 4], [2, 3, 1], [1, 3, 2],
  ]);
  // 交换 (3,5) 和 (3,4) -> 形成 (3,2)-(3,3)-(3,4) 与 (1,4)-(2,4)-(3,4) L 型 5 格交叉
  const rLT = gLT.swap(3, 5, 3, 4);
  assert.equal(rLT.ok, true);
  const wLT = rLT.steps.find((s) => s.type === 'clear');
  assert.equal(wLT.spawned.length, 1);
  assert.equal(wLT.spawned[0].special, SPECIAL_TYPES.BOMB);
  assert.equal(wLT.spawned[0].r, 3);
  assert.equal(wLT.spawned[0].c, 4);

  // 5) 直线 5 连 -> core (虹晶核心)
  const g5 = new StarMatchGame();
  g5.start({ mode: 'campaign', seed: 'match5-seed' });
  buildCleanGrid(g5, [
    [4, 0, 2], [4, 1, 3], [4, 2, 3], [4, 3, 1], [4, 4, 3], [4, 5, 3], [4, 6, 4],
    [3, 3, 3],
    [2, 3, 5], [5, 3, 4],
  ]);
  const r5 = g5.swap(3, 3, 4, 3);
  assert.equal(r5.ok, true);
  const w5 = r5.steps.find((s) => s.type === 'clear');
  assert.equal(w5.spawned.length, 1);
  assert.equal(w5.spawned[0].special, SPECIAL_TYPES.CORE);
  assert.equal(w5.spawned[0].color, -1);
});

test('all dual-special combos (Beam+Beam, Beam+Bomb, Bomb+Bomb, Core+Beam/Bomb, Core+Core) work without matching 3', () => {
  // 1) Beam + Beam -> 十字全景光束（整行 + 整列 = 15 格）
  const gBB = new StarMatchGame();
  gBB.start({ mode: 'campaign', seed: 'combo-bb' });
  buildCleanGrid(gBB, [
    [3, 3, 0, SPECIAL_TYPES.BEAM_H],
    [3, 4, 2, SPECIAL_TYPES.BEAM_V],
  ]);
  const resBB = gBB.swap(3, 3, 3, 4);
  assert.equal(resBB.ok, true);
  assert.equal(resBB.comboType, 'cross_beam');
  const waveBB = resBB.steps.find((s) => s.type === 'clear');
  assert.equal(waveBB.cleared.length, 15, 'Beam+Beam clears full row 3 + full col 4 (15 cells)');

  // 2) Beam + Bomb -> 三行三列巨型十字激光（3*8 + 3*8 - 9 = 39 格）
  const gBM = new StarMatchGame();
  gBM.start({ mode: 'campaign', seed: 'combo-bm' });
  buildCleanGrid(gBM, [
    [3, 3, 1, SPECIAL_TYPES.BEAM_H],
    [3, 4, 4, SPECIAL_TYPES.BOMB],
  ]);
  const resBM = gBM.swap(3, 3, 3, 4);
  assert.equal(resBM.ok, true);
  assert.equal(resBM.comboType, 'mega_cross');
  const waveBM = resBM.steps.find((s) => s.type === 'clear');
  assert.equal(waveBM.cleared.length, 39, 'Beam+Bomb centered at (3,4) clears 3 rows + 3 cols (39 cells)');

  // 3) Bomb + Bomb -> 5×5 超新星巨爆（25 格）
  const gMM = new StarMatchGame();
  gMM.start({ mode: 'campaign', seed: 'combo-mm' });
  buildCleanGrid(gMM, [
    [4, 3, 3, SPECIAL_TYPES.BOMB],
    [4, 4, 2, SPECIAL_TYPES.BOMB],
  ]);
  const resMM = gMM.swap(4, 3, 4, 4);
  assert.equal(resMM.ok, true);
  assert.equal(resMM.comboType, 'mega_nova');
  const waveMM = resMM.steps.find((s) => s.type === 'clear');
  assert.equal(waveMM.cleared.length, 25, 'Bomb+Bomb centered at (4,4) clears 5x5 area (25 cells)');

  // 4) Core + Beam -> 最多色晶石全部转化为激光晶并连锁引爆
  const gCB = new StarMatchGame();
  gCB.start({ mode: 'campaign', seed: 'combo-cb' });
  buildCleanGrid(gCB, [
    [3, 3, -1, SPECIAL_TYPES.CORE],
    [3, 4, 1, SPECIAL_TYPES.BEAM_V],
  ]);
  const resCB = gCB.swap(3, 3, 3, 4);
  assert.equal(resCB.ok, true);
  assert.equal(resCB.comboType, 'core_beam');
  const tfStep = resCB.steps.find((s) => s.type === 'combo_transform');
  assert.ok(tfStep && tfStep.transformed.length >= 6, 'Core+Beam transforms all gems of most abundant color');
  const waveCB = resCB.steps.find((s) => s.type === 'clear');
  assert.ok(waveCB.cleared.length >= 30, 'Core+Beam chain beams vaporize a huge swath of board');

  // 5) Core + Bomb -> 最多色晶石全部转化为超新星核并连环巨爆
  const gCM = new StarMatchGame();
  gCM.start({ mode: 'campaign', seed: 'combo-cm' });
  buildCleanGrid(gCM, [
    [3, 3, -1, SPECIAL_TYPES.CORE],
    [3, 4, 2, SPECIAL_TYPES.BOMB],
  ]);
  const resCM = gCM.swap(3, 3, 3, 4);
  assert.equal(resCM.ok, true);
  assert.equal(resCM.comboType, 'core_bomb');
  const tfBomb = resCM.steps.find((s) => s.type === 'combo_transform');
  assert.ok(tfBomb.transformed.every((t) => t.special === SPECIAL_TYPES.BOMB));

  // 6) Core + Core -> 全屏清盘大爆炸（64 格全清 + 全盘冰晶受损）
  const gCC = new StarMatchGame();
  gCC.start({ mode: 'campaign', seed: 'combo-cc' });
  buildCleanGrid(gCC, [
    [3, 3, -1, SPECIAL_TYPES.CORE],
    [3, 4, -1, SPECIAL_TYPES.CORE],
  ]);
  gCC.ice[0][0] = 1;
  gCC.ice[7][7] = 2;
  const resCC = gCC.swap(3, 3, 3, 4);
  assert.equal(resCC.ok, true);
  assert.equal(resCC.comboType, 'supernova_wipe');
  const waveCC = resCC.steps.find((s) => s.type === 'clear');
  assert.equal(waveCC.cleared.length, 64, 'Core+Core must wipe all 64 board cells');
  assert.equal(gCC.ice[0][0], 0);
  assert.equal(gCC.ice[7][7], 1);
});

test('cascade chain combo multiplier scales score and tracks bestCombo', () => {
  const game = new StarMatchGame();
  game.start({ mode: 'campaign', seed: 'cascade-combo-test' });
  // 第 1 波：交换 (6,3)=0 与 (7,3)=4，仅在底行消除 (7,2)-(7,3)-(7,4) 三颗 color=0；
  // 重力下落：(6,2)=5 精准坠入 (7,2)，与左侧 (7,0)=5、(7,1)=5 构成第 2 波 1.5× 瀑布连锁！
  buildCleanGrid(game, [
    [7, 0, 5], [7, 1, 5], [7, 2, 0], [7, 3, 4], [7, 4, 0], [7, 5, 3],
    [6, 0, 1], [6, 1, 2], [6, 2, 5], [6, 3, 0], [6, 4, 1], [6, 5, 2],
    [5, 0, 2], [5, 1, 3], [5, 2, 4], [5, 3, 2], [5, 4, 3],
  ]);

  const res = game.swap(6, 3, 7, 3);
  assert.equal(res.ok, true);
  assert.ok(res.maxChain >= 2, `expected cascade chain >= 2, got ${res.maxChain}`);
  assert.equal(game.bestCombo, res.maxChain);

  const clearWaves = res.steps.filter((s) => s.type === 'clear');
  assert.ok(clearWaves.length >= 2);
  assert.equal(clearWaves[0].multiplier, 1);
  assert.equal(clearWaves[1].multiplier, 1.5, 'chain 2 multiplier must be 1.5x');
  assert.ok(clearWaves[1].points > clearWaves[0].points, 'chain 2 boosted score must exceed identical chain 1 match');
});

test('invalid swap rolls back without mutating board or losing a move', () => {
  const game = new StarMatchGame();
  game.start({ mode: 'campaign', seed: 'invalid-swap-seed' });
  buildCleanGrid(game);

  const movesBefore = game.movesRemaining;
  const scoreBefore = game.score;
  const idA = game.grid[0][0].id;
  const idB = game.grid[0][1].id;

  const res = game.swap(0, 0, 0, 1);
  assert.equal(res.ok, false);
  assert.equal(res.valid, false);
  assert.equal(res.reason, 'invalid_swap');
  assert.equal(res.steps[0].type, 'invalid_swap');
  assert.equal(game.movesRemaining, movesBefore, 'invalid swap must NOT cost a move');
  assert.equal(game.score, scoreBefore);
  assert.equal(game.grid[0][0].id, idA);
  assert.equal(game.grid[0][1].id, idB);
});

test('deadlocked board triggers automatic golden autoShuffle leaving 0 matches and >=1 valid swap', () => {
  const game = new StarMatchGame();
  game.start({ mode: 'campaign', seed: 'dead-board-seed' });

  // 构造零合法交换死局：纯 (r*2 + c) % 6 棋盘在 8x8 下恰好有 0 初始匹配且 0 合法交换！
  buildCleanGrid(game);
  assert.equal(game.findAllValidSwaps().length, 0, 'fixture must genuinely have 0 valid moves');

  const sh = game.autoShuffle();
  assert.equal(sh.ok, true);
  assert.equal(game.shufflesCount, 1);
  assert.equal(detectMatches(game.grid).length, 0, 'shuffled board must have 0 immediate matches');
  assert.ok(game.findAllValidSwaps().length >= 1, 'shuffled board must guarantee >= 1 valid move');
});

test('findBestSwap() deterministically prioritizes dual-special combos over 4/5-matches and normal 3-matches', () => {
  const game = new StarMatchGame();
  game.start({ mode: 'campaign', seed: 'hint-priority-seed' });
  buildCleanGrid(game, [
    // 普通三消候选：(7,0)-(7,1)-(7,3) 交换 (7,2)<->(7,3)
    [7, 0, 0], [7, 1, 0], [7, 2, 1], [7, 3, 0],
    // 双特效超能组合候选：(2,2) Beam + (2,3) Bomb
    [2, 2, 1, SPECIAL_TYPES.BEAM_H],
    [2, 3, 4, SPECIAL_TYPES.BOMB],
  ]);

  const best = game.findBestSwap();
  assert.ok(best);
  assert.equal(best.category, 'mega_cross');
  assert.deepEqual([best.r1, best.c1, best.r2, best.c2], [2, 2, 2, 3]);
});

test('Stage Campaign clear grants move bonus, 3-pick-1 buffs, and applies selected blessing to next stage', () => {
  const game = new StarMatchGame();
  game.start({ mode: 'campaign', seed: 'campaign-clear-seed' });
  buildCleanGrid(game, [
    [3, 3, -1, SPECIAL_TYPES.CORE],
    [3, 4, -1, SPECIAL_TYPES.CORE],
  ]);
  // 设目标即将达成，一步双虹晶直接过关
  game.stageTargetScore = 500;
  game.ice[3][3] = 1;
  game.movesRemaining = 10;

  const res = game.swap(3, 3, 3, 4);
  assert.equal(res.ok, true);
  assert.equal(res.stageCleared, true);
  assert.equal(game.phase, 'stage_clear');
  assert.equal(game.pendingBuffChoices.length, 3);
  assert.equal(res.stageMoveBonus, 9 * 120);

  // 选择开局激光阵祝福，验证下一关直接携带 2 颗激光晶
  const pick = game.chooseBuff('start_beams');
  assert.equal(pick.ok, true);
  assert.equal(game.phase, 'playing');
  assert.equal(game.stage, 2);
  let beamCount = 0;
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      if (game.grid[r][c].special === SPECIAL_TYPES.BEAM_H || game.grid[r][c].special === SPECIAL_TYPES.BEAM_V) {
        beamCount += 1;
      }
    }
  }
  assert.equal(beamCount, 2, 'start_beams blessing must spawn 2 opening Line Beams on next stage');
  assert.ok(BUFF_POOL.length >= 6);
});

test('Blitz 60s adds +2s on 4+/special matches, fills Fever Bar, and ends cleanly on timeout', () => {
  const game = new StarMatchGame();
  game.start({ mode: 'blitz', seed: 'blitz-test-seed' });
  assert.equal(game.timeRemaining, BLITZ_DURATION);
  game.tick(5);
  assert.equal(game.timeRemaining, BLITZ_DURATION - 5);

  buildCleanGrid(game, [
    [3, 3, -1, SPECIAL_TYPES.CORE],
    [3, 4, -1, SPECIAL_TYPES.CORE],
  ]);
  const res = game.swap(3, 3, 3, 4);
  assert.equal(res.ok, true);
  assert.equal(res.blitzTimeAdded, BLITZ_BONUS_SEC);
  assert.equal(game.timeRemaining, BLITZ_DURATION - 5 + BLITZ_BONUS_SEC);
  assert.equal(game.feverActive, true, '64-gem wipe fills Fever bar to 100 and triggers Fever mode');
  assert.ok(FEVER_MAX === 100);

  // 倒计时归零 cleanly 进入 gameover
  const end = game.tick(120);
  assert.equal(end.gameOver, true);
  assert.equal(game.timeRemaining, 0);
  assert.equal(game.phase, 'gameover');
});

test('deterministic daily seed produces identical boards & progression across runs', () => {
  const date = new Date(2026, 11, 18); // 2026-12-18
  assert.equal(getDailyKey(date), 'star-match-daily-2026-12-18');
  assert.equal(parseInitialMode('?mode=daily'), 'daily');
  assert.equal(parseInitialMode('?mode=blitz'), 'blitz');
  assert.equal(parseInitialMode(''), 'campaign');

  const g1 = new StarMatchGame();
  const g2 = new StarMatchGame();
  g1.start({ mode: 'daily', date });
  g2.start({ mode: 'daily', date });

  assert.deepEqual(g1.grid, g2.grid);
  assert.deepEqual(g1.ice, g2.ice);

  for (let i = 0; i < 4; i += 1) {
    const m1 = g1.findBestSwap();
    const m2 = g2.findBestSwap();
    assert.deepEqual([m1.r1, m1.c1, m1.r2, m1.c2], [m2.r1, m2.c1, m2.r2, m2.c2]);
    g1.swap(m1.r1, m1.c1, m1.r2, m1.c2);
    g2.swap(m2.r1, m2.c1, m2.r2, m2.c2);
  }
  assert.equal(g1.score, g2.score);
  assert.deepEqual(g1.grid, g2.grid);
});

test('audio, renderer, and app persistence under star_match_v1 are 100% Node-safe', () => {
  assert.equal(STORAGE_KEY, 'star_match_v1');

  const audio = new StarMatchAudio();
  assert.doesNotThrow(() => {
    audio.playSelect();
    audio.playSwap();
    audio.playInvalid();
    audio.playMatch(3, 5);
    audio.playBeam();
    audio.playBomb();
    audio.playCore();
    audio.playHint();
    audio.playShuffle();
    audio.playFever();
    audio.playStageClear();
    audio.playGameOver();
  });

  const renderer = new StarMatchRenderer(null);
  assert.doesNotThrow(() => {
    renderer.resize(512, 512, 2);
    renderer.step(0.016);
    renderer.render();
  });

  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
  };

  assert.deepEqual(loadCareer(mockStorage), createDefaultCareer());
  assert.deepEqual(createDefaultCareer(), {
    bestScore: 0,
    bestStage: 0,
    bestBlitz: 0,
    bestCombo: 0,
    gamesPlayed: 0,
  });

  const r1 = recordRunResult(loadCareer(mockStorage), {
    mode: 'campaign',
    score: 8400,
    stage: 4,
    bestCombo: 5,
  });
  assert.equal(r1.isNewBest, true);
  saveCareer(r1.career, mockStorage);

  const r2 = recordRunResult(loadCareer(mockStorage), {
    mode: 'blitz',
    score: 6200,
    stage: 1,
    bestCombo: 7,
  });
  assert.equal(r2.isNewBest, true);
  saveCareer(r2.career, mockStorage);

  assert.deepEqual(loadCareer(mockStorage), {
    bestScore: 8400,
    bestStage: 4,
    bestBlitz: 6200,
    bestCombo: 7,
    gamesPlayed: 2,
  });
});

test('static hygiene: render.js decoupling, SW precache, innerHTML, dialog fallback, cover.webp intact', () => {
  const filesToScan = [
    'index.html',
    'css/star-match.css',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/app.js',
    'icons/icon.svg',
    'manifest.webmanifest',
    'sw.js',
  ];

  for (const rel of filesToScan) {
    const abs = path.join(GAME_ROOT, rel);
    assert.ok(fs.existsSync(abs), `${rel} must exist`);
    const content = fs.readFileSync(abs, 'utf8');
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must never use .innerHTML`);
    }
  }

  // render.js 严格解耦：不得导入或引用 engine.js
  const renderSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/render.js'), 'utf8');
  assert.equal(renderSrc.includes('engine.js'), false, 'render.js MUST NOT import engine.js');

  // Service Worker 规范校验
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'star-match-';"));
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not use unscoped caches.match(...)');
  for (const entry of [
    './',
    './index.html',
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/star-match.css',
    './js/engine.js',
    './js/render.js',
    './js/audio.js',
    './js/app.js',
  ]) {
    assert.ok(sw.includes(`'${entry}'`), `sw.js must precache ${entry}`);
  }

  // index.html & CSS & app.js 规范校验
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('closedby="any"'));
  assert.ok(html.includes('<script type="module" src="./js/app.js?v=3">'));
  assert.equal(html.includes('user-scalable=no'), false);
  assert.equal(html.includes('maximum-scale'), false);
  assert.equal(/(?:src|href)=["']\/(?!\/)/.test(html), false, 'index.html must use strictly relative paths');

  assert.ok(html.includes('../../shared/fx.css'));
  const css = fs.readFileSync(path.join(GAME_ROOT, '../../shared/fx.css'), 'utf8') + '\n' + fs.readFileSync(path.join(GAME_ROOT, 'css/star-match.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));

  const appSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appSrc.includes('bindDialogFallback('));
  assert.ok(appSrc.includes("typeof window !== 'undefined' && typeof document !== 'undefined'"));

  const manifest = JSON.parse(fs.readFileSync(path.join(GAME_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');

  // cover.webp 必须保留完好
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')));
});

test('Blitz timeout during active swap animation finalizes gameover cleanly on animation completion', () => {
  const app = new StarMatchApp(null);
  app.game.start({ mode: 'blitz', seed: 'blitz-anim-timeout' });
  const best = app.game.findBestSwap();
  assert.ok(best, 'blitz board must have a valid swap');

  app._attemptSwap(best.r1, best.c1, best.r2, best.c2);
  assert.equal(app.renderer.isAnimating(), true, 'swap must enqueue animations');

  // Timer expires mid-animation
  const tickRes = app.game.tick(120);
  assert.equal(tickRes.gameOver, true);
  assert.equal(app.game.phase, 'gameover');
  assert.equal(app.runRecorded, false, 'run should wait until animation settles');

  // Advance renderer until animation queue drains and triggers onComplete
  for (let i = 0; i < 80 && app.renderer.isAnimating(); i += 1) {
    app.renderer.step(0.05);
  }
  assert.equal(app.renderer.isAnimating(), false);
  assert.equal(app.runRecorded, true, 'gameover must finalize cleanly after animation completes');
});

test('blast_amp buff is excluded from future 3-choice rolls once already owned', () => {
  const game = new StarMatchGame();
  game.start({ mode: 'campaign', seed: 'blast-amp-dedupe' });

  // Clear stage 1 and acquire blast_amp
  game.phase = 'stage_clear';
  game.pendingBuffChoices = BUFF_POOL.slice(0, 3);
  const pick = game.chooseBuff('blast_amp');
  assert.equal(pick.ok, true);
  assert.equal(game.activeBuffs.blastAmp, 1);

  // Across many subsequent rolls, blast_amp must never reappear and 3 distinct choices must be offered
  for (let i = 0; i < 30; i += 1) {
    const choices = game._rollBuffChoices();
    assert.equal(choices.length, 3);
    assert.equal(new Set(choices.map((b) => b.id)).size, 3, 'choices must be distinct');
    assert.equal(
      choices.some((b) => b.id === 'blast_amp'),
      false,
      'owned blast_amp must not be offered again'
    );
  }
});

