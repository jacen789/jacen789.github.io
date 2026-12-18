import {
  GRID_SIZE,
  estimateTextSize,
  getElementBounds,
  getResizeHandles,
  getSceneBounds,
} from './scene.js';

export const THEME_TOKENS = Object.freeze({
  dark: Object.freeze({
    bg: '#0c1017',
    gridDot: 'rgba(148, 163, 184, 0.25)',
    gridMajorDot: 'rgba(244, 195, 117, 0.30)',
    selection: '#38bdf8',
    selectionFill: 'rgba(56, 189, 248, 0.08)',
    handleFill: '#0c1017',
    handleStroke: '#f4c375',
    eraserTrail: 'rgba(244, 63, 94, 0.65)',
  }),
  light: Object.freeze({
    bg: '#f7f4ec',
    gridDot: 'rgba(100, 116, 139, 0.26)',
    gridMajorDot: 'rgba(180, 122, 24, 0.32)',
    selection: '#0284c7',
    selectionFill: 'rgba(2, 132, 199, 0.09)',
    handleFill: '#f7f4ec',
    handleStroke: '#0284c7',
    eraserTrail: 'rgba(225, 29, 72, 0.60)',
  }),
});

const LIGHT_COLOR_MAP = Object.freeze({
  '#f6f6f5': '#1c2331',
  '#f4c375': '#b87a16',
  '#38bdf8': '#0284c7',
  '#2dd4bf': '#0f766e',
  '#f43f5e': '#e11d48',
  '#fb923c': '#ea580c',
  '#94a3b8': '#64748b',
});

export function getThemeTokens(theme) {
  return theme === 'light' ? THEME_TOKENS.light : THEME_TOKENS.dark;
}

export function resolveDisplayColor(hex, theme = 'dark') {
  const norm = String(hex || '#f6f6f5').toLowerCase();
  if (theme === 'light') {
    return LIGHT_COLOR_MAP[norm] || norm;
  }
  return norm;
}

export function createRng(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function signedJitter(rng, magnitude) {
  return (rng() * 2 - 1) * magnitude;
}

function fmt(n) {
  return Number(n.toFixed(2));
}

export function opsToSvgPath(ops) {
  const parts = [];
  for (const seg of ops) {
    if (seg.op === 'M') parts.push(`M${fmt(seg.x)} ${fmt(seg.y)}`);
    else if (seg.op === 'L') parts.push(`L${fmt(seg.x)} ${fmt(seg.y)}`);
    else if (seg.op === 'Q') parts.push(`Q${fmt(seg.cx)} ${fmt(seg.cy)} ${fmt(seg.x)} ${fmt(seg.y)}`);
    else if (seg.op === 'C') {
      parts.push(
        `C${fmt(seg.c1x)} ${fmt(seg.c1y)} ${fmt(seg.c2x)} ${fmt(seg.c2y)} ${fmt(seg.x)} ${fmt(seg.y)}`,
      );
    } else if (seg.op === 'Z') parts.push('Z');
  }
  return parts.join(' ');
}

export function traceOpsOnCanvas(ctx, ops) {
  ctx.beginPath();
  for (const seg of ops) {
    if (seg.op === 'M') ctx.moveTo(seg.x, seg.y);
    else if (seg.op === 'L') ctx.lineTo(seg.x, seg.y);
    else if (seg.op === 'Q') ctx.quadraticCurveTo(seg.cx, seg.cy, seg.x, seg.y);
    else if (seg.op === 'C') ctx.bezierCurveTo(seg.c1x, seg.c1y, seg.c2x, seg.c2y, seg.x, seg.y);
    else if (seg.op === 'Z') ctx.closePath();
  }
}

function buildSketchSegmentOps(x1, y1, x2, y2, rng, roughness = 1) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) {
    return [{ op: 'M', x: x1, y: y1 }, { op: 'L', x: x2, y: y2 }];
  }
  const nx = -dy / len;
  const ny = dx / len;
  const maxOffset = Math.min(3.4, len * 0.018) * roughness;
  const endJitter = Math.min(1.6, len * 0.012) * roughness;

  const sx = x1 + signedJitter(rng, endJitter);
  const sy = y1 + signedJitter(rng, endJitter);
  const ex = x2 + signedJitter(rng, endJitter);
  const ey = y2 + signedJitter(rng, endJitter);

  const bow1 = signedJitter(rng, maxOffset);
  const bow2 = signedJitter(rng, maxOffset * 0.85);

  const c1x = sx + dx * 0.34 + nx * bow1;
  const c1y = sy + dy * 0.34 + ny * bow1;
  const c2x = sx + dx * 0.68 + nx * bow2;
  const c2y = sy + dy * 0.68 + ny * bow2;

  return [
    { op: 'M', x: sx, y: sy },
    { op: 'C', c1x, c1y, c2x, c2y, x: ex, y: ey },
  ];
}

