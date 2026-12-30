import { nightInsects, rainfall, snowCover } from '../core/river-weather.js';
import { leafCover, THICKET } from '../core/reeds.js';
import { hashCoords } from '../../../../shared/rng.js';
import { isAirborne } from '../core/beast-motion.js';
import { riverPoint } from '../core/constants.js';
import { BLOOM_RADIUS, MIGU_TREES } from '../core/landmarks.js';
import { RISE_SCALE, GROUND_SCALE, isOnWater } from '../core/valley.js';
import { disk, halo, polygon, TAU } from './space.js';

// The same projected points as the ten fruiting limbs on the valley mesh.
const suns = [[-157, 75], [-104, 81], [-48, 87], [0, 42], [-186, 23],
  [-117, 9], [-36, 2], [18, -25], [-130, -50], [-53, -102]];
const crown = 141 * RISE_SCALE / GROUND_SCALE;
const shoals = [-1580, -548, 548, 1580].map(u => ({ u, ...riverPoint(u) }));

function lightSuns(ctx, sky) {
  const dawn = sky.dawn || 0;
  // Light reaches the high branch first. In the night all ten stay countable.
  for (let i = 9; i >= 0; i--) {
    const [x, y] = suns[i];
    const reach = i === 9 ? dawn : Math.max(0, (dawn - .46) / .54);
    const size = i === 9 ? 36 + reach * 41 : 21 + reach * 12;
    halo(ctx, x, y, size, size * 1.13, '#ff9c34', .15 + reach * .68);
    disk(ctx, x, y, (i === 9 ? 10 : 6) * (.51 + reach * .49), '#fff3af');
  }
}

