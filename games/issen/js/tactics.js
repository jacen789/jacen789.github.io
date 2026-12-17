/**
 * 《一闪 · 破阵》纯确定性回合制剑道肉鸽引擎
 * 零 DOM 依赖，支持 Node 单元测试与 100% 精确落点预览（preview 与 execute 共享同一结算管线）。
 */
import { getDailyDateKey, hashStringSeed, mulberry32 } from './constants.js';

export const GRID_W = 7;
export const GRID_H = 5;
export const BASE_IAI_COST = 5;
export const MIN_IAI_COST = 3;
export const MAX_HP_CAP = 5;

export const TACTICS_RELICS = Object.freeze([
  Object.freeze({
    id: 'shock',
    seal: '震',
    name: '震荡',
    desc: '着陆震飞四周 4 格敌人 1 格并造成 1 伤。',
    upgrade: '着陆震飞四周 8 格敌人 1 格并造成 1 伤。',
    maxStack: 2,
  }),
  Object.freeze({
    id: 'thunder',
    seal: '雷',
    name: '雷链',
    desc: '每斩杀 1 敌，向最近敌人劈出 1 伤落雷。',
    upgrade: '落雷伤害 +1（共 2 伤）。',
    maxStack: 2,
  }),
  Object.freeze({
    id: 'kegdrop',
    seal: '樽',
    name: '爆樽',
    desc: '单刀 3 连斩以上时，在起跳格落下一枚火药灯樽。',
    upgrade: '单刀 2 连斩以上即可落下火药灯樽。',
    maxStack: 2,
  }),
  Object.freeze({
    id: 'swift',
    seal: '疾',
    name: '疾影',
    desc: '单刀 2 连斩即可触发「再动」（每轮限 1 次）。',
    upgrade: '每轮触发上限提升至 2 次。',
    maxStack: 2,
  }),
  Object.freeze({
    id: 'edge',
    seal: '锋',
    name: '利刃',
    desc: '斩击距离 ≥ 4 格时伤害 +1，可一刀破铁甲。',
    upgrade: '距离 ≥ 3 格即可伤害 +1。',
    maxStack: 2,
  }),
  Object.freeze({
    id: 'moon',
    seal: '月',
    name: '残月',
    desc: '「满月居合」所需击杀 −1（最低 3 杀），并立刻 +2 充能。',
    upgrade: '所需击杀再 −1（最低 3 杀），并立刻回满充能。',
    maxStack: 2,
  }),
  Object.freeze({
    id: 'blast',
    seal: '焰',
    name: '余波',
    desc: '火药灯樽伤害 +2，并向十字外延 1 格。',
    upgrade: '火药灯樽伤害再 +2，并额外恢复 1 枚朱印。',
    maxStack: 2,
  }),
  Object.freeze({
    id: 'aegis',
    seal: '金',
    name: '金身',
    desc: '每进入新的一阵，获得 1 层抵挡伤害的护盾。',
    upgrade: '每阵护盾提升至 2 层，立刻补满当前护盾。',
    maxStack: 2,
  }),
  Object.freeze({
    id: 'seal',
    seal: '印',
    name: '回印',
    desc: '立刻恢复 1 枚朱印，并将上限提升 1（至多 5）。',
    upgrade: '立刻恢复 2 枚朱印，上限 +1（至多 5）。',
    maxStack: 2,
  }),
]);

export const TACTICS_RELIC_MAP = Object.freeze(
  Object.fromEntries(TACTICS_RELICS.map((r) => [r.id, r]))
);

const ORTHO_DIRS = Object.freeze([
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
]);

const ALL_DIRS = Object.freeze([
  ...ORTHO_DIRS,
  { x: 1, y: 1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: -1, y: -1 },
]);

export function inBounds(x, y) {
  return x >= 0 && x < GRID_W && y >= 0 && y < GRID_H;
}

export function isQueenLine(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return false;
  return dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy);
}

function sign(n) {
  return n > 0 ? 1 : n < 0 ? -1 : 0;
}

function makeRng(seed) {
  let state = seed >>> 0;
  return {
    get state() { return state >>> 0; },
    set state(v) { state = v >>> 0; },
    next() {
      const fn = mulberry32(state);
      const val = fn();
      state = (state + 0x6d2b79f5) >>> 0;
      return val;
    },
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    pick(arr) {
      return arr[Math.floor(this.next() * arr.length)];
    },
  };
}

function cloneIntent(intent) {
  if (!intent) return null;
  return {
    ...intent,
    dir: intent.dir ? { ...intent.dir } : undefined,
    to: intent.to ? { ...intent.to } : undefined,
    cells: Array.isArray(intent.cells) ? intent.cells.map((c) => ({ x: c.x, y: c.y })) : [],
  };
}

function cloneEnemy(e) {
  return {
    ...e,
    intent: cloneIntent(e.intent),
  };
}

function cloneKeg(k) {
  return { ...k };
}

function enemyAt(enemies, x, y, ignoreId = -1) {
  return enemies.find((e) => e.alive && e.id !== ignoreId && e.x === x && e.y === y) || null;
}

function kegAt(kegs, x, y, ignoreId = -1) {
  return kegs.find((k) => k.alive && k.id !== ignoreId && k.x === x && k.y === y) || null;
}

function isOccupied(enemies, kegs, player, x, y) {
  if (player && player.x === x && player.y === y) return true;
  if (enemyAt(enemies, x, y)) return true;
  if (kegAt(kegs, x, y)) return true;
  return false;
}

/**
 * Recompute exact live projectile/attack cells for archers & boss & melee
 * so pushing a foe or keg into an archer's lane immediately updates the threat.
 */
