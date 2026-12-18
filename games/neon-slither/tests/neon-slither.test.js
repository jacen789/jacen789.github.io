import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AI_COUNT,
  ARENA_RADIUS,
  BASE_AMBIENT_ORBS,
  MIN_BOOST_MASS,
  NeonSlitherGame,
  PLAYER_SKINS,
  POST_KILL_SHIELD_SEC,
  RIVAL_SKINS,
  START_PLAYER_MASS,
} from '../js/engine.js';
import { NeonSlitherRenderer } from '../js/render.js';
import { NeonSlitherAudio } from '../js/audio.js';
import {
  STORAGE_KEY,
  createDefaultStats,
  formatDuration,
  loadStats,
  recordMatchResult,
  saveStats,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function stepSeconds(game, seconds, dt = 1 / 60) {
  const steps = Math.ceil(seconds / dt);
  const events = [];
  for (let i = 0; i < steps; i++) {
    if (game.state !== 'playing' && game.state !== 'title') break;
    game.step(dt);
    events.push(...game.drainEvents());
  }
  return events;
}

function createMockCanvas(width = 1280, height = 800) {
  const ops = [];
  const ctx = {
    save: () => {},
    restore: () => {},
    scale: () => {},
    translate: () => {},
    rotate: () => {},
    clip: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    arc: () => {},
    ellipse: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    fill: () => { ops.push('fill'); },
    stroke: () => { ops.push('stroke'); },
    setLineDash: () => {},
    measureText: (txt) => ({ width: String(txt).length * 7 }),
    fillText: (txt) => { ops.push(`text:${txt}`); },
    strokeText: () => {},
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
  };
  return {
    width,
    height,
    getContext: () => ctx,
    ops,
  };
}

test('deterministic initialization spawns player + 14 AI serpents + circular arena orbs and 3 distinct player chassis traits', () => {
  assert.equal(ARENA_RADIUS, 1300);
  assert.equal(AI_COUNT, 14);
  assert.equal(PLAYER_SKINS.length, 3);
  assert.ok(RIVAL_SKINS.length >= 6);

  const g1 = new NeonSlitherGame().start({ skinId: 'brass_drake', seed: 424242 });
  const g2 = new NeonSlitherGame().start({ skinId: 'brass_drake', seed: 424242 });

  assert.equal(g1.state, 'playing');
  assert.equal(g1.snakes.length, 1 + AI_COUNT);
  assert.equal(g1.orbs.length, BASE_AMBIENT_ORBS);

  const p1 = g1.getPlayer();
  const p2 = g2.getPlayer();
  assert.ok(p1 && p2);
  assert.equal(p1.mass, START_PLAYER_MASS);
  assert.equal(p1.angle, p2.angle, 'same seed must yield deterministic initial player heading');
  assert.equal(g1.snakes[1].x, g2.snakes[1].x, 'same seed must yield deterministic AI spawn coords');
  assert.equal(g1.orbs[0].x, g2.orbs[0].x, 'same seed must yield deterministic orb layout');

  // 所有初始光球与蛇体均位于圆形竞技场内
  for (const orb of g1.orbs) {
    assert.ok(Math.hypot(orb.x, orb.y) < ARENA_RADIUS, 'all ambient orbs must lie inside R=1300 arena');
  }
  const behaviors = new Set(g1.snakes.filter((s) => !s.isPlayer).map((s) => s.behavior));
  assert.deepEqual(behaviors, new Set(['scavenger', 'hunter', 'evader']));

  // 3 选 1 机甲特性验证
  const agile = new NeonSlitherGame().start({ skinId: 'frost_phantom', seed: 7 }).getPlayer();
  const magnet = new NeonSlitherGame().start({ skinId: 'jade_devourer', seed: 7 }).getPlayer();
  assert.ok(agile.skin.turnRateMul > p1.skin.turnRateMul, '冰穹疾影 must have faster turn rate');
  assert.ok(agile.skin.boostDrainMul < p1.skin.boostDrainMul, '冰穹疾影 must burn less boost mass');
  assert.ok(magnet.skin.magnetMul > p1.skin.magnetMul, '翡翠吞噬者 must have wider magnet radius');
  assert.ok(magnet.skin.massGainMul >= 1.2, '翡翠吞噬者 must grant +20% mass gain');
});

test('smooth steering rotates toward targetAngle and keeps spine segment spacing strictly uniform', () => {
  const game = new NeonSlitherGame().start({ skinId: 'brass_drake', seed: 101 });
  // 清理宿敌与光球以便隔离物理检验
  game.snakes = [game.getPlayer()];
  game.orbs = [];

  const player = game.getPlayer();
  player.angle = 0;
  player.targetAngle = Math.PI * 0.5;
  player.spawnShield = 0;

  stepSeconds(game, 0.75);

  assert.ok(Math.abs(player.angle - Math.PI * 0.5) < 0.08, `player should smoothly turn toward targetAngle (got ${player.angle})`);
  assert.ok(player.y > 70, 'player should advance forward along curved path');

  const spacing = player.spacing;
  assert.ok(player.segments.length >= 20);
  for (let i = 1; i < player.segments.length; i++) {
    const a = player.segments[i - 1];
    const b = player.segments[i];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    assert.ok(Math.abs(d - spacing) < 0.05, `segment ${i} spacing ${d} must match uniform spacing ${spacing}`);
  }
});

test('magnetic orb vacuum pulls nearby orbs into jaws and awards skin-scaled mass growth', () => {
  const gBalanced = new NeonSlitherGame().start({ skinId: 'brass_drake', seed: 303 });
  const gMagnet = new NeonSlitherGame().start({ skinId: 'jade_devourer', seed: 303 });

  for (const g of [gBalanced, gMagnet]) {
    const p = g.getPlayer();
    g.snakes = [p];
    g.orbs = [];
    p.x = 0;
    p.y = 0;
    p.angle = 0;
    p.targetAngle = 0;
    p.segments.forEach((seg, idx) => {
      seg.x = -idx * p.spacing;
      seg.y = 0;
    });
  }

  // 放置一颗处于磁吸半径内但未直接重叠的光球
  const pBal = gBalanced.getPlayer();
  const pMag = gMagnet.getPlayer();
  const orbBal = gBalanced.spawnOrb({ x: 52, y: 24, value: 10, r: 7 });
  gMagnet.spawnOrb({ x: 52, y: 24, value: 10, r: 7 });

  const initialDist = Math.hypot(orbBal.x - pBal.x, orbBal.y - pBal.y);
  gBalanced.step(1 / 60);
  const afterOneStepDist = Math.hypot(orbBal.x - pBal.x, orbBal.y - pBal.y);
  assert.ok(afterOneStepDist < initialDist, 'orb inside magnet radius must accelerate toward snake head');

  const balEvents = stepSeconds(gBalanced, 0.5);
  const magEvents = stepSeconds(gMagnet, 0.5);

  const balEat = balEvents.find((e) => e.type === 'orb_eat' && e.value >= 9.9);
  const magEat = magEvents.find((e) => e.type === 'orb_eat' && e.value >= 11.9);

  assert.ok(balEat, 'balanced snake should emit orb_eat event for placed orb');
  assert.ok(magEat, 'magnet snake should emit orb_eat event for placed orb');
  assert.ok(Math.abs(balEat.value - 10) < 0.01, `balanced gain should be 10 (got ${balEat.value})`);
  assert.ok(Math.abs(magEat.value - 12) < 0.01, `jade_devourer +20% gain should be 12 (got ${magEat.value})`);
  assert.ok(pBal.mass >= START_PLAYER_MASS + 10);
  assert.ok(pMag.mass >= START_PLAYER_MASS + 12);

  // 验证翡翠吞噬者在更远距离（85px，超出均衡机甲磁吸半径）仍能磁吸拉动光球
  const farBal = gBalanced.spawnOrb({ x: pBal.x, y: pBal.y + 85, value: 8, r: 6 });
  const farMag = gMagnet.spawnOrb({ x: pMag.x, y: pMag.y + 85, value: 8, r: 6 });
  const farBalY0 = farBal.y;
  const farMagY0 = farMag.y;
  gBalanced.step(1 / 60);
  gMagnet.step(1 / 60);
  assert.equal(farBal.y, farBalY0, 'balanced chassis should not magnet-pull orb at 85px');
  assert.ok(farMag.y < farMagY0, 'jade_devourer +42% magnet must pull orb at 85px');
});

test('Turbo Boost increases speed, sheds luminous trail orbs, burns less mass on Agile skin, and halts at threshold', () => {
  const gNormal = new NeonSlitherGame().start({ skinId: 'brass_drake', seed: 505 });
  const gBoost = new NeonSlitherGame().start({ skinId: 'brass_drake', seed: 505 });
  const gAgileBoost = new NeonSlitherGame().start({ skinId: 'frost_phantom', seed: 505 });

  for (const g of [gNormal, gBoost, gAgileBoost]) {
    const p = g.getPlayer();
    g.snakes = [p];
    g.orbs = [];
    p.x = 0;
    p.y = 0;
    p.angle = 0;
    p.targetAngle = 0;
    p.mass = 70;
    p.segments.forEach((seg, idx) => {
      seg.x = -idx * p.spacing;
      seg.y = 0;
    });
  }

  gNormal.setPlayerBoost(false);
  gBoost.setPlayerBoost(true);
  gAgileBoost.setPlayerBoost(true);

  stepSeconds(gNormal, 0.8);
  stepSeconds(gBoost, 0.8);
  stepSeconds(gAgileBoost, 0.8);

  const pNormal = gNormal.getPlayer();
  const pBoost = gBoost.getPlayer();
  const pAgile = gAgileBoost.getPlayer();

  assert.ok(pBoost.x > pNormal.x * 1.55, `Turbo Boost distance (${pBoost.x}) must greatly exceed cruise (${pNormal.x})`);
  assert.ok(pBoost.mass < 70, 'Turbo Boost must drain mass');
  assert.ok(pAgile.mass > pBoost.mass + 1.5, '冰穹疾影 must burn less boost mass than balanced chassis');
  assert.ok(gBoost.orbs.some((o) => o.isBoostOrb), 'Turbo Boost must shed glowing trail orbs behind tail');

  // 质量降至 MIN_BOOST_MASS 时自动停止冲刺
  pBoost.mass = MIN_BOOST_MASS;
  gBoost.step(1 / 60);
  assert.equal(pBoost.boosting, false, 'boosting must automatically stop at MIN_BOOST_MASS');
});

test('head-to-body collision detonates rival into high-value death orbs, awards kill & 1.5s Post-Kill Phase Shield', () => {
  const game = new NeonSlitherGame().start({ skinId: 'brass_drake', seed: 777 });
  const player = game.getPlayer();
  const rival = game.snakes.find((s) => !s.isPlayer);
  const thirdRival = game.snakes.find((s) => !s.isPlayer && s !== rival);
  assert.ok(player && rival && thirdRival);

  // 隔离 3 条蛇进行精确碰撞测试
  game.snakes = [player, rival, thirdRival];
  game.orbs = [];

  player.spawnShield = 0;
  player.shieldTimer = 0;
  player.mass = 110;
  player.angle = 0;
  player.targetAngle = 0;
  player.x = 120;
  player.y = 0;
  player.segments.forEach((seg, idx) => {
    seg.x = 120 - idx * player.spacing;
    seg.y = 0;
  });

  // 让宿敌的蛇头直接撞上玩家第 4 节身体
  const impactSeg = player.segments[4];
  rival.spawnShield = 0;
  rival.shieldTimer = 0;
  rival.mass = 150;
  rival.angle = Math.PI * 0.5;
  rival.targetAngle = Math.PI * 0.5;
  rival.x = impactSeg.x;
  rival.y = impactSeg.y - 2;
  rival.segments.forEach((seg, idx) => {
    seg.x = impactSeg.x;
    seg.y = impactSeg.y - 2 - idx * rival.spacing;
  });

  // 将第三条蛇置于远处待测
  thirdRival.spawnShield = 0;
  thirdRival.x = -500;
  thirdRival.y = -500;
  thirdRival.segments.forEach((seg, idx) => {
    seg.x = -500 - idx * thirdRival.spacing;
    seg.y = -500;
  });

  game.step(1 / 60);
  const events = game.drainEvents();

  assert.equal(rival.alive, false, 'rival running head into player body must detonate');
  assert.equal(player.alive, true, 'player must survive');
  assert.equal(player.kills, 1, 'player must be credited with 1 kill');
  assert.equal(player.killStreak, 1);
  assert.ok(
    Math.abs(player.shieldTimer - POST_KILL_SHIELD_SEC) < 0.05,
    `player must gain 1.5s Post-Kill Phase Shield (got ${player.shieldTimer})`
  );
  assert.ok(events.some((e) => e.type === 'snake_kill' && e.killerIsPlayer), 'must emit snake_kill event');

  const deathOrbs = game.orbs.filter((o) => o.isDeathOrb);
  assert.ok(deathOrbs.length >= 10, `slain rival must burst into luminous death-orb river (got ${deathOrbs.length})`);
  const totalDrop = deathOrbs.reduce((sum, o) => sum + o.value, 0);
  assert.ok(totalDrop > 100, `death-orb river total mass (${totalDrop}) should scale with slain giant`);
  assert.ok(game.burstMarkers.length >= 1, 'kill detonation must add radar minimap burst marker');

  // 验证 1.5s 击杀相位护盾期间，玩家蛇头穿过第三条宿敌蛇身时不会瞬间反杀阵亡
  const blockSeg = thirdRival.segments[5];
  player.x = blockSeg.x;
  player.y = blockSeg.y;
  player.segments[0].x = blockSeg.x;
  player.segments[0].y = blockSeg.y;
  game.step(1 / 60);
  assert.equal(player.alive, true, 'Post-Kill Phase Shield must protect player from cheap cross-death while eating orbs');
});

test('circular boundary collision kills unshielded player cleanly and produces gameover summary', () => {
  const game = new NeonSlitherGame().start({ skinId: 'brass_drake', seed: 888 });
  const player = game.getPlayer();
  game.snakes = [player];
  player.spawnShield = 0;
  player.shieldTimer = 0;
  player.angle = 0;
  player.targetAngle = 0;
  player.x = ARENA_RADIUS - 2;
  player.y = 0;
  player.segments.forEach((seg, idx) => {
    seg.x = ARENA_RADIUS - 2 - idx * player.spacing;
    seg.y = 0;
  });

  game.step(1 / 60);
  const events = game.drainEvents();

  assert.equal(player.alive, false);
  assert.equal(player.deathReason, 'boundary');
  assert.equal(game.state, 'gameover');
  assert.ok(game.summary && game.summary.deathReason === 'boundary');
  assert.ok(events.some((e) => e.type === 'gameover'));
});

test('Top-5 leaderboard ranks serpents descending, crowns #1, and 20s AI soak maintains 14 rivals with zero NaN', () => {
  const game = new NeonSlitherGame().start({ skinId: 'jade_devourer', seed: 2026 });
  const player = game.getPlayer();
  player.mass = 999; // 让玩家稳居 #1 验证王冠与榜单排序
  game.step(1 / 60);

  const top5 = game.getLeaderboard(5);
  assert.equal(top5.length, 5);
  assert.equal(top5[0].isPlayer, true);
  assert.equal(top5[0].rank, 1);
  assert.equal(player.isLeader, true);
  assert.equal(game.bestRank, 1);
  for (let i = 1; i < top5.length; i++) {
    assert.ok(top5[i - 1].mass >= top5[i].mass, 'leaderboard must be sorted descending by mass');
  }

  // 演示模式下运行 20 秒 AI 生态压力测试（验证 14 条自治 AI 稳定存活、复活平衡且无 NaN）
  const attract = new NeonSlitherGame().initAttract(9001);
  stepSeconds(attract, 20);
  const aiAlivePlusQueued = attract.snakes.filter((s) => !s.isPlayer && s.alive).length + attract.respawnQueue.length;
  assert.equal(aiAlivePlusQueued, AI_COUNT, 'AI respawn balance must preserve exact 14 rival slots');
  for (const s of attract.snakes) {
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.mass), 'all snake states must remain finite');
  }
  const lb = attract.getLeaderboard(5);
  assert.equal(lb.length, 5);
  assert.equal(attract.snakes.filter((s) => s.isLeader).length, 1, 'exactly one alive serpent must wear the #1 crown');
});

