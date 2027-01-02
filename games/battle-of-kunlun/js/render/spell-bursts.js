import { brush, ease, fleck } from './pigment.js';
import { constrict, spottedTail } from './spotted-tail.js';
import { serpent } from './serpent.js';
import { TAU, disk, halo, polygon, stand } from './space.js';
import { pebble, tigerTail } from './spell-fields.js';

// These short marks dissolve into the field or the terrain. An impact
// shares its palette with the warning but never repeats its perimeter.
function fragments(ctx, { radius: r, style }, t, quiet) {
  const count = quiet ? 3 : 6;
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + .36;
    const beat = Math.min(1, t * (i % 2 ? 1.28 : 1.06));
    const d = r * (.43 + (i % 3) * .16 + .21 * beat);
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    const z = 4 * beat * (1 - beat) * (26 + (i % 3) * 13);
    ctx.save();
    if (!quiet) {
      halo(ctx, x * .71, y * .71, 32 + beat * 21, 19 + beat * 17, '#f0bd76', .65 * (1 - beat));
      fleck(ctx, x * .78, y * .78 - z * .87, 3, -4, 1.35, '#ffdb99');
    }
    halo(ctx, x, y, 15, 8, '#5c412a', .8);
    stand(ctx, x, y, z);
    ctx.rotate(a + (quiet ? 0 : beat * 2.2));
    const weight = style === 'stone' && i < 2 ? .55 : .34 + .1 * (i % 2);
    pebble(ctx, 0, 0, weight);
    ctx.restore();
  }
}

function heatWave(ctx, { radius: r }, t, quiet) {
  const count = quiet ? 3 : 5;
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + .3;
    const d = r * (.56 + .11 * (i % 4));
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    const z = (i % 3 + 2) * 23 * t;
    ctx.save();
    ctx.rotate(a);
    fleck(ctx, d, 0, 29, 6, .45, '#f5842a');
    fleck(ctx, d + 2, -2, 21, 2, .27, '#ffdb96');
    ctx.restore();
    if (quiet) continue;
    ctx.save();
    stand(ctx, x, y, z);
    halo(ctx, 0, -6, 31, 53, '#ff9535', .72);
    ctx.rotate(Math.sin(i + 5 * t) * .36);
    fleck(ctx, -9, -62 * t, 4, -6, .83, '#ffbd50');
    ctx.beginPath();
    ctx.moveTo(-14, 8);
    ctx.bezierCurveTo(14, -18, -9, -18, 19, -51);
    ctx.bezierCurveTo(1, -22, 28, -11, -14, 8);
    ctx.fillStyle = '#ffefc4b8';
    ctx.fill();
    ctx.restore();
  }
}

function lash(ctx, sw, t, quiet, view) {
  if (sw.style === 'coil') {
    // Ignore the caster's simultaneous opening pulse. The full-sized
    // lash only starts once the closing field is no longer pending.
    if (view.world?.zones?.some(z => z.kind === 'snare' && z.delay > 0 &&
        z.team === sw.team && Math.hypot(z.x - sw.x, z.y - sw.y) < 4)) return;
    constrict(ctx, sw.maxRadius * (1 - ease(t)), 1 + .38 * t, view.reduced, quiet);
  } else {
    const r = sw.radius;
    ctx.rotate(quiet ? .3 : -.8 - ease(t) * 1.7);
    ctx.translate(-r * .69, r * .2);
    spottedTail(ctx, r * 1.5, r * .77, r * .36, quiet);
  }
}

function venom(ctx, { style, radius, maxRadius }, t, quiet) {
  // Each of the nine jaw sites already has a closing bite. Scatter
  // droplets from the middle bite of each row, without extra heads.
  if (style === 'venom') {
    const d = Math.min(radius, 110);
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.scale(sign, sign);
      fleck(ctx, d * .8, -d * .23, .27 * d, -d * .24, .67, '#96e876');
      if (!quiet) {
        halo(ctx, d * .73, -d * .17, 29, 20, '#b8ef65', .6);
        fleck(ctx, d * .95, d * .16, 7, -6, 1.06, '#bafd89');
      }
      ctx.restore();
    }
    return;
  }
  const pull = style === 'venom_e';
  const d = pull ? maxRadius * (1 - t) ** 2 : radius * .72;
  const strike = Math.sin(Math.min(1, 1.75 * t) * Math.PI);
  const size = (.5 + .57 * Math.sin(t * Math.PI)) * (quiet ? .78 : 1);
  serpent(ctx, -.86 * d, -.24 * d, 1, size, strike, quiet);
  serpent(ctx, .69 * d, .62 * d, -1, size * .83, strike * .7, quiet);
  if (pull && !quiet) serpent(ctx, .25 * d, -.81 * d, -1, size * .65, strike, true);
}

