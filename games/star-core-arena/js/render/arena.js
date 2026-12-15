import {
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  HERO_ROSTER,
  MECHA_PICKUP_TYPES,
  SKILL_CONFIG,
  TEAM_BLUE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';

function drawPolygonPath(ctx, cx, cy, r, sides, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + (Math.PI * 2 * i) / sides;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function drawGroundDecals(ctx, decals, inView = () => true) {
  if (!Array.isArray(decals) || decals.length === 0) return;
  ctx.save();
  for (let i = 0; i < decals.length; i++) {
    const dc = decals[i];
    if (!dc || dc.life <= 0) continue;
    const r = dc.radius || 36;
    if (!inView(dc.x, dc.y, r + 24)) continue;
    const alpha = dc.style === 'crater'
      ? 0.68
      : Math.min(0.55, (dc.life / Math.max(0.5, dc.maxLife || 6)) * 0.55);

    ctx.save();
    ctx.translate(dc.x, dc.y);
    ctx.rotate(dc.rot || 0);
    ctx.globalAlpha = alpha;

    if (dc.style === 'frost') {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI * 2 * k) / 6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
        ctx.stroke();
      }
    } else if (dc.style === 'crater') {
      ctx.fillStyle = 'rgba(2, 6, 18, 0.72)';
      drawPolygonPath(ctx, 0, 0, r * 0.95, 8, 0.2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.36)';
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 5; k++) {
        const a = (Math.PI * 2 * k) / 5 + 0.3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
        ctx.lineTo(Math.cos(a) * r * 1.1, Math.sin(a) * r * 1.1);
        ctx.stroke();
      }
    } else {
      // scorch or crack decal
      ctx.fillStyle = dc.style === 'crack' ? 'rgba(15, 23, 42, 0.42)' : 'rgba(9, 14, 24, 0.52)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = dc.color || '#e2a84b';
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 5; k++) {
        const a = (Math.PI * 2 * k) / 5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.22, Math.sin(a) * r * 0.22);
        ctx.lineTo(Math.cos(a) * r * 0.96, Math.sin(a) * r * 0.96);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

export function drawArenaDeck(ctx, world, camLeft, camTop, viewW, viewH, elapsed = 0, sprites = null) {
  ctx.save();
  const cachedDeck = sprites?.getArenaDeckCache?.();
  if (cachedDeck) {
    ctx.drawImage(cachedDeck, 0, 0, WORLD_W, WORLD_H);
  } else {
    const sector = 350;
    const startX = Math.max(0, Math.floor(camLeft / sector) * sector);
    const endX = Math.min(WORLD_W, Math.ceil((camLeft + viewW) / sector) * sector);
    const startY = Math.max(0, Math.floor(camTop / sector) * sector);
    const endY = Math.min(WORLD_H, Math.ceil((camTop + viewH) / sector) * sector);

    ctx.fillStyle = 'rgba(14, 165, 233, 0.028)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, WORLD_H);
    ctx.lineTo(WORLD_W, WORLD_H);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(244, 63, 94, 0.028)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(WORLD_W, 0);
    ctx.lineTo(WORLD_W, WORLD_H);
    ctx.closePath();
    ctx.fill();

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 112;
    ctx.beginPath();
    ctx.moveTo(200, WORLD_H - 200);
    ctx.lineTo(200, 200);
    ctx.lineTo(WORLD_W - 200, 200);
    ctx.moveTo(200, WORLD_H - 200);
    ctx.lineTo(WORLD_W - 200, WORLD_H - 200);
    ctx.lineTo(WORLD_W - 200, 200);
    ctx.moveTo(200, WORLD_H - 200);
    ctx.lineTo(WORLD_W - 200, 200);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(14, 116, 144, 0.15)';
    ctx.lineWidth = 156;
    ctx.beginPath();
    ctx.moveTo(120, 120);
    ctx.lineTo(WORLD_W - 120, WORLD_H - 120);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let x = startX; x <= endX; x += sector) {
      ctx.moveTo(x, startY);
      ctx.lineTo(x, endY);
    }
    for (let y = startY; y <= endY; y += sector) {
      ctx.moveTo(startX, y);
      ctx.lineTo(endX, y);
    }
    ctx.stroke();
  }

  // Dynamic animated river current stream
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.lineWidth = 3;
  ctx.setLineDash([36, 28]);
  ctx.lineDashOffset = -elapsed * 28;
  ctx.beginPath();
  ctx.moveTo(140, 140);
  ctx.lineTo(WORLD_W - 140, WORLD_H - 140);
  ctx.stroke();
  ctx.setLineDash([]);

  // Central Star Core breathing pulse ring
  const midX = WORLD_W * 0.5;
  const midY = WORLD_H * 0.5;
  if (midX + 260 >= camLeft && midX - 260 <= camLeft + viewW && midY + 260 >= camTop && midY - 260 <= camTop + viewH) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.2);
    ctx.strokeStyle = `rgba(56, 189, 248, ${(0.14 + pulse * 0.10).toFixed(3)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(midX, midY, 118, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();

  if (world?.groundDecals?.length) {
    const inViewDecal = (wx, wy, pad = 60) =>
      wx >= camLeft - pad && wx <= camLeft + viewW + pad && wy >= camTop - pad && wy <= camTop + viewH + pad;
    drawGroundDecals(ctx, world.groundDecals, inViewDecal);
  }
}

export function drawFountains(ctx, fountains, myTeam = TEAM_BLUE, elapsed = 0, inView = () => true) {
  const list = fountains || ARENA_FOUNTAINS;
  if (!Array.isArray(list)) return;
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    const r = f.r || 140;
    if (!inView(f.x, f.y, r + 40)) continue;
    const isBlue = f.team === TEAM_BLUE;
    const isFriendly = f.team === myTeam;
    const col = isBlue ? '#38bdf8' : '#f43f5e';
    const fillCol = isBlue ? 'rgba(56, 189, 248, 0.11)' : 'rgba(244, 63, 94, 0.11)';
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.0 + i * 2.1);

    ctx.save();
    ctx.translate(f.x, f.y);

    drawPolygonPath(ctx, 0, 0, r, 6, Math.PI / 6);
    ctx.fillStyle = fillCol;
    ctx.fill();
    ctx.strokeStyle = isFriendly ? `rgba(74, 222, 128, ${(0.48 + pulse * 0.22).toFixed(3)})` : 'rgba(244, 63, 94, 0.48)';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.save();
    ctx.rotate(elapsed * (isBlue ? 0.65 : -0.65));
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.38 + pulse * 0.16;
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.64, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(9, 15, 28, 0.78)';
    drawPolygonPath(ctx, 0, 0, 32, 6, Math.PI / 6);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = isFriendly ? '#4ade80' : '#fb7185';
    ctx.fillRect(-4, -12, 8, 24);
    ctx.fillRect(-12, -4, 24, 8);

    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isFriendly ? '#bbf7d0' : '#fecdd3';
    ctx.fillText(isFriendly ? '己方泉水 · 极速回复' : '敌方泉水 · 禁区激光', 0, -r + 18);

    ctx.restore();
  }
}

export function drawStructures(ctx, structures, myTeam = TEAM_BLUE, elapsed = 0, inView = () => true, world = null, local = null) {
  const list = structures || [...(ARENA_BASES || []), ...(ARENA_TURRETS || [])];
  if (!Array.isArray(list)) return;

  const turretAliveByTeam = [false, false];
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s && s.kind === 'turret' && !s.destroyed && s.hp > 0) {
      turretAliveByTeam[s.team === TEAM_BLUE ? 0 : 1] = true;
    }
  }

  const localId = local?.id || world?.localSnakeId || null;

  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s) continue;
    const isBase = s.kind === 'base';
    const r = s.r || (isBase ? 74 : 44);
    const atkR = s.attackRange || (isBase ? 310 : 270);
    if (!inView(s.x, s.y, atkR + 40)) continue;

    const isBlue = s.team === TEAM_BLUE;
    const isFriendly = s.team === myTeam;
    const mainCol = isBlue ? '#38bdf8' : '#fb7185';
    const lockingLocal = Boolean(!s.destroyed && s.lockedTargetId && localId && s.lockedTargetId === localId);
    const allyTanking = Boolean(!s.destroyed && !isFriendly && s.lockedTargetId && !lockingLocal);

    // Live turret targeting lock-on telegraph laser (prior to shot)
    if (!s.destroyed && s.lockedTargetId && Number.isFinite(s.lockX) && Number.isFinite(s.lockY)) {
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 18);
      ctx.save();
      ctx.strokeStyle = isFriendly
        ? 'rgba(56, 189, 248, 0.45)'
        : (lockingLocal ? `rgba(244, 63, 94, ${(0.55 + pulse * 0.35).toFixed(2)})` : 'rgba(251, 146, 60, 0.38)');
      ctx.lineWidth = lockingLocal ? 2.6 : 1.6;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -elapsed * 65;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.lockX, s.lockY);
      ctx.stroke();
      ctx.setLineDash([]);
      if (lockingLocal) {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.lockX, s.lockY, 26 + pulse * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Defense laser beam rendered in world space
    if (!s.destroyed && (s.laserBeamTimer || 0) > 0 && Number.isFinite(s.laserTargetX)) {
      const a = Math.min(1, s.laserBeamTimer / 0.24);
      const heatBoost = (s.targetHeatStacks || 0) * 1.5;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = isBlue ? `rgba(56, 189, 248, ${0.75 * a})` : `rgba(251, 113, 133, ${0.82 * a})`;
      ctx.lineWidth = (isBase ? 8 : 6) + heatBoost;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.laserTargetX, s.laserTargetY);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.95 * a})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.laserTargetX, s.laserTargetY);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(s.x, s.y);

    if (s.destroyed) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      drawPolygonPath(ctx, 0, 0, r * 0.9, 8, Math.PI / 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.68)';
      ctx.fillText(isBase ? '基地已陷落' : '防御塔已摧毁', 0, 4);
      ctx.restore();
      continue;
    }

    // Dynamic state-aware range ring: Cyan=Ally, Emerald=Safely Tanked, Crimson=Locking Local, Amber=Enemy Idle
    let ringColor = 'rgba(56, 189, 248, 0.16)';
    let ringWidth = 1.4;
    if (!isFriendly) {
      if (lockingLocal) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 14);
        ringColor = `rgba(244, 63, 94, ${(0.38 + pulse * 0.34).toFixed(2)})`;
        ringWidth = 2.6;
      } else if (allyTanking) {
        ringColor = 'rgba(74, 222, 128, 0.28)';
        ringWidth = 2.0;
      } else {
        ringColor = 'rgba(245, 158, 11, 0.24)';
        ringWidth = 2.0;
      }
    }
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = ringWidth;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, atkR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const flash = (s.hitFlashTimer || 0) > 0;
    // Armored stone pedestal
    ctx.fillStyle = 'rgba(2, 6, 18, 0.65)';
    drawPolygonPath(ctx, 4, 6, r * 1.05, isBase ? 8 : 6, Math.PI / 8);
    ctx.fill();

    drawPolygonPath(ctx, 0, 0, r, isBase ? 8 : 6, Math.PI / 8);
    ctx.fillStyle = flash ? '#f8fafc' : '#1e293b';
    ctx.fill();
    ctx.strokeStyle = flash ? '#fde047' : mainCol;
    ctx.lineWidth = isBase ? 3.2 : 2.4;
    ctx.stroke();

    // Inner bevel collar
    drawPolygonPath(ctx, 0, 0, r * 0.80, isBase ? 8 : 6, Math.PI / 8);
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Inner glowing crystal / cannon rotor
    ctx.save();
    ctx.rotate(elapsed * (isBase ? 0.6 : -0.9));
    drawPolygonPath(ctx, 0, 0, r * 0.56, isBase ? 4 : 6, 0);
    ctx.fillStyle = isBlue ? 'rgba(56, 189, 248, 0.26)' : 'rgba(244, 63, 94, 0.26)';
    ctx.fill();
    ctx.strokeStyle = flash ? '#ffffff' : (isBase ? '#fde047' : mainCol);
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.restore();

    // Base turret-granted shield dome
    if (isBase && turretAliveByTeam[isBlue ? 0 : 1]) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4);
      ctx.strokeStyle = `rgba(226, 168, 75, ${(0.55 + pulse * 0.3).toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([10, 6]);
      ctx.lineDashOffset = -elapsed * 18;
      ctx.beginPath();
      ctx.arc(0, 0, r + 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Crisp HP bar & label above structure
    const maxHp = Math.max(1, s.maxHp || 1000);
    const hpRatio = Math.max(0, Math.min(1, (s.hp ?? maxHp) / maxHp));
    const barW = isBase ? 114 : 84;
    const barH = isBase ? 8 : 7;
    const barY = -r - 22;

    ctx.fillStyle = 'rgba(9, 14, 26, 0.88)';
    ctx.fillRect(-barW * 0.5 - 2, barY - 2, barW + 4, barH + 4);
    ctx.fillStyle = mainCol;
    ctx.fillRect(-barW * 0.5, barY, barW * hpRatio, barH);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-barW * 0.5, barY, barW, barH);

    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const shieldedTag = isBase && turretAliveByTeam[isBlue ? 0 : 1] ? ' 🛡️' : '';
    const heatMultTag = (!isFriendly && (s.targetHeatStacks || 0) > 0)
      ? ` 🔥×${(1 + s.targetHeatStacks * 0.28).toFixed(1)}`
      : '';
    ctx.fillStyle = lockingLocal ? '#fda4af' : '#f8fafc';
    ctx.fillText(
      `${isBase ? (isFriendly ? '我方基地' : '敌方基地') : (isFriendly ? '我方守护塔' : '敌方守护塔')}${shieldedTag} ${Math.ceil(s.hp)}${heatMultTag}`,
      0,
      barY - 4
    );

    ctx.restore();
  }
}

