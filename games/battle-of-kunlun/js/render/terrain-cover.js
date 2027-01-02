import { WORLD_W, WORLD_H, VALLEY_MARGIN } from '../core/constants.js';
import { RIDGE_LEVELS, ridgeRegions, RIDGE_STEP as STEP } from './ridges.js';

// Each point stores the ground y of the foremost rock or leaf on that
// viewing ray. The same projected pixel can be in front of a creature
// entering a pass and behind it on the way out. Zero means open sky.
function readSurface(section, rows) {
  const { width, y } = section;
  const depth = new Uint16Array(rows.length * width);
  let near = 0, far = Infinity;
  for (let j = 0; j < rows.length; j++) {
    const row = rows[j];
    for (let i = 0; i < row.length; i++) {
      const level = RIDGE_LEVELS.indexOf(row[i]);
      if (level <= 0) continue;
      const front = y + j * STEP + 2 * level;
      depth[j * width + i] = front;
      near = Math.max(near, front);
      far = Math.min(far, front);
    }
  }
  return { depth, near, far, slices: new Map(), edges: new Uint8Array(depth.length) };
}

const across = [-1, 0, 1, 0], along = [0, -1, 0, 1];
// Walk with the foreground on the right. Start at an unused left
// edge. Exterior loops and holes have opposite winding. The exported
// border is clear on all sides so the walk needs no padding or canvas.
function contour(section, surface, plane) {
  const { x, y, width } = section;
  const { depth, edges } = surface;
  const step = [-1, -width, 1, width];
  const path = new Path2D();
  edges.fill(0);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (let start = width; start < depth.length - width; start++) {
    if (depth[start] <= plane || depth[start - 1] > plane || edges[start]) continue;
    let index = start, side = 0;
    let ax, ay, bx, by;
    do {
      if (!side) edges[index] = 1;
      const vx = x + (index % width) * STEP;
      const vy = y + Math.floor(index / width) * STEP;
      const outside = depth[index + step[side]];
      const shift = outside ? (depth[index] - plane) / (depth[index] - outside) : .5;
      const px = vx + across[side] * STEP * shift;
      const py = vy + along[side] * STEP * shift;
      left = Math.min(left, px);
      right = Math.max(right, px);
      top = Math.min(top, py);
      bottom = Math.max(bottom, py);
      // Merge straight runs of the sampled silhouette, not its corners.
      // Fractional depth cuts still keep every intermediate vertex.
      if (index === start && !side) {
        path.moveTo(px, py);
        ax = px;
        ay = py;
      } else if (plane) path.lineTo(px, py);
      else if ((px - bx) * (by - ay) !== (py - by) * (bx - ax)) {
        path.lineTo(bx, by);
        ax = bx;
        ay = by;
      }
      bx = px;
      by = py;
      const forward = (side + 1) % 4;
      const next = index + step[forward];
      if (depth[next] <= plane) {
        side = forward;
      } else if (depth[next + step[side]] > plane) {
        index = next + step[side];
        side = (side + 3) % 4;
      } else index = next;
    } while (index !== start || side);
    if (!plane) path.lineTo(bx, by);
    path.closePath();
  }
  return { behind: path, left, top, right, bottom };
}

// Count only surfaces in front of this foot position and inside the
// projected stamp. Long upright ridges and their turns have a large
// empty bounding box. Never allocate a clip for a body in that space.
function overlaps(section, depth, x, y, width, forward, back) {
  const stride = section.width;
  const left = Math.max(1, Math.floor((x - section.x - width) / STEP));
  const right = Math.min(stride - 2, Math.ceil((x - section.x + width) / STEP));
  const top = Math.max(1, Math.floor((y - section.y - back) / STEP));
  const bottom = Math.min(section.closed.length - 2, Math.ceil((y - section.y + forward) / STEP));
  for (let row = bottom; row >= top; row--) {
    const end = row * stride + right;
    for (let cell = row * stride + left; cell <= end; cell++) {
      if (depth[cell] > y) return true;
    }
  }
  return false;
}

