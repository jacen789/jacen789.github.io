import { StarCoreArenaApp } from './app.js';
import { mountBreaker } from './ui/breaker.js';

function isNativeShell() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.Capacitor?.isNativePlatform?.() || window.location?.protocol === 'capacitor:');
}

function wantsClassicMode() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location?.search || '');
  const mode = (params.get('mode') || '').toLowerCase();
  if (mode === 'classic' || mode === 'command' || mode === '5v5') return true;
  if (params.get('room') || params.get('duel')) return true;
  const hash = String(window.location?.hash || '');
  if (/room=|duel=/.test(hash)) return true;
  return false;
}

export function boot() {
  if (typeof document === 'undefined') return null;

  const native = isNativeShell();
  const backPortal = document.getElementById('btn-back-portal');
  if (backPortal && native) {
    backPortal.hidden = true;
  }

  const shell = document.querySelector('.app-shell');
  const breakerRoot = document.getElementById('breaker-app');
  let classicApp = null;
  let breakerApp = null;

  const openClassic = () => {
    if (breakerApp) breakerApp.hide();
    else if (breakerRoot) breakerRoot.hidden = true;
    if (shell) shell.hidden = false;
    if (!classicApp) {
      const canvas = document.getElementById('game-canvas');
      if (canvas) {
        classicApp = new StarCoreArenaApp(canvas);
        if (typeof window !== 'undefined') {
          window.__STAR_CORE_ARENA__ = classicApp;
        }
      }
    }
    return classicApp;
  };

  const openBreaker = () => {
    if (shell) shell.hidden = true;
    if (!breakerApp) {
      breakerApp = mountBreaker({ onOpenClassic: openClassic, hidePortalLink: native });
      if (typeof window !== 'undefined') {
        window.__STAR_CORE_BREAKER__ = breakerApp;
      }
    } else {
      breakerApp.show();
    }
    return breakerApp;
  };

  const backToBreaker = document.getElementById('btn-open-breaker');
  backToBreaker?.addEventListener('click', openBreaker);

  if (wantsClassicMode() || !breakerRoot) {
    return openClassic();
  }
  return openBreaker();
}

boot();

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    if (!isNativeShell() && /^https?:$/.test(window.location?.protocol || '')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
}
