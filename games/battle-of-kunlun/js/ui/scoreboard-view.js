import { portraitPosition } from '../core/heroes.js';
import { fieldScoreRows } from '../core/match-score.js';
import { formatCombatantLabel, getLengthTier, teamPalette, teamRows } from '../core/roster.js';
import { HERO_ROSTER, ARENA_BASES, TEAM_BLUE, TEAM_RED } from '../core/constants.js';
import { escapeHtml } from '../core/math.js';
import { pilotSummary, formatElapsed } from '../core/battle-guide.js';
import { getTeamBase } from '../engine/objectives.js';
import { getMechLength } from '../engine/unit.js';

function domNode(doc, tag, className, ...children) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) {
      node.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
    }
  }
  return node;
}

export function fieldScoreNodes(doc, score, team) {
  return fieldScoreRows(score, team).map(({ label, ours, theirs }) =>
    domNode(doc, 'div', 'field-score-row',
      domNode(doc, 'span', '', label),
      domNode(doc, 'span', 'allies', '我方 ' + ours),
      domNode(doc, 'span', 'enemies', '敌方 ' + theirs)));
}

function makeDot(doc, color) {
  const dot = domNode(doc, 'span', 'lb-dot');
  dot.style.background = color || '#38bdf8';
  return dot;
}

function makeMvpTag(doc, badge) {
  return badge === 'MVP' || badge === 'SVP'
    ? domNode(doc, 'span', badge === 'MVP' ? 'mvp-tag' : 'svp-tag', badge)
    : null;
}

function _buildGameOverMvpRow(doc, e, myTeam) {
  const label = formatCombatantLabel(e.name, e.heroName, { selfSuffix: true, isSelf: Boolean(e.isSelf) });
  return domNode(
    doc,
    'div',
    `go-mvp-row${e.isSelf ? ' is-self' : ''}`,
    domNode(
      doc,
      'span',
      'go-mvp-hero',
      domNode(doc, 'span', '', `${teamPalette(e.team, myTeam).orb} ${e.icon || ''}${label}`),
      makeMvpTag(doc, e.mvpBadge),
    ),
    domNode(doc, 'span', 'go-mvp-kda', `${e.kills || 0}/${e.deaths || 0}/${e.assists || 0}`),
    domNode(doc, 'span', 'go-mvp-dmg', `${Math.round(e.damageDealt || 0)}伤`),
  );
}

