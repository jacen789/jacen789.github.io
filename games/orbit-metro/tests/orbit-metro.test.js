import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MAPS,
  LINE_PALETTE,
  STATION_SHAPES,
  WEEKLY_UPGRADES,
  getMapById,
  getDailyKey,
  getDailyMapId,
  segmentsIntersect,
  isPointInWater,
  countEdgeWaterCrossings,
  computeOctilinearPoints,
} from '../js/maps.js';
import {
  OrbitMetroGame,
  SECONDS_PER_DAY,
  DAYS_PER_WEEK,
  STANDARD_CAPACITY,
  INTERCHANGE_CAPACITY,
  OVERCROWD_LIMIT,
  TRAIN_BASE_CAPACITY,
  CARRIAGE_BONUS_CAPACITY,
} from '../js/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function stepGame(game, totalSeconds, dt = 0.05) {
  let remaining = totalSeconds;
  while (remaining > 1e-6 && game.phase === 'playing') {
    const step = Math.min(dt, remaining);
    game.tick(step);
    remaining -= step;
  }
}

test('deterministic RNG, daily keys, and map metadata integrity', () => {
  assert.equal(MAPS.length, 3);
  assert.deepEqual(
    MAPS.map((m) => m.id),
    ['orbital', 'rivers', 'archipelago']
  );
  assert.equal(LINE_PALETTE.length, 6);
  assert.equal(STATION_SHAPES.length, 6);
  assert.equal(WEEKLY_UPGRADES.length, 5);

  const d = new Date(2026, 11, 18); // 2026-12-18
  const key = getDailyKey(d);
  assert.equal(key, 'orbit-metro-daily-2026-12-18');
  const dailyMap = getDailyMapId(d);
  assert.ok(['orbital', 'rivers', 'archipelago'].includes(dailyMap));

  // 同种子运行两局应完全确定一致
  const g1 = new OrbitMetroGame();
  const g2 = new OrbitMetroGame();
  g1.start({ mode: 'daily', date: d });
  g2.start({ mode: 'daily', date: d });

  assert.equal(g1.stations.length, 3);
  assert.deepEqual(
    g1.stations.map((s) => [s.shape, s.x, s.y]),
    g2.stations.map((s) => [s.shape, s.x, s.y])
  );

  stepGame(g1, 24, 0.05);
  stepGame(g2, 24, 0.05);

  assert.deepEqual(
    g1.stations.map((s) => [s.id, s.shape, s.x, s.y]),
    g2.stations.map((s) => [s.id, s.shape, s.x, s.y])
  );
  assert.equal(g1.day, g2.day);
});

test('water channel intersection math and tunnel detection across all 3 maps', () => {
  assert.equal(
    segmentsIntersect({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 100, y: 0 }),
    true
  );
  assert.equal(
    segmentsIntersect({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 50 }, { x: 100, y: 50 }),
    false
  );

  const orbital = getMapById('orbital');
  // 运河在 y ≈ 445 附近
  assert.equal(isPointInWater({ x: 600, y: 445 }, orbital), true);
  assert.equal(isPointInWater({ x: 600, y: 200 }, orbital), false);
  // 同岸不消耗桥梁，南北跨运河消耗 1 条桥梁
  assert.equal(countEdgeWaterCrossings({ x: 450, y: 220 }, { x: 750, y: 240 }, orbital), 0);
  assert.equal(countEdgeWaterCrossings({ x: 600, y: 240 }, { x: 600, y: 600 }, orbital), 1);

  const rivers = getMapById('rivers');
  // 天河湾 S 形河道跨越南北消耗桥梁
  assert.ok(countEdgeWaterCrossings({ x: 565, y: 180 }, { x: 565, y: 560 }, rivers) >= 1);

  const arch = getMapById('archipelago');
  // 群岛地图：西岛 -> 中岛 = 1 桥梁，西岛 -> 东岛 = 2 桥梁
  assert.equal(countEdgeWaterCrossings({ x: 220, y: 375 }, { x: 600, y: 375 }, arch), 1);
  assert.equal(countEdgeWaterCrossings({ x: 220, y: 375 }, { x: 980, y: 375 }, arch), 2);

  // 八向轨迹往返对称性校验
  const fwd = computeOctilinearPoints({ x: 200, y: 200 }, { x: 520, y: 310 }, orbital);
  const bwd = computeOctilinearPoints({ x: 520, y: 310 }, { x: 200, y: 200 }, orbital);
  assert.deepEqual(fwd, [...bwd].reverse());
});

