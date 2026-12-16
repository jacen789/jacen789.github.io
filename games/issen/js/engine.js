import {
  ARENA_HALF_H,
  ARENA_HALF_W,
  ARENA_MARGIN,
  BASE_DASH_RANGE,
  BLESSINGS,
  BLESSING_MAP,
  BULLET_TIME_SCALE,
  MAX_FOCUS_SEC,
  MIN_DASH_RANGE,
  SLASH_HIT_HALF_WIDTH,
  getComboRank,
  getDailyDateKey,
  getRankTitle,
  hashStringSeed,
  mulberry32,
} from './constants.js';

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function normalizeAngle(a) {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

export function angleDiff(a, b) {
  return normalizeAngle(a - b);
}

/**
 * Exact swept 2D segment-circle intersection.
 */
export function segmentCircleHit(ax, ay, bx, by, cx, cy, r) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-8) {
    t = clamp(((cx - ax) * dx + (cy - ay) * dy) / lenSq, 0, 1);
  }
  const px = ax + dx * t;
  const py = ay + dy * t;
  const dist = Math.hypot(px - cx, py - cy);
  if (dist <= r) {
    return { hit: true, t, px, py, dist };
  }
  return null;
}

export class IssenWorld {
  constructor({ rng = Math.random, mode = 'endless', dailyKey = null } = {}) {
    this._baseRng = rng;
    this.rng = rng;
    this.mode = mode;
    this.dailyKey = dailyKey || getDailyDateKey();

    this.halfW = ARENA_HALF_W;
    this.halfH = ARENA_HALF_H;

    this.state = 'title'; // 'title' | 'playing' | 'blessing' | 'paused' | 'gameover'
    this.simTime = 0;
    this.wave = 1;
    this.waveBannerTimer = 0;
    this.waveClearDelay = 0;
    this.score = 0;
    this.kills = 0;
    this.parries = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.hitStopTimer = 0;
    this.shakeTime = 0;
    this.shakeAmp = 0;
    this.flashAlpha = 0;
    this.slowEnemiesTimer = 0;
    this.chainBurstCounter = 0;

    this._nextEntityId = 1;
    this._nextPairId = 1;

    this.player = {
      x: 0,
      y: 0,
      radius: 15,
      hp: 3,
      maxHp: 3,
      charges: 3,
      maxCharges: 3,
      chargeProgress: 0,
      focus: MAX_FOCUS_SEC,
      maxFocus: MAX_FOCUS_SEC,
      invulnTimer: 0,
      facingAngle: -Math.PI * 0.25,
    };

    this.aim = {
      active: false,
      isTouch: false,
      startX: 0,
      startY: 0,
      curX: 0,
      curY: 0,
      endX: 0,
      endY: 0,
      angle: 0,
      range: MIN_DASH_RANGE,
      holdTime: 0,
      iaiReady: false,
      perfectIai: false,
    };

    this.finisher = {
      active: false,
      life: 0,
      maxLife: 0,
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      kanji: '斩',
    };

    this.scarf = this._buildScarf(0, 0);
    this.dashGhosts = [];
    this.petals = [];
    this._initPetals(28);

    this.blessings = {};
    this.blessingChoices = [];

    this.enemies = [];
    this.projectiles = [];
    this.counterShards = [];
    this.afterimages = [];
    this.crescents = [];
    this.scars = [];
    this.slashArcs = [];
    this.corpses = [];
    this.particles = [];
    this.popups = [];
    this.rings = [];
    this.beams = [];
    this.events = [];
  }

  _buildScarf(x = 0, y = 0) {
    const nodes = [];
    for (let i = 0; i < 8; i++) {
      nodes.push({ x: x - i * 5.2, y: y + i * 1.4 });
    }
    return nodes;
  }

  _initPetals(count = 28) {
    this.petals = [];
    for (let i = 0; i < count; i++) {
      this.petals.push({
        x: this._randRange(-this.halfW, this.halfW),
        y: this._randRange(-this.halfH, this.halfH),
        vx: this._randRange(-26, -10),
        vy: this._randRange(10, 24),
        rot: this._randRange(0, Math.PI * 2),
        vrot: this._randRange(-1.6, 1.6),
        tilt: this._randRange(0, Math.PI * 2),
        vtilt: this._randRange(1.2, 2.8),
        size: this._randRange(4.4, 8.2),
        alpha: this._randRange(0.42, 0.85),
        tint: this._rand() < 0.72 ? 'crimson' : 'gold',
      });
    }
  }

  setArenaSize(halfW, halfH) {
    this.halfW = Math.max(240, halfW);
    this.halfH = Math.max(240, halfH);
    const margin = ARENA_MARGIN;
    this.player.x = clamp(this.player.x, -this.halfW + margin, this.halfW - margin);
    this.player.y = clamp(this.player.y, -this.halfH + margin, this.halfH - margin);
  }

  getBlessing(id) {
    return this.blessings[id] || 0;
  }

  _rand() {
    return this.rng();
  }

  _randRange(lo, hi) {
    return lo + (hi - lo) * this._rand();
  }

