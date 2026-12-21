/**
 * 《暗影潜行 · SHADOW STEP》纯规则与射线视野引擎（100% Node 安全，零 DOM 依赖）
 */

import { createMulberry32, formatUtcDateKey } from '../../../shared/rng.js';

export const DIR_VECS = [
  { dx: 1, dy: 0 },  // 0: East
  { dx: 0, dy: 1 },  // 1: South
  { dx: -1, dy: 0 }, // 2: West
  { dx: 0, dy: -1 }, // 3: North
];

export const GUARD_VISION = { range: 3.85, halfFov: 0.56 };
export const CAM_VISION = { range: 4.35, halfFov: 0.44 };

export const VAULTS = [
  {
    id: 1, name: '初入暗廊', par: 16, dash: 2, decoy: 1,
    rows: [
      '###########',
      '#S..~.#..C#',
      '#.##..#.#.#',
      '#..~....~.#',
      '#.##..#.#.#',
      '#.....#..E#',
      '###########',
    ],
    enemies: [{ kind: 'guard', path: [[5, 3], [5, 2], [5, 3], [5, 4]], dir: 2 }],
  },
  {
    id: 2, name: '双哨回廊', par: 16, dash: 2, decoy: 2,
    rows: [
      '###########',
      '#S.~...~.C#',
      '#..##.##..#',
      '#.~.....~.#',
      '#..##.##..#',
      '#..~...~.E#',
      '###########',
    ],
    enemies: [
      { kind: 'guard', path: [[4, 1], [5, 1], [6, 1], [5, 1]], dir: 0 },
      { kind: 'guard', path: [[6, 5], [5, 5], [4, 5], [5, 5]], dir: 2 },
    ],
  },
  {
    id: 3, name: '声东击西', par: 18, dash: 2, decoy: 2,
    rows: [
      '###########',
      '#S..#....C#',
      '#.~.#.##..#',
      '#.....~...#',
      '#.##.#..~.#',
      '#....#...E#',
      '###########',
    ],
    enemies: [
      { kind: 'guard', path: [[7, 1]], dir: 2 },
      { kind: 'guard', path: [[6, 3], [7, 3], [8, 3], [7, 3]], dir: 0 },
    ],
  },
  {
    id: 4, name: '暗影瞬步', par: 13, dash: 3, decoy: 2,
    rows: [
      '###########',
      '#S.~..~..C#',
      '#.##.#.##.#',
      '#....~....#',
      '#.##.#.##.#',
      '#..~...~.E#',
      '###########',
    ],
    enemies: [
      { kind: 'cam', x: 5, y: 1, dirs: [1, 2, 1, 0] },
      { kind: 'guard', path: [[7, 3], [8, 3], [9, 3], [8, 3]], dir: 0 },
    ],
  },
  {
    id: 5, name: '激光断路', par: 18, dash: 2, decoy: 2,
    rows: [
      '###########',
      '#S..~..LC.#',
      '#.##..###.#',
      '#..~....~.#',
      '#.##..#.#.#',
      '#T.~..#..E#',
      '###########',
    ],
    enemies: [
      { kind: 'guard', path: [[4, 3], [5, 3], [6, 3], [5, 3]], dir: 0 },
      { kind: 'cam', x: 9, y: 3, dirs: [2, 1, 2, 3] },
    ],
  },
  {
    id: 6, name: '交叉探头', par: 20, dash: 2, decoy: 2,
    rows: [
      '###########',
      '#S.~...~.C#',
      '#.#.#.#.#.#',
      '#.~..~..~.#',
      '#.#.#.#.#.#',
      '#C.~...~.E#',
      '###########',
    ],
    enemies: [
      { kind: 'cam', x: 5, y: 1, dirs: [1, 2, 0, 1] },
      { kind: 'cam', x: 5, y: 5, dirs: [3, 0, 2, 3] },
    ],
  },
  {
    id: 7, name: '环廊窃影', par: 19, dash: 3, decoy: 2,
    rows: [
      '###########',
      '#S..~.~..C#',
      '#.###.###.#',
      '#.~..~..~.#',
      '#.###.###.#',
      '#C..~.~..E#',
      '###########',
    ],
    enemies: [
      { kind: 'guard', path: [[4, 1], [5, 1], [6, 1], [5, 1]], dir: 0 },
      { kind: 'guard', path: [[5, 3], [5, 2], [5, 3], [5, 4]], dir: 1 },
      { kind: 'guard', path: [[6, 5], [5, 5], [4, 5], [5, 5]], dir: 2 },
    ],
  },
  {
    id: 8, name: '双重闸门', par: 20, dash: 3, decoy: 2,
    rows: [
      '###########',
      '#S.~..L..C#',
      '#.##.#.##.#',
      '#..~...~..#',
      '#.##.#.##.#',
      '#T.~.L...E#',
      '###########',
    ],
    enemies: [
      { kind: 'guard', path: [[4, 3], [5, 3], [6, 3], [5, 3]], dir: 0 },
      { kind: 'cam', x: 9, y: 3, dirs: [2, 3, 1, 2] },
      { kind: 'guard', path: [[7, 5], [8, 5], [7, 5]], dir: 0 },
    ],
  },
  {
    id: 9, name: '盲区跃迁', par: 18, dash: 3, decoy: 2,
    rows: [
      '###########',
      '#S..~.#..C#',
      '#.#.....#.#',
      '#.~.###.~.#',
      '#.#.....#.#',
      '#..~..#..E#',
      '###########',
    ],
    enemies: [
      { kind: 'guard', path: [[3, 2], [4, 2], [5, 2], [4, 2]], dir: 0 },
      { kind: 'guard', path: [[5, 4], [4, 4], [3, 4], [4, 4]], dir: 2 },
      { kind: 'cam', x: 9, y: 2, dirs: [2, 1, 2, 3] },
    ],
  },
  {
    id: 10, name: '黄金密室', par: 20, dash: 3, decoy: 3,
    rows: [
      '###########',
      '#S.~.C.~.C#',
      '#.##.#.##.#',
      '#.~..~..~.#',
      '#.##.#.##.#',
      '#C.~...~.E#',
      '###########',
    ],
    enemies: [
      { kind: 'guard', path: [[4, 3], [5, 3], [6, 3], [5, 3]], dir: 0 },
      { kind: 'cam', x: 1, y: 3, dirs: [0, 1, 0, 3] },
      { kind: 'cam', x: 9, y: 3, dirs: [2, 3, 2, 1] },
    ],
  },
  {
    id: 11, name: '棱镜阵列', par: 20, dash: 3, decoy: 3,
    rows: [
      '###########',
      '#S.~.#.L.C#',
      '#.#..#..#.#',
      '#.~.T~..~.#',
      '#.#..#..#.#',
      '#C.~.L.~.E#',
      '###########',
    ],
    enemies: [
      { kind: 'cam', x: 3, y: 1, dirs: [1, 0, 1, 2] },
      { kind: 'guard', path: [[6, 2], [7, 2], [7, 3], [7, 4], [6, 4], [6, 3]], dir: 0 },
      { kind: 'cam', x: 9, y: 3, dirs: [2, 3, 2, 1] },
    ],
  },
  {
    id: 12, name: '星核总库', par: 24, dash: 3, decoy: 3,
    rows: [
      '###########',
      '#S.~..LC.C#',
      '#.##.#.##.#',
      '#.~.T~..~.#',
      '#.##.#.##.#',
      '#C.~.L.~.E#',
      '###########',
    ],
    enemies: [
      { kind: 'guard', path: [[3, 3], [4, 3], [5, 3], [4, 3]], dir: 0 },
      { kind: 'guard', path: [[7, 3], [8, 3], [9, 3], [8, 3]], dir: 2 },
      { kind: 'cam', x: 6, y: 2, dirs: [1, 0, 1, 2] },
      { kind: 'cam', x: 6, y: 4, dirs: [3, 2, 3, 0] },
    ],
  },
];