test('line creation, extension, middle insertion, looping, tunnel enforcement, and full refunds', () => {
  const game = new OrbitMetroGame();
  game.start({ mapId: 'orbital', seed: 'line-ops-test' });
  const initialTunnels = game.availableTunnels;
  assert.equal(initialTunnels, 3);
  assert.equal(game.availableTrains, 3);

  // 初始 3 站都在运河北岸，连线不耗桥梁，自动发车 1 列
  const [s1, s2, s3] = game.stations;
  const r1 = game.connectStations(0, s1.id, s2.id);
  assert.equal(r1.ok, true);
  assert.equal(r1.action, 'create');
  assert.equal(game.lines[0].trains.length, 1);
  assert.equal(game.availableTrains, 2);
  assert.equal(game.availableTunnels, 3);

  // 尾端延伸至 s3
  const r2 = game.connectStations(0, s2.id, s3.id);
  assert.equal(r2.ok, true);
  assert.equal(r2.action, 'extend_tail');
  assert.deepEqual(game.lines[0].stationIds, [s1.id, s2.id, s3.id]);

  // 闭合成环线
  const rLoop = game.connectStations(0, s3.id, s1.id);
  assert.equal(rLoop.ok, true);
  assert.equal(rLoop.action, 'loop');
  assert.equal(game.lines[0].isLoop, true);
  assert.equal(game.lines[0].segments.length, 3);

  // 断开环线
  const rOpen = game.removeLastStation(0);
  assert.equal(rOpen.ok, true);
  assert.equal(rOpen.action, 'open_loop');
  assert.equal(game.lines[0].isLoop, false);

  // 在运河南岸放置一个新站，测试桥梁扣减与配额不足拦截
  const southStation = game._createStation('diamond', 600, 610, true);
  const rCross = game.connectStations(0, s3.id, southStation.id);
  assert.equal(rCross.ok, true);
  assert.equal(rCross.tunnelsAdded, 1);
  assert.equal(game.availableTunnels, 2);

  // 中途插站测试
  const midStation = game._createStation('star', 550, 210, true);
  const rInsert = game.insertStationOnLine(0, 0, midStation.id);
  assert.equal(rInsert.ok, true);
  assert.ok(game.lines[0].stationIds.includes(midStation.id));

  // 将剩余桥梁压至 0 后尝试跨河连接，应清晰拦截并触发 error_no_tunnels
  game.totalTunnels = game.usedTunnels;
  assert.equal(game.availableTunnels, 0);
  game.consumeEvents();
  const rBlocked = game.connectStations(1, s1.id, southStation.id);
  assert.equal(rBlocked.ok, false);
  assert.equal(rBlocked.reason, 'no_tunnels');
  const evts = game.consumeEvents();
  assert.ok(evts.some((e) => e.type === 'error_no_tunnels'));

  // 清空 1 号线后全额退还桥梁与列车，零泄漏
  game.totalTunnels = 3;
  const rClear = game.clearLine(0);
  assert.equal(rClear.ok, true);
  assert.equal(game.lines[0].stationIds.length, 0);
  assert.equal(game.lines[0].trains.length, 0);
  assert.equal(game.availableTunnels, 3);
  assert.equal(game.availableTrains, 3);
});

