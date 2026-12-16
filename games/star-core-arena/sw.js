const CACHE_PREFIX = 'star-core-arena-';
const CACHE_NAME = `${CACHE_PREFIX}v95`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './css/tokens.css',
  './css/layout.css',
  './css/hud.css',
  './css/lobby.css',
  './css/multiplayer.css',
  './vendor/peerjs-1.5.5.min.js',
  './js/main.js',
  './js/app.js',
  './js/audio/sound-engine.js',
  './js/core/config.js',
  './js/core/constants.js',
  './js/core/heroes.js',
  './js/core/match-score.js',
  './js/core/math.js',
  './js/core/roster.js',
  './js/core/skill-targeting.js',
  './js/core/skills-data.js',
  './js/engine/ai-perception.js',
  './js/engine/ai-steering.js',
  './js/engine/ai.js',
  './js/engine/arena-events.js',
  './js/engine/basic-attack.js',
  './js/engine/combat.js',
  './js/engine/damage.js',
  './js/engine/death-respawn.js',
  './js/engine/hazards.js',
  './js/engine/nav-graph.js',
  './js/engine/objectives.js',
  './js/engine/progression.js',
  './js/engine/projectiles.js',
  './js/engine/skill-executors.js',
  './js/engine/skills.js',
  './js/engine/unit.js',
  './js/engine/world-camera.js',
  './js/engine/world-scoreboard.js',
  './js/engine/world-spawner.js',
  './js/engine/world-vfx.js',
  './js/engine/world.js',
  './js/net/codec-input.js',
  './js/net/codec-snapshot.js',
  './js/net/codec.js',
  './js/net/events.js',
  './js/net/guest-sync.js',
  './js/net/match-summary.js',
  './js/net/messages.js',
  './js/net/multiplayer.js',
  './js/net/net-input.js',
  './js/net/room-session.js',
  './js/net/room-view.js',
  './js/net/snapshot-encode.js',
  './js/net/sync.js',
  './js/net/transport.js',
  './js/platform/career.js',
  './js/platform/fullscreen.js',
  './js/platform/poster.js',
  './js/platform/profile-store.js',
  './js/platform/qrcode.js',
  './js/platform/screen-awake.js',
  './js/platform/storage.js',
  './js/render/arena-deck.js',
  './js/render/arena-structures.js',
  './js/render/arena.js',
  './js/render/edge-indicators.js',
  './js/render/effects-guides.js',
  './js/render/effects-projectiles.js',
  './js/render/effects.js',
  './js/render/entities.js',
  './js/render/minimap.js',
  './js/render/nameplate.js',
  './js/render/overlay.js',
  './js/render/renderer.js',
  './js/render/sprites.js',
  './js/ui/career-modal.js',
  './js/ui/hud.js',
  './js/ui/input-desktop.js',
  './js/ui/input-touch.js',
  './js/ui/input.js',
  './js/ui/lobby.js',
  './js/ui/scoreboard-view.js',
];

function normalizeCacheKey(reqUrl) {
  const clean = new URL(reqUrl.href);
  clean.search = '';
  clean.hash = '';
  return clean.href;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.map((name) =>
            name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME ? caches.delete(name) : null
          )
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.open(CACHE_NAME).then((cache) => cache.match('./index.html')))
    );
    return;
  }

  const cacheKey = normalizeCacheKey(reqUrl);
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(cacheKey).then((cached) => {
        const netFetch = fetch(event.request)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              cache.put(cacheKey, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);

        return cached || netFetch;
      })
    )
  );
});
