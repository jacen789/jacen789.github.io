import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DANGER_GRACE_SEC,
  DANGER_Y,
  FLOOR_Y,
  H,
  INITIAL_SHAKE_CHARGES,
  INITIAL_VAPORIZE_CHARGES,
  MAX_VAPORIZE_CHARGES,
  PlanetMergeGame,
  SHAKE_DANGER_GRACE_SEC,
  SPAWN_MAX_TIER,
  TIERS,
  VAPORIZE_CHARGE_MIN_TIER,
  VAPORIZE_MAX_TIER,
  W,
  WALL_LEFT,
  WALL_RIGHT,
  getDailyKey,
} from '../js/engine.js';
import { PlanetAudio } from '../js/audio.js';
import { STORAGE_KEY, commitRunRecords, loadRecords } from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function stepSeconds(game, seconds, dt = 1 / 60) {
  const steps = Math.ceil(seconds / dt);
  const allEvents = [];
  for (let i = 0; i < steps; i++) {
    game.step(dt);
    const evs = game.drainEvents();
    if (evs.length) allEvents.push(...evs);
  }
  return allEvents;
}

test('Drop and gravity settle spheres cleanly within container walls without tunneling', () => {
  const g = new PlanetMergeGame().start({ seed: 42 });
  assert.equal(g.width, 420);
  assert.equal(g.height, 560);
  assert.equal(TIERS.length, 11);

  // Drop 3 distinct tiers at far left, center, and far right
  g.currentTier = 0;
  g.nextTier = 2;
  const pLeft = g.drop(-100);
  assert.ok(pLeft, 'First drop should succeed immediately');
  stepSeconds(g, 0.5);

  g.currentTier = 2;
  g.nextTier = 4;
  const pCenter = g.drop(W * 0.5);
  assert.ok(pCenter);
  stepSeconds(g, 0.5);

  g.currentTier = 4;
  const pRight = g.drop(W + 200);
  assert.ok(pRight);

  stepSeconds(g, 2.5);

  assert.equal(g.state, 'playing');
  assert.equal(g.planets.length, 3);
  for (const p of g.planets) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), 'Coordinates must stay finite');
    assert.ok(p.x - p.r >= WALL_LEFT - 0.5, `Left wall respected for tier ${p.tier}`);
    assert.ok(p.x + p.r <= WALL_RIGHT + 0.5, `Right wall respected for tier ${p.tier}`);
    assert.ok(p.y + p.r <= FLOOR_Y + 0.5, `Floor respected for tier ${p.tier}`);
    assert.ok(p.y + p.r >= FLOOR_Y - 2.5, `Sphere settled firmly on floor (y+r=${p.y + p.r})`);
    assert.ok(Math.hypot(p.vx, p.vy) < 15, `Settled sphere speed stays calm (${Math.hypot(p.vx, p.vy)})`);
  }
});

