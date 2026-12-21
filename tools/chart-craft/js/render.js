/**
 * CHART CRAFT · Declarative Vector SVG Multi-Chart Renderer.
 * Renders crisp dark-titanium Bar, Line, Area, Donut, and Scatter charts as native SVG DOM,
 * enabling interactive tooltips, instant .svg download, and 2x Retina .png rasterization.
 */

import { PALETTES, formatStatValue } from './engine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = '') {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text) node.textContent = text;
  return node;
}

function niceMax(val) {
  if (val <= 0) return 10;
  const exp = Math.pow(10, Math.floor(Math.log10(val)));
  const norm = val / exp;
  const step = norm <= 1.2 ? 1.2 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return step * exp;
}

export function renderChartSvg(container, chartData, config, onHover = null) {
  const {
    chartType = 'bar',
    paletteKey = 'titanium',
    title = '',
    showLegend = true,
  } = config;
  const palette = (PALETTES[paletteKey] || PALETTES.titanium).colors;
  const width = 760;
  const height = 420;
  const pad = { top: title ? 56 : 28, right: 28, bottom: showLegend ? 72 : 48, left: 62 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const svg = svgEl('svg', {
    xmlns: SVG_NS,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': title || '数据可视化图表',
    class: 'chart-svg',
  });

  // Obsidian backdrop so exported SVG & PNG stay publication-ready standalone
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width, height, rx: 14, fill: '#0c1220' }));

  if (title) {
    svg.appendChild(svgEl('text', {
      x: pad.left,
      y: 34,
      fill: '#f8fafc',
      'font-size': 18,
      'font-weight': 700,
      'font-family': 'system-ui, -apple-system, sans-serif',
    }, title));
  }

  const { labels, series } = chartData;
  const n = labels.length;
  if (!n || !series.length) {
    svg.appendChild(svgEl('text', {
      x: width / 2,
      y: height / 2,
      'text-anchor': 'middle',
      fill: '#94a3b8',
      'font-size': 15,
    }, '暂无可绘制的数据'));
    container.replaceChildren(svg);
    return svg;
  }

  const attachHover = (node, labelText, valueText, color) => {
    if (!onHover) return;
    node.style.cursor = 'pointer';
    node.addEventListener('pointerenter', (e) => onHover({ show: true, x: e.clientX, y: e.clientY, label: labelText, value: valueText, color }));
    node.addEventListener('pointermove', (e) => onHover({ show: true, x: e.clientX, y: e.clientY, label: labelText, value: valueText, color }));
    node.addEventListener('pointerleave', () => onHover({ show: false }));
  };

  if (chartType === 'donut') {
    const active = series[0];
    const total = active.values.reduce((acc, v) => acc + Math.max(0, v), 0) || 1;
    const cx = width * 0.42;
    const cy = pad.top + plotH * 0.52;
    const outerR = Math.min(plotW * 0.34, plotH * 0.46);
    const innerR = outerR * 0.56;
    let angle = -Math.PI / 2;

    active.values.forEach((rawVal, idx) => {
      const val = Math.max(0, rawVal);
      const frac = val / total;
      const sweep = Math.max(0.002, frac * Math.PI * 2);
      const end = angle + sweep;
      const large = sweep > Math.PI ? 1 : 0;
      const x1 = cx + Math.cos(angle) * outerR;
      const y1 = cy + Math.sin(angle) * outerR;
      const x2 = cx + Math.cos(end) * outerR;
      const y2 = cy + Math.sin(end) * outerR;
      const ix1 = cx + Math.cos(end) * innerR;
      const iy1 = cy + Math.sin(end) * innerR;
      const ix2 = cx + Math.cos(angle) * innerR;
      const iy2 = cy + Math.sin(angle) * innerR;
      const color = palette[idx % palette.length];

      const path = svgEl('path', {
        d: `M ${x1} ${y1} A ${outerR} ${outerR} 0 ${large} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${large} 0 ${ix2} ${iy2} Z`,
        fill: color,
        stroke: '#0c1220',
        'stroke-width': 2.5,
      });
      attachHover(path, labels[idx], `${formatStatValue(val)} (${(frac * 100).toFixed(1)}%)`, color);
      svg.appendChild(path);
      angle = end;
    });

    svg.appendChild(svgEl('text', {
      x: cx, y: cy - 6, 'text-anchor': 'middle', fill: '#94a3b8', 'font-size': 12,
      'font-family': 'system-ui, sans-serif',
    }, active.name));
    svg.appendChild(svgEl('text', {
      x: cx, y: cy + 18, 'text-anchor': 'middle', fill: '#f8fafc', 'font-size': 20, 'font-weight': 800,
      'font-family': 'system-ui, sans-serif',
    }, formatStatValue(total)));

    // Right-hand donut legend
    if (showLegend) {
      labels.slice(0, 8).forEach((lbl, idx) => {
        const ly = pad.top + 28 + idx * 28;
        const lx = width * 0.72;
        const val = Math.max(0, active.values[idx]);
        const pct = ((val / total) * 100).toFixed(1);
        const col = palette[idx % palette.length];
        svg.appendChild(svgEl('rect', { x: lx, y: ly - 10, width: 12, height: 12, rx: 3, fill: col }));
        svg.appendChild(svgEl('text', {
          x: lx + 18, y: ly, fill: '#e2e8f0', 'font-size': 12, 'font-family': 'system-ui, sans-serif',
        }, `${lbl.slice(0, 12)} · ${pct}%`));
      });
    }

    container.replaceChildren(svg);
    return svg;
  }

  // Cartesian Axis Grid (Bar, Line, Area, Scatter)
  let maxVal = 0;
  for (const s of series) {
    for (const v of s.values) if (v > maxVal) maxVal = v;
  }
  const yMax = niceMax(maxVal * 1.08);
  const ticks = 4;

  for (let i = 0; i <= ticks; i += 1) {
    const ratio = i / ticks;
    const y = pad.top + plotH - ratio * plotH;
    svg.appendChild(svgEl('line', {
      x1: pad.left, y1: y, x2: pad.left + plotW, y2: y,
      stroke: i === 0 ? 'rgba(148,163,184,0.45)' : 'rgba(148,163,184,0.14)',
      'stroke-dasharray': i === 0 ? null : '4 4',
    }));
    svg.appendChild(svgEl('text', {
      x: pad.left - 10, y: y + 4, 'text-anchor': 'end', fill: '#94a3b8', 'font-size': 11,
      'font-family': 'system-ui, sans-serif',
    }, formatStatValue(yMax * ratio)));
  }

  // X-axis labels
  const stepX = chartType === 'bar' ? plotW / n : (n > 1 ? plotW / (n - 1) : plotW);
  const labelStride = Math.max(1, Math.ceil(n / 8));
  for (let i = 0; i < n; i += labelStride) {
    const cx = chartType === 'bar'
      ? pad.left + (i + 0.5) * stepX
      : pad.left + (n > 1 ? i * stepX : plotW / 2);
    svg.appendChild(svgEl('text', {
      x: cx, y: pad.top + plotH + 20, 'text-anchor': 'middle', fill: '#cbd5e1', 'font-size': 11,
      'font-family': 'system-ui, sans-serif',
    }, labels[i].slice(0, 10)));
  }

  if (chartType === 'bar') {
    const groupW = stepX * 0.72;
    const barW = Math.max(6, (groupW - (series.length - 1) * 4) / series.length);
    series.forEach((s, si) => {
      const col = palette[si % palette.length];
      s.values.forEach((v, idx) => {
        const h = Math.max(2, (Math.max(0, v) / yMax) * plotH);
        const bx = pad.left + (idx + 0.5) * stepX - groupW / 2 + si * (barW + 4);
        const by = pad.top + plotH - h;
        const rect = svgEl('rect', { x: bx, y: by, width: barW, height: h, rx: 4, fill: col });
        attachHover(rect, `${labels[idx]} · ${s.name}`, formatStatValue(v), col);
        svg.appendChild(rect);
      });
    });
  } else if (chartType === 'line' || chartType === 'area') {
    const defs = svgEl('defs');
    svg.appendChild(defs);

    series.forEach((s, si) => {
      const col = palette[si % palette.length];
      const pts = s.values.map((v, idx) => ({
        x: pad.left + (n > 1 ? idx * stepX : plotW / 2),
        y: pad.top + plotH - (Math.max(0, v) / yMax) * plotH,
        v,
        lbl: labels[idx],
      }));

      if (chartType === 'area' && pts.length > 1) {
        const gradId = `area-grad-${si}`;
        const grad = svgEl('linearGradient', { id: gradId, x1: 0, y1: 0, x2: 0, y2: 1 });
        grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': col, 'stop-opacity': 0.36 }));
        grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': col, 'stop-opacity': 0.02 }));
        defs.appendChild(grad);

        const baseY = pad.top + plotH;
        const d = `M ${pts[0].x} ${baseY} `
          + pts.map((p) => `L ${p.x} ${p.y}`).join(' ')
          + ` L ${pts[pts.length - 1].x} ${baseY} Z`;
        svg.appendChild(svgEl('path', { d, fill: `url(#${gradId})` }));
      }

      const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
      svg.appendChild(svgEl('path', {
        d: linePath, fill: 'none', stroke: col, 'stroke-width': 2.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      }));

      pts.forEach((p) => {
        const dot = svgEl('circle', { cx: p.x, cy: p.y, r: 4.5, fill: '#0c1220', stroke: col, 'stroke-width': 2.4 });
        attachHover(dot, `${p.lbl} · ${s.name}`, formatStatValue(p.v), col);
        svg.appendChild(dot);
      });
    });
  } else if (chartType === 'scatter') {
    series.forEach((s, si) => {
      const col = palette[si % palette.length];
      s.values.forEach((v, idx) => {
        const px = pad.left + (n > 1 ? idx * stepX : plotW / 2);
        const py = pad.top + plotH - (Math.max(0, v) / yMax) * plotH;
        const dot = svgEl('circle', { cx: px, cy: py, r: 6.5, fill: col, 'fill-opacity': 0.82, stroke: '#f8fafc', 'stroke-width': 1.2 });
        attachHover(dot, `${labels[idx]} · ${s.name}`, formatStatValue(v), col);
        svg.appendChild(dot);
      });
    });
  }

  // Bottom Legend
  if (showLegend) {
    let lx = pad.left;
    const ly = height - 18;
    series.forEach((s, si) => {
      const col = palette[si % palette.length];
      svg.appendChild(svgEl('rect', { x: lx, y: ly - 10, width: 12, height: 12, rx: 3, fill: col }));
      svg.appendChild(svgEl('text', {
        x: lx + 17, y: ly, fill: '#cbd5e1', 'font-size': 12, 'font-family': 'system-ui, sans-serif',
      }, s.name));
      lx += Math.max(82, s.name.length * 14 + 34);
    });
  }

  container.replaceChildren(svg);
  return svg;
}

export function serializeSvg(svg) {
  const xml = new XMLSerializer().serializeToString(svg);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`;
}
