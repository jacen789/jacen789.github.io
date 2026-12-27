// Persistent ground changes paint first, then strike warnings, then bodies.
// Overlapping stepping stones and waves share one edge, including on a guest.
import { RIVERBED } from '../core/riverbed.js';
import { paintCrossing, paintRiverbed } from './riverbed.js';
import { FIELD_ARTS } from '../core/beast-arts.js';
import { HERO_KITS } from '../core/skill-data.js';
import { artLine } from '../core/art-targets.js';
import { ALLY, ENEMY, INK, SELF, TAU, disk, exposedArcs, gem, halo, polygon, stand } from './space.js';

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

function clay(ctx, r, cracked, quiet) {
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
  for (let k = 0; k < 5; k++) {
    ctx.rotate(TAU / 5);
    ctx.moveTo(.12 * r, 0);
    ctx.lineTo(.38 * r, 13);
    ctx.lineTo(.59 * r, -9);
    ctx.lineTo(.73 * r, 7);
    ctx.lineTo(r, -12);
    if (!quiet) {
      ctx.moveTo(.59 * r, -9);
      ctx.lineTo(.61 * r, -.21 * r);
      ctx.lineTo(.79 * r, -.29 * r);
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

function ripples(ctx, r, time, poison, quiet) {
  const count = quiet ? 3 : 7;
  for (let i = 0; i < count; i++) {
    const a = i * 2.4;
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
    const d = z.kind === 'flood' ? r - 7 - 5 * v : r * (.8 + .13 * v);
    ctx.save();
    ctx.translate(d * Math.cos(angle), d * Math.sin(angle));
    if (z.kind === 'marsh') {
      ctx.scale(.85 + .39 * v, .85 + .39 * v);
      ctx.rotate(.3 * v);
      polygon(ctx, [-11, 3, -3, -8, 1, 0, 10, -15, 8, -1, -2, 6],
        hostile ? '#ff8768' : '#9ad566', '#2f4b39', 2);
    } else if (z.kind === 'bank') {
      if (i % 3 === 0) {
        pebble(ctx, 0, 0, .44 + v * .18);
        pebble(ctx, 18, -10, .26);
      }
    } else if (z.kind === 'dry') {
      polygon(ctx, [-8, -2, -4, -6, 9, -4, 5, 4, -10, 2], '#db965c', '#81492a8b');
    } else {
      ctx.rotate(angle);
      const width = 15 + v * 9;
      ctx.beginPath();
      ctx.moveTo(-2, -width);
      ctx.quadraticCurveTo(9, -2, 1, width);
      ctx.quadraticCurveTo(4, -3, -2, -width);
      ctx.fillStyle = light;
      ctx.fill();
    }
    ctx.restore();
  }
  if (view.local && !view.local.dead) {
    const dx = view.local.x - z.x, dy = view.local.y - z.y;
    if (Math.abs(Math.hypot(dx, dy) - r) < 54) {
      const at = Math.atan2(dy, dx);
      const span = Math.min(.48, 52 / r);
      for (let theta = at - TAU; theta <= at + TAU; theta += TAU) {
        const from = Math.max(a, theta - span), to = Math.min(b, theta + span);
        if (to > from) rim(ctx, r, from, to, hostile ? ENEMY : light, hostile ? 4.5 : 2.8);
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
  disk(ctx, 0, 0, r, grad);
  ctx.save();
  ctx.clip();
  if (kind === 'dry' || kind === 'bank') clay(ctx, r, kind === 'dry', view.crowded);
  else ripples(ctx, r, view.reduced ? 0 : view.time, kind === 'marsh', view.crowded);
  if (kind === 'bank') riverOffering(ctx, z);
  ctx.restore();
  for (const [a, b] of exposedArcs(group, index)) shore(ctx, z, a, b, hostile, light, view);
  ctx.restore();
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
}

function pin(ctx, z, view, faint) {
  const hostile = z.team !== view.team;
  const owner = view.visible.find(m => m.team === z.team && m.ownSkill === 'quill');
  const returning = z.kind === 'recall' || owner && view.world.zones.some(p => p.kind === 'recall' && p.team === owner.team);
  const color = hostile ? ENEMY : returning ? SELF : '#fcc7e7';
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

// The paired fangs converge on the closing mark. Only the leading row
// carries a bright rim, even when the nine heads are all poised to bite.
function fangs(ctx, z, hostile, quiet, jaws) {
  const r = z.radius;
  const t = Math.max(0, Math.min(1, 1 - z.delay / HERO_KITS.venom[2].windup));
  const open = z.delay > 0;
  ctx.globalAlpha *= open ? .61 + t * .39 : Math.min(1, z.life * 6);
  if (open) {
    disk(ctx, 0, 0, r, hostile ? '#b436322a' : '#15584221');
    for (const [a, b] of exposedArcs(jaws, jaws.indexOf(z), r)) {
      rim(ctx, r, a, b, INK + '9f', 6);
      rim(ctx, r, a, b, hostile ? ENEMY : '#bdff9d', t > .35 ? 4 : 2.8);
    }
  }
  const width = r * (open ? .63 - .33 * t : .12);
  for (const sign of [-1, 1]) {
    ctx.save();
    ctx.scale(1, sign);
    ctx.translate(0, -width);
    ctx.beginPath();
    ctx.moveTo(-.52 * r, 8);
    ctx.quadraticCurveTo(0, -.54 * r, .52 * r, 8);
    ctx.quadraticCurveTo(0, -.21 * r, -.52 * r, 8);
    ctx.fillStyle = open ? '#263f3e' : '#9cdc52';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = hostile && open ? ENEMY : '#c7ff9f';
    ctx.stroke();
    if (!quiet || t > .25) for (const dir of [-1, 1]) {
      const x = dir * .28 * r;
      polygon(ctx, [x - 6, -7, x + 6, -7, x - dir * 4, 17], '#fff5c3', '#455738', 1.6);
    }
    ctx.restore();
  }
}

function fieldLight(ctx, z, color, tint, view) {
  const r = z.radius;
  const light = ctx.createRadialGradient(0, 0, r * .37, 0, 0, r);
  light.addColorStop(0, tint + '08');
  light.addColorStop(.51, tint + '22');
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

function threshold(ctx, z, color, view) {
  const gate = z.kind === 'gate';
  const n = gate ? 9 : 4;
  const r = z.radius;
  const raised = Math.min(1, (z.maxLife - z.life) * 5, z.life * 3);
  fieldLight(ctx, z, color, gate ? '#f6973a' : '#4fd2ee', view);
  for (let i = 0; i < n; i++) {
    const a = i * TAU / n;
    rim(ctx, r, a - .13, a + .13, color, 4);
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    ctx.save();
    stand(ctx, x, y);
    const h = (view.crowded ? 17 : 30) * raised;
    if (gate && view.crowded) {
      // Retain the nine uprights without painting eighteen overlapping posts.
      polygon(ctx, [-10, -h + 3, 0, -h - 6, 10, -h + 3, 5, -h + 3, 5, 0, -5, 0, -5, -h + 3],
        '#ffdc94', '#57321c', 2);
    } else if (gate) {
      ctx.lineJoin = 'round';
      ctx.fillStyle = '#562924c4';
      ctx.fillRect(-14, -h, 6, h + 2);
      ctx.fillRect(8, -h, 6, h + 2);
      ctx.fillStyle = '#ffd980';
      ctx.fillRect(-12, -h, 3, h + 1);
      ctx.fillRect(9, -h, 3, h + 1);
      polygon(ctx, [-19, -h + 4, -11, -h - 3, 10, -h - 3, 18, -h + 4, 12, -h + 8, -12, -h + 8],
        '#713d21', '#f4c875', 2);
      polygon(ctx, [-23, -h - 6, -15, -h - 4, 0, -h - 14, 15, -h - 4, 23, -h - 6, 15, -h + 2, -15, -h + 2],
        '#413438', '#ffe8a0', 2.5);
      gem(ctx, 0, -h + 6, 4, 6, color, '#fff7b0');
    } else gem(ctx, 0, -h / 2, 7, h / 2 + 5, color, INK);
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
    // The four wings fold in at each footfall. The three small toes
    // disappear one by one, including on a late-joining spectator.
    const ink = hostile ? '#ff9774' : '#ffd459';
    const lead = r * (1 - t);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(TAU / 4);
      rim(ctx, r, -.12, .12, color, 3);
      ctx.save();
      ctx.translate(lead, 0);
      ctx.rotate(-.23);
      polygon(ctx, [-24, 0, -6, -10, 19, -10, 6, -4, 23, 0, -6, 6], ink, '#704024', 2);
      polygon(ctx, [-22, 0, 6, -5, -8, 0], '#fffee6');
      ctx.restore();
    }
    for (let i = 0; i < 3 - Math.floor(elapsed / step); i++) {
      gem(ctx, 18 * (i - 1), r - 18, 6, 10, '#ffd269', INK);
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

function warning(ctx, z, color, hostile, compact, group) {
  const r = z.radius;
  const sk = FIELD_ARTS[z.artId];
  const recurring = z.artId === 'drought' && z.delay <= 0;
  const elapsed = z.maxLife - z.life;
  if (recurring && elapsed >= sk.step * 2) return;
  if (!recurring && z.delay <= 0) return;
  const t = recurring ? elapsed % sk.step / sk.step : Math.max(0, 1 - z.delay / sk.windup);
  const snare = z.kind === 'snare';
  // Adjacent crests share a boundary. The leading edge lights up first.
  // Never draw a false safe seam where two impacts cover the same ground.
  const arcs = group?.length > 1 ? exposedArcs(group, group.indexOf(z)) : [[0, TAU]];
  disk(ctx, 0, 0, r, hostile ? '#e847301e' : '#35e1ff12');
  for (const [a, b] of arcs) {
    if (hostile || !compact) rim(ctx, r, a, b, INK + '96', 7);
    rim(ctx, r, a, b, color, hostile ? 4.5 : 2.8);
    if (!snare && compact) {
      if (t > .12) rim(ctx, r - 6, a, a + (b - a) * t, hostile ? '#ffe4b2' : '#a1fff5', 3);
      if (hostile) {
        ctx.save();
        ctx.rotate((a + b) / 2);
        polygon(ctx, [r, -10, r, 10, r - 17, 0], '#ffe0a2');
        ctx.restore();
      }
    }
  }
  if (compact && !snare) return;
  const inner = r * (snare ? 1 - t * .86 : t);
  for (let i = 0; i < (snare ? 3 : 6); i++) {
    ctx.rotate(TAU / (snare ? 3 : 6));
    if (snare) {
      polygon(ctx, [inner - 21, 6, inner + 7, -19, inner + 15, -3, inner + 7, 16, inner, 0],
        '#f5cbff', '#663886', 3);
    } else if (inner > 12) {
      polygon(ctx, [inner - 11, -6, inner, 0, inner - 11, 6], '#fff3d4db');
    }
  }
}

export function drawFieldWarnings(ctx, zones, view) {
  const allies = [], enemies = [], pending = new Map();
  for (const z of zones) {
    if (z.artId === 'notch' || z.artId === 'stubble') continue;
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
    const color = hostile ? ENEMY : own ? SELF : ALLY;
    ctx.save();
    ctx.translate(z.x, z.y);
    ctx.globalAlpha = faint ? .52 : 1;
    switch (z.kind) {
      case 'jaw': fangs(ctx, z, hostile, view.crowded, group); break;
      case 'gate': case 'ward': threshold(ctx, z, color, view); break;
      case 'dance': case 'intercept': orbit(ctx, z, color, hostile, view, faint); break;
      default: warning(ctx, z, color, hostile, view.crowded || group?.length > 1, group);
    }
    ctx.restore();
  }
}
