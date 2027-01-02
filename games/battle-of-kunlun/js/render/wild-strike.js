import { wildLaunch, WILD_IMPACT_SECONDS, WILD_STRIKES } from '../core/wild-strike.js';
import { lineBlockedByWalls } from '../core/math.js';
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { brush, ease, fade, fleck } from './pigment.js';
import { dragonBreath, tigerClaws } from './guardian-strike.js';
import { canWindUp, clipWildReach } from './wild-warning.js';
import { ridgeCover } from './terrain-cover.js';
import { disk, halo, stand } from './space.js';

// Resolve each airborne piece once. Incoming feathers and stones
// stay readable over a melee. Spent feathers, spray and soil can pass
// behind a body. Their shadows have already landed on the ground.
function airborne(bodies, view, draw, piece, incoming = false) {
  const { x, y, z } = piece;
  const cover = ridgeCover(x, y, view, 48, 64, 64 + z * RISE_SCALE / GROUND_SCALE);
  const depth = incoming ? Infinity : y + z * GROUND_SCALE / RISE_SCALE;
  bodies.push({ depth, cover, draw, body: piece });
}

// A single broken upper vane and a longer, curved lower one. Roll the
// outer two feathers apart in flight; the young bird keeps one downy tip.
function drawQuill(ctx, { x, y, z, size, angle, alpha, roll, flight }) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  stand(ctx, x, y, z);
  ctx.rotate(angle);
  ctx.scale(size, size * roll);
  if (flight < 1) {
    fleck(ctx, -29, -3, 15, 3, .56, '#70e5ff80');
    fleck(ctx, -40, -7, 9, 2, .32, '#dcffffa3');
  }
  ctx.beginPath();
  ctx.moveTo(2, 0);
  ctx.bezierCurveTo(-9, -10, -15, -9, -24, -10);
  ctx.lineTo(-21, -6);
  ctx.quadraticCurveTo(-26, -6, -34, -12);
  ctx.quadraticCurveTo(-32, -5, -27, -1);
  ctx.lineTo(-34, -4);
  ctx.bezierCurveTo(-26, 10, -11, 10, 2, 0);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#153958';
  ctx.stroke();
  ctx.fillStyle = '#40b9d4';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(2, 0);
  ctx.quadraticCurveTo(-14, -2, -32, -10);
  ctx.quadraticCurveTo(-23, 6, 2, 0);
  ctx.fillStyle = '#e5fffd';
  ctx.fill();
  fleck(ctx, -6, -.5, 17, 2, .18, '#ffe592');
  ctx.restore();
}

function stageQuills(ctx, camp, view, bodies, flight, spent) {
  const dx = camp.strike.x - camp.x, dy = camp.strike.y - camp.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  const lift = camp.parentId ? 33 : 49;
  const peak = camp.parentId ? 16 : 23;
  const z = (1 - flight) * (lift + peak * 4 * flight);
  const fall = (lift + peak * 4 * (2 * flight - 1)) * RISE_SCALE;
  const fan = camp.parentId ? 0 : 1;
  const pitch = Math.atan2(dy * GROUND_SCALE + fall, dx);
  const alpha = fade(1 - spent) * (view.crowded && flight === 1 ? .74 : 1);
  const landed = view.reduced ? 0 : ease(spent);
  const angle = Math.atan2(dy, dx);
  ctx.globalAlpha *= alpha;
  for (let i = -fan; i <= fan; i++) {
    const spread = i * (22 * ease(flight) + landed * 6);
    const x = camp.x + dx * flight - dy / length * spread;
    const y = camp.y + dy * flight + dx / length * spread;
    if (blocked(camp, view, x, y)) continue;
    const size = (i || camp.parentId ? .8 : 1.1) * (1 - landed * .34);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    fleck(ctx, -11 * size, 0, 17 * size, 0, .86, '#1626357d');
    ctx.restore();
    const roll = view.reduced ? 1 : .85 + .23 * Math.sin(7 * flight + i);
    airborne(bodies, view, drawQuill, {
      x, y, z, size, roll, alpha, flight, angle: pitch + i * (.22 + landed * .62),
    }, flight < 1);
  }
}

// Test a raised piece at its feet, never at its apparent screen height.
function blocked(camp, view, x, y) {
  return view.world?.obstacles?.length && lineBlockedByWalls(camp.x, camp.y, x, y, view.world.obstacles);
}

