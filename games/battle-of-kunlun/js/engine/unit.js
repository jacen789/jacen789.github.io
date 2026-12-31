import { newDamageRecord } from '../core/death-recap.js';
import { terrainStride } from '../core/water-surface.js';
import {
  CONTROL_TUNING,
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  ENEMY_ABILITY_TIMING,
  HEAD_R,
  HERO_ROSTER,
  MECH_BASE_SPEED,
  MOBA_BUFF_CONFIG,
  SKILL_CONFIG,
  SKILL_TIMER_KEYS,
  SKILL_TYPES,
  TURN_RATE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { getMechLength, getMechTier, skillCooldown } from '../core/roster.js';
import { slideStride } from '../core/footing.js';
import { isOnWater, resolveObstacleCollision, resolveStructureCollision } from '../core/valley.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import {
  TrailRing,
  advancePulseKnockback,
  queuePulseKnockback,
  resetMechTrail,
  stepUnitDash,
  syncBodyToTrail,
  triggerUnitDash,
} from './unit-motion.js';

export {
  TrailRing,
  advancePulseKnockback,
  getMechLength,
  getMechTier,
  isMechIntangible,
  queuePulseKnockback,
  resetMechTrail,
  resolveObstacleCollision,
  resolveStructureCollision,
  stepUnitDash,
  syncBodyToTrail,
  triggerUnitDash,
};

// A fresh life or an input epoch after a pause may inherit ongoing
// effects, but never a pending cast or the direction of a previous tap.
export function clearQueuedActions(unit) {
  if (!unit?.input) return;
  const input = unit.input;
  input.moveThrottle = 0;
  input.attackHeld = input.attackQueued = input.recQueued = false;
  input.s1Queued = input.s2Queued = input.fQueued = false;
  input.attackAimAngle = input.s1AimAngle = input.s2AimAngle = input.fAimAngle = null;
  unit.skillBuffers?.fill(0);
  unit.skillBufferAims?.fill(null);
  unit.skillBufferDistances?.fill(null);
  input.s1Distance = input.s2Distance = input.fDistance = null;
}

export function clearGuidance(unit) {
  if (!unit) return;
  unit.returningToSpring = false;
  unit.breakAwayUntil = 0;
  unit.coverUntil = 0;
  unit.slowUntil = 0;
  unit.burstPoint = null;
  unit.following = false;
  unit.autoFollow = false;
  unit.assistHold = 0;
  unit.huntTarget = null;
}

export function clearMechSkillTimers(mech) {
  if (!mech) return;
  for (const key of SKILL_TIMER_KEYS) {
    mech[key] = 0;
  }
  mech.recallTimer = 0;
  mech.returningToSpring = false;
  mech.breakAwayUntil = 0;
  mech.voltStunTimer = 0;
  mech._ghostUltTimer = 0;
  mech.ghostContactId = null;
  mech.coilRest = 0;
  mech.graceExtended = false;
  mech.graceSource = null;
  mech.graceHp = 0;
  mech.graceHaste = 0;
  mech.spellbladeTimer = 0;
}

