import { inTowerRing, towerRoadArcs } from '../core/lanes.js';
import { hasSiegeWave, isTankingTower } from '../core/siege.js';
import { GUARDIAN_SCALE, wildMotion } from '../core/field-motion.js';
import { feedingSite, habitText, resting } from '../core/wild-habits.js';
import { FANG_TAKE_RADIUS } from '../core/constants.js';
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { CAMP_LABELS, fangControl } from '../core/battle-guide.js';
import { drawFigure, drawSmallFigure, drawSmallShadow, drawSanctuary, drawSunShadow, wildFrame } from './sprites.js';
import { drawGroundLabel, fitLabelX, roomForLabel, roundRectPath } from './nameplate.js';
import { ALLY, ENEMY, INK, SELF, TAU, caption, captionWidth, disk, drawFang, fieldTextSize, gem, halo, polygon, stand } from './space.js';

// The moving light and the lock start on the floating stone, in the
// same orthographic projection as the roof. Leave the HP bar above it.
function beaconHeight(s) {
  if (s.kind === 'base') return 5;
  const z = s.role === 'high' ? 260 : s.role === 'inner' ? 231 : 151;
  return z * RISE_SCALE;
}

function roofTagY(s) {
  if (s.kind === 'base') return -151;
  return s.role === 'outer' ? -145 : -203;
}

export function drawTowerReach(ctx, s, view) {
  if (s.destroyed) return;
  const { local, team } = view;
  const r = s.attackRange;
  const danger = s.team !== team;
  const targeted = danger && s.lockedTargetId != null && s.lockedTargetId === local?.id;
  const nearby = local && Math.hypot(local.x - s.x, local.y - s.y) < r + 175;
  const tower = s.kind === 'turret';
  const open = tower && hasSiegeWave(view.world, s);
  if (danger ? !nearby && s.lockedTargetId == null : !open || !nearby) return;
  const guide = danger && tower && nearby && !targeted && !local.dead &&
    (open || isTankingTower(view.world, s));
  const width = Math.min(7, Math.max(3, 1.95 / (view.cssScale || 1)));
  ctx.save();
  if (!targeted) ctx.setLineDash([12, 9]);
  disk(ctx, s.x, s.y, r, targeted ? '#ef342627' : open ? '#ffd4510b' : '#6228140b',
    targeted ? '#ff624a' : danger ? '#ff9a79d6' : '#ffdc75e0', width * (targeted ? 1.05 : .68));
  if (guide) {
    // The full ring can hit you. Only a road crossing is a way in
    // for a normal shot. A broken line leaves the armour in place.
    ctx.translate(s.x, s.y);
    if (s.worldActor) ctx.rotate(Math.PI);
    ctx.setLineDash(open ? [] : [19, 10]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [start, end] of towerRoadArcs(s)) {
      ctx.moveTo(r * Math.cos(start), r * Math.sin(start));
      ctx.arc(0, 0, r, start, end);
    }
    ctx.lineWidth = width * 2.2;
    ctx.strokeStyle = '#281c0eaa';
    ctx.stroke();
    ctx.lineWidth = width;
    ctx.strokeStyle = '#ffe183';
    ctx.stroke();
  }
  ctx.restore();
}

// Draw above the eaves. From below, an entire short lock line would
// otherwise disappear under the roof just when the player needs to retreat.
export function drawTowerLock(ctx, s, { local, time, cssScale = 1 }) {
  if (!local || local.dead || s.lockedTargetId !== local.id) return;
  ctx.save();
  // Keep the dashes legible across the roof, the road and both banks.
  const width = Math.min(8, Math.max(2.6, 1.95 / cssScale));
  ctx.lineCap = 'round';
  ctx.setLineDash([width * 2.7, width * 2.5]);
  ctx.lineDashOffset = -time * width * 12;
  ctx.beginPath();
  ctx.moveTo(s.x, s.y - beaconHeight(s) / GROUND_SCALE);
  ctx.lineTo(local.x, local.y - 14 / GROUND_SCALE);
  ctx.strokeStyle = '#381223eb';
  ctx.lineWidth = width * 1.86;
  ctx.stroke();
  ctx.strokeStyle = '#ff7456';
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.translate(local.x, local.y);
  for (let i = 0; i < 3; i++) {
    ctx.rotate(TAU / 3);
    polygon(ctx, [58, -10, 58, 10, 43, 0], '#ff6046', '#ffdfac');
  }
  ctx.restore();
}

