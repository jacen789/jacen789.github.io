/**
 * Unified zero-DOM, bounds-checked JPEG APP1 / TIFF / EXIF binary reader.
 * Shared across camera-pwa and pixel-lab to eliminate duplicate binary EXIF parsing.
 */

const EXIF_ASCII_DECODER = new TextDecoder('latin1');

const TIFF_TYPE_SIZES = Object.freeze({
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  7: 1, // UNDEFINED
  9: 4, // SLONG
  10: 8, // SRATIONAL
});

export function toDataView(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  return null;
}

function readTagValue(view, tiffStart, entryOffset, littleEndian) {
  if (entryOffset + 12 > view.byteLength) return null;
  const type = view.getUint16(entryOffset + 2, littleEndian);
  const count = view.getUint32(entryOffset + 4, littleEndian);
  const unitSize = TIFF_TYPE_SIZES[type];
  if (!unitSize || count === 0) return null;

  const totalBytes = unitSize * count;
  if (totalBytes > 65536) return null;

  const dataOffset = totalBytes <= 4
    ? entryOffset + 8
    : tiffStart + view.getUint32(entryOffset + 8, littleEndian);
  if (dataOffset < tiffStart || dataOffset + totalBytes > view.byteLength) return null;

  if (type === 2) {
    const bytes = new Uint8Array(view.buffer, view.byteOffset + dataOffset, totalBytes);
    const raw = EXIF_ASCII_DECODER.decode(bytes);
    const nul = raw.indexOf('\0');
    const cleaned = (nul >= 0 ? raw.slice(0, nul) : raw).trim();
    return cleaned || null;
  }
  if (type === 3) {
    if (count === 1) return view.getUint16(dataOffset, littleEndian);
    const arr = [];
    for (let i = 0; i < count; i += 1) arr.push(view.getUint16(dataOffset + i * 2, littleEndian));
    return arr;
  }
  if (type === 4) {
    if (count === 1) return view.getUint32(dataOffset, littleEndian);
    const arr = [];
    for (let i = 0; i < count; i += 1) arr.push(view.getUint32(dataOffset + i * 4, littleEndian));
    return arr;
  }
  if (type === 5) {
    const readRat = (off) => {
      const num = view.getUint32(off, littleEndian);
      const den = view.getUint32(off + 4, littleEndian);
      return den === 0 ? null : num / den;
    };
    if (count === 1) return readRat(dataOffset);
    const arr = [];
    for (let i = 0; i < count; i += 1) arr.push(readRat(dataOffset + i * 8));
    return arr;
  }
  if (type === 9) {
    if (count === 1) return view.getInt32(dataOffset, littleEndian);
    const arr = [];
    for (let i = 0; i < count; i += 1) arr.push(view.getInt32(dataOffset + i * 4, littleEndian));
    return arr;
  }
  if (type === 10) {
    const readSRat = (off) => {
      const num = view.getInt32(off, littleEndian);
      const den = view.getInt32(off + 4, littleEndian);
      return den === 0 ? null : num / den;
    };
    if (count === 1) return readSRat(dataOffset);
    const arr = [];
    for (let i = 0; i < count; i += 1) arr.push(readSRat(dataOffset + i * 8));
    return arr;
  }
  if (type === 1 || type === 7) {
    if (count === 1) return view.getUint8(dataOffset);
    return Array.from(new Uint8Array(view.buffer, view.byteOffset + dataOffset, totalBytes));
  }
  return null;
}

function readIfdTags(view, tiffStart, ifdRelOffset, littleEndian) {
  const tags = new Map();
  if (!ifdRelOffset || ifdRelOffset <= 0) return tags;
  const dirOffset = tiffStart + ifdRelOffset;
  if (dirOffset < tiffStart || dirOffset + 2 > view.byteLength) return tags;

  const entryCount = view.getUint16(dirOffset, littleEndian);
  if (entryCount > 512) return tags;

  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = dirOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    const value = readTagValue(view, tiffStart, entryOffset, littleEndian);
    if (value !== null) tags.set(tag, value);
  }
  return tags;
}

/**
 * Locate the first JPEG APP1 Exif segment and decode IFD0, Exif SubIFD, and GPS SubIFD tag maps.
 * Returns null if the input is not a JPEG or has no readable EXIF TIFF header.
 */
export function readJpegExifRaw(input) {
  const view = toDataView(input);
  if (!view || view.byteLength < 12) return null;
  if (view.getUint16(0, false) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset += 1;
    if (offset >= view.byteLength) break;

    const marker = view.getUint8(offset);
    offset += 1;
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

        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
        const ifd0 = readIfdTags(view, tiffStart, firstIfdOffset, littleEndian);
        const exifPointer = ifd0.get(0x8769);
        const gpsPointer = ifd0.get(0x8825);
        const exifIfd = typeof exifPointer === 'number'
          ? readIfdTags(view, tiffStart, exifPointer, littleEndian)
          : new Map();
        const gpsIfd = typeof gpsPointer === 'number'
          ? readIfdTags(view, tiffStart, gpsPointer, littleEndian)
          : new Map();

        return {
          byteOrder: littleEndian ? 'II' : 'MM',
          ifd0,
          exifIfd,
          gpsIfd,
        };
      }
    }
    offset += segLen;
  }
  return null;
}
