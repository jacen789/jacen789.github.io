import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  TileZenGame,
  STAGES,
  STAGE_ORDER,
  DAILY_STAGE,
  SYMBOLS,
  DOCK_CAPACITY,
  SHELF_SLOTS,
  createRng,
  getDailyKey,
  tilesOverlap,
  verifyBlueprint,
  findSmartTile,
} from '../js/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

/**
 * 独立盲解求解器（不读取 game.solutionOrder，也不使用任何道具）
 * 通过有限回溯 + 槽位状态剪枝，验证生成的牌局在纯玩家规则下 100% 可清空通关。
 */
function blindSolveBoard(stage, seed, maxNodes = 6000) {
  const initial = new TileZenGame();
  initial.start({ stage, seed });

  const tileMeta = initial.tiles.map((t) => ({
    id: t.id,
    gx: t.gx,
    gy: t.gy,
    layer: t.layer,
    symbol: t.symbol,
  }));
  const count = tileMeta.length;

  // 预计算每张牌的正上方压牌索引
  const blockersOf = Array.from({ length: count }, () => []);
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) {
      if (tileMeta[j].layer > tileMeta[i].layer && tilesOverlap(tileMeta[i], tileMeta[j])) {
        blockersOf[i].push(j);
      }
    }
  }

  const visited = new Set();
  let nodes = 0;

  function dfs(onBoardMask, dockSyms, pathIds) {
    nodes += 1;
    if (nodes > maxNodes) return null;

    if (onBoardMask === 0n && dockSyms.length === 0) {
      return pathIds;
    }

    const stateKey = `${onBoardMask.toString(36)}|${[...dockSyms].sort().join(',')}`;
    if (visited.has(stateKey)) return null;
    visited.add(stateKey);

    // 找出当前所有无压盖自由牌
    const freeIdx = [];
    for (let i = 0; i < count; i += 1) {
      if (((onBoardMask >> BigInt(i)) & 1n) === 0n) continue;
      let blocked = false;
      for (const b of blockersOf[i]) {
        if (((onBoardMask >> BigInt(b)) & 1n) === 1n) {
          blocked = true;
          break;
        }
      }
      if (!blocked) freeIdx.push(i);
    }

    const dockCounts = new Map();
    for (const s of dockSyms) dockCounts.set(s, (dockCounts.get(s) || 0) + 1);

    const freeSymCounts = new Map();
    for (const idx of freeIdx) {
      const sym = tileMeta[idx].symbol;
      freeSymCounts.set(sym, (freeSymCounts.get(sym) || 0) + 1);
    }

    // 启发式优先级排序：直接三消 > 槽中成对且盘面有余牌 > 盘面整组3张 > 成对 > 高层揭压
    const scored = freeIdx.map((idx) => {
      const sym = tileMeta[idx].symbol;
      const inDock = dockCounts.get(sym) || 0;
      const onFree = freeSymCounts.get(sym) || 0;
      let priority = tileMeta[idx].layer * 4;
      if (inDock === 2) priority += 1000;
      else if (inDock === 1 && onFree >= 2) priority += 400;
      else if (onFree >= 3) priority += 260;
      else if (inDock === 1) priority += 120;
      else if (onFree >= 2) priority += 60;
      return { idx, priority };
    });
    scored.sort((a, b) => b.priority - a.priority);

    // 强制优先尝试直接三消，避免无意义分支爆炸
    const immediateClear = scored.find((c) => (dockCounts.get(tileMeta[c.idx].symbol) || 0) === 2);
    const candidates = immediateClear ? [immediateClear] : scored;

    for (const { idx } of candidates) {
      const sym = tileMeta[idx].symbol;
      const nextMask = onBoardMask & ~(1n << BigInt(idx));
      const nextDock = [...dockSyms, sym];

      // 三连消除
      let sameCnt = 0;
      for (const s of nextDock) if (s === sym) sameCnt += 1;
      let resolvedDock = nextDock;
      if (sameCnt >= 3) {
        let removed = 0;
        resolvedDock = nextDock.filter((s) => {
          if (s === sym && removed < 3) {
            removed += 1;
            return false;
          }
          return true;
        });
      }

      if (resolvedDock.length >= DOCK_CAPACITY) continue;

      pathIds.push(tileMeta[idx].id);
      const solved = dfs(nextMask, resolvedDock, pathIds);
      if (solved) return solved;
      pathIds.pop();
    }

    return null;
  }

  const fullMask = (1n << BigInt(count)) - 1n;
  const solution = dfs(fullMask, [], []);
  return { solved: Boolean(solution), solution, nodes };
}

