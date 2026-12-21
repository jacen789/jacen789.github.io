/**
 * Shared real-time Canvas game lifecycle shell (Node-safe).
 * Unifies DPR resize, clamped 60fps RAF loop, ScreenAwake, visibility auto-pause,
 * mute button state, multi-touch pointer pads, and Service Worker registration.
 */

import { registerServiceWorker, resizeCanvasDpr } from './app-kit.js';
import { ScreenAwake } from './screen-awake.js';

export function createCanvasGame({
  canvas,
  resizeTarget = null,
  manageCanvasSize = true,
  onResize = null,
  onFrame,
  isActive = () => false,
  onVisibilityPause = null,
  onInputReset = null,
  maxDpr = 2,
  registerSw = true,
  autoStart = true,
}) {
  const screenAwake = new ScreenAwake();
  let rafId = 0;
  let running = false;
  let lastFrameMs = typeof performance !== 'undefined' ? performance.now() : 0;

  function resize() {
    if (!canvas) return;
    if (!manageCanvasSize) {
      onResize?.();
      return;
    }
    const target = resizeTarget || canvas.parentElement || canvas;
    if (!target || typeof target.getBoundingClientRect !== 'function') return;
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const sized = resizeCanvasDpr(canvas, rect.width, rect.height, maxDpr);
    onResize?.(sized);
  }

  function syncAwake() {
    screenAwake.setWanted(Boolean(isActive()));
  }

  function resetClock() {
    lastFrameMs = typeof performance !== 'undefined' ? performance.now() : 0;
  }

  let resizeObserver = null;

  function tick(nowMs) {
    if (!running) return;
    syncAwake();
    const rawDt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    onFrame(rawDt, nowMs);
    if (running) rafId = window.requestAnimationFrame(tick);
  }

  function start() {
    if (running || typeof window === 'undefined') return;
    running = true;
    resetClock();
    rafId = window.requestAnimationFrame(tick);
  }

  function stop() {
    running = false;
    if (typeof window !== 'undefined' && rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const onBlur = () => {
    onInputReset?.();
  };

  const onVis = () => {
    if (document.hidden) {
      onInputReset?.();
      if (isActive() && onVisibilityPause) {
        onVisibilityPause();
        syncAwake();
      }
    }
  };

  const onPageHide = () => {
    onInputReset?.();
    if (isActive() && onVisibilityPause) {
      onVisibilityPause();
    }
    screenAwake.setWanted(false);
  };

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const target = resizeTarget || canvas?.parentElement;
    if (target && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(target);
    }
    window.addEventListener('resize', resize);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVis);
    resize();
    if (registerSw) registerServiceWorker();
    if (autoStart) start();
  }

  return {
    resize,
    syncAwake,
    resetClock,
    start,
    stop,
    destroy() {
      stop();
      resizeObserver?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', resize);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('pagehide', onPageHide);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVis);
      }
      screenAwake.destroy();
    },
  };
}

export function bindMuteToggle(button, audio, { labelOn = '关闭音效', labelOff = '开启音效' } = {}) {
  if (!button || !audio) return () => {};
  const sync = () => {
    const muted = Boolean(audio.isMuted?.());
    button.setAttribute('aria-pressed', String(muted));
    button.setAttribute('aria-label', muted ? labelOff : labelOn);
    button.title = muted ? `${labelOff} (M)` : `${labelOn} (M)`;
    button.textContent = muted ? '🔇' : '🔊';
    return muted;
  };
  sync();
  button.addEventListener('click', () => {
    audio.toggleMute();
    sync();
  });
  return sync;
}

export function bindTouchPads(elements, onChange) {
  if (typeof window === 'undefined' || !elements?.length) return () => {};
  const activePointers = new Map();
  const downHandlers = [];

  for (const pad of elements) {
    const onDown = (e) => {
      e.preventDefault();
      activePointers.set(e.pointerId, pad);
      pad.classList.add('is-active');
      onChange(pad, true, e);
    };
    pad.addEventListener('pointerdown', onDown);
    downHandlers.push([pad, onDown]);
  }

  const release = (e) => {
    const pad = activePointers.get(e.pointerId);
    if (!pad) return;
    activePointers.delete(e.pointerId);
    pad.classList.remove('is-active');
    onChange(pad, false, e);
  };

  const releaseAll = () => {
    if (!activePointers.size) return;
    const entries = [...activePointers.entries()];
    activePointers.clear();
    for (const [, pad] of entries) {
      pad.classList.remove('is-active');
      onChange(pad, false, null);
    }
  };

  const onVis = () => {
    if (document.hidden) releaseAll();
  };

  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', onVis);
  return () => {
    releaseAll();
    for (const [pad, onDown] of downHandlers) {
      pad.removeEventListener('pointerdown', onDown);
    }
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
    window.removeEventListener('blur', releaseAll);
    document.removeEventListener('visibilitychange', onVis);
  };
}
