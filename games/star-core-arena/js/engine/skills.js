import {
  ARENA_OBSTACLES,
  COMBAT_DEPTH_CONFIG,
  CONTROL_TUNING,
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  MOBA_BUFF_CONFIG,
  SKILL_CONFIG,
  SKILL_TIMER_KEYS,
  SKILL_TYPES,
  SNAKE_BASE_SPEED,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
  getHeroKit,
} from '../core/constants.js';
import { clamp, normalizeAngle, solveBallisticIntercept } from '../core/math.js';
import { isSameTeam } from '../core/roster.js';
import {
  getHeroSkillUltCooldown,
  getSnakeTier,
  isSnakeIntangible,
  queuePulseKnockback,
  resolveObstacleCollision,
  resolveStructureCollision,
  triggerUnitDash,
} from './unit.js';
import {
  damageSnake,
  delayCasterCd,
  growSnake,
  healSnake,
  refundCasterCd,
  stripTail,
} from './combat.js';
import { fireBarrageSalvo, queueSniperShot } from './projectiles.js';
import { destroyDecoy, dropBlazeMine, spawnDecoyFor } from './hazards.js';
import { damageNeutral, damageStructure } from './objectives.js';

export function getFrostRadius(snake) {
  return Math.round(SKILL_CONFIG.frostRadius * getSnakeTier(snake).scale);
}

const _frostFxFallback = { frosted: false, slowMult: 1, cdSlow: 0 };

export function getFrostEffect(world, target) {
  const out = world ? (world._frostFxScratch || (world._frostFxScratch = { frosted: false, slowMult: 1, cdSlow: 0 })) : _frostFxFallback;
  out.frosted = false;
  out.slowMult = 1;
  out.cdSlow = 0;
  if (!target || (target.ghostTimer || 0) > 0 || !world?.snakes) {
    return out;
  }
  const snakes = world.snakes;
  for (let i = 0; i < snakes.length; i++) {
    const caster = snakes[i];
    if (!caster || caster === target || caster.dead || (caster.frostTimer || 0) <= 0) continue;
    if (isSameTeam(target, caster)) continue;
    const cTier = getSnakeTier(caster);
    const fR = Math.round(SKILL_CONFIG.frostRadius * cTier.scale);
    const dx = target.x - caster.x;
    const dy = target.y - caster.y;
    if (dx * dx + dy * dy < fR * fR) {
      out.frosted = true;
      const slow = cTier.frostSlow || SKILL_CONFIG.frostHumanSlow;
      const cdS = cTier.frostCooldownSlow || SKILL_CONFIG.frostCooldownSlow || 0.35;
      if (slow < out.slowMult) out.slowMult = slow;
      if (cdS > out.cdSlow) out.cdSlow = cdS;
    }
  }
  return out;
}

export function forEachAllyInRadius(world, cx, cy, team, radius, fn) {
  for (const snake of world.snakes) {
    if (!snake || snake.dead || (snake.team ?? TEAM_RED) !== team) continue;
    if (Math.hypot(snake.x - cx, snake.y - cy) <= radius) {
      fn(snake);
    }
  }
}

export function emitFrostNova(world, caster) {
  if (!world || !caster) return;
  const fR = getFrostRadius(caster);
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(caster.x, caster.y, fR, '#38bdf8', 'frost', { radius: 18, alpha: 0.94, decay: 1.8 });
  } else {
    world.shockwaves.push({ x: caster.x, y: caster.y, radius: 18, maxRadius: fR, color: '#38bdf8', style: 'frost', alpha: 0.94 });
  }
  world.addGroundDecal?.(caster.x, caster.y, fR * 0.72, 'frost', '#38bdf8', 5.5);
  world.spawnBurst(caster.x, caster.y, '#7dd3fc', 16, 1, { shape: 'shard', secondary: '#e0f2fe' });
  for (const target of world.snakes) {
    if (!target || target === caster || isSameTeam(caster, target) || isSnakeIntangible(target)) continue;
    if (Math.hypot(target.x - caster.x, target.y - caster.y) <= fR) {
      target.voltStunTimer = Math.max(target.voltStunTimer || 0, 0.8);
      delayCasterCd(target, 1.0);
    }
  }
}

export function emitPulseWave(world, caster) {
  if (!world || !caster) return;
  const casterTeam = caster.team ?? TEAM_RED;
  const tier = getSnakeTier(caster);
  const evo = tier.evoStage || 0;
  const radius = Math.round(SKILL_CONFIG.pulseRadius * tier.scale);
  const strength = Math.round(SKILL_CONFIG.pulseStrength * (1 + (tier.scale - 1) * 0.6));
  const slowDur = tier.pulseSlowDur || SKILL_CONFIG.pulseSlowDur || 0.35;

  if (typeof world.addShockwave === 'function') {
    world.addShockwave(caster.x, caster.y, radius, '#fb7185', 'pulse', { radius: 18, alpha: 0.94, decay: 2.0 });
  } else {
    world.shockwaves.push({
      x: caster.x,
      y: caster.y,
      radius: 18,
      maxRadius: radius,
      color: '#fb7185',
      style: 'pulse',
      alpha: 0.94,
    });
  }
  world.addGroundDecal?.(caster.x, caster.y, radius * 0.62, 'crack', '#e2a84b', 5.0);
  world.spawnBurst(caster.x, caster.y, '#fb7185', 14, 1, { shape: 'spark', secondary: '#fecdd3', speedMin: 110, speedSpan: 190 });
  if (caster.id === world.localSnakeId) {
    world.pushSound('slay');
    world.pushShake(6, 0.2);
  }
  if (world.duelMode) {
    world.pushNetFx('pulse', caster.playerId >= 0 ? caster.playerId : -1, caster.x, caster.y);
  }

  const pulseDmg = 18 + evo * 3;
  for (const other of [...world.snakes]) {
    if (!world.snakes.includes(other) || other === caster || isSameTeam(caster, other) || isSnakeIntangible(other)) continue;
    queuePulseKnockback(other, caster, strength, radius, caster.id);
    if (Math.hypot(other.x - caster.x, other.y - caster.y) <= radius) {
      const res = damageSnake(world, other, pulseDmg, caster.id, '被震荡裂波击杀', { color: '#fb7185', mode: 'cut' });
      if (world.state !== 'playing') return;
      if (!res.killed && !res.blocked && world.snakes.includes(other)) {
        other.voltStunTimer = Math.max(other.voltStunTimer || 0, slowDur);
        other.woundTimer = Math.max(other.woundTimer || 0, 1.5);
        if (evo >= 3) {
          stripTail(world, other, 1, caster.id, '#fb7185', '💥 裂波 ');
        }
      }
    }
  }
  for (const s of [...(world.structures || [])]) {
    if (!s || s.destroyed || s.team === casterTeam) continue;
    if (Math.hypot(s.x - caster.x, s.y - caster.y) <= radius + (s.r || 36)) {
      damageStructure(world, s, pulseDmg, caster.id, { ownerTeam: casterTeam });
      if (world.state !== 'playing') return;
    }
  }
  for (const camp of [...(world.neutrals || [])]) {
    if (!camp || !camp.alive) continue;
    if (Math.hypot(camp.x - caster.x, camp.y - caster.y) <= radius + (camp.r || 28)) {
      damageNeutral(world, camp, pulseDmg, caster.id, { ownerTeam: casterTeam });
    }
  }

  let clearedCount = 0;
  for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
    const bz = world.blazeZones[zi];
    if (bz.owner === caster.id || (bz.ownerTeam ?? world.getOwnerTeam(bz.owner)) === casterTeam) continue;
    if (Math.hypot(bz.x - caster.x, bz.y - caster.y) <= radius) {
      world.spawnBurst(bz.x, bz.y, '#fb923c', 6, 1, { shape: 'spark' });
      world.blazeZones.splice(zi, 1);
      clearedCount++;
    }
  }
  for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
    const ar = world.barrageArrows[ai];
    if (ar.owner === caster.id || (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) === casterTeam) continue;
    if (Math.hypot(ar.x - caster.x, ar.y - caster.y) <= radius) {
      world.spawnBurst(ar.x, ar.y, '#fda4af', 4, 1, { shape: 'spark' });
      world.barrageArrows.splice(ai, 1);
      clearedCount++;
    }
  }
  for (let di = world.decoys.length - 1; di >= 0; di--) {
    const dc = world.decoys[di];
    if (dc.owner === caster.id || (dc.team ?? world.getOwnerTeam(dc.owner)) === casterTeam) continue;
    if (Math.hypot(dc.x - caster.x, dc.y - caster.y) <= radius) {
      destroyDecoy(world, di, '#fb7185');
      clearedCount++;
    }
  }
  if (evo >= 1 && clearedCount > 0) {
    refundCasterCd(caster, Math.min(3.0, clearedCount * 0.35));
  }

  const allyHeal = SKILL_CONFIG.pulseAllyHeal || 8;
  forEachAllyInRadius(world, caster.x, caster.y, casterTeam, Math.max(260, radius), (ally) => {
    if (ally !== caster) {
      ally.voltStunTimer = 0;
      healSnake(world, ally, allyHeal, '#4ade80', caster);
      refundCasterCd(ally, evo >= 2 ? 1.3 : 0.8);
      world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, '#fda4af', 'blessing', 0.28);
    }
  });
}

