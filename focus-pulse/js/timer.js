/**
 * Focus Pulse — Pure zero-DOM timer engine, soundscape presets, and daily stats helpers.
 * Cleanly importable in both browser ES modules and Node.js test runners.
 */

export const STORAGE_KEY = 'focus_pulse_v1';

export const CHANNELS = Object.freeze([
  Object.freeze({
    id: 'rain',
    name: '夜雨敲窗',
    en: 'RAIN',
    desc: '粉噪雨幕 · 窗檐滴落',
    accent: 'ice',
    defaultLevel: 0.55,
  }),
  Object.freeze({
    id: 'wind',
    name: '深林微风',
    en: 'WIND',
    desc: '松林缓风 · 立体扫频',
    accent: 'ice',
    defaultLevel: 0.15,
  }),
  Object.freeze({
    id: 'fire',
    name: '壁炉柴火',
    en: 'FIRE',
    desc: '暖褐底噪 · 火星噼啪',
    accent: 'gold',
    defaultLevel: 0,
  }),
  Object.freeze({
    id: 'ocean',
    name: '深海潮汐',
    en: 'OCEAN',
    desc: '慢速潮涌 · 海岸涌浪',
    accent: 'teal',
    defaultLevel: 0,
  }),
  Object.freeze({
    id: 'cabin',
    name: '星舰舱噪',
    en: 'CABIN',
    desc: '深空舱鸣 · 五度泛音',
    accent: 'gold',
    defaultLevel: 0.40,
  }),
  Object.freeze({
    id: 'chime',
    name: '钵音木鱼',
    en: 'CHIME',
    desc: '颂钵余韵 · 间隔轻叩',
    accent: 'gold',
    defaultLevel: 0,
  }),
]);

export const CHANNEL_IDS = Object.freeze(CHANNELS.map((ch) => ch.id));

export const PRESETS = Object.freeze([
  Object.freeze({
    id: 'deep-code',
    name: '深度编码',
    en: 'DEEP CODE',
    subtitle: '夜雨与低频舱鸣共振，隔绝外界杂讯',
    levels: Object.freeze({
      rain: 0.55,
      wind: 0.15,
      fire: 0,
      ocean: 0,
      cabin: 0.40,
      chime: 0,
    }),
  }),
  Object.freeze({
    id: 'rain-darkroom',
    name: '雨夜暗房',
    en: 'RAIN DARKROOM',
    subtitle: '绵密雨声交织壁炉炭火，适合深夜创作',
    levels: Object.freeze({
      rain: 0.75,
      wind: 0.20,
      fire: 0.45,
      ocean: 0,
      cabin: 0,
      chime: 0,
    }),
  }),
  Object.freeze({
    id: 'coastal-drift',
    name: '海岸放空',
    en: 'COASTAL DRIFT',
    subtitle: '潮汐慢波与松风钵音，松弛呼吸节奏',
    levels: Object.freeze({
      rain: 0,
      wind: 0.35,
      fire: 0,
      ocean: 0.70,
      cabin: 0,
      chime: 0.25,
    }),
  }),
  Object.freeze({
    id: 'orbital-cruise',
    name: '深空巡航',
    en: 'ORBITAL CRUISE',
    subtitle: '温暖星舰低鸣搭配静谧钵音，沉入心流',
    levels: Object.freeze({
      rain: 0,
      wind: 0.15,
      fire: 0,
      ocean: 0,
      cabin: 0.65,
      chime: 0.20,
    }),
  }),
  Object.freeze({
    id: 'hearth-reading',
    name: '壁炉阅读',
    en: 'HEARTH READING',
    subtitle: '噼啪炉火伴随微雨声，静心阅读与整理',
    levels: Object.freeze({
      rain: 0.30,
      wind: 0,
      fire: 0.70,
      ocean: 0,
      cabin: 0,
      chime: 0,
    }),
  }),
]);

