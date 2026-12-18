// CHROMA LAB · Procedural Studio Samples, 3D LUT Lattice Visualizer & Museum Film Palette Cards
// 100% Zero-dependency Canvas 2D rendering, Node-safe metadata & layout calculators.

import { relativeLuminance, clamp01, clampByte } from './color-science.js';
import { sampleLut3D } from './lut.js';

export const STUDIO_SAMPLES = Object.freeze([
  {
    id: 'golden-coast',
    name: '黄金海岸',
    en: 'Golden Hour Coast',
    subtitle: '35mm f/2.0 · 1/640s · ISO 100 · 海蚀崖落日',
    defaultTitle: 'GOLDEN HOUR COAST',
  },
  {
    id: 'nocturne-harbor',
    name: '雨夜星港',
    en: 'Nocturne Harbor',
    subtitle: '50mm f/1.4 · 1/60s · ISO 800 · 钛夜雨港倒影',
    defaultTitle: 'NOCTURNE HARBOR',
  },
  {
    id: 'arctic-dawn',
    name: '冰川晨曦',
    en: 'Arctic Dawn',
    subtitle: '24mm f/4.0 · 1/320s · ISO 125 · 阿尔卑斯日照金山',
    defaultTitle: 'ARCTIC DAWN',
  },
]);

export const CARD_LAYOUTS = Object.freeze([
  {
    id: 'gallery-strip',
    name: '典藏画廊条',
    en: 'Gallery Strip',
    desc: '深钛博物馆画框 + 下方六色色谱芯片',
  },
  {
    id: 'cinema-frame',
    name: '宽银幕电影卡',
    en: 'Cinema Frame',
    desc: '2.39:1 宽幅剧照 + 面积占比色带',
  },
  {
    id: 'darkroom-polaroid',
    name: '暗房宝丽来',
    en: 'Darkroom Polaroid',
    desc: '典藏温润纸基相框 + 胶片色标印章',
  },
  {
    id: 'editorial-split',
    name: '左右色谱志',
    en: 'Editorial Split',
    desc: '画册双栏排版 + 右侧完整色彩档案',
  },
]);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCoverImage(ctx, img, dx, dy, dw, dh) {
  const sw = img.width || img.naturalWidth || dw;
  const sh = img.height || img.naturalHeight || dh;
  const srcRatio = sw / Math.max(1, sh);
  const dstRatio = dw / Math.max(1, dh);
  let sx = 0;
  let sy = 0;
  let cw = sw;
  let ch = sh;
  if (srcRatio > dstRatio) {
    cw = sh * dstRatio;
    sx = (sw - cw) / 2;
  } else {
    ch = sw / dstRatio;
    sy = (sh - ch) / 2;
  }
  ctx.drawImage(img, sx, sy, cw, ch, dx, dy, dw, dh);
}

