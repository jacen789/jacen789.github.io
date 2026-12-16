import {
  ARENA_OBSTACLES,
  HEAD_R,
  SEG_R,
  SKILL_CONFIG,
  SKILL_TYPES,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, clampRayEnd, normalizeAngle, pointToSegmentDistSq, segmentIntersectsCapsule } from '../core/math.js';
import { getSnakeTier, isSnakeIntangible } from './unit.js';
import {
  damageSnake,
  delayCasterCd,
  refundCasterCd,
  stripTail,
} from './combat.js';
import { damageNeutral, damageStructure } from './objectives.js';

export function fireBarrageSalvo(world, caster) {
  if (!world || !caster) return;
  const sx = caster.x;
  const sy = caster.y;
  const ownerTeam = caster.team ?? 1;
  const tier = getSnakeTier(caster);
  const maxRange = Math.round((SKILL_CONFIG.barrageRange || 520) * tier.scale);
  let baseAngle = caster.angle || 0;
  const maxAimDist = maxRange + 80;

  if (Number.isFinite(caster._ultAimAngle)) {
    baseAngle = caster._ultAimAngle;
    caster._ultAimAngle = null;
  } else {
    let bestD = maxAimDist;
    let bestAng = baseAngle;
    const maxCone = caster.kind === 'bot' ? 0.65 : Math.PI;
    for (const target of world.snakes) {
      if (!target || target === caster || (target.team ?? 1) === ownerTeam || isSnakeIntangible(target)) continue;
      if (world.isSnakeStealthedFrom?.(target, ownerTeam)) continue;
      const d = Math.hypot(target.x - sx, target.y - sy);
      if (d > 10 && d < bestD) {
        const ang = Math.atan2(target.y - sy, target.x - sx);
        if (Math.abs(normalizeAngle(ang - baseAngle)) <= maxCone) {
          bestD = d;
          bestAng = ang;
        }
      }
    }
    baseAngle = bestAng;
  }

  const ox = clamp(sx + Math.cos(baseAngle) * (HEAD_R + 8), 20, WORLD_W - 20);
  const oy = clamp(sy + Math.sin(baseAngle) * (HEAD_R + 8), 20, WORLD_H - 20);
  const spread = SKILL_CONFIG.barrageSpread || 0.24;
  const count = tier.barrageCount || SKILL_CONFIG.barrageCount || 3;
  const half = (count - 1) * 0.5;
  const ownerIdx = caster.playerId >= 0 ? caster.playerId : 15;
  const col = SKILL_TYPES.barrage?.color || '#84cc16';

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
      speed: SKILL_CONFIG.barrageSpeed || 740,
      radius: SKILL_CONFIG.barrageRadius || 11,
      dmg: SKILL_CONFIG.barrageDmg || 14,
      stripSegs: tier.barrageStrip || SKILL_CONFIG.barrageStripSegs || 1,
      slowDur: SKILL_CONFIG.barrageSlowDur || 0.40,
      headOnlySlow: true,
      drainCd: 0,
      pierce: false,
      wallPierce: false,
      explosive: false,
      blastRadius: 96,
      hitCdRefund: 0,
      style: 'arrow',
      pierceDecoy: (tier.evoStage || 0) >= 3,
      owner: caster.id,
      ownerIdx,
      ownerTeam,
      color: col,
    });
  }
  while (world.barrageArrows.length > 56) world.barrageArrows.shift();

  const local = world.getLocalSnake();
  if (caster.id === world.localSnakeId || (local && Math.hypot(sx - local.x, sy - local.y) < 700)) {
    world.pushSound('arrow');
  }
  if (world.duelMode) {
    world.pushNetFx('barrage', caster.playerId >= 0 ? caster.playerId : -1, ox, oy);
  }
}

