/**
 * Pure zero-dependency ISO/IEC 18004 QR Code Matrix Encoder (Versions 1–10, ECC L/M/Q/H, UTF-8 Byte Mode)
 * plus payload builders (URL, Wi-Fi, vCard 3.0, Mailto) and WCAG contrast / scannability analyzers.
 *
 * Designed to run identically in Browser ES Modules and Node.js with zero DOM dependencies.
 */

export const ECC_LEVELS = Object.freeze(['L', 'M', 'Q', 'H']);

/**
 * ISO/IEC 18004 Table 12 format-information 2-bit indicators per ECC level.
 */
export const ECC_FORMAT_BITS = Object.freeze({
  L: 0b01,
  M: 0b00,
  Q: 0b11,
  H: 0b10,
});

/**
 * Alignment pattern center coordinates for Versions 1–10 (ISO/IEC 18004 Annex E).
 */
export const ALIGNMENT_POSITIONS = Object.freeze({
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
});

/**
 * Total codewords (data + error correction) for Versions 1–10 (ISO/IEC 18004 Table 1).
 */
export const TOTAL_CODEWORDS = Object.freeze({
  1: 26,
  2: 44,
  3: 70,
  4: 100,
  5: 134,
  6: 172,
  7: 196,
  8: 242,
  9: 292,
  10: 346,
});

/**
 * ISO/IEC 18004 Table 9: [ecCodewordsPerBlock, totalBlocks] for Versions 1–10 and ECC L/M/Q/H.
 * Block group sizes follow directly from totalCodewords and totalBlocks:
 *   shortBlocks = totalBlocks - (totalCodewords % totalBlocks)
 *   longBlocks  = totalCodewords % totalBlocks
 *   shortData   = Math.floor(totalCodewords / totalBlocks) - ecPerBlock
 *   longData    = shortData + 1
 */
export const EC_BLOCK_TABLE = Object.freeze({
  1:  { L: [7, 1],  M: [10, 1], Q: [13, 1], H: [17, 1] },
  2:  { L: [10, 1], M: [16, 1], Q: [22, 1], H: [28, 1] },
  3:  { L: [15, 1], M: [26, 1], Q: [18, 2], H: [22, 2] },
  4:  { L: [20, 1], M: [18, 2], Q: [26, 2], H: [16, 4] },
  5:  { L: [26, 1], M: [24, 2], Q: [18, 4], H: [22, 4] },
  6:  { L: [18, 2], M: [16, 4], Q: [24, 4], H: [28, 4] },
  7:  { L: [20, 2], M: [18, 4], Q: [18, 6], H: [26, 5] },
  8:  { L: [24, 2], M: [22, 4], Q: [22, 6], H: [26, 6] },
  9:  { L: [30, 2], M: [22, 5], Q: [20, 8], H: [24, 8] },
  10: { L: [18, 4], M: [26, 5], Q: [24, 8], H: [28, 8] },
});

export const MIN_VERSION = 1;
export const MAX_VERSION = 10;

// ==================== GF(256) Arithmetic (Primitive Polynomial 0x11d) ====================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGaloisField() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

export function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

export function gfPow(exp) {
  return GF_EXP[((exp % 255) + 255) % 255];
}

const generatorCache = new Map();

/**
 * Returns Reed-Solomon generator polynomial g(x) = prod_{i=0..degree-1} (x - alpha^i)
 * with highest-degree coefficient (1) at index 0.
 */
export function getRsGeneratorPoly(degree) {
  if (generatorCache.has(degree)) {
    return generatorCache.get(degree);
  }
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const root = GF_EXP[i];
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  generatorCache.set(degree, poly);
  return poly;
}

/**
 * Computes Reed-Solomon error-correction remainder bytes for a single data block.
 */
export function computeRsRemainder(dataBytes, ecCount) {
  const gen = getRsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < dataBytes.length; i++) {
    const factor = dataBytes[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1];
    }
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

// ==================== Capacity & Metadata Helpers ====================

