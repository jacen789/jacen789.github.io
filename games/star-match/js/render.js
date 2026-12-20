/**
 * 《晶穹三消 · STAR MATCH》纯 Canvas 2D 多面体晶石与特效渲染器
 * 严格解耦：仅消费纯数据快照与动画帧，不导入核心逻辑模块，100% Node 安全。
 */

const BOARD_DIM = 8;

export const GEM_PALETTE = [
  { key: 'brass',  shape: 'hexagon',  fill: '#e2a84b', hi: '#fef3c7', mid: '#f3c66c', lo: '#925c14', rim: '#fde68a', glow: 'rgba(226, 168, 75, 0.52)' },
  { key: 'ice',    shape: 'diamond',  fill: '#38bdf8', hi: '#e0f2fe', mid: '#7dd3fc', lo: '#0369a1', rim: '#bae6fd', glow: 'rgba(56, 189, 248, 0.55)' },
  { key: 'jade',   shape: 'square',   fill: '#2dd4bf', hi: '#ccfbf1', mid: '#5eead4', lo: '#0f766e', rim: '#99f6e4', glow: 'rgba(45, 212, 191, 0.52)' },
  { key: 'coral',  shape: 'triangle', fill: '#f43f5e', hi: '#ffe4e6', mid: '#fb7185', lo: '#9f1239', rim: '#fecdd3', glow: 'rgba(244, 63, 94, 0.52)' },
  { key: 'amber',  shape: 'star',     fill: '#f59e0b', hi: '#fef9c3', mid: '#fbbf24', lo: '#9a3412', rim: '#fde047', glow: 'rgba(245, 158, 11, 0.54)' },
  { key: 'silver', shape: 'circle',   fill: '#e2e8f0', hi: '#ffffff', mid: '#f1f5f9', lo: '#475569', rim: '#f8fafc', glow: 'rgba(226, 232, 240, 0.5)' },
];

const COMBO_LABELS = {
  cross_beam: '十字全景光束!',
  mega_cross: '三行三列巨型激光!',
  mega_nova: '5×5 超新星巨爆!',
  core_beam: '虹晶激光洪流!',
  core_bomb: '虹晶超新星群爆!',
  supernova_wipe: '全屏清盘大爆炸!',
  core_color: '虹晶全色汽化!',
};

function easeOutCubic(t) {
  const k = 1 - Math.max(0, Math.min(1, t));
  return 1 - k * k * k;
}

