import { getSnakeLength } from '../engine/unit.js';
import { downloadBattlePoster } from '../platform/poster.js';

export function exportSoloBattlePoster(world, soloHeroIdx, soloTeam) {
  const local = world.getLocalSnake?.();
  const win = Boolean(world.gameoverVictory);
  const scoreOf = (p) =>
    (p.kills || 0) * 3 + (p.assists || 0) * 1.2 - (p.deaths || 0) * 1.5 + (p.damageDealt || 0) * 0.015;
  let players;
  const entries = world.getLeaderboardEntries?.();
  if (Array.isArray(entries) && entries.length > 0) {
    players = entries.map((e) => ({
      heroIdx: e.heroIdx,
      team: e.team,
      name: e.name,
      kills: e.kills || 0,
      deaths: e.deaths || 0,
      assists: e.assists || 0,
      damageDealt: e.damageDealt || 0,
      length: Math.max(5, e.length || 5),
      isSelf: Boolean(e.isSelf),
      mvpBadge: e.mvpBadge || '',
    }));
  } else {
    const snakes = Array.isArray(world.snakes) ? world.snakes : [];
    const myTeam = local?.team ?? soloTeam;
    const winTeam = win ? myTeam : 1 - myTeam;
    const mvp = snakes.filter((s) => s.team === winTeam).sort((a, b) => scoreOf(b) - scoreOf(a))[0];
    const svp = snakes.filter((s) => s.team !== winTeam).sort((a, b) => scoreOf(b) - scoreOf(a))[0];
    players = snakes
      .slice()
      .sort((a, b) => scoreOf(b) - scoreOf(a))
      .map((s) => ({
        heroIdx: s.heroIdx,
        team: s.team,
        name: s.name,
        kills: s.kills || 0,
        deaths: s.deaths || 0,
        assists: s.assists || 0,
        damageDealt: s.damageDealt || 0,
        length: Math.max(5, s.maxLen || getSnakeLength(s)),
        isSelf: Boolean(s === local),
        mvpBadge: s === mvp ? 'MVP' : s === svp ? 'SVP' : '',
      }));
  }
  const myRow = players.find((p) => p.isSelf);
  downloadBattlePoster({
    victory: win,
    heroIdx: local?.heroIdx ?? soloHeroIdx,
    coreMod: local?.coreMod ?? world.preferredCoreMod ?? 0,
    playerName: local?.name || '我',
    blueKills: world.teamKills?.[0] || 0,
    redKills: world.teamKills?.[1] || 0,
    kills: local?.kills || 0,
    deaths: local?.deaths || 0,
    assists: local?.assists || 0,
    damageDealt: local?.damageDealt || 0,
    healingDone: local?.healingDone || 0,
    maxLen: Math.max(5, local?.maxLen || 5, local ? getSnakeLength(local) : 5),
    maxCombo: world.maxCombo || 0,
    durationSec: world.simTime || world.elapsed || 0,
    reason: world.gameoverReason || '5v5 单人战役战报',
    mvpBadge: myRow?.mvpBadge || '',
    players,
  });
}

