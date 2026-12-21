import test from 'node:test';
import assert from 'node:assert/strict';

import { PrismRunnerGame, SECTORS, PLAYER_X, PX_PER_METER } from '../js/engine.js';
import { createDefaultRecords, loadRecords, saveRecords, recordRun } from '../js/app.js';

test('prism-runner: gravity flip reaches opposite rail smoothly and deterministic daily tracks match', () => {
  const g1 = new PrismRunnerGame('titanium', { daily: true, dateKey: '2026-12-21' });
  const g2 = new PrismRunnerGame('titanium', { daily: true, dateKey: '2026-12-21' });
  assert.deepEqual(
    g1.entities.map((e) => [e.kind, e.x, e.lane]),
    g2.entities.map((e) => [e.kind, e.x, e.lane]),
    'daily track must be deterministic',
  );

  assert.equal(g1.gravDir, 1);
  assert.equal(g1.requestFlip(), true);
  assert.equal(g1.gravDir, -1);
  g1.entities = []; // clear obstacles to verify rail transit
  for (let i = 0; i < 30; i += 1) g1.step(0.016);
  assert.equal(g1.grounded, true);
  assert.equal(g1.py, 16, 'runner must land cleanly on ceiling rail');
});

test('prism-runner: phase dash shatters prism glass, increments combo, and refunds dash cooldown', () => {
  const game = new PrismRunnerGame(SECTORS[0].id);
  game.entities = [{ id: 99, kind: 'glass', lane: 'full', x: game.distancePx + PLAYER_X + 18, w: 26, h: game.corridorH, shattered: false }];
  assert.equal(game.requestDash(), true);
  assert.ok(game.dashCd > 0);
  const events = game.step(0.03);
  assert.ok(events.some((e) => e.type === 'shatter'), 'dash must shatter prism glass');
  assert.equal(game.shattered, 1);
  assert.equal(game.combo, 2);
  assert.equal(game.dashCd, 0, 'shattering glass must refund dash cooldown immediately');

  const rec = recordRun(createDefaultRecords(), { sectorId: 'titanium', won: true, meters: 900, score: 4200, maxCombo: 5, shattered: 6 });
  assert.equal(rec.bestScore, 4200);
  assert.deepEqual(rec.clearedSectors, ['titanium']);
});

test('prism-runner: mid-air dash suspends vertical velocity and 3 shatters trigger Prism Overdrive magnetic pull', () => {
  const game = new PrismRunnerGame(SECTORS[0].id);
  game.entities = [];
  game.py = 120;
  game.vy = 400;
  game.grounded = false;
  assert.equal(game.requestDash(), true);
  assert.equal(game.vy, 0, 'mid-air dash must freeze vertical velocity');
  game.step(0.04);
  assert.equal(game.py, 120, 'altitude must remain suspended while dashing');

  // Shatter 3 prism glass barriers to activate Overdrive Fever
  game.dashTimer = 0.24;
  game.entities = [
    { id: 1, kind: 'glass', lane: 'full', x: game.distancePx + PLAYER_X + 12, w: 26, h: game.corridorH, shattered: false },
    { id: 2, kind: 'glass', lane: 'full', x: game.distancePx + PLAYER_X + 14, w: 26, h: game.corridorH, shattered: false },
    { id: 3, kind: 'glass', lane: 'full', x: game.distancePx + PLAYER_X + 16, w: 26, h: game.corridorH, shattered: false },
    { id: 4, kind: 'orb', x: game.distancePx + PLAYER_X + 110, y: 120, collected: false },
  ];
  const ev1 = game.step(0.03);
  assert.ok(ev1.some((e) => e.type === 'overdrive'), '3rd shatter must emit overdrive event');
  assert.ok(game.overdriveTimer > 4.5);
  assert.equal(game.overdriveCount, 1);

  const orb = game.entities.find((e) => e.id === 4);
  const distBefore = Math.hypot(orb.x - (game.distancePx + PLAYER_X), orb.y - game.py);
  game.step(0.04);
  const distAfter = orb.collected ? 0 : Math.hypot(orb.x - (game.distancePx + PLAYER_X), orb.y - game.py);
  assert.ok(distAfter < distBefore, 'Overdrive must magnetically pull nearby golden orbs');
});

test('prism-runner: handles crashes, grazes, finite-sector victory, buffered flip y, and corrupt record recovery', () => {
  // Non-dash collision crashes cleanly
  const crashGame = new PrismRunnerGame('titanium');
  crashGame.entities = [{ id: 1, kind: 'spike', lane: 'bottom', x: crashGame.distancePx + PLAYER_X + 8, w: 34, h: 52, grazed: false }];
  const crashEvents = crashGame.step(0.02);
  assert.equal(crashGame.phase, 'crashed');
  assert.ok(crashEvents.some((e) => e.type === 'crash'));

  // Dash through spike awards graze without crashing
  const grazeGame = new PrismRunnerGame('titanium');
  grazeGame.entities = [{ id: 2, kind: 'spike', lane: 'bottom', x: grazeGame.distancePx + PLAYER_X + 8, w: 34, h: 52, grazed: false }];
  grazeGame.requestDash();
  const grazeEvents = grazeGame.step(0.02);
  assert.equal(grazeGame.phase, 'running');
  assert.equal(grazeGame.grazes, 1);
  assert.ok(grazeEvents.some((e) => e.type === 'graze'));

  // Buffered flip fires on landing and emits valid y coordinate
  const bufGame = new PrismRunnerGame('titanium');
  bufGame.entities = [];
  bufGame.grounded = false;
  bufGame.py = bufGame.corridorH - 22;
  bufGame.vy = 200;
  assert.equal(bufGame.requestFlip(), false);
  const bufEvents = bufGame.step(0.04);
  const flipEv = bufEvents.find((e) => e.type === 'flip');
  assert.ok(flipEv && Number.isFinite(flipEv.y), 'Buffered flip must emit valid y coordinate');

  // Finite sector victory
  const winGame = new PrismRunnerGame('titanium');
  winGame.entities = [];
  winGame.distancePx = winGame.sector.targetMeters * PX_PER_METER - 4;
  const winEvents = winGame.step(0.03);
  assert.equal(winGame.phase, 'won');
  assert.ok(winEvents.some((e) => e.type === 'won'));

  // Record persistence & corruption fallback
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
  saveRecords({ ...createDefaultRecords(), bestScore: 7777 }, mockStorage);
  assert.equal(loadRecords(mockStorage).bestScore, 7777);
  mem.set('prism_runner_v1', '{corrupt');
  assert.equal(loadRecords(mockStorage).bestScore, 0);
});
