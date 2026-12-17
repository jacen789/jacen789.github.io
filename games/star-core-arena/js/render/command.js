import { clamp } from '../core/math.js';
import { drawArenaDeck, drawObstacles } from './arena.js';
import { drawCastFlares } from './entities.js';
import {
  drawBarrageArrows, drawBlazeZones, drawParticles, drawShockwaves, drawSlashArcs,
  drawSniperBeams, drawVfxArcs,
} from './effects.js';

const TEAM = ['#50c4ff', '#ff726d'];
const GOLD = '#ffcf78';
const TWO_PI = Math.PI * 2;
const visible = () => true;

function disc(ctx, x, y, radius, fill, stroke, line = 1) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TWO_PI);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}

function path(ctx, points, fill, stroke, line = 1) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
  if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}

function glow(ctx, r, color) {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, color + '9a');
  g.addColorStop(.5, color + '38');
  g.addColorStop(1, color + '00');
  disc(ctx, 0, 0, r, g);
}

function life(ctx, x, y, width, unit, color) {
  ctx.fillStyle = '#071220';
  ctx.fillRect(x - width / 2 - 2, y - 2, width + 4, 8);
  ctx.fillStyle = '#294159';
  ctx.fillRect(x - width / 2, y, width, 4);
  ctx.fillStyle = color;
  ctx.fillRect(x - width / 2, y, width * clamp(unit.hp / unit.maxHp, 0, 1), 4);
}

function drawTower(ctx, s, r, target) {
  const color = TEAM[s.team];
  ctx.save();
  ctx.lineJoin = 'round';
  glow(ctx, r * 2.1, color);
  const vertices = Array.from({ length: 6 }, (_, i) => [Math.sin(i * Math.PI / 3) * r, Math.cos(i * Math.PI / 3) * r]);
  path(ctx, vertices, '#091725', color, 2);
  ctx.save();
  ctx.scale(r / 32, r / 32);
  if (s.kind === 'base') {
    path(ctx, [[0, -24], [16, 0], [0, 24], [-16, 0]], '#f1fbff');
    path(ctx, [[0, -24], [16, 0], [0, 5]], color);
    path(ctx, [[0, 5], [16, 0], [0, 24]], color + '85');
    path(ctx, [[0, 5], [-16, 0], [0, 24]], color);
  } else {
    path(ctx, [[-14, 16], [-9, -1], [-15, -7], [-15, -16], [-8, -16], [-8, -11], [-4, -11],
      [-4, -18], [4, -18], [4, -11], [8, -11], [8, -16], [15, -16], [15, -7], [9, -1], [14, 16]], color);
    path(ctx, [[-10, 13], [-6, 1], [6, 1], [10, 13]], '#102039');
    disc(ctx, 0, -5, 4, '#fff');
    path(ctx, [[-16, 16], [16, 16]], null, '#fff', 2);
  }
  ctx.restore();
  if (s.armored) {
    disc(ctx, 0, 0, r + 6, '#b2c6e132', '#c9deee', 3);
  }
  if (target) {
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      path(ctx, [[-5, -r - 14], [0, -r - 8], [5, -r - 14]], null, GOLD, 2.4);
    }
  }
  if (s.hitFlashTimer > 0) disc(ctx, 0, 0, r, '#ffffff55');
  life(ctx, 0, r + 7, r * 2, s, color);
  ctx.restore();
}

function drawPilot(ctx, marker, r, sheet, local) {
  const { x, y, unit } = marker;
  const color = TEAM[unit.team];
  ctx.save();
  ctx.translate(x, y);
  if (local || unit.shieldTimer > 0 || unit.attackAnimTimer > 0) glow(ctx, r * 2, local ? GOLD : color);
  if (unit.shieldTimer > 0 || unit.spawnProtectTimer > 0) {
    disc(ctx, 0, 0, r + 7, '#71fcd82c', '#84f6dc', 2);
  }
  disc(ctx, 0, 0, r, '#0c1827', color, 2.5);
  if (sheet.complete && sheet.naturalWidth) {
    ctx.save();
    const iw = sheet.naturalWidth / 5, ih = sheet.naturalHeight / 2;
    const id = unit.heroIdx;
    disc(ctx, 0, 0, r - 2);
    ctx.clip();
    ctx.drawImage(sheet, id % 5 * iw, Math.floor(id / 5) * ih, iw, ih, -r, -r, 2 * r, 2 * r);
    ctx.restore();
  }
  if (unit.hitFlashTimer > 0) disc(ctx, 0, 0, r - 2, '#ffedcf65');
  if (local) {
    disc(ctx, 0, 0, r + 4, null, GOLD, 2);
    path(ctx, [[-7, -r - 17], [0, -r - 8], [7, -r - 17]], GOLD);
  }
  life(ctx, 0, r + 3, r * 2, unit, color);
  ctx.restore();
}