function buildCrispRoundedRectOps(x, y, w, h, radius) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (r < 0.5) {
    return [
      { op: 'M', x, y },
      { op: 'L', x: x + w, y },
      { op: 'L', x: x + w, y: y + h },
      { op: 'L', x, y: y + h },
      { op: 'Z' },
    ];
  }
  const k = r * 0.55228475;
  return [
    { op: 'M', x: x + r, y },
    { op: 'L', x: x + w - r, y },
    { op: 'C', c1x: x + w - r + k, c1y: y, c2x: x + w, c2y: y + r - k, x: x + w, y: y + r },
    { op: 'L', x: x + w, y: y + h - r },
    { op: 'C', c1x: x + w, c1y: y + h - r + k, c2x: x + w - r + k, c2y: y + h, x: x + w - r, y: y + h },
    { op: 'L', x: x + r, y: y + h },
    { op: 'C', c1x: x + r - k, c1y: y + h, c2x: x, c2y: y + h - r + k, x, y: y + h - r },
    { op: 'L', x, y: y + r },
    { op: 'C', c1x: x, c1y: y + r - k, c2x: x + r - k, c2y: y, x: x + r, y },
    { op: 'Z' },
  ];
}

function buildSketchRoundedRectPass(x, y, w, h, radius, rng, roughness = 1) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const j = Math.min(2.1, Math.min(w, h) * 0.03) * roughness;
  const bowX = Math.min(2.8, w * 0.015) * roughness;
  const bowY = Math.min(2.8, h * 0.015) * roughness;

  const xL = x + signedJitter(rng, j * 0.6);
  const xR = x + w + signedJitter(rng, j * 0.6);
  const yT = y + signedJitter(rng, j * 0.6);
  const yB = y + h + signedJitter(rng, j * 0.6);

  const ops = [{ op: 'M', x: xL + r, y: yT + signedJitter(rng, j * 0.5) }];
  // Top edge
  ops.push({
    op: 'Q',
    cx: (xL + xR) / 2,
    cy: yT + signedJitter(rng, bowX),
    x: xR - r,
    y: yT + signedJitter(rng, j * 0.5),
  });
  // Top-right corner
  if (r > 0.5) {
    ops.push({ op: 'Q', cx: xR, cy: yT, x: xR + signedJitter(rng, j * 0.5), y: yT + r });
  }
  // Right edge
  ops.push({
    op: 'Q',
    cx: xR + signedJitter(rng, bowY),
    cy: (yT + yB) / 2,
    x: xR + signedJitter(rng, j * 0.5),
    y: yB - r,
  });
  // Bottom-right corner
  if (r > 0.5) {
    ops.push({ op: 'Q', cx: xR, cy: yB, x: xR - r, y: yB + signedJitter(rng, j * 0.5) });
  }
  // Bottom edge
  ops.push({
    op: 'Q',
    cx: (xL + xR) / 2,
    cy: yB + signedJitter(rng, bowX),
    x: xL + r,
    y: yB + signedJitter(rng, j * 0.5),
  });
  // Bottom-left corner
  if (r > 0.5) {
    ops.push({ op: 'Q', cx: xL, cy: yB, x: xL + signedJitter(rng, j * 0.5), y: yB - r });
  }
  // Left edge
  ops.push({
    op: 'Q',
    cx: xL + signedJitter(rng, bowY),
    cy: (yT + yB) / 2,
    x: xL + signedJitter(rng, j * 0.5),
    y: yT + r,
  });
  // Top-left corner
  if (r > 0.5) {
    ops.push({ op: 'Q', cx: xL, cy: yT, x: xL + r + signedJitter(rng, j * 0.5), y: yT + signedJitter(rng, j * 0.5) });
  } else {
    ops.push({ op: 'Z' });
  }
  return ops;
}

