import {
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  MIN_SURVIVE_SEGS,
  RAINBOW,
  ROLE_BASIC_ATTACK,
  SEG_SPACING,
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
import { clamp, normalizeAngle } from '../core/math.js';
import { isSameTeam } from '../core/roster.js';
import {
  getHeroSkillUltCooldown,
  getSnakeTier,
  isSnakeIntangible,
  queuePulseKnockback,
  resetSnakeTrail,
  syncBodyToTrail,
} from './snake.js';
import {
  damageSnake,
  delayCasterCd,
  getMineHit,
  growSnake,
  healSnake,
  refundCasterCd,
  severSnakeByMine,
  stripTail,
} from './combat.js';
import { fireBarrageSalvo, queueSniperShot } from './projectiles.js';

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
    if (!caster || caster === target || (caster.frostTimer || 0) <= 0) continue;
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
    if (!snake || (snake.team ?? TEAM_RED) !== team) continue;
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
  world.spawnBurst(caster.x, caster.y, '#7dd3fc', 16, 1, { shape: 'shard', secondary: '#e0f2fe' });
  for (const target of world.snakes) {
    if (!target || target === caster || isSameTeam(caster, target) || isSnakeIntangible(target)) continue;
    if (Math.hypot(target.x - caster.x, target.y - caster.y) <= fR) {
      target.voltStunTimer = Math.max(target.voltStunTimer || 0, 0.8);
      delayCasterCd(target, 1.0);
    }
  }
}

export function spawnDecoyFor(
  world,
  x,
  y,
  angle,
  ownerId,
  duration,
  segCount = SKILL_CONFIG.decoySegs || 10,
  count = 2,
  speedMult = 1.0,
  evoStage = 0,
  forcedTeam = null
) {
  const nCount = Math.max(1, count || 2);
  const spread = SKILL_CONFIG.decoySpread || 0.32;
  const turnRateMag = SKILL_CONFIG.decoyTurnRate || 0.48;
  const minB = HEAD_R + 12;
  const maxX = WORLD_W - HEAD_R - 12;
  const maxY = WORLD_H - HEAD_R - 12;
  const clampX = (v) => clamp(v, minB, maxX);
  const clampY = (v) => clamp(v, minB, maxY);
  const mults = nCount >= 4 ? [-1.35, -0.45, 0.45, 1.35] : nCount === 3 ? [-1, 0, 1] : nCount === 1 ? [0] : [-1, 1];
  const dcTeam = Number.isInteger(forcedTeam) ? forcedTeam : world.getOwnerTeam(ownerId);

  for (let mIdx = 0; mIdx < mults.length; mIdx++) {
    const turnSign = mults[mIdx];
    const dAngle = normalizeAngle(angle + turnSign * spread);
    const dx = clampX(x + Math.cos(dAngle) * 30);
    const dy = clampY(y + Math.sin(dAngle) * 30);
    world.decoys.push({
      x: dx,
      y: dy,
      angle: dAngle,
      turnRate: turnSign === 0 ? 0 : Math.sign(turnSign) * turnRateMag,
      speedMult,
      evoStage,
      solid: true,
      owner: ownerId,
      team: dcTeam,
      life: duration,
      maxLife: duration,
      trail: null,
      body: [],
    });
  }
  while (world.decoys.length > 20) world.decoys.shift();
}

export function destroyDecoy(world, idx, color = '#818cf8', excludeSnakeId = null) {
  const dc = world.decoys[idx];
  if (!dc) return null;
  world.decoys.splice(idx, 1);
  const evo = dc.evoStage || 0;
  const blastR = evo >= 2 ? 125 : 115;
  world.spawnBurst(dc.x, dc.y, color || '#818cf8', 14, 1, { shape: 'shard', secondary: '#e0e7ff' });
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(dc.x, dc.y, blastR, color || '#818cf8', 'shadow', { radius: 12, alpha: 0.9, decay: 2.1 });
  } else {
    world.shockwaves.push({ x: dc.x, y: dc.y, radius: 12, maxRadius: blastR, color, style: 'shadow', alpha: 0.9 });
  }
  const dcTeam = dc.team ?? world.getOwnerTeam(dc.owner);
  const shardDmg = 20 + evo * 3;
  const blastR2 = blastR * blastR;
  let hitAny = false;
  for (const target of [...world.snakes]) {
    if (!world.snakes.includes(target)) continue;
    if (excludeSnakeId && target.id === excludeSnakeId) continue;
    if (target.id === dc.owner || (target.team ?? TEAM_RED) === dcTeam || isSnakeIntangible(target)) continue;
    const dx = target.x - dc.x;
    const dy = target.y - dc.y;
    if (dx * dx + dy * dy <= blastR2) {
      hitAny = true;
      if (evo >= 2) {
        queuePulseKnockback(target, dc, 82, blastR, dc.owner);
      }
      const res = damageSnake(world, target, shardDmg, dc.owner, '被幻影碎刃击杀', {
        color: color || '#818cf8',
        mode: 'cut',
        ownerTeam: dcTeam,
      });
      if (world.state !== 'playing') return dc;
      if (!res.killed && !res.blocked && world.snakes.includes(target)) {
        target.voltStunTimer = Math.max(target.voltStunTimer || 0, evo >= 2 ? 0.65 : 0.45);
      }
    }
  }
  if (evo >= 2) {
    const owner = world.getSnakeById(dc.owner);
    if (owner) growSnake(world, owner, 1, 2);
  } else if (hitAny) {
    const owner = world.getSnakeById(dc.owner);
    if (owner) refundCasterCd(owner, 0.35, 2);
  }
  return dc;
}

