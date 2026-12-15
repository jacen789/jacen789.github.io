import { DEFAULT_G, DEFAULT_SOFTENING } from './integrator.js';

// Lookup table for 16 Marching Squares edge intersections
// Edges: 0 = top (tl-tr), 1 = right (tr-br), 2 = bottom (br-bl), 3 = left (bl-tl)
const MS_EDGES = [
  [],
  [[3, 2]],
  [[2, 1]],
  [[3, 1]],
  [[0, 1]],
  [[0, 3], [1, 2]],
  [[0, 2]],
  [[0, 3]],
  [[0, 3]],
  [[0, 2]],
  [[0, 1], [2, 3]],
  [[0, 1]],
  [[1, 3]],
  [[1, 2]],
  [[2, 3]],
  [],
];

function interp(v1, v2, iso) {
  const denom = v2 - v1;
  if (Math.abs(denom) < 1e-9) return 0.5;
  const t = (iso - v1) / denom;
  return Math.max(0, Math.min(1, t));
}

function edgePoint(edge, x0, y0, cellW, cellH, tl, tr, br, bl, iso) {
  switch (edge) {
    case 0:
      return [x0 + interp(tl, tr, iso) * cellW, y0];
    case 1:
      return [x0 + cellW, y0 + interp(tr, br, iso) * cellH];
    case 2:
      return [x0 + interp(bl, br, iso) * cellW, y0 + cellH];
    case 3:
    default:
      return [x0, y0 + interp(tl, bl, iso) * cellH];
  }
}

/**
 * Sample softened gravitational potential on a grid and extract equipotential isolines via Marching Squares.
 */
export function computeEquipotentialContours(bodies, bounds, opts = {}) {
  if (!bodies || bodies.length === 0) return [];

  const {
    G = DEFAULT_G,
    softening = DEFAULT_SOFTENING,
    cols = 64,
    rows = 40,
    levels = 7,
  } = opts;

  const { minX, maxX, minY, maxY } = bounds;
  const width = maxX - minX;
  const height = maxY - minY;
  if (width <= 0 || height <= 0) return [];

  const nx = cols + 1;
  const ny = rows + 1;
  const cellW = width / cols;
  const cellH = height / rows;
  const eps2 = Math.max(420, softening * softening * 96);

  let maxMass = 10;
  for (const b of bodies) {
    if (b.mass > maxMass) maxMass = b.mass;
  }
  const refPhi = (G * maxMass) / 260;

  const field = new Float64Array(nx * ny);
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (let iy = 0; iy < ny; iy++) {
    const py = minY + iy * cellH;
    for (let ix = 0; ix < nx; ix++) {
      const px = minX + ix * cellW;
      let absPhi = 0;
      for (let k = 0; k < bodies.length; k++) {
        const b = bodies[k];
        const dx = px - b.x;
        const dy = py - b.y;
        absPhi += (G * b.mass) / Math.sqrt(dx * dx + dy * dy + eps2);
      }
      const s = Math.log1p(absPhi / Math.max(1e-3, refPhi));
      field[iy * nx + ix] = s;
      if (s < minVal) minVal = s;
      if (s > maxVal) maxVal = s;
    }
  }

  const span = maxVal - minVal;
  if (span < 1e-6) return [];

  const result = [];
  for (let l = 1; l <= levels; l++) {
    const norm = l / (levels + 1);
    // Bias contour spacing slightly toward gravitational wells for rich detail
    const iso = minVal + span * Math.pow(norm, 1.25);
    const segments = [];

    for (let iy = 0; iy < rows; iy++) {
      const y0 = minY + iy * cellH;
      const rowOffset = iy * nx;
      const nextOffset = (iy + 1) * nx;

      for (let ix = 0; ix < cols; ix++) {
        const x0 = minX + ix * cellW;
        const tl = field[rowOffset + ix];
        const tr = field[rowOffset + ix + 1];
        const bl = field[nextOffset + ix];
        const br = field[nextOffset + ix + 1];

        let mask = 0;
        if (tl >= iso) mask |= 8;
        if (tr >= iso) mask |= 4;
        if (br >= iso) mask |= 2;
        if (bl >= iso) mask |= 1;

        const pairs = MS_EDGES[mask];
        if (!pairs || pairs.length === 0) continue;

        for (const [e1, e2] of pairs) {
          const p1 = edgePoint(e1, x0, y0, cellW, cellH, tl, tr, br, bl, iso);
          const p2 = edgePoint(e2, x0, y0, cellW, cellH, tl, tr, br, bl, iso);
          segments.push([p1[0], p1[1], p2[0], p2[1]]);
        }
      }
    }

    if (segments.length > 0) {
      result.push({ levelNorm: norm, segments });
    }
  }

  return result;
}
