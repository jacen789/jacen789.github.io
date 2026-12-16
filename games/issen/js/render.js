import {
  createCourtyardBackdrop,
  drawBisectedHalf,
  drawCalligraphicSlash,
  drawEnemySilhouette,
  drawGlintStar,
  drawKanjiWatermark,
  drawPetal,
  drawRoninArt,
} from './art.js';
import { THEMES } from './constants.js';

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

    this._grainCanvas = null;
    this._grainPattern = null;
    this._backdrop = null;
    this._backdropKey = '';
  }

  setTheme(themeId) {
    if (!THEMES[themeId]) return;
    this.themeId = themeId;
    this.theme = THEMES[themeId];
    this._grainPattern = null;
    this._backdrop = null;
    this._backdropKey = '';
  }

  resize(world) {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(300, Math.round(rect.width || window.innerWidth || 1280));
    this.height = Math.max(300, Math.round(rect.height || window.innerHeight || 720));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    const tw = Math.round(this.width * this.dpr);
    const th = Math.round(this.height * this.dpr);
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }

    // Dynamically match arena aspect to viewport orientation so desktop and 390px phone both feel spacious
    const topHudMargin = 62;
    const availH = Math.max(240, this.height - topHudMargin - 20);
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
    this.camY = topHudMargin * 0.5 + this.height * 0.5;
    this._backdrop = null;
    this._backdropKey = '';
  }

  screenToWorld(sx, sy) {
    const z = this._zoom || 1;
    return {
      x: (sx - this.camX) / (this.scale * z),
      y: (sy - this.camY) / (this.scale * z),
    };
  }

  _ensureGrainPattern() {
    if (this._grainPattern || typeof document === 'undefined') return this._grainPattern;
    const gCanvas = document.createElement('canvas');
    gCanvas.width = 128;
    gCanvas.height = 128;
    const gCtx = gCanvas.getContext('2d');
    const img = gCtx.createImageData(128, 128);
    let s = 424242;
    const isPaper = this.themeId === 'paper';
    for (let i = 0; i < img.data.length; i += 4) {
      s = (s * 1664525 + 1013904223) >>> 0;
      const n = (s >>> 24) & 255;
      img.data[i] = isPaper ? 20 : 255;
      img.data[i + 1] = isPaper ? 18 : 248;
      img.data[i + 2] = isPaper ? 12 : 230;
      img.data[i + 3] = n > 205 ? (isPaper ? 10 : 6) : 0;
    }
    gCtx.putImageData(img, 0, 0);
    this._grainCanvas = gCanvas;
    this._grainPattern = this.ctx.createPattern(gCanvas, 'repeat');
    return this._grainPattern;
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
      this.themeId
    );
    this._backdropKey = key;
    return this._backdrop;
  }

  render(world) {
    const ctx = this.ctx;
    const t = this.theme;
    const isPaper = this.themeId === 'paper';
    const inBulletTime = world.aim.active && world.player.focus > 0 && world.state === 'playing';
    const targetZoom = inBulletTime ? 1.04 : 1.0;
    this._zoom += (targetZoom - this._zoom) * 0.22;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Compute camera shake first so courtyard backdrop, lanterns, and entities shake & zoom together
    let sx = 0;
    let sy = 0;
    if (world.shakeTime > 0) {
      sx = (Math.random() - 0.5) * 2 * world.shakeAmp;
      sy = (Math.random() - 0.5) * 2 * world.shakeAmp;
    }

    // Safe deep edge fill prevents seams during intense impact shakes
    ctx.fillStyle = t.bgEdge;
    ctx.fillRect(0, 0, this.width, this.height);

    // 1. Pre-rendered Moonlit Zen Courtyard & Sumi Mountain Backdrop locked to zoom + shake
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

    const pat = this._ensureGrainPattern();
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // Bullet-time dramatic Kurosawa edge vignette
    if (inBulletTime) {
      const vig = ctx.createRadialGradient(
        this.camX,
        this.camY,
        Math.min(this.width, this.height) * 0.22,
        this.camX,
        this.camY,
        Math.max(this.width, this.height) * 0.72
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, isPaper ? 'rgba(20, 16, 10, 0.26)' : 'rgba(4, 5, 8, 0.56)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    ctx.translate(this.camX + sx, this.camY + sy);
    ctx.scale(this.scale * this._zoom, this.scale * this._zoom);

    // 2. Calligraphic Rank Kanji Watermark anchored softly inside Courtyard
    if (world.finisher.active) {
      drawKanjiWatermark(ctx, world.finisher.kanji, this.themeId, 0.14);
    } else if (world.state === 'playing' && world.combo >= 2) {
      drawKanjiWatermark(ctx, world.getComboRank().kanji, this.themeId);
    } else if (world.state === 'playing' && world.wave % 5 === 0) {
      drawKanjiWatermark(ctx, '鬼', this.themeId, 0.045);
    } else if (world.state === 'title') {
      drawKanjiWatermark(ctx, '闪', this.themeId, 0.036);
    }

    // 3. Persistent Brush-Stroke Floor Scars
    for (const sc of world.scars) {
      const a = Math.max(0, sc.life / sc.maxLife);
      ctx.strokeStyle = t.scarColor;
      ctx.globalAlpha = a;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sc.x1, sc.y1);
      ctx.lineTo(sc.x2, sc.y2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 4. Lower Layer Courtyard Petals (disturbed dynamically by blade wakes)
    if (world.petals) {
      for (const pt of world.petals) {
        drawPetal(ctx, pt, this.themeId);
      }
    }

    // 5. True ctx.clip() Bisected Enemy Halves spinning perpendicular to slash vector
    for (const c of world.corpses) {
      drawBisectedHalf(ctx, c, this.themeId);
    }

    // Live Ambient Courtyard Choreographic Preview during Title Screen
    if (world.state === 'title') {
      this._drawTitleScene(ctx, world);
      ctx.restore();
      return;
    }

    // 6. Afterimage Pending Echo Paths
    for (const ai of world.afterimages) {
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

    // 7. Enemy Beams & Archer Sightlines
    for (const b of world.beams) {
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

    // 8. Twins Connection Tethers
    const twinPairs = new Map();
    for (const e of world.enemies) {
      if (!e.dead && e.kind === 'twins' && e.pairId) {
        if (!twinPairs.has(e.pairId)) twinPairs.set(e.pairId, []);
        twinPairs.get(e.pairId).push(e);
      }
    }
    for (const pair of twinPairs.values()) {
      if (pair.length === 2) {
        ctx.save();
        ctx.strokeStyle = t.twinsLink;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.moveTo(pair[0].x, pair[0].y);
        ctx.lineTo(pair[1].x, pair[1].y);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 9. Aim Preview Corridor & Lock-on Reticles
    const preview = world.getAimPreview();
    if (world.aim.active) {
      this._drawAimPreview(ctx, world, preview);
    }

    // 10. Articulated Ukiyo-e Enemies & Boss
    for (const e of world.enemies) {
      if (e.dead) continue;
      this._drawEnemy(ctx, world, e, preview);
    }

    // 11. Directional Crimson Ember Bolts, Gilded Counter-Shards & Crescent Waves
    for (const p of world.projectiles) {
      const locked = preview.orbIds.has(p.id);
      const ang = p.angle ?? Math.atan2(p.vy || 0, p.vx || 1);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);

      // Flame comet tail
      ctx.fillStyle = locked ? 'rgba(125, 211, 252, 0.35)' : isPaper ? 'rgba(200, 43, 48, 0.28)' : 'rgba(229, 72, 77, 0.34)';
      ctx.beginPath();
      ctx.moveTo(p.radius * 0.6, -p.radius * 0.55);
      ctx.lineTo(-p.radius * 2.5, 0);
      ctx.lineTo(p.radius * 0.6, p.radius * 0.55);
      ctx.closePath();
      ctx.fill();

      // Crimson core orb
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
        ctx.save();
        ctx.font = '800 11px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = t.parry;
        ctx.fillText('反', p.x, p.y - p.radius - 8);
        ctx.restore();
      }
    }

    for (const s of world.counterShards) {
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

    for (const c of world.crescents) {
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

    // 12. 5-Step Interpolated Dash Afterimage Ghosts
    if (world.dashGhosts) {
      for (const g of world.dashGhosts) {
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

    // 13. Calligraphic Tapered Brush Slash Strokes & Shockwave Rings
    for (const arc of world.slashArcs) {
      drawCalligraphicSlash(ctx, arc, this.themeId);
    }

    for (const r of world.rings) {
      const a = Math.max(0, r.life / r.maxLife);
      ctx.save();
      ctx.globalAlpha = a * 0.85;
      ctx.strokeStyle = r.color === 'parry' ? t.parry : r.color === 'threat' ? t.threat : t.bladePrimary;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 14. Particles
    for (const pt of world.particles) {
      const a = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle =
        pt.kind === 'parry' ? t.parry : pt.kind === 'spark' ? t.bladeCore : pt.kind === 'threat' ? t.threat : t.bladePrimary;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 15. Articulated Bamboo-Hat Ronin Player + Diegetic Charges & Focus Ring
    this._drawPlayer(ctx, world);

    // 16. Floating Callouts
    for (const pop of world.popups) {
      const a = Math.max(0, pop.life / pop.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = '800 15px "JetBrains Mono", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle =
        pop.tone === 'parry'
          ? t.parry
          : pop.tone === 'clang' || pop.tone === 'muted'
          ? t.uiMuted
          : t.bladePrimary;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }

    // 17. Kurosawa Finisher Screen-Cut & Stamp Flash
    if (world.finisher.active) {
      const p = Math.max(0, world.finisher.life / Math.max(0.01, world.finisher.maxLife));
      if (world.flashAlpha > 0.36) {
        ctx.fillStyle = isPaper ? 'rgba(20, 21, 26, 0.86)' : 'rgba(244, 241, 234, 0.86)';
        ctx.fillRect(-world.halfW * 2, -world.halfH * 2, world.halfW * 4, world.halfH * 4);
      }
      ctx.save();
      const ang = Math.atan2(world.finisher.y2 - world.finisher.y1, world.finisher.x2 - world.finisher.x1);
      const mx = (world.finisher.x1 + world.finisher.x2) * 0.5;
      const my = (world.finisher.y1 + world.finisher.y2) * 0.5;
      drawCalligraphicSlash(
        ctx,
        {
          x1: mx - Math.cos(ang) * 900,
          y1: my - Math.sin(ang) * 900,
          x2: mx + Math.cos(ang) * 900,
          y2: my + Math.sin(ang) * 900,
          width: 34,
          life: world.finisher.life,
          maxLife: world.finisher.maxLife,
          iai: true,
        },
        world.flashAlpha > 0.36 ? (isPaper ? 'ink' : 'paper') : this.themeId
      );

      // Vermilion hanko finisher stamp
      ctx.globalAlpha = Math.min(1, p * 1.4);
      ctx.translate(mx + 42, my - 34);
      ctx.strokeStyle = t.threat;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(-24, -24, 48, 48);
      ctx.fillStyle = t.threat;
      ctx.font = '900 28px "Noto Serif SC", "PingFang SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(world.finisher.kanji, 0, 2);
      ctx.restore();
    } else if (world.flashAlpha > 0) {
      ctx.fillStyle = isPaper
        ? `rgba(20, 21, 26, ${world.flashAlpha * 0.65})`
        : `rgba(244, 241, 234, ${world.flashAlpha})`;
      ctx.fillRect(-world.halfW * 2, -world.halfH * 2, world.halfW * 4, world.halfH * 4);
    }

    ctx.restore();
  }

  _drawTitleScene(ctx, world) {
    const t = this.theme;
    const sec = world.simTime || 0;
    // Place showcase duel subtly on right courtyard so left-anchored title typography stays pristine
    const roninX = this.width < 680 ? 0 : world.halfW * 0.24;
    const roninY = this.width < 680 ? -50 : 12;
    const face = Math.atan2(-28 - roninY, (roninX + 160) - roninX) + Math.sin(sec * 0.9) * 0.08;

    const previewScarf = [];
    for (let i = 0; i < 8; i++) {
      previewScarf.push({
        x: roninX - Math.cos(face) * (i * 5.2) - Math.sin(sec * 3 + i * 0.6) * 2.5,
        y: roninY - Math.sin(face) * (i * 5.2) + i * 1.6 + Math.cos(sec * 2.4 + i) * 1.8,
      });
    }

    // Subtle aim glint arc
    const tipX = roninX + Math.cos(face) * 185;
    const tipY = roninY + Math.sin(face) * 185;
    ctx.save();
    ctx.strokeStyle = t.aimLine;
    ctx.globalAlpha = 0.35 + Math.sin(sec * 2.5) * 0.12;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(roninX, roninY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.restore();

    drawCalligraphicSlash(
      ctx,
      {
        x1: roninX - 110,
        y1: roninY + 64,
        x2: tipX + 42,
        y2: tipY - 22,
        width: 18,
        life: 0.45 + 0.35 * Math.sin(sec * 1.4),
        maxLife: 1,
        iai: true,
      },
      this.themeId
    );

    const idleFoes = [
      { kind: 'ronin', x: roninX + 165, y: roninY - 46, radius: 15, aimAngle: Math.PI * 0.9, lungeTimer: 0, flashTimer: 0 },
      { kind: 'archer', x: roninX + 245, y: roninY + 70, radius: 14, aimAngle: Math.atan2(roninY - (roninY + 70), roninX - (roninX + 245)), flashTimer: 0 },
      { kind: 'warden', x: roninX + 95, y: roninY - 125, radius: 18, shieldAngle: Math.PI * 0.62, shieldHalfArc: 1.18, flashTimer: 0 },
    ];
    for (const foe of idleFoes) {
      drawEnemySilhouette(ctx, foe, this.themeId, sec);
    }

    drawRoninArt(ctx, {
      x: roninX,
      y: roninY,
      facingAngle: face,
      scarfNodes: previewScarf,
      aiming: true,
      iaiReady: false,
      perfectIai: Math.sin(sec * 2.2) > 0.55,
      themeId: this.themeId,
    });
    drawGlintStar(ctx, roninX + Math.cos(face) * 24, roninY + Math.sin(face) * 24, 12, t.bladePrimary);
  }

  _drawAimPreview(ctx, world, preview) {
    const t = this.theme;
    const p = world.player;
    const endX = world.aim.endX;
    const endY = world.aim.endY;
    const iaiGlow = world.aim.iaiReady || world.aim.perfectIai;

    ctx.save();
    ctx.lineCap = 'round';

    // Subtle corridor glow showing true hit width
    ctx.strokeStyle = iaiGlow
      ? 'rgba(245, 158, 11, 0.24)'
      : this.themeId === 'ink'
      ? 'rgba(226, 168, 75, 0.14)'
      : 'rgba(184, 130, 36, 0.16)';
    ctx.lineWidth = world.getSlashHalfWidth();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Crisp katana sightline
    ctx.strokeStyle = iaiGlow ? t.bladeIai : t.aimLine;
    ctx.lineWidth = world.aim.perfectIai ? 3.2 : iaiGlow ? 2.8 : 2;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Articulated ghost landing silhouette
    drawRoninArt(ctx, {
      x: endX,
      y: endY,
      facingAngle: world.aim.angle,
      aiming: true,
      iaiReady: world.aim.iaiReady,
      perfectIai: world.aim.perfectIai,
      themeId: this.themeId,
      alpha: 0.34,
    });

    if (world.aim.perfectIai) {
      drawGlintStar(ctx, endX, endY, 18, t.bladeIai);
    }

    ctx.save();
    if (preview.expectedCount > 0) {
      ctx.font = '800 14px "JetBrains Mono", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = world.aim.perfectIai ? t.bladeIai : t.bladePrimary;
      ctx.fillText(world.aim.perfectIai ? `居合 ×${preview.expectedCount}` : `×${preview.expectedCount}`, endX, endY - 26);
    } else if (preview.blockedIds.size > 0) {
      ctx.font = '800 12px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = t.threat;
      ctx.fillText('正盾阻挡', endX, endY - 26);
    } else if (world.aim.perfectIai) {
      ctx.font = '800 12px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = t.bladeIai;
      ctx.fillText('完美居合', endX, endY - 26);
    }
    ctx.restore();
  }

  _drawPlayer(ctx, world) {
    const t = this.theme;
    const p = world.player;

    ctx.save();
    ctx.translate(p.x, p.y);

    // Diegetic Focus Ring around player while aiming
    if (world.aim.active || p.focus < p.maxFocus * 0.98) {
      const frac = Math.max(0, p.focus / p.maxFocus);
      ctx.strokeStyle = t.floorMark;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 13, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = world.aim.perfectIai || world.aim.iaiReady ? t.bladeIai : t.bladePrimary;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 13, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * frac);
      ctx.stroke();
    }

    // Diegetic Dash Charges (crisp orbiting pip nodes beneath feet)
    const span = (p.maxCharges - 1) * 10;
    for (let i = 0; i < p.maxCharges; i++) {
      const filled = i < p.charges;
      const px = -span * 0.5 + i * 10;
      const py = p.radius + 18;
      ctx.fillStyle = filled ? t.bladePrimary : t.floorMark;
      ctx.beginPath();
      ctx.arc(px, py, filled ? 3.2 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    drawRoninArt(ctx, {
      x: p.x,
      y: p.y,
      facingAngle: p.facingAngle,
      scarfNodes: world.scarf,
      aiming: world.aim.active,
      iaiReady: world.aim.iaiReady,
      perfectIai: world.aim.perfectIai,
      invulnTimer: p.invulnTimer,
      themeId: this.themeId,
    });

    if (world.aim.perfectIai) {
      const hiltX = p.x + Math.cos(p.facingAngle) * 16;
      const hiltY = p.y + Math.sin(p.facingAngle) * 16;
      drawGlintStar(ctx, hiltX, hiltY, 15, t.bladeIai);
    }
  }

  _drawEnemy(ctx, world, e, preview) {
    const t = this.theme;
    const isLocked = preview.enemyIds.has(e.id);
    const isBlocked = preview.blockedIds.has(e.id);

    ctx.save();

    // Archer trembling vermilion sightline
    if (e.kind === 'archer' && e.aimTimer > 0) {
      ctx.save();
      ctx.strokeStyle = e.aimTimer <= 0.22 ? t.bladeCore : t.threat;
      ctx.globalAlpha = e.aimTimer <= 0.22 ? 0.9 : 0.45;
      ctx.lineWidth = e.aimTimer <= 0.22 ? 2.4 : 1.3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + Math.cos(e.aimAngle) * 520, e.y + Math.sin(e.aimAngle) * 520);
      ctx.stroke();
      ctx.restore();
    }

    // Calligraphic Lock-on ring + Hanko "斬" seal around intersected enemies during aim
    if (isLocked) {
      ctx.strokeStyle = t.bladePrimary;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius + 9, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = t.threat;
      ctx.fillRect(e.x + e.radius + 4, e.y - e.radius - 14, 15, 15);
      ctx.fillStyle = '#f4f1ea';
      ctx.font = '800 10px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('斬', e.x + e.radius + 11.5, e.y - e.radius - 6);
    } else if (isBlocked) {
      ctx.strokeStyle = t.wardenSteel;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius + 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (e.kind === 'oni') {
      if (e.stunTimer > 0) {
        ctx.strokeStyle = t.bladePrimary;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 16, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if ((e.kind === 'ronin' || e.kind === 'twins') && e.lungeTimer > 0.25) {
      ctx.strokeStyle = t.bladeCore;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius + 8, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();

    drawEnemySilhouette(ctx, e, this.themeId, world.simTime);

    if (e.kind === 'oni') {
      ctx.save();
      const barW = 76;
      const bx = e.x - barW * 0.5;
      const by = e.y - e.radius - 26;
      ctx.fillStyle = t.floorMark;
      ctx.fillRect(bx, by, barW, 5);
      ctx.fillStyle = t.bossCore;
      ctx.fillRect(bx, by, barW * Math.max(0, e.hp / e.maxHp), 5);
      ctx.restore();
    }
  }
}
