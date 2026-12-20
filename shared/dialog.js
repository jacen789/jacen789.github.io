let cachedTopLayerExitSupport;

export function supportsTopLayerExit() {
  if (cachedTopLayerExitSupport !== undefined) return cachedTopLayerExitSupport;
  if (typeof document === 'undefined' || !document.body) return false;
  if (typeof CSS === 'undefined' || !CSS.supports?.('transition-behavior', 'allow-discrete')) {
    cachedTopLayerExitSupport = false;
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;display:block;transition:display 10s allow-discrete';
  document.body.append(probe);
  probe.getBoundingClientRect();
  probe.style.display = 'none';
  cachedTopLayerExitSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedTopLayerExitSupport;
}

export async function closeDialogSmooth(dialog, returnValue) {
  if (!dialog || dialog.open === false) return;
  if (supportsTopLayerExit() || typeof dialog.hasAttribute !== 'function') {
    if (returnValue !== undefined) dialog.close(returnValue);
    else dialog.close();
    return;
  }
  if (dialog.hasAttribute('data-closing')) return;
  dialog.setAttribute('data-closing', '');
  try {
    const animations = typeof dialog.getAnimations === 'function'
      ? dialog.getAnimations({ subtree: true })
      : [];
    if (animations.length) {
      await Promise.allSettled(animations.map((a) => a.finished));
    }
  } finally {
    dialog.removeAttribute('data-closing');
    if (dialog.open !== false) {
      if (returnValue !== undefined) dialog.close(returnValue);
      else dialog.close();
    }
  }
}

export function bindSmoothDialogExit(dialog) {
  if (!dialog || typeof dialog.addEventListener !== 'function') return;
  dialog.addEventListener('cancel', (event) => {
    if (supportsTopLayerExit()) return;
    event.preventDefault();
    closeDialogSmooth(dialog);
  });
}

export function setupLightDismissFallback(dialog) {
  if (!dialog || typeof HTMLDialogElement === 'undefined') return;
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isInside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (isInside) return;
      closeDialogSmooth(dialog);
    });
  }
}