export function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

export function isWall(grid, x, y) {
  if (y < 0 || y >= grid.length || x < 0 || x >= grid[0].length) return true;
  return grid[y][x] === '#';
}

export function hasLineOfSight(grid, x1, y1, x2, y2) {
  const sx = x1 + 0.5;
  const sy = y1 + 0.5;
  const ex = x2 + 0.5;
  const ey = y2 + 0.5;
  const dist = Math.hypot(ex - sx, ey - sy);
  const steps = Math.max(4, Math.ceil(dist * 10));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const cx = Math.floor(sx + (ex - sx) * t);
    const cy = Math.floor(sy + (ey - sy) * t);
    if ((cx === x1 && cy === y1) || (cx === x2 && cy === y2)) continue;
    if (isWall(grid, cx, cy)) return false;
  }
  return true;
}

export function isPlayerSpottedBy(grid, enemy, px, py) {
  const dx = px - enemy.x;
  const dy = py - enemy.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.1) return true;
  const inShadow = grid[py]?.[px] === '~';
  if (inShadow && dist > 1.05) return false;
  const spec = enemy.kind === 'cam' ? CAM_VISION : GUARD_VISION;
  if (dist > spec.range) return false;
  const ang = Math.atan2(dy, dx);
  if (angleDiff(ang, enemy.angle) > spec.halfFov) return false;
  return hasLineOfSight(grid, enemy.x, enemy.y, px, py);
}

