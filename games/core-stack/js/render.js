/**
 * 《星铸方块 · CORE STACK》Canvas 2D 轨道钛金锻造棋盘与晶石特效渲染器
 */

import { BOARD_SIZE, COLOR_PALETTE } from './engine.js';

function roundRectPath(ctx, x, y, w, h, r) {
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

/**
 * 绘制一颗具有多切面棱镜光泽的轨道晶石方块（棋盘、托盘与拖拽浮影共用）
 */
export function drawCrystalCell(ctx, x, y, size, colorKey, options = {}) {
  const pal = COLOR_PALETTE[colorKey] || COLOR_PALETTE.amber;
  const {
    alpha = 1,
    scale = 1,
    highlight = 0,
    ghost = false,
  } = options;

  const cx = x + size * 0.5;
  const cy = y + size * 0.5;
  const pad = Math.max(1.5, size * 0.045);
  const s = (size - pad * 2) * scale;
  if (s <= 1) return;
  const bx = cx - s * 0.5;
  const by = cy - s * 0.5;
  const radius = Math.max(3, s * 0.16);
  const bevel = Math.max(2.5, s * 0.18);

  ctx.save();
  ctx.globalAlpha = alpha;

  // Socket drop shadow for solid blocks
  if (!ghost) {
    ctx.fillStyle = 'rgba(2, 6, 14, 0.55)';
    roundRectPath(ctx, bx + 1, by + 2.5, s, s, radius);
    ctx.fill();
  }

  // Base rounded body clip
  roundRectPath(ctx, bx, by, s, s, radius);
  ctx.fillStyle = pal.core;
  ctx.fill();

  ctx.save();
  roundRectPath(ctx, bx, by, s, s, radius);
  ctx.clip();

  // Top bevel facet (bright specular catchlight)
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + s, by);
  ctx.lineTo(bx + s - bevel, by + bevel);
  ctx.lineTo(bx + bevel, by + bevel);
  ctx.closePath();
  ctx.fillStyle = pal.top;
  ctx.fill();

  // Left bevel facet
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + bevel, by + bevel);
  ctx.lineTo(bx + bevel, by + s - bevel);
  ctx.lineTo(bx, by + s);
  ctx.closePath();
  ctx.fillStyle = pal.left;
  ctx.fill();

  // Right bevel facet (deep metallic shade)
  ctx.beginPath();
  ctx.moveTo(bx + s, by);
  ctx.lineTo(bx + s, by + s);
  ctx.lineTo(bx + s - bevel, by + s - bevel);
  ctx.lineTo(bx + s - bevel, by + bevel);
  ctx.closePath();
  ctx.fillStyle = pal.right;
  ctx.fill();

  // Bottom bevel facet (deepest shadow)
  ctx.beginPath();
  ctx.moveTo(bx, by + s);
  ctx.lineTo(bx + bevel, by + s - bevel);
  ctx.lineTo(bx + s - bevel, by + s - bevel);
  ctx.lineTo(bx + s, by + s);
  ctx.closePath();
  ctx.fillStyle = pal.bottom;
  ctx.fill();

  // Center jewel table with luminous radial depth
  const ix = bx + bevel;
  const iy = by + bevel;
  const is = s - bevel * 2;
  if (is > 2) {
    const grad = ctx.createLinearGradient(ix, iy, ix + is, iy + is);
    grad.addColorStop(0, pal.top);
    grad.addColorStop(0.32, pal.core);
    grad.addColorStop(1, pal.right);
    ctx.fillStyle = grad;
    ctx.fillRect(ix, iy, is, is);

    // Crisp diagonal glass sheen across the table
    ctx.beginPath();
    ctx.moveTo(ix, iy);
    ctx.lineTo(ix + is * 0.72, iy);
    ctx.lineTo(ix, iy + is * 0.72);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fill();

    // Inner prism hairline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = Math.max(0.8, size * 0.022);
    ctx.strokeRect(ix + 0.5, iy + 0.5, is - 1, is - 1);
  }

  // Tiny upper-left diamond glint
  ctx.fillStyle = pal.spec;
  ctx.globalAlpha = alpha * (ghost ? 0.55 : 0.85);
  ctx.beginPath();
  ctx.arc(bx + bevel * 0.85, by + bevel * 0.85, Math.max(1.2, s * 0.055), 0, Math.PI * 2);
  ctx.fill();

  // Golden incandescent heat glow when part of predicted line clear
  if (highlight > 0) {
    ctx.globalAlpha = alpha * Math.min(0.75, 0.28 + highlight * 0.42);
    const hot = ctx.createRadialGradient(cx, cy, s * 0.05, cx, cy, s * 0.75);
    hot.addColorStop(0, '#fffbeb');
    hot.addColorStop(0.55, '#fbbf24');
    hot.addColorStop(1, 'rgba(226, 168, 75, 0)');
    ctx.fillStyle = hot;
    ctx.fillRect(bx, by, s, s);
  }

  ctx.restore();

  // Outer crisp rim highlight
  roundRectPath(ctx, bx + 0.5, by + 0.5, s - 1, s - 1, radius);
  if (highlight > 0) {
    ctx.strokeStyle = `rgba(254, 243, 199, ${0.7 + highlight * 0.3})`;
    ctx.lineWidth = Math.max(1.4, size * 0.045);
  } else if (ghost) {
    ctx.strokeStyle = pal.spec;
    ctx.lineWidth = Math.max(1.2, size * 0.036);
  } else {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
  }
  ctx.stroke();

  ctx.restore();
}