// A sacred talisman lance arcs from the pagoda finial or jade sanctuary to the target.
export function drawStructureBeam(ctx, s, team) {
  const enemy = s.team !== team;
  const base = s.kind === 'base';
  const sx = s.x + (base ? (enemy ? -10 : 10) : 0);
  const sy = s.y - beaconHeight(s) / GROUND_SCALE;
  const tx = s.laserTargetX;
  const ty = s.laserTargetY - 17 / GROUND_SCALE;
  const color = enemy ? ENEMY : ALLY;
  const gold = enemy ? '#ffb969' : '#ffe38a';
  const heat = Math.min(3, s.targetHeatStacks || 0);
  const timer = Math.max(0, s.laserBeamTimer || 0);
  const progress = Math.max(0, Math.min(1, 1 - timer / .22));
  const opacity = Math.min(1, timer / .09);
  const span = Math.hypot(tx - sx, ty - sy);
  const lift = 22 + Math.min(36, span * .09);
  const cx = (sx + tx) * .5;
  const cy = (sy + ty) * .5 - lift;
  const quadX = u => (1 - u) * (1 - u) * sx + 2 * (1 - u) * u * cx + u * u * tx;
  const quadY = u => (1 - u) * (1 - u) * sy + 2 * (1 - u) * u * cy + u * u * ty;

  const uHead = Math.min(1, .22 + progress * .88);
  const uTail = Math.max(0, uHead - .44);
  const uMid = (uTail + uHead) * .5;
  const hx = quadX(uHead), hy = quadY(uHead);
  const lx = quadX(uTail), ly = quadY(uTail);
  const mx = 2 * quadX(uMid) - .5 * (lx + hx);
  const my = 2 * quadY(uMid) - .5 * (ly + hy);

  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Curved spirit-ribbon wake
  ctx.beginPath();
  ctx.moveTo(lx, ly);
  ctx.quadraticCurveTo(mx, my, hx, hy);
  ctx.strokeStyle = color;
  ctx.lineWidth = 4.2 + heat * 1.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(lx, ly);
  ctx.quadraticCurveTo(mx, my, hx, hy);
  ctx.strokeStyle = '#fff5cf';
  ctx.lineWidth = 1.6 + heat * .4;
  ctx.stroke();

  // Leading winged jade/vermilion talisman shuttle
  const tanX = 2 * (1 - uHead) * (cx - sx) + 2 * uHead * (tx - cx);
  const tanY = 2 * (1 - uHead) * (cy - sy) + 2 * uHead * (ty - cy);
  const scale = 1 + heat * .1;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(Math.atan2(tanY, tanX));
  ctx.scale(scale, scale);
  halo(ctx, -2, 0, 22, 16, gold, .75);
  polygon(ctx, [-20, 0, -8, -7, 13, 0, -8, 7], color, '#fff6d0', 1.4);
  polygon(ctx, [-13, 0, -4, -3.5, 9, 0, -4, 3.5], gold);
  ctx.rotate(Math.PI / 2);
  gem(ctx, 0, -2, 4.5, 7, '#fffbe0', gold);
  ctx.restore();

  // Impact seal flare on target arrival
  if (uHead > .68) {
    const impactAlpha = (uHead - .68) / .32;
    halo(ctx, tx, ty, 20 + heat * 3, 18 + heat * 3, color, impactAlpha * .72);
    disk(ctx, tx, ty, 8 + 10 * impactAlpha, null, gold, 1.8);
  }
  ctx.restore();
}

// Keep the quiet side of the lane clear. A wounded objective, a live
// siege or a deliberate map peek always restores the information.
function showHealth(view, target, range = 520) {
  const hero = view.local;
  return !hero || hero.dead || view.world._camPeek?.active || target.hp < target.maxHp ||
    Math.hypot(target.x - hero.x, target.y - hero.y) <= range;
}

// Lamp anchors are in the same local coordinates as the door posts in
// the four temple meshes. A broken roof never shows a flame.
const lamps = {
  base: [[-20, 16], [31, 8]],
  outer: [[-32, 24], [43, 13]],
  inner: [[-34, 25], [47, 14]],
  high: [[-42, 0], [52, -13]],
};

