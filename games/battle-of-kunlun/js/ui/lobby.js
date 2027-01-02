import { keyLabel } from './key-layout.js';
import { FEATURES, LESSON_KEYS, comboKeys } from '../engine/lesson-steps.js';
import { createHeroGrid, handlingHint, showMastery } from './hero-grid.js';
import { setupGuide } from './guide.js';
import { BEAST_TALES } from '../core/beast-tales.js';
import { drawEmblem } from './emblems.js';
import { portraitPosition } from '../core/heroes.js';
import {
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  HP_PER_LEVEL,
  getHeroMaxHp,
  getHeroKit,
} from '../core/constants.js';
import { skillCooldown } from '../core/roster.js';
import { OPENING_HINTS, SKILL_TIPS } from './battle-tips.js';

const usesTouch = () => globalThis.matchMedia?.('(any-pointer: coarse)')?.matches;

// One row per five beasts. Positions are percentages of the free background space.
export { portraitPosition, BEAST_TALES };

export class LobbyView {
  constructor(doc = typeof document !== 'undefined' ? document : null, opts = {}) {
    this.doc = doc;
    this.career = opts.career;
    this.onSelectHero = opts.onSelectHero || (() => {});
    this.onSelectCoreMod = opts.onSelectCoreMod || (() => {});
    this.selectedHeroIdx = DEFAULT_HERO_IDX;
    this.selectedCoreMod = 0;
    this.activeSkillSlot = 0;
    this._cleanups = [];
  }

  _el(id) {
    return this.doc?.getElementById?.(id) || null;
  }

