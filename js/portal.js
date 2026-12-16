import {
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  WORLD_W as WORLD_SIZE,
} from '../games/star-core-arena/js/core/config.js';
import { segmentCircleHit } from '../games/issen/js/engine.js';

const LANE_PATHS = [
  {
    points: [
      [280, 2400],
      [270, 1400],
      [350, 350],
      [1400, 270],
      [2400, 280],
    ],
  },
  {
    points: [
      [320, 2480],
      [960, 1840],
      [1400, 1400],
      [1840, 960],
      [2480, 320],
    ],
  },
  {
    points: [
      [400, 2520],
      [1400, 2530],
      [2450, 2450],
      [2530, 1400],
      [2520, 400],
    ],
  },
];

const MECHA_UNITS = [
  { team: 0, ax: 1210, ay: 1480, rx: 120, ry: 95, speed: 0.9, phase: 0.2 },
  { team: 0, ax: 1120, ay: 1620, rx: 90, ry: 85, speed: 0.75, phase: 1.6 },
  { team: 0, ax: 560, ay: 1020, rx: 140, ry: 180, speed: 0.6, phase: 2.3 },
  { team: 0, ax: 1580, ay: 2240, rx: 190, ry: 95, speed: 0.65, phase: 3.8 },
  { team: 0, ax: 790, ay: 1320, rx: 75, ry: 75, speed: 0.85, phase: 4.9 },
  { team: 1, ax: 1570, ay: 1300, rx: 115, ry: 95, speed: 0.88, phase: 0.9 },
  { team: 1, ax: 1680, ay: 1190, rx: 95, ry: 80, speed: 0.72, phase: 2.4 },
  { team: 1, ax: 1180, ay: 480, rx: 180, ry: 110, speed: 0.62, phase: 3.1 },
  { team: 1, ax: 2240, ay: 1740, rx: 100, ry: 180, speed: 0.66, phase: 4.5 },
  { team: 1, ax: 2010, ay: 1480, rx: 75, ry: 75, speed: 0.82, phase: 5.5 },
];

const MODE_CAPTIONS = {
  tactical: '2800×2800 · 5V5',
  objectives: '双 BUFF · 暴君主宰',
  lanes: '三线推进 · 护塔破晶',
};

/**
 * Interactive Flagship Hero Playground for 《一闪 · ISSEN》
 * Visitors can drag directly on the hero canvas to enter bullet-time and cleave targets!
 */
