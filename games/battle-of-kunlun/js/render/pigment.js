// Local, pointed marks. The caller moves the tip with the attack. A dry end
// fades out behind it, including on the first and last frames of a stroke.
export function ease(t) {
  t = Math.min(1, Math.max(0, t));
  return t * (2 - t);
}

export function fade(t) {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}

export function fleck(ctx, x, y, dx, dy, width, color) {
  ctx.beginPath();
  ctx.moveTo(x - dx, y - dy);
  ctx.quadraticCurveTo(x - dy * width, y + dx * width, x + dx * .52, y + dy * .52);
  ctx.quadraticCurveTo(x + dy * width, y - dx * width, x - dx, y - dy);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

// Wet colour at the leading edge, then a few dry strands. Bake the wash
// once per pigment, never per particle, bearing, length or tick.
const strokes = new Map();

function ink(color) {
  const cached = strokes.get(color);
  if (cached) return cached;
  const tile = document.createElement('canvas');
  tile.width = 192;
  tile.height = 80;
  const g = tile.getContext('2d');
  const wash = g.createLinearGradient(0, 0, 192, 0);
  wash.addColorStop(0, color + '00');
  wash.addColorStop(.42, color + '62');
  wash.addColorStop(.8, color + 'e0');
  wash.addColorStop(1, color);
  const light = g.createLinearGradient(27, 0, 192, 0);
  light.addColorStop(0, '#fffdeb00');
  light.addColorStop(.8, '#fffdebbf');
  light.addColorStop(1, '#fffdebfa');
  // The head is at (192, 40). Low-opacity outer passes give the edge
  // a little bleed without a per-frame blur or additive blending.
  for (let n = 4; n >= 1; n--) {
    g.globalAlpha = n === 1 ? .95 : .12;
    g.beginPath();
    g.moveTo(0, 42);
    g.bezierCurveTo(46, 52, 114, -2 - n * 3, 192, 40);
    g.bezierCurveTo(149, 28 + n * 7, 103, 24 + n * 5, 0, 42);
    g.fillStyle = wash;
    g.fill();
  }
  g.globalAlpha = .95;
  g.fillStyle = light;
  g.beginPath();
  g.moveTo(35, 42);
  g.bezierCurveTo(95, 29, 144, 10, 192, 40);
  g.bezierCurveTo(139, 21, 122, 34, 35, 42);
  g.fill();
  g.beginPath();
  g.moveTo(0, 20);
  g.quadraticCurveTo(61, 29, 127, 11);
  g.quadraticCurveTo(54, 34, 0, 20);
  g.moveTo(54, 54);
  g.quadraticCurveTo(128, 23, 173, 44);
  g.quadraticCurveTo(141, 29, 54, 54);
  g.fill();
  fleck(g, 134, 11, 11, -.2, .24, light);
  fleck(g, 109, 46, 6, -1.7, .32, light);
  if (strokes.size >= 32) strokes.delete(strokes.keys().next().value);
  strokes.set(color, tile);
  return tile;
}

// In the heading's local coordinates. A negative breadth mirrors the bend.
export function brush(ctx, x, y, length, breadth, color, opacity = 1) {
  if (length < 1 || Math.abs(breadth) < .5 || opacity <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(length / 192, breadth / 40);
  ctx.globalAlpha *= opacity;
  ctx.drawImage(ink(color), -192, -40);
  ctx.restore();
}

// A short, tapering discharge in local +x. The forks move with the front,
// so an aftershock never paints a permanent lightning symbol on the floor.
export function discharge(ctx, reach, bend, weight, quiet) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(reach * .19, bend * .32);
  ctx.lineTo(reach * .34, bend * .12);
  ctx.lineTo(reach * .42, bend);
  ctx.lineTo(reach * .51, bend * .72);
  ctx.lineTo(reach * .75, -bend * .3);
  ctx.lineTo(reach * .73, bend * .08);
  ctx.lineTo(reach, 0);
  ctx.lineTo(reach * .68, bend * .32 + weight);
  ctx.lineTo(reach * .7, bend * .18);
  ctx.lineTo(reach * .45, bend * 1.21 + weight);
  ctx.lineTo(reach * .32, bend * .35 + weight);
  ctx.lineTo(0, weight);
  ctx.fillStyle = '#fffbea';
  ctx.fill();
  if (quiet) return;
  ctx.beginPath();
  ctx.moveTo(reach * .35, bend * .23);
  ctx.lineTo(reach * .37, -bend * .6);
  ctx.lineTo(reach * .48, -bend * .85);
  ctx.lineTo(reach * .47, -bend * 1.5);
  ctx.lineTo(reach * .51, -bend * .79);
  ctx.lineTo(reach * .4, -bend * .5);
  ctx.lineTo(reach * .38, bend * .52);
  ctx.fillStyle = '#e8d9ff';
  ctx.fill();
}
