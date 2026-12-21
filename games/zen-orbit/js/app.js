/**
 * ZEN ORBIT · Minimalist Gravity Slingshot Controller (~135 lines).
 */

import { createOverlayController, el, shareContent } from '../../../shared/app-kit.js';
import { celebrate } from '../../../shared/celebrate.js';
import { bindMuteToggle, createCanvasGame } from '../../../shared/game-shell.js';
import { readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';
import { JuiceBox } from '../../../shared/juice.js';
import { Synth, pentatonicFreq } from '../../../shared/synth.js';
import {
  STAGES, STORAGE_KEY, applyClearToRecords, createDailyStage, createDefaultRecords,
  createOrbitState, launchProbe, predictTrajectory, stepOrbit,
} from './engine.js';
import { OrbitRenderer } from './render.js';

function boot() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('orbit-canvas');
  const hint = $('zen-hint');
  const overlays = createOverlayController({ stages: $('stage-overlay'), win: $('win-overlay') });

  const audio = new Synth({ gain: 0.34 });
  const juice = new JuiceBox({ maxParticles: 90 });
  const renderer = new OrbitRenderer(canvas, juice);

  let records = { ...createDefaultRecords(), ...(readJson(STORAGE_KEY) || {}) };
  let stageId = new URLSearchParams(window.location.search).get('mode') === 'daily' ? 'daily' : 1;
  let state = createOrbitState(stageId);
  let dragStart = null;
  let dragVec = null;
  let aimPreview = [];
  let crashTimer = 0;
  let elapsed = 0;

  const clearDrag = () => { dragStart = null; dragVec = null; aimPreview = []; };

  function syncHud() {
    $('hud-stage-name').textContent = state.stage.name;
    $('hud-stage').textContent = state.stage.id === 'daily' ? '每日' : `${state.stage.id} / ${STAGES.length}`;
    $('hud-shots').textContent = String(state.shots);
  }

  function loadStage(id) {
    clearTimeout(crashTimer);
    stageId = id;
    state = createOrbitState(id);
    clearDrag();
    juice.clear();
    overlays.closeAll();
    hint.classList.remove('is-hidden');
    syncHud();
    shell.syncAwake();
  }

  function openStages() {
    clearDrag();
    $('career-strip').textContent = `已通关 ${records.clearedStages.length} / ${STAGES.length} · 一杆入港 ${records.oneShotClears} 次`;
    const list = [...STAGES, createDailyStage()];
    $('stage-grid').replaceChildren(...list.map((s) => {
      const cleared = s.id === 'daily' ? Boolean(records.dailyBest) : records.clearedStages.includes(s.id);
      return el('button', {
        type: 'button',
        class: `stage-btn${cleared ? ' is-cleared' : ''}${s.id === stageId ? ' is-current' : ''}`,
        onClick: () => loadStage(s.id),
      },
      el('strong', { text: s.id === 'daily' ? '★ 每日' : `${String(s.id).padStart(2, '0')} ${s.name}` }),
      el('span', { text: cleared ? '已入港' : `${s.stars.length} 星核` }));
    }));
    overlays.open('stages');
  }

  function resetAim() {
    clearTimeout(crashTimer);
    state.phase = 'aim';
    state.probe = { x: state.stage.start[0], y: state.stage.start[1], vx: 0, vy: 0 };
    state.trail = [];
    state.stars.forEach((s) => { s.collected = false; });
    clearDrag();
    shell.syncAwake();
  }

  // Single-gesture drag-anywhere slingshot input
  canvas.addEventListener('pointerdown', (e) => {
    if (overlays.isOpen()) return;
    audio.unlock();
    if (state.phase === 'flying' || state.phase === 'crashed') resetAim();
    dragStart = renderer.clientToWorld(e.clientX, e.clientY);
    canvas.setPointerCapture?.(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragStart || state.phase !== 'aim') return;
    const cur = renderer.clientToWorld(e.clientX, e.clientY);
    const dx = dragStart.x - cur.x;
    const dy = dragStart.y - cur.y;
    dragVec = { dx: dx * 0.55, dy: dy * 0.55 };
    const vx = dx * 2.1;
    const vy = dy * 2.1;
    aimPreview = predictTrajectory(state.stage, vx, vy, 96);
    const pct = Math.min(100, Math.round((Math.hypot(vx, vy) / 460) * 100));
    const deg = Math.round((Math.atan2(-vy, vx) * 180) / Math.PI);
    const tel = $('hud-aim');
    if (tel) tel.textContent = `${deg >= 0 ? '+' : ''}${deg}° · ${pct}%`;
  });

  const releaseShot = (e) => {
    if (!dragStart) return;
    const cur = renderer.clientToWorld(e.clientX, e.clientY);
    const vx = (dragStart.x - cur.x) * 2.1;
    const vy = (dragStart.y - cur.y) * 2.1;
    clearDrag();
    if (launchProbe(state, vx, vy)) {
      hint.classList.add('is-hidden');
      audio.tone({ type: 'triangle', freq: 330, endFreq: 520, dur: 0.14, vol: 0.2 });
      syncHud();
      shell.syncAwake();
    }
  };
  canvas.addEventListener('pointerup', releaseShot);
  canvas.addEventListener('pointercancel', clearDrag);

  const nextStage = () => loadStage(stageId === 'daily' ? 1 : (Number(stageId) % STAGES.length) + 1);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && overlays.isOpen('stages')) { overlays.close('stages'); return; }
    if ((e.code === 'Enter' || e.code === 'Space') && overlays.isOpen('win')) { e.preventDefault(); nextStage(); return; }
    if (e.code === 'KeyR' && !overlays.isOpen()) loadStage(stageId);
  });
  $('btn-reset').addEventListener('click', () => loadStage(stageId));
  $('btn-stages').addEventListener('click', openStages);
  $('btn-close-stages').addEventListener('click', () => overlays.close('stages'));
  $('btn-replay').addEventListener('click', () => loadStage(stageId));
  $('btn-share-score')?.addEventListener('click', async () => {
    const btn = $('btn-share-score');
    const url = state.stage.id === 'daily' ? new URL('./?mode=daily', window.location.href).href : window.location.href;
    const text = `《引力弦》${state.stage.name} · ${state.shots === 1 ? '一杆入港' : `${state.shots} 次入港`} (${$('win-score').textContent})`;
    const res = await shareContent({ title: '引力弦 · ZEN ORBIT', text, url });
    if (res === 'copied' || res === 'shared') {
      btn.textContent = res === 'shared' ? '已分享' : '已复制';
      setTimeout(() => { btn.textContent = '分享战绩'; }, 1800);
    }
  });
  $('btn-next').addEventListener('click', nextStage);
  bindMuteToggle($('btn-mute'), audio);

  const shell = createCanvasGame({
    canvas,
    onResize: ({ width, height, dpr }) => renderer.resize(width, height, dpr),
    isActive: () => state.phase === 'flying',
    onInputReset: clearDrag,
    onFrame: (rawDt) => {
      elapsed += rawDt;
      const dt = juice.step(rawDt);
      if (state.phase === 'flying') {
        stepOrbit(state, dt);
        for (const ev of state.events) {
          if (ev.type === 'warp') {
            audio.tone({ type: 'sine', freq: 520, endFreq: 1080, dur: 0.16, vol: 0.24 });
            juice.ring(ev.fromX, ev.fromY, { color: '#2dd4bf', maxRadius: 48, life: 0.34 });
            juice.ring(ev.toX, ev.toY, { color: '#fbbf24', maxRadius: 54, life: 0.38 });
            juice.burst(ev.toX, ev.toY, { count: 14, color: '#5eead4', speed: 150, life: 0.38 });
          } else if (ev.type === 'star') {
            audio.tone({ type: 'sine', freq: pentatonicFreq(ev.count + 2, 329.63), dur: 0.24, vol: 0.26 });
            juice.burst(ev.x, ev.y, { count: 16, color: '#fef08a', speed: 150, life: 0.42 });
            juice.ring(ev.x, ev.y, { color: '#5cc8ff', maxRadius: 46, life: 0.32 });
          } else if (ev.type === 'crash' || ev.type === 'lost') {
            audio.tone({ type: 'sawtooth', freq: 150, endFreq: 68, dur: 0.16, vol: 0.18, filter: 480 });
            juice.shake(0.24, 6);
            juice.burst(ev.x, ev.y, { count: 14, color: '#fb7185', speed: 140, life: 0.35 });
            clearTimeout(crashTimer);
            crashTimer = setTimeout(() => { if (state.phase === 'crashed') resetAim(); }, 480);
          } else if (ev.type === 'win') {
            records = applyClearToRecords(records, state.stage, ev.score, ev.oneShot);
            writeJson(STORAGE_KEY, records);
            if (state.stage.dailyDate) recordDailyStamp('zen-orbit', { dateKey: state.stage.dailyDate, score: ev.score, label: ev.oneShot ? '一杆入港' : `${state.shots} 杆` });
            audio.arp([392, 493.88, 587.33, 783.99], { spacing: 0.075, dur: 0.3, vol: 0.24, type: 'triangle' });
            juice.burst(ev.x, ev.y, { count: 24, color: '#fef08a', speed: 185, life: 0.55 });
            if (ev.oneShot || state.stage.id === STAGES.length) celebrate(ev.oneShot ? 'win' : 'epic');
            $('win-sub').textContent = ev.oneShot ? 'ONE-SHOT PERFECTION · 一杆入港' : `${state.shots} 次发射入港`;
            $('win-title').textContent = `${state.stage.name} · 通关`;
            $('win-score').textContent = `+${ev.score.toLocaleString()}`;
            overlays.open('win');
            shell.syncAwake();
          }
        }
      }
      renderer.render(state, aimPreview, dragVec, elapsed);
    },
  });

  syncHud();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
