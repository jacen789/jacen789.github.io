import {
  HEAD_R,
  SEG_R,
  SKILL_CONFIG,
  TEAM_BLUE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { growSnake, healSnake } from './combat.js';

export function isPointOccupied(world, x, y, radius = 20) {
  const headBound = radius + HEAD_R + 16;
  const headBound2 = headBound * headBound;
  const segBound = radius + SEG_R + 8;
  const segBound2 = segBound * segBound;
  const pendBound = radius + HEAD_R + 12;
  const pendBound2 = pendBound * pendBound;
  for (const sn of world.snakes) {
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
  const minX = margin;
  const maxX = Math.max(margin + 10, WORLD_W - margin);
  const minY = margin;
  const maxY = Math.max(margin + 10, WORLD_H - margin);
  const local = world.getLocalSnake();
  for (let attempt = 0; attempt < 90; attempt++) {
    const x = minX + Math.random() * (maxX - minX);
    const y = minY + Math.random() * (maxY - minY);
    if (minLocalDist > 0 && local && Math.hypot(x - local.x, y - local.y) < minLocalDist) continue;
    if (!isPointOccupied(world, x, y, radius)) return { x, y };
  }
  return null;
}

export function pickPointAroundAnchor(world, minDist = 650, maxDist = 1400, radius = 18) {
  const local = world.getLocalSnake();
  const ax = local ? local.x : WORLD_W * 0.5;
  const ay = local ? local.y : WORLD_H * 0.5;
  const margin = 64;
  for (let attempt = 0; attempt < 70; attempt++) {
    const a = Math.random() * Math.PI * 2;
    const r = minDist + Math.random() * (maxDist - minDist);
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
  if (world.boostRings.length >= 6) return;
  for (let attempt = 0; attempt < 48; attempt++) {
    const pt = pickPointInWorld(world, 180, 36, initial ? 180 : 240);
    if (!pt) continue;
    if (world.boostRings.some((r) => Math.hypot(pt.x - r.x, pt.y - r.y) < 420)) continue;
    world.boostRings.push({ x: pt.x, y: pt.y, r: 34, cd: 0 });
    return;
  }
}

export function spawnPortals(world) {
  world.portals = [];
  const pick = (minX, maxX) => {
    for (let attempt = 0; attempt < 36; attempt++) {
      const x = minX + Math.random() * (maxX - minX);
      const y = 300 + Math.random() * (WORLD_H - 600);
      if (Math.hypot(x - WORLD_W * 0.5, y - WORLD_H * 0.5) < 420) continue;
      if (world.boostRings.some((rg) => Math.hypot(x - rg.x, y - rg.y) < 140)) continue;
      return { x, y };
    }
    return { x: (minX + maxX) * 0.5, y: WORLD_H * 0.5 };
  };
  const p0 = pick(340, WORLD_W * 0.40);
  const p1 = pick(WORLD_W * 0.60, WORLD_W - 340);
  world.portals.push(
    { id: 0, x: p0.x, y: p0.y, r: SKILL_CONFIG.portalR, cd: 0, color: '#22d3ee' },
    { id: 1, x: p1.x, y: p1.y, r: SKILL_CONFIG.portalR, cd: 0, color: '#e879f9' }
  );
}

export function triggerMeteorDrop(world) {
  let pt = null;
  for (let i = 0; i < 12; i++) {
    const cx = clamp(WORLD_W * 0.5 + (Math.random() - 0.5) * 320, 400, WORLD_W - 400);
    const cy = clamp(WORLD_H * 0.5 + (Math.random() - 0.5) * 260, 400, WORLD_H - 400);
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
  world.showBanner('☄️ 星核将在 10 秒后降临中央星域！抢占星圈赢取赐福', '#fde047', 2.8);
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
  const blessGrowth = SKILL_CONFIG.meteorBlessGrowth || 6;
  const blessHeal = SKILL_CONFIG.meteorBlessHeal || 25;
  const blessCd = SKILL_CONFIG.meteorBlessCdRefund || 4.0;
  const blessDur = SKILL_CONFIG.meteorBlessDur || 2.5;
  let blessedCount = 0;
  let blueBlessed = 0;
  let redBlessed = 0;

  for (const snake of world.snakes) {
    if (Math.hypot(snake.x - ev.x, snake.y - ev.y) > blessR) continue;
    blessedCount++;
    if (snake.team === TEAM_BLUE) blueBlessed++;
    else redBlessed++;
    growSnake(world, snake, blessGrowth, 3);
    healSnake(world, snake, blessHeal, '#fde047');
    for (let s = 0; s < 3; s++) {
      snake.skillCooldowns[s] = Math.max(0, (snake.skillCooldowns[s] || 0) - blessCd);
    }
    if (snake.kind === 'bot') snake.abilityCooldown = snake.skillCooldowns[2];
    snake.shieldTimer = Math.max(snake.shieldTimer || 0, blessDur);
    snake.shieldCharges = Math.max(snake.shieldCharges || 0, 1);
    snake.hasteTimer = Math.max(snake.hasteTimer || 0, blessDur);
    snake.voltStunTimer = 0;
    if (snake.id === world.localSnakeId) {
      world.addPopup(snake.x, snake.y - 24, `✨ 星核赐福 +${blessGrowth}节 · +${blessHeal}HP · -${blessCd}s CD!`, '#fde047', 1.24, 1.4);
    }
  }

  const bannerMsg = blessedCount > 0
    ? blueBlessed > 0 && redBlessed === 0
      ? `✨ 蓝队抢占星核赐福！（${blueBlessed}位英雄 +${blessGrowth}节/+${blessHeal}HP）`
      : redBlessed > 0 && blueBlessed === 0
        ? `✨ 红队抢占星核赐福！（${redBlessed}位英雄 +${blessGrowth}节/+${blessHeal}HP）`
        : `✨ 双方激战瓜分星核赐福！共 ${blessedCount} 位英雄获得强力强化`
    : '☄️ 星核轰击完成！火雷清除并震荡星域';
  world.showBanner(
    bannerMsg,
    blueBlessed > 0 && redBlessed === 0 ? '#38bdf8' : redBlessed > 0 && blueBlessed === 0 ? '#fb7185' : '#facc15',
    2.8
  );
  if (world.duelMode) world.pushNetFx('meteor', -1, ev.x, ev.y);
}

export function stepWorldVFX(world, dt) {
  for (let i = world.particles.length - 1; i >= 0; i--) {
    const p = world.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.93;
    p.vy *= 0.93;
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
    pop.y -= 36 * dt;
    pop.life -= dt;
    if (pop.life <= 0) world.popups.splice(i, 1);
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
  if (world.banner) {
    world.banner.life -= dt;
    if (world.banner.life <= 0) world.banner = null;
  }
  if (world.shakeTime > 0) world.shakeTime = Math.max(0, world.shakeTime - dt);
}
