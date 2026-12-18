/**
 * 《星核弹射 · STAR CORE BREAKER》纯确定性物理弹射肉鸽引擎
 * 零 DOM 依赖，支持 Node 单元测试、固定步长子步碰撞、精确折线瞄准预览、连锁爆破与超频构筑。
 */

export const COLS = 7;
export const ROWS = 9;
export const CELL = 80;
export const BOARD_W = COLS * CELL; // 560
export const BOARD_H = ROWS * CELL; // 720
export const BLOCK_PAD = 6;
export const BALL_R = 8.5;
export const LAUNCH_Y = BOARD_H - 28; // 692
export const FLOOR_Y = BOARD_H - 10; // 710
export const BALL_SPEED = 980;
export const FIRE_INTERVAL = 0.044;
export const MIN_ANGLE = 0.16; // ~9.2 deg above horizontal
export const MAX_ACTIVE_BALLS = 140;
export const OVERDRIVE_COST = 35;
export const MAX_SHIELDS = 6;

export const STARTER_CORES = Object.freeze([
  Object.freeze({
    id: 'fury',
    name: '狂袭',
    summary: '6 星核 · 碎块溅射 +1',
    balls: 6,
    shields: 3,
    baseDmg: 1,
    splash: 1,
    pierceEvery: 0,
    bumperCharges: 0,
  }),
  Object.freeze({
    id: 'overclock',
    name: '超频',
    summary: '7 星核 · 每第 5 颗穿刺',
    balls: 7,
    shields: 3,
    baseDmg: 1,
    splash: 0,
    pierceEvery: 5,
    bumperCharges: 0,
  }),
  Object.freeze({
    id: 'bastion',
    name: '磐石',
    summary: '5 星核 · 4 护盾 · 反弹 4 球',
    balls: 5,
    shields: 4,
    baseDmg: 1,
    splash: 0,
    pierceEvery: 0,
    bumperCharges: 4,
  }),
]);

export const BREAKER_UPGRADES = Object.freeze([
  Object.freeze({
    id: 'salvo',
    seal: '扩',
    name: '齐射扩容',
    desc: '立刻永久增加 4 颗星核。',
    maxStack: 4,
  }),
  Object.freeze({
    id: 'heavy',
    seal: '重',
    name: '重锤核心',
    desc: '所有星核基础伤害 +1。',
    maxStack: 4,
  }),
  Object.freeze({
    id: 'pierce',
    seal: '穿',
    name: '破甲穿刺',
    desc: '每第 4 颗化为金弹，穿透首个方块不反弹（叠层缩短间隔）。',
    maxStack: 3,
  }),
  Object.freeze({
    id: 'fission',
    seal: '裂',
    name: '裂变首弹',
    desc: '每轮前 3 颗星核首次命中时分裂为 2 颗。',
    maxStack: 3,
  }),
  Object.freeze({
    id: 'splash',
    seal: '爆',
    name: '爆裂余波',
    desc: '击碎方块时向四周 3×3 溅射 +2 伤害。',
    maxStack: 3,
  }),
  Object.freeze({
    id: 'frenzy',
    seal: '狂',
    name: '连击狂热',
    desc: '单轮连击每满 25 次，本轮星核伤害 +1。',
    maxStack: 3,
  }),
  Object.freeze({
    id: 'bumper',
    seal: '盾',
    name: '应急弹板',
    desc: '底线展开能量盾，反弹每轮最先落下的 5 颗星核。',
    maxStack: 3,
  }),
  Object.freeze({
    id: 'frost',
    seal: '霜',
    name: '寒霜核心',
    desc: '命中方块有 22% 概率冻结，使其本轮不下沉。',
    maxStack: 2,
  }),
  Object.freeze({
    id: 'orbital',
    seal: '雷',
    name: '轨道雷击',
    desc: '单轮击碎 6 个方块后，降下 3 道 6 伤天雷打击高血目标。',
    maxStack: 3,
  }),
]);

export const BREAKER_UPGRADE_MAP = Object.freeze(
  Object.fromEntries(BREAKER_UPGRADES.map((u) => [u.id, u]))
);

export function getDailyKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(lo, hi) {
      return lo + Math.floor(this.next() * (hi - lo + 1));
    },
    pick(arr) {
      return arr[Math.floor(this.next() * arr.length)];
    },
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function blockRect(b) {
  const x = b.col * CELL + BLOCK_PAD;
  const y = b.row * CELL + BLOCK_PAD + (b.offsetY || 0);
  const w = b.w * CELL - BLOCK_PAD * 2;
  const h = b.h * CELL - BLOCK_PAD * 2;
  return { x, y, w, h, cx: x + w * 0.5, cy: y + h * 0.5 };
}

export function nodeCenter(n) {
  return {
    x: (n.col + 0.5) * CELL,
    y: (n.row + 0.5) * CELL + (n.offsetY || 0),
    r: n.kind === 'orb' ? 18 : 22,
  };
}

function clampAimAngle(angle) {
  // Aiming upward means angle in [-PI + MIN_ANGLE, -MIN_ANGLE]
  const lo = -Math.PI + MIN_ANGLE;
  const hi = -MIN_ANGLE;
  return clamp(angle, lo, hi);
}

/**
 * Exact ray-vs-expanded-AABB intersection for crisp single-bounce aim line preview.
 */
function rayAABB(ox, oy, dx, dy, rx, ry, rw, rh) {
  const minX = rx;
  const maxX = rx + rw;
  const minY = ry;
  const maxY = ry + rh;
  let tmin = 0;
  let tmax = 4000;
  let nx = 0;
  let ny = 0;

  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = s; ny = 0; }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = s; }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (tmin <= 0.5) return null;
  return { t: tmin, x: ox + dx * tmin, y: oy + dy * tmin, nx, ny };
}

function distPointToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-8) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

function distPointToRect(px, py, r) {
  const cx = clamp(px, r.x, r.x + r.w);
  const cy = clamp(py, r.y, r.y + r.h);
  return Math.hypot(px - cx, py - cy);
}

