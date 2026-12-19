/**
 * PDF FORGE · Pure Zero-Dependency ISO PDF 1.4 Binary Writer
 * 100% DOM-free, Node & Browser compatible.
 *
 * Encodes one or more JPEG image buffers directly into a spec-compliant
 * PDF 1.4 binary Uint8Array with exact MediaBox coordinates, DCTDecode
 * Image XObjects, CTM content streams, UTF-16BE metadata support,
 * exact 20-byte xref offset table, trailer, startxref, and %%EOF.
 */

const ASCII_ENCODER = new TextEncoder();
const ASCII_DECODER = new TextDecoder('latin1');

/** Standard PDF page sizes in PostScript points (1 in = 72 pt). */
export const PAGE_SIZES = Object.freeze({
  a4: Object.freeze({
    id: 'a4',
    name: 'A4',
    label: 'A4 (210×297 mm)',
    widthPt: 595.28,
    heightPt: 841.89,
  }),
  letter: Object.freeze({
    id: 'letter',
    name: 'Letter',
    label: 'Letter (8.5×11 in)',
    widthPt: 612,
    heightPt: 792,
  }),
  '16:9': Object.freeze({
    id: '16:9',
    name: '16:9',
    label: '16:9 宽屏 (960×540 pt)',
    widthPt: 960,
    heightPt: 540,
  }),
  original: Object.freeze({
    id: 'original',
    name: 'Original',
    label: '原图无边距',
    widthPt: null,
    heightPt: null,
  }),
});

/** SOF markers containing JPEG image frame dimensions. */
const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3,
  0xc5, 0xc6, 0xc7,
  0xc9, 0xca, 0xcb,
  0xcd, 0xce, 0xcf,
]);

/**
 * Format a finite number cleanly for PDF syntax (never scientific notation).
 * @param {number} value
 * @returns {string}
 */
export function formatPdfNumber(value) {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10000) / 10000;
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(4).replace(/\.?0+$/, '');
}

/**
 * Encode a JS string as a PDF string object.
 * Uses literal ASCII string `(...)` when pure printable ASCII,
 * or UTF-16BE with BOM hex string `<FEFF...>` for Unicode/CJK text.
 * @param {string} text
 * @returns {string}
 */
export function encodePdfTextString(text) {
  const str = String(text ?? '');
  let isAscii = true;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) {
      isAscii = false;
      break;
    }
  }
  if (isAscii) {
    const escaped = str
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
    return `(${escaped})`;
  }
  const hexParts = ['FEFF'];
  for (let i = 0; i < str.length; i += 1) {
    hexParts.push(str.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0'));
  }
  return `<${hexParts.join('')}>`;
}

/**
 * Format a Date instance as PDF 1.4 date string `(D:YYYYMMDDHHmmSSZ)`.
 * @param {Date} [date]
 * @returns {string}
 */
export function formatPdfDate(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const pad2 = (n) => String(n).padStart(2, '0');
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  const hh = pad2(d.getUTCHours());
  const mm = pad2(d.getUTCMinutes());
  const ss = pad2(d.getUTCSeconds());
  return `(D:${y}${m}${day}${hh}${mm}${ss}Z)`;
}

/**
 * Normalize Uint8Array / ArrayBuffer / ArrayBufferView to Uint8Array.
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} input
 * @returns {Uint8Array | null}
 */
