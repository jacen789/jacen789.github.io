/**
 * 《棱镜疾行 · PRISM RUNNER》浏览器控制器与存储（Node 安全）
 */

import { readJson, recordDailyStamp, writeJson, gameStorage } from '../../../shared/game-storage.js';
import { createCanvasGame, bindMuteToggle } from '../../../shared/game-shell.js';
import { Synth, pentatonicFreq } from '../../../shared/synth.js';
import { celebrate } from '../../../shared/celebrate.js';
import {
  el, bindIds, createOverlayController, createToast, shareContent, isImeEvent, watchReducedMotion,
} from '../../../shared/app-kit.js';
import { SECTORS, PrismRunnerGame } from './engine.js';
import { PrismRunnerRenderer } from './render.js';

export const STORAGE_KEY = 'prism_runner_v1';

export function createDefaultRecords() {
  return {
    bestScore: 0,
    bestDistance: 0,
    bestCombo: 1,
    shatteredTotal: 0,
    clearedSectors: [],
    muted: false,
  };
}

export function loadRecords(storage = gameStorage()) {
  const raw = readJson(STORAGE_KEY, null, { storage });
  if (!raw || typeof raw !== 'object') return createDefaultRecords();
  return {
    bestScore: Number.isFinite(raw.bestScore) ? raw.bestScore : 0,
    bestDistance: Number.isFinite(raw.bestDistance) ? raw.bestDistance : 0,
    bestCombo: Number.isFinite(raw.bestCombo) ? raw.bestCombo : 1,
    shatteredTotal: Number.isFinite(raw.shatteredTotal) ? raw.shatteredTotal : 0,
    clearedSectors: Array.isArray(raw.clearedSectors) ? [...new Set(raw.clearedSectors)] : [],
    muted: Boolean(raw.muted),
  };
}

export function saveRecords(rec, storage = gameStorage()) {
  return writeJson(STORAGE_KEY, rec, { storage });
}

export function recordRun(rec, res) {
  const next = {
    ...rec,
    clearedSectors: [...rec.clearedSectors],
  };
  if (res.score > next.bestScore) next.bestScore = res.score;
  if (res.meters > next.bestDistance) next.bestDistance = res.meters;
  if (res.maxCombo > next.bestCombo) next.bestCombo = res.maxCombo;
  next.shatteredTotal += res.shattered || 0;
  if (res.won && res.sectorId && res.sectorId !== 'daily' && res.sectorId !== 'endless') {
    if (!next.clearedSectors.includes(res.sectorId)) next.clearedSectors.push(res.sectorId);
  }
  return next;
}

