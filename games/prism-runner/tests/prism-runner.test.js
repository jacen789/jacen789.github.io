import test from 'node:test';
import assert from 'node:assert/strict';

import { PrismRunnerGame, SECTORS, PLAYER_X } from '../js/engine.js';
import { createDefaultRecords, recordRun } from '../js/app.js';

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
