import { aboveWater, cutsFord } from './stone-ford.js';
import { inRunoff, isNight } from './river-weather.js';
import { hiddenFrom } from './team-sight.js';
// Orthographic camera. The terrain and the rigged actors use
// the same angle. Only the x/y footprint participates in collisions.
import { ARENA_BASES, ARENA_FOUNTAINS, ARENA_OBSTACLES, BEAST_SPACING, HEAD_R, SKILL_CONFIG, STONE_SOURCE, STONE_SPEED, STONE_SKIP_SPEED, TEAM_RED, WORLD_W, WORLD_H, VALLEY_MARGIN, isInRiver } from './constants.js';
import { clamp, closestPointOnSegment, lineBlockedByWalls, normalizeAngle, pointToSegmentDistSq, raycastWallHit } from './math.js';
import { getMechTier } from './roster.js';

export const GROUND_SCALE = 0.86;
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
  const offset = ARENA_BASES[side].r + HEAD_R + .5;
  const gap = BEAST_SPACING + .5;
  const point = { x: fountain.x, y: fountain.y, angle: Math.atan2(-dir, dir) };
  function vacant(advance, lane) {
    point.x = fountain.x + dir * (advance + lane);
    point.y = fountain.y + dir * (lane - advance);
    return !occupants.some(u => !u.dead && Math.hypot(u.x - point.x, u.y - point.y) < BEAST_SPACING);
  }
  for (let i = 0; i < 6; i++) {
    const slot = (i + slotIndex) % 6;
    if (vacant((Math.floor(slot / 2) - 1) * gap, slot % 2 ? offset : -offset)) return point;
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

export function getFrostRadius(mech) {
  return Math.round(SKILL_CONFIG.frostRadius * getMechTier(mech).scale);
}

// Rain belongs to the terrain. It also helps an opponent counter the dragon.
export function zoneContains(zone, point) {
  return zone.delay <= 0 && zone.life > 0 &&
    (zone.x - point.x) ** 2 + (zone.y - point.y) ** 2 <= zone.radius * zone.radius + 1e-8;
}

export function naturalWater(sky, x, y, zones) {
  return isInRiver(x, y) ? !aboveWater(sky, x, y, zones) : Boolean(sky && inRunoff(sky, x, y));
}

function sealsWater(zone) {
  return zone.kind === 'bank' || zone.kind === 'dry';
}

// Temporary banks and drought take precedence over every source. A
// natural ledge can still be flooded by either team.
export function isOnWater(world, target) {
  let flooded = false;
  for (const zone of world?.zones || []) {
    if (!zoneContains(zone, target)) continue;
    if (sealsWater(zone)) return false;
    if (zone.kind === 'flood' || zone.kind === 'marsh') flooded = true;
  }
  if (flooded) return true;
  if (naturalWater(world?.weather, target.x, target.y, world?.zones)) return true;
  for (const stream of world?.streams || []) {
    if (stream.life > 0 && pointToSegmentDistSq(target.x, target.y,
      stream.x1, stream.y1, stream.x2, stream.y2) <= stream.radius ** 2) return true;
  }
  for (const caster of world?.mechs || []) {
    if (caster.dead || !(caster.frostTimer > 0)) continue;
    const radius = getFrostRadius(caster);
    const dx = target.x - caster.x;
    const dy = target.y - caster.y;
    if (dx * dx + dy * dy <= radius * radius) return true;
  }
  return false;
}

// A footprint can rekindle as the water recedes. A fireball that
// actually touched this ember supplies the heat even on flooded ground.
// A guest knows the surface at the original, unrounded point.
export function submergedEmber(world, spot) {
  return spot.submerged ?? (!spot.lit && isOnWater(world, spot));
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
      const pt = closestPointOnSegment(mech.x, mech.y, x1, y1, x2, y2);
      const dx = mech.x - pt.x;
      const dy = mech.y - pt.y;
      const d2 = dx * dx + dy * dy;
      if (d2 + 1e-8 < minD * minD) {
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
  const margin = HEAD_R + 6;
  let distance = range;
  if (!wallPass) {
    const solid = structures.filter(s => s && !s.destroyed);
    const hit = raycastWallHit(start.x, start.y, angle, range, [...obstacles, ...solid], HEAD_R - 0.01);
    distance = hit.dist;
    if (contact && hit.hit && obstacles.includes(hit.obstacle)) contact.wall = hit.obstacle;
  }
  const end = {
    x: clamp(start.x + Math.cos(angle) * distance, margin, WORLD_W - margin),
    y: clamp(start.y + Math.sin(angle) * distance, margin, WORLD_H - margin),
  };
  resolveObstacleCollision(end, obstacles);
  resolveStructureCollision(end, structures);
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

// First contact along the entire motion, including a long step across a
// narrow gap. A unit touching a blocker can still turn away or skim past.
// The host always checks hidden bodies. A preview must not disclose them.
export function stopAtBody(world, unit, x, y, end, viewer = null, departing = null) {
  const dx = end.x - x, dy = end.y - y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-10 || !world) return null;
  let fraction = 1, blocker = null;
  const check = (other, spacing, canStealth) => {
    const u = other.x - x, v = other.y - y;
    if (Math.abs(u) >= spacing + Math.abs(dx) || Math.abs(v) >= spacing + Math.abs(dy)) return;
    const along = u * dx + v * dy;
    if (along <= 0) return;
    const cross = u * dy - v * dx;
    const disc = spacing * spacing * len2 - cross * cross;
    if (disc <= 0) return;
    // Already touching two bodies is a tie. A tiny negative fraction
    // must not replace the first contact on just one side of the map.
    const f = Math.max(0, (along - Math.sqrt(disc)) / len2);
    if (f >= fraction - 1e-8) return;
    if (viewer != null && (canStealth ? hiddenFrom(world, other, viewer) : world.hasSight?.(viewer, other) === false)) return;
    fraction = f;
    blocker = other;
  };
  for (const other of world.mechs || []) {
    if (unit === other || departing === other || !holdsGround(other)) continue;
    check(other, BEAST_SPACING, true);
  }
  for (const camp of world.neutrals || []) {
    if (!camp || !camp.alive || unit === camp || departing === camp) continue;
    check(camp, bodySpacing(camp), false);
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

// Projectiles remain on their real ground ray. The sprite and its
// cast shadow use this altitude, including on a remote player's screen.
export function projectileHeight(shot) {
  if (Number.isFinite(shot.height)) return shot.height;
  const t = clamp((shot.dist || 0) / Math.max(1, shot.maxRange || 500), 0, 1);
  if (shot.ownerIdx === STONE_SOURCE) {
    // Throw from the raised hand. A short skip starts and ends on
    // the surface and has a lower apex under the same gravity.
    const release = shot.skipped ? 7 : 39;
    const seconds = (shot.maxRange || 0) / (shot.speed || (shot.skipped ? STONE_SKIP_SPEED : STONE_SPEED));
    return release * (1 - t) + 7 * t + 960 * seconds * seconds * t * (1 - t);
  }
  const rise = shot.style === 'fireball' ? 98 : shot.wallPierce ? 46 : shot.style === 'claw' ? 5 : 16;
  return 24 + rise * 4 * t * (1 - t);
}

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
  if (!isNight(world?.weather)) return null;
  for (const z of world.zones || []) {
    if (sealsWater(z) && zoneContains(z, caster)) return null;
  }
  return 'night';
}

export function dashRange(world, caster, skill) {
  return skill.waterDashDist && glideSource(world, caster) ? skill.waterDashDist : skill.dashDist;
}

export function hasLandingImpact(skill) {
  return skill?.impact || skill?.kind === 'dash_nova' || (skill?.kind === 'team_haste' && skill.pulseRadius > 0);
}

// Preview and combat must agree even when a push starts in rain, grazes a
// wall or ends against an intact tower. No side effects during aiming.
export function predictKnockback(world, mech, source, strength, radius, viewer = null, departing = null) {
  if (mech.ownSkill === 'shield' && mech.shieldTimer > 0) return null;
  if (world?.zones?.some(z => z.kind === 'ward' && z.team === mech.team && zoneContains(z, mech))) return null;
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
    else return null;
    departing ??= source;
  }
  const wet = isOnWater(world, mech);
  let reach = Math.abs(strength) * (wet ? 1.6 : 1);
  // An echo can draw a body to its centre, never through it or a wall.
  if (strength < 0) {
    angle = Math.atan2(-hdy, -hdx);
    reach = Math.min(reach, Math.hypot(hdx, hdy));
  }
  const contact = strength > 0 ? {} : null;
  const end = traceDisplacement(world, mech, angle, reach, false, contact);
  const bodyFirst = holdsGround(mech) && stopAtBody(world, mech, mech.x, mech.y, end, viewer, departing);
  return { ...end, angle, wet, wall: bodyFirst ? null : contact?.wall ?? null };
}

export function pulseStrength(mech) {
  return Math.round(SKILL_CONFIG.pulseStrength * (1 + (getMechTier(mech).scale - 1) * .6));
}
