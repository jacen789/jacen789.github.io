import { isOnWater, sealsWater, soilSlip, waterSealed, zoneContains } from './water-surface.js';
export { submergedEmber, getFrostRadius, isOnWater, naturalWater, riverUnderfoot, zoneContains } from './water-surface.js';
import { trampleSite } from './reeds.js';
import { seamAt } from './mountain-passes.js';
import { cutsFord } from './stone-ford.js';
import { isNight } from './river-weather.js';
import { visibleZone } from './observations.js';
import { hiddenFrom } from './team-sight.js';
// Orthographic camera. The terrain and the rigged actors use
// the same angle. Only the x/y footprint participates in collisions.
import { ARENA_FOUNTAINS, ARENA_OBSTACLES, BEAST_SPACING, BOSS_ROAM_RADIUS, HEAD_R, SKILL_CONFIG, SKILL_TYPES, TEAM_RED, WORLD_W, WORLD_H, VALLEY_MARGIN } from './constants.js';
import { clamp, closestPointOnSegment, lineBlockedByWalls, normalizeAngle, pointToSegmentDistSq, raycastWallHit } from './math.js';
import { getMechTier } from './roster.js';

export const GROUND_SCALE = 0.86;
export const RISE_SCALE = Math.sqrt(1 - GROUND_SCALE * GROUND_SCALE);
export { VALLEY_MARGIN };

// Projected height to the health strip, shared with the live camera.
export function objectiveRise(target) {
  if (target.kind === 'base') return 199;
  if (target.kind === 'turret') return target.role === 'outer' ? 145 : 203;
  return target.isBoss ? 95 : 70;
}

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

// Leave the centre free. Each seat is a full footprint inside the
// fountain and faces the same exit after a half turn.
export function getFountainSpawnPoint(team, slotIndex = 0, occupants = []) {
  const side = team === 1 ? 1 : 0;
  const fountain = ARENA_FOUNTAINS[side];
  const dir = side ? -Math.SQRT1_2 : Math.SQRT1_2;
  const radius = fountain.r - HEAD_R - .1;
  const gap = BEAST_SPACING + .5;
  const point = { x: fountain.x, y: fountain.y, angle: Math.atan2(-dir, dir) };
  function vacant(advance, lane) {
    point.x = fountain.x + dir * (advance + lane);
    point.y = fountain.y + dir * (lane - advance);
    return !occupants.some(u => !u.dead && Math.hypot(u.x - point.x, u.y - point.y) < BEAST_SPACING);
  }
  for (let i = 0; i < 6; i++) {
    const slot = (i + slotIndex) % 6;
    const row = 1 - Math.floor(slot / 2);
    const across = row ? radius / 2 : radius;
    if (vacant(row * Math.sqrt(3) * radius / 2, slot % 2 ? across : -across)) return point;
  }
  // Returning players can stand between two seats. Use the empty aisle
  // or an open part of the fountain without moving the defenders.
  if (vacant(0, 0) || vacant(gap, 0) || vacant(-gap, 0)) return point;
  for (let i = 0; i < 36; i++) {
    const angle = i * Math.PI / 18;
    if (vacant((fountain.r - HEAD_R) * Math.cos(angle), (fountain.r - HEAD_R) * Math.sin(angle))) break;
  }
  return point;
}