export function stepGhostSiphon(world, snake, dt) {
  snake.ghostSiphonCd = Math.max(0, (snake.ghostSiphonCd || 0) - dt);
  if (snake.ghostSiphonCd > 0) return;

  const casterTeam = snake.team ?? TEAM_RED;
  const hitR = HEAD_R + 14;
  const hitR2 = hitR * hitR;

  let phasedTarget = null;
  for (let i = 0; i < world.snakes.length; i++) {
    const other = world.snakes[i];
    if (!other || other === snake || (other.team ?? TEAM_RED) === casterTeam || isSnakeIntangible(other)) continue;
    let touches = false;
    const dx = snake.x - other.x;
    const dy = snake.y - other.y;
    if (Math.abs(dx) <= hitR && Math.abs(dy) <= hitR && dx * dx + dy * dy <= hitR2) {
      touches = true;
    } else if (other.body) {
      for (let k = 0; k < other.body.length; k++) {
        const bx = snake.x - other.body[k].x;
        const by = snake.y - other.body[k].y;
        if (Math.abs(bx) <= hitR && Math.abs(by) <= hitR && bx * bx + by * by <= hitR2) {
          touches = true;
          break;
        }
      }
    }
    if (touches) {
      phasedTarget = other;
      break;
    }
  }
  if (!phasedTarget) return;

  const tier = getSnakeTier(snake);
  const evo = tier.evoStage || 0;
  snake.ghostSiphonCd = tier.ghostSiphonCd || SKILL_CONFIG.ghostSiphonCd || 0.65;
  const siphonDmg = Math.round(13 + evo * 2);
  world.addVfxArc?.(phasedTarget.x, phasedTarget.y, snake.x, snake.y, '#10b981', 'siphon', 0.30);
  const res = damageSnake(world, phasedTarget, siphonDmg, snake.id, '被幽影穿刺收割', { color: '#10b981', mode: 'cut' });
  if (world.state !== 'playing') return;
  if (!res.killed && !res.blocked && world.snakes.includes(phasedTarget)) {
    phasedTarget.woundTimer = Math.max(phasedTarget.woundTimer || 0, 2.5);
  }

  const stripCount = evo >= 1 ? 2 : 1;
  const stripped = world.snakes.includes(phasedTarget)
    ? stripTail(world, phasedTarget, stripCount, snake.id, '#10b981', '👻 汲能 ')
    : 0;
  if (stripped === 0) {
    growSnake(world, snake, 1, 2);
  }
  if (evo >= 3 && world.snakes.includes(phasedTarget) && (phasedTarget.shieldTimer || 0) <= 0) {
    phasedTarget.voltStunTimer = Math.max(phasedTarget.voltStunTimer || 0, 0.7);
  }

  let totalCdGain = 0;
  if ((snake._ghostSiphonRefunds || 0) < 2) {
    const cdGain = tier.ghostCdRefund || SKILL_CONFIG.ghostSiphonCdRefund || 0.5;
    const rawGain = cdGain + (evo >= 2 ? 0.25 : 0) + (evo >= 3 ? 0.25 : 0);
    totalCdGain = Math.min(1.0, rawGain);
    snake._ghostSiphonRefunds = (snake._ghostSiphonRefunds || 0) + 1;
    refundCasterCd(snake, totalCdGain, 2);
  }
  if (snake.id === world.localSnakeId) {
    world.pushSound('graze');
    const cdTxt = totalCdGain > 0 ? ` · -${totalCdGain.toFixed(1)}s Q/E` : '';
    world.addPopup(snake.x, snake.y - 18, `👻 穿身汲能 +1星能${cdTxt}`, '#6ee7b7', 1.0, 0.9);
  }
  world.spawnBurst(snake.x, snake.y, '#10b981', 10, 1, { shape: 'shard', secondary: '#a7f3d0' });
}

export function applyTacticalBuff(world, target, sk, caster = null) {
  if (!target) return;
  if (sk.speedDur > 0) target.hasteTimer = Math.max(target.hasteTimer || 0, sk.speedDur);
  if (sk.ghostDur > 0) target.ghostTimer = Math.max(target.ghostTimer || 0, sk.ghostDur);
  if (sk.shieldDur > 0) {
    const shieldBonus = CORE_MODULES[target.coreMod]?.shieldBonus || 0;
    target.shieldTimer = Math.max(target.shieldTimer || 0, sk.shieldDur + shieldBonus);
    target.shieldCharges = Math.max(target.shieldCharges || 0, 1);
  }
  if (sk.clearStun) target.voltStunTimer = 0;
  if (sk.cdRefund > 0) {
    const excludeSlot = target === caster && Number.isInteger(sk.slot) ? sk.slot : -1;
    refundCasterCd(target, sk.cdRefund, excludeSlot);
  }
  if (sk.growth > 0) {
    growSnake(world, target, sk.growth, 3);
  }
  if (sk.healHp > 0) {
    const gained = healSnake(world, target, sk.healHp, '#4ade80', caster);
    if (gained > 0 && world?.spawnBurst) {
      world.spawnBurst(target.x, target.y, '#4ade80', 5, 1, { shape: 'cross', secondary: '#bbf7d0' });
    }
  }
}

