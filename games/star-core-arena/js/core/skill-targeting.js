import {
  ARENA_OBSTACLES,
  CONTROL_TUNING,
  DEFAULT_HERO_IDX,
  HERO_ROSTER,
  HEAD_R,
  SKILL_CONFIG,
  MECH_BASE_SPEED,
  TEAM_BLUE,
  WORLD_H,
  WORLD_W,
  getHeroKit,
} from './constants.js';
import { clamp, clampRayEnd, normalizeAngle, raycastWallHit, solveBallisticIntercept } from './math.js';
import { getMechTier, isSameTeam } from './roster.js';

export function isMechIntangible(mech) {
  if (!mech || mech.dead) return true;
  return (mech.ghostTimer || 0) > 0 || (mech.spawnProtectTimer || 0) > 0;
}

export function findAutoAimAngle(world, caster, maxRange = 580, projSpeed = 0) {
  if (!world || !caster) return caster?.angle || 0;
  const sx = caster.x;
  const sy = caster.y;
  const fallback = Number.isFinite(caster.targetAngle) ? caster.targetAngle : (caster.angle || 0);
  const casterTeam = caster.team ?? TEAM_BLUE;
  let bestDist = maxRange + 80;
  let bestAngle = fallback;
  for (const target of world.mechs || []) {
    if (!target || target === caster || isSameTeam(caster, target) || isMechIntangible(target)) continue;
    if (world.isMechStealthedFrom?.(target, casterTeam)) continue;
    const d = Math.hypot(target.x - sx, target.y - sy);
    if (d > 10 && d < bestDist) {
      bestDist = d;
      if (projSpeed > 0) {
        const spd = Number.isFinite(target.lastSpeed) ? target.lastSpeed : MECH_BASE_SPEED;
        const vx = (Number.isFinite(target.dirX) ? target.dirX : Math.cos(target.angle || 0)) * spd;
        const vy = (Number.isFinite(target.dirY) ? target.dirY : Math.sin(target.angle || 0)) * spd;
        const sol = solveBallisticIntercept(sx, sy, target.x, target.y, vx, vy, projSpeed, 0.50);
        const px = clamp(sol.x, 30, WORLD_W - 30);
        const py = clamp(sol.y, 30, WORLD_H - 30);
        bestAngle = Math.atan2(py - sy, px - sx);
      } else {
        bestAngle = Math.atan2(target.y - sy, target.x - sx);
      }
    }
  }
  return bestAngle;
}

export function applyMagneticAimAssist(world, caster, angle, maxRange = 560, projSpeed = 0) {
  if (!world || !caster || !Number.isFinite(angle)) return angle;
  const tol = CONTROL_TUNING.magneticAssistRad || 0.14;
  const sx = caster.x;
  const sy = caster.y;
  const casterTeam = caster.team ?? TEAM_BLUE;
  const reach = maxRange + 60;
  let bestDiff = tol;
  let assisted = angle;
  for (const target of world.mechs || []) {
    if (!target || target === caster || isSameTeam(caster, target) || isMechIntangible(target)) continue;
    if (world.isMechStealthedFrom?.(target, casterTeam)) continue;
    const d = Math.hypot(target.x - sx, target.y - sy);
    if (d <= 10 || d > reach) continue;
    let tx = target.x;
    let ty = target.y;
    if (projSpeed > 0) {
      const spd = Number.isFinite(target.lastSpeed) ? target.lastSpeed : MECH_BASE_SPEED;
      const vx = (Number.isFinite(target.dirX) ? target.dirX : Math.cos(target.angle || 0)) * spd;
      const vy = (Number.isFinite(target.dirY) ? target.dirY : Math.sin(target.angle || 0)) * spd;
      const sol = solveBallisticIntercept(sx, sy, target.x, target.y, vx, vy, projSpeed, 0.45);
      tx = clamp(sol.x, 30, WORLD_W - 30);
      ty = clamp(sol.y, 30, WORLD_H - 30);
    }
    const candAng = Math.atan2(ty - sy, tx - sx);
    const diff = Math.abs(normalizeAngle(candAng - angle));
    if (diff < bestDiff) {
      bestDiff = diff;
      assisted = candAng;
    }
  }
  return assisted;
}

// A fan shares one launch point. Its arrows diverge only after launch.
export function shotOrigin(caster, angle, basic = false) {
  const offset = HEAD_R + (basic ? 6 : 8);
  return {
    x: clamp(caster.x + Math.cos(angle) * offset, 20, WORLD_W - 20),
    y: clamp(caster.y + Math.sin(angle) * offset, 20, WORLD_H - 20),
  };
}