function recomputeEnemyAttackCells(e, enemies, kegs, player) {
  if (!e.alive || !e.intent || e.intent.type !== 'attack') return;
  if (e.intent.kind === 'arrow' && e.intent.dir) {
    const cells = [];
    let cx = e.x + e.intent.dir.x;
    let cy = e.y + e.intent.dir.y;
    while (inBounds(cx, cy)) {
      cells.push({ x: cx, y: cy });
      if (
        (player && player.x === cx && player.y === cy) ||
        enemyAt(enemies, cx, cy, e.id) ||
        kegAt(kegs, cx, cy)
      ) {
        break;
      }
      cx += e.intent.dir.x;
      cy += e.intent.dir.y;
    }
    e.intent.cells = cells;
  } else if (e.intent.kind === 'lunge' && e.intent.dir) {
    const cells = [];
    for (let step = 1; step <= 2; step++) {
      const cx = e.x + e.intent.dir.x * step;
      const cy = e.y + e.intent.dir.y * step;
      if (inBounds(cx, cy)) cells.push({ x: cx, y: cy });
    }
    e.intent.cells = cells;
  } else if (e.intent.kind === 'slash' && e.intent.dir) {
    const cx = e.x + e.intent.dir.x;
    const cy = e.y + e.intent.dir.y;
    e.intent.cells = inBounds(cx, cy) ? [{ x: cx, y: cy }] : [];
  } else if (e.intent.kind === 'boss_cross') {
    const cells = [];
    for (const d of ORTHO_DIRS) {
      let cx = e.x + d.x;
      let cy = e.y + d.y;
      while (inBounds(cx, cy)) {
        cells.push({ x: cx, y: cy });
        cx += d.x;
        cy += d.y;
      }
    }
    e.intent.cells = cells;
  } else if (e.intent.kind === 'boss_diag') {
    const cells = [];
    for (const d of ALL_DIRS) {
      if (d.x === 0 || d.y === 0) continue;
      let cx = e.x + d.x;
      let cy = e.y + d.y;
      while (inBounds(cx, cy)) {
        cells.push({ x: cx, y: cy });
        cx += d.x;
        cy += d.y;
      }
    }
    // Also threaten adjacent 4 so sitting right beside the oni stays spicy
    for (const d of ORTHO_DIRS) {
      const cx = e.x + d.x;
      const cy = e.y + d.y;
      if (inBounds(cx, cy)) cells.push({ x: cx, y: cy });
    }
    e.intent.cells = cells;
  }
}

function chooseNextIntent(e, enemies, kegs, player, reservedMoves) {
  if (!e.alive) {
    e.intent = null;
    return;
  }
  const dx = player.x - e.x;
  const dy = player.y - e.y;
  const dist = Math.abs(dx) + Math.abs(dy);

  if (e.kind === 'oni') {
    const pattern = (e.turnCount || 0) % 2 === 0 ? 'boss_cross' : 'boss_diag';
    e.intent = {
      type: 'attack',
      kind: pattern,
      damage: 1,
      cells: [],
    };
    recomputeEnemyAttackCells(e, enemies, kegs, player);
    return;
  }

  if (e.kind === 'archer') {
    if (dx === 0 || dy === 0) {
      const dir = { x: sign(dx), y: sign(dy) };
      e.facing = Math.atan2(dir.y, dir.x);
      e.intent = { type: 'attack', kind: 'arrow', dir, damage: 1, cells: [] };
      recomputeEnemyAttackCells(e, enemies, kegs, player);
      return;
    }
    // Step 1 tile to align with player's row or column
    const candidates = ORTHO_DIRS
      .map((d) => ({ x: e.x + d.x, y: e.y + d.y }))
      .filter((p) => inBounds(p.x, p.y) && !isOccupied(enemies, kegs, player, p.x, p.y) && !reservedMoves.has(`${p.x},${p.y}`));
    candidates.sort((a, b) => {
      const alignA = a.x === player.x || a.y === player.y ? 0 : 1;
      const alignB = b.x === player.x || b.y === player.y ? 0 : 1;
      if (alignA !== alignB) return alignA - alignB;
      const minA = Math.min(Math.abs(a.x - player.x), Math.abs(a.y - player.y));
      const minB = Math.min(Math.abs(b.x - player.x), Math.abs(b.y - player.y));
      return minA - minB;
    });
    if (candidates.length) {
      const to = candidates[0];
      reservedMoves.add(`${to.x},${to.y}`);
      e.facing = Math.atan2(to.y - e.y, to.x - e.x);
      e.intent = { type: 'move', to, cells: [] };
    } else {
      e.intent = { type: 'wait', cells: [] };
    }
    return;
  }

  if (e.kind === 'lancer') {
    if ((dx === 0 && Math.abs(dy) <= 2) || (dy === 0 && Math.abs(dx) <= 2)) {
      const dir = { x: sign(dx), y: sign(dy) };
      e.facing = Math.atan2(dir.y, dir.x);
      e.intent = { type: 'attack', kind: 'lunge', dir, damage: 1, cells: [] };
      recomputeEnemyAttackCells(e, enemies, kegs, player);
      return;
    }
  }

  if (dist === 1) {
    const dir = { x: sign(dx), y: sign(dy) };
    e.facing = Math.atan2(dir.y, dir.x);
    e.intent = { type: 'attack', kind: 'slash', dir, damage: 1, cells: [] };
    recomputeEnemyAttackCells(e, enemies, kegs, player);
    return;
  }

  // Greedy approach (prefer orthogonal tile reducing Manhattan distance & aligning for lancer)
  const candidates = ORTHO_DIRS
    .map((d) => ({ x: e.x + d.x, y: e.y + d.y }))
    .filter((p) => inBounds(p.x, p.y) && !isOccupied(enemies, kegs, player, p.x, p.y) && !reservedMoves.has(`${p.x},${p.y}`));
  candidates.sort((a, b) => {
    const dA = Math.abs(a.x - player.x) + Math.abs(a.y - player.y);
    const dB = Math.abs(b.x - player.x) + Math.abs(b.y - player.y);
    if (dA !== dB) return dA - dB;
    if (e.kind === 'lancer') {
      const alA = a.x === player.x || a.y === player.y ? 0 : 1;
      const alB = b.x === player.x || b.y === player.y ? 0 : 1;
      if (alA !== alB) return alA - alB;
    }
    return 0;
  });
  if (candidates.length && Math.abs(candidates[0].x - player.x) + Math.abs(candidates[0].y - player.y) <= dist) {
    const to = candidates[0];
    reservedMoves.add(`${to.x},${to.y}`);
    e.facing = Math.atan2(to.y - e.y, to.x - e.x);
    e.intent = { type: 'move', to, cells: [] };
  } else {
    e.intent = { type: 'wait', cells: [] };
  }
}