export const TIMER_MODES = Object.freeze([
  Object.freeze({
    id: 'pomodoro',
    name: '经典番茄',
    ratio: '25/5',
    focusMinutes: 25,
    breakMinutes: 5,
  }),
  Object.freeze({
    id: 'deep-flow',
    name: '深度心流',
    ratio: '50/10',
    focusMinutes: 50,
    breakMinutes: 10,
  }),
  Object.freeze({
    id: 'sprint',
    name: '极速冲刺',
    ratio: '15/3',
    focusMinutes: 15,
    breakMinutes: 3,
  }),
  Object.freeze({
    id: 'custom',
    name: '自定义',
    ratio: '自定',
    focusMinutes: 30,
    breakMinutes: 5,
  }),
]);

/**
 * Clamp numeric value within [min, max].
 */
export function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/**
 * Clamp focus/break minutes safely.
 */
export function clampDurationMinutes(minutes, { min = 1, max = 180, fallback = 25 } = {}) {
  const n = Math.round(Number(minutes));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Format remaining milliseconds as MM:SS using ceil rounding so 25:00 ticks to 24:59 smoothly.
 */
export function formatClock(ms) {
  const safeMs = Math.max(0, Number.isFinite(Number(ms)) ? Number(ms) : 0);
  const totalSeconds = Math.ceil(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Build a local calendar date key (YYYY-MM-DD).
 */
export function getDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Return the calendar day immediately preceding dateKey (YYYY-MM-DD) using DST-safe UTC math.
 */
export function getPreviousDateKey(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!match) return '';
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  const py = prev.getUTCFullYear();
  const pm = String(prev.getUTCMonth() + 1).padStart(2, '0');
  const pd = String(prev.getUTCDate()).padStart(2, '0');
  return `${py}-${pm}-${pd}`;
}

/**
 * Create a clean default daily stats object.
 */
export function createDefaultStats(dateKey = getDateKey()) {
  return {
    todayKey: dateKey,
    todaySessions: 0,
    todayMinutes: 0,
    totalSessions: 0,
    totalMinutes: 0,
    streakDays: 0,
    lastActiveDate: null,
  };
}

/**
 * Roll over daily counters when a new day begins, while preserving an active yesterday streak.
 */
export function normalizeStatsForDate(stats, dateKey = getDateKey()) {
  const base = {
    ...createDefaultStats(dateKey),
    ...(stats && typeof stats === 'object' ? stats : {}),
  };

  const prevDay = getPreviousDateKey(dateKey);
  const isSameDay = base.todayKey === dateKey;

  let streakDays = Math.max(0, Math.floor(Number(base.streakDays) || 0));
  if (base.lastActiveDate !== dateKey && base.lastActiveDate !== prevDay) {
    streakDays = 0;
  }

  return {
    todayKey: dateKey,
    todaySessions: isSameDay ? Math.max(0, Math.floor(Number(base.todaySessions) || 0)) : 0,
    todayMinutes: isSameDay ? Math.max(0, Math.round(Number(base.todayMinutes) || 0)) : 0,
    totalSessions: Math.max(0, Math.floor(Number(base.totalSessions) || 0)),
    totalMinutes: Math.max(0, Math.round(Number(base.totalMinutes) || 0)),
    streakDays,
    lastActiveDate: base.lastActiveDate || null,
  };
}

/**
 * Record one completed focus session immutably, updating today's totals, lifetime totals, and streak days.
 */
export function recordCompletedSession(stats, mins, dateKey = getDateKey()) {
  const normalized = normalizeStatsForDate(stats, dateKey);
  const addedMinutes = Math.max(0, Math.round(Number(mins) || 0));
  const prevDay = getPreviousDateKey(dateKey);

  let nextStreak = normalized.streakDays;
  if (normalized.lastActiveDate === dateKey) {
    nextStreak = Math.max(1, normalized.streakDays);
  } else if (normalized.lastActiveDate === prevDay) {
    nextStreak = Math.max(1, normalized.streakDays) + 1;
  } else {
    nextStreak = 1;
  }

  return {
    todayKey: dateKey,
    todaySessions: normalized.todaySessions + 1,
    todayMinutes: normalized.todayMinutes + addedMinutes,
    totalSessions: normalized.totalSessions + 1,
    totalMinutes: normalized.totalMinutes + addedMinutes,
    streakDays: nextStreak,
    lastActiveDate: dateKey,
  };
}

/**
 * Normalize a channel levels object to ensure all 6 channels exist in [0, 1].
 */
export function normalizeChannelLevels(levels = {}) {
  const out = {};
  for (const id of CHANNEL_IDS) {
    out[id] = clamp(levels[id] ?? 0, 0, 1);
  }
  return out;
}

/**
 * Find preset ID matching a given levels map within floating-point tolerance, or null if custom.
 */
export function findMatchingPresetId(levels, tolerance = 0.015) {
  const norm = normalizeChannelLevels(levels);
  for (const preset of PRESETS) {
    let matched = true;
    for (const id of CHANNEL_IDS) {
      if (Math.abs((preset.levels[id] ?? 0) - norm[id]) > tolerance) {
        matched = false;
        break;
      }
    }
    if (matched) return preset.id;
  }
  return null;
}

/**
 * Pure deterministic Focus & Break timer state machine.
 */
export class FocusTimer {
  constructor({
    modeId = 'pomodoro',
    focusMinutes = 25,
    breakMinutes = 5,
    autoSwitch = true,
    onTick = null,
    onPhaseComplete = null,
    onStateChange = null,
  } = {}) {
    this.modeId = modeId;
    this.focusMinutes = clampDurationMinutes(focusMinutes, { min: 1, max: 180, fallback: 25 });
    this.breakMinutes = clampDurationMinutes(breakMinutes, { min: 1, max: 60, fallback: 5 });
    this.autoSwitch = Boolean(autoSwitch);

    this.phase = 'focus'; // 'focus' | 'break'
    this.status = 'idle'; // 'idle' | 'running' | 'paused'
    this.remainingMs = this.getDurationMs('focus');
    this.lastTimestamp = null;
    this.completedFocusCount = 0;

    this._onTick = typeof onTick === 'function' ? onTick : null;
    this._onPhaseComplete = typeof onPhaseComplete === 'function' ? onPhaseComplete : null;
    this._onStateChange = typeof onStateChange === 'function' ? onStateChange : null;
  }

  getDurationMs(phase = this.phase) {
    const mins = phase === 'break' ? this.breakMinutes : this.focusMinutes;
    return mins * 60_000;
  }

  getProgress() {
    const duration = this.getDurationMs(this.phase);
    if (duration <= 0) return 0;
    return clamp((duration - this.remainingMs) / duration, 0, 1);
  }

  getSnapshot() {
    const durationMs = this.getDurationMs(this.phase);
    return {
      modeId: this.modeId,
      phase: this.phase,
      status: this.status,
      focusMinutes: this.focusMinutes,
      breakMinutes: this.breakMinutes,
      durationMs,
      remainingMs: this.remainingMs,
      progress: this.getProgress(),
      formatted: formatClock(this.remainingMs),
      completedFocusCount: this.completedFocusCount,
    };
  }

  setMode(modeId, customDurations = null) {
    const mode = TIMER_MODES.find((m) => m.id === modeId);
    if (!mode) return this.getSnapshot();

    this.modeId = mode.id;
    if (mode.id === 'custom' && customDurations) {
      this.focusMinutes = clampDurationMinutes(customDurations.focusMinutes, {
        min: 1,
        max: 180,
        fallback: this.focusMinutes,
      });
      this.breakMinutes = clampDurationMinutes(customDurations.breakMinutes, {
        min: 1,
        max: 60,
        fallback: this.breakMinutes,
      });
    } else if (mode.id !== 'custom') {
      this.focusMinutes = mode.focusMinutes;
      this.breakMinutes = mode.breakMinutes;
    }

    this.phase = 'focus';
    this.status = 'idle';
    this.remainingMs = this.getDurationMs('focus');
    this.lastTimestamp = null;
    const snap = this.getSnapshot();
    this._emitState(snap);
    return snap;
  }

  setCustomDurations(focusMinutes, breakMinutes) {
    this.modeId = 'custom';
    this.focusMinutes = clampDurationMinutes(focusMinutes, {
      min: 1,
      max: 180,
      fallback: this.focusMinutes,
    });
    this.breakMinutes = clampDurationMinutes(breakMinutes, {
      min: 1,
      max: 60,
      fallback: this.breakMinutes,
    });
    this.status = 'idle';
    this.remainingMs = this.getDurationMs(this.phase);
    this.lastTimestamp = null;
    const snap = this.getSnapshot();
    this._emitState(snap);
    return snap;
  }

  start(now = Date.now()) {
    if (this.status === 'running') return this.getSnapshot();
    if (this.remainingMs <= 0) {
      this.remainingMs = this.getDurationMs(this.phase);
    }
    this.status = 'running';
    this.lastTimestamp = now;
    const snap = this.getSnapshot();
    this._emitState(snap);
    return snap;
  }

  pause(now = Date.now()) {
    if (this.status !== 'running') return this.getSnapshot();
    if (this.lastTimestamp !== null) {
      const elapsed = Math.max(0, now - this.lastTimestamp);
      this.remainingMs = Math.max(0, this.remainingMs - elapsed);
    }
    this.status = 'paused';
    this.lastTimestamp = null;
    const snap = this.getSnapshot();
    this._emitState(snap);
    return snap;
  }

  toggle(now = Date.now()) {
    return this.status === 'running' ? this.pause(now) : this.start(now);
  }

  reset({ resetToFocus = false } = {}) {
    if (resetToFocus) {
      this.phase = 'focus';
    }
    this.status = 'idle';
    this.remainingMs = this.getDurationMs(this.phase);
    this.lastTimestamp = null;
    const snap = this.getSnapshot();
    this._emitState(snap);
    return snap;
  }

  skipPhase(now = Date.now(), { keepRunning = false } = {}) {
    this.phase = this.phase === 'focus' ? 'break' : 'focus';
    this.remainingMs = this.getDurationMs(this.phase);
    if (keepRunning) {
      this.status = 'running';
      this.lastTimestamp = now;
    } else {
      this.status = 'idle';
      this.lastTimestamp = null;
    }
    const snap = this.getSnapshot();
    this._emitState(snap);
    return snap;
  }

  tick(now = Date.now()) {
    if (this.status !== 'running') {
      return { transitioned: false, snapshot: this.getSnapshot() };
    }

    const baseTime = this.lastTimestamp === null ? now : this.lastTimestamp;
    const delta = Math.max(0, now - baseTime);
    this.lastTimestamp = now;
    this.remainingMs -= delta;

    if (this.remainingMs > 0) {
      const snapshot = this.getSnapshot();
      this._emitTick(snapshot);
      return { transitioned: false, snapshot };
    }

    const completedPhase = this.phase;
    const completedMinutes = completedPhase === 'focus' ? this.focusMinutes : this.breakMinutes;
    if (completedPhase === 'focus') {
      this.completedFocusCount += 1;
    }

    const nextPhase = completedPhase === 'focus' ? 'break' : 'focus';
    this.phase = nextPhase;
    this.remainingMs = this.getDurationMs(nextPhase);
    if (this.autoSwitch) {
      this.status = 'running';
      this.lastTimestamp = now;
    } else {
      this.status = 'idle';
      this.lastTimestamp = null;
    }

    const snapshot = this.getSnapshot();
    const event = {
      transitioned: true,
      completedPhase,
      nextPhase,
      completedMinutes,
      snapshot,
    };

    if (this._onPhaseComplete) {
      this._onPhaseComplete(event);
    }
    this._emitTick(snapshot);
    this._emitState(snapshot);
    return event;
  }

  _emitTick(snapshot) {
    if (this._onTick) this._onTick(snapshot);
  }

  _emitState(snapshot) {
    if (this._onStateChange) this._onStateChange(snapshot);
  }
}