test('BFS routing handles direct rides, multi-line interchange transfers, and single-train loops', () => {
  // 1. 测试跨线换乘：A(circle) --Line 0--> B(triangle) --Line 1--> C(star)
  const game = new OrbitMetroGame();
  game.start({ mapId: 'orbital', seed: 'bfs-transfer-test' });
  game.stations = [];
  game._nextStationId = 1;
  game._stationSpawnTimer = 9999;
  game._passengerSpawnTimer = 9999;

  const stA = game._createStation('circle', 300, 260, true);
  const stB = game._createStation('triangle', 500, 260, true);
  const stC = game._createStation('star', 700, 260, true);

  assert.equal(game.connectStations(0, stA.id, stB.id).ok, true);
  assert.equal(game.connectStations(1, stB.id, stC.id).ok, true);

  // 验证多线换乘可达性
  const costAtoStar = game.getShortestCostToShape(stA.id, 'star');
  assert.ok(Number.isFinite(costAtoStar), 'star should be reachable from A via interchange B');

  // 在 A 站投放 1 名目标为 star 的乘客
  game._addPassengerToStation(stA, 'star');
  let sawTransfer = false;
  let sawDelivery = false;

  for (let i = 0; i < 400; i += 1) {
    game.tick(0.05);
    for (const evt of game.consumeEvents()) {
      if (evt.type === 'passenger_transferred' && evt.stationId === stB.id) sawTransfer = true;
      if (evt.type === 'passenger_delivered' && evt.stationId === stC.id) sawDelivery = true;
    }
    if (sawDelivery) break;
  }

  assert.equal(sawTransfer, true, 'passenger must transfer off Line 0 at interchange B');
  assert.equal(sawDelivery, true, 'passenger must board Line 1 and be delivered at C (star)');
  assert.equal(game.score, 1);

  // 2. 测试单车循环环线线：A(circle) -> B(triangle) -> C(square) -> D(triangle) -> A
  const loopGame = new OrbitMetroGame();
  loopGame.start({ mapId: 'orbital', seed: 'loop-routing-test' });
  loopGame.stations = [];
  loopGame._nextStationId = 1;
  loopGame._stationSpawnTimer = 9999;
  loopGame._passengerSpawnTimer = 9999;

  const la = loopGame._createStation('circle', 420, 200, true);
  const lb = loopGame._createStation('triangle', 620, 200, true);
  const lc = loopGame._createStation('square', 620, 340, true);
  const ld = loopGame._createStation('triangle', 420, 340, true);

  loopGame.connectStations(0, la.id, lb.id);
  loopGame.connectStations(0, lb.id, lc.id);
  loopGame.connectStations(0, lc.id, ld.id);
  assert.equal(loopGame.connectStations(0, ld.id, la.id).action, 'loop');

  // 在 B 站放置想回 A(circle) 的乘客，单向顺时针列车必须能带他绕环 B->C->D->A 送达
  loopGame._addPassengerToStation(lb, 'circle');
  stepGame(loopGame, 16, 0.05);
  assert.equal(loopGame.score, 1, 'single-train loop must carry passenger around ring to circle station');
});

test('weekly milestone draft triggers after 7 days and all 5 upgrades apply accurately', () => {
  const game = new OrbitMetroGame();
  game.start({ mapId: 'orbital', seed: 'weekly-upgrade-test' });
  const [s1, s2, s3] = game.stations;
  game.connectStations(0, s1.id, s2.id);
  game.connectStations(0, s2.id, s3.id);

  // 推进 7 游戏日（28s @ 1×）触发每周三选一
  game._passengerSpawnTimer = 9999;
  stepGame(game, SECONDS_PER_DAY * DAYS_PER_WEEK + 0.2, 0.05);

  assert.equal(game.phase, 'draft');
  assert.equal(game.paused, true);
  assert.ok(game.weeklyDraft);
  assert.equal(game.weeklyDraft.choices.length, 3);
  assert.equal(new Set(game.weeklyDraft.choices.map((c) => c.id)).size, 3);

  // 采纳第一张卡恢复正常运营
  const firstChoiceId = game.weeklyDraft.choices[0].id;
  const applied = game.applyWeeklyUpgrade(firstChoiceId);
  assert.equal(applied.ok, true);
  assert.equal(game.phase, 'playing');
  assert.equal(game.paused, false);

  // 逐一独立验证全部 5 项扩容升级效果
  const fresh = new OrbitMetroGame();
  fresh.start({ mapId: 'orbital', seed: 'all-5-upgrades' });
  const [a, b] = fresh.stations;
  fresh.connectStations(0, a.id, b.id);

  // 1) new_line
  const prevUnlocked = fresh.unlockedLineCount;
  const prevLocos = fresh.totalLocomotives;
  assert.equal(fresh.applyWeeklyUpgrade('new_line').ok, true);
  assert.equal(fresh.unlockedLineCount, prevUnlocked + 1);
  assert.equal(fresh.totalLocomotives, prevLocos + 1);

  // 2) express_train (1.65×)
  assert.equal(fresh.applyWeeklyUpgrade('express_train', { lineId: 0 }).ok, true);
  assert.equal(fresh.totalExpressTrains, 1);
  assert.ok(fresh.lines[0].trains.some((t) => t.isExpress));

  // 3) carriage (+6 座)
  assert.equal(fresh.applyWeeklyUpgrade('carriage', { lineId: 0 }).ok, true);
  assert.equal(fresh.totalCarriages, 1);
  const boostedTrain = fresh.lines[0].trains.find((t) => t.carriages > 0);
  assert.ok(boostedTrain);
  assert.equal(
    TRAIN_BASE_CAPACITY + boostedTrain.carriages * CARRIAGE_BONUS_CAPACITY,
    12
  );

  // 4) interchange (双倍容量 12)
  assert.equal(fresh.applyWeeklyUpgrade('interchange', { stationId: a.id }).ok, true);
  assert.equal(a.isInterchange, true);
  assert.equal(a.capacity, INTERCHANGE_CAPACITY);

  // 5) tunnels (+2 桥梁)
  const prevTunnels = fresh.totalTunnels;
  assert.equal(fresh.applyWeeklyUpgrade('tunnels').ok, true);
  assert.equal(fresh.totalTunnels, prevTunnels + 2);
});