function findBlockAtPreviewPoint(blocks, pt, pad) {
  let closest = null;
  let bestDist = Infinity;
  for (const b of blocks) {
    if (!b.alive) continue;
    const r = blockRect(b);
    if (
      pt.x >= r.x - pad - 1.5 &&
      pt.x <= r.x + r.w + pad + 1.5 &&
      pt.y >= r.y - pad - 1.5 &&
      pt.y <= r.y + r.h + pad + 1.5
    ) {
      const d = distPointToRect(pt.x, pt.y, r);
      if (d < bestDist) {
        bestDist = d;
        closest = b;
      }
    }
  }
  return closest;
}

export class BreakerGame {
  constructor() {
    this.mode = 'endless';
    this.dailyKey = getDailyKey();
    this.coreId = 'fury';
    this.rng = makeRng(1);
    this.state = 'title'; // 'title' | 'aim' | 'firing' | 'advancing' | 'draft' | 'gameover'
    this.wave = 1;
    this.score = 0;
    this.totalShatters = 0;
    this.maxCombo = 0;
    this.ballCount = 6;
    this.shields = 3;
    this.maxShields = MAX_SHIELDS;
    this.baseDmg = 1;
    this.splash = 0;
    this.pierceEvery = 0;
    this.baseBumperCharges = 0;
    this.bumperLeft = 0;
    this.upgrades = {};
    this.draftChoices = [];
    this.turretX = BOARD_W * 0.5;
    this.nextTurretX = null;
    this.aimAngle = -Math.PI * 0.5;
    this.guidedTarget = null;
    this.lockedTarget = null;
    this.speedMult = 1;
    this.autoBoosted = false;
    this.overdriveCharge = 0;
    this.overdriveArmed = false;
    this.volleyOverdrive = false;
    this.volleyTime = 0;
    this.volleyCombo = 0;
    this.volleyShatters = 0;
    this.volleyOrbitalUsed = false;
    this.ballsToFire = 0;
    this.firedIndex = 0;
    this.fireTimer = 0;
    this.fireAngle = -Math.PI * 0.5;
    this.balls = [];
    this.blocks = [];
    this.nodes = [];
    this.events = [];
    this.nextId = 1;
    this.advanceTimer = 0;
    this.recalling = false;
  }

  isOverdriveReady() {
    return this.overdriveCharge >= OVERDRIVE_COST;
  }

  getUpgrade(id) {
    return this.upgrades[id] || 0;
  }

  getEffectivePierceEvery() {
    const up = this.getUpgrade('pierce');
    if (up <= 0) return this.pierceEvery;
    const base = this.pierceEvery > 0 ? Math.min(this.pierceEvery, 4) : 4;
    return Math.max(2, base - (up - 1));
  }

  getFrenzyBonus() {
    const up = this.getUpgrade('frenzy');
    if (up <= 0) return 0;
    return Math.floor(this.volleyCombo / 25) * up;
  }

  start({ coreId = 'fury', mode = 'endless', seed = null, dailyKey = getDailyKey() } = {}) {
    const core = STARTER_CORES.find((c) => c.id === coreId) || STARTER_CORES[0];
    this.coreId = core.id;
    this.mode = mode === 'daily' ? 'daily' : 'endless';
    this.dailyKey = dailyKey;
    const rawSeed = seed !== null && seed !== undefined
      ? Number(seed) >>> 0
      : this.mode === 'daily'
      ? hashSeed(`star-core-breaker-${dailyKey}`)
      : (Date.now() ^ 0x517cc1b7) >>> 0;
    this.rng = makeRng(rawSeed);
    this.state = 'aim';
    this.wave = 1;
    this.score = 0;
    this.totalShatters = 0;
    this.maxCombo = 0;
    this.ballCount = core.balls;
    this.shields = core.shields;
    this.baseDmg = core.baseDmg;
    this.splash = core.splash;
    this.pierceEvery = core.pierceEvery;
    this.baseBumperCharges = core.bumperCharges;
    this.bumperLeft = core.bumperCharges;
    this.upgrades = {};
    this.draftChoices = [];
    this.turretX = BOARD_W * 0.5;
    this.nextTurretX = null;
    this.aimAngle = -Math.PI * 0.5;
    this.speedMult = 1;
    this.autoBoosted = false;
    this.overdriveCharge = 0;
    this.overdriveArmed = false;
    this.volleyOverdrive = false;
    this.volleyTime = 0;
    this.volleyCombo = 0;
    this.volleyShatters = 0;
    this.volleyOrbitalUsed = false;
    this.ballsToFire = 0;
    this.firedIndex = 0;
    this.fireTimer = 0;
    this.balls = [];
    this.blocks = [];
    this.nodes = [];
    this.events = [];
    this.nextId = 1;
    this.recalling = false;
    this.guidedTarget = null;
    this.lockedTarget = null;
    this._spawnWave(1, true);
    return this;
  }

  _addBlock(col, row, hp, { kind = 'armor', w = 1, h = 1 } = {}) {
    const val = Math.max(1, Math.round(hp));
    const b = {
      id: this.nextId++,
      kind,
      col,
      row,
      w,
      h,
      hp: val,
      maxHp: val,
      alive: true,
      frozen: false,
      flash: 0,
      recoil: 0,
      offsetY: 0,
    };
    this.blocks.push(b);
    return b;
  }

  _addNode(col, row, kind) {
    const n = {
      id: this.nextId++,
      kind,
      col,
      row,
      alive: true,
      triggered: 0,
      hitBalls: new Set(),
      pulse: 0,
      offsetY: 0,
    };
    this.nodes.push(n);
    return n;
  }

