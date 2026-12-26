import { hiddenFrom, visitObservers } from '../core/team-sight.js';
import { WORLD_W, WORLD_H, TEAM_RED } from '../core/constants.js';
import { pointToSegmentDistSq, raycastWallHit } from '../core/math.js';

// These are render copies. Unknown camps keep a landmark, never a live
// radar blip, a tell from a distant fight, or a moving pointer target.
function landmark(c) {
  return {
    id: c.id, kind: c.kind, name: c.name, obscured: true, isBoss: c.isBoss,
    r: c.r, color: c.color, accent: c.accent, x: c.homeX ?? c.x, y: c.homeY ?? c.y,
    atkRange: c.atkRange, leashDist: c.leashDist,
    alive: c.isBoss && c.alive, respawnTimer: c.isBoss ? c.respawnTimer : 0,
    dropTime: c.dropTime,
  };
}

function obscuredTower(s) {
  return {
    ...s, obscured: true, hp: s.maxHp, lockedTargetId: null, tankId: null, targetHeatStacks: 0,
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
    mechs: world.mechs.filter(m => m.team === team || (!m.dead && !hiddenFrom(world, m, team))),
    minions: world.minions.filter(known),
    structures: world.structures.map(s => s.destroyed || s.kind === 'base' || known(s) ? s : obscuredTower(s)),
    neutrals: world.neutrals.map(c => seen(c) ? c : landmark(c)),
    isMechStealthedFrom: (m, t) => world.isMechStealthedFrom(m, t),
    getOwnerTeam: id => world.getOwnerTeam(id),
  };
  for (const key of ['decoys', 'afterimages', 'groundDecals', 'particles', 'popups', 'minimapPings',
                     'shockwaves', 'slashArcs']) {
    if (world[key]?.length) out[key] = world[key].filter(known);
  }
  for (const key of ['barrageArrows', 'castFlares', 'blazeZones', 'zones', 'dives']) {
    if (world[key]?.length) out[key] = world[key].filter(warning);
  }
  for (const key of ['streams', 'sniperBeams', 'vfxArcs']) {
    if (world[key]?.length) out[key] = world[key].filter(line);
  }
  return out;
}

// The veil is a low resolution visual only. Both views reuse the same
// mask. Targeting and physics never read canvas pixels or wait on this.
const SIZE = 256;
const TAU = Math.PI * 2;

function illuminate(ctx, origin, radius, obstacles) {
  const { x, y } = origin;
  const nearby = obstacles.filter(o =>
    pointToSegmentDistSq(x, y, o.x1 ?? o.x, o.y1 ?? o.y, o.x2 ?? o.x, o.y2 ?? o.y) <= (radius + o.r) ** 2);
  const edge = ctx.createRadialGradient(x, y, radius * .84, x, y, radius);
  edge.addColorStop(0, '#000');
  edge.addColorStop(.6, '#000c');
  edge.addColorStop(1, '#0001');
  ctx.beginPath();
  if (!nearby.length) {
    ctx.arc(x, y, radius, 0, TAU);
  } else {
    const steps = Math.ceil(radius / 6);
    for (let i = 0; i < steps; i++) {
      const hit = raycastWallHit(x, y, i * TAU / steps, radius, nearby);
      ctx.lineTo(hit.x, hit.y);
    }
    ctx.closePath();
  }
  ctx.fillStyle = edge;
  ctx.fill();
}

export function sightMask(cache, world, team) {
  if (!world.hasSight || world.practice?.scene === 'river' || typeof document === 'undefined') return null;
  const now = world.simTime || 0;
  if (cache.mask && cache.team === team && now >= cache.last && now - cache.last < .08 &&
      cache.pilot === world.getLocalMech() && cache.scene === world.practice?.scene) return cache.mask;
  if (!cache.mask) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    cache.mask = canvas;
    cache.ctx = canvas.getContext('2d');
  }
  const ctx = cache.ctx;
  if (!ctx?.createRadialGradient) return null;
  cache.last = now;
  cache.pilot = world.getLocalMech();
  cache.team = team;
  cache.scene = world.practice?.scene;
  const flip = team === TEAM_RED;
  const d = flip ? -SIZE : SIZE, origin = flip ? SIZE : 0;
  ctx.setTransform(d / WORLD_W, 0, 0, d / WORLD_H, origin, origin);
  ctx.globalCompositeOperation = 'copy';
  ctx.fillStyle = '#071a33';
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  ctx.globalCompositeOperation = 'destination-out';
  visitObservers(world, team, (source, radius) => illuminate(ctx, source, radius, world.obstacles));
  return cache.mask;
}
