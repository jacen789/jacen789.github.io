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
