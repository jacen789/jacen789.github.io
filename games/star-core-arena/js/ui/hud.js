import {
  AI_STANCE_LABELS,
  ARENA_BASES,
  CAMERA_VIEW_MODES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  MAX_SNAKE_LENGTH,
  ROLE_BASIC_ATTACK,
  SKILL_CONFIG,
  SKILL_Q_COOLDOWN,
  SKILL_TYPES,
  SPEED_LEVELS,
  TEAM_BLUE,
  TEAM_RED,
  WIN_KILLS,
  getHeroKit,
  getHeroMaxHp,
} from '../core/constants.js';
import { escapeHtml } from '../core/math.js';
import { getLengthTier } from '../core/roster.js';
import { getTeamBase, isBaseShielded } from '../engine/objectives.js';
import { getHeroSkillUltCooldown, getSnakeLength } from '../engine/unit.js';

export class HudView {
  constructor(doc = typeof document !== 'undefined' ? document : null) {
    this.doc = doc;
    this.leaderboardExpanded = false;
    this._cache = {
      teamScore: null,
      blueBaseHp: null,
      blueBasePct: null,
      blueBaseShield: null,
      blueBaseAtk: null,
      redBaseHp: null,
      redBasePct: null,
      redBaseShield: null,
      redBaseAtk: null,
      goalHint: null,
      score: null,
      length: null,
      decay: null,
      best: null,
      warn: null,
      hp: null,
      hpPct: null,
      hpCol: null,
      hpState: null,
      dead: null,
      recovering: null,
      heroDot: null,
      tierLabel: null,
      snakeName: null,
      aiVisible: null,
      aiReason: null,
      aiStance: null,
      sideSlays: null,
      sideLevel: null,
      sideLength: null,
      sideMaxChain: null,
      lbHtml: null,
      lbScore: null,
      lbExpanded: null,
      skillKeys: [],
      skillStatuses: [],
      skillFlags: [],
      skillDashes: [],
      recoverStatus: null,
      recoverFlags: null,
      recoverDash: null,
      attackKey: null,
      attackCombo: null,
      attackFlags: null,
      attackDash: null,
    };
    this._refreshRefs();
  }

  _el(id) {
    return this.doc?.getElementById?.(id) || null;
  }

  _qs(sel) {
    return this.doc?.querySelector?.(sel) || null;
  }

  _refreshRefs() {
    if (!this.doc) return;
    this.shell = this._qs('.app-shell');
    this.elTeamScore = this._el('hud-team-score');
    this.elBlueBaseBar = this._el('hud-blue-base-bar');
    this.elBlueBaseFill = this._el('hud-blue-base-fill');
    this.elBlueBaseHp = this._el('hud-blue-base-hp');
    this.elRedBaseBar = this._el('hud-red-base-bar');
    this.elRedBaseFill = this._el('hud-red-base-fill');
    this.elRedBaseHp = this._el('hud-red-base-hp');
    this.elHeroBar = this._el('hud-hero-bar');
    this.elHeroDot = this._el('hud-hero-dot');
    this.elTierBadge = this._el('hud-tier-badge');
    this.elRecoverTag = this._el('hud-recover-tag');
    this.elHpText = this._el('hud-hp-text');
    this.elHpFill = this._el('hud-hp-fill');
    this.elPillSlays = this._el('pill-slays');
    this.elScore = this._el('hud-score');
    this.elDecay = this._el('hud-decay');
    this.elBest = this._el('hud-best');
    this.elLength = this._el('hud-length');
    this.elSnakeName = this._el('hud-snake-name');
    this.elWakeStatus = this._el('wake-status');
    this.elKillFeed = this._el('hud-kill-feed');
    this.elAiStatus = this._el('hud-ai-status');
    this.elAiReason = this._el('hud-ai-reason');
    this.elBtnAiStance = this._el('btn-ai-stance');
    this._killFeedItems = [];

    this.elBtnLeaveDuel = this._el('btn-leave-duel');
    this.elBtnPause = this._el('btn-pause');
    this.elBtnAI = this._el('btn-ai');
    this.elBtnCamMode = this._el('btn-cam-mode');
    this.elBtnSpeed = this._el('btn-speed');
    this.elBtnSound = this._el('btn-sound');
    this.elBtnBgm = this._el('btn-bgm');

    this.elOvStart = this._el('overlay-start');
    this.elOvPause = this._el('overlay-pause');
    this.elPauseText = this._qs('.pause-pill-text');
    this.elOvOver = this._el('overlay-gameover');
    this.elOverReason = this._el('gameover-reason');
    this.elOverEyebrow = this._qs('#overlay-gameover .panel-eyebrow');
    this.elOverHeading = this._qs('#overlay-gameover h2');
    this.elGoTeamSummary = this._el('go-team-summary');
    this.elGoScore = this._el('go-score');
    this.elGoLength = this._el('go-length');
    this.elGoSlays = this._el('go-slays');
    this.elGoChain = this._el('go-chain');
    this.elGoMvpTable = this._el('go-mvp-table');
    this.elGoNewBest = this._el('go-new-best');

    this.elLeaderboard = this._el('arena-leaderboard');
    this.elLbTeamScore = this._el('lb-team-score');
    this.elLbToggle = this._el('btn-lb-toggle');
    this.elLbBody = this._el('lb-body');

    this.recoverSlot = {
      btn: this._el('btn-recover'),
      status: this._el('recover-status'),
      ring: this._el('recover-ring-fill'),
    };

    const attackPipsWrap = this._el('attack-pips');
    this.attackSlot = {
      btn: this._el('btn-attack'),
      icon: this._el('attack-icon'),
      title: this._el('attack-title'),
      ring: this._el('attack-ring-fill'),
      pips: attackPipsWrap ? Array.from(attackPipsWrap.querySelectorAll('.aa-combo-pip')) : [],
    };

    this.skillSlots = [
      {
        slot: 0,
        btn: this._el('btn-skill-1'),
        icon: this._el('skill1-icon'),
        title: this._el('skill1-title'),
        status: this._el('skill1-status'),
        ring: this._el('skill1-ring-fill'),
      },
      {
        slot: 1,
        btn: this._el('btn-skill-2'),
        icon: this._el('skill2-icon'),
        title: this._el('skill2-title'),
        status: this._el('skill2-status'),
        ring: this._el('skill2-ring-fill'),
      },
      {
        slot: 2,
        btn: this._el('btn-phase'),
        icon: this._el('phase-icon'),
        title: this._el('phase-title'),
        status: this._el('phase-status'),
        ring: this._el('phase-ring-fill'),
      },
    ];
  }

