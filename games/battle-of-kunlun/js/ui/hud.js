import { watchReducedMotion } from '../../../../shared/app-kit.js';
import { drawEmblem } from './emblems.js';
import { SKILL_TIPS } from './battle-tips.js';
import { canTravel, portalAt, assistPrompt, battleGoal, formatElapsed, isAssisted } from '../core/battle-guide.js';
import {
  AI_STANCE_LABELS,
  ARENA_BASES,
  CAMERA_VIEW_MODES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  levelProgress,
  SKILL_CONFIG,
  SPEED_LEVELS,
  TEAM_BLUE,
  TEAM_META,
  WIN_KILLS,
  getHeroKit,
  getHeroMaxHp,
} from '../core/constants.js';
import { getMechLength, skillCooldown } from '../core/roster.js';
import { getTeamBase, isBaseShielded } from '../engine/objectives.js';
import { renderGameOverModal, renderLeaderboard } from './scoreboard-view.js';

export const LEADERBOARD_HEAD_HTML =
  '<div class="lb-head-row"><span>神兽</span><span>等级</span><span>K/D/A</span><span>伤害</span><span>经验</span></div>';

// The pad answers "when can I cast again?" Active effects already have
// their own clocks below the map. An ally's shield must never hide a ready F.
function cooldownText(seconds) {
  if (seconds > 3) return Math.ceil(seconds) + 's';
  return (Math.ceil(seconds * 10) / 10).toFixed(1) + 's';
}

