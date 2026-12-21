importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'aegis-defense-';
const CACHE_NAME = `${CACHE_PREFIX}v22`;
const APP_SHELL = [
  '../../shared/celebrate.js',
  '../../shared/fx.css',
  '../../shared/synth.js',
  '../../shared/vendor/confetti.esm.js',
  '../../shared/view-transition.js',
  '../../shared/screen-awake.js',
  '../../shared/game-storage.js',
  '../../shared/canvas-path.js',
  '../../shared/mobile.js',
  '../../shared/mobile.css',
  './',
  './index.html',
  './cover.webp',
  './manifest.webmanifest',
  './icons/icon.svg',
  './css/aegis-defense.css',
  './js/maps.js',
  './js/engine.js',
  './js/render.js',
  './js/audio.js',
  './js/app.js',
  '../../shared/app-kit.js',
  '../../shared/game-shell.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
