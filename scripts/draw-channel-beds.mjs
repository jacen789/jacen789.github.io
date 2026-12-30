// Original artwork for the two water levels. From a local site preview,
// (await import('/scripts/draw-channel-beds.mjs')).saveChannelBeds()
// downloads the static WebP. Only that atlas ships in the game bundle.
import { hashCoords } from '../shared/rng.js';
import { WATERCOURSES } from '../games/battle-of-kunlun/js/core/river-current.js';
import { halo, polygon } from '../games/battle-of-kunlun/js/render/space.js';

const stone = ['#738275', '#97967b', '#546b62', '#a9ac8a', '#88a295'];

function trace(ctx, c, length) {
  ctx.beginPath();
  ctx.moveTo(c.points[0].x, c.points[0].y);
  for (let i = 0; i < c.segments.length; i++) {
    const s = c.segments[i];
    const at = Math.min(length - s.from, s.length);
    ctx.lineTo(s.x + s.dx * at, s.y + s.dy * at);
    if (at < s.length) break;
  }
}

function stroke(ctx, diameter, color) {
  ctx.lineWidth = diameter;
  ctx.strokeStyle = color;
  ctx.stroke();
}

// Small angular cuts in the banks and a paler scoured bed run under
// both water levels. Stationary shadows never respond to unseen feet.
function pebble(ctx, x, y, r, tone) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r, r);
  polygon(ctx, [-1,0, -.5,-.62, .67,-.58, 1.34,.1, .65,.96, -.77,.93], '#21363186');
  polygon(ctx, [-1,0, -.4,-1, .54,-.87, 1,0, .6,.7, -.9,.58], tone);
  polygon(ctx, [-1,0, -.4,-1, .54,-.87, .73,-.53, -.6,.17], '#e3ecc340');
  polygon(ctx, [-1,0, -.6,.17, 1,0, .6,.7, -.9,.58], '#10292960');
  ctx.restore();
}

