import {
  ARENA_OBSTACLES,
  HEAD_R,
  SEG_SPACING,
  SKILL_CONFIG,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { settleFooting } from '../core/footing.js';
import { clamp } from '../core/math.js';
import { launchEchoes, steerEcho } from '../core/skill-targeting.js';
import {
  isMechIntangible,
  queuePulseKnockback,
  resetMechTrail,
  resolveObstacleCollision,
  resolveStructureCollision,
  syncBodyToTrail,
} from './unit.js';
import {
  damageMech,
  getMineHit,
  growMech,
  refundCasterCd,
} from './combat.js';
import { damageFieldTarget, damageStructure, fieldTargets } from './objectives.js';
import { emitShockwave } from './world-vfx.js';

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
  const team = Number.isInteger(forcedTeam) ? forcedTeam : world.getOwnerTeam(ownerId);
  for (const echo of launchEchoes(x, y, angle, count, speedMult, ownerId, team)) {
    world.decoys.push({
      ...echo,
      evoStage,
      solid: true,
      life: duration,
      maxLife: duration,
      trail: null,
      body: [],
    });
  }
  while (world.decoys.length > 20) world.decoys.shift();
}

export function destroyDecoy(world, idx, color = '#38bdf8', excludeMechId = null) {
  const dc = world.decoys[idx];
  if (!dc) return null;
  world.decoys.splice(idx, 1);
  const evo = dc.evoStage || 0;
  const blastR = evo >= 2 ? 125 : 115;
  world.spawnBurst(dc.x, dc.y, color || '#38bdf8', 14, 1, { shape: 'shard', secondary: '#e0f2fe' });
  emitShockwave(world, dc.x, dc.y, blastR, color || '#38bdf8', 'shadow', { radius: 12, alpha: .9, decay: 2.1 });
  const dcTeam = dc.team ?? world.getOwnerTeam(dc.owner);
  const shardDmg = 20 + evo * 3;
  const blastR2 = blastR * blastR;
  let hitAny = false;
  for (const target of [...world.mechs]) {
    if (!world.mechs.includes(target)) continue;
    if (excludeMechId && target.id === excludeMechId) continue;
    if (target.id === dc.owner || (target.team ?? TEAM_RED) === dcTeam || isMechIntangible(target)) continue;
    const dx = target.x - dc.x;
    const dy = target.y - dc.y;
    if (dx * dx + dy * dy <= blastR2) {
      hitAny = true;
      if (evo >= 2) {
        queuePulseKnockback(target, dc, 82, blastR, dc.owner, world);
      }
      const res = damageMech(world, target, shardDmg, dc.owner, '被幻影碎刃击杀', {
        color: color || '#38bdf8',
        mode: 'cut',
        ownerTeam: dcTeam,
      });
      if (world.state !== 'playing') return dc;
      if (!res.killed && !res.blocked && world.mechs.includes(target)) {
        target.voltStunTimer = Math.max(target.voltStunTimer || 0, evo >= 2 ? 0.65 : 0.45);
      }
    }
  }
  if (evo >= 2) {
    const owner = world.getMechById(dc.owner);
    if (owner) growMech(world, owner, 1, 2);
  } else if (hitAny) {
    const owner = world.getMechById(dc.owner);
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
  while (world.blazeZones.length > 16) world.blazeZones.shift();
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
  world.addGroundDecal?.(z.x, z.y, (z.r || SKILL_CONFIG.blazeRadius || 96) * 0.65, 'scorch', '#fb923c', 7.5);
  world.spawnBurst(z.x, z.y, '#f97316', 20, 1, { shape: 'spark', secondary: '#fde047', speedMin: 95, speedSpan: 220 });

  const local = world.getLocalMech();
  const d = local ? Math.hypot(z.x - local.x, z.y - local.y) : 9999;
  const intensity = z.owner === world.localMechId
    ? Math.max(d < 900 ? 0.25 : 0, 1 - d / 1150)
    : Math.max(0, 1 - d / 920);
  if (intensity >= 0.08) world.pushSound('explosion', intensity);
  if (intensity > 0.25) world.pushShake(Math.min(3.5, 3.5 * intensity), 0.14);
  world.pushNetFx('mine', -1, z.x, z.y, z.r || SKILL_CONFIG.blazeRadius);

  const mineEvo = z.evoStage || 0;
  let mineHitEnemy = false;

  const zTeam = Number.isInteger(z.ownerTeam) ? z.ownerTeam : world.getOwnerTeam(z.owner);
  const baseDmg = (z.dmg || SKILL_CONFIG.blazeDmg || 30) + (mineEvo >= 3 ? 4 : 0);

  for (const target of [...world.mechs]) {
    if (!world.mechs.includes(target)) continue;
    if (z.excludeMechId && target.id === z.excludeMechId) continue;
    if (target.id === z.owner || (target.team ?? TEAM_RED) === zTeam || isMechIntangible(target)) continue;
    const hit = getMineHit(target, z);
    if (!hit.head && hit.cutIdx < 0) continue;
    mineHitEnemy = true;
    const dmg = hit.head ? Math.round(baseDmg * 1.15) : baseDmg;
    const res = damageMech(world, target, dmg, z.owner, '被毕方燎原炸毁', {
      feat: 'blaze',
      color: '#f97316',
      mode: 'blaze',
      ownerTeam: zTeam,
      shieldLabel: '🛡️ 护盾抵挡毕方燎原!',
    });
    if (world.state !== 'playing') return;
    if (!res.killed && !res.blocked && world.mechs.includes(target)) {
      target.woundTimer = Math.max(target.woundTimer || 0, SKILL_CONFIG.woundDuration || 2.2);
    }
  }

  if (mineEvo >= 1 && mineHitEnemy) {
    const ownerObj = world.getMechById(z.owner);
    if (ownerObj) {
      growMech(world, ownerObj, 1, 0);
      refundCasterCd(ownerObj, 0.6);
    }
  }

  const blastR = (z.r || SKILL_CONFIG.blazeRadius) + HEAD_R;
  const blastR2 = blastR * blastR;
  for (const s of [...(world.structures || [])]) {
    if (!s || s.destroyed || s.team === zTeam) continue;
    const sr = blastR + (s.r || 36);
    if ((s.x - z.x) ** 2 + (s.y - z.y) ** 2 <= sr * sr) {
      damageStructure(world, s, baseDmg, z.owner, { ownerTeam: zTeam });
      if (world.state !== 'playing') return;
    }
  }
  for (const camp of fieldTargets(world, zTeam)) {
    if (!camp || !camp.alive) continue;
    const cr = blastR + (camp.r || 28);
    if ((camp.x - z.x) ** 2 + (camp.y - z.y) ** 2 <= cr * cr) {
      damageFieldTarget(world, camp, baseDmg, z.owner, { ownerTeam: zTeam });
    }
  }
  for (let di = world.decoys.length - 1; di >= 0; di--) {
    const dc = world.decoys[di];
    if (!dc || dc.owner === z.owner || (dc.team ?? world.getOwnerTeam(dc.owner)) === zTeam) continue;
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
      if (world.state !== 'playing') return;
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
        for (let k = 0; k < world.mechs.length; k++) {
          const sn = world.mechs[k];
          if (sn.id !== z.owner && (sn.team ?? TEAM_RED) !== zTeam && !isMechIntangible(sn) &&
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

export function stepDecoys(world, dt) {
  const armTime = SKILL_CONFIG.blazeArmTime || 0.25;
  const proxR = (SKILL_CONFIG.blazeProxRadius || 42) + 10;

  for (let i = world.decoys.length - 1; i >= 0; i--) {
    if (i >= world.decoys.length) {
      i = world.decoys.length;
      continue;
    }
    const dc = world.decoys[i];
    if (!dc) continue;
    dc.life -= dt;
    if (dc.life <= 0) {
      destroyDecoy(world, i, '#38bdf8');
      if (world.state !== 'playing') return;
      continue;
    }
    const dcTeam = dc.team ?? world.getOwnerTeam(dc.owner);
    steerEcho(world, dc, dt, dcTeam);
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
        if (world.state !== 'playing') return;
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

export function tryPortal(world, mech) {
  if (!world || !mech || mech.dead) return;
  if (mech.kind !== 'bot' && world.portals && world.portals.length === 2 && world.portals[0].cd <= 0 && world.portals[1].cd <= 0) {
    const portalHit = HEAD_R + SKILL_CONFIG.portalR - 6;
    const portalHit2 = portalHit * portalHit;
    for (let pIdx = 0; pIdx < 2; pIdx++) {
      const entry = world.portals[pIdx];
      const exit = world.portals[1 - pIdx];
      const dx = mech.x - entry.x;
      const dy = mech.y - entry.y;
      if (Math.abs(dx) <= portalHit && Math.abs(dy) <= portalHit && dx * dx + dy * dy <= portalHit2) {
        entry.cd = SKILL_CONFIG.portalCd;
        exit.cd = SKILL_CONFIG.portalCd;
        const ang = mech.angle;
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
        const entryX = mech.x, entryY = mech.y;
        mech.x = nx;
        mech.y = ny;
        resolveObstacleCollision(mech, ARENA_OBSTACLES, { force: true });
        if (world.structures) resolveStructureCollision(mech, world.structures, { force: true });
        settleFooting(world, mech);
        if (mech.landing) {
          mech.landing.x += mech.x - entryX;
          mech.landing.y += mech.y - entryY;
        }
        mech.spawnProtectTimer = Math.max(mech.spawnProtectTimer || 0, SKILL_CONFIG.portalProtect);
        const safeMin = HEAD_R + 8;
        const safeMaxX = WORLD_W - HEAD_R - 8;
        const safeMaxY = WORLD_H - HEAD_R - 8;
        if (mech.body.length === 0 && mech.trail && typeof mech.trail.clear === 'function' && typeof mech.trail.pushHead === 'function') {
          mech.trail.clear();
          mech.trail.pushHead(mech.x, mech.y);
        } else {
          mech.trail = resetMechTrail(mech.x, mech.y, ang, mech.body.length);
          mech.trail.clampAll(safeMin, safeMaxX, safeMin, safeMaxY);
        }
        for (let k = 0; k < mech.body.length; k++) {
          mech.body[k].x = clamp(mech.x - Math.cos(ang) * (k + 1) * SEG_SPACING, safeMin, safeMaxX);
          mech.body[k].y = clamp(mech.y - Math.sin(ang) * (k + 1) * SEG_SPACING, safeMin, safeMaxY);
        }
        if (mech.id === world.localMechId) {
          world.snapCameraToLocal();
          world.pushShake(5, 0.16);
          world.pushSound('warp');
          world.pushVibrate(18);
          world.addPopup(mech.x, mech.y, '云遁', '#38bdf8', 1.2, 1.25);
        }
        if (mech.playerId >= 0) {
          world.pushNetFx('warp', mech.playerId, mech.x, mech.y);
        }
        break;
      }
    }
  }
}
