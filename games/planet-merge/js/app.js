/**
 * 《合星物语 · PLANET MERGE》交互控制、存档同步与离线上报
 */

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

export const STORAGE_KEY = 'planet_merge_v1';

const DEFAULT_RECORDS = {
  bestScore: 0,
  bestTier: 0,
  bestChain: 0,
  muted: false,
  daily: {},
};

export function loadRecords() {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_RECORDS, daily: {} };
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RECORDS, daily: {} };
    const parsed = JSON.parse(raw);
    return {
      bestScore: Number(parsed.bestScore) || 0,
      bestTier: Number(parsed.bestTier) || 0,
      bestChain: Number(parsed.bestChain) || 0,
      muted: Boolean(parsed.muted),
      daily: parsed.daily && typeof parsed.daily === 'object' ? { ...parsed.daily } : {},
    };
  } catch {
    return { ...DEFAULT_RECORDS, daily: {} };
  }
}

export function saveRecords(records) {
  try {
    if (typeof localStorage === 'undefined') return;
    // Keep only recent 14 daily keys so localStorage stays compact
    const dailyEntries = Object.entries(records.daily || {}).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
    const payload = {
      bestScore: Number(records.bestScore) || 0,
      bestTier: Number(records.bestTier) || 0,
      bestChain: Number(records.bestChain) || 0,
      muted: Boolean(records.muted),
      daily: Object.fromEntries(dailyEntries),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore storage quota / private mode errors */
  }
}

export function commitRunRecords(records, game) {
  const prevBest = records.bestScore;
  const isNewBest = game.score > prevBest;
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
  }
  saveRecords(records);
  return isNewBest;
}

