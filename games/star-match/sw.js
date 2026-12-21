importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'star-match-';
const CACHE_NAME = `${CACHE_PREFIX}v19`;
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
  './',
  './index.html',
  './cover.webp',
  './manifest.webmanifest',
  './icons/icon.svg',
  './css/star-match.css',
  './js/engine.js',
  './js/render.js',
  './js/audio.js',
  './js/app.js',
  '../../shared/app-kit.js',
  '../../shared/screen-awake.js',
  '../../shared/game-shell.js',
  '../../shared/canvas-path.js',
  '../../shared/juice.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
