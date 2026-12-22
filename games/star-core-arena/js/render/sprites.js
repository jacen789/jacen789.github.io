import { roundedRect } from '../../../../shared/canvas-path.js';
import { ARENA_OBSTACLES, CANVAS_H, CANVAS_W, DEFAULT_HERO_SKIN, WORLD_H, WORLD_W } from '../core/constants.js';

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
  'sniper-flare': Object.freeze([[0, '#ffffff'], [0.35, '#bae6fd'], [0.68, '#38bdf8'], [1, 'rgba(0,0,0,0)']]),
  'ring-ready': Object.freeze([[0, 'rgba(56, 189, 248, 0.24)'], [0.6, 'rgba(245, 158, 11, 0.12)'], [1, 'rgba(56, 189, 248, 0)']]),
  'portal-cyan': Object.freeze([[0, 'rgba(34, 211, 238, 0.42)'], [0.65, 'rgba(56, 189, 248, 0.14)'], [1, 'rgba(0, 0, 0, 0)']]),
  'portal-magenta': Object.freeze([[0, 'rgba(245, 158, 11, 0.42)'], [0.65, 'rgba(251, 191, 36, 0.14)'], [1, 'rgba(0, 0, 0, 0)']]),
  'portal-amber': Object.freeze([[0, 'rgba(245, 158, 11, 0.42)'], [0.65, 'rgba(251, 191, 36, 0.14)'], [1, 'rgba(0, 0, 0, 0)']]),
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

  // 1. Unique per-hero weapons & orbital wings beneath central chassis
  if (skill === 'barrage') {
    // Windstorm Ranger: swept compound bow limbs + bowstring + triple quiver fins
    ctx.fillStyle = dark;
    ctx.strokeStyle = main;
    ctx.lineWidth = 2.0;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.28, dir * r * 0.32);
      ctx.lineTo(r * 0.68, dir * r * 1.12);
      ctx.lineTo(r * 0.14, dir * r * 0.90);
      ctx.lineTo(-r * 0.40, dir * r * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.strokeStyle = light;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(r * 0.56, -r * 0.96);
    ctx.lineTo(r * 0.08, 0);
    ctx.lineTo(r * 0.56, r * 0.96);
    ctx.stroke();
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(r * 1.32, 0);
    ctx.lineTo(r * 0.88, -r * 0.18);
    ctx.lineTo(r * 0.88, r * 0.18);
    ctx.closePath();
    ctx.fill();
  } else if (skill === 'sniper' || role === 'marksman') {
    // Precision Railgunner: extended twin-rail barrels + scope sensor + swept tail stabilizers
    ctx.fillStyle = dark;
    ctx.strokeStyle = main;
    ctx.lineWidth = 1.8;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.30, dir * r * 0.24);
      ctx.lineTo(r * 1.50, dir * r * 0.14);
      ctx.lineTo(r * 1.50, dir * r * 0.04);
      ctx.lineTo(r * 0.30, dir * r * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.strokeStyle = light;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(r * 0.45, 0);
    ctx.lineTo(r * 1.46, 0);
    ctx.stroke();
    ctx.fillStyle = main;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.15, dir * r * 0.48);
      ctx.lineTo(-r * 0.88, dir * r * 0.96);
      ctx.lineTo(-r * 0.72, dir * r * 0.38);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(r * 1.44, 0, r * 0.10, 0, Math.PI * 2);
    ctx.fill();
  } else if (skill === 'shield') {
    // Vanguard Aegis: heavy twin fortress tower shields + golden crescent prow
    ctx.fillStyle = dark;
    ctx.strokeStyle = main;
    ctx.lineWidth = 2.2;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.56, dir * r * 0.44);
      ctx.lineTo(r * 0.42, dir * r * 1.08);
      ctx.lineTo(-r * 0.58, dir * r * 1.04);
      ctx.lineTo(-r * 0.84, dir * r * 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = light;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(r * 0.36, dir * r * 0.90);
      ctx.lineTo(-r * 0.48, dir * r * 0.88);
      ctx.stroke();
      ctx.strokeStyle = main;
      ctx.lineWidth = 2.2;
    }
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(r * 0.24, 0, r * 0.98, -0.82, 0.82);
    ctx.stroke();
  } else if (skill === 'pulse') {
    // Seismic Juggernaut: wide flanking shock pistons + reinforced front ramming bar
    ctx.fillStyle = dark;
    ctx.strokeStyle = main;
    ctx.lineWidth = 2.2;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.rect(-r * 0.46, dir * r * 0.56 - (dir > 0 ? 0 : r * 0.44), r * 0.88, r * 0.44);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = light;
      ctx.beginPath();
      ctx.arc(r * 0.02, dir * r * 0.78, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = dark;
    }
    ctx.strokeStyle = light;
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(r * 0.78, -r * 0.56);
    ctx.lineTo(r * 1.04, -r * 0.24);
    ctx.lineTo(r * 1.04, r * 0.24);
    ctx.lineTo(r * 0.78, r * 0.56);
    ctx.stroke();
  } else if (skill === 'frenzy' || role === 'warrior') {
    // Overdrive Berserker: forward twin plasma scythes + dual afterburner nozzles
    ctx.fillStyle = dark;
    ctx.strokeStyle = main;
    ctx.lineWidth = 2.1;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 1.18, dir * r * 0.28);
      ctx.lineTo(r * 0.34, dir * r * 1.02);
      ctx.lineTo(-r * 0.38, dir * r * 0.72);
      ctx.lineTo(r * 0.22, dir * r * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#fde047';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, dir * r * 0.26);
      ctx.lineTo(-r * 1.06, dir * r * 0.38);
      ctx.lineTo(-r * 0.84, dir * r * 0.54);
      ctx.closePath();
      ctx.fill();
    }
  } else if (skill === 'decoy') {
    // Holo Phantom: tri-shard mirror emitters + sharp asymmetric stealth fins
    ctx.fillStyle = dark;
    ctx.strokeStyle = light;
    ctx.lineWidth = 1.6;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.64, dir * r * 0.28);
      ctx.lineTo(r * 0.04, dir * r * 1.06);
      ctx.lineTo(-r * 0.32, dir * r * 0.70);
      ctx.lineTo(-r * 0.96, dir * r * 0.92);
      ctx.lineTo(-r * 0.42, dir * r * 0.36);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(r * 1.36, 0);
    ctx.lineTo(r * 0.68, -r * 0.22);
    ctx.lineTo(r * 0.80, 0);
    ctx.lineTo(r * 0.68, r * 0.22);
    ctx.closePath();
    ctx.fill();
  } else if (skill === 'ghost' || role === 'assassin') {
    // Emerald Nightblade: swept twin phase daggers along flanks + needle nose spike
    ctx.fillStyle = light;
    ctx.strokeStyle = main;
    ctx.lineWidth = 1.6;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.86, dir * r * 0.34);
      ctx.lineTo(r * 0.18, dir * r * 0.98);
      ctx.lineTo(-r * 1.08, dir * r * 0.84);
      ctx.lineTo(-r * 0.44, dir * r * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(r * 1.34, 0);
    ctx.lineTo(r * 0.56, -r * 0.26);
    ctx.lineTo(r * 0.56, r * 0.26);
    ctx.closePath();
    ctx.fill();
  } else if (skill === 'blaze') {
    // Ignis Core: heavy twin thermal furnace cannons + magma prow
    ctx.fillStyle = dark;
    ctx.strokeStyle = main;
    ctx.lineWidth = 1.9;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.72, dir * r * 0.52);
      ctx.lineTo(r * 0.72, dir * r * 0.92);
      ctx.lineTo(-r * 0.72, dir * r * 0.96);
      ctx.lineTo(-r * 0.72, dir * r * 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(r * 0.74, dir * r * 0.72, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = dark;
    }
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(r * 1.24, 0);
    ctx.lineTo(r * 0.78, -r * 0.30);
    ctx.lineTo(r * 0.78, r * 0.30);
    ctx.closePath();
    ctx.fill();
  } else if (role === 'mage') {
    // Glacial Sovereign (frost): 6 orbital cryo-prism petals + front ice spear emitter
    ctx.fillStyle = light;
    ctx.strokeStyle = main;
    ctx.lineWidth = 1.6;
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI * 2 * k) / 6 + Math.PI / 6;
      const px = Math.cos(a) * r * 0.94;
      const py = Math.sin(a) * r * 0.94;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(r * 0.24, 0);
      ctx.lineTo(-r * 0.10, -r * 0.14);
      ctx.lineTo(-r * 0.18, 0);
      ctx.lineTo(-r * 0.10, r * 0.14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(r * 1.26, 0);
    ctx.lineTo(r * 0.84, -r * 0.22);
    ctx.lineTo(r * 0.70, 0);
    ctx.lineTo(r * 0.84, r * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Solar Support (greed): golden rear solar halo arc + twin radiant orbital relays
    ctx.strokeStyle = light;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(-r * 0.12, 0, r * 1.0, Math.PI * 0.54, Math.PI * 1.46);
    ctx.stroke();
    ctx.fillStyle = main;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(r * 0.24, dir * r * 0.84, r * 0.24, 0, Math.PI * 2);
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
    ctx.moveTo(r * 0.96, -r * 0.28);
    ctx.lineTo(r * 0.96, r * 0.28);
    ctx.lineTo(r * 0.42, r * 0.76);
    ctx.lineTo(-r * 0.56, r * 0.74);
    ctx.lineTo(-r * 0.86, r * 0.36);
    ctx.lineTo(-r * 0.86, -r * 0.36);
    ctx.lineTo(-r * 0.56, -r * 0.74);
    ctx.lineTo(r * 0.42, -r * 0.76);
  } else if (role === 'assassin') {
    ctx.moveTo(r * 1.06, 0);
    ctx.lineTo(r * 0.22, -r * 0.64);
    ctx.lineTo(-r * 0.82, -r * 0.48);
    ctx.lineTo(-r * 0.54, 0);
    ctx.lineTo(-r * 0.82, r * 0.48);
    ctx.lineTo(r * 0.22, r * 0.64);
  } else {
    ctx.moveTo(r * 1.02, 0);
    ctx.lineTo(r * 0.38, -r * 0.68);
    ctx.lineTo(-r * 0.54, -r * 0.64);
    ctx.lineTo(-r * 0.82, 0);
    ctx.lineTo(-r * 0.54, r * 0.64);
    ctx.lineTo(r * 0.38, r * 0.68);
  }
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = teamRim;
  ctx.lineWidth = 2.2;
  ctx.stroke();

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

  ctx.strokeStyle = visor;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(r * 0.16, -r * 0.28);
  ctx.lineTo(r * 0.46, 0);
  ctx.lineTo(r * 0.16, r * 0.28);
  ctx.stroke();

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
  if (!crest) return;
  drawMechaRoleChassis(ctx, r, skin || DEFAULT_HERO_SKIN, '#ffffff');
}

