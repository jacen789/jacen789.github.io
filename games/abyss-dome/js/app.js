import { setupLightDismissFallback } from '../../../shared/dialog.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { celebrate } from '../../../shared/celebrate.js';
// Browser controller, HUD synchronization, modal management, input & persistence
// for Abyss Dome (穹渊矿卫 · ABYSS DOME). 100% Node-safe imports.

import {
  DOMES,
  DOME_LIST,
  REPAIR_COST,
  UPGRADE_BRANCHES,
  UPGRADE_ORDER,
  UPGRADES,
  WORLD,
} from './data.js';
import { AbyssDomeGame, PHASES, getDailyKey } from './engine.js';
import { AbyssDomeRenderer } from './render.js';
import { AbyssDomeAudio } from './audio.js';

export const STORAGE_KEY = 'abyss_dome_v1';

export function createDefaultCareer() {
  return {
    bestWave: 0,
    bestScore: 0,
    wins: 0,
    relicsFound: 0,
    dailyCleared: '',
  };
}

function resolveStorage(storage) {
  if (storage) return storage;
  if (typeof window !== 'undefined') {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }
  return null;
}

export function loadCareer(storage = null) {
  const store = resolveStorage(storage);
  const base = createDefaultCareer();
  if (!store) return base;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    return {
      bestWave: Number.isFinite(parsed?.bestWave) ? Math.max(0, Math.floor(parsed.bestWave)) : 0,
      bestScore: Number.isFinite(parsed?.bestScore) ? Math.max(0, Math.floor(parsed.bestScore)) : 0,
      wins: Number.isFinite(parsed?.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      relicsFound: Number.isFinite(parsed?.relicsFound) ? Math.max(0, Math.floor(parsed.relicsFound)) : 0,
      dailyCleared: typeof parsed?.dailyCleared === 'string'
        ? parsed.dailyCleared
        : (parsed?.dailyCleared ? getDailyKey() : ''),
    };
  } catch {
    return base;
  }
}

export function saveCareer(career, storage = null) {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(career));
    return true;
  } catch {
    return false;
  }
}

export function recordRunResult(career, {
  wave = 1,
  score = 0,
  victory = false,
  relicsFound = 0,
  daily = false,
  dailyKey = getDailyKey(),
} = {}) {
  const prev = career || createDefaultCareer();
  const safeWave = Math.max(1, Math.floor(wave));
  const safeScore = Math.max(0, Math.floor(score));
  const safeRelics = Math.max(0, Math.floor(relicsFound));
  const next = {
    bestWave: Math.max(prev.bestWave, safeWave),
    bestScore: Math.max(prev.bestScore, safeScore),
    wins: prev.wins + (victory ? 1 : 0),
    relicsFound: prev.relicsFound + safeRelics,
    dailyCleared: (daily && victory) ? dailyKey : prev.dailyCleared,
  };
  return {
    career: next,
    isNewBest: safeScore > prev.bestScore,
  };
}

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

function formatCost(cost) {
  if (!cost) return '已满级';
  const parts = [];
  if (cost.iron) parts.push(`${cost.iron} 铁`);
  if (cost.cobalt) parts.push(`${cost.cobalt} 钴`);
  if (cost.energy) parts.push(`${cost.energy} 晶`);
  return parts.join(' + ') || '免费';
}


