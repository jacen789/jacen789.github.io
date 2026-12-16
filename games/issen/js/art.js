/**
 * Shared Ukiyo-e / Sumi-e Procedural Canvas 2D Art Engine for 《一闪 · ISSEN》
 * Used seamlessly by both the full game renderer (`render.js`) and homepage Hero (`portal.js`).
 */

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Draw 4-point calligraphic star glint on drawn katana tip / Perfect Iai sweet spot.
 */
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

/**
 * Draw tumbling 3D-foreshortened sakura / maple petal.
 */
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

/**
 * Draw giant quiet calligraphic watermark kanji in the center of the Zen garden.
 */
export function drawKanjiWatermark(ctx, kanji, themeId = 'ink', alphaOverride = null) {
  if (!kanji) return;
  ctx.save();
  ctx.font = '800 176px "Noto Serif SC", "Songti SC", "STSong", "PingFang SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle =
    themeId === 'paper'
      ? `rgba(20, 21, 26, ${alphaOverride ?? 0.045})`
      : `rgba(244, 241, 234, ${alphaOverride ?? 0.032})`;
  ctx.fillText(kanji, 0, 8);
  ctx.restore();
}

/**
 * Pre-render rich Ukiyo-e Moonlit Zen Courtyard & Sumi Mountain Backdrop onto an offscreen canvas.
 * Called only on resize or theme change so gameplay stays 60fps.
 */