export function renderGameOverModal(view, world, bestKills = 0, isNewBest = false) {
  if (!world || !view.elOvOver) return;
  const victory = Boolean(world.gameoverVictory);
  const reason = world.gameoverReason || '对局结束';
  const local = world.getLocalMech?.();
  const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
  const tk = Array.isArray(world.teamKills) ? world.teamKills : [0, 0];
  const defaultMax = ARENA_BASES?.[0]?.maxHp || 2400;
  const blueBase = getTeamBase(world, TEAM_BLUE);
  const redBase = getTeamBase(world, TEAM_RED);
  const bHp = blueBase ? Math.max(0, Math.ceil(blueBase.hp ?? 0)) : defaultMax;
  const rHp = redBase ? Math.max(0, Math.ceil(redBase.hp ?? 0)) : defaultMax;
  const len = local ? Math.max(getMechLength(local), local.maxLen || 5) : 5;

  if (view.elOverReason) {
    view.elOverReason.textContent = (victory ? '胜利' : '失利') + ' · ' + formatElapsed(world.simTime);
    view.elOverReason.title = reason;
    view.elOverReason.classList.toggle('danger', !victory);
  }
  if (view.elOverEyebrow) {
    const base = world.usedSoloAssist ? '5v5 · 单人辅助' : '5v5 · 昆仑双阙';
    view.elOverEyebrow.textContent = world.usedAIThisRun ? `${base} · 含 AI 托管` : base;
  }
  const beast = HERO_ROSTER[local?.heroIdx]?.name || '神兽';
  if (view.elOverHeading) view.elOverHeading.textContent = victory ? beast + '凯旋，敌方灵玉已破' : '我方灵玉失守，' + beast + '再战';
  const details = view.doc?.getElementById?.('go-stats');
  if (details) details.open = false;
  const card = view.elOvOver?.querySelector?.('.overlay-card');
  if (card) card.scrollTop = 0;
  if (view.elGoScore) {
    view.elGoScore.textContent = `${tk[myTeam] || 0} : ${tk[1 - myTeam] || 0}`;
    view.elGoScore.setAttribute('aria-label', `我方 ${tk[myTeam] || 0} 比 ${tk[1 - myTeam] || 0} 敌方`);
  }
  if (view.elGoSlays) view.elGoSlays.textContent = `${local?.kills || 0}/${local?.deaths || 0}/${local?.assists || 0}`;
  if (view.elGoLength) view.elGoLength.textContent = String(getLengthTier(len).level);
  if (view.elGoChain) view.elGoChain.textContent = `×${world.maxCombo || 0}`;

  if (view.elGoMvpTable) {
    const entries = teamRows(world.getLeaderboardEntries?.() || [], myTeam);
    const doc = view.doc;
    if (doc?.createElement && typeof view.elGoMvpTable.replaceChildren === 'function') {
      view.elGoMvpTable.replaceChildren(
        ...entries.map((e) => _buildGameOverMvpRow(doc, e, myTeam)),
        ...fieldScoreNodes(doc, world.fieldScore, myTeam),
      );
    } else if (!entries.length) {
      view.elGoMvpTable.textContent = '';
    } else {
      view.elGoMvpTable.innerHTML = entries.map((e) => {
        const label = formatCombatantLabel(e.name, e.heroName, { selfSuffix: true, isSelf: Boolean(e.isSelf) });
        const badge = e.mvpBadge === 'MVP' ? '<span class="mvp-tag">MVP</span>' : e.mvpBadge === 'SVP' ? '<span class="svp-tag">SVP</span>' : '';
        return `<div class="go-mvp-row${e.isSelf ? ' is-self' : ''}"><span class="go-mvp-hero"><span>${teamPalette(e.team, myTeam).orb} ${escapeHtml(e.icon || '')}${escapeHtml(label)}</span>${badge}</span><span class="go-mvp-kda">${e.kills}/${e.deaths}/${e.assists || 0}</span><span class="go-mvp-dmg">${Math.round(e.damageDealt || 0)}伤</span></div>`;
      }).join('');
    }
  }

  if (view.elGoTeamSummary) {
    view.elGoTeamSummary.textContent = victory
      ? '我方灵玉剩余 ' + (myTeam === TEAM_BLUE ? bHp : rHp) + ' 点生命'
      : '敌方灵玉剩余 ' + (myTeam === TEAM_BLUE ? rHp : bHp) + ' 点生命';
  }
  const summary = view.doc?.getElementById?.('go-pilot-summary');
  if (summary) summary.textContent = pilotSummary(local, victory, world.usedSoloAssist, myTeam === TEAM_BLUE ? redBase : blueBase);
  if (view.elGoNewBest) {
    view.elGoNewBest.classList.remove('ai-note');
    if (isNewBest) view.elGoNewBest.textContent = `🏆 刷新个人最高击杀记录 (${bestKills})！`;
    view.elGoNewBest.classList.toggle('hidden', !isNewBest);
  }
  view.elOvOver.classList.add('visible');
  view.elOvOver.setAttribute?.('aria-hidden', 'false');
}

function _buildLbRow(doc, e) {
  const badge = e.isSelf ? '我' : e.isHuman ? '玩家' : '';
  const portrait = domNode(doc, 'span', 'lb-portrait');
  portrait.style?.setProperty?.('--portrait', portraitPosition(e.heroIdx));
  portrait.setAttribute?.('aria-hidden', 'true');
  const label = formatCombatantLabel(e.name, e.heroName);
  const name = e.isHuman && e.name?.trim();
  const alias = name && name !== '我' && name !== e.heroName ? name : '';
  const tag = badge ? domNode(doc, 'span', 'lb-team-badge', badge) : null;
  const identity = domNode(doc, 'span', 'lb-identity',
    domNode(doc, 'span', 'lb-primary', alias ? null : tag,
      domNode(doc, 'span', 'lb-name', e.heroName || label), makeMvpTag(doc, e.mvpBadge)),
    alias ? domNode(doc, 'span', 'lb-player', tag, domNode(doc, 'span', 'lb-alias', alias)) : null,
  );
  identity.title = label;
  return domNode(
    doc,
    'div',
    `lb-row${e.isSelf ? ' is-self' : ''}${e.isAlly ? ' is-ally' : ' is-enemy'}${e.alive ? '' : ' is-dead'}`,
    domNode(
      doc,
      'span',
      'lb-hero',
      domNode(doc, 'span', 'lb-avatar', portrait,
        !e.alive && e.respawnTimer > 0 ? domNode(doc, 'span', 'lb-respawn-tag', `${Math.ceil(e.respawnTimer)}s`) : null),
      identity,
    ),
    domNode(doc, 'span', 'lb-tier', e.level || 1),
    domNode(doc, 'span', 'lb-kda', `${e.kills}/${e.deaths}/${e.assists || 0}`),
    domNode(doc, 'span', 'lb-dmg', Math.round(e.damageDealt || 0)),
    domNode(doc, 'span', 'lb-l', Math.max(0, (e.length ?? 5) - 5)),
  );
}

