import {
  CONTROL_TUNING,
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  ENEMY_ABILITY_TIMING,
  HEAD_R,
  HERO_ROSTER,
  MOBA_BUFF_CONFIG,
  SEG_SPACING,
  SKILL_CONFIG,
  SKILL_TIMER_KEYS,
  SKILL_TYPES,
  MECH_BASE_SPEED,
  TURN_RATE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { getMechLength, getMechTier, skillCooldown } from '../core/roster.js';
import { settleFooting, slideStride } from '../core/footing.js';
import { dashEnd, holdsGround, isOnWater, predictKnockback, resolveObstacleCollision, resolveStructureCollision, stopAtBody } from '../core/valley.js';
import { isMechIntangible } from '../core/skill-targeting.js';

export { isMechIntangible, getMechLength, getMechTier, resolveObstacleCollision, resolveStructureCollision };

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
}

export function clearGuidance(unit) {
  if (!unit) return;
  unit.coverUntil = 0;
  unit.slowUntil = 0;
  unit.burstPoint = null;
  unit.following = false;
  unit.autoFollow = false;
  unit.assistHold = 0;
  unit.huntTarget = null;
}

// Advance along the road and leave an opening for the first wave.
export function deployInLane(unit, anchor, advance, offset) {
  const sign = unit.team === 0 ? 1 : -1;
  const vertical = (anchor.lane === 'top' && unit.team === 0) || (anchor.lane === 'bottom' && unit.team === 1);
  const side = anchor.lane && anchor.lane !== 'mid';
  const dx = sign * (side ? Number(!vertical) : Math.SQRT1_2);
  const dy = -sign * (side ? Number(vertical) : Math.SQRT1_2);
  unit.x = anchor.x + advance * dx - offset * dy;
  unit.y = anchor.y + advance * dy + offset * dx;
  unit.angle = unit.targetAngle = Math.atan2(dy, dx);
  unit.dirX = dx;
  unit.dirY = dy;
  unit.trail.clear();
  unit.trail.pushHead(unit.x, unit.y);
}

export class TrailRing {
  constructor(cap = 256) {
    this.cap = cap;
    this.mask = cap - 1;
    this.xs = new Float32Array(cap);
    this.ys = new Float32Array(cap);
    this.head = 0;
    this.count = 0;
  }

  get length() {
    return this.count;
  }

  clear() {
    this.head = 0;
    this.count = 0;
  }

  getX(i) {
    return this.xs[(this.head - i + this.cap) & this.mask];
  }

  getY(i) {
    return this.ys[(this.head - i + this.cap) & this.mask];
  }

  pushHead(x, y) {
    if (this.count === 0) {
      this.head = 0;
      this.xs[0] = x;
      this.ys[0] = y;
      this.count = 1;
      return;
    }
    this.head = (this.head + 1) & this.mask;
    this.xs[this.head] = x;
    this.ys[this.head] = y;
    if (this.count < this.cap) this.count++;
  }

  unshift(pt) {
    if (pt) this.pushHead(pt.x, pt.y);
  }

  truncate(len) {
    if (len >= 0 && len < this.count) this.count = len;
  }

  shiftAll(dx, dy) {
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - i + this.cap) & this.mask;
      this.xs[idx] += dx;
      this.ys[idx] += dy;
    }
  }

  clampAll(minX, maxX, minY, maxY) {
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - i + this.cap) & this.mask;
      this.xs[idx] = clamp(this.xs[idx], minX, maxX);
      this.ys[idx] = clamp(this.ys[idx], minY, maxY);
    }
  }

  *[Symbol.iterator]() {
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - i + this.cap) & this.mask;
      yield { x: this.xs[idx], y: this.ys[idx] };
    }
  }

  map(fn) {
    const out = new TrailRing(this.cap);
    for (let i = this.count - 1; i >= 0; i--) {
      const idx = (this.head - i + this.cap) & this.mask;
      const pt = fn({ x: this.xs[idx], y: this.ys[idx] }, i);
      out.pushHead(pt.x, pt.y);
    }
    return out;
  }
}

export function resetMechTrail(headX, headY, angle, bodyLen) {
  const len = Math.max(0, bodyLen || 0);
  if (len === 0) {
    const trail = new TrailRing(64);
    trail.pushHead(headX, headY);
    return trail;
  }
  const totalDist = (len + 4) * SEG_SPACING;
  const step = 3;
  const count = Math.min(511, Math.ceil(totalDist / step));
  const backX = -Math.cos(angle);
  const backY = -Math.sin(angle);
  const cap = count >= 250 ? 512 : count >= 120 ? 256 : 128;
  const trail = new TrailRing(cap);
  for (let i = count; i >= 0; i--) {
    trail.pushHead(headX + backX * i * step, headY + backY * i * step);
  }
  return trail;
}

