// The first lesson or invitation can need both modules at once. Share
// the in-flight loads, and don't let one success hide another failure.
let loading = 0;
let timer;
let hasError = false;

function deferred(load) {
  let pending;
  return () => {
    if (pending) return pending;
    const status = document.getElementById('activity-status');
    if (++loading === 1) {
      clearTimeout(timer);
      hasError = false;
      timer = setTimeout(() => {
        status.textContent = '正在载入…';
        status.hidden = false;
      }, 450);
    }
    pending = load().catch(() => {
      pending = null;
      hasError = true;
      return null;
    }).finally(() => {
      if (--loading) return;
      clearTimeout(timer);
      status.hidden = !hasError;
      if (hasError) {
        status.textContent = '未能载入，请联网后刷新';
        timer = setTimeout(() => { status.hidden = true; }, 4000);
      }
    });
    return pending;
  };
}

export const loadBattle = deferred(() => import('../battle-runtime.js'));
export const loadActivities = deferred(() => import('../activities.js'));
