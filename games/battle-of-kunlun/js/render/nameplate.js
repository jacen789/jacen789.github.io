import { roundedRectPath as roundRectPath } from '../../../../shared/canvas-path.js';
import { caption, captionWidth, fieldTextSize, stand } from './space.js';
import { TEAM_META } from '../core/constants.js';
import { GROUND_SCALE } from '../core/valley.js';

export { roundRectPath };

const _trailHpState = new WeakMap();
const SIDE_LIMIT = 78;
const CONTACT_HOLD = .12;

// An object whose centre has left the screen must not leave a label
// pinned to the edge. For a visible centre, keep the entire bar legible.
export function fitLabelX(view, x, halfWidth) {
  if (!view.camera) return x;
  const { camX, camZoom } = view.camera;
  const half = view.width / (2 * camZoom);
  if (Math.abs(x - camX) > half) return null;
  const span = half - halfWidth * view.textScale - 5 / camZoom;
  if (span < 0) return null;
  return Math.max(camX - span, Math.min(camX + span, x));
}

// Labels already use projected depth. Both camera directions arrive here
// facing forward, with HUD rectangles in logical canvas pixels.
export function labelFits(view, x, depth, halfWidth, above, below) {
  if (!view.camera) return true;
  const { camX, camY, camZoom } = view.camera;
  const cx = view.width / 2 + (x - camX) * camZoom;
  const cy = view.height / 2 + (depth - camY * GROUND_SCALE) * camZoom;
  const scale = camZoom * view.textScale;
  const top = cy - above * scale, bottom = cy + below * scale;
  const reach = halfWidth * scale + 5;
  if (top < 3 || bottom > view.height - 3 || cx < reach - .01 || cx + reach > view.width + .01) return false;
  return !view.hudBounds?.some(b => cx + reach > b.x && cx - reach < b.x + b.w &&
    top < b.y + b.h + 5 && bottom > b.y - 5);
}

// A fixed ground label belongs on its marker. It can go quiet when
// clipped rather than drifting away from the spring, gate or nest.
export function drawGroundLabel(ctx, view, marker, offset, text, color, nominal) {
  const size = fieldTextSize(view, nominal);
  const half = (captionWidth(ctx, text, size) / 2 + size * .15) / view.textScale;
  const height = size * .7 / view.textScale;
  if (!labelFits(view, marker.x, marker.y * GROUND_SCALE + offset, half, height, height)) return;
  ctx.save();
  stand(ctx, marker.x, marker.y);
  caption(ctx, text, 0, offset, color, size);
  ctx.restore();
}

// One set of projected bounds for bodies, HP bars, objectives and
// floating damage. A landing changes height without changing its x/y.
export function roomForLabel(view, x, y, halfWidth, above, below, owner = null, except = null) {
  if (!labelFits(view, x, y, halfWidth, above, below)) return false;
  const scale = view.textScale;
  for (const mark of view.bars || []) {
    if (mark === except || (mark.body && mark.body === owner)) continue;
    if (Math.abs(x - mark.x) < (halfWidth + mark.halfWidth + 2) * scale &&
        y - mark.y < (above + mark.below + 1) * scale &&
        mark.y - y < (below + mark.above + 1) * scale) return false;
  }
  return true;
}

// The only history is an offset from a moving anchor. Never filter the
// camera, HP or the unit's coordinates. A guest's turned copy is transient.
export function lastPlate(view, unit) {
  const last = view.objectiveTags?.get(unit.worldActor ?? unit);
  return last && last.team === view.team && last.width === view.width &&
    last.height === view.height && view.now - last.now < .65 ? last : null;
}

export function rememberPlate(view, unit, x, y, pressed = false) {
  const last = lastPlate(view, unit);
  view.objectiveTags?.set(unit.worldActor ?? unit, {
    team: view.team, width: view.width, height: view.height, now: view.now,
    x: x - unit.x, y: y - unit.y * GROUND_SCALE,
    atX: unit.x, atY: unit.y, dx: last ? unit.x - last.atX : 0, dy: last ? unit.y - last.atY : 0,
    contact: pressed ? view.now : last?.contact,
  });
}