export function exportMultiplayerBattlePoster(world, multiplayer, soloHeroIdx, soloTeam, matchArg = null) {
  const m = matchArg || multiplayer?.match;
  if (!m) return;
  const local = world.getLocalSnake?.();
  const summaryPlayers = Array.isArray(m.summary?.players) ? m.summary.players : [];
  const me = summaryPlayers.find((p) => p.id === multiplayer.localId);
  const myTeam = me?.team ?? local?.team ?? soloTeam;
  const win =
    m.winnerTeam === 0 || m.winnerTeam === 1
      ? myTeam === m.winnerTeam
      : Boolean(m.winner === multiplayer.localId);
  const players = summaryPlayers.map((p) => ({
    heroIdx: p.heroIdx ?? p.color ?? 0,
    team: p.team ?? 0,
    name: p.name || '玩家',
    kills: p.kills || 0,
    deaths: p.deaths || 0,
    assists: p.assists || 0,
    damageDealt: p.damageDealt || 0,
    length: Math.max(5, p.maxLen || p.length || 5),
    isSelf: p.id === multiplayer.localId,
    mvpBadge: p.id === m.summary?.mvpId ? 'MVP' : p.id === m.summary?.svpId ? 'SVP' : '',
  }));
  const myRow = players.find((p) => p.isSelf);
  const rawDurationMs = m.summary?.duration || m.simTime || 0;
  downloadBattlePoster({
    victory: win,
    heroIdx: me?.heroIdx ?? me?.color ?? local?.heroIdx ?? soloHeroIdx,
    playerName: me?.name || multiplayer.playerName?.(multiplayer.localId) || '我',
    blueKills: world.teamKills?.[0] || 0,
    redKills: world.teamKills?.[1] || 0,
    kills: me?.kills ?? local?.kills ?? 0,
    deaths: me?.deaths ?? local?.deaths ?? 0,
    assists: me?.assists ?? local?.assists ?? 0,
    damageDealt: me?.damageDealt ?? local?.damageDealt ?? 0,
    healingDone: me?.healingDone ?? local?.healingDone ?? 0,
    maxLen: Math.max(5, me?.maxLen ?? me?.length ?? local?.maxLen ?? (local?.body ? local.body.length + 1 : 5)),
    maxCombo: Math.max(me?.maxCombo || 0, world.maxCombo || 0),
    durationSec: Math.round(rawDurationMs / 1000),
    reason: m.reason || '5v5 好友联机战报',
    mvpBadge: myRow?.mvpBadge || '',
    players,
  });
}

export function renderCareerModal(careerStore) {
  if (typeof document === 'undefined' || !careerStore) return;
  const s = careerStore.getSummary();
  const statsEl = document.getElementById('career-stats');
  if (statsEl) {
    const cards = [
      ['总场次', `${s.matches}`],
      ['胜率', `${s.winRate}% (${s.wins}胜)`],
      ['总 K/D/A', `${s.totalKills}/${s.totalDeaths}/${s.totalAssists}`],
      ['累计 MVP', `${s.totalMvps}`],
      ['最高连杀', `×${s.bestCombo}`],
      ['峰值星能', `${s.bestLength}`],
      ['联机对局', `${s.mpMatches}`],
      ['已解锁成就', `${s.unlockedCount}/${s.totalAchievements}`],
    ];
    statsEl.innerHTML = cards
      .map(([label, val]) => `<div class="career-stat-box"><span>${label}</span><strong>${val}</strong></div>`)
      .join('');
  }
  const achEl = document.getElementById('career-achievements');
  if (achEl) {
    achEl.innerHTML = s.achievements
      .map(
        (a) =>
          `<div class="career-ach${a.done ? ' unlocked' : ''}"><div><strong>${a.icon} ${a.name}</strong></div><div style="color:#94a3b8;margin-top:2px;">${a.desc}</div></div>`
      )
      .join('');
  }
}

export function openCareerModal(careerStore) {
  if (typeof document === 'undefined') return;
  renderCareerModal(careerStore);
  const el = document.getElementById('overlay-career');
  if (el) {
    el.classList.remove('hidden');
    el.classList.add('visible');
    el.setAttribute('aria-hidden', 'false');
  }
}

export function closeCareerModal() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('overlay-career');
  if (el) {
    el.classList.add('hidden');
    el.classList.remove('visible');
    el.setAttribute('aria-hidden', 'true');
  }
}

export function exportCareerCode(careerStore) {
  if (typeof document === 'undefined' || !careerStore) return;
  const code = careerStore.exportCode();
  const input = document.getElementById('career-code-input');
  const status = document.getElementById('career-transfer-status');
  if (input) {
    input.value = code;
    input.select?.();
  }
  try {
    navigator.clipboard?.writeText?.(code);
  } catch {}
  if (status) {
    status.style.color = '#86efac';
    status.textContent = '已生成离线同步码（并尝试复制到剪贴板），请妥善保存。';
  }
}

export function importCareerCode(careerStore, onImported = null) {
  if (typeof document === 'undefined' || !careerStore) return;
  const input = document.getElementById('career-code-input');
  const status = document.getElementById('career-transfer-status');
  const res = careerStore.importCode(input?.value || '');
  if (status) {
    status.style.color = res.ok ? '#86efac' : '#fda4af';
    status.textContent = res.ok ? '✅ 战绩导入成功！已与本地档案合并最大值。' : `❌ ${res.error}`;
  }
  if (res.ok) {
    renderCareerModal(careerStore);
    onImported?.(res);
  }
}
