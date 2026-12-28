import { inBloomLight } from '../core/landmarks.js';
import { FORD, exposedPieces } from '../core/stone-ford.js';
import { publicMark } from '../core/combat-status.js';
import { ARENA_OBSTACLES, RIVER_BANKS, isInRiver, ENEMY_ABILITY_TIMING, FANG_REACH, HERO_ROSTER, SKILL_CONFIG, WORLD_W, WORLD_H } from '../core/constants.js';
import { beastMotion, foxMotion, isAirborne, spriteBearing, visibleCastTime } from '../core/beast-motion.js';
import { getSkillAimSpec } from '../core/skill-targeting.js';
import { getMechTier, teamPalette } from '../core/roster.js';
import { GROUND_SCALE, RISE_SCALE, VALLEY_MARGIN, getFrostRadius, isOnWater } from '../core/valley.js';
import { feather, leaves } from './impacts.js';
import { drawNameplate, extendPlate, followPlate, placePlate, rememberPlate, roomForLabel } from './nameplate.js';
import { drawFigure, drawSunShadow, terrainSheet } from './sprites.js';
import { MOUNTAIN_PASSES } from '../core/mountain-passes.js';
import { OPEN_RIDGE_PATHS, RIDGE_PATHS } from './ridges.js';
import { ALLY, ENEMY, INK, SELF, TAU, markEdge, drawFang, gem, halo, polygon, stand, telegraph } from './space.js';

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
  drawFigure(ctx, m.heroIdx, -(actor.spriteAngle ?? angle), pose, size, -actor.turn);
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
  ctx.beginPath();
  ctx.arc(0, 0, radius, -span, span);
  ctx.lineWidth = 5.5;
  ctx.strokeStyle = '#172b3793';
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

function drawRain(ctx, unit, hostile, view) {
  const { time, reduced, crowded } = view;
  const { x, y } = unit;
  const radius = getFrostRadius(unit);
  ctx.save();
  const shade = ctx.createRadialGradient(x, y, radius * .2, x, y, radius);
  shade.addColorStop(0, '#1e637b37');
  shade.addColorStop(.69, '#288ecc4a');
  shade.addColorStop(1, '#73ceef00');
  ctx.fillStyle = shade;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.translate(x, y);
  const count = reduced ? 15 : crowded ? 23 : 50;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const d = radius * Math.sqrt((i + .5) / count);
    const a = i * 2.39996;
    const u = Math.cos(a) * d, v = Math.sin(a) * d;
    const t = ((reduced ? 0 : time * 2.1) + i * .407) % 1;
    if (t < .65) {
      const h = (1 - t / .65) * 90;
      const length = 16 + (i % 3) * 5;
      ctx.moveTo(u + (h + length) * .32, v - h - length);
      ctx.lineTo(u + h * .32, v - h);
    } else {
      const r = (t - .65) * 42;
      ctx.moveTo(u - r, v - 2);
      ctx.quadraticCurveTo(u, v + 5, u + r, v - 2);
      ctx.moveTo(u - 2, v - 4);
      ctx.lineTo(u - 4, v - 8);
    }
  }
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = '#14628b73';
  ctx.stroke();
  ctx.lineWidth = 2.65;
  ctx.strokeStyle = crowded ? '#c5f7ff9d' : '#e3ffffe0';
  ctx.stroke();
  ctx.restore();
  if (hostile) showNearEdge(ctx, unit, view.local, radius, ENEMY);
}

