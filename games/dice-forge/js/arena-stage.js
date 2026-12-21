/**
 * Canvas 2D 黑曜祭坛与动态怪物/首领渲染舞台
 */
export class ArenaStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 960;
    this.height = 256;
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = 0;
    this._started = false;
    this.reducedMotion = false;

    this.hero = null;
    this.player = null;
    this.enemy = null;
    this.phase = 'title';

    this.shake = 0;
    this.enemyHitFlash = 0;
    this.enemyRecoil = 0;
    this.heroHitFlash = 0;
    this.heroRecoil = 0;

    this.embers = [];
    this.particles = [];
    this.slashes = [];
    this.floaters = [];
    this.confetti = [];

    this._seedEmbers();
    this.resize();
  }

  _seedEmbers() {
    this.embers = [];
    for (let i = 0; i < 28; i++) {
      this.embers.push({
        x: Math.random(),
        y: Math.random(),
        vy: 0.03 + Math.random() * 0.06,
        vx: (Math.random() - 0.5) * 0.02,
        r: 1.2 + Math.random() * 2.2,
        hue: Math.random() > 0.35 ? '#e2a84b' : '#38bdf8',
        alpha: 0.25 + Math.random() * 0.55,
      });
    }
  }

  _hasTransientFx() {
    return (
      this.enemyHitFlash > 0 ||
      this.heroHitFlash > 0 ||
      this.particles.length > 0 ||
      this.slashes.length > 0 ||
      this.floaters.length > 0 ||
      this.confetti.length > 0
    );
  }

  setReducedMotion(reduced) {
    this.reducedMotion = Boolean(reduced);
    if (this.reducedMotion) {
      this.shake = 0;
      this.enemyRecoil = 0;
      this.heroRecoil = 0;
    }
    this.draw();
    if (!this.reducedMotion && this._started) {
      this.start();
    }
  }

  resize() {
    if (!this.canvas || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.max(300, Math.round(rect.width));
    const h = Math.max(180, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.reducedMotion && !this.rafId) this.draw();
  }

  syncState(snapshot) {
    this.hero = snapshot.hero;
    this.player = snapshot.player;
    this.enemy = snapshot.enemy;
    this.phase = snapshot.phase;
    if (this.reducedMotion && !this.rafId) this.draw();
  }

  start() {
    this._started = true;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (this.rafId) return;
    if (this.reducedMotion && !this._hasTransientFx()) {
      this.draw();
      return;
    }
    this.lastFrame = performance.now();
    const loop = (now) => {
      if (!this._started || (typeof document !== 'undefined' && document.hidden)) {
        this.rafId = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      this.update(dt);
      this.draw();
      if (this.reducedMotion && !this._hasTransientFx()) {
        this.rafId = 0;
        return;
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  destroy() {
    this._started = false;
    this.stop();
  }

  triggerShake(amount = 8) {
    if (this.reducedMotion) return;
    this.shake = Math.min(18, Math.max(this.shake, amount));
  }

  spawnFloater(side, text, color = '#f6ce7c', big = false) {
    const baseX = side === 'enemy' ? this.width * 0.72 : this.width * 0.27;
    const baseY = this.height * 0.36;
    this.floaters.push({
      x: baseX + (Math.random() - 0.5) * 34,
      y: baseY + (Math.random() - 0.5) * 16,
      vy: -44,
      text,
      color,
      big,
      life: 1.05,
      maxLife: 1.05,
    });
    if (this._started && !this.rafId) this.start();
  }

  spawnVfx(side, kind = 'slash') {
    const cx = side === 'enemy' ? this.width * 0.72 : this.width * 0.27;
    const cy = this.height * 0.42;

    if (side === 'enemy') {
      this.enemyHitFlash = 1;
      if (!this.reducedMotion) this.enemyRecoil = kind === 'heavy' ? 20 : 12;
    } else {
      this.heroHitFlash = 1;
      if (!this.reducedMotion) this.heroRecoil = -12;
    }

    if (kind === 'slash' || kind === 'heavy') {
      this.slashes.push({
        x: cx,
        y: cy,
        angle: -0.65 + (Math.random() - 0.5) * 0.45,
        radius: kind === 'heavy' ? 68 : 48,
        color: kind === 'heavy' ? '#f6ce7c' : '#38bdf8',
        life: 0.28,
        maxLife: 0.28,
      });
    }

    const paletteMap = {
      slash: ['#f6ce7c', '#38bdf8', '#eef3fb'],
      heavy: ['#fb923c', '#f43f5e', '#f6ce7c'],
      fire: ['#fb923c', '#f43f5e', '#fde68a'],
      poison: ['#2dd4bf', '#10b981', '#99f6e4'],
      frost: ['#38bdf8', '#bae6fd', '#e0f2fe'],
      shield: ['#38bdf8', '#f6ce7c', '#bae6fd'],
      limit: ['#f6ce7c', '#fb923c', '#38bdf8'],
      lock: ['#f43f5e', '#94a3b8'],
    };
    const colors = paletteMap[kind] || paletteMap.slash;
    const baseCount = kind === 'heavy' || kind === 'limit' ? 26 : 16;
    const count = this.reducedMotion ? Math.min(6, baseCount) : baseCount;

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * (kind === 'heavy' ? 175 : 120);
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        r: 2 + Math.random() * 3.8,
        color: colors[i % colors.length],
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
      });
    }
    if (this._started && !this.rafId) this.start();
  }

  spawnConfetti() {
    if (this.reducedMotion) return;
    const colors = ['#f6ce7c', '#e2a84b', '#38bdf8', '#2dd4bf', '#fb923c'];
    for (let i = 0; i < 65; i++) {
      this.confetti.push({
        x: Math.random() * this.width,
        y: -10 - Math.random() * 90,
        vx: (Math.random() - 0.5) * 60,
        vy: 55 + Math.random() * 110,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        w: 5 + Math.random() * 5,
        h: 3 + Math.random() * 4,
        color: colors[i % colors.length],
        life: 2.6 + Math.random() * 1.4,
      });
    }
    if (this._started && !this.rafId) this.start();
  }

  update(dt) {
    if (!this.reducedMotion) {
      this.time += dt;
      this.shake = Math.max(0, this.shake - dt * 36);
      this.enemyRecoil *= Math.pow(0.015, dt);
      this.heroRecoil *= Math.pow(0.015, dt);
      for (const e of this.embers) {
        e.y -= e.vy * dt;
        e.x += e.vx * dt;
        if (e.y < -0.05) {
          e.y = 1.05;
          e.x = Math.random();
        }
      }
    } else {
      this.shake = 0;
      this.enemyRecoil = 0;
      this.heroRecoil = 0;
    }
    this.enemyHitFlash = Math.max(0, this.enemyHitFlash - dt * 4.5);
    this.heroHitFlash = Math.max(0, this.heroHitFlash - dt * 4.5);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 180 * dt;
    }

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life -= dt;
      if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
    }

    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.floaters.splice(i, 1);
        continue;
      }
      f.y += f.vy * dt;
      f.vy *= Math.pow(0.25, dt);
    }

    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.confetti.splice(i, 1);
        continue;
      }
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.vrot * dt;
    }
  }

  draw() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    if (!this.reducedMotion && this.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    // Obsidian altar floor perspective lines & glow
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#0a0f19');
    grad.addColorStop(0.65, '#111929');
    grad.addColorStop(1, '#090d14');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle stone altar slab horizon
    const floorY = h * 0.64;
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();

    // Runic ellipses beneath Hero and Enemy
    const heroX = w * 0.26 + this.heroRecoil;
    const enemyX = w * 0.72 + this.enemyRecoil;
    const baseY = h * 0.58;

    this._drawRuneCircle(ctx, heroX, baseY, 58, this.hero?.accent || '#38bdf8', 0.24);
    if (this.enemy) {
      const eColor = this.enemy.phase === 2 ? '#fb923c' : this.enemy.visual?.glow || '#f43f5e';
      this._drawRuneCircle(ctx, enemyX, baseY, this.enemy.kind === 'boss' ? 84 : 62, eColor, 0.28);
    }

    // Drifting altar embers (skipped under reduced motion)
    if (!this.reducedMotion) {
      for (const e of this.embers) {
        ctx.globalAlpha = e.alpha;
        ctx.fillStyle = e.hue;
        ctx.beginPath();
        ctx.arc(e.x * w, e.y * h, e.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Draw Hero Crest Emblem on Left
    if (this.hero) {
      this._drawHeroCrest(ctx, heroX, baseY - 46);
    }

    // Draw Menacing Geometric Titanium Enemy / Boss on Right
    if (this.enemy && this.enemy.hp > 0) {
      this._drawEnemy(ctx, enemyX, baseY - 46);
    }

    // Draw Slash Arcs & Hit Particles with additive glow
    if (this.slashes.length || this.particles.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const s of this.slashes) {
        const p = s.life / s.maxLife;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle);
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = p;
        ctx.lineWidth = 6 * p + 1.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, s.radius, -1.1, 1.1);
        ctx.stroke();
        ctx.restore();
      }
      for (const p of this.particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw Victory Confetti
    for (const c of this.confetti) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }

    // Draw Floating Damage / Shield Numbers
    for (const f of this.floaters) {
      const alpha = Math.min(1, (f.life / f.maxLife) * 1.6);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `${f.big ? 800 : 700} ${f.big ? 22 : 16}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(9, 13, 20, 0.92)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawRuneCircle(ctx, x, y, rx, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, 0.3);
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([7, 7]);
    ctx.rotate(this.time * 0.45);
    ctx.beginPath();
    ctx.arc(0, 0, rx * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawHeroCrest(ctx, cx, cy) {
    const bob = Math.sin(this.time * 2.5) * 4;
    const accent = this.hero.accent || '#e2a84b';
    ctx.save();
    ctx.translate(cx, cy + bob);

    // Armor shield dome when player has armor
    if (this.player && this.player.armor > 0) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.1)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // ×2 multiplier golden aura ring
    if (this.player && this.player.nextMultiplier > 1) {
      ctx.save();
      ctx.rotate(-this.time * 1.5);
      ctx.strokeStyle = '#f6ce7c';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 50, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (this.hero.id === 'ironclad') {
      // Brass & Titanium Tower Shield + Greatsword
      ctx.fillStyle = this.heroHitFlash > 0.2 ? '#f43f5e' : '#1e293b';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(26, -22);
      ctx.lineTo(22, 16);
      ctx.lineTo(0, 34);
      ctx.lineTo(-22, 16);
      ctx.lineTo(-26, -22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner brass chevron & forge core
      ctx.strokeStyle = '#f6ce7c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-12, -8);
      ctx.lineTo(0, 8);
      ctx.lineTo(12, -8);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, -16, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (this.hero.id === 'starflame') {
      // Orbiting Astrolabe Rings + Starflame Core
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.save();
      ctx.rotate(this.time * 1.1);
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 14, 0.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 14, -0.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const core = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
      core.addColorStop(0, '#fef08a');
      core.addColorStop(0.55, '#fb923c');
      core.addColorStop(1, 'rgba(56, 189, 248, 0.15)');
      ctx.fillStyle = this.heroHitFlash > 0.2 ? '#f43f5e' : core;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Shadowstep Twin Teal Blades + Mask Emblem
      ctx.fillStyle = this.heroHitFlash > 0.2 ? '#f43f5e' : '#0f172a';
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -32);
      ctx.lineTo(28, 0);
      ctx.lineTo(0, 30);
      ctx.lineTo(-28, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Crossed daggers
      ctx.strokeStyle = '#99f6e4';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-22, -20);
      ctx.lineTo(22, 20);
      ctx.moveTo(22, -20);
      ctx.lineTo(-22, 20);
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawEnemy(ctx, cx, cy) {
    const breath = Math.sin(this.time * 3.1) * 4.5;
    const shape = this.enemy.visual?.shape || 'sentinel';
    const primary = this.enemyHitFlash > 0.2 ? '#f8fafc' : this.enemy.visual?.primary || '#475569';
    const glow = this.enemy.phase === 2 ? '#fb923c' : this.enemy.visual?.glow || '#e2a84b';
    const eye = this.enemy.visual?.eye || '#f43f5e';
    const scale = this.enemy.kind === 'boss' ? 1.2 : this.enemy.kind === 'elite' ? 1.06 : 0.94;

    ctx.save();
    ctx.translate(cx, cy + breath);
    ctx.scale(scale, scale);

    // Status visual halos on enemy
    if (this.enemy.frost > 0) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 48, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.enemy.burn > 0) {
      ctx.fillStyle = 'rgba(251, 146, 60, 0.16)';
      ctx.beginPath();
      ctx.arc(0, 4, 42 + Math.sin(this.time * 10) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.enemy.poison > 0) {
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.55)';
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 44, this.time, this.time + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.lineWidth = 2.2;
    ctx.strokeStyle = glow;
    ctx.fillStyle = primary;

    if (shape === 'boss') {
      // 黑曜熔炉领主: Colossal spiked obsidian pauldrons + horned helm + furnace core
      // Shoulders
      ctx.beginPath();
      ctx.moveTo(-48, -14);
      ctx.lineTo(-34, -36);
      ctx.lineTo(-14, -22);
      ctx.lineTo(14, -22);
      ctx.lineTo(34, -36);
      ctx.lineTo(48, -14);
      ctx.lineTo(38, 22);
      ctx.lineTo(16, 34);
      ctx.lineTo(-16, 34);
      ctx.lineTo(-38, 22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Horned Obsidian Helm
      ctx.fillStyle = this.enemyHitFlash > 0.2 ? '#ffffff' : '#0f172a';
      ctx.beginPath();
      ctx.moveTo(-18, -24);
      ctx.lineTo(-24, -46);
      ctx.lineTo(-10, -34);
      ctx.lineTo(0, -44);
      ctx.lineTo(10, -34);
      ctx.lineTo(24, -46);
      ctx.lineTo(18, -24);
      ctx.lineTo(14, -4);
      ctx.lineTo(0, 2);
      ctx.lineTo(-14, -4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Molten Furnace Chest Core
      const corePulse = 0.8 + Math.sin(this.time * (this.enemy.phase === 2 ? 12 : 5)) * 0.2;
      ctx.fillStyle = this.enemy.phase === 2 ? '#fb923c' : '#e2a84b';
      ctx.globalAlpha = corePulse;
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.lineTo(12, 16);
      ctx.lineTo(0, 28);
      ctx.lineTo(-12, 16);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      // Glowing Crimson Slit Eyes
      ctx.fillStyle = eye;
      ctx.beginPath();
      ctx.moveTo(-11, -18);
      ctx.lineTo(-3, -15);
      ctx.lineTo(-9, -12);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(11, -18);
      ctx.lineTo(3, -15);
      ctx.lineTo(9, -12);
      ctx.closePath();
      ctx.fill();
    } else if (shape === 'arachnid') {
      // Mechanical Titanium Spider
      ctx.strokeStyle = glow;
      for (const dir of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const legY = -12 + i * 12;
          ctx.beginPath();
          ctx.moveTo(dir * 16, legY);
          ctx.lineTo(dir * 34, legY - 10 + Math.sin(this.time * 5 + i) * 3);
          ctx.lineTo(dir * 42, legY + 14);
          ctx.stroke();
        }
      }
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = eye;
      for (const ox of [-8, 0, 8]) {
        ctx.beginPath();
        ctx.arc(ox, -6, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (shape === 'colossus' || shape === 'crusher') {
      // Heavy Monolith / Furnace Hammer Golem
      ctx.beginPath();
      ctx.moveTo(-26, -34);
      ctx.lineTo(26, -34);
      ctx.lineTo(36, -6);
      ctx.lineTo(24, 30);
      ctx.lineTo(-24, 30);
      ctx.lineTo(-36, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Visor Band
      ctx.fillStyle = '#090d14';
      ctx.fillRect(-18, -18, 36, 10);
      ctx.fillStyle = eye;
      ctx.fillRect(-13, -15, 26, 4);
    } else if (shape === 'warlock') {
      // Hooded Ember Cultist
      ctx.beginPath();
      ctx.moveTo(0, -38);
      ctx.lineTo(26, 26);
      ctx.lineTo(0, 18);
      ctx.lineTo(-26, 26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#090d14';
      ctx.beginPath();
      ctx.arc(0, -10, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = eye;
      ctx.fillRect(-7, -12, 5, 3);
      ctx.fillRect(2, -12, 5, 3);
    } else {
      // Sentinel / Goblin / Warden Angular Titanium Chassis
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(28, -12);
      ctx.lineTo(20, 28);
      ctx.lineTo(-20, 28);
      ctx.lineTo(-28, -12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#090d14';
      ctx.beginPath();
      ctx.moveTo(-14, -12);
      ctx.lineTo(14, -12);
      ctx.lineTo(9, 2);
      ctx.lineTo(-9, 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = eye;
      ctx.beginPath();
      ctx.arc(-6, -5, 3.2, 0, Math.PI * 2);
      ctx.arc(6, -5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
