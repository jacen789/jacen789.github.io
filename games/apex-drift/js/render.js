/**
 * APEX DRIFT · Top-Down Neon Circuit & Ghost Car Canvas Renderer.
 * Zero ctx.roundRect (uses shared/canvas-path.js), additive 'lighter' nitro/spark glow via JuiceBox.
 */

import { clamp, lerp } from '../../../shared/app-kit.js';
import { fillRoundedRect, strokeRoundedRect } from '../../../shared/canvas-path.js';
import { sampleGhostAt } from './engine.js';

export class DriftRenderer {
  constructor(canvas, juice) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.juice = juice;
    this.w = 800;
    this.h = 450;
    this.dpr = 1;
    this.camX = 0;
    this.camY = 0;
    this.camZoom = 1;
    this.camReady = false;
    this.reducedMotion = false;
  }

  setReducedMotion(enabled) {
    this.reducedMotion = Boolean(enabled);
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
  }

  resetCamera(car) {
    this.camX = car.x;
    this.camY = car.y;
    this.camZoom = 1;
    this.camReady = true;
  }

  _drawCar(ctx, x, y, heading, opts = {}) {
    const { ghost = false, nitro = false, drifting = false, tier = 0 } = opts;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heading);

    if (ghost) {
      ctx.globalAlpha = 0.45;
    }

    // Nitro exhaust jets (additive)
    if (nitro && !ghost) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const flameLen = 22 + Math.random() * 16;
      for (const oy of [-5, 5]) {
        const g = ctx.createLinearGradient(-18, oy, -18 - flameLen, oy);
        g.addColorStop(0, '#fef08a');
        g.addColorStop(0.45, '#f59e0b');
        g.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-17, oy - 3);
        ctx.lineTo(-18 - flameLen, oy);
        ctx.lineTo(-17, oy + 3);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Headlight cones
    if (!ghost) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cone = ctx.createLinearGradient(16, 0, 125, 0);
      cone.addColorStop(0, 'rgba(186, 230, 253, 0.34)');
      cone.addColorStop(1, 'rgba(92, 200, 255, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(16, -8);
      ctx.lineTo(125, -34);
      ctx.lineTo(125, 34);
      ctx.lineTo(16, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Shadow
    if (!ghost) {
      fillRoundedRect(ctx, -19, -11, 38, 22, 6, 'rgba(0, 0, 0, 0.45)');
    }

    // Chassis body
    const bodyColor = ghost ? '#5cc8ff' : '#d9a74a';
    const rimColor = ghost ? '#e0f2fe' : (drifting ? (tier >= 3 ? '#fef08a' : '#5cc8ff') : '#f8fafc');
    fillRoundedRect(ctx, -18, -10, 36, 20, 6, bodyColor);
    strokeRoundedRect(ctx, -18, -10, 36, 20, 6, rimColor, 1.5);

    // Cockpit glass & racing stripe
    fillRoundedRect(ctx, -7, -7, 15, 14, 4, ghost ? 'rgba(12, 24, 42, 0.7)' : '#0f172a');
    ctx.fillStyle = ghost ? '#bae6fd' : '#fde68a';
    ctx.fillRect(8, -2, 8, 4);

    // Rear diffuser glow
    ctx.fillStyle = nitro ? '#fef08a' : '#fb7185';
    ctx.fillRect(-19, -7, 2.5, 4.5);
    ctx.fillRect(-19, 2.5, 2.5, 4.5);

    ctx.restore();
  }

  _drawMinimap(ctx, session, ghostPose) {
    const geom = session.geometry;
    const b = geom.bounds;
    const mapW = 124;
    const mapH = 78;
    const pad = 10;
    const mx = this.w - mapW - 14;
    const my = 54;
    if (this.w < 520 || this.h < 320) return;

    const spanX = Math.max(1, b.maxX - b.minX);
    const spanY = Math.max(1, b.maxY - b.minY);
    const scale = Math.min((mapW - pad * 2) / spanX, (mapH - pad * 2) / spanY);
    const ox = mx + mapW / 2 - ((b.minX + b.maxX) / 2) * scale;
    const oy = my + mapH / 2 - ((b.minY + b.maxY) / 2) * scale;

    fillRoundedRect(ctx, mx, my, mapW, mapH, 12, 'rgba(9, 13, 24, 0.74)');
    strokeRoundedRect(ctx, mx, my, mapW, mapH, 12, 'rgba(148, 163, 184, 0.24)', 1);

    ctx.beginPath();
    geom.samples.forEach((s, i) => {
      const px = ox + s.x * scale;
      const py = oy + s.y * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 4;
    ctx.stroke();

    if (ghostPose) {
      ctx.fillStyle = '#5cc8ff';
      ctx.beginPath();
      ctx.arc(ox + ghostPose.x * scale, oy + ghostPose.y * scale, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#f5b942';
    ctx.beginPath();
    ctx.arc(ox + session.car.x * scale, oy + session.car.y * scale, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  render(session, dtSec) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Deep dark titanium metropolitan backdrop
    ctx.fillStyle = '#080b13';
    ctx.fillRect(0, 0, this.w, this.h);

    if (!session) {
      ctx.restore();
      return;
    }

    const car = session.car;
    if (!this.camReady) this.resetCamera(car);

    // Chase camera with velocity lookahead & dynamic nitro zoom
    const lookX = car.x + car.vx * 0.22;
    const lookY = car.y + car.vy * 0.22;
    const smooth = 1 - Math.exp(-8 * dtSec);
    this.camX = lerp(this.camX, lookX, smooth);
    this.camY = lerp(this.camY, lookY, smooth);
    const baseZoom = clamp(Math.min(this.w / 820, this.h / 460), 0.72, 1.15);
    const targetZoom = baseZoom * (!this.reducedMotion && car.nitroActiveSec > 0 ? 0.90 : 1.0);
    this.camZoom = this.reducedMotion ? baseZoom : lerp(this.camZoom, targetZoom, 1 - Math.exp(-5 * dtSec));

    // World space transform
    ctx.save();
    const shakeX = this.reducedMotion ? 0 : this.juice.shakeX;
    const shakeY = this.reducedMotion ? 0 : this.juice.shakeY;
    ctx.translate(this.w * 0.5 + shakeX, this.h * 0.5 + shakeY);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    // Subtle blueprint grid in world space
    const grid = 90;
    const gx0 = Math.floor((this.camX - this.w) / grid) * grid;
    const gy0 = Math.floor((this.camY - this.h) / grid) * grid;
    ctx.strokeStyle = 'rgba(92, 200, 255, 0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = gx0; x <= this.camX + this.w; x += grid) {
      ctx.moveTo(x, this.camY - this.h);
      ctx.lineTo(x, this.camY + this.h);
    }
    for (let y = gy0; y <= this.camY + this.h; y += grid) {
      ctx.moveTo(this.camX - this.w, y);
      ctx.lineTo(this.camX + this.w, y);
    }
    ctx.stroke();

    // 1. Track Asphalt Ribbon + Outer Glow + Curbs
    const geom = session.geometry;
    const samples = geom.samples;
    const hw = geom.roadHalfWidth;

    const traceCenterline = () => {
      ctx.beginPath();
      for (let i = 0; i < samples.length; i += 1) {
        const s = samples[i];
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      }
      ctx.closePath();
    };

    // Outer shoulder halo
    traceCenterline();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(92, 200, 255, 0.16)';
    ctx.lineWidth = hw * 2 + 24;
    ctx.stroke();

    // Asphalt surface
    traceCenterline();
    ctx.strokeStyle = '#151c2c';
    ctx.lineWidth = hw * 2;
    ctx.stroke();

    // Center dashed racing guide
    traceCenterline();
    ctx.setLineDash([18, 22]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    // Inner & Outer glowing neon edge strips + apex curbs on high-curvature turns
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i < samples.length; i += 1) {
        const s = samples[i];
        const px = s.x + s.nx * side * hw;
        const py = s.y + s.ny * side * hw;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = side < 0 ? 'rgba(92, 200, 255, 0.72)' : 'rgba(217, 167, 74, 0.68)';
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // Highlight tight high-curvature apex clipping curbs
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
      ctx.lineWidth = 4.6;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      let inApex = false;
      for (let i = 0; i < samples.length; i += 1) {
        const s = samples[i];
        if (s.curvature >= 0.055) {
          const px = s.x + s.nx * side * (hw - 2);
          const py = s.y + s.ny * side * (hw - 2);
          if (!inApex) { ctx.moveTo(px, py); inApex = true; }
          else ctx.lineTo(px, py);
        } else {
          inApex = false;
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Start/Finish Checkered Laser Line at sample[0]
    const s0 = samples[0];
    ctx.save();
    ctx.translate(s0.x, s0.y);
    ctx.rotate(s0.heading);
    const cells = 10;
    const cellH = (hw * 2) / cells;
    for (let c = 0; c < cells; c += 1) {
      ctx.fillStyle = c % 2 === 0 ? '#f8fafc' : '#0f172a';
      ctx.fillRect(-6, -hw + c * cellH, 6, cellH);
      ctx.fillStyle = c % 2 === 0 ? '#0f172a' : '#f5b942';
      ctx.fillRect(0, -hw + c * cellH, 6, cellH);
    }
    ctx.restore();

    // 2. Twin Neon Tire Skid Marks
    if (session.skids.length > 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 1; i < session.skids.length; i += 1) {
        const a = session.skids[i - 1];
        const b = session.skids[i];
        if (Math.hypot(b.x1 - a.x1, b.y1 - a.y1) > 42) continue;
        const ageRatio = i / session.skids.length;
        ctx.strokeStyle = b.tier >= 3
          ? `rgba(254, 240, 138, ${ageRatio * 0.65})`
          : `rgba(92, 200, 255, ${ageRatio * 0.55})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(a.x1, a.y1);
        ctx.lineTo(b.x1, b.y1);
        ctx.moveTo(a.x2, a.y2);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Translucent Ghost Car Replay
    const lapElapsed = session.raceTimeSec - session.lapStartSec;
    const ghostPose = session.phase === 'racing' ? sampleGhostAt(session.ghostPlayback, lapElapsed) : null;
    if (ghostPose) {
      this._drawCar(ctx, ghostPose.x, ghostPose.y, ghostPose.heading, { ghost: true });
    }

    // 4. Player Car
    this._drawCar(ctx, car.x, car.y, car.heading, {
      nitro: car.nitroActiveSec > 0,
      drifting: car.drifting,
      tier: car.driftTier,
    });

    // World-space particles (sparks & nitro trails)
    this.juice.render(ctx, 0, 0);
    ctx.restore();

    // 5. Screen-space Nitro Warp Streaks, Sector Split Delta, Countdown & Minimap
    if (!this.reducedMotion && car.nitroActiveSec > 0 && session.phase === 'racing') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cx = this.w * 0.5;
      const cy = this.h * 0.5;
      const rad = Math.hypot(cx, cy);
      const streakAlpha = Math.min(0.45, car.nitroActiveSec * 0.5);
      for (let i = 0; i < 16; i += 1) {
        const ang = (i / 16) * Math.PI * 2 + (session.raceTimeSec * 2.4 % 0.4);
        const r0 = rad * (0.62 + (i % 3) * 0.06);
        const r1 = rad * 1.02;
        ctx.strokeStyle = i % 2 === 0
          ? `rgba(125, 211, 252, ${streakAlpha})`
          : `rgba(254, 240, 138, ${streakAlpha * 0.85})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
        ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (session.liveSplit && session.liveSplit.age < 2.2 && session.phase === 'racing') {
      const { sector, deltaSec, age } = session.liveSplit;
      const fade = age > 1.7 ? Math.max(0, (2.2 - age) / 0.5) : 1;
      const ahead = deltaSec <= 0;
      const label = `S${sector} ${ahead ? '' : '+'}${deltaSec.toFixed(2)}s`;
      const bw = 118;
      const bh = 28;
      const bx = Math.round((this.w - bw) * 0.5);
      const by = 58;
      ctx.save();
      ctx.globalAlpha = fade;
      fillRoundedRect(ctx, bx, by, bw, bh, 14, ahead ? 'rgba(6, 78, 59, 0.85)' : 'rgba(136, 19, 55, 0.85)');
      strokeRoundedRect(ctx, bx, by, bw, bh, 14, ahead ? '#34d399' : '#fb7185', 1.4);
      ctx.fillStyle = ahead ? '#a7f3d0' : '#fecdd3';
      ctx.font = '800 13px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, this.w * 0.5, by + bh * 0.5 + 0.5);
      ctx.restore();
    }

    if (session.phase === 'countdown') {
      const label = Math.max(1, Math.ceil(session.countdownSec));
      ctx.save();
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 72px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(label), this.w * 0.5, this.h * 0.44);
      ctx.restore();
    }

    this._drawMinimap(ctx, session, ghostPose);
    ctx.restore();
  }
}
