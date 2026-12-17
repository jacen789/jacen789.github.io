import {
  createPetals,
  createScarfNodes,
  disturbPetalsAlongSlash,
  stepPetals,
  stepScarf,
} from './ambient.js';
import {
  applySlashCorridor,
  computeAimPreview,
  damageEnemy,
  getIaiStats,
  getMaxRange as computeMaxRange,
  getSlashHalfWidth as computeSlashHalfWidth,
  recomputeAimVector,
  releaseSlash as executeReleaseSlash,
  spawnCounterShard,
} from './combat.js';
import {
  ARENA_HALF_H,
  ARENA_HALF_W,
  ARENA_MARGIN,
  BLESSINGS,
  BLESSING_MAP,
  BULLET_TIME_SCALE,
  MAX_FOCUS_SEC,
  MIN_DASH_RANGE,
  getComboRank,
  getDailyDateKey,
  getRankTitle,
  hashStringSeed,
  mulberry32,
} from './constants.js';
import { stepEnemies } from './enemy-ai.js';
import { captureTrial } from './trial.js';
import { angleDiff, clamp, normalizeAngle, segmentCircleHit } from './math.js';
import { addEnemy, spawnWave as spawnArenaWave } from './waves.js';

export { angleDiff, clamp, normalizeAngle, segmentCircleHit };

const MAX_PARTICLES = 180;

