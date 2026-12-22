/**
 * 《合星物语 · PLANET MERGE》纯静态零 DOM 2D 刚体物理与合星引擎
 */

import { hashSeed as sharedHashSeed, createMulberry32, formatLocalDateKey } from '../../../shared/rng.js';
import { clamp } from '../../../shared/app-kit.js';

export const W = 420;
export const H = 560;
export const WALL_LEFT = 10;
export const WALL_RIGHT = W - 10;
export const FLOOR_Y = H - 10;
export const DANGER_Y = 104;
export const DROP_Y = 52;

export const SPAWN_MAX_TIER = 4;
export const DANGER_GRACE_SEC = 2.8;
export const SHAKE_DANGER_GRACE_SEC = 1.2;
export const DROP_COOLDOWN_SEC = 0.42;
export const SHAKE_COOLDOWN_SEC = 1.1;
export const INITIAL_SHAKE_CHARGES = 2;
export const MAX_SHAKE_CHARGES = 5;
export const INITIAL_VAPORIZE_CHARGES = 1;
export const MAX_VAPORIZE_CHARGES = 2;
export const VAPORIZE_MAX_TIER = 1;
export const VAPORIZE_CHARGE_MIN_TIER = 5;
export const CHAIN_WINDOW_SEC = 1.2;

export const GRAVITY = 1280;
export const SUBSTEPS = 6;
export const RESTITUTION = 0.24;
export const MAX_SPEED = 1150;

export const TIERS = Object.freeze([
  Object.freeze({ tier: 0, name: '星尘', en: 'STARDUST', r: 16, color: '#cbd5e1', accent: '#f8fafc', shadow: '#475569', pts: 2 }),
  Object.freeze({ tier: 1, name: '冰卫', en: 'CRYO MOON', r: 22, color: '#7dd3fc', accent: '#e0f2fe', shadow: '#0369a1', pts: 6 }),
  Object.freeze({ tier: 2, name: '红火星', en: 'MARS', r: 29, color: '#f97316', accent: '#fed7aa', shadow: '#9a3412', pts: 12 }),
  Object.freeze({ tier: 3, name: '翠林星', en: 'VERDANT', r: 36, color: '#2dd4bf', accent: '#ccfbf1', shadow: '#115e59', pts: 24 }),
  Object.freeze({ tier: 4, name: '海蓝星', en: 'OCEANUS', r: 44, color: '#38bdf8', accent: '#bae6fd', shadow: '#075985', pts: 44 }),
  Object.freeze({ tier: 5, name: '金环星', en: 'SATURN', r: 53, color: '#e2a84b', accent: '#fef3c7', shadow: '#92400e', pts: 80, hasRing: true }),
  Object.freeze({ tier: 6, name: '赤焰星', en: 'FLARE', r: 63, color: '#f43f5e', accent: '#fecdd3', shadow: '#881337', pts: 140 }),
  Object.freeze({ tier: 7, name: '极光星', en: 'AURORA', r: 74, color: '#a855f7', accent: '#f3e8ff', shadow: '#581c87', pts: 240 }),
  Object.freeze({ tier: 8, name: '白矮星', en: 'WHITE DWARF', r: 86, color: '#e0f2fe', accent: '#ffffff', shadow: '#0284c7', pts: 400 }),
  Object.freeze({ tier: 9, name: '超新星', en: 'SUPERNOVA', r: 99, color: '#f59e0b', accent: '#fde047', shadow: '#9a3412', pts: 700, hasCorona: true }),
  Object.freeze({ tier: 10, name: '耀阳主星', en: 'SOLAR SOVEREIGN', r: 112, color: '#fef08a', accent: '#ffffff', shadow: '#d97706', pts: 1500, hasCorona: true, isUltimate: true }),
]);

const SPAWN_WEIGHTS = Object.freeze([28, 27, 22, 14, 9]);
const OPENING_WEIGHTS = Object.freeze([42, 36, 22, 0, 0]);

export function getDailyKey(date = new Date()) {
  return formatLocalDateKey(date);
}

export function hashSeed(str) {
  return sharedHashSeed(str, { zeroFallback: 1 });
}

export function createRng(seed) {
  return createMulberry32((Number(seed) >>> 0) || 1, 1);
}