export function shotEnd(world, start, angle, range, radius, wallPierce, margin = 12) {
  const ray = clampRayEnd(start.x, start.y, angle, range, WORLD_W, WORLD_H, margin);
  const solid = wallPierce ? null : world.obstacles || ARENA_OBSTACLES;
  return raycastWallHit(start.x, start.y, angle, ray.len, solid, radius * .45);
}

export function getSkillAimSpec(mech, slot = 2) {
  const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
  const hIdx = mech?.heroIdx ?? DEFAULT_HERO_IDX;
  const kit = getHeroKit(hIdx);
  const sk = kit?.[s] || kit?.[2];
  const tier = mech ? getMechTier(mech) : { scale: 1 };
  const scale = tier.scale || 1;
  if (!sk) return { shape: 'aura', range: 220, spread: 0, color: '#38bdf8', directional: false, projSpeed: 0, blastRadius: 0, teamRadius: 0 };
  const color = sk.color || HERO_ROSTER[hIdx]?.main || '#38bdf8';

  if (s === 2) {
    const id = sk.id;
    if (id === 'sniper') {
      return { shape: 'line', range: Math.round((SKILL_CONFIG.sniperRange || 760) * scale), spread: 0, color, directional: true, projSpeed: 0, blastRadius: 0, teamRadius: 0, wallPierce: true, id };
    }
    if (id === 'barrage') {
      const count = tier.barrageCount || SKILL_CONFIG.barrageCount || 3;
      const spread = (SKILL_CONFIG.barrageSpread || 0.24) * Math.max(1, count - 1) + 0.14;
      return { shape: 'cone', range: Math.round((SKILL_CONFIG.barrageRange || 520) * scale), spread, color, directional: true, projSpeed: SKILL_CONFIG.barrageSpeed || 740, blastRadius: 0, teamRadius: 0, wallPierce: false, id };
    }
    if (id === 'decoy') {
      return { shape: 'cone', range: 520, spread: SKILL_CONFIG.decoySpread * (tier.decoyCount === 4 ? 2.7 : 2), color, directional: true, projSpeed: 0, blastRadius: tier.evoStage >= 2 ? 125 : 115, teamRadius: 0, wallPierce: true, id };
    }
    // The arc and the claw require actual contact within a fixed radius.
    // A larger blessing is never a promise of a hit in that outer ring.
    const blastRadius = {
      frost: Math.round(SKILL_CONFIG.frostRadius * scale),
      pulse: Math.round(SKILL_CONFIG.pulseRadius * scale),
      blaze: Math.round(180 * scale),
      shield: Math.round(SKILL_CONFIG.shieldKnockRadius * scale),
      ghost: SKILL_CONFIG.ghostContactRadius,
      frenzy: SKILL_CONFIG.frenzyZapRadius,
      greed: tier.evoStage >= 3 ? SKILL_CONFIG.greedBlastRadius : 0,
    }[id] || 0;
    const teamRadius = {
      pulse: Math.max(260, blastRadius),
      shield: Math.round(280 * scale),
      frenzy: Math.round(270 * scale),
      greed: tier.greedAuraRadius || Math.round(SKILL_CONFIG.greedAuraRadius * scale),
    }[id] || 0;
    return { shape: 'aura', range: Math.max(blastRadius, teamRadius), spread: 0, color, directional: false,
      projSpeed: 0, blastRadius, teamRadius, wallPierce: false, id };
  }

  const blastRadius = Math.round((sk.pulseRadius || sk.radius || sk.slashRadius || 0) * scale);
  const teamRadius = Math.round((sk.teamRadius || 0) * scale);
  if (sk.kind === 'volley') {
    const count = sk.id === 'barrage_q' ? (tier.barrageCount || sk.count || 3) : (sk.count || 1);
    const range = Math.round((sk.range || 540) * scale);
    const projSpeed = sk.speed || SKILL_CONFIG.barrageSpeed || 740;
    const wallPierce = Boolean(sk.wallPierce);
    if (count > 1) {
      const spread = (sk.spread || 0.24) * (count - 1) + 0.14;
      return { shape: 'cone', range, spread, color, directional: true, projSpeed, blastRadius, teamRadius, wallPierce, kind: sk.kind, id: sk.id };
    }
    return { shape: 'line', range, spread: 0, color, directional: true, projSpeed, blastRadius, teamRadius, wallPierce, kind: sk.kind, id: sk.id };
  }
  if ((sk.dashDist || 0) > 0) {
    return { shape: 'dash', range: sk.dashDist, spread: 0, color, directional: true, projSpeed: 0, blastRadius, teamRadius, kind: sk.kind, id: sk.id, wallPass: Boolean(sk.wallPass) };
  }
  if (sk.kind === 'shadow_step') {
    return { shape: 'dash', range: 220, spread: 0, color, directional: true, projSpeed: 0, blastRadius, teamRadius, kind: sk.kind, id: sk.id, wallPass: Boolean(sk.wallPass) };
  }
  const auraR = Math.round((sk.pulseRadius || sk.radius || sk.teamRadius || 240) * scale);
  return { shape: 'aura', range: auraR, spread: 0, color, directional: false, projSpeed: 0, blastRadius, teamRadius, wallPierce: false, kind: sk.kind, id: sk.id };
}

