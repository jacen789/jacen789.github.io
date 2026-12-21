importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'pdf-forge-';
const CACHE_NAME = `${CACHE_PREFIX}v20`;
const APP_SHELL = [
  '../../shared/fx.css',
  '../../shared/ui.css',
  '../../shared/mobile.css',
  '../../shared/mobile.js',
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './css/pdf-forge.css',
  './js/pdf-writer.js',
  './js/render.js',
  './js/app.js',
  './icons/icon.svg',
  '../../shared/app-kit.js',
  '../../shared/game-storage.js',
  '../../shared/canvas-path.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