export function blastOpposingRadius(world, cx, cy, ownerId, team, opts = {}, caster = null) {
  const r = opts.radius || 210;
  const push = opts.push || 95;
  const slowDur = opts.slowDur || 0.6;
  const stripSegs = opts.stripSegs || 0;
  const drainCd = opts.drainCd || 0;
  const woundDur = opts.woundDur || 0;
  const dmg = opts.dmg || 0;
  const col = opts.color || '#7dd3fc';
  const style = opts.style || 'ring';
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(cx, cy, r, col, style, { radius: 14, alpha: 0.92 });
  } else {
    world.shockwaves.push({ x: cx, y: cy, radius: 14, maxRadius: r, color: col, style, alpha: 0.92 });
  }
  const burstShape = (style === 'frost' || style === 'shadow') ? 'shard' : 'spark';
  world.spawnBurst(cx, cy, col, 14, 1, { shape: burstShape });

  const hitSet = opts.hitSet || null;
  const repeatMult = opts.repeatDmgMult ?? 0.4;
  const r2 = r * r;
  for (const other of [...world.snakes]) {
    if (!world.snakes.includes(other) || other.id === ownerId || (other.team ?? TEAM_RED) === team || isSnakeIntangible(other)) continue;
    const dx = other.x - cx;
    const dy = other.y - cy;
    if (dx * dx + dy * dy <= r2) {
      const isRepeat = Boolean(hitSet && hitSet.has(other.id));
      if (hitSet) hitSet.add(other.id);
      const effDmg = isRepeat ? Math.max(1, Math.round(dmg * repeatMult)) : dmg;
      const effStrip = isRepeat ? 0 : stripSegs;
      if (push > 0 && !isRepeat) queuePulseKnockback(other, { x: cx, y: cy }, push, r, ownerId);
      if (effDmg > 0) {
        const res = damageSnake(world, other, effDmg, ownerId, `${opts.icon || '💥'} 被技能冲击击杀`, {
          color: col,
          mode: 'cut',
          ownerTeam: team,
          shieldLabel: '🛡️ 护盾抵挡技能冲击!',
        });
        if (world.state !== 'playing') return;
        if (!res.killed && !res.blocked && world.snakes.includes(other)) {
          if (slowDur > 0) other.voltStunTimer = Math.max(other.voltStunTimer || 0, slowDur);
          if (woundDur > 0) other.woundTimer = Math.max(other.woundTimer || 0, woundDur);
          if (drainCd > 0 && !isRepeat) delayCasterCd(other, drainCd);
          if (effStrip > 0) stripTail(world, other, effStrip, ownerId, col, `${opts.icon || '💥'} `);
        }
      } else if ((other.shieldTimer || 0) <= 0) {
        if (slowDur > 0) other.voltStunTimer = Math.max(other.voltStunTimer || 0, slowDur);
        if (woundDur > 0) other.woundTimer = Math.max(other.woundTimer || 0, woundDur);
        if (drainCd > 0 && !isRepeat) delayCasterCd(other, drainCd);
        if (effStrip > 0) stripTail(world, other, effStrip, ownerId, col, `${opts.icon || '💥'} `);
      }
    }
  }
  if (dmg > 0) {
    for (const s of [...(world.structures || [])]) {
      if (!s || s.destroyed || s.team === team) continue;
      if (hitSet && hitSet.has(s.id)) continue;
      const sr = r + (s.r || 36);
      const dx = s.x - cx;
      const dy = s.y - cy;
      if (dx * dx + dy * dy <= sr * sr) {
        if (hitSet) hitSet.add(s.id);
        damageStructure(world, s, dmg, ownerId, { ownerTeam: team });
        if (world.state !== 'playing') return;
      }
    }
    for (const camp of [...(world.neutrals || [])]) {
      if (!camp || !camp.alive) continue;
      if (hitSet && hitSet.has(camp.id)) continue;
      const cr = r + (camp.r || 28);
      const dx = camp.x - cx;
      const dy = camp.y - cy;
      if (dx * dx + dy * dy <= cr * cr) {
        if (hitSet) hitSet.add(camp.id);
        damageNeutral(world, camp, dmg, ownerId, { ownerTeam: team });
      }
    }
  }

  let cleared = 0;
  if (opts.clearArrows && world.barrageArrows) {
    for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
      const ar = world.barrageArrows[ai];
      if ((ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) === team) continue;
      if (Math.hypot(ar.x - cx, ar.y - cy) <= r) {
        world.spawnBurst(ar.x, ar.y, 1, 4);
        world.barrageArrows.splice(ai, 1);
        cleared++;
      }
    }
  }
  if (opts.clearHazards) {
    for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
      const bz = world.blazeZones[zi];
      if ((bz.ownerTeam ?? world.getOwnerTeam(bz.owner)) === team) continue;
      if (Math.hypot(bz.x - cx, bz.y - cy) <= r) {
        world.spawnBurst(bz.x, bz.y, 0, 5);
        world.blazeZones.splice(zi, 1);
        cleared++;
      }
    }
    for (let di = world.decoys.length - 1; di >= 0; di--) {
      const dc = world.decoys[di];
      if ((dc.team ?? world.getOwnerTeam(dc.owner)) === team) continue;
      if (Math.hypot(dc.x - cx, dc.y - cy) <= r) {
        destroyDecoy(world, di, col);
        cleared++;
      }
    }
  }
  if (opts.hazardCdRefund > 0 && cleared > 0 && caster) {
    const cdSave = Math.min(3.5, cleared * opts.hazardCdRefund);
    forEachAllyInRadius(world, cx, cy, team, opts.teamRadius || r, (ally) => {
      refundCasterCd(ally, cdSave);
    });
  }
}

