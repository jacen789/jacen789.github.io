import { BattleOfKunlunApp } from './game-controller.js';
import { retireMissingShells } from '../../../shared/retire-shells.js';
import { registerServiceWorker } from '../../../shared/app-kit.js';

// Replays and browser checks can place a pair or render a single effect
// using the active release, even when only the offline bundle is available.
export { placePracticeTarget } from './engine/practice.js';
export { BEAST_SPACING } from './core/constants.js';
export { drawShockwaves } from './render/impacts.js';

function isNativeShell() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.Capacitor?.isNativePlatform?.() || window.location?.protocol === 'capacitor:');
}

export function boot() {
  if (typeof document === 'undefined') return null;

  const native = isNativeShell();

  const backToLibrary = document.getElementById('back-to-library');
  if (backToLibrary && native) {
    backToLibrary.hidden = true;
  }

  const canvas = document.getElementById('game-canvas');
  if (!canvas) return null;

  const app = new BattleOfKunlunApp(canvas);
  if (typeof window !== 'undefined') {
    window.__BATTLE_OF_KUNLUN__ = app;
  }
  return app;
}

if (typeof window !== 'undefined') window.screenMode.whenReady(boot);

function prepareOffline() {
  if (!('serviceWorker' in navigator)) return;
  const control = document.getElementById('offline-download');
  const present = (message, busy) => {
    control.hidden = false;
    control.disabled = busy;
    control.textContent = message;
  };
  const install = async () => {
    if (!control.hidden) present('正在准备离线包…', true);
    const result = await registerServiceWorker();
    const worker = result?.installing || result?.waiting || result?.active;
    const failed = () => present('离线包未完成 · 点此重试', false);
    if (!worker) return failed();
    const changed = () => {
      if (!['activated', 'redundant'].includes(worker.state)) return;
      worker.removeEventListener('statechange', changed);
      if (worker.state === 'redundant') failed();
      else if (!control.hidden) present('单人离线包已就绪', true);
    };
    worker.addEventListener('statechange', changed);
    changed();
  };
  control.addEventListener('click', install);
  try {
    if (navigator.serviceWorker.controller) return void registerServiceWorker();
  } catch { return; }
  if (navigator.connection?.saveData) {
    control.hidden = false;
    return;
  }
  // Do not compete with a direct launch for the first network slots.
  setTimeout(() => {
    if (window.requestIdleCallback) window.requestIdleCallback(install, { timeout: 3000 });
    else install();
  }, 5000);
}

if (typeof window !== 'undefined' && !isNativeShell()) {
  prepareOffline();
  const live = new URL('./', window.location.href);
  retireMissingShells({ live: live.href, base: new URL('../../', live) }).catch(() => {});
}