export const drawBases = drawFountains;

export function drawObstacles(ctx, obstacles, elapsed = 0, inView = () => true) {
  const list = obstacles || ARENA_OBSTACLES;
  if (!Array.isArray(list)) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < list.length; i++) {
    const obs = list[i];
    if (!obs) continue;
    const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
    const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
    const x2 = Number.isFinite(obs.x2) ? obs.x2 : x1;
    const y2 = Number.isFinite(obs.y2) ? obs.y2 : y1;
    const cx = (x1 + x2) * 0.5;
    const cy = (y1 + y2) * 0.5;
    const span = Math.hypot(x2 - x1, y2 - y1);
    const r = obs.r || 32;
    if (!inView(cx, cy, span * 0.5 + r + 35)) continue;

    // Ground drop shadow
    ctx.strokeStyle = 'rgba(2, 5, 12, 0.62)';
    ctx.lineWidth = r * 2.08;
    ctx.beginPath();
    ctx.moveTo(x1 + 5, y1 + 8);
    ctx.lineTo(x2 + 5, y2 + 8);
    ctx.stroke();

    // Outer chamfered rim highlight
    ctx.strokeStyle = 'rgba(148, 197, 255, 0.26)';
    ctx.lineWidth = r * 2.02;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Outer armored chassis edge
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = r * 1.94;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Titanium core deck
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = r * 1.68;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Recessed inner armor plate
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = r * 1.06;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Warm brass tactical chevron center stripe
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.54)';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([14, 12]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Endcap bolts
    ctx.fillStyle = 'rgba(226, 168, 75, 0.82)';
    ctx.beginPath();
    ctx.arc(x1, y1, 3.4, 0, Math.PI * 2);
    ctx.arc(x2, y2, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawEnergyOrbs(ctx, orbs, elapsed = 0, inView = () => true) {
  if (!Array.isArray(orbs) || orbs.length === 0) return;
  for (let i = 0; i < orbs.length; i++) {
    const orb = orbs[i];
    if (!orb || !inView(orb.x, orb.y, 56)) continue;
    const isDrop = Boolean(orb.isDrop);
    const kind = orb.kind || (isDrop ? 'salvage' : 'repair');
    const spec = MECHA_PICKUP_TYPES[kind] || MECHA_PICKUP_TYPES.repair;
    const phase = orb.phase || i;
    const fade = isDrop && orb.life < 4.0
      ? Math.max(0.22, (orb.life / 4.0) * (0.65 + 0.35 * Math.sin(elapsed * 16 + phase)))
      : 1;
    const bob = Math.sin(elapsed * 3.8 + phase) * 2.6;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.2 + phase);
    const col = orb.color || spec.color || '#38bdf8';
    const accent = orb.accent || spec.accent || '#e0f2fe';

    ctx.save();
    ctx.translate(orb.x, orb.y + bob);
    ctx.globalAlpha = fade;

    if (kind === 'salvage') {
      const r = 11.5;
      ctx.strokeStyle = col;
      ctx.globalAlpha = fade * (0.28 + pulse * 0.28);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, r + 5.5 + pulse * 2.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = fade;
      ctx.save();
      ctx.rotate(elapsed * 2.2 + phase);
      drawPolygonPath(ctx, 0, 0, r, 6, 0);
      ctx.fillStyle = '#1c1206';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.0;
      ctx.stroke();

      drawPolygonPath(ctx, 0, 0, r * 0.56, 4, Math.PI * 0.25);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    const podR = 14.5;
    // Pulsing tactical locator halo
    ctx.strokeStyle = col;
    ctx.globalAlpha = fade * (0.24 + pulse * 0.32);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, podR + 5.5 + pulse * 3.2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = fade;
    if (kind === 'repair') {
      // Chamfered armored titanium med-crate with glowing emerald cross
      drawPolygonPath(ctx, 0, 0, podR, 8, Math.PI / 8);
      ctx.fillStyle = '#0c1927';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.1;
      ctx.stroke();

      ctx.fillStyle = '#22c55e';
      ctx.fillRect(-3.1, -8.2, 6.2, 16.4);
      ctx.fillRect(-8.2, -3.1, 16.4, 6.2);
      ctx.fillStyle = '#dcfce7';
      ctx.fillRect(-1.5, -5.6, 3.0, 11.2);
      ctx.fillRect(-5.6, -1.5, 11.2, 3.0);

      // Warm brass corner rivets
      ctx.fillStyle = '#e2a84b';
      for (let k = 0; k < 4; k++) {
        const ra = Math.PI * 0.25 + k * Math.PI * 0.5;
        ctx.beginPath();
        ctx.arc(Math.cos(ra) * 9.5, Math.sin(ra) * 9.5, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'overdrive') {
      // Weapon Overcharge Cell: rotating targeting brackets + blazing twin chevrons
      ctx.save();
      ctx.rotate(elapsed * 1.4 + phase);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI * 0.5;
        ctx.beginPath();
        ctx.arc(0, 0, podR + 2.8, a - 0.28, a + 0.28);
        ctx.stroke();
      }
      ctx.restore();

      drawPolygonPath(ctx, 0, 0, podR, 4, 0);
      ctx.fillStyle = '#1b1109';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-5.5, 5.5); ctx.lineTo(0, 0.5); ctx.lineTo(5.5, 5.5);
      ctx.moveTo(-5.5, -0.5); ctx.lineTo(0, -6.0); ctx.lineTo(5.5, -0.5);
      ctx.stroke();
    } else if (kind === 'shield') {
      // Deflector Shield Cell: hexagonal Aegis housing + cyan shield crest
      ctx.save();
      ctx.rotate(-elapsed * 2.0 + phase);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, podR + 2.5, -0.7, 0.7);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, podR + 2.5, Math.PI - 0.7, Math.PI + 0.7);
      ctx.stroke();
      ctx.restore();

      drawPolygonPath(ctx, 0, 0, podR, 6, Math.PI / 6);
      ctx.fillStyle = '#0b1829';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.1;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, -8.2);
      ctx.lineTo(6.8, -4.6);
      ctx.lineTo(5.6, 3.2);
      ctx.lineTo(0, 8.6);
      ctx.lineTo(-5.6, 3.2);
      ctx.lineTo(-6.8, -4.6);
      ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
      ctx.fill();
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.7;
      ctx.stroke();
    } else {
      // Coolant Overclock Module: octagonal titanium/brass turbine heatsink
      drawPolygonPath(ctx, 0, 0, podR, 8, Math.PI / 8);
      ctx.fillStyle = '#19160a';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.1;
      ctx.stroke();

      ctx.save();
      ctx.rotate(elapsed * 3.4 + phase);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const a = (Math.PI * 0.5) * k;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 3.2, Math.sin(a) * 3.2);
        ctx.lineTo(Math.cos(a) * 9.6, Math.sin(a) * 9.6);
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.arc(0, 0, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp micro-tag pill under ambient mecha supply pods
    const tag = spec.shortLabel || '';
    if (tag) {
      ctx.fillStyle = 'rgba(7, 12, 22, 0.88)';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.0;
      const tw = 28;
      const th = 12;
      const tx = -tw * 0.5;
      const ty = podR + 4;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(tx, ty, tw, th, 4);
      else ctx.rect(tx, ty, tw, th);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 8.8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = accent;
      ctx.fillText(tag, 0, ty + th * 0.5 + 0.5);
    }

    ctx.restore();
  }
}

