// Airborne effects use upright silhouettes. Only the position of a strike,
// its sweep and the path of a knockback are measured on the ground plane.
import { GROUND_SCALE } from '../core/valley.js';
import { INK, TAU, caption, disk, gem, halo, polygon, stand, telegraph } from './space.js';
import { flame } from './effects-projectiles.js';

export { drawBarrageArrows, drawBlazeZones, drawSniperBeams } from './effects-projectiles.js';
export { drawAimGuides } from './effects-guides.js';

function doubleStroke(ctx, color, width, line = '#fff7d2') {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.lineWidth = width * .35;
  ctx.strokeStyle = line;
  ctx.stroke();
}

function thunderStrike(ctx, sw, alpha, reduced) {
  const h = reduced ? 74 : 235;
  ctx.save();
  stand(ctx, sw.x, sw.y);
  const bolt = '#9471ff';
  const side = Math.sin(sw.x + sw.y) < 0 ? 1 : -1;
  ctx.scale(side, 1);
  halo(ctx, 0, -h * .32, 38, h * .73, bolt, .7 * alpha);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(19, -h * .36);
  ctx.lineTo(-6, -h * .31);
  ctx.lineTo(28, -h * .73);
  ctx.lineTo(13, -h * .7);
  ctx.lineTo(47, -h);
  doubleStroke(ctx, bolt, alpha * 12 + 1, '#fffcf0');
  if (!reduced) {
    ctx.beginPath();
    ctx.moveTo(12, -h * .55);
    ctx.lineTo(-28, -h * .4);
    ctx.lineTo(-25, -h * .32);
    ctx.lineTo(-55, -h * .27);
    ctx.moveTo(13, -h * .29);
    ctx.lineTo(56, -h * .21);
    ctx.lineTo(43, -h * .18);
    ctx.lineTo(76, -h * .07);
    doubleStroke(ctx, '#c085ff', alpha * 4 + 1);
  }
  ctx.restore();
}

const PLUMAGE = ['#f25456', '#fdbb54', '#8de2b8', '#83daff', '#dfacff'];
const CREST_COUNT = new Map([['claw', 5], ['plume', 5], ['pinion', 5], ['shadow', 9]]);

// The curved five marks of Zheng and the nine wisps of the fox have
// distinct silhouettes even when both casters are fading out of view.
function drawCrest(ctx, style, index, tilt, height, tint) {
  ctx.rotate(tilt);
  ctx.scale(.5 + height / 26, .5 + height / 26);
  if (style === 'claw') {
    ctx.beginPath();
    ctx.moveTo(-47, 30);
    ctx.quadraticCurveTo(25, 26, 13, -22);
    ctx.quadraticCurveTo(2, 5, -47, 30);
    ctx.fillStyle = '#c84227';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffdbb9';
    ctx.stroke();
    polygon(ctx, [-21, 2, -5, -13, -11, 2], '#ffedcf');
  } else if (style === 'plume' || style === 'pinion') {
    const wind = style === 'plume';
    if (wind) ctx.rotate(1.14);
    polygon(ctx, [-31, 0, -15, -9, -10, -6, -12, -10, 0, -9, 24, 0, -5, 9, -12, 5, -12, 9],
      wind ? PLUMAGE[index] : '#edb148', '#fff0ad');
    polygon(ctx, [-43, 2, 15, 0, -20, -2], '#fffae0');
  } else if (style === 'gold' || style === 'heal') {
    ctx.rotate(-tilt - Math.PI * .5);
    polygon(ctx, [0, 0, 5, -10, 18, -12, 10, -1], '#88df96', '#ffffc9');
    polygon(ctx, [0, 0, 9, 1, 14, 9, 7, 9], tint, '#ffffcf');
    polygon(ctx, [13, -4, 24, 0, 13, 4, 9, 0], '#fffbb3');
  } else if (style === 'scale') {
    polygon(ctx, [-26, 0, -4, -14, 5, -11, 12, 0, 5, 11, -4, 14], '#59ddc8', '#ffffcb', 2);
    polygon(ctx, [-18, 0, -2, -8, 5, 0], '#fffaa9');
  }
}

