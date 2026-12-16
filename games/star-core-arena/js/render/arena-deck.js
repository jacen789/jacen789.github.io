import {
  ARENA_BUSHES,
  ARENA_OBSTACLES,
  HERO_ROSTER,
  MECHA_PICKUP_TYPES,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';

export function drawPolygonPath(ctx, cx, cy, r, sides, rot = 0) {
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

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.lineWidth = 3;
  ctx.setLineDash([36, 28]);
  ctx.lineDashOffset = -elapsed * 28;
  ctx.beginPath();
  ctx.moveTo(140, 140);
  ctx.lineTo(WORLD_W - 140, WORLD_H - 140);
  ctx.stroke();
  ctx.setLineDash([]);

  const midX = WORLD_W * 0.5;
  const midY = WORLD_H * 0.5;
  if (midX + 260 >= camLeft && midX - 260 <= camLeft + viewW && midY + 260 >= camTop && midY - 260 <= camTop + viewH) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.2);
    ctx.strokeStyle = `rgba(56, 189, 248, ${(0.14 + pulse * 0.1).toFixed(3)})`;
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

export function drawObstacles(ctx, obstacles, _elapsed = 0, inView = () => true, sprites = null) {
  const list = obstacles || ARENA_OBSTACLES;
  if (!Array.isArray(list)) return;
  if (sprites?.arenaDeckHasStaticWalls && sprites?.arenaDeckCache && list === ARENA_OBSTACLES) {
    return;
  }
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

    ctx.strokeStyle = 'rgba(2, 5, 12, 0.62)';
    ctx.lineWidth = r * 2.08;
    ctx.beginPath();
    ctx.moveTo(x1 + 5, y1 + 8);
    ctx.lineTo(x2 + 5, y2 + 8);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 197, 255, 0.26)';
    ctx.lineWidth = r * 2.02;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = r * 1.94;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = r * 1.68;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = r * 1.06;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226, 168, 75, 0.54)';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([14, 12]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(226, 168, 75, 0.82)';
    ctx.beginPath();
    ctx.arc(x1, y1, 3.4, 0, Math.PI * 2);
    ctx.arc(x2, y2, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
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
      : `rgba(52, 211, 153, ${0.42 + pulse * 0.2})`;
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
    ctx.strokeStyle = col;
    ctx.globalAlpha = fade * (0.24 + pulse * 0.32);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, podR + 5.5 + pulse * 3.2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = fade;
    if (kind === 'repair') {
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

      ctx.fillStyle = '#e2a84b';
      for (let k = 0; k < 4; k++) {
        const ra = Math.PI * 0.25 + k * Math.PI * 0.5;
        ctx.beginPath();
        ctx.arc(Math.cos(ra) * 9.5, Math.sin(ra) * 9.5, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'overdrive') {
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
