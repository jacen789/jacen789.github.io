import { publicMark } from '../core/combat-status.js';
import { ARENA_OBSTACLES, RIVER_BANKS, isInRiver, ENEMY_ABILITY_TIMING, FANG_REACH, HERO_ROSTER, SKILL_CONFIG, WORLD_W, WORLD_H } from '../core/constants.js';
import { beastMotion, foxMotion } from '../core/beast-motion.js';
import { getSkillAimSpec } from '../core/skill-targeting.js';
import { getMechTier, teamPalette } from '../core/roster.js';
import { GROUND_SCALE, RISE_SCALE, VALLEY_MARGIN, getFrostRadius, isOnWater } from '../core/valley.js';
import { drawNameplate, fitLabelX, roomForLabel } from './nameplate.js';
import { drawFigure, drawSunShadow, terrainSheet } from './sprites.js';
import { RIDGE_PATHS } from './ridges.js';
import { ALLY, ENEMY, INK, SELF, TAU, disk, drawFang, gem, halo, polygon, stand, telegraph } from './space.js';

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
  stand(ctx, m.x, m.y, -height);
  ctx.scale(1, -1);
  ctx.globalAlpha = (m.ghostTimer > 0 ? .09 : .23) * (1 - height / 106);
  drawFigure(ctx, m.heroIdx, -angle, pose, size, -actor.turn);
  ctx.restore();
}

