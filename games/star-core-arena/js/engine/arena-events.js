import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  ENERGY_ORB_CONFIG,
  HEAD_R,
  MECHA_AMBIENT_PICKUP_KINDS,
  MECHA_PICKUP_TYPES,
  SEG_R,
  SKILL_CONFIG,
  TEAM_BLUE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, pointToSegmentDistSq } from '../core/math.js';
import { growSnake, healSnake } from './combat.js';

export function isPointOccupied(world, x, y, radius = 20) {
  if (Array.isArray(ARENA_OBSTACLES)) {
    for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
      const obs = ARENA_OBSTACLES[i];
      if (!obs) continue;
      const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
      const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
      const x2 = Number.isFinite(obs.x2) ? obs.x2 : x1;
      const y2 = Number.isFinite(obs.y2) ? obs.y2 : y1;
      const obsBound = (obs.r || 28) + radius + 10;
      if (pointToSegmentDistSq(x, y, x1, y1, x2, y2) < obsBound * obsBound) {
        return true;
      }
    }
  }
  const structList = world?.structures?.length ? world.structures : [...(ARENA_BASES || []), ...(ARENA_TURRETS || [])];
  for (let i = 0; i < structList.length; i++) {
    const st = structList[i];
    if (!st || st.destroyed) continue;
    const sb = (st.r || 36) + radius + 16;
    const sdx = x - st.x;
    const sdy = y - st.y;
    if (sdx * sdx + sdy * sdy < sb * sb) return true;
  }
  for (let i = 0; i < (ARENA_FOUNTAINS || []).length; i++) {
    const f = ARENA_FOUNTAINS[i];
    if (!f) continue;
    const fb = (f.r || 165) + radius + 8;
    const fdx = x - f.x;
    const fdy = y - f.y;
    if (fdx * fdx + fdy * fdy < fb * fb) return true;
  }
  const camps = world?.neutrals?.length ? world.neutrals : (ARENA_NEUTRAL_CAMPS || []);
  for (let i = 0; i < camps.length; i++) {
    const camp = camps[i];
    if (!camp) continue;
    const cb = (camp.r || 28) + radius + 16;
    const cdx = x - camp.x;
    const cdy = y - camp.y;
    if (cdx * cdx + cdy * cdy < cb * cb) return true;
  }
  const headBound = radius + HEAD_R + 16;
  const headBound2 = headBound * headBound;
  const segBound = radius + SEG_R + 8;
  const segBound2 = segBound * segBound;
  const pendBound = radius + HEAD_R + 12;
  const pendBound2 = pendBound * pendBound;
  for (const sn of world.snakes) {
    if (!sn || sn.dead) continue;
    const hdx = x - sn.x;
    const hdy = y - sn.y;
    if (Math.abs(hdx) < headBound && Math.abs(hdy) < headBound && hdx * hdx + hdy * hdy < headBound2) {
      return true;
    }
    for (const seg of sn.body) {
      const sdx = x - seg.x;
      const sdy = y - seg.y;
      if (Math.abs(sdx) < segBound && Math.abs(sdy) < segBound && sdx * sdx + sdy * sdy < segBound2) {
        return true;
      }
    }
  }
  for (const p of world.pendingSpawns) {
    const pdx = x - p.x;
    const pdy = y - p.y;
    if (Math.abs(pdx) < pendBound && Math.abs(pdy) < pendBound && pdx * pdx + pdy * pdy < pendBound2) {
      return true;
    }
  }
  return false;
}

export function pickPointInWorld(world, margin = 80, radius = 18, minLocalDist = 0) {
  const random = world.random ?? Math.random;
  const minX = margin;
  const maxX = Math.max(margin + 10, WORLD_W - margin);
  const minY = margin;
  const maxY = Math.max(margin + 10, WORLD_H - margin);
  const local = world.getLocalSnake();
  for (let attempt = 0; attempt < 90; attempt++) {
    const x = minX + random() * (maxX - minX);
    const y = minY + random() * (maxY - minY);
    if (minLocalDist > 0 && local && Math.hypot(x - local.x, y - local.y) < minLocalDist) continue;
    if (!isPointOccupied(world, x, y, radius)) return { x, y };
  }
  return null;
}

