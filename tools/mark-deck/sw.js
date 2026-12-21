importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'mark-deck-';
const CACHE_NAME = `${CACHE_PREFIX}v10`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './icons/icon.svg',
  './css/mark-deck.css',
  './js/app.js',
  './js/engine.js',
  '../../shared/app-kit.js',
  '../../shared/fx.css',
  '../../shared/mobile.css',
  '../../shared/mobile.js',
  '../../shared/ui.css',
  '../../shared/view-transition.js',
  '../../shared/vendor/dompurify.esm.js',
  '../../shared/vendor/marked.esm.js',
  '../../shared/game-storage.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
