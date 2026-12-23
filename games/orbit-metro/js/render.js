import { fillRoundedRect, roundedRect, strokeRoundedRect } from '../../../shared/canvas-path.js';
/**
 * 《星河调度 · STAR TRANSIT》纯 Canvas 2D 渲染器
 * 渲染层与游戏模拟解耦 —— 仅接收只读 state 快照与 uiState，负责全部视觉绘制与坐标变换。
 */

import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  LINE_PALETTE,
  computeOctilinearPoints,
  measurePolyline,
  samplePolyline,
  distance,
} from './maps.js';

import { drawStarChart, magpie } from './galaxy.js';

const COLOR_STATION_FILL = '#141a38';
const COLOR_STATION_STROKE = '#f1f5f9';
const COLOR_HUB_GOLD = '#e2a84b';
const COLOR_HUB_BRIGHT = '#f8d483';
const COLOR_PASSENGER = '#e2e8f0';
const COLOR_PASSENGER_WARN = '#fda4af';
const COLOR_DANGER = '#f43f5e';
const COLOR_WARN = '#f59e0b';

/**
 * 计算逻辑世界坐标 (1200×750) 到 Canvas CSS 像素的居中自适应视口变换
 */
export function computeViewport(cssWidth, cssHeight) {
  const safeW = Math.max(1, cssWidth);
  const safeH = Math.max(1, cssHeight);
  const padX = safeW < 520 ? 10 : 20;
  const padY = safeW < 520 ? 10 : 16;
  const availW = Math.max(1, safeW - padX * 2);
  const availH = Math.max(1, safeH - padY * 2);

  const scale = Math.min(availW / WORLD_WIDTH, availH / WORLD_HEIGHT);
  const offsetX = (safeW - WORLD_WIDTH * scale) * 0.5;
  const offsetY = (safeH - WORLD_HEIGHT * scale) * 0.5;

  return { scale, offsetX, offsetY, cssWidth: safeW, cssHeight: safeH };
}

/**
 * Frame the occupied section of the river. A handful of stations should
 * be usable on a phone before the network expands across the full map.
 */
export function networkViewport(cssWidth, cssHeight, stations) {
  if (!stations.length) return computeViewport(cssWidth, cssHeight);
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { x, y } of stations) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const width = right - left;
  const height = bottom - top;
  const padding = Math.min(48, cssWidth / 5, cssHeight / 5);
  const scale = Math.min(2.25, (cssWidth - 2 * padding) / Math.max(1, width),
    (cssHeight - 2 * padding) / Math.max(1, height),
    cssWidth / (width + 145), cssHeight / (height + 144));
  return {
    cssWidth, cssHeight, scale,
    offsetX: (cssWidth - (left + right) * scale) / 2,
    offsetY: (cssHeight - (top + bottom) * scale) / 2,
  };
}

export function screenToWorld(screenX, screenY, viewport) {
  return {
    x: (screenX - viewport.offsetX) / viewport.scale,
    y: (screenY - viewport.offsetY) / viewport.scale,
  };
}

export function worldToScreen(worldX, worldY, viewport) {
  return {
    x: worldX * viewport.scale + viewport.offsetX,
    y: worldY * viewport.scale + viewport.offsetY,
  };
}

// ============================================================================
// 折线平行偏移与圆角八向绘制工具
// ============================================================================

function pairKey(aId, bId) {
  return aId < bId ? `${aId}:${bId}` : `${bId}:${aId}`;
}

function offsetPolyline(points, offset) {
  if (!offset || Math.abs(offset) < 0.05 || points.length < 2) {
    return points;
  }

  // 每条子线段的单位左法向量
  const normals = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const len = Math.hypot(dx, dy) || 1;
    normals.push({ x: -dy / len, y: dx / len });
  }

  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    if (i === 0) {
      out.push({
        x: points[0].x + normals[0].x * offset,
        y: points[0].y + normals[0].y * offset,
      });
    } else if (i === points.length - 1) {
      const n = normals[normals.length - 1];
      out.push({
        x: points[i].x + n.x * offset,
        y: points[i].y + n.y * offset,
      });
    } else {
      const n1 = normals[i - 1];
      const n2 = normals[i];
      let bx = n1.x + n2.x;
      let by = n1.y + n2.y;
      const bLen = Math.hypot(bx, by);
      if (bLen < 0.05) {
        out.push({
          x: points[i].x + n1.x * offset,
          y: points[i].y + n1.y * offset,
        });
      } else {
        bx /= bLen;
        by /= bLen;
        const dot = bx * n1.x + by * n1.y;
        const miter = Math.min(1.5, 1 / Math.max(0.5, dot));
        out.push({
          x: points[i].x + bx * offset * miter,
          y: points[i].y + by * offset * miter,
        });
      }
    }
  }
  return out;
}

