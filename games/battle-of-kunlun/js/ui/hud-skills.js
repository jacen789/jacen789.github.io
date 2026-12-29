import { keyLabel } from './key-layout.js';
import { isRaining } from '../core/river-weather.js';
import { glideSource, isOnWater, zoneContains } from '../core/valley.js';
import { hiddenFrom } from '../core/team-sight.js';
import { MOUNTAIN_PASSES, blocksRepair } from '../core/mountain-passes.js';
import { dryReeds } from '../core/reeds.js';
import { artContacts, planArt } from '../core/art-targets.js';
import { canFlyOverWall, fireSteps, getSkillAimSpec, isMechIntangible, planCast, salvoTarget } from '../core/skill-targeting.js';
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

// The pad answers "when can I cast again?" Active effects already have
// their own clocks below the map. An ally's shield must never hide a ready F.
function cooldownText(seconds) {
  if (seconds > 3) return Math.ceil(seconds) + 's';
  return (Math.ceil(seconds * 10) / 10).toFixed(1) + 's';
}

// Reuse the tap plan, including intervening walls and visible blockers.
// No hint from a concealed or invulnerable opponent.
function wetContact(world, local, skill) {
  let plan;
  for (const enemy of world.mechs || []) {
    if (enemy.team === local.team || isMechIntangible(enemy)) continue;
    const reach = (skill.dashDist || skill.range || 0) + skill.radius;
    if (Math.hypot(enemy.x - local.x, enemy.y - local.y) > reach ||
        hiddenFrom(world, enemy, local.team) || !isOnWater(world, enemy)) continue;
    plan ||= planArt(world, local, skill.slot, null, true);
    const hits = point => !(enemy.shieldTimer > (point.delay || skill.dashDur || 0)) &&
      artContacts(enemy, plan.sk.radius, point, plan.lines);
    if (plan.end ? hits(plan.end) : plan.points.some(hits)) return true;
  }
  return false;
}

