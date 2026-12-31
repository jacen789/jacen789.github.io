// Persistent ground changes paint first, then strike warnings, then bodies.
// Overlapping stepping stones and waves share one edge, including on a guest.
import { valleyWind } from '../core/river-weather.js';
import { AIR } from '../core/world-reactions.js';
import { fangs } from './serpent.js';
import { RIVERBED } from '../core/riverbed.js';
import { paintCrossing, paintRiverbed } from './riverbed.js';
import { FIELD_ARTS } from '../core/beast-arts.js';
import { HERO_KITS } from '../core/skill-data.js';
import { artLine } from '../core/art-targets.js';
import { ALLY, INK, SELF, TAU, dangerEdge, disk, enemyColor, exposedArcs, gem, halo, polygon, stand, warnGround } from './space.js';

const surfaces = ['flood', 'marsh', 'rubble', 'bank', 'dry'];
const colors = {
  bank: ['#c194598a', '#8e643bd9', '#ffedb9'],
  dry: ['#c880459b', '#a653348e', '#ffbb6e'],
  flood: ['#207ac2ab', '#099eaaa8', '#b7fff8'],
  marsh: ['#314f4cba', '#4b914aaf', '#c2fa71'],
};

function rim(ctx, radius, start, end, color, weight) {
  ctx.beginPath();
  ctx.arc(0, 0, radius, start, end);
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.stroke();
}

// Low, cut faces show the difference between a stepping stone and a
// blocking ridge. Keep tops parallel to the terrain, not to the camera.
export function pebble(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  polygon(ctx, [-29, -1, -3, -18, 30, -5, 28, 12, 4, 21, -25, 16], '#684e38', '#563f31', 2);
  polygon(ctx, [-28, -1, 4, 10, 4, 18, -24, 14], '#a4794d');
  polygon(ctx, [-28, -3, -11, -20, 15, -17, 29, -6, 22, 5, 4, 10, -20, 7], '#deb174', '#f7d995', 2);
  polygon(ctx, [-26, -3, -11, -19, 13, -16, -3, -12], '#fff0b0');
  ctx.restore();
}

// A small branch and two vermilion tracks surface on a receding shoal.
// They share the ground plane, never the collision or pickup layers.
function riverOffering(ctx, zone) {
  if (!zone.twig || zone.life > 2) return;
  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, (2 - zone.life) * 3, zone.life * 3));
  branch(ctx);
  ctx.restore();
}

