import { StarCoreArenaApp } from './app.js';

function isNativeShell() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.Capacitor?.isNativePlatform?.() || window.location?.protocol === 'capacitor:');
}

export function boot() {
  if (typeof document === 'undefined') return null;

  const native = isNativeShell();
  if (!native && typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location?.search || '');
    const mode = (params.get('mode') || '').toLowerCase();
    if (mode === 'command') {
      window.location.replace('../star-command/');
      return null;
    }
    if (mode === 'breaker') {
      window.location.replace('../star-core-breaker/');
      return null;
    }
  }

  const backPortal = document.getElementById('btn-back-portal');
  if (backPortal && native) {
    backPortal.hidden = true;
  }

  const canvas = document.getElementById('game-canvas');
  if (!canvas) return null;

  const app = new StarCoreArenaApp(canvas);
  if (typeof window !== 'undefined') {
    window.__STAR_CORE_ARENA__ = app;
  }
  return app;
}

boot();

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    if (!isNativeShell() && /^https?:$/.test(window.location?.protocol || '')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
}
