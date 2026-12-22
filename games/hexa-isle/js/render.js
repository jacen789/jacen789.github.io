/**
 * 《星屿拓境 · HEXA ISLE》Canvas 2D 浮空群岛微缩景观渲染器
 * 纯渲染模块：严格独立，不依赖核心规则引擎模块；100% Node.js 安全可导入。
 * Orbital Titanium 视觉体系：深钛黑海面 + 3D 岩层黄铜浮岛 + 5 大高辨识微缩生态。
 */

import { hashCoords as hashFloat } from '../../../shared/rng.js';
import { roundedRectPath as drawRoundedRect } from '../../../shared/canvas-path.js';
import { JuiceBox } from '../../../shared/juice.js';

export const HEX_RADIUS = 56;
export const ISO_Y_SCALE = 0.88;
export const SLAB_DEPTH = 13;

const SQRT3 = Math.sqrt(3);
const TWO_PI = Math.PI * 2;

export const BIOME_STYLE = Object.freeze({
  forest: Object.freeze({
    id: 'forest',
    name: '翠松林地',
    base: '#166534',
    baseLight: '#15803d',
    accent: '#10b981',
    bright: '#34d399',
    dark: '#064e3b',
    badgeBg: 'rgba(6, 78, 59, 0.92)',
    cliffLeft: '#3b4a3e',
    cliffRight: '#243028',
  }),
  wheat: Object.freeze({
    id: 'wheat',
    name: '黄金麦田',
    base: '#ca8a04',
    baseLight: '#eab308',
    accent: '#e2a84b',
    bright: '#fde047',
    dark: '#854d0e',
    badgeBg: 'rgba(113, 63, 18, 0.92)',
    cliffLeft: '#5c4d32',
    cliffRight: '#3c3120',
  }),
  water: Object.freeze({
    id: 'water',
    name: '碧蓝海湾',
    base: '#0369a1',
    baseLight: '#0284c7',
    accent: '#38bdf8',
    bright: '#bae6fd',
    dark: '#0c4a6e',
    badgeBg: 'rgba(12, 74, 110, 0.92)',
    cliffLeft: '#1b496b',
    cliffRight: '#0f2d47',
  }),
  town: Object.freeze({
    id: 'town',
    name: '灯火港镇',
    base: '#7c3f2c',
    baseLight: '#9a543d',
    accent: '#f97316',
    bright: '#fdba74',
    dark: '#4a2217',
    badgeBg: 'rgba(124, 45, 18, 0.92)',
    cliffLeft: '#5e3c33',
    cliffRight: '#3c2520',
  }),
  rail: Object.freeze({
    id: 'rail',
    name: '黄铜星轨',
    base: '#283548',
    baseLight: '#3b4c63',
    accent: '#e2a84b',
    bright: '#f8d483',
    dark: '#162030',
    badgeBg: 'rgba(30, 41, 59, 0.94)',
    cliffLeft: '#475569',
    cliffRight: '#293548',
  }),
});

export function axialToWorld(q, r, radius = HEX_RADIUS, yScale = ISO_Y_SCALE) {
  return {
    x: radius * SQRT3 * (q + r * 0.5),
    y: radius * 1.5 * r * yScale,
  };
}

export function axialRound(qf, rf) {
  const sf = -qf - rf;
  let rq = Math.round(qf);
  let rr = Math.round(rf);
  const rs = Math.round(sf);

  const qDiff = Math.abs(rq - qf);
  const rDiff = Math.abs(rr - rf);
  const sDiff = Math.abs(rs - sf);

  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }
  return { q: rq === 0 ? 0 : rq, r: rr === 0 ? 0 : rr };
}

export function worldToAxial(wx, wy, radius = HEX_RADIUS, yScale = ISO_Y_SCALE) {
  const uy = wy / yScale;
  const qf = ((SQRT3 / 3) * wx - (1 / 3) * uy) / radius;
  const rf = ((2 / 3) * uy) / radius;
  return axialRound(qf, rf);
}

export function screenToWorld(sx, sy, camera, width, height) {
  return {
    x: (sx - width * 0.5) / camera.zoom + camera.x,
    y: (sy - height * 0.5) / camera.zoom + camera.y,
  };
}

export function worldToScreen(wx, wy, camera, width, height) {
  return {
    x: (wx - camera.x) * camera.zoom + width * 0.5,
    y: (wy - camera.y) * camera.zoom + height * 0.5,
  };
}

function rotatedEdgesOf(edges, rotation = 0) {
  const rot = ((Math.trunc(rotation) % 6) + 6) % 6;
  const out = new Array(6);
  for (let e = 0; e < 6; e += 1) {
    out[e] = edges[(e - rot + 6) % 6];
  }
  return out;
}

function getHexVertices(cx, cy, radius, yScale = ISO_Y_SCALE) {
  const verts = new Array(6);
  for (let i = 0; i < 6; i += 1) {
    const ang = (Math.PI / 3) * i - Math.PI / 6;
    verts[i] = {
      x: cx + Math.cos(ang) * radius,
      y: cy + Math.sin(ang) * radius * yScale,
    };
  }
  return verts;
}

function getEdgeMidpoint(verts, edgeIdx) {
  const a = verts[edgeIdx];
  const b = verts[(edgeIdx + 1) % 6];
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
  };
}

function traceHexPath(ctx, verts) {
  ctx.beginPath();
  ctx.moveTo(verts[0].x, verts[0].y);
  for (let i = 1; i < 6; i += 1) {
    ctx.lineTo(verts[i].x, verts[i].y);
  }
  ctx.closePath();
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * ((t - 1) ** 3) + c1 * ((t - 1) ** 2);
}

/**
 * 在小圆牌或任务浮标上绘制清晰的矢量地貌图标（确保色弱友好、零平台字体差异）
 */
export function drawBiomeSymbol(ctx, biome, x, y, size) {
  ctx.save();
  ctx.translate(x, y);

  if (biome === 'forest') {
    // 翠松双层树冠 + 树干
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-size * 0.12, size * 0.28, size * 0.24, size * 0.34);
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.22);
    ctx.lineTo(size * 0.55, size * 0.36);
    ctx.lineTo(-size * 0.55, size * 0.36);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#6ee7b7';
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.65);
    ctx.lineTo(size * 0.42, -size * 0.04);
    ctx.lineTo(-size * 0.42, -size * 0.04);
    ctx.closePath();
    ctx.fill();
  } else if (biome === 'wheat') {
    // 麦穗束
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(1.4, size * 0.16);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-size * 0.38, size * 0.45);
    ctx.lineTo(size * 0.38, -size * 0.45);
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    for (let i = -1; i <= 1; i += 1) {
      const ox = i * size * 0.19;
      const oy = -i * size * 0.21;
      ctx.beginPath();
      ctx.ellipse(ox - size * 0.16, oy - size * 0.05, size * 0.13, size * 0.23, -0.5, 0, TWO_PI);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(ox + size * 0.16, oy + size * 0.05, size * 0.13, size * 0.23, 0.9, 0, TWO_PI);
      ctx.fill();
    }
  } else if (biome === 'water') {
    // 双层浪纹
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = Math.max(1.6, size * 0.18);
    ctx.lineCap = 'round';
    for (const dy of [-size * 0.16, size * 0.22]) {
      ctx.beginPath();
      ctx.moveTo(-size * 0.5, dy);
      ctx.quadraticCurveTo(-size * 0.25, dy - size * 0.24, 0, dy);
      ctx.quadraticCurveTo(size * 0.25, dy + size * 0.24, size * 0.5, dy);
      ctx.stroke();
    }
  } else if (biome === 'town') {
    // 尖顶灯火小屋
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-size * 0.36, -size * 0.02, size * 0.72, size * 0.52);
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.58);
    ctx.lineTo(size * 0.52, size * 0.02);
    ctx.lineTo(-size * 0.52, size * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-size * 0.14, size * 0.14, size * 0.28, size * 0.24);
  } else if (biome === 'rail') {
    // 平行黄铜铁轨 + 枕木
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = Math.max(1.4, size * 0.15);
    ctx.lineCap = 'round';
    for (const dy of [-size * 0.32, 0, size * 0.32]) {
      ctx.beginPath();
      ctx.moveTo(-size * 0.44, dy);
      ctx.lineTo(size * 0.44, dy);
      ctx.stroke();
    }
    ctx.strokeStyle = '#f8d483';
    ctx.lineWidth = Math.max(1.6, size * 0.17);
    ctx.beginPath();
    ctx.moveTo(-size * 0.24, -size * 0.5);
    ctx.lineTo(-size * 0.24, size * 0.5);
    ctx.moveTo(size * 0.24, -size * 0.5);
    ctx.lineTo(size * 0.24, size * 0.5);
    ctx.stroke();
  }

  ctx.restore();
}

