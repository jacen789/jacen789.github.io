/**
 * 《棱镜疾行 · PRISM RUNNER》纯 Canvas 2D 高速霓虹双轨渲染器（严格解耦，不导入 engine.js）
 */

import { roundedRectPath } from '../../../shared/canvas-path.js';
import { JuiceBox } from '../../../shared/juice.js';

const TWO_PI = Math.PI * 2;
const PX_PER_METER = 14;

export class PrismRunnerRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    this.width = 960;
    this.height = 540;
    this.dpr = 1;
    this.time = 0;
    this.reducedMotion = false;
    this.juice = new JuiceBox({ maxParticles: 220 });
    this.stars = Array.from({ length: 48 }, (_, i) => ({
      x: (i * 73) % 1000,
      y: (i * 41) % 1000,
      r: 0.8 + (i % 3) * 0.6,
      speed: 0.12 + (i % 4) * 0.08,
    }));
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  _runnerScreenX() {
    return Math.min(180, Math.max(88, Math.round(this.width * 0.28)));
  }

  resize(w, h, dpr = 1) {
    this.width = Math.max(260, Math.round(Number.isFinite(w) ? w : this.width));
    this.height = Math.max(200, Math.round(Number.isFinite(h) ? h : this.height));
    this.dpr = Math.min(2, Math.max(1, Number.isFinite(dpr) ? dpr : 1));
  }

  _corridorBounds(corridorH) {
    const scale = Math.min(1.45, Math.max(0.72, (this.height - 150) / corridorH));
    const h = corridorH * scale;
    const top = Math.round((this.height - h) * 0.5);
    return { top, h, scale };
  }

  triggerEvents(events, corridorH = 240) {
    const { top, scale } = this._corridorBounds(corridorH);
    const rx = this._runnerScreenX();
    const xShift = rx - 180;
    for (const ev of events || []) {
      const sy = top + (ev.y ?? 120) * scale;
      const sx = ev.x !== undefined ? ev.x + xShift : rx;
      if (ev.type === 'flip') {
        this.juice.burst(rx, sy, { color: '#5cc8ff', count: 8, speed: 120, size: 2.6, life: 0.28 });
      } else if (ev.type === 'land') {
        this.juice.burst(rx, sy, { color: '#e2a84b', count: 6, speed: 85, size: 2.2, life: 0.22 });
      } else if (ev.type === 'orb') {
        this.juice.burst(sx, sy, { color: '#fde68a', count: 10, speed: 130, size: 2.8, life: 0.34 });
        this.juice.ring(sx, sy, { color: '#f6c76b', maxRadius: 34, life: 0.25 });
      } else if (ev.type === 'shatter') {
        this.juice.hitstop(0.036);
        this.juice.shake(0.42, 9);
        this.juice.flash('#7dd3fc', 0.18, 5);
        this.juice.burst(sx, sy, { color: '#7dd3fc', count: 24, speed: 270, size: 4.2, life: 0.5, gravity: 180 });
        this.juice.burst(sx, sy, { color: '#fde68a', count: 12, speed: 210, size: 3.2, life: 0.44 });
        this.juice.ring(sx, sy, { color: '#5cc8ff', maxRadius: 82, life: 0.36, lineWidth: 3.5 });
        this.juice.floatText(sx + 18, sy - 20, `碎裂 ×${ev.combo}! +${ev.bonus}`, { color: '#7dd3fc', size: 15, stroke: true });
      } else if (ev.type === 'overdrive') {
        this.juice.shake(0.5, 11);
        this.juice.flash('#fde68a', 0.24, 4);
        this.juice.ring(rx, sy, { color: '#fde68a', maxRadius: 130, life: 0.52, lineWidth: 4 });
        this.juice.burst(rx, sy, { color: '#5eead4', count: 26, speed: 280, size: 3.8, life: 0.55 });
        this.juice.floatText(rx + 40, sy - 34, '✦ PRISM OVERDRIVE ×2!', { color: '#fde68a', size: 17, stroke: true });
      } else if (ev.type === 'graze') {
        this.juice.burst(sx, sy, { color: '#fde047', count: 10, speed: 140, size: 2.6, life: 0.32 });
        this.juice.floatText(sx + 14, sy - 22, `GRAZE ×${ev.combo}`, { color: '#fde047', size: 13, stroke: true });
      } else if (ev.type === 'crash') {
        this.juice.shake(0.7, 14);
        this.juice.flash('#f43f5e', 0.32, 3.6);
        this.juice.burst(sx, sy, { color: '#f43f5e', count: 30, speed: 280, size: 4.2, life: 0.65 });
      }
    }
  }

  step(dt) {
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    this.time += safeDt;
    return this.juice.step(safeDt);
  }

  render(game, bestMeters = 0, showPausedBadge = false) {
    if (!this.ctx || !game) return;
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const { top, h: cH, scale } = this._corridorBounds(game.corridorH);
    const bottom = top + cH;
    const rx = this._runnerScreenX();
    const xShift = rx - 180;
    const animT = this.reducedMotion ? 0 : this.time;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Deep space obsidian gradient + parallax stars
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#070a12');
    bg.addColorStop(0.5, '#0d1526');
    bg.addColorStop(1, '#070a12');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    for (const s of this.stars) {
      const parallax = this.reducedMotion ? 0 : game.distancePx * s.speed;
      const sx = ((s.x / 1000) * w - parallax) % w;
      const drawX = sx < 0 ? sx + w : sx;
      const drawY = (s.y / 1000) * h;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.fillRect(drawX, drawY, s.r * 2, s.r);
    }

    this.juice.applyShake(ctx);

    // 2. Track corridor & speed grid
    ctx.fillStyle = game.overdriveTimer > 0 ? 'rgba(14, 28, 44, 0.9)' : 'rgba(10, 16, 29, 0.86)';
    ctx.fillRect(0, top, w, cH);

    const gridStep = 64;
    const offset = -(game.distancePx % gridStep);
    ctx.strokeStyle = game.overdriveTimer > 0 ? 'rgba(253, 230, 138, 0.14)' : 'rgba(92, 200, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let gx = offset; gx < w; gx += gridStep) {
      ctx.beginPath();
      ctx.moveTo(gx, top);
      ctx.lineTo(gx, bottom);
      ctx.stroke();
    }

    // Dual glowing titanium rails (top ice-blue, bottom brass-gold; prismatic pulse in Overdrive)
    ctx.fillStyle = game.overdriveTimer > 0 ? '#5eead4' : '#5cc8ff';
    ctx.fillRect(0, top - 3, w, 3);
    ctx.fillStyle = game.overdriveTimer > 0 ? '#fde68a' : '#e2a84b';
    ctx.fillRect(0, bottom, w, 3);

    // 3. Personal Best Ghost Milestone Line & Finish Line
    if (bestMeters > 20) {
      const gx = bestMeters * PX_PER_METER - game.distancePx + rx;
      if (gx > -40 && gx < w + 40) {
        ctx.save();
        ctx.strokeStyle = 'rgba(246, 199, 107, 0.6)';
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(gx, top);
        ctx.lineTo(gx, bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#fde68a';
        ctx.font = '700 11px ui-monospace, monospace';
        ctx.fillText(`PB ${bestMeters}m`, gx + 6, top + 16);
        ctx.restore();
      }
    }

    if (game.sector.targetMeters > 0) {
      const fx = game.sector.targetMeters * PX_PER_METER - game.distancePx + rx;
      if (fx > -40 && fx < w + 80) {
        ctx.fillStyle = 'rgba(45, 212, 191, 0.25)';
        ctx.fillRect(fx - 10, top, 20, cH);
        ctx.strokeStyle = '#5eead4';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(fx, top);
        ctx.lineTo(fx, bottom);
        ctx.stroke();
      }
    }

    // 4. Entities (orbs, spikes, cyan prism glass, pulse drones)
    for (const ent of game.entities) {
      const sx = ent.x - game.distancePx + xShift;
      if (sx < -60 || sx > w + 80) continue;

      if (ent.kind === 'orb' && !ent.collected) {
        const sy = top + ent.y * scale;
        const pulse = this.reducedMotion ? 1 : 1 + 0.12 * Math.sin(animT * 7 + ent.id);
        ctx.save();
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(sx, sy, 9 * scale * pulse, 0, TWO_PI);
        ctx.stroke();
        ctx.fillStyle = 'rgba(246, 199, 107, 0.35)';
        ctx.fill();
        ctx.restore();
      } else if (ent.kind === 'spike') {
        const sh = ent.h * scale;
        const sw = ent.w * scale;
        const isBot = ent.lane === 'bottom';
        ctx.save();
        ctx.fillStyle = '#f43f5e';
        ctx.strokeStyle = '#fecdd3';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        if (isBot) {
          ctx.moveTo(sx - sw * 0.5, bottom);
          ctx.lineTo(sx, bottom - sh);
          ctx.lineTo(sx + sw * 0.5, bottom);
        } else {
          ctx.moveTo(sx - sw * 0.5, top);
          ctx.lineTo(sx, top + sh);
          ctx.lineTo(sx + sw * 0.5, top);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (ent.kind === 'glass' && !ent.shattered) {
        const gh = ent.h * scale;
        const gw = ent.w * scale;
        const y0 = ent.lane === 'bottom' ? bottom - gh : top;
        ctx.save();
        roundedRectPath(ctx, sx - gw * 0.5, y0 + 2, gw, gh - 4, 6);
        const grad = ctx.createLinearGradient(sx - gw * 0.5, y0, sx + gw * 0.5, y0 + gh);
        grad.addColorStop(0, 'rgba(125, 211, 252, 0.72)');
        grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.32)');
        grad.addColorStop(1, 'rgba(186, 230, 253, 0.75)');
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      } else if (ent.kind === 'drone') {
        const dy = top + (ent.y + Math.sin(game.elapsed * 3.4 + ent.phase) * 34) * scale;
        const dr = ent.r * scale;
        ctx.save();
        ctx.translate(sx, dy);
        ctx.rotate(animT * 2.5);
        ctx.fillStyle = '#fb923c';
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 8; i += 1) {
          const rad = i % 2 === 0 ? dr : dr * 0.52;
          const a = (i * Math.PI) / 4;
          if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Runner Ribbon Trail
    if (game.trail.length > 1) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < game.trail.length; i += 1) {
        const a = game.trail[i - 1];
        const b = game.trail[i];
        const frac = i / game.trail.length;
        ctx.strokeStyle = b.overdrive
          ? `rgba(94, 234, 212, ${frac * 0.92})`
          : b.dashing
            ? `rgba(125, 211, 252, ${frac * 0.9})`
            : `rgba(246, 199, 107, ${frac * 0.75})`;
        ctx.lineWidth = (b.dashing || b.overdrive ? 16 : 9) * frac * scale;
        ctx.beginPath();
        ctx.moveTo(a.x - game.distancePx + rx, top + a.y * scale);
        ctx.lineTo(b.x - game.distancePx + rx, top + b.y * scale);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Cybernetic Runner Avatar + Dash Charge Arc + Overdrive Magnetic Field
    const ry = top + game.py * scale;
    const pr = 16 * scale;
    if (game.overdriveTimer > 0) {
      const auraR = pr + 18 + (this.reducedMotion ? 0 : Math.sin(animT * 12) * 4);
      ctx.save();
      ctx.strokeStyle = 'rgba(253, 230, 138, 0.72)';
      ctx.fillStyle = 'rgba(94, 234, 212, 0.14)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(rx, ry, auraR, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(rx, ry);
    if (game.dashTimer > 0) {
      ctx.scale(1.38, 0.72);
    }
    ctx.fillStyle = game.overdriveTimer > 0 ? '#5eead4' : (game.dashTimer > 0 ? '#7dd3fc' : '#f6c76b');
    ctx.shadowColor = game.overdriveTimer > 0 ? '#fde68a' : (game.dashTimer > 0 ? '#5cc8ff' : '#e2a84b');
    ctx.shadowBlur = game.dashTimer > 0 || game.overdriveTimer > 0 ? 22 : 12;
    ctx.beginPath();
    ctx.moveTo(pr * 1.1, 0);
    ctx.lineTo(-pr * 0.85, -pr * 0.82 * game.gravDir);
    ctx.lineTo(-pr * 0.45, 0);
    ctx.lineTo(-pr * 0.85, pr * 0.82 * game.gravDir);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Dash readiness arc around runner
    const cdFrac = 1 - Math.min(1, game.dashCd / 1.55);
    ctx.save();
    ctx.strokeStyle = cdFrac >= 1 ? '#5cc8ff' : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(rx, ry, pr + 8, -Math.PI * 0.5, -Math.PI * 0.5 + TWO_PI * cdFrac);
    ctx.stroke();
    ctx.restore();

    // 7. Shatter-chain pips (or active Overdrive Fever bar) above corridor
    if (game.overdriveTimer > 0) {
      const barW = 190;
      const barX = Math.round((w - barW) * 0.5);
      const barY = Math.max(54, top - 28);
      const frac = Math.min(1, game.overdriveTimer / 5.0);
      ctx.save();
      roundedRectPath(ctx, barX, barY, barW, 18, 9);
      ctx.fillStyle = 'rgba(10, 20, 34, 0.9)';
      ctx.fill();
      roundedRectPath(ctx, barX + 2, barY + 2, (barW - 4) * frac, 14, 7);
      ctx.fillStyle = '#fde68a';
      ctx.fill();
      ctx.font = '800 10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(8, 11, 19, 0.92)';
      ctx.strokeText(`OVERDRIVE ×2 · ${game.overdriveTimer.toFixed(1)}s`, w * 0.5, barY + 9.5);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`OVERDRIVE ×2 · ${game.overdriveTimer.toFixed(1)}s`, w * 0.5, barY + 9.5);
      ctx.restore();
    } else if (game.shatterChain > 0) {
      const cx = w * 0.5;
      const cy = Math.max(60, top - 16);
      ctx.save();
      for (let i = 0; i < 3; i += 1) {
        ctx.fillStyle = i < game.shatterChain ? '#7dd3fc' : 'rgba(148, 163, 184, 0.25)';
        ctx.beginPath();
        ctx.arc(cx + (i - 1) * 14, cy, 4, 0, TWO_PI);
        ctx.fill();
      }
      ctx.restore();
    }

    // Progress bar along top rail for finite sectors
    if (game.sector.targetMeters > 0) {
      const pct = Math.min(1, game.getMeters() / game.sector.targetMeters);
      ctx.fillStyle = '#5eead4';
      ctx.fillRect(0, top - 3, w * pct, 3);
    }

    if (showPausedBadge) {
      ctx.save();
      ctx.fillStyle = 'rgba(6, 9, 16, 0.52)';
      ctx.fillRect(0, 0, w, h);
      roundedRectPath(ctx, w * 0.5 - 108, h * 0.5 - 26, 216, 52, 14);
      ctx.fillStyle = 'rgba(15, 22, 37, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fde68a';
      ctx.font = '800 15px system-ui, -apple-system, sans-serif';
      ctx.fillText('已暂停 · 按 P / Esc 继续', w * 0.5, h * 0.5 + 1);
      ctx.restore();
    }

    this.juice.render(ctx, w, h);
    ctx.restore();
  }
}
