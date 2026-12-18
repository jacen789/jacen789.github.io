/**
 * 《星铸方块 · CORE STACK》交互控制器
 * 支持：全尺寸防遮挡拖拽落块 + 一键点选落块 + 键盘快捷键 (1/2/3, 方向键, Z, H, R, B, M) + 本地持久化 + PWA Service Worker
 */

import {
  BOARD_SIZE,
  CoreStackGame,
  HAMMER_CHARGE_LINES,
  MAX_TOOL_CHARGES,
  MAX_UNDO_CHARGES,
  ROTATE_CHARGE_LINES,
  STREAK_WINDOW,
  UNDO_CHARGE_LINES,
  getDailyKey,
} from './engine.js';
import { CoreStackRenderer, renderPieceCanvas } from './render.js';
import { CoreStackAudio } from './audio.js';

export const CORE_STACK_STORAGE_KEY = 'core_stack_v1';

const DRAG_THRESHOLD_PX = 6;

export function loadProgress(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const fallback = { bestScore: 0, bestCombo: 0, bestLines: 0, daily: {}, muted: false };
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(CORE_STACK_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      bestScore: Number(parsed?.bestScore) || 0,
      bestCombo: Number(parsed?.bestCombo) || 0,
      bestLines: Number(parsed?.bestLines) || 0,
      daily: parsed?.daily && typeof parsed.daily === 'object' ? { ...parsed.daily } : {},
      muted: Boolean(parsed?.muted),
    };
  } catch {
    return fallback;
  }
}

export function saveProgress(data, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    // Keep only recent 30 daily records to stay compact
    const dailyEntries = Object.entries(data.daily || {}).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 30);
    const payload = {
      bestScore: Number(data.bestScore) || 0,
      bestCombo: Number(data.bestCombo) || 0,
      bestLines: Number(data.bestLines) || 0,
      daily: Object.fromEntries(dailyEntries),
      muted: Boolean(data.muted),
    };
    storage.setItem(CORE_STACK_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore storage quota errors */
  }
}

/**
 * 在拖拽时为浮空晶石寻找最近且合法的棋盘落点（温和磁吸容错）
 */
export function findBestSnapPlacement(game, piece, rowF, colF) {
  if (!game || !piece) return null;
  const r0 = Math.round(rowF);
  const c0 = Math.round(colF);
  if (game.canPlace(piece, r0, c0)) {
    return { row: r0, col: c0 };
  }
  let best = null;
  let bestDist = 0.85 * 0.85;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = r0 + dr;
      const c = c0 + dc;
      if (!game.canPlace(piece, r, c)) continue;
      const d2 = (r - rowF) * (r - rowF) + (c - colF) * (c - colF);
      if (d2 <= bestDist) {
        bestDist = d2;
        best = { row: r, col: c };
      }
    }
  }
  return best;
}

/**
 * 点选落块模式下，以点击格为视觉中心寻找最自然的合法落点
 */
export function findTapPlacement(game, piece, tapRow, tapCol) {
  if (!game || !piece) return null;
  const centerR = tapRow - (piece.rows - 1) / 2;
  const centerC = tapCol - (piece.cols - 1) / 2;
  const baseR = Math.round(centerR);
  const baseC = Math.round(centerC);
  if (game.canPlace(piece, baseR, baseC)) {
    return { row: baseR, col: baseC };
  }

  let best = null;
  let bestDist = Infinity;
  // Also consider every placement where one of the piece's cells covers (tapRow, tapCol)
  for (const [dr, dc] of piece.cells) {
    const r = tapRow - dr;
    const c = tapCol - dc;
    if (!game.canPlace(piece, r, c)) continue;
    const d2 = (r - centerR) * (r - centerR) + (c - centerC) * (c - centerC);
    if (d2 < bestDist) {
      bestDist = d2;
      best = { row: r, col: c };
    }
  }
  return best;
}

