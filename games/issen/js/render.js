import { THEMES } from './constants.js';

/**
 * Tactile Sumi-Ink & Washi Paper Canvas 2D Renderer for 《一闪 · ISSEN》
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

    this._grainCanvas = null;
    this._grainPattern = null;
  }

  setTheme(themeId) {
    if (!THEMES[themeId]) return;
    this.themeId = themeId;
    this.theme = THEMES[themeId];
    this._grainPattern = null;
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

    // Dynamically match arena aspect to viewport orientation so desktop and 390px phone both feel spacious!
    const topHudMargin = 62;
    const availH = Math.max(240, this.height - topHudMargin - 20);
    const availW = Math.max(240, this.width - 28);

    if (this.height > this.width * 1.05) {
      // Portrait mobile: vertical dojo (300 x 470 approx)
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
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.camX) / this.scale,
      y: (sy - this.camY) / this.scale,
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
      img.data[i + 3] = n > 205 ? (isPaper ? 11 : 7) : 0;
    }
    gCtx.putImageData(img, 0, 0);
    this._grainCanvas = gCanvas;
    this._grainPattern = this.ctx.createPattern(gCanvas, 'repeat');
    return this._grainPattern;
  }

  render(world) {
    const ctx = this.ctx;
    const t = this.theme;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Tactile Sumi-Ink or Washi Paper Background
    const bgGrad = ctx.createRadialGradient(
      this.camX,
      this.camY,
      40,
      this.camX,
      this.camY,
      Math.max(this.width, this.height) * 0.78
    );
    bgGrad.addColorStop(0, t.bg);
    bgGrad.addColorStop(1, t.bgEdge);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    const pat = this._ensureGrainPattern();
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // Bullet-time subtle vignette darkening around screen edges
    if (world.aim.active && world.player.focus > 0) {
      const vig = ctx.createRadialGradient(
        this.camX,
        this.camY,
        Math.min(this.width, this.height) * 0.25,
        this.camX,
        this.camY,
        Math.max(this.width, this.height) * 0.72
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, this.themeId === 'ink' ? 'rgba(0,0,0,0.52)' : 'rgba(20,16,10,0.22)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // Shake offset
    let sx = 0;
    let sy = 0;
    if (world.shakeTime > 0) {
      sx = (Math.random() - 0.5) * 2 * world.shakeAmp;
      sy = (Math.random() - 0.5) * 2 * world.shakeAmp;
    }

    ctx.translate(this.camX + sx, this.camY + sy);
    ctx.scale(this.scale, this.scale);

    // 2. Dojo Floor & Subtle Concentric Ink Rings
    const aw = world.halfW * 2;
    const ah = world.halfH * 2;
    ctx.fillStyle = t.arenaFill;
    ctx.strokeStyle = t.arenaBorder;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-world.halfW, -world.halfH, aw, ah, 12);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = t.floorMark;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(world.halfW, world.halfH) * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(world.halfW, world.halfH) * 0.76, 0, Math.PI * 2);
    ctx.stroke();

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

    // 4. Bisected Enemy Polygon Corpses
    for (const c of world.corpses) {
      const a = Math.max(0, c.life / c.maxLife);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle);
      ctx.globalAlpha = a * 0.88;
      ctx.fillStyle = c.kind === 'warden' ? t.wardenSteel : t.threat;
      ctx.beginPath();
      if (c.side < 0) {
        ctx.arc(0, 0, c.radius, 0, Math.PI);
      } else {
        ctx.arc(0, 0, c.radius, Math.PI, Math.PI * 2);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 5. Afterimage Pending Echo Paths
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

    // 6. Enemy Beams & Archer Sightlines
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

    // 7. Twins Connection Tethers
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

    // 8. Aim Preview Corridor & Lock-on Reticles
    const preview = world.getAimPreview();
    if (world.aim.active) {
      this._drawAimPreview(ctx, world, preview);
    }

    // 9. Enemies & Boss
    for (const e of world.enemies) {
      if (e.dead) continue;
      this._drawEnemy(ctx, world, e, preview);
    }

    // 10. Projectiles & Counter-Shards & Crescent Waves
    for (const p of world.projectiles) {
      const locked = preview.orbIds.has(p.id);
      ctx.save();
      ctx.fillStyle = locked ? t.bladeCore : t.threat;
      ctx.strokeStyle = locked ? t.parry : t.bladeCore;
      ctx.lineWidth = locked ? 2.8 : 1.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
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
      ctx.moveTo(14, 0);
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

    // 11. Slash Arcs & Shockwave Rings
    for (const arc of world.slashArcs) {
      const a = Math.max(0, arc.life / arc.maxLife);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = a;
      ctx.strokeStyle = arc.iai ? t.bladeIai : t.bladePrimary;
      ctx.lineWidth = arc.width * a;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();

      ctx.strokeStyle = t.bladeCore;
      ctx.lineWidth = Math.max(2, arc.width * 0.35 * a);
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();
      ctx.restore();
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

    // 12. Particles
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

    // 13. The Ronin Player + Diegetic Charges & Bullet-Time Focus Ring
    this._drawPlayer(ctx, world);

    // 14. Floating Callouts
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

    // Impact Flash Overlay
    if (world.flashAlpha > 0) {
      ctx.fillStyle = this.themeId === 'ink'
        ? `rgba(244, 241, 234, ${world.flashAlpha})`
        : `rgba(20, 21, 26, ${world.flashAlpha * 0.65})`;
      ctx.fillRect(-world.halfW * 2, -world.halfH * 2, world.halfW * 4, world.halfH * 4);
    }

    ctx.restore();
  }

  _drawAimPreview(ctx, world, preview) {
    const t = this.theme;
    const p = world.player;
    const endX = world.aim.endX;
    const endY = world.aim.endY;

    ctx.save();
    ctx.lineCap = 'round';

    // Subtle corridor glow showing true hit width
    ctx.strokeStyle = world.aim.iaiReady
      ? 'rgba(245, 158, 11, 0.22)'
      : this.themeId === 'ink'
      ? 'rgba(226, 168, 75, 0.14)'
      : 'rgba(184, 130, 36, 0.16)';
    ctx.lineWidth = world.getSlashHalfWidth();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Crisp katana sightline
    ctx.strokeStyle = world.aim.iaiReady ? t.bladeIai : t.aimLine;
    ctx.lineWidth = world.aim.iaiReady ? 3 : 2;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ghost landing silhouette
    ctx.strokeStyle = world.aim.iaiReady ? t.bladeIai : t.aimLine;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(endX, endY, p.radius, 0, Math.PI * 2);
    ctx.stroke();

    // Multi-kill count indicator right beside cursor endpoint
    if (preview.expectedCount > 0) {
      ctx.font = '800 14px "JetBrains Mono", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = t.bladePrimary;
      ctx.fillText(`×${preview.expectedCount}`, endX, endY - 22);
    } else if (preview.blockedIds.size > 0) {
      ctx.font = '800 12px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = t.threat;
      ctx.fillText('正盾阻挡', endX, endY - 22);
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
      ctx.arc(0, 0, p.radius + 11, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = world.aim.iaiReady ? t.bladeIai : t.bladePrimary;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 11, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * frac);
      ctx.stroke();
    }

    // Diegetic Dash Charges (crisp orbiting pip nodes beneath feet)
    const span = (p.maxCharges - 1) * 10;
    for (let i = 0; i < p.maxCharges; i++) {
      const filled = i < p.charges;
      const px = -span * 0.5 + i * 10;
      const py = p.radius + 16;
      ctx.fillStyle = filled ? t.bladePrimary : t.floorMark;
      ctx.beginPath();
      ctx.arc(px, py, filled ? 3.2 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ronin Diamond / Blade Silhouette oriented toward facingAngle
    if (p.invulnTimer > 0 && Math.floor(p.invulnTimer * 18) % 2 === 1) {
      ctx.globalAlpha = 0.55;
    }
    ctx.rotate(p.facingAngle);
    ctx.fillStyle = t.roninFill;
    ctx.strokeStyle = world.aim.iaiReady ? t.bladeIai : t.roninStroke;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-4, -12);
    ctx.lineTo(-14, 0);
    ctx.lineTo(-4, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Katana hilt accent
    ctx.fillStyle = t.bladePrimary;
    ctx.beginPath();
    ctx.arc(-2, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawEnemy(ctx, world, e, preview) {
    const t = this.theme;
    const isLocked = preview.enemyIds.has(e.id);
    const isBlocked = preview.blockedIds.has(e.id);

    ctx.save();

    // Lock-on ring around intersected enemies during bullet-time aim
    if (isLocked) {
      ctx.strokeStyle = t.bladePrimary;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
    } else if (isBlocked) {
      ctx.strokeStyle = t.wardenSteel;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (e.kind === 'oni') {
      // Multi-Phase Oni Automaton Boss
      if (e.stunTimer > 0) {
        ctx.strokeStyle = t.bladePrimary;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = e.flashTimer > 0 ? t.bladeCore : t.bossCore;
      ctx.strokeStyle = t.bossArmor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3;
        const px = e.x + Math.cos(ang) * e.radius;
        const py = e.y + Math.sin(ang) * e.radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Orbiting Brass Shield Petals
      for (const pet of e.petals) {
        const px = e.x + Math.cos(pet.angle) * e.petalDist;
        const py = e.y + Math.sin(pet.angle) * e.petalDist;
        ctx.fillStyle = t.wardenSteel;
        ctx.strokeStyle = t.bossArmor;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(px, py, pet.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Boss HP segmented bar cleanly above core
      const barW = 72;
      const bx = e.x - barW * 0.5;
      const by = e.y - e.radius - 22;
      ctx.fillStyle = t.floorMark;
      ctx.fillRect(bx, by, barW, 5);
      ctx.fillStyle = t.bossCore;
      ctx.fillRect(bx, by, barW * Math.max(0, e.hp / e.maxHp), 5);
      ctx.restore();
      return;
    }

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

    // Ronin lunge telegraph ring
    if ((e.kind === 'ronin' || e.kind === 'twins') && e.lungeTimer > 0.25) {
      ctx.strokeStyle = t.bladeCore;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius + 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Body silhouette by archetype
    ctx.fillStyle = e.flashTimer > 0 ? t.bladeCore : e.kind === 'twins' ? t.twinsLink : t.threat;
    ctx.strokeStyle = t.bg;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (e.kind === 'archer') {
      // Sharp triangle
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.aimAngle);
      ctx.moveTo(e.radius + 3, 0);
      ctx.lineTo(-e.radius, -e.radius * 0.85);
      ctx.lineTo(-e.radius, e.radius * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (e.kind === 'ember') {
      // 4-point diamond star
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        const px = e.x + Math.cos(ang) * (e.radius + 2);
        const py = e.y + Math.sin(ang) * (e.radius + 2);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Shield Warden heavy crescent front shield arc
    if (e.kind === 'warden') {
      ctx.strokeStyle = t.wardenSteel;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius + 4, e.shieldAngle - e.shieldHalfArc, e.shieldAngle + e.shieldHalfArc);
      ctx.stroke();
    }

    ctx.restore();
  }
}
