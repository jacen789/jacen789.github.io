/**
 * Pure zero-DOM binary JPEG APP1 EXIF parser, builder, and formatters.
 * Supports Little-Endian ("II") and Big-Endian ("MM") TIFF headers,
 * IFD0, Exif SubIFD, and GPS SubIFD detection/parsing.
 */

const asciiDecoder = new TextDecoder('latin1');
const asciiEncoder = new TextEncoder();

const TYPE_SIZES = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  7: 1, // UNDEFINED
  9: 4, // SLONG
  10: 8, // SRATIONAL
};

const ORIENTATION_LABELS = {
  1: '正常 (0°)',
  2: '水平镜像',
  3: '旋转 180°',
  4: '垂直镜像',
  5: '镜像 + 顺时针 90°',
  6: '顺时针 90°',
  7: '镜像 + 逆时针 90°',
  8: '逆时针 90°',
};

function toDataView(input) {
  if (input instanceof ArrayBuffer) {
    return new DataView(input);
  }
  if (ArrayBuffer.isView(input)) {
    return new DataView(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

function createEmptyExif() {
  return {
    hasExif: false,
    byteOrder: null,
    make: null,
    model: null,
    dateTimeOriginal: null,
    exposureTime: null,
    exposureTimeText: null,
    fNumber: null,
    fNumberText: null,
    iso: null,
    focalLength: null,
    focalLengthText: null,
    orientation: null,
    lensModel: null,
    hasGps: false,
    gps: null,
  };
}

function readTagValue(view, tiffStart, entryOffset, littleEndian) {
  const byteLength = view.byteLength;
  if (entryOffset + 12 > byteLength) return null;

  const type = view.getUint16(entryOffset + 2, littleEndian);
  const count = view.getUint32(entryOffset + 4, littleEndian);
  const unitSize = TYPE_SIZES[type];
  if (!unitSize || count === 0) return null;

  const totalBytes = unitSize * count;
  if (totalBytes > 65536) return null;

  const dataOffset =
    totalBytes <= 4
      ? entryOffset + 8
      : tiffStart + view.getUint32(entryOffset + 8, littleEndian);

  if (dataOffset < tiffStart || dataOffset + totalBytes > byteLength) {
    return null;
  }

  if (type === 2) {
    const bytes = new Uint8Array(view.buffer, view.byteOffset + dataOffset, totalBytes);
    const raw = asciiDecoder.decode(bytes);
    const nullIdx = raw.indexOf('\0');
    const cleaned = (nullIdx >= 0 ? raw.slice(0, nullIdx) : raw).trim();
    return cleaned || null;
  }

  if (type === 3) {
    if (count === 1) return view.getUint16(dataOffset, littleEndian);
    const arr = [];
    for (let i = 0; i < count; i += 1) {
      arr.push(view.getUint16(dataOffset + i * 2, littleEndian));
    }
    return arr;
  }

  if (type === 4) {
    if (count === 1) return view.getUint32(dataOffset, littleEndian);
    const arr = [];
    for (let i = 0; i < count; i += 1) {
      arr.push(view.getUint32(dataOffset + i * 4, littleEndian));
    }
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
    for (let i = 0; i < count; i += 1) {
      arr.push(readRat(dataOffset + i * 8));
    }
    return arr;
  }

  if (type === 9) {
    if (count === 1) return view.getInt32(dataOffset, littleEndian);
    const arr = [];
    for (let i = 0; i < count; i += 1) {
      arr.push(view.getInt32(dataOffset + i * 4, littleEndian));
    }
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
    for (let i = 0; i < count; i += 1) {
      arr.push(readSRat(dataOffset + i * 8));
    }
    return arr;
  }

  if (type === 1 || type === 7) {
    if (count === 1) return view.getUint8(dataOffset);
    return Array.from(new Uint8Array(view.buffer, view.byteOffset + dataOffset, totalBytes));
  }

  return null;
}

function readIfd(view, tiffStart, ifdRelOffset, littleEndian) {
  const tags = new Map();
  if (ifdRelOffset <= 0) return tags;
  const dirOffset = tiffStart + ifdRelOffset;
  if (dirOffset + 2 > view.byteLength) return tags;

  const entryCount = view.getUint16(dirOffset, littleEndian);
  if (entryCount > 256) return tags;

  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = dirOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    const value = readTagValue(view, tiffStart, entryOffset, littleEndian);
    if (value !== null) {
      tags.set(tag, value);
    }
  }
  return tags;
}

export function formatExposureTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds >= 1) {
    const rounded = Number(seconds.toFixed(1));
    return `${rounded} s`;
  }
  const denom = Math.round(1 / seconds);
  if (denom > 0 && Math.abs(1 / denom - seconds) / seconds < 0.08) {
    return `1/${denom} s`;
  }
  return `${Number(seconds.toFixed(3))} s`;
}

