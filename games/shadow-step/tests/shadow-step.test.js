import test from 'node:test';
import assert from 'node:assert/strict';

import {
  VAULTS, ShadowStepGame, generateDailyVault, solveVault, hasLineOfSight, isPlayerSpottedBy,
  forecastTileSafety, computeTacticalHint,
} from '../js/engine.js';
import { createDefaultRecords, recordClear, playEventsAudio } from '../js/app.js';

test('shadow-step: all 12 handcrafted vaults are guaranteed solvable via BFS', () => {
  assert.equal(VAULTS.length, 12);
  for (const vault of VAULTS) {
    const plan = solveVault(vault, 32);
    assert.ok(plan && plan.length > 0, `Vault ${vault.id} (${vault.name}) must be solvable`);
  }
});

test('shadow-step: walls block raycast LOS, shadow alcoves cloak at range > 1, and decoy lures guards for 2 full turns', () => {
  const grid = [
    ['#', '#', '#', '#', '#', '#'],
    ['#', '.', '#', '.', '~', '#'],
    ['#', '.', '.', '.', '.', '#'],
    ['#', '#', '#', '#', '#', '#'],
  ];
  assert.equal(hasLineOfSight(grid, 1, 1, 3, 1), false, 'wall at (2,1) must block LOS');
  assert.equal(hasLineOfSight(grid, 1, 2, 4, 2), true, 'open corridor must allow LOS');

  const guard = { kind: 'guard', x: 1, y: 2, angle: 0 };
  assert.equal(isPlayerSpottedBy(grid, guard, 3, 2), true, 'open player inside cone should be spotted');
  assert.equal(isPlayerSpottedBy(grid, { kind: 'guard', x: 2, y: 1, angle: 0 }, 4, 1), false, 'shadow alcove hides at distance 2');

  const game = new ShadowStepGame(VAULTS[2]); // Vault 3 has open floor at (3,1)
  const decoyRes = game.act({ type: 'decoy', x: 3, y: 1 });
  assert.equal(decoyRes.ok, true);
  assert.equal(game.state.decoyLeft, VAULTS[2].decoy - 1);
  assert.equal(game.state.decoy?.ttl, 2, 'decoy must retain full 2-turn duration after throw turn');
  game.act({ type: 'wait' });
  assert.equal(game.state.decoy?.ttl, 1, 'decoy persists through first subsequent turn');
  assert.equal(game.undo(), true, 'undo must restore pre-action state');
  assert.equal(game.undo(), true);
  assert.equal(game.state.decoyLeft, VAULTS[2].decoy);
});

test('shadow-step: lasers block walking & decoys, dash vaults over lasers, terminal disables lasers, and caught->undo clears ghost status', () => {
  const miniVault = {
    id: 99,
    name: 'Test Lab',
    par: 6,
    dash: 1,
    decoy: 1,
    rows: [
      '#######',
      '#STLC.#',
      '#....E#',
      '#######',
    ],
    enemies: [],
  };
  const game = new ShadowStepGame(miniVault);
  assert.equal(game.canThrowDecoy(3, 1), false, 'cannot throw decoy onto active laser');
  assert.equal(game.canMoveTo(2, 1, false), true);
  game.act({ type: 'move', x: 2, y: 1, dash: false }); // Step on Terminal T -> disables lasers!
  assert.equal(game.state.lasersActive, false);
  assert.equal(game.canThrowDecoy(3, 1), true, 'can throw decoy on disabled laser');

  // Verify dash-over-laser while active
  const game2 = new ShadowStepGame({
    ...miniVault,
    rows: [
      '#######',
      '#S.L.C#',
      '#....E#',
      '#######',
    ],
    enemies: [],
  });
  game2.act({ type: 'move', x: 2, y: 1, dash: false });
  assert.equal(game2.canMoveTo(3, 1, false), false, 'active laser blocks normal walk');
  assert.equal(game2.canMoveTo(4, 1, true), true, 'dash vaults over active laser');

  // Verify caught -> undo recovers playing state but removes ghost bonus
  const game3 = new ShadowStepGame({
    id: 98,
    name: 'Alert Lab',
    par: 6,
    dash: 1,
    decoy: 0,
    rows: [
      '######',
      '#S..E#',
      '#..C.#',
      '######',
    ],
    enemies: [{ kind: 'guard', path: [[4, 1]], dir: 2 }],
  });
  const caughtRes = game3.act({ type: 'move', x: 2, y: 1, dash: false });
  assert.equal(caughtRes.ok, true);
  assert.equal(game3.state.phase, 'caught');
  assert.equal(game3.undo(), true);
  assert.equal(game3.state.phase, 'playing');
  assert.equal(game3.getResult().ghost, false, 'alarm triggered earlier in attempt removes ghost star even after undo');
});

test('shadow-step: forecastTileSafety predicts tile safety without mutating state, and computeTacticalHint returns optimal next step', () => {
  const game = new ShadowStepGame(VAULTS[0]);
  const turnsBefore = game.state.turns;
  const safety = forecastTileSafety(game, 2, 1, false);
  assert.equal(safety, 'safe');
  assert.equal(game.state.turns, turnsBefore, 'forecastTileSafety must not mutate game state');

  const snap = game.getSnapshot();
  assert.ok(Number.isFinite(snap.enemies[0].nextX), 'snapshot must include enemy next-turn intention');

  const hint = computeTacticalHint(game);
  assert.ok(hint && (hint.type === 'move' || hint.type === 'wait'));
  const applied = game.act(hint);
  assert.equal(applied.ok, true);
  assert.notEqual(game.state.phase, 'caught');
});

test('shadow-step: daily vault is deterministic, solvable, audio uses canonical Synth step seconds, and records update cleanly', () => {
  const v1 = generateDailyVault('2026-12-21');
  const v2 = generateDailyVault('2026-12-21');
  assert.deepEqual(v1.rows, v2.rows);
  assert.ok(solveVault(v1, 32), 'Daily vault must be solvable');

  const arpCalls = [];
  const fakeSynth = {
    tone: () => {},
    noise: () => {},
    arp: (_notes, opts) => arpCalls.push(opts),
  };
  playEventsAudio(fakeSynth, [{ type: 'decoy' }, { type: 'core' }, { type: 'terminal' }, { type: 'won' }]);
  assert.equal(arpCalls.length, 4);
  for (const opts of arpCalls) {
    assert.equal('stepMs' in opts, false);
    assert.ok(opts.step > 0 && opts.step < 0.2);
  }

  const rec = recordClear(createDefaultRecords(), { vaultId: 1, stars: 3, ghost: true, score: 1500 });
  assert.equal(rec.bestScore, 1500);
  assert.deepEqual(rec.clearedVaults, [1]);
  assert.deepEqual(rec.ghostVaults, [1]);
});
