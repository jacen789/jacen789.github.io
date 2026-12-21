/**
 * Ultra-lean Canvas 2D Game Feel ("Juice") micro-engine.
 * Provides hitstop freeze, decaying trauma screen shake, additive 'lighter' spark bursts,
 * shockwave rings, screen impact flashes, floating combat/score callouts, and framerate-independent damping.
 */

import { prefersReducedMotion } from './view-transition.js';

export function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * Math.max(0, dt)));
}

export class JuiceBox {
  constructor(options = {}) {
    this.maxParticles = options.maxParticles || 160;
    this.particles = [];
    this.rings = [];
    this.texts = [];
    this.hitstopTimer = 0;
    this.trauma = 0;
    this.shakeMaxPx = 10;
    this.shakeX = 0;
    this.shakeY = 0;
    this.flashColor = '#ffffff';
    this.flashAlpha = 0;
    this.flashDecay = 5.5;
  }

  clear() {
    this.particles.length = 0;
    this.rings.length = 0;
    this.texts.length = 0;
    this.hitstopTimer = 0;
    this.trauma = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.flashAlpha = 0;
  }

  hitstop(seconds = 0.045) {
    if (prefersReducedMotion()) return;
    this.hitstopTimer = Math.max(this.hitstopTimer, seconds);
  }

  shake(amount = 0.35, maxPx = 10) {
    if (prefersReducedMotion()) return;
    this.trauma = Math.min(1, this.trauma + amount);
    this.shakeMaxPx = Math.max(this.shakeMaxPx, maxPx);
  }

  flash(color = '#ffffff', alpha = 0.22, decay = 5.5) {
    if (prefersReducedMotion()) return;
    this.flashColor = color;
    this.flashAlpha = Math.min(0.45, Math.max(this.flashAlpha, alpha));
    this.flashDecay = decay;
  }

  burst(x, y, opts = {}) {
    const reduced = prefersReducedMotion();
    const {
      count = 12,
      color = '#7dd3fc',
      speed = 170,
      size = 3,
      life = 0.42,
      gravity = 0,
      drag = 3.2,
      spread = Math.PI * 2,
      angle = 0,
      additive = true,
    } = opts;
    const total = reduced ? Math.min(4, count) : count;
    for (let i = 0; i < total; i += 1) {
      if (this.particles.length >= this.maxParticles) this.particles.shift();
      const theta = spread >= Math.PI * 2 - 0.01
        ? (i / total) * Math.PI * 2 + (Math.random() - 0.5) * 0.45
        : angle + (Math.random() - 0.5) * spread;
      const spd = speed * (0.45 + Math.random() * 0.75);
      const ttl = life * (0.75 + Math.random() * 0.45);
      this.particles.push({
        x,
        y,
        vx: Math.cos(theta) * spd,
        vy: Math.sin(theta) * spd,
        size: size * (0.7 + Math.random() * 0.65),
        life: ttl,
        maxLife: ttl,
        color,
        gravity,
        drag,
        additive,
      });
    }
  }

  ring(x, y, opts = {}) {
    const {
      color = '#7dd3fc',
      startRadius = 6,
      maxRadius = 56,
      life = 0.34,
      lineWidth = 2.6,
    } = opts;
    if (this.rings.length > 24) this.rings.shift();
    this.rings.push({
      x,
      y,
      color,
      startRadius,
      maxRadius: prefersReducedMotion() ? maxRadius * 0.7 : maxRadius,
      life,
      maxLife: life,
      lineWidth,
    });
  }

  floatText(x, y, text, opts = {}) {
    const {
      color = '#f8fafc',
      size = 15,
      life = 0.75,
      vy = -44,
      delay = 0,
      stroke = false,
    } = opts;
    if (this.texts.length > 24) this.texts.shift();
    this.texts.push({ x, y, text: String(text), color, size, life, maxLife: life, vy, delay, stroke });
  }

  step(dt) {
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - safeDt * 2.8);
      const mag = this.trauma * this.trauma * this.shakeMaxPx;
      this.shakeX = (Math.random() * 2 - 1) * mag;
      this.shakeY = (Math.random() * 2 - 1) * mag;
      if (this.trauma === 0) {
        this.shakeX = 0;
        this.shakeY = 0;
        this.shakeMaxPx = 10;
      }
    }

    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - safeDt * this.flashDecay);
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life -= safeDt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const dampFactor = Math.exp(-p.drag * safeDt);
      p.vx *= dampFactor;
      p.vy = p.vy * dampFactor + p.gravity * safeDt;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
    }

    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      const r = this.rings[i];
      r.life -= safeDt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }

    for (let i = this.texts.length - 1; i >= 0; i -= 1) {
      const t = this.texts[i];
      if (t.delay > 0) {
        t.delay -= safeDt;
        continue;
      }
      t.life -= safeDt;
      if (t.life <= 0) {
        this.texts.splice(i, 1);
        continue;
      }
      t.y += t.vy * safeDt;
      t.vy *= Math.exp(-2.2 * safeDt);
    }

    if (this.hitstopTimer > 0) {
      const leftover = safeDt - this.hitstopTimer;
      this.hitstopTimer = Math.max(0, this.hitstopTimer - safeDt);
      return leftover > 0 ? leftover : 0;
    }
    return safeDt;
  }

  applyShake(ctx) {
    if (!ctx || (this.shakeX === 0 && this.shakeY === 0)) return;
    ctx.translate(this.shakeX, this.shakeY);
  }

  render(ctx, width = 0, height = 0) {
    if (!ctx) return;

    if (this.rings.length > 0 || this.particles.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (let i = 0; i < this.rings.length; i += 1) {
        const r = this.rings[i];
        const t = 1 - r.life / r.maxLife;
        const easeOut = 1 - Math.pow(1 - t, 3);
        const radius = r.startRadius + (r.maxRadius - r.startRadius) * easeOut;
        ctx.globalAlpha = Math.max(0, (1 - t) * 0.85);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = Math.max(0.8, r.lineWidth * (1 - t * 0.65));
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      for (let i = 0; i < this.particles.length; i += 1) {
        const p = this.particles[i];
        const ratio = Math.max(0, p.life / p.maxLife);
        ctx.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
        ctx.globalAlpha = ratio * 0.92;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.6, p.size * (0.35 + ratio * 0.65)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (this.texts.length > 0) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < this.texts.length; i += 1) {
        const item = this.texts[i];
        if (item.delay > 0) continue;
        const ratio = Math.max(0, item.life / item.maxLife);
        ctx.globalAlpha = Math.min(1, ratio * 1.5);
        ctx.font = `800 ${item.size}px system-ui, -apple-system, sans-serif`;
        if (item.stroke) {
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = 'rgba(7, 10, 18, 0.92)';
          ctx.strokeText(item.text, item.x, item.y);
        } else {
          ctx.fillStyle = 'rgba(7, 10, 18, 0.72)';
          ctx.fillText(item.text, item.x, item.y + 1.5);
        }
        ctx.fillStyle = item.color;
        ctx.fillText(item.text, item.x, item.y);
      }
      ctx.restore();
    }

    if (this.flashAlpha > 0.005 && width > 0 && height > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.flashAlpha;
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}
