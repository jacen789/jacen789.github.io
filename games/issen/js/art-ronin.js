/**
 * Ronin Samurai, Cached Bamboo Hat Sprite, Glint Star & Tumbling Petal Art
 */

const HAT_R = 16.5;
const HAT_SPRITE_HALF = 20;
const HAT_OVERSAMPLE = 2;

const _kasaCache = { ink: null, paper: null };
const _scarfLX = new Float32Array(24);
const _scarfLY = new Float32Array(24);
const _scarfRX = new Float32Array(24);
const _scarfRY = new Float32Array(24);

function drawKasaVector(ctx, isPaper) {
  const hatGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, HAT_R);
  if (isPaper) {
    hatGrad.addColorStop(0, '#c89b4b');
    hatGrad.addColorStop(0.65, '#8c6222');
    hatGrad.addColorStop(1, '#523812');
  } else {
    hatGrad.addColorStop(0, '#f4ecdb');
    hatGrad.addColorStop(0.62, '#c8b48e');
    hatGrad.addColorStop(1, '#7c6b4b');
  }
  ctx.fillStyle = hatGrad;
  ctx.beginPath();
  ctx.arc(0, 0, HAT_R, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = isPaper ? 'rgba(20, 21, 26, 0.25)' : 'rgba(42, 34, 20, 0.28)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    ctx.moveTo(Math.cos(a) * 3.5, Math.sin(a) * 3.5);
    ctx.lineTo(Math.cos(a) * (HAT_R - 1), Math.sin(a) * (HAT_R - 1));
  }
  ctx.stroke();

  ctx.strokeStyle = isPaper ? '#14151a' : '#e2a84b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, HAT_R, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = isPaper ? '#c82b30' : '#e5484d';
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
  ctx.fill();
}

function getKasaSprite(themeId) {
  const key = themeId === 'paper' ? 'paper' : 'ink';
  if (_kasaCache[key]) return _kasaCache[key];
  if (typeof document === 'undefined') return null;

  const size = HAT_SPRITE_HALF * 2 * HAT_OVERSAMPLE;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return null;

  octx.setTransform(HAT_OVERSAMPLE, 0, 0, HAT_OVERSAMPLE, HAT_SPRITE_HALF * HAT_OVERSAMPLE, HAT_SPRITE_HALF * HAT_OVERSAMPLE);
  drawKasaVector(octx, key === 'paper');
  _kasaCache[key] = off;
  return off;
}

export function drawGlintStar(ctx, x, y, radius, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  const rInner = radius * 0.22;
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? radius : rInner;
    const ang = (i * Math.PI) / 4;
    const px = Math.cos(ang) * r;
    const py = Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawPetal(ctx, petal, themeId = 'ink') {
  ctx.save();
  ctx.translate(petal.x, petal.y);
  ctx.rotate(petal.rot);
  const scaleY = Math.max(0.22, Math.abs(Math.cos(petal.tilt || 0)));
  ctx.scale(1, scaleY);

  const sz = petal.size || 5;
  ctx.globalAlpha = petal.alpha ?? 0.68;
  ctx.fillStyle =
    petal.tint === 'gold'
      ? themeId === 'paper'
        ? '#b88224'
        : '#e2a84b'
      : themeId === 'paper'
      ? '#c82b30'
      : '#e26a6d';

  ctx.beginPath();
  ctx.moveTo(0, -sz);
  ctx.bezierCurveTo(sz * 0.9, -sz * 0.65, sz * 0.95, sz * 0.55, 0, sz);
  ctx.bezierCurveTo(-sz * 0.95, sz * 0.55, -sz * 0.9, -sz * 0.65, 0, -sz);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawRoninArt(
  ctx,
  {
    x = 0,
    y = 0,
    facingAngle = 0,
    scarfNodes = null,
    aiming = false,
    iaiReady = false,
    perfectIai = false,
    invulnTimer = 0,
    themeId = 'ink',
    alpha = 1,
  } = {}
) {
  const isPaper = themeId === 'paper';

  ctx.save();
  ctx.globalAlpha = alpha * (invulnTimer > 0 && Math.floor(invulnTimer * 18) % 2 === 1 ? 0.5 : 1);

  // 1. Flowing 8-Node Verlet Cloth Scarf (zero-alloc Float32Array ribbon geometry)
  if (scarfNodes && scarfNodes.length >= 2) {
    const n = Math.min(scarfNodes.length, _scarfLX.length);
    const denom = Math.max(1, n - 1);
    for (let i = 0; i < n; i++) {
      const p = scarfNodes[i];
      const prev = scarfNodes[i > 0 ? i - 1 : 0];
      const next = scarfNodes[i < n - 1 ? i + 1 : n - 1];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.max(0.001, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const w = (1 - i / denom) * 5.2 + 0.8;
      _scarfLX[i] = p.x + nx * w;
      _scarfLY[i] = p.y + ny * w;
      _scarfRX[i] = p.x - nx * w;
      _scarfRY[i] = p.y - ny * w;
    }

    ctx.fillStyle = isPaper ? '#b82529' : '#d63b3e';
    ctx.beginPath();
    ctx.moveTo(_scarfLX[0], _scarfLY[0]);
    for (let i = 1; i < n; i++) ctx.lineTo(_scarfLX[i], _scarfLY[i]);
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(_scarfRX[i], _scarfRY[i]);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = isPaper ? 'rgba(244, 241, 234, 0.55)' : 'rgba(226, 168, 75, 0.65)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(scarfNodes[0].x, scarfNodes[0].y);
    for (let i = 1; i < n; i++) ctx.lineTo(scarfNodes[i].x, scarfNodes[i].y);
    ctx.stroke();
  }

  // 2. Soft Ground Contact Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.ellipse(x, y + 6, 16, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  // 3. Orient Body Silhouette
  ctx.translate(x, y);
  ctx.rotate(facingAngle);
  if (aiming) {
    ctx.scale(0.92, 1.06);
  }

  const bladeLen = perfectIai || iaiReady ? 34 : 26;
  ctx.save();
  ctx.rotate(aiming ? -2.25 : 0.42);
  ctx.strokeStyle = isPaper ? '#14151a' : '#f8fafc';
  ctx.lineWidth = perfectIai ? 2.8 : 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(4, 10);
  ctx.quadraticCurveTo(4 + bladeLen * 0.5, 13, 4 + bladeLen, 6);
  ctx.stroke();

  ctx.fillStyle = '#e2a84b';
  ctx.fillRect(3, 7, 3, 6);

  if (perfectIai || iaiReady) {
    drawGlintStar(ctx, 4 + bladeLen, 6, perfectIai ? 11 : 7, '#fde68a');
  }
  ctx.restore();

  ctx.fillStyle = isPaper ? '#1f232d' : '#1d2230';
  ctx.strokeStyle = isPaper ? '#b88224' : '#e2a84b';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(-2, 0, 10, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cached Bamboo Hat Sprite (eliminates 7x per-frame radial gradients & 84 strokes during dashes)
  const kasaSprite = getKasaSprite(themeId);
  if (kasaSprite) {
    ctx.drawImage(
      kasaSprite,
      -HAT_SPRITE_HALF,
      -HAT_SPRITE_HALF,
      HAT_SPRITE_HALF * 2,
      HAT_SPRITE_HALF * 2
    );
  } else {
    drawKasaVector(ctx, isPaper);
  }

  ctx.restore();
}
