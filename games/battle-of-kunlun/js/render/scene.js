import { drawFieldCues } from './field-cues.js';
import { drawLight } from './valley-light.js';
import { drawWeatherEffects } from './weather-effects.js';
import { drawSnowTracks, drawSurfaceTrail } from './surface-trails.js';
import { drawChangedGround, drawFieldWarnings } from './spell-fields.js';
import { drawBlazeZones, drawGroundMarks, drawStreams } from './ground-effects.js';
import { drawCastFlares, drawShockwaves, drawVfxArcs } from './effects.js';
import { protectsJade } from '../core/battle-guide.js';
import { GROUND_SCALE, RISE_SCALE, projectGround } from '../core/valley.js';
import { drawArenaDeck, drawFieldObjects, drawRiverSurface } from './valley-floor.js';
import {
  drawObjectiveTag, drawStructure, drawStructureLight, drawStructureBeam, drawTowerLock, drawTowerReach,
  drawWild, drawWildRange, drawWildShadow,
} from './structures.js';
import {
  drawAfterimages, drawDomains, drawFootprint, drawFoxShadow, drawFoxSpirit, drawHero, drawHeroTags, drawWarnings, heroActor,
} from './entities.js';
import { stageShots } from './projectiles.js';
import { stagePebble } from './strikes.js';
import { drawBuildingShadow } from './sprites.js';
import { stageWildStrike } from './wild-strike.js';
import { canWindUp, drawWildWarning, raisedRim } from './wild-warning.js';
import { drawMinionImpact, drawMinion, drawMinionShadow } from './minions.js';
import { clipGround, ridgeCover } from './terrain-cover.js';

// A creature samples movement once. The ground receives its shadow
// immediately. That pose also determines its position in depth order.
function stageCreature(ctx, view, bodies, body, shadow, draw) {
  const small = draw === drawMinion;
  const cover = small ? ridgeCover(body.x, body.y, view, 46, 42) : ridgeCover(body.x, body.y, view);
  const motion = shadow(ctx, body, view);
  bodies.push({ depth: body.y, draw, body, motion, cover });
}

function addTarget(view, actor, height, radius) {
  if (view.clean || view.world.cinema) return;
  const { x, y } = actor;
  const point = projectGround(x, y, height, view.camera, view.width, view.height);
  view.targets.push({ actor: actor.worldActor ?? actor, ...point, radius: radius * view.camera.camZoom });
}

