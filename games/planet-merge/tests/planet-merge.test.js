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
  PlanetMergeGame,
  SPAWN_MAX_TIER,
  TIERS,
  W,
  WALL_LEFT,
  WALL_RIGHT,
  getDailyKey,
} from '../js/engine.js';
import { PlanetAudio } from '../js/audio.js';
import { STORAGE_KEY, loadRecords } from '../js/app.js';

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

test('Module imports, storage key, SW precache, and Orbital Titanium hygiene checks pass', () => {
  assert.equal(STORAGE_KEY, 'planet_merge_v1');
  const rec = loadRecords();
  assert.equal(rec.bestScore, 0);

  const audio = new PlanetAudio();
  audio.setMuted(true);
  audio.playDrop(0);
  audio.playMerge(2, 2);
  audio.dispose();

  const bannedPurple = ['#667eea', '#764ba2', '#a855f7', '#c084fc', '#e879f9', '#818cf8', '#7c3aed', '#6366f1'];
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
    const lower = content.toLowerCase();
    for (const hex of bannedPurple) {
      assert.equal(lower.includes(hex), false, `${rel} must not contain banned purple hex ${hex}`);
    }
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must not use .innerHTML`);
    }
  }

  const swText = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(swText.includes("CACHE_PREFIX = 'planet-merge-'"));
  assert.ok(swText.includes("'./cover.webp'"));
  assert.equal(swText.includes('caches.match('), false, 'sw.js must use scoped cache.match(), never unscoped caches.match()');

  const htmlText = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(htmlText.includes('href="../../index.html"'));
  assert.equal(/maximum-scale|user-scalable\s*=\s*no/i.test(htmlText), false, 'viewport must not block user zoom');
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')), 'cover.webp must remain intact');
});