function createEnemy(id, kind, x, y, wave) {
  const isBoss = kind === 'oni';
  const hp = isBoss
    ? 5 + Math.floor(wave / 5) * 3
    : kind === 'warden'
    ? 2
    : 1;
  return {
    id,
    kind,
    x,
    y,
    hp,
    maxHp: hp,
    alive: true,
    facing: Math.PI,
    turnCount: 0,
    intent: null,
  };
}

function getKegBlastCells(kx, ky, blastStack) {
  const cells = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      if (inBounds(kx + dx, ky + dy)) cells.push({ x: kx + dx, y: ky + dy });
    }
  }
  if (blastStack > 0) {
    for (const d of ORTHO_DIRS) {
      const cx = kx + d.x * 2;
      const cy = ky + d.y * 2;
      if (inBounds(cx, cy)) cells.push({ x: cx, y: cy });
    }
  }
  return cells;
}

/**
 * Pure simulation of a player move from snapshot state -> returns next snapshot + rich event list.
 * Both `previewMove` and `executeMove` call this exact function so previews never lie.
 */
function simulatePlayerMove(snap, tx, ty, useIai) {
  const px = snap.player.x;
  const py = snap.player.y;
  const dist = Math.max(Math.abs(tx - px), Math.abs(ty - py));
  const dx = sign(tx - px);
  const dy = sign(ty - py);
  const isLine = isQueenLine(px, py, tx, ty);

  const player = { ...snap.player, x: tx, y: ty };
  const enemies = snap.enemies.map(cloneEnemy);
  const kegs = snap.kegs.map(cloneKeg);
  const relics = snap.relics;
  let nextId = snap.nextId;

  const events = [];
  let kills = 0;
  let kegChains = 0;
  let wallSlams = 0;
  let collisions = 0;
  let bonusScore = 0;
  const cutAngle = Math.atan2(ty - py, tx - px);
  const pendingThunder = [];

  const recordKill = (e, cause, delay, angle) => {
    if (!e.alive) return;
    e.alive = false;
    e.hp = 0;
    kills += 1;
    bonusScore += e.kind === 'oni' ? 600 : e.kind === 'warden' ? 160 : 100;
    events.push({
      type: 'kill',
      id: e.id,
      kind: e.kind,
      x: e.x,
      y: e.y,
      cause,
      delay,
      cutAngle: angle ?? cutAngle,
      facing: e.facing || 0,
    });
    if ((relics.thunder || 0) > 0 && cause !== 'thunder') {
      pendingThunder.push({ fromX: e.x, fromY: e.y, delay: delay + 0.07 });
    }
  };

  const damageEnemy = (e, amount, cause, delay, angle) => {
    if (!e || !e.alive || amount <= 0) return;
    e.hp -= amount;
    events.push({ type: 'hit', id: e.id, x: e.x, y: e.y, amount, cause, delay });
    if (e.hp <= 0) {
      recordKill(e, cause, delay, angle);
    }
  };

  const kegQueue = [];
  const queueKeg = (keg, delay) => {
    if (!keg || !keg.alive) return;
    keg.alive = false;
    kegQueue.push({ keg, delay });
  };

  const pushEnemy = (e, pdx, pdy, delay, depth = 0) => {
    if (!e || !e.alive || (pdx === 0 && pdy === 0) || depth > 4) return;
    const nx = e.x + pdx;
    const ny = e.y + pdy;
    const angle = Math.atan2(pdy, pdx);
    if (!inBounds(nx, ny)) {
      wallSlams += 1;
      bonusScore += 60;
      events.push({ type: 'bump_wall', id: e.id, x: e.x, y: e.y, dx: pdx, dy: pdy, delay });
      damageEnemy(e, 1, 'wall', delay + 0.02, angle);
      return;
    }
    if (player.x === nx && player.y === ny) {
      // Never slam an enemy onto the player; stops cleanly.
      return;
    }
    const hitKeg = kegAt(kegs, nx, ny);
    if (hitKeg) {
      const fromX = e.x;
      const fromY = e.y;
      events.push({ type: 'push', id: e.id, fromX, fromY, toX: fromX, toY: fromY, dx: pdx, dy: pdy, delay });
      damageEnemy(e, 1, 'collision', delay + 0.02, angle);
      queueKeg(hitKeg, delay + 0.04);
      return;
    }
    const other = enemyAt(enemies, nx, ny, e.id);
    if (other) {
      collisions += 1;
      bonusScore += 80;
      events.push({ type: 'collide', id: e.id, otherId: other.id, x: e.x, y: e.y, nx, ny, dx: pdx, dy: pdy, delay });
      damageEnemy(e, 1, 'collision', delay + 0.02, angle);
      damageEnemy(other, 1, 'collision', delay + 0.02, angle);
      if (other.alive) {
        pushEnemy(other, pdx, pdy, delay + 0.04, depth + 1);
      }
      return;
    }
    const fromX = e.x;
    const fromY = e.y;
    e.x = nx;
    e.y = ny;
    events.push({ type: 'push', id: e.id, fromX, fromY, toX: nx, toY: ny, dx: pdx, dy: pdy, delay });
    if (e.intent && e.intent.type === 'attack') {
      recomputeEnemyAttackCells(e, enemies, kegs, player);
    } else if (e.intent && e.intent.type === 'move') {
      e.intent = { type: 'wait', cells: [] };
    }
  };

  // 1. Slash segment
  const edgeStack = relics.edge || 0;
  const edgeMin = edgeStack >= 2 ? 3 : 4;
  const slashDmg = 1 + (useIai ? 1 : 0) + (edgeStack > 0 && dist >= edgeMin ? 1 : 0);

  events.push({
    type: 'dash',
    fromX: px,
    fromY: py,
    toX: tx,
    toY: ty,
    iai: useIai,
    cutAngle,
  });

  if (isLine) {
    for (let step = 1; step < dist; step++) {
      const cx = px + dx * step;
      const cy = py + dy * step;
      const keg = kegAt(kegs, cx, cy);
      if (keg) queueKeg(keg, 0.05);
      const foe = enemyAt(enemies, cx, cy);
      if (foe) {
        damageEnemy(foe, slashDmg, useIai ? 'iai' : 'slash', step * 0.015, cutAngle);
      }
    }
  }

  // 2. Full-Moon Iai 3x3 cleave around landing tile + knockback
  if (useIai) {
    events.push({ type: 'iai_ring', x: tx, y: ty, delay: 0.03 });
    for (const d of ALL_DIRS) {
      const cx = tx + d.x;
      const cy = ty + d.y;
      if (!inBounds(cx, cy)) continue;
      const keg = kegAt(kegs, cx, cy);
      if (keg) queueKeg(keg, 0.06);
      const foe = enemyAt(enemies, cx, cy);
      if (foe) {
        damageEnemy(foe, 2, 'iai', 0.04, Math.atan2(d.y, d.x));
        if (foe.alive) pushEnemy(foe, d.x, d.y, 0.06);
      }
    }
  } else {
    // 3. Normal landing Blade Gust (刀风震退): shove enemy/keg directly in front of landing spot
    const frontX = tx + dx;
    const frontY = ty + dy;
    const shockStack = relics.shock || 0;
    if (shockStack > 0) {
      const dirs = shockStack >= 2 ? ALL_DIRS : ORTHO_DIRS;
      events.push({ type: 'shock_ring', x: tx, y: ty, all: shockStack >= 2, delay: 0.03 });
      for (const d of dirs) {
        const cx = tx + d.x;
        const cy = ty + d.y;
        if (!inBounds(cx, cy)) continue;
        const keg = kegAt(kegs, cx, cy);
        if (keg) queueKeg(keg, 0.05);
        const foe = enemyAt(enemies, cx, cy);
        if (foe) {
          damageEnemy(foe, 1, 'shock', 0.03, Math.atan2(d.y, d.x));
          if (foe.alive) pushEnemy(foe, d.x, d.y, 0.05);
        }
      }
    } else if (isLine && inBounds(frontX, frontY)) {
      const frontKeg = kegAt(kegs, frontX, frontY);
      if (frontKeg) {
        queueKeg(frontKeg, 0.05);
      } else {
        const frontFoe = enemyAt(enemies, frontX, frontY);
        if (frontFoe) {
          pushEnemy(frontFoe, dx, dy, 0.04);
        }
      }
    }
  }

  // 4. Process powder keg chain reactions + thunder relic until settled
  const blastStack = relics.blast || 0;
  const kegDmg = 2 + blastStack * 2;
  let guard = 0;
  while ((kegQueue.length > 0 || pendingThunder.length > 0) && guard < 40) {
    guard += 1;
    if (kegQueue.length > 0) {
      const { keg, delay } = kegQueue.shift();
      kegChains += 1;
      const blastCells = getKegBlastCells(keg.x, keg.y, blastStack);
      events.push({
        type: 'keg_boom',
        id: keg.id,
        x: keg.x,
        y: keg.y,
        cells: blastCells,
        delay,
      });
      for (const c of blastCells) {
        const otherKeg = kegAt(kegs, c.x, c.y);
        if (otherKeg) queueKeg(otherKeg, delay + 0.085);
        const foe = enemyAt(enemies, c.x, c.y);
        if (foe) {
          const pdx = sign(foe.x - keg.x);
          const pdy = sign(foe.y - keg.y);
          damageEnemy(foe, kegDmg, 'keg', delay + 0.02, Math.atan2(pdy, pdx));
          if (foe.alive) pushEnemy(foe, pdx, pdy, delay + 0.05);
        }
      }
    } else if (pendingThunder.length > 0) {
      const bolt = pendingThunder.shift();
      const living = enemies.filter((e) => e.alive);
      if (living.length === 0) break;
      living.sort((a, b) => {
        const dA = Math.abs(a.x - bolt.fromX) + Math.abs(a.y - bolt.fromY);
        const dB = Math.abs(b.x - bolt.fromX) + Math.abs(b.y - bolt.fromY);
        if (dA !== dB) return dA - dB;
        return a.id - b.id;
      });
      const target = living[0];
      const tDmg = relics.thunder >= 2 ? 2 : 1;
      events.push({
        type: 'thunder',
        fromX: bolt.fromX,
        fromY: bolt.fromY,
        toX: target.x,
        toY: target.y,
        delay: bolt.delay,
      });
      damageEnemy(target, tDmg, 'thunder', bolt.delay + 0.02);
    }
  }

  // 5. Keg-drop relic
  const kegdropStack = relics.kegdrop || 0;
  const kegNeed = kegdropStack >= 2 ? 2 : 3;
  if (kegdropStack > 0 && kills >= kegNeed && !isOccupied(enemies, kegs, player, px, py)) {
    const dropped = { id: nextId++, x: px, y: py, alive: true };
    kegs.push(dropped);
    events.push({ type: 'keg_spawn', id: dropped.id, x: px, y: py, delay: 0.08 });
  }

  // 6. Recompute enemy telegraphs so blocked archer lanes are 100% accurate
  const livingEnemies = enemies.filter((e) => e.alive);
  for (const e of livingEnemies) {
    recomputeEnemyAttackCells(e, enemies, kegs, player);
  }

  // 7. Bonus turn & danger evaluation
  const swiftStack = relics.swift || 0;
  let bonusTurn = false;
  let nextSwiftUsed = snap.swiftUsed;
  if (livingEnemies.length > 0) {
    if (kills >= 3) {
      bonusTurn = true;
    } else if (swiftStack > 0 && kills >= 2 && snap.swiftUsed < swiftStack) {
      bonusTurn = true;
      nextSwiftUsed += 1;
    }
  }

  // Detect whether landing tile is threatened (if enemy turn would follow) and friendly-fire arrows
  const dangerSources = [];
  const friendlyFireTargets = new Set();
  for (const e of livingEnemies) {
    if (e.intent?.type !== 'attack') continue;
    for (const c of e.intent.cells) {
      if (c.x === player.x && c.y === player.y) {
        dangerSources.push(e.id);
      }
      const victim = enemyAt(enemies, c.x, c.y, e.id);
      if (victim) friendlyFireTargets.add(victim.id);
      const vk = kegAt(kegs, c.x, c.y);
      if (vk) friendlyFireTargets.add(`keg:${vk.id}`);
    }
  }

  const iaiCost = Math.max(MIN_IAI_COST, BASE_IAI_COST - (relics.moon || 0));
  const nextIaiCharge = useIai ? Math.min(iaiCost, kills >= 5 ? 1 : 0) : Math.min(iaiCost, snap.iaiCharge + kills);
  const waveCleared = livingEnemies.length === 0;

  // Score multiplier for multi-kills
  const multiBonus = kills >= 2 ? kills * kills * 40 : 0;
  const chainBonus = kegChains >= 2 ? kegChains * 120 : 0;
  const totalScoreGain = bonusScore + multiBonus + chainBonus + (waveCleared ? 200 : 0);

  return {
    player,
    enemies: livingEnemies,
    kegs: kegs.filter((k) => k.alive),
    nextId,
    events,
    kills,
    kegChains,
    wallSlams,
    collisions,
    bonusTurn,
    swiftUsed: nextSwiftUsed,
    waveCleared,
    danger: !waveCleared && !bonusTurn && dangerSources.length > 0,
    dangerSources,
    friendlyFireCount: friendlyFireTargets.size,
    friendlyFireIds: [...friendlyFireTargets],
    iaiCharge: nextIaiCharge,
    iaiCost,
    scoreGain: totalScoreGain,
    useIai,
    fromX: px,
    fromY: py,
    toX: tx,
    toY: ty,
  };
}