// The standing tails stay on the edge of the gate. Only a successful
// repulse sends the shorter pair springing out from the guardian.
function guard(ctx, { radius, style }, t, quiet) {
  const d = Math.min(151, 30 + radius * .65);
  const h = Math.sin(Math.PI * (.11 + t * .89));
  for (const side of [-1, 1]) {
    ctx.save();
    stand(ctx, side * d, side * d * .29);
    ctx.scale(side, (.27 + h) * (quiet ? .74 : 1));
    if (style === 'warden') {
      ctx.rotate(.25 + t);
      tigerTail(ctx, '#ffe68e', quiet);
    } else {
      // The roof rises out of the stone rather than popping into view.
      const y = -52 * ease(t * 4.2);
      if (!quiet) halo(ctx, -3, y * .5, 37, 53, '#ffc04c', .76);
      ctx.beginPath();
      ctx.moveTo(-14, 8);
      ctx.quadraticCurveTo(-5, -10, -10, y);
      ctx.lineTo(9, y);
      ctx.quadraticCurveTo(2, -10, 12, 8);
      ctx.fillStyle = '#ae5933';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-28, y - 5);
      ctx.quadraticCurveTo(-16, y, 1, y - 15);
      ctx.quadraticCurveTo(11, y - 3, 28, y - 7);
      ctx.quadraticCurveTo(3, y + 13, -28, y - 5);
      ctx.fillStyle = '#50352f';
      ctx.fill();
      ctx.strokeStyle = '#ffcf7c';
      ctx.lineWidth = 2;
      ctx.stroke();
      fleck(ctx, 1, y * .43, 1, -18, .5, '#ffe371');
    }
    ctx.restore();
  }
}

function thorns(ctx, { radius, color }, t, quiet) {
  const n = quiet ? 5 : 10;
  for (let i = 0; i < n; i++) {
    const flight = ease(t * 2.6 - i % 3 * .14);
    const r = radius * (.5 + .48 * flight - i % 2 * .12);
    const span = Math.min(r * .57, 59) * (1 - t * .56);
    ctx.rotate(TAU / n + .04 * Math.cos(i * 2.1));
    if (!quiet) brush(ctx, r, 0, span + 32, i % 2 ? 18 : -13, color, .93);
    fleck(ctx, r - span * .33, 0, span * .6, 0, .42, color);
    fleck(ctx, r - span * .31, -.4, span * .58, 1, .22, '#fff6de');
  }
}

// A caught projectile breaks against two ivory teeth. It should never
// look like a second volley of barbs arriving from the interceptor.
function catchShot(ctx, { radius }, t, quiet) {
  const d = Math.min(63, radius);
  for (let side = -1; side <= 1; side += 2) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.translate(d * (1 - .6 * ease(t * 3)), -4);
    ctx.rotate(t - .8);
    if (!quiet) halo(ctx, 0, 0, 45, 42, '#af77cd', .84);
    ctx.beginPath();
    ctx.moveTo(-8, -31);
    ctx.quadraticCurveTo(27, -5, -14, 30);
    ctx.quadraticCurveTo(-2, 6, -8, -31);
    ctx.fillStyle = '#fff5d7';
    ctx.fill();
    if (!quiet) fleck(ctx, 13 + 42 * t, 10 - 59 * t, 7, -5, .88, '#ceaeff');
    ctx.restore();
  }
}

// Only the ground fan rotates. A lifted drop always falls down the
// screen, even when the view turns half a circle for the other team.
function pounce(ctx, { radius, style, hoof }, t, quiet) {
  const wet = hoof?.wet;
  const chase = style === 'hunt';
  const angle = hoof?.angle || 0, dx = Math.cos(angle), dy = Math.sin(angle);
  const reach = Math.min(chase ? 111 : 86, radius);
  const rim = wet ? '#dcfff8' : '#ffe3af';
  const base = wet ? '#278e9e' : '#966143';
  for (const sign of [-1, 1]) {
    ctx.save();
    ctx.rotate(angle);
    ctx.scale(1, sign);
    const edge = 18 + reach * .74;
    ctx.beginPath();
    ctx.moveTo(-29, edge - 13);
    ctx.quadraticCurveTo(11, edge + 14, 44, edge - 9);
    ctx.quadraticCurveTo(19, edge + 6, -29, edge - 13);
    ctx.fillStyle = rim;
    ctx.fill();
    if (!quiet) {
      halo(ctx, -1, edge, 51, 26, base, .36);
      if (chase) brush(ctx, reach * .67, edge + 3, reach * 1.24, -25, wet ? '#72d6f3' : '#ffc177');
    }
    ctx.restore();
    if (quiet) continue;
    for (let i = 0; i < 5; i++) {
      const p = Math.min(1, t * (1.13 + (i % 3) * .27));
      if (p === 1) continue;
      const along = 16 + (i - 2) * (8 + 17 * p);
      const across = sign * (22 + (1 - (1 - p) ** 2) * (43 + (i * 31 % 37)));
      const x = along * dx - across * dy, y = along * dy + across * dx;
      const z = p * (1 - p) * (i % 2 ? 94 : 142) * (wet ? 1 : .62);
      const size = (1 - p * .6) * (i % 2 ? 3 : 5);
      if (wet) {
        disk(ctx, x, y - z, size, '#9decf3', '#347886', 1.2);
        disk(ctx, x - size * .3, y - z - size * .3, size * .5, '#ffffff');
      } else {
        disk(ctx, x, y, size * .8, '#361f1a55');
        polygon(ctx, [x-size,y-z, x,y-z-size, x+size,y-z+size*.35, x,y-z+size*.67], '#c89055', rim, 1.2);
      }
    }
  }
}