/**
 * Returns block geometry and byte-mode capacity for a given version (1–10) and ECC level.
 */
export function getVersionSpec(version, ecc = 'M') {
  if (!EC_BLOCK_TABLE[version]) {
    throw new RangeError(`Unsupported QR version: ${version}`);
  }
  const level = String(ecc).toUpperCase();
  if (!EC_BLOCK_TABLE[version][level]) {
    throw new RangeError(`Unsupported ECC level: ${ecc}`);
  }
  const totalCodewords = TOTAL_CODEWORDS[version];
  const [ecPerBlock, numBlocks] = EC_BLOCK_TABLE[version][level];
  const totalDataCodewords = totalCodewords - ecPerBlock * numBlocks;
  const numLongBlocks = totalCodewords % numBlocks;
  const numShortBlocks = numBlocks - numLongBlocks;
  const shortBlockTotal = Math.floor(totalCodewords / numBlocks);
  const shortBlockData = shortBlockTotal - ecPerBlock;
  const countBits = version <= 9 ? 8 : 16;
  const maxBytes = Math.floor((totalDataCodewords * 8 - 4 - countBits) / 8);
  return {
    version,
    size: 17 + 4 * version,
    ecc: level,
    totalCodewords,
    totalDataCodewords,
    ecPerBlock,
    numBlocks,
    numShortBlocks,
    numLongBlocks,
    shortBlockData,
    longBlockData: numLongBlocks > 0 ? shortBlockData + 1 : shortBlockData,
    countBits,
    maxBytes,
  };
}

export const MAX_BYTES_BY_ECC = Object.freeze({
  L: getVersionSpec(MAX_VERSION, 'L').maxBytes,
  M: getVersionSpec(MAX_VERSION, 'M').maxBytes,
  Q: getVersionSpec(MAX_VERSION, 'Q').maxBytes,
  H: getVersionSpec(MAX_VERSION, 'H').maxBytes,
});

export function getUtf8ByteLength(text) {
  return new TextEncoder().encode(String(text ?? '')).length;
}

export function selectMinimumVersion(byteLength, ecc = 'M') {
  const level = String(ecc).toUpperCase();
  if (!ECC_FORMAT_BITS.hasOwnProperty(level)) {
    throw new RangeError(`Unsupported ECC level: ${ecc}`);
  }
  for (let v = MIN_VERSION; v <= MAX_VERSION; v++) {
    const spec = getVersionSpec(v, level);
    if (byteLength <= spec.maxBytes) {
      return spec;
    }
  }
  const maxCap = MAX_BYTES_BY_ECC[level];
  throw new RangeError(
    `内容过长（${byteLength} 字节），超出 ${level} 级容错最大容量（${maxCap} 字节，Version ${MAX_VERSION}）`
  );
}

// ==================== Bitstream & Interleaving ====================

function buildDataCodewords(bytes, spec) {
  const bitCapacity = spec.totalDataCodewords * 8;
  const bits = [];

  const pushBits = (val, length) => {
    for (let i = length - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // 4-bit Byte mode indicator (0100)
  pushBits(0b0100, 4);
  // Character count indicator (8 bits for V1-V9, 16 bits for V10)
  pushBits(bytes.length, spec.countBits);
  // UTF-8 payload bytes
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, bitCapacity - bits.length);
  pushBits(0, terminatorLen);
  // Pad to byte boundary
  const padZeroBits = (8 - (bits.length % 8)) % 8;
  pushBits(0, padZeroBits);

  // Pack bits into data codewords
  const dataCodewords = new Uint8Array(spec.totalDataCodewords);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j];
    }
    dataCodewords[i] = b;
  }

  // Fill remaining capacity with alternating 0xEC / 0x11 pad bytes
  let padToggle = 0;
  for (let i = byteCount; i < spec.totalDataCodewords; i++) {
    dataCodewords[i] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }

  return dataCodewords;
}