test('all 3 blueprints have exact tile counts divisible by 3, zero same-layer overlaps, and valid symbol triplets', () => {
  assert.equal(SYMBOLS.length, 12);
  assert.equal(STAGES.warmup.tileCount, 36);
  assert.equal(STAGES.classic.tileCount, 78);
  assert.equal(STAGES.master.tileCount, 108);

  for (const stageKey of STAGE_ORDER) {
    const cfg = STAGES[stageKey];
    assert.equal(cfg.slots.length % 3, 0, `${stageKey} tile count must be divisible by 3`);
    assert.equal(cfg.slots.length, cfg.tileCount);
    assert.equal(cfg.triadCount, cfg.tileCount / 3);

    const check = verifyBlueprint(cfg.slots);
    assert.equal(check.ok, true, `${stageKey} blueprint must pass verifyBlueprint: ${check.reason}`);

    // 生成牌局并核验每种星徽出现次数均严格为 3 的倍数
    const game = new TileZenGame();
    game.start({ stage: stageKey, seed: `blueprint-verify-${stageKey}` });
    assert.equal(game.tiles.length, cfg.tileCount);

    const counts = new Map();
    for (const tile of game.tiles) {
      counts.set(tile.symbol, (counts.get(tile.symbol) || 0) + 1);
    }
    for (const [sym, cnt] of counts.entries()) {
      assert.equal(cnt % 3, 0, `${stageKey} symbol "${sym}" count (${cnt}) must be a multiple of 3`);
    }
  }
});

test('automated full-clear solver proves generated boards across all 3 stages and daily mode are 100% solvable', () => {
  // 1) 构造性逆向剥层解路径回放验证（覆盖 3 关 × 多随机种子 + 每日挑战）
  const seeds = ['alpha-1', 'beta-2', 'gamma-3', 'delta-4'];
  for (const stageKey of STAGE_ORDER) {
    for (const seed of seeds) {
      const game = new TileZenGame();
      game.start({ stage: stageKey, seed: `${stageKey}-${seed}` });

      assert.equal(game.solutionOrder.length, game.tiles.length);
      assert.ok(game.peakSolutionDock < DOCK_CAPACITY, `peakSolutionDock (${game.peakSolutionDock}) must stay < 7`);

      let maxObservedDock = 0;
      for (const tid of game.solutionOrder) {
        assert.equal(game.isTileFree(tid), true, `${stageKey}/${seed}: tile ${tid} must be free along solutionOrder`);
        const res = game.pickTile(tid);
        assert.equal(res.ok, true, `${stageKey}/${seed}: pickTile(${tid}) failed (${res.reason})`);
        if (game.dock.length > maxObservedDock) maxObservedDock = game.dock.length;
      }

      assert.equal(game.status, 'won', `${stageKey}/${seed} must finish in won status`);
      assert.equal(game.getRemainingCount(), 0);
      assert.equal(game.dock.length, 0);
      assert.ok(maxObservedDock < DOCK_CAPACITY);
      assert.equal(game.undoLeft, 3, 'zero powerups needed');
      assert.equal(game.popOutLeft, 2, 'zero powerups needed');
      assert.equal(game.shuffleLeft, 2, 'zero powerups needed');
    }
  }

  // 2) 独立盲解求解器（不查看 solutionOrder）验证三关与每日牌局均可零道具全清
  for (const [stageKey, seed] of [
    ['warmup', 'blind-solver-warmup-2026'],
    ['classic', 'blind-solver-classic-2026'],
    ['master', 'blind-solver-master-2026'],
    [DAILY_STAGE, getDailyKey(new Date(2026, 11, 18))],
  ]) {
    const result = blindSolveBoard(stageKey, seed);
    assert.equal(result.solved, true, `blind solver must clear ${stageKey} (${seed})`);

    // 用盲解出的路径在真实引擎中回放一遍，确保 100% 合法通关
    const replay = new TileZenGame();
    replay.start({ stage: stageKey, seed });
    for (const tid of result.solution) {
      const step = replay.pickTile(tid);
      assert.equal(step.ok, true, `blind solution step ${tid} must be valid`);
    }
    assert.equal(replay.status, 'won');
    assert.equal(replay.getRemainingCount(), 0);
  }
});