// The thin strip has a stable footprint. Project it to the nearest free
// edge only when another strip actually touches it. Moving into contact
// nudges the strip by the penetration, not by the height of a name.
export function placePlate(view, unit, offset, halfWidth, above, below, limit) {
  const x = fitLabelX(view, unit.x, halfWidth);
  if (x == null) return null;
  const scale = view.textScale;
  const foot = unit.y * GROUND_SCALE;
  const y = foot + offset;
  const open = (px, py) => roomForLabel(view, px, py, halfWidth, above, below);
  const atRest = open(x, y);
  // Two moving plates should separate before they meet. Only the core
  // excludes another bar. Their captions will be fitted afterwards.
  const last = lastPlate(view, unit);
  let restY = y, restX = x;
  for (const m of view.bars) {
    if (!m.unit && !m.objective) continue;
    const gap = Math.abs(m.x - x) - (m.halfWidth + halfWidth + 2) * scale;
    const buffer = 26 * scale;
    if (gap >= buffer) continue;
    const high = m.y - (m.above + below + 1) * scale - .01;
    const low = m.y + (m.below + above + 1) * scale + .01;
    const other = lastPlate(view, m.unit ?? m.objective);
    const vertical = last && other && Math.abs(unit.y - last.atY - other.dy) > Math.abs(unit.x - last.atX - other.dx);
    if (vertical && gap >= -SIDE_LIMIT * scale) {
      if (gap >= 0) continue;
      // Passing north/south means the labels will cross vertically.
      // Start separating to the side while there is still a row to spare.
      const weight = 1 - Math.max(0, high - y, y - low) / (54 * scale);
      if (weight > 0 && -gap * weight > Math.abs(restX - x)) {
        restX = x + Math.sign(x - m.x) * (.01 - gap) * weight;
      }
      continue;
    }
    if (gap < -5 * scale || y <= high || y >= low) continue;
    const edge = low > foot + limit || y - high <= low - y ? high : low;
    const next = y + (edge - y) * Math.min(1, 1 - gap / buffer);
    if (Math.abs(next - y) > Math.abs(restY - y)) restY = next;
  }
  const pressed = !atRest || y !== restY || x !== restX;
  // Come back to rest independently of frame rate. Prioritise staying
  // on the same side while two adjacent bars still touch.
  const from = last && Math.max(last.now, (last.contact ?? -1) + CONTACT_HOLD);
  const keep = last ? Math.exp(-Math.min(.15, Math.max(0, view.now - from)) * 12) : 0;
  const dx = keep ? (unit.x + last.x - x) * keep : 0;
  const dy = keep ? (last.y - offset) * keep : 0;
  const cx = Math.abs(restX - x) > Math.abs(dx) ? restX : x + (Math.abs(dx) > .25 ? dx : 0);
  const cy = Math.abs(restY - y) > Math.abs(dy) ? restY : y + (Math.abs(dy) > .25 ? dy : 0);
  const maxSide = SIDE_LIMIT * scale;
  const inReach = (px, py) => py <= foot + limit && py >= y - (unit.heroIdx == null ? 76 : 124) * scale &&
    Math.abs(px - unit.x) <= maxSide;
  if (inReach(cx, cy) && (cx === x && cy === y ? atRest : open(cx, cy))) return { x: cx, y: cy, pressed };

  let best = null, score = Infinity;
  const test = (px, py) => {
    if (!inReach(px, py)) return;
    const cost = (px - cx) ** 2 + (py - cy) ** 2 + .25 * ((px - x) ** 2 + (py - y) ** 2);
    if (cost >= score || !open(px, py)) return;
    best = { x: px, y: py, pressed };
    score = cost;
  };
  test(x, y);
  // Evaluate both axes at the current offset and at rest. A shoulder
  // beside another shoulder separates sideways, two rows vertically.
  const beside = (left, right, top, bottom) => {
    test(cx, top);
    test(cx, bottom);
    test(left, cy);
    test(right, cy);
    if (cx !== x) { test(x, top); test(x, bottom); }
    if (cy !== y) { test(left, y); test(right, y); }
  };
  for (const m of view.bars) {
    const reach = (halfWidth + m.halfWidth + 2) * scale + .01;
    if (Math.abs(m.x - x) > reach + maxSide) continue;
    beside(m.x - reach, m.x + reach, m.y - (m.above + below + 1) * scale - .01,
      m.y + (m.below + above + 1) * scale + .01);
  }
  if (view.camera) {
    const { camX, camY, camZoom } = view.camera;
    const top = camY * GROUND_SCALE - view.height / (2 * camZoom);
    const left = camX - view.width / (2 * camZoom);
    test(x, top + 3.1 / camZoom + above * scale);
    test(x, top + (view.height - 3.1) / camZoom - below * scale);
    for (const rect of view.hudBounds || []) {
      const pad = 5.1 / camZoom;
      const reach = halfWidth * scale + pad;
      beside(left + rect.x / camZoom - reach, left + (rect.x + rect.w) / camZoom + reach,
        top + rect.y / camZoom - below * scale - pad,
        top + (rect.y + rect.h) / camZoom + above * scale + pad);
    }
  }
  if (!best && view.camera) {
    // Clear the closest edge of two intersecting controls in a corner.
    for (let distance = 0; distance <= 132; distance += 12) {
      for (let row = -distance; row <= distance; row += 12) {
        const col = (distance - Math.abs(row)) * scale;
        test(x - col, y + row * scale);
        test(x + col, y + row * scale);
      }
      if (best) break;
    }
  }
  return best;
}

