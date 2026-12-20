importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'qr-studio-';
const CACHE_NAME = `${CACHE_PREFIX}v14`;
const APP_SHELL = [
  '../../shared/fx.css',
  '../../shared/view-transition.js',
  '../../shared/mobile.css',
  '../../shared/mobile.js',
  './',
  './index.html',
  './manifest.webmanifest',
  './cover.webp',
  './css/qr-studio.css',
  './js/qr-encode.js',
  './js/render.js',
  './js/app.js',
  './icons/icon.svg',
  '../../shared/app-kit.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