  drainEvents() {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  startRun({ mode = 'endless', dailyKey = null } = {}) {
    this.mode = mode;
    if (dailyKey) this.dailyKey = dailyKey;
    if (mode === 'daily') {
      this.rng = mulberry32(hashStringSeed(`issen-${this.dailyKey}`));
    } else {
      this.rng = this._baseRng;
    }

    this.state = 'playing';
    this.simTime = 0;
    this.wave = 1;
    this.waveBannerTimer = 1.6;
    this.waveClearDelay = 0;
    this.score = 0;
    this.kills = 0;
    this.parries = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.hitStopTimer = 0;
    this.shakeTime = 0;
    this.shakeAmp = 0;
    this.flashAlpha = 0;
    this.slowEnemiesTimer = 0;
    this.chainBurstCounter = 0;

    this.blessings = {};
    this.blessingChoices = [];

    this.player = {
      x: 0,
      y: 0,
      radius: 15,
      hp: 3,
      maxHp: 3,
      charges: 3,
      maxCharges: 3,
      chargeProgress: 0,
      focus: MAX_FOCUS_SEC,
      maxFocus: MAX_FOCUS_SEC,
      invulnTimer: 0.6,
      facingAngle: -Math.PI * 0.25,
    };

    this.aim.active = false;
    this.aim.holdTime = 0;
    this.aim.iaiReady = false;
    this.aim.perfectIai = false;
    this.finisher.active = false;
    this.finisher.life = 0;
    this.scarf = this._buildScarf(0, 0);
    this.dashGhosts = [];
    this.enemies = [];
    this.projectiles = [];
    this.counterShards = [];
    this.afterimages = [];
    this.crescents = [];
    this.scars = [];
    this.slashArcs = [];
    this.corpses = [];
    this.particles = [];
    this.popups = [];
    this.rings = [];
    this.beams = [];
    this.events = [];

    this.spawnWave(1);
    this._initPetals(28);
    this.events.push({ type: 'wave', wave: 1, boss: false });
  }

  /**
   * Begin holding pointer to enter Bullet-Time and aim dash slash.
   */
  beginAim(worldX, worldY, { isTouch = false } = {}) {
    if (this.state !== 'playing') return false;
    const prevActive = this.aim.active;
    this.aim.active = true;
    this.aim.isTouch = isTouch;
    this.aim.startX = worldX;
    this.aim.startY = worldY;
    this.aim.curX = worldX;
    this.aim.curY = worldY;
    this.aim.holdTime = 0;
    this.aim.iaiReady = false;
    this.aim.perfectIai = false;
    this._recomputeAimVector();
    if (!prevActive && this.player.focus > 0.08 && this.player.charges > 0) {
      this.events.push({ type: 'bullet_time' });
    }
    return true;
  }

  updateAim(worldX, worldY) {
    if (!this.aim.active) return;
    this.aim.curX = worldX;
    this.aim.curY = worldY;
    this._recomputeAimVector();
  }

  cancelAim() {
    this.aim.active = false;
    this.aim.holdTime = 0;
    this.aim.iaiReady = false;
    this.aim.perfectIai = false;
  }

  getMaxRange() {
    return BASE_DASH_RANGE * (1 + 0.25 * this.getBlessing('longblade'));
  }

  getSlashHalfWidth() {
    const iai = this.aim.iaiReady && this.getBlessing('iaijutsu') > 0 ? 1.38 : 1;
    const perfect = this.aim.perfectIai ? 1.25 : 1;
    return SLASH_HIT_HALF_WIDTH * (1 + 0.32 * this.getBlessing('longblade')) * iai * perfect;
  }

  _recomputeAimVector() {
    const dx = this.aim.curX - this.aim.startX;
    const dy = this.aim.curY - this.aim.startY;
    const dragDist = Math.hypot(dx, dy);
    const maxRange = this.getMaxRange();

    let angle = this.player.facingAngle;
    let range = Math.min(maxRange, 220);

    if (dragDist >= 16) {
      angle = Math.atan2(dy, dx);
      range = clamp(dragDist * (this.aim.isTouch ? 1.45 : 1.15), MIN_DASH_RANGE, maxRange);
    } else {
      const pdx = this.aim.curX - this.player.x;
      const pdy = this.aim.curY - this.player.y;
      const pDist = Math.hypot(pdx, pdy);
      if (pDist >= 8) {
        angle = Math.atan2(pdy, pdx);
        range = clamp(pDist, MIN_DASH_RANGE, maxRange);
      }
    }

    const margin = ARENA_MARGIN;
    const rawX = this.player.x + Math.cos(angle) * range;
    const rawY = this.player.y + Math.sin(angle) * range;
    const endX = clamp(rawX, -this.halfW + margin, this.halfW - margin);
    const endY = clamp(rawY, -this.halfH + margin, this.halfH - margin);

    this.aim.endX = endX;
    this.aim.endY = endY;
    this.aim.angle = Math.atan2(endY - this.player.y, endX - this.player.x);
    this.aim.range = Math.hypot(endX - this.player.x, endY - this.player.y);
    this.player.facingAngle = this.aim.angle;
  }

  /**
   * Preview which enemies & parryable projectiles fall inside the aimed slash corridor.
   */
  getAimPreview() {
    if (!this.aim.active || this.state !== 'playing') {
      return { enemyIds: new Set(), orbIds: new Set(), expectedCount: 0, blockedIds: new Set() };
    }
    const ax = this.player.x;
    const ay = this.player.y;
    const bx = this.aim.endX;
    const by = this.aim.endY;
    const halfW = this.getSlashHalfWidth();
    const iai = this.getBlessing('iaijutsu') > 0 && this.aim.holdTime >= 0.3;

    const enemyIds = new Set();
    const blockedIds = new Set();
    const orbIds = new Set();

    for (const e of this.enemies) {
      if (e.dead) continue;
      const hit = segmentCircleHit(ax, ay, bx, by, e.x, e.y, e.radius + halfW * 0.52);
      if (!hit) continue;
      if (e.kind === 'warden' && !iai) {
        const approach = Math.atan2(ay - e.y, ax - e.x);
        if (Math.abs(angleDiff(approach, e.shieldAngle)) <= e.shieldHalfArc) {
          blockedIds.add(e.id);
          continue;
        }
      }
      enemyIds.add(e.id);
    }

    for (const p of this.projectiles) {
      if (segmentCircleHit(ax, ay, bx, by, p.x, p.y, p.radius + halfW * 0.65)) {
        orbIds.add(p.id);
      }
    }

    return {
      enemyIds,
      orbIds,
      blockedIds,
      expectedCount: enemyIds.size + orbIds.size,
    };
  }

  /**
   * Release pointer to unleash Instant Teleport Slash along the swept blade corridor.
   */
  releaseSlash() {
    if (this.state !== 'playing' || !this.aim.active) return null;

    this._recomputeAimVector();
    const holdTime = this.aim.holdTime;
    const iai = this.getBlessing('iaijutsu') > 0 && holdTime >= 0.3;
    const perfectIai = this.aim.perfectIai || (holdTime >= 0.26 && holdTime <= 0.62);
    const halfW = this.getSlashHalfWidth() * (perfectIai && !this.aim.perfectIai ? 1.25 : 1);
    const p0x = this.player.x;
    const p0y = this.player.y;
    let p1x = this.aim.endX;
    let p1y = this.aim.endY;
    const slashAngle = Math.atan2(p1y - p0y, p1x - p0x);
    this.aim.active = false;
    this.aim.holdTime = 0;
    this.aim.iaiReady = false;
    this.aim.perfectIai = false;

    if (this.player.charges <= 0 || Math.hypot(p1x - p0x, p1y - p0y) < 12) {
      this._spawnPopup(this.player.x, this.player.y - 28, '回气中', 'muted');
      return { executed: false, kills: 0, parries: 0, clang: false, perfectIai: false };
    }

    this.player.charges--;

    // Check Shield Warden front deflection along path — stops slash cleanly before front arc unless Iaijutsu pierce!
    let clangTriggered = false;
    let earliestBlockT = 2;
    let blockImpactX = p1x;
    let blockImpactY = p1y;

    if (!iai) {
      for (const e of this.enemies) {
        if (e.dead || e.kind !== 'warden') continue;
        const h = segmentCircleHit(p0x, p0y, p1x, p1y, e.x, e.y, e.radius + halfW * 0.45);
        if (!h) continue;
        const approach = Math.atan2(p0y - e.y, p0x - e.x);
        if (Math.abs(angleDiff(approach, e.shieldAngle)) <= e.shieldHalfArc && h.t < earliestBlockT) {
          earliestBlockT = h.t;
          clangTriggered = true;
          const stopDist = Math.max(0, Math.hypot(p1x - p0x, p1y - p0y) * h.t - 28);
          blockImpactX = p0x + Math.cos(slashAngle) * stopDist;
          blockImpactY = p0y + Math.sin(slashAngle) * stopDist;
        }
      }
    }

    if (clangTriggered) {
      p1x = clamp(blockImpactX, -this.halfW + ARENA_MARGIN, this.halfW - ARENA_MARGIN);
      p1y = clamp(blockImpactY, -this.halfH + ARENA_MARGIN, this.halfH - ARENA_MARGIN);
    }

    // Spawn 5 interpolated silhouette ghosts across the instantaneous dash line
    for (let i = 0; i < 5; i++) {
      const t = i / 5;
      const life = 0.24 - i * 0.024;
      this.dashGhosts.push({
        x: p0x + (p1x - p0x) * t,
        y: p0y + (p1y - p0y) * t,
        angle: slashAngle,
        life,
        maxLife: life,
      });
    }

    const scoreBefore = this.score;
    const res = this._applySlashCorridor(p0x, p0y, p1x, p1y, slashAngle, halfW, iai ? 2 : 1, {
      ignoreShields: iai,
      perfectIai,
      canSpawnAfterimage: true,
      canSpawnCrescent: true,
    });

    // Move player cleanly to slash end and whip scarf ribbon behind velocity vector
    this.player.x = p1x;
    this.player.y = p1y;
    this.player.facingAngle = slashAngle;
    const trailDist = Math.min(48, Math.hypot(p1x - p0x, p1y - p0y));
    for (let i = 0; i < this.scarf.length; i++) {
      const back = (i / Math.max(1, this.scarf.length - 1)) * trailDist;
      this.scarf[i].x = p1x - Math.cos(slashAngle) * back;
      this.scarf[i].y = p1y - Math.sin(slashAngle) * back;
    }

    // Wake courtyard petals along slash corridor
    this._disturbPetals(p0x, p0y, p1x, p1y, slashAngle);

    if (perfectIai) {
      const gained = this.score - scoreBefore;
      if (gained > 0) {
        this.score += Math.round(gained * 0.5);
      }
      this._spawnPopup(p1x, p1y - 34, '完美居合!', 'gold');
      this.rings.push({ x: p1x, y: p1y, r: 10, maxR: 92, life: 0.28, maxLife: 0.28, color: 'gold' });
    }

    if (clangTriggered) {
      this._spawnParticles(p1x, p1y, 14, 'spark', slashAngle + Math.PI);
      this._spawnPopup(p1x, p1y - 26, '铁壁格挡!', 'clang');
      this.shakeTime = Math.max(this.shakeTime, 0.14);
      this.shakeAmp = Math.max(this.shakeAmp, 5.5);
      this.events.push({ type: 'clang' });
    }

    // Refund charge & extend bullet-time stamina whenever stroke kills or parries!
    const success = res.kills > 0 || res.parries > 0 || res.bossHits > 0;
    if (success) {
      this.player.charges = Math.min(this.player.maxCharges, this.player.charges + 1);
      const focusBonus = 0.45 * (1 + 0.4 * this.getBlessing('deep_focus'));
      this.player.focus = Math.min(this.player.maxFocus, this.player.focus + focusBonus);
      this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.24);
      if (this.getBlessing('bloodtempo') > 0 && this.combo >= 3) {
        this.slowEnemiesTimer = 1.5;
      }
    }

    if (res.kills >= 3 && !res.bossKilled) {
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.135);
      this.flashAlpha = Math.max(this.flashAlpha, 0.68);
      this.shakeTime = Math.max(this.shakeTime, 0.28);
      this.shakeAmp = Math.max(this.shakeAmp, 12);
      this.finisher = {
        active: true,
        life: 0.36,
        maxLife: 0.36,
        x1: p0x,
        y1: p0y,
        x2: p1x,
        y2: p1y,
        kanji: '灭',
      };
      this.events.push({ type: 'finisher', boss: false, kills: res.kills, kanji: '灭' });
    }