function getDominantBiome(edges) {
  const counts = {};
  let best = edges[0] || 'forest';
  let bestC = 0;
  for (const b of edges) {
    counts[b] = (counts[b] || 0) + 1;
    if (counts[b] > bestC && b !== 'rail') {
      bestC = counts[b];
      best = b;
    }
  }
  return best;
}

function drawPineTree(ctx, x, y, scale) {
  // 地面软影
  ctx.fillStyle = 'rgba(4, 24, 15, 0.45)';
  ctx.beginPath();
  ctx.ellipse(x + scale * 0.14, y + scale * 0.22, scale * 0.55, scale * 0.28, 0, 0, TWO_PI);
  ctx.fill();

  // 树干
  ctx.fillStyle = '#5c3a21';
  ctx.fillRect(x - scale * 0.12, y - scale * 0.05, scale * 0.24, scale * 0.32);

  // 底层深翠松枝
  ctx.fillStyle = '#065f46';
  ctx.beginPath();
  ctx.moveTo(x, y - scale * 0.85);
  ctx.lineTo(x + scale * 0.62, y + scale * 0.06);
  ctx.lineTo(x - scale * 0.62, y + scale * 0.06);
  ctx.closePath();
  ctx.fill();

  // 中层明翠松冠
  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.moveTo(x, y - scale * 1.25);
  ctx.lineTo(x + scale * 0.5, y - scale * 0.32);
  ctx.lineTo(x - scale * 0.5, y - scale * 0.32);
  ctx.closePath();
  ctx.fill();

  // 顶层受光亮绿
  ctx.fillStyle = '#6ee7b7';
  ctx.beginPath();
  ctx.moveTo(x, y - scale * 1.48);
  ctx.lineTo(x + scale * 0.28, y - scale * 0.8);
  ctx.lineTo(x - scale * 0.26, y - scale * 0.8);
  ctx.closePath();
  ctx.fill();
}

function drawCottage(ctx, x, y, scale, roofWarm = true) {
  // 暖光灯晕
  const glow = ctx.createRadialGradient(x, y + scale * 0.1, 0, x, y + scale * 0.1, scale * 1.45);
  glow.addColorStop(0, 'rgba(253, 224, 71, 0.34)');
  glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y + scale * 0.1, scale * 1.45, 0, TWO_PI);
  ctx.fill();

  // 建筑投影
  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.fillRect(x - scale * 0.52, y + scale * 0.14, scale * 1.15, scale * 0.34);

  // 左/右墙面
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(x - scale * 0.48, y - scale * 0.24, scale * 0.54, scale * 0.58);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(x + scale * 0.06, y - scale * 0.24, scale * 0.42, scale * 0.58);

  // 人字尖顶
  ctx.fillStyle = roofWarm ? '#f97316' : '#d97706';
  ctx.beginPath();
  ctx.moveTo(x, y - scale * 0.82);
  ctx.lineTo(x + scale * 0.62, y - scale * 0.18);
  ctx.lineTo(x - scale * 0.62, y - scale * 0.18);
  ctx.closePath();
  ctx.fill();

  // 屋脊高光
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = Math.max(1, scale * 0.1);
  ctx.beginPath();
  ctx.moveTo(x, y - scale * 0.8);
  ctx.lineTo(x - scale * 0.56, y - scale * 0.22);
  ctx.stroke();

  // 发光窗格
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(x - scale * 0.3, y - scale * 0.04, scale * 0.2, scale * 0.22);
  ctx.fillRect(x + scale * 0.14, y - scale * 0.04, scale * 0.18, scale * 0.22);
}