export function dropBlazeMine(
  world,
  tail,
  ownerId,
  radius = SKILL_CONFIG.blazeRadius,
  proxR = SKILL_CONFIG.blazeProxRadius,
  evoStage = 0,
  fuse = SKILL_CONFIG.blazeFuse,
  forcedTeam = null,
  dmg = SKILL_CONFIG.blazeDmg || 30
) {
  const ownerTeam = Number.isInteger(forcedTeam) ? forcedTeam : world.getOwnerTeam(ownerId);
  const fuseVal = fuse || SKILL_CONFIG.blazeFuse;
  world.blazeZones.push({
    x: tail.x,
    y: tail.y,
    r: radius,
    proxR,
    evoStage,
    dmg: dmg || 30,
    owner: ownerId,
    ownerTeam,
    fuse: fuseVal,
    maxFuse: fuseVal,
    life: fuseVal,
    maxLife: fuseVal,
  });
}

export function detonateBlazeMine(world, z) {
  if (!world || !z) return;
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(z.x, z.y, z.r, '#f97316', 'blaze', { radius: 16, alpha: 0.96, decay: 1.9, speed: 12 });
  } else {
    world.shockwaves.push({
      x: z.x,
      y: z.y,
      radius: 16,
      maxRadius: z.r,
      color: '#f97316',
      style: 'blaze',
      alpha: 0.96,
    });
  }
  world.spawnBurst(z.x, z.y, '#f97316', 20, 1, { shape: 'spark', secondary: '#fde047', speedMin: 95, speedSpan: 220 });

  const local = world.getLocalSnake();
  const d = local ? Math.hypot(z.x - local.x, z.y - local.y) : 9999;
  const intensity = z.owner === world.localSnakeId
    ? Math.max(d < 900 ? 0.25 : 0, 1 - d / 1150)
    : Math.max(0, 1 - d / 920);
  if (intensity >= 0.08) world.pushSound('explosion', intensity);
  if (intensity > 0.25) world.pushShake(Math.min(3.5, 3.5 * intensity), 0.14);
  world.pushNetFx('mine', -1, z.x, z.y);

  const mineEvo = z.evoStage || 0;
  const minSurvive = MIN_SURVIVE_SEGS;
  let mineHitEnemy = false;

  const zTeam = Number.isInteger(z.ownerTeam) ? z.ownerTeam : world.getOwnerTeam(z.owner);
  const baseDmg = (z.dmg || SKILL_CONFIG.blazeDmg || 30) + (mineEvo >= 3 ? 4 : 0);

  for (const target of [...world.snakes]) {
    if (!world.snakes.includes(target)) continue;
    if (z.excludeSnakeId && target.id === z.excludeSnakeId) continue;
    if (target.id === z.owner || (target.team ?? TEAM_RED) === zTeam || isSnakeIntangible(target)) continue;
    const hit = getMineHit(target, z);
    if (!hit.head && hit.cutIdx < 0) continue;
    mineHitEnemy = true;
    const dmg = hit.head ? Math.round(baseDmg * 1.15) : baseDmg;
    const res = damageSnake(world, target, dmg, z.owner, '被烈焰火雷炸毁', {
      color: '#f97316',
      mode: 'blaze',
      ownerTeam: zTeam,
      shieldLabel: '🛡️ 护盾抵挡烈焰火雷!',
    });
    if (world.state !== 'playing') return;
    if (!res.killed && !res.blocked && world.snakes.includes(target)) {
      target.woundTimer = Math.max(target.woundTimer || 0, SKILL_CONFIG.woundDuration || 2.2);
      if (!hit.head && hit.cutIdx >= 0) {
        severSnakeByMine(world, target, hit.cutIdx, z.owner, minSurvive);
      }
    }
  }

  if (mineEvo >= 1 && mineHitEnemy) {
    const ownerObj = world.getSnakeById(z.owner);
    if (ownerObj) {
      growSnake(world, ownerObj, 1, 0);
      refundCasterCd(ownerObj, 0.6);
    }
  }

  const blastR = (z.r || SKILL_CONFIG.blazeRadius) + HEAD_R;
  const blastR2 = blastR * blastR;
  for (let di = world.decoys.length - 1; di >= 0; di--) {
    const dc = world.decoys[di];
    if (dc.owner === z.owner || (dc.team ?? world.getOwnerTeam(dc.owner)) === zTeam) continue;
    let hitDecoy = (dc.x - z.x) * (dc.x - z.x) + (dc.y - z.y) * (dc.y - z.y) <= blastR2;
    if (!hitDecoy && dc.body) {
      for (let bi = 0; bi < dc.body.length; bi++) {
        const sg = dc.body[bi];
        const dx = sg.x - z.x;
        const dy = sg.y - z.y;
        if (dx * dx + dy * dy <= blastR2) {
          hitDecoy = true;
          break;
        }
      }
    }
    if (hitDecoy) {
      destroyDecoy(world, di, '#f97316');
    }
  }

  if (mineEvo >= 3 && world.blazeZones && world.blazeZones.length > 0) {
    const armTime = SKILL_CONFIG.blazeArmTime || 0.25;
    const chained = [];
    for (let m = world.blazeZones.length - 1; m >= 0; m--) {
      const other = world.blazeZones[m];
      const oTeam = Number.isInteger(other.ownerTeam) ? other.ownerTeam : world.getOwnerTeam(other.owner);
      if (other.owner !== z.owner && oTeam !== zTeam) continue;
      const armedAge = (other.maxFuse || SKILL_CONFIG.blazeFuse) - other.fuse;
      const dx = other.x - z.x;
      const dy = other.y - z.y;
      if (armedAge >= armTime && dx * dx + dy * dy <= 32400) {
        world.blazeZones.splice(m, 1);
        chained.push(other);
      }
    }
    for (const ch of chained) {
      detonateBlazeMine(world, ch);
      if (world.state !== 'playing') return;
    }
  }
}

