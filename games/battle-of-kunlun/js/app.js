import { BattleOfKunlunApp } from './game-controller.js';
import { retireMissingShells } from '../../../shared/retire-shells.js';
import { prepareOffline } from './platform/offline.js';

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

if (typeof window !== 'undefined' && !isNativeShell()) {
  prepareOffline();
  const live = new URL('./', window.location.href);
  retireMissingShells({ live: live.href, base: new URL('../../', live) }).catch(() => {});
}
