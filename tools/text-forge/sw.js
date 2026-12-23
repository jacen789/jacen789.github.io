importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'text-forge-';
const CACHE_NAME = `${CACHE_PREFIX}v27`;
const APP_SHELL = [
  '../../shared/fx.css',
  '../../shared/ui.css',
  '../../shared/vendor/diff.esm.js',
  '../../shared/vendor/papaparse.esm.js',
  '../../shared/view-transition.js',
  '../../shared/mobile.css',
  '../../shared/mobile.js',
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './icons/icon.svg',
  './css/text-forge.css',
  './js/engine.js',
  './js/worker.js',
  './js/app.js',
  '../../shared/app-kit.js',
  '../../shared/game-storage.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
