import {
  drawCalligraphicSlash,
  drawEnemySilhouette,
  drawGlintStar,
  drawRoninArt,
} from './art.js';

export function drawAimPreview(ctx, world, preview, renderer) {
  const t = renderer.theme;
  const p = world.player;
  const endX = preview.endX ?? world.aim.endX;
  const endY = preview.endY ?? world.aim.endY;
  const iaiGlow = world.aim.iaiReady || world.aim.perfectIai;

  ctx.save();
  ctx.lineCap = 'round';

  ctx.strokeStyle = iaiGlow
    ? 'rgba(245, 158, 11, 0.24)'
    : renderer.themeId === 'ink'
    ? 'rgba(226, 168, 75, 0.14)'
    : 'rgba(184, 130, 36, 0.16)';
  ctx.lineWidth = world.getSlashHalfWidth();
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  ctx.strokeStyle = iaiGlow ? t.bladeIai : t.aimLine;
  ctx.lineWidth = world.aim.perfectIai ? 3.2 : iaiGlow ? 2.8 : 2;
  ctx.setLineDash([10, 7]);
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(endX, endY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  drawRoninArt(ctx, {
    x: endX,
    y: endY,
    facingAngle: world.aim.angle,
    aiming: true,
    iaiReady: world.aim.iaiReady,
    perfectIai: world.aim.perfectIai,
    themeId: renderer.themeId,
    alpha: 0.34,
  });

  if (world.aim.perfectIai) {
    drawGlintStar(ctx, endX, endY, 18, t.bladeIai);
  }

  ctx.save();
  if (preview.expectedCount > 0) {
    ctx.font = '800 14px "JetBrains Mono", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = world.aim.perfectIai ? t.bladeIai : t.bladePrimary;
    ctx.fillText(world.aim.perfectIai ? `居合 ×${preview.expectedCount}` : `×${preview.expectedCount}`, endX, endY - 26);
  } else if (preview.blockedIds.size > 0) {
    ctx.font = '800 12px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = t.threat;
    ctx.fillText('正盾阻挡', endX, endY - 26);
  } else if (world.aim.perfectIai) {
    ctx.font = '800 12px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = t.bladeIai;
    ctx.fillText('完美居合', endX, endY - 26);
  }
  ctx.restore();
}

export function drawPlayerEntity(ctx, world, renderer) {
  const t = renderer.theme;
  const p = world.player;

  ctx.save();
  ctx.translate(p.x, p.y);

  if (world.aim.active || p.focus < p.maxFocus * 0.98) {
    const frac = Math.max(0, p.focus / p.maxFocus);
    ctx.strokeStyle = t.floorMark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius + 13, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = world.aim.perfectIai || world.aim.iaiReady ? t.bladeIai : t.bladePrimary;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius + 13, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * frac);
    ctx.stroke();
  }

  ctx.strokeStyle = t.bladePrimary;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-6, -39);
  ctx.lineTo(0, -33);
  ctx.lineTo(6, -39);
  ctx.stroke();
  ctx.restore();

  drawRoninArt(ctx, {
    x: p.x,
    y: p.y,
    facingAngle: p.facingAngle,
    scarfNodes: world.scarf,
    aiming: world.aim.active,
    iaiReady: world.aim.iaiReady,
    perfectIai: world.aim.perfectIai,
    invulnTimer: p.invulnTimer,
    themeId: renderer.themeId,
  });

  if (world.aim.perfectIai) {
    const hiltX = p.x + Math.cos(p.facingAngle) * 16;
    const hiltY = p.y + Math.sin(p.facingAngle) * 16;
    drawGlintStar(ctx, hiltX, hiltY, 15, t.bladeIai);
  }
}