    // Shockwave blessing on landing
    const shockLvl = this.getBlessing('shockwave');
    if (shockLvl > 0) {
      const sRad = 135 + (shockLvl - 1) * 35;
      this.rings.push({ x: p1x, y: p1y, r: 10, maxR: sRad, life: 0.28, maxLife: 0.28, color: 'blade' });
      for (const e of this.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - p1x, e.y - p1y);
        if (d <= sRad && d > 1) {
          const push = 46 + (shockLvl - 1) * 20;
          e.x = clamp(e.x + ((e.x - p1x) / d) * push, -this.halfW + ARENA_MARGIN, this.halfW - ARENA_MARGIN);
          e.y = clamp(e.y + ((e.y - p1y) / d) * push, -this.halfH + ARENA_MARGIN, this.halfH - ARENA_MARGIN);
          e.stunTimer = Math.max(e.stunTimer || 0, 0.65);
          if (e.kind === 'archer') e.aimTimer = 0;
        }
      }
    }

    this.events.push({
      type: 'slash',
      kills: res.kills,
      parries: res.parries,
      combo: this.combo,
      iai,
      perfectIai,
    });

    return {
      executed: true,
      kills: res.kills,
      parries: res.parries,
      bossHits: res.bossHits,
      clang: clangTriggered,
      perfectIai,
    };
  }

  _applySlashCorridor(
    p0x,
    p0y,
    p1x,
    p1y,
    slashAngle,
    halfW,
    baseDamage,
    {
      ignoreShields = false,
      perfectIai = false,
      canSpawnAfterimage = false,
      canSpawnCrescent = false,
      isAfterimage = false,
    } = {}
  ) {
    // Visual slash stroke & persistent brush scar
    this.slashArcs.push({
      x1: p0x,
      y1: p0y,
      x2: p1x,
      y2: p1y,
      width: (isAfterimage ? 16 : 26) * (ignoreShields || perfectIai ? 1.35 : 1),
      life: 0.3,
      maxLife: 0.3,
      iai: ignoreShields || perfectIai,
    });
    this.scars.push({
      x1: p0x,
      y1: p0y,
      x2: p1x,
      y2: p1y,
      life: 6.5,
      maxLife: 6.5,
    });
    if (this.scars.length > 26) this.scars.shift();

    let kills = 0;
    let parries = 0;
    let bossHits = 0;
    let bossKilled = false;
    const killedTwinPairs = new Map();
    const deadPositions = [];

    // 1. Cut & parry enemy projectiles into gilded homing counter-shards
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!segmentCircleHit(p0x, p0y, p1x, p1y, p.x, p.y, p.radius + halfW * 0.65)) continue;
      this.projectiles.splice(i, 1);
      parries++;
      this.parries++;
      this.combo++;
      this.comboTimer = 2.6;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.score += 180 * Math.max(1, Math.min(6, this.combo));

      this._spawnCounterShard(p.x, p.y, slashAngle, p.vx, p.vy);
      const novaLvl = this.getBlessing('parry_nova');
      if (novaLvl > 0) {
        const extra = 1 + novaLvl;
        for (let k = 0; k < extra; k++) {
          this._spawnCounterShard(p.x, p.y, slashAngle + (k - 0.5) * 0.75, 0, 0);
        }
      }
      this._spawnParticles(p.x, p.y, 10, 'parry', slashAngle);
      this._spawnPopup(p.x, p.y - 20, '弹反一闪!', 'parry');
      this.rings.push({ x: p.x, y: p.y, r: 6, maxR: 48, life: 0.25, maxLife: 0.25, color: 'parry' });
    }

    // 2. Intersect enemies & boss cores / petals
    for (const e of this.enemies) {
      if (e.dead) continue;

      if (e.kind === 'oni') {
        // Boss has destructible petals + core
        for (let pi = e.petals.length - 1; pi >= 0; pi--) {
          const pet = e.petals[pi];
          const px = e.x + Math.cos(pet.angle) * e.petalDist;
          const py = e.y + Math.sin(pet.angle) * e.petalDist;
          if (segmentCircleHit(p0x, p0y, p1x, p1y, px, py, pet.radius + halfW * 0.45)) {
            e.petals.splice(pi, 1);
            bossHits++;
            this._spawnParticles(px, py, 14, 'spark', slashAngle);
            this._spawnPopup(px, py - 18, '破甲!', 'gold');
          }
        }
        const coreHit = segmentCircleHit(p0x, p0y, p1x, p1y, e.x, e.y, e.radius + halfW * 0.48);
        if (coreHit) {
          bossHits++;
          const dmg = e.stunTimer > 0 || ignoreShields ? baseDamage * 2 : baseDamage;
          const killedBoss = this._damageEnemy(e, dmg, slashAngle, 'blade');
          if (killedBoss) {
            kills++;
            bossKilled = true;
            deadPositions.push({ x: e.x, y: e.y });
          }
        }
        continue;
      }

      const hit = segmentCircleHit(p0x, p0y, p1x, p1y, e.x, e.y, e.radius + halfW * 0.52);
      if (!hit) continue;

      if (e.kind === 'warden' && !ignoreShields && !isAfterimage) {
        const approach = Math.atan2(p0y - e.y, p0x - e.x);
        if (Math.abs(angleDiff(approach, e.shieldAngle)) <= e.shieldHalfArc) {
          continue;
        }
      }

      const killed = this._damageEnemy(e, baseDamage, slashAngle, 'blade');
      if (killed) {
        kills++;
        deadPositions.push({ x: e.x, y: e.y });
        if (e.kind === 'twins' && e.pairId) {
          killedTwinPairs.set(e.pairId, (killedTwinPairs.get(e.pairId) || 0) + 1);
        }
      }
    }

    // 3. Tethered Twins double-cleave Resonance Detonation
    for (const [pairId, count] of killedTwinPairs.entries()) {
      if (count >= 2) {
        const blastPoint = deadPositions[deadPositions.length - 1] || { x: p1x, y: p1y };
        this.rings.push({ x: blastPoint.x, y: blastPoint.y, r: 12, maxR: 185, life: 0.36, maxLife: 0.36, color: 'threat' });
        this._spawnPopup(blastPoint.x, blastPoint.y - 34, '双生共鸣爆裂!', 'gold');
        this.score += 450;
        for (const other of this.enemies) {
          if (other.dead || other.pairId === pairId) continue;
          if (Math.hypot(other.x - blastPoint.x, other.y - blastPoint.y) <= 185 + other.radius) {
            if (this._damageEnemy(other, 2, slashAngle, 'resonance')) {
              kills++;
              deadPositions.push({ x: other.x, y: other.y });
            }
          }
        }
      }
    }

    // 4. Chain Arc lightning blessing
    const arcLvl = this.getBlessing('arc');
    if (arcLvl > 0 && kills > 0) {
      const origin = deadPositions[0];
      let hops = 0;
      const maxHops = arcLvl === 1 ? 2 : 3;
      const rad = arcLvl === 1 ? 170 : 215;
      for (const e of this.enemies) {
        if (e.dead || hops >= maxHops) continue;
        if (Math.hypot(e.x - origin.x, e.y - origin.y) <= rad) {
          hops++;
          this.slashArcs.push({
            x1: origin.x,
            y1: origin.y,
            x2: e.x,
            y2: e.y,
            width: 8,
            life: 0.22,
            maxLife: 0.22,
            iai: true,
          });
          if (this._damageEnemy(e, 1, Math.atan2(e.y - origin.y, e.x - origin.x), 'arc')) {
            kills++;
            deadPositions.push({ x: e.x, y: e.y });
          }
        }
      }
    }

    // 5. Chain Burst blessing every 3 kills
    const burstLvl = this.getBlessing('chain_burst');
    if (burstLvl > 0 && kills > 0) {
      this.chainBurstCounter += kills;
      if (this.chainBurstCounter >= 3) {
        this.chainBurstCounter -= 3;
        const p = deadPositions[deadPositions.length - 1];
        const bRad = 150 + (burstLvl - 1) * 35;
        this.rings.push({ x: p.x, y: p.y, r: 8, maxR: bRad, life: 0.32, maxLife: 0.32, color: 'gold' });
        for (const e of this.enemies) {
          if (!e.dead && Math.hypot(e.x - p.x, e.y - p.y) <= bRad) {
            if (this._damageEnemy(e, 2, slashAngle, 'burst')) {
              kills++;
            }
          }
        }
      }
    }

    // 6. Afterimage & Crescent Sword-Wave blessings
    if (canSpawnAfterimage) {
      const aiLvl = this.getBlessing('afterimage');
      if (aiLvl > 0) {
        this.afterimages.push({
          x1: p0x,
          y1: p0y,
          x2: p1x,
          y2: p1y,
          angle: slashAngle,
          halfW: halfW * 0.9,
          damage: aiLvl,
          timer: 0.36,
          maxTimer: 0.36,
        });
      }
    }

    if (canSpawnCrescent) {
      const cLvl = this.getBlessing('crescent');
      if (cLvl > 0) {
        this.crescents.push({
          x: p1x,
          y: p1y,
          vx: Math.cos(slashAngle) * 760,
          vy: Math.sin(slashAngle) * 760,
          angle: slashAngle,
          radius: 36 + (cLvl - 1) * 14,
          damage: cLvl,
          life: 0.52,
          hitIds: new Set(),
        });
      }
    }

    // Hitstop + camera shake punch on satisfying kills/parries
    if (kills >= 2 || parries >= 1 || bossHits >= 1) {
      this.hitStopTimer = Math.max(this.hitStopTimer, kills >= 3 ? 0.068 : 0.044);
      this.shakeTime = Math.max(this.shakeTime, 0.16);
      this.shakeAmp = Math.max(this.shakeAmp, Math.min(12, 3.5 + kills * 1.8 + parries * 2));
      this.flashAlpha = Math.max(this.flashAlpha, kills >= 3 ? 0.24 : 0.1);
    } else if (kills === 1) {
      this.shakeTime = Math.max(this.shakeTime, 0.09);
      this.shakeAmp = Math.max(this.shakeAmp, 3.2);
    }

    return { kills, parries, bossHits, bossKilled };
  }

  _damageEnemy(e, dmg, slashAngle, source = 'blade') {
    if (e.dead) return false;
    e.hp -= dmg;
    e.flashTimer = 0.12;
    this._spawnParticles(e.x, e.y, e.kind === 'oni' ? 14 : 9, 'blood', slashAngle);

    if (e.hp > 0) {
      if (e.kind === 'oni') {
        this._spawnPopup(e.x, e.y - 38, `-${dmg}`, 'gold');
      }
      return false;
    }

    e.dead = true;
    this.kills++;
    this.combo++;
    this.comboTimer = 2.6;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;

    const basePts = e.kind === 'oni' ? 2000 : e.kind === 'warden' ? 220 : e.kind === 'twins' ? 180 : 120;
    const mult = Math.min(8, 1 + Math.floor(this.combo / 2));
    this.score += basePts * mult;

    if (this.combo >= 3) {
      this._spawnPopup(e.x, e.y - 24, `×${this.combo}`, source === 'parry' ? 'parry' : 'gold');
    }

    // Physical bisection polygon halves flying perpendicular to cut angle!
    const perp = slashAngle + Math.PI * 0.5;
    const sepSpeed = 115 + this._rand() * 55;
    const fwdSpeed = 65 + this._rand() * 45;
    for (const side of [-1, 1]) {
      this.corpses.push({
        x: e.x + Math.cos(perp) * side * 3,
        y: e.y + Math.sin(perp) * side * 3,
        vx: Math.cos(perp) * side * sepSpeed + Math.cos(slashAngle) * fwdSpeed,
        vy: Math.sin(perp) * side * sepSpeed + Math.sin(slashAngle) * fwdSpeed,
        angle: slashAngle,
        rotVel: side * (2.6 + this._rand() * 2.4),
        radius: e.radius,
        side,
        kind: e.kind,
        aimAngle: e.aimAngle || 0,
        shieldAngle: e.shieldAngle || 0,
        shieldHalfArc: e.shieldHalfArc || 1.18,
        life: 0.72,
        maxLife: 0.72,
      });
    }

    // Ember enemy splits on death into 3 parryable slow embers
    if (e.kind === 'ember') {
      const baseA = this._rand() * Math.PI * 2;
      for (let k = 0; k < 3; k++) {
        const ang = baseA + (k * Math.PI * 2) / 3;
        this.projectiles.push({
          id: this._nextEntityId++,
          x: e.x + Math.cos(ang) * 14,
          y: e.y + Math.sin(ang) * 14,
          vx: Math.cos(ang) * 210,
          vy: Math.sin(ang) * 210,
          angle: ang,
          radius: 8,
          life: 4.0,
        });
      }
    }

    if (e.kind === 'oni') {
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.16);
      this.flashAlpha = 0.72;
      this.shakeTime = 0.38;
      this.shakeAmp = 15;
      this.finisher = {
        active: true,
        life: 0.45,
        maxLife: 0.45,
        x1: e.x - Math.cos(slashAngle) * 320,
        y1: e.y - Math.sin(slashAngle) * 320,
        x2: e.x + Math.cos(slashAngle) * 320,
        y2: e.y + Math.sin(slashAngle) * 320,
        kanji: '断',
      };
      this.events.push({ type: 'finisher', boss: true, kills: 1, kanji: '断' });
      this.rings.push({ x: e.x, y: e.y, r: 18, maxR: 320, life: 0.55, maxLife: 0.55, color: 'gold' });
      this.projectiles = [];
      this.beams = [];
      if (this.player.hp < this.player.maxHp) {
        this.player.hp++;
        this._spawnPopup(this.player.x, this.player.y - 36, '+1 朱印', 'gold');
      }
    }

    return true;
  }

  _spawnCounterShard(x, y, fallbackAngle, oldVx, oldVy) {
    // Pick nearest living enemy as homing target
    let target = null;
    let bestD = Infinity;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < bestD) {
        bestD = d;
        target = e;
      }
    }
    const ang = target ? Math.atan2(target.y - y, target.x - x) : Math.atan2(-oldVy, -oldVx) || fallbackAngle;
    const speed = 780;
    this.counterShards.push({
      x,
      y,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      targetId: target ? target.id : null,
      radius: 9,
      life: 1.5,
    });
  }

  _spawnParticles(x, y, count, kind, baseAngle = 0) {
    for (let i = 0; i < count; i++) {
      const spread = (this._rand() - 0.5) * 1.9;
      const ang = baseAngle + spread;
      const spd = 80 + this._rand() * 240;
      const life = 0.22 + this._rand() * 0.28;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 1.8 + this._rand() * 2.8,
        kind,
        life,
        maxLife: life,
      });
    }
  }

  _spawnPopup(x, y, text, tone = 'gold') {
    this.popups.push({
      x,
      y,
      vy: -36,
      text,
      tone,
      life: 0.72,
      maxLife: 0.72,
    });
  }

  _hurtPlayer(sourceX, sourceY) {
    if (this.player.invulnTimer > 0 || this.state !== 'playing') return;
    this.player.hp--;
    this.player.invulnTimer = 1.15;
    this.combo = 0;
    this.comboTimer = 0;
    this.shakeTime = 0.26;
    this.shakeAmp = 10;
    this.flashAlpha = 0.35;
    this.events.push({ type: 'hurt' });
    this._spawnParticles(this.player.x, this.player.y, 18, 'threat', Math.atan2(this.player.y - sourceY, this.player.x - sourceX));
    this.rings.push({ x: this.player.x, y: this.player.y, r: 12, maxR: 170, life: 0.32, maxLife: 0.32, color: 'threat' });

    // Protective shockwave clears nearby bullets on hit
    this.projectiles = this.projectiles.filter((p) => Math.hypot(p.x - this.player.x, p.y - this.player.y) > 150);

    if (this.player.hp <= 0) {
      this.state = 'gameover';
      this.aim.active = false;
    }
  }

  spawnWave(waveNum) {
    this.wave = waveNum;
    const isBoss = waveNum % 5 === 0;
    this.waveBannerTimer = isBoss ? 2.1 : 1.35;

    if (isBoss) {
      const bossTier = Math.floor(waveNum / 5);
      const petalCount = Math.min(5, 2 + bossTier);
      const petals = [];
      for (let i = 0; i < petalCount; i++) {
        petals.push({ angle: (i * Math.PI * 2) / petalCount, radius: 15 });
      }
      this.enemies.push({
        id: this._nextEntityId++,
        kind: 'oni',
        x: 0,
        y: -Math.min(180, this.halfH * 0.45),
        vx: 0,
        vy: 0,
        radius: 30,
        hp: 4 + bossTier * 2,
        maxHp: 4 + bossTier * 2,
        petals,
        petalDist: 56,
        phase: 'orb_fan',
        phaseTimer: 1.1,
        aimAngle: Math.PI * 0.5,
        chargeVx: 0,
        chargeVy: 0,
        stunTimer: 0,
        flashTimer: 0,
        dead: false,
      });
      this.events.push({ type: 'wave', wave: waveNum, boss: true });
      return;
    }

    const totalCount = Math.min(14, 3 + waveNum);
    const marginX = this.halfW - 54;
    const marginY = this.halfH - 54;

    const pickSpawnPos = () => {
      for (let tries = 0; tries < 10; tries++) {
        const edge = Math.floor(this._rand() * 4);
        let sx = 0;
        let sy = 0;
        if (edge === 0) {
          sx = this._randRange(-marginX, marginX);
          sy = -marginY;
        } else if (edge === 1) {
          sx = this._randRange(-marginX, marginX);
          sy = marginY;
        } else if (edge === 2) {
          sx = -marginX;
          sy = this._randRange(-marginY, marginY);
        } else {
          sx = marginX;
          sy = this._randRange(-marginY, marginY);
        }
        if (Math.hypot(sx - this.player.x, sy - this.player.y) > 175) {
          return { x: sx, y: sy };
        }
      }
      return { x: marginX, y: -marginY };
    };

    let spawned = 0;
    // Guaranteed Twins pair starting Wave 4+
    if (waveNum >= 4 && spawned + 2 <= totalCount && this._rand() < 0.72) {
      const p1 = pickSpawnPos();
      const ang = this._rand() * Math.PI * 2;
      const p2 = {
        x: clamp(p1.x + Math.cos(ang) * 95, -marginX, marginX),
        y: clamp(p1.y + Math.sin(ang) * 95, -marginY, marginY),
      };
      const pairId = this._nextPairId++;
      this._addEnemy('twins', p1.x, p1.y, { pairId });
      this._addEnemy('twins', p2.x, p2.y, { pairId });
      spawned += 2;
    }

    while (spawned < totalCount) {
      const p = pickSpawnPos();
      const roll = this._rand();
      let kind = 'ronin';
      if (waveNum >= 3 && roll > 0.78) kind = 'warden';
      else if (waveNum >= 2 && roll > 0.56) kind = 'ember';
      else if (roll > 0.34) kind = 'archer';
      this._addEnemy(kind, p.x, p.y);
      spawned++;
    }
  }

  _addEnemy(kind, x, y, extra = {}) {
    const base = {
      id: this._nextEntityId++,
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      radius: kind === 'warden' ? 18 : kind === 'ember' ? 15 : 14,
      hp: 1,
      maxHp: 1,
      stateTimer: this._randRange(0.4, 1.3),
      aimTimer: 0,
      lungeTimer: 0,
      lungeDirX: 0,
      lungeDirY: 0,
      aimAngle: Math.atan2(this.player.y - y, this.player.x - x),
      shieldAngle: Math.atan2(this.player.y - y, this.player.x - x),
      shieldHalfArc: 1.18, // ~68 deg half-arc -> ~136 deg front arc
      stunTimer: 0,
      flashTimer: 0,
      dead: false,
      ...extra,
    };
    this.enemies.push(base);
    return base;
  }

  chooseBlessing(blessingId) {
    if (this.state !== 'blessing') return false;
    const def = BLESSING_MAP[blessingId];
    if (!def) return false;
    const cur = this.getBlessing(blessingId);
    if (cur >= def.maxStacks) return false;
    this.blessings[blessingId] = cur + 1;

    if (blessingId === 'twin_step') {
      this.player.maxCharges = 3 + this.blessings.twin_step;
      this.player.charges = this.player.maxCharges;
    } else if (blessingId === 'deep_focus') {
      this.player.maxFocus = MAX_FOCUS_SEC * (1 + 0.45 * this.blessings.deep_focus);
      this.player.focus = this.player.maxFocus;
    } else if (blessingId === 'renewal') {
      this.player.maxHp = Math.min(5, this.player.maxHp + 1);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 1);
    }

    this.state = 'playing';
    this.blessingChoices = [];
    const nextWave = this.wave + 1;
    this.spawnWave(nextWave);
    this.events.push({ type: 'wave', wave: nextWave, boss: nextWave % 5 === 0 });
    return true;
  }

  _offerBlessings() {
    const pool = BLESSINGS.filter((b) => this.getBlessing(b.id) < b.maxStacks);
    if (pool.length === 0) return false;
    const picked = [];
    const copy = pool.slice();
    while (picked.length < 3 && copy.length > 0) {
      const idx = Math.floor(this._rand() * copy.length);
      picked.push(copy.splice(idx, 1)[0]);
    }
    this.blessingChoices = picked;
    this.state = 'blessing';
    this.aim.active = false;
    return true;
  }

  step(rawDt) {
    if (this.state !== 'playing') return;
    const realDt = Math.min(0.05, Math.max(0.001, rawDt));

    if (this.waveBannerTimer > 0) this.waveBannerTimer = Math.max(0, this.waveBannerTimer - realDt);
    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - realDt);
    if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - realDt * 2.4);

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - realDt);
      return;
    }

    if (this.finisher.active) {
      this.finisher.life -= realDt;
      if (this.finisher.life <= 0) {
        this.finisher.active = false;
        this.finisher.life = 0;
      }
    }

    // Bullet-Time resource & scaling
    let timeScale = 1.0;
    if (this.aim.active && this.player.focus > 0) {
      this.aim.holdTime += realDt;
      if (this.getBlessing('iaijutsu') > 0 && this.aim.holdTime >= 0.3) {
        this.aim.iaiReady = true;
      }
      const prevPerfect = this.aim.perfectIai;
      const inSweetSpot = this.aim.holdTime >= 0.26 && this.aim.holdTime <= 0.62;
      this.aim.perfectIai = inSweetSpot;
      if (!prevPerfect && inSweetSpot) {
        this.events.push({ type: 'perfect_iai' });
      }
      this.player.focus = Math.max(0, this.player.focus - realDt);
      if (this.player.focus > 0) {
        timeScale = BULLET_TIME_SCALE;
      }
    } else {
      this.aim.perfectIai = false;
      this.player.focus = Math.min(this.player.maxFocus, this.player.focus + realDt * 0.42);
    }

    const worldDt = realDt * timeScale;
    const enemyDt = worldDt * (this.slowEnemiesTimer > 0 ? 0.65 : 1.0);
    this.simTime += worldDt;

    this._stepScarf(realDt);
    this._stepPetals(realDt * (timeScale < 1 ? 0.25 : 1.0));

    if (this.slowEnemiesTimer > 0) {
      this.slowEnemiesTimer = Math.max(0, this.slowEnemiesTimer - realDt);
    }
    if (this.player.invulnTimer > 0) {
      this.player.invulnTimer = Math.max(0, this.player.invulnTimer - worldDt);
    }

    // Combo decay (uses real/gentle pacing so bullet-time doesn't erase combo unfairly)
    if (this.combo > 0) {
      this.comboTimer -= worldDt * 0.85;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }

    // Natural dash charge recovery
    if (this.player.charges < this.player.maxCharges) {
      const rate = 1 / (1.05 / (1 + 0.28 * this.getBlessing('twin_step')));
      this.player.chargeProgress += realDt * rate;
      if (this.player.chargeProgress >= 1) {
        this.player.chargeProgress -= 1;
        this.player.charges = Math.min(this.player.maxCharges, this.player.charges + 1);
      }
    } else {
      this.player.chargeProgress = 0;
    }

    // Update delayed Afterimage echoes
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const ai = this.afterimages[i];
      ai.timer -= worldDt;
      if (ai.timer <= 0) {
        this.afterimages.splice(i, 1);
        this._applySlashCorridor(ai.x1, ai.y1, ai.x2, ai.y2, ai.angle, ai.halfW, ai.damage, {
          ignoreShields: true,
          isAfterimage: true,
        });
      }
    }

    // Update Crescent Sword-Waves
    for (let i = this.crescents.length - 1; i >= 0; i--) {
      const c = this.crescents[i];
      c.x += c.vx * worldDt;
      c.y += c.vy * worldDt;
      c.life -= worldDt;
      for (const e of this.enemies) {
        if (e.dead || c.hitIds.has(e.id)) continue;
        if (Math.hypot(e.x - c.x, e.y - c.y) <= c.radius + e.radius) {
          c.hitIds.add(e.id);
          this._damageEnemy(e, c.damage, c.angle, 'crescent');
        }
      }
      if (c.life <= 0) this.crescents.splice(i, 1);
    }

    // Update Parried Homing Counter-Shards
    for (let i = this.counterShards.length - 1; i >= 0; i--) {
      const s = this.counterShards[i];
      s.life -= worldDt;
      let target = s.targetId ? this.enemies.find((e) => !e.dead && e.id === s.targetId) : null;
      if (!target) {
        target = this.enemies.find((e) => !e.dead) || null;
        s.targetId = target ? target.id : null;
      }
      if (target) {
        const ang = Math.atan2(target.y - s.y, target.x - s.x);
        const speed = 820;
        s.vx = Math.cos(ang) * speed;
        s.vy = Math.sin(ang) * speed;
      }
      s.x += s.vx * worldDt;
      s.y += s.vy * worldDt;

      let consumed = false;
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - s.x, e.y - s.y) <= e.radius + s.radius + 6) {
          const dmg = e.kind === 'oni' ? 2 : 2;
          this._damageEnemy(e, dmg, Math.atan2(s.vy, s.vx), 'parry');
          this._spawnParticles(s.x, s.y, 10, 'parry', Math.atan2(s.vy, s.vx));
          consumed = true;
          break;
        }
      }
      if (consumed || s.life <= 0 || Math.abs(s.x) > this.halfW + 60 || Math.abs(s.y) > this.halfH + 60) {
        this.counterShards.splice(i, 1);
      }
    }

    // Update Enemy AI & Attacks
    this._stepEnemies(enemyDt);

    // Update Enemy Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.x += p.vx * enemyDt;
      p.y += p.vy * enemyDt;
      p.life -= enemyDt;
      if (Math.hypot(p.x - this.player.x, p.y - this.player.y) <= p.radius + this.player.radius - 2) {
        this.projectiles.splice(i, 1);
        this._hurtPlayer(p.x, p.y);
        continue;
      }
      if (p.life <= 0 || Math.abs(p.x) > this.halfW + 40 || Math.abs(p.y) > this.halfH + 40) {
        this.projectiles.splice(i, 1);
      }
    }

    // Update Boss Laser Beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.timer -= enemyDt;
      if (b.timer <= 0) {
        if (!b.fired) {
          b.fired = true;
          b.fireLife = 0.22;
          if (segmentCircleHit(b.x1, b.y1, b.x2, b.y2, this.player.x, this.player.y, this.player.radius + 10)) {
            this._hurtPlayer(b.x1, b.y1);
          }
        } else {
          b.fireLife -= enemyDt;
          if (b.fireLife <= 0) this.beams.splice(i, 1);
        }
      }
    }

    // VFX decay
    for (let i = this.dashGhosts.length - 1; i >= 0; i--) {
      this.dashGhosts[i].life -= realDt;
      if (this.dashGhosts[i].life <= 0) this.dashGhosts.splice(i, 1);
    }
    for (let i = this.slashArcs.length - 1; i >= 0; i--) {
      this.slashArcs[i].life -= realDt;
      if (this.slashArcs[i].life <= 0) this.slashArcs.splice(i, 1);
    }
    for (let i = this.scars.length - 1; i >= 0; i--) {
      this.scars[i].life -= worldDt;
      if (this.scars[i].life <= 0) this.scars.splice(i, 1);
    }
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      c.x += c.vx * realDt;
      c.y += c.vy * realDt;
      c.vx *= Math.exp(-realDt * 3.8);
      c.vy *= Math.exp(-realDt * 3.8);
      c.angle += c.rotVel * realDt;
      c.life -= realDt;
      if (c.life <= 0) this.corpses.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * realDt;
      p.y += p.vy * realDt;
      p.vx *= Math.exp(-realDt * 5);
      p.vy *= Math.exp(-realDt * 5);
      p.life -= realDt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= realDt;
      const p = 1 - Math.max(0, r.life) / r.maxLife;
      r.r = r.maxR * Math.pow(p, 0.55);
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y += pop.vy * realDt;
      pop.life -= realDt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    // Prune dead enemies & advance wave
    this.enemies = this.enemies.filter((e) => !e.dead);
    if (this.enemies.length === 0) {
      if (this.waveClearDelay <= 0) {
        this.waveClearDelay = 0.45;
      } else {
        this.waveClearDelay -= realDt;
        if (this.waveClearDelay <= 0) {
          this.waveClearDelay = 0;
          const shouldBless = this.wave === 2 || this.wave === 4 || this.wave % 5 === 0 || (this.wave > 5 && this.wave % 2 === 1);
          if (shouldBless && this._offerBlessings()) {
            return;
          }
          const next = this.wave + 1;
          this.spawnWave(next);
          this.events.push({ type: 'wave', wave: next, boss: next % 5 === 0 });
        }
      }
    }
  }

  _stepEnemies(dt) {
    const px = this.player.x;
    const py = this.player.y;
    const margin = ARENA_MARGIN;

    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.flashTimer > 0) e.flashTimer = Math.max(0, e.flashTimer - dt);
      if (e.stunTimer > 0) {
        e.stunTimer = Math.max(0, e.stunTimer - dt);
        continue;
      }

      const dx = px - e.x;
      const dy = py - e.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const toPlayerAngle = Math.atan2(dy, dx);

      if (e.kind === 'oni') {
        this._stepBoss(e, dt, px, py, dist, toPlayerAngle);
        continue;
      }

      if (e.kind === 'ronin' || e.kind === 'twins') {
        if (e.lungeTimer > 0) {
          e.lungeTimer -= dt;
          if (e.lungeTimer <= 0.25) {
            e.x += e.lungeDirX * 370 * dt;
            e.y += e.lungeDirY * 370 * dt;
          }
        } else {
          const speed = e.kind === 'twins' ? 88 : 96;
          e.x += (dx / dist) * speed * dt;
          e.y += (dy / dist) * speed * dt;
          if (dist < 135) {
            e.lungeTimer = 0.65; // 0.40s windup then 0.25s lunge
            e.lungeDirX = dx / dist;
            e.lungeDirY = dy / dist;
          }
        }
        e.x = clamp(e.x, -this.halfW + margin, this.halfW - margin);
        e.y = clamp(e.y, -this.halfH + margin, this.halfH - margin);
        if (Math.hypot(px - e.x, py - e.y) <= e.radius + this.player.radius - 2) {
          this._hurtPlayer(e.x, e.y);
        }
      } else if (e.kind === 'archer') {
        // Keep comfortable range & lock trembling sightline before firing parryable crimson orb
        if (e.aimTimer > 0) {
          e.aimTimer -= dt;
          if (e.aimTimer > 0.22) {
            e.aimAngle = toPlayerAngle;
          }
          if (e.aimTimer <= 0) {
            const spd = 415;
            this.projectiles.push({
              id: this._nextEntityId++,
              x: e.x + Math.cos(e.aimAngle) * 18,
              y: e.y + Math.sin(e.aimAngle) * 18,
              vx: Math.cos(e.aimAngle) * spd,
              vy: Math.sin(e.aimAngle) * spd,
              angle: e.aimAngle,
              radius: 8,
              life: 3.4,
            });
            e.stateTimer = 1.65;
          }
        } else {
          const desired = 250;
          const moveSign = dist < desired - 40 ? -1 : dist > desired + 40 ? 1 : 0;
          e.x += (dx / dist) * 65 * moveSign * dt;
          e.y += (dy / dist) * 65 * moveSign * dt;
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.aimTimer = 1.05;
            e.aimAngle = toPlayerAngle;
          }
        }
        e.x = clamp(e.x, -this.halfW + margin, this.halfW - margin);
        e.y = clamp(e.y, -this.halfH + margin, this.halfH - margin);
      } else if (e.kind === 'warden') {
        // Turns shield moderately slowly toward player so sharp flank dashes work cleanly!
        const diff = angleDiff(toPlayerAngle, e.shieldAngle);
        const turnRate = 1.35 * dt;
        e.shieldAngle = normalizeAngle(e.shieldAngle + clamp(diff, -turnRate, turnRate));
        e.x += (dx / dist) * 58 * dt;
        e.y += (dy / dist) * 58 * dt;
        e.x = clamp(e.x, -this.halfW + margin, this.halfW - margin);
        e.y = clamp(e.y, -this.halfH + margin, this.halfH - margin);
        if (Math.hypot(px - e.x, py - e.y) <= e.radius + this.player.radius - 2) {
          this._hurtPlayer(e.x, e.y);
        }
      } else if (e.kind === 'ember') {
        e.x += (dx / dist) * 84 * dt;
        e.y += (dy / dist) * 84 * dt;
        e.x = clamp(e.x, -this.halfW + margin, this.halfW - margin);
        e.y = clamp(e.y, -this.halfH + margin, this.halfH - margin);
        if (Math.hypot(px - e.x, py - e.y) <= e.radius + this.player.radius - 2) {
          this._hurtPlayer(e.x, e.y);
        }
      }
    }
  }

  _stepBoss(b, dt, px, py, dist, toPlayerAngle) {
    for (const pet of b.petals) {
      pet.angle = normalizeAngle(pet.angle + 0.95 * dt);
    }

    b.phaseTimer -= dt;
    if (b.phase === 'orb_fan') {
      const drift = 42;
      b.x += Math.cos(toPlayerAngle) * drift * dt;
      b.y += Math.sin(toPlayerAngle) * drift * dt;
      if (b.phaseTimer <= 0) {
        const count = 5;
        for (let i = 0; i < count; i++) {
          const ang = toPlayerAngle + (i - (count - 1) * 0.5) * 0.28;
          this.projectiles.push({
            id: this._nextEntityId++,
            x: b.x + Math.cos(ang) * 32,
            y: b.y + Math.sin(ang) * 32,
            vx: Math.cos(ang) * 355,
            vy: Math.sin(ang) * 355,
            angle: ang,
            radius: 9,
            life: 3.6,
          });
        }
        b.phase = 'beam_sweep';
        b.phaseTimer = 1.45;
        b.aimAngle = toPlayerAngle;
        this.beams.push({
          x1: b.x,
          y1: b.y,
          x2: b.x + Math.cos(toPlayerAngle) * 900,
          y2: b.y + Math.sin(toPlayerAngle) * 900,
          timer: 0.9,
          maxTimer: 0.9,
          fired: false,
          fireLife: 0,
        });
      }
    } else if (b.phase === 'beam_sweep') {
      if (b.phaseTimer <= 0) {
        b.phase = 'charge_windup';
        b.phaseTimer = 0.75;
        b.aimAngle = toPlayerAngle;
      }
    } else if (b.phase === 'charge_windup') {
      b.aimAngle = toPlayerAngle;
      if (b.phaseTimer <= 0) {
        b.phase = 'charge_rush';
        b.phaseTimer = 0.55;
        b.chargeVx = Math.cos(b.aimAngle) * 580;
        b.chargeVy = Math.sin(b.aimAngle) * 580;
      }
    } else if (b.phase === 'charge_rush') {
      b.x += b.chargeVx * dt;
      b.y += b.chargeVy * dt;
      if (Math.hypot(px - b.x, py - b.y) <= b.radius + this.player.radius - 2) {
        this._hurtPlayer(b.x, b.y);
      }
      const hitWall =
        Math.abs(b.x) >= this.halfW - b.radius - 6 ||
        Math.abs(b.y) >= this.halfH - b.radius - 6;
      if (hitWall || b.phaseTimer <= 0) {
        b.x = clamp(b.x, -this.halfW + b.radius + 14, this.halfW - b.radius - 14);
        b.y = clamp(b.y, -this.halfH + b.radius + 14, this.halfH - b.radius - 14);
        b.stunTimer = 1.1; // Vulnerable exposed core!
        b.phase = 'orb_fan';
        b.phaseTimer = 1.2;
        this._spawnPopup(b.x, b.y - 42, '破绽露出!', 'gold');
      }
    }

    b.x = clamp(b.x, -this.halfW + b.radius + 14, this.halfW - b.radius - 14);
    b.y = clamp(b.y, -this.halfH + b.radius + 14, this.halfH - b.radius - 14);
  }

  _stepScarf(dt) {
    if (!this.scarf || this.scarf.length === 0) return;
    const anchorX = this.player.x - Math.cos(this.player.facingAngle) * 4;
    const anchorY = this.player.y - Math.sin(this.player.facingAngle) * 4;
    this.scarf[0].x = anchorX;
    this.scarf[0].y = anchorY;

    const windAngle = Math.PI * 0.85;
    const segLen = 5.6;
    for (let i = 1; i < this.scarf.length; i++) {
      const node = this.scarf[i];
      const flutter = Math.sin(this.simTime * 5.2 + i * 0.85) * 14;
      node.x += (Math.cos(windAngle) * 26 - Math.cos(this.player.facingAngle) * 18) * dt;
      node.y += (Math.sin(windAngle) * 18 + flutter) * dt;
    }

    for (let iter = 0; iter < 4; iter++) {
      this.scarf[0].x = anchorX;
      this.scarf[0].y = anchorY;
      for (let i = 1; i < this.scarf.length; i++) {
        const prev = this.scarf[i - 1];
        const cur = this.scarf[i];
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        const d = Math.hypot(dx, dy) || 0.001;
        if (d > segLen || d < segLen * 0.45) {
          const pull = (d - segLen) / d;
          cur.x -= dx * pull;
          cur.y -= dy * pull;
        }
      }
    }
  }

  _stepPetals(dt) {
    if (!this.petals || this.petals.length === 0) return;
    const damp = Math.exp(-dt * 2.4);
    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i];
      const baseVx = -18 + Math.sin(this.simTime * 0.7 + i) * 7;
      const baseVy = 15 + Math.cos(this.simTime * 0.6 + i * 0.7) * 5;
      p.vx = p.vx * damp + baseVx * (1 - damp);
      p.vy = p.vy * damp + baseVy * (1 - damp);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      p.tilt += p.vtilt * dt;

      if (p.x < -this.halfW - 18) p.x = this.halfW + 14;
      else if (p.x > this.halfW + 18) p.x = -this.halfW - 14;
      if (p.y > this.halfH + 18) p.y = -this.halfH - 14;
      else if (p.y < -this.halfH - 18) p.y = this.halfH + 14;
    }
  }

  _disturbPetals(p0x, p0y, p1x, p1y, slashAngle) {
    if (!this.petals || this.petals.length === 0) return;
    const dx = p1x - p0x;
    const dy = p1y - p0y;
    const lenSq = Math.max(1, dx * dx + dy * dy);
    const nx = -Math.sin(slashAngle);
    const ny = Math.cos(slashAngle);
    for (const p of this.petals) {
      const t = clamp(((p.x - p0x) * dx + (p.y - p0y) * dy) / lenSq, 0, 1);
      const projX = p0x + dx * t;
      const projY = p0y + dy * t;
      const ox = p.x - projX;
      const oy = p.y - projY;
      const d = Math.hypot(ox, oy);
      if (d <= 95) {
        const strength = (1 - d / 95) * 320;
        const side = ox * nx + oy * ny >= 0 ? 1 : -1;
        p.vx += Math.cos(slashAngle) * strength * 0.7 + nx * side * strength * 0.85;
        p.vy += Math.sin(slashAngle) * strength * 0.7 + ny * side * strength * 0.85;
        p.vrot = side * (6.5 + this._rand() * 4.5);
      }
    }
  }

  getComboRank() {
    return getComboRank(this.combo);
  }

  getRank() {
    return getRankTitle(this.score);
  }
}