// Trade the icon for one short, actionable cue inside the same button.
// The original name, key, hit box and cooldown all remain in place.
export function skyCue(world, local, skill) {
  if (skill.id === 'sniper_q' && canFlyOverWall(world, local, skill)) return '越墙';
  if (skill.id === 'sniper' && world.mechs) {
    const target = salvoTarget(world, local, getSkillAimSpec(local, 2, world).range, true);
    if (target && (target.voltStunTimer > 0 || isOnWater(world, target))) return '拉回';
  }
  if (skill.id === 'blaze_e' && !isRaining(world.weather) && world.mechs) {
    const { angle } = planCast(world, local, skill);
    if (fireSteps(world, local, skill, angle).some(p => dryReeds(world, p, local.team))) return '烧草';
  }
  if (skill.id === 'stone_q' && world.openPasses && MOUNTAIN_PASSES.some(pass =>
    (world.openPasses & pass.bit) && Math.hypot(pass.x - local.x, pass.y - local.y) <= skill.range &&
    world.hasSight?.(local.team, pass) && !world.mechs.some(m => !m.dead &&
      !hiddenFrom(world, m, local.team) && blocksRepair(pass, m)))) return '补山';
  if (skill.id === 'stone_e' && world.zones?.some(z => z.kind === 'bank')) {
    const { target, end } = planArt(world, local, skill.slot, null, true);
    if (target && target.life > skill.dashDur && zoneContains(target, end)) return '石盾';
  }
  if (skill.id === 'drought_e' && wetContact(world, local, skill)) return '蒸伤';
  if (skill.id === 'flood_q' && wetContact(world, local, skill)) return '水盾';
  if (skill.id === 'venom_e' && wetContact(world, local, skill)) return '强拉';
  if (skill.id === 'venom' && wetContact(world, local, skill)) return '增伤';
  if (skill.id === 'barrage_e') {
    const source = glideSource(world, local);
    return source === 'night' ? '夜飞' : source === 'water' ? '借水' : '';
  }
  if (skill.id === 'frost_q' && isRaining(world.weather)) return '蓄水';
  if (skill.id === 'pulse_e' && !local.landing && isRaining(world.weather) && !(local.skillCooldowns?.[0] > 0)) return '借雨';
  if (skill.id === 'pulse_q' && local.landing?.skill.id === 'pulse_e' && !local.landing.charged) return '接鼓';
  return '';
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
  const local = world.getLocalMech?.();
  const hIdx = local?.heroIdx ?? world.preferredHeroIdx ?? DEFAULT_HERO_IDX;
  const hero = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
  const kit = getHeroKit(hIdx);
  hud.syncPortal(world, local);
  syncRecall(hud, world, local);
  const showCooldowns = !world.practice || world.practice.liveCooldowns;
  const disabled = world.state !== 'playing' || Boolean(local?.dead);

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
    const cue = local && !disabled && !cooling ? skyCue(world, local, sk) : '';
    const status = cooling ? cooldownText(cdVal) : coiled ? '已盘尾，长钩就绪' : cue || '就绪';
    const flags =
      (coiled ? 1 : 0) |
      (cooling ? 2 : 0) |
      (ready ? 4 : 0) |
      (denied ? 8 : 0) |
      (queued ? 16 : 0) |
      (disabled ? 32 : 0) |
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
      if (ui.status) ui.status.textContent = status;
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
      ui.btn.setAttribute('aria-disabled', String(disabled));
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
      (disabled ? 32 : 0) |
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
      ui.btn.setAttribute('aria-disabled', String(disabled));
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
    const empowered = !disabled && aaCombo >= 2;
    const cooling = !disabled && aaCd > 0.04;
    const aaFlags = (empowered ? 1 : 0) | (cooling ? 2 : 0) | (disabled ? 4 : 0);
    const assisted = isAssisted(world, local);
    const blessed = hasBlessing(world, local);
    const aaKey = keyLabel('J') + `${hero.idx}:${role}:${assisted}:${blessed}:${world.awaitingPilot}`;
    const aaDash = String(Math.round(326.73 * Math.min(1, aaCd / Math.max(0.2, cfg.cd || 0.6))));

    if (c.attackKey !== aaKey) {
      c.attackKey = aaKey;
      drawEmblem(ui.icon, 'attack');
      ui.btn.classList.toggle('assisted', assisted);
      ui.btn.classList.toggle('ready-to-start', Boolean(assisted && world.awaitingPilot));
      if (ui.title) ui.title.textContent = assisted ? '普攻' : cfg.name || '普攻';
      const hint = assisted ? '按住普攻或 J 自动前进，松手停下。' : `J / 鼠标左键 · ${cfg.name} · ${cfg.desc || ''}`;
      ui.btn.setAttribute('title', keyLabel(hint) + (blessed ? '新手护佑 · 每四击触发灵爆。' : ''));
      if (ui.pips[3]) ui.pips[3].hidden = !blessed;
      c.attackCombo = -1;
    }
    const count = blessed ? local.starCharge || 0 : aaCombo;
    if (c.attackCombo !== count) {
      c.attackCombo = count;
      for (let p = 0; p < ui.pips.length; p++) {
        ui.pips[p].classList.toggle('lit', p < count);
      }
      ui.btn.setAttribute('aria-description', blessed ? '新手护佑 · 灵爆已蓄能 ' + count + ' 格'
        : `${cfg.name}（${keyLabel('J')} / 左键）：${aaCombo >= 2 ? '第3击强化就绪' : '就绪'}`);
    }
    if (c.attackFlags !== aaFlags) {
      c.attackFlags = aaFlags;
      ui.btn.classList.toggle('empowered', empowered);
      ui.btn.classList.toggle('cooling', cooling);
      ui.btn.setAttribute('aria-disabled', String(disabled));
    }
    if (c.attackDash !== aaDash) {
      c.attackDash = aaDash;
      if (ui.ring) ui.ring.style.strokeDashoffset = aaDash;
    }
  }
}
