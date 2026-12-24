import { ARENA_OBSTACLES, ENEMY_ABILITY_TIMING, FANG_REACH, HERO_ROSTER, SKILL_CONFIG, WORLD_W, WORLD_H } from '../core/constants.js';
import { getSkillAimSpec } from '../core/skill-targeting.js';
import { getMechTier, teamPalette } from '../core/roster.js';
import { GROUND_SCALE, RISE_SCALE, VALLEY_MARGIN, getFrostRadius, isOnWater } from '../core/valley.js';
import { drawNameplate, fitLabelX, labelFits } from './nameplate.js';
import { drawFigure, terrainSheet } from './sprites.js';
import { RIDGE_PATHS } from './ridges.js';
import { ALLY, ENEMY, INK, SELF, TAU, disk, drawFang, gem, halo, polygon, stand, telegraph } from './space.js';

const air = new Set(['frost', 'sniper', 'frenzy', 'barrage', 'blaze']);
const sizes = [1, 1, 1.12, .97, 1.03, 1.05, 1.16, .95, 1, 1.04];

function activity(m, time, flight) {
  const soaring = air.has(m.ownSkill);
  const stride = m.lastSpeed > 8;
  const remaining = flight ? flight.life / flight.maxLife : m.dashTimer > 0 ? m.dashTimer / m.dashMaxTimer : 0;
  const leap = Math.sin(Math.PI * remaining);
  const casting = m.castAnimTimer > .06 || m.attackAnimTimer > .05 || remaining > 0;
  const pace = time * (soaring ? 9 : 13) + m.heroIdx * .63;
  const idle = !stride && !soaring;
  const pose = casting ? 7 : !time || idle ? 0 : 1 + Math.floor(pace) % 6;
  const height = (soaring ? 13 + 3 * Math.sin(pace) : 0) +
    leap * (m.ownSkill === 'pulse' ? 115 : m.dashWallPass || flight?.wallPass ? 76 : 23);
  const angle = m.attackAnimTimer > .04 && Number.isFinite(m.attackAimAngle) && !m.dashTimer ? m.attackAimAngle : m.angle;
  return { height, pose, angle: angle || 0 };
}