function boot() {
  const canvas = document.getElementById('pm-canvas');
  if (!canvas) return;

  const ui = {
    frame: document.getElementById('pm-frame'),
    score: document.getElementById('pm-score'),
    bestPill: document.getElementById('pm-best-pill'),
    peakPill: document.getElementById('pm-peak-pill'),
    chainPill: document.getElementById('pm-chain-pill'),
    modeTag: document.getElementById('pm-mode-tag'),
    muteBtn: document.getElementById('pm-mute'),
    restartBtn: document.getElementById('pm-restart'),
    holdBtn: document.getElementById('pm-hold-btn'),
    holdCanvas: document.getElementById('pm-hold-canvas'),
    holdName: document.getElementById('pm-hold-name'),
    nextCanvas: document.getElementById('pm-next-canvas'),
    nextName: document.getElementById('pm-next-name'),
    shakeBtn: document.getElementById('pm-shake-btn'),
    shakePips: document.getElementById('pm-shake-pips'),
    vaporizeBtn: document.getElementById('pm-vaporize-btn'),
    vaporizePips: document.getElementById('pm-vaporize-pips'),
    evoBar: document.getElementById('pm-evo-bar'),
    tip: document.getElementById('pm-tip'),
    titleOverlay: document.getElementById('pm-title'),
    titleParade: document.getElementById('pm-title-parade'),
    startBtn: document.getElementById('pm-start'),
    dailyBtn: document.getElementById('pm-daily'),
    titleRecord: document.getElementById('pm-title-record'),
    overDialog: document.getElementById('pm-over'),
    overMode: document.getElementById('pm-over-mode'),
    overScore: document.getElementById('pm-over-score'),
    overBest: document.getElementById('pm-over-best'),
    overPlanet: document.getElementById('pm-over-planet'),
    overTier: document.getElementById('pm-over-tier'),
    overChain: document.getElementById('pm-over-chain'),
    overMerges: document.getElementById('pm-over-merges'),
    overRecord: document.getElementById('pm-over-record'),
    overSwitch: document.getElementById('pm-over-switch'),
  };

  const game = new PlanetMergeGame();
  const renderer = new PlanetRenderer(canvas);
  const audio = new PlanetAudio();
  const records = loadRecords();
  audio.setMuted(records.muted);

  const reducedMotionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  if (reducedMotionQuery) {
    renderer.setReducedMotion(reducedMotionQuery.matches);
    reducedMotionQuery.addEventListener('change', (e) => {
      renderer.setReducedMotion(e.matches);
    });
  }

  const coarsePointerQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)')
    : null;

  let activeMode = 'classic';
  let dragging = false;
  let activePointerId = null;
  let lastScoreRendered = -1;
  let lastCurrentRendered = -1;
  let lastHoldRendered = Symbol('init');
  let lastNextRendered = -1;
  let lastShakeCharges = -1;
  let lastShakeDisabled = null;
  let lastVaporizeCharges = -1;
  let lastVaporizeDisabled = null;
  let lastBestTierRendered = -1;
  let lastChainRendered = -1;
  let lastDangerBucket = -1;
  let tipResetTimer = 0;
  let hitstopTimer = 0;

  const heldKeys = { left: false, right: false };
  const evoItems = [];

  function setTip(text, autoResetSec = 0) {
    if (!ui.tip) return;
    ui.tip.textContent = text;
    tipResetTimer = autoResetSec;
  }

  function defaultTip() {
    const isTouch = Boolean(coarsePointerQuery && coarsePointerQuery.matches);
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

  function syncMuteUI() {
    if (!ui.muteBtn) return;
    ui.muteBtn.classList.toggle('is-muted', audio.muted);
    ui.muteBtn.setAttribute('aria-pressed', String(audio.muted));
    ui.muteBtn.textContent = audio.muted ? '✕' : '♪';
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

  function syncHUD(force = false) {
    if (force || game.score !== lastScoreRendered) {
      lastScoreRendered = game.score;
      if (ui.score) ui.score.textContent = String(game.score);
      const displayBest = Math.max(records.bestScore, game.score);
      if (ui.bestPill) ui.bestPill.textContent = `最高 ${displayBest}`;
    }

    if (force || game.chainCount !== lastChainRendered) {
      lastChainRendered = game.chainCount;
      if (ui.chainPill) {
        if (game.chainCount >= 2 && game.chainTimer > 0) {
          ui.chainPill.hidden = false;
          ui.chainPill.textContent = `${game.chainCount}连合!`;
        } else {
          ui.chainPill.hidden = true;
        }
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

    const shakeDisabled = game.state !== 'playing' || game.shakeCharges <= 0 || game.shakeCooldown > 0 || game.planets.length === 0;
    if (force || game.shakeCharges !== lastShakeCharges) {
      lastShakeCharges = game.shakeCharges;
      syncShakePips();
    }
    if (force || shakeDisabled !== lastShakeDisabled) {
      lastShakeDisabled = shakeDisabled;
      if (ui.shakeBtn) ui.shakeBtn.disabled = shakeDisabled;
    }

    const vaporizeDisabled = game.state !== 'playing' || game.vaporizeCharges <= 0 || !game.hasSmallPlanets();
    if (force || game.vaporizeCharges !== lastVaporizeCharges) {
      lastVaporizeCharges = game.vaporizeCharges;
      syncVaporizePips();
    }
    if (force || vaporizeDisabled !== lastVaporizeDisabled) {
      lastVaporizeDisabled = vaporizeDisabled;
      if (ui.vaporizeBtn) ui.vaporizeBtn.disabled = vaporizeDisabled;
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
    const isNewBest = commitRunRecords(records, game);
    syncTitleRecord();
    if (!ui.overDialog) return;

    const peakSpec = TIERS[Math.min(TIERS.length - 1, game.bestTier)];
    if (ui.overMode) {
      ui.overMode.textContent = game.mode === 'daily'
        ? `合星物语 · 每日同局 (${game.dailyKey})`
        : '合星物语 · 经典结算';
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

    if (typeof ui.overDialog.showModal === 'function') {
      if (!ui.overDialog.open) ui.overDialog.showModal();
    } else {
      ui.overDialog.setAttribute('open', '');
    }
  }

  function closeGameOver() {
    if (ui.overDialog && ui.overDialog.open) {
      ui.overDialog.close();
    }
  }

  function startRun(mode = activeMode) {
    clearInput();
    activeMode = mode === 'daily' ? 'daily' : 'classic';
    closeGameOver();
    if (ui.titleOverlay) ui.titleOverlay.hidden = true;
    if (ui.modeTag) {
      ui.modeTag.hidden = activeMode !== 'daily';
      ui.modeTag.textContent = activeMode === 'daily' ? `每日 ${getDailyKey().slice(5)}` : '';
    }
    hitstopTimer = 0;
    renderer.resetEffects();
    game.start({ mode: activeMode });
    game.drainEvents();
    setTip(defaultTip(), 0);
    syncHUD(true);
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
    if (game.shake()) {
      audio.playShake();
      setTip(`重力晃动触发！剩余 ${game.shakeCharges} 次`, 1.8);
      syncHUD(true);
    }
  }

  function handleVaporize() {
    audio.unlock();
    if (game.state !== 'playing') return;
    if (game.vaporizeCharges <= 0) {
      setTip('微尘净化充能不足，合成金环星及以上可充能 +1！', 2.0);
      return;
    }
    if (!game.hasSmallPlanets()) {
      setTip('容器内暂无星尘或冰卫可净化（未消耗充能）。', 1.8);
      return;
    }
    const res = game.vaporizeSmall();
    if (res) {
      audio.playVaporize(res.count);
      if (game.score > records.bestScore) {
        records.bestScore = game.score;
        saveRecords(records);
      }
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

  ui.holdBtn?.addEventListener('click', handleSwap);
  ui.shakeBtn?.addEventListener('click', handleShake);
  ui.vaporizeBtn?.addEventListener('click', handleVaporize);

  ui.muteBtn?.addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    records.muted = audio.muted;
    saveRecords(records);
    syncMuteUI();
    if (!audio.muted) {
      audio.unlock();
      audio.playSwap();
    }
  });

  ui.restartBtn?.addEventListener('click', () => {
    audio.unlock();
    startRun(activeMode);
  });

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

  // Keyboard controls: ArrowLeft/Right/A/D, Space/Enter drop, C swap, X shake, V vaporize, M mute, R restart
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const key = e.key;
    const lower = key.toLowerCase();

    if (e.repeat && ['m', 'r', 'c', 'x', 'v'].includes(lower)) return;
    if (lower === 'm') {
      e.preventDefault();
      ui.muteBtn?.click();
      return;
    }

    if (lower === 'r') {
      e.preventDefault();
      audio.unlock();
      startRun(activeMode);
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
      heldKeys.left = true;
      game.moveAim(-12);
    } else if (key === 'ArrowRight' || lower === 'd') {
      e.preventDefault();
      heldKeys.right = true;
      game.moveAim(12);
    } else if (key === ' ' || key === 'Enter' || key === 'ArrowDown' || lower === 's') {
      e.preventDefault();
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
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); });

  // Main animation loop
  let lastTs = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (game.state === 'playing') {
      const moveDir = (heldKeys.right ? 1 : 0) - (heldKeys.left ? 1 : 0);
      if (moveDir !== 0) {
        game.moveAim(moveDir * 310 * dt);
      }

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
            if (game.score > records.bestScore) {
              records.bestScore = game.score;
              saveRecords(records);
            }
          } else if (ev.type === 'danger') {
            audio.playDangerTick();
          } else if (ev.type === 'gameover') {
            audio.playGameOver();
            showGameOver();
          }
        }
      }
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
    requestAnimationFrame(frame);
  }

  // Initial setup
  buildTitleParade();
  buildEvolutionBar();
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
    syncHUD(true);
  }

  requestAnimationFrame(frame);

  // Scoped Service Worker registration
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
