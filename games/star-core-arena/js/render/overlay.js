import {
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  CANVAS_H,
  CANVAS_W,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  MECHA_PICKUP_TYPES,
  SKILL_TYPES,
  TEAM_BLUE,
  THUMB_OCCLUSION_ZONES,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { roundRectPath } from './entities.js';

const ACTIVE_SKILL_SPECS = Object.freeze([
  ['frenzy', 'frenzyTimer'],
  ['sniper', 'sniperTimer'],
  ['shield', 'shieldTimer'],
  ['ghost', 'ghostTimer'],
  ['frost', 'frostTimer'],
  ['blaze', 'blazeTimer'],
  ['pulse', 'pulseTimer'],
  ['decoy', 'decoyTimer'],
  ['barrage', 'barrageTimer'],
  ['greed', 'greedTimer'],
]);

function drawRadarMarker(ctx, wx, wy, camX, camY, zoom, strokeColor, fillColor, kind = 'enemy') {
  const sx = CANVAS_W * 0.5 + (wx - camX) * zoom;
  const sy = CANVAS_H * 0.5 + (wy - camY) * zoom;
  if (sx >= 24 && sx <= CANVAS_W - 24 && sy >= 24 && sy <= CANVAS_H - 24) return;

  const margin = 44;
  const cxScreen = CANVAS_W * 0.5;
  const cyScreen = CANVAS_H * 0.5;
  const dx = sx - cxScreen;
  const dy = sy - cyScreen;
  const halfW = cxScreen - margin;
  const halfH = cyScreen - margin;
  const scale = Math.min(halfW / Math.max(1, Math.abs(dx)), halfH / Math.max(1, Math.abs(dy)));
  const rx = cxScreen + dx * scale;
  const ry = cyScreen + dy * scale;
  const ang = Math.atan2(dy, dx);

  ctx.save();
  ctx.translate(rx, ry);

  ctx.save();
  ctx.rotate(ang);
  ctx.fillStyle = strokeColor;
  ctx.beginPath();
  ctx.moveTo(21, 0);
  ctx.lineTo(13, -5.5);
  ctx.lineTo(15, 0);
  ctx.lineTo(13, 5.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = fillColor;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (kind === 'meteor' || kind === 'boss') {
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(5, 0);
    ctx.lineTo(0, 5);
    ctx.lineTo(-5, 0);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'baseAlert') {
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-1.5, -5.5, 3, 6.5);
    ctx.fillRect(-1.5, 2.5, 3, 2.5);
  } else {
    ctx.fillStyle = '#fecdd3';
    ctx.fillRect(-1.3, -5, 2.6, 6.2);
    ctx.fillRect(-1.3, 2.8, 2.6, 2.4);
  }
  ctx.restore();
}

export function drawEdgeRadar(ctx, world, myTeam, camX, camY, zoom) {
  if (world.meteorEvent) {
    drawRadarMarker(ctx, world.meteorEvent.x, world.meteorEvent.y, camX, camY, zoom, 'rgba(253, 224, 71, 0.96)', 'rgba(113, 63, 18, 0.88)', 'meteor');
  }
  const structs = world.structures || [];
  for (let i = 0; i < structs.length; i++) {
    const s = structs[i];
    if (s && s.kind === 'base' && s.team === myTeam && !s.destroyed && (s.combatDelay || 0) > 2.5) {
      drawRadarMarker(ctx, s.x, s.y, camX, camY, zoom, 'rgba(251, 113, 133, 0.98)', 'rgba(127, 29, 29, 0.92)', 'baseAlert');
    }
  }
  const offEnemies = [];
  for (const sn of world.snakes || []) {
    if (!sn || sn.dead || sn.id === world.localSnakeId) continue;
    if (sn.team === myTeam) continue;
    if (world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
    const sx = CANVAS_W * 0.5 + (sn.x - camX) * zoom;
    const sy = CANVAS_H * 0.5 + (sn.y - camY) * zoom;
    if (sx >= 24 && sx <= CANVAS_W - 24 && sy >= 24 && sy <= CANVAS_H - 24) continue;
    const d2 = (sn.x - camX) ** 2 + (sn.y - camY) ** 2;
    offEnemies.push({ sn, d2 });
  }
  offEnemies.sort((a, b) => a.d2 - b.d2);
  const limit = Math.min(2, offEnemies.length);
  for (let i = 0; i < limit; i++) {
    const sn = offEnemies[i].sn;
    drawRadarMarker(ctx, sn.x, sn.y, camX, camY, zoom, 'rgba(244, 63, 94, 0.88)', 'rgba(76, 5, 25, 0.86)', 'enemy');
  }
}

export function drawThumbZoneAlerts(ctx, world, myTeam, camX, camY, zoom, enabled = true) {
  if (!enabled || !world || world.state !== 'playing') return;
  const zones = THUMB_OCCLUSION_ZONES;
  if (!zones?.left || !zones?.right) return;

  const leftHits = [];
  const rightHits = [];
  const checkPoint = (wx, wy, weight = 1) => {
    const sx = CANVAS_W * 0.5 + (wx - camX) * zoom;
    const sy = CANVAS_H * 0.5 + (wy - camY) * zoom;
    if (sx < 10 || sx > CANVAS_W - 10 || sy < 10 || sy > CANVAS_H - 10) return;
    if (sx <= zones.left.xMax && sy >= zones.left.yMin) {
      leftHits.push({ sx, sy, weight });
    } else if (sx >= zones.right.xMin && sy >= zones.right.yMin) {
      rightHits.push({ sx, sy, weight });
    }
  };

  for (const sn of world.snakes || []) {
    if (!sn || sn.dead || sn.id === world.localSnakeId) continue;
    if (sn.team === myTeam) continue;
    if (world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
    checkPoint(sn.x, sn.y, 1);
  }
  for (const bz of world.blazeZones || []) {
    if (!bz) continue;
    const ownerTeam = Number.isInteger(bz.ownerTeam) ? bz.ownerTeam : world.getOwnerTeam?.(bz.owner);
    if (ownerTeam === myTeam) continue;
    checkPoint(bz.x, bz.y, 0.5);
  }

  const drawSideAlert = (hits, zone) => {
    if (hits.length === 0) return;
    const heroCount = hits.filter((h) => h.weight >= 1).length;
    const label = heroCount > 0 ? `⚠ 盲区敌×${heroCount}` : `⚠ 盲区雷×${hits.length}`;
    const pulse = 0.55 + 0.45 * Math.sin((world.elapsed || 0) * 11);
    const pw = 114;
    const ph = 24;
    const ax = zone.alertX;
    const ay = Math.min(zone.alertY, zone.yMin - 24);
    const targetSx = clamp(hits[0].sx, ax - 36, ax + 36);

    ctx.save();
    ctx.fillStyle = `rgba(127, 29, 29, ${(0.78 + pulse * 0.14).toFixed(2)})`;
    ctx.strokeStyle = heroCount > 0 ? '#fda4af' : '#fbbf24';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, ax - pw * 0.5, ay - ph * 0.5, pw, ph, 12);
    ctx.fill();
    ctx.stroke();

    // Downward chevron pointing toward occluded threat under finger
    ctx.fillStyle = heroCount > 0 ? '#fda4af' : '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(targetSx, ay + ph * 0.5 + 8);
    ctx.lineTo(targetSx - 6, ay + ph * 0.5);
    ctx.lineTo(targetSx + 6, ay + ph * 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff1f2';
    ctx.font = '800 11.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, ax, ay + 0.5);
    ctx.restore();
  };

  drawSideAlert(leftHits, zones.left);
  drawSideAlert(rightHits, zones.right);
}

export function drawCameraPeekBadge(ctx, world, topBarClearance = 84) {
  if (!world?._camPeek?.active) return;
  ctx.save();
  const w = 186;
  const h = 24;
  const x = CANVAS_W * 0.5 - w * 0.5;
  const y = Math.max(76, Math.round((topBarClearance || 76) + 12));
  ctx.fillStyle = 'rgba(7, 16, 28, 0.86)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
  ctx.lineWidth = 1.4;
  roundRectPath(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#bae6fd';
  ctx.font = '700 11.5px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('👁️ 侦察小地图 · 松手回位', CANVAS_W * 0.5, y + h * 0.5);
  ctx.restore();
}

function paintMinimap(ctx, world, myTeam, camLeft, camTop, viewW, viewH, mmW, mmH) {
  const sx = mmW / WORLD_W;
  const sy = mmH / WORLD_H;

  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 22, 0.86)';
  roundRectPath(ctx, 0, 0, mmW, mmH, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(226, 168, 75, 0.44)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  roundRectPath(ctx, 0, 0, mmW, mmH, 10);
  ctx.clip();

  // Canyon Mid-Lane & Anti-diagonal River strip on square minimap
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(200 * sx, (WORLD_H - 200) * sy);
  ctx.lineTo((WORLD_W - 200) * sx, 200 * sy);
  ctx.moveTo(200 * sx, (WORLD_H - 200) * sy);
  ctx.lineTo(200 * sx, 200 * sy);
  ctx.lineTo((WORLD_W - 200) * sx, 200 * sy);
  ctx.moveTo(200 * sx, (WORLD_H - 200) * sy);
  ctx.lineTo((WORLD_W - 200) * sx, (WORLD_H - 200) * sy);
  ctx.lineTo((WORLD_W - 200) * sx, 200 * sy);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(34, 211, 238, 0.22)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(mmW, mmH);
  ctx.stroke();

  // Fountains in corners
  for (const f of world.fountains || ARENA_FOUNTAINS) {
    const isBlue = f.team === TEAM_BLUE;
    ctx.fillStyle = isBlue ? 'rgba(56, 189, 248, 0.24)' : 'rgba(244, 63, 94, 0.24)';
    ctx.beginPath();
    ctx.arc(f.x * sx, f.y * sy, Math.max(5.5, (f.r || 140) * sx), 0, Math.PI * 2);
    ctx.fill();
  }

  // Capsule Wall terrain barriers
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
  for (const obs of world.obstacles || ARENA_OBSTACLES) {
    const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
    const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
    const x2 = Number.isFinite(obs.x2) ? obs.x2 : x1;
    const y2 = Number.isFinite(obs.y2) ? obs.y2 : y1;
    ctx.lineWidth = Math.max(2.6, (obs.r || 32) * 2 * sx);
    ctx.beginPath();
    ctx.moveTo(x1 * sx, y1 * sy);
    ctx.lineTo(x2 * sx, y2 * sy);
    ctx.stroke();
  }
  ctx.restore();

  // Structures: Bases & Turrets with live HP ring
  const structs = world.structures?.length ? world.structures : [...(ARENA_BASES || []), ...(ARENA_TURRETS || [])];
  for (const st of structs) {
    if (!st) continue;
    const isBlue = st.team === TEAM_BLUE;
    const col = st.destroyed ? 'rgba(100, 116, 139, 0.45)' : (isBlue ? '#38bdf8' : '#fb7185');
    const stX = st.x * sx;
    const stY = st.y * sy;
    const stR = st.kind === 'base' ? 5.2 : 3.6;
    const isAlert = !st.destroyed && (st.combatDelay || 0) > 2.5;
    if (isAlert) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(stX, stY, stR + 3.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = col;
    if (st.kind === 'base') {
      ctx.beginPath();
      ctx.moveTo(stX, stY - stR);
      ctx.lineTo(stX + stR, stY);
      ctx.lineTo(stX, stY + stR);
      ctx.lineTo(stX - stR, stY);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(stX - stR * 0.85, stY - stR * 0.85, stR * 1.7, stR * 1.7);
    }
    if (!st.destroyed && (st.hp ?? st.maxHp) < st.maxHp) {
      const hpFrac = Math.max(0.08, (st.hp || 0) / Math.max(1, st.maxHp || 100));
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(stX, stY, stR + 1.8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hpFrac);
      ctx.stroke();
    }
  }

  // Neutral Buff & River Boss camps (with Boss countdown digits while dead)
  for (const camp of world.neutrals || ARENA_NEUTRAL_CAMPS) {
    if (!camp) continue;
    const cx = camp.x * sx;
    const cy = camp.y * sy;
    const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
    if (!camp.alive) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, isBoss ? 4.2 : 2.3, 0, Math.PI * 2);
      ctx.stroke();
      if (isBoss && (camp.respawnTimer || 0) > 0) {
        ctx.font = '700 7.5px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = camp.color || '#f59e0b';
        ctx.fillText(String(Math.ceil(camp.respawnTimer)), cx, cy + 0.5);
      }
    } else {
      ctx.fillStyle = camp.color || '#f59e0b';
      ctx.beginPath();
      ctx.arc(cx, cy, isBoss ? 3.8 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      if (isBoss) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }
  }

  const vx = Math.max(0, camLeft * sx);
  const vy = Math.max(0, camTop * sy);
  const vw = Math.min(mmW - vx, viewW * sx);
  const vh = Math.min(mmH - vy, viewH * sy);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.fillRect(vx, vy, vw, vh);
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.46)';
  ctx.lineWidth = 1;
  ctx.strokeRect(vx, vy, vw, vh);

  // Mecha field supply pods & wreckage cores
  for (const orb of world.energyOrbs || []) {
    const kind = orb.kind || (orb.isDrop ? 'salvage' : 'repair');
    const col = orb.color || MECHA_PICKUP_TYPES[kind]?.color || (orb.isDrop ? '#f59e0b' : '#7dd3fc');
    const ox = orb.x * sx;
    const oy = orb.y * sy;
    ctx.fillStyle = col;
    if (orb.isDrop || kind === 'salvage') {
      ctx.beginPath();
      ctx.arc(ox, oy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(ox - 1.8, oy - 1.8, 3.6, 3.6);
    }
  }

  for (const ring of world.boostRings || []) {
    if ((ring.cd || 0) > 0) continue;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(ring.x * sx, ring.y * sy, 2.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (world.portals && world.portals.length === 2) {
    const [p0, p1] = world.portals;
    ctx.save();
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(p0.x * sx, p0.y * sy);
    ctx.lineTo(p1.x * sx, p1.y * sy);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of world.portals) {
      ctx.fillStyle = p.cd > 0 ? 'rgba(148, 163, 184, 0.45)' : (p.color === '#22d3ee' ? '#22d3ee' : '#f59e0b');
      ctx.beginPath();
      ctx.arc(p.x * sx, p.y * sy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (world.meteorEvent) {
    const me = world.meteorEvent;
    const mp = 0.5 + 0.5 * Math.sin((world.elapsed || 0) * 14);
    ctx.fillStyle = `rgba(253, 224, 71, ${0.65 + mp * 0.35})`;
    ctx.beginPath();
    ctx.arc(me.x * sx, me.y * sy, 3.8 + mp * 2.0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (Array.isArray(world.minimapPings)) {
    for (const mp of world.minimapPings) {
      if (!mp || mp.life <= 0) continue;
      const prog = 1 - Math.max(0, Math.min(1, mp.life / (mp.maxLife || 1.4)));
      const rad = 3 + prog * (mp.maxRadius || 24) * 0.55;
      ctx.save();
      ctx.globalAlpha = Math.max(0.05, 1 - prog);
      ctx.strokeStyle = mp.color || '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(mp.x * sx, mp.y * sy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  for (const b of world.bushes || ARENA_BUSHES) {
    const br = Math.max(3.8, (b.r || 85) * sx);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
    ctx.beginPath();
    ctx.arc(b.x * sx, b.y * sy, br, 0, Math.PI * 2);
    ctx.fill();
  }

  let local = null;
  for (const sn of world.snakes || []) {
    if (!sn) continue;
    if (sn.dead) {
      if (sn.id === world.localSnakeId) local = sn;
      const dx = sn.x * sx;
      const dy = sn.y * sy;
      ctx.strokeStyle = sn.team === myTeam ? 'rgba(56, 189, 248, 0.55)' : 'rgba(251, 113, 133, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(dx - 2.4, dy - 2.4);
      ctx.lineTo(dx + 2.4, dy + 2.4);
      ctx.moveTo(dx + 2.4, dy - 2.4);
      ctx.lineTo(dx - 2.4, dy + 2.4);
      ctx.stroke();
      continue;
    }
    if (sn.id === world.localSnakeId) {
      local = sn;
      continue;
    }
    const isAlly = sn.team === myTeam;
    if (!isAlly && world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
    const ex = sn.x * sx;
    const ey = sn.y * sy;
    const eAng = sn.angle || 0;
    ctx.strokeStyle = isAlly ? '#bae6fd' : '#fda4af';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex + Math.cos(eAng) * 7.5, ey + Math.sin(eAng) * 7.5);
    ctx.stroke();

    ctx.fillStyle = isAlly ? '#38bdf8' : '#f43f5e';
    ctx.beginPath();
    ctx.arc(ex, ey, sn.kind !== 'bot' ? 4.4 : 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }

  if (local && !local.dead) {
    const pulse = 0.5 + 0.5 * Math.sin((world.elapsed || 0) * 6);
    const px = local.x * sx;
    const py = local.y * sy;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, 16, local.angle - 0.36, local.angle + 0.36);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = `rgba(226, 168, 75, ${0.34 + pulse * 0.26})`;
    ctx.beginPath();
    ctx.arc(px, py, 7.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(local.angle || 0);
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(6.2, 0);
    ctx.lineTo(-4.0, -4.0);
    ctx.lineTo(-2.0, 0);
    ctx.lineTo(-4.0, 4.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Top legend header
  ctx.fillStyle = 'rgba(7, 12, 22, 0.88)';
  ctx.fillRect(0, 0, mmW, 15);
  ctx.font = '700 8.5px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fde047';
  ctx.fillText('▲我', 6, 7.5);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('●友', 32, 7.5);
  ctx.fillStyle = '#fb7185';
  ctx.fillText('●敌', 57, 7.5);
  ctx.fillStyle = '#e2a84b';
  ctx.textAlign = 'right';
  ctx.fillText('峡谷图', mmW - 6, 7.5);

  const tk = 9;
  ctx.strokeStyle = 'rgba(226, 168, 75, 0.88)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(1, tk); ctx.lineTo(1, 1); ctx.lineTo(tk, 1);
  ctx.moveTo(mmW - tk, 1); ctx.lineTo(mmW - 1, 1); ctx.lineTo(mmW - 1, tk);
  ctx.moveTo(1, mmH - tk); ctx.lineTo(1, mmH - 1); ctx.lineTo(tk, mmH - 1);
  ctx.moveTo(mmW - tk, mmH - 1); ctx.lineTo(mmW - 1, mmH - 1); ctx.lineTo(mmW - 1, mmH - tk);
  ctx.stroke();

  ctx.restore();
}

export function drawMinimap(ctx, rendererState, world, myTeam, camLeft, camTop, viewW, viewH, topBarClearance = 16) {
  const mmSize = topBarClearance > 96 ? 124 : 154;
  const mx = 14;
  const my = topBarClearance > 96 ? Math.min(76, Math.round(topBarClearance - 48)) : 12;
  rendererState.minimapRect.x = mx;
  rendererState.minimapRect.y = my;
  rendererState.minimapRect.w = mmSize;
  rendererState.minimapRect.h = mmSize;

  if (typeof document !== 'undefined' && document.createElement) {
    if (!rendererState.minimapCanvas || rendererState.minimapCanvas.width !== mmSize * 2) {
      const mc = document.createElement('canvas');
      mc.width = mmSize * 2;
      mc.height = mmSize * 2;
      rendererState.minimapCanvas = mc;
      rendererState.minimapCtx = mc.getContext('2d');
    }
    const mctx = rendererState.minimapCtx;
    if (mctx) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (rendererState.minimapLastMs < 0 || (now - rendererState.minimapLastMs) >= 80 || (world.elapsed || 0) < 0.1) {
        rendererState.minimapLastMs = now;
        mctx.setTransform(2, 0, 0, 2, 0, 0);
        mctx.clearRect(0, 0, mmSize, mmSize);
        paintMinimap(mctx, world, myTeam, camLeft, camTop, viewW, viewH, mmSize, mmSize);
      }
      ctx.drawImage(rendererState.minimapCanvas, mx, my, mmSize, mmSize);
      return;
    }
  }

  ctx.save();
  ctx.translate(mx, my);
  paintMinimap(ctx, world, myTeam, camLeft, camTop, viewW, viewH, mmSize, mmSize);
  ctx.restore();
}

export function drawActiveSkillsHUD(ctx, world, localSnake) {
  if (world.state !== 'playing' || !localSnake || localSnake.dead) return;
  let activeCount = 0;
  for (let i = 0; i < ACTIVE_SKILL_SPECS.length; i++) {
    const [, key] = ACTIVE_SKILL_SPECS[i];
    if ((localSnake[key] || 0) > 0) activeCount++;
  }
  const recoverRem = localSnake.recoverTimer || 0;
  if (recoverRem > 0) activeCount++;
  const woundRem = localSnake.woundTimer || 0;
  if (woundRem > 0) activeCount++;
  const odRem = localSnake.overdriveTimer || 0;
  if (odRem > 0) activeCount++;
  const coolRem = localSnake.coolantTimer || 0;
  if (coolRem > 0) activeCount++;
  const blueRem = localSnake.blueBuffTimer || 0;
  if (blueRem > 0) activeCount++;
  const redRem = localSnake.redBuffTimer || 0;
  if (redRem > 0) activeCount++;
  const tyrantRem = localSnake.tyrantBuffTimer || 0;
  if (tyrantRem > 0) activeCount++;
  const overlordRem = localSnake.overlordBuffTimer || 0;
  if (overlordRem > 0) activeCount++;
  if (activeCount === 0) return;

  const pillW = 120;
  const pillH = 26;
  const gap = 8;
  const totalW = activeCount * pillW + (activeCount - 1) * gap;
  let x = Math.round(CANVAS_W * 0.5 - totalW * 0.5);
  const y = CANVAS_H - 178;

  ctx.save();
  const drawPill = (icon, name, rem, duration, color, glow) => {
    const ratio = clamp(rem / Math.max(0.5, duration || 6), 0, 1);
    ctx.fillStyle = 'rgba(7, 12, 22, 0.82)';
    roundRectPath(ctx, x, y, pillW, pillH, 8);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = glow || color;
    roundRectPath(ctx, x + 6, y + pillH - 4.5, (pillW - 12) * ratio, 2.8, 1.4);
    ctx.fill();

    ctx.font = '700 11.5px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${icon} ${name}`, x + 7, y + 11.5);

    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.fillText(`${rem.toFixed(1)}s`, x + pillW - 7, y + 11.5);
    x += pillW + gap;
  };

  if (blueRem > 0) {
    drawPill('💙', '蓝BUFF', blueRem, 35, '#38bdf8', 'rgba(56, 189, 248, 0.88)');
  }
  if (redRem > 0) {
    drawPill('❤️', '红BUFF', redRem, 35, '#ef4444', 'rgba(239, 68, 68, 0.88)');
  }
  if (tyrantRem > 0) {
    drawPill('🐲', '暴君', tyrantRem, 40, '#f59e0b', 'rgba(245, 158, 11, 0.88)');
  }
  if (overlordRem > 0) {
    drawPill('👑', '主宰', overlordRem, 45, '#22d3ee', 'rgba(34, 211, 238, 0.88)');
  }
  if (recoverRem > 0) {
    drawPill('💚', '恢复', recoverRem, 3.5, '#4ade80', 'rgba(74, 222, 128, 0.85)');
  }
  if (woundRem > 0) {
    drawPill('🩸', '重伤', woundRem, 2.5, '#fb7185', 'rgba(251, 113, 133, 0.85)');
  }
  if (odRem > 0) {
    drawPill('🔥', '超载', odRem, MECHA_PICKUP_TYPES.overdrive.duration || 6.0, '#fb923c', 'rgba(249, 115, 22, 0.88)');
  }
  if (coolRem > 0) {
    drawPill('❄️', '散热', coolRem, MECHA_PICKUP_TYPES.coolant.duration || 5.0, '#eab308', 'rgba(234, 179, 8, 0.88)');
  }
  for (let i = 0; i < ACTIVE_SKILL_SPECS.length; i++) {
    const [id, key] = ACTIVE_SKILL_SPECS[i];
    const rem = localSnake[key] || 0;
    const meta = SKILL_TYPES[id];
    if (!(rem > 0) || !meta) continue;
    drawPill(meta.icon, meta.name, rem, meta.duration || 6, meta.color, meta.glow);
  }
  ctx.restore();
}

const _bannerWidthCache = new Map();

export function drawBanner(ctx, banner, topBarClearance = 16) {
  const fadeIn = Math.min(1, ((banner.maxLife || 2.6) - banner.life) * 6);
  const fadeOut = Math.min(1, banner.life * 2.2);
  const alpha = clamp(Math.min(fadeIn, fadeOut), 0, 1);
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '700 14px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let txtW = _bannerWidthCache.get(banner.text);
  if (txtW === undefined) {
    txtW = ctx.measureText(banner.text).width;
    if (_bannerWidthCache.size >= 64) _bannerWidthCache.clear();
    _bannerWidthCache.set(banner.text, txtW);
  }
  const w = Math.max(220, txtW + 36);
  const x = CANVAS_W * 0.5 - w * 0.5;
  const y = Math.max(84, Math.min(185, Math.round((topBarClearance || 76) + 18)));
  ctx.fillStyle = 'rgba(7, 16, 28, 0.88)';
  roundRectPath(ctx, x, y, w, 30, 15);
  ctx.fill();
  ctx.strokeStyle = banner.color || '#f0c05a';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = banner.color || '#f8fafc';
  ctx.fillText(banner.text, CANVAS_W * 0.5, y + 15.5);
  ctx.restore();
}

export function drawMultiplayerCanvasOverlay(ctx, world, mpView) {
  if (!mpView) return;
  if (mpView.phase === 'countdown') {
    ctx.save();
    ctx.fillStyle = '#07142188';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = '#f0c05a';
    ctx.font = '700 88px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.max(1, Math.ceil(mpView.countdown || 1))), 800, 455);
    ctx.font = '20px system-ui';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('全军出击 · 准备交锋', 800, 505);
    ctx.restore();
  }
}

export function drawRespawnOverlay(ctx, localSnake, elapsed = 0) {
  if (!localSnake || !localSnake.dead) return;
  const W = CANVAS_W;
  const H = CANVAS_H;
  const rem = Math.max(0, localSnake.respawnTimer || 0);
  const maxT = Math.max(0.5, localSnake.respawnMaxTimer || 6);
  const pct = Math.max(0, Math.min(1, 1 - rem / maxT));
  const isBlue = localSnake.team === TEAM_BLUE;
  const accent = isBlue ? '#38bdf8' : '#f43f5e';
  const glow = isBlue ? 'rgba(56, 189, 248, 0.42)' : 'rgba(244, 63, 94, 0.42)';

  ctx.save();
  ctx.fillStyle = 'rgba(2, 6, 23, 0.44)';
  ctx.fillRect(0, 0, W, H);

  const db = localSnake.deathBreakdown && localSnake.deathBreakdown.total > 0 ? localSnake.deathBreakdown : null;
  const cx = W * 0.5;
  const cy = H * 0.44;
  const cardW = Math.min(368, W - 40);
  const cardH = db ? 140 : 118;
  const x0 = cx - cardW * 0.5;
  const y0 = cy - cardH * 0.5;

  ctx.fillStyle = 'rgba(9, 16, 30, 0.90)';
  ctx.strokeStyle = glow;
  ctx.lineWidth = 1.6;
  roundRectPath(ctx, x0, y0, cardW, cardH, 16);
  ctx.fill();
  ctx.stroke();

  const ringX = x0 + 54;
  const ringY = db ? cy - 8 : cy;
  const ringR = 29;
  ctx.beginPath();
  ctx.arc(ringX, ringY, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(ringX, ringY, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * pct);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 18px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rem.toFixed(1), ringX, ringY + 1);

  const textTop = db ? cy - 28 : cy - 20;
  ctx.textAlign = 'left';
  ctx.fillStyle = accent;
  ctx.font = '800 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('核心毁损 · 泉水重构中', x0 + 98, textTop);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  const pulse = '.'.repeat(1 + Math.floor(elapsed * 2.5) % 3);
  const killerAttr = localSnake.deathKillerName
    ? `遭 ${localSnake.deathKillerName} 击败 · 泉水重构${pulse}`
    : `将在${isBlue ? '蓝方' : '红方'}泉水满血返场${pulse}`;
  ctx.fillText(killerAttr, x0 + 98, textTop + 25);

  const barX = x0 + 98;
  const barY = textTop + 45;
  const barW = cardW - 118;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
  roundRectPath(ctx, barX, barY, barW, 5, 3);
  ctx.fill();
  ctx.fillStyle = accent;
  roundRectPath(ctx, barX, barY, Math.max(4, barW * pct), 5, 3);
  ctx.fill();

  if (db) {
    const dbY = y0 + cardH - 30;
    const segW = cardW - 36;
    const segX = x0 + 18;
    const wBasic = Math.round((db.basicPct / 100) * segW);
    const wSkill = Math.round((db.skillPct / 100) * segW);
    const wEnv = Math.max(0, segW - wBasic - wSkill);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(segX, dbY, segW, 5);
    if (wBasic > 0) {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(segX, dbY, wBasic, 5);
    }
    if (wSkill > 0) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(segX + wBasic, dbY, wSkill, 5);
    }
    if (wEnv > 0) {
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(segX + wBasic + wSkill, dbY, wEnv, 5);
    }
    ctx.font = '600 10px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`承伤 ${db.total}:  普攻 ${db.basicPct}% · 技能 ${db.skillPct}% · 塔野 ${db.envPct}%`, segX, dbY + 15);
  }
  ctx.restore();
}

export function drawScreenVignette(ctx, world, localSnake, sprites = null) {
  if (!localSnake || world.state !== 'playing') return;
  const maxHp = localSnake.maxHp || 170;
  const hpRatio = maxHp > 0 ? (localSnake.hp ?? maxHp) / maxHp : 1;
  const lowHp = hpRatio > 0 && hpRatio <= 0.32;
  const hitFlash = Math.min(1, (localSnake.hitFlashTimer || 0) / 0.24);
  const recovering = (localSnake.recoverTimer || 0) > 0;
  if (!lowHp && hitFlash <= 0.02 && !recovering) return;

  const t = world.elapsed || 0;
  const useDanger = lowHp || hitFlash > 0.02;
  const pulse = 0.5 + 0.5 * Math.sin(t * (lowHp ? 7.5 : 4.2));
  const alpha = useDanger
    ? Math.max(lowHp ? (0.14 + pulse * 0.14) : 0, hitFlash * 0.22)
    : (0.07 + pulse * 0.06);
  const sprite = sprites?.getVignetteSprite?.(useDanger ? 'lowhp' : 'recover');

  ctx.save();
  if (sprite) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, 0, 0, CANVAS_W, CANVAS_H);
    ctx.restore();
    return;
  }

  const color = useDanger
    ? `rgba(244, 63, 94, ${alpha.toFixed(3)})`
    : `rgba(34, 197, 94, ${alpha.toFixed(3)})`;
  const grad = ctx.createRadialGradient(
    CANVAS_W * 0.5,
    CANVAS_H * 0.5,
    Math.min(CANVAS_W, CANVAS_H) * 0.36,
    CANVAS_W * 0.5,
    CANVAS_H * 0.5,
    CANVAS_W * 0.62
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(1, color);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.restore();
}