// Test any active water source, not just the spell that started a wave.
// Check even a grazing contact with a dry patch analytically. Natural and
// overlapping wet surfaces are sampled closer than the width of a paw.
export function hasWaterPath(world, start, end) {
  const { x, y } = start;
  if (!isOnWater(world, start) || !isOnWater(world, end) ||
      lineBlockedByWalls(x, y, end.x, end.y, world.obstacles || ARENA_OBSTACLES)) return false;
  for (const zone of world.zones || []) {
    if (!sealsWater(zone) || zone.delay > 0 || !(zone.life > 0)) continue;
    if (pointToSegmentDistSq(zone.x, zone.y, x, y, end.x, end.y) <= zone.radius ** 2) return false;
  }
  if (world.weather && cutsFord(world, start, end, isOnWater)) return false;
  const dx = end.x - x, dy = end.y - y, steps = Math.ceil(Math.hypot(dx, dy) / 6);
  const sample = {};
  for (let i = 1; i < steps; i++) {
    sample.x = x + dx * i / steps;
    sample.y = y + dy * i / steps;
    if (!isOnWater(world, sample)) return false;
  }
  return true;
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
  let lastX = 0, lastY = 0;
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
      // A contact can move the next query into another cell. Reject
      // by the current bounds, then project only a possible collision.
      const pad = Math.abs(minD) + 1e-8;
      if (mech.x < Math.min(x1, x2) - pad || mech.x > Math.max(x1, x2) + pad ||
          mech.y < Math.min(y1, y2) - pad || mech.y > Math.max(y1, y2) + pad) continue;
      const pt = closestPointOnSegment(mech.x, mech.y, x1, y1, x2, y2);
      const d2 = pt.distSq;
      if (d2 + 1e-8 < minD * minD) {
        const dx = mech.x - pt.x;
        const dy = mech.y - pt.y;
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
        // If the next push would undo a contact, slide along its tangent.
        // Two opposing faces near a joint would otherwise push back and
        // forth. Avoid amplifying a near-parallel, degenerate contact.
        const dot = nx * lastX + ny * lastY;
        if (dot < 0 && dot > -.95) {
          const stride = (minD - dist) / (1 - dot * dot);
          mech.x = clamp(mech.x + (nx - dot * lastX) * stride, minB, maxX);
          mech.y = clamp(mech.y + (ny - dot * lastY) * stride, minB, maxY);
        } else {
          mech.x = clamp(pt.x + nx * minD, minB, maxX);
          mech.y = clamp(pt.y + ny * minD, minB, maxY);
        }
        lastX = nx;
        lastY = ny;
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
export function traceDisplacement(world, start, angle, range, wallPass = false, contact = null) {
  const obstacles = world?.obstacles || ARENA_OBSTACLES;
  const structures = world?.structures || [];
  const radius = contact?.radius ?? HEAD_R;
  const margin = radius + 6;
  let distance = range;
  if (!wallPass) {
    const hit = raycastWallHit(start.x, start.y, angle, range, obstacles, radius - 0.01, structures);
    distance = hit.hit && contact?.field ? Math.max(0, hit.dist - .02) : hit.dist;
    if (contact && hit.hit && (obstacles.includes(hit.obstacle) || hit.obstacle.kind === 'turret')) contact.wall = hit.obstacle;
  }
  const end = {
    x: clamp(start.x + Math.cos(angle) * distance, margin, WORLD_W - margin),
    y: clamp(start.y + Math.sin(angle) * distance, margin, WORLD_H - margin),
  };
  if (!contact?.field) {
    resolveObstacleCollision(end, obstacles);
    resolveStructureCollision(end, structures);
  }
  return end;
}

// Invulnerability, tall wings and airborne *attacks* do not vacate a
// footprint. Only a phased body or an explicitly airborne dash can pass.
export function holdsGround(m) {
  return !m.dead && !(m.ghostTimer > 0) && !(m.dashTimer > 0 && m.overfly);
}

export function bodySpacing(other) {
  return Number.isFinite(other?.r) ? HEAD_R + other.r : BEAST_SPACING;
}

// Silhouettes can overlap across a low ridge. Feet on opposite
// banks cannot hold each other back or transmit pressure through it.
export function canTouch(world, x, y, other) {
  return !lineBlockedByWalls(x, y, other.x, other.y, world?.obstacles);
}

// First contact along the entire motion, including a long step across a
// narrow gap. A unit touching a blocker can still turn away or skim past.
// The host always checks hidden bodies. A preview must not disclose them.
export function stopAtBody(world, unit, x, y, end, viewer = null, departing = null, wave = false) {
  const dx = end.x - x, dy = end.y - y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-10 || !world) return null;
  const field = unit.alive != null;
  let fraction = 1, blocker = null;
  // Ordinary walking keeps its previous spacing. Only a strong impulse
  // can catch a soldier. Do not allocate a combined list per step.
  for (let k = 0; k < (wave ? 3 : 2); k++) {
    const bodies = k === 0 ? world.mechs : k === 1 ? world.neutrals : world.minions;
    for (let i = 0; i < bodies?.length; i++) {
      const other = bodies[i];
      if (!other || unit === other || departing === other || (k ? !other.alive : !holdsGround(other))) continue;
      const spacing = field ? (unit.r || HEAD_R) + (k ? other.r || HEAD_R : HEAD_R)
        : k ? bodySpacing(other) : BEAST_SPACING;
      const u = other.x - x, v = other.y - y;
      if (Math.abs(u) >= spacing + Math.abs(dx) || Math.abs(v) >= spacing + Math.abs(dy)) continue;
      const along = u * dx + v * dy;
      if (along <= 0) continue;
      const cross = u * dy - v * dx;
      const disc = spacing * spacing * len2 - cross * cross;
      if (disc <= 0) continue;
      const f = Math.max(0, (along - Math.sqrt(disc)) / len2);
      if (f >= fraction - 1e-8) continue;
      if (!canTouch(world, x + f * dx, y + f * dy, other)) continue;
      if (viewer != null && (other.obscured || other.masked)) continue;
      if (viewer != null && (k ? (other.team !== viewer && world.hasSight?.(viewer, other) === false)
        : hiddenFrom(world, other, viewer))) continue;
      fraction = f;
      blocker = other;
    }
  }
  if (blocker) {
    end.x = x + dx * fraction;
    end.y = y + dy * fraction;
  }
  return blocker;
}

export function dashEnd(world, unit, angle, range, skill, preview = false) {
  const end = traceDisplacement(world, unit, angle, range, skill.wallPass);
  if (!skill.overfly && !skill.ghostDur && holdsGround(unit)) {
    stopAtBody(world, unit, unit.x, unit.y, end, preview ? unit.team : null);
  }
  return end;
}

export { projectileHeight } from './flight.js';

// Taps have no distance. A drag has a world-space length, even when
// crossing a river changes the maximum between preview and release.
export function usesAimDistance(spec) {
  return spec?.shape === 'dash' || spec?.art?.aim === 'spot';
}

export function chosenReach(range, distance) {
  return Number.isFinite(distance) ? clamp(distance, Math.min(range, 8), range) : range;
}

// 文鳐鱼「以夜飞」. A temporary bank or drought can still
// deny the long takeoff. Neither night nor drizzle turns a path wet.
export function glideSource(world, caster) {
  if (isOnWater(world, caster)) return 'water';
  return isNight(world?.weather) && !waterSealed(world, caster) ? 'night' : null;
}

export function dashRange(world, caster, skill) {
  return skill.waterDashDist && glideSource(world, caster) ? skill.waterDashDist : skill.dashDist;
}

export function hasLandingImpact(skill) {
  return skill?.impact || skill?.kind === 'dash_nova' || (skill?.kind === 'team_haste' && skill.pulseRadius > 0);
}

const STRONG_PUSH = 58;
const MAX_TRANSFERS = 2;

function massFactor(body) {
  if (body.alive == null) return 1;
  return body.isBoss ? .35 : body.kind === 'minion' ? .82 : .78;
}

function anchored(world, body, viewer) {
  if (body.shieldTimer > 0 && SKILL_TYPES[body.ownSkill]?.anchorsShield) return true;
  for (let i = 0; i < world?.zones?.length; i++) {
    const z = world.zones[i];
    if (z.kind === 'ward' && z.team === body.team && zoneContains(z, body) &&
        (viewer == null || visibleZone(world, viewer, z))) return true;
  }
  return false;
}

function impulsePath(world, unit, angle, reach, push, viewer, departing, depth) {
  const field = unit.alive != null;
  const force = push ? reach : 0;
  const sizing = { field, radius: field ? unit.r || HEAD_R : HEAD_R };
  const end = traceDisplacement(world, unit, angle, reach, false, sizing);
  if (unit.isBoss && Number.isFinite(unit.homeX) && Number.isFinite(unit.homeY)) {
    const dx = end.x - unit.homeX, dy = end.y - unit.homeY;
    const d = Math.hypot(dx, dy);
    if (d > BOSS_ROAM_RADIUS) {
      end.x = unit.homeX + dx * BOSS_ROAM_RADIUS / d;
      end.y = unit.homeY + dy * BOSS_ROAM_RADIUS / d;
      sizing.wall = null;
    }
  }
  const strong = force >= STRONG_PUSH || depth > 0;
  const freeX = end.x, freeY = end.y;
  const blocker = holdsGround(unit) && stopAtBody(world, unit, unit.x, unit.y, end, viewer, departing, strong);
  if (blocker) {
    end.freeX = freeX;
    end.freeY = freeY;
    end.backstop = sizing.wall;
  }
  end.blocker = blocker || null;
  end.wall = !blocker && strong ? sizing.wall ?? null : null;
  end.strong = strong;
  end.force = force;
  end.openPasses = world?.openPasses;
  end.depth = depth;
  end.angle = angle;
  end.startX = unit.x;
  end.startY = unit.y;
  if (viewer != null && strong && trampleSite(world, end, end, viewer)) end.tramples = true;
  if (viewer != null && end.wall && world?.hasSight?.(viewer, end) !== false) {
    end.breach = impactSeam(world, end, end, sizing.radius, viewer);
  }
  return end;
}

// The wet side matters. A hard, square impact can use water pooled
// against the seam. A grazing hit or an exhausted impulse cannot.
export function impactSeam(world, path, foot, radius, viewer = null) {
  if (!path.strong || path.wall?.kind !== 'wall') return null;
  const pass = seamAt(world, foot, false, radius);
  if (!pass || pass.wall !== path.wall) return null;
  const square = Math.abs(Math.sin(path.angle) * pass.dx - Math.cos(path.angle) * pass.dy);
  const left = path.force - Math.hypot(foot.x - path.startX, foot.y - path.startY);
  return square >= .7 && left * square >= STRONG_PUSH / 2 &&
    isOnWater(world, foot, null, viewer) ? pass : null;
}

// Only the unspent normal component travels on. Never multiply by wet
// footing again, accelerate a grazing contact or bounce off an anchor.
export function nextImpulse(world, motion, contact, viewer = null) {
  const other = motion.blocker;
  if (!motion.strong || motion.depth >= MAX_TRANSFERS || !other || !holdsGround(other) ||
      other.alive === false || anchored(world, other, viewer) || other.spawnProtectTimer > 0) return null;
  const dx = other.x - contact.x, dy = other.y - contact.y;
  if (!canTouch(world, contact.x, contact.y, other)) return null;
  const normal = Math.atan2(dy, dx);
  const spent = Math.hypot(contact.x - motion.startX, contact.y - motion.startY);
  const carry = (motion.force - spent) * Math.max(0, Math.cos(normal - motion.angle)) * .66;
  if (carry < 23 || spent >= motion.force) return null;
  return impulsePath(world, other, normal, carry * massFactor(other), true, viewer, null, motion.depth + 1);
}

// Static raycasts stop at rock or a gate. A predicted body can sidestep,
// so on the first physical step restore travel to the solid behind it.
// Reclip only for a changed pass or gate; never replenish spent force.
export function refreshImpulse(world, unit) {
  const path = unit.impulse;
  if (!path?.strong) return;
  let next = path;
  if (path.openPasses !== world.openPasses || path.wall?.destroyed || path.backstop?.destroyed) {
    const left = Math.max(0, path.force - Math.hypot(unit.x - path.startX, unit.y - path.startY));
    next = impulsePath(world, unit, path.angle, left, true, null, null, path.depth);
    next.startX = path.startX;
    next.startY = path.startY;
    next.force = path.force;
    next.strong = true;
    next.covered = path.covered;
    next.soil = path.soil;
    next.onFirmGround = path.onFirmGround;
    next.witnesses = path.witnesses;
    unit.impulse = next;
  } else if (path.freeX == null) return;
  if (next.freeX != null) {
    next.x = next.freeX;
    next.y = next.freeY;
    next.wall = next.backstop ?? null;
    next.freeX = null;
    next.blocker = null;
  }
  if (unit.alive != null) {
    unit.pushX = next.x - unit.x;
    unit.pushY = next.y - unit.y;
  } else {
    unit.pulsePushX = next.x - unit.x;
    unit.pulsePushY = next.y - unit.y;
  }
}

// Preview and combat must agree even when a push starts in rain, grazes a
// wall or ends against an intact tower. No side effects during aiming.
export function predictKnockback(world, mech, source, strength, radius, viewer = null, departing = null) {
  if (anchored(world, mech, viewer)) return null;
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
  if (dist2 > radius * radius + 1e-8) return null;
  // A leap can end exactly on the victim. Keep its momentum instead
  // of choosing a side from subpixel noise. A centred pull has no travel.
  let angle = Math.atan2(nearest.y - source.y, nearest.x - source.x);
  if (dist2 < 1e-8) {
    if (strength < 0) return null;
    if (departing) angle = Math.atan2(source.y - departing.y, source.x - departing.x);
    else if (Number.isFinite(source.angle)) angle = source.angle;
    else if (mech.alive == null) return null;
    departing ??= source;
  }
  const wet = isOnWater(world, mech, null, viewer);
  const soil = wet ? 0 : soilSlip(world, mech, viewer);
  let onFirmGround = Math.abs(strength) * massFactor(mech);
  let reach = onFirmGround * (wet ? 1.6 : 1 + soil * .24);
  // An echo can draw a body to its centre, never through it or a wall.
  if (strength < 0) {
    angle = Math.atan2(-hdy, -hdx);
    let gap = 0;
    if (mech.alive != null) {
      const r = mech.r || HEAD_R;
      const origin = source.r || (source.body ? HEAD_R : 0);
      gap = mech.kind !== 'minion' && origin ? r + origin + 2 : r * .5;
    }
    const limit = Math.max(0, Math.hypot(hdx, hdy) - gap);
    reach = Math.min(reach, limit);
    onFirmGround = Math.min(onFirmGround, limit);
  }
  if (reach <= .5) return null;
  const end = impulsePath(world, mech, angle, reach, strength > 0, viewer, departing, 0);
  end.wet = wet;
  end.soil = soil;
  if (soil) end.onFirmGround = onFirmGround;
  if (viewer != null && end.blocker) end.transfer = nextImpulse(world, end, end, viewer);
  return end;
}

export function pulseStrength(mech) {
  return Math.round(SKILL_CONFIG.pulseStrength * (1 + (getMechTier(mech).scale - 1) * .6));
}