export function stepBlazeZones(world, dt) {
  const armTime = SKILL_CONFIG.blazeArmTime || 0.25;
  const defaultProxR = SKILL_CONFIG.blazeProxRadius || 42;
  for (let i = world.blazeZones.length - 1; i >= 0; i--) {
    if (i >= world.blazeZones.length) {
      i = world.blazeZones.length;
      continue;
    }
    const z = world.blazeZones[i];
    if (!z) continue;
    const proxR = z.proxR || defaultProxR;
    z.fuse -= dt;
    z.life = z.fuse;
    if (z.fuse > 0) {
      const armedAge = (z.maxFuse || SKILL_CONFIG.blazeFuse) - z.fuse;
      if (armedAge >= armTime) {
        const zTeam = Number.isInteger(z.ownerTeam) ? z.ownerTeam : world.getOwnerTeam(z.owner);
        for (let k = 0; k < world.snakes.length; k++) {
          const sn = world.snakes[k];
          if (sn.id !== z.owner && (sn.team ?? TEAM_RED) !== zTeam && !isSnakeIntangible(sn) &&
              Math.hypot(sn.x - z.x, sn.y - z.y) <= proxR) {
            z.fuse = 0;
            z.life = 0;
            break;
          }
        }
      }
    }
    if (z.fuse <= 0) {
      const liveIdx = world.blazeZones.indexOf(z);
      if (liveIdx >= 0) world.blazeZones.splice(liveIdx, 1);
      detonateBlazeMine(world, z);
      if (world.state !== 'playing') return;
      i = Math.min(i, world.blazeZones.length);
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
    ? stripTail(world, phasedTarget, stripCount, snake.id, '#10b981', '👻 噬尾 ')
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
    world.addPopup(snake.x, snake.y - 18, `👻 穿身掠夺 +1节${cdTxt}`, '#6ee7b7', 1.0, 0.9);
  }
  world.spawnBurst(snake.x, snake.y, '#10b981', 10, 1, { shape: 'shard', secondary: '#a7f3d0' });
}

export function applyTacticalBuff(world, target, sk, caster = null) {
  if (!target) return;
  if (sk.speedDur > 0) target.hasteTimer = Math.max(target.hasteTimer || 0, sk.speedDur);
  if (sk.ghostDur > 0) target.ghostTimer = Math.max(target.ghostTimer || 0, sk.ghostDur);
  if (sk.shieldDur > 0) {
    target.shieldTimer = Math.max(target.shieldTimer || 0, sk.shieldDur);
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
        const leadT = clamp(d / projSpeed, 0, 0.50);
        const spd = Number.isFinite(target.lastSpeed) ? target.lastSpeed : SNAKE_BASE_SPEED;
        const vx = (Number.isFinite(target.dirX) ? target.dirX : Math.cos(target.angle || 0)) * spd;
        const vy = (Number.isFinite(target.dirY) ? target.dirY : Math.sin(target.angle || 0)) * spd;
        const px = clamp(target.x + vx * leadT, 30, WORLD_W - 30);
        const py = clamp(target.y + vy * leadT, 30, WORLD_H - 30);
        bestAngle = Math.atan2(py - sy, px - sx);
      } else {
        bestAngle = Math.atan2(target.y - sy, target.x - sx);
      }
    }
  }
  return bestAngle;
}