export function findAutoAimAngle(world, caster, maxRange = 580, projSpeed = 0) {
  if (!world || !caster) return caster?.angle || 0;
  const sx = caster.x;
  const sy = caster.y;
  const fallback = Number.isFinite(caster.targetAngle) ? caster.targetAngle : (caster.angle || 0);
  const casterTeam = caster.team ?? TEAM_BLUE;
  let bestDist = maxRange + 80;
  let bestAngle = fallback;
  for (const target of world.snakes) {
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
  const tier = snake ? getSnakeTier(snake) : { scale: 1 };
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
      const spread = (SKILL_CONFIG.barrageSpread || 0.24) * Math.max(1, count - 1) + 0.16;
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

export function executeTacticalSkill(world, caster, sk, aimAngle = null) {
  if (!world || !caster || !sk) return;
  const tier = getSnakeTier(caster);
  const evo = tier.evoStage || 0;
  const col = sk.color || '#38bdf8';
  const kind = sk.kind;
  const team = caster.team ?? TEAM_BLUE;
  const ownerId = caster.id;
  const hasDash = (sk.dashDist || 0) > 0;
  const isDirectional = kind === 'volley' || kind === 'shadow_step' || hasDash;
  const aimProjSpeed = kind === 'volley' ? (sk.speed || SKILL_CONFIG.barrageSpeed || 740) : 0;
  const rangeHint = Math.round((sk.range || sk.dashDist || 540) * tier.scale);
  let baseAngle = isDirectional
    ? (Number.isFinite(aimAngle) ? aimAngle : findAutoAimAngle(world, caster, rangeHint, aimProjSpeed))
    : (caster.angle || 0);
  if (Number.isFinite(aimAngle) && kind === 'volley' && caster.kind !== 'bot') {
    baseAngle = applyMagneticAimAssist(world, caster, baseAngle, rangeHint, aimProjSpeed);
  }
  caster.castAnimTimer = 0.22;
  if (isDirectional) {
    caster.angle = baseAngle;
    caster.targetAngle = baseAngle;
    caster.dirX = Math.cos(baseAngle);
    caster.dirY = Math.sin(baseAngle);
  }
  world.addCastFlare?.(caster.x, caster.y, col, isDirectional ? baseAngle : null, hasDash ? 'dash' : kind);
  if (hasDash) {
    triggerUnitDash(world, caster, baseAngle, sk.dashDist, sk.dashDur || 0.18, { wallPass: Boolean(sk.wallPass) });
  }

  if (kind === 'volley') {
    const count = sk.id === 'barrage_q' ? (tier.barrageCount || sk.count || 3) : (sk.count || 1);
    const spread = sk.spread || 0.24;
    const maxRange = Math.round((sk.range || 540) * tier.scale);
    const half = (count - 1) * 0.5;
    const ox = clamp(caster.x + Math.cos(baseAngle) * (HEAD_R + 8), 20, WORLD_W - 20);
    const oy = clamp(caster.y + Math.sin(baseAngle) * (HEAD_R + 8), 20, WORLD_H - 20);
    const ownerIdx = caster.playerId >= 0 ? caster.playerId : 15;

    for (let k = 0; k < count; k++) {
      const ang = normalizeAngle(baseAngle + (k - half) * spread);
      world.barrageArrows.push({
        x: ox,
        y: oy,
        dirX: Math.cos(ang),
        dirY: Math.sin(ang),
        angle: ang,
        dist: 0,
        maxRange,
        speed: sk.speed || SKILL_CONFIG.barrageSpeed || 740,
        radius: sk.radius || SKILL_CONFIG.barrageRadius || 11,
        dmg: sk.dmg || SKILL_CONFIG.barrageDmg || 14,
        stripSegs: sk.stripSegs || 1,
        slowDur: sk.slowDur || 0.45,
        drainCd: sk.drainCd || 0,
        woundDur: sk.woundDur || 0,
        pierce: Boolean(sk.pierce),
        wallPierce: Boolean(sk.wallPierce),
        explosive: Boolean(sk.explosive),
        blastRadius: Math.round((sk.blastRadius || 96) * tier.scale),
        hitCdRefund: sk.hitCdRefund || 0,
        style: sk.style || 'arrow',
        pierceDecoy: evo >= 3,
        owner: ownerId,
        ownerIdx,
        ownerTeam: team,
        color: col,
      });
    }
    while (world.barrageArrows.length > 56) world.barrageArrows.shift();

    if (sk.teamRadius > 0 && (sk.teamSpeedDur > 0 || sk.cdRefund > 0 || sk.clearStun || sk.teamShieldDur > 0 || sk.teamGhostDur > 0 || sk.healHp > 0)) {
      forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), (ally) => {
        if (ally !== caster) {
          applyTacticalBuff(world, ally, {
            speedDur: sk.teamSpeedDur || 0,
            shieldDur: sk.teamShieldDur || 0,
            ghostDur: sk.teamGhostDur || 0,
            healHp: sk.healHp || 0,
            cdRefund: sk.cdRefund || 0,
            clearStun: Boolean(sk.clearStun),
          }, caster);
        }
      });
    }
    const local = world.getLocalSnake();
    if (caster.id === world.localSnakeId || (local && Math.hypot(caster.x - local.x, caster.y - local.y) < 750)) {
      world.pushSound('arrow');
    }
  } else if (kind === 'team_haste' || kind === 'team_shield') {
    const tR = Math.round((sk.teamRadius || 340) * tier.scale);
    const waveStyle = kind === 'team_shield' ? 'shield' : 'pulse';
    if (typeof world.addShockwave === 'function') {
      world.addShockwave(caster.x, caster.y, tR, col, waveStyle, { radius: 14, alpha: 0.88 });
    } else {
      world.shockwaves.push({ x: caster.x, y: caster.y, radius: 14, maxRadius: tR, color: col, style: waveStyle, alpha: 0.88 });
    }
    forEachAllyInRadius(world, caster.x, caster.y, team, tR, (ally) => {
      applyTacticalBuff(world, ally, sk, caster);
      if (ally !== caster) {
        world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, col, 'blessing', 0.32);
      }
    });
    if (sk.pulseRadius > 0) {
      blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
        radius: Math.round(sk.pulseRadius * tier.scale),
        push: sk.push || 80,
        slowDur: sk.slowDur || 0.6,
        dmg: sk.dmg || 0,
        drainCd: sk.drainCd || 0,
        woundDur: sk.woundDur || 0,
        color: col,
        style: sk.id === 'frenzy_q' ? 'emp' : 'pulse',
        icon: sk.icon,
      }, caster);
    }
  } else if (kind === 'emp_screen' || kind === 'pulse_slam' || kind === 'ice_nova') {
    const bR = Math.round((sk.radius || 230) * tier.scale);
    const blastStyle = kind === 'ice_nova' ? 'frost' : kind === 'emp_screen' ? 'emp' : 'pulse';
    blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
      radius: bR,
      push: sk.push || 90,
      slowDur: sk.slowDur || 0.7,
      dmg: sk.dmg || 0,
      stripSegs: sk.stripSegs || 0,
      drainCd: sk.drainCd || 0,
      woundDur: sk.woundDur || 0,
      clearArrows: Boolean(sk.clearArrows || sk.clearHazards),
      clearHazards: Boolean(sk.clearHazards),
      hazardCdRefund: sk.hazardCdRefund || 0,
      teamRadius: sk.teamRadius || bR,
      color: col,
      style: blastStyle,
      icon: sk.icon,
    }, caster);
    if ((sk.cdRefund > 0 || sk.clearStun || sk.teamShieldDur > 0 || sk.teamSpeedDur > 0 || sk.healHp > 0) && sk.teamRadius) {
      forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), (ally) => {
        applyTacticalBuff(world, ally, {
          cdRefund: sk.cdRefund || 0,
          clearStun: Boolean(sk.clearStun),
          shieldDur: sk.teamShieldDur || 0,
          speedDur: sk.teamSpeedDur || 0,
          healHp: sk.healHp || 0,
          slot: sk.slot,
        }, caster);
        if (ally !== caster) {
          world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, col, 'blessing', 0.28);
        }
      });
    }
  } else if (kind === 'dash_nova') {
    applyTacticalBuff(world, caster, {
      speedDur: sk.speedDur || 1.2,
      shieldDur: sk.shieldDur || 0,
      healHp: sk.healHp || 0,
      clearStun: Boolean(sk.clearStun),
      cdRefund: sk.cdRefund || 0,
      slot: sk.slot,
    }, caster);
    if (sk.teamRadius > 0 && (sk.teamSpeedDur > 0 || sk.cdRefund > 0 || sk.clearStun)) {
      forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), (ally) => {
        if (ally !== caster) {
          applyTacticalBuff(world, ally, {
            speedDur: sk.teamSpeedDur || 0,
            cdRefund: sk.cdRefund || 0,
            clearStun: Boolean(sk.clearStun),
          }, caster);
          world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, col, 'blessing', 0.26);
        }
      });
    }
    blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
      radius: Math.round((sk.radius || 180) * tier.scale),
      push: sk.push || 120,
      slowDur: sk.slowDur || 0.6,
      dmg: sk.dmg || 0,
      stripSegs: sk.stripSegs || 0,
      drainCd: sk.drainCd || 0,
      woundDur: sk.woundDur || 0,
      clearHazards: Boolean(sk.clearHazards),
      clearArrows: true,
      color: col,
      style: sk.id === 'shield_q' ? 'shield' : 'pulse',
      icon: sk.icon,
    }, caster);
  } else if (kind === 'stealth_dash' || kind === 'stealth_mine') {
    applyTacticalBuff(world, caster, { ghostDur: sk.ghostDur || 1.3, speedDur: sk.speedDur || 1.2, healHp: sk.healHp || 0, cdRefund: sk.cdRefund || 0, clearStun: Boolean(sk.clearStun), slot: sk.slot }, caster);
    if (typeof world.addShockwave === 'function') {
      world.addShockwave(caster.x, caster.y, 88, col, 'shadow', { radius: 12, alpha: 0.85, decay: 2.4 });
    }
    world.spawnBurst(caster.x, caster.y, col, 10, 1, { shape: 'shard' });
    if (sk.teamRadius > 0 && (sk.teamSpeedDur > 0 || sk.clearStun || sk.cdRefund > 0)) {
      forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), (ally) => {
        if (ally !== caster) {
          applyTacticalBuff(world, ally, {
            speedDur: sk.teamSpeedDur || 0,
            cdRefund: sk.cdRefund || 0,
            clearStun: Boolean(sk.clearStun),
          }, caster);
          world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, col, 'blessing', 0.26);
        }
      });
    }
    if (sk.dropMine) {
      dropBlazeMine(world, { x: caster.x, y: caster.y }, ownerId, Math.round((sk.radius || 95) * tier.scale), SKILL_CONFIG.blazeProxRadius, 0, 0.75, team, sk.dmg || 30);
    }
  } else if (kind === 'mine_cluster') {
    applyTacticalBuff(world, caster, {
      speedDur: sk.speedDur || 1.4,
      shieldDur: sk.shieldDur || 0,
      healHp: sk.healHp || 0,
      clearStun: Boolean(sk.clearStun),
    }, caster);
    if (sk.teamRadius > 0 && (sk.teamSpeedDur > 0 || sk.clearStun)) {
      forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), (ally) => {
        if (ally !== caster) {
          applyTacticalBuff(world, ally, {
            speedDur: sk.teamSpeedDur || 0,
            clearStun: Boolean(sk.clearStun),
          }, caster);
          world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, col, 'blessing', 0.28);
        }
      });
    }
    if (sk.pulseRadius > 0) {
      blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
        radius: Math.round(sk.pulseRadius * tier.scale),
        push: sk.push || 95,
        slowDur: sk.slowDur || 0.5,
        dmg: sk.pulseDmg || 16,
        woundDur: 2.0,
        color: col,
        style: 'blaze',
        icon: sk.icon,
      }, caster);
    }
    const n = sk.mineCount || 3;
    const mR = Math.round((sk.radius || 96) * tier.scale);
    for (let m = 0; m < n; m++) {
      const a = normalizeAngle(baseAngle + (Math.PI * 2 * m) / n);
      const mx = clamp(caster.x + Math.cos(a) * 44, 60, WORLD_W - 60);
      const my = clamp(caster.y + Math.sin(a) * 44, 60, WORLD_H - 60);
      dropBlazeMine(world, { x: mx, y: my }, ownerId, mR, SKILL_CONFIG.blazeProxRadius, evo, sk.fuse || 0.72, team, sk.dmg || 28);
    }
  } else if (kind === 'shadow_step') {
    if (sk.slashRadius > 0) {
      blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
        radius: Math.round(sk.slashRadius * tier.scale),
        push: 65,
        slowDur: sk.slashSlow || 0.45,
        dmg: sk.slashDmg || 22,
        woundDur: sk.woundDur || 1.8,
        color: col,
        style: 'shadow',
        icon: sk.icon,
      }, caster);
    }
    applyTacticalBuff(world, caster, { ghostDur: sk.ghostDur || 1.15, speedDur: sk.speedDur || 0, healHp: sk.healHp || 0 }, caster);
    spawnDecoyFor(world, caster.x, caster.y, baseAngle, ownerId, sk.dur || 3.5, sk.decoySegs || 10, sk.decoyCount || 1, 1.25, evo, team);
  } else if (kind === 'shadow_blast') {
    applyTacticalBuff(world, caster, { speedDur: sk.speedDur || 1.2, healHp: sk.healHp || 0, clearStun: Boolean(sk.clearStun) }, caster);
    if (sk.teamRadius > 0 && (sk.teamGhostDur > 0 || sk.clearStun || sk.cdRefund > 0)) {
      forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), (ally) => {
        if (ally !== caster) {
          applyTacticalBuff(world, ally, {
            ghostDur: sk.teamGhostDur || 0,
            clearStun: Boolean(sk.clearStun),
            cdRefund: sk.cdRefund || 0,
          }, caster);
          world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, col, 'siphon', 0.30);
        }
      });
    }
    const sR = Math.round((sk.radius || 210) * tier.scale);
    const blastPts = [{ x: caster.x, y: caster.y }];
    for (let di = world.decoys.length - 1; di >= 0; di--) {
      if (world.decoys[di].owner === ownerId) {
        const dc = world.decoys[di];
        blastPts.push({ x: dc.x, y: dc.y });
        world.addVfxArc?.(caster.x, caster.y, dc.x, dc.y, col, 'siphon', 0.32);
        world.decoys.splice(di, 1);
      }
    }
    const hitSet = new Set();
    for (const bp of blastPts) {
      if (world.state !== 'playing') break;
      blastOpposingRadius(world, bp.x, bp.y, ownerId, team, {
        radius: sR,
        push: sk.push || 95,
        slowDur: sk.slowDur || 0.8,
        dmg: sk.dmg || 0,
        stripSegs: sk.stripSegs || 2,
        drainCd: sk.drainCd || 0,
        woundDur: sk.woundDur || 0,
        hitSet,
        repeatDmgMult: 0.55,
        color: col,
        style: 'shadow',
        icon: sk.icon,
      }, caster);
    }
  } else if (kind === 'gold_vault') {
    const gR = Math.round((sk.radius || 320) * tier.scale);
    forEachAllyInRadius(world, caster.x, caster.y, team, Math.round((sk.teamRadius || gR) * tier.scale), (ally) => {
      applyTacticalBuff(world, ally, {
        cdRefund: sk.cdRefund || 0.9,
        growth: sk.growth || 2,
        healHp: sk.healHp || 0,
        clearStun: Boolean(sk.clearStun),
        slot: sk.slot,
      }, caster);
      if (ally !== caster) {
        world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, '#facc15', 'blessing', 0.34);
      }
    });
    blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
      radius: gR,
      push: sk.push || 80,
      slowDur: sk.slowDur || 0.65,
      dmg: sk.dmg || 0,
      drainCd: sk.drainCd || 0,
      woundDur: sk.woundDur || 0,
      color: col,
      style: 'gold',
      icon: sk.icon,
    }, caster);
  }

  if (caster.kind !== 'bot') {
    world.spawnBurst(caster.x, caster.y, col, 10, 1, { shape: 'spark' });
    if (caster.id === world.localSnakeId) {
      const sfx = hasDash
        ? 'dash'
        : kind === 'ice_nova'
          ? 'frost'
          : (kind === 'stealth_dash' || kind === 'stealth_mine' || kind === 'shadow_step' || kind === 'shadow_blast')
            ? 'ghost'
            : kind === 'mine_cluster'
              ? 'fire'
              : kind === 'emp_screen'
                ? 'emp'
                : kind === 'team_shield'
                  ? 'shieldBlock'
                  : kind === 'volley'
                    ? 'arrow'
                    : 'boost';
      world.pushSound(sfx);
      world.pushVibrate(10);
      world.addPopup(caster.x, caster.y - 18, `${sk.icon || '✨'} ${sk.name}!`, col, 1.12, 1.05);
    } else if (caster.playerId >= 0) {
      world.pushNetFx('kit', caster.playerId, caster.x, caster.y, sk.slot || 0);
    }
  }
}

