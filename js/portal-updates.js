// An older installed app serves its cached menu for *every* query string.
// Only intercept links if that installation is missing the current entry module.
// Never register a worker at the portal or refresh a match in another tab.
const games = [
  ['./games/goldhand/', 'js/engine.js'],
  ['./games/dice-forge/', 'js/engine.js'],
  ['./games/lucky-vault/', 'js/engine.js'],
  ['./games/orbit-metro/', 'js/engine.js'],
  ['./games/tactical-breach/', 'js/engine.js'],
  ['./games/hexa-isle/', 'js/engine.js'],
  ['./games/tile-zen/', 'js/engine.js'],
  ['./games/star-match/', 'js/engine.js'],
  ['./games/fusion-2048/', 'js/engine.js'],
  ['./games/sweep-zero/', 'js/engine.js'],
  ['./games/orbit-survivor/', 'js/engine.js'],
  ['./games/neon-slither/', 'js/engine.js'],
  ['./games/core-stack/', 'js/engine.js'],
  ['./games/planet-merge/', 'js/engine.js'],
  ['./games/aegis-defense/', 'js/engine.js'],
  ['./games/star-core-arena/', 'js/main.js'],
  ['./pdf-forge/', 'js/pdf-writer.js'],
  ['./text-forge/', 'js/engine.js'],
  ['./unit-calc/', 'js/engine.js'],
  ['./pass-vault/', 'js/crypto.js'],
  ['./camera-pwa/', 'js/photo.js'],
  ['./pixel-lab/', 'js/zip.js'],
  ['./chroma-lab/', 'js/lut.js'],
  ['./qr-studio/', 'js/qr-encode.js'],
];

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

export function bindGameUpdates() {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return;
  const dialog = document.getElementById('game-update');
  const title = document.getElementById('update-title');
  const status = dialog.querySelector('p');
  const fallback = dialog.querySelector('a');
  let attempt = 0;
  for (const [path, feature] of games) {
    const scope = new URL(path, document.baseURI).href;
    const featureUrl = new URL(feature, scope).href;
    const current = async reg => !reg.installing && !reg.waiting &&
      reg.active?.state === 'activated' && Boolean(await caches.match(featureUrl));
    const links = document.querySelectorAll('a[href^="' + path + '"]');
    const stop = new AbortController();
    const installed = (async () => {
      const reg = await navigator.serviceWorker.getRegistration(scope);
      if (reg?.scope !== scope || !reg.active) return null;
      if (await current(reg)) return null;
      return reg;
    })().catch(() => null);
    installed.then(reg => { if (!reg) stop.abort(); });
    for (const link of links) link.addEventListener('click', async event => {
      if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      const id = ++attempt;
      const url = link.href;
      const reg = await installed;
      if (id !== attempt) return;
      if (!reg) return location.assign(url);
      title.textContent = '正在准备新版本';
      status.textContent = '正在更新本机的离线版本，完成后会自动进入。';
      fallback.hidden = true;
      dialog.showModal();
      let ready = false;
      try {
        ready = await current(reg) || (navigator.onLine && await activateUpdate(reg) && await current(reg));
      } catch { /* Leave the old installation available if the connection fails. */ }
      if (ready) stop.abort();
      if (id !== attempt || !dialog.open) return;
      if (ready) {
        dialog.close();
        location.assign(url);
      } else {
        title.textContent = '新版本需要更新';
        status.textContent = '联网后可以再试。本地已缓存的版本仍然可以玩。';
        fallback.href = scope;
        fallback.hidden = false;
      }
    }, { signal: stop.signal });
  }
}
