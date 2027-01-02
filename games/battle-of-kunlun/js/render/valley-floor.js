import { drawExposedBed } from './exposed-bed.js';
import { exposedReach } from '../core/river-current.js';
import { drawHillsides } from './hillside.js';
import { nightInsects, rainfall, snowCover, valleyWind } from '../core/river-weather.js';
import { freshFire } from '../core/world-reactions.js';
import { drawBoughs, drawShoots } from './woodland.js';
import { RIPE, THICKET, reedsAt, stubbleAt } from '../core/reeds.js';
import { aboveWater } from '../core/stone-ford.js';
import { drawRiverShoals, drawValleyLife } from './phenology.js';
import { drawChannels, drawCurrents } from './river-current.js';
import { drawRiverWeather } from './river-weather.js';
import { lineBlockedByWalls } from '../core/math.js';
import { alertRadius } from '../core/wild-strike.js';
import { hashCoords } from '../../../../shared/rng.js';
import { lanePoint, laneProjection } from '../core/lanes.js';
import { ARENA_TURRETS, LANES, LANE_PATHS, RIVER_BANKS, TEAM_BLUE, WORLD_W, WORLD_H, laneHalfWidth, riverPoint, riverWidth } from '../core/constants.js';
import { GROUND_SCALE, hasWaterPath, RISE_SCALE, VALLEY_MARGIN } from '../core/valley.js';
import { drawPasses } from './mountain-passes.js';
import { drawGardenBase, drawGardenRow, drawProp, drawRootStage, terrainSheet, passSheet } from './sprites.js';
import { drawLairReliefs } from './lair-marks.js';
import { drawGroundLabel } from './nameplate.js';
import { dangerEdge, SELF, INK, TAU, stand, disk, gem, halo, polygon } from './space.js';