function cloneState(s) {
  return {
    player: { ...s.player },
    cores: new Set(s.cores),
    lasersActive: s.lasersActive,
    dashLeft: s.dashLeft,
    decoyLeft: s.decoyLeft,
    turns: s.turns,
    alerts: s.alerts,
    decoy: s.decoy ? { ...s.decoy } : null,
    enemies: s.enemies.map((e) => ({ ...e })),
    phase: s.phase,
    spottedBy: s.spottedBy,
  };
}

export function generateDailyVault(dateKey = formatUtcDateKey()) {
  const rng = createMulberry32(`shadow-step-${dateKey}`);
  const W = 11;
  const H = 7;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const grid = Array.from({ length: H }, (_, y) =>
      Array.from({ length: W }, (_, x) => (x === 0 || y === 0 || x === W - 1 || y === H - 1 ? '#' : '.')),
    );
    grid[1][1] = 'S';
    grid[H - 2][W - 2] = 'E';
    grid[1][W - 2] = 'C';
    grid[H - 2][1] = 'C';
    // Deterministic interior cover pillars + shadow alcoves
    const pillarSpots = [[3, 2], [3, 4], [5, 2], [5, 4], [7, 2], [7, 4], [4, 3], [6, 3]];
    for (const [px, py] of pillarSpots) {
      if (rng() < 0.58) grid[py][px] = '#';
    }
    const shadowSpots = [[2, 1], [5, 1], [8, 1], [2, 3], [5, 3], [8, 3], [2, 5], [5, 5], [8, 5]];
    for (const [sx, sy] of shadowSpots) {
      if (grid[sy][sx] === '.' && rng() < 0.65) grid[sy][sx] = '~';
    }
    const enemies = [
      { kind: 'guard', path: [[4, 1], [5, 1], [6, 1], [5, 1]], dir: 0 },
      { kind: 'cam', x: 5, y: 3, dirs: [0, 1, 2, 3] },
      { kind: 'guard', path: [[6, 5], [5, 5], [4, 5], [5, 5]], dir: 2 },
    ].filter((e) => (e.kind === 'cam' ? grid[e.y][e.x] !== '#' : e.path.every(([x, y]) => grid[y][x] !== '#')));
    if (enemies.length < 2) continue;

    const spec = {
      id: 0,
      name: `每日金库 · ${dateKey.slice(5)}`,
      par: 18,
      dash: 3,
      decoy: 3,
      dailyKey: dateKey,
      rows: grid.map((r) => r.join('')),
      enemies,
    };
    const sol = solveVault(spec, 28);
    if (sol && sol.length >= 8) {
      spec.par = Math.max(12, sol.length + 3);
      return spec;
    }
  }
  // Guaranteed fallback based on Vault 7
  return { ...VAULTS[6], id: 0, name: `每日金库 · ${dateKey.slice(5)}`, dailyKey: dateKey };
}

