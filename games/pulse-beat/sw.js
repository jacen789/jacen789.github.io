importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'pulse-beat-';
const CACHE_NAME = `${CACHE_PREFIX}v13`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './icons/icon.svg',
  './css/pulse-beat.css',
  './js/app.js',
  './js/audio.js',
  './js/engine.js',
  './js/render.js',
  '../../shared/app-kit.js',
  '../../shared/canvas-path.js',
  '../../shared/celebrate.js',
  '../../shared/fx.css',
  '../../shared/game-shell.js',
  '../../shared/game-storage.js',
  '../../shared/juice.js',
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
