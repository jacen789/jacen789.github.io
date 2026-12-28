import { ARENA_FOUNTAINS, SKILL_CONFIG } from '../core/constants.js';
import { settleFooting } from '../core/footing.js';
import { getFountainSpawnPoint } from '../core/valley.js';
import { resetPositionTrail } from './unit-motion.js';

export function inHomeSpring(unit) {
  const f = ARENA_FOUNTAINS[unit.team];
  return Boolean(f && (unit.x - f.x) ** 2 + (unit.y - f.y) ** 2 <= f.r ** 2);
}

function displaced(unit) {
  return unit.voltStunTimer > 0 || unit.dashTimer > 0 || unit.pulsePushTime > 0 ||
    unit.abilityWindup > 0 || unit.ghostTimer > 0 || unit.shellGuardTimer > 0;
}

export function canStartRecall(unit) {
  return !unit.dead && !displaced(unit) && !inHomeSpring(unit);
}

// Explicit start/cancel, never a remote toggle. A stale cancel cannot
// restart a channel which was already interrupted by a hit.
export function setRecall(world, unit, start) {
  if (world.state !== 'playing' || world.practice || !unit || unit.dead ||
      !world.mechs.includes(unit) || typeof start !== 'boolean' || (unit.recallTimer > 0) === start) return false;
  if (start) {
    if (!canStartRecall(unit)) return false;
    unit.following = unit.autoFollow = false;
    unit.recallX = unit.x;
    unit.recallY = unit.y;
  }
  unit.recallTimer = start ? SKILL_CONFIG.recallSeconds : 0;
  if (unit.id === world.localMechId) world.awaitingPilot = false;
  world.uiDirty = true;
  return true;
}

// Resolve after movement, contacts, defenders and monsters. Even the
// last step can be interrupted. The spring heals on subsequent steps.
export function stepRecall(world, unit, dt) {
  if (!(unit.recallTimer > 0)) return;
  if (unit.dead || displaced(unit) || Math.hypot(unit.x - unit.recallX, unit.y - unit.recallY) > .5) {
    unit.recallTimer = 0;
    return;
  }
  unit.recallTimer -= dt;
  if (unit.recallTimer > 1e-8) return;
  unit.recallTimer = 0;
  // Return to the back pair so the first stride out still receives healing.
  const { x, y, angle } = getFountainSpawnPoint(unit.team, 4, [...world.mechs, ...world.pendingSpawns]);
  world.spawnBurst(unit.x, unit.y, '#9fe9eb', 5, .85, { shape: 'shard' });
  Object.assign(unit, { x, y, angle, targetAngle: angle, dirX: Math.cos(angle), dirY: Math.sin(angle),
    lastSpeed: 0, strideAngle: null, moveThrottle: 0 });
  if (unit.input) unit.input.angle = angle;
  settleFooting(world, unit);
  resetPositionTrail(unit);
  world.spawnBurst(unit.x, unit.y, '#baf6ee', 6, .85, { shape: 'shard' });
  if (unit.id === world.localMechId) {
    world.snapCameraToLocal();
    world.pushSound('warp');
  }
}
