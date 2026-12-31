import { keyLabel } from './key-layout.js';
import { skyCue } from './skill-opportunities.js';
export { skyCue };
import { canStartRecall } from '../engine/recall.js';
import { drawEmblem } from './emblems.js';
import { SKILL_TIPS } from './battle-tips.js';
import { canTravel, hasBlessing, isAssisted, portalAt } from '../core/battle-guide.js';
import {
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  SKILL_CONFIG,
  TEAM_BLUE,
  getHeroKit,
} from '../core/constants.js';
import { skillCooldown } from '../core/roster.js';
import { audience, screenSubject } from '../core/director.js';

// The pad answers "when can I cast again?" Active effects already have
// their own clocks below the map. An ally's shield must never hide a ready F.
function cooldownText(seconds) {
  if (seconds > 3) return Math.ceil(seconds) + 's';
  return (Math.ceil(seconds * 10) / 10).toFixed(1) + 's';
}

export function clearHudKillFeed(hud) {
  for (const tid of hud._killFeedTimers) clearTimeout(tid);
  hud._killFeedTimers.clear();
  hud._killFeedItems = [];
  if (!hud.elKillFeed) return;
  if (typeof hud.elKillFeed.replaceChildren === 'function') {
    hud.elKillFeed.replaceChildren();
  } else {
    hud.elKillFeed.textContent = '';
  }
}

export function pushHudKillFeed(hud, entry, myTeam = TEAM_BLUE) {
  if (!hud.elKillFeed || !hud.doc?.createElement || !entry) return;
  const item = hud.doc.createElement('div');
  const kTeamCls = entry.killerTeam === myTeam ? 'blue' : 'red';
  const vTeamCls = entry.victimTeam === myTeam ? 'blue' : 'red';
  const badge = entry.shutdown >= 3
    ? '💰 终结'
    : entry.streak >= 5
      ? '👑 五杀'
      : entry.streak === 4
        ? '⚡ 四杀'
        : entry.streak === 3
          ? '🔥 三杀'
          : entry.streak === 2
            ? '🔥 双杀'
            : entry.firstBlood
              ? '🩸 首杀'
              : '';
  item.className = `kf-item${entry.isLocalInvolved ? ' kf-local' : ''}`;

  const killerSpan = hud.doc.createElement('span');
  killerSpan.className = `kf-name ${kTeamCls}`;
  killerSpan.textContent = entry.killerName || '神兽';

  const vsSpan = hud.doc.createElement('span');
  vsSpan.className = 'kf-vs';
  vsSpan.textContent = badge || '⚔️';

  const victimSpan = hud.doc.createElement('span');
  victimSpan.className = `kf-name ${vTeamCls}`;
  victimSpan.textContent = entry.victimName || '敌方';

  if (typeof item.replaceChildren === 'function') {
    item.replaceChildren(killerSpan, vsSpan, victimSpan);
  } else {
    item.append(killerSpan, vsSpan, victimSpan);
  }
  hud.elKillFeed.appendChild(item);
  while (hud.elKillFeed.children.length > 3) {
    hud.elKillFeed.firstChild?.remove?.();
  }
  const fadeId = setTimeout(() => {
    hud._killFeedTimers.delete(fadeId);
    item.classList?.add?.('kf-out');
    const removeId = setTimeout(() => {
      hud._killFeedTimers.delete(removeId);
      item.remove?.();
    }, 260);
    hud._killFeedTimers.add(removeId);
  }, 3600);
  hud._killFeedTimers.add(fadeId);
}

export function syncHudPortal(hud, world, local) {
  if (!hud.portal) return;
  const entry = world.state === 'playing' && !world._camPeek?.active && portalAt(world, local);
  const exit = entry && world.portals[1 - entry.id];
  const action = !exit ? '' : entry.cd > 0 ? Math.ceil(entry.cd) + ' 秒'
    : canTravel(local, entry) ? '传送' : '未站稳';
  const direction = exit && ((exit.y > entry.y) === (local.team === TEAM_BLUE) ? '↘' : '↖');
  const key = exit ? action + direction + exit.lair : '';
  if (hud._cache.portal === key) return;
  hud._cache.portal = key;
  hud.portal.hidden = !exit;
  hud.portal.disabled = action !== '传送';
  if (!exit) return;
  hud.portalAction.textContent = action;
  hud.portalExit.textContent = direction + ' ' + exit.lair;
  hud.portal.style.setProperty('--exit', exit.color);
  hud.portal.title = keyLabel('G 传送到') + exit.lair + '巢穴附近';
  hud.portal.setAttribute('aria-label', hud.portal.title + (hud.portal.disabled ? ' · ' + action : ''));
}

