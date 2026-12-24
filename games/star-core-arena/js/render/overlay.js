import {
  CANVAS_H,
  CANVAS_W,
  MECHA_PICKUP_TYPES,
  SKILL_TYPES,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { drawEdgeRadar, drawThumbZoneAlerts, drawCameraPeekBadge } from './edge-indicators.js';
import { drawMinimap } from './minimap.js';
import { roundRectPath } from './nameplate.js';

export { drawCameraPeekBadge, drawEdgeRadar, drawMinimap, drawThumbZoneAlerts };

const EFFECTS = [
  ['woundTimer', '重伤', 2.5, '#ff878b'],
  ['recoverTimer', '恢复', 3.5, '#63e793'],
  ...Object.values(SKILL_TYPES).map(meta => [meta.id + 'Timer', meta.name, meta.duration, meta.color]),
  ['overdriveTimer', '增伤', MECHA_PICKUP_TYPES.overdrive.duration, '#fb923c'],
  ['coolantTimer', '回气', MECHA_PICKUP_TYPES.coolant.duration, '#ecc553'],
  ['blueBuffTimer', '蓝灵', 35, '#59bff8'],
  ['redBuffTimer', '赤灵', 35, '#ff827d'],
  ['tyrantBuffTimer', '烛龙', 40, '#ffbd58'],
  ['overlordBuffTimer', '穷奇', 45, '#53ddea'],
];

// Use the space below the map, away from both the pilot and the skill pad.
export function drawActiveSkillsHUD(ctx, world, local, h, scale, map) {
  if (world.state !== 'playing' || !local || local.dead) return;
  const bottom = (map.y + map.h) / scale + 4;
  const rows = Math.max(2, Math.floor((h / scale - 126 - bottom) / 21));
  const width = Math.max(92, Math.min(116, map.w / scale));
  let count = 0;
  for (const [key, name, duration, color] of EFFECTS) {
    const rem = local[key];
    if (!(rem > 0)) continue;
    if (!count) {
      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(map.x / scale, bottom);
      ctx.font = '650 11px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
    }
    const x = Math.floor(count / rows) * (width + 3);
    const y = count++ % rows * 21;
    ctx.fillStyle = '#071822dc';
    roundRectPath(ctx, x, y, width, 19, 5);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(x + 4, y + 16, (width - 8) * clamp(rem / (duration || 6), 0, 1), 2);
    ctx.fillStyle = '#f0fcff';
    ctx.textAlign = 'left';
    const label = key === 'ghostTimer' ? '虚化'
      : key === 'shieldTimer' ? '护盾' : name;
    ctx.fillText(label, x + 5, y + 8, width - 43);
    ctx.textAlign = 'right';
    ctx.fillText(rem.toFixed(1) + 's', x + width - 5, y + 8);
  }
  if (count) ctx.restore();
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
  const w = Math.min(canvasW - 28, Math.max(122, txtW + 36));
  const x = canvasW * 0.5 - w * 0.5;
  const y = canvasW < 1000 ? topBarClearance + 2 : Math.max(84, topBarClearance + 18);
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
  const accent = '#38bdf8';
  const glow = 'rgba(56, 189, 248, 0.42)';

  ctx.save();
  ctx.fillStyle = 'rgba(2, 6, 23, 0.44)';
  ctx.fillRect(0, 0, W, H);

  const db = localMech.deathBreakdown && localMech.deathBreakdown.total > 0 ? localMech.deathBreakdown : null;
  const cx = W * 0.5;
  const cy = H * 0.44;
  const cardW = Math.min(368, W - 20);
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
  ctx.fillText('即将在泉水复生', x0 + 98, textTop);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  const cause = localMech.deathKillerName;
  const reason = localMech.deathReason || '';
  const tip = /守护塔|基地防御/.test(reason) ? '先让小兵进塔，再跟进。'
    : /泉水/.test(reason) ? '留在敌方泉水的金圈外。'
      : /反震/.test(reason) ? '等龟甲消退再贴近。'
        : db?.skillPct >= 50 ? '留意脚下的红圈。' : '和队友一同出发。';
  ctx.fillText(cause ? '被' + cause + '击败' : reason || '从己方泉水再出发', x0 + 98, textTop + 23, cardW - 105);
  if (db) {
    ctx.fillStyle = '#9edbd2';
    ctx.fillText(tip, x0 + 98, textTop + 45, cardW - 105);
  }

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
    ctx.font = '600 12px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#c2d4e5';
    ctx.fillText(`承伤 ${db.total} · 普攻 ${db.basicPct}% · 技能 ${db.skillPct}% · 塔野 ${db.envPct}%`, segX, dbY + 16, segW);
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
