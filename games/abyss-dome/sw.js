importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'abyss-dome-';
const CACHE_NAME = `${CACHE_PREFIX}v24`;
const APP_SHELL = [
  '../../shared/celebrate.js',
  '../../shared/fx.css',
  '../../shared/ui.css',
  '../../shared/rng.js',
  '../../shared/synth.js',
  '../../shared/vendor/confetti.esm.js',
  '../../shared/view-transition.js',
  '../../shared/screen-awake.js',
  '../../shared/mobile.css',
  '../../shared/dialog.js',
  '../../shared/canvas-path.js',
  '../../shared/mobile.js',
  './',
  './index.html',
  './cover.webp',
  './manifest.webmanifest',
  './icons/icon.svg',
  './css/abyss-dome.css',
  './js/data.js',
  './js/daily-seed.js',
  './js/engine.js',
  './js/render.js',
  './js/audio.js',
  './js/app.js',
  '../../shared/app-kit.js',
  '../../shared/game-shell.js',
  '../../shared/game-storage.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
