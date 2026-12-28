import { TAU, disk, gem, halo, polygon, stand } from './space.js';
import { pebble, tigerTail } from './spell-fields.js';

// These short marks dissolve into the field or the terrain. An impact
// shares its palette with the warning but never repeats its perimeter.
function fragments(ctx, { radius: r }, t, quiet) {
  const count = quiet ? 3 : 6;
  for (let i = 0; i < count; i++) {
    const a = i * TAU / count + .36;
    const d = r * (.7 + (i % 3) * .1);
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    const z = Math.sin(Math.PI * t) * (22 + i * 7);
    // The spray follows each chip, leaving the ground unobscured.
    ctx.save();
    halo(ctx, x, y, 15, 8, '#5c412a', .8);
    stand(ctx, x, y, z);
    ctx.rotate(a + t * 1.8);
    pebble(ctx, 0, 0, .28 + .13 * (i % 2));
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
    polygon(ctx, [d - 36, -5, d - 4, -10, d - 9, -1, d + 24, 6, d - 16, 7, d - 15, 0],
      '#ffdf92', '#d24f21', 2.2);
    ctx.restore();
    if (quiet) continue;
    ctx.save();
    stand(ctx, x, y, z);
    halo(ctx, 0, -6, 24, 46, '#ff9535', .85);
    ctx.beginPath();
    ctx.moveTo(-14, 8);
    ctx.bezierCurveTo(14, -18, -9, -18, 19, -51);
    ctx.bezierCurveTo(1, -22, 28, -11, -14, 8);
    ctx.fillStyle = '#ffefc4b8';
    ctx.fill();
    ctx.restore();
  }
}

function lash(ctx, sw, t, quiet) {
  const pull = sw.style === 'coil';
  const r = Math.max(12, pull ? sw.maxRadius * (1 - t) : sw.radius);
  ctx.rotate(t * (pull ? 3.6 : -2));
  ctx.beginPath();
  ctx.moveTo(-r * .75, r * .39);
  ctx.bezierCurveTo(-r * .19, r * .88, r * .93, r * .84, r, -r * .23);
  ctx.bezierCurveTo(r * .76, r * .46, -r * .06, r * .84, -r * .75, r * .39);
  ctx.fillStyle = '#be74e5';
  ctx.fill();
  ctx.strokeStyle = '#582d66';
  ctx.lineWidth = 3;
  ctx.stroke();
  if (quiet) return;
  ctx.translate(r, -r * .22);
  polygon(ctx, [-9, 16, -6, 1, 9, -20, 8, -5, 13, -9, 6, 7], '#ffe59d', '#7c447d', 2);
}

function serpent(ctx, x, y, side, scale, reach, quiet) {
  ctx.save();
  stand(ctx, x, y);
  ctx.scale(side * scale, scale);
  const u = 17 + 22 * reach;
  const v = -54 + reach * 21;
  ctx.beginPath();
  ctx.moveTo(-43, 6);
  ctx.bezierCurveTo(31, -15, -53, -43, u, v - 6);
  ctx.lineTo(u, v + 8);
  ctx.bezierCurveTo(-26, -42, 37, -6, -43, 6);
  ctx.fillStyle = '#74d766';
  ctx.fill();
  ctx.strokeStyle = '#235046';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.translate(u, v);
  polygon(ctx, [-16, -4, 4, -12, 18, -3, 25, 7, 9, 6, -11, 9, -3, 2],
    '#7cd857', '#c7ff9f', 2.5);
  polygon(ctx, [8, 6, 19, 6, 10, 20], '#fff7c1');
  if (!quiet) {
    polygon(ctx, [-1, -7, 11, -3, 5, 1], '#203f34');
    disk(ctx, 4, -3, 1.7, '#ffffa0');
    polygon(ctx, [-23, -4, -9, 4, -22, 2], '#dcffa1');
  }
  ctx.restore();
}