export function createCourtyardBackdrop(pxW, pxH, dpr, camX, camY, halfW, halfH, scale, themeId = 'ink') {
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(pxW * dpr));
  off.height = Math.max(1, Math.round(pxH * dpr));
  const ctx = off.getContext('2d');
  if (!ctx) return null;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const isPaper = themeId === 'paper';

  // 1. Atmospheric Sky / Washi Gradient
  const sky = ctx.createRadialGradient(
    camX + pxW * 0.14,
    camY - pxH * 0.18,
    30,
    camX,
    camY,
    Math.max(pxW, pxH) * 0.85
  );
  if (isPaper) {
    sky.addColorStop(0, '#f7f1e3');
    sky.addColorStop(0.65, '#eee5d1');
    sky.addColorStop(1, '#e1d5bc');
  } else {
    sky.addColorStop(0, '#181a24');
    sky.addColorStop(0.58, '#0c0d12');
    sky.addColorStop(1, '#06070a');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, pxW, pxH);

  // 2. Harvest Moon / Red Seal Sun rising behind upper horizon
  const moonX = pxW * 0.74;
  const moonY = Math.max(92, pxH * 0.24);
  const moonR = Math.min(pxW, pxH) * 0.16;

  const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.3, moonX, moonY, moonR * 2.5);
  if (isPaper) {
    halo.addColorStop(0, 'rgba(200, 43, 48, 0.16)');
    halo.addColorStop(1, 'rgba(200, 43, 48, 0)');
  } else {
    halo.addColorStop(0, 'rgba(244, 232, 198, 0.17)');
    halo.addColorStop(0.55, 'rgba(226, 168, 75, 0.06)');
    halo.addColorStop(1, 'rgba(226, 168, 75, 0)');
  }
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR * 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isPaper ? 'rgba(200, 43, 48, 0.22)' : 'rgba(244, 238, 222, 0.16)';
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();

  // 3. Layered Sumi-Wash Distant Mountain Ridges + Subtle Torii Silhouette
  const drawRidge = (baseY, amp, freqShift, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, pxH);
    ctx.lineTo(0, baseY);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const x = (pxW * i) / steps;
      const y =
        baseY -
        Math.sin(i * 0.7 + freqShift) * amp -
        Math.cos(i * 1.3 + freqShift * 2) * (amp * 0.45);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(pxW, pxH);
    ctx.closePath();
    ctx.fill();
  };

  drawRidge(
    moonY + moonR * 0.55,
    38,
    0.8,
    isPaper ? 'rgba(40, 36, 30, 0.065)' : 'rgba(18, 22, 32, 0.55)'
  );
  drawRidge(
    moonY + moonR * 0.95,
    26,
    2.4,
    isPaper ? 'rgba(40, 36, 30, 0.095)' : 'rgba(13, 15, 22, 0.78)'
  );

  // Minimal architectural Torii silhouette nestled on ridge line
  const toriiX = moonX - moonR * 0.95;
  const toriiY = moonY + moonR * 0.62;
  ctx.save();
  ctx.translate(toriiX, toriiY);
  ctx.fillStyle = isPaper ? 'rgba(30, 26, 22, 0.16)' : 'rgba(10, 11, 16, 0.72)';
  ctx.fillRect(-16, -24, 3.2, 24);
  ctx.fillRect(12.8, -24, 3.2, 24);
  ctx.fillRect(-20, -19, 40, 2.8);
  ctx.beginPath();
  ctx.moveTo(-24, -26);
  ctx.quadraticCurveTo(0, -23, 24, -26);
  ctx.lineTo(22, -23);
  ctx.quadraticCurveTo(0, -20.5, -22, -23);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 4. Organic Fine Paper / Charcoal Fiber Grain
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 128;
  gCanvas.height = 128;
  const gCtx = gCanvas.getContext('2d');
  if (gCtx) {
    const img = gCtx.createImageData(128, 128);
    let seed = 881723;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const n = (seed >>> 24) & 255;
      img.data[i] = isPaper ? 36 : 248;
      img.data[i + 1] = isPaper ? 30 : 242;
      img.data[i + 2] = isPaper ? 22 : 225;
      img.data[i + 3] = n > 195 ? (isPaper ? 10 : 7) : 0;
    }
    gCtx.putImageData(img, 0, 0);
    const pat = ctx.createPattern(gCanvas, 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, pxW, pxH);
    }
  }

  // 5. Transform into Dojo World Space for Karesansui (Zen Raked Sand) & Courtyard Architecture
  ctx.save();
  ctx.translate(camX, camY);
  ctx.scale(scale, scale);

  const aw = halfW * 2;
  const ah = halfH * 2;

  // Matte stone / timber dojo floor inside courtyard bounds
  ctx.fillStyle = isPaper ? 'rgba(248, 243, 232, 0.78)' : 'rgba(17, 19, 25, 0.82)';
  ctx.beginPath();
  ctx.roundRect(-halfW, -halfH, aw, ah, 10);
  ctx.fill();

  // Subtle architectural stone flagstone cross-walks
  ctx.fillStyle = isPaper ? 'rgba(20, 21, 26, 0.028)' : 'rgba(244, 241, 234, 0.022)';
  for (let s = -halfW + 44; s < halfW - 30; s += 68) {
    ctx.fillRect(s, -16, 46, 32);
  }
  for (let s = -halfH + 44; s < halfH - 30; s += 68) {
    ctx.fillRect(-16, s, 32, 46);
  }

  // Concentric Karesansui (raked Zen garden ripples) around dojo center
  ctx.strokeStyle = isPaper ? 'rgba(20, 21, 26, 0.065)' : 'rgba(226, 168, 75, 0.065)';
  ctx.lineWidth = 1.1;
  const maxRippleR = Math.min(halfW, halfH) * 0.82;
  for (let r = 82; r <= maxRippleR; r += 36) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Soft outer courtyard lacquer / wood border + notched corner brackets
  ctx.strokeStyle = isPaper ? 'rgba(20, 21, 26, 0.22)' : 'rgba(226, 168, 75, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-halfW, -halfH, aw, ah, 10);
  ctx.stroke();

  const bLen = 18;
  ctx.strokeStyle = isPaper ? 'rgba(184, 130, 36, 0.55)' : 'rgba(226, 168, 75, 0.55)';
  ctx.lineWidth = 2.2;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cxCorner = sx * (halfW - 6);
      const cyCorner = sy * (halfH - 6);
      ctx.beginPath();
      ctx.moveTo(cxCorner - sx * bLen, cyCorner);
      ctx.lineTo(cxCorner, cyCorner);
      ctx.lineTo(cxCorner, cyCorner - sy * bLen);
      ctx.stroke();
    }
  }

  // 6. 4 Corner Bronze Stone Lanterns (石灯笼) with warm amber light pools
  const lx = halfW - 30;
  const ly = halfH - 30;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = sx * lx;
      const py = sy * ly;
      const glow = ctx.createRadialGradient(px, py, 3, px, py, 82);
      glow.addColorStop(0, isPaper ? 'rgba(226, 168, 75, 0.22)' : 'rgba(226, 168, 75, 0.24)');
      glow.addColorStop(1, 'rgba(226, 168, 75, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(px, py, 82, 0, Math.PI * 2);
      ctx.fill();

      // Granite pedestal & roof cap
      ctx.fillStyle = isPaper ? '#57534e' : '#262933';
      ctx.beginPath();
      ctx.roundRect(px - 8, py - 8, 16, 16, 3);
      ctx.fill();

      // Glowing warm firebox core
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
  return off;
}