export function getSkillAimSpec(snake, slot = 2) {
  const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
  const hIdx = snake?.heroIdx ?? DEFAULT_HERO_IDX;
  const kit = getHeroKit(hIdx);
  const sk = kit?.[s] || kit?.[2];
  const tier = snake ? getSnakeTier(snake) : { scale: 1 };
  const scale = tier.scale || 1;
  if (!sk) return { shape: 'aura', range: 220, spread: 0, color: '#38bdf8', directional: false, projSpeed: 0 };
  const color = sk.color || HERO_ROSTER[hIdx]?.main || '#38bdf8';

  if (s === 2) {
    const id = sk.id;
    if (id === 'sniper') {
      return { shape: 'line', range: Math.round((SKILL_CONFIG.sniperRange || 760) * scale), spread: 0, color, directional: true, projSpeed: 0 };
    }
    if (id === 'barrage') {
      const count = tier.barrageCount || SKILL_CONFIG.barrageCount || 3;
      const spread = (SKILL_CONFIG.barrageSpread || 0.24) * Math.max(1, count - 1) + 0.16;
      return { shape: 'cone', range: Math.round((SKILL_CONFIG.barrageRange || 520) * scale), spread, color, directional: true, projSpeed: SKILL_CONFIG.barrageSpeed || 740 };
    }
    if (id === 'decoy') {
      return { shape: 'cone', range: 320, spread: 0.72, color, directional: true, projSpeed: 0 };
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
    return { shape: 'aura', range: Math.round((rMap[id] || 240) * scale), spread: 0, color, directional: false, projSpeed: 0 };
  }

  if (sk.kind === 'volley') {
    const count = sk.id === 'barrage_q' ? (tier.barrageCount || sk.count || 3) : (sk.count || 1);
    const range = Math.round((sk.range || 540) * scale);
    const projSpeed = sk.speed || SKILL_CONFIG.barrageSpeed || 740;
    if (count > 1) {
      const spread = (sk.spread || 0.24) * (count - 1) + 0.14;
      return { shape: 'cone', range, spread, color, directional: true, projSpeed };
    }
    return { shape: 'line', range, spread: 0, color, directional: true, projSpeed };
  }
  if (sk.kind === 'shadow_step') {
    return { shape: 'line', range: 300, spread: 0, color, directional: true, projSpeed: 0 };
  }
  const auraR = Math.round((sk.radius || sk.teamRadius || sk.pulseRadius || 240) * scale);
  return { shape: 'aura', range: auraR, spread: 0, color, directional: false, projSpeed: 0 };
}

export function executeTacticalSkill(world, caster, sk, aimAngle = null) {
  if (!world || !caster || !sk) return;
  const tier = getSnakeTier(caster);
  const evo = tier.evoStage || 0;
  const col = sk.color || '#38bdf8';
  const kind = sk.kind;
  const team = caster.team ?? TEAM_BLUE;
  const ownerId = caster.id;
  const isDirectional = kind === 'volley' || kind === 'shadow_step';
  const aimProjSpeed = kind === 'volley' ? (sk.speed || SKILL_CONFIG.barrageSpeed || 740) : 0;
  const baseAngle = isDirectional
    ? (Number.isFinite(aimAngle) ? aimAngle : findAutoAimAngle(world, caster, Math.round((sk.range || 540) * tier.scale), aimProjSpeed))
    : (caster.angle || 0);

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
        world.addVfxArc?.(caster.x, caster.y, dc.x, dc.y, '#818cf8', 'siphon', 0.32);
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
      const sfx = kind === 'ice_nova' ? 'frost' : (kind === 'stealth_dash' || kind === 'stealth_mine' || kind === 'shadow_step') ? 'ghost' : 'boost';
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
  }
  const timerKey = `${skillId}Timer`;
  const evo = tier.evoStage || 0;
  const isHuman = snake.kind !== 'bot';
  snake[timerKey] = isHuman ? Math.max(snake[timerKey] || 0, dur) : dur;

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
      const sfx = skillId === 'frost' ? 'frost' : (skillId === 'ghost' || skillId === 'decoy') ? 'ghost' : 'boost';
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

  if (s === 2) {
    const skillId = skillDef.id;
    if (!SKILL_TYPES[skillId]) return false;
    if ((snake.skillCooldowns[2] || 0) > 0) return false;
    snake.skillBuffers[2] = 0;
    snake.skillReadyTimers[2] = 0;
    snake.skillDeniedTimers[2] = 0;
    const cd = getHeroSkillUltCooldown(snake);
    snake.skillCooldowns[2] = cd;
    if (snake.kind === 'bot') snake.abilityCooldown = cd;
    applySkillToSnake(world, snake, skillId, aimAngle);
    return true;
  }

  if ((snake.skillCooldowns[s] || 0) > 0) return false;
  snake.skillBuffers[s] = 0;
  snake.skillReadyTimers[s] = 0;
  snake.skillDeniedTimers[s] = 0;
  snake.skillCooldowns[s] = skillDef.cd || 6.0;
  executeTacticalSkill(world, snake, skillDef, aimAngle);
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
    world.pushSound('boost');
    world.pushVibrate(10);
    world.addPopup(snake.x, snake.y - 24, `💚 恢复 +${instantHp} HP`, '#4ade80', 1.1, 1.05);
  }
  return true;
}