export function drawArenaBounds(ctx, zoom, headX = WORLD_W * 0.5, headY = WORLD_H * 0.5, elapsed = 0) {
  const inset = 4 / zoom;
  ctx.save();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
  ctx.lineWidth = 4 / zoom;
  ctx.strokeRect(inset, inset, WORLD_W - inset * 2, WORLD_H - inset * 2);

  ctx.strokeStyle = 'rgba(226, 168, 75, 0.34)';
  ctx.lineWidth = 8 / zoom;
  ctx.strokeRect(inset * 2, inset * 2, WORLD_W - inset * 4, WORLD_H - inset * 4);

  const warnDist = 200;
  const pulse = 0.72 + 0.28 * Math.sin(elapsed * 12);
  const drawProxEdge = (d, x1, y1, x2, y2) => {
    if (d >= warnDist) return;
    const t = (1 - d / warnDist) * pulse;
    ctx.strokeStyle = `rgba(56, 189, 248, ${(0.24 + 0.45 * t).toFixed(3)})`;
    ctx.lineWidth = (8 + 6 * t) / zoom;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  drawProxEdge(headX, inset * 2, Math.max(0, headY - 220), inset * 2, Math.min(WORLD_H, headY + 220));
  drawProxEdge(WORLD_W - headX, WORLD_W - inset * 2, Math.max(0, headY - 220), WORLD_W - inset * 2, Math.min(WORLD_H, headY + 220));
  drawProxEdge(headY, Math.max(0, headX - 220), inset * 2, Math.min(WORLD_W, headX + 220), inset * 2);
  drawProxEdge(WORLD_H - headY, Math.max(0, headX - 220), WORLD_H - inset * 2, Math.min(WORLD_W, headX + 220), WORLD_H - inset * 2);

  const bLen = 84;
  const cPad = inset;
  ctx.strokeStyle = '#e2a84b';
  ctx.lineWidth = 5 / zoom;
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(cPad, bLen); ctx.lineTo(cPad, cPad); ctx.lineTo(bLen, cPad);
  ctx.moveTo(WORLD_W - bLen, cPad); ctx.lineTo(WORLD_W - cPad, cPad); ctx.lineTo(WORLD_W - cPad, bLen);
  ctx.moveTo(cPad, WORLD_H - bLen); ctx.lineTo(cPad, WORLD_H - cPad); ctx.lineTo(bLen, WORLD_H - cPad);
  ctx.moveTo(WORLD_W - bLen, WORLD_H - cPad); ctx.lineTo(WORLD_W - cPad, WORLD_H - cPad); ctx.lineTo(WORLD_W - cPad, WORLD_H - bLen);
  ctx.stroke();
  ctx.restore();
}

export function drawBoostRings(ctx, rings, elapsed, inView, sprites) {
  const glowSprite = sprites.getGlowSprite('ring-ready');
  for (const ring of rings) {
    if (!inView(ring.x, ring.y, 90)) continue;
    const ready = (ring.cd || 0) <= 0;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5 + ring.x * 0.02);
    const r = ring.r || 34;
    ctx.save();
    ctx.translate(ring.x, ring.y);
    ctx.globalAlpha = ready ? 1 : 0.34;

    if (ready) {
      if (glowSprite) {
        const gr = r * 1.35;
        ctx.drawImage(glowSprite, -gr, -gr, gr * 2, gr * 2);
      } else {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Octagonal machined titanium vector thruster deck base
    drawPolygonPath(ctx, 0, 0, r * 0.94, 8, Math.PI / 8);
    ctx.fillStyle = ready ? 'rgba(13, 24, 41, 0.78)' : 'rgba(15, 23, 42, 0.52)';
    ctx.fill();
    ctx.strokeStyle = ready ? 'rgba(148, 163, 184, 0.55)' : 'rgba(100, 116, 139, 0.32)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.save();
    ctx.rotate(elapsed * (ready ? 2.2 : 0.6));
    ctx.strokeStyle = ready ? '#38bdf8' : '#64748b';
    ctx.lineWidth = ready ? 3.2 : 2;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = ready ? `rgba(226, 168, 75, ${0.55 + pulse * 0.38})` : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    ctx.stroke();

    // Clean vector triple-chevron thruster emblem
    ctx.strokeStyle = ready ? '#e0f2fe' : '#94a3b8';
    ctx.lineWidth = 2.3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, -5); ctx.lineTo(-4, 0); ctx.lineTo(-10, 5);
    ctx.moveTo(-2, -5); ctx.lineTo(4, 0); ctx.lineTo(-2, 5);
    ctx.moveTo(6, -5); ctx.lineTo(12, 0); ctx.lineTo(6, 5);
    ctx.stroke();
    ctx.restore();
  }
}

export function drawPortals(ctx, portals, elapsed, inView, sprites) {
  for (const po of portals) {
    if (!inView(po.x, po.y, (po.r || 38) + 30)) continue;
    const ready = (po.cd || 0) <= 0;
    const r = po.r || 38;
    const col = po.color === '#22d3ee' ? '#22d3ee' : '#f59e0b';
    ctx.save();
    ctx.translate(po.x, po.y);
    ctx.globalAlpha = ready ? 1 : 0.32;

    const glowKey = po.color === '#22d3ee' ? 'portal-cyan' : 'portal-amber';
    const glowSprite = sprites.getGlowSprite(glowKey);
    if (glowSprite) {
      const gr = r * 1.4;
      ctx.drawImage(glowSprite, -gr, -gr, gr * 2, gr * 2);
    }

    ctx.save();
    ctx.rotate(elapsed * (ready ? 2.6 : 0.7));
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.rotate(-elapsed * 3.2);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (ready) {
      drawPolygonPath(ctx, 0, 0, 7, 4, elapsed * 1.5);
      ctx.fillStyle = '#f0f9ff';
      ctx.fill();
    } else {
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f0f9ff';
      ctx.fillText(`${Math.ceil(po.cd)}s`, 0, 0.5);
    }
    ctx.restore();
  }
}

export function drawPendingSpawns(ctx, pendingSpawns, elapsed, inView) {
  for (const pe of pendingSpawns) {
    if (!inView(pe.x, pe.y, 40)) continue;
    const skin = HERO_ROSTER[(pe.heroIdx || 0) % HERO_ROSTER.length] || HERO_ROSTER[0];
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 12);
    ctx.save();
    ctx.strokeStyle = skin.radarStroke;
    ctx.globalAlpha = 0.5 + pulse * 0.45;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(pe.x, pe.y, 14 + pulse * 5, 0, Math.PI * 2);
    ctx.stroke();
    drawPolygonPath(ctx, pe.x, pe.y, 5.5, 4, 0);
    ctx.fillStyle = skin.light;
    ctx.fill();
    ctx.restore();
  }
}

