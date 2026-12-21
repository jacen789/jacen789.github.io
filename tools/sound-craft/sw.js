importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'sound-craft-';
const CACHE_NAME = `${CACHE_PREFIX}v10`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './icons/icon.svg',
  './css/sound-craft.css',
  './js/app.js',
  './js/engine.js',
  '../../shared/app-kit.js',
  '../../shared/fx.css',
  '../../shared/mobile.css',
  '../../shared/mobile.js',
  '../../shared/ui.css',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