function drawRain(ctx, unit, hostile, time) {
  const { x, y } = unit;
  const radius = getFrostRadius(unit);
  const color = hostile ? '#ff7865' : '#a0f5ff';
  ctx.save();
  const edge = ctx.createRadialGradient(x, y, radius * .36, x, y, radius);
  edge.addColorStop(0, '#23779539');
  edge.addColorStop(.86, '#40bbeb53');
  edge.addColorStop(1, '#c2fffabd');
  disk(ctx, x, y, radius, edge, color, 3);
  ctx.translate(x, y);
  for (let i = 0; i < 18; i++) {
    ctx.rotate(TAU / 18);
    polygon(ctx, [radius - 28, -4, radius, -6, radius + 7, 0, radius - 21, 6], color);
  }
  ctx.strokeStyle = '#e1ffffb0';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  for (let i = 1; i <= 42; i++) {
    const d = radius * Math.sqrt(i / 43);
    const a = i * 2.39;
    const u = Math.cos(a) * d, v = Math.sin(a) * d;
    const t = (time * 2.6 + i * .407) % 1;
    if (t < .75) {
      const z = (1 - t / .75) * 94;
      ctx.moveTo(u + z * .22 + 4, v - z - 19);
      ctx.lineTo(u + z * .22, v - z);
    } else {
      const r = (t - .75) * 53;
      ctx.moveTo(u + r, v);
      ctx.arc(u, v, r, 0, TAU);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function drawDomains(ctx, m, view) {
  const enemy = m.team !== view.team;
  const col = enemy ? ENEMY : ALLY;
  if (m.frostTimer > 0) drawRain(ctx, m, enemy, view.time);
  if (m.greedTimer > 0) {
    const r = getMechTier(m).greedAuraRadius || SKILL_CONFIG.greedAuraRadius;
    disk(ctx, m.x, m.y, r, '#fff79f14', '#ffda71a6', 2);
    for (let i = 0; i < 9; i++) {
      const a = i * TAU / 9 + view.time * .35;
      gem(ctx, m.x + r * Math.cos(a), m.y + r * Math.sin(a), 4, 9, col);
    }
  }
  if (m.landing && m.dashTimer > 0) {
    const { x, y, radius } = m.landing;
    telegraph(ctx, x, y, radius, enemy, 1 - m.dashTimer / m.dashMaxTimer, m === view.local);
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
function ridgeCover(x, y) {
  if (!terrainSheet() || typeof Path2D === 'undefined') return null;
  for (const wall of ARENA_OBSTACLES) {
    if (x < Math.min(wall.x1, wall.x2) - 106 || x > Math.max(wall.x1, wall.x2) + 106 ||
        y < Math.min(wall.y1, wall.y2) - 200 || y > Math.max(wall.y1, wall.y2)) continue;
    const dx = wall.x2 - wall.x1;
    const t = dx ? Math.min(1, Math.max(0, (x - wall.x1) / dx)) : wall.y2 > wall.y1 ? 1 : 0;
    const front = wall.y1 + t * (wall.y2 - wall.y1);
    if (y > front || (dx && front - y > 200)) continue;
    if (!silhouettes[wall.id]) {
      const behind = new Path2D(RIDGE_PATHS[wall.id]);
      const clear = new Path2D(behind);
      clear.rect(-VALLEY_MARGIN, -VALLEY_MARGIN, WORLD_W + VALLEY_MARGIN * 2, WORLD_H + VALLEY_MARGIN * 2);
      silhouettes[wall.id] = { behind, clear };
    }
    return silhouettes[wall.id];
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
  ctx.translate(x, y);
  if (self && m.overlordBuffTimer > 0) {
    ctx.save();
    ctx.setLineDash([18, 17]);
    disk(ctx, 0, 0, FANG_REACH, null, '#ffdc6c89', 2.3);
    ctx.restore();
  }
  halo(ctx, 3, 2, shadow, shadow * .74, '#061624', .9 - height / 380);
  if (wet) {
    const wave = (view.time * 1.9 + m.heroIdx * .25) % 1;
    ctx.globalAlpha = .85 * (1 - wave);
    disk(ctx, 0, 0, 25 + 31 * wave, null, '#e2fcff', 2.6);
    ctx.globalAlpha = 1;
  }
  if (self || m.attackCombo >= 2) {
    ctx.beginPath();
    ctx.arc(0, 0, 36 * size, .18, Math.PI - .18);
    ctx.lineWidth = self ? 5 : 2;
    ctx.strokeStyle = '#0e1f29ac';
    ctx.stroke();
    ctx.lineWidth = self ? 3 : 1.5;
    ctx.strokeStyle = m.attackCombo >= 2 ? '#fff69a' : col;
    ctx.stroke();
  }
  ctx.rotate(angle);
  if (m.lastSpeed > 0 && (wet || m.hasteTimer > 0 || m.redBuffTimer > 0)) {
    for (const sign of [-1, 1]) polygon(ctx, [-6, sign * 9, -59, sign * 31, -25, sign * 12], wet ? '#c3fffaad' : '#fcd66b8c');
  }
  if (self) polygon(ctx, [39, -8, 53, 0, 39, 8, 42, 0], SELF, '#543419');
  ctx.restore();
}

export function heroActor(target, view) {
  const self = target === view.local;
  const enemy = target.team !== view.team;
  const tier = getMechTier(target);
  const size = (sizes[target.heroIdx] || 1) * (self ? 1 : .87) * (1 + tier.evoStage * .03);
  const concealed = !enemy && view.world.isMechStealthedFrom(target, 1 - view.team);
  // Each side fields at most one of a given beast. The guest renders
  // flight from a short-lived cue without altering position prediction.
  const flight = view.world.duelMode && view.world.castFlares.find(f =>
    f.kind === 'landing' && f.team === target.team && f.heroIdx === target.heroIdx);
  const motion = activity(target, view.time, flight);
  return { target, self, enemy, size, tier, concealed, cover: ridgeCover(target.x, target.y), ...motion };
}

function shield(ctx, m, col, time) {
  const guarded = m.shieldTimer > 0;
  const radius = guarded ? 48 : 42;
  ctx.save();
  ctx.translate(0, -23);
  const dome = ctx.createRadialGradient(0, 0, 22, 0, 0, radius);
  dome.addColorStop(0, '#efffff00');
  dome.addColorStop(.73, col + '31');
  dome.addColorStop(1, col + '96');
  disk(ctx, 0, 0, radius, dome, col, 1.9);
  if (guarded) {
    ctx.rotate(time * .74);
    for (let i = 0; i < Math.max(1, m.shieldCharges || 0); i++) {
      gem(ctx, -radius, 0, 5, 10, col);
      ctx.rotate(TAU / (m.shieldCharges || 1));
    }
  }
  ctx.restore();
}

function enchantment(ctx, m, t) {
  const ice = m.voltStunTimer > 0;
  const blade = m.spellbladeTimer > 0;
  const boost = m.blueBuffTimer > 0 || m.redBuffTimer > 0 || m.overlordBuffTimer > 0 ||
    m.tyrantBuffTimer > 0;
  if (!blade && !boost && !ice) return;
  const light = ice ? '#c6f5ff' : blade ? '#ffcf66' :
    m.redBuffTimer > 0 || m.tyrantBuffTimer > 0 ? '#ff8a5a' : '#66fdff';
  for (let i = 0; i < (ice ? 6 : 3); i++) {
    const a = i * TAU / (ice ? 6 : 3) + t * (ice ? .76 : 3.5);
    gem(ctx, Math.cos(a) * 32, Math.sin(a) * 11 - (ice ? 8 : 18), 2.4, ice ? 9 : 4.4, light, light);
  }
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
  paintFigure(ctx, actor, view, 1);
  if (actor.cover) ctx.restore();
}

function paintFigure(ctx, actor, view, opacity) {
  const { target: m, height, angle, pose, self, concealed, size } = actor;
  ctx.save();
  ctx.globalAlpha = opacity;
  stand(ctx, m.x, m.y, height);
  ctx.scale(size, size);
  if (self) halo(ctx, 0, -14, 62, 52, '#fff187', .56);
  const ghost = m.ghostTimer > 0;
  if (ghost || concealed) ctx.globalAlpha *= ghost ? .48 : .73;
  drawFigure(ctx, m.heroIdx, angle, pose);
  ctx.globalAlpha = opacity;
  if (m.shieldTimer > 0 || m.spawnProtectTimer > 0) shield(ctx, m, teamPalette(m.team, view.team).light, view.time);
  if (m.hitFlashTimer > 0 && !view.reduced) halo(ctx, 0, -24, 42, 37, '#ffbd8b', Math.min(.7, m.hitFlashTimer * 3));
  enchantment(ctx, m, view.time);
  if (m.overlordBuffTimer > 0) drawFang(ctx, 46, -22, .56);
  ctx.restore();
}

export function drawFoxSpirit(ctx, dc, view) {
  ctx.save();
  halo(ctx, dc.x, dc.y, 37, 28, dc.team === view.team ? '#42ffcf' : '#f3757c', .75);
  stand(ctx, dc.x, dc.y, 7);
  ctx.globalAlpha = .64 * Math.min(1, dc.life * 4);
  drawFigure(ctx, 7, dc.angle || 0, 1 + Math.floor(view.time * 13) % 6, .78);
  gem(ctx, 0, -56, 5, 10, teamPalette(dc.team, view.team).color);
  ctx.restore();
}

export function drawAfterimages(ctx, w, view) {
  if (view.reduced) return;
  for (const echo of w.afterimages) {
    if (!view.inView(echo.x, echo.y)) continue;
    if (echo.team !== view.team && !view.visible.some(m => m.id === echo.owner)) continue;
    ctx.save();
    stand(ctx, echo.x, echo.y, echo.height);
    ctx.globalAlpha = .16 * echo.life / echo.maxLife;
    drawFigure(ctx, echo.heroIdx, echo.angle, 7, .92);
    ctx.restore();
  }
}

export function drawHeroTags(ctx, actors, view) {
  const placed = [];
  view.bars = placed;
  const scale = view.textScale;
  // Reserve the pilot's silhouette first. A foreground companion's name
  // can tuck below its feet instead of floating far above the wrong beast.
  if (actors[0]?.self) {
    const { height, target } = actors[0];
    placed.push({ x: target.x, y: target.y * GROUND_SCALE - height * RISE_SCALE - 27, body: true });
  }
  for (const actor of actors) {
    const { target: m, self, enemy, tier, height, size, concealed } = actor;
    const x = fitLabelX(view, m.x, self ? 46 : 42);
    if (x === null) continue;
    const foot = m.y * GROUND_SCALE - height * RISE_SCALE;
    const y = foot - Math.max(56, size * 69);
    const clash = (v, compact = false) =>
      !labelFits(view, x, v, 42, self ? 42 : compact ? 5 : 20, 10) ||
      placed.some(p => !(self && p.body) &&
        Math.abs(x - p.x) < (p.body ? 34 + 38 * scale : 79 * scale) &&
        Math.abs(v - p.y) < (p.body ? 28 + 13 * scale : (compact ? 14 : 27) * scale));
    const gap = scale * 28;
    const below = foot + (self ? 57 : 32) * scale;
    let labelY = y;
    let compact = false;
    if (clash(y)) {
      const position = [y - gap, below, y - gap * 2, below + gap].find(v => !clash(v));
      compact = position == null;
      labelY = position ?? [y, below, y - gap, below + gap].find(v => !clash(v, true));
      if (labelY == null) continue;
    }
    placed.push({ x, y: labelY });
    const name = self && m.name === '我' ? HERO_ROSTER[m.heroIdx]?.name : m.name || HERO_ROSTER[m.heroIdx]?.name;
    const hidden = concealed ? ' · 隐' : '';
    ctx.save();
    stand(ctx, x, labelY / GROUND_SCALE);
    if (labelY < y && Math.abs(x - view.local?.x) > 47) {
      ctx.strokeStyle = '#e9f0e993';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, 7);
      ctx.lineTo(0, 7 + y - labelY);
      ctx.stroke();
    }
    ctx.scale(scale, scale);
    drawNameplate(ctx, 0, 38, {
      relation: self ? 'self' : enemy ? 'enemy' : 'ally',
      aiAuto: self ? view.world.aiEnabled : m.aiAuto,
      name: compact ? '' : (name || '') + hidden,
      level: tier.level, hp: m.hp, maxHp: m.maxHp,
      attackCombo: self ? m.attackCombo : 0, unit: m.worldActor ?? m,
    });
    if (self) {
      const pointer = labelY > foot ? [0, -41, -10, -29, 0, -32, 10, -29] : [-10, -41, 0, -29, 10, -41, 0, -38];
      polygon(ctx, pointer, SELF, '#432e18', 2);
    } else if (enemy) {
      polygon(ctx, [27, -2, 38, -2, 32.5, 8], teamPalette(m.team, view.team).color, INK, 1.4);
    }
    if (m.woundTimer > 0) polygon(ctx, [-10, -2, -6, -2, -11, 9, -15, 9], '#b6272d', '#ffa38b', 1);
    ctx.restore();
  }
}
