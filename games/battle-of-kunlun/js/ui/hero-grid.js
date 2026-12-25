import { HERO_ROSTER, ROLE_ORDER, SKILL_ROLES } from '../core/constants.js';
import { portraitPosition } from '../core/heroes.js';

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