// Large stones and small clods share the same warm broken facet.
function clod(ctx, size) {
  ctx.scale(size, size);
  ctx.beginPath();
  ctx.moveTo(-12, -2);
  ctx.quadraticCurveTo(-8, -11, -1, -11);
  ctx.lineTo(9, -7);
  ctx.quadraticCurveTo(16, 1, 8, 9);
  ctx.lineTo(-3, 11);
  ctx.quadraticCurveTo(-12, 8, -12, -2);
  ctx.fillStyle = '#693e2c';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-12, -2);
  ctx.lineTo(-5, -10);
  ctx.lineTo(5, -10);
  ctx.lineTo(11, -2);
  ctx.lineTo(4, 5);
  ctx.lineTo(-6, 4);
  ctx.fillStyle = '#cf8446';
  ctx.fill();
  fleck(ctx, -2, -6, 10, -3, .69, '#ffdc8b');
}

function drawStone(ctx, { x, y, z, u }) {
  ctx.save();
  stand(ctx, x, y, z);
  ctx.rotate(5.6 * u);
  halo(ctx, 0, 0, 26, 26, '#ffbe53', .52);
  fleck(ctx, 18, 4, 4, 3, .84, '#ffdfa4');
  fleck(ctx, -12, -15, 5, -3, .9, '#bf7335');
  clod(ctx, 1.32);
  ctx.restore();
}

function drawChip(ctx, { x, y, z, size, water, angle, alpha, trail }) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  stand(ctx, x, y, z);
  ctx.rotate(angle);
  if (water) {
    ctx.scale(size, size);
    if (trail) {
      fleck(ctx, -16, 6, 11, -6, .78, '#6ae2e599');
      fleck(ctx, -14, 7, 5, -3, .88, '#e4ffff');
    }
    ctx.beginPath();
    ctx.moveTo(-14, 1);
    ctx.bezierCurveTo(12, -12, 13, 4, 3, 6);
    ctx.quadraticCurveTo(-4, 6, -14, 1);
    ctx.fillStyle = '#38b7c9';
    ctx.fill();
    fleck(ctx, 2, 0, 7, -2, .89, '#dbffff');
  } else {
    if (trail) fleck(ctx, -13, 5, 4, -5, .9, '#deb378');
    clod(ctx, size * .88);
  }
  ctx.restore();
}

function stageBank(ctx, camp, view, bodies, t) {
  const water = camp.kind === 'flood_ape';
  const a = Math.atan2(camp.strike.y - camp.y, camp.strike.x - camp.x);
  const quiet = view.reduced || view.crowded || view.detail === false;
  const alpha = fade((1 - t) * 1.28) * (quiet ? .78 : 1);
  ctx.globalAlpha *= alpha;
  // Alternate banks so the four-piece version still opens both ways.
  for (let k = 0; k < (quiet ? 4 : 8); k++) {
    const u = view.reduced ? .52 : Math.min(1, t * (1 + .093 * (k % 3)));
    const angle = a + (k % 2 ? -1 : 1) * (.33 + (k >> 1) * .68 + (k % 3) * .14);
    const r = (water ? 14 : 24) + (43 + k % 3 * 13) * ease(u);
    const vx = Math.cos(angle), vy = Math.sin(angle);
    const x = camp.strike.x + vx * r, y = camp.strike.y + vy * r;
    if (blocked(camp, view, x, y)) continue;
    const height = (water ? 77 : 32) * (.54 + .18 * (k % 4));
    const z = 4 * u * (1 - u) * height;
    const speed = (43 + k % 3 * 13) * 2 * (1 - u);
    const pitch = Math.atan2(vy * speed * GROUND_SCALE + 4 * (2 * u - 1) * height * RISE_SCALE, vx * speed);
    const size = (water ? .71 : .43) + .16 * ((k + 2) % 3);
    disk(ctx, x, y, size * 5, '#14312e59');
    airborne(bodies, view, drawChip, {
      x, y, z, size, alpha, water, trail: !quiet && k % 3 === 0, angle: water ? pitch : angle + u * 3.4,
    });
  }
}

// The long-armed ape scoops water in from either side. Its two raised
// palms fold together at the lock, then break into separate airborne drops.
function scoop(ctx, distance, t, quiet) {
  const swing = fade((t - .16) / .84);
  const reach = Math.min(26, distance * .4);
  const x = reach + (distance - reach) * swing;
  const gap = 13 + 17 * Math.sin(swing * Math.PI) - 8 * swing;
  for (let side = -1; side <= 1; side += 2) {
    ctx.save();
    ctx.scale(1, side);
    ctx.translate(x, gap);
    ctx.rotate(.79 - swing * 1.56);
    const span = 18 + 27 * ease(t);
    halo(ctx, -6, 0, span * .79, 26, '#309dab', .8);
    brush(ctx, 0, 0, span, 33, '#148daf');
    brush(ctx, 4, 2, span * .8, 22, '#75f5e6');
    if (!quiet) {
      fleck(ctx, -10, 9, 6, 1, 1.2, '#baffff');
      fleck(ctx, -23, 3, 4, 3, .98, '#95e4fb');
    }
    ctx.restore();
  }
}