// Limit motion relative to the animal, never its world movement. A
// crossing at the edge of a thumb control can close a slot in one frame.
// Keep the strip on the near edge or let the control occlude it briefly.
export function followPlate(view, unit, point, half, above, below) {
  if (!point) return null;
  const last = lastPlate(view, unit);
  const dt = last && view.now - last.now;
  if (!last || !(dt > 0 && dt < .24)) return point;
  const ox = unit.x + last.x, oy = unit.y * GROUND_SCALE + last.y;
  const dx = point.x - ox, dy = point.y - oy;
  const span = Math.hypot(dx, dy);
  const step = Math.max(1.5, Math.min(7.5, dt * 198)) / (view.cssScale || 1);
  if (span <= step) return point;
  const floor = Math.max(point.y, unit.y * GROUND_SCALE - 12);
  const test = (x, y) => Math.abs(x - unit.x) <= view.textScale * SIDE_LIMIT && y <= floor && roomForLabel(view, x, y, half, above, below);
  const x = ox + dx * step / span, y = oy + dy * step / span;
  if (test(x, y)) return { x, y, pressed: true };
  let best = null, nearest = Infinity;
  for (const [mx, my] of directions) {
    const px = ox + step * mx, py = oy + step * my;
    const cost = (px - point.x) ** 2 + (py - point.y) ** 2;
    if (cost < nearest && test(px, py)) {
      best = { x: px, y: py, pressed: true };
      nearest = cost;
    }
  }
  return best;
}

const directions = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0],
  [-.707, -.707], [.707, -.707], [-.707, .707], [.707, .707]];

// Figures and secondary text are considered only after every unit has
// secured its strip. Never move a bar to make room for a longer caption.
export function extendPlate(view, mark, halfWidth, above, owner) {
  const { x, y, below } = mark;
  if (!roomForLabel(view, x, y, halfWidth, above, below, owner, mark)) return false;
  mark.halfWidth = halfWidth;
  mark.above = above;
  return true;
}