test('app.js persistence (neon_slither_v1), audio.js Node-safety, and headless Canvas 2D render smoke test', () => {
  assert.equal(STORAGE_KEY, 'neon_slither_v1');
  assert.equal(formatDuration(125), '02:05');

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };

  assert.deepEqual(loadStats(mockStorage), createDefaultStats());
  assert.deepEqual(createDefaultStats(), {
    bestLength: 0,
    bestKills: 0,
    bestRank: 0,
    gamesPlayed: 0,
  });

  const r1 = recordMatchResult(loadStats(mockStorage), {
    peakLength: 420,
    kills: 6,
    bestRank: 2,
  });
  assert.equal(r1.isNewBest, true);
  assert.equal(saveStats(r1.stats, mockStorage), true);
  assert.deepEqual(loadStats(mockStorage), {
    bestLength: 420,
    bestKills: 6,
    bestRank: 2,
    gamesPlayed: 1,
  });

  const r2 = recordMatchResult(loadStats(mockStorage), {
    peakLength: 300,
    kills: 4,
    bestRank: 1,
  });
  assert.equal(r2.stats.bestLength, 420);
  assert.equal(r2.stats.bestKills, 6);
  assert.equal(r2.stats.bestRank, 1, 'rank #1 must beat previous #2');
  assert.equal(r2.stats.gamesPlayed, 2);

  // audio.js 在 Node 环境下所有接口无异常
  const audio = new NeonSlitherAudio();
  audio.unlock();
  audio.playOrbPickup({ combo: 4, isDeathOrb: true });
  audio.setBoosting(true);
  audio.playKill({ isPlayerKill: true, killStreak: 2 });
  audio.playCrownClaim();
  audio.playDeath();
  audio.toggleMuted();
  assert.equal(audio.isMuted(), true);

  // render.js 无头 Canvas 2D 冒烟渲染
  const game = new NeonSlitherGame().start({ skinId: 'frost_phantom', seed: 1337 });
  stepSeconds(game, 0.25);
  const mockCanvas = createMockCanvas(1280, 800);
  const renderer = new NeonSlitherRenderer(mockCanvas);
  renderer.resize(1280, 800, 2);
  renderer.render(game, 1 / 60, {
    touchPad: { active: true, originX: 200, originY: 600, knobX: 230, knobY: 590, radius: 52 },
  });
  assert.ok(mockCanvas.ops.length > 50, 'renderer should issue full arena, snake, orb, and minimap draw calls');
});