function bed(c, wet) {
  const tile = document.createElement('canvas');
  tile.width = Math.ceil(c.x2 - c.x1) + 56;
  tile.height = Math.ceil(c.y2 - c.y1) + 56;
  const ctx = tile.getContext('2d', { willReadFrequently: true });
  ctx.translate(28 - c.x1, 28 - c.y1);
  ctx.lineCap = ctx.lineJoin = 'round';
  const r = c.radius;
  trace(ctx, c, c.length);
  if (!wet) {
    stroke(ctx, r * 2, '#29433459');
    stroke(ctx, r * 1.86, '#9a976560');
  } else {
    stroke(ctx, r * 2, '#8adbc6e3');
    stroke(ctx, r * 1.87, '#55c6bb');
  }
  for (let i = 0; i < c.segments.length; i++) {
    const s = c.segments[i];
    for (let d = 0; d < s.length; d += 9) {
      const k = i * 257 + d;
      const h = hashCoords(k, 5);
      const x = s.x + d * s.dx, y = s.y + d * s.dy;
      const radius = r * (.95 + .21 * h);
      halo(ctx, x + h * 12, y - 6, radius, radius,
        wet ? h < .4 ? '#085c74' : '#0c92a3' : h < .42 ? '#716449' : '#b19f72', wet ? .69 : .38);
      for (let j = -1; j <= 1; j += 2) {
        const lip = r * j * (.84 + .18 * hashCoords(k, j));
        halo(ctx, x - s.dy * lip, y + s.dx * lip, 23, 15,
          wet ? '#b0e6bb' : '#334e35', h * (wet ? .49 : .36));
      }
    }
  }
  for (let i = 0; i < c.segments.length; i++) {
    const s = c.segments[i];
    for (let j = 0; j < s.length; j++) {
      const seed = 193 * i + j;
      const edge = j % 3 === 0;
      const clump = Math.sin((j + s.from) / 34) + Math.cos((j + s.from) / 17);
      const offset = edge ? (r + 15 * hashCoords(seed, 1) - 7 + clump * 3) * (j % 6 ? 1 : -1)
        : (hashCoords(seed, 2) - .5) * r * 2.35;
      const x = s.x + j * s.dx - offset * s.dy, y = s.y + j * s.dy + offset * s.dx;
      const h = hashCoords(seed, 3);
      const size = .8 + h ** 2 * (edge ? 5 + Math.abs(clump) * 6 : 4.6);
      if (wet && !edge && Math.abs(offset) < r * .9) {
        const l = 3 + 19 * h;
        ctx.globalAlpha = h * .24;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + s.dx * l, y + s.dy * l);
        stroke(ctx, j % 4 ? .85 : 2, j % 2 ? '#d5fff3' : '#095f7f');
        continue;
      }
      ctx.globalAlpha = edge ? .99 : .34 + hashCoords(seed, 4) * .54;
      if (size < 2.5) {
        ctx.fillStyle = j % 2 ? '#24382f' : '#c0be91';
        ctx.fillRect(x - size, y - size * .65, 1.7 * size, size);
      } else {
        pebble(ctx, x, y, size, stone[j % 5]);
        if (edge && h > .84) for (let k = -3; k <= 3; k++) {
          const tip = y - 5 - 16 * hashCoords(seed, k);
          const root = x + k * 2.8 - 6;
          polygon(ctx, [root, y + 4, root + k * 2.5, tip, root + 3, y],
            k % 2 ? '#4b6f32' : '#83a748');
        }
      }
    }
  }
  const end = c.points[c.points.length - 1], last = c.segments[c.segments.length - 1];
  for (let k = 0; k < 33; k++) {
    const a = Math.PI * (k / 32 - .5);
    const x = end.x + r * (last.dx * Math.cos(a) - last.dy * Math.sin(a));
    const y = end.y + r * (last.dy * Math.cos(a) + last.dx * Math.sin(a));
    if (wet && c.pressure && k % 2) {
      halo(ctx, x - 6 * Math.cos(a) * last.dx, y - 6 * Math.cos(a) * last.dy, 25, 23, '#adfff0', .64);
    }
    halo(ctx, x, y, 17, 13, '#526e41', .33);
    pebble(ctx, x, y, 2 + 9 * hashCoords(k, 8), stone[k % 5]);
  }
  if (wet && c.pressure) {
    // White water folds into the stone and breaks up against the rock.
    for (let i = 0; i < 59; i++) {
      const a = (hashCoords(i, 49) - .5) * 2.54;
      const distance = (r - 5 - hashCoords(i, 31) ** 2 * 22);
      const x = end.x + distance * (last.dx * Math.cos(a) - last.dy * Math.sin(a));
      const y = end.y + distance * (last.dy * Math.cos(a) + last.dx * Math.sin(a));
      ctx.globalAlpha = .27 + .7 * hashCoords(i, 103);
      ctx.beginPath();
      ctx.arc(x, y, 1 + hashCoords(i, 27) * 4, a + 2.2, a + 4.5);
      stroke(ctx, 1.3, '#e5fff3');
    }
  }
  // Fade out over the receiving water. Never close the mouth with a cap.
  const p = c.points[0], q = c.points[1];
  const fade = ctx.createLinearGradient(p.x, p.y, q.x, q.y);
  fade.addColorStop(0, '#0000');
  fade.addColorStop(1, '#000');
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = fade;
  ctx.fillRect(c.x1 - 28, c.y1 - 28, tile.width, tile.height);
  return tile;
}

// One orientation for each reach. The closed pass ends exactly at
// the measured lip, leaving its far side completely transparent.
export function paintChannelBeds() {
  const [arm, cut] = WATERCOURSES;
  const lip = cut.points.findIndex(p => p.distance === cut.lip);
  const head = { ...cut, pressure: true, points: cut.points.slice(0, lip + 1),
    segments: cut.segments.slice(0, lip), length: cut.lip, x1: cut.points[lip].x - cut.radius };
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 525;
  const g = canvas.getContext('2d');
  g.scale(.75, .75);
  for (const wet of [false, true]) {
    g.drawImage(bed(arm, wet), wet ? 800 : 0, 0);
    g.drawImage(bed(cut, wet), wet ? 800 : 0, 456);
  }
  g.drawImage(bed(head, true), 510, 456);
  return canvas;
}

export function saveChannelBeds() {
  const a = document.createElement('a');
  a.download = 'channel-beds.webp';
  a.href = paintChannelBeds().toDataURL('image/webp', .86);
  a.click();
}
