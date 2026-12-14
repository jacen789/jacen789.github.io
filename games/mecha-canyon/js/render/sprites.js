import { CANVAS_H, CANVAS_W, DEFAULT_HERO_SKIN } from '../core/constants.js';

const ALLY_PALETTE_OVERRIDE = Object.freeze({
  glow: 'rgba(56, 189, 248, 0.55)',
  spine: 'rgba(56, 189, 248, 0.28)',
  spineCore: 'rgba(186, 230, 253, 0.42)',
});

const ENEMY_PALETTE_OVERRIDE = Object.freeze({
  glow: 'rgba(244, 63, 94, 0.72)',
  spine: 'rgba(225, 29, 72, 0.44)',
  spineCore: 'rgba(253, 164, 175, 0.34)',
});

export const GLOW_STOPS = Object.freeze({
  'blaze-n-a': Object.freeze([[0.12, '#fef08a'], [0.5, '#38bdf8'], [1, 'rgba(239, 68, 68, 0)']]),
  'blaze-u-a': Object.freeze([[0.12, '#ffffff'], [0.5, '#38bdf8'], [1, 'rgba(239, 68, 68, 0)']]),
  'blaze-n-e': Object.freeze([[0.12, '#fef08a'], [0.5, '#f43f5e'], [1, 'rgba(239, 68, 68, 0)']]),
  'blaze-u-e': Object.freeze([[0.12, '#ffffff'], [0.5, '#f43f5e'], [1, 'rgba(239, 68, 68, 0)']]),
  'sniper-flare': Object.freeze([[0, '#ffffff'], [0.32, '#e879f9'], [0.65, '#a855f7'], [1, 'rgba(0,0,0,0)']]),
  'ring-ready': Object.freeze([[0, 'rgba(56, 189, 248, 0.24)'], [0.6, 'rgba(168, 85, 247, 0.14)'], [1, 'rgba(56, 189, 248, 0)']]),
  'portal-cyan': Object.freeze([[0, 'rgba(34, 211, 238, 0.42)'], [0.65, 'rgba(99, 102, 241, 0.14)'], [1, 'rgba(0, 0, 0, 0)']]),
  'portal-magenta': Object.freeze([[0, 'rgba(232, 121, 249, 0.42)'], [0.65, 'rgba(99, 102, 241, 0.14)'], [1, 'rgba(0, 0, 0, 0)']]),
});