export function applySkillToSnake(world, snake, skillId, aimAngle = null) {
  const meta = SKILL_TYPES[skillId];
  if (!meta || !snake) return;
  const tier = getSnakeTier(snake);
  let dur = meta.duration || 6.0;
  if (skillId === 'ghost') {
    dur = Number((dur * (1 + (tier.scale - 1) * 0.45)).toFixed(2));
    snake._ghostSiphonRefunds = 0;
    snake._ghostUltTimer = Math.max(snake._ghostUltTimer || 0, dur);
  } else if (skillId === 'decoy') {
    dur = Number((dur * (1 + (tier.scale - 1) * 0.9)).toFixed(2));
  } else if (skillId === 'frenzy' || skillId === 'greed') {
    dur = Number((dur * (1 + (tier.scale - 1) * 0.65)).toFixed(2));
  } else if (skillId === 'shield') {
    dur = Number((dur + (CORE_MODULES[snake.coreMod]?.shieldBonus || 0)).toFixed(2));
  }
  const timerKey = `${skillId}Timer`;
  const evo = tier.evoStage || 0;
  const isHuman = snake.kind !== 'bot';
  snake[timerKey] = isHuman ? Math.max(snake[timerKey] || 0, dur) : dur;
  snake.castAnimTimer = Math.max(snake.castAnimTimer || 0, 0.28);
  const isDirectionalUlt = skillId === 'barrage' || skillId === 'sniper' || skillId === 'decoy';
  if (isDirectionalUlt && Number.isFinite(aimAngle)) {
    snake.angle = aimAngle;
    snake.targetAngle = aimAngle;
    snake.dirX = Math.cos(aimAngle);
    snake.dirY = Math.sin(aimAngle);
  }
  world.addCastFlare?.(snake.x, snake.y, meta.color, (isDirectionalUlt && Number.isFinite(aimAngle)) ? aimAngle : null, skillId);

  if (skillId === 'shield') {
    snake.shieldCharges = Math.max(snake.shieldCharges || 0, tier.shieldCharges || 1);
    const sR = Math.round(280 * tier.scale);
    let nearestAlly = null;
    let bestD = Infinity;
    forEachAllyInRadius(world, snake.x, snake.y, snake.team, sR, (ally) => {
      if (ally === snake) return;
      const d = Math.hypot(ally.x - snake.x, ally.y - snake.y);
      if (d < bestD) { bestD = d; nearestAlly = ally; }
    });
    if (nearestAlly) {
      applyTacticalBuff(world, nearestAlly, { shieldDur: 3.0, clearStun: true }, snake);
      world.addVfxArc?.(snake.x, snake.y, nearestAlly.x, nearestAlly.y, '#f59e0b', 'blessing', 0.36);
    }
  } else if (skillId === 'frost') {
    if (evo >= 1) {
      snake.voltStunTimer = 0;
      refundCasterCd(snake, 1.0);
    }
    if (evo >= 3) emitFrostNova(world, snake);
  } else if (skillId === 'frenzy') {
    snake.frenzyZapCd = 0;
    applyTacticalBuff(world, snake, { shieldDur: 1.4, clearStun: true }, snake);
    forEachAllyInRadius(world, snake.x, snake.y, snake.team, Math.round(270 * tier.scale), (ally) => {
      if (ally !== snake) {
        applyTacticalBuff(world, ally, { speedDur: 2.5, healHp: 10, clearStun: true }, snake);
        world.addVfxArc?.(snake.x, snake.y, ally.x, ally.y, '#f43f5e', 'blessing', 0.32);
      }
    });
  } else if (skillId === 'greed') {
    snake.greedPulseCd = 0.05;
    if (evo >= 1) {
      const auraR = tier.greedAuraRadius || Math.round((SKILL_CONFIG.greedAuraRadius || 300) * tier.scale);
      forEachAllyInRadius(world, snake.x, snake.y, snake.team, auraR, (ally) => {
        ally.voltStunTimer = 0;
      });
    }
  } else if (skillId === 'pulse') {
    snake.pulseCd = 0;
  } else if (skillId === 'blaze') {
    snake.blazeDropCd = 0;
    applyTacticalBuff(world, snake, { shieldDur: 1.25, clearStun: true }, snake);
    blastOpposingRadius(world, snake.x, snake.y, snake.id, snake.team ?? TEAM_RED, {
      radius: Math.round(180 * tier.scale),
      push: 90,
      slowDur: 0.48,
      dmg: 18,
      woundDur: 2.2,
      color: '#f97316',
      style: 'blaze',
      icon: '🔥',
    }, snake);
  } else if (skillId === 'barrage') {
    snake.barrageCd = 0;
    if (Number.isFinite(aimAngle)) snake._ultAimAngle = aimAngle;
  } else if (skillId === 'sniper') {
    snake.sniperCd = 0;
    if (Number.isFinite(aimAngle)) snake._ultAimAngle = aimAngle;
  } else if (skillId === 'decoy') {
    const decoyAng = Number.isFinite(aimAngle) ? aimAngle : findAutoAimAngle(world, snake, 520);
    spawnDecoyFor(world, snake.x, snake.y, decoyAng, snake.id, dur, tier.decoySegs, tier.decoyCount || 2, tier.decoySpeedMult || 1, evo, snake.team);
    snake.ghostTimer = Math.max(snake.ghostTimer || 0, evo >= 3 ? 2.0 : 1.5);
    snake.hasteTimer = Math.max(snake.hasteTimer || 0, 1.8);
  }

  const ultStyleMap = {
    frost: 'frost',
    blaze: 'blaze',
    pulse: 'pulse',
    greed: 'gold',
    shield: 'shield',
    decoy: 'shadow',
    ghost: 'shadow',
    frenzy: 'emp',
    sniper: 'emp',
    barrage: 'ring',
  };
  const ultStyle = ultStyleMap[skillId] || 'ring';
  const ultShape = (skillId === 'frost' || skillId === 'decoy' || skillId === 'ghost') ? 'shard' : 'spark';
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(snake.x, snake.y, isHuman ? 128 : 96, meta.color, ultStyle, { radius: 14, alpha: isHuman ? 0.94 : 0.72 });
  } else {
    world.shockwaves.push({
      x: snake.x,
      y: snake.y,
      radius: 14,
      maxRadius: isHuman ? 128 : 96,
      color: meta.color,
      style: ultStyle,
      alpha: isHuman ? 0.94 : 0.72,
    });
  }
  world.spawnBurst(snake.x, snake.y, meta.color, isHuman ? 16 : 8, 1, { shape: ultShape });

  if (isHuman) {
    if (snake.id === world.localSnakeId) {
      const sfx = skillId === 'frost'
        ? 'frost'
        : (skillId === 'ghost' || skillId === 'decoy')
          ? 'ghost'
          : skillId === 'blaze'
            ? 'fire'
            : skillId === 'frenzy'
              ? 'emp'
              : skillId === 'shield'
                ? 'shieldBlock'
                : 'boost';
      world.pushSound(sfx);
      world.pushVibrate(14);
      world.addPopup(snake.x, snake.y - 18, `${meta.icon} ${meta.name} ${dur}s!`, meta.color, 1.22, 1.35);
    } else if (snake.playerId >= 0) {
      world.pushNetFx('skill', snake.playerId, snake.x, snake.y, Object.keys(SKILL_TYPES).indexOf(skillId));
    }
  }
}

