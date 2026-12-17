/**
 * 《一闪 · 破阵》Canvas 2D 渲染器与高爽感打击特效管线
 * 复用 art.js 的浪人/敌将/断体/墨金刀光绘制，支持 墨金 / 宣纸 双主题与 prefers-reduced-motion。
 */
import {
  drawBisectedHalf,
  drawCalligraphicSlash,
  drawEnemySilhouette,
  drawGlintStar,
  drawPetal,
  drawRoninArt,
} from './art.js';
import { clamp } from './math.js';
import { GRID_H, GRID_W } from './tactics.js';

function easeOutCubic(t) {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function createPetals(count = 14) {
  const list = [];
  for (let i = 0; i < count; i++) {
    list.push({
      x: Math.random(),
      y: Math.random(),
      vx: 0.012 + Math.random() * 0.02,
      vy: 0.016 + Math.random() * 0.024,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 1.4,
      tilt: Math.random() * Math.PI * 2,
      size: 3.5 + Math.random() * 3.5,
      tint: i % 3 === 0 ? 'gold' : 'red',
      alpha: 0.25 + Math.random() * 0.35,
    });
  }
  return list;
}

export class TacticsRenderer {
  constructor(canvas, { reduceMotion = false } = {}) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.themeId = 'ink';
    this.reduceMotion = Boolean(reduceMotion);
    this.width = 1280;
    this.height = 800;
    this.dpr = 1;
    this.board = { x: 0, y: 0, w: 0, h: 0, tile: 80, pad: 12 };
    this.time = 0;
    this.hitstop = 0;
    this.shakeMag = 0;
    this.kurosawaFlash = 0;
    this.hurtFlash = 0;
    this.slashes = [];
    this.rings = [];
    this.corpses = [];
    this.sparks = [];
    this.bolts = [];
    this.callouts = [];
    this.afterimages = [];
    this.slides = new Map();
    this.pendingFx = [];
    this.petals = createPetals(16);
    this.courtImg = null;
    this.courtReady = false;
    this._scarf = Array.from({ length: 7 }, () => ({ x: 0, y: 0 }));
    this._scarfInit = false;

    if (typeof Image !== 'undefined') {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => { this.courtReady = true; };
      img.src = './court.webp';
      this.courtImg = img;
    }
  }

  setTheme(themeId) {
    this.themeId = themeId === 'paper' ? 'paper' : 'ink';
  }

  clearFx() {
    this.hitstop = 0;
    this.shakeMag = 0;
    this.kurosawaFlash = 0;
    this.hurtFlash = 0;
    this.slashes.length = 0;
    this.rings.length = 0;
    this.corpses.length = 0;
    this.sparks.length = 0;
    this.bolts.length = 0;
    this.callouts.length = 0;
    this.afterimages.length = 0;
    this.slides.clear();
    this.pendingFx.length = 0;
    this._scarfInit = false;
  }

  resize(width, height) {
    if (!this.canvas || typeof window === 'undefined') return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(width || rect.width || window.innerWidth));
    const h = Math.max(220, Math.round(height || rect.height || window.innerHeight));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.width !== w || this.height !== h || this.dpr !== dpr) {
      this.width = w;
      this.height = h;
      this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    const marginX = w < 520 ? 14 : Math.max(32, w * 0.06);
    const marginY = h < 420 ? 12 : Math.max(24, h * 0.06);
    const availW = Math.max(180, w - marginX * 2);
    const availH = Math.max(140, h - marginY * 2);
    const tile = Math.floor(Math.min(availW / GRID_W, availH / GRID_H, 118));
    const bw = tile * GRID_W;
    const bh = tile * GRID_H;
    this.board = {
      x: Math.round((w - bw) * 0.5),
      y: Math.round((h - bh) * 0.5),
      w: bw,
      h: bh,
      tile,
      pad: Math.max(10, Math.round(tile * 0.16)),
    };
  }

  cellCenter(gx, gy) {
    const { x, y, tile } = this.board;
    return {
      x: x + (gx + 0.5) * tile,
      y: y + (gy + 0.5) * tile,
    };
  }

  pointToCell(clientX, clientY) {
    if (!this.canvas) return null;
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const { x, y, tile } = this.board;
    const gx = Math.floor((px - x) / tile);
    const gy = Math.floor((py - y) / tile);
    if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H) return null;
    return { x: gx, y: gy };
  }

  queueTurnEvents(events, summary) {
    if (!Array.isArray(events)) return;
    for (const ev of events) {
      const delay = Math.max(0, Number(ev.delay || 0));
      if (delay <= 0.001) {
        this._spawnEvent(ev);
      } else {
        this.pendingFx.push({ at: this.time + delay, ev });
      }
    }
    if (summary) {
      const kills = summary.kills || 0;
      if (kills >= 4 || summary.waveCleared) {
        this.hitstop = Math.max(this.hitstop, this.reduceMotion ? 0 : 0.085);
        this.shakeMag = Math.max(this.shakeMag, this.reduceMotion ? 0 : Math.min(18, 8 + kills * 2));
        if (!this.reduceMotion && (kills >= 4 || (summary.waveCleared && kills >= 3))) {
          this.kurosawaFlash = 0.14;
        }
      } else if (kills >= 2) {
        this.hitstop = Math.max(this.hitstop, this.reduceMotion ? 0 : 0.055);
        this.shakeMag = Math.max(this.shakeMag, this.reduceMotion ? 0 : 7);
      } else if (kills === 1) {
        this.hitstop = Math.max(this.hitstop, this.reduceMotion ? 0 : 0.032);
        this.shakeMag = Math.max(this.shakeMag, this.reduceMotion ? 0 : 3.5);
      }

      if (summary.waveCleared && kills >= 2) {
        this._addCallout(GRID_W * 0.5 - 0.5, 0.85, kills >= 4 ? `×${kills} 破阵清场！` : '清场！', '#fbbf24', 1.35, 1.05);
      } else if (summary.bonusTurn) {
        this._addCallout(GRID_W * 0.5 - 0.5, 0.85, `★ ×${kills} 免费再动！`, '#fbbf24', 1.3, 1.0);
      }
    }
  }

  _addCallout(gx, gy, text, color = '#f4f1ea', scale = 1, maxLife = 0.85) {
    const p = this.cellCenter(gx, gy);
    this.callouts.push({
      x: p.x,
      y: p.y - this.board.tile * 0.35,
      vy: -36,
      text,
      color,
      scale,
      life: maxLife,
      maxLife,
    });
  }

  _spawnSparks(cx, cy, count, color, speed = 220) {
    const n = this.reduceMotion ? Math.ceil(count * 0.35) : count;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.9);
      const maxLife = 0.25 + Math.random() * 0.35;
      this.sparks.push({
        x: cx,
        y: cy,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 2 + Math.random() * 3.8,
        color,
        life: maxLife,
        maxLife,
      });
    }
  }

  _spawnEvent(ev) {
    const tile = this.board.tile;
    if (ev.type === 'dash') {
      const a = this.cellCenter(ev.fromX, ev.fromY);
      const b = this.cellCenter(ev.toX, ev.toY);
      this.slashes.push({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        width: ev.iai ? Math.max(30, tile * 0.42) : Math.max(20, tile * 0.28),
        iai: ev.iai,
        life: ev.iai ? 0.38 : 0.28,
        maxLife: ev.iai ? 0.38 : 0.28,
      });
      if (!this.reduceMotion) {
        const steps = 4;
        for (let i = 0; i < steps; i++) {
          const t = i / steps;
          this.afterimages.push({
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
            facing: ev.cutAngle,
            life: 0.22 - i * 0.03,
            maxLife: 0.22,
          });
        }
      }
      this.slides.set('player', { fromX: a.x, fromY: a.y, t: 0, dur: 0.1 });
      this._spawnSparks(b.x, b.y, ev.iai ? 20 : 10, ev.iai ? '#fbbf24' : '#f5d08a', ev.iai ? 290 : 190);
    } else if (ev.type === 'iai_ring') {
      const p = this.cellCenter(ev.x, ev.y);
      this.rings.push({ x: p.x, y: p.y, r0: tile * 0.2, r1: tile * 1.9, color: '#fbbf24', width: 9, life: 0.42, maxLife: 0.42 });
      this.rings.push({ x: p.x, y: p.y, r0: tile * 0.1, r1: tile * 1.45, color: '#fffbeb', width: 4, life: 0.3, maxLife: 0.3 });
    } else if (ev.type === 'shock_ring') {
      const p = this.cellCenter(ev.x, ev.y);
      this.rings.push({ x: p.x, y: p.y, r0: tile * 0.2, r1: tile * 1.35, color: '#e2a84b', width: 5, life: 0.26, maxLife: 0.26 });
    } else if (ev.type === 'kill') {
      const p = this.cellCenter(ev.x, ev.y);
      const artKind = ev.kind === 'lancer' ? 'ronin' : ev.kind;
      const rad = ev.kind === 'oni' ? tile * 0.42 : tile * 0.28;
      const ang = ev.cutAngle || 0;
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      const sep = this.reduceMotion ? 22 : 96;
      for (const side of [-1, 1]) {
        this.corpses.push({
          x: p.x + nx * side * 3,
          y: p.y + ny * side * 3,
          vx: nx * side * sep + (Math.random() - 0.5) * 30,
          vy: ny * side * sep + (Math.random() - 0.5) * 30,
          angle: ang,
          vangle: side * (2.6 + Math.random() * 1.8),
          cutAngle: ang,
          aimAngle: ev.facing || 0,
          shieldAngle: ev.facing || 0,
          kind: artKind,
          radius: rad,
          side,
          life: ev.kind === 'oni' ? 0.9 : 0.62,
          maxLife: ev.kind === 'oni' ? 0.9 : 0.62,
        });
      }
      this._spawnSparks(p.x, p.y, ev.kind === 'oni' ? 28 : 12, ev.cause === 'keg' ? '#fb923c' : '#e5484d', 250);
      this._spawnSparks(p.x, p.y, 6, '#fde68a', 200);
      if (ev.cause === 'friendly') {
        this._addCallout(ev.x, ev.y, '借刀杀人！', '#fbbf24', 1.15, 0.95);
      } else if (ev.kind === 'oni') {
        this._addCallout(ev.x, ev.y, '鬼面伏诛！', '#fbbf24', 1.4, 1.15);
      }
    } else if (ev.type === 'hit') {
      const p = this.cellCenter(ev.x, ev.y);
      this._spawnSparks(p.x, p.y, 8, '#fde68a', 170);
      this._addCallout(ev.x, ev.y, `-${ev.amount}`, '#fca5a5', 0.95, 0.55);
    } else if (ev.type === 'keg_boom') {
      const p = this.cellCenter(ev.x, ev.y);
      this.rings.push({ x: p.x, y: p.y, r0: tile * 0.15, r1: tile * 1.85, color: '#f97316', width: 12, life: 0.36, maxLife: 0.36 });
      this.rings.push({ x: p.x, y: p.y, r0: tile * 0.08, r1: tile * 1.35, color: '#fef08a', width: 6, life: 0.24, maxLife: 0.24 });
      this._spawnSparks(p.x, p.y, 26, '#fb923c', 330);
      this._spawnSparks(p.x, p.y, 14, '#fef08a', 240);
      if (!this.reduceMotion) this.shakeMag = Math.max(this.shakeMag, 12);
    } else if (ev.type === 'bump_wall') {
      const p = this.cellCenter(ev.x, ev.y);
      this._spawnSparks(p.x + ev.dx * tile * 0.4, p.y + ev.dy * tile * 0.4, 10, '#e2a84b', 180);
      this._addCallout(ev.x, ev.y, '撞墙！', '#fbbf24', 1.0, 0.7);
      if (!this.reduceMotion) this.shakeMag = Math.max(this.shakeMag, 5);
    } else if (ev.type === 'collide') {
      const p = this.cellCenter(ev.nx, ev.ny);
      this._spawnSparks(p.x, p.y, 12, '#fb923c', 200);
      this._addCallout(ev.nx, ev.ny, '碰撞！', '#fb923c', 1.02, 0.72);
      if (!this.reduceMotion) this.shakeMag = Math.max(this.shakeMag, 6);
    } else if (ev.type === 'push' || ev.type === 'enemy_move') {
      if (ev.fromX !== ev.toX || ev.fromY !== ev.toY) {
        const a = this.cellCenter(ev.fromX, ev.fromY);
        this.slides.set(ev.id, { fromX: a.x, fromY: a.y, t: 0, dur: 0.14 });
      }
    } else if (ev.type === 'thunder') {
      const a = this.cellCenter(ev.fromX, ev.fromY);
      const b = this.cellCenter(ev.toX, ev.toY);
      this.bolts.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: '#7dd3fc', jagged: true, life: 0.24, maxLife: 0.24 });
      this._spawnSparks(b.x, b.y, 12, '#7dd3fc', 220);
    } else if (ev.type === 'enemy_attack' && ev.cells && ev.cells.length > 0) {
      const a = this.cellCenter(ev.fromX, ev.fromY);
      const last = ev.cells[ev.cells.length - 1];
      const b = this.cellCenter(last.x, last.y);
      if (ev.kind === 'arrow' || ev.kind === 'lunge') {
        this.bolts.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: '#f43f5e', jagged: false, life: 0.2, maxLife: 0.2 });
      } else {
        for (const c of ev.cells) {
          const cp = this.cellCenter(c.x, c.y);
          this.rings.push({ x: cp.x, y: cp.y, r0: tile * 0.1, r1: tile * 0.52, color: '#f43f5e', width: 4, life: 0.2, maxLife: 0.2 });
        }
      }
    } else if (ev.type === 'player_hurt') {
      const p = this.cellCenter(ev.x, ev.y);
      this.hurtFlash = 0.28;
      if (!this.reduceMotion) this.shakeMag = Math.max(this.shakeMag, 12);
      this._spawnSparks(p.x, p.y, 18, '#e5484d', 240);
      this._addCallout(ev.x, ev.y, '受伤 -1', '#f87171', 1.18, 0.85);
    } else if (ev.type === 'shield_block') {
      const p = this.cellCenter(ev.x, ev.y);
      this.rings.push({ x: p.x, y: p.y, r0: tile * 0.2, r1: tile * 0.9, color: '#38bdf8', width: 6, life: 0.3, maxLife: 0.3 });
      this._addCallout(ev.x, ev.y, '金身抵挡！', '#7dd3fc', 1.08, 0.8);
    } else if (ev.type === 'keg_spawn') {
      const p = this.cellCenter(ev.x, ev.y);
      this.rings.push({ x: p.x, y: p.y, r0: tile * 0.48, r1: tile * 0.12, color: '#fb923c', width: 4, life: 0.24, maxLife: 0.24 });
    }
  }

  step(dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.time += safeDt;

    if (this.pendingFx.length > 0) {
      const keep = [];
      for (const item of this.pendingFx) {
        if (this.time >= item.at) this._spawnEvent(item.ev);
        else keep.push(item);
      }
      this.pendingFx = keep;
    }

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - safeDt);
      this.kurosawaFlash = Math.max(0, this.kurosawaFlash - safeDt * 0.4);
      return;
    }

    this.shakeMag = Math.max(0, this.shakeMag - safeDt * 42);
    this.kurosawaFlash = Math.max(0, this.kurosawaFlash - safeDt);
    this.hurtFlash = Math.max(0, this.hurtFlash - safeDt);

    for (const [key, s] of this.slides.entries()) {
      s.t += safeDt;
      if (s.t >= s.dur) this.slides.delete(key);
    }

    const tickList = (arr, fn) => {
      for (let i = arr.length - 1; i >= 0; i--) {
        const it = arr[i];
        it.life -= safeDt;
        if (it.life <= 0) {
          arr.splice(i, 1);
        } else if (fn) {
          fn(it);
        }
      }
    };

    tickList(this.slashes);
    tickList(this.rings);
    tickList(this.bolts);
    tickList(this.afterimages);
    tickList(this.corpses, (c) => {
      c.x += c.vx * safeDt;
      c.y += c.vy * safeDt;
      c.vx *= 0.92;
      c.vy *= 0.92;
      c.angle += c.vangle * safeDt;
    });
    tickList(this.sparks, (s) => {
      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;
      s.vx *= 0.9;
      s.vy *= 0.9;
    });
    tickList(this.callouts, (c) => {
      c.y += c.vy * safeDt;
      c.vy *= 0.92;
    });

    if (!this.reduceMotion) {
      for (const p of this.petals) {
        p.x += p.vx * safeDt;
        p.y += p.vy * safeDt;
        p.rot += p.vrot * safeDt;
        p.tilt += safeDt * 2.1;
        if (p.x > 1.04) p.x = -0.04;
        if (p.y > 1.04) {
          p.y = -0.04;
          p.x = Math.random();
        }
      }
    }
  }

  hasActiveFx() {
    return (
      this.hitstop > 0 ||
      this.shakeMag > 0.1 ||
      this.kurosawaFlash > 0 ||
      this.hurtFlash > 0 ||
      this.pendingFx.length > 0 ||
      this.slashes.length > 0 ||
      this.rings.length > 0 ||
      this.corpses.length > 0 ||
      this.sparks.length > 0 ||
      this.bolts.length > 0 ||
      this.callouts.length > 0 ||
      this.afterimages.length > 0 ||
      this.slides.size > 0
    );
  }

  _drawKeg(ctx, cx, cy, tile, isPaper, time, highlighted) {
    const r = tile * 0.27;
    ctx.save();
    ctx.translate(cx, cy);

    // Warm danger aura
    const flick = 1 + Math.sin(time * 9 + cx) * 0.1;
    const aura = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * (highlighted ? 2.15 : 1.55) * flick);
    aura.addColorStop(0, highlighted ? 'rgba(251, 146, 60, 0.52)' : 'rgba(229, 72, 77, 0.28)');
    aura.addColorStop(1, 'rgba(229, 72, 77, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, r * (highlighted ? 2.15 : 1.55) * flick, 0, Math.PI * 2);
    ctx.fill();

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.72, r * 0.88, r * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();

    // Barrel body
    const bodyGrad = ctx.createLinearGradient(-r, 0, r, 0);
    bodyGrad.addColorStop(0, isPaper ? '#8f1d22' : '#7f1d1d');
    bodyGrad.addColorStop(0.5, isPaper ? '#d4353a' : '#dc2626');
    bodyGrad.addColorStop(1, isPaper ? '#7c181d' : '#6c1616');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = highlighted ? '#fef08a' : '#e2a84b';
    ctx.lineWidth = highlighted ? 2.8 : 2;
    ctx.beginPath();
    ctx.roundRect(-r * 0.78, -r * 0.88, r * 1.56, r * 1.66, r * 0.42);
    ctx.fill();
    ctx.stroke();

    // Iron hoops
    ctx.fillStyle = '#1f2430';
    ctx.fillRect(-r * 0.8, -r * 0.56, r * 1.6, r * 0.2);
    ctx.fillRect(-r * 0.8, r * 0.28, r * 1.6, r * 0.2);

    // Kanji "火"
    ctx.fillStyle = '#fef3c7';
    ctx.font = `900 ${Math.max(11, Math.round(r * 0.86))}px "Songti SC", "PingFang SC", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('火', 0, -r * 0.04);

    // Fuse spark
    const spY = -r * 1.08;
    ctx.strokeStyle = '#d6c3a3';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.88);
    ctx.quadraticCurveTo(r * 0.18, -r * 1.05, r * 0.06, spY);
    ctx.stroke();
    drawGlintStar(ctx, r * 0.06, spY, r * (highlighted ? 0.52 : 0.36) * flick, '#fde047');

    ctx.restore();
  }

  _drawArrow(ctx, x1, y1, x2, y2, color, width = 3, head = 10, dashed = false) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 2) return;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    if (dashed) ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2 - Math.cos(ang) * head * 0.65, y2 - Math.sin(ang) * head * 0.65);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.translate(x2, y2);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-head, -head * 0.52);
    ctx.lineTo(-head * 0.72, 0);
    ctx.lineTo(-head, head * 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawBadge(ctx, cx, cy, text, bg, border, fg) {
    ctx.save();
    ctx.font = '800 13px "Plus Jakarta Sans", "PingFang SC", sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 18;
    const ph = 26;
    const bx = clamp(cx - pw * 0.5, 8, this.width - pw - 8);
    const by = clamp(cy - ph, 8, this.height - ph - 8);
    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bx, by, pw, ph, 999);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + pw * 0.5, by + ph * 0.5 + 0.5);
    ctx.restore();
  }

  render(run, { validMoves = [], hoverCell = null, preview = null } = {}) {
    const ctx = this.ctx;
    if (!ctx || !run) return;
    const isPaper = this.themeId === 'paper';
    const { width, height, dpr, board } = this;
    const { x: bx, y: by, w: bw, h: bh, tile, pad } = board;
    const time = this.time;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Backdrop
    ctx.fillStyle = isPaper ? '#f2ece0' : '#090b10';
    ctx.fillRect(0, 0, width, height);

    if (this.courtReady && this.courtImg) {
      const iw = this.courtImg.naturalWidth || 1;
      const ih = this.courtImg.naturalHeight || 1;
      const scale = Math.max(width / iw, height / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.save();
      ctx.globalAlpha = isPaper ? 0.22 : 0.42;
      if (isPaper) ctx.filter = 'sepia(0.85)';
      ctx.drawImage(this.courtImg, (width - dw) * 0.5, (height - dh) * 0.5, dw, dh);
      ctx.restore();
    }

    const vig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(bw, bh) * 0.28,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    if (isPaper) {
      vig.addColorStop(0, 'rgba(246, 239, 224, 0.15)');
      vig.addColorStop(1, 'rgba(220, 206, 178, 0.88)');
    } else {
      vig.addColorStop(0, 'rgba(10, 14, 22, 0.18)');
      vig.addColorStop(1, 'rgba(5, 7, 11, 0.9)');
    }
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    // Apply micro shake to board scene
    if (this.shakeMag > 0.1) {
      const sx = (Math.random() - 0.5) * 2 * this.shakeMag;
      const sy = (Math.random() - 0.5) * 2 * this.shakeMag;
      ctx.translate(sx, sy);
    }

    // 2. Courtyard stone slab frame
    ctx.save();
    ctx.fillStyle = isPaper ? 'rgba(247, 240, 226, 0.88)' : 'rgba(12, 16, 24, 0.82)';
    ctx.strokeStyle = run.iaiArmed
      ? '#fbbf24'
      : isPaper
      ? 'rgba(154, 107, 40, 0.45)'
      : 'rgba(226, 168, 75, 0.36)';
    ctx.lineWidth = run.iaiArmed ? 2.5 : 1.5;
    ctx.shadowColor = run.iaiArmed ? 'rgba(251, 191, 36, 0.35)' : 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = run.iaiArmed ? 34 : 42;
    ctx.beginPath();
    ctx.roundRect(bx - pad, by - pad, bw + pad * 2, bh + pad * 2, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();

    // Subtle brass corner ornaments
    const cLen = Math.min(20, tile * 0.28);
    ctx.strokeStyle = isPaper ? '#b88224' : '#e2a84b';
    ctx.lineWidth = 2.2;
    const corners = [
      [bx - pad + 4, by - pad + 4, 1, 1],
      [bx + bw + pad - 4, by - pad + 4, -1, 1],
      [bx - pad + 4, by + bh + pad - 4, 1, -1],
      [bx + bw + pad - 4, by + bh + pad - 4, -1, -1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + sx * cLen, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * cLen);
      ctx.stroke();
    }
    ctx.restore();

    // Build quick lookup maps for valid moves & preview overlays
    const validSet = new Set(validMoves.map((m) => `${m.x},${m.y}`));
    const blastSet = new Set();
    const killedIds = new Set();
    const killedKegIds = new Set();
    const damagedMap = new Map();
    const friendlyIds = new Set(preview?.friendlyFireIds || []);
    const pushEvents = [];
    const thunderPreview = [];
    if (preview) {
      for (const ev of preview.events) {
        if (ev.type === 'keg_boom') {
          killedKegIds.add(ev.id);
          blastSet.add(`${ev.x},${ev.y}`);
          for (const c of ev.cells) blastSet.add(`${c.x},${c.y}`);
        } else if (ev.type === 'kill') {
          killedIds.add(ev.id);
        } else if (ev.type === 'hit') {
          damagedMap.set(ev.id, (damagedMap.get(ev.id) || 0) + ev.amount);
        } else if (ev.type === 'push' || ev.type === 'bump_wall' || ev.type === 'collide') {
          pushEvents.push(ev);
        } else if (ev.type === 'thunder') {
          thunderPreview.push(ev);
        }
      }
    }

    // 3. Tiles
    for (let gy = 0; gy < GRID_H; gy++) {
      for (let gx = 0; gx < GRID_W; gx++) {
        const tx = bx + gx * tile;
        const ty = by + gy * tile;
        const alt = (gx + gy) % 2 === 0;
        ctx.fillStyle = isPaper
          ? alt ? 'rgba(232, 220, 198, 0.72)' : 'rgba(242, 234, 218, 0.78)'
          : alt ? 'rgba(24, 30, 42, 0.78)' : 'rgba(18, 23, 33, 0.78)';
        ctx.beginPath();
        ctx.roundRect(tx + 2, ty + 2, tile - 4, tile - 4, 8);
        ctx.fill();
        ctx.strokeStyle = isPaper ? 'rgba(110, 86, 48, 0.14)' : 'rgba(244, 241, 234, 0.06)';
        ctx.lineWidth = 1;
        ctx.stroke();

        const key = `${gx},${gy}`;
        if (validSet.has(key) && run.state === 'playing') {
          const pulse = 0.5 + 0.5 * Math.sin(time * 4 + gx * 0.4 + gy * 0.4);
          ctx.fillStyle = run.iaiArmed
            ? `rgba(251, 191, 36, ${0.12 + pulse * 0.08})`
            : isPaper
            ? `rgba(184, 130, 36, ${0.09 + pulse * 0.05})`
            : `rgba(226, 168, 75, ${0.08 + pulse * 0.05})`;
          ctx.beginPath();
          ctx.roundRect(tx + 3, ty + 3, tile - 6, tile - 6, 7);
          ctx.fill();

          const cx = tx + tile * 0.5;
          const cy = ty + tile * 0.5;
          const dr = Math.max(3, tile * (run.iaiArmed ? 0.07 : 0.055));
          ctx.fillStyle = run.iaiArmed
            ? 'rgba(251, 191, 36, 0.8)'
            : isPaper
            ? 'rgba(154, 107, 40, 0.52)'
            : 'rgba(245, 196, 117, 0.58)';
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(Math.PI * 0.25);
          ctx.fillRect(-dr, -dr, dr * 2, dr * 2);
          ctx.restore();
        }
      }
    }

    // 4. Enemy telegraphs (show post-preview surviving attacks when hovering!)
    const activeEnemies = preview ? preview.enemies : run.enemies;
    const attackTileCounts = new Map();
    for (const e of activeEnemies) {
      if (!e.alive || !e.intent) continue;
      if (e.intent.type === 'attack') {
        const from = this.cellCenter(e.x, e.y);
        for (const c of e.intent.cells) {
          const k = `${c.x},${c.y}`;
          attackTileCounts.set(k, (attackTileCounts.get(k) || 0) + 1);
        }
        if ((e.intent.kind === 'arrow' || e.intent.kind === 'lunge') && e.intent.cells.length > 0) {
          const tip = this.cellCenter(e.intent.cells[e.intent.cells.length - 1].x, e.intent.cells[e.intent.cells.length - 1].y);
          this._drawArrow(
            ctx,
            from.x,
            from.y,
            tip.x,
            tip.y,
            isPaper ? 'rgba(200, 43, 48, 0.72)' : 'rgba(244, 63, 94, 0.75)',
            2.6,
            10,
            e.intent.kind === 'arrow'
          );
        }
      } else if (e.intent.type === 'move' && e.intent.to && !preview) {
        const from = this.cellCenter(e.x, e.y);
        const to = this.cellCenter(e.intent.to.x, e.intent.to.y);
        this._drawArrow(
          ctx,
          from.x,
          from.y,
          from.x + (to.x - from.x) * 0.62,
          from.y + (to.y - from.y) * 0.62,
          isPaper ? 'rgba(80, 72, 60, 0.34)' : 'rgba(244, 241, 234, 0.24)',
          2,
          7,
          false
        );
      }
    }

    // Paint crimson hazard tiles
    for (const [key] of attackTileCounts.entries()) {
      const [gx, gy] = key.split(',').map(Number);
      const tx = bx + gx * tile;
      const ty = by + gy * tile;
      const pulse = 0.5 + 0.5 * Math.sin(time * 6.5);
      ctx.save();
      ctx.fillStyle = isPaper
        ? `rgba(200, 43, 48, ${0.14 + pulse * 0.08})`
        : `rgba(229, 72, 77, ${0.16 + pulse * 0.09})`;
      ctx.beginPath();
      ctx.roundRect(tx + 3, ty + 3, tile - 6, tile - 6, 7);
      ctx.fill();
      ctx.strokeStyle = isPaper
        ? `rgba(200, 43, 48, ${0.52 + pulse * 0.25})`
        : `rgba(244, 63, 94, ${0.56 + pulse * 0.26})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Crisp diagonal hatch clipped to tile
      ctx.clip();
      ctx.strokeStyle = isPaper ? 'rgba(200, 43, 48, 0.14)' : 'rgba(244, 63, 94, 0.14)';
      ctx.lineWidth = 2;
      const step = Math.max(10, Math.round(tile * 0.18));
      for (let o = -tile; o < tile * 2; o += step) {
        ctx.beginPath();
        ctx.moveTo(tx + o, ty);
        ctx.lineTo(tx + o - tile, ty + tile);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Preview overlays (blast radius, iai cleave ring, blade beam)
    if (blastSet.size > 0) {
      for (const key of blastSet) {
        const [gx, gy] = key.split(',').map(Number);
        const tx = bx + gx * tile;
        const ty = by + gy * tile;
        ctx.fillStyle = isPaper ? 'rgba(217, 95, 18, 0.24)' : 'rgba(249, 115, 22, 0.28)';
        ctx.strokeStyle = isPaper ? 'rgba(180, 68, 12, 0.85)' : 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.roundRect(tx + 3, ty + 3, tile - 6, tile - 6, 7);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    if (preview && hoverCell) {
      const from = this.cellCenter(run.player.x, run.player.y);
      const to = this.cellCenter(hoverCell.x, hoverCell.y);
      ctx.save();
      ctx.strokeStyle = preview.danger
        ? 'rgba(220, 38, 38, 0.92)'
        : preview.useIai
        ? isPaper ? '#b45309' : '#fbbf24'
        : isPaper ? '#b45309' : '#f5c475';
      ctx.lineWidth = preview.useIai ? 5.5 : 4;
      ctx.lineCap = 'round';
      ctx.setLineDash([10, 7]);
      ctx.lineDashOffset = -time * 42;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.setLineDash([]);

      if (preview.useIai) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.88)';
        ctx.fillStyle = 'rgba(251, 191, 36, 0.14)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(to.x, to.y, tile * 1.48, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Highlight landing tile border
      const ltx = bx + hoverCell.x * tile;
      const lty = by + hoverCell.y * tile;
      ctx.fillStyle = preview.danger ? 'rgba(244, 63, 94, 0.22)' : 'rgba(245, 196, 117, 0.22)';
      ctx.strokeStyle = preview.danger ? '#f43f5e' : '#fde047';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(ltx + 2, lty + 2, tile - 4, tile - 4, 8);
      ctx.fill();
      ctx.stroke();

      // Ghost ronin at destination
      const rScale = tile / 60;
      ctx.save();
      ctx.translate(to.x, to.y);
      ctx.scale(rScale, rScale);
      drawRoninArt(ctx, {
        x: 0,
        y: 0,
        facingAngle: Math.atan2(to.y - from.y, to.x - from.x),
        aiming: true,
        iaiReady: preview.useIai,
        themeId: this.themeId,
        alpha: 0.45,
      });
      ctx.restore();
      ctx.restore();
    }

    // 6. Guided Wave 1 / Wave 2 pulsing callout tile
    if (run.guidedTile && run.state === 'playing' && !preview) {
      const { x: gx, y: gy, label } = run.guidedTile;
      const c = this.cellCenter(gx, gy);
      const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
      ctx.save();
      ctx.strokeStyle = `rgba(253, 224, 71, ${0.7 + pulse * 0.3})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c.x, c.y, tile * (0.34 + pulse * 0.08), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(251, 191, 36, ${0.18 + pulse * 0.14})`;
      ctx.fill();
      ctx.restore();
      if (label) {
        this._drawBadge(ctx, c.x, c.y - tile * 0.42, label, '#f5c475', '#fef3c7', '#111217');
      }
    }

    // 7. Powder kegs
    for (const k of run.kegs) {
      if (!k.alive) continue;
      const c = this.cellCenter(k.x, k.y);
      this._drawKeg(ctx, c.x, c.y, tile, isPaper, time, killedKegIds.has(k.id));
    }

    // 8. Enemies
    const unitScale = clamp(tile / 62, 0.72, 1.55);
    for (const e of run.enemies) {
      if (!e.alive) continue;
      let c = this.cellCenter(e.x, e.y);
      const slide = this.slides.get(e.id);
      if (slide) {
        const p = easeOutCubic(slide.t / slide.dur);
        c = { x: slide.fromX + (c.x - slide.fromX) * p, y: slide.fromY + (c.y - slide.fromY) * p };
      }

      const willDie = killedIds.has(e.id);
      const dmg = damagedMap.get(e.id) || 0;
      const isFriendly = friendlyIds.has(e.id);
      const isBoss = e.kind === 'oni';
      const bob = Math.sin(time * 3.4 + e.id * 1.7) * 1.8;

      ctx.save();
      ctx.translate(c.x, c.y + bob);
      const sc = isBoss ? unitScale * 0.92 : unitScale;
      ctx.scale(sc, sc);
      drawEnemySilhouette(
        ctx,
        {
          id: e.id,
          kind: e.kind === 'lancer' ? 'ronin' : e.kind,
          x: 0,
          y: 0,
          radius: isBoss ? 30 : e.kind === 'warden' ? 18 : 16,
          aimAngle: e.facing || Math.PI,
          shieldAngle: e.facing || Math.PI,
          shieldHalfArc: 1.12,
          openTimer: e.hp <= 1 ? 1 : 0,
          lungeTimer: e.intent?.type === 'attack' ? 0.4 : 0,
          flashTimer: 0,
          petals: [],
        },
        this.themeId,
        time,
        { localSpace: true }
      );

      // Extra long gleaming spear for Lancer so it's unmistakable from Ronin
      if (e.kind === 'lancer') {
        ctx.save();
        ctx.rotate(e.facing || Math.PI);
        ctx.strokeStyle = '#e2a84b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-16, 0);
        ctx.lineTo(28, 0);
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.moveTo(35, 0);
        ctx.lineTo(23, -5);
        ctx.lineTo(25, 0);
        ctx.lineTo(23, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // HP pips / Boss HP bar
      if (isBoss) {
        const bwBar = tile * 0.82;
        const bhBar = 7;
        const barX = c.x - bwBar * 0.5;
        const barY = c.y + tile * 0.36;
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.fillRect(barX - 1, barY - 1, bwBar + 2, bhBar + 2);
        const rem = Math.max(0, e.hp - dmg);
        ctx.fillStyle = '#e5484d';
        ctx.fillRect(barX, barY, bwBar * (e.hp / e.maxHp), bhBar);
        if (dmg > 0) {
          ctx.fillStyle = '#fde047';
          ctx.fillRect(barX + bwBar * (rem / e.maxHp), barY, bwBar * (Math.min(e.hp, dmg) / e.maxHp), bhBar);
        }
        ctx.fillStyle = '#f8fafc';
        ctx.font = '800 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${e.hp}`, c.x, barY - 3);
      } else if (e.maxHp > 1) {
        const gap = 10;
        const startX = c.x - ((e.maxHp - 1) * gap) * 0.5;
        const pyPip = c.y + tile * 0.35;
        for (let i = 0; i < e.maxHp; i++) {
          const filled = i < e.hp;
          const losing = filled && i >= e.hp - dmg;
          ctx.fillStyle = losing ? '#fde047' : filled ? '#e2a84b' : 'rgba(148,163,184,0.35)';
          ctx.strokeStyle = '#0c0d11';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(startX + i * gap, pyPip, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Kill / damage preview marker
      if (willDie) {
        const xr = tile * 0.24;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = isPaper ? 'rgba(20, 21, 26, 0.88)' : 'rgba(8, 10, 14, 0.85)';
        ctx.lineWidth = 6.2;
        ctx.beginPath();
        ctx.moveTo(c.x - xr, c.y - xr);
        ctx.lineTo(c.x + xr, c.y + xr);
        ctx.moveTo(c.x + xr, c.y - xr);
        ctx.lineTo(c.x - xr, c.y + xr);
        ctx.stroke();

        ctx.strokeStyle = isPaper ? '#fbbf24' : '#fde047';
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.restore();
      } else if (dmg > 0) {
        this._drawBadge(ctx, c.x, c.y - tile * 0.34, `-${dmg}`, 'rgba(17,18,23,0.9)', '#fbbf24', '#fde047');
      } else if (isFriendly) {
        this._drawBadge(ctx, c.x, c.y - tile * 0.34, '借刀!', 'rgba(153,27,27,0.94)', '#fbbf24', '#fef08a');
      }
    }

    // 9. Preview knockback & thunder arrows
    for (const pe of pushEvents) {
      if (pe.type === 'push' && (pe.fromX !== pe.toX || pe.fromY !== pe.toY)) {
        const a = this.cellCenter(pe.fromX, pe.fromY);
        const b = this.cellCenter(pe.toX, pe.toY);
        this._drawArrow(ctx, a.x, a.y, b.x, b.y, isPaper ? '#b45309' : '#fbbf24', 3.6, 11, false);
      } else if (pe.type === 'push' && (pe.dx || pe.dy)) {
        // Enemy slammed straight into a keg or obstacle next tile
        const a = this.cellCenter(pe.fromX, pe.fromY);
        this._drawArrow(ctx, a.x, a.y, a.x + pe.dx * tile * 0.62, a.y + pe.dy * tile * 0.62, '#ea580c', 3.8, 12, false);
      } else if (pe.type === 'bump_wall') {
        const a = this.cellCenter(pe.x, pe.y);
        this._drawArrow(ctx, a.x, a.y, a.x + pe.dx * tile * 0.44, a.y + pe.dy * tile * 0.44, '#fb923c', 3.6, 11, false);
        this._drawBadge(ctx, a.x, a.y + tile * 0.56, '撞墙 -1', 'rgba(17,18,23,0.92)', '#fb923c', '#fed7aa');
      } else if (pe.type === 'collide') {
        const a = this.cellCenter(pe.x, pe.y);
        const b = this.cellCenter(pe.nx, pe.ny);
        this._drawArrow(ctx, a.x, a.y, b.x, b.y, '#fb923c', 3.6, 11, false);
        this._drawBadge(ctx, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5 - tile * 0.38, '碰撞', 'rgba(17,18,23,0.92)', '#fb923c', '#fed7aa');
      }
    }
    for (const tb of thunderPreview) {
      const a = this.cellCenter(tb.fromX, tb.fromY);
      const b = this.cellCenter(tb.toX, tb.toY);
      this._drawBolt(ctx, a.x, a.y, b.x, b.y, 'rgba(125, 211, 252, 0.88)', true, 2.2);
    }

    // 10. Ronin afterimages
    const pScale = clamp(tile / 56, 0.78, 1.65);
    for (const ai of this.afterimages) {
      const alpha = clamp(ai.life / ai.maxLife, 0, 1) * 0.42;
      ctx.save();
      ctx.translate(ai.x, ai.y);
      ctx.scale(pScale, pScale);
      drawRoninArt(ctx, { x: 0, y: 0, facingAngle: ai.facing, themeId: this.themeId, alpha });
      ctx.restore();
    }

    // 11. Player Ronin
    if (run.player.hp > 0) {
      let pc = this.cellCenter(run.player.x, run.player.y);
      const pSlide = this.slides.get('player');
      if (pSlide) {
        const p = easeOutCubic(pSlide.t / pSlide.dur);
        pc = { x: pSlide.fromX + (pc.x - pSlide.fromX) * p, y: pSlide.fromY + (pc.y - pSlide.fromY) * p };
      }

      // Soft gentle scarf trail in local screen coordinates
      if (!this._scarfInit) {
        for (const n of this._scarf) { n.x = 0; n.y = 0; }
        this._scarfInit = true;
      }
      const face = hoverCell
        ? Math.atan2(this.cellCenter(hoverCell.x, hoverCell.y).y - pc.y, this.cellCenter(hoverCell.x, hoverCell.y).x - pc.x)
        : run.player.facing || 0;
      for (let i = 0; i < this._scarf.length; i++) {
        const sway = Math.sin(time * 5 - i * 0.65) * (1.2 + i * 0.6);
        const back = i * 4.2;
        this._scarf[i].x = -Math.cos(face) * back + Math.sin(face) * sway;
        this._scarf[i].y = -Math.sin(face) * back - Math.cos(face) * sway;
      }

      // Iai full-moon halo
      if (run.isIaiReady()) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 6);
        ctx.save();
        ctx.strokeStyle = run.iaiArmed ? '#fde047' : `rgba(245, 196, 117, ${0.5 + pulse * 0.35})`;
        ctx.lineWidth = run.iaiArmed ? 3.2 : 2;
        ctx.beginPath();
        ctx.arc(pc.x, pc.y, tile * (run.iaiArmed ? 0.44 : 0.39) + pulse * 2.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Shield ring (金身)
      if (run.player.shield > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(pc.x, pc.y, tile * 0.41, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(pc.x, pc.y);
      ctx.scale(pScale, pScale);
      drawRoninArt(ctx, {
        x: 0,
        y: 0,
        facingAngle: face,
        scarfNodes: this._scarf,
        aiming: Boolean(hoverCell),
        iaiReady: run.isIaiReady(),
        perfectIai: run.iaiArmed,
        themeId: this.themeId,
        alpha: 1,
      });
      ctx.restore();
    }

    // 12. Active FX (corpses, slashes, rings, bolts, sparks, callouts)
    for (const c of this.corpses) {
      drawBisectedHalf(ctx, c, this.themeId);
    }
    for (const s of this.slashes) {
      drawCalligraphicSlash(ctx, s, this.themeId);
    }
    for (const r of this.rings) {
      const p = 1 - clamp(r.life / r.maxLife, 0, 1);
      const rad = r.r0 + (r.r1 - r.r0) * easeOutCubic(p);
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1.2, r.width * (1 - p * 0.7));
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(1, rad), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    for (const b of this.bolts) {
      const a = clamp(b.life / b.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      this._drawBolt(ctx, b.x1, b.y1, b.x2, b.y2, b.color, b.jagged, b.jagged ? 3.2 : 4.2);
      ctx.restore();
    }
    for (const sp of this.sparks) {
      const a = clamp(sp.life / sp.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 13. Preview verdict pill on hovered landing tile
    if (preview && hoverCell) {
      const to = this.cellCenter(hoverCell.x, hoverCell.y);
      let label = '';
      let bg = 'rgba(14, 17, 24, 0.94)';
      let border = '#e2a84b';
      let fg = '#fef3c7';
      if (preview.waveCleared) {
        label = `✦ 斩 ${preview.kills} · 清场！`;
        bg = '#f5c475';
        border = '#fffbeb';
        fg = '#111217';
      } else if (preview.bonusTurn) {
        label = `★ 斩 ${preview.kills} · 再动！`;
        bg = '#f5c475';
        border = '#fffbeb';
        fg = '#111217';
      } else if (preview.danger) {
        label = preview.kills > 0 ? `⚠ 危险 · 斩 ${preview.kills}` : '⚠ 危险';
        bg = 'rgba(153, 27, 27, 0.96)';
        border = '#fca5a5';
        fg = '#fff1f2';
      } else if (preview.kills > 0) {
        label = preview.kegChains > 0 ? `斩 ${preview.kills} · 爆破` : `斩 ${preview.kills}`;
        bg = 'rgba(20, 24, 34, 0.96)';
        border = '#fbbf24';
        fg = '#fde68a';
      } else if (preview.kegChains > 0 || preview.wallSlams > 0 || preview.collisions > 0 || pushEvents.length > 0) {
        label = '震退';
        border = '#fb923c';
        fg = '#fed7aa';
      } else if (friendlyIds.size > 0) {
        label = '借刀！';
        border = '#fbbf24';
      }
      if (label) {
        this._drawBadge(ctx, to.x, to.y - tile * 0.46, label, bg, border, fg);
      }
    }

    // 14. Floating callouts
    for (const c of this.callouts) {
      const a = clamp(c.life / (c.maxLife * 0.45), 0, 1);
      const pop = 1 + Math.max(0, 1 - (c.maxLife - c.life) / 0.12) * 0.28;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `900 ${Math.round(18 * c.scale * pop)}px "Plus Jakarta Sans", "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = isPaper ? 'rgba(246, 240, 226, 0.95)' : 'rgba(8, 10, 14, 0.92)';
      ctx.strokeText(c.text, c.x, c.y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, c.y);
      ctx.restore();
    }

    // 15. Ambient petals (outside shake transform)
    ctx.restore();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of this.petals) {
      drawPetal(
        ctx,
        {
          x: p.x * width,
          y: p.y * height,
          rot: p.rot,
          tilt: p.tilt,
          size: p.size,
          tint: p.tint,
          alpha: p.alpha,
        },
        this.themeId
      );
    }

    // 16. Kurosawa flash & hurt vignette
    if (this.kurosawaFlash > 0) {
      const a = clamp(this.kurosawaFlash / 0.14, 0, 1);
      ctx.fillStyle = isPaper
        ? `rgba(18, 18, 22, ${a * 0.36})`
        : `rgba(255, 250, 232, ${a * 0.42})`;
      ctx.fillRect(0, 0, width, height);
    }
    if (this.hurtFlash > 0) {
      const a = clamp(this.hurtFlash / 0.28, 0, 1);
      const hv = ctx.createRadialGradient(width * 0.5, height * 0.5, width * 0.2, width * 0.5, height * 0.5, width * 0.65);
      hv.addColorStop(0, 'rgba(229, 72, 77, 0)');
      hv.addColorStop(1, `rgba(229, 72, 77, ${a * 0.46})`);
      ctx.fillStyle = hv;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.restore();
  }

  _drawBolt(ctx, x1, y1, x2, y2, color, jagged, width) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (jagged) {
      const segs = 5;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        const off = ((i % 2 === 0 ? 1 : -1) * 10);
        ctx.lineTo(x1 + dx * t + nx * off, y1 + dy * t + ny * off);
      }
    }
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }
}
