import { StarCoreArenaApp } from './app.js';

export function boot() {
  if (typeof document === 'undefined') return null;
  const canvas = document.getElementById('game-canvas');
  if (!canvas) return null;
  const app = new StarCoreArenaApp(canvas);
  if (typeof window !== 'undefined') {
    window.__STAR_CORE_ARENA__ = app;
  }
  return app;
}

boot();
