/**
 * 《星绘工坊 · SKETCH PAD》纯矢量对称、样条路径、像素油漆桶与 SVG 导出引擎（Node 安全）
 */

export const PALETTE = [
  '#f6c76b', '#5cc8ff', '#2dd4bf', '#f43f5e',
  '#f8fafc', '#fb923c', '#34d399', '#1e293b',
];

/**
 * Project a point (x, y) around center (cx, cy) into symmetric replicas for 1x, 2x, 4x, or 8x mandala.
 */
export function expandSymmetryPoints(x, y, cx, cy, symmetry = 1) {
  const dx = x - cx;
  const dy = y - cy;
  if (symmetry <= 1) return [{ x, y }];
  if (symmetry === 2) {
    return [
      { x: cx + dx, y: cy + dy },
      { x: cx - dx, y: cy + dy },
    ];
  }
  const out = [];
  const sectors = symmetry === 4 ? 4 : 8;
  for (let i = 0; i < sectors; i += 1) {
    const a = (Math.PI * 2 * i) / sectors;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    out.push({ x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos });
  }
  return out;
}

/**
 * Convert a polyline of points into a smooth quadratic midpoint SVG path string.
 */
export function pointsToSvgPath(points) {
  if (!points || points.length === 0) return '';
  const fmt = (n) => Number(n.toFixed(1));
  if (points.length === 1) {
    const p = points[0];
    return `M ${fmt(p.x)} ${fmt(p.y)} L ${fmt(p.x + 0.1)} ${fmt(p.y)}`;
  }
  let d = `M ${fmt(points[0].x)} ${fmt(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const midX = (points[i].x + points[i + 1].x) * 0.5;
    const midY = (points[i].y + points[i + 1].y) * 0.5;
    d += ` Q ${fmt(points[i].x)} ${fmt(points[i].y)} ${fmt(midX)} ${fmt(midY)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${fmt(last.x)} ${fmt(last.y)}`;
  return d;
}

export function exportVectorSvg(strokes, width, height, bgColor = '#0a0f1c') {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `  <rect width="100%" height="100%" fill="${bgColor}"/>`,
  ];

  for (const s of strokes) {
    if (!s.points?.length) continue;
    const color = s.brush === 'eraser' ? bgColor : s.color;
    const opacity = s.brush === 'marker' ? '0.42' : '1';
    const replicas = expandSymmetryPoints(0, 0, 0, 0, s.symmetry).length;
    const lanes = Array.from({ length: replicas }, () => []);
    for (const pt of s.points) {
      const symPts = expandSymmetryPoints(pt.x, pt.y, cx, cy, s.symmetry);
      symPts.forEach((sp, idx) => lanes[idx].push(sp));
    }
    for (const lane of lanes) {
      const d = pointsToSvgPath(lane);
      if (s.brush === 'neon') {
        parts.push(`  <path d="${d}" fill="none" stroke="${color}" stroke-width="${(s.size * 2.4).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.22"/>`);
      }
      parts.push(`  <path d="${d}" fill="none" stroke="${color}" stroke-width="${s.size}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`);
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export function createPixelGrid(size = 16) {
  return Array.from({ length: size * size }, () => '');
}

/**
 * Iterative 4-connected BFS flood fill on a flat square pixel grid.
 */
export function floodFillGrid(grid, size, startX, startY, fillColor) {
  const next = [...grid];
  if (startX < 0 || startY < 0 || startX >= size || startY >= size) return next;
  const target = next[startY * size + startX];
  if (target === fillColor) return next;

  const stack = [[startX, startY]];
  while (stack.length > 0) {
    const [x, y] = stack.pop();
    const idx = y * size + x;
    if (next[idx] !== target) continue;
    next[idx] = fillColor;
    if (x > 0) stack.push([x - 1, y]);
    if (x < size - 1) stack.push([x + 1, y]);
    if (y > 0) stack.push([x, y - 1]);
    if (y < size - 1) stack.push([x, y + 1]);
  }
  return next;
}

export function exportPixelSvg(grid, size, bgColor = '#0a0f1c', cellPx = 20) {
  const total = size * cellPx;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${total}" height="${total}" shape-rendering="crispEdges">`,
    `  <rect width="100%" height="100%" fill="${bgColor}"/>`,
  ];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const col = grid[y * size + x];
      if (!col) continue;
      parts.push(`  <rect x="${x * cellPx}" y="${y * cellPx}" width="${cellPx}" height="${cellPx}" fill="${col}"/>`);
    }
  }
  parts.push('</svg>');
  return parts.join('\n');
}