test('static hygiene: render.js decoupling, SW precache, zero banned purple/innerHTML/digit+节, relative paths, dialog closedby fallback', () => {
  const filesToScan = [
    'index.html',
    'css/neon-slither.css',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/app.js',
    'icons/icon.svg',
    'manifest.webmanifest',
    'sw.js',
  ];

  const bannedHexes = [
    '#667eea',
    '#764ba2',
    '#a855f7',
    '#c084fc',
    '#e879f9',
    '#818cf8',
    '#7c3aed',
    '#6366f1',
  ];
  const bannedWords = ['蟒', '蛟', '法龙', '蝰', '蚺', '棱镜', '装备', '紫穹', '紫电', '紫能', '幽靛'];
  const segmentUnitRe = /(?:\d+\s*|\}\s*)节/;

  for (const rel of filesToScan) {
    const abs = path.join(GAME_ROOT, rel);
    assert.ok(fs.existsSync(abs), `${rel} must exist`);
    const content = fs.readFileSync(abs, 'utf8');
    const lower = content.toLowerCase();
    for (const hex of bannedHexes) {
      assert.equal(lower.includes(hex), false, `${rel} must not contain banned purple hex ${hex}`);
    }
    for (const word of bannedWords) {
      assert.equal(lower.includes(word), false, `${rel} must not contain banned token "${word}"`);
    }
    assert.equal(segmentUnitRe.test(content), false, `${rel} must not contain digit+节`);
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must never use .innerHTML`);
    }
  }

  // cover.webp 必须完好保留
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')), 'cover.webp must be preserved');

  // render.js 严禁导入或引用 engine.js
  const renderSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/render.js'), 'utf8');
  assert.equal(renderSrc.includes('engine.js'), false, 'render.js MUST NOT import or reference engine.js');

  // Service Worker 规范校验
  const swSrc = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'neon-slither-';"));
  assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false, 'sw.js must not use unscoped caches.match(...)');
  for (const asset of [
    './',
    './index.html',
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/neon-slither.css',
    './js/engine.js',
    './js/render.js',
    './js/audio.js',
    './js/app.js',
  ]) {
    assert.ok(swSrc.includes(`'${asset}'`), `sw.js must precache ${asset}`);
  }

  // index.html 与 CSS / app.js 规范校验
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('closedby="any"'));
  assert.ok(html.includes('<script type="module" src="./js/app.js?v=1">'));
  assert.equal(/maximum-scale|user-scalable\s*=\s*no/i.test(html), false, 'index.html must not block zooming');
  assert.equal(/(?:src|href)=["']\/(?!\/)/.test(html), false, 'index.html must use strictly relative paths');

  const css = fs.readFileSync(path.join(GAME_ROOT, 'css/neon-slither.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));

  const appSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appSrc.includes("if (!('closedBy' in HTMLDialogElement.prototype))"));

  const manifest = JSON.parse(fs.readFileSync(path.join(GAME_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
});
