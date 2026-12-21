importScripts('../../shared/sw-shell.js');

const CACHE_PREFIX = 'camera-pwa-';
const CACHE_NAME = `${CACHE_PREFIX}v30`;
const APP_SHELL = [
  '../../shared/exif.js',
  '../../shared/fx.css',
  '../../shared/synth.js',
  '../../shared/mobile.js',
  './',
  './index.html',
  './manifest.webmanifest',
  './css/camera.css',
  './js/app.js',
  './js/recipes.js',
  './js/exif.js',
  './js/gl-preview.js',
  './js/photo.js',
  './js/shutter-audio.js',
  './studio.webp',
  './sample.webp',
  './icons/icon-72x72.svg',
  './icons/icon-96x96.svg',
  './icons/icon-128x128.svg',
  './icons/icon-144x144.svg',
  './icons/icon-152x152.svg',
  './icons/icon-192x192.svg',
  './icons/icon-384x384.svg',
  './icons/icon-512x512.svg',
  '../../shared/app-kit.js',
  '../../shared/game-storage.js',
  '../../shared/canvas-path.js',
  '../../shared/screen-awake.js',
];

registerAppShell(CACHE_PREFIX, CACHE_NAME, APP_SHELL);