test('layer occlusion blocking accurately locks covered tiles and frees them once upper blockers leave', () => {
  // 构造极简 6 张牌（2 组三消）：Layer 1 的 t3 压住 Layer 0 的 t0、t1
  const customSlots = [
    { id: 't0', gx: 0, gy: 0, layer: 0 },
    { id: 't1', gx: 2, gy: 0, layer: 0 },
    { id: 't2', gx: 4, gy: 0, layer: 0 },
    { id: 't3', gx: 1, gy: 0, layer: 1 }, // 同时压住 t0 与 t1
    { id: 't4', gx: 4, gy: 2, layer: 0 },
    { id: 't5', gx: 6, gy: 2, layer: 0 },
  ];

  const game = new TileZenGame();
  game.start({ customSlots, customSymbols: ['sun', 'wave'], seed: 'occlusion-check' });

  // 初始状态：t0 与 t1 被 t3 压住，不可点选；t3 与 t2 未被压住，可点选
  assert.equal(game.isTileFree('t0'), false);
  assert.equal(game.isTileFree('t1'), false);
  assert.equal(game.isTileFree('t3'), true);
  assert.equal(game.isTileFree('t2'), true);
  assert.equal(game.getBlockers('t0').length, 1);
  assert.equal(game.getBlockers('t0')[0].id, 't3');
  assert.equal(game.getCoveredCount('t3'), 2);

  const blockedPick = game.pickTile('t0');
  assert.equal(blockedPick.ok, false);
  assert.equal(blockedPick.reason, 'tile_blocked');

  // 移走上层 t3 后，t0 与 t1 立刻同时解锁！
  const topPick = game.pickTile('t3');
  assert.equal(topPick.ok, true);
  assert.equal(game.isTileFree('t0'), true);
  assert.equal(game.isTileFree('t1'), true);
  assert.equal(game.getBlockers('t0').length, 0);
});

test('dock auto-grouping places matching symbols adjacent and clears triads with combo scoring', () => {
  const customSlots = [
    { id: 't0', gx: 0, gy: 0, layer: 0 },
    { id: 't1', gx: 2, gy: 0, layer: 0 },
    { id: 't2', gx: 4, gy: 0, layer: 0 },
    { id: 't3', gx: 6, gy: 0, layer: 0 },
    { id: 't4', gx: 8, gy: 0, layer: 0 },
    { id: 't5', gx: 10, gy: 0, layer: 0 },
  ];

  const game = new TileZenGame();
  game.start({ customSlots, customSymbols: ['sun', 'wave'], seed: 'dock-group' });

  // 手动指定清晰牌面用于精确断言：t0,t2,t4=sun；t1,t3,t5=wave
  game.getTile('t0').symbol = 'sun';
  game.getTile('t1').symbol = 'wave';
  game.getTile('t2').symbol = 'sun';
  game.getTile('t3').symbol = 'wave';
  game.getTile('t4').symbol = 'sun';
  game.getTile('t5').symbol = 'wave';

  // 点 sun -> wave -> sun：第 2 张 sun 必须自动插到第 1 张 sun 右侧！
  game.pickTile('t0', 1000);
  game.pickTile('t1', 1500);
  const p3 = game.pickTile('t2', 2000);
  assert.equal(p3.ok, true);
  assert.equal(p3.insertIndex, 1);
  assert.deepEqual(game.getDockTiles().map((t) => t.symbol), ['sun', 'sun', 'wave']);

  // 再点第 3 张 sun：立即三连消除，combo=1，得分 +30，槽中只剩 wave
  const m1 = game.pickTile('t4', 2500);
  assert.equal(m1.ok, true);
  assert.equal(m1.action, 'match');
  assert.equal(m1.combo, 1);
  assert.equal(m1.basePoints, 30);
  assert.equal(m1.matchedTiles.length, 3);
  assert.deepEqual(game.getDockTiles().map((t) => t.symbol), ['wave']);

  // 快速连消第 2 组 wave：combo=2，base=60 + 速度加分 + 胜利通关奖励
  game.pickTile('t3', 3200);
  const m2 = game.pickTile('t5', 3800);
  assert.equal(m2.ok, true);
  assert.equal(m2.action, 'match');
  assert.equal(m2.combo, 2);
  assert.equal(m2.basePoints, 60);
  assert.ok(m2.speedBonus > 0, 'fast consecutive triad should earn combo timer bonus');
  assert.equal(m2.won, true);
  assert.ok(m2.clearBonus > 0);
  assert.equal(game.status, 'won');
});