test('overcrowding triggers clutch save on rescue and gameover when countdown fills', () => {
  // 1. 险情解除测试
  const rescueGame = new OrbitMetroGame();
  rescueGame.start({ mapId: 'orbital', seed: 'clutch-save-test' });
  rescueGame._stationSpawnTimer = 9999;
  rescueGame._passengerSpawnTimer = 9999;
  const [s1, s2] = rescueGame.stations;

  // 塞满至超过标准容量 6 人
  s1.passengers = [];
  for (let i = 0; i < STANDARD_CAPACITY + 2; i += 1) {
    rescueGame._addPassengerToStation(s1, s2.shape);
  }

  // 推进至拥挤进度 > 60%
  stepGame(rescueGame, OVERCROWD_LIMIT * 0.65, 0.05);
  assert.equal(rescueGame.phase, 'playing');
  assert.ok(s1.overcrowdRatio >= 0.6);

  // 立即连线派车疏导，应触发 clutch_save
  rescueGame.consumeEvents();
  rescueGame.connectStations(0, s1.id, s2.id);
  stepGame(rescueGame, 4.5, 0.05);
  assert.equal(rescueGame.phase, 'playing');
  assert.ok(rescueGame.clutchSaves >= 1, 'rescuing critical overcrowded station must record a clutch save');

  // 2. 超载倒计时耗尽触发结算测试
  const failGame = new OrbitMetroGame();
  failGame.start({ mapId: 'orbital', seed: 'overcrowd-fail-test' });
  failGame._stationSpawnTimer = 9999;
  failGame._passengerSpawnTimer = 9999;
  const targetSt = failGame.stations[0];
  targetSt.passengers = [];
  for (let i = 0; i < STANDARD_CAPACITY + 3; i += 1) {
    failGame._addPassengerToStation(targetSt, 'square');
  }

  stepGame(failGame, OVERCROWD_LIMIT + 1.0, 0.05);
  assert.equal(failGame.phase, 'gameover');
  assert.equal(failGame.failedStationId, targetSt.id);
  const summary = failGame.getSummaryStats();
  assert.equal(summary.failedStation.id, targetSt.id);
});

test('findBestConnectionHint detects isolated or crowded stations and applyConnectionHint executes cleanly', () => {
  const game = new OrbitMetroGame();
  game.start({ mapId: 'orbital', seed: 'hint-test' });

  const hint1 = game.findBestConnectionHint();
  assert.ok(hint1, 'initial unserved map must return a valid hint');
  assert.ok(hint1.reason.length > 0);
  assert.equal(hint1.canAfford, true);

  const applied = game.applyConnectionHint();
  assert.equal(applied.ok, true);
  assert.equal(game.lines[hint1.lineId].stationIds.length, 2);

  // 第 3 座站仍孤立，再次请求建议应指向接入第 3 站
  const hint2 = game.findBestConnectionHint();
  assert.ok(hint2);
  const res2 = game.applyConnectionHint();
  assert.equal(res2.ok, true);
  const connectedStations = new Set(game.lines.flatMap((l) => l.stationIds));
  assert.equal(connectedStations.size, 3);
});