export function stepBarrageArrows(world, dt) {
  if (!world.barrageArrows || world.barrageArrows.length === 0) return;
  const defaultSpeed = SKILL_CONFIG.barrageSpeed || 740;
  const defaultRad = SKILL_CONFIG.barrageRadius || 11;
  const defaultSlow = SKILL_CONFIG.barrageSlowDur || 0.40;
  const defaultStrip = SKILL_CONFIG.barrageStripSegs || 1;
  const defaultDmg = SKILL_CONFIG.barrageDmg || 14;
  const col = SKILL_TYPES.barrage?.color || '#84cc16';

  const detonateFireball = (ar, excludeSnakeId = null) => {
    if (!ar.explosive) return;
    world.detonateBlazeMine({
      x: ar.x,
      y: ar.y,
      r: ar.blastRadius || 96,
      proxR: 42,
      evoStage: 0,
      dmg: ar.dmg || 24,
      owner: ar.owner,
      ownerTeam: ar.ownerTeam ?? world.getOwnerTeam(ar.owner),
      excludeSnakeId,
      fuse: 0,
      maxFuse: 0.8,
    });
  };

  const triggerMageAaSplash = (ar, excludeSnakeId = null) => {
    if (!ar.isBasicAttack || !ar.empowered || ar.aaRole !== 'mage') return;
    const arTeam = ar.ownerTeam ?? world.getOwnerTeam(ar.owner);
    const splashR = ar.splashR || 78;
    const splashR2 = splashR * splashR;
    const isBlaze = ar.aaHero === 'blaze';
    const fxCol = isBlaze ? '#f97316' : '#38bdf8';
    world.addShockwave?.(ar.x, ar.y, splashR, fxCol, isBlaze ? 'blaze' : 'frost', { radius: 10, alpha: 0.72, decay: 3.1 });
    world.spawnBurst(ar.x, ar.y, fxCol, 6, 1, { shape: isBlaze ? 'spark' : 'shard' });
    for (const other of [...world.snakes]) {
      if (!world.snakes.includes(other)) continue;
      if (other.id === ar.owner || (other.team ?? 1) === arTeam || isSnakeIntangible(other)) continue;
      const dx = other.x - ar.x;
      const dy = other.y - ar.y;
      if (dx * dx + dy * dy > splashR2) continue;
      if (isBlaze) {
        other.woundTimer = Math.max(other.woundTimer || 0, 1.2);
        if (other.id !== excludeSnakeId) {
          damageSnake(world, other, 6, ar.owner, '被元素溅射击杀', {
            color: '#fb923c',
            mode: 'cut',
            ownerTeam: arTeam,
            dmgSource: 'basic',
          });
          if (world.state !== 'playing') return;
        }
      } else {
        other.voltStunTimer = Math.max(other.voltStunTimer || 0, 0.32);
      }
    }
  };

  for (let i = world.barrageArrows.length - 1; i >= 0; i--) {
    if (i >= world.barrageArrows.length) {
      i = world.barrageArrows.length;
      continue;
    }
    const ar = world.barrageArrows[i];
    if (!ar) continue;
    const removeArrow = () => {
      const idx = world.barrageArrows.indexOf(ar);
      if (idx >= 0) world.barrageArrows.splice(idx, 1);
    };
    const arSpeed = ar.speed || defaultSpeed;
    const rad = ar.radius || defaultRad;
    const slowDur = ar.isBasicAttack ? (ar.slowDur || 0) : (ar.slowDur || defaultSlow);
    const stripCount = ar.isBasicAttack ? (ar.stripSegs || 0) : (ar.stripSegs || defaultStrip);
    const arTeam = ar.ownerTeam ?? world.getOwnerTeam(ar.owner);
    const arDmgBase = ar.dmg || defaultDmg;
    const prevX = ar.x;
    const prevY = ar.y;
    const step = arSpeed * dt;
    ar.x += ar.dirX * step;
    ar.y += ar.dirY * step;
    ar.dist += step;

    let hitCover = false;
    if (!ar.pierce && !ar.wallPierce && ARENA_OBSTACLES && ARENA_OBSTACLES.length > 0) {
      for (let oi = 0; oi < ARENA_OBSTACLES.length; oi++) {
        const obs = ARENA_OBSTACLES[oi];
        if (!obs) continue;
        const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
        const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
        const x2 = Number.isFinite(obs.x2) ? obs.x2 : x1;
        const y2 = Number.isFinite(obs.y2) ? obs.y2 : y1;
        const hitR = (obs.r || 28) + rad * 0.45;
        if (segmentIntersectsCapsule(prevX, prevY, ar.x, ar.y, x1, y1, x2, y2, hitR)) {
          hitCover = true;
          break;
        }
      }
    }

    if (hitCover || ar.dist >= ar.maxRange || ar.x < 12 || ar.x > WORLD_W - 12 || ar.y < 12 || ar.y > WORLD_H - 12) {
      ar.x = clamp(ar.x, 20, WORLD_W - 20);
      ar.y = clamp(ar.y, 20, WORLD_H - 20);
      if (hitCover) {
        world.spawnBurst(ar.x, ar.y, ar.color || '#cbd5e1', 5, 1, { shape: 'spark' });
      }
      detonateFireball(ar);
      triggerMageAaSplash(ar);
      removeArrow();
      if (world.state !== 'playing') return;
      continue;
    }

    let consumed = false;
    let directHitSnakeId = null;
    const headHitR2 = (rad + HEAD_R + (ar.isBasicAttack ? 3 : 0)) ** 2;
    const bodyHitDist = rad + SEG_R;
    const bodyHitR2 = bodyHitDist * bodyHitDist;
    for (let d = world.decoys.length - 1; d >= 0; d--) {
      const dc = world.decoys[d];
      if (!dc || dc.owner === ar.owner || (dc.team ?? world.getOwnerTeam(dc.owner)) === arTeam) continue;
      let hitD = pointToSegmentDistSq(dc.x, dc.y, prevX, prevY, ar.x, ar.y) <= headHitR2;
      if (!hitD && dc.body) {
        for (let db = 0; db < dc.body.length; db++) {
          const sg = dc.body[db];
          if (pointToSegmentDistSq(sg.x, sg.y, prevX, prevY, ar.x, ar.y) <= bodyHitR2) {
            hitD = true;
            break;
          }
        }
      }
      if (hitD) {
        world.destroyDecoy(d, ar.color || col);
        if (world.state !== 'playing') return;
        if (!ar.pierceDecoy && !ar.pierce) {
          consumed = true;
          break;
        }
      }
    }
    if (consumed) {
      detonateFireball(ar);
      triggerMageAaSplash(ar);
      removeArrow();
      if (world.state !== 'playing') return;
      continue;
    }

    const minAx = (prevX < ar.x ? prevX : ar.x) - bodyHitDist;
    const maxAx = (prevX > ar.x ? prevX : ar.x) + bodyHitDist;
    const minAy = (prevY < ar.y ? prevY : ar.y) - bodyHitDist;
    const maxAy = (prevY > ar.y ? prevY : ar.y) + bodyHitDist;

    const snakeSnap = world._arrowSnapScratch || (world._arrowSnapScratch = []);
    snakeSnap.length = world.snakes.length;
    for (let si = 0; si < world.snakes.length; si++) snakeSnap[si] = world.snakes[si];

    for (let si = 0; si < snakeSnap.length; si++) {
      const target = snakeSnap[si];
      if (!world.snakes.includes(target)) continue;
      if (target.id === ar.owner || (target.team ?? 1) === arTeam || isSnakeIntangible(target)) continue;
      if (ar._piercedIds && ar._piercedIds.has(target.id)) continue;

      const hitHead = pointToSegmentDistSq(target.x, target.y, prevX, prevY, ar.x, ar.y) <= headHitR2;
      let hitBody = false;
      if (!hitHead && (target._minX === undefined || (target._maxX >= minAx && target._minX <= maxAx && target._maxY >= minAy && target._minY <= maxAy))) {
        const tb = target.body;
        if (tb) {
          for (let bi = 0; bi < tb.length; bi++) {
            const sg = tb[bi];
            if (pointToSegmentDistSq(sg.x, sg.y, prevX, prevY, ar.x, ar.y) <= bodyHitR2) {
              hitBody = true;
              break;
            }
          }
        }
      }
      if (!hitHead && !hitBody) continue;

      let dmg = ar.isBasicAttack ? arDmgBase : Math.round(arDmgBase * (hitHead ? 1.2 : 1.0));
      if (ar.isBasicAttack && ar.empowered && ar.aaRole === 'assassin') {
        const hpRatio = target.maxHp > 0 ? (target.hp ?? target.maxHp) / target.maxHp : 1;
        if (hpRatio < (ar.execThreshold || 0.45)) {
          dmg = Math.round(dmg * (ar.execMult || 1.45));
        }
      }

      const res = damageSnake(world, target, dmg, ar.owner, ar.isBasicAttack ? '被普攻击杀' : '被远程弹幕击杀', {
        color: ar.color || col,
        mode: ar.style === 'arrow' ? 'barrage' : 'cut',
        ownerTeam: arTeam,
        empowered: Boolean(ar.empowered),
        spellblade: Boolean(ar.spellblade),
        ambush: Boolean(ar.ambush),
        dmgSource: ar.isBasicAttack ? 'basic' : 'skill',
      });
      if (world.state !== 'playing') {
        if (!ar.pierce) removeArrow();
        return;
      }

      if (res.blocked) {
        world.spawnBurst(ar.x, ar.y, '#fbbf24', 6, 1, { shape: 'spark', secondary: '#fef08a' });
        if (typeof world.addShockwave === 'function') {
          world.addShockwave(ar.x, ar.y, 44, '#f59e0b', 'shield', { radius: 8, alpha: 0.8, decay: 3.0 });
        } else {
          world.shockwaves.push({ x: ar.x, y: ar.y, radius: 8, maxRadius: 44, color: '#f59e0b', style: 'shield', alpha: 0.8 });
        }
      } else {
        const caster = world.getSnakeById(ar.owner);
        if (ar.hitCdRefund > 0 && caster) {
          refundCasterCd(caster, ar.hitCdRefund, ar.hitCdExcludeSlot ?? -1);
        }
        // Support 3rd-hit empowered / Spellblade refraction: heal & haste lowest-HP ally within range
        if (ar.isBasicAttack && (ar.empowered || ar.spellblade) && ar.aaRole === 'support' && caster) {
          const healR = Math.max(ar.empowered ? (ar.allyHealR || 300) : 0, ar.spellblade ? (ar.spellbladeAllyHealR || 260) : 0);
          const healAmt = (ar.empowered ? (ar.allyHeal || 8) : 0) + (ar.spellblade ? (ar.spellbladeAllyHeal || 10) : 0);
          const healR2 = healR * healR;
          let bestAlly = null;
          let bestScore = Infinity;
          for (const ally of world.snakes) {
            if (!ally || ally.dead || (ally.team ?? 0) !== arTeam) continue;
            const dx = ally.x - target.x;
            const dy = ally.y - target.y;
            const d2 = dx * dx + dy * dy;
            if (d2 <= healR2) {
              const r = ally.maxHp > 0 ? (ally.hp ?? ally.maxHp) / ally.maxHp : 1;
              const score = r * 100 + (ally === caster ? 12 : 0);
              if (score < bestScore) {
                bestScore = score;
                bestAlly = ally;
              }
            }
          }
          if (bestAlly) {
            if (ar.empowered && (ar.allyHaste || 0) > 0) {
              bestAlly.hasteTimer = Math.max(bestAlly.hasteTimer || 0, ar.allyHaste || 0.6);
            }
            if (typeof world.healAlly === 'function') {
              world.healAlly(bestAlly, healAmt, '#fde047', caster);
            }
            world.addVfxArc?.(target.x, target.y, bestAlly.x, bestAlly.y, '#fde047', 'blessing', 0.28);
            world.spawnBurst(bestAlly.x, bestAlly.y, '#4ade80', 4, 1, { shape: 'cross' });
          }
        }
        if (!res.killed && world.snakes.includes(target)) {
          if (ar.drainCd > 0) delayCasterCd(target, ar.drainCd);
          if (ar.woundDur > 0 || ar.explosive) {
            target.woundTimer = Math.max(target.woundTimer || 0, ar.woundDur || SKILL_CONFIG.woundDuration || 2.2);
          }
          if (slowDur > 0 && (!ar.headOnlySlow || hitHead)) {
            target.voltStunTimer = Math.max(target.voltStunTimer || 0, slowDur);
          }
          if (stripCount > 0) {
            stripTail(world, target, stripCount, ar.owner, ar.color || col, ar.isBasicAttack ? '🎯 穿甲 ' : '🏹 破能 ');
          }
          const hitShape = (ar.style === 'ice' || ar.style === 'poison') ? 'shard' : 'spark';
          world.spawnBurst(ar.x, ar.y, ar.color || col, ar.isBasicAttack ? (ar.empowered ? 6 : 3) : 8, 1, { shape: hitShape });
          if (ar.style === 'javelin') {
            world.addShockwave?.(ar.x, ar.y, 58, ar.color || '#3b82f6', 'emp', { radius: 8, alpha: 0.82, decay: 2.8 });
          }
        }
      }

      if (ar.pierce) {
        if (!ar._piercedIds) ar._piercedIds = new Set();
        ar._piercedIds.add(target.id);
        continue;
      }
      directHitSnakeId = target.id;
      consumed = true;
      break;
    }

    if (!consumed && Array.isArray(world.structures)) {
      for (let si = 0; si < world.structures.length; si++) {
        const s = world.structures[si];
        if (!s || s.destroyed || s.team === arTeam) continue;
        if (ar._piercedIds && ar._piercedIds.has(s.id)) continue;
        const hitR = rad + (s.r || 36);
        if (pointToSegmentDistSq(s.x, s.y, prevX, prevY, ar.x, ar.y) <= hitR * hitR) {
          damageStructure(world, s, arDmgBase, ar.owner, { ownerTeam: arTeam });
          world.spawnBurst(ar.x, ar.y, ar.color || col, 4, 1, { shape: 'spark' });
          if (world.state !== 'playing') {
            if (!ar.pierce) removeArrow();
            return;
          }
          if (ar.pierce) {
            if (!ar._piercedIds) ar._piercedIds = new Set();
            ar._piercedIds.add(s.id);
          } else {
            consumed = true;
            break;
          }
        }
      }
    }

    if (!consumed && Array.isArray(world.neutrals)) {
      for (let ci = 0; ci < world.neutrals.length; ci++) {
        const camp = world.neutrals[ci];
        if (!camp || !camp.alive) continue;
        if (ar._piercedIds && ar._piercedIds.has(camp.id)) continue;
        const hitR = rad + (camp.r || 28);
        if (pointToSegmentDistSq(camp.x, camp.y, prevX, prevY, ar.x, ar.y) <= hitR * hitR) {
          damageNeutral(world, camp, arDmgBase, ar.owner, { ownerTeam: arTeam });
          world.spawnBurst(ar.x, ar.y, ar.color || col, 4, 1, { shape: 'spark' });
          if (ar.pierce) {
            if (!ar._piercedIds) ar._piercedIds = new Set();
            ar._piercedIds.add(camp.id);
          } else {
            consumed = true;
            break;
          }
        }
      }
    }

    if (consumed) {
      detonateFireball(ar, directHitSnakeId);
      triggerMageAaSplash(ar, directHitSnakeId);
      removeArrow();
      if (world.state !== 'playing') return;
    }
  }
}

