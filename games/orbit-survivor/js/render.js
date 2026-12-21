/**
 * 《星环幸存者 · ORBIT SURVIVOR》纯 Canvas 2D 渲染器
 * - 仅消费仿真快照（零循环依赖，不导入 engine.js）
 * - 无限视差星域网格、钛金战机剪影、六大武器炫光轨、几何敌群与首领、磁吸 XP 晶流、浮动摇杆
 */
import { roundedRect } from '../../../shared/canvas-path.js';
import { hashCoords as hash2d } from '../../../shared/rng.js';
import { watchReducedMotion } from '../../../shared/app-kit.js';

const STAR_LAYERS = [
  { tile: 420, parallax: 0.16, count: 28, size: 1.2, alpha: 0.34, color: '#cbd5e1' },
  { tile: 340, parallax: 0.34, count: 20, size: 1.7, alpha: 0.42, color: '#7dd3fc' },
  { tile: 280, parallax: 0.56, count: 12, size: 2.1, alpha: 0.36, color: '#f5c97a' },
];

function posMod(v, m) {
  return ((v % m) + m) % m;
}

export class SurvivorRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d', { alpha: false }) : null;
    this.width = 800;
    this.height = 600;
    this.dpr = 1;
    this.idleClock = 0;
    this.camX = 0;
    this.camY = 0;
    this.reducedMotion = false;
    this._unwatchReducedMotion = watchReducedMotion((reduced) => {
      this.reducedMotion = Boolean(reduced);
    });
    this.starSeeds = STAR_LAYERS.map((layer, idx) => {
      const pts = [];
      for (let i = 0; i < layer.count; i++) {
        pts.push({
          x: hash2d(i + 1, idx + 3, 19) * layer.tile,
          y: hash2d(i + 17, idx + 7, 41) * layer.tile,
          twinkle: hash2d(i + 29, idx + 11, 73) * Math.PI * 2,
        });
      }
      return pts;
    });
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  resize(width, height, dpr = 1) {
    const w = Math.max(320, Math.floor(width));
    const h = Math.max(320, Math.floor(height));
    const ratio = Math.min(Math.max(1, dpr), 2);
    if (this.width === w && this.height === h && this.dpr === ratio) return;
    this.width = w;
    this.height = h;
    this.dpr = ratio;
    if (this.canvas) {
      this.canvas.width = Math.floor(w * ratio);
      this.canvas.height = Math.floor(h * ratio);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
  }

  render(snapshot, dt = 1 / 60, stickVisual = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.idleClock += dt;

    const w = this.width;
    const h = this.height;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Smooth camera tracking (with subtle drift on title screen unless reduced motion)
    const isTitle = !snapshot || snapshot.state === 'title';
    if (isTitle) {
      if (!this.reducedMotion) {
        this.camX = this.idleClock * 26;
        this.camY = this.idleClock * 14;
      }
    } else {
      const leadX = snapshot.player.vx * 0.08;
      const leadY = snapshot.player.vy * 0.08;
      const targetX = snapshot.player.x + leadX;
      const targetY = snapshot.player.y + leadY;
      const follow = 1 - Math.exp(-10 * dt);
      this.camX += (targetX - this.camX) * follow;
      this.camY += (targetY - this.camY) * follow;
    }

    let shakeX = 0;
    let shakeY = 0;
    if (!this.reducedMotion && snapshot && snapshot.shake > 0.1) {
      const mag = snapshot.shake;
      shakeX = Math.sin(this.idleClock * 63.7) * mag;
      shakeY = Math.cos(this.idleClock * 51.3) * mag;
    }

    const viewCamX = this.camX + shakeX;
    const viewCamY = this.camY + shakeY;

    // 1. Deep dark titanium backdrop & parallax grid
    this._drawBackdrop(ctx, w, h, viewCamX, viewCamY);

    if (isTitle) {
      this._drawTitlePreviewShip(ctx, w, h);
      return;
    }

    // 2. World-space render pass
    ctx.save();
    ctx.translate(w * 0.5 - viewCamX, h * 0.5 - viewCamY);

    const viewBounds = {
      left: viewCamX - w * 0.5 - 90,
      right: viewCamX + w * 0.5 + 90,
      top: viewCamY - h * 0.5 - 90,
      bottom: viewCamY + h * 0.5 + 90,
    };

    // Floor layer: Plasma pillars, orbital lance reticles, nova shockwaves
    this._drawPlasmaPillars(ctx, snapshot.plasmaPillars);
    this._drawLanceTelegraphs(ctx, snapshot.lanceStrikes);
    this._drawNovaRings(ctx, snapshot.novaRings);
    this._drawMagnetField(ctx, snapshot.player);

    // Pickups, XP gems & Golden Supply Chests
    this._drawGems(ctx, snapshot.gems, viewBounds);
    this._drawPickups(ctx, snapshot.pickups, viewBounds);
    this._drawChests(ctx, snapshot.chests, viewBounds);

    // Enemies & Bosses
    this._drawEnemies(ctx, snapshot.enemies, viewBounds);
    this._drawEnemyBullets(ctx, snapshot.enemyBullets, viewBounds);

    // Weapons: Blade ring + corona, Drones, Bolts, Missiles
    this._drawBlades(ctx, snapshot.player, snapshot.blades, snapshot.bladesEvolved);
    this._drawDrones(ctx, snapshot.drones);
    this._drawBolts(ctx, snapshot.bolts);
    this._drawMissiles(ctx, snapshot.missiles);

    // Player Pilot Ship
    this._drawPlayerShip(ctx, snapshot.player, snapshot.ship, snapshot.levelUpFlash);

    // Overhead weapon flashes: Chain lightning, Orbital Lance beams, Particles, Damage numbers
    this._drawLightningArcs(ctx, snapshot.lightningArcs);
    this._drawLanceBeams(ctx, snapshot.lanceStrikes, viewCamY - h * 0.55);
    this._drawParticles(ctx, snapshot.particles);
    this._drawDamageNumbers(ctx, snapshot.damageNumbers);

    ctx.restore();

    // 3. Screen-space tactical overlays: offscreen boss/chest arrows, damage vignette, virtual joystick
    this._drawOffscreenIndicators(ctx, w, h, viewCamX, viewCamY, snapshot);
    this._drawDamageVignette(ctx, w, h, snapshot.damageFlash, snapshot.damageDirAngle);
    if (stickVisual && stickVisual.active) {
      this._drawVirtualStick(ctx, stickVisual);
    }
  }

  _drawBackdrop(ctx, w, h, camX, camY) {
    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, w, h);

    // Subtle atmospheric radial depth glow
    const rad = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    rad.addColorStop(0, 'rgba(17, 24, 36, 0.72)');
    rad.addColorStop(0.6, 'rgba(10, 16, 28, 0.35)');
    rad.addColorStop(1, 'rgba(7, 11, 18, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    // Precision infinite orbital grid
    const gridSize = 96;
    const offX = -posMod(camX - w * 0.5, gridSize);
    const offY = -posMod(camY - h * 0.5, gridSize);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.055)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = offX; x <= w; x += gridSize) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = offY; y <= h; y += gridSize) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    // Subtle titanium crosshair ticks at every 2nd grid intersection
    const major = gridSize * 2;
    const mOffX = -posMod(camX - w * 0.5, major);
    const mOffY = -posMod(camY - h * 0.5, major);
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.12)';
    ctx.beginPath();
    for (let x = mOffX; x <= w; x += major) {
      for (let y = mOffY; y <= h; y += major) {
        ctx.moveTo(x - 4, y + 0.5);
        ctx.lineTo(x + 5, y + 0.5);
        ctx.moveTo(x + 0.5, y - 4);
        ctx.lineTo(x + 0.5, y + 5);
      }
    }
    ctx.stroke();

    // Multi-layer parallax starfield
    for (let l = 0; l < STAR_LAYERS.length; l++) {
      const layer = STAR_LAYERS[l];
      const seeds = this.starSeeds[l];
      const ox = posMod(camX * layer.parallax, layer.tile);
      const oy = posMod(camY * layer.parallax, layer.tile);
      ctx.fillStyle = layer.color;

      for (let i = 0; i < seeds.length; i++) {
        const s = seeds[i];
        const pulse = this.reducedMotion ? 0.82 : (0.72 + 0.28 * Math.sin(this.idleClock * 2.1 + s.twinkle));
        ctx.globalAlpha = layer.alpha * pulse;
        for (let tx = -layer.tile; tx < w + layer.tile; tx += layer.tile) {
          const sx = tx + s.x - ox;
          if (sx < -4 || sx > w + 4) continue;
          for (let ty = -layer.tile; ty < h + layer.tile; ty += layer.tile) {
            const sy = ty + s.y - oy;
            if (sy < -4 || sy > h + 4) continue;
            ctx.fillRect(sx, sy, layer.size, layer.size);
          }
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  _drawTitlePreviewShip(ctx, w, h) {
    // Subtle decorative orbital saw ring rotating gently behind title modal
    const cx = w * 0.5;
    const cy = h * 0.5;
    const ringR = Math.min(w, h) * 0.36;
    ctx.save();
    ctx.translate(cx, cy);
    if (!this.reducedMotion) ctx.rotate(this.idleClock * 0.22);
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.12)';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
    ctx.beginPath();
    ctx.arc(0, 0, ringR * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawMagnetField(ctx, player) {
    ctx.save();
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.08)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.magnetRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawPlasmaPillars(ctx, pillars) {
    for (let i = 0; i < pillars.length; i++) {
      const p = pillars[i];
      const fade = Math.min(1, p.life / 0.55);
      const pulse = this.reducedMotion ? 0.94 : (0.88 + 0.12 * Math.sin(this.idleClock * 16 + i));
      const r = p.radius * pulse;

      ctx.save();
      const grad = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, r);
      grad.addColorStop(0, `rgba(253, 230, 138, ${0.42 * fade})`);
      grad.addColorStop(0.55, `rgba(56, 189, 248, ${0.26 * fade})`);
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(245, 201, 122, ${0.65 * fade})`;
      ctx.lineWidth = 2;
      const startAng = this.reducedMotion ? 0 : this.idleClock * 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.76, startAng, startAng + Math.PI * 1.4);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawLanceTelegraphs(ctx, strikes) {
    for (let i = 0; i < strikes.length; i++) {
      const s = strikes[i];
      if (s.fired) continue;
      const t = 1 - s.telegraph / s.maxTelegraph;
      ctx.save();
      ctx.strokeStyle = s.evolved ? 'rgba(253, 230, 138, 0.72)' : 'rgba(56, 189, 248, 0.68)';
      ctx.fillStyle = s.evolved ? 'rgba(226, 168, 75, 0.12)' : 'rgba(56, 189, 248, 0.1)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Contracting lock-on inner ring
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(6, s.radius * (1 - t * 0.85)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawLanceBeams(ctx, strikes, topY) {
    for (let i = 0; i < strikes.length; i++) {
      const s = strikes[i];
      if (!s.fired) continue;
      const alpha = Math.max(0, s.beamLife / s.maxBeamLife);
      const beamW = s.radius * (0.42 + alpha * 0.48);

      ctx.save();
      // Sky-to-ground orbital plasma column
      const grad = ctx.createLinearGradient(s.x - beamW, s.y, s.x + beamW, s.y);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      grad.addColorStop(0.28, s.evolved ? `rgba(226, 168, 75, ${0.62 * alpha})` : `rgba(56, 189, 248, ${0.58 * alpha})`);
      grad.addColorStop(0.5, `rgba(248, 250, 252, ${0.95 * alpha})`);
      grad.addColorStop(0.72, s.evolved ? `rgba(226, 168, 75, ${0.62 * alpha})` : `rgba(56, 189, 248, ${0.58 * alpha})`);
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');

      ctx.fillStyle = grad;
      ctx.fillRect(s.x - beamW, topY - 120, beamW * 2, s.y - topY + 120);

      // Impact crater flash ring
      const impactGrad = ctx.createRadialGradient(s.x, s.y, 4, s.x, s.y, s.radius * 1.15);
      impactGrad.addColorStop(0, `rgba(255, 255, 255, ${0.88 * alpha})`);
      impactGrad.addColorStop(0.5, s.evolved ? `rgba(226, 168, 75, ${0.55 * alpha})` : `rgba(56, 189, 248, ${0.5 * alpha})`);
      impactGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = impactGrad;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius * 1.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawNovaRings(ctx, rings) {
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      const alpha = Math.max(0, r.life / r.maxLife);
      ctx.save();
      // Outer golden shockwave ring
      ctx.strokeStyle = r.secondary
        ? `rgba(56, 189, 248, ${0.85 * alpha})`
        : r.evolved
          ? `rgba(253, 230, 138, ${0.92 * alpha})`
          : `rgba(226, 168, 75, ${0.85 * alpha})`;
      ctx.lineWidth = (r.evolved ? 8 : 5.5) * alpha + 1.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();

      // Secondary inner echo halo
      ctx.strokeStyle = `rgba(248, 250, 252, ${0.42 * alpha})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(6, r.radius * 0.86), 0, Math.PI * 2);
      ctx.stroke();

      // Subtle translucent energy fill
      ctx.fillStyle = r.secondary
        ? `rgba(56, 189, 248, ${0.08 * alpha})`
        : `rgba(226, 168, 75, ${0.1 * alpha})`;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawGems(ctx, gems, b) {
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i];
      if (g.x < b.left || g.x > b.right || g.y < b.top || g.y > b.bottom) continue;

      const color = g.tier >= 3 ? '#e2a84b' : g.tier === 2 ? '#38bdf8' : '#2dd4bf';
      const hiColor = g.tier >= 3 ? '#fef3c7' : g.tier === 2 ? '#e0f2fe' : '#ccfbf1';
      const sz = g.tier >= 3 ? 7.5 : g.tier === 2 ? 6.2 : 5;

      // Magnetic streak tail
      if (g.magnetized) {
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = sz * 0.6;
        ctx.beginPath();
        ctx.moveTo(g.x, g.y);
        ctx.lineTo(g.x - g.vx * 0.045, g.y - g.vy * 0.045);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Faceted XP diamond
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(g.x, g.y - sz * 1.25);
      ctx.lineTo(g.x + sz * 0.85, g.y);
      ctx.lineTo(g.x, g.y + sz * 1.25);
      ctx.lineTo(g.x - sz * 0.85, g.y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = hiColor;
      ctx.beginPath();
      ctx.moveTo(g.x, g.y - sz * 0.72);
      ctx.lineTo(g.x + sz * 0.38, g.y - sz * 0.05);
      ctx.lineTo(g.x, g.y + sz * 0.28);
      ctx.lineTo(g.x - sz * 0.38, g.y - sz * 0.05);
      ctx.closePath();
      ctx.fill();
    }
  }

  _drawPickups(ctx, pickups, b) {
    for (let i = 0; i < pickups.length; i++) {
      const pk = pickups[i];
      if (pk.x < b.left || pk.x > b.right || pk.y < b.top || pk.y > b.bottom) continue;
      const bob = Math.sin(this.idleClock * 5 + pk.id) * 2.5;
      const isRepair = pk.kind === 'repair';
      const color = isRepair ? '#2dd4bf' : '#38bdf8';

      ctx.save();
      ctx.translate(pk.x, pk.y + bob);
      ctx.fillStyle = isRepair ? 'rgba(45, 212, 191, 0.18)' : 'rgba(56, 189, 248, 0.18)';
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#111824';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      if (isRepair) {
        ctx.fillRect(-5.5, -2, 11, 4);
        ctx.fillRect(-2, -5.5, 4, 11);
      } else {
        // Magnet U arc
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, 5.2, Math.PI * 0.15, Math.PI * 0.85, true);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawChests(ctx, chests, b) {
    for (let i = 0; i < chests.length; i++) {
      const c = chests[i];
      if (c.x < b.left || c.x > b.right || c.y < b.top || c.y > b.bottom) continue;
      const pulse = 1 + 0.12 * Math.sin(this.idleClock * 6.5);

      ctx.save();
      ctx.translate(c.x, c.y);

      // Radiant golden beacon halo
      const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 44 * pulse);
      halo.addColorStop(0, 'rgba(253, 230, 138, 0.62)');
      halo.addColorStop(0.5, 'rgba(226, 168, 75, 0.25)');
      halo.addColorStop(1, 'rgba(226, 168, 75, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 44 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Rotating starlight rays
      ctx.save();
      ctx.rotate(this.idleClock * 1.4);
      ctx.strokeStyle = 'rgba(253, 230, 138, 0.55)';
      ctx.lineWidth = 1.6;
      for (let r = 0; r < 4; r++) {
        ctx.rotate(Math.PI * 0.25);
        ctx.beginPath();
        ctx.moveTo(-24, 0);
        ctx.lineTo(24, 0);
        ctx.stroke();
      }
      ctx.restore();

      // Golden armored supply crate
      ctx.fillStyle = '#111824';
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      roundedRect(ctx, -14, -12, 28, 24, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#e2a84b';
      ctx.fillRect(-13, -3, 26, 6);
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(-3.5, -5.5, 7, 11);
      ctx.restore();
    }
  }

  _drawEnemies(ctx, enemies, b) {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.x < b.left || e.x > b.right || e.y < b.top || e.y > b.bottom) continue;

      const flash = e.hitFlash > 0;
      const stunned = e.stunTimer > 0;
      ctx.save();
      ctx.translate(e.x, e.y);

      if (e.isBoss) {
        this._drawBoss(ctx, e, flash, stunned);
      } else if (e.kind === 'tank') {
        this._drawTank(ctx, e, flash, stunned);
      } else if (e.kind === 'splitter') {
        this._drawSplitter(ctx, e, flash, stunned);
      } else if (e.kind === 'dart') {
        this._drawDart(ctx, e, flash, stunned);
      } else {
        this._drawScout(ctx, e, flash, stunned);
      }

      // Damaged HP mini bar for tanks & splitters
      if (!e.isBoss && (e.kind === 'tank' || e.kind === 'splitter') && e.hp < e.maxHp) {
        const bw = e.radius * 1.9;
        const ratio = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = 'rgba(7, 11, 18, 0.78)';
        ctx.fillRect(-bw * 0.5, -e.radius - 9, bw, 4);
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(-bw * 0.5, -e.radius - 9, bw * ratio, 4);
      }

      ctx.restore();
    }
  }

  _drawScout(ctx, e, flash, stunned) {
    const r = e.radius;
    ctx.rotate(e.angle);
    ctx.fillStyle = flash ? '#f8fafc' : stunned ? '#7dd3fc' : '#f43f5e';
    ctx.strokeStyle = flash ? '#ffffff' : '#fda4af';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(r * 1.15, 0);
    ctx.lineTo(-r * 0.85, r * 0.82);
    ctx.lineTo(-r * 0.42, 0);
    ctx.lineTo(-r * 0.85, -r * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(r * 0.15, 0, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawDart(ctx, e, flash, stunned) {
    const r = e.radius;
    ctx.rotate(e.angle);
    const dashing = e.dashState === 'dash';
    if (dashing && !flash) {
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-r * 0.8, 0);
      ctx.lineTo(-r * 2.5, 0);
      ctx.stroke();
    }
    ctx.fillStyle = flash ? '#f8fafc' : stunned ? '#7dd3fc' : dashing ? '#fde68a' : '#fb923c';
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(r * 1.45, 0);
    ctx.lineTo(-r * 0.9, r * 0.65);
    ctx.lineTo(-r * 0.35, 0);
    ctx.lineTo(-r * 0.9, -r * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  _drawTank(ctx, e, flash, stunned) {
    const r = e.radius;
    ctx.rotate(e.angle * 0.25 + e.animPhase * 0.08);
    ctx.fillStyle = flash ? '#f8fafc' : stunned ? '#38bdf8' : '#2a1622';
    ctx.strokeStyle = flash ? '#ffffff' : '#f43f5e';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      ctx.strokeStyle = '#e2a84b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawSplitter(ctx, e, flash, stunned) {
    const r = e.radius;
    ctx.rotate(e.animPhase * 0.45);
    ctx.fillStyle = flash ? '#f8fafc' : stunned ? '#7dd3fc' : '#3a1a20';
    ctx.strokeStyle = flash ? '#ffffff' : '#fb923c';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(-r * 0.78, -r * 0.78, r * 1.56, r * 1.56);
    ctx.fillRect(-r * 0.78, -r * 0.78, r * 1.56, r * 1.56);

    if (!flash) {
      ctx.rotate(Math.PI * 0.25);
      ctx.fillStyle = '#f43f5e';
      ctx.fillRect(-r * 0.42, -r * 0.42, r * 0.84, r * 0.84);
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawBoss(ctx, e, flash, stunned) {
    const r = e.radius;
    // Threat aura glow
    const glow = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 1.65);
    glow.addColorStop(0, 'rgba(244, 63, 94, 0.34)');
    glow.addColorStop(1, 'rgba(244, 63, 94, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.65, 0, Math.PI * 2);
    ctx.fill();

    // Outer rotating titanium-crimson armor ring
    ctx.save();
    ctx.rotate(this.idleClock * 0.9);
    ctx.strokeStyle = flash ? '#ffffff' : '#e2a84b';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Armored octagon dreadnought chassis
    ctx.rotate(-this.idleClock * 0.45);
    ctx.fillStyle = flash ? '#f8fafc' : stunned ? '#38bdf8' : '#1e111b';
    ctx.strokeStyle = flash ? '#ffffff' : e.bossColor || '#f43f5e';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const rad = k % 2 === 0 ? r : r * 0.84;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Brass wing ribs & pulsing core
      ctx.strokeStyle = '#e2a84b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.65, 0);
      ctx.lineTo(r * 0.65, 0);
      ctx.moveTo(0, -r * 0.65);
      ctx.lineTo(0, r * 0.65);
      ctx.stroke();

      const pulse = 0.85 + 0.15 * Math.sin(this.idleClock * 8);
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.36 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.16 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawEnemyBullets(ctx, bullets, b) {
    for (let i = 0; i < bullets.length; i++) {
      const eb = bullets[i];
      if (eb.x < b.left || eb.x > b.right || eb.y < b.top || eb.y > b.bottom) continue;
      ctx.fillStyle = 'rgba(244, 63, 94, 0.32)';
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.radius * 1.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawBlades(ctx, player, blades, evolved) {
    if (!blades || blades.length === 0) return;
    const orbitR = blades[0].orbitRadius || 90;

    ctx.save();
    // Golden orbital saw track (blazing corona when evolved!)
    ctx.strokeStyle = evolved ? 'rgba(253, 230, 138, 0.52)' : 'rgba(226, 168, 75, 0.24)';
    ctx.lineWidth = evolved ? 6.5 : 2.2;
    ctx.beginPath();
    ctx.arc(player.x, player.y, orbitR, 0, Math.PI * 2);
    ctx.stroke();

    if (evolved) {
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.25)';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(player.x, player.y, orbitR, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (let i = 0; i < blades.length; i++) {
      const bl = blades[i];
      // Trailing motion arc
      ctx.strokeStyle = evolved ? 'rgba(253, 230, 138, 0.55)' : 'rgba(226, 168, 75, 0.35)';
      ctx.lineWidth = evolved ? 5 : 3;
      ctx.beginPath();
      ctx.arc(player.x, player.y, orbitR, bl.angle - 0.36, bl.angle);
      ctx.stroke();

      // Curved titanium crescent blade matching cover.webp!
      ctx.save();
      ctx.translate(bl.x, bl.y);
      ctx.rotate(bl.angle + Math.PI * 0.5);
      const s = evolved ? 1.24 : 1;
      ctx.scale(s, s);

      ctx.fillStyle = evolved ? '#fef3c7' : '#e2e8f0';
      ctx.strokeStyle = evolved ? '#e2a84b' : '#f5c97a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.quadraticCurveTo(4, -12, -13, -7);
      ctx.quadraticCurveTo(-4, -1, -7, 6);
      ctx.quadraticCurveTo(6, 5, 15, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = evolved ? '#f59e0b' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(-2, -1, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawDrones(ctx, drones) {
    if (!drones || drones.length === 0) return;
    for (let i = 0; i < drones.length; i++) {
      const d = drones[i];
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.aimAngle);

      // Halo ring
      ctx.strokeStyle = d.evolved ? 'rgba(253, 230, 138, 0.58)' : 'rgba(45, 212, 191, 0.4)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.stroke();

      // Hexagonal turret body
      ctx.fillStyle = '#111824';
      ctx.strokeStyle = d.evolved ? '#fde68a' : '#2dd4bf';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(3, 7);
      ctx.lineTo(-7, 6);
      ctx.lineTo(-9, 0);
      ctx.lineTo(-7, -6);
      ctx.lineTo(3, -7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Turret barrel & muzzle flash
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(4, -2, 8, 4);
      if (d.fireFlash > 0.1) {
        ctx.fillStyle = `rgba(224, 242, 254, ${d.fireFlash})`;
        ctx.beginPath();
        ctx.arc(14, 0, 5.5 * d.fireFlash, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawBolts(ctx, bolts) {
    for (let i = 0; i < bolts.length; i++) {
      const b = bolts[i];
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.fillStyle = b.evolved ? 'rgba(253, 230, 138, 0.35)' : 'rgba(56, 189, 248, 0.35)';
      ctx.fillRect(-14, -4.5, 22, 9);
      ctx.fillStyle = b.evolved ? '#fde68a' : '#38bdf8';
      ctx.fillRect(-10, -2.5, 18, 5);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-4, -1.2, 11, 2.4);
      ctx.restore();
    }
  }

  _drawMissiles(ctx, missiles) {
    for (let i = 0; i < missiles.length; i++) {
      const m = missiles[i];
      if (m.trail.length > 1) {
        ctx.strokeStyle = m.evolved ? 'rgba(253, 230, 138, 0.48)' : 'rgba(251, 146, 60, 0.42)';
        ctx.lineWidth = m.evolved ? 4 : 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let t = 0; t < m.trail.length; t++) {
          const pt = m.trail[t];
          if (t === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);
      ctx.fillStyle = m.evolved ? '#fde68a' : '#e2a84b';
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-6, 4.5);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-6, -4.5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(-5, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawLightningArcs(ctx, arcs) {
    for (let i = 0; i < arcs.length; i++) {
      const arc = arcs[i];
      const alpha = Math.max(0, arc.life / arc.maxLife);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let s = 0; s < arc.segments.length; s++) {
        const seg = arc.segments[s];
        const dx = seg.x2 - seg.x1;
        const dy = seg.y2 - seg.y1;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const steps = 4;

        const pts = [{ x: seg.x1, y: seg.y1 }];
        for (let k = 1; k < steps; k++) {
          const frac = k / steps;
          const jitterSeed = this.reducedMotion ? 0 : Math.floor(this.idleClock * 30);
          const jitter = (hash2d(k + s * 7, jitterSeed, i + 1) - 0.5) * (this.reducedMotion ? 8 : (arc.evolved ? 24 : 16));
          pts.push({
            x: seg.x1 + dx * frac + nx * jitter,
            y: seg.y1 + dy * frac + ny * jitter,
          });
        }
        pts.push({ x: seg.x2, y: seg.y2 });

        // Outer cyan storm glow
        ctx.strokeStyle = arc.evolved
          ? `rgba(125, 211, 252, ${0.72 * alpha})`
          : `rgba(56, 189, 248, ${0.65 * alpha})`;
        ctx.lineWidth = arc.evolved ? 7.5 : 5.5;
        ctx.beginPath();
        pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.stroke();

        // Crisp electric core
        ctx.strokeStyle = `rgba(240, 249, 255, ${0.98 * alpha})`;
        ctx.lineWidth = arc.evolved ? 2.6 : 1.9;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawShipPreview(canvas, ship) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(3, 3);
    this._drawPlayerShip(ctx, {
      x: 33, y: 21, vx: 0, vy: 0, angle: 0, hitFlash: 0, iFrames: 0,
    }, ship, 0);
    ctx.restore();
  }

  _drawPlayerShip(ctx, p, ship, levelUpFlash) {
    ctx.save();
    ctx.translate(p.x, p.y);

    // Level-up golden expanding halo
    if (levelUpFlash > 0.02) {
      const prog = 1 - levelUpFlash;
      ctx.strokeStyle = `rgba(253, 230, 138, ${levelUpFlash * 0.9})`;
      ctx.lineWidth = 4 * levelUpFlash + 1;
      ctx.beginPath();
      ctx.arc(0, 0, 24 + prog * 110, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Calm static translucency under reduced motion instead of 24Hz iFrame strobe flicker
    if (p.iFrames > 0 && p.hitFlash <= 0) {
      if (this.reducedMotion) {
        ctx.globalAlpha = 0.68;
      } else if (Math.floor(this.idleClock * 24) % 2 === 0) {
        ctx.globalAlpha = 0.62;
      }
    }

    ctx.rotate(p.angle);
    const speedRatio = Math.min(1, Math.hypot(p.vx, p.vy) / 220);
    const flameLen = 11 + speedRatio * 14 + (this.reducedMotion ? 0 : Math.sin(this.idleClock * 42) * 3);

    // Twin ice-blue ion thruster plumes
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.beginPath();
    ctx.moveTo(-12, -7);
    ctx.lineTo(-12 - flameLen * 1.25, -5.5);
    ctx.lineTo(-12, -3);
    ctx.moveTo(-12, 3);
    ctx.lineTo(-12 - flameLen * 1.25, 5.5);
    ctx.lineTo(-12, 7);
    ctx.fill();

    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.moveTo(-12, -6.2);
    ctx.lineTo(-12 - flameLen * 0.72, -5.5);
    ctx.lineTo(-12, -4.4);
    ctx.moveTo(-12, 4.4);
    ctx.lineTo(-12 - flameLen * 0.72, 5.5);
    ctx.lineTo(-12, 6.2);
    ctx.fill();

    const accent = !this.reducedMotion && p.hitFlash > 0 ? '#f43f5e' : (ship?.accent || '#e2a84b');
    const style = ship?.hullStyle || 'delta';

    if (style === 'cruiser') {
      // Bastion heavy armored hull
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#070b12';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.lineTo(10, 14);
      ctx.lineTo(-12, 16);
      ctx.lineTo(-16, 8);
      ctx.lineTo(-16, -8);
      ctx.lineTo(-12, -16);
      ctx.lineTo(10, -14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.fillRect(-8, -11, 16, 22);
    } else if (style === 'swept') {
      // Thunderbolt forward-swept speedster
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#070b12';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(6, 6);
      ctx.lineTo(12, 18);
      ctx.lineTo(-8, 13);
      ctx.lineTo(-14, 5);
      ctx.lineTo(-14, -5);
      ctx.lineTo(-8, -13);
      ctx.lineTo(12, -18);
      ctx.lineTo(6, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(19, 0);
      ctx.lineTo(-8, 6);
      ctx.lineTo(-8, -6);
      ctx.closePath();
      ctx.fill();
    } else if (style === 'twin') {
      // Swarmwing twin-boom missile carrier
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#070b12';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(19, 0);
      ctx.lineTo(6, 15);
      ctx.lineTo(-14, 17);
      ctx.lineTo(-10, 7);
      ctx.lineTo(-14, 0);
      ctx.lineTo(-10, -7);
      ctx.lineTo(-14, -17);
      ctx.lineTo(6, -15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.fillRect(-6, -13, 12, 5);
      ctx.fillRect(-6, 8, 12, 5);
    } else {
      // Skywalker sleek delta interceptor (matching cover.webp!)
      ctx.fillStyle = '#dbe4ef';
      ctx.strokeStyle = '#070b12';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(4, 7);
      ctx.lineTo(-12, 18);
      ctx.lineTo(-15, 11);
      ctx.lineTo(-10, 5);
      ctx.lineTo(-14, 0);
      ctx.lineTo(-10, -5);
      ctx.lineTo(-15, -11);
      ctx.lineTo(-12, -18);
      ctx.lineTo(4, -7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Brass gold trim wings & dorsal ridge
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(-4, 7);
      ctx.lineTo(-9, 3);
      ctx.lineTo(-9, -3);
      ctx.lineTo(-4, -7);
      ctx.closePath();
      ctx.fill();
    }

    // Ice-cyan cockpit canopy
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.ellipse(5, 0, 6.2, 3.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.ellipse(6.5, -0.7, 2.8, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawParticles(ctx, particles) {
    if (!particles.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      const sz = pt.size * (0.45 + alpha * 0.55);
      ctx.fillRect(pt.x - sz * 0.5, pt.y - sz * 0.5, sz, sz);
    }
    ctx.restore();
  }

  _drawDamageNumbers(ctx, numbers) {
    if (!numbers || numbers.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < numbers.length; i++) {
      const dn = numbers[i];
      const alpha = Math.min(1, (dn.life / dn.maxLife) * 1.4);
      ctx.globalAlpha = alpha;
      ctx.font = dn.crit
        ? '900 15px ui-monospace, "JetBrains Mono", monospace'
        : '800 12px ui-monospace, "JetBrains Mono", monospace';
      ctx.fillStyle = '#070b12';
      ctx.fillText(dn.text, dn.x + 1, dn.y + 1);
      ctx.fillStyle = dn.color;
      ctx.fillText(dn.text, dn.x, dn.y);
    }
    ctx.restore();
  }

  _drawOffscreenIndicators(ctx, w, h, camX, camY, snapshot) {
    const margin = 34;
    const drawPointer = (wx, wy, color, label) => {
      const sx = wx - camX + w * 0.5;
      const sy = wy - camY + h * 0.5;
      if (sx >= 20 && sx <= w - 20 && sy >= 20 && sy <= h - 20) return;

      const angle = Math.atan2(sy - h * 0.5, sx - w * 0.5);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rx = w * 0.5 - margin;
      const ry = h * 0.5 - margin - 26;
      const scale = Math.min(
        Math.abs(cos) > 0.001 ? rx / Math.abs(cos) : 1e9,
        Math.abs(sin) > 0.001 ? ry / Math.abs(sin) : 1e9
      );
      const px = w * 0.5 + cos * scale;
      const py = h * 0.5 + sin * scale;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, 7);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-7, -7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      if (label) {
        ctx.save();
        ctx.font = '800 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = color;
        ctx.fillText(label, px, py + (py < h * 0.5 ? 20 : -14));
        ctx.restore();
      }
    };

    for (let i = 0; i < snapshot.chests.length; i++) {
      const c = snapshot.chests[i];
      drawPointer(c.x, c.y, '#fde68a', '补给箱');
    }
    for (let i = 0; i < snapshot.enemies.length; i++) {
      const e = snapshot.enemies[i];
      if (e.isBoss) drawPointer(e.x, e.y, '#f43f5e', '首领');
    }
  }

  _drawDamageVignette(ctx, w, h, flash, dirAngle) {
    if (flash <= 0.02 || this.reducedMotion) return;
    ctx.save();
    const edgeX = w * 0.5 + Math.cos(dirAngle) * w * 0.45;
    const edgeY = h * 0.5 + Math.sin(dirAngle) * h * 0.45;
    const grad = ctx.createRadialGradient(edgeX, edgeY, 20, edgeX, edgeY, Math.max(w, h) * 0.65);
    grad.addColorStop(0, `rgba(244, 63, 94, ${0.42 * flash})`);
    grad.addColorStop(0.55, `rgba(244, 63, 94, ${0.14 * flash})`);
    grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle border red pulse
    ctx.strokeStyle = `rgba(244, 63, 94, ${0.45 * flash})`;
    ctx.lineWidth = 8;
    ctx.strokeRect(0, 0, w, h);
    ctx.restore();
  }

  _drawVirtualStick(ctx, stick) {
    ctx.save();
    // Outer base ring
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.fillStyle = 'rgba(17, 24, 36, 0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(stick.originX, stick.originY, stick.maxR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Direction guide line
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(stick.originX, stick.originY);
    ctx.lineTo(stick.knobX, stick.knobY);
    ctx.stroke();

    // Thumb knob
    ctx.fillStyle = 'rgba(226, 168, 75, 0.88)';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(stick.knobX, stick.knobY, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