test('undo restores picked tile to exact board layer position and rescues from 7/7 full dock', () => {
  const game = new TileZenGame();
  game.start({ stage: 'classic', seed: 'undo-rescue-test' });

  // 取一张高层自由牌并记录其原始坐标
  const freeTiles = game.getFreeTiles();
  const highTile = freeTiles.find((t) => t.layer > 0) || freeTiles[0];
  const origCoords = { gx: highTile.gx, gy: highTile.gy, layer: highTile.layer };

  const p1 = game.pickTile(highTile.id);
  assert.equal(p1.ok, true);
  assert.equal(highTile.location, 'dock');

  const u1 = game.undo();
  assert.equal(u1.ok, true);
  assert.equal(u1.tile.id, highTile.id);
  assert.equal(highTile.location, 'board');
  assert.deepEqual({ gx: highTile.gx, gy: highTile.gy, layer: highTile.layer }, origCoords);
  assert.equal(game.dock.length, 0);
  assert.equal(game.undoLeft, 2);

  // 测试满槽 7/7 绝境自救：制造 7 种不同星徽塞满 7 槽
  const rescueGame = new TileZenGame();
  rescueGame.start({
    customSlots: Array.from({ length: 9 }, (_, i) => ({
      id: `r${i}`,
      gx: i * 2,
      gy: 0,
      layer: 0,
    })),
    customSymbols: ['sun', 'wave', 'star'],
    seed: 'rescue-slots',
  });
  // 给前 7 张赋 7 种不同星徽保证填满 7 槽不消
  const sevenSyms = ['sun', 'compass', 'wave', 'bamboo', 'star', 'anchor', 'shield'];
  for (let i = 0; i < 7; i += 1) {
    rescueGame.getTile(`r${i}`).symbol = sevenSyms[i];
  }
  for (let i = 0; i < 6; i += 1) {
    assert.equal(rescueGame.pickTile(`r${i}`).action, 'pick');
  }
  const seventh = rescueGame.pickTile('r6');
  assert.equal(seventh.action, 'dock_full_rescue');
  assert.equal(rescueGame.status, 'rescue');
  assert.equal(rescueGame.dock.length, 7);

  // 用撤回从 rescue 救回 playing！
  const saved = rescueGame.undo();
  assert.equal(saved.ok, true);
  assert.equal(rescueGame.status, 'playing');
  assert.equal(rescueGame.dock.length, 6);
  assert.equal(rescueGame.getTile('r6').location, 'board');

  // 消耗光救援次数后满槽应直接进入 lost
  rescueGame.undoLeft = 0;
  rescueGame.popOutLeft = 0;
  const doom = rescueGame.pickTile('r6');
  assert.equal(doom.action, 'dock_full_lost');
  assert.equal(rescueGame.status, 'lost');
});

test('popOutThree lifts leftmost 3 dock tiles onto free Holding Shelf and supports pick-back & stacking', () => {
  const game = new TileZenGame();
  game.start({
    customSlots: Array.from({ length: 9 }, (_, i) => ({
      id: `p${i}`,
      gx: i * 2,
      gy: 0,
      layer: 0,
    })),
    customSymbols: ['sun', 'wave', 'star'],
    seed: 'popout-test',
  });

  const syms = ['sun', 'compass', 'wave', 'bamboo', 'star', 'anchor', 'shield', 'crown', 'flame'];
  for (let i = 0; i < 9; i += 1) game.getTile(`p${i}`).symbol = syms[i];

  // 收入 5 张进槽
  for (let i = 0; i < 5; i += 1) game.pickTile(`p${i}`);
  assert.equal(game.dock.length, 5);
  const expectedLeftThree = game.dock.slice(0, 3);

  // 第 1 次移出暂存：最左 3 张升上暂存架
  const pop1 = game.popOutThree();
  assert.equal(pop1.ok, true);
  assert.equal(pop1.poppedTiles.length, 3);
  assert.deepEqual(pop1.poppedTiles.map((t) => t.id), expectedLeftThree);
  assert.equal(game.dock.length, 2);
  assert.equal(game.popOutLeft, 1);

  for (const t of pop1.poppedTiles) {
    assert.equal(t.location, 'shelf');
    assert.equal(game.isTileFree(t.id), true, 'popped shelf tile must be freely clickable');
  }

  // 从暂存架点选第 1 张回槽，并验证可撤回回暂存架！
  const shelfTile = pop1.poppedTiles[0];
  const origSlot = shelfTile.shelfSlot;
  const pickShelf = game.pickTile(shelfTile.id);
  assert.equal(pickShelf.ok, true);
  assert.equal(pickShelf.fromLocation, 'shelf');
  assert.equal(shelfTile.location, 'dock');

  const undoShelf = game.undo();
  assert.equal(undoShelf.ok, true);
  assert.equal(undoShelf.fromLocation, 'shelf');
  assert.equal(shelfTile.location, 'shelf');
  assert.equal(shelfTile.shelfSlot, origSlot);
  assert.equal(game.isTileFree(shelfTile.id), true);

  // 第 2 次移出暂存：可叠放至暂存架，顶面保持自由，下方暂压待揭
  game.pickTile('p5');
  const pop2 = game.popOutThree();
  assert.equal(pop2.ok, true);
  assert.equal(pop2.poppedTiles.length, 3);
  assert.equal(game.popOutLeft, 0);
  assert.equal(game.shelfStacks.every((st) => st.length === 2), true);
  assert.equal(game.isTileFree(pop2.poppedTiles[0].id), true);
  assert.equal(game.isTileFree(pop1.poppedTiles[0].id), false);
});

