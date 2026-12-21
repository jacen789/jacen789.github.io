/**
 * SOUND CRAFT · Offline Web Audio Studio Controller (~215 lines).
 * Drives live AnalyserNode oscilloscope, Pro Metronome + Tap Tempo, Poly Synth + Tone Gen, and Mic Tuner.
 */

import {
  bindTablist, clamp, createStateMachine, createToast, downloadBlob, el, isImeEvent,
  registerServiceWorker, resizeCanvasDpr, shareContent, watchReducedMotion,
} from '../../../shared/app-kit.js';
import {
  PIANO_KEYS, SEQ_PRESETS, SEQ_STEPS, SEQ_TRACKS, detectPitchHz, encodeSequencerWav,
  estimateTapBpm, formatTimeSignature, frequencyToNote, midiToFreq,
} from './engine.js';

function boot() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('scope-canvas');
  const ctx2d = canvas.getContext('2d');
  const bpmRange = $('bpm-range');
  const sigSelect = $('sig-select');
  const waveSelect = $('wave-select');
  const toneRange = $('tone-range');
  const masterVol = $('master-vol');
  const studioStatus = $('studio-status');
  const tunerReadout = $('tuner-readout');
  const tunerNote = $('tuner-note');
  const tunerHz = $('tuner-hz');
  const centsNeedle = $('cents-needle');
  const showToast = createToast('#toast', 2200);

  let audioCtx = null;
  let masterGain = null;
  let analyser = null;
  let waveBuf = null;
  // Dedicated analyser for microphone input — NEVER connected to audioCtx.destination
  let micAnalyser = null;
  let micBuf = null;

  let bpm = 120;
  let beatsPerBar = 4;
  let metroTimer = 0;
  let metroBeat = 0;
  let tapTimes = [];
  let reducedMotion = false;
  let noteDecayUntil = 0;
  let scopeRafId = 0;
  let tunerPollTimer = 0;
  let lastAnnouncedNote = '';

  let refOsc = null;
  let refGain = null;
  let micStream = null;
  let micSource = null;

  let seqGrid = SEQ_PRESETS.orbit.map((row) => [...row]);
  let seqTimer = 0;
  let seqStep = 0;
  let seqRunning = false;
  const seqPads = [];

  function announceStatus(message) {
    if (studioStatus) studioStatus.textContent = String(message ?? '');
  }

  function ensureAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = (Number(masterVol.value) || 55) / 100 * 0.45;
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      waveBuf = new Float32Array(analyser.fftSize);
      masterGain.connect(analyser);
      analyser.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended' && !document.hidden) audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function ensureMicAnalyser(ac) {
    if (!micAnalyser) {
      micAnalyser = ac.createAnalyser();
      micAnalyser.fftSize = 2048;
      micBuf = new Float32Array(micAnalyser.fftSize);
    }
    return micAnalyser;
  }

  masterVol.addEventListener('input', () => {
    const pct = Math.round(Number(masterVol.value) || 0);
    masterVol.setAttribute('aria-valuetext', `${pct}%`);
    if (masterGain && audioCtx) {
      masterGain.gain.setTargetAtTime(pct / 100 * 0.45, audioCtx.currentTime, 0.02);
    }
  });

  // 1. Accessible Tablist
  const panels = [...document.querySelectorAll('.module-panel')];
  bindTablist(document.querySelectorAll('.sc-tab'), (tab) => {
    for (const p of panels) p.hidden = p.id !== tab.dataset.panel;
    syncScopeLoop();
  });

  // 2. Pro Metronome + Tap Tempo
  function renderBeatOrbs() {
    $('beat-orbs').replaceChildren(...Array.from({ length: beatsPerBar }, (_, i) => el('span', {
      class: `beat-orb${i === 0 ? ' is-accent' : ''}`,
    })));
  }

  function tickMetronome() {
    const ac = ensureAudio();
    const beatIdx = metroBeat % beatsPerBar;
    metroBeat += 1;
    const orbs = $('beat-orbs').children;
    for (let i = 0; i < orbs.length; i += 1) orbs[i].classList.toggle('is-on', i === beatIdx);
    if (!ac) return;
    noteDecayUntil = Math.max(noteDecayUntil, performance.now() + 260);
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(beatIdx === 0 ? 1240 : 840, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(beatIdx === 0 ? 0.65 : 0.4, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  const metro = createStateMachine('idle', {
    idle: ['running'],
    running: ['idle'],
  }, (next) => {
    const running = next === 'running';
    $('btn-metro-toggle').textContent = running ? '停止节拍' : '启动节拍';
    $('btn-metro-toggle').setAttribute('aria-pressed', String(running));
    clearInterval(metroTimer);
    metroTimer = 0;
    if (running) {
      metroBeat = 0;
      tickMetronome();
      metroTimer = setInterval(tickMetronome, 60000 / bpm);
      announceStatus(`节拍器已启动，${bpm} BPM，${formatTimeSignature(beatsPerBar)} 拍`);
    } else {
      for (const orb of $('beat-orbs').children) orb.classList.remove('is-on');
      announceStatus('节拍器已停止');
    }
    syncScopeLoop();
  });

  function setBpm(next) {
    bpm = clamp(Math.round(next), 30, 240);
    bpmRange.value = String(bpm);
    bpmRange.setAttribute('aria-valuetext', `${bpm} BPM`);
    $('bpm-display').textContent = String(bpm);
    const seqNote = $('seq-bpm-note');
    if (seqNote) seqNote.textContent = `同步当前 BPM · ${bpm}`;
    if (metro.is('running')) {
      clearInterval(metroTimer);
      metroTimer = setInterval(tickMetronome, 60000 / bpm);
    }
    if (seqRunning) {
      clearInterval(seqTimer);
      seqTimer = setInterval(tickSeq, 60000 / bpm / 2);
    }
  }

  const toggleMetronome = () => metro.transition(metro.is('running') ? 'idle' : 'running');
  const tapTempo = () => {
    const now = performance.now();
    if (tapTimes.length && now - tapTimes[tapTimes.length - 1] > 2200) tapTimes = [];
    tapTimes.push(now);
    if (tapTimes.length > 6) tapTimes.shift();
    const est = estimateTapBpm(tapTimes);
    if (est) setBpm(est);
  };

  $('btn-metro-toggle').addEventListener('click', toggleMetronome);
  $('btn-tap').addEventListener('click', tapTempo);
  bpmRange.addEventListener('input', () => setBpm(Number(bpmRange.value)));
  $('btn-bpm-minus').addEventListener('click', () => setBpm(bpm - 1));
  $('btn-bpm-plus').addEventListener('click', () => setBpm(bpm + 1));
  sigSelect.addEventListener('change', () => {
    beatsPerBar = Number(sigSelect.value) || 4;
    metroBeat = 0;
    renderBeatOrbs();
    announceStatus(`拍号已切换为 ${formatTimeSignature(beatsPerBar)}`);
  });

  // 3. Polyphonic Synth Keyboard & Continuous Tone Generator
  function playNote(midi, keyEl) {
    const ac = ensureAudio();
    if (!ac) return;
    noteDecayUntil = Math.max(noteDecayUntil, performance.now() + 700);
    syncScopeLoop();
    keyEl?.classList.add('is-active');
    setTimeout(() => keyEl?.classList.remove('is-active'), 180);
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = waveSelect.value;
    osc.frequency.setValueAtTime(midiToFreq(midi), now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.45, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.58);
  }

  const keyButtons = new Map();
  $('piano-rail').replaceChildren(...PIANO_KEYS.map((item) => {
    const btn = el('button', {
      type: 'button',
      class: `piano-key${item.black ? ' is-black' : ''}`,
      'aria-label': `${item.note} 琴键（快捷键 ${item.key}）`,
      onPointerdown: (e) => { e.preventDefault(); playNote(item.midi, btn); },
      onKeydown: (e) => {
        if (isImeEvent(e) || e.repeat) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          playNote(item.midi, btn);
        }
      },
    }, el('span', { text: item.note }), el('small', { text: item.key }));
    keyButtons.set(item.key.toLowerCase(), { midi: item.midi, btn });
    return btn;
  }));

  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target?.tagName) || e.target?.isContentEditable) return;
    if (!$('panel-metro').hidden) {
      if (e.code === 'Space' && e.target?.tagName !== 'BUTTON') {
        e.preventDefault();
        toggleMetronome();
        return;
      }
      if (e.code === 'KeyT') { tapTempo(); return; }
    }
    if (!$('panel-synth').hidden) {
      const hit = keyButtons.get(e.key.toLowerCase());
      if (hit) playNote(hit.midi, hit.btn);
    }
  });

  function setToneHz(hz) {
    const safeHz = clamp(Math.round(hz), 80, 2000);
    toneRange.value = String(safeHz);
    toneRange.setAttribute('aria-valuetext', `${safeHz} Hz`);
    $('tone-hz').textContent = `${safeHz} Hz`;
    if (refOsc && audioCtx) refOsc.frequency.setTargetAtTime(safeHz, audioCtx.currentTime, 0.02);
  }

  toneRange.addEventListener('input', () => setToneHz(Number(toneRange.value)));
  waveSelect.addEventListener('change', () => {
    if (refOsc) refOsc.type = waveSelect.value;
  });
  for (const btn of document.querySelectorAll('[data-tone]')) {
    btn.addEventListener('click', () => setToneHz(Number(btn.dataset.tone)));
  }

  function stopTone() {
    if (!refOsc) return;
    const osc = refOsc;
    const gain = refGain;
    refOsc = null;
    refGain = null;
    $('btn-tone-toggle').textContent = '播放参考音';
    $('btn-tone-toggle').setAttribute('aria-pressed', 'false');
    announceStatus('参考音已停止');

    if (audioCtx && gain && audioCtx.state === 'running') {
      const now = audioCtx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.linearRampToValueAtTime(0.0001, now + 0.02);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      try { osc.stop(now + 0.025); } catch { osc.disconnect(); gain.disconnect(); }
    } else {
      try { osc.stop(); } catch { /* already stopped */ }
      osc.disconnect();
      gain?.disconnect();
    }
    syncScopeLoop();
  }

  $('btn-tone-toggle').addEventListener('click', () => {
    if (refOsc) { stopTone(); return; }
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const hz = Number(toneRange.value) || 440;
    refOsc = ac.createOscillator();
    refGain = ac.createGain();
    refOsc.type = waveSelect.value;
    refOsc.frequency.setValueAtTime(hz, now);
    refGain.gain.setValueAtTime(0.0001, now);
    refGain.gain.linearRampToValueAtTime(0.55, now + 0.02);
    refOsc.connect(refGain);
    refGain.connect(masterGain);
    refOsc.start(now);
    $('btn-tone-toggle').textContent = '停止参考音';
    $('btn-tone-toggle').setAttribute('aria-pressed', 'true');
    announceStatus(`正在播放 ${hz} Hz 参考音`);
    syncScopeLoop();
  });

  // 4. Opt-in Chromatic Mic Tuner (local only, strictly isolated from speakers)
  function clearInTuneState() {
    tunerReadout?.classList.remove('is-in-tune');
    centsNeedle?.classList.remove('is-in-tune');
    if (centsNeedle) centsNeedle.style.left = '50%';
    lastAnnouncedNote = '';
  }

  function updateTunerFromMic() {
    if (!micStream || !micAnalyser || !micBuf || !audioCtx || $('panel-tuner').hidden) return;
    micAnalyser.getFloatTimeDomainData(micBuf);
    const hz = detectPitchHz(micBuf, audioCtx.sampleRate);
    const info = frequencyToNote(hz);
    if (info) {
      tunerNote.textContent = info.note;
      tunerHz.textContent = `${hz.toFixed(1)} Hz · ${info.cents >= 0 ? '+' : ''}${info.cents} cents${info.inTune ? ' · 已准' : ''}`;
      centsNeedle.style.left = `${clamp(50 + info.cents, 4, 96)}%`;
      tunerReadout?.classList.toggle('is-in-tune', info.inTune);
      centsNeedle?.classList.toggle('is-in-tune', info.inTune);
      const token = `${info.note}:${info.inTune ? '1' : '0'}`;
      if (info.inTune && token !== lastAnnouncedNote) {
        lastAnnouncedNote = token;
        announceStatus(`调音器检测到 ${info.note}，音准已对齐`);
      }
    } else {
      tunerReadout?.classList.remove('is-in-tune');
      centsNeedle?.classList.remove('is-in-tune');
    }
  }

  function stopMic() {
    clearInterval(tunerPollTimer);
    tunerPollTimer = 0;
    if (!micStream) return;
    micStream.getTracks().forEach((t) => t.stop());
    micSource?.disconnect();
    micStream = null;
    micSource = null;
    $('btn-mic-toggle').textContent = '开启麦克风调音';
    $('btn-mic-toggle').setAttribute('aria-pressed', 'false');
    tunerNote.textContent = '--';
    tunerHz.textContent = '麦克风已关闭';
    clearInTuneState();
    announceStatus('麦克风调音已关闭');
    syncScopeLoop();
  }

  async function toggleMic() {
    if (micStream) { stopMic(); return; }
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('当前环境不支持麦克风接入');
      return;
    }
    try {
      const ac = ensureAudio();
      if (!ac) return;
      const isolatedAnalyser = ensureMicAnalyser(ac);
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
      micSource = ac.createMediaStreamSource(micStream);
      // Connect ONLY to isolated micAnalyser — never to masterGain or audioCtx.destination
      micSource.connect(isolatedAnalyser);
      $('btn-mic-toggle').textContent = '关闭麦克风';
      $('btn-mic-toggle').setAttribute('aria-pressed', 'true');
      tunerHz.textContent = '正在监听音高（仅本机分析）…';
      clearInTuneState();
      announceStatus('麦克风已开启，仅本机离线分析音高');
      syncScopeLoop();
    } catch {
      showToast('未获得麦克风权限，请检查浏览器设置');
    }
  }
  $('btn-mic-toggle').addEventListener('click', toggleMic);

  // 4b. 5×8 Pentatonic Step Sequencer + Offline PCM WAV Export
  function playKick() {
    const ac = ensureAudio();
    if (!ac) return;
    noteDecayUntil = Math.max(noteDecayUntil, performance.now() + 300);
    syncScopeLoop();
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.14);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.68, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  function renderSeqGrid() {
    const gridEl = $('seq-grid');
    if (!gridEl) return;
    seqPads.length = 0;
    gridEl.replaceChildren(
      ...SEQ_TRACKS.map((track, r) => {
        const rowPads = [];
        const rowEl = el('div', { class: 'seq-row' },
          el('span', { class: 'seq-label', text: track.label }),
          ...Array.from({ length: SEQ_STEPS }, (_, c) => {
            const btn = el('button', {
              type: 'button',
              class: `seq-pad${track.kind === 'kick' ? ' is-kick' : ''}`,
              'aria-pressed': String(Boolean(seqGrid[r][c])),
              'aria-label': `${track.label} 第 ${c + 1} 步`,
              onClick: () => {
                seqGrid[r][c] = seqGrid[r][c] ? 0 : 1;
                btn.setAttribute('aria-pressed', String(Boolean(seqGrid[r][c])));
                if (seqGrid[r][c]) {
                  if (track.kind === 'kick') playKick();
                  else playNote(track.midi);
                }
              },
            });
            rowPads.push(btn);
            return btn;
          }),
        );
        seqPads.push(rowPads);
        return rowEl;
      }),
    );
  }

  function tickSeq() {
    const col = seqStep % SEQ_STEPS;
    seqStep += 1;
    for (let r = 0; r < SEQ_TRACKS.length; r += 1) {
      for (let c = 0; c < SEQ_STEPS; c += 1) {
        seqPads[r]?.[c]?.classList.toggle('is-step', c === col);
      }
      if (seqGrid[r][col]) {
        const track = SEQ_TRACKS[r];
        if (track.kind === 'kick') playKick();
        else playNote(track.midi);
      }
    }
  }

  function stopSeq() {
    const wasRunning = seqRunning;
    seqRunning = false;
    clearInterval(seqTimer);
    seqTimer = 0;
    const btn = $('btn-seq-toggle');
    if (btn) {
      btn.textContent = '▶ 播放循环';
      btn.setAttribute('aria-pressed', 'false');
    }
    for (const row of seqPads) for (const pad of row) pad.classList.remove('is-step');
    if (wasRunning) announceStatus('步进编曲循环已停止');
    syncScopeLoop();
  }

  function startSeq() {
    ensureAudio();
    seqRunning = true;
    seqStep = 0;
    const btn = $('btn-seq-toggle');
    if (btn) {
      btn.textContent = '■ 停止循环';
      btn.setAttribute('aria-pressed', 'true');
    }
    const note = $('seq-bpm-note');
    if (note) note.textContent = `同步当前 BPM · ${bpm}`;
    clearInterval(seqTimer);
    tickSeq();
    seqTimer = setInterval(tickSeq, 60000 / bpm / 2);
    announceStatus(`步进编曲已启动，${bpm} BPM`);
    syncScopeLoop();
  }

  $('btn-seq-toggle')?.addEventListener('click', () => {
    if (seqRunning) stopSeq();
    else startSeq();
  });
  for (const btn of document.querySelectorAll('[data-seq-preset]')) {
    btn.addEventListener('click', () => {
      const preset = SEQ_PRESETS[btn.dataset.seqPreset];
      if (!preset) return;
      seqGrid = preset.map((row) => [...row]);
      renderSeqGrid();
    });
  }
  $('btn-seq-wav')?.addEventListener('click', () => {
    const wavBytes = encodeSequencerWav(seqGrid, { bpm, wave: waveSelect.value, loops: 2 });
    downloadBlob(new Blob([wavBytes], { type: 'audio/wav' }), `sound-craft-${bpm}bpm.wav`);
    showToast(`已合成并导出 ${bpm} BPM 离线 WAV 音频`);
  });
  renderSeqGrid();

  // 5. Real-Time Luminous Oscilloscope + Live Pitch Readout (idle/hidden/reduced-motion aware)
  let scopeSize = { width: 640, height: 140, dpr: 1 };
  let phase = 0;
  const resizeScope = () => {
    const r = canvas.getBoundingClientRect();
    scopeSize = resizeCanvasDpr(canvas, r.width || 640, r.height || 140, 2);
    if (!scopeRafId) drawScopeFrame();
  };
  window.addEventListener('resize', resizeScope);
  resizeScope();

  function isAudioOrMicActive() {
    return metro.is('running')
      || seqRunning
      || Boolean(refOsc)
      || Boolean(micStream)
      || performance.now() < noteDecayUntil;
  }

  function shouldRunScopeRaf() {
    return !document.hidden && !reducedMotion && isAudioOrMicActive();
  }

  function stopScopeRaf() {
    if (scopeRafId) {
      window.cancelAnimationFrame(scopeRafId);
      scopeRafId = 0;
    }
  }

  function drawScopeFrame() {
    const { width: w, height: h, dpr } = scopeSize;
    ctx2d.save();
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2d.fillStyle = '#070a12';
    ctx2d.fillRect(0, 0, w, h);

    ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    ctx2d.moveTo(0, h / 2);
    ctx2d.lineTo(w, h / 2);
    ctx2d.stroke();

    let displayBuf = null;
    let liveEnergy = 0;

    if (micStream && micAnalyser && micBuf) {
      updateTunerFromMic();
      if (!$('panel-tuner').hidden) {
        displayBuf = micBuf;
        for (let i = 0; i < micBuf.length; i += 8) liveEnergy += Math.abs(micBuf[i]);
      }
    }

    if (liveEnergy <= 0.25 && analyser && waveBuf) {
      analyser.getFloatTimeDomainData(waveBuf);
      let outEnergy = 0;
      for (let i = 0; i < waveBuf.length; i += 8) outEnergy += Math.abs(waveBuf[i]);
      if (outEnergy > 0.25) {
        displayBuf = waveBuf;
        liveEnergy = outEnergy;
      }
    }

    ctx2d.beginPath();
    const grad = ctx2d.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(0.5, '#5cc8ff');
    grad.addColorStop(1, '#e5b85c');
    ctx2d.strokeStyle = grad;
    ctx2d.lineWidth = 2.4;

    if (liveEnergy > 0.25 && displayBuf) {
      for (let x = 0; x < w; x += 2) {
        const idx = Math.min(displayBuf.length - 1, Math.floor((x / w) * displayBuf.length));
        const y = h * 0.5 + clamp(displayBuf[idx] * h * 0.42, -h * 0.44, h * 0.44);
        if (x === 0) ctx2d.moveTo(x, y);
        else ctx2d.lineTo(x, y);
      }
    } else {
      for (let x = 0; x <= w; x += 4) {
        const y = h * 0.5 + Math.sin(x * 0.02 + phase) * 14 * Math.sin((x / w) * Math.PI);
        if (x === 0) ctx2d.moveTo(x, y);
        else ctx2d.lineTo(x, y);
      }
    }
    ctx2d.stroke();
    ctx2d.restore();
    return liveEnergy;
  }

  function drawScope() {
    scopeRafId = 0;
    if (!shouldRunScopeRaf()) {
      if (!document.hidden) drawScopeFrame();
      return;
    }
    phase += 0.04;
    drawScopeFrame();
    scopeRafId = window.requestAnimationFrame(drawScope);
  }

  function syncScopeLoop() {
    clearInterval(tunerPollTimer);
    tunerPollTimer = 0;
    if (shouldRunScopeRaf()) {
      if (!scopeRafId) scopeRafId = window.requestAnimationFrame(drawScope);
      return;
    }
    stopScopeRaf();
    if (!document.hidden) {
      drawScopeFrame();
      // Keep tuner pitch readout working on a low-rate timer when reduced motion pauses scope RAF
      if (micStream && reducedMotion && !$('panel-tuner').hidden) {
        tunerPollTimer = setInterval(updateTunerFromMic, 120);
      }
    }
  }

  watchReducedMotion((r) => {
    reducedMotion = r;
    syncScopeLoop();
  });

  function suspendAllAudio() {
    metro.transition('idle');
    stopSeq();
    stopTone();
    stopMic();
    stopScopeRaf();
    if (audioCtx && audioCtx.state === 'running') {
      audioCtx.suspend().catch(() => {});
    }
  }

  window.addEventListener('pagehide', suspendAllAudio);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      suspendAllAudio();
    } else {
      syncScopeLoop();
    }
  });

  const presetParams = new URLSearchParams(window.location.search);
  const qBpm = Number(presetParams.get('bpm'));
  if (Number.isFinite(qBpm) && qBpm >= 30 && qBpm <= 240) setBpm(qBpm);
  const qSig = Number(presetParams.get('sig'));
  if ([2, 3, 4, 6].includes(qSig)) { beatsPerBar = qSig; sigSelect.value = String(qSig); }
  const qWave = presetParams.get('wave');
  if (['triangle', 'sine', 'sawtooth', 'square'].includes(qWave)) waveSelect.value = qWave;
  const qHz = Number(presetParams.get('hz'));
  if (Number.isFinite(qHz) && qHz >= 80 && qHz <= 2000) setToneHz(Math.round(qHz));

  $('btn-share-preset')?.addEventListener('click', async () => {
    const shareUrl = new URL(window.location.href);
    shareUrl.searchParams.set('bpm', String(bpm));
    shareUrl.searchParams.set('sig', String(beatsPerBar));
    shareUrl.searchParams.set('wave', waveSelect.value);
    shareUrl.searchParams.set('hz', String(Number(toneRange.value) || 440));
    window.history.replaceState(null, '', shareUrl.search);
    const res = await shareContent({
      title: `星音台预设 · ${bpm} BPM`,
      text: `${bpm} BPM (${formatTimeSignature(beatsPerBar)}) · ${Number(toneRange.value) || 440} Hz`,
      url: shareUrl.href,
    });
    if (res === 'shared') showToast('已调起系统分享');
    else if (res === 'copied') showToast('已复制星音台预设链接');
  });

  renderBeatOrbs();
  registerServiceWorker();
  drawScopeFrame();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