  _spawnWave(wave, initial = false) {
    if (wave === 1 && initial && this.mode !== 'daily') {
      // Handcrafted explosive Shot #1: aim straight/slightly right into laser_h -> nova bomb!
      this._addBlock(1, 2, 2);
      this._addBlock(2, 2, 3);
      this._addBlock(3, 2, 2, { kind: 'bomb' });
      this._addBlock(4, 2, 3);
      this._addBlock(5, 2, 2);
      this._addBlock(1, 3, 2);
      this._addBlock(2, 3, 2);
      this._addNode(3, 3, 'laser_h');
      this._addBlock(4, 3, 2);
      this._addNode(5, 3, 'orb');
      this.guidedTarget = { x: 3.5 * CELL, y: 2.5 * CELL };
      this.aimAngle = clampAimAngle(Math.atan2(this.guidedTarget.y - LAUNCH_Y, this.guidedTarget.x - this.turretX));
      return;
    }

    const row = 1;
    const occupied = new Set();
    for (const b of this.blocks) {
      if (!b.alive) continue;
      for (let dc = 0; dc < b.w; dc++) {
        for (let dr = 0; dr < b.h; dr++) {
          if (b.row + dr === row) occupied.add(b.col + dc);
        }
      }
    }

    const isBoss = wave % 10 === 0;
    const baseHp = Math.max(2, Math.round(wave * 1.15 + this.ballCount * 0.42));

    if (isBoss) {
      // Clear overlap at center 3x2 if any frozen block remains
      this.blocks = this.blocks.filter(
        (b) => !(b.col < 5 && b.col + b.w > 2 && b.row < 3 && b.row + b.h > 1)
      );
      this.nodes = this.nodes.filter(
        (n) => !(n.col >= 2 && n.col <= 4 && n.row >= 1 && n.row <= 2)
      );
      const bossHp = Math.max(30, Math.round(this.ballCount * 5.2 + wave * 4));
      this._addBlock(2, 1, bossHp, { kind: 'boss', w: 3, h: 2 });
      occupied.add(2); occupied.add(3); occupied.add(4);
      // Flanking bomb & orb for dramatic weak-point burst
      if (!occupied.has(1)) { this._addBlock(1, 1, Math.max(2, Math.round(baseHp * 0.5)), { kind: 'bomb' }); occupied.add(1); }
      if (!occupied.has(5)) { this._addNode(5, 1, 'orb'); occupied.add(5); }
      this.events.push({ type: 'boss_spawn', wave });
      return;
    }

    const freeCols = [];
    for (let c = 0; c < COLS; c++) {
      if (!occupied.has(c)) freeCols.push(c);
    }
    const takeCol = () => {
      if (freeCols.length === 0) return -1;
      const idx = Math.floor(this.rng.next() * freeCols.length);
      return freeCols.splice(idx, 1)[0];
    };

    // Always spawn 1 guaranteed +1 Orb capsule so players feel growing power every single turn!
    const orbCol = takeCol();
    if (orbCol >= 0) this._addNode(orbCol, row, 'orb');

    // High chance of a fun interactive toy (laser, splitter, or ×2 amplifier)
    if (freeCols.length > 2 && (wave <= 3 || this.rng.next() < 0.72)) {
      const toyCol = takeCol();
      const roll = this.rng.next();
      const toy = roll < 0.34 ? 'laser_h' : roll < 0.62 ? 'laser_v' : roll < 0.82 ? 'split' : 'amp';
      if (toyCol >= 0) this._addNode(toyCol, row, toy);
    }

    // Spawn 3–5 blocks (always leaving at least 1 gap column for clever bank shots!)
    const blockCount = Math.min(freeCols.length - (freeCols.length >= 4 ? 1 : 0), this.rng.int(3, Math.min(5, 3 + Math.floor(wave / 4))));
    let spawnedBomb = false;
    for (let i = 0; i < blockCount; i++) {
      const c = takeCol();
      if (c < 0) break;
      const isBomb = !spawnedBomb && this.rng.next() < 0.24;
      if (isBomb) spawnedBomb = true;
      const variance = 0.8 + this.rng.next() * 0.45;
      const hp = isBomb ? Math.max(1, Math.round(baseHp * 0.45)) : Math.max(1, Math.round(baseHp * variance));
      this._addBlock(c, row, hp, { kind: isBomb ? 'bomb' : 'armor' });
    }
  }

  setAimPoint(x, y, { snap = true } = {}) {
    if (this.state !== 'aim') return this.aimAngle;
    const raw = Math.atan2(y - LAUNCH_Y, x - this.turretX);
    if (snap) {
      const snapped = this.snapAimAngle(raw);
      this.aimAngle = snapped.angle;
      this.lockedTarget = snapped.lockedTarget;
    } else {
      this.aimAngle = clampAimAngle(raw);
      this.lockedTarget = null;
    }
    return this.aimAngle;
  }

  setAimAngle(angle) {
    if (this.state !== 'aim') return this.aimAngle;
    this.aimAngle = clampAimAngle(angle);
    this.lockedTarget = null;
    return this.aimAngle;
  }

  snapAimAngle(rawAngle, thresholdRad = 0.045) {
    const clamped = clampAimAngle(rawAngle);
    const tol = Math.max(0, Number(thresholdRad) || 0);
    if (tol <= 0) return { angle: clamped, lockedTarget: null };

    const lo = -Math.PI + MIN_ANGLE;
    const hi = -MIN_ANGLE;
    const pad = BALL_R * 0.88;
    const candidates = [];

    for (const n of this.nodes) {
      if (!n.alive) continue;
      if (
        n.kind !== 'laser_h' &&
        n.kind !== 'laser_v' &&
        n.kind !== 'orb' &&
        n.kind !== 'split' &&
        n.kind !== 'amp'
      ) {
        continue;
      }
      const nc = nodeCenter(n);
      const prio =
        n.kind === 'laser_h' || n.kind === 'laser_v'
          ? 5
          : n.kind === 'orb'
          ? 4
          : n.kind === 'split'
          ? 3
          : 2;
      candidates.push({ id: n.id, kind: n.kind, x: nc.x, y: nc.y, block: null, prio });
    }

    for (const b of this.blocks) {
      if (!b.alive || b.kind !== 'bomb') continue;
      const r = blockRect(b);
      candidates.push({ id: b.id, kind: 'bomb', x: r.cx, y: r.cy, block: b, prio: 6 });
    }

    let best = null;
    for (const c of candidates) {
      const ang = Math.atan2(c.y - LAUNCH_Y, c.x - this.turretX);
      if (ang < lo - 1e-6 || ang > hi + 1e-6) continue;
      const targetAngle = clampAimAngle(ang);
      const diff = Math.abs(targetAngle - clamped);
      if (diff > tol) continue;

      const dx = Math.cos(targetAngle);
      const dy = Math.sin(targetAngle);
      let maxClearT = Math.hypot(c.x - this.turretX, c.y - LAUNCH_Y) - 2;
      if (c.block) {
        const br = blockRect(c.block);
        const selfHit = rayAABB(
          this.turretX,
          LAUNCH_Y,
          dx,
          dy,
          br.x - pad,
          br.y - pad,
          br.w + pad * 2,
          br.h + pad * 2
        );
        if (!selfHit) continue;
        maxClearT = selfHit.t - 0.5;
      }

      let occluded = false;
      for (const b of this.blocks) {
        if (!b.alive || (c.block && b.id === c.block.id)) continue;
        const r = blockRect(b);
        const hit = rayAABB(
          this.turretX,
          LAUNCH_Y,
          dx,
          dy,
          r.x - pad,
          r.y - pad,
          r.w + pad * 2,
          r.h + pad * 2
        );
        if (hit && hit.t < maxClearT) {
          occluded = true;
          break;
        }
      }
      if (occluded) continue;

      if (
        !best ||
        diff < best.diff - 1e-4 ||
        (Math.abs(diff - best.diff) <= 1e-4 && c.prio > best.prio)
      ) {
        best = {
          diff,
          prio: c.prio,
          angle: targetAngle,
          lockedTarget: {
            id: c.id,
            kind: c.kind,
            x: c.x,
            y: c.y,
            angle: targetAngle,
          },
        };
      }
    }

    if (!best) return { angle: clamped, lockedTarget: null };
    return { angle: best.angle, lockedTarget: best.lockedTarget };
  }

