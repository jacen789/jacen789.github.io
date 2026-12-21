/**
 * 《暗影潜行 · SHADOW STEP》纯 Canvas 2D 实时射线视野锥渲染器（严格解耦，不导入 engine.js）
 */

import { roundedRectPath } from '../../../shared/canvas-path.js';
import { damp, JuiceBox } from '../../../shared/juice.js';

const TWO_PI = Math.PI * 2;
const GUARD_RANGE = 3.85;
const GUARD_FOV = 0.56;
const CAM_RANGE = 4.35;
const CAM_FOV = 0.44;

function raycastDistance(grid, ox, oy, angle, maxRange) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const step = 0.06;
  const rows = grid.length;
  const cols = grid[0].length;
  for (let d = step; d <= maxRange; d += step) {
    const x = Math.floor(ox + cos * d);
    const y = Math.floor(oy + sin * d);
    if (y < 0 || y >= rows || x < 0 || x >= cols || grid[y][x] === '#') {
      return Math.max(0, d - step * 0.5);
    }
  }
  return maxRange;
}

export class ShadowStepRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    this.width = 960;
    this.height = 540;
    this.dpr = 1;
    this.time = 0;

    this.boardX = 0;
    this.boardY = 0;
    this.tile = 56;
    this.cols = 11;
    this.rows = 7;

    this.juice = new JuiceBox({ maxParticles: 160 });
    this.visualPlayer = null;
    this.visualEnemies = new Map();
    this.coneCache = new Map();
    this.reducedMotion = false;
  }

  setReducedMotion(enabled) {
    this.reducedMotion = Boolean(enabled);
  }

  resize(w, h, dpr = 1) {
    this.width = Math.max(240, Math.round(Number.isFinite(w) ? w : this.width));
    this.height = Math.max(200, Math.round(Number.isFinite(h) ? h : this.height));
    this.dpr = Math.min(2, Math.max(1, Number.isFinite(dpr) ? dpr : 1));
    this.coneCache.clear();
  }

  resetVisuals(snap) {
    this.juice.clear();
    this.coneCache.clear();
    this.visualPlayer = { x: snap.player.x, y: snap.player.y };
    this.visualEnemies.clear();
    for (const e of snap.enemies) {
      this.visualEnemies.set(e.id, { x: e.x, y: e.y, angle: e.angle });
    }
  }

  isAnimating(snap) {
    if (this.juice.particles.length > 0 || this.juice.rings.length > 0 || this.juice.texts.length > 0 || this.juice.flashAlpha > 0.005 || this.juice.shakeTimer > 0) {
      return true;
    }
    if (!snap || !this.visualPlayer) return false;
    if (Math.hypot(this.visualPlayer.x - snap.player.x, this.visualPlayer.y - snap.player.y) > 0.004) return true;
    for (const e of snap.enemies) {
      const ve = this.visualEnemies.get(e.id);
      if (!ve) return true;
      if (Math.hypot(ve.x - e.x, ve.y - e.y) > 0.004) return true;
      let diff = (e.angle - ve.angle) % TWO_PI;
      if (diff > Math.PI) diff -= TWO_PI;
      if (diff < -Math.PI) diff += TWO_PI;
      if (Math.abs(diff) > 0.005) return true;
    }
    return false;
  }

  _layout(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    const topSafe = 58;
    const botSafe = 74;
    const padX = 20;
    const availW = Math.max(200, this.width - padX * 2);
    const availH = Math.max(160, this.height - topSafe - botSafe);
    this.tile = Math.floor(Math.min(availW / cols, availH / rows));
    this.boardX = Math.round((this.width - this.tile * cols) * 0.5);
    this.boardY = Math.round(topSafe + (availH - this.tile * rows) * 0.5);
  }

  tileCenter(tx, ty) {
    return {
      x: this.boardX + (tx + 0.5) * this.tile,
      y: this.boardY + (ty + 0.5) * this.tile,
    };
  }

  pixelToTile(px, py) {
    const x = Math.floor((px - this.boardX) / this.tile);
    const y = Math.floor((py - this.boardY) / this.tile);
    if (x < 0 || x >= this.cols || y < 0 || y >= this.rows) return null;
    return { x, y };
  }

  triggerEvents(events) {
    for (const ev of events || []) {
      if (ev.type === 'dash') {
        const a = this.tileCenter(ev.from.x, ev.from.y);
        const b = this.tileCenter(ev.to.x, ev.to.y);
        this.juice.burst(a.x, a.y, { color: '#5cc8ff', count: 10, speed: 120, size: 3 });
        this.juice.ring(b.x, b.y, { color: '#5cc8ff', maxRadius: this.tile * 0.8, life: 0.3 });
      } else if (ev.type === 'decoy') {
        const p = this.tileCenter(ev.x, ev.y);
        this.juice.ring(p.x, p.y, { color: '#f6c76b', maxRadius: this.tile * 3.9, life: 0.65, lineWidth: 2.4 });
        this.juice.burst(p.x, p.y, { color: '#fde68a', count: 10, speed: 110 });
        this.juice.floatText(p.x, p.y - 16, ev.lured > 0 ? `吸引 ${ev.lured} 名哨卫` : '清脆声响', { color: '#fde68a', size: 13, stroke: true });
      } else if (ev.type === 'core') {
        const p = this.tileCenter(ev.x, ev.y);
        this.juice.ring(p.x, p.y, { color: '#f6c76b', maxRadius: this.tile * 1.4, life: 0.45, lineWidth: 3.5 });
        this.juice.burst(p.x, p.y, { color: '#fde68a', count: 20, speed: 180, size: 3.8 });
        if (!this.reducedMotion) this.juice.flash('#fde68a', 0.16, 4.5);
        this.juice.floatText(p.x, p.y - 18, ev.remaining === 0 ? '✦ 气闸已解锁!' : '✦ 窃取星核!', { color: '#fde68a', size: 14, stroke: true });
      } else if (ev.type === 'terminal') {
        const p = this.tileCenter(ev.x, ev.y);
        this.juice.ring(p.x, p.y, { color: '#2dd4bf', maxRadius: this.tile * 2.2, life: 0.48, lineWidth: 3 });
        this.juice.burst(p.x, p.y, { color: '#2dd4bf', count: 16, speed: 150 });
        this.juice.floatText(p.x, p.y - 16, '激光已断电', { color: '#5eead4', size: 14, stroke: true });
      } else if (ev.type === 'caught') {
        const p = this.tileCenter(ev.x, ev.y);
        if (!this.reducedMotion) {
          this.juice.shake(0.55, 10);
          this.juice.flash('#f43f5e', 0.28, 3.2);
        }
        this.juice.ring(p.x, p.y, { color: '#f43f5e', maxRadius: this.tile * 1.6, life: 0.5, lineWidth: 4 });
      }
    }
  }

  step(dt, snap) {
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    if (!this.reducedMotion) this.time += safeDt;
    this.juice.step(safeDt);
    if (!snap) return;

    if (!this.visualPlayer) {
      this.resetVisuals(snap);
      return;
    }
    if (this.reducedMotion) {
      this.visualPlayer.x = snap.player.x;
      this.visualPlayer.y = snap.player.y;
      for (const e of snap.enemies) {
        this.visualEnemies.set(e.id, { x: e.x, y: e.y, angle: e.angle });
      }
      return;
    }
    this.visualPlayer.x = damp(this.visualPlayer.x, snap.player.x, 18, safeDt);
    this.visualPlayer.y = damp(this.visualPlayer.y, snap.player.y, 18, safeDt);
    if (Math.hypot(this.visualPlayer.x - snap.player.x, this.visualPlayer.y - snap.player.y) < 0.002) {
      this.visualPlayer.x = snap.player.x;
      this.visualPlayer.y = snap.player.y;
    }

    for (const e of snap.enemies) {
      let ve = this.visualEnemies.get(e.id);
      if (!ve) {
        ve = { x: e.x, y: e.y, angle: e.angle };
        this.visualEnemies.set(e.id, ve);
      }
      ve.x = damp(ve.x, e.x, 14, safeDt);
      ve.y = damp(ve.y, e.y, 14, safeDt);
      if (Math.hypot(ve.x - e.x, ve.y - e.y) < 0.002) {
        ve.x = e.x;
        ve.y = e.y;
      }
      // Shortest-arc angular damping
      let diff = (e.angle - ve.angle) % TWO_PI;
      if (diff > Math.PI) diff -= TWO_PI;
      if (diff < -Math.PI) diff += TWO_PI;
      ve.angle = Math.abs(diff) < 0.003 ? e.angle : ve.angle + diff * (1 - Math.exp(-13 * safeDt));
    }
  }

  render(snap, ui = {}) {
    if (!this.ctx || !snap) return;
    const ctx = this.ctx;
    this._layout(snap.cols, snap.rows);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Deep obsidian titanium backdrop
    const bg = ctx.createRadialGradient(this.width * 0.5, this.height * 0.45, 20, this.width * 0.5, this.height * 0.5, Math.max(this.width, this.height) * 0.72);
    bg.addColorStop(0, '#121b2d');
    bg.addColorStop(0.6, '#090d16');
    bg.addColorStop(1, '#05070c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.width, this.height);

    this.juice.applyShake(ctx);

    const t = this.tile;
    const bx = this.boardX;
    const by = this.boardY;
    const bw = t * snap.cols;
    const bh = t * snap.rows;

    // Vault chassis frame
    roundedRectPath(ctx, bx - 6, by - 6, bw + 12, bh + 12, 14);
    ctx.fillStyle = '#0c1220';
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.34)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 1. Floor tiles, shadow alcoves, terminals, lasers, exit
    for (let y = 0; y < snap.rows; y += 1) {
      for (let x = 0; x < snap.cols; x += 1) {
        const ch = snap.grid[y][x];
        const px = bx + x * t;
        const py = by + y * t;

        if (ch === '#') {
          ctx.fillStyle = '#182336';
          ctx.fillRect(px, py, t, t);
          ctx.fillStyle = '#1e2c44';
          ctx.fillRect(px + 2, py + 2, t - 4, t - 7);
          ctx.strokeStyle = 'rgba(92, 200, 255, 0.14)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, t - 1, t - 1);
          continue;
        }

        ctx.fillStyle = (x + y) % 2 === 0 ? '#0d1422' : '#0f1727';
        ctx.fillRect(px, py, t, t);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, t - 1, t - 1);

        if (ch === '~') {
          // Shadow Alcove: dark blue-indigo stealth shroud
          ctx.fillStyle = 'rgba(4, 7, 15, 0.78)';
          roundedRectPath(ctx, px + 3, py + 3, t - 6, t - 6, 7);
          ctx.fill();
          ctx.strokeStyle = 'rgba(92, 200, 255, 0.32)';
          ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(92, 200, 255, 0.45)';
          ctx.font = `700 ${Math.max(9, Math.round(t * 0.2))}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('影', px + t * 0.5, py + t * 0.5);
        } else if (ch === 'T') {
          ctx.fillStyle = snap.lasersActive ? 'rgba(45, 212, 191, 0.18)' : 'rgba(148, 163, 184, 0.1)';
          roundedRectPath(ctx, px + 6, py + 6, t - 12, t - 12, 6);
          ctx.fill();
          ctx.strokeStyle = snap.lasersActive ? '#2dd4bf' : '#64748b';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = snap.lasersActive ? '#5eead4' : '#64748b';
          ctx.font = `800 ${Math.max(10, Math.round(t * 0.24))}px ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('⌘', px + t * 0.5, py + t * 0.5);
        } else if (ch === 'L' && snap.lasersActive) {
          const pulse = 0.65 + 0.35 * Math.sin(this.time * 7);
          ctx.fillStyle = `rgba(244, 63, 94, ${0.18 * pulse})`;
          ctx.fillRect(px + 2, py + 2, t - 4, t - 4);
          ctx.strokeStyle = `rgba(251, 113, 133, ${0.75 + 0.25 * pulse})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(px + 4, py + t * 0.5);
          ctx.lineTo(px + t - 4, py + t * 0.5);
          ctx.moveTo(px + t * 0.5, py + 4);
          ctx.lineTo(px + t * 0.5, py + t - 4);
          ctx.stroke();
        } else if (ch === 'E') {
          const unlocked = snap.coresList.length === 0;
          const pulse = 0.5 + 0.5 * Math.sin(this.time * 5);
          roundedRectPath(ctx, px + 5, py + 5, t - 10, t - 10, 8);
          ctx.fillStyle = unlocked ? `rgba(45, 212, 191, ${0.22 + 0.15 * pulse})` : 'rgba(148, 163, 184, 0.08)';
          ctx.fill();
          ctx.strokeStyle = unlocked ? '#5eead4' : 'rgba(148, 163, 184, 0.36)';
          ctx.lineWidth = unlocked ? 2.4 : 1.4;
          ctx.stroke();
          ctx.fillStyle = unlocked ? '#ccfbf1' : '#94a3b8';
          ctx.font = `800 ${Math.max(10, Math.round(t * 0.22))}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(unlocked ? '撤离' : '锁', px + t * 0.5, py + t * 0.5);
        }
      }
    }

    // 2. Patrol path dotted guides & enemy next-turn intention indicators
    ctx.save();
    for (const e of snap.enemies) {
      if (e.kind === 'guard' && e.path.length >= 2) {
        ctx.strokeStyle = 'rgba(226, 168, 75, 0.18)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        e.path.forEach(([px, py], i) => {
          const c = this.tileCenter(px, py);
          if (i === 0) ctx.moveTo(c.x, c.y);
          else ctx.lineTo(c.x, c.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Next-turn movement arrow or camera sweep tick
      if (e.kind === 'guard' && Number.isFinite(e.nextX) && (e.nextX !== e.x || e.nextY !== e.y)) {
        const from = this.tileCenter(e.x, e.y);
        const to = this.tileCenter(e.nextX, e.nextY);
        const ang = Math.atan2(to.y - from.y, to.x - from.x);
        const midX = from.x + (to.x - from.x) * 0.68;
        const midY = from.y + (to.y - from.y) * 0.68;
        ctx.strokeStyle = 'rgba(246, 199, 107, 0.62)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(from.x + Math.cos(ang) * t * 0.28, from.y + Math.sin(ang) * t * 0.28);
        ctx.lineTo(midX, midY);
        ctx.stroke();
        ctx.fillStyle = 'rgba(246, 199, 107, 0.8)';
        ctx.beginPath();
        ctx.moveTo(midX + Math.cos(ang) * 5, midY + Math.sin(ang) * 5);
        ctx.lineTo(midX + Math.cos(ang + 2.4) * 5, midY + Math.sin(ang + 2.4) * 5);
        ctx.lineTo(midX + Math.cos(ang - 2.4) * 5, midY + Math.sin(ang - 2.4) * 5);
        ctx.closePath();
        ctx.fill();
      } else if (e.kind === 'cam' && Number.isFinite(e.nextAngle)) {
        const c = this.tileCenter(e.x, e.y);
        const tipX = c.x + Math.cos(e.nextAngle) * t * 0.68;
        const tipY = c.y + Math.sin(e.nextAngle) * t * 0.68;
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.55)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(c.x + Math.cos(e.nextAngle) * t * 0.28, c.y + Math.sin(e.nextAngle) * t * 0.28);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.setLineDash([]);
    ctx.restore();

    // 3. True 2D Raycasted Volumetric Vision Cones (clipped cleanly by walls, cached while idle!)
    for (const e of snap.enemies) {
      const ve = this.visualEnemies.get(e.id) || e;
      const range = e.kind === 'cam' ? CAM_RANGE : GUARD_RANGE;
      const halfFov = e.kind === 'cam' ? CAM_FOV : GUARD_FOV;
      const ox = ve.x + 0.5;
      const oy = ve.y + 0.5;
      const scx = bx + ox * t;
      const scy = by + oy * t;
      const rays = 32;
      const cacheKey = `${e.id}|${ox.toFixed(3)}|${oy.toFixed(3)}|${ve.angle.toFixed(3)}|${t}`;
      let poly = this.coneCache.get(cacheKey);
      if (!poly) {
        poly = [];
        for (let i = 0; i <= rays; i += 1) {
          const ang = ve.angle - halfFov + (halfFov * 2 * i) / rays;
          const dist = raycastDistance(snap.grid, ox, oy, ang, range);
          poly.push([scx + Math.cos(ang) * dist * t, scy + Math.sin(ang) * dist * t]);
        }
        if (this.coneCache.size > 64) this.coneCache.clear();
        this.coneCache.set(cacheKey, poly);
      }

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(scx, scy);
      for (let i = 0; i < poly.length; i += 1) {
        ctx.lineTo(poly[i][0], poly[i][1]);
      }
      ctx.closePath();

      const alert = snap.phase === 'caught' && snap.spottedBy === e.id;
      const grad = ctx.createRadialGradient(scx, scy, t * 0.15, scx, scy, range * t);
      if (alert) {
        grad.addColorStop(0, 'rgba(244, 63, 94, 0.62)');
        grad.addColorStop(1, 'rgba(244, 63, 94, 0.08)');
      } else if (e.distractTimer > 0) {
        grad.addColorStop(0, 'rgba(92, 200, 255, 0.42)');
        grad.addColorStop(1, 'rgba(92, 200, 255, 0.04)');
      } else {
        grad.addColorStop(0, 'rgba(246, 199, 107, 0.44)');
        grad.addColorStop(0.65, 'rgba(226, 168, 75, 0.2)');
        grad.addColorStop(1, 'rgba(244, 63, 94, 0.04)');
      }
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = alert ? 'rgba(251, 113, 133, 0.7)' : 'rgba(246, 199, 107, 0.32)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // 4. Interactive targetable highlights (move / dash / decoy) + safety forecast + hint
    if (snap.phase === 'playing') {
      if (ui.mode === 'decoy' && ui.hoverTile && ui.canDecoy) {
        const c = this.tileCenter(ui.hoverTile.x, ui.hoverTile.y);
        ctx.save();
        ctx.strokeStyle = 'rgba(246, 199, 107, 0.65)';
        ctx.fillStyle = 'rgba(246, 199, 107, 0.1)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, t * 4.3, 0, TWO_PI);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      } else if (ui.reachable) {
        for (const cell of ui.reachable) {
          const px = bx + cell.x * t;
          const py = by + cell.y * t;
          const isHover = ui.hoverTile && ui.hoverTile.x === cell.x && ui.hoverTile.y === cell.y;
          const danger = isHover && ui.hoverSafety === 'danger';
          const shadow = isHover && ui.hoverSafety === 'shadow';
          const win = isHover && ui.hoverSafety === 'win';
          roundedRectPath(ctx, px + 5, py + 5, t - 10, t - 10, 7);
          ctx.fillStyle = danger
            ? 'rgba(244, 63, 94, 0.34)'
            : win
              ? 'rgba(45, 212, 191, 0.34)'
              : shadow
                ? 'rgba(92, 200, 255, 0.32)'
                : cell.dash
                  ? (isHover ? 'rgba(92, 200, 255, 0.34)' : 'rgba(92, 200, 255, 0.14)')
                  : (isHover ? 'rgba(246, 199, 107, 0.28)' : 'rgba(92, 200, 255, 0.1)');
          ctx.fill();
          ctx.strokeStyle = danger
            ? '#fb7185'
            : win
              ? '#5eead4'
              : cell.dash
                ? 'rgba(92, 200, 255, 0.78)'
                : (isHover ? '#f6c76b' : 'rgba(148, 163, 184, 0.3)');
          ctx.lineWidth = isHover ? 2.2 : 1.2;
          ctx.stroke();
          if (danger) {
            ctx.fillStyle = '#fecdd3';
            ctx.font = `900 ${Math.max(10, Math.round(t * 0.24))}px system-ui, sans-serif`;
            ctx.textAlign = 'right';
            ctx.textBaseline = 'top';
            ctx.fillText('!', px + t - 8, py + 7);
          }
        }
      }

      if (ui.hintAction) {
        const hx = ui.hintAction.type === 'wait' ? snap.player.x : ui.hintAction.x;
        const hy = ui.hintAction.type === 'wait' ? snap.player.y : ui.hintAction.y;
        const c = this.tileCenter(hx, hy);
        const pulse = this.reducedMotion ? 0.75 : (0.5 + 0.5 * Math.sin(this.time * 7));
        ctx.save();
        ctx.strokeStyle = `rgba(94, 234, 212, ${0.55 + 0.45 * pulse})`;
        ctx.fillStyle = `rgba(45, 212, 191, ${0.14 + 0.1 * pulse})`;
        ctx.lineWidth = 2.6;
        roundedRectPath(ctx, bx + hx * t + 3, by + hy * t + 3, t - 6, t - 6, 9);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ccfbf1';
        ctx.font = `800 ${Math.max(10, Math.round(t * 0.22))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tag = ui.hintAction.type === 'wait' ? '等' : (ui.hintAction.dash ? '瞬' : '荐');
        ctx.fillText(tag, c.x, c.y);
        ctx.restore();
      }
    }

    // 5. Star Cores
    for (const core of snap.coresList) {
      const c = this.tileCenter(core.x, core.y);
      const bob = this.reducedMotion ? 0 : Math.sin(this.time * 4 + core.x) * 3;
      const r = t * 0.26;
      ctx.save();
      ctx.translate(c.x, c.y + bob);
      if (!this.reducedMotion) ctx.rotate(this.time * 1.1);
      ctx.fillStyle = '#fde68a';
      ctx.strokeStyle = '#d9a74a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const rad = i % 2 === 0 ? r : r * 0.45;
        const a = (i * Math.PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 6. Active Decoy Coin
    if (snap.decoy) {
      const c = this.tileCenter(snap.decoy.x, snap.decoy.y);
      const pulse = this.reducedMotion ? 0.35 : ((this.time * 2.2) % 1);
      ctx.save();
      ctx.strokeStyle = `rgba(246, 199, 107, ${(1 - pulse) * 0.75})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y, t * (0.3 + pulse * 0.7), 0, TWO_PI);
      ctx.stroke();
      ctx.fillStyle = '#f6c76b';
      ctx.beginPath();
      ctx.arc(c.x, c.y, t * 0.14, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    }

    // 7. Enemies (Sentries & Laser Cameras)
    for (const e of snap.enemies) {
      const ve = this.visualEnemies.get(e.id) || e;
      const cx = bx + (ve.x + 0.5) * t;
      const cy = by + (ve.y + 0.5) * t;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ve.angle);
      if (e.kind === 'cam') {
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = '#f6c76b';
        ctx.lineWidth = 2;
        roundedRectPath(ctx, -t * 0.22, -t * 0.16, t * 0.44, t * 0.32, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(t * 0.16, 0, t * 0.08, 0, TWO_PI);
        ctx.fill();
      } else {
        ctx.fillStyle = e.distractTimer > 0 ? '#38bdf8' : '#e2a84b';
        ctx.beginPath();
        ctx.arc(0, 0, t * 0.27, 0, TWO_PI);
        ctx.fill();
        ctx.fillStyle = '#080b13';
        ctx.beginPath();
        ctx.moveTo(t * 0.28, 0);
        ctx.lineTo(t * 0.04, -t * 0.14);
        ctx.lineTo(t * 0.04, t * 0.14);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      if (e.distractTimer > 0) {
        ctx.fillStyle = '#7dd3fc';
        ctx.font = `800 ${Math.max(11, Math.round(t * 0.26))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('?', cx, cy - t * 0.35);
      }
    }

    // 8. Stealth Operative
    const vp = this.visualPlayer || snap.player;
    const px = bx + (vp.x + 0.5) * t;
    const py = by + (vp.y + 0.5) * t;
    const hidden = snap.grid[snap.player.y]?.[snap.player.x] === '~';
    ctx.save();
    ctx.globalAlpha = hidden ? 0.62 : 1;
    ctx.fillStyle = '#5cc8ff';
    ctx.shadowColor = 'rgba(92, 200, 255, 0.7)';
    ctx.shadowBlur = hidden ? 4 : 14;
    ctx.beginPath();
    ctx.arc(px, py, t * 0.26, 0, TWO_PI);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#080b13';
    ctx.beginPath();
    ctx.arc(px, py, t * 0.1, 0, TWO_PI);
    ctx.fill();
    ctx.restore();

    this.juice.render(ctx, this.width, this.height);
    ctx.restore();
  }
}
