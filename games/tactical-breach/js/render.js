// Pure Canvas 2D diorama renderer for Tactical Breach (strictly decoupled from engine).

const TWO_PI = Math.PI * 2;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class TacticalBreachRenderer {
  constructor(canvas) {
    this.canvas = canvas || null;
    this.ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    this.width = 640;
    this.height = 640;
    this.dpr = 1;
    this.time = 0;
    this.gridSize = 8;

    // Computed layout metrics
    this.boardX = 32;
    this.boardY = 26;
    this.boardSize = 576;
    this.tileSize = 72;
    this.slabDepth = 20;

    // Ambient embers + combat VFX
    this.embers = Array.from({ length: 22 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 41) % 100) / 100,
      speed: 0.02 + (i % 5) * 0.008,
      size: 1.5 + (i % 3) * 0.9,
      phase: i * 1.1,
    }));
    this.particles = [];
    this.shockwaves = [];
    this.beams = [];
    this.arcs = [];
    this.floatingTexts = [];
    this.unitSlides = new Map(); // id -> { dx, dy, ttl, maxTtl }
    this.shakeTime = 0;
    this.shakeMag = 0;
  }

  resize(cssWidth, cssHeight, dpr = 1) {
    this.width = Math.max(260, Math.floor(cssWidth || 640));
    this.height = Math.max(260, Math.floor(cssHeight || 640));
    this.dpr = clamp(dpr || 1, 1, 2.5);

    if (this.canvas) {
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
    }

    const padX = Math.max(18, Math.round(this.width * 0.045));
    const padTop = Math.max(20, Math.round(this.height * 0.045));
    const padBottom = Math.max(32, Math.round(this.height * 0.075));
    const availW = this.width - padX * 2;
    const availH = this.height - padTop - padBottom;
    this.boardSize = Math.floor(Math.min(availW, availH) / this.gridSize) * this.gridSize;
    this.tileSize = this.boardSize / this.gridSize;
    this.boardX = Math.round((this.width - this.boardSize) * 0.5);
    this.boardY = Math.round(padTop + (availH - this.boardSize) * 0.42);
    this.slabDepth = Math.max(12, Math.round(this.tileSize * 0.28));
  }

  tileToRect(r, c) {
    return {
      x: this.boardX + c * this.tileSize,
      y: this.boardY + r * this.tileSize,
      w: this.tileSize,
      h: this.tileSize,
      cx: this.boardX + (c + 0.5) * this.tileSize,
      cy: this.boardY + (r + 0.5) * this.tileSize,
    };
  }

  pixelToTile(px, py) {
    const c = Math.floor((px - this.boardX) / this.tileSize);
    const r = Math.floor((py - this.boardY) / this.tileSize);
    if (r < 0 || r >= this.gridSize || c < 0 || c >= this.gridSize) return null;
    return { r, c };
  }

  addShake(mag = 6, duration = 0.22) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  spawnParticles(cx, cy, color, count = 12, speed = 130) {
    for (let i = 0; i < count; i += 1) {
      const ang = (TWO_PI * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        size: 2.2 + Math.random() * 3.2,
        color,
        ttl: 0.35 + Math.random() * 0.35,
        maxTtl: 0.7,
      });
    }
  }

  addFloatingText(r, c, text, color = '#f8fafc', delay = 0) {
    const rect = this.tileToRect(r, c);
    this.floatingTexts.push({
      x: rect.cx,
      y: rect.cy - this.tileSize * 0.2,
      text,
      color,
      ttl: 1.05,
      maxTtl: 1.05,
      delay,
    });
  }

  triggerEvents(events = []) {
    if (!Array.isArray(events)) return;
    for (const ev of events) {
      if (ev.type === 'mech_move' || ev.type === 'mech_undo_move') {
        const dx = (ev.from.c - ev.to.c) * this.tileSize;
        const dy = (ev.from.r - ev.to.r) * this.tileSize;
        this.unitSlides.set(ev.mechId, { dx, dy, ttl: 0.16, maxTtl: 0.16 });
        const dst = this.tileToRect(ev.to.r, ev.to.c);
        this.spawnParticles(dst.cx, dst.cy + this.tileSize * 0.22, '#38bdf8', 6, 55);
      } else if (ev.type === 'mech_attack') {
        const orig = this.tileToRect(ev.origin.r, ev.origin.c);
        const tgt = this.tileToRect(ev.target.r, ev.target.c);
        if (ev.skillId === 'shock_mortar') {
          this.arcs.push({
            x1: orig.cx,
            y1: orig.cy,
            x2: tgt.cx,
            y2: tgt.cy,
            color: '#38bdf8',
            ttl: 0.32,
            maxTtl: 0.32,
          });
          this.shockwaves.push({
            x: tgt.cx,
            y: tgt.cy,
            maxR: this.tileSize * 1.45,
            color: '#38bdf8',
            ttl: 0.38,
            maxTtl: 0.38,
          });
          this.addShake(7, 0.24);
        } else if (ev.skillId === 'pulse_push' || ev.skillId === 'pulse_pull') {
          const hitTile = ev.impactTiles[0] || ev.target;
          const endRect = this.tileToRect(hitTile.r, hitTile.c);
          this.beams.push({
            x1: orig.cx,
            y1: orig.cy,
            x2: endRect.cx,
            y2: endRect.cy,
            color: ev.skillId === 'pulse_pull' ? '#2dd4bf' : '#38bdf8',
            ttl: 0.28,
            maxTtl: 0.28,
          });
          this.addShake(4.5, 0.18);
        } else {
          this.shockwaves.push({
            x: tgt.cx,
            y: tgt.cy,
            maxR: this.tileSize * 0.85,
            color: '#e2a84b',
            ttl: 0.28,
            maxTtl: 0.28,
          });
          this.addShake(6, 0.2);
        }

        for (const p of ev.pushes || []) {
          if (!p.blocked && !p.chasmKill) {
            const dx = (p.from.c - p.to.c) * this.tileSize;
            const dy = (p.from.r - p.to.r) * this.tileSize;
            this.unitSlides.set(p.unitId, { dx, dy, ttl: 0.2, maxTtl: 0.2 });
          }
          if (p.chasmKill) {
            const cr = this.tileToRect(p.to.r, p.to.c);
            this.spawnParticles(cr.cx, cr.cy, '#fb923c', 22, 165);
            this.shockwaves.push({
              x: cr.cx,
              y: cr.cy,
              maxR: this.tileSize * 1.05,
              color: '#fb923c',
              ttl: 0.44,
              maxTtl: 0.44,
            });
            this.addFloatingText(p.to.r, p.to.c, '裂谷秒杀!', '#fb923c');
            this.addShake(8, 0.26);
          } else if (p.bumpTarget) {
            const br = this.tileToRect(p.bumpTarget.r, p.bumpTarget.c);
            this.spawnParticles(br.cx, br.cy, '#e2a84b', 14, 130);
            this.addFloatingText(p.from.r, p.from.c, '+1 撞击', '#fbbf24', 0.08);
          }
        }

        for (const d of ev.damageEvents || []) {
          if (d.chasmKill) continue;
          const dr = this.tileToRect(d.r, d.c);
          if (d.shielded) {
            this.addFloatingText(d.r, d.c, '护盾抵挡', '#2dd4bf');
            this.shockwaves.push({ x: dr.cx, y: dr.cy, maxR: this.tileSize * 0.65, color: '#2dd4bf', ttl: 0.28, maxTtl: 0.28 });
          } else if (d.amount > 0) {
            const col = d.targetKind === 'building' ? '#f43f5e' : d.bump ? '#fbbf24' : '#f8fafc';
            const label = d.targetKind === 'building' ? `电网 -${d.amount}` : `-${d.amount}`;
            this.addFloatingText(d.r, d.c, label, col, d.bump ? 0.12 : 0);
            this.spawnParticles(dr.cx, dr.cy, col, 10, 110);
          }
        }

        for (const sb of ev.savedBuildings || []) {
          const sbr = this.tileToRect(sb.r, sb.c);
          this.shockwaves.push({ x: sbr.cx, y: sbr.cy, maxR: this.tileSize * 0.78, color: '#2dd4bf', ttl: 0.4, maxTtl: 0.4 });
          this.addFloatingText(sb.r, sb.c, '电网保全!', '#2dd4bf', 0.12);
        }
      } else if (ev.type === 'enemy_attack') {
        const fromRect = this.tileToRect(ev.from.r, ev.from.c);
        for (const t of ev.targets || []) {
          const tr = this.tileToRect(t.r, t.c);
          if (ev.enemyType === 'scarab') {
            this.arcs.push({ x1: fromRect.cx, y1: fromRect.cy, x2: tr.cx, y2: tr.cy, color: '#f43f5e', ttl: 0.34, maxTtl: 0.34 });
          } else {
            this.beams.push({ x1: fromRect.cx, y1: fromRect.cy, x2: tr.cx, y2: tr.cy, color: '#f43f5e', ttl: 0.26, maxTtl: 0.26 });
          }
          this.shockwaves.push({ x: tr.cx, y: tr.cy, maxR: this.tileSize * 0.7, color: '#f43f5e', ttl: 0.3, maxTtl: 0.3 });
        }
        for (const d of ev.damageEvents || []) {
          const dr = this.tileToRect(d.r, d.c);
          if (d.shielded) {
            this.addFloatingText(d.r, d.c, '护盾抵挡', '#2dd4bf');
          } else if (d.amount > 0) {
            const label = d.targetKind === 'building' ? `电网 -${d.amount}` : d.friendlyFire ? `误伤 -${d.amount}` : `-${d.amount}`;
            const col = d.friendlyFire ? '#fbbf24' : '#f43f5e';
            this.addFloatingText(d.r, d.c, label, col);
            this.spawnParticles(dr.cx, dr.cy, col, 12, 115);
            if (d.targetKind === 'building') this.addShake(7, 0.24);
          }
        }
      } else if (ev.type === 'spawn_blocked') {
        const sr = this.tileToRect(ev.r, ev.c);
        this.shockwaves.push({ x: sr.cx, y: sr.cy, maxR: this.tileSize * 0.72, color: '#e2a84b', ttl: 0.35, maxTtl: 0.35 });
        this.addFloatingText(ev.r, ev.c, '阻断虫巢!', '#e2a84b');
      } else if (ev.type === 'turn_reset') {
        this.shockwaves.push({
          x: this.boardX + this.boardSize * 0.5,
          y: this.boardY + this.boardSize * 0.5,
          maxR: this.boardSize * 0.65,
          color: '#38bdf8',
          ttl: 0.45,
          maxTtl: 0.45,
        });
      }
    }
  }

  step(dt) {
    const delta = clamp(dt || 0.016, 0.001, 0.05);
    this.time += delta;

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - delta);
      if (this.shakeTime <= 0) this.shakeMag = 0;
    }

    for (const ember of this.embers) {
      ember.y -= ember.speed * delta;
      if (ember.y < -0.05) {
        ember.y = 1.05;
        ember.x = (ember.x + 0.37) % 1;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.ttl -= delta;
      if (p.ttl <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * delta;
      p.y += p.vy * delta;
      p.vy += 180 * delta;
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      this.shockwaves[i].ttl -= delta;
      if (this.shockwaves[i].ttl <= 0) this.shockwaves.splice(i, 1);
    }

    for (let i = this.beams.length - 1; i >= 0; i -= 1) {
      this.beams[i].ttl -= delta;
      if (this.beams[i].ttl <= 0) this.beams.splice(i, 1);
    }

    for (let i = this.arcs.length - 1; i >= 0; i -= 1) {
      this.arcs[i].ttl -= delta;
      if (this.arcs[i].ttl <= 0) this.arcs.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i -= 1) {
      const ft = this.floatingTexts[i];
      if (ft.delay > 0) {
        ft.delay -= delta;
        continue;
      }
      ft.ttl -= delta;
      ft.y -= 28 * delta;
      if (ft.ttl <= 0) this.floatingTexts.splice(i, 1);
    }

    for (const [id, slide] of this.unitSlides.entries()) {
      slide.ttl -= delta;
      if (slide.ttl <= 0) this.unitSlides.delete(id);
    }
  }

  _getSlideOffset(unitId) {
    const s = this.unitSlides.get(unitId);
    if (!s || s.ttl <= 0) return { ox: 0, oy: 0 };
    const frac = s.ttl / s.maxTtl;
    const eased = frac * frac;
    return { ox: s.dx * eased, oy: s.dy * eased };
  }

  render(state, uiState = {}) {
    if (!this.ctx || !state) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1) Deep volcanic titanium abyss backdrop
    const bgGrad = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.56,
      this.boardSize * 0.18,
      this.width * 0.5,
      this.height * 0.5,
      this.width * 0.72
    );
    bgGrad.addColorStop(0, '#191418');
    bgGrad.addColorStop(0.55, '#0f141e');
    bgGrad.addColorStop(1, '#080b11');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle magma underglow beneath floating platform
    const underGrad = ctx.createRadialGradient(
      this.boardX + this.boardSize * 0.5,
      this.boardY + this.boardSize * 0.55,
      this.boardSize * 0.25,
      this.boardX + this.boardSize * 0.5,
      this.boardY + this.boardSize * 0.55,
      this.boardSize * 0.72
    );
    underGrad.addColorStop(0, 'rgba(251, 146, 60, 0.22)');
    underGrad.addColorStop(0.65, 'rgba(244, 63, 94, 0.08)');
    underGrad.addColorStop(1, 'rgba(11, 15, 23, 0)');
    ctx.fillStyle = underGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Ambient rising volcanic embers
    for (const ember of this.embers) {
      const ex = ember.x * this.width + Math.sin(this.time * 1.4 + ember.phase) * 8;
      const ey = ember.y * this.height;
      ctx.fillStyle = `rgba(251, 146, 60, ${0.2 + 0.25 * Math.sin(this.time * 3 + ember.phase)})`;
      ctx.beginPath();
      ctx.arc(ex, ey, ember.size, 0, TWO_PI);
      ctx.fill();
    }

    // Apply micro screen shake
    if (this.shakeTime > 0 && this.shakeMag > 0) {
      const sx = (Math.random() - 0.5) * 2 * this.shakeMag * (this.shakeTime / 0.24);
      const sy = (Math.random() - 0.5) * 2 * this.shakeMag * (this.shakeTime / 0.24);
      ctx.translate(sx, sy);
    }

    // 2) Raised 3D Obsidian-Titanium Platform Base & LED Trim
    this._drawPlatformChassis(ctx);

    // Build lookup sets for tactical highlights
    const reachableSet = new Set((uiState.reachableTiles || []).map((t) => `${t.r},${t.c}`));
    const attackTargetSet = new Set((uiState.attackTargets || []).map((t) => `${t.r},${t.c}`));
    const threatenedMap = new Map();
    for (const tb of state.threatenedBuildings || []) {
      threatenedMap.set(`${tb.r},${tb.c}`, tb);
    }
    const preview = uiState.preview && uiState.preview.valid ? uiState.preview : null;
    const savedSet = new Set((preview?.savedBuildings || []).map((b) => `${b.r},${b.c}`));
    const newThreatSet = new Set((preview?.newlyThreatenedBuildings || []).map((b) => `${b.r},${b.c}`));
    const hoverTile = uiState.hoverTile || null;

    // 3) Draw 8x8 Terrain Tiles
    for (let r = 0; r < state.gridSize; r += 1) {
      for (let c = 0; c < state.gridSize; c += 1) {
        const tile = state.grid[r][c];
        const key = `${r},${c}`;
        this._drawTile(ctx, tile, {
          reachable: reachableSet.has(key),
          attackTarget: attackTargetSet.has(key),
          hovered: Boolean(hoverTile && hoverTile.r === r && hoverTile.c === c),
          threatened: threatenedMap.has(key) && !savedSet.has(key),
          saved: savedSet.has(key),
          newlyThreatened: newThreatSet.has(key),
        });
      }
    }

    // 4) Draw Vek Spawn Warning Pads
    for (const sp of state.spawns || []) {
      this._drawSpawnPad(ctx, sp);
    }

    // 5) Draw Move Path Preview when hovering reachable move tile
    if (uiState.movePath && uiState.movePath.length > 1) {
      this._drawMovePath(ctx, uiState.movePath);
    }

    // 6) Draw Enemy Telegraphed Attack Trajectories (underneath unit tops for readability)
    this._drawEnemyTelegraphs(ctx, state, preview);

    // 7) Draw Units (Mechs & Enemies) sorted by row for subtle 2.5D overlap
    const drawables = [];
    for (const m of state.mechs || []) {
      drawables.push({ kind: 'mech', unit: m, sortY: m.r });
    }
    for (const e of state.enemies || []) {
      if (e.alive) drawables.push({ kind: 'enemy', unit: e, sortY: e.r + 0.1 });
    }
    drawables.sort((a, b) => a.sortY - b.sortY);

    for (const item of drawables) {
      if (item.kind === 'mech') {
        this._drawMech(ctx, item.unit, uiState.selectedMechId === item.unit.id);
      } else {
        this._drawEnemy(ctx, item.unit);
      }
    }

    // 8) Draw Live Tactical Attack Preview Overlay (Cyan Push Arrows, Skulls, +1 Bump, Saved Badges)
    if (preview) {
      this._drawAttackPreview(ctx, preview);
    }

    // 9) Draw Tactical Solver Hint Overlay (Golden Beacon & Trajectory)
    if (uiState.hint && uiState.hint.found) {
      this._drawHintOverlay(ctx, state, uiState.hint);
    }

    // 10) Draw Active Combat Animations (Beams, Arcs, Shockwaves, Particles, Floating Text)
    this._drawCombatVfx(ctx);

    ctx.restore();
  }

  _drawPlatformChassis(ctx) {
    const x = this.boardX;
    const y = this.boardY;
    const s = this.boardSize;
    const depth = this.slabDepth;

    // Grounded drop shadow
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    roundedRectPath(ctx, x - 8, y + 10, s + 16, s + depth + 8, 12);
    ctx.fill();

    // Extruded bottom metallic sidewall (2.5D slab thickness)
    const wallGrad = ctx.createLinearGradient(x, y + s, x, y + s + depth);
    wallGrad.addColorStop(0, '#233146');
    wallGrad.addColorStop(0.55, '#151e2c');
    wallGrad.addColorStop(1, '#0b1018');
    ctx.fillStyle = wallGrad;
    roundedRectPath(ctx, x - 5, y + s - 8, s + 10, depth + 12, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Glowing cyan status LED slots along extruded front wall (echoing cover.webp)
    const ledCount = 8;
    for (let i = 0; i < ledCount; i += 1) {
      const lx = x + (i + 0.5) * this.tileSize - this.tileSize * 0.16;
      const ly = y + s + depth * 0.42;
      const lw = this.tileSize * 0.32;
      const lh = Math.max(3, depth * 0.22);
      const pulse = 0.55 + 0.35 * Math.sin(this.time * 2.4 + i * 0.7);
      ctx.fillStyle = `rgba(56, 189, 248, ${pulse})`;
      roundedRectPath(ctx, lx, ly, lw, lh, 2);
      ctx.fill();
    }

    // Main outer titanium frame
    ctx.fillStyle = '#0e1522';
    roundedRectPath(ctx, x - 5, y - 5, s + 10, s + 10, 9);
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Crisp rim coordinate indices (1-8 left, A-H top)
    ctx.font = `600 ${Math.max(9, Math.round(this.tileSize * 0.15))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.52)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cols = 'ABCDEFGH';
    for (let i = 0; i < this.gridSize; i += 1) {
      ctx.fillText(cols[i], x + (i + 0.5) * this.tileSize, y - 12);
      ctx.fillText(String(i + 1), x - 12, y + (i + 0.5) * this.tileSize);
    }
    ctx.restore();
  }

  _drawTile(ctx, tile, flags) {
    const rect = this.tileToRect(tile.r, tile.c);
    const pad = Math.max(1.5, this.tileSize * 0.032);
    const ix = rect.x + pad;
    const iy = rect.y + pad;
    const iw = rect.w - pad * 2;
    const ih = rect.h - pad * 2;
    const isAlt = (tile.r + tile.c) % 2 === 1;

    ctx.save();

    if (tile.terrain === 'chasm') {
      // Recessed molten magma chasm
      roundedRectPath(ctx, ix, iy, iw, ih, 4);
      ctx.fillStyle = '#1c0b0d';
      ctx.fill();

      // Inner glowing lava pool
      const lavaPad = Math.max(3, this.tileSize * 0.075);
      const lx = ix + lavaPad;
      const ly = iy + lavaPad;
      const lw = iw - lavaPad * 2;
      const lh = ih - lavaPad * 2;
      const wave = 0.5 + 0.5 * Math.sin(this.time * 2.6 + tile.r * 1.1 + tile.c * 0.9);
      const lavaGrad = ctx.createRadialGradient(
        rect.cx + Math.sin(this.time + tile.r) * 4,
        rect.cy + Math.cos(this.time + tile.c) * 4,
        lw * 0.08,
        rect.cx,
        rect.cy,
        lw * 0.78
      );
      lavaGrad.addColorStop(0, wave > 0.5 ? '#fde047' : '#fb923c');
      lavaGrad.addColorStop(0.45, '#ea580c');
      lavaGrad.addColorStop(0.82, '#9f1239');
      lavaGrad.addColorStop(1, '#3b0a12');
      roundedRectPath(ctx, lx, ly, lw, lh, 3);
      ctx.fillStyle = lavaGrad;
      ctx.fill();

      // Molten crust striations
      ctx.strokeStyle = `rgba(254, 240, 138, ${0.28 + wave * 0.3})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(lx + lw * 0.18, ly + lh * 0.35 + Math.sin(this.time * 2 + tile.c) * 2);
      ctx.quadraticCurveTo(rect.cx, rect.cy, lx + lw * 0.82, ly + lh * 0.65 - Math.cos(this.time * 2 + tile.r) * 2);
      ctx.stroke();

      // Inner dark lip shadow
      roundedRectPath(ctx, ix, iy, iw, ih, 4);
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else {
      // Raised obsidian-titanium plate
      const plateGrad = ctx.createLinearGradient(ix, iy, ix, iy + ih);
      if (tile.terrain === 'rubble') {
        plateGrad.addColorStop(0, '#18202c');
        plateGrad.addColorStop(1, '#101620');
      } else {
        plateGrad.addColorStop(0, isAlt ? '#1c283b' : '#182334');
        plateGrad.addColorStop(1, isAlt ? '#131c2b' : '#101826');
      }
      roundedRectPath(ctx, ix, iy, iw, ih, 4);
      ctx.fillStyle = plateGrad;
      ctx.fill();

      // Subtle beveled top edge sheen
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Micro corner rivets on deck
      ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
      const rv = Math.max(1.2, this.tileSize * 0.02);
      ctx.fillRect(ix + 4, iy + 4, rv, rv);
      ctx.fillRect(ix + iw - 4 - rv, iy + 4, rv, rv);
      ctx.fillRect(ix + 4, iy + ih - 4 - rv, rv, rv);
      ctx.fillRect(ix + iw - 4 - rv, iy + ih - 4 - rv, rv, rv);

      if (tile.terrain === 'rubble') {
        this._drawRubble(ctx, rect);
      } else if (tile.terrain === 'mountain') {
        this._drawMountain(ctx, rect, tile.hp);
      } else if (tile.terrain === 'building') {
        this._drawBuilding(ctx, rect, tile, flags);
      }
    }

    // Tactical tile state highlights
    if (flags.reachable) {
      roundedRectPath(ctx, ix + 1, iy + 1, iw - 2, ih - 2, 4);
      ctx.fillStyle = flags.hovered ? 'rgba(56, 189, 248, 0.30)' : 'rgba(56, 189, 248, 0.15)';
      ctx.fill();
      ctx.strokeStyle = flags.hovered ? '#7dd3fc' : 'rgba(56, 189, 248, 0.58)';
      ctx.lineWidth = flags.hovered ? 2.2 : 1.4;
      ctx.stroke();
    }

    if (flags.attackTarget) {
      roundedRectPath(ctx, ix + 2, iy + 2, iw - 4, ih - 4, 4);
      ctx.fillStyle = flags.hovered ? 'rgba(226, 168, 75, 0.28)' : 'rgba(226, 168, 75, 0.09)';
      ctx.fill();
      ctx.strokeStyle = flags.hovered ? '#f6c76b' : 'rgba(226, 168, 75, 0.5)';
      ctx.lineWidth = flags.hovered ? 2.2 : 1.2;
      ctx.stroke();
    }

    if (flags.hovered && !flags.reachable && !flags.attackTarget) {
      roundedRectPath(ctx, ix + 1, iy + 1, iw - 2, ih - 2, 4);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Threatened vs Saved Building status ring
    if (flags.saved) {
      const pulse = 0.65 + 0.35 * Math.sin(this.time * 6);
      roundedRectPath(ctx, ix + 1, iy + 1, iw - 2, ih - 2, 5);
      ctx.fillStyle = `rgba(45, 212, 191, ${0.18 + pulse * 0.12})`;
      ctx.fill();
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    } else if (flags.threatened || flags.newlyThreatened) {
      const pulse = 0.55 + 0.45 * Math.sin(this.time * 6.5);
      roundedRectPath(ctx, ix + 1, iy + 1, iw - 2, ih - 2, 5);
      ctx.fillStyle = `rgba(244, 63, 94, ${0.14 + pulse * 0.16})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(244, 63, 94, ${0.7 + pulse * 0.3})`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawRubble(ctx, rect) {
    const s = this.tileSize;
    ctx.fillStyle = '#334155';
    const shards = [
      [-0.22, -0.14, 0.14, 0.09],
      [0.12, -0.18, 0.12, 0.1],
      [-0.08, 0.12, 0.18, 0.11],
      [0.18, 0.14, 0.11, 0.08],
    ];
    for (const [ox, oy, rw, rh] of shards) {
      ctx.fillRect(rect.cx + ox * s, rect.cy + oy * s, rw * s, rh * s);
    }
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rect.cx - s * 0.2, rect.cy - s * 0.12);
    ctx.lineTo(rect.cx + s * 0.06, rect.cy + s * 0.04);
    ctx.lineTo(rect.cx + s * 0.22, rect.cy - s * 0.04);
    ctx.stroke();
  }

  _drawMountain(ctx, rect, hp) {
    const s = this.tileSize;
    const cx = rect.cx;
    const cy = rect.cy;

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(cx + s * 0.04, cy + s * 0.26, s * 0.35, s * 0.14, 0, 0, TWO_PI);
    ctx.fill();

    // Left dark obsidian face
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.35, cy + s * 0.24);
    ctx.lineTo(cx - s * 0.16, cy - s * 0.24);
    ctx.lineTo(cx + s * 0.02, cy - s * 0.34);
    ctx.lineTo(cx + s * 0.04, cy + s * 0.28);
    ctx.closePath();
    ctx.fillStyle = '#243044';
    ctx.fill();

    // Right lit slate face
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.02, cy - s * 0.34);
    ctx.lineTo(cx + s * 0.22, cy - s * 0.14);
    ctx.lineTo(cx + s * 0.35, cy + s * 0.22);
    ctx.lineTo(cx + s * 0.04, cy + s * 0.28);
    ctx.closePath();
    ctx.fillStyle = '#3b4b63';
    ctx.fill();

    // Ridge highlight
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.38)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.16, cy - s * 0.24);
    ctx.lineTo(cx + s * 0.02, cy - s * 0.34);
    ctx.lineTo(cx + s * 0.22, cy - s * 0.14);
    ctx.stroke();

    // Cracked magma-amber fracture lines when HP === 1
    if (hp === 1) {
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.1, cy - s * 0.08);
      ctx.lineTo(cx + s * 0.02, cy + s * 0.04);
      ctx.lineTo(cx - s * 0.06, cy + s * 0.18);
      ctx.moveTo(cx + s * 0.02, cy + s * 0.04);
      ctx.lineTo(cx + s * 0.17, cy + s * 0.09);
      ctx.stroke();
    }
  }

  _drawBuilding(ctx, rect, tile, flags) {
    const s = this.tileSize;
    const cx = rect.cx;
    const cy = rect.cy;
    const pulse = 0.65 + 0.35 * Math.sin(this.time * 3.2 + tile.r + tile.c);

    // Base metallic plinth
    ctx.fillStyle = '#1e293b';
    roundedRectPath(ctx, cx - s * 0.34, cy - s * 0.12, s * 0.68, s * 0.42, 5);
    ctx.fill();
    ctx.strokeStyle = flags.threatened ? '#f43f5e' : 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Draw 1 or 2 glowing cyan power pylons based on tile.hp
    const pylonOffsets = tile.maxHp >= 2 ? [-s * 0.15, s * 0.15] : [0];
    pylonOffsets.forEach((ox, idx) => {
      const intact = idx < tile.hp;
      const px = cx + ox;
      const py = cy + s * 0.08;
      const pw = s * 0.2;
      const ph = s * 0.42;

      if (intact) {
        // Outer cyan glow aura
        const aura = ctx.createRadialGradient(px, py - ph * 0.45, 2, px, py - ph * 0.45, s * 0.26);
        aura.addColorStop(0, `rgba(56, 189, 248, ${0.42 * pulse})`);
        aura.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(px, py - ph * 0.45, s * 0.26, 0, TWO_PI);
        ctx.fill();
      }

      // Tower shell
      ctx.fillStyle = intact ? '#0f2942' : '#1e2430';
      roundedRectPath(ctx, px - pw * 0.5, py - ph, pw, ph, 3);
      ctx.fill();
      ctx.strokeStyle = intact ? '#38bdf8' : '#475569';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Inner cyan energy core column
      if (intact) {
        const coreGrad = ctx.createLinearGradient(px, py - ph + 4, px, py - 4);
        coreGrad.addColorStop(0, '#e0f2fe');
        coreGrad.addColorStop(0.5, '#38bdf8');
        coreGrad.addColorStop(1, '#0284c7');
        ctx.fillStyle = coreGrad;
        roundedRectPath(ctx, px - pw * 0.26, py - ph + 4, pw * 0.52, ph - 8, 2);
        ctx.fill();
      }

      // Brass cap
      ctx.fillStyle = intact ? '#e2a84b' : '#475569';
      ctx.fillRect(px - pw * 0.58, py - ph - 2, pw * 1.16, 3.5);
    });

    // Shield dome overlay
    if (tile.shielded) {
      ctx.strokeStyle = '#2dd4bf';
      ctx.fillStyle = 'rgba(45, 212, 191, 0.14)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.04, s * 0.38, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    }

    // Power Grid pips at bottom
    const pipW = s * 0.14;
    const pipH = 3.5;
    const gap = 3;
    const totalW = tile.maxHp * pipW + (tile.maxHp - 1) * gap;
    for (let i = 0; i < tile.maxHp; i += 1) {
      ctx.fillStyle = i < tile.hp ? '#38bdf8' : '#334155';
      ctx.fillRect(cx - totalW * 0.5 + i * (pipW + gap), rect.y + rect.h - 7, pipW, pipH);
    }
  }

  _drawSpawnPad(ctx, sp) {
    const rect = this.tileToRect(sp.r, sp.c);
    const s = this.tileSize;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5.2 + sp.r + sp.c);

    ctx.save();
    // Pulsing warning hatch
    ctx.strokeStyle = `rgba(251, 146, 60, ${0.55 + pulse * 0.45})`;
    ctx.fillStyle = `rgba(244, 63, 94, ${0.14 + pulse * 0.14})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(rect.cx, rect.cy, s * 0.31, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();

    // Inner rising chevron emblem
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const shift = Math.sin(this.time * 5) * 2.5;
    ctx.beginPath();
    ctx.moveTo(rect.cx - s * 0.13, rect.cy + s * 0.05 + shift);
    ctx.lineTo(rect.cx, rect.cy - s * 0.1 + shift);
    ctx.lineTo(rect.cx + s * 0.13, rect.cy + s * 0.05 + shift);
    ctx.stroke();

    // Tiny "虫巢" label
    ctx.font = `700 ${Math.max(8, Math.round(s * 0.135))}px system-ui, sans-serif`;
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('虫巢', rect.cx, rect.cy + s * 0.22);
    ctx.restore();
  }

  _drawMovePath(ctx, path) {
    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(2.5, this.tileSize * 0.05);
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -this.time * 28;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    path.forEach((pt, idx) => {
      const r = this.tileToRect(pt.r, pt.c);
      if (idx === 0) ctx.moveTo(r.cx, r.cy);
      else ctx.lineTo(r.cx, r.cy);
    });
    ctx.stroke();
    ctx.restore();
  }

  _drawEnemyTelegraphs(ctx, state, preview) {
    const savedSet = new Set((preview?.savedBuildings || []).map((b) => `${b.r},${b.c}`));
    for (const enemy of state.enemies || []) {
      if (!enemy.alive || !enemy.telegraph) continue;
      const from = this.tileToRect(enemy.r, enemy.c);
      const { targets, pathTiles, damage } = enemy.telegraph;
      if (!targets || targets.length === 0) continue;

      ctx.save();
      const pulse = 0.65 + 0.35 * Math.sin(this.time * 6 + enemy.order);

      if (enemy.intent?.kind === 'artillery') {
        const tgt = this.tileToRect(targets[0].r, targets[0].c);
        const midX = (from.cx + tgt.cx) * 0.5;
        const midY = Math.min(from.cy, tgt.cy) - this.tileSize * 0.72;
        ctx.strokeStyle = `rgba(244, 63, 94, ${0.7 + pulse * 0.25})`;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -this.time * 32;
        ctx.beginPath();
        ctx.moveTo(from.cx, from.cy - this.tileSize * 0.14);
        ctx.quadraticCurveTo(midX, midY, tgt.cx, tgt.cy);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const endTile = targets[targets.length - 1];
        const end = this.tileToRect(endTile.r, endTile.c);
        // Subtle danger lane tint on intermediate beam tiles
        if (pathTiles && pathTiles.length > 1) {
          ctx.fillStyle = 'rgba(244, 63, 94, 0.08)';
          for (const pt of pathTiles) {
            const pr = this.tileToRect(pt.r, pt.c);
            ctx.fillRect(pr.x + 4, pr.y + 4, pr.w - 8, pr.h - 8);
          }
        }
        this._drawArrow(ctx, from.cx, from.cy, end.cx, end.cy, `rgba(244, 63, 94, ${0.78 + pulse * 0.22})`, 2.8, true);
      }

      // Impact bullseye & damage pill on each target tile
      for (const t of targets) {
        const tr = this.tileToRect(t.r, t.c);
        const isSaved = savedSet.has(`${t.r},${t.c}`);
        ctx.strokeStyle = isSaved ? '#2dd4bf' : `rgba(244, 63, 94, ${0.75 + pulse * 0.25})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tr.cx, tr.cy, this.tileSize * 0.24, 0, TWO_PI);
        ctx.stroke();

        // Compact crimson damage badge at top-right of target tile
        const bx = tr.x + tr.w - 13;
        const by = tr.y + 11;
        ctx.fillStyle = isSaved ? '#0f766e' : '#9f1239';
        roundedRectPath(ctx, bx - 10, by - 8, 20, 16, 4);
        ctx.fill();
        ctx.strokeStyle = isSaved ? '#2dd4bf' : '#fda4af';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.font = `700 ${Math.max(9, Math.round(this.tileSize * 0.145))}px ui-monospace, monospace`;
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isSaved ? '✓' : `-${damage}`, bx, by + 0.5);
      }

      ctx.restore();
    }
  }

  _drawMech(ctx, mech, isSelected) {
    const rect = this.tileToRect(mech.r, mech.c);
    const { ox, oy } = this._getSlideOffset(mech.id);
    const s = this.tileSize;
    const hoverBob = mech.disabled ? 0 : Math.sin(this.time * 3.2 + (mech.id === 'vanguard' ? 0 : mech.id === 'artillery' ? 2 : 4)) * 1.4;
    const cx = rect.cx + ox;
    const cy = rect.cy + oy + hoverBob;

    ctx.save();

    // Selected bright brass-gold corner reticle
    if (isSelected && !mech.disabled) {
      const pad = 4;
      const len = s * 0.22;
      ctx.strokeStyle = '#f6c76b';
      ctx.lineWidth = 2.6;
      const x1 = rect.x + pad;
      const y1 = rect.y + pad;
      const x2 = rect.x + rect.w - pad;
      const y2 = rect.y + rect.h - pad;
      ctx.beginPath();
      ctx.moveTo(x1, y1 + len); ctx.lineTo(x1, y1); ctx.lineTo(x1 + len, y1);
      ctx.moveTo(x2 - len, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + len);
      ctx.moveTo(x1, y2 - len); ctx.lineTo(x1, y2); ctx.lineTo(x1 + len, y2);
      ctx.moveTo(x2 - len, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - len);
      ctx.stroke();
    }

    // Cast shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx, rect.cy + oy + s * 0.27, s * 0.28, s * 0.11, 0, 0, TWO_PI);
    ctx.fill();

    if (mech.acted || mech.disabled) {
      ctx.globalAlpha = mech.disabled ? 0.36 : 0.68;
    }

    const brassGrad = ctx.createLinearGradient(cx - s * 0.25, cy - s * 0.3, cx + s * 0.25, cy + s * 0.25);
    brassGrad.addColorStop(0, '#fde68a');
    brassGrad.addColorStop(0.45, '#e2a84b');
    brassGrad.addColorStop(1, '#925e18');

    if (mech.id === 'vanguard') {
      // Heavy Titan Vanguard Mech with massive glowing cyan riot shield
      // Armored legs
      ctx.fillStyle = '#475569';
      ctx.fillRect(cx - s * 0.2, cy + s * 0.08, s * 0.13, s * 0.18);
      ctx.fillRect(cx + s * 0.07, cy + s * 0.08, s * 0.13, s * 0.18);
      // Heavy torso & broad pauldrons
      ctx.fillStyle = brassGrad;
      roundedRectPath(ctx, cx - s * 0.3, cy - s * 0.2, s * 0.6, s * 0.32, 7);
      ctx.fill();
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // Helmet + glowing cyan visor
      ctx.fillStyle = '#c88c32';
      roundedRectPath(ctx, cx - s * 0.14, cy - s * 0.32, s * 0.28, s * 0.18, 4);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(cx - s * 0.09, cy - s * 0.25, s * 0.18, s * 0.06);
      // Iconic hexagonal glowing cyan force shield on right side
      ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.12, cy - s * 0.22);
      ctx.lineTo(cx + s * 0.32, cy - s * 0.14);
      ctx.lineTo(cx + s * 0.32, cy + s * 0.12);
      ctx.lineTo(cx + s * 0.18, cy + s * 0.22);
      ctx.lineTo(cx + s * 0.1, cy + s * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (mech.id === 'artillery') {
      // Heavy Orbital Artillery Mech with twin cyan mortar barrels
      // Tracked treads
      ctx.fillStyle = '#334155';
      roundedRectPath(ctx, cx - s * 0.32, cy + s * 0.06, s * 0.64, s * 0.2, 5);
      ctx.fill();
      // Brass chassis turret
      ctx.fillStyle = brassGrad;
      roundedRectPath(ctx, cx - s * 0.24, cy - s * 0.14, s * 0.48, s * 0.26, 5);
      ctx.fill();
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      // Twin elevated mortar barrels
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      roundedRectPath(ctx, cx - s * 0.16, cy - s * 0.36, s * 0.12, s * 0.26, 2);
      ctx.fill();
      ctx.stroke();
      roundedRectPath(ctx, cx + s * 0.04, cy - s * 0.36, s * 0.12, s * 0.26, 2);
      ctx.fill();
      ctx.stroke();
      // Cyan plasma vents on barrels
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(cx - s * 0.13, cy - s * 0.28, s * 0.06, s * 0.1);
      ctx.fillRect(cx + s * 0.07, cy - s * 0.28, s * 0.06, s * 0.1);
      // Central sensor core
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.07, 0, TWO_PI);
      ctx.fill();
    } else {
      // Sleek Pulse Lancer Interceptor with twin cyan lance blades
      // Swept thruster wings
      ctx.fillStyle = '#2dd4bf';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.32, cy - s * 0.16);
      ctx.lineTo(cx - s * 0.1, cy - s * 0.04);
      ctx.lineTo(cx - s * 0.24, cy + s * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.32, cy - s * 0.16);
      ctx.lineTo(cx + s * 0.1, cy - s * 0.04);
      ctx.lineTo(cx + s * 0.24, cy + s * 0.18);
      ctx.closePath();
      ctx.fill();
      // Angular brass striker chassis
      ctx.fillStyle = brassGrad;
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.34);
      ctx.lineTo(cx + s * 0.2, cy - s * 0.06);
      ctx.lineTo(cx + s * 0.14, cy + s * 0.22);
      ctx.lineTo(cx - s * 0.14, cy + s * 0.22);
      ctx.lineTo(cx - s * 0.2, cy - s * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // Glowing cyan V-visor
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.09, cy - s * 0.15);
      ctx.lineTo(cx, cy - s * 0.09);
      ctx.lineTo(cx + s * 0.09, cy - s * 0.15);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;

    // Active Shield bubble
    if (mech.shielded && !mech.disabled) {
      ctx.strokeStyle = '#2dd4bf';
      ctx.fillStyle = 'rgba(45, 212, 191, 0.12)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.03, s * 0.38, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    }

    // Mech hotkey tag (1 / 2 / 3) top-left
    const keyNum = mech.id === 'vanguard' ? '1' : mech.id === 'artillery' ? '2' : '3';
    ctx.fillStyle = isSelected ? '#e2a84b' : '#0f172a';
    roundedRectPath(ctx, rect.x + 5, rect.y + 5, 16, 15, 4);
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#fef3c7' : '#38bdf8';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = `700 10px ui-monospace, monospace`;
    ctx.fillStyle = isSelected ? '#0b0f17' : '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(keyNum, rect.x + 13, rect.y + 13);

    // HP Pips at bottom of tile
    this._drawHpPips(ctx, rect, mech.hp, mech.maxHp, '#2dd4bf');

    ctx.restore();
  }

  _drawEnemy(ctx, enemy) {
    const rect = this.tileToRect(enemy.r, enemy.c);
    const { ox, oy } = this._getSlideOffset(enemy.id);
    const s = this.tileSize;
    const scuttle = Math.sin(this.time * 4.5 + enemy.order * 1.4) * 1.2;
    const cx = rect.cx + ox;
    const cy = rect.cy + oy + scuttle;

    ctx.save();

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.ellipse(cx, rect.cy + oy + s * 0.25, s * 0.3, s * 0.12, 0, 0, TWO_PI);
    ctx.fill();

    // Articulated insect legs
    ctx.strokeStyle = '#881337';
    ctx.lineWidth = 2.2;
    for (const side of [-1, 1]) {
      for (const ly of [-0.12, 0.03, 0.16]) {
        ctx.beginPath();
        ctx.moveTo(cx + side * s * 0.16, cy + ly * s);
        ctx.lineTo(cx + side * s * 0.32, cy + (ly + 0.06) * s);
        ctx.stroke();
      }
    }

    const shellGrad = ctx.createRadialGradient(cx - s * 0.06, cy - s * 0.12, 2, cx, cy, s * 0.34);
    shellGrad.addColorStop(0, enemy.type === 'boss' ? '#fda4af' : '#fb7185');
    shellGrad.addColorStop(0.5, '#e11d48');
    shellGrad.addColorStop(1, '#881337');

    if (enemy.type === 'charger') {
      // Armored crimson beetle with glowing amber mandibles
      ctx.fillStyle = shellGrad;
      ctx.beginPath();
      ctx.ellipse(cx, cy, s * 0.24, s * 0.28, 0, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = '#fecdd3';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      // Shell seam
      ctx.strokeStyle = '#4c0519';
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.12);
      ctx.lineTo(cx, cy + s * 0.24);
      ctx.stroke();
      // Amber mandibles
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.11, cy - s * 0.22);
      ctx.lineTo(cx - s * 0.16, cy - s * 0.34);
      ctx.moveTo(cx + s * 0.11, cy - s * 0.22);
      ctx.lineTo(cx + s * 0.16, cy - s * 0.34);
      ctx.stroke();
    } else if (enemy.type === 'spitter') {
      // Glowing acid-sac ranged beetle
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.08, s * 0.22, s * 0.19, 0, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = shellGrad;
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.3);
      ctx.lineTo(cx + s * 0.22, cy);
      ctx.lineTo(cx, cy + s * 0.14);
      ctx.lineTo(cx - s * 0.22, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(cx, cy + s * 0.09, s * 0.08, 0, TWO_PI);
      ctx.fill();
    } else if (enemy.type === 'scarab') {
      // Heavy hexagonal dreadnought artillery scarab
      ctx.fillStyle = shellGrad;
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.3);
      ctx.lineTo(cx + s * 0.27, cy - s * 0.14);
      ctx.lineTo(cx + s * 0.24, cy + s * 0.2);
      ctx.lineTo(cx, cy + s * 0.28);
      ctx.lineTo(cx - s * 0.24, cy + s * 0.2);
      ctx.lineTo(cx - s * 0.27, cy - s * 0.14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // Mortar sac core
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.02, s * 0.11, 0, TWO_PI);
      ctx.fill();
    } else {
      // Brood Boss: massive horned gold-crested crimson queen
      ctx.fillStyle = shellGrad;
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.36);
      ctx.lineTo(cx + s * 0.34, cy - s * 0.12);
      ctx.lineTo(cx + s * 0.26, cy + s * 0.26);
      ctx.lineTo(cx, cy + s * 0.32);
      ctx.lineTo(cx - s * 0.26, cy + s * 0.26);
      ctx.lineTo(cx - s * 0.34, cy - s * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f6c76b';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // Glowing crown horns & energy core
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.02, s * 0.11, 0, TWO_PI);
      ctx.fill();
    }

    // Glowing eyes
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(cx - s * 0.09, cy - s * 0.18, s * 0.05, s * 0.045);
    ctx.fillRect(cx + s * 0.04, cy - s * 0.18, s * 0.05, s * 0.045);

    // Enemy Execution Order Badge (top-left)
    ctx.fillStyle = '#1f0b12';
    roundedRectPath(ctx, rect.x + 5, rect.y + 5, 16, 15, 4);
    ctx.fill();
    ctx.strokeStyle = enemy.type === 'boss' ? '#f6c76b' : '#f43f5e';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.font = `700 10px ui-monospace, monospace`;
    ctx.fillStyle = '#fecdd3';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(enemy.order), rect.x + 13, rect.y + 13);

    // HP Pips
    this._drawHpPips(ctx, rect, enemy.hp, enemy.maxHp, enemy.type === 'boss' ? '#fbbf24' : '#f43f5e');

    ctx.restore();
  }

  _drawHpPips(ctx, rect, hp, maxHp, fillColor) {
    const s = this.tileSize;
    const count = Math.max(1, maxHp);
    const gap = 2.5;
    const pipW = Math.min(s * 0.15, (s * 0.72 - gap * (count - 1)) / count);
    const pipH = 4.2;
    const totalW = count * pipW + (count - 1) * gap;
    const startX = rect.cx - totalW * 0.5;
    const y = rect.y + rect.h - 8;

    ctx.fillStyle = 'rgba(11, 15, 23, 0.85)';
    roundedRectPath(ctx, startX - 2, y - 1.5, totalW + 4, pipH + 3, 2);
    ctx.fill();

    for (let i = 0; i < count; i += 1) {
      ctx.fillStyle = i < hp ? fillColor : '#334155';
      ctx.fillRect(startX + i * (pipW + gap), y, pipW, pipH);
    }
  }

  _drawAttackPreview(ctx, preview) {
    ctx.save();
    const orig = this.tileToRect(preview.origin.r, preview.origin.c);
    const tgt = this.tileToRect(preview.target.r, preview.target.c);

    // Draw skill trajectory
    if (preview.skillId === 'shock_mortar') {
      const midX = (orig.cx + tgt.cx) * 0.5;
      const midY = Math.min(orig.cy, tgt.cy) - this.tileSize * 0.85;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -this.time * 40;
      ctx.beginPath();
      ctx.moveTo(orig.cx, orig.cy);
      ctx.quadraticCurveTo(midX, midY, tgt.cx, tgt.cy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Target mortar ring + 4 outward shockwave chevrons
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(tgt.cx, tgt.cy, this.tileSize * 0.34, 0, TWO_PI);
      ctx.stroke();

      const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
      for (const [dr, dc] of dirs) {
        const ar = preview.target.r + dr;
        const ac = preview.target.c + dc;
        if (ar < 0 || ar >= this.gridSize || ac < 0 || ac >= this.gridSize) continue;
        const adj = this.tileToRect(ar, ac);
        this._drawArrow(
          ctx,
          adj.cx - dc * this.tileSize * 0.2,
          adj.cy - dr * this.tileSize * 0.2,
          adj.cx + dc * this.tileSize * 0.26,
          adj.cy + dr * this.tileSize * 0.26,
          'rgba(56, 189, 248, 0.72)',
          2.4,
          false
        );
      }
    } else if (preview.skillId === 'pulse_push' || preview.skillId === 'pulse_pull') {
      const endTile = preview.impactTiles[0] || preview.beamPath[preview.beamPath.length - 1] || preview.target;
      const end = this.tileToRect(endTile.r, endTile.c);
      const beamCol = preview.skillId === 'pulse_pull' ? '#2dd4bf' : '#38bdf8';
      ctx.strokeStyle = beamCol;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.moveTo(orig.cx, orig.cy);
      ctx.lineTo(end.cx, end.cy);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      // Melee impact highlight
      ctx.strokeStyle = '#f6c76b';
      ctx.lineWidth = 2.8;
      roundedRectPath(ctx, tgt.x + 3, tgt.y + 3, tgt.w - 6, tgt.h - 6, 5);
      ctx.stroke();
    }

    // Draw crisp cyan push/pull trajectory arrows & outcome badges
    for (const p of preview.pushes || []) {
      const fromR = this.tileToRect(p.from.r, p.from.c);
      if (p.chasmKill) {
        const toR = this.tileToRect(p.to.r, p.to.c);
        this._drawArrow(ctx, fromR.cx, fromR.cy, toR.cx, toR.cy, '#38bdf8', 4, false);
        // Floating skull & insta-kill pill over chasm tile
        this._drawBadge(ctx, toR.cx, toR.cy - this.tileSize * 0.08, '☠ 秒杀', '#9f1239', '#fbbf24');
      } else if (p.bumpTarget) {
        const bt = this.tileToRect(p.bumpTarget.r, p.bumpTarget.c);
        const midX = (fromR.cx + bt.cx) * 0.5;
        const midY = (fromR.cy + bt.cy) * 0.5;
        this._drawArrow(ctx, fromR.cx, fromR.cy, midX, midY, '#38bdf8', 3.6, false);
        const isBuildingBump = p.bumpTarget.kind === 'building';
        this._drawBadge(
          ctx,
          midX,
          midY - 8,
          isBuildingBump ? '建筑 -1!' : '+1 撞击',
          isBuildingBump ? '#9f1239' : '#92400e',
          isBuildingBump ? '#fda4af' : '#fde68a'
        );
      } else if (!p.blocked) {
        const toR = this.tileToRect(p.to.r, p.to.c);
        this._drawArrow(ctx, fromR.cx, fromR.cy, toR.cx, toR.cy, '#38bdf8', 3.8, false);
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(toR.cx, toR.cy, this.tileSize * 0.26, 0, TWO_PI);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Highlight saved buildings in vibrant emerald-teal
    for (const sb of preview.savedBuildings || []) {
      const sbr = this.tileToRect(sb.r, sb.c);
      this._drawBadge(ctx, sbr.cx, sbr.y + 12, '✓ 已保全', '#0f766e', '#5eead4');
    }

    // Highlight projected friendly fire!
    for (const ff of preview.friendlyFireHits || []) {
      const ffr = this.tileToRect(ff.r, ff.c);
      this._drawBadge(ctx, ffr.cx, ffr.y + 12, '⚡ 友军误伤', '#92400e', '#fde047');
    }

    ctx.restore();
  }

  _drawHintOverlay(ctx, state, hint) {
    const mech = (state.mechs || []).find((m) => m.id === hint.mechId);
    if (!mech) return;
    const fromR = this.tileToRect(mech.r, mech.c);
    const moveR = this.tileToRect(hint.moveTo.r, hint.moveTo.c);
    const pulse = 0.55 + 0.45 * Math.sin(this.time * 5.5);

    ctx.save();
    // Golden beacon ring around recommended mech
    ctx.strokeStyle = `rgba(246, 199, 107, ${0.7 + pulse * 0.3})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(fromR.cx, fromR.cy, this.tileSize * (0.42 + pulse * 0.05), 0, TWO_PI);
    ctx.stroke();

    if (hint.moveTo.r !== mech.r || hint.moveTo.c !== mech.c) {
      this._drawArrow(ctx, fromR.cx, fromR.cy, moveR.cx, moveR.cy, '#f6c76b', 3.2, true);
      this._drawBadge(ctx, moveR.cx, moveR.y + 12, '推荐落点', '#78350f', '#fde68a');
    }
    if (hint.target) {
      const tgtR = this.tileToRect(hint.target.r, hint.target.c);
      this._drawArrow(ctx, moveR.cx, moveR.cy, tgtR.cx, tgtR.cy, '#2dd4bf', 3, true);
      this._drawBadge(ctx, tgtR.cx, tgtR.y + tgtR.h - 14, '推荐目标', '#115e59', '#5eead4');
    }
    ctx.restore();
  }

  _drawArrow(ctx, x1, y1, x2, y2, color, width = 3, dashed = false) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 4) return;
    const ux = dx / len;
    const uy = dy / len;
    const headLen = Math.min(13, len * 0.42);
    const sx = x1 + ux * Math.min(12, len * 0.2);
    const sy = y1 + uy * Math.min(12, len * 0.2);
    const ex = x2 - ux * Math.min(8, len * 0.15);
    const ey = y2 - uy * Math.min(8, len * 0.15);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    if (dashed) {
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -this.time * 36;
    }
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex - ux * headLen * 0.6, ey - uy * headLen * 0.6);
    ctx.stroke();
    ctx.setLineDash([]);

    const ang = Math.atan2(dy, dx);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - headLen * Math.cos(ang - 0.5), ey - headLen * Math.sin(ang - 0.5));
    ctx.lineTo(ex - headLen * Math.cos(ang + 0.5), ey - headLen * Math.sin(ang + 0.5));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawBadge(ctx, cx, cy, text, bg, border) {
    ctx.save();
    const fontSize = Math.max(10, Math.round(this.tileSize * 0.155));
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const w = Math.max(44, ctx.measureText(text).width + 12);
    const h = fontSize + 8;
    const bx = clamp(cx - w * 0.5, this.boardX + 2, this.boardX + this.boardSize - w - 2);
    const by = clamp(cy - h * 0.5, this.boardY + 2, this.boardY + this.boardSize - h - 2);
    ctx.fillStyle = bg;
    roundedRectPath(ctx, bx, by, w, h, 5);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + w * 0.5, by + h * 0.5 + 0.5);
    ctx.restore();
  }

  _drawCombatVfx(ctx) {
    if (this.beams.length || this.arcs.length || this.shockwaves.length || this.particles.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';

      // Beams
      for (const b of this.beams) {
        const a = clamp(b.ttl / b.maxTtl, 0, 1);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 9 * a;
        ctx.globalAlpha = a * 0.45;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();

        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 3 * a;
        ctx.globalAlpha = a;
        ctx.stroke();
      }

      // Parabolic artillery shells
      for (const arc of this.arcs) {
        const t = 1 - clamp(arc.ttl / arc.maxTtl, 0, 1);
        const midX = (arc.x1 + arc.x2) * 0.5;
        const midY = Math.min(arc.y1, arc.y2) - this.tileSize * 0.9;
        const px = (1 - t) * (1 - t) * arc.x1 + 2 * (1 - t) * t * midX + t * t * arc.x2;
        const py = (1 - t) * (1 - t) * arc.y1 + 2 * (1 - t) * t * midY + t * t * arc.y2;
        ctx.strokeStyle = arc.color;
        ctx.globalAlpha = 0.55 * (1 - t);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(arc.x1, arc.y1);
        ctx.quadraticCurveTo(midX, midY, arc.x2, arc.y2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(px, py, 5.5, 0, TWO_PI);
        ctx.fill();
      }

      // Shockwaves
      for (const sw of this.shockwaves) {
        const p = 1 - clamp(sw.ttl / sw.maxTtl, 0, 1);
        ctx.strokeStyle = sw.color;
        ctx.globalAlpha = (1 - p) * 0.85;
        ctx.lineWidth = 3.5 * (1 - p) + 1;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, lerp(8, sw.maxR, p), 0, TWO_PI);
        ctx.stroke();
      }

      // Particles
      for (const p of this.particles) {
        const a = clamp(p.ttl / p.maxTtl, 0, 1);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = a;
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      }

      ctx.restore();
    }

    // Floating damage & tactical texts
    for (const ft of this.floatingTexts) {
      if (ft.delay > 0) continue;
      const a = clamp(ft.ttl / ft.maxTtl, 0, 1);
      ctx.save();
      ctx.globalAlpha = Math.min(1, a * 1.4);
      ctx.font = `800 ${Math.max(12, Math.round(this.tileSize * 0.21))}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(11, 15, 23, 0.92)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }
}