export function activateHeroSkill(world, snake, slot = 2, aimAngle = null) {
  if (!world || world.state !== 'playing' || !snake) return false;
  const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
  const kit = getHeroKit(snake.heroIdx);
  const skillDef = kit?.[s];
  if (!skillDef) return false;
  if (!Array.isArray(snake.skillCooldowns)) snake.skillCooldowns = [0, 0, 0];
  const cdrMult = CORE_MODULES[snake.coreMod]?.cdrMult || 1;

  if (s === 2) {
    const skillId = skillDef.id;
    if (!SKILL_TYPES[skillId]) return false;
    if ((snake.skillCooldowns[2] || 0) > 0) return false;
    snake.skillBuffers[2] = 0;
    if (snake.skillBufferAims) snake.skillBufferAims[2] = null;
    snake.skillReadyTimers[2] = 0;
    snake.skillDeniedTimers[2] = 0;
    const cd = Number((getHeroSkillUltCooldown(snake) * cdrMult).toFixed(2));
    snake.skillCooldowns[2] = cd;
    if (snake.kind === 'bot') snake.abilityCooldown = cd;
    applySkillToSnake(world, snake, skillId, aimAngle);
    snake.spellbladeTimer = COMBAT_DEPTH_CONFIG.spellbladeDur || 3.0;
    if (snake.id === world.localSnakeId) world.pushSound?.('spellblade');
    return true;
  }

  if ((snake.skillCooldowns[s] || 0) > 0) return false;
  snake.skillBuffers[s] = 0;
  if (snake.skillBufferAims) snake.skillBufferAims[s] = null;
  snake.skillReadyTimers[s] = 0;
  snake.skillDeniedTimers[s] = 0;
  snake.skillCooldowns[s] = Number(((skillDef.cd || 6.0) * cdrMult).toFixed(2));
  executeTacticalSkill(world, snake, skillDef, aimAngle);
  snake.spellbladeTimer = COMBAT_DEPTH_CONFIG.spellbladeDur || 3.0;
  if (snake.id === world.localSnakeId) world.pushSound?.('spellblade');
  return true;
}

