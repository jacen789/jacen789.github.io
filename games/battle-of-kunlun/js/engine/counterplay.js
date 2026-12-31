import { AI_READY_HP_RATIO, ARENA_OBSTACLES, BEAST_SPACING, currentBasicAttack } from '../core/constants.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { hasSiegeWave } from '../core/siege.js';
import { heroFiringRange } from './team-play.js';

function closingSpeed(guard, foe) {
  if (!(guard.lastSpeed > 60 && Number.isFinite(guard.strideAngle))) return 0;
  const bearing = Math.atan2(foe.y - guard.y, foe.x - guard.x);
  return Math.cos(bearing - guard.strideAngle) * guard.lastSpeed;
}

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Aiming at us or simply getting closer because WE moved is not pursuit.
// Discard the trace on a change of target, missed sighting or forced move.
function following(state, now, self, foe) {
  let track = state.pursuit;
  if (!track || track.id !== foe.id || now - track.t > .12 || now < track.t) {
    track = state.pursuit = { id: foe.id, x: foe.x, y: foe.y, t: now, since: now };
  }
  if (now === track.t) return now - track.since >= .14;
  const advance = gap(self, track) - foe.dist;
  const dt = now - track.t;
  track.x = foe.x;
  track.y = foe.y;
  track.t = now;
  // Exclude a leap, charge or blink through the sampling interval.
  if (advance < dt * 65 || advance > dt * 470) track.since = now;
  return now - track.since >= .14;
}

function clearStep(world, self, x, y) {
  if (lineBlockedByWalls(self.x, self.y, x, y, world.obstacles || ARENA_OBSTACLES, BEAST_SPACING / 2)) return false;
  for (const tower of world.structures || []) {
    if (tower.destroyed) continue;
    const r = tower.team !== self.team ? tower.attackRange + 24 : (tower.r || 36) + BEAST_SPACING / 2;
    if (pointToSegmentDistSq(tower.x, tower.y, self.x, self.y, x, y) < r * r) return false;
  }
  return true;
}

// Both bodies need a lane. Test the relative motion over the first
// step so an ally already running across our path can pass in front.
function crossingGuard(self, guard, dx, dy) {
  if (!(guard.lastSpeed > 60 && Number.isFinite(guard.strideAngle))) return false;
  const vx = Math.cos(guard.strideAngle) * guard.lastSpeed;
  const vy = Math.sin(guard.strideAngle) * guard.lastSpeed;
  return pointToSegmentDistSq(guard.x, guard.y, self.x, self.y,
    self.x + dx * 74 - vx * .38, self.y + dy * 74 - vy * .38) < BEAST_SPACING ** 2;
}

// Pull the line of pursuit towards the defender's reach, not through
// their body. Reject a route if the defender would still have no shot.
function approach(world, self, foe, guard, reach, wait, best) {
  const outside = gap(guard, foe) - reach;
  if (outside < 24 || outside > 146 || wait > .28 + outside / 240) return best;
  const d = gap(guard, self);
  if (d < BEAST_SPACING || d > 440) return best;
  if (guard.kind !== 'turret' && Math.cos(guard.angle - Math.atan2(foe.y - guard.y, foe.x - guard.x)) < 0) return best;
  if (reach < 250 && d > reach) return best;
  // A defender headed away will have moved on. One already about
  // to catch the pursuer needs no invitation.
  const closing = closingSpeed(guard, foe);
  if (closing < -42 || closing * .4 > outside) return best;
  const bx = (self.x - foe.x) / foe.dist, by = (self.y - foe.y) / foe.dist;
  const gx = (guard.x - self.x) / d, gy = (guard.y - self.y) / d;
  const turn = bx * gx + by * gy;
  if (turn < -.34) return best;
  const angle = Math.atan2(by + gy * .27, bx + gx * .27);
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const lead = outside + 64;
  const px = foe.x + dx * lead, py = foe.y + dy * lead;
  const margin = reach - Math.hypot(px - guard.x, py - guard.y);
  if (margin < 12 || lineBlockedByWalls(guard.x, guard.y, px, py, world.obstacles || ARENA_OBSTACLES) ||
      lineBlockedByWalls(foe.x, foe.y, px, py, world.obstacles || ARENA_OBSTACLES, BEAST_SPACING / 2)) return best;
  const stride = Math.min(lead, 108);
  const x = self.x + dx * stride, y = self.y + dy * stride;
  if (pointToSegmentDistSq(guard.x, guard.y, self.x, self.y, x, y) < BEAST_SPACING ** 2 ||
      crossingGuard(self, guard, dx, dy) || !clearStep(world, self, x, y)) return best;
  const score = margin + turn * 22 - outside - wait * 70;
  return best && best.score >= score ? best : { angle, score, id: guard.id, turret: guard.kind === 'turret' };
}

function ready(ally) {
  return !ally.dead && ally.hp >= ally.maxHp * AI_READY_HP_RATIO && !ally.returningToSpring &&
    !(ally.recallTimer > 0 || ally.voltStunTimer > 0 || ally.pulsePushTime > 0 || ally.dashTimer > 0);
}

