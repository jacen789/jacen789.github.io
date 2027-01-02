import { forecastSpread } from '../core/world-reactions.js';
import { dryReeds } from '../core/reeds.js';
import { seamAt } from '../core/mountain-passes.js';
import { jointAt } from '../core/riverbed.js';
import { hiddenFrom } from '../core/team-sight.js';
import { planArt } from '../core/art-targets.js';
import { drawEmber } from './ground-effects.js';
import { swoopTracks } from './projectiles.js';
import { drawArtGuide } from './art-guides.js';
import { arrow, guideStroke, landingDanger, landingMarker, markPushes, outline, outlineEchoes } from './aim-marks.js';
import { HEAD_R, SKILL_CONFIG, TEAM_RED, getHeroKit } from '../core/constants.js';
import { canTargetStructure } from '../core/siege.js';
import { pointToSegmentDistSq, raycastWallHit } from '../core/math.js';
import { getMechTier } from '../core/roster.js';
import {
  currentEnd, fireSteps, getSkillAimSpec, isMechIntangible,
  launchEchoes, planCast, shotEnd, steerEcho, volleyPath,
} from '../core/skill-targeting.js';
import { GROUND_SCALE, RISE_SCALE, projectileHeight, dashEnd, hasLandingImpact, isOnWater, predictKnockback, pulseStrength } from '../core/valley.js';
import { ALLY, enemyColor, INK, GUIDE, TAU, disk, exposedArcs, gem, markEdge, polygon, stand } from './space.js';

// A protected tower can lie between the archer and a valid target.
// Mark the building, leaving the real trajectory intact.
function markTowerGuard(ctx, world, pilot, start, end, skill, radius) {
  for (const tower of world.structures || []) {
    if (tower.kind !== 'turret' || tower.team === pilot.team || tower.destroyed) continue;
    const r = tower.r + radius;
    const aimed = end.obstacle === tower || (!skill.basic &&
      pointToSegmentDistSq(tower.x, tower.y, start.x, start.y, end.x, end.y) <= r * r);
    if (!aimed || canTargetStructure(world, tower, pilot, skill.id)) continue;
    ctx.save();
    stand(ctx, tower.x, tower.y);
    if (pilot.team === TEAM_RED) ctx.scale(-1, -1);
    ctx.lineJoin = 'round';
    polygon(ctx, [-19, -15, 0, -21, 19, -15, 15, 10, 0, 22, -15, 10], INK, '#ffc59c', 3);
    guideStroke(ctx, -10, -1, 10, -1, '#ffc59c', 5, 1);
    ctx.restore();
  }
}

// The faint line is the footprint. Project the clipped parabola above it;
// the world transform is inverted for the team looking the other way.
const ARC_DASH = [7, 6];
function loftGuide(ctx, start, end, color, team) {
  const scale = (team === TEAM_RED ? -1 : 1) * RISE_SCALE / GROUND_SCALE;
  const a = projectileHeight(start, 0);
  const b = projectileHeight(start, end.dist);
  const control = 2 * projectileHeight(start, end.dist * .5) - (a + b) * .5;
  guideStroke(ctx, start.x, start.y, end.x, end.y, color, 3, .42);
  ctx.save();
  ctx.setLineDash(ARC_DASH);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y - a * scale);
  ctx.quadraticCurveTo((start.x + end.x) / 2, (start.y + end.y) / 2 - control * scale,
    end.x, end.y - b * scale);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  ctx.restore();
}

// One potential downwind landing per gesture. A real interception
// can still detonate a projectile before the projected ground contact.
function sparkGuide(ctx, world, p, radius, team, delay) {
  const next = forecastSpread(world, p, radius, team, delay);
  if (!next) return false;
  arrow(ctx, p, next, '#ffce76', 4, null, [9, 12]);
  return true;
}