export class PlanetMergeGame {
  constructor() {
    this.width = W;
    this.height = H;
    this.wallLeft = WALL_LEFT;
    this.wallRight = WALL_RIGHT;
    this.floorY = FLOOR_Y;
    this.dangerY = DANGER_Y;
    this.dropY = DROP_Y;

    this.state = 'idle'; // 'idle' | 'playing' | 'gameover'
    this.mode = 'classic'; // 'classic' | 'daily'
    this.dailyKey = '';
    this.seed = 1;
    this._rng = createRng(1);

    this.planets = [];
    this._nextId = 1;
    this._events = [];

    this.score = 0;
    this.bestTier = 0;
    this.bestChain = 0;
    this.chainCount = 0;
    this.chainTimer = 0;
    this.mergeCount = 0;
    this.dropCount = 0;
    this.sunCount = 0;

    this.aimX = W * 0.5;
    this.currentTier = 0;
    this.nextTier = 1;
    this.holdTier = null;
    this.dropCooldown = 0;

    this.shakeCharges = INITIAL_SHAKE_CHARGES;
    this.shakeCooldown = 0;
    this.shakeDir = 1;
    this.shakeAnim = 0;
    this.vaporizeCharges = INITIAL_VAPORIZE_CHARGES;

    this.dangerTimer = 0;
    this.dangerGraceTimer = 0;
    this.dangerPlanetId = null;
    this._lastDangerSec = 0;
    this.time = 0;
  }

  start({ mode = 'classic', seed, dailyKey } = {}) {
    this.mode = mode === 'daily' ? 'daily' : 'classic';
    this.dailyKey = this.mode === 'daily' ? (dailyKey || getDailyKey()) : '';
    if (seed !== undefined && seed !== null) {
      this.seed = typeof seed === 'number' ? (seed >>> 0) || 1 : hashSeed(seed);
    } else if (this.mode === 'daily') {
      this.seed = hashSeed(`planet-merge:${this.dailyKey}`);
    } else {
      this.seed = ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1;
    }

    this._rng = createRng(this.seed);
    this.state = 'playing';
    this.planets = [];
    this._nextId = 1;
    this._events = [];

    this.score = 0;
    this.bestTier = 0;
    this.bestChain = 0;
    this.chainCount = 0;
    this.chainTimer = 0;
    this.mergeCount = 0;
    this.dropCount = 0;
    this.sunCount = 0;

    this.dropCooldown = 0;
    this.shakeCharges = INITIAL_SHAKE_CHARGES;
    this.shakeCooldown = 0;
    this.shakeDir = 1;
    this.shakeAnim = 0;
    this.vaporizeCharges = INITIAL_VAPORIZE_CHARGES;

    this.dangerTimer = 0;
    this.dangerGraceTimer = 0;
    this.dangerPlanetId = null;
    this._lastDangerSec = 0;
    this.time = 0;

    this.holdTier = null;
    this.currentTier = this._drawTier(0);
    this.nextTier = this._drawTier(1);
    this.aimX = W * 0.5;
    this.usedAi = false;
    this.setAimX(this.aimX);

    this._emit({ type: 'start', mode: this.mode, dailyKey: this.dailyKey, seed: this.seed });
    return this;
  }

  _drawTier(drawIndex) {
    const weights = drawIndex < 3 ? OPENING_WEIGHTS : SPAWN_WEIGHTS;
    let total = 0;
    for (let i = 0; i <= SPAWN_MAX_TIER; i++) total += weights[i];
    let pick = this._rng() * total;
    for (let i = 0; i <= SPAWN_MAX_TIER; i++) {
      pick -= weights[i];
      if (pick <= 0) return i;
    }
    return 0;
  }

  _emit(ev) {
    this._events.push(ev);
  }

  drainEvents() {
    if (this._events.length === 0) return [];
    const out = this._events;
    this._events = [];
    return out;
  }

  getAimBounds(tier = this.currentTier) {
    const r = TIERS[tier].r;
    return {
      minX: this.wallLeft + r + 2,
      maxX: this.wallRight - r - 2,
    };
  }

  setAimX(x) {
    const { minX, maxX } = this.getAimBounds(this.currentTier);
    this.aimX = clamp(Number.isFinite(x) ? x : W * 0.5, minX, maxX);
    return this.aimX;
  }

  moveAim(deltaX) {
    return this.setAimX(this.aimX + deltaX);
  }