// A wing beat passes in front of the waterfall. The crow arrives at
// daybreak and takes the upper branch. No automatic camera or sound cue.
function sunCrow(ctx, sky, still) {
  if (!sky.dawn) return;
  const light = sky.dawn;
  // Settle before the descending half of the dawn curve.
  const t = still ? 1 : Math.min(1, light * 1.42 + Math.max(0, .5 - sky.night) * 2);
  const x = -59 + (1 - t) ** 2 * 318;
  const y = -112 - Math.sin(Math.PI * t) * 73 + (1 - t) * 28;
  const lift = still ? .3 : Math.sin(t * TAU * 8) * (1 - t);
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = Math.min(1, light * 2);
  ctx.fillStyle = '#30262c';
  for (let side = -1; side <= 1; side += 2) {
    const spread = 1 - t + .17;
    ctx.beginPath();
    ctx.moveTo(-3, 0);
    ctx.quadraticCurveTo(-6, side * 10 * spread, 1, side * 24 * spread - 24 * lift);
    ctx.lineTo(2, side * 19 * spread - 18 * lift);
    ctx.lineTo(6, side * 20 * spread - 18 * lift);
    ctx.quadraticCurveTo(4, side * 11 * spread, 8, 0);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(-13, -1); ctx.lineTo(-5, -4);
  ctx.quadraticCurveTo(-4, -9, 1, -5);
  ctx.lineTo(11, 3); ctx.lineTo(19, 5); ctx.lineTo(14, 8);
  ctx.lineTo(6, 4); ctx.quadraticCurveTo(-7, 6, -6, 0);
  ctx.fill();
  ctx.restore();
}

function bloom(ctx, x, y, i, sky, t, still) {
  const brightness = sky.night * (.85 - .44 * sky.rain) + .08;
  halo(ctx, x, y, 88, 75, '#ffb744', brightness * .61);
  for (let k = 0; k < 13; k++) {
    const a = hashCoords(k, i, 126) * TAU;
    const r = hashCoords(k, i, 84) * 45;
    const px = x + r * Math.cos(a), py = y + .91 * r * Math.sin(a);
    const blink = still ? .7 : .72 + .28 * Math.sin(1.7 * t + k);
    halo(ctx, px, py, 12, 14, '#ffdf72', brightness * blink);
    disk(ctx, px, py, 1.7, '#fff5c3');
  }
}

// Local footsteps part the insects. No movement or position is ever
// sampled from other players, so a hidden animal cannot give itself away.
function lanterns(ctx, site, time, sky, local, still, dance) {
  const air = nightInsects(sky, rainfall(sky, site.x, site.y));
  const flurry = dance ? snowCover(sky) : 0;
  if (air < .04 && flurry < .04) return;
  ctx.save();
  const alpha = ctx.globalAlpha;
  for (let i = 0; i < 19; i++) {
    const angle = i * 2.4 + .23 * time;
    const d = 34 + hashCoords(i, 32) * 152;
    let x = site.x + d * Math.cos(angle) + 16 * Math.sin(time + i);
    let y = site.y + d * Math.sin(angle) * .59 + 21 * Math.cos(.72 * time + i);
    if (dance && i < 16) {
      // Four loose wings gather and release on the same three footfalls
      // that return the dash. Foliage farther away keeps its own rhythm.
      const age = dance.maxLife - dance.life;
      const pulse = .5 + .5 * Math.cos(TAU * age * 3 / dance.maxLife);
      const hold = Math.min(1, age * 1.5);
      const pull = hold * (.61 + .37 * pulse);
      const distance = 36 + (i >> 2) * 17 + 10 * Math.sin(time * 3 + i);
      const height = 32 + (i >> 2) * 9 + pulse * 14;
      x += (local.x + (i & 1 ? 1 : -1) * distance - x) * pull;
      y += (local.y + (i & 2 ? 1 : -1) * height - y - 18) * pull;
    } else if (local && !still && !local.dead) {
      const dx = x - local.x, dy = y - local.y;
      const gap = Math.hypot(dx, dy);
      if (gap < 86) {
        const scatter = Math.max(0, 86 - gap) * Math.min(1, (local.lastSpeed || 0) / 132) / (gap + 4);
        x += dx * scatter; y += dy * scatter;
      }
    }
    const glow = still ? .88 : (dance ? .9 : .58) + .32 * Math.sin(time * 1.9 + i * 6.7);
    if (flurry > .04 && i < 16) {
      // A sweep of the dancer's four wings lifts the nearby powder.
      // Follow the same three real beats even when the insects shelter.
      ctx.globalAlpha = alpha * flurry * Math.min(1, (dance.maxLife - dance.life) * 2.4);
      const d = (i & 1 ? 1 : -1) * (i & 2 ? 1 : -1);
      polygon(ctx, [x - 9, y - 5 * d, x + 3, y - 3 * d, x + 11, y + 6 * d, x - 2, y + 3 * d],
        '#d1f8ff', '#88cdeb', 1);
    }
    if (air > .04) {
      ctx.globalAlpha = alpha * air;
      halo(ctx, x, y, 10, 11, '#d6ff7a', glow);
      disk(ctx, x, y, 1.1 + glow, '#f6ffbc');
    }
  }
  ctx.restore();
}

function redFish(ctx, x, y, a, size, beat, opacity) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.scale(size, size);
  ctx.globalAlpha *= opacity;
  ctx.fillStyle = '#703a32';
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(-18, beat - 6); ctx.lineTo(-16, beat); ctx.lineTo(-18, beat + 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#dd5c35';
  ctx.beginPath();
  ctx.moveTo(-12, beat * .48);
  ctx.bezierCurveTo(-4, -2, 1, -10, 9, -5);
  ctx.quadraticCurveTo(14, 0, 9, 5);
  ctx.bezierCurveTo(1, 10, -4, 2, -12, beat * .48);
  ctx.fill();
  ctx.fillStyle = '#ffda9f';
  ctx.beginPath();
  ctx.ellipse(6, 0, 5.2, 4.6, 0, 0, TAU);
  ctx.fill();
  disk(ctx, 7, -2.1, .92, '#342f30');
  disk(ctx, 7, 2.1, .92, '#342f30');
  ctx.restore();
}

// Red fish stay in the side current. Rising water gives them more room,
// but a shoal cannot be seen through a newly banked or dried riverbed.
function beneath(ctx, w, shoal, t, local, still) {
  const sky = w.weather;
  const width = 39 + 32 * (sky.level || 0);
  const phase = t * .49 + shoal.u;
  for (let i = 0; i < 5; i++) {
    const a = phase + i * .38;
    const run = shoal.u + Math.cos(a) * 114 + (i - 2) * 16;
    const offset = width * Math.sin(a) + Math.cos(i * 3.7) * 19;
    const p = riverPoint(run, offset);
    let burst = 0;
    if (local && !local.dead && !isAirborne(local) && !still) {
      const dx = p.x - local.x, dy = p.y - local.y;
      const gap = Math.hypot(dx, dy);
      burst = Math.max(0, 1 - gap / 132) * Math.min(1, (local.lastSpeed || 0) / 120);
      const steer = 62 * burst / (gap + 6);
      p.x += dx * steer; p.y += dy * steer;
    }
    if (!isOnWater(w, p)) continue;
    const angle = Math.PI / 4 + Math.atan2(width * Math.cos(a), -114 * Math.sin(a));
    const beat = Math.sin(t * 9 + i) * (4 + burst * 2);
    redFish(ctx, p.x, p.y, angle, .73 + .21 * (i % 2), beat,
      (.74 - .34 * sky.night - sky.rain * .12) * (1 - burst));
  }
}

function nightDance(local, w) {
  return local?.ownSkill === 'dance' && !local.dead && w.weather.night > .5 &&
    w.zones.find(z => z.artId === 'dance' && z.team === local.team && z.life > 0 &&
      Math.hypot(z.x - local.x, z.y - local.y) < 48);
}

export function drawRiverShoals(ctx, w, view) {
  const { local, inView, time, reduced } = view;
  if (view.crowded || (!view.cinema && local?.combatDelay > 0) || view.survey || !w.weather || (!reduced && nightDance(local, w))) return;
  for (const shoal of shoals) {
    if (inView(shoal.x, shoal.y, 240)) beneath(ctx, w, shoal, reduced ? 0 : time, local, reduced);
  }
}

export function drawValleyLife(ctx, w, view) {
  const { inView, local, crowded, reduced } = view;
  const sky = w.weather;
  const still = reduced || crowded;
  const t = still ? 0 : view.time;
  if (inView(0, 0, 230)) {
    lightSuns(ctx, sky);
    sunCrow(ctx, sky, still);
  }
  if (sky.night > 0) {
    for (let i = 0; i < MIGU_TREES.length; i++) {
      const { x, y } = MIGU_TREES[i];
      if (inView(x, y, BLOOM_RADIUS)) halo(ctx, x, y, BLOOM_RADIUS, BLOOM_RADIUS, '#ffca63', .43 * sky.night);
      if (inView(x, y - crown, 108)) bloom(ctx, x, y - crown, i, sky, t, still);
    }
  }
  if (crowded) return;
  const dance = !still && nightDance(local, w);
  if (!dance && !view.cinema && local?.combatDelay > 0) return;
  if (dance && view.visible?.some(m => m.team !== local.team && Math.hypot(m.x - local.x, m.y - local.y) < 460)) return;
  let source, near = 295;
  if (dance) for (const b of w.bushes || []) {
    const d = Math.hypot(local.x - b.x, local.y - b.y);
    if (d < near && leafCover(w, b) >= THICKET) { source = b; near = d; }
  }
  for (const b of w.bushes || []) {
    if (inView(b.x, b.y, 208) && leafCover(w, b) >= THICKET) lanterns(ctx, b, t, sky, local, still, b === source && dance);
  }
}