// The signature of each impact breaks up into material fragments.
// A closed, solid border is reserved for hazards that can still hurt you.
export function drawShockwaves(ctx, waves, view) {
  for (const sw of waves) {
    if (!view.inView(sw.x, sw.y, Math.max(275, sw.maxRadius))) continue;
    const style = sw.style;
    const alpha = Math.min(1, sw.alpha / (sw.maxAlpha || 1));
    const t = 1 - alpha;
    const r = sw.radius;
    const thunder = style === 'thunder';
    const ice = style === 'frost';
    const tails = style === 'shadow';
    const fire = style === 'blaze';
    const splash = style === 'tide';
    const shield = style === 'shield';
    const color = thunder ? '#b396ff' : ice ? '#74e1ff' : tails ? '#4bf6c3' :
      splash ? '#98fff3' : shield ? '#ffbe56' : fire ? '#ff753b' : sw.color;
    ctx.save();
    ctx.globalAlpha = alpha;
    const count = CREST_COUNT.get(style) || (view.reduced ? 5 : ice || thunder ? 11 : 7);
    const crest = !tails && (CREST_COUNT.get(style) || style === 'scale' || style === 'gold' || style === 'heal');
    if (thunder) thunderStrike(ctx, sw, alpha, view.reduced);
    if (thunder || fire || ice) {
      halo(ctx, sw.x, sw.y, 85, 67, color, .54);
      disk(ctx, sw.x, sw.y, 12 + 31 * t, null, '#fffbdf', 4 * alpha);
    }
    for (let i = 0; i < count; i++) {
      const a = TAU * i / count + (thunder || ice ? sw.x : view.reduced ? 0 : sw.rot || 0);
      const d = r * (.84 + .15 * Math.cos(i * 7.5));
      const dx = Math.cos(a), dy = Math.sin(a);
      const x = sw.x + dx * d, y = sw.y + dy * d;
      const h = (15 + Math.sin(5 * i) * 6) * Math.sin(Math.PI * (.14 + t * .86));
      if (thunder) {
        ctx.beginPath();
        ctx.moveTo(sw.x + dx * 23, sw.y + dy * 23);
        ctx.lineTo(sw.x + dx * d * .6 - dy * 13, sw.y + dy * d * .6 + dx * 13);
        ctx.lineTo(sw.x + dx * d * .51 + dy * 5, sw.y + dy * d * .51 - dx * 5);
        ctx.lineTo(x, y);
        doubleStroke(ctx, color, 5.6);
      }
      ctx.save();
      stand(ctx, x, y);
      if (crest) {
        drawCrest(ctx, style, i, Math.atan2(dy * GROUND_SCALE, dx), h, color);
      } else if (ice) {
        const lean = .95 * h * dx;
        polygon(ctx, [-9, 0, lean, -h * 2.9, 10, -6, 2, 4], '#5aace8', '#d1ffff', 1.6);
        polygon(ctx, [-9, 0, lean, -h * 2.9, 2, -3], '#c0fbff');
        polygon(ctx, [3, 0, 15, -h * 1.35, 10, -2], '#faffff');
      } else if (tails || splash) {
        ctx.rotate(Math.atan2(dy * GROUND_SCALE, dx) + (tails ? .94 : -.34));
        ctx.beginPath();
        ctx.moveTo(-h * 3.6, h);
        ctx.quadraticCurveTo(-h * .3, -h * 1.4, h, 0);
        ctx.quadraticCurveTo(h * .5, h * .4, -h * 3.6, h);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-h * 2, 5);
        ctx.quadraticCurveTo(0, -5, h, 0);
        doubleStroke(ctx, '#c2ffed', 2.4);
        disk(ctx, h + 7, -4, 2.7, '#f7ffed');
      } else if (fire) {
        flame(ctx, 0, 0, 2.5 * h, i + view.time, color);
      } else if (thunder) {
        polygon(ctx, [-6, -h, 2, -h * 1.6, 6, -h, 0, -h + 5], INK, '#f6daff');
      } else if (shield) {
        polygon(ctx, [0, -2 * h, 10, -1.5 * h, 10, -6, 0, 0, -10, -6, -10, -1.5 * h],
          '#ef951347', color, 2);
      } else {
        ctx.rotate(Math.atan2(dy * GROUND_SCALE, dx));
        polygon(ctx, [-34 * alpha, 0, -4, -3, 6, 0, -4, 3], color, '#ffe9ab', 1);
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

export function drawCastFlares(ctx, flares, view) {
  for (const f of flares) {
    if (!view.inView(f.x, f.y, f.radius || 240)) continue;
    const u = f.life / f.maxLife;
    if (f.kind === 'landing') {
      telegraph(ctx, f.x, f.y, f.radius, f.team !== view.team, 1 - u);
      continue;
    }
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.angle || 0);
    ctx.globalAlpha = u;
    if (f.kind === 'wake') {
      const d = Math.min(1, (1 - u) * 2) * f.distance;
      for (const side of [-1, 1]) {
        const w = side * (22 + 30 * (1 - u));
        ctx.beginPath();
        ctx.moveTo(0, w * .24);
        ctx.quadraticCurveTo(d * .28, w * 1.45, d, 0);
        ctx.quadraticCurveTo(d * .33, w, 0, w * .24);
        ctx.fillStyle = '#d2fffe';
        ctx.fill();
        disk(ctx, d * .62, w * .85, 5, '#f5ffee');
        disk(ctx, d * .41, w * 1.05, 3, '#75f9f8');
      }
    } else if (f.angle != null) {
      const d = f.kind === 'dash' ? 85 : 46;
      for (const side of [-1, 1]) {
        polygon(ctx, [-18, side * 28, d, side * 12, 0, side * 37], f.color, '#fffbe4');
      }
    } else {
      for (let i = 0; i < 6; i++) {
        ctx.rotate(TAU / 6);
        gem(ctx, 56 - u * 24, 0, 8, 3, f.color);
      }
    }
    ctx.restore();
  }
}

export function drawSlashArcs(ctx, cuts, view) {
  for (const cut of cuts) {
    if (!view.inView(cut.x, cut.y, cut.radius)) continue;
    const u = cut.life / cut.maxLife;
    const r = cut.radius * (.84 + .16 * (1 - u));
    const a = .5 * cut.spread;
    ctx.save();
    ctx.translate(cut.x, cut.y - 21 / GROUND_SCALE);
    ctx.rotate(cut.angle);
    ctx.globalAlpha = Math.min(1, u * 1.45);
    ctx.beginPath();
    ctx.arc(0, 0, r, -a, a);
    ctx.quadraticCurveTo(r * (1.18 + .24 * (1 - u)), 0, r * Math.cos(a), -r * Math.sin(a));
    ctx.fillStyle = cut.color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, r, -a, a);
    doubleStroke(ctx, cut.color, cut.empowered ? 9 : 5);
    ctx.restore();
  }
}

export function drawVfxArcs(ctx, arcs, view) {
  for (const arc of arcs) {
    const { x1, y1, x2, y2 } = arc;
    const alpha = arc.life / arc.maxLife;
    const t = 1 - alpha;
    const lightning = arc.style === 'lightning';
    const rise = 70;
    ctx.save();
    ctx.globalAlpha = alpha * (lightning ? 1 : .76);
    ctx.translate(0, -19 / GROUND_SCALE);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (lightning) {
      for (let i = 1; i < 8; i++) {
        ctx.lineTo(x1 + (x2 - x1) * i / 8 + 15 * Math.sin(arc.seed + 14 * i),
          y1 + (y2 - y1) * i / 8 + 18 * Math.cos(arc.seed + 4 * i));
      }
      ctx.lineTo(x2, y2);
    } else {
      // The marker follows the same quadratic arc.
      gem(ctx, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t - 2 * t * alpha * rise, 5, 10, arc.color);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 - rise, x2, y2);
    }
    doubleStroke(ctx, arc.color, lightning ? 6 : 3.5);
    ctx.restore();
  }
}