export function createMech({
  id,
  kind = 'bot',
  playerId = -1,
  name = '',
  team = 0,
  heroIdx = DEFAULT_HERO_IDX,
  coreMod = 0,
  x = WORLD_W * 0.5,
  y = WORLD_H * 0.5,
  angle = 0,
  length = 5,
  kills = 0,
  deaths = 0,
  botCooldownSeed = 0,
} = {}) {
  const len = HERO_ROSTER.length;
  const normHeroIdx = Number.isInteger(heroIdx) ? ((heroIdx % len) + len) % len : DEFAULT_HERO_IDX;
  const hero = HERO_ROSTER[normHeroIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
  const modLen = CORE_MODULES.length || 3;
  const normCoreMod = Number.isInteger(coreMod) ? ((coreMod % modLen) + modLen) % modLen : 0;
  const powerLen = Math.max(5, Math.round(length || 5));
  const body = [];
  const trail = new TrailRing(64);
  trail.pushHead(x, y);

  const isBot = kind === 'bot';
  const initUltCd = isBot ? (3 + (normHeroIdx % 5) * 0.6 + botCooldownSeed) : 0;
  const initQCd = isBot ? (2.2 + (normHeroIdx % 4) * 0.6) : 0;
  const initECd = isBot ? (3.6 + (normHeroIdx % 4) * 0.7) : 0;

  const mech = {
    id,
    kind, // 'local' | 'remote' | 'bot'
    playerId: isBot ? -1 : playerId,
    name: name || hero.name,
    team: team === 1 ? 1 : 0,
    heroIdx: normHeroIdx,
    coreMod: normCoreMod,
    ownSkill: hero.skill,
    role: hero.role,
    // Opponents share a physical lane. Only its name changes on rotation.
    lane: hero.role === 'warrior' ? 'top' : ['marksman', 'support'].includes(hero.role) ? 'bottom' : 'mid',
    openingCamp: hero.role === 'assassin' ? 'red_buff' : null,
    skin: hero,

    x,
    y,
    angle,
    targetAngle: angle,
    dirX: Math.cos(angle),
    dirY: Math.sin(angle),
    powerLen,
    xpRemainder: 0,
    body,
    trail,

    hp: 170,
    maxHp: 170,
    combatDelay: 0,
    recallTimer: 0,
    returningToSpring: false,
    breakAwayUntil: 0,
    hitFlashTimer: 0,
    recentDamageTimer: 0,
    recentHits: 0,
    focusDamage: 0,
    shieldCharges: 0,
    voltStunTimer: 0,

    attackCd: 0,
    attackCombo: 0,
    attackAnimTimer: 0,
    basicAfterCast: false,
    attackAimAngle: angle,

    recoverCd: isBot ? (4 + (normHeroIdx % 4) * 1.2) : 0,
    recoverReadyTimer: 0,
    recoverDeniedTimer: 0,

    skillCooldowns: [initQCd, initECd, initUltCd],
    skillBuffers: [0, 0, 0],
    skillBufferAims: [null, null, null],
    skillBufferDistances: [null, null, null],
    skillReadyTimers: [0, 0, 0],
    skillDeniedTimers: [0, 0, 0],
    abilityWindup: 0,
    castAnimTimer: 0,
    castDuration: 0,
    castAimAngle: null,
    salvo: null,
    spellbladeTimer: 0,
    lastHeroDmgTime: -999,
    lastHeroDmgVictimTeam: -1,
    lastHeroDmgX: 0,
    lastHeroDmgY: 0,
    deathKillerName: '',
    deathReason: '',
    dmgRec: newDamageRecord(),
    deathBreakdown: null,
    dead: false,
    respawnTimer: 0,
    respawnMaxTimer: 0,

    dashVx: 0,
    dashVy: 0,
    dashTimer: 0,
    landing: null,
    dashMaxTimer: 0,
    overfly: false,
    dashWallPass: false,

    barrageCd: 0,
    sniperCd: 0,
    blazeDropCd: 0,
    pulseCd: 0,
    ghostSiphonCd: 0,
    _ghostSiphonRefunds: 0,
    greedPulseCd: 0,
    frenzyZapCd: 0,

    pulsePushX: 0,
    pulsePushY: 0,
    pulsePushTime: 0,
    waterThreshold: null,
    waterPushes: 0,
    pushSourceId: null,

    grazeCooldowns: new Map(),

    moveThrottle: isBot ? 1 : 0,
    lastSpeed: isBot ? MECH_BASE_SPEED : 0,
    strideAngle: null,
    aiAuto: false,

    kills,
    deaths,
    assists: 0,
    damageDealt: 0,
    healingDone: 0,
    streak: 0,
    maxStreak: 0,
    maxLen: powerLen,
    growthTier: 0,

    input: {
      angle,
      moveThrottle: 0,
      s1Queued: false,
      s2Queued: false,
      fQueued: false,
      recQueued: false,
      attackHeld: false,
      attackQueued: false,
      attackAimAngle: null,
    },
  };

  clearMechSkillTimers(mech);
  return mech;
}

export function computeMechSpeed(mech, baseSpeed, frostFx = { frosted: false, slowMult: 1 }, world = null) {
  const tier = getMechTier(mech);
  const isGhost = (mech.ghostTimer || 0) > 0;
  const stride = mech.redBuffTimer > 0 ? MOBA_BUFF_CONFIG.strideSpeedMult : 1;
  const ghostMult = isGhost ? (tier.ghostSpeedMult || SKILL_CONFIG.ghostSpeedMult) : 1;
  const frenzyMult = (mech.frenzyTimer || 0) > 0 ? tier.frenzyMult : 1;
  // Shared with guest prediction. Running water and haste give the same
  // stride, so stepping out of a pool never multiplies two speed bonuses.
  const hasted = mech.hasteTimer > 0 || (mech.ownSkill === 'flood' && isOnWater(world, mech));
  const hasteMult = hasted ? (SKILL_CONFIG.hasteSpeedMult || 1.25) : 1;
  const tyrantMult = (mech.tyrantBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.tyrantSpeedMult || 1.12) : 1;
  const modMult = CORE_MODULES[mech.coreMod]?.speedMult || 1;
  let envMult =
    (mech.pulsePushTime || 0) > 0
      ? 0.45
      : !isGhost && (mech.voltStunTimer || 0) > 0
        ? 0.68
        : 1.0;
  if (frostFx?.frosted) {
    envMult = Math.min(envMult, frostFx.slowMult);
  }
  return baseSpeed * modMult * stride * ghostMult * frenzyMult * hasteMult * tyrantMult * envMult;
}

export function computeTurnRate(mech, baseSpeed, speed, frostFx = { frosted: false }) {
  const tier = getMechTier(mech);
  const isBot = mech.kind === 'bot';
  const frenzyTurn = (mech.frenzyTimer || 0) > 0 ? (tier.frenzyTurnMult || SKILL_CONFIG.frenzyTurnMult) : 1;
  const frostTurn = frostFx?.frosted ? (isBot ? SKILL_CONFIG.frostAiTurn : SKILL_CONFIG.frostHumanTurn) : 1;
  if (isBot) {
    const pushSlow = (mech.pulsePushTime || 0) > 0 ? 0.4 : 1;
    return TURN_RATE * pushSlow * frenzyTurn * frostTurn;
  }
  const speedGain = baseSpeed > 0 ? speed / baseSpeed : 1;
  return TURN_RATE * CONTROL_TUNING.playerTurnGain * speedGain * frenzyTurn * frostTurn;
}

// A held direction straight into our own grain tree should slide off.
// Spend at most the untravelled part of this step, before body collision.
// Dashes, hostile structures and involuntary movement never use this rule.
function skirtHome(mech, x, y, structures, world, budget) {
  const home = structures.find(s => s.kind === 'base' && s.team === mech.team && !s.destroyed);
  if (!home) return;
  const radius = home.r + HEAD_R, dx = mech.x - home.x, dy = mech.y - home.y;
  if (Math.abs(Math.hypot(dx, dy) - radius) > .01) return;
  const used = Math.hypot(mech.x - x, mech.y - y);
  if (used >= budget * .85 && used <= budget) return;
  // Travel to the rim first. The remaining arc has a chord no longer
  // than the available stride, even on a nearly tangential approach.
  const ox = x - home.x, oy = y - home.y;
  const from = Math.hypot(ox, oy);
  if (from < radius - .01) return;
  const sign = ox * mech.dirY - oy * mech.dirX;
  const arc = Math.max(0, budget - Math.abs(from - radius)) * (used > budget ? 1 : .85);
  const turn = arc / radius * (sign > .001 ? 1 : -1);
  const c = Math.cos(turn) * radius / from, s = Math.sin(turn) * radius / from;
  const point = { x: home.x + ox * c - oy * s, y: home.y + oy * c + ox * s };
  if (resolveObstacleCollision(point, world?.obstacles)) return;
  mech.x = point.x;
  mech.y = point.y;
}

export function stepMechTurnAndMove(mech, dt, baseSpeed, frostFx, desiredAngle, moveThrottle = 1, structures = null, world = null) {
  const throttle = Number.isFinite(moveThrottle) ? clamp(moveThrottle, 0, 1) : 1;
  const maxSpeed = computeMechSpeed(mech, baseSpeed, frostFx, world);
  const isCompactHuman = mech.kind !== 'bot' && (!mech.body || mech.body.length === 0);
  const turnRate =
    computeTurnRate(mech, baseSpeed, maxSpeed, frostFx) *
    (isCompactHuman ? (CONTROL_TUNING.humanTurnBoost || 1.8) : 1);
  const target = Number.isFinite(desiredAngle) ? desiredAngle : mech.angle;
  const diff = normalizeAngle(target - mech.angle);
  const maxTurn = turnRate * dt;
  // At rest both half-turns are equally short. Opposite atan2 bearings
  // can differ by a few ulps across engines even on the same ground point.
  const turn = throttle <= .001 && Math.abs(Math.abs(diff) - Math.PI) < 1e-12 ? -1 : Math.sign(diff);
  mech.angle = Math.abs(diff) <= maxTurn ? target : normalizeAngle(mech.angle + turn * maxTurn);

  if (throttle <= 0.001) {
    mech.dirX = Math.cos(mech.angle);
    mech.dirY = Math.sin(mech.angle);
    mech.lastSpeed = 0;
    mech.strideAngle = null;
    return 0;
  }

  const x = mech.x, y = mech.y;
  const speed = maxSpeed * throttle * terrainStride(world, mech, isCompactHuman ? target : mech.angle);
  const minB = HEAD_R + 6;
  if (isCompactHuman) {
    const moveDirX = Math.cos(target);
    const moveDirY = Math.sin(target);
    mech.dirX = moveDirX;
    mech.dirY = moveDirY;
    mech.x = clamp(mech.x + moveDirX * speed * dt, minB, WORLD_W - minB);
    mech.y = clamp(mech.y + moveDirY * speed * dt, minB, WORLD_H - minB);
  } else {
    mech.dirX = Math.cos(mech.angle);
    mech.dirY = Math.sin(mech.angle);
    mech.x = clamp(mech.x + mech.dirX * speed * dt, minB, WORLD_W - minB);
    mech.y = clamp(mech.y + mech.dirY * speed * dt, minB, WORLD_H - minB);
  }
  resolveObstacleCollision(mech, world?.obstacles);
  if (structures && resolveStructureCollision(mech, structures) && isCompactHuman) {
    skirtHome(mech, x, y, structures, world, speed * dt);
  }
  if (world) slideStride(world, mech, x, y);

  if (mech.body && mech.body.length > 0) {
    if (!mech.trail || mech.trail.length === 0) {
      if (!mech.trail) mech.trail = new TrailRing(256);
      if (typeof mech.trail.pushHead === 'function') mech.trail.pushHead(mech.x, mech.y);
      else mech.trail.unshift({ x: mech.x, y: mech.y });
    } else {
      const isRing = typeof mech.trail.getX === 'function';
      const tx0 = isRing ? mech.trail.getX(0) : mech.trail[0].x;
      const ty0 = isRing ? mech.trail.getY(0) : mech.trail[0].y;
      const tdx = mech.x - tx0;
      const tdy = mech.y - ty0;
      if (tdx * tdx + tdy * tdy >= 4.84) {
        if (isRing) mech.trail.pushHead(mech.x, mech.y);
        else mech.trail.unshift({ x: mech.x, y: mech.y });
      }
    }
    syncBodyToTrail(mech.trail, mech.body);
  }
  mech.lastSpeed = world && dt > 0 ? Math.min(speed, Math.hypot(mech.x - x, mech.y - y) / dt) : speed;
  // A human changes course immediately. The steering angle eases over
  // several ticks and can point backwards, especially leaving a dash.
  mech.strideAngle = mech.lastSpeed > 8 ? Math.atan2(mech.y - y, mech.x - x) : null;
  return mech.lastSpeed;
}

export function stepBotUltWindup(mech, dt, cdRate = 1, allowStart = true) {
  if (!mech || !SKILL_TYPES[mech.ownSkill]) return false;
  if (!Array.isArray(mech.skillCooldowns)) {
    mech.skillCooldowns = [0, 0, mech.abilityCooldown ?? 0];
  }
  if ((mech.abilityWindup || 0) > 0) {
    mech.abilityWindup = Math.max(0, mech.abilityWindup - dt);
    if (mech.abilityWindup === 0) {
      const cd = skillCooldown(SKILL_TYPES[mech.ownSkill], mech);
      mech.skillCooldowns[2] = cd;
      mech.abilityCooldown = cd;
      return true;
    }
    return false;
  }
  const curCd = mech.skillCooldowns[2] ?? mech.abilityCooldown ?? 0;
  const nextCd = Math.max(0, curCd - dt * cdRate);
  mech.skillCooldowns[2] = nextCd;
  mech.abilityCooldown = nextCd;
  if (allowStart && nextCd === 0 && !((mech[`${mech.ownSkill}Timer`] || 0) > 0)) {
    mech.abilityWindup = ENEMY_ABILITY_TIMING.windup;
  }
  return false;
}