export function pickPointAroundAnchor(world, minDist = 650, maxDist = 1400, radius = 18) {
  const random = world.random ?? Math.random;
  const local = world.getLocalSnake();
  const ax = local ? local.x : WORLD_W * 0.5;
  const ay = local ? local.y : WORLD_H * 0.5;
  const margin = 64;
  for (let attempt = 0; attempt < 70; attempt++) {
    const a = random() * Math.PI * 2;
    const r = minDist + random() * (maxDist - minDist);
    const x = ax + Math.cos(a) * r;
    const y = ay + Math.sin(a) * r;
    if (x < margin || x > WORLD_W - margin || y < margin || y > WORLD_H - margin) continue;
    if (!isPointOccupied(world, x, y, radius)) return { x, y };
  }
  return pickPointInWorld(world, 80, radius, Math.min(minDist, 320));
}

export function pickSafeSpawn(world, avoid = null) {
  let best = null;
  let bestDist = -1;
  for (let k = 0; k < 24; k++) {
    const pt = pickPointInWorld(world, 260, HEAD_R + 30, 0);
    if (!pt) continue;
    const d = avoid ? Math.hypot(pt.x - avoid.x, pt.y - avoid.y) : 1e9;
    if (d > 700) return pt;
    if (d > bestDist) {
      bestDist = d;
      best = pt;
    }
  }
  return best || { x: WORLD_W * 0.5, y: WORLD_H * 0.5 };
}

export function spawnBoostRing(world, initial = false) {
  if (world.boostRings.length >= 4) return;
  for (let attempt = 0; attempt < 48; attempt++) {
    const pt = pickPointInWorld(world, 240, 38, initial ? 140 : 200);
    if (!pt) continue;
    const mx = WORLD_W - pt.x;
    const my = WORLD_H - pt.y;
    if (Math.hypot(mx - pt.x, my - pt.y) < 380) continue;
    if (isPointOccupied(world, mx, my, 38)) continue;
    if (world.boostRings.some((r) => Math.hypot(pt.x - r.x, pt.y - r.y) < 360 || Math.hypot(mx - r.x, my - r.y) < 360)) continue;
    world.boostRings.push({ x: pt.x, y: pt.y, r: 34, cd: 0 });
    if (world.boostRings.length < 4) {
      world.boostRings.push({ x: mx, y: my, r: 34, cd: 0 });
    }
    return;
  }
}

export function spawnAmbientEnergyOrb(world, initial = false) {
  const random = world.random ?? Math.random;
  if (!world.energyOrbs) world.energyOrbs = [];
  const maxAmbient = ENERGY_ORB_CONFIG.maxAmbient || 6;
  const ambientCount = world.energyOrbs.reduce((n, o) => n + (o && !o.isDrop ? 1 : 0), 0);
  if (ambientCount >= maxAmbient) return;
  const kindCounts = Object.create(null);
  for (const k of MECHA_AMBIENT_PICKUP_KINDS) kindCounts[k] = 0;
  for (const o of world.energyOrbs) {
    if (!o || o.isDrop) continue;
    const k = o.kind && Object.prototype.hasOwnProperty.call(kindCounts, o.kind) ? o.kind : MECHA_AMBIENT_PICKUP_KINDS[0];
    kindCounts[k] += 1;
  }
  let minCount = Infinity;
  let candidateKinds = [];
  for (const k of MECHA_AMBIENT_PICKUP_KINDS) {
    if (kindCounts[k] < minCount) {
      minCount = kindCounts[k];
      candidateKinds = [k];
    } else if (kindCounts[k] === minCount) {
      candidateKinds.push(k);
    }
  }
  const kind = candidateKinds[Math.floor(random() * candidateKinds.length)] || 'repair';
  const spec = MECHA_PICKUP_TYPES[kind] || MECHA_PICKUP_TYPES.repair;
  for (let attempt = 0; attempt < 36; attempt++) {
    const pt = pickPointInWorld(world, 200, 30, initial ? 120 : 160);
    if (!pt) continue;
    if (world.energyOrbs.some((o) => Math.hypot(pt.x - o.x, pt.y - o.y) < 280)) continue;
    world.energyOrbs.push({
      x: pt.x,
      y: pt.y,
      r: ENERGY_ORB_CONFIG.pickupRadius || 34,
      kind,
      value: spec.value ?? ENERGY_ORB_CONFIG.ambientValue ?? 3,
      healHp: spec.healHp ?? ENERGY_ORB_CONFIG.healHp ?? 8,
      cdRefund: spec.cdRefund ?? ENERGY_ORB_CONFIG.cdRefund ?? 0.4,
      color: spec.color || '#38bdf8',
      accent: spec.accent || '#e0f2fe',
      isDrop: false,
      life: 999,
      maxLife: 999,
      phase: random() * Math.PI * 2,
    });
    return;
  }
}

