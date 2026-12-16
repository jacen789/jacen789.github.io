import {
  createPetals,
  createScarfNodes,
  disturbPetalsAlongSlash,
  resetScarf,
  stepPetals,
  stepScarf,
  whipScarfAlongSlash,
} from '../games/issen/js/ambient.js';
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
import { syncHeroRecordBadge } from './portal-records.js';

/**
 * Interactive Ukiyo-e Moonlit Courtyard Flagship Hero for 《一闪 · ISSEN》
 * Shares Verlet scarf & Euclidean petal wrap physics with the game engine.
 */
export function initIssenHero() {
  syncHeroRecordBadge();
  const canvas = document.getElementById('hero-slash-canvas');
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cueEl = document.querySelector('.hero-cue');
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 1160;
  let height = 600;
  let dpr = 1;
  let inView = true;
  let rafId = null;
  let lastTs = performance.now();
  let backdrop = null;
  let backdropKey = '';
  let canvasRect = null;
  let activePointerId = null;
  let cleaveCount = 0;

  const ronin = { x: 0, y: 0, angle: -0.35 };
  const scarfNodes = createScarfNodes(8, 0, 0, ronin.angle);
  const aim = { active: false, startX: 0, startY: 0, curX: 0, curY: 0, endX: 0, endY: 0 };
  const slashArcs = [];
  const dashGhosts = [];
  const scars = [];
  const halves = [];
  const sparks = [];

  const petals = createPetals(22, { minX: -20, maxX: width + 20, minY: -20, maxY: height + 20 });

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

  function updateCueText() {
    if (!cueEl) return;
    const isNarrow = width <= 880;
    const prefix = isNarrow ? '按住上方庭院拖拽即可试斩' : '按住右侧庭院拖拽即可试斩';
    cueEl.textContent = cleaveCount > 0 ? `${prefix} · 试斩破阵 ${cleaveCount}` : prefix;
  }

  function resetRestPositions() {
    const isNarrow = width <= 880;
    ronin.x = isNarrow ? width * 0.28 : width * 0.56;
    ronin.y = isNarrow ? height * 0.2 : height * 0.53;
    resetScarf(scarfNodes, ronin.x, ronin.y, ronin.angle);
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    canvasRect = rect;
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
    updateCueText();
  }

  function ensureBackdrop() {
    const isNarrow = width <= 880;
    const cx = isNarrow ? width * 0.5 : width * 0.67;
    const cy = isNarrow ? height * 0.2 : height * 0.5;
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

  function localPoint(e) {
    const rect = canvas.getBoundingClientRect();
    canvasRect = rect;
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerId !== null && activePointerId !== e.pointerId) return;
    activePointerId = e.pointerId;
    canvas.setPointerCapture?.(e.pointerId);
    const pt = localPoint(e);
    aim.active = true;
    aim.startX = pt.x;
    aim.startY = pt.y;
    aim.curX = pt.x;
    aim.curY = pt.y;
    computeEnd();
    if (reducedMotionQuery.matches) render(performance.now());
  };

  const onPointerMove = (e) => {
    if (!aim.active || e.pointerId !== activePointerId) return;
    const rect = canvasRect || canvas.getBoundingClientRect();
    aim.curX = e.clientX - rect.left;
    aim.curY = e.clientY - rect.top;
    computeEnd();
    if (reducedMotionQuery.matches) render(performance.now());
  };

  const executeHeroSlash = (e) => {
    if (e.pointerId !== activePointerId) return;
    activePointerId = null;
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

    whipScarfAlongSlash(scarfNodes, x0, y0, x1, y1, ang);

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

    disturbPetalsAlongSlash(petals, x0, y0, x1, y1, ang, { radius: 105, impulse: 320 });

    let cleaved = 0;
    for (const tg of targets) {
      if (!tg.alive) continue;
      if (segmentCircleHit(x0, y0, x1, y1, tg.x, tg.y, tg.radius + 24)) {
        tg.alive = false;
        tg.respawn = 2.6;
        cleaved++;
        const perp = ang + Math.PI * 0.5;
        for (const side of [-1, 1]) {
          halves.push({
            x: tg.x + Math.cos(perp) * side * 3,
            y: tg.y + Math.sin(perp) * side * 3,
            vx: Math.cos(perp) * side * 120 + Math.cos(ang) * 58,
            vy: Math.sin(perp) * side * 120 + Math.sin(ang) * 58,
            angle: ang,
            cutAngle: ang,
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
    if (cleaved > 0) {
      cleaveCount += cleaved;
      updateCueText();
    }
    if (reducedMotionQuery.matches) render(performance.now());
  };

  const onPointerCancel = (e) => {
    if (e.pointerId === activePointerId) {
      activePointerId = null;
      aim.active = false;
      if (reducedMotionQuery.matches) render(performance.now());
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', executeHeroSlash);
  canvas.addEventListener('pointercancel', onPointerCancel);

  function render(now) {
    const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) * 0.001));
    lastTs = now;
    const tSec = now * 0.001;
    const worldDt = aim.active ? dt * 0.14 : dt;
    const isNarrow = width <= 880;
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
      const anchorX = ronin.x - Math.cos(ronin.angle) * 4;
      const anchorY = ronin.y - Math.sin(ronin.angle) * 4;
      stepScarf(scarfNodes, anchorX, anchorY, ronin.angle, dt, tSec);
      stepPetals(
        petals,
        { minX: -20, maxX: width + 20, minY: -20, maxY: height + 20 },
        aim.active ? dt * 0.25 : dt,
        tSec
      );
    }

    for (let i = 0; i < petals.length; i++) {
      drawPetal(ctx, petals[i], 'ink');
    }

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

    for (let i = slashArcs.length - 1; i >= 0; i--) {
      const arc = slashArcs[i];
      arc.life -= dt;
      if (arc.life <= 0) {
        slashArcs.splice(i, 1);
        continue;
      }
      drawCalligraphicSlash(ctx, arc, 'ink');
    }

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
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      render(performance.now());
      return;
    }
    if (inView && rafId === null) {
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  }

  const onMotionChange = () => ensureRunning();
  reducedMotionQuery.addEventListener?.('change', onMotionChange);

  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => {
      resize();
      render(performance.now());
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

  resize();
  ensureRunning();

  return {
    destroy() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', executeHeroSlash);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      reducedMotionQuery.removeEventListener?.('change', onMotionChange);
      ro?.disconnect();
      io?.disconnect();
    },
  };
}
