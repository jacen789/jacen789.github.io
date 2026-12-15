import { computeCircularVelocity } from '../orbital-synth/js/physics/integrator.js';
import { evalStringDisplacement } from '../orbital-synth/js/physics/strings.js';
import { OrbitalWorld } from '../orbital-synth/js/physics/world.js';

const WORLD_SIZE = 2800;

const ARENA_FOUNTAINS = [
  { team: 0, x: 200, y: 2600, r: 140, label: '蓝方泉水' },
  { team: 1, x: 2600, y: 200, r: 140, label: '红方泉水' },
];

const ARENA_BASES = [
  { team: 0, x: 520, y: 2280, r: 74, label: '蓝方水晶' },
  { team: 1, x: 2280, y: 520, r: 74, label: '红方水晶' },
];

const ARENA_TURRETS = [
  { team: 0, x: 960, y: 1840, r: 44, label: '守护塔' },
  { team: 1, x: 1840, y: 960, r: 44, label: '守护塔' },
];

const ARENA_OBSTACLES = [
  { x1: 340, y1: 1980, x2: 620, y2: 1980, r: 34 },
  { x1: 2460, y1: 820, x2: 2180, y2: 820, r: 34 },
  { x1: 820, y1: 2180, x2: 820, y2: 2460, r: 34 },
  { x1: 1980, y1: 620, x2: 1980, y2: 340, r: 34 },
  { x1: 940, y1: 1280, x2: 1120, y2: 1100, r: 32 },
  { x1: 1860, y1: 1520, x2: 1680, y2: 1700, r: 32 },
  { x1: 520, y1: 1460, x2: 520, y2: 1140, r: 34 },
  { x1: 2280, y1: 1340, x2: 2280, y2: 1660, r: 34 },
  { x1: 1340, y1: 2280, x2: 1660, y2: 2280, r: 34 },
  { x1: 1460, y1: 520, x2: 1140, y2: 520, r: 34 },
  { x1: 500, y1: 520, x2: 760, y2: 480, r: 32 },
  { x1: 2300, y1: 2280, x2: 2040, y2: 2320, r: 32 },
  { x1: 480, y1: 760, x2: 520, y2: 500, r: 32 },
  { x1: 2320, y1: 2040, x2: 2280, y2: 2300, r: 32 },
];

const ARENA_BUSHES = [
  { x: 1190, y: 1330, r: 85 },
  { x: 1610, y: 1470, r: 85 },
  { x: 260, y: 1400, r: 92 },
  { x: 2540, y: 1400, r: 92 },
  { x: 1400, y: 260, r: 92 },
  { x: 1400, y: 2540, r: 92 },
];

const ARENA_NEUTRAL_CAMPS = [
  { kind: 'blue_buff', isBoss: false, label: '蓝 Buff', x: 720, y: 1320, r: 26, color: '#38bdf8' },
  { kind: 'blue_buff', isBoss: false, label: '蓝 Buff', x: 2080, y: 1480, r: 26, color: '#38bdf8' },
  { kind: 'red_buff', isBoss: false, label: '红 Buff', x: 1480, y: 2080, r: 26, color: '#f43f5e' },
  { kind: 'red_buff', isBoss: false, label: '红 Buff', x: 1320, y: 720, r: 26, color: '#f43f5e' },
  { kind: 'tyrant', isBoss: true, label: '星核暴君', x: 720, y: 720, r: 44, color: '#f59e0b' },
  { kind: 'overlord', isBoss: true, label: '暗影主宰', x: 2080, y: 2080, r: 48, color: '#22d3ee' },
];

const LANE_PATHS = [
  {
    name: '上路',
    points: [
      [280, 2400],
      [270, 1400],
      [350, 350],
      [1400, 270],
      [2400, 280],
    ],
  },
  {
    name: '中路',
    points: [
      [320, 2480],
      [960, 1840],
      [1400, 1400],
      [1840, 960],
      [2480, 320],
    ],
  },
  {
    name: '下路',
    points: [
      [400, 2520],
      [1400, 2530],
      [2450, 2450],
      [2530, 1400],
      [2520, 400],
    ],
  },
];

