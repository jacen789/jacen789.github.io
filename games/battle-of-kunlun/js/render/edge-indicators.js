import { laneWaypoint } from '../core/lanes.js';
import { GROUND_SCALE, teamPoint } from '../core/valley.js';
import { battleGoal } from '../core/battle-guide.js';
import { CANVAS_H, CANVAS_W, THUMB_OCCLUSION_ZONES } from '../core/constants.js';
import { clamp } from '../core/math.js';
import { roundRectPath } from './nameplate.js';

function pullClearOfHud(cx, cy, dx, dy, scale, hudBounds, pad = 22) {
  if (!Array.isArray(hudBounds) || hudBounds.length === 0) return scale;
  let s = scale;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < hudBounds.length; i++) {
      const b = hudBounds[i];
      if (!b || !(b.w > 0) || !(b.h > 0)) continue;
      const rx = cx + dx * s;
      const ry = cy + dy * s;
      const x0 = b.x - pad;
      const x1 = b.x + b.w + pad;
      const y0 = b.y - pad;
      const y1 = b.y + b.h + pad;
      if (rx <= x0 || rx >= x1 || ry <= y0 || ry >= y1) continue;
      let cand = 0;
      if (dx > 1 && cx < x0) cand = Math.max(cand, (x0 - cx) / dx);
      else if (dx < -1 && cx > x1) cand = Math.max(cand, (x1 - cx) / dx);
      if (dy > 1 && cy < y0) cand = Math.max(cand, (y0 - cy) / dy);
      else if (dy < -1 && cy > y1) cand = Math.max(cand, (y1 - cy) / dy);
      if (cand > 0 && cand < s) s = cand;
    }
  }
  return Math.max(64 / Math.max(1, Math.hypot(dx, dy)), s);
}

