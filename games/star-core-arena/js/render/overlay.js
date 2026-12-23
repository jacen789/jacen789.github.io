import {
  CANVAS_H,
  CANVAS_W,
  MECHA_PICKUP_TYPES,
  SKILL_TYPES,
  TEAM_BLUE,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { drawEdgeRadar, drawThumbZoneAlerts, drawCameraPeekBadge } from './edge-indicators.js';
import { drawMinimap } from './minimap.js';
import { roundRectPath } from './nameplate.js';

export { drawCameraPeekBadge, drawEdgeRadar, drawMinimap, drawThumbZoneAlerts };

const ACTIVE_SKILL_SPECS = Object.freeze([
  ['frenzy', 'frenzyTimer'],
  ['sniper', 'sniperTimer'],
  ['shield', 'shieldTimer'],
  ['ghost', 'ghostTimer'],
  ['frost', 'frostTimer'],
  ['blaze', 'blazeTimer'],
  ['pulse', 'pulseTimer'],
  ['decoy', 'decoyTimer'],
  ['barrage', 'barrageTimer'],
  ['greed', 'greedTimer'],
]);

export function drawActiveSkillsHUD(ctx, world, localMech, canvasW = CANVAS_W, canvasH = CANVAS_H) {
  if (world.state !== 'playing' || !localMech || localMech.dead) return;
  let activeCount = 0;
  for (let i = 0; i < ACTIVE_SKILL_SPECS.length; i++) {
    const [, key] = ACTIVE_SKILL_SPECS[i];
    if ((localMech[key] || 0) > 0) activeCount++;
  }
  const recoverRem = localMech.recoverTimer || 0;
  if (recoverRem > 0) activeCount++;
  const woundRem = localMech.woundTimer || 0;
  if (woundRem > 0) activeCount++;
  const odRem = localMech.overdriveTimer || 0;
  if (odRem > 0) activeCount++;
  const coolRem = localMech.coolantTimer || 0;
  if (coolRem > 0) activeCount++;
  const blueRem = localMech.blueBuffTimer || 0;
  if (blueRem > 0) activeCount++;
  const redRem = localMech.redBuffTimer || 0;
  if (redRem > 0) activeCount++;
  const tyrantRem = localMech.tyrantBuffTimer || 0;
  if (tyrantRem > 0) activeCount++;
  const overlordRem = localMech.overlordBuffTimer || 0;
  if (overlordRem > 0) activeCount++;
  if (activeCount === 0) return;

  const pillW = canvasW < 900 ? 104 : 120;
  const pillH = 26;
  const gap = 8;
  const totalW = activeCount * pillW + (activeCount - 1) * gap;
  let x = Math.round(canvasW * 0.5 - totalW * 0.5);
  const y = canvasW < 900 ? Math.max(240, canvasH - 360) : canvasH - 178;

  ctx.save();
  const drawPill = (icon, name, rem, duration, color, glow) => {
    const ratio = clamp(rem / Math.max(0.5, duration || 6), 0, 1);
    ctx.fillStyle = 'rgba(7, 12, 22, 0.82)';
    roundRectPath(ctx, x, y, pillW, pillH, 8);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = glow || color;
    roundRectPath(ctx, x + 6, y + pillH - 4.5, (pillW - 12) * ratio, 2.8, 1.4);
    ctx.fill();

    ctx.font = '700 11.5px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${icon} ${name}`, x + 7, y + 11.5);

    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.fillText(`${rem.toFixed(1)}s`, x + pillW - 7, y + 11.5);
    x += pillW + gap;
  };

  if (blueRem > 0) {
    drawPill('💙', '蓝BUFF', blueRem, 35, '#38bdf8', 'rgba(56, 189, 248, 0.88)');
  }
  if (redRem > 0) {
    drawPill('❤️', '红BUFF', redRem, 35, '#ef4444', 'rgba(239, 68, 68, 0.88)');
  }
  if (tyrantRem > 0) {
    drawPill('🐲', '烛龙', tyrantRem, 40, '#f59e0b', 'rgba(245, 158, 11, 0.88)');
  }
  if (overlordRem > 0) {
    drawPill('👑', '穷奇', overlordRem, 45, '#22d3ee', 'rgba(34, 211, 238, 0.88)');
  }
  if (recoverRem > 0) {
    drawPill('💚', '恢复', recoverRem, 3.5, '#4ade80', 'rgba(74, 222, 128, 0.85)');
  }
  if (woundRem > 0) {
    drawPill('🩸', '重伤', woundRem, 2.5, '#fb7185', 'rgba(251, 113, 133, 0.85)');
  }
  if (odRem > 0) {
    drawPill('🔥', '超载', odRem, MECHA_PICKUP_TYPES.overdrive.duration || 6.0, '#fb923c', 'rgba(249, 115, 22, 0.88)');
  }
  if (coolRem > 0) {
    drawPill('❄️', '散热', coolRem, MECHA_PICKUP_TYPES.coolant.duration || 5.0, '#eab308', 'rgba(234, 179, 8, 0.88)');
  }
  for (let i = 0; i < ACTIVE_SKILL_SPECS.length; i++) {
    const [id, key] = ACTIVE_SKILL_SPECS[i];
    const rem = localMech[key] || 0;
    const meta = SKILL_TYPES[id];
    if (!(rem > 0) || !meta) continue;
    drawPill(meta.icon, meta.name, rem, meta.duration || 6, meta.color, meta.glow);
  }
  ctx.restore();
}

const _bannerWidthCache = new Map();

export function drawBanner(ctx, banner, topBarClearance = 16, canvasW = CANVAS_W) {
  const fadeIn = Math.min(1, ((banner.maxLife || 2.6) - banner.life) * 6);
  const fadeOut = Math.min(1, banner.life * 2.2);
  const alpha = clamp(Math.min(fadeIn, fadeOut), 0, 1);
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '700 14px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let txtW = _bannerWidthCache.get(banner.text);
  if (txtW === undefined) {
    txtW = ctx.measureText(banner.text).width;
    if (_bannerWidthCache.size >= 64) _bannerWidthCache.clear();
    _bannerWidthCache.set(banner.text, txtW);
  }
  const w = Math.min(canvasW - 28, Math.max(220, txtW + 36));
  const x = canvasW * 0.5 - w * 0.5;
  const y = Math.max(84, Math.min(240, Math.round((topBarClearance || 76) + 18)));
  ctx.fillStyle = 'rgba(7, 16, 28, 0.88)';
  roundRectPath(ctx, x, y, w, 30, 15);
  ctx.fill();
  ctx.strokeStyle = banner.color || '#f0c05a';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = banner.color || '#f8fafc';
  ctx.fillText(banner.text, canvasW * 0.5, y + 15.5, w - 24);
  ctx.restore();
}

export function drawMultiplayerCanvasOverlay(ctx, world, mpView, canvasW = CANVAS_W, canvasH = CANVAS_H) {
  if (!mpView) return;
  if (mpView.phase === 'countdown') {
    ctx.save();
    ctx.fillStyle = '#07142188';
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.fillStyle = '#f0c05a';
    ctx.font = '700 88px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.max(1, Math.ceil(mpView.countdown || 1))), canvasW * 0.5, canvasH * 0.5 + 5);
    ctx.font = '20px system-ui';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('全军出击 · 准备交锋', canvasW * 0.5, canvasH * 0.5 + 55);
    ctx.restore();
  }
}

export function drawRespawnOverlay(ctx, localMech, elapsed = 0, canvasW = CANVAS_W, canvasH = CANVAS_H) {
  if (!localMech || !localMech.dead) return;
  const W = canvasW;
  const H = canvasH;
  const rem = Math.max(0, localMech.respawnTimer || 0);
  const maxT = Math.max(0.5, localMech.respawnMaxTimer || 6);
  const pct = Math.max(0, Math.min(1, 1 - rem / maxT));
  const isBlue = localMech.team === TEAM_BLUE;
  const accent = isBlue ? '#38bdf8' : '#f43f5e';
  const glow = isBlue ? 'rgba(56, 189, 248, 0.42)' : 'rgba(244, 63, 94, 0.42)';

  ctx.save();
  ctx.fillStyle = 'rgba(2, 6, 23, 0.44)';
  ctx.fillRect(0, 0, W, H);

  const db = localMech.deathBreakdown && localMech.deathBreakdown.total > 0 ? localMech.deathBreakdown : null;
  const cx = W * 0.5;
  const cy = H * 0.44;
  const cardW = Math.min(368, W - 40);
  const cardH = db ? 140 : 118;
  const x0 = cx - cardW * 0.5;
  const y0 = cy - cardH * 0.5;

  ctx.fillStyle = 'rgba(9, 16, 30, 0.90)';
  ctx.strokeStyle = glow;
  ctx.lineWidth = 1.6;
  roundRectPath(ctx, x0, y0, cardW, cardH, 16);
  ctx.fill();
  ctx.stroke();

  const ringX = x0 + 54;
  const ringY = db ? cy - 8 : cy;
  const ringR = 29;
  ctx.beginPath();
  ctx.arc(ringX, ringY, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(ringX, ringY, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * pct);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 18px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rem.toFixed(1), ringX, ringY + 1);

  const textTop = db ? cy - 28 : cy - 20;
  ctx.textAlign = 'left';
  ctx.fillStyle = accent;
  ctx.font = '800 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('核心毁损 · 泉水复生中', x0 + 98, textTop);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  const pulse = '.'.repeat(1 + Math.floor(elapsed * 2.5) % 3);
  const killerAttr = localMech.deathKillerName
    ? `遭 ${localMech.deathKillerName} 击败 · 泉水复生${pulse}`
    : `将在${isBlue ? '蓝方' : '红方'}泉水满血返场${pulse}`;
  ctx.fillText(killerAttr, x0 + 98, textTop + 25);

  const barX = x0 + 98;
  const barY = textTop + 45;
  const barW = cardW - 118;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
  roundRectPath(ctx, barX, barY, barW, 5, 3);
  ctx.fill();
  ctx.fillStyle = accent;
  roundRectPath(ctx, barX, barY, Math.max(4, barW * pct), 5, 3);
  ctx.fill();

  if (db) {
    const dbY = y0 + cardH - 30;
    const segW = cardW - 36;
    const segX = x0 + 18;
    const wBasic = Math.round((db.basicPct / 100) * segW);
    const wSkill = Math.round((db.skillPct / 100) * segW);
    const wEnv = Math.max(0, segW - wBasic - wSkill);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(segX, dbY, segW, 5);
    if (wBasic > 0) {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(segX, dbY, wBasic, 5);
    }
    if (wSkill > 0) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(segX + wBasic, dbY, wSkill, 5);
    }
    if (wEnv > 0) {
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(segX + wBasic + wSkill, dbY, wEnv, 5);
    }
    ctx.font = '600 10px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`承伤 ${db.total}:  普攻 ${db.basicPct}% · 技能 ${db.skillPct}% · 塔野 ${db.envPct}%`, segX, dbY + 15);
  }
  ctx.restore();
}

