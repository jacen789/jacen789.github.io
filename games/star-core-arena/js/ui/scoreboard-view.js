import {
  ARENA_BASES,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { escapeHtml } from '../core/math.js';
import { pilotSummary, formatElapsed } from '../core/battle-guide.js';
import { getTeamBase } from '../engine/objectives.js';
import { getSnakeLength } from '../engine/unit.js';

function _buildGameOverMvpRow(doc, e) {
  const row = doc.createElement('div');
  row.className = `go-mvp-row${e.isSelf ? ' is-self' : ''}`;

  const heroSpan = doc.createElement('span');
  heroSpan.className = 'go-mvp-hero';

  const dot = doc.createElement('span');
  dot.className = 'lb-dot';
  dot.style.background = e.color || '#38bdf8';

  const nameSpan = doc.createElement('span');
  const orb = e.team === TEAM_RED ? '🔴' : '🔵';
  nameSpan.textContent = `${orb} ${e.icon || ''}${e.name || '英雄'}`;

  heroSpan.append(dot, nameSpan);

  if (e.mvpBadge === 'MVP' || e.mvpBadge === 'SVP') {
    const tag = doc.createElement('span');
    tag.className = e.mvpBadge === 'MVP' ? 'mvp-tag' : 'svp-tag';
    tag.textContent = e.mvpBadge;
    heroSpan.append(tag);
  }

  const kdaSpan = doc.createElement('span');
  kdaSpan.className = 'go-mvp-kda';
  kdaSpan.textContent = `${e.kills || 0}/${e.deaths || 0}/${e.assists || 0}`;

  const dmgSpan = doc.createElement('span');
  dmgSpan.className = 'go-mvp-dmg';
  dmgSpan.textContent = `${Math.round(e.damageDealt || 0)}伤`;

  row.append(heroSpan, kdaSpan, dmgSpan);
  return row;
}

export function renderGameOverModal(view, world, bestKills = 0, isNewBest = false) {
  if (!world || !view.elOvOver) return;
  const victory = Boolean(world.gameoverVictory);
  const reason = world.gameoverReason || '对局结束';
  const local = world.getLocalSnake?.();
  const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
  const tk = Array.isArray(world.teamKills) ? world.teamKills : [0, 0];
  const bK = tk[0] || 0;
  const rK = tk[1] || 0;
  const defaultMax = ARENA_BASES?.[0]?.maxHp || 2400;
  const blueBase = getTeamBase(world, TEAM_BLUE);
  const redBase = getTeamBase(world, TEAM_RED);
  const bHp = blueBase ? Math.max(0, Math.ceil(blueBase.hp ?? 0)) : defaultMax;
  const rHp = redBase ? Math.max(0, Math.ceil(redBase.hp ?? 0)) : defaultMax;
  const len = local ? Math.max(getSnakeLength(local), local.maxLen || 5) : 5;
  const kills = local?.kills || 0;
  const deaths = local?.deaths || 0;
  const assists = local?.assists || 0;

  if (view.elOverReason) {
    view.elOverReason.textContent = (victory ? '胜利' : '失利') + ' · ' + formatElapsed(world.simTime);
    view.elOverReason.title = reason;
    view.elOverReason.classList.toggle('danger', !victory);
  }
  if (view.elOverEyebrow) {
    view.elOverEyebrow.textContent = world.usedSoloAssist ? '5v5 · 单人辅助' : '5v5 · 峡谷攻防';
  }
  if (view.elOverHeading) {
    view.elOverHeading.textContent = victory
      ? '攻破敌方水晶'
      : '我方水晶失守';
  }
  if (view.elGoScore) view.elGoScore.textContent = `🔵 ${bK} : ${rK} 🔴`;
  if (view.elGoSlays) view.elGoSlays.textContent = `${kills}/${deaths}/${assists}`;
  if (view.elGoLength) view.elGoLength.textContent = String(len);
  if (view.elGoChain) view.elGoChain.textContent = `×${world.maxCombo || 0}`;

  if (view.elGoMvpTable) {
    const entries = world.getLeaderboardEntries?.() || [];
    const doc = view.doc;
    if (doc?.createElement && typeof view.elGoMvpTable.replaceChildren === 'function') {
      const nodes = entries.map((e) => _buildGameOverMvpRow(doc, e));
      view.elGoMvpTable.replaceChildren(...nodes);
    } else if (entries.length === 0) {
      view.elGoMvpTable.textContent = '';
    } else {
      view.elGoMvpTable.innerHTML = entries.map((e) => {
        const badge = e.mvpBadge === 'MVP'
          ? '<span class="mvp-tag">MVP</span>'
          : e.mvpBadge === 'SVP'
            ? '<span class="svp-tag">SVP</span>'
            : '';
        return (
          `<div class="go-mvp-row${e.isSelf ? ' is-self' : ''}">` +
          `<span class="go-mvp-hero"><span class="lb-dot" style="background:${escapeHtml(e.color || '#38bdf8')}"></span><span>${e.team === TEAM_RED ? '🔴' : '🔵'} ${escapeHtml(e.icon || '')}${escapeHtml(e.name)}</span>${badge}</span>` +
          `<span class="go-mvp-kda">${e.kills}/${e.deaths}/${e.assists || 0}</span>` +
          `<span class="go-mvp-dmg">${Math.round(e.damageDealt || 0)}伤</span>` +
          `</div>`
        );
      }).join('');
    }
  }

  if (view.elGoTeamSummary) {
    const myBaseHp = myTeam === TEAM_BLUE ? bHp : rHp;
    const oppBaseHp = myTeam === TEAM_BLUE ? rHp : bHp;
    view.elGoTeamSummary.textContent = victory ? '我方水晶剩余 ' + myBaseHp + ' 点生命'
      : '敌方水晶剩余 ' + oppBaseHp + ' 点生命';
  }
  const summary = view.doc?.getElementById?.('go-pilot-summary');
  if (summary) summary.textContent = pilotSummary(local, victory, world.usedSoloAssist);
  if (view.elGoNewBest) {
    view.elGoNewBest.classList.remove('ai-note');
    if (isNewBest) {
      view.elGoNewBest.textContent = `🏆 刷新个人最高击杀记录 (${bestKills})！`;
      view.elGoNewBest.classList.remove('hidden');
    } else {
      view.elGoNewBest.classList.add('hidden');
    }
  }
  view.elOvOver.classList.add('visible');
  view.elOvOver.setAttribute?.('aria-hidden', 'false');
}

function _buildLbHeadRow(doc) {
  const head = doc.createElement('div');
  head.className = 'lb-head-row';
  for (const label of ['英雄', '阶', 'K/D/A', '伤害', '星能']) {
    const span = doc.createElement('span');
    span.textContent = label;
    head.append(span);
  }
  return head;
}

function _buildLbRow(doc, e) {
  const badge = e.isSelf ? '我' : e.isHuman ? '👤' : e.isAlly ? '友' : '敌';
  const row = doc.createElement('div');
  row.className = `lb-row${e.isSelf ? ' is-self' : ''}${e.isAlly ? ' is-ally' : ' is-enemy'}${e.alive ? '' : ' is-dead'}`;

  const heroCell = doc.createElement('span');
  heroCell.className = 'lb-hero';

  const teamBadge = doc.createElement('span');
  teamBadge.className = 'lb-team-badge';
  teamBadge.textContent = badge;

  const dot = doc.createElement('span');
  dot.className = 'lb-dot';
  dot.style.background = e.color || '#38bdf8';

  const nameSpan = doc.createElement('span');
  nameSpan.className = 'lb-name';
  nameSpan.textContent = `${e.icon || ''}${e.name || '英雄'}`;

  heroCell.append(teamBadge, dot, nameSpan);

  if (!e.alive && (e.respawnTimer || 0) > 0) {
    const respTag = doc.createElement('span');
    respTag.className = 'lb-respawn-tag';
    respTag.textContent = `⏳${Math.ceil(e.respawnTimer)}s`;
    heroCell.append(respTag);
  }
  if (e.mvpBadge === 'MVP' || e.mvpBadge === 'SVP') {
    const mvpTag = doc.createElement('span');
    mvpTag.className = e.mvpBadge === 'MVP' ? 'mvp-tag' : 'svp-tag';
    mvpTag.textContent = e.mvpBadge;
    heroCell.append(mvpTag);
  }

  const tier = doc.createElement('span');
  tier.className = 'lb-tier';
  tier.textContent = e.shortTier || '1-1';

  const kda = doc.createElement('span');
  kda.className = 'lb-kda';
  kda.textContent = `${e.kills}/${e.deaths}/${e.assists || 0}`;

  const dmg = doc.createElement('span');
  dmg.className = 'lb-dmg';
  dmg.textContent = String(Math.round(e.damageDealt || 0));

  const lenEl = doc.createElement('span');
  lenEl.className = 'lb-l';
  lenEl.textContent = String(e.length ?? 5);

  row.append(heroCell, tier, kda, dmg, lenEl);
  return row;
}

export function renderLeaderboard(view, world, force = false, fallbackColHeadHtml = '') {
  if (!world || !view.elLeaderboard || !view.elLbBody) return;
  const c = view._cache;
  const entries = world.getLeaderboardEntries?.() || [];
  const local = world.getLocalSnake?.();
  const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
  const tk = Array.isArray(world.teamKills) ? world.teamKills : [0, 0];
  const allyKills = myTeam === TEAM_BLUE ? (tk[0] || 0) : (tk[1] || 0);
  const enemyKills = myTeam === TEAM_BLUE ? (tk[1] || 0) : (tk[0] || 0);
  const myOrb = myTeam === TEAM_RED ? '🔴' : '🔵';
  const oppOrb = myTeam === TEAM_RED ? '🔵' : '🔴';

  const ts = `${myOrb} 我方 ${allyKills} : ${enemyKills} 敌方 ${oppOrb}`;
  if (view.elLbTeamScore && c.lbScore !== ts) {
    c.lbScore = ts;
    view.elLbTeamScore.textContent = ts;
  }

  if (view.elLbToggle && c.lbExpanded !== view.leaderboardExpanded) {
    c.lbExpanded = view.leaderboardExpanded;
    view.elLbToggle.setAttribute('aria-expanded', String(view.leaderboardExpanded));
  }

  if (!view.leaderboardExpanded && !force) return;

  const allies = entries.filter((e) => e.isAlly);
  const enemies = entries.filter((e) => !e.isAlly);
  const sig = `${myTeam}|${entries.map((e) => `${e.name}:${e.shortTier}:${e.kills}/${e.deaths}/${e.assists || 0}:${Math.round(e.damageDealt || 0)}:${e.length}:${e.alive ? 1 : Math.ceil(e.respawnTimer || 0)}:${e.mvpBadge || ''}:${e.isAlly ? 1 : 0}`).join(';')}`;

  if (!force && sig === c.lbHtml) return;
  c.lbHtml = sig;

  const doc = view.doc;
  if (doc?.createElement && typeof view.elLbBody.replaceChildren === 'function') {
    const columns = doc.createElement('div');
    columns.className = 'lb-columns';

    const makeCol = (cls, label, list) => {
      const col = doc.createElement('div');
      col.className = 'lb-col';
      const div = doc.createElement('div');
      div.className = `lb-team-divider ${cls}`;
      div.textContent = `${label} (${list.length})`;
      col.append(div, _buildLbHeadRow(doc), ...list.map((e) => _buildLbRow(doc, e)));
      return col;
    };

    columns.append(
      makeCol('ally', `${myOrb} 我方阵营`, allies),
      makeCol('enemy', `${oppOrb} 敌方阵营`, enemies)
    );
    view.elLbBody.replaceChildren(columns);
    return;
  }

  const renderRow = (e) => {
    const badge = e.isSelf ? '我' : e.isHuman ? '👤' : e.isAlly ? '友' : '敌';
    const rowCls = `lb-row${e.isSelf ? ' is-self' : ''}${e.isAlly ? ' is-ally' : ' is-enemy'}${e.alive ? '' : ' is-dead'}`;
    const respawnTag = !e.alive && (e.respawnTimer || 0) > 0
      ? `<span class="lb-respawn-tag">⏳${Math.ceil(e.respawnTimer)}s</span>`
      : '';
    const mvp = e.mvpBadge === 'MVP'
      ? '<span class="mvp-tag">MVP</span>'
      : e.mvpBadge === 'SVP'
        ? '<span class="svp-tag">SVP</span>'
        : '';
    return (
      `<div class="${rowCls}">` +
      `<span class="lb-hero"><span class="lb-team-badge">${badge}</span><span class="lb-dot" style="background:${escapeHtml(e.color || '#38bdf8')}"></span><span class="lb-name">${escapeHtml(e.icon || '')}${escapeHtml(e.name)}</span>${respawnTag}${mvp}</span>` +
      `<span class="lb-tier">${escapeHtml(e.shortTier || '1-1')}</span>` +
      `<span class="lb-kda">${e.kills}/${e.deaths}/${e.assists || 0}</span>` +
      `<span class="lb-dmg">${Math.round(e.damageDealt || 0)}</span>` +
      `<span class="lb-l">${e.length}</span>` +
      `</div>`
    );
  };

  view.elLbBody.innerHTML =
    `<div class="lb-columns">` +
    `<div class="lb-col">` +
    `<div class="lb-team-divider ally">${myOrb} 我方阵营 (${allies.length})</div>` +
    fallbackColHeadHtml +
    allies.map(renderRow).join('') +
    `</div>` +
    `<div class="lb-col">` +
    `<div class="lb-team-divider enemy">${oppOrb} 敌方阵营 (${enemies.length})</div>` +
    fallbackColHeadHtml +
    enemies.map(renderRow).join('') +
    `</div>` +
    `</div>`;
}