function buildCrispEllipseOps(x, y, w, h) {
  const rx = Math.max(0.5, w / 2);
  const ry = Math.max(0.5, h / 2);
  const cx = x + rx;
  const cy = y + ry;
  const kx = rx * 0.55228475;
  const ky = ry * 0.55228475;
  return [
    { op: 'M', x: cx, y: cy - ry },
    { op: 'C', c1x: cx + kx, c1y: cy - ry, c2x: cx + rx, c2y: cy - ky, x: cx + rx, y: cy },
    { op: 'C', c1x: cx + rx, c1y: cy + ky, c2x: cx + kx, c2y: cy + ry, x: cx, y: cy + ry },
    { op: 'C', c1x: cx - kx, c1y: cy + ry, c2x: cx - rx, c2y: cy + ky, x: cx - rx, y: cy },
    { op: 'C', c1x: cx - rx, c1y: cy - ky, c2x: cx - kx, c2y: cy - ry, x: cx, y: cy - ry },
    { op: 'Z' },
  ];
}

function buildSmoothPolylineOps(points, closed = false) {
  if (!points || points.length === 0) return [];
  if (points.length === 1) {
    return [{ op: 'M', x: points[0].x, y: points[0].y }];
  }
  if (points.length === 2) {
    return [
      { op: 'M', x: points[0].x, y: points[0].y },
      { op: 'L', x: points[1].x, y: points[1].y },
    ];
  }

  const ops = [{ op: 'M', x: points[0].x, y: points[0].y }];
  const firstMid = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
  ops.push({ op: 'L', x: firstMid.x, y: firstMid.y });

  for (let i = 1; i < points.length - 1; i += 1) {
    const p = points[i];
    const next = points[i + 1];
    ops.push({
      op: 'Q',
      cx: p.x,
      cy: p.y,
      x: (p.x + next.x) / 2,
      y: (p.y + next.y) / 2,
    });
  }

  const last = points[points.length - 1];
  ops.push({ op: 'L', x: last.x, y: last.y });
  if (closed) ops.push({ op: 'Z' });
  return ops;
}

function buildSketchEllipsePass(x, y, w, h, rng, roughness = 1, overlap = 0.14) {
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, h / 2);
  const cx = x + rx;
  const cy = y + ry;
  const steps = 20;
  const jitterX = Math.min(2.6, rx * 0.045) * roughness;
  const jitterY = Math.min(2.6, ry * 0.045) * roughness;
  const startAngle = rng() * Math.PI * 2;
  const sweep = Math.PI * 2 + overlap;
  const pts = [];

  for (let i = 0; i <= steps; i += 1) {
    const t = startAngle + (i / steps) * sweep;
    pts.push({
      x: cx + Math.cos(t) * (rx + signedJitter(rng, jitterX)),
      y: cy + Math.sin(t) * (ry + signedJitter(rng, jitterY)),
    });
  }
  return buildSmoothPolylineOps(pts, false);
}

function buildCrispDiamondOps(x, y, w, h) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  return [
    { op: 'M', x: cx, y },
    { op: 'L', x: x + w, y: cy },
    { op: 'L', x: cx, y: y + h },
    { op: 'L', x, y: cy },
    { op: 'Z' },
  ];
}

function buildSketchDiamondPass(x, y, w, h, rng, roughness = 1) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const verts = [
    { x: cx, y },
    { x: x + w, y: cy },
    { x: cx, y: y + h },
    { x, y: cy },
  ];
  const ops = [];
  for (let i = 0; i < 4; i += 1) {
    const a = verts[i];
    const b = verts[(i + 1) % 4];
    ops.push(...buildSketchSegmentOps(a.x, a.y, b.x, b.y, rng, roughness));
  }
  return ops;
}

