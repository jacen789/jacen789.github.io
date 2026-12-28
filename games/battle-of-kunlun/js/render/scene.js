import { drawWeatherEffects } from './weather-effects.js';
import { drawSnowTracks, drawSurfaceTrail } from './surface-trails.js';
import { drawChangedGround, drawFieldWarnings } from './spell-fields.js';
import { drawBlazeZones, drawGroundMarks, drawStreams } from './ground-effects.js';
import { drawCastFlares, drawShockwaves, drawVfxArcs } from './effects.js';
import { protectsJade } from '../core/battle-guide.js';
import { GROUND_SCALE, RISE_SCALE, projectGround } from '../core/valley.js';
import { drawArenaDeck, drawFieldObjects } from './valley-floor.js';
import {
  drawObjectiveTag, drawStructure, drawStructureBeam, drawTowerLock, drawTowerReach, drawWild, drawWildRange,
} from './structures.js';
import {
  drawAfterimages, drawDomains, drawFootprint, drawFoxSpirit, drawHero, drawHeroTags, drawWarnings, heroActor,
} from './entities.js';
import { drawArrowShadows } from './projectiles.js';
import { drawBuildingShadow } from './sprites.js';
import { drawWildWarning, drawWildRelease } from './wild-strike.js';
import { drawShellImpact, drawMinion } from './minions.js';

function addTarget(view, actor, height, radius) {
  const { x, y } = actor;
  const point = projectGround(x, y, height, view.camera, view.width, view.height);
  view.targets.push({ actor: actor.worldActor ?? actor, ...point, radius: radius * view.camera.camZoom });
}

