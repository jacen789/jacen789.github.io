import {
  ARENA_BASES, ARENA_BUSHES, ARENA_FOUNTAINS, ARENA_NEUTRAL_CAMPS,
  ARENA_OBSTACLES, ARENA_TURRETS, WORLD_W as WORLD_SIZE,
} from '../../shared/arena-map.js?v=2';
import { resizeCanvasDpr, watchReducedMotion } from '../../shared/app-kit.js';

// The only minion wave runs from gate to gate through the two central towers.
const LANE = [ARENA_BASES[0], ARENA_TURRETS[0], ARENA_TURRETS[1], ARENA_BASES[1]]
  .map(({ x, y }) => [x, y]);

// [team, ax, ay, rx, ry, speed, phase]
const GUARDIANS = [
  [0, 1210, 1480, 120, 95, 0.9, 0.2], [0, 1120, 1620, 90, 85, 0.75, 1.6],
  [0, 560, 1020, 140, 180, 0.6, 2.3], [0, 1580, 2240, 190, 95, 0.65, 3.8],
  [0, 790, 1320, 75, 75, 0.85, 4.9], [1, 1570, 1300, 115, 95, 0.88, 0.9],
  [1, 1680, 1190, 95, 80, 0.72, 2.4], [1, 1180, 480, 180, 110, 0.62, 3.1],
  [1, 2240, 1740, 100, 180, 0.66, 4.5], [1, 2010, 1480, 75, 75, 0.82, 5.5],
];

const CAPTIONS = {
  tactical: '蓝方在左下，红方在右上。五人守一阙，先破对方灵玉获胜。',
  objectives: '左上烛龙提升全队伤害和移速，右下穷奇提升攻城能力。',
  lanes: '小兵沿中路前进。让它们先进塔，破塔后再攻灵玉。',
};

const strokeLine = (ctx, x1, y1, x2, y2, style, width) => {
  ctx.strokeStyle = style;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
};

const tracePath = (ctx, pts) => {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
};

function buildTerrainCache(pixelW, pixelH) {
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas');
  off.width = pixelW;
  off.height = pixelH;
  const ctx = off.getContext('2d');
  if (!ctx) return null;

  ctx.setTransform(pixelW / WORLD_SIZE, 0, 0, pixelW / WORLD_SIZE, 0, 0);
  const bg = ctx.createLinearGradient(0, WORLD_SIZE, WORLD_SIZE, 0);
  bg.addColorStop(0, '#142f31');
  bg.addColorStop(0.5, '#112622');
  bg.addColorStop(1, '#351b23');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);

  for (let g = 400; g < WORLD_SIZE; g += 400) {
    strokeLine(ctx, g, 0, g, WORLD_SIZE, 'rgba(56, 189, 248, 0.05)', 4);
    strokeLine(ctx, 0, g, WORLD_SIZE, g, 'rgba(56, 189, 248, 0.05)', 4);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 175;
  tracePath(ctx, LANE);

  const river = ctx.createLinearGradient(0, 0, WORLD_SIZE, WORLD_SIZE);
  river.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
  river.addColorStop(0.5, 'rgba(90, 190, 168, .27)');
  river.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
  strokeLine(ctx, -60, -60, WORLD_SIZE + 60, WORLD_SIZE + 60, river, 220);

  ctx.fillStyle = 'rgba(20, 83, 74, 0.42)';
  for (const b of ARENA_BUSHES) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const o of ARENA_OBSTACLES) {
    strokeLine(ctx, o.x1 + 10, o.y1 + 12, o.x2 + 10, o.y2 + 12, 'rgba(4, 9, 18, 0.72)', o.r * 2.15);
    strokeLine(ctx, o.x1, o.y1, o.x2, o.y2, '#203634', o.r * 2);
    strokeLine(ctx, o.x1, o.y1, o.x2, o.y2, 'rgba(90, 190, 168, .27)', o.r * 1.15);
  }
  for (const f of ARENA_FOUNTAINS) {
    ctx.strokeStyle = f.team === 0 ? '#38bdf8' : '#f43f5e';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  return off;
}

