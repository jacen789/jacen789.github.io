import { randomStream } from '../../../shared/studio.js';

const edges = [1, 2, 4, 8];
const opposite = [4, 8, 1, 2];
export function rotate(mask) {
  return (mask << 1 & 15) | (mask >> 3);
}

function neighbors(cell, size) {
  return [cell - size, (cell + 1) % size ? cell + 1 : -1, cell + size, cell % size ? cell - 1 : -1];
}

export function openEnds({ tiles, size }, cell) {
  return neighbors(cell, size).reduce((mask, neighbor, k) =>
    mask | ((tiles[neighbor] & opposite[k]) ? 0 : tiles[cell] & edges[k]), 0);
}

export function powered({ tiles, size, source }) {
  const live = new Set([source]);
  for (const i of live) {
    neighbors(i, size).forEach((j, k) => {
      if ((tiles[i] & edges[k]) && (tiles[j] & opposite[k])) live.add(j);
    });
  }
  return live;
}

export function turn(game, i) {
  if (!game.tiles[i] || game.locked.has(i) || game.tiles[i] === 15) return false;
  game.tiles[i] = rotate(game.tiles[i]);
  if (game.gears.has(i)) game.tiles[i + 1] = rotate(game.tiles[i + 1]);
  return true;
}

// Gears only drive the cell to their right. Solving left to right means
// a corrected cell will never be disturbed by a later calibration.
export function solution(game) {
  const copy = { ...game, tiles: game.tiles.slice() };
  const moves = [];
  for (let i = 0; i < copy.tiles.length; i++) {
    for (let j = 0; j < 3 && copy.tiles[i] !== game.goal[i]; j++) {
      turn(copy, i);
      moves.push(i);
    }
  }
  return moves;
}

export function generate(size, seed, level) {
  const random = randomStream(seed);
  const source = Math.floor(size / 2) * (size + 1);
  const goal = Array(size * size).fill(0);
  const seen = new Set([source]);
  const frontier = [source];
  while (frontier.length) {
    const slot = Math.floor(random() * frontier.length);
    const i = frontier[slot];
    const choices = neighbors(i, size);
    const valid = choices.filter(j => j >= 0 && j < goal.length && !seen.has(j));
    if (!valid.length) {
      frontier.splice(slot, 1);
      continue;
    }
    const j = valid[Math.floor(random() * valid.length)];
    const edge = choices.indexOf(j);
    goal[i] |= edges[edge];
    goal[j] |= opposite[edge];
    seen.add(j);
    frontier.push(j);
  }
  const locked = new Set();
  const gears = new Set();
  const game = { size, source, goal, locked, gears, tiles: goal.slice() };
  goal.forEach((mask, i) => {
    if (gears.has(i - 1)) return;
    if (level > 4 && (i === source || random() < 0.1)) locked.add(i);
    else if (level > 8 && (i + 1) % size && mask !== 15 && (random() < level / 65 || !gears.size)) gears.add(i);
  });
  do {
    goal.forEach((_, i) => {
      const turns = Math.floor(random() * 4);
      for (let j = 0; j < turns; j++) turn(game, i);
    });
  } while (powered(game).size === goal.length);
  game.target = solution(game).length;
  return game;
}
