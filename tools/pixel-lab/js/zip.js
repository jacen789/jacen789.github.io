/**
 * Pure zero-dependency PKZIP (Store method 0, UTF-8 EFS flag 0x0800) archive builder
 * and IEEE 802.3 CRC-32 checksum implementation.
 *
 * Designed for already-compressed image payloads (WebP / JPEG / PNG / AVIF):
 * instant zero-overhead lossless packaging compatible with macOS Archive Utility,
 * Windows Explorer, Linux unzip, and Python zipfile.
 * Cleanly importable in Node.js with zero DOM dependencies.
 */

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

const ZIP_VERSION_MADE_BY = 20;
const ZIP_VERSION_NEEDED = 20;
const ZIP_FLAG_UTF8 = 0x0800;
const ZIP_METHOD_STORE = 0;

const LOCAL_HEADER_FIXED_SIZE = 30;
const CENTRAL_HEADER_FIXED_SIZE = 46;
const EOCD_FIXED_SIZE = 22;

const MAX_ZIP_ENTRIES = 0xffff;
const MAX_ZIP_NAME_BYTES = 0xffff;
const MAX_ZIP_ARCHIVE_BYTES = 0xffffffff;

const utf8Encoder = new TextEncoder();

// Precompute canonical IEEE 802.3 CRC-32 lookup table (reversed polynomial 0xEDB88320).
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let bit = 0; bit < 8; bit += 1) {
    c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function toUint8Array(data) {
  if (data instanceof Uint8Array) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  throw new TypeError('ZIP entry data must be a Uint8Array, ArrayBuffer, or ArrayBufferView');
}

/**
 * Computes the standard IEEE 802.3 CRC-32 checksum for binary data.
 * Canonical check value: crc32(utf8("123456789")) === 0xcbf43926.
 *
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} data
 * @returns {number} Unsigned 32-bit CRC-32 integer
 */
export function crc32(data) {
  const bytes = toUint8Array(data);
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Encodes a JavaScript Date into MS-DOS 16-bit time & date fields for ZIP headers.
 */
function encodeDosDateTime(dateInput) {
  const date =
    dateInput instanceof Date && Number.isFinite(dateInput.getTime())
      ? dateInput
      : new Date();
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const secondsHalf = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (secondsHalf & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Sanitizes a ZIP entry path to strip unsafe drive letters, backslashes, NUL bytes,
 * and path traversal segments while preserving valid UTF-8 characters.
 */
export function sanitizeZipEntryName(rawName, fallback = 'file') {
  const cleaned = String(rawName ?? '')
    .replace(/\0/g, '')
    .replace(/\\/g, '/')
    .replace(/^[a-zA-Z]:/, '');

  const segments = cleaned
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');

  return segments.length > 0 ? segments.join('/') : fallback;
}

/**
 * Splits a sanitized archive path into directory prefix, filename stem, and extension.
 */
function splitZipPath(entryName) {
  const slashIdx = entryName.lastIndexOf('/');
  const dir = slashIdx >= 0 ? entryName.slice(0, slashIdx + 1) : '';
  const base = slashIdx >= 0 ? entryName.slice(slashIdx + 1) : entryName;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx > 0) {
    return {
      dir,
      stem: base.slice(0, dotIdx),
      ext: base.slice(dotIdx),
    };
  }
  return { dir, stem: base, ext: '' };
}

/**
 * Deduplicates a filename against an already-seen case-insensitive Set,
 * appending "-2", "-3", ... before the extension when collisions occur.
 */
function claimUniqueEntryName(rawName, usedLower) {
  const normalized = sanitizeZipEntryName(rawName);
  let candidate = normalized;
  if (usedLower.has(candidate.toLowerCase())) {
    const { dir, stem, ext } = splitZipPath(normalized);
    let suffix = 2;
    do {
      candidate = `${dir}${stem}-${suffix}${ext}`;
      suffix += 1;
    } while (usedLower.has(candidate.toLowerCase()));
  }
  usedLower.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Builds a standard PKZIP (method 0 Store, UTF-8 filename flag 0x0800) archive
 * from an iterable of `{ name: string, data: Uint8Array, mtime?: Date }` entries.
 *
 * @param {Iterable<{ name: string, data: Uint8Array | ArrayBuffer | ArrayBufferView, mtime?: Date }>} entries
 * @param {{ mtime?: Date }} [options]
 * @returns {Uint8Array}
 */
export function createZip(entries = [], options = {}) {
  const list = Array.isArray(entries) ? entries : [...entries];
  if (list.length > MAX_ZIP_ENTRIES) {
    throw new RangeError(`ZIP entry count (${list.length}) exceeds standard 16-bit limit (${MAX_ZIP_ENTRIES})`);
  }

  const defaultMtime = options?.mtime ?? new Date();
  const usedLower = new Set();
  const records = [];

  let localCursor = 0;
  let centralDirSize = 0;

  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    if (!entry || typeof entry !== 'object') {
      throw new TypeError(`Invalid ZIP entry at index ${i}`);
    }

    const uniqueName = claimUniqueEntryName(entry.name || `file-${i + 1}`, usedLower);
    const nameBytes = utf8Encoder.encode(uniqueName);
    if (nameBytes.byteLength > MAX_ZIP_NAME_BYTES) {
      throw new RangeError(`ZIP entry filename exceeds ${MAX_ZIP_NAME_BYTES} UTF-8 bytes: ${uniqueName}`);
    }

    const data = toUint8Array(entry.data);
    const checksum = crc32(data);
    const { dosTime, dosDate } = encodeDosDateTime(entry.mtime ?? defaultMtime);

    records.push({
      name: uniqueName,
      nameBytes,
      data,
      crc: checksum,
      dosTime,
      dosDate,
      localHeaderOffset: localCursor,
    });

    localCursor += LOCAL_HEADER_FIXED_SIZE + nameBytes.byteLength + data.byteLength;
    centralDirSize += CENTRAL_HEADER_FIXED_SIZE + nameBytes.byteLength;
  }

  const centralDirOffset = localCursor;
  const totalSize = centralDirOffset + centralDirSize + EOCD_FIXED_SIZE;
  if (totalSize > MAX_ZIP_ARCHIVE_BYTES) {
    throw new RangeError(`ZIP archive size (${totalSize} bytes) exceeds 4 GiB standard ZIP limit`);
  }

  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  // 1. Write Local File Headers + raw file payloads
  let pos = 0;
  for (const rec of records) {
    view.setUint32(pos, LOCAL_FILE_HEADER_SIG, true);
    view.setUint16(pos + 4, ZIP_VERSION_NEEDED, true);
    view.setUint16(pos + 6, ZIP_FLAG_UTF8, true);
    view.setUint16(pos + 8, ZIP_METHOD_STORE, true);
    view.setUint16(pos + 10, rec.dosTime, true);
    view.setUint16(pos + 12, rec.dosDate, true);
    view.setUint32(pos + 14, rec.crc, true);
    view.setUint32(pos + 18, rec.data.byteLength, true);
    view.setUint32(pos + 22, rec.data.byteLength, true);
    view.setUint16(pos + 26, rec.nameBytes.byteLength, true);
    view.setUint16(pos + 28, 0, true); // Extra field length
    pos += LOCAL_HEADER_FIXED_SIZE;

    output.set(rec.nameBytes, pos);
    pos += rec.nameBytes.byteLength;

    output.set(rec.data, pos);
    pos += rec.data.byteLength;
  }

  // 2. Write Central Directory File Headers
  for (const rec of records) {
    view.setUint32(pos, CENTRAL_DIR_HEADER_SIG, true);
    view.setUint16(pos + 4, ZIP_VERSION_MADE_BY, true);
    view.setUint16(pos + 6, ZIP_VERSION_NEEDED, true);
    view.setUint16(pos + 8, ZIP_FLAG_UTF8, true);
    view.setUint16(pos + 10, ZIP_METHOD_STORE, true);
    view.setUint16(pos + 12, rec.dosTime, true);
    view.setUint16(pos + 14, rec.dosDate, true);
    view.setUint32(pos + 16, rec.crc, true);
    view.setUint32(pos + 20, rec.data.byteLength, true);
    view.setUint32(pos + 24, rec.data.byteLength, true);
    view.setUint16(pos + 28, rec.nameBytes.byteLength, true);
    view.setUint16(pos + 30, 0, true); // Extra field length
    view.setUint16(pos + 32, 0, true); // File comment length
    view.setUint16(pos + 34, 0, true); // Disk number start
    view.setUint16(pos + 36, 0, true); // Internal file attributes
    view.setUint32(pos + 38, 0, true); // External file attributes
    view.setUint32(pos + 42, rec.localHeaderOffset, true);
    pos += CENTRAL_HEADER_FIXED_SIZE;

    output.set(rec.nameBytes, pos);
    pos += rec.nameBytes.byteLength;
  }

  // 3. Write End of Central Directory Record (EOCD)
  view.setUint32(pos, EOCD_SIG, true);
  view.setUint16(pos + 4, 0, true); // Number of this disk
  view.setUint16(pos + 6, 0, true); // Disk where central directory starts
  view.setUint16(pos + 8, records.length, true); // Entries on this disk
  view.setUint16(pos + 10, records.length, true); // Total entries
  view.setUint32(pos + 12, centralDirSize, true);
  view.setUint32(pos + 16, centralDirOffset, true);
  view.setUint16(pos + 20, 0, true); // Archive comment length

  return output;
}

/**
 * Generates a dated batch archive filename: `pixel-lab-batch-YYYYMMDD.zip`.
 */
export function buildBatchZipFilename(dateInput = new Date()) {
  const date =
    dateInput instanceof Date && Number.isFinite(dateInput.getTime())
      ? dateInput
      : new Date();
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `pixel-lab-batch-${yyyy}${mm}${dd}.zip`;
}
