import { flattenUnderfoot } from './vegetation.js';
import { strikeRidge } from './mountain-work.js';
import { recordNote } from '../core/battle-log.js';
import { publishField, leaveCue, witnessesAt } from '../core/field-events.js';
import { scatterDust } from '../core/world-reactions.js';
import { inTowerFire, towerCover } from '../core/siege.js';
import { hiddenInAir } from '../core/team-sight.js';
import { alertRadius, nestKeeper } from '../core/wild-strike.js';
import { BEAST_SPACING, HEAD_R } from '../core/constants.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { holdsGround, impactSeam, nextImpulse, predictKnockback, refreshImpulse, stopAtBody } from '../core/valley.js';

// The cast supplies an impulse. A body passing it on cannot introduce
// another cast, a second damage roll or an extra source of energy.
export function startImpulse(world, unit, path, sourceId = null) {
  const field = unit.alive != null;
  if (path.depth && (field ? unit.pushTime : unit.pulsePushTime) > 0 &&
      unit.impulse?.force >= path.force) return false;
  path.blocker = null;
  const dx = path.x - unit.x, dy = path.y - unit.y;
  if (field && dx * dx + dy * dy < .16 && !path.strong) return false;
  if (path.depth && unit.team != null) {
    for (let i = 0; i < world.structures?.length; i++) {
      const s = world.structures[i];
      if (s.destroyed || s.kind !== 'turret' || s.team === unit.team ||
          (unit.kind !== 'minion' && s.tankId !== unit.id)) continue;
      if (inTowerFire(s, unit, world.obstacles) && !hiddenInAir(world, unit, s.team) && towerCover(world, s)) {
        path.covered = s;
        break;
      }
    }
  }
  if (world && Math.abs(path.soil) > .25) path.witnesses = witnessesAt(world, unit);
  unit.impulse = path;
  if (field) {
    unit.pushX = dx;
    unit.pushY = dy;
    unit.pushTime = path.depth ? .14 : .2;
    if (unit.kind === 'minion') unit.intercept = null;
    else {
      unit.habit = null;
      unit.strike = null;
      unit.aoeWindup = 0;
      unit.chasing = false;
      unit.combatDelay = Math.max(unit.combatDelay || 0, 2.2);
    }
    return true;
  }
  unit.wallImpact = null;
  unit.recallTimer = 0;
  unit.pulsePushTime = path.depth ? .14 : .24;
  unit.pulsePushX = dx;
  unit.pulsePushY = dy;
  unit.pushSourceId = sourceId;
  unit.waterThreshold = null;
  if (path.strong) {
    unit.coilRest = unit.tailReadyTimer = 0;
    if (unit.abilityWindup > 0) {
      unit.abilityWindup = 0;
      if (unit.skillCooldowns) unit.skillCooldowns[2] = Math.max(.35, unit.skillCooldowns[2] || 0);
    }
  }
  return true;
}

export function pushBody(world, unit, source, strength, radius) {
  if (!world || !unit?.alive || !source || !strength) return false;
  const path = predictKnockback(world, unit, source, strength, radius);
  return !!path && startImpulse(world, unit, path);
}

// A fallen gate, repaired pass, escape or another body can invalidate
// the first prediction. Only a contact at the actual feet emits debris.
function meetsWall(world, unit, wall) {
  if (!wall || wall.destroyed ||
      !(world.obstacles?.includes(wall) || world.structures?.includes(wall))) return false;
  const d = Number.isFinite(wall.x1)
    ? pointToSegmentDistSq(unit.x, unit.y, wall.x1, wall.y1, wall.x2, wall.y2)
    : (unit.x - wall.x) ** 2 + (unit.y - wall.y) ** 2;
  return d <= (wall.r + (unit.r || HEAD_R) + 1) ** 2;
}

function meetsBody(world, unit, other) {
  if (!other || !holdsGround(other) || other.alive === false) return false;
  const bodies = other.alive == null ? world.mechs : other.kind === 'minion' ? world.minions : world.neutrals;
  if (!bodies?.includes(other)) return false;
  const spacing = unit.alive == null && other.alive == null
    ? BEAST_SPACING : (unit.r || HEAD_R) + (other.r || HEAD_R);
  return (unit.x - other.x) ** 2 + (unit.y - other.y) ** 2 <= (spacing + .8) ** 2;
}

export function awaken(world, camp, body) {
  const keeper = nestKeeper(world, camp);
  if (!keeper.alive || keeper.returning || keeper.aggroTargetId != null ||
      keeper.intrusionUntil > world.simTime) return;
  const d = (body.x - keeper.homeX) ** 2 + (body.y - keeper.homeY) ** 2;
  if (d > keeper.leashDist ** 2 ||
      lineBlockedByWalls(body.x, body.y, keeper.x, keeper.y, world.obstacles)) return;
  keeper.habit = null;
  keeper.settleTimer = 0;
  keeper.intrusionUntil = world.simTime + 2.4;
  publishField(world, 'awaken', keeper, 1, body);
}