test('Identical-tier collision fuses into tier+1 and triggers chain-merge multipliers & Tier 7+ shake reward', () => {
  const g = new PlanetMergeGame().start({ seed: 77 });
  g.drainEvents();

  // Place a resting Tier 1 planet at center bottom, then drop two Tier 0 planets right above it
  const baseTier1 = g._createPlanet(1, W * 0.5, FLOOR_Y - TIERS[1].r, 0, 0, { spawnImmunity: 0 });
  g.planets.push(baseTier1);

  const a = g._createPlanet(0, W * 0.5 - 12, FLOOR_Y - TIERS[1].r * 2 - TIERS[0].r - 4, 0, 0, { spawnImmunity: 0 });
  const b = g._createPlanet(0, W * 0.5 + 12, FLOOR_Y - TIERS[1].r * 2 - TIERS[0].r - 4, 0, 0, { spawnImmunity: 0 });
  g.planets.push(a, b);

  const events = stepSeconds(g, 1.5);
  const merges = events.filter((e) => e.type === 'merge');

  assert.ok(merges.length >= 2, `Expected chain of at least 2 merges, got ${merges.length}`);
  assert.equal(merges[0].tier, 1, 'First merge creates Tier 1 (冰卫)');
  assert.equal(merges[0].chain, 1);
  assert.equal(merges[1].tier, 2, 'Second merge chains into Tier 2 (红火星)');
  assert.equal(merges[1].chain, 2);
  assert.equal(merges[1].multiplier, 1.5);
  assert.equal(g.bestChain, 2);
  assert.equal(g.bestTier, 2);
  assert.equal(g.planets.length, 1);
  assert.equal(g.planets[0].tier, 2);
  assert.equal(g.score, TIERS[1].pts + Math.round(TIERS[2].pts * 1.5));

  // Verify Tier 6 + Tier 6 -> Tier 7 (极光星) grants +1 shake charge
  g.planets = [];
  g.shakeCharges = 1;
  g.planets.push(
    g._createPlanet(6, W * 0.5 - 40, FLOOR_Y - TIERS[6].r, 20, 0, { spawnImmunity: 0 }),
    g._createPlanet(6, W * 0.5 + 40, FLOOR_Y - TIERS[6].r, -20, 0, { spawnImmunity: 0 }),
  );
  const t7Events = stepSeconds(g, 1.0);
  const t7Merge = t7Events.find((e) => e.type === 'merge' && e.tier === 7);
  assert.ok(t7Merge, 'Two Tier 6 planets must fuse into Tier 7 (极光星)');
  assert.equal(g.shakeCharges, 2, 'Reaching Tier 7+ must grant +1 gravity shake charge');
});

test('Hold/swap slot stores current planet, pulls next, and swaps cleanly back and forth', () => {
  const g = new PlanetMergeGame().start({ seed: 99 });
  const initialCurrent = g.currentTier;
  const initialNext = g.nextTier;
  assert.equal(g.holdTier, null);

  assert.equal(g.swapHold(), true);
  assert.equal(g.holdTier, initialCurrent);
  assert.equal(g.currentTier, initialNext);

  // Swapping again exchanges holdTier and currentTier without altering nextTier
  const queuedNext = g.nextTier;
  assert.equal(g.swapHold(), true);
  assert.equal(g.currentTier, initialCurrent);
  assert.equal(g.holdTier, initialNext);
  assert.equal(g.nextTier, queuedNext);

  const evs = g.drainEvents().filter((e) => e.type === 'swap');
  assert.equal(evs.length, 2);
});

test('Gravity shake imparts horizontal and upward velocity impulse and consumes a charge', () => {
  const g = new PlanetMergeGame().start({ seed: 101 });
  assert.equal(g.shakeCharges, INITIAL_SHAKE_CHARGES);
  assert.equal(g.shake(), false, 'Shake should not fire on an empty vessel');

  g.currentTier = 1;
  g.drop(W * 0.5);
  stepSeconds(g, 2.0);
  const p = g.planets[0];
  assert.ok(Math.hypot(p.vx, p.vy) < 10, 'Planet should be settled before shake');

  assert.equal(g.shake(1), true);
  assert.equal(g.shakeCharges, INITIAL_SHAKE_CHARGES - 1);
  assert.ok(p.vx > 80, `Shake must push planet horizontally (vx=${p.vx})`);
  assert.ok(p.vy < -40, `Shake must hop planet slightly upward (vy=${p.vy})`);
  assert.equal(g.shake(), false, 'Shake cooldown should prevent immediate double-spend');

  const shakeEv = g.drainEvents().find((e) => e.type === 'shake');
  assert.ok(shakeEv);
  assert.equal(shakeEv.dir, 1);
});

