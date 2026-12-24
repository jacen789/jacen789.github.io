import { getFountainSpawnPoint } from '../core/valley.js';
import { resetLane } from './minions.js';
import {
  AI_STANCES,
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_FOUNTAINS,
  ARENA_OBSTACLES,
  COMBAT_DEPTH_CONFIG,
  CONTROL_TUNING,
  DEFAULT_CAMERA_MODE,
  DEFAULT_HERO_IDX,
  ENERGY_ORB_CONFIG,
  HERO_ROSTER,
  MAX_ARENA_MECHS,
  MECHA_PICKUP_TYPES,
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
  getMechLength,
  stepBotUltWindup,
  stepMechTurnAndMove,
  stepUnitDash,
} from './unit.js';
import {
  checkGraze,
  growMech,
  healMech,
  resolveMechCollision,
  respawnHumanMech,
  syncMechMaxHp,
} from './combat.js';
import { stepBarrageArrows, stepSniperBeams } from './projectiles.js';
import { finishLanding } from './skill-executors.js';
import { performBasicAttack } from './basic-attack.js';
import { assistPilot, deployAtTowers, offerCover, recordAssistHit } from './solo-assist.js';
import { isAssisted } from '../core/battle-guide.js';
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
  getFrostEffect,
  stepMechSkillTimers,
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
    this.localMechId = 'player_0';

    this.mechs = [];
    this.pendingSpawns = [];
    this.boostRings = [];
    this.portals = [];
    this.bushes = ARENA_BUSHES;
    this.obstacles = ARENA_OBSTACLES;
    this.bases = ARENA_BASES;
    this.fountains = ARENA_FOUNTAINS;
    resetLane(this);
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
    return computeMechSpeed(mech, this.getBaseSpeedPx(), frostFx);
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
    mech.input.attackHeld = Boolean(held);
    mech.autoFollow = false;
    if (held || !mech.input.attackQueued) {
      mech.input.attackAimAngle = held && Number.isFinite(aimAngle) ? aimAngle : null;
    }
    if (!held) {
      mech.assistHold = 0;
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
    this.elapsed = 0;
    this.teamKills = [0, 0];
    this.winnerTeam = null;
    this.gameoverReason = '';
    this.gameoverVictory = false;
    this.nextBotId = 1;
    this.mechs = [];
    this._localMechCache = null;
    this.pendingSpawns = [];
    this.boostRings = [];
    this.portals = [];
    this.bushes = ARENA_BUSHES;
    this.obstacles = ARENA_OBSTACLES;
    this.bases = ARENA_BASES;
    this.fountains = ARENA_FOUNTAINS;
    resetLane(this);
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

  startSolo({ heroIdx = this.preferredHeroIdx, team = this.preferredTeam, coreMod = this.preferredCoreMod, aiEnabled = false, assist = false, waitForInput = false, name = this.localPlayerName, winKills = WIN_KILLS } = {}) {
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

    for (let i = 0; i < 2; i++) this.spawnBoostRing(true);
    for (let i = 0; i < (ENERGY_ORB_CONFIG.maxAmbient || 6); i++) this.spawnAmbientEnergyOrb(true);
    this.spawnPortals();
    this.syncArenaRoster();
    if (assist && !aiEnabled) deployAtTowers(this);
    this.snapCameraToLocal();
    this.state = 'playing';
    this.uiDirty = true;
    this.leaderboardDirty = true;
    return local;
  }

  startMultiplayer({ players = [], localPlayerId = 0, speedIndex = 2, winKills = WIN_KILLS } = {}) {
    this.awaitingPilot = false;
    this.duelMode = true;
    this.soloAssist = false;
    this.usedSoloAssist = false;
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
        const spawn = getFountainSpawnPoint(team, idx);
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

  simulate(dt, orders = null) {
    if (this.awaitingPilot) {
      const pilot = this.getLocalMech();
      if (isAssisted(this, pilot) && !pilot.moveThrottle && !pilot.input.attackHeld) return;
      this.awaitingPilot = false;
    }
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
    } else if (this.mechs.length >= 2 && this.simTime >= 30) {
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
      const coolantMult = (mech.coolantTimer || 0) > 0 ? (MECHA_PICKUP_TYPES.coolant.cdRateMult || 1.4) : 1;
      const blueBuffMult = (mech.blueBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.blueCdRateMult || 1.35) : 1;
      const maxCdRate = MOBA_BUFF_CONFIG?.maxCdRate || 2.4;
      const cdRate = Math.min(
        maxCdRate,
        (frostFx.frosted ? Math.max(0.35, 1 - (frostFx.cdSlow || 0.35)) : 1) *
          ((mech.frenzyTimer || 0) > 0 ? (SKILL_CONFIG.frenzyCdRate || 1.6) : 1) *
          coolantMult *
          blueBuffMult *
          (mech.kind === 'bot' && (mech.greedTimer || 0) > 0 ? SKILL_CONFIG.greedAiCdRate : 1)
      );

      let botPlan = null;
      if (mech.kind === 'bot') {
        mech.skillCooldowns[0] = Math.max(0, (mech.skillCooldowns[0] || 0) - dt * cdRate);
        mech.skillCooldowns[1] = Math.max(0, (mech.skillCooldowns[1] || 0) - dt * cdRate);
        mech.recoverCd = Math.max(0, (mech.recoverCd || 0) - dt * coolantMult);
        botPlan = this.ai.decideForMech(this, mech, {
          recomputeSteer: ((this._steerTick + sIdx) & 1) === 0,
        });
        if (orders) orders.direct(mech, botPlan);
        if (stepBotUltWindup(mech, dt, cdRate, Boolean(botPlan.phase))) {
          mech.skillCooldowns[2] = 0;
          mech.abilityCooldown = 0;
          activateHeroSkill(this, mech, 2, botPlan?.ultAim ?? null);
          if (this.state !== 'playing') return;
        }
      } else {
        for (let slot = 0; slot < 3; slot++) {
          const prev = mech.skillCooldowns[slot] || 0;
          mech.skillCooldowns[slot] = Math.max(0, prev - dt * cdRate);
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
        mech.recoverCd = Math.max(0, prevRec - dt * coolantMult);
        if (prevRec > 0 && mech.recoverCd === 0) {
          mech.recoverReadyTimer = 1.1;
        }
        mech.recoverReadyTimer = Math.max(0, (mech.recoverReadyTimer || 0) - dt);
        mech.recoverDeniedTimer = Math.max(0, (mech.recoverDeniedTimer || 0) - dt);
      }

      if (mech.attackCd > 0) mech.attackCd = Math.max(0, mech.attackCd - dt);
      if (mech.attackAnimTimer > 0) mech.attackAnimTimer = Math.max(0, mech.attackAnimTimer - dt);

      stepMechSkillTimers(this, mech, dt);
      if (mech.dead || !this.mechs.includes(mech) || this.state !== 'playing') continue;

      advancePulseKnockback(mech, dt, this.mechs, this.structures);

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
        if (inp.s1Queued && mech.skillCooldowns[0] <= 0) {
          inp.s1Queued = false;
          const ang = inp.s1AimAngle ?? null;
          activateHeroSkill(this, mech, 0, ang);
          inp.s1AimAngle = null;
        } else if (inp.s1Queued && mech.skillCooldowns[0] > CONTROL_TUNING.phaseBuffer) {
          inp.s1Queued = false;
          inp.s1AimAngle = null;
        }
        if (inp.s2Queued && mech.skillCooldowns[1] <= 0) {
          inp.s2Queued = false;
          const ang = inp.s2AimAngle ?? null;
          activateHeroSkill(this, mech, 1, ang);
          inp.s2AimAngle = null;
        } else if (inp.s2Queued && mech.skillCooldowns[1] > CONTROL_TUNING.phaseBuffer) {
          inp.s2Queued = false;
          inp.s2AimAngle = null;
        }
        if (inp.fQueued && mech.skillCooldowns[2] <= 0) {
          inp.fQueued = false;
          const ang = inp.fAimAngle ?? null;
          activateHeroSkill(this, mech, 2, ang);
          inp.fAimAngle = null;
        } else if (inp.fQueued && mech.skillCooldowns[2] > CONTROL_TUNING.phaseBuffer) {
          inp.fQueued = false;
          inp.fAimAngle = null;
        }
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

      if (stepUnitDash(this, mech, dt)) {
        if (mech.dashTimer === 0 && mech.landing) finishLanding(this, mech);
        if (this.state !== 'playing') return;
      } else {
        stepMechTurnAndMove(mech, dt, baseSpeed, frostFx, desiredAngle, moveThrottle, this.structures);
      }
      collectWorldPickups(this, mech);
      if (mech.kind !== 'bot') checkGraze(this, mech, dt);
      resolveMechCollision(this, mech);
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
      for (const sn of this.mechs) {
        if (sn && !sn.dead) {
          totalLen += getMechLength(sn);
          aliveCount++;
        }
      }
      const avgLen = aliveCount > 0 ? totalLen / aliveCount : 0;
      const lagThresh = COMBAT_DEPTH_CONFIG.comebackLagThreshold || 16;
      for (const sn of this.mechs) {
        if (sn && !sn.dead) {
          const gain = getMechLength(sn) < avgLen - lagThresh ? 2 : 1;
          growMech(this, sn, gain, 2);
        }
      }
    }

    this._aiPruneAcc += dt;
    if (this._aiPruneAcc >= 5.0) {
      this._aiPruneAcc = 0;
      this.ai.prune(new Set(this.mechs.map((s) => s.id)));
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
    return buildLeaderboardEntries(this);
  }
}
