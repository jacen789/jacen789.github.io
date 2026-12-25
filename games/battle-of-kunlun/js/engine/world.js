import { attackCountdown } from '../core/math.js';
import { stepBeastSkills } from './beast-skills.js';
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
  MAX_ARENA_MECHS,
  MOBA_BUFF_CONFIG,
  SKILL_CONFIG,
  MECH_BASE_SPEED,
  SPEED_LEVELS,
  TEAM_BLUE,
  TEAM_RED,
  WIN_KILLS,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import {
  advancePulseKnockback,
  computeMechSpeed,
  createMech,
  stepBotUltWindup,
  stepMechTurnAndMove,
  stepUnitDash,
} from './unit.js';
import {
  checkGraze,
  healMech,
  resolveMechCollision,
  respawnHumanMech,
  syncMechMaxHp,
} from './combat.js';
import { stepGroundSkills } from './ground-skills.js';
import { stepBarrageArrows, stepSniperBeams } from './projectiles.js';
import { finishLanding } from './skill-executors.js';
import { getBasicAttackConfig, performBasicAttack, selectBasicAim } from './basic-attack.js';
import { assistPilot, deployAtTowers, offerCover, recordAssistHit } from './solo-assist.js';
import { isAssisted } from '../core/battle-guide.js';
import {
  tryPortal,
  destroyDecoy as destroyDecoyImpl,
  detonateBlazeMine as detonateBlazeMineImpl,
  stepBlazeZones,
  stepDecoys,
} from './hazards.js';
import {
  activateHeroSkill,
  activateRecover,
  getFrostEffect,
  stepMechSkillTimers,
} from './skills.js';
import {
  getTeamBase,
  initArenaNeutrals,
  initArenaStructures,
  stepStructuresAndNeutrals,
} from './objectives.js';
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

// Multiple remote presses can arrive between two host steps. Treat
// simultaneous takeoff and drum as one airborne combo, preserving
// previously committed casts and the ordinary cooldown buffer.
const skillInputs = [
  ['s1Queued', 's1AimAngle'], ['s2Queued', 's2AimAngle'], ['fQueued', 'fAimAngle'],
];
const drumOrder = [1, 0, 2], regularOrder = [0, 1, 2];

