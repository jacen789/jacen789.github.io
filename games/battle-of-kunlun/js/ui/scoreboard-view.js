import { portraitPosition } from '../core/heroes.js';
import { fieldScoreRows, jadeResult } from '../core/match-score.js';
import { formatCombatantLabel, getLengthTier, teamPalette, teamRows, REPORT_SORT, reportSides, reportValue } from '../core/roster.js';
import { CORE_MODULES, HERO_ROSTER, SOLO_LEVELS, TEAM_BLUE } from '../core/constants.js';
import { escapeHtml } from '../core/math.js';
import { pilotSummary, formatElapsed } from '../core/battle-guide.js';
import { getTeamBase, remainingJadeHp } from '../engine/objectives.js';
import { canFollowAlly } from '../engine/world-camera.js';
import { audience, screenSubject } from '../core/director.js';
import { beastPassage } from './field-notes.js';
import { keyLabel } from './key-layout.js';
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

export function fieldScoreNodes(doc, score, team, sides = ['我方', '敌方']) {
  return fieldScoreRows(score, team).map(({ label, ours, theirs }) =>
    domNode(doc, 'div', 'field-score-row',
      domNode(doc, 'span', '', label),
      domNode(doc, 'span', 'allies', sides[0] + ' ' + ours),
      domNode(doc, 'span', 'enemies', sides[1] + ' ' + theirs)));
}

function makeMvpTag(doc, badge) {
  return badge === 'MVP' || badge === 'SVP'
    ? domNode(doc, 'span', badge === 'MVP' ? 'mvp-tag' : 'svp-tag', badge)
    : null;
}

function endStats(e) {
  const seal = (CORE_MODULES[e.coreMod] || CORE_MODULES[0]).shortName;
  const level = e.level || getLengthTier(e.length || 5).level;
  const healing = Math.round(e.healingDone || 0);
  const aid = Math.min(healing, Math.round(e.allyHealing || 0));
  const fields = [
    '伤害 ' + Math.round(e.damageDealt || 0),
    '治疗 ' + healing,
    '助疗 ' + aid,
    '攻城 ' + Math.round(e.siegeDamage || 0),
    '经验 ' + Math.max(0, (e.length || 5) - 5),
  ];
  if (e.mitigatedDamage) fields.push('抵挡 ' + e.mitigatedDamage);
  if (e.bossClaims) fields.push('首领 ' + e.bossClaims);
  if (e.fangClaims) fields.push('夺牙 ' + e.fangClaims);
  const label = e.isSelf && e.heroName ? e.heroName + ' · ' + (e.name && e.name !== e.heroName ? e.name : '我')
    : formatCombatantLabel(e.name, e.heroName);
  return { kit: level + ' 级 · ' + seal, fields, label };
}

function _buildGameOverMvpRow(doc, e, myTeam) {
  const { kit, fields, label } = endStats(e);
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
    domNode(doc, 'span', 'go-mvp-kit', kit),
    domNode(doc, 'span', 'go-mvp-kda', `${e.kills || 0}/${e.deaths || 0}/${e.assists || 0}`),
    domNode(doc, 'div', 'go-mvp-fields', ...fields.map(text => domNode(doc, 'span', '', text))),
  );
}

export function bindReportSort(doc, select, draw) {
  if (!select) return draw('role');
  if (!select.options.length) {
    for (const [key, name] of Object.entries(REPORT_SORT)) {
      const opt = domNode(doc, 'option', '', name);
      opt.value = key;
      select.append(opt);
    }
  }
  select.value = 'role';
  select.onchange = () => draw(select.value);
  draw('role');
}

function reportColumn(doc, rows, side, label, metric) {
  const head = domNode(doc, 'div', 'report-row report-head',
    domNode(doc, 'b', '', label), domNode(doc, 'span', '', '等级'),
    domNode(doc, 'span', '', 'K / D / A'), domNode(doc, 'span', '', REPORT_SORT[metric]));
  const group = domNode(doc, 'section', 'report-side ' + side, head);
  group.setAttribute('aria-label', label);
  for (const e of rows) {
    const h = HERO_ROSTER[e.heroIdx];
    const img = domNode(doc, 'i', 'lb-portrait');
    img.style.setProperty('--portrait', portraitPosition(h.idx));
    const lead = domNode(doc, 'div', 'report-name', img,
      domNode(doc, 'span', 'report-role', h.roleLabel),
      domNode(doc, 'b', '', h.name), makeMvpTag(doc, e.mvpBadge));
    if (e.isSelf) lead.append(domNode(doc, 'small', 'report-self', '我'));
    const row = domNode(doc, 'div', 'report-row report-player' + (e.isSelf ? ' is-self' : ''), lead,
      domNode(doc, 'span', 'report-level', reportValue(e, 'level')),
      domNode(doc, 'span', 'report-kda', [e.kills, e.deaths, e.assists].join('/')),
      domNode(doc, 'strong', 'report-result', reportValue(e, metric)));
    row.dataset.role = h.role;
    row.dataset.hero = h.idx;
    group.append(row);
  }
  return group;
}

