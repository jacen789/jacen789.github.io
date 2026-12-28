import { syncCastList, watchIntent } from './cast-list.js';
import { CONDITIONS, nextSkyChange } from '../core/river-weather.js';
import { pilotSight } from '../core/team-sight.js';
import { watchReducedMotion } from '../../../../shared/app-kit.js';
import { drawEmblem } from './emblems.js';
import { assistPrompt, battleGoal, formatElapsed } from '../core/battle-guide.js';
import {
  AI_STANCE_LABELS,
  ARENA_BASES,
  CAMERA_VIEW_MODES,
  DEFAULT_CAMERA_MODE,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  SPEED_LEVELS,
  TEAM_BLUE,
  TEAM_META,
  getHeroMaxHp,
  levelProgress,
} from '../core/constants.js';
import { getMechLength } from '../core/roster.js';
import { getTeamBase, isBaseShielded } from '../engine/objectives.js';
import { renderGameOverModal, renderLeaderboard } from './scoreboard-view.js';
import {
  clearHudKillFeed,
  pushHudKillFeed,
  syncHudPortal,
  syncHudSkillPads,
} from './hud-skills.js';

export const LEADERBOARD_HEAD_HTML =
  '<div class="lb-head-row"><span>神兽</span><span>等级<small>灵印</small></span><span>K/D/A<small>助疗</small></span><span>伤害<small>总治疗</small></span><span>经验</span></div>';