  toggleOverdrive() {
    if (this.state !== 'aim' || !this.isOverdriveReady()) return false;
    this.overdriveArmed = !this.overdriveArmed;
    return this.overdriveArmed;
  }

  cycleSpeed() {
    this.autoBoosted = false;
    this.speedMult = this.speedMult === 1 ? 2 : this.speedMult === 2 ? 3 : 1;
    return this.speedMult;
  }

  computeAimPreview(angle = this.aimAngle) {
    const a = clampAimAngle(angle);
    let ox = this.turretX;
    let oy = LAUNCH_Y;
    let dx = Math.cos(a);
    let dy = Math.sin(a);
    const pad = BALL_R * 0.88;
    const pts = [{ x: ox, y: oy }];

    for (let bounce = 0; bounce < 2; bounce++) {
      let best = null;
      // Walls
      if (dx < -1e-6) {
        const t = (pad - ox) / dx;
        if (t > 0.5 && (!best || t < best.t)) best = { t, x: ox + dx * t, y: oy + dy * t, nx: 1, ny: 0 };
      } else if (dx > 1e-6) {
        const t = (BOARD_W - pad - ox) / dx;
        if (t > 0.5 && (!best || t < best.t)) best = { t, x: ox + dx * t, y: oy + dy * t, nx: -1, ny: 0 };
      }
      if (dy < -1e-6) {
        const t = (pad - oy) / dy;
        if (t > 0.5 && (!best || t < best.t)) best = { t, x: ox + dx * t, y: oy + dy * t, nx: 0, ny: 1 };
      }

      // Blocks
      for (const b of this.blocks) {
        if (!b.alive) continue;
        const r = blockRect(b);
        const hit = rayAABB(ox, oy, dx, dy, r.x - pad, r.y - pad, r.w + pad * 2, r.h + pad * 2);
        if (hit && (!best || hit.t < best.t)) best = hit;
      }

      if (!best) break;
      const maxSeg = bounce === 0 ? 1200 : 280;
      if (best.t > maxSeg) {
        pts.push({ x: ox + dx * maxSeg, y: oy + dy * maxSeg });
        break;
      }
      pts.push({ x: best.x, y: best.y });
      if (bounce === 0) {
        if (best.nx !== 0) dx = -dx;
        if (best.ny !== 0) dy = -dy;
        ox = best.x + dx * 0.6;
        oy = best.y + dy * 0.6;
      }
    }
    return pts;
  }

