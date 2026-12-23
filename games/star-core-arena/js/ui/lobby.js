import { portraitPosition } from '../core/heroes.js';
import {
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  HP_PER_LEVEL,
  ROLE_BASE_HP,
  ROLE_BASIC_ATTACK,
  ROLE_ORDER,
  SKILL_ROLES,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
  getHeroKit,
} from '../core/constants.js';
import { BASIC_TIPS, PILOT_STYLES, SKILL_TIPS } from './pilot-tips.js';

// Mythology informs the characters. Skills and the contest at Kunlun are original.
export const BEAST_TALES = Object.freeze({
  frenzy: ['西山经', '女床山有五彩神鸟，见则天下安宁。'],
  sniper: ['南山经', '鹿吴山有角雕，鸣声如婴儿啼哭。'],
  shield: ['南山经', '杻阳山的旋龟，龟身、鸟首、蛇尾。'],
  ghost: ['西山经', '章莪山有兽如赤豹，五尾一角。'],
  frost: ['大荒北经', '应龙曾为黄帝蓄水，迎战蚩尤。'],
  blaze: ['西山经', '青羽白喙，独脚如鹤，出现时有火。'],
  pulse: ['大荒东经', '流波山有独足兽，声如雷霆。'],
  decoy: ['南山经', '青丘有狐，生有九尾，声如婴儿。'],
  barrage: ['西山经', '鱼身鸟翼，在夜里振翅飞行。'],
  greed: ['南山经', '白首赤尾，身如马，鸣声像歌谣。'],
});

// One row per five beasts. Positions are percentages of the free background space.
export { portraitPosition };

export class LobbyView {
  constructor(doc = typeof document !== 'undefined' ? document : null, opts = {}) {
    this.doc = doc;
    this.onSelectHero = opts.onSelectHero || (() => {});
    this.onSelectTeam = opts.onSelectTeam || (() => {});
    this.onSelectCoreMod = opts.onSelectCoreMod || (() => {});
    this.getHeroMastery = opts.getHeroMastery || null;
    this.selectedHeroIdx = DEFAULT_HERO_IDX;
    this.selectedTeam = TEAM_BLUE;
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
    const range = basic ? '射程 ' + skill.range : skill.rangeText;
    const stats = this._el('hero-spot-stats');
    const details = this._el('hero-spot-details');
    if (stats) stats.textContent = skill.name + ' · 间隔 ' + skill.cd + ' 秒 · ' + range;
    if (details) details.textContent = basic ? skill.desc : skill.summary;
  }

  init({ heroIdx = DEFAULT_HERO_IDX, team = TEAM_BLUE, coreMod = 0 } = {}) {
    this._clearListeners();
    this.selectedHeroIdx = heroIdx;
    this.selectedTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    this.selectedCoreMod = Number.isInteger(coreMod) ? coreMod : 0;

    const blueBtn = this._el('solo-team-blue');
    const redBtn = this._el('solo-team-red');
    if (blueBtn) blueBtn.onclick = () => this.onSelectTeam(TEAM_BLUE, true);
    if (redBtn) redBtn.onclick = () => this.onSelectTeam(TEAM_RED, true);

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
    const index = this._el('beast-index');
    if (index) {
      index.replaceChildren(...HERO_ROSTER.map(hero => {
        const [chapter, tale] = BEAST_TALES[hero.skill];
        const entry = this.doc.createElement('div');
        const name = this.doc.createElement('dt');
        const detail = this.doc.createElement('dd');
        name.textContent = hero.name;
        detail.textContent = '《' + chapter + '》' + tale;
        entry.append(name, detail);
        return entry;
      }));
    }
    this.updateTeamSelection(this.selectedTeam);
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
    const aa = hero ? ROLE_BASIC_ATTACK[hero.role] : null;
    const isMelee = Boolean(aa?.melee);
    const wallPass = Boolean(hero && (kit.some((s) => s.wallPass) || hero.skill === 'ghost'));
    const rangedWallPierce = Boolean(hero && ((!isMelee && hero.basicWallPierce) || kit.some((s) => s.wallPierce) || hero.skill === 'sniper'));
    const meleePierce = Boolean(hero && isMelee && hero.basicWallPierce);
    if (wallPass && rangedWallPierce) return { label: '⚡ 穿墙弹 · 越墙', short: '穿弹+越墙', cls: 'wall-dual' };
    if (wallPass && meleePierce) return { label: '⚔️ 隔墙近战 · 越墙', short: '隔墙+越墙', cls: 'wall-dual' };
    if (wallPass) return { label: '💨 可穿墙位移', short: '越墙位移', cls: 'wall-dash' };
    if (rangedWallPierce) return { label: '🎯 穿透弹道', short: '穿墙弹道', cls: '' };
    if (meleePierce) return { label: '⚔️ 隔墙近战', short: '隔墙近战', cls: '' };
    return { label: '🧱 墙体阻断', short: '常规阻断', cls: 'wall-blocked' };
  }

