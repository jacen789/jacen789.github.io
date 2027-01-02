// Portraits and figures share the same roster order. Do not block the first frame on art.
import { GROUND_SCALE } from '../core/valley.js';
import { SpriteSheet, sheetReady as ready } from './sprite-sheet.js';

export { artRevision } from './sprite-sheet.js';

const shortEdge = typeof window === 'undefined' ? 0 :
  Math.min(window.innerHeight, window.innerWidth) * (window.devicePixelRatio || 1);
function smallScreenSize(resizeWidth, resizeHeight) {
  if (shortEdge > 0 && shortEdge <= 510) return { resizeWidth, resizeHeight, resizeQuality: 'low' };
}

const grove = new SpriteSheet(new URL('../../art/wild-habits.webp?v=333', import.meta.url),
  { shared: 'guide', deferred: true, decodeSize: smallScreenSize(1280, 1800) });
// The shoal sheet packs 5 × 10 coloured views, followed by five rows
// of half-size shadows for both directions of the fixed sun.
const shoal = new SpriteSheet(new URL('../../art/heluo.webp?v=333', import.meta.url), { shared: 'guide', deferred: true });
const SHOAL_ROW = 10 * 5;
const SHOAL_POSES = 10;
const spirits = new SpriteSheet(new URL('../../art/spirits.webp?v=333', import.meta.url), { shared: 'guide', deferred: true });
const portraits = new SpriteSheet(new URL('../../art/portraits.webp?v=303', import.meta.url), { shared: true });

// A camera can show a dozen large atlases. Keep only recently drawn
// cells, at source resolution. The pixel budget includes colour and alpha,
// and eviction explicitly releases the graphics resource.
const maxPixels = 4 * 1024 * 1024; // 16 MiB at RGBA8
const cells = new Map(), buffers = new Map();
let pixels = 0;
let canCrop = typeof OffscreenCanvas === 'function' && !!OffscreenCanvas.prototype.transferToImageBitmap;

export function releaseTiles() {
  for (const cell of cells.values()) cell.image.close();
  snowCaps = null;
  cells.clear();
  buffers.clear();
  pixels = 0;
}

function tileFor(sheet, x, y, size) {
  // Integer atlas coordinates. A hit marks a second chance without
  // deleting / reinserting the same hot cells dozens of times per frame.
  const key = ((sheet.id * 8192 + x) * 8192 + y) * 1024 + size;
  const hit = cells.get(key);
  if (hit) {
    hit.recent = true;
    return hit.image;
  }
  while (pixels + size * size > maxPixels && cells.size) {
    const oldest = cells.keys().next().value;
    const cell = cells.get(oldest);
    cells.delete(oldest);
    if (cell.recent) {
      cell.recent = false;
      cells.set(oldest, cell);
      continue;
    }
    pixels -= cell.image.width * cell.image.height;
    cell.image.close();
  }
  let image;
  try {
    let buffer = buffers.get(size);
    if (!buffer) {
      buffer = new OffscreenCanvas(size, size).getContext('2d');
      if (!buffer) throw new Error('Canvas 2D unavailable');
      buffers.set(size, buffer);
    }
    if (buffer.isContextLost?.()) throw new Error('Canvas 2D context lost');
    buffer.drawImage(sheet.source, x, y, size, size, 0, 0, size, size);
    // Transfer leaves the buffer transparent for its next frame.
    image = buffer.canvas.transferToImageBitmap();
    pixels += size * size;
  } catch {
    // Some embedded browsers expose OffscreenCanvas only for WebGL.
    canCrop = false;
    releaseTiles();
    return null;
  }
  cells.set(key, { image, recent: false });
  return image;
}

function stamp(ctx, sheet, x, y, size, left, top, w, h) {
  const image = canCrop && tileFor(sheet, x, y, size);
  if (image) ctx.drawImage(image, left, top, w, h);
  else ctx.drawImage(sheet.source, x, y, size, size, left, top, w, h);
}

// A tactical portrait is 50 physical pixels across. Use one 64-pixel
// cell for that portrait and the much smaller off-camera warning.
function drawPortrait(ctx, index, radius) {
  const cell = 64;
  const atlas = reducedImage(portraits.source, cell * 5, cell * 4);
  const side = atlas.width / 5;
  ctx.drawImage(atlas, (index % 5) * side, Math.floor(index / 5) * side,
    side, side, -radius, -radius, radius * 2, radius * 2);
}

