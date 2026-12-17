import { clamp } from './math.js';

let _emberGlowSprite = null;
const _bisectScratch = {
  x: 0,
  y: 0,
  id: 0,
  kind: 'ronin',
  radius: 16,
  petals: [],
  flashTimer: 0,
  aimAngle: 0,
  shieldAngle: 0,
  shieldHalfArc: 1.18,
  lungeTimer: 0,
  lungeDirX: 0,
  lungeDirY: 0,
};

function getEmberGlowSprite() {
  if (_emberGlowSprite) return _emberGlowSprite;
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas');
  off.width = 128;
  off.height = 128;
  const octx = off.getContext('2d');
  if (!octx) return null;
  const grad = octx.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(251, 146, 60, 0.36)');
  grad.addColorStop(1, 'rgba(229, 72, 77, 0)');
  octx.fillStyle = grad;
  octx.beginPath();
  octx.arc(64, 64, 64, 0, Math.PI * 2);
  octx.fill();
  _emberGlowSprite = off;
  return off;
}

export function drawEnemySilhouette(ctx, e, themeId = 'ink', timeSec = 0, { localSpace = false } = {}) {
  const isPaper = themeId === 'paper';
  const threat = isPaper ? '#c82b30' : '#e5484d';
  const darkMetal = isPaper ? '#272932' : '#181b24';
  const brass = isPaper ? '#b88224' : '#e2a84b';
  const ivory = isPaper ? '#faf6ec' : '#f4f1ea';
  const flash = e.flashTimer > 0;

  ctx.save();
  if (!localSpace) {
    ctx.translate(e.x, e.y);
  }

  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 5, e.radius * 0.95, e.radius * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  if (e.kind === 'oni') {
    const coreColor = flash ? ivory : threat;
    ctx.strokeStyle = brass;
    ctx.lineWidth = 2.6;

    for (const side of [-1, 1]) {
      ctx.fillStyle = brass;
      ctx.beginPath();
      ctx.moveTo(side * 12, -16);
      ctx.quadraticCurveTo(side * 34, -36, side * 44, -20);
      ctx.quadraticCurveTo(side * 28, -22, side * 18, -8);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = darkMetal;
    ctx.beginPath();
    ctx.moveTo(0, -e.radius);
    ctx.lineTo(e.radius * 0.95, -e.radius * 0.35);
    ctx.lineTo(e.radius * 0.78, e.radius * 0.75);
    ctx.lineTo(0, e.radius);
    ctx.lineTo(-e.radius * 0.78, e.radius * 0.75);
    ctx.lineTo(-e.radius * 0.95, -e.radius * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = coreColor;
    ctx.beginPath();
    ctx.moveTo(-16, -6);
    ctx.lineTo(-5, -2);
    ctx.lineTo(-14, 2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(16, -6);
    ctx.lineTo(5, -2);
    ctx.lineTo(14, 2);
    ctx.closePath();
    ctx.fill();

    const corePulse = 7.5 + Math.sin(timeSec * 6) * 1.4;
    ctx.beginPath();
    ctx.arc(0, 9, corePulse, 0, Math.PI * 2);
    ctx.fill();

    if (!localSpace && Array.isArray(e.petals)) {
      for (const pet of e.petals) {
        const px = Math.cos(pet.angle) * e.petalDist;
        const py = Math.sin(pet.angle) * e.petalDist;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(pet.angle + Math.PI * 0.5);
        ctx.fillStyle = darkMetal;
        ctx.strokeStyle = brass;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 6, pet.radius + 3, -Math.PI * 0.85, -Math.PI * 0.15);
        ctx.lineTo(0, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
    return;
  }

  if (e.kind === 'archer') {
    ctx.rotate(e.aimAngle || 0);
    ctx.fillStyle = brass;
    ctx.fillRect(2, -2.5, 22, 5);
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(24, 0, 2.8 + Math.sin(timeSec * 16) * 0.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = flash ? ivory : darkMetal;
    ctx.strokeStyle = threat;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-10, -13);
    ctx.lineTo(-14, 0);
    ctx.lineTo(-10, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = flash ? ivory : threat;
    ctx.beginPath();
    ctx.arc(-2, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (e.kind === 'warden') {
    ctx.save();
    ctx.rotate(e.shieldAngle || 0);
    ctx.fillStyle = flash ? ivory : darkMetal;
    ctx.strokeStyle = brass;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-14, -17, 24, 34, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = flash ? ivory : threat;
    ctx.beginPath();
    ctx.arc(-2, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (e.openTimer > 0) {
      ctx.restore();
      return;
    }
    const arc = e.shieldHalfArc || 1.18;
    const sa = e.shieldAngle || 0;
    ctx.strokeStyle = isPaper ? '#475569' : '#94a3b8';
    ctx.lineWidth = 7.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, e.radius + 4, sa - arc, sa + arc);
    ctx.stroke();

    ctx.strokeStyle = brass;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius + 5.5, sa - arc * 0.9, sa + arc * 0.9);
    ctx.stroke();

    ctx.restore();
    return;
  }

  if (e.kind === 'ember') {
    const flick = 1 + Math.sin(timeSec * 11 + (e.id || 0)) * 0.12;
    const glowR = e.radius * 2.1 * flick;
    const glowSprite = getEmberGlowSprite();
    if (glowSprite) {
      ctx.drawImage(glowSprite, -glowR, -glowR, glowR * 2, glowR * 2);
    } else {
      const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, glowR);
      aura.addColorStop(0, 'rgba(251, 146, 60, 0.36)');
      aura.addColorStop(1, 'rgba(229, 72, 77, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    const sway = Math.sin(timeSec * 6 + (e.id || 0)) * 4;
    ctx.fillStyle = ivory;
    ctx.beginPath();
    ctx.moveTo(-3, e.radius - 2);
    ctx.lineTo(3, e.radius - 2);
    ctx.lineTo(3 + sway, e.radius + 11);
    ctx.lineTo(-3 + sway, e.radius + 11);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = flash ? ivory : threat;
    ctx.strokeStyle = darkMetal;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.radius * 0.92, e.radius * 1.06, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = darkMetal;
    ctx.fillRect(-7, -e.radius - 1, 14, 3.5);
    ctx.fillRect(-7, e.radius - 2.5, 14, 3.5);
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(0, 0, 5.2 * flick, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (e.kind === 'twins') {
    ctx.fillStyle = flash ? ivory : darkMetal;
    ctx.strokeStyle = brass;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(14, 4);
    ctx.lineTo(7, 15);
    ctx.lineTo(-7, 15);
    ctx.lineTo(-14, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = ivory;
    ctx.beginPath();
    ctx.ellipse(0, -1, 7.5, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = threat;
    ctx.beginPath();
    ctx.arc(-3, -2, 1.7, 0, Math.PI * 2);
    ctx.arc(3, -2, 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const aimA = e.lungeDirX || e.lungeDirY ? Math.atan2(e.lungeDirY, e.lungeDirX) : e.aimAngle || 0;
  ctx.rotate(aimA);
  ctx.strokeStyle = e.lungeTimer > 0.25 ? '#fef3c7' : '#e2e8f0';
  ctx.lineWidth = e.lungeTimer > 0.25 ? 2.8 : 1.9;
  ctx.beginPath();
  ctx.moveTo(2, 9);
  ctx.lineTo(23, 5);
  ctx.stroke();

  ctx.fillStyle = flash ? ivory : isPaper ? '#2a2220' : '#32181d';
  ctx.strokeStyle = threat;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(-2, 0, 10, 13.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = flash ? ivory : '#14151c';
  ctx.strokeStyle = isPaper ? '#14151a' : 'rgba(229, 72, 77, 0.72)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, e.radius * 0.88, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = threat;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.arc(2.5, 0, e.radius * 0.56, -0.95, 0.95);
  ctx.stroke();

  ctx.restore();
}

/**
 * True Geometric Artwork Bisection using Canvas `ctx.clip()` along the exact slash angle!
 * Preserves enemy facing orientation relative to the cut seam with zero per-frame object spreads.
 */
export function drawBisectedHalf(ctx, corpse, themeId = 'ink') {
  const a = clamp(corpse.life / corpse.maxLife, 0, 1);
  const isPaper = themeId === 'paper';
  const r = corpse.radius || 16;
  const clipExtent = r * 2.8;

  ctx.save();
  ctx.translate(corpse.x, corpse.y);
  ctx.rotate(corpse.angle);
  ctx.globalAlpha = a * 0.92;

  ctx.beginPath();
  if (corpse.side < 0) {
    ctx.rect(-clipExtent, -clipExtent, clipExtent * 2, clipExtent);
  } else {
    ctx.rect(-clipExtent, 0, clipExtent * 2, clipExtent);
  }
  ctx.clip();

  const cutRef = corpse.cutAngle ?? 0;
  _bisectScratch.kind = corpse.kind;
  _bisectScratch.radius = corpse.radius;
  _bisectScratch.shieldHalfArc = corpse.shieldHalfArc || 1.18;
  _bisectScratch.aimAngle = (corpse.aimAngle || 0) - cutRef;
  _bisectScratch.shieldAngle = (corpse.shieldAngle || 0) - cutRef;

  drawEnemySilhouette(ctx, _bisectScratch, themeId, 0, { localSpace: true });

  ctx.strokeStyle = isPaper ? '#b88224' : '#fffbeb';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-r * 1.1, 0);
  ctx.lineTo(r * 1.1, 0);
  ctx.stroke();

  ctx.restore();
}
