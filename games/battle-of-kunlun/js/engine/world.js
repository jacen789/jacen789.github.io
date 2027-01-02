import { drawSpectators } from '../core/spectator-draw.js';
import { audience } from '../core/director.js';
import { resetFieldEvents } from '../core/field-events.js';
import { updateMatchWeather } from '../core/river-weather.js';
import { teamSees } from '../core/team-sight.js';
import { createFieldScore } from '../core/match-score.js';
import { setRecall } from './recall.js';
import { getFountainSpawnPoint } from '../core/valley.js';
import { deployWave, resetLane } from './minions.js';
import {
  AI_STANCES,
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_FOUNTAINS,
  ARENA_OBSTACLES,
  CONTROL_TUNING,
  DEFAULT_CAMERA_MODE,
  DEFAULT_HERO_IDX,
  HERO_ROSTER,
  nextBasicRange,
  MAX_ARENA_MECHS,
  MECH_BASE_SPEED,
  SOLO_LEVELS,
  SPEED_LEVELS,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clearQueuedActions, computeMechSpeed, createMech } from './unit.js';
import { healMech, syncMechMaxHp } from './combat.js';
import { getBasicAttackConfig, performBasicAttack, selectBasicAim } from './basic-attack.js';
import { offerCover, recordAssistHit } from './solo-assist.js';
import { isAssisted } from '../core/battle-guide.js';
import {
  destroyDecoy as destroyDecoyImpl,
  detonateBlazeMine as detonateBlazeMineImpl,
  tryPortal,
} from './hazards.js';
import {
  activateHeroSkill,
  activateRecover,
  getFrostEffect,
} from './skills.js';
import { initArenaNeutrals, initArenaStructures } from './objectives.js';
import { spawnPortals, stepWorldVFX } from './world-events.js';
import { ArenaAI } from './ai.js';
import {
  addAfterimage as addAfterimageImpl,
  addCastFlare as addCastFlareImpl,
  addGroundDecal as addGroundDecalImpl,
  addMinimapPing as addMinimapPingImpl,
  addPopup as addPopupImpl,
  addShockwave as addShockwaveImpl,
  addSlashArc as addSlashArcImpl,
  addVfxArc as addVfxArcImpl,
  pushCameraPunch as pushCameraPunchImpl,
  spawnBurst as spawnBurstImpl,
  triggerHitStop as triggerHitStopImpl,
} from './world-vfx.js';
import {
  addRemoteHumanUnit,
  convertRemoteHumanToBot as convertRemoteHumanToBotImpl,
  createBotUnit,
  queueBotRespawn as queueBotRespawnImpl,
  stepPendingSpawns as stepPendingSpawnsImpl,
  syncArenaRoster as syncArenaRosterImpl,
} from './world-spawner.js';
import { buildLeaderboardEntries } from './world-scoreboard.js';
import {
  cycleCameraMode as cycleCameraModeImpl,
  getCameraModeConfig as getCameraModeConfigImpl,
  setCameraMode as setCameraModeImpl,
  setCameraPeek as setCameraPeekImpl,
  setCameraSkillAim as setCameraSkillAimImpl,
  snapCameraToLocal as snapCameraToLocalImpl,
  updateWorldCamera,
} from './world-camera.js';
import {
  checkWorldTeamVictory,
  isWorldMechInBush,
  isWorldMechStealthedFrom,
  recordWorldHeroDeath,
  recordWorldHeroKill,
  simulateWorldStep,
  triggerWorldBaseVictory,
} from './world-step.js';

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
  constructor({ random = Math.random, ai = new ArenaAI(random) } = {}) {
    this.random = random;
    this.ai = ai;
    this.worldW = WORLD_W;
    this.worldH = WORLD_H;

    this.state = 'menu';
    this.duelMode = false;
    this._reverseDuelStep = false;
    this.speedIdx = 2; // 1.0x default
    this.aiEnabled = false;
    this.aiStance = 'balanced';
    this.usedAIThisRun = false;

    this.preferredHeroIdx = DEFAULT_HERO_IDX;
    this.preferredTeam = TEAM_BLUE;
    this.preferredCoreMod = 0;
    this.localPlayerName = '我';

    this.simTime = 0;
    this.stepSeconds = 0;
    this.elapsed = 0;
    this.teamKills = [0, 0];
    this.winnerTeam = null;
    this.gameoverReason = '';
    this.gameoverVictory = false;

    this.localMechId = 'player_0';
    this.activeBotSpecs = [];
    this.cameraMode = DEFAULT_CAMERA_MODE;
    this.camX = WORLD_W * 0.5;
    this.camY = WORLD_H * 0.5;
    this.camZoom = 1.0;
    this._camLookX = 0;
    this._camLookY = 0;
    this.soundEvents = [];
    this.shakeEvents = [];
    this.vibrateEvents = [];
    this.netEvents = [];
    this.killFeedEvents = [];
    this._resetMatchState(false);
    this.uiDirty = false;
    this.leaderboardDirty = false;
  }

  getLocalMech() {
    const c = this._localMechCache;
    if (c && c.id === this.localMechId && (this.mechs[0] === c || this.mechs.includes(c))) {
      return c;
    }
    const found = this.mechs.find((s) => s.id === this.localMechId) || null;
    this._localMechCache = found;
    return found;
  }

  getMechById(id) {
    return this.mechs.find((s) => s.id === id) || null;
  }

  // Move the controls, never the actors. Projectiles, locks, damage records
  // and delayed effects all refer to the original unit IDs.
  takeSpectatorSeat() {
    if (!audience(this) || this.state !== 'playing' || this._camAlly == null) return false;
    const pilot = this.getLocalMech();
    const target = this.mechs.find(m => m.heroIdx === this._camAlly && m.kind === 'bot');
    if (!pilot || !target) return false;
    const slot = this.activeBotSpecs.findIndex(s => s.heroIdx === target.heroIdx && s.team === target.team);
    if (slot < 0) return false;
    this.activeBotSpecs[slot] = {
      team: pilot.team, heroIdx: pilot.heroIdx, role: pilot.role, coreMod: pilot.coreMod,
    };
    clearQueuedActions(pilot);
    clearQueuedActions(target);
    Object.assign(pilot, { kind: 'bot', playerId: -1, name: pilot.skin.name, aiAuto: false, recentCasts: null });
    // The tell belongs to the bot's decision loop. A manual pilot has
    // no windup clock, and must neither inherit a cast nor stay locked.
    Object.assign(target, { kind: 'local', playerId: 0, name: this.localPlayerName, aiAuto: true, abilityWindup: 0 });
    this.localMechId = target.id;
    this.preferredTeam = target.team;
    this.popups.length = 0;
    this.aiPlan = null;
    this.comboCount = this.comboTimer = 0;
    this.maxCombo = target.maxStreak || 0;
    this.duelStats[0] = newDuelPlayerStats();
    this._camAlly = null;
    this.uiDirty = this.leaderboardDirty = true;
    return true;
  }

  getHumanMech(playerId) {
    return this.mechs.find((s) => s.kind !== 'bot' && s.playerId === playerId) || null;
  }

  getOwnerTeam(ownerId, fallbackTeam = -1) {
    const found = this.mechs.find((s) => s.id === ownerId);
    if (found && Number.isInteger(found.team)) return found.team;
    return Number.isInteger(fallbackTeam) ? fallbackTeam : -1;
  }

  getBaseSpeedPx() {
    if (this.duelMode) return MECH_BASE_SPEED;
    return MECH_BASE_SPEED * (SPEED_LEVELS[this.speedIdx] ?? 1.0);
  }

  getMechSpeedPx(mech = this.getLocalMech()) {
    if (!mech) return this.getBaseSpeedPx();
    const frostFx = getFrostEffect(this, mech);
    return computeMechSpeed(mech, this.getBaseSpeedPx(), frostFx, this);
  }

  pushSound(type, arg = null) {
    // Pilot-only sounds cannot narrate a different battle across the map.
    if (this.cinema && this.state === 'playing' && !Number.isFinite(arg?.x) &&
        type !== 'bossSpawn' && type !== 'shutdown') return;
    this.soundEvents.push({ type, arg });
  }

  pushShake(mag, duration) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeEvents.push({ mag, duration });
  }

  pushVibrate(pattern) {
    if (this.cinema) return;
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

  pushNetKill(killer, victim, combo, firstBlood, shutdown) {
    this.netEvents.push({
      kind: 'kill', killer: killer.playerId, killerTeam: killer.team,
      victim: victim.kind === 'bot' ? 'bot' : 'opp',
      victimId: victim.playerId ?? -1, victimHeroIdx: victim.heroIdx,
      x: victim.x, y: victim.y, combo, firstBlood, shutdown,
    });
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

  showBanner(text, color = '#7dd3fc', duration = 2.6, siegeId = null) {
    this.banner = { text, color, life: duration, maxLife: duration, siegeId };
  }

  addPopup(x, y, text, color = '#fde047', scale = 1.0, life = 0.82, opts = null) {
    addPopupImpl(this, x, y, text, color, scale, life, opts);
  }

  addGroundDecal(x, y, radius, style = 'scorch', color = '#fb923c', life = 8.0) {
    return addGroundDecalImpl(this, x, y, radius, style, color, life);
  }

  addMinimapPing(x, y, color = '#38bdf8', maxRadius = 26, life = 1.4) {
    return addMinimapPingImpl(this, x, y, color, maxRadius, life);
  }

  pushCameraPunch(dx, dy, mag = 6) {
    pushCameraPunchImpl(this, dx, dy, mag);
  }

  triggerHitStop(sec = 0.03) {
    triggerHitStopImpl(this, sec);
  }

  addSlashArc(x, y, angle, radius = 175, spread = 1.92, color = '#fbbf24', empowered = false, life = 0.22) {
    return addSlashArcImpl(this, x, y, angle, radius, spread, color, empowered, life);
  }

  addShockwave(x, y, maxRadius, color = '#38bdf8', style = 'ring', opts = null) {
    return addShockwaveImpl(this, x, y, maxRadius, color, style, opts);
  }

  addVfxArc(x1, y1, x2, y2, color = '#f43f5e', style = 'lightning', life = 0.22, team) {
    return addVfxArcImpl(this, x1, y1, x2, y2, color, style, life, team);
  }

  spawnBurst(cx, cy, color, count, qualityScale = 1, opts = null) {
    spawnBurstImpl(this, cx, cy, color, count, qualityScale, opts);
  }

  destroyDecoy(idx, color = '#38bdf8', excludeMechId = null) {
    return destroyDecoyImpl(this, idx, color, excludeMechId);
  }

  addAfterimage(mech, life = 0.24) {
    return addAfterimageImpl(this, mech, life);
  }

  addCastFlare(x, y, color = '#38bdf8', angle = null, kind = 'burst', life = 0.28) {
    return addCastFlareImpl(this, x, y, color, angle, kind, life);
  }

  detonateBlazeMine(z) {
    return detonateBlazeMineImpl(this, z);
  }

  healAlly(target, amount, color = '#4ade80', caster = null) {
    return healMech(this, target, amount, color, caster);
  }

  recordPilotHit(attacker, target) {
    recordAssistHit(this, attacker, target);
  }

  protectPilot(target) {
    offerCover(this, target);
  }

  triggerBasicAttack(mech = this.getLocalMech(), aimAngle = null) {
    if (!mech || mech.dead || this.state !== 'playing') return false;
    if (mech.id === this.localMechId) this.awaitingPilot = false;
    if (mech.input && aimAngle !== undefined) {
      mech.input.attackAimAngle = Number.isFinite(aimAngle) ? aimAngle : null;
    }
    if ((mech.attackCd || 0) <= 0) {
      return performBasicAttack(this, mech, Number.isFinite(aimAngle) ? aimAngle : (mech.input?.attackAimAngle ?? null));
    }
    if (mech.input) {
      mech.input.attackQueued = true;
    }
    return false;
  }

  setBasicAttackHold(held, mech = this.getLocalMech(), aimAngle = null) {
    if (!mech?.input) return;
    // The press event also calls triggerBasicAttack. Starting a hold here
    // must not queue a second shot, or a single tap fires again on release.
    // Remember the hunt before the tap can kill the target. The same
    // hold must not start a march when that camp disappears.
    if (held && !mech.input.attackHeld && !Number.isFinite(aimAngle) && isAssisted(this, mech)) {
      const attack = getBasicAttackConfig(mech);
      mech.huntTarget = selectBasicAim(this, mech, nextBasicRange(mech, attack), attack.speed, attack.wallPierce).camp;
    }
    mech.input.attackHeld = Boolean(held);
    mech.autoFollow = false;
    if (held || !mech.input.attackQueued) {
      mech.input.attackAimAngle = held && Number.isFinite(aimAngle) ? aimAngle : null;
    }
    if (!held) {
      mech.assistHold = 0;
      mech.huntTarget = null;
      mech.following = false;
    }
  }

  resumeFromPause() {
    if (this.state !== 'paused') return false;
    this.state = 'playing';
    const pilot = this.getLocalMech();
    // Respawning pilots have no controls until their timer runs out.
    this.awaitingPilot = isAssisted(this, pilot) && !pilot.dead && !(pilot.recallTimer > 0);
    return true;
  }

  toggleFollow() {
    const unit = this.getLocalMech();
    if (this.state !== 'playing' || !isAssisted(this, unit) || unit.dead || unit.input.attackHeld) return false;
    unit.recallTimer = 0;
    unit.autoFollow = !unit.autoFollow;
    unit.following = unit.autoFollow;
    unit.assistHold = 0;
    this.awaitingPilot = false;
    return true;
  }

  _resetMatchState(withArena = true) {
    this.rosterPool = HERO_ROSTER;
    this.cinema = this.finale = this.reportSubject = null;
    this.pendingReport = false;
    this.ai.reset();
    this.simTime = 0;
    this.weather = withArena ? updateMatchWeather({}, 0) : null;
    this.stepSeconds = 0;
    this.elapsed = 0;
    this.teamKills = [0, 0];
    this.fieldScore = createFieldScore();
    this.battleLogs = [[], []];
    this.winnerTeam = null;
    this.gameoverReason = '';
    this.gameoverVictory = false;
    this.nextBotId = 1;
    this.mechs = [];
    this._localMechCache = null;
    this.pendingSpawns = [];
    this.portals = [];
    this.bushes = ARENA_BUSHES;
    this.foliage = new Uint8Array(this.bushes.length).fill(255);
    this.openPasses = 0;
    this.dryBanks = 0;
    this.dams = 0;
    this.obstacles = ARENA_OBSTACLES;
    this.bases = ARENA_BASES;
    this.fountains = ARENA_FOUNTAINS;
    resetLane(this);
    if (withArena) {
      initArenaStructures(this);
      initArenaNeutrals(this);
    } else {
      this.structures = [];
      this.neutrals = [];
    }
    this.streams = [];
    this.groundMarks = [];
    resetFieldEvents(this);
    this.hadCover = false;
    this.zones = [];
    this.blazeZones = [];
    this.decoys = [];
    this.barrageArrows = [];
    this.swoops = [];
    this.overdrivePhaseActive = false;
    this._steerTick = 0;
    this._aiPruneAcc = 0;

    const makeHeroStat = () => ({ kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 });
    this.heroStats = HERO_ROSTER.map(makeHeroStat);
    this.teamHeroStats = [HERO_ROSTER.map(makeHeroStat), HERO_ROSTER.map(makeHeroStat)];
    this.duelStats = Array.from({ length: MAX_ARENA_MECHS }, () => newDuelPlayerStats());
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
    this._camAttackAim = null;
    this._camPeek = null;
    this._camAlly = null;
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
    this.teamSignals = [null, null];
    this.popups = [];
    this.banner = null;
    this.shakeMag = 0;
    this.shakeTime = 0;
    this.drainEvents();
  }

  startSolo({
    rosterSeed = this.random() * 4294967296, heroIdx, team = this.preferredTeam, coreMod = this.preferredCoreMod,
    aiEnabled = false, assist = false, blessing = false, difficulty = 'standard', waitForInput = false,
    name = this.localPlayerName,
  } = {}) {
    this.duelMode = false;
    this.soloAssist = assist;
    this.soloBlessing = !!blessing && !aiEnabled;
    this.difficulty = !aiEnabled && Object.hasOwn(SOLO_LEVELS, difficulty) ? difficulty : 'standard';
    this.usedSoloAssist = assist && !aiEnabled;
    this.awaitingPilot = this.usedSoloAssist && waitForInput;
    this.preferredTeam = team === 1 ? 1 : 0;
    this.localPlayerName = name || '我';
    this.aiEnabled = Boolean(aiEnabled);
    this.usedAIThisRun = Boolean(aiEnabled);

    this._resetMatchState();
    this.rosterSeed = rosterSeed;
    // A pinned pilot is an explicit lineup (including seeded drills).
    // Only a new spectator match advances the page's rotation.
    if (aiEnabled && heroIdx == null) {
      this.lastSpectatorDraw = drawSpectators(rosterSeed, this.lastSpectatorDraw);
      this.rosterPool = this.lastSpectatorDraw.pool;
      heroIdx = this.lastSpectatorDraw.heroIdx;
      coreMod = this.lastSpectatorDraw.coreMod;
    } else {
      heroIdx ??= this.preferredHeroIdx;
      if (!Number.isInteger(coreMod)) coreMod = this.preferredCoreMod || 0;
      this.preferredHeroIdx = heroIdx;
      this.preferredCoreMod = coreMod;
    }
    this.localMechId = 'player_0';

    const spawn = getFountainSpawnPoint(this.preferredTeam, 0);
    const local = createMech({
      id: this.localMechId,
      kind: 'local',
      playerId: 0,
      name: this.localPlayerName,
      team: this.preferredTeam,
      heroIdx,
      coreMod,
      x: spawn.x,
      y: spawn.y,
      angle: spawn.angle,
      length: 5,
    });
    syncMechMaxHp(local, true);
    this.mechs.push(local);

    spawnPortals(this);
    this.syncArenaRoster();
    if (this.awaitingPilot) deployWave(this);
    this.snapCameraToLocal();
    this.state = 'playing';
    this.uiDirty = true;
    this.leaderboardDirty = true;
    return local;
  }

  startMultiplayer({ rosterSeed = 0, players = [], localPlayerId = 0, speedIndex = 2, difficulty, teamMode } = {}) {
    this.awaitingPilot = false;
    this.duelMode = true;
    this.soloAssist = false;
    this.soloBlessing = false;
    this.difficulty = Object.hasOwn(SOLO_LEVELS, difficulty) ? difficulty : 'standard';
    this.usedSoloAssist = false;
    this.speedIdx = speedIndex;
    this.aiEnabled = false;
    this.usedAIThisRun = false;

    this._resetMatchState();
    this.rosterSeed = rosterSeed;
    const list = Array.isArray(players) && players.length > 0
      ? players
      : [{ id: 0, name: this.localPlayerName, heroIdx: this.preferredHeroIdx, team: TEAM_BLUE, coreMod: this.preferredCoreMod }];

    this.coopTeam = teamMode === 'coop' ? (list.find(p => p.id === 0) || list[0]).team : null;

    // Spawns are team-relative. Combat order must be independent of
    // which team was drawn and of the lobby's arrival order.
    this._reverseDuelStep = Boolean(rosterSeed & 1);
    const slots = [0, 0];
    for (const p of [...list].sort((a, b) => a.id - b.id)) {
      const team = p.team === 1 ? 1 : 0;
      const spawn = getFountainSpawnPoint(team, slots[team]++);
      const isLocal = p.id === localPlayerId;
      const id = isLocal ? `player_${p.id}` : `remote_${p.id}`;
      if (isLocal) this.localMechId = id;
      const sn = createMech({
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
      syncMechMaxHp(sn, true);
      this.mechs.push(sn);
    }

    spawnPortals(this);
    this.syncArenaRoster();
    this.snapCameraToLocal();
    this.state = 'playing';
    this.uiDirty = true;
    this.leaderboardDirty = true;
  }

  addRemoteHuman(opts = {}) {
    return addRemoteHumanUnit(this, opts);
  }

  convertRemoteHumanToBot(playerId) {
    return convertRemoteHumanToBotImpl(this, playerId);
  }

  syncArenaRoster() {
    syncArenaRosterImpl(this);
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
    return createBotUnit(this, x, y, heroIdx, team, length);
  }

  queueBotRespawn(heroIdx, team, delaySec = 4.5, retainLen = 5) {
    queueBotRespawnImpl(this, heroIdx, team, delaySec, retainLen);
  }

  hasSight(team, point) {
    return teamSees(this, team, point);
  }

  isMechInBush(mech) {
    return isWorldMechInBush(this, mech);
  }

  isMechStealthedFrom(mech, viewerTeam) {
    return isWorldMechStealthedFrom(this, mech, viewerTeam);
  }

  cycleAiStance() {
    const idx = AI_STANCES.indexOf(this.aiStance);
    this.aiStance = AI_STANCES[(idx + 1) % AI_STANCES.length];
    return this.aiStance;
  }

  recordHeroKill(mechId) {
    recordWorldHeroKill(this, mechId);
  }

  recordHeroDeath(heroIdx, team = null) {
    recordWorldHeroDeath(this, heroIdx, team);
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
    return triggerWorldBaseVictory(this, winTeam);
  }

  checkTeamVictory() {
    return checkWorldTeamVictory(this);
  }

  requestSkill(mech, slot = 2, aimAngle = null, aimDistance = null) {
    if (!mech || mech.dead || this.state !== 'playing') return false;
    const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
    if (activateHeroSkill(this, mech, s, aimAngle, aimDistance)) {
      if (mech.id === this.localMechId) this.awaitingPilot = false;
      this.uiDirty = true;
      return true;
    }
    const curCd = mech.skillCooldowns[s] || 0;
    if (curCd <= CONTROL_TUNING.phaseBuffer) {
      mech.skillBuffers[s] = CONTROL_TUNING.phaseBuffer;
      if (mech.skillBufferAims) {
        mech.skillBufferDistances[s] = Number.isFinite(aimDistance) ? aimDistance : null;
        mech.skillBufferAims[s] = Number.isFinite(aimAngle) ? aimAngle : null;
      }
    } else {
      mech.skillDeniedTimers[s] = 0.25;
    }
    this.uiDirty = true;
    return false;
  }

  activateSkill(mech, slot = 2, aimAngle = null, aimDistance = null) {
    return activateHeroSkill(this, mech, slot, aimAngle, aimDistance);
  }

  requestRecall(mech, start = !(mech?.recallTimer > 0)) {
    return setRecall(this, mech, start);
  }

  requestPortal(mech, entryId) {
    if (!mech || !this.mechs.includes(mech) || !tryPortal(this, mech, entryId)) return false;
    if (mech.id === this.localMechId) this.awaitingPilot = false;
    return true;
  }

  requestRecover(mech) {
    if (!mech || mech.dead || this.state !== 'playing') return false;
    if (activateRecover(this, mech)) {
      if (mech.id === this.localMechId) this.awaitingPilot = false;
      this.uiDirty = true;
      return true;
    }
    mech.recoverDeniedTimer = 0.25;
    this.uiDirty = true;
    return false;
  }

  getCameraModeConfig() {
    return getCameraModeConfigImpl(this);
  }

  setCameraMode(modeId) {
    return setCameraModeImpl(this, modeId);
  }

  cycleCameraMode() {
    return cycleCameraModeImpl(this);
  }

  setCameraSkillAim(aim) {
    setCameraSkillAimImpl(this, aim);
  }

  setCameraPeek(peek) {
    setCameraPeekImpl(this, peek);
  }

  snapCameraToLocal() {
    snapCameraToLocalImpl(this);
  }

  updateCamera(dt) {
    updateWorldCamera(this, dt);
  }

  stepVFX(dt) {
    stepWorldVFX(this, dt);
  }

  _stepPendingSpawns(dt) {
    stepPendingSpawnsImpl(this, dt);
  }

  // Split slow display frames near 60 Hz. Keep the actual elapsed time
  // (including hit stop), with no extra input, render or network ticks.
  advanceFrame(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const steps = Math.max(1, Math.round(dt * 60));
    for (let i = 0; i < steps && this.state === 'playing'; i++) this.simulate(dt / steps);
  }

  simulate(dt, orders = null) {
    simulateWorldStep(this, dt, orders);
  }

  getLeaderboardEntries() {
    return buildLeaderboardEntries(this);
  }
}
