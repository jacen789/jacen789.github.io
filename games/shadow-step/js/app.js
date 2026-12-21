/**
 * 《暗影潜行 · SHADOW STEP》浏览器入口与交互控制器（Node 安全）
 */

import { readJson, recordDailyStamp, writeJson, gameStorage } from '../../../shared/game-storage.js';
import { createCanvasGame, bindMuteToggle } from '../../../shared/game-shell.js';
import { Synth, pentatonicFreq } from '../../../shared/synth.js';
import { celebrate } from '../../../shared/celebrate.js';
import {
  el, bindIds, createOverlayController, createToast, shareContent, isImeEvent, watchReducedMotion,
} from '../../../shared/app-kit.js';
import { VAULTS, ShadowStepGame, generateDailyVault, DIR_VECS, forecastTileSafety, computeTacticalHint } from './engine.js';
import { ShadowStepRenderer } from './render.js';

export const STORAGE_KEY = 'shadow_step_v1';

export function createDefaultRecords() {
  return {
    bestScore: 0,
    clearedVaults: [],
    ghostVaults: [],
    vaultStars: {},
    dailyDates: [],
    muted: false,
  };
}

export function loadRecords(storage = gameStorage()) {
  const raw = readJson(STORAGE_KEY, null, { storage });
  if (!raw || typeof raw !== 'object') return createDefaultRecords();
  return {
    bestScore: Number.isFinite(raw.bestScore) ? raw.bestScore : 0,
    clearedVaults: Array.isArray(raw.clearedVaults) ? [...new Set(raw.clearedVaults)] : [],
    ghostVaults: Array.isArray(raw.ghostVaults) ? [...new Set(raw.ghostVaults)] : [],
    vaultStars: raw.vaultStars && typeof raw.vaultStars === 'object' ? { ...raw.vaultStars } : {},
    dailyDates: Array.isArray(raw.dailyDates) ? [...new Set(raw.dailyDates)] : [],
    muted: Boolean(raw.muted),
  };
}

export function saveRecords(rec, storage = gameStorage()) {
  return writeJson(STORAGE_KEY, rec, { storage });
}

export function recordClear(rec, result) {
  const next = {
    ...rec,
    clearedVaults: [...rec.clearedVaults],
    ghostVaults: [...rec.ghostVaults],
    vaultStars: { ...rec.vaultStars },
    dailyDates: [...rec.dailyDates],
  };
  if (result.score > next.bestScore) next.bestScore = result.score;
  if (result.dailyKey) {
    if (!next.dailyDates.includes(result.dailyKey)) next.dailyDates.push(result.dailyKey);
  } else if (result.vaultId > 0) {
    if (!next.clearedVaults.includes(result.vaultId)) next.clearedVaults.push(result.vaultId);
    if (result.ghost && !next.ghostVaults.includes(result.vaultId)) next.ghostVaults.push(result.vaultId);
    const prev = next.vaultStars[result.vaultId] || 0;
    if (result.stars > prev) next.vaultStars[result.vaultId] = result.stars;
  }
  return next;
}

export function playEventsAudio(synth, events) {
  for (const ev of events) {
    if (ev.type === 'step') synth.tone({ freq: 180, endFreq: 120, dur: 0.05, gain: 0.14, type: 'triangle' });
    else if (ev.type === 'wait') synth.tone({ freq: 240, dur: 0.04, gain: 0.08, type: 'sine' });
    else if (ev.type === 'dash') {
      synth.noise({ dur: 0.11, gain: 0.16, filterFreq: 1800, q: 2.2 });
      synth.tone({ freq: 520, endFreq: 260, dur: 0.12, gain: 0.18, type: 'sine' });
    } else if (ev.type === 'decoy') {
      synth.arp([1320, 1760], { step: 0.045, dur: 0.12, gain: 0.2, type: 'sine' });
    } else if (ev.type === 'core') {
      synth.arp([pentatonicFreq(3), pentatonicFreq(5), pentatonicFreq(7)], { step: 0.055, dur: 0.16, gain: 0.22 });
    } else if (ev.type === 'terminal') {
      synth.arp([440, 660, 880], { step: 0.045, dur: 0.12, gain: 0.2, type: 'triangle' });
    } else if (ev.type === 'won') {
      synth.arp([pentatonicFreq(0), pentatonicFreq(2), pentatonicFreq(4), pentatonicFreq(5)], { step: 0.065, dur: 0.22, gain: 0.25 });
    } else if (ev.type === 'caught') {
      synth.tone({ freq: 165, endFreq: 85, dur: 0.28, gain: 0.3, type: 'sawtooth' });
    }
  }
}

