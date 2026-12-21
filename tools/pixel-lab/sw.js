importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'pixel-lab-';
const CACHE_NAME = `${CACHE_PREFIX}v21`;
const APP_SHELL = [
  '../../shared/exif.js',
  '../../shared/fx.css',
  '../../shared/ui.css',
  '../../shared/mobile.css',
  '../../shared/mobile.js',
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './css/pixel-lab.css',
  './js/exif.js',
  './js/processor.js',
  './js/zip.js',
  './js/app.js',
  './icons/icon.svg',
  '../../shared/app-kit.js',
  '../../shared/game-storage.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