test('audio, renderer, and app modules import safely in Node and persist career under orbit_metro_v1', async () => {
  const audioMod = await import('../js/audio.js');
  const renderMod = await import('../js/render.js');
  const appMod = await import('../js/classic.js');

  assert.equal(typeof audioMod.OrbitMetroAudio, 'function');
  assert.equal(typeof renderMod.OrbitMetroRenderer, 'function');
  assert.equal(appMod.STORAGE_KEY, 'orbit_metro_v1');

  const audio = new audioMod.OrbitMetroAudio();
  assert.doesNotThrow(() => {
    audio.playDeliver(0, 1);
    audio.playConnect(true);
    audio.playClutchSave();
  });

  // 内存 mock localStorage 校验持久化结构
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };

  let career = appMod.loadCareer(mockStorage);
  assert.deepEqual(career, {
    bestPassengers: 0,
    bestDays: 0,
    bestByMap: {},
    dailyBest: {},
    gamesPlayed: 0,
  });

  const rec = appMod.recordRunResult(career, {
    mapId: 'rivers',
    mode: 'daily',
    dailyKey: 'orbit-metro-daily-2026-12-18',
    score: 142,
    day: 19,
  });
  assert.equal(rec.isNewBest, true);
  assert.equal(appMod.saveCareer(rec.career, mockStorage), true);

  const loaded = appMod.loadCareer(mockStorage);
  assert.equal(loaded.bestPassengers, 142);
  assert.equal(loaded.bestDays, 19);
  assert.equal(loaded.gamesPlayed, 1);
  assert.deepEqual(loaded.bestByMap.rivers, { passengers: 142, days: 19 });
  assert.deepEqual(loaded.dailyBest['orbit-metro-daily-2026-12-18'], { passengers: 142, days: 19 });
});

