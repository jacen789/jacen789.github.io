import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BIOMES,
  BIOME_META,
  HEX_DIRS,
  STARTING_TILES,
  MAX_UNDO_CHARGES,
  EDGE_MATCH_SCORE,
  CHAIN_BONUS_4,
  CHAIN_BONUS_5,
  PERFECT_BONUS_SCORE,
  PERFECT_BONUS_TILES,
  HexaIsleGame,
  coordKey,
  parseCoordKey,
  oppositeDir,
  getNeighborCoord,
  getNeighbors,
  getRotatedEdges,
  getDailyKey,
} from '../js/engine.js';
import {
  BIOME_STYLE,
  HexaIsleRenderer,
  islandFrame,
  worldToScreen,
  HEX_RADIUS,
  SLAB_DEPTH,
  axialToWorld,
  worldToAxial,
  renderTilePreview,
} from '../js/render.js';
import { HexaIsleAudio } from '../js/audio.js';
import {
  HexaIsleApp,
  STORAGE_KEY,
  createDefaultCareer,
  loadCareer,
  saveCareer,
  recordRunResult,
} from '../js/classic.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

test('axial neighbor symmetry, edge rotation, and axial/world pixel round-trip', () => {
  assert.equal(BIOMES.length, 5);
  assert.equal(HEX_DIRS.length, 6);

  // 6 个方向严格互为相反向量且对边对称
  for (let dir = 0; dir < 6; dir += 1) {
    const opp = oppositeDir(dir);
    assert.equal(oppositeDir(opp), dir);
    const step = getNeighborCoord(3, -2, dir);
    const back = getNeighborCoord(step.q, step.r, opp);
    assert.deepEqual(back, { q: 3, r: -2 });
  }

  // 坐标键序列化往返一致
  assert.deepEqual(parseCoordKey(coordKey(-4, 7)), { q: -4, r: 7 });

  // 6 边顺时针旋转精度与 360° 还原
  const base = ['forest', 'wheat', 'water', 'town', 'rail', 'forest'];
  const rot1 = getRotatedEdges(base, 1);
  assert.deepEqual(rot1, ['forest', 'forest', 'wheat', 'water', 'town', 'rail']);
  const rotNeg1 = getRotatedEdges(rot1, -1);
  assert.deepEqual(rotNeg1, base);
  assert.deepEqual(getRotatedEdges(base, 6), base);
  assert.deepEqual(getRotatedEdges(base, -6), base);

  // 渲染器轴向与世界坐标互转无损还原
  for (let q = -4; q <= 4; q += 1) {
    for (let r = -4; r <= 4; r += 1) {
      const world = axialToWorld(q, r);
      const back = worldToAxial(world.x, world.y);
      assert.deepEqual(back, { q, r }, `round-trip failed for (${q}, ${r})`);
    }
  }
});

