importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'sketch-pad-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './icons/icon.svg',
  './css/sketch-pad.css',
  './js/engine.js',
  './js/app.js',
  '../../shared/app-kit.js',
  '../../shared/fx.css',
  '../../shared/mobile.css',
  '../../shared/mobile.js',
  '../../shared/ui.css',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
