import test from 'node:test';
import assert from 'node:assert/strict';
import { rotate, openEnds, powered, turn, generate, solution } from '../js/engine.js';

test('power needs reciprocal contacts and never crosses rows', () => {
  assert.equal(rotate(8), 1);
  const live = powered({ tiles: [2, 10, 8, 1], size: 2, source: 0 });
  assert.deepEqual([...live], [0, 1]);
});

test('all campaign stages and daily seeds are solvable even after arbitrary rotations', () => {
  for (let level = 1; level <= 24; level++) {
    for (const seed of [level * 1357, 20260301, 20261231, 0]) {
      const game = generate(4 + Math.floor((level - 1) / 8), seed, level);
      assert.ok(powered(game).size < game.tiles.length);
      assert.deepEqual(generate(game.size, seed, level).tiles, game.tiles);
      assert.equal(solution(game).length, game.target);
      for (const i of game.locked) assert.equal(turn(game, i), false);
      if (level > 8) assert.ok(game.gears.size);
      for (let i = 0; i < game.tiles.length; i += 2) turn(game, i);
      for (const move of solution(game)) turn(game, move);
      assert.deepEqual(game.tiles, game.goal);
      assert.equal(powered(game).size, game.tiles.length);
    }
  }
});

test('four gear turns restore both cells', () => {
  const game = generate(6, 17, 24);
  const [gear] = game.gears;
  const initial = game.tiles.slice();
  turn(game, gear);
  assert.equal(game.tiles[gear + 1], rotate(initial[gear + 1]));
  for (let i = 0; i < 3; i++) turn(game, gear);
  assert.deepEqual(game.tiles, initial);
});

test('open ends flag boundaries and missing reciprocal wires, inert junctions cost no moves', () => {
  const game = { tiles: [15, 8, 4, 2], size: 2, locked: new Set(), gears: new Set() };
  assert.equal(openEnds(game, 0), 13);
  assert.equal(openEnds(game, 1), 0);
  assert.equal(openEnds(game, 2), 4);
  assert.equal(turn(game, 0), false);
});
