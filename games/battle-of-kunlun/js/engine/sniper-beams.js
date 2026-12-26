import { hiddenFrom } from '../core/team-sight.js';
import {
  HEAD_R,
  SEG_R,
  SKILL_CONFIG,
  SKILL_TYPES,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clampRayEnd, lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { planSalvo, shotOrigin } from '../core/skill-targeting.js';
import { getMechTier, isMechIntangible } from './unit.js';
import { damageMech, stripTail } from './combat.js';
import { damageFieldTarget, damageStructure, fieldTargets } from './objectives.js';
import { slowMinion } from './minions.js';

export function nextSalvo(world, caster, range, sniper) {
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
        if (tgt && !isMechIntangible(tgt) && !hiddenFrom(world, tgt, bmTeamTrack) && Math.hypot(tgt.x - caster.x, tgt.y - caster.y) <= range + 120) {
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