function drawFord(ctx, t) {
  // Two fish remain below cast outlines and footprints.
  ctx.save();
  ctx.translate(WORLD_W / 2, WORLD_H / 2);
  ctx.rotate(t * .39);
  for (let i = 0; i < 2; i++) {
    ctx.rotate(Math.PI);
    ctx.save();
    ctx.translate(44, 0);
    ctx.rotate(Math.sin(t * 2.3) * .09);
    ctx.fillStyle = i ? '#dcfff290' : '#005362a3';
    ctx.beginPath();
    ctx.moveTo(2, 31);
    ctx.bezierCurveTo(-14, 22, -21, 4, -4, -25);
    ctx.lineTo(-11, -42);
    ctx.lineTo(0, -36);
    ctx.lineTo(12, -39);
    ctx.lineTo(1, -24);
    ctx.bezierCurveTo(1, -10, 22, 18, 2, 31);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// Follow the two sculpted cascades at the ends of Weak Water. Quick
// downward glints and slow foam share a clock with the ford and stop when
// the player pauses. No particle state or randomness enters simulation.
function drawCascade(ctx, time, outlet) {
  const rise = RISE_SCALE / GROUND_SCALE;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 42; i++) {
    const t = (hashCoords(i, 12) + time * (.75 + .74 * hashCoords(i, 24))) % 1;
    const x = outlet ? WORLD_W - 179 + (i * 53) % 158 : -117 + (i * 37) % 204;
    const y = outlet ? WORLD_H - 13 + Math.sin(x / 27) * 5 + Math.sin(x / 9) * 1.7 : 23;
    if (i % 3) {
      const k = t * (.38 + .62 * t);
      const top = -91 - rise * (225 + Math.sin(x / 50) * 27);
      const u = outlet ? x + k * 60 : x + k * 22;
      const v = outlet ? y + k * (80 + rise * 225) : top + k * (-66 - top);
      ctx.globalAlpha = .48 * Math.sin(t * Math.PI);
      ctx.strokeStyle = '#d2fffb';
      ctx.lineWidth = 1.6 + i % 4;
      ctx.beginPath();
      ctx.moveTo(u, v);
      ctx.lineTo(u + (outlet ? 5 : 2) * (1 + t), v + 17 + t * 29);
      ctx.stroke();
    } else {
      ctx.globalAlpha = .67 * (1 - t);
      disk(ctx, x + (outlet ? 0 : 24), y + 14 * t - Math.sin(TAU * .5 * t) * 19,
        2 + 3 * t, '#dcfffa');
    }
  }
  ctx.restore();
}

// The simulation starts immediately even on a slow connection. Keep the
// banks, collision contours and lane visible until the full ground decodes.
function drawSurvey(ctx, world) {
  ctx.fillStyle = '#315951';
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  ctx.strokeStyle = '#81928a';
  ctx.lineJoin = 'round';
  for (const lane of LANES) {
    const path = LANE_PATHS[lane];
    ctx.lineWidth = 2 * laneHalfWidth(lane, path[0]);
    ctx.beginPath();
    ctx.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
    ctx.stroke();
  }
  ctx.beginPath();
  for (const p of RIVER_BANKS) ctx.lineTo(p.x, p.y);
  ctx.fillStyle = '#238993';
  ctx.fill();
  ctx.lineCap = 'round';
  for (const o of world.obstacles) {
    ctx.lineWidth = o.r * 2;
    ctx.strokeStyle = '#172f37';
    ctx.beginPath();
    ctx.moveTo(o.x1, o.y1);
    ctx.lineTo(o.x2, o.y2);
    ctx.stroke();
  }
}

// Both cameras see the same stone roads. The tower's projected position,
// not its original lane name, selects the inlay on this side of the deck.
const TERRACES = ARENA_TURRETS.filter(t => t.role === 'high').map(tower => {
  const { lane, team } = tower;
  const along = laneProjection(tower, lane, team).along;
  const p = lanePoint(lane, team, along - 178);
  const x = team === TEAM_BLUE ? 0 : WORLD_W;
  const y = team === TEAM_BLUE ? WORLD_H : 0;
  const radius = Math.hypot(p.x - x, p.y - y);
  const center = Math.atan2(p.y - y, p.x - x);
  const span = (laneHalfWidth(lane, p) - 10) / radius;
  const tile = 2 * radius * span / 5;
  return {
    tower, p, x, y, radius, start: center - span, end: center + span,
    line: team === TEAM_BLUE ? '#7ee7ffcf' : '#ff9885e0',
    paving: [tile - 4, 4], remains: [tile - 4, tile * 3 + 4],
    rim: [tile - 12, 12], jade: [tile - 16, 16],
  };
});

const SOLID = [];

function stoneArc(ctx, step, from, to, radius, width, color) {
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(step.x, step.y, radius, from, to);
  ctx.stroke();
}

function drawHighGroundTerraces(ctx, structures, inView) {
  ctx.save();
  ctx.lineCap = 'butt';
  for (const step of TERRACES) {
    if (!inView(step.p.x, step.p.y, 150)) continue;
    let broken = false;
    for (const s of structures) {
      if (s.x === step.tower.x && s.y === step.tower.y) {
        broken = s.destroyed;
        break;
      }
    }
    const { radius, start, end } = step;
    // Separate stone tiles let the paving show through. Lose the center
    // stones when a tower falls so the gap also reads without color.
    const gap = 4 / radius;
    const inset = 8 / radius;
    ctx.setLineDash(broken ? step.remains : step.paving);
    stoneArc(ctx, step, start + gap / 2, end, radius + 2, 32, '#344848ab');
    stoneArc(ctx, step, start + gap / 2, end, radius, 26, '#bcbfa7c7');
    if (!broken) {
      ctx.setLineDash(step.rim);
      stoneArc(ctx, step, start + gap * 1.5, end, radius, 16, '#425759dc');
      ctx.setLineDash(step.jade);
      stoneArc(ctx, step, start + inset, end, radius, 9, step.line);
    }
    ctx.setLineDash(SOLID);
    stoneArc(ctx, step, start, start + inset, radius, 32, '#d7b16f');
    stoneArc(ctx, step, end - inset, end, radius, 32, '#d7b16f');
  }
  ctx.restore();
}

// A track under the player's next few steps, on the same boundary the
// hunt checks. The projected camp never needs to disclose its target.
export function drawCampSigns(ctx, w, view) {
  const pilot = view.local;
  if (!pilot || pilot.dead || pilot.ghostTimer > 0) return;
  for (const camp of w.neutrals || []) {
    if (!camp?.alive || camp.parentId || camp.obscured || camp.returning || camp.settleTimer > 0) continue;
    const hx = camp.homeX ?? camp.x;
    const hy = camp.homeY ?? camp.y;
    if (!view.inView(hx, hy, camp.leashDist + 36)) continue;
    const engaged = !!(camp.aggroTargetId || camp.chasing || camp.alert || camp.strike || camp.aoeWindup > 0);
    if (w.practice?.roam && !engaged) continue;
    const radius = engaged ? camp.leashDist : alertRadius(camp);
    const dx = pilot.x - hx, dy = pilot.y - hy;
    const distance = Math.hypot(dx, dy);
    const gap = Math.abs(distance - radius);
    if (gap >= 75 || lineBlockedByWalls(camp.x, camp.y, pilot.x, pilot.y, w.obstacles)) continue;
    if (camp.kind === 'heluo' && !hasWaterPath(w, camp, pilot)) continue;
    ctx.save();
    ctx.translate(hx + dx / distance * radius, hy + dy / distance * radius);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.globalAlpha *= Math.min(1, (75 - gap) / 38);
    if (engaged) {
      // A pair of broken drag marks pointing home, even for a boss
      // that never leaves the pit. This is not a second attack tell.
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(1, side);
        polygon(ctx, [-13, 13, 6, 21, 0, 24, 9, 37, -5, 28, -2, 24], '#ffda91', '#6d3826', 2.5);
        ctx.restore();
      }
    } else {
      for (let i = -1; i <= 1; i++) {
        const y = i * 14;
        const end = 24 - Math.abs(i) * 7;
        polygon(ctx, [-13, y - 3, 0, y - 4, end, y + 2, 0, y + 3],
          camp.isBoss ? '#ff9863' : '#ffe388', '#573023', 2.5);
      }
    }
    ctx.restore();
  }
}