  canDrop() {
    return this.state === 'playing' && this.dropCooldown <= 0;
  }

  _createPlanet(tier, x, y, vx = 0, vy = 0, opts = {}) {
    const spec = TIERS[tier];
    const r = spec.r;
    const mass = r * r * 0.01;
    const inertia = 0.5 * mass * r * r;
    return {
      id: this._nextId++,
      tier,
      r,
      x: clamp(x, this.wallLeft + r, this.wallRight - r),
      y: Math.min(y, this.floorY - r),
      vx,
      vy,
      angle: opts.angle ?? (this._rng() * Math.PI * 2),
      omega: opts.omega ?? 0,
      mass,
      invMass: 1 / mass,
      invInertia: 1 / inertia,
      age: 0,
      spawnImmunity: opts.spawnImmunity ?? 1.4,
      squash: opts.squash ?? 0,
      squashAngle: opts.squashAngle ?? 0,
      popScale: opts.popScale ?? 1,
      happyTimer: opts.happyTimer ?? 0,
      merged: false,
    };
  }

  /**
   * 投放当前星球
   */
  drop(x) {
    if (!this.canDrop()) return null;
    if (x !== undefined) this.setAimX(x);

    const tier = this.currentTier;
    const jitterVx = (this._rng() - 0.5) * 6;
    const planet = this._createPlanet(tier, this.aimX, this.dropY, jitterVx, 24, {
      spawnImmunity: 1.4,
      squash: 0.06,
      squashAngle: Math.PI * 0.5,
      popScale: 1,
    });
    this.planets.push(planet);
    this.dropCount++;
    if (tier > this.bestTier) this.bestTier = tier;

    this.currentTier = this.nextTier;
    this.nextTier = this._drawTier(this.dropCount + 1);
    this.dropCooldown = DROP_COOLDOWN_SEC;
    this.setAimX(this.aimX);

    this._emit({ type: 'drop', id: planet.id, tier, x: planet.x, y: planet.y });
    return planet;
  }

  /**
   * 暂存 / 交换星球（C 键）
   */
  swapHold() {
    if (this.state !== 'playing') return false;
    if (this.holdTier === null) {
      this.holdTier = this.currentTier;
      this.currentTier = this.nextTier;
      this.nextTier = this._drawTier(this.dropCount + 2);
    } else {
      const prev = this.holdTier;
      this.holdTier = this.currentTier;
      this.currentTier = prev;
    }
    this.setAimX(this.aimX);
    this._emit({
      type: 'swap',
      currentTier: this.currentTier,
      holdTier: this.holdTier,
    });
    return true;
  }

  /**
   * 重力晃动玻璃仓（Space/X/按钮），为卡住的合星制造连锁契机
   */
  shake(dir) {
    if (this.state !== 'playing') return false;
    if (this.shakeCharges <= 0 || this.shakeCooldown > 0) return false;
    if (this.planets.length === 0) return false;

    const pushDir = dir === -1 || dir === 1 ? dir : this.shakeDir;
    this.shakeDir = -pushDir;
    this.shakeCharges--;
    this.shakeCooldown = SHAKE_COOLDOWN_SEC;
    this.shakeAnim = 0.44;
    this.dangerGraceTimer = Math.max(this.dangerGraceTimer, SHAKE_DANGER_GRACE_SEC);

    for (const p of this.planets) {
      const weightScale = clamp(32 / p.r, 0.55, 1.25);
      p.vx += pushDir * (185 + this._rng() * 85) * weightScale;
      p.vy -= (110 + this._rng() * 55) * weightScale;
      p.omega += pushDir * (1.2 + this._rng() * 1.4);
      p.squash = Math.max(p.squash, 0.11);
      p.squashAngle = 0;
    }

    this._emit({
      type: 'shake',
      dir: pushDir,
      charges: this.shakeCharges,
    });
    return true;
  }

  hasSmallPlanets() {
    return this.planets.some((p) => p.tier <= VAPORIZE_MAX_TIER);
  }

