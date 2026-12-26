import { roundedRectPath as roundRectPath } from '../../../../shared/canvas-path.js';
import { caption, captionWidth, fieldTextSize, stand } from './space.js';
import { TEAM_META } from '../core/constants.js';
import { GROUND_SCALE } from '../core/valley.js';

export { roundRectPath };

const _trailHpState = new WeakMap();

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
export function roomForLabel(view, x, y, halfWidth, above, below, owner = null, allowCover = false) {
  if (!labelFits(view, x, y, halfWidth, above, below)) return false;
  const scale = view.textScale;
  for (const mark of view.bars || []) {
    if (mark.body && (mark.body === owner || allowCover)) continue;
    if (Math.abs(x - mark.x) < (halfWidth + mark.halfWidth + 2) * scale &&
        y - mark.y < (above + mark.below + 1) * scale &&
        mark.y - y < (below + mark.above + 1) * scale) return false;
  }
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