  _setBtnIconLabel(btn, icon, label) {
    if (!btn) return;
    const span = btn.querySelector?.('.btn-label');
    if (span) {
      const firstNode = btn.firstChild;
      if (firstNode && firstNode.nodeType === 3) firstNode.nodeValue = icon;
      else if (this.doc?.createTextNode) btn.insertBefore(this.doc.createTextNode(icon), span);
      span.textContent = ` ${label}`;
    } else {
      btn.textContent = `${icon} ${label}`;
    }
  }

  setWakeStatus(status, visible = false) {
    if (!this.elWakeStatus) return;
    const key = `${status}:${visible ? 1 : 0}`;
    if (this._cache.wakeKey === key) return;
    this._cache.wakeKey = key;
    const labels = {
      active: 'AI代打 · 常亮',
      pending: 'AI代打 · 申请常亮',
      unsupported: 'AI代打中',
      unavailable: 'AI代打中',
    };
    this.elWakeStatus.hidden = !visible;
    this.elWakeStatus.textContent = labels[status] || 'AI代打';
    this.elWakeStatus.title = status === 'active'
      ? 'AI 代打期间保持亮屏，手动操作或暂停后自动恢复'
      : 'AI 代打托管中，触碰摇杆即可随时手动接管';
  }

  syncToolbar({ state, aiEnabled, speedIdx, soundEnabled, bgmEnabled, duelMode, cameraMode } = {}) {
    if (this.shell) {
      if (state) this.shell.dataset.state = state;
      this.shell.dataset.duel = duelMode ? 'true' : 'false';
      if (cameraMode) this.shell.dataset.camMode = cameraMode;
    }
    if (this.elBtnLeaveDuel) {
      this.elBtnLeaveDuel.hidden = !duelMode;
    }
    const paused = state === 'paused';
    if (this.elBtnPause) {
      this.elBtnPause.classList.toggle('pause-active', paused);
      this._setBtnIconLabel(this.elBtnPause, paused ? '▶' : '⏸', paused ? '继续' : '暂停');
    }
    if (this.elBtnAI) {
      this.elBtnAI.classList.toggle('active', Boolean(aiEnabled));
      this._setBtnIconLabel(this.elBtnAI, '🤖', aiEnabled ? '代打中' : 'AI代打');
    }
    if (this.elBtnCamMode) {
      const modeId = cameraMode || 'standard';
      const modeCfg = CAMERA_VIEW_MODES.find((m) => m.id === modeId);
      const icon = modeId === 'wide' ? '🔭' : modeId === 'standard' ? '🎯' : '👁️';
      const label = modeCfg?.shortLabel || '防遮挡';
      this.elBtnCamMode.classList.toggle('cam-clear', modeId !== 'standard');
      this._setBtnIconLabel(this.elBtnCamMode, icon, label);
    }
    if (this.elBtnSpeed) {
      this.elBtnSpeed.hidden = Boolean(duelMode);
      const mult = SPEED_LEVELS[speedIdx] ?? 1.0;
      this._setBtnIconLabel(this.elBtnSpeed, '⚡', `${mult}×`);
    }
    if (this.elBtnSound) {
      this._setBtnIconLabel(this.elBtnSound, soundEnabled ? '🔊' : '🔇', soundEnabled ? '音效' : '静音');
    }
    if (this.elBtnBgm) {
      const on = bgmEnabled !== false;
      this.elBtnBgm.classList.toggle('muted', !on);
      this._setBtnIconLabel(this.elBtnBgm, on ? '🎵' : '🔕', '音乐');
    }
  }

