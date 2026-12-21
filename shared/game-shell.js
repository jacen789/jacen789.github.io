/**
 * Shared real-time Canvas game lifecycle shell (Node-safe).
 * Unifies DPR resize, clamped 60fps RAF loop, ScreenAwake, visibility auto-pause,
 * mute button state, multi-touch pointer pads, and Service Worker registration.
 */

import { registerServiceWorker, resizeCanvasDpr } from './app-kit.js';
import { ScreenAwake } from './screen-awake.js';

export function createCanvasGame({
  canvas,
  onResize = null,
  onFrame,
  isActive = () => false,
  onVisibilityPause = null,
  onInputReset = null,
  maxDpr = 2,
  registerSw = true,
}) {
  const screenAwake = new ScreenAwake();
  let rafId = 0;
  let lastFrameMs = typeof performance !== 'undefined' ? performance.now() : 0;

  function resize() {
    if (!canvas || !canvas.parentElement) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const sized = resizeCanvasDpr(canvas, rect.width, rect.height, maxDpr);
    if (onResize) onResize(sized);
  }

  function syncAwake() {
    screenAwake.setWanted(Boolean(isActive()));
  }

  function resetClock() {
    lastFrameMs = typeof performance !== 'undefined' ? performance.now() : 0;
  }

  function tick(nowMs) {
    const rawDt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    onFrame(rawDt, nowMs);
    rafId = window.requestAnimationFrame(tick);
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

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    window.addEventListener('resize', resize);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVis);
    resize();
    if (registerSw) registerServiceWorker();
    rafId = window.requestAnimationFrame(tick);
  }

  return {
    resize,
    syncAwake,
    resetClock,
    destroy() {
      if (typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafId);
        window.removeEventListener('resize', resize);
        window.removeEventListener('blur', onBlur);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVis);
      }
      screenAwake.destroy();
    },
  };
}

export function bindMuteToggle(button, audio) {
  if (!button || !audio) return;
  button.addEventListener('click', () => {
    const muted = audio.toggleMute();
    button.setAttribute('aria-pressed', String(muted));
    button.textContent = muted ? '🔇' : '🔊';
  });
}

export function bindTouchPads(elements, onChange) {
  if (typeof window === 'undefined' || !elements?.length) return () => {};
  const activePointers = new Map();

  for (const pad of elements) {
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      activePointers.set(e.pointerId, pad);
      pad.classList.add('is-active');
      onChange(pad, true, e);
    });
  }

  const release = (e) => {
    const pad = activePointers.get(e.pointerId);
    if (!pad) return;
    activePointers.delete(e.pointerId);
    pad.classList.remove('is-active');
    onChange(pad, false, e);
  };

  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  return () => {
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
  };
}