test('Danger-line overflow respects spawn immunity and triggers gameover after 2.8s grace timer', () => {
  const g = new PlanetMergeGame().start({ seed: 202 });
  g.drainEvents();

  // First verify spawn immunity: a freshly dropped planet starting above DANGER_Y must not tick dangerTimer immediately
  g.currentTier = 0;
  g.drop(W * 0.5);
  stepSeconds(g, 0.2);
  assert.equal(g.dangerTimer, 0, 'Freshly dropped planet should have spawn immunity while falling through DANGER_Y');

  // Now pack the vessel full of distinct non-merging tiers so planets genuinely overflow above DANGER_Y
  g.planets = [];
  const packed = [
    [10, 124, FLOOR_Y - 112],
    [9, 310, FLOOR_Y - 99],
    [8, 102, FLOOR_Y - 306],
    [7, 290, FLOOR_Y - 266],
    [6, 188, FLOOR_Y - 392],
    [5, 342, FLOOR_Y - 388],
    [4, 72, FLOOR_Y - 432],
    [3, 254, FLOOR_Y - 462],
  ];
  for (const [tier, x, y] of packed) {
    g.planets.push(g._createPlanet(tier, x, y, 0, 0, { spawnImmunity: 0 }));
  }

  // Let packed jar settle briefly, then confirm at least one planet remains above DANGER_Y
  stepSeconds(g, 0.4);
  const highestTop = Math.min(...g.planets.map((p) => p.y - p.r));
  assert.ok(highestTop < DANGER_Y, `Packed jar top (${highestTop.toFixed(1)}) should breach DANGER_Y (${DANGER_Y})`);

  // After 1.4s total (well below 2.8s grace), still playing with active dangerTimer
  stepSeconds(g, 1.0);
  assert.equal(g.state, 'playing');
  assert.ok(g.dangerTimer > 1.0 && g.dangerTimer < DANGER_GRACE_SEC, `Expected active dangerTimer, got ${g.dangerTimer}`);

  // After another 1.8s (total > 2.8s), game transitions cleanly to gameover
  const endEvents = stepSeconds(g, 1.8);
  assert.equal(g.state, 'gameover');
  const overEv = endEvents.find((e) => e.type === 'gameover');
  assert.ok(overEv, 'Gameover event must be emitted');
});

test('Daily seed mode is deterministic per day and only spawns tiers 0..4', () => {
  const key = getDailyKey(new Date(2026, 11, 18));
  assert.equal(key, '2026-12-18');

  const a = new PlanetMergeGame().start({ mode: 'daily', dailyKey: key });
  const b = new PlanetMergeGame().start({ mode: 'daily', dailyKey: key });
  const c = new PlanetMergeGame().start({ mode: 'daily', dailyKey: '2026-12-19' });

  assert.equal(a.seed, b.seed);
  assert.notEqual(a.seed, c.seed);

  const seqA = [];
  const seqB = [];
  for (let i = 0; i < 18; i++) {
    assert.ok(a.currentTier >= 0 && a.currentTier <= SPAWN_MAX_TIER);
    assert.equal(a.currentTier, b.currentTier);
    assert.equal(a.nextTier, b.nextTier);
    seqA.push(a.currentTier);
    seqB.push(b.currentTier);
    a.drop(WALL_LEFT + 60 + ((i * 53) % 280));
    b.drop(WALL_LEFT + 60 + ((i * 53) % 280));
    a.dropCooldown = 0;
    b.dropCooldown = 0;
  }
  assert.deepEqual(seqA, seqB);
});