function drawFinalReport(view, world, entries, team, watching) {
  const doc = view.doc;
  const lineups = doc.getElementById('go-lineups');
  const names = watching ? ['蓝方', '红方'] : ['我方', '敌方'];
  // The projection has ended. No bot is the viewer, even if it occupied
  // the temporary pilot seat. Keep the last camera's side on the left.
  if (watching) entries = entries.map(e => ({ ...e, isSelf: false, name: e.heroName }));
  bindReportSort(doc, doc.getElementById('report-sort'), order => {
    const metric = ['role', 'level', 'kills', 'assists'].includes(order) ? 'damageDealt' : order;
    const sides = reportSides(entries, team, order);
    lineups.dataset.order = order;
    lineups.replaceChildren(...sides.map((rows, i) =>
      reportColumn(doc, rows, i ? 'enemies' : 'allies', names[i], metric)));
    view.elGoMvpTable.replaceChildren(
      ...sides.map((rows, i) => domNode(doc, 'section', i ? 'enemies' : 'allies',
        domNode(doc, 'h3', '', names[i]), ...rows.map(e => _buildGameOverMvpRow(doc, e, team)))),
      ...fieldScoreNodes(doc, world.fieldScore, team, names));
    doc.getElementById('report-extra').scrollTop = 0;
  });
}