export function drawScreenVignette(ctx, world, localMech, sprites = null, canvasW = CANVAS_W, canvasH = CANVAS_H) {
  if (!localMech || world.state !== 'playing') return;
  const maxHp = localMech.maxHp || 170;
  const hpRatio = maxHp > 0 ? (localMech.hp ?? maxHp) / maxHp : 1;
  const lowHp = hpRatio > 0 && hpRatio <= 0.32;
  const hitFlash = Math.min(1, (localMech.hitFlashTimer || 0) / 0.24);
  const recovering = (localMech.recoverTimer || 0) > 0;
  if (!lowHp && hitFlash <= 0.02 && !recovering) return;

  const t = world.elapsed || 0;
  const useDanger = lowHp || hitFlash > 0.02;
  const pulse = 0.5 + 0.5 * Math.sin(t * (lowHp ? 7.5 : 4.2));
  const alpha = useDanger
    ? Math.max(lowHp ? (0.14 + pulse * 0.14) : 0, hitFlash * 0.22)
    : (0.07 + pulse * 0.06);
  const kind = useDanger ? 'lowhp' : 'recover';
  const sprite = sprites?.getVignetteCanvas?.(kind) || sprites?.getVignetteSprite?.(kind);

  ctx.save();
  if (sprite) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, 0, 0, canvasW, canvasH);
    ctx.restore();
    return;
  }

  const color = useDanger
    ? `rgba(244, 63, 94, ${alpha.toFixed(3)})`
    : `rgba(34, 197, 94, ${alpha.toFixed(3)})`;
  const grad = ctx.createRadialGradient(
    canvasW * 0.5,
    canvasH * 0.5,
    Math.min(canvasW, canvasH) * 0.36,
    canvasW * 0.5,
    canvasH * 0.5,
    Math.max(canvasW, canvasH) * 0.62
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(1, color);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvasW, canvasH);
  ctx.restore();
}
