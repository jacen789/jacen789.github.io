import { inBloomLight } from '../core/landmarks.js';
import { FORD, exposedPieces } from '../core/stone-ford.js';
import { publicMark } from '../core/combat-status.js';
import { RIVER_BANKS, isInRiver, ENEMY_ABILITY_TIMING, FANG_REACH, HERO_ROSTER, SKILL_CONFIG, WORLD_W, WORLD_H } from '../core/constants.js';
import { beastMotion, foxMotion, isAirborne, spriteBearing, visibleCastTime } from '../core/beast-motion.js';
import { blastWarning } from '../core/skill-targeting.js';
import { getMechTier, teamPalette } from '../core/roster.js';
import { GROUND_SCALE, RISE_SCALE, getFrostRadius, isOnWater } from '../core/valley.js';
import { feather, leaves } from './impacts.js';
import { drawNameplate, extendPlate, plateAt, plateContrast, reserveEffect, reserveLevel } from './nameplate.js';
import { activeImpact, IMPACT, IMPACT_SECONDS } from '../core/pilot-impact.js';
import { brush, discharge, ease, fade, fleck } from './pigment.js';
import { drawFigure, drawSunShadow } from './sprites.js';
import { ridgeCover } from './terrain-cover.js';
import { enemyColor, INK, SELF, GUIDE, TAU, markEdge, drawFang, gem, halo, polygon, stand, telegraph } from './space.js';

const sizes = [
  1, 1, 1.12, .97, 1.03, 1.05, 1.16, .95, 1, 1.04,
  1.03, 1.07, 1.12, 1, 1.12, 1.07, 1.09, 1.06, 1, 1.01,
];

let river;
// Looking down at a reflection reverses the depth component of the
// original camera. A simple flipped copy would show the wrong flank.
function reflect(ctx, actor, view) {
  if (typeof Path2D === 'undefined' || actor.height > 94 || view.crowded) return;
  const { target: m, height, angle, pose, size } = actor;
  if (!isInRiver(m.x, m.y)) return;
  if (!river) {
    river = new Path2D();
    for (const p of RIVER_BANKS) river.lineTo(p.x, p.y);
    river.closePath();
  }
  ctx.save();
  ctx.clip(river);
  const side = m.x < WORLD_W / 2 ? 1 : -1;
  if (view.world.weather &&
      Math.abs((side > 0 ? m.x : WORLD_W - m.x) - FORD.x) < 250 &&
      Math.abs((side > 0 ? m.y : WORLD_H - m.y) - FORD.y) < 250) {
    for (const rim of exposedPieces(view.world, side)) {
      if (!rim.length) continue;
      ctx.beginPath();
      ctx.rect(0, 0, WORLD_W, WORLD_H);
      ctx.moveTo(rim[0].x, rim[0].y);
      for (const point of rim) ctx.lineTo(point.x, point.y);
      ctx.closePath();
      ctx.clip('evenodd');
    }
  }
  stand(ctx, m.x, m.y, -height);
  ctx.scale(1, -1);
  ctx.globalAlpha = (m.ghostTimer > 0 ? .09 : .23) * (1 - height / 106);
  drawFigure(ctx, m.heroIdx, -(actor.spriteAngle ?? angle), pose, size, -actor.turn, actor.lean);
  ctx.restore();
}

