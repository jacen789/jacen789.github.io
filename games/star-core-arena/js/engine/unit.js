import {
  ARENA_OBSTACLES,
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
  SNAKE_BASE_SPEED,
  TURN_RATE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, closestPointOnSegment, normalizeAngle } from '../core/math.js';
import { getLengthTier } from '../core/roster.js';
import { isSnakeIntangible } from '../core/skill-targeting.js';

export { isSnakeIntangible };

export function clearGuidance(unit) {
  if (!unit) return;
  unit.coverUntil = 0;
  unit.slowUntil = 0;
  unit.burstPoint = null;
  unit.following = false;
  unit.autoFollow = false;
  unit.assistHold = 0;
}

// Both teams face along the diagonal. Distances are measured from the front
// of the formation, with the lane offset perpendicular to that direction.
export function deployInLane(unit, anchor, advance, lane) {
  const dir = (unit.team === 0 ? 1 : -1) * Math.SQRT1_2;
  unit.x = anchor.x + (advance + lane) * dir;
  unit.y = anchor.y + (lane - advance) * dir;
  unit.angle = unit.targetAngle = Math.atan2(-dir, dir);
  unit.dirX = dir;
  unit.dirY = -dir;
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

export function resetSnakeTrail(headX, headY, angle, bodyLen) {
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

export function clearSnakeSkillTimers(snake) {
  if (!snake) return;
  for (const key of SKILL_TIMER_KEYS) {
    snake[key] = 0;
  }
  snake.voltStunTimer = 0;
  snake._ghostUltTimer = 0;
  snake.spellbladeTimer = 0;
}

export function getSnakeLength(snake) {
  if (!snake) return 1;
  if (Number.isFinite(snake.powerLen)) {
    return Math.max(1, Math.max(snake.powerLen, (snake.body?.length || 0) + 1));
  }
  return (snake.body?.length || 0) + 1;
}

export function getSnakeTier(snake) {
  return getLengthTier(getSnakeLength(snake));
}

export function getHeroSkillUltCooldown(snake) {
  const skillId = snake?.ownSkill || 'frost';
  const baseCd = SKILL_TYPES[skillId]?.cd || ENEMY_ABILITY_TIMING.cooldown;
  const tier = getSnakeTier(snake);
  const reduction = skillId === 'frenzy' ? (tier.frenzyCdReduction || 0) : 0;
  return Math.max(4, baseCd - reduction);
}

export function createSnake({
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
  const len = HERO_ROSTER.length || 10;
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

  const snake = {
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
    shieldCharges: 0,
    voltStunTimer: 0,
    overdriveTimer: 0,
    coolantTimer: 0,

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
    dashMaxTimer: 0,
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
    pulseContactGrace: 0,
    pulsePlayerSafe: undefined,
    pulseSafeOwnerId: null,

    portalCd: 0,
    grazeCooldowns: new Map(),

    moveThrottle: isBot ? 1 : 0,
    lastSpeed: isBot ? SNAKE_BASE_SPEED : 0,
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

  clearSnakeSkillTimers(snake);
  return snake;
}

export function resolveObstacleCollision(snake, obstacles = ARENA_OBSTACLES, { force = false } = {}) {
  if (!snake || !Array.isArray(obstacles) || obstacles.length === 0) return false;
  if (!force && ((snake.ghostTimer || 0) > 0 || (snake.dashTimer > 0 && snake.dashWallPass))) {
    return false;
  }
  let adjusted = false;
  const minB = HEAD_R + 6;
  const maxX = WORLD_W - minB;
  const maxY = WORLD_H - minB;
  for (let pass = 0; pass < 2; pass++) {
    let passAdjusted = false;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (!obs) continue;
      const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
      const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
      const x2 = Number.isFinite(obs.x2) ? obs.x2 : x1;
      const y2 = Number.isFinite(obs.y2) ? obs.y2 : y1;
      const minD = (obs.r || 28) + HEAD_R;
      const pt = closestPointOnSegment(snake.x, snake.y, x1, y1, x2, y2);
      const dx = snake.x - pt.x;
      const dy = snake.y - pt.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD * minD) {
        const dist = Math.sqrt(d2);
        let nx = 1;
        let ny = 0;
        if (dist > 1e-4) {
          nx = dx / dist;
          ny = dy / dist;
        } else {
          const sx = x2 - x1;
          const sy = y2 - y1;
          const sl = Math.hypot(sx, sy);
          if (sl > 1e-4) {
            nx = -sy / sl;
            ny = sx / sl;
          }
        }
        snake.x = clamp(pt.x + nx * minD, minB, maxX);
        snake.y = clamp(pt.y + ny * minD, minB, maxY);
        adjusted = true;
        passAdjusted = true;
      }
    }
    if (!passAdjusted) break;
  }
  return adjusted;
}

export function resolveStructureCollision(snake, structures = null, { force = false } = {}) {
  if (!snake || !Array.isArray(structures) || structures.length === 0) return false;
  if (!force && ((snake.ghostTimer || 0) > 0 || (snake.dashTimer > 0 && snake.dashWallPass))) {
    return false;
  }
  let adjusted = false;
  const minB = HEAD_R + 6;
  const maxX = WORLD_W - minB;
  const maxY = WORLD_H - minB;
  for (let i = 0; i < structures.length; i++) {
    const s = structures[i];
    if (!s || s.destroyed) continue;
    const minD = (s.r || 36) + HEAD_R;
    const dx = snake.x - s.x;
    const dy = snake.y - s.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < minD * minD) {
      const dist = Math.sqrt(d2);
      const nx = dist > 1e-4 ? dx / dist : 1;
      const ny = dist > 1e-4 ? dy / dist : 0;
      snake.x = clamp(s.x + nx * minD, minB, maxX);
      snake.y = clamp(s.y + ny * minD, minB, maxY);
      adjusted = true;
    }
  }
  return adjusted;
}

export function triggerUnitDash(world, snake, angle, dist, duration = 0.18, opts = {}) {
  if (!snake || !Number.isFinite(dist) || dist <= 0) return false;
  const dur = Math.max(0.08, duration || 0.18);
  const a = Number.isFinite(angle) ? angle : (snake.angle || 0);
  snake.angle = a;
  snake.targetAngle = a;
  snake.dirX = Math.cos(a);
  snake.dirY = Math.sin(a);
  snake.dashVx = (Math.cos(a) * dist) / dur;
  snake.dashVy = (Math.sin(a) * dist) / dur;
  snake.dashTimer = dur;
  snake.dashMaxTimer = dur;
  snake.dashWallPass = Boolean(opts?.wallPass);
  if (world?.addAfterimage) {
    world.addAfterimage(snake, 0.24);
  }
  return true;
}

export function stepUnitDash(world, snake, dt) {
  if (!snake || (snake.dashTimer || 0) <= 0 || !(dt > 0)) return false;
  const prevStep = Math.floor(snake.dashTimer * 35);
  const step = Math.min(dt, snake.dashTimer);
  const minB = HEAD_R + 6;
  snake.x = clamp(snake.x + (snake.dashVx || 0) * step, minB, WORLD_W - minB);
  snake.y = clamp(snake.y + (snake.dashVy || 0) * step, minB, WORLD_H - minB);
  if (!snake.dashWallPass) {
    resolveObstacleCollision(snake);
    if (world?.structures) resolveStructureCollision(snake, world.structures);
  }
  snake.dashTimer = Math.max(0, snake.dashTimer - dt);
  if (world?.addAfterimage && Math.floor(snake.dashTimer * 35) !== prevStep) {
    world.addAfterimage(snake, 0.22);
  }
  if (snake.dashTimer === 0) {
    snake.dashVx = 0;
    snake.dashVy = 0;
    if (snake.dashWallPass) {
      resolveObstacleCollision(snake, ARENA_OBSTACLES, { force: true });
      if (world?.structures) resolveStructureCollision(snake, world.structures, { force: true });
      snake.dashWallPass = false;
    }
  }
  return true;
}

export function computeSnakeSpeed(snake, baseSpeed, frostFx = { frosted: false, slowMult: 1 }) {
  const tier = getSnakeTier(snake);
  const isGhost = (snake.ghostTimer || 0) > 0;
  const ringMult = (snake.ringBoostTimer || 0) > 0 ? SKILL_CONFIG.ringMult : 1;
  const ghostMult = isGhost ? (tier.ghostSpeedMult || SKILL_CONFIG.ghostSpeedMult) : 1;
  const frenzyMult = (snake.frenzyTimer || 0) > 0 ? tier.frenzyMult : 1;
  const hasteMult = (snake.hasteTimer || 0) > 0 ? (SKILL_CONFIG.hasteSpeedMult || 1.25) : 1;
  const tyrantMult = (snake.tyrantBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.tyrantSpeedMult || 1.12) : 1;
  const modMult = CORE_MODULES[snake.coreMod]?.speedMult || 1;
  let envMult =
    (snake.pulsePushTime || 0) > 0
      ? 0.45
      : !isGhost && (snake.voltStunTimer || 0) > 0
        ? 0.55
        : 1.0;
  if (frostFx?.frosted) {
    envMult = Math.min(envMult, frostFx.slowMult);
  }
  return baseSpeed * modMult * ringMult * ghostMult * frenzyMult * hasteMult * tyrantMult * envMult;
}

export function computeTurnRate(snake, baseSpeed, speed, frostFx = { frosted: false }) {
  const tier = getSnakeTier(snake);
  const isBot = snake.kind === 'bot';
  const frenzyTurn = (snake.frenzyTimer || 0) > 0 ? (tier.frenzyTurnMult || SKILL_CONFIG.frenzyTurnMult) : 1;
  const frostTurn = frostFx?.frosted ? (isBot ? SKILL_CONFIG.frostAiTurn : SKILL_CONFIG.frostHumanTurn) : 1;
  if (isBot) {
    const pushSlow = (snake.pulsePushTime || 0) > 0 ? 0.4 : 1;
    return TURN_RATE * pushSlow * frenzyTurn * frostTurn;
  }
  const speedGain = baseSpeed > 0 ? speed / baseSpeed : 1;
  return TURN_RATE * CONTROL_TUNING.playerTurnGain * speedGain * frenzyTurn * frostTurn;
}

export function stepSnakeTurnAndMove(snake, dt, baseSpeed, frostFx, desiredAngle, moveThrottle = 1, structures = null) {
  const throttle = Number.isFinite(moveThrottle) ? clamp(moveThrottle, 0, 1) : 1;
  const maxSpeed = computeSnakeSpeed(snake, baseSpeed, frostFx);
  const isCompactHuman = snake.kind !== 'bot' && (!snake.body || snake.body.length === 0);
  const turnRate =
    computeTurnRate(snake, baseSpeed, maxSpeed, frostFx) *
    (isCompactHuman ? (CONTROL_TUNING.humanTurnBoost || 1.8) : 1);
  const target = Number.isFinite(desiredAngle) ? desiredAngle : snake.angle;
  const diff = normalizeAngle(target - snake.angle);
  const maxTurn = turnRate * dt;
  snake.angle = Math.abs(diff) <= maxTurn ? target : normalizeAngle(snake.angle + Math.sign(diff) * maxTurn);

  if (throttle <= 0.001) {
    snake.dirX = Math.cos(snake.angle);
    snake.dirY = Math.sin(snake.angle);
    snake.lastSpeed = 0;
    return 0;
  }

  const speed = maxSpeed * throttle;
  const minB = HEAD_R + 6;
  if (isCompactHuman) {
    const moveDirX = Math.cos(target);
    const moveDirY = Math.sin(target);
    snake.dirX = moveDirX;
    snake.dirY = moveDirY;
    snake.x = clamp(snake.x + moveDirX * speed * dt, minB, WORLD_W - minB);
    snake.y = clamp(snake.y + moveDirY * speed * dt, minB, WORLD_H - minB);
  } else {
    snake.dirX = Math.cos(snake.angle);
    snake.dirY = Math.sin(snake.angle);
    snake.x = clamp(snake.x + snake.dirX * speed * dt, minB, WORLD_W - minB);
    snake.y = clamp(snake.y + snake.dirY * speed * dt, minB, WORLD_H - minB);
  }
  resolveObstacleCollision(snake);
  if (structures) resolveStructureCollision(snake, structures);

  if (snake.body && snake.body.length > 0) {
    if (!snake.trail || snake.trail.length === 0) {
      if (!snake.trail) snake.trail = new TrailRing(256);
      if (typeof snake.trail.pushHead === 'function') snake.trail.pushHead(snake.x, snake.y);
      else snake.trail.unshift({ x: snake.x, y: snake.y });
    } else {
      const isRing = typeof snake.trail.getX === 'function';
      const tx0 = isRing ? snake.trail.getX(0) : snake.trail[0].x;
      const ty0 = isRing ? snake.trail.getY(0) : snake.trail[0].y;
      const tdx = snake.x - tx0;
      const tdy = snake.y - ty0;
      if (tdx * tdx + tdy * tdy >= 4.84) {
        if (isRing) snake.trail.pushHead(snake.x, snake.y);
        else snake.trail.unshift({ x: snake.x, y: snake.y });
      }
    }
    syncBodyToTrail(snake.trail, snake.body);
  }
  snake.lastSpeed = speed;
  return speed;
}

export function queuePulseKnockback(snake, source, strength, radius, sourceId = null) {
  let nearest = snake;
  const hdx = snake.x - source.x;
  const hdy = snake.y - source.y;
  let dist2 = hdx * hdx + hdy * hdy;
  const body = snake.body;
  if (body) {
    for (let i = 0; i < body.length; i++) {
      const point = body[i];
      const dx = point.x - source.x;
      const dy = point.y - source.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < dist2) {
        nearest = point;
        dist2 = d2;
      }
    }
  }
  if (dist2 > radius * radius) return false;
  const angle = dist2 > 0.01
    ? Math.atan2(nearest.y - source.y, nearest.x - source.x)
    : Math.atan2(hdy, hdx);
  snake.pulsePushX = Math.cos(angle) * strength;
  snake.pulsePushY = Math.sin(angle) * strength;
  snake.pulsePushTime = 0.24;
  snake.pulseContactGrace = 0.55;
  snake.pulsePlayerSafe = true;
  if (sourceId !== null) {
    snake.pulseSafeOwnerId = sourceId;
  }
  return true;
}