  /**
   * 微尘净化（V 键）：一键净化容器内所有 Tier 0 星尘与 Tier 1 冰卫碎屑，
   * 返还清理分并触发金色星尘爆发特效，每合成 Tier 5 金环星及以上充能 +1（上限 2）
   */
  vaporizeSmall() {
    if (this.state !== 'playing') return false;
    if (this.vaporizeCharges <= 0) return false;

    const targets = [];
    const survivors = [];
    for (const p of this.planets) {
      if (p.tier <= VAPORIZE_MAX_TIER) targets.push(p);
      else survivors.push(p);
    }

    if (targets.length === 0) return false;

    this.vaporizeCharges--;
    this.planets = survivors;

    let points = 0;
    const cleared = [];
    for (const p of targets) {
      points += (p.tier + 1) * 5;
      cleared.push({ id: p.id, tier: p.tier, x: p.x, y: p.y, r: p.r });
      if (p.id === this.dangerPlanetId) {
        this.dangerPlanetId = null;
      }
    }
    this.score += points;

    this._emit({
      type: 'vaporize',
      count: targets.length,
      points,
      cleared,
      charges: this.vaporizeCharges,
    });
    return {
      ok: true,
      count: targets.length,
      points,
      cleared,
      charges: this.vaporizeCharges,
    };
  }

  /**
   * 计算指定列与星阶的预测落点 Y，用于渲染虚线落轨与 AI 智能决策
   */
  predictDropY(x = this.aimX, tier = this.currentTier, { ignoreFalling = false } = {}) {
    const r = TIERS[tier].r;
    let landingY = this.floorY - r;
    for (const p of this.planets) {
      if (ignoreFalling && (p.vy || 0) > 150 && (p.age || 0) < 0.85) continue;
      const dx = x - p.x;
      const sumR = r + p.r;
      if (Math.abs(dx) < sumR) {
        const dy = Math.sqrt(sumR * sumR - dx * dx);
        const candidate = p.y - dy;
        // If the dropper already overlaps a planet, the first contact is
        // here, not on the floor behind it. Ignore planets entirely above it.
        if (candidate < this.dropY && p.y + dy >= this.dropY) return this.dropY;
        if (candidate >= this.dropY && candidate < landingY) {
          landingY = candidate;
        }
      }
    }
    return landingY;
  }

  /**
   * 智能合星 AI 决策：综合直接合体、相邻升阶链、防小压大、低堆叠稳定性、暂存换球与危机自救
   */
  computeBestAiMove({ allowSwap = true } = {}) {
    if (this.state !== 'playing') return null;

    // 1. Emergency crisis recovery when stack threatens the danger line
    if (this.dangerTimer >= 0.8) {
      if (this.vaporizeCharges > 0 && this.hasSmallPlanets()) {
        return { action: 'vaporize', reason: 'crisis_vaporize' };
      }
      if (this.shakeCharges > 0 && this.shakeCooldown <= 0 && this.planets.length >= 5) {
        return { action: 'shake', reason: 'crisis_shake' };
      }
    }

    const evaluateTier = (tier) => {
      const r = TIERS[tier].r;
      const { minX, maxX } = this.getAimBounds(tier);
      const candidates = [];
      const steps = 22;
      for (let i = 0; i <= steps; i += 1) {
        candidates.push(minX + ((maxX - minX) * i) / steps);
      }
      // Also probe exact centers & slight shoulders of same/adjacent tier planets
      for (const p of this.planets) {
        if (Math.abs(p.tier - tier) <= 1) {
          const offset = (r + p.r) * 0.42;
          candidates.push(clamp(p.x, minX, maxX));
          candidates.push(clamp(p.x - offset, minX, maxX));
          candidates.push(clamp(p.x + offset, minX, maxX));
        }
      }

      let best = { x: W * 0.5, y: this.floorY - r, score: -Infinity, directMerge: false };
      for (let i = 0; i < candidates.length; i += 1) {
        const cx = candidates[i];
        const cy = this.predictDropY(cx, tier);
        let score = (cy - this.dangerY) * 0.48;
        let directMerge = false;
        let touchesNext = false;

        if (cy - r <= this.dangerY + 18) score -= 420;
        if (cy <= this.dropY + 8) score -= 700;

        for (const p of this.planets) {
          const dist = Math.hypot(cx - p.x, cy - p.y);
          const gap = dist - (r + p.r);
          if (gap <= 7) {
            if (p.tier === tier) {
              directMerge = true;
              score += 180 + tier * 42;
            } else if (p.tier === tier + 1) {
              touchesNext = true;
              score += 56 + tier * 6;
            } else if (p.tier < tier && p.y > cy - 4) {
              // Strongly penalize burying smaller balls underneath a bigger ball
              score -= 58 * (tier - p.tier);
            } else if (p.tier > tier + 1) {
              score -= 10 * (p.tier - tier);
            }
          } else if (gap <= 36) {
            if (p.tier === tier) score += 28;
            else if (p.tier === tier + 1) score += 14;
          }
        }

        // Encourage chain setup: direct merge near a tier+1 planet is jackpot!
        if (directMerge && touchesNext) score += 85;
        // Mildly favor keeping larger spheres settled toward sides & empty pockets
        const wallDist = Math.min(cx - minX, maxX - cx);
        if (!directMerge && tier >= 3 && wallDist < 42) score += 12;

        if (score > best.score) {
          best = { x: cx, y: cy, score, directMerge };
        }
      }
      return best;
    };

    const curBest = evaluateTier(this.currentTier);
    if (allowSwap) {
      const altTier = this.holdTier !== null ? this.holdTier : this.nextTier;
      if (altTier !== this.currentTier) {
        const altBest = evaluateTier(altTier);
        if (altBest.score > curBest.score + 48) {
          return { action: 'swap', x: altBest.x, y: altBest.y, score: altBest.score, reason: 'better_merge' };
        }
      }
    }
    return { action: 'drop', x: curBest.x, y: curBest.y, score: curBest.score, directMerge: curBest.directMerge };
  }

