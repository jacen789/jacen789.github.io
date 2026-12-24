import { HEAD_R, SKILL_CONFIG, getHeroKit } from '../core/constants.js';
import { raycastWallHit } from '../core/math.js';
import { getMechTier } from '../core/roster.js';
import {
  currentEnd, findAutoAimAngle, fireSteps, getSkillAimSpec, huntingPoint, isMechIntangible,
  launchEchoes, salvoTarget, shotEnd, songRelay, steerEcho, tacticalDirection, volleyPath,
} from '../core/skill-targeting.js';
import { GROUND_SCALE, dashEnd, hasLandingImpact, predictKnockback, pulseStrength, viewSign } from '../core/valley.js';
import { ALLY, ENEMY, INK, SELF, TAU, beam, disk, exposedArcs, gem, polygon } from './space.js';

function arrow(ctx, start, end, color, width = 7, dryReach = null) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const d = Math.hypot(dx, dy);
  if (d < 10) return;
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(Math.atan2(dy, dx));
  const extra = dryReach != null;
  const tip = Math.min(d * .6, 20, extra ? Math.max(8, d - dryReach) : Infinity);
  const tail = Math.min(26, d * .29);
  beam(ctx, tail, 0, d - tip * .5, 0, INK, width + 3, .8);
  beam(ctx, tail, 0, d - tip * .5, 0, color, width, 1);
  if (extra) {
    beam(ctx, tail, 0, dryReach, 0, SELF, width, 1);
    beam(ctx, dryReach, -9, dryReach, 9, INK, 6, 1);
    beam(ctx, dryReach, -8, dryReach, 8, SELF, 3, 1);
  }
  polygon(ctx, [d - tip, -.56 * tip, d, 0, d - tip, .56 * tip, d - tip * .74, 0], color, INK, 1.8);
  ctx.restore();
}

function volley(ctx, world, pilot, spec, sk, angle) {
  const tier = getMechTier(pilot);
  const fish = spec.id === 'barrage_q' || spec.id === 'barrage';
  const count = fish ? tier.barrageCount || SKILL_CONFIG.barrageCount : sk.count || 1;
  let focusVisible = false;
  for (let i = 0; i < count; i++) {
    const start = volleyPath(world, pilot, sk, angle, i, count);
    const end = shotEnd(world, start, start.angle, spec.range, sk.radius || SKILL_CONFIG.barrageRadius,
      spec.wallPierce, sk.id === 'sniper' ? 16 : 12);
    if (sk.focus && i === Math.floor(count / 2)) focusVisible = end.dist >= sk.focus;
    beam(ctx, start.x, start.y, end.x, end.y, spec.color, count === 1 ? 14 : sk.focus ? 5 : 7, .8);
    if (end.hit) {
      disk(ctx, end.x, end.y, 10, INK, ENEMY, 3);
      beam(ctx, end.x - 5, end.y + 5, end.x + 5, end.y - 5, ENEMY, 4, 1);
    } else if (!sk.focus) gem(ctx, end.x, end.y, 5, 9, SELF);
  }
  if (focusVisible) {
    const x = pilot.x + Math.cos(angle) * sk.focus;
    const y = pilot.y + Math.sin(angle) * sk.focus;
    disk(ctx, x, y, sk.radius + HEAD_R, '#ffcf5e32', INK, 6);
    disk(ctx, x, y, sk.radius + HEAD_R, null, SELF, 3);
    gem(ctx, x, y, 7, 12, '#ffe792', INK);
  }
}

