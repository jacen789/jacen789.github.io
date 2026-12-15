import {
  ARENA_OBSTACLES,
  ENERGY_ORB_CONFIG,
  HEAD_R,
  MECHA_PICKUP_TYPES,
  MIN_SURVIVE_SEGS,
  SEG_SPACING,
  SKILL_CONFIG,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import {
  isSnakeIntangible,
  queuePulseKnockback,
  resetSnakeTrail,
  syncBodyToTrail,
} from './unit.js';
import {
  damageSnake,
  getMineHit,
  growSnake,
  healSnake,
  refundCasterCd,
  severSnakeByMine,
} from './combat.js';
import { damageNeutral, damageStructure } from './objectives.js';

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

export function destroyDecoy(world, idx, color = '#38bdf8', excludeSnakeId = null) {
  const dc = world.decoys[idx];
  if (!dc) return null;
  world.decoys.splice(idx, 1);
  const evo = dc.evoStage || 0;
  const blastR = evo >= 2 ? 125 : 115;
  world.spawnBurst(dc.x, dc.y, color || '#38bdf8', 14, 1, { shape: 'shard', secondary: '#e0f2fe' });
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(dc.x, dc.y, blastR, color || '#38bdf8', 'shadow', { radius: 12, alpha: 0.9, decay: 2.1 });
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
        color: color || '#38bdf8',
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
  for (const s of [...(world.structures || [])]) {
    if (!s || s.destroyed || s.team === zTeam) continue;
    const sr = blastR + (s.r || 36);
    if ((s.x - z.x) ** 2 + (s.y - z.y) ** 2 <= sr * sr) {
      damageStructure(world, s, baseDmg, z.owner, { ownerTeam: zTeam });
      if (world.state !== 'playing') return;
    }
  }
  for (const camp of [...(world.neutrals || [])]) {
    if (!camp || !camp.alive) continue;
    const cr = blastR + (camp.r || 28);
    if ((camp.x - z.x) ** 2 + (camp.y - z.y) ** 2 <= cr * cr) {
      damageNeutral(world, camp, baseDmg, z.owner, { ownerTeam: zTeam });
    }
  }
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
      destroyDecoy(world, i, '#38bdf8');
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
    for (let oi = 0; oi < ARENA_OBSTACLES.length; oi++) {
      const obs = ARENA_OBSTACLES[oi];
      if (!obs) continue;
      const minD = (obs.r || 60) + HEAD_R;
      const odx = dc.x - obs.x;
      const ody = dc.y - obs.y;
      if (odx * odx + ody * ody < minD * minD) {
        const dist = Math.hypot(odx, ody);
        const onx = dist > 1e-4 ? odx / dist : 1;
        const ony = dist > 1e-4 ? ody / dist : 0;
        dc.x = clamp(obs.x + onx * minD, HEAD_R + 12, WORLD_W - HEAD_R - 12);
        dc.y = clamp(obs.y + ony * minD, HEAD_R + 12, WORLD_H - HEAD_R - 12);
        dc.angle = normalizeAngle(Math.atan2(ony, onx) + (dc.turnRate >= 0 ? 0.9 : -0.9));
      }
    }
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

export function collectWorldPickups(world, snake) {
  if (!world || !snake || snake.dead) return;

  if (world.energyOrbs && world.energyOrbs.length > 0) {
    const basePickR = ENERGY_ORB_CONFIG.pickupRadius || 34;
    for (let oi = world.energyOrbs.length - 1; oi >= 0; oi--) {
      const orb = world.energyOrbs[oi];
      if (!orb) continue;
      const hitR = (orb.r || basePickR) + HEAD_R * 0.5;
      const dx = snake.x - orb.x;
      const dy = snake.y - orb.y;
      if (Math.abs(dx) <= hitR && Math.abs(dy) <= hitR && dx * dx + dy * dy <= hitR * hitR) {
        world.energyOrbs.splice(oi, 1);
        const kind = orb.kind || (orb.isDrop ? 'salvage' : 'repair');
        const spec = MECHA_PICKUP_TYPES[kind] || MECHA_PICKUP_TYPES.repair;
        const val = orb.value ?? spec.value ?? ENERGY_ORB_CONFIG.ambientValue ?? 3;
        const healAmt = orb.healHp ?? spec.healHp ?? ENERGY_ORB_CONFIG.healHp ?? 8;
        const cdRef = orb.cdRefund ?? spec.cdRefund ?? ENERGY_ORB_CONFIG.cdRefund ?? 0.4;
        const col = orb.color || spec.color || '#38bdf8';
        const secCol = orb.accent || spec.accent || '#fde047';

        // Cleanse debuffs BEFORE healing on repair kit so heavy wound doesn't cut repair value
        if (kind === 'repair' || spec.cleanse) {
          snake.voltStunTimer = 0;
          snake.woundTimer = 0;
        }
        growSnake(world, snake, val, 2);
        if (healAmt > 0) healSnake(world, snake, healAmt, kind === 'repair' ? '#4ade80' : col, snake);
        if (cdRef > 0) refundCasterCd(snake, cdRef);

        if (kind === 'overdrive') {
          snake.overdriveTimer = Math.max(snake.overdriveTimer || 0, spec.duration || 6.0);
          snake.attackCombo = Math.min(2, (snake.attackCombo || 0) + 1);
        } else if (kind === 'shield') {
          snake.shieldTimer = Math.max(snake.shieldTimer || 0, spec.duration || 4.0);
          snake.shieldCharges = Math.max(snake.shieldCharges || 0, spec.shieldCharges || 1);
        } else if (kind === 'coolant') {
          snake.recoverCd = Math.max(0, (snake.recoverCd || 0) - cdRef);
          snake.coolantTimer = Math.max(snake.coolantTimer || 0, spec.duration || 5.0);
        } else if (kind === 'salvage') {
          const ext = spec.extendBuffSec || 1.5;
          if ((snake.overdriveTimer || 0) > 0) snake.overdriveTimer += ext;
          if ((snake.coolantTimer || 0) > 0) snake.coolantTimer += ext;
        }

        world.spawnBurst(orb.x, orb.y, col, kind === 'salvage' ? 8 : 11, 1, { shape: 'spark', secondary: secCol });
        if (kind !== 'salvage' && snake.kind !== 'bot') {
          const swStyle = kind === 'shield' ? 'warp' : 'ring';
          if (typeof world.addShockwave === 'function') {
            world.addShockwave(orb.x, orb.y, 82, col, swStyle, { radius: 14, alpha: 0.88 });
          } else {
            world.shockwaves.push({ x: orb.x, y: orb.y, radius: 14, maxRadius: 82, color: col, style: swStyle, alpha: 0.88 });
          }
        }

        if (snake.id === world.localSnakeId) {
          let soundEv = 'pickup';
          let popupText = `⚙ 回收残骸 +${val}星能 +${healAmt}HP`;
          if (kind === 'repair') {
            soundEv = 'heal';
            popupText = `🔧 纳米维修 +${healAmt}HP 净化`;
          } else if (kind === 'overdrive') {
            soundEv = 'boost';
            popupText = '🔥 武器超载 +25%伤害 · 射速↑';
          } else if (kind === 'shield') {
            soundEv = 'shieldBlock';
            popupText = '🛡️ 偏导护盾 +1层格挡';
          } else if (kind === 'coolant') {
            soundEv = 'emp';
            popupText = `❄️ 散热超频 -${cdRef.toFixed(1)}s CD · 冷却+40%`;
          }
          world.pushSound(soundEv);
          world.addPopup(orb.x, orb.y - 16, popupText, col, 1.06, 1.05);
        }
      }
    }
  }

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
        world.addPopup(ring.x, ring.y - 16, `⚡ 矢量推进超频! 解控 -${rCd.toFixed(1)}s CD`, '#7dd3fc', 1.18, 1.2);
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
          world.addPopup(nx, ny - 18, '🌌 星域跃迁!', '#38bdf8', 1.2, 1.25);
        }
        if (snake.playerId >= 0) {
          world.pushNetFx('warp', snake.playerId, nx, ny);
        }
        break;
      }
    }
  }
}
