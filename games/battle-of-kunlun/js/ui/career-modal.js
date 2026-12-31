import { CORE_MODULES, SOLO_LEVELS } from '../core/config.js';
import { HERO_ROSTER, portraitPosition } from '../core/heroes.js';
import { getLengthTier, getMechLength, matchRows } from '../core/roster.js';
import { computeMatchScore, objectiveStats, fieldScoreRows, remainingJadeHp } from '../core/match-score.js';
import { loadActivities } from '../platform/load-activities.js';

async function savePoster(report) {
  const features = await loadActivities();
  features?.downloadBattlePoster(report);
}

let _careerPreviousFocus = null;

export function exportSoloBattlePoster(world, soloHeroIdx, soloTeam, highContrast = false) {
  const local = world.reportSubject ?? world.getLocalMech?.();
  const myTeam = local?.team ?? soloTeam;
  const win = Boolean(world.gameoverVictory);
  let players;
  const entries = world.getLeaderboardEntries?.();
  if (Array.isArray(entries) && entries.length > 0) {
    players = entries.map((e) => ({
      heroIdx: e.heroIdx,
      team: e.team === myTeam ? 0 : 1,
      name: e.name,
      kills: e.kills || 0,
      deaths: e.deaths || 0,
      assists: e.assists || 0,
      damageDealt: e.damageDealt || 0,
      healingDone: e.healingDone || 0,
      coreMod: e.coreMod, allyHealing: e.allyHealing, ...objectiveStats(e),
      length: Math.max(5, e.length || 5),
      isSelf: Boolean(e.isSelf),
      mvpBadge: e.mvpBadge || '',
    }));
  } else {
    const mechs = Array.isArray(world.mechs) ? world.mechs : [];
    const winTeam = win ? myTeam : 1 - myTeam;
    const byScoreDesc = (a, b) => computeMatchScore(b) - computeMatchScore(a);
    const mvp = mechs.filter((s) => s.team === winTeam).sort(byScoreDesc)[0];
    const svp = mechs.filter((s) => s.team !== winTeam).sort(byScoreDesc)[0];
    players = mechs.slice()
      .sort(byScoreDesc)
      .map((s) => ({
        heroIdx: s.heroIdx,
        team: s.team === myTeam ? 0 : 1,
        name: s.name,
        kills: s.kills || 0,
        deaths: s.deaths || 0,
        assists: s.assists || 0,
        damageDealt: s.damageDealt || 0,
        healingDone: s.healingDone || 0,
        coreMod: s.coreMod, allyHealing: s.allyHealing, ...objectiveStats(s),
        length: Math.max(5, s.maxLen || getMechLength(s)),
        isSelf: Boolean(s === local),
        mvpBadge: s === mvp ? 'MVP' : s === svp ? 'SVP' : '',
      }));
  }
  const myRow = players.find((p) => p.isSelf);
  return savePoster({
    victory: win, highContrast,
    difficulty: world.difficulty,
    blessing: Boolean(world.soloBlessing),
    remainingJadeHp: remainingJadeHp(world, win ? myTeam : 1 - myTeam),
    usedAI: Boolean(world.usedAIThisRun || world.aiEnabled),
    heroIdx: local?.heroIdx ?? soloHeroIdx,
    coreMod: local?.coreMod ?? world.preferredCoreMod ?? 0,
    playerName: local?.name || '我',
    fieldRows: fieldScoreRows(world.fieldScore, myTeam),
    blueKills: world.teamKills?.[myTeam] || 0,
    redKills: world.teamKills?.[1 - myTeam] || 0,
    kills: local?.kills || 0,
    deaths: local?.deaths || 0,
    assists: local?.assists || 0,
    damageDealt: local?.damageDealt || 0,
    healingDone: local?.healingDone || 0,
    mitigatedDamage: myRow?.mitigatedDamage ?? local?.mitigatedDamage ?? 0,
    maxLen: Math.max(5, local?.maxLen || 5, local ? getMechLength(local) : 5),
    maxCombo: world.reportSubject?.maxStreak ?? world.maxCombo ?? 0,
    durationSec: world.simTime || world.elapsed || 0,
    reason: world.gameoverReason || '5v5 单人战役战报',
    mvpBadge: myRow?.mvpBadge || '',
    players,
  });
}

