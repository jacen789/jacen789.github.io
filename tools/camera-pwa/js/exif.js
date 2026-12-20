/**
 * Shooting telemetry EXIF helpers for TrueView Camera, backed by shared/exif.js.
 */

import { readJpegExifRaw } from '../../../shared/exif.js';

export const SAMPLE_EXIF = Object.freeze({
  make: 'TRUEVIEW',
  model: 'M35 · SAMPLE',
  lens: '35mm f/2 ASPH',
  focalLength: 35,
  focalLength35: 35,
  fNumber: 2,
  exposureTime: 1 / 250,
  iso: 200,
  exposureBias: -0.3,
  dateTime: '2026:10:18 17:12:04',
});

export function parseExif(input) {
  const raw = readJpegExifRaw(input);
  if (!raw) return null;
  const { ifd0, exifIfd } = raw;
  const meta = {};

  if (typeof ifd0.get(0x010f) === 'string') meta.make = ifd0.get(0x010f);
  if (typeof ifd0.get(0x0110) === 'string') meta.model = ifd0.get(0x0110);
  if (typeof ifd0.get(0x0112) === 'number') meta.orientation = ifd0.get(0x0112);
  if (typeof ifd0.get(0x0132) === 'string') meta.dateTime = ifd0.get(0x0132);

  if (typeof exifIfd.get(0x9003) === 'string') meta.dateTime = exifIfd.get(0x9003);
  if (typeof exifIfd.get(0xa433) === 'string') meta.lensMake = exifIfd.get(0xa433);
  if (typeof exifIfd.get(0xa434) === 'string') meta.lens = exifIfd.get(0xa434);
  const isoVal = exifIfd.get(0x8827) ?? exifIfd.get(0x8833);
  if (typeof isoVal === 'number') meta.iso = isoVal;
  else if (Array.isArray(isoVal) && typeof isoVal[0] === 'number') meta.iso = isoVal[0];
  if (typeof exifIfd.get(0xa405) === 'number') meta.focalLength35 = exifIfd.get(0xa405);
  if (typeof exifIfd.get(0x920a) === 'number') meta.focalLength = exifIfd.get(0x920a);
  if (typeof exifIfd.get(0x829d) === 'number') meta.fNumber = exifIfd.get(0x829d);
  if (typeof exifIfd.get(0x829a) === 'number') meta.exposureTime = exifIfd.get(0x829a);
  if (typeof exifIfd.get(0x9204) === 'number') meta.exposureBias = exifIfd.get(0x9204);

  return Object.keys(meta).length ? meta : null;
}

export function formatShutter(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  if (sec >= 1) {
    return (Number.isInteger(sec) ? String(sec) : sec.toFixed(1).replace(/\.0$/, '')) + 's';
  }
  const denom = Math.round(1 / sec);
  return denom >= 2 ? `1/${denom}s` : `${sec.toFixed(2)}s`;
}

export function formatAperture(f) {
  if (!Number.isFinite(f) || f <= 0) return '';
  return `f/${(Math.round(f * 10) / 10).toString()}`;
}

export function formatFocal(focal, focal35) {
  const value = Number.isFinite(focal35) && focal35 > 0 ? focal35 : focal;
  if (!Number.isFinite(value) || value <= 0) return '';
  return `${Math.round(value)}mm`;
}

export function formatExifDate(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const m = raw.match(/^(\d{4})[:\-/.](\d{2})[:\-/.](\d{2})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return raw.slice(0, 16);
  return m[4] ? `${m[1]}.${m[2]}.${m[3]} ${m[4]}:${m[5]}` : `${m[1]}.${m[2]}.${m[3]}`;
}

export function formatCameraTitle(exif) {
  if (!exif) return 'TRUEVIEW';
  const make = (exif.make || '').trim();
  const model = (exif.model || '').trim();
  if (model && make && model.toUpperCase().startsWith(make.toUpperCase())) return model;
  if (make && model) return `${make} ${model}`;
  return model || make || 'TRUEVIEW';
}

export function formatExposureLine(exif) {
  if (!exif) return '';
  const parts = [];
  const focal = formatFocal(exif.focalLength, exif.focalLength35);
  const f = formatAperture(exif.fNumber);
  const shutter = formatShutter(exif.exposureTime);
  if (focal) parts.push(focal);
  if (f) parts.push(f);
  if (shutter) parts.push(shutter);
  if (Number.isFinite(exif.iso) && exif.iso > 0) parts.push(`ISO ${Math.round(exif.iso)}`);
  if (Number.isFinite(exif.exposureBias) && Math.abs(exif.exposureBias) >= 0.05) {
    const sign = exif.exposureBias > 0 ? '+' : '';
    parts.push(`${sign}${exif.exposureBias.toFixed(1)} EV`);
  }
  return parts.join(' · ');
}
