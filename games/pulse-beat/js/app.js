/**
 * PULSE BEAT · Main Game Controller.
 * Connects deterministic rhythm engine, Web Audio synth sequencer, 3D highway renderer,
 * multi-touch / keyboard input, JuiceBox, ScreenAwake, and unified game-storage records.
 */

import { registerServiceWorker, resizeCanvasDpr } from '../../../shared/app-kit.js';
import { celebrate } from '../../../shared/celebrate.js';
import { readJson, writeJson } from '../../../shared/game-storage.js';
import { JuiceBox } from '../../../shared/juice.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { PulseAudio } from './audio.js';
import {
  STORAGE_KEY,
  TRACKS,
  applyResultToRecords,
  computeAccuracy,
  createDailyTrack,
  createDefaultRecords,
  createSession,
  judgeLaneHit,
  stepSession,
  summarizeSession,
} from './engine.js';
import { PulseRenderer } from './render.js';

const KEY_TO_LANE = new Map([
  ['KeyD', 0], ['Digit1', 0], ['ArrowLeft', 0],
  ['KeyF', 1], ['Digit2', 1], ['ArrowDown', 1],
  ['KeyJ', 2], ['Digit3', 2], ['ArrowUp', 2],
  ['KeyK', 3], ['Digit4', 3], ['ArrowRight', 3],
]);

