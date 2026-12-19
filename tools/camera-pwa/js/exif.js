/**
 * Lightweight, zero-dependency, bounds-checked JPEG EXIF (APP1 / TIFF) parser.
 * Extracts core shooting telemetry locally without leaving the device.
 */

const EXIF_TAG_IDS = Object.freeze({
  MAKE: 0x010f,
  MODEL: 0x0110,
  ORIENTATION: 0x0112,
  DATE_TIME: 0x0132,
  EXIF_IFD: 0x8769,
  EXPOSURE_TIME: 0x829a,
  F_NUMBER: 0x829d,
  ISO: 0x8827,
  ISO_ALT: 0x8833,
  DATE_TIME_ORIGINAL: 0x9003,
  EXPOSURE_BIAS: 0x9204,
  FOCAL_LENGTH: 0x920a,
  FOCAL_35MM: 0xa405,
  LENS_MAKE: 0xa433,
  LENS_MODEL: 0xa434,
});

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

function readAscii(view, offset, count) {
  if (offset < 0 || count <= 0 || offset + count > view.byteLength) return '';
  let out = '';
  for (let i = 0; i < count; i++) {
    const code = view.getUint8(offset + i);
    if (code === 0) break;
    if (code >= 0x20 && code <= 0x7e) out += String.fromCharCode(code);
  }
  return out.trim();
}

function readRational(view, offset, littleEndian, signed = false) {
  if (offset < 0 || offset + 8 > view.byteLength) return null;
  const num = signed ? view.getInt32(offset, littleEndian) : view.getUint32(offset, littleEndian);
  const den = signed ? view.getInt32(offset + 4, littleEndian) : view.getUint32(offset + 4, littleEndian);
  if (!den) return null;
  const val = num / den;
  return Number.isFinite(val) ? val : null;
}

function readIfd(view, tiffStart, ifdOffset, littleEndian, target) {
  const base = tiffStart + ifdOffset;
  if (base < tiffStart || base + 2 > view.byteLength) return;
  const entries = view.getUint16(base, littleEndian);
  if (entries > 512) return;

  const typeSize = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  for (let i = 0; i < entries; i++) {
    const entry = base + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, littleEndian);
    const type = view.getUint16(entry + 2, littleEndian);
    const count = view.getUint32(entry + 4, littleEndian);
    const unit = typeSize[type];
    if (!unit || count === 0 || count > 4096) continue;
    const totalBytes = unit * count;
    const valueOffset = totalBytes <= 4 ? entry + 8 : tiffStart + view.getUint32(entry + 8, littleEndian);
    if (valueOffset < tiffStart || valueOffset + totalBytes > view.byteLength) continue;

    switch (tag) {
      case EXIF_TAG_IDS.MAKE:
        if (type === 2) target.make = readAscii(view, valueOffset, count);
        break;
      case EXIF_TAG_IDS.MODEL:
        if (type === 2) target.model = readAscii(view, valueOffset, count);
        break;
      case EXIF_TAG_IDS.LENS_MAKE:
        if (type === 2) target.lensMake = readAscii(view, valueOffset, count);
        break;
      case EXIF_TAG_IDS.LENS_MODEL:
        if (type === 2) target.lens = readAscii(view, valueOffset, count);
        break;
      case EXIF_TAG_IDS.DATE_TIME_ORIGINAL:
        if (type === 2) target.dateTime = readAscii(view, valueOffset, count);
        break;
      case EXIF_TAG_IDS.DATE_TIME:
        if (type === 2 && !target.dateTime) target.dateTime = readAscii(view, valueOffset, count);
        break;
      case EXIF_TAG_IDS.ORIENTATION:
        if (type === 3) target.orientation = view.getUint16(valueOffset, littleEndian);
        break;
      case EXIF_TAG_IDS.ISO:
      case EXIF_TAG_IDS.ISO_ALT:
        if (!target.iso) {
          if (type === 3) target.iso = view.getUint16(valueOffset, littleEndian);
          else if (type === 4) target.iso = view.getUint32(valueOffset, littleEndian);
        }
        break;
      case EXIF_TAG_IDS.FOCAL_35MM:
        if (type === 3) target.focalLength35 = view.getUint16(valueOffset, littleEndian);
        break;
      case EXIF_TAG_IDS.FOCAL_LENGTH:
        if (type === 5) target.focalLength = readRational(view, valueOffset, littleEndian, false);
        break;
      case EXIF_TAG_IDS.F_NUMBER:
        if (type === 5) target.fNumber = readRational(view, valueOffset, littleEndian, false);
        break;
      case EXIF_TAG_IDS.EXPOSURE_TIME:
        if (type === 5) target.exposureTime = readRational(view, valueOffset, littleEndian, false);
        break;
      case EXIF_TAG_IDS.EXPOSURE_BIAS:
        if (type === 10) target.exposureBias = readRational(view, valueOffset, littleEndian, true);
        break;
      case EXIF_TAG_IDS.EXIF_IFD:
        if (type === 4) target._exifIfd = view.getUint32(valueOffset, littleEndian);
        break;
      default:
        break;
    }
  }
}

/**
 * Parse EXIF metadata from a JPEG ArrayBuffer or Uint8Array.
 * Returns null if the buffer is not a JPEG or carries no readable EXIF header.
 */
export function parseExif(input) {
  if (!input) return null;
  const view = input instanceof ArrayBuffer
    ? new DataView(input)
    : ArrayBuffer.isView(input)
      ? new DataView(input.buffer, input.byteOffset, input.byteLength)
      : null;
  if (!view || view.byteLength < 12) return null;
  if (view.getUint16(0, false) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset >= view.byteLength) break;
    const marker = view.getUint8(offset++);
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (offset + 2 > view.byteLength) break;
    const segLen = view.getUint16(offset, false);
    if (segLen < 2 || offset + segLen > view.byteLength) break;

    if (marker === 0xe1 && segLen >= 16) {
      const hdr = offset + 2;
      if (
        view.getUint32(hdr, false) === 0x45786966 && // "Exif"
        view.getUint16(hdr + 4, false) === 0x0000
      ) {
        const tiffStart = hdr + 6;
        const endian = view.getUint16(tiffStart, false);
        const littleEndian = endian === 0x4949;
        if (!littleEndian && endian !== 0x4d4d) return null;
        if (view.getUint16(tiffStart + 2, littleEndian) !== 42) return null;
        const firstIfd = view.getUint32(tiffStart + 4, littleEndian);
        const meta = {};
        readIfd(view, tiffStart, firstIfd, littleEndian, meta);
        if (meta._exifIfd) {
          readIfd(view, tiffStart, meta._exifIfd, littleEndian, meta);
          delete meta._exifIfd;
        }
        return Object.keys(meta).length ? meta : null;
      }
    }
    offset += segLen;
  }
  return null;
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