test('matching edge score (+15/edge), 4/5-edge chain bonus, and Perfect-6 (+250 score & +2 tiles)', () => {
  const game = new HexaIsleGame();
  game.start({ seed: 'scoring-perfect-test' });
  assert.equal(game.tilesRemaining, STARTING_TILES);
  assert.equal(game.tiles.size, 1);
  assert.equal(game.frontier.size, 6);

  // 构建 6 块全林地围成空心圆环，中间 (0, 0) 留空以测试直接 6/6 完美六契
  game.tiles.clear();
  game.quests = [];
  const ringCoords = getNeighbors(0, 0);
  ringCoords.forEach((n, idx) => {
    const edges = ['forest', 'forest', 'forest', 'forest', 'forest', 'forest'];
    game.tiles.set(n.key, {
      id: idx + 10,
      q: n.q,
      r: n.r,
      key: n.key,
      edges,
      rotation: 0,
      rotatedEdges: [...edges],
      isOrigin: false,
      isPerfect: false,
      placedOrder: idx + 1,
      questId: null,
    });
  });
  game._rebuildFrontier();
  assert.equal(game.isFrontier(0, 0), true);

  // 1) 4 边匹配测试：4 个 forest + 2 个 wheat -> 4*15 + 60 = 120
  game.currentTile = {
    id: 99,
    edges: ['forest', 'forest', 'forest', 'forest', 'wheat', 'wheat'],
    questSpec: null,
  };
  const ev4 = game.evaluatePlacement(0, 0, 0);
  assert.equal(ev4.valid, true);
  assert.equal(ev4.matchedEdges, 4);
  assert.equal(ev4.edgeScore, 4 * EDGE_MATCH_SCORE);
  assert.equal(ev4.chainBonus, CHAIN_BONUS_4);
  assert.equal(ev4.directPerfect, false);
  assert.equal(ev4.totalScore, 4 * EDGE_MATCH_SCORE + CHAIN_BONUS_4);

  // 2) 5 边匹配测试：5 个 forest + 1 个 wheat -> 5*15 + 120 = 195
  game.currentTile = {
    id: 100,
    edges: ['forest', 'forest', 'forest', 'forest', 'forest', 'wheat'],
    questSpec: null,
  };
  const ev5 = game.evaluatePlacement(0, 0, 0);
  assert.equal(ev5.matchedEdges, 5);
  assert.equal(ev5.chainBonus, CHAIN_BONUS_5);
  assert.equal(ev5.totalScore, 5 * EDGE_MATCH_SCORE + CHAIN_BONUS_5);

  // 3) 完美六契 6/6 落子测试：6*15 + 250 = 340 分，且剩余地块先 -1 再 +2（净增 +1）
  game.tilesRemaining = 10;
  game.score = 0;
  game.currentTile = {
    id: 101,
    edges: ['forest', 'forest', 'forest', 'forest', 'forest', 'forest'],
    questSpec: null,
  };
  const placed = game.placeTile(0, 0, 0);
  assert.equal(placed.ok, true);
  assert.equal(placed.matchedEdges, 6);
  assert.equal(placed.perfectCount, 1);
  assert.equal(placed.perfectBonus, PERFECT_BONUS_SCORE);
  assert.equal(placed.perfectTilesRefill, PERFECT_BONUS_TILES);
  assert.equal(placed.totalScore, 6 * EDGE_MATCH_SCORE + PERFECT_BONUS_SCORE);
  assert.equal(game.score, 6 * EDGE_MATCH_SCORE + PERFECT_BONUS_SCORE);
  assert.equal(game.tilesRemaining, 10 - 1 + PERFECT_BONUS_TILES);
  assert.equal(game.perfectCount, 1);
  assert.equal(game.getTile(0, 0).isPerfect, true);

  // 4) 邻块封口完美六契测试：包围中心已有块 (0, 0) 的第 6 个邻居时触发邻块完美六契
  const g2 = new HexaIsleGame();
  g2.start({ seed: 'neighbor-perfect-test' });
  g2.tiles.clear();
  g2.quests = [];
  const allWheat = ['wheat', 'wheat', 'wheat', 'wheat', 'wheat', 'wheat'];
  g2.tiles.set(coordKey(0, 0), {
    id: 1, q: 0, r: 0, key: coordKey(0, 0),
    edges: [...allWheat], rotation: 0, rotatedEdges: [...allWheat],
    isOrigin: true, isPerfect: false, placedOrder: 0, questId: null,
  });
  // 放入 5 个邻居，空出方向 0 -> (1, 0)
  for (let dir = 1; dir < 6; dir += 1) {
    const nc = getNeighborCoord(0, 0, dir);
    const k = coordKey(nc.q, nc.r);
    g2.tiles.set(k, {
      id: dir + 1, q: nc.q, r: nc.r, key: k,
      edges: [...allWheat], rotation: 0, rotatedEdges: [...allWheat],
      isOrigin: false, isPerfect: false, placedOrder: dir, questId: null,
    });
  }
  g2._rebuildFrontier();
  g2.tilesRemaining = 8;
  g2.currentTile = { id: 50, edges: [...allWheat], questSpec: null };
  const closeRes = g2.placeTile(1, 0, 0);
  assert.equal(closeRes.ok, true);
  assert.equal(closeRes.perfectCount, 1);
  assert.equal(g2.getTile(0, 0).isPerfect, true);
  assert.equal(g2.tilesRemaining, 8 - 1 + PERFECT_BONUS_TILES);
});