  renderRoster() {
    const grid = this._el('hero-roster-grid');
    if (!grid) return;

    const columns = ROLE_ORDER.map(role => HERO_ROSTER.filter(hero => hero.role === role));
    const cards = columns[0].flatMap((_, row) => columns.map(column => column[row]));
    const headers = ROLE_ORDER.map(role => {
      const label = this.doc.createElement('span');
      label.textContent = SKILL_ROLES[role].name;
      label.setAttribute('aria-hidden', 'true');
      return label;
    });
    const buttons = cards.map((hero, index) => {
      const btn = this.doc.createElement('button');
      btn.className = 'hero-card';
      btn.dataset.heroIdx = String(hero.idx);
      btn.style.setProperty('--portrait', portraitPosition(hero.idx));
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', hero.name + ' · ' + hero.roleLabel);
      const name = this.doc.createElement('strong');
      name.textContent = hero.name;
      btn.append(name);
      const mastery = this.getHeroMastery?.(hero.idx);
      if (mastery?.exp > 0) {
        const tag = this.doc.createElement('span');
        tag.textContent = 'Lv.' + mastery.level;
        tag.title = mastery.title + ' · ' + mastery.exp + ' EXP';
        btn.append(tag);
      }
      btn.onclick = () => this.onSelectHero(hero.idx, true);
      btn.onkeydown = e => {
        const offset = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns.length, ArrowUp: -columns.length };
        let next;
        if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = cards.length - 1;
        else if (Object.hasOwn(offset, e.key)) next = (index + offset[e.key] + cards.length) % cards.length;
        else return;
        e.preventDefault();
        this.onSelectHero(cards[next].idx, true);
        buttons[next].focus();
      };
      return btn;
    });
    grid.replaceChildren(...headers, ...buttons);
  }

  updateTeamSelection(team) {
    this.selectedTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    const blueBtn = this._el('solo-team-blue');
    const redBtn = this._el('solo-team-red');
    if (blueBtn) {
      blueBtn.classList.toggle('active', this.selectedTeam === TEAM_BLUE);
      blueBtn.setAttribute('aria-pressed', String(this.selectedTeam === TEAM_BLUE));
    }
    if (redBtn) {
      redBtn.classList.toggle('active', this.selectedTeam === TEAM_RED);
      redBtn.setAttribute('aria-pressed', String(this.selectedTeam === TEAM_RED));
    }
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

    const sk = SKILL_TYPES[hero.skill] || {};
    const kit = getHeroKit(resolvedIdx);
    const aa = ROLE_BASIC_ATTACK[hero.role] || ROLE_BASIC_ATTACK.mage;
    const baseHp = ROLE_BASE_HP[hero.role] || 158;
    const wall = this._getHeroWallInfo(hero);
    const setTxt = (id, v) => {
      const el = this._el(id);
      if (el && v != null) el.textContent = v;
    };

    this._el('hero-spotlight')?.style.setProperty('--portrait', portraitPosition(resolvedIdx));
    const [chapter, tale] = BEAST_TALES[hero.skill];
    setTxt('beast-tale', '《' + chapter + '》' + tale);
    setTxt('hero-spot-name', hero.name);
    setTxt('hero-spot-role', hero.roleLabel);
    setTxt('hero-spot-range', aa.melee ? '近战' : '远程');
    setTxt('hero-spot-title', PILOT_STYLES[hero.skill] || hero.title);
    setTxt('hero-spot-hp', `生命 ${baseHp} · 每级 +${HP_PER_LEVEL}`);
    const wallEl = this._el('hero-spot-wall');
    if (wallEl) {
      wallEl.textContent = wall.label.slice(wall.label.indexOf(' ') + 1);
      wallEl.className = `hero-wall-badge${wall.cls ? ` ${wall.cls}` : ''}`;
    }
    setTxt('hero-spot-growth', sk.perLevel ? `${sk.perLevel}` : '');
    setTxt('hero-spot-ms-2', sk.milestones?.[2] || '');
    setTxt('hero-spot-ms-3', sk.milestones?.[3] || '');
    setTxt('hero-spot-ms-4', sk.milestones?.[4] || '');
    setTxt('hero-spot-ms-5', sk.milestones?.[5] || '');

    this.skills = [aa, ...kit];
    const ids = ['aa', 'q', 'e', 'f'];
    this.skills.forEach((skill, index) => {
      const id = 'hero-kit-' + ids[index];
      const attack = index === 0;
      setTxt(id + '-name', skill.name);
      setTxt(id + '-tag', attack ? (aa.melee ? '近战' : '远程') : skill.tag);
      setTxt(id + '-desc', attack ? BASIC_TIPS[hero.role] : SKILL_TIPS[skill.id]);
    });
    this.syncSkillDetails();
  }
}
