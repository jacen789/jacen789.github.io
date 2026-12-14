import { ARENA_BUSHES, HERO_ROSTER, SKILL_CONFIG, WORLD_H, WORLD_W } from '../core/constants.js';
import { normalizeAngle } from '../core/math.js';
import { findAutoAimAngle, getSkillAimSpec } from '../engine/skills.js';
import { roundRectPath } from './entities.js';

export function drawArenaBounds(ctx, zoom, headX = WORLD_W * 0.5, headY = WORLD_H * 0.5, elapsed = 0) {
  const inset = 4 / zoom;
  ctx.save();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
  ctx.lineWidth = 4 / zoom;
  ctx.strokeRect(inset, inset, WORLD_W - inset * 2, WORLD_H - inset * 2);

  ctx.strokeStyle = 'rgba(244, 63, 94, 0.38)';
  ctx.lineWidth = 8 / zoom;
  ctx.strokeRect(inset * 2, inset * 2, WORLD_W - inset * 4, WORLD_H - inset * 4);

  const warnDist = 240;
  const pulse = 0.72 + 0.28 * Math.sin(elapsed * 14);
  const drawProxEdge = (d, x1, y1, x2, y2) => {
    if (d >= warnDist) return;
    const t = (1 - d / warnDist) * pulse;
    ctx.strokeStyle = `rgba(251, 113, 133, ${(0.28 + 0.62 * t).toFixed(3)})`;
    ctx.lineWidth = (10 + 8 * t) / zoom;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  drawProxEdge(headX, inset * 2, Math.max(0, headY - 220), inset * 2, Math.min(WORLD_H, headY + 220));
  drawProxEdge(WORLD_W - headX, WORLD_W - inset * 2, Math.max(0, headY - 220), WORLD_W - inset * 2, Math.min(WORLD_H, headY + 220));
  drawProxEdge(headY, Math.max(0, headX - 220), inset * 2, Math.min(WORLD_W, headX + 220), inset * 2);
  drawProxEdge(WORLD_H - headY, Math.max(0, headX - 220), WORLD_H - inset * 2, Math.min(WORLD_W, headX + 220), WORLD_H - inset * 2);

  const bLen = 84;
  const cPad = inset;
  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 5 / zoom;
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(cPad, bLen); ctx.lineTo(cPad, cPad); ctx.lineTo(bLen, cPad);
  ctx.moveTo(WORLD_W - bLen, cPad); ctx.lineTo(WORLD_W - cPad, cPad); ctx.lineTo(WORLD_W - cPad, bLen);
  ctx.moveTo(cPad, WORLD_H - bLen); ctx.lineTo(cPad, WORLD_H - cPad); ctx.lineTo(bLen, WORLD_H - cPad);
  ctx.moveTo(WORLD_W - bLen, WORLD_H - cPad); ctx.lineTo(WORLD_W - cPad, WORLD_H - cPad); ctx.lineTo(WORLD_W - cPad, WORLD_H - bLen);
  ctx.stroke();
  ctx.restore();
}

export function drawBoostRings(ctx, rings, elapsed, inView, sprites) {
  const glowSprite = sprites.getGlowSprite('ring-ready');
  for (const ring of rings) {
    if (!inView(ring.x, ring.y, 90)) continue;
    const ready = (ring.cd || 0) <= 0;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5 + ring.x * 0.02);
    const r = ring.r || 34;
    ctx.save();
    ctx.translate(ring.x, ring.y);
    ctx.globalAlpha = ready ? 1 : 0.25;

    if (ready) {
      if (glowSprite) {
        const gr = r * 1.35;
        ctx.drawImage(glowSprite, -gr, -gr, gr * 2, gr * 2);
      } else {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.save();
    ctx.rotate(elapsed * (ready ? 2.2 : 0.6));
    ctx.strokeStyle = ready ? '#38bdf8' : '#64748b';
    ctx.lineWidth = ready ? 3.2 : 2;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = ready ? `rgba(216, 180, 254, ${0.55 + pulse * 0.4})` : 'rgba(148, 163, 184, 0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ready ? '#e0f2fe' : '#94a3b8';
    ctx.fillText('⚡', 0, 0.5);
    ctx.restore();
  }
}

export function drawPortals(ctx, portals, elapsed, inView, sprites) {
  for (const po of portals) {
    if (!inView(po.x, po.y, (po.r || 38) + 30)) continue;
    const ready = (po.cd || 0) <= 0;
    const r = po.r || 38;
    ctx.save();
    ctx.translate(po.x, po.y);
    ctx.globalAlpha = ready ? 1 : 0.32;

    const glowKey = po.color === '#22d3ee' ? 'portal-cyan' : 'portal-magenta';
    const glowSprite = sprites.getGlowSprite(glowKey);
    if (glowSprite) {
      const gr = r * 1.4;
      ctx.drawImage(glowSprite, -gr, -gr, gr * 2, gr * 2);
    }

    ctx.save();
    ctx.rotate(elapsed * (ready ? 2.6 : 0.7));
    ctx.strokeStyle = po.color;
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.rotate(-elapsed * 3.2);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f0f9ff';
    ctx.fillText(ready ? '✦' : `${Math.ceil(po.cd)}s`, 0, 0.5);
    ctx.restore();
  }
}

export function drawPendingSpawns(ctx, pendingSpawns, elapsed, inView) {
  for (const pe of pendingSpawns) {
    if (!inView(pe.x, pe.y, 40)) continue;
    const skin = HERO_ROSTER[(pe.heroIdx || 0) % HERO_ROSTER.length] || HERO_ROSTER[0];
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 12);
    ctx.save();
    ctx.strokeStyle = skin.radarStroke;
    ctx.globalAlpha = 0.5 + pulse * 0.45;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(pe.x, pe.y, 14 + pulse * 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = skin.light;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✦', pe.x, pe.y);
    ctx.restore();
  }
}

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
    const r = (sa.radius || 175) * (0.78 + 0.24 * prog);
    const half = (sa.spread || 1.92) * 0.5;
    const a0 = sa.angle - half;
    const a1 = sa.angle + half;
    const col = sa.empowered ? '#fde047' : (sa.color || '#fb923c');

    ctx.save();
    ctx.translate(sa.x, sa.y);
    // Soft swept crescent fill
    ctx.globalAlpha = t * (sa.empowered ? 0.26 : 0.18);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, r, a0, a1);
    ctx.arc(0, 0, r * 0.62, a1, a0, true);
    ctx.closePath();
    ctx.fill();

    // Outer luminous blade edge
    ctx.globalAlpha = t * 0.92;
    ctx.strokeStyle = col;
    ctx.lineWidth = (sa.empowered ? 9 : 6) * (0.55 + 0.45 * t);
    ctx.beginPath();
    ctx.arc(0, 0, r, a0, a1);
    ctx.stroke();

    // White-hot inner leading edge
    ctx.globalAlpha = t;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = (sa.empowered ? 3.5 : 2.2) * t;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.97, a0 + 0.08, a1 - 0.08);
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
      // Violet railgun spear with crackling plasma helix
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-36, 0);
      ctx.lineTo(16, 0);
      ctx.stroke();

      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = '#f0abfc';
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