function toUint8Array(input) {
  if (!input) return null;
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

/**
 * Parse JPEG SOF segment to extract width, height, components, and bit depth.
 * Returns null if the buffer is not a valid JPEG or has no readable SOF frame.
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} rawBytes
 * @returns {{ width: number, height: number, components: number, bitsPerComponent: number, marker: number } | null}
 */
export function readJpegDimensions(rawBytes) {
  const bytes = toUint8Array(rawBytes);
  if (!bytes || bytes.byteLength < 11) return null;
  // Must start with SOI (0xFF 0xD8)
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

  let offset = 2;
  const len = bytes.byteLength;

  while (offset < len) {
    // Advance to next marker prefix 0xFF
    if (bytes[offset] !== 0xff) {
      return null;
    }
    while (offset < len && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= len) return null;

    const marker = bytes[offset];
    offset += 1;

    // EOI or SOS terminates header scanning
    if (marker === 0xd9 || marker === 0xda) {
      return null;
    }

    // Standalone markers without length prefix (TEM, RST0..RST7, SOI)
    if (marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    // Read 2-byte big-endian segment length (includes these 2 bytes)
    if (offset + 2 > len) return null;
    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    if (segLen < 2 || offset + segLen > len) return null;

    if (SOF_MARKERS.has(marker)) {
      if (segLen < 8) return null;
      const bitsPerComponent = bytes[offset + 2];
      const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
      const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
      const components = bytes[offset + 7];
      if (width <= 0 || height <= 0 || bitsPerComponent <= 0 || components <= 0) {
        return null;
      }
      return {
        width,
        height,
        components,
        bitsPerComponent,
        marker,
      };
    }

    offset += segLen;
  }

  return null;
}

/**
 * Resolve page dimensions in PDF points for a preset name or custom size object.
 * @param {string | { widthPt: number, heightPt: number }} pageSize
 * @param {number} imgWidth
 * @param {number} imgHeight
 * @param {number} [dpi=150]
 * @returns {{ widthPt: number, heightPt: number }}
 */
function resolvePageDimensionsPt(pageSize, imgWidth, imgHeight, dpi = 150) {
  const safeDpi = Number.isFinite(dpi) && dpi > 0 ? dpi : 150;

  if (pageSize && typeof pageSize === 'object') {
    const w = Number(pageSize.widthPt);
    const h = Number(pageSize.heightPt);
    if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
      return { widthPt: w, heightPt: h };
    }
  }

  const key = typeof pageSize === 'string' ? pageSize.toLowerCase() : 'a4';
  if (key === 'original' || key === 'fit' || key === 'fit-to-image') {
    const widthPt = Math.round(((imgWidth * 72) / safeDpi) * 100) / 100;
    const heightPt = Math.round(((imgHeight * 72) / safeDpi) * 100) / 100;
    return {
      widthPt: Math.max(1, widthPt),
      heightPt: Math.max(1, heightPt),
    };
  }

  const preset = PAGE_SIZES[key] || PAGE_SIZES.a4;
  return {
    widthPt: preset.widthPt,
    heightPt: preset.heightPt,
  };
}

/**
 * Compute PDF page box and centered image transform matrix placement in points.
 * PDF coordinate origin is bottom-left.
 *
 * @param {object} options
 * @param {string | { widthPt: number, heightPt: number }} [options.pageSize='a4']
 * @param {number} options.imgWidth - Pixel width of source image
 * @param {number} options.imgHeight - Pixel height of source image
 * @param {number} [options.marginPt=0] - Uniform margin in points
 * @param {number} [options.dpi=150] - Physical DPI used for 'original' fit-to-image
 * @param {'contain' | 'cover'} [options.fitMode='contain']
 * @returns {{
 *   pageWidthPt: number,
 *   pageHeightPt: number,
 *   xPt: number,
 *   yPt: number,
 *   drawWidthPt: number,
 *   drawHeightPt: number,
 *   scale: number,
 * }}
 */
export function computeImagePlacement({
  pageSize = 'a4',
  imgWidth,
  imgHeight,
  marginPt = 0,
  dpi = 150,
  fitMode = 'contain',
}) {
  if (!Number.isFinite(imgWidth) || imgWidth <= 0 || !Number.isFinite(imgHeight) || imgHeight <= 0) {
    throw new RangeError('imgWidth and imgHeight must be positive finite numbers');
  }

  const { widthPt: pageWidthPt, heightPt: pageHeightPt } = resolvePageDimensionsPt(
    pageSize,
    imgWidth,
    imgHeight,
    dpi,
  );

  const safeMargin = Math.max(
    0,
    Math.min(
      Number.isFinite(marginPt) ? marginPt : 0,
      pageWidthPt / 2 - 0.5,
      pageHeightPt / 2 - 0.5,
    ),
  );

  const availW = Math.max(1, pageWidthPt - safeMargin * 2);
  const availH = Math.max(1, pageHeightPt - safeMargin * 2);

  const scaleX = availW / imgWidth;
  const scaleY = availH / imgHeight;
  const scale = fitMode === 'cover' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);

  const drawWidthPt = imgWidth * scale;
  const drawHeightPt = imgHeight * scale;
  const xPt = (pageWidthPt - drawWidthPt) / 2;
  const yPt = (pageHeightPt - drawHeightPt) / 2;

  return {
    pageWidthPt,
    pageHeightPt,
    xPt,
    yPt,
    drawWidthPt,
    drawHeightPt,
    scale,
  };
}