function disturbNests(world, unit, other) {
  if (other?.alive && other.kind !== 'minion') awaken(world, other, unit);
  if (unit.alive != null) return;
  // The awake alert radius, never an expanded leash. The nest chooses
  // its own nearest visible intruder when it next observes its territory.
  for (let i = 0; i < world.neutrals?.length; i++) {
    const camp = world.neutrals[i];
    if (camp === other || camp.parentId || !camp.alive || camp.returning) continue;
    const r = alertRadius(camp, true);
    if ((unit.x - camp.homeX) ** 2 + (unit.y - camp.homeY) ** 2 <= r * r) awaken(world, camp, unit);
  }
}

// Compare the settled distance to the same push on firm ground. A
// body, a wall or the centre of a pull can erase the difference.
function showFooting(world, unit, path) {
  if (path.witnesses == null || !path.soil) return;
  const distance = Math.hypot(unit.x - path.startX, unit.y - path.startY);
  if (distance <= 24) return;
  const slide = path.soil > 0;
  if (slide ? distance - path.onFirmGround < 4 :
    path.onFirmGround - path.force < 4 || distance < path.force - 1 || path.wall || path.blocker) return;
  const kind = slide ? 'slide' : 'sink';
  publishField(world, kind, unit, Math.abs(path.soil), unit);
  leaveCue(world, kind, { x: path.startX, y: path.startY }, unit, path.witnesses);
  recordNote(world, unit, kind);
  return kind;
}

export function finishImpulse(world, unit) {
  const path = unit.impulse;
  unit.impulse = null;
  if (!world || !path || !holdsGround(unit) || unit.alive === false) return;
  const footing = showFooting(world, unit, path);
  if (!path.strong) return;
  // Only a real landing can flatten a stand. Crossing it on foot,
  // previewing a shove, or stopping short against a wall leaves it alone.
  flattenUnderfoot(world, unit, path, footing);
  const gate = path.covered;
  if (gate && !gate.destroyed && !inTowerFire(gate, unit, world.obstacles) && !towerCover(world, gate)) {
    publishField(world, 'unbrace', gate, path.force, unit);
    leaveCue(world, 'transfer', { x: path.startX, y: path.startY }, unit,
      path.witnesses & witnessesAt(world, gate), 'unbrace');
  }
  const other = meetsBody(world, unit, path.blocker) ? path.blocker : null;
  disturbNests(world, unit, other);
  if (other) {
    const next = nextImpulse(world, path, unit);
    if (next && startImpulse(world, other, next)) {
      publishField(world, 'transfer', other, next.force, other);
      const seen = leaveCue(world, 'transfer', unit, other);
      next.witnesses = seen;
      if (seen & (1 << other.team)) recordNote(world, other, 'transfer');
    }
  } else if (meetsWall(world, unit, path.wall)) {
    if (unit.alive == null) {
      unit.voltStunTimer = Math.max(unit.voltStunTimer || 0, .14);
      if (unit.pushSourceId != null && !path.depth && world.obstacles.includes(path.wall)) unit.wallImpact = unit.pushSourceId;
    } else if (unit.kind === 'minion') {
      unit.slowTimer = Math.max(unit.slowTimer || 0, .18);
      // A stagger is not an attack. Don't expose a hidden soldier by
      // repurposing its attack cooldown.
      unit.staggerUntil = world.simTime + .14;
    } else {
      unit.atkCd = Math.max(unit.atkCd || 0, .14);
    }
    scatterDust(world, unit, witnessesAt(world, unit));
    publishField(world, 'wall', unit, path.force, unit, path.depth ? 'ram' : 'wall');
    if (path.depth) {
      leaveCue(world, 'transfer', { x: path.startX, y: path.startY }, unit, path.witnesses, 'ram');
    }
    const seam = impactSeam(world, path, unit, unit.r || HEAD_R);
    if (seam) strikeRidge(world, seam);
  }
}

const foot = { x: 0, y: 0 };

// Troops and animals keep their own locomotion and path home. Only
// the forced step and actual first contact are shared with heroes.
export function advanceFieldImpulse(world, unit, dt, move) {
  refreshImpulse(world, unit);
  const fraction = Math.min(1, dt / unit.pushTime);
  const dx = (unit.pushX || 0) * fraction, dy = (unit.pushY || 0) * fraction;
  foot.x = unit.x + dx;
  foot.y = unit.y + dy;
  const path = unit.impulse;
  const hit = path && stopAtBody(world, unit, unit.x, unit.y, foot, null, null, path.strong);
  if (hit) {
    path.blocker = hit;
    path.wall = null;
  }
  const moved = move(world, unit, foot.x - unit.x, foot.y - unit.y);
  unit.pushTime = hit || !moved ? 0 : Math.max(0, unit.pushTime - dt);
  unit.pushX = unit.pushTime ? unit.pushX - dx : 0;
  unit.pushY = unit.pushTime ? unit.pushY - dy : 0;
  if (!unit.pushTime) finishImpulse(world, unit);
}