test('connected-component flood-fill quest completion awards score, refills tile stack, and emits cluster bloom', () => {
  const game = new HexaIsleGame();
  game.start({ seed: 'quest-floodfill-test' });
  game.tiles.clear();
  game.quests = [];

  // 构建 3 块连通的翠松林地：(-1, 0) -- (0, 0) -- (1, 0)
  const forestAll = ['forest', 'forest', 'forest', 'forest', 'forest', 'forest'];
  for (const [idx, [q, r]] of [[-1, 0], [0, 0], [1, 0]].entries()) {
    const key = coordKey(q, r);
    game.tiles.set(key, {
      id: idx + 1,
      q,
      r,
      key,
      edges: [...forestAll],
      rotation: 0,
      rotatedEdges: [...forestAll],
      isOrigin: idx === 1,
      isPerfect: false,
      placedOrder: idx,
      questId: idx === 1 ? 1 : null,
    });
  }
  // 在 (0, 1) 放一块全麦田干扰，验证泛洪不会跨地貌误连
  game.tiles.set(coordKey(0, 1), {
    id: 4,
    q: 0,
    r: 1,
    key: coordKey(0, 1),
    edges: ['wheat', 'wheat', 'wheat', 'wheat', 'wheat', 'wheat'],
    rotation: 0,
    rotatedEdges: ['wheat', 'wheat', 'wheat', 'wheat', 'wheat', 'wheat'],
    isOrigin: false,
    isPerfect: false,
    placedOrder: 3,
    questId: null,
  });

  game.quests = [{
    id: 1,
    q: 0,
    r: 0,
    key: coordKey(0, 0),
    biome: 'forest',
    target: 4,
    current: 3,
    rewardScore: BIOME_META.forest.questScore,
    rewardTiles: BIOME_META.forest.questTiles,
    completed: false,
    completedAtTurn: null,
  }];
  game._rebuildFrontier();

  const beforeCluster = game.getConnectedCluster(0, 0, 'forest');
  assert.equal(beforeCluster.size, 3);
  assert.equal(beforeCluster.keys.has(coordKey(0, 1)), false);

  // 在 (2, 0) 放置第 4 块林地，应瞬间连通 4 片林地完成浮标任务并补给 +4 地块
  game.tilesRemaining = 5;
  game.score = 0;
  game.currentTile = { id: 20, edges: [...forestAll], questSpec: null };
  game.consumeEvents();

  const res = game.placeTile(2, 0, 0);
  assert.equal(res.ok, true);
  assert.equal(res.completedQuests.length, 1);
  assert.equal(res.questBonus, 200);
  assert.equal(res.questTilesRefill, 4);
  assert.equal(game.questsCompleted, 1);
  assert.equal(game.tilesRemaining, 5 - 1 + 4);
  assert.equal(game.score, EDGE_MATCH_SCORE + 200);

  const evts = game.consumeEvents();
  const qEvt = evts.find((e) => e.type === 'quest_completed');
  assert.ok(qEvt, 'must emit quest_completed event');
  assert.equal(qEvt.clusterCoords.length, 4);
});

test('getBestRotationFor() and findBestMove() accurately pick optimal rotation, perfects, and quest completions', () => {
  const game = new HexaIsleGame();
  game.start({ seed: 'ai-helper-test' });
  game.tiles.clear();
  game.quests = [];

  // (0, 0) 东边(0)是 rail，东南(1)是 town，其余是 water
  const hubEdges = ['rail', 'town', 'water', 'water', 'water', 'water'];
  game.tiles.set(coordKey(0, 0), {
    id: 1, q: 0, r: 0, key: coordKey(0, 0),
    edges: hubEdges, rotation: 0, rotatedEdges: [...hubEdges],
    isOrigin: true, isPerfect: false, placedOrder: 0, questId: 1,
  });
  game.quests = [{
    id: 1,
    q: 0,
    r: 0,
    key: coordKey(0, 0),
    biome: 'rail',
    target: 2,
    current: 1,
    rewardScore: 240,
    rewardTiles: 5,
    completed: false,
    completedAtTurn: null,
  }];
  game._rebuildFrontier();

  // 手牌仅在索引 0 是 rail，其余是 wheat；放到 (1, 0) 需要把 rail 转到西边(3) -> rotation = 3
  game.currentTile = {
    id: 2,
    edges: ['rail', 'wheat', 'wheat', 'wheat', 'wheat', 'wheat'],
    questSpec: null,
  };

  const bestRot = game.getBestRotationFor(1, 0);
  assert.ok(bestRot);
  assert.equal(bestRot.rotation, 3, 'rail edge at index 0 must rotate to West (dir 3) to match origin East (dir 0)');
  assert.equal(bestRot.evaluation.matchedEdges, 1);
  assert.equal(bestRot.evaluation.completedQuests.length, 1);

  const bestMove = game.findBestMove();
  assert.ok(bestMove);
  assert.equal(bestMove.q, 1);
  assert.equal(bestMove.r, 0);
  assert.equal(bestMove.rotation, 3);
  assert.equal(bestMove.completedQuests.length, 1);
  assert.ok(bestMove.reason.includes('跨海栈道'));
});