// Real orthographic renders of articulated figures. Rows run from north
// through east to south. The other half of the compass mirrors on the x axis.
// The current match uses ten of the twenty large atlases. Do not fetch
// or retain all of them when browsing the roster or trying a different kit.
const figureUrls = [
  ['../../art/scarlet-bird.webp', '../../art/turns/scarlet-bird.webp'],
  ['../../art/horned-eagle.webp', '../../art/turns/horned-eagle.webp'],
  ['../../art/shield-turtle.webp', '../../art/turns/shield-turtle.webp'],
  ['../../art/five-tails.webp', '../../art/turns/five-tails.webp'],
  ['../../art/rain-dragon.webp', '../../art/turns/rain-dragon.webp'],
  ['../../art/fire-crane.webp', '../../art/turns/fire-crane.webp'],
  ['../../art/thunder-bull.webp', '../../art/turns/thunder-bull.webp'],
  ['../../art/nine-tails.webp', '../../art/turns/nine-tails.webp'],
  ['../../art/flying-fish.webp', '../../art/turns/flying-fish.webp'],
  ['../../art/striped-horse.webp', '../../art/turns/striped-horse.webp'],
  ['../../art/stone-crow.webp', '../../art/turns/stone-crow.webp'],
  ['../../art/quill-boar.webp', '../../art/turns/quill-boar.webp'],
  ['../../art/nine-heads.webp', '../../art/turns/nine-heads.webp'],
  ['../../art/twin-serpent.webp', '../../art/turns/twin-serpent.webp'],
  ['../../art/gate-tiger.webp', '../../art/turns/gate-tiger.webp'],
  ['../../art/flood-stag.webp', '../../art/turns/flood-stag.webp'],
  ['../../art/coil-leopard.webp', '../../art/turns/coil-leopard.webp'],
  ['../../art/tiger-horse.webp', '../../art/turns/tiger-horse.webp'],
  ['../../art/dancing-sun.webp', '../../art/turns/dancing-sun.webp'],
  ['../../art/horned-fox.webp', '../../art/turns/horned-fox.webp'],
];
const figures = new Map();
const wilds = {
  tyrant: new SpriteSheet(new URL('../../art/torch-dragon.webp?v=333', import.meta.url), { shared: 'guide', deferred: true }),
  overlord: new SpriteSheet(new URL('../../art/winged-tiger.webp?v=333', import.meta.url), { shared: 'guide', deferred: true }),
};

function dropFigure(id) {
  const sheets = figures.get(id);
  sheets.base.release();
  sheets.turns.release();
  figures.delete(id);
}

let idleRelease;

function releaseReducedSheets() {
  for (const slot of reducedSheets.values()) slot.image?.close?.();
  reducedSheets.clear();
}

export function releaseFigures({ changingDrill = false } = {}) {
  for (const id of figures.keys()) dropFigure(id);
  releaseTiles();
  clearTimeout(idleRelease);
  // A quick drill change can reuse the small tactical portraits.
  if (changingDrill && reducedSheets.size) idleRelease = setTimeout(releaseReducedSheets, 8000);
  else releaseReducedSheets();
}

function loadFigure(id) {
  if (!Number.isInteger(id)) return wilds[id];
  if (!figureUrls[id]) return null;
  let sheet = figures.get(id);
  if (!sheet) {
    if (figures.size >= 10) dropFigure(figures.keys().next().value);
    const [base, turns] = figureUrls[id];
    sheet = {
      base: new SpriteSheet(new URL(base, import.meta.url), { deferred: true, decodeSize: strideSize, decodeGroup: 'pose' }),
      turns: new SpriteSheet(new URL(turns, import.meta.url), { deferred: true, decodeSize: turnSize, decodeGroup: 'turn' }),
    };
    figures.set(id, sheet);
  }
  return sheet;
}

export function prepareFigures(mechs, local) {
  clearTimeout(idleRelease);
  const roster = new Set(mechs.map(actor => actor.heroIdx));
  for (const id of figures.keys()) if (!roster.has(id)) dropFigure(id);
  const own = loadFigure(local.heroIdx);
  if (own) own.base.decodeGroup = own.turns.decodeGroup = null;
  own?.base.prepare();
  own?.turns.prepare();
}

