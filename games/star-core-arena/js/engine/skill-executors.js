import {
  CORE_MODULES,
  HEAD_R,
  SKILL_CONFIG,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { isSameTeam } from '../core/roster.js';
import {
  applyMagneticAimAssist,
  findAutoAimAngle,
  isSnakeIntangible,
} from '../core/skill-targeting.js';
import {
  getSnakeTier,
  queuePulseKnockback,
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
import { destroyDecoy, dropBlazeMine, spawnDecoyFor } from './hazards.js';
import { damageNeutral, damageStructure } from './objectives.js';

export function emitShockwave(world, x, y, maxRadius, color, style = 'ring', opts = {}) {
  if (!world) return;
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(x, y, maxRadius, color, style, opts);
  } else if (Array.isArray(world.shockwaves)) {
    world.shockwaves.push({
      x,
      y,
      radius: opts.radius ?? 14,
      maxRadius,
      color,
      style,
      alpha: opts.alpha ?? 0.9,
      ...(opts.decay != null ? { decay: opts.decay } : {}),
      ...(opts.speed != null ? { speed: opts.speed } : {}),
    });
  }
}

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
  const r2 = radius * radius;
  for (const snake of world.snakes) {
    if (!snake || snake.dead || (snake.team ?? TEAM_RED) !== team) continue;
    const dx = snake.x - cx;
    const dy = snake.y - cy;
    if (dx * dx + dy * dy <= r2) {
      fn(snake);
    }
  }
}

export function emitFrostNova(world, caster) {
  if (!world || !caster) return;
  const fR = getFrostRadius(caster);
  emitShockwave(world, caster.x, caster.y, fR, '#38bdf8', 'frost', { radius: 18, alpha: 0.94, decay: 1.8 });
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

  emitShockwave(world, caster.x, caster.y, radius, '#fb7185', 'pulse', { radius: 18, alpha: 0.94, decay: 2.0 });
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
    if (!dc || dc.owner === caster.id || (dc.team ?? world.getOwnerTeam(dc.owner)) === casterTeam) continue;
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
  emitShockwave(world, cx, cy, r, col, style, { radius: 14, alpha: 0.92 });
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
      // Destroying one decoy can set off a shield which removes several others.
      if (!dc || (dc.team ?? world.getOwnerTeam(dc.owner)) === team) continue;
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
    emitShockwave(world, caster.x, caster.y, tR, col, waveStyle, { radius: 14, alpha: 0.88 });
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
    emitShockwave(world, caster.x, caster.y, 88, col, 'shadow', { radius: 12, alpha: 0.85, decay: 2.4 });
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
  emitShockwave(world, snake.x, snake.y, isHuman ? 128 : 96, meta.color, ultStyle, { radius: 14, alpha: isHuman ? 0.94 : 0.72 });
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
