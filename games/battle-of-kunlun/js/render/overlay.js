import { GROUND_SCALE, RISE_SCALE, projectGround, teamPoint } from '../core/valley.js';
import { teamPalette } from '../core/roster.js';
import { halo } from './space.js';
import { CURTAIN, ease } from '../core/director.js';
import { damageSourceName } from '../core/death-recap.js';
import { activeEffect, OWN_EFFECTS, timeLeft } from '../core/combat-status.js';
import {
  BEAST_SPACING,
  CANVAS_H,
  CANVAS_W,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { drawEdgeRadar, drawThumbZoneAlerts } from './edge-indicators.js';
import { drawMinimap } from './minimap.js';
import { roundRectPath } from './nameplate.js';

export { drawEdgeRadar, drawMinimap, drawThumbZoneAlerts };

// Use the same logical rectangle to place the status panel and to keep
// nameplates clear of it. Reuse its effect list across frames.
export function layoutStatusPanel(panel, world, local, map, lowerEdge, scale) {
  const effects = panel.effects;
  effects.length = 0;
  if (!local || world.state !== 'playing' || world.practice?.exchange?.done) return null;
  panel.x = map.x;
  panel.y = map.y + map.h + 3 * scale;
  panel.scale = scale;
  panel.more = 0;
  if (local.dead) {
    panel.w = 204 * scale;
    if (map.right) panel.x = map.x + map.w - panel.w;
    const breakdown = local.deathBreakdown;
    panel.h = (breakdown?.sources?.length ? 92 : breakdown?.total > 0 ? 76 : 30) * scale;
    if (map.top != null && panel.y + panel.h > lowerEdge) {
      panel.x = map.right ? map.x - panel.w - 4 * scale : map.x + map.w + 4 * scale;
      panel.y = map.top;
    }
    return panel;
  }
  for (const effect of OWN_EFFECTS) {
    if (activeEffect(local, effect)) effects.push(effect);
  }
  if (!effects.length) return null;
  // Stepping into the river can start several clocks at once. Never
  // grow a row across the combat area. Show urgent effects first.
  const room = (lowerEdge - panel.y) / scale;
  panel.columnWidth = clamp(map.w / scale, 84, 116);
  panel.w = panel.columnWidth * scale;
  if (map.right) panel.x = map.x + map.w - panel.w;
  if (map.top != null && room < 16) {
    panel.x = map.right ? map.x - panel.w - 4 * scale : map.x + map.w + 4 * scale;
    panel.y = map.top + 25 * scale;
  }
  panel.rows = Math.min(effects.length, Math.max(1, Math.floor(room / 16)));
  panel.more = effects.length - panel.rows;
  panel.step = clamp(room / panel.rows, 16, 21);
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
  for (let i = 0; i < rows; i++) {
    const { key, name, duration, color } = effects[i];
    const rem = local[key];
    const x = 0;
    const y = i * step;
    const more = i === rows - 1 ? panel.more : 0;
    ctx.fillStyle = '#071822dc';
    roundRectPath(ctx, x, y, width, step - 2, 4);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(x + 4, y + step - 4, (width - 8) * clamp(rem / (duration || 6), 0, 1), 2);
    ctx.fillStyle = '#f0fcff';
    ctx.textAlign = 'left';
    ctx.fillText(name, x + 5, y + step / 2 - 2, width - (more ? 57 : 38));
    ctx.textAlign = 'right';
    ctx.fillText(timeLeft(rem) + 's', width - (more ? 25 : 5), y + step / 2 - 2);
    if (more) {
      ctx.fillStyle = '#f9d99b';
      ctx.fillText('+' + more, width - 4, y + step / 2 - 2);
    }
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

// A cause may arrive before the first full damage report.
// Keep the advice on that same line when there is no second row.
const FIELD_TIPS = [
  ['举父', '石出手再横移'],
  ['蛫', '拉开距离'],
  ['灌灌', '横移躲羽线'],
  ['烛龙', '横移躲火线'],
  ['狌狌', '走出红圈'],
  ['长右', '侧身躲水浪'],
  ['狸力', '横移躲拱击'],
  ['穷奇', '走出爪印'],
];

function respawnTip(reason, db) {
  if (/开明兽|木禾/.test(reason)) return '让蛫先入圈，再跟进';
  if (reason.includes('泉水')) return '留在敌方泉水的金圈外';
  if (reason.includes('反震')) return '等龟甲消退再贴近';
  return db.skillPct >= 50 ? '留意脚下的预警' : '和队友一同出发';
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
  const field = cause ? null : FIELD_TIPS.find(([name]) => reason.includes(name));
  const advice = field && (reason.includes('震荡波') ? '走出震地圈' : field[1]);
  const label = cause ? '被' + cause + '击败' : reason || '回到己方泉水';
  const compact = field && !(db?.total > 0);
  ctx.fillText(compact ? field[0] + ' · ' + advice : label, width - 8, 15, width - 98);
  if (!(db?.total > 0)) return;

  const tip = advice || respawnTip(reason, db);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText((db.sources?.length ? '6秒承伤 ' : '承伤 ') + db.total, width - 8, 34, 68);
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
  const parts = [];
  if (db.basicPct) parts.push('普攻' + db.basicPct + '%');
  if (db.skillPct) parts.push('技能' + db.skillPct + '%');
  if (db.envPct) parts.push((parts.length === 2 ? '兵/门/野' : '小兵/门/野怪') + db.envPct + '%');
  ctx.fillText(parts.join(' · '), 8, 63, barW);
  if (db.sources?.length) {
    ctx.fillStyle = '#ffe3a2';
    const rows = db.sources.map(s => damageSourceName(s.id) + ' ' + s.amount);
    ctx.fillText(rows.join(' · '), 8, 80, barW);
  }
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

// Deterministic flecks of grain, in view coordinates. No simulation
// particles, collision steps or RNG advance after the winning blow.
export function drawCurtain(ctx, end, view) {
  const { base, time } = end;
  const { team, camera, width, height } = view;
  const tree = teamPoint(base.x, base.y, team);
  const point = projectGround(tree.x, tree.y, 92, camera, width, height);
  const t = time - .46;
  ctx.save();
  ctx.translate(point.x, point.y);
  ctx.scale(camera.camZoom, camera.camZoom);
  if (t > 0) {
    const flash = Math.min(1, t * 5) * Math.max(0, 1 - t * .84);
    halo(ctx, 0, 0, 240, 198, '#ffc459', flash);
    halo(ctx, 0, 6, 28 + 45 * t, 238, '#fff1ae', flash);
    ctx.lineCap = 'round';
    for (let i = 0; i < 96; i++) {
      const age = t - i % 13 * .035;
      if (age <= 0) continue;
      const angle = i * 2.39996;
      const speed = 78 + i * 157 % 256;
      const vx = Math.sin(angle) * speed;
      const vy = Math.cos(angle) * speed * .66 - 141;
      const x = vx * age;
      const y = vy * age + age * age * 206;
      ctx.globalAlpha = Math.min(1, age * 12) * Math.max(0, 1 - age * .59);
      ctx.strokeStyle = i % 4 ? '#ffe3a0' : '#fff9e7';
      ctx.lineWidth = 1 + i % 3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - vx * .024, y - (vy + 412 * age) * .024);
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.save();
  ctx.fillStyle = '#030914';
  ctx.globalAlpha = ease(Math.max(0, (time - 1.12) / (CURTAIN - 1.12))) * .86;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

// One reusable ink plate, painted at the change of chapter. Its feathered
// edges stop short of the centre, even on the narrow landscape layout.
let inscription;
let lastLine;
let brush;
function writePlate(line) {
  if (!inscription) {
    inscription = document.createElement('canvas');
    inscription.width = 166;
    inscription.height = 960;
  }
  const c = inscription.getContext('2d');
  const paper = typeof getComputedStyle === 'function' && getComputedStyle(document.documentElement).getPropertyValue('--story-font');
  c.clearRect(0, 0, 166, 800);
  const length = line.length * 84 + 154;
  const wash = c.createLinearGradient(0, 0, 0, length);
  wash.addColorStop(0, '#04191d00');
  wash.addColorStop(.15, '#04191dc9');
  wash.addColorStop(.76, '#04191da6');
  wash.addColorStop(1, '#04191d00');
  c.fillStyle = wash;
  for (let i = 0; i < 26; i++) {
    const y = 17 * Math.sin(i * 2.3);
    c.fillRect(23 + i * 4.6, y, 4.9, length - y);
  }
  c.fillStyle = '#fad899a8';
  c.fillRect(149, 53, 2, length - 148);
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.fillStyle = '#fff0c9';
  c.shadowColor = '#081a22';
  c.shadowBlur = 6;
  c.shadowOffsetY = 2;
  c.font = '600 73px ' + (paper || 'serif');
  let y = 89;
  for (const ch of line) {
    if (ch === '·') {
      c.fillStyle = '#efc882';
      c.fillRect(78, y - 24, 7, 7);
      c.fillStyle = '#fff0c9';
      y += 39;
    } else {
      c.fillText(ch, 81, y);
      y += 84;
    }
  }
  c.shadowBlur = c.shadowOffsetY = 0;
  c.save();
  c.translate(81, y + 6);
  c.rotate(-.054);
  c.fillStyle = '#b73522';
  c.fillRect(-32, -33, 64, 66);
  c.lineWidth = 2;
  c.strokeStyle = '#ffdcaa';
  c.strokeRect(-28, -29, 56, 58);
  c.fillStyle = '#fff1cc';
  c.font = 'bold 23px ' + (paper || 'serif');
  c.fillText('山', 0, -11);
  c.fillText('海', 0, 12);
  c.restore();
  brush = y + 75;
  lastLine = line;
}

// Use the already projected cast, never the match roster. A seal stays
// legible at one HP and the rail follows the stance, not wing beats.
export function drawDirectorHealth(ctx, view) {
  const { camX, camY, camZoom } = view.camera;
  const css = view.cssScale / camZoom;
  const width = view.width * css, height = view.height * css;
  const matte = clamp(height * .09, 24, 110);
  const size = clamp(height / 580, 1, 1.35);
  const span = clamp(Math.round(BEAST_SPACING * .82 * view.cssScale / size), 16, 44);
  ctx.save();
  ctx.scale(size / css, size / css);
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const actor of view.heroes) {
    const m = actor.target;
    const x = width / 2 + (m.x - camX) * view.cssScale;
    const y = height / 2 + ((m.y - camY) * GROUND_SCALE -
      (actor.nameHeight ?? actor.height) * RISE_SCALE) * view.cssScale;
    if (x < 0 || x > width || y < matte || y - 42 * actor.size * view.cssScale > height - matte) continue;
    const mid = Math.round(x / size);
    const left = mid - Math.round(span / 2);
    const top = Math.round(Math.max(matte + 15 * size, y - 57 * actor.size * view.cssScale - 6 * size) / size);
    const ink = teamPalette(m.team, view.team, view.highContrast);
    const hp = clamp(m.hp / m.maxHp, 0, 1);
    ctx.fillStyle = '#081522';
    ctx.fillRect(mid - 8, top - 14, 16, 14);
    ctx.fillRect(left - 1, top, span + 2, 6);
    ctx.fillStyle = ink.dark;
    ctx.fillRect(mid - 7, top - 13, 14, 13);
    ctx.fillStyle = ink.color;
    if (hp > 0) ctx.fillRect(left, top + 1, Math.max(2, span * hp), 4);
    ctx.fillStyle = '#fff';
    ctx.fillText(m.team === view.team ? '蓝' : '红', mid, top - 6);
  }
  ctx.restore();
}

export function drawInscription(ctx, view, line, age, duration) {
  if (!line || age < 0 || age >= duration || typeof document === 'undefined') return;
  if (lastLine !== line) writePlate(line);
  const reveal = view.reduced ? 1 : Math.min(1, age / .9, (duration - age) / .38);
  const scale = Math.min(view.height * .56 / brush, view.height / 865, view.width * .074 / 166);
  const w = 166 * scale, h = brush * scale;
  ctx.save();
  ctx.globalAlpha = reveal * reveal * (3 - 2 * reveal);
  ctx.drawImage(inscription, 0, 0, 166, brush, view.width * .078, (view.height - h) * .48, w, h);
  ctx.restore();
}
