// Resolve what a team can use for both a forecast and a drawing.
// These predicates query the caller's sight. They never grant sight.
import { visibleCue } from './field-cues.js';
import { pointToSegmentDistSq } from './math.js';
import { quietGround } from './river-weather.js';

// Concealment and distance are independent. A scout on the far side
// of a wall can lend sight, but it cannot see inside the screen.
export function hiddenFrom(world, unit, team) {
  return unit.team !== team && (world.hasSight?.(team, unit) === false ||
    Boolean(world.isMechStealthedFrom?.(unit, team)));
}

export function knownGround(world, team, p) {
  return p.team === team || p.ownerTeam === team || !world.hasSight || world.hasSight(team, p);
}

// An incoming spell must keep its warning even when cast from out of
// sight. A fight in the opposite jungle must not light up the far bank.
export function threatens(world, team, effect) {
  const r = Math.max(0, effect.radius || effect.r || 0) + 128;
  return world.mechs?.some(m => m.team === team && !m.dead &&
    (m.x - effect.x) ** 2 + (m.y - effect.y) ** 2 < r * r);
}

export function visibleWarning(world, team, effect) {
  return knownGround(world, team, effect) || threatens(world, team, effect);
}

export function visibleZone(world, team, zone) {
  return knownGround(world, team, zone) || (!quietGround(zone) && threatens(world, team, zone));
}

export function visibleTrail(world, team, s) {
  if (s.witnesses != null) return visibleCue(world, team, s);
  return s.team === team || s.ownerTeam === team ||
    !world.hasSight || world.hasSight(team, { x: s.x1, y: s.y1 }) ||
    world.hasSight(team, { x: s.x2, y: s.y2 }) ||
    world.mechs?.some(m => m.team === team && !m.dead &&
      pointToSegmentDistSq(m.x, m.y, s.x1, s.y1, s.x2, s.y2) < 200 ** 2);
}