  syncPauseOverlay(paused, isMultiplayer = false, winKills = WIN_KILLS) {
    if (this.elOvPause) {
      this.elOvPause.classList.toggle('visible', Boolean(paused));
    }
    if (this.elPauseText) {
      this.elPauseText.textContent = isMultiplayer
        ? '对局已暂停 · 双方同步，点击继续'
        : '已暂停 · 攻陷敌方基地获胜 · 阵亡泉水计时复活';
    }
  }

  hideOverlays() {
    this.elOvStart?.classList?.remove?.('visible');
    this.elOvPause?.classList?.remove?.('visible');
    this.elOvOver?.classList?.remove?.('visible');
  }

  showStartOverlay() {
    this.elOvStart?.classList?.add?.('visible');
    this.elOvPause?.classList?.remove?.('visible');
    this.elOvOver?.classList?.remove?.('visible');
  }

  showGameOver(world, bestKills = 0, isNewBest = false) {
    if (!world || !this.elOvOver) return;
    const victory = Boolean(world.gameoverVictory);
    const reason = world.gameoverReason || '对局结束';
    const local = world.getLocalSnake?.();
    const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
    const tk = Array.isArray(world.teamKills) ? world.teamKills : [0, 0];
    const bK = tk[0] || 0;
    const rK = tk[1] || 0;
    const blueBase = getTeamBase(world, TEAM_BLUE);
    const redBase = getTeamBase(world, TEAM_RED);
    const bHp = Math.max(0, Math.ceil(blueBase?.hp ?? 0));
    const rHp = Math.max(0, Math.ceil(redBase?.hp ?? 0));
    const len = local ? Math.max(getSnakeLength(local), local.maxLen || 5) : 5;
    const kills = local?.kills || 0;
    const deaths = local?.deaths || 0;
    const assists = local?.assists || 0;

    if (this.elOverReason) {
      this.elOverReason.textContent = victory ? `🏆 胜利 · ${reason}` : `💥 战败 · ${reason}`;
      this.elOverReason.classList.toggle('danger', !victory);
    }
    if (this.elOverEyebrow) {
      this.elOverEyebrow.textContent = victory ? '5v5 峡谷大捷' : '5v5 峡谷结算';
    }
    if (this.elOverHeading) {
      this.elOverHeading.textContent = victory
        ? '敌方基地水晶已毁！团队大捷。'
        : '我方基地水晶被攻破，重整旗鼓再来一局！';
    }
    if (this.elGoScore) this.elGoScore.textContent = `🔵 ${bK} : ${rK} 🔴`;
    if (this.elGoSlays) this.elGoSlays.textContent = `${kills}/${deaths}/${assists}`;
    if (this.elGoLength) this.elGoLength.textContent = String(len);
    if (this.elGoChain) this.elGoChain.textContent = `×${world.maxCombo || 0}`;
    if (this.elGoMvpTable) {
      const entries = world.getLeaderboardEntries?.() || [];
      this.elGoMvpTable.innerHTML = entries.map((e) => {
        const badge = e.mvpBadge === 'MVP'
          ? '<span class="mvp-tag">MVP</span>'
          : e.mvpBadge === 'SVP'
            ? '<span class="svp-tag">SVP</span>'
            : '';
        return (
          `<div class="go-mvp-row${e.isSelf ? ' is-self' : ''}">` +
          `<span class="go-mvp-hero"><span class="lb-dot" style="background:${e.color}"></span><span>${e.team === TEAM_RED ? '🔴' : '🔵'} ${e.icon}${escapeHtml(e.name)}</span>${badge}</span>` +
          `<span class="go-mvp-kda">${e.kills}/${e.deaths}/${e.assists || 0}</span>` +
          `<span class="go-mvp-dmg">${Math.round(e.damageDealt || 0)}伤</span>` +
          `</div>`
        );
      }).join('');
    }
    if (this.elGoTeamSummary) {
      const myBaseHp = myTeam === TEAM_BLUE ? bHp : rHp;
      const oppBaseHp = myTeam === TEAM_BLUE ? rHp : bHp;
      const teamLabel = myTeam === TEAM_BLUE ? '🔵 蓝队' : '🔴 红队';
      this.elGoTeamSummary.textContent = `我方${teamLabel}基地剩余 ${myBaseHp} HP vs 敌方基地 ${oppBaseHp} HP · 总击杀 🔵 ${bK} : ${rK} 🔴（攻陷敌方基地获胜）`;
    }
    if (this.elGoNewBest) {
      this.elGoNewBest.classList.remove('ai-note');
      if (isNewBest) {
        this.elGoNewBest.textContent = `🏆 刷新个人最高击杀记录 (${bestKills})！`;
        this.elGoNewBest.classList.remove('hidden');
      } else {
        this.elGoNewBest.classList.add('hidden');
      }
    }
    this.elOvOver.classList.add('visible');
  }