// Only the patch of ground a player is about to cross needs a ruler.
// Always measure in the ground plane; both teams see the same radius.
function showNearEdge(ctx, unit, subject, radius, color) {
  if (!subject || subject === unit || subject.dead) return;
  const dx = subject.x - unit.x, dy = subject.y - unit.y;
  const gap = Math.abs(Math.hypot(dx, dy) - radius);
  if (gap > 76) return;
  ctx.save();
  ctx.translate(unit.x, unit.y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.globalAlpha *= Math.min(1, (76 - gap) / 38);
  const span = Math.min(.34, 66 / radius);
  markEdge(ctx, 0, 0, radius, -span, span, color, color !== GUIDE);
  ctx.restore();
}

function drawRain(ctx, unit, hostile, view) {
  const { time, reduced, crowded } = view;
  const { x, y } = unit;
  const radius = getFrostRadius(unit);
  ctx.save();
  halo(ctx, x, y, radius, radius, '#126e94', .4);
  ctx.translate(x, y);
  const count = reduced ? 11 : crowded ? 16 : 36;
  // Droplets accelerate into little broken ripples. Stagger both phases
  // and lengths so the downpour never turns into rows of white slashes.
  for (let i = 0; i < count; i++) {
    const d = radius * Math.sqrt((i + .5) / count);
    const a = i * 2.39996;
    const u = Math.cos(a) * d, v = Math.sin(a) * d;
    const t = ((reduced ? 0 : time * (1.6 + .23 * (i % 3))) + i * .407) % 1;
    if (t < .65) {
      const fall = t / .65;
      const h = (1 - fall * fall) * 97;
      const length = 4 + fall * (8 + i % 5 * 2);
      const wind = .2 + Math.sin(a * 3) * .11;
      ctx.globalAlpha = (.27 + .68 * fall) * (crowded ? .76 : 1);
      fleck(ctx, u + h * wind, v - h, -length * wind, length, .26, '#cbffff');
    } else {
      const spread = (t - .65) / .35;
      const r = 3 + ease(spread) * 16;
      ctx.globalAlpha = .94 * fade(1 - spread);
      ctx.beginPath();
      ctx.moveTo(u - r, v - 1);
      ctx.quadraticCurveTo(u, v + 7, u + r, v - 2);
      ctx.quadraticCurveTo(u, v + 1, u - r, v - 1);
      ctx.fillStyle = '#d2fbfb';
      ctx.fill();
      if (!crowded) fleck(ctx, u + 4, v - r * .61, -1.5, 6, .8, '#a0f3ff');
    }
  }
  ctx.restore();
  if (!view.clean && hostile) showNearEdge(ctx, unit, view.local, radius, enemyColor(view));
}

function drawSong(ctx, m, view, companion) {
  const tier = getMechTier(m);
  const radius = tier.greedAuraRadius || Math.round(SKILL_CONFIG.greedAuraRadius * tier.scale);
  const t = view.reduced ? .62 : (view.time * .82) % 1;
  let recipients = 0;
  for (const ally of view.visible || []) {
    if (ally === m || ally.team !== m.team || ally.dead) continue;
    if (!view.clean && (m === view.local || ally === view.local)) showNearEdge(ctx, m, ally, radius, GUIDE);
    const dx = ally.x - m.x, dy = ally.y - m.y;
    if (dx * dx + dy * dy > radius * radius || (companion && ally !== view.local)) continue;
    recipients++;
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.globalAlpha *= companion ? .65 : .97;
    const n = view.reduced || view.crowded ? 1 : dx * dx + dy * dy > 30000 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const u = (t + i / n) % 1;
      ctx.save();
      ctx.translate(dx * u, dy * u - 14 - 37 * 4 * u * (1 - u));
      ctx.rotate(Math.atan2(dy - 148 * (1 - 2 * u), dx) + 1.3);
      ctx.scale(.85, .85);
      ctx.globalAlpha *= fade(u * 6) * fade((1 - u) * 6);
      leaves(ctx, '#ffd34c');
      ctx.restore();
    }
    ctx.restore();
  }
  if (!recipients && !companion) {
    ctx.save();
    ctx.translate(m.x - 37, m.y - 22 - t * 36);
    ctx.rotate(-.5 + t);
    leaves(ctx, '#ffbf3f');
    ctx.restore();
  }
}

const PLUMES = ['#ffc93d', '#f65862', '#69f4b2', '#59d1ff', '#cb97fc'];

