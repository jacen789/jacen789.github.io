// Orthographic camera. The terrain and the rigged actors use
// the same angle. Only the x/y footprint participates in collisions.
import { ARENA_BASES, ARENA_FOUNTAINS, ARENA_OBSTACLES, HEAD_R, SKILL_CONFIG, TEAM_RED, WORLD_W, WORLD_H, VALLEY_MARGIN, isInRiver } from './constants.js';
import { clamp, closestPointOnSegment, normalizeAngle, raycastWallHit } from './math.js';
import { getMechTier } from './roster.js';

export const GROUND_SCALE = 0.68;
export const RISE_SCALE = Math.sqrt(1 - GROUND_SCALE * GROUND_SCALE);
export { VALLEY_MARGIN };

// A rotation, a minimap peek or a training drag can reach a corner before
// the tracking camera catches up. Frame the real terrain, including enough
// room for shake, and use this same lens for rendering and pointer picking.
export function frameValley(x, y, zoom, width, height) {
  const border = VALLEY_MARGIN - 30;
  zoom = Math.max(zoom, width / (WORLD_W + border * 2), height / ((WORLD_H + border * 2) * GROUND_SCALE));
  const left = width / (2 * zoom) - border;
  const top = height / (2 * zoom * GROUND_SCALE) - border;
  return {
    camX: clamp(x, left, WORLD_W - left),
    camY: clamp(y, top, WORLD_H - top),
    zoom,
  };
}

// Half a turn around the map centre is its own inverse. Only ground
// coordinates change. Elevation, screen text and the wire format stay put.
export function viewSign(team) {
  return team === TEAM_RED ? -1 : 1;
}

export function teamPoint(x, y, team) {
  return team === TEAM_RED ? { x: WORLD_W - x, y: WORLD_H - y } : { x, y };
}

export function teamAngle(angle, team) {
  return team === TEAM_RED && Number.isFinite(angle) ? normalizeAngle(angle + Math.PI) : angle;
}

export function screenAngle(dx, dy, team) {
  return teamAngle(Math.atan2(dy / GROUND_SCALE, dx), team);
}

export function projectGround(x, y, height, camera, width, depth) {
  const sign = viewSign(camera.team);
  return {
    x: width / 2 + (x - camera.camX) * sign * camera.camZoom,
    y: depth / 2 + ((y - camera.camY) * sign * GROUND_SCALE - height * RISE_SCALE) * camera.camZoom,
  };
}

export function pickGround(x, y, camera, width, depth) {
  const sign = viewSign(camera.team);
  return {
    x: camera.camX + sign * (x - width / 2) / camera.camZoom,
    y: camera.camY + sign * (y - depth / 2) / (camera.camZoom * GROUND_SCALE),
  };
}

// Two files of three points inside each fountain. Leaving the center
// clear lets a diagonal input skim the crystal instead of pinning the
// pilot to its back. Half a turn gives red exactly the same exit.
export function getFountainSpawnPoint(team, slotIndex = 0, occupants = []) {
  const side = team === 1 ? 1 : 0;
  const fountain = ARENA_FOUNTAINS[side];
  const dir = side ? -Math.SQRT1_2 : Math.SQRT1_2;
  const offset = ARENA_BASES[side].r + HEAD_R + 2;
  let point;
  for (let i = 0; i < 6; i++) {
    const slot = (i + slotIndex) % 6;
    const advance = (Math.floor(slot / 2) - 1) * 66;
    const lane = slot % 2 ? offset : -offset;
    point = {
      x: fountain.x + dir * (advance + lane),
      y: fountain.y + dir * (lane - advance),
      angle: Math.atan2(-dir, dir),
    };
    if (!occupants.some(u => !u.dead && Math.hypot(u.x - point.x, u.y - point.y) < HEAD_R * 3)) break;
  }
  return point;
}

export function getFrostRadius(mech) {
  return Math.round(SKILL_CONFIG.frostRadius * getMechTier(mech).scale);
}

// Rain belongs to the terrain. It also helps an opponent counter the dragon.
export function isOnWater(world, target) {
  if (isInRiver(target.x, target.y)) return true;
  for (const caster of world?.mechs || []) {
    if (caster.dead || !(caster.frostTimer > 0)) continue;
    const radius = getFrostRadius(caster);
    const dx = target.x - caster.x;
    const dy = target.y - caster.y;
    if (dx * dx + dy * dy <= radius * radius) return true;
  }
  return false;
}

