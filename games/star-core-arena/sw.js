const CACHE_PREFIX = 'star-core-arena-';
const CACHE_NAME = `${CACHE_PREFIX}v99`;
const APP_SHELL = [
  './',
  './index.html',
  './orbit.webp',
  './pilots.webp',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './css/tokens.css',
  './css/layout.css',
  './css/hud.css',
  './css/lobby.css',
  './css/command.css',
  './css/breaker.css',
  './js/engine/breaker.js',
  './js/render/breaker.js',
  './js/ui/breaker.js',
  './js/engine/command-battle.js',
  './js/engine/command-history.js',
  './js/engine/solo-assist.js',
  './js/render/command.js',
  './js/ui/command.js',
  './css/multiplayer.css',
  './vendor/peerjs-1.5.5.min.js',
  './js/main.js',
  './js/app.js',
  './js/audio/sound-engine.js',
  './js/core/config.js',
  './js/core/battle-guide.js',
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
  './js/ui/pilot-tips.js',
  './js/ui/scoreboard-view.js',
];

// Cache the whole release together. Do not mix a new document with old modules.
const shellUrls = new Set(APP_SHELL.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([...shellUrls].map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const obsolete = names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME);
    await Promise.all(obsolete.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  if (!shellUrls.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(url.href) || fetch(event.request);
  })());
});
