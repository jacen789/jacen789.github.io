/**
 * 《星核弹射 · STAR CORE BREAKER》Canvas 2D 渲染器
 * 严格遵守 render -> engine 零耦合规范：不导入 ../engine/ 下任何模块，仅消费状态快照。
 * 视觉体系：深钛黑 (#070c14) + 黄铜金 (#e2a84b) + 冰蓝 (#38bdf8) + 珊瑚红 (#f43f5e)，零禁用紫。
 */

const COLS = 7;
const ROWS = 9;
const CELL = 80;
const BOARD_W = COLS * CELL; // 560
const BOARD_H = ROWS * CELL; // 720
const BLOCK_PAD = 6;
const BALL_R = 8.5;
const LAUNCH_Y = BOARD_H - 28;
const FLOOR_Y = BOARD_H - 10;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function heatPalette(hp, maxRef) {
  const ratio = clamp(hp / Math.max(8, maxRef), 0, 1);
  if (ratio < 0.28) {
    return { top: '#0f2940', bot: '#091a2c', border: '#38bdf8', text: '#e0f2fe', glow: 'rgba(56, 189, 248, 0.28)' };
  }
  if (ratio < 0.56) {
    return { top: '#133130', bot: '#0b2021', border: '#2dd4bf', text: '#ccfbf1', glow: 'rgba(45, 212, 191, 0.28)' };
  }
  if (ratio < 0.8) {
    return { top: '#3a2910', bot: '#231808', border: '#e2a84b', text: '#fef3c7', glow: 'rgba(226, 168, 75, 0.32)' };
  }
  return { top: '#421520', bot: '#270b12', border: '#f43f5e', text: '#ffe4e6', glow: 'rgba(244, 63, 94, 0.34)' };
}

function createStars(count = 42) {
  const list = [];
  for (let i = 0; i < count; i++) {
    list.push({
      x: Math.random() * BOARD_W,
      y: Math.random() * BOARD_H,
      r: 0.7 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
      speed: 1 + Math.random() * 2.2,
    });
  }
  return list;
}

function lockTargetLabel(kind) {
  if (kind === 'laser_h' || kind === 'laser_v') return 'LOCK · 激光';
  if (kind === 'bomb') return 'LOCK · 新星';
  if (kind === 'orb') return 'LOCK · +1核';
  if (kind === 'split') return 'LOCK · 分裂';
  if (kind === 'amp') return 'LOCK · ×2';
  if (kind === 'urgent') return 'LOCK · 危急';
  if (kind === 'boss') return 'LOCK · 母舰';
  return 'LOCK';
}

