importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'dice-forge-';
const CACHE_NAME = `${CACHE_PREFIX}v20`;
const APP_SHELL = [
  '../../shared/celebrate.js',
  '../../shared/fx.css',
  '../../shared/ui.css',
  '../../shared/rng.js',
  '../../shared/synth.js',
  '../../shared/vendor/confetti.esm.js',
  '../../shared/view-transition.js',
  '../../shared/game-storage.js',
  '../../shared/mobile.js',
  '../../shared/mobile.css',
  './',
  './index.html',
  './cover.webp',
  './manifest.webmanifest',
  './icons/icon.svg',
  './css/dice-forge.css',
  './js/data.js',
  './js/engine.js',
  './js/audio.js',
  './js/arena-stage.js',
  './js/app.js',
  '../../shared/app-kit.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