export function renderGameOverModal(view, world, bestKills = 0, isNewBest = false) {
  if (!world || !view.elOvOver) return;
  const victory = Boolean(world.gameoverVictory);
  const watching = view.elOvOver.hasAttribute?.('data-watching');
  const result = watching ? (victory ? '蓝方胜' : '红方胜') : victory ? '胜利' : '失利';
  const reason = world.gameoverReason || '对局结束';
  const local = screenSubject(world);
  const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
  const tk = Array.isArray(world.teamKills) ? world.teamKills : [0, 0];
  const len = local ? Math.max(getMechLength(local), local.maxLen || 5) : 5;

  if (view.elOverReason) {
    view.elOverReason.textContent = result + ' · ' + formatElapsed(world.simTime) +
      (world.soloBlessing ? ' · 护佑局' : '');
    view.elOverReason.title = reason;
    view.elOverReason.classList.toggle('danger', !victory);
  }
  if (view.elOverEyebrow) {
    const name = SOLO_LEVELS[world.difficulty]?.name || '标准';
    const base = world.soloBlessing ? '新手护佑 · 不计战绩' : '5v5 · ' + name + (world.usedSoloAssist ? ' · 操作辅助' : '');
    view.elOverEyebrow.textContent = world.usedAIThisRun ? `${base} · 含 AI 托管` : base;
  }
  const beast = HERO_ROSTER[local?.heroIdx]?.name || '神兽';
  if (view.elOverHeading) view.elOverHeading.textContent = watching
    ? (victory ? '红方木禾已断' : '蓝方木禾已断') : victory ? beast + '凯旋，敌方木禾已断' : '我方木禾失守，' + beast + '再战';
  const details = view.doc?.getElementById?.('go-stats');
  if (details) details.open = false;
  const card = view.elOvOver?.querySelector?.('.overlay-card');
  if (card) card.scrollTop = 0;
  if (view.elGoScore) {
    view.elGoScore.textContent = `${tk[myTeam] || 0} : ${tk[1 - myTeam] || 0}`;
    view.elGoScore.setAttribute('aria-label', `${watching ? '蓝方' : '我方'} ${tk[myTeam] || 0} 比 ${tk[1 - myTeam] || 0} ${watching ? '红方' : '敌方'}`);
  }
  if (view.elGoSlays) view.elGoSlays.textContent = `${local?.kills || 0}/${local?.deaths || 0}/${local?.assists || 0}`;
  if (view.elGoLength) view.elGoLength.textContent = String(getLengthTier(len).level);
  if (view.elGoChain) view.elGoChain.textContent = `×${world.reportSubject?.maxStreak ?? world.maxCombo ?? 0}`;

  if (view.elGoMvpTable) {
    const entries = teamRows(world.getLeaderboardEntries?.() || [], myTeam);
    const doc = view.doc;
    if (doc?.getElementById?.('go-lineups')) {
      drawFinalReport(view, world, entries, myTeam, watching);
    } else if (!entries.length) {
      view.elGoMvpTable.textContent = '';
    } else {
      view.elGoMvpTable.innerHTML = entries.map((e) => {
        const { kit, fields, label } = endStats(e);
        const badge = e.mvpBadge === 'MVP' ? '<span class="mvp-tag">MVP</span>' : e.mvpBadge === 'SVP' ? '<span class="svp-tag">SVP</span>' : '';
        return `<div class="go-mvp-row${e.isSelf ? ' is-self' : ''}">
          <span class="go-mvp-hero"><span>${teamPalette(e.team, myTeam).orb} ${escapeHtml(e.icon || '')}${escapeHtml(label)}</span>${badge}</span>
          <span class="go-mvp-kit">${escapeHtml(kit)}</span>
          <span class="go-mvp-kda">${e.kills || 0}/${e.deaths || 0}/${e.assists || 0}</span>
          <div class="go-mvp-fields">${fields.map(text => '<span>' + escapeHtml(text) + '</span>').join('')}</div>
        </div>`;
      }).join('');
    }
  }

  if (view.elGoTeamSummary) {
    const hp = remainingJadeHp(world, victory ? myTeam : 1 - myTeam);
    view.elGoTeamSummary.textContent = watching ? jadeResult(hp, victory).replace('我方', '蓝方').replace('敌方', '红方') : jadeResult(hp, victory);
  }
  const summary = view.doc?.getElementById?.('go-pilot-summary');
  if (summary) summary.textContent = pilotSummary(local, victory, world.usedSoloAssist, getTeamBase(world, 1 - myTeam));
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
  const mod = CORE_MODULES[e.coreMod] || CORE_MODULES[0];
  const seal = domNode(doc, 'small', 'lb-seal ' + mod.id, mod.shortName);
  seal.title = mod.name + ' · ' + mod.desc;
  const healing = Math.round(e.healingDone || 0);
  const aid = Math.min(healing, Math.round(e.allyHealing || 0));
  const help = aid > 0 ? domNode(doc, 'small', 'lb-aid', aid) : null;
  if (help) help.title = '为队友恢复 ' + aid + ' 点生命';
  return domNode(
    doc,
    'button',
    `lb-row${e.isSelf ? ' is-self' : ''}${e.isAlly ? ' is-ally' : ' is-enemy'}${e.alive ? '' : ' is-dead'}`,
    domNode(
      doc,
      'span',
      'lb-hero',
      domNode(doc, 'span', 'lb-avatar', portrait,
        !e.alive && e.respawnTimer > 0 ? domNode(doc, 'span', 'lb-respawn-tag', `${Math.ceil(e.respawnTimer)}s`) : null),
      identity,
    ),
    domNode(doc, 'span', 'lb-tier', e.level || 1, seal),
    domNode(doc, 'span', 'lb-kda', `${e.kills}/${e.deaths}/${e.assists || 0}`, help),
    domNode(doc, 'span', 'lb-dmg', Math.round(e.damageDealt || 0),
      healing ? domNode(doc, 'small', 'lb-heal', healing) : null),
    domNode(doc, 'span', 'lb-l', Math.max(0, (e.length ?? 5) - 5)),
  );
}

const slot = e => e.team + '-' + e.heroIdx;

function bindRow(view, world, e) {
  const doc = view.doc;
  const row = _buildLbRow(doc, e);
  row.type = 'button';
  row.setAttribute('aria-expanded', 'false');
  view.lbRows.set(slot(e), row);
  row.addEventListener('click', () => {
    const old = view.lbInsight;
    old?.row.setAttribute('aria-expanded', 'false');
    old?.tip.remove();
    view.lbInsight = null;
    if (old?.row === row) return;
    const { tactic } = beastPassage(HERO_ROSTER[e.heroIdx].skill);
    const follow = domNode(doc, 'button', 'lb-follow', '跟随');
    follow.type = 'button';
    follow.hidden = !canFollowAlly(world) || (!audience(world) && (!e.isAlly || e.isSelf || row.classList.contains('is-dead')));
    follow.addEventListener('click', () => view.onFollowAlly?.(e.heroIdx));
    const tip = domNode(doc, 'div', 'lb-insight', domNode(doc, 'span', '', keyLabel(tactic)), follow);
    row.setAttribute('aria-expanded', 'true');
    row.after(tip);
    tip.scrollIntoView({ block: 'nearest' });
    view.lbInsight = { row, tip, follow };
  });
  return row;
}

