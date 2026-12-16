import {
  CONTROL_TUNING,
  DEFAULT_HERO_IDX,
  HERO_ROSTER,
  SKILL_CONFIG,
  SNAKE_BASE_SPEED,
  TEAM_BLUE,
  WORLD_H,
  WORLD_W,
  getHeroKit,
} from './constants.js';
import { clamp, normalizeAngle, solveBallisticIntercept } from './math.js';
import { getLengthTier, isSameTeam } from './roster.js';

export function isSnakeIntangible(snake) {
  if (!snake || snake.dead) return true;
  return (snake.ghostTimer || 0) > 0 || (snake.spawnProtectTimer || 0) > 0;
}

function getUnitLength(snake) {
  if (!snake) return 1;
  if (Number.isFinite(snake.powerLen)) {
    return Math.max(1, Math.max(snake.powerLen, (snake.body?.length || 0) + 1));
  }
  return (snake.body?.length || 0) + 1;
}

export function findAutoAimAngle(world, caster, maxRange = 580, projSpeed = 0) {
  if (!world || !caster) return caster?.angle || 0;
  const sx = caster.x;
  const sy = caster.y;
  const fallback = Number.isFinite(caster.targetAngle) ? caster.targetAngle : (caster.angle || 0);
  const casterTeam = caster.team ?? TEAM_BLUE;
  let bestDist = maxRange + 80;
  let bestAngle = fallback;
  for (const target of world.snakes || []) {
    if (!target || target === caster || isSameTeam(caster, target) || isSnakeIntangible(target)) continue;
    if (world.isSnakeStealthedFrom?.(target, casterTeam)) continue;
    const d = Math.hypot(target.x - sx, target.y - sy);
    if (d > 10 && d < bestDist) {
      bestDist = d;
      if (projSpeed > 0) {
        const spd = Number.isFinite(target.lastSpeed) ? target.lastSpeed : SNAKE_BASE_SPEED;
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
  for (const target of world.snakes || []) {
    if (!target || target === caster || isSameTeam(caster, target) || isSnakeIntangible(target)) continue;
    if (world.isSnakeStealthedFrom?.(target, casterTeam)) continue;
    const d = Math.hypot(target.x - sx, target.y - sy);
    if (d <= 10 || d > reach) continue;
    let tx = target.x;
    let ty = target.y;
    if (projSpeed > 0) {
      const spd = Number.isFinite(target.lastSpeed) ? target.lastSpeed : SNAKE_BASE_SPEED;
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

export function getSkillAimSpec(snake, slot = 2) {
  const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
  const hIdx = snake?.heroIdx ?? DEFAULT_HERO_IDX;
  const kit = getHeroKit(hIdx);
  const sk = kit?.[s] || kit?.[2];
  const tier = snake ? getLengthTier(getUnitLength(snake)) : { scale: 1 };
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
      return { shape: 'cone', range: 320, spread: 0.72, color, directional: true, projSpeed: 0, blastRadius: 115, teamRadius: 0, wallPierce: true, id };
    }
    const rMap = {
      frost: SKILL_CONFIG.frostRadius || 255,
      pulse: SKILL_CONFIG.pulseRadius || 280,
      blaze: 220,
      shield: 240,
      ghost: 210,
      frenzy: 260,
      greed: SKILL_CONFIG.greedAuraRadius || 340,
    };
    const r = Math.round((rMap[id] || 240) * scale);
    return { shape: 'aura', range: r, spread: 0, color, directional: false, projSpeed: 0, blastRadius: r, teamRadius: id === 'greed' ? r : 0, wallPierce: false, id };
  }

  const blastRadius = Math.round((sk.radius || sk.pulseRadius || sk.slashRadius || 0) * scale);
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
  const auraR = Math.round((sk.radius || sk.teamRadius || sk.pulseRadius || 240) * scale);
  return { shape: 'aura', range: auraR, spread: 0, color, directional: false, projSpeed: 0, blastRadius, teamRadius, wallPierce: false, kind: sk.kind, id: sk.id };
}