// 10 mecha squad patrol anchors (5 Blue vs 5 Red)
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
  tactical: '2800×2800 · 5V5 实时推演',
  objectives: '双 BUFF · 暴君 / 主宰领地',
  lanes: '三线推进 · 护塔破晶连线',
};

function drawCapsuleWall(ctx, obs) {
  ctx.save();
  ctx.lineCap = 'round';

  // Outer casing shadow
  ctx.strokeStyle = 'rgba(2, 6, 12, 0.75)';
  ctx.lineWidth = obs.r * 2 + 12;
  ctx.beginPath();
  ctx.moveTo(obs.x1, obs.y1);
  ctx.lineTo(obs.x2, obs.y2);
  ctx.stroke();

  // Titanium body
  ctx.strokeStyle = '#1b2b44';
  ctx.lineWidth = obs.r * 2;
  ctx.beginPath();
  ctx.moveTo(obs.x1, obs.y1);
  ctx.lineTo(obs.x2, obs.y2);
  ctx.stroke();

  // Rim highlight
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
  ctx.lineWidth = obs.r * 1.45;
  ctx.beginPath();
  ctx.moveTo(obs.x1, obs.y1);
  ctx.lineTo(obs.x2, obs.y2);
  ctx.stroke();

  // Inner brass/steel spine
  ctx.strokeStyle = '#2d415f';
  ctx.lineWidth = obs.r * 0.68;
  ctx.beginPath();
  ctx.moveTo(obs.x1, obs.y1);
  ctx.lineTo(obs.x2, obs.y2);
  ctx.stroke();

  ctx.restore();
}