export class IssenWorld {
  constructor({ rng = Math.random, mode = 'endless', dailyKey = null } = {}) {
    this._baseRng = rng;
    this.rng = rng;
    this.mode = mode;
    this.dailyKey = dailyKey || getDailyDateKey();

    this.halfW = ARENA_HALF_W;
    this.halfH = ARENA_HALF_H;

    this.awaitingInput = false;
    this.breath = 0;
    this.hint = '';
    this.hintTime = 0;
    this.lastHurt = '';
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

    this.scarf = createScarfNodes(8, 0, 0, this.player.facingAngle);
    this.dashGhosts = [];
    this.petals = createPetals(28, {
      minX: -this.halfW,
      maxX: this.halfW,
      minY: -this.halfH,
      maxY: this.halfH,
      rng: this.rng,
    });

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

  _initPetals(count = 28) {
    this.petals = createPetals(count, {
      minX: -this.halfW,
      maxX: this.halfW,
      minY: -this.halfH,
      maxY: this.halfH,
      rng: this.rng,
    });
  }

  setArenaSize(halfW, halfH) {
    this.halfW = Math.max(240, halfW);
    this.halfH = Math.max(240, halfH);
    const margin = ARENA_MARGIN;
    this.player.x = clamp(this.player.x, -this.halfW + margin, this.halfW - margin);
    this.player.y = clamp(this.player.y, -this.halfH + margin, this.halfH - margin);
    for (const e of this.enemies) {
      e.x = clamp(e.x, -this.halfW + margin, this.halfW - margin);
      e.y = clamp(e.y, -this.halfH + margin, this.halfH - margin);
    }
    if (this.aim.active) recomputeAimVector(this);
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

  startRun({ mode = 'endless', dailyKey = null, waitForInput = false, relaxed = false, trialSeed } = {}) {
    this.awaitingInput = waitForInput;
    this.trial = null;
    this.banked = false;
    this.trialSeed = mode === 'endless' ? (trialSeed ?? Math.floor(this._baseRng() * 4294967296)) >>> 0 : null;
    this.relaxed = this.usedRelaxed = mode === 'endless' && relaxed;
    this.canResumeRun = mode === 'endless';
    this.breath = 0;
    this.hint = '';
    this.hintTime = 0;
    this.lastHurt = '';
    this.mode = mode;
    if (dailyKey) this.dailyKey = dailyKey;
    this.rng = mode === 'daily' ? mulberry32(hashStringSeed(`issen-${this.dailyKey}`)) : this._baseRng;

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
    this.scarf = createScarfNodes(8, 0, 0, this.player.facingAngle);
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
  }

  beginAim(worldX, worldY, { isTouch = false, snapRadius = 0 } = {}) {
    if (this.state !== 'playing' || this.waveClearDelay > 0) return false;
    this.awaitingInput = false;
    const prevActive = this.aim.active;
    this.aim.active = true;
    this.aim.isTouch = isTouch;
    this.aim.snapRadius = snapRadius;
    this.aim.startX = worldX;
    this.aim.startY = worldY;
    this.aim.curX = worldX;
    this.aim.curY = worldY;
    this.aim.holdTime = 0;
    this.aim.iaiReady = false;
    this.aim.perfectIai = false;
    recomputeAimVector(this);
    if (!prevActive && this.player.focus > 0.08 && this.player.charges > 0) {
      this.events.push({ type: 'bullet_time' });
    }
    return true;
  }

  resumeFromPause() {
    if (this.state !== 'paused') return false;
    this.state = 'playing';
    // Let the player look at the battlefield again before any incoming hit.
    // During wave transitions there is no valid target to tap.
    if (this.mode === 'endless' && !this.awaitingInput && this.waveClearDelay <= 0 &&
        !this.finisher.active && this.enemies.some(e => !e.dead)) {
      this.awaitingInput = true;
      this.showHint('准备好后，点一个目标继续。', 1.65);
    }
    return true;
  }

  resumeRun() {
    if (this.mode !== 'endless' || this.state !== 'gameover' || !this.canResumeRun) return false;
    this.canResumeRun = false;
    this.state = 'playing';
    this.awaitingInput = true;
    this.projectiles.length = this.beams.length = 0;
    this.shakeTime = this.flashAlpha = this.hitStopTimer = 0;
    const p = this.player;
    p.hp = p.maxHp;
    if (this.trial) this.trial = { ...this.trial, canResumeRun: false, hp: p.maxHp };
    p.focus = p.maxFocus;
    p.invulnTimer = 2.1;
    p.charges = p.maxCharges;
    this.breath = 2;
    this.showHint('生命已恢复，点一个目标继续。', 2);
    return true;
  }

  setRelaxed(enabled) {
    if (this.mode !== 'endless') return;
    this.relaxed = Boolean(enabled);
    this.usedRelaxed ||= this.relaxed;
    if (this.trial) this.trial = { ...this.trial, relaxed: this.relaxed, usedRelaxed: this.usedRelaxed };
  }

  updateAim(worldX, worldY) {
    if (!this.aim.active) return;
    this.aim.curX = worldX;
    this.aim.curY = worldY;
    recomputeAimVector(this);
  }

  cancelAim() {
    this.aim.active = false;
    this.aim.holdTime = 0;
    this.aim.iaiReady = false;
    this.aim.perfectIai = false;
  }

  getMaxRange() {
    return computeMaxRange(this);
  }

  getSlashHalfWidth() {
    return computeSlashHalfWidth(this);
  }

  getAimPreview(out = null) {
    return computeAimPreview(this, out);
  }

  releaseSlash() {
    return executeReleaseSlash(this);
  }

  _applySlashCorridor(p0x, p0y, p1x, p1y, slashAngle, halfW, baseDamage, opts) {
    return applySlashCorridor(this, p0x, p0y, p1x, p1y, slashAngle, halfW, baseDamage, opts);
  }

  _damageEnemy(e, dmg, slashAngle, source = 'blade') {
    return damageEnemy(this, e, dmg, slashAngle, source);
  }

  _spawnCounterShard(x, y, fallbackAngle, oldVx, oldVy) {
    spawnCounterShard(this, x, y, fallbackAngle, oldVx, oldVy);
  }

  _spawnParticles(x, y, count, kind, baseAngle = 0) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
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

  showHint(text, seconds = 2.4) {
    this.hint = text;
    this.hintTime = seconds;
  }

  _hurtPlayer(sourceX, sourceY, reason = '敌人靠得太近了，点它就能冲过去。') {
    if (this.player.invulnTimer > 0 || this.state !== 'playing') return;
    this.player.hp--;
    this.player.invulnTimer = 1.15;
    this.lastHurt = reason;
    if (this.mode === 'endless') {
      this.breath = 1.35;
      this.player.charges = Math.max(this.player.charges, 1);
      this.player.focus = this.player.maxFocus;
      this.showHint(reason);
    }
    this.combo = 0;
    this.comboTimer = 0;
    this.shakeTime = 0.26;
    this.shakeAmp = 10;
    this.flashAlpha = 0.35;
    this.events.push({ type: 'hurt' });
    this._spawnParticles(
      this.player.x,
      this.player.y,
      18,
      'threat',
      Math.atan2(this.player.y - sourceY, this.player.x - sourceX)
    );
    this.rings.push({ x: this.player.x, y: this.player.y, r: 12, maxR: 170, life: 0.32, maxLife: 0.32, color: 'threat' });

    this.projectiles = this.projectiles.filter((p) => Math.hypot(p.x - this.player.x, p.y - this.player.y) > 150);

    if (this.player.hp <= 0) {
      this.state = 'gameover';
      this.aim.active = false;
    }
  }

  spawnWave(waveNum) {
    const key = this.mode === 'daily' ? this.dailyKey : this.trialSeed;
    this.rng = mulberry32(hashStringSeed('issen-' + key + '-wave-' + waveNum));
    spawnArenaWave(this, waveNum);
    this.trial = captureTrial(this);
  }

  _addEnemy(kind, x, y, extra = {}) {
    return addEnemy(this, kind, x, y, extra);
  }

  // A boss clear is a complete short run in its own right. Choosing to finish
  // must not spend the last life or turn into a defeat / revival prompt.
  get atMilestone() {
    return this.mode === 'endless' && this.state === 'blessing' && this.wave % 5 === 0;
  }

  bankTrial() {
    if (!this.atMilestone) return false;
    this.banked = true;
    this.canResumeRun = false;
    this.state = 'gameover';
    this.trial = null;
    this.blessingChoices = [];
    return true;
  }

  continueTrial() {
    if (!this.atMilestone || this.blessingChoices.length) return false;
    this.state = 'playing';
    this.spawnWave(this.wave + 1);
    return true;
  }

  chooseBlessing(blessingId) {
    if (this.state !== 'blessing') return false;
    const def = BLESSING_MAP[blessingId];
    if (!def || (this.blessingChoices.length && !this.blessingChoices.includes(def))) return false;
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
    this.spawnWave(this.wave + 1);
    return true;
  }

  _offerBlessings() {
    const pool = BLESSINGS.filter((b) => this.getBlessing(b.id) < b.maxStacks);
    if (!pool.length && !(this.mode === 'endless' && this.wave % 5 === 0)) return false;
    const key = this.mode === 'daily' ? this.dailyKey : this.trialSeed;
    const pick = mulberry32(hashStringSeed('issen-' + key + '-draft-' + this.wave));
    const picked = [];
    const copy = pool.slice();
    if (this.mode === 'endless' && (this.wave === 2 || this.wave === 4)) {
      // Always provide one useful, low-complexity option in the opening drafts.
      const first = this.player.hp < this.player.maxHp ? 'renewal' : this.wave === 2 ? 'longblade' : 'afterimage';
      const i = copy.findIndex(b => b.id === first);
      if (i !== -1) picked.push(copy.splice(i, 1)[0]);
    }
    while (picked.length < 3 && copy.length > 0) {
      const idx = Math.floor(pick() * copy.length);
      picked.push(copy.splice(idx, 1)[0]);
    }
    this.blessingChoices = picked;
    this.state = 'blessing';
    this.trial = captureTrial(this);
    this.aim.active = false;
    return true;
  }

  step(rawDt) {
    if (this.state !== 'playing') return;
    const realDt = Math.min(0.05, Math.max(0.001, rawDt));

    if (this.awaitingInput) {
      this._stepPetals(realDt);
      return;
    }

    this.hintTime = Math.max(0, this.hintTime - realDt);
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

    let timeScale = 1.0;
    if (this.aim.active && this.player.focus > 0) {
      this.aim.holdTime += realDt;
      const iaiStats = getIaiStats(this);
      if (iaiStats.lvl > 0 && iaiStats.ready) {
        this.aim.iaiReady = true;
      }
      this.player.focus = Math.max(0, this.player.focus - realDt);
      const prevPerfect = this.aim.perfectIai;
      const inSweetSpot = this.player.focus > 0 && this.aim.holdTime >= 0.26 && this.aim.holdTime <= 0.62;
      this.aim.perfectIai = inSweetSpot;
      if (!prevPerfect && inSweetSpot) {
        this.events.push({ type: 'perfect_iai' });
      }
      if (this.player.focus > 0) {
        timeScale = BULLET_TIME_SCALE;
      }
    } else {
      this.aim.perfectIai = false;
      if (!this.aim.active) this.player.focus = Math.min(this.player.maxFocus, this.player.focus + realDt * 0.42);
    }

    const worldDt = realDt * timeScale;
    const tempoLvl = this.getBlessing('bloodtempo');
    const tempoScale = this.slowEnemiesTimer > 0 ? (tempoLvl >= 2 ? 0.5 : 0.65) : 1.0;
    // Slow motion after a hit gives time to find the next move. Resource and
    // interface timers continue at normal speed so a mistake never locks input.
    const pace = this.mode === 'endless' ? Math.min(1, .42 + .075 * (this.wave - 1)) : 1;
    const enemyDt = worldDt * tempoScale * pace * (this.relaxed ? .5 : 1) * (this.breath > 0 ? .18 : 1);
    this.breath = Math.max(0, this.breath - realDt);
    this.simTime += worldDt;

    this._stepScarf(realDt);
    this._stepPetals(realDt * (timeScale < 1 ? 0.25 : 1.0));

    if (this.slowEnemiesTimer > 0) {
      this.slowEnemiesTimer = Math.max(0, this.slowEnemiesTimer - realDt);
    }
    if (this.player.invulnTimer > 0) {
      this.player.invulnTimer = Math.max(0, this.player.invulnTimer - worldDt);
    }

    if (this.combo > 0) {
      this.comboTimer -= worldDt * 0.85;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }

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
          this._damageEnemy(e, 2, Math.atan2(s.vy, s.vx), 'parry');
          this._spawnParticles(s.x, s.y, 10, 'parry', Math.atan2(s.vy, s.vx));
          consumed = true;
          break;
        }
      }
      if (consumed || s.life <= 0 || Math.abs(s.x) > this.halfW + 60 || Math.abs(s.y) > this.halfH + 60) {
        this.counterShards.splice(i, 1);
      }
    }