export function drawBushes(ctx, bushes, elapsed, inView, localSnake, world) {
  const list = bushes || ARENA_BUSHES;
  const localTeam = Number.isInteger(localSnake?.team) ? localSnake.team : 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const r = b.r || 105;
    if (!inView(b.x, b.y, r + 35)) continue;
    const dx = localSnake ? localSnake.x - b.x : 99999;
    const dy = localSnake ? localSnake.y - b.y : 99999;
    const inside = Boolean(localSnake && dx * dx + dy * dy <= r * r);
    const inCombat = inside && (localSnake.combatDelay || 0) >= 1.5;
    const hidden = inside && !inCombat && Boolean(world?.isSnakeStealthedFrom ? world.isSnakeStealthedFrom(localSnake, 1 - localTeam) : true);
    const spotted = inside && !inCombat && !hidden;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.8 + i * 1.9);

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.fillStyle = spotted
      ? 'rgba(244, 63, 94, 0.18)'
      : inside
        ? 'rgba(16, 185, 129, 0.22)'
        : 'rgba(16, 185, 129, 0.13)';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(52, 211, 153, 0.12)';
    for (let k = 0; k < 5; k++) {
      const a = (Math.PI * 2 * k) / 5 + Math.sin(elapsed * 1.4 + k) * 0.08;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.44, Math.sin(a) * r * 0.44, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = inside
      ? (hidden ? '#6ee7b7' : spotted ? '#fb7185' : '#fde047')
      : `rgba(52, 211, 153, ${0.44 + pulse * 0.22})`;
    ctx.lineWidth = inside ? 2.8 : 2;
    ctx.setLineDash([10, 7]);
    ctx.lineDashOffset = -elapsed * 18;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '700 11.5px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = inside ? (hidden ? '#a7f3d0' : spotted ? '#fecdd3' : '#fef08a') : 'rgba(167, 243, 208, 0.78)';
    const label = inside
      ? (hidden ? '🌿 潜行隐身中' : spotted ? '👁️ 已被侦测' : '⚠️ 交战显形')
      : '🌿 隐匿草丛';
    ctx.fillText(label, 0, -r + 16);
    ctx.restore();
  }
}