export function drawNameplate(ctx, x, y, opts) {
  ctx.save();
  const {
    relation = 'ally',
    brush = null,
    boost = 1,
    nameBoost = boost,
    name = '',
    level = 1,
    slim = false,
    hp = null,
    maxHp = null,
    attackCombo = 0,
    unit = null,
  } = opts || {};
  const team = TEAM_META[relation === 'enemy' ? 1 : 0];
  const hasHp = Number.isFinite(hp) && Number.isFinite(maxHp) && maxHp > 0;
  const half = relation === 'self' ? 29 : 25;
  const lvR = 7.2 * boost;
  const barW = half * 2 - (lvR - 7.2);
  const barH = (relation === 'self' ? 7.5 : 6.5) + 2.6 * (boost - 1);
  const barX = x + half - barW;
  const barY = y - 38;

  if (name) {
    const nameFont = relation === 'self' ? '700 13px system-ui, sans-serif' : '600 12px system-ui, sans-serif';
    ctx.save();
    ctx.translate(x, barY - 3);
    ctx.scale(nameBoost, nameBoost);
    ctx.font = nameFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    if (brush) {
      // Stay within the space previously occupied by the pilot's name.
      const hidden = brush === 'hidden';
      roundRectPath(ctx, -22, -16, 44, 16, 5);
      ctx.fillStyle = hidden ? '#05332be6' : '#471914ec';
      ctx.fill();
      ctx.translate(6, 0);
      ctx.beginPath();
      ctx.moveTo(-25, -8);
      ctx.quadraticCurveTo(-20, -15, -15, -8);
      ctx.quadraticCurveTo(-20, -1, -25, -8);
      ctx.strokeStyle = hidden ? '#9ffde3' : '#ffcca6';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      if (hidden) {
        ctx.beginPath();
        ctx.moveTo(-25, -3);
        ctx.lineTo(-15, -13);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#ffcca6';
        ctx.beginPath();
        ctx.arc(-20, -8, 1.8, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(5, 8, 16, 0.90)';
    ctx.strokeText(name, 0, 0, 80 / nameBoost);
    ctx.fillStyle = brush ? (brush === 'hidden' ? '#b5fee8' : '#ffdab9')
      : relation === 'self' ? '#fef08a' : team.light;
    ctx.fillText(name, 0, 0, 80 / nameBoost);
    ctx.restore();
  }

  if (hasHp) {
    const ratio = Math.max(0, Math.min(1, hp / maxHp));
    let trailRatio = ratio;
    if (unit && (typeof unit === 'object' || typeof unit === 'function')) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const prev = _trailHpState.get(unit);
      const dt = prev ? Math.max(0.004, Math.min(0.1, (now - prev.ts) / 1000)) : 0.016;
      const prevTrail = prev && Number.isFinite(prev.hp) ? prev.hp : hp;
      const alpha = 1 - Math.exp(-dt * 8);
      const nextTrail = prevTrail > hp ? Math.max(hp, prevTrail - (prevTrail - hp) * alpha) : hp;
      _trailHpState.set(unit, { hp: nextTrail, ts: now });
      trailRatio = Math.max(ratio, Math.min(1, nextTrail / maxHp));
    }

    ctx.fillStyle = 'rgba(6, 10, 20, 0.88)';
    roundRectPath(ctx, barX, barY, barW, barH, 3);
    ctx.fill();

    if (trailRatio > ratio + 0.01) {
      const trailW = Math.max(2.5, (barW - 2) * trailRatio);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.65)';
      roundRectPath(ctx, barX + 1, barY + 1, trailW, barH - 2, 2);
      ctx.fill();
    }

    if (ratio > 0) {
      const fillW = Math.max(2.5, (barW - 2) * ratio);
      // Gold frame and marker locate the pilot. Fill always encodes side.
      ctx.fillStyle = team.color;
      roundRectPath(ctx, barX + 1, barY + 1, fillW, barH - 2, 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(6, 10, 20, 0.55)';
    for (let tickHp = 50; tickHp < maxHp; tickHp += 50) {
      const tx = barX + (tickHp / maxHp) * barW;
      ctx.fillRect(tx, barY + 1, 1, barH - 2);
    }

    ctx.strokeStyle = relation === 'self' ? '#fde047b8' : team.light + '99';
    ctx.lineWidth = 0.9;
    roundRectPath(ctx, barX, barY, barW, barH, 3);
    ctx.stroke();

    if (slim) {
      ctx.restore();
      return;
    }
    const lvX = barX - lvR - 2;
    const lvY = barY + barH * 0.5;
    ctx.fillStyle = relation === 'self' ? '#845114' : team.dark;
    ctx.beginPath();
    ctx.arc(lvX, lvY, lvR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.save();
    ctx.translate(lvX, lvY);
    ctx.scale(boost, boost);
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(level), 0, 0.5, 12.5);
    ctx.restore();

    if (relation === 'self' && attackCombo > 0) {
      const pipGap = 3;
      const pipW = (barW - pipGap * 2) / 3;
      const pipY = barY + barH + 2.5;
      for (let p = 0; p < 3; p++) {
        const px = barX + p * (pipW + pipGap);
        const lit = p < attackCombo;
        const ready = attackCombo >= 2;
        ctx.fillStyle = lit
          ? (ready ? '#fde047' : '#38bdf8')
          : 'rgba(148, 163, 184, 0.28)';
        roundRectPath(ctx, px, pipY, pipW, 2.8, 1.4);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}
