import { waveConnected, WILD_SHOCK_WINDUP, WILD_STRIKES } from '../core/wild-strike.js';
import { clipReach } from './swing-cover.js';
import { edgeStrokes, enemyColor, strokeDanger, TAU } from './space.js';

// A body or a tuft of grass can cover the whole near end of a
// fledgling's narrow shot. Lift only the ink, always below nameplates.
export function raisedRim(camp, view) {
  return view.localInBrush || view.highContrast || !!camp.parentId;
}

// Keep the locked mask independent of the beast's motion. A few
// inward cuts give scale to the feathers, claws or water in flight.
// Carry the side strokes along the attack rather than tracing a capsule.
function footprint(ctx, camp, view, length, r, t) {
  const scale = Math.min(1.52, Math.max(1, .55 / (view.cssScale || 1)));
  const half = Math.PI / 2;
  ctx.beginPath();
  if (length) {
    ctx.arc(0, 0, r, -half, half);
    ctx.arc(-length, 0, r, half, half * 3);
    ctx.closePath();
  } else ctx.arc(0, 0, r, 0, TAU);
  if (!raisedRim(camp, view)) {
    const g = length ? ctx.createLinearGradient(-length - r, 0, r, 0)
      : ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, length ? '#ba321512' : '#f24c3738');
    g.addColorStop(.66, t > .77 ? '#f0453547' : '#ff4c3030');
    g.addColorStop(1, length ? '#fc503324' : '#d63e3300');
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.beginPath();
  if (length) {
    edgeStrokes(ctx, 0, 0, r, -half, half, true, false, scale);
    edgeStrokes(ctx, -length, 0, r, half, 3 * half, true, false, scale);
    const n = Math.ceil(length / 110);
    const reach = Math.min(36, length / n * .56);
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < n; i++) {
        const x = -length * (i + .26 + side * .125) / n, y = side * r;
        const h = side * Math.min(.36 * r, 11 * scale);
        ctx.moveTo(x - reach, y - h);
        ctx.quadraticCurveTo(x - reach * .32, y - .95 * h, x, y);
        ctx.quadraticCurveTo(x - reach * .55, y - h * .19, x - reach, y - h);
        ctx.closePath();
      }
    }
  } else edgeStrokes(ctx, 0, 0, r, 0, TAU, true, false, scale);
  ctx.lineJoin = 'round';
  if (view.highContrast) strokeDanger(ctx, view, (camp.parentId ? 2.1 : 3) * scale);
  else {
    ctx.lineWidth = 2.05 * scale;
    ctx.strokeStyle = '#491421d9';
    ctx.stroke();
  }
  ctx.fillStyle = enemyColor(view, t > .78 ? '#ff9785' : '#ff6557');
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