// Keep the actual hit coordinates for effects. Spread crowded portrait labels a
// few pixels in screen space so the player can still track the squad in melee.
function separate(markers, gap) {
  for (let n = 0; n < 6; n++) {
    for (let i = 1; i < markers.length; i++) {
      const a = markers[i];
      for (let j = 0; j < i; j++) {
        const b = markers[j];
        const dx = a.x - b.x || .01, dy = a.y - b.y;
        const d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        const t = (gap - d) / (2 * d);
        a.x += dx * t;
        a.y += dy * t;
        b.x -= dx * t;
        b.y -= dy * t;
      }
    }
  }
}
export class CommandRenderer {
  constructor(canvas, sprites, invalidate) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sprites = sprites;
    this.sheet = new Image();
    this.sheet.onload = invalidate;
    this.sheet.src = new URL('../../pilots.webp', import.meta.url).href;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.center = null;
  }

  draw(battle, dt = 0) {
    const { canvas, ctx } = this;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (width < 1 || height < 1) return;
    const w = battle.world, t = w.elapsed;
    const dpi = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpi) || canvas.height !== Math.round(height * dpi)) {
      canvas.width = Math.round(width * dpi);
      canvas.height = Math.round(height * dpi);
    }
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    ctx.fillStyle = '#071627';
    ctx.fillRect(0, 0, width, height);
    const landscape = width > height;
    const dir = battle.team === 0 ? 1 : -1;
    const lane = s => (s.x - s.y) * dir * Math.SQRT1_2;
    const cross = s => (s.x + s.y - 2800) * dir * Math.SQRT1_2;
    const key = battle.target;
    const active = battle.squad.filter(u => !u.dead);
    const lead = active.length ? Math.max(...active.map(lane)) : lane(battle.defended);
    const front = clamp(lead, lane(battle.defended), lane(key));
    const desired = battle.turn === 0 ? 0 : Math.min(front + 180, lane(key) - 305);
    const mix = dt && this.center != null ? 1 - Math.exp(-dt * 3) : 1;
    this.center = (this.center ?? desired) * (1 - mix) + desired * mix;
    const length = landscape ? width : height;
    const breadth = landscape ? height : width;
    const zoom = Math.min(length / 1580, breadth / 635);
    const r = clamp(Math.min(length / 34, breadth / 14), 10, 32);
    const angle = (landscape ? 1 : -1) * Math.PI / 4 + (dir < 0 ? Math.PI : 0);
    const here = s => {
      const along = (lane(s) - this.center) * zoom;
      const offset = cross(s) * zoom;
      return {
        x: width / 2 + (landscape ? along : offset),
        y: height / 2 + (landscape ? offset : -along),
      };
    };
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(zoom, zoom);
    ctx.rotate(angle);
    ctx.translate(-1400 - dir * this.center * Math.SQRT1_2, -1400 + dir * this.center * Math.SQRT1_2);
    drawArenaDeck(ctx, w, 0, 0, 2800, 2800, t, this.sprites);
    drawObstacles(ctx, w.obstacles, t, visible, this.sprites);
    if (battle.phase === 'moving') {
      drawBarrageArrows(ctx, w.barrageArrows, visible, t);
      drawSniperBeams(ctx, w.sniperBeams, t, battle.team, this.sprites);
      drawSlashArcs(ctx, w.slashArcs, visible);
      drawVfxArcs(ctx, w.vfxArcs, visible);
      if (!this.reduced) {
        drawBlazeZones(ctx, w.blazeZones, w, battle.team, visible, this.sprites, t);
        drawCastFlares(ctx, w.castFlares, visible);
        drawShockwaves(ctx, w.shockwaves, visible, t);
        drawParticles(ctx, w.particles, visible);
      }
    }
    ctx.restore();

    const edge = ctx.createLinearGradient(0, 0, landscape ? width : 0, landscape ? 0 : height);
    const ally = TEAM[battle.team], enemy = TEAM[1 - battle.team];
    edge.addColorStop(0, (landscape ? ally : enemy) + '24');
    edge.addColorStop(.42, '#020d1622');
    edge.addColorStop(.58, '#020d1622');
    edge.addColorStop(1, (landscape ? enemy : ally) + '24');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, width, height);
    const markers = [];
    for (const s of w.structures) {
      if (s.destroyed) continue;
      const pos = here(s);
      ctx.save();
      ctx.translate(pos.x, pos.y);
      drawTower(ctx, s, 1.25 * r, s === key);
      ctx.restore();
    }
    for (const unit of w.snakes) {
      if (!unit.dead) markers.push({ ...here(unit), unit });
    }
    separate(markers, 2.05 * r + 3);
    markers.sort((a, b) => Number(a.unit === battle.hero) - Number(b.unit === battle.hero));
    for (const m of markers) {
      drawPilot(ctx, m, r * (m.unit === battle.hero ? 1.15 : .9), this.sheet, m.unit === battle.hero);
    }

    // A full-lane tell connects the warning in the panel to the actual strike.
    const counter = battle.phase === 'moving' && battle.counter && battle.ticks < 38;
    if (counter || (battle.phase === 'ready' && battle.incoming)) {
      const saved = counter && battle.order === 'guard';
      const color = saved ? '#72efce' : '#ff7b63';
      const flash = counter && battle.ticks > 23 && !this.reduced;
      ctx.save();
      if (flash) {
        ctx.globalAlpha = (38 - battle.ticks) / 50;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.setLineDash([20, 6]);
      ctx.strokeRect(2, 2, width - 4, height - 4);
      for (const m of markers) {
        if (m.unit.team === battle.team) disc(ctx, m.x, m.y, r + 9, null, color, 2);
      }
      ctx.restore();
    }
    for (const fx of battle.fx) {
      const age = w.simTime - fx.start;
      if (age > .95) continue;
      const pos = here(fx);
      const burst = fx.type === 'burst';
      const color = burst ? GOLD : '#8fd5ff';
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.globalAlpha = 1 - age / .95;
      const radius = r * (2.3 + (this.reduced ? 0 : age * (burst ? 7 : 3)));
      disc(ctx, 0, 0, radius, color + '28', color, 3);
      glow(ctx, radius * 1.25, color);
      ctx.restore();
    }
  }
}
