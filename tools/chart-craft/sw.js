importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'chart-craft-';
const CACHE_NAME = `${CACHE_PREFIX}v10`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './icons/icon.svg',
  './css/chart-craft.css',
  './js/app.js',
  './js/engine.js',
  './js/render.js',
  '../../shared/app-kit.js',
  '../../shared/fx.css',
  '../../shared/mobile.css',
  '../../shared/mobile.js',
  '../../shared/ui.css',
  '../../shared/view-transition.js',
  '../../shared/vendor/papaparse.esm.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