export function advancePulseKnockback(snake, dt, targetOrSnakes = null, structures = null) {
  if ((snake.pulsePushTime || 0) > 0) {
    const fraction = Math.min(1, dt / snake.pulsePushTime);
    const body = snake.body || [];
    const trail = snake.trail;
    const isRing = Boolean(trail && typeof trail.getX === 'function');
    let minX = snake.x;
    let maxX = snake.x;
    let minY = snake.y;
    let maxY = snake.y;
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
    const margin = HEAD_R + 8;
    const dx = Math.max(Math.min(0, margin - minX), Math.min(Math.max(0, WORLD_W - margin - maxX), snake.pulsePushX * fraction));
    const dy = Math.max(Math.min(0, margin - minY), Math.min(Math.max(0, WORLD_H - margin - maxY), snake.pulsePushY * fraction));
    snake.x += dx;
    snake.y += dy;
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
    snake.pulsePushX *= 1 - fraction;
    snake.pulsePushY *= 1 - fraction;
    snake.pulsePushTime = Math.max(0, snake.pulsePushTime - dt);
    if (dx !== 0 || dy !== 0) {
      resolveObstacleCollision(snake);
      if (structures) resolveStructureCollision(snake, structures);
    }
  }
  snake.pulseContactGrace = Math.max(0, (snake.pulseContactGrace || 0) - dt);

  if (snake.pulsePlayerSafe && snake.pulseContactGrace === 0 && targetOrSnakes) {
    let clearPt = null;
    if (Array.isArray(targetOrSnakes)) {
      if (snake.pulseSafeOwnerId != null) {
        for (let i = 0; i < targetOrSnakes.length; i++) {
          if (targetOrSnakes[i].id === snake.pulseSafeOwnerId) {
            clearPt = targetOrSnakes[i];
            break;
          }
        }
      }
    } else if (Number.isFinite(targetOrSnakes.x) && Number.isFinite(targetOrSnakes.y)) {
      clearPt = targetOrSnakes;
    }
    let allClear = true;
    if (clearPt) {
      const safeDist = HEAD_R * 2 + 16;
      const safeDist2 = safeDist * safeDist;
      const hdx = snake.x - clearPt.x;
      const hdy = snake.y - clearPt.y;
      if (hdx * hdx + hdy * hdy <= safeDist2) {
        allClear = false;
      } else {
        const body = snake.body;
        if (body) {
          for (let i = 0; i < body.length; i++) {
            const p = body[i];
            const dx = p.x - clearPt.x;
            const dy = p.y - clearPt.y;
            if (dx * dx + dy * dy <= safeDist2) {
              allClear = false;
              break;
            }
          }
        }
      }
    }
    if (allClear) {
      snake.pulsePlayerSafe = false;
      snake.pulseSafeOwnerId = null;
    }
  }
}

export function stepBotUltWindup(snake, dt, cdRate = 1, allowStart = true) {
  if (!snake || !SKILL_TYPES[snake.ownSkill]) return false;
  if (!Array.isArray(snake.skillCooldowns)) {
    snake.skillCooldowns = [0, 0, snake.abilityCooldown ?? 0];
  }
  if ((snake.abilityWindup || 0) > 0) {
    snake.abilityWindup = Math.max(0, snake.abilityWindup - dt);
    if (snake.abilityWindup === 0) {
      const cd = getHeroSkillUltCooldown(snake);
      snake.skillCooldowns[2] = cd;
      snake.abilityCooldown = cd;
      return true;
    }
    return false;
  }
  const curCd = snake.skillCooldowns[2] ?? snake.abilityCooldown ?? 0;
  const nextCd = Math.max(0, curCd - dt * cdRate);
  snake.skillCooldowns[2] = nextCd;
  snake.abilityCooldown = nextCd;
  if (allowStart && nextCd === 0 && !((snake[`${snake.ownSkill}Timer`] || 0) > 0)) {
    snake.abilityWindup = ENEMY_ABILITY_TIMING.windup;
  }
  return false;
}