export class BreakerRenderer {
  constructor(canvas, { reduceMotion = false } = {}) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.reduceMotion = Boolean(reduceMotion);
    this.dpr = 1;
    this.cssW = BOARD_W;
    this.cssH = BOARD_H;
    this.scale = 1;
    this.time = 0;
    this.shake = 0;
    this.flash = 0;
    this.breachFlash = 0;
    this.beams = [];
    this.rings = [];
    this.shards = [];
    this.popups = [];
    this.lockFlashes = [];
    this.stars = createStars(42);
    this.resize();
  }

  clearFx() {
    this.shake = 0;
    this.flash = 0;
    this.breachFlash = 0;
    this.beams.length = 0;
    this.rings.length = 0;
    this.shards.length = 0;
    this.popups.length = 0;
    this.lockFlashes.length = 0;
  }

  resize() {
    if (!this.canvas || typeof window === 'undefined') return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(220, Math.round(rect.width || BOARD_W));
    const h = Math.max(280, Math.round(rect.height || BOARD_H));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.scale = Math.min(w / BOARD_W, h / BOARD_H);
  }

  clientToBoard(clientX, clientY) {
    if (!this.canvas) return { x: BOARD_W * 0.5, y: BOARD_H * 0.5 };
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * BOARD_W;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * BOARD_H;
    return { x, y };
  }

  pushEvents(events) {
    if (!Array.isArray(events)) return;
    for (const ev of events) {
      if (ev.type === 'shatter') {
        const isBoss = ev.kind === 'boss';
        const isBomb = ev.kind === 'bomb';
        const count = this.reduceMotion ? (isBoss ? 14 : 5) : (isBoss ? 48 : isBomb ? 26 : 12);
        const col = isBoss ? '#fbbf24' : isBomb ? '#fb923c' : '#7dd3fc';
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = (isBoss ? 420 : isBomb ? 340 : 250) * (0.3 + Math.random() * 0.85);
          this.shards.push({
            x: ev.x + (Math.random() - 0.5) * (ev.w || 40) * 0.5,
            y: ev.y + (Math.random() - 0.5) * (ev.h || 40) * 0.5,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp - 40,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 14,
            size: isBoss ? 6 + Math.random() * 7 : 3.5 + Math.random() * 4.5,
            color: i % 3 === 0 ? '#fef08a' : col,
            life: 0.32 + Math.random() * 0.28,
            maxLife: 0.6,
          });
        }
        if (!this.reduceMotion) {
          this.shake = Math.max(this.shake, isBoss ? 16 : isBomb ? 10 : 3);
        }
        if (this.shards.length > 260) this.shards.splice(0, this.shards.length - 260);
      } else if (ev.type === 'bomb') {
        this.rings.push({ x: ev.x, y: ev.y, r0: 14, r1: 152, color: '#fb923c', width: 12, life: 0.36, maxLife: 0.36 });
        this.rings.push({ x: ev.x, y: ev.y, r0: 8, r1: 112, color: '#fef08a', width: 6, life: 0.24, maxLife: 0.24 });
        if (!this.reduceMotion) this.flash = Math.max(this.flash, 0.16);
        this.popups.push({ x: ev.x, y: ev.y - 12, text: '新星爆破!', color: '#fde047', scale: 1.15, life: 0.72, maxLife: 0.72 });
      } else if (ev.type === 'laser') {
        this.beams.push({
          axis: ev.axis,
          pos: ev.pos,
          color: ev.axis === 'h' ? '#38bdf8' : '#e2a84b',
          life: 0.18,
          maxLife: 0.18,
        });
      } else if (ev.type === 'orbital') {
        this.beams.push({ axis: 'v', pos: ev.x, color: '#fde047', life: 0.34, maxLife: 0.34 });
        this.rings.push({ x: ev.x, y: ev.y, r0: 10, r1: 72, color: '#fde047', width: 7, life: 0.32, maxLife: 0.32 });
        this.popups.push({ x: ev.x, y: ev.y - 16, text: `天雷 -${ev.dmg}`, color: '#fef08a', scale: 1.05, life: 0.65, maxLife: 0.65 });
      } else if (ev.type === 'orb') {
        this.rings.push({ x: ev.x, y: ev.y, r0: 8, r1: 42, color: '#22c55e', width: 4, life: 0.26, maxLife: 0.26 });
        this.popups.push({ x: ev.x, y: ev.y - 10, text: '+1 星核', color: '#86efac', scale: 0.92, life: 0.6, maxLife: 0.6 });
      } else if (ev.type === 'split') {
        this.rings.push({ x: ev.x, y: ev.y, r0: 8, r1: 38, color: '#38bdf8', width: 3.5, life: 0.2, maxLife: 0.2 });
      } else if (ev.type === 'amp') {
        this.rings.push({ x: ev.x, y: ev.y, r0: 8, r1: 40, color: '#f59e0b', width: 4, life: 0.22, maxLife: 0.22 });
        this.popups.push({ x: ev.x, y: ev.y - 10, text: '×2 增幅', color: '#fde68a', scale: 0.88, life: 0.5, maxLife: 0.5 });
      } else if (ev.type === 'bumper') {
        this.rings.push({ x: ev.x, y: ev.y, r0: 6, r1: 38, color: '#38bdf8', width: 4, life: 0.2, maxLife: 0.2 });
      } else if (ev.type === 'breach') {
        this.breachFlash = 0.36;
        if (!this.reduceMotion) this.shake = Math.max(this.shake, 14);
        this.rings.push({ x: ev.x, y: ev.y, r0: 12, r1: 110, color: '#f43f5e', width: 8, life: 0.34, maxLife: 0.34 });
        this.popups.push({ x: ev.x, y: ev.y - 26, text: '护盾 -1', color: '#fda4af', scale: 1.25, life: 0.85, maxLife: 0.85 });
      } else if (ev.type === 'boss_kill') {
        if (!this.reduceMotion) this.flash = 0.3;
        this.rings.push({ x: ev.x, y: ev.y, r0: 20, r1: 240, color: '#fbbf24', width: 14, life: 0.55, maxLife: 0.55 });
        this.popups.push({ x: BOARD_W * 0.5, y: ev.y, text: '母舰击坠！+1盾 +3球', color: '#fde047', scale: 1.35, life: 1.25, maxLife: 1.25 });
      } else if (ev.type === 'all_clear') {
        this.popups.push({ x: BOARD_W * 0.5, y: BOARD_H * 0.42, text: '✦ 全清 +300 ✦', color: '#7dd3fc', scale: 1.38, life: 1.15, maxLife: 1.15 });
      } else if (ev.type === 'auto_speed') {
        this.popups.push({ x: BOARD_W * 0.5, y: 74, text: `⚡ 自动 ${ev.speedMult || 2}× 提速`, color: '#7dd3fc', scale: 0.96, life: 0.9, maxLife: 0.9 });
      } else if (ev.type === 'smart_lock') {
        this.rings.push({ x: ev.x, y: ev.y, r0: 14, r1: 52, color: '#38bdf8', width: 4, life: 0.3, maxLife: 0.3 });
        this.lockFlashes.push({ x: ev.x, y: ev.y, kind: ev.kind || 'lock', life: 0.36, maxLife: 0.36 });
      } else if (ev.type === 'hit' && ev.source === 'ball' && this.shards.length < 180 && !this.reduceMotion) {
        for (let i = 0; i < 2; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 70 + Math.random() * 110;
          this.shards.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            rot: 0,
            vrot: 6,
            size: 2.2,
            color: '#e0f2fe',
            life: 0.16,
            maxLife: 0.16,
          });
        }
      }
    }
    if (this.popups.length > 18) this.popups.splice(0, this.popups.length - 18);
  }

  step(dt) {
    const d = clamp(dt, 0.001, 0.05);
    this.time += d;
    this.shake = Math.max(0, this.shake - d * 38);
    this.flash = Math.max(0, this.flash - d);
    this.breachFlash = Math.max(0, this.breachFlash - d);

    const tick = (arr, fn) => {
      for (let i = arr.length - 1; i >= 0; i--) {
        arr[i].life -= d;
        if (arr[i].life <= 0) arr.splice(i, 1);
        else if (fn) fn(arr[i]);
      }
    };
    tick(this.beams);
    tick(this.rings);
    tick(this.lockFlashes);
    tick(this.shards, (s) => {
      s.x += s.vx * d;
      s.y += s.vy * d;
      s.vy += 420 * d;
      s.vx *= 0.96;
      s.rot += s.vrot * d;
    });
    tick(this.popups, (p) => {
      p.y -= 44 * d;
    });
  }

  _drawLockReticle(ctx, x, y, kind, t, alpha = 1) {
    const pulse = this.reduceMotion ? 0 : Math.sin(t * 8.5) * 2.4;
    const outer = 28 + pulse;
    const inner = 19 + pulse * 0.6;
    const tickOut = outer + 8;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(x, y);

    // Subtle cyan backdrop diamond glow
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, -outer);
    ctx.lineTo(outer, 0);
    ctx.lineTo(0, outer);
    ctx.lineTo(-outer, 0);
    ctx.closePath();
    ctx.fill();

    // Crisp outer cyan diamond
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'miter';
    ctx.stroke();

    // Inner hairline diamond
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.72)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, -inner);
    ctx.lineTo(inner, 0);
    ctx.lineTo(0, inner);
    ctx.lineTo(-inner, 0);
    ctx.closePath();
    ctx.stroke();

    // Cardinal reticle ticks
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -outer - 1); ctx.lineTo(0, -tickOut);
    ctx.moveTo(0, outer + 1); ctx.lineTo(0, tickOut);
    ctx.moveTo(-outer - 1, 0); ctx.lineTo(-tickOut, 0);
    ctx.moveTo(outer + 1, 0); ctx.lineTo(tickOut, 0);
    ctx.stroke();

    // Compact tactical lock label pill above reticle (clamped inside top edge)
    const label = lockTargetLabel(kind);
    const labelY = y < 58 ? outer + 18 : -outer - 18;
    ctx.font = '800 10.5px "JetBrains Mono", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const pw = tw + 12;
    const ph = 18;
    ctx.fillStyle = 'rgba(7, 13, 23, 0.88)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-pw * 0.5, labelY - ph * 0.5, pw, ph, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(label, 0, labelY + 0.5);

    ctx.restore();
  }

  render(game, aimPoints = null) {
    const ctx = this.ctx;
    if (!ctx || !game) return;
    const t = this.time;
    const sx = this.canvas.width / BOARD_W;
    const sy = this.canvas.height / BOARD_H;

    ctx.save();
    ctx.setTransform(sx, 0, 0, sy, 0, 0);

    // 1. Deep Orbital Titanium Chamber Backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, BOARD_H);
    bg.addColorStop(0, '#070d17');
    bg.addColorStop(0.55, '#0b1424');
    bg.addColorStop(1, '#09101d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, BOARD_W, BOARD_H);

    // Subtle subtle starfield
    for (const st of this.stars) {
      const a = 0.14 + 0.22 * (0.5 + 0.5 * Math.sin(t * st.speed + st.phase));
      ctx.fillStyle = `rgba(226, 232, 240, ${a})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle geometric chamber grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.055)';
    ctx.lineWidth = 1;
    for (let c = 1; c < COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(c * CELL, 0);
      ctx.lineTo(c * CELL, FLOOR_Y);
      ctx.stroke();
    }
    for (let r = 1; r < ROWS - 1; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * CELL);
      ctx.lineTo(BOARD_W, r * CELL);
      ctx.stroke();
    }

    // Apply micro shake
    if (this.shake > 0.1) {
      ctx.translate((Math.random() - 0.5) * 2 * this.shake, (Math.random() - 0.5) * 2 * this.shake);
    }

    // 2. Danger rail (row 8 boundary)
    const dangerY = (ROWS - 1) * CELL;
    const inDanger = game.hasDangerBlock();
    const dangerPulse = inDanger ? 0.5 + 0.5 * Math.sin(t * 7.5) : 0.18;
    ctx.save();
    ctx.strokeStyle = inDanger
      ? `rgba(244, 63, 94, ${0.55 + dangerPulse * 0.4})`
      : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = inDanger ? 2.6 : 1.4;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(10, dangerY);
    ctx.lineTo(BOARD_W - 10, dangerY);
    ctx.stroke();
    ctx.setLineDash([]);
    if (inDanger) {
      const dg = ctx.createLinearGradient(0, dangerY - 40, 0, FLOOR_Y);
      dg.addColorStop(0, 'rgba(244, 63, 94, 0)');
      dg.addColorStop(1, `rgba(244, 63, 94, ${0.14 + dangerPulse * 0.12})`);
      ctx.fillStyle = dg;
      ctx.fillRect(0, dangerY - 40, BOARD_W, FLOOR_Y - dangerY + 40);
    }
    ctx.restore();

    // 3. Emergency bumper shield line if charges remain
    if (game.bumperLeft > 0) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.shadowColor = 'rgba(56, 189, 248, 0.65)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(12, FLOOR_Y);
      ctx.lineTo(BOARD_W - 12, FLOOR_Y);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.24)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, FLOOR_Y);
      ctx.lineTo(BOARD_W, FLOOR_Y);
      ctx.stroke();
    }

    // 4. Special Nodes
    for (const n of game.nodes) {
      if (!n.alive) continue;
      const cx = (n.col + 0.5) * CELL;
      const cy = (n.row + 0.5) * CELL + (n.offsetY || 0);
      const bob = Math.sin(t * 4.5 + n.id) * 2;
      const pulse = 1 + (n.pulse || 0) * 0.28;
      ctx.save();
      ctx.translate(cx, cy + bob);
      ctx.scale(pulse, pulse);

      if (n.kind === 'orb') {
        const ringR = 20 + Math.sin(t * 6 + n.id) * 2.5;
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#052e16';
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#dcfce7';
        ctx.font = '900 13px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('+1', 0, 0.5);
      } else if (n.kind === 'laser_h' || n.kind === 'laser_v') {
        const isH = n.kind === 'laser_h';
        const col = isH ? '#38bdf8' : '#e2a84b';
        ctx.fillStyle = isH ? 'rgba(12, 36, 56, 0.92)' : 'rgba(46, 32, 10, 0.92)';
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 3.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (isH) {
          ctx.moveTo(-12, 0); ctx.lineTo(12, 0);
        } else {
          ctx.moveTo(0, -12); ctx.lineTo(0, 12);
        }
        ctx.stroke();
        // Tiny arrowheads
        ctx.fillStyle = col;
        if (isH) {
          ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(-10, -4.5); ctx.lineTo(-10, 4.5); ctx.fill();
          ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(10, -4.5); ctx.lineTo(10, 4.5); ctx.fill();
        } else {
          ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(-4.5, -10); ctx.lineTo(4.5, -10); ctx.fill();
          ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(-4.5, 10); ctx.lineTo(4.5, 10); ctx.fill();
        }
      } else if (n.kind === 'split') {
        ctx.fillStyle = 'rgba(10, 32, 46, 0.92)';
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath(); ctx.arc(-6, -1, 5.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath(); ctx.arc(6, 1, 5.2, 0, Math.PI * 2); ctx.fill();
      } else if (n.kind === 'amp') {
        ctx.fillStyle = 'rgba(48, 30, 8, 0.94)';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.font = '900 14px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('×2', 0, 0.5);
      }
      ctx.restore();
    }

    // 5. Blocks
    let maxRef = 10;
    for (const b of game.blocks) {
      if (b.alive && b.kind !== 'boss' && b.maxHp > maxRef) maxRef = b.maxHp;
    }

    for (const b of game.blocks) {
      if (!b.alive) continue;
      const rx = b.col * CELL + BLOCK_PAD;
      const ry = b.row * CELL + BLOCK_PAD + (b.offsetY || 0);
      const rw = b.w * CELL - BLOCK_PAD * 2;
      const rh = b.h * CELL - BLOCK_PAD * 2;
      const cx = rx + rw * 0.5;
      const cy = ry + rh * 0.5;
      const squash = 1 - (b.recoil || 0) * 0.08;
      const isBoss = b.kind === 'boss';
      const isBomb = b.kind === 'bomb';
      const pal = isBomb
        ? { top: '#57180c', bot: '#320b05', border: '#fb923c', text: '#fef08a', glow: 'rgba(251, 146, 60, 0.4)' }
        : isBoss
        ? { top: '#3a1420', bot: '#1b0910', border: '#e2a84b', text: '#fef3c7', glow: 'rgba(244, 63, 94, 0.36)' }
        : heatPalette(b.hp, maxRef);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(squash, squash);

      // Soft under-glow
      ctx.fillStyle = pal.glow;
      ctx.beginPath();
      ctx.roundRect(-rw * 0.5 - 2, -rh * 0.5 - 2, rw + 4, rh + 4, isBoss ? 18 : 13);
      ctx.fill();

      // Main chamfered plate
      const g = ctx.createLinearGradient(0, -rh * 0.5, 0, rh * 0.5);
      g.addColorStop(0, b.flash > 0 ? '#f8fafc' : pal.top);
      g.addColorStop(1, b.flash > 0 ? '#fde68a' : pal.bot);
      ctx.fillStyle = g;
      ctx.strokeStyle = b.frozen ? '#7dd3fc' : b.flash > 0 ? '#ffffff' : pal.border;
      ctx.lineWidth = isBoss ? 3.2 : isBomb ? 2.6 : 2.1;
      ctx.beginPath();
      ctx.roundRect(-rw * 0.5, -rh * 0.5, rw, rh, isBoss ? 16 : 11);
      ctx.fill();
      ctx.stroke();

      // Top glossy rim hairline
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-rw * 0.5 + 10, -rh * 0.5 + 4);
      ctx.lineTo(rw * 0.5 - 10, -rh * 0.5 + 4);
      ctx.stroke();

      if (isBomb) {
        const bp = 1 + Math.sin(t * 8 + b.id) * 0.1;
        ctx.fillStyle = 'rgba(251, 146, 60, 0.25)';
        ctx.beginPath();
        ctx.arc(0, 0, 22 * bp, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.font = '800 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('✦', 0, -14);
      }

      if (isBoss) {
        ctx.fillStyle = '#e2a84b';
        ctx.font = '800 12px "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.letterSpacing = '2px';
        ctx.fillText('星骸母舰', 0, -34);
        // Boss HP progress bar
        const bw = rw - 38;
        const bh = 8;
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.beginPath();
        ctx.roundRect(-bw * 0.5, 32, bw, bh, 4);
        ctx.fill();
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.roundRect(-bw * 0.5, 32, bw * clamp(b.hp / Math.max(1, b.maxHp), 0, 1), bh, 4);
        ctx.fill();
      }

      if (b.frozen) {
        ctx.fillStyle = 'rgba(125, 211, 252, 0.16)';
        ctx.beginPath();
        ctx.roundRect(-rw * 0.5, -rh * 0.5, rw, rh, 11);
        ctx.fill();
      }

      // Bold HP number
      const hpStr = String(b.hp);
      const fontSize = isBoss ? 36 : hpStr.length >= 3 ? 21 : isBomb ? 22 : 25;
      ctx.fillStyle = b.flash > 0 ? '#0f172a' : pal.text;
      ctx.font = `900 ${fontSize}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hpStr, 0, isBomb ? 8 : isBoss ? 0 : 1);

      ctx.restore();
    }

    // 6. Laser & Orbital beams
    for (const bm of this.beams) {
      const a = clamp(bm.life / bm.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = bm.color;
      ctx.lineWidth = 22 * a;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (bm.axis === 'h') {
        ctx.moveTo(0, bm.pos); ctx.lineTo(BOARD_W, bm.pos);
      } else {
        ctx.moveTo(bm.pos, 0); ctx.lineTo(bm.pos, FLOOR_Y);
      }
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7 * a;
      ctx.stroke();
      ctx.restore();
    }

    // 7. Predictive aim line & magnetic target-lock reticle
    if (game.state === 'aim' && Array.isArray(aimPoints) && aimPoints.length >= 2) {
      const isOd = game.overdriveArmed && game.isOverdriveReady();
      const locked = game.lockedTarget;
      ctx.save();
      ctx.strokeStyle = isOd
        ? 'rgba(253, 224, 71, 0.92)'
        : locked
        ? 'rgba(56, 189, 248, 0.92)'
        : 'rgba(226, 168, 75, 0.85)';
      ctx.lineWidth = isOd ? 3.5 : locked ? 3.1 : 2.8;
      ctx.setLineDash([8, 9]);
      ctx.lineDashOffset = -t * 58;
      ctx.beginPath();
      ctx.moveTo(aimPoints[0].x, aimPoints[0].y);
      ctx.lineTo(aimPoints[1].x, aimPoints[1].y);
      ctx.stroke();

      if (aimPoints.length >= 3) {
        ctx.strokeStyle = isOd
          ? 'rgba(253, 224, 71, 0.45)'
          : locked
          ? 'rgba(125, 211, 252, 0.72)'
          : 'rgba(125, 211, 252, 0.55)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(aimPoints[1].x, aimPoints[1].y);
        ctx.lineTo(aimPoints[2].x, aimPoints[2].y);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Impact ring dot at bounce point
      ctx.fillStyle = isOd ? '#fde047' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(aimPoints[1].x, aimPoints[1].y, locked ? 6 : 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (game.guidedTarget) {
        const gt = game.guidedTarget;
        const p = 0.5 + 0.5 * Math.sin(t * 5.5);
        ctx.save();
        ctx.strokeStyle = `rgba(253, 224, 71, ${0.55 + p * 0.4})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(gt.x, gt.y, 28 + p * 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (locked && typeof locked.x === 'number' && typeof locked.y === 'number') {
        this._drawLockReticle(ctx, locked.x, locked.y, locked.kind, t, 1);
      }
    }

    for (const lf of this.lockFlashes) {
      const a = clamp(lf.life / lf.maxLife, 0, 1);
      this._drawLockReticle(ctx, lf.x, lf.y, lf.kind, t, a);
    }

    // 8. Active Star Core balls & trails
    for (const ball of game.balls) {
      const isGold = ball.amped || ball.pierce > 0;
      if (ball.trail && ball.trail.length > 1) {
        for (let i = 0; i < ball.trail.length - 1; i++) {
          const frac = (i + 1) / ball.trail.length;
          ctx.strokeStyle = isGold
            ? `rgba(251, 191, 36, ${frac * 0.5})`
            : ball.isBonus
            ? `rgba(56, 189, 248, ${frac * 0.42})`
            : `rgba(224, 242, 254, ${frac * 0.42})`;
          ctx.lineWidth = BALL_R * 1.45 * frac;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(ball.trail[i].x, ball.trail[i].y);
          ctx.lineTo(ball.trail[i + 1].x, ball.trail[i + 1].y);
          ctx.stroke();
        }
      }
      ctx.fillStyle = isGold ? '#fde047' : ball.isBonus ? '#7dd3fc' : '#f8fafc';
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isGold ? '#f59e0b' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 9. Turret (current + next landing ghost during volley)
    if (game.nextTurretX !== null && game.state === 'firing') {
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(game.nextTurretX, LAUNCH_Y, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const isOdReady = game.overdriveArmed && game.isOverdriveReady();
    ctx.save();
    ctx.translate(game.turretX, LAUNCH_Y);
    if (game.state === 'aim' || game.ballsToFire > 0) {
      ctx.save();
      ctx.rotate(game.state === 'aim' ? game.aimAngle : game.fireAngle);
      ctx.fillStyle = isOdReady ? '#fbbf24' : '#e2a84b';
      ctx.beginPath();
      ctx.roundRect(4, -5, 22, 10, 4);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = isOdReady ? '#fde047' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isOdReady ? '#fde047' : '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
    ctx.fill();

    // Remaining ball count right beside turret
    const shownCount = game.state === 'firing' ? game.ballsToFire : game.ballCount;
    if (shownCount > 0) {
      ctx.fillStyle = isOdReady ? '#fde047' : '#e2e8f0';
      ctx.font = '800 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`×${shownCount}`, 20, 0);
    }
    ctx.restore();

    // 10. Shockwave rings, shards, popups
    for (const r of this.rings) {
      const p = 1 - clamp(r.life / r.maxLife, 0, 1);
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - p) * (1 - p));
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1.2, r.width * (1 - p * 0.7));
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const s of this.shards) {
      const a = clamp(s.life / s.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.fillStyle = s.color;
      ctx.fillRect(-s.size * 0.5, -s.size * 0.5, s.size, s.size);
      ctx.restore();
    }

    for (const p of this.popups) {
      const a = clamp(p.life / (p.maxLife * 0.45), 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `900 ${Math.round(16 * p.scale)}px "PingFang SC", "JetBrains Mono", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(7, 12, 20, 0.92)';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }

    // 11. Live big combo watermark during exciting volleys
    if (game.state === 'firing' && game.volleyCombo >= 5) {
      const pop = 1 + Math.min(0.45, (game.volleyCombo - 5) / 140);
      ctx.save();
      ctx.font = `900 ${Math.round(32 * pop)}px "JetBrains Mono", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(7, 12, 20, 0.72)';
      const txt = `×${game.volleyCombo}`;
      ctx.strokeText(txt, BOARD_W * 0.5, 16);
      ctx.fillStyle = game.volleyCombo >= 40 ? '#fde047' : game.volleyCombo >= 18 ? '#e2a84b' : '#7dd3fc';
      ctx.fillText(txt, BOARD_W * 0.5, 16);
      ctx.restore();
    }

    // 12. Flashes
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255, 250, 232, ${clamp(this.flash / 0.3, 0, 1) * 0.28})`;
      ctx.fillRect(0, 0, BOARD_W, BOARD_H);
    }
    if (this.breachFlash > 0) {
      ctx.fillStyle = `rgba(244, 63, 94, ${clamp(this.breachFlash / 0.36, 0, 1) * 0.32})`;
      ctx.fillRect(0, 0, BOARD_W, BOARD_H);
    }

    ctx.restore();
  }
}
