/**
 * 《星钟专注 · FOCUS PULSE》浏览器主控制器：轨道计时、零 MP3 合成白噪音、任务队列与星笺日报对接
 */

import { readJson, writeJson } from '../../../shared/game-storage.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { Synth, pentatonicFreq } from '../../../shared/synth.js';
import { celebrate } from '../../../shared/celebrate.js';
import { formatLocalDateKey } from '../../../shared/rng.js';
import {
  el, bindIds, bindTablist, createToast, formatClock, handoffSend, shareContent,
  bindGlobalDropAndPaste, isImeEvent, registerServiceWorker,
} from '../../../shared/app-kit.js';
import {
  PRESETS, sanitizeState, computeStreak, getLast7Days, completeFocusRound,
  buildMarkdownReport, parseChecklistMarkdown,
} from './engine.js';

export const STORAGE_KEY = 'focus_pulse_v1';
const RING_CIRC = 2 * Math.PI * 96;

class AmbientEngine extends Synth {
  constructor() {
    super({ gain: 0.24 });
    this.mode = 'off';
    this.activeNodes = [];
  }

  stopAmbient() {
    for (const node of this.activeNodes) {
      try { node.stop?.(); } catch {}
      try { node.disconnect?.(); } catch {}
    }
    this.activeNodes = [];
    this.mode = 'off';
  }

  setMode(mode) {
    this.stopAmbient();
    if (mode === 'off') return;
    if (!this.unlock() || !this.ctx || !this.master) return;
    this.mode = mode;
    const ctx = this.ctx;

    if (mode === 'rain' || mode === 'space') {
      const length = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        // Soft brownian / pink smoothing for natural rain or deep-space rumble
        last = mode === 'space' ? (last + 0.025 * white) / 1.025 : (last * 0.65 + white * 0.35);
        data[i] = last * (mode === 'space' ? 2.6 : 0.48);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = mode === 'space' ? 'lowpass' : 'bandpass';
      filter.frequency.value = mode === 'space' ? 240 : 1250;
      filter.Q.value = mode === 'space' ? 0.7 : 0.55;

      const g = ctx.createGain();
      g.gain.value = mode === 'space' ? 0.42 : 0.26;
      src.connect(filter).connect(g).connect(this.master);
      src.start();
      this.activeNodes.push(src, filter, g);
    } else if (mode === 'alpha') {
      // Warm 8Hz binaural-inspired harmonic drone (144Hz + 152Hz + 216Hz fifth)
      const g = ctx.createGain();
      g.gain.value = 0.09;
      g.connect(this.master);
      this.activeNodes.push(g);
      for (const freq of [144, 152, 216]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(g);
        osc.start();
        this.activeNodes.push(osc);
      }
    }
  }

  chime(isBreak) {
    this.unlock();
    const notes = isBreak
      ? [pentatonicFreq(4), pentatonicFreq(2), pentatonicFreq(0)]
      : [pentatonicFreq(0), pentatonicFreq(2), pentatonicFreq(4), pentatonicFreq(5)];
    this.arp(notes, { stepMs: 90, dur: 0.32, gain: 0.26, type: 'sine' });
  }
}

