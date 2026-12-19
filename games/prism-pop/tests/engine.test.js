import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, group, remove, settle, blast, suggest } from '../js/engine.js';

test('adjacency excludes diagonals and wraps, gravity closes empty columns', () => {
  const tiles = Array(64).fill(0);
  tiles[7] = tiles[8] = tiles[17] = tiles[10] = 3;
  assert.deepEqual(group(tiles, 8), [8]);
  assert.deepEqual(settle(tiles).slice(56), [3, 3, 3, 3, 0, 0, 0, 0]);
});

test('perpendicular lightning chains count shared cells once and clear bonuses once', () => {
  const tiles = Array(64).fill(0);
  tiles[0] = 11;
  tiles[1] = 12;
  tiles[9] = 2;
  assert.deepEqual(blast(tiles, [0]), [0, 1, 9]);
  const result = remove({ ...createGame(4), tiles }, [0]);
  assert.equal(result.score, 509);
  assert.equal(result.hammers, 1);
  assert.equal(tiles[0], 11);
});

test('campaign collection goals can be reached within each move limit without hammers', () => {
  for (let level = 1; level <= 18; level++) {
    let state = createGame(level * 7901, level);
    assert.ok(state.goal > 0);
    while (state.moves < state.limit && state.collected < state.goal) {
      const pick = suggest(state);
      assert.ok(pick.length > 1);
      state = remove(state, pick);
    }
    assert.ok(state.collected >= state.goal);
    assert.equal(state.hammers, 2);
  }
  assert.deepEqual(createGame(20260101), createGame(20260101));
});