test('shuffleBoard preserves coordinates and symbol multiset while visibly redistributing board symbols', () => {
  const game = new TileZenGame();
  game.start({ stage: 'classic', seed: 'shuffle-verify' });

  const beforePositions = game.getBoardTiles().map((t) => `${t.id}:${t.gx},${t.gy},${t.layer}`);
  const beforeSymbols = game.getBoardTiles().map((t) => t.symbol);
  const beforeSorted = [...beforeSymbols].sort();

  const res = game.shuffleBoard();
  assert.equal(res.ok, true);
  assert.equal(res.shuffledCount, 78);
  assert.equal(game.shuffleLeft, 1);
  assert.equal(game.wasShuffled, true);

  const afterPositions = game.getBoardTiles().map((t) => `${t.id}:${t.gx},${t.gy},${t.layer}`);
  const afterSymbols = game.getBoardTiles().map((t) => t.symbol);
  const afterSorted = [...afterSymbols].sort();

  assert.deepEqual(afterPositions, beforePositions, 'shuffle must preserve all 3D tile coordinates');
  assert.deepEqual(afterSorted, beforeSorted, 'shuffle must preserve exact symbol multiset');
  assert.notDeepEqual(afterSymbols, beforeSymbols, 'shuffle must visibly redistribute symbols');
});

test('findSmartTile prioritizes immediate triad completion, pair chains, and free triplets accurately', () => {
  const game = new TileZenGame();
  game.start({
    customSlots: Array.from({ length: 6 }, (_, i) => ({
      id: `h${i}`,
      gx: i * 2,
      gy: 0,
      layer: 0,
    })),
    customSymbols: ['sun', 'wave'],
    seed: 'hint-logic',
  });

  game.getTile('h0').symbol = 'sun';
  game.getTile('h1').symbol = 'sun';
  game.getTile('h2').symbol = 'sun';
  game.getTile('h3').symbol = 'wave';
  game.getTile('h4').symbol = 'wave';
  game.getTile('h5').symbol = 'wave';

  // 1) 空槽但盘面已有整组 3 张自由牌 -> free_triplet
  const hFreeTriplet = findSmartTile(game);
  assert.equal(hFreeTriplet.reason, 'free_triplet');

  // 2) 槽中放 1 张 sun，盘面还有 2 张自由 sun -> complete_chain
  game.pickTile('h0');
  const hChain = findSmartTile(game);
  assert.equal(hChain.reason, 'complete_chain');
  assert.equal(hChain.symbol, 'sun');

  // 3) 槽中放 2 张 sun，盘面还有 1 张自由 sun -> complete_triad（必推荐 h2！）
  game.pickTile('h1');
  const hTriad = game.findSmartTile();
  assert.equal(hTriad.reason, 'complete_triad');
  assert.equal(hTriad.tileId, 'h2');
  assert.equal(hTriad.willClear, true);
  assert.equal(game.hintsUsed, 1);
});