/**
 * 在迷你 Canvas 上渲染托盘或浮空拖拽中的多格晶石块
 */
export function renderPieceCanvas(canvas, piece, cellPx, options = {}) {
  if (!canvas || !piece) return;
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1;
  const pad = options.pad ?? 4;
  const cssW = Math.ceil(piece.cols * cellPx + pad * 2);
  const cssH = Math.ceil(piece.rows * cellPx + pad * 2);

  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const alpha = options.alpha ?? 1;
  for (const [r, c] of piece.cells) {
    drawCrystalCell(ctx, pad + c * cellPx, pad + r * cellPx, cellPx, piece.color, { alpha });
  }
}

export class CoreStackRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.dpr = 1;
    this.cssSize = 360;
    this.boardPad = 12;
    this.cellSize = 42;

    this.ghost = null; // { piece, row, col, preview }
    this.hint = null; // { slotIndex, piece, row, col, clearRows, clearCols, scoreGain }
    this.hammerHover = null; // { row, col }
    this.kbCursor = null; // { row, col }

    this.particles = [];
    this.beams = [];
    this.shockwaves = [];
    this.popups = [];
    this.placePops = new Map(); // "r,c" -> { t, dur }
    this.shake = 0;
    this.clock = 0;
    this.reducedMotion = false;

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = mq.matches;
      mq.addEventListener?.('change', (e) => {
        this.reducedMotion = e.matches;
      });
    }
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(220, Math.floor(Math.min(rect.width || 360, rect.height || rect.width || 360)));
    this.dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1;
    this.cssSize = size;
    this.canvas.width = Math.round(size * this.dpr);
    this.canvas.height = Math.round(size * this.dpr);
    this.boardPad = Math.max(8, Math.round(size * 0.032));
    this.cellSize = (size - this.boardPad * 2) / BOARD_SIZE;
  }

  getBoardMetrics() {
    const rect = this.canvas ? this.canvas.getBoundingClientRect() : { left: 0, top: 0, width: this.cssSize, height: this.cssSize };
    const scale = rect.width ? this.cssSize / rect.width : 1;
    return {
      rect,
      scale,
      boardPad: this.boardPad,
      cellSize: this.cellSize,
      cssCellSize: this.cellSize / scale,
    };
  }

  clientToCellFloat(clientX, clientY) {
    const { rect, scale, boardPad, cellSize } = this.getBoardMetrics();
    const x = (clientX - rect.left) * scale;
    const y = (clientY - rect.top) * scale;
    return {
      colF: (x - boardPad) / cellSize,
      rowF: (y - boardPad) / cellSize,
      inside: x >= boardPad - cellSize * 0.35 &&
        x <= this.cssSize - boardPad + cellSize * 0.35 &&
        y >= boardPad - cellSize * 0.35 &&
        y <= this.cssSize - boardPad + cellSize * 0.35,
    };
  }

  setGhost(ghost) {
    this.ghost = ghost;
  }

  setHint(hint) {
    this.hint = hint;
  }

  setHammerHover(target) {
    this.hammerHover = target;
  }

  setKeyboardCursor(cursor) {
    this.kbCursor = cursor;
  }

  clearEffects() {
    this.particles = [];
    this.beams = [];
    this.shockwaves = [];
    this.popups = [];
    this.placePops.clear();
    this.shake = 0;
  }

  addShake(amount) {
    if (this.reducedMotion) return;
    this.shake = Math.min(8, Math.max(this.shake, amount));
  }

  _cellCenter(r, c) {
    return {
      x: this.boardPad + (c + 0.5) * this.cellSize,
      y: this.boardPad + (r + 0.5) * this.cellSize,
    };
  }

  spawnPlacePop(cells) {
    for (const [r, c] of cells) {
      this.placePops.set(`${r},${c}`, { t: 0, dur: 0.19 });
    }
  }

  spawnShatterBlocks(blocks, { burstBoost = 1 } = {}) {
    if (this.reducedMotion) return;
    const maxParticles = 140;
    const perBlock = blocks.length > 14 ? 4 : 6;
    for (const b of blocks) {
      if (this.particles.length >= maxParticles) break;
      const pal = COLOR_PALETTE[b.color] || COLOR_PALETTE.amber;
      const { x, y } = this._cellCenter(b.r, b.c);
      for (let i = 0; i < perBlock; i++) {
        const angle = (Math.PI * 2 * i) / perBlock + (Math.random() - 0.5) * 0.65;
        const speed = (65 + Math.random() * 145) * burstBoost;
        this.particles.push({
          x: x + (Math.random() - 0.5) * this.cellSize * 0.38,
          y: y + (Math.random() - 0.5) * this.cellSize * 0.38,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 35 * burstBoost,
          size: (4 + Math.random() * 6.5) * (this.cellSize / 44),
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 12,
          color: i % 3 === 0 ? pal.top : (i % 3 === 1 ? pal.hex : '#fde68a'),
          t: 0,
          dur: 0.44 + Math.random() * 0.28,
        });
      }
    }
  }

  spawnLineClearEffects(move) {
    if (!move) return;
    this.spawnPlacePop(move.placedCells || []);

    if (move.lineCount > 0) {
      for (const r of move.rows) {
        this.beams.push({ axis: 'row', index: r, t: 0, dur: 0.38, cross: move.isCrossBlast });
      }
      for (const c of move.cols) {
        this.beams.push({ axis: 'col', index: c, t: 0, dur: 0.38, cross: move.isCrossBlast });
      }

      if (move.isCrossBlast) {
        for (const r of move.rows) {
          for (const c of move.cols) {
            const pt = this._cellCenter(r, c);
            this.shockwaves.push({ x: pt.x, y: pt.y, t: 0, dur: 0.48, maxR: this.cellSize * 3.1, color: '#fde68a' });
          }
        }
      }

      this.spawnShatterBlocks(move.clearedBlocks, {
        burstBoost: move.isCrossBlast ? 1.3 : 1 + Math.min(0.4, move.lineCount * 0.1),
      });

      this.addShake(move.isPerfectClear ? 6.5 : move.isCrossBlast ? 5 : 2 + move.lineCount * 0.8);

      // Compute anchor point for floating callout
      let anchorX = this.cssSize * 0.5;
      let anchorY = this.cssSize * 0.45;
      if (move.isCrossBlast && move.rows.length && move.cols.length) {
        const pt = this._cellCenter(move.rows[0], move.cols[0]);
        anchorX = Math.max(82, Math.min(this.cssSize - 82, pt.x));
        anchorY = Math.max(66, Math.min(this.cssSize - 66, pt.y));
      } else if (move.placedCells?.length) {
        const [pr, pc] = move.placedCells[0];
        const pt = this._cellCenter(pr, pc);
        anchorX = Math.max(76, Math.min(this.cssSize - 76, pt.x));
        anchorY = Math.max(64, Math.min(this.cssSize - 64, pt.y));
      }

      const labels = [];
      if (move.isPerfectClear) {
        labels.push({ text: '完美清盘！+600', color: '#fffbeb', accent: '#e2a84b', size: 22 });
      }
      if (move.feverJustActivated) {
        labels.push({ text: '★ 狂热模式 ×2！', color: '#fef08a', accent: '#f59e0b', size: 21 });
        this.shockwaves.push({
          x: this.cssSize * 0.5,
          y: this.cssSize * 0.5,
          t: 0,
          dur: 0.55,
          maxR: this.cssSize * 0.52,
          color: '#fde68a',
        });
      }
      if (move.isCrossBlast) {
        labels.push({ text: '十字爆破！', color: '#fde68a', accent: '#f59e0b', size: 21 });
      } else if (move.lineCount >= 4) {
        labels.push({ text: `${move.lineCount} 连绝杀！`, color: '#fde68a', accent: '#e2a84b', size: 20 });
      } else if (move.lineCount === 3) {
        labels.push({ text: '三连清！', color: '#bae6fd', accent: '#38bdf8', size: 19 });
      } else if (move.lineCount === 2) {
        labels.push({ text: '双连清！', color: '#99f6e4', accent: '#2dd4bf', size: 18 });
      }

      if (move.streak >= 2) {
        labels.push({ text: `连消 ×${move.streak}`, color: '#fde68a', accent: '#e2a84b', size: 17 });
      }
      const ptsLabel = move.feverActive ? `+${move.totalPoints} (2×)` : `+${move.totalPoints}`;
      labels.push({
        text: ptsLabel,
        color: move.feverActive ? '#fef08a' : '#f8fafc',
        accent: move.feverActive ? '#e2a84b' : '#38bdf8',
        size: move.feverActive ? 17 : 16,
      });

      labels.forEach((item, i) => {
        this.popups.push({
          ...item,
          x: anchorX,
          y: anchorY + i * 24 - (labels.length - 1) * 10,
          t: -i * 0.045,
          dur: 1.05,
        });
      });
    }
  }

  spawnUndoEffect() {
    this.shockwaves.push({
      x: this.cssSize * 0.5,
      y: this.cssSize * 0.5,
      t: 0,
      dur: 0.36,
      maxR: this.cssSize * 0.44,
      color: '#7dd3fc',
    });
    this.popups.push({
      text: '↶ 已撤回上一步',
      color: '#bae6fd',
      accent: '#38bdf8',
      size: 17,
      x: this.cssSize * 0.5,
      y: this.cssSize * 0.48,
      t: 0,
      dur: 0.9,
    });
  }

  spawnHammerEffects(res) {
    if (!res || !res.ok) return;
    const pt = this._cellCenter(res.centerRow, res.centerCol);
    this.shockwaves.push({
      x: pt.x,
      y: pt.y,
      t: 0,
      dur: 0.45,
      maxR: this.cellSize * 2.25,
      color: '#f59e0b',
    });
    this.spawnShatterBlocks(res.shatteredBlocks, { burstBoost: 1.35 });
    this.addShake(6);
    this.popups.push({
      text: `熔毁粉碎！+${res.points}`,
      color: '#fde68a',
      accent: '#f43f5e',
      size: 19,
      x: Math.max(82, Math.min(this.cssSize - 82, pt.x)),
      y: Math.max(60, Math.min(this.cssSize - 60, pt.y)),
      t: 0,
      dur: 1.0,
    });
  }

  step(dt) {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    this.clock += safeDt;

    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - safeDt * 24);
    }

    for (const [key, pop] of this.placePops.entries()) {
      pop.t += safeDt;
      if (pop.t >= pop.dur) this.placePops.delete(key);
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].t += safeDt;
      if (this.beams[i].t >= this.beams[i].dur) this.beams.splice(i, 1);
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      this.shockwaves[i].t += safeDt;
      if (this.shockwaves[i].t >= this.shockwaves[i].dur) this.shockwaves.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.t += safeDt;
      if (p.t >= p.dur) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += 420 * safeDt;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.rot += p.vrot * safeDt;
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].t += safeDt;
      if (this.popups[i].t >= this.popups[i].dur) this.popups.splice(i, 1);
    }
  }

  render(game) {
    const ctx = this.ctx;
    if (!ctx || !game) return;

    const S = this.cssSize;
    const pad = this.boardPad;
    const cs = this.cellSize;
    const boardPx = cs * BOARD_SIZE;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, S, S);

    if (this.shake > 0.05) {
      const ox = (Math.random() - 0.5) * 2 * this.shake;
      const oy = (Math.random() - 0.5) * 2 * this.shake;
      ctx.translate(ox, oy);
    }

    // 1. Dark brushed titanium chassis
    const bgGrad = ctx.createLinearGradient(0, 0, S, S);
    bgGrad.addColorStop(0, '#101724');
    bgGrad.addColorStop(0.5, '#0b111c');
    bgGrad.addColorStop(1, '#070c14');
    roundRectPath(ctx, 1, 1, S - 2, S - 2, 16);
    ctx.fillStyle = bgGrad;
    ctx.fill();

    // Subtle brass inlay border around the 8x8 forge pit (illuminates in Fever Mode)
    const feverPulse = this.reducedMotion ? 0.65 : 0.5 + 0.5 * Math.sin(this.clock * 5.2);
    roundRectPath(ctx, pad - 4, pad - 4, boardPx + 8, boardPx + 8, 10);
    ctx.fillStyle = '#070b13';
    ctx.fill();
    if (game.feverActive) {
      ctx.save();
      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 12 + feverPulse * 14;
      ctx.strokeStyle = `rgba(253, 230, 138, ${0.65 + feverPulse * 0.35})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Secondary outer golden halo on chassis edge
      roundRectPath(ctx, 2.5, 2.5, S - 5, S - 5, 15);
      ctx.shadowBlur = 10 + feverPulse * 10;
      ctx.strokeStyle = `rgba(226, 168, 75, ${0.35 + feverPulse * 0.45})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.34)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    // Active preview sets
    const previewRows = new Set(this.ghost?.preview?.valid ? this.ghost.preview.rows : []);
    const previewCols = new Set(this.ghost?.preview?.valid ? this.ghost.preview.cols : []);
    const pulse = this.reducedMotion ? 0.65 : 0.55 + 0.45 * Math.sin(this.clock * 7.5);

    // 2. Recessed 8x8 titanium cell sockets
    const gap = Math.max(2, cs * 0.065);
    const socketR = Math.max(3, cs * 0.13);
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const x = pad + c * cs + gap * 0.5;
        const y = pad + r * cs + gap * 0.5;
        const w = cs - gap;

        // Subtle 4x4 quadrant tint shift for effortless spatial scanning
        const quadDark = ((r >> 2) + (c >> 2)) % 2 === 0;
        roundRectPath(ctx, x, y, w, w, socketR);
        ctx.fillStyle = quadDark ? '#101827' : '#0d1421';
        ctx.fill();

        // Machined bevel lip
        ctx.strokeStyle = quadDark ? 'rgba(226, 168, 75, 0.12)' : 'rgba(148, 163, 184, 0.1)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }

    // 3. Live golden glow beams along EVERY row & column that will clear BEFORE release!
    if (previewRows.size > 0 || previewCols.size > 0) {
      ctx.save();
      for (const r of previewRows) {
        const y = pad + r * cs;
        const g = ctx.createLinearGradient(pad, y, pad, y + cs);
        g.addColorStop(0, `rgba(251, 191, 36, ${0.12 + pulse * 0.12})`);
        g.addColorStop(0.5, `rgba(254, 243, 199, ${0.26 + pulse * 0.18})`);
        g.addColorStop(1, `rgba(251, 191, 36, ${0.12 + pulse * 0.12})`);
        ctx.fillStyle = g;
        roundRectPath(ctx, pad + 1, y + 1, boardPx - 2, cs - 2, 6);
        ctx.fill();
        ctx.strokeStyle = `rgba(253, 230, 138, ${0.55 + pulse * 0.35})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      for (const c of previewCols) {
        const x = pad + c * cs;
        const g = ctx.createLinearGradient(x, pad, x + cs, pad);
        g.addColorStop(0, `rgba(251, 191, 36, ${0.12 + pulse * 0.12})`);
        g.addColorStop(0.5, `rgba(254, 243, 199, ${0.26 + pulse * 0.18})`);
        g.addColorStop(1, `rgba(251, 191, 36, ${0.12 + pulse * 0.12})`);
        ctx.fillStyle = g;
        roundRectPath(ctx, x + 1, pad + 1, cs - 2, boardPx - 2, 6);
        ctx.fill();
        ctx.strokeStyle = `rgba(253, 230, 138, ${0.55 + pulse * 0.35})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Placed luminous crystal blocks
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const cell = game.board[r][c];
        if (!cell) continue;
        const x = pad + c * cs;
        const y = pad + r * cs;
        let scale = 1;
        const pop = this.placePops.get(`${r},${c}`);
        if (pop && !this.reducedMotion) {
          const p = Math.min(1, pop.t / pop.dur);
          // Springy overshoot curve
          scale = p < 0.45 ? 0.8 + (p / 0.45) * 0.27 : 1.07 - ((p - 0.45) / 0.55) * 0.07;
        }
        const willClear = previewRows.has(r) || previewCols.has(c);
        drawCrystalCell(ctx, x, y, cs, cell.color, {
          scale,
          highlight: willClear ? pulse : 0,
        });
      }
    }

    // 4.5. Pulsing luminous brass Hint ghost outline (findBestPlacement recommendation)
    if (this.hint && this.hint.piece) {
      const { piece, row, col, clearRows = [], clearCols = [] } = this.hint;
      ctx.save();

      // Subtle golden dashed line guide if hint triggers clears
      if (previewRows.size === 0 && previewCols.size === 0) {
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = `rgba(253, 230, 138, ${0.32 + pulse * 0.28})`;
        for (const hr of clearRows) {
          roundRectPath(ctx, pad + 2, pad + hr * cs + 2, boardPx - 4, cs - 4, 6);
          ctx.stroke();
        }
        for (const hc of clearCols) {
          roundRectPath(ctx, pad + hc * cs + 2, pad + 2, cs - 4, boardPx - 4, 6);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // Luminous brass outline around each recommended target cell
      const cellPad = Math.max(2, cs * 0.06);
      const cellR = Math.max(4, cs * 0.16);
      for (const [dr, dc] of piece.cells) {
        const cx = pad + (col + dc) * cs + cellPad;
        const cy = pad + (row + dr) * cs + cellPad;
        const cw = cs - cellPad * 2;

        roundRectPath(ctx, cx, cy, cw, cw, cellR);
        ctx.fillStyle = `rgba(226, 168, 75, ${0.14 + pulse * 0.14})`;
        ctx.fill();

        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = 8 + pulse * 10;
        ctx.strokeStyle = `rgba(253, 230, 138, ${0.68 + pulse * 0.32})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Crisp inner corner glint diamond
        const mx = cx + cw * 0.5;
        const my = cy + cw * 0.5;
        const dm = Math.max(2.5, cw * 0.11);
        ctx.fillStyle = `rgba(254, 243, 199, ${0.45 + pulse * 0.45})`;
        ctx.beginPath();
        ctx.moveTo(mx, my - dm);
        ctx.lineTo(mx + dm, my);
        ctx.lineTo(mx, my + dm);
        ctx.lineTo(mx - dm, my);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 5. Translucent snapped ghost preview + Cross-Blast intersection flare
    if (this.ghost && this.ghost.piece && this.ghost.preview?.valid) {
      const { piece, row, col, preview } = this.ghost;
      const isClearing = preview.lineCount > 0;
      for (const [dr, dc] of piece.cells) {
        const r = row + dr;
        const c = col + dc;
        drawCrystalCell(ctx, pad + c * cs, pad + r * cs, cs, piece.color, {
          alpha: isClearing ? 0.72 : 0.52,
          ghost: true,
          highlight: isClearing ? pulse * 0.85 : 0,
        });
      }

      if (preview.isCrossBlast) {
        ctx.save();
        for (const r of preview.rows) {
          for (const c of preview.cols) {
            const pt = this._cellCenter(r, c);
            const rg = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, cs * 0.9);
            rg.addColorStop(0, `rgba(255, 251, 235, ${0.75 + pulse * 0.25})`);
            rg.addColorStop(0.5, `rgba(251, 191, 36, ${0.42 + pulse * 0.2})`);
            rg.addColorStop(1, 'rgba(226, 168, 75, 0)');
            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, cs * 0.9, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }

    // 6. Meltdown Hammer 3x3 target reticle
    if (this.hammerHover) {
      const { row, col } = this.hammerHover;
      const r0 = Math.max(0, row - 1);
      const r1 = Math.min(BOARD_SIZE - 1, row + 1);
      const c0 = Math.max(0, col - 1);
      const c1 = Math.min(BOARD_SIZE - 1, col + 1);
      const rx = pad + c0 * cs;
      const ry = pad + r0 * cs;
      const rw = (c1 - c0 + 1) * cs;
      const rh = (r1 - r0 + 1) * cs;

      ctx.save();
      roundRectPath(ctx, rx + 1, ry + 1, rw - 2, rh - 2, 8);
      ctx.fillStyle = `rgba(244, 63, 94, ${0.14 + pulse * 0.12})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.7 + pulse * 0.3})`;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      const center = this._cellCenter(row, col);
      ctx.beginPath();
      ctx.arc(center.x, center.y, cs * 0.22, 0, Math.PI * 2);
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // 7. Keyboard navigation cursor (only shown when navigating via Arrow keys)
    if (this.kbCursor) {
      const { row, col } = this.kbCursor;
      ctx.save();
      roundRectPath(ctx, pad + col * cs + 2, pad + row * cs + 2, cs - 4, cs - 4, 6);
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // 8. Blazing golden line-clear energy beams
    for (const b of this.beams) {
      const p = b.t / b.dur;
      const alpha = Math.pow(1 - p, 1.5);
      const thickness = cs * (b.cross ? 0.92 : 0.7) * (1 - p * 0.55);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (b.axis === 'row') {
        const cy = pad + (b.index + 0.5) * cs;
        const g = ctx.createLinearGradient(pad, cy - thickness * 0.5, pad, cy + thickness * 0.5);
        g.addColorStop(0, 'rgba(226, 168, 75, 0)');
        g.addColorStop(0.35, `rgba(251, 191, 36, ${alpha * 0.72})`);
        g.addColorStop(0.5, `rgba(255, 251, 235, ${alpha})`);
        g.addColorStop(0.65, `rgba(251, 191, 36, ${alpha * 0.72})`);
        g.addColorStop(1, 'rgba(226, 168, 75, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(pad - 6, cy - thickness * 0.5, boardPx + 12, thickness);
      } else {
        const cx = pad + (b.index + 0.5) * cs;
        const g = ctx.createLinearGradient(cx - thickness * 0.5, pad, cx + thickness * 0.5, pad);
        g.addColorStop(0, 'rgba(226, 168, 75, 0)');
        g.addColorStop(0.35, `rgba(251, 191, 36, ${alpha * 0.72})`);
        g.addColorStop(0.5, `rgba(255, 251, 235, ${alpha})`);
        g.addColorStop(0.65, `rgba(251, 191, 36, ${alpha * 0.72})`);
        g.addColorStop(1, 'rgba(226, 168, 75, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - thickness * 0.5, pad - 6, thickness, boardPx + 12);
      }
      ctx.restore();
    }

    // 9. Cross-Blast / Hammer shockwave rings
    for (const sw of this.shockwaves) {
      const p = sw.t / sw.dur;
      const r = 6 + (1 - Math.pow(1 - p, 2.2)) * sw.maxR;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = Math.max(1, 5 * (1 - p));
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 10. Shattering faceted crystal shards
    for (const p of this.particles) {
      const progress = p.t / p.dur;
      const alpha = Math.max(0, 1 - progress * progress);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      const hs = p.size * (1 - progress * 0.35);
      ctx.beginPath();
      ctx.moveTo(0, -hs);
      ctx.lineTo(hs * 0.72, 0);
      ctx.lineTo(0, hs);
      ctx.lineTo(-hs * 0.72, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 11. Floating combo & bonus callouts
    for (const pop of this.popups) {
      if (pop.t < 0) continue;
      const p = Math.min(1, pop.t / pop.dur);
      const rise = (1 - Math.pow(1 - p, 2.4)) * 38;
      const alpha = p < 0.72 ? 1 : Math.max(0, 1 - (p - 0.72) / 0.28);
      const scale = p < 0.14 ? 0.72 + (p / 0.14) * 0.36 : p < 0.26 ? 1.08 - ((p - 0.14) / 0.12) * 0.08 : 1;

      ctx.save();
      ctx.translate(pop.x, pop.y - rise);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${pop.size}px Inter, system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = 'rgba(5, 10, 18, 0.88)';
      ctx.strokeText(pop.text, 0, 0);
      ctx.shadowColor = pop.accent;
      ctx.shadowBlur = 14;
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }
}
