import {
  CORE_MODULES,
  HEAD_R,
  MECHA_PICKUP_TYPES,
  MOBA_BUFF_CONFIG,
  SEG_R,
  SKILL_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { isSameTeam } from '../core/roster.js';
import {
  getSnakeTier,
  isSnakeIntangible,
  queuePulseKnockback,
  resolveObstacleCollision,
  resolveStructureCollision,
} from './unit.js';
import {
  bounceSnakeOnCrash,
  growSnake,
  refundCasterCd,
  syncSnakeMaxHp,
} from './progression.js';
import { handleSnakeDeath } from './death-respawn.js';

export function consumeShieldDeflect(world, snake, hitWall = false, label = '🛡️ 护盾抵挡强袭冲击!', rotateOnHit = true) {
  if (!snake) return;
  const tier = getSnakeTier(snake);
  const evo = tier.evoStage || 0;
  const charges = Math.max(1, snake.shieldCharges || 1);
  if (charges > 1) {
    snake.shieldCharges = charges - 1;
    snake.shieldTimer = Math.max(snake.shieldTimer || 0, 1.5);
  } else {
    snake.shieldCharges = 0;
    snake.shieldTimer = 0;
  }
  snake.spawnProtectTimer = Math.max(snake.spawnProtectTimer || 0, 0.45);

  const margin = HEAD_R + (snake.kind === 'bot' ? 6 : 10);
  snake.x = clamp(snake.x, margin, WORLD_W - margin);
  snake.y = clamp(snake.y, margin, WORLD_H - margin);
  if (rotateOnHit || hitWall) {
    const curAngle = snake.angle || 0;
    const nextAngle = hitWall
      ? Math.atan2(WORLD_H * 0.5 - snake.y, WORLD_W * 0.5 - snake.x)
      : normalizeAngle(curAngle + Math.PI * 0.78);
    snake.angle = nextAngle;
    snake.targetAngle = nextAngle;
    if (snake.input) snake.input.angle = nextAngle;
    snake.dirX = Math.cos(nextAngle);
    snake.dirY = Math.sin(nextAngle);
  }

  if (!world) return;

  if (snake.id === world.localSnakeId) {
    world.pushSound('shieldBlock');
    world.pushVibrate([18, 18, 28]);
    world.pushShake(8, 0.25);
    world.addPopup(snake.x, snake.y - 20, label, '#fbbf24', 1.25, 1.35);
  }
  if (snake.playerId >= 0) {
    world.pushNetFx('shield', snake.playerId, snake.x, snake.y);
  }

  const knockR = Math.round((SKILL_CONFIG.shieldKnockRadius || 180) * tier.scale);
  const knockR2 = knockR * knockR;
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(snake.x, snake.y, knockR, '#f59e0b', 'shield', { radius: 16, alpha: 0.96, decay: 1.9 });
  } else {
    world.shockwaves.push({
      x: snake.x,
      y: snake.y,
      radius: 16,
      maxRadius: knockR,
      color: '#f59e0b',
      style: 'shield',
      alpha: 0.96,
    });
  }
  world.spawnBurst(snake.x, snake.y, '#fbbf24', 16, 1, { shape: 'spark', secondary: '#fef08a' });

  const selfTeam = snake.team ?? TEAM_RED;
  for (const other of [...world.snakes]) {
    if (!world.snakes.includes(other) || other === snake || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
    queuePulseKnockback(other, snake, 88, knockR, snake.id);
    const dx = other.x - snake.x;
    const dy = other.y - snake.y;
    if (dx * dx + dy * dy <= knockR2) {
      const res = damageSnake(world, other, 24, snake.id, '被圣盾反震击杀', { color: '#f59e0b', mode: 'cut', ownerTeam: selfTeam });
      if (world.state !== 'playing') return;
      if (!res.killed && !res.blocked && evo >= 1 && world.snakes.includes(other) && (other.shieldTimer || 0) <= 0) {
        other.voltStunTimer = Math.max(other.voltStunTimer || 0, 0.6);
      }
    }
  }

  if (evo >= 1 && world.barrageArrows) {
    for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
      const ar = world.barrageArrows[ai];
      const dx = ar.x - snake.x;
      const dy = ar.y - snake.y;
      if (ar.owner !== snake.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.barrageArrows.splice(ai, 1);
      }
    }
  }
  if (evo >= 3) {
    for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
      const bz = world.blazeZones[zi];
      const dx = bz.x - snake.x;
      const dy = bz.y - snake.y;
      if (bz.owner !== snake.id && (bz.ownerTeam ?? world.getOwnerTeam(bz.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.blazeZones.splice(zi, 1);
      }
    }
    for (let di = world.decoys.length - 1; di >= 0; di--) {
      const dc = world.decoys[di];
      if (!dc) continue;
      const dx = dc.x - snake.x;
      const dy = dc.y - snake.y;
      if (dc.owner !== snake.id && (dc.team ?? world.getOwnerTeam(dc.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.destroyDecoy(di, '#f59e0b');
      }
    }
  }
  refundCasterCd(snake, evo >= 3 ? 2.0 : 1.0);
}

export function damageSnake(world, target, amount, attackerId = null, reason = '被击杀', opts = {}) {
  if (!target || !(amount > 0)) return { killed: false, dmg: 0 };
  if (world && Array.isArray(world.snakes) && world.snakes.length > 0 && !world.snakes.includes(target)) {
    return { killed: false, dmg: 0 };
  }
  if (!opts.ignoreIntangible && isSnakeIntangible(target)) {
    return { killed: false, dmg: 0 };
  }
  if (!opts.bypassShield && (target.shieldTimer || 0) > 0) {
    const rotateOnHit = Boolean(opts.hitWall || opts.bounceOnSurvive);
    consumeShieldDeflect(world, target, Boolean(opts.hitWall), opts.shieldLabel || '🛡️ 护盾抵挡伤害!', rotateOnHit);
    return { killed: false, blocked: true, dmg: 0 };
  }
  syncSnakeMaxHp(target, false);

  const attacker = world && attackerId ? world.getSnakeById?.(attackerId) : null;
  const modDmgMult = (!opts.ignoreCoreMod && attacker && !isSameTeam(attacker, target))
    ? (CORE_MODULES[attacker.coreMod]?.dmgMult || 1)
    : 1;
  const overdriveDmgMult = (attacker && !isSameTeam(attacker, target) && (attacker.overdriveTimer || 0) > 0)
    ? (MECHA_PICKUP_TYPES.overdrive.dmgMult || 1.25)
    : 1;
  const redDmgMult = (attacker && !isSameTeam(attacker, target) && (attacker.redBuffTimer || 0) > 0)
    ? (MOBA_BUFF_CONFIG?.redDmgMult || 1.20)
    : 1;
  const tyrantDmgMult = (attacker && !isSameTeam(attacker, target) && (attacker.tyrantBuffTimer || 0) > 0)
    ? (MOBA_BUFF_CONFIG?.tyrantDmgMult || 1.22)
    : 1;

  let scaled = amount * modDmgMult * overdriveDmgMult * redDmgMult * tyrantDmgMult;
  if (!opts.ignoreBurstCap) {
    const hits = (target.recentDamageTimer || 0) > 0 ? (target.recentHits || 0) : 0;
    if (hits === 1) {
      scaled *= SKILL_CONFIG.burstSecondMult || 0.65;
    } else if (hits >= 2) {
      scaled *= SKILL_CONFIG.burstThirdMult || 0.45;
    }
    const maxSingle = Math.max(1, Math.round((target.maxHp || 170) * (SKILL_CONFIG.maxSingleHitRatio || 0.35)));
    if (scaled > maxSingle) scaled = maxSingle;
    target.recentHits = hits + 1;
    target.recentDamageTimer = SKILL_CONFIG.burstWindow || 0.50;
  }

  const dmg = Math.max(1, Math.round(scaled));
  target.hp = Math.max(0, (target.hp ?? target.maxHp) - dmg);
  target.combatDelay = SKILL_CONFIG.outOfCombatDelay || 2.5;
  target.hitFlashTimer = 0.24;

  const dmgSimNow = world ? (world.simTime || 0) : 0;
  if (!target.dmgRec || (dmgSimNow - (target.dmgRec.lastAt || 0)) > 6.5) {
    target.dmgRec = { basic: 0, skill: 0, env: 0, lastAt: dmgSimNow };
  }
  const dmgBucket = opts.dmgSource === 'basic' ? 'basic' : opts.dmgSource === 'env' ? 'env' : 'skill';
  target.dmgRec[dmgBucket] = (target.dmgRec[dmgBucket] || 0) + dmg;
  target.dmgRec.lastAt = dmgSimNow;

  const isLocalTarget = world && target.id === world.localSnakeId;
  const isLocalAttacker = world && attackerId === world.localSnakeId;
  if (isLocalAttacker && !opts.starburst) world.recordPilotHit?.(attacker, target);
  if (world && attackerId) {
    const nowSim = world.simTime || 0;
    if (attacker && attacker !== target) {
      attacker.combatDelay = Math.max(attacker.combatDelay || 0, 2.0);
      attacker.damageDealt = (attacker.damageDealt || 0) + dmg;
      if (!isSameTeam(attacker, target)) {
        target.lastAttackerId = attacker.id;
        target.lastAttackerTeam = attacker.team ?? TEAM_BLUE;
        target.lastAttackerHeroIdx = Number.isInteger(attacker.heroIdx) ? attacker.heroIdx : -1;
        target.lastAttackerTime = nowSim;
        attacker.lastHeroDmgTime = nowSim;
        attacker.lastHeroDmgVictimTeam = target.team ?? TEAM_BLUE;
        attacker.lastHeroDmgX = target.x;
        attacker.lastHeroDmgY = target.y;
        if (!target._recentDamagers) target._recentDamagers = new Map();
        target._recentDamagers.set(attacker.id, nowSim);
        if ((attacker.redBuffTimer || 0) > 0 && !opts.noRedProc && target.hp > 0) {
          if ((target.shieldTimer || 0) <= 0) {
            target.voltStunTimer = Math.max(target.voltStunTimer || 0, MOBA_BUFF_CONFIG?.redSlowDur || 0.45);
          }
          target.woundTimer = Math.max(target.woundTimer || 0, MOBA_BUFF_CONFIG?.redWoundDur || 1.5);
        }
      }
      if (Number.isInteger(attacker.heroIdx)) {
        const dst = world.getHeroStat?.(attacker.team, attacker.heroIdx) || world.heroStats?.[attacker.heroIdx];
        if (dst) dst.damageDealt = (dst.damageDealt || 0) + dmg;
      }
      if (attacker.playerId >= 0 && world.duelStats?.[attacker.playerId]) {
        world.duelStats[attacker.playerId].damageDealt = (world.duelStats[attacker.playerId].damageDealt || 0) + dmg;
      }
    } else if (!attacker && Number.isInteger(opts.ownerTeam) && opts.ownerTeam !== (target.team ?? TEAM_RED)) {
      target.lastAttackerId = attackerId;
      target.lastAttackerTeam = opts.ownerTeam;
      target.lastAttackerHeroIdx = Number.isInteger(opts.killerHeroIdx) ? opts.killerHeroIdx : -1;
      target.lastAttackerTime = nowSim;
      if (Number.isInteger(opts.killerHeroIdx) && opts.killerHeroIdx >= 0) {
        const dst = world.getHeroStat?.(opts.ownerTeam, opts.killerHeroIdx) || world.heroStats?.[opts.killerHeroIdx];
        if (dst) dst.damageDealt = (dst.damageDealt || 0) + dmg;
      }
    }
  }
  if (world && (isLocalTarget || isLocalAttacker)) {
    const heavy = dmg >= 28 || Boolean(opts.empowered) || Boolean(opts.spellblade);
    world.pushSound(heavy ? 'hitHeavy' : 'hit');
    const tag = opts.spellblade ? `⚡-${dmg}` : opts.ambush ? `👁-${dmg}` : (opts.empowered ? `-${dmg}!` : `-${dmg}`);
    const popCol = isLocalTarget
      ? '#fda4af'
      : (opts.spellblade ? '#fde047' : opts.ambush ? '#7dd3fc' : opts.empowered ? (opts.color || '#f59e0b') : (opts.color || '#fde047'));
    world.addPopup(
      target.x + (Math.random() - 0.5) * 14,
      target.y - 24,
      tag,
      popCol,
      heavy || target.hp <= 0 ? 1.24 : 1.0,
      0.82,
      { vx: (Math.random() - 0.5) * 44, vy: heavy ? -96 : -70, gravity: 150 }
    );
    if (isLocalAttacker && attacker) {
      if (heavy || target.hp <= 0) {
        world.pushCameraPunch?.(target.x - attacker.x, target.y - attacker.y, target.hp <= 0 ? 10 : 6);
        world.triggerHitStop?.(target.hp <= 0 ? 0.036 : 0.024);
      }
    }
  }
  if (world && isLocalTarget) {
    world.protectPilot?.(target);
    world.pushShake(Math.min(7, 2 + dmg * 0.1), 0.16);
    const lowAfter = target.maxHp > 0 && target.hp / target.maxHp <= 0.35;
    world.pushVibrate(dmg >= 32 || lowAfter ? [24, 24] : 12);
  }

  if (target.hp > 0) {
    if (opts.bounceOnSurvive) {
      bounceSnakeOnCrash(target, Boolean(opts.hitWall), opts.sourcePt || null);
    }
    return { killed: false, dmg };
  }

  handleSnakeDeath(world, target, attackerId, reason, opts.mode || 'cut', opts);
  return { killed: true, dmg };
}

export function resolveSnakeCollision(world, snake) {
  if (!world || !snake || snake.dead || world.state !== 'playing') return;
  const margin = HEAD_R + 6;
  const maxX = WORLD_W - margin;
  const maxY = WORLD_H - margin;
  if (snake.x < margin || snake.x > maxX || snake.y < margin || snake.y > maxY) {
    snake.x = clamp(snake.x, margin, maxX);
    snake.y = clamp(snake.y, margin, maxY);
  }

  if (isSnakeIntangible(snake)) return;

  const minSep = HEAD_R * 2 - 2;
  const minSep2 = minSep * minSep;
  for (let i = 0; i < world.snakes.length; i++) {
    const other = world.snakes[i];
    if (!other || other === snake || other.dead || isSnakeIntangible(other)) continue;
    if ((snake.pulsePlayerSafe && snake.pulseSafeOwnerId === other.id) || (other.pulsePlayerSafe && other.pulseSafeOwnerId === snake.id)) {
      continue;
    }
    const dx = snake.x - other.x;
    const dy = snake.y - other.y;
    if (Math.abs(dx) >= minSep || Math.abs(dy) >= minSep) continue;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minSep2) continue;
    const dist = Math.sqrt(d2);
    const nx = dist > 1e-4 ? dx / dist : (snake.id < other.id ? -1 : 1);
    const ny = dist > 1e-4 ? dy / dist : 0;
    const push = (minSep - dist) * 0.45;
    snake.x = clamp(snake.x + nx * push, margin, maxX);
    snake.y = clamp(snake.y + ny * push, margin, maxY);
    other.x = clamp(other.x - nx * push, margin, maxX);
    other.y = clamp(other.y - ny * push, margin, maxY);
    resolveObstacleCollision(snake);
    resolveObstacleCollision(other);
    if (world.structures) {
      resolveStructureCollision(snake, world.structures);
      resolveStructureCollision(other, world.structures);
    }
  }

  const headHit = HEAD_R * 2 - 3;
  const headHit2 = headHit * headHit;
  const segHit = HEAD_R + SEG_R - 3;
  const segHit2 = segHit * segHit;
  for (let di = world.decoys.length - 1; di >= 0; di--) {
    const dc = world.decoys[di];
    if (!dc || dc.owner === snake.id || (dc.team ?? world.getOwnerTeam(dc.owner)) === snake.team) continue;
    const hdx = snake.x - dc.x;
    const hdy = snake.y - dc.y;
    const hitDecoy = (Math.abs(hdx) <= headHit && Math.abs(hdy) <= headHit && hdx * hdx + hdy * hdy <= headHit2) ||
      dc.body.some((ds) => {
        const sdx = snake.x - ds.x;
        const sdy = snake.y - ds.y;
        return Math.abs(sdx) <= segHit && Math.abs(sdy) <= segHit && sdx * sdx + sdy * sdy <= segHit2;
      });
    if (hitDecoy) {
      damageSnake(world, snake, 34, dc.owner, '触发敌方全息诡雷', {
        bounceOnSurvive: true,
        sourcePt: dc,
        mode: 'cut',
        ownerTeam: dc.team,
      });
      if (world.state !== 'playing') return;
      const liveIdx = world.decoys.indexOf(dc);
      if (liveIdx >= 0) {
        if (typeof world.destroyDecoy === 'function') world.destroyDecoy(liveIdx, '#38bdf8', snake.id);
        else world.decoys.splice(liveIdx, 1);
      }
      return;
    }
  }
}

export function checkGraze(world, snake, dt) {
  if (!snake || snake.dead || !snake.grazeCooldowns) return;
  for (const [otherId, cd] of snake.grazeCooldowns.entries()) {
    const next = cd - dt;
    if (next <= 0) snake.grazeCooldowns.delete(otherId);
    else snake.grazeCooldowns.set(otherId, next);
  }
  if (isSnakeIntangible(snake)) return;

  const cdRefund = SKILL_CONFIG.grazeCdRefund || 0.45;
  const gR = HEAD_R + SEG_R + SKILL_CONFIG.grazeDist;
  const gR2 = gR * gR;
  const coreGrazeR = HEAD_R * 2 + SKILL_CONFIG.grazeDist + 10;
  const coreGrazeR2 = coreGrazeR * coreGrazeR;
  for (const other of world.snakes) {
    if (!other || other === snake || other.dead || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
    if ((snake.grazeCooldowns.get(other.id) || 0) > 0) continue;
    let close = false;
    const hdx = snake.x - other.x;
    const hdy = snake.y - other.y;
    if (Math.abs(hdx) <= coreGrazeR && Math.abs(hdy) <= coreGrazeR && hdx * hdx + hdy * hdy <= coreGrazeR2) {
      close = true;
    }
    if (!close && other.body) {
      for (let b = 0; b < other.body.length; b++) {
        const s = other.body[b];
        const dx = snake.x - s.x;
        const dy = snake.y - s.y;
        if (Math.abs(dx) <= gR && Math.abs(dy) <= gR && dx * dx + dy * dy <= gR2) {
          close = true;
          break;
        }
      }
    }
    if (close) {
      snake.grazeCooldowns.set(other.id, SKILL_CONFIG.grazeCd);
      refundCasterCd(snake, cdRefund);
      growSnake(world, snake, SKILL_CONFIG.grazeGrowth || 1, 1);
      world.spawnBurst(snake.x, snake.y, 1, 5);
      if (snake.id === world.localSnakeId) {
        world.pushSound('graze');
        world.addPopup(snake.x, snake.y - 20, `⚡ 闪避 +1星能 · -${cdRefund}s CD`, '#7dd3fc', 0.95, 0.78);
      }
      if (snake.playerId >= 0) {
        world.pushNetFx('graze', snake.playerId, snake.x, snake.y);
      }
      break;
    }
  }
}