function branch(ctx) {
  ctx.save();
  ctx.translate(0, 4);
  ctx.rotate(-.25);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-59, 36);
  ctx.quadraticCurveTo(-22, 8, 17, 8);
  ctx.quadraticCurveTo(50, -2, 69, -24);
  ctx.moveTo(20, 7);
  ctx.quadraticCurveTo(33, -5, 38, -25);
  ctx.strokeStyle = '#58301e';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = '#fac270';
  ctx.lineWidth = 3;
  ctx.stroke();
  for (const [x, y, a] of [[39, -24, -1.28], [51, -8, .12], [63, -19, -.57]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    polygon(ctx, [0, 0, 11, -6, 27, -1, 12, 6], '#78a744', '#ffedaf', 1.8);
    polygon(ctx, [0, 0, 22, -1, 11, 2], '#faeca6');
    ctx.restore();
  }
  for (let i = 0; i < 2; i++) {
    ctx.save();
    ctx.translate(-26 + 28 * i, -10 - 19 * i);
    ctx.rotate(.63);
    ctx.beginPath();
    ctx.moveTo(-10, -9);
    ctx.lineTo(0, 0);
    ctx.lineTo(10, -9);
    ctx.moveTo(0, -15);
    ctx.lineTo(0, 7);
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#ffe4a9';
    ctx.stroke();
    ctx.lineWidth = 4.4;
    ctx.strokeStyle = '#a42015';
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function clay(ctx, r, cracked, quiet, bend) {
  if (!cracked) {
    pebble(ctx, r * .27, -r * .34, .77);
    pebble(ctx, -r * .43, -r * .02, 1.07);
    pebble(ctx, r * .12, r * .32, .91);
    if (!quiet) {
      pebble(ctx, r * .62, r * .23, .42);
      pebble(ctx, -r * .16, -r * .57, .41);
    }
    return;
  }
  ctx.beginPath();
  ctx.rotate(bend);
  for (let k = 0; k < 5; k++) {
    const span = r * (.83 + .16 * Math.cos(k * 3.7 + bend));
    ctx.rotate(1.21 + .34 * Math.sin(k * 5 + bend));
    ctx.moveTo(.12 * span, 0);
    ctx.lineTo(.38 * span, 13);
    ctx.lineTo(.59 * span, -9);
    ctx.lineTo(.73 * span, 7);
    ctx.lineTo(span, -12);
    if (!quiet) {
      ctx.moveTo(.59 * span, -9);
      ctx.lineTo(.61 * span, -.21 * span);
      ctx.lineTo(.79 * span, -.29 * span);
    }
  }
  ctx.lineJoin = 'bevel';
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#722c26ad';
  ctx.stroke();
  ctx.strokeStyle = '#ffcb64ab';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function ripples(ctx, r, time, poison, quiet, bend) {
  const count = quiet ? 3 : 7;
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + bend;
    const d = r * (.25 + i * .55 / count);
    const t = (time * .94 + i * .63) % 1;
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    if (poison) {
      disk(ctx, x, y - t * 9, 3 + t * 5, '#204859bb', '#cfff99b2', 2);
      disk(ctx, x - 1.7, y - t * 10 - 1, 1.9, '#eaffc2');
    } else {
      ctx.beginPath();
      ctx.moveTo(x - 25 + t * 28, y);
      ctx.quadraticCurveTo(x + t * 27, y - 10, x + 23 + t * 28, y);
      ctx.quadraticCurveTo(x + t * 25, y - 3, x - 25 + t * 28, y);
      ctx.fillStyle = '#bcffffbc';
      ctx.fill();
    }
  }
}

// Scatter foam, outcrops and shoots along uncovered parts of the shore.
// The marks never bridge an internal seam. Only a nearby crossing needs
// a precise stroke. Keep its radius identical to the terrain predicate.
function shore(ctx, z, a, b, hostile, light, view) {
  const r = z.radius;
  const count = Math.ceil((b - a) * r / (view.crowded ? 109 : 75));
  for (let i = 0; i < count; i++) {
    const v = Math.sin(i * 52 + z.x * .01);
    const angle = a + (b - a) * (i + .5 + v * .23) / count;
    const d = r * (.73 + .18 * v);
    ctx.save();
    ctx.translate(d * Math.cos(angle), d * Math.sin(angle));
    if (z.kind === 'marsh') {
      ctx.scale(.85 + .39 * v, .85 + .39 * v);
      ctx.rotate(.3 * v);
      polygon(ctx, [-11, 3, -3, -8, 1, 0, 10, -15, 8, -1, -2, 6],
        hostile ? enemyColor(view, '#ff8768') : '#9ad566', '#2f4b39', 2);
    } else if (z.kind === 'bank') {
      if (i % 3 === 0) {
        pebble(ctx, 0, 0, .44 + v * .18);
        pebble(ctx, 18, -10, .26);
      }
    } else if (z.kind === 'dry') {
      polygon(ctx, [-8, -2, -4, -6, 9, -4, 5, 4, -10, 2], '#db965c', '#81492a8b');
    } else {
      ctx.rotate(.68 * angle + .53 * v);
      const width = 12 + v * 8;
      ctx.beginPath();
      ctx.moveTo(-2, -width);
      ctx.quadraticCurveTo(9, -2, 1, width);
      ctx.quadraticCurveTo(4, -3, -2, -width);
      ctx.fillStyle = light;
      ctx.fill();
    }
    ctx.restore();
  }
  if (hostile && view.highContrast) return dangerEdge(ctx, view, 0, 0, r, a, b);
  if (view.local && !view.local.dead) {
    const dx = view.local.x - z.x, dy = view.local.y - z.y;
    if (Math.abs(Math.hypot(dx, dy) - r) < 54) {
      const at = Math.atan2(dy, dx);
      const span = Math.min(.48, 52 / r);
      for (let theta = at - TAU; theta <= at + TAU; theta += TAU) {
        const from = Math.max(a, theta - span), to = Math.min(b, theta + span);
        if (to > from) rim(ctx, r, from, to, hostile ? enemyColor(view) : light, hostile ? 4.5 : 2.8);
      }
    }
  }
}

function paintTile(ctx, group, index, view) {
  const z = group[index];
  const { kind, radius: r } = z;
  const [base, edge, light] = colors[kind];
  const hostile = kind === 'marsh' && z.team !== view.team;
  ctx.save();
  ctx.translate(z.x, z.y);
  ctx.globalAlpha = .6 + .4 * Math.min(1, z.life * 2);
  const grad = ctx.createRadialGradient(0, 0, r * .18, 0, 0, r);
  grad.addColorStop(0, base);
  grad.addColorStop(.62, edge);
  grad.addColorStop(1, light + '00');
  // Keep a faint wash up to the exact boundary. Patches of deep colour
  // follow a broken shore inside it, so adjacent pools read as one inlet.
  const bend = Math.sin(z.x * .029 + z.y * .017);
  ctx.save();
  ctx.globalAlpha *= .47;
  disk(ctx, 0, 0, r, grad);
  ctx.restore();
  ctx.save();
  ctx.clip();
  ctx.save();
  ctx.rotate(bend * .62);
  halo(ctx, -r * .17, r * .13, r * .87, r * .7, base.slice(0, 7), .72);
  halo(ctx, r * .25, -r * .28, r * .66, r * .53, edge.slice(0, 7), .81);
  if (!view.crowded) halo(ctx, r * .38, r * .23, r * .56, r * .25, edge.slice(0, 7), .59);
  ctx.restore();
  ctx.save();
  if (kind === 'dry' || kind === 'bank') clay(ctx, r, kind === 'dry', view.crowded, bend);
  else ripples(ctx, r, view.reduced ? 0 : view.time, kind === 'marsh', view.crowded, bend);
  ctx.restore();
  if (kind === 'bank') riverOffering(ctx, z);
  ctx.restore();
  for (const [a, b] of exposedArcs(group, index)) shore(ctx, z, a, b, hostile, light, view);
  ctx.restore();
}

// A low band of warm vapour lies behind bodies, incoming strokes and
// health bars. Its edge breaks up as it dissipates, without a targeting ring.
function drawAir(ctx, z, view) {
  if (z.kind === 'dust') {
    const t = view.reduced ? .55 : 1 - z.life / z.maxLife;
    const reach = 10 + t * z.radius;
    const rise = -68 * t * (1 - t);
    halo(ctx, z.x, z.y, reach, reach * .73, '#e6b673', .73 * (1 - t));
    for (let i = 0; i < 6; i++) {
      const x = z.x + Math.cos(i * 2.4) * reach;
      const y = z.y + Math.sin(i * 2.4) * reach * .62 + rise;
      disk(ctx, x, y, (1 - t) * (6 + i % 3), i % 2 ? '#ffdc8c' : '#a28368', INK, 1);
    }
    return;
  }
  if (z.kind === 'light' || z.kind === 'flare') {
    const warm = z.kind === 'flare';
    const opacity = .49 * Math.min(1, z.life * 2.6);
    halo(ctx, z.x, z.y, z.radius, z.radius, warm ? '#ffc27e' : '#bafaff', opacity);
    halo(ctx, z.x, z.y, 50, 36, '#fff5cb', opacity * .65);
    return;
  }
  if (z.kind === 'cinder') {
    const sign = Math.sign(valleyWind(view.world.weather, z.x, z.y, true));
    const dx = sign * (view.reduced ? 2.2 : 5);
    for (let i = 4; i >= 0; i--) {
      const x = z.x - dx * i, y = z.y + dx * i - 7;
      halo(ctx, x, y, 21 - i, 18 - i, '#ff803d', .76 - i * .14);
      disk(ctx, x, y, 4 - i * .83, i ? '#ff9433' : '#fff4a2');
    }
    return;
  }
  const age = z.maxLife - z.life;
  const opacity = Math.min(1, .5 + age * 3, .25 + z.life * 1.3);
  const phase = view.reduced ? 0 : age;
  const r = z.radius;
  halo(ctx, z.x, z.y, r * 1.21, r, '#acdcdc', .45 * opacity);
  // Leave both ends of the bank where they are. Thin the interior
  // so it cannot merge with the white silhouette of a hit.
  const stride = view.crowded && !view.cinema ? 2 : 1;
  for (let i = 0; i < 7; i += stride) {
    const t = (i * .37 + phase * .53) % 1;
    const x = z.x + (i - 3) * r * .26 + Math.sin(i * 4 + phase * 2) * 9;
    const y = z.y + Math.cos(i * 2) * r * .39 - t * 45;
    halo(ctx, x, y, r * (.48 + t * .24), 28 + 25 * t, '#f5fff9', opacity * (.18 + .43 * Math.sin(t * Math.PI)));
  }
}

export function drawChangedGround(ctx, zones, view) {
  // A dry cast covers a wet cast no matter which arrived first.
  const stones = [];
  for (const kind of surfaces) {
    const group = [];
    for (const z of zones) {
      if (z.kind !== kind || z.delay > 0 || !view.inView(z.x, z.y, z.radius)) continue;
      if (z.artId === 'causeway') stones.push(z);
      else if (RIVERBED[z.artId]) paintRiverbed(ctx, z, view, branch);
      else group.push(z);
    }
    if (kind === 'bank' && stones.length) paintCrossing(ctx, stones, view, branch);
    for (let i = 0; i < group.length; i++) paintTile(ctx, group, i, view);
  }
  for (const z of zones) {
    if (AIR[z.kind] && view.inView(z.x, z.y, z.radius * 1.4)) drawAir(ctx, z, view);
  }
}

function pin(ctx, z, view, faint) {
  const hostile = z.team !== view.team;
  const owner = view.visible.find(m => m.team === z.team && m.ownSkill === 'quill');
  const returning = z.kind === 'recall' || owner && view.world.zones.some(p => p.kind === 'recall' && p.team === owner.team);
  const color = hostile ? enemyColor(view) : returning ? SELF : '#fcc7e7';
  if (returning && owner && !faint) {
    const l = artLine(view.world, z, owner, HERO_KITS.quill[2].radius);
    ctx.save();
    ctx.setLineDash([14, 14]);
    ctx.strokeStyle = color;
    ctx.lineWidth = hostile ? 3 : 2.3;
    ctx.beginPath();
    ctx.moveTo(l.x, l.y);
    ctx.lineTo(l.x2, l.y2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  stand(ctx, z.x, z.y);
  if (faint) { ctx.scale(.68, .68); ctx.globalAlpha *= .7; }
  halo(ctx, 0, 0, 25, 11, color, .86);
  if (returning) disk(ctx, 0, 0, 10, '#30203498', color, 2.5);
  ctx.rotate(-.43);
  polygon(ctx, [0, 0, -5, -26, 0, -38, 5, -26], '#4a2940', '#351932', 2);
  polygon(ctx, [0, -1, -3, -28, 0, -37, 3, -29], '#fff7de');
  polygon(ctx, [-4, -26, 0, -37, 5, -26, 0, -21], color, '#fff1df', 1);
  ctx.restore();
}

function fieldLight(ctx, z, color, tint, view) {
  const r = z.radius;
  const light = ctx.createRadialGradient(0, 0, r * .37, 0, 0, r);
  light.addColorStop(0, tint + (z.kind === 'dance' ? '28' : '08'));
  light.addColorStop(.51, tint + (z.kind === 'dance' ? '14' : '22'));
  light.addColorStop(1, tint + '00');
  ctx.fillStyle = light;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  if (!view.local || view.local.dead) return;
  const dx = view.local.x - z.x, dy = view.local.y - z.y;
  if (Math.abs(Math.hypot(dx, dy) - r) > 75) return;
  const angle = Math.atan2(dy, dx);
  rim(ctx, r, angle - .34, angle + .34, INK + '9e', 6);
  rim(ctx, r, angle - .34, angle + .34, color, 3.5);
}

// A banded tail has a solid heel at the real crossing. The striped
// tips can sway or fold down without moving the edge a player can cross.
export function tigerTail(ctx, color, quiet) {
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.bezierCurveTo(-19, -28, 14, -33, 5, -52);
  ctx.bezierCurveTo(1, -60, -10, -49, -9, -61);
  ctx.bezierCurveTo(14, -75, 27, -46, 12, -29);
  ctx.quadraticCurveTo(-1, -14, 6, 0);
  ctx.fillStyle = '#f2a03b';
  ctx.fill();
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = '#472b25';
  ctx.stroke();
  polygon(ctx, [6, -50, 17, -54, 17, -47, 6, -44], '#542923');
  polygon(ctx, [-2, -30, 11, -26, 7, -21, -5, -24], '#542923');
  if (!quiet) polygon(ctx, [-9, -60, 1, -64, 8, -62, 2, -56, -5, -55], '#fff1b8');
  polygon(ctx, [-13, -1, -3, -6, 12, -2, 4, 4], color, INK, 1.8);
}

function threshold(ctx, z, color, view) {
  const gate = z.kind === 'gate';
  const n = gate ? 9 : 4;
  const r = z.radius;
  const raised = Math.min(1, (z.maxLife - z.life) * 5, z.life * 3);
  const quiet = view.crowded || view.reduced;
  fieldLight(ctx, z, color, gate ? '#f6973a' : '#4fd2ee', view);
  for (let i = 0; i < n; i++) {
    const a = i * TAU / n;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    ctx.save();
    stand(ctx, x, y);
    if (gate) {
      const sway = quiet ? 0 : .15 * Math.sin(z.life * 3 + i * 1.66);
      ctx.rotate(.49 * Math.cos(a) + sway);
      ctx.scale(Math.cos(a) < 0 ? -1 : 1, .18 + raised * (quiet ? .32 : .62));
      tigerTail(ctx, color, quiet);
    } else gem(ctx, 0, -14 * raised, 8, 6 + 14 * raised, color, INK);
    ctx.restore();
  }
}

function orbit(ctx, z, color, hostile, view, faint) {
  const r = z.radius;
  const dance = z.kind === 'dance';
  const elapsed = z.maxLife - z.life;
  const step = HERO_KITS.dance[2].step;
  const t = dance ? elapsed % step / step : elapsed;
  fieldLight(ctx, z, color, dance ? '#fc7331' : '#bb80f2', view);
  if (faint) return;
  if (dance) {
    // The four wings fold in at each footfall. Three small feathers
    // disappear one by one, including on a late-joining spectator.
    const ink = hostile ? enemyColor(view, '#ff9774') : '#ffd459';
    const lead = r - 23 - (r - 62) * t;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(TAU / 4);
      if (hostile) polygon(ctx, [r - 12, -13, r, 0, r - 8, 6, r - 6, 0], color, INK, 1.5);
      ctx.save();
      ctx.globalAlpha *= .5 + .5 * Math.sin(Math.PI * t);
      ctx.translate(lead, 0);
      ctx.rotate(-.23);
      polygon(ctx, [-24, 0, -6, -10, 19, -10, 6, -4, 23, 0, -6, 6], ink, '#704024', 2);
      polygon(ctx, [-22, 0, 6, -5, -8, 0], '#fffee6');
      ctx.restore();
    }
    for (let i = 0; i < 3 - Math.floor(elapsed / step); i++) {
      const x = 17 * (i - 1);
      polygon(ctx, [x - 5, 65, x - 1, 56, x + 7, 52, x + 4, 64, x - 6, 72],
        '#ffdc73', INK, 1.9);
    }
  } else {
    // The intercept tracks the bearer. Open jaws catch the projectiles.
    const offset = view.reduced ? 0 : view.time * 1.45;
    ctx.rotate(offset);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(TAU / 4);
      polygon(ctx, [r - 13, -40, r, -22, r, 9, r - 19, 36, r - 7, -9],
        '#fcedfb', hostile ? color : '#7949ac', 3);
    }
  }
}

// Warnings use only observed ground points and lifetimes. The guest
// can draw the correct stage without looking up an unseen attacker.
function fallingStone(ctx, z, t, compact) {
  const n = compact ? 2 : 4;
  for (let i = 0; i < n; i++) {
    const a = z.x * .04 + i * 2.4;
    const d = z.radius * (.39 + .38 * (i % 2));
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    halo(ctx, x, y, 17, 9, '#34251d', .68);
    const h = (1 - t * t) * (59 + 7 * i);
    ctx.save();
    ctx.translate(x - h * .19, y - h);
    ctx.rotate(.3 + .4 * t);
    ctx.scale(1.25, 1.25);
    polygon(ctx, [-12, 1, -4, -7, 6, -6, 12, 3, 4, 10, -8, 7], '#a27442', '#492f22', 2);
    polygon(ctx, [-12, 1, -4, -8, 6, -7, 12, 2, -2, 5], '#ffdf9f');
    ctx.restore();
  }
}

function dryCracks(ctx, r, t, compact) {
  const length = r * (.29 + .68 * t);
  for (let k = 0; k < (compact ? 3 : 5); k++) {
    ctx.rotate(2.48);
    const s = k % 2 ? 1 : -1;
    const tip = length * (k === 2 ? .65 : 1);
    const elbow = tip * .55;
    polygon(ctx, [11, 0, elbow, -s * 12, elbow - 3, s * 5, tip, -s * 12,
      elbow - 14, s * 14, elbow - 7, -s * 4, 12, 8], '#ffcf78', '#983d22', 2);
    polygon(ctx, [elbow, -s * 5, elbow + 16, -s * 32, elbow + 26, -s * 36, elbow + 5, 0], '#ffab50');
  }
}

function surge(ctx, z, heading, t) {
  const r = z.radius;
  const inward = z.artId === 'flood_e';
  if (!inward && heading == null) {
    // A single observed crest does not disclose the caster's bearing.
    for (const sign of [-1, 1]) {
      const w = sign * r * (.12 + .43 * t);
      polygon(ctx, [w - 22, 18, w - 7, -10, w + 13, -27, w + 9, -11, w + 23, -16,
        w + 15, 1, w + 18, 11, w + 3, 5], '#92eff7', '#298893', 2);
    }
    return;
  }
  if (!inward) ctx.rotate(heading);
  const lead = (inward ? .74 - .65 * t : .72 * t - .08) * r;
  for (const side of [-1, 1]) {
    ctx.save();
    if (inward) ctx.scale(side, 1);
    else ctx.scale(1, side);
    ctx.translate(lead, 0);
    const h = r * .65;
    ctx.beginPath();
    if (inward) {
      ctx.moveTo(26, -h);
      ctx.quadraticCurveTo(-54, h * .04, 18, h);
      ctx.quadraticCurveTo(-6, h * .3, 9, 4);
      ctx.quadraticCurveTo(-11, -12, 26, -h);
    } else {
      ctx.moveTo(-28, h);
      ctx.quadraticCurveTo(14, h * .8, 8, 0);
      ctx.lineTo(-15, 10);
      ctx.quadraticCurveTo(4, h * .41, -28, h);
    }
    ctx.fillStyle = '#70e7ed';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#d9ffff';
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const x = inward ? -26 - 5 * i : 11 + 7 * i;
      const y = h * (.27 + i * .19) * (inward && side < 0 ? -1 : 1);
      disk(ctx, x, y, 4.6 - i, '#cafafa');
    }
    ctx.restore();
  }
}

function windingTail(ctx, r, t) {
  ctx.rotate(-1.2 + t * 1.8);
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.scale(s, s);
    const d = r * (.84 - t * .66);
    ctx.beginPath();
    ctx.moveTo(11, -d * .6);
    ctx.quadraticCurveTo(d * .86, -d * 1.04, d, 9);
    ctx.quadraticCurveTo(d * .73, -d * .74, 21, -d * .51);
    ctx.fillStyle = '#8c63b9';
    ctx.fill();
    ctx.strokeStyle = '#f9d5ff';
    ctx.lineWidth = 3.1;
    ctx.stroke();
    polygon(ctx, [d - 8, -10, d + 8, 5, d - 4, 29, d - 4, 11, d - 13, 15],
      '#ffebfe', '#633780', 2);
    ctx.restore();
  }
}