export function drawArenaDeck(ctx, w, view) {
  const { inView, time } = view;
  const margin = VALLEY_MARGIN;
  const atlas = passSheet();
  const sheet = !atlas && w.openPasses ? null : terrainSheet();
  ctx.save();
  if (sheet) {
    ctx.drawImage(sheet, -margin, -margin, WORLD_W + margin * 2, WORLD_H + margin * 2);
    if (time && !(w.dryBanks & 1) && inView(0, -145, 228)) drawCascade(ctx, time, false);
    if (time && !(w.dryBanks & 2) && inView(WORLD_W - 85, WORLD_H + 150, 228)) drawCascade(ctx, time, true);
  } else {
    drawSurvey(ctx, w);
  }
  if (w.dryBanks) drawExposedBed(ctx, w.dryBanks, view);
  view.survey = !sheet;
  drawPasses(ctx, w, view, sheet && atlas);
  drawHillsides(ctx, w.weather, view);
  drawChannels(ctx, w, view);
  drawHighGroundTerraces(ctx, w.structures || ARENA_TURRETS, inView);
  if (w.weather) drawRiverWeather(ctx, w, view);
  if (w.weather && sheet) drawValleyLife(ctx, w, view);
  drawLairReliefs(ctx, w.neutrals, view);
  if (!view.clean) drawCampSigns(ctx, w, view);
  ctx.restore();
}

// Calm glints stay in place so only the drifting leaves indicate
// direction. Reuse the two moving endpoints even in a wide shot.
const shineStart = {}, shineEnd = {};
export function drawRiverSurface(ctx, w, view) {
  const { time, inView } = view;
  ctx.save();
  drawRiverShoals(ctx, w, view);
  drawCurrents(ctx, w, view);
  if (w.dryBanks !== 3 && inView(WORLD_W / 2, WORLD_H / 2, 158)) drawFord(ctx, time);
  if (time && w.dryBanks !== 3) {
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#c8fff5a0';
    ctx.beginPath();
    const run = Math.hypot(WORLD_W, WORLD_H) - 260;
    // Thin the same glints instead of switching the whole bend off
    // when one more fighter joins. Keep the ridge clip at every level.
    const stride = view.crowded || view.detail === false ? 4 : 1;
    for (let i = 0; i < run / 22; i += stride) {
      const u = (i * 193) % run - run / 2 + 4 * Math.sin(time * 1.4 + i);
      const v = (hashCoords(i, 45) - .5) * riverWidth(u) * 1.75;
      const start = riverPoint(u, v, shineStart);
      if (!inView(start.x, start.y, 26) || exposedReach(w.dryBanks, start.x, start.y) || aboveWater(w.weather, start.x, start.y, w.zones)) continue;
      const end = riverPoint(u + 13 + 11 * Math.sin(i + time * 2), v, shineEnd);
      if (aboveWater(w.weather, end.x, end.y, w.zones)) continue;
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
    }
    ctx.stroke();
  }
  for (const d of w.groundDecals || []) {
    if (!inView(d.x, d.y, d.radius)) continue;
    const frost = d.style === 'frost';
    const rem = d.life / d.maxLife;
    halo(ctx, d.x, d.y, d.radius, d.radius, frost ? '#8bdcfa' : '#232126', .34 * rem);
  }
  ctx.restore();
}