// Resizing an HTMLImageElement can block the main thread even when
// createImageBitmap returns a promise. Decode directly from the compressed
// bytes at the largest useful size for this screen. A temporary dip in
// frame rate must never start a second full-valley resize during a fight.
// Nine colour rows and two rows of shadows at a third of the cell
// pitch. Keep both headings on the exact same integral grid. A 3x
// phone keeps the original atlases even when frame quality drops.
const strideSize = smallScreenSize(12 * 96, 11 * 96);
const turnSize = smallScreenSize(18 * 96, 11 * 96);
const valleySizeHint = smallScreenSize(2944, 2532);
const scenery = new SpriteSheet(new URL('../../art/valley.webp?v=333', import.meta.url),
  { shared: valleySizeHint ? false : 'guide', decodeSize: valleySizeHint, deferred: true });
const passes = new SpriteSheet(new URL('../../art/passes.webp?v=333', import.meta.url), { deferred: true });
// Do not spend the first half of a short demonstration drawing
// silhouettes. A missing atlas still leaves the fallback playable.
export function prepareLessonArt(mechs) {
  const pending = [scenery.prepare()];
  for (const actor of mechs) {
    const sheet = loadFigure(actor.heroIdx);
    if (!sheet) continue;
    sheet.base.decodeGroup = sheet.turns.decodeGroup = null;
    pending.push(sheet.base.prepare(), sheet.turns.prepare());
  }
  return Promise.allSettled(pending);
}

export function passSheet() {
  return ready(passes) ? passes.source : null;
}
const shadows = new SpriteSheet(new URL('../../art/sun-cast.webp?v=333', import.meta.url), { deferred: true });
const temples = new SpriteSheet(new URL('../../art/sanctuaries.webp?v=333', import.meta.url), { deferred: true });

// One reduced image per static sheet, independent of camera and team.
// Store pixels only. Which opponents are visible changes every frame.
const reducedSheets = new Map();

async function prepareReduced(source, slot, resizeWidth, resizeHeight) {
  try {
    const image = await createImageBitmap(source, { resizeWidth, resizeHeight, resizeQuality: 'high' });
    // A rematch can request the same atlas before the previous decode
    // finishes. Some engines also silently ignore the requested size.
    if (reducedSheets.get(source) !== slot || image.width !== resizeWidth || image.height !== resizeHeight) {
      image.close?.();
    } else slot.image = image;
  } catch {
    // Keep the source without retrying every frame.
  }
}

function reducedImage(source, width, height) {
  if (typeof createImageBitmap !== 'function') return source;
  let slot = reducedSheets.get(source);
  if (!slot) {
    slot = { image: null };
    reducedSheets.set(source, slot);
    prepareReduced(source, slot, width, height);
  }
  return slot.image || source;
}

export function terrainSheet() {
  return ready(scenery) ? scenery.source : null;
}

// Three team/ruin columns. The first four rows of both sheets match.
const buildingRows = 4;
const floor = building => building.kind === 'base' ? 0 : building.role === 'high' ? 3 : building.role === 'inner' ? 2 : 1;

// The eaves and feet use the same south-east projection as the beasts.
// These stamps lie flat on the ground, before the camera stands a body up.
export function drawBuildingShadow(ctx, team, building) {
  if (!ready(shadows) || !ready(temples)) return;
  const s = shadows.width / 3;
  const ruined = building.destroyed || building.hp <= 0;
  const a = ctx.globalAlpha;
  ctx.globalAlpha *= ruined ? .25 : .39;
  stamp(ctx, shadows, (ruined ? 2 : team) * s, floor(building) * s, s,
    building.x - 141, building.y - 141, 360, 360);
  ctx.globalAlpha = a;
}

// Each row index selects the same creature and bearing in both atlases.
// A vertical heading already has its own image. Keep the shield on the
// same side when the road wobbles by a pixel about straight north.
export function smallFrame(type, angle, pose) {
  const direction = facingRow(angle, 2);
  const flip = direction !== 0 && direction !== 4 && Math.cos(angle) < 0;
  return { row: type * 5 + direction, pose, flip };
}

// Two headings per row. The lower third of the same sheet holds
// both sun projections at half resolution for each ground pose.
export function wildFrame(type, angle, pose, habit) {
  const frame = smallFrame(type, angle, pose);
  // Heluo has its own sheet. Wingfish on the shared sheet use the same
  // row numbers, so a large row alone can no longer identify a river fish.
  if (frame.row >= SHOAL_ROW) frame.shoal = true;
  if (habit !== null && ready(grove)) {
    const row = frame.row - (type >= 6 ? 4 * 5 : 0);
    frame.daily = {
      row: Math.floor(row / 2), col: (row % 2) * 8 + habit,
      shadow: (row % 2) * 16 + (frame.flip ? 8 : 0) + habit,
    };
  }
  return frame;
}