function danceFeathers(ctx, m, view, companion) {
  const hostile = m.team !== view.team;
  const radius = SKILL_CONFIG.frenzyZapRadius;
  if (!view.clean && hostile) showNearEdge(ctx, m, view.local, radius, enemyColor(view));
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.rotate(m.lastSpeed > 8 ? m.strideAngle ?? m.angle : m.angle);
  const count = companion || view.reduced ? 3 : 5;
  for (let i = 0; i < count; i++) {
    const phase = ((view.reduced ? 0 : view.time) + i * .37) % 1;
    ctx.save();
    ctx.rotate((i - (count - 1) * .5) * .4 + .11 * Math.sin(phase * TAU));
    ctx.translate(-39 - phase * 54, 8 * Math.sin(phase * TAU));
    ctx.globalAlpha *= fade((1 - phase) * 2) * (view.reduced ? 1 : ease(phase * 7));
    ctx.scale(.65, .55);
    feather(ctx, PLUMES[i]);
    ctx.restore();
  }
  ctx.restore();
}

export function drawDomains(ctx, m, view) {
  const enemy = m.team !== view.team;
  const companion = view.crowded && !enemy && m !== view.local;
  if (m.frostTimer > 0) drawRain(ctx, m, enemy, view);
  if (m.greedTimer > 0) drawSong(ctx, m, view, companion);
  if (m.frenzyTimer > 0) danceFeathers(ctx, m, view, companion);
}

export function drawWarnings(ctx, m, view) {
  const enemy = m.team !== view.team;
  if (m.landing && m.dashTimer > 0) {
    const { x, y, radius } = m.landing;
    telegraph(ctx, x, y, radius, enemy, 1 - m.dashTimer / m.dashMaxTimer, m === view.local, m.landing.charged, view);
  }
  if (!enemy) return;
  const warning = blastWarning(m);
  if (warning) telegraph(ctx, m.x, m.y, warning.radius, true, 1 - warning.time / ENEMY_ABILITY_TIMING.windup, false, false, view);
}