function boot() {
  const canvas = document.getElementById('ss-canvas');
  if (!canvas) return;

  const ui = bindIds('ss-', `
    stage vaultName vaultNum turns cores dailyBtn vaultsBtn muteBtn hint
    dashBtn dashCount decoyBtn decoyCount waitBtn hintBtn undoBtn resetBtn
    vaultOverlay careerStrip vaultGrid openDaily closeVaults
    resultOverlay resEyebrow resTitle resScore resStats resReplay resUndo resShare resNext toast
  `);

  let records = loadRecords();
  const synth = new Synth({ gain: 0.36 });
  if (records.muted && !synth.muted) synth.setMuted(true);
  const muteCtrl = bindMuteToggle(ui.muteBtn, synth);
  ui.muteBtn.addEventListener('click', () => {
    records = { ...records, muted: synth.muted };
    saveRecords(records);
  });

  const showToast = createToast(ui.toast);
  const overlays = createOverlayController({ vaults: ui.vaultOverlay, result: ui.resultOverlay });
  const isDailyParam = new URLSearchParams(location.search).get('mode') === 'daily';

  let vaultIdx = 0;
  let dailyMode = isDailyParam;
  const game = new ShadowStepGame(dailyMode ? generateDailyVault() : VAULTS[0]);
  const renderer = new ShadowStepRenderer(canvas);
  let reducedMotion = false;
  let needsRender = true;
  let cachedSnap = game.getSnapshot();
  let cachedReachable = [];

  watchReducedMotion((enabled) => {
    reducedMotion = enabled;
    renderer.setReducedMotion(enabled);
    needsRender = true;
  });
  renderer.resetVisuals(cachedSnap);

  let mode = 'move'; // 'move' | 'dash' | 'decoy'
  let hoverTile = null;
  let hoverSafety = null;
  let hintAction = null;
  let hinted = false;
  let lastResult = null;

  function computeReachable(snap) {
    const list = [];
    for (const { dx, dy } of DIR_VECS) {
      const x1 = snap.player.x + dx;
      const y1 = snap.player.y + dy;
      if (game.canMoveTo(x1, y1, false)) list.push({ x: x1, y: y1, dash: false });
      if (mode === 'dash') {
        const x2 = snap.player.x + dx * 2;
        const y2 = snap.player.y + dy * 2;
        if (game.canMoveTo(x2, y2, true)) list.push({ x: x2, y: y2, dash: true });
      }
    }
    return list;
  }

  function invalidateCache() {
    cachedSnap = game.getSnapshot();
    cachedReachable = computeReachable(cachedSnap);
    needsRender = true;
  }

  function recomputeHoverSafety() {
    if (!hoverTile || mode === 'decoy' || game.state.phase !== 'playing') {
      hoverSafety = null;
      needsRender = true;
      return;
    }
    const p = game.state.player;
    const dist = Math.abs(hoverTile.x - p.x) + Math.abs(hoverTile.y - p.y);
    const isDash = dist === 2 && (hoverTile.x === p.x || hoverTile.y === p.y) && (mode === 'dash' || game.state.dashLeft > 0);
    hoverSafety = forecastTileSafety(game, hoverTile.x, hoverTile.y, isDash);
    needsRender = true;
  }

  function requestHint() {
    synth.unlock();
    if (game.state.phase !== 'playing') return;
    const best = computeTacticalHint(game);
    hintAction = best;
    needsRender = true;
    if (!best) {
      showToast('当前位置暂无直达路线，可先撤回一步或尝试诱饵');
      return;
    }
    synth.tone({ freq: pentatonicFreq(4), endFreq: pentatonicFreq(6), dur: 0.11, gain: 0.16, type: 'sine' });
    if (best.type === 'wait') showToast('推演建议：原地等待 1 回合观察视野');
    else if (best.dash) showToast('推演建议：暗影瞬步至青色高亮格');
    else showToast('推演建议：移动至青色高亮格');
  }

  function setMode(next) {
    if (next === 'dash' && game.state.dashLeft <= 0) {
      showToast('本关瞬步次数已用完');
      return;
    }
    if (next === 'decoy' && game.state.decoyLeft <= 0) {
      showToast('本关诱饵硬币已用完');
      return;
    }
    mode = next === 'move' ? 'move' : (mode === next ? 'move' : next);
    ui.dashBtn.setAttribute('aria-pressed', String(mode === 'dash'));
    ui.decoyBtn.setAttribute('aria-pressed', String(mode === 'decoy'));
    cachedReachable = computeReachable(cachedSnap);
    recomputeHoverSafety();
  }

  function loadCurrentVault() {
    mode = 'move';
    hintAction = null;
    overlays.closeAll();
    const spec = dailyMode ? generateDailyVault() : VAULTS[vaultIdx];
    game.loadVault(spec);
    invalidateCache();
    renderer.resetVisuals(cachedSnap);
    recomputeHoverSafety();
    syncHud();
  }

  function syncHud() {
    const snap = cachedSnap;
    ui.vaultName.textContent = snap.spec.name;
    ui.vaultNum.textContent = dailyMode ? 'DAILY' : `${vaultIdx + 1} / ${VAULTS.length}`;
    ui.turns.textContent = `${snap.turns} / ${snap.spec.par}`;
    ui.cores.textContent = `${snap.totalCores - snap.coresList.length} / ${snap.totalCores}`;
    ui.dashCount.textContent = String(snap.dashLeft);
    ui.decoyCount.textContent = String(snap.decoyLeft);
    ui.dashBtn.disabled = snap.dashLeft <= 0;
    ui.decoyBtn.disabled = snap.decoyLeft <= 0;
    ui.undoBtn.disabled = !snap.canUndo;
    ui.dashBtn.setAttribute('aria-pressed', String(mode === 'dash'));
    ui.decoyBtn.setAttribute('aria-pressed', String(mode === 'decoy'));
    ui.dailyBtn.classList.toggle('ui-chip--accent', dailyMode);
  }

  function renderVaultPicker() {
    ui.careerStrip.textContent = `已通关 ${records.clearedVaults.length} / ${VAULTS.length} · 幽灵评级 ${records.ghostVaults.length}`;
    ui.vaultGrid.replaceChildren(
      ...VAULTS.map((v, idx) => {
        const stars = records.vaultStars[v.id] || 0;
        return el('button', {
          type: 'button',
          class: `ss-vault-btn${!dailyMode && idx === vaultIdx ? ' is-active' : ''}`,
          onClick: () => {
            dailyMode = false;
            vaultIdx = idx;
            loadCurrentVault();
          },
        },
        el('small', { text: `VAULT ${String(v.id).padStart(2, '0')} · 标准 ${v.par} 步` }),
        el('strong', { text: v.name }),
        el('span', { class: 'ss-stars', text: stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆' }));
      }),
    );
  }

  function openResult(won) {
    const res = game.getResult();
    lastResult = res;
    if (won) {
      records = recordClear(records, res);
      saveRecords(records);
      if (res.dailyKey) recordDailyStamp('shadow-step', { dateKey: res.dailyKey, score: res.score, label: res.ghost ? '三星幽灵' : `${res.turns} 回合` });
      celebrate(res.stars === 3 ? 'victory' : 'win');
      ui.resEyebrow.textContent = res.ghost ? 'GHOST EXTRACTION · 无痕潜行' : 'VAULT EXTRACTED';
      ui.resTitle.textContent = `${'★'.repeat(res.stars)}${'☆'.repeat(3 - res.stars)} ${res.vaultName}`;
      ui.resScore.textContent = `+${res.score.toLocaleString()}`;
      ui.resUndo.hidden = true;
      ui.resNext.hidden = false;
      ui.resNext.textContent = dailyMode ? '进入主线金库 →' : (vaultIdx < VAULTS.length - 1 ? '下一金库 →' : '查看全部金库');
    } else {
      ui.resEyebrow.textContent = 'ALARM TRIGGERED · 暴露行踪';
      ui.resTitle.textContent = '被视野锁定';
      ui.resScore.textContent = `第 ${res.turns} 回合`;
      ui.resUndo.hidden = !cachedSnap.canUndo;
      ui.resNext.hidden = true;
    }
    ui.resStats.replaceChildren(
      el('div', { class: 'ui-pill' }, el('span', { text: '用时回合' }), el('strong', { text: `${res.turns} / ${res.par}` })),
      el('div', { class: 'ui-pill' }, el('span', { text: '幽灵状态' }), el('strong', { text: res.ghost ? '零警报' : '触发警报' })),
    );
    overlays.open('result');
  }

  function perform(action) {
    synth.unlock();
    const out = game.act(action);
    if (!out.ok) return false;
    if (!hinted) {
      hinted = true;
      ui.hint.classList.add('is-faded');
    }
    mode = 'move';
    hintAction = null;
    invalidateCache();
    renderer.triggerEvents(out.events);
    playEventsAudio(synth, out.events);
    recomputeHoverSafety();
    syncHud();
    if (game.state.phase === 'won') openResult(true);
    else if (game.state.phase === 'caught') openResult(false);
    return true;
  }

  function undoStep() {
    if (!game.undo()) return;
    hintAction = null;
    overlays.closeAll();
    invalidateCache();
    recomputeHoverSafety();
    syncHud();
  }

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const nextTile = renderer.pixelToTile(e.clientX - rect.left, e.clientY - rect.top);
    if (nextTile?.x !== hoverTile?.x || nextTile?.y !== hoverTile?.y) {
      hoverTile = nextTile;
      recomputeHoverSafety();
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (overlays.isOpen()) return;
    const rect = canvas.getBoundingClientRect();
    const cell = renderer.pixelToTile(e.clientX - rect.left, e.clientY - rect.top);
    if (!cell) return;
    hoverTile = cell;
    if (mode === 'decoy') {
      if (!perform({ type: 'decoy', x: cell.x, y: cell.y })) showToast('请选择 4 格内的空地投掷诱饵');
      return;
    }
    const p = game.state.player;
    const dist = Math.abs(cell.x - p.x) + Math.abs(cell.y - p.y);
    if (dist === 0) perform({ type: 'wait' });
    else if (dist === 1) perform({ type: 'move', x: cell.x, y: cell.y, dash: false });
    else if (dist === 2 && (cell.x === p.x || cell.y === p.y) && (mode === 'dash' || game.state.dashLeft > 0)) {
      perform({ type: 'move', x: cell.x, y: cell.y, dash: true });
    }
  });

  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'm' && !e.repeat) {
      synth.setMuted(!synth.muted);
      muteCtrl.sync();
      records = { ...records, muted: synth.muted };
      saveRecords(records);
      return;
    }
    if (k === 'escape' && !e.repeat) {
      if (overlays.isOpen()) {
        overlays.closeAll();
        needsRender = true;
      } else if (mode !== 'move') {
        setMode('move');
      }
      return;
    }
    if (overlays.isOpen()) return;
    const map = { w: [0, -1], arrowup: [0, -1], s: [0, 1], arrowdown: [0, 1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };
    if (map[k]) {
      e.preventDefault();
      const [dx, dy] = map[k];
      const dash = e.shiftKey || mode === 'dash';
      const step = dash ? 2 : 1;
      perform({ type: 'move', x: game.state.player.x + dx * step, y: game.state.player.y + dy * step, dash });
    } else if (k === ' ') {
      e.preventDefault();
      perform({ type: 'wait' });
    } else if (k === 'q') {
      setMode('decoy');
    } else if (k === 'h') {
      requestHint();
    } else if (k === 'z') {
      undoStep();
    } else if (k === 'r') {
      loadCurrentVault();
    }
  });

  ui.dashBtn.addEventListener('click', () => setMode('dash'));
  ui.decoyBtn.addEventListener('click', () => setMode('decoy'));
  ui.waitBtn.addEventListener('click', () => perform({ type: 'wait' }));
  ui.hintBtn.addEventListener('click', requestHint);
  ui.undoBtn.addEventListener('click', undoStep);
  ui.resetBtn.addEventListener('click', loadCurrentVault);
  ui.vaultsBtn.addEventListener('click', () => { renderVaultPicker(); overlays.open('vaults'); });
  ui.closeVaults.addEventListener('click', () => { overlays.closeAll(); needsRender = true; });
  ui.dailyBtn.addEventListener('click', () => { dailyMode = !dailyMode; loadCurrentVault(); });
  ui.openDaily.addEventListener('click', () => { dailyMode = true; loadCurrentVault(); });
  ui.resReplay.addEventListener('click', loadCurrentVault);
  ui.resUndo.addEventListener('click', undoStep);
  ui.resNext.addEventListener('click', () => {
    if (dailyMode) {
      dailyMode = false;
      loadCurrentVault();
    } else if (vaultIdx < VAULTS.length - 1) {
      vaultIdx += 1;
      loadCurrentVault();
    } else {
      renderVaultPicker();
      overlays.open('vaults');
    }
  });
  ui.resShare.addEventListener('click', async () => {
    if (!lastResult) return;
    const stars = '★'.repeat(lastResult.stars) + '☆'.repeat(3 - lastResult.stars);
    const text = `《暗影潜行 · SHADOW STEP》${lastResult.vaultName}\n${stars} · ${lastResult.turns}/${lastResult.par} 回合 · ${lastResult.score} 分${lastResult.ghost ? ' · 零警报幽灵' : ''}`;
    const st = await shareContent({ title: '暗影潜行 · 潜行战报', text, url: location.href });
    if (st === 'copied') showToast('战报已复制到剪贴板');
    else if (st === 'shared') showToast('已调起系统分享');
  });

  invalidateCache();
  syncHud();
  let ambientAcc = 0;
  createCanvasGame({
    canvas,
    onResize: ({ width, height, dpr }) => {
      renderer.resize(width, height, dpr);
      needsRender = true;
    },
    onFrame: (dt) => {
      const animating = renderer.isAnimating(cachedSnap);
      if (animating) {
        renderer.step(dt, cachedSnap);
        needsRender = true;
      } else if (!reducedMotion && !overlays.isOpen()) {
        // Gentle ambient pulse at ~20Hz only when live & not reduced-motion
        ambientAcc += dt;
        if (ambientAcc >= 0.05) {
          renderer.step(ambientAcc, cachedSnap);
          ambientAcc = 0;
          needsRender = true;
        }
      }
      if (!needsRender) return;
      needsRender = false;
      renderer.render(cachedSnap, {
        mode,
        hoverTile,
        hoverSafety,
        hintAction,
        reachable: cachedReachable,
        canDecoy: Boolean(hoverTile && game.canThrowDecoy(hoverTile.x, hoverTile.y)),
      });
    },
  });
}

if (typeof document !== 'undefined') boot();