export function syncBodyToTrail(trail, body) {
  if (!trail || trail.length === 0 || !body) return;
  let trailIdx = 0;
  let accumDist = 0;

  if (typeof trail.getX === 'function') {
    const tLen = trail.count;
    if (trail.xs && trail.ys) {
      const xs = trail.xs;
      const ys = trail.ys;
      const head = trail.head;
      const mask = trail.mask;
      for (let segIdx = 0; segIdx < body.length; segIdx++) {
        const targetDist = (segIdx + 1) * SEG_SPACING;
        while (trailIdx < tLen - 1) {
          const i0 = (head - trailIdx) & mask;
          const i1 = (head - (trailIdx + 1)) & mask;
          const ax = xs[i0];
          const ay = ys[i0];
          const dx = xs[i1] - ax;
          const dy = ys[i1] - ay;
          const segLen = Math.sqrt(dx * dx + dy * dy);
          if (accumDist + segLen >= targetDist && segLen > 0.0001) {
            const t = (targetDist - accumDist) / segLen;
            body[segIdx].x = ax + dx * t;
            body[segIdx].y = ay + dy * t;
            break;
          }
          accumDist += segLen;
          trailIdx++;
        }
        if (trailIdx >= tLen - 1) {
          const lastIdx = (head - (tLen - 1)) & mask;
          body[segIdx].x = xs[lastIdx];
          body[segIdx].y = ys[lastIdx];
        }
      }

      const maxKeep = (body.length + 3) * SEG_SPACING;
      let keepDist = accumDist;
      for (let i = trailIdx; i < tLen - 1; i++) {
        const i0 = (head - i) & mask;
        const i1 = (head - (i + 1)) & mask;
        const tdx = xs[i1] - xs[i0];
        const tdy = ys[i1] - ys[i0];
        keepDist += Math.sqrt(tdx * tdx + tdy * tdy);
        if (keepDist > maxKeep && i + 2 < tLen) {
          trail.truncate(i + 2);
          break;
        }
      }
      return;
    }

    for (let segIdx = 0; segIdx < body.length; segIdx++) {
      const targetDist = (segIdx + 1) * SEG_SPACING;
      while (trailIdx < tLen - 1) {
        const ax = trail.getX(trailIdx);
        const ay = trail.getY(trailIdx);
        const dx = trail.getX(trailIdx + 1) - ax;
        const dy = trail.getY(trailIdx + 1) - ay;
        const segLen = Math.sqrt(dx * dx + dy * dy);
        if (accumDist + segLen >= targetDist && segLen > 0.0001) {
          const t = (targetDist - accumDist) / segLen;
          body[segIdx].x = ax + dx * t;
          body[segIdx].y = ay + dy * t;
          break;
        }
        accumDist += segLen;
        trailIdx++;
      }
      if (trailIdx >= tLen - 1) {
        body[segIdx].x = trail.getX(tLen - 1);
        body[segIdx].y = trail.getY(tLen - 1);
      }
    }

    const maxKeep = (body.length + 3) * SEG_SPACING;
    let keepDist = accumDist;
    for (let i = trailIdx; i < tLen - 1; i++) {
      const tdx = trail.getX(i + 1) - trail.getX(i);
      const tdy = trail.getY(i + 1) - trail.getY(i);
      keepDist += Math.sqrt(tdx * tdx + tdy * tdy);
      if (keepDist > maxKeep && i + 2 < tLen) {
        trail.truncate(i + 2);
        break;
      }
    }
    return;
  }

  for (let segIdx = 0; segIdx < body.length; segIdx++) {
    const targetDist = (segIdx + 1) * SEG_SPACING;
    while (trailIdx < trail.length - 1) {
      const a = trail[trailIdx];
      const b = trail[trailIdx + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const segLen = Math.sqrt(dx * dx + dy * dy);
      if (accumDist + segLen >= targetDist && segLen > 0.0001) {
        const t = (targetDist - accumDist) / segLen;
        body[segIdx].x = a.x + dx * t;
        body[segIdx].y = a.y + dy * t;
        break;
      }
      accumDist += segLen;
      trailIdx++;
    }
    if (trailIdx >= trail.length - 1) {
      const last = trail[trail.length - 1];
      body[segIdx].x = last.x;
      body[segIdx].y = last.y;
    }
  }

  const maxKeep = (body.length + 3) * SEG_SPACING;
  let keepDist = 0;
  for (let i = 0; i < trail.length - 1; i++) {
    const tdx = trail[i + 1].x - trail[i].x;
    const tdy = trail[i + 1].y - trail[i].y;
    keepDist += Math.sqrt(tdx * tdx + tdy * tdy);
    if (keepDist > maxKeep && i + 2 < trail.length) {
      trail.length = i + 2;
      break;
    }
  }
}

export function clearMechSkillTimers(mech) {
  if (!mech) return;
  for (const key of SKILL_TIMER_KEYS) {
    mech[key] = 0;
  }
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
    skin: hero,

    x,
    y,
    angle,
    targetAngle: angle,
    dirX: Math.cos(angle),
    dirY: Math.sin(angle),
    powerLen,
    body,
    trail,

    hp: 170,
    maxHp: 170,
    combatDelay: 0,
    hitFlashTimer: 0,
    recentDamageTimer: 0,
    recentHits: 0,
    focusDamage: 0,
    shieldCharges: 0,
    voltStunTimer: 0,

    attackCd: 0,
    attackCombo: 0,
    attackAnimTimer: 0,
    attackAimAngle: angle,

    recoverCd: isBot ? (4 + (normHeroIdx % 4) * 1.2) : 0,
    recoverReadyTimer: 0,
    recoverDeniedTimer: 0,

    skillCooldowns: [initQCd, initECd, initUltCd],
    skillBuffers: [0, 0, 0],
    skillBufferAims: [null, null, null],
    skillReadyTimers: [0, 0, 0],
    skillDeniedTimers: [0, 0, 0],
    abilityWindup: 0,
    castAnimTimer: 0,
    castAimAngle: null,
    salvo: null,
    spellbladeTimer: 0,
    lastHeroDmgTime: -999,
    lastHeroDmgVictimTeam: -1,
    lastHeroDmgX: 0,
    lastHeroDmgY: 0,
    deathKillerName: '',
    deathReason: '',
    dmgRec: { basic: 0, skill: 0, env: 0, lastAt: 0 },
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

export function triggerUnitDash(world, mech, angle, dist, duration = 0.18, opts = {}) {
  if (!mech || !Number.isFinite(dist) || dist <= 0) return false;
  const dur = Math.max(0.08, duration || 0.18);
  const a = Number.isFinite(angle) ? angle : (mech.angle || 0);
  // A dash takes over velocity, never the independent movement stick.
  mech.angle = a;
  mech.strideAngle = a;
  mech.dirX = Math.cos(a);
  mech.dirY = Math.sin(a);
  const landing = dashEnd(world, mech, a, dist, opts);
  mech.overfly = Boolean(opts.overfly);
  mech.shortGlide = !!opts.waterDashDist && dist < opts.waterDashDist;
  mech.dashVx = (landing.x - mech.x) / dur;
  mech.dashVy = (landing.y - mech.y) / dur;
  mech.dashTimer = dur;
  mech.dashMaxTimer = dur;
  mech.dashWallPass = Boolean(opts?.wallPass);
  if (world?.addAfterimage) {
    world.addAfterimage(mech, 0.24);
  }
  return true;
}

export function stepUnitDash(world, mech, dt) {
  if (!mech || (mech.dashTimer || 0) <= 0 || !(dt > 0)) return false;
  const prevStep = Math.floor(mech.dashTimer * 35);
  const x = mech.x, y = mech.y;
  const step = Math.min(dt, mech.dashTimer);
  const minB = HEAD_R + 6;
  mech.x = clamp(mech.x + (mech.dashVx || 0) * step, minB, WORLD_W - minB);
  mech.y = clamp(mech.y + (mech.dashVy || 0) * step, minB, WORLD_H - minB);
  if (!mech.dashWallPass) {
    resolveObstacleCollision(mech, world?.obstacles);
    if (world?.structures) resolveStructureCollision(mech, world.structures);
  }
  const blocked = holdsGround(mech) && stopAtBody(world, mech, x, y, mech);
  mech.dashTimer = blocked ? 0 : Math.max(0, mech.dashTimer - dt);
  if (world?.addAfterimage && Math.floor(mech.dashTimer * 35) !== prevStep) {
    world.addAfterimage(mech, 0.22);
  }
  if (mech.dashTimer === 0) {
    mech.overfly = false;
    mech.dashVx = 0;
    mech.dashVy = 0;
    if (mech.dashWallPass) {
      resolveObstacleCollision(mech, world?.obstacles, { force: true });
      if (world?.structures) resolveStructureCollision(mech, world.structures, { force: true });
      mech.dashWallPass = false;
    }
  }
  return true;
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
  mech.angle = Math.abs(diff) <= maxTurn ? target : normalizeAngle(mech.angle + Math.sign(diff) * maxTurn);

  if (throttle <= 0.001) {
    mech.dirX = Math.cos(mech.angle);
    mech.dirY = Math.sin(mech.angle);
    mech.lastSpeed = 0;
    mech.strideAngle = null;
    return 0;
  }

  const x = mech.x, y = mech.y;
  const speed = maxSpeed * throttle;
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
  if (structures) resolveStructureCollision(mech, structures);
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

export function queuePulseKnockback(mech, source, strength, radius, sourceId = null, world = null) {
  const end = predictKnockback(world, mech, source, strength, radius);
  if (!end) return false;
  const { wet, angle } = end;
  mech.pulsePushX = end.x - mech.x;
  mech.pulsePushY = end.y - mech.y;
  // Credit only extra travel beyond a dry push. A wall, death or a
  // second impact can stop the victim before the water makes a difference.
  mech.waterThreshold = wet && strength > 0 && sourceId != null && sourceId === world?.localMechId
    ? Math.abs(strength) + .01 : null;
  if (wet) {
    const splash = world?.addCastFlare?.(mech.x, mech.y, '#90ffef', angle, 'wake', .36);
    const distance = Math.hypot(mech.pulsePushX, mech.pulsePushY);
    if (splash) splash.distance = distance;
    if (world?.duelMode) world.pushNetFx('wake', -1, mech.x, mech.y, {
      angle: Math.round(angle * 1000) / 1000, distance: Math.round(distance),
    });
  }
  mech.pulsePushTime = 0.24;
  mech.pushSourceId = sourceId;
  return true;
}

export function advancePulseKnockback(mech, dt, targetOrMechs = null, structures = null, world = null) {
  if ((mech.pulsePushTime || 0) > 0) {
    const fraction = Math.min(1, dt / mech.pulsePushTime);
    const body = mech.body || [];
    // Only a segmented body uses a trail as geometry. A single figure's
    // trail may still contain its old spawn point on the far map edge.
    const trail = body.length ? mech.trail : null;
    const isRing = Boolean(trail && typeof trail.getX === 'function');
    let minX = mech.x;
    let maxX = mech.x;
    let minY = mech.y;
    let maxY = mech.y;
    for (let i = 0; i < body.length; i++) {
      const p = body[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    if (isRing) {
      for (let i = 0; i < trail.count; i++) {
        const px = trail.getX(i);
        const py = trail.getY(i);
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    } else if (trail) {
      for (let i = 0; i < trail.length; i++) {
        const p = trail[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
    const margin = HEAD_R + 6;
    let dx = Math.max(Math.min(0, margin - minX), Math.min(Math.max(0, WORLD_W - margin - maxX), mech.pulsePushX * fraction));
    let dy = Math.max(Math.min(0, margin - minY), Math.min(Math.max(0, WORLD_H - margin - maxY), mech.pulsePushY * fraction));
    const startX = mech.x, startY = mech.y;
    mech.x += dx;
    mech.y += dy;
    if (world && holdsGround(mech) && stopAtBody(world, mech, startX, startY, mech)) {
      mech.pulsePushTime = 0;
      dx = mech.x - startX;
      dy = mech.y - startY;
    }
    for (let i = 0; i < body.length; i++) {
      body[i].x += dx;
      body[i].y += dy;
    }
    if (isRing) {
      trail.shiftAll(dx, dy);
    } else if (trail) {
      for (let i = 0; i < trail.length; i++) {
        trail[i].x += dx;
        trail[i].y += dy;
      }
    }
    mech.pulsePushX *= 1 - fraction;
    mech.pulsePushY *= 1 - fraction;
    mech.pulsePushTime = Math.max(0, mech.pulsePushTime - dt);
    if (dx !== 0 || dy !== 0) {
      resolveObstacleCollision(mech, world?.obstacles);
      if (structures) resolveStructureCollision(mech, structures);
      if (world) settleFooting(world, mech);
      if (mech.waterThreshold != null) {
        mech.waterThreshold -= Math.hypot(mech.x - startX, mech.y - startY);
        if (mech.waterThreshold <= 0) {
          const caster = Array.isArray(targetOrMechs)
            ? targetOrMechs.find(m => m.id === mech.pushSourceId) : targetOrMechs;
          if (caster && caster.id === mech.pushSourceId) caster.waterPushes = (caster.waterPushes || 0) + 1;
          mech.waterThreshold = null;
        }
      }
      if (mech.landing && mech.dashTimer > 0) {
        mech.landing.x += mech.x - startX;
        mech.landing.y += mech.y - startY;
      }
    }
  }
  if (!mech.pulsePushTime) {
    mech.pushSourceId = null;
    mech.waterThreshold = null;
  }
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