test('static hygiene: zero innerHTML, render/engine decoupling, relative paths, SW precache', () => {
  const filesToScan = [
    'index.html',
    'css/orbit-metro.css',
    'js/maps.js',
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

  // render.js 严禁导入 engine.js
  const renderSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/render.js'), 'utf8');
  assert.equal(renderSrc.includes('engine.js'), false, 'render.js MUST NOT import engine.js');

  // Service Worker 规范校验
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'orbit-metro-';"));
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not use unscoped caches.match(...)');
  for (const requiredCacheEntry of [
    './',
    './index.html',
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/orbit-metro.css',
    './js/maps.js',
    './js/engine.js',
    './js/render.js',
    './js/audio.js',
    './js/classic.js',
  ]) {
    assert.ok(sw.includes(`'${requiredCacheEntry}'`), `sw.js must precache ${requiredCacheEntry}`);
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
  const css = fs.readFileSync(path.join(GAME_ROOT, '../../shared/fx.css'), 'utf8') + '\n' + fs.readFileSync(path.join(GAME_ROOT, 'css/orbit-metro.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));

  const appSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/classic.js'), 'utf8');
  assert.ok(appSrc.includes('bindDialogFallback('));
  assert.ok(appSrc.includes("typeof window !== 'undefined' && typeof document !== 'undefined'"));

  const manifest = JSON.parse(fs.readFileSync(path.join(GAME_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');

  // cover.webp 必须保持完好
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')));
});

test('three-stop starter route serves the initial passengers without extra trains or tunnels', () => {
  for (const map of MAPS) {
    const game = new OrbitMetroGame();
    game.start({ mapId: map.id, seed: 'starter' });
    assert.equal(game.buildStarterLine(), true);
    assert.equal(game.buildStarterLine(), false);
    assert.equal(new Set(game.lines[0].stationIds).size, 3);
    assert.equal(game.lines[0].trains.length, 1);
    assert.ok(game.availableTunnels >= 0);
    stepGame(game, 18);
    assert.ok(game.score > 0);
  }
});

test('daily runs keep manual routing even with the starter option available', () => {
  const game = new OrbitMetroGame();
  game.start({ mode: 'daily' });
  assert.equal(game.buildStarterLine(), false);
  assert.equal(game.totalConnectionsEver, 0);
});

test('daily summary stats expose numeric score and valid dateKey extraction for daily stamp', async () => {
  const appMod = await import('../js/classic.js');
  const game = new OrbitMetroGame();
  game.start({ mode: 'daily', date: new Date(2026, 11, 21) });
  const stats = game.getSummaryStats();
  assert.equal(stats.mode, 'daily');
  assert.equal(typeof stats.score, 'number');
  assert.ok(Number.isFinite(stats.score));
  assert.equal(stats.passengers, undefined, 'summary uses stats.score rather than stats.passengers');
  assert.equal(appMod.extractDailyDateKey(stats.dailyKey), '2026-12-21');
  assert.match(appMod.extractDailyDateKey(null), /^\d{4}-\d{2}-\d{2}$/);

  const appSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/classic.js'), 'utf8');
  assert.equal(appSrc.includes('evt.stats.passengers'), false, 'recordDailyStamp must not read undefined evt.stats.passengers');
  assert.ok(appSrc.includes('score: evt.stats.score'), 'recordDailyStamp must record evt.stats.score');
});

test('loadCareer recovers from corrupt payloads and prunes dailyBest to the 45 most recent days', async () => {
  const appMod = await import('../js/classic.js');
  const makeStore = (raw) => ({
    getItem: (k) => (k === appMod.STORAGE_KEY ? raw : null),
    setItem: () => {},
  });

  assert.deepEqual(appMod.loadCareer(makeStore('{corrupt json')), appMod.createDefaultCareer());
  assert.deepEqual(appMod.loadCareer(makeStore('[]')), appMod.createDefaultCareer());
  assert.deepEqual(
    appMod.loadCareer(makeStore(JSON.stringify({
      bestPassengers: -10,
      bestDays: 'NaN',
      bestByMap: ['bad'],
      dailyBest: { 'orbit-metro-daily-2026-12-01': 'invalid', 'orbit-metro-daily-2026-12-02': { passengers: 88.9, days: -3 } },
      gamesPlayed: 2.7,
    }))),
    {
      bestPassengers: 0,
      bestDays: 0,
      bestByMap: {},
      dailyBest: { 'orbit-metro-daily-2026-12-02': { passengers: 88, days: 0 } },
      gamesPlayed: 2,
    }
  );

  // Build 60 daily entries and verify pruning keeps only the 45 most recent days
  let career = appMod.createDefaultCareer();
  const base = Date.UTC(2026, 9, 1); // 2026-10-01
  for (let i = 0; i < 60; i += 1) {
    const iso = new Date(base + i * 86400000).toISOString().slice(0, 10);
    const res = appMod.recordRunResult(career, {
      mapId: 'ring',
      mode: 'daily',
      dailyKey: `orbit-metro-daily-${iso}`,
      score: 10 + i,
      day: 5,
    });
    career = res.career;
  }

  const keys = Object.keys(career.dailyBest).sort();
  assert.equal(keys.length, 45);
  assert.equal(keys[0], 'orbit-metro-daily-2026-10-16', 'oldest 15 entries must be pruned');
  assert.equal(keys[keys.length - 1], 'orbit-metro-daily-2026-11-29', 'most recent entry must be preserved');
});

test('OrbitMetro AI dispatcher autonomously operates across all 3 maps, completes weekly drafts, and marks usedAi', () => {
  for (const map of MAPS) {
    const game = new OrbitMetroGame();
    game.start({ mapId: map.id, seed: `ai-dispatcher-${map.id}` });
    let elapsed = 0;
    let draftPicks = 0;
    while (game.phase !== 'gameover' && elapsed < 120) {
      if (Math.floor(elapsed * 2) !== Math.floor((elapsed - 0.05) * 2)) {
        const res = game.stepAiDispatch();
        if (res.ok && res.kind === 'upgrade') draftPicks += 1;
      }
      if (game.phase === 'playing') {
        game.tick(0.05);
      }
      elapsed += 0.05;
    }
    assert.equal(game.usedAi, true, `${map.id} must mark usedAi`);
    assert.equal(game.getSummaryStats().usedAi, true, `${map.id} summary must expose usedAi`);
    assert.ok(game.week >= 4, `${map.id} AI must survive through multiple weekly drafts, reached week ${game.week}`);
    assert.ok(draftPicks >= 3, `${map.id} AI must resolve weekly drafts automatically, got ${draftPicks}`);
    assert.ok(game.score >= 80, `${map.id} AI must deliver >= 80 passengers cleanly, delivered ${game.score}`);
    const activeLines = game.lines.filter((l) => l.stationIds.length >= 2).length;
    assert.ok(activeLines >= 2, `${map.id} AI must expand into multi-line network, active lines=${activeLines}`);
  }
});

test('0-line opening grace cap expires after 20 seconds so neglected boards can overcrowd', () => {
  const game = new OrbitMetroGame();
  game.start({ mapId: 'orbital', seed: 'zero-line-grace' });
  game._stationSpawnTimer = 9999;

  // Within first 20 seconds, stations with 0 lines cap at 4 waiting passengers
  stepGame(game, 18, 0.05);
  assert.ok(game.stations.every((s) => s.passengers.length <= 4), '0-line grace period should cap waiting passengers at 4 before 20s');
  assert.equal(game.phase, 'playing');

  // After 20 seconds, cap lifts and stations grow beyond standard capacity
  game.elapsedTime = 21;
  game._passengerSpawnTimer = 0.01;
  for (let i = 0; i < 40; i += 1) {
    game._spawnRandomPassenger();
  }
  const maxWaiting = Math.max(...game.stations.map((s) => s.passengers.length));
  assert.ok(maxWaiting > STANDARD_CAPACITY, `expected passengers > ${STANDARD_CAPACITY} after 20s grace window, got ${maxWaiting}`);
});


test('Qixi requires service and the original two stations, including via transfers', () => {
  for (const map of MAPS) {
    const game = new OrbitMetroGame();
    const start = () => game.start({ mapId: map.id, seed: 'qixi' });
    start();
    assert.equal(game.hasMainRoute(), false);
    assert.equal(game.connectStations(0, 1, 3).ok, true);
    assert.equal(game.hasMainRoute(), false);
    assert.equal(game.connectStations(1, 3, 2).ok, true);
    assert.equal(game.hasMainRoute(), true);
    stepGame(game, 28.2);
    assert.equal(game.weeklyDraft.mainRouteOpen, true);
    assert.equal(game.getSummaryStats().connectedWeeks, 1);
    assert.ok(game.score > 0);
    start();
    assert.equal(game.getSummaryStats().connectedWeeks, 0);
    assert.equal(game.buildStarterLine(), true);
    stepGame(game, 25);
    assert.ok(game.score > 0);
    game.clearLine(0);
    assert.equal(game.hasMainRoute(), false);
    stepGame(game, 3.2);
    assert.equal(game.weeklyDraft.mainRouteOpen, false, 'an old route must not count after it was dismantled');
    start();
    stepGame(game, 27.9);
    assert.equal(game.score, 0);
    assert.equal(game.connectStations(0, 1, 2).ok, true);
    stepGame(game, 0.3);
    assert.equal(game.weeklyDraft.mainRouteOpen, false, 'no passengers were delivered this week');
  }
});

test('auto framing makes the opening playable, and screen hit testing stays reversible', async () => {
  const { networkViewport, worldToScreen, screenToWorld } = await import('../js/render.js');
  for (const map of MAPS) {
    for (const [w, h] of [[320, 305], [452, 253], [360, 371], [1160, 678]]) {
      const stations = [...map.initialStations];
      for (let i = 0; i < 2; i++) {
        const frame = networkViewport(w, h, stations);
        for (const st of stations) {
          const p = worldToScreen(st.x, st.y, frame);
          assert.ok(p.x >= 44 && p.y >= 44 && p.x <= w - 44 && p.y <= h - 44);
          const original = screenToWorld(p.x, p.y, frame);
          assert.ok(Math.hypot(st.x - original.x, st.y - original.y) < 1e-8);
        }
        if (i === 0) {
          for (const a of stations) for (const b of stations) {
            if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) * frame.scale > 44);
          }
          stations.push({ x: 92, y: 70 }, { x: 1110, y: 705 });
        }
      }
    }
  }
});
