import { FORD_LIP } from '../core/river-current.js';
import { drawCurrents } from './river-current.js';
import { MOUNTAIN_PASSES, acrossPass } from '../core/mountain-passes.js';
import { STUBBLE, THICKET, leafCover, stubbleAt } from '../core/reeds.js';
import { exposedPieces } from '../core/stone-ford.js';
import { GULLY, POOL } from '../core/river-weather.js';
import { portalAt, canTravel } from '../core/battle-guide.js';
import { teamPalette } from '../core/roster.js';
import {
  BOSS_WARNING_SECONDS,
  EYE_HEIGHT,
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
import { drawLairMark } from './lair-marks.js';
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
      ctx.strokeStyle = wall.height < EYE_HEIGHT ? '#f0d89a' : '#829fa9';
      ctx.lineWidth = r * 1.3;
      ctx.beginPath();
      ctx.moveTo(x1, y1 - r * .2);
      ctx.lineTo(x2, y2 - r * .2);
      ctx.stroke();
    }
  }
  if (detail || world.openPasses) for (const pass of MOUNTAIN_PASSES) {
    if (world.openPasses & pass.bit) {
      ctx.fillStyle = '#ffcf74';
      for (const s of [-1, 1]) {
        const lip = acrossPass(pass, 0, s * 77);
        const x = lip.x * sx, y = lip.y * sy;
        if (!detail) {
          ctx.fillStyle = '#372712';
          ctx.fillRect(x - 1.9, y - 1.9, 3.8, 3.8);
          ctx.fillStyle = '#ffcf74';
        }
        ctx.fillRect(x - 1.25, y - 1.25, 2.5, 2.5);
      }
    } else if (detail) {
      const a = acrossPass(pass, -31), b = acrossPass(pass, 31);
      ctx.strokeStyle = '#ffd792';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(a.x * sx, a.y * sy);
      ctx.lineTo(b.x * sx, b.y * sy);
      ctx.stroke();
    }
  }
  if (!detail) for (const zone of world.zones || []) {
    if (zone.artId !== STUBBLE.id || !(zone.life > 0)) continue;
    const x = zone.x * sx, y = zone.y * sy;
    ctx.beginPath();
    ctx.moveTo(x - 1.8, y + 2.2);
    ctx.lineTo(x + 1.8, y - 2.2);
    ctx.strokeStyle = '#3b201c';
    ctx.lineWidth = 3.6;
    ctx.stroke();
    ctx.strokeStyle = '#ff9c70';
    ctx.lineWidth = 1.7;
    ctx.stroke();
  }
  if (detail) for (const bush of world.bushes || ARENA_BUSHES) {
    const x = bush.x * sx, y = bush.y * sy, r = (bush.r || 85) * sx;
    if (stubbleAt(world, bush)) {
      ctx.fillStyle = '#4f3934';
      ctx.fillRect(x - r * .69, y - r * .37, r * 1.38, r * .74);
      ctx.fillStyle = '#e3a569';
      for (const dx of [-.37, 0, .37]) ctx.fillRect(x + r * dx - .8, y - r * .25, 1.6, r * .44);
      continue;
    }
    if (leafCover(world, bush) < THICKET) continue;
    ctx.fillStyle = bush.wood ? '#19482b' : '#0c463c';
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

function paintMinimap(ctx, world, myTeam, mmW, detail, highContrast) {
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

  if (world.dryBanks) {
    ctx.save();
    ctx.clip();
    ctx.translate(mmW / 2, mmH / 2);
    ctx.rotate(Math.PI / 4);
    const lip = world.dryBanks === 3 ? 0 : FORD_LIP * sx;
    ctx.fillStyle = '#c7ad7f';
    if (world.dryBanks & 1) ctx.fillRect(-mmW, -mmH, mmW - lip, mmH * 2);
    if (world.dryBanks & 2) ctx.fillRect(lip, -mmH, mmW, mmH * 2);
    ctx.restore();
  }
  if (world.weather?.level > 0) {
    ctx.save();
    ctx.scale(sx, sy);
    drawCurrents(ctx, world, null, detail);
    ctx.restore();
  }

  // Only the large board can resolve the gully. Show the natural
  // waterline, never a private skill or a fish hidden from view.
  if (detail && world.weather) {
    const level = world.weather.level;
    for (const side of [1, -1]) {
      for (const rim of exposedPieces(world, side)) {
        if (!rim.length) continue;
        ctx.fillStyle = '#e8d7a6';
        ctx.beginPath();
        for (const p of rim) ctx.lineTo(p.x * sx, p.y * sy);
        ctx.fill();
      }
      const x = side > 0 ? POOL.x : WORLD_W - POOL.x;
      const y = side > 0 ? POOL.y : WORLD_H - POOL.y;
      if (level > 0) {
        ctx.beginPath();
        ctx.moveTo(x * sx, y * sy);
        ctx.lineTo((x + side * level * (GULLY.x - POOL.x)) * sx, (y + side * level * (GULLY.y - POOL.y)) * sy);
        ctx.lineWidth = 52 * sx;
        ctx.strokeStyle = '#57c5bf';
        ctx.stroke();
      }
      ctx.fillStyle = '#71ddd2';
      ctx.beginPath();
      ctx.ellipse(x * sx, y * sy, 60 * sx, 32 * sy, .2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (const f of world.fountains || ARENA_FOUNTAINS) {
    const col = teamPalette(f.team, myTeam, highContrast).color;
    ctx.fillStyle = col + '40';
    ctx.beginPath();
    ctx.arc(f.x * sx, f.y * sy, Math.max(5.5, (f.r || 140) * sx), 0, Math.PI * 2);
    ctx.fill();
  }

  drawCover(ctx, world, sx, sy, detail);
  const structs = world.structures?.length || world.practice?.roam || world.practice?.lookout ? world.structures : [...(ARENA_BASES || []), ...(ARENA_TURRETS || [])];
  for (const st of structs) {
    if (!st) continue;
    const col = st.destroyed ? 'rgba(100, 116, 139, 0.45)' : teamPalette(st.team, myTeam, highContrast).color;
    const stX = st.x * sx;
    const stY = st.y * sy;
    const stR = (st.kind === 'base' ? 7 : st.role === 'high' ? 6 : st.role === 'inner' ? 4.7 : 4.2) * (detail ? 1.8 : 1);
    ctx.fillStyle = col;
    ctx.beginPath();
    if (st.kind === 'base') {
      // Distinct from the diamond-shaped river portals even at radar size.
      ctx.moveTo(stX, stY - stR * 1.4);
      for (const [dx, dy] of [[.52, -.52], [.39, .16], [1.1, -.38], [.8, .6], [0, 1.05],
        [-.8, .6], [-1.1, -.38], [-.39, .16], [-.52, -.52]]) {
        ctx.lineTo(stX + stR * dx, stY + stR * dy);
      }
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
    if (!st.destroyed && !st.obscured && (st.hp ?? st.maxHp) < st.maxHp) {
      const hpFrac = Math.max(0.08, (st.hp || 0) / Math.max(1, st.maxHp || 100));
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(stX, stY, stR + 1.8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hpFrac);
      ctx.stroke();
    }
  }

  for (const camp of world.neutrals || ARENA_NEUTRAL_CAMPS) {
    if (!camp || camp.parentId) continue;
    const hx = (camp.homeX ?? camp.x) * sx;
    const hy = (camp.homeY ?? camp.y) * sy;
    const cx = camp.x * sx;
    const cy = camp.y * sy;
    if (camp.isBoss) {
      // Settled on the nest unless the beast itself is visible. Keep
      // the portal diamond distinct from the last tip of either wing.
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
        drawLairMark(ctx, camp, cx, cy, r);
      } else {
        const left = camp.respawnTimer ?? camp.firstSpawn;
        drawLairMark(ctx, camp, hx, hy, r, left <= BOSS_WARNING_SECONDS ? camp.accent : '#8aadae');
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
          const text = String(Math.ceil(left));
          const y = hy + (hy < mmH / 2 ? -1 : 1) * 26;
          ctx.strokeStyle = '#071923';
          ctx.lineWidth = 5;
          ctx.strokeText(text, hx, y, r * 1.7);
          ctx.fillStyle = camp.accent;
          ctx.fillText(text, hx, y, r * 1.7);
        }
      }
    } else if (camp.kind === 'heluo' && detail) {
      const known = !camp.obscured && camp.alive;
      ctx.save();
      ctx.translate(known ? cx : hx, known ? cy : hy);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = known ? camp.accent : '#8db5c5a0';
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.quadraticCurveTo(2, -7, 8, 0);
      ctx.quadraticCurveTo(2, 7, -4, 0);
      ctx.lineTo(-9, 4);
      ctx.lineTo(-9, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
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
    ctx.fillStyle = teamPalette(unit.team, myTeam, highContrast).color;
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

function drawContacts(ctx, world, myTeam, size, frame, peek, detail, highContrast) {
  ctx.save();
  const sx = size / WORLD_W, sy = size / WORLD_H;
  drawViewport(ctx, frame, size, peek);
  drawMapHeroes(ctx, world, myTeam, size, detail, highContrast);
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
  for (const mp of world.minimapPings || []) {
    if (!mp?.signal || mp.life <= 0) continue;
    const r = detail ? 15 : 9;
    const x = Math.min(size - r, Math.max(r, mp.x * sx));
    const y = Math.min(size - r, Math.max(r, mp.y * sy - r));
    ctx.globalAlpha = Math.min(1, mp.life * 3);
    ctx.fillStyle = '#061619';
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.fillStyle = mp.color;
    ctx.font = 'bold ' + (detail ? 24 : 15) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mp.signal, x, y);
    ctx.beginPath();
    ctx.moveTo(x - r * .5, y + r);
    ctx.lineTo(x + r * .5, y + r);
    ctx.lineTo(x, y + r * 1.5);
    ctx.fill();
  }
  ctx.restore();
}

// The cached terrain includes unit marks. Invalidate on contact changes,
// even when two enemy soldiers trade cover and the count stays the same.
// The guest receives serials, not the host's local minion ids.
function mapVisibility(world, team) {
  let key = team + ':' + (world.openPasses || 0);
  for (const zone of world.zones || []) {
    if (zone.artId === STUBBLE.id && zone.life > 0) key += 'r' + zone.x + ',' + zone.y;
  }
  for (const u of world.minions || []) {
    if (u.alive && u.team !== team) key += '/' + (u.serial ?? u.id);
  }
  key += ':';
  for (const c of world.neutrals || []) {
    if (!c || c.parentId) continue;
    if (c.isBoss) key += c.dropTime > 0 ? 't' : c.alive ? (c.obscured ? 'h' : '+') : '-';
    else key += c.obscured ? '?' : c.alive ? '+' : '-';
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
  const highContrast = rendererState.highContrast;
  const visibility = (highContrast ? 'contrast:' : '') + mapVisibility(world, myTeam);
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
      paintMinimap(board, world, myTeam, TACTICAL, true, highContrast);
      drawContacts(board, world, myTeam, TACTICAL, frame, peek, true, highContrast);
    } else rendererState.board = null;
  } else if (!tactical) rendererState.board = null;

  // Only the terrain buffer follows the real output size. Keep
  // contacts, camera frame, picking and the tactical board in the
  // same coordinates. Never reuse a cleared buffer for even one tick.
  const density = mmSize * rendererState.pixelScale <= RADAR * .8 && !highContrast ? 1 : 2;
  if (!rendererState.minimapCanvas && typeof document !== 'undefined' && document.createElement) {
    const mc = rendererState.minimapCanvas = document.createElement('canvas');
    rendererState.minimapCtx = mc.getContext('2d');
  }
  if (rendererState.minimapCanvas && rendererState.density !== density) {
    rendererState.density = density;
    rendererState.minimapCanvas.width = rendererState.minimapCanvas.height = RADAR * density;
    rendererState.minimapLastMs = -1;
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
      mctx.setTransform(density, 0, 0, density, 0, 0);
      mctx.clearRect(0, 0, RADAR, RADAR);
      paintMinimap(mctx, world, myTeam, RADAR, false, highContrast);
    }
    ctx.drawImage(rendererState.minimapCanvas, 0, 0, RADAR, RADAR);
  } else {
    paintMinimap(ctx, world, myTeam, RADAR, false, highContrast);
  }
  // The camera moves every frame even while the cached map is still.
  drawContacts(ctx, world, myTeam, RADAR, frame, peek, false, highContrast);
  ctx.restore();
}