export function formatFNumber(fNumber) {
  if (!Number.isFinite(fNumber) || fNumber <= 0) return null;
  const rounded = Number(fNumber.toFixed(1));
  return `f/${rounded}`;
}

export function formatFocalLength(mm) {
  if (!Number.isFinite(mm) || mm <= 0) return null;
  const rounded = Math.abs(mm - Math.round(mm)) < 0.05 ? Math.round(mm) : Number(mm.toFixed(1));
  return `${rounded} mm`;
}

function dmsToDecimal(dms, ref) {
  if (!Array.isArray(dms) || dms.length < 3) return null;
  const [deg, min, sec] = dms;
  if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
  let dec = deg + min / 60 + sec / 3600;
  if (ref === 'S' || ref === 'W') dec = -Math.abs(dec);
  return Number(dec.toFixed(5));
}

/**
 * Parses JPEG APP1 EXIF metadata from an ArrayBuffer or TypedArray.
 */
export function parseJpegExif(input) {
  const result = createEmptyExif();
  const view = toDataView(input);
  if (!view || view.byteLength < 12) return result;

  // Must start with JPEG SOI marker 0xFFD8
  if (view.getUint16(0, false) !== 0xffd8) return result;

  let offset = 2;
  const len = view.byteLength;

  while (offset + 4 <= len) {
    // Skip any 0xFF fill bytes before marker
    if (view.getUint8(offset) !== 0xff) break;
    while (offset < len && view.getUint8(offset) === 0xff) {
      offset += 1;
    }
    if (offset >= len) break;

    const marker = view.getUint8(offset);
    offset += 1;

    // SOS (0xDA) or EOI (0xD9) ends metadata headers
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length field (RST0..RST7, TEM)
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;

    if (offset + 2 > len) break;
    const segLen = view.getUint16(offset, false);
    if (segLen < 2 || offset + segLen > len) break;

    // APP1 marker (0xE1) with "Exif\0\0" header
    if (marker === 0xe1 && segLen >= 16) {
      const sigOff = offset + 2;
      const isExifHeader =
        view.getUint8(sigOff) === 0x45 && // E
        view.getUint8(sigOff + 1) === 0x78 && // x
        view.getUint8(sigOff + 2) === 0x69 && // i
        view.getUint8(sigOff + 3) === 0x66 && // f
        view.getUint8(sigOff + 4) === 0x00 &&
        view.getUint8(sigOff + 5) === 0x00;

      if (isExifHeader) {
        const tiffStart = sigOff + 6;
        if (tiffStart + 8 <= offset + segLen) {
          const byteOrderMark = view.getUint16(tiffStart, false);
          let littleEndian = null;
          if (byteOrderMark === 0x4949) {
            littleEndian = true;
            result.byteOrder = 'II';
          } else if (byteOrderMark === 0x4d4d) {
            littleEndian = false;
            result.byteOrder = 'MM';
          }

          if (littleEndian !== null && view.getUint16(tiffStart + 2, littleEndian) === 0x002a) {
            result.hasExif = true;
            const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
            const ifd0 = readIfd(view, tiffStart, ifd0Offset, littleEndian);

            if (typeof ifd0.get(0x010f) === 'string') result.make = ifd0.get(0x010f);
            if (typeof ifd0.get(0x0110) === 'string') result.model = ifd0.get(0x0110);
            if (typeof ifd0.get(0x0112) === 'number') result.orientation = ifd0.get(0x0112);
            if (typeof ifd0.get(0x0132) === 'string') result.dateTimeOriginal = ifd0.get(0x0132);

            // Exif SubIFD
            const exifIfdPtr = ifd0.get(0x8769);
            if (typeof exifIfdPtr === 'number' && exifIfdPtr > 0) {
              const exifIfd = readIfd(view, tiffStart, exifIfdPtr, littleEndian);

              if (typeof exifIfd.get(0x9003) === 'string') {
                result.dateTimeOriginal = exifIfd.get(0x9003);
              }
              const exp = exifIfd.get(0x829a);
              if (typeof exp === 'number' && Number.isFinite(exp)) {
                result.exposureTime = exp;
                result.exposureTimeText = formatExposureTime(exp);
              }
              const fn = exifIfd.get(0x829d);
              if (typeof fn === 'number' && Number.isFinite(fn)) {
                result.fNumber = fn;
                result.fNumberText = formatFNumber(fn);
              }
              const isoRaw = exifIfd.get(0x8827);
              if (typeof isoRaw === 'number') {
                result.iso = isoRaw;
              } else if (Array.isArray(isoRaw) && typeof isoRaw[0] === 'number') {
                result.iso = isoRaw[0];
              }
              const focal = exifIfd.get(0x920a);
              if (typeof focal === 'number' && Number.isFinite(focal)) {
                result.focalLength = focal;
                result.focalLengthText = formatFocalLength(focal);
              }
              if (typeof exifIfd.get(0xa434) === 'string') {
                result.lensModel = exifIfd.get(0xa434);
              }
            }

            // GPS SubIFD
            const gpsIfdPtr = ifd0.get(0x8825);
            if (typeof gpsIfdPtr === 'number' && gpsIfdPtr > 0) {
              const gpsIfd = readIfd(view, tiffStart, gpsIfdPtr, littleEndian);
              if (gpsIfd.size > 0) {
                result.hasGps = true;
                const latRef = gpsIfd.get(0x0001);
                const latDms = gpsIfd.get(0x0002);
                const lngRef = gpsIfd.get(0x0003);
                const lngDms = gpsIfd.get(0x0004);
                const lat = dmsToDecimal(latDms, latRef);
                const lng = dmsToDecimal(lngDms, lngRef);
                if (lat !== null && lng !== null) {
                  const latDir = lat >= 0 ? 'N' : 'S';
                  const lngDir = lng >= 0 ? 'E' : 'W';
                  result.gps = {
                    lat,
                    lng,
                    text: `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lng).toFixed(4)}° ${lngDir}`,
                  };
                }
              }
            }

            return result;
          }
        }
      }
    }

    offset += segLen;
  }

  return result;
}