export function exportMultiplayerBattlePoster(world, multiplayer, soloHeroIdx, soloTeam, matchArg = null, highContrast = false) {
  const m = matchArg || multiplayer?.match;
  if (!m) return;
  const local = world.getLocalMech?.();
  const summaryPlayers = Array.isArray(m.summary?.players) ? m.summary.players : [];
  const me = summaryPlayers.find((p) => p.id === multiplayer.localId);
  const myTeam = me?.team ?? local?.team ?? soloTeam;
  const teamKills = m.summary?.teamKills ?? world.teamKills;
  const win =
    m.winnerTeam === 0 || m.winnerTeam === 1
      ? myTeam === m.winnerTeam
      : Boolean(m.winner === multiplayer.localId);
  const players = matchRows(m.summary, myTeam).map(p => ({
    ...p,
    team: p.team === myTeam ? 0 : 1,
    name: p.name || '玩家',
    isSelf: p.id === multiplayer.localId,
  }));
  const myRow = players.find((p) => p.isSelf);
  const rawDurationMs = m.summary?.duration || m.simTime || 0;
  return savePoster({
    victory: win, highContrast,
    multiplayer: true,
    difficulty: world.difficulty,
    coop: Number.isInteger(world.coopTeam),
    remainingJadeHp: m.summary?.remainingJadeHp,
    draw: m.winner === -1,
    usedAI: Boolean(world.usedAIThisRun || world.aiEnabled),
    heroIdx: me?.heroIdx ?? me?.color ?? local?.heroIdx ?? soloHeroIdx,
    coreMod: me?.coreMod ?? local?.coreMod ?? world.preferredCoreMod ?? 0,
    playerName: me?.name || multiplayer.playerName?.(multiplayer.localId) || '我',
    fieldRows: fieldScoreRows(m.summary?.fieldScore, myTeam),
    blueKills: teamKills?.[myTeam] || 0,
    redKills: teamKills?.[1 - myTeam] || 0,
    kills: me?.kills ?? local?.kills ?? 0,
    deaths: me?.deaths ?? local?.deaths ?? 0,
    assists: me?.assists ?? local?.assists ?? 0,
    damageDealt: me?.damageDealt ?? local?.damageDealt ?? 0,
    healingDone: me?.healingDone ?? local?.healingDone ?? 0,
    mitigatedDamage: me?.mitigatedDamage ?? local?.mitigatedDamage ?? 0,
    maxLen: Math.max(5, me?.maxLen ?? me?.length ?? local?.maxLen ?? (local ? getMechLength(local) : 5)),
    maxCombo: Math.max(me?.maxCombo || 0, world.maxCombo || 0),
    durationSec: Math.round(rawDurationMs / 1000),
    reason: m.reason || '5v5 好友联机战报',
    mvpBadge: myRow?.mvpBadge || '',
    players,
  });
}

function renderMastery(store, selectHero) {
  const section = document.getElementById('career-beasts');
  const list = document.getElementById('career-roster');
  if (!section || !list) return;
  const played = HERO_ROSTER.map(h => store.getHeroMastery(h.idx))
    .filter(m => m.matches > 0 || m.exp > 0)
    .sort((a, b) => b.matches - a.matches || b.exp - a.exp || a.heroIdx - b.heroIdx);
  section.hidden = !played.length;
  list.replaceChildren(...played.map(m => {
    const hero = HERO_ROSTER[m.heroIdx];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'career-pilot';
    btn.dataset.heroIdx = String(m.heroIdx);
    btn.style.setProperty('--portrait', portraitPosition(m.heroIdx));
    const name = document.createElement('strong');
    name.textContent = hero.name;
    const record = document.createElement('span');
    record.textContent = m.matches ? m.matches + ' 场 ' + m.wins + ' 胜' : hero.roleLabel;
    const level = document.createElement('span');
    level.textContent = m.title + ' · 熟练度 ' + m.exp;
    btn.append(name, record, level);
    btn.onclick = () => selectHero(m.heroIdx);
    return btn;
  }));
}