function addErrorCorrectionAndInterleave(dataCodewords, spec) {
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let b = 0; b < spec.numBlocks; b++) {
    const len = b < spec.numShortBlocks ? spec.shortBlockData : spec.longBlockData;
    const block = dataCodewords.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    ecBlocks.push(computeRsRemainder(block, spec.ecPerBlock));
  }

  const out = new Uint8Array(spec.totalCodewords);
  let cursor = 0;

  // Interleave data codewords across all blocks
  const maxDataLen = spec.longBlockData;
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < spec.numBlocks; b++) {
      if (i < dataBlocks[b].length) {
        out[cursor++] = dataBlocks[b][i];
      }
    }
  }

  // Interleave error correction codewords across all blocks
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.numBlocks; b++) {
      out[cursor++] = ecBlocks[b][i];
    }
  }

  return out;
}

// ==================== BCH Format & Version Bits ====================

/**
 * Computes 15-bit BCH(15, 5) format information masked with 0x5412.
 */
export function computeFormatBits(ecc, maskPattern) {
  const data = (ECC_FORMAT_BITS[ecc] << 3) | (maskPattern & 0x7);
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

/**
 * Computes 18-bit BCH(18, 6) version information for Versions 7+.
 */
export function computeVersionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i++) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  return (version << 12) | rem;
}

// ==================== Matrix Construction & Masking ====================

function createMatrix(size) {
  return Array.from({ length: size }, () => new Uint8Array(size));
}

function cloneMatrix(src) {
  return src.map((row) => new Uint8Array(row));
}

function drawFinderPattern(modules, isFunction, size, row0, col0) {
  for (let dr = -1; dr <= 7; dr++) {
    const r = row0 + dr;
    if (r < 0 || r >= size) continue;
    for (let dc = -1; dc <= 7; dc++) {
      const c = col0 + dc;
      if (c < 0 || c >= size) continue;
      const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
      const dark = dist <= 1 || dist === 3;
      modules[r][c] = dark ? 1 : 0;
      isFunction[r][c] = 1;
    }
  }
}

function drawAlignmentPattern(modules, isFunction, centerR, centerC) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      modules[centerR + dr][centerC + dc] = dist !== 1 ? 1 : 0;
      isFunction[centerR + dr][centerC + dc] = 1;
    }
  }
}

function drawFunctionPatterns(modules, isFunction, version) {
  const size = modules.length;

  // 1. Finder patterns & separators (top-left, top-right, bottom-left)
  drawFinderPattern(modules, isFunction, size, 0, 0);
  drawFinderPattern(modules, isFunction, size, 0, size - 7);
  drawFinderPattern(modules, isFunction, size, size - 7, 0);

  // 2. Alignment patterns (V2–V10)
  const alignPos = ALIGNMENT_POSITIONS[version];
  const count = alignPos.length;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) {
      const overlapsFinder =
        (i === 0 && j === 0) ||
        (i === 0 && j === count - 1) ||
        (i === count - 1 && j === 0);
      if (overlapsFinder) continue;
      drawAlignmentPattern(modules, isFunction, alignPos[i], alignPos[j]);
    }
  }

  // 3. Timing patterns (row 6 and col 6)
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0 ? 1 : 0;
    modules[6][i] = dark;
    isFunction[6][i] = 1;
    modules[i][6] = dark;
    isFunction[i][6] = 1;
  }

  // 4. Reserve format information modules (written once mask is evaluated)
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunction[8][i] = 1;
      isFunction[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunction[8][size - 1 - i] = 1;
  }
  for (let i = 0; i < 7; i++) {
    isFunction[size - 1 - i][8] = 1;
  }

  // 5. Mandatory dark module at (4 * version + 9, 8)
  modules[4 * version + 9][8] = 1;
  isFunction[4 * version + 9][8] = 1;

  // 6. Version information blocks (Versions 7–10)
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >>> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      modules[a][b] = bit;
      isFunction[a][b] = 1;
      modules[b][a] = bit;
      isFunction[b][a] = 1;
    }
  }
}