export function spawnDeathOrbs(world, x, y) {
  const random = world.random ?? Math.random;
  if (!world || !Number.isFinite(x) || !Number.isFinite(y)) return;
  if (!world.energyOrbs) world.energyOrbs = [];
  const count = ENERGY_ORB_CONFIG.dropCount || 3;
  const dropLife = ENERGY_ORB_CONFIG.dropLife || 18;
  const spec = MECHA_PICKUP_TYPES.salvage;
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + (random() - 0.5) * 0.6;
    const dist = 28 + random() * 26;
    const ox = clamp(x + Math.cos(ang) * dist, 80, WORLD_W - 80);
    const oy = clamp(y + Math.sin(ang) * dist, 80, WORLD_H - 80);
    world.energyOrbs.push({
      x: ox,
      y: oy,
      r: ENERGY_ORB_CONFIG.pickupRadius || 34,
      kind: 'salvage',
      value: spec.value ?? ENERGY_ORB_CONFIG.dropValue ?? 4,
      healHp: spec.healHp ?? 14,
      cdRefund: spec.cdRefund ?? 1.0,
      color: spec.color || '#f59e0b',
      accent: spec.accent || '#fde68a',
      isDrop: true,
      life: dropLife,
      maxLife: dropLife,
      phase: random() * Math.PI * 2,
    });
  }
  while (world.energyOrbs.length > 24) {
    const dropIdx = world.energyOrbs.findIndex((o) => o && o.isDrop);
    if (dropIdx >= 0) world.energyOrbs.splice(dropIdx, 1);
    else world.energyOrbs.shift();
  }
}

export function spawnPortals(world) {
  const random = world.random ?? Math.random;
  world.portals = [];
  let p0 = { x: 760, y: 760 };
  for (let attempt = 0; attempt < 48; attempt++) {
    const x = 520 + random() * 580;
    const y = 520 + random() * 580;
    if (Math.hypot(x - WORLD_W * 0.5, y - WORLD_H * 0.5) < 420) continue;
    if (isPointOccupied(world, x, y, SKILL_CONFIG.portalR + 14)) continue;
    if (isPointOccupied(world, WORLD_W - x, WORLD_H - y, SKILL_CONFIG.portalR + 14)) continue;
    if (world.boostRings.some((rg) => Math.hypot(x - rg.x, y - rg.y) < 160 || Math.hypot((WORLD_W - x) - rg.x, (WORLD_H - y) - rg.y) < 160)) continue;
    p0 = { x, y };
    break;
  }
  world.portals.push(
    { id: 0, x: p0.x, y: p0.y, r: SKILL_CONFIG.portalR, cd: 0, color: '#22d3ee' },
    { id: 1, x: WORLD_W - p0.x, y: WORLD_H - p0.y, r: SKILL_CONFIG.portalR, cd: 0, color: '#f59e0b' }
  );
}

export function triggerMeteorDrop(world) {
  const random = world.random ?? Math.random;
  let pt = null;
  for (let i = 0; i < 12; i++) {
    const cx = clamp(WORLD_W * 0.5 + (random() - 0.5) * 320, 400, WORLD_W - 400);
    const cy = clamp(WORLD_H * 0.5 + (random() - 0.5) * 260, 400, WORLD_H - 400);
    if (!isPointOccupied(world, cx, cy, 40)) {
      pt = { x: cx, y: cy };
      break;
    }
  }
  if (!pt) pt = { x: WORLD_W * 0.5, y: WORLD_H * 0.5 };
  world.meteorEvent = {
    x: pt.x,
    y: pt.y,
    timer: SKILL_CONFIG.meteorTelegraph || 10.0,
    maxTimer: SKILL_CONFIG.meteorTelegraph || 10.0,
    r: SKILL_CONFIG.meteorRadius,
  };
  world.pushSound('warn');
  world.showBanner('🛰️ 轨道空投反应堆将在 10 秒后降临中区！抢占落点赢全队增益', '#fde047', 2.8);
  if (world.duelMode) world.pushNetFx('meteorWarn', -1, pt.x, pt.y);
}

