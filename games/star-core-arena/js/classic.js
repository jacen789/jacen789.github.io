import { StarCoreArenaApp } from './arena-controller.js';
import { registerServiceWorker } from '../../../shared/app-kit.js';

function isNativeShell() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.Capacitor?.isNativePlatform?.() || window.location?.protocol === 'capacitor:');
}

export function boot() {
  if (typeof document === 'undefined') return null;

  const native = isNativeShell();

  const backToStory = document.getElementById('back-to-story');
  if (backToStory && native) {
    backToStory.hidden = true;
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

if (!isNativeShell()) registerServiceWorker();