export function drawBattlefield(ctx, w, view) {
  const { inView, local, team } = view;
  const bodies = [];
  const heroes = [];
  view.visible = w.mechs.filter(m => m && !m.dead && inView(m.x, m.y, 515) &&
    (m.team === team || !w.isMechStealthedFrom(m, team)));
  const active = view.visible.filter(m => inView(m.x, m.y, 68)).length;
  const bursts = w.shockwaves?.filter(s => inView(s.x, s.y, 180)).length || 0;
  view.crowded = active >= 7 || bursts >= 5;
  drawArenaDeck(ctx, w, view);
  if (w.streams?.length) drawStreams(ctx, w.streams, view);
  if (w.zones?.length) drawChangedGround(ctx, w.zones, view);
  drawWeatherEffects(ctx, w, view);
  drawSnowTracks(ctx, view);
  drawFieldObjects(ctx, w, view);
  view.towers = [protectsJade(w.structures, 0), protectsJade(w.structures, 1)];
  for (const s of w.structures) {
    if (!inView(s.x, s.y, 480)) continue;
    drawBuildingShadow(ctx, s.team === team ? 0 : 1, s);
    drawTowerReach(ctx, s, view);
    bodies.push({ depth: s.y, draw: drawStructure, body: s });
    if (!s.destroyed && !s.obscured && s.team !== team) addTarget(view, s, 74, s.r);
  }
  const strikes = [];
  for (const c of w.neutrals) {
    if (c.kind === 'heluo') {
      if (c.obscured || !inView(c.x, c.y, 72)) view.surfaces?.delete(c.worldActor ?? c);
      else drawSurfaceTrail(ctx, view, c);
    }
    if (c.obscured) continue;
    if (c.alive && (c.strike || c.aoeWindup > 0) && inView(c.x, c.y, 900)) strikes.push(c);
    if (!inView(c.x, c.y, 325)) continue;
    drawWildRange(ctx, c, view);
    if (c.alive) {
      // The lair shares its central stone with standing heroes. A tiny
      // change in projected depth must not hide a whole sparring target.
      bodies.push({ depth: c.isBoss ? c.y - c.r : c.y, draw: drawWild, body: c });
      addTarget(view, c, c.parentId ? 21 : 33, c.r);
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
  if (local?.dead) view.surfaces?.delete(local.worldActor ?? local);
  for (const m of view.visible) {
    drawDomains(ctx, m, view);
    if (!inView(m.x, m.y, 264)) continue;
    const hero = heroActor(m, view);
    if (hero.self || w.weather?.condition === 'snow') drawSurfaceTrail(ctx, view, m, hero.height > 1);
    drawFootprint(ctx, hero, view);
    if (m === local) heroes.unshift(hero);
    else heroes.push(hero);
    const patient = !hero.self && w.practice?.scene === 'river' && ['greed', 'dance', 'longevity'].includes(local?.ownSkill);
    if ((hero.enemy || patient) && !(m.ghostTimer > 0)) addTarget(view, m, hero.height + 32, 31 * hero.size);
    bodies.push({ depth: m.y + hero.height * GROUND_SCALE / RISE_SCALE, draw: drawHero, body: hero });
  }
  if (w.barrageArrows?.length) drawArrowShadows(ctx, w.barrageArrows, view);
  // Spent attacks first. Keep impending damage and its real ground
  // boundary legible even when two large abilities cover the same area.
  if (w.shockwaves?.length) drawShockwaves(ctx, w.shockwaves, view, false);
  if (w.vfxArcs?.length) drawVfxArcs(ctx, w.vfxArcs, view);
  drawAfterimages(ctx, w, view);
  if (w.blazeZones?.length) drawBlazeZones(ctx, w.blazeZones, view);
  if (w.castFlares?.length) drawCastFlares(ctx, w.castFlares, view);
  for (const m of view.visible) drawWarnings(ctx, m, view);
  if (w.zones?.length) drawFieldWarnings(ctx, w.zones, view);
  if (w.groundMarks?.length) drawGroundMarks(ctx, w.groundMarks, view);
  for (const camp of strikes) drawWildWarning(ctx, camp, view);
  bodies.sort((a, b) => a.depth - b.depth);
  // A near jumper can pass in front of the pilot. Fade the part of its
  // flight where their projected centres coincide, keeping depth order.
  const self = heroes[0]?.self && heroes[0];
  if (self) {
    const index = bodies.findIndex(b => b.body === self);
    for (let i = index + 1; i < bodies.length; i++) {
      const { draw, body } = bodies[i];
      if (draw !== drawHero) continue;
      const dy = (body.target.y - local.y) * GROUND_SCALE - (body.height - self.height) * RISE_SCALE;
      const gap = Math.hypot(body.target.x - local.x, dy * 1.2);
      if (gap < 50) body.opacity = .43 + .57 * gap / 50;
    }
  }
  // Only bodies already painted can be behind the next gate. Depth
  // includes a leap's altitude, and this list has passed team sight.
  view.behindGate = [];
  for (const { draw, body } of bodies) {
    draw(ctx, body, view);
    if (draw === drawMinion || draw === drawHero) view.behindGate.push(body);
  }
  for (const unit of w.minions || []) {
    if (unit.alive && !unit.ranged && unit.flash > 0 && inView(unit.x, unit.y, 155)) drawShellImpact(ctx, unit, view);
  }
  for (const camp of strikes) if (camp.strike) drawWildRelease(ctx, camp, view);
  for (const s of w.structures) {
    if (s.destroyed || !inView(s.x, s.y, 480)) continue;
    if (s.team !== team && s.lockedTargetId != null) drawTowerLock(ctx, s, view);
    if (s.laserBeamTimer > 0) drawStructureBeam(ctx, s, team);
  }
  // A shell shedding heat and the spray at a skip rise above ground.
  if (w.shockwaves?.length) drawShockwaves(ctx, w.shockwaves, view, true);
  // A serial can return in a later match. Discard off-camera samples too.
  for (const [key, actor] of view.march) {
    if (actor.stamp !== view.now) view.march.delete(key);
  }
  view.heroes = heroes;
}

export function drawTags(ctx, view) {
  const plates = [];
  const bodies = drawHeroTags(ctx, view.heroes, view, plates);
  // Stable priority: patrol depth and the swing of a wing do not change
  // whose health goes first. Labels wait until every strip is placed.
  view.tags.sort((a, b) => Number(!!a.young) - Number(!!b.young) ||
    Number(!!a.fang) - Number(!!b.fang) || (a.target.id < b.target.id ? -1 : a.target.id > b.target.id ? 1 : 0));
  for (const tag of view.tags) drawObjectiveTag(ctx, tag, view, plates);
  view.bars.push(...bodies);
  // Guard the visible young from the adult's label and damage numbers.
  // Hero health and controls still get first choice of space.
  for (const c of view.world.neutrals) {
    if (!c.parentId || !c.alive || c.obscured || !view.inView(c.x, c.y, 85)) continue;
    view.bars.push({
      body: c, x: c.x, y: c.y * GROUND_SCALE - 19, halfWidth: 23 / view.textScale,
      above: (c.hp < c.maxHp ? 34 : 22) / view.textScale, below: 29 / view.textScale,
    });
  }
  for (const paint of plates) paint();
}