export function activateRecover(world, snake) {
  if (!world || !snake || world.state !== 'playing') return false;
  if ((snake.recoverCd || 0) > 0) return false;
  const cd = SKILL_CONFIG.recoverCd || 16.0;
  const instantHp = SKILL_CONFIG.recoverInstantHp || 28;
  const dur = SKILL_CONFIG.recoverDuration || 3.5;

  snake.recoverCd = cd;
  snake.recoverTimer = dur;
  snake.recoverReadyTimer = 0;
  snake.recoverDeniedTimer = 0;
  snake.voltStunTimer = 0;

  healSnake(world, snake, instantHp, '#4ade80');
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(snake.x, snake.y, 108, '#4ade80', 'heal', { radius: 14, alpha: 0.92, decay: 1.8 });
  } else {
    world.shockwaves.push({
      x: snake.x,
      y: snake.y,
      radius: 14,
      maxRadius: 108,
      color: '#4ade80',
      style: 'heal',
      alpha: 0.92,
    });
  }
  world.spawnBurst(snake.x, snake.y, '#4ade80', 12, 1, { shape: 'cross', secondary: '#bbf7d0' });

  if (snake.id === world.localSnakeId) {
    world.pushSound('heal');
    world.pushVibrate(10);
    world.addPopup(snake.x, snake.y - 24, `💚 恢复 +${instantHp} HP`, '#4ade80', 1.1, 1.05);
  }
  return true;
}