test('undo() restores full lossless state, enforces 3-charge cap, and rejects empty history', () => {
  const game = new HexaIsleGame();
  game.start({ seed: 'undo-test-seed' });
  assert.equal(game.undoCharges, MAX_UNDO_CHARGES);

  // 未落子时无法撤回
  const emptyRes = game.undo();
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.reason, 'no_history');

  // 连续落子 4 次，验证每次撤回均精确复原状态，且第 4 次撤回被 3 次上限拦截
  const snapshotsBefore = [];
  for (let i = 0; i < 4; i += 1) {
    snapshotsBefore.push({
      score: game.score,
      tilesRemaining: game.tilesRemaining,
      placedCount: game.placedCount,
      tileId: game.currentTile.id,
      edges: [...game.currentTile.edges],
      boardSize: game.tiles.size,
    });
    const best = game.findBestMove();
    assert.ok(best);
    assert.equal(game.placeTile(best.q, best.r, best.rotation).ok, true);
  }

  for (let u = 0; u < MAX_UNDO_CHARGES; u += 1) {
    const expected = snapshotsBefore[3 - u];
    const uRes = game.undo();
    assert.equal(uRes.ok, true);
    assert.equal(game.undoCharges, MAX_UNDO_CHARGES - 1 - u);
    assert.equal(game.score, expected.score);
    assert.equal(game.tilesRemaining, expected.tilesRemaining);
    assert.equal(game.placedCount, expected.placedCount);
    assert.equal(game.currentTile.id, expected.tileId);
    assert.deepEqual(game.currentTile.edges, expected.edges);
    assert.equal(game.tiles.size, expected.boardSize);
  }

  const exhausted = game.undo();
  assert.equal(exhausted.ok, false);
  assert.equal(exhausted.reason, 'no_charges');
  assert.equal(game.undoCharges, 0);
});

test('deterministic daily seed produces identical deck and board progression, and stack exhaustion ends game cleanly', () => {
  const d = new Date(2026, 11, 18); // 2026-12-18
  assert.equal(getDailyKey(d), 'hexa-isle-daily-2026-12-18');

  const g1 = new HexaIsleGame();
  const g2 = new HexaIsleGame();
  g1.start({ mode: 'daily', date: d });
  g2.start({ mode: 'daily', date: d });

  assert.deepEqual(g1.getTile(0, 0).rotatedEdges, g2.getTile(0, 0).rotatedEdges);
  assert.deepEqual(g1.currentTile, g2.currentTile);
  assert.deepEqual(g1.queue, g2.queue);

  // 同步执行 8 步最佳落子，两局状态应完全一字不差
  for (let step = 0; step < 8; step += 1) {
    const m1 = g1.findBestMove();
    const m2 = g2.findBestMove();
    assert.deepEqual([m1.q, m1.r, m1.rotation], [m2.q, m2.r, m2.rotation]);
    g1.placeTile(m1.q, m1.r, m1.rotation);
    g2.placeTile(m2.q, m2.r, m2.rotation);
  }
  assert.equal(g1.score, g2.score);
  assert.equal(g1.tilesRemaining, g2.tilesRemaining);
  assert.deepEqual(g1.currentTile, g2.currentTile);

  // 验证剩余最后 1 块且无任务/完美六契补给时 cleanly 进入 gameover
  const gEnd = new HexaIsleGame();
  gEnd.start({ seed: 'gameover-test' });
  gEnd.quests = [];
  gEnd.tilesRemaining = 1;
  gEnd.queue = [];
  gEnd.currentTile = { id: 77, edges: ['rail', 'rail', 'rail', 'rail', 'rail', 'rail'], questSpec: null };
  const endRes = gEnd.placeTile(1, 0, 0);
  assert.equal(endRes.ok, true);
  assert.equal(gEnd.tilesRemaining, 0);
  assert.equal(gEnd.phase, 'gameover');
  assert.equal(gEnd.currentTile, null);
});

