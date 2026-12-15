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
  }

  _el(id) {
    return this.doc?.getElementById?.(id) || null;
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
      });
    }
    const spot = this._el('hero-spotlight');
    if (spot) {
      spot.dataset.activeSlot = key;
      const list = spot.querySelector?.('.hero-kit-list');
      if (list) {
        list.dataset.activeSlot = key;
        list.querySelectorAll?.('.hero-kit-row').forEach((row) => {
          row.classList.toggle('active', String(row.dataset?.skillSlot) === key);
        });
      }
    }
  }

  init({ heroIdx = DEFAULT_HERO_IDX, team = TEAM_BLUE, coreMod = 0 } = {}) {
    this.selectedHeroIdx = heroIdx;
    this.selectedTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    this.selectedCoreMod = Number.isInteger(coreMod) ? coreMod : 0;

    const blueBtn = this._el('solo-team-blue');
    const redBtn = this._el('solo-team-red');
    if (blueBtn) blueBtn.onclick = () => this.onSelectTeam(TEAM_BLUE, true);
    if (redBtn) redBtn.onclick = () => this.onSelectTeam(TEAM_RED, true);

    const orbWrap = this._el('hero-skill-orbs');
    if (orbWrap?.querySelectorAll) {
      orbWrap.querySelectorAll('.hero-skill-orb').forEach((btn) => {
        btn.onclick = () => this.setActiveSkillSlot(btn.dataset?.skillSlot);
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
      modWrap.querySelectorAll('.core-mod-btn').forEach((btn) => {
        btn.onclick = () => this.onSelectCoreMod(Number(btn.dataset?.mod || 0), true);
      });
    }

    this.renderRoster();
    this.updateTeamSelection(this.selectedTeam);
    this.updateCoreModSelection(this.selectedCoreMod);
    this.updateHeroSelection(this.selectedHeroIdx);
    this.setActiveSkillSlot(0);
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
    });
  }

  _getHeroWallInfo(hero) {
    const kit = hero ? getHeroKit(hero.idx) : [];
    const wallPass = Boolean(hero && (kit.some((s) => s.wallPass) || hero.skill === 'ghost'));
    const wallPierce = Boolean(hero && (hero.basicWallPierce || kit.some((s) => s.wallPierce) || hero.skill === 'sniper'));
    if (wallPass && wallPierce) return { label: '⚡ 穿墙弹 · 越墙', short: '穿弹+越墙', cls: 'wall-dual' };
    if (wallPass) return { label: '💨 可穿墙位移', short: '越墙位移', cls: 'wall-dash' };
    if (wallPierce) return { label: '🎯 穿透弹道', short: '穿墙弹道', cls: '' };
    return { label: '🧱 墙体阻断', short: '常规阻断', cls: 'wall-blocked' };
  }

  _buildHeroCard(hero, idx) {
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
    btn.setAttribute('aria-label', `选择英雄：${hero.name}（${sk.name || hero.skill} · ${wall.label}）`);
    const m = this.getHeroMastery ? this.getHeroMastery(idx) : null;
    const masteryHtml = m && m.exp > 0
      ? `<span class="hero-mastery-tag" title="熟练度 ${m.title} (${m.exp} EXP)">Lv.${m.level}</span>`
      : '';
    btn.innerHTML =
      `<span class="hero-card-selected-tag" aria-hidden="true">出战</span>` +
      masteryHtml +
      `<span class="hero-portrait-ring" style="--hero-col:${hero.main}">` +
      `<span class="hero-orb" style="background:radial-gradient(circle at 35% 35%, ${hero.light}, ${hero.main} 70%, ${hero.dark});box-shadow:0 0 12px ${hero.main}"><span class="hero-orb-eye"></span></span>` +
      `<span class="hero-ult-badge" aria-hidden="true">${sk.icon || ''}</span>` +
      `</span>` +
      `<strong class="hero-card-name">${hero.name}</strong>` +
      `<span class="hero-card-meta">${sk.name || hero.title || ''}</span>` +
      `<span class="hero-card-wall ${wall.cls}">${wall.short}</span>`;
    btn.onclick = () => this.onSelectHero(idx, true);
    return btn;
  }

  renderRoster() {
    const wrap = this._el('hero-roster-grid') || this._el('launch-swatches');
    if (!wrap || !this.doc?.createElement) return;
    wrap.innerHTML = '';
    wrap.dataset.filtered = 'false';

    for (const roleId of ROLE_ORDER) {
      const roleMeta = SKILL_ROLES[roleId] || { name: roleId, icon: '', color: '#38bdf8' };
      const roleHp = ROLE_BASE_HP[roleId] || 158;
      const col = this.doc.createElement('div');
      col.className = 'hero-role-col';
      col.dataset.role = roleId;
      col.style?.setProperty?.('--role-col', roleMeta.color);

      const hdr = this.doc.createElement('div');
      hdr.className = 'hero-role-col-hdr';
      hdr.innerHTML = `<span class="role-hdr-main">${roleMeta.icon} ${roleMeta.name}</span><span class="role-hdr-hp">${roleHp}血</span>`;
      col.appendChild(hdr);

      const list = this.doc.createElement('div');
      list.className = 'hero-role-col-cards';
      HERO_ROSTER.forEach((hero, idx) => {
        if (hero.role !== roleId) return;
        list.appendChild(this._buildHeroCard(hero, idx));
      });
      col.appendChild(list);
      wrap.appendChild(col);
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
      const aaTag = aa.melee ? '近战三环' : hero.basicWallPierce ? '穿墙三环' : '墙体阻断';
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
      let weaponSvg = '';
      if (skill === 'barrage') {
        weaponSvg =
          `<polygon points="10,-16 32,-54 6,-44 -18,-20" fill="${dark}" stroke="${main}" stroke-width="2.6"/>` +
          `<polygon points="10,16 32,54 6,44 -18,20" fill="${dark}" stroke="${main}" stroke-width="2.6"/>` +
          `<polyline points="26,-47 4,0 26,47" fill="none" stroke="${light}" stroke-width="2.2"/>` +
          `<polygon points="68,0 44,-8 44,8" fill="${light}"/>`;
      } else if (skill === 'sniper') {
        weaponSvg =
          `<polygon points="14,-12 78,-6 78,-2 14,-3" fill="${dark}" stroke="${main}" stroke-width="2.2"/>` +
          `<polygon points="14,12 78,6 78,2 14,3" fill="${dark}" stroke="${main}" stroke-width="2.2"/>` +
          `<line x1="22" y1="0" x2="76" y2="0" stroke="${light}" stroke-width="3"/>` +
          `<polygon points="-8,-24 -46,-48 -36,-18" fill="${main}" opacity="0.9"/>` +
          `<polygon points="-8,24 -46,48 -36,18" fill="${main}" opacity="0.9"/>`;
      } else if (skill === 'shield') {
        weaponSvg =
          `<polygon points="22,-20 8,-56 -32,-50 -46,-22" fill="${dark}" stroke="${main}" stroke-width="3"/>` +
          `<polygon points="22,20 8,56 -32,50 -46,22" fill="${dark}" stroke="${main}" stroke-width="3"/>` +
          `<path d="M 38 -36 A 48 48 0 0 1 38 36" fill="none" stroke="${light}" stroke-width="4.5" stroke-linecap="round"/>`;
      } else if (skill === 'pulse') {
        weaponSvg =
          `<polygon points="16,-24 46,-40 16,-48 -32,-38 -20,-18" fill="${dark}" stroke="${main}" stroke-width="2.6"/>` +
          `<polygon points="16,24 46,40 16,48 -32,38 -20,18" fill="${dark}" stroke="${main}" stroke-width="2.6"/>` +
          `<circle cx="-38" cy="0" r="11" fill="none" stroke="${light}" stroke-width="3"/>`;
      } else if (skill === 'ghost') {
        weaponSvg =
          `<polygon points="44,-16 8,-52 -56,-44 -22,-22" fill="${light}" stroke="${main}" stroke-width="2.4"/>` +
          `<polygon points="44,16 8,52 -56,44 -22,22" fill="${light}" stroke="${main}" stroke-width="2.4"/>` +
          `<polygon points="68,0 28,-14 28,14" fill="${light}"/>`;
      } else if (skill === 'decoy') {
        weaponSvg =
          `<polygon points="38,-14 0,-48 -58,-34 -24,-18" fill="${dark}" stroke="${light}" stroke-width="2.2" stroke-dasharray="5 3"/>` +
          `<polygon points="38,14 0,48 -58,34 -24,18" fill="${dark}" stroke="${light}" stroke-width="2.2" stroke-dasharray="5 3"/>` +
          `<polygon points="64,0 32,-10 32,10" fill="${light}"/>`;
      } else if (skill === 'frost') {
        weaponSvg =
          `<polygon points="18,-42 -6,-58 -44,-38 -16,-28" fill="${light}" stroke="${main}" stroke-width="2.4"/>` +
          `<polygon points="18,42 -6,58 -44,38 -16,28" fill="${light}" stroke="${main}" stroke-width="2.4"/>` +
          `<polygon points="64,0 44,-12 36,0 44,12" fill="#ffffff" stroke="${main}" stroke-width="2.2"/>`;
      } else if (skill === 'blaze') {
        weaponSvg =
          `<circle cx="10" cy="-42" r="12" fill="${dark}" stroke="${main}" stroke-width="2.6"/>` +
          `<circle cx="10" cy="42" r="12" fill="${dark}" stroke="${main}" stroke-width="2.6"/>` +
          `<circle cx="10" cy="-42" r="5" fill="#fde047"/>` +
          `<circle cx="10" cy="42" r="5" fill="#fde047"/>` +
          `<polygon points="66,0 42,-11 38,0 42,11" fill="#fef08a" stroke="${main}" stroke-width="2"/>`;
      } else if (skill === 'frenzy') {
        weaponSvg =
          `<polyline points="-18,-36 16,-48 34,-28" fill="none" stroke="${light}" stroke-width="4"/>` +
          `<polyline points="-18,36 16,48 34,28" fill="none" stroke="${light}" stroke-width="4"/>` +
          `<polygon points="56,0 30,-16 24,0 30,16" fill="${main}" stroke="${light}" stroke-width="2"/>`;
      } else {
        weaponSvg =
          `<path d="M -6 -50 A 50 50 0 1 0 -6 50" fill="none" stroke="${light}" stroke-width="3.8" stroke-linecap="round"/>` +
          `<circle cx="12" cy="-42" r="11" fill="${main}" stroke="${light}" stroke-width="2.2"/>` +
          `<circle cx="12" cy="42" r="11" fill="${main}" stroke="${light}" stroke-width="2.2"/>`;
      }

      const hullPoints = role === 'warrior'
        ? '48,-14 48,14 22,38 -28,37 -44,18 -44,-18 -28,-37 22,-38'
        : role === 'assassin'
          ? '54,0 12,-32 -42,-24 -28,0 -42,24 12,32'
          : '52,0 20,-34 -28,-32 -42,0 -28,32 20,34';

      scalesG.innerHTML =
        `<g transform="translate(200, 120) rotate(-18)">` +
        `<polygon points="-32,-26 -68,-52 -54,-20" fill="${main}" fill-opacity="0.45" stroke="${light}" stroke-width="1.4"/>` +
        `<polygon points="-32,26 -68,52 -54,20" fill="${main}" fill-opacity="0.45" stroke="${light}" stroke-width="1.4"/>` +
        weaponSvg +
        `<polygon points="${hullPoints}" fill="url(#hero-body)" stroke="${light}" stroke-width="2.6" stroke-linejoin="round"/>` +
        `<polygon points="30,0 6,-20 -22,-16 -27,0 -22,16 6,20" fill="#09101f"/>` +
        `<polyline points="8,-14 24,0 8,14" fill="none" stroke="${visor}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="-8" cy="0" r="7" fill="#ffffff" stroke="${light}" stroke-width="2"/>` +
        `</g>`;
    }

    const headG = this._el('hero-head-group');
    if (headG) headG.innerHTML = '';

    const fxG = this._el('hero-class-fx');
    if (fxG) {
      let svg = '';
      if (skill === 'sniper') {
        svg = `<line x1="264" y1="98" x2="346" y2="70" stroke="${light}" stroke-width="2.4" stroke-dasharray="9 5"/><circle cx="322" cy="78" r="14" fill="none" stroke="${main}" stroke-width="1.8"/><circle cx="322" cy="78" r="3.5" fill="${light}"/>`;
      } else if (skill === 'barrage') {
        svg = `<g stroke="${light}" stroke-width="2.2" stroke-linecap="round"><line x1="264" y1="86" x2="334" y2="62"/><line x1="268" y1="100" x2="344" y2="90"/><line x1="264" y1="116" x2="336" y2="122"/></g>`;
      } else if (skill === 'frost') {
        svg = `<circle cx="200" cy="120" r="88" fill="none" stroke="${light}" stroke-width="1.5" stroke-dasharray="6 8" opacity="0.55"/>`;
      } else if (skill === 'blaze') {
        svg = `<circle cx="116" cy="166" r="11" fill="${main}" fill-opacity="0.65" stroke="${light}" stroke-width="1.8"/><circle cx="304" cy="156" r="12" fill="${main}" fill-opacity="0.7" stroke="#fde047" stroke-width="1.8"/>`;
      } else if (skill === 'shield') {
        svg = `<polygon points="200,32 276,76 276,164 200,208 124,164 124,76" fill="none" stroke="${light}" stroke-width="2.0" opacity="0.62"/>`;
      } else if (skill === 'pulse') {
        svg = `<circle cx="200" cy="120" r="86" fill="none" stroke="${main}" stroke-width="2.2" opacity="0.55"/>`;
      } else if (skill === 'ghost') {
        svg = `<path d="M98 158 Q144 106 184 126" fill="none" stroke="${light}" stroke-width="7" stroke-linecap="round" opacity="0.28"/>`;
      } else if (skill === 'decoy') {
        svg = `<polygon points="304,96 292,84 274,88 280,96 274,104 292,108" fill="${main}" fill-opacity="0.4" stroke="${light}" stroke-dasharray="4 3" stroke-width="1.5"/>`;
      } else if (skill === 'frenzy') {
        svg = `<g stroke="${light}" stroke-width="2.4" fill="none" stroke-linecap="round"><polyline points="282,88 298,96 282,104"/><polyline points="302,88 318,96 302,104"/></g>`;
      } else {
        svg = `<circle cx="200" cy="120" r="90" fill="none" stroke="${main}" stroke-width="2" stroke-dasharray="10 6" opacity="0.65"/>`;
      }
      fxG.innerHTML = svg;
    }
  }
}
