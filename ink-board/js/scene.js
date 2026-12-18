export const SCENE_FORMAT = 'ink-board';
export const SCENE_VERSION = 1;
export const MAX_HISTORY = 50;
export const GRID_SIZE = 24;
export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 4.0;

export const PALETTE = Object.freeze([
  { hex: '#f6f6f5', name: '象牙白 / 墨黑' },
  { hex: '#f4c375', name: '黄铜金' },
  { hex: '#38bdf8', name: '冰川蓝' },
  { hex: '#2dd4bf', name: '碧玉青' },
  { hex: '#f43f5e', name: '珊瑚红' },
  { hex: '#fb923c', name: '琥珀橙' },
  { hex: '#94a3b8', name: '钛金属灰' },
]);

export const STROKE_WIDTHS = Object.freeze([2, 3.5, 6]);
export const FILL_MODES = Object.freeze(['none', 'translucent', 'solid']);
export const DASH_STYLES = Object.freeze(['solid', 'dashed']);
export const STYLE_MODES = Object.freeze(['sketch', 'crisp']);
export const SHAPE_TYPES = Object.freeze(['rect', 'ellipse', 'diamond', 'arrow', 'line', 'pen', 'text']);

const VALID_TYPE_SET = new Set(SHAPE_TYPES);
const VALID_FILL_SET = new Set(FILL_MODES);
const VALID_DASH_SET = new Set(DASH_STYLES);
const VALID_STYLE_SET = new Set(STYLE_MODES);

let idCounter = 1;

