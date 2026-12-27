import { bindDialogFallback, closeDialog, openDialog } from '../../../../shared/app-kit.js';
import { drawKunlunDiagram } from '../../../../shared/kunlun-diagram.js';
import { BEAST_ARTS } from '../core/beast-arts.js';
import { HERO_ROSTER, ROLE_ORDER } from '../core/constants.js';
import { portraitPosition, roleTip } from '../core/heroes.js';
import { comboKeys } from '../engine/combo-lesson.js';

// Mythology informs the characters. Skills and the contest at Kunlun are original.
export const BEAST_TALES = Object.freeze({
  ...Object.fromEntries(BEAST_ARTS.map(b => [b.skill, b.tale])),
  frenzy: ['西山经', '女床山有五彩神鸟，见则天下安宁。'],
  sniper: ['南山经', '鹿吴山水中有兽，形似雕，头上有角，啼声如婴儿。'],
  shield: ['南山经', '杻阳山的旋龟，龟身、鸟首、蛇尾。'],
  ghost: ['西山经', '章莪山有兽如赤豹，五尾一角。'],
  frost: ['大荒北经', '应龙曾为黄帝蓄水，迎战蚩尤。'],
  blaze: ['西山经', '青羽白喙，独脚如鹤，出现时有火。'],
  pulse: ['大荒东经', '流波山有独足兽，声如雷霆。'],
  decoy: ['南山经', '青丘有狐，生有九尾，声如婴儿。'],
  barrage: ['西山经', '鱼身鸟翼，在夜里振翅飞行。'],
  greed: ['南山经', '白首赤尾，身如马，鸣声像歌谣。'],
});

const maps = {
  lane: ['lane', '○外门 □内门 △高地门\n浅圈标出射程'],
  terrain: ['terrain', '山墙挡视线。绿叶是草丛，菱形是云门。'],
  wild: ['boss', '烛龙睁眼，穷奇展翼\n金牙双方都能抢'],
};

function fillIndex(list, selected) {
  const doc = list.ownerDocument;
  const make = (tag, text, cls) => {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const role = HERO_ROSTER[selected].role;
  const rank = hero => hero.idx === selected ? -2 : hero.role === role ? -1 : ROLE_ORDER.indexOf(hero.role);
  const roster = [...HERO_ROSTER].sort((a, b) => rank(a) - rank(b));
  list.replaceChildren(...roster.map(hero => {
    const [chapter, tale] = BEAST_TALES[hero.skill];
    const row = make('li');
    const info = make('div');
    const title = make('h3', hero.name);
    title.append(make('small', hero.roleLabel + ' · 《' + chapter + '》'));
    info.append(title, make('p', tale), make('p', hero.title, 'manual-tactic'));
    const picture = make('span', null, 'manual-portrait');
    picture.style.setProperty('--portrait', portraitPosition(hero.idx));
    const active = selected === hero.idx;
    const choice = make('button', active ? '已选' : '选用');
    choice.type = 'button';
    choice.dataset.choose = String(hero.idx);
    choice.setAttribute('aria-label', (active ? '已选' : '选用') + hero.name + '，返回备战');
    if (active) choice.setAttribute('aria-current', 'true');
    row.append(picture, info, choice);
    return row;
  }));
}

export function setupGuide(dialog, selectedHero, onPick) {
  const doc = dialog.ownerDocument;
  const tabs = Array.from(dialog.querySelectorAll('[role=tab]'));
  const panels = tabs.map(tab => doc.getElementById(tab.getAttribute('aria-controls')));
  const map = doc.getElementById('manual-map');
  const list = doc.getElementById('beast-index');
  const abort = new AbortController();
  const options = { signal: abort.signal };
  bindDialogFallback(dialog, null, abort.signal);

  const hunts = doc.getElementById('manual-hunt');
  const visits = doc.getElementById('manual-observe');
  const wildlife = doc.querySelectorAll('#wild-trials [data-camp]');
  const caption = map.querySelector('figcaption');
  function describeWildMap() {
    caption.textContent = visits.getAttribute('aria-pressed') === 'true' ?
      '左侧变天，右上换营地\n靠得太近会惊动它们' : maps.wild[1];
  }
  function chooseWildTrial(observe) {
    hunts.setAttribute('aria-pressed', String(!observe));
    visits.setAttribute('aria-pressed', String(observe));
    doc.getElementById('wild-combat').hidden = observe;
    doc.getElementById('wild-sightings').hidden = !observe;
    for (const button of wildlife) button.dataset.trial = observe ? 'observe' : 'jungle';
    describeWildMap();
  }
  hunts.addEventListener('click', () => chooseWildTrial(false), options);
  visits.addEventListener('click', () => chooseWildTrial(true), options);

  function show(index) {
    for (let i = 0; i < tabs.length; i++) {
      tabs[i].setAttribute('aria-selected', String(i === index));
      tabs[i].tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    }
    const panel = panels[index];
    const key = panel.id.slice('reading-'.length);
    const layer = maps[key];
    map.hidden = !layer;
    if (layer) {
      drawKunlunDiagram(layer[0], map.querySelector('svg'));
      if (key === 'wild') describeWildMap();
      else caption.textContent = layer[1];
    }
    if (key === 'annals') fillIndex(list, selectedHero());
    panel.scrollTop = 0;
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => show(i), options);
    tab.addEventListener('keydown', e => {
      const n = tabs.length;
      const next = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
      if (!Number.isInteger(next)) return;
      e.preventDefault();
      show(next);
      tabs[next].focus();
    }, options);
  });
  list.addEventListener('click', e => {
    const button = e.target.closest('[data-choose]');
    if (!button) return;
    const idx = Number(button.dataset.choose);
    closeDialog(dialog);
    onPick(idx);
    doc.querySelector('.hero-card[aria-checked=true]')?.focus({ preventScroll: true });
  }, options);
  doc.getElementById('guide-btn').addEventListener('click', () => {
    const hero = HERO_ROSTER[selectedHero()];
    dialog.querySelector('.manual-portrait').style.setProperty('--portrait', portraitPosition(hero.idx));
    doc.getElementById('manual-hero').textContent = hero.name;
    doc.getElementById('manual-role').textContent = roleTip(hero);
    doc.getElementById('manual-tip').textContent = comboKeys(hero.skill);
    doc.getElementById('manual-kit').textContent = 'J 普攻　' + hero.skills.map(s => s.key + ' ' + s.name).join('　');
    chooseWildTrial(false);
    show(0);
    openDialog(dialog);
    panels[0].scrollTop = 0;
    tabs[0].focus({ preventScroll: true });
  }, options);
  return () => abort.abort();
}
