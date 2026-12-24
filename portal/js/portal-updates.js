// Observe the browser's update. An installed worker can still be waiting
// for a match in another tab to finish using the previous release.
export async function activateUpdate(registration, signal, onWaiting) {
  if (signal?.aborted) return false;
  if (!registration.installing && !registration.waiting && registration.active?.state === 'activated') {
    await registration.update();
  }
  const worker = registration.installing || registration.waiting || registration.active;
  if (signal?.aborted || !worker || worker.state === 'redundant') return false;
  if (worker.state === 'activated') return true;
  return new Promise(resolve => {
    function changed() {
      if (!signal?.aborted) {
        if (worker.state === 'installed') onWaiting?.();
        if (worker.state !== 'activated' && worker.state !== 'redundant') return;
      }
      worker.removeEventListener('statechange', changed);
      signal?.removeEventListener('abort', changed);
      resolve(!signal?.aborted && worker.state === 'activated');
    }
    worker.addEventListener('statechange', changed);
    signal?.addEventListener('abort', changed);
    changed();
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

// Both launch links always use native navigation. A cached game can run even
// while the browser is fetching the next release or storage isn't responding.
export function bindAppUpdates() {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return;
  const card = document.querySelector('.card[data-release]');
  const scope = card.querySelector('.card-link').href;
  const release = { scope, slug: card.id, version: Number(card.dataset.release) };
  const note = card.querySelector('.pitch');
  const intro = note.textContent;
  const incomplete = '更新未完成，仍可进入游戏。';
  let check;

  async function refresh() {
    check?.abort();
    const controller = new AbortController();
    check = controller;
    const { signal } = controller;
    // Bound the lifetime of the hint and listeners, not the installation.
    const timer = setTimeout(() => controller.abort(), 10000);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      if (note.textContent !== intro) note.textContent = intro;
    }, { once: true });

    try {
      const reg = await navigator.serviceWorker.getRegistration(scope);
      if (signal.aborted || reg?.scope !== scope || !reg.active) return;
      const current = () => !reg.installing && !reg.waiting &&
        reg.active?.state === 'activated' && hasRelease(caches, release);
      if (await current() || signal.aborted) return;
      if (navigator.onLine === false) {
        note.textContent = '当前离线，可先玩本机版。';
        return;
      }
      note.textContent = '正在后台更新，可先玩本机版。';
      const ready = await activateUpdate(reg, signal, () => {
        note.textContent = '新版已下载，关闭旧游戏页后启用。';
      }) && await current();
      if (!signal.aborted) note.textContent = ready ? '新版已就绪。' : incomplete;
    } catch {
      // A denied storage lookup doesn't tell us that an update was needed.
      if (!signal.aborted && note.textContent !== intro) note.textContent = incomplete;
    }
  }

  window.addEventListener('pageshow', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('pagehide', () => check?.abort());
}
