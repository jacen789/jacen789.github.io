/**
 * Focus Pulse — UI controller, real-time concentric audio visualizer,
 * 6-channel mixer console, scene presets, task checklist, Wake Lock, and PWA SW registration.
 * Guarded safely for Node.js module imports.
 */

import {
  CHANNELS,
  CHANNEL_IDS,
  PRESETS,
  STORAGE_KEY,
  TIMER_MODES,
  FocusTimer,
  clamp,
  clampDurationMinutes,
  createDefaultStats,
  findMatchingPresetId,
  getDateKey,
  normalizeChannelLevels,
  normalizeStatsForDate,
  recordCompletedSession,
} from './timer.js';
import { SoundscapeEngine } from './soundscape.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_RADIUS = 126;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const BASE_TITLE = '专注声景 · FOCUS PULSE — 离线白噪音混音与专注计时';

const CHANNEL_ICON_PATHS = Object.freeze({
  rain: [
    'M7 14a4 4 0 0 1 .4-7.98A5.5 5.5 0 0 1 18 7.5a3.5 3.5 0 0 1-.2 6.5H7Z',
    'M8.5 17.5 7.5 20.5',
    'M12.5 17.5 11.5 20.5',
    'M16.5 17.5 15.5 20.5',
  ],
  wind: [
    'M3 8h11a2.5 2.5 0 1 0-2.5-2.5',
    'M3 12h15a2.5 2.5 0 1 1-2.5 2.5',
    'M3 16h8a2 2 0 1 1-2 2',
  ],
  fire: [
    'M12 2.5c2.2 3.1 6 5.9 6 10.2a6 6 0 1 1-12 0c0-2.6 1.2-4.7 2.8-6.4.2 1.8 1.2 2.7 2.2 2.7 0-2.5.4-4.5 1-6.5Z',
    'M12 19a2.5 2.5 0 0 0 2.5-2.5c0-1.5-1.1-2.6-2.5-3.8-1.4 1.2-2.5 2.3-2.5 3.8A2.5 2.5 0 0 0 12 19Z',
  ],
  ocean: [
    'M2.5 10c2 0 2.5-2 4.5-2s2.5 2 4.5 2 2.5-2 4.5-2 2.5 2 5.5 2',
    'M2.5 15c2 0 2.5-2 4.5-2s2.5 2 4.5 2 2.5-2 4.5-2 2.5 2 5.5 2',
    'M5 19.5c2 0 2.5-1.5 4.5-1.5s2.5 1.5 4.5 1.5 2.5-1.5 5-1.5',
  ],
  cabin: [
    'M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9Z',
    'M12 7.5a4.5 4.5 0 1 0 4.5 4.5A4.5 4.5 0 0 0 12 7.5Z',
    'M12 3v3',
    'M12 18v3',
    'M3 12h3',
    'M18 12h3',
  ],
  chime: [
    'M4 11h16',
    'M5.5 11a6.5 6.5 0 0 0 13 0',
    'M9 19.5h6',
    'M15.5 5.5 19 8',
  ],
});

function createSvgIcon(paths, { viewBox = '0 0 24 24' } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

function createSpeakerIcon(muted) {
  const paths = muted
    ? ['M11 5 6 9H2v6h4l5 4Z', 'm16 9 6 6', 'm22 9-6 6']
    : ['M11 5 6 9H2v6h4l5 4Z', 'M15.5 8.5a5 5 0 0 1 0 7', 'M19 5.5a9 9 0 0 1 0 13'];
  return createSvgIcon(paths);
}

function createTrashIcon() {
  return createSvgIcon([
    'M3 6h18',
    'M8 6V4h8v2',
    'M6 6l1 14h10l1-14',
    'M10 11v5',
    'M14 11v5',
  ]);
}

function syncRangeCssVars(slider) {
  slider.style.setProperty('--attr-min', slider.min || '0');
  slider.style.setProperty('--attr-max', slider.max || '100');
  slider.style.setProperty('--control-value', slider.value);
  slider.setAttribute('aria-valuetext', `${slider.value}%`);
}

function loadPersistedState() {
  const today = getDateKey();
  const fallback = {
    stats: createDefaultStats(today),
    tasks: [],
    activeTaskId: null,
    modeId: 'pomodoro',
    customFocusMinutes: 30,
    customBreakMinutes: 5,
    linkAudio: true,
    masterVolume: 0.78,
    channelLevels: { ...PRESETS[0].levels },
    channelMuted: Object.fromEntries(CHANNEL_IDS.map((id) => [id, false])),
  };

  if (typeof localStorage === 'undefined') return fallback;

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;

    const validMode = TIMER_MODES.some((m) => m.id === parsed.modeId) ? parsed.modeId : 'pomodoro';
    const tasks = Array.isArray(parsed.tasks)
      ? parsed.tasks
          .filter((t) => t && typeof t.id === 'string' && typeof t.title === 'string' && t.title.trim())
          .slice(0, 60)
          .map((t) => ({ id: t.id, title: t.title.trim().slice(0, 80), done: Boolean(t.done) }))
      : [];
    const activeTaskId = tasks.some((t) => t.id === parsed.activeTaskId && !t.done)
      ? parsed.activeTaskId
      : null;

    const channelMuted = Object.fromEntries(
      CHANNEL_IDS.map((id) => [id, Boolean(parsed.channelMuted?.[id])])
    );

    return {
      stats: normalizeStatsForDate(parsed.stats, today),
      tasks,
      activeTaskId,
      modeId: validMode,
      customFocusMinutes: clampDurationMinutes(parsed.customFocusMinutes, { min: 1, max: 180, fallback: 30 }),
      customBreakMinutes: clampDurationMinutes(parsed.customBreakMinutes, { min: 1, max: 60, fallback: 5 }),
      linkAudio: parsed.linkAudio !== false,
      masterVolume: clamp(parsed.masterVolume ?? 0.78, 0, 1),
      channelLevels: normalizeChannelLevels(parsed.channelLevels || PRESETS[0].levels),
      channelMuted,
    };
  } catch {
    return fallback;
  }
}