export function initCoreStackApp() {
  if (typeof document === 'undefined') return null;

  const canvas = document.getElementById('cs-canvas');
  const boardFrame = document.getElementById('cs-board-frame');
  const dragGhost = document.getElementById('cs-drag-ghost');
  if (!canvas) return null;

  const els = {
    modeEndless: document.getElementById('cs-mode-endless'),
    modeDaily: document.getElementById('cs-mode-daily'),
    muteBtn: document.getElementById('cs-mute'),
    restartBtn: document.getElementById('cs-restart'),
    scoreLabel: document.getElementById('cs-score-label'),
    scoreVal: document.getElementById('cs-score'),
    bestLabel: document.getElementById('cs-best-label'),
    bestVal: document.getElementById('cs-best'),
    comboMeter: document.getElementById('cs-combo-meter'),
    comboTag: document.getElementById('cs-combo-tag'),
    feverBadge: document.getElementById('cs-fever-badge'),
    comboPips: document.getElementById('cs-combo-pips'),
    undoBtn: document.getElementById('cs-tool-undo'),
    undoFill: document.getElementById('cs-undo-fill'),
    undoSub: document.getElementById('cs-undo-sub'),
    undoCharges: document.getElementById('cs-undo-charges'),
    hintBtn: document.getElementById('cs-tool-hint'),
    hintSub: document.getElementById('cs-hint-sub'),
    tip: document.getElementById('cs-tip'),
    giveupBtn: document.getElementById('cs-giveup'),
    slots: [0, 1, 2].map((i) => document.getElementById(`cs-slot-${i}`)),
    rotateBtn: document.getElementById('cs-tool-rotate'),
    rotateFill: document.getElementById('cs-rotate-fill'),
    rotateSub: document.getElementById('cs-rotate-sub'),
    rotateCharges: document.getElementById('cs-rotate-charges'),
    hammerBtn: document.getElementById('cs-tool-hammer'),
    hammerFill: document.getElementById('cs-hammer-fill'),
    hammerSub: document.getElementById('cs-hammer-sub'),
    hammerCharges: document.getElementById('cs-hammer-charges'),
    overDialog: document.getElementById('cs-over-dialog'),
    overMode: document.getElementById('cs-over-mode'),
    overScore: document.getElementById('cs-over-score'),
    overNewBest: document.getElementById('cs-over-newbest'),
    overLines: document.getElementById('cs-over-lines'),
    overCombo: document.getElementById('cs-over-combo'),
    overCross: document.getElementById('cs-over-cross'),
    overUndo: document.getElementById('cs-over-undo'),
    overRetry: document.getElementById('cs-over-retry'),
    overSwitch: document.getElementById('cs-over-switch'),
  };

  const urlParams = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const initialMode = urlParams.get('mode') === 'daily' ? 'daily' : 'endless';

  const progress = loadProgress();
  const audio = new CoreStackAudio();
  audio.setMuted(progress.muted);

  const game = new CoreStackGame({ mode: initialMode, dailyKey: getDailyKey() });
  const renderer = new CoreStackRenderer(canvas);

  let selectedSlot = null;
  let toolMode = null; // null | 'rotate' | 'hammer'
  let hintTarget = null; // { slotIndex, row, col, clearRows, clearCols, scoreGain, piece } | null
  let kbCursor = null; // { row, col } | null
  let dragState = null; // { slotIndex, pointerId, pointerType, startX, startY, active, ghostCellPx, ghostW, ghostH, snap }
  let overShown = false;
  let rafId = null;
  let lastTs = 0;

  const clearHint = () => {
    hintTarget = null;
    renderer.setHint(null);
  };

  const setTip = (text, alert = false) => {
    if (!els.tip) return;
    els.tip.textContent = text;
    els.tip.classList.toggle('is-alert', alert);
  };

  const getCurrentBest = () => {
    if (game.mode === 'daily') {
      return Number(progress.daily?.[game.dailyKey]?.bestScore) || 0;
    }
    return progress.bestScore || 0;
  };

  const commitRecords = () => {
    let isNewBest = false;
    if (game.mode === 'daily') {
      const prev = progress.daily[game.dailyKey] || { bestScore: 0, bestCombo: 0, bestLines: 0 };
      if (game.score > prev.bestScore) isNewBest = true;
      progress.daily[game.dailyKey] = {
        bestScore: Math.max(prev.bestScore, game.score),
        bestCombo: Math.max(prev.bestCombo, game.bestCombo),
        bestLines: Math.max(prev.bestLines, game.linesCleared),
      };
    }
    if (game.score > progress.bestScore) {
      progress.bestScore = game.score;
      if (game.mode === 'endless') isNewBest = true;
    }
    if (game.bestCombo > progress.bestCombo) progress.bestCombo = game.bestCombo;
    if (game.linesCleared > progress.bestLines) progress.bestLines = game.linesCleared;
    saveProgress(progress);
    return isNewBest;
  };

  const renderChargeDots = (container, count, maxCount = MAX_TOOL_CHARGES) => {
    if (!container) return;
    const dots = [];
    for (let i = 0; i < maxCount; i++) {
      const dot = document.createElement('span');
      dot.className = i < count ? 'cs-charge-dot is-full' : 'cs-charge-dot';
      dots.push(dot);
    }
    container.replaceChildren(...dots);
  };

  const renderTray = () => {
    els.slots.forEach((slotBtn, idx) => {
      if (!slotBtn) return;
      const piece = game.tray[idx];
      const slotCanvas = slotBtn.querySelector('.cs-slot-canvas');
      if (!piece) {
        slotBtn.disabled = true;
        slotBtn.classList.remove('is-selected', 'is-dragging', 'is-rotate-target', 'is-unplaceable', 'is-hinted');
        slotBtn.setAttribute('aria-pressed', 'false');
        slotBtn.setAttribute('aria-label', `托盘 ${idx + 1} 号已放置`);
        if (slotCanvas) {
          const cctx = slotCanvas.getContext('2d');
          cctx?.clearRect(0, 0, slotCanvas.width, slotCanvas.height);
        }
        return;
      }

      const fits = game.canPieceFitAnywhere(piece);
      const isHinted = Boolean(hintTarget && hintTarget.slotIndex === idx);
      slotBtn.disabled = game.state !== 'playing';
      slotBtn.classList.toggle('is-selected', selectedSlot === idx);
      slotBtn.classList.toggle('is-dragging', Boolean(dragState?.active && dragState.slotIndex === idx));
      slotBtn.classList.toggle('is-rotate-target', toolMode === 'rotate');
      slotBtn.classList.toggle('is-unplaceable', !fits);
      slotBtn.classList.toggle('is-hinted', isHinted);
      slotBtn.setAttribute('aria-pressed', String(selectedSlot === idx));
      slotBtn.setAttribute('aria-label', `托盘 ${idx + 1} 号：${piece.name}（${piece.cells.length} 格）${isHinted ? '，推荐落点' : ''}`);

      if (slotCanvas) {
        const maxDim = Math.max(piece.rows, piece.cols);
        const slotWidth = slotBtn.clientWidth || 100;
        const maxCanvasPx = Math.min(76, Math.max(54, slotWidth - 18));
        const cellPx = Math.max(12, Math.min(20, Math.floor((maxCanvasPx - 8) / maxDim)));
        renderPieceCanvas(slotCanvas, piece, cellPx, { pad: 4, alpha: fits ? 1 : 0.72 });
      }
    });
  };

  const syncHud = (bumpScore = false) => {
    if (els.modeEndless && els.modeDaily) {
      const isDaily = game.mode === 'daily';
      els.modeEndless.classList.toggle('is-active', !isDaily);
      els.modeEndless.setAttribute('aria-pressed', String(!isDaily));
      els.modeDaily.classList.toggle('is-active', isDaily);
      els.modeDaily.setAttribute('aria-pressed', String(isDaily));
    }

    if (els.muteBtn) {
      els.muteBtn.classList.toggle('is-muted', audio.isMuted());
      els.muteBtn.setAttribute('aria-pressed', String(audio.isMuted()));
      els.muteBtn.textContent = audio.isMuted() ? '✕' : '♪';
    }

    if (els.scoreLabel) {
      els.scoreLabel.textContent = game.mode === 'daily' ? `每日 ${game.dailyKey.slice(5)}` : '当前星铸分';
    }
    if (els.bestLabel) {
      els.bestLabel.textContent = game.mode === 'daily' ? '今日最高' : '历史最高';
    }
    if (els.scoreVal) {
      els.scoreVal.textContent = String(game.score);
      if (bumpScore) {
        els.scoreVal.classList.remove('is-bump');
        void els.scoreVal.offsetWidth;
        els.scoreVal.classList.add('is-bump');
      }
    }
    if (els.bestVal) {
      els.bestVal.textContent = String(Math.max(getCurrentBest(), game.score));
    }

    // Streak Combo & Fever meter
    const activeStreak = game.streak;
    if (els.comboMeter && els.comboTag && els.comboPips) {
      const hot = activeStreak >= 2;
      els.comboMeter.classList.toggle('is-hot', hot && !game.feverActive);
      els.comboMeter.classList.toggle('is-fever', game.feverActive);
      els.comboTag.textContent = activeStreak >= 1 ? `连消 ×${activeStreak}` : '连消 ×1';
      if (els.feverBadge) {
        els.feverBadge.hidden = !game.feverActive;
      }
      const remainingSteps = activeStreak > 0 ? Math.max(0, STREAK_WINDOW - game.placementsSinceClear) : 0;
      const pips = [...els.comboPips.children];
      pips.forEach((pip, i) => {
        pip.classList.toggle('is-lit', i < remainingSteps);
      });
    }

    // Undo button state
    if (els.undoBtn) {
      const canUndo = game.canUndo();
      els.undoBtn.disabled = !canUndo;
      const pct = game.undoCharges >= MAX_UNDO_CHARGES
        ? 100
        : Math.round((game.undoProgress / UNDO_CHARGE_LINES) * 100);
      if (els.undoFill) els.undoFill.style.width = `${pct}%`;
      if (els.undoSub) {
        els.undoSub.textContent = game.undoCharges >= MAX_UNDO_CHARGES
          ? `已满 (${game.undoCharges}/${MAX_UNDO_CHARGES})`
          : `消行 ${game.undoProgress}/${UNDO_CHARGE_LINES}`;
      }
      renderChargeDots(els.undoCharges, game.undoCharges, MAX_UNDO_CHARGES);
    }

    // Hint button state
    if (els.hintBtn) {
      const canHint = game.state === 'playing' && game.hasAnyMove();
      els.hintBtn.disabled = !canHint;
      els.hintBtn.classList.toggle('is-active', Boolean(hintTarget));
      els.hintBtn.setAttribute('aria-pressed', String(Boolean(hintTarget)));
      if (els.hintSub) {
        els.hintSub.textContent = hintTarget
          ? `#${hintTarget.slotIndex + 1} · +${hintTarget.scoreGain}`
          : '最佳落点';
      }
    }

    // Tools state
    if (els.rotateBtn) {
      const canRotate = game.state === 'playing' && game.tools.rotate > 0;
      els.rotateBtn.disabled = !canRotate;
      els.rotateBtn.classList.toggle('is-armed', toolMode === 'rotate');
      els.rotateBtn.classList.toggle('is-rescue', game.rescueNeeded && canRotate);
      els.rotateBtn.setAttribute('aria-pressed', String(toolMode === 'rotate'));
      const pct = game.tools.rotate >= MAX_TOOL_CHARGES
        ? 100
        : Math.round((game.toolProgress.rotate / ROTATE_CHARGE_LINES) * 100);
      if (els.rotateFill) els.rotateFill.style.width = `${pct}%`;
      if (els.rotateSub) {
        els.rotateSub.textContent = game.tools.rotate >= MAX_TOOL_CHARGES
          ? '充能已满 (2/2)'
          : `消行 ${game.toolProgress.rotate}/${ROTATE_CHARGE_LINES}`;
      }
      renderChargeDots(els.rotateCharges, game.tools.rotate);
    }

    if (els.hammerBtn) {
      const canHammer = game.state === 'playing' && game.tools.hammer > 0 && game.getOccupiedCount() > 0;
      els.hammerBtn.disabled = !canHammer;
      els.hammerBtn.classList.toggle('is-armed', toolMode === 'hammer');
      els.hammerBtn.classList.toggle('is-rescue', game.rescueNeeded && canHammer);
      els.hammerBtn.setAttribute('aria-pressed', String(toolMode === 'hammer'));
      const pct = game.tools.hammer >= MAX_TOOL_CHARGES
        ? 100
        : Math.round((game.toolProgress.hammer / HAMMER_CHARGE_LINES) * 100);
      if (els.hammerFill) els.hammerFill.style.width = `${pct}%`;
      if (els.hammerSub) {
        els.hammerSub.textContent = game.tools.hammer >= MAX_TOOL_CHARGES
          ? '充能已满 (2/2)'
          : `消行 ${game.toolProgress.hammer}/${HAMMER_CHARGE_LINES}`;
      }
      renderChargeDots(els.hammerCharges, game.tools.hammer);
    }

    boardFrame?.classList.toggle('is-fever', game.feverActive && toolMode !== 'hammer');
    boardFrame?.classList.toggle('is-hammer-mode', toolMode === 'hammer');
    if (els.giveupBtn) {
      els.giveupBtn.hidden = !game.rescueNeeded || game.state !== 'playing';
    }

    renderTray();
  };

  const openGameOverDialog = (isNewBest) => {
    if (overShown || !els.overDialog) return;
    overShown = true;
    renderer.setGhost(null);
    renderer.setHammerHover(null);
    clearHint();
    selectedSlot = null;
    toolMode = null;

    if (els.overMode) {
      els.overMode.textContent = game.mode === 'daily'
        ? `每日同局 ${game.dailyKey} · 结算`
        : '经典无尽 · 锻造结算';
    }
    if (els.overScore) els.overScore.textContent = String(game.score);
    if (els.overNewBest) els.overNewBest.hidden = !isNewBest;
    if (els.overLines) els.overLines.textContent = String(game.linesCleared);
    if (els.overCombo) els.overCombo.textContent = `×${Math.max(1, game.bestCombo)}`;
    if (els.overCross) els.overCross.textContent = String(game.crossBlasts);
    if (els.overUndo) els.overUndo.hidden = !game.canUndo();
    if (els.overSwitch) {
      els.overSwitch.textContent = game.mode === 'daily' ? '转玩经典无尽' : '挑战每日同局';
    }

    audio.playGameOver();
    if (typeof els.overDialog.showModal === 'function' && !els.overDialog.open) {
      els.overDialog.showModal();
    }
  };

  const closeGameOverDialog = () => {
    overShown = false;
    if (els.overDialog?.open) {
      els.overDialog.close();
      els.overDialog.returnValue = '';
    }
  };

  const startNewGame = (mode = game.mode) => {
    closeGameOverDialog();
    cancelDrag();
    selectedSlot = null;
    toolMode = null;
    kbCursor = null;
    clearHint();
    renderer.clearEffects();
    renderer.setGhost(null);
    renderer.setHammerHover(null);
    renderer.setKeyboardCursor(null);

    game.reset({ mode, dailyKey: getDailyKey() });

    // Sync query parameter without page reload
    if (typeof history !== 'undefined' && typeof location !== 'undefined') {
      const nextUrl = new URL(location.href);
      if (mode === 'daily') nextUrl.searchParams.set('mode', 'daily');
      else nextUrl.searchParams.delete('mode');
      history.replaceState(null, '', nextUrl);
    }

    setTip(
      mode === 'daily'
        ? `每日同局 ${game.dailyKey} 已就绪！拖拽或点选晶石放入棋盘。`
        : '拖拽或点选下方晶石块放入棋盘，填满整行或整列即可爆破消除。'
    );
    syncHud();
  };

  const updateRescueOrOver = () => {
    const isNewBest = commitRecords();
    if (game.state === 'gameover') {
      setTip(
        game.canUndo()
          ? '棋盘已满！可按 Z 撤回最后一步，或查看本局结算。'
          : '棋盘已满且无可用工具，星铸定格！',
        true
      );
      syncHud(true);
      setTimeout(() => {
        if (game.state === 'gameover') openGameOverDialog(isNewBest);
      }, 320);
      return;
    }
    if (game.rescueNeeded) {
      setTip('无处可放！使用下方「旋转炉」「熔毁锤」或「撤回」即可破局！', true);
    }
    syncHud(true);
  };

  const executePlace = (slotIndex, row, col) => {
    const res = game.placePiece(slotIndex, row, col);
    if (!res.ok) {
      audio.playInvalid();
      return false;
    }

    selectedSlot = null;
    toolMode = null;
    clearHint();
    renderer.setGhost(null);
    renderer.spawnLineClearEffects(res);
    audio.playPlace(res.piece.cells.length);

    if (res.lineCount > 0) {
      audio.playClear(res.lineCount, res.streak, res.isCrossBlast);
      if (res.feverJustActivated) audio.playFever();
      if (res.isPerfectClear) audio.playPerfectClear();
      if (res.earnedTools.length > 0) audio.playToolReady();

      const tags = [];
      if (res.isPerfectClear) tags.push('完美清盘 +600');
      if (res.feverJustActivated) tags.push('★ 狂热模式 ×2');
      else if (res.feverActive) tags.push('狂热 ×2');
      if (res.isCrossBlast) tags.push('十字爆破');
      else if (res.lineCount >= 2) tags.push(`${res.lineCount} 连消除`);
      else tags.push('整行消除');
      if (res.streak >= 2) tags.push(`连消 ×${res.streak}`);
      if (res.earnedTools.includes('rotate')) tags.push('旋转炉 +1');
      if (res.earnedTools.includes('hammer')) tags.push('熔毁锤 +1');
      if (res.earnedTools.includes('undo')) tags.push('撤回 +1');
      setTip(`${tags.join(' · ')}（+${res.totalPoints} 分）`);
    } else if (game.rescueNeeded) {
      setTip('无处可放！使用下方「旋转炉」「熔毁锤」或「撤回」即可破局！', true);
    } else {
      setTip('继续拼接，连续 3 步消除即可点燃 2× 狂热模式！');
    }

    updateRescueOrOver();
    return true;
  };

  const executeRotate = (slotIndex) => {
    const res = game.rotateTrayPiece(slotIndex);
    if (!res.ok) {
      audio.playInvalid();
      if (res.reason === 'symmetric') {
        setTip('该晶石对称，无需旋转（未消耗次数）。');
      }
      return false;
    }
    audio.playRotate();
    clearHint();
    toolMode = null;
    selectedSlot = slotIndex;
    setTip(`已将 ${slotIndex + 1} 号晶石顺时针旋转 90°！点击棋盘即可落块。`);
    updateRescueOrOver();
    return true;
  };

  const executeHammer = (row, col) => {
    const res = game.useHammer(row, col);
    if (!res.ok) {
      audio.playInvalid();
      if (res.reason === 'empty_target') {
        setTip('该 3×3 区域没有晶石，请点击有方块的位置！');
      }
      return false;
    }
    toolMode = null;
    clearHint();
    renderer.setHammerHover(null);
    renderer.spawnHammerEffects(res);
    audio.playHammer();
    setTip(`熔毁锤粉碎 ${res.shatteredBlocks.length} 枚晶石（+${res.points} 分）！`);
    updateRescueOrOver();
    return true;
  };

  const executeUndo = () => {
    audio.unlock();
    const res = game.undo();
    if (!res.ok) {
      audio.playInvalid();
      setTip(
        res.reason === 'no_charges'
          ? '撤回充能已用完，消除 6 行即可充能 +1！'
          : '暂无可撤回的上一步操作。'
      );
      return false;
    }
    closeGameOverDialog();
    cancelDrag();
    selectedSlot = null;
    toolMode = null;
    kbCursor = null;
    clearHint();
    renderer.setGhost(null);
    renderer.setHammerHover(null);
    renderer.setKeyboardCursor(null);
    renderer.spawnUndoEffect();
    audio.playUndo();
    setTip(`已撤回上一步！（剩余撤回 ${res.remaining} 次）`);
    syncHud(true);
    return true;
  };

  const onTriggerHint = () => {
    if (game.state !== 'playing') return;
    audio.unlock();

    if (hintTarget) {
      clearHint();
      setTip('已关闭落点提示。');
      syncHud();
      return;
    }

    const best = game.findBestPlacement();
    if (!best || !game.tray[best.slotIndex]) {
      audio.playInvalid();
      setTip('当前无可落点，请使用旋转炉、熔毁锤或撤回！', true);
      syncHud();
      return;
    }

    const piece = game.tray[best.slotIndex];
    toolMode = null;
    renderer.setHammerHover(null);
    selectedSlot = best.slotIndex;
    hintTarget = { ...best, piece };
    renderer.setHint(hintTarget);
    audio.playHint();

    const clearTotal = best.clearRows.length + best.clearCols.length;
    const isCross = best.clearRows.length > 0 && best.clearCols.length > 0;
    const clearDesc = isCross
      ? `十字爆破 ${clearTotal} 行`
      : clearTotal > 0
        ? `可消 ${clearTotal} 行`
        : '最优稳健布局';
    setTip(`推荐：${best.slotIndex + 1} 号「${piece.name}」→ ${clearDesc}（+${best.scoreGain} 分），点按金色虚框或拖入即可！`);
    syncHud();
  };

  const hideDragGhost = () => {
    if (dragGhost) dragGhost.hidden = true;
  };

  const cancelDrag = () => {
    if (!dragState) return;
    dragState = null;
    hideDragGhost();
    renderer.setGhost(null);
    renderTray();
  };

  const positionDragGhost = (clientX, clientY) => {
    if (!dragState || !dragGhost) return;
    const piece = game.tray[dragState.slotIndex];
    if (!piece) return;

    const isTouch = dragState.pointerType === 'touch';
    const liftY = isTouch ? Math.max(78, dragState.ghostH * 0.55 + 36) : 0;
    const left = clientX - dragState.ghostW * 0.5;
    const top = clientY - dragState.ghostH * 0.5 - liftY;
    dragGhost.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;

    const { rect, boardPad, cssCellSize } = renderer.getBoardMetrics();
    const padPx = 4;
    const pieceOriginX = left + padPx;
    const pieceOriginY = top + padPx;
    const colF = (pieceOriginX - (rect.left + boardPad / (rect.width ? renderer.cssSize / rect.width : 1))) / cssCellSize;
    const rowF = (pieceOriginY - (rect.top + boardPad / (rect.height ? renderer.cssSize / rect.height : 1))) / cssCellSize;

    const snap = findBestSnapPlacement(game, piece, rowF, colF);
    dragState.snap = snap;
    if (snap) {
      const preview = game.previewClear(piece, snap.row, snap.col);
      renderer.setGhost({ piece, row: snap.row, col: snap.col, preview });
    } else {
      renderer.setGhost(null);
    }
  };

  const onSlotPointerDown = (slotIndex, e) => {
    if (e.button > 0 || game.state !== 'playing') return;
    const piece = game.tray[slotIndex];
    if (!piece) return;

    audio.unlock();
    kbCursor = null;
    renderer.setKeyboardCursor(null);

    if (toolMode === 'rotate') {
      e.preventDefault();
      executeRotate(slotIndex);
      return;
    }

    if (toolMode === 'hammer') {
      toolMode = null;
      renderer.setHammerHover(null);
    }

    const { cssCellSize } = renderer.getBoardMetrics();
    const ghostCellPx = Math.max(24, Math.round(cssCellSize));
    dragState = {
      slotIndex,
      pointerId: e.pointerId,
      pointerType: e.pointerType || 'mouse',
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      ghostCellPx,
      ghostW: piece.cols * ghostCellPx + 8,
      ghostH: piece.rows * ghostCellPx + 8,
      snap: null,
    };
  };

  const onWindowPointerMove = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.active) {
      if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return;
      const piece = game.tray[dragState.slotIndex];
      if (!piece) {
        cancelDrag();
        return;
      }
      dragState.active = true;
      selectedSlot = dragState.slotIndex;
      audio.playPickup();
      if (dragGhost) {
        renderPieceCanvas(dragGhost, piece, dragState.ghostCellPx, { pad: 4, alpha: 0.94 });
        dragGhost.hidden = false;
      }
      renderTray();
    }
    positionDragGhost(e.clientX, e.clientY);
  };

  const onWindowPointerUp = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const st = dragState;
    dragState = null;
    hideDragGhost();

    if (st.active) {
      if (st.snap) {
        executePlace(st.slotIndex, st.snap.row, st.snap.col);
      } else {
        renderer.setGhost(null);
        selectedSlot = null;
        renderTray();
      }
      return;
    }

    // Crisp tap/click: toggle Tap-to-Place selection!
    audio.playPickup();
    if (selectedSlot === st.slotIndex) {
      selectedSlot = null;
      renderer.setGhost(null);
      setTip('已取消选中，拖拽或点选晶石即可继续。');
    } else {
      selectedSlot = st.slotIndex;
      const p = game.tray[st.slotIndex];
      setTip(`已选中「${p?.name || '晶石'}」— 点击棋盘落块，或按 R 旋转。`);
    }
    renderTray();
  };

  const resolveBoardTapSnap = (piece, r, c) => {
    if (
      hintTarget &&
      hintTarget.slotIndex === selectedSlot &&
      hintTarget.piece === piece &&
      game.canPlace(piece, hintTarget.row, hintTarget.col)
    ) {
      for (const [dr, dc] of piece.cells) {
        if (hintTarget.row + dr === r && hintTarget.col + dc === c) {
          return { row: hintTarget.row, col: hintTarget.col };
        }
      }
    }
    return findTapPlacement(game, piece, r, c);
  };

  const onCanvasPointerMove = (e) => {
    if (dragState?.active || game.state !== 'playing') return;
    const { rowF, colF, inside } = renderer.clientToCellFloat(e.clientX, e.clientY);
    if (!inside) {
      renderer.setGhost(null);
      renderer.setHammerHover(null);
      return;
    }
    const r = Math.max(0, Math.min(BOARD_SIZE - 1, Math.floor(rowF)));
    const c = Math.max(0, Math.min(BOARD_SIZE - 1, Math.floor(colF)));

    if (toolMode === 'hammer') {
      renderer.setHammerHover({ row: r, col: c });
      renderer.setGhost(null);
      return;
    }
    renderer.setHammerHover(null);

    if (selectedSlot !== null && game.tray[selectedSlot]) {
      const piece = game.tray[selectedSlot];
      const snap = resolveBoardTapSnap(piece, r, c);
      if (snap) {
        renderer.setGhost({ piece, row: snap.row, col: snap.col, preview: game.previewClear(piece, snap.row, snap.col) });
      } else {
        renderer.setGhost(null);
      }
    }
  };

  const onCanvasPointerLeave = () => {
    if (!dragState?.active && !kbCursor) {
      renderer.setGhost(null);
      renderer.setHammerHover(null);
    }
  };

  const onCanvasPointerDown = (e) => {
    if (e.button > 0 || game.state !== 'playing') return;
    audio.unlock();
    const { rowF, colF, inside } = renderer.clientToCellFloat(e.clientX, e.clientY);
    if (!inside) return;
    const r = Math.max(0, Math.min(BOARD_SIZE - 1, Math.floor(rowF)));
    const c = Math.max(0, Math.min(BOARD_SIZE - 1, Math.floor(colF)));

    if (toolMode === 'hammer') {
      executeHammer(r, c);
      return;
    }

    if (selectedSlot !== null && game.tray[selectedSlot]) {
      const piece = game.tray[selectedSlot];
      const snap = resolveBoardTapSnap(piece, r, c);
      if (snap) {
        executePlace(selectedSlot, snap.row, snap.col);
      } else {
        audio.playInvalid();
        setTip('此处空间不足，试试换个位置或使用旋转炉！');
      }
    }
  };

  const onToggleRotate = () => {
    if (game.state !== 'playing' || game.tools.rotate <= 0) return;
    audio.unlock();
    if (selectedSlot !== null && game.tray[selectedSlot]) {
      executeRotate(selectedSlot);
      return;
    }
    toolMode = toolMode === 'rotate' ? null : 'rotate';
    renderer.setHammerHover(null);
    setTip(
      toolMode === 'rotate'
        ? '旋转炉已就绪：点击下方任意待放置晶石，顺时针旋转 90°！'
        : '已取消旋转炉。'
    );
    syncHud();
  };

  const onToggleHammer = () => {
    if (game.state !== 'playing' || game.tools.hammer <= 0 || game.getOccupiedCount() === 0) return;
    audio.unlock();
    selectedSlot = null;
    renderer.setGhost(null);
    toolMode = toolMode === 'hammer' ? null : 'hammer';
    if (toolMode !== 'hammer') renderer.setHammerHover(null);
    setTip(
      toolMode === 'hammer'
        ? '熔毁锤已激活：点击棋盘任意晶石格，粉碎 3×3 区域！'
        : '已收起熔毁锤。'
    );
    syncHud();
  };

  const onToggleMute = () => {
    audio.setMuted(!audio.isMuted());
    progress.muted = audio.isMuted();
    saveProgress(progress);
    syncHud();
  };

  const syncKeyboardPreview = () => {
    renderer.setKeyboardCursor(kbCursor);
    if (!kbCursor) {
      renderer.setGhost(null);
      renderer.setHammerHover(null);
      return;
    }
    if (toolMode === 'hammer') {
      renderer.setHammerHover(kbCursor);
      renderer.setGhost(null);
      return;
    }
    if (selectedSlot !== null && game.tray[selectedSlot]) {
      const piece = game.tray[selectedSlot];
      const snap = findTapPlacement(game, piece, kbCursor.row, kbCursor.col);
      if (snap) {
        renderer.setGhost({ piece, row: snap.row, col: snap.col, preview: game.previewClear(piece, snap.row, snap.col) });
      } else {
        renderer.setGhost(null);
      }
    }
  };

  const onKeyDown = (e) => {
    const k = String(e.key || '').toLowerCase();

    // Allow Z or Ctrl/Cmd+Z for Undo (even right after a fatal move if undo charge remains)
    if (k === 'z' && !e.altKey) {
      if (e.target?.closest?.('input, textarea')) return;
      if (game.canUndo()) {
        e.preventDefault();
        executeUndo();
      }
      return;
    }

    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (els.overDialog?.open) return;

    if (k === 'm') {
      onToggleMute();
      return;
    }
    if (game.state !== 'playing') return;

    if (k === 'h') {
      e.preventDefault();
      onTriggerHint();
      return;
    }

    if (k === '1' || k === '2' || k === '3') {
      const idx = Number(k) - 1;
      if (game.tray[idx]) {
        audio.unlock();
        if (toolMode === 'rotate') {
          executeRotate(idx);
        } else {
          toolMode = null;
          selectedSlot = idx;
          audio.playPickup();
          if (!kbCursor) kbCursor = { row: 3, col: 3 };
          setTip(`已选中 ${idx + 1} 号晶石（方向键移动，回车落块，R 旋转）。`);
          syncHud();
          syncKeyboardPreview();
        }
      }
      return;
    }

    if (k === 'r') {
      e.preventDefault();
      if (dragState?.active) {
        // Allow rotating mid-drag on desktop!
        const idx = dragState.slotIndex;
        if (executeRotate(idx) && dragGhost && game.tray[idx]) {
          const p = game.tray[idx];
          dragState.ghostW = p.cols * dragState.ghostCellPx + 8;
          dragState.ghostH = p.rows * dragState.ghostCellPx + 8;
          renderPieceCanvas(dragGhost, p, dragState.ghostCellPx, { pad: 4, alpha: 0.94 });
        }
      } else {
        onToggleRotate();
      }
      return;
    }

    if (k === 'b') {
      e.preventDefault();
      onToggleHammer();
      if (toolMode === 'hammer' && !kbCursor) {
        kbCursor = { row: 3, col: 3 };
        syncKeyboardPreview();
      }
      return;
    }

    if (k === 'escape') {
      cancelDrag();
      selectedSlot = null;
      toolMode = null;
      kbCursor = null;
      clearHint();
      syncKeyboardPreview();
      syncHud();
      return;
    }

    if (k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright') {
      if (selectedSlot === null && toolMode !== 'hammer') return;
      e.preventDefault();
      if (!kbCursor) kbCursor = { row: 3, col: 3 };
      if (k === 'arrowup') kbCursor.row = Math.max(0, kbCursor.row - 1);
      if (k === 'arrowdown') kbCursor.row = Math.min(BOARD_SIZE - 1, kbCursor.row + 1);
      if (k === 'arrowleft') kbCursor.col = Math.max(0, kbCursor.col - 1);
      if (k === 'arrowright') kbCursor.col = Math.min(BOARD_SIZE - 1, kbCursor.col + 1);
      syncKeyboardPreview();
      return;
    }

    if ((k === 'enter' || k === ' ') && kbCursor) {
      if (e.target?.closest?.('button, a')) return;
      e.preventDefault();
      if (toolMode === 'hammer') {
        executeHammer(kbCursor.row, kbCursor.col);
        kbCursor = null;
        syncKeyboardPreview();
      } else if (selectedSlot !== null && game.tray[selectedSlot]) {
        const piece = game.tray[selectedSlot];
        const snap = findTapPlacement(game, piece, kbCursor.row, kbCursor.col);
        if (snap) {
          executePlace(selectedSlot, snap.row, snap.col);
          kbCursor = null;
          syncKeyboardPreview();
        } else {
          audio.playInvalid();
        }
      }
    }
  };

  // Wire listeners
  els.slots.forEach((slotBtn, idx) => {
    slotBtn?.addEventListener('pointerdown', (e) => onSlotPointerDown(idx, e));
    slotBtn?.addEventListener('click', (e) => {
      if (e.detail !== 0 || game.state !== 'playing' || !game.tray[idx]) return;
      audio.unlock();
      if (toolMode === 'rotate') {
        executeRotate(idx);
      } else {
        toolMode = null;
        selectedSlot = selectedSlot === idx ? null : idx;
        audio.playPickup();
        if (selectedSlot !== null && !kbCursor) kbCursor = { row: 3, col: 3 };
        if (selectedSlot === null) kbCursor = null;
        syncHud();
        syncKeyboardPreview();
      }
    });
  });
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', cancelDrag);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', () => {
    renderer.resize();
    renderTray();
  });

  canvas.addEventListener('pointermove', onCanvasPointerMove);
  canvas.addEventListener('pointerleave', onCanvasPointerLeave);
  canvas.addEventListener('pointerdown', onCanvasPointerDown);

  els.modeEndless?.addEventListener('click', () => {
    audio.unlock();
    if (game.mode !== 'endless') startNewGame('endless');
  });
  els.modeDaily?.addEventListener('click', () => {
    audio.unlock();
    if (game.mode !== 'daily') startNewGame('daily');
  });
  els.muteBtn?.addEventListener('click', onToggleMute);
  els.restartBtn?.addEventListener('click', () => {
    audio.unlock();
    startNewGame(game.mode);
  });
  els.undoBtn?.addEventListener('click', executeUndo);
  els.hintBtn?.addEventListener('click', onTriggerHint);
  els.rotateBtn?.addEventListener('click', onToggleRotate);
  els.hammerBtn?.addEventListener('click', onToggleHammer);
  els.giveupBtn?.addEventListener('click', () => {
    game.giveUp();
    const isNewBest = commitRecords();
    syncHud();
    openGameOverDialog(isNewBest);
  });

  els.overUndo?.addEventListener('click', executeUndo);
  els.overRetry?.addEventListener('click', () => {
    audio.unlock();
    startNewGame(game.mode);
  });
  els.overSwitch?.addEventListener('click', () => {
    audio.unlock();
    startNewGame(game.mode === 'daily' ? 'endless' : 'daily');
  });
  els.overDialog?.addEventListener('close', () => {
    if (els.overDialog) els.overDialog.returnValue = '';
  });

  // Render loop
  const tick = (ts) => {
    const dt = lastTs ? (ts - lastTs) / 1000 : 0.016;
    lastTs = ts;
    renderer.step(dt);
    renderer.render(game);
    rafId = requestAnimationFrame(tick);
  };

  renderer.resize();
  syncHud();
  rafId = requestAnimationFrame(tick);

  // Register scoped offline Service Worker
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }

  return {
    game,
    renderer,
    audio,
    startNewGame,
    destroy() {
      if (rafId !== null) cancelAnimationFrame(rafId);
    },
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initCoreStackApp(), { once: true });
  } else {
    initCoreStackApp();
  }
}
