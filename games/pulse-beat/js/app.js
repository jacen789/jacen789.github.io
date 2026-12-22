/**
 * PULSE BEAT · Slim Game Controller powered by shared/game-shell.js & shared/app-kit.js.
 */

import { bindRadioGroup, createOverlayController, createStateMachine, el, formatClock, isImeEvent, shareContent, watchReducedMotion } from '../../../shared/app-kit.js';
import { celebrate } from '../../../shared/celebrate.js';
import { bindMuteToggle, bindTouchPads, createCanvasGame } from '../../../shared/game-shell.js';
import { readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';
import { JuiceBox } from '../../../shared/juice.js';
import { PulseAudio } from './audio.js';
import {
  STORAGE_KEY, TRACKS, applyResultToRecords, collectAiDueLanes, computeAccuracy, createDailyTrack,
  createDefaultRecords, createSession, estimateTrackDurationSec, judgeLaneHit, stepSession, summarizeSession,
} from './engine.js';
import { PulseRenderer } from './render.js';

const KEY_TO_LANE = new Map([
  ['KeyD', 0], ['Digit1', 0], ['ArrowLeft', 0],
  ['KeyF', 1], ['Digit2', 1], ['ArrowDown', 1],
  ['KeyJ', 2], ['Digit3', 2], ['ArrowUp', 2],
  ['KeyK', 3], ['Digit4', 3], ['ArrowRight', 3],
]);

function boot() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('pulse-canvas');
  const live = $('pulse-live');
  const overlays = createOverlayController({
    lobby: $('lobby-overlay'),
    pause: $('pause-overlay'),
    result: $('result-overlay'),
  });
  const btnPause = $('btn-pause');
  const pulseHud = $('pulse-hud');
  const btnAi = $('btn-ai');
  const aiCoachBar = $('ai-coach-bar');
  const aiCoachText = $('ai-coach-text');
  const noteSpeedSelect = $('note-speed-select');
  const speedSelect = $('speed-select');
  const offsetRange = $('offset-range');
  const pauseNoteSpeed = $('pause-note-speed');
  const pauseOffsetRange = $('pause-offset-range');
  const pauseOffsetVal = $('pause-offset-val');
  const pauseSummary = $('pause-summary');
  const lanePads = [...document.querySelectorAll('.lane-pad')];

  const audio = new PulseAudio();
  const juice = new JuiceBox({ maxParticles: 110 });
  const renderer = new PulseRenderer(canvas, juice);
  watchReducedMotion((reduced) => renderer.setReducedMotion(reduced));

  const announce = (msg) => { if (live) live.textContent = msg; };

  let records = { ...createDefaultRecords(), ...(readJson(STORAGE_KEY) || {}) };
  let selectedTrackId = new URLSearchParams(window.location.search).get('mode') === 'daily' ? 'daily' : TRACKS[0].id;
  let session = null;
  let resumeCountdownSec = 0;
  let lastCountdownBeat = 0;
  let aiEnabled = false;
  let lastCoachMsg = '';
  const aiPadFlashSec = [0, 0, 0, 0];

  const syncAiCoach = (msg) => {
    const show = Boolean(aiEnabled && flow.is('playing'));
    if (aiCoachBar) aiCoachBar.hidden = !show;
    if (show && msg && msg !== lastCoachMsg && aiCoachText) {
      lastCoachMsg = msg;
      aiCoachText.textContent = msg;
    }
  };

  const syncAiBtn = () => {
    if (!btnAi) return;
    btnAi.textContent = aiEnabled ? 'AI中' : 'AI';
    btnAi.setAttribute('aria-pressed', String(aiEnabled));
    btnAi.setAttribute('aria-label', `${aiEnabled ? '关闭' : '开启'} AI 自动演奏辅助（快捷键 I）`);
    syncAiCoach(aiEnabled ? 'AI 示范：音符落到光带时踩点敲击' : '');
  };

  const toggleAiMode = (forceState) => {
    const next = typeof forceState === 'boolean' ? forceState : !aiEnabled;
    if (next === aiEnabled && typeof forceState === 'boolean') return;
    aiEnabled = next;
    if (aiEnabled && session && flow.is('playing')) session.usedAi = true;
    lastCoachMsg = '';
    syncAiBtn();
    announce(aiEnabled ? '已开启 AI 自动演奏（不覆盖个人纪录）' : '已切换为手动演奏');
  };

  const flow = createStateMachine('lobby', {
    lobby: ['playing'],
    playing: ['paused', 'finished', 'lobby'],
    paused: ['playing', 'lobby'],
    finished: ['playing', 'lobby'],
  }, (next) => {
    if (pulseHud) pulseHud.hidden = next === 'lobby';
    btnPause.disabled = !(next === 'playing' || next === 'paused');
    btnPause.textContent = next === 'paused' ? '继续' : '暂停';
    if (next === 'lobby') overlays.open('lobby');
    else if (next === 'paused') overlays.open('pause');
    else if (next === 'finished') overlays.open('result');
    else overlays.closeAll();
    syncAiCoach();
  });

  const modMirror = $('mod-mirror');
  const modHidden = $('mod-hidden');
  const btnAutoOffset = $('btn-auto-offset');
  let suggestedOffsetMs = 0;

  if (noteSpeedSelect) noteSpeedSelect.value = String(records.noteSpeed || 1.25);
  offsetRange.value = String(records.offsetMs || 0);
  const syncTuningLabel = () => {
    const val = Number(offsetRange.value) || 0;
    const ns = Number(noteSpeedSelect?.value || records.noteSpeed || 1.25);
    const sp = Number(speedSelect.value || 1);
    const offsetText = `${val > 0 ? '+' : ''}${val} ms`;
    $('offset-val').textContent = offsetText;
    offsetRange.setAttribute('aria-valuetext', `${val} 毫秒`);
    if (pauseNoteSpeed) pauseNoteSpeed.value = String(ns);
    if (pauseOffsetRange) {
      pauseOffsetRange.value = String(val);
      pauseOffsetRange.setAttribute('aria-valuetext', `${val} 毫秒`);
    }
    if (pauseOffsetVal) pauseOffsetVal.textContent = offsetText;
    const tags = [];
    if (modMirror?.checked) tags.push('镜像');
    if (modHidden?.checked) tags.push('隐身');
    const summary = $('tune-summary');
    if (summary) summary.textContent = `流速 ${ns}× · 曲速 ${sp.toFixed(2).replace(/0$/, '')}× · ${offsetText}${tags.length ? ` · ${tags.join('+')}` : ''}`;
  };
  modMirror?.addEventListener('change', syncTuningLabel);
  modHidden?.addEventListener('change', syncTuningLabel);
  btnAutoOffset?.addEventListener('click', () => {
    offsetRange.value = String(suggestedOffsetMs);
    records.offsetMs = suggestedOffsetMs;
    writeJson(STORAGE_KEY, records);
    syncTuningLabel();
    btnAutoOffset.textContent = `已校准为 ${suggestedOffsetMs > 0 ? '+' : ''}${suggestedOffsetMs} ms`;
    btnAutoOffset.disabled = true;
  });
  syncTuningLabel();

  function renderLobby() {
    const sp = Number(speedSelect.value || 1);
    $('career-strip').textContent = `最高分 ${records.bestScore.toLocaleString()} · 最大连击 ${records.bestCombo} · 全连 ${records.fullCombos} 次`;
    $('track-grid').replaceChildren(...[...TRACKS, createDailyTrack()].map((track) => {
      const best = records.trackBests?.[track.id];
      const selected = track.id === selectedTrackId;
      const durText = formatClock(estimateTrackDurationSec(track, sp));
      return el('button', {
        type: 'button',
        class: 'track-card',
        role: 'radio',
        tabIndex: selected ? 0 : -1,
        'aria-checked': String(selected),
        onClick: () => {
          selectedTrackId = track.id;
          audio.unlock();
          audio.playPreview(track);
          renderLobby();
        },
      },
      el('div', { class: 'track-head' },
        el('div', { class: 'track-title', text: track.name }),
        el('span', { class: 'track-stars', text: '★'.repeat(track.stars) })),
      el('div', { class: 'track-meta', text: `${track.difficulty} · ${track.bpm} BPM · ${durText}` }),
      el('div', { class: 'track-best', text: best ? `最佳 ${best.grade} · ${best.score.toLocaleString()} (${best.accuracy}%)` : track.subtitle }));
    }));
  }
  bindRadioGroup($('track-grid'));

  function syncHud() {
    if (!session) return;
    $('hud-track').textContent = `${session.track.name} · ${Math.round(session.chart.effectiveBpm)} BPM`;
    const modsEl = $('hud-mods');
    if (modsEl) {
      const parts = [
        session.speed > 1 ? `${session.speed}×` : '',
        session.mods?.mirror ? '镜像' : '',
        session.mods?.hidden ? '隐身' : '',
      ].filter(Boolean);
      modsEl.hidden = parts.length === 0;
      modsEl.textContent = parts.join(' · ');
    }
    $('hud-score').textContent = session.score.toLocaleString();
    $('hud-acc').textContent = `${computeAccuracy(session.counts).toFixed(1)}%`;
    $('hud-combo').textContent = session.fever ? `${session.combo} 🔥` : String(session.combo);
    const clockEl = $('hud-clock');
    if (clockEl) {
      clockEl.textContent = `${formatClock(session.elapsedSec)} / ${formatClock(session.chart.durationSec)}`;
    }
    $('song-progress').style.width = `${Math.min(100, Math.max(0, (session.elapsedSec / session.chart.durationSec) * 100)).toFixed(1)}%`;
  }

  const canvasPointers = new Map();
  function releaseAllLanes() {
    canvasPointers.clear();
    lanePads.forEach((pad, idx) => {
      pad.classList.remove('is-active');
      if (session) session.laneHeld[idx] = false;
    });
  }

  function startTrack(trackId = selectedTrackId, { demo = false } = {}) {
    audio.unlock();
    selectedTrackId = trackId;
    records.offsetMs = Number(offsetRange.value) || 0;
    records.noteSpeed = Number(noteSpeedSelect?.value || records.noteSpeed || 1.25);
    writeJson(STORAGE_KEY, records);

    releaseAllLanes();
    resumeCountdownSec = 0;
    lastCountdownBeat = 0;
    aiEnabled = Boolean(demo);
    lastCoachMsg = '';
    session = createSession(trackId, {
      speed: Number(speedSelect.value) || 1,
      noteSpeed: records.noteSpeed,
      offsetMs: records.offsetMs,
      mirror: Boolean(modMirror?.checked),
      hidden: Boolean(modHidden?.checked),
    });
    if (aiEnabled) session.usedAi = true;
    shell.resetClock();
    juice.clear();
    flow.reset('playing');
    syncAiBtn();
    syncHud();
    announce(aiEnabled ? `正在播放 ${session.track.name} AI 示范` : `开始演奏 ${session.track.name}`);
    shell.syncAwake();
  }

  function openLobby() {
    if (session && session.phase === 'playing') session.phase = 'paused';
    aiEnabled = false;
    resumeCountdownSec = 0;
    releaseAllLanes();
    syncAiBtn();
    renderLobby();
    flow.reset('lobby');
    shell.syncAwake();
  }

  function finishTrack() {
    releaseAllLanes();
    aiEnabled = false;
    syncAiBtn();
    const summary = summarizeSession(session);
    let isNewBest = false;
    if (!summary.usedAi) {
      const updated = applyResultToRecords(records, summary);
      records = updated.records;
      isNewBest = updated.isNewBest;
      writeJson(STORAGE_KEY, records);
      if (summary.dailyDate) recordDailyStamp('pulse-beat', { dateKey: summary.dailyDate, score: summary.score, label: `${summary.grade} · ${summary.accuracy.toFixed(0)}%` });
    }

    audio.playFinish(summary.grade);
    if (!summary.usedAi && (summary.fullCombo || summary.grade === 'S+' || summary.grade === 'S' || isNewBest)) {
      celebrate(summary.fullCombo ? 'epic' : 'win');
    }

    const modTag = summary.mods?.mult > 1 ? ` · ×${summary.mods.mult.toFixed(1)} 挑战` : '';
    const aiTag = summary.usedAi ? ' · AI 演奏（未计入纪录）' : '';
    $('res-track').textContent = `${session.track.subtitle} · ${Math.round(session.chart.effectiveBpm)} BPM${modTag}${aiTag}`;
    $('res-headline').textContent = summary.usedAi
      ? (summary.fullCombo ? 'AI 示范 · FULL COMBO' : 'AI 自动演奏')
      : (summary.fullCombo ? 'FULL COMBO · 完美全连！' : isNewBest ? '刷新个人最高纪录！' : '演奏完成');
    $('res-grade').textContent = summary.grade;
    $('res-score').textContent = summary.score.toLocaleString();
    $('res-acc').textContent = `${summary.accuracy.toFixed(1)}%`;
    $('res-combo').textContent = `${summary.maxCombo} / ${summary.totalNotes}`;
    const timingStat = summary.deltaCount >= 4
      ? `均偏 ${summary.meanDeltaMs > 0 ? '+' : ''}${summary.meanDeltaMs}ms`
      : null;
    $('res-breakdown').replaceChildren(...[
      `PERFECT ${summary.counts.perfect}`, `GREAT ${summary.counts.great}`,
      `GOOD ${summary.counts.good}`, `MISS ${summary.counts.miss}`,
      ...(timingStat ? [timingStat] : []),
    ].map((text) => el('span', { text })));

    if (btnAutoOffset) {
      const shouldSuggest = !summary.usedAi && summary.deltaCount >= 5 && Math.abs(summary.meanDeltaMs) >= 8 && summary.recommendedOffsetMs !== records.offsetMs;
      suggestedOffsetMs = summary.recommendedOffsetMs;
      btnAutoOffset.hidden = !shouldSuggest;
      btnAutoOffset.disabled = false;
      if (shouldSuggest) {
        btnAutoOffset.textContent = `校准延迟至 ${suggestedOffsetMs > 0 ? '+' : ''}${suggestedOffsetMs} ms`;
      }
    }

    announce(`演奏完成，评级 ${summary.grade}，得分 ${summary.score}`);
    flow.transition('finished');
    shell.syncAwake();
  }

  function setLane(lane, down) {
    if (lane < 0 || lane > 3) return;
    lanePads[lane]?.classList.toggle('is-active', down);
    if (!session) return;
    session.laneHeld[lane] = down;
    if (!down || !flow.is('playing') || resumeCountdownSec > 0) return;
    if (aiEnabled) {
      toggleAiMode(false);
    }
    audio.unlock();
    const hit = judgeLaneHit(session, lane);
    if (hit) {
      renderer.triggerJudge(hit.judge, lane, hit.deltaMs);
      audio.playHit(hit.judge, hit.note.pitchDeg, session.track.rootHz, hit.fever);
    } else {
      audio.tone({ type: 'sine', freq: 180 + lane * 45, dur: 0.035, gain: 0.05 });
    }
    syncHud();
  }

  function togglePause() {
    if (!session) return;
    if (flow.is('playing') && flow.transition('paused')) {
      session.phase = 'paused';
      resumeCountdownSec = 0;
      releaseAllLanes();
      if (pauseSummary) {
        pauseSummary.textContent = `${session.track.name} · 得分 ${session.score.toLocaleString()} · 准度 ${computeAccuracy(session.counts).toFixed(1)}% · 连击 ${session.combo}`;
      }
      if (pauseNoteSpeed) pauseNoteSpeed.value = String(session.noteSpeed || records.noteSpeed || 1.25);
      if (pauseOffsetRange) {
        const ms = Math.round(session.offsetSec * 1000);
        pauseOffsetRange.value = String(ms);
        if (pauseOffsetVal) pauseOffsetVal.textContent = `${ms > 0 ? '+' : ''}${ms} ms`;
      }
      announce('演奏已暂停');
    } else if (flow.is('paused') && flow.transition('playing')) {
      session.phase = 'playing';
      resumeCountdownSec = 1.65;
      lastCountdownBeat = 4;
      shell.resetClock();
      announce('倒计时后继续演奏');
    }
    shell.syncAwake();
  }

  const syncMute = bindMuteToggle($('btn-mute'), audio);

  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.code === 'KeyM') {
      audio.toggleMute();
      syncMute();
      return;
    }
    if (e.code === 'KeyI') {
      toggleAiMode();
      return;
    }
    if ((e.code === 'Escape' || e.code === 'KeyP') && flow.is('playing', 'paused')) {
      togglePause();
      return;
    }
    const lane = KEY_TO_LANE.get(e.code);
    if (lane !== undefined && flow.is('playing')) { e.preventDefault(); setLane(lane, true); }
  });
  window.addEventListener('keyup', (e) => {
    const lane = KEY_TO_LANE.get(e.code);
    if (lane !== undefined) setLane(lane, false);
  });

  bindTouchPads(lanePads, (pad, down) => setLane(Number(pad.dataset.lane), down));
  canvas.addEventListener('pointerdown', (e) => {
    if (!session || !flow.is('playing')) return;
    const lane = renderer.hitLaneFromClientX(e.clientX);
    if (lane >= 0) { canvasPointers.set(e.pointerId, lane); setLane(lane, true); }
  });
  const releaseCanvas = (e) => {
    const lane = canvasPointers.get(e.pointerId);
    if (lane !== undefined) { canvasPointers.delete(e.pointerId); setLane(lane, false); }
  };
  window.addEventListener('pointerup', releaseCanvas);
  window.addEventListener('pointercancel', releaseCanvas);

  btnAi?.addEventListener('click', () => toggleAiMode());
  $('btn-demo')?.addEventListener('click', () => startTrack(selectedTrackId, { demo: true }));
  $('btn-takeover')?.addEventListener('click', () => toggleAiMode(false));
  $('btn-start').addEventListener('click', () => startTrack(selectedTrackId));
  $('btn-retry').addEventListener('click', () => startTrack(selectedTrackId));
  $('btn-resume')?.addEventListener('click', togglePause);
  $('btn-pause-restart')?.addEventListener('click', () => startTrack(selectedTrackId));
  $('btn-pause-lobby')?.addEventListener('click', openLobby);
  $('btn-lobby').addEventListener('click', openLobby);
  $('btn-res-lobby').addEventListener('click', openLobby);
  $('btn-share-score')?.addEventListener('click', async () => {
    if (!session) return;
    const btn = $('btn-share-score');
    const url = selectedTrackId === 'daily' ? new URL('./?mode=daily', window.location.href).href : window.location.href;
    const text = `《星脉节拍》${session.track.name} · 评级 ${$('res-grade').textContent} · ${$('res-score').textContent} 分 (${$('res-acc').textContent})`;
    const res = await shareContent({ title: '星脉节拍 · PULSE BEAT', text, url });
    if (res === 'copied' || res === 'shared') {
      btn.textContent = res === 'shared' ? '已分享' : '已复制';
      setTimeout(() => { btn.textContent = '分享战绩'; }, 1800);
    }
  });
  btnPause.addEventListener('click', togglePause);
  noteSpeedSelect?.addEventListener('change', () => {
    const ns = Number(noteSpeedSelect.value) || 1.25;
    records.noteSpeed = ns;
    if (session) session.noteSpeed = ns;
    writeJson(STORAGE_KEY, records);
    syncTuningLabel();
  });
  pauseNoteSpeed?.addEventListener('change', () => {
    const ns = Number(pauseNoteSpeed.value) || 1.25;
    records.noteSpeed = ns;
    if (noteSpeedSelect) noteSpeedSelect.value = String(ns);
    if (session) session.noteSpeed = ns;
    writeJson(STORAGE_KEY, records);
    syncTuningLabel();
  });
  speedSelect.addEventListener('change', () => {
    syncTuningLabel();
    renderLobby();
  });
  offsetRange.addEventListener('input', () => {
    const ms = Number(offsetRange.value) || 0;
    records.offsetMs = ms;
    if (session) session.offsetSec = ms / 1000;
    syncTuningLabel();
    writeJson(STORAGE_KEY, records);
  });
  pauseOffsetRange?.addEventListener('input', () => {
    const ms = Number(pauseOffsetRange.value) || 0;
    offsetRange.value = String(ms);
    records.offsetMs = ms;
    if (session) session.offsetSec = ms / 1000;
    syncTuningLabel();
    writeJson(STORAGE_KEY, records);
  });

  const shell = createCanvasGame({
    canvas,
    onResize: ({ width, height, dpr }) => renderer.resize(width, height, dpr),
    isActive: () => flow.is('playing'),
    onVisibilityPause: () => { if (flow.is('playing')) togglePause(); },
    onInputReset: releaseAllLanes,
    onFrame: (rawDt) => {
      const dt = juice.step(rawDt);
      if (session && flow.is('playing')) {
        if (resumeCountdownSec > 0) {
          resumeCountdownSec = Math.max(0, resumeCountdownSec - rawDt);
          const beat = Math.ceil(resumeCountdownSec / 0.55);
          if (beat > 0 && beat < lastCountdownBeat) {
            lastCountdownBeat = beat;
            audio.tone({ type: 'triangle', freq: 440 + (3 - beat) * 110, dur: 0.08, gain: 0.16 });
          }
        } else {
          const prev = session.phase;
          stepSession(session, dt, (step) => audio.playStep(step, session.track), (note) => {
            renderer.triggerJudge('miss', note.lane, 0);
            audio.playMiss();
          });
          // Decay AI pad visual glow cleanly
          for (let i = 0; i < 4; i += 1) {
            if (aiPadFlashSec[i] > 0) {
              aiPadFlashSec[i] = Math.max(0, aiPadFlashSec[i] - rawDt);
              if (aiPadFlashSec[i] === 0) {
                lanePads[i]?.classList.remove('is-active');
                session.laneHeld[i] = false;
              }
            }
          }
          if (aiEnabled && session.phase === 'playing') {
            session.usedAi = true;
            const dueLanes = collectAiDueLanes(session);
            for (const lane of dueLanes) {
              const hit = judgeLaneHit(session, lane);
              if (hit) {
                lanePads[lane]?.classList.add('is-active');
                session.laneHeld[lane] = true;
                aiPadFlashSec[lane] = 0.085;
                renderer.triggerJudge(hit.judge, lane, hit.deltaMs);
                audio.playHit(hit.judge, hit.note.pitchDeg, session.track.rootHz, hit.fever);
              }
            }
            if (session.fever) {
              syncAiCoach(`AI 示范：${session.combo} 连击进入 FEVER ×2 双倍得分`);
            } else if (dueLanes.length >= 2) {
              syncAiCoach('AI 示范：金线相连为双押，双指同时敲击');
            } else if (session.combo > 0 && session.combo < 15) {
              syncAiCoach(`AI 示范：再连 ${15 - session.combo} 个触发 FEVER ×2`);
            } else {
              syncAiCoach('AI 示范：音符落到光带时踩点敲击（点轨接管）');
            }
          }
          syncHud();
          if (prev === 'playing' && session.phase === 'finished') finishTrack();
        }
      }
      renderer.render(session, rawDt, resumeCountdownSec);
    },
  });

  syncAiBtn();
  renderLobby();
  overlays.open('lobby');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