test('audio, renderer, and app modules are Node-safe and persist career under hexa_isle_v1', () => {
  assert.equal(STORAGE_KEY, 'hexa_isle_v1');

  const audio = new HexaIsleAudio();
  assert.doesNotThrow(() => {
    audio.playRotate();
    audio.playPlace(4, 60);
    audio.playPerfectSix();
    audio.playQuestComplete();
    audio.playUndo();
    audio.playHint();
    audio.playGameOver();
  });

  const renderer = new HexaIsleRenderer(null);
  assert.doesNotThrow(() => {
    renderer.resize(1280, 800, 1);
    renderer.step(0.016);
    renderTilePreview(null, null, 0, 0);
  });

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };

  assert.deepEqual(loadCareer(mockStorage), createDefaultCareer());
  assert.deepEqual(createDefaultCareer(), {
    bestScore: 0,
    bestTiles: 0,
    bestPerfects: 0,
    bestQuests: 0,
    gamesPlayed: 0,
  });

  const r1 = recordRunResult(loadCareer(mockStorage), {
    score: 1840,
    tilesPlaced: 42,
    perfectCount: 3,
    questsCompleted: 6,
  });
  assert.equal(r1.isNewBest, true);
  assert.equal(saveCareer(r1.career, mockStorage), true);

  const loaded = loadCareer(mockStorage);
  assert.deepEqual(loaded, {
    bestScore: 1840,
    bestTiles: 42,
    bestPerfects: 3,
    bestQuests: 6,
    gamesPlayed: 1,
  });
});

