import { randomStream } from '../../../shared/studio.js';

export const SIZE = 8;
export const symbols = ['','●','◆','▲','✿','★'];
const charge = 10;
export const color = tile => tile % charge;
export const charged = tile => tile >= charge;

function neighbors(i) {
  return [i - SIZE, i + SIZE, i % SIZE ? i - 1 : -1, (i + 1) % SIZE ? i + 1 : -1];
}

export function group(tiles, i) {
  const result = new Set();
  if (tiles[i]) result.add(i);
  for (const p of result) {
    for (const q of neighbors(p)) {
      if (tiles[q] && color(tiles[q]) === color(tiles[i])) result.add(q);
    }
  }
  return [...result];
}

export function choices(tiles) {
  const seen = new Set();
  const groups = [];
  tiles.forEach((tile, i) => {
    if (!tile || seen.has(i)) return;
    const cells = group(tiles, i);
    cells.forEach(p => seen.add(p));
    if (cells.length > 1) groups.push(cells);
  });
  return groups;
}

export function blast(tiles, cells) {
  const hits = new Set(cells);
  for (const i of hits) {
    if (!charged(tiles[i])) continue;
    // Charged pieces alternate direction by symbol.
    const horizontal = color(tiles[i]) % 2 === 1;
    for (let k = 0; k < SIZE; k++) {
      const p = horizontal ? i - i % SIZE + k : i % SIZE + k * SIZE;
      if (tiles[p]) hits.add(p);
    }
  }
  return [...hits];
}

export function settle(tiles, origins) {
  const next = Array(tiles.length).fill(0);
  let column = 0;
  for (let x = 0; x < SIZE; x++) {
    let y = SIZE - 1;
    for (let i = x + SIZE * (SIZE - 1); i >= 0; i -= SIZE) {
      if (!tiles[i]) continue;
      const dest = y-- * SIZE + column;
      next[dest] = tiles[i];
      if (origins) origins[dest] = i;
    }
    if (y < SIZE - 1) column++;
  }
  return next;
}

// Use one resolution for both the preview and the actual drop.
export function projectMove(state, cells) {
  const tiles = state.tiles.slice();
  const hits = blast(tiles, cells);
  let collected = state.collected;
  for (const i of hits) {
    if (color(tiles[i]) === state.target) collected++;
    tiles[i] = 0;
  }
  if (cells.length >= 5) {
    const neighbor = hits.flatMap(neighbors).find(p => tiles[p] && !charged(tiles[p]));
    if (neighbor !== undefined) tiles[neighbor] += charge;
  }
  const origins = [];
  const next = {
    ...state, tiles: settle(tiles, origins), collected, moves: state.moves + 1,
    hammers: state.hammers - Number(cells.length === 1),
    score: state.score + hits.length ** 2 + (tiles.some(Boolean) ? 0 : 500)
  };
  return { next, hits, origins };
}

export function remove(state, cells) {
  return projectMove(state, cells).next;
}

export function suggest(state) {
  const options = choices(state.tiles);
  let best = -1;
  let pick = [];
  for (const cells of options) {
    const hits = blast(state.tiles, cells);
    const value = hits.length + 2 * hits.filter(i => color(state.tiles[i]) === state.target).length;
    if (value > best) {
      best = value;
      pick = cells;
    }
  }
  return pick;
}

// Derive the collection goal from an actual playthrough of this exact board.
export function createGame(seed, level = 0) {
  const random = randomStream(seed);
  const count = level ? 3 + Math.floor((level - 1) / 6) : 4;
  const target = level ? (level - 1) % count + 1 : 0;
  const limit = 7 + level % 6;
  const tiles = Array.from({ length: SIZE ** 2 }, () => Math.floor(random() * count) + 1);
  if (level > 4) tiles[Math.floor(random() * tiles.length)] += charge;
  if (level || !choices(tiles).length) tiles[56] = tiles[57] = target || 1;
  const state = { tiles, target, limit, moves: 0, collected: 0, hammers: 2, score: 0, goal: 0 };
  if (level) {
    let sim = state;
    for (let i = 0; i < limit - 2; i++) {
      const pick = suggest(sim);
      if (!pick.length) break;
      sim = remove(sim, pick);
    }
    state.goal = sim.collected;
  }
  return state;
}