function lightEaves(ctx, s, red, night) {
  ctx.save();
  ctx.globalAlpha *= night;
  for (const [px, y] of lamps[s.kind === 'base' ? 'base' : s.role] || []) {
    const x = red ? -px : px;
    halo(ctx, x, y + 6, 27, 33, '#ffa137', .8);
    halo(ctx, x, y, 13, 16, '#ffd881', .9);
    ctx.fillStyle = '#fff4af';
    ctx.fillRect(x - 2.5, y - 4.5, 5, 9);
  }
  ctx.restore();
}

export function drawStructure(ctx, s, view) {
  const { visible, team, time, tags } = view;
  const base = s.kind === 'base';
  const radius = base ? 112 : 76;
  const red = s.team !== team;
  const color = red ? '#ff6960' : '#48dfff';
  const ruined = s.destroyed || s.hp <= 0;
  const underRoof = !ruined && visible.some(m => Math.abs(m.x - s.x) < radius + 24 &&
    m.y < s.y && s.y - m.y < (base || s.role === 'outer' ? 222 : 276));
  ctx.save();
  halo(ctx, s.x, s.y, radius * 1.22, radius * 1.14, '#041324', ruined ? .32 : .65);
  const night = view.world.weather?.night || 0;
  if (night && !ruined) {
    halo(ctx, s.x + (red ? -10 : 10), s.y + 64, radius * 1.42, radius * 1.07, '#ffb35a', .42 * night);
  }
  const exposed = !base && !ruined && hasSiegeWave(view.world, s);
  if (!base && !ruined) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(time * .22);
    if (exposed) ctx.setLineDash([18, 24]);
    disk(ctx, 0, 0, 84, null, exposed ? '#ffe086' : color + 'ac', exposed ? 5 : 3);
    ctx.restore();
  }
  stand(ctx, s.x, s.y);
  if (underRoof) ctx.globalAlpha = .42;
  if (!drawSanctuary(ctx, red ? 1 : 0, s, ruined)) {
    gem(ctx, 0, -29, radius * .5, 54, ruined ? '#545e6f' : color);
  } else if (!ruined && night) {
    lightEaves(ctx, s, red, night);
  }
  if (!ruined) {
    const x = base ? (red ? -10 : 10) : 0;
    const y = -beaconHeight(s);
    const hit = (s.hitFlashTimer || 0) > 0;
    const light = hit ? '#ffe0b6' : exposed ? SELF : color;
    halo(ctx, x, y, base ? 42 : 36, base ? 46 : 36, light, hit ? 1 : .65 + .16 * Math.sin(time * 3));
    const size = base ? 10 : s.role === 'high' ? 14 : s.role === 'inner' ? 7 : 11;
    gem(ctx, x, y, size, size * 1.5, light, '#ffffdd');
    const shielded = base && view.towers[s.team];
    const locked = red && s.lockedTargetId != null && s.lockedTargetId === view.local?.id;
    const armour = exposed ? '破甲' : !base && isTankingTower(view.world, s) ? '有甲' : '';
    // The jade has no separate tower-lock instruction in the HUD.
    const showLock = locked && (base || !view.objectiveVisible);
    const title = showLock ? '锁定你' : base ? shielded ? '灵玉 · 有盾' : '灵玉'
      : armour ? s.name + ' · ' + armour : s.name;
    // Keep the bar visible between shots, including a distant allied tower.
    const engaged = exposed || s.lockedTargetId != null || s.laserBeamTimer > 0 || s.underAttackCd > 0;
    const quietAlly = !red && view.local && !view.local.dead && !view.world._camPeek?.active &&
      s.hp >= s.maxHp && (view.crowded || (!base && !inTowerRing(s, view.local)));
    if (!s.obscured && (engaged || (!quietAlly && showHealth(view, s)))) {
      tags.push({
        target: s, title, color, y: roofTagY(s), large: base || exposed, exposed,
        compactTitle: !showLock && armour ? armour : title,
        value: shielded && !locked && s.hp >= s.maxHp ? null : Math.ceil(s.hp),
      });
    }
  }
  ctx.restore();
}