export function queueSniperShot(world, caster) {
  if (!world || !caster) return;
  const sx = caster.x;
  const sy = caster.y;
  const ownerTeam = caster.team ?? 1;
  const baseAngle = caster.angle || 0;
  const tier = getSnakeTier(caster);
  const range = Math.round((SKILL_CONFIG.sniperRange || 760) * tier.scale);
  const width = Math.round((SKILL_CONFIG.sniperWidth || 16) * tier.scale);
  const maxSearch = range + 120;

  let targetId = null;
  let bestDist = maxSearch;
  let aimAngle = baseAngle;
  let manualAim = false;
  if (Number.isFinite(caster._ultAimAngle)) {
    aimAngle = caster._ultAimAngle;
    caster._ultAimAngle = null;
    manualAim = true;
  } else {
    for (const target of world.snakes) {
      if (!target || target === caster || (target.team ?? 1) === ownerTeam || isSnakeIntangible(target)) continue;
      if (world.isSnakeStealthedFrom?.(target, ownerTeam)) continue;
      const d = Math.hypot(target.x - sx, target.y - sy);
      if (d > 10 && d < bestDist) {
        bestDist = d;
        targetId = target.id;
        aimAngle = Math.atan2(target.y - sy, target.x - sx);
      }
    }
  }

  const ox = clamp(sx + Math.cos(aimAngle) * (HEAD_R + 8), 20, WORLD_W - 20);
  const oy = clamp(sy + Math.sin(aimAngle) * (HEAD_R + 8), 20, WORLD_H - 20);
  const end = clampRayEnd(ox, oy, aimAngle, range, WORLD_W, WORLD_H);
  const windup = tier.sniperWindup || SKILL_CONFIG.sniperWindup || 0.45;
  const life = SKILL_CONFIG.sniperFlashLife || 0.26;

  world.sniperBeams.push({
    owner: caster.id,
    ownerIdx: caster.playerId >= 0 ? caster.playerId : 15,
    ownerTeam,
    targetId,
    manualAim,
    x1: ox,
    y1: oy,
    x2: end.x2,
    y2: end.y2,
    angle: aimAngle,
    range,
    width,
    evoStage: tier.evoStage || 0,
    bodyStrip: tier.sniperStrip || SKILL_CONFIG.sniperBodyStrip || 2,
    pierceDecoy: (tier.evoStage || 0) >= 2,
    windup,
    maxWindup: windup,
    life,
    maxLife: life,
    fired: false,
    color: SKILL_TYPES.sniper?.color || '#3b82f6',
  });
  while (world.sniperBeams.length > 8) world.sniperBeams.shift();
}