function waterGuide(ctx, world, pilot, angle, range, radius) {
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
  ctx.lineWidth = 4;
  ctx.strokeStyle = ALLY;
  ctx.stroke();
  ctx.restore();
  arrow(ctx, pilot, end, SELF, 7);
  if (end.hit) disk(ctx, end.x, end.y, 11, INK, ENEMY, 3);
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

function outline(ctx, center, radius, color, supporting) {
  if (supporting) ctx.setLineDash([10, 11]);
  disk(ctx, center.x, center.y, radius, supporting ? null : '#ffdc5712', '#102c37a6', supporting ? 3.8 : 5.4);
  disk(ctx, center.x, center.y, radius, null, color, supporting ? 2.2 : 3.4);
  ctx.setLineDash([]);
}

export { exposedArcs };

function outlineEchoes(ctx, points, radius, color = '#eed7ff') {
  ctx.beginPath();
  for (const p of points) {
    ctx.moveTo(p.x + radius, p.y);
    ctx.arc(p.x, p.y, radius, 0, TAU);
  }
  ctx.fillStyle = color + '20';
  ctx.fill();
  ctx.beginPath();
  points.forEach((point, i) => {
    for (const [start, end] of exposedArcs(points, i, radius)) {
      ctx.moveTo(point.x + radius * Math.cos(start), point.y + radius * Math.sin(start));
      ctx.arc(point.x, point.y, radius, start, end);
    }
  });
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK + 'bf';
  ctx.stroke();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = color;
  ctx.stroke();
  for (const point of points) gem(ctx, point.x, point.y, 7, 11, color, INK);
}

function markCompanions(ctx, world, pilot, spec) {
  const single = spec.id === 'shield';
  const reach = spec.teamRadius;
  if (!(reach > 0)) return;
  let closest = null, best = Infinity;
  for (const ally of world.mechs) {
    if (ally === pilot || ally.team !== pilot.team || ally.dead) continue;
    const distance = Math.hypot(ally.x - pilot.x, ally.y - pilot.y);
    if (distance > reach) continue;
    if (!single) disk(ctx, ally.x, ally.y, 32, '#6efaf62a', ALLY, 3);
    else if (distance < best) { closest = ally; best = distance; }
  }
  if (closest) disk(ctx, closest.x, closest.y, 32, '#6efaf62a', ALLY, 3);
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
  const departing = hasLandingImpact(sk) ? pilot : null;
  const pushes = [];
  if (strength) {
    for (const target of world.mechs) {
      if (target.team === pilot.team || isMechIntangible(target) || world.isMechStealthedFrom?.(target, pilot.team)) continue;
      for (const point of points) {
        if (Math.hypot(target.x - point.x, target.y - point.y) > radius) continue;
        const pull = sk.kind === 'shadow_blast' && point !== pilot;
        const dest = predictKnockback(world, target, point, pull ? -strength : strength, radius, pilot.team, departing);
        if (dest) pushes.push({ target, dest });
        break;
      }
    }
  }
  // Mark entry into range, not a guaranteed hit. A minion may still tank.
  const inReach = s => s.team !== pilot.team && !s.destroyed &&
    Math.hypot(end.x - s.x, end.y - s.y) <= (s.attackRange ?? s.r);
  const danger = spec.shape === 'dash' && Boolean(world.structures?.some(inReach) || world.fountains?.some(inReach));
  return { points, pushes, radius, strength, danger };
}

function landingMarker(ctx, end, team, danger) {
  if (!danger) {
    disk(ctx, end.x, end.y, 24, '#08203268', SELF, 2.5);
    gem(ctx, end.x, end.y, 8, 14, SELF, INK);
    return;
  }
  ctx.save();
  ctx.translate(end.x, end.y);
  const sign = viewSign(team);
  ctx.scale(sign, sign / GROUND_SCALE);
  polygon(ctx, [0, -23, 22, 15, -22, 15], '#671e24', '#fff2be', 2.6);
  polygon(ctx, [0, -18, 18, 13, -18, 13], '#ce3426', ENEMY, 2);
  ctx.fillStyle = '#fffde8';
  ctx.fillRect(-2.5, -8, 5, 11);
  disk(ctx, 0, 8, 2.7, '#fffde8');
  ctx.restore();
}

function basicGuide(ctx, world, pilot, plan) {
  const { cfg, angle, range, radius, maxRange, wallPierce, empowered } = plan;
  const color = empowered ? '#ffae53' : SELF;
  if (!cfg.melee) {
    volley(ctx, world, pilot, { range: maxRange, color, wallPierce }, { radius, basic: true }, angle);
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

export function drawAimGuides(ctx, world, pilot, aim) {
  if (!pilot || pilot.dead || !Number.isInteger(aim?.slot)) return;
  if (aim.basic) {
    ctx.save();
    basicGuide(ctx, world, pilot, aim.basic);
    ctx.restore();
    return;
  }
  const sk = getHeroKit(pilot.heroIdx)[aim.slot];
  const spec = getSkillAimSpec(pilot, aim.slot, world);
  if (!sk) return;
  ctx.save();
  if (aim.cancelled) {
    disk(ctx, pilot.x, pilot.y, 45, '#d23e4933', ENEMY, 4);
    ctx.restore();
    return;
  }
  const manual = aim.manual && Number.isFinite(aim.angle) ? aim.angle : null;
  let angle;
  if (aim.slot < 2) angle = tacticalDirection(world, pilot, sk, manual);
  else if (manual != null) angle = manual;
  else if (sk.id === 'sniper' || sk.id === 'barrage') {
    const target = salvoTarget(world, pilot, spec.range, sk.id === 'sniper');
    angle = target ? Math.atan2(target.y - pilot.y, target.x - pilot.x) : pilot.angle || 0;
  } else angle = findAutoAimAngle(world, pilot, spec.range);
  markCompanions(ctx, world, pilot, spec);
  if (sk.kind === 'current') {
    waterGuide(ctx, world, pilot, angle, spec.range, sk.radius);
  } else if (sk.kind === 'hunting_cry') {
    const prey = huntingPoint(world, pilot, spec.range, sk);
    outline(ctx, pilot, spec.range, ALLY, true);
    if (prey) {
      outline(ctx, prey, sk.radius, SELF, false);
      gem(ctx, prey.x, prey.y, 8, 12, SELF, INK);
    }
  } else if (sk.id === 'decoy') {
    echoGuides(ctx, world, pilot, angle);
  } else if (spec.shape === 'line' || spec.shape === 'cone') {
    volley(ctx, world, pilot, spec, sk, angle);
  } else {
    const dash = spec.shape === 'dash';
    const end = dash ? dashEnd(world, pilot, angle, spec.range, sk, true) : pilot;
    const { points, pushes, radius, strength, danger } = impactPreview(world, pilot, sk, spec, end);
    const supportive = ['team_shield', 'chorus', 'emp_screen'].includes(sk.kind) || ['greed', 'frenzy', 'shield'].includes(sk.id);
    if (supportive) outline(ctx, pilot, spec.teamRadius, ALLY, true);
    if (sk.kind === 'chorus') {
      const relay = songRelay(world, pilot, spec.teamRadius);
      if (relay) {
        const { via, ally } = relay;
        arrow(ctx, pilot, via, ALLY);
        arrow(ctx, via, ally, SELF);
        disk(ctx, ally.x, ally.y, 35, '#fff5a824', SELF, 3);
      }
    }
    if (sk.kind === 'mine_cluster') {
      const steps = fireSteps(world, pilot, sk, angle);
      const r = Math.round(sk.radius * getMechTier(pilot).scale);
      outlineEchoes(ctx, steps, r, '#ffb450');
    }
    if (points.length > 1) outlineEchoes(ctx, points, radius);
    else if (radius && sk.kind !== 'mine_cluster') {
      outline(ctx, points[0], radius, sk.id === 'frost' ? ALLY : SELF, false);
    }
    if (dash) {
      const extended = sk.waterDashDist && Math.hypot(end.x - pilot.x, end.y - pilot.y) > sk.dashDist + 2;
      arrow(ctx, pilot, end, extended ? ALLY : SELF, 11, extended ? sk.dashDist : null);
      landingMarker(ctx, end, pilot.team, danger);
    }
    for (const { target, dest } of pushes) {
      const extra = dest.wet && Math.hypot(dest.x - target.x, dest.y - target.y) > strength + 2;
      const color = extra ? '#5efff8' : SELF;
      disk(ctx, target.x, target.y, 28, null, color, 3);
      arrow(ctx, target, dest, color, 8, extra ? strength : null);
    }
  }
  ctx.restore();
}