function drawLabelPill(ctx, text, x, y, color, cssScale) {
  ctx.save();
  const safeScale = Math.max(0.08, cssScale);
  const fontSize = Math.round(11.5 / safeScale);
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const padX = Math.round(fontSize * 0.62);
  const textWidth = ctx.measureText(text).width;
  const boxW = textWidth + padX * 2;
  const boxH = Math.round(fontSize * 1.56);
  const margin = 48;
  const cx = Math.min(WORLD_SIZE - boxW / 2 - margin, Math.max(boxW / 2 + margin, x));
  const cy = Math.min(WORLD_SIZE - boxH / 2 - margin, Math.max(boxH / 2 + margin, y));
  const rx = cx - boxW / 2;
  const ry = cy - boxH / 2;
  const radius = Math.round(boxH * 0.28);

  ctx.fillStyle = 'rgba(6, 11, 18, 0.9)';
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(4, Math.round(1.2 / safeScale));

  ctx.beginPath();
  ctx.moveTo(rx + radius, ry);
  ctx.lineTo(rx + boxW - radius, ry);
  ctx.quadraticCurveTo(rx + boxW, ry, rx + boxW, ry + radius);
  ctx.lineTo(rx + boxW, ry + boxH - radius);
  ctx.quadraticCurveTo(rx + boxW, ry + boxH, rx + boxW - radius, ry + boxH);
  ctx.lineTo(rx + radius, ry + boxH);
  ctx.quadraticCurveTo(rx, ry + boxH, rx, ry + boxH - radius);
  ctx.lineTo(rx, ry + radius);
  ctx.quadraticCurveTo(rx, ry, rx + radius, ry);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.fillText(text, cx, cy + fontSize * 0.04);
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
  let startTime = performance.now();

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const size = Math.max(240, Math.round(Math.min(rect.width || 420, rect.height || 420)));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasPx = size;
    const targetW = Math.round(size * dpr);
    const targetH = Math.round(size * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }

  function renderFrame(now) {
    const elapsed = reducedMotionQuery.matches ? 1.8 : (now - startTime) * 0.001;
    const scale = (canvasPx * dpr) / WORLD_SIZE;

    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    // 1. Orbital Titanium Ground
    const bgGrad = ctx.createLinearGradient(0, WORLD_SIZE, WORLD_SIZE, 0);
    bgGrad.addColorStop(0, '#091423');
    bgGrad.addColorStop(0.5, '#070e18');
    bgGrad.addColorStop(1, '#120e1a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);

    // Subtle tactical sector plates (non-grid)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 6;
    ctx.strokeRect(110, 110, WORLD_SIZE - 220, WORLD_SIZE - 220);

    // 2. Lane Stone Pathways
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.075)';
    ctx.lineWidth = 175;
    for (const lane of LANE_PATHS) {
      ctx.beginPath();
      lane.points.forEach(([px, py], idx) => {
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
    ctx.restore();

    // 3. Diagonal Fluorescent Energy River (0,0 -> 2800,2800)
    ctx.save();
    const riverGrad = ctx.createLinearGradient(0, 0, WORLD_SIZE, WORLD_SIZE);
    riverGrad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
    riverGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.22)');
    riverGrad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
    ctx.strokeStyle = riverGrad;
    ctx.lineWidth = 230;
    ctx.beginPath();
    ctx.moveTo(-60, -60);
    ctx.lineTo(WORLD_SIZE + 60, WORLD_SIZE + 60);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.26)';
    ctx.lineWidth = 8;
    ctx.setLineDash([42, 34]);
    ctx.lineDashOffset = -elapsed * 65;
    ctx.beginPath();
    ctx.moveTo(140, 140);
    ctx.lineTo(WORLD_SIZE - 140, WORLD_SIZE - 140);
    ctx.stroke();
    ctx.restore();

    // 4. Bushes
    for (const bush of ARENA_BUSHES) {
      ctx.save();
      ctx.fillStyle = 'rgba(20, 83, 74, 0.36)';
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.26)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(bush.x, bush.y, bush.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 5. Lanes Mode Overlay (Push Lines & Turret->Base Shield Links)
    if (currentMode === 'lanes') {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([38, 28]);
      ctx.lineDashOffset = -elapsed * 120;

      LANE_PATHS.forEach((lane, idx) => {
        ctx.strokeStyle = idx === 1 ? 'rgba(226, 168, 75, 0.85)' : 'rgba(56, 189, 248, 0.56)';
        ctx.lineWidth = idx === 1 ? 16 : 10;
        ctx.beginPath();
        lane.points.forEach(([px, py], pIdx) => {
          if (pIdx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
      });

      // Turret to Base Crystal shield connections
      ctx.setLineDash([18, 14]);
      ctx.lineDashOffset = 0;
      ctx.lineWidth = 9;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.beginPath();
      ctx.moveTo(ARENA_TURRETS[0].x, ARENA_TURRETS[0].y);
      ctx.lineTo(ARENA_BASES[0].x, ARENA_BASES[0].y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(244, 63, 94, 0.72)';
      ctx.beginPath();
      ctx.moveTo(ARENA_TURRETS[1].x, ARENA_TURRETS[1].y);
      ctx.lineTo(ARENA_BASES[1].x, ARENA_BASES[1].y);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Symmetrical Capsule Walls (14 walls)
    for (const obs of ARENA_OBSTACLES) {
      drawCapsuleWall(ctx, obs);
    }

    // 7. Fountains
    for (const f of ARENA_FOUNTAINS) {
      const color = f.team === 0 ? '#38bdf8' : '#f43f5e';
      const fill = f.team === 0 ? 'rgba(56, 189, 248, 0.14)' : 'rgba(244, 63, 94, 0.14)';
      ctx.save();
      ctx.fillStyle = fill;
      ctx.strokeStyle = color;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8. Mid Turrets & Shielded Base Crystals
    for (const turret of ARENA_TURRETS) {
      const color = turret.team === 0 ? '#38bdf8' : '#f43f5e';
      ctx.save();
      ctx.strokeStyle = turret.team === 0 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(244, 63, 94, 0.22)';
      ctx.lineWidth = 5;
      ctx.setLineDash([22, 18]);
      ctx.beginPath();
      ctx.arc(turret.x, turret.y, 235, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#0e1828';
      ctx.strokeStyle = color;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(turret.x, turret.y, turret.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(turret.x, turret.y, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const base of ARENA_BASES) {
      const color = base.team === 0 ? '#38bdf8' : '#f43f5e';
      const pulse = 1 + Math.sin(elapsed * 2.4 + base.team) * 0.04;
      ctx.save();

      // Shield outer ring
      ctx.strokeStyle = base.team === 0 ? 'rgba(56, 189, 248, 0.48)' : 'rgba(244, 63, 94, 0.48)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(base.x, base.y, (base.r + 34) * pulse, 0, Math.PI * 2);
      ctx.stroke();

      // Hexagonal Base Crystal
      ctx.fillStyle = '#0c1626';
      ctx.strokeStyle = color;
      ctx.lineWidth = 12;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const ang = (Math.PI / 3) * i - Math.PI / 6;
        const px = base.x + Math.cos(ang) * base.r;
        const py = base.y + Math.sin(ang) * base.r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(base.x, base.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 9. Neutral Buffs & Bosses
    const highlightObjectives = currentMode === 'objectives';
    for (const camp of ARENA_NEUTRAL_CAMPS) {
      ctx.save();
      const ringRadius = camp.r + (highlightObjectives ? 56 : 24) + Math.sin(elapsed * 2.8) * (highlightObjectives ? 10 : 4);
      ctx.strokeStyle = camp.color;
      ctx.globalAlpha = highlightObjectives ? 0.85 : 0.42;
      ctx.lineWidth = highlightObjectives ? 8 : 5;
      ctx.beginPath();
      ctx.arc(camp.x, camp.y, ringRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#0b1423';
      ctx.strokeStyle = camp.color;
      ctx.lineWidth = camp.isBoss ? 10 : 7;
      ctx.beginPath();
      if (camp.isBoss) {
        for (let i = 0; i < 4; i++) {
          const ang = (Math.PI / 2) * i;
          const px = camp.x + Math.cos(ang) * camp.r;
          const py = camp.y + Math.sin(ang) * camp.r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      } else {
        ctx.arc(camp.x, camp.y, camp.r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = camp.color;
      ctx.beginPath();
      ctx.arc(camp.x, camp.y, camp.isBoss ? 15 : 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 10. 5v5 Mecha Squads & Mid Skirmish Tracers
    const unitAlpha = currentMode === 'objectives' ? 0.35 : 0.96;
    const resolvedUnits = MECHA_UNITS.map((u) => {
      const t = elapsed * u.speed + u.phase;
      return {
        team: u.team,
        x: u.ax + Math.cos(t) * u.rx,
        y: u.ay + Math.sin(t * 1.15) * u.ry,
      };
    });

    if (currentMode === 'tactical') {
      const blueMid = resolvedUnits[0];
      const redMid = resolvedUnits[5];
      const boltProg = (elapsed * 1.35) % 1;
      const bx = blueMid.x + (redMid.x - blueMid.x) * boltProg;
      const by = blueMid.y + (redMid.y - blueMid.y) * boltProg;

      ctx.save();
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.5)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(blueMid.x, blueMid.y);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(bx, by, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const unit of resolvedUnits) {
      const color = unit.team === 0 ? '#38bdf8' : '#f43f5e';
      ctx.save();
      ctx.globalAlpha = unitAlpha;
      ctx.fillStyle = '#070e18';
      ctx.strokeStyle = color;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(unit.x, unit.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(unit.x, unit.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 11. Contextual Labels for Objectives & Lanes Modes
    const cssScale = canvasPx / WORLD_SIZE;
    if (currentMode === 'objectives') {
      drawLabelPill(ctx, '星核暴君', 720, 560, '#f59e0b', cssScale);
      drawLabelPill(ctx, '暗影主宰', 2080, 2240, '#22d3ee', cssScale);
      drawLabelPill(ctx, '蓝 Buff', 720, 1490, '#38bdf8', cssScale);
      drawLabelPill(ctx, '红 Buff', 1480, 2245, '#f43f5e', cssScale);
      drawLabelPill(ctx, '红方基地', 2280, 690, '#f43f5e', cssScale);
    } else if (currentMode === 'lanes') {
      drawLabelPill(ctx, '蓝方泉水', 400, 2610, '#38bdf8', cssScale);
      drawLabelPill(ctx, '中路守护塔', 1100, 1980, '#e2a84b', cssScale);
      drawLabelPill(ctx, '红方泉水', 2400, 355, '#f43f5e', cssScale);
      drawLabelPill(ctx, '上路包抄', 430, 520, '#38bdf8', cssScale);
      drawLabelPill(ctx, '下路推进', 2310, 2400, '#38bdf8', cssScale);
    }

    ctx.restore();
  }

  function tick(now) {
    renderFrame(now);
    if (!reducedMotionQuery.matches && inView) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  function ensureRunning() {
    if (reducedMotionQuery.matches) {
      renderFrame(performance.now());
      return;
    }
    if (inView && rafId === null) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function stopLoop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function setMode(nextMode) {
    currentMode = nextMode;
    for (const btn of modeButtons) {
      btn.el.setAttribute('aria-pressed', String(btn.mode === nextMode));
    }
    if (captionEl && MODE_CAPTIONS[nextMode]) {
      captionEl.textContent = MODE_CAPTIONS[nextMode];
    }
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
  } else {
    window.addEventListener('resize', () => {
      resizeCanvas();
      renderFrame(performance.now());
    });
  }

  if (typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        inView = Boolean(entry?.isIntersecting);
        if (inView) {
          ensureRunning();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.05 }
    );
    io.observe(canvas);
  }

  if (typeof reducedMotionQuery.addEventListener === 'function') {
    reducedMotionQuery.addEventListener('change', () => {
      if (reducedMotionQuery.matches) {
        stopLoop();
        renderFrame(performance.now());
      } else {
        ensureRunning();
      }
    });
  }

  resizeCanvas();
  setMode('tactical');
  ensureRunning();
}

export function initCameraPreview() {
  const mirrorBtn = document.getElementById('camera-mirror-toggle');
  const shutterBtn = document.getElementById('camera-shutter-demo');
  const subjectEl = document.getElementById('camera-subject');
  const badgeEl = document.getElementById('camera-mode-badge');
  const specEl = document.getElementById('camera-vf-spec');
  const flashEl = document.getElementById('camera-flash');
  const toastEl = document.getElementById('camera-toast');

  if (!mirrorBtn || !subjectEl) return;

  let mirrored = false;
  let toastTimer = null;

  function syncMirrorState() {
    subjectEl.classList.toggle('is-mirrored', mirrored);
    mirrorBtn.setAttribute('aria-pressed', String(mirrored));
    mirrorBtn.textContent = mirrored ? '恢复非镜像' : '切换镜像';

    if (badgeEl) {
      badgeEl.classList.toggle('is-mirrored', mirrored);
      badgeEl.textContent = mirrored ? '镜像视角 · 水平翻转' : '真实视角 · 非镜像';
    }
    if (specEl) {
      specEl.textContent = mirrored ? '1280×720 · MIRRORED' : '1280×720 · REAL VIEW';
    }
  }

  mirrorBtn.addEventListener('click', () => {
    mirrored = !mirrored;
    syncMirrorState();
  });

  if (shutterBtn) {
    shutterBtn.addEventListener('click', () => {
      if (flashEl) {
        flashEl.classList.remove('is-flashing');
        void flashEl.offsetWidth;
        flashEl.classList.add('is-flashing');
      }
      if (toastEl) {
        toastEl.textContent = mirrored ? '已模拟拍照 · 镜像输出' : '已模拟拍照 · 非镜像输出';
        toastEl.classList.add('visible');
        if (toastTimer) window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => {
          toastEl.classList.remove('visible');
          toastTimer = null;
        }, 1800);
      }
    });
  }

  syncMirrorState();
}

export function initOrbitalPreview() {
  const canvas = document.getElementById('orbital-preview-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const captionEl = document.getElementById('orbital-stage-caption');
  const launchBtn = document.getElementById('orbital-launch-comet');
  const modeButtons = [
    { el: document.getElementById('orbital-mode-laplace'), mode: 'laplace' },
    { el: document.getElementById('orbital-mode-figure8'), mode: 'figure8' },
    { el: document.getElementById('orbital-mode-binary'), mode: 'binary' },
  ].filter((item) => item.el);

  const world = new OrbitalWorld();
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let currentMode = 'laplace';
  let baseBodyCount = 0;
  let width = 460;
  let height = 320;
  let dpr = 1;
  let viewScale = 0.34;
  let inView = true;
  let rafId = null;
  let lastTime = performance.now();

  const ORBITAL_CAPTIONS = {
    laplace: '拉普拉斯 1:2:4:8 共振 · 点击沙盘投放彗星',
    figure8: '三体八字舞特解 · 4阶辛积分能量守恒',
    binary: '双恒星系统 · 点击沙盘投放彗星',
  };

  const previewStars = [];
  let sSeed = 918273;
  for (let i = 0; i < 42; i++) {
    sSeed = (sSeed * 1664525 + 1013904223) >>> 0;
    const rx = (sSeed >>> 16) / 65536;
    sSeed = (sSeed * 1664525 + 1013904223) >>> 0;
    const ry = (sSeed >>> 16) / 65536;
    previewStars.push({ rx, ry, r: 0.6 + (i % 3) * 0.35, a: 0.16 + (i % 4) * 0.08 });
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(260, Math.round(rect.width || 460));
    height = Math.max(190, Math.round(rect.height || 320));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.round(width * dpr);
    const th = Math.round(height * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    const span = currentMode === 'figure8' ? 540 : 940;
    viewScale = Math.min(width, height) / span;
  }

  function loadMode(mode) {
    currentMode = mode;
    const preset = world.loadPreset(mode);
    baseBodyCount = preset.bodies.length;
    for (const btn of modeButtons) {
      btn.el.setAttribute('aria-pressed', String(btn.mode === mode));
    }
    const span = mode === 'figure8' ? 540 : 940;
    viewScale = Math.min(width, height) / span;
    if (captionEl) captionEl.textContent = ORBITAL_CAPTIONS[mode] || ORBITAL_CAPTIONS.laplace;
    render();
  }

  function spawnCometAt(wx, wy) {
    if (world.bodies.length >= baseBodyCount + 10) {
      const removeIdx = baseBodyCount;
      const [old] = world.bodies.splice(removeIdx, 1);
      if (old) world.trails.delete(old.id);
    }
    const circ = computeCircularVelocity(wx, wy, world.bodies, world.G, world.softening);
    const colors = ['#7dd3fc', '#2dd4bf', '#fde68a', '#38bdf8'];
    world.addBody(
      {
        x: wx,
        y: wy,
        vx: circ.vx,
        vy: circ.vy,
        mass: 7,
        r: 4.8,
        color: colors[world.bodies.length % colors.length],
        fixed: false,
      },
      { recordUndo: false }
    );
    world.shockwaves.push({
      x: wx,
      y: wy,
      r: 6,
      maxR: 46,
      color: '#5eead4',
      life: 0.45,
      maxLife: 0.45,
    });
    if (captionEl) {
      captionEl.textContent = `当前 ${world.bodies.length} 天体 · 漂移 ΔE/E₀=${world.energyDrift.toExponential(1)}`;
    }
  }

  function render() {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const bg = ctx.createRadialGradient(width * 0.5, height * 0.5, 16, width * 0.5, height * 0.5, width * 0.74);
    bg.addColorStop(0, '#0c182c');
    bg.addColorStop(1, '#050a12');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    for (const st of previewStars) {
      ctx.fillStyle = `rgba(226, 232, 240, ${st.a})`;
      ctx.beginPath();
      ctx.arc(st.rx * width, st.ry * height, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.translate(width * 0.5, height * 0.5);
    ctx.scale(viewScale, viewScale);

    const invScale = 1 / Math.max(0.18, viewScale);

    // Chunked additive orbital trails
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const CHUNKS = 8;
    for (const b of world.bodies) {
      const pts = world.trails.get(b.id);
      if (!pts || pts.length < 2) continue;
      const len = pts.length;
      const chunkCount = Math.min(CHUNKS, len - 1);
      for (let c = 0; c < chunkCount; c++) {
        const start = Math.floor((c * (len - 1)) / chunkCount);
        const end = Math.min(len - 1, Math.ceil(((c + 1) * (len - 1)) / chunkCount));
        if (end <= start) continue;
        const progress = (c + 0.65) / chunkCount;
        const alpha = Math.pow(progress, 1.55) * 0.58;
        ctx.strokeStyle = b.mass >= 250
          ? `rgba(226, 168, 75, ${alpha.toFixed(3)})`
          : `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(1.2, b.r * 0.24) * invScale * (0.3 + 0.7 * progress);
        ctx.beginPath();
        ctx.moveTo(pts[start].x, pts[start].y);
        for (let k = start + 1; k <= end; k++) {
          ctx.lineTo(pts[k].x, pts[k].y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();

    // 3-mode standing-wave Cosmic Strings
    for (const str of world.strings) {
      const dx = str.x2 - str.x1;
      const dy = str.y2 - str.y1;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;

      ctx.save();
      if (str.glow > 0.04 || str.vibration > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = str.color;
        ctx.globalAlpha = Math.min(0.65, 0.2 + str.glow * 0.45);
        ctx.lineWidth = (4 + str.glow * 4.5) * invScale;
        ctx.beginPath();
        for (let i = 0; i <= 20; i++) {
          const s = i / 20;
          const disp = evalStringDisplacement(str, s);
          const px = str.x1 + dx * s + nx * disp;
          const py = str.y1 + dy * s + ny * disp;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }

      ctx.strokeStyle = str.glow > 0.3 ? '#fef3c7' : str.color;
      ctx.globalAlpha = 0.58 + str.glow * 0.42;
      ctx.lineWidth = (1.5 + str.glow * 1.2) * invScale;
      ctx.beginPath();
      const segs = str.vibration > 0.005 ? 22 : 2;
      for (let i = 0; i <= segs; i++) {
        const s = i / segs;
        const disp = str.vibration > 0.005 ? evalStringDisplacement(str, s) : 0;
        const px = str.x1 + dx * s + nx * disp;
        const py = str.y1 + dy * s + ny * disp;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Crossing & Shockwave Ripples
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const sw of world.shockwaves) {
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.life / sw.maxLife) * 0.78;
      ctx.lineWidth = 1.8 * invScale;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Bodies
    for (const b of world.bodies) {
      const isStar = b.mass >= 250;
      if (isStar) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const grad = ctx.createRadialGradient(b.x, b.y, b.r * 0.2, b.x, b.y, b.r * 2.8);
        grad.addColorStop(0, '#fffbeb');
        grad.addColorStop(0.35, b.color);
        grad.addColorStop(1, 'rgba(226, 168, 75, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, Math.max(b.r, 3.2 * invScale), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function tick(now) {
    const dt = Math.min(0.035, Math.max(0.004, (now - lastTime) * 0.001));
    lastTime = now;
    if (!reducedMotionQuery.matches) {
      const { stringEvents } = world.step(dt);
      for (const ev of stringEvents) {
        world.spawnCrossingRipple(ev.x, ev.y, ev.string.color);
      }
    }
    render();
    if (!reducedMotionQuery.matches && inView) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  function ensureRunning() {
    if (reducedMotionQuery.matches) {
      render();
      return;
    }
    if (inView && rafId === null) {
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function stopLoop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  for (const btn of modeButtons) {
    btn.el.addEventListener('click', () => loadMode(btn.mode));
  }

  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const wx = (sx - width * 0.5) / viewScale;
    const wy = (sy - height * 0.5) / viewScale;
    spawnCometAt(wx, wy);
    render();
  });

  if (launchBtn) {
    launchBtn.addEventListener('click', () => {
      const ang = Math.random() * Math.PI * 2;
      const dist = currentMode === 'figure8' ? 145 + Math.random() * 55 : 155 + Math.random() * 195;
      spawnCometAt(Math.cos(ang) * dist, Math.sin(ang) * dist);
      render();
    });
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      resizeCanvas();
      render();
    });
    ro.observe(canvas);
  }

  if (typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView) ensureRunning();
        else stopLoop();
      },
      { threshold: 0.05 }
    );
    io.observe(canvas);
  }

  resizeCanvas();
  loadMode('laplace');
  ensureRunning();
}

if (typeof document !== 'undefined') {
  const boot = () => {
    initArenaPreview();
    initCameraPreview();
    initOrbitalPreview();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
