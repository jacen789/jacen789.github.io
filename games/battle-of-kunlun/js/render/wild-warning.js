import { waveConnected, WILD_SHOCK_WINDUP, WILD_STRIKES } from '../core/wild-strike.js';
import { clipReach } from './swing-cover.js';
import { enemyColor, strokeDanger, TAU } from './space.js';

// Follow the outside of the real footprint. Put the weight of the ink
// on the inside of each mark and lift the tip. Never move a boundary
// to indicate time: the beast and its projectile already do that.
function cap(ctx, x, radius, start, count, weight) {
  const step = Math.PI / count;
  const span = step * .28;
  const cos = Math.cos(span), sin = Math.sin(span);
  for (let i = 0; i < count; i++) {
    const a = start + step * (i + .5);
    const u = Math.cos(a), v = Math.sin(a);
    const outside = radius * (2 - cos);
    const inside = outside - weight * 2;
    const sx = x + radius * (u * cos + v * sin), sy = radius * (v * cos - u * sin);
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(x + u * outside, v * outside,
      x + radius * (u * cos - v * sin), radius * (v * cos + u * sin));
    ctx.quadraticCurveTo(x + u * inside - v * 3, v * inside + u * 3, sx, sy);
    ctx.closePath();
  }
}

// A body or a tuft of grass can cover the whole near end of a
// fledgling's narrow shot. Lift only the ink, always below nameplates.
export function raisedRim(camp, view) {
  return view.localInBrush || view.highContrast || !!camp.parentId;
}

function footprint(ctx, camp, view, length, r, t) {
  const small = !!camp.parentId;
  const ink = Math.max(1, Math.min(2, .56 / (view.cssScale || 1)));
  const half = Math.PI * .5;
  ctx.beginPath();
  if (length) {
    ctx.arc(0, 0, r, -half, half);
    ctx.arc(-length, 0, r, half, half * 3);
    ctx.closePath();
  } else ctx.arc(0, 0, r, 0, TAU);
  if (!raisedRim(camp, view)) {
    ctx.fillStyle = t > .77 ? '#ff763233' : '#fd512728';
    ctx.fill();
  }
  if (view.highContrast) {
    strokeDanger(ctx, view, (small ? 2.3 : 3.6) * ink);
    return;
  }
  const weight = (small ? 3.7 : r > 100 ? 6.9 : 5.6) * ink;
  const n = Math.max(2, Math.ceil(r * Math.PI / 66));
  ctx.beginPath();
  cap(ctx, 0, r, -half, n, weight);
  cap(ctx, -length, r, half, n, weight);
  if (length) {
    const count = Math.ceil(length / 60), step = length / count;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < count; i++) {
        const p = -step * (i + .53), w = step * .31;
        ctx.moveTo(p - w, side * r);
        ctx.quadraticCurveTo(p, side * r, p + w, side * r);
        ctx.quadraticCurveTo(p + w * .4, side * (r - weight * 2), p - w, side * r);
        ctx.closePath();
      }
    }
  }
  ctx.lineWidth = 2.45 * ink;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#441c19cf';
  ctx.stroke();
  ctx.fillStyle = t > .78 ? '#ffe0a2' : enemyColor(view);
  ctx.fill();
}

export function clipWildReach(ctx, camp, view) {
  const r = Math.hypot(camp.strike.x - camp.x, camp.strike.y - camp.y) + WILD_STRIKES[camp.kind].radius;
  clipReach(ctx, camp, view, r + 56);
}

// Check the waterway once per frame. The staged crest and both parts
// of its tell disappear together if a bank splits the current.
export function canWindUp(camp, view) {
  return camp.aoeWindup > 0 || (camp.strike?.remaining > 0 &&
    (camp.kind !== 'heluo' || !view.world || waveConnected(view.world, camp)));
}

export function drawWildWarning(ctx, camp, view, ready = canWindUp(camp, view)) {
  if (!ready || (view.clean && !view.highContrast)) return;
  const surge = camp.aoeWindup > 0;
  ctx.save();
  if (surge) {
    clipReach(ctx, camp, view, camp.aoeRadius + 56);
    ctx.translate(camp.x, camp.y);
    footprint(ctx, camp, view, 0, camp.aoeRadius, 1 - camp.aoeWindup / (camp.aoeWindupDur || WILD_SHOCK_WINDUP));
  } else {
    clipWildReach(ctx, camp, view);
    const { x, y, remaining } = camp.strike;
    const { line, radius, windup } = WILD_STRIKES[camp.kind];
    const dx = x - camp.x, dy = y - camp.y;
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx));
    footprint(ctx, camp, view, line ? Math.hypot(dx, dy) : 0, radius, 1 - remaining / windup);
  }
  ctx.restore();
}
