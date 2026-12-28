import { artContacts, artLine, planArt } from '../core/art-targets.js';
import { inTowerRing } from '../core/lanes.js';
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
  if (canF && canQ && !wall && target === foe && d < f.range && d > 230 && isOnWater(world, foe)) {
    return { slot: 2, aim: angle };
  }
  if (canQ && range <= q.range) return { slot: 0, aim: angle };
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