export class ShadowStepGame {
  constructor(vaultSpec = VAULTS[0]) {
    this.loadVault(vaultSpec);
  }

  loadVault(spec) {
    this.spec = spec;
    this.rows = spec.rows.length;
    this.cols = spec.rows[0].length;
    this.grid = [];
    this.exit = { x: this.cols - 2, y: this.rows - 2 };
    this.terminals = [];
    const cores = new Set();
    let start = { x: 1, y: 1 };

    for (let y = 0; y < this.rows; y += 1) {
      const row = [];
      for (let x = 0; x < this.cols; x += 1) {
        const ch = spec.rows[y][x];
        if (ch === 'S') {
          start = { x, y };
          row.push('.');
        } else if (ch === 'E') {
          this.exit = { x, y };
          row.push('E');
        } else if (ch === 'C') {
          cores.add(`${x},${y}`);
          row.push('.');
        } else if (ch === 'T') {
          this.terminals.push({ x, y });
          row.push('T');
        } else {
          row.push(ch);
        }
      }
      this.grid.push(row);
    }

    this.totalCores = cores.size;
    this.history = [];
    this.hadAlarm = false;
    this.state = {
      player: { x: start.x, y: start.y, dir: 0 },
      cores,
      lasersActive: true,
      dashLeft: spec.dash ?? 2,
      decoyLeft: spec.decoy ?? 2,
      turns: 0,
      alerts: 0,
      decoy: null,
      phase: 'playing',
      spottedBy: -1,
      enemies: spec.enemies.map((e, idx) => {
        if (e.kind === 'cam') {
          const dir = e.dirs[0] ?? 0;
          return {
            id: idx, kind: 'cam', x: e.x, y: e.y,
            dirs: [...e.dirs], stepIdx: 0, dir, angle: dir * Math.PI * 0.5, distractTimer: 0,
          };
        }
        const [x, y] = e.path[0];
        const dir = e.dir ?? 0;
        return {
          id: idx, kind: 'guard', x, y,
          path: e.path.map(([px, py]) => [px, py]), stepIdx: 0,
          dir, idleDir: dir, angle: dir * Math.PI * 0.5, distractTimer: 0,
        };
      }),
    };
  }

  isBlocked(x, y) {
    if (isWall(this.grid, x, y)) return true;
    if (this.state.lasersActive && this.grid[y][x] === 'L') return true;
    return false;
  }

  canMoveTo(x, y, dash = false) {
    if (this.state.phase !== 'playing') return false;
    const dx = x - this.state.player.x;
    const dy = y - this.state.player.y;
    const dist = Math.abs(dx) + Math.abs(dy);
    if (dist === 0) return true; // Wait in place
    if (dist === 1) return !this.isBlocked(x, y);
    if (dash && this.state.dashLeft > 0 && dist === 2 && (dx === 0 || dy === 0)) {
      const mx = this.state.player.x + Math.sign(dx);
      const my = this.state.player.y + Math.sign(dy);
      if (isWall(this.grid, mx, my)) return false; // Cannot dash through solid wall (can dash over lasers!)
      return !this.isBlocked(x, y);
    }
    return false;
  }