function boot() {
  const canvas = document.getElementById('pulse-canvas');
  const hudTrack = document.getElementById('hud-track');
  const hudScore = document.getElementById('hud-score');
  const hudAcc = document.getElementById('hud-acc');
  const hudCombo = document.getElementById('hud-combo');
  const songProgress = document.getElementById('song-progress');
  const btnMute = document.getElementById('btn-mute');
  const btnPause = document.getElementById('btn-pause');
  const btnLobby = document.getElementById('btn-lobby');
  const btnStart = document.getElementById('btn-start');
  const btnRetry = document.getElementById('btn-retry');
  const btnResLobby = document.getElementById('btn-res-lobby');
  const lobbyOverlay = document.getElementById('lobby-overlay');
  const resultOverlay = document.getElementById('result-overlay');
  const trackGrid = document.getElementById('track-grid');
  const careerStrip = document.getElementById('career-strip');
  const speedSelect = document.getElementById('speed-select');
  const offsetRange = document.getElementById('offset-range');
  const offsetVal = document.getElementById('offset-val');
  const lanePads = [...document.querySelectorAll('.lane-pad')];

  const audio = new PulseAudio();
  const juice = new JuiceBox({ maxParticles: 110 });
  const renderer = new PulseRenderer(canvas, juice);
  const screenAwake = new ScreenAwake();

  let records = { ...createDefaultRecords(), ...(readJson(STORAGE_KEY) || {}) };
  const params = new URLSearchParams(window.location.search);
  let selectedTrackId = params.get('mode') === 'daily' ? 'daily' : TRACKS[0].id;
  let session = null;
  let rafId = 0;
  let lastFrameMs = performance.now();

  offsetRange.value = String(records.offsetMs || 0);
  syncOffsetLabel();

  function syncOffsetLabel() {
    const val = Number(offsetRange.value) || 0;
    offsetVal.textContent = `${val >= 0 ? '+' : ''}${val} ms`;
    offsetRange.setAttribute('aria-valuetext', `${val} 毫秒`);
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const { width, height, dpr } = resizeCanvasDpr(canvas, rect.width, rect.height, 2);
    renderer.resize(width, height, dpr);
  }

  function renderLobby() {
    careerStrip.textContent = `最高分 ${records.bestScore.toLocaleString()} · 最大连击 ${records.bestCombo} · 全连 ${records.fullCombos} 次`;
    const list = [...TRACKS, createDailyTrack()];
    const cards = list.map((track) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'track-card';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(track.id === selectedTrackId));

      const title = document.createElement('div');
      title.className = 'track-title';
      title.textContent = track.name;

      const meta = document.createElement('div');
      meta.className = 'track-meta';
      meta.textContent = `${track.difficulty} · ${track.bpm} BPM · ${'★'.repeat(track.stars)}`;

      const best = records.trackBests?.[track.id];
      const bestEl = document.createElement('div');
      bestEl.className = 'track-best';
      bestEl.textContent = best
        ? `最佳 ${best.grade} · ${best.score.toLocaleString()} (${best.accuracy}%)`
        : track.subtitle;

      btn.append(title, meta, bestEl);
      btn.addEventListener('click', () => {
        selectedTrackId = track.id;
        renderLobby();
      });
      return btn;
    });
    trackGrid.replaceChildren(...cards);
  }

  function syncHud() {
    if (!session) {
      hudScore.textContent = '0';
      hudAcc.textContent = '100.0%';
      hudCombo.textContent = '0';
      songProgress.style.width = '0%';
      return;
    }
    hudTrack.textContent = `${session.track.name} · ${Math.round(session.chart.effectiveBpm)} BPM`;
    hudScore.textContent = session.score.toLocaleString();
    hudAcc.textContent = `${computeAccuracy(session.counts).toFixed(1)}%`;
    hudCombo.textContent = session.fever ? `${session.combo} 🔥` : String(session.combo);
    const pct = Math.min(100, Math.max(0, (session.elapsedSec / session.chart.durationSec) * 100));
    songProgress.style.width = `${pct.toFixed(1)}%`;
  }

  function startTrack(trackId = selectedTrackId) {
    audio.unlock();
    selectedTrackId = trackId;
    const speed = Number(speedSelect.value) || 1;
    const offsetMs = Number(offsetRange.value) || 0;
    records.offsetMs = offsetMs;
    writeJson(STORAGE_KEY, records);

    session = createSession(trackId, { speed, offsetMs });
    lastFrameMs = performance.now();
    juice.clear();
    btnPause.disabled = false;
    btnPause.textContent = '暂停';

    lobbyOverlay.hidden = true;
    resultOverlay.hidden = true;
    syncHud();
    screenAwake.setWanted(Boolean(session && session.phase === 'playing'));
  }

  function openLobby() {
    if (session && session.phase === 'playing') session.phase = 'paused';
    btnPause.disabled = true;
    renderLobby();
    resultOverlay.hidden = true;
    lobbyOverlay.hidden = false;
    screenAwake.setWanted(Boolean(session && session.phase === 'playing'));
  }

  function finishTrack() {
    btnPause.disabled = true;
    const summary = summarizeSession(session);
    const updated = applyResultToRecords(records, summary);
    records = updated.records;
    writeJson(STORAGE_KEY, records);

    audio.playFinish(summary.grade);
    if (summary.fullCombo || summary.grade === 'S+' || summary.grade === 'S' || updated.isNewBest) {
      celebrate(summary.fullCombo ? 'epic' : 'win');
    }

    document.getElementById('res-track').textContent = `${session.track.subtitle} · ${Math.round(session.chart.effectiveBpm)} BPM`;
    document.getElementById('res-headline').textContent = summary.fullCombo
      ? 'FULL COMBO · 完美全连！'
      : updated.isNewBest
        ? '刷新个人最高纪录！'
        : '演奏完成';
    document.getElementById('res-grade').textContent = summary.grade;
    document.getElementById('res-score').textContent = summary.score.toLocaleString();
    document.getElementById('res-acc').textContent = `${summary.accuracy.toFixed(1)}%`;
    document.getElementById('res-combo').textContent = `${summary.maxCombo} / ${summary.totalNotes}`;

    const breakdown = document.getElementById('res-breakdown');
    const items = [
      `PERFECT ${summary.counts.perfect}`,
      `GREAT ${summary.counts.great}`,
      `GOOD ${summary.counts.good}`,
      `MISS ${summary.counts.miss}`,
    ].map((text) => {
      const span = document.createElement('span');
      span.textContent = text;
      return span;
    });
    breakdown.replaceChildren(...items);

    resultOverlay.hidden = false;
    screenAwake.setWanted(Boolean(session && session.phase === 'playing'));
  }

  function pressLane(lane) {
    if (lane < 0 || lane > 3) return;
    lanePads[lane]?.classList.add('is-active');
    if (!session || session.phase !== 'playing') return;
    audio.unlock();
    session.laneHeld[lane] = true;
    const hit = judgeLaneHit(session, lane);
    if (hit) {
      renderer.triggerJudge(hit.judge, lane, hit.deltaMs);
      audio.playHit(hit.judge, hit.note.pitchDeg, session.track.rootHz, hit.fever);
    } else {
      audio.tone({ type: 'sine', freq: 180 + lane * 45, dur: 0.035, vol: 0.05 });
    }
    syncHud();
  }

  function releaseLane(lane) {
    if (lane < 0 || lane > 3) return;
    lanePads[lane]?.classList.remove('is-active');
    if (session) session.laneHeld[lane] = false;
  }

  function togglePause() {
    if (!session || session.phase === 'finished') return;
    if (session.phase === 'playing') {
      session.phase = 'paused';
      btnPause.textContent = '继续';
    } else {
      session.phase = 'playing';
      btnPause.textContent = '暂停';
      lastFrameMs = performance.now();
    }
    screenAwake.setWanted(Boolean(session && session.phase === 'playing'));
  }

  // Input listeners: Keyboard + Multi-touch Pads + Direct Canvas Tap
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (session && session.phase !== 'finished' && lobbyOverlay.hidden && resultOverlay.hidden) {
        togglePause();
      }
      return;
    }
    const lane = KEY_TO_LANE.get(e.code);
    if (lane !== undefined) {
      e.preventDefault();
      pressLane(lane);
    }
  });

  window.addEventListener('keyup', (e) => {
    const lane = KEY_TO_LANE.get(e.code);
    if (lane !== undefined) releaseLane(lane);
  });

  const activePointers = new Map();
  for (const pad of lanePads) {
    const lane = Number(pad.dataset.lane);
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      activePointers.set(e.pointerId, lane);
      pressLane(lane);
    });
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!session || session.phase !== 'playing') return;
    const lane = renderer.hitLaneFromClientX(e.clientX);
    if (lane >= 0) {
      activePointers.set(e.pointerId, lane);
      pressLane(lane);
    }
  });

  const releasePointer = (e) => {
    const lane = activePointers.get(e.pointerId);
    if (lane !== undefined) {
      activePointers.delete(e.pointerId);
      releaseLane(lane);
    }
  };
  window.addEventListener('pointerup', releasePointer);
  window.addEventListener('pointercancel', releasePointer);

  btnStart.addEventListener('click', () => startTrack(selectedTrackId));
  btnRetry.addEventListener('click', () => startTrack(selectedTrackId));
  btnLobby.addEventListener('click', openLobby);
  btnResLobby.addEventListener('click', openLobby);
  btnPause.addEventListener('click', togglePause);
  btnMute.addEventListener('click', () => {
    const muted = audio.toggleMute();
    btnMute.setAttribute('aria-pressed', String(muted));
    btnMute.textContent = muted ? '🔇' : '🔊';
  });
  offsetRange.addEventListener('input', () => {
    syncOffsetLabel();
    records.offsetMs = Number(offsetRange.value) || 0;
    writeJson(STORAGE_KEY, records);
  });

  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && session && session.phase === 'playing') togglePause();
  });

  function frame(nowMs) {
    const rawDt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    const dt = juice.step(rawDt);

    if (session && session.phase === 'playing') {
      const prevPhase = session.phase;
      stepSession(
        session,
        dt,
        (step) => audio.playStep(step, session.track),
        (note) => {
          renderer.triggerJudge('miss', note.lane, 0);
          audio.playMiss();
        },
      );
      syncHud();
      if (prevPhase === 'playing' && session.phase === 'finished') {
        finishTrack();
      }
    }

    renderer.render(session, rawDt);
    rafId = window.requestAnimationFrame(frame);
  }

  resize();
  renderLobby();
  registerServiceWorker();
  rafId = window.requestAnimationFrame(frame);

  return () => window.cancelAnimationFrame(rafId);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