export function resolveMeteorImpact(world, ev) {
  if (!ev) return;
  if (world.meteorEvent === ev) world.meteorEvent = null;
  world.addShockwave(ev.x, ev.y, ev.r * 1.9, '#fde047', 'meteor', { radius: 18, alpha: 1, decay: 1.5, speed: 8.5 });
  world.spawnBurst(ev.x, ev.y, '#fde047', 28, 1, { shape: 'spark', secondary: '#fb923c', speedMin: 110, speedSpan: 260 });
  world.pushSound('meteor');
  world.pushShake(11, 0.35);

  const clearR = ev.r * 1.35;
  for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
    const bz = world.blazeZones[zi];
    if (Math.hypot(bz.x - ev.x, bz.y - ev.y) <= clearR) {
      world.spawnBurst(bz.x, bz.y, 0, 5);
      world.blazeZones.splice(zi, 1);
    }
  }

  const blessR = SKILL_CONFIG.meteorBlessRadius || 180;
  const blessGrowth = SKILL_CONFIG.meteorBlessGrowth || 10;
  const blessHeal = SKILL_CONFIG.meteorBlessHeal || 30;
  const blessCd = SKILL_CONFIG.meteorBlessCdRefund || 4.0;
  const blessDur = SKILL_CONFIG.meteorBlessDur || 2.5;
  let blessedCount = 0;
  let blueBlessed = 0;
  let redBlessed = 0;

  for (const snake of world.snakes) {
    if (!snake || snake.dead || Math.hypot(snake.x - ev.x, snake.y - ev.y) > blessR) continue;
    blessedCount++;
    if (snake.team === TEAM_BLUE) blueBlessed++;
    else redBlessed++;
    growSnake(world, snake, blessGrowth, 3);
    healSnake(world, snake, blessHeal, '#fde047');
    for (let s = 0; s < 3; s++) {
      snake.skillCooldowns[s] = Math.max(0, (snake.skillCooldowns[s] || 0) - blessCd);
    }
    snake.recoverCd = Math.max(0, (snake.recoverCd || 0) - blessCd);
    if (snake.kind === 'bot') snake.abilityCooldown = snake.skillCooldowns[2];
    snake.shieldTimer = Math.max(snake.shieldTimer || 0, blessDur);
    snake.shieldCharges = Math.max(snake.shieldCharges || 0, 1);
    snake.hasteTimer = Math.max(snake.hasteTimer || 0, blessDur);
    snake.overdriveTimer = Math.max(snake.overdriveTimer || 0, 3.5);
    snake.coolantTimer = Math.max(snake.coolantTimer || 0, 3.5);
    snake.voltStunTimer = 0;
    if (snake.id === world.localSnakeId) {
      world.addPopup(snake.x, snake.y - 24, `⚡ 夺取轨道反应堆 +${blessGrowth}星能 · +${blessHeal}HP · 超载散热!`, '#fde047', 1.24, 1.4);
    }
  }

  const bannerMsg = blessedCount > 0
    ? blueBlessed > 0 && redBlessed === 0
      ? `⚡ 蓝队夺取轨道反应堆！（${blueBlessed}台机甲 +${blessGrowth}星能/+${blessHeal}HP · 超载散热）`
      : redBlessed > 0 && blueBlessed === 0
        ? `⚡ 红队夺取轨道反应堆！（${redBlessed}台机甲 +${blessGrowth}星能/+${blessHeal}HP · 超载散热）`
        : `⚡ 双方激战瓜分轨道空投！共 ${blessedCount} 台机甲获得超频核心强化`
    : '🛰️ 轨道空投轰击完成！火雷清除并震荡星域';
  world.showBanner(
    bannerMsg,
    blueBlessed > 0 && redBlessed === 0 ? '#38bdf8' : redBlessed > 0 && blueBlessed === 0 ? '#fb7185' : '#facc15',
    2.8
  );
  if (world.duelMode) world.pushNetFx('meteor', -1, ev.x, ev.y);
}