  _syncBaseCrystalBars(world) {
    const c = this._cache;
    const defaultMax = ARENA_BASES?.[0]?.maxHp || 2400;
    const blueBase = getTeamBase(world, TEAM_BLUE);
    const redBase = getTeamBase(world, TEAM_RED);
    const bMax = blueBase?.maxHp || defaultMax;
    const rMax = redBase?.maxHp || defaultMax;
    const bHp = blueBase ? Math.max(0, Math.ceil(blueBase.hp || 0)) : bMax;
    const rHp = redBase ? Math.max(0, Math.ceil(redBase.hp || 0)) : rMax;
    const bPct = `${Math.max(0, Math.min(100, (bHp / Math.max(1, bMax)) * 100)).toFixed(1)}%`;
    const rPct = `${Math.max(0, Math.min(100, (rHp / Math.max(1, rMax)) * 100)).toFixed(1)}%`;
    const bShield = isBaseShielded(world, TEAM_BLUE);
    const rShield = isBaseShielded(world, TEAM_RED);
    const bAtk = Boolean(blueBase && !blueBase.destroyed && ((blueBase.hitFlashTimer || 0) > 0 || (blueBase.underAttackCd || 0) > 5.5));
    const rAtk = Boolean(redBase && !redBase.destroyed && ((redBase.hitFlashTimer || 0) > 0 || (redBase.underAttackCd || 0) > 5.5));
    const bTxt = bShield ? `🛡${bHp}` : `${bHp}`;
    const rTxt = rShield ? `🛡${rHp}` : `${rHp}`;

    if (this.elBlueBaseHp && c.blueBaseHp !== bTxt) {
      c.blueBaseHp = bTxt;
      this.elBlueBaseHp.textContent = bTxt;
    }
    if (this.elBlueBaseFill && c.blueBasePct !== bPct) {
      c.blueBasePct = bPct;
      this.elBlueBaseFill.style.width = bPct;
    }
    if (this.elBlueBaseBar) {
      if (c.blueBaseShield !== bShield) {
        c.blueBaseShield = bShield;
        this.elBlueBaseBar.classList.toggle('shielded', bShield);
      }
      if (c.blueBaseAtk !== bAtk) {
        c.blueBaseAtk = bAtk;
        this.elBlueBaseBar.classList.toggle('under-attack', bAtk);
      }
    }

    if (this.elRedBaseHp && c.redBaseHp !== rTxt) {
      c.redBaseHp = rTxt;
      this.elRedBaseHp.textContent = rTxt;
    }
    if (this.elRedBaseFill && c.redBasePct !== rPct) {
      c.redBasePct = rPct;
      this.elRedBaseFill.style.width = rPct;
    }
    if (this.elRedBaseBar) {
      if (c.redBaseShield !== rShield) {
        c.redBaseShield = rShield;
        this.elRedBaseBar.classList.toggle('shielded', rShield);
      }
      if (c.redBaseAtk !== rAtk) {
        c.redBaseAtk = rAtk;
        this.elRedBaseBar.classList.toggle('under-attack', rAtk);
      }
    }
  }