export function drawMeteorEvent(ctx, ev, elapsed, world = null, myTeam = 0) {
  const coreR = ev.r || SKILL_CONFIG.meteorRadius || 115;
  const blessR = Math.max(coreR, SKILL_CONFIG.meteorBlessRadius || 180);
  const maxT = Math.max(0.5, ev.maxTimer || SKILL_CONFIG.meteorTelegraph || 10);
  const prog = Math.max(0, Math.min(1, 1 - ev.timer / maxT));
  const urgent = ev.timer <= 2.5;
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * (urgent ? 18 : 9));

  let allyIn = 0;
  let enemyIn = 0;
  if (world?.snakes) {
    const blessR2 = blessR * blessR;
    for (let i = 0; i < world.snakes.length; i++) {
      const sn = world.snakes[i];
      if (!sn) continue;
      const dx = sn.x - ev.x;
      const dy = sn.y - ev.y;
      if (dx * dx + dy * dy <= blessR2) {
        if (sn.team === myTeam) allyIn++;
        else enemyIn++;
      }
    }
  }
  const contested = allyIn > 0 && enemyIn > 0;
  const ringStroke = contested
    ? `rgba(251, 146, 60, ${0.72 + pulse * 0.28})`
    : allyIn > 0
      ? `rgba(56, 189, 248, ${0.62 + pulse * 0.34})`
      : enemyIn > 0
        ? `rgba(244, 63, 94, ${0.62 + pulse * 0.34})`
        : urgent
          ? `rgba(253, 224, 71, ${0.65 + pulse * 0.35})`
          : `rgba(250, 204, 21, ${0.42 + pulse * 0.32})`;

  ctx.save();
  ctx.translate(ev.x, ev.y);
  ctx.strokeStyle = ringStroke;
  ctx.lineWidth = urgent || contested ? 3.4 : 2.6;
  ctx.setLineDash([12, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, blessR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = 'rgba(254, 240, 138, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, coreR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = urgent ? 'rgba(250, 204, 21, 0.20)' : 'rgba(250, 204, 21, 0.11)';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(14, blessR * prog), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
  ctx.stroke();

  ctx.font = '700 14px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = contested ? '#fdba74' : urgent ? '#fef08a' : '#fde047';
  const statusTag = contested ? ' · 争夺中!' : allyIn > 0 ? ' · 友方占领' : enemyIn > 0 ? ' · 敌方占领' : '';
  ctx.fillText(`☄️ 中央星核 ${Math.max(0.1, ev.timer).toFixed(1)}s${statusTag}`, 0, -42);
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
      ctx.strokeStyle = isAllyBeam ? '#7dd3fc' : '#f0abfc';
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
    ctx.strokeStyle = isAllyBeam ? '#38bdf8' : '#a855f7';
    ctx.lineWidth = 26 * (0.65 + 0.35 * ratio);
    ctx.beginPath();
    ctx.moveTo(bm.x1, bm.y1);
    ctx.lineTo(bm.x2, bm.y2);
    ctx.stroke();

    ctx.globalAlpha = ratio * 0.78;
    ctx.strokeStyle = isAllyBeam ? '#bae6fd' : '#e879f9';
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
      ctx.strokeStyle = isAllyBeam ? '#e0f2fe' : '#f5d0fe';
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

export function drawPopups(ctx, popups, inView = null) {
  for (const pop of popups) {
    if (inView && !inView(pop.x, pop.y, 120)) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, pop.life * 1.4);
    ctx.font = `800 ${Math.round(15 * pop.scale)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(7, 11, 20, 0.88)';
    ctx.strokeText(pop.text, pop.x, pop.y);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x, pop.y);
    ctx.restore();
  }
}

export function drawAimGuides(ctx, world, localSnake, skillAim = null) {
  if (!localSnake || world.state !== 'playing') return;

  if (skillAim && Number.isInteger(skillAim.slot)) {
    const spec = getSkillAimSpec(localSnake, skillAim.slot);
    const col = skillAim.cancelled ? '#f43f5e' : (spec.color || '#38bdf8');
    const range = spec.range || 240;
    const ang = skillAim.manual && Number.isFinite(skillAim.angle)
      ? skillAim.angle
      : findAutoAimAngle(world, localSnake, range, spec.projSpeed || 0);
    const pulse = 0.72 + 0.28 * Math.sin((world.elapsed || 0) * 10);

    ctx.save();
    // Subtle outer max-range boundary ring
    ctx.strokeStyle = skillAim.cancelled ? 'rgba(244, 63, 94, 0.42)' : 'rgba(186, 230, 253, 0.28)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(localSnake.x, localSnake.y, range, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (spec.shape === 'line') {
      ctx.save();
      ctx.translate(localSnake.x, localSnake.y);
      ctx.rotate(ang);
      ctx.fillStyle = skillAim.cancelled ? 'rgba(244, 63, 94, 0.24)' : 'rgba(56, 189, 248, 0.22)';
      roundRectPath(ctx, 14, -14, Math.max(24, range - 28), 28, 12);
      ctx.fill();

      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.85 * pulse;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(range - 10, 0);
      ctx.stroke();

      // Chevron arrowhead at tip
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(range, 0);
      ctx.lineTo(range - 22, -13);
      ctx.lineTo(range - 16, 0);
      ctx.lineTo(range - 22, 13);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (spec.shape === 'cone') {
      const half = Math.max(0.24, (spec.spread || 0.65) * 0.5);
      ctx.fillStyle = skillAim.cancelled ? 'rgba(244, 63, 94, 0.22)' : 'rgba(56, 189, 248, 0.20)';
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
    } else {
      // Aura / radial AoE skill preview
      ctx.fillStyle = skillAim.cancelled ? 'rgba(244, 63, 94, 0.18)' : 'rgba(56, 189, 248, 0.14)';
      ctx.beginPath();
      ctx.arc(localSnake.x, localSnake.y, range, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.82 * pulse;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(localSnake.x, localSnake.y, range, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (world.aiEnabled && world.aiPlan && world.aiPlan.target) {
    ctx.save();
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.5)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -(world.elapsed || 0) * 32;
    ctx.beginPath();
    ctx.moveTo(localSnake.x, localSnake.y);
    ctx.lineTo(world.aiPlan.target.x, world.aiPlan.target.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(216, 180, 254, 0.85)';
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