export function renderLeaderboard(view, world, force = false, fallbackColHeadHtml = '') {
  if (!world || !view.elLeaderboard || !view.elLbBody) return;
  const c = view._cache;
  const entries = world.getLeaderboardEntries?.() || [];
  const local = screenSubject(world);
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
  const watching = canFollowAlly(world);
  const sig = `${myTeam}|${watching}|${entries.map((e) => `${formatCombatantLabel(e.name, e.heroName)}:${e.level}:${e.coreMod}:${e.healingDone}:${e.allyHealing}:${e.kills}/${e.deaths}/${e.assists || 0}:${Math.round(e.damageDealt || 0)}:${e.length}:${e.alive ? 'up' : Math.ceil(e.respawnTimer || 0)}:${e.mvpBadge || ''}:${e.isAlly ? 1 : 0}`).join(';')}`;
  if (!force && sig === c.lbHtml) return;
  c.lbHtml = sig;

  const doc = view.doc;
  if (doc?.createElement && typeof view.elLbBody.replaceChildren === 'function') {
    // A kill can reorder both columns during a press. Keep the buttons,
    // keyboard focus and the open hint in place until the next opening.
    const rows = view.lbRows;
    if (!force && rows?.size === entries.length && entries.every(e => rows.has(slot(e)))) {
      for (const e of entries) {
        const row = rows.get(slot(e));
        const fresh = _buildLbRow(doc, e);
        row.className = fresh.className;
        row.replaceChildren(...fresh.children);
        if (view.lbInsight?.row === row) {
          view.lbInsight.follow.hidden = !watching || (!audience(world) && (!e.isAlly || e.isSelf || !e.alive));
        }
      }
      return;
    }
    view.lbInsight = null;
    view.lbRows = new Map();
    const makeCol = (cls, label, list) =>
      domNode(
        doc,
        'div',
        'lb-col',
        domNode(doc, 'div', `lb-team-divider ${cls}`, `${label} (${list.length})`),
        domNode(doc, 'div', 'lb-head-row',
          domNode(doc, 'span', '', '点看招式'),
          domNode(doc, 'span', '', '等级', domNode(doc, 'small', '', '灵印')),
          domNode(doc, 'span', '', 'K/D/A', domNode(doc, 'small', 'lb-aid', '助疗')),
          domNode(doc, 'span', '', '伤害', domNode(doc, 'small', 'lb-heal', '总治疗')),
          domNode(doc, 'span', '', '经验')),
        ...list.map(e => bindRow(view, world, e)),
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
    const seal = CORE_MODULES[e.coreMod] || CORE_MODULES[0];
    return `<div class="${rowCls}"><span class="lb-hero"><span class="lb-team-badge">${badge}</span><span class="lb-dot" style="background:${escapeHtml(e.color || '#38bdf8')}"></span><span class="lb-name">${escapeHtml(e.icon || '')}${escapeHtml(label)}</span>${respawnTag}${mvp}</span><span class="lb-tier">${escapeHtml(e.level || 1)}<small class="lb-seal ${seal.id}">${seal.shortName}</small></span><span class="lb-kda">${e.kills}/${e.deaths}/${e.assists || 0}<small class="lb-aid">${Math.round(e.allyHealing || 0)}</small></span><span class="lb-dmg">${Math.round(e.damageDealt || 0)}<small class="lb-heal">${Math.round(e.healingDone || 0)}</small></span><span class="lb-l">${Math.max(0, (e.length ?? 5) - 5)}</span></div>`;
  };

  view.elLbBody.innerHTML =
    `<div class="lb-columns"><div class="lb-col"><div class="lb-team-divider ally">${myOrb} 我方阵营 (${allies.length})</div>${fallbackColHeadHtml}${allies.map(renderRow).join('')}</div><div class="lb-col"><div class="lb-team-divider enemy">${oppOrb} 敌方阵营 (${enemies.length})</div>${fallbackColHeadHtml}${enemies.map(renderRow).join('')}</div></div>`;
}
