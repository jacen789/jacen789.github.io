import {
  AI_STANCES,
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_FOUNTAINS,
  ARENA_OBSTACLES,
  CANVAS_H,
  CANVAS_W,
  CAMERA_VIEW_MODES,
  COMBAT_DEPTH_CONFIG,
  CONTROL_TUNING,
  CORE_MODULES,
  DEFAULT_CAMERA_MODE,
  DEFAULT_HERO_IDX,
  ENERGY_ORB_CONFIG,
  HEAD_R,
  HERO_ROSTER,
  MAX_ARENA_SNAKES,
  MAX_SNAKE_LENGTH,
  MECHA_PICKUP_TYPES,
  MOBA_BUFF_CONFIG,
  RAINBOW,
  SKILL_CONFIG,
  SKILL_TYPES,
  SNAKE_BASE_SPEED,
  SPEED_LEVELS,
  TEAM_BLUE,
  TEAM_RED,
  WIN_KILLS,
  WORLD_H,
  WORLD_W,
  FX_PALETTE,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { buildBalanced5v5Roster } from '../core/roster.js';
import {
  advancePulseKnockback,
  computeSnakeSpeed,
  createSnake,
  getSnakeLength,
  getSnakeTier,
  stepBotUltWindup,
  stepSnakeTurnAndMove,
  stepUnitDash,
} from './unit.js';
import {
  checkGraze,
  growSnake,
  healSnake,
  resolveSnakeCollision,
  respawnHumanSnake,
  syncSnakeMaxHp,
} from './combat.js';
import { stepBarrageArrows, stepSniperBeams } from './projectiles.js';
import { performBasicAttack } from './basic-attack.js';
import {
  collectWorldPickups,
  destroyDecoy as destroyDecoyImpl,
  detonateBlazeMine as detonateBlazeMineImpl,
  stepBlazeZones,
  stepDecoys,
} from './hazards.js';
import {
  activateHeroSkill,
  activateRecover,
  applySkillToSnake,
  getFrostEffect,
  stepSnakeSkillTimers,
} from './skills.js';
import {
  getTeamBase,
  initArenaNeutrals,
  initArenaStructures,
  stepStructuresAndNeutrals,
} from './objectives.js';
import {
  isPointOccupied as isPointOccupiedImpl,
  pickPointAroundAnchor as pickPointAroundAnchorImpl,
  pickPointInWorld as pickPointInWorldImpl,
  pickSafeSpawn as pickSafeSpawnImpl,
  resolveMeteorImpact as resolveMeteorImpactImpl,
  spawnAmbientEnergyOrb as spawnAmbientEnergyOrbImpl,
  spawnBoostRing as spawnBoostRingImpl,
  spawnDeathOrbs as spawnDeathOrbsImpl,
  spawnPortals as spawnPortalsImpl,
  stepWorldVFX,
  triggerMeteorDrop as triggerMeteorDropImpl,
} from './arena-events.js';
import { ArenaAI } from './ai.js';
import { SpatialGrid } from './spatial-grid.js';

export function newDuelPlayerStats() {
  return {
    pvpKills: 0,
    botKills: 0,
    deaths: 0,
    assists: 0,
    damageDealt: 0,
    healingDone: 0,
    comboCount: 0,
    comboTimer: 0,
    maxCombo: 0,
    maxLen: 5,
  };
}

export class SimulationWorld {
  constructor({ ai = new ArenaAI() } = {}) {
    this.ai = ai;
    this.worldW = WORLD_W;
    this.worldH = WORLD_H;

    this.state = 'menu';
    this.duelMode = false;
    this.speedIdx = 2; // 1.0x default
    this.aiEnabled = false;
    this.aiStance = 'balanced';
    this.usedAIThisRun = false;

    this.preferredHeroIdx = DEFAULT_HERO_IDX;
    this.preferredTeam = TEAM_BLUE;
    this.preferredCoreMod = 0;
    this.localPlayerName = '我';

    this.simTime = 0;
    this.elapsed = 0;
    this.teamKills = [0, 0];
    this.winnerTeam = null;
    this.gameoverReason = '';
    this.gameoverVictory = false;

    this.nextBotId = 1;
    this.localSnakeId = 'player_0';

    this.snakes = [];
    this.pendingSpawns = [];
    this.boostRings = [];
    this.portals = [];
    this.bushes = ARENA_BUSHES;
    this.obstacles = ARENA_OBSTACLES;
    this.bases = ARENA_BASES;
    this.fountains = ARENA_FOUNTAINS;
    this.structures = [];
    this.neutrals = [];
    this.energyOrbs = [];
    this.blazeZones = [];
    this.decoys = [];
    this.barrageArrows = [];
    this.sniperBeams = [];
    this.meteorEvent = null;
    this._meteorTimer = COMBAT_DEPTH_CONFIG.meteorIntervalSec || SKILL_CONFIG.meteorInterval || 55;
    this.overdrivePhaseActive = false;
    this._passiveGrowthAcc = 0;
    this._worldMaintainCd = 0;
    this._orbSpawnCd = ENERGY_ORB_CONFIG.respawnInterval || 3.5;
    this._steerTick = 0;
    this._aiPruneAcc = 0;
    this.segGrid = new SpatialGrid(160);
    this.unitGrid = new SpatialGrid(200);
    this._segQueryScratch = [];
    this._segNodePool = [];
    this._unitNodePool = [];

    this.activeBotSpecs = [];
    const makeHeroStat = () => ({ kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 });
    this.heroStats = HERO_ROSTER.map(makeHeroStat);
    this.teamHeroStats = [HERO_ROSTER.map(makeHeroStat), HERO_ROSTER.map(makeHeroStat)];
    this.duelStats = Array.from({ length: MAX_ARENA_SNAKES }, () => newDuelPlayerStats());

    this.comboCount = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.firstBloodDone = false;
    this.aiPlan = null;

    this.cameraMode = DEFAULT_CAMERA_MODE;
    this.camX = WORLD_W * 0.5;
    this.camY = WORLD_H * 0.5;
    this.camZoom = 1.0;
    this._camLookX = 0;
    this._camLookY = 0;
    this._camBaseX = WORLD_W * 0.5;
    this._camBaseY = WORLD_H * 0.5;
    this._camAimPanX = 0;
    this._camAimPanY = 0;
    this._camSkillAim = null;
    this._camPeek = null;
    this._camPunchX = 0;
    this._camPunchY = 0;
    this._camZoomPunch = 0;
    this._hitStopTimer = 0;

    this.particles = [];
    this.shockwaves = [];
    this.vfxArcs = [];
    this.slashArcs = [];
    this.afterimages = [];
    this.castFlares = [];
    this.groundDecals = [];
    this.minimapPings = [];
    this.popups = [];
    this.banner = null;
    this.shakeMag = 0;
    this.shakeTime = 0;

    this.soundEvents = [];
    this.shakeEvents = [];
    this.vibrateEvents = [];
    this.netEvents = [];
    this.killFeedEvents = [];
    this.uiDirty = false;
    this.leaderboardDirty = false;
    this._localSnakeCache = null;
  }

  getLocalSnake() {
    const c = this._localSnakeCache;
    if (c && c.id === this.localSnakeId && (this.snakes[0] === c || this.snakes.includes(c))) {
      return c;
    }
    const found = this.snakes.find((s) => s.id === this.localSnakeId) || null;
    this._localSnakeCache = found;
    return found;
  }

  getSnakeById(id) {
    return this.snakes.find((s) => s.id === id) || null;
  }

  getHumanSnake(playerId) {
    return this.snakes.find((s) => s.kind !== 'bot' && s.playerId === playerId) || null;
  }

  getOwnerTeam(ownerId, fallbackTeam = -1) {
    const found = this.snakes.find((s) => s.id === ownerId);
    if (found && Number.isInteger(found.team)) return found.team;
    return Number.isInteger(fallbackTeam) ? fallbackTeam : -1;
  }

  getBaseSpeedPx() {
    if (this.duelMode) return SNAKE_BASE_SPEED;
    return SNAKE_BASE_SPEED * (SPEED_LEVELS[this.speedIdx] ?? 1.0);
  }

  getSnakeSpeedPx(snake = this.getLocalSnake()) {
    if (!snake) return this.getBaseSpeedPx();
    const frostFx = getFrostEffect(this, snake);
    return computeSnakeSpeed(snake, this.getBaseSpeedPx(), frostFx);
  }

  pushSound(type, arg = null) {
    this.soundEvents.push({ type, arg });
  }

  pushShake(mag, duration) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeEvents.push({ mag, duration });
  }

  pushVibrate(pattern) {
    this.vibrateEvents.push(pattern);
  }

  pushKillFeed(entry) {
    if (!entry) return;
    this.killFeedEvents.push(entry);
    if (this.killFeedEvents.length > 8) this.killFeedEvents.shift();
  }

  pushNetFx(kind, pid, x, y, val = 0) {
    this.netEvents.push({ kind: 'fx', fx: kind, pid, x, y, val });
  }

  pushNetKill(pid, victim, x, y, streak = 1) {
    this.netEvents.push({ kind: 'kill', pid, victim, x, y, streak });
  }

  pushNetDeath(pid, reason, x, y) {
    this.netEvents.push({ kind: 'death', pid, reason, x, y });
  }

  drainEvents() {
    const out = {
      soundEvents: this.soundEvents,
      shakeEvents: this.shakeEvents,
      vibrateEvents: this.vibrateEvents,
      netEvents: this.netEvents,
      killFeedEvents: this.killFeedEvents,
    };
    this.soundEvents = [];
    this.shakeEvents = [];
    this.vibrateEvents = [];
    this.netEvents = [];
    this.killFeedEvents = [];
    return out;
  }

  showBanner(text, color = '#7dd3fc', duration = 2.6) {
    this.banner = { text, color, life: duration, maxLife: duration };
  }

  addPopup(x, y, text, color = '#fde047', scale = 1.0, life = 0.82, opts = null) {
    this.popups.push({
      x,
      y,
      text,
      color,
      scale,
      life,
      maxLife: life,
      vx: opts?.vx || 0,
      vy: opts?.vy,
      gravity: opts?.gravity || 0,
    });
    if (this.popups.length > 18) this.popups.shift();
  }

  addGroundDecal(x, y, radius, style = 'scorch', color = '#fb923c', life = 8.0) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (!this.groundDecals) this.groundDecals = [];
    const dc = {
      x,
      y,
      radius: Math.max(12, radius || 36),
      style: style || 'scorch',
      color,
      life,
      maxLife: life,
      rot: ((x * 13 + y * 7) % 628) / 100,
    };
    this.groundDecals.push(dc);
    if (this.groundDecals.length > 28) {
      const idx = this.groundDecals.findIndex((d) => d && d.style !== 'crater');
      if (idx >= 0) this.groundDecals.splice(idx, 1);
      else this.groundDecals.shift();
    }
    return dc;
  }

  addMinimapPing(x, y, color = '#38bdf8', maxRadius = 26, life = 1.4) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (!this.minimapPings) this.minimapPings = [];
    const mp = { x, y, color, maxRadius, life, maxLife: life };
    this.minimapPings.push(mp);
    if (this.minimapPings.length > 12) this.minimapPings.shift();
    return mp;
  }

  pushCameraPunch(dx, dy, mag = 6) {
    const d = Math.hypot(dx || 0, dy || 0) || 1;
    const ux = (dx || 0) / d;
    const uy = (dy || 0) / d;
    this._camPunchX = clamp((this._camPunchX || 0) + ux * mag, -18, 18);
    this._camPunchY = clamp((this._camPunchY || 0) + uy * mag, -18, 18);
    this._camZoomPunch = Math.min(0.025, (this._camZoomPunch || 0) + mag * 0.0018);
  }

  triggerHitStop(sec = 0.03) {
    this._hitStopTimer = Math.max(this._hitStopTimer || 0, Math.min(0.045, sec));
  }

  addSlashArc(x, y, angle, radius = 175, spread = 1.92, color = '#fbbf24', empowered = false, life = 0.22) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const arc = {
      x,
      y,
      angle,
      radius,
      spread,
      color,
      empowered: Boolean(empowered),
      life,
      maxLife: life,
    };
    this.slashArcs.push(arc);
    if (this.slashArcs.length > 24) this.slashArcs.shift();
    return arc;
  }

  addShockwave(x, y, maxRadius, color = '#38bdf8', style = 'ring', opts = null) {
    const sw = {
      x,
      y,
      radius: opts?.radius ?? 14,
      maxRadius: Math.max(24, maxRadius || 96),
      color,
      style: style || 'ring',
      alpha: opts?.alpha ?? 0.88,
      maxAlpha: opts?.alpha ?? 0.88,
      decay: opts?.decay ?? 2.25,
      speed: opts?.speed ?? 10.5,
      rot: opts?.rot ?? (Math.random() * Math.PI * 2),
      vrot: opts?.vrot ?? 1.8,
    };
    this.shockwaves.push(sw);
    if (this.shockwaves.length > 32) this.shockwaves.shift();
    return sw;
  }

  addVfxArc(x1, y1, x2, y2, color = '#f43f5e', style = 'lightning', life = 0.22) {
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) return null;
    const arc = {
      x1,
      y1,
      x2,
      y2,
      color,
      style: style || 'lightning',
      life,
      maxLife: life,
      seed: Math.random() * 100,
    };
    this.vfxArcs.push(arc);
    if (this.vfxArcs.length > 28) this.vfxArcs.shift();
    return arc;
  }

  spawnBurst(cx, cy, color, count, qualityScale = 1, opts = null) {
    const scaledCount = qualityScale < 0.9 ? Math.max(2, Math.round(count * qualityScale)) : Math.min(count, 18);
    const maxParticles = 180;
    const room = Math.max(0, maxParticles - this.particles.length);
    const n = Math.min(scaledCount, Math.max(2, room));
    if (this.particles.length + n > maxParticles) {
      this.particles.splice(0, this.particles.length + n - maxParticles);
    }
    const shape = opts?.shape || 'spark';
    const speedMin = opts?.speedMin ?? (shape === 'cross' ? 36 : 80);
    const speedSpan = opts?.speedSpan ?? (shape === 'cross' ? 68 : 175);
    const sizeMin = opts?.sizeMin ?? (shape === 'cross' ? 5.2 : 3.0);
    const sizeSpan = opts?.sizeSpan ?? 3.8;
    const lifeBase = opts?.life ?? (shape === 'cross' ? 0.48 : 0.34);
    const isHex = typeof color === 'string';
    const secondary = opts?.secondary || null;
    for (let i = 0; i < n; i++) {
      const angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.52;
      const speed = speedMin + Math.random() * speedSpan;
      const hex = isHex
        ? (secondary && (i & 1) === 1 ? secondary : color)
        : color === RAINBOW
          ? FX_PALETTE[i % 4].main
          : (FX_PALETTE[color] || FX_PALETTE[0]).main;
      const life = lifeBase + Math.random() * 0.18;
      this.particles.push({
        x: cx,
        y: cy,
        vx: shape === 'cross' ? (Math.random() - 0.5) * 70 : Math.cos(angle) * speed,
        vy: shape === 'cross' ? -(55 + Math.random() * 75) : Math.sin(angle) * speed,
        size: sizeMin + Math.random() * sizeSpan,
        color: hex,
        shape,
        life,
        maxLife: life,
        rot: shape === 'spark' ? angle : Math.random() * Math.PI,
        vrot: shape === 'cross' ? 0 : (Math.random() - 0.5) * 11,
      });
    }
  }

  destroyDecoy(idx, color = '#38bdf8', excludeSnakeId = null) {
    return destroyDecoyImpl(this, idx, color, excludeSnakeId);
  }

  addAfterimage(snake, life = 0.24) {
    if (!snake || !Number.isFinite(snake.x) || !Number.isFinite(snake.y)) return null;
    if (!this.afterimages) this.afterimages = [];
    const af = {
      x: snake.x,
      y: snake.y,
      angle: snake.angle || 0,
      heroIdx: snake.heroIdx ?? DEFAULT_HERO_IDX,
      team: snake.team ?? TEAM_BLUE,
      color: snake.skin?.main || '#38bdf8',
      life,
      maxLife: life,
    };
    this.afterimages.push(af);
    if (this.afterimages.length > 36) this.afterimages.shift();
    return af;
  }

  addCastFlare(x, y, color = '#38bdf8', angle = null, kind = 'burst', life = 0.28) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (!this.castFlares) this.castFlares = [];
    const cf = {
      x,
      y,
      color,
      angle: Number.isFinite(angle) ? angle : null,
      kind,
      life,
      maxLife: life,
    };
    this.castFlares.push(cf);
    if (this.castFlares.length > 24) this.castFlares.shift();
    return cf;
  }

  detonateBlazeMine(z) {
    return detonateBlazeMineImpl(this, z);
  }

  healAlly(target, amount, color = '#4ade80', caster = null) {
    return healSnake(this, target, amount, color, caster);
  }

  triggerBasicAttack(snake = this.getLocalSnake(), aimAngle = null) {
    if (!snake || snake.dead || this.state !== 'playing') return false;
    if (snake.input && aimAngle !== undefined) {
      snake.input.attackAimAngle = Number.isFinite(aimAngle) ? aimAngle : null;
    }
    if ((snake.attackCd || 0) <= 0) {
      return performBasicAttack(this, snake, Number.isFinite(aimAngle) ? aimAngle : (snake.input?.attackAimAngle ?? null));
    }
    if (snake.input) {
      snake.input.attackQueued = true;
    }
    return false;
  }

  setBasicAttackHold(held, snake = this.getLocalSnake(), aimAngle = null) {
    if (!snake?.input) return;
    snake.input.attackHeld = Boolean(held);
    if (Number.isFinite(aimAngle)) {
      snake.input.attackAimAngle = aimAngle;
    } else if (!held) {
      snake.input.attackAimAngle = null;
    }
    if (held && !snake.dead && this.state === 'playing' && (snake.attackCd || 0) <= 0) {
      performBasicAttack(this, snake, snake.input.attackAimAngle ?? null);
    }
  }

  getFountainSpawnPoint(team, slotIndex = 0) {
    const t = team === 1 ? 1 : 0;
    const f = ARENA_FOUNTAINS?.[t] || ARENA_FOUNTAINS?.[0] || {
      x: t === 1 ? WORLD_W - 200 : 200,
      y: t === 1 ? 200 : WORLD_H - 200,
      r: 140,
    };
    const centerAng = Math.atan2(WORLD_H * 0.5 - f.y, WORLD_W * 0.5 - f.x);
    const fan = ((slotIndex % 5) - 2) * 0.34;
    const rad = slotIndex === 0 ? 44 : 48 + (slotIndex % 2) * 30;
    const minB = HEAD_R + 18;
    const x = clamp(f.x + Math.cos(centerAng + fan) * rad, minB, WORLD_W - minB);
    const y = clamp(f.y + Math.sin(centerAng + fan) * rad, minB, WORLD_H - minB);
    return { x, y, angle: centerAng };
  }

  _resetMatchState() {
    this.ai.reset();
    this.simTime = 0;
    this.elapsed = 0;
    this.teamKills = [0, 0];
    this.winnerTeam = null;
    this.gameoverReason = '';
    this.gameoverVictory = false;
    this.nextBotId = 1;
    this.snakes = [];
    this._localSnakeCache = null;
    this.pendingSpawns = [];
    this.boostRings = [];
    this.portals = [];
    this.bushes = ARENA_BUSHES;
    this.obstacles = ARENA_OBSTACLES;
    this.bases = ARENA_BASES;
    this.fountains = ARENA_FOUNTAINS;
    initArenaStructures(this);
    initArenaNeutrals(this);
    this.energyOrbs = [];
    this.blazeZones = [];
    this.decoys = [];
    this.barrageArrows = [];
    this.sniperBeams = [];
    this.meteorEvent = null;
    this._meteorTimer = COMBAT_DEPTH_CONFIG.meteorIntervalSec || SKILL_CONFIG.meteorInterval || 55;
    this.overdrivePhaseActive = false;
    this._passiveGrowthAcc = 0;
    this._worldMaintainCd = 0;
    this._orbSpawnCd = ENERGY_ORB_CONFIG.respawnInterval || 3.5;
    this._steerTick = 0;
    this._aiPruneAcc = 0;
    this.segGrid?.clear();
    this.unitGrid?.clear();

    const makeHeroStat = () => ({ kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 });
    this.heroStats = HERO_ROSTER.map(makeHeroStat);
    this.teamHeroStats = [HERO_ROSTER.map(makeHeroStat), HERO_ROSTER.map(makeHeroStat)];
    this.duelStats = Array.from({ length: MAX_ARENA_SNAKES }, () => newDuelPlayerStats());
    this.comboCount = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.firstBloodDone = false;
    this.aiPlan = null;

    this._camBaseX = WORLD_W * 0.5;
    this._camBaseY = WORLD_H * 0.5;
    this._camAimPanX = 0;
    this._camAimPanY = 0;
    this._camSkillAim = null;
    this._camPeek = null;
    this._camPunchX = 0;
    this._camPunchY = 0;
    this._camZoomPunch = 0;
    this._hitStopTimer = 0;

    this.particles = [];
    this.shockwaves = [];
    this.vfxArcs = [];
    this.slashArcs = [];
    this.afterimages = [];
    this.castFlares = [];
    this.groundDecals = [];
    this.minimapPings = [];
    this.popups = [];
    this.banner = null;
    this.shakeMag = 0;
    this.shakeTime = 0;
    this.drainEvents();
  }

  startSolo({ heroIdx = this.preferredHeroIdx, team = this.preferredTeam, coreMod = this.preferredCoreMod, aiEnabled = false, name = this.localPlayerName, winKills = WIN_KILLS } = {}) {
    this.duelMode = false;
    this.winKills = Number.isInteger(winKills) && winKills >= 5 ? winKills : WIN_KILLS;
    this.preferredHeroIdx = heroIdx;
    this.preferredTeam = team === 1 ? 1 : 0;
    this.preferredCoreMod = Number.isInteger(coreMod) ? coreMod : (this.preferredCoreMod || 0);
    this.localPlayerName = name || '我';
    this.aiEnabled = Boolean(aiEnabled);
    this.usedAIThisRun = Boolean(aiEnabled);

    this._resetMatchState();
    this.localSnakeId = 'player_0';

    const spawn = this.getFountainSpawnPoint(this.preferredTeam, 0);
    const local = createSnake({
      id: this.localSnakeId,
      kind: 'local',
      playerId: 0,
      name: this.localPlayerName,
      team: this.preferredTeam,
      heroIdx: this.preferredHeroIdx,
      coreMod: this.preferredCoreMod,
      x: spawn.x,
      y: spawn.y,
      angle: spawn.angle,
      length: 5,
    });
    syncSnakeMaxHp(local, true);
    this.snakes.push(local);

    for (let i = 0; i < 2; i++) this.spawnBoostRing(true);
    for (let i = 0; i < (ENERGY_ORB_CONFIG.maxAmbient || 6); i++) this.spawnAmbientEnergyOrb(true);
    this.spawnPortals();
    this.syncArenaRoster();
    this.snapCameraToLocal();
    this.state = 'playing';
    this.uiDirty = true;
    this.leaderboardDirty = true;
    return local;
  }

  startMultiplayer({ players = [], localPlayerId = 0, speedIndex = 2, winKills = WIN_KILLS } = {}) {
    this.duelMode = true;
    this.winKills = Number.isInteger(winKills) && winKills >= 5 ? winKills : WIN_KILLS;
    this.speedIdx = speedIndex;
    this.aiEnabled = false;
    this.usedAIThisRun = false;

    this._resetMatchState();
    const list = Array.isArray(players) && players.length > 0
      ? players
      : [{ id: 0, name: this.localPlayerName, heroIdx: this.preferredHeroIdx, team: TEAM_BLUE, coreMod: this.preferredCoreMod }];

    const blueList = list.filter((p) => (p.team === 1 ? 1 : 0) === 0);
    const redList = list.filter((p) => (p.team === 1 ? 1 : 0) === 1);

    const placeSide = (sideList, team) => {
      sideList.forEach((p, idx) => {
        const spawn = this.getFountainSpawnPoint(team, idx);
        const isLocal = p.id === localPlayerId;
        const id = isLocal ? `player_${p.id}` : `remote_${p.id}`;
        if (isLocal) this.localSnakeId = id;
        const sn = createSnake({
          id,
          kind: isLocal ? 'local' : 'remote',
          playerId: p.id,
          name: p.name || `玩家 ${p.id + 1}`,
          team,
          heroIdx: Number.isInteger(p.heroIdx) ? p.heroIdx : (p.color ?? DEFAULT_HERO_IDX),
          coreMod: Number.isInteger(p.coreMod) ? p.coreMod : (isLocal ? (this.preferredCoreMod || 0) : 0),
          x: spawn.x,
          y: spawn.y,
          angle: spawn.angle,
          length: 5,
        });
        syncSnakeMaxHp(sn, true);
        this.snakes.push(sn);
      });
    };

    placeSide(blueList, 0);
    placeSide(redList, 1);

    for (let i = 0; i < 2; i++) this.spawnBoostRing(true);
    for (let i = 0; i < (ENERGY_ORB_CONFIG.maxAmbient || 6); i++) this.spawnAmbientEnergyOrb(true);
    this.spawnPortals();
    this.syncArenaRoster();
    this.snapCameraToLocal();
    this.state = 'playing';
    this.uiDirty = true;
    this.leaderboardDirty = true;
  }

  addRemoteHuman({ playerId = 1, heroIdx = null, team = null, label = '', x = null, y = null, angle = null } = {}) {
    const local = this.getLocalSnake();
    const fallbackIdx = (local?.heroIdx ?? 0) === 1 ? 0 : 1;
    const rIdx = Number.isInteger(heroIdx) ? ((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length : fallbackIdx;
    const resolvedTeam = Number.isInteger(team) ? (team === 1 ? 1 : 0) : TEAM_RED;
    const teamHumans = this.snakes.filter((s) => s.kind !== 'bot' && s.team === resolvedTeam).length;
    const fallbackSpawn = this.getFountainSpawnPoint(resolvedTeam, teamHumans);
    const spawnX = Number.isFinite(x) ? x : fallbackSpawn.x;
    const spawnY = Number.isFinite(y) ? y : fallbackSpawn.y;
    const spawnAng = Number.isFinite(angle) ? angle : fallbackSpawn.angle;

    const sn = createSnake({
      id: `remote_${playerId}`,
      kind: 'remote',
      playerId,
      name: label || HERO_ROSTER[rIdx]?.name || `玩家 ${playerId + 1}`,
      team: resolvedTeam,
      heroIdx: rIdx,
      x: spawnX,
      y: spawnY,
      angle: spawnAng,
      length: 5,
    });
    syncSnakeMaxHp(sn, true);
    this.snakes.push(sn);
    this.syncArenaRoster();
    return sn;
  }

  convertRemoteHumanToBot(playerId) {
    const sn = this.getHumanSnake(playerId);
    if (!sn || sn.kind === 'local') return false;
    const oldName = sn.name;
    const hero = HERO_ROSTER[sn.heroIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
    sn.id = `bot_${this.nextBotId++}`;
    sn.kind = 'bot';
    sn.playerId = -1;
    sn.name = hero.name;
    sn.skillCooldowns[2] = Math.max(sn.skillCooldowns[2] || 0, 2.0);
    sn.abilityCooldown = sn.skillCooldowns[2];
    sn.abilityWindup = 0;
    if (Array.isArray(this.activeBotSpecs)) {
      this.activeBotSpecs.push({ team: sn.team, heroIdx: sn.heroIdx, role: sn.role });
    }
    this.showBanner(`🤖 ${oldName} 已离线，AI 接管 ${hero.name} 继续参战`, '#94a3b8', 2.4);
    this.leaderboardDirty = true;
    return true;
  }

  syncArenaRoster() {
    const humans = this.snakes.filter((s) => s.kind !== 'bot');
    const humanEntries = humans.map((h) => ({ heroIdx: h.heroIdx, team: h.team }));
    const { bots } = buildBalanced5v5Roster(humanEntries);
    this.activeBotSpecs = bots;

    const neededByKey = new Map();
    for (const b of bots) {
      const k = `${b.team}:${b.heroIdx}`;
      neededByKey.set(k, (neededByKey.get(k) || 0) + 1);
    }

    const activeByKey = new Map();
    const teamSlotCount = [
      humans.filter((h) => h.team === 0).length,
      humans.filter((h) => h.team === 1).length,
    ];
    this.snakes = this.snakes.filter((sn) => {
      if (sn.kind !== 'bot') return true;
      const k = `${sn.team}:${sn.heroIdx}`;
      const need = neededByKey.get(k) || 0;
      const have = activeByKey.get(k) || 0;
      if (have >= need) return false;
      activeByKey.set(k, have + 1);
      teamSlotCount[sn.team === 1 ? 1 : 0] += 1;
      return true;
    });

    this.pendingSpawns = this.pendingSpawns.filter((p) => {
      const k = `${p.team}:${p.heroIdx}`;
      const need = neededByKey.get(k) || 0;
      const have = activeByKey.get(k) || 0;
      if (have >= need) return false;
      activeByKey.set(k, have + 1);
      return true;
    });

    for (const b of bots) {
      const k = `${b.team}:${b.heroIdx}`;
      const have = activeByKey.get(k) || 0;
      const need = neededByKey.get(k) || 0;
      if (have >= need) continue;
      activeByKey.set(k, have + 1);
      const tIdx = b.team === 1 ? 1 : 0;
      const slotIdx = teamSlotCount[tIdx]++;
      const pt = this.getFountainSpawnPoint(b.team, slotIdx);
      const bot = this._createBot(pt.x, pt.y, b.heroIdx, b.team);
      bot.angle = pt.angle;
      bot.targetAngle = pt.angle;
      bot.dirX = Math.cos(pt.angle);
      bot.dirY = Math.sin(pt.angle);
      this.snakes.push(bot);
    }
  }

  getHeroStat(team, heroIdx) {
    if (!Number.isInteger(heroIdx) || heroIdx < 0 || heroIdx >= HERO_ROSTER.length) return null;
    if (Number.isInteger(team) && this.teamHeroStats) {
      const tIdx = team === TEAM_RED ? 1 : 0;
      if (this.teamHeroStats[tIdx]?.[heroIdx]) return this.teamHeroStats[tIdx][heroIdx];
    }
    return this.heroStats?.[heroIdx] || null;
  }

  _createBot(x, y, heroIdx, team, length = 5) {
    const local = this.getLocalSnake();
    const angle = local ? Math.atan2(local.y - y, local.x - x) : 0;
    const hIdx = ((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length;
    const st = this.getHeroStat(team, hIdx) || { kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 };
    const bot = createSnake({
      id: `bot_${this.nextBotId++}`,
      kind: 'bot',
      playerId: -1,
      team,
      heroIdx: hIdx,
      x,
      y,
      angle,
      length: Math.max(5, Math.min(MAX_SNAKE_LENGTH, length || 5)),
      kills: st.kills,
      deaths: st.deaths,
    });
    bot.assists = st.assists || 0;
    bot.damageDealt = st.damageDealt || 0;
    bot.healingDone = st.healingDone || 0;
    syncSnakeMaxHp(bot, true);
    return bot;
  }

  queueBotRespawn(heroIdx, team, delaySec = 4.5, retainLen = 5) {
    const pt = this.getFountainSpawnPoint(team, this.pendingSpawns.length + 1);
    this.pendingSpawns.push({
      x: pt.x,
      y: pt.y,
      heroIdx: ((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length,
      team: team === 1 ? 1 : 0,
      timer: delaySec,
      retainLen: Math.max(5, Math.min(MAX_SNAKE_LENGTH, retainLen || 5)),
    });
  }

  isSnakeInBush(snake) {
    if (!snake) return false;
    for (const b of this.bushes || ARENA_BUSHES) {
      const dx = snake.x - b.x;
      const dy = snake.y - b.y;
      if (dx * dx + dy * dy <= b.r * b.r) return b;
    }
    return false;
  }

  isSnakeStealthedFrom(snake, viewerTeam) {
    if (!snake || snake.dead || (snake.team ?? TEAM_RED) === viewerTeam) return false;
    const bush = this.isSnakeInBush(snake);
    if (!bush) return false;
    if ((snake.combatDelay || 0) >= 1.5) return false;
    const revealR2 = (bush.r + 75) * (bush.r + 75);
    for (const s of this.snakes) {
      if (!s || s.dead || (s.team ?? TEAM_RED) !== viewerTeam) continue;
      const bdx = s.x - bush.x;
      const bdy = s.y - bush.y;
      if (bdx * bdx + bdy * bdy <= revealR2) return false;
      const sdx = s.x - snake.x;
      const sdy = s.y - snake.y;
      if (sdx * sdx + sdy * sdy <= 32400) return false;
    }
    return true;
  }

  cycleAiStance() {
    const idx = AI_STANCES.indexOf(this.aiStance);
    this.aiStance = AI_STANCES[(idx + 1) % AI_STANCES.length];
    return this.aiStance;
  }

  recordHeroKill(snakeId) {
    const sn = this.getSnakeById(snakeId);
    const hIdx = sn?.heroIdx;
    if (!Number.isInteger(hIdx)) return;
    const st = this.getHeroStat(sn?.team, hIdx);
    if (!st) return;
    st.kills += 1;
    if (this.heroStats?.[hIdx] && this.heroStats[hIdx] !== st) {
      this.heroStats[hIdx].kills += 1;
    }
    if (sn && sn.kind === 'bot') {
      sn.kills = st.kills;
    }
  }

  recordHeroDeath(heroIdx, team = null) {
    if (!Number.isInteger(heroIdx)) return;
    const st = this.getHeroStat(team, heroIdx);
    if (!st) return;
    st.deaths += 1;
    if (this.heroStats?.[heroIdx] && this.heroStats[heroIdx] !== st) {
      this.heroStats[heroIdx].deaths += 1;
    }
  }

  recordTeamKill(killerId, fallbackTeam = null, deferVictoryCheck = false) {
    const kt = this.getOwnerTeam(killerId, fallbackTeam);
    const idx = kt === TEAM_RED ? 1 : 0;
    this.teamKills[idx] += 1;
    this.recordHeroKill(killerId);
    this.leaderboardDirty = true;
    if (!deferVictoryCheck) this.checkTeamVictory();
  }

  triggerBaseVictory(winTeam) {
    if (this.state === 'gameover') return false;
    const resolvedWin = winTeam === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    const winName = resolvedWin === TEAM_BLUE ? '蓝方' : '红方';
    const localTeam = this.getLocalSnake()?.team ?? this.preferredTeam;
    this.winnerTeam = resolvedWin;
    this.gameoverReason = `${winName}摧毁敌方基地水晶，夺取胜利！`;
    this.gameoverVictory = resolvedWin === localTeam;
    this.state = 'gameover';
    this.barrageArrows = [];
    this.sniperBeams = [];
    this.pushSound(this.gameoverVictory ? 'victory' : 'gameover');
    this.pushVibrate(this.gameoverVictory ? [25, 25, 50] : [45, 30, 60]);
    this.pushShake(12, 0.4);
    this.uiDirty = true;
    return true;
  }

  checkTeamVictory() {
    if (this.state !== 'playing') return false;
    const blueBase = getTeamBase(this, TEAM_BLUE);
    const redBase = getTeamBase(this, TEAM_RED);
    if (redBase && (redBase.destroyed || redBase.hp <= 0)) {
      return this.triggerBaseVictory(TEAM_BLUE);
    }
    if (blueBase && (blueBase.destroyed || blueBase.hp <= 0)) {
      return this.triggerBaseVictory(TEAM_RED);
    }
    return false;
  }

  requestSkill(snake, slot = 2, aimAngle = null) {
    if (!snake || snake.dead || this.state !== 'playing') return false;
    const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
    if (activateHeroSkill(this, snake, s, aimAngle)) {
      this.uiDirty = true;
      return true;
    }
    const curCd = snake.skillCooldowns[s] || 0;
    if (curCd <= CONTROL_TUNING.phaseBuffer) {
      snake.skillBuffers[s] = CONTROL_TUNING.phaseBuffer;
      if (snake.skillBufferAims) {
        snake.skillBufferAims[s] = Number.isFinite(aimAngle) ? aimAngle : null;
      }
    } else {
      snake.skillDeniedTimers[s] = 0.25;
    }
    this.uiDirty = true;
    return false;
  }

  activateSkill(snake, slot = 2, aimAngle = null) {
    return activateHeroSkill(this, snake, slot, aimAngle);
  }

  requestRecover(snake) {
    if (!snake || snake.dead || this.state !== 'playing') return false;
    if (activateRecover(this, snake)) {
      this.uiDirty = true;
      return true;
    }
    snake.recoverDeniedTimer = 0.25;
    this.uiDirty = true;
    return false;
  }

  isPointOccupied(x, y, radius = 20) {
    return isPointOccupiedImpl(this, x, y, radius);
  }

  pickPointInWorld(margin = 80, radius = 18, minLocalDist = 0) {
    return pickPointInWorldImpl(this, margin, radius, minLocalDist);
  }

  pickPointAroundAnchor(minDist = 650, maxDist = 1400, radius = 18) {
    return pickPointAroundAnchorImpl(this, minDist, maxDist, radius);
  }

  pickSafeSpawn(avoid = null) {
    return pickSafeSpawnImpl(this, avoid);
  }

  spawnBoostRing(initial = false) {
    return spawnBoostRingImpl(this, initial);
  }

  spawnAmbientEnergyOrb(initial = false) {
    return spawnAmbientEnergyOrbImpl(this, initial);
  }

  spawnDeathOrbs(x, y, victimHeroIdx = -1) {
    return spawnDeathOrbsImpl(this, x, y, victimHeroIdx);
  }

  spawnPortals() {
    return spawnPortalsImpl(this);
  }

  triggerMeteorDrop() {
    return triggerMeteorDropImpl(this);
  }

  resolveMeteorImpact(ev) {
    return resolveMeteorImpactImpl(this, ev);
  }

  getCameraModeConfig() {
    const id = this.cameraMode || DEFAULT_CAMERA_MODE;
    return CAMERA_VIEW_MODES.find((m) => m.id === id) || CAMERA_VIEW_MODES[CAMERA_VIEW_MODES.length - 1];
  }

  setCameraMode(modeId) {
    const match = CAMERA_VIEW_MODES.find((m) => m.id === modeId);
    this.cameraMode = match ? match.id : DEFAULT_CAMERA_MODE;
    return this.cameraMode;
  }

  cycleCameraMode() {
    const idx = CAMERA_VIEW_MODES.findIndex((m) => m.id === this.cameraMode);
    const next = CAMERA_VIEW_MODES[(idx + 1) % CAMERA_VIEW_MODES.length] || CAMERA_VIEW_MODES[0];
    this.cameraMode = next.id;
    return this.cameraMode;
  }

  setCameraSkillAim(aim) {
    if (aim && Number.isInteger(aim.slot)) {
      this._camSkillAim = {
        slot: aim.slot,
        angle: Number.isFinite(aim.angle) ? aim.angle : null,
        manual: Boolean(aim.manual),
        cancelled: Boolean(aim.cancelled),
        range: Number.isFinite(aim.range) ? aim.range : 320,
        directional: aim.directional !== false,
      };
    } else {
      this._camSkillAim = null;
    }
  }

  setCameraPeek(peek) {
    if (peek && peek.active && Number.isFinite(peek.x) && Number.isFinite(peek.y)) {
      this._camPeek = {
        active: true,
        x: clamp(peek.x, 0, WORLD_W),
        y: clamp(peek.y, 0, WORLD_H),
      };
    } else {
      this._camPeek = null;
    }
  }

  snapCameraToLocal() {
    const local = this.getLocalSnake();
    if (!local) return;
    const modeCfg = this.getCameraModeConfig();
    this._camLookX = 0;
    this._camLookY = 0;
    this._camBaseX = local.x;
    this._camBaseY = local.y;
    this._camAimPanX = 0;
    this._camAimPanY = 0;
    const zoom = clamp(modeCfg.zoomScale || 1, 0.72, 1.0);
    this.camZoom = zoom;
    const viewW = CANVAS_W / zoom;
    const viewH = CANVAS_H / zoom;
    this.camX = WORLD_W > viewW ? clamp(local.x, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
    this.camY = WORLD_H > viewH
      ? clamp(local.y + (modeCfg.heroOffsetY || 0), viewH * 0.5, WORLD_H - viewH * 0.5)
      : WORLD_H * 0.5;
  }

  updateCamera(dt) {
    const local = this.getLocalSnake();
    if (!local) return;
    const modeCfg = this.getCameraModeConfig();
    const len = getSnakeLength(local);
    const aim = this._camSkillAim;
    const aimActive = Boolean(aim && !aim.cancelled && Number.isFinite(aim.angle) && aim.directional !== false);

    const baseZoom = Math.max(0.84, 1.0 - Math.max(0, len - 12) * 0.0014) * (modeCfg.zoomScale || 1.0);
    const aimZoom = aimActive ? (modeCfg.aimZoomDelta || -0.05) : 0;
    const targetZoom = clamp(baseZoom + aimZoom, 0.68, 1.0);
    this.camZoom += (targetZoom - this.camZoom) * (1 - Math.exp(-dt * (aimActive ? 5.2 : 2.8)));

    const speedRatio = clamp((local.lastSpeed || 0) / Math.max(1, this.getBaseSpeedPx()), 0, 1);
    const lookDist = 68 * speedRatio;
    const lookDirX = speedRatio > 0.05 && Number.isFinite(local.dirX) ? local.dirX : Math.cos(local.angle);
    const lookDirY = speedRatio > 0.05 && Number.isFinite(local.dirY) ? local.dirY : Math.sin(local.angle);
    const desiredLookX = lookDirX * lookDist;
    const desiredLookY = lookDirY * lookDist;
    const lookLerp = 1 - Math.exp(-dt * 3.8);
    this._camLookX += (desiredLookX - this._camLookX) * lookLerp;
    this._camLookY += (desiredLookY - this._camLookY) * lookLerp;

    let desiredPanX = 0;
    let desiredPanY = 0;
    if (aimActive) {
      const panMax = modeCfg.aimPanMax || 145;
      const panBase = clamp((aim.range || 320) * 0.34, 72, panMax);
      const ax = Math.cos(aim.angle);
      const ay = Math.sin(aim.angle);
      desiredPanX = ax * panBase;
      // Extra vertical compensation when aiming downward toward thumb control zone
      const downBoost = ay > 0.15 ? 1 + ay * 0.35 : 1;
      desiredPanY = clamp(ay * panBase * downBoost, -panMax, panMax * 1.28);
    }
    const panLerp = 1 - Math.exp(-dt * (aimActive ? 9.5 : 6.5));
    this._camAimPanX = (this._camAimPanX || 0) + (desiredPanX - (this._camAimPanX || 0)) * panLerp;
    this._camAimPanY = (this._camAimPanY || 0) + (desiredPanY - (this._camAimPanY || 0)) * panLerp;

    const viewW = CANVAS_W / this.camZoom;
    const viewH = CANVAS_H / this.camZoom;
    let targetCamX = this.camX;
    let targetCamY = this.camY;
    let camLerpRate = 5.2;

    if (this._camPeek?.active && Number.isFinite(this._camPeek.x) && Number.isFinite(this._camPeek.y)) {
      this._camBaseX = local.x;
      this._camBaseY = local.y;
      targetCamX = WORLD_W > viewW ? clamp(this._camPeek.x, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
      targetCamY = WORLD_H > viewH ? clamp(this._camPeek.y, viewH * 0.5, WORLD_H - viewH * 0.5) : WORLD_H * 0.5;
      camLerpRate = 12.0;
    } else {
      if (!Number.isFinite(this._camBaseX)) this._camBaseX = local.x;
      if (!Number.isFinite(this._camBaseY)) this._camBaseY = local.y;
      const offsetY = modeCfg.heroOffsetY || 0;
      const baseFocusX = local.x + this._camLookX;
      const baseFocusY = local.y + this._camLookY;
      const dzX = (CANVAS_W * (aimActive ? 0.02 : 0.13)) / this.camZoom;
      const dzY = (CANVAS_H * (aimActive ? 0.02 : 0.12)) / this.camZoom;
      let baseTargetX = this._camBaseX;
      let baseTargetY = this._camBaseY;
      if (baseFocusX > this._camBaseX + dzX) baseTargetX = baseFocusX - dzX;
      else if (baseFocusX < this._camBaseX - dzX) baseTargetX = baseFocusX + dzX;
      if (baseFocusY > this._camBaseY + dzY) baseTargetY = baseFocusY - dzY;
      else if (baseFocusY < this._camBaseY - dzY) baseTargetY = baseFocusY + dzY;
      const baseLerp = 1 - Math.exp(-dt * (aimActive ? 7.5 : 5.2));
      this._camBaseX += (baseTargetX - this._camBaseX) * baseLerp;
      this._camBaseY += (baseTargetY - this._camBaseY) * baseLerp;

      targetCamX = WORLD_W > viewW ? clamp(this._camBaseX + this._camAimPanX, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
      targetCamY = WORLD_H > viewH ? clamp(this._camBaseY + this._camAimPanY + offsetY, viewH * 0.5, WORLD_H - viewH * 0.5) : WORLD_H * 0.5;
      camLerpRate = aimActive ? 9.0 : 8.0;
    }

    const camLerp = 1 - Math.exp(-dt * camLerpRate);
    this.camX += (targetCamX - this.camX) * camLerp;
    this.camY += (targetCamY - this.camY) * camLerp;
    this.camX = WORLD_W > viewW ? clamp(this.camX, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
    this.camY = WORLD_H > viewH ? clamp(this.camY, viewH * 0.5, WORLD_H - viewH * 0.5) : WORLD_H * 0.5;
  }

  stepVFX(dt) {
    stepWorldVFX(this, dt);
  }

  _stepPendingSpawns(dt) {
    if (this.pendingSpawns.length === 0 && Array.isArray(this.activeBotSpecs) && this.activeBotSpecs.length > 0) {
      let botCount = 0;
      for (let i = 0; i < this.snakes.length; i++) {
        if (this.snakes[i]?.kind === 'bot') botCount++;
      }
      if (botCount >= this.activeBotSpecs.length) return;
    }

    const humans = this.snakes.filter((s) => s.kind !== 'bot');
    const botSpecs = Array.isArray(this.activeBotSpecs) && this.activeBotSpecs.length > 0
      ? this.activeBotSpecs
      : buildBalanced5v5Roster(humans.map((h) => ({ heroIdx: h.heroIdx, team: h.team }))).bots;

    const neededByKey = new Map();
    for (const b of botSpecs) {
      const k = `${b.team}:${b.heroIdx}`;
      neededByKey.set(k, (neededByKey.get(k) || 0) + 1);
    }

    const activeBots = this.snakes.filter((s) => s.kind === 'bot');
    if (activeBots.length + this.pendingSpawns.length < botSpecs.length) {
      const present = new Map();
      for (const b of activeBots) present.set(`${b.team}:${b.heroIdx}`, (present.get(`${b.team}:${b.heroIdx}`) || 0) + 1);
      for (const p of this.pendingSpawns) present.set(`${p.team}:${p.heroIdx}`, (present.get(`${p.team}:${p.heroIdx}`) || 0) + 1);
      for (const b of botSpecs) {
        const k = `${b.team}:${b.heroIdx}`;
        const cur = present.get(k) || 0;
        const need = neededByKey.get(k) || 0;
        if (cur < need) {
          present.set(k, cur + 1);
          this.queueBotRespawn(b.heroIdx, b.team, 3.0);
        }
      }
    }

    for (let i = this.pendingSpawns.length - 1; i >= 0; i--) {
      const pgh = this.pendingSpawns[i];
      pgh.timer -= dt;
      if (pgh.timer <= 0) {
        let gx = pgh.x;
        let gy = pgh.y;
        const tooCloseHuman = (px, py) => humans.some((h) => Math.hypot(px - h.x, py - h.y) < 280);
        if (tooCloseHuman(gx, gy) || this.isPointOccupied(gx, gy, HEAD_R + 10)) {
          let safePt = null;
          for (let k = 0; k < 12; k++) {
            const cand = this.pickPointAroundAnchor(820, 1200, HEAD_R + 10) ||
              this.pickPointInWorld(140, HEAD_R + 10, 420);
            if (cand && !tooCloseHuman(cand.x, cand.y)) {
              safePt = cand;
              break;
            }
          }
          if (safePt) {
            gx = safePt.x;
            gy = safePt.y;
          } else {
            pgh.timer = 0.5;
            continue;
          }
        }
        const timeFloor = Math.min(40, Math.floor((this.simTime || 0) / 15) * 4);
        const spawnLen = Math.max(5, Math.min(MAX_SNAKE_LENGTH, Math.max(pgh.retainLen || 5, timeFloor)));
        this.snakes.push(this._createBot(gx, gy, pgh.heroIdx, pgh.team, spawnLen));
        this.pendingSpawns.splice(i, 1);
        this.leaderboardDirty = true;
      }
    }
  }

  rebuildSegGrid() {
    if (this.unitGrid) {
      this.unitGrid.clear();
      const uPool = this._unitNodePool || (this._unitNodePool = []);
      let uIdx = 0;
      for (let i = 0; i < this.snakes.length; i++) {
        const sn = this.snakes[i];
        if (!sn || sn.dead) continue;
        let uNode;
        if (uIdx < uPool.length) {
          uNode = uPool[uIdx];
          uNode.snake = sn;
          uNode.x = sn.x;
          uNode.y = sn.y;
        } else {
          uNode = { snake: sn, x: sn.x, y: sn.y };
          uPool.push(uNode);
        }
        uIdx++;
        this.unitGrid.insert(sn.x, sn.y, uNode);
      }
    }
    if (!this.segGrid) return;
    this.segGrid.clear();
    const snakes = this.snakes;
    const pool = this._segNodePool || (this._segNodePool = []);
    let poolIdx = 0;
    for (let i = 0; i < snakes.length; i++) {
      const sn = snakes[i];
      if (!sn || sn.dead || !sn.body || sn.body.length === 0) {
        if (sn) {
          sn._minX = Infinity;
          sn._maxX = -Infinity;
          sn._minY = Infinity;
          sn._maxY = -Infinity;
        }
        continue;
      }
      const body = sn.body;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let k = 0; k < body.length; k++) {
        const sg = body[k];
        const gx = sg.x;
        const gy = sg.y;
        if (gx < minX) minX = gx;
        if (gx > maxX) maxX = gx;
        if (gy < minY) minY = gy;
        if (gy > maxY) maxY = gy;
        let node;
        if (poolIdx < pool.length) {
          node = pool[poolIdx];
          node.snake = sn;
          node.x = gx;
          node.y = gy;
          node.index = k;
        } else {
          node = { snake: sn, x: gx, y: gy, index: k };
          pool.push(node);
        }
        poolIdx++;
        this.segGrid.insert(gx, gy, node);
      }
      sn._minX = minX;
      sn._maxX = maxX;
      sn._minY = minY;
      sn._maxY = maxY;
    }
  }

  simulate(dt) {
    this.elapsed += dt;
    this.stepVFX(dt);
    if (this.state !== 'playing') return;
    this.simTime += dt;

    for (const ring of this.boostRings) {
      if (ring.cd > 0) ring.cd = Math.max(0, ring.cd - dt);
    }
    for (const po of this.portals) {
      if (po.cd > 0) po.cd = Math.max(0, po.cd - dt);
    }

    if (this.meteorEvent) {
      this.meteorEvent.timer -= dt;
      if (this.meteorEvent.timer <= 0) {
        const ev = this.meteorEvent;
        this.meteorEvent = null;
        this.resolveMeteorImpact(ev);
      }
    } else if (this.snakes.length >= 2 && this.simTime >= 30) {
      this._meteorTimer -= dt;
      if (this._meteorTimer <= 0) {
        this._meteorTimer = COMBAT_DEPTH_CONFIG.meteorIntervalSec || SKILL_CONFIG.meteorInterval || 55;
        this.triggerMeteorDrop();
      }
    }

    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer === 0 && this.comboCount > 0) {
        this.comboCount = 0;
        const local = this.getLocalSnake();
        if (local) local.streak = 0;
        this.uiDirty = true;
      }
    }
    for (const ds of this.duelStats) {
      if (ds.comboTimer > 0) {
        ds.comboTimer = Math.max(0, ds.comboTimer - dt);
        if (ds.comboTimer === 0) ds.comboCount = 0;
      }
    }

    const snakesBeforeProj = this.snakes.length;
    this.rebuildSegGrid();

    stepBlazeZones(this, dt);
    if (this.state !== 'playing') return;

    stepBarrageArrows(this, dt);
    if (this.state !== 'playing') return;
    stepSniperBeams(this, dt);
    if (this.state !== 'playing') return;

    stepDecoys(this, dt);
    if (this.state !== 'playing') return;

    this._stepPendingSpawns(dt);
    if (this.snakes.length !== snakesBeforeProj) {
      this.rebuildSegGrid();
    }

    this._steerTick += 1;
    const baseSpeed = this.getBaseSpeedPx();
    const snapshot = [...this.snakes];

    for (let sIdx = 0; sIdx < snapshot.length; sIdx++) {
      const snake = snapshot[sIdx];
      if (!this.snakes.includes(snake) || this.state !== 'playing') continue;

      if (snake.dead) {
        snake.respawnTimer = Math.max(0, (snake.respawnTimer || 0) - dt);
        if (snake.respawnTimer === 0) {
          respawnHumanSnake(this, snake, '');
          this.leaderboardDirty = true;
        }
        continue;
      }

      const frostFx = getFrostEffect(this, snake);
      const coolantMult = (snake.coolantTimer || 0) > 0 ? (MECHA_PICKUP_TYPES.coolant.cdRateMult || 1.4) : 1;
      const blueBuffMult = (snake.blueBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.blueCdRateMult || 1.35) : 1;
      const maxCdRate = MOBA_BUFF_CONFIG?.maxCdRate || 2.4;
      const cdRate = Math.min(
        maxCdRate,
        (frostFx.frosted ? Math.max(0.35, 1 - (frostFx.cdSlow || 0.35)) : 1) *
          ((snake.frenzyTimer || 0) > 0 ? (SKILL_CONFIG.frenzyCdRate || 1.6) : 1) *
          coolantMult *
          blueBuffMult *
          (snake.kind === 'bot' && (snake.greedTimer || 0) > 0 ? SKILL_CONFIG.greedAiCdRate : 1)
      );

      let botPlan = null;
      if (snake.kind === 'bot') {
        snake.skillCooldowns[0] = Math.max(0, (snake.skillCooldowns[0] || 0) - dt * cdRate);
        snake.skillCooldowns[1] = Math.max(0, (snake.skillCooldowns[1] || 0) - dt * cdRate);
        snake.recoverCd = Math.max(0, (snake.recoverCd || 0) - dt * coolantMult);
        botPlan = this.ai.decideForSnake(this, snake, {
          recomputeSteer: ((this._steerTick + sIdx) & 1) === 0,
        });
        if (stepBotUltWindup(snake, dt, cdRate, Boolean(botPlan.phase))) {
          applySkillToSnake(this, snake, snake.ownSkill, botPlan?.ultAim ?? null);
          if (this.state !== 'playing') return;
        }
      } else {
        for (let slot = 0; slot < 3; slot++) {
          const prev = snake.skillCooldowns[slot] || 0;
          snake.skillCooldowns[slot] = Math.max(0, prev - dt * cdRate);
          if (prev > 0 && snake.skillCooldowns[slot] === 0) {
            snake.skillReadyTimers[slot] = 1.1;
            if (snake.id === this.localSnakeId) {
              this.pushSound('skillReady');
            }
            if (slot === 2 && snake.kind === 'remote') {
              this.pushNetFx('phaseReady', snake.playerId, snake.x, snake.y);
            }
          }
          snake.skillReadyTimers[slot] = Math.max(0, (snake.skillReadyTimers[slot] || 0) - dt);
          snake.skillDeniedTimers[slot] = Math.max(0, (snake.skillDeniedTimers[slot] || 0) - dt);
        }
        const prevRec = snake.recoverCd || 0;
        snake.recoverCd = Math.max(0, prevRec - dt * coolantMult);
        if (prevRec > 0 && snake.recoverCd === 0) {
          snake.recoverReadyTimer = 1.1;
        }
        snake.recoverReadyTimer = Math.max(0, (snake.recoverReadyTimer || 0) - dt);
        snake.recoverDeniedTimer = Math.max(0, (snake.recoverDeniedTimer || 0) - dt);
      }

      if (snake.attackCd > 0) snake.attackCd = Math.max(0, snake.attackCd - dt);
      if (snake.attackAnimTimer > 0) snake.attackAnimTimer = Math.max(0, snake.attackAnimTimer - dt);

      stepSnakeSkillTimers(this, snake, dt);
      if (!this.snakes.includes(snake) || this.state !== 'playing') continue;

      advancePulseKnockback(snake, dt, this.snakes);

      let desiredAngle = snake.kind === 'remote' ? (snake.input?.angle ?? snake.angle) : snake.targetAngle;
      let moveThrottle = 0;

      if (snake.kind === 'local' && this.aiEnabled) {
        moveThrottle = 1;
        snake.moveThrottle = 1;
        const plan = this.ai.decideForSnake(this, snake, { recomputeSteer: true });
        this.aiPlan = plan;
        if (Number.isFinite(plan.angle)) {
          snake.targetAngle = plan.angle;
          desiredAngle = plan.angle;
        }
        if (plan.skill1 && snake.skillCooldowns[0] <= 0) activateHeroSkill(this, snake, 0, plan.skillAim1 ?? null);
        if (plan.skill2 && snake.skillCooldowns[1] <= 0) activateHeroSkill(this, snake, 1, plan.skillAim2 ?? null);
        if (plan.phase && snake.skillCooldowns[2] <= 0) activateHeroSkill(this, snake, 2, plan.ultAim ?? null);
        if (plan.attack && (snake.attackCd || 0) <= 0) performBasicAttack(this, snake, plan.attackAim ?? null);
        const hpRatio = snake.maxHp > 0 ? snake.hp / snake.maxHp : 1;
        const recThreshold = this.aiStance === 'defensive' ? 0.62 : this.aiStance === 'aggressive' ? 0.48 : 0.55;
        const inCombat = (snake.combatDelay || 0) > 0;
        const shouldRecover = (inCombat && hpRatio <= recThreshold) || hpRatio <= 0.35 || ((snake.voltStunTimer || 0) > 0.25 && hpRatio <= 0.72);
        if ((snake.recoverCd || 0) <= 0 && shouldRecover) {
          activateRecover(this, snake);
        }
      } else if (snake.kind === 'bot') {
        moveThrottle = 1;
        if (botPlan) {
          if (Number.isFinite(botPlan.angle)) {
            snake.targetAngle = botPlan.angle;
            desiredAngle = botPlan.angle;
          }
          if (botPlan.skill1 && snake.skillCooldowns[0] <= 0) activateHeroSkill(this, snake, 0, botPlan.skillAim1 ?? null);
          if (botPlan.skill2 && snake.skillCooldowns[1] <= 0) activateHeroSkill(this, snake, 1, botPlan.skillAim2 ?? null);
          if (botPlan.attack && (snake.attackCd || 0) <= 0) performBasicAttack(this, snake, botPlan.attackAim ?? null);
          const hpRatio = snake.maxHp > 0 ? snake.hp / snake.maxHp : 1;
          const inCombat = (snake.combatDelay || 0) > 0;
          if ((snake.recoverCd || 0) <= 0 && ((inCombat && hpRatio <= 0.50) || hpRatio <= 0.32 || ((snake.voltStunTimer || 0) > 0.25 && hpRatio <= 0.68))) {
            activateRecover(this, snake);
          }
        }
      } else if (snake.kind === 'remote') {
        moveThrottle = Number.isFinite(snake.input?.moveThrottle) ? snake.input.moveThrottle : 0;
        const inp = snake.input || {};
        if (inp.s1Queued && snake.skillCooldowns[0] <= 0) {
          inp.s1Queued = false;
          activateHeroSkill(this, snake, 0, inp.aimAngle ?? null);
          inp.aimAngle = null;
        } else if (inp.s1Queued && snake.skillCooldowns[0] > CONTROL_TUNING.phaseBuffer) {
          inp.s1Queued = false;
        }
        if (inp.s2Queued && snake.skillCooldowns[1] <= 0) {
          inp.s2Queued = false;
          activateHeroSkill(this, snake, 1, inp.aimAngle ?? null);
          inp.aimAngle = null;
        } else if (inp.s2Queued && snake.skillCooldowns[1] > CONTROL_TUNING.phaseBuffer) {
          inp.s2Queued = false;
        }
        if (inp.fQueued && snake.skillCooldowns[2] <= 0) {
          inp.fQueued = false;
          activateHeroSkill(this, snake, 2, inp.aimAngle ?? null);
          inp.aimAngle = null;
        } else if (inp.fQueued && snake.skillCooldowns[2] > CONTROL_TUNING.phaseBuffer) {
          inp.fQueued = false;
        }
        if (inp.recQueued) {
          inp.recQueued = false;
          if ((snake.recoverCd || 0) <= 0) activateRecover(this, snake);
        }
        if ((inp.attackHeld || inp.attackQueued) && (snake.attackCd || 0) <= 0) {
          inp.attackQueued = false;
          performBasicAttack(this, snake);
        }
      } else {
        // Local human buffered inputs
        moveThrottle = Number.isFinite(snake.moveThrottle) ? snake.moveThrottle : 0;
        for (let slot = 0; slot < 3; slot++) {
          if (snake.skillBuffers[slot] > 0 && snake.skillCooldowns[slot] <= 0) {
            const bufAim = snake.skillBufferAims?.[slot] ?? null;
            activateHeroSkill(this, snake, slot, bufAim);
          }
          snake.skillBuffers[slot] = Math.max(0, (snake.skillBuffers[slot] || 0) - dt);
          if (snake.skillBuffers[slot] === 0 && snake.skillBufferAims) {
            snake.skillBufferAims[slot] = null;
          }
        }
        if ((snake.input?.attackHeld || snake.input?.attackQueued) && (snake.attackCd || 0) <= 0) {
          const aaAim = snake.input?.attackAimAngle ?? null;
          if (snake.input) snake.input.attackQueued = false;
          performBasicAttack(this, snake, aaAim);
        }
      }

      if (!this.snakes.includes(snake) || this.state !== 'playing') continue;

      stepUnitDash(this, snake, dt);
      stepSnakeTurnAndMove(snake, dt, baseSpeed, frostFx, desiredAngle, moveThrottle, this.structures);
      collectWorldPickups(this, snake);
      if (snake.kind !== 'bot') checkGraze(this, snake, dt);
      resolveSnakeCollision(this, snake);
      if (this.state !== 'playing') return;
    }

    stepStructuresAndNeutrals(this, dt);
    if (this.state !== 'playing') return;

    this._passiveGrowthAcc += dt;
    const pInt = SKILL_CONFIG.passiveGrowthInterval || 4.5;
    if (this._passiveGrowthAcc >= pInt) {
      this._passiveGrowthAcc -= pInt;
      let totalLen = 0;
      let aliveCount = 0;
      for (const sn of this.snakes) {
        if (sn && !sn.dead) {
          totalLen += getSnakeLength(sn);
          aliveCount++;
        }
      }
      const avgLen = aliveCount > 0 ? totalLen / aliveCount : 0;
      const lagThresh = COMBAT_DEPTH_CONFIG.comebackLagThreshold || 16;
      for (const sn of this.snakes) {
        if (sn && !sn.dead) {
          const gain = getSnakeLength(sn) < avgLen - lagThresh ? 2 : 1;
          growSnake(this, sn, gain, 2);
        }
      }
    }

    this._aiPruneAcc += dt;
    if (this._aiPruneAcc >= 5.0) {
      this._aiPruneAcc = 0;
      this.ai.prune(new Set(this.snakes.map((s) => s.id)));
    }

    this._worldMaintainCd -= dt;
    if (this._worldMaintainCd <= 0) {
      this._worldMaintainCd = 0.4;
      while (this.boostRings.length < 4) {
        const prevLen = this.boostRings.length;
        this.spawnBoostRing(false);
        if (this.boostRings.length === prevLen) break;
      }
      this._orbSpawnCd = (this._orbSpawnCd ?? 0) - 0.4;
      if (this._orbSpawnCd <= 0) {
        this._orbSpawnCd = ENERGY_ORB_CONFIG.respawnInterval || 3.5;
        this.spawnAmbientEnergyOrb(false);
      }
    }

    this.updateCamera(dt);
    this.uiDirty = true;
  }

  getLeaderboardEntries() {
    const local = this.getLocalSnake();
    const myTeam = Number.isInteger(local?.team) ? local.team : (this.preferredTeam ?? TEAM_BLUE);
    const seen = new Set();
    const entries = [];
    const computeMvp = (e) => Number((
      (e.kills || 0) * 3.0 +
      (e.assists || 0) * 1.4 -
      (e.deaths || 0) * 1.2 +
      (e.damageDealt || 0) / 220 +
      (e.healingDone || 0) / 260
    ).toFixed(2));

    for (const sn of this.snakes) {
      const hIdx = sn.heroIdx;
      const hero = HERO_ROSTER[hIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
      const key = sn.kind !== 'bot' ? `human:${sn.playerId}` : `bot:${sn.team}:${hIdx}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const len = Math.max(getSnakeLength(sn), sn.netLen || 0);
      const tier = getSnakeTier({ body: { length: len - 1 } });
      const st = this.getHeroStat(sn.team, hIdx) || { kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 };
      const dst = sn.playerId >= 0 ? this.duelStats?.[sn.playerId] : null;
      const item = {
        heroIdx: hIdx,
        name: sn.name || hero.name,
        heroName: hero.name,
        icon: SKILL_TYPES[hero.skill]?.icon || hero.roleIcon,
        roleLabel: hero.roleLabel,
        color: hero.main,
        team: sn.team,
        isAlly: sn.team === myTeam,
        isSelf: sn.id === this.localSnakeId,
        isHuman: sn.kind !== 'bot',
        kills: sn.kind !== 'bot' ? (sn.kills || 0) : Math.max(sn.kills || 0, st.kills || 0),
        deaths: sn.kind !== 'bot' ? (sn.deaths || 0) : Math.max(sn.deaths || 0, st.deaths || 0),
        assists: sn.kind !== 'bot' ? Math.max(dst?.assists || 0, sn.assists || 0) : Math.max(sn.assists || 0, st.assists || 0),
        damageDealt: sn.kind !== 'bot' ? Math.max(dst?.damageDealt || 0, sn.damageDealt || 0) : Math.max(sn.damageDealt || 0, st.damageDealt || 0),
        healingDone: sn.kind !== 'bot' ? Math.max(dst?.healingDone || 0, sn.healingDone || 0) : Math.max(sn.healingDone || 0, st.healingDone || 0),
        length: len,
        level: tier.level,
        majorTier: tier.majorTier,
        shortTier: tier.shortTier,
        alive: this.state !== 'gameover' && !sn.dead,
        respawnTimer: sn.dead ? Number((sn.respawnTimer || 0).toFixed(1)) : 0,
        mvpBadge: '',
      };
      item.mvpScore = computeMvp(item);
      entries.push(item);
    }

    for (const p of this.pendingSpawns) {
      const hIdx = p.heroIdx;
      const key = `bot:${p.team}:${hIdx}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const hero = HERO_ROSTER[hIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
      const st = this.getHeroStat(p.team, hIdx) || { kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 };
      const pLen = p.retainLen || 5;
      const tier = getSnakeTier({ body: { length: pLen - 1 } });
      const item = {
        heroIdx: hIdx,
        name: hero.name,
        heroName: hero.name,
        icon: SKILL_TYPES[hero.skill]?.icon || hero.roleIcon,
        roleLabel: hero.roleLabel,
        color: hero.main,
        team: p.team,
        isAlly: p.team === myTeam,
        isSelf: false,
        isHuman: false,
        kills: st.kills || 0,
        deaths: st.deaths || 0,
        assists: st.assists || 0,
        damageDealt: st.damageDealt || 0,
        healingDone: st.healingDone || 0,
        length: pLen,
        level: tier.level,
        majorTier: tier.majorTier,
        shortTier: tier.shortTier,
        alive: false,
        mvpBadge: '',
      };
      item.mvpScore = computeMvp(item);
      entries.push(item);
    }

    for (const spec of this.activeBotSpecs || []) {
      const hIdx = spec.heroIdx;
      const pTeam = spec.team;
      const key = `bot:${pTeam}:${hIdx}`;
      if (seen.has(key) || entries.length >= MAX_ARENA_SNAKES) continue;
      seen.add(key);
      const hero = HERO_ROSTER[hIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
      const st = this.getHeroStat(pTeam, hIdx) || { kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 };
      const item = {
        heroIdx: hIdx,
        name: hero.name,
        heroName: hero.name,
        icon: SKILL_TYPES[hero.skill]?.icon || hero.roleIcon,
        roleLabel: hero.roleLabel,
        color: hero.main,
        team: pTeam,
        isAlly: pTeam === myTeam,
        isSelf: false,
        isHuman: false,
        kills: st.kills || 0,
        deaths: st.deaths || 0,
        assists: st.assists || 0,
        damageDealt: st.damageDealt || 0,
        healingDone: st.healingDone || 0,
        length: 5,
        level: 1,
        majorTier: 1,
        shortTier: '1-1',
        alive: false,
        mvpBadge: '',
      };
      item.mvpScore = computeMvp(item);
      entries.push(item);
    }

    entries.sort((a, b) =>
      (b.kills - a.kills) ||
      (b.mvpScore - a.mvpScore) ||
      (b.length - a.length) ||
      (a.deaths - b.deaths) ||
      (a.heroIdx - b.heroIdx)
    );
    entries.forEach((e, i) => { e.rank = i + 1; });

    const winTeam = Number.isInteger(this.winnerTeam)
      ? this.winnerTeam
      : ((this.teamKills?.[0] || 0) >= (this.teamKills?.[1] || 0) ? TEAM_BLUE : TEAM_RED);
    let mvpEntry = null;
    let svpEntry = null;
    for (const e of entries) {
      if (e.team === winTeam) {
        if (!mvpEntry || e.mvpScore > mvpEntry.mvpScore) mvpEntry = e;
      } else if (!svpEntry || e.mvpScore > svpEntry.mvpScore) {
        svpEntry = e;
      }
    }
    if (mvpEntry) mvpEntry.mvpBadge = 'MVP';
    if (svpEntry) svpEntry.mvpBadge = 'SVP';
    return entries;
  }
}
