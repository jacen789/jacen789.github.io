import { ARENA_OBSTACLES, HEAD_R, ROLE_BASIC_ATTACK } from '../core/constants.js';
import { lineBlockedByWalls, normalizeAngle, raycastWallHit } from '../core/math.js';
import { findAutoAimAngle, getSkillAimSpec, isSnakeIntangible } from '../core/skill-targeting.js';
import { roundRectPath } from './nameplate.js';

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
    ctx.strokeStyle = skillAim.cancelled ? 'rgba(244, 63, 94, 0.48)' : _hexToRgba(baseHex, 0.32);
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(localSnake.x, localSnake.y, range, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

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
