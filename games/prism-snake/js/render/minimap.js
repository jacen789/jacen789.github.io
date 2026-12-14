import {
  ARENA_BUSHES,
  CANVAS_H,
  CANVAS_W,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  SKILL_TYPES,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { roundRectPath } from './entities.js';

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

function drawRadarMarker(ctx, wx, wy, camX, camY, zoom, strokeColor, fillColor, icon) {
  const sx = CANVAS_W * 0.5 + (wx - camX) * zoom;
  const sy = CANVAS_H * 0.5 + (wy - camY) * zoom;
  if (sx >= 18 && sx <= CANVAS_W - 18 && sy >= 18 && sy <= CANVAS_H - 18) return;

  const margin = 38;
  const cxScreen = CANVAS_W * 0.5;
  const cyScreen = CANVAS_H * 0.5;
  const dx = sx - cxScreen;
  const dy = sy - cyScreen;
  const halfW = cxScreen - margin;
  const halfH = cyScreen - margin;
  const scale = Math.min(halfW / Math.max(1, Math.abs(dx)), halfH / Math.max(1, Math.abs(dy)));
  const rx = cxScreen + dx * scale;
  const ry = cyScreen + dy * scale;
  const ang = Math.atan2(dy, dx);

  ctx.save();
  ctx.translate(rx, ry);

  ctx.save();
  ctx.rotate(ang);
  ctx.fillStyle = strokeColor;
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(13, -6);
  ctx.lineTo(15, 0);
  ctx.lineTo(13, 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = fillColor;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(icon, 0, 0.5);
  ctx.restore();
}

export function drawEdgeRadar(ctx, world, myTeam, camX, camY, zoom) {
  if (world.meteorEvent) {
    drawRadarMarker(ctx, world.meteorEvent.x, world.meteorEvent.y, camX, camY, zoom, 'rgba(253, 224, 71, 0.96)', 'rgba(113, 63, 18, 0.88)', '☄️');
  }
  // Keep screen edges clean: only show up to 2 nearest off-screen visible enemies
  const offEnemies = [];
  for (const sn of world.snakes || []) {
    if (sn.id === world.localSnakeId) continue;
    if (sn.team === myTeam) continue;
    if (world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
    const sx = CANVAS_W * 0.5 + (sn.x - camX) * zoom;
    const sy = CANVAS_H * 0.5 + (sn.y - camY) * zoom;
    if (sx >= 18 && sx <= CANVAS_W - 18 && sy >= 18 && sy <= CANVAS_H - 18) continue;
    const d2 = (sn.x - camX) ** 2 + (sn.y - camY) ** 2;
    offEnemies.push({ sn, d2 });
  }
  offEnemies.sort((a, b) => a.d2 - b.d2);
  const limit = Math.min(2, offEnemies.length);
  for (let i = 0; i < limit; i++) {
    const sn = offEnemies[i].sn;
    drawRadarMarker(ctx, sn.x, sn.y, camX, camY, zoom, 'rgba(244, 63, 94, 0.88)', 'rgba(76, 5, 25, 0.86)', '⚠');
  }
}

function paintMinimap(ctx, world, myTeam, camLeft, camTop, viewW, viewH, mmW, mmH) {
  const sx = mmW / WORLD_W;
  const sy = mmH / WORLD_H;

  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 22, 0.78)';
  roundRectPath(ctx, 0, 0, mmW, mmH, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(240, 192, 90, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  roundRectPath(ctx, 0, 0, mmW, mmH, 10);
  ctx.clip();

  // Subtle tactical crosshairs
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(mmW * 0.5, 16);
  ctx.lineTo(mmW * 0.5, mmH);
  ctx.moveTo(0, mmH * 0.5);
  ctx.lineTo(mmW, mmH * 0.5);
  ctx.stroke();

  const vx = Math.max(0, camLeft * sx);
  const vy = Math.max(0, camTop * sy);
  const vw = Math.min(mmW - vx, viewW * sx);
  const vh = Math.min(mmH - vy, viewH * sy);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.fillRect(vx, vy, vw, vh);
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.48)';
  ctx.lineWidth = 1;
  ctx.strokeRect(vx, vy, vw, vh);

  for (const ring of world.boostRings || []) {
    if ((ring.cd || 0) > 0) continue;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(ring.x * sx, ring.y * sy, 3.2, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (world.portals && world.portals.length === 2) {
    const [p0, p1] = world.portals;
    ctx.save();
    ctx.strokeStyle = 'rgba(240, 192, 90, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(p0.x * sx, p0.y * sy);
    ctx.lineTo(p1.x * sx, p1.y * sy);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of world.portals) {
      ctx.fillStyle = p.cd > 0 ? 'rgba(148, 163, 184, 0.45)' : p.color;
      ctx.beginPath();
      ctx.arc(p.x * sx, p.y * sy, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (world.meteorEvent) {
    const me = world.meteorEvent;
    const mp = 0.5 + 0.5 * Math.sin((world.elapsed || 0) * 14);
    ctx.fillStyle = `rgba(253, 224, 71, ${0.65 + mp * 0.35})`;
    ctx.beginPath();
    ctx.arc(me.x * sx, me.y * sy, 4.2 + mp * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const pe of world.pendingSpawns || []) {
    const isAlly = Number.isInteger(pe.team) ? pe.team === myTeam : false;
    const pSkin = HERO_ROSTER[(pe.heroIdx || 0) % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
    ctx.save();
    ctx.strokeStyle = isAlly ? 'rgba(56, 189, 248, 0.7)' : 'rgba(244, 63, 94, 0.7)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.arc(pe.x * sx, pe.y * sy, 5.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = pSkin.main;
    ctx.globalAlpha = 0.45;
    ctx.fill();
    ctx.restore();
  }

  for (const b of world.bushes || ARENA_BUSHES) {
    const br = Math.max(4.8, (b.r || 105) * sx);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
    ctx.beginPath();
    ctx.arc(b.x * sx, b.y * sy, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  let local = null;
  for (const sn of world.snakes || []) {
    if (sn.id === world.localSnakeId) {
      local = sn;
      continue;
    }
    const isAlly = sn.team === myTeam;
    if (!isAlly && world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
    const hSkin = sn.skin || HERO_ROSTER[sn.heroIdx ?? 0] || DEFAULT_HERO_SKIN;
    const hSkill = SKILL_TYPES[hSkin.skill || sn.ownSkill];
    const ex = sn.x * sx;
    const ey = sn.y * sy;
    const eAng = sn.angle || 0;
    ctx.strokeStyle = isAlly ? '#bae6fd' : '#fda4af';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex + Math.cos(eAng) * 10, ey + Math.sin(eAng) * 10);
    ctx.stroke();

    ctx.fillStyle = isAlly ? '#0ea5e9' : '#e11d48';
    ctx.beginPath();
    ctx.arc(ex, ey, sn.kind !== 'bot' ? 6.6 : 5.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isAlly ? '#bae6fd' : '#fecdd3';
    ctx.lineWidth = sn.kind !== 'bot' ? 2.2 : 1.8;
    ctx.stroke();
    if (hSkill?.icon) {
      ctx.font = '8.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hSkill.icon, ex, ey + 0.5);
    }
  }

  if (local) {
    const pulse = 0.5 + 0.5 * Math.sin((world.elapsed || 0) * 6);
    const px = local.x * sx;
    const py = local.y * sy;
    const selfSkin = local.skin || DEFAULT_HERO_SKIN;
    const selfSkill = SKILL_TYPES[selfSkin.skill || local.ownSkill];
    ctx.fillStyle = selfSkin.spineCore || 'rgba(125, 211, 252, 0.25)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, 21, local.angle - 0.36, local.angle + 0.36);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `rgba(240, 192, 90, ${0.32 + pulse * 0.26})`;
    ctx.beginPath();
    ctx.arc(px, py, 9.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = selfSkin.main;
    ctx.beginPath();
    ctx.arc(px, py, 6.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    if (selfSkill?.icon) {
      ctx.font = '9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(selfSkill.icon, px, py + 0.5);
    }
  }

  // Top legend header
  ctx.fillStyle = 'rgba(7, 12, 22, 0.84)';
  ctx.fillRect(0, 0, mmW, 16);
  ctx.font = '700 9px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fde047';
  ctx.fillText('★我', 7, 8);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('●友', 36, 8);
  ctx.fillStyle = '#fb7185';
  ctx.fillText('●敌', 64, 8);
  ctx.fillStyle = '#d4b26a';
  ctx.textAlign = 'right';
  ctx.fillText('战场地图', mmW - 7, 8);

  // Honor of Kings gold corner accents
  const tk = 9;
  ctx.strokeStyle = 'rgba(240, 192, 90, 0.88)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(1, tk); ctx.lineTo(1, 1); ctx.lineTo(tk, 1);
  ctx.moveTo(mmW - tk, 1); ctx.lineTo(mmW - 1, 1); ctx.lineTo(mmW - 1, tk);
  ctx.moveTo(1, mmH - tk); ctx.lineTo(1, mmH - 1); ctx.lineTo(tk, mmH - 1);
  ctx.moveTo(mmW - tk, mmH - 1); ctx.lineTo(mmW - 1, mmH - 1); ctx.lineTo(mmW - 1, mmH - tk);
  ctx.stroke();

  ctx.restore();
}

export function drawMinimap(ctx, rendererState, world, myTeam, camLeft, camTop, viewW, viewH, _topBarClearance = 16) {
  const mmW = 196;
  const mmH = 126;
  const mx = 14;
  const my = 12;
  rendererState.minimapRect.x = mx;
  rendererState.minimapRect.y = my;
  rendererState.minimapRect.w = mmW;
  rendererState.minimapRect.h = mmH;

  if (typeof document !== 'undefined' && document.createElement) {
    if (!rendererState.minimapCanvas) {
      const mc = document.createElement('canvas');
      mc.width = mmW * 2;
      mc.height = mmH * 2;
      rendererState.minimapCanvas = mc;
      rendererState.minimapCtx = mc.getContext('2d');
    }
    const mctx = rendererState.minimapCtx;
    if (mctx) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (rendererState.minimapLastMs < 0 || (now - rendererState.minimapLastMs) >= 80 || (world.elapsed || 0) < 0.1) {
        rendererState.minimapLastMs = now;
        mctx.setTransform(2, 0, 0, 2, 0, 0);
        mctx.clearRect(0, 0, mmW, mmH);
        paintMinimap(mctx, world, myTeam, camLeft, camTop, viewW, viewH, mmW, mmH);
      }
      ctx.drawImage(rendererState.minimapCanvas, mx, my, mmW, mmH);
      return;
    }
  }

  ctx.save();
  ctx.translate(mx, my);
  paintMinimap(ctx, world, myTeam, camLeft, camTop, viewW, viewH, mmW, mmH);
  ctx.restore();
}

export function drawActiveSkillsHUD(ctx, world, localSnake) {
  if (world.state !== 'playing' || !localSnake) return;
  let activeCount = 0;
  for (let i = 0; i < ACTIVE_SKILL_SPECS.length; i++) {
    const [, key] = ACTIVE_SKILL_SPECS[i];
    if ((localSnake[key] || 0) > 0) activeCount++;
  }
  const recoverRem = localSnake.recoverTimer || 0;
  if (recoverRem > 0) activeCount++;
  const woundRem = localSnake.woundTimer || 0;
  if (woundRem > 0) activeCount++;
  if (activeCount === 0) return;

  const pillW = 122;
  const pillH = 26;
  const gap = 8;
  const totalW = activeCount * pillW + (activeCount - 1) * gap;
  let x = Math.round(CANVAS_W * 0.5 - totalW * 0.5);
  const y = CANVAS_H - 178;

  ctx.save();
  const drawPill = (icon, name, rem, duration, color, glow) => {
    const ratio = clamp(rem / Math.max(0.5, duration || 6), 0, 1);
    ctx.fillStyle = 'rgba(7, 12, 22, 0.78)';
    roundRectPath(ctx, x, y, pillW, pillH, 8);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = glow || color;
    roundRectPath(ctx, x + 6, y + pillH - 4.5, (pillW - 12) * ratio, 2.8, 1.4);
    ctx.fill();

    ctx.font = '700 12px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${icon} ${name}`, x + 8, y + 11.5);

    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.fillText(`${rem.toFixed(1)}s`, x + pillW - 8, y + 11.5);
    x += pillW + gap;
  };

  if (recoverRem > 0) {
    drawPill('💚', '恢复', recoverRem, 3.5, '#4ade80', 'rgba(74, 222, 128, 0.85)');
  }
  if (woundRem > 0) {
    drawPill('💔', '重伤', woundRem, 2.5, '#e879f9', 'rgba(232, 121, 249, 0.85)');
  }
  for (let i = 0; i < ACTIVE_SKILL_SPECS.length; i++) {
    const [id, key] = ACTIVE_SKILL_SPECS[i];
    const rem = localSnake[key] || 0;
    const meta = SKILL_TYPES[id];
    if (!(rem > 0) || !meta) continue;
    drawPill(meta.icon, meta.name, rem, meta.duration || 6, meta.color, meta.glow);
  }
  ctx.restore();
}

const _bannerWidthCache = new Map();

export function drawBanner(ctx, banner) {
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
  const w = Math.max(220, txtW + 36);
  const x = CANVAS_W * 0.5 - w * 0.5;
  const y = 84;
  ctx.fillStyle = 'rgba(7, 16, 28, 0.88)';
  roundRectPath(ctx, x, y, w, 30, 15);
  ctx.fill();
  ctx.strokeStyle = banner.color || '#f0c05a';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = banner.color || '#f8fafc';
  ctx.fillText(banner.text, CANVAS_W * 0.5, y + 15.5);
  ctx.restore();
}

export function drawMultiplayerCanvasOverlay(ctx, world, mpView) {
  if (!mpView) return;
  if (mpView.phase === 'countdown') {
    ctx.save();
    ctx.fillStyle = '#07142188';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = '#f0c05a';
    ctx.font = '700 88px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.max(1, Math.ceil(mpView.countdown || 1))), 800, 455);
    ctx.font = '20px system-ui';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('全军出击 · 准备交锋', 800, 505);
    ctx.restore();
  }
}

export function drawScreenVignette(ctx, world, localSnake, sprites = null) {
  if (!localSnake || world.state !== 'playing') return;
  const maxHp = localSnake.maxHp || 170;
  const hpRatio = maxHp > 0 ? (localSnake.hp ?? maxHp) / maxHp : 1;
  const lowHp = hpRatio > 0 && hpRatio <= 0.32;
  const hitFlash = Math.min(1, (localSnake.hitFlashTimer || 0) / 0.24);
  const recovering = (localSnake.recoverTimer || 0) > 0;
  if (!lowHp && hitFlash <= 0.02 && !recovering) return;

  const t = world.elapsed || 0;
  const useDanger = lowHp || hitFlash > 0.02;
  const pulse = 0.5 + 0.5 * Math.sin(t * (lowHp ? 7.5 : 4.2));
  const alpha = useDanger
    ? Math.max(lowHp ? (0.14 + pulse * 0.14) : 0, hitFlash * 0.22)
    : (0.07 + pulse * 0.06);
  const sprite = sprites?.getVignetteSprite?.(useDanger ? 'lowhp' : 'recover');

  ctx.save();
  if (sprite) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, 0, 0, CANVAS_W, CANVAS_H);
    ctx.restore();
    return;
  }

  const color = useDanger
    ? `rgba(244, 63, 94, ${alpha.toFixed(3)})`
    : `rgba(34, 197, 94, ${alpha.toFixed(3)})`;
  const grad = ctx.createRadialGradient(
    CANVAS_W * 0.5,
    CANVAS_H * 0.5,
    Math.min(CANVAS_W, CANVAS_H) * 0.36,
    CANVAS_W * 0.5,
    CANVAS_H * 0.5,
    CANVAS_W * 0.62
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(1, color);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.restore();
}
