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
  getMechTier,
  isMechIntangible,
  queuePulseKnockback,
  resolveObstacleCollision,
  resolveStructureCollision,
} from './unit.js';
import {
  bounceMechOnCrash,
  growMech,
  refundCasterCd,
  syncMechMaxHp,
} from './progression.js';
import { handleMechDeath } from './death-respawn.js';

export function consumeShieldDeflect(world, mech, hitWall = false, label = '🛡️ 护盾抵挡强袭冲击!', rotateOnHit = true) {
  if (!mech) return;
  const tier = getMechTier(mech);
  const evo = tier.evoStage || 0;
  const charges = Math.max(1, mech.shieldCharges || 1);
  if (charges > 1) {
    mech.shieldCharges = charges - 1;
    mech.shieldTimer = Math.max(mech.shieldTimer || 0, 1.5);
  } else {
    mech.shieldCharges = 0;
    mech.shieldTimer = 0;
  }
  mech.spawnProtectTimer = Math.max(mech.spawnProtectTimer || 0, 0.45);

  const margin = HEAD_R + (mech.kind === 'bot' ? 6 : 10);
  mech.x = clamp(mech.x, margin, WORLD_W - margin);
  mech.y = clamp(mech.y, margin, WORLD_H - margin);
  if (rotateOnHit || hitWall) {
    const curAngle = mech.angle || 0;
    const nextAngle = hitWall
      ? Math.atan2(WORLD_H * 0.5 - mech.y, WORLD_W * 0.5 - mech.x)
      : normalizeAngle(curAngle + Math.PI * 0.78);
    mech.angle = nextAngle;
    mech.targetAngle = nextAngle;
    if (mech.input) mech.input.angle = nextAngle;
    mech.dirX = Math.cos(nextAngle);
    mech.dirY = Math.sin(nextAngle);
  }

  if (!world) return;

  if (mech.id === world.localMechId) {
    if (mech.ownSkill === 'shield') mech.featHits = (mech.featHits || 0) + 1;
    world.pushSound('shieldBlock');
    world.pushVibrate([18, 18, 28]);
    world.pushShake(8, 0.25);
    world.addPopup(mech.x, mech.y, '格挡', '#ffe5a2', 1, .56);
  }
  const knockR = Math.round(SKILL_CONFIG.shieldKnockRadius * tier.scale);
  if (world.duelMode || mech.playerId >= 0) {
    world.pushNetFx('shield', mech.playerId ?? -1, mech.x, mech.y, knockR);
  }
  const knockR2 = knockR * knockR;
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(mech.x, mech.y, knockR, '#f59e0b', 'shield', { radius: 16, alpha: 0.96, decay: 1.9 });
  } else {
    world.shockwaves.push({
      x: mech.x,
      y: mech.y,
      radius: 16,
      maxRadius: knockR,
      color: '#f59e0b',
      style: 'shield',
      alpha: 0.96,
    });
  }
  world.spawnBurst(mech.x, mech.y, '#fbbf24', 16, 1, { shape: 'spark', secondary: '#fef08a' });

  const selfTeam = mech.team ?? TEAM_RED;
  for (const other of [...world.mechs]) {
    if (!world.mechs.includes(other) || other === mech || isSameTeam(mech, other) || isMechIntangible(other)) continue;
    queuePulseKnockback(other, mech, 88, knockR, mech.id, world);
    const dx = other.x - mech.x;
    const dy = other.y - mech.y;
    if (dx * dx + dy * dy <= knockR2) {
      const res = damageMech(world, other, 24, mech.id, '被圣盾反震击杀', { color: '#f59e0b', mode: 'cut', ownerTeam: selfTeam });
      if (world.state !== 'playing') return;
      if (!res.killed && !res.blocked && evo >= 1 && world.mechs.includes(other) && (other.shieldTimer || 0) <= 0) {
        other.voltStunTimer = Math.max(other.voltStunTimer || 0, 0.6);
      }
    }
  }

  if (evo >= 1 && world.barrageArrows) {
    for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
      const ar = world.barrageArrows[ai];
      const dx = ar.x - mech.x;
      const dy = ar.y - mech.y;
      if (ar.owner !== mech.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.barrageArrows.splice(ai, 1);
      }
    }
  }
  if (evo >= 3) {
    for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
      const bz = world.blazeZones[zi];
      const dx = bz.x - mech.x;
      const dy = bz.y - mech.y;
      if (bz.owner !== mech.id && (bz.ownerTeam ?? world.getOwnerTeam(bz.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.blazeZones.splice(zi, 1);
      }
    }
    for (let di = world.decoys.length - 1; di >= 0; di--) {
      const dc = world.decoys[di];
      if (!dc) continue;
      const dx = dc.x - mech.x;
      const dy = dc.y - mech.y;
      if (dc.owner !== mech.id && (dc.team ?? world.getOwnerTeam(dc.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.destroyDecoy(di, '#f59e0b');
      }
    }
  }
  refundCasterCd(mech, evo >= 3 ? 2.0 : 1.0);
}

export function damageMech(world, target, amount, attackerId = null, reason = '被击杀', opts = {}) {
  if (!target || !(amount > 0)) return { killed: false, dmg: 0 };
  if (world && Array.isArray(world.mechs) && world.mechs.length > 0 && !world.mechs.includes(target)) {
    return { killed: false, dmg: 0 };
  }
  if (!opts.ignoreIntangible && isMechIntangible(target)) {
    return { killed: false, dmg: 0 };
  }
  if (!opts.bypassShield && (target.shieldTimer || 0) > 0) {
    const rotateOnHit = Boolean(opts.hitWall || opts.bounceOnSurvive);
    consumeShieldDeflect(world, target, Boolean(opts.hitWall), opts.shieldLabel || '🛡️ 护盾抵挡伤害!', rotateOnHit);
    return { killed: false, blocked: true, dmg: 0 };
  }
  syncMechMaxHp(target, false);

  const attacker = world && attackerId ? world.getMechById?.(attackerId) : null;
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

  const isLocalTarget = world && target.id === world.localMechId;
  const isLocalAttacker = world && attackerId === world.localMechId;
  if (isLocalAttacker && attacker && !isSameTeam(attacker, target)) {
    // Arrows from one fan or echoes in one blast share a hit count.
    // This runs after shield interception, so a block cannot start a combo.
    if (opts.volley) {
      const hits = (opts.volley.get(target.id) || 0) + 1;
      opts.volley.set(target.id, hits);
      attacker.featHits = Math.max(attacker.featHits || 0, hits);
    } else if (opts.feat && opts.feat === attacker.ownSkill) {
      attacker.featHits = (attacker.featHits || 0) + 1;
    }
  }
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
    const popCol = isLocalTarget
      ? '#fda4af'
      : (opts.spellblade ? '#fde047' : opts.ambush ? '#7dd3fc' : opts.empowered ? (opts.color || '#f59e0b') : (opts.color || '#fde047'));
    world.addPopup(
      target.x + (Math.random() - 0.5) * 14,
      target.y,
      String(-dmg),
      popCol,
      heavy || target.hp <= 0 ? 1.24 : 1.0,
      0.82,
      { channel: isLocalTarget ? 'taken' : 'dealt', targetId: target.id, amount: -dmg,
        vx: (Math.random() - .5) * 33, vy: heavy ? -108 : -86, gravity: 93 }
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
      bounceMechOnCrash(target, Boolean(opts.hitWall), opts.sourcePt || null);
    }
    return { killed: false, dmg };
  }

  handleMechDeath(world, target, attackerId, reason, opts.mode || 'cut', opts);
  return { killed: true, dmg };
}

export function resolveMechCollision(world, mech) {
  if (!world || !mech || mech.dead || world.state !== 'playing') return;
  const margin = HEAD_R + 6;
  const maxX = WORLD_W - margin;
  const maxY = WORLD_H - margin;
  if (mech.x < margin || mech.x > maxX || mech.y < margin || mech.y > maxY) {
    mech.x = clamp(mech.x, margin, maxX);
    mech.y = clamp(mech.y, margin, maxY);
  }

  if (isMechIntangible(mech)) return;

  const minSep = HEAD_R * 2 - 2;
  const minSep2 = minSep * minSep;
  for (let i = 0; i < world.mechs.length; i++) {
    const other = world.mechs[i];
    if (!other || other === mech || other.dead || isMechIntangible(other)) continue;
    // A dash crosses footprints. Ground separation from *either* unit used
    // to shove a stationary target ahead of a leap, reversing the impact.
    // Hostile attacks can still hit the caster during the wind-up.
    if (mech.dashTimer > 0 || other.dashTimer > 0) continue;
    if ((mech.pulsePlayerSafe && mech.pulseSafeOwnerId === other.id) || (other.pulsePlayerSafe && other.pulseSafeOwnerId === mech.id)) {
      continue;
    }
    const dx = mech.x - other.x;
    const dy = mech.y - other.y;
    if (Math.abs(dx) >= minSep || Math.abs(dy) >= minSep) continue;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minSep2) continue;
    const dist = Math.sqrt(d2);
    const nx = dist > 1e-4 ? dx / dist : (mech.id < other.id ? -1 : 1);
    const ny = dist > 1e-4 ? dy / dist : 0;
    const push = (minSep - dist) * 0.45;
    mech.x = clamp(mech.x + nx * push, margin, maxX);
    mech.y = clamp(mech.y + ny * push, margin, maxY);
    other.x = clamp(other.x - nx * push, margin, maxX);
    other.y = clamp(other.y - ny * push, margin, maxY);
    resolveObstacleCollision(mech);
    resolveObstacleCollision(other);
    if (world.structures) {
      resolveStructureCollision(mech, world.structures);
      resolveStructureCollision(other, world.structures);
    }
  }

  const headHit = HEAD_R * 2 - 3;
  const headHit2 = headHit * headHit;
  const segHit = HEAD_R + SEG_R - 3;
  const segHit2 = segHit * segHit;
  for (let di = world.decoys.length - 1; di >= 0; di--) {
    const dc = world.decoys[di];
    if (!dc || dc.owner === mech.id || (dc.team ?? world.getOwnerTeam(dc.owner)) === mech.team) continue;
    const hdx = mech.x - dc.x;
    const hdy = mech.y - dc.y;
    const hitDecoy = (Math.abs(hdx) <= headHit && Math.abs(hdy) <= headHit && hdx * hdx + hdy * hdy <= headHit2) ||
      dc.body.some((ds) => {
        const sdx = mech.x - ds.x;
        const sdy = mech.y - ds.y;
        return Math.abs(sdx) <= segHit && Math.abs(sdy) <= segHit && sdx * sdx + sdy * sdy <= segHit2;
      });
    if (hitDecoy) {
      damageMech(world, mech, 34, dc.owner, '触发敌方幻术诡雷', {
        bounceOnSurvive: true,
        sourcePt: dc,
        mode: 'cut',
        ownerTeam: dc.team,
      });
      if (world.state !== 'playing') return;
      const liveIdx = world.decoys.indexOf(dc);
      if (liveIdx >= 0) {
        if (typeof world.destroyDecoy === 'function') world.destroyDecoy(liveIdx, '#38bdf8', mech.id);
        else world.decoys.splice(liveIdx, 1);
      }
      return;
    }
  }
}