function traceRoundedPolyline(ctx, points, cornerRadius = 18) {
  if (!points || points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  if (points.length === 2) {
    ctx.lineTo(points[1].x, points[1].y);
    return;
  }

  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    const d1 = distance(prev, curr);
    const d2 = distance(curr, next);
    const r = Math.min(cornerRadius, d1 * 0.42, d2 * 0.42);
    if (r < 2) {
      ctx.lineTo(curr.x, curr.y);
    } else {
      ctx.arcTo(curr.x, curr.y, next.x, next.y, r);
    }
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
}

function traceSmoothRiver(ctx, points) {
  if (!points || points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  if (points.length === 2) {
    ctx.lineTo(points[1].x, points[1].y);
    return;
  }
  for (let i = 1; i < points.length - 1; i += 1) {
    const midX = (points[i].x + points[i + 1].x) * 0.5;
    const midY = (points[i].y + points[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
}

// ============================================================================
// 几何站点与乘客形状绘制（确保形状本身高辨识度，WCAG 1.4.1）
// ============================================================================

export function traceStationShape(ctx, shape, x, y, r) {
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(x, y, r, 0, Math.PI * 2);
  } else if (shape === 'triangle') {
    const h = r * 1.15;
    ctx.moveTo(x, y - h);
    ctx.lineTo(x + h * 0.94, y + h * 0.72);
    ctx.lineTo(x - h * 0.94, y + h * 0.72);
    ctx.closePath();
  } else if (shape === 'square') {
    const s = r * 0.9;
    const cr = Math.min(3.5, s * 0.28);
    roundedRect(ctx, x - s, y - s, s * 2, s * 2, cr);
  } else if (shape === 'diamond') {
    const d = r * 1.18;
    ctx.moveTo(x, y - d);
    ctx.lineTo(x + d, y);
    ctx.lineTo(x, y + d);
    ctx.lineTo(x - d, y);
    ctx.closePath();
  } else if (shape === 'star') {
    const outer = r * 1.24;
    const inner = r * 0.54;
    for (let i = 0; i < 10; i += 1) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? outer : inner;
      const px = x + Math.cos(ang) * rad;
      const py = y + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (shape === 'cross') {
    const arm = r * 1.08;
    const w = r * 0.42;
    ctx.moveTo(x - w, y - arm);
    ctx.lineTo(x + w, y - arm);
    ctx.lineTo(x + w, y - w);
    ctx.lineTo(x + arm, y - w);
    ctx.lineTo(x + arm, y + w);
    ctx.lineTo(x + w, y + w);
    ctx.lineTo(x + w, y + arm);
    ctx.lineTo(x - w, y + arm);
    ctx.lineTo(x - w, y + w);
    ctx.lineTo(x - arm, y + w);
    ctx.lineTo(x - arm, y - w);
    ctx.lineTo(x - w, y - w);
    ctx.closePath();
  } else {
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
}

// ============================================================================
// 主渲染器类
// ============================================================================

export class OrbitMetroRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.viewport = computeViewport(1200, 750);
    this.dpr = 1;
    this.animTime = 0;
    this.reducedMotion = false;
    this.chart = null;
    this.layoutKey = null;
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  resize(cssWidth, cssHeight, dpr = 1) {
    this.dpr = Math.max(1, Math.min(2.5, dpr || 1));
    const w = Math.max(1, Math.round(cssWidth));
    const h = Math.max(1, Math.round(cssHeight));
    if (this.canvas.width !== Math.round(w * this.dpr) || this.canvas.height !== Math.round(h * this.dpr)) {
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
    }
    this.viewport = computeViewport(w, h);
    this.layoutKey = null;
    return this.viewport;
  }

  render(state, uiState = {}, nowSec = 0) {
    const ctx = this.ctx;
    if (!ctx || !state) return;
    this.animTime = nowSec;

    const { cssWidth, cssHeight } = this.viewport;
    const first = state.stations[0];
    const center = uiState.center;
    const key = [state.map.id, state.stations.length, first?.x, first?.y, cssWidth, cssHeight, center?.x, center?.y].join('/');
    // A newly spawned station must not shift the target during a pointer drag.
    if (this.layoutKey !== key && (!uiState.drag || this.layoutKey === null)) {
      this.layoutKey = key;
      this.viewport = networkViewport(cssWidth, cssHeight, state.stations);
      if (center) {
        const zoom = Math.max(1.1, this.viewport.scale * 1.7);
        this.viewport.scale = zoom;
        this.viewport.offsetX = cssWidth / 2 - center.x * zoom;
        this.viewport.offsetY = cssHeight / 2 - center.y * zoom;
      }
      this.chart = null;
    }
    const { scale, offsetX, offsetY } = this.viewport;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this._drawBackdrop(ctx, state.map);
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // 4. 统计共轨通道平行偏移
    const corridorOffsets = this._computeCorridorOffsets(state.lines);

    // 5. 八向轨道线与桥梁门洞
    this._drawTransitLines(ctx, state, corridorOffsets);

    // 6. 智能线路建议脉冲引导线
    if (state.activeHint) {
      this._drawSmartHint(ctx, state, state.activeHint);
    }

    // 7. 拖拽 / 点选连线实时预览
    if (uiState.preview || uiState.selectedStationId || uiState.drag?.mode === 'insert') {
      this._drawInteractionPreview(ctx, state, uiState);
    }

    // 8. 发光星路列车与加挂车厢
    this._drawTrains(ctx, state, corridorOffsets);

    // 9. 几何车站、黄金枢纽环、拥挤倒计时环与候车乘客
    this._drawStations(ctx, state, uiState);

    // 10. 瞬时特效（+1 飘字、新站波纹、险情解除脉冲）
    this._drawEffects(ctx, state.effects);

    // 11. 首局零连线动态虚线引导
    if (state.phase === 'playing' && !state.usedAi && state.stations.length >= 2
      && state.lines.every((l) => !l.stationIds || l.stationIds.length < 2)) {
      this._drawFirstLineGuide(ctx, state);
    }

    if (state.phase === 'playing' && state.stations.length < 9 && scale > 0.7) {
      this._drawStarNames(ctx, state.stations);
    }
    ctx.restore();
  }

  _drawStarNames(ctx, stations) {
    const { scale } = this.viewport;
    const distance = scale * 23 * this._markerScale() + 12;
    const points = stations.map(st => worldToScreen(st.x, st.y, this.viewport));
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [index, name, color] of [[0, '甲站', '#b9eaff'], [1, '乙站', '#ffcfc4']]) {
      if (!points[index]) continue;
      const { x, y } = points[index];
      const target = [y - distance, y + distance].find(py =>
        py > 10 && py < this.viewport.cssHeight - 10 &&
        points.every((p, i) => index === i || Math.abs(p.x - x) > 41 || Math.abs(p.y - py) > 30));
      if (!target) continue;
      fillRoundedRect(ctx, x - 21, target - 11, 42, 22, 8, '#10172ecf');
      ctx.fillStyle = color;
      ctx.fillText(name, x, target);
    }
    ctx.restore();
  }

  _drawFirstLineGuide(ctx, state) {
    const a = state.stations[0];
    const b = state.stations.find((s) => s.shape !== a.shape) || state.stations[1];
    if (!a || !b) return;
    const pulse = this.reducedMotion ? 0.7 : 0.45 + 0.55 * Math.abs(Math.sin(this.animTime * 2.8));
    ctx.save();
    ctx.strokeStyle = `rgba(226, 168, 75, ${(0.38 + pulse * 0.45).toFixed(3)})`;
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = this.reducedMotion ? 0 : -this.animTime * 36;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const st of [a, b]) {
      ctx.beginPath();
      ctx.arc(st.x, st.y, 20 + pulse * 6, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(248, 212, 131, ${(0.35 + pulse * 0.45).toFixed(3)})`;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawBackdrop(ctx, map) {
    const { cssWidth, cssHeight, scale, offsetX, offsetY } = this.viewport;
    if (!this.chart) {
      const resolution = Math.min(this.dpr, 1.5);
      const chart = this.canvas.ownerDocument.createElement('canvas');
      chart.width = Math.round(cssWidth * resolution);
      chart.height = Math.round(cssHeight * resolution);
      const bg = chart.getContext('2d');
      bg.scale(resolution, resolution);
      drawStarChart(bg, cssWidth, cssHeight);
      bg.translate(offsetX, offsetY);
      bg.scale(scale, scale);
      bg.lineCap = 'round';
      bg.lineJoin = 'round';
      for (const channel of map.channels) {
        const width = channel.halfWidth * 2;
        // Continue the two ends into the margins when the full map is in view.
        const points = channel.points;
        const extend = (point, next) => ({
          x: point.x + (point.x - next.x) * 16,
          y: point.y + (point.y - next.y) * 16,
        });
        const route = [extend(points[0], points[1]), ...points,
          extend(points[points.length - 1], points[points.length - 2])];
        traceSmoothRiver(bg, route);
        for (const [thickness, color] of [[width + 24, '#6789ec25'], [width + 3, '#beb8ee96'],
          [width, '#494982'], [width * 0.76, '#6862a78a'], [width * 0.43, '#848aca61']]) {
          bg.strokeStyle = color;
          bg.lineWidth = thickness;
          bg.stroke();
        }
        bg.strokeStyle = '#ffe8bc8c';
        bg.lineWidth = 2;
        bg.setLineDash([2,12,6,24]);
        bg.stroke();
        bg.setLineDash([]);
        for (let i = 0; i < 140; i++) {
          const pt = samplePolyline(points, i / 140);
          const dx = Math.sin(i * 21.8) * width * 0.31;
          const dy = Math.cos(i * 87.3) * width * 0.31;
          bg.fillStyle = i % 7 ? '#f6e9ff92' : '#ffe6af';
          bg.beginPath();
          bg.arc(pt.x + dx, pt.y + dy, i % 7 ? 0.9 : 1.55, 0, Math.PI * 2);
          bg.fill();
        }
      }
      this.chart = chart;
    }
    ctx.drawImage(this.chart, 0, 0, cssWidth, cssHeight);
  }

  _computeCorridorOffsets(lines) {
    const corridorMap = new Map();
    for (const line of lines) {
      if (!line.segments || line.segments.length === 0) continue;
      for (let s = 0; s < line.segments.length; s += 1) {
        const seg = line.segments[s];
        const key = pairKey(seg.fromId, seg.toId);
        if (!corridorMap.has(key)) corridorMap.set(key, []);
        corridorMap.get(key).push({ lineId: line.id, segIndex: s });
      }
    }

    // 返回 Map<`${lineId}:${segIndex}`, signedOffset>
    const result = new Map();
    const spacing = 8.2;
    for (const entries of corridorMap.values()) {
      const count = entries.length;
      for (let i = 0; i < count; i += 1) {
        const slotOffset = (i - (count - 1) * 0.5) * spacing;
        const entry = entries[i];
        result.set(`${entry.lineId}:${entry.segIndex}`, slotOffset);
      }
    }
    return result;
  }

  _getDirectedSegmentOffset(seg, baseOffset) {
    if (!baseOffset) return 0;
    // 确保 A->B 与 B->A 在共轨中遵循一致的基准方向偏移
    return seg.fromId < seg.toId ? baseOffset : -baseOffset;
  }

  _drawTransitLines(ctx, state, corridorOffsets) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const line of state.lines) {
      if (!line.segments || line.segments.length === 0) continue;
      const isActiveLine = line.id === state.activeLineId;

      for (let s = 0; s < line.segments.length; s += 1) {
        const seg = line.segments[s];
        const baseOffset = corridorOffsets.get(`${line.id}:${s}`) || 0;
        const signedOffset = this._getDirectedSegmentOffset(seg, baseOffset);
        const pts = offsetPolyline(seg.points, signedOffset);

        // 1. 轨道外发光
        traceRoundedPolyline(ctx, pts, 20);
        ctx.strokeStyle = line.glow;
        ctx.lineWidth = isActiveLine ? 14 : 11;
        ctx.stroke();

        // 2. 交叉压黑描边（保证立体交叉清晰不糊）
        traceRoundedPolyline(ctx, pts, 20);
        ctx.strokeStyle = 'rgba(7, 10, 16, 0.85)';
        ctx.lineWidth = 8;
        ctx.stroke();

        // 3. 主轨色彩芯线
        traceRoundedPolyline(ctx, pts, 20);
        ctx.strokeStyle = line.color;
        ctx.lineWidth = isActiveLine ? 5.8 : 5.0;
        ctx.stroke();

        // 4. 金属微高光丝线
        traceRoundedPolyline(ctx, pts, 20);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
        ctx.lineWidth = 1.3;
        ctx.stroke();

        // 5. 桥梁标记
        if (seg.crossings && seg.crossings.length > 0) {
          for (const cross of seg.crossings) {
            this._drawBridge(ctx, cross.x, cross.y, line.color);
          }
        }
      }

      // 非环线两端绘制 T 型可延展端点柄
      if (!line.isLoop && line.segments.length > 0) {
        const firstSeg = line.segments[0];
        const lastSeg = line.segments[line.segments.length - 1];
        const firstPts = offsetPolyline(
          firstSeg.points,
          this._getDirectedSegmentOffset(firstSeg, corridorOffsets.get(`${line.id}:0`) || 0)
        );
        const lastIdx = line.segments.length - 1;
        const lastPts = offsetPolyline(
          lastSeg.points,
          this._getDirectedSegmentOffset(lastSeg, corridorOffsets.get(`${line.id}:${lastIdx}`) || 0)
        );
        this._drawTerminalCap(ctx, firstPts[0], firstPts[1], line.color);
        this._drawTerminalCap(ctx, lastPts[lastPts.length - 1], lastPts[lastPts.length - 2], line.color);
      }
    }

    ctx.restore();
  }

  _drawTerminalCap(ctx, endPt, inwardPt, color) {
    const dx = endPt.x - inwardPt.x;
    const dy = endPt.y - inwardPt.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const cx = endPt.x + ux * 22;
    const cy = endPt.y + uy * 22;
    const nx = -uy;
    const ny = ux;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(endPt.x + ux * 11, endPt.y + uy * 11);
    ctx.lineTo(cx, cy);
    ctx.moveTo(cx - nx * 7, cy - ny * 7);
    ctx.lineTo(cx + nx * 7, cy + ny * 7);
    ctx.stroke();
    ctx.restore();
  }

  _drawBridge(ctx, x, y, color) {
    ctx.save();
    ctx.translate(x, y);
    const size = Math.max(0.8, Math.min(1.6, 0.85 / this.viewport.scale));
    ctx.scale(size, size);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.25;
    ctx.fillStyle = '#171538';
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    magpie(ctx, 2, 0, 0.55, '#ffe4a9');
    ctx.restore();
  }

  _drawSmartHint(ctx, state, hint) {
    const a = state.stations.find((s) => s.id === hint.fromStationId);
    const b = state.stations.find((s) => s.id === hint.toStationId);
    if (!a || !b) return;

    const pts = computeOctilinearPoints(a, b, state.map);
    const pulse = this.reducedMotion ? 0.7 : 0.55 + 0.45 * Math.sin(this.animTime * 5.2);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 金色外光晕
    traceRoundedPolyline(ctx, pts, 20);
    ctx.strokeStyle = `rgba(226, 168, 75, ${0.22 + pulse * 0.2})`;
    ctx.lineWidth = 14;
    ctx.stroke();

    // 流动虚线引导
    traceRoundedPolyline(ctx, pts, 20);
    ctx.strokeStyle = COLOR_HUB_BRIGHT;
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = this.reducedMotion ? 0 : -this.animTime * 42;
    ctx.stroke();
    ctx.setLineDash([]);

    // 起止双环脉冲提示
    for (const st of [a, b]) {
      ctx.beginPath();
      ctx.arc(st.x, st.y, 24 + pulse * 7, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(248, 212, 131, ${0.35 + pulse * 0.5})`;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // 轨道中点建议徽标
    const mid = samplePolyline(pts, 0.5);
    const lineSpec = LINE_PALETTE[hint.lineId] || LINE_PALETTE[0];
    this._drawBadgePill(ctx, mid.x, mid.y - 16, `✦ 建议 · ${lineSpec.shortName}`, COLOR_HUB_GOLD, '#0b0f17');

    ctx.restore();
  }

  _drawInteractionPreview(ctx, state, uiState) {
    if (uiState.drag?.mode === 'insert') {
      const drag = uiState.drag;
      const line = state.lines[drag.lineId] || LINE_PALETTE[0];
      const stA = state.stations.find((s) => s.id === drag.fromStationId);
      const stB = state.stations.find((s) => s.id === drag.toStationId);
      const midPt = drag.snapStation || drag.worldPoint;
      if (!stA || !stB || !midPt) return;

      const blocked = Boolean(uiState.preview && uiState.preview.canAfford === false);
      const strokeColor = blocked ? COLOR_DANGER : line.color;
      const leg1 = computeOctilinearPoints(stA, midPt, state.map);
      const leg2 = computeOctilinearPoints(midPt, stB, state.map);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const pts of [leg1, leg2]) {
        traceRoundedPolyline(ctx, pts, 20);
        ctx.strokeStyle = blocked ? 'rgba(244, 63, 94, 0.28)' : line.glow;
        ctx.lineWidth = 14;
        ctx.stroke();

        traceRoundedPolyline(ctx, pts, 20);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 4.6;
        ctx.setLineDash(drag.snapStation ? [] : [10, 8]);
        ctx.lineDashOffset = this.reducedMotion ? 0 : -this.animTime * 28;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (drag.snapStation) {
        ctx.beginPath();
        ctx.arc(drag.snapStation.x, drag.snapStation.y, 24, 0, Math.PI * 2);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2.8;
        ctx.stroke();
        const label = blocked
          ? `桥梁不足 (需 ${uiState.preview?.tunnelDelta || 1})`
          : uiState.preview?.tunnelDelta > 0
            ? `插入站点 · 桥梁 -${uiState.preview.tunnelDelta}`
            : '松手插入站点';
        this._drawBadgePill(
          ctx,
          drag.snapStation.x,
          drag.snapStation.y - 34,
          label,
          blocked ? COLOR_DANGER : line.color,
          blocked ? '#ffffff' : '#08111c'
        );
      }
      ctx.restore();
      return;
    }

    const activeLine = state.lines[state.activeLineId] || LINE_PALETTE[0];
    const anchorId = uiState.drag?.fromStationId || uiState.selectedStationId;
    const anchor = anchorId ? state.stations.find((s) => s.id === anchorId) : null;
    if (!anchor) return;

    ctx.save();

    // 起点呼吸光环
    const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.animTime * 6.5);
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, 23 + pulse * 4, 0, Math.PI * 2);
    ctx.strokeStyle = activeLine.color;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // 若正在拖拽或悬停在目标位置，绘制实时八向预览轨
    const targetPoint = uiState.drag?.snapStation || uiState.drag?.worldPoint || uiState.hoverStation;
    if (targetPoint && (targetPoint.id !== anchor.id)) {
      const preview = uiState.preview;
      const pts = preview?.points || computeOctilinearPoints(anchor, targetPoint, state.map);
      const blocked = preview && preview.canAfford === false;
      const strokeColor = blocked ? COLOR_DANGER : activeLine.color;

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      traceRoundedPolyline(ctx, pts, 20);
      ctx.strokeStyle = blocked ? 'rgba(244, 63, 94, 0.28)' : activeLine.glow;
      ctx.lineWidth = 14;
      ctx.stroke();

      traceRoundedPolyline(ctx, pts, 20);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 4.6;
      ctx.setLineDash(uiState.drag?.snapStation ? [] : [10, 8]);
      ctx.lineDashOffset = this.reducedMotion ? 0 : -this.animTime * 28;
      ctx.stroke();
      ctx.setLineDash([]);

      const mid = samplePolyline(pts, 0.5);
      if (blocked) {
        this._drawBadgePill(ctx, mid.x, mid.y - 16, `桥梁不足 (需 ${preview.tunnelDelta})`, COLOR_DANGER, '#ffffff');
      } else if (preview?.willBeLoop) {
        this._drawBadgePill(ctx, mid.x, mid.y - 16, '环线闭合 ↻', '#2dd4bf', '#081515');
      } else if (preview && preview.tunnelDelta > 0) {
        this._drawBadgePill(ctx, mid.x, mid.y - 16, `桥梁 -${preview.tunnelDelta}`, '#38bdf8', '#08111c');
      }
    }

    ctx.restore();
  }

  _drawBadgePill(ctx, x, y, label, bgColor, textColor) {
    ctx.save();
    ctx.font = '600 12px "Inter", "PingFang SC", system-ui, sans-serif';
    const textW = ctx.measureText(label).width;
    const padX = 9;
    const h = 22;
    const w = textW + padX * 2;
    const { cssWidth, cssHeight, scale, offsetX, offsetY } = this.viewport;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const rx = Math.max(6, Math.min(cssWidth - w - 6, x * scale + offsetX - w * 0.5));
    const ry = Math.max(6, Math.min(cssHeight - h - 6, y * scale + offsetY - h * 0.5));

    ctx.fillStyle = bgColor;
    ctx.beginPath();
    roundedRect(ctx, rx, ry, w, h, 11);
    ctx.fill();

    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, rx + w * 0.5, ry + h * 0.5 + 0.5);
    ctx.restore();
  }

  _drawTrains(ctx, state, corridorOffsets) {
    ctx.save();
    for (const line of state.lines) {
      if (!line.trains || line.trains.length === 0 || !line.segments || line.segments.length === 0) continue;

      for (const train of line.trains) {
        const seg = line.segments[train.segmentIndex];
        if (!seg) continue;
        const baseOffset = corridorOffsets.get(`${line.id}:${train.segmentIndex}`) || 0;
        const signedOffset = this._getDirectedSegmentOffset(seg, baseOffset);
        const offsetPts = offsetPolyline(seg.points, signedOffset);
        const pose = samplePolyline(offsetPts, train.t);
        const heading = train.direction >= 0 ? pose.angle : pose.angle + Math.PI;
        const segTotalLen = Math.max(1, measurePolyline(offsetPts).total);

        // 1. 高速快车流光尾迹
        if (train.isExpress && train.trail && train.trail.length >= 2) {
          ctx.save();
          ctx.lineCap = 'round';
          for (let i = 1; i < train.trail.length; i += 1) {
            const alpha = (i / train.trail.length) * 0.45;
            ctx.strokeStyle = `rgba(248, 212, 131, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 2 + (i / train.trail.length) * 5;
            ctx.beginPath();
            ctx.moveTo(train.trail[i - 1].x, train.trail[i - 1].y);
            ctx.lineTo(train.trail[i].x, train.trail[i].y);
            ctx.stroke();
          }
          ctx.restore();
        }

        // 2. 加挂扩容车厢（紧随列车尾部）
        const backDir = -train.direction;
        for (let c = 1; c <= train.carriages; c += 1) {
          const distBack = c * 25;
          const dtBack = (distBack / segTotalLen) * backDir;
          const candT = train.t + dtBack;
          let cx;
          let cy;
          let cAng;
          if (candT >= 0 && candT <= 1) {
            const cPose = samplePolyline(offsetPts, candT);
            cx = cPose.x;
            cy = cPose.y;
            cAng = train.direction >= 0 ? cPose.angle : cPose.angle + Math.PI;
          } else {
            cx = pose.x - Math.cos(heading) * distBack;
            cy = pose.y - Math.sin(heading) * distBack;
            cAng = heading;
          }

          // 车钩连接杆
          const prevDist = (c - 1) * 25;
          const prevX = c === 1 ? pose.x : pose.x - Math.cos(heading) * prevDist;
          const prevY = c === 1 ? pose.y : pose.y - Math.sin(heading) * prevDist;
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(cx, cy);
          ctx.stroke();

          const carriagePassengers = train.passengers.slice(c * 6, (c + 1) * 6);
          this._drawTrainCarBody(ctx, cx, cy, cAng, line, false, true, carriagePassengers);
        }

        // 3. 主机车头
        const headPassengers = train.passengers.slice(0, 6);
        this._drawTrainCarBody(ctx, pose.x, pose.y, heading, line, train.isExpress, false, headPassengers);
      }
    }
    ctx.restore();
  }

  _drawTrainCarBody(ctx, x, y, angle, line, isExpress, isCarriage, passengers) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    const size = Math.max(1, Math.min(2, 0.59 / this.viewport.scale));
    ctx.scale(size, size);
    const w = isCarriage ? 22 : isExpress ? 30 : 26;
    const h = isCarriage ? 12.5 : 14;
    const r = isCarriage ? 4 : 6.5;

    // 柔和车体光晕
    ctx.fillStyle = isExpress ? 'rgba(248, 212, 131, 0.34)' : line.glow;
    ctx.beginPath();
    roundedRect(ctx, -w * 0.5 - 3, -h * 0.5 - 3, w + 6, h + 6, r + 3);
    ctx.fill();

    // 车体主色
    ctx.fillStyle = line.color;
    ctx.strokeStyle = isExpress ? '#fef3c7' : '#0b0f17';
    ctx.lineWidth = isExpress ? 2.2 : 1.6;
    ctx.beginPath();
    roundedRect(ctx, -w * 0.5, -h * 0.5, w, h, r);
    ctx.fill();
    ctx.stroke();

    // 车内乘客舱底槽
    ctx.fillStyle = 'rgba(11, 15, 23, 0.68)';
    ctx.beginPath();
    roundedRect(ctx, -w * 0.5 + 3, -h * 0.5 + 2.5, w - (isExpress ? 9 : 6), h - 5, 3);
    ctx.fill();

    // 快车金色箭头车首标识
    if (isExpress) {
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - 2, 0);
      ctx.lineTo(w * 0.5 - 7.5, -4);
      ctx.lineTo(w * 0.5 - 6, 0);
      ctx.lineTo(w * 0.5 - 7.5, 4);
      ctx.closePath();
      ctx.fill();
    }

    // 车厢内乘客微型几何点阵（最多显示 6 位）
    const slots = Math.min(6, passengers.length);
    for (let i = 0; i < slots; i += 1) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const px = -w * 0.5 + 6.5 + col * 5.2;
      const py = row === 0 ? -2.2 : 2.2;
      ctx.fillStyle = '#f8fafc';
      traceStationShape(ctx, passengers[i].targetShape, px, py, 2.0);
      ctx.fill();
    }

    ctx.restore();
  }

  _markerScale() {
    return Math.max(0.68 / this.viewport.scale, Math.min(1, 1.46 / this.viewport.scale));
  }

  _drawStations(ctx, state, uiState) {
    const hoverId = uiState.hoverStation?.id ?? null;
    const snapId = uiState.drag?.snapStation?.id || null;

    const compact = this.viewport.scale < 0.72 || (state.stations.length > 14 && this.viewport.scale < 1);
    for (const st of state.stations) {
      const popScale = (this.reducedMotion || st.spawnAge >= 1)
        ? 1
        : 0.4 + 0.6 * (1 - Math.pow(1 - st.spawnAge, 3)) + Math.sin(st.spawnAge * Math.PI) * 0.14;
      const baseR = st.isInterchange ? 15.5 : 12.2;
      const isFailed = state.failedStationId === st.id;
      const isHighlighted = hoverId === st.id || snapId === st.id || uiState.selectedStationId === st.id;
      const markerScale = this._markerScale();

      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.scale(popScale * markerScale, popScale * markerScale);

      if (compact) {
        // The station itself becomes a count. Rows of tiny passengers and
        // independent countdown labels would obscure neighboring stations.
        const size = Math.min(1.5, Math.max(1, this.viewport.scale * 1.6));
        ctx.scale(size / (markerScale * this.viewport.scale), size / (markerScale * this.viewport.scale));
        const waiting = st.passengers.length;
        const crowded = st.rescueSeconds != null;
        const outline = crowded ? '#ff7779' : st.isInterchange ? COLOR_HUB_BRIGHT : '#f5ebe1';
        if (isHighlighted || crowded) {
          ctx.strokeStyle = isHighlighted ? '#8deeff' : '#ff697e';
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.arc(0, 0, 12.5, -Math.PI / 2, Math.PI * 2 * (isHighlighted ? 1 : st.overcrowdRatio) - Math.PI / 2);
          ctx.stroke();
        }
        traceStationShape(ctx, st.shape, 0, 0, st.isInterchange ? 10.4 : 9);
        ctx.fillStyle = crowded ? '#9f2138' : waiting >= st.capacity - 1 ? '#854320' : '#141d40';
        ctx.fill();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 1.65;
        ctx.lineJoin = 'round';
        ctx.stroke();
        if (waiting > 0) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#fff9e7';
          ctx.font = 'bold 10px system-ui,sans-serif';
          ctx.fillText(String(waiting), 0, st.shape === 'triangle' ? 2.5 : 0.4, 13);
        }
        ctx.restore();
        continue;
      }

      // 1. 悬停 / 吸附磁吸外圈
      if (isHighlighted) {
        ctx.beginPath();
        ctx.arc(0, 0, baseR + 10, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // 2. 严重拥挤危险红光晕 & 倒计时进度环
      if (st.overcrowdRatio > 0.01) {
        const crowded = st.passengers.length > st.capacity;
        const urgent = crowded && st.overcrowdRatio >= 0.6;
        const blink = urgent
          ? (this.reducedMotion ? 0.85 : 0.55 + 0.45 * Math.sin(this.animTime * (8 + st.overcrowdRatio * 10)))
          : 0.75;
        const ringR = baseR + 10.5;

        if (urgent) {
          const dangerGrad = ctx.createRadialGradient(0, 0, baseR, 0, 0, baseR + 30);
          dangerGrad.addColorStop(0, `rgba(244, 63, 94, ${(0.34 * blink).toFixed(3)})`);
          dangerGrad.addColorStop(1, 'rgba(244, 63, 94, 0)');
          ctx.fillStyle = dangerGrad;
          ctx.beginPath();
          ctx.arc(0, 0, baseR + 30, 0, Math.PI * 2);
          ctx.fill();
        }

        // 底轨道环
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.18)';
        ctx.lineWidth = 4.2;
        ctx.stroke();

        // 顺时针倒计时填充弧
        ctx.beginPath();
        ctx.arc(0, 0, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * st.overcrowdRatio);
        ctx.strokeStyle = !crowded ? '#2dd4bf' : urgent ? COLOR_DANGER : COLOR_WARN;
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      if (st.rescueSeconds != null) {
        ctx.save();
        const label = this.viewport.scale < 0.9 || state.stations.length > 14 ? st.rescueSeconds + '秒' : st.passengers.length + '/' + st.capacity + ' · ' + st.rescueSeconds + '秒';
        ctx.font = '700 13.5px ui-monospace, "JetBrains Mono", system-ui, sans-serif';
        const pillW = ctx.measureText(label).width + 12;
        const pillH = 22;
        const py = -baseR - 22;
        const bg = st.overcrowdRatio >= 0.6 ? '#be123c' : '#92400e';
        fillRoundedRect(ctx, -pillW * 0.5, py - pillH * 0.5, pillW, pillH, 11, bg);
        strokeRoundedRect(ctx, -pillW * 0.5, py - pillH * 0.5, pillW, pillH, 11, 'rgba(255,246,221,0.35)', 1);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff7ed';
        ctx.fillText(label, 0, py + 0.5);
        ctx.restore();
      }

      // 3. 黄金换乘枢纽外环线（双倍容量视觉辨识）
      if (st.isInterchange) {
        ctx.beginPath();
        ctx.arc(0, 0, baseR + 6.5, 0, Math.PI * 2);
        ctx.strokeStyle = COLOR_HUB_GOLD;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // 四向黄金定位刻度
        ctx.strokeStyle = COLOR_HUB_BRIGHT;
        ctx.lineWidth = 2;
        for (let k = 0; k < 4; k += 1) {
          const a = (k * Math.PI) / 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (baseR + 4), Math.sin(a) * (baseR + 4));
          ctx.lineTo(Math.cos(a) * (baseR + 9.5), Math.sin(a) * (baseR + 9.5));
          ctx.stroke();
        }
      }

      // 4. 站点主体阴影 & 几何轮廓
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 8;
      traceStationShape(ctx, st.shape, 0, 0, baseR);
      ctx.fillStyle = isFailed ? 'rgba(244, 63, 94, 0.28)' : COLOR_STATION_FILL;
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = isFailed
        ? COLOR_DANGER
        : st.isInterchange
          ? COLOR_HUB_BRIGHT
          : COLOR_STATION_STROKE;
      ctx.lineWidth = st.isInterchange ? 3.5 : 3.0;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 精致内核点（提升中心锚定感）
      if (st.shape === 'circle' || st.isInterchange) {
        ctx.fillStyle = st.isInterchange ? COLOR_HUB_GOLD : 'rgba(241, 245, 249, 0.35)';
        ctx.beginPath();
        ctx.arc(0, 0, st.isInterchange ? 3.4 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      // 5. 候车乘客队列（按目的地几何形状整齐排布在站点侧旁）
      if (st.passengers.length > 0) {
        this._drawWaitingPassengers(ctx, st, baseR);
      }
    }
  }

  _drawWaitingPassengers(ctx, st, baseR) {
    const { scale, offsetX, cssWidth } = this.viewport;
    const screenX = st.x * scale + offsetX;
    const placeLeft = screenX > cssWidth / 2;
    const size = this._markerScale();
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.scale(size, size);
    const dir = placeLeft ? -1 : 1;
    const perRow = 4;
    const gapX = 11.5;
    const gapY = 12;
    const startX = dir * (baseR + 10);
    const totalRows = Math.ceil(st.passengers.length / perRow);
    const startY = -((totalRows - 1) * gapY) * 0.5;

    for (let i = 0; i < st.passengers.length; i += 1) {
      const p = st.passengers[i];
      const col = i % perRow;
      const row = Math.floor(i / perRow);
      const px = startX + dir * col * gapX;
      const py = startY + row * gapY;
      const isOverflow = i >= st.capacity;

      // 暗底描边提升在轨道上方时的可读性
      traceStationShape(ctx, p.targetShape, px, py, 4.7);
      ctx.strokeStyle = 'rgba(7, 10, 16, 0.9)';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.fillStyle = isOverflow ? COLOR_PASSENGER_WARN : COLOR_PASSENGER;
      ctx.fill();
    }
    ctx.restore();
  }

  _drawEffects(ctx, effects) {
    if (!effects || effects.length === 0) return;

    ctx.save();
    for (const fx of effects) {
      const progress = Math.max(0, Math.min(1, fx.age / fx.duration));
      const alpha = 1 - progress;

      if (fx.type === 'ripple' || fx.type === 'clutch') {
        const r = 14 + fx.radius * (1 - Math.pow(1 - progress, 2));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = alpha * 0.85;
        ctx.lineWidth = fx.type === 'clutch' ? 3.5 : 2.2;
        ctx.stroke();
        ctx.restore();

        if (fx.text) {
          ctx.globalAlpha = Math.min(1, alpha * 1.4);
          ctx.font = '700 13px "Inter", "PingFang SC", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = fx.color;
          ctx.fillText(fx.text, fx.x, fx.y - 26 - progress * 24);
        }
      } else if (fx.type === 'score') {
        ctx.globalAlpha = alpha;
        ctx.font = '700 14px "JetBrains Mono", "Inter", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(7, 10, 16, 0.85)';
        const ty = fx.y - progress * 26;
        ctx.strokeText(fx.text, fx.x, ty);
        ctx.fillStyle = fx.color;
        ctx.fillText(fx.text, fx.x, ty);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}
