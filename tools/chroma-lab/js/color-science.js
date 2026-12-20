// CHROMA LAB · Pure Perceptual Color Science Engine (Zero DOM, Zero Dependencies)
// Implements sRGB <-> Linear RGB <-> OKLab / OKLCH, deterministic OKLab K-Means++
// palette clustering, WCAG 2.1 contrast auditing, Viénot/Brettel CVD simulation,
// and CSS / JSON / GIMP (.gpl) palette serializers.

export function clamp01(value) {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function clampByte(value) {
  const rounded = Math.round(value);
  if (rounded <= 0) return 0;
  if (rounded >= 255) return 255;
  return rounded;
}

/**
 * Convert sRGB channel [0..1] to linear-light RGB [0..1] (IEC 61966-2-1).
 */
export function srgbToLinear(c) {
  const v = clamp01(c);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/**
 * Convert linear-light RGB [0..1] to sRGB [0..1] (IEC 61966-2-1).
 */
export function linearToSrgb(c) {
  const v = clamp01(c);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

export function rgbToHex(r, g, b) {
  const toHex = (n) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToRgb(hex) {
  const raw = String(hex || '').trim().replace(/^#/, '');
  let expanded = raw;
  if (raw.length === 3) {
    expanded = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
  }
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) {
    return null;
  }
  const num = Number.parseInt(expanded, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHsl(r, g, b) {
  const rn = clampByte(r) / 255;
  const gn = clampByte(g) / 255;
  const bn = clampByte(b) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;

  let h = 0;
  let s = 0;
  if (d > 1e-7) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  return {
    h: Math.round(h) % 360,
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function hslToRgb(h, s, l) {
  const hn = ((h % 360) + 360) % 360;
  const sn = clamp01(s / 100);
  const ln = clamp01(l / 100);
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hn < 60) {
    r1 = c; g1 = x;
  } else if (hn < 120) {
    r1 = x; g1 = c;
  } else if (hn < 180) {
    g1 = c; b1 = x;
  } else if (hn < 240) {
    g1 = x; b1 = c;
  } else if (hn < 300) {
    r1 = x; b1 = c;
  } else {
    r1 = c; b1 = x;
  }

  return {
    r: clampByte((r1 + m) * 255),
    g: clampByte((g1 + m) * 255),
    b: clampByte((b1 + m) * 255),
  };
}

/**
 * Linear sRGB [0..1] -> Björn Ottosson OKLab { L, a, b }
 */
export function linearRgbToOklab(r, g, b) {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(Math.max(0, l));
  const m_ = Math.cbrt(Math.max(0, m));
  const s_ = Math.cbrt(Math.max(0, s));

  return {
    L: 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
  };
}

/**
 * OKLab { L, a, b } -> Linear sRGB { r, g, b }
 */
export function oklabToLinearRgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  };
}

export function rgbToOklab(r, g, b) {
  return linearRgbToOklab(
    srgbToLinear(r / 255),
    srgbToLinear(g / 255),
    srgbToLinear(b / 255),
  );
}

export function oklabToRgb(L, a, b) {
  const lin = oklabToLinearRgb(L, a, b);
  return {
    r: clampByte(linearToSrgb(lin.r) * 255),
    g: clampByte(linearToSrgb(lin.g) * 255),
    b: clampByte(linearToSrgb(lin.b) * 255),
  };
}

export function oklabToOklch(L, a, b) {
  const C = Math.hypot(a, b);
  let h = 0;
  if (C > 1e-6) {
    h = (Math.atan2(b, a) * 180) / Math.PI;
    if (h < 0) h += 360;
  }
  return { L, C, h };
}

export function oklchToOklab(L, C, h) {
  const rad = (h * Math.PI) / 180;
  return {
    L,
    a: C * Math.cos(rad),
    b: C * Math.sin(rad),
  };
}

export function rgbToOklch(r, g, b) {
  const lab = rgbToOklab(r, g, b);
  return oklabToOklch(lab.L, lab.a, lab.b);
}

export function oklchToRgb(L, C, h) {
  const lab = oklchToOklab(L, C, h);
  return oklabToRgb(lab.L, lab.a, lab.b);
}

/**
 * WCAG 2.1 relative luminance [0..1].
 */
export function relativeLuminance(r, g, b) {
  const R = srgbToLinear(clampByte(r) / 255);
  const G = srgbToLinear(clampByte(g) / 255);
  const B = srgbToLinear(clampByte(b) / 255);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

/**
 * WCAG 2.1 contrast ratio [1..21]. Accepts either { r, g, b } objects or hex strings.
 */
export function contrastRatio(colorA, colorB) {
  const a = typeof colorA === 'string' ? hexToRgb(colorA) : colorA;
  const b = typeof colorB === 'string' ? hexToRgb(colorB) : colorB;
  if (!a || !b) return 1;
  const l1 = relativeLuminance(a.r, a.g, a.b);
  const l2 = relativeLuminance(b.r, b.g, b.b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// Keep the background fixed and try both lighter and darker tints, in 1% steps.
export function suggestReadableText(foreground, background, target = 4.5) {
  const text = hexToRgb(foreground);
  const surface = hexToRgb(background);
  if (!text || !surface) return null;
  for (let step = 0; step <= 100; step++) {
    for (const end of [0, 255]) {
      const mix = channel => Math.round(channel + (end - channel) * step / 100);
      const color = rgbToHex(mix(text.r), mix(text.g), mix(text.b));
      if (contrastRatio(color, surface) >= target) return color;
    }
  }
  return null;
}

export function classifyContrast(ratio) {
  if (ratio >= 7.0) {
    return { grade: 'AAA', passAAA: true, passAA: true, passLargeAA: true, label: 'AAA 极佳', symbol: '✓✓' };
  }
  if (ratio >= 4.5) {
    return { grade: 'AA', passAAA: false, passAA: true, passLargeAA: true, label: 'AA 达标', symbol: '✓' };
  }
  if (ratio >= 3.0) {
    return { grade: 'AA+', passAAA: false, passAA: false, passLargeAA: true, label: '大字 AA', symbol: '△' };
  }
  return { grade: 'FAIL', passAAA: false, passAA: false, passLargeAA: false, label: '不足', symbol: '✕' };
}

/**
 * Optical poetic color naming in OKLCH space.
 */
export function describeColorName(oklch) {
  const { L, C, h } = oklch;
  if (C < 0.018) {
    if (L < 0.2) return '曜石钛黑';
    if (L < 0.38) return '深灰暗影';
    if (L < 0.62) return '银盐中灰';
    if (L < 0.84) return '冷雾浅银';
    return '晨霜纯白';
  }

  const tone = L < 0.35 ? '深' : L > 0.78 ? '浅' : '';
  if (h < 22 || h >= 342) return `${tone}赤陶红`;
  if (h < 52) return L > 0.68 ? '暖杏橙' : `${tone}落日橙`;
  if (h < 82) return L > 0.72 ? '流金琥珀' : `${tone}黄铜金`;
  if (h < 115) return `${tone}橄榄金`;
  if (h < 155) return `${tone}松林绿`;
  if (h < 192) return L < 0.30 ? '玄青暗影' : L < 0.48 ? '深海黛青' : `${tone}冰川青`;
  if (h < 225) return L < 0.28 ? '暗夜钛青' : L < 0.45 ? '深海冰蓝' : `${tone}冷调冰蓝`;
  if (h < 262) return L < 0.28 ? '暗夜钛蓝' : L < 0.45 ? '星港靛蓝' : `${tone}钴蓝`;
  if (h < 305) return `${tone}暮色蓝`;
  return `${tone}绯霞红`;
}

export function formatColorSpaces(r, g, b) {
  const rc = clampByte(r);
  const gc = clampByte(g);
  const bc = clampByte(b);
  const hex = rgbToHex(rc, gc, bc);
  const hsl = rgbToHsl(rc, gc, bc);
  const oklab = rgbToOklab(rc, gc, bc);
  const oklch = oklabToOklch(oklab.L, oklab.a, oklab.b);
  const luminance = relativeLuminance(rc, gc, bc);

  return {
    r: rc,
    g: gc,
    b: bc,
    hex,
    rgbText: `rgb(${rc}, ${gc}, ${bc})`,
    hsl,
    hslText: `hsl(${hsl.h}° ${hsl.s}% ${hsl.l}%)`,
    oklab,
    oklch,
    oklchText: `oklch(${(oklch.L * 100).toFixed(1)}% ${oklch.C.toFixed(3)} ${Math.round(oklch.h)}°)`,
    luminance,
    name: describeColorName(oklch),
  };
}

/**
 * Deterministic K-Means++ clustering in OKLab perceptual space.
 * Accepts an RGBA Uint8ClampedArray/Uint8Array buffer and returns `count` dominant swatches
 * with exact area coverage percentages.
 */
export function extractPaletteOklab(rgba, width, height, options = {}) {
  const count = Math.max(1, Math.min(12, Math.floor(options.count || 6)));
  const maxSamples = Math.max(64, Math.floor(options.maxSamples || 4096));
  const maxIterations = Math.max(4, Math.floor(options.maxIterations || 24));
  const lockedSwatches = Array.isArray(options.lockedSwatches) ? options.lockedSwatches : [];

  const totalPixels = Math.max(1, width * height);
  const stride = Math.max(1, Math.floor(Math.sqrt(totalPixels / maxSamples)));

  const sampleL = [];
  const sampleA = [];
  const sampleB = [];

  for (let y = 0; y < height; y += stride) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += stride) {
      const idx = (rowOffset + x) * 4;
      if (idx + 3 >= rgba.length) continue;
      if (rgba[idx + 3] < 128) continue;
      const lab = rgbToOklab(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
      sampleL.push(lab.L);
      sampleA.push(lab.a);
      sampleB.push(lab.b);
    }
  }

  const n = sampleL.length;
  if (n === 0) {
    // Fallback neutral palette if image is completely transparent
    return Array.from({ length: count }, (_, idx) => {
      const v = Math.round(28 + (idx / Math.max(1, count - 1)) * 200);
      return {
        index: idx,
        ...formatColorSpaces(v, v, v),
        share: Number((100 / count).toFixed(1)),
        locked: false,
      };
    });
  }

  // Compute global OKLab mean for deterministic first seed
  let meanL = 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanL += sampleL[i];
    meanA += sampleA[i];
    meanB += sampleB[i];
  }
  meanL /= n;
  meanA /= n;
  meanB /= n;

  // Prepare centroids and lock flags
  const centroidsL = new Float64Array(count);
  const centroidsA = new Float64Array(count);
  const centroidsB = new Float64Array(count);
  const lockedFlags = new Uint8Array(count);
  const seeded = new Uint8Array(count);

  let seededCount = 0;
  for (let k = 0; k < count; k++) {
    const lock = lockedSwatches[k];
    if (lock && lock.locked) {
      const lab = rgbToOklab(lock.r, lock.g, lock.b);
      centroidsL[k] = lab.L;
      centroidsA[k] = lab.a;
      centroidsB[k] = lab.b;
      lockedFlags[k] = 1;
      seeded[k] = 1;
      seededCount++;
    }
  }

  // Deterministic K-Means++ (max-min OKLab distance seeding) for unlocked slots
  const minDistSq = new Float64Array(n);
  minDistSq.fill(Infinity);

  const updateMinDistances = (cL, cA, cB) => {
    for (let i = 0; i < n; i++) {
      const dL = sampleL[i] - cL;
      const dA = sampleA[i] - cA;
      const dB = sampleB[i] - cB;
      const d2 = dL * dL + dA * dA + dB * dB;
      if (d2 < minDistSq[i]) minDistSq[i] = d2;
    }
  };

  for (let k = 0; k < count; k++) {
    if (seeded[k]) {
      updateMinDistances(centroidsL[k], centroidsA[k], centroidsB[k]);
    }
  }

  for (let k = 0; k < count; k++) {
    if (seeded[k]) continue;
    let bestIdx = 0;
    let bestScore = -1;
    if (seededCount === 0) {
      // Deterministic first centroid: sample furthest from global OKLab mean
      for (let i = 0; i < n; i++) {
        const dL = sampleL[i] - meanL;
        const dA = sampleA[i] - meanA;
        const dB = sampleB[i] - meanB;
        const d2 = dL * dL + dA * dA + dB * dB;
        if (d2 > bestScore) {
          bestScore = d2;
          bestIdx = i;
        }
      }
    } else {
      // Deterministic K-Means++: pick sample with max squared distance to nearest centroid
      for (let i = 0; i < n; i++) {
        if (minDistSq[i] > bestScore) {
          bestScore = minDistSq[i];
          bestIdx = i;
        }
      }
    }
    centroidsL[k] = sampleL[bestIdx];
    centroidsA[k] = sampleA[bestIdx];
    centroidsB[k] = sampleB[bestIdx];
    seeded[k] = 1;
    seededCount++;
    updateMinDistances(centroidsL[k], centroidsA[k], centroidsB[k]);
  }

  // Lloyd refinement iterations in OKLab space
  const assignments = new Int32Array(n);
  const sumL = new Float64Array(count);
  const sumA = new Float64Array(count);
  const sumB = new Float64Array(count);
  const clusterCounts = new Int32Array(count);

  for (let iter = 0; iter < maxIterations; iter++) {
    sumL.fill(0);
    sumA.fill(0);
    sumB.fill(0);
    clusterCounts.fill(0);

    for (let i = 0; i < n; i++) {
      const sL = sampleL[i];
      const sA = sampleA[i];
      const sB = sampleB[i];
      let nearest = 0;
      let nearestD2 = Infinity;
      for (let k = 0; k < count; k++) {
        const dL = sL - centroidsL[k];
        const dA = sA - centroidsA[k];
        const dB = sB - centroidsB[k];
        const d2 = dL * dL + dA * dA + dB * dB;
        if (d2 < nearestD2) {
          nearestD2 = d2;
          nearest = k;
        }
      }
      assignments[i] = nearest;
      sumL[nearest] += sL;
      sumA[nearest] += sA;
      sumB[nearest] += sB;
      clusterCounts[nearest] += 1;
    }

    let maxShiftSq = 0;
    for (let k = 0; k < count; k++) {
      if (lockedFlags[k]) continue;
      const cnt = clusterCounts[k];
      if (cnt === 0) continue;
      const newL = sumL[k] / cnt;
      const newA = sumA[k] / cnt;
      const newB = sumB[k] / cnt;
      const dL = newL - centroidsL[k];
      const dA = newA - centroidsA[k];
      const dB = newB - centroidsB[k];
      const shiftSq = dL * dL + dA * dA + dB * dB;
      if (shiftSq > maxShiftSq) maxShiftSq = shiftSq;
      centroidsL[k] = newL;
      centroidsA[k] = newA;
      centroidsB[k] = newB;
    }

    if (maxShiftSq < 1e-8) break;
  }

  // Final assignment pass for accurate coverage counts
  clusterCounts.fill(0);
  for (let i = 0; i < n; i++) {
    const sL = sampleL[i];
    const sA = sampleA[i];
    const sB = sampleB[i];
    let nearest = 0;
    let nearestD2 = Infinity;
    for (let k = 0; k < count; k++) {
      const dL = sL - centroidsL[k];
      const dA = sA - centroidsA[k];
      const dB = sB - centroidsB[k];
      const d2 = dL * dL + dA * dA + dB * dB;
      if (d2 < nearestD2) {
        nearestD2 = d2;
        nearest = k;
      }
    }
    clusterCounts[nearest] += 1;
  }

  const rawSwatches = [];
  for (let k = 0; k < count; k++) {
    const rgb = lockedFlags[k]
      ? { r: lockedSwatches[k].r, g: lockedSwatches[k].g, b: lockedSwatches[k].b }
      : oklabToRgb(centroidsL[k], centroidsA[k], centroidsB[k]);
    const share = Number(((clusterCounts[k] / n) * 100).toFixed(1));
    rawSwatches.push({
      originalSlot: k,
      locked: Boolean(lockedFlags[k]),
      share,
      rawCount: clusterCounts[k],
      ...formatColorSpaces(rgb.r, rgb.g, rgb.b),
    });
  }

  // Keep locked swatches pinned to their indices; sort unlocked slots by area share descending
  const unlocked = rawSwatches.filter((s) => !s.locked).sort((a, b) => b.rawCount - a.rawCount);
  const result = new Array(count);
  let uPtr = 0;
  for (let k = 0; k < count; k++) {
    const entry = rawSwatches[k].locked ? rawSwatches[k] : unlocked[uPtr++];
    result[k] = {
      index: k,
      r: entry.r,
      g: entry.g,
      b: entry.b,
      hex: entry.hex,
      rgbText: entry.rgbText,
      hsl: entry.hsl,
      hslText: entry.hslText,
      oklab: entry.oklab,
      oklch: entry.oklch,
      oklchText: entry.oklchText,
      luminance: entry.luminance,
      name: entry.name,
      share: entry.share,
      locked: entry.locked,
    };
  }

  // Normalize rounded percentages so they sum cleanly to 100.0%
  const sumShare = result.reduce((acc, s) => acc + s.share, 0);
  if (result.length > 0 && Math.abs(sumShare - 100) >= 0.05) {
    let largestIdx = 0;
    for (let k = 1; k < result.length; k++) {
      if (result[k].share > result[largestIdx].share) largestIdx = k;
    }
    result[largestIdx].share = Number(Math.max(0, result[largestIdx].share + (100 - sumShare)).toFixed(1));
  }

  return result;
}

/**
 * Build full N×N WCAG 2.1 contrast matrix and automatic best AA/AAA pairs.
 */
export function buildContrastMatrix(swatches) {
  const n = swatches.length;
  const matrix = [];
  const pairs = [];
  let aaCount = 0;
  let aaaCount = 0;

  for (let i = 0; i < n; i++) {
    const row = [];
    for (let j = 0; j < n; j++) {
      const ratio = i === j ? 1 : contrastRatio(swatches[i], swatches[j]);
      const info = classifyContrast(ratio);
      row.push({
        fgIndex: i,
        bgIndex: j,
        ratio: Number(ratio.toFixed(2)),
        ...info,
      });
      if (i < j) {
        if (info.passAA) aaCount++;
        if (info.passAAA) aaaCount++;
        pairs.push({
          aIndex: i,
          bIndex: j,
          fg: swatches[i].luminance >= swatches[j].luminance ? swatches[i] : swatches[j],
          bg: swatches[i].luminance >= swatches[j].luminance ? swatches[j] : swatches[i],
          ratio: Number(ratio.toFixed(2)),
          ...info,
        });
      }
    }
    matrix.push(row);
  }

  pairs.sort((a, b) => b.ratio - a.ratio);

  return {
    matrix,
    pairs,
    bestPairs: pairs.filter((p) => p.passAA).slice(0, 6),
    aaCount,
    aaaCount,
  };
}

/**
 * Standard Viénot / Brettel linear-RGB color vision deficiency (CVD) matrices.
 * All rows sum to 1.000000 to preserve neutral achromatic tones accurately.
 */
export const CVD_MODES = Object.freeze([
  {
    id: 'normal',
    name: '正常视觉',
    en: 'Trichromacy',
    desc: '标准三色视觉（L/M/S 视锥完整响应）',
    matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  },
  {
    id: 'protanopia',
    name: '红色盲',
    en: 'Protanopia',
    desc: '缺失长波 L 视锥（Viénot 线性混淆矩阵）',
    matrix: [
      0.152286, 1.052583, -0.204868,
      0.114503, 0.786281, 0.099216,
      -0.003882, -0.048116, 1.051998,
    ],
  },
  {
    id: 'deuteranopia',
    name: '绿色盲',
    en: 'Deuteranopia',
    desc: '缺失中波 M 视锥（Viénot 线性混淆矩阵）',
    matrix: [
      0.367322, 0.860646, -0.227968,
      0.280085, 0.672501, 0.047413,
      -0.011820, 0.042940, 0.968881,
    ],
  },
  {
    id: 'tritanopia',
    name: '蓝色盲',
    en: 'Tritanopia',
    desc: '缺失短波 S 视锥（蓝黄轴混淆矩阵）',
    matrix: [
      1.255528, -0.076749, -0.178779,
      -0.078411, 0.930809, 0.147602,
      0.004733, 0.691367, 0.303900,
    ],
  },
  {
    id: 'achromatopsia',
    name: '全色盲',
    en: 'Monochromacy',
    desc: '仅保留 Rec.709 线性明度响应',
    matrix: [
      0.2126, 0.7152, 0.0722,
      0.2126, 0.7152, 0.0722,
      0.2126, 0.7152, 0.0722,
    ],
  },
]);

const CVD_MAP = new Map(CVD_MODES.map((m) => [m.id, m.matrix]));

export function getCvdMatrix(mode) {
  return CVD_MAP.get(mode) || CVD_MAP.get('normal');
}

export function simulateCvdLinearRgb(lr, lg, lb, mode) {
  if (!mode || mode === 'normal') {
    return { r: lr, g: lg, b: lb };
  }
  const m = getCvdMatrix(mode);
  return {
    r: clamp01(m[0] * lr + m[1] * lg + m[2] * lb),
    g: clamp01(m[3] * lr + m[4] * lg + m[5] * lb),
    b: clamp01(m[6] * lr + m[7] * lg + m[8] * lb),
  };
}

export function simulateCvdRgb(r, g, b, mode) {
  if (!mode || mode === 'normal') {
    return { r: clampByte(r), g: clampByte(g), b: clampByte(b) };
  }
  const lin = simulateCvdLinearRgb(
    srgbToLinear(r / 255),
    srgbToLinear(g / 255),
    srgbToLinear(b / 255),
    mode,
  );
  return {
    r: clampByte(linearToSrgb(lin.r) * 255),
    g: clampByte(linearToSrgb(lin.g) * 255),
    b: clampByte(linearToSrgb(lin.b) * 255),
  };
}

export function applyCvdToImageData(srcRgba, dstRgba, mode) {
  const len = srcRgba.length;
  if (!mode || mode === 'normal') {
    if (dstRgba !== srcRgba) dstRgba.set(srcRgba);
    return dstRgba;
  }
  const m = getCvdMatrix(mode);
  const m0 = m[0], m1 = m[1], m2 = m[2];
  const m3 = m[3], m4 = m[4], m5 = m[5];
  const m6 = m[6], m7 = m[7], m8 = m[8];

  for (let i = 0; i < len; i += 4) {
    const lr = srgbToLinear(srcRgba[i] / 255);
    const lg = srgbToLinear(srcRgba[i + 1] / 255);
    const lb = srgbToLinear(srcRgba[i + 2] / 255);
    dstRgba[i] = clampByte(linearToSrgb(clamp01(m0 * lr + m1 * lg + m2 * lb)) * 255);
    dstRgba[i + 1] = clampByte(linearToSrgb(clamp01(m3 * lr + m4 * lg + m5 * lb)) * 255);
    dstRgba[i + 2] = clampByte(linearToSrgb(clamp01(m6 * lr + m7 * lg + m8 * lb)) * 255);
    dstRgba[i + 3] = srcRgba[i + 3];
  }
  return dstRgba;
}

// ==================== Palette Format Serializers ====================

export function formatPaletteCss(swatches, title = 'CHROMA LAB Palette') {
  const lines = [
    `/* ${title} — Generated by CHROMA LAB (OKLab Perceptual Clustering) */`,
    ':root {',
  ];
  swatches.forEach((s, i) => {
    lines.push(`  --chroma-${i + 1}: ${s.hex}; /* ${s.oklchText} · ${s.share}% · ${s.name} */`);
  });
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

export function formatPaletteJson(swatches, meta = {}) {
  const payload = {
    generator: 'CHROMA LAB (OKLab Perceptual Palette)',
    title: meta.title || 'CHROMA LAB Palette',
    preset: meta.preset || 'neutral',
    colors: swatches.map((s, i) => ({
      index: i + 1,
      name: s.name,
      hex: s.hex,
      rgb: { r: s.r, g: s.g, b: s.b },
      hsl: s.hsl,
      oklch: {
        L: Number(s.oklch.L.toFixed(4)),
        C: Number(s.oklch.C.toFixed(4)),
        h: Number(s.oklch.h.toFixed(1)),
      },
      luminance: Number(s.luminance.toFixed(4)),
      coveragePercent: s.share,
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function formatPaletteGpl(swatches, title = 'CHROMA LAB Palette') {
  const safeTitle = String(title).replace(/[\r\n]+/g, ' ').trim() || 'CHROMA LAB Palette';
  const lines = [
    'GIMP Palette',
    `Name: ${safeTitle}`,
    `Columns: ${Math.min(6, Math.max(1, swatches.length))}`,
    '# Generated by CHROMA LAB (OKLab Perceptual Clustering)',
  ];
  for (const s of swatches) {
    const rPad = String(clampByte(s.r)).padStart(3, ' ');
    const gPad = String(clampByte(s.g)).padStart(3, ' ');
    const bPad = String(clampByte(s.b)).padStart(3, ' ');
    lines.push(`${rPad} ${gPad} ${bPad}\t${s.name} (${s.hex.toUpperCase()})`);
  }
  return `${lines.join('\n')}\n`;
}