export function drawFootprint(ctx, actor, view) {
  const { target: m, height, self, angle, size } = actor;
  const { x, y } = m;
  const shadow = 54 * size * (1 - Math.min(.4, height / 220));
  const wet = isOnWater(view.world, m);
  // The soldiers themselves turn gold inside the escort. Only mark
  // the boundary at the ally that is about to enter or leave it.
  if (!view.clean && self && m.overlordBuffTimer > 0) {
    let near, gap = 76;
    for (const u of view.world.minions || []) {
      if (!u.alive || u.team !== m.team) continue;
      const d = Math.abs(Math.hypot(u.x - x, u.y - y) - FANG_REACH);
      if (d < gap) { near = u; gap = d; }
    }
    if (near) showNearEdge(ctx, m, near, FANG_REACH, GUIDE);
  }
  ctx.save();
  if (wet) reflect(ctx, actor, view);
  ctx.translate(x, y);
  // At low frame rates a grounded neighbour needs only the contact
  // shadow below. Keep the pilot and every landing fully projected.
  if (self || height > 0 || !view.crowded || view.detail !== false || view.cinema) {
    drawSunShadow(ctx, m.heroIdx, actor.spriteAngle ?? angle, actor.pose, size, height, actor.turn);
  }
  halo(ctx, 0, 1, shadow * .84, shadow * .63, '#062126', .8 / (1 + height / 24));
  // A moving beast already draws a wake. In a crowd keep both
  // ripples and wake on the pilot, just one water cue on each neighbour.
  const wake = m.lastSpeed > 8 && height < 30 && (wet || m.hasteTimer > 0 || m.redBuffTimer > 0);
  if (wet && (!view.crowded || self || !wake) && height < 1 && !isAirborne(m) && !(m.ghostTimer > 0)) {
    const wave = view.reduced ? .39 : (view.time * 1.9 + m.heroIdx * .25) % 1;
    const r = 23 + 27 * wave;
    ctx.save();
    ctx.rotate(m.lastSpeed > 8 ? actor.movement : angle);
    ctx.globalAlpha *= .9 * (1 - wave);
    for (let side = -1; side <= 1; side += 2) {
      const y = side * r;
      ctx.beginPath();
      ctx.moveTo(r * .79, y * .38);
      ctx.quadraticCurveTo(4, y * 1.38, -r * .93, y * .95);
      ctx.quadraticCurveTo(5, y * 1.16, r * .79, y * .38);
      ctx.fillStyle = '#e2fcff';
      ctx.fill();
    }
    ctx.restore();
  }
  if (view.highContrast && m.team !== view.team) {
    // Two keyed cuts on each flank. The small map keeps its double
    // outline, but the body and the space in front stay unobstructed.
    const color = enemyColor(view);
    for (let side = -1; side <= 1; side += 2) {
      ctx.save();
      ctx.scale(side * size, size);
      ctx.beginPath();
      ctx.moveTo(38, 23);
      ctx.lineTo(47, 5);
      ctx.moveTo(48, 23);
      ctx.lineTo(57, 5);
      ctx.strokeStyle = '#29180a';
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }
  }
  // Only a pilot sees their own charged step. Put both glints on the
  // same side of the heel so they cannot frame the body with the armour.
  if (!view.clean && self) {
    const beat = activeImpact(view.world, m) & 7;
    if (beat || m.attackCombo >= 2 || m.spellbladeTimer > 0) {
      const kick = beat && !view.reduced ? (beat >= IMPACT.HEAVY ? 11 : 6) *
        Math.max(0, 1 - (view.world.simTime - m.impactAt) / IMPACT_SECONDS) : 0;
      const ink = beat ? (beat === IMPACT.AID ? '#98ffe1' : '#fffef0') : '#fff69a';
      const h = (view.crowded ? 35 : 30) * size;
      const x = -16 * size - kick;
      polygon(ctx, [x - 18, h + 3, x + 6, h - 5, x - 2, h + 2], ink, INK, 1.6);
      polygon(ctx, [x - 10, h + 10, x + 7, h + 3, x + 1, h + 9], ink, INK, 1.3);
    }
  }
  const armed = m.tailReadyTimer > 0;
  if (m.ownSkill === 'coil' && (armed || m.coilRest > .08) && !(m.attackAnimTimer > 0)) {
    ctx.save();
    ctx.rotate(angle);
    // The curl starts dark and grows from the back paw. A rounded
    // network sample must never invent a lit hook before range changes.
    const winding = armed ? 1 : view.reduced ? .63 : Math.min(.95, m.coilRest * 2);
    const hook = armed && !view.reduced ? Math.sin(view.time * 4.6) * 6 : 0;
    ctx.scale(size * (.7 + winding * .3), size * (.52 + winding * .48));
    ctx.beginPath();
    ctx.moveTo(-18, 0);
    ctx.bezierCurveTo(-92, -60, -90, 75, 13 + hook, 48);
    ctx.bezierCurveTo(-73, 57, -72, -47, -25, 16);
    ctx.fillStyle = armed ? '#efadff' : '#766088';
    ctx.fill();
    ctx.strokeStyle = armed ? '#502749' : '#382842';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.translate(12 + hook, 48);
    if (armed) polygon(ctx, [-16, -3, -3, -7, 12, -16, 10, -5, 23, -7, 9, 5, -6, 5], '#fff0a7', '#5a2b64', 3);
    else gem(ctx, 0, 0, 8, 5, '#c69f82', '#322846');
    ctx.restore();
  }
  // The foot marker and wake belong to the stride. The head and the
  // aiming guide can point in a completely different direction.
  const stride = self && !view.clean && m.lastSpeed > 8;
  if (wake || stride) ctx.rotate(m.lastSpeed > 8 ? actor.movement : angle + actor.turn * Math.PI / 4);
  if (wake) {
    for (let sign = -1; sign <= 1; sign += 2) {
      const color = wet ? '#acfdf6' : '#fed66b';
      if (view.crowded) fleck(ctx, -24, sign * 14, 17, -sign * 7, .51, color);
      else brush(ctx, -3, sign * 10, 63, -sign * 24, color, .68);
    }
  }
  if (stride) polygon(ctx, [41, -6, 53, 0, 41, 6, 44, 0], SELF, '#543419');
  ctx.restore();
}

function facingFor(target, view, scale) {
  if (!view.facing || view.reduced) return;
  const actor = target.worldActor ?? target;
  let state = view.facing.get(actor);
  if (!state) {
    state = {};
    view.facing.set(actor, state);
  }
  state.scale = scale;
  return state;
}