export function tacticalDirection(world, caster, skill, aimAngle = null) {
  const volley = skill.kind === 'volley';
  if (!(volley || skill.dashDist || skill.kind === 'shadow_step')) return caster.angle || 0;
  const speed = volley ? (skill.speed || SKILL_CONFIG.barrageSpeed || 740) : 0;
  const range = Math.round((skill.range || skill.dashDist || 540) * getMechTier(caster).scale);
  if (!Number.isFinite(aimAngle)) return findAutoAimAngle(world, caster, range, speed);
  return volley && caster.kind !== 'bot' ? applyMagneticAimAssist(world, caster, aimAngle, range, speed) : aimAngle;
}

// Both the first preview and subsequent shots use this search. A moving
// target can change between shots. A manual aim applies to the first only.
export function salvoTarget(world, caster, range, sniper) {
  let best = null;
  let gap = range + (sniper ? 120 : 80);
  const team = caster.team ?? 1;
  for (const unit of world.mechs) {
    if (!unit || unit === caster || (unit.team ?? 1) === team || isMechIntangible(unit) ||
        world.isMechStealthedFrom?.(unit, team)) continue;
    const dx = unit.x - caster.x, dy = unit.y - caster.y;
    const d = Math.hypot(dx, dy);
    if (d <= 10 || d >= gap) continue;
    if (!sniper && caster.kind === 'bot' &&
        Math.abs(normalizeAngle(Math.atan2(dy, dx) - (caster.angle || 0))) > .65) continue;
    best = unit;
    gap = d;
  }
  return best;
}

const ECHO_FANS = [[0], [-1, 1], [-1, 0, 1], [-1.35, -.45, .45, 1.35]];
const RIM = HEAD_R + 12;

export function launchEchoes(x, y, aim, count, speedMult, owner, team) {
  const offsets = ECHO_FANS[clamp((count || 2) - 1, 0, 3)];
  return offsets.map(offset => {
    const angle = normalizeAngle(aim + offset * SKILL_CONFIG.decoySpread);
    return {
      x: clamp(x + Math.cos(angle) * 30, RIM, WORLD_W - RIM),
      y: clamp(y + Math.sin(angle) * 30, RIM, WORLD_H - RIM),
      angle, turnRate: Math.sign(offset) * SKILL_CONFIG.decoyTurnRate,
      speedMult, owner, team,
    };
  });
}

// Advances only the supplied echo. A guide can steer a scratch copy
// through the same arc without detonating mines or changing the world.
export function steerEcho(world, echo, dt, team = echo.team) {
  let chase = null;
  let best = 420 * 420;
  for (const unit of world.mechs) {
    if (!unit || unit.id === echo.owner || (unit.team ?? 1) === team || isMechIntangible(unit)) continue;
    const dx = unit.x - echo.x, dy = unit.y - echo.y;
    const d = dx * dx + dy * dy;
    if (d < best && !world.isMechStealthedFrom?.(unit, team)) {
      best = d;
      chase = unit;
    }
  }
  if (chase) {
    const target = Math.atan2(chase.y - echo.y, chase.x - echo.x);
    const diff = normalizeAngle(target - echo.angle);
    const turn = 2.4 * dt;
    echo.angle = Math.abs(diff) <= turn ? target : normalizeAngle(echo.angle + Math.sign(diff) * turn);
  } else if (echo.turnRate) {
    echo.angle = normalizeAngle(echo.angle + echo.turnRate * dt);
  }
  const speed = SKILL_CONFIG.decoySpeed * (echo.speedMult || 1);
  const x = echo.x + Math.cos(echo.angle) * speed * dt;
  const y = echo.y + Math.sin(echo.angle) * speed * dt;
  if (x < RIM || x > WORLD_W - RIM) echo.angle = Math.PI - echo.angle;
  if (y < RIM || y > WORLD_H - RIM) echo.angle = -echo.angle;
  echo.x = clamp(x, RIM, WORLD_W - RIM);
  echo.y = clamp(y, RIM, WORLD_H - RIM);
  return chase;
}
