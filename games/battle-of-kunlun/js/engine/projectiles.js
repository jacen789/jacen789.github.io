import {
  HEAD_R,
  HERO_ROSTER,
  SEG_R,
  SKILL_CONFIG,
  SKILL_TYPES,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clampRayEnd, lineBlockedByWalls, normalizeAngle, pointToSegmentDistSq } from '../core/math.js';
import { showShotContact } from './world-vfx.js';
import { isOnWater } from '../core/valley.js';
import { planSalvo, shotEnd, shotOrigin } from '../core/skill-targeting.js';
import { getMechTier, isMechIntangible } from './unit.js';
import {
  damageMech,
  delayCasterCd,
  refundCasterCd,
  stripTail,
} from './combat.js';
import { damageFieldTarget, damageStructure, fieldTargets } from './objectives.js';
import { damageMinion, slowMinion } from './minions.js';

function nextSalvo(world, caster, range, sniper) {
  const { salvo, input } = caster;
  const manual = input?.attackHeld ? input.attackAimAngle : null;
  const plan = salvo?.first ?? planSalvo(world, caster, range, sniper, manual, salvo?.angle);
  if (salvo) {
    salvo.first = null;
    salvo.angle = plan.angle;
  }
  caster.castAimAngle = plan.angle;
  return plan;
}

