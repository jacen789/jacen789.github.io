/**
 * 暮色山谷。Only the display camera lives here. Physics, collisions,
 * scoring and shared ghost coordinates use the original unprojected spline.
 */
import { clamp } from '../../../shared/app-kit.js';
import { sunlight } from './engine.js';

const TAU = Math.PI * 2;
const poly = (ctx, color, ...pts) => {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let j = 2; j < pts.length; j += 2) ctx.lineTo(pts[j], pts[j + 1]);
  ctx.closePath();
  ctx.fill();
};
const disk = (ctx, color, x, y, r) => {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
};

const colors = {
  'neon-oval': ['#b13b25','#ff9b43','#ffda80','#f8873a','#925036','#70312c','#42242a','#231922'],
  'harbor-hairpins': ['#504374','#f78458','#ffde88','#d68058','#78516a','#4c3d50','#283042','#122831'],
  'skyway-chicane': ['#943344','#fd7843','#ffcc7d','#cc6740','#915056','#613938','#343133','#13292c'],
  daily: ['#753254','#f47038','#ffe194','#f0893e','#965062','#6b3850','#3d2036','#161a2c'],
};

export function chaseProjection(w, h, zoom, x, y, angle, sx = 0, sy = 0) {
  const horizon = Math.max(h * .268, Math.min(116, h * .34));
  const base = h * (h < 420 ? .685 : .724);
  const depth = (base - horizon) / (.63 * zoom);
  const rot = -angle - Math.PI / 2;
  const cosine = Math.cos(rot);
  const sine = Math.sin(rot);
  const project = (wx, wy, z = 0) => {
    const dx = wx - x;
    const dy = wy - y;
    const rx = dx * cosine - dy * sine;
    const ry = dx * sine + dy * cosine;
    // Finite near plane, including units following the car on a switchback.
    const k = depth / Math.max(depth * .22, depth - ry);
    return {
      x: w * .5 + sx + rx * zoom * k,
      y: horizon + sy + (base - horizon - z * zoom * .82) * k,
      ry, k,
    };
  };
  return { project, horizon, base, depth };
}

function cloud(ctx, x, y, width) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(width / 160, width / 160);
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.bezierCurveTo(42, 9, 61, 8, 64, 4);
  ctx.bezierCurveTo(70, -2, 84, 0, 80, 5);
  ctx.bezierCurveTo(77, 8, 69, 4, 76, 3);
  ctx.moveTo(75, 8);
  ctx.bezierCurveTo(95, 9, 88, 0, 103, 2);
  ctx.bezierCurveTo(118, 3, 103, 8, 160, 7);
  ctx.strokeStyle = '#ffdf83';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}

