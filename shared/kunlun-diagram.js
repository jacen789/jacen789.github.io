import {
  ARENA_BASES, ARENA_BUSHES, ARENA_NEUTRAL_CAMPS, ARENA_OBSTACLES, ARENA_PORTALS, ARENA_TURRETS,
  EYE_HEIGHT, LANES, LANE_PATHS, laneName, RIDGE_TRAILS, RIVER_BANKS, RIVER_BRANCHES, RIVER_RACES, VALLEY_MARGIN, WORLD_W, WORLD_H,
} from './kunlun-map.js?v=18';
import { svgEl } from './app-kit.js';

const points = nodes => nodes.map(({ x, y }) => x + ',' + y).join(' ');
const teams = ['#77daff', '#ff8d78'];
const ink = '#061825';
const gold = '#ffda86';

// The same two cuts in the stone identify each lair on the chart,
// the radar and the hunt record. Coordinates fit a 40 × 32 viewBox.
const eye = {
  open: 'M-18 0Q0-21 18 0Q0 21-18 0ZM0-7Q-8 0 0 7Q8 0 0-7Z',
  shut: 'M-18-4Q0 4 18-4Q0 14-18-4Z',
  light: '#ffda82',
};
const wings = {
  open: 'M-18-11L-5-6-4 6-14 1-10 0-16-4-12-4ZM18-11L5-6 4 6 14 1 10 0 16-4 12-4ZM-3-5L3-5 2 6-2 13-1 4Z',
  shut: 'M-16-5L-3-2-2 7-11 2-7 2ZM16-5L3-2 2 7 11 2 7 2Z',
  light: '#94f7ff',
};

const fang = {
  open: 'M-10-9L-6-13 6-13 10-9 7 2 2 9-9 14-3 3-4-3ZM-7-8L-6-6H7L8-8Z',
  light: '#ffcf65',
};

export function lairShape(kind) {
  if (kind === 'fang') return fang;
  return kind === 'tyrant' ? eye : kind === 'overlord' ? wings : null;
}

export function lairInscription(kind) {
  const shape = lairShape(kind);
  return svgEl('path', {
    d: shape.open, fill: shape.light, 'fill-rule': 'evenodd', stroke: ink,
    'stroke-linejoin': 'round', 'stroke-width': 3, 'paint-order': 'stroke fill',
  });
}

function label({ x, y }, text, color, dy = 0, large = false) {
  // Labels stay upright when the ground plane is foreshortened.
  const width = text.length * 152 + 108;
  return svgEl('g', { transform: 'translate(' + x + ' ' + (y + dy) + (large ? ') scale(1.32 1.54)' : ') scale(1.12 1.30)') },
    svgEl('rect', { x: -width / 2, y: -103, width, height: 206, rx: 48, fill: ink, stroke: color, 'stroke-width': 10 }),
    svgEl('text', { 'text-anchor': 'middle', y: 53, 'font-size': 147, 'font-weight': 700, fill: color, stroke: 'none', text }));
}

function markCover(parts) {
  // Stroke the collision capsules in ground coordinates. The bevel is
  // entirely inside the wall so neither lip steals space from the pass.
  const walls = ARENA_OBSTACLES.map(({ id, x1, y1, x2, y2, r }) =>
    svgEl('line', { x1, y1, x2, y2, 'stroke-width': r * 2, 'data-wall': id }));
  parts.push(svgEl('g', { stroke: '#344d5a', 'stroke-linecap': 'round' }, ...walls),
    svgEl('g', { 'stroke-linecap': 'round' }, ...ARENA_OBSTACLES.map(
      ({ x1, y1, x2, y2, r, height }) => svgEl('line', {
        x1, x2, y1: y1 - r * .2, y2: y2 - r * .2, 'stroke-width': r * 1.3,
        stroke: height < EYE_HEIGHT ? '#ffedb8' : '#86a8b1',
      }))));

  // Draw the margin of the entire stand, not rings around its roots.
  const grass = ARENA_BUSHES;
  parts.push(svgEl('g', { fill: '#b6eca1' },
    ...grass.map(b => svgEl('circle', { cx: b.x, cy: b.y, r: b.r + 11 }))));
  for (const b of grass) {
    parts.push(svgEl('circle', { cx: b.x, cy: b.y, r: b.r, fill: b.wood ? '#295429' : '#195237', 'data-bush': b.id },
      svgEl('title', { text: b.wood ? '棪林' : '草丛' })));
  }
  for (const b of grass) {
    if (grass.some(a => a.id < b.id && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (a.r + b.r) ** 2)) continue;
    parts.push(svgEl('path', { transform: 'translate(' + b.x + ' ' + b.y + ')',
      d: 'M-42 -9Q-14 3 -8 42Q-6 -23 -25 -48Q12 -31 17 10Q30 -15 53 -15Q31 3 27 47H-29Z', fill: '#c4ffac' }));
  }
}