// Change weight about the planted feet between the authored poses.
// The action's own timer also runs in guests and slow-motion playback.
// A pounce or held aim already has a trajectory and gets no extra kick.
function shoulderBeat(m, cast, angle) {
  const left = cast || m.attackAnimTimer;
  if (!(left > 0)) return 0;
  const windup = cast ? .22 : .16;
  const u = 1 - left / windup;
  if (u <= 0) return 0;
  const gather = cast ? -.022 * Math.sin(Math.PI * Math.min(1, u * 3.1)) : 0;
  const hit = fade((u - (cast ? .11 : 0)) * 3.9) * fade((1 - u) * 1.7);
  return Math.cos(angle) * (gather + (cast ? .086 : .068) * hit);
}

export function heroActor(target, view) {
  const self = target === view.local;
  const enemy = target.team !== view.team;
  const tier = getMechTier(target);
  const size = (sizes[target.heroIdx] || 1) * (self ? 1.18 : 1) * (1 + tier.evoStage * .03);
  const concealed = !enemy && view.world.isMechStealthedFrom(target, 1 - view.team);
  // Each side fields at most one of a given beast. The guest renders
  // flight from a short-lived cue without altering position prediction.
  const flight = !target.motionSynced && view.world.duelMode && view.world.castFlares.find(f =>
    f.kind === 'landing' && f.team === target.team && f.heroIdx === target.heroIdx);
  const facing = facingFor(target, view, size);
  const charging = target.ownSkill === 'sniper' && view.world.swoops?.some(beam =>
    beam.ownerTeam === target.team && !beam.fired && beam.windup > 0);
  const motion = beastMotion(target, view.time, flight, facing, self ? view.preview : null, view.now, charging, view.reduced);
  const lift = view.world.practice?.weather?.lift;
  if (lift > 0 && target.ownSkill === 'pulse') {
    // The wind-up is a visible commitment, not a second invulnerable jump.
    motion.pose = lift > .25 ? 8 : 9;
    motion.height += Math.min(1, (1.25 - lift) * 3, lift * 6) * 31;
  }
  const cast = visibleCastTime(target);
  const released = target.dashTimer > 0 || cast > .067 || target.attackAnimTimer > .04;
  const lean = view.reduced || charging || flight || target.dashTimer > 0 || target.pulsePushTime > 0 ?
    0 : shoulderBeat(target, cast, motion.angle);
  const spriteAngle = spriteBearing(motion, facing, released);
  const feet = size * 68 - motion.height * RISE_SCALE / GROUND_SCALE;
  const cover = ridgeCover(target.x, target.y, view, size * 76, feet);
  return { target, self, enemy, size, tier, concealed, cover, ...motion, spriteAngle, lean };
}

// Thin, overlapping scales hang from one shoulder. A pale open
// scale means temporary protection, solid scales count real charges.
function shield(ctx, m, col) {
  const guarded = m.shieldTimer > 0;
  const shell = guarded && m.ownSkill === 'shield';
  const rim = shell ? '#ffdb70' : col;
  const n = guarded ? Math.max(1, Math.min(3, m.shieldCharges || 1)) : 1;
  ctx.save();
  ctx.translate(34, -3);
  ctx.rotate(.2);
  for (let i = n - 1; i >= 0; i--) {
    const x = i * 7, y = -i * 9;
    ctx.beginPath();
    ctx.moveTo(x - 10, y - 9);
    ctx.lineTo(x, y - 6);
    ctx.lineTo(x + 10, y - 9);
    ctx.quadraticCurveTo(x + 10, y + 6, x, y + 11);
    ctx.quadraticCurveTo(x - 10, y + 6, x - 10, y - 9);
    ctx.fillStyle = shell ? '#7c471b' : guarded ? '#153846' : '#19334380';
    ctx.fill();
    ctx.strokeStyle = '#112633d9';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = rim;
    ctx.lineWidth = 2.3;
    ctx.stroke();
    if (guarded) polygon(ctx, [x - 6, y - 4, x, y - 2, x + 6, y - 4, x, y + 6], rim);
  }
  ctx.restore();
}

