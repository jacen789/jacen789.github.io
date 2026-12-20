import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZE, analyzeMove, chooseMove, winningLine, puzzle } from '../js/engine.js';

test('five stones never join across the row boundary and overlines win', () => {
  const board = Array(SIZE ** 2).fill(0);
  board.fill(1, 10, 16);
  assert.deepEqual(winningLine(board, 12), []);
  board.fill(1, 13, 19);
  assert.equal(winningLine(board, 16).length, 6);
});

test('either opponent takes a win before blocking and preserves the input', () => {
  const board = Array(SIZE ** 2).fill(0);
  board.fill(1, 0, 4);
  assert.equal(chooseMove(board, 2), 4);
  board.fill(2, 13, 17);
  const before = board.slice();
  for (const hard of [true, false]) assert.equal(chooseMove(board, 2, hard), 17);
  assert.deepEqual(board, before);
});

test('all twelve training puzzles have a winning route against the stronger opponent', () => {
  for (let level = 1; level <= 12; level++) {
    const { board, solution, turns } = puzzle(level);
    assert.ok(board.every((_, i) => !winningLine(board, i).length));
    assert.equal(board[solution], 0);
    board[solution] = 1;
    if (turns === 1) assert.equal(winningLine(board, solution).length, 5);
    else {
      assert.equal(winningLine(board, solution).length, 0);
      const reply = chooseMove(board, 2);
      board[reply] = 2;
      assert.equal(winningLine(board, reply).length, 0);
      const finish = chooseMove(board, 1);
      board[finish] = 1;
      assert.ok(winningLine(board, finish).length >= 5);
    }
  }
});

test('review identifies a forced block and both real finishing points without changing the position', () => {
  const board = Array(SIZE ** 2).fill(0);
  board.fill(2, 0, 4);
  assert.equal(analyzeMove(board, 4, 1).type, 'block');
  for (let level = 5; level <= 12; level++) {
    const { board, solution } = puzzle(level);
    const move = analyzeMove(board, solution, 1);
    assert.equal(move.type, 'fork');
    assert.equal(board[solution], 0);
    board[solution] = 1;
    for (const point of move.points) {
      board[point] = 1;
      assert.ok(winningLine(board, point).length >= 5);
      board[point] = 0;
    }
  }
});
