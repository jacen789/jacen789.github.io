import { audience } from '../core/director.js';
import { quietGround } from '../core/river-weather.js';
import { hiddenFrom, seesOffering } from '../core/team-sight.js';
import { pointToSegmentDistSq } from '../core/math.js';

// These are render copies. Unknown camps keep a landmark, never a live
// radar blip, a tell from a distant fight, or a moving pointer target.
function landmark(c) {
  return {
    id: c.id, kind: c.kind, name: c.name, parentId: c.parentId, obscured: true, isBoss: c.isBoss,
    r: c.r, color: c.color, accent: c.accent, x: c.homeX ?? c.x, y: c.homeY ?? c.y,
    atkRange: c.atkRange, leashDist: c.leashDist,
    alive: c.isBoss && c.alive, respawnTimer: c.isBoss ? c.respawnTimer : 0,
    dropTime: c.dropTime,
  };
}

function obscuredTower(s) {
  return {
    ...s, obscured: true, hp: undefined, lockedTargetId: null, tankId: null, targetHeatStacks: 0,
    laserBeamTimer: 0, hitFlashTimer: 0, underAttackCd: 0,
  };
}

// An incoming spell must keep its warning even when cast from out of
// sight. A fight in the opposite jungle must not light up the far bank.
function threatens(world, team, effect) {
  const r = Math.max(0, effect.radius || effect.r || 0) + 128;
  return world.mechs.some(m => m.team === team && !m.dead &&
    (m.x - effect.x) ** 2 + (m.y - effect.y) ** 2 < r * r);
}

export function observedField(world, team) {
  if (audience(world)) {
    return { ...world, isMechStealthedFrom: () => false, getOwnerTeam: id => world.getOwnerTeam(id) };
  }
  if (!world.hasSight || world.practice?.scene === 'river') return world;
  const seen = p => world.hasSight(team, p);
  const known = p => p.team === team || p.ownerTeam === team || seen(p);
  const warning = p => known(p) || threatens(world, team, p);
  const line = s => s.team === team || s.ownerTeam === team ||
    seen({ x: s.x1, y: s.y1 }) || seen({ x: s.x2, y: s.y2 }) ||
    world.mechs.some(m => m.team === team && !m.dead &&
      pointToSegmentDistSq(m.x, m.y, s.x1, s.y1, s.x2, s.y2) < 200 ** 2);
  const out = {
    ...world,
    teamSignals: undefined,
    mechs: world.mechs.filter(m => m.team === team || (!m.dead && !hiddenFrom(world, m, team))),
    minions: world.minions.filter(known),
    structures: world.structures.map(s => s.destroyed || s.kind === 'base' || known(s) ? s : obscuredTower(s)),
    neutrals: world.neutrals.map(c => seen(c) ? c : landmark(c)),
    isMechStealthedFrom: (m, t) => world.isMechStealthedFrom(m, t),
    getOwnerTeam: id => world.getOwnerTeam(id),
  };
  for (const key of ['decoys', 'afterimages', 'groundDecals', 'particles', 'popups', 'minimapPings',
                     'shockwaves', 'slashArcs']) {
    if (world[key]?.length) out[key] = world[key].filter(key === 'minimapPings' ? p => p.signal ? p.team === team : known(p) : known);
  }
  for (const key of ['barrageArrows', 'castFlares', 'blazeZones', 'groundMarks']) {
    if (world[key]?.length) out[key] = world[key].filter(warning);
  }
  // A spent strike or drumbeat leaves a surface, with no tell to expose through cover.
  if (world.zones?.length) out.zones = world.zones.filter(z => quietGround(z) ? known(z) : warning(z));
  if (out.zones?.some(z => z.twig && !seesOffering(z, team))) {
    out.zones = out.zones.map(z => z.twig && !seesOffering(z, team) ? { ...z, twig: false } : z);
  }
  for (const key of ['streams', 'swoops', 'vfxArcs']) {
    if (world[key]?.length) out[key] = world[key].filter(line);
  }
  // The scoreboard freezes the exchange. Keep its impacts, but don't
  // leave surviving arrows or an incoming swoop hanging in mid-air.
  if (world.practice?.exchange?.done) {
    out.barrageArrows = [];
    out.swoops = [];
  }
  return out;
}