function enchantment(ctx, m, t, quiet) {
  const ice = m.voltStunTimer > 0;
  const blade = m.spellbladeTimer > 0;
  if (!blade && !ice) return;
  // Slow is a movement cue. Keep the shards down around the feet and
  // away from the face, the shield counter and the next incoming bolt.
  if (ice) {
    for (const sign of [-1, 1]) {
      gem(ctx, sign * 32, 4, 3.4, 8, '#a7e8ff', '#eaffff');
      if (!quiet) gem(ctx, sign * 24, 9, 2.5, 5, '#74c9fc', '#c4f6ff');
    }
    return;
  }
  const reach = quiet ? 8 : 8 + 6 * Math.sin(t * 5);
  polygon(ctx, [21, 8, 37, -reach, 34, -3, 48, -9, 27, 12], '#ffde80', '#773607', 1.7);
}

export function drawHero(ctx, actor, view) {
  if (actor.cover) {
    ctx.save();
    ctx.clip(actor.cover.behind);
    paintFigure(ctx, actor, view, (actor.opacity ?? 1) * (actor.self ? .5 : .14));
    ctx.restore();
    ctx.save();
    ctx.clip(actor.cover.clear, 'evenodd');
  }
  paintFigure(ctx, actor, view, actor.opacity ?? 1);
  if (actor.cover) ctx.restore();
}

// Three roof tiles rise from each side of the spring sigil. Their
// height is tied to the host clock, including for a late observer.
function callingSpring(ctx, m, reduced) {
  const t = 1 - m.recallTimer / SKILL_CONFIG.recallSeconds;
  halo(ctx, 0, -17, 47, 54, '#48d9db', .24 + t * .36);
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const p = reduced ? (i + 1) / 4 : (t * 1.6 + i / 3) % 1;
      const x = sign * (34 + Math.sin(p * Math.PI) * 9), y = 4 - p * 72;
      polygon(ctx, [x - 4, y, x, y - 9, x + 4, y, x, y + 3], '#b8fff6', '#1d7283', 1.3);
    }
  }
}

function paintFigure(ctx, actor, view, opacity) {
  const { target: m, height, angle, pose, self, concealed, size } = actor;
  ctx.save();
  ctx.globalAlpha = opacity;
  stand(ctx, m.x, m.y, height);
  ctx.scale(size, size);
  if (m.recallTimer > 0) callingSpring(ctx, m, view.reduced);
  if (m.landing?.charged) {
    halo(ctx, 0, -16, 64, 69, '#a284ff', .94);
    for (let side = -1; side <= 1; side += 2) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.translate(29, -4);
      ctx.rotate(-1.31);
      discharge(ctx, 47, 8, 3, true);
      ctx.restore();
    }
  }
  const ghost = m.ghostTimer > 0;
  if (ghost) {
    halo(ctx, 0, -21, 58, 46, '#59ddff', .63);
    ctx.globalAlpha *= self ? .75 : .56;
  } else if (concealed) ctx.globalAlpha *= self ? .87 : .73;
  drawFigure(ctx, m.heroIdx, actor.spriteAngle ?? angle, pose, 1, actor.turn, actor.lean);
  ctx.globalAlpha = opacity;
  if (m.shieldTimer > 0 || m.spawnProtectTimer > 0 || m.shellGuardTimer > 0) shield(ctx, m, teamPalette(m.team, view.team, view.highContrast).light);
  if (m.hitFlashTimer > 0 && !view.reduced) halo(ctx, 0, -24, 42, 37, '#ffbd8b', Math.min(.7, m.hitFlashTimer * 3));
  enchantment(ctx, m, view.time, view.reduced || (view.crowded && !self));
  if (m.graceTimer > 0) {
    // Forked back horns are distinct from a breakable shield.
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.scale(sign, 1);
      halo(ctx, 41, -32, 29, 48, '#ffb338', .68);
      polygon(ctx, [23, 3, 35, -14, 33, -42, 41, -33, 47, -58, 52, -38, 45, -16, 56, -23, 44, -7],
        '#fff0a0', '#8e530f', 2);
      ctx.restore();
    }
    gem(ctx, 0, -52, 5, 8, '#fffbc0', '#b86b16');
  }
  if (m.overlordBuffTimer > 0) drawFang(ctx, 46, -22, .56);
  ctx.restore();
}

