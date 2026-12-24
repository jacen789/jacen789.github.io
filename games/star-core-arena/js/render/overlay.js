import {
  CANVAS_H,
  CANVAS_W,
  MECHA_PICKUP_TYPES,
  SKILL_TYPES,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { drawEdgeRadar, drawThumbZoneAlerts } from './edge-indicators.js';
import { drawMinimap } from './minimap.js';
import { roundRectPath } from './nameplate.js';

export { drawEdgeRadar, drawMinimap, drawThumbZoneAlerts };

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

// Use the same logical rectangle to place the status panel and to keep
// nameplates clear of it. Reuse its effect list across frames.
export function layoutStatusPanel(panel, world, local, map, lowerEdge, scale) {
  const effects = panel.effects;
  effects.length = 0;
  if (!local || world.state !== 'playing') return null;
  panel.x = map.x;
  panel.y = map.y + map.h + 4 * scale;
  panel.scale = scale;
  if (local.dead) {
    panel.w = 204 * scale;
    panel.h = (local.deathBreakdown?.total > 0 ? 76 : 30) * scale;
    return panel;
  }
  for (const effect of EFFECTS) {
    if (local[effect[0]] > 0) effects.push(effect);
  }
  if (!effects.length) return null;
  // Tighten row spacing before starting another column towards the lane.
  const room = (lowerEdge - panel.y) / scale - 4;
  panel.rows = Math.min(effects.length, Math.max(1, Math.floor(room / 16)));
  panel.step = clamp(room / panel.rows, 16, 21);
  panel.columnWidth = clamp(map.w / scale, 84, 116);
  const columns = Math.ceil(effects.length / panel.rows);
  panel.w = (columns * (panel.columnWidth + 3) - 3) * scale;
  panel.h = panel.rows * panel.step * scale;
  return panel;
}

export function drawStatusPanel(ctx, local, panel) {
  if (!panel) return;
  const { scale, effects, columnWidth: width, rows, step } = panel;
  ctx.save();
  ctx.translate(panel.x, panel.y);
  ctx.scale(scale, scale);
  ctx.textBaseline = 'middle';
  if (local.dead) {
    drawRespawnOverlay(ctx, local, panel.w / scale, panel.h / scale);
    ctx.restore();
    return;
  }
  ctx.font = '650 11px system-ui, sans-serif';
  for (let i = 0; i < effects.length; i++) {
    const [key, name, duration, color] = effects[i];
    const rem = local[key];
    const x = Math.floor(i / rows) * (width + 3);
    const y = i % rows * step;
    ctx.fillStyle = '#071822dc';
    roundRectPath(ctx, x, y, width, step - 2, 4);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(x + 4, y + step - 4, (width - 8) * clamp(rem / (duration || 6), 0, 1), 2);
    ctx.fillStyle = '#f0fcff';
    ctx.textAlign = 'left';
    const label = key === 'ghostTimer' ? '虚化' : key === 'shieldTimer' ? '护盾' : name;
    ctx.fillText(label, x + 5, y + step / 2 - 2, width - 38);
    ctx.textAlign = 'right';
    ctx.fillText((rem >= 10 ? Math.ceil(rem) : rem.toFixed(1)) + 's', x + width - 5, y + step / 2 - 2);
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
  ctx.font = '650 11.5px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let txtW = _bannerWidthCache.get(banner.text);
  if (txtW === undefined) {
    txtW = ctx.measureText(banner.text).width;
    if (_bannerWidthCache.size >= 64) _bannerWidthCache.clear();
    _bannerWidthCache.set(banner.text, txtW);
  }
  const w = Math.min(canvasW, txtW + 16);
  const x = (canvasW - w) / 2;
  // A full-width canvas has no measured score slot to provide a gutter.
  const y = topBarClearance + (canvasW >= 1000 ? 18 : 0);
  ctx.fillStyle = '#071b24e8';
  roundRectPath(ctx, x, y, w, 22, 7);
  ctx.fill();
  ctx.fillStyle = banner.color || '#f8fafc';
  ctx.fillText(banner.text, canvasW / 2, y + 11, w - 12);
  ctx.restore();
}

const peekHint = { text: '侦察中 · 松手回位', color: '#b7ebff', life: 1 };

export function drawCameraPeekBadge(ctx, world, top, width) {
  if (world?._camPeek?.active) drawBanner(ctx, peekHint, top, width);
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

function drawRespawnOverlay(ctx, local, width, height) {
  const db = local.deathBreakdown;
  const cause = local.deathKillerName;
  const reason = local.deathReason || '';
  const rem = Math.max(0, local.respawnTimer || 0);
  ctx.fillStyle = '#081a28ee';
  roundRectPath(ctx, 0, 0, width, height, 8);
  ctx.fill();
  ctx.fillStyle = '#8edfff';
  ctx.font = '750 13px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(rem.toFixed(1) + ' 秒后复生', 8, 15);
  ctx.fillStyle = '#f5f9fe';
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(cause ? '被' + cause + '击败' : reason || '回到己方泉水', width - 8, 15, width - 98);
  if (!(db?.total > 0)) return;

  const tip = /守护塔|基地防御/.test(reason) ? '等小兵进塔再跟进'
    : /泉水/.test(reason) ? '留在敌方泉水的金圈外'
      : /反震/.test(reason) ? '等龟甲消退再贴近'
        : db.skillPct >= 50 ? '留意脚下的红圈' : '和队友一同出发';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('承伤 ' + db.total, width - 8, 34);
  ctx.fillStyle = '#9edbd2';
  ctx.textAlign = 'left';
  ctx.fillText(tip, 8, 34, width - 78);

  const barW = width - 16;
  const basic = Math.round(db.basicPct * barW / 100);
  const skill = Math.round(db.skillPct * barW / 100);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(8, 47, basic, 4);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(8 + basic, 47, skill, 4);
  ctx.fillStyle = '#fb7185';
  ctx.fillRect(8 + basic + skill, 47, Math.max(0, barW - basic - skill), 4);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(`普攻 ${db.basicPct}% · 技能 ${db.skillPct}% · 塔野 ${db.envPct}%`, 8, 63, barW);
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
