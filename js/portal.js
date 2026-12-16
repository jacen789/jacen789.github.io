import {
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  WORLD_W as WORLD_SIZE,
} from '../games/star-core-arena/js/core/config.js';
import {
  createCourtyardBackdrop,
  drawBisectedHalf,
  drawCalligraphicSlash,
  drawEnemySilhouette,
  drawGlintStar,
  drawKanjiWatermark,
  drawPetal,
  drawRoninArt,
} from '../games/issen/js/art.js';
import { clamp, segmentCircleHit } from '../games/issen/js/engine.js';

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

function syncHeroRecordBadge() {
  const badge = document.getElementById('hero-record-badge');
  if (!badge) return;
  try {
    const raw = localStorage.getItem('issen_records_v1');
    if (!raw) return;
    const rec = JSON.parse(raw);
    if (rec && rec.bestScore > 0) {
      badge.textContent = `个人最佳 ${Number(rec.bestScore).toLocaleString()} · 第 ${rec.bestWave || 1} 阵 · 最高 ${rec.bestCombo || 0} 连斩`;
    }
  } catch {
    // ignore private mode errors
  }
}

/**
 * Interactive Ukiyo-e Moonlit Courtyard Flagship Hero for 《一闪 · ISSEN》
 * Visitors can drag directly on the hero canvas to enter bullet-time and cleave articulated spirits!
 */