export function drawFoxShadow(ctx, dc, view) {
  halo(ctx, dc.x, dc.y, 37, 28, dc.team === view.team ? '#42ffcf' : enemyColor(view, '#f3757c'), .75);
}

export function drawFoxSpirit(ctx, dc, view) {
  ctx.save();
  stand(ctx, dc.x, dc.y, 7);
  ctx.globalAlpha = .64 * Math.min(1, dc.life * 4);
  const size = .78;
  const { angle, pose } = foxMotion(dc, view.time, facingFor(dc, view, size));
  drawFigure(ctx, 7, angle, pose, size);
  gem(ctx, 0, -56, 5, 10, teamPalette(dc.team, view.team, view.highContrast).color);
  ctx.restore();
}

export function drawAfterimages(ctx, w, view) {
  if (view.reduced || view.crowded) return;
  for (const echo of w.afterimages) {
    if (echo.life > echo.maxLife * .76 || !view.inView(echo.x, echo.y)) continue;
    if (echo.team !== view.team && !view.visible.some(m => m.id === echo.owner)) continue;
    ctx.save();
    const feet = 68 - (echo.height || 0) * RISE_SCALE / GROUND_SCALE;
    const cover = ridgeCover(echo.x, echo.y, view, 76, feet);
    if (cover) ctx.clip(cover.clear, 'evenodd');
    stand(ctx, echo.x, echo.y, echo.height);
    const u = echo.life / echo.maxLife;
    ctx.globalAlpha *= .12 * fade(u / .69) * fade((.76 - u) * 6);
    drawFigure(ctx, echo.heroIdx, echo.angle, echo.pose ?? 7, .82 + .21 * u);
    ctx.restore();
  }
}

// The scoreboard carries player names. Keep labels stable while targeting
// a beast, including when a long player handle or takeover status changes.
export function combatLabel(actor, view) {
  if (actor.self && view.localInBrush) return actor.concealed ? '隐蔽' : '显形';
  if (actor.self && view.world.weather?.night && inBloomLight(actor.target)) return '花照';
  const detail = view.local?.dead || view.world._camPeek?.active || view.world.practice;
  if (view.crowded && !actor.self && !actor.enemy && !detail) return '';
  const beast = HERO_ROSTER[actor.target.heroIdx]?.name || '';
  return !actor.self && actor.concealed ? beast + '·隐' : beast;
}

// A single pointed tab takes the place of the enemy arrow.
function drawEffectTab(ctx, m, effect, tab, enemy) {
  ctx.save();
  ctx.translate(tab.left, 3);
  ctx.scale(tab.zoom, tab.zoom);
  polygon(ctx, [0, -8, 16, -8, 16, 8, 8, enemy ? 10 : 8, 0, 8], '#081b23f2', effect.color, 1);
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = effect.color;
  if (effect.mark === '+') {
    ctx.fillRect(6.5, -5.5, 3, 11);
    ctx.fillRect(2.5, -1.5, 11, 3);
  } else ctx.fillText(effect.mark, 8, .6);
  ctx.fillRect(0, -9, 16 * Math.min(1, m[effect.key] / effect.duration), 1.5);
  ctx.restore();
}