// Multi-layer ridges, a trail of sunlit water and a descending sun. The angular
// offset is continuous across ±π, so a full lap always returns to the same view.
export function paintValley(ctx, session, w, h, horizon, angle, still) {
  const { fraction } = sunlight(session.circuit, session.raceTimeSec);
  const palette = colors[session.circuit.id];
  const offset = still ? 0 : Math.sin(angle);
  const unit = Math.min(h * .68, w * .55);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, palette[0]);
  sky.addColorStop(horizon * .74 / h, palette[1]);
  sky.addColorStop(horizon / h, palette[2]);
  sky.addColorStop(horizon * 1.35 / h, palette[4]);
  sky.addColorStop(1, palette[7]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const r = Math.min(h * .098, w * .114);
  const sunX = w * (.617 - offset * .084);
  const sunY = horizon - r * .92 + r * 1.92 * fraction;
  const glow = ctx.createRadialGradient(sunX, sunY, r * .6, sunX, sunY, r * 2.9);
  glow.addColorStop(0, '#fff3a8cf');
  glow.addColorStop(1, '#ff9b2200');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 3 * r, sunY - 3 * r, 6 * r, 6 * r);
  disk(ctx, '#ffea93', sunX, sunY, r);
  disk(ctx, '#fff5bf', sunX, sunY - 1.5, r * .93);
  for (let j = 0; j < 6; j++) {
    const x = ((j * .37 + .09) % 1 - .12 + offset * .025) * w;
    cloud(ctx, x, 42 + ((j * 41 + 13) % 100) / 116 * (horizon - 42), unit * (.28 + j * .047));
  }

  for (let row = 0; row < 5; row++) {
    const peak = horizon + unit * [-.04, .04, .17, .35, .6][row];
    const length = unit * (.145 + row * .032);
    const shift = unit * (.055 * row * offset + .09 * row);
    const height = (i) => {
      // Carve a low ridge around the sun so the last crescent and the timer
      // disappear together even when the camera swings around a hairpin.
      const ridge = horizon - Math.max(0, Math.abs(i * length + shift - sunX) - 1.3 * r) * .45;
      const b = Math.sin(i * 2.7 + row * 1.26);
      const fine = Math.sin(i * 11.77 + row * .67);
      return Math.max(ridge, peak + unit * (.049 * b + .032 * fine + .017 * Math.cos(i * .85))
        - clamp(Math.abs((i * length + shift) / w - .52) - .14, 0, .34) * unit * (.14 + row * .35));
    };
    const path = [];
    const start = Math.floor(-shift / length) - 1;
    for (let i = start; i < Math.ceil((w - shift) / length) + 2; i++) {
      const x = length * i + shift;
      const y = height(i);
      path.push(x, y, x + length * .35, (y * .65 + height(i + 1) * .35) + unit * .014 * Math.sin(i * 5));
    }
    poly(ctx, palette[row + 3], ...path, w + length, h, -length, h);
    ctx.save();
    ctx.globalAlpha = .28;
    for (let i = 0; i + 5 < path.length; i += 4) {
      const x = path[i];
      const y = path[i + 1];
      if (path[i + 5] < y) continue;
      poly(ctx, palette[1], x, y, path[i + 2], path[i + 3], path[i + 4], path[i + 5],
        x + length * .7, path[i + 5], x + length * .9, y + .78 * length, x + length * .38, y + .328 * length);
    }
    ctx.restore();
    if (row === 3) {
      const riverX = w * (.48 - offset * .05);
      ctx.beginPath();
      ctx.moveTo(riverX, peak + .03 * unit);
      ctx.bezierCurveTo(riverX + .4 * w, peak + .08 * unit, riverX - .4 * w, peak + .18 * unit, riverX - .15 * w, peak + .54 * unit);
      ctx.lineTo(riverX - .36 * w, peak + .51 * unit);
      ctx.bezierCurveTo(riverX - .41 * w, peak + .14 * unit, riverX + .35 * w, peak + .09 * unit, riverX, peak + .03 * unit);
      ctx.fillStyle = '#ffb458ae';
      ctx.fill();
    }
  }
  ctx.fillStyle = `rgba(24,16,50,${Math.pow(fraction, 2) * .53})`;
  ctx.fillRect(0, 0, w, h);
}

function pine(c, x, y, size, leaves) {
  c.fillStyle = '#321c22';
  c.fillRect(x - size * .045, y - size, size * .09, size);
  for (let i = 0; i < 3; i++) {
    const top = y - size * (1.21 - .23 * i);
    const radius = size * (.25 + .077 * i);
    poly(c, leaves, x, top, x + radius, top + .45 * size, x + .06 * size, top + .41 * size,
      x - .14 * size, top + .46 * size, x - radius, top + .42 * size);
    poly(c, '#c87037', x, top, x + radius, top + .45 * size, x + radius * .46, top + .36 * size);
  }
}

