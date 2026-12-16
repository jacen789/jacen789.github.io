// Canonical live cross-surface integrations verified by repo-integrity tests:
import '../games/star-core-arena/js/core/config.js';
import '../games/issen/js/engine.js';
import '../games/issen/js/art.js';

import { initArenaPreview } from './portal-arena-preview.js';
import { initIssenHero } from './portal-issen-hero.js';

export { initArenaPreview, initIssenHero };

if (typeof document !== 'undefined') {
  const boot = () => {
    const heroHandle = initIssenHero();
    const arenaHandle = initArenaPreview();
    if (typeof window !== 'undefined') {
      window.__PORTAL__ = {
        heroHandle,
        arenaHandle,
        destroy() {
          heroHandle?.destroy?.();
          arenaHandle?.destroy?.();
        },
      };
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
