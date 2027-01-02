import { wantsRiver } from './river-tactics.js';
import { artContacts, artLine, planArt } from '../core/art-targets.js';
import { inTowerRing } from '../core/lanes.js';
import { gapAt, nearbyStone } from '../core/riverbed.js';
import { riverUnderfoot } from '../core/water-surface.js';
import { isOnWater } from '../core/valley.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const bearing = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const melee = foe => foe.role === 'warrior' || foe.role === 'assassin';

function pressed(me, threats, foe) {
  return threats.arrows.some(a => Math.hypot(a.nx1 - me.x, a.ny1 - me.y) < 100) ||
    threats.enemies?.some(e => e !== foe && !e.intangible && e.dist < 305);
}

// A retreat should not open a second fight. Preview against visible
// bodies only. A hidden defender can still ambush the real landing.
function safe(world, me, threats, foe, end) {
  if (world.structures?.some(gun => gun.team !== me.team && !gun.destroyed && inTowerRing(gun, end))) return false;
  if (threats.enemies?.some(e => e !== foe && !e.intangible && gap(e, end) < 235)) return false;
  for (const areas of [threats.bossAoes, threats.fountainHazards, threats.mineZones]) {
    if (areas?.some(z => gap(z, end) < z.r + 16)) return false;
  }
  return true;
}

// A stone can be useful on either side of the fight. Check the actual
// anchor chosen for the jump, including a nearer mound in the same cone.
function stoneFlight(world, me, threats, foe, e, retreat) {
  for (const z of world.zones || []) {
    if (z.kind !== 'bank' || z.life <= e.dashDur || z.delay > 0 ||
        (z.team !== me.team && z.team !== -1) || gap(me, z) > e.stoneReach) continue;
    if (z.team === -1 && world.hasSight?.(me.team, z) === false) continue;
    const aim = bearing(me, z);
    const { target, end } = planArt(world, me, 1, aim, true);
    if (target !== z || gap(z, end) > z.radius || !safe(world, me, threats, foe, end)) continue;
    if (retreat ? gap(foe, end) >= foe.dist + 95 : gap(foe, end) <= e.radius - 8) return { slot: 1, aim };
  }
}

// A sandbar is useful when a real crossing will also hit this fight.
// Recheck at release: a broken or hidden anchor cannot steer the windup.
export function crossingAim(world, me, foe, skill) {
  if (!foe || foe.intangible) return null;
  for (const z of world.zones || []) {
    if (z.artId !== 'sandbar' || z.life <= skill.duration + skill.windup + skill.step * 2 ||
        gap(me, z) > skill.range || world.hasSight?.(me.team, z) === false) continue;
    const aim = bearing(me, z);
    const line = planArt(world, me, 2, aim, true);
    if (line.crossing && wantsRiver(world, me.team) <= 0 && line.points.some(p => gap(foe, p) < skill.radius - 10)) return aim;
  }
  return null;
}

// On a safe hit, nudge the stone within its own radius to patch a gap,
// complete a bar or cover another wet opponent. Never target an unseen
// bank, or give up a finishing hit for a speculative crossing.
function shoreAim(world, me, foe, threats, q, target) {
  if (target !== foe || !foe || foe.hpPct < .27) return;
  const seam = gapAt(world, foe, me.team, q.radius - 22);
  if (seam?.artId === 'breach' && wantsRiver(world, me.team) > 0) return;
  const prior = nearbyStone(me, foe, q.radius - 26);
  let spot = seam;
  if (!spot && prior && riverUnderfoot(world, prior) &&
      world.hasSight?.(me.team, prior) !== false) spot = prior;
  if (!spot && !isOnWater(world, foe, null, me.team)) {
    for (const other of threats.enemies || []) {
      if (other === foe || other.intangible || gap(other, foe) > q.radius * 1.46 ||
          !isOnWater(world, other, null, me.team)) continue;
      spot = { x: (other.x + foe.x) * .5, y: (other.y + foe.y) * .5 };
      break;
    }
  }
  if (!spot || gap(me, spot) > q.range) return;
  return { slot: 0, aim: bearing(me, spot), distance: gap(me, spot) };
}

