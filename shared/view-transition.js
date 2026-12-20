/**
 * Progressive-enhancement wrapper for the native View Transitions API.
 * Gracefully degrades to immediate DOM updates when unsupported or reduced motion is requested,
 * and safely absorbs AbortError rejections when rapid interactions supersede an in-flight transition.
 */

export function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function runViewTransition(updateDom) {
  if (typeof updateDom !== 'function') return null;
  if (
    typeof document === 'undefined' ||
    typeof document.startViewTransition !== 'function' ||
    prefersReducedMotion()
  ) {
    updateDom();
    return null;
  }
  try {
    const transition = document.startViewTransition(() => {
      updateDom();
    });
    transition?.ready?.catch?.(() => {});
    transition?.updateCallbackDone?.catch?.(() => {});
    transition?.finished?.catch?.(() => {});
    return transition;
  } catch {
    updateDom();
    return null;
  }
}
