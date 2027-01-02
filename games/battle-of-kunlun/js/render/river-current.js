import { hashCoords } from '../../../../shared/rng.js';
import { WORLD_W, WORLD_H } from '../core/config.js';
import { WATERCOURSES, exposedReach, flowingLength, flowStrength } from '../core/river-current.js';
import { waterSealed } from '../core/water-surface.js';
import { SpriteSheet, sheetReady } from './sprite-sheet.js';
import { polygon } from './space.js';

const beds = new SpriteSheet(new URL('../../art/channel-beds.webp?v=311', import.meta.url),
  { shared: true, deferred: true });

function trace(ctx, c, length) {
  ctx.beginPath();
  ctx.moveTo(c.points[0].x, c.points[0].y);
  for (let i = 0; i < c.segments.length; i++) {
    const s = c.segments[i];
    const at = Math.min(length - s.from, s.length);
    ctx.lineTo(s.x + s.dx * at, s.y + s.dy * at);
    if (at < s.length) break;
  }
}

function stroke(ctx, diameter, color) {
  ctx.lineWidth = diameter;
  ctx.strokeStyle = color;
  ctx.stroke();
}

// scripts/draw-channel-beds.mjs packs the two water levels and one
// capped head. Match the map's symmetry, including the opening side.
const [arm, cut] = WATERCOURSES;
const headX = cut.points.find(p => p.distance === cut.lip).x - cut.radius;
function drawBed(ctx, c, wet, capped = false) {
  const source = c.bit ? cut : arm;
  const x = capped ? headX : source.x1;
  const width = source.x2 - x + 56, height = source.y2 - source.y1 + 56;
  const scale = beds.width / 1600;
  ctx.save();
  if (c.turn) ctx.transform(-1, 0, 0, -1, WORLD_W, WORLD_H);
  if (c.swap) ctx.transform(0, 1, 1, 0, 0, 0);
  ctx.drawImage(beds.source, (capped ? 510 : wet ? 800 : 0) * scale, (c.bit ? 456 : 0) * scale,
    width * scale, height * scale, x - 28, source.y1 - 28, width, height);
  ctx.restore();
}

function floodFront(ctx, c, length) {
  const radius = c.radius;
  ctx.beginPath();
  for (let i = 0; i < c.segments.length; i++) {
    const s = c.segments[i];
    const d = Math.min(length - s.from, s.length);
    const edge = Math.atan2(-s.dx, s.dy);
    ctx.moveTo(s.x + radius * s.dy, s.y - radius * s.dx);
    ctx.arc(s.x + d * s.dx, s.y + d * s.dy, radius, edge, edge + Math.PI);
    ctx.arc(s.x, s.y, radius, edge + Math.PI, edge + 2 * Math.PI);
    ctx.closePath();
    if (d < s.length) break;
  }
  ctx.clip();
}

function inFrame(c, view) {
  return view.inView((c.x1 + c.x2) * .5, (c.y1 + c.y2) * .5,
    Math.max(c.x2 - c.x1, c.y2 - c.y1) * .5 + 32);
}

export function drawChannels(ctx, w, view) {
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  for (let i = 0; i < WATERCOURSES.length; i++) {
    const c = WATERCOURSES[i];
    if (c.main || !inFrame(c, view)) continue;
    const wet = flowingLength(c, w.weather, w.openPasses);
    const open = !c.bit || (w.openPasses & c.bit);
    // The survey under a decoding terrain sheet uses the same banks.
    if (view.survey || !sheetReady(beds)) {
      if (open && wet < c.length) {
        trace(ctx, c, c.length);
        stroke(ctx, c.radius * 2, '#908865');
      }
      if (wet) {
        trace(ctx, c, wet);
        stroke(ctx, c.radius * 2, '#168fa1');
      }
      continue;
    }
    if (wet < c.length && open) drawBed(ctx, c, false);
    if (wet > 0) {
      ctx.save();
      if (wet < (open ? c.length : c.lip)) floodFront(ctx, c, wet);
      drawBed(ctx, c, true, !open);
      ctx.restore();
    }
  }
  ctx.restore();
}