function slice(section, surface, y) {
  if (y >= surface.near) return null;
  // Keep the full silhouette at the back. Reuse nearby foot positions
  // within two world units, including the many bodies of a wave.
  if (y < surface.far) return surface.floor ??= contour(section, surface, 0);
  const plane = 2 * Math.floor(y / 2) + .5;
  const cache = surface.slices;
  if (!cache.has(plane)) {
    if (cache.size === 12) cache.delete(cache.keys().next().value);
    cache.set(plane, contour(section, surface, plane));
  }
  return cache.get(plane);
}

function rock(region, view) {
  const { section } = region;
  const state = section.bit & view.world?.openPasses ? 'open' : 'closed';
  return region[state] ??= readSurface(section, section[state]);
}

// These surfaces are below every ridge, regardless of the hero's
// footing. One floor clipping path for water, tracks and all shadows.
let ground = { pieces: [] };

export function clipGround(ctx, view) {
  if (view.survey || typeof Path2D === 'undefined' || !Path2D.prototype.addPath) return;
  const pieces = [];
  for (let i = 0; i < ridgeRegions.length; i++) {
    const region = ridgeRegions[i];
    const { section, right, bottom } = region;
    const dx = right - section.x, dy = bottom - section.y;
    if (!view.inView(section.x + dx / 2, section.y + dy / 2, dx / 2 + 28, dy / 2 + 28)) continue;
    const surface = rock(region, view);
    surface.floor ??= contour(section, surface, 0);
    pieces.push(surface.floor.behind);
  }
  if (!pieces.length) return;
  // Keep only the last composition. The immutable paths themselves are
  // the key, so opening a pass takes effect in the same frame.
  if (ground.pieces.length !== pieces.length || pieces.some((path, i) => path !== ground.pieces[i])) {
    const path = new Path2D();
    path.rect(-VALLEY_MARGIN, -VALLEY_MARGIN, WORLD_W + 2 * VALLEY_MARGIN, WORLD_H + 2 * VALLEY_MARGIN);
    for (const piece of pieces) path.addPath(piece);
    ground = { pieces, path };
  }
  ctx.clip(ground.path, 'evenodd');
}

// A jump rises above the rock naturally. Only visible bodies reach
// this step, never targets hidden by team sight.
export function ridgeCover(x, y, view, width = 88, forward = 68, back = 126) {
  if (view.survey || typeof Path2D === 'undefined' || !Path2D.prototype.addPath) return null;
  let cover = null;
  for (let i = 0; i < ridgeRegions.length; i++) {
    const region = ridgeRegions[i];
    const { section } = region;
    if (x < section.x - width || x > region.right + width ||
        y < section.y - forward || y > region.bottom + back) continue;
    const surface = rock(region, view);
    if (!overlaps(section, surface.depth, x, y, width, forward, back)) continue;
    const layer = slice(section, surface, y);
    if (!layer) continue;
    if (!cover) cover = layer;
    else {
      const behind = new Path2D(cover.behind);
      behind.addPath(layer.behind);
      cover = { behind, left: Math.min(cover.left, layer.left), right: Math.max(cover.right, layer.right),
        top: Math.min(cover.top, layer.top), bottom: Math.max(cover.bottom, layer.bottom) };
    }
  }
  if (cover && !cover.clear) {
    const { behind, left, top, right, bottom } = cover;
    const clear = new Path2D(behind);
    // Include the longest tail swing even if just its tip touches a corner.
    clear.rect(left - 410, top - 470, right - left + 820, bottom - top + 880);
    cover.clear = clear;
  }
  return cover;
}

// Work in world coordinates before moving the canvas origin to the
// impact. A crest and its spray share a foot, not the caster's centre.
export function clipContact(ctx, view, x, y, width, forward, back) {
  const cover = ridgeCover(x, y, view, width, forward, back);
  if (cover) ctx.clip(cover.clear, 'evenodd');
}
