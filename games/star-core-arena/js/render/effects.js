import { ARENA_OBSTACLES, HEAD_R, ROLE_BASIC_ATTACK } from '../core/constants.js';
import { lineBlockedByWalls, normalizeAngle, raycastWallHit } from '../core/math.js';
import { findAutoAimAngle, getSkillAimSpec } from '../engine/skills.js';
import { isSnakeIntangible } from '../engine/unit.js';
import { roundRectPath } from './entities.js';

export function drawBlazeZones(ctx, zones, world, myTeam, inView, sprites, elapsed = 0) {
  for (const z of zones) {
    if (!inView(z.x, z.y, (z.r || 95) + 24)) continue;
    const maxFuse = z.maxFuse || z.maxLife || 1.2;
    const rem = Math.max(0, z.fuse ?? z.life ?? 0);
    const prog = Math.max(0, Math.min(1, 1 - rem / maxFuse));
    const urgent = rem <= 0.35;
    const ownerTeam = Number.isInteger(z.ownerTeam) ? z.ownerTeam : world.getOwnerTeam(z.owner);
    const isAllyMine = ownerTeam === myTeam;
    const r = z.r || 96;

    ctx.save();
    // Expanding danger fill wave showing detonation timing
    const fillR = Math.max(12, r * (0.22 + 0.78 * prog));
    ctx.fillStyle = isAllyMine
      ? `rgba(56, 189, 248, ${0.05 + prog * 0.09})`
      : urgent
        ? `rgba(249, 115, 22, ${0.15 + 0.08 * Math.sin(elapsed * 32)})`
        : `rgba(244, 63, 94, ${0.07 + prog * 0.11})`;
    ctx.beginPath();
    ctx.arc(z.x, z.y, fillR, 0, Math.PI * 2);
    ctx.fill();

    // Outer perimeter dashed ring
    ctx.strokeStyle = isAllyMine
      ? (urgent ? 'rgba(125, 211, 252, 0.78)' : 'rgba(56, 189, 248, 0.44)')
      : (urgent ? 'rgba(253, 224, 71, 0.92)' : 'rgba(249, 115, 22, 0.58)');
    ctx.lineWidth = urgent ? 2.4 : 1.6;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -elapsed * (urgent ? 50 : 22);
    ctx.beginPath();
    ctx.arc(z.x, z.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 6 molten fissure rays pulsing from center
    ctx.globalCompositeOperation = 'lighter';
    const rayLen = 12 + prog * 14;
    const baseRot = (z.x + z.y) * 0.01 + elapsed * (urgent ? 3.5 : 1.2);
    ctx.strokeStyle = isAllyMine ? 'rgba(125, 211, 252, 0.52)' : (urgent ? 'rgba(254, 240, 138, 0.8)' : 'rgba(251, 146, 60, 0.58)');
    ctx.lineWidth = urgent ? 2.0 : 1.4;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = baseRot + (Math.PI * 2 * k) / 6;
      ctx.moveTo(z.x + Math.cos(a) * 8, z.y + Math.sin(a) * 8);
      ctx.lineTo(z.x + Math.cos(a) * rayLen, z.y + Math.sin(a) * rayLen);
    }
    ctx.stroke();

    const coreR = 14 + prog * 10;
    const coreKey = `blaze-${urgent ? 'u' : 'n'}-${isAllyMine ? 'a' : 'e'}`;
    const coreSprite = sprites.getGlowSprite(coreKey);
    if (coreSprite) {
      ctx.drawImage(coreSprite, z.x - coreR, z.y - coreR, coreR * 2, coreR * 2);
    } else {
      ctx.fillStyle = isAllyMine ? '#38bdf8' : '#f97316';
      ctx.beginPath();
      ctx.arc(z.x, z.y, coreR * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // Fuse countdown arc
    ctx.strokeStyle = urgent ? '#fef08a' : (isAllyMine ? '#7dd3fc' : '#fb923c');
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(z.x, z.y, 19, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
    ctx.stroke();
    ctx.restore();
  }
}

export function drawSlashArcs(ctx, slashArcs, inView) {
  if (!slashArcs || slashArcs.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let i = 0; i < slashArcs.length; i++) {
    const sa = slashArcs[i];
    if (!sa || (inView && !inView(sa.x, sa.y, (sa.radius || 180) + 30))) continue;
    const maxLife = sa.maxLife || 0.22;
    const t = Math.max(0, Math.min(1, sa.life / maxLife));
    const prog = 1 - t;
    const r = (sa.radius || 175) * (0.76 + 0.26 * Math.min(1, prog * 1.4));
    const half = (sa.spread || 1.92) * 0.5;
    const a0 = sa.angle - half;
    const span = half * 2;
    const sweepStart = a0 + span * Math.max(0, prog * 0.52 - 0.14);
    const sweepEnd = a0 + span * Math.min(1, 0.28 + prog * 1.12);
    if (sweepEnd <= sweepStart + 0.04) continue;
    const col = sa.empowered ? '#fde047' : (sa.color || '#fb923c');

    ctx.save();
    ctx.translate(sa.x, sa.y);
    // Soft swept crescent fill
    ctx.globalAlpha = t * (sa.empowered ? 0.28 : 0.2);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, r, sweepStart, sweepEnd);
    ctx.arc(0, 0, r * 0.62, sweepEnd, sweepStart, true);
    ctx.closePath();
    ctx.fill();

    // Outer luminous blade edge
    ctx.globalAlpha = t * 0.94;
    ctx.strokeStyle = col;
    ctx.lineWidth = (sa.empowered ? 9.5 : 6.2) * (0.55 + 0.45 * t);
    ctx.beginPath();
    ctx.arc(0, 0, r, sweepStart, sweepEnd);
    ctx.stroke();

    // White-hot inner leading edge
    ctx.globalAlpha = t;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = (sa.empowered ? 3.6 : 2.3) * t;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.97, sweepStart + 0.06, Math.max(sweepStart + 0.08, sweepEnd - 0.04));
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

export function drawBarrageArrows(ctx, arrows, inView, elapsed = 0) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const ar of arrows) {
    if (!inView(ar.x, ar.y, 48)) continue;
    const mainCol = ar.color || (ar.ownerIdx === 0 ? '#84cc16' : ar.ownerIdx === 1 ? '#fb7185' : '#a3e635');
    ctx.save();
    ctx.translate(ar.x, ar.y);
    ctx.rotate(ar.angle || 0);
    if (ar.wallPierce) {
      ctx.save();
      ctx.globalAlpha = 0.36;
      ctx.strokeStyle = ar.ownerTeam === 1 ? '#fde047' : '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (ar.style === 'aa_bolt' || ar.style === 'aa_heavy') {
      const heavy = ar.style === 'aa_heavy' || ar.empowered;
      ctx.globalAlpha = heavy ? 0.55 : 0.36;
      ctx.strokeStyle = mainCol;
      ctx.lineWidth = heavy ? 7 : 4.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(heavy ? -22 : -15, 0);
      ctx.lineTo(heavy ? 12 : 8, 0);
      ctx.stroke();

      ctx.globalAlpha = 0.98;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = heavy ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.moveTo(heavy ? -13 : -9, 0);
      ctx.lineTo(heavy ? 13 : 9, 0);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (ar.style === 'aa_orb') {
      const heavy = Boolean(ar.empowered);
      const r = heavy ? 7.5 : 5.2;
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = mainCol;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = mainCol;
      ctx.lineWidth = heavy ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(-r * 2.2, 0);
      ctx.lineTo(-r * 0.4, 0);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (ar.style === 'fireball') {
      const flicker = 0.88 + 0.16 * Math.sin(elapsed * 42 + ar.x * 0.1);
      // Blazing comet tail cone
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-34 * flicker, -11);
      ctx.lineTo(-24 * flicker, 0);
      ctx.lineTo(-34 * flicker, 11);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.65;
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(0, 0, 15 * flicker, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.92;
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(-18 * flicker, -6.5);
      ctx.lineTo(-10, 0);
      ctx.lineTo(-18 * flicker, 6.5);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(3, 0, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    if (ar.style === 'ice') {
      // Translucent crystalline frost shard lance
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.lineTo(-4, -9);
      ctx.lineTo(-26, 0);
      ctx.lineTo(-4, 9);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(0, -6);
      ctx.lineTo(-18, 0);
      ctx.lineTo(0, 6);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(17, 0);
      ctx.moveTo(2, -5);
      ctx.lineTo(2, 5);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (ar.style === 'poison') {
      // Venom trail wake + spinning 4-blade emerald shuriken
      ctx.globalAlpha = 0.42;
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-24, 0);
      ctx.lineTo(4, 0);
      ctx.stroke();

      ctx.rotate(elapsed * 20);
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const a = (Math.PI * 0.5) * k;
        const aMid = a + 0.48;
        ctx.lineTo(Math.cos(a) * 13, Math.sin(a) * 13);
        ctx.lineTo(Math.cos(aMid) * 4.5, Math.sin(aMid) * 4.5);
      }
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ecfdf5';
      ctx.beginPath();
      ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    if (ar.style === 'javelin') {
      // Tactical plasma rail-javelin with helical arc
      const javOuter = ar.color || '#38bdf8';
      const javHelix = '#bae6fd';
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = javOuter;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-36, 0);
      ctx.lineTo(16, 0);
      ctx.stroke();

      ctx.globalAlpha = 0.88;
      ctx.strokeStyle = javHelix;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let sx = -32; sx <= 10; sx += 7) {
        const sy = Math.sin(sx * 0.35 - elapsed * 28) * 5.5;
        if (sx === -32) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-24, 0);
      ctx.lineTo(18, 0);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(8, -6.5);
      ctx.lineTo(12, 0);
      ctx.lineTo(8, 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      continue;
    }

    // Default luminous war-arrow (barrage)
    ctx.globalAlpha = 0.44;
    ctx.strokeStyle = mainCol;
    ctx.lineWidth = 7.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-24, 0);
    ctx.lineTo(12, 0);
    ctx.stroke();

    ctx.globalAlpha = 0.96;
    ctx.strokeStyle = '#ecfccb';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-19, 0);
    ctx.lineTo(14, 0);
    ctx.moveTo(-15, -6);
    ctx.lineTo(-9, 0);
    ctx.lineTo(-15, 6);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(17, 0);
    ctx.lineTo(5, -5.8);
    ctx.lineTo(8.5, 0);
    ctx.lineTo(5, 5.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export function drawSniperBeams(ctx, beams, elapsed, myTeam, sprites) {
  const auraSprite = sprites.getGlowSprite('sniper-flare');
  for (const bm of beams) {
    const isAllyBeam = Number.isInteger(bm.ownerTeam) && bm.ownerTeam === myTeam;
    ctx.save();
    ctx.lineCap = 'round';
    if (!bm.fired && (bm.windup || 0) > 0) {
      const maxW = bm.maxWindup || 0.45;
      const p = 1 - Math.max(0, Math.min(1, bm.windup / maxW));
      const locked = bm.windup <= 0.18;
      ctx.strokeStyle = isAllyBeam ? '#38bdf8' : (locked ? '#fb7185' : '#f43f5e');
      const rawA = locked ? 0.82 + 0.18 * Math.sin(elapsed * 42) : 0.45 + 0.32 * p;
      ctx.globalAlpha = isAllyBeam ? rawA * 0.6 : rawA;
      ctx.lineWidth = locked ? 3.4 : 2.0;
      ctx.setLineDash(locked ? [] : [12, 8]);
      ctx.lineDashOffset = -(elapsed * 260);
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;

      // Converging charge brackets at muzzle + target reticle
      ctx.globalCompositeOperation = 'lighter';
      const chargeR = 26 * (1 - p * 0.65);
      ctx.strokeStyle = isAllyBeam ? '#7dd3fc' : '#fda4af';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bm.x1, bm.y1, chargeR, 0, Math.PI * 2);
      ctx.stroke();

      if (auraSprite) {
        const rGlow = 20 + 16 * p;
        ctx.globalAlpha = 0.55 + 0.35 * p;
        ctx.drawImage(auraSprite, bm.x1 - rGlow, bm.y1 - rGlow, rGlow * 2, rGlow * 2);
      }
      ctx.restore();
      continue;
    }

    const ratio = Math.max(0, Math.min(1, (bm.life || 0) / (bm.maxLife || 0.26)));
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = ratio * 0.52;
    ctx.strokeStyle = isAllyBeam ? '#38bdf8' : '#f43f5e';
    ctx.lineWidth = 26 * (0.65 + 0.35 * ratio);
    ctx.beginPath();
    ctx.moveTo(bm.x1, bm.y1);
    ctx.lineTo(bm.x2, bm.y2);
    ctx.stroke();

    ctx.globalAlpha = ratio * 0.78;
    ctx.strokeStyle = isAllyBeam ? '#bae6fd' : '#fda4af';
    ctx.lineWidth = 11 * (0.65 + 0.35 * ratio);
    ctx.beginPath();
    ctx.moveTo(bm.x1, bm.y1);
    ctx.lineTo(bm.x2, bm.y2);
    ctx.stroke();

    ctx.globalAlpha = Math.min(1, ratio * 1.2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.moveTo(bm.x1, bm.y1);
    ctx.lineTo(bm.x2, bm.y2);
    ctx.stroke();

    // Railgun shock-rings along the fired beam shaft
    const dx = bm.x2 - bm.x1;
    const dy = bm.y2 - bm.y1;
    const len = Math.hypot(dx, dy);
    if (len > 60) {
      const ang = Math.atan2(dy, dx);
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      const ringExpand = 14 + (1 - ratio) * 20;
      ctx.globalAlpha = ratio * 0.85;
      ctx.strokeStyle = isAllyBeam ? '#e0f2fe' : '#fde68a';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let k = 1; k <= 4; k++) {
        const t = k * 0.2;
        const rx = bm.x1 + dx * t;
        const ry = bm.y1 + dy * t;
        const hw = ringExpand * (1.15 - t * 0.45);
        ctx.moveTo(rx - nx * hw, ry - ny * hw);
        ctx.lineTo(rx + nx * hw, ry + ny * hw);
      }
      ctx.stroke();
    }

    if (auraSprite) {
      const rFlare = 38 * Math.min(1, ratio + 0.25);
      ctx.globalAlpha = Math.min(1, ratio * 0.98);
      ctx.drawImage(auraSprite, bm.x1 - rFlare, bm.y1 - rFlare, rFlare * 2, rFlare * 2);
      ctx.drawImage(auraSprite, bm.x2 - rFlare, bm.y2 - rFlare, rFlare * 2, rFlare * 2);
    }
    ctx.restore();
  }
}

export function drawVfxArcs(ctx, arcs, inView = null) {
  if (!arcs || arcs.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < arcs.length; i++) {
    const arc = arcs[i];
    const mx = (arc.x1 + arc.x2) * 0.5;
    const my = (arc.y1 + arc.y2) * 0.5;
    const span = Math.hypot(arc.x2 - arc.x1, arc.y2 - arc.y1);
    if (inView && !inView(mx, my, span * 0.55 + 30)) continue;
    const ratio = Math.max(0, Math.min(1, (arc.life || 0) / (arc.maxLife || 0.25)));
    const dx = arc.x2 - arc.x1;
    const dy = arc.y2 - arc.y1;
    const len = Math.max(1, span);
    const nx = -dy / len;
    const ny = dx / len;
    const style = arc.style || 'lightning';

    if (style === 'lightning') {
      const segs = Math.max(4, Math.min(8, Math.round(len / 34)));
      const ptsX = [];
      const ptsY = [];
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const jitter = (s === 0 || s === segs) ? 0 : Math.sin(arc.seed * 7.3 + s * 13.7 + ratio * 25) * Math.min(22, len * 0.14);
        ptsX.push(arc.x1 + dx * t + nx * jitter);
        ptsY.push(arc.y1 + dy * t + ny * jitter);
      }
      // Outer electric glow
      ctx.globalAlpha = ratio * 0.55;
      ctx.strokeStyle = arc.color || '#f43f5e';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(ptsX[0], ptsY[0]);
      for (let s = 1; s <= segs; s++) ctx.lineTo(ptsX[s], ptsY[s]);
      ctx.stroke();

      // White-hot lightning core
      ctx.globalAlpha = Math.min(1, ratio * 1.1);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(ptsX[0], ptsY[0]);
      for (let s = 1; s <= segs; s++) ctx.lineTo(ptsX[s], ptsY[s]);
      ctx.stroke();
    } else if (style === 'siphon') {
      // Wavy soul-siphon tether with traveling orbs
      const waveAmp = Math.min(18, len * 0.12);
      ctx.globalAlpha = ratio * 0.5;
      ctx.strokeStyle = arc.color || '#10b981';
      ctx.lineWidth = 7;
      ctx.beginPath();
      for (let s = 0; s <= 8; s++) {
        const t = s / 8;
        const w = Math.sin(t * Math.PI * 2 + arc.seed + (1 - ratio) * 14) * waveAmp * Math.sin(t * Math.PI);
        const px = arc.x1 + dx * t + nx * w;
        const py = arc.y1 + dy * t + ny * w;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.globalAlpha = ratio * 0.95;
      ctx.fillStyle = '#ffffff';
      for (let o = 0; o < 3; o++) {
        const t = ((1 - ratio) * 1.2 + o * 0.33) % 1;
        const w = Math.sin(t * Math.PI * 2 + arc.seed + (1 - ratio) * 14) * waveAmp * Math.sin(t * Math.PI);
        ctx.beginPath();
        ctx.arc(arc.x1 + dx * t + nx * w, arc.y1 + dy * t + ny * w, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Smooth curved ally blessing ray
      const bow = Math.min(26, len * 0.14) * (arc.seed > 50 ? 1 : -1);
      const cx = mx + nx * bow;
      const cy = my + ny * bow;
      ctx.globalAlpha = ratio * 0.48;
      ctx.strokeStyle = arc.color || '#facc15';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.quadraticCurveTo(cx, cy, arc.x2, arc.y2);
      ctx.stroke();

      ctx.globalAlpha = ratio * 0.92;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.quadraticCurveTo(cx, cy, arc.x2, arc.y2);
      ctx.stroke();

      const t = 1 - ratio;
      const omt = 1 - t;
      const orbX = omt * omt * arc.x1 + 2 * omt * t * cx + t * t * arc.x2;
      const orbY = omt * omt * arc.y1 + 2 * omt * t * cy + t * t * arc.y2;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(orbX, orbY, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawShockwaves(ctx, shockwaves, inView = null, elapsed = 0) {
  if (!shockwaves || shockwaves.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < shockwaves.length; i++) {
    const sw = shockwaves[i];
    const r = sw.radius || 10;
    if (inView && !inView(sw.x, sw.y, r + 32)) continue;
    const alpha = Math.max(0, Math.min(1, sw.alpha || 0));
    if (alpha <= 0.01) continue;
    const style = sw.style || 'ring';
    const col = sw.color || '#38bdf8';
    const rot = sw.rot ?? elapsed * 1.4;

    ctx.save();
    ctx.translate(sw.x, sw.y);

    if (style === 'frost') {
      // Translucent icy wash + crisp frost ring + 6 crystalline snowflake spikes
      ctx.globalAlpha = alpha * 0.16;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha * 0.52;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.95;
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      // 6 rotating ice crystal spikes + inner hexagon
      ctx.rotate(rot);
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      const hexR = r * 0.72;
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI * 2 * k) / 6;
        const c = Math.cos(a);
        const s = Math.sin(a);
        ctx.moveTo(c * (r * 0.45), s * (r * 0.45));
        ctx.lineTo(c * (r * 1.06), s * (r * 1.06));
        const nx = Math.cos(a + Math.PI / 3) * hexR;
        const ny = Math.sin(a + Math.PI / 3) * hexR;
        ctx.moveTo(c * hexR, s * hexR);
        ctx.lineTo(nx, ny);
      }
      ctx.stroke();
    } else if (style === 'blaze' || style === 'meteor') {
      const spikes = style === 'meteor' ? 12 : 8;
      // Fiery inner blast flash
      ctx.globalAlpha = alpha * 0.24;
      ctx.fillStyle = style === 'meteor' ? '#fde047' : '#f97316';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
      ctx.fill();

      // Starburst flare polygon
      ctx.rotate(rot * 0.6);
      ctx.globalAlpha = alpha * 0.78;
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      for (let k = 0; k < spikes * 2; k++) {
        const a = (Math.PI * k) / spikes;
        const rad = (k & 1) === 0 ? r * 1.04 : r * 0.66;
        if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.stroke();

      // Outer crimson-orange heatwave
      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = col;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#fffbeb';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
      ctx.stroke();
    } else if (style === 'pulse') {
      // Triple concentric sonic shock rings
      ctx.globalAlpha = alpha * 0.14;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha * 0.52;
      ctx.strokeStyle = col;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.95;
      ctx.strokeStyle = '#ffe4e6';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.65;
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.42;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
      ctx.stroke();
    } else if (style === 'gold' || style === 'shield') {
      // Rotating hexagonal golden sanctuary crest
      ctx.globalAlpha = alpha * 0.15;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha * 0.48;
      ctx.strokeStyle = col;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(rot);
      ctx.globalAlpha = alpha * 0.95;
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI * 2 * k) / 6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI * 2 * k) / 6;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (style === 'shadow') {
      // Dark-indigo phantom burst with 6 sharp shadow blades
      ctx.globalAlpha = alpha * 0.20;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(rot);
      ctx.globalAlpha = alpha * 0.92;
      ctx.strokeStyle = '#e0e7ff';
      ctx.lineWidth = 2.4;
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI * 2 * k) / 6;
        ctx.beginPath();
        ctx.arc(0, 0, r, a, a + 0.55);
        ctx.stroke();
      }
      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = col;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
      ctx.stroke();
    } else if (style === 'emp') {
      // Jagged electric voltage ring
      const segs = 18;
      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = col;
      ctx.lineWidth = 7;
      ctx.beginPath();
      for (let k = 0; k <= segs; k++) {
        const a = (Math.PI * 2 * k) / segs;
        const jit = 1 + Math.sin(k * 7.1 + rot * 6) * 0.08;
        const px = Math.cos(a) * r * jit;
        const py = Math.sin(a) * r * jit;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    } else if (style === 'heal') {
      // Emerald sanctuary halo + 4 orbital + sigils
      ctx.globalAlpha = alpha * 0.18;
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = '#86efac';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(rot * 0.5);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      for (let k = 0; k < 4; k++) {
        const a = (Math.PI * 0.5) * k;
        const px = Math.cos(a) * r * 0.78;
        const py = Math.sin(a) * r * 0.78;
        ctx.beginPath();
        ctx.moveTo(px - 5, py);
        ctx.lineTo(px + 5, py);
        ctx.moveTo(px, py - 5);
        ctx.lineTo(px, py + 5);
        ctx.stroke();
      }
    } else if (style === 'warp') {
      ctx.rotate(rot);
      ctx.globalAlpha = alpha * 0.75;
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.rotate(-rot * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // Upgraded dual-layer luminous ring
      ctx.globalAlpha = alpha * 0.45;
      ctx.strokeStyle = col;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

export function drawParticles(ctx, particles, inView) {
  if (!particles || particles.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    if (!inView(p.x, p.y, 44)) continue;
    const ratio = Math.max(0, Math.min(1, p.life / (p.maxLife || 0.6)));
    const shape = p.shape || 'spark';
    ctx.globalAlpha = ratio;

    if (shape === 'spark') {
      const spd = Math.hypot(p.vx || 0, p.vy || 0);
      const streak = Math.min(18, Math.max(5, spd * 0.075));
      const ang = spd > 1 ? Math.atan2(p.vy, p.vx) : p.rot;
      const dx = Math.cos(ang) * streak;
      const dy = Math.sin(ang) * streak;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1.8, p.size * 0.42 * ratio);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - dx, p.y - dy);
      ctx.lineTo(p.x + dx * 0.4, p.y + dy * 0.4);
      ctx.stroke();
    } else if (shape === 'shard') {
      const s = p.size * (0.5 + 0.5 * ratio);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(s * 1.3, 0);
      ctx.lineTo(0, -s * 0.62);
      ctx.lineTo(-s * 1.1, 0);
      ctx.lineTo(0, s * 0.62);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = ratio * 0.65;
      ctx.fillRect(-s * 0.22, -s * 0.22, s * 0.44, s * 0.44);
      ctx.restore();
    } else if (shape === 'cross') {
      const s = p.size * (0.7 + 0.3 * ratio);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y);
      ctx.lineTo(p.x + s, p.y);
      ctx.moveTo(p.x, p.y - s);
      ctx.lineTo(p.x, p.y + s);
      ctx.stroke();
    } else {
      const r = Math.max(2, p.size * 0.5 * ratio);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function _hexToRgba(hex, alpha = 0.2) {
  if (typeof hex !== 'string' || !hex.startsWith('#')) return `rgba(56, 189, 248, ${alpha})`;
  const clean = hex.slice(1);
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(56, 189, 248, ${alpha})`;
}

export function drawPopups(ctx, popups, inView = null) {
  for (const pop of popups) {
    if (inView && !inView(pop.x, pop.y, 120)) continue;
    const life = Math.max(0, pop.life || 0);
    const maxLife = Math.max(0.2, pop.maxLife || 0.85);
    const age = maxLife - life;
    // Ease-out overshoot pop-in on first 140ms
    const spring = age < 0.14 ? (0.72 + Math.sin((age / 0.14) * Math.PI * 0.72) * 0.44) : 1.0;
    const isSpecial = typeof pop.text === 'string' && (pop.text.includes('⚡') || pop.text.includes('💰') || pop.text.includes('👁') || pop.text.endsWith('!'));
    ctx.save();
    ctx.translate(pop.x, pop.y);
    ctx.scale(spring, spring);
    ctx.globalAlpha = Math.min(1, life * 1.45);
    ctx.font = `850 ${Math.round(15 * pop.scale)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = isSpecial ? 5 : 4;
    ctx.strokeStyle = 'rgba(4, 8, 16, 0.94)';
    ctx.strokeText(pop.text, 0, 0);
    if (isSpecial) {
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.45)';
      ctx.lineWidth = 2;
      ctx.strokeText(pop.text, 0, 0);
    }
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, 0, 0);
    ctx.restore();
  }
}

export function drawAimGuides(ctx, world, localSnake, skillAim = null) {
  if (!localSnake || world.state !== 'playing') return;

  if (skillAim && Number.isInteger(skillAim.slot)) {
    const spec = getSkillAimSpec(localSnake, skillAim.slot);
    const baseHex = skillAim.cancelled ? '#f43f5e' : (spec.color || '#38bdf8');
    const col = baseHex;
    const fillCol = skillAim.cancelled ? 'rgba(244, 63, 94, 0.22)' : _hexToRgba(baseHex, 0.18);
    const range = spec.range || 240;
    const ang = skillAim.manual && Number.isFinite(skillAim.angle)
      ? skillAim.angle
      : findAutoAimAngle(world, localSnake, range, spec.projSpeed || 0);
    const pulse = 0.72 + 0.28 * Math.sin((world.elapsed || 0) * 10);
    const obsList = world.obstacles || ARENA_OBSTACLES;

    const drawWallImpactMark = (wx, wy) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.strokeStyle = '#fb7185';
      ctx.fillStyle = 'rgba(9, 16, 30, 0.86)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-4, -4); ctx.lineTo(4, 4);
      ctx.moveTo(4, -4); ctx.lineTo(-4, 4);
      ctx.stroke();
      ctx.restore();
    };

    ctx.save();
    // Subtle outer max-range boundary ring
    ctx.strokeStyle = skillAim.cancelled ? 'rgba(244, 63, 94, 0.48)' : _hexToRgba(baseHex, 0.32);
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(localSnake.x, localSnake.y, range, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Hero-centered direction collar (readable in clear center screen without looking down at thumb)
    if (spec.directional && !skillAim.cancelled && Number.isFinite(ang)) {
      ctx.save();
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(localSnake.x, localSnake.y, HEAD_R + 18, ang - 0.52, ang + 0.52);
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(localSnake.x + Math.cos(ang) * (HEAD_R + 26), localSnake.y + Math.sin(ang) * (HEAD_R + 26), 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const lockedEnemies = [];
    const myTeam = localSnake.team ?? 0;

    if (spec.shape === 'line') {
      const wallHit = !spec.wallPierce ? raycastWallHit(localSnake.x, localSnake.y, ang, range, obsList, 4) : { hit: false, dist: range };
      const effRange = wallHit.hit ? Math.max(18, wallHit.dist) : range;

      ctx.save();
      ctx.translate(localSnake.x, localSnake.y);
      ctx.rotate(ang);
      if (wallHit.hit && range - effRange > 14) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(effRange, 0);
        ctx.lineTo(range, 0);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = fillCol;
      roundRectPath(ctx, 14, -14, Math.max(20, effRange - 24), 28, 12);
      ctx.fill();

      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.85 * pulse;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(Math.max(20, effRange - 10), 0);
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(effRange, 0);
      ctx.lineTo(effRange - 20, -12);
      ctx.lineTo(effRange - 14, 0);
      ctx.lineTo(effRange - 20, 12);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      if (wallHit.hit) drawWallImpactMark(wallHit.x, wallHit.y);

      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      for (const sn of world.snakes || []) {
        if (!sn || sn === localSnake || sn.team === myTeam || isSnakeIntangible(sn)) continue;
        if (world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
        const dx = sn.x - localSnake.x;
        const dy = sn.y - localSnake.y;
        const proj = dx * ux + dy * uy;
        const perp = Math.abs(-dx * uy + dy * ux);
        if (proj >= 0 && proj <= effRange + 22 && perp <= 34) {
          lockedEnemies.push(sn);
        }
      }
    } else if (spec.shape === 'dash') {
      const wallHit = !spec.wallPass ? raycastWallHit(localSnake.x, localSnake.y, ang, range, obsList, Math.max(6, HEAD_R - 4)) : { hit: false, dist: range };
      const effRange = wallHit.hit ? Math.max(14, wallHit.dist) : range;
      const lx = localSnake.x + Math.cos(ang) * effRange;
      const ly = localSnake.y + Math.sin(ang) * effRange;
      const crossWall = Boolean(spec.wallPass && lineBlockedByWalls(localSnake.x, localSnake.y, lx, ly, obsList, 0));

      ctx.save();
      if (wallHit.hit && range - effRange > 14) {
        const fx = localSnake.x + Math.cos(ang) * range;
        const fy = localSnake.y + Math.sin(ang) * range;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(fx, fy);
        ctx.stroke();
      }
      ctx.strokeStyle = crossWall ? '#38bdf8' : col;
      ctx.globalAlpha = 0.88 * pulse;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.lineDashOffset = -(world.elapsed || 0) * 44;
      ctx.beginPath();
      ctx.moveTo(localSnake.x, localSnake.y);
      ctx.lineTo(lx, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      const landR = Math.max(26, spec.blastRadius || 40);
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.arc(lx, ly, landR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = crossWall ? '#7dd3fc' : col;
      ctx.lineWidth = crossWall ? 2.8 : 2.2;
      ctx.stroke();

      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-4, -9);
      ctx.lineTo(0, 0);
      ctx.lineTo(-4, 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      if (wallHit.hit) drawWallImpactMark(wallHit.x, wallHit.y);

      if (spec.blastRadius > 0) {
        const hitR = spec.blastRadius + 24;
        for (const sn of world.snakes || []) {
          if (!sn || sn === localSnake || sn.team === myTeam || isSnakeIntangible(sn)) continue;
          if (world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
          if (Math.hypot(sn.x - localSnake.x, sn.y - localSnake.y) <= hitR || Math.hypot(sn.x - lx, sn.y - ly) <= hitR) {
            lockedEnemies.push(sn);
          }
        }
      }
    } else if (spec.shape === 'cone') {
      const half = Math.max(0.24, (spec.spread || 0.65) * 0.5);
      if (!spec.wallPierce) {
        const steps = 6;
        const hits = [];
        for (let i = 0; i <= steps; i++) {
          const rAng = ang - half + (half * 2 * i) / steps;
          hits.push(raycastWallHit(localSnake.x, localSnake.y, rAng, range, obsList, 4));
        }
        ctx.fillStyle = fillCol;
        ctx.beginPath();
        ctx.moveTo(localSnake.x, localSnake.y);
        for (const h of hits) ctx.lineTo(h.x, h.y);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.85 * pulse;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(localSnake.x, localSnake.y);
        for (const h of hits) ctx.lineTo(h.x, h.y);
        ctx.closePath();
        ctx.stroke();

        for (const h of hits) {
          if (h.hit) {
            ctx.fillStyle = '#fb7185';
            ctx.beginPath();
            ctx.arc(h.x, h.y, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.fillStyle = fillCol;
        ctx.beginPath();
        ctx.moveTo(localSnake.x, localSnake.y);
        ctx.arc(localSnake.x, localSnake.y, range, ang - half, ang + half);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.85 * pulse;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(localSnake.x, localSnake.y);
        ctx.arc(localSnake.x, localSnake.y, range, ang - half, ang + half);
        ctx.closePath();
        ctx.stroke();
      }

      for (const sn of world.snakes || []) {
        if (!sn || sn === localSnake || sn.team === myTeam || isSnakeIntangible(sn)) continue;
        if (world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
        const dx = sn.x - localSnake.x;
        const dy = sn.y - localSnake.y;
        const d = Math.hypot(dx, dy);
        if (d <= range + 28 && Math.abs(normalizeAngle(Math.atan2(dy, dx) - ang)) <= half + 0.14) {
          if (spec.wallPierce || !lineBlockedByWalls(localSnake.x, localSnake.y, sn.x, sn.y, obsList, 2)) {
            lockedEnemies.push(sn);
          }
        }
      }
    } else {
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.arc(localSnake.x, localSnake.y, range, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.82 * pulse;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(localSnake.x, localSnake.y, range, 0, Math.PI * 2);
      ctx.stroke();

      if (spec.teamRadius > 0 && spec.teamRadius !== range) {
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.52)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(localSnake.x, localSnake.y, spec.teamRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (spec.blastRadius > 0) {
        for (const sn of world.snakes || []) {
          if (!sn || sn === localSnake || sn.team === myTeam || isSnakeIntangible(sn)) continue;
          if (world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
          if (Math.hypot(sn.x - localSnake.x, sn.y - localSnake.y) <= spec.blastRadius + 24) {
            lockedEnemies.push(sn);
          }
        }
      }
    }

    // Target lock brackets on enemies inside aim envelope
    if (!skillAim.cancelled && lockedEnemies.length > 0) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.2;
      for (const tgt of lockedEnemies) {
        const br = 24;
        const cl = 8;
        ctx.beginPath();
        ctx.moveTo(tgt.x - br, tgt.y - br + cl); ctx.lineTo(tgt.x - br, tgt.y - br); ctx.lineTo(tgt.x - br + cl, tgt.y - br);
        ctx.moveTo(tgt.x + br - cl, tgt.y - br); ctx.lineTo(tgt.x + br, tgt.y - br); ctx.lineTo(tgt.x + br, tgt.y - br + cl);
        ctx.moveTo(tgt.x - br, tgt.y + br - cl); ctx.lineTo(tgt.x - br, tgt.y + br); ctx.lineTo(tgt.x - br + cl, tgt.y + br);
        ctx.moveTo(tgt.x + br - cl, tgt.y + br); ctx.lineTo(tgt.x + br, tgt.y + br); ctx.lineTo(tgt.x + br, tgt.y + br - cl);
        ctx.stroke();
      }
    }

    ctx.restore();
  } else if (!world.aiEnabled) {
    // Subtle tactical auto-attack range reference ring
    const roleCfg = ROLE_BASIC_ATTACK?.[localSnake.role] || ROLE_BASIC_ATTACK?.mage;
    if (roleCfg?.range > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 10]);
      ctx.beginPath();
      ctx.arc(localSnake.x, localSnake.y, roleCfg.range, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  if (world.aiEnabled && world.aiPlan && world.aiPlan.target) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -(world.elapsed || 0) * 32;
    ctx.beginPath();
    ctx.moveTo(localSnake.x, localSnake.y);
    ctx.lineTo(world.aiPlan.target.x, world.aiPlan.target.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(world.aiPlan.target.x, world.aiPlan.target.y, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else if (!world.aiEnabled && typeof localSnake.targetAngle === 'number') {
    const diff = Math.abs(normalizeAngle(localSnake.targetAngle - localSnake.angle));
    if (diff > 0.22) {
      const cx = localSnake.x + Math.cos(localSnake.targetAngle) * 24;
      const cy = localSnake.y + Math.sin(localSnake.targetAngle) * 24;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(localSnake.targetAngle);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-4, -5);
      ctx.lineTo(3, 0);
      ctx.lineTo(-4, 5);
      ctx.stroke();
      ctx.restore();
    }
  }
}