// No canopy, cover ring or fireflies until the reeds have grown back.
function drawLowReeds(ctx, b, patch, time, view) {
  const growth = 1 - patch.life / patch.maxLife;
  ctx.save();
  halo(ctx, b.x, b.y, b.r * 1.28, b.r * 1.28, '#201c21', .76);
  stand(ctx, b.x, b.y);
  if (!drawRootStage(ctx, growth, b.r / 90)) {
    // A brief fallback while the small, deferred root sheet decodes.
    ctx.scale(1, GROUND_SCALE);
    for (let i = 0; i < 46; i++) {
      const x = Math.cos(i * 2.4) * Math.sqrt(i / 46) * b.r;
      const y = Math.sin(i * 2.4) * Math.sqrt(i / 46) * b.r;
      disk(ctx, x, y, 13, i % 2 ? '#382f29' : '#242528');
      polygon(ctx, [x - 3, y, x + 5, y - 12, x + 2, y], i / 50 < growth ? '#a8ca5a' : '#dca574');
    }
  }
  ctx.restore();
  if (!freshFire(view.world, patch)) return;
  halo(ctx, b.x, b.y, 144, 136, '#ffa842', .23 + .24 * view.light);
  if (view.reduced) return;
  const age = patch.maxLife - patch.life;
  ctx.save();
  ctx.globalAlpha = .86 * (1 - age / 2);
  for (let i = 0; i < 11; i++) {
    const x = b.x + Math.cos(i * 2.4) * i * 6 + Math.sin(time * 4 + i) * 4;
    const y = b.y + Math.sin(i * 2.4) * i * 6 - 9 - (i * 7 + age * 26) % 33;
    halo(ctx, x, y, 8, 9, '#f86b30', .68);
    disk(ctx, x, y, 1.7, '#ffdb8b');
  }
  ctx.restore();
}

function bankEdge(ctx, patch, local, distance, field) {
  const brush = !!field;
  const { x, y, r } = patch;
  const near = 1 - Math.abs(distance - r) / (brush ? 36 : 66);
  if (!(near > 0) || !local || local.dead) return;
  ctx.save();
  ctx.translate(x, y);
  const facing = Math.atan2(local.y - y, local.x - x);
  ctx.rotate(facing);
  ctx.globalAlpha *= Math.min(1, near * 2);
  // The two tips land exactly on the collision edge. The pigment and
  // the split end of each leaf stay on the inner bank.
  for (const side of [-1, 1]) {
    const angle = side * Math.min(1.04, (brush ? 67 : 78) / r);
    if (brush && reedsAt(field, x + r * Math.cos(facing + angle), y + r * Math.sin(facing + angle), patch)) continue;
    ctx.save();
    ctx.rotate(angle);
    ctx.scale(1, side);
    if (brush) polygon(ctx, [r, 0, r - 3, 15, r - 18, 24, r - 13, 8],
      '#ddff9d', '#224731', 2.5);
    else polygon(ctx, [r - 8, -20, r, 0, r - 4, 28, r - 10, 6],
      '#a5ffef', '#145054', 2.6);
    ctx.restore();
  }
  ctx.restore();
}

// Each cell is a row of complete stalks, not a horizontal slice through
// the painting. Root locations stay fixed as the wind passes through.
function drawFronds(ctx, row) {
  ctx.save();
  // The same root, shear and height in a single upright transform.
  ctx.transform(row.width, 0, -row.breeze * row.height, row.height / GROUND_SCALE, row.x, row.y);
  ctx.globalAlpha *= row.alpha;
  if (row.wood && row.index % 2) drawBoughs(ctx, row);
  else drawGardenRow(ctx, row.palette, row.index, row.pack);
  ctx.restore();
}

