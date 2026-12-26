import { portalAt, canTravel } from '../core/battle-guide.js';
import { teamPalette } from '../core/roster.js';
import {
  BOSS_WARNING_SECONDS,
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
import { drawMapHeroes, drawViewport } from './map-markers.js';

const RADAR = 176;
const TACTICAL = 384;

// Terrain is public. Dim the stone on the radar, but keep both lips
// of a mountain pass readable on the larger map, even beyond sight.
function drawCover(ctx, world, sx, sy, detail) {
  ctx.save();
  ctx.lineCap = 'round';
  for (const wall of world.obstacles || ARENA_OBSTACLES) {
    const x1 = (wall.x1 ?? wall.x) * sx, y1 = (wall.y1 ?? wall.y) * sy;
    const x2 = (wall.x2 ?? wall.x) * sx, y2 = (wall.y2 ?? wall.y) * sy;
    const r = Math.max(1.3, (wall.r || 32) * sx);
    ctx.strokeStyle = detail ? '#344d5a' : '#709295';
    ctx.lineWidth = r * 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (detail) {
      ctx.strokeStyle = '#829fa9';
      ctx.lineWidth = r * 1.3;
      ctx.beginPath();
      ctx.moveTo(x1, y1 - r * .2);
      ctx.lineTo(x2, y2 - r * .2);
      ctx.stroke();
    }
  }
  if (detail) for (const bush of world.bushes || ARENA_BUSHES) {
    const x = bush.x * sx, y = bush.y * sy, r = (bush.r || 85) * sx;
    ctx.fillStyle = '#0c463c';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#76bc8c';
    ctx.beginPath();
    ctx.moveTo(x - r * .38, y + r * .45);
    ctx.lineTo(x - r * .58, y - r * .22);
    ctx.lineTo(x - r * .12, y + r * .03);
    ctx.lineTo(x, y - r * .6);
    ctx.lineTo(x + r * .17, y);
    ctx.lineTo(x + r * .59, y - r * .35);
    ctx.lineTo(x + r * .36, y + r * .45);
    ctx.fill();
  }
  ctx.restore();
}

function paintMinimap(ctx, world, myTeam, mmW, detail = false) {
  const mmH = mmW;
  const sx = mmW / WORLD_W;
  const sy = mmH / WORLD_H;

  ctx.save();
  ctx.fillStyle = '#102e33ed';
  roundRectPath(ctx, 0, 0, mmW, mmH, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(226, 168, 75, 0.44)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  roundRectPath(ctx, 0, 0, mmW, mmH, 10);
  ctx.clip();

  ctx.strokeStyle = '#84a79c94';
  ctx.lineWidth = 176 * sx;
  ctx.beginPath();
  for (const path of Object.values(LANE_PATHS)) {
    ctx.moveTo(path[0].x * sx, path[0].y * sy);
    for (const p of path) ctx.lineTo(p.x * sx, p.y * sy);
  }
  ctx.stroke();

  ctx.lineCap = 'round';
  ctx.fillStyle = '#258899d9';
  ctx.beginPath();
  for (const p of RIVER_BANKS) ctx.lineTo(p.x * sx, p.y * sy);
  ctx.fill();

  for (const f of world.fountains || ARENA_FOUNTAINS) {
    const col = teamPalette(f.team, myTeam).color;
    ctx.fillStyle = col + '40';
    ctx.beginPath();
    ctx.arc(f.x * sx, f.y * sy, Math.max(5.5, (f.r || 140) * sx), 0, Math.PI * 2);
    ctx.fill();
  }

  if (!detail) drawCover(ctx, world, sx, sy, false);
  if (world.sightMask) {
    ctx.save();
    ctx.globalAlpha = .71;
    ctx.drawImage(world.sightMask, 0, 0, mmW, mmH);
    ctx.restore();
  }
  if (detail) drawCover(ctx, world, sx, sy, true);
  const structs = world.structures?.length ? world.structures : [...(ARENA_BASES || []), ...(ARENA_TURRETS || [])];
  for (const st of structs) {
    if (!st) continue;
    const col = st.destroyed ? 'rgba(100, 116, 139, 0.45)' : teamPalette(st.team, myTeam).color;
    const stX = st.x * sx;
    const stY = st.y * sy;
    const stR = (st.kind === 'base' ? 7 : st.role === 'high' ? 6 : st.role === 'inner' ? 4.7 : 4.2) * (detail ? 1.8 : 1);
    ctx.fillStyle = col;
    ctx.beginPath();
    if (st.kind === 'base') {
      ctx.moveTo(stX, stY - stR);
      ctx.lineTo(stX + stR, stY);
      ctx.lineTo(stX, stY + stR);
      ctx.lineTo(stX - stR, stY);
    } else if (st.role === 'outer') {
      ctx.arc(stX, stY, stR, 0, Math.PI * 2);
    } else if (st.role === 'high') {
      ctx.moveTo(stX, stY - stR);
      ctx.lineTo(stX + stR, stY + stR * .75);
      ctx.lineTo(stX - stR, stY + stR * .75);
    } else {
      ctx.moveTo(stX - stR, stY - stR);
      ctx.lineTo(stX + stR, stY - stR);
      ctx.lineTo(stX + stR, stY + stR);
      ctx.lineTo(stX - stR, stY + stR);
    }
    ctx.closePath();
    ctx.strokeStyle = '#081923';
    ctx.lineWidth = 2.8;
    ctx.stroke();
    if (!st.destroyed) ctx.fill();
    if (!st.destroyed && st.kind === 'turret' && st.role === 'inner') {
      ctx.fillStyle = '#081923';
      ctx.fillRect(stX - stR * .38, stY - stR * .38, stR * .76, stR * .76);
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
      const r = detail ? 15 : 8.5;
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
        // A dim nest fills in the final seconds. Keep digits for the
        // larger board, where the two figures can actually be read.
        const left = camp.respawnTimer ?? camp.firstSpawn;
        ctx.arc(hx, hy, r, 0, Math.PI * 2);
        ctx.fillStyle = '#071923';
        ctx.fill();
        ctx.strokeStyle = camp.color + '99';
        ctx.lineWidth = detail ? 2 : 1.5;
        ctx.stroke();
        if (left <= BOSS_WARNING_SECONDS) {
          const start = -Math.PI / 2;
          const progress = Math.max(.04, 1 - left / BOSS_WARNING_SECONDS);
          ctx.beginPath();
          ctx.arc(hx, hy, r, start, start + 2 * Math.PI * progress);
          ctx.strokeStyle = camp.accent;
          ctx.lineWidth = 3.5;
          ctx.stroke();
        }
        if (detail) {
          ctx.font = '700 19px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = camp.accent;
          ctx.fillText(String(Math.ceil(left)), hx, hy, r * 1.7);
        }
      }
    } else if (camp.obscured) {
      ctx.fillStyle = '#bcd8d9a0';
      ctx.fillRect(hx - 1.25, hy - 1.25, 2.5, 2.5);
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, detail ? 4.5 : 2.6, 0, Math.PI * 2);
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

  if (world.portals && world.portals.length === 2) {
    const [p0, p1] = world.portals;
    const pilot = world.mechs?.find(m => m.id === world.localMechId);
    const entry = portalAt(world, pilot);
    const exit = canTravel(pilot, entry) && world.portals[1 - entry.id];
    ctx.save();
    if (exit || detail) {
      ctx.strokeStyle = exit ? exit.color : '#ffe3a872';
      ctx.lineWidth = exit ? 2 : 1.4;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(p0.x * sx, p0.y * sy);
      ctx.lineTo(p1.x * sx, p1.y * sy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const p of world.portals) {
      const x = p.x * sx, y = p.y * sy, r = (p === exit ? 6 : 4.2) * (detail ? 1.75 : 1);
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

  for (const unit of world.minions || []) {
    if (!unit.alive) continue;
    ctx.fillStyle = teamPalette(unit.team, myTeam).color;
    const r = detail ? 2 : 1.55;
    ctx.fillRect(unit.x * sx - r, unit.y * sy - r, 2 * r, 2 * r);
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

function drawContacts(ctx, world, myTeam, size, frame, peek, detail) {
  ctx.save();
  const sx = size / WORLD_W, sy = size / WORLD_H;
  drawViewport(ctx, frame, size, peek);
  drawMapHeroes(ctx, world, myTeam, size, detail);
  // Draw after the portraits so the wave hitting the building cannot
  // cover its warning. No animation is required to read this cue.
  for (const s of world.structures || []) {
    if (!s || s.destroyed || s.team !== myTeam || !(s.underAttackCd > 0)) continue;
    const radius = (s.kind === 'base' ? 15 : 12) * (detail ? 1.75 : 1);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * i / 2;
      ctx.moveTo(s.x * sx + Math.cos(a + .22) * radius, s.y * sy + Math.sin(a + .22) * radius);
      ctx.arc(s.x * sx, s.y * sy, radius, a + .22, a + Math.PI / 2 - .22);
    }
    ctx.strokeStyle = '#5e2608';
    ctx.lineWidth = 5.5;
    ctx.stroke();
    ctx.strokeStyle = '#ffcf56';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.restore();
}

// The cached terrain includes unit marks. Invalidate on contact changes,
// even when two enemy soldiers trade cover and the count stays the same.
// The guest receives serials, not the host's local minion ids.
function mapVisibility(world, team) {
  let key = String(team);
  for (const u of world.minions || []) {
    if (u.alive && u.team !== team) key += '/' + (u.serial ?? u.id);
  }
  key += ':';
  for (const c of world.neutrals || []) {
    if (c) key += c.obscured ? '?' : c.alive ? '+' : '-';
  }
  key += ':';
  for (const s of world.structures || []) {
    if (s) key += s.destroyed ? '-' : s.obscured ? '?' : s.underAttackCd > 0 ? '!' : '+';
  }
  return key;
}

export function drawMinimap(ctx, rendererState, world, myTeam, camLeft, camTop, viewW, viewH, topBarClearance = 16, canvasW = CANVAS_W, uiScale = 1, slot = null, tactical = null) {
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

  const frame = [camLeft, camTop, viewW, viewH];
  const peek = Boolean(world._camPeek?.active);
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  // Bypass the board throttle when a scout loses or gains contact.
  // Compare actor ids, not counts. Two opponents can trade cover at once.
  const visibility = mapVisibility(world, myTeam);
  const contacts = tactical && visibility + ':' + (world.mechs || []).filter(m => !m.dead).map(m => m.id).join(',');
  if (tactical && (tactical !== rendererState.board ||
      contacts !== rendererState.contacts || now - rendererState.boardMs >= 100)) {
    // A narrow screen can keep the scores open while the map is
    // hidden. Only a draw may mark these contacts as up to date.
    if (tactical.clientWidth) {
      rendererState.contacts = contacts;
      rendererState.board = tactical;
      rendererState.boardMs = now;
      const board = tactical.getContext('2d');
      const k = tactical.width / TACTICAL;
      board.setTransform(k, 0, 0, k, 0, 0);
      board.clearRect(0, 0, TACTICAL, TACTICAL);
      paintMinimap(board, world, myTeam, TACTICAL, true);
      drawContacts(board, world, myTeam, TACTICAL, frame, peek, true);
    } else rendererState.board = null;
  } else if (!tactical) rendererState.board = null;

  // Use a fixed map coordinate system. A 3x phone should draw the
  // same size markers as a desktop, regardless of canvas resolution.
  if (typeof document !== 'undefined' && document.createElement && !rendererState.minimapCanvas) {
    const mc = document.createElement('canvas');
    mc.width = mc.height = RADAR * 2;
    rendererState.minimapCanvas = mc;
    rendererState.minimapLastMs = -1;
    rendererState.minimapCtx = mc.getContext('2d');
  }
  ctx.save();
  ctx.translate(mx, my);
  ctx.scale(mmSize / RADAR, mmSize / RADAR);
  const mctx = rendererState.minimapCtx;
  if (mctx) {
    if (rendererState.minimapLastMs < 0 || now - rendererState.minimapLastMs >= 80 ||
        rendererState.visibility !== visibility || rendererState.lastPeek !== peek || (world.elapsed || 0) < .1) {
      rendererState.visibility = visibility;
      rendererState.minimapLastMs = now;
      rendererState.lastPeek = peek;
      mctx.setTransform(2, 0, 0, 2, 0, 0);
      mctx.clearRect(0, 0, RADAR, RADAR);
      paintMinimap(mctx, world, myTeam, RADAR);
    }
    ctx.drawImage(rendererState.minimapCanvas, 0, 0, RADAR, RADAR);
  } else {
    paintMinimap(ctx, world, myTeam, RADAR);
  }
  // The camera moves every frame even while the cached map is still.
  drawContacts(ctx, world, myTeam, RADAR, frame, peek, false);
  ctx.restore();
}