export function stepSnakeSkillTimers(world, snake, dt) {
  const wasFrost = (snake.frostTimer || 0) > 0;
  const tier = getSnakeTier(snake);
  const evo = tier.evoStage || 0;
  const casterTeam = snake.team ?? TEAM_RED;

  for (const key of SKILL_TIMER_KEYS) {
    if (key === 'barrageTimer' || key === 'sniperTimer' || key === 'pulseTimer' || key === 'blazeTimer') continue;
    if (snake[key] > 0) snake[key] = Math.max(0, snake[key] - dt);
  }
  if ((snake._ghostUltTimer || 0) > 0) snake._ghostUltTimer = Math.max(0, snake._ghostUltTimer - dt);
  if (snake.voltStunTimer > 0) snake.voltStunTimer = Math.max(0, snake.voltStunTimer - dt);
  if ((snake.hitFlashTimer || 0) > 0) snake.hitFlashTimer = Math.max(0, snake.hitFlashTimer - dt);
  if ((snake.combatDelay || 0) > 0) snake.combatDelay = Math.max(0, snake.combatDelay - dt);
  if ((snake.recentDamageTimer || 0) > 0) {
    snake.recentDamageTimer = Math.max(0, snake.recentDamageTimer - dt);
    if (snake.recentDamageTimer === 0) snake.recentHits = 0;
  }

  // Active Honor-of-Kings Recover HoT healing (reduced by heavy wound)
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

  const regenRate = (SKILL_CONFIG.outOfCombatRegen || 7) * woundHealMult;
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

export function stepDecoys(world, dt) {
  const dcSpeed = SKILL_CONFIG.decoySpeed || 255;
  const armTime = SKILL_CONFIG.blazeArmTime || 0.25;
  const proxR = (SKILL_CONFIG.blazeProxRadius || 42) + 10;
  const homingR2 = 420 * 420;
  const homingTurnRate = 2.4;

  for (let i = world.decoys.length - 1; i >= 0; i--) {
    if (i >= world.decoys.length) {
      i = world.decoys.length;
      continue;
    }
    const dc = world.decoys[i];
    if (!dc) continue;
    dc.life -= dt;
    if (dc.life <= 0) {
      destroyDecoy(world, i, '#818cf8');
      if (world.state !== 'playing') return;
      continue;
    }
    const dcTeam = dc.team ?? world.getOwnerTeam(dc.owner);
    let chaseTarget = null;
    let bestD2 = homingR2;
    for (let s = 0; s < world.snakes.length; s++) {
      const other = world.snakes[s];
      if (!other || other.id === dc.owner || (other.team ?? TEAM_RED) === dcTeam || isSnakeIntangible(other)) continue;
      if (world.isSnakeStealthedFrom?.(other, dcTeam)) continue;
      const dx = other.x - dc.x;
      const dy = other.y - dc.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        chaseTarget = other;
      }
    }
    if (chaseTarget) {
      const wantAng = Math.atan2(chaseTarget.y - dc.y, chaseTarget.x - dc.x);
      const diff = normalizeAngle(wantAng - dc.angle);
      const maxTurn = homingTurnRate * dt;
      dc.angle = Math.abs(diff) <= maxTurn ? wantAng : normalizeAngle(dc.angle + Math.sign(diff) * maxTurn);
    } else if (dc.turnRate) {
      dc.angle = normalizeAngle(dc.angle + dc.turnRate * dt);
    }
    const curDcSpd = dcSpeed * (dc.speedMult || 1);
    const nx = dc.x + Math.cos(dc.angle) * curDcSpd * dt;
    const ny = dc.y + Math.sin(dc.angle) * curDcSpd * dt;
    if (nx < HEAD_R + 12 || nx > WORLD_W - HEAD_R - 12) dc.angle = Math.PI - dc.angle;
    if (ny < HEAD_R + 12 || ny > WORLD_H - HEAD_R - 12) dc.angle = -dc.angle;
    dc.x = clamp(nx, HEAD_R + 12, WORLD_W - HEAD_R - 12);
    dc.y = clamp(ny, HEAD_R + 12, WORLD_H - HEAD_R - 12);
    if (dc.body && dc.body.length > 0) {
      const hasTrail = dc.trail && dc.trail.length > 0;
      const isRing = Boolean(dc.trail && typeof dc.trail.getX === 'function');
      const tx0 = hasTrail ? (isRing ? dc.trail.getX(0) : dc.trail[0].x) : 0;
      const ty0 = hasTrail ? (isRing ? dc.trail.getY(0) : dc.trail[0].y) : 0;
      if (!hasTrail || (dc.x - tx0) * (dc.x - tx0) + (dc.y - ty0) * (dc.y - ty0) >= 4.84) {
        if (!dc.trail) dc.trail = [];
        if (isRing) dc.trail.pushHead(dc.x, dc.y);
        else dc.trail.unshift({ x: dc.x, y: dc.y });
      }
      syncBodyToTrail(dc.trail, dc.body);
    }

    for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
      if (zi >= world.blazeZones.length) {
        zi = world.blazeZones.length;
        continue;
      }
      const z = world.blazeZones[zi];
      if (!z) continue;
      if (z.owner === dc.owner || (z.ownerTeam ?? world.getOwnerTeam(z.owner)) === dcTeam) continue;
      const armedAge = (z.maxFuse || SKILL_CONFIG.blazeFuse) - z.fuse;
      if (armedAge >= armTime && Math.hypot(dc.x - z.x, dc.y - z.y) <= proxR) {
        const liveDcIdx = world.decoys.indexOf(dc);
        if (liveDcIdx >= 0) destroyDecoy(world, liveDcIdx, '#f97316');
        const liveZIdx = world.blazeZones.indexOf(z);
        if (liveZIdx >= 0) world.blazeZones.splice(liveZIdx, 1);
        detonateBlazeMine(world, z);
        if (world.state !== 'playing') return;
        i = Math.min(i, world.decoys.length);
        break;
      }
    }
  }
}