export function stepSniperBeams(world, dt) {
  if (!world.sniperBeams || world.sniperBeams.length === 0) return;
  const lockTail = SKILL_CONFIG.sniperLockTail || 0.18;
  const defaultStrip = SKILL_CONFIG.sniperBodyStrip || 2;
  const col = SKILL_TYPES.sniper?.color || '#3b82f6';

  for (let i = world.sniperBeams.length - 1; i >= 0; i--) {
    if (i >= world.sniperBeams.length) {
      i = world.sniperBeams.length;
      continue;
    }
    const bm = world.sniperBeams[i];
    if (!bm) continue;
    const removeBeam = () => {
      const idx = world.sniperBeams.indexOf(bm);
      if (idx >= 0) world.sniperBeams.splice(idx, 1);
    };
    const bodyStrip = bm.bodyStrip || defaultStrip;
    const range = bm.range || SKILL_CONFIG.sniperRange || 760;
    const width = bm.width || SKILL_CONFIG.sniperWidth || 16;

    if (!bm.fired && bm.windup > 0) {
      bm.windup = Math.max(0, bm.windup - dt);
      const caster = world.getSnakeById(bm.owner);
      if (!caster || world.state !== 'playing') {
        removeBeam();
        continue;
      }
      if (Math.hypot(caster.x - bm.x1, caster.y - bm.y1) > 180) {
        removeBeam();
        continue;
      }

      if (!bm.manualAim && bm.windup > lockTail) {
        const tgt = bm.targetId != null ? world.getSnakeById(bm.targetId) : null;
        const bmTeamTrack = bm.ownerTeam ?? world.getOwnerTeam(bm.owner);
        if (tgt && !isSnakeIntangible(tgt) && !world.isSnakeStealthedFrom?.(tgt, bmTeamTrack) && Math.hypot(tgt.x - caster.x, tgt.y - caster.y) <= range + 120) {
          bm.angle = Math.atan2(tgt.y - caster.y, tgt.x - caster.x);
        } else {
          bm.angle = caster.angle;
        }
      }
      bm.x1 = clamp(caster.x + Math.cos(bm.angle) * (HEAD_R + 8), 20, WORLD_W - 20);
      bm.y1 = clamp(caster.y + Math.sin(bm.angle) * (HEAD_R + 8), 20, WORLD_H - 20);
      const end = clampRayEnd(bm.x1, bm.y1, bm.angle, range, WORLD_W, WORLD_H);
      bm.x2 = end.x2;
      bm.y2 = end.y2;

      if (bm.windup === 0) {
        bm.fired = true;
        const local = world.getLocalSnake();
        if (bm.owner === world.localSnakeId || (local && Math.hypot(bm.x1 - local.x, bm.y1 - local.y) < 850)) {
          world.pushSound('sniper');
        }
        if (bm.owner === world.localSnakeId) {
          world.pushShake(4.5, 0.14);
        }
        if (world.duelMode) {
          world.pushNetFx('sniper', bm.ownerIdx ?? -1, bm.x1, bm.y1);
        }

        const bmTeam = bm.ownerTeam ?? world.getOwnerTeam(bm.owner);
        const rayDx = Math.cos(bm.angle);
        const rayDy = Math.sin(bm.angle);
        let bestDecoyProj = Math.hypot(bm.x2 - bm.x1, bm.y2 - bm.y1);
        let hitDecoyIdx = -1;
        let hitDecoyPt = null;

        const headBeamR2 = (width + HEAD_R) * (width + HEAD_R);
        const segBeamR2 = (width + SEG_R) * (width + SEG_R);
        for (let d = world.decoys.length - 1; d >= 0; d--) {
          const dc = world.decoys[d];
          if (!dc || dc.owner === bm.owner || (dc.team ?? world.getOwnerTeam(dc.owner)) === bmTeam) continue;
          let dcHitProj = Infinity;
          let dcPt = null;
          const hProj = (dc.x - bm.x1) * rayDx + (dc.y - bm.y1) * rayDy;
          if (hProj >= 0 && hProj < bestDecoyProj &&
              pointToSegmentDistSq(dc.x, dc.y, bm.x1, bm.y1, bm.x2, bm.y2) <= headBeamR2) {
            dcHitProj = hProj;
            dcPt = dc;
          }
          const dBody = dc.body;
          if (dBody) {
            for (let p = 0; p < dBody.length; p++) {
              const pt = dBody[p];
              const proj = (pt.x - bm.x1) * rayDx + (pt.y - bm.y1) * rayDy;
              if (proj >= 0 && proj < bestDecoyProj && proj < dcHitProj &&
                  pointToSegmentDistSq(pt.x, pt.y, bm.x1, bm.y1, bm.x2, bm.y2) <= segBeamR2) {
                dcHitProj = proj;
                dcPt = pt;
              }
            }
          }
          if (dcPt) {
            if (bm.pierceDecoy) {
              world.destroyDecoy(d, col);
              if (world.state !== 'playing') return;
            } else if (dcHitProj < bestDecoyProj) {
              bestDecoyProj = dcHitProj;
              hitDecoyIdx = d;
              hitDecoyPt = dcPt;
            }
          }
        }
        if (!bm.pierceDecoy && hitDecoyIdx >= 0 && hitDecoyPt) {
          bm.x2 = bm.x1 + rayDx * bestDecoyProj;
          bm.y2 = bm.y1 + rayDy * bestDecoyProj;
          world.destroyDecoy(hitDecoyIdx, col);
          if (world.state !== 'playing') return;
        }

        let blastX = bm.x2;
        let blastY = bm.y2;
        for (const target of [...world.snakes]) {
          if (!world.snakes.includes(target) || target.id === bm.owner || (target.team ?? 1) === bmTeam || isSnakeIntangible(target)) continue;
          const hitHead = pointToSegmentDistSq(target.x, target.y, bm.x1, bm.y1, bm.x2, bm.y2) <= headBeamR2;
          let hitBody = false;
          if (!hitHead && target.body) {
            for (let bi = 0; bi < target.body.length; bi++) {
              const sg = target.body[bi];
              if (pointToSegmentDistSq(sg.x, sg.y, bm.x1, bm.y1, bm.x2, bm.y2) <= segBeamR2) {
                hitBody = true;
                break;
              }
            }
          }
          if (!hitHead && !hitBody) continue;
          blastX = target.x;
          blastY = target.y;

          const dmg = (hitHead ? 38 : 24) + (bm.evoStage || 0) * 4;
          const res = damageSnake(world, target, dmg, bm.owner, '被狙光穿刺击杀', {
            color: col,
            mode: 'sniper',
            ownerTeam: bmTeam,
            shieldLabel: '🛡️ 护盾抵挡狙光穿刺!',
          });
          if (world.state !== 'playing') return;
          if (!res.blocked && !res.killed && world.snakes.includes(target)) {
            const stripped = stripTail(world, target, bodyStrip, bm.owner, col, '🎯 狙击削能 ');
            if (stripped > 0) {
              if (target.id === world.localSnakeId) world.pushSound('cut');
            }
            world.spawnBurst(target.x, target.y, col, 12, 1, { shape: 'spark', secondary: '#bae6fd' });
            world.addShockwave?.(target.x, target.y, 64, col, 'emp', { radius: 8, alpha: 0.88, decay: 2.6 });
            target.voltStunTimer = Math.max(target.voltStunTimer || 0, 0.35);
          }
        }

        const beamDmg = 32 + (bm.evoStage || 0) * 4;
        for (const s of [...(world.structures || [])]) {
          if (!s || s.destroyed || s.team === bmTeam) continue;
          const sr = width + (s.r || 36);
          if (pointToSegmentDistSq(s.x, s.y, bm.x1, bm.y1, bm.x2, bm.y2) <= sr * sr) {
            damageStructure(world, s, beamDmg, bm.owner, { ownerTeam: bmTeam });
            world.spawnBurst(s.x, s.y, col, 10, 1, { shape: 'spark', secondary: '#bae6fd' });
            if (world.state !== 'playing') return;
          }
        }
        for (const camp of [...(world.neutrals || [])]) {
          if (!camp || !camp.alive) continue;
          const cr = width + (camp.r || 28);
          if (pointToSegmentDistSq(camp.x, camp.y, bm.x1, bm.y1, bm.x2, bm.y2) <= cr * cr) {
            damageNeutral(world, camp, beamDmg, bm.owner, { ownerTeam: bmTeam });
            world.spawnBurst(camp.x, camp.y, col, 10, 1, { shape: 'spark', secondary: '#bae6fd' });
          }
        }

        world.spawnBurst(bm.x1, bm.y1, col, 8, 1, { shape: 'spark', secondary: '#ffffff', speedMin: 60, speedSpan: 130 });
        if ((bm.evoStage || 0) >= 3) {
          const blastR = 72;
          const blastR2 = blastR * blastR;
          if (typeof world.addShockwave === 'function') {
            world.addShockwave(blastX, blastY, blastR, col, 'emp', { radius: 10, alpha: 0.94, decay: 2.2 });
          } else {
            world.shockwaves.push({ x: blastX, y: blastY, radius: 10, maxRadius: blastR, color: col, style: 'emp', alpha: 0.94 });
          }
          world.spawnBurst(blastX, blastY, col, 14, 1, { shape: 'shard', secondary: '#bae6fd' });
          for (const target of world.snakes) {
            if (!target || target.id === bm.owner || (target.team ?? 1) === bmTeam || isSnakeIntangible(target)) continue;
            const dx = target.x - blastX;
            const dy = target.y - blastY;
            if (dx * dx + dy * dy <= blastR2) {
              target.voltStunTimer = Math.max(target.voltStunTimer || 0, 0.45);
            }
          }
        }
      }
      continue;
    }

    if (bm.fired) {
      bm.life -= dt;
      if (bm.life <= 0) removeBeam();
    }
  }
}