function warning(ctx, z, color, hostile, compact, group, heading, view) {
  const r = z.radius;
  const sk = FIELD_ARTS[z.artId];
  const recurring = z.artId === 'drought' && z.delay <= 0;
  const elapsed = z.maxLife - z.life;
  if (recurring && elapsed >= sk.step * 2) return;
  if (!recurring && z.delay <= 0) return;
  const t = recurring ? elapsed % sk.step / sk.step : Math.max(0, 1 - z.delay / sk.windup);
  const arcs = group?.length > 1 ? exposedArcs(group, group.indexOf(z)) : [[0, TAU]];
  if (hostile) {
    warnGround(ctx, 0, 0, r, true, t, color, view);
    for (const [a, b] of arcs) dangerEdge(ctx, view, 0, 0, r, a, b, t > .83 ? '#ffac70' : color);
  }
  switch (z.kind) {
    case 'dry': dryCracks(ctx, r, t, compact); break;
    case 'bank': fallingStone(ctx, z, t, compact); break;
    case 'snare': windingTail(ctx, r, t); break;
    case 'flood': surge(ctx, z, heading, t); break;
    case 'marsh':
      for (let i = 0; i < (compact ? 3 : 5); i++) {
        const a = i * 2.4;
        const d = r * (.22 + t * .59) * (i % 2 ? .67 : 1);
        const x = Math.cos(a) * d, y = Math.sin(a) * d;
        polygon(ctx, [x - 10, y, x - 14, y - 24, x, y - 9, x + 14, y - 17, x + 5, y + 8],
          '#baf98a', '#275239', 2.5);
      }
      break;
  }
}

