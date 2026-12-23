import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_TURRETS,
  SKILL_CONFIG,
  TEAM_BLUE,
} from '../core/constants.js';
import { drawPolygonPath } from './arena-deck.js';

export function drawFountains(ctx, fountains, myTeam = TEAM_BLUE, elapsed = 0, inView = () => true) {
  const list = fountains || ARENA_FOUNTAINS;
  if (!Array.isArray(list)) return;
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    const r = f.r || 140;
    if (!inView(f.x, f.y, r + 40)) continue;
    const isBlue = f.team === TEAM_BLUE;
    const isFriendly = f.team === myTeam;
    const col = isBlue ? '#38bdf8' : '#f43f5e';
    const fillCol = isBlue ? 'rgba(56, 189, 248, 0.11)' : 'rgba(244, 63, 94, 0.11)';
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.0 + i * 2.1);

    ctx.save();
    ctx.translate(f.x, f.y);

    drawPolygonPath(ctx, 0, 0, r, 6, Math.PI / 6);
    ctx.fillStyle = fillCol;
    ctx.fill();
    ctx.strokeStyle = isFriendly ? `rgba(74, 222, 128, ${(0.48 + pulse * 0.22).toFixed(3)})` : 'rgba(244, 63, 94, 0.48)';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.save();
    ctx.rotate(elapsed * (isBlue ? 0.65 : -0.65));
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.38 + pulse * 0.16;
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.64, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(9, 15, 28, 0.78)';
    drawPolygonPath(ctx, 0, 0, 32, 6, Math.PI / 6);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = isFriendly ? '#4ade80' : '#fb7185';
    ctx.fillRect(-4, -12, 8, 24);
    ctx.fillRect(-12, -4, 24, 8);

    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isFriendly ? '#bbf7d0' : '#fecdd3';
    ctx.fillText(isFriendly ? '己方泉水 · 极速回复' : '敌方泉水 · 禁区金光', 0, -r + 18);

    ctx.restore();
  }
}

export const drawBases = drawFountains;

