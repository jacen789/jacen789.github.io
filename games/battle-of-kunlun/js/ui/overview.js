import { svgEl } from '../../../../shared/app-kit.js';
import { ARENA_BASES, ARENA_TURRETS, LANES, LANE_PATHS, VALLEY_MARGIN, WORLD_H, WORLD_W } from '../../../../shared/kunlun-map.js';

// Show one breach, in order, without the other lanes' attack circles.
// The ends of the road and each gate come from the actual game board.
export function drawBreach(overlay) {
  const margin = VALLEY_MARGIN;
  overlay.setAttribute('viewBox', [-margin, -margin, WORLD_W + 2 * margin, WORLD_H + 2 * margin].join(' '));
  overlay.setAttribute('preserveAspectRatio', 'none');
  const parts = [
    svgEl('rect', { x: -margin, y: -margin, width: WORLD_W + 2 * margin, height: WORLD_H + 2 * margin,
      fill: '#061827', opacity: .43 }),
  ];
  const road = (lane, color, width) => svgEl('polyline', {
    points: LANE_PATHS[lane].map(p => p.x + ',' + p.y).join(' '),
    fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linejoin': 'round',
  });
  for (const lane of LANES) parts.push(road(lane, '#abebf2a6', 26));
  parts.push(road('mid', '#301c0b', 98), road('mid', '#ffda8a', 46));
  for (const [x, y] of [[960, 2640], [1440, 2160]]) {
    parts.push(svgEl('path', { d: 'M-120 -80L80 -80L80 120', transform: 'translate(' + x + ' ' + y + ')',
      fill: 'none', stroke: '#fff4b0', 'stroke-width': 60 }));
  }
  const upright = (p, ...nodes) => svgEl('g', { transform: 'translate(' + p.x + ' ' + p.y + ') scale(1 1.163)' }, ...nodes);
  const marker = (x, y, text, size, fill = '#fff9de') => svgEl('text', { x, y, 'text-anchor': 'middle',
    fill, 'font-size': size, 'font-weight': 800, 'stroke-width': 46, stroke: '#05121e', 'paint-order': 'stroke', text });
  for (const node of ARENA_TURRETS) {
    if (node.team !== 1 || node.lane !== 'mid') continue;
    const n = { outer: 1, inner: 2, high: 3 }[node.role];
    const mark = upright(node, svgEl('circle', { r: 160, fill: '#7c2c2b', stroke: '#ffbb8b', 'stroke-width': 28 }),
      marker(0, 70, n, 212));
    mark.dataset.breach = node.role;
    parts.push(mark);
  }
  for (const base of ARENA_BASES) {
    const tint = base.team ? '#ffab95' : '#83e5ff';
    parts.push(upright(base, svgEl('path', {
      d: 'M0 -168L180 0L0 168L-180 0Z', stroke: tint, fill: '#092637', 'stroke-width': 46,
    }), marker(base.team ? -610 : 563, base.team ? -174 : 279, base.team ? '敌方木禾' : '我方', 220, tint)));
  }
  overlay.replaceChildren(...parts);
}