export function drawFieldWarnings(ctx, zones, view) {
  const allies = [], enemies = [], pending = new Map();
  // Earlier segments outlive the advancing crest. Include them even
  // after impact, so the last segment keeps the direction of travel.
  const fronts = new Map();
  for (const z of zones) {
    if (z.artId === 'notch' || z.artId === 'stubble' || AIR[z.kind]) continue;
    if (z.artId === 'flood') {
      const flow = fronts.get(z.team);
      if (flow) flow.heading = Math.atan2(z.y - flow.start.y, z.x - flow.start.x);
      else fronts.set(z.team, { start: z });
    }
    if (!view.inView(z.x, z.y, z.radius + 68)) continue;
    if (z.delay <= 0 && surfaces.includes(z.kind) && z.artId !== 'drought') continue;
    (z.team === view.team ? allies : enemies).push(z);
    if (z.delay > 0) {
      const key = z.artId + z.team;
      if (!pending.has(key)) pending.set(key, []);
      pending.get(key).push(z);
    }
  }
  // Opposing warnings sit above friendly decoration on either camera.
  const kit = HERO_KITS[view.local?.ownSkill];
  for (const z of allies.concat(enemies)) {
    const hostile = z.team !== view.team;
    const own = !hostile && kit?.[FIELD_ARTS[z.artId]?.slot]?.id === z.artId;
    const faint = view.crowded && !hostile && !own;
    if (z.kind === 'pin' || z.kind === 'recall') {
      pin(ctx, z, view, faint);
      continue;
    }
    const group = z.delay > 0 ? pending.get(z.artId + z.team) : null;
    const color = hostile ? enemyColor(view) : own ? SELF : ALLY;
    ctx.save();
    ctx.translate(z.x, z.y);
    ctx.globalAlpha = faint ? .52 : 1;
    switch (z.kind) {
      case 'jaw': fangs(ctx, z, hostile, view, group); break;
      case 'gate': case 'ward': threshold(ctx, z, color, view); break;
      case 'dance': case 'intercept': orbit(ctx, z, color, hostile, view, faint); break;
      default: warning(ctx, z, color, hostile, view.crowded || group?.length > 1, group, fronts.get(z.team)?.heading, view);
    }
    ctx.restore();
  }
}
