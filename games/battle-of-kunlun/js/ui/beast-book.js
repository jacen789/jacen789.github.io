import { closeDialog } from '../../../../shared/app-kit.js';
import { HERO_ROSTER, ROLE_ORDER, SKILL_ROLES, getHeroMaxHp } from '../core/constants.js';
import { BEAST_TALES } from '../core/beast-tales.js';
import { portraitPosition } from '../core/heroes.js';
import { FEATURES, LESSON_KEYS } from '../engine/lesson-steps.js';
import { loadTraits } from '../platform/load-activities.js';
import { handlingHint } from './hero-grid.js';
import { keyLabel } from './key-layout.js';
import { lessonRoutes } from './lesson-library.js';

// Index → optional comparison → one beast → one playable lesson.
// Reading and rehearsing are local to this visit. Only "选用" changes a seat.
export function setupBook(dialog, selectedHero, onPick) {
  const doc = dialog.ownerDocument;
  const byId = id => doc.getElementById(id);
  const panel = byId('reading-annals');
  const index = byId('book-index');
  const pair = byId('book-pair');
  const page = byId('book-hero');
  const list = byId('beast-index');
  const role = byId('book-role');
  const topics = byId('book-topics');
  const compactTopic = byId('book-topic');
  const clear = byId('book-clear');
  clear.dataset.clear = '';
  const hint = byId('book-hint');
  const count = byId('book-count');
  const abort = new AbortController();
  const options = { signal: abort.signal };
  let data, topic, first, current, selected;
  const trail = [];

  function node(tag, cls, ...children) {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    el.append(...children);
    return el;
  }
  function button(key, value, title, ...content) {
    const el = node('button', '', ...content);
    el.type = 'button';
    el.dataset[key] = String(value);
    el.setAttribute('aria-label', title);
    return el;
  }
  function portrait(hero) {
    const image = node('i', 'manual-portrait');
    image.style.setProperty('--portrait', portraitPosition(hero.idx));
    image.setAttribute('aria-hidden', 'true');
    return image;
  }
  function pick(hero) {
    const chosen = hero.idx === selected;
    const action = button('choose', hero.idx, (chosen ? '已选' : '选用') + hero.name + '，返回备战', chosen ? '已选' : '选用');
    if (chosen) action.setAttribute('aria-current', 'true');
    return action;
  }
  function tour(hero, route, title, ...content) {
    const el = button('tour', 'combo', '看' + hero.name + title + '演示', ...content);
    el.dataset.actor = hero.idx;
    el.dataset.route = route;
    return el;
  }
  function profile(hero) {
    return node('span', 'book-identity', node('strong', '', hero.name), node('small', '', hero.roleLabel + ' · ' + handlingHint(hero.skill).label));
  }
  function openPage(next, trigger) {
    trail.push([current, trigger, panel.scrollTop]);
    current.hidden = true;
    current = next;
    current.hidden = false;
    panel.scrollTop = 0;
    current.querySelector('button').focus({ preventScroll: true });
  }
  function back() {
    const [prev, trigger, scroll] = trail.pop();
    current.hidden = true;
    current.replaceChildren();
    current = prev;
    current.hidden = false;
    panel.scrollTop = scroll;
    trigger.focus({ preventScroll: true });
  }
  function annotate() {
    clear.hidden = !first;
    if (first) clear.textContent = '取消' + first.name;
    hint.textContent = data.TOPICS[topic][1];
    for (const el of list.querySelectorAll('[data-compare]')) {
      const match = first?.idx === Number(el.dataset.compare);
      el.setAttribute('aria-pressed', String(match));
      el.textContent = match ? '取消' : first ? '对比' : '比较';
    }
  }
  function render() {
    const [, , notes] = data.TOPICS[topic];
    compactTopic.value = topic;
    const ordered = HERO_ROSTER.filter(h => (!role.value || h.role === role.value) && (!notes || notes[h.skill]));
    const rank = h => h.idx === selected ? -1 : ROLE_ORDER.indexOf(h.role);
    ordered.sort((a, b) => rank(a) - rank(b));
    for (const el of topics.children) el.setAttribute('aria-pressed', String(el.dataset.topic === topic));
    count.textContent = ordered.length + ' 只';
    list.replaceChildren(...ordered.map(h => {
      const [signature, move, limit] = data.TRAITS[h.skill];
      const text = node('span', 'book-difference', node('b', '', signature), node('span', '', notes ? notes[h.skill] : move + '。' + limit + '。'));
      const info = button('beast', h.idx, h.name + ' · ' + h.roleLabel + ' · ' + signature + ' · ' + text.lastChild.textContent + ' · 查看招式', portrait(h), profile(h), text);
      return node('li', '', info, button('compare', h.idx, '比较' + h.name),
        tour(h, 'trait', '特性', '演示'), pick(h));
    }));
    if (!ordered.length) {
      list.append(node('li', 'book-empty', '这类特性里没有' + SKILL_ROLES[role.value].name + '。', button('reset', '', '查看全部职业', '看全部职业')));
    }
    annotate();
    panel.scrollTop = 0;
  }
  function compare(second, trigger) {
    const title = node('div', 'book-nav', button('back', '', '返回选兽对照', '‹ 返回列表'),
      node('h3', '', first.name + ' 与 ' + second.name), button('clear', '', '重新挑选两只神兽', '重新选'));
    const grid = node('div', 'book-duo');
    const add = (name, read) => grid.append(read(first), node('small', 'book-axis', name), read(second));
    add('神兽', h => node('div', 'book-actions',
      button('beast', h.idx, '看' + h.name + '的招式', portrait(h), profile(h), '›'),
      tour(h, 'trait', '特性', '演示'), pick(h)));
    add('拿手', h => node('div', '', node('b', '', data.TRAITS[h.skill][0]), data.TRAITS[h.skill][1]));
    add('留意', h => node('div', '', data.TRAITS[h.skill][2]));
    add('普攻', h => node('div', '', h.attack.name + ' · ' + (h.attack.melee ? '近战' : '远程') + ' ' + h.attack.range));
    add('初始', h => node('div', '', getHeroMaxHp(h.idx) + ' 生命 · ' + h.attack.cd + ' 秒一击'));
    pair.replaceChildren(title, grid);
    openPage(pair, trigger);
  }
  function detail(hero, trigger) {
    const { name, idx, skill, skills, attack } = hero;
    const trial = button('tour', 'river', '试用' + name, '试招');
    trial.dataset.actor = idx;
    trial.id = 'manual-try';
    const main = tour(hero, 'combo', '连招', 'AI 示范');
    main.id = 'manual-show';
    const follow = tour(hero, 'combo', '连招', '练连招');
    follow.id = 'manual-combo';
    follow.dataset.mode = 'free';
    follow.setAttribute('aria-label', '自由练习' + name + '连招');
    const heading = node('div', 'book-nav', button('back', '', '返回上页', current === pair ? '‹ 对比' : '‹ 列表'),
      portrait(hero), profile(hero), trial, main, follow, pick(hero));
    heading.querySelector('strong').id = 'manual-hero';
    const [chapter, tale] = BEAST_TALES[skill];
    const routes = lessonRoutes(skill);
    const feature = tour(hero, 'trait', '特性', node('b', '', '看特性 · ' + FEATURES[skill][0]), ' ↗');
    const focus = node('div', 'book-focus', node('div', '', node('h3', '', hero.title),
      node('p', '', keyLabel(data.FIRST_DECISION[skill]))), feature);
    const kit = node('div', 'book-kit', node('h3', '', '招式 · 点招看演示'));
    kit.id = 'manual-kit';
    [attack, ...skills].forEach((art, i) => {
      const key = LESSON_KEYS[i];
      const title = keyLabel(key) + ' ' + art.name;
      const label = node('strong', '', title);
      const line = tour(hero, key, art.name, label, node('span', '', keyLabel(art.summary || art.desc)));
      line.setAttribute('aria-label', title + ' · ' + line.lastChild.textContent + ' · 看演示');
      kit.append(line);
    });
    const combos = node('div', 'book-routes', node('h3', '', '连招 · 点招看演示'));
    for (const plan of routes) {
      const label = node('kbd', '', keyLabel(plan.keys));
      if (plan.value === 'combo') label.id = 'manual-tip';
      const route = tour(hero, plan.value, plan.title, node('strong', '', plan.title), label, node('small', '', plan.when));
      route.setAttribute('aria-label', '演示' + plan.title + ' · ' + label.textContent + ' · ' + plan.when);
      combos.append(route);
    }
    combos.append(node('h3', '', '如何应对' + name), node('p', '', keyLabel(skills[2].counter)),
      node('h3', '', '《' + chapter + '》'), node('p', '', tale));
    page.replaceChildren(heading, focus, node('div', 'book-study', kit, combos));
    openPage(page, trigger);
  }
  panel.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn || !data) return;
    const action = btn.dataset;
    if ('choose' in action) {
      closeDialog(dialog);
      onPick(Number(action.choose));
      doc.querySelector('.hero-card[aria-checked=true]')?.focus({ preventScroll: true });
    } else if ('beast' in action) {
      detail(HERO_ROSTER[action.beast], btn);
    } else if ('compare' in action) {
      const h = HERO_ROSTER[action.compare];
      if (first && first !== h) return compare(h, btn);
      first = first ? null : h;
      annotate();
    } else if ('back' in action || 'clear' in action) {
      if (current !== index) back();
      if ('clear' in action) {
        first = null;
        annotate();
      }
    } else if (action.topic || 'reset' in action) {
      if (action.topic) topic = action.topic;
      else role.value = '';
      render();
    }
  }, options);
  role.addEventListener('change', render, options);
  compactTopic.addEventListener('change', () => {
    topic = compactTopic.value;
    render();
  }, options);
  dialog.addEventListener('cancel', e => {
    if (panel.hidden || !trail.length) return;
    e.preventDefault();
    back();
  }, options);
  return {
    async open(key = 'all') {
      topic = key;
      selected = selectedHero();
      first = null;
      trail.length = 0;
      current = index;
      pair.hidden = page.hidden = true;
      page.replaceChildren();
      pair.replaceChildren();
      topics.scrollLeft = 0;
      index.hidden = false;
      if (!data) {
        index.hidden = true;
        const result = await loadTraits();
        if (abort.signal.aborted || topic !== key) return;
        if (!result) {
          count.textContent = '未载入，请联网后重试';
          clear.hidden = role.hidden = true;
          index.hidden = false;
          return;
        }
        data = result;
        role.hidden = index.hidden = false;
        role.replaceChildren(...['', ...ROLE_ORDER].map(r => new Option(r ? SKILL_ROLES[r].name : '全部职业', r)));
        const choices = Object.entries(data.TOPICS);
        topics.replaceChildren(...choices.map(([id, [label]]) => button('topic', id, label, label)));
        compactTopic.replaceChildren(...choices.map(([id, [label]]) => new Option(id === 'all' ? '全部特性' : label, id)));
        compactTopic.hidden = false;
      }
      role.value = '';
      render();
    },
    destroy() { abort.abort(); },
  };
}
