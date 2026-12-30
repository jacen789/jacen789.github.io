import { ARENA_OBSTACLES, HEAD_R, PASS_WALL_IDS } from './config.js';
import { indexRidges } from './math.js';

// Each bit and its neighbour are a half turn apart. The remaining
// landmarks, buildings, camps and end points keep their original ids.
export const PASS_WIDTH = 128;
export const MOUNTAIN_PASSES = PASS_WALL_IDS.map((id, slot) => {
  const wall = ARENA_OBSTACLES[id];
  const { x1, y1, x2, y2, x, y, r } = wall;
  const length = Math.hypot(x2 - x1, y2 - y1);
  const dx = (x2 - x1) / length, dy = (y2 - y1) / length;
  const cut = PASS_WIDTH / 2 + r;
  function end(id, x1, y1, x2, y2) {
    return Object.freeze({ kind: 'wall', id, r, height: wall.height, x1, y1, x2, y2, x: (x1 + x2) / 2, y: (y1 + y2) / 2 });
  }
  const ends = [
    end(id, x1, y1, x - dx * cut, y - dy * cut),
    end(ARENA_OBSTACLES.length + slot, x + dx * cut, y + dy * cut, x2, y2),
  ];
  return { wall, bit: 1 << slot, slot, x, y, dx, dy, ends };
});

export function mirrorPasses(mask) {
  return ((mask & 85) << 1) | ((mask & 170) >> 1);
}

// The other team draws a separate view of the terrain on each frame.
// Reuse the same arrays for it, without keeping every old nav graph.
const layouts = new Map();
export function passObstacles(mask) {
  if (!mask) return ARENA_OBSTACLES;
  let walls = layouts.get(mask);
  if (!walls) {
    const parts = ARENA_OBSTACLES.slice();
    for (const { wall, bit, ends } of MOUNTAIN_PASSES) {
      if (!(mask & bit)) continue;
      parts[wall.id] = ends[0];
      parts.push(ends[1]);
    }
    walls = indexRidges(Object.freeze(parts));
    if (layouts.size >= 8) layouts.delete(layouts.keys().next().value);
    layouts.set(mask, walls);
  }
  return walls;
}

export function setOpenPasses(world, mask) {
  if (world.openPasses === mask) return;
  world.obstacles = passObstacles(mask);
  world.openPasses = mask;
}

// Signed distance along the ground normal. The abutments themselves
// are safe seats for other beasts and cannot be displaced by repair.
export function passSide(pass, point) {
  return (point.y - pass.y) * pass.dx - (point.x - pass.x) * pass.dy;
}

export function acrossPass(pass, side, along = 0) {
  return {
    x: pass.x - pass.dy * side + pass.dx * along,
    y: pass.y + pass.dx * side + pass.dy * along,
  };
}

// Heavy impacts land on one lip of the intact rock. Aim at its centre
// or at the exposed vein, not the entire circular area of the spell.
export function seamAt(world, point, open, radius = HEAD_R) {
  for (const pass of MOUNTAIN_PASSES) {
    if (!!(world.openPasses & pass.bit) !== open) continue;
    if (Math.abs(point.x - pass.x) > 90 || Math.abs(point.y - pass.y) > 90) continue;
    if (Math.abs((point.x - pass.x) * pass.dx + (point.y - pass.y) * pass.dy) > 46 ||
        Math.abs(passSide(pass, point)) > pass.wall.r + radius + 14) continue;
    if (world.obstacles?.[pass.wall.id] === (open ? pass.ends[0] : pass.wall)) return pass;
  }
  return null;
}

export function blocksRepair(pass, unit) {
  const along = (unit.x - pass.x) * pass.dx + (unit.y - pass.y) * pass.dy;
  return Math.abs(along) <= PASS_WIDTH / 2 + pass.wall.r &&
    Math.abs(passSide(pass, unit)) < pass.wall.r + Math.max(HEAD_R, unit.r || 0) + 2;
}