function easeInQuad(t) {
  const k = Math.max(0, Math.min(1, t));
  return k * k;
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export class StarMatchRenderer {
  constructor(canvas = null) {
    this.canvas = canvas;
    this.ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    this.width = 512;
    this.height = 512;
    this.dpr = 1;
    this.pad = 12;
    this.cellSize = (512 - 24) / BOARD_DIM;

    this.time = 0;
    this.reducedMotion = false;
    this.feverActive = false;

    this.grid = null;
    this.ice = null;
    this.selected = null;
    this.cursor = null;
    this.hint = null;

    this.stepQueue = [];
    this.activeStep = null;
    this.onStepStart = null;
    this.onQueueComplete = null;

    this.particles = [];
    this.beams = [];
    this.arcs = [];
    this.rings = [];
    this.badges = [];
    this.flashAlpha = 0;
    this.flashColor = '#fef3c7';
    this.shakeTime = 0;
    this.shakeMag = 0;
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  resize(width, height, dpr = 1) {
    const size = Math.max(240, Math.floor(Math.min(width, height)));
    this.width = size;
    this.height = size;
    this.dpr = Math.max(1, Math.min(3, dpr || 1));
    this.pad = Math.max(8, Math.round(size * 0.024));
    this.cellSize = (size - this.pad * 2) / BOARD_DIM;

    if (this.canvas) {
      this.canvas.width = Math.round(size * this.dpr);
      this.canvas.height = Math.round(size * this.dpr);
    }
  }

  setBoardState(grid, ice, { feverActive = false } = {}) {
    this.grid = grid;
    this.ice = ice;
    this.feverActive = Boolean(feverActive);
  }

  setSelection(cell) {
    this.selected = cell ? { r: cell.r, c: cell.c } : null;
  }

  setCursor(cell) {
    this.cursor = cell ? { r: cell.r, c: cell.c } : null;
  }

  setHint(hint) {
    this.hint = hint ? { r1: hint.r1, c1: hint.c1, r2: hint.r2, c2: hint.c2 } : null;
  }

  isAnimating() {
    return Boolean(this.activeStep) || this.stepQueue.length > 0;
  }

  clearAnimations() {
    this.stepQueue = [];
    this.activeStep = null;
  }

  cellCenter(r, c) {
    return {
      x: this.pad + (c + 0.5) * this.cellSize,
      y: this.pad + (r + 0.5) * this.cellSize,
    };
  }

  localToCell(x, y) {
    const c = Math.floor((x - this.pad) / this.cellSize);
    const r = Math.floor((y - this.pad) / this.cellSize);
    if (r < 0 || r >= BOARD_DIM || c < 0 || c >= BOARD_DIM) return null;
    return { r, c };
  }

  enqueueSteps(steps, { onStepStart = null, onComplete = null } = {}) {
    this.onStepStart = onStepStart;
    this.onQueueComplete = onComplete;
    for (const step of steps) {
      this.stepQueue.push(step);
    }
    if (!this.activeStep) {
      this._advanceStep();
    }
  }

  _durationForStep(step) {
    const scale = this.reducedMotion ? 0.55 : 1;
    switch (step.type) {
      case 'invalid_swap': return 0.22 * scale;
      case 'swap': return 0.13 * scale;
      case 'combo_transform': return 0.28 * scale;
      case 'clear': {
        const heavy = step.comboType === 'supernova_wipe' || step.comboType === 'mega_cross' || step.comboType === 'mega_nova';
        return (heavy ? 0.34 : 0.24) * scale;
      }
      case 'fall': return 0.19 * scale;
      case 'shuffle': return 0.42 * scale;
      default: return 0.16 * scale;
    }
  }

  _advanceStep() {
    if (this.stepQueue.length === 0) {
      this.activeStep = null;
      const done = this.onQueueComplete;
      this.onQueueComplete = null;
      this.onStepStart = null;
      if (typeof done === 'function') done();
      return;
    }

    const step = this.stepQueue.shift();
    this.activeStep = {
      step,
      elapsed: 0,
      duration: this._durationForStep(step),
    };

    if (step.boardBefore) this.grid = step.boardBefore;
    else if (step.board) this.grid = step.board;
    if (step.ice) this.ice = step.ice;

    this._triggerStepEffects(step);
    if (typeof this.onStepStart === 'function') {
      this.onStepStart(step);
    }
  }

  _triggerStepEffects(step) {
    if (step.type === 'combo_transform') {
      const origin = this.cellCenter(step.origin.r, step.origin.c);
      const targets = (step.targets || []).map((t) => this.cellCenter(t.r, t.c));
      this.arcs.push({ origin, targets, age: 0, life: 0.34, color: '#fde68a' });
      this.flashAlpha = 0.22;
      this.flashColor = '#fde68a';
      this.spawnBadge(origin.x, origin.y - this.cellSize * 0.3, COMBO_LABELS[step.comboType] || '虹晶超载!', '#fde68a', 1.15);
      return;
    }

    if (step.type === 'shuffle') {
      this.rings.push({
        x: this.width * 0.5,
        y: this.height * 0.5,
        maxR: this.width * 0.54,
        color: '#e2a84b',
        age: 0,
        life: 0.48,
        lineWidth: 5,
      });
      this.spawnBadge(this.width * 0.5, this.height * 0.48, '星阵重排 · AUTO SHUFFLE', '#fde68a', 1.1);
      return;
    }

    if (step.type !== 'clear') return;

    // 1. 清除晶石的碎片粒子
    let sumX = 0;
    let sumY = 0;
    const cleared = step.cleared || [];
    for (const item of cleared) {
      const pt = this.cellCenter(item.r, item.c);
      sumX += pt.x;
      sumY += pt.y;
      const pal = item.color >= 0 ? GEM_PALETTE[item.color % GEM_PALETTE.length] : GEM_PALETTE[0];
      const count = cleared.length > 20 ? 3 : 6;
      for (let i = 0; i < count; i += 1) {
        const ang = (Math.PI * 2 * i) / count + ((item.id * 0.73 + i) % 1) * 0.6;
        const speed = 75 + ((item.id * 31 + i * 47) % 140);
        this.particles.push({
          x: pt.x,
          y: pt.y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed - 35,
          size: 3.5 + ((item.id + i) % 4),
          color: i % 3 === 0 ? pal.hi : pal.fill,
          rot: ang,
          vrot: (i % 2 === 0 ? 1 : -1) * 6,
          age: 0,
          life: 0.42 + ((i * 0.05) % 0.18),
        });
      }
    }

    // 2. 破冰碎片
    for (const iceHit of step.iceBroken || []) {
      const pt = this.cellCenter(iceHit.r, iceHit.c);
      for (let i = 0; i < 4; i += 1) {
        const ang = (Math.PI * 2 * i) / 4 + 0.4;
        this.particles.push({
          x: pt.x,
          y: pt.y,
          vx: Math.cos(ang) * 95,
          vy: Math.sin(ang) * 95 - 20,
          size: 4.5,
          color: '#bae6fd',
          rot: ang,
          vrot: 7,
          age: 0,
          life: 0.4,
        });
      }
    }

    // 3. 激光 / 闪电 / 超新星震荡波
    let shake = 0;
    for (const fx of step.effects || []) {
      if (fx.type === 'beam_h' || fx.type === 'beam_v') {
        const pal = fx.color >= 0 ? GEM_PALETTE[fx.color % GEM_PALETTE.length] : GEM_PALETTE[0];
        this.beams.push({
          dir: fx.type === 'beam_h' ? 'h' : 'v',
          index: fx.type === 'beam_h' ? fx.row : fx.col,
          color: fx.mega ? '#e2a84b' : pal.fill,
          hi: '#ffffff',
          age: 0,
          life: fx.mega ? 0.4 : 0.3,
          width: fx.mega ? this.cellSize * 0.72 : this.cellSize * 0.48,
        });
        shake = Math.max(shake, fx.mega ? 7 : 4.5);
      } else if (fx.type === 'nova') {
        const pt = this.cellCenter(fx.row, fx.col);
        const maxR = (fx.radius + 0.85) * this.cellSize;
        this.rings.push({
          x: pt.x,
          y: pt.y,
          maxR,
          color: fx.mega ? '#fde68a' : '#f59e0b',
          age: 0,
          life: fx.mega ? 0.45 : 0.34,
          lineWidth: fx.mega ? 7 : 4.5,
        });
        this.rings.push({
          x: pt.x,
          y: pt.y,
          maxR: maxR * 0.75,
          color: '#38bdf8',
          age: 0,
          life: 0.32,
          lineWidth: 3,
        });
        this.flashAlpha = Math.max(this.flashAlpha, fx.mega ? 0.32 : 0.16);
        this.flashColor = '#fef3c7';
        shake = Math.max(shake, fx.mega ? 10 : 6);
      } else if (fx.type === 'lightning') {
        const origin = this.cellCenter(fx.origin.r, fx.origin.c);
        const targets = (fx.targets || []).map((t) => this.cellCenter(t.r, t.c));
        const pal = fx.targetColor >= 0 ? GEM_PALETTE[fx.targetColor % GEM_PALETTE.length] : GEM_PALETTE[0];
        this.arcs.push({ origin, targets, age: 0, life: 0.38, color: pal.hi });
        this.flashAlpha = Math.max(this.flashAlpha, 0.24);
        this.flashColor = '#e0f2fe';
        shake = Math.max(shake, 6.5);
      } else if (fx.type === 'supernova_wipe') {
        const pt = this.cellCenter(fx.origin.r, fx.origin.c);
        this.rings.push({ x: pt.x, y: pt.y, maxR: this.width * 0.82, color: '#fde68a', age: 0, life: 0.55, lineWidth: 10 });
        this.rings.push({ x: pt.x, y: pt.y, maxR: this.width * 0.65, color: '#38bdf8', age: 0, life: 0.48, lineWidth: 6 });
        this.flashAlpha = 0.48;
        this.flashColor = '#ffffff';
        shake = 12;
      }
    }

    if (shake > 0 && !this.reducedMotion) {
      this.shakeTime = 0.22;
      this.shakeMag = Math.max(this.shakeMag, shake);
    }

    // 4. 飘字徽章（得分、连消倍率、特效组合名与极速加时）
    const cx = cleared.length > 0 ? sumX / cleared.length : this.width * 0.5;
    const cy = cleared.length > 0 ? sumY / cleared.length : this.height * 0.5;
    if (step.points > 0) {
      this.spawnBadge(cx, cy, `+${step.points}`, step.chain >= 2 ? '#fde68a' : '#f8fafc', step.chain >= 3 ? 1.15 : 0.96);
    }
    if (step.chain >= 2) {
      this.spawnBadge(cx, cy - 26, `COMBO ×${step.chain}`, '#38bdf8', 1.12);
    }
    if (step.comboType && COMBO_LABELS[step.comboType]) {
      this.spawnBadge(this.width * 0.5, Math.max(46, cy - 42), COMBO_LABELS[step.comboType], '#fde68a', 1.24);
    }
    if (step.timeBonus > 0) {
      this.spawnBadge(this.width - 66, 42, `+${step.timeBonus}s`, '#2dd4bf', 1.05);
    }
  }

  spawnBadge(x, y, text, color = '#fde68a', scale = 1) {
    this.badges.push({
      x: Math.max(64, Math.min(this.width - 64, x)),
      y: Math.max(32, Math.min(this.height - 28, y)),
      text: String(text),
      color,
      scale,
      age: 0,
      life: 0.95,
    });
  }

  step(dt) {
    const safeDt = Math.max(0, Math.min(0.1, dt || 0));
    this.time += safeDt;

    if (this.activeStep) {
      this.activeStep.elapsed += safeDt;
      if (this.activeStep.elapsed >= this.activeStep.duration) {
        const finished = this.activeStep.step;
        if (finished.boardAfter) this.grid = finished.boardAfter;
        if (finished.ice) this.ice = finished.ice;
        this._advanceStep();
      }
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - safeDt);
      if (this.shakeTime === 0) this.shakeMag = 0;
    }

    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - safeDt * 1.6);
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.age += safeDt;
      if (p.age >= p.life) {
        this.particles.splice(i, 1);
      } else {
        p.x += p.vx * safeDt;
        p.y += p.vy * safeDt;
        p.vy += 320 * safeDt;
        p.rot += p.vrot * safeDt;
      }
    }

    for (let i = this.beams.length - 1; i >= 0; i -= 1) {
      this.beams[i].age += safeDt;
      if (this.beams[i].age >= this.beams[i].life) this.beams.splice(i, 1);
    }

    for (let i = this.arcs.length - 1; i >= 0; i -= 1) {
      this.arcs[i].age += safeDt;
      if (this.arcs[i].age >= this.arcs[i].life) this.arcs.splice(i, 1);
    }

    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      this.rings[i].age += safeDt;
      if (this.rings[i].age >= this.rings[i].life) this.rings.splice(i, 1);
    }

    for (let i = this.badges.length - 1; i >= 0; i -= 1) {
      const b = this.badges[i];
      b.age += safeDt;
      b.y -= 34 * safeDt;
      if (b.age >= b.life) this.badges.splice(i, 1);
    }
  }

  render() {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 轻微震屏
    if (this.shakeTime > 0 && !this.reducedMotion) {
      const ratio = this.shakeTime / 0.22;
      const dx = Math.sin(this.time * 90) * this.shakeMag * ratio;
      const dy = Math.cos(this.time * 115) * this.shakeMag * ratio;
      ctx.translate(dx, dy);
    }

    this._drawBoardFrame(ctx);
    this._drawSocketsAndIce(ctx);

    // 裁切至棋盘内域，防止顶部掉落新晶石超出外框
    ctx.save();
    roundedRectPath(ctx, this.pad - 2, this.pad - 2, this.width - this.pad * 2 + 4, this.height - this.pad * 2 + 4, 14);
    ctx.clip();

    this._drawGems(ctx);
    this._drawSelectionAndHint(ctx);
    this._drawBeams(ctx);
    this._drawArcs(ctx);
    this._drawRings(ctx);
    this._drawParticles(ctx);

    if (this.flashAlpha > 0.005) {
      ctx.fillStyle = this.flashColor;
      ctx.globalAlpha = this.flashAlpha;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    this._drawBadges(ctx);
    ctx.restore();
  }

  _drawBoardFrame(ctx) {
    const w = this.width;
    const h = this.height;
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0e1729');
    bg.addColorStop(0.5, '#09111f');
    bg.addColorStop(1, '#070c16');
    roundedRectPath(ctx, 1, 1, w - 2, h - 2, 18);
    ctx.fillStyle = bg;
    ctx.fill();

    // 狂热模式下黄铜金呼吸边框
    const borderGrad = ctx.createLinearGradient(0, 0, w, h);
    if (this.feverActive) {
      const pulse = 0.65 + 0.35 * Math.sin(this.time * 10);
      borderGrad.addColorStop(0, `rgba(253, 230, 138, ${pulse})`);
      borderGrad.addColorStop(0.5, '#f59e0b');
      borderGrad.addColorStop(1, '#38bdf8');
      ctx.lineWidth = 3;
    } else {
      borderGrad.addColorStop(0, 'rgba(226, 168, 75, 0.52)');
      borderGrad.addColorStop(0.5, 'rgba(148, 163, 184, 0.28)');
      borderGrad.addColorStop(1, 'rgba(56, 189, 248, 0.45)');
      ctx.lineWidth = 2;
    }
    ctx.strokeStyle = borderGrad;
    ctx.stroke();

    // 四角黄铜铆钉点缀
    const rivetOffset = 7;
    const rivets = [
      [rivetOffset, rivetOffset],
      [w - rivetOffset, rivetOffset],
      [rivetOffset, h - rivetOffset],
      [w - rivetOffset, h - rivetOffset],
    ];
    ctx.fillStyle = 'rgba(226, 168, 75, 0.55)';
    for (const [rx, ry] of rivets) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawSocketsAndIce(ctx) {
    const cs = this.cellSize;
    const gap = Math.max(2, cs * 0.055);

    for (let r = 0; r < BOARD_DIM; r += 1) {
      for (let c = 0; c < BOARD_DIM; c += 1) {
        const x = this.pad + c * cs + gap;
        const y = this.pad + r * cs + gap;
        const s = cs - gap * 2;
        const alt = (r + c) % 2 === 0;

        roundedRectPath(ctx, x, y, s, s, Math.max(6, s * 0.16));
        ctx.fillStyle = alt ? '#0d1627' : '#111d33';
        ctx.fill();

        ctx.strokeStyle = alt ? 'rgba(148, 163, 184, 0.12)' : 'rgba(56, 189, 248, 0.11)';
        ctx.lineWidth = 1;
        ctx.stroke();

        const iceLvl = this.ice ? this.ice[r][c] : 0;
        if (iceLvl > 0) {
          this._drawIceTile(ctx, x, y, s, iceLvl);
        }
      }
    }
  }

  _drawIceTile(ctx, x, y, s, level) {
    ctx.save();
    roundedRectPath(ctx, x + 1, y + 1, s - 2, s - 2, Math.max(5, s * 0.15));
    const grad = ctx.createLinearGradient(x, y, x + s, y + s);
    if (level >= 2) {
      grad.addColorStop(0, 'rgba(186, 230, 253, 0.42)');
      grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.3)');
      grad.addColorStop(1, 'rgba(14, 116, 144, 0.46)');
    } else {
      grad.addColorStop(0, 'rgba(186, 230, 253, 0.25)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.14)');
    }
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = level >= 2 ? 'rgba(224, 242, 254, 0.85)' : 'rgba(125, 211, 252, 0.58)';
    ctx.lineWidth = level >= 2 ? 2.2 : 1.4;
    ctx.stroke();

    // 冰晶斜切高光
    ctx.beginPath();
    ctx.moveTo(x + s * 0.18, y + s * 0.34);
    ctx.lineTo(x + s * 0.34, y + s * 0.18);
    ctx.moveTo(x + s * 0.65, y + s * 0.82);
    ctx.lineTo(x + s * 0.82, y + s * 0.65);
    ctx.strokeStyle = 'rgba(240, 249, 255, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    if (level >= 2) {
      // 双层冻晶角标
      ctx.strokeStyle = 'rgba(253, 230, 138, 0.78)';
      ctx.lineWidth = 1.4;
      roundedRectPath(ctx, x + 5, y + 5, s - 10, s - 10, Math.max(3, s * 0.1));
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawGems(ctx) {
    if (!this.grid) return;

    const anim = this.activeStep;
    const progress = anim ? Math.min(1, anim.elapsed / Math.max(0.001, anim.duration)) : 0;

    // 1. 下落动画帧：插值移动全部下坠与新生成晶石
    if (anim && anim.step.type === 'fall') {
      const eased = easeInQuad(progress);
      const movingIds = new Set();
      const boardAfter = anim.step.boardAfter || this.grid;

      for (const mv of anim.step.moves || []) {
        movingIds.add(mv.id);
      }

      // 静止未动的晶石
      for (let r = 0; r < BOARD_DIM; r += 1) {
        for (let c = 0; c < BOARD_DIM; c += 1) {
          const g = boardAfter[r][c];
          if (!g || movingIds.has(g.id)) continue;
          const pt = this.cellCenter(r, c);
          this._drawSingleGem(ctx, g, pt.x, pt.y, 1, 1);
        }
      }

      // 坠落中的晶石（落地微弹）
      for (const mv of anim.step.moves || []) {
        const curRow = mv.fromRow + (mv.toRow - mv.fromRow) * eased;
        const pt = this.cellCenter(curRow, mv.col);
        const bounce = progress > 0.82 ? 1 + Math.sin(((progress - 0.82) / 0.18) * Math.PI) * 0.08 : 1;
        this._drawSingleGem(ctx, mv, pt.x, pt.y, bounce, 1);
      }
      return;
    }

    // 2. 交换或非法回弹动画帧
    if (anim && (anim.step.type === 'swap' || anim.step.type === 'invalid_swap')) {
      const { a, b } = anim.step;
      const t = anim.step.type === 'swap'
        ? easeOutCubic(progress)
        : Math.sin(progress * Math.PI) * 0.42;

      for (let r = 0; r < BOARD_DIM; r += 1) {
        for (let c = 0; c < BOARD_DIM; c += 1) {
          const g = this.grid[r][c];
          if (!g) continue;
          if ((r === a.r && c === a.c) || (r === b.r && c === b.c)) continue;
          const pt = this.cellCenter(r, c);
          this._drawSingleGem(ctx, g, pt.x, pt.y, 1, 1);
        }
      }

      const gemA = this.grid[a.r][a.c];
      const gemB = this.grid[b.r][b.c];
      const ptA = this.cellCenter(a.r, a.c);
      const ptB = this.cellCenter(b.r, b.c);

      if (gemB) {
        const bx = ptB.x + (ptA.x - ptB.x) * t;
        const by = ptB.y + (ptA.y - ptB.y) * t;
        this._drawSingleGem(ctx, gemB, bx, by, 1.04, 1);
      }
      if (gemA) {
        const ax = ptA.x + (ptB.x - ptA.x) * t;
        const ay = ptA.y + (ptB.y - ptA.y) * t;
        this._drawSingleGem(ctx, gemA, ax, ay, 1.08, 1);
      }
      return;
    }

    // 3. 清除动画帧：被消除晶石快速闪亮缩放消散，新生成特效晶弹入
    if (anim && anim.step.type === 'clear') {
      const clearMap = new Set((anim.step.cleared || []).map((x) => `${x.r},${x.c}`));
      const spawnMap = new Map((anim.step.spawned || []).map((x) => [`${x.r},${x.c}`, x]));

      for (let r = 0; r < BOARD_DIM; r += 1) {
        for (let c = 0; c < BOARD_DIM; c += 1) {
          const k = `${r},${c}`;
          const pt = this.cellCenter(r, c);
          if (clearMap.has(k)) {
            const oldGem = this.grid[r][c];
            if (oldGem && progress < 0.72) {
              const s = 1 + progress * 0.28;
              const alpha = Math.max(0, 1 - progress / 0.72);
              this._drawSingleGem(ctx, oldGem, pt.x, pt.y, s, alpha);
            }
            const spawned = spawnMap.get(k);
            if (spawned && progress > 0.3) {
              const p2 = easeOutCubic((progress - 0.3) / 0.7);
              this._drawSingleGem(ctx, spawned, pt.x, pt.y, 0.35 + p2 * 0.75, p2);
            }
          } else if (this.grid[r][c]) {
            this._drawSingleGem(ctx, this.grid[r][c], pt.x, pt.y, 1, 1);
          }
        }
      }
      return;
    }

    // 4. 自动重排动画帧
    if (anim && anim.step.type === 'shuffle') {
      const board = progress < 0.5 ? anim.step.boardBefore : anim.step.boardAfter;
      const scale = progress < 0.5 ? 1 - progress * 1.4 : 0.3 + (progress - 0.5) * 1.4;
      for (let r = 0; r < BOARD_DIM; r += 1) {
        for (let c = 0; c < BOARD_DIM; c += 1) {
          const g = board && board[r][c];
          if (!g) continue;
          const pt = this.cellCenter(r, c);
          this._drawSingleGem(ctx, g, pt.x, pt.y, Math.max(0.2, scale), 1);
        }
      }
      return;
    }

    // 5. 常规静态 / 虹晶转化帧
    const activeGrid = anim && anim.step.type === 'combo_transform' && progress > 0.45
      ? anim.step.boardAfter
      : this.grid;

    for (let r = 0; r < BOARD_DIM; r += 1) {
      for (let c = 0; c < BOARD_DIM; c += 1) {
        const g = activeGrid[r][c];
        if (!g) continue;
        const pt = this.cellCenter(r, c);
        const isSel = this.selected && this.selected.r === r && this.selected.c === c;
        const pulse = isSel ? 1.09 + 0.04 * Math.sin(this.time * 8) : 1;
        this._drawSingleGem(ctx, g, pt.x, pt.y, pulse, 1);
      }
    }
  }

  _drawSingleGem(ctx, gem, cx, cy, scale = 1, alpha = 1) {
    const r = this.cellSize * 0.37 * scale;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(cx, cy);

    if (gem.special === 'core') {
      this._drawSolarCore(ctx, r);
      ctx.restore();
      return;
    }

    const pal = GEM_PALETTE[(gem.color >= 0 ? gem.color : 0) % GEM_PALETTE.length];

    // 柔光底晕（特效晶增强脉动）
    const hasSpecial = Boolean(gem.special);
    const glowR = r * (hasSpecial ? 1.42 + 0.1 * Math.sin(this.time * 6) : 1.12);
    const halo = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, glowR);
    halo.addColorStop(0, pal.glow);
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, glowR, 0, Math.PI * 2);
    ctx.fill();

    // 绘制多面体主廓与内切割面
    this._traceGemShape(ctx, pal.shape, r);
    const bodyGrad = ctx.createLinearGradient(-r, -r, r, r);
    bodyGrad.addColorStop(0, pal.hi);
    bodyGrad.addColorStop(0.28, pal.mid);
    bodyGrad.addColorStop(0.65, pal.fill);
    bodyGrad.addColorStop(1, pal.lo);
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = pal.rim;
    ctx.stroke();

    // 内部冠台切面（突出珠宝多面体质感与色盲形状识别）
    ctx.save();
    this._traceGemShape(ctx, pal.shape, r * 0.56);
    const innerGrad = ctx.createLinearGradient(-r * 0.5, -r * 0.6, r * 0.5, r * 0.6);
    innerGrad.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
    innerGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.14)');
    innerGrad.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
    ctx.fillStyle = innerGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.restore();

    // 左上角高光镜面点
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.28, -r * 0.32, r * 0.18, r * 0.09, -0.65, 0, Math.PI * 2);
    ctx.fill();

    // 特效晶叠层标识
    if (gem.special === 'beam_h' || gem.special === 'beam_v') {
      this._drawBeamOverlay(ctx, r, gem.special === 'beam_h');
    } else if (gem.special === 'bomb') {
      this._drawBombOverlay(ctx, r);
    }

    ctx.restore();
  }

  _traceGemShape(ctx, shape, r) {
    ctx.beginPath();
    if (shape === 'hexagon') {
      for (let i = 0; i < 6; i += 1) {
        const ang = (Math.PI / 3) * i - Math.PI / 6;
        const px = Math.cos(ang) * r;
        const py = Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (shape === 'diamond') {
      ctx.moveTo(0, -r * 1.08);
      ctx.lineTo(r * 0.92, 0);
      ctx.lineTo(0, r * 1.08);
      ctx.lineTo(-r * 0.92, 0);
      ctx.closePath();
    } else if (shape === 'square') {
      // 祖母绿切角八边形方晶
      const s = r * 0.9;
      const ch = s * 0.36;
      ctx.moveTo(-s + ch, -s);
      ctx.lineTo(s - ch, -s);
      ctx.lineTo(s, -s + ch);
      ctx.lineTo(s, s - ch);
      ctx.lineTo(s - ch, s);
      ctx.lineTo(-s + ch, s);
      ctx.lineTo(-s, s - ch);
      ctx.lineTo(-s, -s + ch);
      ctx.closePath();
    } else if (shape === 'triangle') {
      const topY = -r * 1.02;
      const botY = r * 0.84;
      const halfW = r * 1.02;
      ctx.moveTo(0, topY);
      ctx.lineTo(halfW, botY);
      ctx.lineTo(-halfW, botY);
      ctx.closePath();
    } else if (shape === 'star') {
      const spikes = 5;
      const innerR = r * 0.48;
      for (let i = 0; i < spikes * 2; i += 1) {
        const rad = i % 2 === 0 ? r * 1.08 : innerR;
        const ang = (Math.PI * i) / spikes - Math.PI / 2;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
    }
  }

  _drawBeamOverlay(ctx, r, horizontal) {
    const pulse = 0.72 + 0.28 * Math.sin(this.time * 8);
    ctx.save();
    if (!horizontal) ctx.rotate(Math.PI / 2);

    // 贯穿晶体的白色激光芯带
    const barGrad = ctx.createLinearGradient(-r * 1.05, 0, r * 1.05, 0);
    barGrad.addColorStop(0, 'rgba(255,255,255,0)');
    barGrad.addColorStop(0.25, `rgba(254, 249, 195, ${0.85 * pulse})`);
    barGrad.addColorStop(0.5, '#ffffff');
    barGrad.addColorStop(0.75, `rgba(254, 249, 195, ${0.85 * pulse})`);
    barGrad.addColorStop(1, 'rgba(255,255,255,0)');

    ctx.fillStyle = barGrad;
    ctx.fillRect(-r * 1.08, -r * 0.14, r * 2.16, r * 0.28);

    // 左右双能量箭头
    const tip = r * (0.98 + 0.08 * Math.sin(this.time * 9));
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0b0f17';
    ctx.lineWidth = 1.2;

    // 左箭头
    ctx.beginPath();
    ctx.moveTo(-tip, 0);
    ctx.lineTo(-tip + r * 0.34, -r * 0.26);
    ctx.lineTo(-tip + r * 0.34, r * 0.26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 右箭头
    ctx.beginPath();
    ctx.moveTo(tip, 0);
    ctx.lineTo(tip - r * 0.34, -r * 0.26);
    ctx.lineTo(tip - r * 0.34, r * 0.26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  _drawBombOverlay(ctx, r) {
    const pulse = 0.86 + 0.14 * Math.sin(this.time * 9);
    ctx.save();

    // 旋转轨道约束环
    ctx.rotate(this.time * 1.9);
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 2.1;
    ctx.setLineDash([r * 0.45, r * 0.26]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.02, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 反向内核环
    ctx.rotate(-this.time * 3.8);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.54 * pulse, 0, Math.PI * 2);
    ctx.stroke();

    // 炽热超新星核心
    const coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.46);
    coreGrad.addColorStop(0, '#ffffff');
    coreGrad.addColorStop(0.55, '#fde68a');
    coreGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.46, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawSolarCore(ctx, r) {
    const pulse = 0.94 + 0.08 * Math.sin(this.time * 7);
    ctx.save();

    // 炫彩星核外晕
    const aura = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.42);
    aura.addColorStop(0, 'rgba(254, 240, 138, 0.78)');
    aura.addColorStop(0.55, 'rgba(56, 189, 248, 0.34)');
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.42, 0, Math.PI * 2);
    ctx.fill();

    // 深钛星核底盘
    ctx.fillStyle = '#0b0f17';
    ctx.strokeStyle = '#e2a84b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 6 色环绕晶瓣（黄铜/冰蓝/翡翠/赤曜/烈阳/银霜 — 零紫色）
    ctx.save();
    ctx.rotate(this.time * 1.4);
    for (let i = 0; i < GEM_PALETTE.length; i += 1) {
      const ang = (Math.PI * 2 * i) / GEM_PALETTE.length;
      const px = Math.cos(ang) * r * 0.64;
      const py = Math.sin(ang) * r * 0.64;
      ctx.fillStyle = GEM_PALETTE[i].fill;
      ctx.beginPath();
      ctx.arc(px, py, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
    ctx.restore();

    // 旋转八芒星冠
    ctx.save();
    ctx.rotate(-this.time * 2.1);
    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = '#e2a84b';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < 16; i += 1) {
      const rad = (i % 2 === 0 ? r * 0.68 : r * 0.28) * pulse;
      const ang = (Math.PI * i) / 8;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 纯白炽光核心
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.25 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawSelectionAndHint(ctx) {
    const cs = this.cellSize;

    // 键盘焦点框
    if (this.cursor) {
      const x = this.pad + this.cursor.c * cs + 3;
      const y = this.pad + this.cursor.r * cs + 3;
      roundedRectPath(ctx, x, y, cs - 6, cs - 6, 9);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 当前选中框（黄铜四角准星）
    if (this.selected) {
      const x = this.pad + this.selected.c * cs + 3;
      const y = this.pad + this.selected.r * cs + 3;
      const s = cs - 6;
      const len = Math.max(8, s * 0.28);
      ctx.save();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(226, 168, 75, 0.8)';
      ctx.shadowBlur = 10;

      const corners = [
        [x, y, 1, 1],
        [x + s, y, -1, 1],
        [x, y + s, 1, -1],
        [x + s, y + s, -1, -1],
      ];
      for (const [cx, cy, dx, dy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * len, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + dy * len);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 智能提示呼吸微光 + 方向指引箭头
    if (this.hint && !this.isAnimating()) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 6.5);
      const cells = [
        { r: this.hint.r1, c: this.hint.c1 },
        { r: this.hint.r2, c: this.hint.c2 },
      ];

      ctx.save();
      for (const cell of cells) {
        const x = this.pad + cell.c * cs + 3;
        const y = this.pad + cell.r * cs + 3;
        roundedRectPath(ctx, x, y, cs - 6, cs - 6, 10);
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.45 + 0.5 * pulse})`;
        ctx.lineWidth = 2.6;
        ctx.stroke();

        ctx.fillStyle = `rgba(226, 168, 75, ${0.12 + 0.14 * pulse})`;
        ctx.fill();
      }

      const p1 = this.cellCenter(this.hint.r1, this.hint.c1);
      const p2 = this.cellCenter(this.hint.r2, this.hint.c2);
      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      const slide = Math.sin(this.time * 7) * 4;
      const dx = Math.sign(p2.x - p1.x);
      const dy = Math.sign(p2.y - p1.y);

      ctx.fillStyle = '#fde68a';
      ctx.strokeStyle = '#0b0f17';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx + dx * slide, my + dy * slide, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawBeams(ctx) {
    if (!this.beams.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of this.beams) {
      const t = b.age / b.life;
      const alpha = Math.max(0, 1 - t);
      const thick = b.width * (1 - t * 0.45);
      ctx.globalAlpha = alpha;

      if (b.dir === 'h') {
        const y = this.pad + (b.index + 0.5) * this.cellSize;
        const grad = ctx.createLinearGradient(0, y - thick, 0, y + thick);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.32, b.color);
        grad.addColorStop(0.5, b.hi);
        grad.addColorStop(0.68, b.color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(this.pad - 4, y - thick, this.width - this.pad * 2 + 8, thick * 2);
      } else {
        const x = this.pad + (b.index + 0.5) * this.cellSize;
        const grad = ctx.createLinearGradient(x - thick, 0, x + thick, 0);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.32, b.color);
        grad.addColorStop(0.5, b.hi);
        grad.addColorStop(0.68, b.color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x - thick, this.pad - 4, thick * 2, this.height - this.pad * 2 + 8);
      }
    }
    ctx.restore();
  }

  _drawArcs(ctx) {
    if (!this.arcs.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const arc of this.arcs) {
      const alpha = Math.max(0, 1 - arc.age / arc.life);
      ctx.globalAlpha = alpha;

      for (let i = 0; i < arc.targets.length; i += 1) {
        const dst = arc.targets[i];
        const dx = dst.x - arc.origin.x;
        const dy = dst.y - arc.origin.y;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = -dy / dist;
        const ny = dx / dist;

        const drawBolt = (color, width) => {
          ctx.beginPath();
          ctx.moveTo(arc.origin.x, arc.origin.y);
          const segs = 5;
          for (let s = 1; s < segs; s += 1) {
            const f = s / segs;
            const jitter = Math.sin(this.time * 42 + i * 3.1 + s * 4.7) * 9;
            ctx.lineTo(arc.origin.x + dx * f + nx * jitter, arc.origin.y + dy * f + ny * jitter);
          }
          ctx.lineTo(dst.x, dst.y);
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.stroke();
        };

        drawBolt('#e2a84b', 4.5);
        drawBolt(arc.color || '#ffffff', 1.8);
      }
    }
    ctx.restore();
  }

  _drawRings(ctx) {
    if (!this.rings.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const ring of this.rings) {
      const t = easeOutCubic(ring.age / ring.life);
      const alpha = Math.max(0, 1 - t);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = Math.max(1.5, ring.lineWidth * (1 - t * 0.5));
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, Math.max(4, ring.maxR * t), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawParticles(ctx) {
    if (!this.particles.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      const alpha = Math.max(0, 1 - p.age / p.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.lineTo(p.size * 0.78, 0);
      ctx.lineTo(0, p.size);
      ctx.lineTo(-p.size * 0.78, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawBadges(ctx) {
    for (const b of this.badges) {
      const t = b.age / b.life;
      const alpha = t < 0.15 ? t / 0.15 : Math.max(0, 1 - (t - 0.15) / 0.85);
      const pop = t < 0.18 ? 0.78 + (t / 0.18) * 0.28 : 1.06 - t * 0.08;
      const fontSize = Math.round(16 * b.scale * pop);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${fontSize}px ui-monospace, "JetBrains Mono", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(7, 11, 20, 0.92)';
      ctx.strokeText(b.text, b.x, b.y);
      ctx.fillStyle = b.color;
      ctx.fillText(b.text, b.x, b.y);
      ctx.restore();
    }
  }
}