  canThrowDecoy(x, y) {
    if (this.state.phase !== 'playing' || this.state.decoyLeft <= 0) return false;
    if (this.isBlocked(x, y)) return false;
    const dist = Math.hypot(x - this.state.player.x, y - this.state.player.y);
    return dist > 0.5 && dist <= 4.3;
  }

  undo() {
    if (this.history.length === 0) return false;
    this.state = this.history.pop();
    return true;
  }

  act(action) {
    if (this.state.phase !== 'playing') return { ok: false, events: [] };
    const events = [];
    const s = this.state;
    const freshlyLured = new Set();
    let threwDecoyThisTurn = false;

    if (action.type === 'decoy') {
      if (!this.canThrowDecoy(action.x, action.y)) return { ok: false, events };
      this.history.push(cloneState(s));
      s.decoyLeft -= 1;
      s.turns += 1;
      s.decoy = { x: action.x, y: action.y, ttl: 2 };
      threwDecoyThisTurn = true;
      let lured = 0;
      for (const e of s.enemies) {
        if (e.kind !== 'guard') continue;
        const d = Math.hypot(action.x - e.x, action.y - e.y);
        if (d <= 4.3) {
          e.angle = Math.atan2(action.y - e.y, action.x - e.x);
          e.distractTimer = 2;
          freshlyLured.add(e.id);
          lured += 1;
        }
      }
      events.push({ type: 'decoy', x: action.x, y: action.y, lured });
    } else if (action.type === 'move' || action.type === 'wait') {
      const tx = action.type === 'wait' ? s.player.x : action.x;
      const ty = action.type === 'wait' ? s.player.y : action.y;
      const isDash = Boolean(action.dash) && Math.abs(tx - s.player.x) + Math.abs(ty - s.player.y) === 2;
      if (!this.canMoveTo(tx, ty, isDash)) return { ok: false, events };
      this.history.push(cloneState(s));

      const from = { x: s.player.x, y: s.player.y };
      const dx = tx - from.x;
      const dy = ty - from.y;
      if (dx !== 0 || dy !== 0) {
        s.player.dir = dx > 0 ? 0 : dx < 0 ? 2 : dy > 0 ? 1 : 3;
      }
      s.player.x = tx;
      s.player.y = ty;
      s.turns += 1;
      if (isDash) {
        s.dashLeft -= 1;
        events.push({ type: 'dash', from, to: { x: tx, y: ty } });
      } else if (dx !== 0 || dy !== 0) {
        events.push({ type: 'step', from, to: { x: tx, y: ty } });
      } else {
        events.push({ type: 'wait', at: from });
      }

      const key = `${tx},${ty}`;
      if (s.cores.delete(key)) {
        events.push({ type: 'core', x: tx, y: ty, remaining: s.cores.size });
      }
      if (this.grid[ty][tx] === 'T' && s.lasersActive) {
        s.lasersActive = false;
        events.push({ type: 'terminal', x: tx, y: ty });
      }
      if (s.cores.size === 0 && tx === this.exit.x && ty === this.exit.y) {
        s.phase = 'won';
        events.push({ type: 'won', ...this.getResult() });
        return { ok: true, events };
      }
    } else {
      return { ok: false, events };
    }

    // Advance enemies (keep freshly thrown decoy active for 2 full guard turns)
    if (s.decoy && !threwDecoyThisTurn) {
      s.decoy.ttl -= 1;
      if (s.decoy.ttl <= 0) s.decoy = null;
    }

    for (const e of s.enemies) {
      if (e.kind === 'cam') {
        e.stepIdx = (e.stepIdx + 1) % e.dirs.length;
        e.dir = e.dirs[e.stepIdx];
        e.angle = e.dir * Math.PI * 0.5;
      } else if (freshlyLured.has(e.id)) {
        // Guard turned to inspect the decoy this turn; distraction ticks down on the next 2 turns
      } else if (e.distractTimer > 0) {
        e.distractTimer -= 1;
        if (e.distractTimer === 0 && e.path.length === 1) {
          e.angle = e.idleDir * Math.PI * 0.5;
        }
      } else if (e.path.length > 1) {
        const nextIdx = (e.stepIdx + 1) % e.path.length;
        const [nx, ny] = e.path[nextIdx];
        const dx = nx - e.x;
        const dy = ny - e.y;
        e.x = nx;
        e.y = ny;
        e.stepIdx = nextIdx;
        if (dx !== 0 || dy !== 0) {
          e.angle = Math.atan2(dy, dx);
        }
      }
    }

    // Evaluate stealth detection
    for (let i = 0; i < s.enemies.length; i += 1) {
      if (isPlayerSpottedBy(this.grid, s.enemies[i], s.player.x, s.player.y)) {
        s.alerts += 1;
        this.hadAlarm = true;
        s.phase = 'caught';
        s.spottedBy = i;
        events.push({ type: 'caught', enemyIndex: i, x: s.player.x, y: s.player.y });
        return { ok: true, events };
      }
    }

    return { ok: true, events };
  }

