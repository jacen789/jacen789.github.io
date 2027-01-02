import { TEAM_RED, WORLD_W, WORLD_H } from '../core/constants.js';
import { mirrorBanks } from '../core/river-current.js';
import { mirrorPasses, passObstacles } from '../core/mountain-passes.js';
import { teamAngle } from '../core/valley.js';

// The simulation, network, replays and skill prediction all share one map.
// Turn the ground before depth sorting so figures, roofs and text stay upright.
const turn = p => ({ ...p, x: WORLD_W - p.x, y: WORLD_H - p.y });
const facing = p => ({ ...p, x: WORLD_W - p.x, y: WORLD_H - p.y, angle: teamAngle(p.angle, TEAM_RED) });
const segment = p => ({
  ...p, x1: WORLD_W - p.x1, y1: WORLD_H - p.y1, x2: WORLD_W - p.x2, y2: WORLD_H - p.y2,
});

// Picking and floating amounts both need a stable source across frames.
// Rebuilding the projected copy must not give a hit a new trajectory.
function target(p) {
  return { ...p, x: WORLD_W - p.x, y: WORLD_H - p.y, worldActor: p };
}

function hero(p) {
  return {
    ...p, x: WORLD_W - p.x, y: WORLD_H - p.y, worldActor: p,
    angle: teamAngle(p.angle, TEAM_RED),
    strideAngle: teamAngle(p.strideAngle, TEAM_RED),
    attackAimAngle: teamAngle(p.attackAimAngle, TEAM_RED),
    castAimAngle: teamAngle(p.castAimAngle, TEAM_RED),
    landing: p.landing && turn(p.landing),
  };
}

function camp(p) {
  const unit = target(p);
  if (p.strike) unit.strike = turn(p.strike);
  if (Number.isFinite(p.homeX) && Number.isFinite(p.homeY)) {
    unit.homeX = WORLD_W - p.homeX;
    unit.homeY = WORLD_H - p.homeY;
  }
  return unit;
}

function guard(p) {
  const unit = target(p);
  if (Number.isFinite(p.hitX)) {
    unit.hitX = WORLD_W - p.hitX;
    unit.hitY = WORLD_H - p.hitY;
  }
  return unit;
}

function building(p) {
  const unit = target(p);
  if (p.lockedTargetId) {
    unit.lockX = WORLD_W - p.lockX;
    unit.lockY = WORLD_H - p.lockY;
  }
  if (Number.isFinite(p.laserTargetX)) {
    unit.laserTargetX = WORLD_W - p.laserTargetX;
    unit.laserTargetY = WORLD_H - p.laserTargetY;
  }
  return unit;
}

function arrow(p) {
  // Guests receive an angle without the host's velocity components.
  const shot = facing(p);
  shot.dirX = Number.isFinite(p.dirX) ? -p.dirX : Math.cos(shot.angle);
  shot.dirY = Number.isFinite(p.dirY) ? -p.dirY : Math.sin(shot.angle);
  if (p.origin) shot.origin = turn(p.origin);
  return shot;
}

const locations = [
  'zones', 'fountains', 'bushes', 'portals', 'pendingSpawns',
  'groundDecals', 'blazeZones', 'minimapPings', 'particles',
];

export function sceneForTeam(world, team) {
  if (team !== TEAM_RED) return world;
  // Paired ridges rotate into each other. An opening is asymmetric.
  const openPasses = mirrorPasses(world.openPasses);
  const field = {
    ...world,
    openPasses,
    dryBanks: mirrorBanks(world.dryBanks),
    obstacles: openPasses ? passObstacles(openPasses) : world.obstacles,
    mechs: world.mechs.map(hero),
    structures: world.structures.map(building),
    neutrals: world.neutrals.map(camp),
    minions: world.minions?.map(guard),
    popups: world.popups?.map(target),
    decoys: world.decoys.map(echo => ({ ...facing(echo), worldActor: echo })),
    castFlares: world.castFlares?.map(facing),
    afterimages: world.afterimages?.map(facing),
    slashArcs: world.slashArcs?.map(arc => ({ ...facing(arc), worldActor: arc })),
    shockwaves: world.shockwaves?.map(sw => sw.hoof
      ? { ...turn(sw), hoof: { ...sw.hoof, angle: teamAngle(sw.hoof.angle, team) } } : turn(sw)),
    barrageArrows: world.barrageArrows?.map(arrow),
    vfxArcs: world.vfxArcs?.map(segment),
    streams: world.streams?.map(segment),
    groundMarks: world.groundMarks?.map(m => m.source ? { ...turn(m), source: turn(m.source) } : turn(m)),
    swoops: world.swoops?.map(segment),
    isMechStealthedFrom: (actor, observer) => world.isMechStealthedFrom(actor.worldActor ?? actor, observer),
    getOwnerTeam: id => world.getOwnerTeam(id),
  };
  for (const key of locations) {
    if (world[key]?.length) field[key] = world[key].map(turn);
  }
  return field;
}