  _scoreAimTrajectory(angle) {
    const a = clampAimAngle(angle);
    const pts = this.computeAimPreview(a);
    if (pts.length < 2) {
      return { angle: a, score: 0, targetKind: 'none', targetPos: null };
    }

    const pad = BALL_R * 0.88;
    const volleyPower = Math.max(1, this.ballCount * this.baseDmg);
    let score = 0;
    let bestTag = { kind: 'none', pos: null, weight: -1 };
    const considerTag = (kind, pos, weight) => {
      if (weight > bestTag.weight) {
        bestTag = { kind, pos, weight };
      }
    };

    const seenNodeIds = new Set();
    const hitBlockIds = new Set();

    const blockUrgency = (b) => {
      const bottomRow = b.row + b.h - 1;
      if (bottomRow >= ROWS - 2) return 340; // row 7+: imminent breach
      if (bottomRow === ROWS - 3) return 195; // row 6: critical
      if (bottomRow === ROWS - 4) return 100; // row 5: approaching danger
      return bottomRow * 6;
    };

    const scoreBlockHit = (b, factor) => {
      const r = blockRect(b);
      const bottomRow = b.row + b.h - 1;
      const urg = blockUrgency(b);
      const killBonus = b.hp <= volleyPower ? 28 : 0;
      let val = 0;
      let kind = b.kind;

      if (b.kind === 'bomb') {
        let adjCount = 0;
        let adjUrg = 0;
        for (const other of this.blocks) {
          if (!other.alive || other.id === b.id) continue;
          const overlapCol = other.col <= b.col + b.w && other.col + other.w > b.col - 1;
          const overlapRow = other.row <= b.row + b.h && other.row + other.h > b.row - 1;
          if (overlapCol && overlapRow) {
            adjCount += 1;
            adjUrg = Math.max(adjUrg, blockUrgency(other));
          }
        }
        val = 240 + adjCount * 38 + Math.max(urg, adjUrg * 0.85) + killBonus;
        kind = 'bomb';
      } else if (b.kind === 'boss') {
        val = 155 + urg;
        kind = 'boss';
      } else {
        val = 60 + urg + killBonus;
        kind = bottomRow >= 5 ? 'urgent' : 'armor';
      }

      const weighted = val * factor;
      score += weighted;
      considerTag(kind, { x: r.cx, y: r.cy }, weighted);
    };

    // 1. Score special nodes traversed along primary and post-bounce preview segments
    for (let seg = 0; seg < pts.length - 1; seg++) {
      const p0 = pts[seg];
      const p1 = pts[seg + 1];
      const segFactor = seg === 0 ? 1 : 0.84;

      for (const n of this.nodes) {
        if (!n.alive || seenNodeIds.has(n.id)) continue;
        const nc = nodeCenter(n);
        const hitR = nc.r + BALL_R * 0.85;
        const dist = distPointToSegment(nc.x, nc.y, p0.x, p0.y, p1.x, p1.y);
        if (dist <= hitR) {
          seenNodeIds.add(n.id);
          const centerBonus = (1 - dist / hitR) * 18;
          let nodeVal = 0;
          if (n.kind === 'orb') {
            nodeVal = 200 + centerBonus;
          } else if (n.kind === 'laser_h') {
            let rowBlocks = 0;
            let rowUrg = 0;
            let rowBomb = 0;
            for (const b of this.blocks) {
              if (!b.alive) continue;
              if (n.row >= b.row && n.row < b.row + b.h) {
                rowBlocks += 1;
                rowUrg = Math.max(rowUrg, blockUrgency(b));
                if (b.kind === 'bomb') rowBomb += 75;
              }
            }
            nodeVal = 185 + rowBlocks * 40 + rowBomb + rowUrg * 0.9 + centerBonus;
          } else if (n.kind === 'laser_v') {
            let colBlocks = 0;
            let colUrg = 0;
            let colBomb = 0;
            for (const b of this.blocks) {
              if (!b.alive) continue;
              if (n.col >= b.col && n.col < b.col + b.w) {
                colBlocks += 1;
                colUrg = Math.max(colUrg, blockUrgency(b));
                if (b.kind === 'bomb') colBomb += 75;
              }
            }
            nodeVal = 180 + colBlocks * 40 + colBomb + colUrg * 0.9 + centerBonus;
          } else if (n.kind === 'split') {
            nodeVal = 170 + centerBonus;
          } else if (n.kind === 'amp') {
            nodeVal = 160 + centerBonus;
          }
          const weighted = nodeVal * segFactor;
          score += weighted;
          considerTag(n.kind, { x: nc.x, y: nc.y }, weighted);
        }
      }
    }

    // 2. Score block hits & back-wall / multi-target bank angles
    const p1 = pts[1];
    const b1 = findBlockAtPreviewPoint(this.blocks, p1, pad);
    const p1TopWall = !b1 && p1.y <= pad + 3;
    const p1SideWall = !b1 && (p1.x <= pad + 3 || p1.x >= BOARD_W - pad - 3);
    const hasAliveBlocks = this.blocks.some((b) => b.alive);

    if (b1) {
      hitBlockIds.add(b1.id);
      scoreBlockHit(b1, 1);
    } else if (p1TopWall && hasAliveBlocks) {
      const wallVal = 24;
      score += wallVal;
      considerTag('bank', { x: p1.x, y: p1.y }, wallVal);
    }

    if (pts.length >= 3) {
      const p2 = pts[2];
      const b2 = findBlockAtPreviewPoint(this.blocks, p2, pad);
      const p2TopWall = !b2 && p2.y <= pad + 3;

      if (b2 && !hitBlockIds.has(b2.id)) {
        hitBlockIds.add(b2.id);
        const bounceBonus = p1TopWall ? 82 : p1SideWall ? 46 : 58;
        score += bounceBonus;
        scoreBlockHit(b2, 0.8);
      } else if (p2TopWall && b1) {
        score += 52;
      } else if (p1SideWall && p2TopWall && hasAliveBlocks) {
        const pocketVal = 36;
        score += pocketVal;
        considerTag('bank', { x: p2.x, y: p2.y }, pocketVal);
      }
    }

    if (seenNodeIds.size > 0 && hitBlockIds.size > 0) {
      score += 32 * seenNodeIds.size;
    }

    return {
      angle: a,
      score: Math.round(score * 100) / 100,
      targetKind: bestTag.kind,
      targetPos: bestTag.pos,
    };
  }

  findBestAimAngle(sampleCount = 55) {
    const lo = -Math.PI + MIN_ANGLE;
    const hi = -MIN_ANGLE;
    const count = Math.max(9, Math.floor(sampleCount) || 55);
    const candidateAngles = [];

    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      candidateAngles.push(lo + (hi - lo) * t);
    }

    // Supplement grid samples with deterministic direct sightlines to priority targets
    for (const n of this.nodes) {
      if (!n.alive) continue;
      const nc = nodeCenter(n);
      const ang = Math.atan2(nc.y - LAUNCH_Y, nc.x - this.turretX);
      if (ang >= lo && ang <= hi) candidateAngles.push(ang);
    }
    for (const b of this.blocks) {
      if (!b.alive) continue;
      const bottomRow = b.row + b.h - 1;
      if (b.kind === 'bomb' || b.kind === 'boss' || bottomRow >= 5) {
        const r = blockRect(b);
        const ang = Math.atan2(r.cy - LAUNCH_Y, r.cx - this.turretX);
        if (ang >= lo && ang <= hi) candidateAngles.push(ang);
      }
    }

    let best = {
      angle: -Math.PI * 0.5,
      score: -1,
      targetKind: 'none',
      targetPos: null,
    };

    for (const angle of candidateAngles) {
      const res = this._scoreAimTrajectory(angle);
      if (
        res.score > best.score + 1e-6 ||
        (Math.abs(res.score - best.score) <= 1e-6 &&
          Math.abs(res.angle + Math.PI * 0.5) < Math.abs(best.angle + Math.PI * 0.5))
      ) {
        best = res;
      }
    }

