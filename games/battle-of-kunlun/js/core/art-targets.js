import { isRaining } from './river-weather.js';
import { MOUNTAIN_PASSES, seamAt } from './mountain-passes.js';
import { gapAt, pierTarget, spanRiver } from './riverbed.js';
import { hiddenFrom } from './team-sight.js';
import { canTargetStructure } from './siege.js';
import { normalizeAngle, pointToSegmentDistSq } from './math.js';
import { directionPenalty, getSkillAimSpec, isMechIntangible, shotEnd } from './skill-targeting.js';
import { isOnWater, zoneContains, chosenReach, dashEnd, predictKnockback, traceDisplacement } from './valley.js';

// Delay the choice of distance until release. Given the same angle and
// world, a held preview and a host cast produce exactly the same geometry.
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const bearing = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const ratio = unit => unit.hp / Math.max(1, unit.maxHp);
const offset = (p, angle, reach) => ({ x: p.x + reach * Math.cos(angle), y: p.y + reach * Math.sin(angle) });

export function injuredAlly(world, me, range, includeSelf, angle = null) {
  let best = null, bestScore = Infinity;
  for (const ally of world.mechs) {
    if (ally.dead || ally.team !== me.team || (!includeSelf && ally === me) || distance(ally, me) > range) continue;
    const score = ratio(ally) + directionPenalty(me, ally, angle);
    if (score < bestScore || (score === bestScore && distance(ally, me) < distance(best, me))) {
      best = ally;
      bestScore = score;
    }
  }
  return best;
}

function prey(world, me, range, angle, wounded) {
  let best = null, score = Infinity;
  const choose = enemy => {
    const d = distance(me, enemy);
    if (d > range || d < 1) return;
    const turn = angle == null ? 0 : Math.abs(normalizeAngle(bearing(me, enemy) - angle));
    if (turn > .47) return;
    const cost = wounded ? ratio(enemy) : turn * 2 + d / range;
    if (cost < score) { best = enemy; score = cost; }
  };
  for (const enemy of world.mechs) {
    if (enemy.team === me.team || isMechIntangible(enemy) || hiddenFrom(world, enemy, me.team)) continue;
    choose(enemy);
  }
  if (!best && !wounded) {
    for (const mob of world.neutrals || []) if (mob.alive) choose(mob);
    for (const mob of world.minions || []) if (mob.team !== me.team && mob.alive) choose(mob);
    for (const tower of world.structures || []) {
      if (tower.team !== me.team && !tower.destroyed && canTargetStructure(world, tower, me)) choose(tower);
    }
  }
  return best;
}

function nearestStone(world, me, range, manual) {
  let chosen = null, best = Infinity;
  for (const z of world.zones || []) {
    if (z.kind !== 'bank' || z.delay > 0 || z.life <= 0) continue;
    const neutral = z.team === -1;
    if (neutral ? world.hasSight?.(me.team, z) === false : z.team !== me.team) continue;
    const d = distance(me, z);
    if (d < 64 || d > range) continue;
    if (manual != null && Math.abs(normalizeAngle(bearing(me, z) - manual)) > .42) continue;
    // Do not silently replace an intended retreat to a friendly shore
    // with a closer mound that surfaced as the player was aiming.
    const score = d + (manual == null && neutral ? range : 0);
    if (score < best) { chosen = z; best = score; }
  }
  return chosen;
}

// A solid wall can truncate the path or one of its prongs. Do not pack
// extra hits or rows into the shortened path against the wall.
// Only the face the water actually meets counts. No part of the
// incoming three-stage surge can be its own source of moisture.
export function wetSeam(world, contact, incoming = null) {
  let ground = world;
  if (incoming) {
    ground = Object.create(world);
    ground.zones = world.zones.filter(z => z.seen !== incoming);
  }
  if (isRaining(world.weather, contact)) {
    return !ground.zones?.some(z => (z.kind === 'dry' || z.kind === 'bank') && zoneContains(z, contact));
  }
  return isOnWater(ground, contact);
}

