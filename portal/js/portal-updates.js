// Older installations may have the same app.js URL but serve a different UI.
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

// An old portal tab can launch a more recent installation too. Only a
// finished cache in this work’s own scope can satisfy the requested version.
export async function hasRelease(storage, { slug, version, scope }) {
  const prefix = slug + '-v';
  const names = await storage.keys();
  for (const cacheName of names) {
    if (cacheName.startsWith(prefix) && Number(cacheName.slice(prefix.length)) >= version
      && await storage.match(scope, { cacheName })) return true;
  }
  return false;
}

export function bindAppUpdates() {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return async () => null;
  const dialog = document.getElementById('game-update');
  const title = document.getElementById('update-title');
  const status = dialog.querySelector('p');
  const fallback = dialog.querySelector('a');
  const releases = new Map([...document.querySelectorAll('.card[data-release]')].map(card => {
    const scope = card.querySelector('a.card-link').href;
    return [scope, { slug: card.id, version: Number(card.dataset.release), scope }];
  }));
  let attempt = 0;

  async function pendingUpdate(scope) {
    const release = releases.get(scope);
    if (!release) return null;
    try {
      const reg = await navigator.serviceWorker.getRegistration(scope);
      if (reg?.scope !== scope || !reg.active) return null;
      const current = () => !reg.installing && !reg.waiting &&
        reg.active?.state === 'activated' && hasRelease(caches, release);
      if (await current()) return null;
      return async () => {
        try {
          return navigator.onLine && await activateUpdate(reg) && await current();
        } catch { return false; }
      };
    } catch { return null; } // Browser storage restrictions must not block ordinary links.
  }

  // Resolve at activation: the next daily destination can change at midnight.
  document.addEventListener('click', async event => {
    const link = event.target.closest?.('a[href]');
    if (!link || link === fallback || event.defaultPrevented || event.button ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || link.target || link.hasAttribute('download')) return;
    const url = link.href;
    const target = url.split(/[?#]/, 1)[0];
    const scope = target.endsWith('/classic.html') ? new URL('./', target).href : target;
    if (!releases.has(scope)) return;
    event.preventDefault();
    const id = ++attempt;
    const update = await pendingUpdate(scope);
    if (id !== attempt) return;
    if (!update) return location.assign(url);

    title.textContent = '正在准备新版本';
    status.textContent = '正在更新本机的离线版本，完成后会自动进入。';
    fallback.hidden = true;
    link.closest('dialog[open]')?.close();
    dialog.showModal();
    const ready = await update();
    if (id !== attempt || !dialog.open) return;
    if (ready) {
      dialog.close();
      location.assign(url);
    } else {
      title.textContent = '离线版本尚未更新';
      status.textContent = '联网后可以再试，也可以继续使用本机缓存的版本。';
      // Before classic.html existed, the original root was the classic menu.
      let cached = true;
      try { cached = Boolean(await caches.match(target)); } catch { /* allow navigation */ }
      if (id !== attempt || !dialog.open) return;
      fallback.href = cached ? url : scope + url.slice(target.length);
      fallback.hidden = false;
    }
  });
  return pendingUpdate;
}