export function drawHeroTags(ctx, actors, view, queue) {
  const bodies = [], plates = queue || [];
  if (!queue) view.bars = [];
  const placed = view.bars;
  const scale = view.textScale;
  const nameBoost = Math.max(1, Math.min(2.4, .9 / ((view.cssScale || 1) * scale)));
  const boost = Math.min(nameBoost, 1.95);
  const pointer = Math.round(11 * Math.min(1.4, boost));
  const pilotTop = Math.ceil((view.localInBrush ? 16 : 13) * nameBoost) + 4 + pointer;
  const extra = Math.ceil(7.2 * (boost - 1));
  actors.sort((a, b) => Number(b.self) - Number(a.self) || Number(b.enemy) - Number(a.enemy));
  for (const actor of actors) {
    const { target: m, enemy, tier, height, size, concealed } = actor;
    const self = actor.self && !view.clean;
    const extent = size / scale;
    const base = m.y * GROUND_SCALE;
    const center = base - height * RISE_SCALE - 25 * size;
    if (!view.clean) bodies.push({ x: m.x, y: center, body: m, halfWidth: 32 * extent, above: 25 * extent, below: 24 * extent });
    if (enemy && view.thumbAlerts?.some(slot => slot.single === m)) continue;
    if (!self && view.camera && Math.abs(center - view.camera.camY * GROUND_SCALE) *
        view.camera.camZoom > view.height / 2) continue;

    const name = !view.clean && combatLabel(actor, view);
    const mark = !view.clean && !self && publicMark(m);
    const halfWidth = (self ? 46 : 42) + extra;
    const rise = (actor.nameHeight ?? height) * RISE_SCALE;
    const offset = -rise - Math.max(56, size * 69);
    const plate = plateAt(view, m, offset, self ? 29.25 : 25.25, m.woundTimer > 0 ? 3 : 1,
      (self ? 8 : 7) + 2.6 * (boost - 1));
    if (!plate) continue;
    const strip = { ...plate, unit: m, self };
    // Reserve the pilot's fixed notch and three combo pips even when
    // the name is covered or the chain has just reset.
    if (self) {
      strip.above = pointer;
      strip.below += 5;
    }
    const { x, y } = strip;
    placed.push(strip);

    plates.push(() => {
      const above = self ? pilotTop : 4 + Math.ceil(15 * nameBoost);
      const full = name && extendPlate(view, strip, halfWidth, above, m);
      const status = mark && reserveEffect(view, strip, enemy, nameBoost, full ? name.length : 0);
      const point = !view.clean && !status && enemy && extendPlate(view, strip, Math.max(strip.halfWidth, 39), Math.max(strip.above, 4), m);
      ctx.save();
      stand(ctx, x, y / GROUND_SCALE);
      ctx.globalAlpha *= strip.opacity;
      ctx.scale(scale, scale);
      drawNameplate(ctx, 0, 38, {
        boost, nameBoost, slim: !strip.badge,
        relation: enemy ? 'enemy' : self ? 'self' : 'ally',
        highContrast: view.highContrast,
        name: full ? name : '', nameLift: self ? pointer : 0,
        nameOpacity: view.clean || (self && view.localInBrush) ? 1 : plateContrast(view, m, full),
        brush: self && view.localInBrush ? (concealed ? 'hidden' : 'revealed') : null,
        level: tier.level, hp: m.hp, maxHp: m.maxHp,
        attackCombo: self ? m.attackCombo : 0, imbued: self && m.spellbladeTimer > 0,
        unit: m.worldActor ?? m,
      });
      if (self) {
        polygon(ctx, [1 - pointer, 1 - pointer, 0, -1, pointer - 1, 1 - pointer, 0, 4 - pointer], SELF, '#432e18', 2);
      } else if (status) {
        drawEffectTab(ctx, m, mark, status, enemy);
      } else if (enemy && point) {
        polygon(ctx, [27, -2, 38, -2, 32.5, 8], teamPalette(m.team, view.team, view.highContrast).color, INK, 1.4);
      }
      if (!view.clean && m.woundTimer > 0 && (!status || mark?.key !== 'woundTimer')) polygon(ctx, [-10, -2, -6, -2, -11, 9, -15, 9], '#b6272d', '#ffa38b', 1);
      ctx.restore();
    });
  }
  // Levels sit on the health layer. Reserve them after all strips,
  // before lower-priority labels or the body bounds used for captions.
  const reserveLevels = () => {
    for (const strip of placed) if (strip.unit) reserveLevel(view, strip, boost, strip.self);
  };
  if (!queue) {
    reserveLevels();
    placed.push(...bodies);
    for (const paint of plates) paint();
  }
  return { bodies, reserveLevels };
}