export function renderLeaderboard(view, world, force = false, fallbackColHeadHtml = '') {
  if (!world || !view.elLeaderboard || !view.elLbBody) return;
  const c = view._cache;
  const entries = world.getLeaderboardEntries?.() || [];
  const local = world.getLocalMech?.();
  const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
  const tk = Array.isArray(world.teamKills) ? world.teamKills : [0, 0];
  const allyKills = tk[myTeam] || 0;
  const enemyKills = tk[1 - myTeam] || 0;
  const myOrb = '🔵';
  const oppOrb = '🔴';

  const ts = `我方 ${allyKills} : ${enemyKills} 敌方`;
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
  const sig = `${myTeam}|${entries.map((e) => `${formatCombatantLabel(e.name, e.heroName)}:${e.level}:${e.kills}/${e.deaths}/${e.assists || 0}:${Math.round(e.damageDealt || 0)}:${e.length}:${e.alive ? 'up' : Math.ceil(e.respawnTimer || 0)}:${e.mvpBadge || ''}:${e.isAlly ? 1 : 0}`).join(';')}`;
  if (!force && sig === c.lbHtml) return;
  c.lbHtml = sig;

  const doc = view.doc;
  if (doc?.createElement && typeof view.elLbBody.replaceChildren === 'function') {
    const makeCol = (cls, label, list) =>
      domNode(
        doc,
        'div',
        'lb-col',
        domNode(doc, 'div', `lb-team-divider ${cls}`, `${label} (${list.length})`),
        domNode(doc, 'div', 'lb-head-row', ...['神兽', '等级', 'K/D/A', '伤害', '经验'].map((t) => domNode(doc, 'span', '', t))),
        ...list.map((e) => _buildLbRow(doc, e)),
      );
    view.elLbBody.replaceChildren(
      domNode(doc, 'div', 'lb-columns', makeCol('ally', '我方', allies), makeCol('enemy', '敌方', enemies)),
    );
    return;
  }

  const renderRow = (e) => {
    const badge = e.isSelf ? '我' : e.isHuman ? '👤' : e.isAlly ? '友' : '敌';
    const label = formatCombatantLabel(e.name, e.heroName);
    const rowCls = `lb-row${e.isSelf ? ' is-self' : ''}${e.isAlly ? ' is-ally' : ' is-enemy'}${e.alive ? '' : ' is-dead'}`;
    const respawnTag = !e.alive && (e.respawnTimer || 0) > 0 ? `<span class="lb-respawn-tag">⏳${Math.ceil(e.respawnTimer)}s</span>` : '';
    const mvp = e.mvpBadge === 'MVP' ? '<span class="mvp-tag">MVP</span>' : e.mvpBadge === 'SVP' ? '<span class="svp-tag">SVP</span>' : '';
    return `<div class="${rowCls}"><span class="lb-hero"><span class="lb-team-badge">${badge}</span><span class="lb-dot" style="background:${escapeHtml(e.color || '#38bdf8')}"></span><span class="lb-name">${escapeHtml(e.icon || '')}${escapeHtml(label)}</span>${respawnTag}${mvp}</span><span class="lb-tier">${escapeHtml(e.level || 1)}</span><span class="lb-kda">${e.kills}/${e.deaths}/${e.assists || 0}</span><span class="lb-dmg">${Math.round(e.damageDealt || 0)}</span><span class="lb-l">${Math.max(0, (e.length ?? 5) - 5)}</span></div>`;
  };

  view.elLbBody.innerHTML =
    `<div class="lb-columns"><div class="lb-col"><div class="lb-team-divider ally">${myOrb} 我方阵营 (${allies.length})</div>${fallbackColHeadHtml}${allies.map(renderRow).join('')}</div><div class="lb-col"><div class="lb-team-divider enemy">${oppOrb} 敌方阵营 (${enemies.length})</div>${fallbackColHeadHtml}${enemies.map(renderRow).join('')}</div></div>`;
}