export class SpriteAtlas {
  constructor() {
    this.gridCache = null;
    this.arenaDeckCache = null;
    this.arenaDeckHasStaticWalls = false;
    this.starTileFar = null;
    this.starTileNear = null;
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

  getVignetteCanvas(kind = 'lowhp') {
    return this.getVignetteSprite(kind);
  }

  initBackground(physW, physH, scaleX, scaleY, logicalW = CANVAS_W, logicalH = CANVAS_H) {
    if (typeof document === 'undefined' || !document.createElement) return;
    const lw = logicalW || CANVAS_W;
    const lh = logicalH || CANVAS_H;
    const c = document.createElement('canvas');
    c.width = physW || lw;
    c.height = physH || lh;
    const gctx = c.getContext('2d');
    gctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    gctx.imageSmoothingEnabled = true;
    gctx.imageSmoothingQuality = 'high';

    const bg = gctx.createRadialGradient(
      lw * 0.5,
      lh * 0.48,
      30,
      lw * 0.5,
      lh * 0.5,
      Math.max(lw, lh) * 0.74
    );
    bg.addColorStop(0, '#0d1522');
    bg.addColorStop(0.55, '#080e18');
    bg.addColorStop(1, '#04070d');
    gctx.fillStyle = bg;
    gctx.fillRect(0, 0, lw, lh);

    const neb1 = gctx.createRadialGradient(lw * 0.82, lh * 0.2, 20, lw * 0.82, lh * 0.2, 520);
    neb1.addColorStop(0, 'rgba(56, 189, 248, 0.042)');
    neb1.addColorStop(0.5, 'rgba(14, 116, 144, 0.015)');
    neb1.addColorStop(1, 'rgba(0, 0, 0, 0)');
    gctx.fillStyle = neb1;
    gctx.fillRect(0, 0, lw, lh);

    const neb2 = gctx.createRadialGradient(lw * 0.16, lh * 0.82, 20, lw * 0.16, lh * 0.82, 480);
    neb2.addColorStop(0, 'rgba(226, 168, 75, 0.036)');
    neb2.addColorStop(0.5, 'rgba(180, 120, 40, 0.014)');
    neb2.addColorStop(1, 'rgba(0, 0, 0, 0)');
    gctx.fillStyle = neb2;
    gctx.fillRect(0, 0, lw, lh);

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

  getArenaDeckCache() {
    if (this.arenaDeckCache) return this.arenaDeckCache;
    if (typeof document === 'undefined' || !document.createElement) return null;
    const S = 0.5;
    const W = Math.round(WORLD_W * S);
    const H = Math.round(WORLD_H * S);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    if (!g) return null;
    g.scale(S, S);

    // Base deep titanium deck gradient
    const baseGrad = g.createLinearGradient(0, WORLD_H, WORLD_W, 0);
    baseGrad.addColorStop(0, '#070f1c');
    baseGrad.addColorStop(0.5, '#09111e');
    baseGrad.addColorStop(1, '#100c18');
    g.fillStyle = baseGrad;
    g.fillRect(0, 0, WORLD_W, WORLD_H);

    // Subtle territory faction deck washes (Zero purple)
    g.fillStyle = 'rgba(14, 165, 233, 0.032)';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, WORLD_H);
    g.lineTo(WORLD_W, WORLD_H);
    g.closePath();
    g.fill();

    g.fillStyle = 'rgba(244, 63, 94, 0.030)';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(WORLD_W, 0);
    g.lineTo(WORLD_W, WORLD_H);
    g.closePath();
    g.fill();

    // Bake beveled floor plates and service lights into the static terrain texture.
    const pitch = 140;
    const plate = g.createLinearGradient(0, 0, pitch, pitch);
    plate.addColorStop(0, '#ffffff0b');
    plate.addColorStop(.78, '#94cfff04');
    plate.addColorStop(1, '#00000022');
    for (let x = 0; x < WORLD_W; x += pitch) {
      for (let y = 0; y < WORLD_H; y += pitch) {
        g.save();
        g.translate(x, y);
        g.fillStyle = plate;
        g.strokeStyle = '#abc9da14';
        g.lineWidth = 2;
        g.beginPath();
        roundedRect(g, 2, 2, pitch - 4, pitch - 4, 12);
        g.fill();
        g.stroke();
        g.fillStyle = x + y >= WORLD_W ? '#60caff42' : '#ff8a9036';
        for (let i = 0; i < 3; i++) g.fillRect(14 + 8 * i, 12, 5, 3);
        g.restore();
      }
    }

    // Armored Canyon Lanes: outer rail trim + titanium deck core
    const strokeLanes = (width, color) => {
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(200, WORLD_H - 200);
      g.lineTo(200, 200);
      g.lineTo(WORLD_W - 200, 200);
      g.moveTo(200, WORLD_H - 200);
      g.lineTo(WORLD_W - 200, WORLD_H - 200);
      g.lineTo(WORLD_W - 200, 200);
      g.moveTo(200, WORLD_H - 200);
      g.lineTo(WORLD_W - 200, 200);
      g.stroke();
    };
    strokeLanes(130, '#020917aa');
    strokeLanes(124, '#5f8ba488');
    strokeLanes(119, '#13243b');
    strokeLanes(112, 'rgba(30, 41, 59, 0.56)');
    strokeLanes(86, 'rgba(148, 163, 184, 0.06)');
    g.setLineDash([35, 65]);
    strokeLanes(5, '#82bad755');
    g.setLineDash([]);

    // Mid lane dashed brass centerline
    g.strokeStyle = 'rgba(226, 168, 75, 0.16)';
    g.lineWidth = 3;
    g.setLineDash([28, 24]);
    g.beginPath();
    g.moveTo(260, WORLD_H - 260);
    g.lineTo(WORLD_W - 260, 260);
    g.stroke();
    g.setLineDash([]);

    // River terraced embankment + glowing cryo-channel
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(15, 23, 42, 0.72)';
    g.lineWidth = 176;
    g.beginPath();
    g.moveTo(120, 120);
    g.lineTo(WORLD_W - 120, WORLD_H - 120);
    g.stroke();

    g.strokeStyle = 'rgba(14, 116, 144, 0.22)';
    g.lineWidth = 148;
    g.beginPath();
    g.moveTo(120, 120);
    g.lineTo(WORLD_W - 120, WORLD_H - 120);
    g.stroke();

    // Central Octagonal Astrolabe Emblem
    const midX = WORLD_W * 0.5;
    const midY = WORLD_H * 0.5;
    g.fillStyle = 'rgba(12, 20, 36, 0.72)';
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (Math.PI * 2 * i) / 8;
      const px = midX + Math.cos(a) * 175;
      const py = midY + Math.sin(a) * 175;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(226, 168, 75, 0.30)';
    g.lineWidth = 3;
    g.stroke();

    // Pit geometric anchor rings for River Bosses & Buffs
    const pits = [
      [720, 720, 118, 'rgba(245, 158, 11, 0.16)'],
      [2080, 2080, 124, 'rgba(34, 211, 238, 0.16)'],
      [720, 1320, 74, 'rgba(56, 189, 248, 0.12)'],
      [2080, 1480, 74, 'rgba(56, 189, 248, 0.12)'],
      [1480, 2080, 74, 'rgba(239, 68, 68, 0.12)'],
      [1320, 720, 74, 'rgba(239, 68, 68, 0.12)'],
    ];
    for (const [px, py, pr, col] of pits) {
      g.strokeStyle = col;
      g.lineWidth = 2.4;
      g.beginPath();
      g.arc(px, py, pr, 0, Math.PI * 2);
      g.stroke();
    }

    // Bake the 14 static capsule walls into arenaDeckCache so runtime drawObstacles needs zero strokes
    if (Array.isArray(ARENA_OBSTACLES) && ARENA_OBSTACLES.length > 0) {
      g.save();
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
        const obs = ARENA_OBSTACLES[i];
        if (!obs) continue;
        const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
        const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
        const x2 = Number.isFinite(obs.x2) ? obs.x2 : x1;
        const y2 = Number.isFinite(obs.y2) ? obs.y2 : y1;
        const r = obs.r || 32;

        g.strokeStyle = 'rgba(2, 5, 12, 0.62)';
        g.lineWidth = r * 2.08;
        g.beginPath();
        g.moveTo(x1 + 5, y1 + 8);
        g.lineTo(x2 + 5, y2 + 8);
        g.stroke();

        g.strokeStyle = 'rgba(148, 197, 255, 0.26)';
        g.lineWidth = r * 2.02;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();

        g.strokeStyle = '#64748b';
        g.lineWidth = r * 1.94;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();

        g.strokeStyle = '#1e293b';
        g.lineWidth = r * 1.68;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();

        g.strokeStyle = '#0f172a';
        g.lineWidth = r * 1.06;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();

        g.strokeStyle = 'rgba(226, 168, 75, 0.54)';
        g.lineWidth = 2.6;
        g.setLineDash([14, 12]);
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();
        g.setLineDash([]);

        g.fillStyle = 'rgba(226, 168, 75, 0.82)';
        g.beginPath();
        g.arc(x1, y1, 3.4, 0, Math.PI * 2);
        g.arc(x2, y2, 3.4, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
      this.arenaDeckHasStaticWalls = true;
    }

    this.arenaDeckCache = c;
    return c;
  }
}
