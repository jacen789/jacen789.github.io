import { TAU, disk, gem, halo, polygon, stand } from './space.js';
import { pebble } from './spell-fields.js';

// Impact art is short and open. A closed contour is reserved for an
// ongoing area or a warning that a player still has time to evade.
function trail(ctx, r, a, end, color, width) {
  ctx.beginPath();
  ctx.arc(0, 0, r, a, end);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function fragments(ctx, { radius: r }, t, quiet) {
  const count = quiet ? 3 : 6;
  for (let i = 0; i < count; i++) {
    const a = i * TAU / count + .36;
    const d = r * (.7 + (i % 3) * .1);
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    const z = Math.sin(Math.PI * t) * (22 + i * 7);
    trail(ctx, r, a - .16, a + .36, '#fff0bd', 3.2);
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
    const a = i * TAU / count;
    const x = Math.cos(a) * r * .8, y = Math.sin(a) * r * .8;
    const z = (i % 3 + 2) * 23 * t;
    trail(ctx, r, a - .2, a + .32, '#fb6926', 9);
    trail(ctx, r - 1, a - .22, a + .29, '#ffefaa', 3);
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

function spiral(ctx, sw, t, quiet) {
  const pull = sw.style === 'coil' || sw.style === 'venom_e';
  const r = Math.max(12, pull ? sw.maxRadius * (1 - t) : sw.radius);
  const coil = sw.style.startsWith('coil');
  const color = coil ? '#be74e5' : '#89e775';
  const n = coil ? 1 : quiet ? 2 : 3;
  for (let i = 0; i < n; i++) {
    const a = TAU * i / n + t * (pull ? 3.6 : -2);
    ctx.save();
    ctx.rotate(a);
    // One tail lashes through the stop. Poison gathers in narrow streams.
    ctx.beginPath();
    ctx.moveTo(-r * .75, r * .39);
    ctx.bezierCurveTo(-r * .19, r * .88, r * .93, r * .84, r, -r * .23);
    ctx.bezierCurveTo(r * .76, r * .46, -r * .06, r * .84, -r * .75, r * .39);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = coil ? '#582d66' : '#2d6149';
    ctx.lineWidth = 3;
    ctx.stroke();
    if (!quiet) {
      ctx.translate(r, -r * .22);
      if (coil) polygon(ctx, [-9, 16, -6, 1, 9, -20, 8, -5, 13, -9, 6, 7],
        '#ffe59d', '#7c447d', 2);
      else polygon(ctx, [-11, 0, -2, -13, 8, -16, 5, 3, 8, 10], color, '#d8ffa8', 1.7);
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

function pounce(ctx, { radius: r, style }, t, quiet) {
  const n = style === 'hunt' && !quiet ? 2 : 1;
  for (const sign of [-1, 1]) {
    ctx.save();
    ctx.scale(sign, 1);
    for (let i = 0; i < n; i++) {
      const d = Math.min(125, r) * (1 - i * .29);
      ctx.beginPath();
      ctx.moveTo(d, -d * .83);
      ctx.quadraticCurveTo(d * .3, -d * .8, d * .14, d * .75);
      ctx.quadraticCurveTo(d * .53, -d * .13, d, -d * .83);
      ctx.fillStyle = '#f6f1ff';
      ctx.fill();
      ctx.strokeStyle = '#9269d9';
      ctx.lineWidth = 3;
      ctx.stroke();
      if (!quiet) halo(ctx, d * .51, -d * .28, 27, 24, '#bc86fb', .76);
    }
    ctx.restore();
  }
}

function beat(ctx, { radius: r, style }, t, quiet) {
  const wings = style === 'dance_e';
  const n = wings ? 4 : 6;
  ctx.rotate(wings ? .5 : .12 + t * .6);
  for (let i = 0; i < n; i++) {
    ctx.rotate(TAU / n);
    const d = Math.min(r, 186);
    if (!quiet) trail(ctx, d, -.19, .23, '#ffd986', 3.6);
    ctx.beginPath();
    ctx.moveTo(.42 * d, 4);
    ctx.bezierCurveTo(.8 * d, -30, .8 * d, -16, d, -25);
    ctx.quadraticCurveTo(.76 * d, 18, .42 * d, 4);
    ctx.fillStyle = i % 2 ? '#f79740' : '#ed5650';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#fff1aa';
    ctx.stroke();
  }
}

function blessing(ctx, { radius }, t, quiet) {
  const n = quiet ? 3 : 6;
  for (let i = 0; i < n; i++) {
    const a = TAU * i / n;
    trail(ctx, radius, a, a + .6, '#ffeb97', 3.3);
    ctx.save();
    stand(ctx, Math.cos(a) * radius * .82, Math.sin(a) * radius * .82, 8 + 79 * t);
    halo(ctx, 0, 0, 28, 51, '#fff87a', .55);
    gem(ctx, 0, 0, 6, 15, '#ffac33', '#fff7b4');
    if (!quiet) disk(ctx, 4, 17 + 20 * t, 3.5, '#fff4af');
    ctx.restore();
  }
}

export const spellBursts = [
  ['stone_q', fragments], ['stone_e', fragments], ['stone', fragments],
  ['venom', spiral], ['venom_q', spiral], ['venom_e', spiral],
  ['drought', heatWave], ['drought_e', heatWave],
  ['quill', thorns], ['quill_e', thorns], ['coil', spiral], ['coil_e', spiral],
  ['hunt', pounce], ['hunt_q', pounce], ['hunt_e', thorns],
  ['dance', beat], ['dance_q', beat], ['dance_e', beat],
  ['longevity', blessing], ['longevity_q', blessing], ['longevity_e', blessing],
];