  _listen(target, type, fn) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn);
    this._cleanups.push(() => target.removeEventListener(type, fn));
  }

  _normalizeSkillSlot(slot) {
    if (slot === 'aa') return 'aa';
    const n = Number(slot);
    return n === 1 || n === 2 ? String(n) : '0';
  }

  setActiveSkillSlot(slot = 0) {
    const key = this._normalizeSkillSlot(slot);
    this.activeSkillSlot = key === 'aa' ? 'aa' : Number(key);
    this.syncSkillDetails();
    const orbWrap = this._el('hero-skill-orbs');
    if (orbWrap?.querySelectorAll) {
      orbWrap.querySelectorAll('.hero-skill-orb').forEach((btn) => {
        const on = String(btn.dataset?.skillSlot) === key;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-selected', String(on));
        btn.setAttribute('tabindex', on ? '0' : '-1');
      });
    }
    const spot = this._el('hero-spotlight');
    if (spot) {
      spot.dataset.activeSlot = key;
      const list = spot.querySelector?.('.hero-kit-list');
      if (list) {
        list.dataset.activeSlot = key;
        list.querySelectorAll?.('.hero-kit-row').forEach((row) => {
          const on = String(row.dataset?.skillSlot) === key;
          row.classList.toggle('active', on);
        });
      }
    }
  }

  syncSkillDetails() {
    const basic = this.activeSkillSlot === 'aa';
    const skill = this.skills?.[basic ? 0 : this.activeSkillSlot + 1];
    if (!skill) return;
    const touch = usesTouch();
    const letter = touch ? '' : keyLabel(basic ? 'J' : LESSON_KEYS[this.activeSkillSlot + 1]);
    const label = this._el('lesson-label');
    if (label) label.textContent = touch ? '当前招' : '单招';
    const badge = this._el('lesson-letter');
    if (badge) badge.textContent = letter;
    const single = 'AI 演示单招 · ' + (letter ? letter + ' ' : '') + skill.name + (basic ? '（普攻）' : '');
    this._el('learn-skill')?.setAttribute?.('aria-label', single);
    this._el('learn-skill')?.setAttribute?.('title', single);
    const seal = CORE_MODULES[this.selectedCoreMod];
    const hp = getHeroMaxHp(this.selectedHeroIdx, 5, this.selectedCoreMod);
    const bonus = hp - getHeroMaxHp(this.selectedHeroIdx);
    const health = this._el('hero-spot-hp');
    if (health) health.textContent = '生命 ' + hp + (bonus ? ' · 磐石 +' + bonus : ' · 每级 +' + HP_PER_LEVEL);
    const stats = this._el('hero-spot-stats');
    const details = this._el('hero-spot-details');
    if (stats) {
      const cd = basic ? skill.cd : skillCooldown(skill, { coreMod: this.selectedCoreMod });
      const parts = [(basic ? '间隔 ' : '冷却 ') + cd + ' 秒'];
      if (skill.duration) {
        const extra = skill.id === 'shield' ? seal?.shieldBonus || 0 : 0;
        parts.push('持续 ' + Number((skill.duration + extra).toFixed(2)) + ' 秒');
      }
      if (skill.waterDashDist) parts.push('短跃 ' + skill.dashDist + ' · 远飞 ' + skill.waterDashDist);
      else if (skill.stoneReach) parts.push('越墙 ' + skill.dashDist + ' · 借石 ' + skill.stoneReach);
      else if (skill.coiledRange) parts.push('移动 ' + skill.range + ' · 盘尾 ' + skill.coiledRange);
      else if (skill.focus) parts.push('交点距离 ' + skill.focus);
      else if (skill.range) parts.push((skill.melee ? '攻击距离 ' : '射程 ') + skill.range);
      else if (skill.dashDist) parts.push((skill.wallPass ? '越墙 ' : '冲刺 ') + skill.dashDist);
      else if (!skill.duration) parts.push('半径 ' + (skill.pulseRadius || skill.radius || skill.teamRadius));
      if (skill.push && !skill.waterDashDist && !skill.coiledRange && !skill.stoneReach) parts.push((skill.kind === 'shadow_blast' ? '推拉 ' : skill.push < 0 ? '拉近 ' : '击退 ') + Math.abs(skill.push));
      stats.textContent = parts.join(' · ');
    }
    const copy = this._el('skill-copy');
    if (copy) copy.scrollTop = 0;
    stats?.setAttribute?.('data-basic', basic ? skill.name : '');
    if (details) details.textContent = keyLabel(basic ? skill.desc : skill.summary);
    const ultimate = skill.kind === 'ult';
    const growth = this._el('hero-spot-ult');
    const heading = this._el('hero-spot-heading');
    if (heading) heading.textContent = ultimate ? '大招效果、应对与成长' : '基础效果';
    if (growth) growth.hidden = !ultimate;
  }

  init({ heroIdx = DEFAULT_HERO_IDX, coreMod = 0 } = {}) {
    this._clearListeners();
    this.selectedHeroIdx = heroIdx;
    this.selectedCoreMod = Number.isInteger(coreMod) ? coreMod : 0;

    const orbWrap = this._el('hero-skill-orbs');
    if (orbWrap?.querySelectorAll) {
      const orbs = Array.from(orbWrap.querySelectorAll('.hero-skill-orb'));
      orbs.forEach((btn, idx) => {
        btn.onclick = () => this.setActiveSkillSlot(btn.dataset?.skillSlot);
        this._listen(btn, 'keydown', (e) => {
          let nextIdx = -1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % orbs.length;
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (idx - 1 + orbs.length) % orbs.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = orbs.length - 1;
          if (nextIdx < 0) return;
          e.preventDefault();
          const target = orbs[nextIdx];
          this.setActiveSkillSlot(target?.dataset?.skillSlot);
          target?.focus?.();
        });
      });
    }
    const modWrap = this._el('core-mod-bar');
    if (modWrap?.querySelectorAll) {
      const modBtns = Array.from(modWrap.querySelectorAll('.core-mod-btn'));
      modBtns.forEach((btn, idx) => {
        btn.onclick = () => this.onSelectCoreMod(Number(btn.dataset?.mod || 0), true);
        this._listen(btn, 'keydown', (e) => {
          let nextIdx = -1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % modBtns.length;
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (idx - 1 + modBtns.length) % modBtns.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = modBtns.length - 1;
          if (nextIdx < 0) return;
          e.preventDefault();
          const target = modBtns[nextIdx];
          this.onSelectCoreMod(Number(target?.dataset?.mod || 0), true);
          target?.focus?.();
        });
      });
    }

    this.renderRoster();
    const guide = this._el('controls-guide');
    if (guide) {
      this._cleanups.push(setupGuide(guide, () => this.selectedHeroIdx, idx => this.onSelectHero(idx, true)));
    }
    this.updateCoreModSelection(this.selectedCoreMod);
    this.updateHeroSelection(this.selectedHeroIdx);
    this.setActiveSkillSlot(0);
  }

  _clearListeners() {
    for (const off of this._cleanups) off();
    this._cleanups.length = 0;
  }

  destroy() {
    this._clearListeners();
  }

  updateCoreModSelection(modIdx = 0) {
    const count = CORE_MODULES?.length || 3;
    const resolved = Number.isInteger(modIdx) && modIdx >= 0 && modIdx < count ? modIdx : 0;
    this.selectedCoreMod = resolved;
    this.syncSkillDetails();
    const caption = this._el('core-desc');
    if (caption) caption.textContent = CORE_MODULES[resolved].desc;
    const modWrap = this._el('core-mod-bar');
    if (!modWrap?.querySelectorAll) return;
    modWrap.querySelectorAll('.core-mod-btn').forEach((btn) => {
      const mIdx = Number(btn.dataset?.mod);
      const on = mIdx === resolved;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
      btn.setAttribute('tabindex', on ? '0' : '-1');
    });
  }

  _getHeroWallInfo(hero) {
    const kit = hero ? getHeroKit(hero.idx) : [];
    const aa = hero?.attack;
    const isMelee = Boolean(aa?.melee);
    if (hero?.skill === 'sniper') return '借水越墙';
    const wallPass = Boolean(hero && (kit.some((s) => s.wallPass) || hero.skill === 'ghost'));
    const rangedWallPierce = Boolean(hero && ((!isMelee && hero.basicWallPierce) || kit.some((s) => s.wallPierce)));
    const meleePierce = Boolean(hero && isMelee && hero.basicWallPierce);
    if (wallPass && rangedWallPierce) return '穿墙弹 · 越墙';
    if (wallPass && meleePierce) return '隔墙近战 · 越墙';
    if (wallPass) return '可越墙';
    if (rangedWallPierce) return '穿墙弹道';
    if (meleePierce) return '隔墙近战';
    return '遇墙停下';
  }

  renderRoster() {
    const grid = this._el('hero-roster-grid');
    if (!grid) return;

    const { headers, buttons } = createHeroGrid(tag => this.doc.createElement(tag), idx => this.onSelectHero(idx, true));
    grid.replaceChildren(...headers, ...buttons);
    this.cards = buttons;
    this.refreshMastery();
  }

  refreshMastery() {
    showMastery(this.cards, this.career);
  }

  updateHeroSelection(heroIdx) {
    const valid = Number.isInteger(heroIdx) && heroIdx >= 0 && heroIdx < HERO_ROSTER.length;
    const resolvedIdx = valid ? heroIdx : DEFAULT_HERO_IDX;
    this.selectedHeroIdx = resolvedIdx;
    const hero = HERO_ROSTER[resolvedIdx] || DEFAULT_HERO_SKIN;

    const wrap = this._el('hero-roster-grid') || this._el('launch-swatches');
    const cards = wrap?.querySelectorAll ? wrap.querySelectorAll('.hero-card') : (wrap?.children || []);
    Array.from(cards).forEach((btn) => {
      const bIdx = Number(btn.dataset?.heroIdx);
      const sel = bIdx === resolvedIdx;
      btn.classList.toggle('selected', sel);
      btn.setAttribute('aria-checked', String(sel));
      btn.setAttribute('tabindex', sel ? '0' : '-1');
    });

    wrap?.querySelectorAll?.('[data-role]').forEach(label => {
      label.classList.toggle('chosen-role', label.dataset.role === hero.role);
    });
    const kit = getHeroKit(resolvedIdx);
    const aa = hero.attack;
    const setTxt = (id, v) => {
      const el = this._el(id);
      if (el && v != null) el.textContent = v;
    };

    const stage = this._el('hero-spotlight');
    stage?.style.setProperty('--portrait', portraitPosition(resolvedIdx));
    stage?.style.setProperty('--aura', hero.main);
    stage?.style.setProperty('--gleam', hero.light);
    const loadout = stage?.querySelector?.('.loadout');
    if (loadout) loadout.scrollTop = 0;
    const [chapter, tale] = BEAST_TALES[hero.skill];
    const story = '《' + chapter + '》' + tale;
    setTxt('beast-tale', story);
    const keys = usesTouch() ? '' : keyLabel(comboKeys(hero.skill));
    setTxt('lesson-keys', keys);
    const learn = this._el('learn-combo');
    const label = 'AI 演示特性 · ' + hero.name + ' · ' + FEATURES[hero.skill][0];
    this._el('learn-trait')?.setAttribute?.('title', label);
    this._el('learn-trait')?.setAttribute?.('aria-label', label);
    const action = '学连招 · 三套打法 · ' + hero.name + (keys ? ' · ' + keys : '') + ' · AI 示范和跟练';
    learn?.setAttribute?.('title', action);
    learn?.setAttribute?.('aria-label', action);
    setTxt('try-cue', keyLabel(OPENING_HINTS[hero.skill]));
    this._el('try-skill')?.setAttribute?.('aria-label', '试招 · ' + hero.name + ' · ' + keyLabel(OPENING_HINTS[hero.skill]));
    setTxt('hero-spot-lore', story);
    setTxt('hero-spot-name', hero.name);
    setTxt('hero-spot-role', hero.roleLabel);
    const reach = aa.melee ? '近战' : aa.range < 270 ? '短射程' : '远程';
    setTxt('hero-spot-range', reach);
    const difficulty = this._el('hero-difficulty');
    if (difficulty) {
      const { label, tip } = handlingHint(hero.skill);
      difficulty.textContent = label;
      difficulty.title = tip;
      difficulty.setAttribute('aria-label', label + ' · ' + tip);
    }
    setTxt('hero-spot-title', hero.title);
    setTxt('hero-spot-wall', this._getHeroWallInfo(hero));
    const ultimate = kit[2];
    setTxt('hero-spot-counter', '如何化解 · ' + ultimate.counter);
    setTxt('hero-spot-growth', '清兵、打野、破门、参战获得经验。' + ultimate.perLevel);
    for (const [tier, cue] of Object.entries(ultimate.milestones)) {
      setTxt('hero-spot-ms-' + tier, ((tier - 1) * 5 + 1) + ' 级 · ' + cue);
    }

    this.skills = [aa, ...kit];
    const ids = ['aa', 'q', 'e', 'f'];
    this.skills.forEach((skill, index) => {
      const id = 'hero-kit-' + ids[index];
      const attack = index === 0;
      drawEmblem(this._el('emblem-' + ids[index]), attack ? 'attack' : skill.id);
      setTxt('orb-label-' + ids[index], skill.name);
      const orb = this._el('hero-orb-' + ids[index]);
      orb?.setAttribute('aria-label', ['普攻', '技能一', '技能二', '大招'][index] + ' · ' + skill.name);
      setTxt(id + '-name', skill.name);
      setTxt(id + '-tag', attack ? reach : skill.tag);
      setTxt(id + '-desc', keyLabel(attack ? aa.tip : SKILL_TIPS[skill.id]));
    });
    this.syncSkillDetails();
  }
}
