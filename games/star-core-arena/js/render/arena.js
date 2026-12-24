import { drawBlazeZones, drawCastFlares, drawShockwaves } from './effects.js';
import { protectsJade } from '../core/battle-guide.js';
import { projectGround } from '../core/valley.js';
import { drawArenaDeck, drawFieldObjects } from './arena-deck.js';
import {
  drawObjectiveTag, drawStructure, drawStructureBeam, drawTowerLock, drawTowerReach, drawWild, drawWildRange,
} from './arena-structures.js';
import {
  drawAfterimages, drawDomains, drawFootprint, drawFoxSpirit, drawHero, drawHeroTags, heroActor,
} from './entities.js';
import { drawMinion } from './minions.js';

function addTarget(view, actor, height, radius) {
  const { x, y } = actor;
  const point = projectGround(x, y, height, view.camera, view.width, view.height);
  view.targets.push({ actor: actor.worldActor ?? actor, ...point, radius: radius * view.camera.camZoom });
}

export function drawBattlefield(ctx, w, view) {
  const { inView, local, team } = view;
  drawArenaDeck(ctx, w, view);
  drawFieldObjects(ctx, w, view);
  const bodies = [];
  const heroes = [];
  view.visible = w.mechs.filter(m => m && !m.dead && inView(m.x, m.y, 515) &&
    (m.team === team || !w.isMechStealthedFrom(m, team)));
  view.towers = [protectsJade(w.structures, 0), protectsJade(w.structures, 1)];
  for (const s of w.structures) {
    if (!inView(s.x, s.y, 480)) continue;
    drawTowerReach(ctx, s, view);
    bodies.push({ depth: s.y, draw: drawStructure, body: s });
    if (!s.destroyed && s.team !== team) addTarget(view, s, 74, s.r);
  }
  for (const c of w.neutrals) {
    if (!inView(c.x, c.y, 325)) continue;
    drawWildRange(ctx, c, view);
    if (c.alive) {
      // The lair shares its central stone with standing heroes. A tiny
      // change in projected depth must not hide a whole sparring target.
      bodies.push({ depth: c.isBoss ? c.y - c.r : c.y, draw: drawWild, body: c });
      addTarget(view, c, 33, c.r);
    }
  }
  for (const u of w.minions || []) {
    if (!u.alive || !inView(u.x, u.y, 200)) continue;
    bodies.push({ depth: u.y, draw: drawMinion, body: u });
    if (u.team !== team) addTarget(view, u, 28, u.r || 16);
  }
  for (const d of w.decoys) {
    if (inView(d.x, d.y)) bodies.push({ depth: d.y, draw: drawFoxSpirit, body: d });
  }
  for (const m of view.visible) {
    drawDomains(ctx, m, view);
    if (!inView(m.x, m.y, 264)) continue;
    const hero = heroActor(m, view);
    drawFootprint(ctx, hero, view);
    if (m === local) heroes.unshift(hero);
    else heroes.push(hero);
    if (hero.enemy && !(m.ghostTimer > 0)) addTarget(view, m, hero.height + 32, 31 * hero.size);
    bodies.push({ depth: m.y + hero.height, draw: drawHero, body: hero });
  }
  if (w.castFlares?.length) drawCastFlares(ctx, w.castFlares, view);
  if (w.shockwaves?.length) drawShockwaves(ctx, w.shockwaves, view);
  if (w.blazeZones?.length) drawBlazeZones(ctx, w.blazeZones, view);
  drawAfterimages(ctx, w, view);
  bodies.sort((a, b) => a.depth - b.depth);
  // With a fixed oblique camera a small guard, a spirit and a flying mount
  // can project onto the same small area. Keep the pilot's silhouette whole
  // even in a pile-up. All contact patches still use their real positions.
  const self = bodies.findIndex(b => b.body.self);
  if (self >= 0 && self < bodies.length - 1) bodies.push(...bodies.splice(self, 1));
  for (const b of bodies) b.draw(ctx, b.body, view);
  for (const s of w.structures) {
    if (s.destroyed || !inView(s.x, s.y, 480)) continue;
    if (s.team !== team && s.lockedTargetId != null) drawTowerLock(ctx, s, view);
    if (s.laserBeamTimer > 0) drawStructureBeam(ctx, s, team);
  }
  view.heroes = heroes;
}

export function drawTags(ctx, view) {
  drawHeroTags(ctx, view.heroes, view);
  for (const tag of view.tags) drawObjectiveTag(ctx, tag, view);
}