export function drawEnemyEntity(ctx, world, e, preview, renderer) {
  const t = renderer.theme;
  const isLocked = preview.enemyIds.has(e.id);
  const isBlocked = preview.blockedIds.has(e.id);

  if (e.kind === 'archer' && e.aimTimer > 0) {
    ctx.save();
    ctx.strokeStyle = e.aimTimer <= 0.22 ? t.bladeCore : t.threat;
    ctx.globalAlpha = e.aimTimer <= 0.22 ? 0.9 : 0.45;
    ctx.lineWidth = e.aimTimer <= 0.22 ? 2.4 : 1.3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(e.x, e.y);
    ctx.lineTo(e.x + Math.cos(e.aimAngle) * 520, e.y + Math.sin(e.aimAngle) * 520);
    ctx.stroke();
    ctx.restore();
  }

  if (isLocked) {
    ctx.strokeStyle = t.bladePrimary;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.radius + 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = t.threat;
    ctx.fillRect(e.x + e.radius + 4, e.y - e.radius - 14, 15, 15);
    ctx.fillStyle = '#f4f1ea';
    ctx.font = '800 10px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(e.plated && !world.aim.perfectIai && !world.aim.iaiReady ? '破' : '斬', e.x + e.radius + 11.5, e.y - e.radius - 6);
  } else if (isBlocked) {
    ctx.save();
    ctx.strokeStyle = t.wardenSteel;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.radius + 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  if (e.kind === 'oni') {
    if (e.stunTimer > 0) {
      ctx.strokeStyle = t.bladePrimary;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius + 16, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if ((e.kind === 'ronin' || e.kind === 'twins') && e.lungeTimer > 0.25) {
    ctx.strokeStyle = t.bladeCore;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.radius + 8, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (e.kind !== 'oni') {
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.strokeStyle = t.threat;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius + 6, 0, Math.PI * 2);
    ctx.fillStyle = renderer.themeId === 'paper' ? '#fff8ec' : '#1e0d14';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  drawEnemySilhouette(ctx, e, renderer.themeId, world.simTime);

  if (e.plated) {
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.strokeStyle = renderer.themeId === 'paper' ? '#854719' : '#ffd072';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 13, -.58, .58);
      ctx.stroke();
    }
    drawGlintStar(ctx, 0, -e.radius - 13, 8, ctx.strokeStyle);
    ctx.restore();
  }

  if (e.kind === 'oni') {
    const barW = 76;
    const bx = e.x - barW * 0.5;
    const by = e.y - e.radius - 26;
    ctx.fillStyle = t.floorMark;
    ctx.fillRect(bx, by, barW, 5);
    ctx.fillStyle = t.bossCore;
    ctx.fillRect(bx, by, barW * Math.max(0, e.hp / e.maxHp), 5);
  }
}

export function drawFinisherWorldCut(ctx, world, renderer) {
  if (!world.finisher.active) return;
  const t = renderer.theme;
  const isPaper = renderer.themeId === 'paper';
  const p = Math.max(0, world.finisher.life / Math.max(0.01, world.finisher.maxLife));
  const ang = Math.atan2(world.finisher.y2 - world.finisher.y1, world.finisher.x2 - world.finisher.x1);
  const mx = (world.finisher.x1 + world.finisher.x2) * 0.5;
  const my = (world.finisher.y1 + world.finisher.y2) * 0.5;

  drawCalligraphicSlash(
    ctx,
    {
      x1: mx - Math.cos(ang) * 900,
      y1: my - Math.sin(ang) * 900,
      x2: mx + Math.cos(ang) * 900,
      y2: my + Math.sin(ang) * 900,
      width: 34,
      life: world.finisher.life,
      maxLife: world.finisher.maxLife,
      iai: true,
    },
    world.flashAlpha > 0.36 ? (isPaper ? 'ink' : 'paper') : renderer.themeId
  );

  ctx.save();
  ctx.globalAlpha = Math.min(1, p * 1.4);
  ctx.translate(mx + 42, my - 34);
  ctx.strokeStyle = t.threat;
  ctx.lineWidth = 2.6;
  ctx.strokeRect(-24, -24, 48, 48);
  ctx.fillStyle = t.threat;
  ctx.font = '900 28px "Noto Serif SC", "PingFang SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(world.finisher.kanji, 0, 2);
  ctx.restore();
}

export function drawScreenFlash(ctx, world, renderer) {
  const isPaper = renderer.themeId === 'paper';
  if (world.finisher.active && world.flashAlpha > 0.36) {
    ctx.setTransform(renderer.dpr, 0, 0, renderer.dpr, 0, 0);
    ctx.fillStyle = isPaper ? 'rgba(20, 21, 26, 0.86)' : 'rgba(244, 241, 234, 0.86)';
    ctx.fillRect(0, 0, renderer.width, renderer.height);
  } else if (!world.finisher.active && world.flashAlpha > 0) {
    ctx.setTransform(renderer.dpr, 0, 0, renderer.dpr, 0, 0);
    ctx.fillStyle = isPaper
      ? `rgba(20, 21, 26, ${world.flashAlpha * 0.65})`
      : `rgba(244, 241, 234, ${world.flashAlpha})`;
    ctx.fillRect(0, 0, renderer.width, renderer.height);
  }
}