function getArrowheadWings(x1, y1, x2, y2, strokeWidth) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.hypot(x2 - x1, y2 - y1);
  const headLen = Math.min(Math.max(11, strokeWidth * 3.8), Math.max(8, len * 0.45));
  const spread = 0.48;
  return {
    left: {
      x: x2 - headLen * Math.cos(angle - spread),
      y: y2 - headLen * Math.sin(angle - spread),
    },
    right: {
      x: x2 - headLen * Math.cos(angle + spread),
      y: y2 - headLen * Math.sin(angle + spread),
    },
  };
}

export function buildElementRenderPlan(el, styleOverride = null) {
  const mode = styleOverride || el.styleMode || 'sketch';
  const isSketch = mode === 'sketch';
  const rng = createRng(el.seed || 1);
  const strokes = [];
  let fillOps = null;
  let dot = null;

  if (el.type === 'rect') {
    const r = el.radius ?? 12;
    fillOps = buildCrispRoundedRectOps(el.x, el.y, el.w, el.h, r);
    if (isSketch) {
      strokes.push({
        ops: buildSketchRoundedRectPass(el.x, el.y, el.w, el.h, r, rng, 1),
        alpha: 1,
        widthScale: 1,
      });
      strokes.push({
        ops: buildSketchRoundedRectPass(el.x, el.y, el.w, el.h, r, rng, 1.15),
        alpha: 0.62,
        widthScale: 0.82,
      });
    } else {
      strokes.push({ ops: fillOps, alpha: 1, widthScale: 1 });
    }
  } else if (el.type === 'ellipse') {
    fillOps = buildCrispEllipseOps(el.x, el.y, el.w, el.h);
    if (isSketch) {
      strokes.push({
        ops: buildSketchEllipsePass(el.x, el.y, el.w, el.h, rng, 1, 0.16),
        alpha: 1,
        widthScale: 1,
      });
      strokes.push({
        ops: buildSketchEllipsePass(el.x, el.y, el.w, el.h, rng, 1.12, 0.08),
        alpha: 0.6,
        widthScale: 0.82,
      });
    } else {
      strokes.push({ ops: fillOps, alpha: 1, widthScale: 1 });
    }
  } else if (el.type === 'diamond') {
    fillOps = buildCrispDiamondOps(el.x, el.y, el.w, el.h);
    if (isSketch) {
      strokes.push({
        ops: buildSketchDiamondPass(el.x, el.y, el.w, el.h, rng, 1),
        alpha: 1,
        widthScale: 1,
      });
      strokes.push({
        ops: buildSketchDiamondPass(el.x, el.y, el.w, el.h, rng, 1.15),
        alpha: 0.62,
        widthScale: 0.82,
      });
    } else {
      strokes.push({ ops: fillOps, alpha: 1, widthScale: 1 });
    }
  } else if (el.type === 'line') {
    if (isSketch) {
      strokes.push({
        ops: buildSketchSegmentOps(el.x, el.y, el.x2, el.y2, rng, 1),
        alpha: 1,
        widthScale: 1,
      });
      strokes.push({
        ops: buildSketchSegmentOps(el.x, el.y, el.x2, el.y2, rng, 1.1),
        alpha: 0.6,
        widthScale: 0.82,
      });
    } else {
      strokes.push({
        ops: [{ op: 'M', x: el.x, y: el.y }, { op: 'L', x: el.x2, y: el.y2 }],
        alpha: 1,
        widthScale: 1,
      });
    }
  } else if (el.type === 'arrow') {
    const wings = getArrowheadWings(el.x, el.y, el.x2, el.y2, el.strokeWidth || 3.5);
    if (isSketch) {
      const pass1 = [
        ...buildSketchSegmentOps(el.x, el.y, el.x2, el.y2, rng, 1),
        ...buildSketchSegmentOps(wings.left.x, wings.left.y, el.x2, el.y2, rng, 0.7),
        ...buildSketchSegmentOps(wings.right.x, wings.right.y, el.x2, el.y2, rng, 0.7),
      ];
      const pass2 = [
        ...buildSketchSegmentOps(el.x, el.y, el.x2, el.y2, rng, 1.1),
        ...buildSketchSegmentOps(wings.left.x, wings.left.y, el.x2, el.y2, rng, 0.85),
        ...buildSketchSegmentOps(wings.right.x, wings.right.y, el.x2, el.y2, rng, 0.85),
      ];
      strokes.push({ ops: pass1, alpha: 1, widthScale: 1 });
      strokes.push({ ops: pass2, alpha: 0.6, widthScale: 0.82 });
    } else {
      strokes.push({
        ops: [
          { op: 'M', x: el.x, y: el.y },
          { op: 'L', x: el.x2, y: el.y2 },
          { op: 'M', x: wings.left.x, y: wings.left.y },
          { op: 'L', x: el.x2, y: el.y2 },
          { op: 'L', x: wings.right.x, y: wings.right.y },
        ],
        alpha: 1,
        widthScale: 1,
      });
    }
  } else if (el.type === 'pen') {
    const pts = el.points || [];
    if (pts.length === 1) {
      dot = { x: pts[0].x, y: pts[0].y, r: Math.max(1.5, (el.strokeWidth || 3.5) * 0.55) };
    } else if (pts.length >= 2) {
      const mainOps = buildSmoothPolylineOps(pts, false);
      strokes.push({ ops: mainOps, alpha: 1, widthScale: 1 });
      if (isSketch && (el.strokeWidth || 3.5) >= 3) {
        const echoPts = pts.map((pt) => ({
          x: pt.x + signedJitter(rng, 0.65),
          y: pt.y + signedJitter(rng, 0.65),
        }));
        strokes.push({
          ops: buildSmoothPolylineOps(echoPts, false),
          alpha: 0.32,
          widthScale: 0.75,
        });
      }
    }
  }

  return { fillOps, strokes, dot, mode };
}