function drawRadarMarker(ctx, wx, wy, camX, camY, zoom, strokeColor, fillColor, kind = 'enemy', canvasW = CANVAS_W, canvasH = CANVAS_H, hudBounds = null) {
  const sx = canvasW * 0.5 + (wx - camX) * zoom;
  const sy = canvasH * 0.5 + (wy - camY) * zoom * GROUND_SCALE;
  if (sx >= 24 && sx <= canvasW - 24 && sy >= 24 && sy <= canvasH - 24) return;

  const margin = 44;
  const cxScreen = canvasW * 0.5;
  const cyScreen = canvasH * 0.5;
  const dx = sx - cxScreen;
  const dy = sy - cyScreen;
  const halfW = cxScreen - margin;
  const halfH = cyScreen - margin;
  const edgeScale = Math.min(halfW / Math.max(1, Math.abs(dx)), halfH / Math.max(1, Math.abs(dy)));
  const scale = pullClearOfHud(cxScreen, cyScreen, dx, dy, edgeScale, hudBounds);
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

  if (kind === 'boss') {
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

export function drawObjectiveCue(ctx, world, local, elapsed) {
  if (world._camPeek?.active || world.aiEnabled || world.state !== 'playing') return;
  const goal = battleGoal(world.structures, local, world);
  if (!goal || goal.wait) return;
  const target = goal.target;
  if (Math.hypot(target.x - local.x, target.y - local.y) < target.attackRange + 100) return;
  const next = laneWaypoint(local.worldActor ?? local, target.worldActor ?? target);
  const point = local.worldActor ? teamPoint(next.x, next.y, local.team) : next;
  const dx = point.x - local.x;
  const dy = point.y - local.y;
  const defensive = goal.target.team === local.team;
  ctx.save();
  ctx.translate(local.x, local.y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.translate(93 + 5 * Math.sin(4 * elapsed), 0);
  ctx.strokeStyle = defensive ? '#fb7185' : '#ffda7c';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  for (const x of [0, 11]) {
    ctx.globalAlpha = x === 0 ? .5 : .95;
    ctx.beginPath();
    ctx.moveTo(x, -9);
    ctx.lineTo(x + 8, 0);
    ctx.lineTo(x, 9);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawEdgeRadar(ctx, world, myTeam, camX, camY, zoom, canvasW = CANVAS_W, canvasH = CANVAS_H, hudBounds = null) {
  const structs = world.structures || [];
  for (let i = 0; i < structs.length; i++) {
    const s = structs[i];
    if (s && s.kind === 'base' && s.team === myTeam && !s.destroyed && (s.combatDelay || 0) > 2.5) {
      drawRadarMarker(ctx, s.x, s.y, camX, camY, zoom, 'rgba(251, 113, 133, 0.98)', 'rgba(127, 29, 29, 0.92)', 'baseAlert', canvasW, canvasH, hudBounds);
    }
  }
  const offEnemies = [];
  for (const sn of world.mechs || []) {
    if (!sn || sn.dead || sn.id === world.localMechId) continue;
    if (sn.team === myTeam) continue;
    if (world.isMechStealthedFrom?.(sn, myTeam)) continue;
    const sx = canvasW * 0.5 + (sn.x - camX) * zoom;
    const sy = canvasH * 0.5 + (sn.y - camY) * zoom * GROUND_SCALE;
    if (sx >= 24 && sx <= canvasW - 24 && sy >= 24 && sy <= canvasH - 24) continue;
    const d2 = (sn.x - camX) ** 2 + (sn.y - camY) ** 2;
    offEnemies.push({ sn, d2 });
  }
  offEnemies.sort((a, b) => a.d2 - b.d2);
  const limit = Math.min(2, offEnemies.length);
  for (let i = 0; i < limit; i++) {
    const sn = offEnemies[i].sn;
    drawRadarMarker(ctx, sn.x, sn.y, camX, camY, zoom, 'rgba(244, 63, 94, 0.88)', 'rgba(76, 5, 25, 0.86)', 'enemy', canvasW, canvasH, hudBounds);
  }
}

export function drawThumbZoneAlerts(ctx, world, myTeam, camX, camY, zoom, enabled = true, canvasW = CANVAS_W, canvasH = CANVAS_H) {
  if (!enabled || !world || world.state !== 'playing') return;
  const zones = THUMB_OCCLUSION_ZONES;
  if (!zones?.left || !zones?.right) return;
  const rx = canvasW / CANVAS_W;
  const ry = canvasH / CANVAS_H;

  const leftHits = [];
  const rightHits = [];
  const checkPoint = (wx, wy, weight = 1) => {
    const sx = canvasW * 0.5 + (wx - camX) * zoom;
    const sy = canvasH * 0.5 + (wy - camY) * zoom * GROUND_SCALE;
    if (sx < 10 || sx > canvasW - 10 || sy < 10 || sy > canvasH - 10) return;
    if (sx <= zones.left.xMax * rx && sy >= zones.left.yMin * ry) {
      leftHits.push({ sx, sy, weight });
    } else if (sx >= zones.right.xMin * rx && sy >= zones.right.yMin * ry) {
      rightHits.push({ sx, sy, weight });
    }
  };

  for (const sn of world.mechs || []) {
    if (!sn || sn.dead || sn.id === world.localMechId) continue;
    if (sn.team === myTeam) continue;
    if (world.isMechStealthedFrom?.(sn, myTeam)) continue;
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
    const ax = clamp(zone.alertX * rx, pw * 0.5 + 10, canvasW - pw * 0.5 - 10);
    const ay = Math.min(zone.alertY * ry, zone.yMin * ry - 24);
    const targetSx = clamp(hits[0].sx, ax - 36, ax + 36);

    ctx.save();
    ctx.fillStyle = `rgba(127, 29, 29, ${(0.78 + pulse * 0.14).toFixed(2)})`;
    ctx.strokeStyle = heroCount > 0 ? '#fda4af' : '#fbbf24';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, ax - pw * 0.5, ay - ph * 0.5, pw, ph, 12);
    ctx.fill();
    ctx.stroke();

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