export function drawBushes(ctx, bushes, elapsed, inView, localSnake, world) {
  const list = bushes || ARENA_BUSHES;
  const localTeam = Number.isInteger(localSnake?.team) ? localSnake.team : 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const r = b.r || 105;
    if (!inView(b.x, b.y, r + 35)) continue;
    const dx = localSnake ? localSnake.x - b.x : 99999;
    const dy = localSnake ? localSnake.y - b.y : 99999;
    const inside = Boolean(localSnake && dx * dx + dy * dy <= r * r);
    const inCombat = inside && (localSnake.combatDelay || 0) >= 1.5;
    const hidden = inside && !inCombat && Boolean(world?.isSnakeStealthedFrom ? world.isSnakeStealthedFrom(localSnake, 1 - localTeam) : true);
    const spotted = inside && !inCombat && !hidden;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.8 + i * 1.9);

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.fillStyle = spotted
      ? 'rgba(244, 63, 94, 0.16)'
      : inside
        ? 'rgba(16, 185, 129, 0.20)'
        : 'rgba(16, 185, 129, 0.12)';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(52, 211, 153, 0.11)';
    for (let k = 0; k < 5; k++) {
      const a = (Math.PI * 2 * k) / 5 + Math.sin(elapsed * 1.4 + k) * 0.08;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.44, Math.sin(a) * r * 0.44, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = inside
      ? (hidden ? '#6ee7b7' : spotted ? '#fb7185' : '#fde047')
      : `rgba(52, 211, 153, ${0.42 + pulse * 0.20})`;
    ctx.lineWidth = inside ? 2.8 : 2;
    ctx.setLineDash([10, 7]);
    ctx.lineDashOffset = -elapsed * 18;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = inside ? (hidden ? '#a7f3d0' : spotted ? '#fecdd3' : '#fef08a') : 'rgba(167, 243, 208, 0.72)';
    const label = inside
      ? (hidden ? '光学隐匿中' : spotted ? '已被敌方侦测' : '交战显形')
      : '星域隐匿带';
    ctx.fillText(label, 0, -r + 16);
    ctx.restore();
  }
}

