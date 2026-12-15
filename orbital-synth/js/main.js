import { OrbitalSynthApp } from './ui/controller.js';

if (typeof document !== 'undefined') {
  const boot = () => {
    const app = new OrbitalSynthApp();
    app.start();
    if (typeof window !== 'undefined') {
      window.__orbitalSynth = app;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