function drawWheatWedgeDecor(ctx, cx, cy, mid, radius, seedQ, seedR, edgeIdx, time) {
  const dx = mid.x - cx;
  const dy = mid.y - cy;
  const px = cx + dx * 0.54;
  const py = cy + dy * 0.54;
  const ang = Math.atan2(dy, dx);
  const perpX = -Math.sin(ang);
  const perpY = Math.cos(ang);
  const sway = Math.sin(time * 2.1 + seedQ * 1.3 + seedR * 0.9 + edgeIdx) * 1.1;

  // 金色田垄纹路
  ctx.strokeStyle = 'rgba(133, 77, 14, 0.36)';
  ctx.lineWidth = Math.max(1.2, radius * 0.032);
  ctx.lineCap = 'round';
  for (let i = -2; i <= 2; i += 1) {
    const f = 0.28 + (i + 2) * 0.14;
    const bx = cx + dx * f;
    const by = cy + dy * f;
    const span = radius * (0.12 + f * 0.22);
    ctx.beginPath();
    ctx.moveTo(bx - perpX * span, by - perpY * span);
    ctx.lineTo(bx + perpX * span, by + perpY * span);
    ctx.stroke();
  }

  // 闪光麦浪穗点
  ctx.fillStyle = '#fef08a';
  for (let k = 0; k < 4; k += 1) {
    const u = 0.36 + hashFloat(seedQ, seedR, edgeIdx * 11 + k) * 0.42;
    const v = (hashFloat(seedR, seedQ, edgeIdx * 17 + k) - 0.5) * 0.46;
    const sx = cx + dx * u + perpX * radius * v + sway * 0.4;
    const sy = cy + dy * u + perpY * radius * v;
    ctx.beginPath();
    ctx.ellipse(sx, sy, radius * 0.045, radius * 0.025, ang + 0.5, 0, TWO_PI);
    ctx.fill();
  }

  // 偶尔点缀一个微缩草垛
  if (hashFloat(seedQ, seedR, edgeIdx + 91) > 0.68) {
    ctx.fillStyle = '#a16207';
    ctx.beginPath();
    ctx.ellipse(px, py + 1.5, radius * 0.09, radius * 0.06, 0, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.ellipse(px, py, radius * 0.085, radius * 0.055, 0, 0, TWO_PI);
    ctx.fill();
  }
}

function drawWaterWedgeDecor(ctx, cx, cy, mid, radius, seedQ, seedR, edgeIdx, time) {
  const dx = mid.x - cx;
  const dy = mid.y - cy;
  const px = cx + dx * 0.56;
  const py = cy + dy * 0.56;
  const shift = Math.sin(time * 2.4 + seedQ * 0.8 + seedR * 1.1 + edgeIdx) * (radius * 0.04);

  // 粼粼白波纹
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
  ctx.lineWidth = Math.max(1.2, radius * 0.03);
  ctx.lineCap = 'round';
  const waveW = radius * 0.16;
  for (const offset of [-0.14, 0.1]) {
    const wx = px + shift + offset * radius * 0.5;
    const wy = py + offset * radius * 0.55;
    ctx.beginPath();
    ctx.moveTo(wx - waveW, wy);
    ctx.quadraticCurveTo(wx - waveW * 0.4, wy - radius * 0.05, wx, wy);
    ctx.quadraticCurveTo(wx + waveW * 0.4, wy + radius * 0.05, wx + waveW, wy);
    ctx.stroke();
  }
}

function drawRailCurves(ctx, cx, cy, verts, rotatedEdges, radius) {
  const railDirs = [];
  for (let e = 0; e < 6; e += 1) {
    if (rotatedEdges[e] === 'rail') railDirs.push(e);
  }
  if (railDirs.length === 0) return;

  const drawSingleCurve = (p0, cp, p1) => {
    // 碎石路基
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = radius * 0.22;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y);
    ctx.stroke();

    // 木质枕木虚线
    ctx.save();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = radius * 0.16;
    ctx.setLineDash([radius * 0.055, radius * 0.075]);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y);
    ctx.stroke();
    ctx.restore();

    // 外层黄铜轨道宽线
    ctx.strokeStyle = '#e2a84b';
    ctx.lineWidth = radius * 0.115;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y);
    ctx.stroke();

    // 中央凹槽，制造双轨立体感
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = radius * 0.048;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y);
    ctx.stroke();

    // 轨道金属高光
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
    ctx.lineWidth = Math.max(1.1, radius * 0.02);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y);
    ctx.stroke();
  };

  const center = { x: cx, y: cy };
  if (railDirs.length === 2) {
    const m0 = getEdgeMidpoint(verts, railDirs[0]);
    const m1 = getEdgeMidpoint(verts, railDirs[1]);
    drawSingleCurve(m0, center, m1);
  } else {
    for (const dir of railDirs) {
      const m = getEdgeMidpoint(verts, dir);
      const midCtrl = { x: (m.x + cx) * 0.5, y: (m.y + cy) * 0.5 };
      drawSingleCurve(m, midCtrl, center);
    }
    // 中心黄铜星轨转盘
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#e2a84b';
    ctx.lineWidth = Math.max(1.5, radius * 0.045);
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.14, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8d483';
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.045, 0, TWO_PI);
    ctx.fill();
  }
}

/**
 * 绘制单块 3D 浮空六边形地块（复用于主棋盘、悬停预览、底部手牌与队列）
 */