function addSubtleFilmGrain(ctx, w, h, seed, amount = 0.03) {
  const rand = mulberry32(seed);
  ctx.save();
  const count = Math.min(1800, Math.floor((w * h) / 450));
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright
      ? `rgba(255, 248, 232, ${(rand() * amount).toFixed(3)})`
      : `rgba(8, 12, 18, ${(rand() * amount).toFixed(3)})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  ctx.restore();
}

// ==================== 3 Procedural Cinematic Studio Samples ====================

function renderGoldenCoast(ctx, w, h) {
  const rand = mulberry32(202601);
  const horizonY = h * 0.56;

  // 1. Atmospheric sunset sky
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0.0, '#102136');
  sky.addColorStop(0.32, '#1d3e57');
  sky.addColorStop(0.62, '#5a6370');
  sky.addColorStop(0.83, '#cc763d');
  sky.addColorStop(0.95, '#f2b163');
  sky.addColorStop(1.0, '#fbe0a6');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizonY + 2);

  // 2. Solar glow & setting sun near left golden third
  const sunX = w * 0.34;
  const sunY = horizonY - h * 0.055;
  const halo = ctx.createRadialGradient(sunX, sunY, h * 0.01, sunX, sunY, w * 0.45);
  halo.addColorStop(0.0, 'rgba(255, 245, 214, 0.98)');
  halo.addColorStop(0.12, 'rgba(250, 200, 118, 0.72)');
  halo.addColorStop(0.38, 'rgba(224, 124, 62, 0.28)');
  halo.addColorStop(1.0, 'rgba(224, 124, 62, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, horizonY + h * 0.1);

  // Sun disk
  ctx.beginPath();
  ctx.arc(sunX, sunY, h * 0.044, 0, Math.PI * 2);
  ctx.fillStyle = '#fff5da';
  ctx.fill();

  // Soft anamorphic flare streak
  const flare = ctx.createLinearGradient(sunX - w * 0.28, sunY, sunX + w * 0.28, sunY);
  flare.addColorStop(0, 'rgba(246, 198, 120, 0)');
  flare.addColorStop(0.5, 'rgba(255, 238, 196, 0.42)');
  flare.addColorStop(1, 'rgba(246, 198, 120, 0)');
  ctx.fillStyle = flare;
  ctx.fillRect(sunX - w * 0.28, sunY - 2, w * 0.56, 4);

  // 3. Layered glowing sunset clouds
  for (let i = 0; i < 22; i++) {
    const cx = rand() * w;
    const cy = h * (0.1 + rand() * 0.36);
    const rw = w * (0.09 + rand() * 0.16);
    const rh = h * (0.018 + rand() * 0.04);
    const distSun = Math.hypot((cx - sunX) / w, (cy - sunY) / h);
    const warmth = clamp01(1 - distSun * 1.45);

    const cloudGrad = ctx.createLinearGradient(cx, cy - rh, cx, cy + rh);
    cloudGrad.addColorStop(0, `rgba(26, 44, 66, ${(0.34 + rand() * 0.22).toFixed(2)})`);
    cloudGrad.addColorStop(0.7, `rgba(${Math.round(135 + warmth * 105)}, ${Math.round(82 + warmth * 78)}, ${Math.round(72 + warmth * 34)}, 0.45)`);
    cloudGrad.addColorStop(1, `rgba(252, 204, 130, ${(0.25 + warmth * 0.48).toFixed(2)})`);

    ctx.fillStyle = cloudGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Deep teal ocean base
  const sea = ctx.createLinearGradient(0, horizonY, 0, h);
  sea.addColorStop(0.0, '#1d5662');
  sea.addColorStop(0.22, '#13424f');
  sea.addColorStop(0.58, '#0c2d3a');
  sea.addColorStop(1.0, '#071923');
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  // Warm reflected horizon wash on ocean
  const seaReflect = ctx.createRadialGradient(sunX, horizonY, 4, sunX, horizonY + h * 0.18, w * 0.48);
  seaReflect.addColorStop(0.0, 'rgba(252, 206, 128, 0.56)');
  seaReflect.addColorStop(0.45, 'rgba(220, 122, 62, 0.22)');
  seaReflect.addColorStop(1.0, 'rgba(19, 66, 79, 0)');
  ctx.fillStyle = seaReflect;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  // 5. Distant atmospheric coastal headland (right)
  ctx.beginPath();
  ctx.moveTo(w * 0.52, horizonY + 1);
  ctx.lineTo(w * 0.62, horizonY - h * 0.055);
  ctx.lineTo(w * 0.71, horizonY - h * 0.075);
  ctx.lineTo(w * 0.79, horizonY - h * 0.048);
  ctx.lineTo(w * 0.89, horizonY - h * 0.11);
  ctx.lineTo(w, horizonY - h * 0.08);
  ctx.lineTo(w, horizonY + 2);
  ctx.closePath();
  const farHeadland = ctx.createLinearGradient(w * 0.52, horizonY - h * 0.11, w, horizonY);
  farHeadland.addColorStop(0, '#3e4d5e');
  farHeadland.addColorStop(1, '#1d2d3d');
  ctx.fillStyle = farHeadland;
  ctx.fill();

  // Iconic sea stack silhouette in midground
  ctx.beginPath();
  ctx.moveTo(w * 0.68, horizonY + h * 0.08);
  ctx.lineTo(w * 0.705, horizonY - h * 0.07);
  ctx.lineTo(w * 0.735, horizonY - h * 0.095);
  ctx.lineTo(w * 0.758, horizonY - h * 0.055);
  ctx.lineTo(w * 0.785, horizonY + h * 0.08);
  ctx.closePath();
  ctx.fillStyle = '#14212e';
  ctx.fill();

  // Rim light on sunward edge of sea stack
  ctx.strokeStyle = 'rgba(248, 198, 124, 0.55)';
  ctx.lineWidth = Math.max(1.5, w * 0.0022);
  ctx.beginPath();
  ctx.moveTo(w * 0.685, horizonY + h * 0.06);
  ctx.lineTo(w * 0.705, horizonY - h * 0.07);
  ctx.lineTo(w * 0.735, horizonY - h * 0.095);
  ctx.stroke();

  // 6. Shimmering wave highlights & sun path
  for (let row = 0; row < 48; row++) {
    const t = row / 47;
    const y = horizonY + 4 + Math.pow(t, 1.55) * (h - horizonY - 8);
    const waveCount = 7 + Math.floor(t * 14);
    for (let j = 0; j < waveCount; j++) {
      const spread = (0.04 + t * 0.28) * w;
      const wx = sunX + (rand() - 0.5) * spread * 2.1;
      const ww = (0.015 + rand() * 0.055) * w * (0.4 + t);
      const alpha = (0.14 + (1 - Math.abs(wx - sunX) / Math.max(1, spread)) * 0.45) * (0.35 + (1 - t) * 0.65);
      ctx.fillStyle = `rgba(252, 214, 146, ${clamp01(alpha).toFixed(2)})`;
      ctx.fillRect(wx - ww / 2, y, ww, Math.max(1.2, 1.2 + t * 2.1));
    }
    // Cool teal ambient wave crests
    for (let j = 0; j < 4; j++) {
      const rx = rand() * w;
      const rw = (0.03 + rand() * 0.08) * w;
      ctx.fillStyle = `rgba(68, 165, 178, ${(0.08 + t * 0.12).toFixed(2)})`;
      ctx.fillRect(rx, y + 1, rw, Math.max(1, t * 1.8));
    }
  }

  // 7. Foreground dark volcanic headland (left & bottom-right framing)
  ctx.beginPath();
  ctx.moveTo(0, horizonY + h * 0.14);
  ctx.lineTo(w * 0.11, horizonY + h * 0.17);
  ctx.lineTo(w * 0.21, horizonY + h * 0.29);
  ctx.lineTo(w * 0.29, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = '#0a1219';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w * 0.78, h);
  ctx.lineTo(w * 0.87, horizonY + h * 0.26);
  ctx.lineTo(w, horizonY + h * 0.19);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = '#091017';
  ctx.fill();

  addSubtleFilmGrain(ctx, w, h, 8811, 0.032);
}

function renderNocturneHarbor(ctx, w, h) {
  const rand = mulberry32(202602);
  const waterY = h * 0.58;

  // 1. Dark titanium rainy night sky
  const sky = ctx.createLinearGradient(0, 0, 0, waterY);
  sky.addColorStop(0.0, '#070b12');
  sky.addColorStop(0.45, '#0e1826');
  sky.addColorStop(0.85, '#17293c');
  sky.addColorStop(1.0, '#1f3649');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, waterY + 2);

  // Subtle ambient city glow domes (warm brass + cool cyan)
  const brassGlow = ctx.createRadialGradient(w * 0.28, waterY, 10, w * 0.28, waterY, w * 0.42);
  brassGlow.addColorStop(0, 'rgba(226, 168, 75, 0.28)');
  brassGlow.addColorStop(1, 'rgba(226, 168, 75, 0)');
  ctx.fillStyle = brassGlow;
  ctx.fillRect(0, 0, w, waterY);

  const cyanGlow = ctx.createRadialGradient(w * 0.74, waterY - h * 0.04, 10, w * 0.74, waterY, w * 0.44);
  cyanGlow.addColorStop(0, 'rgba(56, 189, 248, 0.26)');
  cyanGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = cyanGlow;
  ctx.fillRect(0, 0, w, waterY);

  // Misty rain clouds
  for (let i = 0; i < 14; i++) {
    const cx = rand() * w;
    const cy = h * (0.06 + rand() * 0.34);
    ctx.fillStyle = `rgba(148, 178, 208, ${(0.04 + rand() * 0.06).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * (0.1 + rand() * 0.14), h * (0.025 + rand() * 0.03), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Waterfront architectural skyline + illuminated window grids
  const buildings = [
    { x: 0.02, bw: 0.09, bh: 0.24, tone: '#0d141f', accent: 'brass' },
    { x: 0.10, bw: 0.075, bh: 0.34, tone: '#101a28', accent: 'brass' },
    { x: 0.18, bw: 0.11, bh: 0.28, tone: '#0b121c', accent: 'cyan' },
    { x: 0.29, bw: 0.08, bh: 0.41, tone: '#121d2d', accent: 'brass' },
    { x: 0.38, bw: 0.10, bh: 0.22, tone: '#0c1521', accent: 'cyan' },
    { x: 0.49, bw: 0.09, bh: 0.31, tone: '#111d2c', accent: 'brass' },
    { x: 0.59, bw: 0.11, bh: 0.44, tone: '#0e1928', accent: 'cyan' },
    { x: 0.71, bw: 0.095, bh: 0.36, tone: '#122031', accent: 'cyan' },
    { x: 0.81, bw: 0.085, bh: 0.27, tone: '#0c1521', accent: 'brass' },
    { x: 0.90, bw: 0.09, bh: 0.33, tone: '#0e1724', accent: 'cyan' },
  ];

  const beaconLights = [];
  for (const b of buildings) {
    const bx = b.x * w;
    const bw = b.bw * w;
    const bh = b.bh * h;
    const by = waterY - bh;
    ctx.fillStyle = b.tone;
    ctx.fillRect(bx, by, bw, bh + 2);

    // Rooftop cyan / brass neon architectural strip
    const stripColor = b.accent === 'brass' ? '#f2be6b' : '#38bdf8';
    ctx.fillStyle = stripColor;
    ctx.fillRect(bx + 3, by + 3, bw - 6, Math.max(2, h * 0.0045));
    beaconLights.push({ x: bx + bw * 0.5, w: bw * 0.85, color: stripColor, strength: 0.65 });

    // Window grid
    const cols = Math.max(3, Math.floor(bw / 14));
    const rows = Math.max(5, Math.floor(bh / 14));
    for (let r = 1; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rand() > 0.36) continue;
        const wx = bx + 6 + c * ((bw - 12) / cols);
        const wy = by + 12 + r * ((bh - 18) / rows);
        const isWarm = b.accent === 'brass' ? rand() > 0.25 : rand() > 0.7;
        ctx.fillStyle = isWarm
          ? `rgba(244, 198, 118, ${(0.45 + rand() * 0.45).toFixed(2)})`
          : `rgba(110, 214, 248, ${(0.38 + rand() * 0.45).toFixed(2)})`;
        ctx.fillRect(wx, wy, Math.max(2, bw / (cols * 2.2)), Math.max(2, h * 0.007));
      }
    }
  }

  // Harbor crane silhouette
  ctx.strokeStyle = '#091019';
  ctx.lineWidth = Math.max(2, w * 0.003);
  ctx.beginPath();
  ctx.moveTo(w * 0.43, waterY);
  ctx.lineTo(w * 0.45, waterY - h * 0.34);
  ctx.lineTo(w * 0.55, waterY - h * 0.38);
  ctx.moveTo(w * 0.45, waterY - h * 0.34);
  ctx.lineTo(w * 0.47, waterY);
  ctx.stroke();

  // 3. Rain-slicked dark harbor water & wet quay
  const water = ctx.createLinearGradient(0, waterY, 0, h);
  water.addColorStop(0.0, '#101d2b');
  water.addColorStop(0.55, '#0b141e');
  water.addColorStop(1.0, '#070c12');
  ctx.fillStyle = water;
  ctx.fillRect(0, waterY, w, h - waterY);

  // Stretched neon & brass water reflections
  for (const light of beaconLights) {
    const isBrass = light.color === '#f2be6b';
    for (let s = 0; s < 26; s++) {
      const t = s / 25;
      const ry = waterY + 4 + Math.pow(t, 1.35) * (h - waterY - 10);
      const jitter = (rand() - 0.5) * w * 0.018;
      const rw = light.w * (0.25 + rand() * 0.45) * (1 - t * 0.35);
      const alpha = (0.36 * (1 - t * 0.72)) * (0.5 + rand() * 0.5);
      ctx.fillStyle = isBrass
        ? `rgba(242, 184, 92, ${alpha.toFixed(2)})`
        : `rgba(56, 189, 248, ${alpha.toFixed(2)})`;
      ctx.fillRect(light.x - rw / 2 + jitter, ry, rw, Math.max(1.5, 1.5 + t * 2.5));
    }
  }

  // Warm foreground brass streetlamps along pier edge
  const lamps = [0.14, 0.48, 0.84];
  for (const lxNorm of lamps) {
    const lx = lxNorm * w;
    const ly = waterY - h * 0.04;
    ctx.strokeStyle = '#070b11';
    ctx.lineWidth = Math.max(2, w * 0.0028);
    ctx.beginPath();
    ctx.moveTo(lx, waterY + h * 0.06);
    ctx.lineTo(lx, ly);
    ctx.stroke();

    const lampGlow = ctx.createRadialGradient(lx, ly, 2, lx, ly, h * 0.14);
    lampGlow.addColorStop(0.0, 'rgba(255, 240, 198, 0.95)');
    lampGlow.addColorStop(0.25, 'rgba(235, 174, 82, 0.5)');
    lampGlow.addColorStop(1.0, 'rgba(235, 174, 82, 0)');
    ctx.fillStyle = lampGlow;
    ctx.beginPath();
    ctx.arc(lx, ly, h * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Fine slanted rain streaks
  ctx.strokeStyle = 'rgba(186, 224, 248, 0.15)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 160; i++) {
    const rx = rand() * w;
    const ry = rand() * h;
    const len = 10 + rand() * 18;
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx - len * 0.18, ry + len);
  }
  ctx.stroke();

  // Foreground rain bokeh orbs
  for (let i = 0; i < 14; i++) {
    const bx = rand() * w;
    const by = h * (0.2 + rand() * 0.72);
    const br = h * (0.012 + rand() * 0.028);
    const warm = rand() > 0.45;
    ctx.fillStyle = warm ? 'rgba(244, 196, 114, 0.12)' : 'rgba(56, 189, 248, 0.11)';
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  addSubtleFilmGrain(ctx, w, h, 8822, 0.035);
}

function renderArcticDawn(ctx, w, h) {
  const rand = mulberry32(202603);
  const lakeY = h * 0.62;

  // 1. Crisp alpine dawn sky
  const sky = ctx.createLinearGradient(0, 0, 0, lakeY);
  sky.addColorStop(0.0, '#102442');
  sky.addColorStop(0.38, '#234a74');
  sky.addColorStop(0.72, '#6d9ec0');
  sky.addColorStop(0.9, '#e7c3a1');
  sky.addColorStop(1.0, '#f7dfbe');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, lakeY + 2);

  // Soft dawn sun wash from right
  const dawnGlow = ctx.createRadialGradient(w * 0.82, lakeY - h * 0.12, 8, w * 0.82, lakeY - h * 0.12, w * 0.55);
  dawnGlow.addColorStop(0, 'rgba(255, 234, 196, 0.58)');
  dawnGlow.addColorStop(0.45, 'rgba(240, 174, 114, 0.22)');
  dawnGlow.addColorStop(1, 'rgba(240, 174, 114, 0)');
  ctx.fillStyle = dawnGlow;
  ctx.fillRect(0, 0, w, lakeY);

  // Distant pale misty range
  ctx.beginPath();
  ctx.moveTo(0, lakeY);
  ctx.lineTo(w * 0.12, lakeY - h * 0.21);
  ctx.lineTo(w * 0.26, lakeY - h * 0.14);
  ctx.lineTo(w * 0.44, lakeY - h * 0.28);
  ctx.lineTo(w * 0.62, lakeY - h * 0.18);
  ctx.lineTo(w * 0.82, lakeY - h * 0.26);
  ctx.lineTo(w, lakeY - h * 0.16);
  ctx.lineTo(w, lakeY);
  ctx.closePath();
  ctx.fillStyle = '#4e7194';
  ctx.fill();

  // 2. Hero faceted alpine peaks (shadowed slate blue west face + sunlit alpenglow amber east face)
  const peaks = [
    { left: -0.02, apexX: 0.23, apexY: 0.24, right: 0.48 },
    { left: 0.26, apexX: 0.56, apexY: 0.15, right: 0.84 },
    { left: 0.64, apexX: 0.86, apexY: 0.27, right: 1.04 },
  ];

  for (const p of peaks) {
    const lx = p.left * w;
    const ax = p.apexX * w;
    const ay = p.apexY * h;
    const rx = p.right * w;
    const ridgeX = ax + (rx - ax) * 0.12;

    // Shadowed western face (glacier slate blue)
    const shadowGrad = ctx.createLinearGradient(lx, ay, ridgeX, lakeY);
    shadowGrad.addColorStop(0, '#3e648d');
    shadowGrad.addColorStop(0.55, '#244162');
    shadowGrad.addColorStop(1, '#162c44');
    ctx.beginPath();
    ctx.moveTo(lx, lakeY);
    ctx.lineTo(ax, ay);
    ctx.lineTo(ridgeX, lakeY);
    ctx.closePath();
    ctx.fillStyle = shadowGrad;
    ctx.fill();

    // Sunlit eastern snow face (warm alpenglow amber -> crisp frost ivory)
    const litGrad = ctx.createLinearGradient(ax, ay, rx, lakeY);
    litGrad.addColorStop(0.0, '#fae0b8');
    litGrad.addColorStop(0.32, '#eba96a');
    litGrad.addColorStop(0.68, '#b5c8d8');
    litGrad.addColorStop(1.0, '#5a7e99');
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(rx, lakeY);
    ctx.lineTo(ridgeX, lakeY);
    ctx.closePath();
    ctx.fillStyle = litGrad;
    ctx.fill();

    // Secondary sunlit snow facet streaks
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + (rx - ax) * 0.42, ay + (lakeY - ay) * 0.46);
    ctx.lineTo(ax + (rx - ax) * 0.22, ay + (lakeY - ay) * 0.52);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 241, 214, 0.55)';
    ctx.fill();
  }

  // 3. Glacial jade-turquoise alpine lake
  const lake = ctx.createLinearGradient(0, lakeY, 0, h);
  lake.addColorStop(0.0, '#4f9a98');
  lake.addColorStop(0.32, '#2a7579');
  lake.addColorStop(0.7, '#164d56');
  lake.addColorStop(1.0, '#0c2d36');
  ctx.fillStyle = lake;
  ctx.fillRect(0, lakeY, w, h - lakeY);

  // Soft mirrored alpenglow reflections in jade water
  for (const p of peaks) {
    const ax = p.apexX * w;
    const peakHeight = lakeY - p.apexY * h;
    const refH = peakHeight * 0.65;
    ctx.beginPath();
    ctx.moveTo(p.left * w, lakeY);
    ctx.lineTo(ax, lakeY + refH);
    ctx.lineTo(p.right * w, lakeY);
    ctx.closePath();
    const refGrad = ctx.createLinearGradient(ax, lakeY, ax, lakeY + refH);
    refGrad.addColorStop(0, 'rgba(244, 196, 138, 0.34)');
    refGrad.addColorStop(0.5, 'rgba(72, 134, 158, 0.24)');
    refGrad.addColorStop(1, 'rgba(22, 77, 86, 0)');
    ctx.fillStyle = refGrad;
    ctx.fill();
  }

  // Crisp lake ripple bars & drifting glacial ice floes
  for (let i = 0; i < 36; i++) {
    const t = i / 35;
    const y = lakeY + 5 + Math.pow(t, 1.4) * (h - lakeY - 12);
    const rx = rand() * w;
    const rw = w * (0.04 + rand() * 0.12);
    ctx.fillStyle = `rgba(220, 244, 242, ${(0.08 + (1 - t) * 0.14).toFixed(2)})`;
    ctx.fillRect(rx, y, rw, 1.2 + t * 1.4);
  }

  // Ice floes
  for (let i = 0; i < 7; i++) {
    const fx = w * (0.14 + rand() * 0.72);
    const fy = lakeY + h * (0.1 + rand() * 0.24);
    const fw = w * (0.035 + rand() * 0.055);
    const fh = h * (0.008 + rand() * 0.012);
    ctx.fillStyle = 'rgba(232, 245, 250, 0.78)';
    ctx.beginPath();
    ctx.ellipse(fx, fy, fw, fh, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Foreground dark spruce silhouette framing
  const drawPine = (px, baseY, treeH) => {
    ctx.fillStyle = '#0d1d27';
    ctx.beginPath();
    ctx.moveTo(px, baseY - treeH);
    ctx.lineTo(px - treeH * 0.28, baseY);
    ctx.lineTo(px + treeH * 0.28, baseY);
    ctx.closePath();
    ctx.fill();
  };
  drawPine(w * 0.04, h, h * 0.32);
  drawPine(w * 0.095, h, h * 0.23);
  drawPine(w * 0.94, h, h * 0.29);
  drawPine(w * 0.89, h, h * 0.19);

  addSubtleFilmGrain(ctx, w, h, 8833, 0.025);
}

/**
 * Render one of the 3 built-in high-aesthetic procedural studio photographs onto a Canvas 2D context.
 */
export function renderStudioSample(ctx, width, height, sampleId = 'golden-coast') {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  if (sampleId === 'nocturne-harbor') {
    renderNocturneHarbor(ctx, width, height);
  } else if (sampleId === 'arctic-dawn') {
    renderArcticDawn(ctx, width, height);
  } else {
    renderGoldenCoast(ctx, width, height);
  }
  ctx.restore();
}

// ==================== Live 3D RGB Color Cube Lattice Visualizer ====================

/**
 * Renders an interactive 3D wireframe RGB color lattice showing how the active LUT
 * warps the [0..1]^3 RGB color cube relative to the identity bounding cube.
 */
export function renderLutLattice(ctx, width, height, lut, options = {}) {
  const yaw = options.yaw ?? 0.62;
  const pitch = options.pitch ?? 0.42;
  const intensity = clamp01(options.intensity ?? 1);
  const grid = Math.max(3, Math.min(6, options.grid || 5));

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Dark optical reticle background
  const bg = ctx.createRadialGradient(width * 0.5, height * 0.48, 8, width * 0.5, height * 0.5, width * 0.65);
  bg.addColorStop(0, '#182131');
  bg.addColorStop(1, '#0b0e14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle calibration ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(width * 0.5, height * 0.5, Math.min(width, height) * 0.42, 0, Math.PI * 2);
  ctx.stroke();

  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const scale = Math.min(width, height) * 0.52;
  const cx = width * 0.5;
  const cy = height * 0.52;
  const camDist = 2.65;

  const project = (x01, y01, z01) => {
    const x = x01 - 0.5;
    const y = y01 - 0.5;
    const z = z01 - 0.5;
    // Rotate around Y (yaw) then X (pitch)
    const rx = x * cosY - z * sinY;
    const rz = x * sinY + z * cosY;
    const ry = y * cosP - rz * sinP;
    const rz2 = y * sinP + rz * cosP;
    const persp = camDist / (camDist - rz2);
    return {
      x: cx + rx * scale * persp,
      y: cy - ry * scale * persp,
      depth: rz2,
    };
  };

  // 1. Identity reference bounding cube (dashed hairline)
  const corners = [
    [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
    [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
  ].map(([r, g, b]) => project(r, g, b));
  const boxEdges = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];

  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [a, b] of boxEdges) {
    ctx.moveTo(corners[a].x, corners[a].y);
    ctx.lineTo(corners[b].x, corners[b].y);
  }
  ctx.stroke();
  ctx.restore();

  // 2. Sample warped 3D LUT lattice nodes
  const nodes = [];
  const tmp = [0, 0, 0];
  const denom = grid - 1;
  for (let bi = 0; bi < grid; bi++) {
    const bn = bi / denom;
    for (let gi = 0; gi < grid; gi++) {
      const gn = gi / denom;
      for (let ri = 0; ri < grid; ri++) {
        const rn = ri / denom;
        let ro = rn;
        let go = gn;
        let bo = bn;
        if (lut && intensity > 0) {
          sampleLut3D(lut, rn, gn, bn, tmp);
          ro = (1 - intensity) * rn + intensity * tmp[0];
          go = (1 - intensity) * gn + intensity * tmp[1];
          bo = (1 - intensity) * bn + intensity * tmp[2];
        }
        const p = project(ro, go, bo);
        nodes.push({
          ...p,
          r: clampByte(ro * 255),
          g: clampByte(go * 255),
          b: clampByte(bo * 255),
        });
      }
    }
  }

  const idxOf = (r, g, b) => (b * grid + g) * grid + r;
  const segments = [];
  for (let b = 0; b < grid; b++) {
    for (let g = 0; g < grid; g++) {
      for (let r = 0; r < grid; r++) {
        const cur = nodes[idxOf(r, g, b)];
        const neighbors = [];
        if (r + 1 < grid) neighbors.push(nodes[idxOf(r + 1, g, b)]);
        if (g + 1 < grid) neighbors.push(nodes[idxOf(r, g + 1, b)]);
        if (b + 1 < grid) neighbors.push(nodes[idxOf(r, g, b + 1)]);
        for (const nxt of neighbors) {
          segments.push({
            a: cur,
            b: nxt,
            depth: (cur.depth + nxt.depth) * 0.5,
            r: Math.round((cur.r + nxt.r) * 0.5),
            g: Math.round((cur.g + nxt.g) * 0.5),
            bl: Math.round((cur.b + nxt.b) * 0.5),
          });
        }
      }
    }
  }

  // Painter's depth sort (back-to-front)
  segments.sort((u, v) => u.depth - v.depth);
  for (const seg of segments) {
    const depthAlpha = clamp01(0.32 + (seg.depth + 0.85) * 0.42);
    ctx.strokeStyle = `rgba(${seg.r}, ${seg.g}, ${seg.bl}, ${depthAlpha.toFixed(2)})`;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(seg.a.x, seg.a.y);
    ctx.lineTo(seg.b.x, seg.b.y);
    ctx.stroke();
  }

  // Draw glowing lattice nodes sorted back-to-front
  const sortedNodes = [...nodes].sort((u, v) => u.depth - v.depth);
  for (const node of sortedNodes) {
    const rad = 1.8 + clamp01((node.depth + 0.85) * 0.65) * 1.6;
    ctx.fillStyle = `rgb(${node.r}, ${node.g}, ${node.b})`;
    ctx.beginPath();
    ctx.arc(node.x, node.y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Axis labels R / G / B at identity corners
  const axisLabels = [
    { label: 'R', pos: project(1.12, 0, 0), color: '#f87171' },
    { label: 'G', pos: project(0, 1.12, 0), color: '#2dd4bf' },
    { label: 'B', pos: project(0, 0, 1.12), color: '#38bdf8' },
  ];
  ctx.font = '600 11px ui-monospace, "SF Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const ax of axisLabels) {
    ctx.fillStyle = ax.color;
    ctx.fillText(ax.label, ax.pos.x, ax.pos.y);
  }

  ctx.restore();
}

// ==================== Museum-Grade Film Palette Card Layouts ====================

export function computeCardDimensions(layoutId, photoWidth = 1280, photoHeight = 800, targetWidth = 1600) {
  const aspect = Math.max(0.55, Math.min(2.4, photoWidth / Math.max(1, photoHeight)));
  const w = Math.max(600, Math.round(targetWidth));

  if (layoutId === 'cinema-frame') {
    const pad = Math.round(w * 0.045);
    const frameW = w - pad * 2;
    const frameH = Math.round(frameW / 2.39);
    const footerH = Math.round(w * 0.23);
    return { width: w, height: pad + frameH + footerH };
  }

  if (layoutId === 'darkroom-polaroid') {
    const cardW = Math.round(w * 0.78);
    const pad = Math.round(cardW * 0.06);
    const photoW = cardW - pad * 2;
    const clampedAspect = Math.max(0.82, Math.min(1.55, aspect));
    const photoH = Math.round(photoW / clampedAspect);
    const bottomH = Math.round(cardW * 0.30);
    return { width: cardW, height: pad + photoH + bottomH };
  }

  if (layoutId === 'editorial-split') {
    const h = Math.round(w * 0.62);
    return { width: w, height: h };
  }

  // Default: gallery-strip
  const pad = Math.round(w * 0.045);
  const photoW = w - pad * 2;
  const clampedAspect = Math.max(0.75, Math.min(2.0, aspect));
  const photoH = Math.round(photoW / clampedAspect);
  const stripH = Math.round(w * 0.245);
  return { width: w, height: pad + photoH + stripH };
}

function getInkOnColor(r, g, b) {
  return relativeLuminance(r, g, b) > 0.17913 ? '#11151d' : '#f4f2ec';
}

function renderGalleryStripCard(ctx, w, h, photo, swatches, title, subtitle, lutLabel) {
  const pad = Math.round(w * 0.045);
  const photoW = w - pad * 2;
  const stripH = Math.round(w * 0.245);
  const photoH = h - pad - stripH;

  // Deep museum titanium canvas
  ctx.fillStyle = '#0e121a';
  ctx.fillRect(0, 0, w, h);

  // Fine outer hairline border
  ctx.strokeStyle = 'rgba(226, 168, 75, 0.24)';
  ctx.lineWidth = Math.max(1.5, w * 0.0012);
  ctx.strokeRect(pad * 0.42, pad * 0.42, w - pad * 0.84, h - pad * 0.84);

  // Framed photo
  ctx.save();
  drawRoundedRectPath(ctx, pad, pad, photoW, photoH, Math.round(w * 0.008));
  ctx.clip();
  drawCoverImage(ctx, photo, pad, pad, photoW, photoH);
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1.5;
  drawRoundedRectPath(ctx, pad, pad, photoW, photoH, Math.round(w * 0.008));
  ctx.stroke();

  // 6 Color Swatch Chips
  const gap = Math.round(w * 0.012);
  const count = Math.max(1, swatches.length);
  const chipW = (photoW - gap * (count - 1)) / count;
  const chipY = pad + photoH + Math.round(w * 0.022);
  const chipH = Math.round(w * 0.105);

  swatches.forEach((s, i) => {
    const cx = pad + i * (chipW + gap);
    drawRoundedRectPath(ctx, cx, chipY, chipW, chipH, Math.round(w * 0.007));
    ctx.fillStyle = s.hex;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const ink = getInkOnColor(s.r, s.g, s.b);
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `600 ${Math.round(w * 0.0115)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(`${s.share.toFixed(1)}%`, cx + Math.round(w * 0.009), chipY + Math.round(w * 0.009));

    ctx.textBaseline = 'bottom';
    ctx.font = `700 ${Math.round(w * 0.0135)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(s.hex.toUpperCase(), cx + Math.round(w * 0.009), chipY + chipH - Math.round(w * 0.024));

    ctx.font = `500 ${Math.round(w * 0.0095)}px ui-monospace, "SF Mono", monospace`;
    ctx.globalAlpha = 0.82;
    ctx.fillText(
      `L${Math.round(s.oklch.L * 100)} C${s.oklch.C.toFixed(2)} H${Math.round(s.oklch.h)}°`,
      cx + Math.round(w * 0.009),
      chipY + chipH - Math.round(w * 0.009),
    );
    ctx.globalAlpha = 1;
  });

  // Archival Metadata Footer
  const footY = chipY + chipH + Math.round(w * 0.032);
  ctx.fillStyle = '#f3f1eb';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${Math.round(w * 0.022)}px system-ui, "PingFang SC", sans-serif`;
  ctx.fillText(title, pad, footY);

  ctx.fillStyle = '#98a4b8';
  ctx.font = `500 ${Math.round(w * 0.0125)}px ui-monospace, "SF Mono", "PingFang SC", monospace`;
  ctx.fillText(subtitle, pad, footY + Math.round(w * 0.032));

  // Right optical stamp
  ctx.textAlign = 'right';
  ctx.fillStyle = '#e2a84b';
  ctx.font = `700 ${Math.round(w * 0.0125)}px ui-monospace, "SF Mono", monospace`;
  ctx.fillText(`CHROMA LAB · ${lutLabel}`, w - pad, footY + Math.round(w * 0.005));

  ctx.fillStyle = '#6f7c92';
  ctx.font = `500 ${Math.round(w * 0.0105)}px ui-monospace, "SF Mono", monospace`;
  ctx.fillText('OKLAB PERCEPTUAL 6-COLOR ARCHIVE', w - pad, footY + Math.round(w * 0.032));
}

function renderCinemaFrameCard(ctx, w, h, photo, swatches, title, subtitle, lutLabel) {
  const pad = Math.round(w * 0.045);
  const frameW = w - pad * 2;
  const frameH = Math.round(frameW / 2.39);

  // Pure darkroom cinema matte
  ctx.fillStyle = '#080a0f';
  ctx.fillRect(0, 0, w, h);

  // Top film perforation calibration ticks
  ctx.fillStyle = 'rgba(226, 168, 75, 0.42)';
  ctx.font = `600 ${Math.round(w * 0.0095)}px ui-monospace, "SF Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('2.39:1 ANAMORPHIC STILL · CHROMA 33³ 3D LUT', pad, pad * 0.52);
  ctx.textAlign = 'right';
  ctx.fillText(`LUT // ${lutLabel.toUpperCase()}`, w - pad, pad * 0.52);

  // 2.39:1 Widescreen Photo Still
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, frameW, frameH);
  ctx.clip();
  drawCoverImage(ctx, photo, pad, pad, frameW, frameH);
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(pad, pad, frameW, frameH);

  // Continuous proportional spectrum bar (width proportional to area coverage %)
  const barY = pad + frameH + Math.round(w * 0.02);
  const barH = Math.round(w * 0.022);
  const totalShare = swatches.reduce((acc, s) => acc + Math.max(0.5, s.share), 0) || 100;
  let cursorX = pad;
  ctx.save();
  drawRoundedRectPath(ctx, pad, barY, frameW, barH, Math.round(barH / 2));
  ctx.clip();
  swatches.forEach((s, idx) => {
    const segW = idx === swatches.length - 1
      ? pad + frameW - cursorX
      : (Math.max(0.5, s.share) / totalShare) * frameW;
    ctx.fillStyle = s.hex;
    ctx.fillRect(cursorX, barY, segW + 1, barH);
    cursorX += segW;
  });
  ctx.restore();

  // Swatch legend row + cinema title block
  const legY = barY + barH + Math.round(w * 0.025);
  const colW = frameW / Math.max(1, swatches.length);
  swatches.forEach((s, i) => {
    const cx = pad + i * colW;
    ctx.fillStyle = s.hex;
    drawRoundedRectPath(ctx, cx, legY, Math.round(w * 0.022), Math.round(w * 0.022), 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#f3f1eb';
    ctx.font = `700 ${Math.round(w * 0.0115)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(s.hex.toUpperCase(), cx + Math.round(w * 0.03), legY - 1);

    ctx.fillStyle = '#92a0b6';
    ctx.font = `500 ${Math.round(w * 0.0095)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(`${s.share.toFixed(1)}% · H${Math.round(s.oklch.h)}°`, cx + Math.round(w * 0.03), legY + Math.round(w * 0.014));
  });

  // Bottom cinema title
  const titleY = legY + Math.round(w * 0.056);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#f3f1eb';
  ctx.font = `700 ${Math.round(w * 0.025)}px system-ui, "PingFang SC", sans-serif`;
  ctx.fillText(title, pad, titleY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#cfd6e2';
  ctx.font = `500 ${Math.round(w * 0.0125)}px ui-monospace, "SF Mono", "PingFang SC", monospace`;
  ctx.fillText(subtitle, w - pad, titleY + Math.round(w * 0.008));
}

function renderDarkroomPolaroidCard(ctx, w, h, photo, swatches, title, subtitle, lutLabel) {
  const pad = Math.round(w * 0.06);
  const photoW = w - pad * 2;
  const bottomH = Math.round(w * 0.30);
  const photoH = h - pad - bottomH;

  // Warm archival museum cotton-rag paper
  ctx.fillStyle = '#f3efe6';
  ctx.fillRect(0, 0, w, h);

  // Subtle embossed inner frame line
  ctx.strokeStyle = 'rgba(20, 26, 36, 0.11)';
  ctx.lineWidth = Math.max(1.5, w * 0.0014);
  ctx.strokeRect(pad * 0.4, pad * 0.4, w - pad * 0.8, h - pad * 0.8);

  // Recessed photo cavity shadow
  ctx.fillStyle = '#11151d';
  ctx.fillRect(pad - 2, pad - 2, photoW + 4, photoH + 4);
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, photoW, photoH);
  ctx.clip();
  drawCoverImage(ctx, photo, pad, pad, photoW, photoH);
  ctx.restore();

  // 6 precision aligned color stamps below photo
  const gap = Math.round(w * 0.014);
  const count = Math.max(1, swatches.length);
  const stampW = (photoW - gap * (count - 1)) / count;
  const stampY = pad + photoH + Math.round(w * 0.032);
  const stampH = Math.round(w * 0.072);

  swatches.forEach((s, i) => {
    const sx = pad + i * (stampW + gap);
    drawRoundedRectPath(ctx, sx, stampY, stampW, stampH, Math.round(w * 0.006));
    ctx.fillStyle = s.hex;
    ctx.fill();
    ctx.strokeStyle = 'rgba(18, 22, 30, 0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#252c38';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${Math.round(w * 0.013)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(s.hex.toUpperCase(), sx + stampW * 0.5, stampY + stampH + Math.round(w * 0.012));

    ctx.fillStyle = '#687385';
    ctx.font = `500 ${Math.round(w * 0.0105)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(`${s.share.toFixed(0)}%`, sx + stampW * 0.5, stampY + stampH + Math.round(w * 0.030));
  });

  // Archival gallery title & camera metadata
  const textY = stampY + stampH + Math.round(w * 0.068);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#151a24';
  ctx.font = `700 ${Math.round(w * 0.028)}px system-ui, "PingFang SC", sans-serif`;
  ctx.fillText(title, pad, textY);

  ctx.fillStyle = '#535e70';
  ctx.font = `500 ${Math.round(w * 0.014)}px ui-monospace, "SF Mono", "PingFang SC", monospace`;
  ctx.fillText(subtitle, pad, textY + Math.round(w * 0.04));

  ctx.textAlign = 'right';
  ctx.fillStyle = '#9a6b22';
  ctx.font = `700 ${Math.round(w * 0.0135)}px ui-monospace, "SF Mono", monospace`;
  ctx.fillText(`CHROMA LAB · ${lutLabel}`, w - pad, textY + Math.round(w * 0.008));
}

function renderEditorialSplitCard(ctx, w, h, photo, swatches, title, subtitle, lutLabel) {
  const pad = Math.round(w * 0.036);
  const splitGap = Math.round(w * 0.03);
  const leftW = Math.round((w - pad * 2 - splitGap) * 0.62);
  const rightX = pad + leftW + splitGap;
  const rightW = w - pad - rightX;
  const contentH = h - pad * 2;

  // Deep art-monograph background
  ctx.fillStyle = '#0e131c';
  ctx.fillRect(0, 0, w, h);

  // Subtle brass vertical hairline separating photo & dossier
  ctx.fillStyle = 'rgba(226, 168, 75, 0.28)';
  ctx.fillRect(rightX - Math.round(splitGap * 0.5), pad, 1.5, contentH);

  // Left: Full framed photograph
  ctx.save();
  drawRoundedRectPath(ctx, pad, pad, leftW, contentH, Math.round(w * 0.009));
  ctx.clip();
  drawCoverImage(ctx, photo, pad, pad, leftW, contentH);
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  drawRoundedRectPath(ctx, pad, pad, leftW, contentH, Math.round(w * 0.009));
  ctx.stroke();

  // Right: Editorial Monograph Header
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#e2a84b';
  ctx.font = `700 ${Math.round(w * 0.011)}px ui-monospace, "SF Mono", monospace`;
  ctx.fillText(`CHROMA LAB DOSSIER · ${lutLabel}`, rightX, pad);

  ctx.fillStyle = '#f3f1eb';
  ctx.font = `700 ${Math.round(w * 0.023)}px system-ui, "PingFang SC", sans-serif`;
  ctx.fillText(title, rightX, pad + Math.round(w * 0.022));

  ctx.fillStyle = '#94a2b8';
  ctx.font = `500 ${Math.round(w * 0.011)}px ui-monospace, "SF Mono", "PingFang SC", monospace`;
  ctx.fillText(subtitle, rightX, pad + Math.round(w * 0.055));

  // Divider line
  const listTop = pad + Math.round(w * 0.082);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(rightX, listTop - Math.round(w * 0.01), rightW, 1);

  // Vertical 6-swatch dossier list
  const listH = h - pad - listTop - Math.round(w * 0.024);
  const count = Math.max(1, swatches.length);
  const rowGap = Math.round(w * 0.011);
  const rowH = (listH - rowGap * (count - 1)) / count;

  swatches.forEach((s, i) => {
    const ry = listTop + i * (rowH + rowGap);
    const chipW = Math.round(rightW * 0.28);

    // Color chip
    drawRoundedRectPath(ctx, rightX, ry, chipW, rowH, Math.round(w * 0.006));
    ctx.fillStyle = s.hex;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Index badge inside chip
    ctx.fillStyle = getInkOnColor(s.r, s.g, s.b);
    ctx.font = `700 ${Math.round(w * 0.011)}px ui-monospace, "SF Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`0${i + 1}`, rightX + Math.round(w * 0.008), ry + rowH * 0.5);

    // Telemetry column
    const infoX = rightX + chipW + Math.round(w * 0.014);
    const infoW = rightW - chipW - Math.round(w * 0.014);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#f3f1eb';
    ctx.font = `700 ${Math.round(w * 0.013)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(`${s.hex.toUpperCase()}  ${s.name}`, infoX, ry + Math.round(rowH * 0.08));

    ctx.fillStyle = '#9aa8bd';
    ctx.font = `500 ${Math.round(w * 0.0098)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(
      `OKLCH ${(s.oklch.L * 100).toFixed(0)}% · ${s.oklch.C.toFixed(2)} · ${Math.round(s.oklch.h)}°`,
      infoX,
      ry + Math.round(rowH * 0.42),
    );

    // Area coverage bar
    const barY = ry + Math.round(rowH * 0.78);
    const barH = Math.max(3, Math.round(w * 0.0032));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.fillRect(infoX, barY, infoW - Math.round(w * 0.045), barH);
    ctx.fillStyle = s.hex;
    ctx.fillRect(infoX, barY, (infoW - Math.round(w * 0.045)) * clamp01(s.share / 100), barH);

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#cfd6e2';
    ctx.font = `600 ${Math.round(w * 0.0102)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(`${s.share.toFixed(1)}%`, rightX + rightW, barY + barH * 0.5);
  });

  // Footer colophon
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#6f7d94';
  ctx.font = `500 ${Math.round(w * 0.0095)}px ui-monospace, "SF Mono", monospace`;
  ctx.fillText('OKLAB PERCEPTUAL K-MEANS++ · ZERO UPLOAD OFFLINE STUDIO', rightX, h - pad);
}

/**
 * Render one of the 4 museum-grade Film Palette Cards onto a Canvas 2D context.
 */
export function renderFilmPaletteCard(ctx, photoSource, swatches, options = {}) {
  const layoutId = options.layoutId || 'gallery-strip';
  const title = String(options.title || 'CHROMA LAB ARCHIVE').trim() || 'CHROMA LAB ARCHIVE';
  const subtitle = String(options.subtitle || 'OKLab Perceptual 6-Color · 33³ 3D LUT').trim();
  const lutLabel = String(options.lutLabel || 'NEUTRAL').trim();
  const width = options.width || ctx.canvas?.width || 1600;
  const height = options.height || ctx.canvas?.height || 1200;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (layoutId === 'cinema-frame') {
    renderCinemaFrameCard(ctx, width, height, photoSource, swatches, title, subtitle, lutLabel);
  } else if (layoutId === 'darkroom-polaroid') {
    renderDarkroomPolaroidCard(ctx, width, height, photoSource, swatches, title, subtitle, lutLabel);
  } else if (layoutId === 'editorial-split') {
    renderEditorialSplitCard(ctx, width, height, photoSource, swatches, title, subtitle, lutLabel);
  } else {
    renderGalleryStripCard(ctx, width, height, photoSource, swatches, title, subtitle, lutLabel);
  }

  ctx.restore();
}