function drawFormatBits(modules, ecc, maskPattern) {
  const size = modules.length;
  const bits = computeFormatBits(ecc, maskPattern);

  // Copy 1: around top-left finder
  for (let i = 0; i <= 5; i++) {
    modules[i][8] = (bits >>> i) & 1;
  }
  modules[7][8] = (bits >>> 6) & 1;
  modules[8][8] = (bits >>> 7) & 1;
  modules[8][7] = (bits >>> 8) & 1;
  for (let i = 9; i < 15; i++) {
    modules[8][14 - i] = (bits >>> i) & 1;
  }

  // Copy 2: top-right (bits 0..7) and bottom-left (bits 8..14)
  for (let i = 0; i < 8; i++) {
    modules[8][size - 1 - i] = (bits >>> i) & 1;
  }
  for (let i = 8; i < 15; i++) {
    modules[size - 15 + i][8] = (bits >>> i) & 1;
  }
}

function drawCodewords(modules, isFunction, codewords) {
  const size = modules.length;
  const totalBits = codewords.length * 8;
  let bitIdx = 0;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunction[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
        }
        modules[r][c] = bit;
        bitIdx++;
      }
    }
  }
}

export function shouldInvertMask(maskPattern, r, c) {
  switch (maskPattern) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: throw new RangeError(`Invalid mask pattern: ${maskPattern}`);
  }
}

function applyMask(baseModules, isFunction, maskPattern) {
  const size = baseModules.length;
  const masked = cloneMatrix(baseModules);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunction[r][c] && shouldInvertMask(maskPattern, r, c)) {
        masked[r][c] ^= 1;
      }
    }
  }
  return masked;
}

/**
 * Evaluates all 4 ISO/IEC 18004 Section 8.8.2 mask penalty rules.
 */
export function evaluateMaskPenalty(modules) {
  const size = modules.length;
  let penalty = 0;

  // Rule 1 (N1 = 3): runs of >= 5 same-colored modules in rows & columns
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2 (N2 = 3): 2x2 blocks of identical color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3 (N3 = 40): finder-like 1:1:3:1:1 patterns preceded or followed by 4 light modules
  const matchFinderLike = (getVal, start) => {
    const a =
      getVal(start) === 1 &&
      getVal(start + 1) === 0 &&
      getVal(start + 2) === 1 &&
      getVal(start + 3) === 1 &&
      getVal(start + 4) === 1 &&
      getVal(start + 5) === 0 &&
      getVal(start + 6) === 1 &&
      getVal(start + 7) === 0 &&
      getVal(start + 8) === 0 &&
      getVal(start + 9) === 0 &&
      getVal(start + 10) === 0;
    if (a) return true;
    return (
      getVal(start) === 0 &&
      getVal(start + 1) === 0 &&
      getVal(start + 2) === 0 &&
      getVal(start + 3) === 0 &&
      getVal(start + 4) === 1 &&
      getVal(start + 5) === 0 &&
      getVal(start + 6) === 1 &&
      getVal(start + 7) === 1 &&
      getVal(start + 8) === 1 &&
      getVal(start + 9) === 0 &&
      getVal(start + 10) === 1
    );
  };

  for (let r = 0; r < size; r++) {
    const row = modules[r];
    for (let c = 0; c <= size - 11; c++) {
      if (matchFinderLike((idx) => row[idx], c)) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      if (matchFinderLike((idx) => modules[idx][c], r)) penalty += 40;
    }
  }

  // Rule 4 (N4 = 10): balance of dark vs light modules
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    const row = modules[r];
    for (let c = 0; c < size; c++) {
      darkCount += row[c];
    }
  }
  const total = size * size;
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