function savePersistedState(state) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore private mode / quota errors silently
  }
}

function makeTaskId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/**
 * Boot the Focus Pulse application inside a browser document.
 */
export function bootFocusPulse() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;

  const state = loadPersistedState();

  // DOM References
  const dom = {
    timerPanel: document.getElementById('fp-timer-panel'),
    phaseBadge: document.getElementById('fp-phase-badge'),
    modeBar: document.getElementById('fp-mode-bar'),
    customForm: document.getElementById('fp-custom-form'),
    customFocusInput: document.getElementById('input-custom-focus'),
    customBreakInput: document.getElementById('input-custom-break'),
    visualizer: document.getElementById('fp-visualizer'),
    ringArc: document.getElementById('fp-ring-arc'),
    dialState: document.getElementById('fp-dial-state'),
    clock: document.getElementById('fp-clock'),
    activeTaskPill: document.getElementById('fp-active-task'),
    activeTaskText: document.getElementById('fp-active-task-text'),
    btnTimerReset: document.getElementById('btn-timer-reset'),
    btnTimerToggle: document.getElementById('btn-timer-toggle'),
    iconTimerPlay: document.getElementById('icon-timer-play'),
    iconTimerPause: document.getElementById('icon-timer-pause'),
    labelTimerToggle: document.getElementById('label-timer-toggle'),
    btnTimerSkip: document.getElementById('btn-timer-skip'),
    btnLinkAudio: document.getElementById('btn-link-audio'),
    btnWakeLock: document.getElementById('btn-wake-lock'),
    wakeLockLabel: document.getElementById('wake-lock-label'),
    statTodaySessions: document.getElementById('stat-today-sessions'),
    statTodayMinutes: document.getElementById('stat-today-minutes'),
    statStreakDays: document.getElementById('stat-streak-days'),
    statTotalSummary: document.getElementById('stat-total-summary'),
    taskForm: document.getElementById('fp-task-form'),
    taskInput: document.getElementById('input-task'),
    taskList: document.getElementById('fp-task-list'),
    taskEmpty: document.getElementById('fp-task-empty'),
    taskSummary: document.getElementById('fp-task-summary'),
    btnClearDone: document.getElementById('btn-clear-done'),
    sceneSubtitle: document.getElementById('fp-scene-subtitle'),
    btnAudioToggle: document.getElementById('btn-audio-toggle'),
    labelAudioToggle: document.getElementById('label-audio-toggle'),
    sliderMaster: document.getElementById('slider-master'),
    outputMaster: document.getElementById('output-master'),
    presetIndicator: document.getElementById('fp-preset-indicator'),
    presetsGrid: document.getElementById('fp-presets-grid'),
    channelsList: document.getElementById('fp-channels-list'),
    btnTestBowl: document.getElementById('btn-test-bowl'),
    liveRegion: document.getElementById('fp-live-region'),
  };

  if (!dom.timerPanel || !dom.visualizer) return null;

  const engine = new SoundscapeEngine({
    initialLevels: state.channelLevels,
    masterVolume: state.masterVolume,
  });
  for (const id of CHANNEL_IDS) {
    engine.setChannelMuted(id, state.channelMuted[id]);
  }

  let wakeLockEnabled = false;
  let wakeLockSentinel = null;
  let audioStartedByTimer = false;
  let timerIntervalId = null;
  let liveTimer = null;

  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false, addEventListener: null };

  const announce = (msg) => {
    if (!dom.liveRegion) return;
    dom.liveRegion.textContent = '';
    if (liveTimer) clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      dom.liveRegion.textContent = msg;
    }, 35);
  };

  const persist = () => {
    state.channelLevels = { ...engine.levels };
    state.channelMuted = { ...engine.muted };
    state.masterVolume = engine.masterVolume;
    savePersistedState(state);
  };

  // ==================== Timer Setup ====================
  const initialMode = TIMER_MODES.find((m) => m.id === state.modeId) || TIMER_MODES[0];
  const timer = new FocusTimer({
    modeId: initialMode.id,
    focusMinutes: initialMode.id === 'custom' ? state.customFocusMinutes : initialMode.focusMinutes,
    breakMinutes: initialMode.id === 'custom' ? state.customBreakMinutes : initialMode.breakMinutes,
    autoSwitch: true,
    onTick: (snap) => renderTimer(snap),
    onStateChange: (snap) => {
      renderTimer(snap);
      syncTimerLoop();
    },
    onPhaseComplete: (evt) => {
      engine.playCompletionChime(evt.completedPhase);
      if (evt.completedPhase === 'focus') {
        state.stats = recordCompletedSession(state.stats, evt.completedMinutes, getDateKey());
        persist();
        renderStats();
        announce(`已完成一轮 ${evt.completedMinutes} 分钟专注，现已进入休息阶段。`);
      } else {
        announce('休息结束，已自动进入下一轮专注计时。');
      }
      if (reducedMotionQuery.matches) {
        drawVisualizerFrame(performance.now());
      }
    },
  });

  function syncTimerLoop() {
    if (timer.status === 'running') {
      if (timerIntervalId === null) {
        timerIntervalId = setInterval(() => {
          timer.tick(Date.now());
        }, 250);
      }
    } else if (timerIntervalId !== null) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
  }

  function updateDocumentTitle(snap) {
    if (snap.status === 'running') {
      const tag = snap.phase === 'focus' ? '专注中' : '休息中';
      document.title = `${snap.formatted} · ${tag} — 专注声景`;
    } else if (snap.status === 'paused') {
      document.title = `${snap.formatted} · 已暂停 — 专注声景`;
    } else {
      document.title = BASE_TITLE;
    }
  }

  function renderTimer(snap) {
    dom.timerPanel.dataset.phase = snap.phase;
    dom.timerPanel.dataset.status = snap.status;
    dom.clock.textContent = snap.formatted;

    const isFocus = snap.phase === 'focus';
    dom.phaseBadge.textContent = isFocus ? '专注模式' : '短休恢复';

    if (snap.status === 'running') {
      dom.dialState.textContent = isFocus ? '专注进行中 · FOCUS' : '呼吸休整中 · BREAK';
      dom.labelTimerToggle.textContent = isFocus ? '暂停专注' : '暂停休息';
      dom.iconTimerPlay.hidden = true;
      dom.iconTimerPause.hidden = false;
    } else if (snap.status === 'paused') {
      dom.dialState.textContent = isFocus ? '已暂停 · PAUSED' : '休息暂停 · PAUSED';
      dom.labelTimerToggle.textContent = isFocus ? '继续专注' : '继续休息';
      dom.iconTimerPlay.hidden = false;
      dom.iconTimerPause.hidden = true;
    } else {
      dom.dialState.textContent = isFocus ? '准备就绪 · FOCUS' : '准备休息 · BREAK';
      dom.labelTimerToggle.textContent = isFocus ? '开始专注' : '开始休息';
      dom.iconTimerPlay.hidden = false;
      dom.iconTimerPause.hidden = true;
    }

    const offset = RING_CIRCUMFERENCE * (1 - snap.progress);
    dom.ringArc.style.strokeDasharray = `${RING_CIRCUMFERENCE.toFixed(2)}`;
    dom.ringArc.style.strokeDashoffset = `${offset.toFixed(2)}`;

    updateDocumentTitle(snap);
  }

  // ==================== Stats Rendering ====================
  function renderStats() {
    state.stats = normalizeStatsForDate(state.stats, getDateKey());
    dom.statTodaySessions.textContent = String(state.stats.todaySessions);
    dom.statTodayMinutes.textContent = String(state.stats.todayMinutes);
    dom.statStreakDays.textContent = String(state.stats.streakDays);
    dom.statTotalSummary.textContent = `累计 ${state.stats.totalSessions} 轮 · ${state.stats.totalMinutes} 分钟`;
  }

  // ==================== Mode Buttons ====================
  const modeButtons = new Map();

  function buildModeBar() {
    const frag = document.createDocumentFragment();
    for (const mode of TIMER_MODES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fp-mode-btn';
      btn.dataset.modeId = mode.id;
      btn.setAttribute('aria-pressed', String(state.modeId === mode.id));

      const nameEl = document.createElement('span');
      nameEl.className = 'fp-mode-name';
      nameEl.textContent = mode.name;

      const ratioEl = document.createElement('span');
      ratioEl.className = 'fp-mode-ratio';
      ratioEl.textContent = mode.id === 'custom'
        ? `${state.customFocusMinutes}/${state.customBreakMinutes}`
        : mode.ratio;

      btn.append(nameEl, ratioEl);
      btn.addEventListener('click', () => selectTimerMode(mode.id));
      modeButtons.set(mode.id, { btn, ratioEl });
      frag.appendChild(btn);
    }
    dom.modeBar.replaceChildren(frag);
    dom.customForm.hidden = state.modeId !== 'custom';
    dom.customFocusInput.value = String(state.customFocusMinutes);
    dom.customBreakInput.value = String(state.customBreakMinutes);
  }

  function selectTimerMode(modeId) {
    state.modeId = modeId;
    timer.setMode(modeId, {
      focusMinutes: state.customFocusMinutes,
      breakMinutes: state.customBreakMinutes,
    });
    for (const [id, entry] of modeButtons.entries()) {
      entry.btn.setAttribute('aria-pressed', String(id === modeId));
    }
    dom.customForm.hidden = modeId !== 'custom';
    persist();
    const m = TIMER_MODES.find((item) => item.id === modeId);
    if (m) announce(`已切换计时模式：${m.name}`);
  }

  dom.customForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const focusMin = clampDurationMinutes(dom.customFocusInput.value, { min: 1, max: 180, fallback: 30 });
    const breakMin = clampDurationMinutes(dom.customBreakInput.value, { min: 1, max: 60, fallback: 5 });
    state.customFocusMinutes = focusMin;
    state.customBreakMinutes = breakMin;
    dom.customFocusInput.value = String(focusMin);
    dom.customBreakInput.value = String(breakMin);
    timer.setCustomDurations(focusMin, breakMin);
    const customEntry = modeButtons.get('custom');
    if (customEntry) customEntry.ratioEl.textContent = `${focusMin}/${breakMin}`;
    persist();
    announce(`已应用自定义时长：专注 ${focusMin} 分钟，休息 ${breakMin} 分钟`);
  });

  // ==================== Timer Transport Actions ====================
  async function handleTimerToggle() {
    if (timer.status === 'running') {
      timer.pause(Date.now());
      if (state.linkAudio && engine.isPlaying && audioStartedByTimer) {
        engine.pause();
        audioStartedByTimer = false;
        renderAudioStatus();
      }
      announce('计时已暂停');
      return;
    }

    timer.start(Date.now());
    if (state.linkAudio && !engine.isPlaying) {
      if (!engine.hasAudibleChannel()) {
        engine.applyPreset(PRESETS[0].levels);
        syncMixerUiFromEngine();
      }
      const ok = await engine.play();
      if (ok) {
        audioStartedByTimer = true;
        renderAudioStatus();
      }
    }
    announce(timer.phase === 'focus' ? '专注计时已开始' : '休息计时已开始');
  }

  function handleTimerReset() {
    timer.reset();
    if (state.linkAudio && engine.isPlaying && audioStartedByTimer) {
      engine.pause();
      audioStartedByTimer = false;
      renderAudioStatus();
    }
    announce('计时已重置');
  }

  function handleTimerSkip() {
    timer.skipPhase(Date.now(), { keepRunning: false });
    announce(timer.phase === 'focus' ? '已切换至专注阶段' : '已切换至短休阶段');
  }

  dom.btnTimerToggle.addEventListener('click', handleTimerToggle);
  dom.btnTimerReset.addEventListener('click', handleTimerReset);
  dom.btnTimerSkip.addEventListener('click', handleTimerSkip);

  // ==================== Link Audio & Wake Lock ====================
  function renderLinkAudioButton() {
    dom.btnLinkAudio.setAttribute('aria-pressed', String(state.linkAudio));
  }

  dom.btnLinkAudio.addEventListener('click', () => {
    state.linkAudio = !state.linkAudio;
    if (!state.linkAudio) audioStartedByTimer = false;
    renderLinkAudioButton();
    persist();
    announce(state.linkAudio ? '已开启计时联动声景' : '已关闭计时联动声景');
  });

  const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  async function acquireWakeLock() {
    if (!wakeLockSupported) return false;
    try {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
        if (!wakeLockEnabled) renderWakeLockButton();
      });
      return true;
    } catch {
      wakeLockSentinel = null;
      return false;
    }
  }

  async function releaseWakeLock() {
    if (wakeLockSentinel) {
      try {
        await wakeLockSentinel.release();
      } catch {
        // Ignore release error
      }
      wakeLockSentinel = null;
    }
  }

  function renderWakeLockButton() {
    if (!wakeLockSupported) {
      dom.btnWakeLock.setAttribute('aria-pressed', 'false');
      dom.btnWakeLock.setAttribute('aria-disabled', 'true');
      dom.wakeLockLabel.textContent = '常亮不可用';
      return;
    }
    dom.btnWakeLock.setAttribute('aria-pressed', String(wakeLockEnabled));
    dom.wakeLockLabel.textContent = wakeLockEnabled ? '屏幕已常亮' : '屏幕常亮';
  }

  dom.btnWakeLock.addEventListener('click', async () => {
    if (!wakeLockSupported) {
      announce('当前浏览器不支持屏幕常亮接口');
      return;
    }
    if (wakeLockEnabled) {
      wakeLockEnabled = false;
      await releaseWakeLock();
      renderWakeLockButton();
      announce('已关闭屏幕常亮');
    } else {
      const ok = await acquireWakeLock();
      wakeLockEnabled = ok;
      renderWakeLockButton();
      announce(ok ? '已开启屏幕常亮' : '无法申请屏幕常亮权限');
    }
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') {
      if (timer.status === 'running') {
        timer.tick(Date.now());
      }
      if (wakeLockEnabled && !wakeLockSentinel) {
        await acquireWakeLock();
        renderWakeLockButton();
      }
    }
  });

  // ==================== Soundscape Presets & 6-Channel Mixer ====================
  const presetButtons = new Map();
  const channelRefs = new Map();

  function renderAudioStatus() {
    const playing = engine.isPlaying;
    dom.btnAudioToggle.classList.toggle('is-playing', playing);
    dom.labelAudioToggle.textContent = playing ? '暂停声景' : '开启声景';

    const activeCount = CHANNEL_IDS.filter((id) => !engine.muted[id] && engine.levels[id] > 0.01).length;
    const matchedId = findMatchingPresetId(engine.levels);
    const matchedPreset = PRESETS.find((p) => p.id === matchedId);
    const sceneLabel = matchedPreset ? matchedPreset.name : '自定义混音';

    dom.presetIndicator.textContent = matchedPreset ? `预设：${matchedPreset.name}` : '当前：自定义混音';
    dom.sceneSubtitle.textContent = `${sceneLabel} · ${activeCount} 通道激活${playing ? ' · 播放中' : ''}`;

    for (const [id, btn] of presetButtons.entries()) {
      btn.setAttribute('aria-pressed', String(id === matchedId));
    }

    if (reducedMotionQuery.matches) {
      if (playing) {
        startVisualizerLoop();
      } else {
        drawVisualizerFrame(performance.now());
      }
    }
  }

  function syncMasterSlider() {
    const pct = Math.round(engine.masterVolume * 100);
    dom.sliderMaster.value = String(pct);
    dom.outputMaster.textContent = `${pct}%`;
    syncRangeCssVars(dom.sliderMaster);
  }

  function syncChannelUi(id) {
    const ref = channelRefs.get(id);
    if (!ref) return;
    const pct = Math.round((engine.levels[id] ?? 0) * 100);
    const isMuted = Boolean(engine.muted[id]);
    const isActive = !isMuted && pct > 0;

    ref.slider.value = String(pct);
    syncRangeCssVars(ref.slider);
    ref.pct.textContent = `${pct}%`;
    ref.strip.classList.toggle('is-active', isActive);
    ref.strip.classList.toggle('is-muted', isMuted);

    ref.muteBtn.setAttribute('aria-pressed', String(isMuted));
    ref.muteBtn.setAttribute('aria-label', `${isMuted ? '取消静音' : '静音'} ${ref.channel.name}`);
    ref.muteBtn.replaceChildren(createSpeakerIcon(isMuted));
  }

  function syncMixerUiFromEngine() {
    syncMasterSlider();
    for (const id of CHANNEL_IDS) {
      syncChannelUi(id);
    }
    renderAudioStatus();
  }

  function buildPresetsGrid() {
    const frag = document.createDocumentFragment();
    for (const preset of PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fp-preset-btn';
      btn.dataset.presetId = preset.id;
      btn.title = preset.subtitle;
      btn.setAttribute('aria-pressed', 'false');

      const name = document.createElement('span');
      name.className = 'fp-preset-name';
      name.textContent = preset.name;

      const dots = document.createElement('span');
      dots.className = 'fp-preset-dots';
      dots.setAttribute('aria-hidden', 'true');
      const activeChannels = CHANNEL_IDS.filter((id) => (preset.levels[id] ?? 0) > 0);
      for (let i = 0; i < activeChannels.length; i++) {
        const dot = document.createElement('span');
        dot.className = 'fp-preset-dot';
        dots.appendChild(dot);
      }

      btn.append(name, dots);
      btn.addEventListener('click', async () => {
        engine.applyPreset(preset.levels);
        if (!engine.isPlaying) {
          audioStartedByTimer = false;
          await engine.play();
        }
        syncMixerUiFromEngine();
        persist();
        announce(`已切换声景预设：${preset.name}`);
      });

      presetButtons.set(preset.id, btn);
      frag.appendChild(btn);
    }
    dom.presetsGrid.replaceChildren(frag);
  }

  function buildChannelsList() {
    const frag = document.createDocumentFragment();
    for (const ch of CHANNELS) {
      const strip = document.createElement('div');
      strip.className = 'fp-channel-strip';
      strip.dataset.channel = ch.id;
      strip.dataset.accent = ch.accent;

      const iconBox = document.createElement('div');
      iconBox.className = 'fp-channel-icon';
      iconBox.appendChild(createSvgIcon(CHANNEL_ICON_PATHS[ch.id] || []));

      const info = document.createElement('div');
      info.className = 'fp-channel-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'fp-channel-title-row';

      const sliderId = `slider-ch-${ch.id}`;
      const label = document.createElement('label');
      label.className = 'fp-channel-name';
      label.htmlFor = sliderId;
      label.textContent = ch.name;

      const desc = document.createElement('span');
      desc.className = 'fp-channel-desc';
      desc.textContent = ch.desc;

      titleRow.append(label, desc);

      const meterTrack = document.createElement('div');
      meterTrack.className = 'fp-meter-track';
      meterTrack.setAttribute('aria-hidden', 'true');

      const meterFill = document.createElement('div');
      meterFill.className = 'fp-meter-fill';
      meterTrack.appendChild(meterFill);

      info.append(titleRow, meterTrack);

      const actions = document.createElement('div');
      actions.className = 'fp-channel-actions';

      const pct = document.createElement('output');
      pct.className = 'fp-channel-pct fp-mono';
      pct.htmlFor = sliderId;
      pct.textContent = '0%';

      const muteBtn = document.createElement('button');
      muteBtn.type = 'button';
      muteBtn.className = 'fp-mute-btn';
      muteBtn.setAttribute('aria-pressed', 'false');
      muteBtn.appendChild(createSpeakerIcon(false));

      muteBtn.addEventListener('click', () => {
        const nextMuted = !engine.muted[ch.id];
        engine.setChannelMuted(ch.id, nextMuted);
        syncChannelUi(ch.id);
        renderAudioStatus();
        persist();
        announce(`${ch.name}${nextMuted ? '已静音' : '已恢复'}`);
      });

      actions.append(pct, muteBtn);

      const sliderWrap = document.createElement('div');
      sliderWrap.className = 'fp-channel-slider-wrap';

      const slider = document.createElement('input');
      slider.id = sliderId;
      slider.type = 'range';
      slider.min = '0';
      slider.max = '100';
      slider.step = '1';
      slider.className = `fp-range fp-range--${ch.accent}`;
      slider.value = String(Math.round((engine.levels[ch.id] ?? 0) * 100));

      slider.addEventListener('input', async () => {
        const nextLevel = Number(slider.value) / 100;
        engine.setChannelLevel(ch.id, nextLevel);
        // If user raises a channel while paused, keep responsive without forcing unintended start unless desired
        syncChannelUi(ch.id);
        renderAudioStatus();
        persist();
      });

      sliderWrap.appendChild(slider);
      strip.append(iconBox, info, actions, sliderWrap);

      channelRefs.set(ch.id, {
        channel: ch,
        strip,
        slider,
        pct,
        muteBtn,
        meterFill,
        smoothMeter: 0,
      });

      frag.appendChild(strip);
    }
    dom.channelsList.replaceChildren(frag);
  }

  dom.sliderMaster.addEventListener('input', () => {
    const val = Number(dom.sliderMaster.value) / 100;
    engine.setMasterVolume(val);
    syncMasterSlider();
    persist();
  });

  async function handleAudioToggle() {
    if (engine.isPlaying) {
      audioStartedByTimer = false;
      engine.pause();
      renderAudioStatus();
      announce('声景已暂停');
      return;
    }

    if (!engine.hasAudibleChannel()) {
      engine.applyPreset(PRESETS[0].levels);
      syncMixerUiFromEngine();
      persist();
    }
    audioStartedByTimer = false;
    const ok = await engine.play();
    renderAudioStatus();
    announce(ok ? '声景已开启' : '浏览器限制了音频自动播放，请再次点击');
  }

  dom.btnAudioToggle.addEventListener('click', handleAudioToggle);

  dom.btnTestBowl.addEventListener('click', async () => {
    await engine.playCompletionChime('focus');
    announce('已播放颂钵提示音');
  });

  // ==================== Focus Task Checklist ====================
  function renderActiveTaskPill() {
    const active = state.tasks.find((t) => t.id === state.activeTaskId && !t.done)
      || state.tasks.find((t) => !t.done)
      || null;

    if (active) {
      if (state.activeTaskId !== active.id) {
        state.activeTaskId = active.id;
      }
      dom.activeTaskPill.classList.add('is-pinned');
      dom.activeTaskText.textContent = active.title;
    } else {
      state.activeTaskId = null;
      dom.activeTaskPill.classList.remove('is-pinned');
      dom.activeTaskText.textContent = '选择或添加一项本次专注目标';
    }
  }

  function renderTasks() {
    const total = state.tasks.length;
    const doneCount = state.tasks.filter((t) => t.done).length;
    dom.taskSummary.textContent = `${doneCount} / ${total}`;
    dom.btnClearDone.hidden = doneCount === 0;
    dom.taskEmpty.hidden = total > 0;

    renderActiveTaskPill();

    const frag = document.createDocumentFragment();
    for (const task of state.tasks) {
      const li = document.createElement('li');
      const isPinned = !task.done && task.id === state.activeTaskId;
      li.className = 'fp-task-item';
      if (task.done) li.classList.add('is-done');
      if (isPinned) li.classList.add('is-active');

      const checkLabel = document.createElement('label');
      checkLabel.className = 'fp-task-check-label';
      checkLabel.title = task.done ? '标记为未完成' : '标记为已完成';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'fp-task-checkbox';
      checkbox.checked = task.done;
      checkbox.setAttribute('aria-label', `${task.done ? '取消完成' : '完成任务'} ${task.title}`);
      checkbox.addEventListener('change', () => {
        task.done = checkbox.checked;
        if (task.done) {
          engine.playTaskCheckChime();
          if (state.activeTaskId === task.id) {
            state.activeTaskId = null;
          }
          announce(`已完成任务：${task.title}`);
        } else {
          state.activeTaskId = task.id;
        }
        persist();
        renderTasks();
      });
      checkLabel.appendChild(checkbox);

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'fp-task-select';
      selectBtn.title = task.done ? task.title : '设为当前专注目标';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'fp-task-title';
      titleSpan.textContent = task.title;
      selectBtn.appendChild(titleSpan);

      if (isPinned) {
        const pin = document.createElement('span');
        pin.className = 'fp-task-pin';
        pin.textContent = '当前目标';
        selectBtn.appendChild(pin);
      }

      selectBtn.addEventListener('click', () => {
        if (task.done) return;
        state.activeTaskId = task.id;
        persist();
        renderTasks();
        announce(`已设为当前目标：${task.title}`);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'fp-task-delete';
      delBtn.setAttribute('aria-label', `删除任务 ${task.title}`);
      delBtn.title = '删除任务';
      delBtn.appendChild(createTrashIcon());
      delBtn.addEventListener('click', () => {
        state.tasks = state.tasks.filter((item) => item.id !== task.id);
        if (state.activeTaskId === task.id) state.activeTaskId = null;
        persist();
        renderTasks();
        announce(`已删除任务：${task.title}`);
      });

      li.append(checkLabel, selectBtn, delBtn);
      frag.appendChild(li);
    }

    dom.taskList.replaceChildren(frag);
  }

  dom.taskForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = dom.taskInput.value.trim().slice(0, 80);
    if (!title) return;
    const nextTask = { id: makeTaskId(), title, done: false };
    state.tasks.unshift(nextTask);
    state.activeTaskId = nextTask.id;
    dom.taskInput.value = '';
    persist();
    renderTasks();
    announce(`已添加专注任务：${title}`);
  });

  dom.btnClearDone.addEventListener('click', () => {
    state.tasks = state.tasks.filter((t) => !t.done);
    persist();
    renderTasks();
    announce('已清理完成事项');
  });

  // ==================== Real-Time Concentric Acoustic Visualizer ====================
  const canvas = dom.visualizer;
  const ctx2d = canvas.getContext('2d');
  const freqData = new Uint8Array(128);
  const waveData = new Uint8Array(256);
  let smoothBass = 0;
  let smoothMid = 0;
  let smoothHigh = 0;
  let animFrameId = null;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const size = Math.max(240, Math.round(rect.width || 348));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetPx = Math.round(size * dpr);
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }
  }

  function updateChannelMeters() {
    const meters = engine.sampleChannelMeters();
    for (const id of CHANNEL_IDS) {
      const ref = channelRefs.get(id);
      if (!ref) continue;
      const target = meters[id] || 0;
      const rate = target > ref.smoothMeter ? 0.34 : 0.14;
      ref.smoothMeter = ref.smoothMeter + (target - ref.smoothMeter) * rate;
      if (ref.smoothMeter < 0.004) ref.smoothMeter = 0;
      ref.meterFill.style.transform = `scaleX(${clamp(ref.smoothMeter, 0, 1).toFixed(3)})`;
    }
  }

  function drawVisualizerFrame(nowMs) {
    if (!ctx2d) return;
    resizeCanvas();

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minDim = Math.min(w, h);
    const dpr = w / Math.max(1, canvas.getBoundingClientRect().width || 348);

    ctx2d.clearRect(0, 0, w, h);

    const reduced = reducedMotionQuery.matches;
    const isBreak = timer.phase === 'break';
    const isAudioLive = engine.isPlaying && engine.sampleMasterAnalyser(freqData, waveData);

    let targetBass = 0;
    let targetMid = 0;
    let targetHigh = 0;

    if (isAudioLive) {
      let bSum = 0;
      for (let i = 1; i < 10; i++) bSum += freqData[i];
      targetBass = bSum / (9 * 255);

      let mSum = 0;
      for (let i = 10; i < 42; i++) mSum += freqData[i];
      targetMid = mSum / (32 * 255);

      let hSum = 0;
      for (let i = 42; i < 96; i++) hSum += freqData[i];
      targetHigh = hSum / (54 * 255);
    }

    smoothBass += (targetBass - smoothBass) * 0.14;
    smoothMid += (targetMid - smoothMid) * 0.14;
    smoothHigh += (targetHigh - smoothHigh) * 0.14;

    const t = reduced ? 0 : nowMs * 0.001;
    const breath = reduced ? 0 : Math.sin(t * 0.85) * 0.5 + 0.5;

    // 1. Atmospheric central radial aura
    const coreRgb = isBreak ? '45, 212, 191' : '244, 195, 117';
    const outerRgb = isBreak ? '131, 206, 255' : '131, 206, 255';
    const auraR = minDim * (0.44 + smoothBass * 0.05 + breath * 0.015);
    const aura = ctx2d.createRadialGradient(cx, cy, minDim * 0.14, cx, cy, auraR);
    aura.addColorStop(0, `rgba(${coreRgb}, ${(0.11 + smoothBass * 0.16).toFixed(3)})`);
    aura.addColorStop(0.56, `rgba(${outerRgb}, ${(0.06 + smoothMid * 0.11).toFixed(3)})`);
    aura.addColorStop(1, 'rgba(10, 14, 20, 0)');
    ctx2d.fillStyle = aura;
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, auraR, 0, Math.PI * 2);
    ctx2d.fill();

    // 2. Outer ice-blue concentric acoustic ripple rings
    const outerRingCount = 3;
    for (let ring = 0; ring < outerRingCount; ring++) {
      const baseR = minDim * (0.39 + ring * 0.036);
      const energy = ring === 0 ? smoothBass : ring === 1 ? smoothMid : smoothHigh;
      const alpha = (0.12 + energy * 0.34 + (isAudioLive ? 0.08 : 0)) * (1 - ring * 0.22);

      ctx2d.beginPath();
      const segments = 96;
      for (let i = 0; i <= segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        let mod = 0;
        if (isAudioLive && !reduced) {
          const bin = Math.min(95, Math.floor((i / segments) * 48) + ring * 10);
          const amp = (freqData[bin] / 255) * minDim * (0.022 - ring * 0.004);
          mod = amp * Math.sin(angle * (3 + ring) + t * (0.8 - ring * 0.2));
        } else if (!reduced) {
          mod = Math.sin(angle * (2 + ring) + t * (0.5 + ring * 0.18)) * minDim * 0.0045;
        }
        const r = baseR + mod + breath * minDim * 0.006;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx2d.moveTo(x, y);
        else ctx2d.lineTo(x, y);
      }
      ctx2d.closePath();
      ctx2d.strokeStyle = `rgba(${outerRgb}, ${clamp(alpha, 0.05, 0.65).toFixed(3)})`;
      ctx2d.lineWidth = (1.35 - ring * 0.25) * dpr;
      ctx2d.stroke();
    }

    // 3. Inner luminous brass-gold (or teal in break) harmonic filaments
    const innerRingCount = 4;
    for (let k = 0; k < innerRingCount; k++) {
      const rBase = minDim * (0.292 + k * 0.013);
      const alpha = (0.14 + smoothBass * 0.28 + (timer.status === 'running' ? 0.1 : 0)) * (1 - k * 0.14);

      ctx2d.beginPath();
      const steps = 112;
      for (let i = 0; i <= steps; i++) {
        const ratio = i / steps;
        const angle = ratio * Math.PI * 2;
        let offset = 0;
        if (isAudioLive && !reduced) {
          const waveSample = (waveData[i % waveData.length] - 128) / 128;
          offset = waveSample * minDim * (0.026 - k * 0.003) + Math.sin(angle * 4 - t * 0.9 + k) * minDim * 0.004;
        } else if (!reduced) {
          offset = Math.sin(angle * 3 - t * 0.65 + k * 0.9) * minDim * (0.004 + breath * 0.003);
        }
        const r = rBase + offset;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx2d.moveTo(x, y);
        else ctx2d.lineTo(x, y);
      }
      ctx2d.closePath();
      ctx2d.strokeStyle = `rgba(${coreRgb}, ${clamp(alpha, 0.08, 0.72).toFixed(3)})`;
      ctx2d.lineWidth = (1.5 - k * 0.22) * dpr;
      ctx2d.stroke();
    }

    updateChannelMeters();
  }

  function startVisualizerLoop() {
    if (animFrameId !== null) return;
    const loop = (nowMs) => {
      drawVisualizerFrame(nowMs);
      if (reducedMotionQuery.matches && !engine.isPlaying) {
        animFrameId = null;
        return;
      }
      animFrameId = requestAnimationFrame(loop);
    };
    animFrameId = requestAnimationFrame(loop);
  }

  // ==================== Global Keyboard Shortcuts ====================
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isEditableElement(document.activeElement)) return;

    if (e.code === 'Space') {
      // Allow native activation when a button/link already has focus
      if (document.activeElement && ['BUTTON', 'A'].includes(document.activeElement.tagName)) {
        return;
      }
      e.preventDefault();
      handleTimerToggle();
    } else if (e.code === 'KeyS') {
      e.preventDefault();
      handleAudioToggle();
    } else if (e.code === 'KeyR') {
      e.preventDefault();
      handleTimerReset();
    }
  });

  // ==================== Service Worker Registration ====================
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Offline SW registration failed or unsupported in current context
      });
    });
  }

  // ==================== Initial Hydration ====================
  buildModeBar();
  buildPresetsGrid();
  buildChannelsList();
  syncMixerUiFromEngine();
  renderStats();
  renderTasks();
  renderLinkAudioButton();
  renderWakeLockButton();
  renderTimer(timer.getSnapshot());
  startVisualizerLoop();

  if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
    reducedMotionQuery.addEventListener('change', () => {
      drawVisualizerFrame(performance.now());
      if (!reducedMotionQuery.matches) startVisualizerLoop();
    });
  }

  window.addEventListener('resize', () => {
    if (reducedMotionQuery.matches) {
      drawVisualizerFrame(performance.now());
    }
  });

  return { timer, engine, state };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootFocusPulse, { once: true });
  } else {
    bootFocusPulse();
  }
}
