import {
  ARENA_BASES, ARENA_NEUTRAL_CAMPS, ARENA_TURRETS, LANES, LANE_PATHS, laneName, RIVER_BANKS, VALLEY_MARGIN, WORLD_W, WORLD_H,
} from '../../shared/arena-map.js?v=5';
import { svgEl } from '../../shared/app-kit.js';

const captions = {
  river: '站在水里会被推得更远。应龙能在岸上唤雨，双方都能借雨势把对手推向队友。',
  lane: '三路各有外塔（圆）和内塔（方）。让盾兵先进圈破甲，护住弓兵。打穿同一路的两座塔，敌方灵玉才会失去护盾。',
  boss: '击败灌灌立即回气，击败狌狌立即加速。烛龙强化全队。穷奇牙留在巢穴 12 秒。把对手推出金圈，夺牙领兵，附近小兵攻城伤害翻倍。',
};
const points = nodes => nodes.map(({ x, y }) => x + ',' + y).join(' ');
const teams = ['#77daff', '#ff8d78'];
const ink = '#061825';
const gold = '#ffda86';

function label({ x, y }, text, color, dy = 0) {
  const width = text.length * 152 + 108;
  return svgEl('g', { transform: 'translate(' + x + ' ' + (y + dy) + ') scale(1 1.47)' },
    svgEl('rect', { x: -width / 2, y: -103, width, height: 206, rx: 48, fill: ink, stroke: color, 'stroke-width': 10 }),
    svgEl('text', { 'text-anchor': 'middle', y: 53, 'font-size': 147, 'font-weight': 700, fill: color, stroke: 'none', text }));
}

function draw(view, overlay) {
  const parts = [svgEl('rect', { x: -VALLEY_MARGIN, y: -VALLEY_MARGIN, width: WORLD_W + 2 * VALLEY_MARGIN,
    height: WORLD_H + 2 * VALLEY_MARGIN, fill: ink, opacity: .3 })];
  if (view === 'river') {
    parts.push(svgEl('polygon', { points: points(RIVER_BANKS), fill: '#6ef5f448', stroke: '#a2fffe', 'stroke-width': 14 }),
      label(ARENA_BASES[0], '我方', teams[0]), label(ARENA_BASES[1], '敌方', teams[1]),
      label({ x: WORLD_W / 2, y: WORLD_H / 2 }, '弱水', '#b7fffa'));
  } else if (view === 'lane') {
    for (const lane of LANES) {
      parts.push(svgEl('polyline', { points: points(LANE_PATHS[lane]), fill: 'none',
        stroke: gold, 'stroke-width': 24, 'stroke-dasharray': '40 42' }));
    }
    for (const node of ARENA_TURRETS) {
      const shape = node.role === 'inner' ? svgEl('rect', { x: -66, y: -66, width: 132, height: 132, rx: 10 })
        : svgEl('circle', { r: 66 });
      parts.push(svgEl('g', {
        transform: 'translate(' + node.x + ' ' + node.y + ') scale(1 1.47)',
        stroke: teams[node.team], 'stroke-width': 25, fill: ink, 'data-tower': node.role,
      }, svgEl('title', { text: (node.team ? '敌方' : '我方') + laneName(node.lane) + node.name }), shape));
    }
    for (const base of ARENA_BASES) parts.push(label(base, '灵玉', teams[base.team]));
    for (const lane of LANES) {
      const path = LANE_PATHS[lane];
      const center = path.length > 2 ? path[Math.floor(path.length / 2)] : { x: WORLD_W / 2, y: WORLD_H / 2 };
      parts.push(label(center, laneName(lane), gold));
    }
  } else {
    for (const camp of ARENA_NEUTRAL_CAMPS) {
      const dy = camp.y < WORLD_H / 2 ? -315 : 315;
      parts.push(svgEl('circle', { cx: camp.x, cy: camp.y, r: camp.isBoss ? 110 : 74,
        fill: ink, stroke: camp.color, 'stroke-width': 24 }),
        label(camp, camp.name, camp.accent, dy));
    }
  }
  overlay.replaceChildren(...parts);
}

export function initArenaPreview() {
  const overlay = document.getElementById('map-overlay');
  const buttons = document.querySelectorAll('.map-views button');
  overlay.setAttribute('viewBox', [-VALLEY_MARGIN, -VALLEY_MARGIN, WORLD_W + 2 * VALLEY_MARGIN,
    WORLD_H + 2 * VALLEY_MARGIN].join(' '));
  overlay.setAttribute('preserveAspectRatio', 'none');
  function activate(button) {
    const view = button.dataset.view;
    for (const peer of buttons) peer.setAttribute('aria-pressed', String(peer === button));
    document.getElementById('map-note').textContent = captions[view];
    draw(view, overlay);
  }
  for (const button of buttons) button.addEventListener('click', () => activate(button));
  activate(buttons[0]);
}