export class HudView {
  constructor(doc = typeof document !== 'undefined' ? document : null) {
    this.doc = doc;
    this.unwatchMotion = watchReducedMotion(reduced => { this.reducedMotion = reduced; });
    this.leaderboardExpanded = false;
    this._killFeedTimers = new Set();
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
      mechName: null,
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
    this.elClock = this._el('hud-clock');
    this.elGoal = this._el('hud-objective');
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
    this.elMechName = this._el('hud-mech-name');
    this.elWakeStatus = this._el('wake-status');
    this.elAiBadge = this._el('hud-ai-badge');
    this.elKillFeed = this._el('hud-kill-feed');
    this.elAiStatus = this._el('hud-ai-status');
    this.portal = this._el('btn-portal');
    this.portalAction = this._el('portal-action');
    this.portalExit = this._el('portal-exit');
    this.elAssistHint = this._el('assist-hint');
    this.elAssistAction = this._el('assist-action');
    this.elAssistDetail = this._el('assist-detail');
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
    this.elBtnLobbySound = this._el('btn-lobby-sound');
    this.elBtnLobbyBgm = this._el('btn-lobby-bgm');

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

    drawEmblem(this._el('recover-icon'), 'recover');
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
      active: 'AI 托管 · 常亮',
      pending: 'AI 托管 · 申请常亮',
      unsupported: 'AI 托管中',
      unavailable: 'AI 托管中',
    };
    this.elWakeStatus.hidden = !visible;
    this.elWakeStatus.textContent = labels[status] || 'AI 托管';
    this.elWakeStatus.title = status === 'active'
      ? 'AI 托管期间保持亮屏，手动操作或暂停后自动恢复'
      : 'AI 托管中，触碰摇杆即可随时手动接管';
  }

  syncToolbar({ state, aiEnabled, speedIdx, soundEnabled, bgmEnabled, duelMode, cameraMode } = {}) {
    if (this.shell) {
      if (state && this.shell.dataset.state !== state) this.shell.dataset.state = state;
      this.shell.dataset.duel = duelMode ? 'true' : 'false';
      if (cameraMode) this.shell.dataset.camMode = cameraMode;
    }
    if (this.elBtnLeaveDuel) {
      this.elBtnLeaveDuel.hidden = !duelMode;
    }
    const paused = state === 'paused';
    if (this.elBtnPause) {
      this.elBtnPause.classList?.toggle?.('pause-active', paused);
      this.elBtnPause.setAttribute?.('aria-pressed', String(paused));
      const pauseLabel = paused ? '继续对局 (P)' : '暂停对局 (P)';
      this.elBtnPause.setAttribute?.('aria-label', pauseLabel);
      this.elBtnPause.setAttribute?.('title', pauseLabel);
      this._setBtnIconLabel(this.elBtnPause, paused ? '▶︎' : 'Ⅱ', paused ? '继续' : '暂停');
    }
    if (this.elBtnAI) {
      const aiOn = Boolean(aiEnabled);
      this.elBtnAI.classList?.toggle?.('active', aiOn);
      this.elBtnAI.setAttribute?.('aria-pressed', String(aiOn));
      const aiLabel = aiOn ? '关闭 AI 托管 (T)' : '开启 AI 托管 (T)';
      this.elBtnAI.setAttribute?.('aria-label', aiLabel);
      this.elBtnAI.setAttribute?.('title', aiLabel);
      this._setBtnIconLabel(this.elBtnAI, 'AI', '托管');
    }
    if (this.elBtnCamMode) {
      const modeId = cameraMode || 'standard';
      const modeCfg = CAMERA_VIEW_MODES.find((m) => m.id === modeId);
      const icon = modeId === 'wide' ? '🔭' : modeId === 'standard' ? '🎯' : '👁️';
      const label = modeCfg?.shortLabel || '防遮挡';
      this.elBtnCamMode.classList?.toggle?.('cam-clear', modeId !== 'standard');
      this._setBtnIconLabel(this.elBtnCamMode, icon, label);
      this.elBtnCamMode.setAttribute?.('aria-label', `视野模式 · ${label}`);
    }
    if (this.elBtnSpeed) {
      this.elBtnSpeed.hidden = Boolean(duelMode);
      const mult = SPEED_LEVELS[speedIdx] ?? 1.0;
      this.elBtnSpeed.setAttribute?.('aria-label', `游戏速度 ${mult}×`);
      this._setBtnIconLabel(this.elBtnSpeed, '⚡', `${mult}×`);
    }
    if (this.elBtnSound) {
      const soundOn = soundEnabled !== false;
      this.elBtnSound.classList?.toggle?.('muted', !soundOn);
      this.elBtnSound.setAttribute?.('aria-pressed', String(soundOn));
      const soundLabel = soundOn ? '关闭音效 (M)' : '开启音效 (M)';
      this.elBtnSound.setAttribute?.('aria-label', soundLabel);
      this.elBtnSound.setAttribute?.('title', soundLabel);
      this._setBtnIconLabel(this.elBtnSound, soundOn ? '🔊' : '🔇', soundOn ? '音效' : '静音');
    }
    if (this.elBtnLobbySound) {
      const soundOn = soundEnabled !== false;
      this.elBtnLobbySound.classList?.toggle?.('muted', !soundOn);
      this.elBtnLobbySound.setAttribute?.('aria-pressed', String(soundOn));
      const soundLabel = soundOn ? '关闭音效 (M)' : '开启音效 (M)';
      this.elBtnLobbySound.setAttribute?.('aria-label', soundLabel);
      this.elBtnLobbySound.setAttribute?.('title', soundLabel);
    }
    if (this.elBtnBgm) {
      const on = bgmEnabled !== false;
      this.elBtnBgm.classList?.toggle?.('muted', !on);
      this.elBtnBgm.setAttribute?.('aria-pressed', String(on));
      const bgmLabel = on ? '关闭背景音乐 (B)' : '开启背景音乐 (B)';
      this.elBtnBgm.setAttribute?.('aria-label', bgmLabel);
      this.elBtnBgm.setAttribute?.('title', bgmLabel);
      this._setBtnIconLabel(this.elBtnBgm, on ? '🎵' : '🔕', on ? '音乐' : '静音');
    }
    if (this.elBtnLobbyBgm) {
      const on = bgmEnabled !== false;
      this.elBtnLobbyBgm.classList?.toggle?.('muted', !on);
      this.elBtnLobbyBgm.setAttribute?.('aria-pressed', String(on));
      const bgmLabel = on ? '关闭背景音乐 (B)' : '开启背景音乐 (B)';
      this.elBtnLobbyBgm.setAttribute?.('aria-label', bgmLabel);
      this.elBtnLobbyBgm.setAttribute?.('title', bgmLabel);
    }
  }

  syncPauseOverlay(paused, isMultiplayer = false, winKills = WIN_KILLS) {
    if (this.elOvPause) {
      const on = Boolean(paused);
      const resume = this._el('btn-resume');
      if (resume && !isMultiplayer) resume.disabled = false;
      this.elOvPause.classList.toggle('visible', on);
      this.elOvPause.setAttribute?.('aria-hidden', String(!on));
      if (on && !isMultiplayer) this._el('btn-resume')?.focus?.({ preventScroll: true });
    }
    if (this.elPauseText) {
      this.elPauseText.textContent = isMultiplayer
        ? '对局已暂停 · 双方同步，点击继续'
        : '已暂停';
    }
  }

  hideOverlays() {
    this.elOvStart?.classList?.remove?.('visible');
    this.elOvStart?.setAttribute?.('aria-hidden', 'true');
    this.elOvPause?.classList?.remove?.('visible');
    this.elOvPause?.setAttribute?.('aria-hidden', 'true');
    this.elOvOver?.classList?.remove?.('visible');
    this.elOvOver?.setAttribute?.('aria-hidden', 'true');
  }

  showStartOverlay() {
    this.elOvStart?.classList?.add?.('visible');
    this.elOvStart?.setAttribute?.('aria-hidden', 'false');
    this.elOvPause?.classList?.remove?.('visible');
    this.elOvPause?.setAttribute?.('aria-hidden', 'true');
    this.elOvOver?.classList?.remove?.('visible');
    this.elOvOver?.setAttribute?.('aria-hidden', 'true');
  }

  showGameOver(world, bestKills = 0, isNewBest = false) {
    const stats = this._el('go-stats');
    if (stats) stats.open = false;
    const card = this.elOvOver?.querySelector?.('.overlay-card');
    if (card) card.scrollTop = 0;
    renderGameOverModal(this, world, bestKills, isNewBest);
    this._el('btn-play-again')?.focus?.({ preventScroll: true });
  }

  _syncBaseCrystalBars(world, myTeam) {
    const c = this._cache;
    const defaultMax = ARENA_BASES?.[0]?.maxHp || 2400;
    const blueBase = getTeamBase(world, myTeam);
    const redBase = getTeamBase(world, 1 - myTeam);
    const bMax = blueBase?.maxHp || defaultMax;
    const rMax = redBase?.maxHp || defaultMax;
    const bHp = blueBase ? Math.max(0, Math.ceil(blueBase.hp || 0)) : bMax;
    const rHp = redBase ? Math.max(0, Math.ceil(redBase.hp || 0)) : rMax;
    const bPct = `${Math.max(0, Math.min(100, (bHp / Math.max(1, bMax)) * 100)).toFixed(1)}%`;
    const rPct = `${Math.max(0, Math.min(100, (rHp / Math.max(1, rMax)) * 100)).toFixed(1)}%`;
    const bShield = isBaseShielded(world, myTeam);
    const rShield = isBaseShielded(world, 1 - myTeam);
    const bAtk = Boolean(blueBase && !blueBase.destroyed && blueBase.underAttackCd > 0);
    const rAtk = Boolean(redBase && !redBase.destroyed && redBase.underAttackCd > 0);
    if (this.elBlueBaseHp && c.blueBaseHp !== bHp) {
      c.blueBaseHp = bHp;
      this.elBlueBaseHp.textContent = String(bHp);
    }
    if (this.elBlueBaseFill && c.blueBasePct !== bPct) {
      c.blueBasePct = bPct;
      this.elBlueBaseFill.style.width = bPct;
    }
    if (this.elBlueBaseBar) {
      if (c.blueBaseShield !== bShield) {
        c.blueBaseShield = bShield;
        this.elBlueBaseBar.classList.toggle('shielded', bShield);
        this.elBlueBaseBar.title = bShield ? '我方灵玉，有护盾' : '我方灵玉，无护盾';
      }
      if (c.blueBaseAtk !== bAtk) {
        c.blueBaseAtk = bAtk;
        this.elBlueBaseBar.classList.toggle('under-attack', bAtk);
      }
    }

    if (this.elRedBaseHp && c.redBaseHp !== rHp) {
      c.redBaseHp = rHp;
      this.elRedBaseHp.textContent = String(rHp);
    }
    if (this.elRedBaseFill && c.redBasePct !== rPct) {
      c.redBasePct = rPct;
      this.elRedBaseFill.style.width = rPct;
    }
    if (this.elRedBaseBar) {
      if (c.redBaseShield !== rShield) {
        c.redBaseShield = rShield;
        this.elRedBaseBar.classList.toggle('shielded', rShield);
        this.elRedBaseBar.title = rShield ? '敌方灵玉，有护盾' : '敌方灵玉，无护盾';
      }
      if (c.redBaseAtk !== rAtk) {
        c.redBaseAtk = rAtk;
        this.elRedBaseBar.classList.toggle('under-attack', rAtk);
      }
    }
  }

  syncHUD(world, { multiplayerActive = false, bestKills = 0, matchTimeMs = null } = {}) {
    if (!world) return;
    const c = this._cache;
    const local = world.getLocalMech?.();
    const hIdx = local?.heroIdx ?? world.preferredHeroIdx ?? DEFAULT_HERO_IDX;
    const hero = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
    const len = local ? Math.max(getMechLength(local), local.netLen || 0) : 5;
    const progress = levelProgress(len);
    const { tier } = progress;
    const kills = local?.kills || 0;
    const deaths = local?.deaths || 0;
    const goalHint = '击破敌方灵玉获胜';
    if (c.goalHint !== goalHint) {
      c.goalHint = goalHint;
      const lbHint = this._qs('.lb-goal-hint') || this._qs('.lb-hint');
      if (lbHint) lbHint.textContent = goalHint;
    }

    // Guests interpolate snapshots without advancing the local simulation.
    if (this.elClock) {
      const time = Math.floor(matchTimeMs == null ? world.simTime || 0 : matchTimeMs / 1000);
      if (c.elapsed !== time) {
        c.elapsed = time;
        this.elClock.textContent = formatElapsed(time);
      }
    }
    if (this.elGoal) {
      const label = battleGoal(world.structures, local, world)?.label || '查看战绩';
      if (c.objective !== label) {
        c.objective = label;
        this.elGoal.textContent = label;
      }
    }
    const myTeam = local?.team ?? world.preferredTeam ?? TEAM_BLUE;
    this._syncBaseCrystalBars(world, myTeam);
    const tk = world.teamKills || [0, 0];
    const score = `${tk[myTeam] || 0} : ${tk[1 - myTeam] || 0}`;
    if (this.elTeamScore && c.teamScore !== score) {
      c.teamScore = score;
      this.elTeamScore.textContent = score;
      this.elTeamScore.classList.toggle('long-score', score.length > 7);
      this.elTeamScore.setAttribute('aria-label', `我方 ${tk[myTeam] || 0} 比 ${tk[1 - myTeam] || 0} 敌方`);
    }

    const isDead = Boolean(local?.dead);
    // Announcements and minimap peeks take the place of the latest kill.
    if (this.elKillFeed) {
      const hide = world.state !== 'playing' || (!isDead && Boolean(world.banner || world._camPeek?.active));
      if (this.elKillFeed.hidden !== hide) this.elKillFeed.hidden = hide;
    }
    const maxHp = local?.maxHp || getHeroMaxHp(hIdx, len, local?.coreMod ?? world.preferredCoreMod ?? null);
    const hp = local ? Math.max(0, Math.min(maxHp, Math.ceil(local.hp ?? maxHp))) : maxHp;
    const ratio = isDead
      ? Math.max(0, Math.min(1, 1 - (local.respawnTimer || 0) / Math.max(0.5, local.respawnMaxTimer || 6)))
      : (maxHp > 0 ? hp / maxHp : 1);
    const hpStr = isDead
      ? '复生中'
      : `${hp} / ${maxHp}`;
    const hpPct = `${Math.max(0, Math.min(100, ratio * 100)).toFixed(1)}%`;
    const hpState = isDead ? 'dead' : ratio <= 0.3 ? 'low' : ratio <= 0.6 ? 'mid' : 'high';
    const recovering = !isDead && Boolean(local && (local.recoverTimer || 0) > 0);
    const tierBadgeStr = tier.level + '级';
    if (this.elLength && c.length !== len) {
      c.length = len;
      this.elLength.textContent = progress.needed ? `${progress.earned}/${progress.needed}` : '满级';
      this.elHeroBar?.style?.setProperty?.('--xp', String(progress.ratio));
    }

    const team = TEAM_META[TEAM_BLUE];
    if (c.heroDot !== team.color) {
      c.heroDot = team.color;
      if (this.elHeroDot) {
        this.elHeroDot.style.background = team.color;
        this.elHeroDot.style.boxShadow = `0 0 8px ${team.color}88`;
        this.elHeroDot.title = team.name;
      }
    }
    const mechNameLabel = multiplayerActive && local?.name && local.name !== hero.name
      ? `${local.name} · ${hero.name}`
      : hero.name;
    if (this.elMechName && c.mechName !== mechNameLabel) {
      c.mechName = mechNameLabel;
      this.elMechName.textContent = mechNameLabel;
    }
    if (this.elTierBadge && c.tierLabel !== tierBadgeStr) {
      if (c.tierLabel && tier.level > parseInt(c.tierLabel, 10) && !this.reducedMotion) {
        this.elTierBadge.animate?.([{ color: '#fff', textShadow: '0 0 6px #ffb748' }, { color: '#ffdd95' }], 720);
      }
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
    if (this.elAiBadge) {
      const showAiBadge = (world.state === 'playing' || world.state === 'paused') && (world.aiEnabled || world.usedAIThisRun);
      const badgeMode = !showAiBadge ? 'hidden' : world.aiEnabled ? 'live' : 'takeover';
      if (this._cache.aiBadgeMode !== badgeMode) {
        this._cache.aiBadgeMode = badgeMode;
        this.elAiBadge.hidden = !showAiBadge;
        this.elAiBadge.classList?.toggle?.('is-live', badgeMode === 'live');
        this.elAiBadge.classList?.toggle?.('is-takeover', badgeMode === 'takeover');
        if (badgeMode === 'live') this.elAiBadge.textContent = '🤖 AI 托管';
        else if (badgeMode === 'takeover') this.elAiBadge.textContent = '🎮 已接管 · 含AI';
      }
    }
    if (this.elAssistHint) {
      const cue = multiplayerActive ? '' : assistPrompt(world, local, globalThis.navigator?.maxTouchPoints);
      if (c.assistCue !== cue) {
        c.assistCue = cue;
        const [action, detail = ''] = cue.split('\n');
        this.elAssistAction.textContent = action;
        this.elAssistDetail.textContent = detail;
        this.elAssistHint.setAttribute('aria-label', [action, detail].join('，'));
        this.elAssistHint.hidden = !cue;
      }
      const following = Boolean(local?.autoFollow);
      if (c.following !== following) {
        c.following = following;
        this.elAssistHint.setAttribute('aria-pressed', String(following));
      }
      const held = Boolean(local?.input?.attackHeld);
      if (this.elAssistHint.disabled !== held) this.elAssistHint.disabled = held;
    }
    if (this.elAiStatus && c.aiVisible !== aiVisible) {
      c.aiVisible = aiVisible;
      this.elAiStatus.hidden = !aiVisible;
    }
    const hideReason = !aiVisible || isDead;
    if (this.elAiReason && this.elAiReason.hidden !== hideReason) this.elAiReason.hidden = hideReason;
    if (aiVisible) {
      const reasonStr = world.aiPlan?.reason || '随兵推塔';
      const stanceStr = AI_STANCE_LABELS[world.aiStance] || AI_STANCE_LABELS.balanced;
      if (this.elAiReason && c.aiReason !== reasonStr) {
        c.aiReason = reasonStr;
        this.elAiReason.textContent = 'AI · ' + reasonStr;
      }
      if (this.elBtnAiStance && c.aiStance !== stanceStr) {
        c.aiStance = stanceStr;
        this.elBtnAiStance.textContent = stanceStr;
        this.elBtnAiStance.setAttribute('aria-label', '切换 AI 策略，当前' + stanceStr);
      }
    }

    if (multiplayerActive) return;

    const scoreStr = `${kills} / ${deaths} / ${local?.assists || 0}`;
    const decayStr = (world.comboCount || 0) > 0
      ? `${world.comboCount} 连击`
      : '击败 / 倒下 / 助攻';
    const warn = (world.comboCount || 0) >= 2;
    const bestStr = `最佳 ${bestKills} 杀`;

    if (this.elScore && c.score !== scoreStr) {
      c.score = scoreStr;
      this.elScore.textContent = scoreStr;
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
    for (const tid of this._killFeedTimers) clearTimeout(tid);
    this._killFeedTimers.clear();
    this._killFeedItems = [];
    if (!this.elKillFeed) return;
    if (typeof this.elKillFeed.replaceChildren === 'function') {
      this.elKillFeed.replaceChildren();
    } else {
      this.elKillFeed.textContent = '';
    }
  }

  pushKillFeed(entry, myTeam = TEAM_BLUE) {
    if (!this.elKillFeed || !this.doc?.createElement || !entry) return;
    const item = this.doc.createElement('div');
    const kTeamCls = entry.killerTeam === myTeam ? 'blue' : 'red';
    const vTeamCls = entry.victimTeam === myTeam ? 'blue' : 'red';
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

    const killerSpan = this.doc.createElement('span');
    killerSpan.className = `kf-name ${kTeamCls}`;
    killerSpan.textContent = entry.killerName || '神兽';

    const vsSpan = this.doc.createElement('span');
    vsSpan.className = 'kf-vs';
    vsSpan.textContent = badge || '⚔️';

    const victimSpan = this.doc.createElement('span');
    victimSpan.className = `kf-name ${vTeamCls}`;
    victimSpan.textContent = entry.victimName || '敌方';

    if (typeof item.replaceChildren === 'function') {
      item.replaceChildren(killerSpan, vsSpan, victimSpan);
    } else {
      item.append(killerSpan, vsSpan, victimSpan);
    }
    this.elKillFeed.appendChild(item);
    while (this.elKillFeed.children.length > 3) {
      this.elKillFeed.firstChild?.remove?.();
    }
    const fadeId = setTimeout(() => {
      this._killFeedTimers.delete(fadeId);
      item.classList?.add?.('kf-out');
      const removeId = setTimeout(() => {
        this._killFeedTimers.delete(removeId);
        item.remove?.();
      }, 260);
      this._killFeedTimers.add(removeId);
    }, 3600);
    this._killFeedTimers.add(fadeId);
  }

  syncPortal(world, local) {
    if (!this.portal) return;
    const entry = world.state === 'playing' && !world._camPeek?.active && portalAt(world, local);
    const exit = entry && world.portals[1 - entry.id];
    const action = !exit ? '' : entry.cd > 0 ? Math.ceil(entry.cd) + ' 秒'
      : canTravel(local, entry) ? '传送' : '未站稳';
    const direction = exit && ((exit.y > entry.y) === (local.team === TEAM_BLUE) ? '↘' : '↖');
    const key = exit ? action + direction + exit.lair : '';
    if (this._cache.portal === key) return;
    this._cache.portal = key;
    this.portal.hidden = !exit;
    this.portal.disabled = action !== '传送';
    if (!exit) return;
    this.portalAction.textContent = action;
    this.portalExit.textContent = direction + ' ' + exit.lair;
    this.portal.style.setProperty('--exit', exit.color);
    this.portal.title = 'G 传送到' + exit.lair + '巢穴附近';
    this.portal.setAttribute('aria-label', this.portal.title + (this.portal.disabled ? ' · ' + action : ''));
  }

  syncSkillPads(world) {
    if (!world) return;
    const c = this._cache;
    const local = world.getLocalMech?.();
    const hIdx = local?.heroIdx ?? world.preferredHeroIdx ?? DEFAULT_HERO_IDX;
    const hero = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
    const kit = getHeroKit(hIdx);
    this.syncPortal(world, local);
    const disabled = world.state !== 'playing' || Boolean(local?.dead);

    for (const ui of this.skillSlots) {
      if (!ui?.btn) continue;
      const s = ui.slot;
      const sk = kit[s] || kit[2];
      const keyChar = sk.key || (s === 0 ? 'Q' : s === 1 ? 'E' : 'F');
      const cdVal = local && !world.practice ? (local.skillCooldowns?.[s] || 0) : 0;
      const effCd = skillCooldown(sk, local);
      const cooling = cdVal > 0;
      const ready = Boolean(!world.practice && local && (local.skillReadyTimers?.[s] || 0) > 0);
      const denied = Boolean(local && (local.skillDeniedTimers?.[s] || 0) > 0);
      const queued = Boolean(local && (local.skillBuffers?.[s] || 0) > 0);

      const coiled = sk.id === 'coil_q' && !disabled && !cooling && local?.tailReadyTimer > 0;
      const status = cooling ? cooldownText(cdVal) : coiled ? '已盘尾，长钩就绪' : '就绪';
      const flags =
        (coiled ? 1 : 0) |
        (cooling ? 2 : 0) |
        (ready ? 4 : 0) |
        (denied ? 8 : 0) |
        (queued ? 16 : 0) |
        (disabled ? 32 : 0);
      const dash = String(Math.round(326.73 * Math.min(1, cdVal / Math.max(1, effCd))));
      const keySig = `${hero.idx}:${sk.id}`;

      if (c.skillKeys[s] !== keySig) {
        c.skillKeys[s] = keySig;
        drawEmblem(ui.icon, sk.id);
        if (ui.title) ui.title.textContent = sk.name || '技能';
        ui.btn.style?.setProperty?.('--hero-accent', sk.color || hero.main || '#38bdf8');
        ui.btn.setAttribute('title', `${keyChar} ${sk.name} · ${SKILL_TIPS[sk.id]}`);
        ui.btn.setAttribute('aria-label', `${keyChar} ${sk.name}`);
      }
      if (c.skillStatuses[s] !== status) {
        c.skillStatuses[s] = status;
        if (ui.status) ui.status.textContent = status;
        ui.btn.setAttribute('aria-description', cooling ? '冷却 ' + status : status);
      }
      if (c.skillFlags[s] !== flags) {
        c.skillFlags[s] = flags;
        ui.btn.classList.toggle('coiled', coiled);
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

    if (this.recoverSlot?.btn) {
      const ui = this.recoverSlot;
      const recCd = local && !world.practice ? (local.recoverCd || 0) : 0;
      const recCooling = recCd > 0;
      const recReady = Boolean(!world.practice && local && (local.recoverReadyTimer || 0) > 0);
      const recDenied = Boolean(local && (local.recoverDeniedTimer || 0) > 0);
      const recUrgent = !disabled && !recCooling && Boolean(local && local.maxHp > 0 && (local.hp / local.maxHp) <= 0.35);
      const recStatus = recCooling ? cooldownText(recCd) : recUrgent ? '回血!' : '就绪';
      const recFlags =
        (recCooling ? 2 : 0) |
        (recReady ? 4 : 0) |
        (recDenied ? 8 : 0) |
        (disabled ? 32 : 0) |
        (recUrgent ? 64 : 0);
      const recDash = String(Math.round(326.73 * Math.min(1, recCd / Math.max(1, SKILL_CONFIG.recoverCd))));
      if (c.recoverStatus !== recStatus) {
        c.recoverStatus = recStatus;
        if (ui.status) ui.status.textContent = recStatus;
        ui.btn.setAttribute('aria-description', recCooling ? '冷却 ' + recStatus : recStatus);
      }
      if (c.recoverFlags !== recFlags) {
        c.recoverFlags = recFlags;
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

    if (this.attackSlot?.btn) {
      const ui = this.attackSlot;
      const role = hero.role || 'mage';
      const cfg = hero.attack;
      const aaCd = local ? (local.attackCd || 0) : 0;
      const aaCombo = local ? (local.attackCombo || 0) : 0;
      const empowered = !disabled && aaCombo >= 2;
      const cooling = !disabled && aaCd > 0.04;
      const aaFlags = (empowered ? 1 : 0) | (cooling ? 2 : 0) | (disabled ? 4 : 0);
      const assisted = isAssisted(world, local);
      const aaKey = `${hero.idx}:${role}:${assisted}:${world.awaitingPilot}`;
      const aaDash = String(Math.round(326.73 * Math.min(1, aaCd / Math.max(0.2, cfg.cd || 0.6))));

      if (c.attackKey !== aaKey) {
        c.attackKey = aaKey;
        drawEmblem(ui.icon, 'attack');
        ui.btn.classList.toggle('assisted', assisted);
        ui.btn.classList.toggle('ready-to-start', Boolean(assisted && world.awaitingPilot));
        if (ui.title) ui.title.textContent = assisted ? '普攻' : cfg.name || '普攻';
        ui.btn.setAttribute('title', assisted ? '按住普攻或 J 自动前进，松手停下。命中四次触发灵爆。'
          : `J / 鼠标左键 · ${cfg.name}：${cfg.desc || ''}`);
        if (ui.pips[3]) ui.pips[3].hidden = !assisted;
        c.attackCombo = -1;
      }
      const count = assisted ? local.starCharge || 0 : aaCombo;
      if (c.attackCombo !== count) {
        c.attackCombo = count;
        for (let p = 0; p < ui.pips.length; p++) {
          ui.pips[p].classList.toggle('lit', p < count);
        }
        ui.btn.setAttribute('aria-description', assisted ? '按住普攻或 J 自动前进，灵爆已蓄能 ' + count + ' 格'
          : `${cfg.name}（J / 左键）：${aaCombo >= 2 ? '第3击强化就绪' : '就绪'}`);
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
    renderLeaderboard(this, world, force, LEADERBOARD_HEAD_HTML);
  }

  renderAwards(id, unlocked) {
    const row = this._el(id);
    if (!row) return;
    row.hidden = !unlocked?.length;
    row.textContent = row.hidden ? '' : '新成就 · ' + unlocked.map(a => a.name).join('、');
  }

  destroy() {
    this.unwatchMotion();
    this.clearKillFeed();
  }
}