function pathCenters(world, me, sk, angle) {
  const points = [];
  let previous;
  for (let i = 0; i < 3; i++) {
    const end = shotEnd(world, me, angle, sk.range * (i + 1) / 3, 32, false);
    const crowded = previous && distance(end, previous) < sk.radius * .58;
    if (sk.id === 'flood' && end.hit) {
      const pass = seamAt(world, end, false);
      if (pass && end.obstacle === pass.wall && Math.abs(Math.cos(angle) * pass.dy - Math.sin(angle) * pass.dx) >= .8) {
        // When two waves would overlap, let the final one carry the
        // impact without applying a new damage zone on top of it.
        const contact = { pass, x: end.x, y: end.y };
        if (crowded) points.at(-1).contact = contact;
        else end.contact = contact;
      }
    }
    if (crowded) break;
    previous = end;
    const delay = sk.windup + sk.step * i;
    points.push({ x: end.x, y: end.y, delay, center: true });
    if (end.contact) points.at(-1).contact = end.contact;
    if (sk.id === 'venom') {
      for (const side of [-1, 1]) {
        const wing = shotEnd(world, end, angle + side * Math.PI / 2, 148, 32, false);
        if (wing.dist > sk.radius * .6) points.push({ x: wing.x, y: wing.y, delay });
      }
    }
    if (end.hit) break;
  }
  return points;
}

export function artLine(world, start, end, radius) {
  const stop = shotEnd(world, start, bearing(start, end), distance(start, end), radius, false);
  return { x: start.x, y: start.y, x2: stop.x, y2: stop.y };
}

function forkLines(world, me, sk, angle) {
  const cross = offset(me, angle, sk.focus);
  const reach = Math.hypot(sk.range, sk.width * sk.range / sk.focus);
  const lines = [];
  for (const side of [-1, 1]) {
    const start = traceDisplacement(world, me, angle + side * Math.PI / 2, sk.width);
    lines.push(artLine(world, start, offset(start, bearing(start, cross), reach), sk.radius));
  }
  return lines;
}

// Outside the crossing, aiming through the centre can miss with both
// bodies. Put one flank half a stroke inside the victim, then check its
// actual clipped path. A deliberate drag never supplies a target here.
function aimFork(world, me, plan) {
  const { sk, target, angle } = plan;
  plan.lines = forkLines(world, me, sk, angle);
  if (!target) return;
  const radius = sk.radius + (target.r || 0);
  if (artContacts(target, radius, me, plan.lines)) return;
  const d = distance(me, target);
  const slope = Math.atan2(sk.width, sk.focus);
  const inset = sk.width * Math.cos(slope) + Math.sign(d - sk.focus) * sk.radius / 2;
  const turn = Math.min(Math.PI / 6, Math.abs(Math.asin(Math.min(1, inset / d)) - slope));
  for (const side of [-1, 1]) {
    const adjusted = normalizeAngle(angle + side * turn);
    const lines = forkLines(world, me, sk, adjusted);
    if (!artContacts(target, radius, me, lines)) continue;
    plan.angle = adjusted;
    plan.lines = lines;
    break;
  }
}

function roamTarget(world, me, sk) {
  if (sk.id === 'stone_q' || sk.id === 'flood' || sk.id === 'flood_e') {
    const open = sk.id === 'stone_q';
    const pass = MOUNTAIN_PASSES.find(p => !!(world.openPasses & p.bit) === open && distance(me, p) <= Math.min(sk.range, 320));
    if (pass) return pass;
  }
  return pierTarget(world, me, sk);
}