export function drawOutcrop(c, b, project, zoom, w, h, index, circuit) {
  const q = project(b.x, b.y);
  const scale = zoom * q.k;
  const size = b.h * scale;
  if (q.ry > 0 || size < 10 || q.x < -size || q.x > w + size || q.y > h + size) return;
  const x = q.x;
  const y = q.y + 40 * scale;
  const half = scale * b.w * (.66 + b.tone * .7);
  const low = Math.max(h, y + 500 * scale);
  const back = circuit === 'skyway-chicane' ? '#192929' : '#342029';
  poly(c, back, x - half, low, x - half * .72, y + .08 * size, x, y, x + half * .78, y + .056 * size, x + half, low);
  poly(c, '#7a4032', x + half * .78, y + .056 * size, x + half, low, x + half * .56, y + size * 1.26, x + .24 * half, y + .16 * size, x, y);
  poly(c, '#251c264f', x - half * .65, y + .2 * size, x - half * .2, y + .17 * size,
    x - half * .29, y + 2.4 * size, x - half * .52, low);
  const treeColor = circuit === 'skyway-chicane' ? '#0d262a' : '#351b24';
  pine(c, x - half * .41, y + .1 * size, size * .62, treeColor);
  if (index % 4 !== 0) {
    pine(c, x + half * .13, y + .13 * size, size * .8, treeColor);
    pine(c, x + half * .5, y + .125 * size, size * .47, treeColor);
    return;
  }

  const tower = Math.min(half, size);
  const roof = tower * .9;
  for (let floor = 0; floor < 3; floor++) {
    const base = y + .06 * size - floor * tower * .32;
    const rw = roof * (1 - floor * .16);
    const top = base - tower * .28;
    c.fillStyle = '#561f20';
    c.fillRect(x - rw * .52, top, rw * 1.04, tower * .33);
    c.fillStyle = '#ffc969';
    c.fillRect(x - rw * .35, top + tower * .105, rw * .62, tower * .072);
    poly(c, '#271720', x - rw, top - .11 * tower, x - rw * .55, top - .09 * tower, x, top - .34 * tower, x + rw * .48, top - .1 * tower,
      x + rw, top - .12 * tower, x + rw * .59, top + .045 * tower, x - rw * .58, top + .04 * tower);
    poly(c, '#e89549', x, top - .34 * tower, x + rw * .48, top - .1 * tower, x + rw, top - .12 * tower, x + rw * .54, top - .05 * tower);
  }
}

function strip(ctx, fill, left, right, a, b) {
  const dx = a.r.x - a.l.x;
  const dy = a.r.y - a.l.y;
  const ex = b.r.x - b.l.x;
  const ey = b.r.y - b.l.y;
  poly(ctx, fill,
    a.l.x + dx * left, a.l.y + dy * left, a.l.x + dx * right, a.l.y + dy * right,
    b.l.x + ex * right, b.l.y + ey * right, b.l.x + ex * left, b.l.y + ey * left);
}

function drawBoost(ctx, pad, project) {
  const s = Math.sin(pad.heading);
  const c = Math.cos(pad.heading);
  const point = (x, y) => {
    const v = project(pad.x + x * c - y * s, pad.y + x * s + y * c);
    return [v.x, v.y];
  };
  const d = pad.length / 2;
  const w = pad.width / 2;
  poly(ctx, '#123d4a', ...point(-d,-w), ...point(d,-w), ...point(d,w), ...point(-d,w));
  for (let i = -1; i < 2; i++) {
    const x = d * i * .61;
    poly(ctx, i === 1 ? '#fcf78d' : '#54e3ef',
      ...point(x - 7, -w), ...point(x + 6, -w), ...point(x + 21, 0),
      ...point(x + 6, w), ...point(x - 7, w), ...point(x + 8, 0));
  }
}