  syncHUD(world, { multiplayerActive = false, bestKills = 0 } = {}) {
    if (!world) return;
    const c = this._cache;
    const local = world.getLocalSnake?.();
    const hIdx = local?.heroIdx ?? world.preferredHeroIdx ?? DEFAULT_HERO_IDX;
    const hero = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
    const len = local ? Math.max(getSnakeLength(local), local.netLen || 0) : 5;
    const tier = getLengthTier(len);
    const kills = local?.kills || 0;
    const deaths = local?.deaths || 0;
    const goalHint = '攻陷敌方基地获胜';
    if (c.goalHint !== goalHint) {
      c.goalHint = goalHint;
      const subEl = this._qs('.hok-score-pill .sub-val');
      if (subEl) subEl.textContent = '攻陷敌方基地夺胜 · 战绩 ▾';
      const lbHint = this._qs('.lb-goal-hint') || this._qs('.lb-hint');
      if (lbHint) lbHint.textContent = goalHint;
    }

    this._syncBaseCrystalBars(world);

    // Bottom-center Hero Status Bar & Segmented HP Bar / Fountain Respawn Progress
    const isDead = Boolean(local?.dead);
    const maxHp = local?.maxHp || getHeroMaxHp(hIdx, len);
    const hp = local ? Math.max(0, Math.min(maxHp, Math.ceil(local.hp ?? maxHp))) : maxHp;
    const ratio = isDead
      ? Math.max(0, Math.min(1, 1 - (local.respawnTimer || 0) / Math.max(0.5, local.respawnMaxTimer || 6)))
      : (maxHp > 0 ? hp / maxHp : 1);
    const hpStr = isDead
      ? `⏳ 泉水重构 ${(Math.max(0, local.respawnTimer || 0)).toFixed(1)}s`
      : `${hp} / ${maxHp}`;
    const hpPct = `${Math.max(0, Math.min(100, ratio * 100)).toFixed(1)}%`;
    const hpState = isDead ? 'dead' : ratio <= 0.3 ? 'low' : ratio <= 0.6 ? 'mid' : 'high';
    const recovering = !isDead && Boolean(local && (local.recoverTimer || 0) > 0);
    const tierBadgeStr = tier.icon ? `${tier.icon}${tier.label}` : tier.label;

    if (this.elHeroDot && c.heroDot !== hero.main) {
      c.heroDot = hero.main;
      this.elHeroDot.style.background = hero.main || '#38bdf8';
      this.elHeroDot.style.boxShadow = `0 0 8px ${hero.glow || hero.main || '#38bdf8'}`;
    }
    const snakeNameLabel = multiplayerActive && local?.name && local.name !== hero.name
      ? `${local.name} · ${hero.name}`
      : hero.name;
    if (this.elSnakeName && c.snakeName !== snakeNameLabel) {
      c.snakeName = snakeNameLabel;
      this.elSnakeName.textContent = snakeNameLabel;
    }
    if (this.elTierBadge && c.tierLabel !== tierBadgeStr) {
      c.tierLabel = tierBadgeStr;
      this.elTierBadge.textContent = tierBadgeStr;
    }
    if (this.elRecoverTag && c.recovering !== recovering) {
      this.elRecoverTag.hidden = !recovering;
    }
    if (this.elHeroBar && (c.recovering !== recovering || c.hpState !== hpState || c.dead !== isDead)) {
      this.elHeroBar.classList.toggle('recovering', recovering);
      this.elHeroBar.classList.toggle('dead', isDead);
      this.elHeroBar.classList.toggle('low-hp', !isDead && !recovering && hpState === 'low');
    }
    c.recovering = recovering;
    c.dead = isDead;

    if (this.elHpText && c.hp !== hpStr) {
      c.hp = hpStr;
      this.elHpText.textContent = hpStr;
    }
    if (this.elHpFill) {
      if (c.hpPct !== hpPct) {
        c.hpPct = hpPct;
        this.elHpFill.style.width = hpPct;
      }
      if (c.hpState !== hpState) {
        c.hpState = hpState;
        this.elHpFill.classList.toggle('hp-low', hpState === 'low');
        this.elHpFill.classList.toggle('hp-mid', hpState === 'mid');
        this.elHpFill.classList.toggle('hp-dead', hpState === 'dead');
      }
    }

    const aiVisible = Boolean(world.state === 'playing' && world.aiEnabled);
    if (this.elAiStatus && c.aiVisible !== aiVisible) {
      c.aiVisible = aiVisible;
      this.elAiStatus.hidden = !aiVisible;
    }
    if (aiVisible) {
      const reasonStr = world.aiPlan?.reason || '🤖 AI 托管中';
      const stanceStr = AI_STANCE_LABELS[world.aiStance || 'balanced'] || '⚖️ 均衡';
      if (this.elAiReason && c.aiReason !== reasonStr) {
        c.aiReason = reasonStr;
        this.elAiReason.textContent = reasonStr;
      }
      if (this.elBtnAiStance && c.aiStance !== stanceStr) {
        c.aiStance = stanceStr;
        this.elBtnAiStance.textContent = stanceStr;
      }
    }

    if (multiplayerActive) return;

    const tk = Array.isArray(world.teamKills) ? world.teamKills : [0, 0];
    const teamScoreStr = `🔵 ${tk[0] || 0} : ${tk[1] || 0} 🔴`;
    const scoreStr = `${kills} 杀 · ${deaths} 死`;
    const lenStr = `${len} / ${MAX_SNAKE_LENGTH}`;
    const decayStr = (world.comboCount || 0) > 0
      ? `🔥 ${world.comboCount}连击`
      : `${tier.icon ? `${tier.icon} ` : ''}${tier.label}`;
    const warn = (world.comboCount || 0) >= 2;
    const bestStr = `最佳 ${bestKills} 杀`;

    if (this.elTeamScore && c.teamScore !== teamScoreStr) {
      c.teamScore = teamScoreStr;
      this.elTeamScore.textContent = teamScoreStr;
    }
    if (this.elScore && c.score !== scoreStr) {
      c.score = scoreStr;
      this.elScore.textContent = scoreStr;
    }
    if (this.elLength && c.length !== lenStr) {
      c.length = lenStr;
      this.elLength.textContent = lenStr;
    }
    if (this.elDecay && c.decay !== decayStr) {
      c.decay = decayStr;
      this.elDecay.textContent = decayStr;
    }
    if (this.elBest && c.best !== bestStr) {
      c.best = bestStr;
      this.elBest.textContent = bestStr;
    }
    if (this.elPillSlays && c.warn !== warn) {
      c.warn = warn;
      this.elPillSlays.classList.toggle('warn', warn);
    }
  }