/**
 * Formats parsed EXIF metadata into human-readable summary fields.
 */
export function formatExifSummary(exif) {
  if (!exif || !exif.hasExif) {
    return {
      hasExif: false,
      camera: null,
      settings: null,
      dateTime: null,
      orientationLabel: null,
      gpsAlert: false,
      gpsText: null,
      line: '未检测到 EXIF 元数据',
    };
  }

  let camera = null;
  if (exif.make && exif.model) {
    const makeLower = exif.make.toLowerCase();
    const modelLower = exif.model.toLowerCase();
    const makeFirstWord = makeLower.split(/\s+/)[0];
    camera = modelLower.startsWith(makeLower) || (makeFirstWord && modelLower.startsWith(makeFirstWord))
      ? exif.model
      : `${exif.make} ${exif.model}`;
  } else {
    camera = exif.model || exif.make || null;
  }

  const exposureParts = [
    exif.focalLengthText || formatFocalLength(exif.focalLength),
    exif.fNumberText || formatFNumber(exif.fNumber),
    exif.exposureTimeText || formatExposureTime(exif.exposureTime),
    Number.isFinite(exif.iso) ? `ISO ${exif.iso}` : null,
  ].filter(Boolean);

  const settings = exposureParts.length > 0 ? exposureParts.join(' · ') : null;

  let dateTime = null;
  if (typeof exif.dateTimeOriginal === 'string' && exif.dateTimeOriginal.trim()) {
    dateTime = exif.dateTimeOriginal.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');
  }

  const orientationLabel = exif.orientation
    ? ORIENTATION_LABELS[exif.orientation] || `方向 ${exif.orientation}`
    : null;

  const gpsAlert = Boolean(exif.hasGps);
  const gpsText = exif.gps?.text || (gpsAlert ? '包含地理位置标记' : null);

  const lineParts = [camera, settings].filter(Boolean);
  const line = lineParts.length > 0 ? lineParts.join(' · ') : '已检测到 EXIF 元数据';

  return {
    hasExif: true,
    camera,
    settings,
    dateTime,
    orientationLabel,
    gpsAlert,
    gpsText,
    line,
  };
}