    if (best.score <= 0) {
      return { angle: -Math.PI * 0.5, score: 0, targetKind: 'none', targetPos: null };
    }
    return best;
  }

  fire(angle = this.aimAngle) {
    if (this.state !== 'aim') return false;
    this.fireAngle = clampAimAngle(angle);
    this.aimAngle = this.fireAngle;
    this.state = 'firing';
    this.ballsToFire = this.ballCount;
    this.firedIndex = 0;
    this.fireTimer = 0;
    this.nextTurretX = null;
    this.volleyTime = 0;
    this.volleyCombo = 0;
    this.volleyShatters = 0;
    this.volleyOrbitalUsed = false;
    this.recalling = false;
    this.autoBoosted = false;
    this.guidedTarget = null;
    this.lockedTarget = null;
    this.bumperLeft = this.baseBumperCharges;
    this.volleyOverdrive = Boolean(this.overdriveArmed && this.isOverdriveReady());
    if (this.volleyOverdrive) {
      this.overdriveCharge = 0;
      this.overdriveArmed = false;
    }
    this.events.push({ type: 'volley_start', count: this.ballCount, overdrive: this.volleyOverdrive });
    this._spawnNextBall();
    return true;
  }

  _spawnNextBall() {
    if (this.ballsToFire <= 0) return;
    this.ballsToFire -= 1;
    this.firedIndex += 1;
    const pEvery = this.getEffectivePierceEvery();
    const isGoldPierce = pEvery > 0 && this.firedIndex % pEvery === 0;
    const fissionLimit = this.getUpgrade('fission') * 3;
    const mult = this.volleyOverdrive ? 2 : 1;
    const ball = {
      id: this.nextId++,
      x: this.turretX,
      y: LAUNCH_Y,
      vx: Math.cos(this.fireAngle) * BALL_SPEED,
      vy: Math.sin(this.fireAngle) * BALL_SPEED,
      dmg: this.baseDmg * mult,
      pierce: (isGoldPierce ? 1 : 0) + (this.volleyOverdrive ? 1 : 0),
      canSplit: this.firedIndex <= fissionLimit,
      amped: this.volleyOverdrive || isGoldPierce,
      isBonus: false,
      stallTime: 0,
      trail: [],
    };
    this.balls.push(ball);
    this.fireTimer = FIRE_INTERVAL;
  }

  recall() {
    if (this.state !== 'firing' || this.recalling) return false;
    this.recalling = true;
    this.ballsToFire = 0;
    if (this.nextTurretX === null) this.nextTurretX = this.turretX;
    for (const ball of this.balls) {
      const dx = this.nextTurretX - ball.x;
      const dy = LAUNCH_Y - ball.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      ball.vx = (dx / len) * 2600;
      ball.vy = (dy / len) * 2600;
    }
    return true;
  }

  _damageBlock(b, amount, source = 'ball', chainDepth = 0) {
    if (!b || !b.alive || amount <= 0) return;
    b.hp -= amount;
    b.flash = 0.11;
    b.recoil = 1;
    this.volleyCombo += 1;
    if (this.volleyCombo > this.maxCombo) this.maxCombo = this.volleyCombo;
    this.score += amount * (10 + Math.min(40, Math.floor(this.volleyCombo / 5) * 2));
    if (!this.volleyOverdrive) {
      this.overdriveCharge = Math.min(OVERDRIVE_COST, this.overdriveCharge + 1);
    }

    const r = blockRect(b);
    this.events.push({ type: 'hit', x: r.cx, y: r.cy, amount, combo: this.volleyCombo, source });

    if (source === 'ball' && b.alive && !b.frozen && b.kind !== 'boss') {
      const frost = this.getUpgrade('frost');
      if (frost > 0 && this.rng.next() < frost * 0.22) {
        b.frozen = true;
      }
    }

    if (b.hp <= 0) {
      b.alive = false;
      b.hp = 0;
      this.volleyShatters += 1;
      this.totalShatters += 1;
      this.score += b.kind === 'boss' ? 1500 : b.kind === 'bomb' ? 160 : 80;
      this.events.push({ type: 'shatter', x: r.cx, y: r.cy, w: r.w, h: r.h, kind: b.kind, maxHp: b.maxHp });

      if (b.kind === 'boss') {
        this.shields = Math.min(this.maxShields, this.shields + 1);
        this.ballCount += 3;
        this.events.push({ type: 'boss_kill', x: r.cx, y: r.cy, wave: this.wave });
      }

      if (b.kind === 'bomb' && chainDepth < 10) {
        const blastDmg = Math.max(4, Math.round(this.wave * 2.2 + this.baseDmg * 2));
        this.events.push({ type: 'bomb', x: r.cx, y: r.cy });
        for (const other of this.blocks) {
          if (!other.alive || other.id === b.id) continue;
          const overlapCol = other.col <= b.col + b.w && other.col + other.w > b.col - 1;
          const overlapRow = other.row <= b.row + b.h && other.row + other.h > b.row - 1;
          if (overlapCol && overlapRow) {
            this._damageBlock(other, blastDmg, 'bomb', chainDepth + 1);
          }
        }
      } else if (this.splash > 0 && source === 'ball' && chainDepth < 3) {
        for (const other of this.blocks) {
          if (!other.alive || other.id === b.id) continue;
          const overlapCol = other.col <= b.col + b.w && other.col + other.w > b.col - 1;
          const overlapRow = other.row <= b.row + b.h && other.row + other.h > b.row - 1;
          if (overlapCol && overlapRow) {
            this._damageBlock(other, this.splash, 'splash', chainDepth + 1);
          }
        }
      }

      const orbital = this.getUpgrade('orbital');
      if (orbital > 0 && !this.volleyOrbitalUsed && this.volleyShatters >= 6) {
        this.volleyOrbitalUsed = true;
        this._triggerOrbitalStrike(orbital);
      }
    }
  }

  _triggerOrbitalStrike(stack) {
    const strikes = 3;
    const dmg = 6 * stack;
    for (let i = 0; i < strikes; i++) {
      const living = this.blocks.filter((b) => b.alive);
      if (living.length === 0) break;
      living.sort((a, b) => b.hp - a.hp);
      const target = living[i % living.length];
      const r = blockRect(target);
      this.events.push({ type: 'orbital', x: r.cx, y: r.cy, dmg });
      this._damageBlock(target, dmg, 'orbital', 1);
    }
  }

  step(dt) {
    const rawDt = clamp(dt, 0.001, 0.05);

    // Decay block flash/recoil smoothly in all states
    for (const b of this.blocks) {
      if (b.flash > 0) b.flash = Math.max(0, b.flash - rawDt);
      if (b.recoil > 0) b.recoil = Math.max(0, b.recoil - rawDt * 8);
    }
    for (const n of this.nodes) {
      if (n.pulse > 0) n.pulse = Math.max(0, n.pulse - rawDt * 5);
    }

    if (this.state === 'advancing') {
      this.advanceTimer -= rawDt;
      const p = clamp(this.advanceTimer / 0.16, 0, 1);
      for (const b of this.blocks) {
        b.offsetY = b._dropping ? -CELL * p : 0;
      }
      for (const n of this.nodes) {
        n.offsetY = -CELL * p;
      }
      if (this.advanceTimer <= 0) {
        for (const b of this.blocks) { b.offsetY = 0; b._dropping = false; }
        for (const n of this.nodes) { n.offsetY = 0; }
        this._finishAdvance();
      }
      return;
    }

    if (this.state !== 'firing') return;

    const effectiveSpeed = this.recalling ? 1 : this.speedMult;
    const totalSim = rawDt * effectiveSpeed;
    const fixedStep = 1 / 120;
    const steps = Math.max(1, Math.min(24, Math.ceil(totalSim / fixedStep)));
    const h = totalSim / steps;

    for (let s = 0; s < steps; s++) {
      this.volleyTime += h;
      if (!this.recalling && !this.autoBoosted && this.speedMult === 1 && this.volleyTime > 7) {
        this.speedMult = 2;
        this.autoBoosted = true;
        this.events.push({ type: 'auto_speed', speedMult: 2 });
      }
      if (this.ballsToFire > 0) {
        this.fireTimer -= h;
        if (this.fireTimer <= 0) this._spawnNextBall();
      }

      for (let i = this.balls.length - 1; i >= 0; i--) {
        const ball = this.balls[i];
        ball.x += ball.vx * h;
        ball.y += ball.vy * h;

        if (this.recalling) {
          if (ball.y >= LAUNCH_Y - 12 || Math.hypot(ball.x - this.nextTurretX, ball.y - LAUNCH_Y) < 28) {
            this.balls.splice(i, 1);
          }
          continue;
        }

        // Walls
        if (ball.x - BALL_R < 0) {
          ball.x = BALL_R;
          ball.vx = Math.abs(ball.vx);
        } else if (ball.x + BALL_R > BOARD_W) {
          ball.x = BOARD_W - BALL_R;
          ball.vx = -Math.abs(ball.vx);
        }
        if (ball.y - BALL_R < 0) {
          ball.y = BALL_R;
          ball.vy = Math.abs(ball.vy);
        }

        // Prevent infinite near-horizontal bounce
        if (Math.abs(ball.vy) < 26) {
          ball.stallTime += h;
          if (ball.stallTime > 1.2) {
            ball.vy += 140;
            const len = Math.hypot(ball.vx, ball.vy);
            ball.vx = (ball.vx / len) * BALL_SPEED;
            ball.vy = (ball.vy / len) * BALL_SPEED;
            ball.stallTime = 0;
          }
        } else {
          ball.stallTime = 0;
        }

        // Bottom return / emergency bumper
        if (ball.y >= FLOOR_Y) {
          if (this.bumperLeft > 0) {
            this.bumperLeft -= 1;
            ball.y = FLOOR_Y - 2;
            ball.vy = -Math.abs(ball.vy);
            if (Math.abs(ball.vy) < 240) ball.vy = -320;
            const len = Math.hypot(ball.vx, ball.vy);
            ball.vx = (ball.vx / len) * BALL_SPEED;
            ball.vy = (ball.vy / len) * BALL_SPEED;
            this.events.push({ type: 'bumper', x: ball.x, y: FLOOR_Y, left: this.bumperLeft });
          } else {
            if (!ball.isBonus && this.nextTurretX === null) {
              this.nextTurretX = clamp(ball.x, 36, BOARD_W - 36);
            }
            this.balls.splice(i, 1);
            continue;
          }
        }

        // Special interactive nodes (pass-through)
        for (const n of this.nodes) {
          if (!n.alive || n.hitBalls.has(ball.id)) continue;
          const nc = nodeCenter(n);
          const dist = Math.hypot(ball.x - nc.x, ball.y - nc.y);
          if (dist <= nc.r + BALL_R) {
            n.hitBalls.add(ball.id);
            n.triggered += 1;
            n.pulse = 1;
            if (n.kind === 'orb') {
              n.alive = false;
              this.ballCount += 1;
              this.score += 50;
              this.events.push({ type: 'orb', x: nc.x, y: nc.y });
            } else if (n.kind === 'laser_h') {
              const dmg = ball.dmg + this.getFrenzyBonus();
              this.events.push({ type: 'laser', axis: 'h', pos: nc.y, row: n.row });
              for (const b of this.blocks) {
                if (b.alive && n.row >= b.row && n.row < b.row + b.h) {
                  this._damageBlock(b, dmg, 'laser');
                }
              }
            } else if (n.kind === 'laser_v') {
              const dmg = ball.dmg + this.getFrenzyBonus();
              this.events.push({ type: 'laser', axis: 'v', pos: nc.x, col: n.col });
              for (const b of this.blocks) {
                if (b.alive && n.col >= b.col && n.col < b.col + b.w) {
                  this._damageBlock(b, dmg, 'laser');
                }
              }
            } else if (n.kind === 'split' && this.balls.length < MAX_ACTIVE_BALLS) {
              const ang = Math.atan2(ball.vy, ball.vx) + (n.triggered % 2 === 0 ? 0.36 : -0.36);
              const spark = {
                id: this.nextId++,
                x: nc.x,
                y: nc.y,
                vx: Math.cos(ang) * BALL_SPEED,
                vy: Math.sin(ang) * BALL_SPEED,
                dmg: ball.dmg,
                pierce: 0,
                canSplit: false,
                amped: ball.amped,
                isBonus: true,
                stallTime: 0,
                trail: [],
              };
              n.hitBalls.add(spark.id);
              this.balls.push(spark);
              this.events.push({ type: 'split', x: nc.x, y: nc.y });
            } else if (n.kind === 'amp') {
              ball.dmg *= 2;
              ball.amped = true;
              this.events.push({ type: 'amp', x: nc.x, y: nc.y });
            }
          }
        }

        // Blocks (circle vs AABB)
        for (const b of this.blocks) {
          if (!b.alive) continue;
          const r = blockRect(b);
          const closestX = clamp(ball.x, r.x, r.x + r.w);
          const closestY = clamp(ball.y, r.y, r.y + r.h);
          const dx = ball.x - closestX;
          const dy = ball.y - closestY;
          const dSq = dx * dx + dy * dy;
          if (dSq <= BALL_R * BALL_R) {
            const dmg = ball.dmg + this.getFrenzyBonus();
            if (ball.pierce > 0) {
              if (!ball._pierced) ball._pierced = new Set();
              if (!ball._pierced.has(b.id)) {
                ball._pierced.add(b.id);
                ball.pierce -= 1;
                this._damageBlock(b, dmg, 'ball');
              }
            } else {
              const dist = Math.sqrt(dSq);
              if (dist > 1e-5) {
                const nx = dx / dist;
                const ny = dy / dist;
                const overlap = BALL_R - dist + 0.25;
                ball.x += nx * overlap;
                ball.y += ny * overlap;
                const dot = ball.vx * nx + ball.vy * ny;
                if (dot < 0) {
                  ball.vx -= 2 * dot * nx;
                  ball.vy -= 2 * dot * ny;
                }
              } else {
                // Inside fallback
                ball.vy = -ball.vy;
              }
              this._damageBlock(b, dmg, 'ball');

              if (ball.canSplit && this.balls.length < MAX_ACTIVE_BALLS) {
                ball.canSplit = false;
                const ang = Math.atan2(ball.vy, ball.vx) + 0.28;
                this.balls.push({
                  id: this.nextId++,
                  x: ball.x,
                  y: ball.y,
                  vx: Math.cos(ang) * BALL_SPEED,
                  vy: Math.sin(ang) * BALL_SPEED,
                  dmg: ball.dmg,
                  pierce: 0,
                  canSplit: false,
                  amped: ball.amped,
                  isBonus: true,
                  stallTime: 0,
                  trail: [],
                });
                this.events.push({ type: 'split', x: ball.x, y: ball.y });
              }
              break;
            }
          }
        }
      }

      if (this.ballsToFire <= 0 && this.balls.length === 0) {
        this._endVolley();
        break;
      }
    }

    // Record compact smooth trail points once per frame
    for (const ball of this.balls) {
      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 7) ball.trail.shift();
    }
  }

  _endVolley() {
    this.recalling = false;
    this.volleyOverdrive = false;
    this.lockedTarget = null;
    if (this.autoBoosted) {
      this.speedMult = 1;
      this.autoBoosted = false;
    }
    if (this.nextTurretX !== null) {
      this.turretX = clamp(this.nextTurretX, 36, BOARD_W - 36);
    }
    this.nextTurretX = null;

    // Remove dead blocks & consumed nodes (lasers/splitters/amps vanish if triggered this volley)
    this.blocks = this.blocks.filter((b) => b.alive);
    this.nodes = this.nodes.filter((n) => n.alive && n.triggered === 0);
    for (const n of this.nodes) n.hitBalls.clear();

    const allClear = this.blocks.length === 0;
    if (allClear) {
      this.score += 300;
      this.events.push({ type: 'all_clear', wave: this.wave });
    }
    this.events.push({ type: 'volley_end', combo: this.volleyCombo, shatters: this.volleyShatters });

    // Advance blocks down 1 row (frozen blocks skip descending and thaw)
    for (const b of this.blocks) {
      if (b.frozen) {
        b.frozen = false;
        b._dropping = false;
      } else {
        b.row += 1;
        b._dropping = true;
        b.offsetY = -CELL;
      }
    }
    for (const n of this.nodes) {
      n.row += 1;
      n.offsetY = -CELL;
      if (n.row >= ROWS - 1) n.alive = false;
    }
    this.nodes = this.nodes.filter((n) => n.alive);

    this.state = 'advancing';
    this.advanceTimer = 0.16;
  }

  _finishAdvance() {
    // Check bottom danger-line breaches (row + h - 1 >= ROWS - 1 -> row 8)
    let breached = false;
    for (const b of this.blocks) {
      if (!b.alive) continue;
      if (b.row + b.h - 1 >= ROWS - 1) {
        breached = true;
        const r = blockRect(b);
        if (b.kind === 'boss') {
          this.shields = Math.max(0, this.shields - 2);
          b.row = Math.max(1, b.row - 1);
        } else {
          this.shields = Math.max(0, this.shields - 1);
          b.alive = false;
        }
        this.events.push({ type: 'breach', x: r.cx, y: FLOOR_Y - 24, shields: this.shields });
      }
    }
    this.blocks = this.blocks.filter((b) => b.alive);

    if (this.shields <= 0) {
      this.state = 'gameover';
      this.events.push({ type: 'gameover', wave: this.wave, score: this.score });
      return;
    }

    const clearedWave = this.wave;
    this.wave += 1;
    this._spawnWave(this.wave, false);
    this.bumperLeft = this.baseBumperCharges;

    // Open 3-choose-1 upgrade draft every 3 waves (or right after a Boss wave!)
    if (!breached && (clearedWave % 3 === 0 || clearedWave % 10 === 0)) {
      this._openDraft();
    } else if (clearedWave % 3 === 0) {
      this._openDraft();
    } else {
      this.state = 'aim';
    }
  }

  _openDraft() {
    const pool = BREAKER_UPGRADES.filter((u) => this.getUpgrade(u.id) < u.maxStack);
    if (pool.length === 0) {
      this.state = 'aim';
      return;
    }
    const bag = [...pool];
    const picks = [];
    while (picks.length < 3 && bag.length > 0) {
      const idx = Math.floor(this.rng.next() * bag.length);
      picks.push(bag.splice(idx, 1)[0]);
    }
    this.draftChoices = picks;
    this.state = 'draft';
  }

  chooseUpgrade(id) {
    if (this.state !== 'draft') return false;
    const def = this.draftChoices.find((u) => u.id === id);
    if (!def) return false;
    this.upgrades[id] = (this.upgrades[id] || 0) + 1;

    if (id === 'salvo') this.ballCount += 4;
    else if (id === 'heavy') this.baseDmg += 1;
    else if (id === 'splash') this.splash += 2;
    else if (id === 'bumper') {
      this.baseBumperCharges += this.upgrades[id] === 1 ? 5 : 4;
      this.bumperLeft = this.baseBumperCharges;
    }

    this.draftChoices = [];
    this.state = 'aim';
    return true;
  }

  hasDangerBlock() {
    return this.blocks.some((b) => b.alive && b.row + b.h - 1 >= ROWS - 2);
  }

  drainEvents() {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }
}