/**
 * Determine PDF /ColorSpace name from JPEG component count.
 * @param {number} components
 * @returns {string}
 */
function colorSpaceForComponents(components) {
  if (components === 1) return '/DeviceGray';
  if (components === 4) return '/DeviceCMYK';
  return '/DeviceRGB';
}

/**
 * Build a complete, ISO-compliant multi-page PDF 1.4 binary Uint8Array from JPEG images.
 *
 * @param {Array<{
 *   jpegBytes: Uint8Array | ArrayBuffer | ArrayBufferView,
 *   width?: number,
 *   height?: number,
 *   pageSize?: string | { widthPt: number, heightPt: number },
 *   marginPt?: number,
 *   dpi?: number,
 *   fitMode?: 'contain' | 'cover',
 * }>} pages
 * @param {object} [meta]
 * @param {string} [meta.title]
 * @param {string} [meta.author]
 * @param {string} [meta.subject]
 * @param {string} [meta.creator]
 * @param {string} [meta.producer]
 * @param {Date} [meta.creationDate]
 * @returns {Uint8Array}
 */
export function buildPdfFromJpegs(pages, meta = {}) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('buildPdfFromJpegs requires at least one page');
  }

  // Validate and inspect all pages upfront
  const prepared = pages.map((page, idx) => {
    const jpegBytes = toUint8Array(page?.jpegBytes);
    if (!jpegBytes || jpegBytes.byteLength < 4) {
      throw new Error(`Page ${idx + 1} is missing valid jpegBytes`);
    }
    const sof = readJpegDimensions(jpegBytes);
    const width = Number.isFinite(page.width) && page.width > 0 ? Math.round(page.width) : sof?.width;
    const height = Number.isFinite(page.height) && page.height > 0 ? Math.round(page.height) : sof?.height;
    if (!width || !height) {
      throw new Error(`Page ${idx + 1} dimensions could not be determined from JPEG SOF header`);
    }
    const components = sof?.components || 3;
    const bitsPerComponent = sof?.bitsPerComponent || 8;
    const placement = computeImagePlacement({
      pageSize: page.pageSize ?? 'a4',
      imgWidth: width,
      imgHeight: height,
      marginPt: page.marginPt ?? 0,
      dpi: page.dpi ?? 150,
      fitMode: page.fitMode ?? 'contain',
    });

    return {
      jpegBytes,
      width,
      height,
      components,
      bitsPerComponent,
      placement,
    };
  });

  const chunks = [];
  let byteOffset = 0;

  const pushBytes = (bytes) => {
    chunks.push(bytes);
    byteOffset += bytes.byteLength;
  };
  const pushAscii = (str) => {
    pushBytes(ASCII_ENCODER.encode(str));
  };

  // PDF 1.4 Header + binary marker comment (ISO 32000-1 §7.5.2)
  pushAscii('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const pageCount = prepared.length;
  // Object IDs:
  // 1: Catalog
  // 2: Pages
  // For page i (0..pageCount-1):
  //   3 + i*3: Page
  //   4 + i*3: Image XObject
  //   5 + i*3: Content Stream
  // 3 + pageCount*3: Info dictionary
  const infoObjId = 3 + pageCount * 3;
  const totalObjects = infoObjId;
  const offsets = new Array(totalObjects + 1).fill(0);

  const beginObject = (objId) => {
    offsets[objId] = byteOffset;
    pushAscii(`${objId} 0 obj\n`);
  };

  const endObject = () => {
    pushAscii('endobj\n');
  };

  // 1 0 obj — Catalog
  beginObject(1);
  pushAscii('<< /Type /Catalog /Pages 2 0 R >>\n');
  endObject();

  // 2 0 obj — Pages root
  const kidRefs = prepared.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  beginObject(2);
  pushAscii(`<< /Type /Pages /Kids [${kidRefs}] /Count ${pageCount} >>\n`);
  endObject();

  // Page triples
  for (let i = 0; i < pageCount; i += 1) {
    const item = prepared[i];
    const pageObjId = 3 + i * 3;
    const imgObjId = 4 + i * 3;
    const contentObjId = 5 + i * 3;
    const {
      pageWidthPt,
      pageHeightPt,
      xPt,
      yPt,
      drawWidthPt,
      drawHeightPt,
    } = item.placement;

    // Page object
    beginObject(pageObjId);
    pushAscii(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${formatPdfNumber(pageWidthPt)} ${formatPdfNumber(pageHeightPt)}] ` +
      `/Resources << /XObject << /Im0 ${imgObjId} 0 R >> /ProcSet [/PDF /ImageC /ImageB] >> ` +
      `/Contents ${contentObjId} 0 R >>\n`,
    );
    endObject();

    // Image XObject (DCTDecode JPEG stream)
    const colorSpace = colorSpaceForComponents(item.components);
    const decodeParms = item.components === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : '';
    beginObject(imgObjId);
    pushAscii(
      `<< /Type /XObject /Subtype /Image /Width ${item.width} /Height ${item.height} ` +
      `/ColorSpace ${colorSpace}${decodeParms} /BitsPerComponent ${item.bitsPerComponent} ` +
      `/Filter /DCTDecode /Length ${item.jpegBytes.byteLength} >>\nstream\n`,
    );
    pushBytes(item.jpegBytes);
    pushAscii('\nendstream\n');
    endObject();

    // Content stream drawing /Im0 via CTM (cm + Do)
    const contentStr =
      `q\n` +
      `${formatPdfNumber(drawWidthPt)} 0 0 ${formatPdfNumber(drawHeightPt)} ` +
      `${formatPdfNumber(xPt)} ${formatPdfNumber(yPt)} cm\n` +
      `/Im0 Do\n` +
      `Q\n`;
    const contentBytes = ASCII_ENCODER.encode(contentStr);
    beginObject(contentObjId);
    pushAscii(`<< /Length ${contentBytes.byteLength} >>\nstream\n`);
    pushBytes(contentBytes);
    pushAscii('endstream\n');
    endObject();
  }

  // Info dictionary
  const title = meta.title || 'PDF Forge Document';
  const creator = meta.creator || 'PDF FORGE (Offline Local Studio)';
  const producer = meta.producer || 'PDF FORGE Pure JS PDF 1.4 Writer';
  const creationDate = formatPdfDate(meta.creationDate);
  const infoFields = [
    `/Title ${encodePdfTextString(title)}`,
    `/Creator ${encodePdfTextString(creator)}`,
    `/Producer ${encodePdfTextString(producer)}`,
    `/CreationDate ${creationDate}`,
  ];
  if (meta.author) infoFields.push(`/Author ${encodePdfTextString(meta.author)}`);
  if (meta.subject) infoFields.push(`/Subject ${encodePdfTextString(meta.subject)}`);

  beginObject(infoObjId);
  pushAscii(`<< ${infoFields.join(' ')} >>\n`);
  endObject();

  // Cross-reference table (each entry strictly 20 bytes)
  const xrefOffset = byteOffset;
  const xrefLines = [
    'xref\n',
    `0 ${totalObjects + 1}\n`,
    '0000000000 65535 f \n',
  ];
  for (let objId = 1; objId <= totalObjects; objId += 1) {
    const padded = String(offsets[objId]).padStart(10, '0');
    xrefLines.push(`${padded} 00000 n \n`);
  }
  pushAscii(xrefLines.join(''));

  // Trailer + startxref + %%EOF
  pushAscii(
    `trailer\n` +
    `<< /Size ${totalObjects + 1} /Root 1 0 R /Info ${infoObjId} 0 R >>\n` +
    `startxref\n` +
    `${xrefOffset}\n` +
    `%%EOF\n`,
  );

  // Merge chunks into a single Uint8Array
  const out = new Uint8Array(byteOffset);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
}

/**
 * Independent PDF binary structural verifier.
 * Inspects header, %%EOF, startxref byte offset, xref table entries, exact
 * object byte offsets, trailer /Size & /Root, /Pages /Count, and /MediaBox arrays.
 *
 * @param {Uint8Array | ArrayBuffer | ArrayBufferView} rawBytes
 * @returns {{
 *   valid: boolean,
 *   version: string | null,
 *   eofValid: boolean,
 *   startXrefOffset: number | null,
 *   xrefValid: boolean,
 *   size: number | null,
 *   rootRef: string | null,
 *   infoRef: string | null,
 *   pageCount: number | null,
 *   entries: Array<{ objectNumber: number, offset: number, generation: number, inUse: boolean, headerValid: boolean }>,
 *   mediaBoxes: Array<[number, number, number, number]>,
 *   errors: string[],
 * }}
 */
export function parsePdfHeaderAndXref(rawBytes) {
  const bytes = toUint8Array(rawBytes);
  const errors = [];
  const emptyResult = {
    valid: false,
    version: null,
    eofValid: false,
    startXrefOffset: null,
    xrefValid: false,
    size: null,
    rootRef: null,
    infoRef: null,
    pageCount: null,
    entries: [],
    mediaBoxes: [],
    errors,
  };

  if (!bytes || bytes.byteLength < 32) {
    errors.push('Buffer is empty or too short to be a valid PDF');
    return emptyResult;
  }

  // 1. Check %PDF-x.y header at byte 0
  const headerSlice = ASCII_DECODER.decode(bytes.subarray(0, Math.min(16, bytes.byteLength)));
  const verMatch = headerSlice.match(/^%PDF-(\d\.\d)/);
  const version = verMatch ? verMatch[1] : null;
  if (!version) {
    errors.push('Missing %PDF-x.y header at byte offset 0');
  }

  // 2. Inspect tail for startxref & %%EOF
  const tailStart = Math.max(0, bytes.byteLength - 128);
  const tailText = ASCII_DECODER.decode(bytes.subarray(tailStart));
  const eofValid = /%%EOF\s*$/.test(tailText);
  if (!eofValid) {
    errors.push('Missing %%EOF terminator at end of file');
  }

  const startXrefMatch = tailText.match(/startxref\r?\n(\d+)\r?\n%%EOF/);
  const startXrefOffset = startXrefMatch ? Number.parseInt(startXrefMatch[1], 10) : null;
  if (startXrefOffset === null || !Number.isFinite(startXrefOffset) || startXrefOffset >= bytes.byteLength) {
    errors.push('Invalid or out-of-bounds startxref offset');
    return { ...emptyResult, version, eofValid, startXrefOffset };
  }

  // 3. Parse xref & trailer directly at startXrefOffset
  const xrefAndTrailer = ASCII_DECODER.decode(bytes.subarray(startXrefOffset));
  let xrefValid = false;
  const entries = [];

  const xrefHeaderMatch = xrefAndTrailer.match(/^xref\r?\n(\d+)\s+(\d+)\r?\n/);
  if (!xrefHeaderMatch) {
    errors.push(`Expected "xref" section header at byte offset ${startXrefOffset}`);
  } else {
    const firstObj = Number.parseInt(xrefHeaderMatch[1], 10);
    const count = Number.parseInt(xrefHeaderMatch[2], 10);
    const bodyStart = xrefHeaderMatch[0].length;
    const lines = xrefAndTrailer.slice(bodyStart).split(/\r?\n/);

    if (lines.length < count) {
      errors.push(`xref expected ${count} entries, found fewer lines`);
    } else {
      xrefValid = true;
      for (let i = 0; i < count; i += 1) {
        const line = lines[i];
        const m = line.match(/^(\d{10})\s(\d{5})\s([nf])\s?$/);
        if (!m) {
          errors.push(`Malformed xref entry at index ${i}: "${line}"`);
          xrefValid = false;
          continue;
        }
        const objectNumber = firstObj + i;
        const offset = Number.parseInt(m[1], 10);
        const generation = Number.parseInt(m[2], 10);
        const inUse = m[3] === 'n';
        let headerValid = true;

        if (inUse) {
          const expectedPrefix = `${objectNumber} ${generation} obj`;
          if (offset < 0 || offset + expectedPrefix.length > bytes.byteLength) {
            headerValid = false;
            xrefValid = false;
            errors.push(`Object ${objectNumber} offset ${offset} is out of bounds`);
          } else {
            const actual = ASCII_DECODER.decode(bytes.subarray(offset, offset + expectedPrefix.length));
            if (actual !== expectedPrefix) {
              headerValid = false;
              xrefValid = false;
              errors.push(`Object ${objectNumber} at offset ${offset}: expected "${expectedPrefix}", got "${actual}"`);
            }
          }
        }

        entries.push({ objectNumber, offset, generation, inUse, headerValid });
      }
    }
  }

  // 4. Parse trailer dictionary
  const trailerMatch = xrefAndTrailer.match(/trailer\r?\n<<([\s\S]*?)>>/);
  let size = null;
  let rootRef = null;
  let infoRef = null;
  if (!trailerMatch) {
    errors.push('Missing trailer dictionary');
  } else {
    const dict = trailerMatch[1];
    const sizeMatch = dict.match(/\/Size\s+(\d+)/);
    const rootMatch = dict.match(/\/Root\s+(\d+\s+\d+\s+R)/);
    const infoMatch = dict.match(/\/Info\s+(\d+\s+\d+\s+R)/);
    size = sizeMatch ? Number.parseInt(sizeMatch[1], 10) : null;
    rootRef = rootMatch ? rootMatch[1] : null;
    infoRef = infoMatch ? infoMatch[1] : null;
    if (size === null || size !== entries.length) {
      errors.push(`Trailer /Size (${size}) does not match xref entry count (${entries.length})`);
    }
    if (!rootRef) {
      errors.push('Trailer missing /Root reference');
    }
  }

  // 5. Inspect Pages /Count and Page /MediaBox objects strictly within each object's own byte span
  const sortedOffsets = entries
    .filter((e) => e.inUse && e.headerValid)
    .map((e) => e.offset)
    .sort((a, b) => a - b);

  let pageCount = null;
  const mediaBoxes = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry.inUse || !entry.headerValid) continue;

    // Determine exact upper byte bound for this object (next object offset or startXrefOffset)
    const nextPos = sortedOffsets.find((off) => off > entry.offset);
    const objEnd = Math.min(nextPos ?? startXrefOffset, entry.offset + 1024);
    let objHead = ASCII_DECODER.decode(bytes.subarray(entry.offset, objEnd));
    // Truncate at first stream payload or endobj so we only inspect this object's dictionary
    const streamIdx = objHead.indexOf('stream');
    const endObjIdx = objHead.indexOf('endobj');
    const cutAt = [streamIdx, endObjIdx].filter((n) => n >= 0);
    if (cutAt.length > 0) {
      objHead = objHead.slice(0, Math.min(...cutAt));
    }

    if (/\/Type\s*\/Pages\b/.test(objHead)) {
      const countMatch = objHead.match(/\/Count\s+(\d+)/);
      if (countMatch) {
        pageCount = Number.parseInt(countMatch[1], 10);
      }
    }
    if (/\/Type\s*\/Page\b(?!s)/.test(objHead)) {
      const mbMatch = objHead.match(
        /\/MediaBox\s*\[\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*\]/,
      );
      if (mbMatch) {
        mediaBoxes.push([
          Number(mbMatch[1]),
          Number(mbMatch[2]),
          Number(mbMatch[3]),
          Number(mbMatch[4]),
        ]);
      }
    }
  }

  if (pageCount === null || pageCount !== mediaBoxes.length) {
    errors.push(`Pages /Count (${pageCount}) does not match /Page objects found (${mediaBoxes.length})`);
  }

  return {
    valid: errors.length === 0,
    version,
    eofValid,
    startXrefOffset,
    xrefValid,
    size,
    rootRef,
    infoRef,
    pageCount,
    entries,
    mediaBoxes,
    errors,
  };
}