export class TacticsRun {
  constructor() {
    this.mode = 'endless';
    this.dailyKey = getDailyDateKey();
    this.seed = 1;
    this.rng = makeRng(1);
    this.state = 'title'; // 'title' | 'playing' | 'draft' | 'gameover'
    this.wave = 1;
    this.score = 0;
    this.totalKills = 0;
    this.maxSingleKills = 0;
    this.turnNumber = 1;
    this.player = { x: 0, y: 2, hp: 3, maxHp: 3, shield: 0, facing: 0 };
    this.enemies = [];
    this.kegs = [];
    this.relics = {};
    this.draftChoices = [];
    this.iaiCharge = 4;
    this.iaiArmed = false;
    this.swiftUsed = 0;
    this.undoUsed = false;
    this.undoSnapshot = null;
    this.nextId = 1;
    this.guidedTile = null;
    this.lastTurnSummary = null;
    this.events = [];
  }

  getIaiCost() {
    return Math.max(MIN_IAI_COST, BASE_IAI_COST - (this.relics.moon || 0));
  }

  isIaiReady() {
    return this.iaiCharge >= this.getIaiCost();
  }

  getRelic(id) {
    return this.relics[id] || 0;
  }

  start({ mode = 'endless', seed = null, dailyKey = getDailyDateKey() } = {}) {
    this.mode = mode === 'daily' ? 'daily' : 'endless';
    this.dailyKey = dailyKey;
    const rawSeed = seed !== null && seed !== undefined
      ? Number(seed) >>> 0
      : this.mode === 'daily'
      ? hashStringSeed(`issen-pozhen-${dailyKey}`)
      : (Date.now() ^ 0x9e3779b9) >>> 0;
    this.seed = rawSeed;
    this.rng = makeRng(rawSeed);
    this.state = 'playing';
    this.wave = 1;
    this.score = 0;
    this.totalKills = 0;
    this.maxSingleKills = 0;
    this.turnNumber = 1;
    this.player = { x: 0, y: 2, hp: 3, maxHp: 3, shield: 0, facing: 0 };
    this.enemies = [];
    this.kegs = [];
    this.relics = {};
    this.draftChoices = [];
    this.iaiCharge = 4; // 1 kill away from tasting Full-Moon Iai on Wave 2!
    this.iaiArmed = false;
    this.swiftUsed = 0;
    this.undoUsed = false;
    this.undoSnapshot = null;
    this.nextId = 1;
    this.events = [];
    this.lastTurnSummary = null;
    this._spawnWave(1);
    return this;
  }