// Berries stay rooted on the food patch, away from the hero's feet.
// The family takes them back to the nest. There is no loose pickup.
function foodPatch(ctx, camp, view) {
  const bird = camp.kind === 'blue_buff';
  const site = feedingSite(camp);
  const sign = Math.sign(bird ? site.y - camp.homeY : site.x - camp.homeX);
  const bending = !view.reduced && camp.habit === 'eat' ? 4 * Math.sin(view.time * 6) : 0;
  const fed = camp.habit === 'carry' || camp.habit === 'share' || camp.habit === 'home';
  ctx.save();
  ctx.translate(site.x + (bird ? -6 : 30) * sign, site.y + (bird ? 24 : 4) * sign);
  halo(ctx, 0, 0, 29, 14, '#11281d', .64);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    polygon(ctx, [0, 2, 10, -15, 21, -18, 17, -8], '#4c9a5e', '#213d36');
    polygon(ctx, [0, 2, 18, -5, 29, 0, 15, 5], '#8ec04d', '#31503d');
    const x = 10 + side * bending, y = side === 1 ? -9 : -14;
    if (bird) {
      polygon(ctx, [0, 2, x - 2, y, x + 2, y], '#b1c668');
      if (!fed) polygon(ctx, [x, y + 4, x - 4, y - 4, x + 3, y - 12, x + 5, y - 6], '#ffcd5c', '#895522');
    } else if (!fed) {
      disk(ctx, x, y, 7, '#f45d2c', '#742f29', 1.5);
      disk(ctx, x + 2, y - 3, 2, '#ffdb79');
    }
    ctx.restore();
  }
  ctx.restore();
}

export function drawWildRange(ctx, camp, view) {
  if (camp.alive && camp.hasYoung && camp.habit && !view.crowded) foodPatch(ctx, camp, view);
  if (camp.alive && camp.kind === 'overlord' && view.world.practice?.scene === 'fang') {
    ctx.save();
    ctx.setLineDash([10, 8]);
    disk(ctx, camp.x, camp.y, FANG_TAKE_RADIUS, null, '#ffe08c', 3);
    ctx.restore();
  }
  if (camp.aoeFlashTimer > 0) {
    ctx.save();
    ctx.translate(camp.x, camp.y);
    ctx.globalAlpha *= Math.min(1, camp.aoeFlashTimer * 5);
    const col = camp.kind === 'tyrant' ? '#ffd989' : '#c8ffff';
    for (let i = 0; i < 7; i++) {
      ctx.rotate(TAU / 7);
      const r = camp.aoeRadius * (.92 - (i % 3) * .09);
      polygon(ctx, [26, 1, r * .48, -7, r * .58, 8, r, -6, r * .59, 15, r * .48, 1], col, '#452819a3', 2);
    }
    ctx.restore();
  }
  if (camp.dropTime > 0) {
    const { flight, contested } = fangControl(camp, view.visible);
    const arc = 4 * flight * (1 - flight);
    const lift = view.reduced ? 33 : 33 + (flight > 0 ? 112 * arc : Math.sin(view.time * 3.6) * 4);
    const rim = contested ? '#ff8568' : '#ffdf75';
    ctx.save();
    disk(ctx, camp.x, camp.y, FANG_TAKE_RADIUS, contested ? '#f45a462e' : '#ffce512e', rim, 3.5);
    stand(ctx, camp.x, camp.y, lift);
    halo(ctx, 0, 0, 52, 44, '#ffb22b', .9);
    drawFang(ctx, 0, 0, 1);
    // The tooth can arc behind a player. Keep its countdown on the rim
    // and place it only after the heroes' health bars have been reserved.
    const title = contested ? '争夺中' : flight > 0 ? '即将落牙' : '穷奇牙';
    view.tags.push({ target: camp, fang: true, title, value: Math.ceil(camp.dropTime) + 's', color: rim });
    ctx.restore();
  } else if (!camp.alive && camp.respawnTimer > 0 && view.local) {
    const nest = { x: camp.homeX ?? camp.x, y: camp.homeY ?? camp.y };
    if (Math.hypot(view.local.x - nest.x, view.local.y - nest.y) < 345 &&
        !view.visible.some(m => Math.hypot(m.x - nest.x, m.y - nest.y) < 114)) {
      drawGroundLabel(ctx, view, nest, 0, Math.ceil(camp.respawnTimer) + 's', '#fff3d0e6', 13 * view.textScale);
    }
  }
}

// The four guard and ranged rows occupy slots 2 through 5.
const shoalLabels = { cruise: '巡游', seek: '逐食', feed: '觅食', return: '回游' };
const wildFrames = { blue_buff: 0, red_buff: 1, fledgling: 8, young_ape: 9, flood_ape: 6, earth_boar: 7, heluo: 10 };