export function checkGraze(world, mech, dt) {
  if (!mech || mech.dead || !mech.grazeCooldowns) return;
  for (const [otherId, cd] of mech.grazeCooldowns.entries()) {
    const next = cd - dt;
    if (next <= 0) mech.grazeCooldowns.delete(otherId);
    else mech.grazeCooldowns.set(otherId, next);
  }
  if (isMechIntangible(mech)) return;

  const cdRefund = SKILL_CONFIG.grazeCdRefund || 0.45;
  const gR = HEAD_R + SEG_R + SKILL_CONFIG.grazeDist;
  const gR2 = gR * gR;
  const coreGrazeR = HEAD_R * 2 + SKILL_CONFIG.grazeDist + 10;
  const coreGrazeR2 = coreGrazeR * coreGrazeR;
  for (const other of world.mechs) {
    if (!other || other === mech || other.dead || isSameTeam(mech, other) || isMechIntangible(other)) continue;
    if ((mech.grazeCooldowns.get(other.id) || 0) > 0) continue;
    let close = false;
    const hdx = mech.x - other.x;
    const hdy = mech.y - other.y;
    if (Math.abs(hdx) <= coreGrazeR && Math.abs(hdy) <= coreGrazeR && hdx * hdx + hdy * hdy <= coreGrazeR2) {
      close = true;
    }
    if (!close && other.body) {
      for (let b = 0; b < other.body.length; b++) {
        const s = other.body[b];
        const dx = mech.x - s.x;
        const dy = mech.y - s.y;
        if (Math.abs(dx) <= gR && Math.abs(dy) <= gR && dx * dx + dy * dy <= gR2) {
          close = true;
          break;
        }
      }
    }
    if (close) {
      mech.grazeCooldowns.set(other.id, SKILL_CONFIG.grazeCd);
      refundCasterCd(mech, cdRefund);
      growMech(world, mech, SKILL_CONFIG.grazeGrowth || 1, 1);
      world.spawnBurst(mech.x, mech.y, 1, 5);
      if (mech.id === world.localMechId) {
        world.pushSound('graze');
        world.addPopup(mech.x, mech.y, '闪避', '#7dd3fc', 0.95, 0.78);
      }
      if (mech.playerId >= 0) {
        world.pushNetFx('graze', mech.playerId, mech.x, mech.y);
      }
      break;
    }
  }
}