function boot() {
  const screenAwake = new ScreenAwake();
  const canvas = document.getElementById('ad-canvas');
  const canvasWrap = document.getElementById('ad-canvas-wrap');
  if (!canvas || !canvasWrap) return;

  const params = new URLSearchParams(window.location.search);
  const initialDaily = params.get('mode') === 'daily';
  const initialDome = DOMES[params.get('dome')] ? params.get('dome') : 'laser';

  const game = new AbyssDomeGame({ domeId: initialDome, daily: initialDaily });
  const renderer = new AbyssDomeRenderer(canvas);
  const audio = new AbyssDomeAudio();

  let career = loadCareer();
  let activeBranch = 'dig';
  let pendingDomeId = initialDome;
  let autoFireDefense = true;
  let firePointerId = null;
  let runRecorded = false;
  let toastTimer = null;

  // Motion preference sync
  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (motionQuery) {
    renderer.setReducedMotion(motionQuery.matches);
    motionQuery.addEventListener?.('change', (ev) => renderer.setReducedMotion(ev.matches));
  }

  const dom = {
    dailyTag: document.getElementById('ad-daily-tag'),
    phaseLabel: document.getElementById('ad-phase-label'),
    waveVal: document.getElementById('ad-wave-val'),
    hpPill: document.getElementById('ad-hp-pill'),
    hpVal: document.getElementById('ad-hp-val'),
    ironVal: document.getElementById('ad-iron-val'),
    cobaltVal: document.getElementById('ad-cobalt-val'),
    energyVal: document.getElementById('ad-energy-val'),
    relicVal: document.getElementById('ad-relic-val'),
    modeStandard: document.getElementById('ad-mode-standard'),
    modeDaily: document.getElementById('ad-mode-daily'),
    domeBtn: document.getElementById('ad-dome-btn'),
    restartBtn: document.getElementById('ad-restart-btn'),
    rulesBtn: document.getElementById('ad-rules-btn'),
    muteBtn: document.getElementById('ad-mute-btn'),

    etaBar: document.getElementById('ad-eta-bar'),
    etaBadge: document.getElementById('ad-eta-badge'),
    etaReadout: document.getElementById('ad-eta-readout'),
    etaFill: document.getElementById('ad-eta-fill'),
    etaNotch: document.getElementById('ad-eta-notch'),

    floatBar: document.getElementById('ad-dome-float-bar'),
    floatWorkshop: document.getElementById('ad-float-workshop'),
    floatDefend: document.getElementById('ad-float-defend'),
    toast: document.getElementById('ad-toast'),

    scoreVal: document.getElementById('ad-score-val'),
    domeName: document.getElementById('ad-dome-name'),
    domeSub: document.getElementById('ad-dome-sub'),
    stratumVal: document.getElementById('ad-stratum-val'),
    cargoVal: document.getElementById('ad-cargo-val'),
    droneVal: document.getElementById('ad-drone-val'),
    warpVal: document.getElementById('ad-warp-val'),
    shaftHint: document.getElementById('ad-shaft-hint'),
    gadgetList: document.getElementById('ad-gadget-list'),

    workshopBtn: document.getElementById('ad-workshop-btn'),
    sonarBtn: document.getElementById('ad-sonar-btn'),
    sonarLabel: document.getElementById('ad-sonar-label'),
    warpBtn: document.getElementById('ad-warp-btn'),
    warpLabel: document.getElementById('ad-warp-label'),
    tossBtn: document.getElementById('ad-toss-btn'),
    overchargeBtn: document.getElementById('ad-overcharge-btn'),
    overchargeLabel: document.getElementById('ad-overcharge-label'),
    autofireBtn: document.getElementById('ad-autofire-btn'),
    autofireLabel: document.getElementById('ad-autofire-label'),

    joystick: document.getElementById('ad-joystick'),
    joystickKnob: document.getElementById('ad-joystick-knob'),
    touchSonar: document.getElementById('ad-touch-sonar'),
    touchWarp: document.getElementById('ad-touch-warp'),
    touchToss: document.getElementById('ad-touch-toss'),
    touchPrimary: document.getElementById('ad-touch-primary'),

    workshopDialog: document.getElementById('ad-workshop-dialog'),
    upgradeGrid: document.getElementById('ad-upgrade-grid'),
    wsIron: document.getElementById('ad-ws-iron'),
    wsCobalt: document.getElementById('ad-ws-cobalt'),
    wsEnergy: document.getElementById('ad-ws-energy'),
    wsRepairBtn: document.getElementById('ad-ws-repair-btn'),

    domeDialog: document.getElementById('ad-dome-dialog'),
    domeGrid: document.getElementById('ad-dome-grid'),
    domeLaunchBtn: document.getElementById('ad-dome-launch-btn'),

    rulesDialog: document.getElementById('ad-rules-dialog'),
    rulesCareer: document.getElementById('ad-rules-career'),

    summaryDialog: document.getElementById('ad-summary-dialog'),
    summaryEyebrow: document.getElementById('ad-summary-eyebrow'),
    summaryTitle: document.getElementById('ad-summary-title'),
    summaryNote: document.getElementById('ad-summary-note'),
    summaryGrid: document.getElementById('ad-summary-grid'),
    summaryEndlessBtn: document.getElementById('ad-summary-endless-btn'),
    summaryDailyBtn: document.getElementById('ad-summary-daily-btn'),
    summaryRetryBtn: document.getElementById('ad-summary-retry-btn'),
  };

  const allDialogs = [dom.workshopDialog, dom.domeDialog, dom.rulesDialog, dom.summaryDialog];
  allDialogs.forEach((dlg) => {
    setupLightDismissFallback(dlg);
    dlg?.addEventListener('close', syncPauseState);
  });

  function syncPauseState() {
    const anyOpen = allDialogs.some((d) => d && d.open);
    game.paused = anyOpen;
    if (anyOpen) clearInput();
  }

  function showToast(message, durationMs = 2400) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      dom.toast.hidden = true;
    }, durationMs);
  }

  // Subscribe audio & UI events from simulation engine
  game.onEvent((evt) => {
    switch (evt.type) {
      case 'tile_broken':
        audio.playTileBreak(evt.oreType !== 0 || evt.wasRelic);
        break;
      case 'ore_pickup':
        audio.playOrePickup();
        break;
      case 'ore_deposited':
        audio.playOreDeposit();
        break;
      case 'ore_tossed':
        audio.playOreToss();
        break;
      case 'sonar_pulse':
        audio.playSonar(evt.relicsRevealed > 0);
        if (evt.relicsRevealed > 0) {
          showToast(`地质声呐锁定 ${evt.relicsRevealed} 座远古遗物舱！金色轮廓已高亮`, 3000);
        }
        break;
      case 'warp_recall':
        audio.playWarp();
        showToast(evt.deposited > 0 ? `紧急折跃归位！已入库 ${evt.deposited} 份矿石` : '紧急折跃归位穹顶！');
        break;
      case 'eta_warning':
        audio.playEtaWarning();
        showToast(game.warpCharges ? '立即折跃或沿中央竖井上升' : '折跃已耗尽，立即沿中央竖井上升！', 3200);
        break;
      case 'phase_defense':
        audio.playWaveAlarm(evt.boss);
        if (dom.workshopDialog?.open) dom.workshopDialog.close();
        showToast(evt.boss ? `⚠ 终局首领波次：${evt.title}！` : `异虫来袭 · 第 ${evt.wave} 波：${evt.title}`, 2800);
        break;
      case 'weapon_fire':
        if (evt.domeId === 'flak') audio.playFlakFire();
        else if (evt.domeId === 'arc') audio.playArcZap();
        break;
      case 'flak_explode':
        audio.playFlakExplode();
        break;
      case 'overcharge_used':
        audio.playOvercharge();
        break;
      case 'enemy_killed':
        audio.playEnemyPop(evt.boss);
        break;
      case 'dome_hit':
        audio.playDomeHit();
        break;
      case 'upgrade_purchased':
      case 'dome_repaired':
        audio.playUpgrade();
        renderWorkshop();
        break;
      case 'relic_found':
        audio.playRelicFound();
        showToast(`✦ 遗物觉醒：${evt.gadget?.name}！${evt.gadget?.desc || ''}`, 3800);
        renderGadgets();
        break;
      case 'wave_cleared':
        audio.playWaveClear();
        showToast(`第 ${evt.clearedWave} 波肃清！已在穹顶停靠，按 U 进入科技工坊`, 2800);
        break;
      case 'victory':
        audio.playVictory();
        celebrate('win');
        openSummary(true);
        break;
      case 'defeat':
        audio.playDefeat();
        openSummary(false);
        break;
      default:
        break;
    }
  });

  function startNewRun({ domeId = game.domeId, daily = game.daily } = {}) {
    runRecorded = false;
    game.reset({ domeId, daily });
    pendingDomeId = game.domeId;

    // Sync query params cleanly without reload
    try {
      const nextUrl = new URL(window.location.href);
      if (daily) nextUrl.searchParams.set('mode', 'daily');
      else nextUrl.searchParams.delete('mode');
      nextUrl.searchParams.set('dome', game.domeId);
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // Ignore history errors in restricted contexts
    }

    syncModeButtons();
    renderGadgets();
    updateHud();
    showToast(
      daily
        ? `✦ 每日陨星掘进 (${game.dailyKey}) · ${game.domeSpec.name} 已部署`
        : `${game.domeSpec.name} 就绪！WASD 掘进，E 声呐探矿，Q 紧急折跃`,
      2600
    );
  }

  function syncModeButtons() {
    dom.modeStandard.classList.toggle('is-active', !game.daily);
    dom.modeStandard.setAttribute('aria-pressed', String(!game.daily));
    dom.modeDaily.classList.toggle('is-active', game.daily);
    dom.modeDaily.setAttribute('aria-pressed', String(game.daily));
    dom.dailyTag.hidden = !game.daily;
    if (game.daily) {
      dom.dailyTag.textContent = career.dailyCleared === game.dailyKey ? '✦ 每日已通关' : `✦ 每日 ${game.dailyKey}`;
    }
  }

  // =========================================================================
  // Workshop Modal Rendering (Pauses Countdown Cleanly)
  // =========================================================================
  function openWorkshop() {
    if (game.status !== 'playing') return;
    if (game.phase !== PHASES.MINING) {
      showToast('防卫波次进行中，击退本波虫潮后即可打开科技工坊！');
      return;
    }
    if (!game.isMinerInDome()) {
      showToast('请先返回穹顶（或按 Q 紧急折跃）再进入科技工坊！');
      return;
    }
    game.miner.carrying.length > 0 && game._depositMinerCargo();
    renderWorkshop();
    dom.workshopDialog.showModal();
    syncPauseState();
  }

  function renderWorkshop() {
    dom.wsIron.textContent = String(game.resources.iron);
    dom.wsCobalt.textContent = String(game.resources.cobalt);
    dom.wsEnergy.textContent = String(game.resources.energy);

    const canRepair = game.domeHp < game.domeMaxHp && game.canAfford(REPAIR_COST);
    dom.wsRepairBtn.disabled = !canRepair;
    dom.wsRepairBtn.textContent = game.domeHp >= game.domeMaxHp
      ? '穹顶装甲已满'
      : `纳米修复 (+35% HP · ${formatCost(REPAIR_COST)})`;

    document.querySelectorAll('.ad-tab-btn').forEach((btn) => {
      const isSelected = btn.dataset.branch === activeBranch;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
    });

    const cards = [];
    for (const id of UPGRADE_ORDER) {
      const spec = UPGRADES[id];
      if (spec.branch !== activeBranch) continue;
      const lvl = game.upgradeLevels[id];
      const maxed = lvl >= spec.maxLevel;
      const cost = game.getNextUpgradeCost(id);
      const affordable = !maxed && game.canAfford(cost);
      const curStats = game.getUpgradeStats(id);
      const nextStats = !maxed ? spec.levels[lvl - spec.startLevel + 1] : null;

      const card = el('article', 'ad-upgrade-card');
      card.dataset.affordable = String(affordable);

      const top = el('div', 'ad-upgrade-top');
      top.append(
        el('span', 'ad-upgrade-name', spec.name),
        el('span', 'ad-upgrade-lvl ad-mono', `Lv.${lvl}/${spec.maxLevel}`)
      );

      const pips = el('div', 'ad-pips');
      for (let i = 1; i <= spec.maxLevel; i += 1) {
        pips.append(el('span', i <= lvl ? 'ad-pip is-filled' : 'ad-pip'));
      }

      const desc = el('p', 'ad-upgrade-desc', spec.desc);
      const eff = el(
        'div',
        'ad-upgrade-effect',
        maxed ? `当前：${curStats.summary}（已满级）` : `当前：${curStats.summary} → 下一级：${nextStats.summary}`
      );

      const buyBtn = el(
        'button',
        'ad-buy-btn',
        maxed ? '✦ 已达最高科技' : `升级 · ${formatCost(cost)}`
      );
      buyBtn.type = 'button';
      buyBtn.disabled = !affordable;
      buyBtn.addEventListener('click', () => {
        game.purchaseUpgrade(id);
      });

      card.append(top, pips, desc, eff, buyBtn);
      cards.push(card);
    }

    dom.upgradeGrid.replaceChildren(...cards);
  }

  // =========================================================================
  // Dome Selector, Rules & Run Summary Dialogs
  // =========================================================================
  function openDomeSelector() {
    pendingDomeId = game.domeId;
    renderDomeCards();
    dom.domeDialog.showModal();
    syncPauseState();
  }

  function renderDomeCards() {
    const cards = DOME_LIST.map((d) => {
      const btn = el('button', `ad-dome-card${pendingDomeId === d.id ? ' is-selected' : ''}`);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(pendingDomeId === d.id));
      btn.append(
        el('span', 'ad-eyebrow', d.en),
        el('strong', 'ad-upgrade-name', d.name),
        el('span', 'ad-dome-tag', d.tagline),
        el('p', 'ad-upgrade-desc', d.desc),
        el('span', 'ad-upgrade-effect ad-mono', `初始装甲 ${d.baseHp} · 过载技：${d.overchargeName}`)
      );
      btn.addEventListener('click', () => {
        pendingDomeId = d.id;
        renderDomeCards();
      });
      return btn;
    });
    dom.domeGrid.replaceChildren(...cards);
  }

  function openRules() {
    const stats = [
      { k: '历史最高波次', v: `第 ${career.bestWave} 波` },
      { k: '最高远征积分', v: String(career.bestScore) },
      { k: '累计通关次数', v: String(career.wins) },
      { k: '累计发掘遗物', v: String(career.relicsFound) },
    ];
    dom.rulesCareer.replaceChildren(
      ...stats.map((s) => {
        const box = el('div', 'ad-stat-box');
        box.append(el('span', 'ad-stat-k', s.k), el('strong', 'ad-stat-v ad-mono', s.v));
        return box;
      })
    );
    dom.rulesDialog.showModal();
    syncPauseState();
  }

  function openSummary(victory) {
    if (!runRecorded) {
      runRecorded = true;
      const res = recordRunResult(career, {
        wave: game.wave,
        score: game.score,
        victory,
        relicsFound: game.relicsFound,
        daily: game.daily,
        dailyKey: game.dailyKey,
      });
      career = res.career;
      saveCareer(career);
      syncModeButtons();
    }

    const reasonText = game.victoryReason === 'relics'
      ? '全部 3 座深渊远古遗物舱已唤醒！轨道共鸣脉冲彻底净化了小行星带。'
      : '你成功击破第 10 波终局首领「星渊利维坦」，牢牢守住了矿卫穹顶！';

    dom.summaryEyebrow.textContent = victory ? 'EXPEDITION VICTORY · 远征大捷' : 'DOME BREACHED · 穹顶失守';
    dom.summaryTitle.textContent = victory
      ? (game.victoryReason === 'relics' ? '远古遗物觉醒胜利！' : '星渊利维坦已击破！')
      : `止步第 ${game.wave} 波虫潮`;
    dom.summaryNote.textContent = victory
      ? `${reasonText} 可点击「继续无尽深渊」冲击更高波次纪录。`
      : '穹顶装甲归零。下次可尽早用 3 铁矿部署自动运矿无人机，并用声呐 (E) 与折跃锚 (Q) 抢占高阶钴晶！';

    const rows = [
      { k: '远征积分', v: String(game.score) },
      { k: '抵达波次', v: `第 ${game.wave} 波` },
      { k: '发掘遗物', v: `${game.relicsFound} / ${WORLD.RELIC_GOAL}` },
      { k: '歼灭异虫', v: String(game.totalKills) },
      { k: '掘进岩块', v: String(game.tilesDug) },
      { k: '历史最高分', v: String(career.bestScore) },
    ];
    dom.summaryGrid.replaceChildren(
      ...rows.map((item) => {
        const box = el('div', 'ad-stat-box');
        box.append(el('span', 'ad-stat-k', item.k), el('strong', 'ad-stat-v ad-mono', item.v));
        return box;
      })
    );

    dom.summaryEndlessBtn.hidden = !victory;
    dom.summaryDialog.showModal();
    syncPauseState();
  }

  function renderGadgets() {
    if (game.activeGadgets.length === 0) {
      dom.gadgetList.replaceChildren(el('p', 'ad-gadget-empty', '按 E 释放地质声呐，探测深层金色遗物舱！'));
      return;
    }
    const chips = game.activeGadgets.map((g) => {
      const chip = el('span', 'ad-gadget-chip', `✦ ${g.name}`);
      chip.title = g.desc;
      return chip;
    });
    dom.gadgetList.replaceChildren(...chips);
  }

  // =========================================================================
  // Live HUD Telemetry Synchronization
  // =========================================================================
  function updateHud() {
    const snap = game.getSnapshot();
    const isMining = snap.phase === PHASES.MINING;

    dom.phaseLabel.textContent = isMining ? '深渊掘矿' : '穹顶死守';
    dom.waveVal.textContent = snap.endlessMode
      ? `无尽第 ${snap.wave} 波`
      : `第 ${snap.wave}/${WORLD.WIN_WAVE} 波`;

    dom.hpVal.textContent = snap.domeShield > 0
      ? `${snap.domeHp}/${snap.domeMaxHp} (+${snap.domeShield})`
      : `${snap.domeHp}/${snap.domeMaxHp}`;
    dom.hpPill.dataset.low = String(snap.domeHp / Math.max(1, snap.domeMaxHp) <= 0.3);

    dom.ironVal.textContent = String(snap.resources.iron);
    dom.cobaltVal.textContent = String(snap.resources.cobalt);
    dom.energyVal.textContent = String(snap.resources.energy);
    dom.relicVal.textContent = `${snap.relicsFound}/${snap.relicGoal}`;
    dom.scoreVal.textContent = `积分 ${snap.score}`;

    dom.domeName.textContent = game.domeSpec.name;
    dom.domeSub.textContent = game.domeSpec.tagline;
    dom.stratumVal.textContent = isMining ? snap.stratum : '高空防线';
    dom.cargoVal.textContent = `${snap.carrying} / ${snap.carryCap}`;
    dom.droneVal.textContent = `${snap.dronesCount} 架`;
    dom.warpVal.textContent = `${snap.warpCharges} 次`;
    dom.shaftHint.textContent = `中央竖井 ${game.getUpgradeStats('shaft').liftMult}× 急升`;

    // Live Return ETA Safety Bar (Criticism #2!)
    if (isMining) {
      const eta = snap.eta;
      const pctLeft = Math.max(0, Math.min(100, (snap.phaseTimer / Math.max(1, snap.phaseDuration)) * 100));
      const notchPct = Math.max(3, Math.min(96, ((eta.eta + 3.0) / Math.max(1, snap.phaseDuration)) * 100));

      dom.etaFill.style.width = `${pctLeft.toFixed(1)}%`;
      dom.etaNotch.hidden = eta.state === 'in_dome';
      dom.etaNotch.style.left = `${notchPct.toFixed(1)}%`;

      if (eta.state === 'in_dome') {
        dom.etaBar.dataset.tone = 'safe';
        dom.etaBadge.textContent = '已驻守穹顶';
        dom.etaReadout.textContent = `距来袭 ${snap.phaseTimer.toFixed(1)}s · 按 U 开工坊或 Space 迎战`;
      } else if (eta.state === 'danger') {
        dom.etaBar.dataset.tone = 'danger';
        dom.etaBadge.textContent = '⚠ 立即返航';
        dom.etaReadout.textContent = `返航需 ${eta.eta.toFixed(1)}s / 警报剩 ${snap.phaseTimer.toFixed(1)}s · ${snap.warpCharges ? '折跃可用' : '沿竖井上升'}`;
      } else if (eta.state === 'caution') {
        dom.etaBar.dataset.tone = 'caution';
        dom.etaBadge.textContent = '接近安全线';
        dom.etaReadout.textContent = `返航需 ${eta.eta.toFixed(1)}s / 警报剩 ${snap.phaseTimer.toFixed(1)}s`;
      } else {
        dom.etaBar.dataset.tone = 'safe';
        dom.etaBadge.textContent = snap.inShaft ? '磁轨急升中' : '安全掘进';
        dom.etaReadout.textContent = `返航需 ${eta.eta.toFixed(1)}s / 警报剩 ${snap.phaseTimer.toFixed(1)}s`;
      }
    } else {
      dom.etaBar.dataset.tone = 'defense';
      dom.etaNotch.hidden = true;
      dom.etaBadge.textContent = snap.boss ? '⚠ 首领决战' : `第 ${snap.wave} 波防卫`;
      const heatNote = game.domeId === 'laser'
        ? ` · 激光过载 ${Math.round(game.laserHeat)}%${game.laserHeat >= 55 ? ' (穿刺!)' : ''}`
        : '';
      dom.etaReadout.textContent = `${snap.waveTitle} · 剩余异虫 ${snap.enemiesLeft}${heatNote}`;
      const fillRatio = game.domeId === 'laser'
        ? Math.max(8, game.laserHeat)
        : Math.max(8, Math.min(100, (1 - snap.overchargeCooldown / game.domeSpec.overchargeCd) * 100));
      dom.etaFill.style.width = `${fillRatio.toFixed(1)}%`;
    }

    // Floating quick buttons inside canvas when docked in dome during mining
    dom.floatBar.hidden = !(isMining && snap.inDome);

    // Command Dock buttons state
    dom.workshopBtn.disabled = !isMining;
    dom.sonarBtn.disabled = !isMining || snap.sonarCooldown > 0;
    dom.sonarLabel.textContent = snap.sonarCooldown > 0
      ? `◎ 声呐 ${snap.sonarCooldown.toFixed(1)}s`
      : '◎ 地质声呐';

    dom.warpBtn.disabled = !isMining || snap.warpCharges <= 0 ||
      (snap.eta.state === 'in_dome' && !snap.carrying);
    dom.touchWarp.disabled = dom.warpBtn.disabled;
    dom.touchWarp.querySelector('span').textContent = snap.warpCharges + '次';
    dom.touchSonar.disabled = dom.sonarBtn.disabled;
    dom.touchSonar.querySelector('span').textContent = snap.sonarCooldown > 0
      ? Math.ceil(snap.sonarCooldown) + 's' : '就绪';
    dom.warpLabel.textContent = `⚡ 紧急折跃 (${snap.warpCharges})`;
    dom.tossBtn.disabled = !isMining || snap.carrying <= 0;

    const overReady = !isMining && snap.overchargeCooldown <= 0 && snap.resources.energy >= game.domeSpec.overchargeCost;
    dom.overchargeBtn.disabled = !overReady;
    dom.overchargeLabel.textContent = snap.overchargeCooldown > 0
      ? `✦ 过载 ${snap.overchargeCooldown.toFixed(1)}s`
      : `✦ ${game.domeSpec.overchargeName} (${game.domeSpec.overchargeCost}晶)`;

    // Adapt touch primary button between Workshop (Mining) and Overcharge (Defense)
    if (dom.touchPrimary) {
      dom.touchPrimary.disabled = !isMining && !overReady;
      dom.touchPrimary.replaceChildren(
        document.createTextNode(isMining ? '工坊' : '过载'),
        el('span', '', isMining ? 'U' : snap.overchargeCooldown > 0 ? Math.ceil(snap.overchargeCooldown) + 's' : game.domeSpec.overchargeCost + '晶')
      );
    }
  }

  // =========================================================================
  // Keyboard, Pointer & Touch Input Wiring
  // =========================================================================
  const keys = new Set();
  const touchJoy = { active: false, pointerId: null, x: 0, y: 0 };

  function syncInputFromDevices() {
    let mx = 0;
    let my = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;

    if (touchJoy.active) {
      mx = touchJoy.x;
      my = touchJoy.y;
    }

    game.input.moveX = mx;
    game.input.moveY = my;

    if (game.phase === PHASES.DEFENSE) {
      if (Math.abs(mx) > 0.15) {
        game.input.aimMode = 'keys';
        game.input.turretTurn = mx;
      } else {
        game.input.turretTurn = 0;
      }
      game.input.fire = autoFireDefense || firePointerId !== null || keys.has('Space') || keys.has('KeyJ');
    } else {
      game.input.fire = false;
    }
  }

  window.addEventListener('keydown', (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const code = ev.code;
    if (ev.repeat && !code.startsWith('Arrow') && !['KeyA', 'KeyW', 'KeyD', 'KeyS', 'KeyJ', 'Space'].includes(code)) return;

    if (code === 'KeyU') {
      ev.preventDefault();
      if (dom.workshopDialog.open) dom.workshopDialog.close();
      else openWorkshop();
      return;
    }

    if (allDialogs.some((d) => d && d.open)) return;

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      ev.preventDefault();
    }

    keys.add(code);

    if (code === 'KeyE') {
      game.triggerSonar();
    } else if (code === 'KeyQ') {
      const res = game.triggerWarpRecall();
      if (!res.ok && res.reason === 'empty') showToast('本波紧急折跃次数已耗尽（可在物流分支升级扩容）');
    } else if (code === 'KeyF') {
      game.tossCarriedOre();
    } else if (code === 'Space') {
      if (game.phase === PHASES.MINING && game.isMinerInDome()) {
        game.startDefenseEarly();
      }
    } else if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyK') {
      const res = game.triggerOvercharge();
      if (!res.ok && res.reason === 'no_energy') showToast('蓄能水晶不足（需要 1 晶）！');
    } else if (code === 'KeyT') {
      toggleAutoFire();
    } else if (code === 'KeyR') {
      startNewRun({ domeId: game.domeId, daily: game.daily });
    } else if (code === 'KeyM') {
      toggleMute();
    } else if (ev.key === '?' || code === 'Slash') {
      openRules();
    }
  });

  window.addEventListener('keyup', (ev) => {
    keys.delete(ev.code);
  });

  function releaseJoy() {
    touchJoy.active = false;
    touchJoy.pointerId = null;
    touchJoy.x = 0;
    touchJoy.y = 0;
    if (dom.joystickKnob) dom.joystickKnob.style.transform = '';
  }

  function clearInput() {
    keys.clear();
    firePointerId = null;
    releaseJoy();
  }
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); });

  // Canvas pointer aiming & firing in Defense phase
  function updatePointerAim(ev) {
    const rect = canvas.getBoundingClientRect();
    const sx = ev.clientX - rect.left;
    const sy = ev.clientY - rect.top;
    const worldPt = renderer.screenToWorld(sx, sy, game);
    game.input.aimMode = 'pointer';
    game.input.aimX = worldPt.x;
    game.input.aimY = worldPt.y;
  }

  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.button === 2) {
      ev.preventDefault();
      game.triggerOvercharge();
      return;
    }
    if (ev.button !== 0 || firePointerId !== null) return;
    firePointerId = ev.pointerId;
    canvas.setPointerCapture?.(ev.pointerId);
    updatePointerAim(ev);
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (firePointerId === ev.pointerId ||
        (firePointerId === null && ev.pointerType === 'mouse' && game.phase === PHASES.DEFENSE)) {
      updatePointerAim(ev);
    }
  });

  function releaseFire(ev) {
    if (firePointerId === ev.pointerId) firePointerId = null;
  }
  window.addEventListener('pointerup', releaseFire);
  window.addEventListener('pointercancel', releaseFire);
  canvas.addEventListener('lostpointercapture', releaseFire);

  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

  // Touch Virtual Joystick
  if (dom.joystick && dom.joystickKnob) {
    const updateJoy = (clientX, clientY) => {
      const rect = dom.joystick.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.36;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const d = Math.hypot(dx, dy);
      const clamped = Math.min(d, maxR);
      const nx = d > 1 ? (dx / d) * (clamped / maxR) : 0;
      const ny = d > 1 ? (dy / d) * (clamped / maxR) : 0;
      touchJoy.x = nx;
      touchJoy.y = ny;
      dom.joystickKnob.style.transform = `translate(${nx * maxR}px, ${ny * maxR}px)`;
    };

    dom.joystick.addEventListener('pointerdown', (ev) => {
      if (touchJoy.active || ev.button !== 0) return;
      ev.preventDefault();
      touchJoy.active = true;
      touchJoy.pointerId = ev.pointerId;
      dom.joystick.setPointerCapture?.(ev.pointerId);
      updateJoy(ev.clientX, ev.clientY);
    });

    dom.joystick.addEventListener('pointermove', (ev) => {
      if (!touchJoy.active || ev.pointerId !== touchJoy.pointerId) return;
      ev.preventDefault();
      updateJoy(ev.clientX, ev.clientY);
    });

    const endJoy = (ev) => {
      if (ev.pointerId === touchJoy.pointerId) releaseJoy();
    };
    dom.joystick.addEventListener('pointerup', endJoy);
    dom.joystick.addEventListener('pointercancel', endJoy);
    dom.joystick.addEventListener('lostpointercapture', endJoy);
  }

  // UI Button Event Listeners
  function toggleAutoFire() {
    autoFireDefense = !autoFireDefense;
    dom.autofireBtn.setAttribute('aria-pressed', String(autoFireDefense));
    dom.autofireLabel.textContent = autoFireDefense ? '防卫自动开火：开启' : '防卫自动开火：手动';
  }

  function toggleMute() {
    audio.setMuted(!audio.isMuted());
    dom.muteBtn.setAttribute('aria-pressed', String(audio.isMuted()));
    dom.muteBtn.textContent = audio.isMuted() ? '✕' : '♪';
  }

  dom.modeStandard.addEventListener('click', () => startNewRun({ domeId: game.domeId, daily: false }));
  dom.modeDaily.addEventListener('click', () => startNewRun({ domeId: game.domeId, daily: true }));
  dom.domeBtn.addEventListener('click', openDomeSelector);
  dom.restartBtn.addEventListener('click', () => startNewRun({ domeId: game.domeId, daily: game.daily }));
  dom.rulesBtn.addEventListener('click', openRules);
  dom.muteBtn.addEventListener('click', toggleMute);

  dom.workshopBtn.addEventListener('click', openWorkshop);
  dom.floatWorkshop.addEventListener('click', openWorkshop);
  dom.floatDefend.addEventListener('click', () => game.startDefenseEarly());
  dom.sonarBtn.addEventListener('click', () => game.triggerSonar());
  dom.warpBtn.addEventListener('click', () => {
    const res = game.triggerWarpRecall();
    if (!res.ok && res.reason === 'empty') showToast('本波折跃次数已用尽');
  });
  dom.tossBtn.addEventListener('click', () => game.tossCarriedOre());
  dom.overchargeBtn.addEventListener('click', () => {
    const res = game.triggerOvercharge();
    if (!res.ok && res.reason === 'no_energy') showToast('蓄能水晶不足（需要 1 晶）！');
  });
  dom.autofireBtn.addEventListener('click', toggleAutoFire);

  dom.touchSonar?.addEventListener('click', () => game.triggerSonar());
  dom.touchWarp?.addEventListener('click', () => game.triggerWarpRecall());
  dom.touchToss?.addEventListener('click', () => game.tossCarriedOre());
  dom.touchPrimary?.addEventListener('click', () => {
    if (game.phase === PHASES.MINING) openWorkshop();
    else game.triggerOvercharge();
  });

  document.querySelectorAll('.ad-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeBranch = btn.dataset.branch || 'dig';
      renderWorkshop();
    });
  });

  dom.wsRepairBtn.addEventListener('click', () => {
    game.repairDome();
  });

  dom.domeLaunchBtn.addEventListener('click', () => {
    dom.domeDialog.close();
    startNewRun({ domeId: pendingDomeId, daily: game.daily });
  });

  dom.summaryEndlessBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    game.continueEndless();
    showToast('已进入无尽深渊模式！冲击极限波次吧！', 2800);
  });

  dom.summaryRetryBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    startNewRun({ domeId: game.domeId, daily: game.daily });
  });

  dom.summaryDailyBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    startNewRun({ domeId: game.domeId, daily: true });
  });

  // Responsive Canvas Resize Observer
  function handleResize() {
    const rect = canvasWrap.getBoundingClientRect();
    renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
  }
  handleResize();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(handleResize).observe(canvasWrap);
  } else {
    window.addEventListener('resize', handleResize);
  }

  // Service Worker Registration
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  }

  // Initial HUD sync & 60fps Fixed-Timestep RAF Loop
  syncModeButtons();
  renderGadgets();
  updateHud();

  const FIXED_DT = 1 / 60;
  let lastTs = performance.now();
  let accumulator = 0;
  let hudTick = 0;

  function frame(now) {
    screenAwake.setWanted(!game.paused && game.status === 'playing');
    const dt = Math.min(0.08, (now - lastTs) / 1000);
    lastTs = now;

    syncInputFromDevices();

    if (!game.paused && game.status === 'playing') {
      accumulator += dt;
      while (accumulator >= FIXED_DT) {
        game.step(FIXED_DT);
        if (game.phase === PHASES.MINING && game.miner.drillingTile) {
          audio.playDrillTick();
        }
        if (game.phase === PHASES.DEFENSE && game.domeId === 'laser' && game.laserBeam?.active) {
          audio.playLaserPulse();
        }
        accumulator -= FIXED_DT;
      }
    }

    renderer.render(game);

    hudTick += dt;
    if (hudTick >= 0.08) {
      hudTick = 0;
      updateHud();
    }

    window.requestAnimationFrame(frame);
  }

  window.requestAnimationFrame(frame);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