export function initIssenHero() {
  syncHeroRecordBadge();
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
  let backdrop = null;
  let backdropKey = '';

  const ronin = { x: 0, y: 0, angle: -0.35 };
  const scarfNodes = Array.from({ length: 8 }, (_, i) => ({ x: -i * 5, y: i * 1.4 }));
  const aim = { active: false, startX: 0, startY: 0, curX: 0, curY: 0, endX: 0, endY: 0 };
  const slashArcs = [];
  const dashGhosts = [];
  const scars = [];
  const halves = [];
  const sparks = [];

  const petals = Array.from({ length: 22 }, (_, i) => ({
    x: ((i * 97) % 1000) + 40,
    y: ((i * 59) % 520) + 20,
    vx: -20 - (i % 5) * 4,
    vy: 14 + (i % 4) * 3,
    rot: i * 0.7,
    vrot: (i % 2 === 0 ? 1 : -1) * 1.3,
    tilt: i * 0.9,
    vtilt: 1.9,
    size: 4.5 + (i % 4) * 1.1,
    alpha: 0.42 + (i % 3) * 0.16,
    tint: i % 4 === 0 ? 'gold' : 'crimson',
  }));

  const targets = [
    { kind: 'ronin', ox: 0.67, oy: 0.36, phase: 0.4, radius: 15, alive: true, respawn: 0 },
    { kind: 'archer', ox: 0.81, oy: 0.47, phase: 1.9, radius: 14, alive: true, respawn: 0 },
    { kind: 'warden', ox: 0.62, oy: 0.66, phase: 3.2, radius: 18, alive: true, respawn: 0 },
    { kind: 'ember', ox: 0.77, oy: 0.25, phase: 4.7, radius: 15, alive: true, respawn: 0 },
  ].map((t) => ({
    ...t,
    x: 0,
    y: 0,
    aimAngle: Math.PI,
    shieldAngle: Math.PI,
    shieldHalfArc: 1.18,
    flashTimer: 0,
    lungeTimer: 0,
  }));

  function resetRestPositions() {
    const isNarrow = width < 720;
    ronin.x = isNarrow ? width * 0.28 : width * 0.56;
    ronin.y = isNarrow ? height * 0.19 : height * 0.53;
    for (let i = 0; i < scarfNodes.length; i++) {
      scarfNodes[i].x = ronin.x - Math.cos(ronin.angle) * i * 5.2;
      scarfNodes[i].y = ronin.y - Math.sin(ronin.angle) * i * 5.2 + i * 1.4;
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(320, Math.round(rect.width || window.innerWidth));
    height = Math.max(360, Math.round(rect.height || 580));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    backdrop = null;
    backdropKey = '';
    if (ronin.x === 0) resetRestPositions();
    else {
      ronin.x = clamp(ronin.x, 40, width - 40);
      ronin.y = clamp(ronin.y, 40, height - 40);
    }
  }

  function ensureBackdrop() {
    const isNarrow = width < 720;
    const cx = isNarrow ? width * 0.5 : width * 0.67;
    const cy = isNarrow ? height * 0.18 : height * 0.5;
    const halfW = isNarrow ? width * 0.44 : width * 0.3;
    const halfH = isNarrow ? height * 0.145 : height * 0.4;
    const key = `${width}|${height}|${dpr}`;
    if (backdrop && backdropKey === key) return { backdrop, cx, cy };
    backdrop = createCourtyardBackdrop(width, height, dpr, cx, cy, halfW, halfH, 1, 'ink');
    backdropKey = key;
    return { backdrop, cx, cy };
  }

  function computeEnd() {
    const dx = aim.curX - aim.startX;
    const dy = aim.curY - aim.startY;
    const drag = Math.hypot(dx, dy);
    let angle = ronin.angle;
    let len = 230;
    if (drag >= 14) {
      angle = Math.atan2(dy, dx);
      len = clamp(drag * 1.2, 110, 350);
    } else {
      const pdx = aim.curX - ronin.x;
      const pdy = aim.curY - ronin.y;
      const d = Math.hypot(pdx, pdy);
      if (d >= 10) {
        angle = Math.atan2(pdy, pdx);
        len = clamp(d, 110, 350);
      }
    }
    aim.endX = clamp(ronin.x + Math.cos(angle) * len, 24, width - 24);
    aim.endY = clamp(ronin.y + Math.sin(angle) * len, 24, height - 24);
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

    const trailDist = Math.min(48, Math.hypot(x1 - x0, y1 - y0));
    for (let i = 0; i < scarfNodes.length; i++) {
      const back = (i / (scarfNodes.length - 1)) * trailDist;
      scarfNodes[i].x = x1 - Math.cos(ang) * back;
      scarfNodes[i].y = y1 - Math.sin(ang) * back;
    }

    for (let i = 0; i < 5; i++) {
      const t = i / 5;
      dashGhosts.push({
        x: x0 + (x1 - x0) * t,
        y: y0 + (y1 - y0) * t,
        angle: ang,
        life: 0.24 - i * 0.025,
        maxLife: 0.24 - i * 0.025,
      });
    }

    slashArcs.push({ x1: x0, y1: y0, x2: x1, y2: y1, width: 28, life: 0.34, maxLife: 0.34, iai: true });
    scars.push({ x1: x0, y1: y0, x2: x1, y2: y1, life: 6, maxLife: 6 });
    if (scars.length > 14) scars.shift();

    // Disturb falling courtyard petals along blade corridor
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = Math.max(1, dx * dx + dy * dy);
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    for (const p of petals) {
      const t = clamp(((p.x - x0) * dx + (p.y - y0) * dy) / lenSq, 0, 1);
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      const dist = Math.hypot(p.x - px, p.y - py);
      if (dist < 105) {
        const s = (1 - dist / 105) * 320;
        const side = (p.x - px) * nx + (p.y - py) * ny >= 0 ? 1 : -1;
        p.vx += Math.cos(ang) * s * 0.65 + nx * side * s * 0.85;
        p.vy += Math.sin(ang) * s * 0.65 + ny * side * s * 0.85;
        p.vrot = side * 8;
      }
    }

    for (const tg of targets) {
      if (!tg.alive) continue;
      if (segmentCircleHit(x0, y0, x1, y1, tg.x, tg.y, tg.radius + 24)) {
        tg.alive = false;
        tg.respawn = 2.6;
        const perp = ang + Math.PI * 0.5;
        for (const side of [-1, 1]) {
          halves.push({
            x: tg.x + Math.cos(perp) * side * 3,
            y: tg.y + Math.sin(perp) * side * 3,
            vx: Math.cos(perp) * side * 120 + Math.cos(ang) * 58,
            vy: Math.sin(perp) * side * 120 + Math.sin(ang) * 58,
            angle: ang,
            rot: side * 3.1,
            radius: tg.radius,
            side,
            kind: tg.kind,
            aimAngle: tg.aimAngle,
            shieldAngle: tg.shieldAngle,
            shieldHalfArc: tg.shieldHalfArc,
            life: 0.82,
            maxLife: 0.82,
          });
        }
        for (let k = 0; k < 12; k++) {
          const sa = ang + (Math.random() - 0.5) * 1.7;
          const spd = 95 + Math.random() * 210;
          sparks.push({ x: tg.x, y: tg.y, vx: Math.cos(sa) * spd, vy: Math.sin(sa) * spd, life: 0.36, maxLife: 0.36 });
        }
      }
    }
  };

  window.addEventListener('pointerup', executeHeroSlash);
  canvas.addEventListener('pointercancel', () => {
    aim.active = false;
  });

  function stepScarf(dt) {
    const ax = ronin.x - Math.cos(ronin.angle) * 4;
    const ay = ronin.y - Math.sin(ronin.angle) * 4;
    scarfNodes[0].x = ax;
    scarfNodes[0].y = ay;
    const tNow = performance.now() * 0.005;
    for (let i = 1; i < scarfNodes.length; i++) {
      scarfNodes[i].x += (-24 - Math.cos(ronin.angle) * 18) * dt;
      scarfNodes[i].y += (12 + Math.sin(tNow + i * 0.8) * 16) * dt;
    }
    const segLen = 5.6;
    for (let iter = 0; iter < 4; iter++) {
      scarfNodes[0].x = ax;
      scarfNodes[0].y = ay;
      for (let i = 1; i < scarfNodes.length; i++) {
        const prev = scarfNodes[i - 1];
        const cur = scarfNodes[i];
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        const d = Math.hypot(dx, dy) || 0.001;
        if (d > segLen || d < segLen * 0.45) {
          const pull = (d - segLen) / d;
          cur.x -= dx * pull;
          cur.y -= dy * pull;
        }
      }
    }
  }

  function render(now) {
    const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) * 0.001));
    lastTs = now;
    const tSec = now * 0.001;
    const worldDt = aim.active ? dt * 0.14 : dt;
    const isNarrow = width < 720;
    const { backdrop: bd, cx, cy } = ensureBackdrop();

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (bd) {
      ctx.drawImage(bd, 0, 0, width, height);
    } else {
      ctx.fillStyle = '#0c0d11';
      ctx.fillRect(0, 0, width, height);
    }

    ctx.save();
    ctx.translate(cx, cy);
    drawKanjiWatermark(ctx, '闪', 'ink', 0.04);
    ctx.restore();

    if (!reducedMotionQuery.matches) {
      stepScarf(dt);
    }

    // Swirling autumn/crimson courtyard petals
    const damp = Math.exp(-dt * 2.5);
    for (let i = 0; i < petals.length; i++) {
      const pt = petals[i];
      if (!reducedMotionQuery.matches) {
        const pDt = aim.active ? dt * 0.25 : dt;
        const bvx = -22 + Math.sin(tSec * 0.8 + i) * 7;
        const bvy = 16 + Math.cos(tSec * 0.65 + i) * 5;
        pt.vx = pt.vx * damp + bvx * (1 - damp);
        pt.vy = pt.vy * damp + bvy * (1 - damp);
        pt.x = (pt.x + pt.vx * pDt + width + 40) % (width + 40) - 20;
        pt.y = (pt.y + pt.vy * pDt + height + 40) % (height + 40) - 20;
        pt.rot += pt.vrot * pDt;
        pt.tilt += pt.vtilt * pDt;
      }
      drawPetal(ctx, pt, 'ink');
    }

    // Fading ink brush scars on floor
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

    // Patrolling articulated spirit adversaries
    for (const tg of targets) {
      if (!tg.alive) {
        tg.respawn -= dt;
        if (tg.respawn <= 0) tg.alive = true;
        continue;
      }
      const baseX = isNarrow ? (0.48 + (tg.ox - 0.68) * 1.4) * width : tg.ox * width;
      const baseY = isNarrow ? (0.12 + (tg.oy - 0.28) * 0.28) * height : tg.oy * height;
      tg.x = baseX + Math.cos(tSec * 0.85 + tg.phase) * (isNarrow ? 10 : 24);
      tg.y = baseY + Math.sin(tSec * 1.1 + tg.phase) * (isNarrow ? 8 : 20);
      tg.aimAngle = Math.atan2(ronin.y - tg.y, ronin.x - tg.x);
      tg.shieldAngle = tg.aimAngle;

      const locked = aim.active && segmentCircleHit(ronin.x, ronin.y, aim.endX, aim.endY, tg.x, tg.y, tg.radius + 24);
      if (locked) {
        ctx.save();
        ctx.strokeStyle = '#e2a84b';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.radius + 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#e5484d';
        ctx.fillRect(tg.x + tg.radius + 4, tg.y - tg.radius - 14, 14, 14);
        ctx.fillStyle = '#f4f1ea';
        ctx.font = '800 9.5px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('斬', tg.x + tg.radius + 11, tg.y - tg.radius - 6.5);
        ctx.restore();
      }
      drawEnemySilhouette(ctx, tg, 'ink', tSec);
    }

    // Physical ctx.clip() bisected halves
    for (let i = halves.length - 1; i >= 0; i--) {
      const h = halves[i];
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.vx *= Math.exp(-dt * 3.8);
      h.vy *= Math.exp(-dt * 3.8);
      h.angle += h.rot * dt;
      h.life -= dt;
      if (h.life <= 0) {
        halves.splice(i, 1);
        continue;
      }
      drawBisectedHalf(ctx, h, 'ink');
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

    // Aim trajectory + ghost landing Ronin silhouette
    if (aim.active) {
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.85)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([9, 6]);
      ctx.beginPath();
      ctx.moveTo(ronin.x, ronin.y);
      ctx.lineTo(aim.endX, aim.endY);
      ctx.stroke();
      ctx.restore();

      drawRoninArt(ctx, {
        x: aim.endX,
        y: aim.endY,
        facingAngle: ronin.angle,
        aiming: true,
        iaiReady: true,
        themeId: 'ink',
        alpha: 0.34,
      });
    }

    // Dash afterimage ghosts
    for (let i = dashGhosts.length - 1; i >= 0; i--) {
      const g = dashGhosts[i];
      g.life -= dt;
      if (g.life <= 0) {
        dashGhosts.splice(i, 1);
        continue;
      }
      drawRoninArt(ctx, {
        x: g.x,
        y: g.y,
        facingAngle: g.angle,
        themeId: 'ink',
        alpha: (g.life / g.maxLife) * 0.35,
      });
    }

    // Tapered calligraphic slash arcs
    for (let i = slashArcs.length - 1; i >= 0; i--) {
      const arc = slashArcs[i];
      arc.life -= dt;
      if (arc.life <= 0) {
        slashArcs.splice(i, 1);
        continue;
      }
      drawCalligraphicSlash(ctx, arc, 'ink');
    }

    // Articulated Bamboo-Hat Ronin + Verlet scarf + blade glint star
    drawRoninArt(ctx, {
      x: ronin.x,
      y: ronin.y,
      facingAngle: ronin.angle,
      scarfNodes,
      aiming: aim.active,
      iaiReady: aim.active,
      perfectIai: !aim.active && Math.sin(tSec * 2.1) > 0.6,
      themeId: 'ink',
    });
    if (aim.active) {
      drawGlintStar(ctx, ronin.x + Math.cos(ronin.angle) * 20, ronin.y + Math.sin(ronin.angle) * 20, 14, '#e2a84b');
    }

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
    bgGrad.addColorStop(0, '#07111e');
    bgGrad.addColorStop(0.5, '#060c16');
    bgGrad.addColorStop(1, '#140c16');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);

    // Subtle holographic tactical coordinate grid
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

    for (const bush of ARENA_BUSHES) {
      ctx.fillStyle = 'rgba(20, 83, 74, 0.42)';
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

    // Turrets with subtle pulse range rings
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

    // Star-Core Bases with rotating crystalline shield arcs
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

    // Directional armored mecha hero chevrons along tangent heading
    const unitCoords = [];
    for (const u of MECHA_UNITS) {
      const t = elapsed * u.speed + u.phase;
      const ux = u.ax + Math.cos(t) * u.rx;
      const uy = u.ay + Math.sin(t * 1.15) * u.ry;
      const vx = -Math.sin(t) * u.rx * u.speed;
      const vy = Math.cos(t * 1.15) * u.ry * u.speed * 1.15;
      const hd = Math.atan2(vy, vx);
      unitCoords.push({ team: u.team, x: ux, y: uy });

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

    // Periodic crisp mid-canyon skirmish laser pulse
    if (Math.sin(elapsed * 2.8) > 0.35) {
      const blueMid = unitCoords[0];
      const redMid = unitCoords[5];
      if (blueMid && redMid) {
        ctx.save();
        ctx.strokeStyle = '#e2a84b';
        ctx.lineWidth = 8;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(blueMid.x, blueMid.y);
        ctx.lineTo(redMid.x, redMid.y);
        ctx.stroke();
        ctx.restore();
      }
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