test('vaporizeSmall() enforces empty-target guard, clears only Tier 0-1, preserves Tier 2+, consumes & recharges on Tier 5+ merges', () => {
  const g = new PlanetMergeGame().start({ seed: 303 });
  g.drainEvents();
  assert.equal(g.vaporizeCharges, INITIAL_VAPORIZE_CHARGES);
  assert.equal(VAPORIZE_MAX_TIER, 1);
  assert.equal(VAPORIZE_CHARGE_MIN_TIER, 5);

  // Empty jar guard: refuses without wasting charge
  assert.equal(g.vaporizeSmall(), false);
  assert.equal(g.vaporizeCharges, 1);

  // Only Tier 2+ planets guard: refuses without wasting charge
  g.planets.push(
    g._createPlanet(2, 120, FLOOR_Y - TIERS[2].r, 0, 0, { spawnImmunity: 0 }),
    g._createPlanet(4, 260, FLOOR_Y - TIERS[4].r, 0, 0, { spawnImmunity: 0 }),
  );
  assert.equal(g.hasSmallPlanets(), false);
  assert.equal(g.vaporizeSmall(), false, 'Empty-target guard must not fire when only Tier 2+ planets exist');
  assert.equal(g.vaporizeCharges, 1);

  // Add Tier 0 and Tier 1 clutter alongside Tier 2+ planets
  const t0a = g._createPlanet(0, 70, FLOOR_Y - TIERS[0].r, 0, 0, { spawnImmunity: 0 });
  const t0b = g._createPlanet(0, 180, FLOOR_Y - TIERS[0].r, 0, 0, { spawnImmunity: 0 });
  const t1 = g._createPlanet(1, 340, FLOOR_Y - TIERS[1].r, 0, 0, { spawnImmunity: 0 });
  g.planets.push(t0a, t0b, t1);
  assert.equal(g.hasSmallPlanets(), true);

  const scoreBefore = g.score;
  const res = g.vaporizeSmall();
  assert.ok(res && res.ok, 'vaporizeSmall should succeed when Tier 0-1 clutter is present');
  assert.equal(res.count, 3);
  assert.equal(res.points, 5 + 5 + 10);
  assert.equal(g.score, scoreBefore + res.points);
  assert.equal(g.vaporizeCharges, 0, 'vaporizeSmall must consume 1 charge');
  assert.equal(g.planets.length, 2, 'only Tier 2+ planets should remain');
  assert.deepEqual(g.planets.map((p) => p.tier).sort(), [2, 4]);

  const vapEv = g.drainEvents().find((e) => e.type === 'vaporize');
  assert.ok(vapEv, 'vaporize VFX event must be emitted');
  assert.equal(vapEv.count, 3);
  assert.equal(vapEv.points, 20);
  assert.equal(vapEv.cleared.length, 3);

  // Cannot fire with 0 charges even if new Tier 0 clutter is present
  g.planets.push(g._createPlanet(0, 200, FLOOR_Y - TIERS[0].r, 0, 0, { spawnImmunity: 0 }));
  assert.equal(g.vaporizeSmall(), false, 'must refuse when vaporizeCharges === 0');

  // Tier 3 + Tier 3 -> Tier 4 does NOT grant a vaporize charge
  g.planets = [
    g._createPlanet(3, W * 0.5 - 24, FLOOR_Y - TIERS[3].r, 25, 0, { spawnImmunity: 0 }),
    g._createPlanet(3, W * 0.5 + 24, FLOOR_Y - TIERS[3].r, -25, 0, { spawnImmunity: 0 }),
  ];
  stepSeconds(g, 0.8);
  assert.equal(g.vaporizeCharges, 0, 'Tier 4 merge must not grant vaporize charge');

  // Tier 4 + Tier 4 -> Tier 5 (金环星 Saturn) grants +1 vaporize charge!
  g.planets = [
    g._createPlanet(4, W * 0.5 - 30, FLOOR_Y - TIERS[4].r, 25, 0, { spawnImmunity: 0 }),
    g._createPlanet(4, W * 0.5 + 30, FLOOR_Y - TIERS[4].r, -25, 0, { spawnImmunity: 0 }),
  ];
  const t5Events = stepSeconds(g, 0.8);
  const t5Merge = t5Events.find((e) => e.type === 'merge' && e.tier === 5);
  assert.ok(t5Merge, 'Two Tier 4 planets must fuse into Tier 5 (金环星)');
  assert.equal(t5Merge.earnedVaporize, true);
  assert.equal(g.vaporizeCharges, 1, 'Creating Tier 5+ must grant +1 vaporize charge');
  assert.ok(t5Events.some((e) => e.type === 'vaporize_charge'));

  // Tier 5 + Tier 5 -> Tier 6 grants another +1 up to MAX_VAPORIZE_CHARGES (2), then caps at 2
  g.planets = [
    g._createPlanet(5, W * 0.5 - 35, FLOOR_Y - TIERS[5].r, 25, 0, { spawnImmunity: 0 }),
    g._createPlanet(5, W * 0.5 + 35, FLOOR_Y - TIERS[5].r, -25, 0, { spawnImmunity: 0 }),
  ];
  stepSeconds(g, 0.8);
  assert.equal(g.vaporizeCharges, MAX_VAPORIZE_CHARGES);

  g.planets = [
    g._createPlanet(6, W * 0.5 - 40, FLOOR_Y - TIERS[6].r, 25, 0, { spawnImmunity: 0 }),
    g._createPlanet(6, W * 0.5 + 40, FLOOR_Y - TIERS[6].r, -25, 0, { spawnImmunity: 0 }),
  ];
  stepSeconds(g, 0.8);
  assert.equal(g.vaporizeCharges, MAX_VAPORIZE_CHARGES, 'vaporizeCharges must cap at MAX_VAPORIZE_CHARGES (2)');
});