function boot() {
  const canvas = document.getElementById('pr-canvas');
  if (!canvas) return;

  const ui = bindIds('pr-', `
    stage sectorLabel dist score combo sectorsBtn pauseBtn muteBtn hint
    flipBtn dashBtn titleOverlay careerStrip sectorGrid dailyBtn startBtn
    overOverlay overEyebrow overTitle overScore overStats overMenu overShare overRetry toast
  `);

  let records = loadRecords();
  const synth = new Synth({ gain: 0.36 });
  if (records.muted && !synth.isMuted()) synth.setMuted(true);
  const syncMute = bindMuteToggle(ui.muteBtn, synth);
  ui.muteBtn.addEventListener('click', () => {
    records = { ...records, muted: synth.isMuted() };
    saveRecords(records);
  });

  const showToast = createToast(ui.toast);
  const overlays = createOverlayController({ title: ui.titleOverlay, over: ui.overOverlay });

  const dailyParam = new URLSearchParams(location.search).get('mode') === 'daily';
  let selectedSector = 'titanium';
  let dailyMode = dailyParam;
  let hinted = false;
  let lastResult = null;
  let lastHudDist = '';
  let lastHudScore = '';
  let lastHudCombo = '';
  let lastDashDisabled = null;
  const game = new PrismRunnerGame(selectedSector, { daily: dailyMode });
  game.phase = 'paused';
  const renderer = new PrismRunnerRenderer(canvas);
  watchReducedMotion((reduced) => renderer.setReducedMotion(reduced));

  function syncHud() {
    const distText = `${game.getMeters()}${game.sector.targetMeters ? ` / ${game.sector.targetMeters}` : ''} m`;
    const scoreText = Math.round(game.score).toLocaleString();
    const comboText = game.overdriveTimer > 0 ? `×${game.combo} ⚡×2` : `×${game.combo}`;
    const dashDisabled = game.dashCd > 0;
    if (distText !== lastHudDist) { lastHudDist = distText; ui.dist.textContent = distText; }
    if (scoreText !== lastHudScore) { lastHudScore = scoreText; ui.score.textContent = scoreText; }
    if (comboText !== lastHudCombo) { lastHudCombo = comboText; ui.combo.textContent = comboText; }
    if (dashDisabled !== lastDashDisabled) { lastDashDisabled = dashDisabled; ui.dashBtn.disabled = dashDisabled; }
  }

  function renderSectorGrid() {
    ui.careerStrip.textContent = `最佳 ${records.bestScore.toLocaleString()} 分 · 最远 ${records.bestDistance} m · 碎裂 ${records.shatteredTotal}`;
    ui.sectorGrid.replaceChildren(
      ...SECTORS.map((s) => el('button', {
        type: 'button',
        class: `pr-sector-btn${!dailyMode && selectedSector === s.id ? ' is-active' : ''}`,
        onClick: () => {
          dailyMode = false;
          selectedSector = s.id;
          renderSectorGrid();
        },
      },
        el('small', { text: `${s.code} · ${s.targetMeters ? `${s.targetMeters} m` : '无限超频'}${records.clearedSectors.includes(s.id) ? ' · ✓ 已通关' : ''}` }),
        el('strong', { text: s.name }),
        el('small', { text: s.desc }),
      )),
    );
  }

  function startRun() {
    synth.unlock();
    overlays.closeAll();
    game.start(selectedSector, { daily: dailyMode });
    renderer.juice.clear();
    ui.pauseBtn.setAttribute('aria-pressed', 'false');
    ui.pauseBtn.textContent = '暂停';
    ui.sectorLabel.textContent = `${game.sector.code} ${game.sector.name}`;
    syncHud();
    shell.syncAwake();
  }

  function finishRun() {
    const res = game.getResult();
    lastResult = res;
    records = recordRun(records, res);
    saveRecords(records);
    if (res.dailyKey) recordDailyStamp('prism-runner', { dateKey: res.dailyKey, score: res.score, label: `${res.meters}m · ${res.score} 分` });
    if (res.won) celebrate('victory');
    ui.overEyebrow.textContent = res.won ? 'SECTOR CLEARED · 破风完赛' : 'SHATTERED · 冲刺终止';
    ui.overTitle.textContent = res.won ? `${res.sectorName} 完赛!` : `抵达 ${res.meters} m`;
    ui.overScore.textContent = `${res.score.toLocaleString()} 分`;
    ui.overStats.replaceChildren(
      el('div', { class: 'ui-pill' }, el('span', { text: '推进距离' }), el('strong', { text: `${res.meters}${res.targetMeters ? ` / ${res.targetMeters}` : ''} m` })),
      el('div', { class: 'ui-pill' }, el('span', { text: '最高连击' }), el('strong', { text: `×${res.maxCombo}` })),
      el('div', { class: 'ui-pill' }, el('span', { text: '击碎棱镜' }), el('strong', { text: String(res.shattered) })),
      el('div', { class: 'ui-pill' }, el('span', { text: '擦弹闪避' }), el('strong', { text: String(res.grazes) })),
    );
    overlays.open('over');
    shell.syncAwake();
  }

  function playFlipCue(gravDir) {
    synth.tone({ freq: gravDir < 0 ? 420 : 280, endFreq: gravDir < 0 ? 640 : 190, dur: 0.08, gain: 0.16, type: 'triangle' });
  }

  function doFlip() {
    synth.unlock();
    if (game.phase !== 'running') return;
    if (!hinted) { hinted = true; ui.hint.classList.add('is-faded'); }
    if (game.requestFlip()) {
      playFlipCue(game.gravDir);
      renderer.triggerEvents([{ type: 'flip', y: game.py }], game.corridorH);
    }
  }

  function doDash() {
    synth.unlock();
    if (game.phase !== 'running') return;
    if (!hinted) { hinted = true; ui.hint.classList.add('is-faded'); }
    if (game.requestDash()) {
      synth.noise({ dur: 0.12, gain: 0.2, filterFreq: 2400, q: 1.8 });
      synth.tone({ freq: 580, endFreq: 960, dur: 0.14, gain: 0.2, type: 'sawtooth' });
    }
  }

  function playEvents(events) {
    for (const ev of events) {
      if (ev.type === 'flip') playFlipCue(ev.gravDir);
      else if (ev.type === 'orb') synth.tone({ freq: pentatonicFreq(game.combo), dur: 0.09, gain: 0.15, type: 'sine' });
      else if (ev.type === 'shatter') {
        synth.noise({ dur: 0.14, gain: 0.24, filterFreq: 3200, q: 1.2 });
        synth.arp([pentatonicFreq(ev.combo), pentatonicFreq(ev.combo + 2), pentatonicFreq(ev.combo + 4)], { step: 0.036, dur: 0.14, gain: 0.22 });
      } else if (ev.type === 'overdrive') {
        synth.arp([pentatonicFreq(2), pentatonicFreq(4), pentatonicFreq(6), pentatonicFreq(8), pentatonicFreq(10)], { step: 0.034, dur: 0.18, gain: 0.24, type: 'triangle' });
      } else if (ev.type === 'graze') {
        synth.tone({ freq: pentatonicFreq(ev.combo + 3), dur: 0.07, gain: 0.16, type: 'triangle' });
      } else if (ev.type === 'crash') {
        synth.noise({ dur: 0.28, gain: 0.32, filterFreq: 600, q: 0.9 });
        synth.tone({ freq: 150, endFreq: 55, dur: 0.3, gain: 0.28, type: 'sawtooth' });
      } else if (ev.type === 'won') {
        synth.arp([pentatonicFreq(0), pentatonicFreq(2), pentatonicFreq(4), pentatonicFreq(5), pentatonicFreq(7)], { step: 0.055, dur: 0.22, gain: 0.24 });
      }
    }
  }

  let touchPointerId = null;
  let touchStartX = 0;
  let touchDashed = false;
  const resetTouch = () => { touchPointerId = null; touchStartX = 0; touchDashed = false; };
  canvas.addEventListener('pointerdown', (e) => {
    if (overlays.isOpen() || game.phase !== 'running') return;
    const rect = canvas.getBoundingClientRect();
    if (e.clientX - rect.left > rect.width * 0.65) {
      doDash();
    } else {
      touchPointerId = e.pointerId;
      touchStartX = e.clientX;
      touchDashed = false;
      doFlip();
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== touchPointerId || touchDashed || game.phase !== 'running') return;
    if (e.clientX - touchStartX > 54) {
      touchDashed = true;
      doDash();
    }
  });
  canvas.addEventListener('pointerup', (e) => { if (e.pointerId === touchPointerId) resetTouch(); });
  canvas.addEventListener('pointercancel', (e) => { if (e.pointerId === touchPointerId) resetTouch(); });

  function setPaused(paused) {
    if (overlays.isOpen()) return;
    game.phase = paused ? 'paused' : 'running';
    ui.pauseBtn.setAttribute('aria-pressed', String(paused));
    ui.pauseBtn.textContent = paused ? '继续' : '暂停';
    shell.syncAwake();
  }

  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'm') {
      synth.toggleMute();
      syncMute();
      records = { ...records, muted: synth.isMuted() };
      saveRecords(records);
      return;
    }
    if (overlays.active === 'over' && (k === ' ' || k === 'enter' || k === 'r')) {
      e.preventDefault();
      startRun();
      return;
    }
    if (overlays.active === 'title' && (k === ' ' || k === 'enter')) {
      e.preventDefault();
      startRun();
      return;
    }
    if (overlays.isOpen()) return;
    if (k === ' ' || k === 'w' || k === 's' || k === 'arrowup' || k === 'arrowdown') {
      e.preventDefault();
      doFlip();
    } else if (k === 'shift' || k === 'd' || k === 'k' || k === 'arrowright') {
      e.preventDefault();
      doDash();
    } else if (k === 'p' || k === 'escape') {
      if (game.phase === 'running') setPaused(true);
      else if (game.phase === 'paused') setPaused(false);
    }
  });

  ui.flipBtn.addEventListener('click', doFlip);
  ui.dashBtn.addEventListener('click', doDash);
  ui.startBtn.addEventListener('click', startRun);
  ui.dailyBtn.addEventListener('click', () => { dailyMode = true; startRun(); });
  ui.sectorsBtn.addEventListener('click', () => {
    game.phase = 'paused';
    ui.pauseBtn.setAttribute('aria-pressed', 'false');
    ui.pauseBtn.textContent = '暂停';
    renderSectorGrid();
    overlays.open('title');
    shell.syncAwake();
  });
  ui.pauseBtn.addEventListener('click', () => {
    if (overlays.isOpen()) return;
    setPaused(game.phase === 'running');
  });
  ui.overMenu.addEventListener('click', () => { renderSectorGrid(); overlays.open('title'); });
  ui.overRetry.addEventListener('click', startRun);
  ui.overShare.addEventListener('click', async () => {
    if (!lastResult) return;
    const text = `《棱镜疾行 · PRISM RUNNER》${lastResult.sectorName}\n${lastResult.won ? '🏆 完赛' : '⚡ 疾行'} · ${lastResult.meters}m · ${lastResult.score.toLocaleString()} 分 · 最高 ×${lastResult.maxCombo} · 碎裂 ${lastResult.shattered} 面棱镜`;
    const st = await shareContent({ title: '棱镜疾行成绩', text, url: location.href });
    if (st === 'copied') showToast('成绩已复制到剪贴板');
    else if (st === 'shared') showToast('已调起系统分享');
  });

  renderSectorGrid();
  overlays.open('title');

  const shell = createCanvasGame({
    canvas,
    isActive: () => game.phase === 'running',
    onInputReset: resetTouch,
    onVisibilityPause: () => {
      if (game.phase === 'running') setPaused(true);
    },
    onResize: ({ width, height, dpr }) => renderer.resize(width, height, dpr),
    onFrame: (dt) => {
      const simDt = renderer.step(dt);
      if (game.phase === 'running' && simDt > 0) {
        const events = game.step(simDt);
        if (events.length) {
          renderer.triggerEvents(events, game.corridorH);
          playEvents(events);
        }
        if (game.phase === 'won' || game.phase === 'crashed') finishRun();
      }
      syncHud();
      renderer.render(game, records.bestDistance, game.phase === 'paused' && !overlays.isOpen());
    },
  });
}

if (typeof document !== 'undefined') boot();
