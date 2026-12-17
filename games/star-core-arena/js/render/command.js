import { clamp } from '../core/math.js';
import { drawArenaDeck, drawObstacles } from './arena.js';
import { drawCastFlares } from './entities.js';
import {
  drawBarrageArrows, drawBlazeZones, drawParticles, drawShockwaves, drawSlashArcs,
  drawSniperBeams, drawVfxArcs,
} from './effects.js';

const TEAM = ['#50c4ff', '#ff726d'];
const GOLD = '#ffcf78';
const JADE = '#6bf0cc';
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

function badge(ctx, cx, cy, text, bg, border, color, fontSize = 13) {
  ctx.save();
  ctx.font = `800 ${fontSize}px system-ui, "PingFang SC", sans-serif`;
  const tw = ctx.measureText(text).width;
  const pw = tw + fontSize * 1.25;
  const ph = fontSize * 1.75;
  const x = cx - pw * 0.5;
  const y = cy - ph * 0.5;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, pw, ph, ph * 0.5);
  else ctx.rect(x, y, pw, ph);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function life(ctx, x, y, width, unit, color) {
  ctx.fillStyle = '#071220';
  ctx.fillRect(x - width / 2 - 2, y - 2, width + 4, 8);
  ctx.fillStyle = '#294159';
  ctx.fillRect(x - width / 2, y, width, 4);
  ctx.fillStyle = color;
  ctx.fillRect(x - width / 2, y, width * clamp(unit.hp / unit.maxHp, 0, 1), 4);
}

function drawTower(ctx, s, r, target, pulse = 0) {
  const color = TEAM[s.team];
  ctx.save();
  ctx.lineJoin = 'round';
  glow(ctx, r * (target ? 2.25 + pulse * 0.25 : 2.1), color);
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
    const off = pulse * 4;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      path(ctx, [[-5, -r - 14 - off], [0, -r - 8 - off], [5, -r - 14 - off]], null, GOLD, 2.4);
    }
  }
  if (s.hitFlashTimer > 0) disc(ctx, 0, 0, r, '#ffffff55');
  life(ctx, 0, r + 7, r * 2, s, color);
  ctx.restore();
}

function drawPilot(ctx, marker, r, sheet, local, pulse = 0) {
  const { x, y, unit } = marker;
  const color = TEAM[unit.team];
  ctx.save();
  ctx.translate(x, y);
  if (local || unit.shieldTimer > 0 || unit.attackAnimTimer > 0) {
    glow(ctx, r * (local ? 2.0 + pulse * 0.28 : 1.9), local ? GOLD : color);
  }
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
    const bob = pulse * 3;
    disc(ctx, 0, 0, r + 4, null, GOLD, 2);
    path(ctx, [[-7, -r - 17 - bob], [0, -r - 8 - bob], [7, -r - 17 - bob]], GOLD);
  }
  life(ctx, 0, r + 3, r * 2, unit, color);
  ctx.restore();
}

function drawAmbientMotes(ctx, width, height, sec, incoming) {
  ctx.save();
  const color = incoming ? '#ff937d' : '#9ad8ff';
  ctx.fillStyle = color;
  for (let i = 0; i < 16; i++) {
    const u = ((i * 0.618033 + sec * (0.015 + (i % 4) * 0.004)) % 1);
    const v = ((i * 0.381966 + Math.sin(sec * 0.6 + i) * 0.03 + 1) % 1);
    ctx.globalAlpha = 0.08 + 0.14 * (0.5 + 0.5 * Math.sin(sec * 1.9 + i * 2.3));
    ctx.beginPath();
    ctx.arc(u * width, v * height, 1.4 + (i % 3) * 0.8, 0, TWO_PI);
    ctx.fill();
  }
  ctx.restore();
}

