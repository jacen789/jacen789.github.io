import { ARENA_BUSHES, HERO_ROSTER, SKILL_CONFIG, WORLD_H, WORLD_W } from '../core/constants.js';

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
