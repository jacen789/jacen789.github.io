import { BattleOfKunlunApp } from './game-controller.js';
import { retireMissingShells } from '../../../shared/retire-shells.js';
import { registerServiceWorker } from '../../../shared/app-kit.js';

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

if (typeof window !== 'undefined' && !isNativeShell()) {
  registerServiceWorker();
  retireMissingShells({ live: new URL('../', import.meta.url).href }).catch(() => {});
}
