import {
  createCourtyardBackdrop,
  drawBisectedHalf,
  drawCalligraphicSlash,
  drawGlintStar,
  drawKanjiWatermark,
  drawPetal,
  drawRoninArt,
} from './art.js';
import { THEMES } from './constants.js';
import {
  drawAimPreview,
  drawEnemyEntity,
  drawFinisherWorldCut,
  drawPlayerEntity,
  drawScreenFlash,
} from './render-overlays.js';

/**
 * Ukiyo-e / Sumi-Ink & Washi Paper Canvas 2D Renderer for 《一闪 · ISSEN》
 */
export class IssenRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1280;
    this.height = 720;
    this.dpr = 1;
    this.themeId = 'ink';
    this.theme = THEMES.ink;

    this.scale = 1;
    this.camX = 0;
    this.camY = 0;
    this._zoom = 1;
    this.reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this._backdrop = null;
    this._backdropKey = '';
    this._vignette = null;
    this._vignetteKey = '';

    this._previewBuf = {
      enemyIds: new Set(),
      orbIds: new Set(),
      blockedIds: new Set(),
      expectedCount: 0,
      endX: 0,
      endY: 0,
    };
    this._twinPairs = new Map();
    this.court = new Image();
    this.court.onload = () => { this._backdrop = null; };
    this.court.src = new URL('../court.webp', import.meta.url).href;
  }

  setTheme(themeId) {
    if (!THEMES[themeId]) return;
    this.themeId = themeId;
    this.theme = THEMES[themeId];
    this._backdrop = null;
    this._backdropKey = '';
    this._vignette = null;
    this._vignetteKey = '';
  }

  resize(world) {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width || window.innerWidth || 1280));
    this.height = Math.max(1, Math.round(rect.height || window.innerHeight || 720));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    const tw = Math.round(this.width * this.dpr);
    const th = Math.round(this.height * this.dpr);
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }

    const topHudMargin = this.height < 480 ? 48 : 70;
    const availH = Math.max(180, this.height - topHudMargin - (this.height < 480 ? 34 : 62));
    const availW = Math.max(240, this.width - 28);

    if (this.height > this.width * 1.05) {
      const targetAspect = availW / availH;
      const halfH = 440;
      const halfW = Math.max(240, Math.round(halfH * targetAspect));
      world.setArenaSize(halfW, halfH);
    } else {
      world.setArenaSize(540, 340);
    }

    this.scale = Math.min(availW / (world.halfW * 2), availH / (world.halfH * 2));
    this.camX = this.width * 0.5;
    this.camY = topHudMargin + availH / 2;
    this._backdrop = null;
    this._backdropKey = '';
    this._vignette = null;
    this._vignetteKey = '';
  }

  screenToWorld(sx, sy) {
    const z = this._zoom || 1;
    return {
      x: (sx - this.camX) / (this.scale * z),
      y: (sy - this.camY) / (this.scale * z),
    };
  }

  _ensureBackdrop(world) {
    const key = `${this.width}|${this.height}|${this.dpr}|${this.camX}|${this.camY}|${world.halfW}|${world.halfH}|${this.scale.toFixed(4)}|${this.themeId}`;
    if (this._backdrop && this._backdropKey === key) return this._backdrop;
    this._backdrop = createCourtyardBackdrop(
      this.width,
      this.height,
      this.dpr,
      this.camX,
      this.camY,
      world.halfW,
      world.halfH,
      this.scale,
      this.themeId,
      this.court
    );
    this._backdropKey = key;
    return this._backdrop;
  }

  _ensureVignette() {
    const key = `${this.width}|${this.height}|${this.camX}|${this.camY}|${this.themeId}`;
    if (this._vignette && this._vignetteKey === key) return this._vignette;
    const isPaper = this.themeId === 'paper';
    const vig = this.ctx.createRadialGradient(
      this.camX,
      this.camY,
      Math.min(this.width, this.height) * 0.22,
      this.camX,
      this.camY,
      Math.max(this.width, this.height) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, isPaper ? 'rgba(20, 16, 10, 0.26)' : 'rgba(4, 5, 8, 0.56)');
    this._vignette = vig;
    this._vignetteKey = key;
    return vig;
  }

  render(world) {
    const ctx = this.ctx;
    const t = this.theme;
    const isPaper = this.themeId === 'paper';
    const inBulletTime = world.aim.active && world.player.focus > 0 && world.state === 'playing';
    const targetZoom = inBulletTime && !this.reduceMotion ? 1.04 : 1.0;
    this._zoom += (targetZoom - this._zoom) * 0.22;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    let sx = 0;
    let sy = 0;
    if (!this.reduceMotion && world.shakeTime > 0) {
      sx = (Math.random() - 0.5) * 2 * world.shakeAmp;
      sy = (Math.random() - 0.5) * 2 * world.shakeAmp;
    }

    ctx.fillStyle = t.bgEdge;
    ctx.fillRect(0, 0, this.width, this.height);

    // 1. Pre-rendered Moonlit Zen Courtyard & Sumi Mountain Backdrop (includes single fiber grain pass)
    const backdrop = this._ensureBackdrop(world);
    ctx.save();
    ctx.translate(this.camX + sx, this.camY + sy);
    ctx.scale(this._zoom, this._zoom);
    ctx.translate(-this.camX, -this.camY);
    if (backdrop) {
      ctx.drawImage(backdrop, 0, 0, this.width, this.height);
    } else {
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, this.width, this.height);
    }
    ctx.restore();

    if (inBulletTime) {
      ctx.fillStyle = this._ensureVignette();
      ctx.fillRect(0, 0, this.width, this.height);
    }

    ctx.translate(this.camX + sx, this.camY + sy);
    ctx.scale(this.scale * this._zoom, this.scale * this._zoom);

    // 2. Calligraphic Kanji Watermark
    if (world.finisher.active) {
      drawKanjiWatermark(ctx, world.finisher.kanji, this.themeId, 0.14);
    } else if (world.state === 'playing' && world.combo >= 2) {
      drawKanjiWatermark(ctx, world.getComboRank().kanji, this.themeId);
    } else if (world.state === 'playing' && world.wave % 5 === 0) {
      drawKanjiWatermark(ctx, '鬼', this.themeId, 0.045);

    }

    // 3. Persistent Brush-Stroke Floor Scars
    if (world.scars.length > 0) {
      ctx.strokeStyle = t.scarColor;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      for (let i = 0; i < world.scars.length; i++) {
        const sc = world.scars[i];
        ctx.globalAlpha = Math.max(0, sc.life / sc.maxLife);
        ctx.beginPath();
        ctx.moveTo(sc.x1, sc.y1);
        ctx.lineTo(sc.x2, sc.y2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 4. Lower Layer Courtyard Petals
    if (world.petals) {
      for (let i = 0; i < world.petals.length; i++) {
        drawPetal(ctx, world.petals[i], this.themeId);
      }
    }

    // 5. Bisected Enemy Halves
    for (let i = 0; i < world.corpses.length; i++) {
      drawBisectedHalf(ctx, world.corpses[i], this.themeId);
    }

    if (world.awaitingInput && world.wave === 1 && world.mode === 'endless' && world.enemies[1]) {
      const target = world.enemies[1];
      ctx.save();
      ctx.strokeStyle = t.bladePrimary;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([9, 7]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(target.x, target.y, 32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Afterimage Pending Echo Paths
    for (let i = 0; i < world.afterimages.length; i++) {
      const ai = world.afterimages[i];
      const pulse = 1 - ai.timer / ai.maxTimer;
      ctx.save();
      ctx.strokeStyle = t.ghostFill;
      ctx.lineWidth = 4 + pulse * 6;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(ai.x1, ai.y1);
      ctx.lineTo(ai.x2, ai.y2);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Boss Beams
    for (let i = 0; i < world.beams.length; i++) {
      const b = world.beams[i];
      ctx.save();
      if (!b.fired) {
        const prog = 1 - b.timer / b.maxTimer;
        ctx.strokeStyle = t.threat;
        ctx.globalAlpha = 0.25 + prog * 0.65;
        ctx.lineWidth = 1.5 + prog * 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = t.bladeCore;
        ctx.lineWidth = 18 * (b.fireLife / 0.22);
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8. Twins Connection Tethers (zero-alloc when empty)
    this._twinPairs.clear();
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      if (!e.dead && e.kind === 'twins' && e.pairId) {
        const first = this._twinPairs.get(e.pairId);
        if (!first) {
          this._twinPairs.set(e.pairId, e);
        } else {
          ctx.save();
          ctx.strokeStyle = t.twinsLink;
          ctx.lineWidth = 2.2;
          ctx.setLineDash([7, 6]);
          ctx.beginPath();
          ctx.moveTo(first.x, first.y);
          ctx.lineTo(e.x, e.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 9. Aim Preview Corridor & Lock-on Reticles (skipped completely when idle!)
    const preview = this._previewBuf;
    if (world.aim.active) {
      world.getAimPreview(preview);
      drawAimPreview(ctx, world, preview, this);
    } else {
      preview.enemyIds.clear();
      preview.orbIds.clear();
      preview.blockedIds.clear();
      preview.expectedCount = 0;
    }

    // 10. Articulated Ukiyo-e Enemies & Boss
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      if (!e.dead) {
        drawEnemyEntity(ctx, world, e, preview, this);
      }
    }

    // 11. Projectiles, Counter-Shards & Crescents
    for (let i = 0; i < world.projectiles.length; i++) {
      const p = world.projectiles[i];
      const locked = preview.orbIds.has(p.id);
      const ang = p.angle ?? Math.atan2(p.vy || 0, p.vx || 1);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);

      ctx.fillStyle = locked
        ? 'rgba(125, 211, 252, 0.35)'
        : isPaper
        ? 'rgba(200, 43, 48, 0.28)'
        : 'rgba(229, 72, 77, 0.34)';
      ctx.beginPath();
      ctx.moveTo(p.radius * 0.6, -p.radius * 0.55);
      ctx.lineTo(-p.radius * 2.5, 0);
      ctx.lineTo(p.radius * 0.6, p.radius * 0.55);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = locked ? t.bladeCore : t.threat;
      ctx.strokeStyle = locked ? t.parry : t.bladeCore;
      ctx.lineWidth = locked ? 2.6 : 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      if (locked) {
        drawGlintStar(ctx, p.x, p.y, 12, t.parry);
        ctx.font = '800 11px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = t.parry;
        ctx.fillText('反', p.x, p.y - p.radius - 8);
      }
    }

    for (let i = 0; i < world.counterShards.length; i++) {
      const s = world.counterShards[i];
      const ang = Math.atan2(s.vy, s.vx);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(ang);
      ctx.fillStyle = t.parry;
      ctx.strokeStyle = t.bladeCore;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(-9, -6);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-9, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    for (let i = 0; i < world.crescents.length; i++) {
      const c = world.crescents[i];
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle);
      ctx.strokeStyle = t.bladePrimary;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-8, 0, c.radius * 0.72, -0.95, 0.95);
      ctx.stroke();
      ctx.restore();
    }

    // 12. Dash Afterimage Ghosts
    if (world.dashGhosts) {
      for (let i = 0; i < world.dashGhosts.length; i++) {
        const g = world.dashGhosts[i];
        const alpha = Math.max(0, g.life / g.maxLife) * 0.36;
        drawRoninArt(ctx, {
          x: g.x,
          y: g.y,
          facingAngle: g.angle,
          themeId: this.themeId,
          alpha,
        });
      }
    }

    // 13. Slash Strokes & Shockwave Rings
    for (let i = 0; i < world.slashArcs.length; i++) {
      drawCalligraphicSlash(ctx, world.slashArcs[i], this.themeId);
    }

    if (world.rings.length > 0) {
      ctx.lineWidth = 2.5;
      for (let i = 0; i < world.rings.length; i++) {
        const r = world.rings[i];
        ctx.globalAlpha = Math.max(0, r.life / r.maxLife) * 0.85;
        ctx.strokeStyle = r.color === 'parry' ? t.parry : r.color === 'threat' ? t.threat : t.bladePrimary;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 14. Particles
    if (world.particles.length > 0) {
      for (let i = 0; i < world.particles.length; i++) {
        const pt = world.particles[i];
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle =
          pt.kind === 'parry'
            ? t.parry
            : pt.kind === 'spark'
            ? t.bladeCore
            : pt.kind === 'threat'
            ? t.threat
            : t.bladePrimary;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // 15. Ronin Player
    drawPlayerEntity(ctx, world, this);

    // 16. Floating Callouts
    if (world.popups.length > 0) {
      ctx.font = '800 15px "JetBrains Mono", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      for (let i = 0; i < world.popups.length; i++) {
        const pop = world.popups[i];
        ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
        ctx.fillStyle =
          pop.tone === 'parry'
            ? t.parry
            : pop.tone === 'clang' || pop.tone === 'muted'
            ? t.uiMuted
            : t.bladePrimary;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.globalAlpha = 1;
    }

    // 17. Kurosawa Finisher Screen-Cut & Full-Screen Screen-Space Flash
    if (!this.reduceMotion) drawScreenFlash(ctx, world, this);
    if (world.finisher.active && !this.reduceMotion) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.translate(this.camX + sx, this.camY + sy);
      ctx.scale(this.scale * this._zoom, this.scale * this._zoom);
      drawFinisherWorldCut(ctx, world, this);
    }

    ctx.restore();
  }
}