// Only figures already present in the surveyed scene may soften a
// foreground bough. A hidden occupant cannot make a crown transparent.
function overlapsCrown(actors, x, y, radius) {
  for (let i = 0; i < actors?.length; i++) {
    const a = actors[i];
    if (!a.dead && a.alive !== false && !a.obscured && Math.abs(x - a.x) < radius &&
        y >= a.y - 2 && y < a.y + radius * 1.16) return true;
  }
  return false;
}

function drawReeds(ctx, b, view, field, bodies, growth) {
  const sky = field.weather;
  const { local, time, reduced } = view;
  const distance = local && !local.dead ? Math.hypot(local.x - b.x, local.y - b.y) : Infinity;
  const size = b.r / 90;
  // The same patch looks the same when the camera returns. Adjacent
  // roots vary independently without moving the shared cover edge.
  const palette = hashCoords(b.x, b.y, 5) > .5 ? 1 : 0;
  const light = 1 - (sky?.night || 0) * .26;
  const gust = valleyWind(sky, b.x, b.y) * (.083 + .037 * Math.sin(time * 3.6 + b.x * .006));
  const breeze = !reduced && time ? Math.sin(b.y + time * 1.75) * .022 + gust : 0;
  ctx.save();
  halo(ctx, b.x, b.y, b.r * 1.3, b.r * 1.3, '#09251d', .76);
  stand(ctx, b.x, b.y);
  ctx.globalAlpha *= light;
  if (bodies && drawGardenBase(ctx, palette, size)) {
    const rows = view.layers?.fronds;
    const pack = snowCover(sky);
    const across = Math.max(0, Math.abs((local?.x ?? Infinity) - b.x) - b.r * .6);
    for (let index = 0; index < 7; index++) {
      const y = b.y + (index - 3) * 30 * size;
      // A stalk can lean over the next row. Soften only the neighbours
      // of our own feet. Hidden opponents cannot disturb these leaves.
      const near = distance < b.r + 90 ? Math.hypot(across, local.y - y) : Infinity;
      const alpha = light * (1 - .68 * Math.max(0, Math.min(1, (87 - near) / 62)));
      const key = b.id * 7 + index;
      let layer = rows?.[key];
      if (!layer) {
        layer = { depth: y, draw: drawFronds, body: { index } };
        if (rows) rows[key] = layer;
      }
      layer.depth = y;
      const row = layer.body;
      row.x = b.x;
      row.y = y;
      row.palette = palette;
      row.width = hashCoords(b.x, b.y, 37 + index) > .5 ? -size : size;
      row.height = size * (1 - .09 * pack) * (.82 + .29 * hashCoords(b.x, b.y, 52 + index));
      row.wood = b.wood;
      row.growth = growth;
      if (growth < RIPE) row.height *= .69 + .31 * (growth - THICKET) / (RIPE - THICKET);
      row.pack = pack;
      row.alpha = alpha;
      if (b.wood && index % 2) {
        row.x += b.r * (hashCoords(b.x, b.y, index) - .5) * .39;
        row.height *= .78 + hashCoords(b.y, b.x, index) * .31;
        if (overlapsCrown(field.neutrals, row.x, y, b.r) ||
            overlapsCrown(field.mechs, row.x, y, b.r)) row.alpha = Math.min(.38, alpha);
      }
      row.breeze = breeze;
      // A complete reed tile extends 128 either side and 80 above its
      // root. The wider fruit crowns have their own bounds and depth.
      if (!row.wood && !view.inView(row.x, y, 128 * size + 80 * Math.abs(breeze) * row.height + 24,
        80 * row.height / GROUND_SCALE + 24)) continue;
      bodies.push(layer);
    }
  } else {
    // Keep a complete silhouette while either sheet is still loading.
    if (breeze) ctx.transform(1, 0, -breeze, 1, 0, 0);
    ctx.globalAlpha *= 1 - .50 * Math.max(0, Math.min(1, (b.r + 20 - distance) / 42));
    if (!drawProp(ctx, palette, size)) {
      ctx.scale(b.r / 88, b.r * GROUND_SCALE / 88);
      for (let i = 0; i < 13; i++) {
        ctx.rotate(2.4);
        const tip = 78 + (i % 3) * 5;
        polygon(ctx, [-3, 20, 34, -42, tip, -7, 38, -5, 47, 16, 20, 31],
          i % 3 ? '#306040' : '#2a503a', '#698a4b', 2);
        polygon(ctx, [8, 8, 32, -17, tip - 12, -9, 25, -5], '#86a851');
      }
    }
  }
  ctx.restore();

  bankEdge(ctx, b, local, distance, field);

  // Fireflies emerge around the clump when the rain lets up. Their
  // places depend only on its roots, never on who's in cover.
  const glow = nightInsects(sky, rainfall(sky, b.x, b.y));
  if (glow > .08 && !reduced && !view.crowded && view.detail !== false) {
    ctx.save();
    for (let i = 0; i < 9; i++) {
      const seed = hashCoords(b.x, b.y, i);
      const phase = seed * 31 + time * (1.1 + seed);
      const beat = .5 + .5 * Math.sin(phase * 1.28);
      if (beat < .36) continue;
      const a = i * 2.4 + seed;
      const x = b.x + Math.cos(a) * b.r * .92 + 12 * Math.sin(phase);
      const y = b.y + Math.sin(a) * b.r * .91 + 7 * Math.cos(phase * .87) - 27;
      ctx.globalAlpha = glow * beat * beat;
      halo(ctx, x, y, 17, 17, '#e2ff63', .77);
      disk(ctx, x, y, 2.6, '#ffffba');
    }
    ctx.restore();
  }
}