function venom(ctx, { style, radius, maxRadius }, t, quiet) {
  // Each of the nine jaw sites already has a closing bite. Scatter
  // droplets from the middle bite of each row, without extra heads.
  if (style === 'venom') {
    const d = Math.min(radius, 110);
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.scale(sign, sign);
      polygon(ctx, [.26 * d, -2, d, -.49 * d, .74 * d, -.14 * d], '#8fe06e', '#caffac', 2);
      if (!quiet) disk(ctx, d * .95, d * .16, 5, '#bafd89');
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
      polygon(ctx, [-6, 7, -8, -48, 6, -48, 6, 8], '#ba5932', '#ffe08e', 3);
      polygon(ctx, [-24, -55, -9, -53, 3, -65, 13, -56, 24, -60, 14, -44, -15, -44],
        '#473434', '#ffe29c', 3);
      gem(ctx, -2, -26, 7, 11, '#ffce65', '#fff5cb');
    }
    ctx.restore();
  }
}

function thorns(ctx, { radius: r, color }, t, quiet) {
  const n = quiet ? 5 : 10;
  for (let i = 0; i < n; i++) {
    ctx.rotate(TAU / n);
    polygon(ctx, [r * .35, 0, r * .78, -6, r, 0, r * .78, 6], '#fff0df', color, 2.4);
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
    ctx.strokeStyle = base;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    if (chase) {
      for (let i = 0; i < 2; i++) {
        ctx.translate(0, 8);
        polygon(ctx, [6, 19, 25, 16, reach, 23, 29, 21], '#fee7ba', '#874b54', 1.6);
      }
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
      ctx.save();
      ctx.translate(d * (.4 + f * .37), d * ((f - .5) * .93 + side * .09));
      ctx.rotate(wings ? -.66 + f * .56 + t * .4 : .27 - f * 1.17);
      const s = (.47 + .53 * Math.sin((.85 * t + .13 * f) * Math.PI)) * (wings ? 1.2 : .86);
      ctx.scale(s, s);
      ctx.beginPath();
      ctx.moveTo(-41, 6);
      ctx.bezierCurveTo(-8, -27, 24, -11, 53, -27);
      ctx.quadraticCurveTo(25, 23, -41, 6);
      ctx.fillStyle = i % 2 ? '#f79740' : '#ed5650';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#fff1aa';
      ctx.stroke();
      if (!quiet) polygon(ctx, [-29, 5, 25, -11, -6, 3], '#ffd680');
      ctx.restore();
    }
    ctx.restore();
  }
}

function blessing(ctx, { radius }, t, quiet) {
  const d = Math.min(112, radius * .67 + 12);
  const lift = 66 * t;
  for (const side of [-1, 1]) {
    ctx.save();
    stand(ctx, side * d, side * 16, lift);
    ctx.scale(side, side === 1 ? 1 : .76);
    ctx.beginPath();
    ctx.moveTo(-33, 31);
    ctx.quadraticCurveTo(11, -6, 7, -57);
    ctx.quadraticCurveTo(33, -11, -33, 31);
    ctx.fillStyle = '#ffbf4c';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff2ad';
    ctx.stroke();
    if (!quiet) {
      halo(ctx, 7, -55, 28, 41, '#fff87a', .58);
      gem(ctx, -14, -25, 5, 10, '#fff5a6');
    }
    gem(ctx, 7, -55, 7, 15, '#ffac33', '#fff7b4');
    ctx.restore();
  }
}

export const spellBursts = [
  ['warden', guard], ['warden_e', guard],
  ['stone_q', fragments], ['stone_e', fragments], ['stone', fragments],
  ['venom', venom], ['venom_q', venom], ['venom_e', venom],
  ['drought', heatWave], ['drought_e', heatWave],
  ['quill', thorns], ['quill_e', thorns], ['coil', lash], ['coil_e', lash],
  ['hunt', pounce], ['hunt_q', pounce], ['hunt_e', thorns],
  ['dance', beat], ['dance_q', beat], ['dance_e', beat],
  ['longevity', blessing], ['longevity_q', blessing], ['longevity_e', blessing],
];