export function stepWorldVFX(world, dt) {
  const particleDamp = Math.exp(-dt * 4.4);
  for (let i = world.particles.length - 1; i >= 0; i--) {
    const p = world.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= particleDamp;
    p.vy *= particleDamp;
    p.rot += p.vrot * dt;
    p.life -= dt;
    if (p.life <= 0) {
      const last = world.particles.length - 1;
      if (i !== last) world.particles[i] = world.particles[last];
      world.particles.pop();
    }
  }
  for (let i = world.popups.length - 1; i >= 0; i--) {
    const pop = world.popups[i];
    if (pop.vx) pop.x += pop.vx * dt;
    if (pop.vy !== undefined) {
      pop.vy += (pop.gravity || 0) * dt;
      pop.y += pop.vy * dt;
    } else {
      pop.y -= 36 * dt;
    }
    pop.life -= dt;
    if (pop.life <= 0) world.popups.splice(i, 1);
  }
  if (world.groundDecals) {
    for (let i = world.groundDecals.length - 1; i >= 0; i--) {
      const dc = world.groundDecals[i];
      dc.life -= dt;
      if (dc.life <= 0) world.groundDecals.splice(i, 1);
    }
  }
  if (world.minimapPings) {
    for (let i = world.minimapPings.length - 1; i >= 0; i--) {
      const mp = world.minimapPings[i];
      mp.life -= dt;
      if (mp.life <= 0) world.minimapPings.splice(i, 1);
    }
  }
  for (let i = world.shockwaves.length - 1; i >= 0; i--) {
    const sw = world.shockwaves[i];
    sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dt * (sw.speed || 10.5));
    if (sw.vrot) sw.rot = (sw.rot || 0) + sw.vrot * dt;
    sw.alpha -= dt * (sw.decay || 2.1);
    if (sw.alpha <= 0) world.shockwaves.splice(i, 1);
  }
  for (let i = world.vfxArcs.length - 1; i >= 0; i--) {
    const arc = world.vfxArcs[i];
    arc.life -= dt;
    if (arc.life <= 0) {
      const last = world.vfxArcs.length - 1;
      if (i !== last) world.vfxArcs[i] = world.vfxArcs[last];
      world.vfxArcs.pop();
    }
  }
  for (let i = world.slashArcs.length - 1; i >= 0; i--) {
    const sa = world.slashArcs[i];
    sa.life -= dt;
    if (sa.life <= 0) {
      const last = world.slashArcs.length - 1;
      if (i !== last) world.slashArcs[i] = world.slashArcs[last];
      world.slashArcs.pop();
    }
  }
  if (world.afterimages) {
    for (let i = world.afterimages.length - 1; i >= 0; i--) {
      const af = world.afterimages[i];
      af.life -= dt;
      if (af.life <= 0) world.afterimages.splice(i, 1);
    }
  }
  if (world.castFlares) {
    for (let i = world.castFlares.length - 1; i >= 0; i--) {
      const cf = world.castFlares[i];
      cf.life -= dt;
      if (cf.life <= 0) world.castFlares.splice(i, 1);
    }
  }
  if (world.energyOrbs) {
    for (let i = world.energyOrbs.length - 1; i >= 0; i--) {
      const orb = world.energyOrbs[i];
      orb.phase = (orb.phase || 0) + dt * 3.2;
      if (orb.isDrop) {
        orb.life -= dt;
        if (orb.life <= 0) world.energyOrbs.splice(i, 1);
      }
    }
  }
  if (world.banner) {
    world.banner.life -= dt;
    if (world.banner.life <= 0) world.banner = null;
  }
  if (world.shakeTime > 0) world.shakeTime = Math.max(0, world.shakeTime - dt);
  if (world._camPunchX) world._camPunchX *= Math.exp(-dt * 16);
  if (world._camPunchY) world._camPunchY *= Math.exp(-dt * 16);
  if (world._camZoomPunch) world._camZoomPunch *= Math.exp(-dt * 14);
  if (world._hitStopTimer > 0) world._hitStopTimer = Math.max(0, world._hitStopTimer - dt);
}