// A rounded, spilling lip leads the school. Break the two sides at
// different moments so the wake does not read like a pair of blades.
function tide(ctx, distance, t, preparing, quiet) {
  const run = preparing ? fade(t) : 1;
  const lift = preparing ? 0 : ease(t * 1.28);
  const lead = distance * (.16 + .84 * run) + 24 * lift;
  const width = 12 + 13 * run + 9 * lift;
  const length = Math.min(lead, 66 + lift * 14);
  halo(ctx, lead - 7, 0, width * 1.6, width * 1.66, '#31cad8', .64);
  for (let side = -1; side <= 1; side += 2) {
    const roll = Math.sin((run + lift) * 6.1 + side * 1.7);
    ctx.save();
    ctx.translate(lead, 0);
    ctx.scale(length * (1 + .12 * side), side * width);
    ctx.beginPath();
    ctx.moveTo(-1, .88);
    ctx.bezierCurveTo(-.57, .46, -.27, .8, -.16, -.13);
    ctx.bezierCurveTo(.05, -.07, .12, .22, -.06, .53);
    ctx.bezierCurveTo(-.2, 1.03, -.54, .9, -.81, 1.09);
    ctx.quadraticCurveTo(-.69, .83, -.5, .78);
    ctx.fillStyle = '#126889cf';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-.77, .97);
    ctx.bezierCurveTo(-.39, .46, -.2, .78, -.1, .11);
    ctx.quadraticCurveTo(-.07, -.15, .04, -.03);
    ctx.bezierCurveTo(.13, .02, -.01, .9, -.38, .83);
    ctx.quadraticCurveTo(-.46, .71, -.77, .97);
    ctx.fillStyle = '#49d9d8';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-.51, .94);
    ctx.bezierCurveTo(-.35, .65, -.23, .87, -.17, .56);
    ctx.quadraticCurveTo(-.06, .6, -.14, .73);
    ctx.bezierCurveTo(.05, .49, -.07, .19, .014, -.04);
    ctx.bezierCurveTo(.13, .04, .05, .63, -.07, .71);
    ctx.bezierCurveTo(-.22, 1.15, -.26, .66, -.51, .94);
    ctx.fillStyle = '#d6ffff';
    ctx.fill();
    if (!quiet) {
      const crest = -.23 + roll * .09;
      disk(ctx, crest, .89, .045, '#f4fff6');
      fleck(ctx, -.07 + roll * .08, .97, .043, -.11, .9, '#e4ffff');
      fleck(ctx, -.32, 1.1 + roll * .11, .05, -.04, 1.3, '#a0eee6');
      fleck(ctx, -.55, .53, .09, -.15, .68, '#9bf9eb');
    }
    ctx.restore();
  }
}

function uproot(ctx, distance, t, quiet) {
  const head = distance * (.3 + .7 * t * t);
  const depth = 10 + t * 10;
  for (let side = -1; side <= 1; side += 2) {
    ctx.save();
    ctx.translate(head, side * depth);
    ctx.scale(1, side);
    const reach = Math.min(head, 53);
    brush(ctx, 0, 0, reach, -37, '#542a19');
    brush(ctx, 2, -1, reach * .76, -33, '#f4a236');
    fleck(ctx, -5, -4, 11, 6, .68, '#ffe7a2');
    if (!quiet) {
      fleck(ctx, -19, 7, 7, 3, .94, '#925337');
      fleck(ctx, -19, 5, 6, 2, .7, '#ffda90');
    }
    ctx.restore();
  }
}