function volley(ctx, world, pilot, spec, sk, angle, view) {
  const tier = getMechTier(pilot);
  const hunting = sk.id === 'sniper';
  const fish = spec.id === 'barrage_q' || spec.id === 'barrage';
  const count = fish ? tier.barrageCount || SKILL_CONFIG.barrageCount : sk.count || 1;
  let focusVisible = false, spark = false;
  for (let i = 0; i < count; i++) {
    const start = volleyPath(world, pilot, sk, angle, i, count, spec.range);
    const radius = spec.radius || sk.radius || SKILL_CONFIG.barrageRadius;
    // Protected towers cannot stop a hunting shadow. Never shorten the
    // preview based on a concealed enemy or an unseen decoy.
    const path = hunting ? {
      structures: world.structures?.filter(b => b.team !== pilot.team && !b.destroyed &&
        canTargetStructure(world, b, pilot, 'sniper')),
    } : world;
    const end = shotEnd(path, start, start.angle, start.range, radius,
      spec.wallPierce, hunting ? 16 : 12, sk.basic || fish || hunting ? pilot.team : null);
    if (!spark && sk.explosive && world.weather?.condition === 'wind') {
      const blast = Math.round((sk.blastRadius || 96) * tier.scale);
      spark = sparkGuide(ctx, world, end, blast, pilot.team, end.dist / spec.projSpeed);
    }
    if (sk.focus && i === Math.floor(count / 2)) focusVisible = end.dist >= sk.focus;
    const width = sk.basic ? 5 : count === 1 ? 6 : 4;
    if (hunting) swoopTracks(ctx, start, end, radius, GUIDE);
    else if (sk.loft) loftGuide(ctx, start, end, spec.color, pilot.team);
    else guideStroke(ctx, start.x, start.y, end.x, end.y, spec.color, width, sk.basic ? .8 : .98);
    // Show one guard mark even when several feathers strike the same tower.
    const centre = i === Math.floor(count / 2);
    if (count === 1 || (fish && centre)) markTowerGuard(ctx, world, pilot, start, end, sk, radius);
    if ((sk.basic || fish || hunting) && end.obstacle?.team != null) {
      if (centre && canTargetStructure(world, end.obstacle, pilot, sk.id)) gem(ctx, end.x, end.y, 7, 11, GUIDE, INK);
    } else if (end.hit) {
      disk(ctx, end.x, end.y, 10, INK, enemyColor(view), 3);
      guideStroke(ctx, end.x - 5, end.y + 5, end.x + 5, end.y - 5, enemyColor(view), 4, 1);
    } else if (!sk.focus) gem(ctx, end.x, end.y, 5, 9, GUIDE);
  }
  if (focusVisible) {
    const x = pilot.x + Math.cos(angle) * sk.focus;
    const y = pilot.y + Math.sin(angle) * sk.focus;
    outline(ctx, { x, y }, sk.radius + HEAD_R, GUIDE, false);
    gem(ctx, x, y, 7, 12, '#ffe792', INK);
  }
}