export function stepSnakeSkillTimers(world, snake, dt) {
  const wasFrost = (snake.frostTimer || 0) > 0;
  const wasGhost = (snake.ghostTimer || 0) > 0;
  const tier = getSnakeTier(snake);
  const evo = tier.evoStage || 0;
  const casterTeam = snake.team ?? TEAM_RED;

  for (const key of SKILL_TIMER_KEYS) {
    if (key === 'barrageTimer' || key === 'sniperTimer' || key === 'pulseTimer' || key === 'blazeTimer') continue;
    if (snake[key] > 0) snake[key] = Math.max(0, snake[key] - dt);
  }
  if (wasGhost && (snake.ghostTimer || 0) <= 0) {
    resolveObstacleCollision(snake, ARENA_OBSTACLES, { force: true });
    if (world?.structures) resolveStructureCollision(snake, world.structures, { force: true });
  }
  if ((snake._ghostUltTimer || 0) > 0) snake._ghostUltTimer = Math.max(0, snake._ghostUltTimer - dt);
  if ((snake.spellbladeTimer || 0) > 0) snake.spellbladeTimer = Math.max(0, snake.spellbladeTimer - dt);
  if (snake.voltStunTimer > 0) snake.voltStunTimer = Math.max(0, snake.voltStunTimer - dt);
  if ((snake.hitFlashTimer || 0) > 0) snake.hitFlashTimer = Math.max(0, snake.hitFlashTimer - dt);
  if ((snake.combatDelay || 0) > 0) snake.combatDelay = Math.max(0, snake.combatDelay - dt);
  if ((snake.castAnimTimer || 0) > 0) snake.castAnimTimer = Math.max(0, snake.castAnimTimer - dt);
  if ((snake.recentDamageTimer || 0) > 0) {
    snake.recentDamageTimer = Math.max(0, snake.recentDamageTimer - dt);
    if (snake.recentDamageTimer === 0) snake.recentHits = 0;
  }

  // Active Honor-of-Kings Recover HoT healing + MOBA Blue/Overlord regen (reduced by heavy wound)
  const woundHealMult = (snake.woundTimer || 0) > 0 ? (SKILL_CONFIG.woundHealMult || 0.55) : 1;
  if ((snake.recoverTimer || 0) > 0 && (snake.hp ?? 0) > 0 && (snake.maxHp || 0) > 0 && snake.hp < snake.maxHp) {
    const recRate = (SKILL_CONFIG.recoverTickHeal || 8) * woundHealMult;
    const prevHp = snake.hp;
    snake.hp = Math.min(snake.maxHp, snake.hp + recRate * dt);
    const healed = snake.hp - prevHp;
    if (healed > 0) {
      snake.healingDone = (snake.healingDone || 0) + healed;
      if (Number.isInteger(snake.heroIdx)) {
        const hst = world.getHeroStat?.(snake.team, snake.heroIdx) || world.heroStats?.[snake.heroIdx];
        if (hst) hst.healingDone = (hst.healingDone || 0) + healed;
      }
      if (snake.playerId >= 0 && world.duelStats?.[snake.playerId]) {
        world.duelStats[snake.playerId].healingDone = (world.duelStats[snake.playerId].healingDone || 0) + healed;
      }
    }
  }

  const buffRegen =
    ((snake.blueBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.blueRegen ?? 4) : 0) +
    ((snake.overlordBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.overlordRegen ?? 8) : 0);
  if (buffRegen > 0 && (snake.hp ?? 0) > 0 && (snake.maxHp || 0) > 0 && snake.hp < snake.maxHp) {
    snake.hp = Math.min(snake.maxHp, snake.hp + buffRegen * woundHealMult * dt);
  }

  const modRegenMult = CORE_MODULES[snake.coreMod]?.regenMult || 1;
  const regenRate = (SKILL_CONFIG.outOfCombatRegen || 7) * modRegenMult * woundHealMult;
  if ((snake.combatDelay || 0) <= 0 && (snake.hp ?? 0) > 0 && (snake.maxHp || 0) > 0 && snake.hp < snake.maxHp) {
    snake.hp = Math.min(snake.maxHp, snake.hp + regenRate * dt);
  }
  if ((snake.shieldTimer || 0) <= 0) snake.shieldCharges = 0;

  if (wasFrost && (snake.frostTimer || 0) === 0 && evo >= 3) {
    emitFrostNova(world, snake);
  }
  if (snake.frostTimer > 0 && evo >= 2 && world.barrageArrows && world.barrageArrows.length > 0) {
    const fR = Math.round(SKILL_CONFIG.frostRadius * tier.scale);
    const fR2 = fR * fR;
    for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
      const ar = world.barrageArrows[ai];
      const dx = ar.x - snake.x;
      const dy = ar.y - snake.y;
      if (ar.owner !== snake.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== casterTeam &&
          dx * dx + dy * dy <= fR2) {
        world.spawnBurst(ar.x, ar.y, '#7dd3fc', 5, 1, { shape: 'shard' });
        world.barrageArrows.splice(ai, 1);
      }
    }
  }
  if (snake.frenzyTimer > 0) {
    if (evo >= 2 && world.barrageArrows && world.barrageArrows.length > 0) {
      for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
        const ar = world.barrageArrows[ai];
        const dx = ar.x - snake.x;
        const dy = ar.y - snake.y;
        if (ar.owner !== snake.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== casterTeam &&
            dx * dx + dy * dy <= 22500) {
          world.spawnBurst(ar.x, ar.y, '#f43f5e', 5, 1, { shape: 'spark' });
          world.barrageArrows.splice(ai, 1);
        }
      }
    }
    snake.frenzyZapCd = Math.max(0, (snake.frenzyZapCd || 0) - dt);
    if (snake.frenzyZapCd <= 0) {
      snake.frenzyZapCd = 1.35;
      let bestOpp = null;
      let bestD2 = 195 * 195;
      for (const other of world.snakes) {
        if (!other || other === snake || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
        if (world.isSnakeStealthedFrom?.(other, casterTeam)) continue;
        const dx = other.x - snake.x;
        const dy = other.y - snake.y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestD2) {
          bestD2 = d2;
          bestOpp = other;
        }
      }
      if (bestOpp) {
        world.addVfxArc?.(snake.x, snake.y, bestOpp.x, bestOpp.y, '#f43f5e', 'lightning', 0.28);
        world.spawnBurst(bestOpp.x, bestOpp.y, '#f43f5e', 6, 1, { shape: 'spark', secondary: '#fef08a' });
        if (typeof world.addShockwave === 'function') {
          world.addShockwave(bestOpp.x, bestOpp.y, 70, '#f43f5e', 'emp', { radius: 10, alpha: 0.7, decay: 2.8 });
        } else {
          world.shockwaves.push({ x: snake.x, y: snake.y, radius: 14, maxRadius: 195, color: '#f43f5e', style: 'emp', alpha: 0.6 });
        }
        damageSnake(world, bestOpp, 12 + evo * 2, snake.id, '被极速电弧击杀', { color: '#f43f5e', mode: 'cut', ownerTeam: casterTeam });
        if (world.state !== 'playing' || !world.snakes.includes(snake)) return;
        healSnake(world, snake, 3, '#fb7185', snake);
      }
    }
  }

  if (snake.ghostTimer > 0 && (snake._ghostUltTimer || 0) > 0 && snake.ownSkill === 'ghost') {
    stepGhostSiphon(world, snake, dt);
    if (!world.snakes.includes(snake) || world.state !== 'playing') return;
  } else if (snake.ghostTimer <= 0 || (snake._ghostUltTimer || 0) <= 0) {
    snake.ghostSiphonCd = 0;
    if (snake.ghostTimer <= 0) snake._ghostSiphonRefunds = 0;
  }

  if (snake.barrageTimer > 0) {
    snake.barrageTimer = Math.max(0, snake.barrageTimer - dt);
    snake.barrageCd = (snake.barrageCd || 0) - dt;
    if (snake.barrageCd <= 0) {
      snake.barrageCd = tier.barrageCd || SKILL_CONFIG.barrageCd;
      fireBarrageSalvo(world, snake);
    }
  }
  if (snake.sniperTimer > 0) {
    snake.sniperTimer = Math.max(0, snake.sniperTimer - dt);
    snake.sniperCd = (snake.sniperCd || 0) - dt;
    if (snake.sniperCd <= 0) {
      snake.sniperCd = tier.sniperCd || SKILL_CONFIG.sniperCd;
      queueSniperShot(world, snake);
    }
  }
  if (snake.pulseTimer > 0) {
    snake.pulseTimer = Math.max(0, snake.pulseTimer - dt);
    snake.pulseCd = (snake.pulseCd || 0) - dt;
    if (snake.pulseCd <= 0) {
      snake.pulseCd = tier.pulseCd || SKILL_CONFIG.pulseCd;
      emitPulseWave(world, snake);
      if (!world.snakes.includes(snake) || world.state !== 'playing') return;
    }
  }
  if (snake.blazeTimer > 0) {
    snake.blazeTimer = Math.max(0, snake.blazeTimer - dt);
    snake.blazeDropCd = (snake.blazeDropCd || 0) - dt;
    if (snake.blazeDropCd <= 0) {
      snake.blazeDropCd = tier.blazeDropCd || SKILL_CONFIG.blazeDropCd;
      const tail = (snake.body && snake.body[snake.body.length - 1]) || snake;
      const mineR = Math.round(SKILL_CONFIG.blazeRadius * tier.scale);
      const mineProx = Math.round((SKILL_CONFIG.blazeProxRadius || 42) * (1 + (tier.scale - 1) * 0.5));
      if (tier.blazePair) {
        const px = -Math.sin(snake.angle) * 24;
        const py = Math.cos(snake.angle) * 24;
        dropBlazeMine(world, { x: clamp(tail.x + px, 50, WORLD_W - 50), y: clamp(tail.y + py, 50, WORLD_H - 50) }, snake.id, mineR, mineProx, evo, SKILL_CONFIG.blazeFuse, casterTeam);
        dropBlazeMine(world, { x: clamp(tail.x - px, 50, WORLD_W - 50), y: clamp(tail.y - py, 50, WORLD_H - 50) }, snake.id, mineR, mineProx, evo, SKILL_CONFIG.blazeFuse, casterTeam);
      } else {
        dropBlazeMine(world, tail, snake.id, mineR, mineProx, evo, SKILL_CONFIG.blazeFuse, casterTeam);
      }
    }
  }
  if (snake.greedTimer > 0) {
    snake.greedPulseCd = (snake.greedPulseCd || 0) - dt;
    if (snake.greedPulseCd <= 0) {
      snake.greedPulseCd = tier.greedPulseInterval || SKILL_CONFIG.greedPulseInterval || 1.5;
      const auraR = tier.greedAuraRadius || Math.round((SKILL_CONFIG.greedAuraRadius || 340) * tier.scale);
      const pGrowth = tier.greedPulseGrowth || SKILL_CONFIG.greedPulseGrowth || 1;
      const pRefund = tier.greedCdRefund || SKILL_CONFIG.greedPulseCdRefund || 0.5;
      const pHeal = SKILL_CONFIG.greedPulseHeal || 14;
      if (typeof world.addShockwave === 'function') {
        world.addShockwave(snake.x, snake.y, auraR, '#facc15', 'gold', { radius: 18, alpha: 0.55, decay: 1.8 });
      } else {
        world.shockwaves.push({ x: snake.x, y: snake.y, radius: 18, maxRadius: auraR, color: '#facc15', style: 'gold', alpha: 0.55 });
      }
      forEachAllyInRadius(world, snake.x, snake.y, casterTeam, auraR, (ally) => {
        growSnake(world, ally, pGrowth, 3);
        const gained = healSnake(world, ally, pHeal, '#4ade80', snake);
        refundCasterCd(ally, pRefund);
        if (ally !== snake) {
          world.addVfxArc?.(snake.x, snake.y, ally.x, ally.y, '#facc15', 'blessing', 0.30);
        }
        if (gained > 0) world.spawnBurst(ally.x, ally.y, '#4ade80', 4, 1, { shape: 'cross' });
      });
      if (evo >= 3) {
        blastOpposingRadius(world, snake.x, snake.y, snake.id, casterTeam, {
          radius: 220,
          push: 85,
          slowDur: 0.45,
          dmg: 14,
          stripSegs: 1,
          color: '#facc15',
          style: 'gold',
          icon: '👑',
        }, snake);
      }
    }
  } else {
    snake.greedPulseCd = 0;
  }
}
