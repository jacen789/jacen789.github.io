import { clamp, wrapCoord } from './math.js';

/**
 * Shared Verlet cloth scarf & drifting courtyard petals physics
 * Used by both `IssenWorld` and the homepage Hero canvas.
 */

export function createScarfNodes(count = 8, x = 0, y = 0, angle = 0) {
  const nodes = [];
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let i = 0; i < count; i++) {
    nodes.push({
      x: x - cos * i * 5.2,
      y: y - sin * i * 5.2 + i * 1.4,
    });
  }
  return nodes;
}

export function resetScarf(nodes, x = 0, y = 0, angle = 0) {
  if (!nodes) return;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let i = 0; i < nodes.length; i++) {
    nodes[i].x = x - cos * i * 5.2;
    nodes[i].y = y - sin * i * 5.2 + i * 1.4;
  }
}

export function whipScarfAlongSlash(nodes, x0, y0, x1, y1, angle) {
  if (!nodes || nodes.length === 0) return;
  const trailDist = Math.min(48, Math.hypot(x1 - x0, y1 - y0));
  const denom = Math.max(1, nodes.length - 1);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let i = 0; i < nodes.length; i++) {
    const back = (i / denom) * trailDist;
    nodes[i].x = x1 - cos * back;
    nodes[i].y = y1 - sin * back;
  }
}

export function stepScarf(nodes, anchorX, anchorY, facingAngle, dt, simTime, segLen = 5.6) {
  if (!nodes || nodes.length === 0) return;
  nodes[0].x = anchorX;
  nodes[0].y = anchorY;

  const windAngle = Math.PI * 0.85;
  const cosWind = Math.cos(windAngle);
  const sinWind = Math.sin(windAngle);
  const cosFace = Math.cos(facingAngle);

  for (let i = 1; i < nodes.length; i++) {
    const node = nodes[i];
    const flutter = Math.sin(simTime * 5.2 + i * 0.85) * 14;
    node.x += (cosWind * 26 - cosFace * 18) * dt;
    node.y += (sinWind * 18 + flutter) * dt;
  }

  for (let iter = 0; iter < 4; iter++) {
    nodes[0].x = anchorX;
    nodes[0].y = anchorY;
    for (let i = 1; i < nodes.length; i++) {
      const prev = nodes[i - 1];
      const cur = nodes[i];
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      const d = Math.hypot(dx, dy) || 0.001;
      if (d > segLen || d < segLen * 0.45) {
        const pull = (d - segLen) / d;
        cur.x -= dx * pull;
        cur.y -= dy * pull;
      }
    }
  }
}

export function createPetals(
  count = 28,
  { minX = -540, maxX = 540, minY = -340, maxY = 340, rng = Math.random } = {}
) {
  const petals = [];
  const randRange = (lo, hi) => lo + (hi - lo) * rng();
  for (let i = 0; i < count; i++) {
    petals.push({
      x: randRange(minX, maxX),
      y: randRange(minY, maxY),
      vx: randRange(-26, -10),
      vy: randRange(10, 24),
      rot: randRange(0, Math.PI * 2),
      vrot: randRange(-1.6, 1.6),
      tilt: randRange(0, Math.PI * 2),
      vtilt: randRange(1.2, 2.8),
      size: randRange(4.4, 8.2),
      alpha: randRange(0.42, 0.85),
      tint: rng() < 0.72 ? 'crimson' : 'gold',
    });
  }
  return petals;
}

export function stepPetals(petals, bounds, dt, simTime) {
  if (!petals || petals.length === 0) return;
  const { minX, maxX, minY, maxY } = bounds;
  const damp = Math.exp(-dt * 2.4);
  for (let i = 0; i < petals.length; i++) {
    const p = petals[i];
    const baseVx = -18 + Math.sin(simTime * 0.7 + i) * 7;
    const baseVy = 15 + Math.cos(simTime * 0.6 + i * 0.7) * 5;
    p.vx = p.vx * damp + baseVx * (1 - damp);
    p.vy = p.vy * damp + baseVy * (1 - damp);
    p.x = wrapCoord(p.x + p.vx * dt, minX, maxX);
    p.y = wrapCoord(p.y + p.vy * dt, minY, maxY);
    p.rot += p.vrot * dt;
    p.tilt += p.vtilt * dt;
  }
}

export function disturbPetalsAlongSlash(
  petals,
  p0x,
  p0y,
  p1x,
  p1y,
  slashAngle,
  { radius = 95, impulse = 320, rng = Math.random } = {}
) {
  if (!petals || petals.length === 0) return;
  const dx = p1x - p0x;
  const dy = p1y - p0y;
  const lenSq = Math.max(1, dx * dx + dy * dy);
  const cos = Math.cos(slashAngle);
  const sin = Math.sin(slashAngle);
  const nx = -sin;
  const ny = cos;

  for (let i = 0; i < petals.length; i++) {
    const p = petals[i];
    const t = clamp(((p.x - p0x) * dx + (p.y - p0y) * dy) / lenSq, 0, 1);
    const projX = p0x + dx * t;
    const projY = p0y + dy * t;
    const ox = p.x - projX;
    const oy = p.y - projY;
    const d = Math.hypot(ox, oy);
    if (d <= radius) {
      const strength = (1 - d / radius) * impulse;
      const side = ox * nx + oy * ny >= 0 ? 1 : -1;
      p.vx += cos * strength * 0.7 + nx * side * strength * 0.85;
      p.vy += sin * strength * 0.7 + ny * side * strength * 0.85;
      p.vrot = side * (6.5 + rng() * 4.5);
    }
  }
}