export function drawSmallShadow(ctx, x, y, frame, height = 0, scale = 1) {
  const fish = frame.shoal;
  const sheet = frame.daily ? grove : fish ? shoal : shadows;
  if (!ready(sheet) || (!fish && !ready(props))) return;
  const s = sheet.width / (frame.daily ? 32 : fish ? 2 * SHOAL_POSES : 12);
  const top = frame.daily ? (30 + frame.daily.row) * s :
    fish ? (10 + frame.row - SHOAL_ROW) * s : buildingRows * sheet.width / 3 + frame.row * s;
  const col = frame.daily ? frame.daily.shadow
    : frame.pose + (frame.flip ? (fish ? SHOAL_POSES : 6) : 0);
  const a = ctx.globalAlpha;
  ctx.globalAlpha *= fish ? .30 : .41;
  stamp(ctx, sheet, col * s, top,
    s, x - 68 * scale + height * .46, y - 68 * scale + height * .43, 160 * scale, 160 * scale);
  ctx.globalAlpha = a;
}

export const GATE_TILE = Object.freeze({ left: -150, top: -202, size: 300 });

export function gatePixels() {
  return ready(temples) ? temples.width / 3 : 0;
}

export function drawSanctuary(ctx, team, building, ruined) {
  const s = gatePixels();
  if (!s) return false;
  const row = floor(building);
  const { left, top, size } = GATE_TILE;
  stamp(ctx, temples, (ruined ? 2 : team) * s, row * s, s, left, top, size, size);
  return true;
}

function facingRow(angle, half) {
  return Math.round(half + Math.asin(Math.sin(angle)) * 2 * half / Math.PI);
}

// The second sheet contains nine poses looking each way. Mirroring
// swaps the two neck joints, but the sun still shines from the same side.
function figureFrame(id, angle, pose, turn) {
  const sheets = loadFigure(id);
  const beast = Number.isInteger(id);
  // A first glimpse can be a turn. Don't start two large decodes
  // per stranger for a single frame. The pilot and demonstrations
  // still warm both directions up front.
  const looking = beast && turn && (sheets?.base.settled || sheets?.turns.source) && ready(sheets.turns);
  // During a stride, the full-body fallback must still walk forward.
  // A planted throw may rotate the entire silhouette to show the shot.
  if (turn && !looking && (pose === 0 || pose > 6)) angle += turn * Math.PI / 4;
  const flip = Math.cos(angle) < 0;
  if (looking) {
    if (pose > 8) pose = pose === 11 ? 0 : 7;
    if (flip ? turn < 0 : turn > 0) pose += 9;
  }
  return {
    sheet: !beast ? sheets : looking ? sheets.turns : sheets?.base,
    cols: looking ? 18 : 12,
    row: facingRow(angle, 4), pose, flip, angle,
  };
}

export function drawSunShadow(ctx, id, angle, pose, size, height, turn = 0) {
  const frame = figureFrame(id, angle, pose, turn);
  const { sheet, cols, row, flip } = frame;
  if (!ready(sheet)) return;
  const across = cols * 3;
  const tile = sheet.width / across;
  const i = (row * 2 + Number(flip)) * cols + frame.pose;
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha *= .45 / (1 + height / 120);
  stamp(ctx, sheet, (i % across) * tile, (27 + Math.floor(i / across)) * tile, tile,
    -82 * size + height * .46, -82 * size + height * .43, 184 * size, 184 * size);
  ctx.globalAlpha = alpha;
}

