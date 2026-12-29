import { HERO_ROSTER, ROLE_ORDER, SKILL_ROLES } from '../core/constants.js';
import { portraitPosition } from '../core/heroes.js';

// Rate the first useful exchange, independent of power or local mastery.
const handling = {
  frenzy: [1, '跟队挡箭，受伤再疗'], shield: [1, '迎击开盾，受围再反震'],
  pulse: [1, '跳入人群再震地'], greed: [1, '跟住同伴，见残血就唱'],
  warden: [1, '守住关口，近身留敌'],
  blaze: [2, '先布火，再用飞翎引燃'], frost: [2, '看水路和退敌方向'],
  barrage: [2, '把握贴身和出水时机'], venom: [2, '先铺毒泽，再围住退路'],
  flood: [2, '沿水路对准顶退方向'], hunt: [2, '迎箭后再扑向伤敌'],
  longevity: [2, '判断赴援目标和延寿时机'],
  sniper: [3, '借水穿岭，再判断拉回位置'], ghost: [3, '穿身后转向，再借影回击'],
  decoy: [3, '同时调整真身和狐影位置'], stone: [3, '预判归路和山口变化'],
  quill: [3, '先钉毫，换位后算准收刺路线'], drought: [3, '控制双身交点与水路'],
  coil: [3, '先停步，再预判远处走位'], dance: [3, '移动中连续踩准节拍'],
};

export function handlingHint(skill) {
  const [level, tip] = handling[skill];
  return { label: '上手' + ['', '易', '适中', '难'][level], tip };
}

export function showMastery(buttons, career) {
  if (!buttons || !career) return;
  for (const card of buttons) {
    const hero = HERO_ROSTER[Number(card.dataset.heroIdx)];
    const rank = career.getHeroMastery(hero.idx);
    if (!rank.matches) continue;
    const text = ' · 熟练度 ' + rank.level + ' 级 · ' + rank.title;
    card.title = hero.name + ' · ' + hero.title + text;
    card.setAttribute('aria-label', hero.name + ' · ' + hero.roleLabel + text);
    const mark = card.querySelector('.mastery-mark') || card.ownerDocument.createElement('span');
    mark.className = 'mastery-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.dataset.level = String(rank.level);
    if (!mark.parentNode) card.append(mark);
  }
}

const columns = ROLE_ORDER.map(role => HERO_ROSTER.filter(hero => hero.role === role));
const heroes = columns[0].flatMap((_, row) => columns.map(group => group[row]));
const enabled = btn => btn.getAttribute?.('aria-disabled') !== 'true';

// Both rooms use the same positions. Skip a whole locked profession when
// moving sideways, and stay in the current profession when moving down.
export function nextHeroButton(buttons, index, key) {
  if (key === 'Home') return buttons.find(enabled);
  if (key === 'End') return buttons.findLast(enabled);
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns.length, ArrowUp: -columns.length }[key];
  if (!Number.isInteger(step)) return;
  for (let i = 0; i < buttons.length; i++) {
    index = (index + step + buttons.length) % buttons.length;
    if (enabled(buttons[index])) return buttons[index];
  }
}

export function createHeroGrid(createElement, onPick, { room = false } = {}) {
  const headers = ROLE_ORDER.map(role => {
    const label = createElement('span');
    label.dataset.role = role;
    label.textContent = SKILL_ROLES[role].name;
    label.setAttribute('aria-hidden', 'true');
    return label;
  });
  const buttons = heroes.map((hero, index) => {
    const btn = createElement('button');
    btn.type = 'button';
    btn.className = room ? 'duel-swatch duel-hero-chip' : 'hero-card';
    btn.dataset.heroIdx = String(hero.idx);
    btn.style?.setProperty?.('--portrait', portraitPosition(hero.idx));
    btn.title = hero.name + ' · ' + hero.title;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', 'false');
    btn.setAttribute('aria-label', hero.name + ' · ' + hero.roleLabel + (room ? ' · ' + hero.skills[2].name : ''));
    const name = createElement('strong');
    name.textContent = hero.name;
    btn.append(name);
    btn.onclick = () => { if (enabled(btn)) onPick(hero.idx); };
    btn.onkeydown = event => {
      const dest = nextHeroButton(buttons, index, event.key);
      if (!dest) return;
      event.preventDefault();
      dest.click();
      dest.focus();
    };
    return btn;
  });
  return { headers, buttons };
}