export function collectWorldPickups(world, snake) {
  if (!world || !snake) return;

  for (const ring of world.boostRings) {
    if (ring.cd > 0) continue;
    const ringHit = HEAD_R + ring.r - 4;
    const rdx = snake.x - ring.x;
    const rdy = snake.y - ring.y;
    if (Math.abs(rdx) <= ringHit && Math.abs(rdy) <= ringHit && rdx * rdx + rdy * rdy <= ringHit * ringHit) {
      ring.cd = SKILL_CONFIG.ringCd;
      snake.ringBoostTimer = SKILL_CONFIG.ringDuration;
      snake.voltStunTimer = 0;
      const rCd = SKILL_CONFIG.ringCdRefund || 1.0;
      refundCasterCd(snake, rCd);
      if (snake.id === world.localSnakeId) {
        world.pushSound('boost');
        world.pushVibrate(14);
        world.spawnBurst(ring.x, ring.y, '#38bdf8', 12, 1, { shape: 'spark', secondary: '#e0f2fe' });
        world.addPopup(ring.x, ring.y - 16, `⚡ 星门疾行! 解控 -${rCd.toFixed(1)}s CD`, '#7dd3fc', 1.18, 1.2);
      }
      if (snake.playerId >= 0) {
        world.pushNetFx('ring', snake.playerId, ring.x, ring.y);
      }
      if (snake.kind !== 'bot') {
        if (typeof world.addShockwave === 'function') {
          world.addShockwave(ring.x, ring.y, 104, '#38bdf8', 'warp', { radius: 16, alpha: 0.92 });
        } else {
          world.shockwaves.push({ x: ring.x, y: ring.y, radius: 16, maxRadius: 104, color: '#38bdf8', style: 'warp', alpha: 0.92 });
        }
      }
    }
  }

  if (snake.kind !== 'bot' && world.portals && world.portals.length === 2 && world.portals[0].cd <= 0 && world.portals[1].cd <= 0) {
    const portalHit = HEAD_R + SKILL_CONFIG.portalR - 6;
    const portalHit2 = portalHit * portalHit;
    for (let pIdx = 0; pIdx < 2; pIdx++) {
      const entry = world.portals[pIdx];
      const exit = world.portals[1 - pIdx];
      const dx = snake.x - entry.x;
      const dy = snake.y - entry.y;
      if (Math.abs(dx) <= portalHit && Math.abs(dy) <= portalHit && dx * dx + dy * dy <= portalHit2) {
        entry.cd = SKILL_CONFIG.portalCd;
        exit.cd = SKILL_CONFIG.portalCd;
        const ang = snake.angle;
        const nx = clamp(exit.x + Math.cos(ang) * 58, 120, WORLD_W - 120);
        const ny = clamp(exit.y + Math.sin(ang) * 58, 120, WORLD_H - 120);
        if (typeof world.addShockwave === 'function') {
          world.addShockwave(entry.x, entry.y, 118, entry.color, 'warp', { radius: 18, alpha: 0.94 });
          world.addShockwave(nx, ny, 130, exit.color, 'warp', { radius: 18, alpha: 0.96 });
        } else {
          world.shockwaves.push({ x: entry.x, y: entry.y, radius: 18, maxRadius: 118, color: entry.color, style: 'warp', alpha: 0.94 });
          world.shockwaves.push({ x: nx, y: ny, radius: 18, maxRadius: 130, color: exit.color, style: 'warp', alpha: 0.96 });
        }
        world.spawnBurst(entry.x, entry.y, entry.color, 14, 1, { shape: 'shard' });
        world.spawnBurst(nx, ny, exit.color, 16, 1, { shape: 'shard' });
        snake.x = nx;
        snake.y = ny;
        snake.spawnProtectTimer = Math.max(snake.spawnProtectTimer || 0, SKILL_CONFIG.portalProtect);
        const safeMin = HEAD_R + 8;
        const safeMaxX = WORLD_W - HEAD_R - 8;
        const safeMaxY = WORLD_H - HEAD_R - 8;
        snake.trail = resetSnakeTrail(nx, ny, ang, snake.body.length);
        snake.trail.clampAll(safeMin, safeMaxX, safeMin, safeMaxY);
        for (let k = 0; k < snake.body.length; k++) {
          snake.body[k].x = clamp(nx - Math.cos(ang) * (k + 1) * SEG_SPACING, safeMin, safeMaxX);
          snake.body[k].y = clamp(ny - Math.sin(ang) * (k + 1) * SEG_SPACING, safeMin, safeMaxY);
        }
        if (snake.id === world.localSnakeId) {
          world.snapCameraToLocal();
          world.pushShake(5, 0.16);
          world.pushSound('warp');
          world.pushVibrate(18);
          world.addPopup(nx, ny - 18, '🌌 空间跃迁!', '#e879f9', 1.2, 1.25);
        }
        if (snake.playerId >= 0) {
          world.pushNetFx('warp', snake.playerId, nx, ny);
        }
        break;
      }
    }
  }
}