// Both the lobby and the landing page use the simulation's ground coordinates.
export function drawKunlunDiagram(view, overlay) {
  overlay.setAttribute('viewBox', [-VALLEY_MARGIN, -VALLEY_MARGIN, WORLD_W + 2 * VALLEY_MARGIN,
    WORLD_H + 2 * VALLEY_MARGIN].join(' '));
  overlay.setAttribute('preserveAspectRatio', 'none');
  const parts = [svgEl('rect', { x: -VALLEY_MARGIN, y: -VALLEY_MARGIN, width: WORLD_W + 2 * VALLEY_MARGIN,
    height: WORLD_H + 2 * VALLEY_MARGIN, fill: ink, opacity: .3 })];
  if (view === 'river' || view === 'terrain') {
    parts.push(svgEl('polygon', { points: points(RIVER_BANKS), fill: '#6ef5f448', stroke: '#a2fffe', 'stroke-width': 14 }),
      ...RIVER_RACES.map(race => svgEl('polyline', {
        points: points(race.points), fill: 'none', stroke: '#9cffff73',
        'stroke-width': race.radius * 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      })),
      ...RIVER_BRANCHES.map(branch => svgEl('polyline', {
        points: points(branch.points), fill: 'none', stroke: '#a4fff4',
        'stroke-width': branch.radius * 1.35, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        'stroke-dasharray': branch.bit ? '9 107' : 'none',
      })),
      label(ARENA_BASES[0], '我方', teams[0]), label(ARENA_BASES[1], '敌方', teams[1]),
      svgEl('polyline', { points: points(ARENA_PORTALS), stroke: gold, 'stroke-width': 22, 'stroke-dasharray': '36 32' }));
    if (view === 'terrain') markCover(parts);
    else parts.push(label({ x: WORLD_W / 2, y: WORLD_H / 2 }, '弱水', '#b7fffa'));
    for (const gate of ARENA_PORTALS) {
      const offset = gate.x < WORLD_W / 2 ? -740 : 740;
      parts.push(svgEl('g', { transform: 'translate(' + gate.x + ' ' + gate.y + ') scale(1 1.163)', 'data-gate': gate.id },
        svgEl('path', { d: 'M0 -110L110 0 0 110 -110 0Z', fill: ink, stroke: gate.color, 'stroke-width': 26 }),
        svgEl('circle', { r: 39, fill: gate.color })));
      if (view === 'river') parts.push(label({ x: gate.x + offset, y: gate.y + Math.sign(offset) * 402 }, gate.lair + '岸', gate.color));
    }
  } else if (view === 'lane') {
    // These are footprints. Apply the ground projection once, through
    // the SVG viewport, unlike the upright labels and tower symbols.
    const extent = 'kunlun-firing-field';
    parts.push(svgEl('clipPath', { id: extent }, svgEl('rect', { width: WORLD_W, height: WORLD_H })),
      svgEl('g', { 'clip-path': 'url(#' + extent + ')' },
        ...[...ARENA_BASES, ...ARENA_TURRETS].map(s => svgEl('circle', {
          cx: s.x, cy: s.y, r: s.attackRange, 'data-range': s.id,
          fill: teams[s.team], 'fill-opacity': .16, stroke: teams[s.team], 'stroke-width': 10, 'stroke-opacity': .94,
        }))));
    for (const lane of LANES) {
      parts.push(svgEl('polyline', { points: points(LANE_PATHS[lane]), fill: 'none',
        stroke: gold, 'stroke-width': 24, 'stroke-dasharray': '40 42' }));
    }
    for (const trail of RIDGE_TRAILS) {
      parts.push(svgEl('path', { d: 'M' + points(trail), fill: 'none', stroke: '#98ffe1',
        'stroke-width': 24, 'stroke-linecap': 'round', 'stroke-dasharray': '28 49', 'data-trail': '' }));
    }
    for (const node of ARENA_TURRETS) {
      const shape = node.role === 'high' ? svgEl('path', { d: 'M0 -96L92 68H-92Z', 'stroke-linejoin': 'round' })
        : node.role === 'inner' ? svgEl('rect', { x: -72, y: -72, width: 144, height: 144, rx: 10 })
        : svgEl('circle', { r: 72 });
      parts.push(svgEl('g', {
        transform: 'translate(' + node.x + ' ' + node.y + ') scale(1 1.163)',
        stroke: teams[node.team], 'stroke-width': 25, fill: ink, 'data-tower': node.role,
      }, svgEl('title', { text: (node.team ? '敌方' : '我方') + laneName(node.lane) + node.name }), shape));
    }
    for (const base of ARENA_BASES) parts.push(label(base, '木禾', teams[base.team]));
    for (const lane of LANES) {
      const path = LANE_PATHS[lane];
      const center = lane === 'mid' ? { x: WORLD_W / 2, y: WORLD_H / 2 } : path[Math.floor(path.length / 2)];
      parts.push(label(center, laneName(lane), gold));
    }
  } else if (view === 'brush') {
    markCover(parts);
    for (const base of ARENA_BASES) parts.push(label(base, base.team ? '敌方' : '我方', teams[base.team]));
  } else {
    for (const camp of ARENA_NEUTRAL_CAMPS) {
      // Keep names on the outer bank. The short leaders must never
      // point at the neighbouring animal, even on the narrow chart.
      const sign = camp.y < WORLD_H / 2 ? 1 : -1;
      if (camp.kind === 'heluo') {
        // Keep the inner bends clear of the adjoining bank names.
        const mark = svgEl('path', {
          'data-nest': camp.kind, d: 'M-56 0L-112 -60V60L-56 0Q25 -95 100 0Q25 95 -56 0Z',
          transform: 'translate(' + camp.x + ' ' + camp.y + ') rotate(' + (sign > 0 ? 45 : 225) + ')',
          fill: camp.accent, stroke: ink, 'stroke-width': 15,
        });
        parts.push(mark);
        if (Math.abs(camp.x - WORLD_W / 2) > 1000) parts.push(label(camp, camp.name, camp.accent, -290 * sign));
        continue;
      }
      const dx = camp.isBoss ? 165 : camp.kind === 'earth_boar' ? 350 : camp.kind === 'flood_ape' ? -545 : 0;
      const dy = camp.kind === 'blue_buff' ? 357 : -350;
      const x = camp.x + sign * dx, y = camp.y + sign * dy;
      const mark = camp.isBoss
        ? svgEl('g', { transform: 'translate(' + camp.x + ' ' + camp.y + ') scale(9 10)' }, lairInscription(camp.kind))
        : svgEl('circle', { cx: camp.x, cy: camp.y, r: 74, fill: ink, stroke: camp.color, 'stroke-width': 24 });
      mark.setAttribute('data-nest', camp.kind);
      parts.push(
        svgEl('line', { x1: camp.x, y1: camp.y, x2: x, y2: y, stroke: ink, 'stroke-width': 36 }),
        svgEl('line', { x1: camp.x, y1: camp.y, x2: x, y2: y, stroke: camp.color, 'stroke-width': 15 }),
        mark, label({ x, y }, camp.name, camp.accent, 0, true));
    }
  }
  overlay.replaceChildren(...parts);
}