export function initIssenHero() {
  const canvas = document.getElementById('hero-slash-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 1160;
  let height = 600;
  let dpr = 1;
  let inView = true;
  let rafId = null;
  let lastTs = performance.now();

  const ronin = { x: 0, y: 0, angle: -0.45 };
  const aim = { active: false, startX: 0, startY: 0, curX: 0, curY: 0, endX: 0, endY: 0 };
  const slashArcs = [];
  const scars = [];
  const halves = [];
  const sparks = [];
  const embers = [];

  for (let i = 0; i < 24; i++) {
    embers.push({
      rx: Math.random(),
      ry: Math.random(),
      r: 0.8 + (i % 3) * 0.55,
      vx: -6 - Math.random() * 12,
      vy: -8 - Math.random() * 16,
      a: 0.14 + (i % 4) * 0.08,
    });
  }

  const targets = [
    { ox: 0.66, oy: 0.34, phase: 0.4, r: 15, alive: true, respawn: 0 },
    { ox: 0.78, oy: 0.48, phase: 1.9, r: 16, alive: true, respawn: 0 },
    { ox: 0.62, oy: 0.64, phase: 3.1, r: 14, alive: true, respawn: 0 },
    { ox: 0.84, oy: 0.31, phase: 4.5, r: 15, alive: true, respawn: 0 },
    { ox: 0.75, oy: 0.71, phase: 5.4, r: 14, alive: true, respawn: 0 },
  ].map((t) => ({ ...t, x: 0, y: 0 }));

  function resetRestPositions() {
    const isNarrow = width < 720;
    ronin.x = isNarrow ? width * 0.34 : width * 0.58;
    ronin.y = isNarrow ? height * 0.25 : height * 0.52;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(320, Math.round(rect.width || window.innerWidth));
    height = Math.max(360, Math.round(rect.height || 580));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    if (ronin.x === 0) resetRestPositions();
    else {
      ronin.x = Math.max(40, Math.min(width - 40, ronin.x));
      ronin.y = Math.max(40, Math.min(height - 40, ronin.y));
    }
  }

  function computeEnd() {
    const dx = aim.curX - aim.startX;
    const dy = aim.curY - aim.startY;
    const drag = Math.hypot(dx, dy);
    let angle = ronin.angle;
    let len = 220;
    if (drag >= 14) {
      angle = Math.atan2(dy, dx);
      len = Math.max(110, Math.min(340, drag * 1.2));
    } else {
      const pdx = aim.curX - ronin.x;
      const pdy = aim.curY - ronin.y;
      const d = Math.hypot(pdx, pdy);
      if (d >= 10) {
        angle = Math.atan2(pdy, pdx);
        len = Math.max(110, Math.min(340, d));
      }
    }
    aim.endX = Math.max(24, Math.min(width - 24, ronin.x + Math.cos(angle) * len));
    aim.endY = Math.max(24, Math.min(height - 24, ronin.y + Math.sin(angle) * len));
    ronin.angle = Math.atan2(aim.endY - ronin.y, aim.endX - ronin.x);
  }

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    aim.active = true;
    aim.startX = e.clientX - rect.left;
    aim.startY = e.clientY - rect.top;
    aim.curX = aim.startX;
    aim.curY = aim.startY;
    computeEnd();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!aim.active) return;
    const rect = canvas.getBoundingClientRect();
    aim.curX = e.clientX - rect.left;
    aim.curY = e.clientY - rect.top;
    computeEnd();
  });

  const executeHeroSlash = () => {
    if (!aim.active) return;
    aim.active = false;
    computeEnd();
    const x0 = ronin.x;
    const y0 = ronin.y;
    const x1 = aim.endX;
    const y1 = aim.endY;
    const ang = Math.atan2(y1 - y0, x1 - x0);
    ronin.x = x1;
    ronin.y = y1;
    ronin.angle = ang;

    slashArcs.push({ x1: x0, y1: y0, x2: x1, y2: y1, life: 0.34, maxLife: 0.34 });
    scars.push({ x1: x0, y1: y0, x2: x1, y2: y1, life: 5.5, maxLife: 5.5 });
    if (scars.length > 14) scars.shift();

    for (const tg of targets) {
      if (!tg.alive) continue;
      if (segmentCircleHit(x0, y0, x1, y1, tg.x, tg.y, tg.r + 22)) {
        tg.alive = false;
        tg.respawn = 2.6;
        const perp = ang + Math.PI * 0.5;
        for (const side of [-1, 1]) {
          halves.push({
            x: tg.x,
            y: tg.y,
            vx: Math.cos(perp) * side * 110 + Math.cos(ang) * 55,
            vy: Math.sin(perp) * side * 110 + Math.sin(ang) * 55,
            angle: ang,
            rot: side * 3.2,
            r: tg.r,
            side,
            life: 0.8,
            maxLife: 0.8,
          });
        }
        for (let k = 0; k < 10; k++) {
          const sa = ang + (Math.random() - 0.5) * 1.6;
          const spd = 90 + Math.random() * 200;
          sparks.push({ x: tg.x, y: tg.y, vx: Math.cos(sa) * spd, vy: Math.sin(sa) * spd, life: 0.36, maxLife: 0.36 });
        }
      }
    }
  };

  window.addEventListener('pointerup', executeHeroSlash);
  canvas.addEventListener('pointercancel', () => {
    aim.active = false;
  });

  function render(now) {
    const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) * 0.001));
    lastTs = now;
    const tSec = now * 0.001;
    const worldDt = aim.active ? dt * 0.14 : dt;
    const isNarrow = width < 720;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Warm dark sumi paper backdrop with subtle ember focus centered in unobstructed stage region
    const cx = isNarrow ? width * 0.56 : width * 0.7;
    const cy = isNarrow ? height * 0.23 : height * 0.48;
    const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, Math.max(width, height) * 0.78);
    bg.addColorStop(0, '#161820');
    bg.addColorStop(0.65, '#0c0d11');
    bg.addColorStop(1, '#08090c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Subtle concentric arena ring
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, isNarrow ? Math.min(width, height) * 0.25 : Math.min(width, height) * 0.34, 0, Math.PI * 2);
    ctx.stroke();

    // Drifting ash embers
    for (const em of embers) {
      if (!reducedMotionQuery.matches) {
        em.rx = (em.rx + (em.vx * worldDt) / width + 1) % 1;
        em.ry = (em.ry + (em.vy * worldDt) / height + 1) % 1;
      }
      ctx.fillStyle = `rgba(226, 168, 75, ${em.a})`;
      ctx.beginPath();
      ctx.arc(em.rx * width, em.ry * height, em.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fading brush scars
    for (let i = scars.length - 1; i >= 0; i--) {
      const sc = scars[i];
      sc.life -= worldDt;
      if (sc.life <= 0) {
        scars.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = 'rgba(244, 241, 234, 0.14)';
      ctx.globalAlpha = sc.life / sc.maxLife;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sc.x1, sc.y1);
      ctx.lineTo(sc.x2, sc.y2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Update & draw targets (keeps clear of bottom text area on portrait mobile)
    for (const tg of targets) {
      if (!tg.alive) {
        tg.respawn -= dt;
        if (tg.respawn <= 0) tg.alive = true;
        continue;
      }
      const baseX = isNarrow ? (0.28 + (tg.ox - 0.6) * 1.95) * width : tg.ox * width;
      const baseY = isNarrow ? (0.12 + (tg.oy - 0.3) * 0.42) * height : tg.oy * height;
      tg.x = baseX + Math.cos(tSec * 0.9 + tg.phase) * (isNarrow ? 16 : 26);
      tg.y = baseY + Math.sin(tSec * 1.15 + tg.phase) * (isNarrow ? 12 : 22);

      const locked = aim.active && segmentCircleHit(ronin.x, ronin.y, aim.endX, aim.endY, tg.x, tg.y, tg.r + 22);
      if (locked) {
        ctx.strokeStyle = '#e2a84b';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.r + 7, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#e5484d';
      ctx.beginPath();
      ctx.arc(tg.x, tg.y, tg.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bisected halves
    for (let i = halves.length - 1; i >= 0; i--) {
      const h = halves[i];
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.angle += h.rot * dt;
      h.life -= dt;
      if (h.life <= 0) {
        halves.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.angle);
      ctx.globalAlpha = h.life / h.maxLife;
      ctx.fillStyle = '#e5484d';
      ctx.beginPath();
      ctx.arc(0, 0, h.r, h.side < 0 ? 0 : Math.PI, h.side < 0 ? Math.PI : Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.life -= dt;
      if (sp.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      ctx.fillStyle = '#e2a84b';
      ctx.globalAlpha = sp.life / sp.maxLife;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Active aim guide
    if (aim.active) {
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(ronin.x, ronin.y);
      ctx.lineTo(aim.endX, aim.endY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(aim.endX, aim.endY, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Slash arcs
    for (let i = slashArcs.length - 1; i >= 0; i--) {
      const arc = slashArcs[i];
      arc.life -= dt;
      if (arc.life <= 0) {
        slashArcs.splice(i, 1);
        continue;
      }
      const a = arc.life / arc.maxLife;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = a;
      ctx.strokeStyle = '#e2a84b';
      ctx.lineWidth = 22 * a;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();
      ctx.strokeStyle = '#fffbeb';
      ctx.lineWidth = 7 * a;
      ctx.stroke();
      ctx.restore();
    }

    // Poised Geometric Ronin
    ctx.save();
    ctx.translate(ronin.x, ronin.y);
    ctx.rotate(ronin.angle);
    ctx.fillStyle = '#f4f1ea';
    ctx.strokeStyle = '#e2a84b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(19, 0);
    ctx.lineTo(-4, -12);
    ctx.lineTo(-14, 0);
    ctx.lineTo(-4, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  function tick(now) {
    render(now);
    if (!reducedMotionQuery.matches && inView) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  function ensureRunning() {
    if (reducedMotionQuery.matches) {
      render(performance.now());
      return;
    }
    if (inView && rafId === null) {
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      resize();
      render(performance.now());
    });
    ro.observe(canvas);
  }
  if (typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView) ensureRunning();
        else if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      },
      { threshold: 0.05 }
    );
    io.observe(canvas);
  }

  resize();
  ensureRunning();
}

function drawCapsuleWall(ctx, obs) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#1b2b44';
  ctx.lineWidth = obs.r * 2;
  ctx.beginPath();
  ctx.moveTo(obs.x1, obs.y1);
  ctx.lineTo(obs.x2, obs.y2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = obs.r * 1.4;
  ctx.beginPath();
  ctx.moveTo(obs.x1, obs.y1);
  ctx.lineTo(obs.x2, obs.y2);
  ctx.stroke();
  ctx.restore();
}

export function initArenaPreview() {
  const canvas = document.getElementById('arena-preview-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const captionEl = document.getElementById('arena-stage-caption');
  const modeButtons = [
    { el: document.getElementById('arena-mode-tactical'), mode: 'tactical' },
    { el: document.getElementById('arena-mode-objectives'), mode: 'objectives' },
    { el: document.getElementById('arena-mode-lanes'), mode: 'lanes' },
  ].filter((item) => item.el);

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let currentMode = 'tactical';
  let canvasPx = 420;
  let dpr = 1;
  let inView = true;
  let rafId = null;
  const startTime = performance.now();

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const size = Math.max(240, Math.round(Math.min(rect.width || 420, rect.height || 420)));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasPx = size;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
  }

  function renderFrame(now) {
    const elapsed = reducedMotionQuery.matches ? 1.8 : (now - startTime) * 0.001;
    const scale = (canvasPx * dpr) / WORLD_SIZE;

    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    const bgGrad = ctx.createLinearGradient(0, WORLD_SIZE, WORLD_SIZE, 0);
    bgGrad.addColorStop(0, '#091423');
    bgGrad.addColorStop(0.5, '#070e18');
    bgGrad.addColorStop(1, '#150d17');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.075)';
    ctx.lineWidth = 175;
    for (const lane of LANE_PATHS) {
      ctx.beginPath();
      lane.points.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();
    }
    ctx.restore();

    const riverGrad = ctx.createLinearGradient(0, 0, WORLD_SIZE, WORLD_SIZE);
    riverGrad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
    riverGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.2)');
    riverGrad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
    ctx.strokeStyle = riverGrad;
    ctx.lineWidth = 220;
    ctx.beginPath();
    ctx.moveTo(-60, -60);
    ctx.lineTo(WORLD_SIZE + 60, WORLD_SIZE + 60);
    ctx.stroke();

    for (const bush of ARENA_BUSHES) {
      ctx.fillStyle = 'rgba(20, 83, 74, 0.36)';
      ctx.beginPath();
      ctx.arc(bush.x, bush.y, bush.r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (currentMode === 'lanes') {
      ctx.save();
      ctx.setLineDash([38, 28]);
      ctx.lineDashOffset = -elapsed * 120;
      LANE_PATHS.forEach((lane, idx) => {
        ctx.strokeStyle = idx === 1 ? 'rgba(226, 168, 75, 0.85)' : 'rgba(56, 189, 248, 0.56)';
        ctx.lineWidth = idx === 1 ? 16 : 10;
        ctx.beginPath();
        lane.points.forEach(([px, py], pIdx) => (pIdx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.stroke();
      });
      ctx.restore();
    }

    for (const obs of ARENA_OBSTACLES) drawCapsuleWall(ctx, obs);

    for (const f of ARENA_FOUNTAINS) {
      ctx.strokeStyle = f.team === 0 ? '#38bdf8' : '#f43f5e';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const t of ARENA_TURRETS) {
      ctx.fillStyle = t.team === 0 ? '#38bdf8' : '#f43f5e';
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const b of ARENA_BASES) {
      ctx.fillStyle = '#0c1626';
      ctx.strokeStyle = b.team === 0 ? '#38bdf8' : '#f43f5e';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    for (const c of ARENA_NEUTRAL_CAMPS) {
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.isBoss ? 22 : 14, 0, Math.PI * 2);
      ctx.fill();
      if (currentMode === 'objectives') {
        ctx.strokeStyle = c.color;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r + 48 + Math.sin(elapsed * 3) * 8, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    for (const u of MECHA_UNITS) {
      const t = elapsed * u.speed + u.phase;
      const ux = u.ax + Math.cos(t) * u.rx;
      const uy = u.ay + Math.sin(t * 1.15) * u.ry;
      ctx.fillStyle = u.team === 0 ? '#38bdf8' : '#f43f5e';
      ctx.beginPath();
      ctx.arc(ux, uy, 20, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function tick(now) {
    renderFrame(now);
    if (!reducedMotionQuery.matches && inView) rafId = window.requestAnimationFrame(tick);
    else rafId = null;
  }

  function ensureRunning() {
    if (reducedMotionQuery.matches) renderFrame(performance.now());
    else if (inView && rafId === null) rafId = window.requestAnimationFrame(tick);
  }

  function setMode(nextMode) {
    currentMode = nextMode;
    for (const btn of modeButtons) {
      btn.el.setAttribute('aria-pressed', String(btn.mode === nextMode));
    }
    if (captionEl && MODE_CAPTIONS[nextMode]) captionEl.textContent = MODE_CAPTIONS[nextMode];
    renderFrame(performance.now());
  }

  for (const btn of modeButtons) {
    btn.el.addEventListener('click', () => setMode(btn.mode));
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      resizeCanvas();
      renderFrame(performance.now());
    });
    ro.observe(canvas);
  }
  if (typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView) ensureRunning();
        else if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      },
      { threshold: 0.05 }
    );
    io.observe(canvas);
  }

  resizeCanvas();
  setMode('tactical');
  ensureRunning();
}

if (typeof document !== 'undefined') {
  const boot = () => {
    initIssenHero();
    initArenaPreview();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
