import {
  DEFAULT_HERO_SKIN,
  ENEMY_ABILITY_TIMING,
  HERO_ROSTER,
  SKILL_CONFIG,
  SKILL_TYPES,
  SNAKE_BASE_SPEED,
  TILE,
} from '../core/constants.js';
import { getLengthTier } from '../core/roster.js';
import { drawMechaRoleChassis } from './sprites.js';

const _textWidthCache = new Map();

function _measureTextWidth(ctx, font, text) {
  const key = `${font}\0${text}`;
  let w = _textWidthCache.get(key);
  if (w !== undefined) return w;
  ctx.font = font;
  w = ctx.measureText(text).width;
  if (_textWidthCache.size >= 256) _textWidthCache.clear();
  _textWidthCache.set(key, w);
  return w;
}

export function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function strokeSmoothSpine(ctx, headX, headY, bodyPts) {
  if (!bodyPts || bodyPts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(headX, headY);
  if (bodyPts.length === 1) {
    ctx.lineTo(bodyPts[0].x, bodyPts[0].y);
  } else {
    ctx.lineTo((headX + bodyPts[0].x) * 0.5, (headY + bodyPts[0].y) * 0.5);
    for (let i = 0; i < bodyPts.length - 1; i++) {
      const mx = (bodyPts[i].x + bodyPts[i + 1].x) * 0.5;
      const my = (bodyPts[i].y + bodyPts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(bodyPts[i].x, bodyPts[i].y, mx, my);
    }
    const last = bodyPts[bodyPts.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
}

function drawTierWings(ctx, scale, majorTier, heroSkin, elapsed) {
  if (majorTier <= 1) return;
  const r = 24 * scale;
  const col = majorTier >= 5 ? '#fde047' : (heroSkin.light || '#7dd3fc');
  const main = majorTier >= 5 ? '#f59e0b' : (heroSkin.main || '#38bdf8');

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Tier 2+: Sleek rear floating energy shoulder fins
  const finAlpha = majorTier >= 4 ? 0.82 : 0.62;
  ctx.fillStyle = main;
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.4;
  ctx.globalAlpha = finAlpha;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.58, dir * r * 0.56);
    ctx.lineTo(-r * (1.28 + (majorTier - 2) * 0.08), dir * r * (1.06 + (majorTier - 2) * 0.06));
    ctx.lineTo(-r * 1.04, dir * r * 0.46);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Tier 3+: Rear stabilizer halo arc
  if (majorTier >= 3) {
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(-r * 0.12, 0, r * 1.24, Math.PI * 0.68, Math.PI * 1.32);
    ctx.stroke();
  }

  // Tier 4+: Floating orbiting prism funnels
  if (majorTier >= 4) {
    const funnelCount = majorTier >= 5 ? 4 : 2;
    const fDist = r * 1.46;
    const bob = Math.sin(elapsed * 4.2) * 2.2;
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = col;
    for (let i = 0; i < funnelCount; i++) {
      const a = Math.PI + (i - (funnelCount - 1) * 0.5) * 0.46;
      const fx = Math.cos(a) * fDist;
      const fy = Math.sin(a) * fDist + (i % 2 === 0 ? bob : -bob);
      ctx.beginPath();
      ctx.moveTo(fx + 5.5, fy);
      ctx.lineTo(fx, fy - 3.2);
      ctx.lineTo(fx - 5.5, fy);
      ctx.lineTo(fx, fy + 3.2);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Tier 5: Subtle sovereign golden outer crown ring
  if (majorTier >= 5) {
    ctx.globalAlpha = 0.42;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([7, 7]);
    ctx.lineDashOffset = -elapsed * 22;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore();
}

export function drawHead(ctx, cx, cy, scale, angle, skin, heroAccent = null, sprites = null, relation = 'self') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  const headSkin = heroAccent || skin || DEFAULT_HERO_SKIN;
  const cached = sprites?.getHeadSprite?.(headSkin, relation);
  if (cached) {
    const half = 64 * scale;
    ctx.drawImage(cached, -half, -half, half * 2, half * 2);
    ctx.restore();
    return;
  }
  const teamRim = relation === 'self' ? '#fde047' : relation === 'ally' ? '#38bdf8' : '#f43f5e';
  drawMechaRoleChassis(ctx, 24 * scale, headSkin, teamRim);
  ctx.restore();
}

export function drawNameplate(ctx, x, y, opts) {
  ctx.save();
  const {
    relation = 'ally',
    aiAuto = false,
    name = '',
    level = 1,
    hp = null,
    maxHp = null,
    attackCombo = 0,
    unit = null,
  } = opts || {};
  const hasHp = Number.isFinite(hp) && Number.isFinite(maxHp) && maxHp > 0;
  const barW = relation === 'self' ? 58 : 50;
  const barH = relation === 'self' ? 6.5 : 5.5;
  const barX = x - barW * 0.5;
  const barY = y - 38;

  if (name) {
    const labelTxt = `${aiAuto ? 'AI·' : ''}${name}`;
    const nameFont = relation === 'self' ? '700 11px system-ui, sans-serif' : '600 10px system-ui, sans-serif';
    ctx.font = nameFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(5, 8, 16, 0.85)';
    ctx.strokeText(labelTxt, x, barY - 3);
    ctx.fillStyle = relation === 'self' ? '#fef08a' : relation === 'ally' ? '#e0f2fe' : '#ffe4e6';
    ctx.fillText(labelTxt, x, barY - 3);
  }

  if (hasHp) {
    const ratio = Math.max(0, Math.min(1, hp / maxHp));
    let trailRatio = ratio;
    if (unit) {
      const prevTrail = Number.isFinite(unit._trailHp) ? unit._trailHp : hp;
      const nextTrail = prevTrail > hp ? Math.max(hp, prevTrail - (prevTrail - hp) * 0.14 - maxHp * 0.008) : hp;
      unit._trailHp = nextTrail;
      trailRatio = Math.max(ratio, Math.min(1, nextTrail / maxHp));
    }

    ctx.fillStyle = 'rgba(6, 10, 20, 0.88)';
    roundRectPath(ctx, barX, barY, barW, barH, 3);
    ctx.fill();

    if (trailRatio > ratio + 0.01) {
      const trailW = Math.max(2.5, (barW - 2) * trailRatio);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.65)';
      roundRectPath(ctx, barX + 1, barY + 1, trailW, barH - 2, 2);
      ctx.fill();
    }

    if (ratio > 0.01) {
      const fillW = Math.max(2.5, (barW - 2) * ratio);
      ctx.fillStyle = ratio <= 0.28
        ? '#fb7185'
        : relation === 'self'
          ? '#4ade80'
          : relation === 'ally'
            ? '#38bdf8'
            : '#f43f5e';
      roundRectPath(ctx, barX + 1, barY + 1, fillW, barH - 2, 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(6, 10, 20, 0.55)';
    for (let tickHp = 50; tickHp < maxHp; tickHp += 50) {
      const tx = barX + (tickHp / maxHp) * barW;
      ctx.fillRect(tx, barY + 1, 1, barH - 2);
    }

    ctx.strokeStyle = relation === 'self'
      ? 'rgba(253, 224, 71, 0.72)'
      : relation === 'enemy'
        ? 'rgba(253, 164, 175, 0.62)'
        : 'rgba(125, 211, 252, 0.48)';
    ctx.lineWidth = 0.9;
    roundRectPath(ctx, barX, barY, barW, barH, 3);
    ctx.stroke();

    const lvR = 7.2;
    const lvX = barX - lvR - 2;
    const lvY = barY + barH * 0.5;
    ctx.fillStyle = relation === 'self' ? '#ca8a04' : relation === 'ally' ? '#0284c7' : '#be123c';
    ctx.beginPath();
    ctx.arc(lvX, lvY, lvR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = '800 8.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(level), lvX, lvY + 0.5);

    if (relation === 'self' && attackCombo > 0) {
      const pipGap = 3;
      const pipW = (barW - pipGap * 2) / 3;
      const pipY = barY + barH + 2.5;
      for (let p = 0; p < 3; p++) {
        const px = barX + p * (pipW + pipGap);
        const lit = p < attackCombo;
        const ready = attackCombo >= 2;
        ctx.fillStyle = lit
          ? (ready ? '#fde047' : '#38bdf8')
          : 'rgba(148, 163, 184, 0.28)';
        roundRectPath(ctx, px, pipY, pipW, 2.8, 1.4);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

export function drawBotAbilityBadge(ctx, snake, elapsed, isAlly) {
  const skill = SKILL_TYPES[snake.ownSkill];
  if (!skill) return;
  const repeatPulseWarning = snake.ownSkill === 'pulse' && snake.pulseTimer >= snake.pulseCd && snake.pulseCd > 0 && snake.pulseCd <= ENEMY_ABILITY_TIMING.windup;
  const warningTime = snake.abilityWindup > 0 ? snake.abilityWindup : repeatPulseWarning ? snake.pulseCd : 0;
  // Only show during active danger windup to keep the battlefield clutter-free
  if (warningTime <= 0) return;

  const totalLen = Math.max(snake.powerLen || 0, (snake.body ? snake.body.length : 0) + 1);
  const tier = getLengthTier(totalLen);
  const progress = 1 - warningTime / ENEMY_ABILITY_TIMING.windup;

  ctx.save();
  ctx.translate(snake.x, snake.y);
  const baseRadius = snake.ownSkill === 'pulse' ? SKILL_CONFIG.pulseRadius : snake.ownSkill === 'frost' ? SKILL_CONFIG.frostRadius : 0;
  const radius = baseRadius ? Math.round(baseRadius * tier.scale) : 0;
  if (radius) {
    ctx.save();
    ctx.strokeStyle = isAlly ? 'rgba(56, 189, 248, 0.35)' : 'rgba(244, 63, 94, 0.72)';
    ctx.globalAlpha = 0.25 + 0.1 * Math.sin(elapsed * 12);
    ctx.lineWidth = isAlly ? 1.5 : 2.0;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = isAlly ? '#7dd3fc' : '#fb7185';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, 32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  ctx.stroke();

  const text = `${isAlly ? '' : '⚠ '}${skill.icon}${warningTime.toFixed(1)}s`;
  const badgeFont = '700 10.5px system-ui, sans-serif';
  const width = _measureTextWidth(ctx, badgeFont, text) + 12;
  ctx.font = badgeFont;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isAlly ? 'rgba(8, 30, 52, 0.85)' : 'rgba(76, 5, 25, 0.92)';
  roundRectPath(ctx, -width * 0.5, -62, width, 16, 8);
  ctx.fill();
  ctx.fillStyle = isAlly ? '#bae6fd' : '#ffe4e6';
  ctx.fillText(text, 0, -54);
  ctx.restore();
}

export function drawSnake(ctx, snake, relation, world, sprites, viewState) {
  if (!snake || snake.dead) return;
  const headPx = snake.x;
  const headPy = snake.y;
  if (!viewState.inView(headPx, headPy, 130)) return;

  const heroSkin = snake.skin || HERO_ROSTER[snake.heroIdx ?? 4] || DEFAULT_HERO_SKIN;
  const teamSkin = sprites.getRelationPalette(heroSkin, relation);
  const isSelf = relation === 'self';
  const isAlly = relation === 'ally';
  const elapsed = world.elapsed || 0;
  const playing = world.state === 'playing';

  const isGhost = (snake.ghostTimer || 0) > 0;
  const isSpawn = (snake.spawnProtectTimer || 0) > 0;
  const intangRem = Math.max(snake.ghostTimer || 0, snake.spawnProtectTimer || 0);
  const phaseEnding = intangRem > 0 && intangRem <= 0.5;
  const isHasted = Boolean((snake.ringBoostTimer || 0) > 0 || (snake.frenzyTimer || 0) > 0 || (snake.hasteTimer || 0) > 0);
  const totalLen = Math.max(snake.powerLen || 0, (snake.body?.length || 0) + 1, snake.netLen || 0);
  const tier = getLengthTier(totalLen);
  const majorTier = tier.majorTier || 1;
  const heroScale = 1 + (majorTier - 1) * 0.045;

  const oppTeam = 1 - (Number.isInteger(snake.team) ? snake.team : 0);
  const inBush = Boolean(
    world.isSnakeStealthedFrom
      ? world.isSnakeStealthedFrom(snake, oppTeam)
      : (world.isSnakeInBush?.(snake) && !((snake.combatDelay || 0) >= 1.5))
  );

  ctx.save();
  if (isGhost || isSpawn || snake.pulsePlayerSafe) {
    ctx.globalAlpha = phaseEnding
      ? 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed * 34))
      : (isSpawn ? 0.68 : 0.52);
  } else if (inBush) {
    ctx.globalAlpha = 0.52;
  } else if (isAlly) {
    ctx.globalAlpha = 0.92;
  }

  // 1. Clean Ground Layer: soft drop shadow + crisp Team Tactical Ring
  const ringR = 23 * heroScale;
  ctx.fillStyle = 'rgba(2, 6, 16, 0.42)';
  ctx.beginPath();
  ctx.arc(headPx, headPy + 4, ringR * 0.95, 0, Math.PI * 2);
  ctx.fill();

  const teamStroke = isSelf ? '#fde047' : isAlly ? '#38bdf8' : '#f43f5e';
  ctx.fillStyle = isSelf
    ? 'rgba(250, 204, 21, 0.08)'
    : isAlly
      ? 'rgba(56, 189, 248, 0.06)'
      : 'rgba(244, 63, 94, 0.09)';
  ctx.beginPath();
  ctx.arc(headPx, headPy, ringR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = teamStroke;
  ctx.lineWidth = isSelf ? 2.4 : isAlly ? 1.8 : 2.3;
  ctx.beginPath();
  ctx.arc(headPx, headPy, ringR, 0, Math.PI * 2);
  ctx.stroke();

  // Empowered 3rd basic-attack ready golden pulse on ground ring
  if (isSelf && (snake.attackCombo || 0) >= 2 && playing) {
    const ep = 0.5 + 0.5 * Math.sin(elapsed * 14);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(253, 224, 71, ${0.45 + ep * 0.4})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(headPx, headPy, ringR + 4.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Large-Area Active Skill Domains (kept low-fill so arena stays clean)
  if ((snake.greedTimer || 0) > 0 && playing) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 8);
    const auraR = tier.greedAuraRadius || Math.round((SKILL_CONFIG.greedAuraRadius || 300) * tier.scale);
    ctx.save();
    ctx.fillStyle = `rgba(250, 204, 21, ${0.035 + pulse * 0.02})`;
    ctx.beginPath();
    ctx.arc(headPx, headPy, auraR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(250, 204, 21, ${0.28 + pulse * 0.18})`;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([14, 10]);
    ctx.lineDashOffset = -elapsed * 42;
    ctx.beginPath();
    ctx.arc(headPx, headPy, auraR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if ((snake.frostTimer || 0) > 0 && playing) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5);
    const fRadius = Math.round((SKILL_CONFIG.frostRadius || 255) * tier.scale);
    const friendlyFrost = isSelf || isAlly;
    ctx.save();
    ctx.fillStyle = friendlyFrost
      ? `rgba(56, 189, 248, ${0.04 + pulse * 0.02})`
      : `rgba(244, 63, 94, ${0.055 + pulse * 0.025})`;
    ctx.beginPath();
    ctx.arc(headPx, headPy, fRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = friendlyFrost ? 'rgba(125, 211, 252, 0.42)' : 'rgba(244, 63, 94, 0.56)';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([12, 9]);
    ctx.lineDashOffset = elapsed * 32;
    ctx.beginPath();
    ctx.arc(headPx, headPy, fRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 3. Compact Hero Mecha Body + Short Thruster Wake + Tier Rank Wings
  const visualAngle = (snake.attackAnimTimer || 0) > 0 && Number.isFinite(snake.attackAimAngle)
    ? snake.attackAimAngle
    : (snake.angle || 0);

  // Clean short twin ion thruster jet (scales with movement speed, dims when stationary)
  if (playing) {
    ctx.save();
    ctx.translate(headPx, headPy);
    ctx.rotate(snake.angle || 0);
    const moveRatio = Math.min(1, Math.max(0, (snake.lastSpeed || 0) / SNAKE_BASE_SPEED));
    const jetLen = (moveRatio > 0.05
      ? (isHasted ? 24 : 13) * (0.35 + 0.65 * moveRatio)
      : 3.5) * heroScale;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = isHasted ? '#fde047' : (heroSkin.light || '#7dd3fc');
    ctx.globalAlpha = moveRatio > 0.05
      ? (isHasted ? 0.72 : 0.36) * (0.45 + 0.55 * moveRatio)
      : 0.22;
    ctx.lineWidth = moveRatio > 0.05 ? (isHasted ? 3.2 : 2.0) : 1.5;
    ctx.lineCap = 'round';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-16 * heroScale, dir * 6.5 * heroScale);
      ctx.lineTo(-16 * heroScale - jetLen, dir * 6.5 * heroScale);
      ctx.stroke();
    }
    // Crisp forward direction pip on self tactical ring
    if (isSelf) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(ringR + 7, 0);
      ctx.lineTo(ringR + 1, -4.5);
      ctx.lineTo(ringR + 1, 4.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Tier progression floating wings/funnels (tiers 2..5)
  if (majorTier > 1) {
    ctx.save();
    ctx.translate(headPx, headPy);
    ctx.rotate(visualAngle);
    drawTierWings(ctx, heroScale, majorTier, heroSkin, elapsed);
    ctx.restore();
  }

  // Draw the crisp pre-baked Role Mecha Sprite (with slight kickback during AA)
  const recoil = (snake.attackAnimTimer || 0) > 0 ? -Math.sin((snake.attackAnimTimer / 0.16) * Math.PI) * 3.5 : 0;
  const drawX = headPx + Math.cos(visualAngle) * recoil;
  const drawY = headPy + Math.sin(visualAngle) * recoil;
  drawHead(ctx, drawX, drawY, heroScale, visualAngle, teamSkin, heroSkin, sprites, relation);

  // Spellblade weapon-charge golden arc
  if ((snake.spellbladeTimer || 0) > 0 && playing) {
    const sbPulse = 0.5 + 0.5 * Math.sin(elapsed * 16);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(drawX, drawY);
    ctx.rotate(visualAngle);
    ctx.strokeStyle = `rgba(253, 224, 71, ${(0.58 + sbPulse * 0.36).toFixed(2)})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, 23 * heroScale, -0.82, 0.82);
    ctx.stroke();
    ctx.restore();
  }

  // High-streak Bounty Crown halo (>=3 kills without dying)
  if ((snake.streak || 0) >= 3 && playing) {
    const crR = 26 * heroScale;
    ctx.save();
    ctx.translate(headPx, headPy - crR - 8);
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#09101f';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6, 3);
    ctx.lineTo(-7, -3);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(0, -5);
    ctx.lineTo(2.5, 0);
    ctx.lineTo(7, -3);
    ctx.lineTo(6, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 4. Clean Active Buff Visuals (minimal, crisp, never stacked mud)
  if ((snake.shieldTimer || 0) > 0 && playing) {
    const sR = 28 * heroScale;
    const charges = Math.max(1, Math.min(3, snake.shieldCharges || 1));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.82)';
    ctx.lineWidth = 2.4;
    ctx.save();
    ctx.translate(headPx, headPy);
    ctx.rotate(elapsed * 1.4);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI * 2 * k) / 6;
      const px = Math.cos(a) * sR;
      const py = Math.sin(a) * sR;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    for (let c = 0; c < charges; c++) {
      const a = -elapsed * 2.8 + (Math.PI * 2 * c) / charges;
      ctx.beginPath();
      ctx.arc(headPx, headPy, sR + 5, a - 0.3, a + 0.3);
      ctx.stroke();
    }
    ctx.restore();
  }

  if ((snake.recoverTimer || 0) > 0 && playing) {
    const recR = 27 * heroScale;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.78)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -elapsed * 30;
    ctx.beginPath();
    ctx.arc(headPx, headPy, recR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if ((snake.frenzyTimer || 0) > 0 && playing) {
    const frR = 29 * heroScale;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2.4;
    const rot = elapsed * 7.5;
    ctx.beginPath();
    ctx.arc(headPx, headPy, frR, rot, rot + 1.15);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(headPx, headPy, frR, rot + Math.PI, rot + Math.PI + 1.15);
    ctx.stroke();
    ctx.restore();
  }

  if ((snake.blazeTimer || 0) > 0 && playing) {
    const bR = 29 * heroScale;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 3; k++) {
      const a = elapsed * 5.0 + (Math.PI * 2 * k) / 3;
      const ex = headPx + Math.cos(a) * bR;
      const ey = headPy + Math.sin(a) * bR;
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(ex, ey, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(ex, ey, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if ((snake.sniperTimer || 0) > 0 && playing) {
    const snR = 30 * heroScale;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(headPx, headPy);
    ctx.rotate(elapsed * 2.2);
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.85)';
    ctx.lineWidth = 2.0;
    for (let k = 0; k < 4; k++) {
      const a = (Math.PI * 0.5) * k;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (snR - 5), Math.sin(a) * (snR - 5));
      ctx.lineTo(Math.cos(a) * (snR + 5), Math.sin(a) * (snR + 5));
      ctx.stroke();
    }
    ctx.restore();
  }

  if ((snake.barrageTimer || 0) > 0 && playing) {
    const brR = 29 * heroScale;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(headPx, headPy);
    ctx.rotate(-elapsed * 6.0);
    ctx.strokeStyle = 'rgba(163, 230, 53, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, brR, -0.45, 0.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, brR, Math.PI - 0.45, Math.PI + 0.45);
    ctx.stroke();
    ctx.restore();
  }

  if ((snake.pulseTimer || 0) > 0 && playing) {
    const waveProg = (elapsed * 1.9) % 1;
    const pR = 22 + waveProg * 24;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(251, 113, 133, ${(1 - waveProg) * 0.78})`;
    ctx.lineWidth = 2.6 * (1 - waveProg * 0.4);
    ctx.beginPath();
    ctx.arc(headPx, headPy, pR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  if ((isGhost || isSpawn) && playing) {
    ctx.save();
    ctx.strokeStyle = isGhost ? 'rgba(110, 231, 183, 0.78)' : 'rgba(224, 242, 254, 0.72)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -elapsed * 32;
    ctx.beginPath();
    ctx.arc(headPx, headPy, 27 * heroScale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if (phaseEnding && playing) {
    const warnPct = Math.max(0, Math.min(1, intangRem / 0.5));
    ctx.save();
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(headPx, headPy, 31 * heroScale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * warnPct);
    ctx.stroke();
    ctx.restore();
  }

  if ((snake.voltStunTimer || 0) > 0 && playing) {
    ctx.save();
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(headPx, headPy, 25 * heroScale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  if ((snake.woundTimer || 0) > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.78)';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(headPx, headPy, 29 * heroScale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if ((snake.overdriveTimer || 0) > 0 && playing) {
    const odR = 31 * heroScale;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 10);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(headPx, headPy);
    ctx.rotate(elapsed * 4.4);
    ctx.strokeStyle = `rgba(249, 115, 22, ${0.72 + pulse * 0.25})`;
    ctx.lineWidth = 2.4;
    for (let k = 0; k < 2; k++) {
      const a0 = k * Math.PI - 0.52;
      ctx.beginPath();
      ctx.arc(0, 0, odR, a0, a0 + 1.04);
      ctx.stroke();
      const ma = k * Math.PI;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ma - 0.14) * (odR - 3), Math.sin(ma - 0.14) * (odR - 3));
      ctx.lineTo(Math.cos(ma) * (odR + 5), Math.sin(ma) * (odR + 5));
      ctx.lineTo(Math.cos(ma + 0.14) * (odR - 3), Math.sin(ma + 0.14) * (odR - 3));
      ctx.stroke();
    }
    ctx.restore();
  }

  if ((snake.coolantTimer || 0) > 0 && playing) {
    const cR = 33 * heroScale;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(headPx, headPy);
    ctx.rotate(-elapsed * 3.6);
    for (let k = 0; k < 4; k++) {
      const a = (Math.PI * 0.5) * k;
      ctx.strokeStyle = k % 2 === 0 ? 'rgba(234, 179, 8, 0.85)' : 'rgba(125, 211, 252, 0.85)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (cR - 4), Math.sin(a) * (cR - 4));
      ctx.lineTo(Math.cos(a) * (cR + 4), Math.sin(a) * (cR + 4));
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * (cR + 4), Math.sin(a) * (cR + 4), 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if ((snake.blueBuffTimer || 0) > 0 && playing) {
    const bR = 35 * heroScale;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([7, 9]);
    ctx.lineDashOffset = elapsed * 24;
    ctx.beginPath();
    ctx.arc(headPx, headPy, bR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if ((snake.redBuffTimer || 0) > 0 && playing) {
    const rR = 37 * heroScale;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.78)';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([7, 9]);
    ctx.lineDashOffset = -elapsed * 26;
    ctx.beginPath();
    ctx.arc(headPx, headPy, rR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if (((snake.tyrantBuffTimer || 0) > 0 || (snake.overlordBuffTimer || 0) > 0) && playing) {
    const tR = 40 * heroScale;
    const hasOverlord = (snake.overlordBuffTimer || 0) > 0;
    const hasTyrant = (snake.tyrantBuffTimer || 0) > 0;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = hasOverlord ? 'rgba(34, 211, 238, 0.85)' : 'rgba(245, 158, 11, 0.85)';
    ctx.lineWidth = 2.4;
    const rot = elapsed * 2.2;
    for (let k = 0; k < 3; k++) {
      const a = rot + (Math.PI * 2 * k) / 3;
      ctx.beginPath();
      ctx.arc(headPx, headPy, tR, a, a + 0.75);
      ctx.stroke();
    }
    if (hasTyrant && hasOverlord) {
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
      ctx.beginPath();
      ctx.arc(headPx, headPy, tR + 3, -rot, -rot + 1.1);
      ctx.stroke();
    }
    ctx.restore();
  }

  if ((snake.hitFlashTimer || 0) > 0) {
    const hAlpha = Math.min(1, snake.hitFlashTimer / 0.24);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 228, 230, ${0.85 * hAlpha})`;
    ctx.fillStyle = `rgba(244, 63, 94, ${0.26 * hAlpha})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(headPx, headPy, (24 + (1 - hAlpha) * 8) * heroScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  // 5. Crisp Overhead Bar (always un-faded above hero)
  if (snake.kind === 'bot') {
    drawBotAbilityBadge(ctx, snake, elapsed, isAlly);
  }
  const displayName = snake.name || heroSkin.name || '';
  drawNameplate(ctx, headPx, headPy, {
    relation,
    aiAuto: Boolean(isSelf ? world.aiEnabled : snake.aiAuto),
    name: displayName,
    level: tier.level,
    hp: snake.hp,
    maxHp: snake.maxHp,
    attackCombo: isSelf ? (snake.attackCombo || 0) : 0,
    unit: snake,
  });
}

export function drawDecoySnake(ctx, dc, myTeam = 0, inView = null, elapsed = 0) {
  if (inView && !inView(dc.x, dc.y, 80)) return;
  const isAlly = Number.isInteger(dc.team) ? dc.team === myTeam : false;
  const lifeRatio = Math.max(0.32, Math.min(1, dc.life / (dc.maxLife || 5)));
  const flicker = 0.82 + 0.18 * Math.sin(elapsed * 24 + dc.x * 0.05);
  const col = isAlly ? '#38bdf8' : '#f43f5e';
  const light = isAlly ? '#bae6fd' : '#fda4af';

  ctx.save();
  ctx.globalAlpha = Math.min(0.84, lifeRatio * 0.84) * flicker;
  ctx.translate(dc.x, dc.y);

  // Holographic ground ring
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.0;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, 21, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Rotating holographic mecha diamond silhouette
  ctx.save();
  ctx.rotate(dc.angle || 0);
  ctx.fillStyle = isAlly ? 'rgba(56, 189, 248, 0.32)' : 'rgba(244, 63, 94, 0.36)';
  ctx.strokeStyle = light;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(20, 0);
  ctx.lineTo(4, -14);
  ctx.lineTo(-16, -10);
  ctx.lineTo(-10, 0);
  ctx.lineTo(-16, 10);
  ctx.lineTo(4, 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Visor slash
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(4, -6);
  ctx.lineTo(11, 0);
  ctx.lineTo(4, 6);
  ctx.stroke();
  ctx.restore();

  // Crisp tag without clutter
  ctx.font = '700 9.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = light;
  ctx.fillText(isAlly ? '镜像' : '全息镜像', 0, -26);
  ctx.restore();
}

export function drawAfterimages(ctx, afterimages, sprites, inView = () => true) {
  if (!afterimages || afterimages.length === 0) return;
  ctx.save();
  for (let i = 0; i < afterimages.length; i++) {
    const af = afterimages[i];
    if (!af || !inView(af.x, af.y, 48)) continue;
    const ratio = Math.max(0, Math.min(1, af.life / (af.maxLife || 0.24)));
    const skin = HERO_ROSTER[(af.heroIdx || 0) % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
    const sprite = sprites?.getHeadSprite?.(skin, 'self');
    const sc = 0.86 + 0.14 * ratio;
    ctx.save();
    ctx.globalAlpha = ratio * 0.42;
    ctx.translate(af.x, af.y);
    ctx.rotate(af.angle || 0);
    if (sprite) {
      const sz = 104 * sc;
      ctx.drawImage(sprite, -sz * 0.5, -sz * 0.5, sz, sz);
    } else {
      drawMechaRoleChassis(ctx, 20 * sc, skin, af.color || skin.light || '#38bdf8');
    }
    ctx.restore();
  }
  ctx.restore();
}

export function drawCastFlares(ctx, flares, inView = () => true) {
  if (!flares || flares.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < flares.length; i++) {
    const cf = flares[i];
    if (!cf || !inView(cf.x, cf.y, 80)) continue;
    const t = Math.max(0, Math.min(1, cf.life / (cf.maxLife || 0.28)));
    const prog = 1 - t;
    const col = cf.color || '#38bdf8';
    ctx.save();
    ctx.translate(cf.x, cf.y);
    ctx.globalAlpha = t * 0.85;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.6 * t;
    ctx.beginPath();
    ctx.arc(0, 0, 18 + prog * 34, 0, Math.PI * 2);
    ctx.stroke();
    if (Number.isFinite(cf.angle)) {
      ctx.rotate(cf.angle);
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = t * 0.9;
      ctx.beginPath();
      ctx.moveTo(26 + prog * 28, 0);
      ctx.lineTo(6 + prog * 10, -8 * t);
      ctx.lineTo(12 + prog * 10, 0);
      ctx.lineTo(6 + prog * 10, 8 * t);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}