function drawSong(ctx, m, view, companion) {
  const tier = getMechTier(m);
  const radius = tier.greedAuraRadius || Math.round(SKILL_CONFIG.greedAuraRadius * tier.scale);
  const t = view.reduced ? .62 : (view.time * .82) % 1;
  let recipients = 0;
  for (const ally of view.visible || []) {
    if (ally === m || ally.team !== m.team || ally.dead) continue;
    if (m === view.local || ally === view.local) showNearEdge(ctx, m, ally, radius, '#ffde77');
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
  if (hostile) showNearEdge(ctx, m, view.local, radius, ENEMY);
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.rotate(m.lastSpeed > 8 ? m.strideAngle ?? m.angle : m.angle);
  const count = companion || view.reduced ? 3 : 5;
  for (let i = 0; i < count; i++) {
    const phase = ((view.reduced ? 0 : view.time) + i * .37) % 1;
    ctx.save();
    ctx.rotate((i - (count - 1) * .5) * .4 + .11 * Math.sin(phase * TAU));
    ctx.translate(-39 - phase * 54, 8 * Math.sin(phase * TAU));
    ctx.globalAlpha *= Math.min(1, (1 - phase) * 2);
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
    telegraph(ctx, x, y, radius, enemy, 1 - m.dashTimer / m.dashMaxTimer, m === view.local, m.landing.charged);
  }
  if (!enemy) return;
  const repeat = m.pulseCd > 0 && m.pulseTimer >= m.pulseCd && m.pulseCd <= ENEMY_ABILITY_TIMING.windup;
  const warning = m.abilityWindup > 0 ? m.abilityWindup : repeat ? m.pulseCd : 0;
  if (warning > 0 && ['pulse', 'frost', 'blaze'].includes(m.ownSkill)) {
    const radius = getSkillAimSpec(m, 2).blastRadius;
    telegraph(ctx, m.x, m.y, radius, true, 1 - warning / ENEMY_ABILITY_TIMING.windup);
  }
}

// Billboards at the far edge of a pass should stand behind the eaves.
// The masks are projected once from the model, so a leap uncovers itself
// naturally as its feet rise. These masks never drive collision or vision.
const silhouettes = [];
const seams = new Map(MOUNTAIN_PASSES.map(p => [p.wall.id, p]));
function ridgeCover(x, y, view) {
  if (view.survey || !terrainSheet() || typeof Path2D === 'undefined') return null;
  for (const wall of ARENA_OBSTACLES) {
    if (x < Math.min(wall.x1, wall.x2) - 106 || x > Math.max(wall.x1, wall.x2) + 106 ||
        y < Math.min(wall.y1, wall.y2) - 200 || y > Math.max(wall.y1, wall.y2)) continue;
    const dx = wall.x2 - wall.x1;
    const t = dx ? Math.min(1, Math.max(0, (x - wall.x1) / dx)) : wall.y2 > wall.y1 ? 1 : 0;
    const front = wall.y1 + t * (wall.y2 - wall.y1);
    if (y > front || (dx && front - y > 200)) continue;
    const pass = seams.get(wall.id);
    const open = pass && (view.world.openPasses & pass.bit);
    const key = open ? ARENA_OBSTACLES.length + pass.slot : wall.id;
    if (!silhouettes[key]) {
      const behind = new Path2D(open ? OPEN_RIDGE_PATHS[pass.slot] : RIDGE_PATHS[wall.id]);
      const clear = new Path2D(behind);
      clear.rect(-VALLEY_MARGIN, -VALLEY_MARGIN, WORLD_W + VALLEY_MARGIN * 2, WORLD_H + VALLEY_MARGIN * 2);
      silhouettes[key] = { behind, clear };
    }
    return silhouettes[key];
  }
  return null;
}

export function drawFootprint(ctx, actor, view) {
  const { target: m, height, self, angle, size } = actor;
  const { x, y } = m;
  const col = self ? SELF : teamPalette(m.team, view.team).color;
  const shadow = 54 * size * (1 - Math.min(.4, height / 220));
  const wet = isOnWater(view.world, m);
  ctx.save();
  if (actor.cover) ctx.clip(actor.cover.clear, 'evenodd');
  if (wet) reflect(ctx, actor, view);
  ctx.translate(x, y);
  drawSunShadow(ctx, m.heroIdx, actor.spriteAngle ?? angle, actor.pose, size, height, actor.turn);
  if (self && m.overlordBuffTimer > 0) {
    markEdge(ctx, 0, 0, FANG_REACH, 0, TAU, '#ffe084a6', false, true);
  }
  halo(ctx, 0, 1, shadow * .84, shadow * .63, '#062126', .8 / (1 + height / 24));
  if (wet && height < 1 && !isAirborne(m) && !(m.ghostTimer > 0)) {
    const wave = view.reduced ? .39 : (view.time * 1.9 + m.heroIdx * .25) % 1;
    const r = 23 + 27 * wave;
    ctx.save();
    ctx.rotate(m.lastSpeed > 8 ? actor.movement : angle);
    ctx.globalAlpha *= .9 * (1 - wave);
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#e2fcff';
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(r * .79, side * r * .38);
      ctx.quadraticCurveTo(5, side * r * 1.31, -r * .93, side * r * .95);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (self || m.attackCombo >= 2) {
    for (const sign of [-1, 1]) {
      const x = 30 * size * sign;
      polygon(ctx, [x * 1.32, 7, x, 27, x * .34, 35, x * .83, 22],
        m.attackCombo >= 2 ? '#fff69a' : col, '#0e1f29b0', 2);
    }
  }
  if (m.tailReadyTimer > 0 && !(m.attackAnimTimer > 0)) {
    ctx.save();
    ctx.rotate(angle);
    const hook = (view.reduced ? 0 : Math.sin(view.time * 4.6)) * 7;
    ctx.beginPath();
    ctx.moveTo(-18, 0);
    ctx.bezierCurveTo(-92, -60, -90, 75, 13 + hook, 48);
    ctx.bezierCurveTo(-73, 57, -72, -47, -25, 16);
    ctx.fillStyle = '#efadff';
    ctx.fill();
    ctx.strokeStyle = '#502749';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.translate(12 + hook, 48);
    polygon(ctx, [-16, -3, -3, -7, 12, -16, 10, -5, 23, -7, 9, 5, -6, 5], '#fff0a7', '#5a2b64', 3);
    ctx.restore();
  }
  // The foot marker and wake belong to the stride. The head and the
  // aiming guide can point in a completely different direction.
  ctx.rotate(m.lastSpeed > 8 ? actor.movement : angle + actor.turn * Math.PI / 4);
  if (m.lastSpeed > 8 && height < 30 && (wet || m.hasteTimer > 0 || m.redBuffTimer > 0)) {
    for (const sign of [-1, 1]) polygon(ctx, [-6, sign * 9, -59, sign * 31, -25, sign * 12], wet ? '#c3fffaad' : '#fcd66b8c');
  }
  if (self) polygon(ctx, [39, -8, 53, 0, 39, 8, 42, 0], SELF, '#543419');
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
  const motion = beastMotion(target, view.time, flight, facing, self ? view.preview : null, view.now, charging);
  const lift = view.world.practice?.weather?.lift;
  if (lift > 0 && target.ownSkill === 'pulse') {
    // The wind-up is a visible commitment, not a second invulnerable jump.
    motion.pose = lift > .25 ? 8 : 9;
    motion.height += Math.min(1, (1.25 - lift) * 3, lift * 6) * 31;
  }
  const released = target.dashTimer > 0 || visibleCastTime(target) > .067 || target.attackAnimTimer > .055;
  const spriteAngle = spriteBearing(motion, facing, released);
  return { target, self, enemy, size, tier, concealed, cover: ridgeCover(target.x, target.y, view), ...motion, spriteAngle };
}

function shield(ctx, m, col) {
  const guarded = m.shieldTimer > 0;
  const shell = guarded && m.ownSkill === 'shield';
  const rim = shell ? '#ffdb70' : col;
  ctx.save();
  // Facets catch light on the flanks. Inset scales give a precise count
  // without covering the beast's body or masquerading as an area attack.
  ctx.translate(0, -23);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    polygon(ctx, [25, -9, 44, -23, 49, -14, 44, 11, 32, 21, 39, -4, 37, -11],
      rim + '8f', '#0f343dd6', 3);
    polygon(ctx, [44, -21, 49, -14, 44, 11, 32, 21, 40, 6], rim, '#fff8d8', 1.6);
    ctx.restore();
  }
  if (guarded) {
    const n = Math.max(1, Math.min(3, m.shieldCharges || 1));
    for (let i = 0; i < n; i++) {
      const offset = i - (n - 1) * .5;
      ctx.save();
      ctx.translate(22 * offset, 39 - 5 * Math.abs(offset));
      ctx.rotate(-.34 * offset);
      polygon(ctx, [-10, -10, 0, -6, 10, -10, 9, 2, 0, 12, -9, 2],
        shell ? '#875111' : '#163949', rim, 2.3);
      polygon(ctx, [-6, -5, 0, -2, 6, -5, 0, 6], rim);
      ctx.restore();
    }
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
    paintFigure(ctx, actor, view, actor.self ? .57 : .35);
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
  if (self) halo(ctx, 0, -14, 62, 52, '#fff187', .43);
  if (m.recallTimer > 0) callingSpring(ctx, m, view.reduced);
  if (m.landing?.charged) {
    halo(ctx, 0, -16, 64, 69, '#a284ff', .94);
    polygon(ctx, [-36, -51, -27, -19, -40, -25, -22, 0, -30, -16, -17, -14],
      '#fff5c9', '#ab89ff', 2);
    polygon(ctx, [22, -11, 37, -36, 32, -19, 46, -23, 30, 0, 35, -15], '#fff5c9', '#ab89ff', 2);
  }
  const ghost = m.ghostTimer > 0;
  if (ghost) {
    halo(ctx, 0, -21, 58, 46, '#59ddff', .63);
    ctx.globalAlpha *= self ? .75 : .56;
  } else if (concealed) ctx.globalAlpha *= self ? .87 : .73;
  drawFigure(ctx, m.heroIdx, actor.spriteAngle ?? angle, pose, 1, actor.turn);
  ctx.globalAlpha = opacity;
  if (m.shieldTimer > 0 || m.spawnProtectTimer > 0 || m.shellGuardTimer > 0) shield(ctx, m, teamPalette(m.team, view.team).light);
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

export function drawFoxSpirit(ctx, dc, view) {
  ctx.save();
  halo(ctx, dc.x, dc.y, 37, 28, dc.team === view.team ? '#42ffcf' : '#f3757c', .75);
  stand(ctx, dc.x, dc.y, 7);
  ctx.globalAlpha = .64 * Math.min(1, dc.life * 4);
  const size = .78;
  const { angle, pose } = foxMotion(dc, view.time, facingFor(dc, view, size));
  drawFigure(ctx, 7, angle, pose, size);
  gem(ctx, 0, -56, 5, 10, teamPalette(dc.team, view.team).color);
  ctx.restore();
}

export function drawAfterimages(ctx, w, view) {
  if (view.reduced || view.crowded) return;
  for (const echo of w.afterimages) {
    if (echo.life > echo.maxLife * .76 || !view.inView(echo.x, echo.y)) continue;
    if (echo.team !== view.team && !view.visible.some(m => m.id === echo.owner)) continue;
    ctx.save();
    stand(ctx, echo.x, echo.y, echo.height);
    ctx.globalAlpha = .13 * echo.life / echo.maxLife;
    drawFigure(ctx, echo.heroIdx, echo.angle, echo.pose ?? 7, .99);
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
function drawEffectTab(ctx, m, effect, boost, enemy) {
  ctx.save();
  ctx.translate(27, 3);
  ctx.scale(boost, boost);
  polygon(ctx, [0, -7, 14, -7, 14, 7, 7, enemy ? 10 : 7, 0, 7], '#081b23f2', effect.color, 1);
  ctx.font = '800 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = effect.color;
  ctx.fillText(effect.mark, 7, .3);
  ctx.fillRect(0, -8, 14 * Math.min(1, m[effect.key] / effect.duration), 1.5);
  ctx.restore();
}

export function drawHeroTags(ctx, actors, view, queue) {
  const bodies = [], plates = queue || [];
  const placed = view.bars = [];
  const scale = view.textScale;
  const nameBoost = Math.max(1, Math.min(2.4, .9 / ((view.cssScale || 1) * scale)));
  const boost = Math.min(nameBoost, 1.95);
  const pilotTop = Math.max(42, Math.ceil((view.localInBrush ? 16 : 13) * nameBoost) + 16);
  const extra = Math.ceil(7.2 * (boost - 1));
  const compactTop = Math.ceil(7.2 * boost) - 2;
  const bottom = 12 + extra;
  actors.sort((a, b) => Number(b.self) - Number(a.self) || Number(b.enemy) - Number(a.enemy));
  for (const actor of actors) {
    const { target: m, self, enemy, tier, height, size, concealed } = actor;
    const extent = size / scale;
    const base = m.y * GROUND_SCALE;
    const center = base - height * RISE_SCALE - 25 * size;
    bodies.push({ x: m.x, y: center, body: m, halfWidth: 32 * extent, above: 25 * extent, below: 24 * extent });
    if (enemy && view.thumbAlerts?.some(slot => slot.single === m)) continue;
    if (!self && view.camera && Math.abs(center - view.camera.camY * GROUND_SCALE) *
        view.camera.camZoom > view.height / 2) continue;

    const name = combatLabel(actor, view);
    const mark = !self && publicMark(m);
    const halfWidth = (self ? 46 : 42) + extra;
    const rise = (actor.nameHeight ?? height) * RISE_SCALE;
    const offset = -rise - Math.max(56, size * 69);
    const limit = -rise - 18 * size;
    const core = { halfWidth: self ? 31 : 27, above: m.woundTimer > 0 ? 3 : 1,
      below: (self ? 8 : 7) + 2.6 * (boost - 1) };
    const find = (field, half, top, low) => {
      const point = placePlate(field, m, offset, half, top, low, limit);
      return followPlate(field, m, point, half, top, low);
    };
    const wide = find(view, halfWidth, compactTop, bottom);
    let point = wide || find(view, core.halfWidth, core.above, core.below);
    // A dash can cross another strip in one step. Keep the HP width
    // and both anchors. Only the badge that actually blocks it yields.
    if (!point && placed.length) {
      const trial = { ...view, bars: placed.map(p => ({ ...p, ...p.core })) };
      point = find(trial, core.halfWidth, core.above, core.below);
      if (point) {
        trial.bars = [{ ...core, ...point }];
        for (const p of placed) {
          if (!roomForLabel(trial, p.x, p.y, p.halfWidth, p.above, p.below)) Object.assign(p, p.core);
        }
      }
    }
    if (!point) continue;
    const { x, y } = point;
    rememberPlate(view, m, x, y, point.pressed);
    const strip = { unit: m, x, y, core, ...(wide ? { halfWidth, above: compactTop, below: bottom } : core) };
    placed.push(strip);

    plates.push(() => {
      const fullSlot = strip.halfWidth !== core.halfWidth;
      const above = self ? pilotTop : 4 + Math.ceil(15 * nameBoost);
      const full = fullSlot && name && extendPlate(view, strip, halfWidth, above, m);
      const status = fullSlot && mark && extendPlate(view, strip, Math.max(halfWidth, 29 + 14 * boost), strip.above, m);
      ctx.save();
      stand(ctx, x, y / GROUND_SCALE);
      // A hairline identifies a displaced bar in a pile-up, never a
      // leader from across the screen or from below the character.
      if (Math.hypot(x - m.x, y - base - offset) > 24 * scale) {
        ctx.strokeStyle = enemy ? '#ff9f8cdb' : '#86dfecdb';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, 6 * scale);
        ctx.lineTo(m.x - x, base - rise - 44 * size - y);
        ctx.stroke();
      }
      ctx.scale(scale, scale);
      drawNameplate(ctx, 0, 38, {
        boost, nameBoost, slim: !fullSlot,
        relation: self ? 'self' : enemy ? 'enemy' : 'ally',
        name: full ? name : '',
        brush: self && view.localInBrush ? (concealed ? 'hidden' : 'revealed') : null,
        level: tier.level, hp: m.hp, maxHp: m.maxHp,
        attackCombo: self ? m.attackCombo : 0, unit: m.worldActor ?? m,
      });
      if (self && full) {
        ctx.save();
        ctx.translate(0, 42 - pilotTop);
        polygon(ctx, [-10, -41, 0, -29, 10, -41, 0, -38], SELF, '#432e18', 2);
        ctx.restore();
      } else if (self && fullSlot) {
        polygon(ctx, [33, -3, 42, -3, 37.5, 5], SELF, '#432e18', 1.5);
      } else if (status) {
        drawEffectTab(ctx, m, mark, boost, enemy);
      } else if (enemy && fullSlot) {
        polygon(ctx, [27, -2, 38, -2, 32.5, 8], teamPalette(m.team, view.team).color, INK, 1.4);
      }
      if (m.woundTimer > 0 && (!status || mark?.key !== 'woundTimer')) polygon(ctx, [-10, -2, -6, -2, -11, 9, -15, 9], '#b6272d', '#ffa38b', 1);
      ctx.restore();
    });
  }
  if (!queue) {
    placed.push(...bodies);
    for (const paint of plates) paint();
  }
  return bodies;
}