// The leaf leads a narrow wake. Static wakes retain their orientation
// under reduced motion. On the chart only the public river is shown.
const foot = { x: 0, y: 0 };
const blade = [-11, 0, -5, -4, 1, -5, 8, -1, 4, 2, -3, 3];
const vein = [-10, 0, 5, -1, 1, -4];
// A broken seam of foam marks the submerged lip. No spray crosses
// a dam and only the travelling leaves indicate the way downstream.
function whitewater(ctx, w, c, view, flow) {
  const t = view.reduced ? 0 : view.time;
  const intensity = Math.abs(flow);
  const sign = flow < 0 ? -1 : 1;
  ctx.save();
  const opacity = ctx.globalAlpha;
  for (const s of c.segments) {
    if (s.drop < .55 || !view.inView(s.x, s.y, 100)) continue;
    ctx.beginPath();
    for (let i = 0; i < 13; i++) {
      const seed = hashCoords(i, s.from, 8);
      const f = (t * (1.1 + seed * .6) + hashCoords(i, s.from, 23)) % 1;
      const v = (i - 6 + seed - .5) * s.width * .134;
      const u = (.44 + sign * (f - .39) * .65 + .31 * (seed - .5)) * s.length;
      foot.x = s.x + s.dx * u - s.dy * v;
      foot.y = s.y + s.dy * u + s.dx * v;
      if (exposedReach(w.dryBanks, foot.x, foot.y) || waterSealed(w, foot)) continue;
      const r = (1 + seed * seed * 6) * (1 - Math.abs(2 * f - 1));
      const along = r * (.36 + seed * .6) * sign;
      ctx.moveTo(foot.x - s.dy * r, foot.y + s.dx * r);
      ctx.lineTo(foot.x + s.dx * along, foot.y + s.dy * along);
      if (seed > .64) ctx.lineTo(foot.x + s.dy * r * .67, foot.y - s.dx * r * .67);
    }
    ctx.globalAlpha = opacity * (.18 + intensity * .64) * s.drop;
    stroke(ctx, 6, '#a9eee53a');
    stroke(ctx, 1.55, '#dbffffc7');
  }
  ctx.restore();
}

function crests(ctx, w, c, wet, flow, view, chart) {
  const sign = Math.sign(flow);
  const gap = chart ? 216 : 179;
  const t = chart || view.reduced ? 0 : view.time;
  const first = ((t * sign * 68 + gap * (c.bit ? .81 : .37)) % gap + gap) % gap;
  let index = 0;
  for (let elapsed = first; elapsed < c.travel; elapsed += gap) {
    while (index + 1 < c.segments.length && c.segments[index + 1].start < elapsed) index++;
    const s = c.segments[index];
    const u = (elapsed - s.start) * s.pace;
    const d = s.from + u;
    if (d >= wet) break;
    const dx = sign * s.dx, dy = sign * s.dy;
    const across = chart ? 0 : Math.sin(d * .013) * s.width * .31;
    foot.x = s.x + s.dx * u - s.dy * across;
    foot.y = s.y + s.dy * u + s.dx * across;
    if (!chart && (!view.inView(foot.x, foot.y, 42) || waterSealed(w, foot))) continue;
    ctx.save();
    ctx.transform(dx, dy, -dy, dx, foot.x, foot.y);
    ctx.globalAlpha *= Math.min(1, d / 36, (wet - d) / 35) * Math.abs(flow);
    ctx.beginPath();
    if (chart) {
      ctx.moveTo(-17, -23);
      ctx.lineTo(7, 0);
      ctx.lineTo(-17, 23);
      stroke(ctx, 13, '#cbfffa');
    } else {
      ctx.moveTo(-24, -9);
      ctx.quadraticCurveTo(21, 0, -28, 10);
      ctx.moveTo(-26, 6);
      ctx.lineTo(-15, 4);
      stroke(ctx, 1.6, '#f0fff0a0');
      ctx.rotate(.38 * Math.sin(d / 28));
      ctx.translate(-2, 2);
      polygon(ctx, blade, '#10484fa0');
      ctx.translate(2, -3);
      polygon(ctx, blade, '#b9cb6b');
      polygon(ctx, vein, '#f4d585');
    }
    ctx.restore();
  }
}

export function drawCurrents(ctx, w, view, chart = false) {
  const flow = flowStrength(w.weather);
  if (!flow && (view || !(w.weather?.level > 0))) return;
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  for (let i = 0; i < WATERCOURSES.length; i++) {
    const c = WATERCOURSES[i];
    if (view && !inFrame(c, view)) continue;
    if (c.main && exposedReach(w.dryBanks, c.points[0].x, c.points[0].y)) continue;
    const wet = flowingLength(c, w.weather, w.openPasses);
    if (!wet) continue;
    if (!view && !c.main) {
      trace(ctx, c, wet);
      stroke(ctx, c.radius * 2, '#5ac7c4');
    }
    if (view && c.main) whitewater(ctx, w, c, view, flow);
    if (flow && (view || chart)) crests(ctx, w, c, wet, flow, view, chart);
  }
  ctx.restore();
}
