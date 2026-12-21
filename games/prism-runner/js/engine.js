/**
 * 《棱镜疾行 · PRISM RUNNER》纯物理与轨道生成引擎（100% Node 安全，零 DOM 依赖）
 */

import { clamp } from '../../../shared/app-kit.js';
import { createMulberry32, formatUtcDateKey } from '../../../shared/rng.js';

export const SECTORS = [
  { id: 'titanium', code: '01', name: '钛穹轨道', targetMeters: 900, baseSpeed: 390, maxSpeed: 540, seed: 'sector-titanium-v1', desc: '双轨重力翻转入门，体验棱镜碎裂连击' },
  { id: 'prism', code: '02', name: '棱镜矩阵', targetMeters: 1300, baseSpeed: 440, maxSpeed: 620, seed: 'sector-prism-v1', desc: '连续青色棱镜链，冲刺碎屏瞬时回充' },
  { id: 'overdrive', code: '03', name: '超频裂隙', targetMeters: 1700, baseSpeed: 490, maxSpeed: 700, seed: 'sector-overdrive-v1', desc: '高频悬浮脉冲机雷与极限擦弹赛道' },
  { id: 'endless', code: '∞', name: '无尽超频', targetMeters: 0, baseSpeed: 420, maxSpeed: 780, seed: 'sector-endless', desc: '永不停歇的超频竞速，突破个人最远幽灵线' },
];

export const PLAYER_X = 180;
export const PLAYER_R = 16;
export const GRAVITY = 2150;
export const DASH_DURATION = 0.24;
export const DASH_COOLDOWN = 1.55;
export const PX_PER_METER = 14;

export class PrismRunnerGame {
  constructor(sectorId = 'titanium', options = {}) {
    this.start(sectorId, options);
  }

  start(sectorId = 'titanium', { daily = false, dateKey = formatUtcDateKey() } = {}) {
    const base = SECTORS.find((s) => s.id === sectorId) || SECTORS[0];
    this.sector = daily
      ? { id: 'daily', code: '✦', name: `每日同轨 ${dateKey.slice(5)}`, targetMeters: 1400, baseSpeed: 445, maxSpeed: 650, seed: `prism-daily-${dateKey}`, dailyKey: dateKey }
      : { ...base, dailyKey: null };

    const seed = this.sector.id === 'endless' ? `endless-${Date.now()}` : this.sector.seed;
    this.rng = createMulberry32(seed);

    this.phase = 'running'; // 'running' | 'paused' | 'won' | 'crashed'
    this.distancePx = 0;
    this.speed = this.sector.baseSpeed;
    this.elapsed = 0;

    // Normalized corridor: 0 = top rail, 240 = bottom rail
    this.corridorH = 240;
    this.gravDir = 1; // 1 = floor, -1 = ceiling
    this.py = this.corridorH - PLAYER_R;
    this.vy = 0;
    this.grounded = true;
    this.coyoteTimer = 0;
    this.flipBuffer = 0;

    this.dashTimer = 0;
    this.dashCd = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.comboTimer = 0;
    this.shatterChain = 0;
    this.overdriveTimer = 0;
    this.overdriveCount = 0;
    this.score = 0;
    this.shattered = 0;
    this.grazes = 0;
    this.orbs = 0;
    this.trail = [];

    this.nextSpawnX = 560;
    this.lastFullGlassX = -1000;
    this.nextId = 1;
    this.entities = [];
    this._fillTrack();
  }

  requestFlip() {
    if (this.phase !== 'running') return false;
    if (this.grounded || this.coyoteTimer > 0) {
      this._executeFlip();
      return true;
    }
    this.flipBuffer = 0.12;
    return false;
  }

  _executeFlip() {
    this.gravDir *= -1;
    this.vy = this.gravDir * 140;
    this.grounded = false;
    this.coyoteTimer = 0;
    this.flipBuffer = 0;
  }

  requestDash() {
    if (this.phase !== 'running') return false;
    if (this.dashTimer > 0 || this.dashCd > 0) return false;
    this.dashTimer = DASH_DURATION;
    this.dashCd = DASH_COOLDOWN;
    this.vy = 0; // Suspend vertical momentum for crisp mid-air horizontal shatters!
    return true;
  }

