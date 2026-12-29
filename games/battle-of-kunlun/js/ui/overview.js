import { keyLabel } from './key-layout.js';
import { svgEl } from '../../../../shared/app-kit.js';
import { ARENA_BASES, ARENA_TURRETS, LANES, LANE_PATHS, VALLEY_MARGIN, WORLD_H, WORLD_W } from '../../../../shared/kunlun-map.js';
import { HERO_ROSTER } from '../core/constants.js';
import { portraitPosition } from '../core/heroes.js';
import { FEATURES } from '../engine/lesson-steps.js';

// One decision to try immediately, tied to what the demonstration shows.
export const FIRST_DECISION = {
  frenzy: '守在伤员身边。等箭飞近再按 E 展翼，挡住箭能多回一些血。',
  sniper: '等敌人涉水再按 F。猎影会把猎物往回拖，岸上先用 Q 减速也行。',
  shield: '面前有箭飞来，按 E 披甲。反弹能伤人，近身撞击还能替同伴解围。',
  ghost: '让猎物离开爪边一点再按 E。看准五道尾刃的交点，一次能中五刃。',
  frost: '身后有同伴就把人推走。用 Q 引水，再按 E 回澜，水上能推得更远。',
  blaze: '用 E 在干地布火封路。足火掉进水里，朝它按 Q，双翎能点燃。',
  pulse: '按 E 跃起，空中按 Q 合鼓。前后排脚下的水连通时，再按 F 传雷。',
  decoy: '真身按 E 推开近敌。离得远，先用 F 放出狐影，再按 E 往影子那边拉。',
  barrage: '靠近再按 Q，让三箭齐中。入夜后，按 E 从岸上也能飞得和水上一样远。',
  greed: '看谁能帮你传歌。按 E 时，近处的同伴能把治疗接力传给远处的伤员。',
  stone: '按 Q 往落点铺石，再按 E 飞到石滩上。既能断水，也能给自己一层盾。',
  quill: '按 Q 把毫尖钉在敌人身后。让敌人留在你和毫尖之间，再按 F 收回旧刺。',
  venom: '用 Q 铺毒泽，让猎物沾水。再按 E 吞川，既能拉得更近，伤害也更高。',
  drought: '对手站在水里时先按 E 蒸泽。赶在地面干透前出手，能多打一段伤害。',
  warden: '守在同伴身边。对方要推人时按 E，阵内的伤员就不会被冲散。',
  flood: '把对手赶到河里再按 Q 顶角。撞中涉水的神兽能回血，还能把它顶得更远。',
  coil: '停半秒盘尾，再按 Q 钩人。来不及等就先按 E 冲刺，停下也能甩长尾。',
  hunt: '等猎物掉到半血再按 F 逐豹。扑中就能立刻再用 Q 虎搏。',
  dance: '按 Q 跳到伤员身旁，按 F 起舞。每落一拍，Q 都能再跳一次。',
  longevity: '队友要接致命一击时按 E 延年。替他挡下这一击，你的 Q 也能再用。',
};

function lessonButton(doc, actor, title, small) {
  const button = doc.createElement('button');
  button.type = 'button';
  button.dataset.tour = 'combo';
  button.dataset.actor = actor.idx;
  button.setAttribute('aria-label', '看 AI 演示 · ' + actor.name + ' · ' + FEATURES[actor.skill][0]);
  const portrait = doc.createElement('i');
  portrait.className = 'manual-portrait';
  portrait.setAttribute('aria-hidden', 'true');
  portrait.style.setProperty('--portrait', portraitPosition(actor.idx));
  const text = doc.createElement('span');
  text.textContent = title;
  const detail = doc.createElement('small');
  detail.textContent = small;
  text.append(detail);
  button.append(portrait, text);
  return button;
}

export function fillOverview(doc, hero) {
  doc.getElementById('first-pick').textContent = hero.name + ' · ' + hero.roleLabel;
  doc.getElementById('first-style').textContent = keyLabel(FIRST_DECISION[hero.skill]);
  const own = doc.getElementById('first-feature');
  own.dataset.actor = hero.idx;
  own.setAttribute('aria-label', '看' + hero.name + '的特性演示');
  const find = skill => HERO_ROSTER.find(h => h.skill === skill);
  doc.getElementById('field-lessons').replaceChildren(
    lessonButton(doc, find('pulse'), '雨中传雷', '夔'),
    lessonButton(doc, find('blaze'), '水上布火', '毕方'),
    lessonButton(doc, find('barrage'), '入夜起飞', '文鳐鱼'),
  );
}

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