function drawRain(ctx, unit, hostile, { time, reduced, crowded }) {
  const { x, y } = unit;
  const radius = getFrostRadius(unit);
  const color = hostile ? '#ff7865' : '#a0f5ff';
  ctx.save();
  const edge = ctx.createRadialGradient(x, y, radius * .36, x, y, radius);
  edge.addColorStop(0, crowded ? '#23779511' : '#23779520');
  edge.addColorStop(.91, crowded ? '#40bbeb21' : '#40bbeb37');
  edge.addColorStop(1, crowded ? '#c2fffa6a' : '#c2fffa9c');
  disk(ctx, x, y, radius, edge, color, 3);
  ctx.translate(x, y);
  for (let i = 0; i < 12 && hostile; i++) {
    ctx.rotate(TAU / 12);
    polygon(ctx, [radius - 22, 0, radius, -7, radius + 3, 0, radius, 7], color);
  }
  const drops = reduced ? 9 : crowded ? 18 : 33;
  ctx.strokeStyle = '#e1ffffb0';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  for (let i = 1; i <= drops; i++) {
    const d = radius * Math.sqrt(i / (drops + 1));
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
  const companion = view.crowded && !enemy && m !== view.local;
  if (m.frostTimer > 0) drawRain(ctx, m, enemy, view);
  if (m.greedTimer > 0) {
    const r = getMechTier(m).greedAuraRadius || SKILL_CONFIG.greedAuraRadius;
    disk(ctx, m.x, m.y, r, companion ? null : '#fff79f14', enemy ? ENEMY : companion ? '#ffda7183' : '#ffda71c0', 2);
    for (let i = 0; i < 9 && !companion; i++) {
      const a = i * TAU / 9 + view.time * .35;
      gem(ctx, m.x + r * Math.cos(a), m.y + r * Math.sin(a), 4, 9, col);
    }
  }
  if (m.frenzyTimer > 0) {
    const r = SKILL_CONFIG.frenzyZapRadius;
    ctx.save();
    ctx.translate(m.x, m.y);
    disk(ctx, 0, 0, r, companion ? null : '#ffcc380c', enemy ? '#ff8064ce' : companion ? '#ffdb799a' : '#ffdb79cb', 2.5);
    for (let i = 0; i < 5 && !companion; i++) {
      ctx.rotate(TAU / 5);
      polygon(ctx, [r - 16, 0, r, -7, r + 4, 0, r, 7], enemy ? ENEMY : '#ffd97a');
    }
    ctx.restore();
  }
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
  if (wet) reflect(ctx, actor, view);
  ctx.translate(x, y);
  drawSunShadow(ctx, m.heroIdx, angle, actor.pose, size, height, actor.turn);
  if (self && m.overlordBuffTimer > 0) {
    ctx.save();
    ctx.setLineDash([18, 17]);
    disk(ctx, 0, 0, FANG_REACH, null, '#ffdc6c89', 2.3);
    ctx.restore();
  }
  halo(ctx, 0, 1, shadow * .84, shadow * .63, '#062126', .8 / (1 + height / 24));
  if (wet && height < 30) {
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
  if (m.tailReadyTimer > 0) {
    // The closed tail is also the tell for an enemy's long hook.
    const a = angle + .6;
    ctx.beginPath();
    ctx.arc(0, 0, 54, a, a + 5.2);
    ctx.strokeStyle = '#401f4a';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = '#efadff';
    ctx.lineWidth = 5;
    ctx.stroke();
    gem(ctx, 54 * Math.cos(a), 54 * Math.sin(a), 7, 11, '#fff3aa', '#693355');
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
  const charging = target.ownSkill === 'sniper' && view.world.sniperBeams?.some(beam =>
    beam.ownerTeam === target.team && !beam.fired && beam.windup > 0);
  const motion = beastMotion(target, view.time, flight, facing, self ? view.preview : null, view.now, charging);
  return { target, self, enemy, size, tier, concealed, cover: ridgeCover(target.x, target.y), ...motion };
}

function shield(ctx, m, col) {
  const guarded = m.shieldTimer > 0;
  const shell = guarded && m.ownSkill === 'shield';
  const radius = guarded ? 48 : 42;
  const rim = shell ? '#ffdb70' : col;
  ctx.save();
  ctx.translate(0, -23);
  const dome = ctx.createRadialGradient(0, 0, 22, 0, 0, radius);
  dome.addColorStop(0, '#efffff00');
  dome.addColorStop(.73, rim + '19');
  dome.addColorStop(1, rim + '94');
  disk(ctx, 0, 0, radius, dome, rim, 2.1);
  if (guarded) {
    // One inset per remaining block. A gilded shell turns bolts back,
    // a blue or red shield on a companion simply absorbs them.
    const n = Math.max(1, Math.min(3, m.shieldCharges || 1));
    ctx.rotate((n - 1) * .235);
    for (let i = 0; i < n; i++) {
      polygon(ctx, [-10, 41, 0, 34, 10, 41, 9, 51, 0, 56, -9, 51],
        shell ? '#875111' : '#163949', rim, 2.3);
      gem(ctx, 0, 45, 4.5, 7, rim, '#fffad2');
      ctx.rotate(-.47);
    }
  }
  ctx.restore();
}

function enchantment(ctx, m, t, quiet) {
  const ice = m.voltStunTimer > 0;
  const blade = m.spellbladeTimer > 0;
  const boost = m.blueBuffTimer > 0 || m.redBuffTimer > 0 || m.overlordBuffTimer > 0 ||
    m.tyrantBuffTimer > 0;
  if (!blade && !boost && !ice) return;
  // Slow is a movement cue. Keep the shards down around the feet and
  // away from the face, the shield counter and the next incoming bolt.
  if (ice) {
    for (const sign of [-1, 1]) {
      gem(ctx, sign * 32, 4, 3.4, 8, '#a7e8ff', '#eaffff');
      if (!quiet) gem(ctx, sign * 24, 9, 2.5, 5, '#74c9fc', '#c4f6ff');
    }
    return;
  }
  if (quiet && !blade) return;
  const light = blade ? '#ffcf66' :
    m.redBuffTimer > 0 || m.tyrantBuffTimer > 0 ? '#ff8a5a' : '#66fdff';
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3 + t * 3.5;
    gem(ctx, Math.cos(a) * 32, Math.sin(a) * 11 - 18, 2.4, 4.4, light, light);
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
  paintFigure(ctx, actor, view, actor.opacity ?? 1);
  if (actor.cover) ctx.restore();
}

function paintFigure(ctx, actor, view, opacity) {
  const { target: m, height, angle, pose, self, concealed, size } = actor;
  ctx.save();
  ctx.globalAlpha = opacity;
  stand(ctx, m.x, m.y, height);
  ctx.scale(size, size);
  if (self) halo(ctx, 0, -14, 62, 52, '#fff187', .43);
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
  drawFigure(ctx, m.heroIdx, angle, pose, 1, actor.turn);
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

// Only needed when several bodies line up at the same projected height.
// Keep the health bar near the shoulders, on the side away from the pilot.
function sidePlate(view, m, x, y, foot, size, halfWidth, above, below) {
  const scale = view.textScale;
  const away = x < view.local?.x ? -1 : 1;
  const shoulder = foot - 25 * size;
  const reach = 31 * size + (halfWidth + 3) * scale;
  // Try the nearest column first. Work up and down from the shoulder
  // before extending the leader, at most three more badge widths.
  const step = 18 * scale;
  for (let col = 0; col <= 3; col++) {
    for (const sign of [away, -away]) {
      const side = x + sign * (reach + col * step);
      for (let row = 0; row <= 6; row++) {
        const high = shoulder - row * step;
        if (roomForLabel(view, side, high, halfWidth, above, below, m)) return { x: side, y: high };
        const low = shoulder + row * step;
        if (row && roomForLabel(view, side, low, halfWidth, above, below, m)) return { x: side, y: low };
      }
    }
  }
  return null;
}

// The scoreboard carries player names. Keep labels stable while targeting
// a beast, including when a long player handle or takeover status changes.
export function combatLabel(actor, view) {
  if (actor.self && view.localInBrush) return actor.concealed ? '隐蔽' : '显形';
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

export function drawHeroTags(ctx, actors, view) {
  const placed = [];
  view.bars = placed;
  const scale = view.textScale;
  // Only lift the type and level badge on small landscape viewports.
  // Expanding the entire HP bar would hide enemies in a five-on-five.
  const nameBoost = Math.max(1, Math.min(2.4, .9 / ((view.cssScale || 1) * scale)));
  const boost = Math.min(nameBoost, 1.95);
  const pilotTop = Math.max(42, Math.ceil((view.localInBrush ? 16 : 13) * nameBoost) + 16);
  const extra = Math.ceil(7.2 * (boost - 1));
  const compactTop = Math.ceil(7.2 * boost) - 2;
  const bottom = 12 + extra;
  // Protect every body from tower tags. Give the pilot first pick,
  // and never sacrifice their own health bar to protect another name.
  for (const { target, height, size } of actors) {
    const extent = size / scale;
    placed.push({
      x: target.x, y: target.y * GROUND_SCALE - height * RISE_SCALE - 25 * size, body: target,
      halfWidth: 32 * extent, above: 25 * extent, below: 24 * extent,
    });
  }
  // Stable within each side. Wounds and targeting never shuffle labels.
  actors.sort((a, b) => Number(b.self) - Number(a.self) || Number(b.enemy) - Number(a.enemy));
  for (const actor of actors) {
    const { target: m, self, enemy, tier, height, size, concealed } = actor;
    if (enemy && view.thumbAlerts?.some(slot => slot.single === m)) continue;
    const name = combatLabel(actor, view);
    const mark = !self && publicMark(m);
    const halfWidth = Math.max((self ? 46 : 42) + extra, mark ? 29 + 14 * boost : 0);
    let x = fitLabelX(view, m.x, halfWidth);
    if (x === null) continue;
    const foot = m.y * GROUND_SCALE - height * RISE_SCALE;
    if (view.camera && !self) {
      const center = foot - 25 * size;
      if (Math.abs(center - view.camera.camY * GROUND_SCALE) * view.camera.camZoom > view.height / 2) continue;
    }
    const y = foot - Math.max(56, size * 69);
    const above = self ? pilotTop : !name ? compactTop : 4 + Math.ceil(15 * nameBoost);
    const gap = scale * 31;
    const below = foot + (self ? 57 : 32) * scale;
    let labelY = y;
    let compact = false, shifted = false;
    if (!roomForLabel(view, x, y, halfWidth, above, bottom, m)) {
      const options = [y - gap, below, y - gap * 2, below + gap];
      labelY = options.find(v => roomForLabel(view, x, v, halfWidth, above, bottom, m));
      if (labelY == null) {
        // A contact at the edge of the HUD can squeeze a name out.
        // Keep the pilot first, preserve health and team cues for others.
        compact = !self;
        options.unshift(y);
        // A short viewport can put the whole first row behind the HUD.
        // Leave the controls and the rest of the party where they are.
        if (compact) options.push(below + gap * 2, y - gap * 3);
        labelY = options.find(v => roomForLabel(view, x, v, halfWidth, compact ? compactTop : above, bottom, m, self));
        if (labelY == null) {
          const side = !self && sidePlate(view, m, x, y, foot, size, halfWidth, compactTop, bottom);
          if (!side) continue;
          x = side.x;
          labelY = side.y;
          shifted = true;
        }
      }
    }
    placed.push({ x, y: labelY, halfWidth, above: compact ? compactTop : above, below: bottom });
    ctx.save();
    stand(ctx, x, labelY / GROUND_SCALE);
    if (shifted) {
      const sign = Math.sign(m.x - x);
      ctx.strokeStyle = enemy ? '#ff9f8cdb' : '#86dfecdf';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sign * 32 * scale, 3 * scale);
      ctx.lineTo(m.x - x - sign * 19 * size, foot - 26 * size - labelY);
      ctx.stroke();
    } else if (labelY > below + gap) {
      ctx.strokeStyle = enemy ? '#ff9f8cdb' : '#86dfecdf';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(0, foot + 5 * size - labelY);
      ctx.stroke();
    } else if (labelY < y && Math.abs(x - view.local?.x) > 47) {
      ctx.strokeStyle = '#e9f0e993';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, 7);
      ctx.lineTo(0, 7 + y - labelY);
      ctx.stroke();
    }
    ctx.scale(scale, scale);
    drawNameplate(ctx, 0, 38, {
      boost, nameBoost,
      relation: self ? 'self' : enemy ? 'enemy' : 'ally',
      name: compact ? '' : name,
      brush: self && view.localInBrush ? (concealed ? 'hidden' : 'revealed') : null,
      level: tier.level, hp: m.hp, maxHp: m.maxHp,
      attackCombo: self ? m.attackCombo : 0, unit: m.worldActor ?? m,
    });
    if (self) {
      const pointer = labelY > foot ? [0, -41, -10, -29, 0, -32, 10, -29] : [-10, -41, 0, -29, 10, -41, 0, -38];
      ctx.save();
      ctx.translate(0, 42 - pilotTop);
      polygon(ctx, pointer, SELF, '#432e18', 2);
      ctx.restore();
    } else if (mark && !compact) {
      drawEffectTab(ctx, m, mark, boost, enemy);
    } else if (enemy) {
      polygon(ctx, [27, -2, 38, -2, 32.5, 8], teamPalette(m.team, view.team).color, INK, 1.4);
    }
    if (m.woundTimer > 0 && (compact || mark?.key !== 'woundTimer')) polygon(ctx, [-10, -2, -6, -2, -11, 9, -15, 9], '#b6272d', '#ffa38b', 1);
    ctx.restore();
  }
}
