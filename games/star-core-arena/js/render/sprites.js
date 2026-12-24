// Five columns in stable save-game order. Do not block the first frame on art.
export let artRevision = 0;

function loadSheet(url) {
  if (typeof Image === 'undefined') return null;
  const image = new Image();
  image.onload = () => artRevision++;
  image.src = url.href;
  return image;
}

const spirits = loadSheet(new URL('../../spirits.webp', import.meta.url));
const portraits = loadSheet(new URL('../../pilots.webp', import.meta.url));
const ready = sheet => Boolean(sheet?.complete && sheet.naturalWidth);

function drawCell(ctx, sheet, index, radius) {
  const side = sheet.naturalWidth / 5;
  ctx.drawImage(sheet, (index % 5) * side, Math.floor(index / 5) * side,
    side, side, -radius, -radius, radius * 2, radius * 2);
}

// Real orthographic renders of articulated figures. Rows run from north
// through east to south. The other half of the compass mirrors on the x axis.
// Columns hold a rest pose, six gait poses and an attack pose.
const figures = [
  loadSheet(new URL('../../art/scarlet-bird.webp', import.meta.url)),
  loadSheet(new URL('../../art/horned-eagle.webp', import.meta.url)),
  loadSheet(new URL('../../art/shield-turtle.webp', import.meta.url)),
  loadSheet(new URL('../../art/five-tails.webp', import.meta.url)),
  loadSheet(new URL('../../art/rain-dragon.webp', import.meta.url)),
  loadSheet(new URL('../../art/fire-crane.webp', import.meta.url)),
  loadSheet(new URL('../../art/thunder-bull.webp', import.meta.url)),
  loadSheet(new URL('../../art/nine-tails.webp', import.meta.url)),
  loadSheet(new URL('../../art/flying-fish.webp', import.meta.url)),
  loadSheet(new URL('../../art/striped-horse.webp', import.meta.url)),
  loadSheet(new URL('../../art/torch-dragon.webp', import.meta.url)),
  loadSheet(new URL('../../art/winged-tiger.webp', import.meta.url)),
];
const scenery = loadSheet(new URL('../../art/valley.webp?v=143', import.meta.url));
const temples = loadSheet(new URL('../../art/sanctuaries.webp?v=143', import.meta.url));

export function terrainSheet() {
  return ready(scenery) ? scenery : null;
}

export function drawSanctuary(ctx, team, building, ruined) {
  if (!ready(temples)) return false;
  const s = temples.naturalWidth / 3;
  const row = building.kind === 'base' ? 0 : building.role === 'inner' ? 2 : 1;
  ctx.drawImage(temples, (ruined ? 2 : team) * s, row * s, s, s, -150, -202, 300, 300);
  return true;
}

export function drawFigure(ctx, id, angle, pose, scale = 1) {
  const sheet = figures[id];
  const row = Math.round(3 + Math.asin(Math.sin(angle)) * 6 / Math.PI);
  const size = 152 * scale;
  ctx.save();
  if (Math.cos(angle) < 0) ctx.scale(-1, 1);
  if (ready(sheet)) {
    const cell = sheet.naturalWidth / 8;
    ctx.drawImage(sheet, pose * cell, row * cell, cell, cell,
      -size * .5, -94 * scale, size, size);
  } else if (ready(spirits)) {
    ctx.translate(0, -20);
    drawCell(ctx, spirits, id < 10 ? id : id === 10 ? 4 : 3, 41 * scale);
  } else {
    ctx.beginPath();
    ctx.moveTo(22, -16);
    ctx.lineTo(-15, -28);
    ctx.lineTo(-10, -5);
    ctx.closePath();
    ctx.fillStyle = '#fce1a0';
    ctx.fill();
  }
  ctx.restore();
}

export function drawBeast(ctx, r, base, rim) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#071d29';
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = r * 0.075;
  ctx.stroke();
  if (ready(portraits)) {
    ctx.clip();
    drawCell(ctx, portraits, base.idx, r);
  } else {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = base.light || rim;
    ctx.font = 'bold ' + Math.round(r * 1.22) + 'px serif';
    ctx.fillText(base.name?.[0] || '灵', 0, 0);
  }
  ctx.restore();
}

export class SpriteAtlas {
  constructor() {
    this._glowCache = new Map();
  }

  getVignetteSprite(kind = 'lowhp') {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const key = `vig:${kind}`;
    let sprite = this._glowCache.get(key);
    if (sprite) return sprite;
    const w = 256;
    const h = 144;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const vctx = c.getContext('2d');
    const g = vctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.36, w * 0.5, h * 0.5, w * 0.62);
    g.addColorStop(0, 'rgba(0, 0, 0, 0)');
    g.addColorStop(1, kind === 'lowhp' ? 'rgba(244, 63, 94, 1)' : 'rgba(34, 197, 94, 1)');
    vctx.fillStyle = g;
    vctx.fillRect(0, 0, w, h);
    this._glowCache.set(key, c);
    return c;
  }
}

// Terrain embellishments and units have the same camera and foot pivot as
// the arena. Two rows of large props sit above the four marching figures.
const props = loadSheet(new URL('../../art/shrines.webp?v=143', import.meta.url));

export function drawProp(ctx, id, size = 1) {
  if (!ready(props)) return false;
  const tile = props.naturalWidth / 3;
  const side = 256 * size;
  ctx.drawImage(props, id % 3 * tile, Math.floor(id / 3) * tile, tile, tile,
    -side * .5, -side * .5 - 24 * size, side, side);
  return true;
}

export function drawSmallFigure(ctx, row, pose) {
  if (!ready(props)) return false;
  const tile = props.naturalWidth / 6;
  ctx.drawImage(props, pose * tile, row * tile, tile, tile, -64, -88, 128, 128);
  return true;
}