export function resolveObstacleCollision(mech, obstacles = ARENA_OBSTACLES, { force = false } = {}) {
  if (!mech || !Array.isArray(obstacles) || obstacles.length === 0) return false;
  if (!force && ((mech.ghostTimer || 0) > 0 || (mech.dashTimer > 0 && mech.dashWallPass))) {
    return false;
  }
  let adjusted = false;
  const minB = HEAD_R + 6;
  const maxX = WORLD_W - minB;
  const maxY = WORLD_H - minB;
  for (let pass = 0; pass < 2; pass++) {
    let passAdjusted = false;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (!obs) continue;
      const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
      const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
      const x2 = Number.isFinite(obs.x2) ? obs.x2 : x1;
      const y2 = Number.isFinite(obs.y2) ? obs.y2 : y1;
      const minD = (obs.r || 28) + HEAD_R;
      const pt = closestPointOnSegment(mech.x, mech.y, x1, y1, x2, y2);
      const dx = mech.x - pt.x;
      const dy = mech.y - pt.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD * minD) {
        const dist = Math.sqrt(d2);
        let nx = 1;
        let ny = 0;
        if (dist > 1e-4) {
          nx = dx / dist;
          ny = dy / dist;
        } else {
          const sx = x2 - x1;
          const sy = y2 - y1;
          const sl = Math.hypot(sx, sy);
          if (sl > 1e-4) {
            nx = -sy / sl;
            ny = sx / sl;
          }
        }
        mech.x = clamp(pt.x + nx * minD, minB, maxX);
        mech.y = clamp(pt.y + ny * minD, minB, maxY);
        adjusted = true;
        passAdjusted = true;
      }
    }
    if (!passAdjusted) break;
  }
  return adjusted;
}

export function resolveStructureCollision(mech, structures = null, { force = false } = {}) {
  if (!mech || !Array.isArray(structures) || structures.length === 0) return false;
  if (!force && ((mech.ghostTimer || 0) > 0 || (mech.dashTimer > 0 && mech.dashWallPass))) {
    return false;
  }
  let adjusted = false;
  const minB = HEAD_R + 6;
  const maxX = WORLD_W - minB;
  const maxY = WORLD_H - minB;
  for (let i = 0; i < structures.length; i++) {
    const s = structures[i];
    if (!s || s.destroyed) continue;
    const minD = (s.r || 36) + HEAD_R;
    const dx = mech.x - s.x;
    const dy = mech.y - s.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < minD * minD) {
      const dist = Math.sqrt(d2);
      const nx = dist > 1e-4 ? dx / dist : 1;
      const ny = dist > 1e-4 ? dy / dist : 0;
      mech.x = clamp(s.x + nx * minD, minB, maxX);
      mech.y = clamp(s.y + ny * minD, minB, maxY);
      adjusted = true;
    }
  }
  return adjusted;
}

// Trace the whole footprint, including intact structures. Start just inside
// the contact tolerance so a unit touching a wall can still leave it.
export function traceDisplacement(world, start, angle, range, wallPass = false) {
  const obstacles = world?.obstacles || ARENA_OBSTACLES;
  const structures = world?.structures || [];
  const margin = HEAD_R + 6;
  let distance = range;
  if (!wallPass) {
    const solid = structures.filter(s => s && !s.destroyed);
    const hit = raycastWallHit(start.x, start.y, angle, range, [...obstacles, ...solid], HEAD_R - 0.01);
    distance = hit.dist;
  }
  const end = {
    x: clamp(start.x + Math.cos(angle) * distance, margin, WORLD_W - margin),
    y: clamp(start.y + Math.sin(angle) * distance, margin, WORLD_H - margin),
  };
  resolveObstacleCollision(end, obstacles);
  resolveStructureCollision(end, structures);
  return end;
}

export function hasLandingImpact(skill) {
  return skill?.kind === 'dash_nova' || (skill?.kind === 'team_haste' && skill.pulseRadius > 0);
}

// Preview and combat must agree even when a push starts in rain, grazes a
// wall or ends against an intact tower. No side effects during aiming.
export function predictKnockback(world, mech, source, strength, radius) {
  let nearest = mech;
  const hdx = mech.x - source.x;
  const hdy = mech.y - source.y;
  let dist2 = hdx * hdx + hdy * hdy;
  const body = mech.body;
  if (body) {
    for (let i = 0; i < body.length; i++) {
      const point = body[i];
      const dx = point.x - source.x;
      const dy = point.y - source.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < dist2) {
        nearest = point;
        dist2 = d2;
      }
    }
  }
  if (dist2 > radius * radius) return null;
  const angle = dist2 > 0.01
    ? Math.atan2(nearest.y - source.y, nearest.x - source.x)
    : Math.atan2(hdy, hdx);
  const wet = isOnWater(world, mech);
  const end = traceDisplacement(world, mech, angle, strength * (wet ? 1.6 : 1));
  return { ...end, angle, wet };
}

export function pulseStrength(mech) {
  return Math.round(SKILL_CONFIG.pulseStrength * (1 + (getMechTier(mech).scale - 1) * .6));
}