export function drawWild(ctx, camp, view) {
  const { x, y, r, name, kind } = camp;
  const { angle, pose, lift, big, habit, activity } = wildMotion(camp, view);
  const col = camp.color || SELF;
  const frame = big ? null : wildFrame(wildFrames[kind], angle, pose, habit);
  const visit = view.world.practice;
  const watching = visit?.roam ? !camp.parentId : visit?.observation && visit.camp.id === camp.id;
  const scale = camp.parentId ? .73 : kind === 'heluo' ? .88 : 1;
  ctx.save();
  if (big) {
    ctx.save();
    ctx.translate(x, y);
    drawSunShadow(ctx, kind, angle, pose, GUARDIAN_SCALE, lift);
    ctx.restore();
  } else {
    drawSmallShadow(ctx, x, y, frame, lift, scale);
  }
  halo(ctx, x, y, r * 1.54, r, '#061e25', .55);
  stand(ctx, x, y, lift);
  if (big) {
    if (view.visible.some(m => Math.abs(m.x - x) < 50 && m.y > y - 95 && m.y < y + 40)) {
      ctx.globalAlpha *= .5;
    }
    drawFigure(ctx, kind, angle, pose, GUARDIAN_SCALE);
  } else {
    ctx.scale(scale, scale);
    if (!drawSmallFigure(ctx, frame)) gem(ctx, 0, -25, 19, 26, col);
  }
  if (camp.hitFlashTimer > 0) halo(ctx, 0, -30, 38, 29, '#ffffbc', .9);
  if (camp.parentId) {
    if (camp.hp < camp.maxHp) {
      const top = kind === 'fledgling' ? -62 : -72;
      ctx.fillStyle = INK;
      ctx.fillRect(-23, top, 46, 8);
      ctx.fillStyle = camp.accent;
      ctx.fillRect(-21, top + 2, Math.max(1, 42 * camp.hp / camp.maxHp), 4);
    }
  } else if (watching || big || camp.strike || camp.aggroTargetId != null || showHealth(view, camp, camp.leashDist)) {
    const idle = camp.hp >= camp.maxHp;
    const state = watching && kind === 'heluo' ? shoalLabels[activity]
      : resting(camp) || watching || camp.habit === 'calm' || camp.habit === 'listen' ? habitText(camp) : '';
    if (view.world.practice?.observation && !watching && camp.habit && idle) {
      ctx.restore();
      return;
    }
    const title = state ? name + ' · ' + state : CAMP_LABELS[kind];
    view.tags.push({
      target: camp, title: idle ? title : name, color: SELF,
      y: big ? -95 : watching && camp.hasYoung ? (kind === 'blue_buff' ? -99 : -119) : -70, large: big, value: idle ? null : Math.ceil(camp.hp),
    });
  }
  ctx.restore();
}

const TOWER_BAR = 96;
const SHORT_TOWER_BAR = 52;

// Keep height relative to the feet. A moving youngster or the return
// of the tower lock should not send the caption back across the figure.
function recentHeight(view, key) {
  const last = key && view.objectiveTags?.get(key);
  return last && last.team === view.team && last.width === view.width &&
    last.height === view.height && view.now - last.now < .65 ? last.y : null;
}

function towerSlot(view, tower, x, foot, positions, gap, halfWidth, above, lastY) {
  const scale = view.textScale;
  const roof = positions[0];
  const height = beaconHeight(tower);
  const below = positions[2];
  positions.push(below - gap * .7, tower.r * .8, -height * .44, -tower.r * .26, -height * .72);
  if (lastY != null) positions.sort((a, b) => Math.abs(a - lastY) - Math.abs(b - lastY));

  const room = (cx, y, w, top) => roomForLabel(view, cx, foot + y, w, top, 9);
  for (const shift of [0, -tower.r * .6, tower.r * .6]) {
    const y = positions.find(h => (!shift || (h <= tower.r && h >= roof)) && room(x + shift, h, halfWidth, above));
    if (y != null) return { x: x + shift, y, short: false };
  }

  // The hero bars and controls have priority. Look for an unoccupied
  // strip down the roof or at the foot before omitting tower HP.
  for (const width of [TOWER_BAR, SHORT_TOWER_BAR]) {
    const slot = barSlot(room, tower, width, x, roof, lastY, scale, gap, positions);
    if (slot) return slot;
  }
}

function barSlot(room, tower, width, x, roof, lastY, scale, gap, positions) {
  const half = width / 2 + 2;
  for (const cx of [x, x - tower.r, x + tower.r]) {
    if (lastY != null && room(cx, lastY, half, 4)) return { x: cx, y: lastY, short: true, width };
    for (let h = tower.r * 1.65; h >= roof - gap * 1.8; h -= 6 * scale) {
      if (room(cx, h, half, 4)) return { x: cx, y: h, short: true, width };
    }
    const y = positions.find(h => room(cx, h, half, 4));
    if (y != null) return { x: cx, y, short: true, width };
  }
  return null;
}