// Only give away a hit to lay a retreat when there is room to land.
// The next decision can still change if the bank washes away.
export function stonePlay(world, me, threats, options) {
  const { foe, d, hp, canQ, canE, canF, q, e, f, target, angle, range, wall } = options;
  if (canE && d < 415 && target === foe) {
    const retreat = d < 186 || hp < .46 || (melee(foe) && foe.hpPct > .38);
    const urgent = hp < .55 || pressed(me, threats, foe);
    if (retreat || (!urgent && hp > .65)) {
      const flight = stoneFlight(world, me, threats, foe, e, retreat);
      if (flight) return flight;
    }
    if (!urgent && d > 96 && world.zones?.some(z => z.caster === me && z.kind === 'bank' &&
        z.delay > 0 && z.delay < .15 && (retreat ? gap(foe, z) > d + 112 : gap(foe, z) < e.radius))) return;
    if (d < 182) {
      const away = angle + Math.PI;
      if (canQ && !urgent && d > 118 && melee(foe) && foe.hpPct > .45) {
        const distance = e.dashDist + 46;
        const bank = planArt(world, me, 0, away, true, distance).points[0];
        if (gap(foe, bank) > d + 145 && safe(world, me, threats, foe, bank)) return { slot: 0, aim: away, distance };
      }
      const { end } = planArt(world, me, 1, away, true);
      if (gap(foe, end) > d + 48 && safe(world, me, threats, foe, end)) return { slot: 1, aim: away };
    }
  }
  if (canF && !wall && target === foe && d <= f.range) {
    const crossing = crossingAim(world, me, foe, f);
    if (crossing != null) return { slot: 2, aim: crossing };
  }
  if (canF && canQ && !wall && target === foe && d < f.range && d > 230 && isOnWater(world, foe, null, me.team)) {
    return { slot: 2, aim: angle };
  }
  if (canQ && range <= q.range) return shoreAim(world, me, foe, threats, q, target) ?? { slot: 0, aim: angle };
  if (canF && d <= f.range && !wall) return { slot: 2, aim: angle };
}

function avoidHook(world, me, threats, foe) {
  const away = bearing(foe, me);
  for (const turn of [0, -.52, .52, -1, 1]) {
    const aim = away + turn;
    const { end } = planArt(world, me, 1, aim, true);
    if (gap(end, foe) > foe.hook + 8 && safe(world, me, threats, foe, end)) return { slot: 1, aim };
  }
}

function crosses(world, points, end, foe, radius) {
  return points.some(z => artContacts(foe, radius, z, [artLine(world, z, end, radius)]));
}

export function quillPlay(world, me, threats, options) {
  const { foe, d, hp, canQ, canE, canF, q, e, f, target, angle, range, wall } = options;
  if (canE && d > e.radius && foe?.hook && d + e.dashDist > foe.hook + 8) {
    if (foe.readTail === false) return;
    const evade = avoidHook(world, me, threats, foe);
    if (evade) return evade;
  }
  const close = d < e.radius && !wall && target === foe;
  if (canE && close && (pressed(me, threats, foe) || hp < .55 || melee(foe))) {
    const aim = angle + Math.PI;
    const { end } = planArt(world, me, 1, aim, true);
    if (gap(foe, end) > d + 48 && safe(world, me, threats, foe, end)) return { slot: 1, aim };
  }
  if (d < 420 && target === foe && !wall) {
    const own = world.zones?.filter(z => z.caster === me && z.life > 0 &&
      (z.kind === 'pin' || z.kind === 'recall')) || [];
    const flying = own.some(z => z.kind === 'recall' && z.life > .1);
    if (canE && flying) {
      // Old pins also fly home. The first valid line is preferable
      // to sidestepping just because the ultimate has started.
      for (const turn of [0, .8, -.8, 1.36, -1.36]) {
        const aim = angle + Math.PI + turn;
        const { end } = planArt(world, me, 1, aim, true);
        if (gap(me, end) > 48 && safe(world, me, threats, foe, end) && crosses(world, own, end, foe, f.radius)) {
          return { slot: 1, aim };
        }
      }
    }
    if (canF && (close || crosses(world, own, me, foe, f.radius))) return { slot: 2, aim: angle };
  }
  if (canQ && range <= q.range && !wall) return { slot: 0, aim: angle };
  if (canF && d < f.range && !wall && d < 340) return { slot: 2, aim: angle };
  if (canE && close) return { slot: 1, aim: angle + Math.PI };
}
