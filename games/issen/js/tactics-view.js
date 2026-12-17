/**
 * 《一闪 · 破阵》交互控制器（鼠标/触屏滑动预瞄、单步回溯、满月居合、剑意三选一与本地纪录）
 */
import { getDailyDateKey } from './constants.js';
import { TACTICS_RELIC_MAP, TacticsRun } from './tactics.js';
import { TacticsRenderer } from './tactics-render.js';

export const POZHEN_STORAGE_KEY = 'issen_pozhen_v1';

export function loadPozhenRecords() {
  const fallback = { bestScore: 0, bestWave: 1, bestSingle: 0, daily: {} };
  try {
    const raw = localStorage.getItem(POZHEN_STORAGE_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object') return fallback;
    return {
      bestScore: Math.max(0, Number(p.bestScore) || 0),
      bestWave: Math.max(1, Number(p.bestWave) || 1),
      bestSingle: Math.max(0, Number(p.bestSingle) || 0),
      daily: p.daily && typeof p.daily === 'object' ? p.daily : {},
    };
  } catch {
    return fallback;
  }
}

function savePozhenRecords(rec) {
  try {
    localStorage.setItem(POZHEN_STORAGE_KEY, JSON.stringify(rec));
  } catch { /* ignore private browsing */ }
}

export function bindTactics(audio, reduceMotion, onExit) {
  const root = document.getElementById('pozhen');
  const canvas = document.getElementById('pz-canvas');
  if (!root || !canvas) {
    return {
      active: false,
      start() {},
      stop() {},
      setTheme() {},
      paint() {},
      handleKey() { return false; },
      getRecords: loadPozhenRecords,
      destroy() {},
    };
  }

  const els = {
    seals: document.getElementById('pz-seals'),
    wave: document.getElementById('pz-wave'),
    score: document.getElementById('pz-score'),
    modeTag: document.getElementById('pz-mode-tag'),
    tip: document.getElementById('pz-tip'),
    iaiBtn: document.getElementById('pz-iai'),
    iaiFill: document.getElementById('pz-iai-fill'),
    iaiLabel: document.getElementById('pz-iai-label'),
    undoBtn: document.getElementById('pz-undo'),
    restartBtn: document.getElementById('pz-restart'),
    relics: document.getElementById('pz-relics'),
    draftModal: document.getElementById('pz-draft'),
    draftTitle: document.getElementById('pz-draft-title'),
    draftSub: document.getElementById('pz-draft-sub'),
    draftCards: document.getElementById('pz-draft-cards'),
    overModal: document.getElementById('pz-over'),
    overLabel: document.getElementById('pz-over-label'),
    overRank: document.getElementById('pz-over-rank'),
    overScore: document.getElementById('pz-over-score'),
    overBest: document.getElementById('pz-over-best'),
    overWave: document.getElementById('pz-over-wave'),
    overKills: document.getElementById('pz-over-kills'),
    overSingle: document.getElementById('pz-over-single'),
    overRetry: document.getElementById('pz-over-retry'),
    overDaily: document.getElementById('pz-over-daily'),
    overTitle: document.getElementById('pz-over-title'),
  };

  const run = new TacticsRun();
  const renderer = new TacticsRenderer(canvas, { reduceMotion });
  let records = loadPozhenRecords();
  let active = false;
  let rafId = null;
  let lastTs = 0;
  let hoverCell = null;
  let preview = null;
  let validMoves = [];
  let pendingDangerCell = null;
  let pointerDownId = null;
  let pointerDragged = false;
  let downPos = { x: 0, y: 0 };
  let draftTimer = null;
  let recordSavedForRun = false;

  const clearTimers = () => {
    if (draftTimer !== null) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
  };

  const refreshValid = () => {
    validMoves = run.getValidMoves(run.iaiArmed);
    if (hoverCell && !run.canMoveTo(hoverCell.x, hoverCell.y, run.iaiArmed)) {
      hoverCell = null;
      preview = null;
    } else if (hoverCell) {
      preview = run.previewMove(hoverCell.x, hoverCell.y, run.iaiArmed);
    }
  };

  const syncHud = () => {
    if (els.wave) {
      els.wave.textContent = run.wave % 5 === 0 ? `第 ${run.wave} 阵 · 鬼面` : `第 ${run.wave} 阵`;
    }
    if (els.score) {
      els.score.textContent = run.score.toLocaleString();
    }
    if (els.modeTag) {
      els.modeTag.hidden = run.mode !== 'daily';
      if (run.mode === 'daily') els.modeTag.textContent = `每日 · ${run.dailyKey.slice(5)}`;
    }
    if (els.seals) {
      const nodes = [];
      for (let i = 0; i < run.player.maxHp; i++) {
        const s = document.createElement('span');
        s.className = `hp-seal${i < run.player.hp ? '' : ' is-lost'}`;
        nodes.push(s);
      }
      for (let i = 0; i < run.player.shield; i++) {
        const sh = document.createElement('span');
        sh.className = 'pz-shield-pip';
        sh.title = '金身护盾';
        nodes.push(sh);
      }
      els.seals.replaceChildren(...nodes);
    }
    if (els.iaiBtn) {
      const cost = run.getIaiCost();
      const ready = run.isIaiReady();
      const pct = Math.min(100, Math.round((run.iaiCharge / cost) * 100));
      els.iaiBtn.disabled = !ready || run.state !== 'playing';
      els.iaiBtn.classList.toggle('is-ready', ready);
      els.iaiBtn.classList.toggle('is-armed', run.iaiArmed);
      els.iaiBtn.setAttribute('aria-pressed', String(run.iaiArmed));
      if (els.iaiFill) els.iaiFill.style.width = `${pct}%`;
      if (els.iaiLabel) {
        els.iaiLabel.textContent = run.iaiArmed
          ? '满月居合 · 任选落点'
          : ready
          ? '满月居合 · 就绪 (空格)'
          : `满月居合 ${run.iaiCharge}/${cost}`;
      }
    }
    if (els.undoBtn) {
      const canUndo = run.state === 'playing' && !run.undoUsed && Boolean(run.undoSnapshot);
      els.undoBtn.disabled = !canUndo;
      els.undoBtn.textContent = run.undoUsed ? '已回溯' : '回溯 (Z)';
    }
    if (els.relics) {
      const pills = [];
      for (const [id, count] of Object.entries(run.relics)) {
        const def = TACTICS_RELIC_MAP[id];
        if (!def || count <= 0) continue;
        const p = document.createElement('span');
        p.className = 'pz-relic-pip';
        p.textContent = count > 1 ? `${def.seal}II` : def.seal;
        p.title = `${def.name}${count > 1 ? ' II' : ''}：${count > 1 ? def.upgrade : def.desc}`;
        pills.push(p);
      }
      els.relics.replaceChildren(...pills);
      els.relics.hidden = pills.length === 0;
    }
    if (els.tip) {
      if (run.state !== 'playing') {
        els.tip.textContent = '';
      } else if (run.iaiArmed) {
        els.tip.textContent = '点击棋盘任意空格瞬跃，释放 3×3 满月斩并震飞四周敌人。';
      } else if (pendingDangerCell && preview?.danger) {
        els.tip.textContent = '该落点会被敌方击中！再点一次确认，或选择其他安全格。';
      } else if (preview) {
        if (preview.waveCleared) els.tip.textContent = `一刀斩落 ${preview.kills} 敌，直接破阵清场！`;
        else if (preview.bonusTurn) els.tip.textContent = `斩落 ${preview.kills} 敌，触发「免费再动」，敌人原地静止！`;
        else if (preview.danger) els.tip.textContent = '警告：此格处于红区，落点后会受到敌方攻击。';
        else if (preview.kills > 0) els.tip.textContent = `沿途斩杀 ${preview.kills} 敌${preview.kegChains > 0 ? '并引爆火药灯樽' : ''}，落点安全。`;
        else if (preview.kegChains > 0 || preview.wallSlams > 0 || preview.collisions > 0) els.tip.textContent = '刀风震退：撞墙或撞击将触发额外伤害与连锁！';
        else els.tip.textContent = '落点安全。点击执行一闪。';
      } else if (run.wave === 1 && run.guidedTile) {
        els.tip.textContent = '点亮起的金格即可沿直线斩穿敌人与火药灯樽，先来一刀清场！';
      } else if (run.wave === 2 && run.guidedTile) {
        els.tip.textContent = '停在铁甲武士前 1 格，刀风会将其震退撞入火药灯樽！';
      } else if (run.lastTurnSummary?.bonusTurn) {
        els.tip.textContent = '★ 免费再动！敌人尚未回神，趁势再出一刀！';
      } else {
        els.tip.textContent = '沿横竖斜任一格一闪 · 停在敌前可震退 · 3 连斩免费再动。';
      }
    }
  };

  const closeModals = () => {
    if (els.draftModal) els.draftModal.hidden = true;
    if (els.overModal) els.overModal.hidden = true;
  };

  const showDraft = () => {
    if (!els.draftModal || !els.draftCards) return;
    els.draftTitle.textContent = `第 ${run.wave} 阵已破 · 悟一式剑意`;
    els.draftSub.textContent = run.wave % 5 === 0
      ? '斩落机巧鬼面！已恢复 1 枚朱印，挑选你的新剑意：'
      : `当前 ${run.score.toLocaleString()} 分 · 按 1 / 2 / 3 或点击选择`;
    const cards = run.draftChoices.map((def, idx) => {
      const stack = run.getRelic(def.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'blessing-card pz-draft-card';
      btn.dataset.relicId = def.id;

      const head = document.createElement('div');
      head.className = 'blessing-head';
      const seal = document.createElement('span');
      seal.className = 'blessing-seal';
      seal.textContent = def.seal;
      const key = document.createElement('span');
      key.className = 'blessing-key';
      key.textContent = `[${idx + 1}]`;
      head.append(seal, key);

      const name = document.createElement('strong');
      name.className = 'blessing-name';
      name.textContent = stack > 0 ? `${def.name} II` : def.name;

      const desc = document.createElement('p');
      desc.className = 'blessing-desc';
      desc.textContent = stack > 0 ? def.upgrade : def.desc;

      btn.append(head, name, desc);
      btn.addEventListener('click', () => chooseRelic(def.id));
      return btn;
    });
    els.draftCards.replaceChildren(...cards);
    els.draftModal.hidden = false;
    cards[0]?.focus({ preventScroll: true });
  };

  const showGameOver = () => {
    if (!els.overModal) return;
    let isNewBest = false;
    if (!recordSavedForRun) {
      recordSavedForRun = true;
      if (run.mode === 'daily') {
        const prev = records.daily[run.dailyKey]?.score || 0;
        if (run.score > prev) {
          records.daily[run.dailyKey] = { score: run.score, wave: run.wave };
          isNewBest = true;
        }
      } else {
        if (run.score > records.bestScore) {
          records.bestScore = run.score;
          isNewBest = true;
        }
        records.bestWave = Math.max(records.bestWave, run.wave);
        records.bestSingle = Math.max(records.bestSingle, run.maxSingleKills);
      }
      savePozhenRecords(records);
    }
    if (els.overLabel) {
      els.overLabel.textContent = run.mode === 'daily' ? `每日破阵 · ${run.dailyKey}` : '一闪 · 破阵';
    }
    if (els.overRank) els.overRank.textContent = run.getRank();
    if (els.overScore) els.overScore.textContent = run.score.toLocaleString();
    if (els.overBest) els.overBest.hidden = !isNewBest;
    if (els.overWave) els.overWave.textContent = `第 ${run.wave} 阵`;
    if (els.overKills) els.overKills.textContent = String(run.totalKills);
    if (els.overSingle) els.overSingle.textContent = `×${run.maxSingleKills}`;
    if (els.overDaily) els.overDaily.textContent = run.mode === 'daily' ? '无尽破阵' : '每日破阵';
    els.overModal.hidden = false;
    els.overRetry?.focus({ preventScroll: true });
  };

  const playTurnAudio = (events, summary) => {
    audio.playSlash({
      kills: summary.kills || 0,
      combo: Math.max(1, summary.kills || 1),
      iai: Boolean(summary.useIai),
    });
    let kegIdx = 0;
    let bumped = false;
    let thunderCount = 0;
    let hurt = false;
    let shielded = false;
    for (const ev of events) {
      if (ev.type === 'keg_boom') {
        audio.playKegBoom((ev.delay || 0) + kegIdx * 0.02);
        kegIdx += 1;
      } else if ((ev.type === 'bump_wall' || ev.type === 'collide' || ev.type === 'push') && !bumped) {
        audio.playKnockback(ev.delay || 0);
        bumped = true;
      } else if (ev.type === 'thunder' && thunderCount < 3) {
        audio.playLightning(ev.delay || 0);
        thunderCount += 1;
      } else if (ev.type === 'player_hurt') {
        hurt = true;
      } else if (ev.type === 'shield_block') {
        shielded = true;
      }
    }
    if (summary.waveCleared) {
      audio.playFinisher();
    } else if (summary.bonusTurn) {
      audio.playBonusTurn();
    }
    if (shielded) audio.playClang();
    if (hurt) audio.playHurt();
  };

  const commitMove = (cell) => {
    if (!cell || run.state !== 'playing') return;
    if (!run.canMoveTo(cell.x, cell.y, run.iaiArmed)) return;
    audio.unlock();
    const res = run.executeMove(cell.x, cell.y, run.iaiArmed);
    if (!res) return;
    pendingDangerCell = null;
    hoverCell = null;
    preview = null;
    run.drainEvents();
    renderer.queueTurnEvents(res.events, res);
    playTurnAudio(res.events, res);
    refreshValid();
    syncHud();
    if (run.state === 'draft') {
      clearTimers();
      draftTimer = setTimeout(() => {
        draftTimer = null;
        if (active && run.state === 'draft') showDraft();
      }, res.kills >= 3 ? 460 : 320);
    } else if (run.state === 'gameover') {
      clearTimers();
      draftTimer = setTimeout(() => {
        draftTimer = null;
        if (active && run.state === 'gameover') showGameOver();
      }, 420);
    }
  };

  const chooseRelic = (id) => {
    audio.unlock();
    if (!run.chooseRelic(id)) return;
    closeModals();
    audio.playSealStamp();
    if (run.wave % 5 === 0) audio.playWaveGong();
    else audio.playHyoshigi();
    renderer.clearFx();
    hoverCell = null;
    preview = null;
    pendingDangerCell = null;
    refreshValid();
    syncHud();
  };

  const updateHoverFromPoint = (clientX, clientY, playTick = false) => {
    if (!active || run.state !== 'playing') return;
    const cell = renderer.pointToCell(clientX, clientY);
    if (cell && run.canMoveTo(cell.x, cell.y, run.iaiArmed)) {
      if (!hoverCell || hoverCell.x !== cell.x || hoverCell.y !== cell.y) {
        hoverCell = cell;
        preview = run.previewMove(cell.x, cell.y, run.iaiArmed);
        if (playTick) audio.playLanternHover();
        syncHud();
      }
    } else if (hoverCell !== null) {
      hoverCell = null;
      preview = null;
      syncHud();
    }
  };

  const onPointerMove = (e) => {
    if (!active || run.state !== 'playing') return;
    if (e.pointerType === 'touch' && pointerDownId === e.pointerId) {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 10) {
        pointerDragged = true;
      }
      updateHoverFromPoint(e.clientX, e.clientY, true);
    } else if (e.pointerType !== 'touch') {
      updateHoverFromPoint(e.clientX, e.clientY, false);
    }
  };

  const onPointerDown = (e) => {
    if (!active || run.state !== 'playing' || e.button > 0) return;
    audio.unlock();
    pointerDownId = e.pointerId;
    pointerDragged = false;
    downPos = { x: e.clientX, y: e.clientY };
    if (e.pointerType === 'touch') {
      canvas.setPointerCapture?.(e.pointerId);
      updateHoverFromPoint(e.clientX, e.clientY, true);
    }
  };

  const onPointerUp = (e) => {
    if (!active || run.state !== 'playing') return;
    if (pointerDownId !== null && pointerDownId !== e.pointerId) return;
    const wasDragged = pointerDragged;
    pointerDownId = null;
    pointerDragged = false;
    const cell = renderer.pointToCell(e.clientX, e.clientY);
    if (!cell || !run.canMoveTo(cell.x, cell.y, run.iaiArmed)) {
      pendingDangerCell = null;
      hoverCell = null;
      preview = null;
      syncHud();
      return;
    }
    const pv = run.previewMove(cell.x, cell.y, run.iaiArmed);
    // On touch tap (without dragging) into a dangerous tile, require a second tap to prevent slips.
    if (
      e.pointerType === 'touch' &&
      !wasDragged &&
      pv?.danger &&
      (!pendingDangerCell || pendingDangerCell.x !== cell.x || pendingDangerCell.y !== cell.y)
    ) {
      pendingDangerCell = cell;
      hoverCell = cell;
      preview = pv;
      syncHud();
      return;
    }
    commitMove(cell);
  };

  const onPointerLeave = () => {
    if (pointerDownId !== null) return;
    if (hoverCell) {
      hoverCell = null;
      preview = null;
      syncHud();
    }
  };

  const onToggleIai = () => {
    if (!active || run.state !== 'playing') return;
    audio.unlock();
    if (run.toggleIai()) {
      audio.playPerfectIaiGlint();
    } else {
      audio.playLanternHover();
    }
    pendingDangerCell = null;
    refreshValid();
    syncHud();
  };

  const onUndo = () => {
    if (!active || run.state !== 'playing') return;
    audio.unlock();
    if (!run.undo()) return;
    audio.playLanternUndo();
    renderer.clearFx();
    hoverCell = null;
    preview = null;
    pendingDangerCell = null;
    refreshValid();
    syncHud();
  };

  const onRestart = () => start(run.mode);
  const onSwitchDaily = () => start(run.mode === 'daily' ? 'endless' : 'daily');
  const onExitClick = () => {
    stop();
    onExit?.();
  };

  const paint = () => {
    if (!active) return;
    renderer.render(run, { validMoves, hoverCell, preview });
  };

  const loop = (now) => {
    rafId = null;
    if (!active) return;
    const dt = lastTs ? Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001)) : 0.016;
    lastTs = now;
    renderer.step(dt);
    paint();
    rafId = requestAnimationFrame(loop);
  };

  const startLoop = () => {
    if (rafId !== null) return;
    lastTs = performance.now();
    rafId = requestAnimationFrame(loop);
  };

  const stopLoop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const onResize = () => {
    if (!active) return;
    renderer.resize();
    paint();
  };

  const start = (mode = 'endless') => {
    clearTimers();
    closeModals();
    records = loadPozhenRecords();
    recordSavedForRun = false;
    active = true;
    root.hidden = false;
    hoverCell = null;
    preview = null;
    pendingDangerCell = null;
    run.start({ mode: mode === 'daily' ? 'daily' : 'endless', dailyKey: getDailyDateKey() });
    run.drainEvents();
    renderer.clearFx();
    renderer.resize();
    refreshValid();
    syncHud();
    audio.playHyoshigi();
    startLoop();
  };

  const stop = () => {
    clearTimers();
    closeModals();
    active = false;
    root.hidden = true;
    stopLoop();
  };

  const setTheme = (themeId) => {
    renderer.setTheme(themeId);
    if (active) paint();
  };

  const handleKey = (key) => {
    if (!active) return false;
    if (run.state === 'draft') {
      if (key === '1' || key === '2' || key === '3') {
        const def = run.draftChoices[Number(key) - 1];
        if (def) chooseRelic(def.id);
        return true;
      }
      return false;
    }
    if (run.state === 'gameover') {
      if (key === 'r') {
        start(run.mode);
        return true;
      }
      if (key === 'escape') {
        onExitClick();
        return true;
      }
      return false;
    }
    if (key === 'q' || key === ' ') {
      onToggleIai();
      return true;
    }
    if (key === 'z') {
      onUndo();
      return true;
    }
    if (key === 'r') {
      onRestart();
      return true;
    }
    if (key === 'escape') {
      if (run.iaiArmed) {
        onToggleIai();
      } else {
        onExitClick();
      }
      return true;
    }
    return false;
  };

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerLeave);
  canvas.addEventListener('pointerleave', onPointerLeave);
  els.iaiBtn?.addEventListener('click', onToggleIai);
  els.undoBtn?.addEventListener('click', onUndo);
  els.restartBtn?.addEventListener('click', onRestart);
  els.overRetry?.addEventListener('click', onRestart);
  els.overDaily?.addEventListener('click', onSwitchDaily);
  els.overTitle?.addEventListener('click', onExitClick);
  window.addEventListener('resize', onResize);

  const api = {
    get active() { return active; },
    run,
    renderer,
    start,
    stop,
    setTheme,
    paint,
    handleKey,
    chooseRelic,
    commitMove,
    getRecords: () => loadPozhenRecords(),
    destroy() {
      stop();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerLeave);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      els.iaiBtn?.removeEventListener('click', onToggleIai);
      els.undoBtn?.removeEventListener('click', onUndo);
      els.restartBtn?.removeEventListener('click', onRestart);
      els.overRetry?.removeEventListener('click', onRestart);
      els.overDaily?.removeEventListener('click', onSwitchDaily);
      els.overTitle?.removeEventListener('click', onExitClick);
      window.removeEventListener('resize', onResize);
    },
  };
  return api;
}