export class HudView {
  constructor(doc = typeof document !== 'undefined' ? document : null) {
    this.doc = doc;
    this.unwatchMotion = watchReducedMotion(reduced => { this.reducedMotion = reduced; });
    this.leaderboardExpanded = false;
    this.objectiveVisible = false;
    this.inlineSiege = null;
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
    this.elForecast = this._el('hud-forecast');
    this.elGoal = this._el('hud-objective');
    this.elTeamScore = this._el('hud-team-score');
    this.elDefence = this._el('hud-defence');
    this.elBlueTowers = this._el('hud-blue-towers');
    this.elLbBlueTowers = this._el('lb-ally-towers');
    this.elLbBlueJade = this._el('lb-ally-jade');
    this.elRedTowers = this._el('hud-red-towers');
    this.elLbRedTowers = this._el('lb-enemy-towers');
    this.elLbRedJade = this._el('lb-enemy-jade');
    this.elTacticalMap = this._el('tactical-map');
    this.elMapToggle = this._el('btn-lb-map');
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
    this.recall = this._el('btn-recall');
    this.recallAction = this._el('recall-action');
    this.recallTime = this._el('recall-time');
    this.portal = this._el('btn-portal');
    this.portalAction = this._el('portal-action');
    this.portalExit = this._el('portal-exit');
    this.elAssistHint = this._el('assist-hint');
    this.elAssistAction = this._el('assist-action');
    this.elAssistDetail = this._el('assist-detail');
    this.elAiReason = this._el('hud-ai-reason');
    this.elCastList = this._el('observed-casts');
    this.elBtnAiStance = this._el('btn-ai-stance');
    this._killFeedItems = [];

    this.elBtnLeaveDuel = this._el('btn-leave-duel');
    this.elBtnPause = this._el('btn-pause');
    this.elBtnAI = this._el('btn-ai');
    this.elBtnCamMode = this._el('btn-cam-mode');
    this.elPracticeCamera = this._el('practice-camera');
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
      const modeId = cameraMode || DEFAULT_CAMERA_MODE;
      const modeCfg = CAMERA_VIEW_MODES.find((m) => m.id === modeId);
      const icon = modeId === 'wide' ? '🔭' : modeId === 'standard' ? '🎯' : '👁️';
      const label = modeCfg?.shortLabel || '近景';
      if (this.elPracticeCamera) {
        this.elPracticeCamera.textContent = label;
        this.elPracticeCamera.setAttribute?.('aria-label', '切换镜头，当前' + label);
      }
      this.elBtnCamMode.classList?.toggle?.('cam-clear', modeId !== 'standard');
      this._setBtnIconLabel(this.elBtnCamMode, icon, label);
      this.elBtnCamMode.setAttribute?.('aria-label', `镜头 · ${label}`);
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

  syncPauseOverlay(paused, isMultiplayer = false) {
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
    this.battleLog?.showHighlight?.(world);
    this._el('btn-play-again')?.focus?.({ preventScroll: true });
  }

  _syncBaseCrystalBars(world, myTeam) {
    const c = this._cache;
    const defaultMax = ARENA_BASES[0].maxHp;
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
    // The first breach changes the race. Until then the two identical
    // full life bars say less than the number of defences still standing.
    if (this.elDefence) {
      const tracking = bShield && rShield && !bAtk && !rAtk && bHp === bMax && rHp === rMax;
      let blue = 0, red = 0;
      for (const s of world.structures || []) {
        if (s.kind !== 'turret' || s.destroyed || s.hp <= 0) continue;
        if (s.team === myTeam) blue++;
        else red++;
      }
      if (c.tracking !== tracking || c.blueTowers !== blue || c.redTowers !== red ||
          c.blueBaseHp !== bHp || c.redBaseHp !== rHp) {
        c.tracking = tracking;
        c.blueTowers = blue;
        c.redTowers = red;
        this.elDefence.classList.toggle('tracking-towers', tracking);
        this.elDefence.setAttribute('aria-label', tracking
          ? `剩余开明门，我方 ${blue}，敌方 ${red}`
          : `木禾生命，我方 ${bHp}，敌方 ${rHp}`);
        this.elBlueTowers.textContent = this.elLbBlueTowers.textContent = String(blue);
        this.elRedTowers.textContent = this.elLbRedTowers.textContent = String(red);
        this.elLbBlueJade.textContent = String(bHp);
        this.elLbRedJade.textContent = String(rHp);
      }
    }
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
        this.elBlueBaseBar.title = bShield ? '我方防线，木禾有护盾' : '我方木禾，无护盾';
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
        this.elRedBaseBar.title = rShield ? '敌方防线，木禾有护盾' : '敌方木禾，无护盾';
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
    this.signals?.refresh(world, local);
    syncCastList(this.elCastList, c, world, local);
    const hIdx = local?.heroIdx ?? world.preferredHeroIdx ?? DEFAULT_HERO_IDX;
    const hero = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
    const len = local ? Math.max(getMechLength(local), local.netLen || 0) : 5;
    const power = len + (local?.xpRemainder || 0) / 100;
    const progress = levelProgress(power);
    const { tier } = progress;
    const kills = local?.kills || 0;
    const deaths = local?.deaths || 0;
    const aiVisible = Boolean(world.state === 'playing' && world.aiEnabled);
    const goalHint = '斩断敌方木禾获胜';
    if (c.goalHint !== goalHint) {
      c.goalHint = goalHint;
      const lbHint = this._qs('.lb-goal-hint') || this._qs('.lb-hint');
      if (lbHint) lbHint.textContent = goalHint;
    }

    // Guests interpolate snapshots without advancing the local simulation.
    let weatherHint = '', nextMark = '';
    if (this.elClock) {
      const seconds = matchTimeMs == null ? world.simTime || 0 : matchTimeMs / 1000;
      const time = Math.floor(seconds);
      if (c.elapsed !== time) {
        c.elapsed = time;
        this.elClock.textContent = formatElapsed(time);
      }
      const reach = Math.round(pilotSight(world.weather));
      const sky = CONDITIONS[world.weather?.condition];
      const soon = !world.practice && nextSkyChange(world.weather, seconds);
      const forecast = soon ? soon.seconds + ' 秒后' + soon.name : '';
      const phase = world.weather?.phase;
      const mark = sky?.sign || (phase === '黎明' ? '曙' : phase === '涨水' || phase === '夜雨' ? '雨' : '');
      if (sky && world.weather.conditionAge < 2.8) weatherHint = sky.hint;
      if (soon) nextMark = soon.sign + soon.seconds + 's';
      if (c.sight !== reach || c.mark !== mark || c.sky !== sky || c.forecast !== forecast) {
        c.mark = mark;
        c.sky = sky;
        c.forecast = forecast;
        if (mark) this.elClock.setAttribute?.('data-weather', mark);
        else this.elClock.removeAttribute?.('data-weather');
        if (soon) this.elClock.setAttribute?.('data-forecast', String(soon.seconds));
        else this.elClock.removeAttribute?.('data-forecast');
        c.sight = reach;
        this.elClock.classList.toggle('moonlit', reach <= 520);
        this.elClock.title = (forecast ? forecast + '。' : '') + (sky ? sky.name + ' · ' + sky.cue + '。' : '') + '陆地视野 ' + reach + ' 步' + (reach < 560 ? ' · 刚出手、受击或在花光下，560 步内可见' : '');
      }
    }
    if (this.elGoal) {
      const goal = battleGoal(world.structures, local, world);
      // A pilot can cross a lane while heading for a boss. During auto
      // play the dock already names that plan, not the road underfoot.
      if (goal?.alert) weatherHint = '';
      const label = weatherHint || (aiVisible && local && !local.dead && !goal?.alert ? '' : goal?.label || '查看战绩');
      if (this.elForecast) {
        const chip = goal?.alert || label.length > 6 ? '' : nextMark;
        if (c.chip !== chip) this.elForecast.textContent = c.chip = chip;
      }
      // Keep an acknowledged warning folded through its fade-out. If
      // another danger takes the slot, the original notice can still show.
      const alarm = world.banner;
      const matches = goal?.alert ? goal.target.id === alarm?.siegeId : this.inlineSiege === alarm;
      this.inlineSiege = this.objectiveVisible && alarm?.siegeId && matches ? alarm : null;
      if (c.alert !== Boolean(goal?.alert)) {
        c.alert = Boolean(goal?.alert);
        this.elGoal.classList?.toggle('urgent', c.alert);
      }
      if (c.objective !== label) {
        c.objective = label;
        this.elGoal.classList?.toggle('sky-hint', Boolean(weatherHint));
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
      const hide = world.state !== 'playing' || (!isDead && Boolean((world.banner && world.banner !== this.inlineSiege) || world._camPeek?.active));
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
    if (this.elLength && c.length !== power) {
      c.length = power;
      this.elLength.textContent = progress.needed ? `${Number(progress.earned.toFixed(2))}/${progress.needed}` : '满级';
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
    if (hideReason) c.cover = null;
    if (aiVisible) {
      const reasonStr = watchIntent(c, world, local);
      const stanceStr = AI_STANCE_LABELS[world.aiStance] || AI_STANCE_LABELS.balanced;
      if (this.elAiReason && c.aiReason !== reasonStr) {
        c.aiReason = reasonStr;
        // Keep the lane and tower together on the narrowest docks.
        if (reasonStr.length > 4 && this.doc) {
          const split = Math.max(2, reasonStr.length - 4);
          this.elAiReason.replaceChildren(reasonStr.slice(0, split), this.doc.createElement('wbr'), reasonStr.slice(split));
        } else {
          this.elAiReason.textContent = reasonStr;
        }
      }
      if (this.elBtnAiStance && c.aiStance !== stanceStr) {
        c.aiStance = stanceStr;
        this.elBtnAiStance.textContent = stanceStr;
        this.elBtnAiStance.setAttribute('aria-label', '切换 AI 策略，当前' + stanceStr);
      }
    }

    const assists = Math.max(local?.assists || 0, world.duelStats?.[local?.playerId]?.assists || 0);
    const scoreStr = `${kills} / ${deaths} / ${assists}`;
    if (this.elScore && c.score !== scoreStr) {
      c.score = scoreStr;
      this.elScore.textContent = scoreStr;
    }
    if (multiplayerActive) {
      // The connection monitor owns the caption until we leave the room.
      c.decay = null;
      return;
    }

    const decayStr = (world.comboCount || 0) > 0
      ? `${world.comboCount} 连击`
      : '击败 / 倒下 / 助攻';
    const warn = (world.comboCount || 0) >= 2;
    const bestStr = `最佳 ${bestKills} 杀`;

    if (this.elDecay && c.decay !== decayStr) {
      c.decay = decayStr;
      this.elDecay.textContent = decayStr;
      this.elDecay.removeAttribute?.('title');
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
    clearHudKillFeed(this);
  }

  pushKillFeed(entry, myTeam = TEAM_BLUE) {
    pushHudKillFeed(this, entry, myTeam);
  }

  syncPortal(world, local) {
    syncHudPortal(this, world, local);
  }

  syncSkillPads(world) {
    syncHudSkillPads(this, world);
  }

  showTacticalMap(show) {
    this.signals?.clear();
    this.battleLog?.closeLive();
    if (!this.elMapToggle) return;
    this.elLeaderboard.classList.toggle('show-map', show);
    this.elMapToggle.textContent = show ? '看战绩' : '战术图';
    this.elMapToggle.setAttribute('aria-expanded', String(show));
  }

  toggleLeaderboard(world, force = null) {
    this.leaderboardExpanded = force === null ? !this.leaderboardExpanded : Boolean(force);
    if (!this.leaderboardExpanded) this.showTacticalMap(false);
    this.elLeaderboard?.classList?.toggle?.('expanded', this.leaderboardExpanded);
    this.syncLeaderboard(world, true);
    return this.leaderboardExpanded;
  }

  syncLeaderboard(world, force = false) {
    if (this.leaderboardExpanded) this.battleLog?.refresh(world);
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