function drawOrderPreview(ctx, battle, order, markers, here, r, sec, width, height, reduced) {
  if (!order || battle.phase !== 'ready') return;
  const key = battle.target;
  const keyPos = here(key);
  const defPos = here(battle.defended);
  const dashOff = reduced ? 0 : -sec * 42;
  const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(sec * 4.2);

  let labelSpec = null;
  ctx.save();
  if (order === 'advance') {
    const lineColor = '#7dd3fc';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 9]);
    ctx.lineDashOffset = dashOff;
    for (const m of markers) {
      if (m.unit.team !== battle.team) continue;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(keyPos.x, keyPos.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    disc(ctx, keyPos.x, keyPos.y, r * (1.75 + pulse * 0.2), 'rgba(125, 211, 252, 0.12)', lineColor, 2.2);
    const by = Math.max(24, keyPos.y - r * 2.25);
    labelSpec = [keyPos.x, by, battle.inReach ? '集火目标 · +1 能量' : '全队推进 · +1 能量', 'rgba(8, 22, 38, 0.94)', lineColor, '#d7f2ff', Math.max(11, Math.round(r * 0.44))];
  } else if (order === 'burst' && battle.canBurst) {
    // Dramatic golden orbital column + blast ring + tether arcs to nearby rival mechs
    const grad = ctx.createLinearGradient(keyPos.x, 0, keyPos.x, keyPos.y + r * 2);
    grad.addColorStop(0, 'rgba(255, 207, 120, 0)');
    grad.addColorStop(0.55, 'rgba(255, 207, 120, 0.18)');
    grad.addColorStop(1, 'rgba(255, 207, 120, 0.04)');
    ctx.fillStyle = grad;
    ctx.fillRect(keyPos.x - r * 1.4, 0, r * 2.8, Math.min(height, keyPos.y + r * 2));

    ctx.strokeStyle = 'rgba(255, 207, 120, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 7]);
    ctx.lineDashOffset = dashOff;
    for (const m of markers) {
      if (m.unit.team === battle.team) continue;
      const d = Math.hypot(m.unit.x - key.x, m.unit.y - key.y);
      if (d <= 560) {
        ctx.beginPath();
        ctx.moveTo(keyPos.x, keyPos.y);
        ctx.lineTo(m.x, m.y);
        ctx.stroke();
        disc(ctx, m.x, m.y, r * 1.15, null, GOLD, 2);
      }
    }
    ctx.setLineDash([]);
    disc(ctx, keyPos.x, keyPos.y, r * (2.5 + pulse * 0.35), 'rgba(255, 207, 120, 0.16)', GOLD, 2.8);
    const label = battle.burstFinishesTarget
      ? (battle.enemyTower.destroyed ? '★ 一击致胜！' : '★ 直接破塔！')
      : key.armored ? '星爆 · 击碎重甲' : `星爆 · −${battle.burstPower}`;
    const by = Math.max(24, keyPos.y - r * 2.5);
    labelSpec = [keyPos.x, by, label, 'rgba(32, 22, 6, 0.95)', GOLD, '#ffe8ad', Math.max(12, Math.round(r * 0.46))];
  } else if (order === 'guard' && battle.canGuard) {
    disc(ctx, defPos.x, defPos.y, r * (2.4 + pulse * 0.25), 'rgba(107, 240, 204, 0.14)', JADE, 2.6);
    for (const m of markers) {
      if (m.unit.team !== battle.team) continue;
      disc(ctx, m.x, m.y, r * (1.28 + pulse * 0.12), 'rgba(107, 240, 204, 0.18)', JADE, 2.2);
    }
    const label = battle.incoming ? '护盾 · 阻挡本步风暴' : '全队护盾 · +65 回血';
    const bx = clamp(defPos.x, 96, width - 96);
    const by = Math.max(24, defPos.y - r * 2.4);
    labelSpec = [bx, by, label, 'rgba(8, 30, 26, 0.95)', JADE, '#ccfff0', Math.max(11, Math.round(r * 0.44))];
  }
  ctx.restore();
  return labelSpec;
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
    this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.center = null;
  }

  draw(battle, dt = 0, extra = {}) {
    const { canvas, ctx } = this;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (width < 1 || height < 1) return;
    const w = battle.world, t = w.elapsed;
    const now = extra.now ?? (typeof performance !== 'undefined' ? performance.now() : 0);
    const sec = now * 0.001;
    const pulse = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(sec * 3.1);
    const dpi = Math.min(2, (typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1) || 1);
    if (canvas.width !== Math.round(width * dpi) || canvas.height !== Math.round(height * dpi)) {
      canvas.width = Math.round(width * dpi);
      canvas.height = Math.round(height * dpi);
    }
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    ctx.fillStyle = '#071627';
    ctx.fillRect(0, 0, width, height);

    const shake = !this.reduced && extra.shake > 0 ? extra.shake : 0;
    if (shake > 0) {
      ctx.translate(Math.sin(sec * 67) * shake * 5, Math.cos(sec * 53) * shake * 4);
    }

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

    if (!this.reduced) drawAmbientMotes(ctx, width, height, sec, battle.incoming);

    const markers = [];
    for (const s of w.structures) {
      if (s.destroyed) continue;
      const pos = here(s);
      ctx.save();
      ctx.translate(pos.x, pos.y);
      drawTower(ctx, s, 1.25 * r, s === key, pulse);
      ctx.restore();
    }
    for (const unit of w.snakes) {
      if (!unit.dead) markers.push({ ...here(unit), unit });
    }
    separate(markers, 2.05 * r + 3);
    markers.sort((a, b) => Number(a.unit === battle.hero) - Number(b.unit === battle.hero));

    // Order preview painted beneath unit portraits so silhouettes stay crisp; label drawn above.
    const previewBadge = extra.previewOrder
      ? drawOrderPreview(ctx, battle, extra.previewOrder, markers, here, r, sec, width, height, this.reduced)
      : null;

    for (const m of markers) {
      drawPilot(ctx, m, r * (m.unit === battle.hero ? 1.15 : .9), this.sheet, m.unit === battle.hero, pulse);
    }
    if (previewBadge) badge(ctx, ...previewBadge);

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
      ctx.globalAlpha = battle.phase === 'ready' ? 0.5 + pulse * 0.45 : 1;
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

    // Cosmetic floating impact callouts (strictly outside deterministic simulation)
    for (const pop of extra.popups || []) {
      const age = (now - pop.born) * 0.001;
      if (age < 0 || age > 1.05) continue;
      const pos = here(pop);
      const alpha = age < 0.16 ? age / 0.16 : 1 - (age - 0.16) / 0.89;
      const lift = this.reduced ? 0 : age * 36;
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      badge(ctx, clamp(pos.x, 76, width - 76), Math.max(28, pos.y - r * 1.8 - lift), pop.text, 'rgba(6, 15, 26, 0.92)', pop.color, pop.color, Math.max(12, Math.round(r * 0.48)));
      ctx.restore();
    }
  }
}