    if (!this.enemies.some(e => !e.dead)) {
      // The last ember or boss shot cannot take a win away during the transition.
      this.projectiles.length = this.beams.length = 0;
    }
    stepEnemies(this, enemyDt);
    if (this.aim.active && this.aim.snapRadius) recomputeAimVector(this);
    if (this.state !== 'playing') return;

    let impact = null;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.x += p.vx * enemyDt;
      p.y += p.vy * enemyDt;
      p.life -= enemyDt;
      if (Math.hypot(p.x - this.player.x, p.y - this.player.y) <= p.radius + this.player.radius - 2) {
        this.projectiles.splice(i, 1);
        impact = p;
        continue;
      }
      if (p.life <= 0 || Math.abs(p.x) > this.halfW + 40 || Math.abs(p.y) > this.halfH + 40) {
        this.projectiles.splice(i, 1);
      }
    }
    // _hurtPlayer clears nearby shots. Finish traversing the original array first.
    if (impact) this._hurtPlayer(impact.x, impact.y, '点飞来的光球，可以把它弹回去。');
    if (this.state !== 'playing') return;

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.timer -= enemyDt;
      if (b.timer <= 0) {
        if (!b.fired) {
          b.fired = true;
          b.fireLife = 0.22;
          if (segmentCircleHit(b.x1, b.y1, b.x2, b.y2, this.player.x, this.player.y, this.player.radius + 10)) {
            this._hurtPlayer(b.x1, b.y1, '红线亮起时，点旁边的空地躲开。');
            if (this.state !== 'playing') return;
          }
        } else {
          b.fireLife -= enemyDt;
          if (b.fireLife <= 0) this.beams.splice(i, 1);
        }
      }
    }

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

    // In-place compaction avoids per-frame array allocation
    let writeIdx = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      if (!this.enemies[i].dead) this.enemies[writeIdx++] = this.enemies[i];
    }
    this.enemies.length = writeIdx;

    if (this.enemies.length === 0) {
      if (this.waveClearDelay <= 0) {
        this.cancelAim();
        this.waveClearDelay = this.mode === 'endless' && this.wave <= 4 ? .95 : .45;
        if (this.mode === 'endless') {
          this.showHint(this.wave % 5 === 0 ? '鬼面已破 · 五阵告捷' : '第 ' + this.wave + ' 阵已破', this.waveClearDelay);
        }
      } else {
        this.waveClearDelay -= realDt;
        if (this.waveClearDelay <= 0) {
          this.waveClearDelay = 0;
          const shouldBless =
            this.wave === 2 || this.wave === 4 || this.wave % 5 === 0 || (this.wave > 5 && this.wave % 2 === 1);
          if (shouldBless && this._offerBlessings()) {
            return;
          }
          this.spawnWave(this.wave + 1);
        }
      }
    }
  }

  _stepScarf(dt) {
    const anchorX = this.player.x - Math.cos(this.player.facingAngle) * 4;
    const anchorY = this.player.y - Math.sin(this.player.facingAngle) * 4;
    stepScarf(this.scarf, anchorX, anchorY, this.player.facingAngle, dt, this.simTime);
  }

  _stepPetals(dt) {
    stepPetals(
      this.petals,
      {
        minX: -this.halfW - 18,
        maxX: this.halfW + 18,
        minY: -this.halfH - 18,
        maxY: this.halfH + 18,
      },
      dt,
      this.simTime
    );
  }

  _disturbPetals(p0x, p0y, p1x, p1y, slashAngle) {
    disturbPetalsAlongSlash(this.petals, p0x, p0y, p1x, p1y, slashAngle, { rng: this.rng });
  }

  getComboRank() {
    return getComboRank(this.combo);
  }

  getRank() {
    return getRankTitle(this.score);
  }
}