  _fillTrack() {
    const horizon = this.distancePx + 1500;
    const targetPx = this.sector.targetMeters > 0 ? this.sector.targetMeters * PX_PER_METER : Infinity;

    while (this.nextSpawnX < horizon && this.nextSpawnX < targetPx - 260) {
      const r = this.rng();
      const x = this.nextSpawnX;
      const lane = this.rng() < 0.5 ? 'bottom' : 'top';
      const opp = lane === 'bottom' ? 'top' : 'bottom';
      const spacing = Math.max(245, 340 - (this.speed - 380) * 0.24);

      if (r < 0.34) {
        // Classic alternating laser spike + arc of golden orbs
        this.entities.push({ id: this.nextId++, kind: 'spike', lane, x, w: 34, h: 52, grazed: false });
        this.entities.push({ id: this.nextId++, kind: 'orb', x: x - 55, y: this.corridorH * 0.5, collected: false });
        this.entities.push({ id: this.nextId++, kind: 'orb', x: x + 45, y: opp === 'bottom' ? this.corridorH - 34 : 34, collected: false });
        this.nextSpawnX += spacing;
      } else if (r < 0.62) {
        // Shatterable cyan Prism Glass Barrier (full-height barriers stay spaced fairly with a recharge orb ahead)
        const minFullGap = this.speed * DASH_COOLDOWN + 140;
        const canFull = (x - this.lastFullGlassX) >= minFullGap;
        const full = canFull && this.rng() < 0.38;
        if (full) {
          this.lastFullGlassX = x;
          this.entities.push({ id: this.nextId++, kind: 'orb', x: x - 90, y: lane === 'bottom' ? this.corridorH - 36 : 36, collected: false });
        }
        this.entities.push({
          id: this.nextId++,
          kind: 'glass',
          lane: full ? 'full' : lane,
          x,
          w: 26,
          h: full ? this.corridorH : 112,
          shattered: false,
        });
        // Follow-up bonus glass for exhilarating double-shatter chains
        if (this.rng() < 0.42 && x + 230 < targetPx - 220) {
          this.entities.push({ id: this.nextId++, kind: 'orb', x: x + 115, y: lane === 'bottom' ? this.corridorH - 36 : 36, collected: false });
          this.entities.push({ id: this.nextId++, kind: 'glass', lane: opp, x: x + 230, w: 26, h: 112, shattered: false });
          this.nextSpawnX += spacing + 210;
        } else {
          this.nextSpawnX += spacing;
        }
      } else if (r < 0.84) {
        // Double stagger gate (floor then ceiling flip rhythm)
        this.entities.push({ id: this.nextId++, kind: 'spike', lane, x, w: 32, h: 50, grazed: false });
        this.entities.push({ id: this.nextId++, kind: 'orb', x: x + 95, y: this.corridorH * 0.5, collected: false });
        this.entities.push({ id: this.nextId++, kind: 'spike', lane: opp, x: x + 195, w: 32, h: 50, grazed: false });
        this.nextSpawnX += spacing + 195;
      } else {
        // Hovering mid-corridor pulse drone + twin rail orbs
        this.entities.push({ id: this.nextId++, kind: 'drone', x, y: this.corridorH * 0.5, r: 22, phase: this.rng() * Math.PI * 2, grazed: false });
        this.entities.push({ id: this.nextId++, kind: 'orb', x, y: lane === 'bottom' ? this.corridorH - 32 : 32, collected: false });
        this.nextSpawnX += spacing * 0.92;
      }
    }
  }

