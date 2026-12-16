import {
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  WORLD_W as WORLD_SIZE,
} from '../games/star-core-arena/js/core/config.js';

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

function drawCapsuleWall(ctx, obs) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(4, 9, 18, 0.72)';
  ctx.lineWidth = obs.r * 2.15;
  ctx.beginPath();
  ctx.moveTo(obs.x1 + 10, obs.y1 + 12);
  ctx.lineTo(obs.x2 + 10, obs.y2 + 12);
  ctx.stroke();

  ctx.strokeStyle = '#142236';
  ctx.lineWidth = obs.r * 2;
  ctx.beginPath();
  ctx.moveTo(obs.x1, obs.y1);
  ctx.lineTo(obs.x2, obs.y2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
  ctx.lineWidth = obs.r * 1.15;
  ctx.beginPath();
  ctx.moveTo(obs.x1, obs.y1);
  ctx.lineTo(obs.x2, obs.y2);
  ctx.stroke();
  ctx.restore();
}

function buildStaticTerrainCache(pixelW, pixelH) {
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas');
  off.width = pixelW;
  off.height = pixelH;
  const ctx = off.getContext('2d');
  if (!ctx) return null;

  const scale = pixelW / WORLD_SIZE;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  const bgGrad = ctx.createLinearGradient(0, WORLD_SIZE, WORLD_SIZE, 0);
  bgGrad.addColorStop(0, '#07111e');
  bgGrad.addColorStop(0.5, '#060c16');
  bgGrad.addColorStop(1, '#140c16');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)';
  ctx.lineWidth = 4;
  for (let g = 400; g < WORLD_SIZE; g += 400) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, WORLD_SIZE);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(WORLD_SIZE, g);
    ctx.stroke();
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 175;
  for (const lane of LANE_PATHS) {
    ctx.beginPath();
    lane.points.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();
  }
  ctx.restore();

  const riverGrad = ctx.createLinearGradient(0, 0, WORLD_SIZE, WORLD_SIZE);
  riverGrad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
  riverGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.24)');
  riverGrad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
  ctx.strokeStyle = riverGrad;
  ctx.lineWidth = 220;
  ctx.beginPath();
  ctx.moveTo(-60, -60);
  ctx.lineTo(WORLD_SIZE + 60, WORLD_SIZE + 60);
  ctx.stroke();

  ctx.fillStyle = 'rgba(20, 83, 74, 0.42)';
  for (const bush of ARENA_BUSHES) {
    ctx.beginPath();
    ctx.arc(bush.x, bush.y, bush.r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const obs of ARENA_OBSTACLES) drawCapsuleWall(ctx, obs);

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
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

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
  let terrainCache = null;
  const startTime = performance.now();

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const size = Math.max(240, Math.round(Math.min(rect.width || 420, rect.height || 420)));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasPx = size;
    const pixelW = Math.round(size * dpr);
    const pixelH = Math.round(size * dpr);
    canvas.width = pixelW;
    canvas.height = pixelH;
    terrainCache = buildStaticTerrainCache(pixelW, pixelH);
  }

  function renderFrame(now) {
    const elapsed = reducedMotionQuery.matches ? 1.8 : (now - startTime) * 0.001;
    const scale = (canvasPx * dpr) / WORLD_SIZE;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (terrainCache) {
      ctx.drawImage(terrainCache, 0, 0);
    } else {
      ctx.fillStyle = '#070d17';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.setTransform(scale, 0, 0, scale, 0, 0);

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

    for (const t of ARENA_TURRETS) {
      const col = t.team === 0 ? '#38bdf8' : '#f43f5e';
      ctx.strokeStyle = t.team === 0 ? 'rgba(56, 189, 248, 0.16)' : 'rgba(244, 63, 94, 0.16)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r + 58 + Math.sin(elapsed * 2.2) * 8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = col;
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
      for (let s = 0; s < 3; s++) {
        const a0 = (s * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(0, 0, b.r + 32, a0, a0 + 1.15);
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
      ctx.globalAlpha = currentMode === 'objectives' ? 0.85 : 0.35;
      const rr = currentMode === 'objectives' ? c.r + 48 + Math.sin(elapsed * 3) * 8 : c.r + 14;
      ctx.strokeRect(-rr * 0.55, -rr * 0.55, rr * 1.1, rr * 1.1);
      ctx.restore();
    }

    let blueMidX = 0;
    let blueMidY = 0;
    let redMidX = 0;
    let redMidY = 0;
    for (let i = 0; i < MECHA_UNITS.length; i++) {
      const u = MECHA_UNITS[i];
      const t = elapsed * u.speed + u.phase;
      const ux = u.ax + Math.cos(t) * u.rx;
      const uy = u.ay + Math.sin(t * 1.15) * u.ry;
      const vx = -Math.sin(t) * u.rx * u.speed;
      const vy = Math.cos(t * 1.15) * u.ry * u.speed * 1.15;
      const hd = Math.atan2(vy, vx);

      if (i === 0) {
        blueMidX = ux;
        blueMidY = uy;
      } else if (i === 5) {
        redMidX = ux;
        redMidY = uy;
      }

      ctx.save();
      ctx.translate(ux, uy);
      ctx.rotate(hd);
      ctx.fillStyle = u.team === 0 ? '#38bdf8' : '#f43f5e';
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
    }

    if (Math.sin(elapsed * 2.8) > 0.35) {
      ctx.save();
      ctx.strokeStyle = '#e2a84b';
      ctx.lineWidth = 8;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.moveTo(blueMidX, blueMidY);
      ctx.lineTo(redMidX, redMidY);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function tick(now) {
    renderFrame(now);
    if (!reducedMotionQuery.matches && inView) rafId = window.requestAnimationFrame(tick);
    else rafId = null;
  }

  function ensureRunning() {
    if (reducedMotionQuery.matches) {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      renderFrame(performance.now());
    } else if (inView && rafId === null) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function setMode(nextMode) {
    currentMode = nextMode;
    for (const btn of modeButtons) {
      btn.el.setAttribute('aria-pressed', String(btn.mode === nextMode));
    }
    if (captionEl && MODE_CAPTIONS[nextMode]) captionEl.textContent = MODE_CAPTIONS[nextMode];
    renderFrame(performance.now());
  }

  const modeHandlers = modeButtons.map((btn) => {
    const fn = () => setMode(btn.mode);
    btn.el.addEventListener('click', fn);
    return { el: btn.el, fn };
  });

  const onMotionChange = () => ensureRunning();
  reducedMotionQuery.addEventListener?.('change', onMotionChange);

  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => {
      resizeCanvas();
      renderFrame(performance.now());
    });
    ro.observe(canvas);
  }

  let io = null;
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver(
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

  return {
    destroy() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      for (const h of modeHandlers) {
        h.el.removeEventListener('click', h.fn);
      }
      reducedMotionQuery.removeEventListener?.('change', onMotionChange);
      ro?.disconnect();
      io?.disconnect();
    },
  };
}