function playQueuedSkills(world, mech, input) {
  for (const slot of mech.ownSkill === 'pulse' ? drumOrder : regularOrder) {
    const [key, aim] = skillInputs[slot];
    if (!input[key]) continue;
    const cd = mech.skillCooldowns[slot];
    if (cd > 0 && cd <= CONTROL_TUNING.phaseBuffer) continue;
    input[key] = false;
    if (cd <= 0) activateHeroSkill(world, mech, slot, input[aim] ?? null);
    input[aim] = null;
    if (world.state !== 'playing' || mech.dead) break;
  }
}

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

    this.nextBotId = 1;
    this.localMechId = 'player_0';

    this.mechs = [];
    this.pendingSpawns = [];
    this.portals = [];
    this.bushes = ARENA_BUSHES;
    this.obstacles = ARENA_OBSTACLES;
    this.bases = ARENA_BASES;
    this.fountains = ARENA_FOUNTAINS;
    resetLane(this);
    this.structures = [];
    this.neutrals = [];
    this.streams = [];
    this.dives = [];
    this.zones = [];
    this.blazeZones = [];
    this.decoys = [];
    this.barrageArrows = [];
    this.sniperBeams = [];
    this.overdrivePhaseActive = false;
    this._steerTick = 0;
    this._aiPruneAcc = 0;

    this.activeBotSpecs = [];
    const makeHeroStat = () => ({ kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 });
    this.heroStats = HERO_ROSTER.map(makeHeroStat);
    this.teamHeroStats = [HERO_ROSTER.map(makeHeroStat), HERO_ROSTER.map(makeHeroStat)];
    this.duelStats = Array.from({ length: MAX_ARENA_MECHS }, () => newDuelPlayerStats());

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
    this._localMechCache = null;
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

  showBanner(text, color = '#7dd3fc', duration = 2.6) {
    this.banner = { text, color, life: duration, maxLife: duration };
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

  addVfxArc(x1, y1, x2, y2, color = '#f43f5e', style = 'lightning', life = 0.22) {
    return addVfxArcImpl(this, x1, y1, x2, y2, color, style, life);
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
      const { range, speed, wallPierce } = getBasicAttackConfig(mech);
      mech.huntTarget = selectBasicAim(this, mech, range, speed, wallPierce).camp;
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
    this.awaitingPilot = isAssisted(this, pilot) && !pilot.dead;
    return true;
  }

  toggleFollow() {
    const unit = this.getLocalMech();
    if (this.state !== 'playing' || !isAssisted(this, unit) || unit.dead || unit.input.attackHeld) return false;
    unit.autoFollow = !unit.autoFollow;
    unit.following = unit.autoFollow;
    unit.assistHold = 0;
    this.awaitingPilot = false;
    return true;
  }

  _resetMatchState() {
    this.ai.reset();
    this.simTime = 0;
    this.stepSeconds = 0;
    this.elapsed = 0;
    this.teamKills = [0, 0];
    this.winnerTeam = null;
    this.gameoverReason = '';
    this.gameoverVictory = false;
    this.nextBotId = 1;
    this.mechs = [];
    this._localMechCache = null;
    this.pendingSpawns = [];
    this.portals = [];
    this.bushes = ARENA_BUSHES;
    this.obstacles = ARENA_OBSTACLES;
    this.bases = ARENA_BASES;
    this.fountains = ARENA_FOUNTAINS;
    resetLane(this);
    initArenaStructures(this);
    initArenaNeutrals(this);
    this.streams = [];
    this.dives = [];
    this.zones = [];
    this.blazeZones = [];
    this.decoys = [];
    this.barrageArrows = [];
    this.sniperBeams = [];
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

  startSolo({ rosterSeed = this.random() * 4294967296, heroIdx = this.preferredHeroIdx, team = this.preferredTeam, coreMod = this.preferredCoreMod, aiEnabled = false, assist = false, waitForInput = false, name = this.localPlayerName, winKills = WIN_KILLS } = {}) {
    this.duelMode = false;
    this.soloAssist = assist;
    this.usedSoloAssist = assist && !aiEnabled;
    this.awaitingPilot = this.usedSoloAssist && waitForInput;
    this.winKills = Number.isInteger(winKills) && winKills >= 5 ? winKills : WIN_KILLS;
    this.preferredHeroIdx = heroIdx;
    this.preferredTeam = team === 1 ? 1 : 0;
    this.preferredCoreMod = Number.isInteger(coreMod) ? coreMod : (this.preferredCoreMod || 0);
    this.localPlayerName = name || '我';
    this.aiEnabled = Boolean(aiEnabled);
    this.usedAIThisRun = Boolean(aiEnabled);

    this._resetMatchState();
    this.rosterSeed = rosterSeed;
    this.localMechId = 'player_0';

    const spawn = getFountainSpawnPoint(this.preferredTeam, 0);
    const local = createMech({
      id: this.localMechId,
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
    syncMechMaxHp(local, true);
    this.mechs.push(local);

    spawnPortals(this);
    this.syncArenaRoster();
    if (assist && !aiEnabled) deployAtTowers(this);
    if (this.awaitingPilot) deployWave(this);
    this.snapCameraToLocal();
    this.state = 'playing';
    this.uiDirty = true;
    this.leaderboardDirty = true;
    return local;
  }

  startMultiplayer({ rosterSeed = 0, players = [], localPlayerId = 0, speedIndex = 2, winKills = WIN_KILLS } = {}) {
    this.awaitingPilot = false;
    this.duelMode = true;
    this.soloAssist = false;
    this.usedSoloAssist = false;
    this.winKills = Number.isInteger(winKills) && winKills >= 5 ? winKills : WIN_KILLS;
    this.speedIdx = speedIndex;
    this.aiEnabled = false;
    this.usedAIThisRun = false;

    this._resetMatchState();
    this.rosterSeed = rosterSeed;
    const list = Array.isArray(players) && players.length > 0
      ? players
      : [{ id: 0, name: this.localPlayerName, heroIdx: this.preferredHeroIdx, team: TEAM_BLUE, coreMod: this.preferredCoreMod }];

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

  isMechInBush(mech) {
    if (!mech) return false;
    for (const b of this.bushes || ARENA_BUSHES) {
      const dx = mech.x - b.x;
      const dy = mech.y - b.y;
      if (dx * dx + dy * dy <= b.r * b.r) return b;
    }
    return false;
  }

  isMechStealthedFrom(mech, viewerTeam) {
    if (!mech || mech.dead || (mech.team ?? TEAM_RED) === viewerTeam) return false;
    const bush = this.isMechInBush(mech);
    if (!bush) return false;
    if ((mech.combatDelay || 0) >= 1.5) return false;
    const revealR2 = (bush.r + 75) * (bush.r + 75);
    for (const s of this.mechs) {
      if (!s || s.dead || (s.team ?? TEAM_RED) !== viewerTeam) continue;
      const bdx = s.x - bush.x;
      const bdy = s.y - bush.y;
      if (bdx * bdx + bdy * bdy <= revealR2) return false;
      const sdx = s.x - mech.x;
      const sdy = s.y - mech.y;
      if (sdx * sdx + sdy * sdy <= 32400) return false;
    }
    return true;
  }

  cycleAiStance() {
    const idx = AI_STANCES.indexOf(this.aiStance);
    this.aiStance = AI_STANCES[(idx + 1) % AI_STANCES.length];
    return this.aiStance;
  }

  recordHeroKill(mechId) {
    const sn = this.getMechById(mechId);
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
    const localTeam = this.getLocalMech()?.team ?? this.preferredTeam;
    this.winnerTeam = resolvedWin;
    this.gameoverReason = resolvedWin === localTeam ? '我方击破敌方灵玉' : '我方灵玉失守';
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

  requestSkill(mech, slot = 2, aimAngle = null) {
    if (!mech || mech.dead || this.state !== 'playing') return false;
    const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
    if (activateHeroSkill(this, mech, s, aimAngle)) {
      if (mech.id === this.localMechId) this.awaitingPilot = false;
      this.uiDirty = true;
      return true;
    }
    const curCd = mech.skillCooldowns[s] || 0;
    if (curCd <= CONTROL_TUNING.phaseBuffer) {
      mech.skillBuffers[s] = CONTROL_TUNING.phaseBuffer;
      if (mech.skillBufferAims) {
        mech.skillBufferAims[s] = Number.isFinite(aimAngle) ? aimAngle : null;
      }
    } else {
      mech.skillDeniedTimers[s] = 0.25;
    }
    this.uiDirty = true;
    return false;
  }

  activateSkill(mech, slot = 2, aimAngle = null) {
    return activateHeroSkill(this, mech, slot, aimAngle);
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
    if (this.awaitingPilot) {
      const pilot = this.getLocalMech();
      if (isAssisted(this, pilot) && !pilot.moveThrottle && !pilot.input.attackHeld) return;
      this.awaitingPilot = false;
    }
    this.elapsed += dt;
    this.stepVFX(dt);
    if (this.state !== 'playing') return;
    this.stepSeconds = dt;
    this.simTime += dt;

    for (const po of this.portals) {
      if (po.cd > 0) po.cd = Math.max(0, po.cd - dt);
    }

    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer === 0 && this.comboCount > 0) {
        this.comboCount = 0;
        const local = this.getLocalMech();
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

    stepBeastSkills(this, dt);
    if (this.state !== 'playing') return;
    stepGroundSkills(this, dt);
    if (this.state !== 'playing') return;
    stepBlazeZones(this, dt);
    if (this.state !== 'playing') return;

    stepBarrageArrows(this, dt);
    if (this.state !== 'playing') return;
    stepSniperBeams(this, dt);
    if (this.state !== 'playing') return;

    stepDecoys(this, dt);
    if (this.state !== 'playing') return;

    this._stepPendingSpawns(dt);

    this._steerTick += 1;
    const baseSpeed = this.getBaseSpeedPx();
    const snapshot = [...this.mechs];
    // Reverse the *step*, never the roster or a network index. No seat
    // should always act first when a shot and a push coincide.
    if (this.duelMode) {
      if (this._reverseDuelStep) snapshot.reverse();
      this._reverseDuelStep = !this._reverseDuelStep;
    }

    for (let sIdx = 0; sIdx < snapshot.length; sIdx++) {
      const mech = snapshot[sIdx];
      if (!this.mechs.includes(mech) || this.state !== 'playing') continue;

      if (mech.dead) {
        mech.respawnTimer = Math.max(0, (mech.respawnTimer || 0) - dt);
        if (mech.respawnTimer === 0) {
          respawnHumanMech(this, mech);
          this.leaderboardDirty = true;
        }
        continue;
      }

      const frostFx = getFrostEffect(this, mech);
      const blueBuffMult = (mech.blueBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG.wingCdRateMult) : 1;
      const maxCdRate = MOBA_BUFF_CONFIG?.maxCdRate || 2.4;
      // Dancing speeds up the bird's two small skills. Its ultimate
      // cannot accelerate itself, even during a kill extension.
      const pace = (frostFx.frosted ? Math.max(.35, 1 - (frostFx.cdSlow || .35)) : 1) * blueBuffMult;
      const ultRate = Math.min(maxCdRate, pace);
      const cdRate = mech.frenzyTimer > 0 ? Math.min(maxCdRate, pace * SKILL_CONFIG.frenzyCdRate) : ultRate;

      let botPlan = null;
      if (mech.kind === 'bot') {
        mech.skillCooldowns[0] = Math.max(0, (mech.skillCooldowns[0] || 0) - dt * cdRate);
        mech.skillCooldowns[1] = Math.max(0, (mech.skillCooldowns[1] || 0) - dt * cdRate);
        mech.recoverCd = Math.max(0, (mech.recoverCd || 0) - dt);
        botPlan = this.ai.decideForMech(this, mech, {
          recomputeSteer: ((this._steerTick + sIdx) & 1) === 0,
        });
        if (orders) orders.direct(mech, botPlan);
        if (stepBotUltWindup(mech, dt, ultRate, Boolean(botPlan.phase))) {
          mech.skillCooldowns[2] = 0;
          mech.abilityCooldown = 0;
          activateHeroSkill(this, mech, 2, botPlan?.ultAim ?? null);
          if (this.state !== 'playing') return;
        }
      } else {
        for (let slot = 0; slot < 3; slot++) {
          const prev = mech.skillCooldowns[slot] || 0;
          mech.skillCooldowns[slot] = Math.max(0, prev - dt * (slot === 2 ? ultRate : cdRate));
          if (prev > 0 && mech.skillCooldowns[slot] === 0) {
            mech.skillReadyTimers[slot] = 1.1;
            if (mech.id === this.localMechId) {
              this.pushSound('skillReady');
            }
            if (slot === 2 && mech.kind === 'remote') {
              this.pushNetFx('phaseReady', mech.playerId, mech.x, mech.y);
            }
          }
          mech.skillReadyTimers[slot] = Math.max(0, (mech.skillReadyTimers[slot] || 0) - dt);
          mech.skillDeniedTimers[slot] = Math.max(0, (mech.skillDeniedTimers[slot] || 0) - dt);
        }
        const prevRec = mech.recoverCd || 0;
        mech.recoverCd = Math.max(0, prevRec - dt);
        if (prevRec > 0 && mech.recoverCd === 0) {
          mech.recoverReadyTimer = 1.1;
        }
        mech.recoverReadyTimer = Math.max(0, (mech.recoverReadyTimer || 0) - dt);
        mech.recoverDeniedTimer = Math.max(0, (mech.recoverDeniedTimer || 0) - dt);
      }

      const nextAttack = attackCountdown(mech.attackCd, dt);
      mech.attackCd = Math.max(0, nextAttack);
      if (mech.attackAnimTimer > 0) mech.attackAnimTimer = Math.max(0, mech.attackAnimTimer - dt);

      stepMechSkillTimers(this, mech, dt);
      if (mech.dead || !this.mechs.includes(mech) || this.state !== 'playing') continue;

      advancePulseKnockback(mech, dt, this.mechs, this.structures, this);

      let desiredAngle = mech.kind === 'remote' ? (mech.input?.angle ?? mech.angle) : mech.targetAngle;
      let moveThrottle = 0;

      if (mech.kind === 'local' && this.aiEnabled) {
        const plan = this.ai.decideForMech(this, mech, { recomputeSteer: true });
        if (orders) orders.direct(mech, plan);
        moveThrottle = mech.moveThrottle = plan.throttle ?? 1;
        this.aiPlan = plan;
        if (Number.isFinite(plan.angle)) {
          mech.targetAngle = plan.angle;
          desiredAngle = plan.angle;
        }
        if (plan.skill1 && mech.skillCooldowns[0] <= 0) activateHeroSkill(this, mech, 0, plan.skillAim1 ?? null);
        if (plan.skill2 && mech.skillCooldowns[1] <= 0) activateHeroSkill(this, mech, 1, plan.skillAim2 ?? null);
        if (plan.phase && mech.skillCooldowns[2] <= 0) activateHeroSkill(this, mech, 2, plan.ultAim ?? null);
        if (plan.attack && (mech.attackCd || 0) <= 0) performBasicAttack(this, mech, plan.attackAim ?? null);
        const hpRatio = mech.maxHp > 0 ? mech.hp / mech.maxHp : 1;
        const recThreshold = this.aiStance === 'defensive' ? 0.62 : this.aiStance === 'aggressive' ? 0.48 : 0.55;
        const inCombat = (mech.combatDelay || 0) > 0;
        const shouldRecover = (inCombat && hpRatio <= recThreshold) || hpRatio <= 0.35 || ((mech.voltStunTimer || 0) > 0.25 && hpRatio <= 0.72);
        if ((mech.recoverCd || 0) <= 0 && shouldRecover) {
          activateRecover(this, mech);
        }
      } else if (mech.kind === 'bot') {
        moveThrottle = botPlan?.throttle ?? 1;
        if (botPlan) {
          if (botPlan.portal != null && this.requestPortal(mech, botPlan.portal)) continue;
          if (Number.isFinite(botPlan.angle)) {
            mech.targetAngle = botPlan.angle;
            desiredAngle = botPlan.angle;
          }
          if (botPlan.skill1 && mech.skillCooldowns[0] <= 0) activateHeroSkill(this, mech, 0, botPlan.skillAim1 ?? null);
          if (botPlan.skill2 && mech.skillCooldowns[1] <= 0) activateHeroSkill(this, mech, 1, botPlan.skillAim2 ?? null);
          if (botPlan.attack && (mech.attackCd || 0) <= 0) performBasicAttack(this, mech, botPlan.attackAim ?? null);
          const hpRatio = mech.maxHp > 0 ? mech.hp / mech.maxHp : 1;
          const inCombat = (mech.combatDelay || 0) > 0;
          if ((mech.recoverCd || 0) <= 0 && ((inCombat && hpRatio <= 0.50) || hpRatio <= 0.32 || ((mech.voltStunTimer || 0) > 0.25 && hpRatio <= 0.68))) {
            activateRecover(this, mech);
          }
        }
      } else if (mech.kind === 'remote') {
        moveThrottle = Number.isFinite(mech.input?.moveThrottle) ? mech.input.moveThrottle : 0;
        const inp = mech.input || {};
        playQueuedSkills(this, mech, inp);
        if (inp.recQueued) {
          inp.recQueued = false;
          if ((mech.recoverCd || 0) <= 0) activateRecover(this, mech);
        }
        if ((inp.attackHeld || inp.attackQueued) && (mech.attackCd || 0) <= 0) {
          inp.attackQueued = false;
          performBasicAttack(this, mech, inp.attackAimAngle ?? null);
          if (!inp.attackHeld) inp.attackAimAngle = null;
        }
      } else {
        moveThrottle = Number.isFinite(mech.moveThrottle) ? mech.moveThrottle : 0;
        for (let slot = 0; slot < 3; slot++) {
          if (mech.skillBuffers[slot] > 0 && mech.skillCooldowns[slot] <= 0) {
            const bufAim = mech.skillBufferAims?.[slot] ?? null;
            activateHeroSkill(this, mech, slot, bufAim);
          }
          mech.skillBuffers[slot] = Math.max(0, (mech.skillBuffers[slot] || 0) - dt);
          if (mech.skillBuffers[slot] === 0 && mech.skillBufferAims) {
            mech.skillBufferAims[slot] = null;
          }
        }
        if (this.soloAssist && !this.duelMode) {
          const guidance = assistPilot(this, mech, dt);
          if (guidance) {
            desiredAngle = guidance.angle;
            moveThrottle = guidance.throttle;
          }
        }
        if (((mech.input?.attackHeld && !mech.following) || mech.input?.attackQueued) && (mech.attackCd || 0) <= 0) {
          const aaAim = mech.input?.attackAimAngle ?? null;
          if (mech.input) mech.input.attackQueued = false;
          performBasicAttack(this, mech, aaAim);
          if (!mech.input.attackHeld) mech.input.attackAimAngle = null;
        }
      }

      if (mech.dead || !this.mechs.includes(mech) || this.state !== 'playing') continue;

      if (nextAttack < 0 && mech.attackCd > 0) mech.attackCd = Math.max(0, mech.attackCd + nextAttack);
      const fromX = mech.x, fromY = mech.y;
      const dashed = stepUnitDash(this, mech, dt);
      if (dashed) {
        if (mech.dashTimer === 0 && mech.landing) finishLanding(this, mech);
        if (this.state !== 'playing') return;
      } else {
        stepMechTurnAndMove(mech, dt, baseSpeed, frostFx, desiredAngle, moveThrottle, this.structures, this);
      }
      if (mech.kind !== 'bot') checkGraze(this, mech, dt, dashed ? null : fromX, fromY);
      resolveMechCollision(this, mech);
      if (this.state !== 'playing') return;
    }

    stepStructuresAndNeutrals(this, dt);
    if (this.state !== 'playing') return;

    this._aiPruneAcc += dt;
    if (this._aiPruneAcc >= 5.0) {
      this._aiPruneAcc = 0;
      this.ai.prune(new Set(this.mechs.map((s) => s.id)));
    }

    this.updateCamera(dt);
    this.uiDirty = true;
  }

  getLeaderboardEntries() {
    return buildLeaderboardEntries(this);
  }
}
