import { roundedRect } from '../../../shared/canvas-path.js';
import { createMulberry32 } from '../../../shared/rng.js';
/**
 * 《合星物语 · PLANET MERGE》Canvas 2D 程序化星球与轨道玻璃仓渲染器
 */

import {
  DANGER_GRACE_SEC,
  DANGER_Y,
  DROP_Y,
  FLOOR_Y,
  H,
  TIERS,
  W,
  WALL_LEFT,
  WALL_RIGHT,
} from './engine.js';

function createStars() {
  const stars = [];
  const rnd = createMulberry32(13379);
  for (let i = 0; i < 64; i++) {
    stars.push({
      x: rnd() * W,
      y: rnd() * H,
      r: 0.6 + rnd() * 1.35,
      phase: rnd() * Math.PI * 2,
      speed: 0.8 + rnd() * 1.8,
      tint: i % 5 === 0 ? '#fde68a' : i % 3 === 0 ? '#7dd3fc' : '#e2e8f0',
    });
  }
  return stars;
}

const STARS = createStars();

/**
 * 绘制任意一颗程序化星球（同时复用于主容器、暂存/预告槽与 11 级进化图谱）
 */
export function drawPlanet(ctx, tierIndex, x, y, r, opts = {}) {
  const spec = TIERS[Math.max(0, Math.min(TIERS.length - 1, tierIndex))];
  const angle = opts.angle ?? 0;
  const time = opts.time ?? 0;
  const squash = opts.squash ?? 0;
  const squashAngle = opts.squashAngle ?? 0;
  const scale = opts.scale ?? 1;
  const alpha = opts.alpha ?? 1;
  const showFace = opts.showFace !== undefined ? opts.showFace : r >= 13;
  const happy = Boolean(opts.happy);
  const danger = Boolean(opts.danger);
  const reducedMotion = Boolean(opts.reducedMotion);

  const drawR = Math.max(2, r * scale);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);

  // Squash & stretch along impact axis
  if (squash > 0.002) {
    ctx.rotate(squashAngle);
    ctx.scale(1 - squash * 0.72, 1 + squash * 0.72);
    ctx.rotate(-squashAngle);
  }

  // 1. Soft atmospheric / stellar outer glow
  if (tierIndex >= 4 || danger) {
    const glowR = drawR * (tierIndex >= 9 ? 1.5 : tierIndex >= 7 ? 1.32 : 1.2);
    const glow = ctx.createRadialGradient(0, 0, drawR * 0.65, 0, 0, glowR);
    if (danger) {
      glow.addColorStop(0, 'rgba(244, 63, 94, 0.38)');
      glow.addColorStop(1, 'rgba(244, 63, 94, 0)');
    } else if (tierIndex === 10) {
      glow.addColorStop(0, 'rgba(254, 240, 138, 0.52)');
      glow.addColorStop(0.55, 'rgba(251, 191, 36, 0.24)');
      glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    } else if (tierIndex === 9) {
      glow.addColorStop(0, 'rgba(251, 191, 36, 0.44)');
      glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    } else if (tierIndex === 8) {
      glow.addColorStop(0, 'rgba(224, 242, 254, 0.4)');
      glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    } else {
      glow.addColorStop(0, `${spec.color}44`);
      glow.addColorStop(1, `${spec.color}00`);
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, glowR, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Coronal solar rays behind Tier 9 & Tier 10
  if (spec.hasCorona && drawR >= 10) {
    const rays = tierIndex === 10 ? 14 : 10;
    const spin = reducedMotion ? 0 : time * (tierIndex === 10 ? 0.55 : 0.35);
    ctx.save();
    ctx.rotate(spin);
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2;
      const pulse = reducedMotion ? 1 : 1 + Math.sin(time * 3.2 + i * 1.3) * 0.08;
      const len = drawR * (tierIndex === 10 ? 1.34 : 1.24) * pulse;
      const halfW = (Math.PI / rays) * 0.55;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a - halfW) * drawR * 0.85, Math.sin(a - halfW) * drawR * 0.85);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.lineTo(Math.cos(a + halfW) * drawR * 0.85, Math.sin(a + halfW) * drawR * 0.85);
      ctx.closePath();
      ctx.fillStyle = tierIndex === 10
        ? (i % 2 === 0 ? 'rgba(254, 249, 195, 0.55)' : 'rgba(251, 191, 36, 0.38)')
        : 'rgba(251, 191, 36, 0.36)';
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Back arc of Saturn Ring (Tier 5)
  const ringTilt = -0.32 + Math.sin(angle * 0.5) * 0.12;
  if (spec.hasRing) {
    _drawSaturnRingHalf(ctx, drawR, ringTilt, true);
  }

  // 4. Main spherical body with 3D specular key lighting
  const bodyGrad = ctx.createRadialGradient(
    -drawR * 0.34,
    -drawR * 0.34,
    drawR * 0.08,
    0,
    0,
    drawR * 1.05
  );
  bodyGrad.addColorStop(0, spec.accent);
  bodyGrad.addColorStop(0.38, spec.color);
  bodyGrad.addColorStop(0.88, spec.shadow);
  bodyGrad.addColorStop(1, '#08101c');

  ctx.beginPath();
  ctx.arc(0, 0, drawR, 0, Math.PI * 2);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // 5. Clipped rotating surface art per tier
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, drawR, 0, Math.PI * 2);
  ctx.clip();
  ctx.rotate(angle);
  _drawPlanetSurface(ctx, tierIndex, drawR, reducedMotion ? 0 : time);
  ctx.restore();

  // 6. Subtle cool orbital rim light & crisp glossy specular crescent
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, drawR, 0, Math.PI * 2);
  ctx.clip();

  // Bottom-right ice-blue bounce rim
  const rimGrad = ctx.createRadialGradient(drawR * 0.48, drawR * 0.48, drawR * 0.1, drawR * 0.35, drawR * 0.35, drawR * 0.95);
  rimGrad.addColorStop(0, 'rgba(186, 230, 253, 0.32)');
  rimGrad.addColorStop(0.55, 'rgba(56, 189, 248, 0.06)');
  rimGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = rimGrad;
  ctx.fillRect(-drawR, -drawR, drawR * 2, drawR * 2);

  // Top-left glossy highlight bead
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.beginPath();
  ctx.ellipse(-drawR * 0.34, -drawR * 0.36, drawR * 0.28, drawR * 0.15, -Math.PI * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp subtle orbital rim stroke
  ctx.beginPath();
  ctx.arc(0, 0, drawR - 0.5, 0, Math.PI * 2);
  ctx.strokeStyle = tierIndex >= 8 ? 'rgba(255, 255, 255, 0.55)' : 'rgba(248, 250, 252, 0.22)';
  ctx.lineWidth = tierIndex >= 8 ? 1.5 : 1;
  ctx.stroke();

  // 7. Subtle cute minimal constellation eyes / glint
  if (showFace) {
    _drawMinimalFace(ctx, tierIndex, drawR, angle, happy, danger);
  }

  // 8. Front arc of Saturn Ring (Tier 5)
  if (spec.hasRing) {
    _drawSaturnRingHalf(ctx, drawR, ringTilt, false);
  }

  // 9. Danger pulsing ring if breaching
  if (danger) {
    const pulse = reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(time * 7.5);
    ctx.beginPath();
    ctx.arc(0, 0, drawR + 3 + pulse * 2.5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(244, 63, 94, ${0.45 + pulse * 0.45})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  ctx.restore();
}

function _drawSaturnRingHalf(ctx, r, tilt, isBack) {
  ctx.save();
  ctx.rotate(tilt);
  ctx.beginPath();
  if (isBack) {
    ctx.ellipse(0, 0, r * 1.56, r * 0.42, 0, Math.PI, Math.PI * 2);
  } else {
    ctx.ellipse(0, 0, r * 1.56, r * 0.42, 0, 0, Math.PI);
  }
  ctx.strokeStyle = isBack ? 'rgba(226, 168, 75, 0.45)' : 'rgba(254, 243, 199, 0.84)';
  ctx.lineWidth = Math.max(2, r * 0.18);
  ctx.stroke();

  ctx.beginPath();
  if (isBack) {
    ctx.ellipse(0, 0, r * 1.34, r * 0.34, 0, Math.PI, Math.PI * 2);
  } else {
    ctx.ellipse(0, 0, r * 1.34, r * 0.34, 0, 0, Math.PI);
  }
  ctx.strokeStyle = isBack ? 'rgba(180, 120, 35, 0.35)' : 'rgba(226, 168, 75, 0.72)';
  ctx.lineWidth = Math.max(1.2, r * 0.08);
  ctx.stroke();
  ctx.restore();
}

function _drawPlanetSurface(ctx, tier, r, time) {
  switch (tier) {
    case 0: {
      // 星尘：银白月面环形坑
      ctx.fillStyle = 'rgba(71, 85, 105, 0.32)';
      ctx.beginPath();
      ctx.arc(-r * 0.32, r * 0.14, r * 0.22, 0, Math.PI * 2);
      ctx.arc(r * 0.3, -r * 0.2, r * 0.16, 0, Math.PI * 2);
      ctx.arc(r * 0.12, r * 0.42, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 1: {
      // 冰卫：冰晶裂纹与霜白极冠
      ctx.fillStyle = 'rgba(240, 249, 255, 0.36)';
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.72, r * 0.68, r * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.42)';
      ctx.lineWidth = Math.max(1, r * 0.055);
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, -r * 0.1);
      ctx.lineTo(-r * 0.1, r * 0.18);
      ctx.lineTo(r * 0.55, -r * 0.08);
      ctx.moveTo(-r * 0.1, r * 0.18);
      ctx.lineTo(r * 0.15, r * 0.62);
      ctx.stroke();
      break;
    }
    case 2: {
      // 红火星：赤陶尘带与暗锈陨坑
      ctx.fillStyle = 'rgba(154, 52, 18, 0.34)';
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.18, r * 1.15, r * 0.22, 0.18, 0, Math.PI * 2);
      ctx.ellipse(0, r * 0.36, r * 1.05, r * 0.18, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(124, 45, 18, 0.36)';
      ctx.beginPath();
      ctx.arc(r * 0.32, -r * 0.25, r * 0.18, 0, Math.PI * 2);
      ctx.arc(-r * 0.38, r * 0.28, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 3: {
      // 翠林星：翡翠陆块与白云带
      ctx.fillStyle = 'rgba(15, 118, 110, 0.42)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.32, -r * 0.1, r * 0.44, r * 0.28, -0.4, 0, Math.PI * 2);
      ctx.ellipse(r * 0.36, r * 0.24, r * 0.38, r * 0.24, 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(240, 253, 250, 0.36)';
      ctx.lineWidth = Math.max(1.4, r * 0.08);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.62, -r * 0.34);
      ctx.quadraticCurveTo(0, -r * 0.46, r * 0.58, -r * 0.24);
      ctx.moveTo(-r * 0.45, r * 0.44);
      ctx.quadraticCurveTo(r * 0.08, r * 0.32, r * 0.52, r * 0.5);
      ctx.stroke();
      break;
    }
    case 4: {
      // 海蓝星：深海洋流与环流云弧
      ctx.fillStyle = 'rgba(3, 105, 161, 0.38)';
      ctx.beginPath();
      ctx.ellipse(0, r * 0.14, r * 1.15, r * 0.28, -0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(125, 211, 252, 0.3)';
      ctx.beginPath();
      ctx.ellipse(r * 0.26, -r * 0.22, r * 0.42, r * 0.22, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(240, 249, 255, 0.45)';
      ctx.lineWidth = Math.max(1.6, r * 0.085);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, -r * 0.15);
      ctx.quadraticCurveTo(-r * 0.1, -r * 0.34, r * 0.62, -r * 0.06);
      ctx.moveTo(-r * 0.54, r * 0.38);
      ctx.quadraticCurveTo(r * 0.05, r * 0.52, r * 0.66, r * 0.26);
      ctx.stroke();
      break;
    }
    case 5: {
      // 金环星：黄铜气态云带
      const bands = [
        { y: -0.44, h: 0.16, c: 'rgba(254, 243, 199, 0.32)' },
        { y: -0.14, h: 0.2, c: 'rgba(180, 83, 9, 0.28)' },
        { y: 0.16, h: 0.16, c: 'rgba(253, 224, 71, 0.24)' },
        { y: 0.44, h: 0.18, c: 'rgba(146, 64, 14, 0.34)' },
      ];
      for (const b of bands) {
        ctx.fillStyle = b.c;
        ctx.fillRect(-r * 1.1, b.y * r, r * 2.2, b.h * r);
      }
      break;
    }
    case 6: {
      // 赤焰星：熔岩裂隙与红巨星光斑
      ctx.fillStyle = 'rgba(136, 19, 55, 0.4)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.3, r * 0.25, r * 0.42, r * 0.3, 0.3, 0, Math.PI * 2);
      ctx.ellipse(r * 0.35, -r * 0.2, r * 0.36, r * 0.26, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(253, 186, 116, 0.65)';
      ctx.lineWidth = Math.max(1.5, r * 0.055);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, -r * 0.25);
      ctx.quadraticCurveTo(-r * 0.15, 0, r * 0.65, -r * 0.35);
      ctx.moveTo(-r * 0.4, r * 0.55);
      ctx.quadraticCurveTo(r * 0.12, r * 0.15, r * 0.68, r * 0.35);
      ctx.stroke();
      break;
    }
    case 7: {
      // 极光星：极光绸带与翡翠星云
      ctx.strokeStyle = 'rgba(167, 243, 208, 0.58)';
      ctx.lineWidth = Math.max(2, r * 0.12);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.8, -r * 0.28);
      ctx.bezierCurveTo(-r * 0.25, -r * 0.62, r * 0.25, r * 0.12, r * 0.82, -r * 0.18);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(125, 211, 252, 0.46)';
      ctx.lineWidth = Math.max(1.8, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(-r * 0.76, r * 0.28);
      ctx.bezierCurveTo(-r * 0.2, -r * 0.06, r * 0.3, r * 0.56, r * 0.8, r * 0.22);
      ctx.stroke();
      break;
    }
    case 8: {
      // 白矮星：高密度晶核同心折射环与星芒
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = Math.max(1.4, r * 0.04);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
      ctx.stroke();
      // Subtle diamond glint
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      _drawStarFour(ctx, 0, 0, r * 0.38, r * 0.09);
      break;
    }
    case 9: {
      // 超新星：炽金湍流光斑
      const core = ctx.createRadialGradient(0, 0, r * 0.05, 0, 0, r * 0.72);
      core.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
      core.addColorStop(0.55, 'rgba(254, 240, 138, 0.28)');
      core.addColorStop(1, 'rgba(217, 119, 6, 0)');
      ctx.fillStyle = core;
      ctx.fillRect(-r, -r, r * 2, r * 2);

      ctx.strokeStyle = 'rgba(254, 249, 195, 0.44)';
      ctx.lineWidth = Math.max(1.6, r * 0.055);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.66, time * 0.6, time * 0.6 + Math.PI * 1.15);
      ctx.stroke();
      break;
    }
    case 10: {
      // 耀阳主星：炽金白日冕与璀璨星核
      const sunCore = ctx.createRadialGradient(0, 0, r * 0.04, 0, 0, r * 0.84);
      sunCore.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      sunCore.addColorStop(0.42, 'rgba(254, 240, 138, 0.45)');
      sunCore.addColorStop(0.78, 'rgba(245, 158, 11, 0.2)');
      sunCore.addColorStop(1, 'rgba(217, 119, 6, 0)');
      ctx.fillStyle = sunCore;
      ctx.fillRect(-r, -r, r * 2, r * 2);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      _drawStarFour(ctx, 0, 0, r * 0.56, r * 0.11);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = Math.max(1.6, r * 0.04);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    default:
      break;
  }
}

function _drawStarFour(ctx, cx, cy, outerR, innerR) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function _drawMinimalFace(ctx, tier, r, angle, happy, danger) {
  ctx.save();
  // Keep face gently expressive and mostly upright as planet rolls
  ctx.rotate(Math.sin(angle) * 0.24);
  const eyeSpread = r * 0.26;
  const eyeY = -r * 0.04;
  const eyeR = Math.max(1.6, Math.min(4.8, r * 0.068));
  const darkInk = tier >= 8 ? '#0f172a' : '#08101c';

  ctx.strokeStyle = darkInk;
  ctx.fillStyle = darkInk;
  ctx.lineWidth = Math.max(1.3, r * 0.04);
  ctx.lineCap = 'round';

  if (happy) {
    // Joyful ^ ^ curved eyes right after fusion
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * eyeSpread, eyeY + eyeR * 0.3, eyeR * 1.1, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, eyeY + r * 0.1, r * 0.11, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else if (danger) {
    // Surprised o o eyes near danger line
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * eyeSpread, eyeY, eyeR * 1.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(side * eyeSpread - eyeR * 0.3, eyeY - eyeR * 0.3, eyeR * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = darkInk;
    }
    ctx.beginPath();
    ctx.arc(0, eyeY + r * 0.16, Math.max(1.6, r * 0.055), 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Calm starry glint eyes
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * eyeSpread, eyeY, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(side * eyeSpread - eyeR * 0.32, eyeY - eyeR * 0.32, eyeR * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = darkInk;
    }
    // Tiny subtle smile on larger planets
    if (r >= 22) {
      ctx.globalAlpha *= 0.72;
      ctx.beginPath();
      ctx.arc(0, eyeY + r * 0.09, r * 0.085, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export class PlanetRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.rings = [];
    this.popups = [];
    this.flashAlpha = 0;
    this.flashColor = '#fde68a';
    this.impactShake = 0;
    this.reducedMotion = false;
    this._setupDpr();
  }

  _setupDpr() {
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    this.dpr = dpr;
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  resize() {
    this._setupDpr();
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  resetEffects() {
    this.particles.length = 0;
    this.rings.length = 0;
    this.popups.length = 0;
    this.flashAlpha = 0;
    this.impactShake = 0;
  }

  _pushPopup(pop) {
    const minY = DANGER_Y + 26;
    const maxY = FLOOR_Y - 34;
    const baseY = Math.max(minY, Math.min(maxY, pop.y));
    const offsets = [0, -32, 32, -64, 64, -96];
    let bestY = baseY;
    let bestOverlap = Infinity;

    for (const off of offsets) {
      const candY = Math.max(minY, Math.min(maxY, baseY + off));
      let collisions = 0;
      for (const existing of this.popups) {
        if (Math.abs(existing.x - pop.x) < 86 && Math.abs(existing.y - candY) < 30) {
          collisions += 1;
        }
      }
      if (collisions === 0) {
        bestY = candY;
        break;
      }
      if (collisions < bestOverlap) {
        bestOverlap = collisions;
        bestY = candY;
      }
    }

    pop.y = bestY;
    if (this.popups.length >= 6) {
      // Evict the oldest smallest popup first so milestone banners remain visible.
      let evictIdx = 0;
      let evictScore = Infinity;
      for (let i = 0; i < this.popups.length; i++) {
        const p = this.popups[i];
        const score = (p.size || 14) + p.life * 2;
        if (score < evictScore) {
          evictScore = score;
          evictIdx = i;
        }
      }
      this.popups.splice(evictIdx, 1);
    }
    this.popups.push(pop);
  }

  ingestEvents(events) {
    for (const ev of events) {
      if (ev.type === 'merge') {
        this._spawnMergeFx(ev);
      } else if (ev.type === 'drop') {
        this._spawnDropPuff(ev);
      } else if (ev.type === 'shake') {
        this._spawnShakeFx(ev);
      } else if (ev.type === 'vaporize') {
        this._spawnVaporizeFx(ev);
      } else if (ev.type === 'shake_charge') {
        this._pushPopup({
          x: W * 0.5,
          y: DANGER_Y + 34,
          vy: -36,
          text: '✦ 晃动充能 +1',
          sub: '',
          color: '#7dd3fc',
          size: 14,
          life: 1.35,
          maxLife: 1.35,
        });
      } else if (ev.type === 'vaporize_charge') {
        this._pushPopup({
          x: W * 0.5,
          y: DANGER_Y + 52,
          vy: -36,
          text: '✦ 微尘净化 +1',
          sub: '',
          color: '#fde68a',
          size: 14,
          life: 1.35,
          maxLife: 1.35,
        });
      }
    }
  }

  _spawnDropPuff(ev) {
    if (this.reducedMotion) return;
    const spec = TIERS[ev.tier];
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (0.1 + (i / 5) * 0.8);
      const spd = 25 + Math.random() * 40;
      this.particles.push({
        x: ev.x + (Math.random() - 0.5) * spec.r * 0.6,
        y: ev.y - spec.r * 0.3,
        vx: Math.cos(a) * spd,
        vy: -Math.sin(a) * spd * 0.5,
        r: 1.8 + Math.random() * 1.8,
        color: spec.accent,
        life: 0.34,
        maxLife: 0.34,
        diamond: false,
      });
    }
  }

  _spawnShakeFx(ev) {
    const count = this.reducedMotion ? 6 : 16;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: WALL_LEFT + Math.random() * (WALL_RIGHT - WALL_LEFT),
        y: FLOOR_Y - 12 - Math.random() * 140,
        vx: ev.dir * (90 + Math.random() * 110),
        vy: -40 - Math.random() * 80,
        r: 2 + Math.random() * 2.2,
        color: i % 2 === 0 ? '#7dd3fc' : '#e2a84b',
        life: 0.55,
        maxLife: 0.55,
        diamond: true,
      });
    }
  }

  _spawnVaporizeFx(ev) {
    const cleared = ev.cleared || [];
    const perOrb = this.reducedMotion ? 4 : Math.max(6, Math.min(14, Math.floor(64 / Math.max(1, cleared.length))));

    for (const orb of cleared) {
      this.rings.push({
        x: orb.x,
        y: orb.y,
        r: orb.r * 0.45,
        maxR: orb.r * 2.4,
        color: '#fde68a',
        lineWidth: 2.6,
        life: 0.4,
        maxLife: 0.4,
      });
      this.rings.push({
        x: orb.x,
        y: orb.y,
        r: orb.r * 0.3,
        maxR: orb.r * 1.85,
        color: '#38bdf8',
        lineWidth: 1.8,
        life: 0.3,
        maxLife: 0.3,
      });

      for (let i = 0; i < perOrb; i++) {
        const a = (i / perOrb) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
        const spd = 65 + Math.random() * 135;
        this.particles.push({
          x: orb.x + Math.cos(a) * orb.r * 0.35,
          y: orb.y + Math.sin(a) * orb.r * 0.35,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 45,
          r: 2 + Math.random() * 2.4,
          color: i % 3 === 0 ? '#fef9c3' : i % 3 === 1 ? '#fbbf24' : '#7dd3fc',
          life: 0.48 + Math.random() * 0.34,
          maxLife: 0.82,
          diamond: true,
        });
      }
    }

    this._pushPopup({
      x: W * 0.5,
      y: DANGER_Y + 76,
      vy: -28,
      text: `✦ 微尘净化 ×${ev.count}`,
      sub: `+${ev.points}`,
      color: '#fde68a',
      size: 17,
      life: 1.4,
      maxLife: 1.4,
    });

    if (!this.reducedMotion) {
      this.flashAlpha = Math.max(this.flashAlpha, 0.11);
      this.flashColor = '#fde68a';
    }
  }

  _spawnMergeFx(ev) {
    const spec = TIERS[ev.tier];
    const baseR = spec.r;
    const isHighTier = ev.tier >= 5 || ev.annihilate;

    // Expanding golden & tier-colored shockwave rings
    this.rings.push({
      x: ev.x,
      y: ev.y,
      r: baseR * 0.45,
      maxR: baseR * (ev.isUltimate ? 3.0 : isHighTier ? 2.65 : 2.05),
      color: '#fde68a',
      lineWidth: ev.isUltimate ? 5 : isHighTier ? 4 : 3,
      life: ev.isUltimate ? 0.68 : isHighTier ? 0.54 : 0.42,
      maxLife: ev.isUltimate ? 0.68 : isHighTier ? 0.54 : 0.42,
    });
    this.rings.push({
      x: ev.x,
      y: ev.y,
      r: baseR * 0.35,
      maxR: baseR * (ev.isUltimate ? 2.4 : isHighTier ? 2.15 : 1.55),
      color: isHighTier ? '#38bdf8' : spec.color,
      lineWidth: isHighTier ? 3 : 2,
      life: isHighTier ? 0.44 : 0.32,
      maxLife: isHighTier ? 0.44 : 0.32,
    });

    // Tier 5+ high-tier tactile hitstop pop & dual golden/cyan harmonic shockwave
    if (isHighTier) {
      this.rings.push({
        x: ev.x,
        y: ev.y,
        r: baseR * 0.25,
        maxR: baseR * (ev.isUltimate ? 3.5 : 3.05),
        color: '#e2a84b',
        lineWidth: 2.2,
        life: 0.62,
        maxLife: 0.62,
      });
      if (!this.reducedMotion) {
        this.impactShake = Math.max(this.impactShake, Math.min(6.5, 2.8 + (ev.tier - 5) * 0.7));
        this.flashAlpha = Math.max(this.flashAlpha, ev.isUltimate ? 0.18 : ev.tier >= 7 ? 0.13 : 0.09);
        this.flashColor = ev.tier >= 7 ? spec.color : '#fde68a';
      }
    }

    // Sparkling particles
    const count = this.reducedMotion
      ? Math.min(10, 6 + ev.tier)
      : Math.min(48, 14 + ev.tier * 3 + (ev.chain > 1 ? 8 : 0) + (isHighTier ? 6 : 0));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const spd = (75 + Math.random() * (135 + ev.tier * 18));
      this.particles.push({
        x: ev.x + Math.cos(a) * baseR * 0.35,
        y: ev.y + Math.sin(a) * baseR * 0.35,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 30,
        r: 2 + Math.random() * (ev.isUltimate ? 4.2 : 2.8),
        color: i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? (isHighTier ? '#7dd3fc' : spec.accent) : spec.color,
        life: 0.45 + Math.random() * 0.38,
        maxLife: 0.83,
        diamond: i % 2 === 0,
      });
    }

    // Floating score / chain badge
    const clampedX = Math.max(66, Math.min(W - 66, ev.x));
    const clampedY = Math.max(DANGER_Y + 20, Math.min(FLOOR_Y - 24, ev.y - baseR * 0.4));
    const chainLabel = ev.chain >= 2 ? `${ev.chain}连合! ×${ev.multiplier.toFixed(1)}` : '';
    this._pushPopup({
      x: clampedX,
      y: clampedY,
      vy: -44,
      text: `+${ev.pts}`,
      sub: chainLabel,
      color: ev.chain >= 2 ? '#fde047' : spec.accent,
      size: ev.chain >= 3 ? 21 : ev.chain === 2 ? 18 : 15,
      life: ev.chain >= 2 ? 1.15 : 0.88,
      maxLife: ev.chain >= 2 ? 1.15 : 0.88,
    });

    // Milestone banner popup
    if (ev.annihilate) {
      this._pushPopup({
        x: W * 0.5,
        y: DANGER_Y + 72,
        vy: -22,
        text: '★ 双阳湮灭 · 超新星爆发!',
        sub: `+${ev.pts}`,
        color: '#fef08a',
        size: 18,
        life: 1.85,
        maxLife: 1.85,
      });
      if (!this.reducedMotion) {
        this.flashAlpha = 0.18;
        this.flashColor = '#fef08a';
      }
    } else if (ev.milestone) {
      this._pushPopup({
        x: W * 0.5,
        y: DANGER_Y + 64,
        vy: -24,
        text: ev.isUltimate ? `★ 终极里程碑 · ${spec.name}!` : `★ 合成 ${spec.name}!`,
        sub: spec.en,
        color: ev.isUltimate ? '#fef08a' : '#e2a84b',
        size: ev.isUltimate ? 18 : 16,
        life: 1.55,
        maxLife: 1.55,
      });
      if (!this.reducedMotion && ev.tier >= 7) {
        this.flashAlpha = 0.13;
        this.flashColor = spec.color;
      }
    }
  }

  update(dt) {
    const stepDt = Math.min(0.05, Math.max(0, dt));
    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - stepDt * 0.55);
    }
    if (this.impactShake > 0) {
      this.impactShake = Math.max(0, this.impactShake - stepDt * 26);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.life -= stepDt;
      if (ring.life <= 0) this.rings.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= stepDt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy += 260 * stepDt;
      pt.vx *= 0.985;
      pt.x += pt.vx * stepDt;
      pt.y += pt.vy * stepDt;
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= stepDt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y += pop.vy * stepDt;
      pop.vy *= 0.96;
    }
  }

  render(game) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Deep space backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#050b14');
    bg.addColorStop(0.52, '#081222');
    bg.addColorStop(1, '#060d18');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle cosmic nebula glow
    const neb = ctx.createRadialGradient(W * 0.5, H * 0.34, 10, W * 0.5, H * 0.45, W * 0.72);
    neb.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
    neb.addColorStop(0.65, 'rgba(226, 168, 75, 0.04)');
    neb.addColorStop(1, 'rgba(5, 10, 18, 0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, W, H);

    // Twinkling distant stars
    const t = game.time || 0;
    for (const s of STARS) {
      const tw = this.reducedMotion ? 0.55 : (0.35 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase)));
      ctx.globalAlpha = tw;
      ctx.fillStyle = s.tint;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Vessel shake & high-tier impact micro-punch transform
    let shakeDx = 0;
    let shakeDy = 0;
    if (game.shakeAnim > 0 && !this.reducedMotion) {
      const decay = game.shakeAnim / 0.44;
      shakeDx = Math.sin(game.shakeAnim * 54) * 7.5 * decay;
    }
    if (this.impactShake > 0.08 && !this.reducedMotion) {
      shakeDx += (Math.random() - 0.5) * 1.4 * this.impactShake;
      shakeDy += (Math.random() - 0.5) * 1.4 * this.impactShake;
    }

    ctx.save();
    ctx.translate(shakeDx, shakeDy);

    // 2. Glass containment chamber interior
    this._drawVesselBack(ctx, game);

    // 3. Danger line & grace timer indicator
    this._drawDangerLine(ctx, game);

    // 4. Predictive drop laser, landing ghost circle & floating dropper emitter
    if (game.state === 'playing') {
      this._drawDropper(ctx, game);
    }

    // 5. All planets inside vessel (+ subtle pulsing golden resonance halo on same-tier matches!)
    const showResonance = game.state === 'playing';
    const resPulse = this.reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(t * 5.2);
    for (const p of game.planets) {
      const isMatch = showResonance && p.tier === game.currentTier;
      if (isMatch) {
        this._drawResonanceHalo(ctx, p, resPulse);
      }

      const isBreaching = p.spawnImmunity <= 0 && (p.y - p.r) < DANGER_Y;
      drawPlanet(ctx, p.tier, p.x, p.y, p.r, {
        angle: p.angle,
        time: t,
        squash: p.squash,
        squashAngle: p.squashAngle,
        scale: p.popScale,
        happy: p.happyTimer > 0,
        danger: isBreaching && game.dangerTimer > 0.2,
        reducedMotion: this.reducedMotion,
      });

      if (isMatch) {
        ctx.save();
        ctx.strokeStyle = `rgba(253, 230, 138, ${0.42 + resPulse * 0.44})`;
        ctx.lineWidth = 1.9;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + 3.2 + resPulse * 2.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // 6. Expanding fusion shockwave rings + 7. Sparkling merge particles (additive bloom)
    if (this.rings.length > 0 || this.particles.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const ring of this.rings) {
        const prog = 1 - ring.life / ring.maxLife;
        const curR = ring.r + (ring.maxR - ring.r) * (1 - (1 - prog) * (1 - prog));
        ctx.globalAlpha = Math.max(0, (1 - prog) * 0.85);
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = Math.max(0.8, ring.lineWidth * (1 - prog * 0.6));
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, curR, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const pt of this.particles) {
        const alpha = Math.max(0, pt.life / pt.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.color;
        if (pt.diamond) {
          _drawStarFour(ctx, pt.x, pt.y, pt.r * 1.45, pt.r * 0.45);
        } else {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // 8. Glass vessel foreground bevels & titanium-brass clamps
    this._drawVesselFront(ctx, game);

    // 9. Floating merge & milestone badges
    this._drawPopups(ctx);

    ctx.restore();

    // Soft subtle milestone radial flash
    if (this.flashAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = this.flashAlpha;
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawResonanceHalo(ctx, planet, pulse) {
    const haloR = planet.r + 9 + pulse * 5;
    ctx.save();
    const grad = ctx.createRadialGradient(
      planet.x,
      planet.y,
      planet.r * 0.82,
      planet.x,
      planet.y,
      haloR
    );
    grad.addColorStop(0, `rgba(253, 230, 138, ${0.32 + pulse * 0.22})`);
    grad.addColorStop(0.55, `rgba(226, 168, 75, ${0.14 + pulse * 0.14})`);
    grad.addColorStop(1, 'rgba(226, 168, 75, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(planet.x, planet.y, haloR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawVesselBack(ctx, game) {
    const innerW = WALL_RIGHT - WALL_LEFT;
    const innerH = FLOOR_Y - DANGER_Y;

    // Subtle glass chamber tint below danger line
    const glassBg = ctx.createLinearGradient(WALL_LEFT, DANGER_Y, WALL_RIGHT, FLOOR_Y);
    glassBg.addColorStop(0, 'rgba(15, 29, 48, 0.48)');
    glassBg.addColorStop(0.5, 'rgba(9, 19, 34, 0.36)');
    glassBg.addColorStop(1, 'rgba(15, 29, 48, 0.52)');
    ctx.fillStyle = glassBg;
    ctx.beginPath();
    roundedRect(ctx, WALL_LEFT, DANGER_Y, innerW, innerH, [4, 4, 16, 16]);
    ctx.fill();

    // Faint telemetry calibration ticks on left/right inner glass
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let y = DANGER_Y + 56; y < FLOOR_Y - 24; y += 56) {
      ctx.beginPath();
      ctx.moveTo(WALL_LEFT + 3, y);
      ctx.lineTo(WALL_LEFT + 11, y);
      ctx.moveTo(WALL_RIGHT - 3, y);
      ctx.lineTo(WALL_RIGHT - 11, y);
      ctx.stroke();
    }

    // Faint vertical rail line at top
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(WALL_LEFT + 12, 16);
    ctx.lineTo(WALL_RIGHT - 12, 16);
    ctx.stroke();

    // Active chain shimmer on chamber base
    if (game.chainCount >= 2 && game.chainTimer > 0) {
      const glow = ctx.createLinearGradient(0, FLOOR_Y - 60, 0, FLOOR_Y);
      glow.addColorStop(0, 'rgba(226, 168, 75, 0)');
      glow.addColorStop(1, `rgba(226, 168, 75, ${Math.min(0.24, game.chainCount * 0.06)})`);
      ctx.fillStyle = glow;
      ctx.fillRect(WALL_LEFT, FLOOR_Y - 60, innerW, 60);
    }
  }

  _drawDangerLine(ctx, game) {
    const ratio = Math.min(1, game.dangerTimer / DANGER_GRACE_SEC);
    const active = ratio > 0.01;
    let minTop = FLOOR_Y;
    for (const p of game.planets) {
      if ((p.spawnImmunity || 0) <= 0) {
        const top = p.y - p.r;
        if (top < minTop) minTop = top;
      }
    }
    const proximity = Math.max(0, Math.min(1, (DANGER_Y + 95 - minTop) / 95));
    const pulse = (active || proximity > 0.1) && !this.reducedMotion
      ? 0.5 + 0.5 * Math.sin(game.time * (active ? 8 : 3.6 + proximity * 3.2))
      : 0.5;

    ctx.save();
    if (active || proximity > 0.15) {
      const bandAlpha = active
        ? 0.16 + pulse * 0.12
        : proximity * (0.08 + pulse * 0.07);
      const bandGrad = ctx.createLinearGradient(0, DANGER_Y - 12, 0, DANGER_Y + 12);
      const rgb = active || proximity > 0.72 ? '244, 63, 94' : '251, 191, 36';
      bandGrad.addColorStop(0, `rgba(${rgb}, 0)`);
      bandGrad.addColorStop(0.5, `rgba(${rgb}, ${bandAlpha.toFixed(3)})`);
      bandGrad.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = bandGrad;
      ctx.fillRect(WALL_LEFT + 2, DANGER_Y - 12, WALL_RIGHT - WALL_LEFT - 4, 24);
    }

    ctx.setLineDash([8, 6]);
    ctx.lineWidth = active ? 2.2 : 1.5 + proximity * 0.6;
    if (active) {
      ctx.strokeStyle = `rgba(244, 63, 94, ${(0.65 + pulse * 0.35).toFixed(3)})`;
    } else if (proximity > 0.72) {
      ctx.strokeStyle = `rgba(244, 63, 94, ${(0.52 + proximity * 0.25 + pulse * 0.18).toFixed(3)})`;
    } else if (proximity > 0.15) {
      ctx.strokeStyle = `rgba(251, 191, 36, ${(0.48 + proximity * 0.26 + pulse * 0.14).toFixed(3)})`;
    } else {
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.48)';
    }
    ctx.beginPath();
    ctx.moveTo(WALL_LEFT + 4, DANGER_Y);
    ctx.lineTo(WALL_RIGHT - 4, DANGER_Y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Small brass/amber boundary ticks
    ctx.fillStyle = active || proximity > 0.72
      ? '#f43f5e'
      : proximity > 0.2
        ? '#fbbf24'
        : 'rgba(226, 168, 75, 0.68)';
    ctx.fillRect(WALL_LEFT - 1, DANGER_Y - 3, 6, 6);
    ctx.fillRect(WALL_RIGHT - 5, DANGER_Y - 3, 6, 6);

    // Visible countdown pill & progress bar during danger grace window
    if (active) {
      const rem = Math.max(0, DANGER_GRACE_SEC - game.dangerTimer);
      const barW = (WALL_RIGHT - WALL_LEFT - 24) * (1 - ratio);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
      ctx.fillRect(WALL_LEFT + 12, DANGER_Y - 4, WALL_RIGHT - WALL_LEFT - 24, 3);
      ctx.fillStyle = ratio > 0.65 ? '#f43f5e' : '#fbbf24';
      ctx.fillRect(WALL_LEFT + 12, DANGER_Y - 4, Math.max(0, barW), 3);

      const pillText = `越界警戒 ${rem.toFixed(1)}s`;
      ctx.font = '700 12px ui-monospace, "JetBrains Mono", monospace';
      const tw = ctx.measureText(pillText).width + 18;
      const px = W * 0.5 - tw * 0.5;
      const py = DANGER_Y - 24;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = ratio > 0.65 ? '#f43f5e' : '#fbbf24';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      roundedRect(ctx, px, py, tw, 20, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = ratio > 0.65 ? '#fecdd3' : '#fef3c7';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pillText, W * 0.5, py + 10.5);
    }

    ctx.restore();
  }

  _drawDropper(ctx, game) {
    const spec = TIERS[game.currentTier];
    const x = game.aimX;
    const ready = game.dropCooldown <= 0;
    const bob = ready && !this.reducedMotion ? Math.sin(game.time * 3.8) * 1.6 : 0;
    const y = DROP_Y + bob;

    // Predict exact landing Y ignoring freshly dropped fast-falling planets
    const landY = game.predictDropY(game.aimX, game.currentTier, { ignoreFalling: true });
    let match = null;
    for (const p of game.planets) {
      if (p.tier !== game.currentTier) continue;
      if ((p.vy || 0) > 150 && (p.age || 0) < 0.85) continue;
      const dist = Math.hypot(x - p.x, landY - p.y);
      if (Math.abs(dist - spec.r - p.r) < .01) {
        match = p;
        break;
      }
    }

    const pulse = this.reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(game.time * 6.0);
    const beamStartY = y + spec.r * 0.65;
    const beamEndY = Math.max(beamStartY, landY - spec.r);

    ctx.save();
    const willMerge = !!match;
    if (ready && match) {
      ctx.strokeStyle = '#ffe896';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(match.x, match.y, match.r + 3 + pulse, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Sleek soft outer laser aura
    if (ready && beamEndY > beamStartY) {
      const auraGrad = ctx.createLinearGradient(x, beamStartY, x, beamEndY);
      auraGrad.addColorStop(0, willMerge ? 'rgba(253, 230, 138, 0.24)' : 'rgba(56, 189, 248, 0.2)');
      auraGrad.addColorStop(1, willMerge ? 'rgba(226, 168, 75, 0.08)' : 'rgba(56, 189, 248, 0.05)');
      ctx.strokeStyle = auraGrad;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x, beamStartY);
      ctx.lineTo(x, beamEndY);
      ctx.stroke();
    }

    // Crisp vertical laser drop line connecting dropper to predicted landing circle
    const beamGrad = ctx.createLinearGradient(x, beamStartY, x, landY);
    if (ready) {
      beamGrad.addColorStop(0, willMerge ? 'rgba(254, 240, 138, 0.9)' : 'rgba(125, 211, 252, 0.78)');
      beamGrad.addColorStop(1, willMerge ? 'rgba(226, 168, 75, 0.48)' : 'rgba(56, 189, 248, 0.28)');
    } else {
      beamGrad.addColorStop(0, 'rgba(148, 163, 184, 0.2)');
      beamGrad.addColorStop(1, 'rgba(148, 163, 184, 0.05)');
    }
    ctx.strokeStyle = beamGrad;
    ctx.lineWidth = ready ? 1.7 : 1.2;
    ctx.setLineDash([6, 5]);
    if (!this.reducedMotion && ready) {
      ctx.lineDashOffset = -(game.time * 28) % 11;
    }
    ctx.beginPath();
    ctx.moveTo(x, beamStartY);
    ctx.lineTo(x, ready ? beamEndY : landY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;

    // Crisp translucent predicted landing circle ghost (exact radius of current planet)
    if (ready && landY > y + spec.r * 0.75) {
      const ghostFill = ctx.createRadialGradient(x, landY, spec.r * 0.1, x, landY, spec.r);
      if (willMerge) {
        ghostFill.addColorStop(0, `rgba(254, 240, 138, ${0.22 + pulse * 0.1})`);
        ghostFill.addColorStop(0.75, `rgba(226, 168, 75, ${0.14 + pulse * 0.08})`);
        ghostFill.addColorStop(1, 'rgba(226, 168, 75, 0.04)');
      } else {
        ghostFill.addColorStop(0, `${spec.accent}24`);
        ghostFill.addColorStop(0.72, `${spec.color}1c`);
        ghostFill.addColorStop(1, `${spec.color}08`);
      }
      ctx.fillStyle = ghostFill;
      ctx.beginPath();
      ctx.arc(x, landY, spec.r, 0, Math.PI * 2);
      ctx.fill();

      // Outer dashed ghost perimeter ring
      ctx.strokeStyle = willMerge
        ? `rgba(253, 230, 138, ${0.68 + pulse * 0.3})`
        : `${spec.accent}88`;
      ctx.lineWidth = willMerge ? 2.1 : 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(x, landY, spec.r - 0.75, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Subtle inner solid precision ring & center reticle dot
      ctx.strokeStyle = willMerge ? 'rgba(226, 168, 75, 0.45)' : `${spec.color}55`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, landY, Math.max(3, spec.r - 4), 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = willMerge ? '#fef08a' : '#bae6fd';
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.arc(x, landY, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Mechanical titanium emitter clamp sliding along top rail
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = willMerge && ready ? '#fde68a' : '#e2a84b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    roundedRect(ctx, x - 16, 10, 32, 11, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = !ready ? '#64748b' : willMerge ? '#fde047' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(x, 15.5, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Preview planet suspended in dropper
    drawPlanet(ctx, game.currentTier, x, y, spec.r, {
      angle: 0,
      time: game.time,
      scale: ready ? 1 : 0.72,
      alpha: ready ? 0.98 : 0.34,
      showFace: true,
      reducedMotion: this.reducedMotion,
    });

    if (game.state === 'playing' && game.dropCount === 0 && !game.usedAi) {
      const cue = '左右瞄准 · 松手投放';
      ctx.save();
      ctx.font = '700 12px "Inter", "PingFang SC", system-ui, sans-serif';
      const tw = ctx.measureText(cue).width;
      const pw = tw + 20;
      const px = Math.max(WALL_LEFT + 6, Math.min(WALL_RIGHT - pw - 6, x - pw * 0.5));
      const py = Math.max(y + spec.r + 14, DANGER_Y + 18);
      ctx.beginPath();
      roundedRect(ctx, px, py, pw, 24, 12);
      ctx.fillStyle = 'rgba(9, 14, 26, 0.88)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.56)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cue, px + pw * 0.5, py + 12.5);
      ctx.restore();
    }
  }

  _drawVesselFront(ctx, game) {
    const innerW = WALL_RIGHT - WALL_LEFT;
    const innerH = FLOOR_Y - DANGER_Y;

    // Glass wall specular inner reflection streaks
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.16)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(WALL_LEFT + 5, DANGER_Y + 24);
    ctx.lineTo(WALL_LEFT + 5, FLOOR_Y - 28);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226, 168, 75, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(WALL_RIGHT - 5, DANGER_Y + 34);
    ctx.lineTo(WALL_RIGHT - 5, FLOOR_Y - 28);
    ctx.stroke();

    // Outer U-shaped Orbital Titanium glass frame
    const frameGrad = ctx.createLinearGradient(0, DANGER_Y, 0, FLOOR_Y);
    frameGrad.addColorStop(0, 'rgba(56, 189, 248, 0.52)');
    frameGrad.addColorStop(0.55, 'rgba(148, 163, 184, 0.44)');
    frameGrad.addColorStop(1, 'rgba(226, 168, 75, 0.72)');
    ctx.strokeStyle = frameGrad;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(WALL_LEFT, DANGER_Y);
    ctx.lineTo(WALL_LEFT, FLOOR_Y - 14);
    ctx.quadraticCurveTo(WALL_LEFT, FLOOR_Y, WALL_LEFT + 14, FLOOR_Y);
    ctx.lineTo(WALL_RIGHT - 14, FLOOR_Y);
    ctx.quadraticCurveTo(WALL_RIGHT, FLOOR_Y, WALL_RIGHT, FLOOR_Y - 14);
    ctx.lineTo(WALL_RIGHT, DANGER_Y);
    ctx.stroke();

    // Side thruster clamps (nod to cover.webp!)
    const midY = DANGER_Y + innerH * 0.48;
    const thrusterGlow = game.shakeAnim > 0 ? '#fde047' : '#38bdf8';
    for (const side of [WALL_LEFT, WALL_RIGHT]) {
      const isLeft = side === WALL_LEFT;
      ctx.fillStyle = '#0f1c2e';
      ctx.strokeStyle = '#e2a84b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      roundedRect(ctx, isLeft ? side - 6 : side - 2, midY - 20, 8, 40, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = thrusterGlow;
      ctx.fillRect(isLeft ? side - 4 : side + 1, midY - 10, 3, 20);
    }

    // Bottom titanium base plate
    ctx.fillStyle = 'rgba(226, 168, 75, 0.45)';
    ctx.beginPath();
    roundedRect(ctx, WALL_LEFT + innerW * 0.25, FLOOR_Y + 2, innerW * 0.5, 4, 2);
    ctx.fill();
    ctx.restore();
  }

  _drawPopups(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const pop of this.popups) {
      const ratio = Math.max(0, pop.life / pop.maxLife);
      const alpha = ratio > 0.2 ? 1 : ratio / 0.2;
      const scale = ratio > 0.85 ? 0.8 + ((1 - ratio) / 0.15) * 0.26 : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x, pop.y);
      ctx.scale(scale, scale);

      ctx.font = `900 ${pop.size}px Inter, system-ui, "PingFang SC", sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(5, 10, 18, 0.88)';
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);

      if (pop.sub) {
        ctx.font = '800 12px ui-monospace, "JetBrains Mono", "PingFang SC", sans-serif';
        ctx.lineWidth = 3.5;
        ctx.strokeText(pop.sub, 0, pop.size * 0.88);
        ctx.fillStyle = '#fef3c7';
        ctx.fillText(pop.sub, 0, pop.size * 0.88);
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

/**
 * 在迷你 Canvas 中绘制单个预览星球（供暂存槽、下一颗预告与进化图谱使用）
 */
export function renderPlanetPreview(canvas, tierIndex, opts = {}) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const cssW = opts.size || canvas.clientWidth || 36;
  const cssH = opts.size || canvas.clientHeight || 36;
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  if (tierIndex !== null && tierIndex !== undefined && tierIndex >= 0 && tierIndex < TIERS.length) {
    const spec = TIERS[tierIndex];
    const padRatio = spec.hasRing ? 0.3 : spec.hasCorona ? 0.34 : 0.4;
    const radius = opts.radius ?? Math.min(cssW, cssH) * padRatio;
    drawPlanet(ctx, tierIndex, cssW * 0.5, cssH * 0.5, radius, {
      angle: 0,
      time: 0.4,
      showFace: opts.showFace !== undefined ? opts.showFace : radius >= 11,
      alpha: opts.alpha ?? 1,
    });
  }
  ctx.restore();
}