  step(dt) {
    const events = [];
    if (this.phase !== 'running') return events;
    const safeDt = clamp(dt || 0, 0, 0.05);
    this.elapsed += safeDt;

    // Speed ramp + dash surge
    const progress = this.sector.targetMeters > 0
      ? clamp((this.distancePx / PX_PER_METER) / this.sector.targetMeters, 0, 1)
      : clamp(this.elapsed / 75, 0, 1);
    const targetSpeed = this.sector.baseSpeed + (this.sector.maxSpeed - this.sector.baseSpeed) * progress;
    this.speed += (targetSpeed - this.speed) * Math.min(1, safeDt * 3);
    const activeSpeed = this.dashTimer > 0 ? this.speed * 1.48 : this.speed;
    const scoreMult = this.overdriveTimer > 0 ? 2 : 1;

    this.distancePx += activeSpeed * safeDt;
    this.score += activeSpeed * safeDt * 0.06 * this.combo * scoreMult;

    if (this.dashTimer > 0) this.dashTimer = Math.max(0, this.dashTimer - safeDt);
    if (this.dashCd > 0) this.dashCd = Math.max(0, this.dashCd - safeDt);
    if (this.overdriveTimer > 0) this.overdriveTimer = Math.max(0, this.overdriveTimer - safeDt);
    if (this.coyoteTimer > 0) this.coyoteTimer = Math.max(0, this.coyoteTimer - safeDt);
    if (this.flipBuffer > 0) this.flipBuffer = Math.max(0, this.flipBuffer - safeDt);
    if (this.combo > 1) {
      this.comboTimer -= safeDt;
      if (this.comboTimer <= 0) this.combo = 1;
    }

    // Vertical gravity integration (fully suspended during phase dash for mid-air laser shatters)
    if (this.dashTimer > 0) {
      this.vy = 0;
    } else {
      this.vy += this.gravDir * GRAVITY * safeDt;
      this.vy = clamp(this.vy, -1100, 1100);
      this.py += this.vy * safeDt;
    }

    const wasGrounded = this.grounded;
    this.grounded = false;
    if (this.py <= PLAYER_R) {
      this.py = PLAYER_R;
      this.vy = 0;
      if (this.gravDir === -1) this.grounded = true;
    } else if (this.py >= this.corridorH - PLAYER_R) {
      this.py = this.corridorH - PLAYER_R;
      this.vy = 0;
      if (this.gravDir === 1) this.grounded = true;
    }
    if (wasGrounded && !this.grounded) this.coyoteTimer = 0.07;
    if (!wasGrounded && this.grounded) {
      events.push({ type: 'land', y: this.py });
      if (this.flipBuffer > 0) {
        this._executeFlip();
        events.push({ type: 'flip', gravDir: this.gravDir, y: this.py });
      }
    }

    // Record ribbon trail
    this.trail.push({ x: this.distancePx, y: this.py, dashing: this.dashTimer > 0, overdrive: this.overdriveTimer > 0 });
    if (this.trail.length > 26) this.trail.shift();

    // Spawn ahead & prune behind
    this._fillTrack();
    const pxWorld = this.distancePx + PLAYER_X;
    this.entities = this.entities.filter((ent) => ent.x > this.distancePx - 120);

    // Collisions, shatter chains, magnetic orbs during Overdrive, and graze combos
    const hitR = PLAYER_R * 0.78;
    for (const ent of this.entities) {
      if (ent.kind === 'orb' && !ent.collected) {
        if (this.overdriveTimer > 0) {
          const dx = pxWorld - ent.x;
          const dy = this.py - ent.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 1 && dist < 175) {
            const pull = Math.min(dist, 680 * safeDt);
            ent.x += (dx / dist) * pull;
            ent.y += (dy / dist) * pull;
          }
        }
        if (Math.hypot(ent.x - pxWorld, ent.y - this.py) <= PLAYER_R + 16) {
          ent.collected = true;
          this.orbs += 1;
          this.dashCd = Math.max(0, this.dashCd - 0.35);
          this.score += 60 * this.combo * scoreMult;
          events.push({ type: 'orb', x: ent.x - this.distancePx, y: ent.y });
        }
      } else if (ent.kind === 'glass' && !ent.shattered) {
        const y0 = ent.lane === 'bottom' ? this.corridorH - ent.h : 0;
        const y1 = y0 + ent.h;
        const overlapX = Math.abs(ent.x - pxWorld) < ent.w * 0.5 + hitR;
        const overlapY = this.py + hitR > y0 && this.py - hitR < y1;
        if (overlapX && overlapY) {
          if (this.dashTimer > 0) {
            ent.shattered = true;
            this.shattered += 1;
            this.shatterChain += 1;
            this.combo = Math.min(8, this.combo + 1);
            this.maxCombo = Math.max(this.maxCombo, this.combo);
            this.comboTimer = 4.2;
            this.dashCd = 0; // Instant dash chain refund!
            const bonus = 250 * this.combo * scoreMult;
            this.score += bonus;
            events.push({ type: 'shatter', x: ent.x - this.distancePx, y: this.py, combo: this.combo, bonus });
            if (this.shatterChain >= 3) {
              this.shatterChain = 0;
              this.overdriveTimer = 5.0;
              this.overdriveCount += 1;
              events.push({ type: 'overdrive', x: PLAYER_X, y: this.py, duration: 5.0 });
            }
          } else {
            this.phase = 'crashed';
            this.shatterChain = 0;
            this.overdriveTimer = 0;
            events.push({ type: 'crash', x: PLAYER_X, y: this.py });
            return events;
          }
        }
      } else if (ent.kind === 'spike') {
        const y0 = ent.lane === 'bottom' ? this.corridorH - ent.h : 0;
        const y1 = y0 + ent.h;
        const dx = Math.abs(ent.x - pxWorld);
        const dy = this.py < y0 ? y0 - this.py : (this.py > y1 ? this.py - y1 : 0);
        if (dx < ent.w * 0.42 + hitR && dy < hitR) {
          if (this.dashTimer > 0) {
            if (!ent.grazed) {
              ent.grazed = true;
              this._awardGraze(ent.x - this.distancePx, this.py, events, scoreMult);
            }
          } else {
            this.phase = 'crashed';
            this.shatterChain = 0;
            this.overdriveTimer = 0;
            events.push({ type: 'crash', x: PLAYER_X, y: this.py });
            return events;
          }
        } else if (!ent.grazed && pxWorld > ent.x + ent.w * 0.5 && dx < 46 && dy < 44) {
          ent.grazed = true;
          this._awardGraze(PLAYER_X, this.py, events, scoreMult);
        }
      } else if (ent.kind === 'drone') {
        const dyPos = ent.y + Math.sin(this.elapsed * 3.4 + ent.phase) * 34;
        const dist = Math.hypot(ent.x - pxWorld, dyPos - this.py);
        if (dist < ent.r + hitR * 0.85) {
          if (this.dashTimer > 0) {
            if (!ent.grazed) {
              ent.grazed = true;
              this._awardGraze(ent.x - this.distancePx, dyPos, events, scoreMult);
            }
          } else {
            this.phase = 'crashed';
            this.shatterChain = 0;
            this.overdriveTimer = 0;
            events.push({ type: 'crash', x: PLAYER_X, y: this.py });
            return events;
          }
        } else if (!ent.grazed && pxWorld > ent.x + ent.r && dist < ent.r + 48) {
          ent.grazed = true;
          this._awardGraze(PLAYER_X, this.py, events, scoreMult);
        }
      }
    }

    // Check finish line for finite sectors
    if (this.sector.targetMeters > 0 && this.getMeters() >= this.sector.targetMeters) {
      this.phase = 'won';
      this.score += 1000 + this.maxCombo * 150;
      events.push({ type: 'won', ...this.getResult() });
    }

    return events;
  }

  _awardGraze(sx, sy, events, scoreMult = 1) {
    this.grazes += 1;
    this.combo = Math.min(8, this.combo + 1);
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.comboTimer = 3.8;
    const bonus = 120 * this.combo * scoreMult;
    this.score += bonus;
    events.push({ type: 'graze', x: sx, y: sy, combo: this.combo, bonus });
  }

  getMeters() {
    return Math.floor(this.distancePx / PX_PER_METER);
  }

  getResult() {
    return {
      sectorId: this.sector.id,
      sectorName: this.sector.name,
      dailyKey: this.sector.dailyKey,
      won: this.phase === 'won',
      meters: this.getMeters(),
      targetMeters: this.sector.targetMeters,
      score: Math.round(this.score),
      maxCombo: this.maxCombo,
      shattered: this.shattered,
      grazes: this.grazes,
      overdriveCount: this.overdriveCount,
      elapsed: Number(this.elapsed.toFixed(2)),
    };
  }
}
