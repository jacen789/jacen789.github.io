/**
 * 骰刃地牢 · DICEFORGE — UI 控制器、Canvas 2D 动态祭坛舞台、触控/拖拽与快捷键系统
 * 全部采用纯 DOM API 与 replaceChildren 渲染，Node 导入安全。
 */

import {
  HEROES,
  MAX_ACTIVE_SKILLS,
  RELICS,
  SKILLS,
  SLOT_RULES,
  STORAGE_KEY,
  getSkillSpec,
} from './data.js';
import { DiceForgeRun, getDailyKey } from './engine.js';
import { DiceForgeAudio } from './audio.js';

const PIP_LAYOUTS = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export function loadCareer() {
  const fallback = { bestFloor: 0, wins: 0, bestDamage: 0, daily: {} };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      bestFloor: Number(parsed.bestFloor) || 0,
      wins: Number(parsed.wins) || 0,
      bestDamage: Number(parsed.bestDamage) || 0,
      daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
    };
  } catch {
    return fallback;
  }
}

export function saveCareer(career) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(career));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * 构建 3×3 点数矩阵 DOM 节点（零 innerHTML）
 */
function buildPipsElement(value) {
  const grid = document.createElement('span');
  grid.className = 'df-pips';
  grid.setAttribute('aria-hidden', 'true');
  const active = new Set(PIP_LAYOUTS[value] || PIP_LAYOUTS[1]);
  for (let i = 0; i < 9; i++) {
    const cell = document.createElement('span');
    if (active.has(i)) {
      cell.className = 'df-pip';
    }
    grid.appendChild(cell);
  }
  return grid;
}

/**
 * Canvas 2D 黑曜祭坛与动态怪物/首领渲染舞台
 */
class ArenaStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 960;
    this.height = 256;
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = 0;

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
  }

  syncState(snapshot) {
    this.hero = snapshot.hero;
    this.player = snapshot.player;
    this.enemy = snapshot.enemy;
    this.phase = snapshot.phase;
  }

  start() {
    if (this.rafId) return;
    this.lastFrame = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      this.update(dt);
      this.draw();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  triggerShake(amount = 8) {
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
  }

  spawnVfx(side, kind = 'slash') {
    const cx = side === 'enemy' ? this.width * 0.72 : this.width * 0.27;
    const cy = this.height * 0.42;

    if (side === 'enemy') {
      this.enemyHitFlash = 1;
      this.enemyRecoil = kind === 'heavy' ? 20 : 12;
    } else {
      this.heroHitFlash = 1;
      this.heroRecoil = -12;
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
    const count = kind === 'heavy' || kind === 'limit' ? 26 : 16;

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
  }

  spawnConfetti() {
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
  }

  update(dt) {
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt * 36);
    this.enemyHitFlash = Math.max(0, this.enemyHitFlash - dt * 4.5);
    this.heroHitFlash = Math.max(0, this.heroHitFlash - dt * 4.5);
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
    if (this.shake > 0.2) {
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

    // Drifting altar embers
    for (const e of this.embers) {
      ctx.globalAlpha = e.alpha;
      ctx.fillStyle = e.hue;
      ctx.beginPath();
      ctx.arc(e.x * w, e.y * h, e.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Draw Hero Crest Emblem on Left
    if (this.hero) {
      this._drawHeroCrest(ctx, heroX, baseY - 46);
    }

    // Draw Menacing Geometric Titanium Enemy / Boss on Right
    if (this.enemy && this.enemy.hp > 0) {
      this._drawEnemy(ctx, enemyX, baseY - 46);
    }

    // Draw Slash Arcs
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

    // Draw Hit / Status Particles
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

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

/**
 * 主前端控制器
 */
class DiceForgeApp {
  constructor() {
    this.run = new DiceForgeRun();
    this.audio = new DiceForgeAudio();
    this.career = loadCareer();

    this.selectedHeroId = 'ironclad';
    this.selectedMode = this._detectInitialMode();
    this.selectedDieId = null;
    this.hoverSkillIndex = null;
    this.recommendation = null;
    this.pendingReplaceSkillId = null;
    this.toastTimer = null;
    this.rollAnimTick = 0;

    // Pointer drag state
    this.drag = {
      active: false,
      moved: false,
      dieId: null,
      pointerId: null,
      startX: 0,
      startY: 0,
      overSkillIndex: null,
    };

    this._cacheDom();
    this.stage = new ArenaStage(this.el.canvas);
    this._bindEvents();
    this._renderTitleModal();
    this.stage.start();
    this._registerServiceWorker();
  }

  _detectInitialMode() {
    if (typeof window === 'undefined') return 'classic';
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'daily' ? 'daily' : 'classic';
  }

  _cacheDom() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      actLabel: $('df-act-label'),
      floorLabel: $('df-floor-label'),
      modeBadge: $('df-mode-badge'),
      relicsStrip: $('df-relics-strip'),
      menuBtn: $('df-menu-btn'),
      hintBtn: $('df-hint-btn'),
      helpBtn: $('df-help-btn'),
      muteBtn: $('df-mute-btn'),

      canvas: $('df-stage-canvas'),
      intentBanner: $('df-intent-banner'),
      intentText: $('df-intent-text'),
      toast: $('df-toast'),

      heroName: $('df-hero-name'),
      turnPill: $('df-turn-pill'),
      heroHpText: $('df-hero-hp-text'),
      heroHpBar: $('df-hero-hp-bar'),
      heroStatuses: $('df-hero-statuses'),

      enemyName: $('df-enemy-name'),
      enemySub: $('df-enemy-sub'),
      enemyHpText: $('df-enemy-hp-text'),
      enemyHpBar: $('df-enemy-hp-bar'),
      enemyStatuses: $('df-enemy-statuses'),

      selectionHint: $('df-selection-hint'),
      buffStrip: $('df-buff-strip'),
      skillGrid: $('df-skill-grid'),

      diceCount: $('df-dice-count'),
      diceTray: $('df-dice-tray'),
      limitBtn: $('df-limit-btn'),
      limitFill: $('df-limit-fill'),
      limitName: $('df-limit-name'),
      limitStatus: $('df-limit-status'),
      endBtn: $('df-end-btn'),
      endBtnTitle: $('df-end-btn-title'),
      endBtnSub: $('df-end-btn-sub'),
      dragGhost: $('df-drag-ghost'),

      // Overlays
      titleOverlay: $('df-title-overlay'),
      modeClassic: $('df-mode-classic'),
      modeDaily: $('df-mode-daily'),
      dailySeedLabel: $('df-daily-seed-label'),
      heroGrid: $('df-hero-grid'),
      careerStrip: $('df-career-strip'),
      startBtn: $('df-start-btn'),

      rewardOverlay: $('df-reward-overlay'),
      rewardEyebrow: $('df-reward-eyebrow'),
      rewardTitle: $('df-reward-title'),
      rewardDesc: $('df-reward-desc'),
      rewardGrid: $('df-reward-grid'),
      replacePanel: $('df-replace-panel'),
      replaceTitle: $('df-replace-title'),
      replaceGrid: $('df-replace-grid'),
      rewardVitalityBtn: $('df-reward-vitality-btn'),
      rewardSkipBtn: $('df-reward-skip-btn'),

      campfireOverlay: $('df-campfire-overlay'),
      campfireDesc: $('df-campfire-desc'),
      campRestBtn: $('df-camp-rest-btn'),
      campRestDesc: $('df-camp-rest-desc'),
      forgeList: $('df-forge-list'),

      endOverlay: $('df-end-overlay'),
      endEyebrow: $('df-end-eyebrow'),
      endTitle: $('df-end-title'),
      endDesc: $('df-end-desc'),
      summaryGrid: $('df-summary-grid'),
      retryBtn: $('df-retry-btn'),
      changeHeroBtn: $('df-change-hero-btn'),

      helpOverlay: $('df-help-overlay'),
      helpCloseBtn: $('df-help-close-btn'),
      helpOkBtn: $('df-help-ok-btn'),
    };
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.stage.resize());

    // Title controls
    this.el.modeClassic.addEventListener('click', () => {
      this.audio.select();
      this.selectedMode = 'classic';
      this._renderTitleModal();
    });
    this.el.modeDaily.addEventListener('click', () => {
      this.audio.select();
      this.selectedMode = 'daily';
      this._renderTitleModal();
    });
    this.el.startBtn.addEventListener('click', () => this.startNewRun());

    // Header actions
    this.el.menuBtn.addEventListener('click', () => {
      this.audio.select();
      this._renderTitleModal();
      this.el.titleOverlay.hidden = false;
    });
    this.el.hintBtn.addEventListener('click', () => this.triggerRecommendation());
    this.el.helpBtn.addEventListener('click', () => {
      this.audio.select();
      this.el.helpOverlay.hidden = false;
    });
    this.el.helpCloseBtn.addEventListener('click', () => {
      this.el.helpOverlay.hidden = true;
    });
    this.el.helpOkBtn.addEventListener('click', () => {
      this.el.helpOverlay.hidden = true;
    });
    this.el.muteBtn.addEventListener('click', () => {
      const muted = this.audio.toggleMute();
      this.el.muteBtn.setAttribute('aria-pressed', String(muted));
      this.el.muteBtn.textContent = muted ? '✕' : '♪';
      this.showToast(muted ? '音效已静音' : '音效已开启');
    });

    // Combat actions
    this.el.limitBtn.addEventListener('click', () => this.handleLimitBreak());
    this.el.endBtn.addEventListener('click', () => this.handleEndTurn());

    // Reward actions
    this.el.rewardVitalityBtn.addEventListener('click', () => this.handlePickSkill('vitality'));
    this.el.rewardSkipBtn.addEventListener('click', () => {
      if (!this.run.skillDraftDone) {
        this.handlePickSkill(null);
      } else if (!this.run.relicDraftDone) {
        this.handlePickRelic(null);
      }
    });

    // Campfire rest
    this.el.campRestBtn.addEventListener('click', () => {
      const res = this.run.campfireRest();
      if (res.ok) {
        this.audio.campfire();
        this.showToast(`🔥 篝火休整，回复 ${res.healed} 点生命！`);
        this._syncAfterTransition();
      }
    });

    // End modal actions
    this.el.retryBtn.addEventListener('click', () => this.startNewRun());
    this.el.changeHeroBtn.addEventListener('click', () => {
      this.audio.select();
      this.el.endOverlay.hidden = true;
      this._renderTitleModal();
      this.el.titleOverlay.hidden = false;
    });

    // Global Pointer Move / Up for smooth touch & desktop drag-and-drop
    window.addEventListener('pointermove', (e) => this._onPointerMove(e));
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));
    window.addEventListener('pointercancel', () => this._cancelDrag());

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => this._onKeyDown(e));
  }

  _onKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();

    if (key === 'm') {
      this.el.muteBtn.click();
      return;
    }
    if (key === '?' || (e.shiftKey && e.key === '/')) {
      this.el.helpOverlay.hidden = !this.el.helpOverlay.hidden;
      return;
    }
    if (key === 'escape') {
      if (!this.el.helpOverlay.hidden) {
        this.el.helpOverlay.hidden = true;
        return;
      }
      if (this.selectedDieId !== null) {
        this.selectedDieId = null;
        this.recommendation = null;
        this._renderCombat();
      }
      return;
    }

    // Only process combat shortcuts when no overlay is open
    const modalOpen =
      !this.el.titleOverlay.hidden ||
      !this.el.rewardOverlay.hidden ||
      !this.el.campfireOverlay.hidden ||
      !this.el.endOverlay.hidden ||
      !this.el.helpOverlay.hidden;
    if (modalOpen || this.run.phase !== 'combat') return;

    if (key >= '1' && key <= '6') {
      const idx = Number(key) - 1;
      const die = this.run.dice[idx];
      if (die) {
        e.preventDefault();
        this._handleDieClick(die.id);
      }
      return;
    }
    if (key === 'h') {
      e.preventDefault();
      this.triggerRecommendation();
      return;
    }
    if (key === 'l') {
      e.preventDefault();
      this.handleLimitBreak();
      return;
    }
    if (key === 'e' || (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON')) {
      e.preventDefault();
      this.handleEndTurn();
    }
  }

  showToast(message, durationMs = 2600) {
    this.el.toast.textContent = message;
    this.el.toast.hidden = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.el.toast.hidden = true;
    }, durationMs);
  }

  _updateCareer(isVictory = false) {
    let changed = false;
    if (this.run.floor > this.career.bestFloor) {
      this.career.bestFloor = this.run.floor;
      changed = true;
    }
    if (this.run.stats.bestSingleHit > this.career.bestDamage) {
      this.career.bestDamage = this.run.stats.bestSingleHit;
      changed = true;
    }
    if (isVictory) {
      this.career.wins += 1;
      changed = true;
    }
    if (this.run.mode === 'daily' && this.run.dailyKey) {
      const prev = this.career.daily[this.run.dailyKey] || { cleared: false, bestFloor: 0 };
      const nextBest = Math.max(prev.bestFloor || 0, this.run.floor);
      const nextCleared = Boolean(prev.cleared || isVictory);
      if (nextBest !== prev.bestFloor || nextCleared !== prev.cleared) {
        this.career.daily[this.run.dailyKey] = { cleared: nextCleared, bestFloor: nextBest };
        changed = true;
      }
    }
    if (changed) saveCareer(this.career);
  }

  startNewRun() {
    this.audio.unlock();
    this.selectedDieId = null;
    this.recommendation = null;
    this.pendingReplaceSkillId = null;
    this.rollAnimTick += 1;

    this.run.start({
      heroId: this.selectedHeroId,
      mode: this.selectedMode,
    });

    this.el.titleOverlay.hidden = true;
    this.el.endOverlay.hidden = true;
    this.el.rewardOverlay.hidden = true;
    this.el.campfireOverlay.hidden = true;

    this.audio.roll(this.run.dice.length);
    this.showToast(`踏入黑曜地牢！遭遇 ${this.run.enemy.name}`);
    this._renderAll();
  }

  _syncAfterTransition() {
    this.selectedDieId = null;
    this.recommendation = null;
    this.pendingReplaceSkillId = null;
    this.rollAnimTick += 1;
    this._updateCareer(this.run.phase === 'victory');

    if (this.run.phase === 'combat') {
      this.audio.roll(this.run.dice.length);
    } else if (this.run.phase === 'victory') {
      this.audio.victory();
      this.stage.spawnConfetti();
    } else if (this.run.phase === 'gameover') {
      this.audio.defeat();
    }
    this._renderAll();
  }

  _applyCombatEvents(events = []) {
    let playedSound = false;
    for (const ev of events) {
      if (ev.type === 'damage') {
        this.stage.spawnVfx(ev.target, ev.vfx || 'slash');
        this.stage.spawnFloater(
          ev.target,
          `-${ev.amount}!`,
          ev.vfx === 'poison' ? '#2dd4bf' : ev.vfx === 'fire' ? '#fb923c' : '#f6ce7c',
          ev.amount >= 14
        );
        if (ev.amount >= 12) this.stage.triggerShake(10);
        else this.stage.triggerShake(5);

        if (!playedSound) {
          if (ev.vfx === 'heavy') this.audio.heavy();
          else if (ev.vfx === 'fire') this.audio.fire();
          else if (ev.vfx === 'poison') this.audio.poison();
          else this.audio.slash();
          playedSound = true;
        }
      } else if (ev.type === 'armor') {
        this.stage.spawnVfx(ev.target, 'shield');
        this.stage.spawnFloater(ev.target, `+${ev.amount} 护甲`, '#38bdf8', false);
        if (!playedSound) {
          this.audio.shield();
          playedSound = true;
        }
      } else if (ev.type === 'heal') {
        this.stage.spawnFloater('player', `+${ev.amount} 生命`, '#2dd4bf', false);
      } else if (ev.type === 'status') {
        if (ev.status === 'burn') {
          this.stage.spawnFloater(ev.target, `🔥+${ev.amount}`, '#fb923c', false);
          if (!playedSound) {
            this.audio.fire();
            playedSound = true;
          }
        } else if (ev.status === 'poison') {
          this.stage.spawnFloater(ev.target, `☠+${ev.amount}`, '#2dd4bf', false);
          if (!playedSound) {
            this.audio.poison();
            playedSound = true;
          }
        } else if (ev.status === 'frost') {
          this.stage.spawnVfx(ev.target, 'frost');
          this.stage.spawnFloater(ev.target, `❄+${ev.amount}`, '#bae6fd', false);
          if (!playedSound) {
            this.audio.frost();
            playedSound = true;
          }
        } else if (ev.status === 'lock') {
          this.stage.spawnFloater('player', `⛓ 锁骰 ${ev.amount}`, '#f43f5e', false);
        }
      } else if (ev.type === 'dot') {
        this.stage.spawnVfx(ev.target, ev.status === 'burn' ? 'fire' : 'poison');
        this.stage.spawnFloater(
          ev.target,
          `${ev.status === 'burn' ? '灼烧' : '剧毒'} -${ev.amount}`,
          ev.status === 'burn' ? '#fb923c' : '#2dd4bf',
          false
        );
      } else if (ev.type === 'enemy_attack') {
        const blockedAll = ev.hpLost === 0 && ev.blocked > 0;
        this.audio.enemyHit(blockedAll);
        this.stage.spawnVfx('player', blockedAll ? 'shield' : 'heavy');
        this.stage.triggerShake(blockedAll ? 4 : 11);
        this.stage.spawnFloater(
          'player',
          blockedAll ? `格挡 ${ev.blocked}!` : `-${ev.hpLost}`,
          blockedAll ? '#38bdf8' : '#f43f5e',
          ev.hpLost >= 10
        );
      } else if (ev.type === 'boss_phase2') {
        this.stage.triggerShake(14);
        this.stage.spawnVfx('enemy', 'fire');
        this.showToast(`🔥 ${ev.text}`, 3600);
      } else if (ev.type === 'limit_break') {
        this.audio.limitBreak();
        this.stage.spawnVfx('player', 'limit');
        this.stage.triggerShake(10);
        playedSound = true;
      } else if (ev.type === 'unlock_die') {
        this.audio.unlockChain();
        playedSound = true;
      } else if (ev.type === 'spawn_die' && !playedSound) {
        this.audio.slot();
        playedSound = true;
      }
    }
  }

  _handleDieClick(dieId) {
    if (this.suppressNextDieClick) {
      this.suppressNextDieClick = false;
      return;
    }
    const die = this.run.dice.find((d) => d.id === dieId);
    if (!die) return;

    // Locked die interaction
    if (die.locked) {
      if (this.selectedDieId !== null && this.selectedDieId !== dieId) {
        const res = this.run.unlockDie(dieId, this.selectedDieId);
        if (res.ok) {
          this.selectedDieId = dieId;
          this.recommendation = null;
          this._applyCombatEvents(res.events);
          this.showToast(res.summary);
          this._renderCombat();
        } else {
          this.showToast(res.reason);
        }
        return;
      }
      // Direct click on locked die pays 3 HP to break chain
      const res = this.run.unlockDie(dieId, null);
      if (res.ok) {
        this.selectedDieId = dieId;
        this.recommendation = null;
        this._applyCombatEvents(res.events);
        this.showToast(res.summary);
        this._renderCombat();
      } else {
        this.showToast(`${res.reason}（可先选中一颗普通骰再点击锁定骰破锁）`);
      }
      return;
    }

    this.audio.select();
    this.selectedDieId = this.selectedDieId === dieId ? null : dieId;
    this.recommendation = null;
    this._renderCombat();
  }

  _handleSkillClick(skillIndex) {
    if (this.run.phase !== 'combat') return;

    // If user clicked the recommended skill without selecting the die yet, auto-use recommended die!
    let targetDieId = this.selectedDieId;
    if (
      targetDieId === null &&
      this.recommendation?.type === 'slot' &&
      this.recommendation.skillIndex === skillIndex
    ) {
      targetDieId = this.recommendation.dieId;
    }

    if (targetDieId === null) {
      // Friendly auto-pick if exactly 1 unlocked die is compatible with this card!
      const compatible = this.run.dice.filter((d) => this.run.canSlotDie(d.id, skillIndex).ok);
      if (compatible.length === 1) {
        targetDieId = compatible[0].id;
      } else {
        this.showToast('请先点击下方一颗黄铜骰，或直接将骰子拖入该技能槽');
        return;
      }
    }

    this._executeSlot(targetDieId, skillIndex);
  }

  _executeSlot(dieId, skillIndex) {
    const check = this.run.canSlotDie(dieId, skillIndex);
    if (!check.ok) {
      this.showToast(`无法投入：${check.reason}`);
      return;
    }

    this.audio.slot();
    const res = this.run.useDieOnSkill(dieId, skillIndex);
    if (!res.ok) {
      this.showToast(res.reason || '投入失败');
      return;
    }

    this.selectedDieId = null;
    this.recommendation = null;
    this._applyCombatEvents(res.events);
    this.showToast(res.summary);
    this._updateCareer(this.run.phase === 'victory');

    if (this.run.phase === 'victory') {
      this.audio.victory();
      this.stage.spawnConfetti();
    } else if (this.run.phase === 'reward') {
      this.audio.relic();
    }
    this._renderAll();
  }

  handleLimitBreak() {
    if (!this.run.canTriggerLimitBreak()) {
      this.showToast('极限技充能尚未满 100%');
      return;
    }
    const res = this.run.triggerLimitBreak();
    if (!res.ok) return;
    this.selectedDieId = null;
    this.recommendation = null;
    this._applyCombatEvents(res.events);
    this.showToast(res.summary, 3200);
    this._updateCareer(this.run.phase === 'victory');

    if (this.run.phase === 'victory') {
      this.audio.victory();
      this.stage.spawnConfetti();
    } else if (this.run.phase === 'reward') {
      this.audio.relic();
    }
    this._renderAll();
  }

  handleEndTurn() {
    if (this.run.phase !== 'combat') return;
    const res = this.run.endPlayerTurn();
    if (!res.ok) return;

    this.selectedDieId = null;
    this.recommendation = null;
    this._applyCombatEvents(res.events);
    this._updateCareer(this.run.phase === 'victory');

    if (this.run.phase === 'combat') {
      this.rollAnimTick += 1;
      this.audio.roll(this.run.dice.length);
    } else if (this.run.phase === 'victory') {
      this.audio.victory();
      this.stage.spawnConfetti();
    } else if (this.run.phase === 'reward') {
      this.audio.relic();
    } else if (this.run.phase === 'gameover') {
      this.audio.defeat();
    }
    this._renderAll();
  }

  triggerRecommendation() {
    if (this.run.phase !== 'combat') return;
    this.audio.select();
    const rec = this.run.getRecommendedMove();
    if (!rec) return;

    this.recommendation = rec;
    if (rec.type === 'slot') {
      this.selectedDieId = rec.dieId;
    } else if (rec.type === 'unlock' && rec.sacrificeDieId) {
      this.selectedDieId = rec.sacrificeDieId;
    } else {
      this.selectedDieId = null;
    }
    this.showToast(`✦ ${rec.reason}`, 3400);
    this._renderCombat();
  }

  handlePickSkill(skillId, replaceIndex = null) {
    if (skillId && skillId !== 'vitality' && this.run.player.skills.length >= MAX_ACTIVE_SKILLS && replaceIndex === null) {
      this.audio.select();
      this.pendingReplaceSkillId = skillId;
      this._renderRewardModal();
      return;
    }

    const res = this.run.pickRewardSkill(skillId, replaceIndex);
    if (!res.ok) {
      this.showToast(res.reason);
      return;
    }
    this.audio.slot();
    this.pendingReplaceSkillId = null;
    if (res.advanced) {
      this._syncAfterTransition();
    } else {
      this._renderAll();
    }
  }

  handlePickRelic(relicId) {
    const res = this.run.pickRewardRelic(relicId);
    if (!res.ok) {
      this.showToast(res.reason);
      return;
    }
    this.audio.relic();
    if (res.advanced) {
      this._syncAfterTransition();
    } else {
      this._renderAll();
    }
  }

  // =========================================================================
  // Smooth Pointer Drag-and-Drop (Desktop Mouse + Touch)
  // =========================================================================

  _onDiePointerDown(e, die) {
    if (e.button !== undefined && e.button !== 0) return;
    if (die.locked) return; // Locked dice use click interaction directly
    this.drag = {
      active: true,
      moved: false,
      dieId: die.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      overSkillIndex: null,
    };
  }

  _onPointerMove(e) {
    if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
    const dx = e.clientX - this.drag.startX;
    const dy = e.clientY - this.drag.startY;
    if (!this.drag.moved && Math.hypot(dx, dy) > 8) {
      this.drag.moved = true;
      this.selectedDieId = this.drag.dieId;
      this.recommendation = null;
      const die = this.run.dice.find((d) => d.id === this.drag.dieId);
      if (die) {
        this._showDragGhost(die, e.clientX, e.clientY);
        this._renderCombat();
      }
    }
    if (!this.drag.moved) return;

    this.el.dragGhost.style.left = `${e.clientX}px`;
    this.el.dragGhost.style.top = `${e.clientY}px`;

    // Hit-test skill card under pointer
    const hitEl = document.elementFromPoint(e.clientX, e.clientY);
    const cardEl = hitEl?.closest?.('[data-skill-index]');
    const nextIdx = cardEl ? Number(cardEl.dataset.skillIndex) : null;
    if (nextIdx !== this.drag.overSkillIndex) {
      this.drag.overSkillIndex = nextIdx;
      this._updateDropTargetVisuals();
    }
  }

  _onPointerUp(e) {
    if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
    const wasMoved = this.drag.moved;
    const dieId = this.drag.dieId;
    this._cancelDrag();

    if (!wasMoved) {
      return; // Native click event handles 1-tap toggle cleanly
    }
    this.suppressNextDieClick = true;
    setTimeout(() => {
      this.suppressNextDieClick = false;
    }, 60);

    const hitEl = document.elementFromPoint(e.clientX, e.clientY);
    const cardEl = hitEl?.closest?.('[data-skill-index]');
    if (cardEl) {
      const idx = Number(cardEl.dataset.skillIndex);
      if (this.run.canSlotDie(dieId, idx).ok) {
        this._executeSlot(dieId, idx);
        return;
      }
      const check = this.run.canSlotDie(dieId, idx);
      this.showToast(`无法投入：${check.reason}`);
      return;
    }

    // Drop onto locked die -> sacrifice to unlock!
    const lockedDieEl = hitEl?.closest?.('[data-die-id]');
    if (lockedDieEl) {
      const targetId = Number(lockedDieEl.dataset.dieId);
      const targetDie = this.run.dice.find((d) => d.id === targetId);
      if (targetDie && targetDie.locked && targetId !== dieId) {
        const res = this.run.unlockDie(targetId, dieId);
        if (res.ok) {
          this.selectedDieId = targetId;
          this._applyCombatEvents(res.events);
          this.showToast(res.summary);
          this._renderCombat();
        }
      }
    }
  }

  _cancelDrag() {
    this.drag.active = false;
    this.drag.moved = false;
    this.drag.dieId = null;
    this.drag.overSkillIndex = null;
    this.el.dragGhost.hidden = true;
    this.el.dragGhost.replaceChildren();
    this._updateDropTargetVisuals();
  }

  _showDragGhost(die, x, y) {
    const ghostDie = document.createElement('div');
    ghostDie.className = `df-die${die.golden ? ' is-golden' : ''}`;
    ghostDie.dataset.value = String(die.value);
    ghostDie.appendChild(buildPipsElement(die.value));
    this.el.dragGhost.replaceChildren(ghostDie);
    this.el.dragGhost.style.left = `${x}px`;
    this.el.dragGhost.style.top = `${y}px`;
    this.el.dragGhost.hidden = false;
  }

  _updateDropTargetVisuals() {
    const cards = this.el.skillGrid.querySelectorAll('[data-skill-index]');
    for (const card of cards) {
      const idx = Number(card.dataset.skillIndex);
      const isOver =
        this.drag.active &&
        this.drag.moved &&
        this.drag.overSkillIndex === idx &&
        this.run.canSlotDie(this.drag.dieId, idx).ok;
      card.classList.toggle('is-drop-target', Boolean(isOver));
    }
  }

  // =========================================================================
  // Rendering Methods (100% DOM API + replaceChildren, ZERO innerHTML)
  // =========================================================================

  _renderAll() {
    const snap = this.run.getSnapshot();
    this.stage.syncState(snap);

    this._renderHeader(snap);
    this._renderCombat();

    this.el.rewardOverlay.hidden = snap.phase !== 'reward';
    this.el.campfireOverlay.hidden = snap.phase !== 'campfire';
    this.el.endOverlay.hidden = snap.phase !== 'victory' && snap.phase !== 'gameover';

    if (snap.phase === 'reward') this._renderRewardModal();
    if (snap.phase === 'campfire') this._renderCampfireModal();
    if (snap.phase === 'victory' || snap.phase === 'gameover') this._renderEndModal(snap);
  }

  _renderHeader(snap) {
    this.el.actLabel.textContent = snap.actName || '第 1 幕';
    this.el.floorLabel.textContent = `${snap.floor} / ${snap.totalFloors} 层 · ${snap.floorTitle}`;
    this.el.modeBadge.hidden = snap.mode !== 'daily';
    if (snap.mode === 'daily') {
      this.el.modeBadge.textContent = `每日 ${snap.dailyKey}`;
    }

    // Relics strip
    const relicNodes = [];
    const relics = snap.player?.relics || [];
    if (relics.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'df-relic-empty';
      empty.textContent = '击败精英获取圣物';
      relicNodes.push(empty);
    } else {
      for (const rId of relics) {
        const def = RELICS[rId];
        if (!def) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'df-relic-chip';
        btn.title = `${def.name}：${def.desc}`;
        btn.textContent = `${def.icon} ${def.name}`;
        btn.addEventListener('click', () => {
          this.audio.select();
          this.showToast(`${def.icon}【${def.name}】${def.desc}`, 3800);
        });
        relicNodes.push(btn);
      }
    }
    this.el.relicsStrip.replaceChildren(...relicNodes);
  }

  _renderCombat() {
    const snap = this.run.getSnapshot();
    if (!snap.player || !snap.hero) return;
    this.stage.syncState(snap);

    // Player HUD
    this.el.heroName.textContent = snap.hero.name;
    this.el.turnPill.textContent = `回合 ${snap.turn} · 骰容 ${snap.player.diceCount}`;
    this.el.heroHpText.textContent = `${snap.player.hp} / ${snap.player.maxHp}`;
    const heroPct = Math.max(0, Math.min(100, (snap.player.hp / snap.player.maxHp) * 100));
    this.el.heroHpBar.style.width = `${heroPct}%`;

    const heroPills = [];
    if (snap.player.armor > 0) heroPills.push(this._makeStatPill(`🛡 ${snap.player.armor}`, 'armor'));
    if (snap.player.nextMultiplier > 1) {
      heroPills.push(this._makeStatPill(`✦ 下张 ×${snap.player.nextMultiplier}`, 'mult'));
    }
    if (snap.player.burn > 0) heroPills.push(this._makeStatPill(`🔥 ${snap.player.burn}`, 'burn'));
    if (snap.player.poison > 0) heroPills.push(this._makeStatPill(`☠ ${snap.player.poison}`, 'poison'));
    this.el.heroStatuses.replaceChildren(...heroPills);

    // Buff strip near skills header
    const buffNodes = [];
    if (snap.player.nextMultiplier > 1) {
      buffNodes.push(this._makeStatPill(`⚡ 倍增激活：下张技能 ×${snap.player.nextMultiplier}`, 'mult'));
    }
    this.el.buffStrip.replaceChildren(...buffNodes);

    // Enemy HUD & Intent Banner
    if (snap.enemy) {
      this.el.enemyName.textContent = snap.enemy.name;
      this.el.enemySub.textContent = snap.enemy.phase === 2 ? '第二阶段 · 熔核暴走' : snap.enemy.title;
      this.el.enemySub.classList.toggle('is-phase2', snap.enemy.phase === 2);
      this.el.enemyHpText.textContent = `${snap.enemy.hp} / ${snap.enemy.maxHp}`;
      const enemyPct = Math.max(0, Math.min(100, (snap.enemy.hp / snap.enemy.maxHp) * 100));
      this.el.enemyHpBar.style.width = `${enemyPct}%`;

      this.el.intentBanner.hidden = false;
      this.el.intentText.textContent = snap.enemy.intentText;
      const intentType = snap.enemy.intent?.type || 'attack';
      this.el.intentBanner.classList.toggle('is-defensive', intentType === 'charge');
      this.el.intentBanner.classList.toggle('is-heavy', intentType === 'heavy' || intentType === 'burn_burst');

      const enemyPills = [];
      if (snap.enemy.armor > 0) enemyPills.push(this._makeStatPill(`🛡 ${snap.enemy.armor}`, 'armor'));
      if (snap.enemy.burn > 0) enemyPills.push(this._makeStatPill(`🔥 灼烧 ${snap.enemy.burn}`, 'burn'));
      if (snap.enemy.poison > 0) enemyPills.push(this._makeStatPill(`☠ 剧毒 ${snap.enemy.poison}`, 'poison'));
      if (snap.enemy.frost > 0) enemyPills.push(this._makeStatPill(`❄ 冰霜 ${snap.enemy.frost}`, 'frost'));
      this.el.enemyStatuses.replaceChildren(...enemyPills);
    } else {
      this.el.intentBanner.hidden = true;
    }

    // Selection hint
    const selectedDie = snap.dice.find((d) => d.id === this.selectedDieId) || null;
    if (selectedDie) {
      this.el.selectionHint.textContent = `已选中 [${selectedDie.value}] 点骰 — 点击亮起的金色技能卡立即投入！`;
    } else if (snap.dice.some((d) => d.locked)) {
      this.el.selectionHint.textContent = '存在锁定骰 (⛓)：可选普通骰献祭破锁，或直接点锁定骰付 3 生命破锁';
    } else {
      this.el.selectionHint.textContent = '点选或拖拽下方黄铜骰投入技能槽（悬停可看精确数值预览）';
    }

    // Skill Cards Grid
    const skillNodes = snap.player.skills.map((inst, idx) => this._buildSkillCard(inst, idx, selectedDie));
    this.el.skillGrid.replaceChildren(...skillNodes);

    // Dice Tray
    this.el.diceCount.textContent = String(snap.dice.length);
    if (snap.dice.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'df-dice-empty';
      empty.textContent = '本回合骰子已全部投入 — 点击右侧【结束回合】迎接敌方行动！';
      this.el.diceTray.replaceChildren(empty);
    } else {
      const dieNodes = snap.dice.map((die, idx) => this._buildDieButton(die, idx));
      this.el.diceTray.replaceChildren(...dieNodes);
    }

    // Limit Break Button
    const maxCharge = snap.hero.limitBreak.maxCharge;
    const chargePct = Math.min(100, Math.round((snap.player.limitCharge / maxCharge) * 100));
    const ready = this.run.canTriggerLimitBreak();
    this.el.limitName.textContent = snap.hero.limitBreak.name;
    this.el.limitFill.style.width = `${chargePct}%`;
    this.el.limitStatus.textContent = ready ? '⚡ 就绪 · 点击或按 L 释放！' : `充能 ${chargePct}% · L`;
    this.el.limitBtn.disabled = !ready;
    this.el.limitBtn.classList.toggle('is-ready', ready);
    this.el.limitBtn.title = `${snap.hero.limitBreak.name}：${snap.hero.limitBreak.desc}`;

    // End Turn Button
    const hasUnlocked = snap.dice.some((d) => !d.locked);
    this.el.endBtn.disabled = snap.phase !== 'combat';
    this.el.endBtn.classList.toggle('is-highlight', !hasUnlocked || this.recommendation?.type === 'end_turn');
    this.el.endBtnSub.textContent = hasUnlocked ? `剩余 ${snap.dice.length} 骰 · E` : '准备就绪 · E / Enter';
  }

  _makeStatPill(text, variant) {
    const span = document.createElement('span');
    span.className = `df-stat-pill df-stat-pill--${variant}`;
    span.textContent = text;
    return span;
  }

  _buildSkillCard(inst, idx, selectedDie) {
    const spec = getSkillSpec(inst.id, inst.upgraded);
    const exhausted = !spec.reusable && inst.usedCount >= spec.maxUses;
    const check = selectedDie ? this.run.canSlotDie(selectedDie.id, idx) : null;
    const isCompat = Boolean(check && check.ok);
    const isIncompat = Boolean(selectedDie && !isCompat && !exhausted);
    const isRec = this.recommendation?.type === 'slot' && this.recommendation.skillIndex === idx;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'df-skill-card';
    btn.dataset.skillIndex = String(idx);
    btn.dataset.cat = spec.category;

    if (inst.upgraded) btn.classList.add('is-upgraded');
    if (exhausted) btn.classList.add('is-used');
    if (isCompat) btn.classList.add('is-compatible');
    if (isIncompat) btn.classList.add('is-incompatible');
    if (isRec) btn.classList.add('is-recommended');

    // Top row: Icon + Name + Slot Well
    const top = document.createElement('div');
    top.className = 'df-card-top';

    const nameWrap = document.createElement('div');
    nameWrap.className = 'df-card-name-wrap';

    const iconSpan = document.createElement('span');
    iconSpan.className = 'df-card-icon';
    iconSpan.setAttribute('aria-hidden', 'true');
    iconSpan.textContent = spec.icon;

    const titleSpan = document.createElement('strong');
    titleSpan.className = 'df-card-title';
    titleSpan.textContent = spec.name;

    nameWrap.append(iconSpan, titleSpan);

    const slotWell = document.createElement('span');
    slotWell.className = 'df-slot-well';
    slotWell.textContent =
      spec.slotRule === 'countdown' ? `⏳ ${inst.countdownLeft}` : SLOT_RULES[spec.slotRule]?.label || '任意';

    top.append(nameWrap, slotWell);

    // Description
    const desc = document.createElement('p');
    desc.className = 'df-card-desc';
    desc.textContent = spec.desc;

    // Footer: tags OR live numeric preview when die selected
    const foot = document.createElement('div');
    foot.className = 'df-card-foot';

    if (isCompat && selectedDie) {
      const preview = this.run.previewDieOnSkill(selectedDie.id, idx);
      const badge = document.createElement('span');
      badge.className = 'df-card-preview';
      badge.textContent = `▶ ${preview.summary}`;
      foot.appendChild(badge);
    } else {
      const tags = document.createElement('div');
      tags.className = 'df-card-tags';

      if (exhausted) {
        const t = document.createElement('span');
        t.className = 'df-tag df-tag--used';
        t.textContent = '本回合已触发';
        tags.appendChild(t);
      } else if (spec.reusable) {
        const t = document.createElement('span');
        t.className = 'df-tag df-tag--reusable';
        t.textContent = spec.slotRule === 'countdown' ? '可连续充能' : '∞ 可无限连击';
        tags.appendChild(t);
      } else if (spec.maxUses > 1) {
        const t = document.createElement('span');
        t.className = 'df-tag';
        t.textContent = `剩余 ${spec.maxUses - inst.usedCount}/${spec.maxUses} 次`;
        tags.appendChild(t);
      }

      if (spec.slotRule === 'countdown') {
        const cd = document.createElement('span');
        cd.className = 'df-tag df-tag--countdown';
        cd.textContent = `进度 ${spec.countdown - inst.countdownLeft}/${spec.countdown}`;
        tags.appendChild(cd);
      }

      foot.appendChild(tags);
    }

    btn.append(top, desc, foot);
    btn.addEventListener('click', () => this._handleSkillClick(idx));
    return btn;
  }

  _buildDieButton(die, idx) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'df-die';
    btn.dataset.dieId = String(die.id);
    btn.dataset.value = String(die.value);
    btn.setAttribute(
      'aria-label',
      `${die.locked ? '锁定' : ''}${die.golden ? '黄金' : ''}骰子 ${die.value} 点（快捷键 ${idx + 1}）`
    );
    btn.setAttribute('aria-pressed', String(this.selectedDieId === die.id));

    if (die.golden) btn.classList.add('is-golden');
    if (die.locked) btn.classList.add('is-locked');
    if (this.selectedDieId === die.id) btn.classList.add('is-selected');
    if (
      (this.recommendation?.type === 'slot' && this.recommendation.dieId === die.id) ||
      (this.recommendation?.type === 'unlock' &&
        (this.recommendation.dieId === die.id || this.recommendation.sacrificeDieId === die.id))
    ) {
      btn.classList.add('is-recommended');
    }

    if (die.fresh) {
      btn.classList.add('is-rolling');
      btn.style.animationDelay = `${idx * 48}ms`;
      die.fresh = false;
    }

    const keyTag = document.createElement('span');
    keyTag.className = 'df-die-key';
    keyTag.textContent = String(idx + 1);

    btn.append(keyTag, buildPipsElement(die.value));

    if (die.locked) {
      const lock = document.createElement('span');
      lock.className = 'df-die-lock-badge';
      lock.setAttribute('aria-hidden', 'true');
      lock.textContent = '⛓';
      btn.appendChild(lock);
    }

    btn.addEventListener('pointerdown', (e) => this._onDiePointerDown(e, die));
    btn.addEventListener('click', () => this._handleDieClick(die.id));
    return btn;
  }

  _renderTitleModal() {
    const today = getDailyKey();
    this.el.dailySeedLabel.textContent = `今日种子 ${today} · 固定骰运`;
    this.el.modeClassic.classList.toggle('is-active', this.selectedMode === 'classic');
    this.el.modeClassic.setAttribute('aria-checked', String(this.selectedMode === 'classic'));
    this.el.modeDaily.classList.toggle('is-active', this.selectedMode === 'daily');
    this.el.modeDaily.setAttribute('aria-checked', String(this.selectedMode === 'daily'));

    // Hero cards
    const heroNodes = HEROES.map((h) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'df-hero-card';
      btn.role = 'radio';
      btn.setAttribute('aria-checked', String(h.id === this.selectedHeroId));
      btn.style.setProperty('--hero-accent', h.accent);
      if (h.id === this.selectedHeroId) btn.classList.add('is-selected');

      const head = document.createElement('div');
      head.className = 'df-hero-card-head';
      const title = document.createElement('strong');
      title.textContent = h.name;
      const badge = document.createElement('span');
      badge.className = 'df-hero-badge';
      badge.textContent = h.badge;
      head.append(title, badge);

      const stats = document.createElement('div');
      stats.className = 'df-hero-stats';
      const hpSpan = document.createElement('span');
      hpSpan.textContent = `❤ ${h.maxHp} 生命`;
      const diceSpan = document.createElement('span');
      diceSpan.textContent = `🎲 ${h.baseDice}→${h.maxDice} 骰`;
      stats.append(hpSpan, diceSpan);

      const lb = document.createElement('div');
      lb.className = 'df-hero-lb';
      lb.textContent = `⚡ ${h.limitBreak.name}：${h.limitBreak.shortDesc}`;

      const skRow = document.createElement('div');
      skRow.className = 'df-hero-skills';
      for (const skId of h.starterSkills) {
        const pill = document.createElement('span');
        pill.className = 'df-mini-pill';
        pill.textContent = SKILLS[skId]?.name || skId;
        skRow.appendChild(pill);
      }

      btn.append(head, stats, lb, skRow);
      btn.addEventListener('click', () => {
        this.audio.select();
        this.selectedHeroId = h.id;
        this._renderTitleModal();
      });
      return btn;
    });
    this.el.heroGrid.replaceChildren(...heroNodes);

    // Career strip
    const todayRec = this.career.daily[today];
    const dailyText = todayRec?.cleared
      ? '已通关'
      : todayRec?.bestFloor
        ? `第 ${todayRec.bestFloor} 层`
        : '未挑战';
    const items = [
      ['最高层数', `${this.career.bestFloor} / 9 层`],
      ['通关次数', `${this.career.wins} 次`],
      ['单次最高伤', `${this.career.bestDamage}`],
      ['今日每日', dailyText],
    ];
    const careerNodes = items.map(([k, v]) => {
      const box = document.createElement('div');
      box.className = 'df-career-item';
      const label = document.createElement('span');
      label.textContent = k;
      const val = document.createElement('strong');
      val.textContent = v;
      box.append(label, val);
      return box;
    });
    this.el.careerStrip.replaceChildren(...careerNodes);
  }

  _renderRewardModal() {
    const snap = this.run.getSnapshot();
    const pickingSkill = !snap.skillDraftDone;

    if (pickingSkill) {
      this.el.rewardEyebrow.textContent = 'BATTLE VICTORY · 技能三选一';
      this.el.rewardTitle.textContent = '凯旋！挑选一张新战技卡';
      this.el.rewardDesc.textContent =
        snap.player.skills.length >= MAX_ACTIVE_SKILLS
          ? '你的技能槽已满（6/6），点选新卡后可指定替换旧卡，或选择熔铸精魄。'
          : '从以下 3 张铭文技能卡中择一加入你的战斗构筑。';
      this.el.rewardVitalityBtn.hidden = false;

      const cards = snap.pendingSkillChoices.map((skillId) => {
        const spec = getSkillSpec(skillId, false);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'df-reward-card';
        if (this.pendingReplaceSkillId === skillId) btn.classList.add('is-picked');

        const head = document.createElement('div');
        head.className = 'df-reward-card-head';
        const title = document.createElement('strong');
        title.textContent = `${spec.icon} ${spec.name}`;
        const rule = document.createElement('span');
        rule.className = 'df-slot-well';
        rule.textContent =
          spec.slotRule === 'countdown' ? `⏳ ${spec.countdown}` : SLOT_RULES[spec.slotRule]?.label || '任意';
        head.append(title, rule);

        const desc = document.createElement('p');
        desc.textContent = spec.desc;

        btn.append(head, desc);
        btn.addEventListener('click', () => this.handlePickSkill(skillId));
        return btn;
      });
      this.el.rewardGrid.replaceChildren(...cards);

      // Optional skill replacement picker when full
      if (this.pendingReplaceSkillId && snap.player.skills.length >= MAX_ACTIVE_SKILLS) {
        this.el.replacePanel.hidden = false;
        const incoming = SKILLS[this.pendingReplaceSkillId];
        this.el.replaceTitle.textContent = `请选择要被【${incoming.name}】替换的现有技能：`;
        const repNodes = snap.player.skills.map((inst, idx) => {
          const spec = getSkillSpec(inst.id, inst.upgraded);
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'df-replace-btn';
          b.textContent = `替换：${spec.icon} ${spec.name}`;
          b.addEventListener('click', () => this.handlePickSkill(this.pendingReplaceSkillId, idx));
          return b;
        });
        this.el.replaceGrid.replaceChildren(...repNodes);
      } else {
        this.el.replacePanel.hidden = true;
      }
    } else {
      // Relic Chest 3-choose-1
      this.el.rewardEyebrow.textContent = 'ELITE TREASURE · 圣物宝箱';
      this.el.rewardTitle.textContent = '开启黄金宝箱！择一圣物';
      this.el.rewardDesc.textContent = '每件圣物都将永久改写你在本次地牢中的战斗法则！';
      this.el.rewardVitalityBtn.hidden = true;
      this.el.replacePanel.hidden = true;

      const cards = snap.pendingRelicChoices.map((relicId) => {
        const def = RELICS[relicId];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'df-reward-card';

        const head = document.createElement('div');
        head.className = 'df-reward-card-head';
        const title = document.createElement('strong');
        title.textContent = `${def.icon} ${def.name}`;
        head.appendChild(title);

        const desc = document.createElement('p');
        desc.textContent = def.desc;

        btn.append(head, desc);
        btn.addEventListener('click', () => this.handlePickRelic(relicId));
        return btn;
      });
      this.el.rewardGrid.replaceChildren(...cards);
    }
  }

  _renderCampfireModal() {
    const snap = this.run.getSnapshot();
    const healAmt = Math.max(1, Math.round(snap.player.maxHp * 0.35));
    const plan = this.run.getCurrentFloorInfo();

    this.el.campfireDesc.textContent = plan?.grantDiceOnExit
      ? '整备完毕跨入下一幕时，你的每回合骰子上限还将永久 +1！'
      : '在迎战黑曜熔炉领主前做好最后整备：回复生命或锻造一张黄金 + 技能！';

    this.el.campRestDesc.textContent = `回复 35% 最大生命（+${healAmt} HP，当前 ${snap.player.hp}/${snap.player.maxHp}）`;

    const forgeNodes = snap.player.skills.map((inst, idx) => {
      const baseSpec = getSkillSpec(inst.id, false);
      const upSpec = getSkillSpec(inst.id, true);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'df-forge-item';
      btn.disabled = inst.upgraded;

      const title = document.createElement('strong');
      title.textContent = inst.upgraded
        ? `${upSpec.icon} ${upSpec.name}（已锻造）`
        : `${baseSpec.icon} ${baseSpec.name} → ${upSpec.name}`;

      const detail = document.createElement('small');
      detail.textContent = inst.upgraded ? upSpec.desc : `升级后：${upSpec.desc}`;

      btn.append(title, detail);
      if (!inst.upgraded) {
        btn.addEventListener('click', () => {
          const res = this.run.forgeUpgradeSkill(idx);
          if (res.ok) {
            this.audio.forge();
            this.showToast(`⚒ 锻造完成！【${res.skillName}】焕发黄金光辉！`);
            this._syncAfterTransition();
          }
        });
      }
      return btn;
    });
    this.el.forgeList.replaceChildren(...forgeNodes);
  }

  _renderEndModal(snap) {
    const isWin = snap.phase === 'victory';
    this.el.endEyebrow.textContent = isWin ? 'VICTORY · 熔炉征服者' : 'DEFEATED · 祭坛陷落';
    this.el.endTitle.textContent = isWin ? '征服黑曜熔炉！' : '止步于黑曜深渊';
    this.el.endDesc.textContent = isWin
      ? `${snap.hero.name} 击溃了黑曜熔炉领主，成功通关全部 9 层地牢！`
      : `${snap.hero.name} 在第 ${snap.floor} 层倒在了 ${snap.enemy?.name || '强敌'} 面前，调整构筑再来一战！`;

    const summaryItems = [
      ['出战英雄', snap.hero.name],
      ['抵达层数', `${snap.floor} / ${snap.totalFloors} 层`],
      ['击败强敌', `${snap.stats.enemiesDefeated} 名`],
      ['单击最高伤', `${snap.stats.bestSingleHit}`],
      ['累计伤害', `${snap.stats.totalDamageDealt}`],
      ['收集圣物', `${snap.player.relics.length} 件`],
    ];
    const nodes = summaryItems.map(([k, v]) => {
      const box = document.createElement('div');
      box.className = 'df-career-item';
      const label = document.createElement('span');
      label.textContent = k;
      const val = document.createElement('strong');
      val.textContent = v;
      box.append(label, val);
      return box;
    });
    this.el.summaryGrid.replaceChildren(...nodes);
  }

  _registerServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js?v=1', { scope: './' }).catch(() => {});
    });
  }
}

if (typeof document !== 'undefined') {
  const boot = () => {
    window.__diceForgeApp = new DiceForgeApp();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