export function fireBarrageSalvo(world, caster) {
  if (!world || !caster) return;
  const sx = caster.x;
  const sy = caster.y;
  const ownerTeam = caster.team ?? 1;
  const tier = getMechTier(caster);
  const maxRange = Math.round((SKILL_CONFIG.barrageRange || 520) * tier.scale);
  const { angle: baseAngle } = nextSalvo(world, caster, maxRange, false);
  caster.castAnimTimer = Math.max(.19, caster.castAnimTimer || 0);
  const { x: ox, y: oy } = shotOrigin(caster, baseAngle);
  const spread = SKILL_CONFIG.barrageSpread || 0.24;
  const count = tier.barrageCount || SKILL_CONFIG.barrageCount || 3;
  const half = (count - 1) * 0.5;
  const ownerIdx = caster.playerId >= 0 ? caster.playerId : 15;
  const col = SKILL_TYPES.barrage?.color || '#84cc16';
  const volley = caster.id === world.localMechId ? new Map() : null;

  const origin = { x: sx, y: sy };
  for (let k = 0; k < count; k++) {
    const ang = normalizeAngle(baseAngle + (k - half) * spread);
    world.barrageArrows.push({
      volley, origin,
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

  const local = world.getLocalMech();
  if (caster.id === world.localMechId || (local && Math.hypot(sx - local.x, sy - local.y) < 700)) {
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
  let returns;
  const defaultStrip = SKILL_CONFIG.barrageStripSegs || 1;
  const defaultDmg = SKILL_CONFIG.barrageDmg || 14;
  const col = SKILL_TYPES.barrage?.color || '#84cc16';

  const detonateFireball = (ar, directTarget = null) => {
    if (!ar.explosive) return;
    world.detonateBlazeMine({
      x: ar.x,
      y: ar.y,
      r: ar.blastRadius || 96,
      proxR: 42,
      evoStage: 0,
      dmg: ar.dmg || 24,
      owner: ar.owner,
      origin: ar.origin,
      ownerTeam: ar.ownerTeam ?? world.getOwnerTeam(ar.owner),
      directTarget,
      fuse: 0,
      maxFuse: 0.8,
    });
  };

  const triggerMageAaSplash = (ar, directTarget = null) => {
    if (!ar.isBasicAttack || !ar.empowered || ar.aaRole !== 'mage') return;
    const arTeam = ar.ownerTeam ?? world.getOwnerTeam(ar.owner);
    const splashR = ar.splashR || 78;
    const splashR2 = splashR * splashR;
    const element = ar.aaHero || 'frost';
    const hot = element === 'blaze' || element === 'drought';
    const fxCol = element === 'blaze' ? '#f97316' : element === 'venom' ? '#4adbb0'
      : element === 'drought' ? '#ffb943' : '#38bdf8';
    world.addShockwave?.(ar.x, ar.y, splashR, fxCol, element, { radius: 10, alpha: 0.72, decay: 3.1 });
    world.spawnBurst(ar.x, ar.y, fxCol, 5, 1, { shape: hot ? 'spark' : 'shard' });
    for (const other of [...world.mechs]) {
      if (!world.mechs.includes(other)) continue;
      if (other.id === ar.owner || (other.team ?? 1) === arTeam || isMechIntangible(other)) continue;
      const dx = other.x - ar.x;
      const dy = other.y - ar.y;
      if (dx * dx + dy * dy > splashR2) continue;
      if (element === 'blaze' || element === 'venom') {
        other.woundTimer = Math.max(other.woundTimer || 0, element === 'venom' ? 1.6 : 1.2);
      }
      if (element === 'frost' || (element === 'venom' && isOnWater(world, other))) {
        other.voltStunTimer = Math.max(other.voltStunTimer || 0, .32);
      }
      // The dry patch or incoming wave matters at impact, not at launch.
      if ((element === 'blaze' && other !== directTarget) || (element === 'drought' && !isOnWater(world, other))) {
        damageMech(world, other, 6, ar.owner, '被热浪灼伤', {
          color: fxCol, mode: 'cut', ownerTeam: arTeam, dmgSource: 'basic',
        });
        if (world.state !== 'playing') return;
      }
    }
    const caster = world.getMechById?.(ar.owner) || null;
    for (const m of world.minions || []) {
      if (!m || !m.alive || m.team === arTeam) continue;
      const mr = splashR + (m.r || 16);
      const dx = m.x - ar.x;
      const dy = m.y - ar.y;
      if (dx * dx + dy * dy > mr * mr) continue;
      if (element === 'frost' || (element === 'venom' && isOnWater(world, m))) {
        slowMinion(m, 0.45);
      }
      if ((element === 'blaze' && m !== directTarget) || (element === 'drought' && !isOnWater(world, m))) {
        damageMinion(world, m, 6, arTeam, caster);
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
      if (idx < 0) return;
      world.barrageArrows.splice(idx, 1);
      // A low-rate peer sees a snapshot every 67–100 ms. Cover only those
      // flights that fit between samples, including one integration step.
      if (ar.isBasicAttack && HERO_ROSTER[ar.aaHeroIdx] && ar.dist <= ar.speed * .135) {
        const contact = {
          heroIdx: ar.aaHeroIdx, team: arTeam, angle: normalizeAngle(ar.angle),
          distance: Math.round(ar.dist), empowered: !!ar.empowered, spellblade: !!ar.spellblade,
        };
        showShotContact(world, ar.x, ar.y, contact);
        if (world.duelMode) world.pushNetFx('contact', -1, ar.x, ar.y, contact);
      }
    };
    const arSpeed = ar.speed || defaultSpeed;
    const rad = ar.radius || defaultRad;
    const slowDur = ar.slowDur ?? (ar.isBasicAttack ? 0 : defaultSlow);
    const stripCount = ar.stripSegs ?? (ar.isBasicAttack ? 0 : defaultStrip);
    const arTeam = ar.ownerTeam ?? world.getOwnerTeam(ar.owner);
    const arDmgBase = ar.dmg || defaultDmg;
    const prevX = ar.x;
    const prevY = ar.y;
    // The terrain is static. Clip once, then sweep the last partial step
    // before retiring this arrow. A slow frame must not erase a hit.
    if (ar.stopDist == null) {
      const angle = ar.angle ?? Math.atan2(ar.dirY, ar.dirX);
      const end = shotEnd(world, ar, angle, ar.maxRange - ar.dist, rad, ar.pierce || ar.wallPierce);
      ar.stopDist = ar.dist + end.dist;
      ar.hitsWall = end.hit;
    }
    const remaining = ar.stopDist - ar.dist;
    const step = Math.min(remaining, arSpeed * dt);
    ar.x += ar.dirX * step;
    ar.y += ar.dirY * step;
    ar.dist += step;
    const finished = step >= remaining;
    if (ar.style === 'fireball') {
      // Sweep even on a slow frame. Give an ignited footprint a short
      // bright fuse, don't mutate the mine array in the projectile pass.
      for (const mine of world.blazeZones) {
        if (mine.owner !== ar.owner || mine.fuse <= .12) continue;
        if (pointToSegmentDistSq(mine.x, mine.y, prevX, prevY, ar.x, ar.y) <= (rad + 20) ** 2) {
          mine.life = mine.fuse = .12;
        }
      }
    }

    let consumed = false;
    let directTarget = null;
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

    const mechSnap = world._arrowSnapScratch || (world._arrowSnapScratch = []);
    mechSnap.length = world.mechs.length;
    for (let si = 0; si < world.mechs.length; si++) mechSnap[si] = world.mechs[si];

    for (let si = 0; si < mechSnap.length; si++) {
      const target = mechSnap[si];
      if (!world.mechs.includes(target)) continue;
      if (target.id === ar.owner || (target.team ?? 1) === arTeam || isMechIntangible(target)) continue;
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

      const res = damageMech(world, target, dmg, ar.owner, ar.isBasicAttack ? '被普攻击杀' : '被远程弹幕击杀', {
        color: ar.color || col,
        mode: ar.style === 'arrow' ? 'barrage' : 'cut',
        volley: ar.volley,
        feat: ar.style === 'javelin' && ar.owner === world.localMechId &&
          lineBlockedByWalls(ar.x - ar.dirX * ar.dist, ar.y - ar.dirY * ar.dist, target.x, target.y, world.obstacles) ? 'sniper' : null,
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
        // A returning scute is a new, dodgeable shot along the incoming
        // ray. It carries no stolen effects, homing, splash or second bounce.
        if (target.ownSkill === 'shield' && !ar.pierce && !ar.explosive && ar.style !== 'scute') {
          returns ??= [];
          returns.push({
            origin: { x: target.x, y: target.y },
            x: ar.x, y: ar.y, dirX: -ar.dirX, dirY: -ar.dirY, angle: Math.atan2(-ar.dirY, -ar.dirX),
            owner: target.id, ownerIdx: target.playerId >= 0 ? target.playerId : 15, ownerTeam: target.team,
            style: 'scute', color: '#ffc969', dist: 0, speed: 680, radius: 10, maxRange: 520,
            stripSegs: 0, slowDur: 0, dmg: Math.min(16, arDmgBase),
          });
          ar.reflected = true;
        }
        world.spawnBurst(ar.x, ar.y, '#fbbf24', 6, 1, { shape: 'spark', secondary: '#fef08a' });
        if (typeof world.addShockwave === 'function') {
          world.addShockwave(ar.x, ar.y, 44, '#f59e0b', 'shield', { radius: 8, alpha: 0.8, decay: 3.0 });
        } else {
          world.shockwaves.push({ x: ar.x, y: ar.y, radius: 8, maxRadius: 44, color: '#f59e0b', style: 'shield', alpha: 0.8 });
        }
      } else {
        const caster = world.getMechById(ar.owner);
        if (ar.hitCdRefund > 0 && caster && res.dmg > 0) {
          if (Number.isInteger(ar.refundSlot)) {
            // A piercing skill can hit a whole line, but only its first
            // damaging hit shortens that skill's next cast.
            const cds = caster.skillCooldowns;
            cds[ar.refundSlot] = Math.max(0, cds[ar.refundSlot] - ar.hitCdRefund);
            ar.hitCdRefund = 0;
          } else {
            refundCasterCd(caster, ar.hitCdRefund, ar.hitCdExcludeSlot ?? -1);
          }
        }
        // Support 3rd-hit empowered / Spellblade refraction: heal & haste lowest-HP ally within range
        if (ar.isBasicAttack && (ar.empowered || ar.spellblade) && ar.aaRole === 'support' && caster) {
          const healR = Math.max(ar.empowered ? (ar.allyHealR || 300) : 0, ar.spellblade ? (ar.spellbladeAllyHealR || 260) : 0);
          const healAmt = (ar.empowered ? (ar.allyHeal || 8) : 0) + (ar.spellblade ? (ar.spellbladeAllyHeal || 10) : 0);
          const healR2 = healR * healR;
          let bestAlly = null;
          let bestScore = Infinity;
          for (const ally of world.mechs) {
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
        if (!res.killed && world.mechs.includes(target)) {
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
          const hitShape = (ar.style === 'scute' || ar.style === 'claw') ? 'shard' : 'spark';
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
      directTarget = target;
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
          directTarget = s;
          const hit = damageStructure(world, s, arDmgBase, ar.owner, {
            ownerTeam: arTeam, origin: ar.origin, skillId: ar.skillId,
          });
          if (hit.dmg) world.spawnBurst(ar.x, ar.y, ar.color || col, 4, 1, { shape: 'spark' });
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

    if (!consumed) {
      for (const camp of fieldTargets(world, arTeam)) {
        if (!camp || !camp.alive) continue;
        if (ar._piercedIds && ar._piercedIds.has(camp.id)) continue;
        const hitR = rad + (camp.r || 28);
        if (pointToSegmentDistSq(camp.x, camp.y, prevX, prevY, ar.x, ar.y) <= hitR * hitR) {
          directTarget = camp;
          damageFieldTarget(world, camp, arDmgBase, ar.owner, { ownerTeam: arTeam });
          if (slowDur > 0 && !ar.headOnlySlow && camp.alive) slowMinion(camp, slowDur);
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

    if (consumed || finished) {
      if (!consumed && ar.hitsWall) {
        world.spawnBurst(ar.x, ar.y, ar.color || '#cbd5e1', 5, 1, { shape: 'spark' });
      }
      detonateFireball(ar, directTarget);
      if (!ar.reflected) triggerMageAaSplash(ar, directTarget);
      removeArrow();
      if (world.state !== 'playing') return;
    }
  }
  // A high-tier block can clear other projectiles. Insert these only
  // after iteration, once, without stepping the return in the same tick.
  if (returns) world.barrageArrows.push(...returns);
}

export function queueSniperShot(world, caster) {
  if (!world || !caster) return;
  const ownerTeam = caster.team ?? 1;
  const tier = getMechTier(caster);
  const range = Math.round((SKILL_CONFIG.sniperRange || 760) * tier.scale);
  const width = Math.round((SKILL_CONFIG.sniperWidth || 16) * tier.scale);

  const { angle: aimAngle, targetId } = nextSalvo(world, caster, range, true);
  const { x: ox, y: oy } = shotOrigin(caster, aimAngle);
  const end = clampRayEnd(ox, oy, aimAngle, range, WORLD_W, WORLD_H);
  const windup = SKILL_CONFIG.sniperWindup;
  const life = SKILL_CONFIG.sniperFlashLife || 0.26;

  world.sniperBeams.push({
    owner: caster.id,
    ownerIdx: caster.playerId >= 0 ? caster.playerId : 15,
    ownerTeam,
    targetId,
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
  const lockTail = SKILL_CONFIG.sniperLockTail;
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
      // Do not add a frame at rates where half a second falls exactly
      // on a tick but repeated subtraction leaves a positive epsilon.
      bm.windup = bm.windup <= dt + 1e-8 ? 0 : bm.windup - dt;
      const caster = world.getMechById(bm.owner);
      if (!caster || world.state !== 'playing') {
        removeBeam();
        continue;
      }
      if (Math.hypot(caster.x - bm.x1, caster.y - bm.y1) > 180) {
        removeBeam();
        continue;
      }

      if (bm.targetId != null && bm.windup > lockTail) {
        const tgt = world.getMechById(bm.targetId);
        const bmTeamTrack = bm.ownerTeam ?? world.getOwnerTeam(bm.owner);
        if (tgt && !isMechIntangible(tgt) && !world.isMechStealthedFrom?.(tgt, bmTeamTrack) && Math.hypot(tgt.x - caster.x, tgt.y - caster.y) <= range + 120) {
          bm.angle = Math.atan2(tgt.y - caster.y, tgt.x - caster.x);
        } else {
          // Keep the advertised ray at the last visible bearing. Do
          // not reveal a hidden enemy or swing back to walking direction.
          bm.targetId = null;
        }
      }
      if (caster.salvo) caster.salvo.angle = bm.angle;
      caster.castAimAngle = bm.angle;
      caster.castAnimTimer = bm.windup > 0 ? .21 : .17;
      ({ x: bm.x1, y: bm.y1 } = shotOrigin(caster, bm.angle));
      const end = clampRayEnd(bm.x1, bm.y1, bm.angle, range, WORLD_W, WORLD_H);
      bm.x2 = end.x2;
      bm.y2 = end.y2;

      if (bm.windup === 0) {
        bm.fired = true;
        const local = world.getLocalMech();
        if (bm.owner === world.localMechId || (local && Math.hypot(bm.x1 - local.x, bm.y1 - local.y) < 850)) {
          world.pushSound('sniper');
        }
        if (bm.owner === world.localMechId) {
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
        for (const target of [...world.mechs]) {
          if (!world.mechs.includes(target) || target.id === bm.owner || (target.team ?? 1) === bmTeam || isMechIntangible(target)) continue;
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
          const res = damageMech(world, target, dmg, bm.owner, '被长虹贯日击杀', {
            color: col,
            mode: 'sniper',
            feat: bm.owner === world.localMechId &&
              lineBlockedByWalls(bm.x1, bm.y1, target.x, target.y, world.obstacles) ? 'sniper' : null,
            ownerTeam: bmTeam,
            shieldLabel: '🛡️ 护盾抵挡长虹贯日!',
          });
          if (world.state !== 'playing') return;
          if (!res.blocked && !res.killed && world.mechs.includes(target)) {
            const stripped = stripTail(world, target, bodyStrip, bm.owner, col, '🎯 狙击削能 ');
            if (stripped > 0) {
              if (target.id === world.localMechId) world.pushSound('cut');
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
            const hit = damageStructure(world, s, beamDmg, bm.owner, { ownerTeam: bmTeam, skillId: 'sniper' });
            if (hit.dmg) world.spawnBurst(s.x, s.y, col, 10, 1, { shape: 'spark', secondary: '#bae6fd' });
            if (world.state !== 'playing') return;
          }
        }
        for (const camp of fieldTargets(world, bmTeam)) {
          if (!camp || !camp.alive) continue;
          const cr = width + (camp.r || 28);
          if (pointToSegmentDistSq(camp.x, camp.y, bm.x1, bm.y1, bm.x2, bm.y2) <= cr * cr) {
            damageFieldTarget(world, camp, beamDmg, bm.owner, { ownerTeam: bmTeam });
            if (camp.alive) slowMinion(camp, 0.35);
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
          for (const target of world.mechs) {
            if (!target || target.id === bm.owner || (target.team ?? 1) === bmTeam || isMechIntangible(target)) continue;
            const dx = target.x - blastX;
            const dy = target.y - blastY;
            if (dx * dx + dy * dy <= blastR2) {
              target.voltStunTimer = Math.max(target.voltStunTimer || 0, 0.45);
            }
          }
          for (const m of world.minions || []) {
            if (!m || !m.alive || m.team === bmTeam) continue;
            const mr = blastR + (m.r || 16);
            const dx = m.x - blastX;
            const dy = m.y - blastY;
            if (dx * dx + dy * dy <= mr * mr) {
              slowMinion(m, 0.45);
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