function boot() {
  if (!document.getElementById('focus-pulse-app')) return;
  registerServiceWorker();

  const ui = bindIds('fp-', `
    presets todayMins exportMd shareBtn phaseFocus phaseBreak ringProg phaseTag
    clock activeTask toggleBtn plus5Btn resetBtn skipBtn taskSummary taskForm
    taskInput taskList streak weekBars toast
  `);

  const showToast = createToast(ui.toast);
  const awake = new ScreenAwake();
  const audio = new AmbientEngine();

  let state = sanitizeState(readJson(STORAGE_KEY, null));
  const save = () => writeJson(STORAGE_KEY, state);

  let phase = 'focus'; // 'focus' | 'break'
  let totalSec = PRESETS[state.preset].focusSec;
  let remainSec = totalSec;
  let running = false;
  let lastTickMs = 0;
  let timerId = 0;

  function activeTask() {
    return state.tasks.find((t) => t.id === state.activeTaskId) || null;
  }

  function syncTimerUi() {
    const frac = totalSec > 0 ? Math.max(0, Math.min(1, remainSec / totalSec)) : 0;
    ui.ringProg.style.strokeDashoffset = String((RING_CIRC * (1 - frac)).toFixed(2));
    ui.ringProg.classList.toggle('is-break', phase === 'break');
    const clockText = formatClock(Math.ceil(remainSec));
    ui.clock.textContent = clockText;
    ui.phaseTag.textContent = phase === 'focus' ? 'FOCUS · 专注中' : 'BREATHE · 休整中';
    ui.phaseFocus.setAttribute('aria-pressed', String(phase === 'focus'));
    ui.phaseBreak.setAttribute('aria-pressed', String(phase === 'break'));
    ui.toggleBtn.textContent = running ? '暂停 (Space)' : (remainSec < totalSec ? '继续专注 (Space)' : '开始专注 (Space)');
    const task = activeTask();
    ui.activeTask.textContent = task ? task.title : '专注当前目标';
    document.title = running ? `${clockText} · 星钟专注` : '星钟专注 · FOCUS PULSE';
  }

  function renderTasks() {
    const done = state.tasks.filter((t) => t.done).length;
    ui.taskSummary.textContent = `${done} / ${state.tasks.length} 完成`;
    ui.taskList.replaceChildren(
      ...state.tasks.map((task) => {
        const chk = el('input', {
          type: 'checkbox',
          checked: task.done || undefined,
          'aria-label': `完成 ${task.title}`,
          onClick: (e) => {
            e.stopPropagation();
            task.done = !task.done;
            save();
            renderTasks();
          },
        });
        const del = el('button', {
          type: 'button',
          class: 'ui-chip',
          'aria-label': `删除 ${task.title}`,
          text: '×',
          onClick: (e) => {
            e.stopPropagation();
            state.tasks = state.tasks.filter((item) => item.id !== task.id);
            if (state.activeTaskId === task.id) {
              state.activeTaskId = state.tasks.find((item) => !item.done)?.id || state.tasks[0]?.id || null;
            }
            save();
            renderTasks();
            syncTimerUi();
          },
        });
        return el('li', {
          class: `fp-task-item${task.id === state.activeTaskId ? ' is-active' : ''}${task.done ? ' is-done' : ''}`,
          onClick: () => {
            state.activeTaskId = task.id;
            save();
            renderTasks();
            syncTimerUi();
          },
        },
          chk,
          el('span', { class: 'fp-task-title', text: task.title }),
          task.rounds > 0 ? el('span', { class: 'fp-task-pomo', text: `●${task.rounds}` }) : null,
          del,
        );
      }),
    );
  }

  function renderStats() {
    const today = formatLocalDateKey();
    const todayMins = state.dailyMinutes[today] || 0;
    ui.todayMins.textContent = `${todayMins} 分钟`;
    const streak = computeStreak(state.dailyMinutes);
    ui.streak.textContent = `连续 ${streak} 天 · ${state.totalRounds} 轮`;

    const days = getLast7Days(state.dailyMinutes);
    const maxMins = Math.max(25, ...days.map((d) => d.minutes));
    ui.weekBars.replaceChildren(
      ...days.map((d) => {
        const hPct = d.minutes > 0 ? Math.max(12, Math.round((d.minutes / maxMins) * 100)) : 6;
        return el('div', { class: 'fp-day-col', title: `${d.key}: ${d.minutes} 分钟` },
          el('div', { class: 'fp-day-bar', style: { height: `${hPct}%`, opacity: d.minutes > 0 ? '0.95' : '0.2' } }),
          el('small', { text: d.label }),
        );
      }),
    );
  }

  function setPhase(nextPhase, resetClock = true) {
    phase = nextPhase;
    const p = PRESETS[state.preset];
    totalSec = phase === 'focus' ? p.focusSec : p.breakSec;
    if (resetClock) remainSec = totalSec;
    syncTimerUi();
  }

  function stopTimer() {
    running = false;
    clearInterval(timerId);
    timerId = 0;
    awake.setWanted(false);
    syncTimerUi();
  }

  function completeCurrentPhase(skipped = false) {
    stopTimer();
    if (phase === 'focus') {
      if (!skipped) {
        const mins = Math.max(1, Math.round(totalSec / 60));
        state = completeFocusRound(state, mins);
        save();
        renderTasks();
        renderStats();
        audio.chime(false);
        celebrate('win');
        showToast(`完成 ${mins} 分钟专注！进入休整呼吸`);
      }
      setPhase('break', true);
    } else {
      if (!skipped) {
        audio.chime(true);
        showToast('休整结束，准备开启下一轮专注');
      }
      setPhase('focus', true);
    }
  }

  function toggleTimer() {
    audio.unlock();
    if (running) {
      stopTimer();
      return;
    }
    running = true;
    lastTickMs = Date.now();
    awake.setWanted(true);
    timerId = setInterval(() => {
      const now = Date.now();
      const dt = (now - lastTickMs) / 1000;
      lastTickMs = now;
      remainSec = Math.max(0, remainSec - dt);
      syncTimerUi();
      if (remainSec <= 0) completeCurrentPhase(false);
    }, 250);
    syncTimerUi();
  }

  const presetTabs = [...ui.presets.querySelectorAll('[role="tab"]')];
  const activateTab = bindTablist(presetTabs, (tab) => {
    const key = tab.dataset.preset;
    if (!PRESETS[key]) return;
    stopTimer();
    state.preset = key;
    save();
    setPhase('focus', true);
  });
  const initTab = presetTabs.find((t) => t.dataset.preset === state.preset);
  if (initTab) activateTab(initTab, false);

  const soundBtns = [...document.querySelectorAll('[data-sound]')];
  for (const btn of soundBtns) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.sound;
      audio.setMode(mode);
      for (const b of soundBtns) b.setAttribute('aria-pressed', String(b === btn));
      showToast(mode === 'off' ? '已关闭背景音' : `已开启合成声景：${btn.textContent.trim()}`);
    });
  }

  ui.phaseFocus.addEventListener('click', () => { stopTimer(); setPhase('focus', true); });
  ui.phaseBreak.addEventListener('click', () => { stopTimer(); setPhase('break', true); });
  ui.toggleBtn.addEventListener('click', toggleTimer);
  ui.plus5Btn.addEventListener('click', () => {
    totalSec += 300;
    remainSec += 300;
    syncTimerUi();
  });
  ui.resetBtn.addEventListener('click', () => { stopTimer(); setPhase(phase, true); });
  ui.skipBtn.addEventListener('click', () => completeCurrentPhase(true));

  ui.taskForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = ui.taskInput.value.trim();
    if (!title) return;
    const id = `t${Date.now().toString(36)}`;
    state.tasks.unshift({ id, title, done: false, rounds: 0 });
    state.activeTaskId = id;
    ui.taskInput.value = '';
    save();
    renderTasks();
    syncTimerUi();
  });

  ui.exportMd.addEventListener('click', () => {
    const today = formatLocalDateKey();
    const ok = handoffSend('mark-deck', {
      title: `专注日报 ${today}`,
      content: buildMarkdownReport(state, today),
    });
    if (ok) location.href = '../mark-deck/';
    else showToast('浏览器限制了本地跨工具接力');
  });

  ui.shareBtn.addEventListener('click', async () => {
    const today = formatLocalDateKey();
    const mins = state.dailyMinutes[today] || 0;
    const streak = computeStreak(state.dailyMinutes);
    const st = await shareContent({
      title: '星钟专注 · 今日专注记录',
      text: `今日专注 ${mins} 分钟 · 连续 ${streak} 天 · 累计 ${state.totalRounds} 轮（星钟专注 FOCUS PULSE）`,
      url: location.href,
    });
    if (st === 'copied') showToast('专注记录已复制到剪贴板');
    else if (st === 'shared') showToast('已调起系统分享');
  });

  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e) || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
    if (e.code === 'Space') { e.preventDefault(); toggleTimer(); }
    else if (e.key.toLowerCase() === 'r') { stopTimer(); setPhase(phase, true); }
  });

  const importChecklistText = (raw) => {
    const titles = parseChecklistMarkdown(raw);
    if (!titles.length) return false;
    const base = Date.now();
    const added = titles.map((title, i) => ({ id: `t${(base + i).toString(36)}`, title, done: false, rounds: 0 }));
    state.tasks = [...added, ...state.tasks].slice(0, 30);
    state.activeTaskId = added[0].id;
    save();
    renderTasks();
    syncTimerUi();
    showToast(`已批量导入 ${added.length} 项待办任务`);
    return true;
  };

  bindGlobalDropAndPaste({
    onFiles: async (files) => {
      const file = files.find((f) => /\.(md|markdown|txt)$/i.test(f.name || '') || f.type?.startsWith('text/'));
      if (!file) return;
      importChecklistText(await file.text().catch(() => ''));
    },
    onText: (text) => {
      if (/\n/.test(text) || /^[-*+]\s/.test(text.trim())) importChecklistText(text);
    },
  });

  window.addEventListener('pagehide', () => {
    audio.stopAmbient();
    awake.setWanted(false);
  });

  renderTasks();
  renderStats();
  syncTimerUi();
}

if (typeof document !== 'undefined') boot();