  getResult() {
    const s = this.state;
    const withinPar = s.turns <= this.spec.par;
    const ghost = s.alerts === 0 && !this.hadAlarm;
    const stars = s.phase === 'won' ? 1 + (ghost ? 1 : 0) + (withinPar ? 1 : 0) : 0;
    const score = s.phase === 'won'
      ? Math.max(400, 1000 + Math.max(0, this.spec.par - s.turns) * 75 + (ghost ? 350 : 0) + (s.dashLeft + s.decoyLeft) * 60)
      : 0;
    return {
      turns: s.turns,
      par: this.spec.par,
      stars,
      ghost,
      withinPar,
      score,
      vaultId: this.spec.id,
      vaultName: this.spec.name,
      dailyKey: this.spec.dailyKey || null,
    };
  }

  getSnapshot() {
    return {
      spec: this.spec,
      rows: this.rows,
      cols: this.cols,
      grid: this.grid,
      exit: this.exit,
      totalCores: this.totalCores,
      canUndo: this.history.length > 0,
      ...this.state,
      enemies: this.state.enemies.map((e) => ({ ...e, ...computeEnemyNext(e) })),
      coresList: [...this.state.cores].map((k) => {
        const [x, y] = k.split(',').map(Number);
        return { x, y };
      }),
    };
  }
}

function computeEnemyNext(enemy) {
  if (enemy.kind === 'cam') {
    const nextIdx = (enemy.stepIdx + 1) % enemy.dirs.length;
    const nextDir = enemy.dirs[nextIdx];
    return { nextX: enemy.x, nextY: enemy.y, nextAngle: nextDir * Math.PI * 0.5 };
  }
  if (enemy.distractTimer > 0) {
    const nextAngle = enemy.distractTimer === 1 && enemy.path.length === 1
      ? enemy.idleDir * Math.PI * 0.5
      : enemy.angle;
    return { nextX: enemy.x, nextY: enemy.y, nextAngle };
  }
  if (enemy.path.length > 1) {
    const nextIdx = (enemy.stepIdx + 1) % enemy.path.length;
    const [nx, ny] = enemy.path[nextIdx];
    const nextAngle = nx !== enemy.x || ny !== enemy.y
      ? Math.atan2(ny - enemy.y, nx - enemy.x)
      : enemy.angle;
    return { nextX: nx, nextY: ny, nextAngle };
  }
  return { nextX: enemy.x, nextY: enemy.y, nextAngle: enemy.angle };
}

function stateKeyOf(s) {
  return `${s.player.x},${s.player.y}|${[...s.cores].sort().join(';')}|${s.lasersActive ? 1 : 0}|${s.dashLeft}|${s.decoyLeft}|${s.enemies.map((e) => `${e.x},${e.y},${Math.round(e.angle * 10)},${e.distractTimer}`).join('/')}`;
}