function syncRecall(hud, world, unit) {
  if (!hud.recall) return;
  const left = Math.max(0, Math.ceil((unit?.recallTimer || 0) * 10 - 1e-8));
  const disabled = !unit || world.state !== 'playing' || (!left && !canStartRecall(unit));
  const key = disabled ? -1 : left;
  if (hud._cache.recall === key) return;
  hud._cache.recall = key;
  hud.recall.disabled = disabled;
  hud.recall.classList.toggle('returning', left > 0);
  hud.recallAction.textContent = left > 0 ? '取消' : '回城';
  hud.recallTime.textContent = left > 0 ? (left / 10).toFixed(1) : '';
  hud.recall.style.setProperty('--done', (left ? 100 - 10 * left / SKILL_CONFIG.recallSeconds : 0) + '%');
  hud.recall.title = left ? 'Z 取消回城' : 'Z 回城 · 站定三秒返回泉水';
  hud.recall.setAttribute('aria-label', left ? '取消回城' : '回城');
}

export function syncHudSkillPads(hud, world) {
  if (!world) return;
  const c = hud._cache;
  const local = screenSubject(world);
  const hIdx = local?.heroIdx ?? world.preferredHeroIdx ?? DEFAULT_HERO_IDX;
  const hero = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
  const kit = getHeroKit(hIdx);
  hud.syncPortal(world, local);
  syncRecall(hud, world, local);
  const showCooldowns = !world.practice || world.practice.liveCooldowns;
  const watching = audience(world)?.automatic === false;
  const disabled = (world.state !== 'playing' && !(watching && world.state === 'paused')) || Boolean(local?.dead);
  const locked = disabled || watching;
  if (c.watching !== watching) {
    c.watching = watching;
    for (const pad of [...hud.skillSlots, hud.recoverSlot, hud.attackSlot]) {
      if (pad?.btn) pad.btn.disabled = watching;
    }
  }

  let prompted = disabled || !local || local.recallTimer > 0 || local.aimingSkill || world._camPeek?.active;
  for (const ui of hud.skillSlots) {
    if (!ui?.btn) continue;
    const s = ui.slot;
    const sk = kit[s] || kit[2];
    const keyChar = keyLabel(sk.key || 'QEF'[s]);
    const cdVal = local && showCooldowns ? (local.skillCooldowns?.[s] || 0) : 0;
    const effCd = skillCooldown(sk, local);
    const cooling = cdVal > 0;
    const ready = Boolean(showCooldowns && local && (local.skillReadyTimers?.[s] || 0) > 0);
    const denied = Boolean(local && (local.skillDeniedTimers?.[s] || 0) > 0);
    const queued = Boolean(local && (local.skillBuffers?.[s] || 0) > 0);

    const coiled = sk.id === 'coil_q' && !disabled && !cooling && local?.tailReadyTimer > 0;
    const winding = watching && !disabled && s === 2 && local?.abilityWindup > 0;
    const cue = winding ? '蓄力' : prompted || cooling || queued ? '' : coiled ? '长钩' : skyCue(world, local, sk);
    if (cue || coiled) prompted = true;
    const status = cooling ? cooldownText(cdVal) : coiled ? '已盘尾，长钩就绪' : cue || '就绪';
    const flags =
      (coiled ? 1 : 0) |
      (cooling ? 2 : 0) |
      (ready ? 4 : 0) |
      (denied ? 8 : 0) |
      (queued ? 16 : 0) |
      (locked ? 32 : 0) |
      (cue ? 64 : 0);
    const dash = String(Math.round(326.73 * Math.min(1, cdVal / Math.max(1, effCd))));
    const keySig = `${hero.idx}:${sk.id}:${keyChar}`;

    if (c.skillKeys[s] !== keySig) {
      c.skillKeys[s] = keySig;
      drawEmblem(ui.icon, sk.id);
      if (ui.title) ui.title.textContent = sk.name || '技能';
      ui.btn.style?.setProperty?.('--hero-accent', sk.color || hero.main || '#38bdf8');
      ui.btn.setAttribute('title', `${keyChar} ${sk.name} · ${keyLabel(SKILL_TIPS[sk.id])}`);
      ui.btn.setAttribute('aria-label', `${keyChar} ${sk.name}`);
    }
    if (c.skillStatuses[s] !== status) {
      c.skillStatuses[s] = status;
      if (ui.status) ui.status.textContent = coiled ? '长钩' : status;
      ui.btn.setAttribute('aria-description', cooling ? '冷却 ' + status : status);
    }
    if (c.skillFlags[s] !== flags) {
      c.skillFlags[s] = flags;
      ui.btn.classList.toggle('coiled', coiled);
      ui.btn.classList.toggle('sky-cue', Boolean(cue));
      ui.btn.classList.toggle('cooling', cooling);
      ui.btn.classList.toggle('ready-flash', ready);
      ui.btn.classList.toggle('denied', denied);
      ui.btn.classList.toggle('queued', queued);
      ui.btn.setAttribute('aria-disabled', String(locked));
    }
    if (c.skillDashes[s] !== dash) {
      c.skillDashes[s] = dash;
      if (ui.ring) ui.ring.style.strokeDashoffset = dash;
    }
  }

  if (hud.recoverSlot?.btn) {
    const ui = hud.recoverSlot;
    const recCd = local && showCooldowns ? (local.recoverCd || 0) : 0;
    const recCooling = recCd > 0;
    const recReady = Boolean(showCooldowns && local && (local.recoverReadyTimer || 0) > 0);
    const recDenied = Boolean(local && (local.recoverDeniedTimer || 0) > 0);
    const recUrgent = !disabled && !recCooling && Boolean(local && local.maxHp > 0 && (local.hp / local.maxHp) <= 0.35);
    const recStatus = recCooling ? cooldownText(recCd) : recUrgent ? '回血!' : '就绪';
    const recFlags =
      (recCooling ? 2 : 0) |
      (recReady ? 4 : 0) |
      (recDenied ? 8 : 0) |
      (locked ? 32 : 0) |
      (recUrgent ? 64 : 0);
    const recDash = String(Math.round(326.73 * Math.min(1, recCd / Math.max(1, SKILL_CONFIG.recoverCd))));
    if (c.recoverStatus !== recStatus) {
      c.recoverStatus = recStatus;
      if (ui.status) ui.status.textContent = recStatus;
      ui.btn.setAttribute('aria-description', recCooling ? '冷却 ' + recStatus : recStatus);
    }
    if (c.recoverFlags !== recFlags) {
      c.recoverFlags = recFlags;
      ui.btn.classList.toggle('cooling', recCooling);
      ui.btn.classList.toggle('ready-flash', recReady);
      ui.btn.classList.toggle('denied', recDenied);
      ui.btn.classList.toggle('urgent', recUrgent);
      ui.btn.setAttribute('aria-disabled', String(locked));
    }
    if (c.recoverDash !== recDash) {
      c.recoverDash = recDash;
      if (ui.ring) ui.ring.style.strokeDashoffset = recDash;
    }
  }

  if (hud.attackSlot?.btn) {
    const ui = hud.attackSlot;
    const role = hero.role || 'mage';
    const cfg = hero.attack;
    const aaCd = local ? (local.attackCd || 0) : 0;
    const aaCombo = local ? (local.attackCombo || 0) : 0;
    const third = !disabled && aaCombo >= 2;
    const imbued = !disabled && local?.spellbladeTimer > 0;
    const empowered = third || imbued;
    const cooling = !disabled && aaCd > 0.04;
    const aaFlags = (third ? 1 : 0) | (imbued ? 8 : 0) | (cooling ? 2 : 0) | (locked ? 4 : 0);
    const assisted = isAssisted(world, local);
    const blessed = hasBlessing(world, local);
    const aaKey = keyLabel('J') + `${hero.idx}:${role}:${assisted}:${blessed}:${world.awaitingPilot}`;
    const aaDash = String(Math.round(326.73 * Math.min(1, aaCd / Math.max(0.2, cfg.cd || 0.6))));

    if (c.attackKey !== aaKey) {
      c.attackKey = aaKey;
      drawEmblem(ui.icon, 'attack');
      ui.btn.classList.toggle('assisted', assisted);
      ui.btn.classList.toggle('ready-to-start', Boolean(assisted && world.awaitingPilot));
      const hint = assisted ? '按住普攻或 J 自动前进，松手停下。' : `J / 鼠标左键 · ${cfg.name} · ${cfg.desc || ''}`;
      ui.btn.setAttribute('title', keyLabel(hint) + (blessed ? '新手护佑 · 每四击触发灵爆。' : ''));
      if (ui.pips[3]) ui.pips[3].hidden = !blessed;
      c.attackCombo = -1;
      c.attackFlags = null;
    }
    const count = blessed ? local.starCharge || 0 : aaCombo;
    const lit = !blessed && imbued ? count | 4 : count;
    if (c.attackCombo !== lit) {
      c.attackCombo = lit;
      for (let p = 0; p < ui.pips.length; p++) {
        ui.pips[p].classList.toggle('lit', p < count || (!blessed && p === 2 && imbued));
      }
      c.attackFlags = null;
    }
    if (c.attackFlags !== aaFlags) {
      c.attackFlags = aaFlags;
      const title = imbued ? (third ? '双强化' : '接普攻') : third ? '第三击' : assisted ? '普攻' : cfg.name;
      if (ui.title && ui.title.textContent !== title) ui.title.textContent = title;
      const state = imbued ? (third ? '第三击叠加招后强化' : '招后强化') : third ? '第三击强化' : '普攻';
      ui.btn.setAttribute('aria-description', cfg.name + ' · ' + state + (cooling ? ' · 冷却中' : ' · 就绪') +
        (blessed ? ' · 灵爆已蓄能 ' + count + ' 格' : ''));
      ui.btn.classList.toggle('combined', third && imbued);
      ui.btn.classList.toggle('empowered', empowered);
      ui.btn.classList.toggle('cooling', cooling);
      ui.btn.setAttribute('aria-disabled', String(locked));
    }
    if (c.attackDash !== aaDash) {
      c.attackDash = aaDash;
      if (ui.ring) ui.ring.style.strokeDashoffset = aaDash;
    }
  }
}
