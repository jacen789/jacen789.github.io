import { observedGrowth } from '../core/reeds.js';
import { audience, screenSubject } from '../core/director.js';
import { knownGround, visibleWarning, visibleTrail, visibleZone } from '../core/observations.js';
import { hiddenFrom, seesOffering } from '../core/team-sight.js';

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

export function observedField(world, team, subject) {
  const film = audience(world);
  if (film?.automatic) {
    return { ...world,
      isMechStealthedFrom: () => false, getOwnerTeam: id => world.getOwnerTeam(id) };
  }
  if (!world.hasSight || world.practice?.scene === 'river') return world;
  const focus = film && (subject ?? screenSubject(world));
  if (focus) team = focus.team;
  const seen = p => world.hasSight(team, p);
  const known = p => knownGround(world, team, p);
  const warning = p => visibleWarning(world, team, p);
  const line = s => visibleTrail(world, team, s);
  const out = {
    ...world,
    localMechId: focus?.id ?? world.localMechId,
    dams: undefined, teamSignals: undefined,
    foliage: observedGrowth(world, team),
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
  if (world.zones?.length) out.zones = world.zones.filter(z => visibleZone(world, team, z));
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