/**
 * Encodes UTF-8 string into a spec-compliant ISO/IEC 18004 QR Code matrix (Versions 1–10).
 *
 * @param {string} text - Input UTF-8 string
 * @param {'L'|'M'|'Q'|'H'} [ecc='M'] - Error correction level
 * @returns {{
 *   version: number,
 *   size: number,
 *   ecc: string,
 *   mask: number,
 *   modules: Uint8Array[],
 *   isFunction: Uint8Array[],
 *   byteLength: number,
 *   maxBytes: number,
 *   v10MaxBytes: number,
 *   dataCodewords: Uint8Array,
 *   codewords: Uint8Array,
 *   penalty: number,
 * }}
 */
export function encodeQR(text, ecc = 'M') {
  const input = String(text ?? '');
  const bytes = new TextEncoder().encode(input);
  const spec = selectMinimumVersion(bytes.length, ecc);

  const dataCodewords = buildDataCodewords(bytes, spec);
  const codewords = addErrorCorrectionAndInterleave(dataCodewords, spec);

  const baseModules = createMatrix(spec.size);
  const isFunction = createMatrix(spec.size);

  drawFunctionPatterns(baseModules, isFunction, spec.version);
  drawCodewords(baseModules, isFunction, codewords);

  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = null;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMask(baseModules, isFunction, mask);
    drawFormatBits(candidate, spec.ecc, mask);
    const penalty = evaluateMaskPenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return {
    version: spec.version,
    size: spec.size,
    ecc: spec.ecc,
    mask: bestMask,
    modules: bestModules,
    isFunction,
    byteLength: bytes.length,
    maxBytes: spec.maxBytes,
    v10MaxBytes: MAX_BYTES_BY_ECC[spec.ecc],
    dataCodewords,
    codewords,
    penalty: bestPenalty,
  };
}

// ==================== Smart Content Payload Builders ====================

/**
 * Normalizes a URL by adding https:// when no URI scheme is present.
 */
