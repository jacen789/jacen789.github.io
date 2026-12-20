export const SIZE = 13;
const directions = [[1, 0], [0, 1], [1, 1], [1, -1]];

function ray(board, cell, side, dx, dy) {
  const line = [];
  let x = cell % SIZE + dx;
  let y = Math.floor(cell / SIZE) + dy;
  while (x >= 0 && x < SIZE && y >= 0 && y < SIZE) {
    const p = y * SIZE + x;
    if (board[p] !== side) return { line, open: !board[p] };
    line.push(p);
    x += dx;
    y += dy;
  }
  return { line, open: false };
}

function pattern(board, cell, side, [dx, dy]) {
  const a = ray(board, cell, side, dx, dy);
  const b = ray(board, cell, side, -dx, -dy);
  return { cells: [...a.line.reverse(), cell, ...b.line], ends: +a.open + +b.open };
}

export function winningLine(board, cell) {
  if (!board[cell]) return [];
  for (const dir of directions) {
    const { cells } = pattern(board, cell, board[cell], dir);
    if (cells.length >= 5) return cells;
  }
  return [];
}

function potential(board, cell, side) {
  let score = 0;
  for (const dir of directions) {
    const { cells, ends } = pattern(board, cell, side, dir);
    if (cells.length >= 5) return 100000;
    if (ends) score += (ends === 2 ? [0, 2, 24, 320, 8000] : [0, 1, 4, 45, 980])[cells.length];
  }
  return score;
}

function candidates(board, side) {
  const options = [];
  board.forEach((stone, cell) => {
    if (stone) return;
    const attack = potential(board, cell, side);
    const defense = potential(board, cell, 3 - side);
    const center = Math.abs(cell % SIZE - 6) + Math.abs(Math.floor(cell / SIZE) - 6);
    options.push({ cell, attack, defense, score: attack + defense * 0.87 - center });
  });
  return options.sort((a, b) => b.score - a.score);
}

// In competitive mode re-rank the best moves by the strongest opposing reply.
export function chooseMove(board, side, hard = true) {
  const choices = candidates(board, side);
  if (!choices.length) return -1;
  const urgent = choices.find(o => o.attack === 100000) ?? choices.find(o => o.defense === 100000);
  if (urgent || !hard) return (urgent ?? choices[0]).cell;
  let best = -Infinity;
  let move = choices[0].cell;
  for (const option of choices.slice(0, 8)) {
    board[option.cell] = side;
    const replies = candidates(board, 3 - side);
    board[option.cell] = 0;
    const fork = replies.filter(o => o.defense === 100000).length >= 2;
    const value = option.score - (replies[0]?.attack || 0) * 1.2 + (fork ? 16000 : 0);
    if (value > best) {
      best = value;
      move = option.cell;
    }
  }
  return move;
}

// Coordinates are relative to the crossing of the threats. Later puzzles
// require a fork because each line has one end blocked.
export function puzzle(level) {
  const board = Array(SIZE ** 2).fill(0);
  const [dx, dy] = directions[(level - 1) % 4];
  const origin = 84 + ((level * 7) % 5 - 2) + SIZE * (level % 5 - 2);
  const u = dx + dy * SIZE;
  const v = -dy + dx * SIZE;
  const offsets = [[-2, -1, 1, 2], [-2, -1, 1], [-3, -2, -1]][Math.floor((level - 1) / 4)];
  for (const d of offsets) board[origin + d * u] = 1;
  if (level > 8) {
    for (const d of [-2, -1, 1]) board[origin + d * v] = 1;
    board[origin - 4 * u] = board[origin - 3 * v] = 2;
  }
  for (const [a, b] of [[1, 2], [-1, 2], [2, -1], [-1, -1]]) {
    board[origin + a * u + b * v] = 2;
  }
  return { board, solution: origin, turns: level <= 4 ? 1 : 2 };
}

// Explain the actual lines at this intersection. Count distinct finishing
// points, including gaps, so that a double threat is visible in the replay.
export function analyzeMove(board, cell, side) {
  if (cell < 0 || cell >= board.length || board[cell]) return null;
  const trial = board.slice();
  for (const color of [side, 3 - side]) {
    trial[cell] = color;
    const line = winningLine(trial, cell);
    if (line.length) return { cells: line, points: [], type: color === side ? 'win' : 'block' };
  }
  trial[cell] = side;
  const cells = new Set([cell]);
  const points = [];
  for (let i = 0; i < trial.length; i++) {
    if (trial[i]) continue;
    trial[i] = side;
    const line = winningLine(trial, i);
    trial[i] = 0;
    if (!line.includes(cell)) continue;
    points.push(i);
    for (const stone of line) if (stone !== i) cells.add(stone);
  }
  if (points.length) return { cells: [...cells], points, type: points.length > 1 ? 'fork' : 'force' };
  const lines = directions.map(dir => pattern(trial, cell, side, dir)).filter(line => line.ends);
  const best = lines.sort((a, b) => b.cells.length - a.cells.length || b.ends - a.ends)[0];
  return { cells: best?.cells || [cell], points, type: best?.cells.length >= 2 ? 'connect' : 'open' };
}