export function drawParticles(ctx, particles, view) {
  if (view.reduced) return;
  ctx.save();
  for (const p of particles) {
    if (!view.inView(p.x, p.y, 40)) continue;
    const u = p.life / p.maxLife;
    const r = p.size * (.5 + .5 * u);
    ctx.globalAlpha = Math.min(1, u * 1.65);
    ctx.fillStyle = p.color;
    const y = p.y - (10 + Math.sin(u * Math.PI) * 24);
    if (p.shape === 'cross') {
      ctx.fillRect(p.x - r * .8, y - 2.5, r * 1.6, 5);
      ctx.fillRect(p.x - 1.6, y - r * 1.2, 3.2, r * 2.4);
    } else {
      const dx = Math.cos(p.rot) * r, dy = Math.sin(p.rot) * r;
      polygon(ctx, [p.x - 2 * dx, y - 2 * dy, p.x - dy * .5, y + dx * .5,
        p.x + 1.3 * dx, y + 1.3 * dy, p.x + dy * .5, y - dx * .5], p.color);
    }
  }
  ctx.restore();
}

export function drawPopups(ctx, pops, view) {
  const seen = new Set();
  const occupied = [];
  const scale = view.textScale;
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i];
    if (!view.inView(p.x, p.y)) continue;
    const key = p.channel ? p.channel + p.targetId : 'notice';
    if (seen.has(key) || (p.channel && seen.size >= 4)) continue;
    const u = p.life / p.maxLife;
    const side = p.channel === 'heal' || p.channel === 'taken' ? -1 : 1;
    const x = p.channel ? p.x + side * 57 * scale : p.x;
    // A number rises above its ground anchor in either viewing direction.
    const y = (p.y - (p.rise || 0)) * GROUND_SCALE + (p.channel === 'heal' ? -5 : p.channel ? -21 : 40);
    const w = (p.channel ? 23 : 8 * p.text.length) * scale;
    const top = [0, 23, -23, 46].map(d => y + d * scale).find(v =>
      !occupied.some(a => Math.abs(x - a.x) < w + a.w && Math.abs(v - a.y) < 21 * scale) &&
      !view.bars?.some(b => Math.abs(b.x - x) < 39 * scale + w && Math.abs(b.y - v - 6 * scale) < 23 * scale));
    if (top == null) continue;
    seen.add(key);
    occupied.push({ x, y: top, w });
    ctx.save();
    ctx.globalAlpha = Math.min(1, 4 * u);
    stand(ctx, x, top / GROUND_SCALE);
    caption(ctx, p.text, 0, 0, p.channel === 'dealt' ? '#fff0a8' : p.channel === 'taken' ? '#ffaca3' : p.color,
      (p.channel ? 16 : 14) * Math.min(1.24, p.scale) * scale);
    ctx.restore();
  }
}
