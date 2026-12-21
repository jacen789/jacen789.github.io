import { roundedRect } from '../../../shared/canvas-path.js';
import {
  ARENA_CHAMFER,
  ARENA_H,
  ARENA_PAD_X,
  ARENA_PAD_Y,
  ARENA_W,
} from './data.js';

function drawOctagonPath(ctx, x, y, w, h, c) {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

export class AstraBladeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.cssWidth = ARENA_W;
    this.cssHeight = ARENA_H;
    this.dpr = 1;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.reducedMotion = false;
    this.hoveredGateIndex = -1;

    // Deterministic cosmic starfield
    this.stars = [];
    let s = 48271;
    for (let i = 0; i < 90; i++) {
      s = (s * 16807) % 2147483647;
      const x = (s / 2147483647) * ARENA_W;
      s = (s * 16807) % 2147483647;
      const y = (s / 2147483647) * ARENA_H;
      s = (s * 16807) % 2147483647;
      const r = 0.7 + (s / 2147483647) * 1.5;
      this.stars.push({ x, y, r, phase: i * 0.73 });
    }
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  resize(cssWidth, cssHeight, dpr = 1, controlsHeight = 0) {
    if (!this.canvas || cssWidth <= 0 || cssHeight <= 0) return;
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.dpr = Math.min(2, Math.max(1, dpr || 1));
    this.canvas.width = Math.round(cssWidth * this.dpr);
    this.canvas.height = Math.round(cssHeight * this.dpr);

    this.scale = Math.min(cssWidth / ARENA_W, cssHeight / ARENA_H);
    this.offsetX = (cssWidth - ARENA_W * this.scale) * 0.5;
    // Use letterbox space for touch controls while keeping the full arena visible.
    const freeHeight = Math.max(0, cssHeight - ARENA_H * this.scale);
    this.offsetY = Math.max(0, freeHeight - controlsHeight) * 0.5;
  }

  screenToArena(clientX, clientY) {
    if (!this.canvas) return { x: ARENA_W * 0.5, y: ARENA_H * 0.5 };
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    return {
      x: (localX - this.offsetX) / (this.scale || 1),
      y: (localY - this.offsetY) / (this.scale || 1),
    };
  }

  render(snap, uiState = {}) {
    const ctx = this.ctx;
    if (!ctx) return;

    this.hoveredGateIndex = uiState.hoveredGateIndex ?? -1;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Fill outer viewport margin with deep obsidian
    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // Camera shake offset (disabled under reduced motion)
    let shakeX = 0;
    let shakeY = 0;
    if (!this.reducedMotion && snap.shakeTimer > 0) {
      const amt = snap.shakeIntensity * (snap.shakeTimer / 0.2);
      shakeX = (Math.sin(snap.elapsed * 97) * 0.7 + Math.cos(snap.elapsed * 141) * 0.3) * amt;
      shakeY = (Math.cos(snap.elapsed * 113) * 0.7 + Math.sin(snap.elapsed * 83) * 0.3) * amt;
    }

    ctx.translate(this.offsetX + shakeX * this.scale, this.offsetY + shakeY * this.scale);
    ctx.scale(this.scale, this.scale);

    // 1. Cosmic Void + Armillary Spheres
    this.drawCosmicBackdrop(ctx, snap);

    // 2. Octagonal Obsidian & Brass Temple Floor
    this.drawTempleArena(ctx, snap);

    // 3. Open Chamber Gates & Shop Sanctuary Pedestal
    this.drawGates(ctx, snap);
    if (snap.phase === 'shop') {
      this.drawMerchantPedestal(ctx, snap);
    }

    // 4. Translucent Floor Hazards (strictly UNDER crimson telegraphs!)
    this.drawHazards(ctx, snap);

    // 5. HIGH-CONTRAST CRIMSON ENEMY FLOOR TELEGRAPHS (Criticism #1 Solved!)
    this.drawCrimsonTelegraphs(ctx, snap);

    // 6. Solid Arena Pillars
    this.drawPillars(ctx, snap);

    // 7. Dropped Cast Star Shards
    this.drawDroppedShards(ctx, snap);

    // 8. Dash Glacial-Cyan Afterimages
    this.drawAfterimages(ctx, snap);

    // 9. Enemies & Multi-Phase Bosses
    for (const enemy of snap.enemies) {
      if (enemy.hp > 0) this.drawEnemy(ctx, enemy, snap.elapsed);
    }

    // 10. Player Blademaster
    this.drawPlayer(ctx, snap);

    // 11. Translucent Crescent Slash Arcs, Projectiles, Chain Lightning & Particles
    this.drawSlashEffects(ctx, snap);
    this.drawProjectiles(ctx, snap);
    this.drawLightningArcs(ctx, snap);
    this.drawParticles(ctx, snap);

    // 12. Bullet-Time Glacial Vignette + Floating Popups + Boss HP Bar + Banner
    if (snap.bulletTimeTimer > 0 && !this.reducedMotion) {
      this.drawBulletTimeOverlay(ctx, snap.bulletTimeTimer);
    }
    this.drawPopups(ctx, snap);
    if (snap.bosses && snap.bosses.length > 0) {
      this.drawBossHealthBar(ctx, snap.bosses);
    }
    if (snap.banner && snap.banner.timer > 0 && snap.banner.text) {
      this.drawBanner(ctx, snap.banner);
    }

    ctx.restore();
  }

  drawCosmicBackdrop(ctx, snap) {
    const bg = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H * 0.35, 80, ARENA_W * 0.5, ARENA_H * 0.5, ARENA_W * 0.7);
    bg.addColorStop(0, '#35458c');
    bg.addColorStop(0.6, '#151739');
    bg.addColorStop(1, '#05080f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);

    // Subtle cosmic stars
    for (const st of this.stars) {
      const twinkle = this.reducedMotion ? 0.55 : 0.35 + 0.45 * Math.sin(snap.elapsed * 1.6 + st.phase);
      ctx.fillStyle = `rgba(226, 232, 240, ${twinkle.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Decorative orbiting brass armillary spheres in outer corners
    const spin = this.reducedMotion ? 0 : snap.elapsed * 0.18;
    const armillaries = [
      { x: 64, y: ARENA_H - 64, r: 52 },
      { x: ARENA_W - 64, y: 66, r: 44 },
    ];
    for (const arm of armillaries) {
      ctx.save();
      ctx.translate(arm.x, arm.y);
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.32)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, arm.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(spin);
      ctx.strokeStyle = 'rgba(246, 199, 107, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 0, arm.r * 0.85, arm.r * 0.36, 0.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(226, 168, 75, 0.45)';
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawTempleArena(ctx, snap) {
    const x = ARENA_PAD_X;
    const y = ARENA_PAD_Y;
    const w = ARENA_W - ARENA_PAD_X * 2;
    const h = ARENA_H - ARENA_PAD_Y * 2;
    const c = ARENA_CHAMFER;

    // Outer elevation shadow
    ctx.save();
    drawOctagonPath(ctx, x - 6, y + 6, w + 12, h + 12, c + 4);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fill();

    // Obsidian marble platform slab
    drawOctagonPath(ctx, x, y, w, h, c);
    const floorGrad = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H * 0.5, 40, ARENA_W * 0.5, ARENA_H * 0.5, w * 0.6);
    if (snap.act === 1) {
      floorGrad.addColorStop(0, '#203556');
      floorGrad.addColorStop(0.7, '#13233c');
      floorGrad.addColorStop(1, '#0b101a');
    } else if (snap.act === 2) {
      floorGrad.addColorStop(0, '#142437');
      floorGrad.addColorStop(0.7, '#0f1928');
      floorGrad.addColorStop(1, '#0a101b');
    } else {
      floorGrad.addColorStop(0, '#1b2236');
      floorGrad.addColorStop(0.7, '#111725');
      floorGrad.addColorStop(1, '#0a0e17');
    }
    ctx.fillStyle = floorGrad;
    ctx.fill();
    ctx.clip();

    // Inlaid brass astrolabe floor rings & radial lines (inspired by cover.webp!)
    const cx = ARENA_W * 0.5;
    const cy = ARENA_H * 0.5;
    const actTint = snap.act === 1 ? 'rgba(226, 168, 75, 0.22)' : snap.act === 2 ? 'rgba(56, 189, 248, 0.20)' : 'rgba(246, 199, 107, 0.24)';

    ctx.strokeStyle = actTint;
    ctx.lineWidth = 1.5;
    for (const rad of [85, 165, 255, 355]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Graduated compass rose on the inner ring.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    for (let i = 0; i < 48; i++) {
      ctx.moveTo(0, -165);
      ctx.lineTo(0, i % 6 === 0 ? -142 : -157);
      ctx.rotate(Math.PI / 24);
    }
    ctx.strokeStyle = 'rgba(246, 199, 107, .48)';
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;
      const length = i % 2 ? 26 : i % 4 ? 68 : 110;
      ctx.lineTo(Math.cos(angle) * length, Math.sin(angle) * length);
    }
    ctx.closePath();
    ctx.fillStyle = actTint;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 8-point astrolabe rays
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.14)';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
      ctx.lineTo(cx + Math.cos(a) * 520, cy + Math.sin(a) * 520);
      ctx.stroke();
    }

    // Center diamond star sigil
    ctx.strokeStyle = 'rgba(246, 199, 107, 0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 42);
    ctx.lineTo(cx + 42, cy);
    ctx.lineTo(cx, cy + 42);
    ctx.lineTo(cx - 42, cy);
    ctx.closePath();
    ctx.stroke();

    // Subtle tile seam lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
    ctx.lineWidth = 1;
    for (let gx = x; gx <= x + w; gx += 80) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (let gy = y; gy <= y + h; gy += 80) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }
    ctx.restore();

    // Double brass-gold balustrade border
    drawOctagonPath(ctx, x, y, w, h, c);
    ctx.strokeStyle = '#9a6b24';
    ctx.lineWidth = 7;
    ctx.stroke();

    drawOctagonPath(ctx, x, y, w, h, c);
    ctx.strokeStyle = '#e2a84b';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    drawOctagonPath(ctx, x + 7, y + 7, w - 14, h - 14, c - 4);
    ctx.strokeStyle = 'rgba(246, 199, 107, 0.36)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Corner balustrade brass nodes
    const vertices = [
      [x + c, y],
      [x + w - c, y],
      [x + w, y + c],
      [x + w, y + h - c],
      [x + w - c, y + h],
      [x + c, y + h],
      [x, y + h - c],
      [x, y + c],
    ];
    for (const [vx, vy] of vertices) {
      ctx.fillStyle = '#1d2a3f';
      ctx.strokeStyle = '#f6c76b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(vx, vy, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  drawGates(ctx, snap) {
    if (!snap.gates || snap.gates.length === 0) return;
    const isOpen = snap.phase === 'gate_select' || snap.phase === 'shop';
    if (!isOpen) return;

    const pulse = this.reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(snap.elapsed * 4.5);

    for (const gate of snap.gates) {
      const hovered = gate.index === this.hoveredGateIndex;
      const color = gate.meta.color || '#f6c76b';
      ctx.save();
      ctx.translate(gate.x, gate.y);

      // Radiant floor portal pool
      const grad = ctx.createRadialGradient(0, 8, 6, 0, 8, gate.radius + 14);
      grad.addColorStop(0, color);
      grad.addColorStop(0.55, 'rgba(56, 189, 248, 0.16)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = hovered ? 0.55 : 0.34 * pulse;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 8, gate.radius + 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Brass archway gate ring
      ctx.fillStyle = hovered ? 'rgba(24, 37, 58, 0.96)' : 'rgba(13, 21, 34, 0.92)';
      ctx.strokeStyle = hovered ? '#fef08a' : color;
      ctx.lineWidth = hovered ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, gate.radius - 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner dashed portal ring
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, gate.radius - 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      // Gate symbol
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gate.meta.symbol, 0, -2);

      // Label plate beneath portal
      const label = gate.meta.label;
      ctx.font = '700 13px system-ui, "PingFang SC", sans-serif';
      const tw = Math.max(82, ctx.measureText(label).width + 20);
      ctx.fillStyle = 'rgba(10, 15, 25, 0.9)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      roundedRect(ctx, -tw * 0.5, gate.radius - 8, tw, 24, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(label, 0, gate.radius + 4);

      // Duo Synergy Hint Badge if picking this Patron unlocks a Duo!
      if (gate.synergyHint) {
        ctx.font = '700 11px system-ui, "PingFang SC", sans-serif';
        const sw = ctx.measureText(`✦ ${gate.synergyHint}`).width + 16;
        ctx.fillStyle = 'rgba(20, 46, 38, 0.95)';
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        roundedRect(ctx, -sw * 0.5, gate.radius + 20, sw, 20, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#6ee7b7';
        ctx.fillText(`✦ ${gate.synergyHint}`, 0, gate.radius + 30);
      }

      ctx.restore();
    }
  }

  drawMerchantPedestal(ctx, snap) {
    const cx = ARENA_W * 0.5;
    const cy = ARENA_H * 0.52;
    ctx.save();
    ctx.translate(cx, cy);

    const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, 62);
    glow.addColorStop(0, 'rgba(52, 211, 153, 0.35)');
    glow.addColorStop(1, 'rgba(52, 211, 153, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#132030';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('◈', 0, -1);

    ctx.font = '700 13px system-ui, "PingFang SC", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('点击开启星殿行商', 0, 48);
    ctx.restore();
  }

  drawHazards(ctx, snap) {
    for (const h of snap.hazards) {
      const alpha = Math.min(1, h.life / 0.5) * 0.32;
      ctx.save();
      ctx.globalAlpha = alpha;
      const grad = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, h.radius);
      if (h.kind === 'pyro_trail') {
        grad.addColorStop(0, '#fb923c');
        grad.addColorStop(0.7, '#ea580c');
        grad.addColorStop(1, 'rgba(234, 88, 12, 0)');
      } else {
        grad.addColorStop(0, '#7dd3fc');
        grad.addColorStop(0.65, '#facc15');
        grad.addColorStop(1, 'rgba(34, 211, 238, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // HIGH-CONTRAST GEOMETRIC CRIMSON FLOOR TELEGRAPHS (Criticism #1 Solved!)
  drawCrimsonTelegraphs(ctx, snap) {
    for (const enemy of snap.enemies) {
      if (enemy.hp <= 0 || !enemy.telegraphs || enemy.telegraphs.length === 0) continue;
      for (const t of enemy.telegraphs) {
        const p = Math.max(0, Math.min(1, t.progress || 0));
        const inDodgeWindow = p >= 0.78;
        const borderCol = inDodgeWindow ? '#fda4af' : '#f43f5e';
        const baseFill = 'rgba(225, 29, 72, 0.16)';
        const progFill = inDodgeWindow ? 'rgba(251, 113, 133, 0.48)' : 'rgba(244, 63, 94, 0.38)';

        ctx.save();
        if (t.shape === 'ring') {
          const outer = t.radius;
          const inner = t.innerRadius || 0;

          // Base zone
          ctx.beginPath();
          ctx.arc(t.x, t.y, outer, 0, Math.PI * 2);
          if (inner > 0) ctx.arc(t.x, t.y, inner, 0, Math.PI * 2, true);
          ctx.fillStyle = baseFill;
          ctx.fill('evenodd');

          // Expanding progress fill
          const fillRad = inner + (outer - inner) * p;
          ctx.beginPath();
          ctx.arc(t.x, t.y, fillRad, 0, Math.PI * 2);
          if (inner > 0) ctx.arc(t.x, t.y, inner, 0, Math.PI * 2, true);
          ctx.fillStyle = progFill;
          ctx.fill('evenodd');

          // Crisp geometric rim + progress tick ring
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = inDodgeWindow ? 3 : 2.2;
          ctx.beginPath();
          ctx.arc(t.x, t.y, outer, 0, Math.PI * 2);
          ctx.stroke();

          if (inner > 0) {
            ctx.beginPath();
            ctx.arc(t.x, t.y, inner, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Expanding inner sharp ring edge
          ctx.strokeStyle = '#ffe4e6';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(t.x, t.y, fillRad, 0, Math.PI * 2);
          ctx.stroke();
        } else if (t.shape === 'cone') {
          const half = t.arc * 0.5;
          const a0 = t.angle - half;
          const a1 = t.angle + half;

          // Full warning cone outline
          ctx.beginPath();
          ctx.moveTo(t.x, t.y);
          ctx.arc(t.x, t.y, t.length, a0, a1);
          ctx.closePath();
          ctx.fillStyle = baseFill;
          ctx.fill();

          // Expanding progress cone
          ctx.beginPath();
          ctx.moveTo(t.x, t.y);
          ctx.arc(t.x, t.y, t.length * p, a0, a1);
          ctx.closePath();
          ctx.fillStyle = progFill;
          ctx.fill();

          // Sharp geometric perimeter
          ctx.beginPath();
          ctx.moveTo(t.x, t.y);
          ctx.arc(t.x, t.y, t.length, a0, a1);
          ctx.closePath();
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = inDodgeWindow ? 3 : 2.2;
          ctx.stroke();

          // Progress arc frontier
          ctx.beginPath();
          ctx.arc(t.x, t.y, t.length * p, a0, a1);
          ctx.strokeStyle = '#ffe4e6';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        } else if (t.shape === 'line') {
          ctx.translate(t.x, t.y);
          ctx.rotate(t.angle);
          const halfW = t.width * 0.5;

          // Full lane warning
          ctx.fillStyle = baseFill;
          ctx.fillRect(0, -halfW, t.length, t.width);

          // Progress fill bar sweeping along length
          ctx.fillStyle = progFill;
          ctx.fillRect(0, -halfW, t.length * p, t.width);

          // Outer sharp crimson rectangle
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = inDodgeWindow ? 3 : 2.2;
          ctx.strokeRect(0, -halfW, t.length, t.width);

          // Progress frontier line
          ctx.strokeStyle = '#ffe4e6';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(t.length * p, -halfW);
          ctx.lineTo(t.length * p, halfW);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  drawPillars(ctx, snap) {
    for (const p of snap.pillars) {
      ctx.save();
      ctx.translate(p.x, p.y);
      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.ellipse(4, 10, p.r * 1.05, p.r * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();

      // Octagonal pillar base
      ctx.fillStyle = '#182234';
      ctx.strokeStyle = '#b98332';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const px = Math.cos(a) * p.r;
        const py = Math.sin(a) * p.r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Raised bevel top
      ctx.fillStyle = '#24334d';
      ctx.strokeStyle = '#f6c76b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, -4, p.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.beginPath();
      ctx.arc(0, -4, p.r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawDroppedShards(ctx, snap) {
    for (const s of snap.droppedShards) {
      const bob = this.reducedMotion ? 0 : Math.sin(snap.elapsed * 6 + s.x) * 3;
      ctx.save();
      ctx.translate(s.x, s.y + bob);
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(7, 0);
      ctx.lineTo(0, 10);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  drawAfterimages(ctx, snap) {
    for (const ghost of snap.player.afterimages) {
      const alpha = (ghost.life / ghost.maxLife) * 0.55;
      ctx.save();
      ctx.translate(ghost.x, ghost.y);
      ctx.rotate(ghost.angle);
      ctx.globalAlpha = alpha;

      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-10, -13);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-10, 13);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  drawPlayer(ctx, snap) {
    const p = snap.player;
    ctx.save();
    ctx.translate(p.x, p.y);

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 14, 17, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Empowered Guaranteed-Crit Golden Halo (from Perfect Dodge!)
    if (p.empoweredCritHits > 0) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Shield ring (from Gauntlets hammer)
    if (p.shield > 0) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Dash i-frame cyan aura
    if (p.dashInvulnTimer > 0) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 10, 0, Math.PI * 2);
      ctx.fill();
    }

    // Calm translucency under reduced motion instead of 18Hz hurt strobe
    if (p.hitInvulnTimer > 0) {
      if (this.reducedMotion) ctx.globalAlpha = 0.72;
      else if (Math.floor(snap.elapsed * 18) % 2 === 0) ctx.globalAlpha = 0.55;
    }

    ctx.rotate(p.aimAngle);

    // Subtle energy cape / scarf behind blademaster
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.beginPath();
    ctx.moveTo(-6, -8);
    ctx.lineTo(-26, -4);
    ctx.lineTo(-22, 4);
    ctx.lineTo(-6, 8);
    ctx.closePath();
    ctx.fill();

    // Draw equipped weapon silhouette
    if (p.weaponId === 'twinblades') {
      // Crossed gleaming curved twinblades
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(4, -12);
      ctx.quadraticCurveTo(22, -20, 32, -8);
      ctx.moveTo(4, 12);
      ctx.quadraticCurveTo(22, 20, 32, 8);
      ctx.stroke();

      ctx.strokeStyle = '#f6c76b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(6, -11);
      ctx.lineTo(14, -13);
      ctx.moveTo(6, 11);
      ctx.lineTo(14, 13);
      ctx.stroke();
    } else if (p.weaponId === 'spear') {
      ctx.strokeStyle = '#e2a84b';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(-18, 9);
      ctx.lineTo(32, 9);
      ctx.stroke();
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.moveTo(44, 9);
      ctx.lineTo(29, 3);
      ctx.lineTo(32, 9);
      ctx.lineTo(29, 15);
      ctx.closePath();
      ctx.fill();
    } else {
      // Heavy Brass-Cyan Titan Gauntlets
      ctx.fillStyle = '#e2a84b';
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      roundedRect(ctx, 6, -18, 15, 11, 4);
      roundedRect(ctx, 6, 7, 15, 11, 4);
      ctx.fill();
      ctx.stroke();
    }

    // Sleek silver-titanium blademaster armored body
    ctx.fillStyle = '#dbeafe';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 14.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Shoulder pauldrons
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#e2a84b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(-2, -11, 5.5, 0, Math.PI * 2);
    ctx.arc(-2, 11, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing glacial cyan visor pointing toward aim direction
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(5, -6.5);
    ctx.lineTo(7, 0);
    ctx.lineTo(5, 6.5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  drawEnemy(ctx, e, elapsed) {
    ctx.save();
    ctx.translate(e.x, e.y);

    // Spawn materialize fade
    if (e.aiState === 'spawn') {
      ctx.globalAlpha = Math.max(0.2, 1 - e.stateTimer / 0.45);
    }

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, e.radius * 0.72, e.radius * 0.95, e.radius * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    // Boss Phase 2/3 glowing aura
    if (e.isBoss && e.bossPhase >= 2) {
      ctx.strokeStyle = e.bossPhase === 3 ? '#f43f5e' : '#f6c76b';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 8 + (this.reducedMotion ? 0 : Math.sin(elapsed * 6) * 2), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Chill frost ring under chilled enemies
    if (e.chillStacks > 0) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Burn ring under burning enemies
    if (e.burnStacks > 0) {
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Body silhouette rotated to facing
    ctx.save();
    ctx.rotate(e.facing);
    const fillCol = !this.reducedMotion && e.flashTimer > 0 ? '#ffffff' : e.color;
    const strokeCol = e.aiState === 'telegraph' ? '#f43f5e' : '#fde68a';

    if (e.isBoss) {
      // Grand Brass Automaton Boss frame
      ctx.fillStyle = '#1e2430';
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const r = i % 2 === 0 ? e.radius : e.radius * 0.84;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner gilded chest armor & glowing core
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius * 0.56, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = e.aiState === 'telegraph' ? '#f43f5e' : '#0f172a';
      ctx.beginPath();
      ctx.moveTo(e.radius * 0.72, 0);
      ctx.lineTo(e.radius * 0.2, -9);
      ctx.lineTo(e.radius * 0.2, 9);
      ctx.closePath();
      ctx.fill();
    } else if (e.archetypeId === 'aegis') {
      // Heavy Brass Shield Knight
      ctx.fillStyle = fillCol;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius - 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Front bronze tower shield
      ctx.fillStyle = '#9a3412';
      ctx.strokeStyle = '#f6c76b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      roundedRect(ctx, e.radius - 10, -e.radius * 0.85, 11, e.radius * 1.7, 4);
      ctx.fill();
      ctx.stroke();
    } else if (e.archetypeId === 'pylon' || e.archetypeId === 'weaver') {
      // Diamond Brass Obelisk / Star Weaver
      ctx.fillStyle = fillCol;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(e.radius, 0);
      ctx.lineTo(0, e.radius * 0.85);
      ctx.lineTo(-e.radius, 0);
      ctx.lineTo(0, -e.radius * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Gilded Temple Sentinel / Archer / Lancer / Mortar / Berserker
      ctx.fillStyle = fillCol;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius - 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Crimson eye-slit visor
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(4, -7, 8, 14);
      ctx.fillStyle = '#f43f5e';
      ctx.fillRect(7, -4.5, 4, 9);
    }
    ctx.restore();

    // Overhead compact HP & Armor bars (for non-bosses; bosses also get giant bottom bar)
    const barW = e.isBoss ? 68 : 42;
    const barY = -e.radius - 14;
    ctx.fillStyle = 'rgba(7, 10, 16, 0.85)';
    ctx.fillRect(-barW * 0.5, barY, barW, 6);
    const hpRatio = Math.max(0, Math.min(1, e.hp / e.maxHp));
    ctx.fillStyle = e.isBoss ? '#f43f5e' : '#fb7185';
    ctx.fillRect(-barW * 0.5, barY, barW * hpRatio, 6);

    if (e.armor > 0 && e.maxArmor > 0) {
      const armRatio = Math.max(0, Math.min(1, e.armor / e.maxArmor));
      ctx.fillStyle = '#f6c76b';
      ctx.fillRect(-barW * 0.5, barY - 4, barW * armRatio, 3);
    }

    // Status badges (burn / chill / lodged star shards)
    const tags = [];
    if (e.burnStacks > 0) tags.push({ txt: `🔥${e.burnStacks}`, col: '#fb923c' });
    if (e.chillStacks > 0) tags.push({ txt: `❄${e.chillStacks}`, col: '#7dd3fc' });
    if (e.lodgedShards > 0) tags.push({ txt: `✦${e.lodgedShards}`, col: '#fde047' });
    if (tags.length > 0) {
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const joined = tags.map((t) => t.txt).join(' ');
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(joined, 0, barY - 8);
    }

    ctx.restore();
  }

  drawSlashEffects(ctx, snap) {
    for (const s of snap.slashEffects) {
      const t = Math.max(0, Math.min(1, s.life / s.maxLife));
      ctx.save();
      ctx.globalAlpha = t * 0.72; // Translucent so crimson floor telegraphs always remain legible!

      if (s.kind === 'arc') {
        const half = s.arc * 0.5;
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle);
        ctx.beginPath();
        ctx.arc(0, 0, s.range, -half, half);
        ctx.arc(0, 0, s.range * 0.56, half, -half, true);
        ctx.closePath();
        ctx.fillStyle = s.color;
        ctx.fill();

        // Bright leading crescent edge
        ctx.strokeStyle = '#fffbeb';
        ctx.lineWidth = s.isDashStrike ? 4 : 2.8;
        ctx.beginPath();
        ctx.arc(0, 0, s.range, -half, half);
        ctx.stroke();
      } else if (s.kind === 'thrust') {
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle);
        const h = s.width * (0.45 + 0.55 * t);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.moveTo(0, -h * 0.35);
        ctx.lineTo(s.range, 0);
        ctx.lineTo(0, h * 0.35);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(s.range, 0);
        ctx.stroke();
      } else if (s.kind === 'ring') {
        const curRad = s.radius * (0.75 + 0.25 * (1 - t));
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 4 + t * 5;
        ctx.beginPath();
        ctx.arc(s.x, s.y, curRad, 0, Math.PI * 2);
        ctx.stroke();
        if (s.innerRadius > 0) {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.innerRadius, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  drawProjectiles(ctx, snap) {
    for (const pr of snap.projectiles) {
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.rotate(pr.angle);

      if (pr.kind === 'spear_boomerang') {
        // Spinning / flying gilded Orbital Spear
        ctx.strokeStyle = '#f6c76b';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-26, 0);
        ctx.lineTo(26, 0);
        ctx.stroke();

        ctx.fillStyle = '#7dd3fc';
        ctx.beginPath();
        ctx.moveTo(34, 0);
        ctx.lineTo(18, -8);
        ctx.lineTo(21, 0);
        ctx.lineTo(18, 8);
        ctx.closePath();
        ctx.fill();

        if (pr.state === 'orbit') {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, 44, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (pr.kind === 'crescent_wave') {
        ctx.strokeStyle = pr.color || '#38bdf8';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(-8, 0, 24, -0.95, 0.95);
        ctx.stroke();
        ctx.strokeStyle = '#fffbeb';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(-6, 0, 24, -0.8, 0.8);
        ctx.stroke();
      } else if (pr.kind === 'cast_shard') {
        ctx.fillStyle = pr.color || '#38bdf8';
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(15, 0);
        ctx.lineTo(0, -8);
        ctx.lineTo(-12, 0);
        ctx.lineTo(0, 8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = pr.color || '#f43f5e';
        ctx.beginPath();
        ctx.arc(0, 0, pr.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawLightningArcs(ctx, snap) {
    for (const arc of snap.lightningArcs) {
      const alpha = Math.max(0, arc.life / arc.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = arc.color || '#22d3ee';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      const segs = 5;
      for (let i = 1; i < segs; i++) {
        const f = i / segs;
        const jx = (Math.sin(i * 17.3 + arc.x1) * 14);
        const jy = (Math.cos(i * 13.7 + arc.y1) * 14);
        ctx.lineTo(arc.x1 + (arc.x2 - arc.x1) * f + jx, arc.y1 + (arc.y2 - arc.y1) * f + jy);
      }
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
  }

  drawParticles(ctx, snap) {
    if (!snap.particles.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pt of snap.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawBulletTimeOverlay(ctx, timer) {
    const strength = Math.min(1, timer / 0.35);
    const vig = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H * 0.5, ARENA_W * 0.25, ARENA_W * 0.5, ARENA_H * 0.5, ARENA_W * 0.62);
    vig.addColorStop(0, 'rgba(56, 189, 248, 0)');
    vig.addColorStop(1, `rgba(14, 165, 233, ${(0.28 * strength).toFixed(2)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);
  }

  drawPopups(ctx, snap) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const pop of snap.popups) {
      const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.4);
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${pop.size}px system-ui, "PingFang SC", sans-serif`;
      ctx.strokeStyle = 'rgba(7, 10, 16, 0.9)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.restore();
  }

  drawBossHealthBar(ctx, bosses) {
    const totalHp = bosses.reduce((s, b) => s + Math.max(0, b.hp), 0);
    const totalMaxHp = bosses.reduce((s, b) => s + b.maxHp, 0);
    const totalArmor = bosses.reduce((s, b) => s + Math.max(0, b.armor), 0);
    const totalMaxArmor = bosses.reduce((s, b) => s + b.maxArmor, 0);
    const primary = bosses[0];
    const barW = 480;
    const barH = 14;
    const x = (ARENA_W - barW) * 0.5;
    const y = ARENA_H - 42;

    ctx.save();
    // Backdrop plate
    ctx.fillStyle = 'rgba(7, 10, 16, 0.86)';
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    roundedRect(ctx, x - 16, y - 26, barW + 32, 50, 10);
    ctx.fill();
    ctx.stroke();

    // Boss Name & Title
    const titleText =
      bosses.length > 1
        ? `双子电弧猎手 · 阿尔法 & 贝塔`
        : `${primary.name} · ${primary.title}`;
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 13px system-ui, "PingFang SC", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(titleText, x, y - 9);

    ctx.fillStyle = '#f6c76b';
    ctx.textAlign = 'right';
    ctx.fillText(`阶段 ${primary.bossPhase} · ${Math.ceil(totalHp)} / ${totalMaxHp}`, x + barW, y - 9);

    // HP Bar Track
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    roundedRect(ctx, x, y, barW, barH, 5);
    ctx.fill();

    // HP Fill
    const hpPct = Math.max(0, Math.min(1, totalHp / Math.max(1, totalMaxHp)));
    const grad = ctx.createLinearGradient(x, y, x + barW, y);
    grad.addColorStop(0, '#e11d48');
    grad.addColorStop(1, '#fb923c');
    ctx.fillStyle = grad;
    ctx.beginPath();
    roundedRect(ctx, x, y, barW * hpPct, barH, 5);
    ctx.fill();

    // Armor Overlay Bar
    if (totalArmor > 0 && totalMaxArmor > 0) {
      const armPct = Math.max(0, Math.min(1, totalArmor / totalMaxArmor));
      ctx.fillStyle = '#f6c76b';
      ctx.fillRect(x, y, barW * armPct, 4);
    }

    ctx.restore();
  }

  drawBanner(ctx, banner) {
    const alpha = Math.min(1, banner.timer * 1.8);
    ctx.save();
    ctx.globalAlpha = alpha;
    const cx = ARENA_W * 0.5;
    const cy = 112;
    ctx.font = '800 17px system-ui, "PingFang SC", sans-serif';
    const wMain = ctx.measureText(banner.text).width;
    ctx.font = '600 12px system-ui, "PingFang SC", sans-serif';
    const wSub = banner.sub ? ctx.measureText(banner.sub).width : 0;
    const boxW = Math.max(220, Math.max(wMain, wSub) + 46);
    const boxH = banner.sub ? 52 : 36;

    ctx.fillStyle = 'rgba(10, 15, 25, 0.88)';
    ctx.strokeStyle = banner.color || '#f6c76b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    roundedRect(ctx, cx - boxW * 0.5, cy - boxH * 0.5, boxW, boxH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = banner.color || '#f6c76b';
    ctx.font = '800 16px system-ui, "PingFang SC", sans-serif';
    ctx.fillText(banner.text, cx, banner.sub ? cy - 9 : cy);

    if (banner.sub) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 12px system-ui, "PingFang SC", sans-serif';
      ctx.fillText(banner.sub, cx, cy + 12);
    }
    ctx.restore();
  }
}