export function drawBattlefield(ctx, w, view) {
  const { inView, local, team } = view;
  // Reuse only the lists. Rebuild their contents from this team's
  // filtered field on every paint, including the first after takeover.
  const { bodies = [], heroes = [], strikes = [], visible = [], behindGate = [] } = view.layers || {};
  bodies.length = heroes.length = strikes.length = visible.length = behindGate.length = 0;
  view.visible = visible;
  view.behindGate = behindGate;
  let active = 0, bursts = 0;
  for (const m of w.mechs) {
    if (!m || m.dead || !inView(m.x, m.y, 515) || (m.team !== team && w.isMechStealthedFrom(m, team))) continue;
    visible.push(m);
    if (inView(m.x, m.y, 68)) active++;
  }
  for (let i = 0; i < w.shockwaves?.length && bursts < 5; i++) {
    const s = w.shockwaves[i];
    if (inView(s.x, s.y, 180)) bursts++;
  }
  view.crowded = active >= 7 || bursts >= 5;
  drawArenaDeck(ctx, w, view);
  drawWeatherEffects(ctx, w, view);
  drawLight(ctx, view, w.weather);
  ctx.save();
  clipGround(ctx, view);
  drawRiverSurface(ctx, w, view);
  if (view.accent > 0) {
    const { camX, camY, camZoom } = view.camera;
    const width = view.width / camZoom, height = view.height / (camZoom * GROUND_SCALE);
    ctx.save();
    ctx.globalAlpha = .15 * view.accent;
    ctx.fillStyle = '#020713';
    ctx.fillRect(camX - width / 2, camY - height / 2, width, height);
    ctx.restore();
  }
  view.traces?.draw(ctx, view);
  if (w.streams?.length) drawStreams(ctx, w.streams, view);
  if (w.zones?.length) drawChangedGround(ctx, w.zones, view);
  drawSnowTracks(ctx, view);
  const contact = w.vfxArcs?.length && drawFieldCues(ctx, w.vfxArcs, view);
  drawFieldObjects(ctx, w, view, bodies);
  view.towers = [protectsJade(w.structures, 0), protectsJade(w.structures, 1)];
  for (const s of w.structures) {
    if (!inView(s.x, s.y, 480)) continue;
    // The longest shadow extends 219 units. Keep the larger reach
    // check and all lock rays even with the building off the canvas.
    if (inView(s.x, s.y, 258)) {
      drawBuildingShadow(ctx, s.team === team ? 0 : 1, s);
      drawStructureLight(ctx, s, view);
    }
    if (!view.clean) drawTowerReach(ctx, s, view);
    if (!inView(s.x, s.y, 375)) continue;
    bodies.push({ depth: s.y, draw: drawStructure, body: s });
    if (!s.destroyed && !s.obscured && s.team !== team) addTarget(view, s, 74, s.r);
  }
  for (const c of w.neutrals) {
    if (c.kind === 'heluo') {
      if (c.obscured || !inView(c.x, c.y, 72)) view.surfaces?.delete(c.worldActor ?? c);
      else drawSurfaceTrail(ctx, view, c);
    }
    if (c.obscured) continue;
    if (c.alive && (c.strike || c.aoeWindup > 0) && inView(c.x, c.y, 900)) {
      const ready = canWindUp(c, view);
      if (ready) strikes.push(c);
      stageWildStrike(ctx, c, view, bodies, ready);
    }
    if (!inView(c.x, c.y, 325)) continue;
    drawWildRange(ctx, c, view);
    if (c.alive) {
      stageCreature(ctx, view, bodies, c, drawWildShadow, drawWild);
      addTarget(view, c, c.parentId ? 21 : 33, c.r);
    }
  }
  for (const u of w.minions || []) {
    if (!u.alive || !inView(u.x, u.y, 200)) continue;
    stageCreature(ctx, view, bodies, u, drawMinionShadow, drawMinion);
    if (u.team !== team) addTarget(view, u, 28, u.r || 16);
  }
  for (const d of w.decoys) {
    if (inView(d.x, d.y)) stageCreature(ctx, view, bodies, d, drawFoxShadow, drawFoxSpirit);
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
    // A wing beat animates the sprite, never its order relative to a neighbour.
    const rise = hero.nameHeight ?? hero.height;
    bodies.push({ depth: m.y + rise * GROUND_SCALE / RISE_SCALE, draw: drawHero, body: hero });
  }
  if (w.barrageArrows?.length) stageShots(ctx, w.barrageArrows, view, bodies);
  for (const arc of w.vfxArcs || []) {
    if (arc.style === 'pebble') stagePebble(ctx, arc, view, bodies);
  }
  ctx.restore();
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
  for (const camp of strikes) if (!raisedRim(camp, view)) drawWildWarning(ctx, camp, view, true);
  bodies.sort((a, b) => a.depth - b.depth);
  // A near jumper can pass in front of the pilot. Fade the part of its
  // flight where their projected centres coincide, keeping depth order.
  const self = !view.clean && heroes[0]?.self && heroes[0];
  if (self) {
    const index = bodies.findIndex(b => b.body === self);
    for (let i = index + 1; i < bodies.length; i++) {
      const { draw, body, motion } = bodies[i];
      if (draw === drawWild && motion.big) {
        const dy = (body.y - local.y) * GROUND_SCALE - (motion.lift - self.height) * RISE_SCALE;
        const gap = Math.hypot(body.x - local.x, dy - 13);
        motion.opacity = .56 + .44 * Math.min(1, gap / 90);
      }
      if (draw !== drawHero) continue;
      const dy = (body.target.y - local.y) * GROUND_SCALE - (body.height - self.height) * RISE_SCALE;
      const gap = Math.hypot(body.target.x - local.x, dy * 1.2);
      if (gap < 50) body.opacity = .43 + .57 * gap / 50;
    }
  }
  // Only bodies already painted can be behind the next gate. Depth
  // includes a leap's altitude, and this list has passed team sight.
  for (const { draw, body, motion, cover } of bodies) {
    if (cover) {
      ctx.save();
      ctx.clip(cover.clear, 'evenodd');
    }
    draw(ctx, body, view, motion);
    if (cover) ctx.restore();
    if (draw === drawHero) view.behindGate.push(body);
  }
  for (const camp of strikes) if (raisedRim(camp, view)) drawWildWarning(ctx, camp, view, true);
  if (contact) drawFieldCues(ctx, w.vfxArcs, view, true);
  for (const unit of w.minions || []) {
    if (unit.alive && !unit.ranged && unit.flash > 0 && inView(unit.x, unit.y, 155)) drawMinionImpact(ctx, unit, view);
  }
  for (const s of w.structures) {
    if (s.destroyed || !inView(s.x, s.y, 480)) continue;
    if (!view.clean && s.team !== team && s.lockedTargetId != null) drawTowerLock(ctx, s, view);
    if (s.laserBeamTimer > 0) drawStructureBeam(ctx, s, team, view.highContrast);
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
  view.bars = [];
  // A passing beast can cover a roof. Reserve the subject of the
  // current shot first, using only tags already admitted by sight.
  const subject = view.objectiveId && view.tags.find(t => t.target.id === view.objectiveId && !t.fang);
  if (subject) drawObjectiveTag(ctx, subject, view, plates);
  const { bodies, reserveLevels } = drawHeroTags(ctx, view.heroes, view, plates);
  // Stable priority: patrol depth and the swing of a wing do not change
  // whose health goes first. Labels wait until every strip is placed.
  view.tags.sort((a, b) => Number(!!a.young) - Number(!!b.young) ||
    Number(!!a.fang) - Number(!!b.fang) || (a.target.id < b.target.id ? -1 : a.target.id > b.target.id ? 1 : 0));
  for (const tag of view.tags) if (tag !== subject) drawObjectiveTag(ctx, tag, view, plates);
  if (!view.clean) reserveCaptions(view, bodies, reserveLevels);
  for (const paint of plates) paint();
}

function reserveCaptions(view, bodies, reserveLevels) {
  reserveLevels();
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
}