export function planArt(world, me, slot, input = null, preview = false, aimDistance = null) {
  const { art: sk, range, directional } = getSkillAimSpec(me, slot, world);
  const manual = Number.isFinite(input) ? normalizeAngle(input) : null;
  const requested = chosenReach(range, manual == null ? null : aimDistance);
  const placed = sk.aim === 'spot' && manual != null && Number.isFinite(aimDistance);
  let target = null;
  if (sk.aim === 'ally') target = injuredAlly(world, me, range, true, manual);
  else if (sk.id === 'stone_e' && requested >= range) target = nearestStone(world, me, sk.stoneReach, manual);
  else if (sk.aim === 'rescue') {
    if (manual == null) target = injuredAlly(world, me, range, false);
  } else if (!placed && directional && (manual == null || sk.aim === 'spot')) {
    const landing = manual == null && world.practice?.roam ? roamTarget(world, me, sk) : null;
    target = landing || prey(world, me, range, manual, sk.aim === 'prey');
  }
  const locked = target && target !== me && (sk.id === 'stone_e' || sk.aim === 'ally');
  const angle = locked ? bearing(me, target)
    : manual ?? (target && target !== me ? bearing(me, target) : me.targetAngle ?? me.angle ?? 0);
  const plan = { sk, target, angle, range, points: [], lines: [], directional };
  if (sk.dashDist) {
    let reach = requested;
    // Strike the chosen footprint. Running away in a straight line won't
    // outrange a leap just because the takeoff reserved an empty body width.
    if (target && (sk.id === 'stone_e' || sk.aim === 'prey' || sk.aim === 'rescue')) reach = distance(me, target);
    plan.reach = reach;
    plan.end = dashEnd(world, me, angle, reach, sk, preview);
  } else if (sk.aim === 'spot') {
    const reach = target ? distance(me, target) : requested;
    // A spring centred directly under a stationary body would pull zero.
    const inset = target && sk.pullOffset ? Math.min(reach / 2, sk.pullOffset) : 0;
    const end = shotEnd(world, me, angle, reach - inset, 22, sk.id === 'stone_q');
    plan.points.push({ x: end.x, y: end.y, delay: sk.windup });
    if (sk.id === 'stone_q') plan.repair = seamAt(world, end, true) || gapAt(world, end, me.team);
  } else if (sk.aim === 'path') {
    plan.points = pathCenters(world, me, sk, angle);
    if (sk.id === 'stone') plan.crossing = spanRiver(world, me, plan.points.at(-1));
  } else if (sk.aim === 'fork') {
    aimFork(world, me, plan);
  } else if (sk.aim === 'fan' || sk.aim === 'line') {
    const count = sk.count || 1;
    for (let i = 0; i < count; i++) {
      const a = angle + (i - (count - 1) / 2) * (sk.spread || 0);
      plan.lines.push(artLine(world, me, offset(me, a, range), sk.radius));
    }
  } else {
    plan.points.push({ x: me.x, y: me.y, delay: sk.windup || 0 });
  }
  return plan;
}

export function artContacts(target, reach, point, lines) {
  if (!lines?.length) return distance(point, target) <= reach + 1e-8 ? 1 : 0;
  let count = 0;
  for (const l of lines) {
    if (pointToSegmentDistSq(target.x, target.y, l.x, l.y, l.x2, l.y2) <= reach * reach + 1e-8) count++;
  }
  return count;
}

// Track only visible contacts. The new water or bank will be under the
// victim *before* the host calculates its push. Existing dry earth wins.
export function artPushes(world, pilot, plan) {
  const { sk, lines, points, end } = plan;
  if (!sk.push) return [];
  const centers = points.length ? points : [sk.impact ? end : pilot];
  const departing = sk.impact ? pilot : null;
  let terrain = world;
  if (sk.id === 'stone' || sk.id === 'flood' || sk.id === 'flood_e') {
    const kind = sk.id === 'stone' ? 'bank' : 'flood';
    const extra = centers.map(p => ({ ...p, kind, team: pilot.team, delay: 0, life: sk.duration, radius: sk.radius }));
    terrain = Object.create(world);
    terrain.zones = (world.zones || []).concat(extra);
  }
  const pushes = [];
  for (const target of world.mechs) {
    if (target.team === pilot.team || isMechIntangible(target) || hiddenFrom(world, target, pilot.team)) continue;
    const point = centers.find(p => artContacts(target, sk.radius, p, lines));
    if (!point) continue;
    // These pushes require a damaging hit. A shield still held on contact
    // consumes the blow, including on beasts other than the turtle.
    const impactDelay = point.delay || (sk.impact ? sk.dashDur : sk.windup) || 0;
    if (target.shieldTimer > impactDelay) continue;
    const source = sk.aim === 'path' || lines.length ? pilot : point;
    const reach = distance(source, target) + 1;
    const dest = predictKnockback(terrain, target, source, sk.push, reach, pilot.team, departing);
    if (dest) pushes.push({ target, dest });
  }
  return pushes;
}