  clearKillFeed() {
    if (!this.elKillFeed) return;
    this.elKillFeed.innerHTML = '';
    this._killFeedItems = [];
  }

  pushKillFeed(entry) {
    if (!this.elKillFeed || !this.doc?.createElement || !entry) return;
    const item = this.doc.createElement('div');
    const kTeamCls = entry.killerTeam === TEAM_RED ? 'red' : 'blue';
    const vTeamCls = entry.victimTeam === TEAM_RED ? 'red' : 'blue';
    const badge = entry.shutdown >= 3
      ? '💰 终结'
      : entry.streak >= 5
        ? '👑 五杀'
        : entry.streak === 4
          ? '⚡ 四杀'
          : entry.streak === 3
            ? '🔥 三杀'
            : entry.streak === 2
              ? '🔥 双杀'
              : entry.firstBlood
                ? '🩸 首杀'
                : '';
    item.className = `kf-item${entry.isLocalInvolved ? ' kf-local' : ''}`;
    item.innerHTML =
      `<span class="kf-name ${kTeamCls}">${escapeHtml(entry.killerName || '英雄')}</span>` +
      `<span class="kf-vs">${badge || '⚔️'}</span>` +
      `<span class="kf-name ${vTeamCls}">${escapeHtml(entry.victimName || '敌方')}</span>`;
    this.elKillFeed.appendChild(item);
    while (this.elKillFeed.children.length > 3) {
      this.elKillFeed.firstChild?.remove?.();
    }
    setTimeout(() => {
      item.classList?.add?.('kf-out');
      setTimeout(() => item.remove?.(), 260);
    }, 3600);
  }