export function getBasicAttackConfig(snake) {
  const role = snake?.role || HERO_ROSTER[snake?.heroIdx ?? DEFAULT_HERO_IDX]?.role || 'mage';
  return ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
}

export function findBasicAttackAngle(world, caster, range = 360, projSpeed = 0) {
  if (!world || !caster) return caster?.angle || 0;
  const sx = caster.x;
  const sy = caster.y;
  const team = caster.team ?? TEAM_BLUE;
  const maxD = range + 24;
  let bestAng = Number.isFinite(caster.targetAngle) ? caster.targetAngle : (caster.angle || 0);
  let bestScore = Infinity;

  for (const target of world.snakes || []) {
    if (!target || target === caster || (target.team ?? TEAM_RED) === team || isSnakeIntangible(target)) continue;
    if (world.isSnakeStealthedFrom?.(target, team)) continue;
    const dx = target.x - sx;
    const dy = target.y - sy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxD || dist < 1) continue;
    const hpRatio = target.maxHp > 0 ? clamp((target.hp ?? target.maxHp) / target.maxHp, 0, 1) : 1;
    // Prioritize low-HP finish targets and close threats
    const score = dist + hpRatio * 150;
    if (score < bestScore) {
      bestScore = score;
      let tx = target.x;
      let ty = target.y;
      if (projSpeed > 0 && Number.isFinite(target.dirX) && Number.isFinite(target.dirY)) {
        const leadT = Math.min(0.28, (dist / projSpeed) * 0.65);
        const spd = Number.isFinite(target.lastSpeed) ? target.lastSpeed : SNAKE_BASE_SPEED;
        tx += target.dirX * spd * leadT;
        ty += target.dirY * spd * leadT;
      }
      bestAng = Math.atan2(ty - sy, tx - sx);
    }
  }
  return bestAng;
}