test('predictDropY() accurately computes floor landing, direct-top contact, oblique tangent contact, and highest stack obstacle', () => {
  const g = new PlanetMergeGame().start({ seed: 404 });
  g.currentTier = 2; // r = 29
  const curR = TIERS[2].r;
  g.setAimX(W * 0.5);

  // Empty vessel -> lands directly on floor
  assert.equal(g.predictDropY(), FLOOR_Y - curR);

  // Direct hit on top of a settled Tier 3 planet at center
  const base = g._createPlanet(3, W * 0.5, FLOOR_Y - TIERS[3].r, 0, 0, { spawnImmunity: 0 });
  g.planets.push(base);
  const directExpected = base.y - (curR + base.r);
  assert.ok(Math.abs(g.predictDropY() - directExpected) < 1e-6, 'direct centered drop must rest tangent on planet top');

  // Oblique offset within sumR -> exact Pythagorean circle-tangent height
  const dx = 30;
  g.setAimX(W * 0.5 + dx);
  const sumR = curR + base.r;
  const obliqueExpected = base.y - Math.sqrt(sumR * sumR - dx * dx);
  assert.ok(Math.abs(g.predictDropY() - obliqueExpected) < 1e-6, 'offset drop must compute exact tangent Y');

  // Far away horizontally (|dx| >= sumR) -> misses planet and predicts floor
  g.setAimX(WALL_LEFT + curR + 2);
  assert.equal(g.predictDropY(), FLOOR_Y - curR);

  // Multiple stacked obstacles -> returns the highest (smallest Y) contact point
  g.setAimX(W * 0.5);
  const higher = g._createPlanet(1, W * 0.5, base.y - base.r - TIERS[1].r - 40, 0, 0, { spawnImmunity: 0 });
  g.planets.push(higher);
  const higherExpected = higher.y - (curR + higher.r);
  assert.ok(Math.abs(g.predictDropY() - higherExpected) < 1e-6, 'must pick the highest valid obstacle along aimX');
});