function available(world, tower) {
  return !tower.destroyed && tower.lockedTargetId == null && !hasSiegeWave(world, tower);
}

function findCover(world, self, foe, threats) {
  let best;
  for (const ally of threats.allies || []) {
    if (ally.dist > 440 || ally.hpPct < AI_READY_HP_RATIO || ally.frosted) continue;
    const partner = world.mechs?.find(m => m.id === ally.id && m.team === self.team);
    if (!partner || !ready(partner)) continue;
    const reach = heroFiringRange(partner, currentBasicAttack(partner));
    best = approach(world, self, foe, partner, reach, partner.attackCd || 0, best);
  }
  for (const tower of world.structures || []) {
    if (tower.team !== self.team || tower.kind !== 'turret' || gap(tower, self) > 440 ||
        !available(world, tower)) continue;
    best = approach(world, self, foe, tower, tower.attackRange, tower.atkCd || 0, best);
  }
  return best;
}

// Stop as soon as the second firing angle opens. The partner and the
// pursuer both retain their own targets and their own decision clocks.
function stillUseful(world, self, foe, route) {
  if (world.simTime > route.until || gap(self, route) > 172) return false;
  const guard = (route.turret ? world.structures : world.mechs)?.find(m => m.id === route.id && m.team === self.team);
  if (!guard || !(route.turret ? available(world, guard) : ready(guard))) return false;
  const reach = route.turret ? guard.attackRange : heroFiringRange(guard, currentBasicAttack(guard));
  if (closingSpeed(guard, foe) < -42) return false;
  const remaining = gap(foe, guard) - reach;
  if (remaining <= 0 || remaining > 200) return false;
  const dx = Math.cos(route.angle), dy = Math.sin(route.angle);
  const x = foe.x + dx * (remaining + 64), y = foe.y + dy * (remaining + 64);
  return Math.hypot(guard.x - x, guard.y - y) <= reach && !crossingGuard(self, guard, dx, dy) &&
    !lineBlockedByWalls(guard.x, guard.y, x, y, world.obstacles || ARENA_OBSTACLES) &&
    !lineBlockedByWalls(foe.x, foe.y, x, y, world.obstacles || ARENA_OBSTACLES, BEAST_SPACING / 2) &&
    clearStep(world, self, self.x + dx * 64, self.y + dy * 64);
}

// No retreat left in the kit. Spend some of the remaining range
// on a head start, then give up the ground only while still chased.
function keepDistance(self, foe, plan) {
  if (self.role !== 'marksman' || !(self.skillCooldowns?.[1] > .5)) return;
  plan.desiredAngle = Math.atan2(self.y - foe.y, self.x - foe.x);
  plan.openGap = true;
  plan.reason = '保持射程';
  plan.kiting = true;
}

export function drawPursuit(world, self, threats, plan, state) {
  const foe = plan.nearestOpp;
  const now = world.simTime;
  const danger = !Number.isFinite(now) || now < state.coverRestUntil || plan.target?.kind !== 'intercept' ||
    !foe || !(foe.dist > 0 && foe.dist < 335) || plan.target.foe !== foe || foe.frosted || foe.intangible ||
    foe.hpPct < .32 || self.hp < self.maxHp * .38 || self.dashTimer > 0 || self.returningToSpring ||
    self.voltStunTimer > 0 || self.pulsePushTime > 0 || !(self.role === 'marksman' || self.role === 'mage') ||
    threats.enemies.some(other => other !== foe && !other.intangible && other.dist < 315) ||
    lineBlockedByWalls(self.x, self.y, foe.x, foe.y, world.obstacles || ARENA_OBSTACLES);
  if (danger && state.pursuit) state.pursuit = null;
  const chasing = !danger && following(state, now, self, foe);
  if (state.coverRoute && (!chasing || !stillUseful(world, self, foe, state.coverRoute))) {
    state.coverRoute = null;
    state.coverRestUntil = now + 1.6;
    return;
  }
  if (!chasing) return;
  if (!state.coverRoute) {
    if (plan.kiting || !(foe.role === 'warrior' || foe.role === 'assassin')) return;
    if (!(self.attackCd > .12) || now < state.nextCoverCheck) return keepDistance(self, foe, plan);
    state.nextCoverCheck = now + .13;
    const route = findCover(world, self, foe, threats);
    if (!route) return keepDistance(self, foe, plan);
    state.coverRoute = { ...route, x: self.x, y: self.y, started: now, until: now + .87 };
  }
  const route = state.coverRoute;
  plan.desiredAngle = route.angle;
  plan.kiting = true;
  // Wait for an actual step. The pilot may still be pivoting, or a
  // dodge can overrule this route before the viewer sees any movement.
  const advance = (self.x - route.x) * Math.cos(route.angle) + (self.y - route.y) * Math.sin(route.angle);
  if (now - route.started >= .12 && advance > 14) {
    plan.coverReason = route.turret ? '引向守门兽' : '引向同伴';
  }
}