function renderRecent(matches = []) {
  const panel = document.getElementById('career-recent');
  if (!panel) return;
  panel.hidden = !matches.length;
  panel.open = false;
  const modes = { solo: '单人', versus: '对抗', coop: '同队' };
  panel.querySelector('summary').textContent = '最近战绩 · ' + matches.length + ' 场';
  panel.querySelector('ol').replaceChildren(...matches.map(match => {
    const { heroIdx, durationSec, win, kills, deaths, assists } = match;
    const row = document.createElement('li');
    const name = document.createElement('strong');
    const time = Math.floor(durationSec / 60) + ':' + String(durationSec % 60).padStart(2, '0');
    name.textContent = (win ? '胜' : '负') + ' · ' + HERO_ROSTER[heroIdx].name;
    if (win) name.className = 'won';
    const stats = document.createElement('span');
    stats.textContent = kills + ' / ' + deaths + ' / ' + assists;
    stats.setAttribute('aria-label', kills + ' 击败，' + deaths + ' 阵亡，' + assists + ' 助攻');
    const meta = document.createElement('small');
    meta.textContent = [modes[match.mode], SOLO_LEVELS[match.difficulty]?.name, time,
      match.usedAI && '曾托管', match.isMvp && 'MVP'].filter(Boolean).join(' · ');
    row.append(name, stats, meta);
    if (match.coreMod != null) {
      const details = document.createElement('small');
      details.textContent = [CORE_MODULES[match.coreMod].shortName, '伤害 ' + match.damageDealt,
        '治疗 ' + match.healingDone, '我方击败 ' + match.teamKills].join(' · ');
      row.append(details);
    }
    return row;
  }));
}

function renderCareerModal(careerStore, selectHero) {
  if (typeof document === 'undefined' || !careerStore) return;
  const s = careerStore.getSummary();
  renderMastery(careerStore, selectHero);
  renderRecent(s.recentMatches);
  const statsEl = document.getElementById('career-stats');
  if (statsEl) {
    const cards = [
      ['总场次', `${s.matches}`],
      ['胜场 / 胜率', s.wins + ' / ' + s.winRate + '%'],
      ['击败 / 阵亡 / 助攻', `${s.totalKills}/${s.totalDeaths}/${s.totalAssists}`],
      ['累计 MVP', `${s.totalMvps}`],
      ['最高连杀', `×${s.bestCombo}`],
      ['最高等级', s.matches > 0 ? String(getLengthTier(s.bestLength).level) : '0'],
      ['联机对局', `${s.mpMatches}`],
      ['解锁成就', `${s.unlockedCount}/${s.totalAchievements}`],
    ];
    if (s.soloLevels) {
      cards.push(['单人分档', '无托管']);
      for (const [id, level] of Object.entries(SOLO_LEVELS)) {
        const { wins, matches } = s.soloLevels[id];
        const rate = matches ? ' · ' + Math.round(wins * 100 / matches) + '%' : '';
        cards.push([level.name + rate, wins + ' 胜 / ' + matches + ' 场']);
      }
    }
    const statNodes = cards.map(([label, val]) => {
      const box = document.createElement('div');
      box.className = 'career-stat-box';
      const span = document.createElement('span');
      span.textContent = label;
      const strong = document.createElement('strong');
      strong.textContent = val;
      box.append(span, strong);
      return box;
    });
    statsEl.replaceChildren(...statNodes);
  }
  const achEl = document.getElementById('career-achievements');
  if (achEl) {
    const achNodes = s.achievements.map((a) => {
      const card = document.createElement('div');
      card.className = a.done ? 'career-ach unlocked' : 'career-ach';
      const strong = document.createElement('strong');
      strong.textContent = a.name;
      const desc = document.createElement('span');
      desc.textContent = a.desc;
      card.setAttribute('role', 'group');
      card.setAttribute('aria-label', a.done ? '已解锁' : '未解锁');
      card.append(strong, desc);
      return card;
    });
    achEl.replaceChildren(...achNodes);
  }
}

export function openCareerModal(careerStore, selectHero) {
  if (typeof document === 'undefined') return;
  _careerPreviousFocus = document.activeElement;
  renderCareerModal(careerStore, selectHero);
  const el = document.getElementById('overlay-career');
  if (el) {
    document.getElementById('overlay-start')?.setAttribute('inert', '');
    el.classList.remove('hidden');
    el.classList.add('visible');
    el.setAttribute('aria-hidden', 'false');
    for (const pane of el.querySelectorAll('.career-overview, #career-roster, .career-card')) pane.scrollTop = 0;
    const focusTarget = document.getElementById('btn-career-close') || el.querySelector('button, [href], input');
    focusTarget?.focus?.();
  }
}

export function closeCareerModal() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('overlay-career');
  if (el) {
    document.getElementById('overlay-start')?.removeAttribute('inert');
    el.classList.add('hidden');
    el.classList.remove('visible');
    el.setAttribute('aria-hidden', 'true');
  }
  if (_careerPreviousFocus && typeof _careerPreviousFocus.focus === 'function') {
    _careerPreviousFocus.focus();
  }
  _careerPreviousFocus = null;
}
