/**
 * 《合星物语 · PLANET MERGE》交互控制、存档同步与离线上报
 */

import { bindMuteToggle, createCanvasGame } from '../../../shared/game-shell.js';
import { celebrate } from '../../../shared/celebrate.js';
import {
  DANGER_GRACE_SEC,
  MAX_SHAKE_CHARGES,
  MAX_VAPORIZE_CHARGES,
  PlanetMergeGame,
  TIERS,
  W,
  getDailyKey,
} from './engine.js';
import { PlanetRenderer, renderPlanetPreview } from './render.js';
import { PlanetAudio } from './audio.js';
import { bindDialogFallback, bindIds, closeDialog, isImeEvent, openDialog, watchReducedMotion } from '../../../shared/app-kit.js';
import { readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';

export const STORAGE_KEY = 'planet_merge_v1';

const DEFAULT_RECORDS = {
  bestScore: 0,
  bestTier: 0,
  bestChain: 0,
  muted: false,
  daily: {},
};

export function loadRecords() {
  const parsed = readJson(STORAGE_KEY, null);
  if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_RECORDS, daily: {} };
  return {
    bestScore: Number(parsed.bestScore) || 0,
    bestTier: Number(parsed.bestTier) || 0,
    bestChain: Number(parsed.bestChain) || 0,
    muted: Boolean(parsed.muted),
    daily: parsed.daily && typeof parsed.daily === 'object' ? { ...parsed.daily } : {},
  };
}

export function saveRecords(records) {
  const dailyEntries = Object.entries(records.daily || {}).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
  writeJson(STORAGE_KEY, {
    bestScore: Number(records.bestScore) || 0,
    bestTier: Number(records.bestTier) || 0,
    bestChain: Number(records.bestChain) || 0,
    muted: Boolean(records.muted),
    daily: Object.fromEntries(dailyEntries),
  });
}

export function commitRunRecords(records, game, baselineBestScore = records.bestScore) {
  if (game?.usedAi) return false;
  const prevBest = Number.isFinite(baselineBestScore) ? baselineBestScore : records.bestScore;
  const isNewBest = game.score > prevBest && game.score > 0;
  records.bestScore = Math.max(records.bestScore, game.score);
  records.bestTier = Math.max(records.bestTier, game.bestTier);
  records.bestChain = Math.max(records.bestChain, game.bestChain);

  if (game.mode === 'daily' && game.dailyKey) {
    const prevDaily = records.daily[game.dailyKey] || { bestScore: 0, bestTier: 0, bestChain: 0 };
    records.daily[game.dailyKey] = {
      bestScore: Math.max(prevDaily.bestScore || 0, game.score),
      bestTier: Math.max(prevDaily.bestTier || 0, game.bestTier),
      bestChain: Math.max(prevDaily.bestChain || 0, game.bestChain),
    };
    recordDailyStamp('planet-merge', { dateKey: game.dailyKey, score: game.score, label: `${game.score} 分` });
  }
  saveRecords(records);
  return isNewBest;
}