export function normalizeUrl(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

/**
 * Escapes Wi-Fi QR special characters (\, ;, ,, ", :) per ZXing Wi-Fi standard.
 */
export function escapeWifiField(value) {
  return String(value ?? '').replace(/([\\;,:"])/g, '\\$1');
}

/**
 * Builds a standard WIFI QR payload: WIFI:T:WPA;S:...;P:...;H:true;;
 */
export function buildWifiPayload({ ssid = '', password = '', security = 'WPA', hidden = false } = {}) {
  const cleanSsid = String(ssid).trim();
  if (!cleanSsid) return '';
  const validSec = ['WPA', 'WEP', 'nopass'].includes(security) ? security : 'WPA';
  const parts = [`T:${validSec}`, `S:${escapeWifiField(cleanSsid)}`];
  if (validSec !== 'nopass' && password) {
    parts.push(`P:${escapeWifiField(password)}`);
  }
  if (hidden) {
    parts.push('H:true');
  }
  return `WIFI:${parts.join(';')};;`;
}

function escapeVcardValue(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/**
 * Builds a compact vCard 3.0 payload for mobile contact cards.
 */
export function buildVcardPayload({ name = '', org = '', phone = '', email = '', url = '' } = {}) {
  const cleanName = String(name).trim();
  const cleanOrg = String(org).trim();
  const cleanPhone = String(phone).trim();
  const cleanEmail = String(email).trim();
  const cleanUrl = url ? normalizeUrl(url) : '';
  if (!cleanName && !cleanOrg && !cleanPhone && !cleanEmail && !cleanUrl) {
    return '';
  }
  const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
  const displayName = cleanName || cleanOrg || 'Contact';
  lines.push(`FN:${escapeVcardValue(displayName)}`);
  lines.push(`N:${escapeVcardValue(displayName)};;;;`);
  if (cleanOrg) lines.push(`ORG:${escapeVcardValue(cleanOrg)}`);
  if (cleanPhone) lines.push(`TEL;TYPE=CELL:${escapeVcardValue(cleanPhone)}`);
  if (cleanEmail) lines.push(`EMAIL:${escapeVcardValue(cleanEmail)}`);
  if (cleanUrl) lines.push(`URL:${cleanUrl}`);
  lines.push('END:VCARD');
  return lines.join('\n');
}

/**
 * Builds a standard mailto: URI with optional subject and body.
 */
export function buildMailtoPayload({ to = '', subject = '', body = '' } = {}) {
  const cleanTo = String(to).trim();
  const cleanSubject = String(subject).trim();
  const cleanBody = String(body).trim();
  if (!cleanTo && !cleanSubject && !cleanBody) return '';
  const params = [];
  if (cleanSubject) params.push(`subject=${encodeURIComponent(cleanSubject)}`);
  if (cleanBody) params.push(`body=${encodeURIComponent(cleanBody)}`);
  return params.length > 0 ? `mailto:${cleanTo}?${params.join('&')}` : `mailto:${cleanTo}`;
}

/**
 * Checks whether a decoded QR payload is a safe web URL (https: or http:).
 */
export function isSafeWebUrl(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// ==================== WCAG Contrast & Optical Scannability ====================

export function parseHexColor(hex) {
  const raw = String(hex ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    return {
      r: parseInt(raw[0] + raw[0], 16),
      g: parseInt(raw[1] + raw[1], 16),
      b: parseInt(raw[2] + raw[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return {
      r: parseInt(raw.slice(0, 2), 16),
      g: parseInt(raw.slice(2, 4), 16),
      b: parseInt(raw.slice(4, 6), 16),
    };
  }
  return { r: 0, g: 0, b: 0 };
}

export function computeRelativeLuminance(hex) {
  const { r, g, b } = parseHexColor(hex);
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Computes exact WCAG 2.1 contrast ratio between two hex colors (1.0 to 21.0).
 */
export function computeContrastRatio(fgHex, bgHex) {
  const l1 = computeRelativeLuminance(fgHex);
  const l2 = computeRelativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Evaluates optical scannability based on foreground/background contrast, inversion,
 * gradient endpoint contrast, center emblem ECC safety, and quiet zone margin.
 */
export function checkScannability({
  fg = '#0b0f17',
  bg = '#ffffff',
  fgEnd = null,
  useGradient = false,
  hasEmblem = false,
  ecc = 'M',
  quietZone = 4,
} = {}) {
  const bgLum = computeRelativeLuminance(bg);
  const fgLum = computeRelativeLuminance(fg);
  const ratioStart = computeContrastRatio(fg, bg);
  const ratioEnd = useGradient && fgEnd ? computeContrastRatio(fgEnd, bg) : ratioStart;
  const ratio = Math.min(ratioStart, ratioEnd);
  const isInverted = fgLum > bgLum + 0.02;

  const warnings = [];
  if (ratio < 4.5) {
    warnings.push('前景色与背景色对比度低于 4.5:1，强光或低清摄像头下可能难以识别');
  }
  if (isInverted) {
    warnings.push('当前为浅码深底反色配色：主流手机可扫，但部分旧款扫码枪或小程序需实测确认');
  }
  if (hasEmblem && String(ecc).toUpperCase() !== 'H') {
    warnings.push('已启用中心徽标，建议将容错等级切换为 H (30%) 以保证遮挡安全');
  }
  if (quietZone < 4) {
    warnings.push('静默留白小于 4 格，贴在复杂海报背景上时可能影响边缘定位');
  }

  let level = 'excellent';
  let label = '极佳可扫';
  if (ratio < 3.0) {
    level = 'danger';
    label = '难以识别';
  } else if (ratio < 4.5) {
    level = 'warn';
    label = '对比偏低';
  } else if (isInverted) {
    level = 'caution';
    label = '反色可用';
  } else if (ratio < 7.0) {
    level = 'good';
    label = '良好可扫';
  }

  return {
    ratio,
    formattedRatio: `${ratio.toFixed(1)}:1`,
    isInverted,
    level,
    label,
    warnings,
    suggestEccH: Boolean(hasEmblem && String(ecc).toUpperCase() !== 'H'),
  };
}