function nextId() {
  idCounter += 1;
  return `el_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

export function hashSeed(input) {
  const str = String(input ?? 'ink');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 2147483646) + 1;
}

export function snapValue(value, gridSize = GRID_SIZE) {
  if (!Number.isFinite(value) || !gridSize) return value;
  return Math.round(value / gridSize) * gridSize;
}

export function normalizeRect(x, y, w, h) {
  const nx = w < 0 ? x + w : x;
  const ny = h < 0 ? y + h : y;
  return {
    x: nx,
    y: ny,
    w: Math.abs(w),
    h: Math.abs(h),
  };
}

export function estimateTextSize(text, fontSize = 20) {
  const safeSize = Math.max(10, Number(fontSize) || 20);
  const raw = String(text ?? '');
  const lines = raw.length ? raw.split(/\r?\n/) : [''];
  let maxUnits = 1;
  for (const line of lines) {
    let units = 0;
    for (const ch of line) {
      const code = ch.codePointAt(0) || 0;
      if (code > 0x2e7f) {
        units += 1.02;
      } else if (ch === ' ' || ch === 'i' || ch === 'l' || ch === 'I' || ch === '.' || ch === ',') {
        units += 0.36;
      } else if (ch >= 'A' && ch <= 'Z') {
        units += 0.68;
      } else {
        units += 0.58;
      }
    }
    if (units > maxUnits) maxUnits = units;
  }
  const lineHeight = safeSize * 1.38;
  return {
    lines,
    lineHeight,
    w: Math.max(safeSize * 1.2, Math.ceil(maxUnits * safeSize + 10)),
    h: Math.max(Math.ceil(lineHeight), Math.ceil(lines.length * lineHeight)),
  };
}

export function cloneElement(el) {
  if (!el || typeof el !== 'object') return null;
  const copy = { ...el };
  if (Array.isArray(el.points)) {
    copy.points = el.points.map((pt) => ({ x: pt.x, y: pt.y }));
  }
  return copy;
}

export function cloneElements(elements) {
  return Array.isArray(elements) ? elements.map(cloneElement).filter(Boolean) : [];
}

export function sanitizeElement(spec, fallbackStyleMode = 'sketch') {
  if (!spec || typeof spec !== 'object') {
    throw new Error('Element specification must be an object');
  }
  const type = VALID_TYPE_SET.has(spec.type) ? spec.type : 'rect';
  const id = typeof spec.id === 'string' && spec.id.trim() ? spec.id.trim() : nextId();
  const seed = Number.isInteger(spec.seed) && spec.seed > 0 ? spec.seed : hashSeed(`${id}_${type}`);
  const stroke = typeof spec.stroke === 'string' && /^#[0-9a-f]{3,8}$/i.test(spec.stroke)
    ? spec.stroke.toLowerCase()
    : '#f6f6f5';
  const strokeWidth = Number.isFinite(Number(spec.strokeWidth))
    ? Math.max(1, Math.min(24, Number(spec.strokeWidth)))
    : 3.5;
  const fillMode = VALID_FILL_SET.has(spec.fillMode) ? spec.fillMode : 'none';
  const dash = VALID_DASH_SET.has(spec.dash) ? spec.dash : 'solid';
  const styleMode = VALID_STYLE_SET.has(spec.styleMode)
    ? spec.styleMode
    : (VALID_STYLE_SET.has(fallbackStyleMode) ? fallbackStyleMode : 'sketch');
  const opacity = Number.isFinite(Number(spec.opacity))
    ? Math.max(0.05, Math.min(1, Number(spec.opacity)))
    : 1;

  const base = {
    id,
    type,
    seed,
    stroke,
    strokeWidth,
    fillMode,
    dash,
    styleMode,
    opacity,
  };

  if (type === 'rect' || type === 'ellipse' || type === 'diamond') {
    const norm = normalizeRect(
      Number(spec.x) || 0,
      Number(spec.y) || 0,
      Number(spec.w) || 0,
      Number(spec.h) || 0,
    );
    const out = { ...base, x: norm.x, y: norm.y, w: norm.w, h: norm.h };
    if (type === 'rect') {
      out.radius = Number.isFinite(Number(spec.radius)) ? Math.max(0, Number(spec.radius)) : 12;
    }
    return out;
  }

  if (type === 'arrow' || type === 'line') {
    return {
      ...base,
      fillMode: 'none',
      x: Number(spec.x) || 0,
      y: Number(spec.y) || 0,
      x2: Number.isFinite(Number(spec.x2)) ? Number(spec.x2) : (Number(spec.x) || 0) + 120,
      y2: Number.isFinite(Number(spec.y2)) ? Number(spec.y2) : (Number(spec.y) || 0),
    };
  }

  if (type === 'pen') {
    const rawPts = Array.isArray(spec.points) ? spec.points : [];
    const points = rawPts
      .filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
      .map((p) => ({ x: Number(p.x), y: Number(p.y) }));
    if (points.length === 0) {
      const px = Number(spec.x) || 0;
      const py = Number(spec.y) || 0;
      points.push({ x: px, y: py });
    }
    return {
      ...base,
      fillMode: 'none',
      points,
    };
  }

  // text
  const fontSize = Number.isFinite(Number(spec.fontSize))
    ? Math.max(12, Math.min(96, Number(spec.fontSize)))
    : 20;
  const text = String(spec.text ?? '');
  const measured = estimateTextSize(text, fontSize);
  const w = Number.isFinite(Number(spec.w)) && Number(spec.w) > 0 ? Number(spec.w) : measured.w;
  const h = Number.isFinite(Number(spec.h)) && Number(spec.h) > 0 ? Number(spec.h) : measured.h;
  const align = spec.align === 'center' || spec.align === 'right' ? spec.align : 'left';
  return {
    ...base,
    fillMode: 'none',
    x: Number(spec.x) || 0,
    y: Number(spec.y) || 0,
    text,
    fontSize,
    align,
    w,
    h,
  };
}

export function getElementBounds(el) {
  if (!el) return { x: 0, y: 0, w: 0, h: 0, minX: 0, minY: 0, maxX: 0, maxY: 0 };

  if (el.type === 'rect' || el.type === 'ellipse' || el.type === 'diamond') {
    const norm = normalizeRect(el.x, el.y, el.w, el.h);
    return {
      x: norm.x,
      y: norm.y,
      w: norm.w,
      h: norm.h,
      minX: norm.x,
      minY: norm.y,
      maxX: norm.x + norm.w,
      maxY: norm.y + norm.h,
    };
  }

  if (el.type === 'arrow' || el.type === 'line') {
    const minX = Math.min(el.x, el.x2);
    const minY = Math.min(el.y, el.y2);
    const maxX = Math.max(el.x, el.x2);
    const maxY = Math.max(el.y, el.y2);
    return {
      x: minX,
      y: minY,
      w: maxX - minX,
      h: maxY - minY,
      minX,
      minY,
      maxX,
      maxY,
    };
  }

  if (el.type === 'pen') {
    const pts = el.points && el.points.length ? el.points : [{ x: 0, y: 0 }];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    return {
      x: minX,
      y: minY,
      w: maxX - minX,
      h: maxY - minY,
      minX,
      minY,
      maxX,
      maxY,
    };
  }

  if (el.type === 'text') {
    const measured = estimateTextSize(el.text, el.fontSize);
    const w = Math.max(measured.w, Number(el.w) || 0);
    const h = Math.max(measured.h, Number(el.h) || 0);
    let x = el.x;
    if (el.align === 'center') x = el.x - w / 2;
    else if (el.align === 'right') x = el.x - w;
    return {
      x,
      y: el.y,
      w,
      h,
      minX: x,
      minY: el.y,
      maxX: x + w,
      maxY: el.y + h,
    };
  }

  return { x: 0, y: 0, w: 0, h: 0, minX: 0, minY: 0, maxX: 0, maxY: 0 };
}

export function getSceneBounds(elements) {
  if (!Array.isArray(elements) || elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = getElementBounds(el);
    const strokePad = (el.strokeWidth || 2) * 0.6 + (el.type === 'arrow' ? 12 : 2);
    if (b.minX - strokePad < minX) minX = b.minX - strokePad;
    if (b.minY - strokePad < minY) minY = b.minY - strokePad;
    if (b.maxX + strokePad > maxX) maxX = b.maxX + strokePad;
    if (b.maxY + strokePad > maxY) maxY = b.maxY + strokePad;
  }
  if (!Number.isFinite(minX)) return null;
  return {
    x: minX,
    y: minY,
    w: Math.max(1, maxX - minX),
    h: Math.max(1, maxY - minY),
    minX,
    minY,
    maxX,
    maxY,
  };
}

export function getResizeHandles(bounds) {
  if (!bounds) return [];
  const { minX, minY, maxX, maxY } = bounds;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return [
    { id: 'nw', x: minX, y: minY },
    { id: 'n', x: cx, y: minY },
    { id: 'ne', x: maxX, y: minY },
    { id: 'e', x: maxX, y: cy },
    { id: 'se', x: maxX, y: maxY },
    { id: 's', x: cx, y: maxY },
    { id: 'sw', x: minX, y: maxY },
    { id: 'w', x: minX, y: cy },
  ];
}

export function pointToSegmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function hitTestElement(el, wx, wy, { tolerance = 8, allowInterior = true } = {}) {
  if (!el) return false;
  const pad = Math.max(tolerance, (el.strokeWidth || 2) * 0.6 + 5);

  if (el.type === 'rect') {
    const b = getElementBounds(el);
    const inOuter = wx >= b.minX - pad && wx <= b.maxX + pad && wy >= b.minY - pad && wy <= b.maxY + pad;
    if (!inOuter) return false;
    if (allowInterior || el.fillMode !== 'none') return true;
    const inInner = wx >= b.minX + pad && wx <= b.maxX - pad && wy >= b.minY + pad && wy <= b.maxY - pad;
    return !inInner;
  }

  if (el.type === 'ellipse') {
    const b = getElementBounds(el);
    const rx = Math.max(1, b.w / 2);
    const ry = Math.max(1, b.h / 2);
    const cx = b.minX + rx;
    const cy = b.minY + ry;
    const dx = wx - cx;
    const dy = wy - cy;
    const outerVal = (dx * dx) / ((rx + pad) * (rx + pad)) + (dy * dy) / ((ry + pad) * (ry + pad));
    if (outerVal > 1) return false;
    if (allowInterior || el.fillMode !== 'none') return true;
    const irx = Math.max(0.5, rx - pad);
    const iry = Math.max(0.5, ry - pad);
    if (rx <= pad || ry <= pad) return true;
    const innerVal = (dx * dx) / (irx * irx) + (dy * dy) / (iry * iry);
    return innerVal >= 1;
  }

  if (el.type === 'diamond') {
    const b = getElementBounds(el);
    const rx = Math.max(1, b.w / 2);
    const ry = Math.max(1, b.h / 2);
    const cx = b.minX + rx;
    const cy = b.minY + ry;
    const verts = [
      { x: cx, y: b.minY },
      { x: b.maxX, y: cy },
      { x: cx, y: b.maxY },
      { x: b.minX, y: cy },
    ];
    for (let i = 0; i < 4; i += 1) {
      const a = verts[i];
      const next = verts[(i + 1) % 4];
      if (pointToSegmentDistance(wx, wy, a.x, a.y, next.x, next.y) <= pad) {
        return true;
      }
    }
    if (allowInterior || el.fillMode !== 'none') {
      const normDist = Math.abs(wx - cx) / rx + Math.abs(wy - cy) / ry;
      return normDist <= 1;
    }
    return false;
  }

  if (el.type === 'line' || el.type === 'arrow') {
    return pointToSegmentDistance(wx, wy, el.x, el.y, el.x2, el.y2) <= pad;
  }

  if (el.type === 'pen') {
    const pts = el.points || [];
    if (pts.length === 0) return false;
    if (pts.length === 1) {
      return Math.hypot(wx - pts[0].x, wy - pts[0].y) <= pad;
    }
    for (let i = 0; i < pts.length - 1; i += 1) {
      if (pointToSegmentDistance(wx, wy, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= pad) {
        return true;
      }
    }
    return false;
  }

  if (el.type === 'text') {
    const b = getElementBounds(el);
    return wx >= b.minX - pad && wx <= b.maxX + pad && wy >= b.minY - pad && wy <= b.maxY + pad;
  }

  return false;
}

function rectsIntersect(a, b) {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function createStarterTemplate() {
  const raw = [
    // Title
    {
      id: 'tpl_title',
      type: 'text',
      x: 440,
      y: 20,
      text: '离线矢量草图架构 · INK BOARD',
      fontSize: 24,
      align: 'center',
      stroke: '#f4c375',
      strokeWidth: 2,
      styleMode: 'sketch',
      seed: 101,
    },
    // Subtle header underline
    {
      id: 'tpl_rule',
      type: 'line',
      x: 245,
      y: 62,
      x2: 635,
      y2: 62,
      stroke: '#94a3b8',
      strokeWidth: 2,
      dash: 'dashed',
      styleMode: 'sketch',
      seed: 102,
    },
    // Step 1: Input box
    {
      id: 'tpl_input_box',
      type: 'rect',
      x: 40,
      y: 170,
      w: 190,
      h: 92,
      radius: 14,
      stroke: '#38bdf8',
      strokeWidth: 3.5,
      fillMode: 'translucent',
      styleMode: 'sketch',
      seed: 201,
    },
    {
      id: 'tpl_input_text',
      type: 'text',
      x: 135,
      y: 194,
      text: '灵感速写输入\n触控 / 鼠键 / 滚轮',
      fontSize: 16,
      align: 'center',
      stroke: '#f6f6f5',
      strokeWidth: 2,
      styleMode: 'sketch',
      seed: 202,
    },
    // Arrow: Input -> Decision
    {
      id: 'tpl_arr_1',
      type: 'arrow',
      x: 236,
      y: 216,
      x2: 320,
      y2: 216,
      stroke: '#f6f6f5',
      strokeWidth: 3.5,
      styleMode: 'sketch',
      seed: 203,
    },
    // Step 2: Diamond decision
    {
      id: 'tpl_decision',
      type: 'diamond',
      x: 326,
      y: 146,
      w: 184,
      h: 140,
      stroke: '#f4c375',
      strokeWidth: 3.5,
      fillMode: 'translucent',
      styleMode: 'sketch',
      seed: 301,
    },
    {
      id: 'tpl_decision_text',
      type: 'text',
      x: 418,
      y: 194,
      text: '风格引擎\n手绘 / 矢量?',
      fontSize: 16,
      align: 'center',
      stroke: '#f4c375',
      strokeWidth: 2,
      styleMode: 'sketch',
      seed: 302,
    },
    // Arrow: Decision -> Sketch Branch
    {
      id: 'tpl_arr_top',
      type: 'arrow',
      x: 500,
      y: 184,
      x2: 586,
      y2: 138,
      stroke: '#2dd4bf',
      strokeWidth: 3.5,
      styleMode: 'sketch',
      seed: 401,
    },
    // Branch A: Sketch Engine
    {
      id: 'tpl_sketch_box',
      type: 'rect',
      x: 594,
      y: 94,
      w: 198,
      h: 84,
      radius: 14,
      stroke: '#2dd4bf',
      strokeWidth: 3.5,
      fillMode: 'translucent',
      styleMode: 'sketch',
      seed: 402,
    },
    {
      id: 'tpl_sketch_text',
      type: 'text',
      x: 693,
      y: 115,
      text: '手绘质感渲染\n双笔触随机扰动',
      fontSize: 15,
      align: 'center',
      stroke: '#f6f6f5',
      strokeWidth: 2,
      styleMode: 'sketch',
      seed: 403,
    },
    // Arrow: Decision -> Crisp Branch
    {
      id: 'tpl_arr_bot',
      type: 'arrow',
      x: 500,
      y: 248,
      x2: 586,
      y2: 294,
      stroke: '#fb923c',
      strokeWidth: 3.5,
      styleMode: 'sketch',
      seed: 501,
    },
    // Branch B: Vector Mode
    {
      id: 'tpl_vector_box',
      type: 'rect',
      x: 594,
      y: 254,
      w: 198,
      h: 84,
      radius: 14,
      stroke: '#fb923c',
      strokeWidth: 3.5,
      fillMode: 'translucent',
      styleMode: 'crisp',
      seed: 502,
    },
    {
      id: 'tpl_vector_text',
      type: 'text',
      x: 693,
      y: 275,
      text: '精密矢量模式\n吸附网格锐利对齐',
      fontSize: 15,
      align: 'center',
      stroke: '#f6f6f5',
      strokeWidth: 2,
      styleMode: 'crisp',
      seed: 503,
    },
    // Converging arrows to Local Export Ellipse
    {
      id: 'tpl_arr_out_1',
      type: 'arrow',
      x: 798,
      y: 148,
      x2: 866,
      y2: 190,
      stroke: '#94a3b8',
      strokeWidth: 2,
      dash: 'dashed',
      styleMode: 'sketch',
      seed: 601,
    },
    {
      id: 'tpl_arr_out_2',
      type: 'arrow',
      x: 798,
      y: 284,
      x2: 866,
      y2: 242,
      stroke: '#94a3b8',
      strokeWidth: 2,
      dash: 'dashed',
      styleMode: 'sketch',
      seed: 602,
    },
    // Final Ellipse node
    {
      id: 'tpl_export_node',
      type: 'ellipse',
      x: 872,
      y: 162,
      w: 176,
      h: 108,
      stroke: '#f43f5e',
      strokeWidth: 3.5,
      fillMode: 'translucent',
      styleMode: 'sketch',
      seed: 701,
    },
    {
      id: 'tpl_export_text',
      type: 'text',
      x: 960,
      y: 194,
      text: '纯本地离线导出\nPNG / SVG / JSON',
      fontSize: 15,
      align: 'center',
      stroke: '#f6f6f5',
      strokeWidth: 2,
      styleMode: 'sketch',
      seed: 702,
    },
    // Decorative organic pen flourish under workflow
    {
      id: 'tpl_pen_swoop',
      type: 'pen',
      points: [
        { x: 90, y: 368 },
        { x: 155, y: 392 },
        { x: 245, y: 382 },
        { x: 345, y: 398 },
        { x: 465, y: 386 },
        { x: 585, y: 400 },
        { x: 720, y: 388 },
        { x: 860, y: 396 },
        { x: 965, y: 374 },
      ],
      stroke: '#38bdf8',
      strokeWidth: 2,
      dash: 'solid',
      styleMode: 'sketch',
      seed: 801,
    },
    {
      id: 'tpl_footer_note',
      type: 'text',
      x: 530,
      y: 416,
      text: '提示：双击文字编辑 · 空格拖拽平移 · 滚轮向指针缩放 · Ctrl+Z 支持 50 步撤销',
      fontSize: 14,
      align: 'center',
      stroke: '#94a3b8',
      strokeWidth: 2,
      styleMode: 'sketch',
      seed: 802,
    },
  ];
  return raw.map((spec) => sanitizeElement(spec, spec.styleMode || 'sketch'));
}

export class InkScene {
  constructor(options = {}) {
    this.maxHistory = Number.isInteger(options.maxHistory) && options.maxHistory >= 1
      ? options.maxHistory
      : MAX_HISTORY;
    this.theme = options.theme === 'light' ? 'light' : 'dark';
    this.styleMode = VALID_STYLE_SET.has(options.styleMode) ? options.styleMode : 'sketch';
    this.snapToGrid = Boolean(options.snapToGrid);
    this.showGrid = options.showGrid !== false;
    this.gridSize = Number(options.gridSize) || GRID_SIZE;
    this.camera = {
      x: Number(options.camera?.x) || 0,
      y: Number(options.camera?.y) || 0,
      zoom: Number(options.camera?.zoom) || 1,
    };
    this.elements = Array.isArray(options.elements)
      ? options.elements.map((el) => sanitizeElement(el, this.styleMode))
      : [];
    this.selectedIds = new Set();
    this.history = [cloneElements(this.elements)];
    this.historyIndex = 0;
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.camera.x) / this.camera.zoom,
      y: (sy - this.camera.y) / this.camera.zoom,
    };
  }

  worldToScreen(wx, wy) {
    return {
      x: wx * this.camera.zoom + this.camera.x,
      y: wy * this.camera.zoom + this.camera.y,
    };
  }

  panBy(dsx, dsy) {
    this.camera.x += dsx;
    this.camera.y += dsy;
  }

  zoomAt(screenX, screenY, nextZoom) {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoom) || 1));
    const wx = (screenX - this.camera.x) / this.camera.zoom;
    const wy = (screenY - this.camera.y) / this.camera.zoom;
    this.camera.zoom = clamped;
    this.camera.x = screenX - wx * clamped;
    this.camera.y = screenY - wy * clamped;
    return clamped;
  }

  fitToViewport(viewW, viewH, padding = 88) {
    const w = Math.max(100, Number(viewW) || 800);
    const h = Math.max(100, Number(viewH) || 600);
    const pad = typeof padding === 'number'
      ? { top: padding, right: padding, bottom: padding, left: padding }
      : {
          top: Number(padding?.top) || 64,
          right: Number(padding?.right) || 64,
          bottom: Number(padding?.bottom) || 64,
          left: Number(padding?.left) || 64,
        };
    const bounds = getSceneBounds(this.elements);
    const availW = Math.max(80, w - pad.left - pad.right);
    const availH = Math.max(80, h - pad.top - pad.bottom);
    const centerX = pad.left + availW / 2;
    const centerY = pad.top + availH / 2;
    if (!bounds) {
      this.camera = { x: centerX, y: centerY, zoom: 1 };
      return this.camera;
    }
    const zoom = Math.max(MIN_ZOOM, Math.min(1.6, Math.min(availW / bounds.w, availH / bounds.h)));
    const cx = bounds.minX + bounds.w / 2;
    const cy = bounds.minY + bounds.h / 2;
    this.camera = {
      zoom,
      x: centerX - cx * zoom,
      y: centerY - cy * zoom,
    };
    return this.camera;
  }

  pushHistory() {
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }
    this.history.push(cloneElements(this.elements));
    const maxSnapshots = this.maxHistory + 1;
    if (this.history.length > maxSnapshots) {
      this.history.splice(0, this.history.length - maxSnapshots);
    }
    this.historyIndex = this.history.length - 1;
  }

  canUndo() {
    return this.historyIndex > 0;
  }

  canRedo() {
    return this.historyIndex < this.history.length - 1;
  }

  undo() {
    if (!this.canUndo()) return false;
    this.historyIndex -= 1;
    this.elements = cloneElements(this.history[this.historyIndex]);
    this._pruneSelection();
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.historyIndex += 1;
    this.elements = cloneElements(this.history[this.historyIndex]);
    this._pruneSelection();
    return true;
  }

  _pruneSelection() {
    const ids = new Set(this.elements.map((el) => el.id));
    for (const sid of [...this.selectedIds]) {
      if (!ids.has(sid)) this.selectedIds.delete(sid);
    }
  }

  createElement(spec) {
    return sanitizeElement(spec, this.styleMode);
  }

  addElement(spec, { recordHistory = true, select = false } = {}) {
    const el = this.createElement(spec);
    this.elements.push(el);
    if (select) {
      this.selectedIds = new Set([el.id]);
    }
    if (recordHistory) {
      this.pushHistory();
    }
    return el;
  }

  getElement(id) {
    return this.elements.find((el) => el.id === id) || null;
  }

  updateElement(id, patch, { recordHistory = true } = {}) {
    const idx = this.elements.findIndex((el) => el.id === id);
    if (idx === -1) return null;
    const prev = this.elements[idx];
    const merged = { ...prev, ...patch, id: prev.id, type: prev.type };
    if (prev.type === 'text' && (patch.text !== undefined || patch.fontSize !== undefined)) {
      const m = estimateTextSize(merged.text, merged.fontSize);
      merged.w = m.w;
      merged.h = m.h;
    }
    const next = sanitizeElement(merged, this.styleMode);
    this.elements[idx] = next;
    if (recordHistory) {
      this.pushHistory();
    }
    return next;
  }

  updateElements(ids, patch, { recordHistory = true } = {}) {
    const targetSet = new Set(ids);
    let changed = false;
    for (let i = 0; i < this.elements.length; i += 1) {
      const prev = this.elements[i];
      if (!targetSet.has(prev.id)) continue;
      const merged = { ...prev, ...patch, id: prev.id, type: prev.type };
      if (prev.type === 'text' && (patch.text !== undefined || patch.fontSize !== undefined)) {
        const m = estimateTextSize(merged.text, merged.fontSize);
        merged.w = m.w;
        merged.h = m.h;
      }
      this.elements[i] = sanitizeElement(merged, this.styleMode);
      changed = true;
    }
    if (changed && recordHistory) {
      this.pushHistory();
    }
    return changed;
  }

  removeElements(ids, { recordHistory = true } = {}) {
    const removeSet = new Set(ids);
    if (removeSet.size === 0) return 0;
    const before = this.elements.length;
    this.elements = this.elements.filter((el) => !removeSet.has(el.id));
    const removed = before - this.elements.length;
    for (const id of removeSet) {
      this.selectedIds.delete(id);
    }
    if (removed > 0 && recordHistory) {
      this.pushHistory();
    }
    return removed;
  }

  deleteElement(id, opts) {
    return this.removeElements([id], opts) > 0;
  }

  deleteSelected(opts) {
    return this.removeElements([...this.selectedIds], opts);
  }

  moveElements(ids, dx, dy, { recordHistory = true, snap = false, origMap = null } = {}) {
    const targetSet = new Set(ids);
    if (targetSet.size === 0) return false;
    let effectiveDx = dx;
    let effectiveDy = dy;

    if (snap && origMap && origMap.size > 0) {
      const firstId = [...targetSet].find((id) => origMap.has(id));
      if (firstId) {
        const origEl = origMap.get(firstId);
        const origBounds = getElementBounds(origEl);
        const snappedX = snapValue(origBounds.minX + dx, this.gridSize);
        const snappedY = snapValue(origBounds.minY + dy, this.gridSize);
        effectiveDx = snappedX - origBounds.minX;
        effectiveDy = snappedY - origBounds.minY;
      }
    }

    let moved = false;
    for (let i = 0; i < this.elements.length; i += 1) {
      const el = this.elements[i];
      if (!targetSet.has(el.id)) continue;
      const base = origMap?.get(el.id) || el;
      const next = cloneElement(base);
      if (next.type === 'rect' || next.type === 'ellipse' || next.type === 'diamond' || next.type === 'text') {
        next.x = base.x + effectiveDx;
        next.y = base.y + effectiveDy;
      } else if (next.type === 'arrow' || next.type === 'line') {
        next.x = base.x + effectiveDx;
        next.y = base.y + effectiveDy;
        next.x2 = base.x2 + effectiveDx;
        next.y2 = base.y2 + effectiveDy;
      } else if (next.type === 'pen') {
        next.points = base.points.map((pt) => ({
          x: pt.x + effectiveDx,
          y: pt.y + effectiveDy,
        }));
      }
      this.elements[i] = next;
      moved = true;
    }

    if (moved && recordHistory) {
      this.pushHistory();
    }
    return moved;
  }

  resizeElement(
    id,
    handle,
    dx,
    dy,
    { recordHistory = true, origElement = null, minSize = 12, preserveAspect = false, snap = false } = {},
  ) {
    const idx = this.elements.findIndex((el) => el.id === id);
    if (idx === -1) return null;
    const base = origElement ? cloneElement(origElement) : cloneElement(this.elements[idx]);
    const next = cloneElement(base);

    if ((next.type === 'line' || next.type === 'arrow') && (handle === 'start' || handle === 'end')) {
      if (handle === 'start') {
        next.x = snap ? snapValue(base.x + dx, this.gridSize) : base.x + dx;
        next.y = snap ? snapValue(base.y + dy, this.gridSize) : base.y + dy;
      } else {
        next.x2 = snap ? snapValue(base.x2 + dx, this.gridSize) : base.x2 + dx;
        next.y2 = snap ? snapValue(base.y2 + dy, this.gridSize) : base.y2 + dy;
      }
      this.elements[idx] = next;
      if (recordHistory) this.pushHistory();
      return next;
    }

    const origBounds = getElementBounds(base);
    let { minX, minY, maxX, maxY } = origBounds;

    const movesWest = handle.includes('w');
    const movesEast = handle.includes('e');
    const movesNorth = handle.includes('n');
    const movesSouth = handle.includes('s');

    if (movesWest) minX = snap ? snapValue(minX + dx, this.gridSize) : minX + dx;
    if (movesEast) maxX = snap ? snapValue(maxX + dx, this.gridSize) : maxX + dx;
    if (movesNorth) minY = snap ? snapValue(minY + dy, this.gridSize) : minY + dy;
    if (movesSouth) maxY = snap ? snapValue(maxY + dy, this.gridSize) : maxY + dy;

    if (maxX - minX < minSize) {
      if (movesWest && !movesEast) minX = maxX - minSize;
      else maxX = minX + minSize;
    }
    if (maxY - minY < minSize) {
      if (movesNorth && !movesSouth) minY = maxY - minSize;
      else maxY = minY + minSize;
    }

    if (preserveAspect && origBounds.w > 0 && origBounds.h > 0 && (movesWest || movesEast) && (movesNorth || movesSouth)) {
      const ratio = origBounds.w / origBounds.h;
      const newW = maxX - minX;
      const newH = maxY - minY;
      if (newW / newH > ratio) {
        const adjW = newH * ratio;
        if (movesWest) minX = maxX - adjW;
        else maxX = minX + adjW;
      } else {
        const adjH = newW / ratio;
        if (movesNorth) minY = maxY - adjH;
        else maxY = minY + adjH;
      }
    }

    const newW = Math.max(minSize, maxX - minX);
    const newH = Math.max(minSize, maxY - minY);

    if (next.type === 'rect' || next.type === 'ellipse' || next.type === 'diamond') {
      next.x = minX;
      next.y = minY;
      next.w = newW;
      next.h = newH;
    } else if (next.type === 'line' || next.type === 'arrow') {
      const oldW = origBounds.w || 1;
      const oldH = origBounds.h || 1;
      const rx1 = origBounds.w > 1e-4 ? (base.x - origBounds.minX) / oldW : 0;
      const ry1 = origBounds.h > 1e-4 ? (base.y - origBounds.minY) / oldH : 0;
      const rx2 = origBounds.w > 1e-4 ? (base.x2 - origBounds.minX) / oldW : 1;
      const ry2 = origBounds.h > 1e-4 ? (base.y2 - origBounds.minY) / oldH : 1;
      next.x = minX + rx1 * newW;
      next.y = minY + ry1 * newH;
      next.x2 = minX + rx2 * newW;
      next.y2 = minY + ry2 * newH;
    } else if (next.type === 'pen') {
      const oldW = origBounds.w || 1;
      const oldH = origBounds.h || 1;
      next.points = base.points.map((pt) => ({
        x: origBounds.w > 1e-4 ? minX + ((pt.x - origBounds.minX) / oldW) * newW : minX + newW / 2,
        y: origBounds.h > 1e-4 ? minY + ((pt.y - origBounds.minY) / oldH) * newH : minY + newH / 2,
      }));
    } else if (next.type === 'text') {
      const scaleH = origBounds.h > 1 ? newH / origBounds.h : 1;
      const scaleW = origBounds.w > 1 ? newW / origBounds.w : 1;
      const scale = (movesNorth || movesSouth) && !(movesEast || movesWest) ? scaleH
        : (movesEast || movesWest) && !(movesNorth || movesSouth) ? scaleW
        : (scaleW + scaleH) / 2;
      next.fontSize = Math.max(12, Math.min(96, Math.round(base.fontSize * scale)));
      const measured = estimateTextSize(next.text, next.fontSize);
      next.w = measured.w;
      next.h = measured.h;
      next.y = minY;
      if (next.align === 'center') next.x = minX + next.w / 2;
      else if (next.align === 'right') next.x = minX + next.w;
      else next.x = minX;
    }

    this.elements[idx] = next;
    if (recordHistory) {
      this.pushHistory();
    }
    return next;
  }

  duplicateElements(ids, { offset = 24, recordHistory = true } = {}) {
    const idSet = new Set(ids);
    const originals = this.elements.filter((el) => idSet.has(el.id));
    if (originals.length === 0) return [];

    const created = [];
    for (const orig of originals) {
      const copy = cloneElement(orig);
      copy.id = nextId();
      copy.seed = hashSeed(`${copy.id}_${copy.seed}`);
      if (copy.type === 'rect' || copy.type === 'ellipse' || copy.type === 'diamond' || copy.type === 'text') {
        copy.x += offset;
        copy.y += offset;
      } else if (copy.type === 'arrow' || copy.type === 'line') {
        copy.x += offset;
        copy.y += offset;
        copy.x2 += offset;
        copy.y2 += offset;
      } else if (copy.type === 'pen') {
        copy.points = copy.points.map((pt) => ({ x: pt.x + offset, y: pt.y + offset }));
      }
      this.elements.push(copy);
      created.push(copy);
    }

    this.selectedIds = new Set(created.map((el) => el.id));
    if (recordHistory) {
      this.pushHistory();
    }
    return created;
  }

  duplicateSelected(opts) {
    return this.duplicateElements([...this.selectedIds], opts);
  }

  bringToFront(ids, { recordHistory = true } = {}) {
    const targetSet = new Set(ids);
    if (targetSet.size === 0) return false;
    const rest = [];
    const moved = [];
    for (const el of this.elements) {
      if (targetSet.has(el.id)) moved.push(el);
      else rest.push(el);
    }
    if (moved.length === 0) return false;
    const nextOrder = [...rest, ...moved];
    const changed = nextOrder.some((el, i) => el.id !== this.elements[i].id);
    if (!changed) return false;
    this.elements = nextOrder;
    if (recordHistory) this.pushHistory();
    return true;
  }

  sendToBack(ids, { recordHistory = true } = {}) {
    const targetSet = new Set(ids);
    if (targetSet.size === 0) return false;
    const rest = [];
    const moved = [];
    for (const el of this.elements) {
      if (targetSet.has(el.id)) moved.push(el);
      else rest.push(el);
    }
    if (moved.length === 0) return false;
    const nextOrder = [...moved, ...rest];
    const changed = nextOrder.some((el, i) => el.id !== this.elements[i].id);
    if (!changed) return false;
    this.elements = nextOrder;
    if (recordHistory) this.pushHistory();
    return true;
  }

  bringForward(ids, { recordHistory = true } = {}) {
    const targetSet = new Set(ids);
    let changed = false;
    for (let i = this.elements.length - 2; i >= 0; i -= 1) {
      if (targetSet.has(this.elements[i].id) && !targetSet.has(this.elements[i + 1].id)) {
        const tmp = this.elements[i];
        this.elements[i] = this.elements[i + 1];
        this.elements[i + 1] = tmp;
        changed = true;
      }
    }
    if (changed && recordHistory) this.pushHistory();
    return changed;
  }

  sendBackward(ids, { recordHistory = true } = {}) {
    const targetSet = new Set(ids);
    let changed = false;
    for (let i = 1; i < this.elements.length; i += 1) {
      if (targetSet.has(this.elements[i].id) && !targetSet.has(this.elements[i - 1].id)) {
        const tmp = this.elements[i];
        this.elements[i] = this.elements[i - 1];
        this.elements[i - 1] = tmp;
        changed = true;
      }
    }
    if (changed && recordHistory) this.pushHistory();
    return changed;
  }

  clear({ recordHistory = true } = {}) {
    if (this.elements.length === 0) return false;
    this.elements = [];
    this.selectedIds.clear();
    if (recordHistory) {
      this.pushHistory();
    }
    return true;
  }

  loadStarterTemplate({ recordHistory = true } = {}) {
    this.elements = createStarterTemplate();
    this.selectedIds.clear();
    if (recordHistory) {
      this.pushHistory();
    }
    return this.elements;
  }

  select(ids) {
    const valid = new Set(this.elements.map((el) => el.id));
    this.selectedIds = new Set([...ids].filter((id) => valid.has(id)));
  }

  toggleSelect(id) {
    if (!this.getElement(id)) return;
    if (this.selectedIds.has(id)) this.selectedIds.delete(id);
    else this.selectedIds.add(id);
  }

  clearSelection() {
    this.selectedIds.clear();
  }

  selectAll() {
    this.selectedIds = new Set(this.elements.map((el) => el.id));
  }

  getSelectedElements() {
    return this.elements.filter((el) => this.selectedIds.has(el.id));
  }

  hitTest(wx, wy, tolerance = 8) {
    // Pass 1: precise border/stroke hit (or filled interior / text / line / pen)
    for (let i = this.elements.length - 1; i >= 0; i -= 1) {
      const el = this.elements[i];
      if (hitTestElement(el, wx, wy, { tolerance, allowInterior: false })) {
        return el;
      }
    }
    // Pass 2: interior fallback for unfilled closed shapes so clicking inside selects them
    for (let i = this.elements.length - 1; i >= 0; i -= 1) {
      const el = this.elements[i];
      if (el.type === 'rect' || el.type === 'ellipse' || el.type === 'diamond') {
        if (hitTestElement(el, wx, wy, { tolerance, allowInterior: true })) {
          return el;
        }
      }
    }
    return null;
  }

  hitTestRect(rx, ry, rw, rh) {
    const norm = normalizeRect(rx, ry, rw, rh);
    const query = {
      minX: norm.x,
      minY: norm.y,
      maxX: norm.x + norm.w,
      maxY: norm.y + norm.h,
    };
    return this.elements.filter((el) => rectsIntersect(getElementBounds(el), query));
  }

  hitTestHandle(wx, wy, zoom = this.camera.zoom, radiusPx = 10) {
    const selected = this.getSelectedElements();
    if (selected.length !== 1) return null;
    const el = selected[0];
    const worldRadius = radiusPx / Math.max(0.2, zoom);

    if (el.type === 'line' || el.type === 'arrow') {
      if (Math.hypot(wx - el.x, wy - el.y) <= worldRadius) {
        return { handle: 'start', element: el };
      }
      if (Math.hypot(wx - el.x2, wy - el.y2) <= worldRadius) {
        return { handle: 'end', element: el };
      }
      return null;
    }

    const bounds = getElementBounds(el);
    const pad = 6 / Math.max(0.2, zoom);
    const padded = {
      minX: bounds.minX - pad,
      minY: bounds.minY - pad,
      maxX: bounds.maxX + pad,
      maxY: bounds.maxY + pad,
    };
    const handles = getResizeHandles(padded);
    for (const h of handles) {
      if (Math.hypot(wx - h.x, wy - h.y) <= worldRadius) {
        return { handle: h.id, element: el };
      }
    }
    return null;
  }

  setTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
    return this.theme;
  }

  setStyleMode(mode, { applyToAllIfNoneSelected = false, recordHistory = true } = {}) {
    if (!VALID_STYLE_SET.has(mode)) return this.styleMode;
    this.styleMode = mode;
    if (this.selectedIds.size > 0) {
      this.updateElements([...this.selectedIds], { styleMode: mode }, { recordHistory });
    } else if (applyToAllIfNoneSelected && this.elements.length > 0) {
      this.updateElements(this.elements.map((e) => e.id), { styleMode: mode }, { recordHistory });
    }
    return this.styleMode;
  }

  serialize() {
    return {
      format: SCENE_FORMAT,
      version: SCENE_VERSION,
      theme: this.theme,
      styleMode: this.styleMode,
      snapToGrid: this.snapToGrid,
      showGrid: this.showGrid,
      elements: cloneElements(this.elements),
    };
  }

  toJSON() {
    return JSON.stringify(this.serialize(), null, 2);
  }

  deserialize(input, { recordHistory = true } = {}) {
    const data = typeof input === 'string' ? JSON.parse(input) : input;
    if (!data || typeof data !== 'object') {
      throw new Error('Invalid Ink Board project file');
    }
    if (data.format && data.format !== SCENE_FORMAT) {
      throw new Error(`Unsupported file format: ${data.format}`);
    }
    if (!Array.isArray(data.elements)) {
      throw new Error('Project file is missing elements array');
    }

    if (data.theme === 'dark' || data.theme === 'light') {
      this.theme = data.theme;
    }
    if (VALID_STYLE_SET.has(data.styleMode)) {
      this.styleMode = data.styleMode;
    }
    if (typeof data.snapToGrid === 'boolean') {
      this.snapToGrid = data.snapToGrid;
    }
    if (typeof data.showGrid === 'boolean') {
      this.showGrid = data.showGrid;
    }

    this.elements = data.elements.map((el) => sanitizeElement(el, this.styleMode));
    this.selectedIds.clear();
    if (recordHistory) {
      this.pushHistory();
    } else {
      this.history = [cloneElements(this.elements)];
      this.historyIndex = 0;
    }
    return this.elements;
  }
}