export function initArenaPreview() {
  const canvas = document.getElementById('arena-preview-canvas');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return null;

  const caption = document.getElementById('arena-stage-caption');
  const buttons = ['tactical', 'objectives', 'lanes']
    .map((mode) => ({ el: document.getElementById('arena-mode-' + mode), mode }))
    .filter((item) => item.el);

  let mode = 'tactical';
  let reduced = false;
  let inView = true;
  let rafId = 0;
  let terrain = null;
  const startedAt = performance.now();

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const size = Math.max(240, Math.round(Math.min(rect.width || 420, rect.height || 420)));
    resizeCanvasDpr(canvas, size, size, 2);
    terrain = buildTerrainCache(canvas.width, canvas.height);
  }

  function render(now) {
    const elapsed = reduced ? 1.8 : (now - startedAt) * 0.001;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (terrain) ctx.drawImage(terrain, 0, 0);
    else { ctx.fillStyle = '#070d17'; ctx.fillRect(0, 0, canvas.width, canvas.height); }

    const s = canvas.width / WORLD_SIZE;
    ctx.setTransform(s, 0, 0, s, 0, 0);

    if (mode === 'lanes') {
      ctx.save();
      ctx.setLineDash([38, 28]);
      ctx.lineDashOffset = -elapsed * 120;
      ctx.strokeStyle = '#ffdc7c';
      ctx.lineWidth = 19;
      tracePath(ctx, LANE);
      ctx.restore();
    }

    for (const t of ARENA_TURRETS) {
      ctx.strokeStyle = t.team === 0 ? 'rgba(56, 189, 248, 0.16)' : 'rgba(244, 63, 94, 0.16)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r + 58 + Math.sin(elapsed * 2.2) * 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = t.team === 0 ? '#38bdf8' : '#f43f5e';
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const b of ARENA_BASES) {
      const col = b.team === 0 ? '#38bdf8' : '#f43f5e';
      ctx.fillStyle = '#0c1626';
      ctx.strokeStyle = col;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate((b.team === 0 ? 1 : -1) * elapsed * 0.7);
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 8;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(0, 0, b.r + 32, (k * Math.PI * 2) / 3, (k * Math.PI * 2) / 3 + 1.15);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const c of ARENA_NEUTRAL_CAMPS) {
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.isBoss ? 22 : 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(elapsed * (c.isBoss ? 0.6 : -0.8));
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 6;
      ctx.globalAlpha = mode === 'objectives' ? 0.85 : 0.35;
      const r = mode === 'objectives' ? c.r + 48 + Math.sin(elapsed * 3) * 8 : c.r + 14;
      ctx.strokeRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1);
      ctx.restore();
    }

    if (mode === 'tactical') {
      const mid = [];
      GUARDIANS.forEach(([team, ax, ay, rx, ry, speed, phase], i) => {
        const t = elapsed * speed + phase;
        const ux = ax + Math.cos(t) * rx;
        const uy = ay + Math.sin(t * 1.15) * ry;
        if (i === 0 || i === 5) mid.push(ux, uy);
        ctx.save();
        ctx.translate(ux, uy);
        ctx.rotate(Math.atan2(Math.cos(t * 1.15) * ry * speed * 1.15, -Math.sin(t) * rx * speed));
        ctx.fillStyle = team === 0 ? '#38bdf8' : '#f43f5e';
        ctx.strokeStyle = '#f4f1ea';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(28, 0);
        ctx.lineTo(-18, -18);
        ctx.lineTo(-8, 0);
        ctx.lineTo(-18, 18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });

      if (Math.sin(elapsed * 2.8) > 0.35 && mid.length === 4) {
        ctx.globalAlpha = 0.72;
        strokeLine(ctx, mid[0], mid[1], mid[2], mid[3], '#e2a84b', 8);
      }
    }
    const label = (name, x, y, color) => {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.font = 'bold 110px system-ui, sans-serif';
      ctx.lineWidth = 28;
      ctx.strokeStyle = '#0c171c';
      ctx.strokeText(name, x, y);
      ctx.fillStyle = color;
      ctx.fillText(name, x, y);
      ctx.restore();
    };
    for (const base of ARENA_BASES) {
      const blue = base.team === 0;
      label(blue ? '蓝方灵玉' : '红方灵玉', base.x, base.y + (blue ? 205 : -205), blue ? '#85eaff' : '#ff98a4');
    }
    if (mode === 'objectives') {
      for (const camp of ARENA_NEUTRAL_CAMPS) {
        label(camp.name, camp.x, camp.y + 146, camp.accent);
      }
    } else if (mode === 'lanes') {
      for (const tower of ARENA_TURRETS) {
        label('防御塔', tower.x + (tower.team ? -267 : 267), tower.y, '#ffdc8b');
      }
    }
    ctx.restore();
  }

  const stop = () => { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } };
  const tick = (now) => { render(now); rafId = !reduced && inView ? requestAnimationFrame(tick) : 0; };
  const syncLoop = () => {
    if (reduced || !inView) { stop(); if (inView) render(performance.now()); }
    else if (!rafId) rafId = requestAnimationFrame(tick);
  };

  const setMode = (next) => {
    mode = next;
    for (const b of buttons) b.el.setAttribute('aria-pressed', String(b.mode === next));
    if (caption && CAPTIONS[next]) caption.textContent = CAPTIONS[next];
    canvas.setAttribute('aria-label', '昆仑双阙 · ' + CAPTIONS[next]);
    render(performance.now());
  };

  const ac = new AbortController();
  for (const b of buttons) b.el.addEventListener('click', () => setMode(b.mode), { signal: ac.signal });
  const unwatchMotion = watchReducedMotion((v) => { reduced = v; syncLoop(); });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { resize(); render(performance.now()); }) : null;
  ro?.observe(canvas);
  const io = typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver((entries) => { inView = Boolean(entries[0]?.isIntersecting); syncLoop(); }, { threshold: 0.05 })
    : null;
  io?.observe(canvas);

  resize();
  setMode('tactical');
  syncLoop();

  return {
    destroy() {
      stop();
      ac.abort();
      unwatchMotion();
      ro?.disconnect();
      io?.disconnect();
    },
  };
}