// A raised roof, two columns, a bright crossbeam and the team gem.
function drawGate(ctx, r, main, base, isBlue) {
  ctx.save();
  const scale = r / 50;
  ctx.scale(scale, scale);
  const roof = (y, span) => {
    ctx.beginPath();
    ctx.moveTo(-span, y - 5);
    ctx.quadraticCurveTo(-span * .55, y + 1, -6, y - 19);
    ctx.lineTo(6, y - 19);
    ctx.quadraticCurveTo(span * .55, y + 1, span, y - 5);
    ctx.lineTo(span - 9, y + 5);
    ctx.lineTo(9 - span, y + 5);
    ctx.closePath();
    ctx.fillStyle = isBlue ? '#123b43' : '#5d2734';
    ctx.fill();
    ctx.strokeStyle = '#f4cd82';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  };
  ctx.fillStyle = '#c89d56';
  for (const x of [-26, 26]) {
    ctx.fillRect(x - 4, -9, 8, 37);
    ctx.fillRect(x - 8, 26, 16, 6);
  }
  ctx.fillStyle = main;
  ctx.fillRect(-24, -10, 48, 5);
  ctx.fillRect(-3, -42, 6, 22);
  if (base) roof(-21, 34);
  roof(-12, 44);
  ctx.translate(0, 11);
  const size = base ? 20 : 14;
  const corners = [[0, -size], [size * .7, 0], [0, size], [-size * .7, 0]];
  const facets = ['#f1fbff', main, isBlue ? '#1066ac' : '#b81c48', '#b8e3fa'];
  for (let i = 0; i < corners.length; i++) {
    ctx.fillStyle = facets[i];
    ctx.beginPath();
    ctx.moveTo(-size * .18, 2);
    ctx.lineTo(...corners[i]);
    ctx.lineTo(...corners[(i + 1) % 4]);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function drawStructures(ctx, structures, myTeam = TEAM_BLUE, elapsed = 0, inView = () => true, world = null, local = null) {
  const list = structures || [...(ARENA_BASES || []), ...(ARENA_TURRETS || [])];
  if (!Array.isArray(list)) return;

  const turretAliveByTeam = [false, false];
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s && s.kind === 'turret' && !s.destroyed && s.hp > 0) {
      turretAliveByTeam[s.team === TEAM_BLUE ? 0 : 1] = true;
    }
  }

  const localId = local?.id || world?.localMechId || null;

  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s) continue;
    const isBase = s.kind === 'base';
    const r = s.r || (isBase ? 74 : 44);
    const atkR = s.attackRange || (isBase ? 310 : 270);
    if (!inView(s.x, s.y, atkR + 40)) continue;

    const isBlue = s.team === TEAM_BLUE;
    const isFriendly = s.team === myTeam;
    const mainCol = isBlue ? '#38bdf8' : '#fb7185';
    const lockingLocal = Boolean(!s.destroyed && s.lockedTargetId && localId && s.lockedTargetId === localId);
    const allyTanking = Boolean(!s.destroyed && !isFriendly && s.lockedTargetId && !lockingLocal);

    if (!s.destroyed && s.lockedTargetId && Number.isFinite(s.lockX) && Number.isFinite(s.lockY)) {
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 18);
      ctx.save();
      ctx.strokeStyle = isFriendly
        ? 'rgba(56, 189, 248, 0.45)'
        : (lockingLocal ? `rgba(244, 63, 94, ${(0.55 + pulse * 0.35).toFixed(2)})` : 'rgba(251, 146, 60, 0.38)');
      ctx.lineWidth = lockingLocal ? 2.6 : 1.6;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -elapsed * 65;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.lockX, s.lockY);
      ctx.stroke();
      ctx.setLineDash([]);
      if (lockingLocal) {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.lockX, s.lockY, 26 + pulse * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (!s.destroyed && (s.laserBeamTimer || 0) > 0 && Number.isFinite(s.laserTargetX)) {
      const a = Math.min(1, s.laserBeamTimer / 0.24);
      const heatBoost = (s.targetHeatStacks || 0) * 1.5;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = isBlue ? `rgba(56, 189, 248, ${0.75 * a})` : `rgba(251, 113, 133, ${0.82 * a})`;
      ctx.lineWidth = (isBase ? 8 : 6) + heatBoost;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.laserTargetX, s.laserTargetY);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.95 * a})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.laserTargetX, s.laserTargetY);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(s.x, s.y);

    if (s.destroyed) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      drawPolygonPath(ctx, 0, 0, r * 0.9, 8, Math.PI / 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.68)';
      ctx.fillText(isBase ? '基地已陷落' : '防御塔已摧毁', 0, 4);
      ctx.restore();
      continue;
    }

    let ringColor = 'rgba(56, 189, 248, 0.16)';
    let ringWidth = 1.4;
    if (!isFriendly) {
      if (lockingLocal) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 14);
        ringColor = `rgba(244, 63, 94, ${(0.38 + pulse * 0.34).toFixed(2)})`;
        ringWidth = 2.6;
      } else if (allyTanking) {
        ringColor = 'rgba(74, 222, 128, 0.28)';
        ringWidth = 2.0;
      } else {
        ringColor = 'rgba(245, 158, 11, 0.24)';
        ringWidth = 2.0;
      }
    }
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = ringWidth;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, atkR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const flash = (s.hitFlashTimer || 0) > 0;
    ctx.fillStyle = 'rgba(2, 6, 18, 0.65)';
    drawPolygonPath(ctx, 4, 6, r * 1.05, isBase ? 8 : 6, Math.PI / 8);
    ctx.fill();

    drawPolygonPath(ctx, 0, 0, r, isBase ? 8 : 6, Math.PI / 8);
    ctx.fillStyle = flash ? '#f8fafc' : '#1e293b';
    ctx.fill();
    ctx.strokeStyle = flash ? '#fde047' : mainCol;
    ctx.lineWidth = isBase ? 3.2 : 2.4;
    ctx.stroke();

    drawPolygonPath(ctx, 0, 0, r * 0.8, isBase ? 8 : 6, Math.PI / 8);
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    drawGate(ctx, r, mainCol, isBase, isBlue);

    if (isBase && turretAliveByTeam[isBlue ? 0 : 1]) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4);
      ctx.strokeStyle = `rgba(226, 168, 75, ${(0.55 + pulse * 0.3).toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([10, 6]);
      ctx.lineDashOffset = -elapsed * 18;
      ctx.beginPath();
      ctx.arc(0, 0, r + 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const maxHp = Math.max(1, s.maxHp || 1000);
    const hpRatio = Math.max(0, Math.min(1, (s.hp ?? maxHp) / maxHp));
    const barW = isBase ? 114 : 84;
    const barH = isBase ? 8 : 7;
    const barY = -r - 22;

    ctx.fillStyle = 'rgba(9, 14, 26, 0.88)';
    ctx.fillRect(-barW * 0.5 - 2, barY - 2, barW + 4, barH + 4);
    ctx.fillStyle = mainCol;
    ctx.fillRect(-barW * 0.5, barY, barW * hpRatio, barH);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-barW * 0.5, barY, barW, barH);

    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const shieldedTag = isBase && turretAliveByTeam[isBlue ? 0 : 1] ? ' 🛡️' : '';
    const heatMultTag = (!isFriendly && (s.targetHeatStacks || 0) > 0)
      ? ` 🔥×${(1 + s.targetHeatStacks * 0.28).toFixed(1)}`
      : '';
    ctx.fillStyle = lockingLocal ? '#fda4af' : '#f8fafc';
    ctx.fillText(
      `${isBase ? (isFriendly ? '我方基地' : '敌方基地') : (isFriendly ? '我方守护塔' : '敌方守护塔')}${shieldedTag} ${Math.ceil(s.hp)}${heatMultTag}`,
      0,
      barY - 4
    );

    if (!isFriendly && !isBase && local && !local.dead &&
        Math.hypot(local.x - s.x, local.y - s.y) < atkR + 180) {
      const escorted = String(s.lockedTargetId).startsWith('wave_');
      const cue = lockingLocal ? '塔火锁定 · 撤离' : escorted ? '小兵抗塔 · 攻塔'
        : allyTanking ? '队友抗塔' : '等待兵线';
      ctx.fillStyle = '#071324e6';
      ctx.fillRect(-67, barY - 47, 134, 24);
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillStyle = lockingLocal ? '#ff887d' : escorted ? '#74f0db' : '#ffdf98';
      ctx.fillText(cue, 0, barY - 26);
    }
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
  if (world?.mechs) {
    const blessR2 = blessR * blessR;
    for (let i = 0; i < world.mechs.length; i++) {
      const sn = world.mechs[i];
      if (!sn || sn.dead) continue;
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

  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = contested ? '#fdba74' : urgent ? '#fef08a' : '#fde047';
  const statusTag = contested ? ' · 争夺中!' : allyIn > 0 ? ' · 友方占领' : enemyIn > 0 ? ' · 敌方占领' : '';
  ctx.fillText(`昆仑天赐 ${Math.max(0.1, ev.timer).toFixed(1)}s${statusTag}`, 0, -42);
  ctx.restore();
}

export function drawNeutrals(ctx, neutrals, elapsed = 0, inView = () => true) {
  const list = neutrals || ARENA_NEUTRAL_CAMPS;
  if (!Array.isArray(list) || list.length === 0) return;

  for (let i = 0; i < list.length; i++) {
    const camp = list[i];
    if (!camp) continue;
    const r = camp.r || 28;
    const aoeR = camp.aoeRadius || r + 60;
    if (!inView(camp.x, camp.y, Math.max(aoeR, r + 60) + 40)) continue;

    const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
    const col = camp.color || '#38bdf8';
    const accent = camp.accent || '#bae6fd';
    const pitR = r + (isBoss ? 56 : 36);

    ctx.save();
    ctx.translate(camp.x, camp.y);

    ctx.fillStyle = 'rgba(9, 14, 26, 0.32)';
    ctx.beginPath();
    ctx.arc(0, 0, pitR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = camp.alive ? `${col}55` : 'rgba(100, 116, 139, 0.28)';
    ctx.lineWidth = isBoss ? 2.2 : 1.5;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, pitR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (!camp.alive) {
      const rem = Math.max(0, camp.respawnTimer || 0);
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
      ctx.fillText(`${camp.name} · ${Math.ceil(rem)}s`, 0, 0);
      ctx.restore();
      continue;
    }

    if (isBoss && (camp.aoeWindup || 0) > 0) {
      const windDur = camp.aoeWindupDur || 0.85;
      const prog = Math.max(0, Math.min(1, 1 - camp.aoeWindup / windDur));
      ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
      ctx.beginPath();
      ctx.arc(0, 0, aoeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(12, aoeR * prog), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, aoeR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if ((camp.aoeFlashTimer || 0) > 0) {
      const fa = Math.min(1, camp.aoeFlashTimer / 0.28);
      ctx.strokeStyle = `rgba(251, 191, 36, ${(0.8 * fa).toFixed(2)})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, aoeR, 0, Math.PI * 2);
      ctx.stroke();
    }

    const flash = (camp.hitFlashTimer || 0) > 0;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.5 + i);

    ctx.fillStyle = 'rgba(2, 6, 18, 0.58)';
    drawPolygonPath(ctx, 3, 5, r * 1.04, isBoss ? 8 : 6, Math.PI / 8);
    ctx.fill();

    ctx.save();
    ctx.rotate(elapsed * (isBoss ? 0.55 : 0.35));
    drawPolygonPath(ctx, 0, 0, r, isBoss ? 8 : 6, Math.PI / 8);
    ctx.fillStyle = flash ? '#f8fafc' : '#1e293b';
    ctx.fill();
    ctx.strokeStyle = flash ? '#fde047' : col;
    ctx.lineWidth = isBoss ? 3.0 : 2.2;
    ctx.stroke();

    drawPolygonPath(ctx, 0, 0, r * 0.52, isBoss ? 4 : 3, Math.PI / 4);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.72 + pulse * 0.24;
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, 0, isBoss ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();

    const maxHp = Math.max(1, camp.maxHp || 420);
    const hpRatio = Math.max(0, Math.min(1, (camp.hp ?? maxHp) / maxHp));
    const barW = isBoss ? 92 : 64;
    const barH = isBoss ? 7 : 6;
    const barY = -r - 16;

    ctx.fillStyle = 'rgba(9, 14, 26, 0.88)';
    ctx.fillRect(-barW * 0.5 - 2, barY - 2, barW + 4, barH + 4);
    ctx.fillStyle = col;
    ctx.fillRect(-barW * 0.5, barY, barW * hpRatio, barH);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-barW * 0.5, barY, barW, barH);

    ctx.font = '700 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = accent;
    ctx.fillText(`${camp.name} ${Math.ceil(camp.hp)}`, 0, barY - 3);

    ctx.restore();
  }
}
