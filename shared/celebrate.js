/**
 * Lightweight celebratory confetti launcher backed by vendored canvas-confetti (ISC).
 * Lazily loads the vendor module on first celebration and respects prefers-reduced-motion.
 */

import { prefersReducedMotion } from './view-transition.js';

let confettiPromise = null;

async function loadConfetti() {
  if (!confettiPromise) {
    confettiPromise = import('./vendor/confetti.esm.js')
      .then((mod) => mod.default || mod)
      .catch(() => null);
  }
  return confettiPromise;
}

const PRESETS = Object.freeze({
  win: {
    particleCount: 56,
    spread: 68,
    startVelocity: 36,
    origin: { y: 0.62 },
    colors: ['#f59e0b', '#38bdf8', '#34d399', '#fbbf24', '#f8fafc'],
  },
  gold: {
    particleCount: 44,
    spread: 62,
    startVelocity: 32,
    origin: { y: 0.64 },
    colors: ['#fbbf24', '#f59e0b', '#fde68a', '#38bdf8', '#ffffff'],
  },
  milestone: {
    particleCount: 30,
    spread: 52,
    startVelocity: 28,
    origin: { y: 0.66 },
    colors: ['#38bdf8', '#67e8f9', '#fbbf24', '#f8fafc'],
  },
});

export function celebrate(presetOrOptions = 'win', overrides = null) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (prefersReducedMotion()) return;
  const base = typeof presetOrOptions === 'string'
    ? (PRESETS[presetOrOptions] || PRESETS.win)
    : presetOrOptions;
  const config = {
    disableForReducedMotion: true,
    ticks: 150,
    scalar: 0.92,
    zIndex: 9999,
    ...base,
    ...(overrides || {}),
  };
  loadConfetti().then((fire) => {
    if (typeof fire !== 'function') return;
    try {
      // The vendored launcher appends a temporary canvas synchronously.
      // Only that new decorative layer is hidden from assistive technology.
      const previous = document.body?.lastElementChild;
      fire(config);
      const layer = document.body?.lastElementChild;
      if (layer !== previous && layer?.tagName === 'CANVAS' && layer.style.pointerEvents === 'none') {
        layer.setAttribute('aria-hidden', 'true');
      }
    } catch {
      // Ignore WebView canvas allocation errors on constrained environments.
    }
  });
}
