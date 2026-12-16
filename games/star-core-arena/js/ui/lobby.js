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

const SVG_NS = 'http://www.w3.org/2000/svg';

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

  _svgEl(tag, attrs = null, children = null) {
    if (!this.doc?.createElementNS) return null;
    const el = this.doc.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) el.setAttribute(k, String(v));
      }
    }
    if (children && children.length > 0) {
      el.append(...children.filter(Boolean));
    }
    return el;
  }

  _normalizeSkillSlot(slot) {
    if (slot === 'aa') return 'aa';
    const n = Number(slot);
    return n === 1 || n === 2 ? String(n) : '0';
  }

  setActiveSkillSlot(slot = 0) {
    const key = this._normalizeSkillSlot(slot);
    this.activeSkillSlot = key === 'aa' ? 'aa' : Number(key);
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
    const spot = this._el('hero-spotlight');
    if (spot?.querySelectorAll) {
      spot.querySelectorAll('.hero-kit-row').forEach((row) => {
        row.onclick = () => this.setActiveSkillSlot(row.dataset?.skillSlot);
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

  _buildHeroCard(hero, idx, orderedIndices) {
    const sk = SKILL_TYPES[hero.skill] || {};
    const wall = this._getHeroWallInfo(hero);
    const btn = this.doc.createElement('button');
    btn.type = 'button';
    btn.className = 'hero-card' + (idx === this.selectedHeroIdx ? ' selected' : '');
    btn.dataset.heroIdx = String(idx);
    btn.style?.setProperty?.('--hero-col', hero.main);
    btn.style?.setProperty?.('--hero-glow', hero.glow);
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(idx === this.selectedHeroIdx));
    btn.setAttribute('tabindex', idx === this.selectedHeroIdx ? '0' : '-1');
    btn.setAttribute('aria-label', `选择英雄：${hero.name}（${sk.name || hero.skill} · ${wall.label}）`);

    const nodes = [];
    const selectedTag = this.doc.createElement('span');
    selectedTag.className = 'hero-card-selected-tag';
    selectedTag.setAttribute('aria-hidden', 'true');
    selectedTag.textContent = '出战';
    nodes.push(selectedTag);

    const m = this.getHeroMastery ? this.getHeroMastery(idx) : null;
    if (m && m.exp > 0) {
      const mTag = this.doc.createElement('span');
      mTag.className = 'hero-mastery-tag';
      mTag.title = `熟练度 ${m.title} (${m.exp} EXP)`;
      mTag.textContent = `Lv.${m.level}`;
      nodes.push(mTag);
    }

    const ring = this.doc.createElement('span');
    ring.className = 'hero-portrait-ring';
    ring.style?.setProperty?.('--hero-col', hero.main);

    const orb = this.doc.createElement('span');
    orb.className = 'hero-orb';
    orb.style.background = `radial-gradient(circle at 35% 35%, ${hero.light}, ${hero.main} 70%, ${hero.dark})`;
    orb.style.boxShadow = `0 0 12px ${hero.main}`;
    const eye = this.doc.createElement('span');
    eye.className = 'hero-orb-eye';
    orb.append(eye);

    const ultBadge = this.doc.createElement('span');
    ultBadge.className = 'hero-ult-badge';
    ultBadge.setAttribute('aria-hidden', 'true');
    ultBadge.textContent = sk.icon || '';
    ring.append(orb, ultBadge);
    nodes.push(ring);

    const nameEl = this.doc.createElement('strong');
    nameEl.className = 'hero-card-name';
    nameEl.textContent = hero.name;

    const metaEl = this.doc.createElement('span');
    metaEl.className = 'hero-card-meta';
    metaEl.textContent = sk.name || hero.title || '';

    const wallBadge = this.doc.createElement('span');
    wallBadge.className = `hero-card-wall${wall.cls ? ` ${wall.cls}` : ''}`;
    wallBadge.textContent = wall.short;

    nodes.push(nameEl, metaEl, wallBadge);

    if (typeof btn.replaceChildren === 'function') {
      btn.replaceChildren(...nodes);
    } else {
      btn.append(...nodes);
    }
    btn.onclick = () => this.onSelectHero(idx, true);

    this._listen(btn, 'keydown', (e) => {
      const order = orderedIndices();
      const pos = order.indexOf(idx);
      if (pos < 0 || order.length === 0) return;
      let nextPos = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextPos = (pos + 1) % order.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextPos = (pos - 1 + order.length) % order.length;
      else if (e.key === 'Home') nextPos = 0;
      else if (e.key === 'End') nextPos = order.length - 1;
      if (nextPos < 0) return;
      e.preventDefault();
      const targetIdx = order[nextPos];
      this.onSelectHero(targetIdx, true);
      const wrap = this._el('hero-roster-grid') || this._el('launch-swatches');
      const nextBtn = wrap?.querySelector?.(`.hero-card[data-hero-idx="${targetIdx}"]`);
      nextBtn?.focus?.();
    });
    return btn;
  }

  renderRoster() {
    const wrap = this._el('hero-roster-grid') || this._el('launch-swatches');
    if (!wrap || !this.doc?.createElement) return;
    wrap.dataset.filtered = 'false';

    const ordered = [];
    const getOrder = () => ordered;
    const cols = [];

    for (const roleId of ROLE_ORDER) {
      const roleMeta = SKILL_ROLES[roleId] || { name: roleId, icon: '', color: '#38bdf8' };
      const roleHp = ROLE_BASE_HP[roleId] || 158;
      const col = this.doc.createElement('div');
      col.className = 'hero-role-col';
      col.dataset.role = roleId;
      col.style?.setProperty?.('--role-col', roleMeta.color);

      const hdr = this.doc.createElement('div');
      hdr.className = 'hero-role-col-hdr';
      const mainSpan = this.doc.createElement('span');
      mainSpan.className = 'role-hdr-main';
      mainSpan.textContent = `${roleMeta.icon} ${roleMeta.name}`;
      const hpSpan = this.doc.createElement('span');
      hpSpan.className = 'role-hdr-hp';
      hpSpan.textContent = `${roleHp}血`;
      if (typeof hdr.replaceChildren === 'function') hdr.replaceChildren(mainSpan, hpSpan);
      else hdr.append(mainSpan, hpSpan);

      const list = this.doc.createElement('div');
      list.className = 'hero-role-col-cards';
      HERO_ROSTER.forEach((hero, idx) => {
        if (hero.role !== roleId) return;
        ordered.push(idx);
        list.appendChild(this._buildHeroCard(hero, idx, getOrder));
      });
      col.append(hdr, list);
      cols.push(col);
    }

    if (typeof wrap.replaceChildren === 'function') {
      wrap.replaceChildren(...cols);
    } else {
      wrap.textContent = '';
      wrap.append(...cols);
    }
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

    setTxt('launch-art-name', hero.name);
    setTxt('hero-spot-name', hero.name);
    setTxt('hero-spot-role', `${hero.roleIcon} ${hero.roleLabel}`);
    setTxt('hero-spot-title', hero.title || '');
    setTxt('hero-spot-hp', `❤️ ${baseHp} HP · +${HP_PER_LEVEL}/级`);
    setTxt('hero-spot-skill', `${sk.icon || ''} ${sk.name || ''}`);
    const wallEl = this._el('hero-spot-wall');
    if (wallEl) {
      wallEl.textContent = wall.label;
      wallEl.className = `hero-wall-badge${wall.cls ? ` ${wall.cls}` : ''}`;
    }
    setTxt('hero-spot-growth', sk.perLevel ? `📈 逐级：${sk.perLevel}` : '');
    setTxt('hero-spot-ms-2', sk.milestones?.[2] || '');
    setTxt('hero-spot-ms-3', sk.milestones?.[3] || '');
    setTxt('hero-spot-ms-4', sk.milestones?.[4] || '');
    setTxt('hero-spot-ms-5', sk.milestones?.[5] || '');

    if (aa) {
      setTxt('hero-orb-aa-icon', aa.icon || '✦');
      setTxt('hero-orb-aa-cd', `${aa.cd}s`);
      setTxt('hero-orb-aa-name', aa.name || '普攻');

      setTxt('hero-kit-aa-name', `普攻 · ${aa.icon || ''} ${aa.name}`);
      const aaTag = aa.melee ? (hero.basicWallPierce ? '近战 · 隔墙' : '近战三环') : hero.basicWallPierce ? '穿墙三环' : '墙体阻断';
      setTxt('hero-kit-aa-tag', aaTag);
      setTxt('hero-kit-aa-meta', `${aa.cd}s · 射程${aa.range}px · ${aa.dmg}伤`);
      setTxt('hero-kit-aa-desc', aa.desc || '');
    }

    if (kit && kit.length >= 3) {
      const qWall = kit[0].wallPass ? ' · 越墙' : kit[0].wallPierce ? ' · 穿墙' : '';
      const eWall = kit[1].wallPass ? ' · 越墙' : kit[1].wallPierce ? ' · 穿墙' : '';
      const fWall = hero.skill === 'sniper' ? ' · 穿墙' : hero.skill === 'ghost' ? ' · 越墙' : '';

      setTxt('hero-orb-q-icon', kit[0].icon || '✨');
      setTxt('hero-orb-q-cd', `${kit[0].cd}s`);
      setTxt('hero-orb-q-name', kit[0].name || '1技能');

      setTxt('hero-orb-e-icon', kit[1].icon || '✨');
      setTxt('hero-orb-e-cd', `${kit[1].cd}s`);
      setTxt('hero-orb-e-name', kit[1].name || '2技能');

      setTxt('hero-orb-f-icon', kit[2].icon || '✨');
      setTxt('hero-orb-f-cd', `${kit[2].cd}s`);
      setTxt('hero-orb-f-name', kit[2].name || '终极技');

      setTxt('hero-kit-q-name', `1技能 · ${kit[0].icon} ${kit[0].name}`);
      setTxt('hero-kit-q-tag', `${kit[0].tag || ''}${qWall}`);
      setTxt('hero-kit-q-meta', `${kit[0].cd}s · ${kit[0].rangeText || ''}`);
      setTxt('hero-kit-q-desc', kit[0].summary || '');

      setTxt('hero-kit-e-name', `2技能 · ${kit[1].icon} ${kit[1].name}`);
      setTxt('hero-kit-e-tag', `${kit[1].tag || ''}${eWall}`);
      setTxt('hero-kit-e-meta', `${kit[1].cd}s · ${kit[1].rangeText || ''}`);
      setTxt('hero-kit-e-desc', kit[1].summary || '');

      setTxt('hero-kit-f-name', `大招 · ${kit[2].icon} ${kit[2].name}`);
      setTxt('hero-kit-f-tag', `${kit[2].tag || ''}${fWall}`);
      setTxt('hero-kit-f-meta', `${kit[2].cd}s · ${kit[2].rangeText || ''}`);
      setTxt('hero-kit-f-desc', kit[2].summary || '');
    }

    this._el('hero-spotlight')?.style?.setProperty?.('--hero-col', hero.main);
    this._renderHeroShowcaseArt(hero);
  }

  _buildWeaponSvgNodes(skill, main, light, dark) {
    const el = (tag, attrs) => this._svgEl(tag, attrs);
    if (skill === 'barrage') {
      return [
        el('polygon', { points: '10,-16 32,-54 6,-44 -18,-20', fill: dark, stroke: main, 'stroke-width': 2.6 }),
        el('polygon', { points: '10,16 32,54 6,44 -18,20', fill: dark, stroke: main, 'stroke-width': 2.6 }),
        el('polyline', { points: '26,-47 4,0 26,47', fill: 'none', stroke: light, 'stroke-width': 2.2 }),
        el('polygon', { points: '68,0 44,-8 44,8', fill: light }),
      ];
    }
    if (skill === 'sniper') {
      return [
        el('polygon', { points: '14,-12 78,-6 78,-2 14,-3', fill: dark, stroke: main, 'stroke-width': 2.2 }),
        el('polygon', { points: '14,12 78,6 78,2 14,3', fill: dark, stroke: main, 'stroke-width': 2.2 }),
        el('line', { x1: 22, y1: 0, x2: 76, y2: 0, stroke: light, 'stroke-width': 3 }),
        el('polygon', { points: '-8,-24 -46,-48 -36,-18', fill: main, opacity: 0.9 }),
        el('polygon', { points: '-8,24 -46,48 -36,18', fill: main, opacity: 0.9 }),
      ];
    }
    if (skill === 'shield') {
      return [
        el('polygon', { points: '22,-20 8,-56 -32,-50 -46,-22', fill: dark, stroke: main, 'stroke-width': 3 }),
        el('polygon', { points: '22,20 8,56 -32,50 -46,22', fill: dark, stroke: main, 'stroke-width': 3 }),
        el('path', { d: 'M 38 -36 A 48 48 0 0 1 38 36', fill: 'none', stroke: light, 'stroke-width': 4.5, 'stroke-linecap': 'round' }),
      ];
    }
    if (skill === 'pulse') {
      return [
        el('polygon', { points: '16,-24 46,-40 16,-48 -32,-38 -20,-18', fill: dark, stroke: main, 'stroke-width': 2.6 }),
        el('polygon', { points: '16,24 46,40 16,48 -32,38 -20,18', fill: dark, stroke: main, 'stroke-width': 2.6 }),
        el('circle', { cx: -38, cy: 0, r: 11, fill: 'none', stroke: light, 'stroke-width': 3 }),
      ];
    }
    if (skill === 'ghost') {
      return [
        el('polygon', { points: '44,-16 8,-52 -56,-44 -22,-22', fill: light, stroke: main, 'stroke-width': 2.4 }),
        el('polygon', { points: '44,16 8,52 -56,44 -22,22', fill: light, stroke: main, 'stroke-width': 2.4 }),
        el('polygon', { points: '68,0 28,-14 28,14', fill: light }),
      ];
    }
    if (skill === 'decoy') {
      return [
        el('polygon', { points: '38,-14 0,-48 -58,-34 -24,-18', fill: dark, stroke: light, 'stroke-width': 2.2, 'stroke-dasharray': '5 3' }),
        el('polygon', { points: '38,14 0,48 -58,34 -24,18', fill: dark, stroke: light, 'stroke-width': 2.2, 'stroke-dasharray': '5 3' }),
        el('polygon', { points: '64,0 32,-10 32,10', fill: light }),
      ];
    }
    if (skill === 'frost') {
      return [
        el('polygon', { points: '18,-42 -6,-58 -44,-38 -16,-28', fill: light, stroke: main, 'stroke-width': 2.4 }),
        el('polygon', { points: '18,42 -6,58 -44,38 -16,28', fill: light, stroke: main, 'stroke-width': 2.4 }),
        el('polygon', { points: '64,0 44,-12 36,0 44,12', fill: '#ffffff', stroke: main, 'stroke-width': 2.2 }),
      ];
    }
    if (skill === 'blaze') {
      return [
        el('circle', { cx: 10, cy: -42, r: 12, fill: dark, stroke: main, 'stroke-width': 2.6 }),
        el('circle', { cx: 10, cy: 42, r: 12, fill: dark, stroke: main, 'stroke-width': 2.6 }),
        el('circle', { cx: 10, cy: -42, r: 5, fill: '#fde047' }),
        el('circle', { cx: 10, cy: 42, r: 5, fill: '#fde047' }),
        el('polygon', { points: '66,0 42,-11 38,0 42,11', fill: '#fef08a', stroke: main, 'stroke-width': 2 }),
      ];
    }
    if (skill === 'frenzy') {
      return [
        el('polyline', { points: '-18,-36 16,-48 34,-28', fill: 'none', stroke: light, 'stroke-width': 4 }),
        el('polyline', { points: '-18,36 16,48 34,28', fill: 'none', stroke: light, 'stroke-width': 4 }),
        el('polygon', { points: '56,0 30,-16 24,0 30,16', fill: main, stroke: light, 'stroke-width': 2 }),
      ];
    }
    return [
      el('path', { d: 'M -6 -50 A 50 50 0 1 0 -6 50', fill: 'none', stroke: light, 'stroke-width': 3.8, 'stroke-linecap': 'round' }),
      el('circle', { cx: 12, cy: -42, r: 11, fill: main, stroke: light, 'stroke-width': 2.2 }),
      el('circle', { cx: 12, cy: 42, r: 11, fill: main, stroke: light, 'stroke-width': 2.2 }),
    ];
  }

  _buildFxSvgNodes(skill, main, light) {
    const el = (tag, attrs, children) => this._svgEl(tag, attrs, children);
    if (skill === 'sniper') {
      return [
        el('line', { x1: 264, y1: 98, x2: 346, y2: 70, stroke: light, 'stroke-width': 2.4, 'stroke-dasharray': '9 5' }),
        el('circle', { cx: 322, cy: 78, r: 14, fill: 'none', stroke: main, 'stroke-width': 1.8 }),
        el('circle', { cx: 322, cy: 78, r: 3.5, fill: light }),
      ];
    }
    if (skill === 'barrage') {
      return [
        el('g', { stroke: light, 'stroke-width': 2.2, 'stroke-linecap': 'round' }, [
          el('line', { x1: 264, y1: 86, x2: 334, y2: 62 }),
          el('line', { x1: 268, y1: 100, x2: 344, y2: 90 }),
          el('line', { x1: 264, y1: 116, x2: 336, y2: 122 }),
        ]),
      ];
    }
    if (skill === 'frost') {
      return [el('circle', { cx: 200, cy: 120, r: 88, fill: 'none', stroke: light, 'stroke-width': 1.5, 'stroke-dasharray': '6 8', opacity: 0.55 })];
    }
    if (skill === 'blaze') {
      return [
        el('circle', { cx: 116, cy: 166, r: 11, fill: main, 'fill-opacity': 0.65, stroke: light, 'stroke-width': 1.8 }),
        el('circle', { cx: 304, cy: 156, r: 12, fill: main, 'fill-opacity': 0.7, stroke: '#fde047', 'stroke-width': 1.8 }),
      ];
    }
    if (skill === 'shield') {
      return [el('polygon', { points: '200,32 276,76 276,164 200,208 124,164 124,76', fill: 'none', stroke: light, 'stroke-width': 2.0, opacity: 0.62 })];
    }
    if (skill === 'pulse') {
      return [el('circle', { cx: 200, cy: 120, r: 86, fill: 'none', stroke: main, 'stroke-width': 2.2, opacity: 0.55 })];
    }
    if (skill === 'ghost') {
      return [el('path', { d: 'M98 158 Q144 106 184 126', fill: 'none', stroke: light, 'stroke-width': 7, 'stroke-linecap': 'round', opacity: 0.28 })];
    }
    if (skill === 'decoy') {
      return [el('polygon', { points: '304,96 292,84 274,88 280,96 274,104 292,108', fill: main, 'fill-opacity': 0.4, stroke: light, 'stroke-dasharray': '4 3', 'stroke-width': 1.5 })];
    }
    if (skill === 'frenzy') {
      return [
        el('g', { stroke: light, 'stroke-width': 2.4, fill: 'none', 'stroke-linecap': 'round' }, [
          el('polyline', { points: '282,88 298,96 282,104' }),
          el('polyline', { points: '302,88 318,96 302,104' }),
        ]),
      ];
    }
    return [el('circle', { cx: 200, cy: 120, r: 90, fill: 'none', stroke: main, 'stroke-width': 2, 'stroke-dasharray': '10 6', opacity: 0.65 })];
  }

  _renderHeroShowcaseArt(hero) {
    if (!this.doc || !hero) return;
    const setSvgAttr = (id, attr, val) => {
      const el = this._el(id);
      if (el && val) el.setAttribute(attr, val);
    };

    const main = hero.main || '#38bdf8';
    const light = hero.light || '#bae6fd';
    const dark = hero.headDark || hero.dark || '#0f172a';
    const visor = hero.eye || '#fde047';
    const role = hero.role || 'mage';
    const skill = hero.skill || '';

    setSvgAttr('hero-body-stop-start', 'stop-color', light);
    setSvgAttr('hero-body-stop-end', 'stop-color', dark);
    setSvgAttr('hero-head-stop-start', 'stop-color', light);
    setSvgAttr('hero-head-stop-end', 'stop-color', main);
    setSvgAttr('hero-glow-path', 'stroke', main);
    setSvgAttr('hero-ring-outer', 'stroke', main);
    setSvgAttr('hero-ring-inner', 'stroke', light);

    const scalesG = this._el('hero-body-scales');
    if (scalesG) {
      const hullPoints = role === 'warrior'
        ? '48,-14 48,14 22,38 -28,37 -44,18 -44,-18 -28,-37 22,-38'
        : role === 'assassin'
          ? '54,0 12,-32 -42,-24 -28,0 -42,24 12,32'
          : '52,0 20,-34 -28,-32 -42,0 -28,32 20,34';

      const group = this._svgEl('g', { transform: 'translate(200, 120) rotate(-18)' }, [
        this._svgEl('polygon', { points: '-32,-26 -68,-52 -54,-20', fill: main, 'fill-opacity': 0.45, stroke: light, 'stroke-width': 1.4 }),
        this._svgEl('polygon', { points: '-32,26 -68,52 -54,20', fill: main, 'fill-opacity': 0.45, stroke: light, 'stroke-width': 1.4 }),
        ...this._buildWeaponSvgNodes(skill, main, light, dark),
        this._svgEl('polygon', { points: hullPoints, fill: 'url(#hero-body)', stroke: light, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }),
        this._svgEl('polygon', { points: '30,0 6,-20 -22,-16 -27,0 -22,16 6,20', fill: '#09101f' }),
        this._svgEl('polyline', { points: '8,-14 24,0 8,14', fill: 'none', stroke: visor, 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
        this._svgEl('circle', { cx: -8, cy: 0, r: 7, fill: '#ffffff', stroke: light, 'stroke-width': 2 }),
      ]);
      if (group && typeof scalesG.replaceChildren === 'function') {
        scalesG.replaceChildren(group);
      } else if (typeof scalesG.replaceChildren === 'function') {
        scalesG.replaceChildren();
      } else {
        scalesG.textContent = '';
      }
    }

    const headG = this._el('hero-head-group');
    if (headG) {
      if (typeof headG.replaceChildren === 'function') headG.replaceChildren();
      else headG.textContent = '';
    }

    const fxG = this._el('hero-class-fx');
    if (fxG) {
      const nodes = this._buildFxSvgNodes(skill, main, light).filter(Boolean);
      if (typeof fxG.replaceChildren === 'function') {
        fxG.replaceChildren(...nodes);
      } else {
        fxG.textContent = '';
      }
    }
  }
}