export function drawObjectiveTag(ctx, tag, view) {
  const { textScale: scale, bars } = view;
  const { target: s, color, title, value, large, fang } = tag;
  const tower = s.kind === 'turret';
  if (tower && bars.some(mark => mark.objective === s)) return;
  // Keep the bar steady as the tower acquires its target. On a short
  // screen fit the lock / armour state and HP into the same row.
  const normal = fang ? 14 : 13;
  const font = fieldTextSize(view, normal * scale, fang ? 11 : 10.5) / scale;
  const compact = tower && font > normal;
  const label = compact ? tag.compactTitle ?? title : title;
  const text = value == null ? label : label + ' ' + value;
  const span = captionWidth(ctx, text, font);
  const boost = fang ? font / normal : 1;
  let width = fang ? Math.max(104 * boost, span + 34 * boost) : tower ? TOWER_BAR : large ? 112 : 88;
  let halfWidth = Math.max(width / 2 + 2, span / 2 + Math.max(3, font * .2));
  let x = fitLabelX(view, s.x, halfWidth + 2);
  if (x === null) return;
  const foot = s.y * GROUND_SCALE;
  const below = (s.r ?? 0) + 34 * scale;
  const gap = Math.max(32 * boost, font + 16) * scale;
  const rim = FANG_TAKE_RADIUS * GROUND_SCALE + 21 * scale * boost;
  const positions = fang ? [rim, -rim, rim + gap, -rim - gap, -rim - gap * 2]
    : [tag.y, tag.y - gap, below, below + gap, tag.y - gap * 2];
  let above = fang ? 13 * boost : font + 10;
  const lower = fang ? 13 * boost : 9;
  const key = tower || s.hasYoung ? s.worldActor ?? s : null;
  const lastY = recentHeight(view, key);
  let y, short = false;
  if (tower) {
    const slot = towerSlot(view, s, x, foot, positions, gap, halfWidth, above, lastY);
    if (!slot) return;
    ({ x, y, short } = slot);
    if (short) {
      width = slot.width;
      halfWidth = width / 2 + 2;
      above = 4;
    }
  } else {
    if (lastY != null) positions.sort((a, b) => Math.abs(a - lastY) - Math.abs(b - lastY));
    y = positions.find(h => roomForLabel(view, x, foot + h, halfWidth, above, lower));
    if (y == null) return;
  }
  if (key) view.objectiveTags?.set(key, { team: view.team, width: view.width, height: view.height, now: view.now, y });
  bars.push({ objective: s, x, y: foot + y, halfWidth, above, below: lower });
  ctx.save();
  stand(ctx, x, s.y);
  ctx.translate(0, y);
  ctx.scale(scale, scale);
  if (fang) {
    ctx.scale(boost, boost);
    const half = width / (2 * boost);
    roundRectPath(ctx, -half, -12, half * 2, 24, 12);
    ctx.fillStyle = '#132327e8';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    drawFang(ctx, 13 - half, 0, .33);
    caption(ctx, text, 8, 0, '#fff1ba', normal);
    ctx.restore();
    return;
  }
  const ratio = Math.max(0, Math.min(1, (tower ? Math.ceil(s.hp) : s.hp) / Math.max(1, s.maxHp)));
  ctx.fillStyle = INK;
  ctx.fillRect(-width / 2 - 2, -1, width + 4, 9);
  ctx.fillStyle = color;
  const trim = short && width === SHORT_TOWER_BAR ? 5 : 0;
  ctx.fillRect(-width / 2 + trim, 1, (width - 2 * trim) * ratio, 5);
  const accent = tag.exposed ? '#ffe183' : '#fff9e5';
  if (short) {
    // Miniature roof and pillar at each end distinguish the tower from a hero.
    for (const x of [-width / 2 + 3, width / 2 - 3]) {
      polygon(ctx, [x - 4, 2, x, -3, x + 4, 2, x + 2, 2, x + 2, 7, x - 2, 7, x - 2, 2], accent, INK, 1.5);
    }
  } else {
    caption(ctx, text, 0, -12 - (font - 13) / 2, accent, font);
  }
  ctx.restore();
}
