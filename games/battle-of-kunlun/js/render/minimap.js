import { portalAt, canTravel } from '../core/battle-guide.js';
import { teamPalette } from '../core/roster.js';
import {
  RIVER_BANKS,
  LANE_PATHS,
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  CANVAS_W,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { drawFang } from './space.js';
import { roundRectPath } from './nameplate.js';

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

  ctx.strokeStyle = 'rgba(181, 210, 212, 0.2)';
  ctx.lineWidth = 176 * sx;
  ctx.beginPath();
  for (const path of Object.values(LANE_PATHS)) {
    ctx.moveTo(path[0].x * sx, path[0].y * sy);
    for (const p of path) ctx.lineTo(p.x * sx, p.y * sy);
  }
  ctx.stroke();

  ctx.lineCap = 'round';
  ctx.fillStyle = 'rgba(34, 211, 218, 0.34)';
  ctx.beginPath();
  for (const p of RIVER_BANKS) ctx.lineTo(p.x * sx, p.y * sy);
  ctx.fill();

  for (const f of world.fountains || ARENA_FOUNTAINS) {
    const col = teamPalette(f.team, myTeam).color;
    ctx.fillStyle = col + '40';
    ctx.beginPath();
    ctx.arc(f.x * sx, f.y * sy, Math.max(5.5, (f.r || 140) * sx), 0, Math.PI * 2);
    ctx.fill();
    const cornerX = f.team === 0 ? 0 : mmW;
    const cornerY = f.team === 0 ? mmH : 0;
    const startA = f.team === 0 ? -Math.PI * 0.48 : Math.PI * 0.52;
    const endA = f.team === 0 ? -Math.PI * 0.02 : Math.PI * 0.98;
    ctx.strokeStyle = col + '4a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cornerX, cornerY, 960 * sx, startA, endA);
    ctx.stroke();
  }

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

  if (world.sightMask) {
    ctx.save();
    ctx.globalAlpha = .68;
    ctx.drawImage(world.sightMask, 0, 0, mmW, mmH);
    ctx.restore();
  }
  const structs = world.structures?.length ? world.structures : [...(ARENA_BASES || []), ...(ARENA_TURRETS || [])];
  for (const st of structs) {
    if (!st) continue;
    const col = st.destroyed ? 'rgba(100, 116, 139, 0.45)' : teamPalette(st.team, myTeam).color;
    const stX = st.x * sx;
    const stY = st.y * sy;
    const stR = st.kind === 'base' ? 5.2 : st.role === 'inner' ? 4.2 : 3.5;
    const isAlert = !st.destroyed && st.underAttackCd > 0;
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
    } else if (st.role === 'outer') {
      ctx.beginPath();
      ctx.arc(stX, stY, stR, 0, Math.PI * 2);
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

  for (const camp of world.neutrals || ARENA_NEUTRAL_CAMPS) {
    if (!camp) continue;
    const hx = (camp.homeX ?? camp.x) * sx;
    const hy = (camp.homeY ?? camp.y) * sy;
    const cx = camp.x * sx;
    const cy = camp.y * sy;
    ctx.strokeStyle = (camp.color || '#f5d996') + '30';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(hx, hy, Math.max(3.6, (camp.isBoss ? 156 : 104) * sx), 0, Math.PI * 2);
    ctx.stroke();
    if (camp.isBoss) {
      // A four-point star cannot be mistaken for an allied player, even
      // when the cyan boss moves to the near end of the opposite view.
      const r = Math.max(7, mmW * .05);
      ctx.beginPath();
      if (camp.dropTime > 0) {
        ctx.arc(hx, hy, r + 2, 0, Math.PI * 2);
        ctx.fillStyle = '#33261b';
        ctx.fill();
        ctx.strokeStyle = '#ffe397';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        drawFang(ctx, hx, hy, r / 27);
      } else if (camp.alive) {
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          const reach = i % 2 ? r * .46 : r;
          ctx.lineTo(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
        }
        ctx.closePath();
        ctx.fillStyle = camp.color;
        ctx.strokeStyle = '#071923';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fill();
        ctx.strokeStyle = camp.accent;
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = '#071923';
        ctx.fill();
        ctx.strokeStyle = camp.color;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.font = '700 ' + Math.round(r * 1.2) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = camp.accent;
        ctx.fillText(String(Math.ceil(camp.respawnTimer ?? camp.firstSpawn)), cx, cy, r * 1.7);
      }
    } else if (camp.obscured) {
      ctx.fillStyle = '#bcd8d9a0';
      ctx.fillRect(hx - 1.25, hy - 1.25, 2.5, 2.5);
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
      if (camp.alive) {
        ctx.fillStyle = camp.color;
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1;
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

  if (world.portals && world.portals.length === 2) {
    const [p0, p1] = world.portals;
    const pilot = world.mechs?.find(m => m.id === world.localMechId);
    const entry = portalAt(world, pilot);
    const exit = canTravel(pilot, entry) && world.portals[1 - entry.id];
    ctx.save();
    ctx.strokeStyle = exit ? exit.color : '#ffe3a854';
    ctx.lineWidth = exit ? 2 : 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(p0.x * sx, p0.y * sy);
    ctx.lineTo(p1.x * sx, p1.y * sy);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of world.portals) {
      const x = p.x * sx, y = p.y * sy, r = p === exit ? 6 : 4;
      ctx.fillStyle = p.cd > 0 ? '#94a3b8a8' : p.color;
      ctx.strokeStyle = p === exit ? '#ffffdc' : '#083040';
      ctx.lineWidth = p === exit ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, y - r); ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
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

  for (const unit of world.minions || []) {
    if (!unit.alive) continue;
    ctx.fillStyle = teamPalette(unit.team, myTeam).color;
    ctx.fillRect(unit.x * sx - 1.5, unit.y * sy - 1.5, 3, 3);
  }
  let local = null;
  for (const sn of world.mechs || []) {
    if (!sn) continue;
    if (sn.dead) {
      if (sn.id === world.localMechId) local = sn;
      const dx = sn.x * sx;
      const dy = sn.y * sy;
      ctx.strokeStyle = teamPalette(sn.team, myTeam).color + '91';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(dx - 2.4, dy - 2.4);
      ctx.lineTo(dx + 2.4, dy + 2.4);
      ctx.moveTo(dx + 2.4, dy - 2.4);
      ctx.lineTo(dx - 2.4, dy + 2.4);
      ctx.stroke();
      continue;
    }
    if (sn.overlordBuffTimer > 0 && (sn.team === myTeam || !world.isMechStealthedFrom?.(sn, myTeam))) {
      ctx.strokeStyle = '#ffe397';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sn.x * sx, sn.y * sy, 8, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (sn.id === world.localMechId) {
      local = sn;
      continue;
    }
    const isAlly = sn.team === myTeam;
    if (!isAlly && world.isMechStealthedFrom?.(sn, myTeam)) continue;
    const ex = sn.x * sx;
    const ey = sn.y * sy;
    const eAng = sn.angle || 0;
    ctx.strokeStyle = teamPalette(sn.team, myTeam).light;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex + Math.cos(eAng) * 7.5, ey + Math.sin(eAng) * 7.5);
    ctx.stroke();

    // The roof colours and score are fixed across both views. Shapes
    // indicate allegiance, including when two players compare their maps.
    const size = sn.kind !== 'bot' ? 4.4 : 3.6;
    ctx.fillStyle = teamPalette(sn.team, myTeam).color;
    ctx.beginPath();
    if (isAlly) ctx.arc(ex, ey, size, 0, Math.PI * 2);
    else {
      ctx.moveTo(ex, ey + size * 1.27);
      ctx.lineTo(ex + size * 1.17, ey - size);
      ctx.lineTo(ex - size * 1.17, ey - size);
      ctx.closePath();
    }
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }

  if (local && !local.dead) {
    const pulse = 0.5 + 0.5 * Math.sin((world.elapsed || 0) * 6);
    const px = local.x * sx;
    const py = local.y * sy;
    ctx.fillStyle = 'rgba(255, 216, 107, 0.22)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, 16, local.angle - 0.36, local.angle + 0.36);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = `rgba(56, 189, 248, ${0.48 + pulse * 0.26})`;
    ctx.beginPath();
    ctx.arc(px, py, 7.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = teamPalette(myTeam, myTeam).light;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(local.angle || 0);
    ctx.scale(1.34, 1.34);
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

export function drawMinimap(ctx, rendererState, world, myTeam, camLeft, camTop, viewW, viewH, topBarClearance = 16, canvasW = CANVAS_W, uiScale = 1, slot = null) {
  const isPortrait = canvasW < 900;
  // Match the hit area to the drawing. A map scaled down to 55 CSS pixels
  // makes it hard to tell the local marker from a wave of soldiers.
  const compact = canvasW / uiScale < 780;
  const mmSize = Math.round(slot?.w ?? Math.max((compact ? 84 : 96) * uiScale, isPortrait ? 148 : topBarClearance > 96 ? 124 : 154));
  const mx = slot?.x ?? (isPortrait ? 14 : 18);
  const my = slot?.y ?? (isPortrait || canvasW / uiScale < 543
    ? Math.max(88, Math.round((topBarClearance || 96) + 6)) : Math.round(8 * uiScale));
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
      rendererState.minimapLastMs = -1;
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