  step(dt) {
    if (this.state !== 'playing') return;
    const clamped = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    if (clamped <= 0) return;

    this.time += clamped;
    if (this.dropCooldown > 0) this.dropCooldown = Math.max(0, this.dropCooldown - clamped);
    if (this.shakeCooldown > 0) this.shakeCooldown = Math.max(0, this.shakeCooldown - clamped);
    if (this.shakeAnim > 0) this.shakeAnim = Math.max(0, this.shakeAnim - clamped);

    if (this.chainTimer > 0) {
      this.chainTimer -= clamped;
      if (this.chainTimer <= 0) {
        this.chainTimer = 0;
        this.chainCount = 0;
      }
    }

    // Update cosmetic animation timers once per frame
    for (const p of this.planets) {
      p.age += clamped;
      if (p.spawnImmunity > 0) p.spawnImmunity = Math.max(0, p.spawnImmunity - clamped);
      if (p.happyTimer > 0) p.happyTimer = Math.max(0, p.happyTimer - clamped);
      if (p.squash > 0.001) {
        p.squash *= Math.exp(-14 * clamped);
        if (p.squash < 0.002) p.squash = 0;
      }
      if (Math.abs(p.popScale - 1) > 0.002) {
        p.popScale += (1 - p.popScale) * Math.min(1, clamped * 16);
      } else {
        p.popScale = 1;
      }
    }

    const subDt = clamped / SUBSTEPS;
    let bounceEmittedThisStep = false;

    for (let s = 0; s < SUBSTEPS; s++) {
      // 1. Integrate forces & velocities
      for (const p of this.planets) {
        p.vy += GRAVITY * subDt;
        const speedSq = p.vx * p.vx + p.vy * p.vy;
        if (speedSq > MAX_SPEED * MAX_SPEED) {
          const inv = MAX_SPEED / Math.sqrt(speedSq);
          p.vx *= inv;
          p.vy *= inv;
        }
        p.x += p.vx * subDt;
        p.y += p.vy * subDt;
        p.angle += p.omega * subDt;
        p.vx *= 0.9992;
        p.vy *= 0.9994;
        p.omega *= 0.992;
      }

      // 2. Pairwise contacts & instant same-tier fusion detection
      const mergePairs = [];
      const list = this.planets;
      const n = list.length;
      for (let i = 0; i < n; i++) {
        const a = list[i];
        if (a.merged) continue;
        for (let j = i + 1; j < n; j++) {
          const b = list[j];
          if (b.merged) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.r + b.r;
          const distSq = dx * dx + dy * dy;
          const isSameTier = a.tier === b.tier;
          const maxEps = isSameTier && Math.hypot(a.vx - b.vx, a.vy - b.vy) < 28 ? 1.8 : 0.6;
          if (distSq >= (minDist + maxEps) * (minDist + maxEps)) continue;

          // Identical tier collision -> schedule instant fusion
          if (isSameTier) {
            a.merged = true;
            b.merged = true;
            mergePairs.push([a, b]);
            break;
          }

          if (distSq >= minDist * minDist) continue;
          const dist = Math.sqrt(distSq) || 0.0001;
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;

          // Positional separation (weighted by inverse mass)
          const invMassSum = a.invMass + b.invMass;
          const corr = Math.max(0, overlap - 0.05) * 0.82 / invMassSum;
          a.x -= nx * corr * a.invMass;
          a.y -= ny * corr * a.invMass;
          b.x += nx * corr * b.invMass;
          b.y += ny * corr * b.invMass;

          // Relative velocity at contact point
          const tx = -ny;
          const ty = nx;
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const vn = rvx * nx + rvy * ny;

          if (vn < 0) {
            const impact = -vn;
            const e = impact > 56 ? RESTITUTION : 0;
            const jn = -(1 + e) * vn / invMassSum;

            a.vx -= jn * nx * a.invMass;
            a.vy -= jn * ny * a.invMass;
            b.vx += jn * nx * b.invMass;
            b.vy += jn * ny * b.invMass;

            // Tangential rolling friction with angular spin
            const vt = rvx * tx + rvy * ty + (a.omega * a.r + b.omega * b.r);
            const effTangential = invMassSum + a.r * a.r * a.invInertia + b.r * b.r * b.invInertia;
            let jt = -vt / effTangential;
            const maxFriction = jn * 0.28;
            jt = clamp(jt, -maxFriction, maxFriction);

            a.vx -= jt * tx * a.invMass;
            a.vy -= jt * ty * a.invMass;
            b.vx += jt * tx * b.invMass;
            b.vy += jt * ty * b.invMass;
            a.omega -= jt * a.r * a.invInertia;
            b.omega -= jt * b.r * b.invInertia;

            if (impact > 125) {
              const sq = Math.min(0.18, impact / 1550);
              const ang = Math.atan2(ny, nx);
              if (sq > a.squash) { a.squash = sq; a.squashAngle = ang; }
              if (sq > b.squash) { b.squash = sq; b.squashAngle = ang; }
              if (!bounceEmittedThisStep && impact > 175) {
                bounceEmittedThisStep = true;
                this._emit({
                  type: 'bounce',
                  intensity: clamp((impact - 150) / 550, 0.15, 1),
                  tier: Math.max(a.tier, b.tier),
                  x: a.x + nx * a.r,
                  y: a.y + ny * a.r,
                });
              }
            }
          }
        }
      }

      // 3. Container walls & floor constraints
      this._constrainToVessel(bounceEmittedThisStep, (ev) => {
        bounceEmittedThisStep = true;
        this._emit(ev);
      });

      // 4. Execute scheduled merges
      if (mergePairs.length > 0) {
        this._processMerges(mergePairs);
      }
    }

    // Gentle resting micro-sleep damping to eliminate pile shimmer
    for (const p of this.planets) {
      const speedSq = p.vx * p.vx + p.vy * p.vy;
      if (speedSq < 90 && p.y + p.r >= this.floorY - 4) {
        p.vx *= 0.86;
        p.vy *= 0.86;
        p.omega *= 0.84;
      } else if (speedSq < 36) {
        p.vx *= 0.92;
        p.vy *= 0.92;
        p.omega *= 0.9;
      }
    }

    // 5. Evaluate danger line grace timer
    this._updateDangerTimer(clamped);
  }