function drawGate(ctx, gate, a, w, project, scale, label) {
  const p = (side, z) => project(a.x + a.nx * w * side, a.y + a.ny * w * side, z);
  const cap = gate.id === 'start' ? 85 : 66;
  const at = (side, z) => {
    const pos = p(side, z);
    return [pos.x, pos.y];
  };
  for (const side of [-1,1]) {
    poly(ctx, '#8e3023', ...at(1.035 * side, .1), ...at(side * 1.035, cap),
      ...at(.965 * side, cap), ...at(.965 * side, .1));
    poly(ctx, '#ffd772', ...at(1.03 * side, 5), ...at(1.03 * side, cap),
      ...at(1.01 * side, cap), ...at(1.01 * side, 5));
  }
  const left = p(-1,cap);
  const right = p(1,cap);
  if (Math.abs(left.x - right.x) < 38 * scale) return;
  poly(ctx, '#401619', ...at(-1.12,cap), ...at(1.12,cap), ...at(1.12,cap-8), ...at(-1.12,cap-8));
  poly(ctx, '#2b1e24', ...at(-1.25,cap+19), ...at(-.85,cap+10), ...at(.85,cap+10),
    ...at(1.25,cap+19), ...at(1.1,cap), ...at(-1.1,cap));
  poly(ctx, gate.color, ...at(-1.22,cap+17), ...at(-.8,cap+10), ...at(.8,cap+10),
    ...at(1.22,cap+17), ...at(.84,cap+6), ...at(-.84,cap+6));
  if (scale < .41) return;
  const pos = p(0,cap);
  const size = Math.min(22, Math.max(11,16 * scale));
  ctx.save();
  ctx.fillStyle = '#38141b';
  ctx.fillRect(pos.x - size * 1.6, pos.y - size * .99, size * 3.2, size * 1.55);
  ctx.strokeStyle = '#ffc469';
  ctx.strokeRect(pos.x - size * 1.6, pos.y - size * .99, size * 3.2, size * 1.55);
  ctx.fillStyle = '#ffe89a';
  ctx.font = `bold ${size}px "Songti SC",serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, pos.x, pos.y - size * .18);
  ctx.restore();
}

export function drawPass(ctx, session, camera, zoom, w, h, trails) {
  const { samples, roadHalfWidth: half, boostPads, gates, buildings } = session.geometry;
  const { project, horizon } = camera;
  const visible = (q) => q.y < h + 140 && q.ry > -3000;
  for (let j = 0; j < buildings.length; j++) {
    drawOutcrop(ctx, buildings[j], project, zoom, w, h, j, session.circuit.id);
  }
  const vapor = ctx.createLinearGradient(0, h * .54, 0, h);
  vapor.addColorStop(0, '#2d203000');
  vapor.addColorStop(1, '#1f1624de');
  ctx.fillStyle = vapor;
  ctx.fillRect(0, h * .54, w, h * .46);
  const span = (i) => {
    const s = samples[i];
    const mid = project(s.x, s.y);
    // Include both endpoints of segments crossing the near plane. A single
    // 100 m straight between samples can span the whole bottom of the screen.
    if (mid.ry > camera.depth * .7 + half + 225 || mid.ry < -3000
        || Math.abs(mid.x - w * .5) > w * .5 + (half + 240) * mid.k * zoom) return null;
    const at = (side, z) => project(s.x + s.nx * half * side, s.y + s.ny * half * side, z);
    return { mid, s, l: at(-1,0), r: at(1,0), lt: at(-1,8), rt: at(1,8), i };
  };
  const points = samples.map((_, i) => span(i));
  const ribbon = [];
  for (const a of points) {
    if (!a) continue;
    const b = points[(a.i + 1) % points.length];
    if (b && Math.min(a.l.y, a.r.y, b.l.y, b.r.y) < h + 56) ribbon.push([a,b]);
  }
  ribbon.sort((x,y) => x[0].mid.ry - y[0].mid.ry);
  // Stone deck first, then the asphalt and lane markings. A half-pixel overlap
  // prevents the transparent hairlines produced by antialiased shared edges.
  ctx.lineWidth = 1.35;
  ctx.strokeStyle = '#3c3030';
  ctx.lineJoin = 'round';
  for (const [a,b] of ribbon) {
    for (const key of ['l','r']) {
      const p = a[key];
      const q = b[key];
      poly(ctx, '#291d24', p.x, p.y, q.x, q.y, q.x, q.y + q.k * zoom * 28, p.x, p.y + p.k * zoom * 28);
    }
    strip(ctx, '#393033', 0, 1, a, b);
    ctx.stroke();
  }

  for (const [a,b] of ribbon) {
    strip(ctx, '#29262c', .085, .915, a, b);
    strip(ctx, '#302a2e', .39, .61, a, b);
    strip(ctx, '#65514b', .067, .078, a, b);
    strip(ctx, '#65514b', .922, .933, a, b);
    if (a.i % 2 === 0) strip(ctx, '#dba671a3', .493, .507, a, b);
    if (a.i === 0) {
      const stripe = { l: project(a.s.x + Math.cos(a.s.heading) * 12 - a.s.nx * half, a.s.y + Math.sin(a.s.heading) * 12 - a.s.ny * half),
        r: project(a.s.x + Math.cos(a.s.heading) * 12 + a.s.nx * half, a.s.y + Math.sin(a.s.heading) * 12 + a.s.ny * half) };
      for (let k = 0; k < 18; k++) strip(ctx, k % 2 === 0 ? '#f7d692' : '#211622', k/18, (k+1)/18, a, stripe);
    }
  }
  // Chevron signs face into tight bends, on the outer shoulder.
  for (const [a,b] of ribbon) {
    if (a.i % 5 !== 0 || Math.abs(a.s.smoothCurvature) < .036 || a.mid.ry > -125 || a.mid.ry < -1300) continue;
    const side = -Math.sign(a.s.smoothCurvature);
    const mark = side > 0 ? a.r : a.l;
    const k = mark.k * zoom;
    const x = mark.x;
    const y = mark.y - k * 32;
    ctx.fillStyle = '#311b22';
    ctx.fillRect(x - 18 * k, y - 14 * k, 36 * k, 28 * k);
    for (const dx of [-1,1]) {
      ctx.beginPath();
      ctx.moveTo(x + k * (dx * 8 + side * 4), y - k * 8);
      ctx.lineTo(x + k * (dx * 8 - side * 4), y);
      ctx.lineTo(x + k * (dx * 8 + side * 4), y + k * 8);
      ctx.strokeStyle = '#ffca57';
      ctx.lineWidth = 4 * k;
      ctx.stroke();
    }
  }
  for (const pad of boostPads) {
    if (visible(project(pad.x, pad.y))) drawBoost(ctx, pad, project);
  }
  ctx.lineCap = 'round';
  for (const [key, group] of trails) {
    const [x,y] = key.split(',').map(Number);
    const q = project(x * 360 + 180, y * 360 + 180);
    if (q.ry < -1700 || q.ry > 550 || q.x < -440 || q.x > w + 440) continue;
    ctx.beginPath();
    for (const sk of group) {
      const left = project(sk.x1, sk.y1);
      if (left.y > h + 80 || left.x < -40 || left.x > w + 40) continue;
      const prev = project(sk.px1,sk.py1);
      const right = project(sk.x2,sk.y2);
      const prevR = project(sk.px2,sk.py2);
      ctx.moveTo(prev.x,prev.y);
      ctx.lineTo(left.x,left.y);
      ctx.moveTo(prevR.x,prevR.y);
      ctx.lineTo(right.x,right.y);
    }
    ctx.strokeStyle = '#140e18b8';
    ctx.lineWidth = clamp(4.2 * q.k * zoom, 1, 8);
    ctx.stroke();
  }
  for (const [a,b] of ribbon) {
    for (const side of [-1,1]) {
      const key = side > 0 ? 'r' : 'l';
      const p = a[key];
      const q = b[key];
      const pt = a[key + 't'];
      const qt = b[key + 't'];
      const curve = a.s.smoothCurvature * side >= .045;
      const tone = curve ? (a.i % 2 === 0 ? '#ffe386' : '#ed4428') : '#bd7132';
      strip(ctx, tone, side > 0 ? .955 : 0, side > 0 ? 1 : .045, a, b);
      poly(ctx, '#533027', p.x, p.y, pt.x, pt.y, qt.x, qt.y, q.x, q.y);
      ctx.strokeStyle = curve ? tone : '#ffb04a';
      ctx.lineWidth = Math.max(.8, 2.1 * zoom * p.k);
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(qt.x, qt.y);
      ctx.stroke();
      if (a.i % 3 === 0) {
        const k = p.k * zoom;
        ctx.fillStyle = '#5e2b23';
        ctx.fillRect(p.x - 3 * k, p.y - 16 * k, 6 * k, 16 * k);
        ctx.fillStyle = '#ffdd7f';
        ctx.fillRect(p.x - 4 * k, p.y - 16 * k, 8 * k, 4 * k);
      }
    }
  }
  for (const gate of gates) {
    const a = points[gate.index];
    if (!a || a.mid.ry > 0 || session.phase === 'countdown' && gate.id === 'start' && h < 460) continue;
    const label = gate.id === 'start' && session.lap === 2 ? '终点' : gate.label;
    drawGate(ctx, gate, a.s, half, project, a.mid.k * zoom, label);
  }
  const fog = ctx.createLinearGradient(0, horizon - h * .09, 0, horizon + h * .36);
  fog.addColorStop(0,'#ffb05b00');
  fog.addColorStop(.27,'#ffaf587b');
  fog.addColorStop(1,'#ffad5e00');
  ctx.fillStyle = fog;
  ctx.fillRect(0, horizon - h * .09, w, h * .45);
}
