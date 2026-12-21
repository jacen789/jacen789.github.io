importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'prism-runner-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './icons/icon.svg',
  './css/prism-runner.css',
  './js/engine.js',
  './js/render.js',
  './js/app.js',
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