function waterGuide(ctx, world, pilot, angle, range, radius, view) {
  const end = currentEnd(world, pilot, angle, range);
  ctx.save();
  ctx.translate(pilot.x, pilot.y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.arc(0, 0, radius, Math.PI / 2, Math.PI * 1.5);
  ctx.arc(end.dist, 0, radius, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
  ctx.fillStyle = '#39d6ef33';
  ctx.fill();
  markEdge(ctx, 0, 0, radius, Math.PI / 2, Math.PI * 1.5, ALLY);
  markEdge(ctx, end.dist, 0, radius, -Math.PI / 2, Math.PI / 2, ALLY);
  for (let side = -1; side <= 1; side += 2) {
    const dx = Math.min(30, end.dist * .34);
    const x = end.dist * .6, y = side * radius;
    ctx.beginPath();
    ctx.moveTo(x - dx, y - 7 * side);
    ctx.quadraticCurveTo(x, y - side * 8, x, y);
    ctx.quadraticCurveTo(x - dx * .4, y, x - dx, y - 7 * side);
    ctx.fillStyle = ALLY;
    ctx.fill();
  }
  ctx.restore();
  arrow(ctx, pilot, end, GUIDE, 7);
  if (end.hit) disk(ctx, end.x, end.y, 11, INK, enemyColor(view), 3);
}

function echoGuides(ctx, world, pilot, angle) {
  const { decoyCount, decoySpeedMult } = getMechTier(pilot);
  const echoes = launchEchoes(pilot.x, pilot.y, angle, decoyCount, decoySpeedMult, pilot.id, pilot.team);
  // Only the opening arc. Targets may move or disappear after release.
  for (const echo of echoes) {
    ctx.beginPath();
    ctx.moveTo(echo.x, echo.y);
    for (let i = 0; i < 21; i++) {
      const target = steerEcho(world, echo, 1 / 30);
      ctx.lineTo(echo.x, echo.y);
      if (target && Math.hypot(target.x - echo.x, target.y - echo.y) <= HEAD_R * 2 - 3) break;
    }
    ctx.strokeStyle = INK + 'c4';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = '#87ffe7';
    ctx.lineWidth = 4;
    ctx.setLineDash([13, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    gem(ctx, echo.x, echo.y, 7, 11, '#66eecf', INK);
  }
}

export { exposedArcs };

function markCompanions(ctx, world, pilot, spec, guard) {
  const reach = spec.teamRadius;
  if (!(reach > 0)) return;
  if (spec.id === 'shield') {
    if (guard) markEdge(ctx, guard.x, guard.y, 37, 0, TAU, GUIDE);
    return;
  }
  for (const ally of world.mechs) {
    if (ally === pilot || ally.team !== pilot.team || ally.dead) continue;
    if (Math.hypot(ally.x - pilot.x, ally.y - pilot.y) <= reach) {
      markEdge(ctx, ally.x, ally.y, 32, 0, TAU, ALLY);
    }
  }
}

export function impactPreview(world, pilot, sk, spec, end) {
  const drum = sk.kind === 'pulse_slam' && pilot.landing?.skill.id === 'pulse_e';
  const points = [drum ? pilot.landing : hasLandingImpact(sk) ? end : pilot];
  if (sk.kind === 'shadow_blast') {
    // Activation consumes one's own echoes, newest first.
    for (let i = world.decoys.length - 1; i >= 0; i--) {
      if (world.decoys[i].owner === pilot.id) points.push(world.decoys[i]);
    }
  }
  const radius = spec.blastRadius;
  let strength = drum ? sk.landingPush : sk.push || 0;
  if (sk.kind === 'shadow_step') strength = 65;
  if (sk.id === 'pulse') strength = pulseStrength(pilot);
  if (sk.id === 'blaze') strength = 90;
  if (sk.id === 'greed' && radius) strength = SKILL_CONFIG.greedBlastPush;
  // A leap can land behind its target. The vacated takeoff point must
  // not stop a predicted push back towards where the caster used to be.
  const departing = drum || hasLandingImpact(sk) ? pilot : null;
  const pushes = [];
  if (strength) {
    for (const target of world.mechs) {
      if (target.team === pilot.team || isMechIntangible(target) || hiddenFrom(world, target, pilot.team)) continue;
      for (const point of points) {
        if (Math.hypot(target.x - point.x, target.y - point.y) > radius) continue;
        const pull = sk.kind === 'shadow_blast' && point !== pilot;
        const dest = predictKnockback(world, target, point, pull ? -strength : strength, radius, pilot.team, departing);
        if (dest) pushes.push({ target, dest });
        break;
      }
    }
  }
  const danger = spec.shape === 'dash' && landingDanger(world, pilot, end);
  return { points, pushes, radius, strength, danger };
}

function basicGuide(ctx, world, pilot, plan, view) {
  const { cfg, angle, range, radius, maxRange, wallPierce, empowered } = plan;
  const color = empowered ? '#f0c2ff' : GUIDE;
  if (!cfg.melee) {
    volley(ctx, world, pilot, { range: maxRange, color, wallPierce }, { radius, basic: true }, angle, view);
    return;
  }
  const arc = cfg.arcRad || 1.92;
  const walls = wallPierce ? [] : world.obstacles;
  ctx.beginPath();
  ctx.moveTo(pilot.x, pilot.y);
  for (let i = 0; i <= 32; i++) {
    const end = raycastWallHit(pilot.x, pilot.y, angle + (i / 32 - .5) * arc, range, walls);
    ctx.lineTo(end.x, end.y);
  }
  ctx.closePath();
  ctx.fillStyle = color + '29';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.stroke();
}

// The reticle and the pilot's gaze share one plan, including magnetic
// aim, a selected ally and a projected dive. Never aim twice per frame.
export function planAim(world, pilot, aim) {
  if (!pilot || pilot.dead || !aim || aim.cancelled) return null;
  if (aim.basic) return aim.basic;
  const sk = getHeroKit(pilot.heroIdx)[aim.slot];
  if (!sk) return null;
  const manual = aim.manual && Number.isFinite(aim.angle) ? aim.angle : null;
  return sk.aim ? planArt(world, pilot, aim.slot, manual, true, aim.distance)
    : planCast(world, pilot, sk, manual, aim.distance);
}

export function drawAimGuides(ctx, world, pilot, aim, plan = planAim(world, pilot, aim), view) {
  if (!pilot || pilot.dead || !Number.isInteger(aim?.slot)) return;
  if (aim.basic) {
    ctx.save();
    basicGuide(ctx, world, pilot, aim.basic, view);
    ctx.restore();
    return;
  }
  const sk = getHeroKit(pilot.heroIdx)[aim.slot];
  if (!sk) return;
  ctx.save();
  if (aim.cancelled) {
    const { x, y } = pilot;
    guideStroke(ctx, x - 17, y - 17, x + 17, y + 17, enemyColor(view), 6, 1);
    guideStroke(ctx, x - 17, y + 17, x + 17, y - 17, enemyColor(view), 6, 1);
    ctx.restore();
    return;
  }
  if (sk.aim) {
    drawArtGuide(ctx, world, pilot, plan, view);
    ctx.restore();
    return;
  }
  const spec = getSkillAimSpec(pilot, aim.slot, world);
  const { angle, prey, relay } = plan;
  markCompanions(ctx, world, pilot, spec, plan.guard);
  if (sk.kind === 'current') {
    waterGuide(ctx, world, pilot, angle, spec.range, sk.radius, view);
  } else if (sk.kind === 'hunting_cry') {
    outline(ctx, pilot, spec.range, ALLY, true);
    if (prey) {
      outline(ctx, prey, sk.radius, GUIDE, false);
      gem(ctx, prey.x, prey.y, 8, 12, GUIDE, INK);
    }
  } else if (sk.id === 'decoy') {
    echoGuides(ctx, world, pilot, angle);
  } else if (spec.shape === 'line' || spec.shape === 'cone') {
    volley(ctx, world, pilot, spec, sk, angle, view);
  } else {
    const dash = spec.shape === 'dash';
    const end = dash ? dashEnd(world, pilot, angle, plan.reach ?? spec.range, sk, true) : pilot;
    const { points, pushes, radius, strength, danger } = impactPreview(world, pilot, sk, spec, end);
    const supportive = ['team_shield', 'chorus', 'emp_screen'].includes(sk.kind) || ['greed', 'frenzy', 'shield'].includes(sk.id);
    if (supportive) outline(ctx, pilot, spec.teamRadius, ALLY, true);
    if (sk.kind === 'chorus') {
      if (relay) {
        const { via, ally } = relay;
        arrow(ctx, pilot, via, ALLY);
        arrow(ctx, via, ally, GUIDE);
        markEdge(ctx, ally.x, ally.y, 35, 0, TAU, GUIDE);
      }
    }
    if (sk.kind === 'mine_cluster') {
      const steps = fireSteps(world, pilot, sk, angle);
      const r = Math.round(sk.radius * getMechTier(pilot).scale);
      const dry = steps.filter(p => !isOnWater(world, p, null, pilot.team));
      if (dry.length) outlineEchoes(ctx, dry, r, '#ffa990');
      // One dotted downwind seam, not three competing range markers.
      if (world.weather?.condition === 'wind') for (const p of dry) {
        if (sparkGuide(ctx, world, p, r, pilot.team, SKILL_CONFIG.blazeArmTime)) break;
      }
      for (const p of dry) {
        const root = dryReeds(world, p, pilot.team);
        if (!root) continue;
        ctx.save();
        stand(ctx, root.x, root.y);
        polygon(ctx, [-14, -1, -16, -16, -9, -12, -2, -36, 11, -17,
          15, -23, 17, -7, 12, 3, 0, 8], '#f58632', INK, 3);
        polygon(ctx, [-7, 0, -1, -18, 8, -4, 6, 3, 0, 6], '#ffe8a1');
        ctx.restore();
      }
      for (const p of steps) if (!dry.includes(p)) drawEmber(ctx, p.x, p.y, 1, false, 0);
    }
    if (points.length > 1) outlineEchoes(ctx, points, radius);
    else if (radius && sk.kind !== 'mine_cluster') {
      outline(ctx, points[0], radius, sk.id === 'frost' ? ALLY : GUIDE, false);
    }
    if (dash) {
      const extended = sk.waterDashDist && Math.hypot(end.x - pilot.x, end.y - pilot.y) > sk.dashDist + 2;
      arrow(ctx, pilot, end, extended ? ALLY : GUIDE, 11, extended ? sk.dashDist : null);
      landingMarker(ctx, end, pilot.team, danger, view);
    }
    // The split stone shows where a charged landing could cut a waterway.
    if (sk.id === 'pulse_e' || (sk.id === 'pulse_q' && pilot.landing?.skill.id === 'pulse_e')) {
      const seam = seamAt(world, points[0], false);
      const tile = seam || jointAt(world, points[0]);
      if (seam || (tile && world.hasSight?.(pilot.team, tile) !== false)) {
        const { x, y } = tile;
        polygon(ctx, [x - 6, y - 21, x + 9, y - 21, x - 2, y - 2, x + 11, y - 2,
          x - 6, y + 23, x - 2, y + 5, x - 14, y + 5], '#fff2a3', INK, 3);
      }
    }
    markPushes(ctx, pushes, strength, pilot);
  }
  ctx.restore();
}