/**
 * Draw the Bamboo-Hat Samurai (无名浪人) with Verlet flowing crimson/gold scarf,
 * armored haori shoulders, drawn gleaming katana, and braided kasa straw hat.
 */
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

  // 1. Flowing 8-Node Verlet Cloth Scarf (drawn cleanly behind body)
  if (scarfNodes && scarfNodes.length >= 2) {
    const n = scarfNodes.length;
    const leftPts = [];
    const rightPts = [];
    for (let i = 0; i < n; i++) {
      const p = scarfNodes[i];
      const prev = scarfNodes[Math.max(0, i - 1)];
      const next = scarfNodes[Math.min(n - 1, i + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.max(0.001, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const w = (1 - i / (n - 1)) * 5.2 + 0.8;
      leftPts.push({ x: p.x + nx * w, y: p.y + ny * w });
      rightPts.push({ x: p.x - nx * w, y: p.y - ny * w });
    }

    ctx.fillStyle = isPaper ? '#b82529' : '#d63b3e';
    ctx.beginPath();
    ctx.moveTo(leftPts[0].x, leftPts[0].y);
    for (let i = 1; i < n; i++) ctx.lineTo(leftPts[i].x, leftPts[i].y);
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(rightPts[i].x, rightPts[i].y);
    ctx.closePath();
    ctx.fill();

    // Subtle brass trim line down scarf spine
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
    ctx.scale(0.92, 1.06); // Coiled iaijutsu tension stance
  }

  // Drawn Curved Katana + Brass Tsuba Guard extending from right hip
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

  // Tsuba bronze handguard
  ctx.fillStyle = '#e2a84b';
  ctx.fillRect(3, 7, 3, 6);

  if (perfectIai || iaiReady) {
    drawGlintStar(ctx, 4 + bladeLen, 6, perfectIai ? 11 : 7, '#fde68a');
  }
  ctx.restore();

  // Samurai Haori Cloak Shoulders
  ctx.fillStyle = isPaper ? '#1f232d' : '#1d2230';
  ctx.strokeStyle = isPaper ? '#b88224' : '#e2a84b';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(-2, 0, 10, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Woven Conical Bamboo Hat (斗笠 Kasa) seen from above
  const hatR = 16.5;
  const hatGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, hatR);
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
  ctx.arc(0, 0, hatR, 0, Math.PI * 2);
  ctx.fill();

  // Subtle Radial Bamboo Ribs across Hat
  ctx.strokeStyle = isPaper ? 'rgba(20, 21, 26, 0.25)' : 'rgba(42, 34, 20, 0.28)';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 3.5, Math.sin(a) * 3.5);
    ctx.lineTo(Math.cos(a) * (hatR - 1), Math.sin(a) * (hatR - 1));
    ctx.stroke();
  }

  // Rim highlight + Braided Crown Knot (頂)
  ctx.strokeStyle = isPaper ? '#14151a' : '#e2a84b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, hatR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = isPaper ? '#c82b30' : '#e5484d';
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Draw Distinct, Articulated Ukiyo-e Silhouettes for All 6 Enemy Archetypes (including Oni Boss).
 */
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

  // Ground drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 5, e.radius * 0.95, e.radius * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  if (e.kind === 'oni') {
    // Articulated Mechanical Oni Demon Boss
    const coreColor = flash ? ivory : threat;
    ctx.fillStyle = darkMetal;
    ctx.strokeStyle = brass;
    ctx.lineWidth = 2.6;

    // Sweeping Curved Brass Demon Horns
    for (const side of [-1, 1]) {
      ctx.fillStyle = brass;
      ctx.beginPath();
      ctx.moveTo(side * 12, -16);
      ctx.quadraticCurveTo(side * 34, -36, side * 44, -20);
      ctx.quadraticCurveTo(side * 28, -22, side * 18, -8);
      ctx.closePath();
      ctx.fill();
    }

    // Armored Hexagonal Mask Shell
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

    // Glowing Slanted Eyes + Pulsing Exposed Solar Core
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

    // Orbiting Folded Lacquered War-Fan Shields (铁扇)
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
    // Winged Kabuto Marksman with Long Matchlock Barrel (铁炮)
    ctx.rotate(e.aimAngle || 0);
    // Matchlock barrel + burning orange rope fuse
    ctx.fillStyle = brass;
    ctx.fillRect(2, -2.5, 22, 5);
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(24, 0, 2.8 + Math.sin(timeSec * 16) * 0.6, 0, Math.PI * 2);
    ctx.fill();

    // Hooded Mantle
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

    // Lacquered Jingasa Cap
    ctx.fillStyle = flash ? ivory : threat;
    ctx.beginPath();
    ctx.arc(-2, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (e.kind === 'warden') {
    // Heavy O-yoroi Armored Shoulder Plates & Thick Curved Bronze/Steel Pavise Shield
    ctx.save();
    ctx.rotate(e.shieldAngle || 0);
    // Armor shoulders
    ctx.fillStyle = flash ? ivory : darkMetal;
    ctx.strokeStyle = brass;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-14, -17, 24, 34, 7);
    ctx.fill();
    ctx.stroke();

    // Helmet crest
    ctx.fillStyle = flash ? ivory : threat;
    ctx.beginPath();
    ctx.arc(-2, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Thick Curved Riveted Pavise Shield facing player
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
    // Glowing Yokai Paper Lantern (提灯鬼) with Bamboo Ribs & Swaying Paper Talismans
    const flick = 1 + Math.sin(timeSec * 11 + (e.id || 0)) * 0.12;
    const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, e.radius * 2.1 * flick);
    aura.addColorStop(0, 'rgba(251, 146, 60, 0.36)');
    aura.addColorStop(1, 'rgba(229, 72, 77, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius * 2.1 * flick, 0, Math.PI * 2);
    ctx.fill();

    // Swaying paper talisman tail
    const sway = Math.sin(timeSec * 6 + (e.id || 0)) * 4;
    ctx.fillStyle = ivory;
    ctx.beginPath();
    ctx.moveTo(-3, e.radius - 2);
    ctx.lineTo(3, e.radius - 2);
    ctx.lineTo(3 + sway, e.radius + 11);
    ctx.lineTo(-3 + sway, e.radius + 11);
    ctx.closePath();
    ctx.fill();

    // Ribbed crimson-amber lantern drum
    ctx.fillStyle = flash ? ivory : threat;
    ctx.strokeStyle = darkMetal;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.radius * 0.92, e.radius * 1.06, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Wooden top/bottom rims & bright ember core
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
    // Spirit Wraith Noh Mask with billowing sleeve ribbons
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

    // Pale Spirit Mask Faceplate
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

  // Default `ronin`: Conical Jingasa War-Hat with Horn Crest + Flared Cloak + Drawn Blade
  const aimA = e.lungeDirX || e.lungeDirY ? Math.atan2(e.lungeDirY, e.lungeDirX) : e.aimAngle || 0;
  ctx.rotate(aimA);
  // Drawn enemy blade
  ctx.strokeStyle = e.lungeTimer > 0.25 ? '#fef3c7' : '#e2e8f0';
  ctx.lineWidth = e.lungeTimer > 0.25 ? 2.8 : 1.9;
  ctx.beginPath();
  ctx.moveTo(2, 9);
  ctx.lineTo(23, 5);
  ctx.stroke();

  // Flared oxblood-lacquer haori cloak (pops clearly off dark ink floor)
  ctx.fillStyle = flash ? ivory : isPaper ? '#2a2220' : '#32181d';
  ctx.strokeStyle = threat;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(-2, 0, 10, 13.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Dark lacquered jingasa war hat with bright crimson rim and crescent crest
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
 * Physically cuts hats, masks, lanterns, armor, and Boss cores in half.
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

  drawEnemySilhouette(
    ctx,
    {
      ...corpse,
      x: 0,
      y: 0,
      id: 0,
      petals: [],
      flashTimer: 0,
      aimAngle: 0,
      shieldAngle: 0,
    },
    themeId,
    0,
    { localSpace: true }
  );

  // Hot incandescent severed cut edge highlight
  ctx.strokeStyle = isPaper ? '#b88224' : '#fffbeb';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-r * 1.1, 0);
  ctx.lineTo(r * 1.1, 0);
  ctx.stroke();

  ctx.restore();
}

/**
 * Tapered Calligraphic Curved Katana Slash Ribbon with outer golden glow and razor-white edge.
 */
export function drawCalligraphicSlash(ctx, arc, themeId = 'ink') {
  const progress = clamp(arc.life / arc.maxLife, 0, 1);
  if (progress <= 0) return;

  const isPaper = themeId === 'paper';
  const dx = arc.x2 - arc.x1;
  const dy = arc.y2 - arc.y1;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;

  const midX = (arc.x1 + arc.x2) * 0.5;
  const midY = (arc.y1 + arc.y2) * 0.5;
  const bow = Math.min(26, len * 0.08) * (arc.iai ? 1.35 : 1);
  const bellyW = (arc.width || 24) * 0.68 * progress;

  ctx.save();
  ctx.globalAlpha = progress;

  // 1. Subtle curved crescent ribbon tapering at both ends
  ctx.fillStyle = arc.iai
    ? isPaper
      ? '#d97706'
      : '#f59e0b'
    : isPaper
    ? '#b88224'
    : '#e2a84b';
  ctx.beginPath();
  ctx.moveTo(arc.x1, arc.y1);
  ctx.quadraticCurveTo(midX + nx * (bow + bellyW), midY + ny * (bow + bellyW), arc.x2, arc.y2);
  ctx.quadraticCurveTo(midX + nx * (bow - bellyW * 0.55), midY + ny * (bow - bellyW * 0.55), arc.x1, arc.y1);
  ctx.closePath();
  ctx.fill();

  // 2. Razor-sharp steel white/black spine core
  ctx.strokeStyle = isPaper ? '#14151a' : '#fffbeb';
  ctx.lineWidth = Math.max(1.5, bellyW * 0.36);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(arc.x1, arc.y1);
  ctx.quadraticCurveTo(midX + nx * (bow + bellyW * 0.2), midY + ny * (bow + bellyW * 0.2), arc.x2, arc.y2);
  ctx.stroke();

  ctx.restore();
}