  syncSkillPads(world) {
    if (!world) return;
    const c = this._cache;
    const local = world.getLocalSnake?.();
    const hIdx = local?.heroIdx ?? world.preferredHeroIdx ?? DEFAULT_HERO_IDX;
    const hero = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
    const kit = getHeroKit(hIdx);
    const disabled = world.state !== 'playing' || Boolean(local?.dead);
    const ultCdBase = local ? getHeroSkillUltCooldown(local) : (kit[2]?.cd || 21);

    for (const ui of this.skillSlots) {
      if (!ui?.btn) continue;
      const s = ui.slot;
      const sk = kit[s] || kit[2];
      const keyChar = sk.key || (s === 0 ? 'Q' : s === 1 ? 'E' : 'F');
      const ultMeta = s === 2 ? (SKILL_TYPES[sk.id] || sk) : sk;
      const rem = s === 2 && local ? (local[`${sk.id}Timer`] || 0) : 0;
      const cdVal = local ? (local.skillCooldowns?.[s] || 0) : 0;
      const effCd = s === 2 ? ultCdBase : (sk.cd || SKILL_Q_COOLDOWN);
      const active = rem > 0;
      const cooling = !active && cdVal > 0;
      const ready = Boolean(local && (local.skillReadyTimers?.[s] || 0) > 0);
      const denied = Boolean(local && (local.skillDeniedTimers?.[s] || 0) > 0);
      const queued = Boolean(local && (local.skillBuffers?.[s] || 0) > 0);

      const status = active
        ? `${rem.toFixed(1)}s`
        : cdVal > 0
          ? `${(Math.ceil(cdVal * 10) / 10).toFixed(1)}s`
          : '就绪';
      const flags =
        (active ? 1 : 0) |
        (cooling ? 2 : 0) |
        (ready ? 4 : 0) |
        (denied ? 8 : 0) |
        (queued ? 16 : 0) |
        (disabled ? 32 : 0);
      const dash = String(Math.round(active
        ? 326.73 * Math.max(0, 1 - rem / Math.max(1, ultMeta.duration || 6))
        : 326.73 * Math.min(1, cdVal / Math.max(1, effCd))));
      const keySig = `${hero.idx}:${sk.id}`;

      if (c.skillKeys[s] !== keySig) {
        c.skillKeys[s] = keySig;
        if (ui.icon) ui.icon.textContent = sk.icon || '✨';
        if (ui.title) ui.title.textContent = sk.name || '技能';
        ui.btn.style?.setProperty?.('--hero-accent', hero.main || sk.color || '#38bdf8');
        ui.btn.setAttribute('title', `${keyChar} ${sk.name}：${sk.summary || ''}`);
      }
      if (c.skillStatuses[s] !== status) {
        c.skillStatuses[s] = status;
        if (ui.status) ui.status.textContent = status;
        ui.btn.setAttribute('aria-label', `${sk.name}（${keyChar}）：${status}`);
      }
      if (c.skillFlags[s] !== flags) {
        c.skillFlags[s] = flags;
        ui.btn.classList.toggle('active', active);
        ui.btn.classList.toggle('cooling', cooling);
        ui.btn.classList.toggle('ready-flash', ready);
        ui.btn.classList.toggle('denied', denied);
        ui.btn.classList.toggle('queued', queued);
        ui.btn.setAttribute('aria-disabled', String(disabled));
      }
      if (c.skillDashes[s] !== dash) {
        c.skillDashes[s] = dash;
        if (ui.ring) ui.ring.style.strokeDashoffset = dash;
      }
    }

    // Sync Honor of Kings universal Recover (💚 恢复) button + low-HP urgent highlight
    if (this.recoverSlot?.btn) {
      const ui = this.recoverSlot;
      const recRem = local ? (local.recoverTimer || 0) : 0;
      const recCd = local ? (local.recoverCd || 0) : 0;
      const recActive = recRem > 0;
      const recCooling = !recActive && recCd > 0;
      const recReady = Boolean(local && (local.recoverReadyTimer || 0) > 0);
      const recDenied = Boolean(local && (local.recoverDeniedTimer || 0) > 0);
      const recUrgent = !disabled && !recActive && !recCooling && Boolean(local && local.maxHp > 0 && (local.hp / local.maxHp) <= 0.35);
      const recStatus = recActive
        ? `${recRem.toFixed(1)}s`
        : recCd > 0
          ? `${(Math.ceil(recCd * 10) / 10).toFixed(1)}s`
          : recUrgent
            ? '回血!'
            : '就绪';
      const recFlags =
        (recActive ? 1 : 0) |
        (recCooling ? 2 : 0) |
        (recReady ? 4 : 0) |
        (recDenied ? 8 : 0) |
        (disabled ? 32 : 0) |
        (recUrgent ? 64 : 0);
      const recDash = String(Math.round(recActive
        ? 326.73 * Math.max(0, 1 - recRem / Math.max(0.5, SKILL_CONFIG.recoverDuration || 3.5))
        : 326.73 * Math.min(1, recCd / Math.max(1, SKILL_CONFIG.recoverCd || 16))));

      if (c.recoverStatus !== recStatus) {
        c.recoverStatus = recStatus;
        if (ui.status) ui.status.textContent = recStatus;
        ui.btn.setAttribute('aria-label', `恢复（H）：${recStatus}`);
      }
      if (c.recoverFlags !== recFlags) {
        c.recoverFlags = recFlags;
        ui.btn.classList.toggle('active', recActive);
        ui.btn.classList.toggle('cooling', recCooling);
        ui.btn.classList.toggle('ready-flash', recReady);
        ui.btn.classList.toggle('denied', recDenied);
        ui.btn.classList.toggle('urgent', recUrgent);
        ui.btn.setAttribute('aria-disabled', String(disabled));
      }
      if (c.recoverDash !== recDash) {
        c.recoverDash = recDash;
        if (ui.ring) ui.ring.style.strokeDashoffset = recDash;
      }
    }

    // Sync focal Basic Attack (⚔️ 普攻) button with 3-hit combo pips & empowered glow
    if (this.attackSlot?.btn) {
      const ui = this.attackSlot;
      const role = hero.role || 'mage';
      const cfg = ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
      const aaCd = local ? (local.attackCd || 0) : 0;
      const aaCombo = local ? (local.attackCombo || 0) : 0;
      const empowered = !disabled && aaCombo >= 2;
      const cooling = !disabled && aaCd > 0.04;
      const aaFlags = (empowered ? 1 : 0) | (cooling ? 2 : 0) | (disabled ? 4 : 0);
      const aaKey = `${hero.idx}:${role}`;
      const aaDash = String(Math.round(326.73 * Math.min(1, aaCd / Math.max(0.2, cfg.cd || 0.6))));

      if (c.attackKey !== aaKey) {
        c.attackKey = aaKey;
        if (ui.icon) ui.icon.textContent = cfg.icon || '⚔️';
        if (ui.title) ui.title.textContent = cfg.name || '普攻';
        ui.btn.setAttribute('title', `J / 鼠标左键 · ${cfg.name}：${cfg.desc || ''}`);
      }
      if (c.attackCombo !== aaCombo) {
        c.attackCombo = aaCombo;
        for (let p = 0; p < ui.pips.length; p++) {
          ui.pips[p].classList.toggle('lit', p < aaCombo);
        }
        ui.btn.setAttribute('aria-label', `${cfg.name}（J / 左键）：${aaCombo >= 2 ? '第3击强化就绪' : '就绪'}`);
      }
      if (c.attackFlags !== aaFlags) {
        c.attackFlags = aaFlags;
        ui.btn.classList.toggle('empowered', empowered);
        ui.btn.classList.toggle('cooling', cooling);
        ui.btn.setAttribute('aria-disabled', String(disabled));
      }
      if (c.attackDash !== aaDash) {
        c.attackDash = aaDash;
        if (ui.ring) ui.ring.style.strokeDashoffset = aaDash;
      }
    }
  }