  _constrainToVessel(bounceAlreadyEmitted, emitBounce) {
    let emitted = bounceAlreadyEmitted;
    for (const p of this.planets) {
      if (p.merged) continue;
      // Left wall
      if (p.x - p.r < this.wallLeft) {
        p.x = this.wallLeft + p.r;
        if (p.vx < 0) {
          const impact = -p.vx;
          p.vx = impact > 48 ? impact * RESTITUTION : 0;
          p.omega += (p.vy * 0.0025);
          if (impact > 150) {
            p.squash = Math.max(p.squash, Math.min(0.16, impact / 1600));
            p.squashAngle = 0;
          }
        }
      }
      // Right wall
      if (p.x + p.r > this.wallRight) {
        p.x = this.wallRight - p.r;
        if (p.vx > 0) {
          const impact = p.vx;
          p.vx = impact > 48 ? -impact * RESTITUTION : 0;
          p.omega -= (p.vy * 0.0025);
          if (impact > 150) {
            p.squash = Math.max(p.squash, Math.min(0.16, impact / 1600));
            p.squashAngle = 0;
          }
        }
      }
      // Floor
      if (p.y + p.r > this.floorY) {
        p.y = this.floorY - p.r;
        if (p.vy > 0) {
          const impact = p.vy;
          p.vy = impact > 55 ? -impact * RESTITUTION : 0;
          // Rolling friction on floor
          const slip = p.vx - p.omega * p.r;
          p.vx -= slip * 0.14;
          p.omega += (slip / p.r) * 0.18;
          if (impact > 140) {
            p.squash = Math.max(p.squash, Math.min(0.2, impact / 1450));
            p.squashAngle = Math.PI * 0.5;
            if (!emitted && impact > 190) {
              emitted = true;
              emitBounce({
                type: 'bounce',
                intensity: clamp((impact - 160) / 520, 0.15, 1),
                tier: p.tier,
                x: p.x,
                y: this.floorY,
              });
            }
          }
        } else {
          const slip = p.vx - p.omega * p.r;
          p.vx -= slip * 0.08;
          p.omega += (slip / p.r) * 0.1;
        }
      }
      // Hard sky ceiling guard (prevent extreme escape)
      if (p.y < -80) {
        p.y = -80;
        if (p.vy < 0) p.vy = 0;
      }
    }
  }