export function buildShowcaseMandalaStrokes(width = 800, height = 520) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const r = Math.min(width, height) * 0.36;
  const petal = [];
  for (let i = 0; i <= 18; i += 1) {
    const t = i / 18;
    const a = -0.35 + t * 0.72;
    const rad = r * (0.24 + 0.56 * Math.sin(t * Math.PI));
    petal.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
  }
  const outer = [];
  for (let i = 0; i <= 14; i += 1) {
    const t = i / 14;
    const a = -0.15 + t * 0.62;
    const rad = r * (0.72 + 0.22 * Math.sin(t * Math.PI));
    outer.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
  }
  const core = [];
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    const a = t * 0.78;
    const rad = r * (0.14 + 0.1 * Math.cos(t * Math.PI * 2));
    core.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
  }
  return [
    { brush: 'ink', color: '#f6c76b', size: 3.5, symmetry: 8, points: petal },
    { brush: 'neon', color: '#5cc8ff', size: 3.2, symmetry: 8, points: outer },
    { brush: 'neon', color: '#2dd4bf', size: 2.6, symmetry: 8, points: core },
  ];
}

export function buildShowcasePixelShip(size = 16) {
  const grid = createPixelGrid(size);
  const art = [
    '.......GG.......',
    '......GWWG......',
    '......GWWG......',
    '.....GGCCGG.....',
    '.....GCCCCG.....',
    '....GGCCCCGG....',
    '...GGWGGGGWGG...',
    '..GGWWGGGGWWGG..',
    '.GGWWGCCCCGWWGG.',
    '.GWWGGCCCCGGWWG.',
    '.GG..GGGGGG..GG.',
    '.....GGRRGG.....',
    '....G.RRRR.G....',
    '......O..O......',
    '......O..O......',
    '................',
  ];
  const map = { G: '#f6c76b', W: '#f8fafc', C: '#5cc8ff', R: '#f43f5e', O: '#fb923c' };
  const scale = size >= 32 ? 2 : 1;
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      const col = map[art[y][x]];
      if (!col) continue;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          grid[(y * scale + dy) * size + (x * scale + dx)] = col;
        }
      }
    }
  }
  return grid;
}

/**
 * Snapshot-based stroke history so adding strokes, clearing, and loading demos are all undoable/redoable.
 */
export function createStrokeHistory(limit = 60) {
  let strokes = [];
  let undoStack = [];
  let redoStack = [];

  const commit = (next) => {
    undoStack.push([...strokes]);
    if (undoStack.length > limit) undoStack.shift();
    strokes = [...next];
    redoStack = [];
  };

  return {
    get strokes() { return strokes; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    add(stroke) {
      commit([...strokes, stroke]);
    },
    replace(nextStrokes) {
      commit(nextStrokes);
    },
    clear() {
      if (!strokes.length) return false;
      commit([]);
      return true;
    },
    undo() {
      if (!undoStack.length) return false;
      redoStack.push([...strokes]);
      strokes = undoStack.pop();
      return true;
    },
    redo() {
      if (!redoStack.length) return false;
      undoStack.push([...strokes]);
      strokes = redoStack.pop();
      return true;
    },
  };
}

export function drawVectorStroke(ctx, s, cx, cy, bgColor = '#0a0f1c') {
  if (!s?.points?.length) return;
  const replicas = expandSymmetryPoints(0, 0, 0, 0, s.symmetry).length;
  const lanes = Array.from({ length: replicas }, () => []);
  for (const pt of s.points) {
    const syms = expandSymmetryPoints(pt.x, pt.y, cx, cy, s.symmetry);
    syms.forEach((sp, idx) => lanes[idx].push(sp));
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = s.brush === 'eraser' ? bgColor : s.color;
  ctx.lineWidth = s.size;
  ctx.globalAlpha = s.brush === 'marker' ? 0.42 : 1;
  if (s.brush === 'neon') {
    ctx.shadowColor = s.color;
    ctx.shadowBlur = s.size * 3;
  }

  for (const lane of lanes) {
    ctx.beginPath();
    ctx.moveTo(lane[0].x, lane[0].y);
    if (lane.length === 1) {
      ctx.lineTo(lane[0].x + 0.1, lane[0].y);
    } else {
      for (let i = 1; i < lane.length - 1; i += 1) {
        const mx = (lane[i].x + lane[i + 1].x) * 0.5;
        const my = (lane[i].y + lane[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(lane[i].x, lane[i].y, mx, my);
      }
      const last = lane[lane.length - 1];
      ctx.lineTo(last.x, last.y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Clean vector artwork renderer (background + strokes only — zero symmetry axes, zero trace refImage).
 */
export function renderCleanVectorCanvas(ctx, strokes, width, height, bgColor = '#0a0f1c', dpr = 1) {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);
  const cx = width * 0.5;
  const cy = height * 0.5;
  for (const s of strokes) drawVectorStroke(ctx, s, cx, cy, bgColor);
  ctx.restore();
}

/**
 * Clean pixel artwork renderer (background + colored cells only — zero gridlines).
 */
export function renderCleanPixelCanvas(ctx, grid, size, dim = 480, bgColor = '#0a0f1c') {
  const cell = dim / size;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, dim, dim);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const col = grid[y * size + x];
      if (col) {
        ctx.fillStyle = col;
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }
  }
}