function pound(ctx, distance, t, preparing, young, thrown, quiet) {
  if (young) {
    const reach = preparing ? fade((t - .59) / .41) : 1;
    const p = reach * distance + (preparing ? 0 : t * 22);
    ctx.translate(p, 0);
    ctx.rotate(-.6 + (preparing ? 0 : t));
    for (let side = -1; side <= 1; side += 2) {
      brush(ctx, 12, side * 6, 19 + reach * 13, -19, '#ed9739');
      fleck(ctx, 9, side * 6, 8, -3, .45, '#fff6d5');
    }
    return;
  }
  if (preparing) {
    const u = fade((t - .36) / .64);
    const x = 20 + (distance - 20) * u;
    halo(ctx, x, -12, 26, 18, '#ffac42', .65);
    brush(ctx, x + 8, -12, 27 + u * 34, 19 + u * 22, '#ffaf42', .41 + .5 * t);
    if (!quiet) fleck(ctx, x - 5, -7, 7, -3, .64, '#fff0ae');
    return;
  }
  ctx.translate(distance, 0);
  const r = (thrown ? 11 : 16) + ease(t * 1.24) * (thrown ? 26 : 33);
  for (let i = 0; i < (quiet ? 3 : 6); i++) {
    const a = i * 2.4 + .34;
    const d = r * (.75 + .13 * (i % 3));
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    halo(ctx, x, y, 24, 16, i % 2 ? '#b2733c' : '#ffe6a4', .68);
    fleck(ctx, x * 1.11, y * 1.21, 6, i % 2 ? 4 : -5, .95, '#815233');
    fleck(ctx, x * 1.11, y * 1.21 - 2, 5, i % 2 ? 3 : -4, .69, '#ffcc70');
  }
  if (!thrown) {
    ctx.rotate(.61);
    brush(ctx, r, 4, r * 1.6, r * .82, '#ff9631');
    brush(ctx, r * .45, 14, r * 1.5, -r * .82, '#ffe095');
  }
}

function drawWildRelease(ctx, camp, view) {
  const { x, y, remaining } = camp.strike;
  const preparing = remaining > 0;
  const dx = x - camp.x, dy = y - camp.y;
  const a = Math.atan2(dy, dx), d = Math.hypot(dx, dy);
  const u = preparing ? 1 - remaining / WILD_STRIKES[camp.kind].windup : -remaining / WILD_IMPACT_SECONDS;
  const t = view.reduced ? (preparing ? .62 : .41) : u;
  const quiet = view.reduced || view.crowded || view.detail === false;
  ctx.save();
  clipWildReach(ctx, camp, view);
  ctx.translate(camp.x, camp.y);
  ctx.rotate(a);
  ctx.globalAlpha *= (quiet ? .79 : 1) * (preparing ? .52 + .45 * u : fade((1 - u) * 1.3));
  switch (camp.kind) {
    case 'tyrant': dragonBreath(ctx, d, a, t, preparing, quiet); break;
    case 'overlord': tigerClaws(ctx, d, t, preparing, quiet); break;
    case 'flood_ape': scoop(ctx, d, t, quiet); break;
    case 'heluo': tide(ctx, d, t, preparing, quiet); break;
    case 'earth_boar': uproot(ctx, d, t, quiet); break;
    case 'red_buff': case 'young_ape':
      pound(ctx, d, t, preparing, camp.kind === 'young_ape', wildLaunch(camp) < 1, quiet);
      break;
  }
  ctx.restore();
}

export function stageWildStrike(ctx, camp, view, bodies, ready = canWindUp(camp, view)) {
  if (!camp.strike) return;
  const { x, y, remaining } = camp.strike;
  const { radius, windup, field } = WILD_STRIKES[camp.kind];
  const quill = camp.kind === 'blue_buff' || camp.kind === 'fledgling';
  const t = 1 - remaining / windup;
  const launch = wildLaunch(camp);
  if (remaining > 0) {
    if (!ready) return;
    if (launch === 1) {
      bodies.push({ depth: Infinity, body: camp, draw: drawWildRelease });
    } else if (t > launch || view.reduced) {
      const u = view.reduced ? .52 : (t - launch) / (1 - launch);
      ctx.save();
      clipWildReach(ctx, camp, view);
      if (quill) stageQuills(ctx, camp, view, bodies, u, 0);
      else {
        const sx = camp.x + u * (x - camp.x), sy = camp.y + u * (y - camp.y);
        const z = (1 - u) * (47 + 344 * u);
        if (!blocked(camp, view, sx, sy)) {
          disk(ctx, sx, sy, 10, '#1420278c');
          airborne(bodies, view, drawStone, { x: sx, y: sy, z, u }, true);
        }
      }
      ctx.restore();
    }
    return;
  }
  const spent = Math.min(1, -remaining / WILD_IMPACT_SECONDS);
  ctx.save();
  clipWildReach(ctx, camp, view);
  halo(ctx, x, y, radius * 1.22, radius, camp.accent, (1 - spent) * (view.crowded ? .74 : 1));
  if (quill) stageQuills(ctx, camp, view, bodies, 1, spent);
  else if (field) stageBank(ctx, camp, view, bodies, spent);
  else bodies.push({ depth: Infinity, body: camp, draw: drawWildRelease });
  ctx.restore();
}