export function drawFigure(ctx, id, angle, pose, scale = 1, turn = 0, lean = 0) {
  const frame = figureFrame(id, angle, pose, turn);
  const { sheet, cols, row, flip } = frame;
  const size = 152 * scale;
  ctx.save();
  if (lean) ctx.rotate(lean);
  if (flip) ctx.scale(-1, 1);
  if (ready(sheet)) {
    const cell = sheet.width / cols;
    stamp(ctx, sheet, frame.pose * cell, row * cell, cell,
      -size * .5, -94 * scale, size, size);
  } else if (ready(spirits)) {
    // Same contact pivot and size as the full pose. Never substitute
    // another species for a river guardian while its atlas is loading.
    const index = Number.isInteger(id) ? id : id === 'tyrant' ? 20 : 21;
    const tile = index * 5 + facingRow(frame.angle, 2);
    const cell = spirits.width / 10;
    stamp(ctx, spirits, tile % 10 * cell, Math.floor(tile / 10) * cell, cell,
      -size * .5, -94 * scale, size, size);
  } else {
    ctx.translate(0, -16 * scale);
    ctx.rotate(Math.atan2(Math.sin(frame.angle) * GROUND_SCALE, Math.abs(Math.cos(frame.angle))));
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(-15, -12);
    ctx.lineTo(-10, 11);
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
    drawPortrait(ctx, base.idx, r);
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

// Four square prop rows, then twelve figures with five bearings and six poses.
const props = new SpriteSheet(new URL('../../art/shrines.webp?v=333', import.meta.url),
  { shared: 'guide', deferred: true, decodeSize: smallScreenSize(960, 2720) });
// Two root beds, the portal's plinth and arch. Fourteen half-height
// cells hold the complete plants sorted by their actual root depth.
const garden = new SpriteSheet(new URL('../../art/garden.webp?v=333', import.meta.url),
  { deferred: true, decodeSize: smallScreenSize(896, 672) });
export function drawGardenBase(ctx, index, size = 1) {
  if (!ready(garden)) return false;
  const tile = garden.width / 4;
  stamp(ctx, garden, index * tile, 0, tile, -128 * size, -152 * size, 256 * size, 256 * size);
  return true;
}

// The top two pixels of each stem hold snow longer than the flurry.
// Half-size stamp for all fourteen rows, prepared once, with no readback.
let snowCaps;
function reedSnow(tile) {
  const sheet = document.createElement('canvas');
  sheet.width = tile * 2;
  sheet.height = tile;
  const c = sheet.getContext('2d');
  if (!c) return null;
  c.drawImage(garden.source, 0, tile, tile * 4, tile * 2, 0, 0, sheet.width, tile);
  c.globalCompositeOperation = 'destination-out';
  c.globalAlpha = .68;
  c.drawImage(garden.source, 0, tile, tile * 4, tile * 2, 0, 2, sheet.width, tile);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = '#e0f4fa';
  c.fillRect(0, 0, sheet.width, tile);
  return sheet;
}

export function drawGardenRow(ctx, palette, row, pack = 0) {
  if (!ready(garden)) return;
  const tile = garden.width / 4;
  const index = palette * 7 + row;
  ctx.drawImage(garden.source, index % 4 * tile, (1 + Math.floor(index / 4) / 2) * tile,
    tile, tile / 2, -128, -80, 256, 128);
  if (pack > 0 && typeof document !== 'undefined') {
    snowCaps ??= reedSnow(tile);
    if (!snowCaps) return;
    ctx.globalAlpha *= pack * .89;
    ctx.drawImage(snowCaps, index % 4 * tile / 2, Math.floor(index / 4) * tile / 4,
      tile / 2, tile / 4, -128, -80, 256, 128);
  }
}

const roots = new SpriteSheet(new URL('../../art/reed-roots.webp?v=333', import.meta.url), { deferred: true });

export function drawRootStage(ctx, growth, size) {
  if (!ready(roots)) return false;
  const tile = roots.width / 5;
  const side = 256 * size;
  const stage = Math.max(0, Math.min(4, growth * 4.5));
  const from = Math.floor(stage);
  const paint = index => stamp(ctx, roots, index * tile, 0, tile, -side / 2, -side / 2 - 24 * size, side, side);
  paint(from);
  // The root geometry is identical between cells. Cross-fade only
  // when new leaves appear. Only mature reeds can conceal a traveller.
  if (from < 4 && stage - from > .72) {
    ctx.save();
    ctx.globalAlpha *= (stage - from - .72) / .28;
    paint(from + 1);
    ctx.restore();
  }
  return true;
}

export function drawProp(ctx, id, size = 1) {
  if (!ready(props)) return false;
  const tile = props.width / 3;
  const side = 256 * size;
  stamp(ctx, props, id % 3 * tile, Math.floor(id / 3) * tile, tile,
    -side * .5, -side * .5 - 24 * size, side, side);
  return true;
}

export function drawSmallFigure(ctx, { row, pose, flip, daily, shoal: fish }) {
  const sheet = daily ? grove : fish ? shoal : props;
  if (!ready(sheet)) return false;
  const tile = sheet.width / (daily ? 16 : fish ? SHOAL_POSES : 12);
  const index = row * 6 + pose;
  const col = daily ? daily.col : fish ? pose : index % 12;
  const line = daily ? daily.row : fish ? row - SHOAL_ROW : 4 + Math.floor(index / 12);
  if (flip) ctx.scale(-1, 1);
  stamp(ctx, sheet, col * tile, line * tile,
    tile, -72, -88, 144, 144);
  if (flip) ctx.scale(-1, 1);
  return true;
}
