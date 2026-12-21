/**
 * ZEN ORBIT · Minimalist Deep-Space Orbital Canvas Renderer (~130 lines).
 */

import { WORLD_H, WORLD_W } from './engine.js';

const BG_STARS = Array.from({ length: 48 }, (_, i) => ({
  x: ((i * 197) % 980) + 10,
  y: ((i * 131) % 540) + 10,
  r: 0.7 + (i % 3) * 0.55,
  a: 0.18 + (i % 5) * 0.1,
}));

export class OrbitRenderer {
  constructor(canvas, juice) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.juice = juice;
    this.reducedMotion = false;
    this.w = 960;
    this.h = 540;
    this.dpr = 1;
    this.scale = 1;
    this.ox = 0;
    this.oy = 0;
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.scale = Math.min(w / WORLD_W, h / WORLD_H);
    this.ox = (w - WORLD_W * this.scale) * 0.5;
    this.oy = (h - WORLD_H * this.scale) * 0.5;
  }

  clientToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.ox) / this.scale,
      y: (clientY - rect.top - this.oy) / this.scale,
    };
  }

  render(state, aimPreview, dragVec, timeSec) {
    const ctx = this.ctx;
    const animT = this.reducedMotion ? 0 : timeSec;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Deep obsidian starfield void
    const bg = ctx.createRadialGradient(this.w * 0.5, this.h * 0.45, 20, this.w * 0.5, this.h * 0.5, Math.max(this.w, this.h) * 0.72);
    bg.addColorStop(0, '#0e1628');
    bg.addColorStop(1, '#06080f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.translate(this.ox + this.juice.shakeX, this.oy + this.juice.shakeY);
    ctx.scale(this.scale, this.scale);

    // Subtle ambient stars
    for (const s of BG_STARS) {
      const alpha = this.reducedMotion ? s.a : s.a + Math.sin(animT * 1.6 + s.x) * 0.08;
      ctx.fillStyle = `rgba(186, 230, 253, ${alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1. Gravity Wells (Cyan attractors / Rose-amber repulsors)
    for (const b of state.stage.bodies) {
      const isRepel = b.m < 0;
      const core = isRepel ? '#fb7185' : '#38bdf8';
      const glow = isRepel ? 'rgba(251, 113, 133, 0.22)' : 'rgba(92, 200, 255, 0.24)';

      // Concentric field rings
      for (let ring = 1; ring <= 3; ring += 1) {
        const pulse = (animT * (isRepel ? 18 : -18) + ring * 26) % 78;
        const rr = b.r + (pulse < 0 ? pulse + 78 : pulse);
        ctx.strokeStyle = isRepel ? 'rgba(251, 113, 133, 0.14)' : 'rgba(92, 200, 255, 0.16)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, rr, 0, Math.PI * 2);
        ctx.stroke();
      }

      const rad = ctx.createRadialGradient(b.x, b.y, b.r * 0.3, b.x, b.y, b.r * 2.2);
      rad.addColorStop(0, glow);
      rad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rad;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 2.2, 0, Math.PI * 2);
      ctx.fill();

      const surf = ctx.createRadialGradient(b.x - b.r * 0.28, b.y - b.r * 0.28, 3, b.x, b.y, b.r);
      surf.addColorStop(0, isRepel ? '#fecdd3' : '#e0f2fe');
      surf.addColorStop(0.65, core);
      surf.addColorStop(1, isRepel ? '#881337' : '#0c4a6e');
      ctx.fillStyle = surf;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1b. Paired Wormhole Portals (Teal <-> Amber quantum link)
    if (Array.isArray(state.stage.portals) && state.stage.portals.length >= 2) {
      const [[ax, ay], [bx, by]] = state.stage.portals;
      ctx.save();
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.16)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);
      [[ax, ay, '#2dd4bf', 1], [bx, by, '#fbbf24', -1]].forEach(([px, py, col, dir]) => {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(animT * 2.2 * dir);
        const aura = ctx.createRadialGradient(0, 0, 4, 0, 0, 30);
        aura.addColorStop(0, 'rgba(45, 212, 191, 0.34)');
        aura.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, 0, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.6;
        ctx.setLineDash([9, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#08101c';
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
      ctx.restore();
    }

    // 2. Portal Goal Ring (locks until all stars collected)
    const [gx, gy] = state.stage.goal;
    const allCollected = state.stars.every((s) => s.collected);
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(animT * (allCollected ? 1.4 : 0.45));
    ctx.strokeStyle = allCollected ? '#fef08a' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = allCollected ? 3 : 2;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, state.goalR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = allCollected ? 'rgba(92, 200, 255, 0.7)' : 'rgba(148, 163, 184, 0.22)';
    ctx.beginPath();
    ctx.arc(0, 0, state.goalR * 0.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 3. Starlight Nodes
    for (const star of state.stars) {
      if (star.collected) continue;
      const pulse = this.reducedMotion ? 1 : 1 + Math.sin(animT * 4.5 + star.id) * 0.14;
      ctx.save();
      ctx.translate(star.x, star.y);
      ctx.rotate(animT * 0.9 + star.id);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const r = i % 2 === 0 ? 11 : 4.2;
        const a = (i / 8) * Math.PI * 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 3b. Last-Shot Ghost Trail Echo (precision calibration reference)
    if (state.phase === 'aim' && state.lastTrail?.length > 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      for (let i = 0; i < state.lastTrail.length; i += 1) {
        const pt = state.lastTrail[i];
        if (i === 0 || pt[2]) ctx.moveTo(pt[0], pt[1]);
        else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 4. Predictive Dotted Aim Arc + Elastic Sling Line
    if (state.phase === 'aim' && aimPreview.length > 1) {
      ctx.save();
      ctx.fillStyle = 'rgba(245, 185, 66, 0.72)';
      for (let i = 2; i < aimPreview.length; i += 2) {
        const alpha = 1 - i / aimPreview.length;
        ctx.globalAlpha = alpha * 0.82;
        ctx.beginPath();
        ctx.arc(aimPreview[i][0], aimPreview[i][1], 2.2 * alpha + 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      if (dragVec) {
        ctx.globalAlpha = 0.65;
        ctx.strokeStyle = '#d9a74a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(state.stage.start[0], state.stage.start[1]);
        ctx.lineTo(state.stage.start[0] - dragVec.dx, state.stage.start[1] - dragVec.dy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Additive Golden Orbital Ribbon Trail + Probe
    if (state.trail.length > 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = 1; i < state.trail.length; i += 1) {
        if (state.trail[i][2]) continue; // do not draw chord across wormhole warp
        const frac = i / state.trail.length;
        ctx.strokeStyle = `rgba(245, 185, 66, ${frac * 0.72})`;
        ctx.lineWidth = 1.2 + frac * 3.4;
        ctx.beginPath();
        ctx.moveTo(state.trail[i - 1][0], state.trail[i - 1][1]);
        ctx.lineTo(state.trail[i][0], state.trail[i][1]);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (state.phase !== 'crashed') {
      const p = state.probe;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }

    this.juice.render(ctx, 0, 0);
    ctx.restore();
  }
}