// The narrow end points to the opposite bank. The three washes stop
// the instant the passage closes. None of them is a separate pickup.
function drawGateFlow(ctx, gate, exit, distance, time) {
  const near = distance <= gate.r;
  const ready = gate.cd <= 0;
  const r = gate.r;
  ctx.save();
  ctx.translate(gate.x, gate.y);
  ctx.rotate(Math.atan2(exit.y - gate.y, exit.x - gate.x));
  ctx.lineCap = 'round';
  if (distance < r + 159) {
    ctx.lineWidth = near ? 3.4 : 2;
    ctx.strokeStyle = ready ? gate.color : '#9bacb6';
    ctx.globalAlpha *= near ? .9 : .46 * (r + 159 - distance) / 159;
    for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      if (!a && ready) continue;
      ctx.beginPath();
      ctx.arc(0, 0, r, a - .32, a + .32);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (ready) {
    ctx.strokeStyle = exit.color;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(1, side);
      for (let i = 0; i < 3; i++) {
        const t = (i / 3 + time * .65) % 1;
        ctx.globalAlpha = (near ? .89 : .56) * Math.sin(t * Math.PI);
        ctx.lineWidth = 3.6 - 1.8 * t;
        ctx.beginPath();
        const x = -21 + 83 * t;
        ctx.moveTo(x, 49 - 8 * t * t);
        ctx.quadraticCurveTo(x + 22, 47 - 15 * t, x + 37, 39 - 26 * t);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (distance < r + 159) {
      ctx.lineWidth = near ? 5 : 4;
      ctx.beginPath();
      ctx.moveTo(r - 16, -12);
      ctx.lineTo(r + 1, 0);
      ctx.lineTo(r - 16, 12);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSpring(ctx, f, view) {
  const { team, local, time, reduced, crowded } = view;
  const safe = f.team === team;
  const distance = local && !local.dead ? Math.hypot(local.x - f.x, local.y - f.y) : Infinity;
  const inside = distance <= f.r;
  const healing = safe && inside && local.hp < local.maxHp;
  halo(ctx, f.x, f.y, f.r, f.r, safe ? '#14efc4' : '#f64a29', safe ? (healing ? .71 : .35) : .66);
  if (!safe) dangerEdge(ctx, view, f.x, f.y, f.r, 0, TAU);
  else if (!view.clean) bankEdge(ctx, f, local, distance, false);

  // Small, staggered reflections leave the stonework visible underfoot.
  // Only the local pilot's recovery brightens the spring.
  ctx.save();
  ctx.translate(f.x, f.y);
  if (!crowded) for (let i = 0; i < 7; i++) {
    const t = (i * .63 + (reduced ? 0 : time * .53)) % 1;
    const x = Math.sin(i * 2.4) * f.r * .53 + 28 * (t - .5);
    const y = (i - 3) * f.r * .18;
    const shine = Math.sin(t * Math.PI);
    ctx.globalAlpha = shine * (healing || !safe && inside ? .93 : .59);
    polygon(ctx, [x - 21 * shine, y, x, y - 3.5, x + 28 * shine, y - 2, x + 4, y + 2],
      safe ? '#c4ffef' : '#ffb559');
  }
  ctx.restore();
  // Account for plates above feet, not just bodies on the lettering.
  if (safe && inside) return;
  if (view.visible?.some(u => !u.obscured && Math.abs(u.x - f.x) < 108 &&
      u.y > f.y - 74 && u.y < f.y + 146)) return;
  drawGroundLabel(ctx, view, f, -15 * RISE_SCALE, safe ? '归泉' : '禁地', '#fffbe0', 19);
}

function drawPortal(ctx, node, view, fallback) {
  const { local, time, reduced } = view;
  const dist = local && !local.dead ? Math.hypot(local.x - node.x, local.y - node.y) : Infinity;
  const clear = Math.max(0, Math.min(1, (dist - 40) / 52));
  const locked = node.cd > 0;
  ctx.save();
  stand(ctx, node.x, node.y);
  ctx.globalAlpha *= .55 + (locked ? 0 : .45 * clear);
  if (fallback) {
    if (!drawProp(ctx, 2)) disk(ctx, 0, 0, 38, '#142e39a8', locked ? '#9bacb6' : node.color);
  } else drawGardenBase(ctx, 3);
  if (!locked && clear > 0) {
    ctx.globalAlpha *= clear;
    const lift = reduced ? -40 : -40 + Math.sin(time * 3) * 3;
    halo(ctx, 0, -40, 38, 29, node.color, .98);
    gem(ctx, 0, lift, 8, 15, node.color);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6 + (reduced ? 0 : time * 1.25);
      disk(ctx, 25 * Math.cos(a), 19 * Math.sin(a) - 40, i % 2 ? 1 : 2, '#fffbcd');
    }
  }
  ctx.restore();
  if (locked && dist > node.r) drawGroundLabel(ctx, view, node, -35, String(Math.ceil(node.cd)), '#fff', 16);
}

export function drawFieldObjects(ctx, w, view, bodies) {
  const { inView, local, time } = view;
  for (const b of w.bushes) {
    if (!inView(b.x, b.y, 180)) continue;
    const patch = stubbleAt(w, b);
    const growth = w.foliage?.[b.id] ?? RIPE;
    if (patch) drawLowReeds(ctx, b, patch, time, view);
    else if (growth < THICKET) {
      halo(ctx, b.x, b.y, b.r * 1.21, b.r * 1.21, '#1c3120', .48);
      ctx.save();
      stand(ctx, b.x, b.y);
      drawShoots(ctx, b, growth);
      ctx.restore();
    } else drawReeds(ctx, b, view, w, bodies, growth);
  }
  for (const f of w.fountains) {
    if (inView(f.x, f.y, f.r + 110)) drawSpring(ctx, f, view);
  }
  for (const node of w.portals) {
    if (!inView(node.x, node.y, node.r + 38)) continue;
    const distance = local && !local.dead ? Math.hypot(local.x - node.x, local.y - node.y) : Infinity;
    drawGateFlow(ctx, node, w.portals[1 - node.id], distance, view.reduced ? 0 : time);
    halo(ctx, node.x, node.y, 65, 62, INK, .75);
    ctx.save();
    stand(ctx, node.x, node.y);
    const layered = bodies && drawGardenBase(ctx, 2);
    ctx.restore();
    if (layered) bodies.push({ depth: node.y, draw: drawPortal, body: node });
    else drawPortal(ctx, node, view, true);
  }
  for (const pe of w.pendingSpawns || []) {
    if (!inView(pe.x, pe.y)) continue;
    const rise = view.reduced ? 8 : 8 + 5 * Math.sin(time * 4);
    gem(ctx, pe.x, pe.y - rise, 6, 11, SELF, INK);
  }
}