  _processMerges(mergePairs) {
    // Filter out merged originals
    this.planets = this.planets.filter((p) => !p.merged);

    for (const [a, b] of mergePairs) {
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;

      this.mergeCount++;
      this.chainCount = this.chainTimer > 0 ? this.chainCount + 1 : 1;
      this.chainTimer = CHAIN_WINDOW_SEC;
      if (this.chainCount > this.bestChain) this.bestChain = this.chainCount;

      const multiplier = 1 + (this.chainCount - 1) * 0.5;

      // Ultimate double Tier-10 Supernova Annihilation
      if (a.tier >= TIERS.length - 1) {
        const pts = Math.round(TIERS[TIERS.length - 1].pts * 2 * multiplier);
        this.score += pts;
        this.sunCount++;
        const earnedShake = this._grantShakeCharge();
        const earnedVaporize = this._grantVaporizeCharge();
        this._applyRadialPop(mx, my, TIERS[TIERS.length - 1].r + 120, 220);
        this._emit({
          type: 'merge',
          annihilate: true,
          fromTier: a.tier,
          tier: TIERS.length - 1,
          x: mx,
          y: my,
          pts,
          chain: this.chainCount,
          multiplier,
          milestone: true,
          isUltimate: true,
          earnedShake,
          earnedVaporize,
        });
        continue;
      }

      const nextTier = a.tier + 1;
      const spec = TIERS[nextTier];
      const pts = Math.round(spec.pts * multiplier);
      this.score += pts;
      if (nextTier > this.bestTier) this.bestTier = nextTier;
      if (nextTier === TIERS.length - 1) this.sunCount++;

      const newX = clamp(mx, this.wallLeft + spec.r, this.wallRight - spec.r);
      const newY = Math.min(my, this.floorY - spec.r);
      const vx = clamp((a.vx + b.vx) * 0.32, -260, 260);
      const vy = clamp((a.vy + b.vy) * 0.32 - 58, -320, 240);

      const created = this._createPlanet(nextTier, newX, newY, vx, vy, {
        spawnImmunity: 0.75,
        popScale: 0.62,
        squash: 0.14,
        squashAngle: Math.atan2(b.y - a.y, b.x - a.x),
        happyTimer: 1.25,
        angle: (a.angle + b.angle) * 0.5,
        omega: clamp((a.omega + b.omega) * 0.4, -3, 3),
      });
      this.planets.push(created);

      // Gentle radial pop impulse to neighbors to encourage hilarious chains
      const popRange = spec.r + 74;
      const popStrength = 95 + nextTier * 13;
      this._applyRadialPop(newX, newY, popRange, popStrength, created.id);

      let earnedShake = false;
      if (nextTier >= 7) {
        earnedShake = this._grantShakeCharge();
      }
      let earnedVaporize = false;
      if (nextTier >= VAPORIZE_CHARGE_MIN_TIER) {
        earnedVaporize = this._grantVaporizeCharge();
      }

      this._emit({
        type: 'merge',
        annihilate: false,
        id: created.id,
        fromTier: a.tier,
        tier: nextTier,
        x: newX,
        y: newY,
        pts,
        chain: this.chainCount,
        multiplier,
        milestone: nextTier === 5 || nextTier >= 7,
        isUltimate: nextTier === TIERS.length - 1,
        earnedShake,
        earnedVaporize,
      });
    }

    // Immediate gentle position separation so newly enlarged orbs don't stay overlapped
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.planets.length; i++) {
        const a = this.planets[i];
        for (let j = i + 1; j < this.planets.length; j++) {
          const b = this.planets[j];
          if (a.tier === b.tier) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.r + b.r;
          const distSq = dx * dx + dy * dy;
          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq) || 0.0001;
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (minDist - dist) * 0.65;
            const invSum = a.invMass + b.invMass;
            a.x -= nx * overlap * (a.invMass / invSum);
            a.y -= ny * overlap * (a.invMass / invSum);
            b.x += nx * overlap * (b.invMass / invSum);
            b.y += ny * overlap * (b.invMass / invSum);
          }
        }
      }
      this._constrainToVessel(true, () => {});
    }
  }

  _applyRadialPop(cx, cy, range, strength, ignoreId = -1) {
    for (const p of this.planets) {
      if (p.id === ignoreId) continue;
      const dx = p.x - cx;
      const dy = p.y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
      const reach = range + p.r;
      if (dist < reach) {
        const falloff = 1 - dist / reach;
        const push = strength * falloff * clamp(30 / p.r, 0.45, 1.15);
        p.vx += (dx / dist) * push;
        p.vy += (dy / dist) * push - 26 * falloff;
      }
    }
  }

  _grantShakeCharge() {
    if (this.shakeCharges >= MAX_SHAKE_CHARGES) return false;
    this.shakeCharges++;
    this._emit({ type: 'shake_charge', charges: this.shakeCharges });
    return true;
  }

  _grantVaporizeCharge() {
    if (this.vaporizeCharges >= MAX_VAPORIZE_CHARGES) return false;
    this.vaporizeCharges++;
    this._emit({ type: 'vaporize_charge', charges: this.vaporizeCharges });
    return true;
  }

  _updateDangerTimer(dt) {
    if (this.dangerGraceTimer > 0) {
      this.dangerGraceTimer = Math.max(0, this.dangerGraceTimer - dt);
      this.dangerPlanetId = null;
      if (this.dangerTimer > 0) {
        this.dangerTimer = Math.max(0, this.dangerTimer - dt * 1.5);
        if (this.dangerTimer < 0.25) this._lastDangerSec = 0;
      }
      return;
    }

    let highest = null;
    for (const p of this.planets) {
      if (p.spawnImmunity > 0) continue;
      if (p.y - p.r < this.dangerY) {
        if (!highest || (p.y - p.r) < (highest.y - highest.r)) {
          highest = p;
        }
      }
    }

    if (highest) {
      this.dangerPlanetId = highest.id;
      this.dangerTimer += dt;
      const wholeSec = Math.floor(this.dangerTimer);
      if (wholeSec > this._lastDangerSec && this.dangerTimer < DANGER_GRACE_SEC) {
        this._lastDangerSec = wholeSec;
        this._emit({
          type: 'danger',
          remaining: Math.max(0, DANGER_GRACE_SEC - this.dangerTimer),
          ratio: clamp(this.dangerTimer / DANGER_GRACE_SEC, 0, 1),
        });
      }
      if (this.dangerTimer >= DANGER_GRACE_SEC) {
        this.dangerTimer = DANGER_GRACE_SEC;
        this.state = 'gameover';
        this._emit({
          type: 'gameover',
          score: this.score,
          bestTier: this.bestTier,
          bestChain: this.bestChain,
          merges: this.mergeCount,
          drops: this.dropCount,
          sunCount: this.sunCount,
        });
      }
    } else {
      this.dangerPlanetId = null;
      if (this.dangerTimer > 0) {
        this.dangerTimer = Math.max(0, this.dangerTimer - dt * 2.4);
        if (this.dangerTimer < 0.25) this._lastDangerSec = 0;
      }
    }
  }
}