/**
 * Simulates moving to (tx, ty) without mutating `game`, returning next-turn safety:
 * 'win' | 'danger' | 'shadow' | 'safe' | null
 */
export function forecastTileSafety(game, tx, ty, dash = false) {
  if (!game || game.state.phase !== 'playing') return null;
  if (!game.canMoveTo(tx, ty, dash)) return null;
  const sim = new ShadowStepGame(game.spec);
  sim.state = cloneState(game.state);
  const isWait = tx === game.state.player.x && ty === game.state.player.y;
  const res = sim.act(isWait ? { type: 'wait' } : { type: 'move', x: tx, y: ty, dash });
  if (!res.ok) return null;
  if (sim.state.phase === 'won') return 'win';
  if (sim.state.phase === 'caught') return 'danger';
  if (sim.grid[ty]?.[tx] === '~') return 'shadow';
  return 'safe';
}

/**
 * Bounded BFS from the live game state returning the optimal next step action (or null).
 */
export function computeTacticalHint(game, maxNodes = 4500, maxDepth = 26) {
  if (!game || game.state.phase !== 'playing') return null;
  const visited = new Set([stateKeyOf(game.state)]);
  const queue = [{ state: cloneState(game.state), firstAction: null, depth: 0 }];
  let head = 0;

  while (head < queue.length && visited.size < maxNodes) {
    const cur = queue[head++];
    if (cur.depth >= maxDepth) continue;
    const p = cur.state.player;
    const candidates = [{ type: 'wait' }];
    for (const { dx, dy } of DIR_VECS) {
      candidates.push({ type: 'move', x: p.x + dx, y: p.y + dy, dash: false });
      if (cur.state.dashLeft > 0) {
        candidates.push({ type: 'move', x: p.x + dx * 2, y: p.y + dy * 2, dash: true });
      }
    }
    for (const act of candidates) {
      const sim = new ShadowStepGame(game.spec);
      sim.state = cloneState(cur.state);
      const res = sim.act(act);
      if (!res.ok || sim.state.phase === 'caught') continue;
      const firstAction = cur.firstAction || act;
      if (sim.state.phase === 'won') return firstAction;
      const k = stateKeyOf(sim.state);
      if (!visited.has(k)) {
        visited.add(k);
        queue.push({ state: cloneState(sim.state), firstAction, depth: cur.depth + 1 });
      }
    }
  }
  return null;
}

/**
 * Deterministic BFS solver used by tests & daily generator to verify every vault is solvable.
 */
export function solveVault(spec, maxTurns = 30) {
  const startGame = new ShadowStepGame(spec);
  const visited = new Set([stateKeyOf(startGame.state)]);
  const queue = [{ state: cloneState(startGame.state), actions: [] }];
  let head = 0;

  while (head < queue.length) {
    const cur = queue[head++];
    if (cur.actions.length >= maxTurns) continue;
    const p = cur.state.player;
    const candidates = [{ type: 'wait' }];
    for (const { dx, dy } of DIR_VECS) {
      candidates.push({ type: 'move', x: p.x + dx, y: p.y + dy, dash: false });
      if (cur.state.dashLeft > 0) {
        candidates.push({ type: 'move', x: p.x + dx * 2, y: p.y + dy * 2, dash: true });
      }
    }
    for (const act of candidates) {
      const sim = new ShadowStepGame(spec);
      sim.state = cloneState(cur.state);
      const res = sim.act(act);
      if (!res.ok || sim.state.phase === 'caught') continue;
      const nextActions = [...cur.actions, act];
      if (sim.state.phase === 'won') return nextActions;
      const k = stateKeyOf(sim.state);
      if (!visited.has(k)) {
        visited.add(k);
        queue.push({ state: cloneState(sim.state), actions: nextActions });
      }
    }
  }
  return null;
}