function boot() {
  const canvas = document.getElementById('pm-canvas');
  if (!canvas) return;

  const ui = bindIds('pm-', `
    frame score bestPill peakPill chainPill modeTag holdBtn holdCanvas holdName nextCanvas
    nextName shakeBtn shakePips vaporizeBtn vaporizePips evoBar tip titleParade titleRecord
    overMode overScore overBest overPlanet overTier overChain overMerges overRecord overSwitch
  `, {
    aiBtn: 'pm-ai', muteBtn: 'pm-mute', restartBtn: 'pm-restart', titleOverlay: 'pm-title',
    startBtn: 'pm-start', dailyBtn: 'pm-daily', demoBtn: 'pm-demo', overDialog: 'pm-over',
    aiCoach: 'pm-ai-coach', aiCoachText: 'pm-ai-coach-text', takeoverBtn: 'pm-takeover',
  });

  const game = new PlanetMergeGame();
  const renderer = new PlanetRenderer(canvas);
  const audio = new PlanetAudio();
  const records = loadRecords();
  audio.setMuted(records.muted);

  watchReducedMotion((reduced) => renderer.setReducedMotion(reduced));
  bindDialogFallback(ui.overDialog);

  const coarsePointerQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)')
    : null;

  let activeMode = 'classic';
  let runStartBestScore = records.bestScore;
  let dragging = false;
  let activePointerId = null;
  let lastScoreRendered = -1;
  let lastCurrentRendered = -1;
  let lastHoldRendered = Symbol('init');
  let lastNextRendered = -1;
  let lastShakeCharges = -1;
  let lastShakeDisabled = null;
  let lastShakeReason = '';
  let lastVaporizeCharges = -1;
  let lastVaporizeDisabled = null;
  let lastVaporizeReason = '';
  let lastBestTierRendered = -1;
  let lastChainRendered = -1;
  let lastDangerBucket = -1;
  let tipResetTimer = 0;
  let restartArmedTimer = 0;
  let modeSwitchArmedTimer = 0;
  let hitstopTimer = 0;
  let aiEnabled = false;
  let aiMove = null;
  let aiThinkCooldown = 0;
  let aiSwappedThisTurn = false;

  const heldKeys = { left: false, right: false };
  const evoItems = [];

  function syncLiveRecords() {
    if (game.usedAi) return;
    let changed = false;
    if (game.score > records.bestScore) {
      records.bestScore = game.score;
      changed = true;
    }
    if (game.bestTier > records.bestTier) {
      records.bestTier = game.bestTier;
      changed = true;
    }
    if (game.bestChain > records.bestChain) {
      records.bestChain = game.bestChain;
      changed = true;
    }
    if (game.mode === 'daily' && game.dailyKey) {
      const prevDaily = records.daily[game.dailyKey] || { bestScore: 0, bestTier: 0, bestChain: 0 };
      const nextScore = Math.max(prevDaily.bestScore || 0, game.score);
      const nextTier = Math.max(prevDaily.bestTier || 0, game.bestTier);
      const nextChain = Math.max(prevDaily.bestChain || 0, game.bestChain);
      if (
        nextScore !== (prevDaily.bestScore || 0) ||
        nextTier !== (prevDaily.bestTier || 0) ||
        nextChain !== (prevDaily.bestChain || 0)
      ) {
        records.daily[game.dailyKey] = {
          bestScore: nextScore,
          bestTier: nextTier,
          bestChain: nextChain,
        };
        changed = true;
      }
    }
    if (changed) saveRecords(records);
  }

  function syncConfirmButtons() {
    if (ui.restartBtn) {
      const armed = restartArmedTimer > 0;
      ui.restartBtn.classList.toggle('is-armed', armed);
      ui.restartBtn.textContent = armed ? '确认?' : '↻';
      ui.restartBtn.title = armed ? '再点一次或按 R 确认重新开始' : '重新开始 (R)';
    }
    if (ui.modeTag) {
      const armed = modeSwitchArmedTimer > 0;
      const isDaily = activeMode === 'daily';
      const dateKey = game.dailyKey || getDailyKey();
      ui.modeTag.hidden = false;
      ui.modeTag.classList.toggle('is-daily', isDaily && !armed);
      ui.modeTag.classList.toggle('is-armed', armed);
      ui.modeTag.textContent = armed ? '确认切换?' : (isDaily ? `每日 ${dateKey.slice(5)}` : '经典');
      ui.modeTag.title = isDaily ? '切换为经典模式' : '切换为每日同局';
    }
  }

  function syncAiCoach(msg) {
    if (!ui.aiCoach) return;
    const show = Boolean(aiEnabled && game.state === 'playing');
    ui.aiCoach.hidden = !show;
    if (ui.tip) ui.tip.hidden = show;
    if (show && msg && ui.aiCoachText) ui.aiCoachText.textContent = msg;
  }

  function syncAiUI() {
    if (!ui.aiBtn) return;
    ui.aiBtn.textContent = aiEnabled ? 'AI中' : 'AI';
    ui.aiBtn.setAttribute('aria-pressed', String(aiEnabled));
    ui.aiBtn.setAttribute('aria-label', `${aiEnabled ? '关闭' : '开启'} AI 智能合星托管（快捷键 I）`);
    syncAiCoach(aiEnabled ? 'AI 示范：对准同阶星球投放触发合成' : '');
  }

  function toggleAiMode(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !aiEnabled;
    if (next === aiEnabled && typeof forceState === 'boolean') return;
    aiEnabled = next;
    aiMove = null;
    aiThinkCooldown = 0.12;
    aiSwappedThisTurn = false;
    if (aiEnabled && game.state === 'playing') game.usedAi = true;
    syncAiUI();
    syncHUD(true);
    setTip(aiEnabled ? 'AI 智能合星托管已开启（本局不覆盖个人纪录）' : '已切换为手动投放', 2.2);
  }

  function setTip(text, autoResetSec = 0) {
    if (!ui.tip) return;
    ui.tip.textContent = text;
    tipResetTimer = autoResetSec;
  }

  function defaultTip() {
    const isTouch = Boolean((coarsePointerQuery && coarsePointerQuery.matches) || window.innerWidth <= 520);
    if (game.mode === 'daily') {
      return isTouch
        ? `每日同局 ${game.dailyKey} · 拖动投放 · 点击槽位暂存或触发技能`
        : `每日同局 ${game.dailyKey} · 拖动投放 · C 暂存 · X 晃动 · V 净化`;
    }
    return isTouch
      ? '拖动松手投放 · 危急时可暂存、晃动或微尘净化'
      : '拖动或点按容器投放 · C 暂存 · X 晃动 · V 微尘净化';
  }

  function buildTitleParade() {
    if (!ui.titleParade) return;
    const sampleTiers = [0, 2, 5, 7, 10];
    const frag = document.createDocumentFragment();
    sampleTiers.forEach((tier, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.className = 'pm-parade-arrow';
        sep.textContent = '›';
        frag.appendChild(sep);
      }
      const badge = document.createElement('span');
      badge.className = 'pm-parade-planet';
      const mini = document.createElement('canvas');
      const sz = 26 + idx * 3;
      mini.width = sz;
      mini.height = sz;
      mini.className = 'pm-parade-canvas';
      renderPlanetPreview(mini, tier, {
        size: sz,
        radius: tier === 5 ? sz * 0.31 : sz * 0.39,
        showFace: idx >= 3,
      });
      const caption = document.createElement('span');
      caption.textContent = TIERS[tier].name;
      badge.appendChild(mini);
      badge.appendChild(caption);
      frag.appendChild(badge);
    });
    ui.titleParade.replaceChildren(frag);
  }

  function buildEvolutionBar() {
    if (!ui.evoBar) return;
    const frag = document.createDocumentFragment();
    evoItems.length = 0;
    for (let i = 0; i < TIERS.length; i++) {
      const spec = TIERS[i];
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'pm-evo-item';
      item.title = `${i + 1}. ${spec.name}（${spec.pts} 分）`;
      item.setAttribute('aria-label', `${spec.name}，${spec.pts}分`);

      const mini = document.createElement('canvas');
      mini.className = 'pm-evo-canvas';
      mini.width = 26;
      mini.height = 26;
      mini.setAttribute('aria-hidden', 'true');

      const label = document.createElement('span');
      label.className = 'pm-evo-tier';
      label.textContent = String(i + 1);

      item.appendChild(mini);
      item.appendChild(label);
      item.addEventListener('click', () => {
        const rewardHint = i >= 7
          ? ' · 合成+1晃动/+1净化'
          : i >= 5
            ? ' · 合成+1净化'
            : '';
        setTip(`${i + 1}/11 ${spec.name} · 基础 ${spec.pts} 分${rewardHint}`, 2.6);
      });

      frag.appendChild(item);
      evoItems.push({ item, mini, tier: i });
    }
    ui.evoBar.replaceChildren(frag);

    // Draw proportionally scaled mini planets in the 11-tier legend
    for (const entry of evoItems) {
      const rad = 4.6 + (entry.tier / (TIERS.length - 1)) * 5.8;
      renderPlanetPreview(entry.mini, entry.tier, {
        size: 26,
        radius: entry.tier === 5 ? rad * 0.78 : entry.tier >= 9 ? rad * 0.85 : rad,
        showFace: false,
      });
    }
  }

  const syncMuteToggle = bindMuteToggle(ui.muteBtn, audio);
  function syncMuteUI() {
    const muted = syncMuteToggle();
    ui.muteBtn?.classList.toggle('is-muted', muted);
  }

  function syncTitleRecord() {
    if (!ui.titleRecord) return;
    if (records.bestScore > 0) {
      const peakSpec = TIERS[Math.min(TIERS.length - 1, records.bestTier)];
      ui.titleRecord.textContent = `历史最高 ${records.bestScore} 分 · 最高星体 ${peakSpec.name} · 最高 ${Math.max(1, records.bestChain)} 连合`;
    } else {
      ui.titleRecord.textContent = '11 级星体进化链 · 离线可玩 · 数据仅存本地';
    }
  }

  function syncShakePips() {
    if (!ui.shakePips) return;
    const totalSlots = Math.max(2, Math.min(MAX_SHAKE_CHARGES, Math.max(game.shakeCharges, 2)));
    const frag = document.createDocumentFragment();
    for (let i = 0; i < totalSlots; i++) {
      const pip = document.createElement('span');
      pip.className = i < game.shakeCharges ? 'pm-shake-pip' : 'pm-shake-pip is-empty';
      frag.appendChild(pip);
    }
    ui.shakePips.replaceChildren(frag);
    ui.shakePips.setAttribute('aria-label', `剩余 ${game.shakeCharges} 次重力晃动`);
  }

  function syncVaporizePips() {
    if (!ui.vaporizePips) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < MAX_VAPORIZE_CHARGES; i++) {
      const pip = document.createElement('span');
      pip.className = i < game.vaporizeCharges ? 'pm-vaporize-pip' : 'pm-vaporize-pip is-empty';
      frag.appendChild(pip);
    }
    ui.vaporizePips.replaceChildren(frag);
    ui.vaporizePips.setAttribute('aria-label', `剩余 ${game.vaporizeCharges} 次微尘净化`);
  }

  function getShakeUnavailableReason() {
    if (game.state !== 'playing') return '先开始游戏后再晃动容器';
    if (game.shakeCharges <= 0) return '晃动次数已用尽，合出极光星及以上可充能 +1';
    if (game.planets.length === 0) return '容器为空，先投放星球后再晃动';
    if (game.shakeCooldown > 0) return `晃动冷却中（${game.shakeCooldown.toFixed(1)}s）`;
    return '';
  }

  function getVaporizeUnavailableReason() {
    if (game.state !== 'playing') return '先开始游戏后再使用微尘净化';
    if (game.vaporizeCharges <= 0) return '净化充能已用尽，合出金环星及以上可充能 +1';
    if (!game.hasSmallPlanets()) return '场内暂无星尘或冰卫可净化（未消耗充能）';
    return '';
  }

  function syncHUD(force = false) {
    if (force || game.score !== lastScoreRendered) {
      lastScoreRendered = game.score;
      if (ui.score) ui.score.textContent = String(game.score);
      if (ui.bestPill) {
        if (aiEnabled) {
          ui.bestPill.textContent = 'AI 托管';
        } else if (game.usedAi) {
          ui.bestPill.textContent = '已接管 · 练习';
        } else if (game.mode === 'daily') {
          const dailyBest = Math.max(records.daily?.[game.dailyKey]?.bestScore || 0, game.score);
          ui.bestPill.textContent = `今日最高 ${dailyBest}`;
        } else {
          const displayBest = Math.max(records.bestScore || 0, game.score);
          ui.bestPill.textContent = `最高 ${displayBest}`;
        }
      }
    }

    if (force || game.chainCount !== lastChainRendered) {
      lastChainRendered = game.chainCount;
      const showChain = Boolean(game.chainCount >= 2 && game.chainTimer > 0);
      if (ui.chainPill) {
        if (showChain) {
          ui.chainPill.hidden = false;
          ui.chainPill.textContent = `${game.chainCount}连合!`;
        } else {
          ui.chainPill.hidden = true;
        }
        ui.chainPill.parentElement?.classList.toggle('has-chain', showChain);
      }
    }

    if (force || game.holdTier !== lastHoldRendered) {
      lastHoldRendered = game.holdTier;
      renderPlanetPreview(ui.holdCanvas, game.holdTier, { size: 34 });
      if (ui.holdName) {
        ui.holdName.textContent = game.holdTier === null ? '空槽' : TIERS[game.holdTier].name;
      }
      if (ui.holdBtn) {
        ui.holdBtn.classList.toggle('has-hold', game.holdTier !== null);
      }
    }

    if (force || game.nextTier !== lastNextRendered) {
      lastNextRendered = game.nextTier;
      renderPlanetPreview(ui.nextCanvas, game.nextTier, { size: 34 });
      if (ui.nextName) {
        ui.nextName.textContent = TIERS[game.nextTier].name;
      }
      for (const entry of evoItems) {
        entry.item.classList.toggle('is-next', entry.tier === game.nextTier);
      }
    }

    if (force || game.currentTier !== lastCurrentRendered) {
      lastCurrentRendered = game.currentTier;
      for (const entry of evoItems) {
        entry.item.classList.toggle('is-current', entry.tier === game.currentTier);
      }
    }

    const shakeReason = getShakeUnavailableReason();
    const shakeDisabled = Boolean(shakeReason);
    if (force || game.shakeCharges !== lastShakeCharges) {
      lastShakeCharges = game.shakeCharges;
      syncShakePips();
    }
    if (force || shakeDisabled !== lastShakeDisabled || shakeReason !== lastShakeReason) {
      lastShakeDisabled = shakeDisabled;
      lastShakeReason = shakeReason;
      if (ui.shakeBtn) {
        ui.shakeBtn.setAttribute('aria-disabled', String(shakeDisabled));
        ui.shakeBtn.classList.toggle('is-unavailable', shakeDisabled);
        ui.shakeBtn.title = shakeReason || '重力晃动玻璃仓，打破卡顿 (X)';
      }
    }

    const vaporizeReason = getVaporizeUnavailableReason();
    const vaporizeDisabled = Boolean(vaporizeReason);
    if (force || game.vaporizeCharges !== lastVaporizeCharges) {
      lastVaporizeCharges = game.vaporizeCharges;
      syncVaporizePips();
    }
    if (force || vaporizeDisabled !== lastVaporizeDisabled || vaporizeReason !== lastVaporizeReason) {
      lastVaporizeDisabled = vaporizeDisabled;
      lastVaporizeReason = vaporizeReason;
      if (ui.vaporizeBtn) {
        ui.vaporizeBtn.setAttribute('aria-disabled', String(vaporizeDisabled));
        ui.vaporizeBtn.classList.toggle('is-unavailable', vaporizeDisabled);
        ui.vaporizeBtn.title = vaporizeReason || '微尘净化：清除容器内所有星尘与冰卫，合出金环星及以上充能 +1 (V)';
      }
    }

    if (force || game.bestTier !== lastBestTierRendered) {
      lastBestTierRendered = game.bestTier;
      const peakSpec = TIERS[Math.min(TIERS.length - 1, game.bestTier)];
      if (ui.peakPill) {
        ui.peakPill.textContent = `${game.bestTier + 1}/11 ${peakSpec.name}`;
      }
      for (const entry of evoItems) {
        entry.item.classList.toggle('is-reached', entry.tier <= game.bestTier);
        entry.item.classList.toggle('is-peak', entry.tier === game.bestTier);
      }
    }

    const dangerRatio = game.state === 'playing' && game.dangerTimer > 0
      ? Math.min(1, game.dangerTimer / DANGER_GRACE_SEC)
      : 0;
    const dangerBucket = Math.round(dangerRatio * 20);
    if (force || dangerBucket !== lastDangerBucket) {
      lastDangerBucket = dangerBucket;
      if (ui.frame) {
        ui.frame.classList.toggle('is-danger', dangerRatio > 0);
        ui.frame.style.setProperty('--danger', String(dangerRatio.toFixed(2)));
      }
    }
  }

  function showGameOver() {
    const isNewBest = commitRunRecords(records, game, runStartBestScore);
    syncTitleRecord();
    if (!ui.overDialog) return;

    const peakSpec = TIERS[Math.min(TIERS.length - 1, game.bestTier)];
    if (ui.overMode) {
      const aiSuffix = game.usedAi ? ' · AI 托管（未覆盖纪录）' : '';
      ui.overMode.textContent = (game.mode === 'daily'
        ? `合星物语 · 每日同局 (${game.dailyKey})`
        : '合星物语 · 经典结算') + aiSuffix;
    }
    if (ui.overScore) ui.overScore.textContent = String(game.score);
    if (ui.overBest) ui.overBest.hidden = !isNewBest;
    if (ui.overTier) ui.overTier.textContent = `${peakSpec.name} (${game.bestTier + 1}/11)`;
    if (ui.overChain) ui.overChain.textContent = `${Math.max(1, game.bestChain)}连`;
    if (ui.overMerges) ui.overMerges.textContent = String(game.mergeCount);
    if (ui.overRecord) ui.overRecord.textContent = String(records.bestScore);
    if (ui.overSwitch) {
      ui.overSwitch.textContent = game.mode === 'daily' ? '经典模式' : '每日同局';
    }
    renderPlanetPreview(ui.overPlanet, game.bestTier, { size: 48, showFace: true });

    openDialog(ui.overDialog);
  }

  function closeGameOver() {
    closeDialog(ui.overDialog);
  }

  function startRun(mode = activeMode, { demo = false } = {}) {
    clearInput();
    restartArmedTimer = 0;
    modeSwitchArmedTimer = 0;
    if (document.activeElement?.classList?.contains('pm-evo-item')) {
      document.activeElement.blur();
    }
    // Persist bestTier/bestChain/daily progress before mid-run restart
    if (game.state === 'playing' && (game.score > 0 || game.dropCount > 0)) {
      commitRunRecords(records, game, runStartBestScore);
      syncTitleRecord();
    }
    activeMode = mode === 'daily' ? 'daily' : 'classic';
    aiEnabled = Boolean(demo);
    runStartBestScore = records.bestScore;
    closeGameOver();
    if (ui.titleOverlay) ui.titleOverlay.hidden = true;
    hitstopTimer = 0;
    aiMove = null;
    aiThinkCooldown = 0.25;
    aiSwappedThisTurn = false;
    renderer.resetEffects();
    game.start({ mode: activeMode });
    if (aiEnabled) game.usedAi = true;
    game.drainEvents();
    syncConfirmButtons();
    syncAiUI();
    setTip(defaultTip(), 0);
    syncHUD(true);
  }

  function requestRestart() {
    audio.unlock();
    if (game.state === 'playing' && game.dropCount >= 5 && restartArmedTimer <= 0) {
      restartArmedTimer = 3.0;
      modeSwitchArmedTimer = 0;
      syncConfirmButtons();
      setTip('再点一次 ↻ 或按 R 确认重新开始', 3.0);
      return;
    }
    startRun(activeMode);
  }

  function requestModeSwitch() {
    audio.unlock();
    const nextMode = activeMode === 'daily' ? 'classic' : 'daily';
    if (game.state === 'playing' && game.dropCount >= 5 && modeSwitchArmedTimer <= 0) {
      modeSwitchArmedTimer = 3.0;
      restartArmedTimer = 0;
      syncConfirmButtons();
      setTip(`再点一次确认切换到${nextMode === 'daily' ? '每日同局' : '经典模式'}`, 3.0);
      return;
    }
    startRun(nextMode);
  }

  function handleDrop() {
    audio.unlock();
    if (game.state !== 'playing') return;
    const dropped = game.drop();
    if (dropped) {
      audio.playDrop(dropped.tier);
      syncHUD(true);
    }
  }

  function handleSwap() {
    audio.unlock();
    if (game.swapHold()) {
      audio.playSwap();
      setTip(`已交换为 ${TIERS[game.currentTier].name}`, 1.6);
      syncHUD(true);
    }
  }

  function handleShake() {
    audio.unlock();
    const reason = getShakeUnavailableReason();
    if (reason) {
      setTip(reason, 2.0);
      return;
    }
    if (game.shake()) {
      audio.playShake();
      setTip(`重力晃动触发！剩余 ${game.shakeCharges} 次`, 1.8);
      syncHUD(true);
    }
  }

  function handleVaporize() {
    audio.unlock();
    const reason = getVaporizeUnavailableReason();
    if (reason) {
      setTip(reason, 2.0);
      return;
    }
    const res = game.vaporizeSmall();
    if (res) {
      audio.playVaporize(res.count);
      syncLiveRecords();
      setTip(`微尘净化清除 ${res.count} 颗碎屑（+${res.points} 分）· 剩余 ${game.vaporizeCharges} 次`, 2.2);
      syncHUD(true);
    }
  }

  function clientToWorldX(clientX) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return W * 0.5;
    return ((clientX - rect.left) / rect.width) * W;
  }

  // Pointer controls (mouse hover/click + touch drag & release to drop)
  canvas.addEventListener('pointerdown', (e) => {
    if (game.state !== 'playing') return;
    if (dragging || (e.button !== 0 && e.pointerType === 'mouse')) return;
    if (aiEnabled) toggleAiMode(false);
    audio.unlock();
    dragging = true;
    activePointerId = e.pointerId;
    if (typeof canvas.setPointerCapture === 'function') {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    game.setAimX(clientToWorldX(e.clientX));
  });

  canvas.addEventListener('pointermove', (e) => {
    if (game.state !== 'playing') return;
    if (dragging && activePointerId === e.pointerId) {
      game.setAimX(clientToWorldX(e.clientX));
    } else if (!dragging && e.pointerType === 'mouse') {
      game.setAimX(clientToWorldX(e.clientX));
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!dragging || activePointerId !== e.pointerId) return;
    dragging = false;
    activePointerId = null;
    if (typeof canvas.releasePointerCapture === 'function') {
      try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    game.setAimX(clientToWorldX(e.clientX));
    handleDrop();
  });

  function cancelDrag(e) {
    if (activePointerId === e.pointerId) {
      dragging = false;
      activePointerId = null;
    }
  }
  canvas.addEventListener('pointercancel', cancelDrag);
  canvas.addEventListener('lostpointercapture', cancelDrag);

  // UI button bindings
  ui.startBtn?.addEventListener('click', () => {
    audio.unlock();
    startRun('classic');
  });

  ui.dailyBtn?.addEventListener('click', () => {
    audio.unlock();
    startRun('daily');
  });

  ui.demoBtn?.addEventListener('click', () => {
    audio.unlock();
    startRun('classic', { demo: true });
  });

  ui.takeoverBtn?.addEventListener('click', () => toggleAiMode(false));
  ui.modeTag?.addEventListener('click', requestModeSwitch);
  ui.aiBtn?.addEventListener('click', () => toggleAiMode());
  ui.holdBtn?.addEventListener('click', handleSwap);
  ui.shakeBtn?.addEventListener('click', handleShake);
  ui.vaporizeBtn?.addEventListener('click', handleVaporize);

  ui.muteBtn?.addEventListener('click', () => {
    const muted = audio.isMuted();
    ui.muteBtn.classList.toggle('is-muted', muted);
    records.muted = muted;
    saveRecords(records);
    if (!muted) {
      audio.unlock();
      audio.playSwap();
    }
  });

  ui.restartBtn?.addEventListener('click', requestRestart);

  // Native <dialog> close handling (always reset returnValue per Modern Web Guidance)
  ui.overDialog?.addEventListener('close', () => {
    const action = ui.overDialog.returnValue;
    ui.overDialog.returnValue = '';
    if (action === 'retry') {
      startRun(activeMode);
    } else if (action === 'switch') {
      startRun(activeMode === 'daily' ? 'classic' : 'daily');
    } else if (game.state === 'gameover') {
      // Esc dismissed dialog -> start a fresh run cleanly so player isn't stuck on dead board
      startRun(activeMode);
    }
  });

  // Keyboard controls: ArrowLeft/Right/A/D, Space/Enter drop, C swap, X shake, V vaporize, I AI, M mute, R restart
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || isImeEvent(e)) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const key = e.key;
    const lower = key.toLowerCase();

    if (e.repeat && ['m', 'r', 'c', 'x', 'v', 'i'].includes(lower)) return;
    if (lower === 'm') {
      e.preventDefault();
      ui.muteBtn?.click();
      return;
    }

    if (lower === 'i') {
      e.preventDefault();
      toggleAiMode();
      return;
    }

    if (lower === 'r') {
      e.preventDefault();
      requestRestart();
      return;
    }

    if (ui.overDialog && ui.overDialog.open) {
      return;
    }

    if (game.state === 'idle') {
      if (key === ' ' || key === 'Enter') {
        e.preventDefault();
        audio.unlock();
        startRun(activeMode);
      }
      return;
    }

    if (game.state !== 'playing') return;

    if (key === 'ArrowLeft' || lower === 'a') {
      e.preventDefault();
      if (aiEnabled) toggleAiMode(false);
      heldKeys.left = true;
      game.moveAim(-12);
    } else if (key === 'ArrowRight' || lower === 'd') {
      e.preventDefault();
      if (aiEnabled) toggleAiMode(false);
      heldKeys.right = true;
      game.moveAim(12);
    } else if (key === ' ' || key === 'Enter' || key === 'ArrowDown' || lower === 's') {
      e.preventDefault();
      if (aiEnabled) toggleAiMode(false);
      handleDrop();
    } else if (lower === 'c') {
      e.preventDefault();
      handleSwap();
    } else if (lower === 'x') {
      e.preventDefault();
      handleShake();
    } else if (lower === 'v') {
      e.preventDefault();
      handleVaporize();
    }
  });

  window.addEventListener('keyup', (e) => {
    const key = e.key;
    const lower = key.toLowerCase();
    if (key === 'ArrowLeft' || lower === 'a') heldKeys.left = false;
    if (key === 'ArrowRight' || lower === 'd') heldKeys.right = false;
  });

  function clearInput() {
    heldKeys.left = false;
    heldKeys.right = false;
    dragging = false;
    activePointerId = null;
  }

  // Initial setup
  buildTitleParade();
  buildEvolutionBar();
  syncConfirmButtons();
  syncAiUI();
  syncMuteUI();
  syncTitleRecord();

  // Handle ?mode=daily deep link directly
  const params = new URLSearchParams(window.location.search);
  if (params.get('mode') === 'daily') {
    startRun('daily');
  } else {
    // Initialize idle preview so chamber & slots look alive behind title card
    game.start({ mode: 'classic' });
    game.state = 'idle';
    game.drainEvents();
    syncConfirmButtons();
    syncHUD(true);
  }

  createCanvasGame({
    canvas,
    manageCanvasSize: false,
    onResize: () => renderer.resize(),
    isActive: () => game.state === 'playing',
    onInputReset: clearInput,
    onFrame: (dt) => {
      if (game.state === 'playing') {
        const moveDir = (heldKeys.right ? 1 : 0) - (heldKeys.left ? 1 : 0);
        if (moveDir !== 0) {
          game.moveAim(moveDir * 310 * dt);
        }

        // Smooth AI Autopilot aiming, swapping, crisis recovery & dropping
        if (aiEnabled && !dragging) {
          game.usedAi = true;
          if (aiThinkCooldown > 0) {
            aiThinkCooldown = Math.max(0, aiThinkCooldown - dt);
          } else if (game.canDrop()) {
            if (!aiMove) {
              aiMove = game.computeBestAiMove({ allowSwap: !aiSwappedThisTurn });
            }
            if (aiMove?.action === 'vaporize') {
              syncAiCoach('AI 示范：微尘净化清理底层碎屑');
              handleVaporize();
              aiMove = null;
              aiThinkCooldown = 0.35;
            } else if (aiMove?.action === 'shake') {
              syncAiCoach('AI 示范：重力晃动打破卡球死角');
              handleShake();
              aiMove = null;
              aiThinkCooldown = 0.5;
            } else if (aiMove?.action === 'swap') {
              syncAiCoach('AI 示范：暂存换球优化落球顺序');
              handleSwap();
              aiSwappedThisTurn = true;
              aiMove = null;
              aiThinkCooldown = 0.14;
            } else if (aiMove?.action === 'drop') {
              const tierName = TIERS[game.currentTier]?.name || '星球';
              syncAiCoach(`AI 示范：瞄准「${tierName}」最佳合体位`);
              const dx = aiMove.x - game.aimX;
              if (Math.abs(dx) <= 6) {
                game.setAimX(aiMove.x);
                handleDrop();
                aiMove = null;
                aiSwappedThisTurn = false;
                aiThinkCooldown = 0.42;
              } else {
                game.moveAim(Math.sign(dx) * Math.min(Math.abs(dx), 420 * dt));
              }
            }
          }
        }
        syncAiCoach();

        if (hitstopTimer > 0) {
          hitstopTimer = Math.max(0, hitstopTimer - dt);
        } else {
          game.step(dt);
        }

        const events = game.drainEvents();
        if (events.length > 0) {
          renderer.ingestEvents(events);
          for (const ev of events) {
            if (ev.type === 'bounce') {
              audio.playBounce(ev.intensity, ev.tier);
            } else if (ev.type === 'merge') {
              audio.playMerge(ev.tier, ev.chain);
              if ((ev.tier >= 5 || ev.annihilate) && !renderer.reducedMotion) {
                hitstopTimer = Math.max(hitstopTimer, 0.045);
              }
              if (ev.milestone) {
                audio.playMilestone(ev.isUltimate);
                celebrate(ev.isUltimate ? 'win' : 'gold');
              }
              const bonuses = [];
              if (ev.earnedShake) bonuses.push('晃动 +1');
              if (ev.earnedVaporize) bonuses.push('净化 +1');
              const bonusSuffix = bonuses.length > 0 ? ` · ${bonuses.join(' / ')}` : '';
              if (ev.annihilate) {
                setTip(`双阳湮灭！+${ev.pts} 分${bonusSuffix}`, 3.2);
              } else if (ev.chain >= 2) {
                setTip(`${ev.chain}连合！合成 ${TIERS[ev.tier].name}（+${ev.pts} 分）${bonusSuffix}`, 2.4);
              } else if (ev.milestone || bonuses.length > 0) {
                setTip(`里程碑达成：${TIERS[ev.tier].name}${bonusSuffix}`, 2.8);
              }
              syncLiveRecords();
            } else if (ev.type === 'danger') {
              audio.playDangerTick();
            } else if (ev.type === 'gameover') {
              audio.playGameOver();
              showGameOver();
            }
          }
        }
      }

      if (restartArmedTimer > 0) {
        restartArmedTimer = Math.max(0, restartArmedTimer - dt);
        if (restartArmedTimer === 0) syncConfirmButtons();
      }

      if (modeSwitchArmedTimer > 0) {
        modeSwitchArmedTimer = Math.max(0, modeSwitchArmedTimer - dt);
        if (modeSwitchArmedTimer === 0) syncConfirmButtons();
      }

      if (tipResetTimer > 0) {
        tipResetTimer -= dt;
        if (tipResetTimer <= 0) {
          tipResetTimer = 0;
          if (ui.tip) ui.tip.textContent = defaultTip();
        }
      }

      renderer.update(dt);
      renderer.render(game);
      syncHUD(false);
    },
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