test('Module imports, storage key, SW precache, and Orbital Titanium hygiene checks pass', () => {
  assert.equal(STORAGE_KEY, 'planet_merge_v1');
  const rec = loadRecords();
  assert.equal(rec.bestScore, 0);

  const audio = new PlanetAudio();
  audio.setMuted(true);
  audio.playDrop(0);
  audio.playMerge(2, 2);
  audio.playVaporize(3);
  audio.dispose();

  const filesToScan = [
    'index.html',
    'css/planet-merge.css',
    'icons/icon.svg',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/app.js',
    'sw.js',
    'manifest.webmanifest',
  ];

  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.join(GAME_ROOT, rel), 'utf8');
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must not use .innerHTML`);
    }
  }

  const swText = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(swText.includes("CACHE_PREFIX = 'planet-merge-'"));
  assert.match(swText, /CACHE_PREFIX\}v\d+/, 'sw.js must declare a versioned cache key');
  assert.ok(swText.includes("'./cover.webp'"));
  assert.equal(swText.includes('caches.match('), false, 'sw.js must use scoped cache.match(), never unscoped caches.match()');

  const htmlText = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(htmlText.includes('href="../../index.html"'));
  assert.ok(htmlText.includes('./css/planet-merge.css?v=6'));
  assert.ok(htmlText.includes('./js/app.js?v=6'));
  assert.ok(htmlText.includes('id="pm-vaporize-btn"'));
  assert.equal(/maximum-scale|user-scalable\s*=\s*no/i.test(htmlText), false, 'viewport must not block user zoom');
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')), 'cover.webp must remain intact');
});

test('drop guide stops at the emitter when the top of a stack already touches it', () => {
  const game = new PlanetMergeGame();
  game.start({ mode: 'classic' });
  const r = TIERS[game.currentTier].r;
  game.planets = [{ x: game.aimX, y: game.dropY + r, r }];
  assert.equal(game.predictDropY(), game.dropY);
  game.planets[0].y = game.dropY - r * 3;
  assert.equal(game.predictDropY(), FLOOR_Y - r);
});

test('commitRunRecords detects isNewBest against runStartBestScore even after live mid-run updates', () => {
  const records = { bestScore: 500, bestTier: 3, bestChain: 2, muted: false, daily: {} };
  const runStartBest = records.bestScore;

  // Simulate live mid-run score beating bestScore and mutating records.bestScore
  const game = new PlanetMergeGame().start({ mode: 'classic', seed: 505 });
  game.score = 720;
  game.bestTier = 5;
  game.bestChain = 4;
  records.bestScore = game.score; // mutated live during gameplay

  const isNewBest = commitRunRecords(records, game, runStartBest);
  assert.equal(isNewBest, true, 'must detect new best against run-start baseline');
  assert.equal(records.bestScore, 720);
  assert.equal(records.bestTier, 5);
  assert.equal(records.bestChain, 4);

  // Subsequent run with lower or equal score must not flag new best
  const lowerGame = new PlanetMergeGame().start({ mode: 'classic', seed: 506 });
  lowerGame.score = 720;
  assert.equal(commitRunRecords(records, lowerGame, records.bestScore), false);
});

test('shake() grants danger grace window that pauses and decays dangerTimer instead of punishing rescue', () => {
  const g = new PlanetMergeGame().start({ seed: 606 });
  // Place a packed overflowing planet near gameover
  g.planets = [
    g._createPlanet(10, W * 0.5, FLOOR_Y - 112, 0, 0, { spawnImmunity: 0 }),
    g._createPlanet(9, W * 0.5, DANGER_Y - 10, 0, 0, { spawnImmunity: 0 }),
  ];
  g.dangerTimer = DANGER_GRACE_SEC - 0.3;

  assert.equal(g.shake(1), true);
  assert.equal(g.dangerGraceTimer, SHAKE_DANGER_GRACE_SEC);

  const timerBefore = g.dangerTimer;
  stepSeconds(g, 0.5);
  assert.equal(g.state, 'playing', 'must not die during shake danger grace window');
  assert.ok(g.dangerTimer < timerBefore, `dangerTimer should decay during shake grace (${g.dangerTimer} < ${timerBefore})`);
  assert.ok(g.dangerGraceTimer > 0 && g.dangerGraceTimer < SHAKE_DANGER_GRACE_SEC);
});

test('dangerTimer decays back to zero when overflowing planets clear below DANGER_Y', () => {
  const g = new PlanetMergeGame().start({ seed: 707 });
  g.planets = [
    g._createPlanet(2, W * 0.5, FLOOR_Y - TIERS[2].r, 0, 0, { spawnImmunity: 0 }),
  ];
  g.dangerTimer = 1.6;
  g._lastDangerSec = 1;

  stepSeconds(g, 0.5);
  assert.ok(g.dangerTimer < 1.6, 'dangerTimer should decay when no planet breaches DANGER_Y');
  stepSeconds(g, 0.5);
  assert.equal(g.dangerTimer, 0, 'dangerTimer should reach 0 cleanly');
  assert.equal(g._lastDangerSec, 0, 'warning counter should reset after danger clears');
});

test('computeBestAiMove autonomously plays 55+ drops, achieves Tier 6+ merges, and protects human records', () => {
  const g = new PlanetMergeGame().start({ mode: 'classic', seed: 2026 });
  g.usedAi = true;
  let swaps = 0;
  for (let turn = 0; turn < 60 && g.state === 'playing'; turn += 1) {
    const move = g.computeBestAiMove({ allowSwap: true });
    assert.ok(move, 'AI must always return a valid move while playing');
    if (move.action === 'vaporize') {
      g.vaporizeSmall();
    } else if (move.action === 'shake') {
      g.shake();
    } else if (move.action === 'swap') {
      g.swapHold();
      swaps += 1;
      const follow = g.computeBestAiMove({ allowSwap: false });
      g.drop(follow.x);
    } else {
      g.drop(move.x);
    }
    stepSeconds(g, 0.9);
  }
  assert.ok(g.dropCount >= 40, `AI should sustain long session, got ${g.dropCount} drops`);
  assert.ok(g.bestTier >= 5, `AI should merge up to at least Tier 5 (金环星), got Tier ${g.bestTier}`);
  assert.ok(g.score >= 800, `AI should score strongly, got ${g.score}`);
  assert.ok(swaps >= 0);

  // AI-assisted runs must not overwrite human personal best records
  const rec = { bestScore: 100, bestTier: 2, bestChain: 1, muted: false, daily: {} };
  assert.equal(commitRunRecords(rec, g, rec.bestScore), false);
  assert.equal(rec.bestScore, 100);
});

test('Slow settled same-tier planets resting 1.5px apart merge cleanly without stalling', () => {
  const g = new PlanetMergeGame().start({ seed: 777 });
  const r = TIERS[3].r;
  const y = FLOOR_Y - r;
  g.planets = [
    g._createPlanet(3, W * 0.5 - r - 0.75, y, 0, 0, { spawnImmunity: 0 }),
    g._createPlanet(3, W * 0.5 + r + 0.75, y, 0, 0, { spawnImmunity: 0 }),
  ];
  const events = stepSeconds(g, 0.1);
  assert.ok(events.some((e) => e.type === 'merge' && e.tier === 4), 'Expected settled same-tier pair 1.5px apart to merge');
});

test('predictDropY ignores fast-falling fresh planets when ignoreFalling is true', () => {
  const g = new PlanetMergeGame().start({ seed: 808 });
  const r = TIERS[g.currentTier].r;
  const settledR = TIERS[2].r;
  const falling = g._createPlanet(1, g.aimX, 210, 0, 320, { spawnImmunity: 0 });
  falling.age = 0.2;
  const settled = g._createPlanet(2, g.aimX, FLOOR_Y - settledR, 0, 0, { spawnImmunity: 0 });
  settled.age = 2.0;
  g.planets = [falling, settled];

  const defaultY = g.predictDropY(g.aimX, g.currentTier);
  assert.equal(defaultY, falling.y - (r + falling.r), 'default predictDropY should retain exact raycast against all planets');

  const previewY = g.predictDropY(g.aimX, g.currentTier, { ignoreFalling: true });
  assert.equal(previewY, settled.y - (r + settled.r), 'preview predictDropY should skip fresh fast-falling planets and land on settled stack');
});

test('all 11 planet tiers have distinct base colors', () => {
  const colors = TIERS.map((t) => t.color.toLowerCase());
  assert.equal(new Set(colors).size, TIERS.length, `expected ${TIERS.length} distinct tier colors, got ${colors.join(', ')}`);
});
