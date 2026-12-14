import { PrismSnakeApp } from './app.js';

export function boot() {
  if (typeof document === 'undefined') return null;
  const canvas = document.getElementById('game-canvas');
  if (!canvas) return null;
  const app = new PrismSnakeApp(canvas);
  if (typeof window !== 'undefined') {
    window.__PRISM_SNAKE__ = app;
  }
  return app;
}

boot();
