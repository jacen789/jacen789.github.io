import { APP_VERSION, CORE_MODULES, DEFAULT_HERO_SKIN, HERO_ROSTER, SKILL_TYPES } from '../core/constants.js';
import { drawMechaRoleChassis } from '../render/sprites.js';

export function renderBattlePoster(matchData = {}, opts = {}) {
  const createCanvas = opts.createCanvas || ((w, h) => {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });

  const W = 900;
  const H = 1120;
  const canvas = createCanvas(W, H);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const victory = Boolean(matchData.victory);
  const heroIdx = Number.isInteger(matchData.heroIdx) ? matchData.heroIdx : 4;
  const hero = HERO_ROSTER[heroIdx % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
  const skill = SKILL_TYPES[hero.skill] || {};
  const modMeta = Number.isInteger(matchData.coreMod) ? CORE_MODULES[matchData.coreMod] : null;
  const blueKills = matchData.blueKills ?? 0;
  const redKills = matchData.redKills ?? 0;
  const kills = matchData.kills ?? 0;
  const deaths = matchData.deaths ?? 0;
  const assists = matchData.assists ?? 0;
  const damage = Math.round(matchData.damageDealt ?? 0);
  const healing = Math.round(matchData.healingDone ?? 0);
  const maxLen = matchData.maxLen ?? 5;
  const maxCombo = matchData.maxCombo ?? 0;
  const players = Array.isArray(matchData.players) ? matchData.players.slice(0, 10) : [];

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, victory ? '#0b1829' : '#1b1019');
  bg.addColorStop(0.5, '#070c14');
  bg.addColorStop(1, '#04070d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle orbital telemetry ring backdrop
  ctx.save();
  ctx.strokeStyle = victory ? 'rgba(226, 168, 75, 0.08)' : 'rgba(244, 63, 94, 0.08)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(W * 0.5, 220, 340, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.arc(W * 0.5, 220, 260, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = victory ? 'rgba(226, 168, 75, 0.55)' : 'rgba(244, 63, 94, 0.45)';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  // Header
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = victory ? '#fde68a' : '#fda4af';
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillText(victory ? '🏆 5v5 阵营凯旋' : '⚔️ 5v5 战绩档案', W * 0.5, 92);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(matchData.reason || '星核竞技场 · 5v5 峡谷攻防', W * 0.5, 138);

  // Team score pill
  ctx.fillStyle = 'rgba(13, 21, 36, 0.9)';
  ctx.fillRect(180, 174, W - 360, 74);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(180, 174, W - 360, 74);
  ctx.font = '800 34px system-ui, sans-serif';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(`🔵 ${blueKills}`, 310, 212);
  ctx.fillStyle = '#e2a84b';
  ctx.fillText('VS', W * 0.5, 212);
  ctx.fillStyle = '#f43f5e';
  ctx.fillText(`${redKills} 🔴`, 590, 212);

  // Highlight hero card
  ctx.fillStyle = 'rgba(16, 25, 41, 0.94)';
  ctx.fillRect(54, 276, W - 108, 170);
  ctx.strokeStyle = hero.main;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(54, 276, W - 108, 170);

  // Hero vector mecha chassis portrait
  ctx.save();
  ctx.beginPath();
  ctx.arc(138, 360, 50, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7, 12, 20, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.translate(138, 360);
  ctx.rotate(-0.35);
  drawMechaRoleChassis(ctx, 22, hero, hero.main);
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 28px system-ui, sans-serif';
  ctx.fillText(`${matchData.playerName || '我'} · ${hero.roleIcon}${hero.name}`, 208, 326);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 18px system-ui, sans-serif';
  const modTxt = modMeta ? `   星核：${modMeta.name}` : '';
  ctx.fillText(`终极技：${skill.icon || ''}${skill.name || ''}${modTxt}   ${matchData.mvpBadge ? `🏅 本局 ${matchData.mvpBadge}` : ''}`, 208, 364, W - 268);

  ctx.fillStyle = '#fde68a';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText(`K/D/A: ${kills}/${deaths}/${assists}   输出: ${damage}   治疗: ${healing}   峰值星能: ${maxLen}   连杀: ×${maxCombo}`, 208, 406, W - 268);

  // Scoreboard
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText('全场 5v5 英雄表现', 60, 484);

  let y = 514;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const pHero = HERO_ROSTER[(p.heroIdx ?? 0) % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
    ctx.fillStyle = p.isSelf ? 'rgba(226, 168, 75, 0.16)' : (i & 1 ? 'rgba(255, 255, 255, 0.03)' : 'rgba(13, 21, 36, 0.72)');
    ctx.fillRect(54, y, W - 108, 46);
    ctx.textAlign = 'left';
    ctx.fillStyle = p.team === 0 ? '#7dd3fc' : '#fda4af';
    ctx.font = '700 17px system-ui, sans-serif';
    const badge = p.mvpBadge ? ` [${p.mvpBadge}]` : '';
    ctx.fillText(`${p.team === 0 ? '🔵' : '🔴'} ${p.name || pHero.name} (${pHero.name})${badge}`, 72, y + 23, 410);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(`${p.kills || 0}/${p.deaths || 0}/${p.assists || 0} KDA`, 610, y + 23);
    ctx.fillStyle = '#fda4af';
    ctx.fillText(`${Math.round(p.damageDealt || 0)}伤`, 735, y + 23);
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`${p.length || p.maxLen || 5}能`, 828, y + 23);
    y += 52;
  }

  // Footer watermark
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 15px system-ui, sans-serif';
  const dur = Math.max(0, Math.round(matchData.durationSec || 0));
  ctx.fillText(`星核竞技场 v${APP_VERSION} · 用时 ${Math.floor(dur / 60)}分${dur % 60}秒 · 纯前端零服务器极速对战`, W * 0.5, H - 56);

  return canvas;
}

export function downloadBattlePoster(matchData, filename = `star-core-arena-v${APP_VERSION}.png`) {
  const canvas = renderBattlePoster(matchData);
  if (!canvas) return false;
  const trigger = (url, revoke = false) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body?.appendChild?.(a);
    a.click();
    a.remove?.();
    if (revoke && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
  };
  const triggerBlobDownload = (blob) => {
    const url = URL.createObjectURL(blob);
    trigger(url, true);
  };
  if (typeof canvas.toBlob === 'function') {
    canvas.toBlob((blob) => {
      if (!blob) {
        if (typeof canvas.toDataURL === 'function') trigger(canvas.toDataURL('image/png'), false);
        return;
      }
      if (
        typeof File === 'function' &&
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        typeof navigator.share === 'function'
      ) {
        try {
          const file = new File([blob], filename, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            Promise.resolve(navigator.share({ files: [file], title: '星核竞技场战报' })).catch((err) => {
              if (err?.name !== 'AbortError') triggerBlobDownload(blob);
            });
            return;
          }
        } catch {
          // Fall through to browser download anchor when native Web Share rejects or is unavailable.
        }
      }
      triggerBlobDownload(blob);
    }, 'image/png');
    return true;
  }
  if (typeof canvas.toDataURL === 'function') {
    trigger(canvas.toDataURL('image/png'), false);
    return true;
  }
  return false;
}