test('static hygiene: render.js decoupling, innerHTML, SW precache, relative paths, dialog fallback', () => {
  const filesToScan = [
    'index.html',
    'css/hexa-isle.css',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/classic.js',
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

  // render.js 严禁导入或引用 engine.js
  const renderSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/render.js'), 'utf8');
  assert.equal(renderSrc.includes('engine.js'), false, 'render.js MUST NOT import engine.js');

  // Service Worker 规范校验
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'hexa-isle-';"));
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not use unscoped caches.match(...)');
  for (const entry of [
    './',
    './index.html',
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/hexa-isle.css',
    './js/engine.js',
    './js/render.js',
    './js/audio.js',
    './js/classic.js',
  ]) {
    assert.ok(sw.includes(`'${entry}'`), `sw.js must precache ${entry}`);
  }

  // classic.html 与 CSS 规范校验
  const html = fs.readFileSync(path.join(GAME_ROOT, 'classic.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('closedby="any"'));
  assert.match(html, /<script type="module" src="\.\/js\/classic\.js\?v=\d+">/);
  assert.equal(html.includes('user-scalable=no'), false);
  assert.equal(html.includes('maximum-scale'), false);
  assert.equal(/(?:src|href)=["']\/(?!\/)/.test(html), false, 'classic.html must use strictly relative paths');

  assert.ok(html.includes('../../shared/fx.css'));
  const css = fs.readFileSync(path.join(GAME_ROOT, '../../shared/fx.css'), 'utf8') + '\n' + fs.readFileSync(path.join(GAME_ROOT, 'css/hexa-isle.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));

  const appSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/classic.js'), 'utf8');
  assert.ok(appSrc.includes('setupLightDismissFallback') && appSrc.includes('bindSmoothDialogExit'));
  assert.ok(appSrc.includes("typeof window !== 'undefined' && typeof document !== 'undefined'"));

  const manifest = JSON.parse(fs.readFileSync(path.join(GAME_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');

  // cover.webp 保持完好
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')));
});

test('群岛拼图只在正常抬手时落子，取消或失去指针捕获后可再次点击', () => {
  const app = new HexaIsleApp();
  app.game.start({ seed: 'cancel-gesture' });
  app.dom.canvas = {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    classList: { remove() {} },
  };
  app.autoAlign = false;
  app._pickFrontierAtScreen = () => ({ q: 1, r: 0 });
  const placed = [];
  app.placeAt = (q, r) => placed.push([q, r]);
  const pointer = { button: 0, pointerId: 1, clientX: 20, clientY: 30 };

  for (const type of ['pointercancel', 'lostpointercapture', 'pointerup']) {
    app._handlePointerDown(pointer);
    app._handlePointerUp({ ...pointer, type });
    assert.equal(app.activePointers.size, 0);
    assert.equal(app.dragState, null);
    assert.equal(placed.length, type === 'pointerup' ? 1 : 0);
  }
});

test('performUndo() recovers cleanly from gameover and resets summaryRecorded so improved finishes persist', () => {
  const app = new HexaIsleApp();
  app.game.start({ seed: 'undo-from-gameover' });
  app.game.quests = [];
  app.game.tilesRemaining = 1;
  app.game.queue = [];
  // Give a tile matching at least one edge on origin (forest) when rotated properly
  app.game.currentTile = {
    id: 88,
    edges: ['forest', 'forest', 'forest', 'forest', 'forest', 'forest'],
    questSpec: null,
  };
  const originEdges = app.game.getTile(0, 0).rotatedEdges;
  const nonForestDir = originEdges.findIndex((b) => b !== 'forest');
  const forestDir = originEdges.findIndex((b) => b === 'forest');
  assert.ok(nonForestDir >= 0 && forestDir >= 0);

  const nonMatchCoord = getNeighborCoord(0, 0, nonForestDir);
  const matchCoord = getNeighborCoord(0, 0, forestDir);

  // Place on a 0-match slot to trigger gameover with score 0
  assert.equal(app.placeAt(nonMatchCoord.q, nonMatchCoord.r, 0), true);
  assert.equal(app.game.phase, 'gameover');
  assert.equal(app.summaryRecorded, true);
  assert.equal(app.career.bestScore, 0);

  // Undo out of gameover: phase returns to playing and summaryRecorded resets
  app.performUndo();
  assert.equal(app.game.phase, 'playing');
  assert.equal(app.game.tilesRemaining, 1);
  assert.equal(app.summaryRecorded, false);

  // Re-place on a matching forest edge -> finishes again with higher score and persists!
  assert.equal(app.placeAt(matchCoord.q, matchCoord.r, 0), true);
  assert.equal(app.game.phase, 'gameover');
  assert.equal(app.summaryRecorded, true);
  assert.equal(app.career.bestScore, EDGE_MATCH_SCORE);
  assert.equal(app.career.gamesPlayed, 1, 'improving a finished board must not count as a new run');
});

test('loadCareer safely falls back to defaults on corrupt JSON, arrays, or invalid numeric fields', () => {
  const makeStorage = (raw) => ({
    getItem: () => raw,
    setItem: () => {},
  });

  assert.deepEqual(loadCareer(makeStorage('{broken-json')), createDefaultCareer());
  assert.deepEqual(loadCareer(makeStorage('[]')), createDefaultCareer());
  assert.deepEqual(loadCareer(makeStorage('"string"')), createDefaultCareer());
  assert.deepEqual(loadCareer(makeStorage('null')), createDefaultCareer());
  assert.deepEqual(
    loadCareer(makeStorage(JSON.stringify({ bestScore: -50, bestTiles: 'oops', bestPerfects: 2.9, bestQuests: NaN, gamesPlayed: 4 }))),
    { bestScore: 0, bestTiles: 0, bestPerfects: 2, bestQuests: 0, gamesPlayed: 4 }
  );
});

test('enclosed uncompletable quests automatically close to free slots and restore cleanly on undo', () => {
  const game = new HexaIsleGame();
  game.start({ seed: 'enclosed-quest-test' });
  game.tiles.clear();
  game.quests = [];

  // Origin tile has a single rail edge facing East (dir 0), rest are wheat
  const originEdges = ['rail', 'wheat', 'wheat', 'wheat', 'wheat', 'wheat'];
  game.tiles.set(coordKey(0, 0), {
    id: 1, q: 0, r: 0, key: coordKey(0, 0),
    edges: originEdges, rotation: 0, rotatedEdges: [...originEdges],
    isOrigin: true, isPerfect: false, placedOrder: 0, questId: 1,
  });
  game.quests = [{
    id: 1, q: 0, r: 0, key: coordKey(0, 0),
    biome: 'rail', target: 4, current: 1,
    rewardScore: 240, rewardTiles: 5, completed: false, failed: false, completedAtTurn: null,
  }];
  game._rebuildFrontier();
  assert.equal(game.getActiveQuests().length, 1);

  // Seal the only rail edge (dir 0 -> (1, 0)) with all-wheat tile
  game.currentTile = { id: 2, edges: ['wheat', 'wheat', 'wheat', 'wheat', 'wheat', 'wheat'], questSpec: null };
  const res = game.placeTile(1, 0, 0);
  assert.equal(res.ok, true);
  assert.equal(res.failedQuests.length, 1);
  assert.equal(game.getActiveQuests().length, 0, 'sealed impossible quest must leave active quest list');

  // Undo must restore the quest as active again
  assert.equal(game.undo().ok, true);
  assert.equal(game.getActiveQuests().length, 1, 'undo must restore previously enclosed quest');
});

test('HexaIsle AI autonomously plays strong runs, earns quest/perfect refills, and protects career records when usedAi', () => {
  const app = new HexaIsleApp();
  app.game.start({ mode: 'classic', seed: 'ai-full-playthrough' });
  app.usedAi = true;

  // Let AI execute 65 moves (beyond initial 36 tiles thanks to quest & Perfect-6 refills)
  let steps = 0;
  while (app.game.phase === 'playing' && steps < 65) {
    const best = app.game.findBestMove();
    assert.ok(best, `AI must find a valid move on step ${steps}`);
    assert.equal(app.placeAt(best.q, best.r, best.rotation), true);
    steps += 1;
  }
  assert.ok(app.game.placedCount >= 50, `AI should trigger refills beyond initial 36 tiles, placed ${app.game.placedCount}`);
  assert.ok(app.game.score >= 3000, `AI should build a strong score, got ${app.game.score}`);
  assert.ok(app.game.questsCompleted >= 3, `AI should complete multiple biome quests, got ${app.game.questsCompleted}`);
  assert.ok(app.game.perfectCount >= 2, `AI should achieve Perfect-6 placements, got ${app.game.perfectCount}`);

  // Drain remaining stack to verify gameover with usedAi=true does not overwrite human career records
  app.game.tilesRemaining = 1;
  app.game.queue = [];
  const lastMove = app.game.findBestMove();
  assert.ok(lastMove);
  app.placeAt(lastMove.q, lastMove.r, lastMove.rotation);
  assert.equal(app.career.bestScore, 0, 'AI-assisted run must not overwrite human career bestScore');
});

test('gameover immediately disables AI, clears pending move, caches _lastSummary, and undo resets it cleanly', () => {
  const app = new HexaIsleApp();
  app.startNewRun('classic', { demo: true });
  app.game.quests = [];
  app.game.tilesRemaining = 1;
  app.game.queue = [];
  app._aiPendingMove = { q: 1, r: 0, rotation: 0 };

  const last = app.game.findBestMove();
  assert.ok(last);
  assert.equal(app.placeAt(last.q, last.r, last.rotation), true);
  assert.equal(app.game.phase, 'gameover');
  assert.equal(app.aiEnabled, false, 'AI must stop immediately on gameover');
  assert.equal(app._aiPendingMove, null, 'pending AI move must be cleared on gameover');
  assert.ok(app._lastSummary && app._lastSummary.summary, 'gameover must cache _lastSummary for tour bar reopen');

  // Clear pending timeout so Node test exits promptly
  app._clearSummaryTimer();

  // Undo out of gameover must reset _lastSummary
  app.performUndo();
  assert.equal(app.game.phase, 'playing');
  assert.equal(app._lastSummary, null, 'undo from gameover must clear cached _lastSummary');
});

test('mid-run restart guard allows instant 1-tap start at placedCount < 3 and enforces 2-tap confirm at placedCount >= 3', () => {
  const app = new HexaIsleApp();
  app.startNewRun('classic');
  assert.equal(app.game.placedCount, 0);

  // At placedCount === 0 (matches check-pages.py opening flow), restart must execute in 1 tap
  assert.equal(app._requestStartMode('classic'), true);
  assert.equal(app._confirmRestartMode, null);

  // Advance 3 moves
  for (let i = 0; i < 3; i += 1) {
    const move = app.game.findBestMove();
    assert.ok(move);
    assert.equal(app.placeAt(move.q, move.r, move.rotation), true);
  }
  assert.equal(app.game.placedCount, 3);

  // First click arms confirm without wiping progress
  assert.equal(app._requestStartMode('classic'), false);
  assert.equal(app._confirmRestartMode, 'classic');
  assert.equal(app.game.placedCount, 3);

  // Second click confirms and resets cleanly
  assert.equal(app._requestStartMode('classic'), true);
  assert.equal(app._confirmRestartMode, null);
  assert.equal(app.game.placedCount, 0);
});

test('town and rail biomes have clearly distinct base hues (warm terracotta vs cool titanium slate)', () => {
  assert.notEqual(BIOME_STYLE.town.base, BIOME_STYLE.rail.base);
  assert.notEqual(BIOME_STYLE.town.baseLight, BIOME_STYLE.rail.baseLight);
  const parseRgb = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  const [tr, , tb] = parseRgb(BIOME_STYLE.town.base);
  const [rr, , rb] = parseRgb(BIOME_STYLE.rail.base);
  assert.ok(tr > tb + 30, `town base ${BIOME_STYLE.town.base} should be warm terracotta (R >> B)`);
  assert.ok(rb > rr + 15, `rail base ${BIOME_STYLE.rail.base} should be cool slate (B > R)`);
});

test('manual rotation survives choosing a slot, cancel, hint toggle and keyboard commit', () => {
  const app = new HexaIsleApp();
  app.startNewRun('daily');
  const [slot] = app.game.getFrontierList();
  app.rotateTile(1);
  app._chooseSlot(slot);
  assert.equal(app.game.currentRotation, 1);
  assert.equal(app.pendingSlot, slot.key);
  app._clearSelection();
  assert.equal(app.pendingSlot, null);
  assert.equal(app.game.placedCount, 0);
  app.showBestMoveHint();
  assert.ok(app.hintMove);
  app.showBestMoveHint();
  assert.equal(app.hintMove, null);
  assert.equal(app.hoverSlot, null);
  app._stepSelection(-1);
  app.rotateTile(1);
  const rotation = app.game.currentRotation;
  const { q, r } = app.hoverSlot;
  app._confirmSelection();
  assert.equal(app.game.placedCount, 1);
  assert.equal(app.game.getTile(q, r).rotation, rotation);
  assert.equal(app.pendingSlot, null);
  assert.equal(app.manualOverrideKey, null);
});

test('all coasts fit a small phone even for a long narrow island', () => {
  const tiles = Array.from({ length: 64 }, (_, q) => ({ q, r: -Math.floor(q / 2) }));
  for (const [width, height] of [[320, 375], [640, 218], [220, 130]]) {
    const camera = islandFrame(tiles, width, height);
    for (const tile of tiles) {
      const { x, y } = axialToWorld(tile.q, tile.r);
      const pt = worldToScreen(x, y, camera, width, height);
      const r = HEX_RADIUS * camera.zoom;
      assert.ok(pt.x >= r && pt.x + r <= width);
      assert.ok(pt.y >= r && pt.y + r + SLAB_DEPTH * camera.zoom <= height);
    }
  }
});

test('the renderer uses the real canvas height under a wrapping touch prompt', () => {
  const renderer = new HexaIsleRenderer(null);
  renderer.resize(376, 168, 2);
  assert.equal(renderer.height, 168);
  renderer.setReducedMotion(true);
  renderer.triggerPlaceEffect({ q: 0, r: 0, matchedEdges: 1, totalScore: 15 });
  assert.equal(renderer.flight, null);
  assert.equal(renderer.floatingTexts.length, 0);
});