// Six feet leave two staggered runs. The four wings push out in
// broader pairs, leaving the middle open around the dancer.
function beat(ctx, { radius, style }, t, quiet) {
  const wings = style === 'dance_e';
  const d = Math.min(radius, 186);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    for (let i = 0; i < (wings ? 2 : 3); i++) {
      const f = i / (wings ? 1 : 2);
      const beat = ease(t * 3.1 - i * .4);
      const lift = Math.sin(Math.PI * t) * (wings ? 45 : 21);
      ctx.save();
      stand(ctx, d * (.27 + beat * .36 + f * .18), d * ((f - .5) * .91 + side * .09), lift);
      ctx.rotate(wings ? -.76 + f * .82 + t * .54 : .27 - f * 1.17 + t * .58);
      const s = (.42 + .62 * beat) * (wings ? 1.08 : .82);
      ctx.scale(s, s * (.92 + .35 * Math.sin(6 * t - i * 2)));
      const color = i % 2 ? '#f49538' : '#ef4d35';
      if (!quiet) brush(ctx, 16, -3, 81, -39, color, .92);
      ctx.beginPath();
      ctx.moveTo(-41, 6);
      ctx.bezierCurveTo(-14, -25, 13, -9, 53, -27);
      ctx.quadraticCurveTo(41, -9, 21, -4);
      ctx.lineTo(30, -4);
      ctx.quadraticCurveTo(14, 9, -3, 6);
      ctx.lineTo(4, 9);
      ctx.quadraticCurveTo(-14, 13, -41, 6);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-31, 5);
      ctx.quadraticCurveTo(5, -9, 42, -19);
      ctx.quadraticCurveTo(9, 1, -31, 5);
      ctx.fillStyle = '#ffec99';
      ctx.fill();
      if (!quiet) fleck(ctx, 9, -26, 7, -4, .52, '#ffd680');
      ctx.restore();
    }
    ctx.restore();
  }
}

function blessing(ctx, { radius, style }, t, quiet) {
  const length = Math.min(112, radius * .67 + 12);
  const returning = style !== 'longevity_q';
  const d = length * (returning ? 1 - .56 * ease(t) : .42 + .57 * ease(t * 1.5));
  const lift = 69 * t;
  for (let side = -1; side <= 1; side += 2) {
    ctx.save();
    stand(ctx, side * d, side * 16, lift);
    ctx.scale(side, side === 1 ? 1 : .76);
    ctx.rotate(-.53 + .74 * ease(t * 2));
    if (!quiet) {
      halo(ctx, 8, -32, 38, 56, '#ffbb43', .78);
      fleck(ctx, -14, -46 * t, 1, 11, .7, '#fff5a6');
    }
    const h = 66 * (.45 + .55 * ease(t * 3.4));
    ctx.beginPath();
    ctx.moveTo(-33, 31);
    ctx.quadraticCurveTo(11, -6, 7, -h);
    ctx.quadraticCurveTo(33, -11, -33, 31);
    ctx.fillStyle = '#ffbc37';
    ctx.fill();
    fleck(ctx, 7, -h * .8, 1, -21, .61, '#fff5b4');
    if (!quiet) {
      ctx.rotate(-1.06);
      brush(ctx, h, 0, h + 32, -30, '#ffc135', .8);
    }
    ctx.restore();
  }
}

export const spellBursts = [
  ['warden', guard], ['warden_e', guard],
  ['stone_q', fragments], ['stone_e', fragments], ['stone', fragments],
  ['venom', venom], ['venom_q', venom], ['venom_e', venom],
  ['drought', heatWave], ['drought_e', heatWave],
  ['quill', thorns], ['quill_e', thorns], ['coil', lash], ['coil_e', lash],
  ['hunt', pounce], ['hunt_q', pounce], ['hunt_e', catchShot],
  ['dance', beat], ['dance_q', beat], ['dance_e', beat],
  ['longevity', blessing], ['longevity_q', blessing], ['longevity_e', blessing],
];