  _snapshot() {
    return {
      player: { ...this.player },
      enemies: this.enemies.map(cloneEnemy),
      kegs: this.kegs.map(cloneKeg),
      relics: { ...this.relics },
      iaiCharge: this.iaiCharge,
      iaiArmed: this.iaiArmed,
      swiftUsed: this.swiftUsed,
      score: this.score,
      totalKills: this.totalKills,
      maxSingleKills: this.maxSingleKills,
      turnNumber: this.turnNumber,
      nextId: this.nextId,
      rngState: this.rng.state,
      guidedTile: this.guidedTile ? { ...this.guidedTile } : null,
    };
  }

  _spawnWave(wave) {
    this.wave = wave;
    this.enemies = [];
    this.kegs = [];
    this.undoUsed = false;
    this.undoSnapshot = null;
    this.swiftUsed = 0;
    this.iaiArmed = false;
    this.player.shield = this.relics.aegis || 0;
    this.guidedTile = null;

    const addE = (kind, x, y) => {
      const e = createEnemy(this.nextId++, kind, x, y, wave);
      e.facing = Math.atan2(this.player.y - y, this.player.x - x);
      this.enemies.push(e);
      return e;
    };
    const addK = (x, y) => {
      this.kegs.push({ id: this.nextId++, x, y, alive: true });
    };

    if (wave === 1 && this.mode !== 'daily') {
      // Handcrafted 1-click board-wipe opening!
      this.player.x = 0;
      this.player.y = 2;
      this.player.facing = 0;
      addE('ronin', 2, 2);
      addK(4, 2);
      addE('ronin', 4, 1);
      addE('ronin', 4, 3);
      addE('archer', 5, 2);
      this.guidedTile = { x: 6, y: 2, label: '点此一闪' };
    } else if (wave === 2 && this.mode !== 'daily') {
      // Handcrafted knockback-into-keg introduction!
      this.player.x = 1;
      this.player.y = 2;
      this.player.facing = 0;
      addE('warden', 4, 2);
      addK(5, 2);
      addE('ronin', 5, 1);
      addE('ronin', 5, 3);
      addE('lancer', 6, 2);
      this.guidedTile = { x: 3, y: 2, label: '停此震退' };
    } else {
      this._generateProceduralWave(wave, addE, addK);
    }

    // Assign fair opening intents (never lock a lethal attack directly onto player unless dodgeable,
    // and prefer archers aiming cleanly for dramatic tension)
    const reserved = new Set();
    for (const e of this.enemies) {
      chooseNextIntent(e, this.enemies, this.kegs, this.player, reserved);
    }

    // Ensure at least 2 safe reachable tiles exist on wave start
    this._ensureFairOpening();
    this.events.push({ type: 'wave_start', wave, boss: wave % 5 === 0 });
  }

