import { roundedRectPath as roundRectPath } from '../../../../shared/canvas-path.js';
import { caption, captionWidth, fieldTextSize, stand } from './space.js';
import { teamPalette } from '../core/roster.js';
import { GROUND_SCALE } from '../core/valley.js';

export { roundRectPath };

const _trailHpState = new WeakMap();
// A one-frame gap between two passing units shouldn't flash a name at
// full brightness. Remember only recent obstruction, never old HP or a
// position. Newly visible targets bypass this, including after stealth.
const DIMMED = .32;
const RECOVERY_SECONDS = .21;
export function plateContrast(view, actor, clear, part = 'caption') {
  const { now, plateCover, surfaceFrame } = view;
  if (!plateCover) return 1;
  const key = actor.worldActor ?? actor;
  let state = plateCover.get(key);
  if (state && state.frame + 1 < surfaceFrame) {
    plateCover.delete(key);
    state = null;
  }
  if (!clear) {
    if (!state) plateCover.set(key, state = {});
    state.frame = surfaceFrame;
    state.caption = now;
    if (part === 'health') state.health = now;
    return part === 'health' ? DIMMED : 0;
  }
  if (!state) return 1;
  state.frame = surfaceFrame;
  const elapsed = now - state[part];
  if (!(elapsed >= 0 && elapsed < RECOVERY_SECONDS)) return 1;
  const light = (elapsed / RECOVERY_SECONDS) ** 2;
  return part === 'health' ? DIMMED + (1 - DIMMED) * light : light;
}

// A health strip belongs to its footprint. A camera pan, a passing hero
// or a control can cover it, but none of them can change its projection.
export function plateAt(view, actor, offset, halfWidth, above, below, immediate = false) {
  const x = actor.x;
  const y = actor.y * GROUND_SCALE + offset;
  const scale = view.textScale;
  const half = halfWidth * scale;
  const top = y - above * scale, bottom = y + below * scale;
  let space = Infinity;
  if (view.camera) {
    const { camX, camY, camZoom } = view.camera;
    const cx = view.width / 2 + (x - camX) * camZoom;
    const cy = view.height / 2 - camY * GROUND_SCALE * camZoom;
    const high = cy + top * camZoom, low = cy + bottom * camZoom;
    // The physical edge and opaque controls already occlude the world.
    // Keep the strip behind them until the centre is actually outside.
    const margin = 5 * scale * camZoom;
    space = Math.min(cx, view.width - cx, high + margin, view.height - low + margin);
    for (const b of view.hudBounds || []) {
      space = Math.min(space, Math.max(b.x - cx, cx - b.x - b.w,
        b.y - high, low - b.y - b.h));
    }
    space /= camZoom;
  }
  // Higher priority health is already on the layer. Let the entire
  // lower strip fade together: clipping just its fill looks like damage.
  for (const mark of view.bars || []) {
    space = Math.min(space, Math.max(Math.abs(x - mark.x) - half - (mark.halfWidth + 2) * scale,
      top - mark.y - (mark.below + 1) * scale, mark.y - (mark.above + 1) * scale - bottom));
  }
  const brightness = space / (5 * scale);
  const contrast = immediate || actor === view.local ? 1 : plateContrast(view, actor, brightness >= DIMMED, 'health');
  if (space <= 0) return null;
  return { x, y, halfWidth, above, below, opacity: Math.min(contrast, brightness) };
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
  if (view.clean) return;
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
    const tab = mark.tab;
    if (tab && Math.abs(x - tab.x) < (halfWidth + tab.halfWidth + 1) * scale &&
        y - tab.y < (above + tab.below + 1) * scale &&
        tab.y - y < (below + tab.above + 1) * scale) return false;
    const badge = mark.badge;
    if (badge && Math.abs(x - badge.x) < (halfWidth + badge.r + 1) * scale &&
        y - badge.y < (above + badge.r + 1) * scale &&
        badge.y - y < (below + badge.r + 1) * scale) return false;
    if (Math.abs(x - mark.x) < (halfWidth + mark.halfWidth + 2) * scale &&
        y - mark.y < (above + mark.below + 1) * scale &&
        mark.y - y < (below + mark.above + 1) * scale) return false;
  }
  return true;
}

// Only the disc to the left needs clearance, not a whole bar-width box.
// Reserve it before captions and floating damage compete for space.
export function reserveLevel(view, mark, boost, self) {
  const r = 7.2 * boost;
  const x = mark.x - ((self ? 29 : 25) + 7.2) * view.textScale;
  const y = mark.y + ((self ? 7.5 : 6.5) + 2.6 * (boost - 1)) * view.textScale / 2;
  if (roomForLabel(view, x, y, r, r, r, mark.unit, mark)) mark.badge = { x, y, r };
}

// The status tab extends below the bar. Test just this part, including
// the timer and the enemy point, without widening the name above it.
export function reserveEffect(view, mark, enemy, nameBoost, letters) {
  const scale = view.textScale;
  const zoom = Math.max(1, Math.min(2.55, .94 / ((view.cssScale || 1) * scale)));
  const left = Math.max(27, 20 * nameBoost);
  if ((letters * 6 + 1) * nameBoost > left) return;
  const x = mark.x + (left + 8 * zoom) * scale;
  const y = mark.y + 3 * scale;
  const halfWidth = 8.5 * zoom, above = 9 * zoom, below = (enemy ? 10.5 : 8.5) * zoom;
  if (!roomForLabel(view, x, y, halfWidth, above, below, mark.unit, mark)) return;
  mark.tab = { x, y, halfWidth, above, below, left, zoom };
  return mark.tab;
}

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
    nameLift = 0,
    nameOpacity = 1,
    level = 1,
    slim = false,
    hp = null,
    maxHp = null,
    attackCombo = 0,
    unit = null,
  } = opts || {};
  const team = teamPalette(relation === 'enemy' ? 1 : 0, 0, opts?.highContrast);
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
    ctx.globalAlpha *= nameOpacity;
    ctx.translate(x, barY - 3 - nameLift);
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
      if (prev) {
        prev.hp = nextTrail;
        prev.ts = now;
      } else _trailHpState.set(unit, { hp: nextTrail, ts: now });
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

    // At low zoom a sliver of life is narrower than a screen pixel.
    // Keep the side visible in the outline, independent of the fill.
    ctx.strokeStyle = relation === 'self' ? '#fde047b8' : team.color;
    ctx.lineWidth = relation === 'self' ? .9 : 1.26 * boost;
    roundRectPath(ctx, barX, barY, barW, barH, 3);
    ctx.stroke();

    // The first two ticks are the combo. The third was always empty
    // (a third attack resets the chain). Reserve it for the post-cast hit.
    if (relation === 'self' && (attackCombo > 0 || opts.imbued)) {
      const pipGap = 3;
      const pipW = (barW - pipGap * 2) / 3;
      const pipY = barY + barH + 2.5;
      for (let p = 0; p < 3; p++) {
        const px = barX + p * (pipW + pipGap);
        const lit = p === 2 ? opts.imbued : p < attackCombo;
        ctx.fillStyle = lit ? (attackCombo >= 2 ? '#fde047' : '#a7fffb') : '#12273288';
        ctx.fillRect(px, pipY, pipW, 2.8);
      }
    }

    if (slim) {
      ctx.restore();
      return;
    }
    const lvX = barX - lvR;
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
  }
  ctx.restore();
}