function getFontSpec(fontSize, mode) {
  const size = Math.max(12, Number(fontSize) || 20);
  if (mode === 'sketch') {
    return {
      size,
      weight: 500,
      family: '"Hiragino Maru Gothic ProN", "PingFang SC", "Noto Sans SC", "Segoe UI", system-ui, sans-serif',
    };
  }
  return {
    size,
    weight: 600,
    family: 'Inter, "PingFang SC", "Noto Sans SC", system-ui, -apple-system, sans-serif',
  };
}

export function drawElementOnCanvas(ctx, el, { theme = 'dark', styleOverride = null } = {}) {
  const color = resolveDisplayColor(el.stroke, theme);
  const baseOpacity = Number.isFinite(el.opacity) ? el.opacity : 1;

  ctx.save();
  ctx.globalAlpha = baseOpacity;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (el.type === 'text') {
    const mode = styleOverride || el.styleMode || 'sketch';
    const font = getFontSpec(el.fontSize, mode);
    const measured = estimateTextSize(el.text, font.size);
    ctx.font = `${font.weight} ${font.size}px ${font.family}`;
    ctx.fillStyle = color;
    ctx.textBaseline = 'top';
    ctx.textAlign = el.align || 'left';
    for (let i = 0; i < measured.lines.length; i += 1) {
      ctx.fillText(measured.lines[i], el.x, el.y + i * measured.lineHeight);
    }
    ctx.restore();
    return;
  }

  const plan = buildElementRenderPlan(el, styleOverride);
  const dashArr = el.dash === 'dashed'
    ? [Math.max(8, el.strokeWidth * 3), Math.max(6, el.strokeWidth * 2.2)]
    : [];

  if (plan.fillOps && el.fillMode && el.fillMode !== 'none') {
    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = baseOpacity * (el.fillMode === 'solid' ? 0.88 : (theme === 'light' ? 0.14 : 0.17));
    traceOpsOnCanvas(ctx, plan.fillOps);
    ctx.fill();
    ctx.restore();
  }

  if (plan.dot) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(plan.dot.x, plan.dot.y, plan.dot.r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const pass of plan.strokes) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = (el.strokeWidth || 3.5) * pass.widthScale;
    ctx.globalAlpha = baseOpacity * pass.alpha;
    ctx.setLineDash(dashArr);
    traceOpsOnCanvas(ctx, pass.ops);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

export function renderDotGrid(ctx, camera, viewportW, viewportH, theme = 'dark', gridSize = GRID_SIZE) {
  const tokens = getThemeTokens(theme);
  let step = gridSize;
  while (step * camera.zoom < 12) {
    step *= 2;
  }
  const worldLeft = -camera.x / camera.zoom;
  const worldTop = -camera.y / camera.zoom;
  const worldRight = (viewportW - camera.x) / camera.zoom;
  const worldBottom = (viewportH - camera.y) / camera.zoom;

  const startX = Math.floor(worldLeft / step) * step;
  const startY = Math.floor(worldTop / step) * step;
  const majorStep = step * 5;

  ctx.save();
  for (let wx = startX; wx <= worldRight + step; wx += step) {
    const sx = wx * camera.zoom + camera.x;
    const isMajorX = Math.abs(Math.round(wx / step) % 5) === 0;
    for (let wy = startY; wy <= worldBottom + step; wy += step) {
      const sy = wy * camera.zoom + camera.y;
      const isMajor = isMajorX && Math.abs(Math.round(wy / step) % 5) === 0;
      const r = isMajor ? Math.min(2.2, Math.max(1.3, camera.zoom * 1.4)) : Math.min(1.5, Math.max(0.95, camera.zoom * 0.95));
      ctx.fillStyle = isMajor ? tokens.gridMajorDot : tokens.gridDot;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Subtle origin crosshair tick at (0, 0) when visible
  if (0 >= worldLeft - majorStep && 0 <= worldRight + majorStep && 0 >= worldTop - majorStep && 0 <= worldBottom + majorStep) {
    const ox = camera.x;
    const oy = camera.y;
    ctx.strokeStyle = tokens.gridMajorDot;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox - 8, oy);
    ctx.lineTo(ox + 8, oy);
    ctx.moveTo(ox, oy - 8);
    ctx.lineTo(ox, oy + 8);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderSelectionOverlay(ctx, scene, { marquee = null, eraserTrail = null } = {}) {
  const tokens = getThemeTokens(scene.theme);
  const { zoom } = scene.camera;
  const selected = scene.getSelectedElements();

  ctx.save();
  ctx.translate(scene.camera.x, scene.camera.y);
  ctx.scale(zoom, zoom);

  if (selected.length === 1) {
    const el = selected[0];
    if (el.type === 'line' || el.type === 'arrow') {
      ctx.strokeStyle = tokens.selection;
      ctx.lineWidth = 1.2 / zoom;
      ctx.setLineDash([5 / zoom, 4 / zoom]);
      ctx.beginPath();
      ctx.moveTo(el.x, el.y);
      ctx.lineTo(el.x2, el.y2);
      ctx.stroke();
      ctx.setLineDash([]);

      const hr = 5.5 / zoom;
      for (const pt of [{ x: el.x, y: el.y }, { x: el.x2, y: el.y2 }]) {
        ctx.fillStyle = tokens.handleFill;
        ctx.strokeStyle = tokens.handleStroke;
        ctx.lineWidth = 2 / zoom;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, hr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      const b = getElementBounds(el);
      const pad = 6 / zoom;
      const padded = {
        minX: b.minX - pad,
        minY: b.minY - pad,
        maxX: b.maxX + pad,
        maxY: b.maxY + pad,
      };
      ctx.strokeStyle = tokens.selection;
      ctx.lineWidth = 1.5 / zoom;
      ctx.strokeRect(padded.minX, padded.minY, padded.maxX - padded.minX, padded.maxY - padded.minY);

      const handles = getResizeHandles(padded);
      const size = 8 / zoom;
      const half = size / 2;
      for (const h of handles) {
        ctx.fillStyle = tokens.handleFill;
        ctx.strokeStyle = tokens.handleStroke;
        ctx.lineWidth = 1.8 / zoom;
        ctx.beginPath();
        ctx.roundRect
          ? ctx.roundRect(h.x - half, h.y - half, size, size, 2 / zoom)
          : ctx.rect(h.x - half, h.y - half, size, size);
        ctx.fill();
        ctx.stroke();
      }
    }
  } else if (selected.length > 1) {
    const pad = 5 / zoom;
    ctx.strokeStyle = tokens.selection;
    ctx.lineWidth = 1.2 / zoom;
    ctx.setLineDash([4 / zoom, 4 / zoom]);
    for (const el of selected) {
      const b = getElementBounds(el);
      ctx.strokeRect(b.minX - pad, b.minY - pad, b.w + pad * 2, b.h + pad * 2);
    }
    const groupBounds = getSceneBounds(selected);
    if (groupBounds) {
      ctx.setLineDash([]);
      ctx.lineWidth = 1.5 / zoom;
      ctx.strokeRect(
        groupBounds.minX - pad,
        groupBounds.minY - pad,
        groupBounds.w + pad * 2,
        groupBounds.h + pad * 2,
      );
    }
  }

  if (marquee) {
    const x = Math.min(marquee.x1, marquee.x2);
    const y = Math.min(marquee.y1, marquee.y2);
    const w = Math.abs(marquee.x2 - marquee.x1);
    const h = Math.abs(marquee.y2 - marquee.y1);
    ctx.fillStyle = tokens.selectionFill;
    ctx.strokeStyle = tokens.selection;
    ctx.lineWidth = 1.3 / zoom;
    ctx.setLineDash([5 / zoom, 4 / zoom]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
  }

  if (eraserTrail && eraserTrail.length >= 2) {
    ctx.strokeStyle = tokens.eraserTrail;
    ctx.lineWidth = 10 / zoom;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(eraserTrail[0].x, eraserTrail[0].y);
    for (let i = 1; i < eraserTrail.length; i += 1) {
      ctx.lineTo(eraserTrail[i].x, eraserTrail[i].y);
    }
    ctx.stroke();
  }

  ctx.restore();
}

export function renderScene(
  ctx,
  scene,
  {
    width,
    height,
    dpr = 1,
    draftElement = null,
    editingTextId = null,
    marquee = null,
    eraserTrail = null,
    showGrid = scene.showGrid,
    transparent = false,
  },
) {
  const tokens = getThemeTokens(scene.theme);
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (transparent) {
    ctx.clearRect(0, 0, width, height);
  } else {
    ctx.fillStyle = tokens.bg;
    ctx.fillRect(0, 0, width, height);
  }

  if (showGrid) {
    renderDotGrid(ctx, scene.camera, width, height, scene.theme, scene.gridSize);
  }

  ctx.save();
  ctx.translate(scene.camera.x, scene.camera.y);
  ctx.scale(scene.camera.zoom, scene.camera.zoom);

  for (const el of scene.elements) {
    if (editingTextId && el.id === editingTextId) continue;
    drawElementOnCanvas(ctx, el, { theme: scene.theme });
  }

  if (draftElement) {
    drawElementOnCanvas(ctx, draftElement, { theme: scene.theme });
  }
  ctx.restore();

  renderSelectionOverlay(ctx, scene, { marquee, eraserTrail });
  ctx.restore();
}

export function renderExportCanvas(elements, { theme = 'dark', background = true, padding = 40, scale = 2 } = {}) {
  if (typeof document === 'undefined') {
    throw new Error('renderExportCanvas requires a browser DOM environment');
  }
  const bounds = getSceneBounds(elements) || { minX: 0, minY: 0, w: 800, h: 520 };
  const exportW = Math.max(160, Math.ceil(bounds.w + padding * 2));
  const exportH = Math.max(120, Math.ceil(bounds.h + padding * 2));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(exportW * scale);
  canvas.height = Math.round(exportH * scale);
  const ctx = canvas.getContext('2d');
  const tokens = getThemeTokens(theme);

  ctx.save();
  ctx.scale(scale, scale);
  if (background) {
    ctx.fillStyle = tokens.bg;
    ctx.fillRect(0, 0, exportW, exportH);
  }
  ctx.translate(padding - bounds.minX, padding - bounds.minY);
  for (const el of elements) {
    drawElementOnCanvas(ctx, el, { theme });
  }
  ctx.restore();
  return canvas;
}

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportSceneToSvg(
  elements,
  {
    theme = 'dark',
    background = true,
    padding = 40,
    styleOverride = null,
    title = '白板画室 · INK BOARD',
  } = {},
) {
  const list = Array.isArray(elements) ? elements : [];
  const bounds = getSceneBounds(list) || { minX: 0, minY: 0, w: 800, h: 520 };
  const vx = fmt(bounds.minX - padding);
  const vy = fmt(bounds.minY - padding);
  const vw = fmt(Math.max(160, bounds.w + padding * 2));
  const vh = fmt(Math.max(120, bounds.h + padding * 2));
  const tokens = getThemeTokens(theme);

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}" role="img" aria-label="${escapeXml(title)}">`,
    `  <title>${escapeXml(title)}</title>`,
  ];

  if (background) {
    lines.push(`  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${tokens.bg}"/>`);
  }

  for (const el of list) {
    const color = resolveDisplayColor(el.stroke, theme);
    const baseOpacity = Number.isFinite(el.opacity) ? el.opacity : 1;
    const opacityAttr = baseOpacity < 1 ? ` opacity="${fmt(baseOpacity)}"` : '';

    if (el.type === 'text') {
      const mode = styleOverride || el.styleMode || 'sketch';
      const font = getFontSpec(el.fontSize, mode);
      const measured = estimateTextSize(el.text, font.size);
      const anchor = el.align === 'center' ? 'middle' : (el.align === 'right' ? 'end' : 'start');
      const familyAttr = escapeXml(font.family);
      lines.push(
        `  <text x="${fmt(el.x)}" y="${fmt(el.y + font.size * 0.88)}" fill="${color}" font-size="${font.size}" font-weight="${font.weight}" font-family="${familyAttr}" text-anchor="${anchor}"${opacityAttr}>`,
      );
      for (let i = 0; i < measured.lines.length; i += 1) {
        const dyAttr = i === 0 ? '' : ` dy="${fmt(measured.lineHeight)}"`;
        lines.push(`    <tspan x="${fmt(el.x)}"${dyAttr}>${escapeXml(measured.lines[i] || ' ')}</tspan>`);
      }
      lines.push('  </text>');
      continue;
    }

    const plan = buildElementRenderPlan(el, styleOverride);
    const dashAttr = el.dash === 'dashed'
      ? ` stroke-dasharray="${fmt(Math.max(8, el.strokeWidth * 3))} ${fmt(Math.max(6, el.strokeWidth * 2.2))}"`
      : '';

    lines.push(`  <g data-id="${escapeXml(el.id)}" data-type="${escapeXml(el.type)}"${opacityAttr}>`);
    if (plan.fillOps && el.fillMode && el.fillMode !== 'none') {
      const fillAlpha = el.fillMode === 'solid' ? 0.88 : (theme === 'light' ? 0.14 : 0.17);
      lines.push(`    <path d="${opsToSvgPath(plan.fillOps)}" fill="${color}" fill-opacity="${fillAlpha}" stroke="none"/>`);
    }
    if (plan.dot) {
      lines.push(`    <circle cx="${fmt(plan.dot.x)}" cy="${fmt(plan.dot.y)}" r="${fmt(plan.dot.r)}" fill="${color}"/>`);
    }
    for (const pass of plan.strokes) {
      const sw = fmt((el.strokeWidth || 3.5) * pass.widthScale);
      const strokeOpacityAttr = pass.alpha < 1 ? ` stroke-opacity="${fmt(pass.alpha)}"` : '';
      lines.push(
        `    <path d="${opsToSvgPath(pass.ops)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}${strokeOpacityAttr}/>`,
      );
    }
    lines.push('  </g>');
  }

  lines.push('</svg>');
  return lines.join('\n');
}
