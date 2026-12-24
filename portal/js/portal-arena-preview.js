import {
  ARENA_BASES, ARENA_NEUTRAL_CAMPS, ARENA_TURRETS, RIVER_BANKS, VALLEY_MARGIN, WORLD_W, WORLD_H,
} from '../../shared/arena-map.js?v=4';
import { svgEl } from '../../shared/app-kit.js';

const captions = {
  river: '站在水里会被推得更远。应龙能在岸上唤雨，双方都能借雨势把对手推向队友。',
  lane: '小兵从灵玉出发，沿石路进攻。让它们先进塔，破掉守护塔再打灵玉。塔下攻击敌方神兽会引来塔火。',
  boss: '烛龙让全队跑得更快、打得更狠，穷奇能帮全队破塔攻玉。小地图的倒数结束时，金色星标是烛龙，青色星标是穷奇。',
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
    const route = [ARENA_BASES[0], ...ARENA_TURRETS, ARENA_BASES[1]];
    parts.push(svgEl('polyline', { points: points(route), stroke: gold, 'stroke-width': 24, 'stroke-dasharray': '36 56' }));
    for (const node of route) {
      parts.push(svgEl('circle', { cx: node.x, cy: node.y, r: 88, fill: ink, stroke: teams[node.team], 'stroke-width': 27 }),
        label(node, node.kind === 'base' ? '灵玉' : '守护塔', teams[node.team], node.team ? -270 : 270));
    }
  } else {
    for (const boss of ARENA_NEUTRAL_CAMPS.filter(c => c.isBoss)) {
      parts.push(svgEl('circle', { cx: boss.x, cy: boss.y, r: 147, stroke: boss.color, 'stroke-width': 24 }),
        label(boss, boss.name, boss.accent, boss.y < WORLD_H / 2 ? -335 : 335));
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