  _generateProceduralWave(wave, addE, addK) {
    const isBoss = wave % 5 === 0;
    const freeCells = [];
    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const d = Math.abs(x - this.player.x) + Math.abs(y - this.player.y);
        if (d >= 2) freeCells.push({ x, y });
      }
    }
    const takeCell = (predicate = null) => {
      const pool = predicate ? freeCells.filter(predicate) : freeCells;
      if (pool.length === 0) return null;
      const chosen = this.rng.pick(pool);
      const idx = freeCells.indexOf(chosen);
      if (idx >= 0) freeCells.splice(idx, 1);
      return chosen;
    };

    // Place 2 powder kegs in juicy interior positions (not touching player)
    const kegCount = isBoss ? 2 : wave >= 6 ? 2 : this.rng.next() < 0.7 ? 2 : 1;
    for (let i = 0; i < kegCount; i++) {
      const c = takeCell((p) => p.x >= 1 && p.x <= GRID_W - 2 && p.y >= 1 && p.y <= GRID_H - 2);
      if (c) addK(c.x, c.y);
    }

    if (isBoss) {
      // Place Boss far from player
      const bossCell = takeCell((p) => Math.abs(p.x - this.player.x) + Math.abs(p.y - this.player.y) >= 4) || takeCell();
      if (bossCell) addE('oni', bossCell.x, bossCell.y);
    }

    const total = isBoss ? Math.min(5, 2 + Math.floor(wave / 5)) : Math.min(9, 4 + Math.floor(wave * 0.65));
    for (let i = 0; i < total; i++) {
      const r = this.rng.next();
      let kind = 'ronin';
      if (wave >= 3 && r < 0.24) kind = 'archer';
      else if (wave >= 2 && r < 0.44) kind = 'warden';
      else if (wave >= 4 && r < 0.64) kind = 'lancer';

      // Bias some enemies near kegs so tactical chain reactions stay common & joyful!
      const keg = this.kegs.length ? this.kegs[i % this.kegs.length] : null;
      const c =
        (keg && i < 2 && takeCell((p) => Math.abs(p.x - keg.x) <= 1 && Math.abs(p.y - keg.y) <= 1)) ||
        (kind === 'archer' && takeCell((p) => Math.abs(p.x - this.player.x) + Math.abs(p.y - this.player.y) >= 3)) ||
        takeCell();
      if (c) addE(kind, c.x, c.y);
    }
  }

  _ensureFairOpening() {
    const moves = this.getValidMoves(false);
    const safeMoves = moves.filter((m) => !this.isTileThreatened(m.x, m.y));
    if (safeMoves.length > 0) return;
    // Calm the first attacker into a wait so player is never checkmated on spawn
    const attacker = this.enemies.find((e) => e.intent?.type === 'attack');
    if (attacker) attacker.intent = { type: 'wait', cells: [] };
  }

  isTileThreatened(x, y) {
    for (const e of this.enemies) {
      if (!e.alive || e.intent?.type !== 'attack') continue;
      if (e.intent.cells.some((c) => c.x === x && c.y === y)) return true;
    }
    return false;
  }

  canMoveTo(tx, ty, useIai = this.iaiArmed) {
    if (this.state !== 'playing') return false;
    if (!inBounds(tx, ty)) return false;
    if (tx === this.player.x && ty === this.player.y) return false;
    if (enemyAt(this.enemies, tx, ty)) return false;
    if (kegAt(this.kegs, tx, ty)) return false;
    if (useIai && this.isIaiReady()) return true;
    return isQueenLine(this.player.x, this.player.y, tx, ty);
  }

  getValidMoves(useIai = this.iaiArmed) {
    if (this.state !== 'playing') return [];
    const list = [];
    const armed = Boolean(useIai && this.isIaiReady());
    if (armed) {
      for (let y = 0; y < GRID_H; y++) {
        for (let x = 0; x < GRID_W; x++) {
          if (this.canMoveTo(x, y, true)) list.push({ x, y });
        }
      }
      return list;
    }
    for (const d of ALL_DIRS) {
      let cx = this.player.x + d.x;
      let cy = this.player.y + d.y;
      while (inBounds(cx, cy)) {
        if (!enemyAt(this.enemies, cx, cy) && !kegAt(this.kegs, cx, cy)) {
          list.push({ x: cx, y: cy });
        }
        cx += d.x;
        cy += d.y;
      }
    }
    return list;
  }

  toggleIai() {
    if (this.state !== 'playing' || !this.isIaiReady()) return false;
    this.iaiArmed = !this.iaiArmed;
    return this.iaiArmed;
  }

  previewMove(tx, ty, useIai = this.iaiArmed) {
    const armed = Boolean(useIai && this.isIaiReady());
    if (!this.canMoveTo(tx, ty, armed)) return null;
    return simulatePlayerMove(this._snapshot(), tx, ty, armed);
  }

  executeMove(tx, ty, useIai = this.iaiArmed) {
    const armed = Boolean(useIai && this.isIaiReady());
    if (!this.canMoveTo(tx, ty, armed)) return null;

    if (!this.undoUsed) {
      this.undoSnapshot = this._snapshot();
    }

    const res = simulatePlayerMove(this._snapshot(), tx, ty, armed);
    this.player = res.player;
    this.player.facing = Math.atan2(ty - res.fromY, tx - res.fromX);
    this.enemies = res.enemies;
    this.kegs = res.kegs;
    this.nextId = res.nextId;
    this.iaiCharge = res.iaiCharge;
    this.iaiArmed = false;
    this.swiftUsed = res.swiftUsed;
    this.score += res.scoreGain;
    this.totalKills += res.kills;
    if (res.kills > this.maxSingleKills) this.maxSingleKills = res.kills;
    this.guidedTile = null;

    const turnEvents = [...res.events];
    let friendlyKills = 0;

    if (res.waveCleared) {
      turnEvents.push({ type: 'wave_clear', wave: this.wave, kills: res.kills });
      this._openDraft();
    } else if (res.bonusTurn) {
      turnEvents.push({ type: 'bonus_turn', kills: res.kills });
      // Enemies freeze in awe while player strikes again!
    } else {
      const enemyOut = this._resolveEnemyTurn();
      turnEvents.push(...enemyOut.events);
      friendlyKills = enemyOut.friendlyKills;
      if (this.player.hp <= 0) {
        this.state = 'gameover';
        turnEvents.push({ type: 'gameover', wave: this.wave, score: this.score });
      } else if (this.enemies.filter((e) => e.alive).length === 0) {
        // Enemy friendly-fire cleared the wave!
        this.score += 200;
        turnEvents.push({ type: 'wave_clear', wave: this.wave, kills: res.kills + friendlyKills });
        this._openDraft();
      } else {
        this.swiftUsed = 0;
        this.turnNumber += 1;
      }
    }

    this.lastTurnSummary = {
      kills: res.kills + friendlyKills,
      friendlyKills,
      bonusTurn: res.bonusTurn,
      waveCleared: res.waveCleared || this.state === 'draft',
      kegChains: res.kegChains,
      wallSlams: res.wallSlams,
      collisions: res.collisions,
      scoreGain: res.scoreGain,
      useIai: armed,
    };

    this.events.push(...turnEvents);
    return { ...this.lastTurnSummary, events: turnEvents };
  }

  _resolveEnemyTurn() {
    const events = [];
    let friendlyKills = 0;
    const baseDelay = 0.22;
    const blastStack = this.relics.blast || 0;
    const kegDmg = 2 + blastStack * 2;
    const kegQueue = [];

    const hurtPlayer = (amount, source, delay) => {
      if (this.player.shield > 0) {
        this.player.shield -= 1;
        events.push({ type: 'shield_block', x: this.player.x, y: this.player.y, sourceId: source.id, delay });
        return;
      }
      this.player.hp = Math.max(0, this.player.hp - amount);
      events.push({ type: 'player_hurt', x: this.player.x, y: this.player.y, amount, sourceId: source.id, delay });
    };

    const killByFriendly = (victim, delay) => {
      if (!victim.alive) return;
      victim.alive = false;
      victim.hp = 0;
      friendlyKills += 1;
      this.totalKills += 1;
      this.score += 180;
      this.iaiCharge = Math.min(this.getIaiCost(), this.iaiCharge + 1);
      events.push({
        type: 'kill',
        id: victim.id,
        kind: victim.kind,
        x: victim.x,
        y: victim.y,
        cause: 'friendly',
        delay,
        cutAngle: 0,
        facing: victim.facing || 0,
      });
    };

    const drainKegs = () => {
      let guard = 0;
      while (kegQueue.length > 0 && guard < 20) {
        guard += 1;
        const { keg, delay } = kegQueue.shift();
        const blastCells = getKegBlastCells(keg.x, keg.y, blastStack);
        events.push({ type: 'keg_boom', id: keg.id, x: keg.x, y: keg.y, cells: blastCells, delay });
        for (const c of blastCells) {
          const ok = kegAt(this.kegs, c.x, c.y);
          if (ok) {
            ok.alive = false;
            kegQueue.push({ keg: ok, delay: delay + 0.08 });
          }
          const foe = enemyAt(this.enemies, c.x, c.y);
          if (foe) {
            foe.hp -= kegDmg;
            if (foe.hp <= 0) killByFriendly(foe, delay + 0.02);
            else events.push({ type: 'hit', id: foe.id, x: foe.x, y: foe.y, amount: kegDmg, cause: 'keg', delay: delay + 0.02 });
          }
        }
      }
    };

    // Phase A: Execute telegraphed attacks
    let attackIdx = 0;
    for (const e of [...this.enemies]) {
      if (!e.alive || e.intent?.type !== 'attack') continue;
      recomputeEnemyAttackCells(e, this.enemies, this.kegs, this.player);
      const delay = baseDelay + attackIdx * 0.08;
      attackIdx += 1;
      const cells = e.intent.cells;
      events.push({
        type: 'enemy_attack',
        id: e.id,
        kind: e.intent.kind,
        fromX: e.x,
        fromY: e.y,
        cells: cells.map((c) => ({ ...c })),
        delay,
      });
      if (e.intent.kind === 'arrow') {
        const tip = cells[cells.length - 1];
        if (tip) {
          if (this.player.x === tip.x && this.player.y === tip.y) {
            hurtPlayer(e.intent.damage, e, delay + 0.03);
          } else {
            const vk = kegAt(this.kegs, tip.x, tip.y);
            if (vk) {
              vk.alive = false;
              kegQueue.push({ keg: vk, delay: delay + 0.04 });
            } else {
              const victim = enemyAt(this.enemies, tip.x, tip.y, e.id);
              if (victim) {
                victim.hp -= 1;
                if (victim.hp <= 0) killByFriendly(victim, delay + 0.03);
                else events.push({ type: 'hit', id: victim.id, x: victim.x, y: victim.y, amount: 1, cause: 'friendly', delay: delay + 0.03 });
              }
            }
          }
        }
      } else {
        for (const c of cells) {
          if (this.player.x === c.x && this.player.y === c.y) {
            hurtPlayer(e.intent.damage, e, delay + 0.03);
          }
          const vk = kegAt(this.kegs, c.x, c.y);
          if (vk) {
            vk.alive = false;
            kegQueue.push({ keg: vk, delay: delay + 0.04 });
          }
          if (e.intent.kind === 'lunge' || e.intent.kind === 'boss_cross' || e.intent.kind === 'boss_diag') {
            const victim = enemyAt(this.enemies, c.x, c.y, e.id);
            if (victim) {
              victim.hp -= 1;
              if (victim.hp <= 0) killByFriendly(victim, delay + 0.03);
              else events.push({ type: 'hit', id: victim.id, x: victim.x, y: victim.y, amount: 1, cause: 'friendly', delay: delay + 0.03 });
            }
          }
        }
      }
      e.turnCount = (e.turnCount || 0) + 1;
      drainKegs();
    }

    // Phase B: Execute telegraphed moves
    const moveDelay = baseDelay + attackIdx * 0.08 + 0.04;
    for (const e of this.enemies) {
      if (!e.alive || e.intent?.type !== 'move' || !e.intent.to) continue;
      const { x, y } = e.intent.to;
      if (inBounds(x, y) && !isOccupied(this.enemies, this.kegs, this.player, x, y)) {
        events.push({ type: 'enemy_move', id: e.id, fromX: e.x, fromY: e.y, toX: x, toY: y, delay: moveDelay });
        e.x = x;
        e.y = y;
      }
      e.turnCount = (e.turnCount || 0) + 1;
    }

    // Boss periodically drops a fresh powder keg so boss battles stay explosive
    for (const e of this.enemies) {
      if (e.alive && e.kind === 'oni' && e.turnCount % 2 === 0 && this.kegs.filter((k) => k.alive).length < 2) {
        const spots = [];
        for (let y = 1; y < GRID_H - 1; y++) {
          for (let x = 1; x < GRID_W - 1; x++) {
            if (!isOccupied(this.enemies, this.kegs, this.player, x, y)) spots.push({ x, y });
          }
        }
        if (spots.length) {
          const spot = this.rng.pick(spots);
          const nk = { id: this.nextId++, x: spot.x, y: spot.y, alive: true };
          this.kegs.push(nk);
          events.push({ type: 'keg_spawn', id: nk.id, x: spot.x, y: spot.y, delay: moveDelay + 0.05 });
        }
      }
    }

    this.enemies = this.enemies.filter((e) => e.alive);
    this.kegs = this.kegs.filter((k) => k.alive);

    // Phase C: Telegraph next turn intents (never strikes immediately)
    if (this.player.hp > 0) {
      const reserved = new Set();
      for (const e of this.enemies) {
        chooseNextIntent(e, this.enemies, this.kegs, this.player, reserved);
      }
      this._ensureFairOpening();
    }

    return { events, friendlyKills };
  }

  undo() {
    if (this.state !== 'playing' || this.undoUsed || !this.undoSnapshot) return false;
    const s = this.undoSnapshot;
    this.player = { ...s.player };
    this.enemies = s.enemies.map(cloneEnemy);
    this.kegs = s.kegs.map(cloneKeg);
    this.relics = { ...s.relics };
    this.iaiCharge = s.iaiCharge;
    this.iaiArmed = false;
    this.swiftUsed = s.swiftUsed;
    this.score = s.score;
    this.totalKills = s.totalKills;
    this.maxSingleKills = s.maxSingleKills;
    this.turnNumber = s.turnNumber;
    this.nextId = s.nextId;
    this.rng.state = s.rngState;
    this.guidedTile = s.guidedTile ? { ...s.guidedTile } : null;
    this.undoUsed = true;
    this.undoSnapshot = null;
    return true;
  }

  _openDraft() {
    // Reward boss victory with +1 HP immediately
    if (this.wave % 5 === 0 && this.player.hp < this.player.maxHp) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 1);
    }
    const pool = TACTICS_RELICS.filter((r) => (this.relics[r.id] || 0) < r.maxStack);
    if (pool.length === 0) {
      this.state = 'playing';
      this._spawnWave(this.wave + 1);
      return;
    }
    const picks = [];
    const bag = [...pool];
    while (picks.length < 3 && bag.length > 0) {
      const idx = Math.floor(this.rng.next() * bag.length);
      picks.push(bag.splice(idx, 1)[0]);
    }
    this.draftChoices = picks;
    this.state = 'draft';
  }

  chooseRelic(id) {
    if (this.state !== 'draft') return false;
    const def = this.draftChoices.find((r) => r.id === id);
    if (!def) return false;
    const nextStack = (this.relics[id] || 0) + 1;
    this.relics[id] = nextStack;

    if (id === 'moon') {
      const cost = this.getIaiCost();
      this.iaiCharge = nextStack >= 2 ? cost : Math.min(cost, this.iaiCharge + 2);
    } else if (id === 'seal') {
      this.player.maxHp = Math.min(MAX_HP_CAP, this.player.maxHp + 1);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + (nextStack >= 2 ? 2 : 1));
    } else if (id === 'blast' && nextStack >= 2) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 1);
    }

    this.draftChoices = [];
    this.state = 'playing';
    this._spawnWave(this.wave + 1);
    return true;
  }

  drainEvents() {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  getRank() {
    if (this.wave >= 16) return '无双剑圣';
    if (this.wave >= 11) return '斩鬼宗师';
    if (this.wave >= 6) return '破阵名剑';
    if (this.wave >= 3) return '游侠浪人';
    return '初刃见习';
  }
}
