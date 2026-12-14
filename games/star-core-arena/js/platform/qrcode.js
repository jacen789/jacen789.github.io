// Offline Pure-JS QR Code Generator (Byte mode, Versions 1-10, Error Correction Level L)

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function rsGeneratorPoly(ecLen) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecLen; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

// [byteCap, totalDataBytes, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] (Level L)
const VERSION_SPECS = [
  null,
  [17, 19, 7, 1, 19, 0, 0],
  [32, 34, 10, 1, 34, 0, 0],
  [53, 55, 15, 1, 55, 0, 0],
  [78, 80, 20, 1, 80, 0, 0],
  [106, 108, 26, 1, 108, 0, 0],
  [134, 136, 18, 2, 68, 0, 0],
  [154, 156, 20, 2, 78, 0, 0],
  [192, 194, 24, 2, 97, 0, 0],
  [230, 232, 30, 2, 116, 0, 0],
  [271, 274, 18, 2, 68, 2, 69],
];

const ALIGN_POS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

function encodeUtf8(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  const encoded = unescape(encodeURIComponent(str));
  const out = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i++) out[i] = encoded.charCodeAt(i);
  return out;
}

function chooseVersion(byteLen) {
  for (let v = 1; v < VERSION_SPECS.length; v++) {
    if (byteLen <= VERSION_SPECS[v][0]) return v;
  }
  return 10;
}

function buildCodewords(bytes, version) {
  const [, totalData, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] = VERSION_SPECS[version];
  const maxBytes = VERSION_SPECS[version][0];
  const src = bytes.length > maxBytes ? bytes.subarray(0, maxBytes) : bytes;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Byte mode indicator (0100) + 8-bit length (for V1-V9) / 16-bit (for V10)
  pushBits(0b0100, 4);
  pushBits(src.length, version >= 10 ? 16 : 8);
  for (let i = 0; i < src.length; i++) pushBits(src[i], 8);

  const totalBits = totalData * 8;
  const term = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(totalData);
  const byteCount = Math.min(totalData, bits.length >> 3);
  for (let i = 0; i < byteCount; i++) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i * 8 + k];
    data[i] = b;
  }
  const pads = [0xec, 0x11];
  for (let i = byteCount; i < totalData; i++) {
    data[i] = pads[(i - byteCount) & 1];
  }

  const blocks = [];
  const ecs = [];
  let offset = 0;
  for (let b = 0; b < g1Blocks; b++) {
    const blk = data.subarray(offset, offset + g1Data);
    blocks.push(blk);
    ecs.push(rsComputeEc(blk, ecPerBlock));
    offset += g1Data;
  }
  for (let b = 0; b < g2Blocks; b++) {
    const blk = data.subarray(offset, offset + g2Data);
    blocks.push(blk);
    ecs.push(rsComputeEc(blk, ecPerBlock));
    offset += g2Data;
  }

  const out = [];
  const maxD = Math.max(g1Data, g2Data);
  for (let i = 0; i < maxD; i++) {
    for (let b = 0; b < blocks.length; b++) {
      if (i < blocks[b].length) out.push(blocks[b][i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < ecs.length; b++) out.push(ecs[b][i]);
  }
  return out;
}

function makeEmptyMatrix(size) {
  const mods = Array.from({ length: size }, () => new Int8Array(size));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));
  return { size, mods, reserved };
}

function setFuncMod(ctx, r, c, dark) {
  if (r < 0 || c < 0 || r >= ctx.size || c >= ctx.size) return;
  ctx.mods[r][c] = dark ? 1 : 0;
  ctx.reserved[r][c] = 1;
}

function drawFinder(ctx, r0, c0) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = r0 + dr;
      const c = c0 + dc;
      if (r < 0 || c < 0 || r >= ctx.size || c >= ctx.size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const isBorder = inOuter && (dr === 0 || dr === 6 || dc === 0 || dc === 6);
      const isInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setFuncMod(ctx, r, c, isBorder || isInner);
    }
  }
}

function drawAlign(ctx, r0, c0) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFuncMod(ctx, r0 + dr, c0 + dc, dark);
    }
  }
}

function getBchFormat(mask) {
  // ECC Level L = 01
  const data = (0b01 << 3) | mask;
  let d = data << 10;
  for (let i = 4; i >= 0; i--) {
    if ((d >>> (i + 10)) & 1) d ^= 0x537 << i;
  }
  return ((data << 10) | d) ^ 0x5412;
}

function getBchVersion(version) {
  let d = version << 12;
  for (let i = 5; i >= 0; i--) {
    if ((d >>> (i + 12)) & 1) d ^= 0x1f25 << i;
  }
  return (version << 12) | d;
}

