import {
  AI_STANCES,
  ARENA_BUSHES,
  CANVAS_H,
  CANVAS_W,
  CONTROL_TUNING,
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  MAX_ARENA_SNAKES,
  MAX_SNAKE_LENGTH,
  RAINBOW,
  SEG_R,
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
} from './snake.js';
import {
  checkGraze,
  growSnake,
  healSnake,
  resolveSnakeCollision,
  syncSnakeMaxHp,
} from './combat.js';
import { stepBarrageArrows, stepSniperBeams } from './projectiles.js';
import {
  activateHeroSkill,
  activateRecover,
  applySkillToSnake,
  collectWorldPickups,
  destroyDecoy as destroyDecoyImpl,
  detonateBlazeMine as detonateBlazeMineImpl,
  getFrostEffect,
  performBasicAttack,
  stepBlazeZones,
  stepDecoys,
  stepSnakeSkillTimers,
} from './skills.js';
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
    this.blazeZones = [];
    this.decoys = [];
    this.barrageArrows = [];
    this.sniperBeams = [];
    this.meteorEvent = null;
    this._meteorTimer = SKILL_CONFIG.meteorInterval;
    this._passiveGrowthAcc = 0;
    this._worldMaintainCd = 0;
    this._steerTick = 0;
    this._aiPruneAcc = 0;
    this.segGrid = new SpatialGrid(160);
    this._segQueryScratch = [];
    this._segNodePool = [];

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

    this.camX = WORLD_W * 0.5;
    this.camY = WORLD_H * 0.5;
    this.camZoom = 1.0;
    this._camLookX = 0;
    this._camLookY = 0;

    this.particles = [];
    this.shockwaves = [];
    this.vfxArcs = [];
    this.slashArcs = [];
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

  addPopup(x, y, text, color = '#fde047', scale = 1.0, life = 0.82) {
    this.popups.push({ x, y, text, color, scale, life });
    if (this.popups.length > 16) this.popups.shift();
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

  destroyDecoy(idx, color = '#818cf8', excludeSnakeId = null) {
    return destroyDecoyImpl(this, idx, color, excludeSnakeId);
  }

  detonateBlazeMine(z) {
    return detonateBlazeMineImpl(this, z);
  }

  healAlly(target, amount, color = '#4ade80', caster = null) {
    return healSnake(this, target, amount, color, caster);
  }

  triggerBasicAttack(snake = this.getLocalSnake(), aimAngle = null) {
    if (!snake || this.state !== 'playing') return false;
    if ((snake.attackCd || 0) <= 0) {
      return performBasicAttack(this, snake, aimAngle);
    }
    if (snake.input) {
      snake.input.attackQueued = true;
    }
    return false;
  }

  setBasicAttackHold(held, snake = this.getLocalSnake()) {
    if (!snake?.input) return;
    snake.input.attackHeld = Boolean(held);
    if (held && this.state === 'playing' && (snake.attackCd || 0) <= 0) {
      performBasicAttack(this, snake);
    }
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
    this.blazeZones = [];
    this.decoys = [];
    this.barrageArrows = [];
    this.sniperBeams = [];
    this.meteorEvent = null;
    this._meteorTimer = SKILL_CONFIG.meteorInterval;
    this._passiveGrowthAcc = 0;
    this._worldMaintainCd = 0;
    this._steerTick = 0;
    this._aiPruneAcc = 0;
    this.segGrid?.clear();

    const makeHeroStat = () => ({ kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 });
    this.heroStats = HERO_ROSTER.map(makeHeroStat);
    this.teamHeroStats = [HERO_ROSTER.map(makeHeroStat), HERO_ROSTER.map(makeHeroStat)];
    this.duelStats = Array.from({ length: MAX_ARENA_SNAKES }, () => newDuelPlayerStats());
    this.comboCount = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.firstBloodDone = false;
    this.aiPlan = null;

    this.particles = [];
    this.shockwaves = [];
    this.vfxArcs = [];
    this.slashArcs = [];
    this.popups = [];
    this.banner = null;
    this.shakeMag = 0;
    this.shakeTime = 0;
    this.drainEvents();
  }

  startSolo({ heroIdx = this.preferredHeroIdx, team = this.preferredTeam, aiEnabled = false, name = this.localPlayerName, winKills = WIN_KILLS } = {}) {
    this.duelMode = false;
    this.winKills = Number.isInteger(winKills) && winKills >= 5 ? winKills : WIN_KILLS;
    this.preferredHeroIdx = heroIdx;
    this.preferredTeam = team === 1 ? 1 : 0;
    this.localPlayerName = name || '我';
    this.aiEnabled = Boolean(aiEnabled);
    this.usedAIThisRun = Boolean(aiEnabled);

    this._resetMatchState();
    this.localSnakeId = 'player_0';

    const local = createSnake({
      id: this.localSnakeId,
      kind: 'local',
      playerId: 0,
      name: this.localPlayerName,
      team: this.preferredTeam,
      heroIdx: this.preferredHeroIdx,
      x: WORLD_W * 0.5,
      y: WORLD_H * 0.5,
      angle: 0,
      length: 5,
    });
    syncSnakeMaxHp(local, true);
    this.snakes.push(local);

    for (let i = 0; i < 6; i++) this.spawnBoostRing(true);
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
      : [{ id: 0, name: this.localPlayerName, heroIdx: this.preferredHeroIdx, team: TEAM_BLUE }];

    const blueList = list.filter((p) => (p.team === 1 ? 1 : 0) === 0);
    const redList = list.filter((p) => (p.team === 1 ? 1 : 0) === 1);

    const placeSide = (sideList, team) => {
      const count = sideList.length;
      const baseX = team === 0 ? WORLD_W * 0.5 - 350 : WORLD_W * 0.5 + 350;
      const angle = team === 0 ? 0 : Math.PI;
      sideList.forEach((p, idx) => {
        const y = clamp(WORLD_H * 0.5 + (idx - (count - 1) * 0.5) * 160, 220, WORLD_H - 220);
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
          x: baseX,
          y,
          angle,
          length: 5,
        });
        syncSnakeMaxHp(sn, true);
        this.snakes.push(sn);
      });
    };

    placeSide(blueList, 0);
    placeSide(redList, 1);

    for (let i = 0; i < 6; i++) this.spawnBoostRing(true);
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
    const spawnX = Number.isFinite(x) ? x : (resolvedTeam === 0 ? WORLD_W * 0.5 - 350 : WORLD_W * 0.5 + 350);
    const spawnY = Number.isFinite(y) ? y : WORLD_H * 0.5;
    const spawnAng = Number.isFinite(angle) ? angle : (resolvedTeam === 0 ? 0 : Math.PI);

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
    this.snakes = this.snakes.filter((sn) => {
      if (sn.kind !== 'bot') return true;
      const k = `${sn.team}:${sn.heroIdx}`;
      const need = neededByKey.get(k) || 0;
      const have = activeByKey.get(k) || 0;
      if (have >= need) return false;
      activeByKey.set(k, have + 1);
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
      const pt = this.pickPointInWorld(180, HEAD_R + 10, 520) || this.pickPointInWorld(140, HEAD_R + 10, 320);
      if (pt) {
        this.snakes.push(this._createBot(pt.x, pt.y, b.heroIdx, b.team));
      } else {
        this.queueBotRespawn(b.heroIdx, b.team, 0.5);
      }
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

  queueBotRespawn(heroIdx, team, delaySec = 3.0, retainLen = 5) {
    const pt = this.pickPointAroundAnchor(680, 1180, HEAD_R + 10) ||
      this.pickPointInWorld(140, HEAD_R + 10, 420) ||
      { x: WORLD_W * 0.5, y: WORLD_H * 0.5 };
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
    if (!snake || (snake.team ?? TEAM_RED) === viewerTeam) return false;
    const bush = this.isSnakeInBush(snake);
    if (!bush) return false;
    if ((snake.combatDelay || 0) >= 1.5) return false;
    const revealR2 = (bush.r + 75) * (bush.r + 75);
    for (const s of this.snakes) {
      if (!s || (s.team ?? TEAM_RED) !== viewerTeam) continue;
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

  recordTeamKill(killerId, fallbackTeam = null) {
    const kt = this.getOwnerTeam(killerId, fallbackTeam);
    const idx = kt === TEAM_RED ? 1 : 0;
    this.teamKills[idx] += 1;
    this.recordHeroKill(killerId);
    this.leaderboardDirty = true;
    this.checkTeamVictory();
  }

  checkTeamVictory() {
    if (this.duelMode || this.state !== 'playing') return false;
    const winTarget = this.winKills || WIN_KILLS;
    const b = this.teamKills[0] || 0;
    const r = this.teamKills[1] || 0;
    if (Math.max(b, r) < winTarget) return false;
    const winTeam = b >= r ? TEAM_BLUE : TEAM_RED;
    const winName = winTeam === TEAM_BLUE ? '蓝队' : '红队';
    const localTeam = this.getLocalSnake()?.team ?? this.preferredTeam;
    this.winnerTeam = winTeam;
    this.gameoverReason = `${winName}率先达成 ${winTarget} 击杀，夺取胜利！`;
    this.gameoverVictory = winTeam === localTeam;
    this.state = 'gameover';
    this.pushSound(this.gameoverVictory ? 'victory' : 'gameover');
    this.pushVibrate(this.gameoverVictory ? [25, 25, 50] : [45, 30, 60]);
    this.pushShake(12, 0.4);
    this.uiDirty = true;
    return true;
  }

  requestSkill(snake, slot = 2, aimAngle = null) {
    if (!snake || this.state !== 'playing') return false;
    const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
    if (activateHeroSkill(this, snake, s, aimAngle)) {
      this.uiDirty = true;
      return true;
    }
    const curCd = snake.skillCooldowns[s] || 0;
    if (curCd <= CONTROL_TUNING.phaseBuffer) {
      snake.skillBuffers[s] = CONTROL_TUNING.phaseBuffer;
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
    if (!snake || this.state !== 'playing') return false;
    if (activateRecover(this, snake)) {
      this.uiDirty = true;
      return true;
    }
    snake.recoverDeniedTimer = 0.25;
    this.uiDirty = true;
    return false;
  }

  isPointOccupied(x, y, radius = 20) {
    const headBound = radius + HEAD_R + 16;
    const headBound2 = headBound * headBound;
    const segBound = radius + SEG_R + 8;
    const segBound2 = segBound * segBound;
    const pendBound = radius + HEAD_R + 12;
    const pendBound2 = pendBound * pendBound;
    for (const sn of this.snakes) {
      const hdx = x - sn.x;
      const hdy = y - sn.y;
      if (Math.abs(hdx) < headBound && Math.abs(hdy) < headBound && hdx * hdx + hdy * hdy < headBound2) {
        return true;
      }
      for (const seg of sn.body) {
        const sdx = x - seg.x;
        const sdy = y - seg.y;
        if (Math.abs(sdx) < segBound && Math.abs(sdy) < segBound && sdx * sdx + sdy * sdy < segBound2) {
          return true;
        }
      }
    }
    for (const p of this.pendingSpawns) {
      const pdx = x - p.x;
      const pdy = y - p.y;
      if (Math.abs(pdx) < pendBound && Math.abs(pdy) < pendBound && pdx * pdx + pdy * pdy < pendBound2) {
        return true;
      }
    }
    return false;
  }

  pickPointInWorld(margin = 80, radius = 18, minLocalDist = 0) {
    const minX = margin;
    const maxX = Math.max(margin + 10, WORLD_W - margin);
    const minY = margin;
    const maxY = Math.max(margin + 10, WORLD_H - margin);
    const local = this.getLocalSnake();
    for (let attempt = 0; attempt < 90; attempt++) {
      const x = minX + Math.random() * (maxX - minX);
      const y = minY + Math.random() * (maxY - minY);
      if (minLocalDist > 0 && local && Math.hypot(x - local.x, y - local.y) < minLocalDist) continue;
      if (!this.isPointOccupied(x, y, radius)) return { x, y };
    }
    return null;
  }

  pickPointAroundAnchor(minDist = 650, maxDist = 1400, radius = 18) {
    const local = this.getLocalSnake();
    const ax = local ? local.x : WORLD_W * 0.5;
    const ay = local ? local.y : WORLD_H * 0.5;
    const margin = 64;
    for (let attempt = 0; attempt < 70; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const r = minDist + Math.random() * (maxDist - minDist);
      const x = ax + Math.cos(a) * r;
      const y = ay + Math.sin(a) * r;
      if (x < margin || x > WORLD_W - margin || y < margin || y > WORLD_H - margin) continue;
      if (!this.isPointOccupied(x, y, radius)) return { x, y };
    }
    return this.pickPointInWorld(80, radius, Math.min(minDist, 320));
  }

  pickSafeSpawn(avoid = null) {
    let best = null;
    let bestDist = -1;
    for (let k = 0; k < 24; k++) {
      const pt = this.pickPointInWorld(260, HEAD_R + 30, 0);
      if (!pt) continue;
      const d = avoid ? Math.hypot(pt.x - avoid.x, pt.y - avoid.y) : 1e9;
      if (d > 700) return pt;
      if (d > bestDist) {
        bestDist = d;
        best = pt;
      }
    }
    return best || { x: WORLD_W * 0.5, y: WORLD_H * 0.5 };
  }

  spawnBoostRing(initial = false) {
    if (this.boostRings.length >= 6) return;
    for (let attempt = 0; attempt < 48; attempt++) {
      const pt = this.pickPointInWorld(180, 36, initial ? 180 : 240);
      if (!pt) continue;
      if (this.boostRings.some((r) => Math.hypot(pt.x - r.x, pt.y - r.y) < 420)) continue;
      this.boostRings.push({ x: pt.x, y: pt.y, r: 34, cd: 0 });
      return;
    }
  }

  spawnPortals() {
    this.portals = [];
    const pick = (minX, maxX) => {
      for (let attempt = 0; attempt < 36; attempt++) {
        const x = minX + Math.random() * (maxX - minX);
        const y = 300 + Math.random() * (WORLD_H - 600);
        if (Math.hypot(x - WORLD_W * 0.5, y - WORLD_H * 0.5) < 420) continue;
        if (this.boostRings.some((rg) => Math.hypot(x - rg.x, y - rg.y) < 140)) continue;
        return { x, y };
      }
      return { x: (minX + maxX) * 0.5, y: WORLD_H * 0.5 };
    };
    const p0 = pick(340, WORLD_W * 0.40);
    const p1 = pick(WORLD_W * 0.60, WORLD_W - 340);
    this.portals.push(
      { id: 0, x: p0.x, y: p0.y, r: SKILL_CONFIG.portalR, cd: 0, color: '#22d3ee' },
      { id: 1, x: p1.x, y: p1.y, r: SKILL_CONFIG.portalR, cd: 0, color: '#e879f9' }
    );
  }

  triggerMeteorDrop() {
    let pt = null;
    for (let i = 0; i < 12; i++) {
      const cx = clamp(WORLD_W * 0.5 + (Math.random() - 0.5) * 320, 400, WORLD_W - 400);
      const cy = clamp(WORLD_H * 0.5 + (Math.random() - 0.5) * 260, 400, WORLD_H - 400);
      if (!this.isPointOccupied(cx, cy, 40)) {
        pt = { x: cx, y: cy };
        break;
      }
    }
    if (!pt) pt = { x: WORLD_W * 0.5, y: WORLD_H * 0.5 };
    this.meteorEvent = {
      x: pt.x,
      y: pt.y,
      timer: SKILL_CONFIG.meteorTelegraph || 10.0,
      maxTimer: SKILL_CONFIG.meteorTelegraph || 10.0,
      r: SKILL_CONFIG.meteorRadius,
    };
    this.pushSound('warn');
    this.showBanner('☄️ 星核将在 10 秒后降临中央星域！抢占星圈赢取赐福', '#fde047', 2.8);
    if (this.duelMode) this.pushNetFx('meteorWarn', -1, pt.x, pt.y);
  }

  resolveMeteorImpact(ev) {
    if (!ev) return;
    if (this.meteorEvent === ev) this.meteorEvent = null;
    this.addShockwave(ev.x, ev.y, ev.r * 1.9, '#fde047', 'meteor', { radius: 18, alpha: 1, decay: 1.5, speed: 8.5 });
    this.spawnBurst(ev.x, ev.y, '#fde047', 28, 1, { shape: 'spark', secondary: '#fb923c', speedMin: 110, speedSpan: 260 });
    this.pushSound('meteor');
    this.pushShake(11, 0.35);

    const clearR = ev.r * 1.35;
    for (let zi = this.blazeZones.length - 1; zi >= 0; zi--) {
      const bz = this.blazeZones[zi];
      if (Math.hypot(bz.x - ev.x, bz.y - ev.y) <= clearR) {
        this.spawnBurst(bz.x, bz.y, 0, 5);
        this.blazeZones.splice(zi, 1);
      }
    }

    const blessR = SKILL_CONFIG.meteorBlessRadius || 180;
    const blessGrowth = SKILL_CONFIG.meteorBlessGrowth || 6;
    const blessHeal = SKILL_CONFIG.meteorBlessHeal || 25;
    const blessCd = SKILL_CONFIG.meteorBlessCdRefund || 4.0;
    const blessDur = SKILL_CONFIG.meteorBlessDur || 2.5;
    let blessedCount = 0;
    let blueBlessed = 0;
    let redBlessed = 0;

    for (const snake of this.snakes) {
      if (Math.hypot(snake.x - ev.x, snake.y - ev.y) > blessR) continue;
      blessedCount++;
      if (snake.team === TEAM_BLUE) blueBlessed++;
      else redBlessed++;
      growSnake(this, snake, blessGrowth, 3);
      healSnake(this, snake, blessHeal, '#fde047');
      for (let s = 0; s < 3; s++) {
        snake.skillCooldowns[s] = Math.max(0, (snake.skillCooldowns[s] || 0) - blessCd);
      }
      if (snake.kind === 'bot') snake.abilityCooldown = snake.skillCooldowns[2];
      snake.shieldTimer = Math.max(snake.shieldTimer || 0, blessDur);
      snake.shieldCharges = Math.max(snake.shieldCharges || 0, 1);
      snake.hasteTimer = Math.max(snake.hasteTimer || 0, blessDur);
      snake.voltStunTimer = 0;
      if (snake.id === this.localSnakeId) {
        this.addPopup(snake.x, snake.y - 24, `✨ 星核赐福 +${blessGrowth}节 · +${blessHeal}HP · -${blessCd}s CD!`, '#fde047', 1.24, 1.4);
      }
    }

    const bannerMsg = blessedCount > 0
      ? blueBlessed > 0 && redBlessed === 0
        ? `✨ 蓝队抢占星核赐福！（${blueBlessed}位英雄 +${blessGrowth}节/+${blessHeal}HP）`
        : redBlessed > 0 && blueBlessed === 0
          ? `✨ 红队抢占星核赐福！（${redBlessed}位英雄 +${blessGrowth}节/+${blessHeal}HP）`
          : `✨ 双方激战瓜分星核赐福！共 ${blessedCount} 位英雄获得强力强化`
      : '☄️ 星核轰击完成！火雷清除并震荡星域';
    this.showBanner(
      bannerMsg,
      blueBlessed > 0 && redBlessed === 0 ? '#38bdf8' : redBlessed > 0 && blueBlessed === 0 ? '#fb7185' : '#facc15',
      2.8
    );
    if (this.duelMode) this.pushNetFx('meteor', -1, ev.x, ev.y);
  }

  snapCameraToLocal() {
    const local = this.getLocalSnake();
    if (!local) return;
    this._camLookX = 0;
    this._camLookY = 0;
    const zoom = this.camZoom || 1;
    const viewW = CANVAS_W / zoom;
    const viewH = CANVAS_H / zoom;
    this.camX = WORLD_W > viewW ? clamp(local.x, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
    this.camY = WORLD_H > viewH ? clamp(local.y, viewH * 0.5, WORLD_H - viewH * 0.5) : WORLD_H * 0.5;
  }

  updateCamera(dt) {
    const local = this.getLocalSnake();
    if (!local) return;
    const len = getSnakeLength(local);
    const baseZoom = Math.max(0.84, 1.0 - Math.max(0, len - 12) * 0.0014);
    const targetZoom = clamp(baseZoom, 0.82, 1.0);
    this.camZoom += (targetZoom - this.camZoom) * (1 - Math.exp(-dt * 2.8));

    const speedRatio = clamp((local.lastSpeed || 0) / Math.max(1, this.getBaseSpeedPx()), 0, 1);
    const lookDist = 68 * speedRatio;
    const lookDirX = speedRatio > 0.05 && Number.isFinite(local.dirX) ? local.dirX : Math.cos(local.angle);
    const lookDirY = speedRatio > 0.05 && Number.isFinite(local.dirY) ? local.dirY : Math.sin(local.angle);
    const desiredLookX = lookDirX * lookDist;
    const desiredLookY = lookDirY * lookDist;
    const lookLerp = 1 - Math.exp(-dt * 3.8);
    this._camLookX += (desiredLookX - this._camLookX) * lookLerp;
    this._camLookY += (desiredLookY - this._camLookY) * lookLerp;

    const focusX = local.x + this._camLookX;
    const focusY = local.y + this._camLookY;
    const dzX = (CANVAS_W * 0.14) / this.camZoom;
    const dzY = (CANVAS_H * 0.13) / this.camZoom;
    let targetCamX = this.camX;
    let targetCamY = this.camY;
    if (focusX > this.camX + dzX) targetCamX = focusX - dzX;
    else if (focusX < this.camX - dzX) targetCamX = focusX + dzX;
    if (focusY > this.camY + dzY) targetCamY = focusY - dzY;
    else if (focusY < this.camY - dzY) targetCamY = focusY + dzY;

    const viewW = CANVAS_W / this.camZoom;
    const viewH = CANVAS_H / this.camZoom;
    targetCamX = WORLD_W > viewW ? clamp(targetCamX, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
    targetCamY = WORLD_H > viewH ? clamp(targetCamY, viewH * 0.5, WORLD_H - viewH * 0.5) : WORLD_H * 0.5;

    const camLerp = 1 - Math.exp(-dt * 5.2);
    this.camX += (targetCamX - this.camX) * camLerp;
    this.camY += (targetCamY - this.camY) * camLerp;
    this.camX = WORLD_W > viewW ? clamp(this.camX, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
    this.camY = WORLD_H > viewH ? clamp(this.camY, viewH * 0.5, WORLD_H - viewH * 0.5) : WORLD_H * 0.5;
  }

  stepVFX(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.93;
      p.vy *= 0.93;
      p.rot += p.vrot * dt;
      p.life -= dt;
      if (p.life <= 0) {
        const last = this.particles.length - 1;
        if (i !== last) this.particles[i] = this.particles[last];
        this.particles.pop();
      }
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 36 * dt;
      pop.life -= dt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dt * (sw.speed || 10.5));
      if (sw.vrot) sw.rot = (sw.rot || 0) + sw.vrot * dt;
      sw.alpha -= dt * (sw.decay || 2.1);
      if (sw.alpha <= 0) this.shockwaves.splice(i, 1);
    }
    for (let i = this.vfxArcs.length - 1; i >= 0; i--) {
      const arc = this.vfxArcs[i];
      arc.life -= dt;
      if (arc.life <= 0) {
        const last = this.vfxArcs.length - 1;
        if (i !== last) this.vfxArcs[i] = this.vfxArcs[last];
        this.vfxArcs.pop();
      }
    }
    for (let i = this.slashArcs.length - 1; i >= 0; i--) {
      const sa = this.slashArcs[i];
      sa.life -= dt;
      if (sa.life <= 0) {
        const last = this.slashArcs.length - 1;
        if (i !== last) this.slashArcs[i] = this.slashArcs[last];
        this.slashArcs.pop();
      }
    }
    if (this.banner) {
      this.banner.life -= dt;
      if (this.banner.life <= 0) this.banner = null;
    }
    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);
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
    if (!this.segGrid) return;
    this.segGrid.clear();
    const snakes = this.snakes;
    const pool = this._segNodePool || (this._segNodePool = []);
    let poolIdx = 0;
    for (let i = 0; i < snakes.length; i++) {
      const sn = snakes[i];
      if (!sn || !sn.body || sn.body.length === 0) {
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
    } else {
      this._meteorTimer -= dt;
      if (this._meteorTimer <= 0) {
        this._meteorTimer = SKILL_CONFIG.meteorInterval;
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

      const frostFx = getFrostEffect(this, snake);
      const cdRate =
        (frostFx.frosted ? Math.max(0.35, 1 - (frostFx.cdSlow || 0.35)) : 1) *
        ((snake.frenzyTimer || 0) > 0 ? (SKILL_CONFIG.frenzyCdRate || 1.6) : 1) *
        (snake.kind === 'bot' && (snake.greedTimer || 0) > 0 ? SKILL_CONFIG.greedAiCdRate : 1);

      let botPlan = null;
      if (snake.kind === 'bot') {
        snake.skillCooldowns[0] = Math.max(0, (snake.skillCooldowns[0] || 0) - dt * cdRate);
        snake.skillCooldowns[1] = Math.max(0, (snake.skillCooldowns[1] || 0) - dt * cdRate);
        snake.recoverCd = Math.max(0, (snake.recoverCd || 0) - dt);
        botPlan = this.ai.decideForSnake(this, snake, {
          recomputeSteer: ((this._steerTick + sIdx) & 1) === 0,
        });
        if (stepBotUltWindup(snake, dt, cdRate, Boolean(botPlan.phase))) {
          applySkillToSnake(this, snake, snake.ownSkill);
          if (this.state !== 'playing') return;
        }
      } else {
        for (let slot = 0; slot < 3; slot++) {
          const prev = snake.skillCooldowns[slot] || 0;
          snake.skillCooldowns[slot] = Math.max(0, prev - dt * cdRate);
          if (prev > 0 && snake.skillCooldowns[slot] === 0) {
            snake.skillReadyTimers[slot] = 1.1;
            if (slot === 2 && snake.kind === 'remote') {
              this.pushNetFx('phaseReady', snake.playerId, snake.x, snake.y);
            }
          }
          snake.skillReadyTimers[slot] = Math.max(0, (snake.skillReadyTimers[slot] || 0) - dt);
          snake.skillDeniedTimers[slot] = Math.max(0, (snake.skillDeniedTimers[slot] || 0) - dt);
        }
        const prevRec = snake.recoverCd || 0;
        snake.recoverCd = Math.max(0, prevRec - dt);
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
        if (plan.skill1 && snake.skillCooldowns[0] <= 0) activateHeroSkill(this, snake, 0);
        if (plan.skill2 && snake.skillCooldowns[1] <= 0) activateHeroSkill(this, snake, 1);
        if (plan.phase && snake.skillCooldowns[2] <= 0) activateHeroSkill(this, snake, 2);
        if (plan.attack && (snake.attackCd || 0) <= 0) performBasicAttack(this, snake);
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
          if (botPlan.skill1 && snake.skillCooldowns[0] <= 0) activateHeroSkill(this, snake, 0);
          if (botPlan.skill2 && snake.skillCooldowns[1] <= 0) activateHeroSkill(this, snake, 1);
          if (botPlan.attack && (snake.attackCd || 0) <= 0) performBasicAttack(this, snake);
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
            activateHeroSkill(this, snake, slot);
          }
          snake.skillBuffers[slot] = Math.max(0, (snake.skillBuffers[slot] || 0) - dt);
        }
        if ((snake.input?.attackHeld || snake.input?.attackQueued) && (snake.attackCd || 0) <= 0) {
          if (snake.input) snake.input.attackQueued = false;
          performBasicAttack(this, snake);
        }
      }

      if (!this.snakes.includes(snake) || this.state !== 'playing') continue;

      stepSnakeTurnAndMove(snake, dt, baseSpeed, frostFx, desiredAngle, moveThrottle);
      collectWorldPickups(this, snake);
      if (snake.kind !== 'bot') checkGraze(this, snake, dt);
      resolveSnakeCollision(this, snake);
      if (this.state !== 'playing') return;
    }

    this._passiveGrowthAcc += dt;
    const pInt = SKILL_CONFIG.passiveGrowthInterval || 3.0;
    if (this._passiveGrowthAcc >= pInt) {
      this._passiveGrowthAcc -= pInt;
      for (const sn of this.snakes) {
        growSnake(this, sn, 1, 2);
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
      while (this.boostRings.length < 6) {
        const prevLen = this.boostRings.length;
        this.spawnBoostRing(false);
        if (this.boostRings.length === prevLen) break;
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
        alive: this.state !== 'gameover',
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
