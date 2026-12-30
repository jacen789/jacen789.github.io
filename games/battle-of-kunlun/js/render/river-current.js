import { WORLD_W, WORLD_H } from '../core/config.js';
import { WATERCOURSES, flowingLength, flowStrength } from '../core/river-current.js';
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
function crests(ctx, w, c, wet, flow, view, chart) {
  const sign = Math.sign(flow);
  const gap = chart ? 216 : 179;
  const t = chart || view.reduced ? 0 : view.time;
  const first = ((t * sign * 68 + gap * (c.bit ? .81 : .37)) % gap + gap) % gap;
  let index = 0;
  for (let d = first; d < wet; d += gap) {
    while (index < c.segments.length - 1 && c.points[index + 1].distance < d) index++;
    const s = c.segments[index];
    const u = d - s.from;
    const dx = sign * s.dx, dy = sign * s.dy;
    const across = chart ? 0 : Math.sin(d * .013) * c.radius * .31;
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
    const wet = flowingLength(c, w.weather, w.openPasses);
    if (!wet) continue;
    if (!view && !c.main) {
      trace(ctx, c, wet);
      stroke(ctx, c.radius * 2, '#5ac7c4');
    }
    if (flow && (view || chart)) crests(ctx, w, c, wet, flow, view, chart);
  }
  ctx.restore();
}