export function drawMeteorEvent(ctx, ev, elapsed, world = null, myTeam = 0) {
  const coreR = ev.r || SKILL_CONFIG.meteorRadius || 115;
  const blessR = Math.max(coreR, SKILL_CONFIG.meteorBlessRadius || 180);
  const maxT = Math.max(0.5, ev.maxTimer || SKILL_CONFIG.meteorTelegraph || 10);
  const prog = Math.max(0, Math.min(1, 1 - ev.timer / maxT));
  const urgent = ev.timer <= 2.5;
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * (urgent ? 18 : 9));

  let allyIn = 0;
  let enemyIn = 0;
  if (world?.snakes) {
    const blessR2 = blessR * blessR;
    for (let i = 0; i < world.snakes.length; i++) {
      const sn = world.snakes[i];
      if (!sn) continue;
      const dx = sn.x - ev.x;
      const dy = sn.y - ev.y;
      if (dx * dx + dy * dy <= blessR2) {
        if (sn.team === myTeam) allyIn++;
        else enemyIn++;
      }
    }
  }
  const contested = allyIn > 0 && enemyIn > 0;
  const ringStroke = contested
    ? `rgba(251, 146, 60, ${0.72 + pulse * 0.28})`
    : allyIn > 0
      ? `rgba(56, 189, 248, ${0.62 + pulse * 0.34})`
      : enemyIn > 0
        ? `rgba(244, 63, 94, ${0.62 + pulse * 0.34})`
        : urgent
          ? `rgba(253, 224, 71, ${0.65 + pulse * 0.35})`
          : `rgba(250, 204, 21, ${0.42 + pulse * 0.32})`;

  ctx.save();
  ctx.translate(ev.x, ev.y);
  ctx.strokeStyle = ringStroke;
  ctx.lineWidth = urgent || contested ? 3.4 : 2.6;
  ctx.setLineDash([12, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, blessR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = 'rgba(254, 240, 138, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, coreR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = urgent ? 'rgba(250, 204, 21, 0.20)' : 'rgba(250, 204, 21, 0.11)';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(14, blessR * prog), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
  ctx.stroke();

  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = contested ? '#fdba74' : urgent ? '#fef08a' : '#fde047';
  const statusTag = contested ? ' · 争夺中!' : allyIn > 0 ? ' · 友方占领' : enemyIn > 0 ? ' · 敌方占领' : '';
  ctx.fillText(`轨道空投反应堆 ${Math.max(0.1, ev.timer).toFixed(1)}s${statusTag}`, 0, -42);
  ctx.restore();
}

export function drawNeutrals(ctx, neutrals, elapsed = 0, inView = () => true) {
  const list = neutrals || ARENA_NEUTRAL_CAMPS;
  if (!Array.isArray(list) || list.length === 0) return;

  for (let i = 0; i < list.length; i++) {
    const camp = list[i];
    if (!camp) continue;
    const r = camp.r || 28;
    const aoeR = camp.aoeRadius || r + 60;
    if (!inView(camp.x, camp.y, Math.max(aoeR, r + 60) + 40)) continue;

    const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
    const col = camp.color || '#38bdf8';
    const accent = camp.accent || '#bae6fd';
    const pitR = r + (isBoss ? 56 : 36);

    ctx.save();
    ctx.translate(camp.x, camp.y);

    // Pit perimeter rune circle
    ctx.fillStyle = 'rgba(9, 14, 26, 0.32)';
    ctx.beginPath();
    ctx.arc(0, 0, pitR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = camp.alive ? `${col}55` : 'rgba(100, 116, 139, 0.28)';
    ctx.lineWidth = isBoss ? 2.2 : 1.5;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, pitR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (!camp.alive) {
      const rem = Math.max(0, camp.respawnTimer || 0);
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
      ctx.fillText(`${camp.name} · ${Math.ceil(rem)}s`, 0, 0);
      ctx.restore();
      continue;
    }

    // Boss telegraphed AOE slam warning ring
    if (isBoss && (camp.aoeWindup || 0) > 0) {
      const windDur = camp.aoeWindupDur || 0.85;
      const prog = Math.max(0, Math.min(1, 1 - camp.aoeWindup / windDur));
      ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
      ctx.beginPath();
      ctx.arc(0, 0, aoeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(12, aoeR * prog), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, aoeR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if ((camp.aoeFlashTimer || 0) > 0) {
      const fa = Math.min(1, camp.aoeFlashTimer / 0.28);
      ctx.strokeStyle = `rgba(251, 191, 36, ${(0.8 * fa).toFixed(2)})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, aoeR, 0, Math.PI * 2);
      ctx.stroke();
    }

    const flash = (camp.hitFlashTimer || 0) > 0;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.5 + i);

    // Armored mechanical hull / Boss chassis
    ctx.fillStyle = 'rgba(2, 6, 18, 0.58)';
    drawPolygonPath(ctx, 3, 5, r * 1.04, isBoss ? 8 : 6, Math.PI / 8);
    ctx.fill();

    ctx.save();
    ctx.rotate(elapsed * (isBoss ? 0.55 : 0.35));
    drawPolygonPath(ctx, 0, 0, r, isBoss ? 8 : 6, Math.PI / 8);
    ctx.fillStyle = flash ? '#f8fafc' : '#1e293b';
    ctx.fill();
    ctx.strokeStyle = flash ? '#fde047' : col;
    ctx.lineWidth = isBoss ? 3.0 : 2.2;
    ctx.stroke();

    drawPolygonPath(ctx, 0, 0, r * 0.52, isBoss ? 4 : 3, Math.PI / 4);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.72 + pulse * 0.24;
    ctx.fill();
    ctx.restore();

    // Inner core gem
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, 0, isBoss ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();

    // Crisp HP bar & label
    const maxHp = Math.max(1, camp.maxHp || 420);
    const hpRatio = Math.max(0, Math.min(1, (camp.hp ?? maxHp) / maxHp));
    const barW = isBoss ? 92 : 64;
    const barH = isBoss ? 7 : 6;
    const barY = -r - 16;

    ctx.fillStyle = 'rgba(9, 14, 26, 0.88)';
    ctx.fillRect(-barW * 0.5 - 2, barY - 2, barW + 4, barH + 4);
    ctx.fillStyle = col;
    ctx.fillRect(-barW * 0.5, barY, barW * hpRatio, barH);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-barW * 0.5, barY, barW, barH);

    ctx.font = '700 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = accent;
    ctx.fillText(`${camp.name} ${Math.ceil(camp.hp)}`, 0, barY - 3);

    ctx.restore();
  }
}