function placeFunctionPatterns(ctx, version) {
  const n = ctx.size;
  drawFinder(ctx, 0, 0);
  drawFinder(ctx, 0, n - 7);
  drawFinder(ctx, n - 7, 0);

  for (let i = 8; i < n - 8; i++) {
    const dark = (i & 1) === 0;
    setFuncMod(ctx, 6, i, dark);
    setFuncMod(ctx, i, 6, dark);
  }

  const pos = ALIGN_POS[version] || [];
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      const r = pos[i];
      const c = pos[j];
      if (!ctx.reserved[r][c]) drawAlign(ctx, r, c);
    }
  }

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFuncMod(ctx, 8, i, false);
      setFuncMod(ctx, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFuncMod(ctx, 8, n - 1 - i, false);
    if (i < 7) setFuncMod(ctx, n - 1 - i, 8, false);
  }
  setFuncMod(ctx, n - 8, 8, true);

  if (version >= 7) {
    const vBits = getBchVersion(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFuncMod(ctx, a, b, bit);
      setFuncMod(ctx, b, a, bit);
    }
  }
}

function placeDataBits(ctx, codewords) {
  const n = ctx.size;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let up = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = up ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (ctx.reserved[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((codewords[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        ctx.mods[r][c] = dark ? 1 : 0;
      }
    }
    up = !up;
  }
}

function writeFormatInfo(ctx, mask) {
  const n = ctx.size;
  const bits = getBchFormat(mask);
  for (let i = 0; i < 15; i++) {
    const bit = ((bits >>> i) & 1) === 1;
    if (i < 6) setFuncMod(ctx, i, 8, bit);
    else if (i < 8) setFuncMod(ctx, i + 1, 8, bit);
    else setFuncMod(ctx, n - 15 + i, 8, bit);

    if (i < 8) setFuncMod(ctx, 8, n - 1 - i, bit);
    else if (i < 9) setFuncMod(ctx, 8, 15 - i, bit);
    else setFuncMod(ctx, 8, 14 - i, bit);
  }
}

function applyMask(mods, reserved, maskId) {
  const n = mods.length;
  const out = Array.from({ length: n }, (_, r) => new Uint8Array(mods[r]));
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (reserved[r][c]) continue;
      let inv = false;
      switch (maskId) {
        case 0: inv = ((r + c) & 1) === 0; break;
        case 1: inv = (r & 1) === 0; break;
        case 2: inv = c % 3 === 0; break;
        case 3: inv = (r + c) % 3 === 0; break;
        case 4: inv = (((r >> 1) + Math.floor(c / 3)) & 1) === 0; break;
        case 5: inv = ((r * c) & 1) + ((r * c) % 3) === 0; break;
        case 6: inv = ((((r * c) & 1) + ((r * c) % 3)) & 1) === 0; break;
        case 7: inv = ((((r + c) & 1) + ((r * c) % 3)) & 1) === 0; break;
      }
      if (inv) out[r][c] ^= 1;
    }
  }
  return out;
}

function penaltyScore(mat) {
  const n = mat.length;
  let score = 0;

  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (mat[r][c] === mat[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (mat[r][c] === mat[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const s = mat[r][c] + mat[r][c + 1] + mat[r + 1][c] + mat[r + 1][c + 1];
      if (s === 0 || s === 4) score += 3;
    }
  }

  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c]) darkCount++;
    }
  }
  const pct = (darkCount * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function generateQrMatrix(text) {
  const bytes = encodeUtf8(String(text || ''));
  const version = chooseVersion(bytes.length);
  const size = 17 + version * 4;
  const codewords = buildCodewords(bytes, version);

  const ctx = makeEmptyMatrix(size);
  placeFunctionPatterns(ctx, version);
  placeDataBits(ctx, codewords);

  let bestMask = 0;
  let bestScore = Infinity;
  let bestMat = null;
  for (let m = 0; m < 8; m++) {
    const masked = applyMask(ctx.mods, ctx.reserved, m);
    // Write format info temporarily into masked matrix copy
    const tmpCtx = { size, mods: masked, reserved: ctx.reserved };
    writeFormatInfo(tmpCtx, m);
    const sc = penaltyScore(masked);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = m;
      bestMat = masked;
    }
  }
  writeFormatInfo({ size, mods: bestMat, reserved: ctx.reserved }, bestMask);
  return bestMat.map((row) => Array.from(row));
}

export function renderQrSvg(text, opts = {}) {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const margin = Number.isFinite(opts.margin) ? opts.margin : 2;
  const size = Number.isFinite(opts.size) ? opts.size : 148;
  const dark = opts.dark || '#07111e';
  const light = opts.light || '#f8fafc';
  const vb = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    let runStart = -1;
    for (let c = 0; c <= n; c++) {
      const bit = c < n ? matrix[r][c] : 0;
      if (bit && runStart < 0) {
        runStart = c;
      } else if (!bit && runStart >= 0) {
        const w = c - runStart;
        d += `M${runStart + margin},${r + margin}h${w}v1h-${w}z`;
        runStart = -1;
      }
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb} ${vb}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="房间二维码">` +
    `<rect width="100%" height="100%" fill="${light}" rx="1.5"/>` +
    `<path d="${d}" fill="${dark}"/>` +
    `</svg>`
  );
}
