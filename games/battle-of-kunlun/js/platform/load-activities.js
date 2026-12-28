// One module boundary keeps the initial shared dependency graph small.
// It also lets the service worker serve the whole feature set offline.
let pending;

export function loadActivities() {
  if (pending) return pending;
  const status = document.getElementById('activity-status');
  const show = text => {
    status.textContent = text;
    status.hidden = false;
  };
  const timer = setTimeout(() => show('正在载入…'), 450);
  pending = import('../activities.js').then(module => {
    status.hidden = true;
    return module;
  }, () => {
    pending = null;
    show('未能载入，请联网后刷新');
    setTimeout(() => { status.hidden = true; }, 4000);
    return null;
  }).finally(() => clearTimeout(timer));
  return pending;
}