test('deterministic daily seed and daily key produce 100% identical deals across sessions', () => {
  const fixedDate = new Date(2026, 11, 18);
  const key = getDailyKey(fixedDate);
  assert.equal(key, 'tile-zen-daily-2026-12-18');

  const rngA = createRng(key);
  const rngB = createRng(key);
  assert.deepEqual([rngA(), rngA(), rngA()], [rngB(), rngB(), rngB()]);

  const g1 = new TileZenGame();
  const g2 = new TileZenGame();
  g1.start({ mode: 'daily', date: fixedDate });
  g2.start({ mode: 'daily', date: fixedDate });

  assert.equal(g1.stage, DAILY_STAGE);
  assert.equal(g1.dailyKey, key);
  assert.equal(g1.tiles.length, 78);
  assert.deepEqual(
    g1.tiles.map((t) => [t.id, t.gx, t.gy, t.layer, t.symbol]),
    g2.tiles.map((t) => [t.id, t.gx, t.gy, t.layer, t.symbol])
  );
  assert.deepEqual(g1.solutionOrder, g2.solutionOrder);
});

test('audio and app modules import safely in Node and persist stats cleanly under tile_zen_v1', async () => {
  const audioMod = await import('../js/audio.js');
  const appMod = await import('../js/app.js');

  assert.equal(typeof audioMod.TileZenAudio, 'function');
  assert.equal(appMod.STORAGE_KEY, 'tile_zen_v1');

  const audio = new audioMod.TileZenAudio();
  assert.doesNotThrow(() => {
    audio.playTileClack(0);
    audio.playTileClack(3);
    audio.playTriadMatch(1);
    audio.playTriadMatch(4);
    audio.playUndo();
    audio.playPopOut();
    audio.playShuffle();
    audio.playHint();
    audio.playBlocked();
    audio.playDockFull(true);
    audio.playDockFull(false);
    audio.playStageClear();
  });

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };

  const initial = appMod.loadStats(mockStorage);
  assert.equal(initial.bestScore, 0);
  assert.deepEqual(initial.clearedStages, []);
  assert.equal(initial.wins, 0);
  assert.deepEqual(initial.dailyClears, []);
  assert.equal(initial.gamesPlayed, 0);

  const r1 = appMod.recordGameResult(initial, {
    stage: 'warmup',
    mode: 'standard',
    won: true,
    score: 820,
  });
  assert.equal(r1.isNewBest, true);
  assert.equal(r1.isFirstStageClear, true);
  assert.equal(r1.stats.bestScore, 820);
  assert.deepEqual(r1.stats.clearedStages, ['warmup']);
  assert.equal(r1.stats.wins, 1);
  assert.equal(r1.stats.gamesPlayed, 1);

  const r2 = appMod.recordGameResult(r1.stats, {
    stage: 'classic',
    mode: 'daily',
    dailyKey: 'tile-zen-daily-2026-12-18',
    won: true,
    score: 1640,
  });
  assert.equal(r2.isNewBest, true);
  assert.equal(r2.isFirstDailyClear, true);
  assert.deepEqual(r2.stats.clearedStages, ['warmup', 'classic']);
  assert.deepEqual(r2.stats.dailyClears, ['tile-zen-daily-2026-12-18']);
  assert.equal(r2.stats.wins, 2);
  assert.equal(r2.stats.gamesPlayed, 2);

  assert.equal(appMod.saveStats(r2.stats, mockStorage), true);
  const reloaded = appMod.loadStats(mockStorage);
  assert.equal(reloaded.bestScore, 1640);
  assert.deepEqual(reloaded.clearedStages, ['warmup', 'classic']);
  assert.equal(reloaded.wins, 2);
  assert.deepEqual(reloaded.dailyClears, ['tile-zen-daily-2026-12-18']);
  assert.equal(reloaded.gamesPlayed, 2);
  assert.equal(appMod.formatTime(125), '02:05');
});

test('static hygiene: cover preserved, zero banned purple hexes, zero innerHTML, relative paths, SW precache, dialog fallback', () => {
  const filesToScan = [
    'index.html',
    'css/tile-zen.css',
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

  // Service Worker 规范与 100% precache 校验
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'tile-zen-';"));
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not use unscoped caches.match(');
  for (const entry of [
    './',
    './index.html',
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/tile-zen.css',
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
  const css = fs.readFileSync(path.join(GAME_ROOT, 'css/tile-zen.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));

  // app.js dialog closedBy fallback 与 SW 注册校验
  const appSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appSrc.includes("'closedBy' in HTMLDialogElement.prototype"));
  assert.ok(appSrc.includes("register('./sw.js')"));
});
