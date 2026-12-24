// Five columns in stable save-game order. Do not block the first frame on art.
export let artRevision = 0;
const atlasNumber = new Map();

function loadSheet(url) {
  if (typeof Image === 'undefined') return null;
  const image = new Image();
  image.onload = () => artRevision++;
  atlasNumber.set(image, atlasNumber.size);
  image.src = url.href;
  return image;
}

const spirits = loadSheet(new URL('../../spirits.webp', import.meta.url));
const portraits = loadSheet(new URL('../../pilots.webp', import.meta.url));
const ready = sheet => Boolean(sheet?.complete && sheet.naturalWidth);

// A camera can show a dozen large atlases. Keep only recently drawn
// cells, at source resolution. The pixel budget includes colour and alpha,
// and eviction explicitly releases the graphics resource.
const maxPixels = 4 * 1024 * 1024; // 16 MiB at RGBA8
const cells = new Map(), buffers = new Map();
let pixels = 0;
let canCrop = typeof OffscreenCanvas === 'function' && !!OffscreenCanvas.prototype.transferToImageBitmap;

export function releaseTiles() {
  for (const image of cells.values()) image.close();
  cells.clear();
  buffers.clear();
  pixels = 0;
}

function tileFor(sheet, x, y, size) {
  const key = atlasNumber.get(sheet) + '/' + x + '/' + y + '/' + size;
  let image = cells.get(key);
  if (image) {
    cells.delete(key);
  } else {
    while (pixels + size * size > maxPixels && cells.size) {
      const oldest = cells.keys().next().value;
      const old = cells.get(oldest);
      pixels -= old.width * old.height;
      old.close();
      cells.delete(oldest);
    }
    try {
      let buffer = buffers.get(size);
      if (!buffer) {
        buffer = new OffscreenCanvas(size, size).getContext('2d');
        if (!buffer) throw new Error('Canvas 2D unavailable');
        buffers.set(size, buffer);
      }
      if (buffer.isContextLost?.()) throw new Error('Canvas 2D context lost');
      buffer.drawImage(sheet, x, y, size, size, 0, 0, size, size);
      // Transfer leaves the buffer transparent for its next frame.
      image = buffer.canvas.transferToImageBitmap();
      pixels += size * size;
    } catch {
      // Some embedded browsers expose OffscreenCanvas only for WebGL.
      canCrop = false;
      releaseTiles();
      return null;
    }
  }
  cells.set(key, image);
  return image;
}

function stamp(ctx, sheet, x, y, size, left, top, w, h) {
  const image = canCrop && tileFor(sheet, x, y, size);
  if (image) ctx.drawImage(image, left, top, w, h);
  else ctx.drawImage(sheet, x, y, size, size, left, top, w, h);
}

function drawCell(ctx, sheet, index, radius) {
  const side = sheet.naturalWidth / 5;
  ctx.drawImage(sheet, (index % 5) * side, Math.floor(index / 5) * side,
    side, side, -radius, -radius, radius * 2, radius * 2);
}

// Real orthographic renders of articulated figures. Rows run from north
// through east to south. The other half of the compass mirrors on the x axis.
// The ten playable rigs also have anticipation, extension, compression,
// recovery and six narrow strips of shadows. Wilds keep the original layout.
const figures = [
  loadSheet(new URL('../../art/scarlet-bird.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/horned-eagle.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/shield-turtle.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/five-tails.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/rain-dragon.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/fire-crane.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/thunder-bull.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/nine-tails.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/flying-fish.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/striped-horse.webp?v=145', import.meta.url)),
  loadSheet(new URL('../../art/torch-dragon.webp', import.meta.url)),
  loadSheet(new URL('../../art/winged-tiger.webp', import.meta.url)),
];
const scenery = loadSheet(new URL('../../art/valley.webp?v=143', import.meta.url));
const shadows = loadSheet(new URL('../../art/sun-cast.webp?v=145', import.meta.url));
const temples = loadSheet(new URL('../../art/sanctuaries.webp?v=143', import.meta.url));

export function terrainSheet() {
  return ready(scenery) ? scenery : null;
}

const floor = building => building.kind === 'base' ? 0 : building.role === 'inner' ? 2 : 1;

// The eaves and feet use the same south-east projection as the beasts.
// These stamps lie flat on the ground, before the camera stands a body up.
export function drawBuildingShadow(ctx, team, building) {
  if (!ready(shadows) || !ready(temples)) return;
  const s = shadows.naturalWidth / 3;
  const ruined = building.destroyed || building.hp <= 0;
  const a = ctx.globalAlpha;
  ctx.globalAlpha *= ruined ? .25 : .39;
  stamp(ctx, shadows, (ruined ? 2 : team) * s, floor(building) * s, s,
    building.x - 141, building.y - 141, 360, 360);
  ctx.globalAlpha = a;
}

export function drawSmallShadow(ctx, x, y, row, pose, turned) {
  if (!ready(shadows) || !ready(props)) return;
  const s = shadows.naturalWidth / 12;
  const a = ctx.globalAlpha;
  ctx.globalAlpha *= .41;
  stamp(ctx, shadows, (pose + (turned ? 6 : 0)) * s, shadows.naturalWidth + (row - 2) * s,
    s, x - 68, y - 68, 160, 160);
  ctx.globalAlpha = a;
}

export function drawSanctuary(ctx, team, building, ruined) {
  if (!ready(temples)) return false;
  const s = temples.naturalWidth / 3;
  const row = floor(building);
  stamp(ctx, temples, (ruined ? 2 : team) * s, row * s, s, -150, -202, 300, 300);
  return true;
}

function facingRow(angle, half) {
  return Math.round(half + Math.asin(Math.sin(angle)) * 2 * half / Math.PI);
}

// Sun direction is fixed in the scene. Each pose has its own two projections
// on the ground so turning the figure never mirrors its cast shadow.
export function drawSunShadow(ctx, id, angle, pose, size, height) {
  const sheet = figures[id];
  if (id >= 10 || !ready(sheet)) return;
  const tile = sheet.naturalWidth / 36;
  const i = facingRow(angle, 4) * 24 + (Math.cos(angle) < 0 ? 12 : 0) + pose;
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha *= .45 / (1 + height / 120);
  stamp(ctx, sheet, (i % 36) * tile, (27 + Math.floor(i / 36)) * tile, tile,
    -82 * size + height * .46, -82 * size + height * .43, 184 * size, 184 * size);
  ctx.globalAlpha = alpha;
}

export function drawFigure(ctx, id, angle, pose, scale = 1) {
  const sheet = figures[id];
  const row = facingRow(angle, id < 10 ? 4 : 3);
  const size = 152 * scale;
  ctx.save();
  if (Math.cos(angle) < 0) ctx.scale(-1, 1);
  if (ready(sheet)) {
    const cell = sheet.naturalWidth / (id < 10 ? 12 : 8);
    stamp(ctx, sheet, pose * cell, row * cell, cell,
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
  stamp(ctx, props, id % 3 * tile, Math.floor(id / 3) * tile, tile,
    -side * .5, -side * .5 - 24 * size, side, side);
  return true;
}

export function drawSmallFigure(ctx, row, pose) {
  if (!ready(props)) return false;
  const tile = props.naturalWidth / 6;
  stamp(ctx, props, pose * tile, row * tile, tile, -64, -88, 128, 128);
  return true;
}
