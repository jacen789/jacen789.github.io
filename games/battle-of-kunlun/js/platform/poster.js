import { downloadBlob, shareContent } from '../../../../shared/app-kit.js';
import { APP_VERSION, CORE_MODULES, DEFAULT_HERO_SKIN, HERO_ROSTER, SKILL_TYPES, TEAM_META } from '../core/constants.js';
import { SOLO_LEVELS } from '../core/battle-guide.js';
import { contributionTags, jadeResult } from '../core/match-score.js';
import { formatCombatantLabel, getLengthTier, teamPalette, teamRows } from '../core/roster.js';
import { drawBeast } from '../render/sprites.js';

export function renderBattlePoster(matchData = {}, opts = {}) {
  const createCanvas = opts.createCanvas || ((w, h) => {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });

  // Exports have already been converted to the viewer's side.
  const players = Array.isArray(matchData.players) ? teamRows(matchData.players.slice(0, 10)) : [];
  const fieldRows = matchData.fieldRows || [];
  const W = 900;
  const H = (players.length ? 600 : 540) + players.length * 52 + fieldRows.length * 40;
  const canvas = createCanvas(W, H);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const victory = Boolean(matchData.victory);
  const draw = Boolean(matchData.draw);
  const ally = TEAM_META[0], enemy = teamPalette(1, 0, matchData.highContrast);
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
  const localRow = players.find(p => p.isSelf);
  const guarded = Math.round(matchData.mitigatedDamage ?? localRow?.mitigatedDamage ?? 0);
  const endLevel = getLengthTier(localRow?.length ?? localRow?.maxLen ?? matchData.maxLen ?? 5).level;
  const maxCombo = matchData.maxCombo ?? 0;

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b2030');
  bg.addColorStop(0.5, '#070c14');
  bg.addColorStop(1, '#04070d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Halo behind the battle record
  ctx.save();
  ctx.strokeStyle = 'rgba(226, 168, 75, 0.08)';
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

  ctx.strokeStyle = 'rgba(226, 168, 75, 0.55)';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  // Header
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = victory ? '#fde68a' : '#f2f6fd';
  ctx.font = '900 48px "Songti SC", "Noto Serif CJK SC", serif';
  ctx.fillText('昆仑对战 · ' + (draw ? '平局' : victory ? '凯旋' : '惜败'), W * 0.5, 92);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px system-ui, sans-serif';
  const result = matchData.multiplayer
    ? (draw ? '双方木禾同时倒下' : victory ? '我方斩断敌方木禾' : '我方木禾失守')
    : matchData.reason || '5v5 昆仑双阙';
  const jade = draw ? '' : jadeResult(matchData.remainingJadeHp, victory);
  const level = SOLO_LEVELS[matchData.difficulty]?.name;
  const subtitle = [matchData.coop && '同队打电脑', level, matchData.blessing && '护佑局', result, jade, matchData.usedAI && '含 AI 托管'].filter(Boolean).join('  ·  ');
  ctx.fillText(subtitle, W * 0.5, 138, W - 112);

  // Team score pill
  ctx.fillStyle = 'rgba(13, 21, 36, 0.9)';
  ctx.fillRect(180, 174, W - 360, 74);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(180, 174, W - 360, 74);
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('击败', W * 0.5, 212);
  ctx.font = '800 31px system-ui, sans-serif';
  ctx.fillStyle = ally.color;
  ctx.fillText(`我方  ${blueKills}`, 310, 212);
  ctx.fillStyle = enemy.color;
  ctx.fillText(`${redKills}  敌方`, 590, 212);

  // Highlight hero card
  ctx.fillStyle = 'rgba(16, 25, 41, 0.94)';
  ctx.fillRect(54, 276, W - 108, 170);
  ctx.strokeStyle = ally.color;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(54, 276, W - 108, 170);

  ctx.save();
  ctx.translate(132, 360);
  drawBeast(ctx, 57, hero, ally.color);
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 28px system-ui, sans-serif';
  const title = formatCombatantLabel(matchData.playerName, hero.name);
  ctx.fillText(title + (matchData.mvpBadge ? '   ' + matchData.mvpBadge : ''), 208, 323, W - 280);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 18px system-ui, sans-serif';
  const modTxt = modMeta ? '   ·   ' + modMeta.name : '';
  ctx.fillText(`${skill.name || ''}${modTxt}   ·   本局 ${endLevel} 级   ·   最高连杀 ${maxCombo}`, 208, 364, W - 280);

  ctx.fillStyle = '#fde68a';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText(`K/D/A  ${kills}/${deaths}/${assists}    伤害 ${damage}    治疗 ${healing}    抵挡 ${guarded}`, 208, 405, W - 280);

  // Scoreboard
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 17px system-ui, sans-serif';
  if (players.length) {
    const title = players.length === 10 ? '神兽战绩 · 5v5' : '玩家战绩 · ' + players.length + ' 人';
    ctx.fillText(title, 68, 484);
    ctx.textAlign = 'right';
    ctx.fillText('K/D/A', 550, 484);
    ctx.fillText('伤害', 658, 484);
    ctx.fillText('治疗', 756, 484);
    ctx.fillText('等级', 828, 484);
  }

  let y = 514;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const pHero = HERO_ROSTER[(p.heroIdx ?? 0) % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
    ctx.fillStyle = p.isSelf ? 'rgba(226, 168, 75, 0.16)' : (i & 1 ? 'rgba(255, 255, 255, 0.03)' : 'rgba(13, 21, 36, 0.72)');
    ctx.fillRect(54, y, W - 108, 46);
    ctx.textAlign = 'left';
    const side = p.team === 0 ? ally : enemy;
    ctx.fillStyle = side.color;
    ctx.font = '700 19px system-ui, sans-serif';
    ctx.fillText(p.isSelf ? '我' : side.name, 69, y + 23);
    ctx.fillStyle = side.light;
    const badge = p.mvpBadge ? ` [${p.mvpBadge}]` : '';
    const label = formatCombatantLabel(p.name, pHero.name);
    ctx.fillText(label + badge, 131, y + 14, 299);
    ctx.font = '500 15px system-ui, sans-serif';
    ctx.fillStyle = '#bfd6e1';
    const tags = [CORE_MODULES[p.coreMod]?.shortName, ...contributionTags(p)].filter(Boolean);
    ctx.fillText(tags.join('  ·  '), 131, y + 35, W - 203);
    ctx.font = '700 19px system-ui, sans-serif';

    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(`${p.kills || 0}/${p.deaths || 0}/${p.assists || 0}`, 550, y + 14, 110);
    ctx.fillStyle = '#d6e2f0';
    ctx.fillText(String(Math.round(p.damageDealt || 0)), 658, y + 14, 94);
    ctx.fillStyle = '#91dbba';
    ctx.fillText(String(Math.round(p.healingDone || 0)), 756, y + 14, 88);
    ctx.fillStyle = '#d6e2f0';
    ctx.fillText(String(getLengthTier(p.length || p.maxLen || 5).level), 828, y + 14);
    y += 52;
  }

  for (const { label, ours, theirs } of fieldRows) {
    ctx.fillStyle = '#101e2c';
    ctx.fillRect(54, y, W - 108, 37);
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#c7dbed';
    ctx.fillText(label, 69, y + 19, 400);
    ctx.textAlign = 'right';
    ctx.fillStyle = ally.light;
    ctx.fillText('我方  ' + ours, 656, y + 19, 164);
    ctx.fillStyle = enemy.light;
    ctx.fillText('敌方  ' + theirs, 828, y + 19, 164);
    y += 40;
  }

  // Footer watermark
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9fbdbd';
  ctx.font = '600 15px system-ui, sans-serif';
  const dur = Math.max(0, Math.floor(matchData.durationSec || 0));
  ctx.fillText(`九门护禾  ·  用时 ${Math.floor(dur / 60)}分${dur % 60}秒  ·  jacen789.github.io`, W * 0.5, H - 56);

  return canvas;
}

export function downloadBattlePoster(matchData, filename = `battle-of-kunlun-v${APP_VERSION}.png`) {
  const canvas = renderBattlePoster(matchData);
  if (!canvas) return false;
  const triggerDataUrl = () => {
    if (typeof canvas.toDataURL !== 'function') return false;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = filename;
    document.body?.appendChild?.(a);
    a.click();
    a.remove?.();
    return true;
  };
  if (typeof canvas.toBlob === 'function') {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        triggerDataUrl();
        return;
      }
      if (typeof File === 'function' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const file = new File([blob], filename, { type: 'image/png' });
        const status = await shareContent({ title: '昆仑对战战报', files: [file] });
        if (status === 'shared' || status === 'cancelled') return;
      }
      downloadBlob(blob, filename);
    }, 'image/png');
    return true;
  }
  return triggerDataUrl();
}
