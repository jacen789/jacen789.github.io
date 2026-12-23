// An older installed app serves its cached menu for *every* query string.
// Only intercept links if that installation is missing the current entry module.
// Never register a worker at the portal or refresh a match in another tab.
export async function activateUpdate(registration) {
  if (!registration.installing && !registration.waiting && registration.active?.state === 'activated') {
    await registration.update();
  }
  const worker = registration.installing || registration.waiting || registration.active;
  if (!worker || worker.state === 'redundant') return false;
  if (worker.state === 'activated') return true;
  return new Promise(resolve => {
    function changed() {
      if (worker.state !== 'activated' && worker.state !== 'redundant') return;
      worker.removeEventListener('statechange', changed);
      resolve(worker.state === 'activated');
    }
    worker.addEventListener('statechange', changed);
  });
}

export function bindAppUpdates() {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return;
  const dialog = document.getElementById('game-update');
  const title = document.getElementById('update-title');
  const status = dialog.querySelector('p');
  const fallback = dialog.querySelector('a');
  let attempt = 0;
  const scopes = new Set([...document.querySelectorAll('a.card-link')].map(link => link.href));

  // A daily link can change destination after midnight or when another tab saves a result.
  // Resolve its current scope at activation time, keeping ordinary external links native.
  document.addEventListener('click', async event => {
    const link = event.target.closest?.('a[href]');
    if (!link || link === fallback || event.defaultPrevented || event.button ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || link.target || link.hasAttribute('download')) return;
    const url = link.href;
    const scope = url.split(/[?#]/, 1)[0];
    if (!scopes.has(scope)) return;
    event.preventDefault();
    const id = ++attempt;
    const featureUrl = new URL('js/app.js', scope).href;
    const current = async reg => !reg.installing && !reg.waiting &&
      reg.active?.state === 'activated' && Boolean(await caches.match(featureUrl));
    let reg;
    try {
      reg = await navigator.serviceWorker.getRegistration(scope);
      if (reg?.scope !== scope || !reg?.active || await current(reg)) reg = null;
    } catch { reg = null; }
    if (id !== attempt) return;
    if (!reg) return location.assign(url);

    title.textContent = '正在准备新版本';
    status.textContent = '正在更新本机的离线版本，完成后会自动进入。';
    fallback.hidden = true;
    link.closest('dialog[open]')?.close();
    dialog.showModal();
    let ready = false;
    try {
      ready = navigator.onLine && await activateUpdate(reg) && await current(reg);
    } catch { /* Leave the old installation available if the connection fails. */ }
    if (id !== attempt || !dialog.open) return;
    if (ready) {
      dialog.close();
      location.assign(url);
    } else {
      title.textContent = '新版本需要更新';
      status.textContent = '联网后可以再试，也可以继续使用本机缓存的版本。';
      fallback.href = url;
      fallback.hidden = false;
    }
  });
}