  toggleLeaderboard(world, force = null) {
    this.leaderboardExpanded = force === null ? !this.leaderboardExpanded : Boolean(force);
    this.elLeaderboard?.classList?.toggle?.('expanded', this.leaderboardExpanded);
    this.syncLeaderboard(world, true);
    return this.leaderboardExpanded;
  }

  syncLeaderboard(world, force = false) {
    if (!world || !this.elLeaderboard || !this.elLbBody) return;
    const c = this._cache;
    const entries = world.getLeaderboardEntries?.() || [];
    const local = world.getLocalSnake?.();
    const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
    const tk = Array.isArray(world.teamKills) ? world.teamKills : [0, 0];
    const allyKills = myTeam === TEAM_BLUE ? (tk[0] || 0) : (tk[1] || 0);
    const enemyKills = myTeam === TEAM_BLUE ? (tk[1] || 0) : (tk[0] || 0);
    const myOrb = myTeam === TEAM_RED ? '🔴' : '🔵';
    const oppOrb = myTeam === TEAM_RED ? '🔵' : '🔴';

    const ts = `${myOrb} 我方 ${allyKills} : ${enemyKills} 敌方 ${oppOrb}`;
    if (this.elLbTeamScore && c.lbScore !== ts) {
      c.lbScore = ts;
      this.elLbTeamScore.textContent = ts;
    }

    if (this.elLbToggle && c.lbExpanded !== this.leaderboardExpanded) {
      c.lbExpanded = this.leaderboardExpanded;
      this.elLbToggle.setAttribute('aria-expanded', String(this.leaderboardExpanded));
    }

    if (!this.leaderboardExpanded && !force) return;

    const allies = entries.filter((e) => e.isAlly);
    const enemies = entries.filter((e) => !e.isAlly);
    const renderRow = (e) => {
      const badge = e.isSelf ? '我' : e.isHuman ? '👤' : e.isAlly ? '友' : '敌';
      const rowCls = `lb-row${e.isSelf ? ' is-self' : ''}${e.isAlly ? ' is-ally' : ' is-enemy'}${e.alive ? '' : ' is-dead'}`;
      const respawnTag = !e.alive && (e.respawnTimer || 0) > 0
        ? `<span class="lb-respawn-tag">⏳${Math.ceil(e.respawnTimer)}s</span>`
        : '';
      const mvp = e.mvpBadge === 'MVP'
        ? '<span class="mvp-tag">MVP</span>'
        : e.mvpBadge === 'SVP'
          ? '<span class="svp-tag">SVP</span>'
          : '';
      return (
        `<div class="${rowCls}">` +
        `<span class="lb-hero"><span class="lb-team-badge">${badge}</span><span class="lb-dot" style="background:${e.color}"></span><span class="lb-name">${e.icon}${escapeHtml(e.name)}</span>${respawnTag}${mvp}</span>` +
        `<span class="lb-tier">${e.shortTier || '1-1'}</span>` +
        `<span class="lb-kda">${e.kills}/${e.deaths}/${e.assists || 0}</span>` +
        `<span class="lb-dmg">${Math.round(e.damageDealt || 0)}</span>` +
        `<span class="lb-l">${e.length}</span>` +
        `</div>`
      );
    };

    const colHead = '<div class="lb-head-row"><span>英雄</span><span>阶</span><span>K/D/A</span><span>伤害</span><span>星能</span></div>';
    const html =
      `<div class="lb-columns">` +
      `<div class="lb-col">` +
      `<div class="lb-team-divider ally">${myOrb} 我方阵营 (${allies.length})</div>` +
      colHead +
      allies.map(renderRow).join('') +
      `</div>` +
      `<div class="lb-col">` +
      `<div class="lb-team-divider enemy">${oppOrb} 敌方阵营 (${enemies.length})</div>` +
      colHead +
      enemies.map(renderRow).join('') +
      `</div>` +
      `</div>`;

    if (force || html !== c.lbHtml) {
      c.lbHtml = html;
      this.elLbBody.innerHTML = html;
    }
  }
}