/**
 * Formats a byte count into a concise human-readable string (B / KB / MB / GB).
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb.toFixed(2)} MB`;
  }
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

/**
 * Builds a valid binary JPEG APP1 EXIF segment (including 0xFFE1 marker & length)
 * for sample photo generation or testing.
 */
export function buildExifApp1Segment(meta = {}, { littleEndian = true } = {}) {
  const entries0 = [];
  const entriesExif = [];
  const entriesGps = [];

  const toAsciiBytes = (str) => {
    const raw = asciiEncoder.encode(str);
    const out = new Uint8Array(raw.length + 1);
    out.set(raw);
    out[raw.length] = 0;
    return out;
  };

  const pushAscii = (list, tag, str) => {
    if (!str) return;
    const bytes = toAsciiBytes(str);
    list.push({ tag, type: 2, count: bytes.length, bytes });
  };
  const pushShort = (list, tag, val) => {
    if (!Number.isFinite(val)) return;
    list.push({ tag, type: 3, count: 1, value: val >>> 0 });
  };
  const pushLong = (list, tag, val) => {
    list.push({ tag, type: 4, count: 1, value: val >>> 0 });
  };
  const pushRational = (list, tag, pairs) => {
    const buf = new ArrayBuffer(pairs.length * 8);
    const dv = new DataView(buf);
    pairs.forEach(([num, den], idx) => {
      dv.setUint32(idx * 8, num >>> 0, littleEndian);
      dv.setUint32(idx * 8 + 4, den >>> 0, littleEndian);
    });
    list.push({ tag, type: 5, count: pairs.length, bytes: new Uint8Array(buf) });
  };

  if (meta.make) pushAscii(entries0, 0x010f, meta.make);
  if (meta.model) pushAscii(entries0, 0x0110, meta.model);
  if (Number.isFinite(meta.orientation)) pushShort(entries0, 0x0112, meta.orientation);

  if (meta.exposureTime) pushRational(entriesExif, 0x829a, [meta.exposureTime]);
  if (meta.fNumber) pushRational(entriesExif, 0x829d, [meta.fNumber]);
  if (Number.isFinite(meta.iso)) pushShort(entriesExif, 0x8827, meta.iso);
  if (meta.dateTimeOriginal) pushAscii(entriesExif, 0x9003, meta.dateTimeOriginal);
  if (meta.focalLength) pushRational(entriesExif, 0x920a, [meta.focalLength]);
  if (meta.lensModel) pushAscii(entriesExif, 0xa434, meta.lensModel);

  if (meta.gps) {
    const latAbs = Math.abs(meta.gps.lat);
    const lngAbs = Math.abs(meta.gps.lng);
    const toDms = (deg) => {
      const d = Math.floor(deg);
      const mFloat = (deg - d) * 60;
      const m = Math.floor(mFloat);
      const s = Math.round((mFloat - m) * 60 * 100);
      return [
        [d, 1],
        [m, 1],
        [s, 100],
      ];
    };
    pushAscii(entriesGps, 0x0001, meta.gps.lat >= 0 ? 'N' : 'S');
    pushRational(entriesGps, 0x0002, toDms(latAbs));
    pushAscii(entriesGps, 0x0003, meta.gps.lng >= 0 ? 'E' : 'W');
    pushRational(entriesGps, 0x0004, toDms(lngAbs));
  }

  const hasExifIfd = entriesExif.length > 0;
  const hasGpsIfd = entriesGps.length > 0;

  if (hasExifIfd) pushLong(entries0, 0x8769, 0); // placeholder
  if (hasGpsIfd) pushLong(entries0, 0x8825, 0); // placeholder

  const serializeIfd = (entries, startOffset) => {
    const dirSize = 2 + entries.length * 12 + 4;
    let extraOffset = startOffset + dirSize;
    const chunks = [];
    const header = new Uint8Array(dirSize);
    const dv = new DataView(header.buffer);
    dv.setUint16(0, entries.length, littleEndian);

    entries.forEach((entry, i) => {
      const off = 2 + i * 12;
      dv.setUint16(off, entry.tag, littleEndian);
      dv.setUint16(off + 2, entry.type, littleEndian);
      dv.setUint32(off + 4, entry.count, littleEndian);

      if (entry.bytes) {
        if (entry.bytes.length <= 4) {
          header.set(entry.bytes, off + 8);
        } else {
          dv.setUint32(off + 8, extraOffset, littleEndian);
          chunks.push(entry.bytes);
          extraOffset += entry.bytes.length;
          if (entry.bytes.length % 2 === 1) {
            chunks.push(new Uint8Array([0]));
            extraOffset += 1;
          }
        }
      } else if (entry.type === 3) {
        dv.setUint16(off + 8, entry.value, littleEndian);
      } else if (entry.type === 4) {
        dv.setUint32(off + 8, entry.value, littleEndian);
      }
    });

    // Next IFD offset = 0
    dv.setUint32(2 + entries.length * 12, 0, littleEndian);

    const out = new Uint8Array(extraOffset - startOffset);
    out.set(header, 0);
    let cursor = header.length;
    for (const chunk of chunks) {
      out.set(chunk, cursor);
      cursor += chunk.length;
    }
    return { bytes: out, endOffset: extraOffset };
  };

  // First pass to determine IFD0 end offset
  const ifd0Start = 8;
  const pass1 = serializeIfd(entries0, ifd0Start);
  let cursor = pass1.endOffset;

  let exifIfdBytes = new Uint8Array(0);
  let gpsIfdBytes = new Uint8Array(0);

  if (hasExifIfd) {
    const ptrEntry = entries0.find((e) => e.tag === 0x8769);
    ptrEntry.value = cursor;
    const res = serializeIfd(entriesExif, cursor);
    exifIfdBytes = res.bytes;
    cursor = res.endOffset;
  }

  if (hasGpsIfd) {
    const ptrEntry = entries0.find((e) => e.tag === 0x8825);
    ptrEntry.value = cursor;
    const res = serializeIfd(entriesGps, cursor);
    gpsIfdBytes = res.bytes;
    cursor = res.endOffset;
  }

  // Re-serialize IFD0 with real sub-IFD pointers
  const finalIfd0 = serializeIfd(entries0, ifd0Start).bytes;

  const tiffLen = cursor;
  const app1PayloadLen = 6 + tiffLen; // "Exif\0\0" + TIFF
  const segLen = 2 + app1PayloadLen;
  const out = new Uint8Array(2 + segLen);
  const dv = new DataView(out.buffer);

  dv.setUint16(0, 0xffe1, false);
  dv.setUint16(2, segLen, false);
  out.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 4);

  const tiffBase = 10;
  dv.setUint16(tiffBase, littleEndian ? 0x4949 : 0x4d4d, false);
  dv.setUint16(tiffBase + 2, 0x002a, littleEndian);
  dv.setUint32(tiffBase + 4, ifd0Start, littleEndian);

  out.set(finalIfd0, tiffBase + ifd0Start);
  let writePos = tiffBase + ifd0Start + finalIfd0.length;
  if (exifIfdBytes.length > 0) {
    out.set(exifIfdBytes, writePos);
    writePos += exifIfdBytes.length;
  }
  if (gpsIfdBytes.length > 0) {
    out.set(gpsIfdBytes, writePos);
  }

  return out;
}

/**
 * Injects an APP1 EXIF segment immediately after the SOI (0xFFD8) marker of a JPEG buffer.
 */
export function injectExifIntoJpeg(jpegBytes, app1Segment) {
  const src = jpegBytes instanceof Uint8Array ? jpegBytes : new Uint8Array(jpegBytes);
  if (src.length < 2 || src[0] !== 0xff || src[1] !== 0xd8) {
    throw new Error('Input buffer is not a valid JPEG starting with 0xFFD8');
  }
  const out = new Uint8Array(src.length + app1Segment.length);
  out.set(src.subarray(0, 2), 0);
  out.set(app1Segment, 2);
  out.set(src.subarray(2), 2 + app1Segment.length);
  return out;
}