export function drawHexTile(ctx, {
  cx,
  cy,
  radius = HEX_RADIUS,
  yScale = ISO_Y_SCALE,
  slabDepth = SLAB_DEPTH,
  rotatedEdges,
  seedQ = 0,
  seedR = 0,
  isOrigin = false,
  isPerfect = false,
  isGhost = false,
  showEdgePips = false,
  time = 0,
}) {
  const verts = getHexVertices(cx, cy, radius, yScale);
  const dominant = getDominantBiome(rotatedEdges);
  const domStyle = BIOME_STYLE[dominant] || BIOME_STYLE.forest;
  const allWater = rotatedEdges.every((b) => b === 'water');

  ctx.save();
  if (isGhost) {
    ctx.globalAlpha = 0.86;
  }

  // 1. 底部悬空投影与 3D 岩层斜切侧面（v3 -> v2 左受光面，v2 -> v1 右背光面）
  if (slabDepth > 0) {
    if (!isGhost) {
      ctx.fillStyle = 'rgba(2, 6, 14, 0.42)';
      ctx.beginPath();
      ctx.moveTo(verts[3].x, verts[3].y + slabDepth + 4);
      ctx.lineTo(verts[2].x, verts[2].y + slabDepth + 6);
      ctx.lineTo(verts[1].x, verts[1].y + slabDepth + 4);
      ctx.lineTo(verts[1].x, verts[1].y);
      ctx.lineTo(verts[2].x, verts[2].y);
      ctx.lineTo(verts[3].x, verts[3].y);
      ctx.closePath();
      ctx.fill();
    }

    // 左下岩面 (v3 -> v2)
    ctx.fillStyle = allWater ? '#164e63' : domStyle.cliffLeft;
    ctx.beginPath();
    ctx.moveTo(verts[3].x, verts[3].y);
    ctx.lineTo(verts[2].x, verts[2].y);
    ctx.lineTo(verts[2].x, verts[2].y + slabDepth);
    ctx.lineTo(verts[3].x, verts[3].y + slabDepth);
    ctx.closePath();
    ctx.fill();

    // 右下岩面 (v2 -> v1)
    ctx.fillStyle = allWater ? '#0c4a6e' : domStyle.cliffRight;
    ctx.beginPath();
    ctx.moveTo(verts[2].x, verts[2].y);
    ctx.lineTo(verts[1].x, verts[1].y);
    ctx.lineTo(verts[1].x, verts[1].y + slabDepth);
    ctx.lineTo(verts[2].x, verts[2].y + slabDepth);
    ctx.closePath();
    ctx.fill();

    // 岩层中段黄铜矿脉装饰线
    ctx.strokeStyle = allWater ? 'rgba(56, 189, 248, 0.35)' : 'rgba(226, 168, 75, 0.32)';
    ctx.lineWidth = Math.max(1, radius * 0.022);
    ctx.beginPath();
    ctx.moveTo(verts[3].x, verts[3].y + slabDepth * 0.56);
    ctx.lineTo(verts[2].x, verts[2].y + slabDepth * 0.56);
    ctx.lineTo(verts[1].x, verts[1].y + slabDepth * 0.56);
    ctx.stroke();

    // 侧面轮廓描边
    ctx.strokeStyle = 'rgba(7, 10, 16, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(verts[3].x, verts[3].y);
    ctx.lineTo(verts[3].x, verts[3].y + slabDepth);
    ctx.lineTo(verts[2].x, verts[2].y + slabDepth);
    ctx.lineTo(verts[1].x, verts[1].y + slabDepth);
    ctx.lineTo(verts[1].x, verts[1].y);
    ctx.moveTo(verts[2].x, verts[2].y);
    ctx.lineTo(verts[2].x, verts[2].y + slabDepth);
    ctx.stroke();
  }

  // 2. 裁剪至顶面六边形内部并绘制 6 个地貌扇区
  ctx.save();
  traceHexPath(ctx, verts);
  ctx.clip();

  // 底色兜底消除抗锯齿接缝
  ctx.fillStyle = domStyle.base;
  ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);

  for (let e = 0; e < 6; e += 1) {
    const biome = rotatedEdges[e];
    const st = BIOME_STYLE[biome] || BIOME_STYLE.forest;
    const va = verts[e];
    const vb = verts[(e + 1) % 6];
    const mid = getEdgeMidpoint(verts, e);

    const grad = ctx.createLinearGradient(cx, cy, mid.x, mid.y);
    grad.addColorStop(0, st.baseLight);
    grad.addColorStop(1, st.base);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(va.x, va.y);
    ctx.lineTo(vb.x, vb.y);
    ctx.closePath();
    ctx.fill();
    // 细微同色描边无缝填充相邻扇区
    ctx.strokeStyle = st.base;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // 不同地貌扇区之间添加柔和浅岸线/边界过渡
  for (let i = 0; i < 6; i += 1) {
    const bPrev = rotatedEdges[(i + 5) % 6];
    const bCurr = rotatedEdges[i];
    if (bPrev === bCurr) continue;
    const isWaterBorder = bPrev === 'water' || bCurr === 'water';
    ctx.strokeStyle = isWaterBorder ? 'rgba(224, 242, 254, 0.45)' : 'rgba(11, 15, 23, 0.22)';
    ctx.lineWidth = isWaterBorder ? Math.max(1.5, radius * 0.036) : Math.max(1, radius * 0.02);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(verts[i].x, verts[i].y);
    ctx.stroke();
  }

  const isPureTile = rotatedEdges.every((b) => b === rotatedEdges[0]);

  // 多地貌交汇时柔和过渡中心交点，纯地貌地块保持整片通透自然
  if (!isPureTile) {
    const centerStyle = BIOME_STYLE[dominant] || BIOME_STYLE.forest;
    ctx.save();
    ctx.globalAlpha = 0.48;
    const centerGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 0.28);
    centerGrad.addColorStop(0, centerStyle.baseLight);
    centerGrad.addColorStop(0.6, centerStyle.base);
    centerGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = centerGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.28, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }

  // 3. 绘制每个扇区的微缩地貌生态细节
  for (let e = 0; e < 6; e += 1) {
    const biome = rotatedEdges[e];
    const mid = getEdgeMidpoint(verts, e);
    const dx = mid.x - cx;
    const dy = mid.y - cy;

    if (biome === 'forest') {
      const treeScale = radius * 0.145;
      const t1x = cx + dx * 0.48 + (hashFloat(seedQ, seedR, e * 3 + 1) - 0.5) * radius * 0.14;
      const t1y = cy + dy * 0.48 + (hashFloat(seedQ, seedR, e * 3 + 2) - 0.5) * radius * 0.12;
      const t2x = cx + dx * 0.72 + (hashFloat(seedQ, seedR, e * 5 + 3) - 0.5) * radius * 0.18;
      const t2y = cy + dy * 0.72 + (hashFloat(seedQ, seedR, e * 5 + 4) - 0.5) * radius * 0.12;
      if (t1y < t2y) {
        drawPineTree(ctx, t1x, t1y, treeScale * 0.92);
        drawPineTree(ctx, t2x, t2y, treeScale * 1.05);
      } else {
        drawPineTree(ctx, t2x, t2y, treeScale * 1.05);
        drawPineTree(ctx, t1x, t1y, treeScale * 0.92);
      }
    } else if (biome === 'wheat') {
      drawWheatWedgeDecor(ctx, cx, cy, mid, radius, seedQ, seedR, e, time);
    } else if (biome === 'water') {
      drawWaterWedgeDecor(ctx, cx, cy, mid, radius, seedQ, seedR, e, time);
    } else if (biome === 'town') {
      const hScale = radius * 0.155;
      const hx = cx + dx * 0.56;
      const hy = cy + dy * 0.56;
      const warm = hashFloat(seedQ, seedR, e + 37) > 0.4;
      drawCottage(ctx, hx, hy, hScale, warm);
    }
  }

  // 纯生态整块地标：风车 / 古松林 / 灯火钟楼 / 黄铜帆船
  if (isPureTile && !isOrigin && radius >= 32) {
    const pureBiome = rotatedEdges[0];
    if (pureBiome === 'water') {
      const bob = Math.sin(time * 2.2 + seedQ + seedR) * 1.5;
      ctx.save();
      ctx.translate(cx, cy + bob);
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.moveTo(-radius * 0.16, 0);
      ctx.lineTo(radius * 0.16, 0);
      ctx.lineTo(radius * 0.1, radius * 0.08);
      ctx.lineTo(-radius * 0.1, radius * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.moveTo(0, -radius * 0.24);
      ctx.lineTo(radius * 0.13, -radius * 0.02);
      ctx.lineTo(0, -radius * 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (pureBiome === 'wheat') {
      // 缓转黄铜麦田风车
      ctx.save();
      ctx.translate(cx, cy + radius * 0.06);
      ctx.fillStyle = 'rgba(113, 63, 18, 0.36)';
      ctx.beginPath();
      ctx.ellipse(2, radius * 0.07, radius * 0.16, radius * 0.08, 0, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(-radius * 0.11, radius * 0.06);
      ctx.lineTo(-radius * 0.07, -radius * 0.2);
      ctx.lineTo(radius * 0.07, -radius * 0.2);
      ctx.lineTo(radius * 0.11, radius * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.moveTo(0, -radius * 0.3);
      ctx.lineTo(radius * 0.09, -radius * 0.19);
      ctx.lineTo(-radius * 0.09, -radius * 0.19);
      ctx.closePath();
      ctx.fill();
      // 旋转风车翼
      ctx.translate(0, -radius * 0.18);
      ctx.rotate(time * 0.85 + seedQ * 0.7 + seedR * 0.5);
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = Math.max(1.6, radius * 0.04);
      ctx.lineCap = 'round';
      for (let b = 0; b < 4; b += 1) {
        ctx.rotate(Math.PI * 0.5);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -radius * 0.22);
        ctx.stroke();
      }
      ctx.fillStyle = '#e2a84b';
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.045, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    } else if (pureBiome === 'forest') {
      drawPineTree(ctx, cx - radius * 0.11, cy + radius * 0.03, radius * 0.16);
      drawPineTree(ctx, cx + radius * 0.11, cy + radius * 0.05, radius * 0.15);
      drawPineTree(ctx, cx, cy - radius * 0.03, radius * 0.2);
    } else if (pureBiome === 'town') {
      drawCottage(ctx, cx, cy + radius * 0.02, radius * 0.21, true);
    }
  }

  // 黄铜星轨（贯通弧线 + 枕木 + 双轨）
  drawRailCurves(ctx, cx, cy, verts, rotatedEdges, radius);

  // 起点锚点星屿：中央黄铜星盘
  if (isOrigin) {
    ctx.fillStyle = 'rgba(11, 15, 23, 0.78)';
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.24, 0, TWO_PI);
    ctx.fill();
    ctx.strokeStyle = '#e2a84b';
    ctx.lineWidth = Math.max(1.6, radius * 0.042);
    ctx.stroke();

    ctx.fillStyle = '#f8d483';
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const rPt = i % 2 === 0 ? radius * 0.15 : radius * 0.06;
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const px = cx + Math.cos(a) * rPt;
      const py = cy + Math.sin(a) * rPt;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  // 可选：在每条边中点内侧绘制清晰色点与微图标（手牌预览/悬停预览更直观）
  if (showEdgePips) {
    for (let e = 0; e < 6; e += 1) {
      const biome = rotatedEdges[e];
      const st = BIOME_STYLE[biome] || BIOME_STYLE.forest;
      const mid = getEdgeMidpoint(verts, e);
      const px = cx + (mid.x - cx) * 0.82;
      const py = cy + (mid.y - cy) * 0.82;
      ctx.fillStyle = 'rgba(11, 15, 23, 0.78)';
      ctx.beginPath();
      ctx.arc(px, py, radius * 0.105, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = st.bright;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = st.accent;
      ctx.beginPath();
      ctx.arc(px, py, radius * 0.048, 0, TWO_PI);
      ctx.fill();
    }
  }

  // 顶部受光内斜边高光
  const sheen = ctx.createLinearGradient(cx, cy - radius, cx, cy + radius);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, 'rgba(7, 10, 16, 0.18)');
  ctx.fillStyle = sheen;
  traceHexPath(ctx, verts);
  ctx.fill();

  ctx.restore(); // end hex clip

  // 4. 六边形外轮廓线（完美六契地块附带永恒鎏金镶边）
  traceHexPath(ctx, verts);
  if (isPerfect) {
    ctx.strokeStyle = '#f8d483';
    ctx.lineWidth = Math.max(2.2, radius * 0.055);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.42)';
    ctx.lineWidth = Math.max(4.5, radius * 0.11);
    ctx.stroke();
  } else {
    ctx.strokeStyle = isGhost ? 'rgba(248, 212, 131, 0.78)' : 'rgba(11, 15, 23, 0.72)';
    ctx.lineWidth = isGhost ? 2.2 : 1.5;
    ctx.stroke();

    // 细腻内侧高光边
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(verts[4].x, verts[4].y);
    ctx.lineTo(verts[5].x, verts[5].y);
    ctx.lineTo(verts[0].x, verts[0].y);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * 独立预览画布渲染器：用于底部手牌台与后续队列小预览
 */
export function renderTilePreview(canvas, tile, rotation = 0, time = 0, options = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const cssW = options.width || canvas.clientWidth || canvas.width || 88;
  const cssH = options.height || canvas.clientHeight || canvas.height || 88;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssW, cssH);

  if (!tile || !Array.isArray(tile.edges)) {
    ctx.restore();
    return;
  }

  const radius = Math.min(cssW, cssH) * (options.compact ? 0.41 : 0.39);
  const slab = Math.max(4, radius * 0.22);
  const cx = cssW * 0.5;
  const cy = cssH * 0.48 - slab * 0.25;
  const rotated = rotatedEdgesOf(tile.edges, rotation);

  // 柔和背光
  const aura = ctx.createRadialGradient(cx, cy, radius * 0.2, cx, cy, radius * 1.25);
  aura.addColorStop(0, tile.questSpec ? 'rgba(226, 168, 75, 0.24)' : 'rgba(56, 189, 248, 0.14)');
  aura.addColorStop(1, 'rgba(11, 15, 23, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.25, 0, TWO_PI);
  ctx.fill();

  drawHexTile(ctx, {
    cx,
    cy,
    radius,
    yScale: 0.9,
    slabDepth: slab,
    rotatedEdges: rotated,
    seedQ: tile.id || 1,
    seedR: (tile.id || 1) * 3,
    showEdgePips: !options.compact,
    time,
  });

  // 如果该手牌自带浮标任务，在顶部绘一枚发光任务徽章
  if (tile.questSpec) {
    const st = BIOME_STYLE[tile.questSpec.biome] || BIOME_STYLE.forest;
    const bx = cx;
    const by = cy - radius * 0.1;
    const br = Math.max(9, radius * 0.32);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.9)';
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, TWO_PI);
    ctx.fill();
    ctx.strokeStyle = '#f8d483';
    ctx.lineWidth = 2;
    ctx.stroke();
    drawBiomeSymbol(ctx, tile.questSpec.biome, bx, by, br * 0.72);
    if (!options.compact) {
      ctx.fillStyle = st.bright;
      ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(tile.questSpec.target), bx + br * 0.85, by + br * 0.72);
    }
  }

  ctx.restore();
}

export class HexaIsleRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    this.width = 1200;
    this.height = 760;
    this.dpr = 1;
    this.time = 0;
    this.reducedMotion = false;

    // 预生成星尘背景点
    this.stars = [];
    for (let i = 0; i < 64; i += 1) {
      this.stars.push({
        nx: hashFloat(i, 19, 3),
        ny: hashFloat(i, 41, 7),
        r: 0.6 + hashFloat(i, 73, 11) * 1.4,
        phase: hashFloat(i, 97, 13) * TWO_PI,
        tint: i % 5 === 0 ? '#f8d483' : (i % 3 === 0 ? '#7dd3fc' : '#cbd5e1'),
      });
    }

    // 动态视觉特效状态
    this.placeAnims = new Map();
    this.matchBeams = [];
    this.clusterBlooms = [];
    this.juice = new JuiceBox({ maxParticles: 200 });
    this.floatingTexts = [];
    this.ripples = [];
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  resize(width, height, dpr = 1) {
    this.width = Math.max(240, Math.round(width));
    this.height = Math.max(240, Math.round(height));
    this.dpr = Math.min(2, Math.max(1, dpr || 1));
    if (this.canvas) {
      const targetW = Math.round(this.width * this.dpr);
      const targetH = Math.round(this.height * this.dpr);
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
    }
  }

  resetEffects() {
    this.placeAnims.clear();
    this.matchBeams = [];
    this.clusterBlooms = [];
    this.juice.clear();
    this.floatingTexts = [];
    this.ripples = [];
  }

  triggerPlaceEffect(evt) {
    if (!evt) return;
    const pos = axialToWorld(evt.q, evt.r);
    if (!this.reducedMotion) {
      this.placeAnims.set(evt.key, { progress: 0, duration: 0.34 });
    }

    // 扩散涟漪
    this.ripples.push({
      x: pos.x,
      y: pos.y,
      radius: HEX_RADIUS * 0.45,
      maxRadius: HEX_RADIUS * (evt.perfectCount > 0 ? 2.4 : (evt.matchedEdges >= 4 ? 1.9 : 1.45)),
      color: evt.perfectCount > 0 ? '#f8d483' : (evt.matchedEdges >= 3 ? '#e2a84b' : '#38bdf8'),
      age: 0,
      duration: 0.52,
    });

    // 匹配边金色流光与火星粒子
    const verts = getHexVertices(pos.x, pos.y, HEX_RADIUS, ISO_Y_SCALE);
    for (const dir of evt.matchedDirs || []) {
      const va = verts[dir];
      const vb = verts[(dir + 1) % 6];
      this.matchBeams.push({
        x1: va.x,
        y1: va.y,
        x2: vb.x,
        y2: vb.y,
        age: 0,
        duration: 0.72,
        color: evt.matchedEdges >= 4 ? '#fef08a' : '#f8d483',
      });
      if (!this.reducedMotion) {
        const mx = (va.x + vb.x) * 0.5;
        const my = (va.y + vb.y) * 0.5;
        this.juice.burst(mx, my, { count: 4, color: '#fde047', speed: 85, size: 3.2, life: 0.65, gravity: 85, drag: 2.2 });
        this.juice.burst(mx, my, { count: 2, color: '#38bdf8', speed: 75, size: 2.8, life: 0.6, gravity: 85, drag: 2.2 });
      }
    }

    // 漂浮得分文字
    if (evt.totalScore > 0) {
      let label = `+${evt.totalScore}`;
      let accent = '#f8d483';
      if (evt.perfectCount > 0) {
        label = `★ 完美六契 +${evt.totalScore} (+${evt.totalTilesRefill}地块)`;
        accent = '#fde047';
      } else if (evt.chainBonus > 0) {
        label = `✦ ${evt.matchedEdges}边连契 +${evt.totalScore}`;
        accent = '#f8d483';
      }
      this.floatingTexts.push({
        x: pos.x,
        y: pos.y - HEX_RADIUS * 0.92,
        text: label,
        color: accent,
        age: 0,
        duration: evt.perfectCount > 0 ? 1.65 : 1.15,
        scale: evt.perfectCount > 0 ? 1.12 : 1.0,
      });
    }
  }

  triggerQuestCompleteEffect(quest, clusterCoords = []) {
    if (!quest) return;
    const st = BIOME_STYLE[quest.biome] || BIOME_STYLE.forest;
    const originPos = axialToWorld(quest.q, quest.r);

    // 整片连通地貌群落依次泛光绽放
    clusterCoords.forEach((coord, idx) => {
      this.clusterBlooms.push({
        q: coord.q,
        r: coord.r,
        color: st.bright,
        delay: this.reducedMotion ? 0 : Math.min(0.45, idx * 0.045),
        age: 0,
        duration: 0.85,
      });

      if (!this.reducedMotion) {
        const p = axialToWorld(coord.q, coord.r);
        this.juice.burst(p.x, p.y - 6, { count: 4, color: idx % 2 === 0 ? '#fde047' : st.bright, speed: 78, size: 3.2, life: 0.85, gravity: 85, drag: 2 });
      }
    });

    // 中心烟花礼炮
    if (!this.reducedMotion) {
      this.juice.burst(originPos.x, originPos.y - 16, { count: 12, color: '#fde047', speed: 115, size: 3.8, life: 0.95, gravity: 85, drag: 1.8 });
      this.juice.burst(originPos.x, originPos.y - 16, { count: 8, color: st.bright, speed: 100, size: 3.4, life: 0.9, gravity: 85, drag: 1.8 });
    }

    this.floatingTexts.push({
      x: originPos.x,
      y: originPos.y - HEX_RADIUS * 1.38,
      text: `✦ 任务达成 +${quest.rewardScore} · +${quest.rewardTiles}地块!`,
      color: '#fde047',
      age: 0,
      duration: 1.9,
      scale: 1.14,
    });
  }

  step(dt) {
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    this.time += safeDt;

    for (const [key, anim] of this.placeAnims.entries()) {
      anim.progress += safeDt / anim.duration;
      if (anim.progress >= 1) this.placeAnims.delete(key);
    }

    this.matchBeams = this.matchBeams.filter((b) => {
      b.age += safeDt;
      return b.age < b.duration;
    });

    this.ripples = this.ripples.filter((r) => {
      r.age += safeDt;
      return r.age < r.duration;
    });

    this.clusterBlooms = this.clusterBlooms.filter((c) => {
      c.age += safeDt;
      return c.age < c.delay + c.duration;
    });

    this.juice.step(safeDt);

    this.floatingTexts = this.floatingTexts.filter((ft) => {
      ft.age += safeDt;
      ft.y -= 28 * safeDt;
      return ft.age < ft.duration;
    });
  }

  render(snapshot, interaction = {}) {
    if (!this.ctx || !snapshot) return;
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const camera = interaction.camera || { x: 0, y: 0, zoom: 1 };

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. 深空星海轨道底景
    this._drawBackdrop(ctx, w, h, camera);

    // 进入世界坐标系
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // 2. 轨道罗盘刻度环（围绕锚点星屿 0,0）
    this._drawOrbitalGuides(ctx);

    // 3. 开放边缘落点槽位
    this._drawFrontierSlots(ctx, snapshot.frontier || [], interaction);

    // 4. 按 Painter's Order (r 升序、q 升序) 绘制全部 3D 浮空地块
    const sortedTiles = [...(snapshot.tiles || [])].sort((a, b) => (a.r - b.r) || (a.q - b.q));
    for (const tile of sortedTiles) {
      const pos = axialToWorld(tile.q, tile.r);
      const anim = this.placeAnims.get(tile.key);
      let liftY = 0;
      let scale = 1;
      if (anim) {
        const t = Math.min(1, anim.progress);
        const bounce = easeOutBack(t);
        scale = 0.74 + 0.26 * bounce;
        liftY = (1 - t) * -18;
      }

      ctx.save();
      ctx.translate(pos.x, pos.y + liftY);
      if (scale !== 1) ctx.scale(scale, scale);
      drawHexTile(ctx, {
        cx: 0,
        cy: 0,
        radius: HEX_RADIUS,
        yScale: ISO_Y_SCALE,
        slabDepth: SLAB_DEPTH,
        rotatedEdges: tile.rotatedEdges,
        seedQ: tile.q,
        seedR: tile.r,
        isOrigin: tile.isOrigin,
        isPerfect: tile.isPerfect,
        time: this.reducedMotion ? 0 : this.time,
      });
      ctx.restore();
    }

    // 5. 任务达成群落泛光波
    this._drawClusterBlooms(ctx);

    // 6. 落子涟漪与金色匹配边光束
    this._drawRipplesAndBeams(ctx);

    // 7. 一键最佳建议金色双环星标 (H)
    if (interaction.hintMove && snapshot.phase === 'playing') {
      this._drawHintBeacon(ctx, interaction.hintMove);
    }

    // 8. 悬停虚影预览 + 匹配/失配边提示 + 实时得分徽章
    if (
      snapshot.phase === 'playing'
      && snapshot.currentTile
      && interaction.hoverSlot
      && interaction.hoverEval
      && interaction.hoverEval.valid
    ) {
      this._drawHoverGhost(ctx, snapshot.currentTile, interaction.hoverSlot, interaction.hoverEval);
    }

    // 9. 活跃浮标任务悬浮徽章（最顶层不被遮挡）
    this._drawQuestBadges(ctx, snapshot.activeQuests || [], interaction.focusedQuestId);

    // 10. 烟花粒子
    this.juice.render(ctx);

    ctx.restore(); // end world coords

    // 11. 屏幕空间漂浮加分文字（避免世界坐标误钳制与遮挡浮标）
    this._drawFloatingTexts(ctx, camera, snapshot.activeQuests || []);

    ctx.restore(); // end dpr scale
  }

  _drawBackdrop(ctx, w, h, camera) {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#131d31');
    bg.addColorStop(0.55, '#0b0f17');
    bg.addColorStop(1, '#06090f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 极轻暖金星雾光晕跟随岛屿中心
    const originScreen = worldToScreen(0, 0, camera, w, h);
    const mist = ctx.createRadialGradient(
      originScreen.x,
      originScreen.y,
      20,
      originScreen.x,
      originScreen.y,
      Math.max(240, 340 * camera.zoom)
    );
    mist.addColorStop(0, 'rgba(226, 168, 75, 0.09)');
    mist.addColorStop(0.55, 'rgba(56, 189, 248, 0.045)');
    mist.addColorStop(1, 'rgba(11, 15, 23, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, w, h);

    // 微弱深空星辰闪烁
    for (const s of this.stars) {
      const sx = ((s.nx * w - camera.x * 0.06) % w + w) % w;
      const sy = ((s.ny * h - camera.y * 0.06) % h + h) % h;
      const alpha = this.reducedMotion
        ? 0.32
        : 0.18 + 0.28 * (0.5 + 0.5 * Math.sin(this.time * 1.4 + s.phase));
      ctx.fillStyle = s.tint;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, TWO_PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawOrbitalGuides(ctx) {
    ctx.save();
    ctx.scale(1, ISO_Y_SCALE);
    const rings = [
      { r: HEX_RADIUS * 2.2, color: 'rgba(226, 168, 75, 0.08)', dash: [] },
      { r: HEX_RADIUS * 4.4, color: 'rgba(56, 189, 248, 0.075)', dash: [8, 12] },
      { r: HEX_RADIUS * 6.8, color: 'rgba(148, 163, 184, 0.055)', dash: [4, 14] },
    ];
    for (const ring of rings) {
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 1.4;
      ctx.setLineDash(ring.dash);
      ctx.beginPath();
      ctx.arc(0, 0, ring.r, 0, TWO_PI);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawFrontierSlots(ctx, frontier, interaction) {
    const hoverKey = interaction.hoverSlot ? interaction.hoverSlot.key : null;
    const hintKey = interaction.hintMove ? interaction.hintMove.key : null;
    const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 2.6);

    for (const slot of frontier) {
      const pos = axialToWorld(slot.q, slot.r);
      const isHover = slot.key === hoverKey;
      const isHint = slot.key === hintKey;
      const verts = getHexVertices(pos.x, pos.y, HEX_RADIUS * 0.95, ISO_Y_SCALE);

      traceHexPath(ctx, verts);
      if (isHover) {
        ctx.fillStyle = 'rgba(226, 168, 75, 0.14)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 212, 131, 0.72)';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (isHint) {
        ctx.fillStyle = `rgba(226, 168, 75, ${0.12 + pulse * 0.12})`;
        ctx.fill();
        ctx.strokeStyle = '#f8d483';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      } else {
        const dense = slot.neighborCount >= 3;
        ctx.fillStyle = dense
          ? `rgba(56, 189, 248, ${0.065 + pulse * 0.035})`
          : `rgba(148, 163, 184, ${0.03 + pulse * 0.02})`;
        ctx.fill();
        ctx.strokeStyle = dense
          ? `rgba(56, 189, 248, ${0.32 + pulse * 0.18})`
          : `rgba(148, 163, 184, ${0.18 + pulse * 0.1})`;
        ctx.lineWidth = dense ? 1.5 : 1.1;
        ctx.setLineDash(dense ? [] : [5, 5]);
        ctx.stroke();
        ctx.setLineDash([]);

        // 中心微弱星点引导落子
        ctx.fillStyle = dense ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 163, 184, 0.28)';
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, dense ? 2.8 : 2, 0, TWO_PI);
        ctx.fill();
      }
    }
  }

  _drawHoverGhost(ctx, tile, hoverSlot, hoverEval) {
    const pos = axialToWorld(hoverSlot.q, hoverSlot.r);
    const bob = this.reducedMotion ? -5 : -5 + Math.sin(this.time * 4.5) * 1.8;

    // 悬停预览地块本体
    drawHexTile(ctx, {
      cx: pos.x,
      cy: pos.y + bob,
      radius: HEX_RADIUS,
      yScale: ISO_Y_SCALE,
      slabDepth: SLAB_DEPTH * 0.75,
      rotatedEdges: hoverEval.rotatedEdges,
      seedQ: tile.id || 1,
      seedR: (tile.id || 1) * 5,
      isGhost: true,
      showEdgePips: true,
      time: this.reducedMotion ? 0 : this.time,
    });

    // 高亮每条匹配边（金光连契线）与失配边（柔和珊瑚虚线提示）
    const verts = getHexVertices(pos.x, pos.y + bob, HEX_RADIUS, ISO_Y_SCALE);
    ctx.save();
    for (const dir of hoverEval.matchedDirs) {
      const va = verts[dir];
      const vb = verts[(dir + 1) % 6];
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.42)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(va.x, va.y);
      ctx.lineTo(vb.x, vb.y);
      ctx.stroke();

      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(va.x, va.y);
      ctx.lineTo(vb.x, vb.y);
      ctx.stroke();
    }

    for (const dir of hoverEval.mismatchedDirs) {
      const va = verts[dir];
      const vb = verts[(dir + 1) % 6];
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.62)';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(va.x, va.y);
      ctx.lineTo(vb.x, vb.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // 悬停实时加分浮标
    let pillText = hoverEval.totalScore > 0 ? `+${hoverEval.totalScore}` : '0 匹配';
    let pillStroke = 'rgba(148, 163, 184, 0.45)';
    let pillColor = '#cbd5e1';

    if (hoverEval.completedQuests.length > 0) {
      pillText = `✦ 任务达成 +${hoverEval.totalScore} · +${hoverEval.totalTilesRefill}地块`;
      pillStroke = '#fde047';
      pillColor = '#fef08a';
    } else if (hoverEval.perfectCount > 0) {
      pillText = `★ 完美六契 +${hoverEval.totalScore} · +${hoverEval.totalTilesRefill}地块`;
      pillStroke = '#fde047';
      pillColor = '#fef08a';
    } else if (hoverEval.chainBonus > 0) {
      pillText = `✦ ${hoverEval.matchedEdges}边连契 +${hoverEval.totalScore}`;
      pillStroke = '#e2a84b';
      pillColor = '#f8d483';
    } else if (hoverEval.matchedEdges > 0) {
      pillText = `+${hoverEval.totalScore} (${hoverEval.matchedEdges}契)`;
      pillStroke = '#38bdf8';
      pillColor = '#e0f2fe';
    }

    ctx.save();
    ctx.font = '700 12.5px "Inter", "PingFang SC", system-ui, sans-serif';
    const textW = ctx.measureText(pillText).width;
    const pillW = textW + 18;
    const pillH = 24;
    const px = pos.x - pillW * 0.5;
    const py = pos.y + bob - HEX_RADIUS * ISO_Y_SCALE - 28;

    drawRoundedRect(ctx, px, py, pillW, pillH, 12);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.92)';
    ctx.fill();
    ctx.strokeStyle = pillStroke;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = pillColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, pos.x, py + pillH * 0.52);
    ctx.restore();
  }

  _drawHintBeacon(ctx, hint) {
    const pos = axialToWorld(hint.q, hint.r);
    const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 5.2);
    const outerR = HEX_RADIUS * (1.03 + pulse * 0.08);
    const outerVerts = getHexVertices(pos.x, pos.y, outerR, ISO_Y_SCALE);
    const innerVerts = getHexVertices(pos.x, pos.y, HEX_RADIUS * 0.93, ISO_Y_SCALE);

    ctx.save();
    traceHexPath(ctx, outerVerts);
    ctx.strokeStyle = `rgba(253, 224, 71, ${0.45 + pulse * 0.45})`;
    ctx.lineWidth = 3.2;
    ctx.stroke();

    traceHexPath(ctx, innerVerts);
    ctx.strokeStyle = '#f8d483';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 顶部星标指引气泡
    const label = '✦ 最佳落点';
    ctx.font = '700 12px "Inter", "PingFang SC", system-ui, sans-serif';
    const lw = ctx.measureText(label).width + 16;
    const lh = 22;
    const bx = pos.x - lw * 0.5;
    const by = pos.y - HEX_RADIUS * ISO_Y_SCALE - 30 - pulse * 4;
    drawRoundedRect(ctx, bx, by, lw, lh, 11);
    ctx.fillStyle = 'rgba(226, 168, 75, 0.95)';
    ctx.fill();
    ctx.fillStyle = '#0b0f17';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pos.x, by + lh * 0.52);
    ctx.restore();
  }

  _drawQuestBadges(ctx, quests, focusedQuestId = null) {
    for (const quest of quests) {
      const pos = axialToWorld(quest.q, quest.r);
      const st = BIOME_STYLE[quest.biome] || BIOME_STYLE.forest;
      const bob = this.reducedMotion ? 0 : Math.sin(this.time * 2.8 + quest.id * 1.7) * 3.2;
      const isFocused = focusedQuestId === quest.id;
      const isNear = quest.target - quest.current <= 1;
      const ratio = Math.min(1, Math.max(0, quest.current / Math.max(1, quest.target)));

      const bx = pos.x;
      const by = pos.y - HEX_RADIUS * 0.48 + bob;

      ctx.save();

      // 细金定位引线
      ctx.strokeStyle = isNear ? 'rgba(253, 224, 71, 0.85)' : 'rgba(226, 168, 75, 0.6)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y + 2);
      ctx.lineTo(bx, by + 16);
      ctx.stroke();

      ctx.fillStyle = '#f8d483';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y + 2, 3, 0, TWO_PI);
      ctx.fill();

      // 外圈临近脉冲环
      if (isNear || isFocused) {
        const pulseR = this.reducedMotion ? 24 : 24 + Math.sin(this.time * 5.2 + quest.id) * 3;
        ctx.strokeStyle = isFocused ? 'rgba(56, 189, 248, 0.7)' : 'rgba(253, 224, 71, 0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, pulseR, 0, TWO_PI);
        ctx.stroke();
      }

      // 浮标底盘胶囊
      const pillW = 66;
      const pillH = 32;
      drawRoundedRect(ctx, bx - pillW * 0.5, by - pillH * 0.5, pillW, pillH, 16);
      ctx.fillStyle = 'rgba(11, 15, 23, 0.93)';
      ctx.fill();
      ctx.strokeStyle = isNear ? '#fde047' : st.accent;
      ctx.lineWidth = isNear ? 2.2 : 1.7;
      ctx.stroke();

      // 左侧地貌进度圆环
      const ringX = bx - 17;
      const ringY = by;
      const ringR = 11.5;
      ctx.fillStyle = st.badgeBg;
      ctx.beginPath();
      ctx.arc(ringX, ringY, ringR, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(ringX, ringY, ringR, 0, TWO_PI);
      ctx.stroke();

      ctx.strokeStyle = isNear ? '#fde047' : st.bright;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(ringX, ringY, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + ratio * TWO_PI);
      ctx.stroke();

      drawBiomeSymbol(ctx, quest.biome, ringX, ringY, 8.2);

      // 右侧进度数值与地块补给角标
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 12px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${quest.current}/${quest.target}`, bx + 11, by - 4);

      ctx.fillStyle = '#f8d483';
      ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(`+${quest.rewardTiles}块`, bx + 11, by + 8);

      ctx.restore();
    }
  }

  _drawClusterBlooms(ctx) {
    for (const bloom of this.clusterBlooms) {
      const localAge = bloom.age - bloom.delay;
      if (localAge < 0) continue;
      const t = Math.min(1, localAge / bloom.duration);
      const alpha = Math.sin(t * Math.PI) * 0.65;
      const pos = axialToWorld(bloom.q, bloom.r);
      const verts = getHexVertices(pos.x, pos.y, HEX_RADIUS * (1 + t * 0.14), ISO_Y_SCALE);

      ctx.save();
      traceHexPath(ctx, verts);
      ctx.fillStyle = bloom.color;
      ctx.globalAlpha = alpha * 0.42;
      ctx.fill();
      ctx.strokeStyle = '#fde047';
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawRipplesAndBeams(ctx) {
    for (const r of this.ripples) {
      const t = Math.min(1, r.age / r.duration);
      const curR = r.radius + (r.maxRadius - r.radius) * (1 - (1 - t) ** 2);
      const verts = getHexVertices(r.x, r.y, curR, ISO_Y_SCALE);
      ctx.save();
      traceHexPath(ctx, verts);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = (1 - t) * 0.72;
      ctx.lineWidth = 2.6 * (1 - t * 0.5);
      ctx.stroke();
      ctx.restore();
    }

    for (const b of this.matchBeams) {
      const t = Math.min(1, b.age / b.duration);
      const alpha = (1 - t) ** 1.4;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = alpha * 0.45;
      ctx.lineWidth = 10 * (1 - t * 0.4);
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = alpha * 0.9;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawFloatingTexts(ctx, camera = { x: 0, y: 0, zoom: 1 }, activeQuests = []) {
    const placedRects = activeQuests.map((quest) => {
      const qPos = axialToWorld(quest.q, quest.r);
      const qScreen = worldToScreen(qPos.x, qPos.y - HEX_RADIUS * 0.48, camera, this.width, this.height);
      return {
        cx: qScreen.x,
        sy: qScreen.y,
        pw: Math.max(58, 70 * camera.zoom),
        ph: Math.max(28, 34 * camera.zoom),
      };
    });
    for (const ft of this.floatingTexts) {
      const t = Math.min(1, ft.age / ft.duration);
      const alpha = t < 0.15 ? t / 0.15 : (1 - Math.max(0, (t - 0.55) / 0.45));
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.font = `700 ${Math.round(13.5 * ft.scale)}px "Inter", "PingFang SC", system-ui, sans-serif`;
      const tw = ctx.measureText(ft.text).width;
      const pw = Math.min(this.width - 20, tw + 18);
      const ph = 24;
      const pt = worldToScreen(ft.x, ft.y, camera, this.width, this.height);
      const minX = pw * 0.5 + 10;
      const maxX = Math.max(minX, this.width - pw * 0.5 - 10);
      const cx = Math.max(minX, Math.min(maxX, pt.x));
      let sy = Math.max(42, Math.min(this.height - 54, pt.y));

      // Stagger simultaneous popups away from quest buoys and earlier popups;
      // if pushing upward hits the top edge, step downward instead of stacking flat.
      const collides = (candY) => placedRects.some((r) => (
        Math.abs(cx - r.cx) < (pw + r.pw) * 0.5 + 4
        && Math.abs(candY - r.sy) < (ph + (r.ph || ph)) * 0.5 + 4
      ));
      const baseSy = sy;
      let resolved = !collides(sy);
      if (!resolved) {
        for (let step = 1; step <= 6; step += 1) {
          const upY = baseSy - step * (ph + 6);
          if (upY < 42) break;
          if (!collides(upY)) {
            sy = upY;
            resolved = true;
            break;
          }
        }
      }
      if (!resolved) {
        const maxY = Math.max(42, this.height - 54);
        for (let step = 1; step <= 6; step += 1) {
          const downY = baseSy + step * (ph + 6);
          if (downY > maxY) break;
          if (!collides(downY)) {
            sy = downY;
            break;
          }
        }
      }
      placedRects.push({ cx, sy, pw, ph });

      drawRoundedRect(ctx, cx - pw * 0.5, sy - ph * 0.5, pw, ph, 12);
      ctx.fillStyle = 'rgba(11, 15, 23, 0.9)';
      ctx.fill();
      ctx.strokeStyle = ft.color;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = ft.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ft.text, cx, sy + 0.5, pw - 12);
      ctx.restore();
    }
  }
}