export function performBasicAttack(world, caster, aimAngle = null) {
  if (!world || !caster || world.state !== 'playing') return false;
  if ((caster.attackCd || 0) > 0) return false;

  const role = caster.role || HERO_ROSTER[caster.heroIdx ?? DEFAULT_HERO_IDX]?.role || 'mage';
  const cfg = ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
  const empowered = (caster.attackCombo || 0) >= 2;
  caster.attackCombo = empowered ? 0 : (caster.attackCombo || 0) + 1;

  caster.attackCd = cfg.cd;
  caster.attackAnimTimer = 0.16;
  caster.combatDelay = Math.max(caster.combatDelay || 0, 2.0);

  const range = empowered && cfg.empoweredRange ? cfg.empoweredRange : cfg.range;
  const ang = Number.isFinite(aimAngle)
    ? normalizeAngle(aimAngle)
    : findBasicAttackAngle(world, caster, range, cfg.melee ? 0 : cfg.speed);
  caster.attackAimAngle = ang;

  const hero = HERO_ROSTER[caster.heroIdx ?? DEFAULT_HERO_IDX] || HERO_ROSTER[DEFAULT_HERO_IDX];
  const color = empowered ? (hero.light || '#fde047') : (hero.main || '#38bdf8');
  const team = caster.team ?? TEAM_BLUE;
  const local = world.getLocalSnake?.();
  const nearLocal = caster.id === world.localSnakeId || (local && Math.hypot(caster.x - local.x, caster.y - local.y) < 620);

  if (cfg.melee) {
    const halfArc = (cfg.arcRad || 1.92) * 0.5;
    const dmg = Math.round(cfg.dmg * (empowered ? (cfg.empoweredMult || 1.4) : 1.0));
    const hitRange = range + HEAD_R + 4;
    const hitRange2 = hitRange * hitRange;

    world.addSlashArc?.(caster.x, caster.y, ang, range, cfg.arcRad || 1.92, color, empowered, empowered ? 0.25 : 0.18);
    if (world.duelMode) {
      const packed = Math.round(ang * 100) * 2 + (empowered ? 1 : 0);
      world.pushNetFx('aaSlash', caster.playerId >= 0 ? caster.playerId : -1, caster.x, caster.y, packed);
    }

    let hitAny = false;
    for (const target of [...world.snakes]) {
      if (!world.snakes.includes(target) || target === caster || (target.team ?? TEAM_RED) === team || isSnakeIntangible(target)) continue;
      const dx = target.x - caster.x;
      const dy = target.y - caster.y;
      if (dx * dx + dy * dy > hitRange2) continue;
      const tAng = Math.atan2(dy, dx);
      if (Math.abs(normalizeAngle(tAng - ang)) > halfArc + 0.14) continue;
      hitAny = true;
      const res = damageSnake(world, target, dmg, caster.id, '被光刃横扫击杀', {
        color,
        mode: 'cut',
        ownerTeam: team,
      });
      if (!res.killed && !res.blocked && world.snakes.includes(target)) {
        world.spawnBurst(target.x, target.y, color, empowered ? 6 : 3, 1, { shape: 'spark' });
        if (empowered && cfg.empoweredPush) {
          queuePulseKnockback(target, caster, cfg.empoweredPush, range + 40, caster.id);
        }
      }
      if (world.state !== 'playing') return true;
    }

    // Destroy enemy decoys inside cleave arc
    for (let di = world.decoys.length - 1; di >= 0; di--) {
      const dc = world.decoys[di];
      if (!dc || dc.owner === caster.id || (dc.team ?? world.getOwnerTeam(dc.owner)) === team) continue;
      const dx = dc.x - caster.x;
      const dy = dc.y - caster.y;
      if (dx * dx + dy * dy <= hitRange2 && Math.abs(normalizeAngle(Math.atan2(dy, dx) - ang)) <= halfArc + 0.15) {
        world.destroyDecoy(di, color);
      }
    }

    // Empowered 3rd warrior cleave slices enemy projectiles in arc!
    if (empowered && world.barrageArrows) {
      for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
        const ar = world.barrageArrows[ai];
        if (!ar || ar.owner === caster.id || (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) === team) continue;
        const dx = ar.x - caster.x;
        const dy = ar.y - caster.y;
        if (dx * dx + dy * dy <= hitRange2 && Math.abs(normalizeAngle(Math.atan2(dy, dx) - ang)) <= halfArc + 0.2) {
          world.spawnBurst(ar.x, ar.y, '#fef08a', 3, 1, { shape: 'spark' });
          world.barrageArrows.splice(ai, 1);
        }
      }
    }

    if (hitAny) {
      const healAmt = empowered ? (cfg.empoweredHeal || 5) : (cfg.heal || 3);
      healSnake(world, caster, healAmt, '#4ade80', caster);
    }
    if (nearLocal) world.pushSound(empowered ? 'cut' : 'graze');
    return true;
  }

  // Ranged / Fast Bolt Basic Attack (Marksman / Mage / Assassin / Support)
  const ox = clamp(caster.x + Math.cos(ang) * (HEAD_R + 6), 20, WORLD_W - 20);
  const oy = clamp(caster.y + Math.sin(ang) * (HEAD_R + 6), 20, WORLD_H - 20);
  const ownerIdx = caster.playerId >= 0 ? caster.playerId : 15;
  const mult = empowered && cfg.empoweredMult ? cfg.empoweredMult : 1.0;

  world.barrageArrows.push({
    x: ox,
    y: oy,
    dirX: Math.cos(ang),
    dirY: Math.sin(ang),
    angle: ang,
    dist: 0,
    maxRange: range,
    speed: cfg.speed,
    radius: empowered ? (cfg.radius || 7) + 2 : (cfg.radius || 7),
    dmg: Math.round(cfg.dmg * mult),
    stripSegs: (role === 'marksman' && empowered) ? (cfg.empoweredStrip || 1) : 0,
    slowDur: (role === 'marksman' && empowered) ? (cfg.empoweredSlow || 0.22) : 0,
    headOnlySlow: false,
    drainCd: 0,
    woundDur: (role === 'assassin' && empowered) ? (cfg.empoweredWound || 1.2) : 0,
    pierce: false,
    explosive: false,
    blastRadius: 0,
    hitCdRefund: (role === 'assassin' && empowered) ? (cfg.empoweredCdRefund || 0.4) : 0,
    hitCdExcludeSlot: 2, // Never refund ult cooldown
    style: empowered ? (cfg.empoweredStyle || 'aa_heavy') : (cfg.style || 'aa_bolt'),
    pierceDecoy: false,
    isBasicAttack: true,
    aaRole: role,
    aaHero: caster.ownSkill,
    empowered,
    splashR: cfg.empoweredSplashR || 78,
    execThreshold: cfg.empoweredExecThreshold || 0.45,
    execMult: cfg.empoweredExecMult || 1.45,
    allyHealR: cfg.empoweredHealR || 300,
    allyHeal: cfg.empoweredAllyHeal || 8,
    allyHaste: cfg.empoweredAllyHaste || 0.6,
    owner: caster.id,
    ownerIdx,
    ownerTeam: team,
    color,
  });
  while (world.barrageArrows.length > 64) world.barrageArrows.shift();

  if (nearLocal) {
    world.pushSound(role === 'marksman' || role === 'assassin' ? 'arrow' : 'graze');
  }
  return true;
}
