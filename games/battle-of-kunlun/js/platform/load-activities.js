// The first lesson or invitation can need both modules at once. Share
// the in-flight loads, and don't let one success hide another failure.
let loading = 0;
let timer;
let hasError = false;

function deferred(load) {
  let pending;
  return ({ silent = false } = {}) => {
    // All callers share the import. Only a deliberate opening owns UI.
    if (!pending) pending = load().catch(() => {
      pending = null;
      return null;
    });
    if (silent) return pending;
    const status = document.getElementById('activity-status');
    if (++loading === 1) {
      clearTimeout(timer);
      hasError = false;
      timer = setTimeout(() => {
        status.textContent = '正在载入…';
        status.hidden = false;
      }, 450);
    }
    return pending.then(module => {
      if (!module) hasError = true;
      return module;
    }).finally(() => {
      if (--loading) return;
      clearTimeout(timer);
      status.hidden = !hasError;
      if (hasError) {
        status.textContent = '未能载入，请联网后刷新';
        timer = setTimeout(() => { status.hidden = true; }, 4000);
      }
    });
  };
}

export const loadBattle = deferred(() => import('../battle-runtime.js'));
export const loadActivities = deferred(() => import('../activities.js'));
export const loadTraits = deferred(() => import('../ui/beast-traits.js'));