export function drawMechaRoleChassis(ctx, r, base, teamRim) {
  const role = base.role || 'mage';
  const skill = base.skill || '';
  const main = base.main || '#38bdf8';
  const light = base.light || '#bae6fd';
  const dark = base.headDark || base.dark || '#0f172a';
  const visor = base.eye || '#fde047';

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Role-specific weapons & wing modules (drawn beneath central cockpit armor)
  if (role === 'marksman') {
    // Long forward railgun / twin crossbow limbs
    if (skill === 'barrage') {
      // Swept repeater crossbow arms
      ctx.fillStyle = dark;
      ctx.strokeStyle = main;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(r * 0.25, -r * 0.32);
      ctx.lineTo(r * 0.68, -r * 1.08);
      ctx.lineTo(r * 0.16, -r * 0.88);
      ctx.lineTo(-r * 0.35, -r * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(r * 0.25, r * 0.32);
      ctx.lineTo(r * 0.68, r * 1.08);
      ctx.lineTo(r * 0.16, r * 0.88);
      ctx.lineTo(-r * 0.35, r * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Bowstring energy cord
      ctx.strokeStyle = light;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(r * 0.56, -r * 0.94);
      ctx.lineTo(r * 0.12, 0);
      ctx.lineTo(r * 0.56, r * 0.94);
      ctx.stroke();
    } else {
      // Precision railgun twin-barrel + optical scope fin
      ctx.fillStyle = dark;
      ctx.strokeStyle = main;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(r * 0.3, -r * 0.24);
      ctx.lineTo(r * 1.48, -r * 0.13);
      ctx.lineTo(r * 1.48, -r * 0.04);
      ctx.lineTo(r * 0.3, -r * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(r * 0.3, r * 0.24);
      ctx.lineTo(r * 1.48, r * 0.13);
      ctx.lineTo(r * 1.48, r * 0.04);
      ctx.lineTo(r * 0.3, r * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing rail core
      ctx.strokeStyle = light;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(r * 0.45, 0);
      ctx.lineTo(r * 1.44, 0);
      ctx.stroke();

      // Sleek rear stabilizer wings
      ctx.fillStyle = main;
      ctx.beginPath();
      ctx.moveTo(-r * 0.15, -r * 0.48);
      ctx.lineTo(-r * 0.88, -r * 0.96);
      ctx.lineTo(-r * 0.72, -r * 0.38);
      ctx.closePath();
      ctx.moveTo(-r * 0.15, r * 0.48);
      ctx.lineTo(-r * 0.88, r * 0.96);
      ctx.lineTo(-r * 0.72, r * 0.38);
      ctx.closePath();
      ctx.fill();
    }
    // Central forward barrel tip
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(r * 1.38, 0);
    ctx.lineTo(r * 0.96, -r * 0.14);
    ctx.lineTo(r * 0.96, r * 0.14);
    ctx.closePath();
    ctx.fill();
  } else if (role === 'warrior') {
    // Heavy broad juggernaut pauldrons + forward crescent energy shield/cleaver prow
    ctx.fillStyle = dark;
    ctx.strokeStyle = main;
    ctx.lineWidth = 2.2;
    // Left & right armored shoulder pauldrons
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.42, dir * r * 0.42);
      ctx.lineTo(r * 0.15, dir * r * 1.06);
      ctx.lineTo(-r * 0.62, dir * r * 0.96);
      ctx.lineTo(-r * 0.88, dir * r * 0.44);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Shoulder bevel highlight
      ctx.strokeStyle = light;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(r * 0.22, dir * r * 0.88);
      ctx.lineTo(-r * 0.46, dir * r * 0.80);
      ctx.stroke();
      ctx.strokeStyle = main;
      ctx.lineWidth = 2.2;
    }
    // Forward heavy energy crescent prow
    ctx.strokeStyle = light;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(r * 0.25, 0, r * 0.96, -0.78, 0.78);
    ctx.stroke();
  } else if (role === 'assassin') {
    // Swept-back twin plasma daggers/blades along flanks
    ctx.fillStyle = light;
    ctx.strokeStyle = main;
    ctx.lineWidth = 1.6;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.85, dir * r * 0.34);
      ctx.lineTo(r * 0.18, dir * r * 0.98);
      ctx.lineTo(-r * 1.06, dir * r * 0.86);
      ctx.lineTo(-r * 0.44, dir * r * 0.44);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Forward sharp nose spike
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(r * 1.32, 0);
    ctx.lineTo(r * 0.56, -r * 0.26);
    ctx.lineTo(r * 0.56, r * 0.26);
    ctx.closePath();
    ctx.fill();
  } else if (role === 'mage') {
    // Floating symmetric crystal rune pylons + forward arcane focus tip
    ctx.fillStyle = light;
    ctx.strokeStyle = main;
    ctx.lineWidth = 1.7;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.36, dir * r * 0.84);
      ctx.lineTo(-r * 0.12, dir * r * 1.14);
      ctx.lineTo(-r * 0.84, dir * r * 0.78);
      ctx.lineTo(-r * 0.32, dir * r * 0.56);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Forward arcane crystal emitter
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = main;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(r * 1.24, 0);
    ctx.lineTo(r * 0.88, -r * 0.22);
    ctx.lineTo(r * 0.72, 0);
    ctx.lineTo(r * 0.88, r * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Support: radiant rear tactical halo arc + twin emitter pods
    ctx.strokeStyle = light;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(-r * 0.12, 0, r * 0.98, Math.PI * 0.56, Math.PI * 1.44);
    ctx.stroke();

    ctx.fillStyle = main;
    ctx.strokeStyle = light;
    ctx.lineWidth = 1.4;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(r * 0.22, dir * r * 0.82, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // 2. Central Armored Mecha Chassis (clean hexagonal-faceted silhouette)
  const hullGrad = ctx.createLinearGradient(-r * 0.8, -r * 0.8, r * 0.9, r * 0.8);
  hullGrad.addColorStop(0, light);
  hullGrad.addColorStop(0.45, main);
  hullGrad.addColorStop(1, dark);
  ctx.fillStyle = hullGrad;

  ctx.beginPath();
  if (role === 'warrior') {
    // Broad armored octagon
    ctx.moveTo(r * 0.96, -r * 0.28);
    ctx.lineTo(r * 0.96, r * 0.28);
    ctx.lineTo(r * 0.42, r * 0.76);
    ctx.lineTo(-r * 0.56, r * 0.74);
    ctx.lineTo(-r * 0.86, r * 0.36);
    ctx.lineTo(-r * 0.86, -r * 0.36);
    ctx.lineTo(-r * 0.56, -r * 0.74);
    ctx.lineTo(r * 0.42, -r * 0.76);
  } else if (role === 'assassin') {
    // Razor delta stealth core
    ctx.moveTo(r * 1.06, 0);
    ctx.lineTo(r * 0.22, -r * 0.64);
    ctx.lineTo(-r * 0.82, -r * 0.48);
    ctx.lineTo(-r * 0.54, 0);
    ctx.lineTo(-r * 0.82, r * 0.48);
    ctx.lineTo(r * 0.22, r * 0.64);
  } else {
    // Sleek faceted mecha diamond-hex hull
    ctx.moveTo(r * 1.02, 0);
    ctx.lineTo(r * 0.38, -r * 0.68);
    ctx.lineTo(-r * 0.54, -r * 0.64);
    ctx.lineTo(-r * 0.82, 0);
    ctx.lineTo(-r * 0.54, r * 0.64);
    ctx.lineTo(r * 0.38, r * 0.68);
  }
  ctx.closePath();
  ctx.fill();

  // Crisp outer team-color armor rim
  ctx.strokeStyle = teamRim;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Inner dark cockpit canopy plate
  ctx.fillStyle = '#09101f';
  ctx.beginPath();
  ctx.moveTo(r * 0.58, 0);
  ctx.lineTo(r * 0.12, -r * 0.38);
  ctx.lineTo(-r * 0.42, -r * 0.32);
  ctx.lineTo(-r * 0.52, 0);
  ctx.lineTo(-r * 0.42, r * 0.32);
  ctx.lineTo(r * 0.12, r * 0.38);
  ctx.closePath();
  ctx.fill();

  // Glowing sci-fi mecha visor slit (replaces snake eyes!)
  ctx.strokeStyle = visor;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(r * 0.16, -r * 0.28);
  ctx.lineTo(r * 0.46, 0);
  ctx.lineTo(r * 0.16, r * 0.28);
  ctx.stroke();

  // Central reactor gem
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-r * 0.16, 0, r * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = light;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.restore();
}

export function drawHeroCrestOnCtx(ctx, r, crest, skin) {
  // Backwards-compatible minimal emblem accent
  if (!crest) return;
  drawMechaRoleChassis(ctx, r, skin || DEFAULT_HERO_SKIN, '#ffffff');
}

export class SpriteAtlas {
  constructor() {
    this.gridCache = null;
    this.starTileFar = null;
    this.starTileNear = null;
    this._segCache = new Map();
    this._headCache = new Map();
    this._glowCache = new Map();
    this._paletteCache = new WeakMap();
  }

  getRelationPalette(skin, relation = 'self') {
    const base = skin || DEFAULT_HERO_SKIN;
    if (relation !== 'ally' && relation !== 'enemy') return base;
    let entry = this._paletteCache.get(base);
    if (!entry) {
      entry = {
        ally: Object.freeze({ ...base, ...ALLY_PALETTE_OVERRIDE }),
        enemy: Object.freeze({ ...base, ...ENEMY_PALETTE_OVERRIDE }),
      };
      this._paletteCache.set(base, entry);
    }
    return relation === 'ally' ? entry.ally : entry.enemy;
  }

  getHeadSprite(skin, relation = 'self') {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const base = skin || DEFAULT_HERO_SKIN;
    const key = `mecha:${base.id || base.main}|${base.role || ''}|${base.skill || ''}|${relation}`;
    let sprite = this._headCache.get(key);
    if (sprite) return sprite;

    const size = 128;
    const half = size * 0.5;
    const r = 24;
    sprite = document.createElement('canvas');
    sprite.width = size;
    sprite.height = size;
    const sctx = sprite.getContext('2d');
    sctx.translate(half, half);

    const teamRim = relation === 'self' ? '#fde047' : relation === 'ally' ? '#38bdf8' : '#f43f5e';
    drawMechaRoleChassis(sctx, r, base, teamRim);

    this._headCache.set(key, sprite);
    return sprite;
  }

  getGlowSprite(key, stops = GLOW_STOPS[key]) {
    if (typeof document === 'undefined' || !document.createElement || !stops) return null;
    let sprite = this._glowCache.get(key);
    if (sprite) return sprite;
    if (this._glowCache.size >= 64) {
      const firstKey = this._glowCache.keys().next().value;
      this._glowCache.delete(firstKey);
    }
    const size = 64;
    const half = size * 0.5;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const sctx = c.getContext('2d');
    const g = sctx.createRadialGradient(half, half, 0, half, half, half);
    for (let i = 0; i < stops.length; i++) {
      g.addColorStop(stops[i][0], stops[i][1]);
    }
    sctx.fillStyle = g;
    sctx.beginPath();
    sctx.arc(half, half, half, 0, Math.PI * 2);
    sctx.fill();
    this._glowCache.set(key, c);
    return c;
  }

  getVignetteSprite(kind = 'lowhp') {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const key = `vig:${kind}`;
    let sprite = this._glowCache.get(key);
    if (sprite) return sprite;
    const w = 320;
    const h = 180;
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

  getSegmentSprite(skin, relation = 'self') {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const pal = this.getRelationPalette(skin, relation);
    const key = `${pal.main}|${pal.light}|${pal.dark}|${relation}`;
    let sprite = this._segCache.get(key);
    if (sprite) return sprite;

    const size = 84;
    const cx = 42;
    const r = 31;
    sprite = document.createElement('canvas');
    sprite.width = size;
    sprite.height = size;
    const sctx = sprite.getContext('2d');
    sctx.translate(cx, cx);

    if (relation === 'enemy') {
      sctx.fillStyle = '#ffe4e6';
      sctx.strokeStyle = '#f43f5e';
      sctx.lineWidth = 1.5;
      for (let k = 0; k < 4; k++) {
        const a = Math.PI * 0.25 + (Math.PI * 0.5) * k;
        sctx.save();
        sctx.rotate(a);
        sctx.beginPath();
        sctx.moveTo(r + 7, 0);
        sctx.lineTo(r - 3, -5.2);
        sctx.lineTo(r - 3, 5.2);
        sctx.closePath();
        sctx.fill();
        sctx.stroke();
        sctx.restore();
      }
    }

    const grad = sctx.createRadialGradient(-r * 0.32, -r * 0.34, r * 0.08, 0, 0, r * 1.06);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.28, pal.light);
    grad.addColorStop(0.66, pal.main);
    grad.addColorStop(1, pal.dark);
    sctx.fillStyle = grad;
    sctx.beginPath();
    sctx.arc(0, 0, r, 0, Math.PI * 2);
    sctx.fill();

    sctx.strokeStyle = relation === 'self'
      ? '#fde047'
      : relation === 'ally'
        ? 'rgba(125, 211, 252, 0.92)'
        : '#f43f5e';
    sctx.lineWidth = relation === 'enemy' ? 5.8 : 4.6;
    sctx.stroke();

    sctx.strokeStyle = relation === 'enemy' ? 'rgba(255, 228, 230, 0.72)' : 'rgba(255, 255, 255, 0.68)';
    sctx.lineWidth = 2.2;
    sctx.lineCap = 'round';
    sctx.beginPath();
    sctx.arc(0, 0, r * 0.74, Math.PI * 1.12, Math.PI * 1.48);
    sctx.stroke();

    this._segCache.set(key, sprite);
    return sprite;
  }

  initBackground(physW, physH, scaleX, scaleY) {
    if (typeof document === 'undefined' || !document.createElement) return;
    const c = document.createElement('canvas');
    c.width = physW || CANVAS_W;
    c.height = physH || CANVAS_H;
    const gctx = c.getContext('2d');
    gctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    gctx.imageSmoothingEnabled = true;
    gctx.imageSmoothingQuality = 'high';

    const bg = gctx.createRadialGradient(
      CANVAS_W * 0.5,
      CANVAS_H * 0.48,
      30,
      CANVAS_W * 0.5,
      CANVAS_H * 0.5,
      CANVAS_W * 0.72
    );
    bg.addColorStop(0, '#0d1526');
    bg.addColorStop(0.55, '#090f1d');
    bg.addColorStop(1, '#050810');
    gctx.fillStyle = bg;
    gctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const neb1 = gctx.createRadialGradient(CANVAS_W * 0.8, CANVAS_H * 0.2, 20, CANVAS_W * 0.8, CANVAS_H * 0.2, 520);
    neb1.addColorStop(0, 'rgba(56, 189, 248, 0.045)');
    neb1.addColorStop(0.5, 'rgba(14, 116, 144, 0.018)');
    neb1.addColorStop(1, 'rgba(0, 0, 0, 0)');
    gctx.fillStyle = neb1;
    gctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const neb2 = gctx.createRadialGradient(CANVAS_W * 0.18, CANVAS_H * 0.82, 20, CANVAS_W * 0.18, CANVAS_H * 0.82, 480);
    neb2.addColorStop(0, 'rgba(168, 85, 247, 0.04)');
    neb2.addColorStop(0.5, 'rgba(99, 102, 241, 0.015)');
    neb2.addColorStop(1, 'rgba(0, 0, 0, 0)');
    gctx.fillStyle = neb2;
    gctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    this.gridCache = c;

    if (!this.starTileFar || !this.starTileNear) {
      let seed = 1337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      const buildStarTile = (size, count, tintChoices, minR, maxR, minA, maxA) => {
        const tile = document.createElement('canvas');
        tile.width = size;
        tile.height = size;
        const sctx = tile.getContext('2d');
        for (let i = 0; i < count; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const r = minR + rand() * (maxR - minR);
          const a = (minA + rand() * (maxA - minA)).toFixed(3);
          const rgb = tintChoices[i % tintChoices.length];
          sctx.fillStyle = `rgba(${rgb}, ${a})`;
          sctx.beginPath();
          sctx.arc(x, y, r, 0, Math.PI * 2);
          sctx.fill();
        }
        return tile;
      };
      this.starTileFar = buildStarTile(600, 22, ['148, 163, 184', '186, 230, 253'], 0.6, 1.2, 0.05, 0.12);
      this.starTileNear = buildStarTile(680, 14, ['186, 230, 253', '224, 242, 254'], 0.8, 1.5, 0.07, 0.16);
    }
  }
}
