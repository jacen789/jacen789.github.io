importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'focus-pulse-';
const CACHE_NAME = `${CACHE_PREFIX}v5`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './icons/icon.svg',
  './css/focus-pulse.css',
  './js/engine.js',
  './js/app.js',
  '../../shared/app-kit.js',
  '../../shared/celebrate.js',
  '../../shared/fx.css',
  '../../shared/game-storage.js',
  '../../shared/mobile.css',
  '../../shared/mobile.js',
  '../../shared/rng.js',
  '../../shared/screen-awake.js',
  '../../shared/synth.js',
  '../../shared/ui.css',
  '../../shared/vendor/confetti.esm.js',
  '../../shared/view-transition.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
