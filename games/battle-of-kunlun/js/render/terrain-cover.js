import { ARENA_OBSTACLES, WORLD_H, WORLD_W } from '../core/constants.js';
import { MOUNTAIN_PASSES } from '../core/mountain-passes.js';
import { VALLEY_MARGIN } from '../core/valley.js';
import { OPEN_RIDGE_PATHS, RIDGE_PATHS } from './ridges.js';

// A body on the far bank disappears behind the rock facing the camera.
// The masks are projected once from the model, so a leap uncovers itself
// naturally as its feet rise. These masks never drive collision or vision.
const silhouettes = [];
const seams = new Map(MOUNTAIN_PASSES.map(p => [p.wall.id, p]));
export function ridgeCover(x, y, view) {
  if (view.survey || typeof Path2D === 'undefined') return null;
  for (const wall of ARENA_OBSTACLES) {
    if (x < Math.min(wall.x1, wall.x2) - 106 || x > Math.max(wall.x1, wall.x2) + 106 ||
        y < Math.min(wall.y1, wall.y2) - 200 || y > Math.max(wall.y1, wall.y2)) continue;
    const dx = wall.x2 - wall.x1;
    const t = dx ? Math.min(1, Math.max(0, (x - wall.x1) / dx)) : wall.y2 > wall.y1 ? 1 : 0;
    const front = wall.y1 + t * (wall.y2 - wall.y1);
    if (y > front || (dx && front - y > 200)) continue;
    const pass = seams.get(wall.id);
    const open = pass && (view.world.openPasses & pass.bit);
    const key = open ? ARENA_OBSTACLES.length + pass.slot : wall.id;
    if (!silhouettes[key]) {
      const behind = new Path2D(open ? OPEN_RIDGE_PATHS[pass.slot] : RIDGE_PATHS[wall.id]);
      const clear = new Path2D(behind);
      clear.rect(-VALLEY_MARGIN, -VALLEY_MARGIN, WORLD_W + VALLEY_MARGIN * 2, WORLD_H + VALLEY_MARGIN * 2);
      silhouettes[key] = { behind, clear };
    }
    return silhouettes[key];
  }
  return null;
}
