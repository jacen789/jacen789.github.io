import { localBattleLog, validBattleEntry } from '../core/battle-log.js';
import { teamPalette } from '../core/roster.js';
import { streakLabel } from '../core/battle-guide.js';
import { showBossEvent, showStructureBeam, showStructureEvent } from '../engine/objectives.js';
import {
  HERO_ROSTER,
  RAINBOW,
  SKILL_CONFIG,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { replaySwing } from '../engine/melee.js';
import { showShotContact } from '../engine/world-vfx.js';
import { rnd } from './codec.js';

const PICK_KEYS = Object.keys(SKILL_TYPES);
const LOG_BATCH = 24;

// Use the ordered channel, outside the replaceable 16-effect window.
// Each side has its own numbering, so a missing number cannot give away
// a hunt that happened beyond the fog of war.
export function sendBattleUpdates(ctrl) {
  const logs = ctrl.world?.battleLogs;
  if (!ctrl.host || !logs || !ctrl.transport.clients.size) return;
  const count = logs[0].length + logs[1].length;
  if (count === ctrl.sentLogCount) return;
  for (const client of ctrl.transport.clients.values()) {
    const player = ctrl.world.getHumanMech(client.id);
    const log = logs[player?.team];
    if (!log) continue;
    let start = client.logCursor || 0;
    while (start < log.length) {
      const rows = log.slice(start, start + LOG_BATCH);
      ctrl.transport.sendOnChannel(client, { type: 'battle-log', round: ctrl.round, start, rows }, true);
      start += rows.length;
    }
    client.logCursor = start;
  }
  ctrl.sentLogCount = count;
}

export function receiveBattleUpdates(ctrl, msg) {
  if (ctrl.host || !ctrl.match || msg.round !== ctrl.round) return false;
  const world = ctrl.world;
  const log = localBattleLog(world);
  const { start, rows } = msg;
  if (!log || start !== log.length || !Array.isArray(rows) || !rows.length ||
      rows.length > LOG_BATCH || start + rows.length > 8192) return false;
  let since = log.at(-1)?.at ?? 0;
  for (const row of rows) {
    if (!validBattleEntry(row, since)) return false;
    since = row.at;
  }
  for (const { at, kind, team, actor, target, badge, minionStrike, ground } of rows) {
    const entry = { at, kind, team, actor, target };
    if (kind === 'hero') entry.badge = badge;
    if (minionStrike) entry.minionStrike = minionStrike;
    if (ground) {
      const { defender, hp, damage, normal } = ground;
      entry.ground = { defender, hp, damage, normal };
    }
    log.push(entry);
  }
  world.leaderboardDirty = true;
  return true;
}

export function pushNetEvent(ctrl, ev) {
  const m = ctrl.match;
  if (!ctrl.active || !ctrl.host || !m) return null;
  const entry = { id: ++m.eventSeq, ...ev };
  m.events.push(entry);
  if (m.events.length > 16) m.events.splice(0, m.events.length - 16);
  if (ctrl.connected) {
    ctrl.transport.sendAll({ type: 'ev', round: ctrl.round, events: [entry] }, true);
  }
  return entry;
}

export function flushWorldNetEvents(ctrl, netEvents) {
  if (!ctrl.host || !Array.isArray(netEvents)) return;
  for (const ev of netEvents) {
    if (ev.kind === 'fx') ctrl.pushFx(ev.fx, ev.pid, ev.x, ev.y, ev.val || 0);
    else if (ev.kind === 'kill') ctrl.pushKill(ev);
    else if (ev.kind === 'death') ctrl.pushDeath(ev.pid, ev.reason, ev.x, ev.y);
  }
}

export function recordKillFeedEntry(ctrl, ev) {
  const viewer = ctrl.world.getLocalMech()?.team;
  const killerTeam = ev.killerTeam ?? ctrl.players.find(p => p.id === ev.killer)?.team;
  if (killerTeam !== TEAM_BLUE && killerTeam !== TEAM_RED) return;
  const victimTeam = killerTeam === TEAM_BLUE ? TEAM_RED : TEAM_BLUE;
  const victimName = ctrl.players.find(p => p.id === ev.victimId)?.name ||
    HERO_ROSTER[ev.victimHeroIdx]?.name || teamPalette(victimTeam, viewer).name + '神兽';
  const comboText = ev.combo >= 2 ? ` ×${ev.combo}` : '';
  const killerName = ctrl.playerName(ev.killer);
  ctrl.killFeed.push({
    id: ev.id,
    killer: ev.killer,
    victim: ev.victim,
    combo: ev.combo || 1,
    time: performance.now(),
    color: teamPalette(killerTeam, viewer).color,
    msg: `⚔️ ${killerName} 击杀了 ${victimName}${comboText}`,
  });
  if (ctrl.killFeed.length > 4) ctrl.killFeed.shift();
  if (!ctrl.host) {
    ctrl.onKillFeed({
      killerName,
      killerTeam,
      victimName,
      victimTeam,
      streak: ev.combo || 1,
      firstBlood: Boolean(ev.firstBlood),
      shutdown: ev.shutdown || 0,
      isLocalInvolved: ev.killer === ctrl.localId || ev.victimId === ctrl.localId,
    });
  }
}

export function processNetEvents(ctrl, events) {
  const w = ctrl.world;
  if (!w) return;
  const local = w.getLocalMech();
  const lx = local?.x ?? 0;
  const ly = local?.y ?? 0;

  for (const ev of events || []) {
    if (!ev || ev.id <= ctrl.seenEventId) continue;
    ctrl.seenEventId = ev.id;
    if (ev.k === 'kill') {
      recordKillFeedEntry(ctrl, ev);
      w.spawnBurst(ev.x, ev.y, RAINBOW, 22);
      w.shockwaves.push({ x: ev.x, y: ev.y, radius: 10, maxRadius: 128, color: '#fde047', alpha: 0.95 });
      if (ev.killer === ctrl.localId) {
        ctrl.onSound('slay');
        ctrl.onVibrate([25, 25, 40]);
        w.pushShake(10, 0.32);
        const mine = local?.kills ?? 0;
        const myTeamIdx = local?.team === TEAM_RED ? 1 : 0;
        const scoreVal = (local && Array.isArray(w.teamKills) && w.teamKills[myTeamIdx] > 0) ? w.teamKills[myTeamIdx] : mine;
        const verb = ev.victim === 'opp' ? '💥 击杀对手' : '💥 击杀敌方';
        w.addPopup(ev.x, ev.y, `${verb} ×${ev.combo || 1} · 团队 ${scoreVal} 击杀`, '#fde047', 1.3, 1.45);
      }
    } else if (ev.k === 'die') {
      w.spawnBurst(ev.x, ev.y, RAINBOW, 18);
      w.shockwaves.push({ x: ev.x, y: ev.y, radius: 10, maxRadius: 110, color: '#94a3b8', alpha: 0.85 });
      if (ev.who === ctrl.localId) {
        ctrl.onSound('gameover');
        ctrl.onVibrate([30, 20, 40]);
        w.pushShake(8, 0.3);
        if (local) local.deathReason = ev.reason;
      }
    } else if (ev.k === 'fx') {
      if (ev.fx === 'towerShot') {
        const tower = w.structures[ev.c];
        if (tower && !tower.destroyed) showStructureBeam(tower, ev.x, ev.y);
      } else if (ev.fx === 'siege' || ev.fx === 'breach' || ev.fx === 'unseal') {
        showStructureEvent(w, w.structures[ev.c], ev.fx);
      } else if (ev.fx === 'boss') {
        showBossEvent(w, w.neutrals[ev.c.index], ev.c);
      } else if (ev.fx === 'mine') {
        const { radius, team } = ev.c;
        w.addShockwave(ev.x, ev.y, radius, '#f97316', 'blaze', { team, radius: 16, alpha: .96, decay: 1.9, speed: 12 });
        w.addGroundDecal(ev.x, ev.y, radius * .65);
        w.spawnBurst(ev.x, ev.y, '#f97316', 18);
        const intensity = Math.max(0, 1 - Math.hypot(ev.x - lx, ev.y - ly) / 1000);
        if (intensity >= 0.08) ctrl.onSound('explosion', intensity);
        if (intensity > 0.25) w.pushShake(Math.min(3.5, 3.5 * intensity), 0.14);
      } else if (ev.fx === 'wave') {
        const { radius, color, style } = ev.c;
        if (style === 'dance' && ev.who === ctrl.localId && local?.ownSkill === 'dance') {
          ctrl.onSound('danceStep');
        }
        const opts = { team: ev.c.team, charged: !!ev.c.charged };
        if (ev.c.hoof) Object.assign(opts, { hoof: ev.c.hoof, radius: 11, alpha: .9 });
        w.addShockwave(ev.x, ev.y, radius, color, style, opts);
      } else if (ev.fx === 'contact') {
        showShotContact(w, ev.x, ev.y, ev.c);
      } else if (ev.fx === 'link') {
        const { x, y, color, style, life } = ev.c;
        w.addVfxArc(ev.x, ev.y, x, y, color, style, life, ev.c.team);
      } else if (ev.fx === 'wake') {
        const cue = w.addCastFlare(ev.x, ev.y, '#90ffef', ev.c.angle, 'wake', .36);
        if (cue) cue.distance = ev.c.distance;
      } else if (ev.fx === 'shield' || ev.fx === 'block') {
        const shell = ev.fx === 'shield';
        if (!shell) w.spawnBurst(ev.x, ev.y, '#c2faff', 5, 1, { shape: 'spark' });
        else w.addShockwave(ev.x, ev.y, ev.c || SKILL_CONFIG.shieldKnockRadius, '#f59e0b', 'shield',
          { radius: 16, alpha: .96, decay: 1.9 });
        if (ev.who === ctrl.localId) {
          ctrl.onSound('shieldBlock');
          ctrl.onVibrate(shell ? [18, 18, 28] : 12);
          if (shell) w.pushShake(8, 0.25);
          w.addPopup(ev.x, ev.y, '格挡', '#ffe5a2', 1, .56);
        }
      } else if (ev.fx === 'ring') {
        w.shockwaves.push({ x: ev.x, y: ev.y, radius: 16, maxRadius: 96, color: '#38bdf8', alpha: 0.9 });
        if (ev.who === ctrl.localId) {
          ctrl.onSound('boostStart');
          ctrl.onVibrate(14);
          w.spawnBurst(ev.x, ev.y, RAINBOW, 12);
          w.addPopup(ev.x, ev.y, '乘风', '#7dd3fc', 1.18, 1.2);
        }
      } else if (ev.fx === 'ultCue') {
        if (local && local.team !== ev.c.team) {
          ctrl.onSound('enemyUlt', { skill: HERO_ROSTER[ev.c.heroIdx].skill, x: ev.x, y: ev.y });
        }
      } else if (ev.fx === 'skill') {
        const skId = PICK_KEYS[ev.c] || 'shield';
        const meta = SKILL_TYPES[skId];
        if (meta) {
          w.spawnBurst(ev.x, ev.y, meta.color, 12);
          if (ev.who === ctrl.localId) {
            ctrl.onSound('spellblade', { skill: skId, slot: 2 });
            ctrl.onVibrate(14);
            w.addPopup(ev.x, ev.y, meta.name, meta.color, 1, .72);
          }
        }
      } else if (ev.fx === 'drum') {
        const { team, radius, life } = ev.c;
        const flight = w.castFlares.find(f => f.kind === 'landing' && f.team === team &&
          HERO_ROSTER[f.heroIdx]?.skill === 'pulse');
        if (flight) Object.assign(flight, { x: ev.x, y: ev.y, radius, charged: true, life: Math.min(flight.life, life) });
      } else if (ev.fx === 'takeoff') {
        const { team, radius, heroIdx } = ev.c;
        const kit = HERO_ROSTER[heroIdx]?.skills;
        const skill = kit?.[ev.c.slot] || kit?.find(s => s.dashDist);
        if (!skill) continue;
        const cue = w.addCastFlare(ev.x, ev.y, skill.color, null, 'landing', skill.dashDur);
        if (cue) Object.assign(cue, { radius, team, heroIdx, wallPass: skill.wallPass });
      } else if (ev.fx === 'kit') {
        if (ev.who === ctrl.localId) {
          ctrl.onSound('spellblade', { skill: local?.ownSkill, slot: ev.c });
          ctrl.onVibrate(ev.c === 2 ? 14 : 10);
        }
      } else if (ev.fx === 'firstBlood') {
        ctrl.onSound('streak', 3);
        const fbName = ev.who >= 0 ? ctrl.playerName(ev.who) : (HERO_ROSTER[ev.c]?.name || '神兽');
        w.showBanner(`首杀 · ${fbName}`, '#fde047', 2.4);
      } else if (ev.fx === 'botKill') {
        const { killerHeroIdx: kIdx, victimHeroIdx: vIdx, killerTeam: kTeam, victimTeam: vTeam } = ev.c;
        const kHero = HERO_ROSTER[kIdx];
        const vHero = HERO_ROSTER[vIdx];
        const kName = kHero?.name || '神兽';
        const vName = ctrl.players.find(p => p.id === ev.who)?.name || vHero?.name || '神兽';
        w.pushKillFeed?.({
          killerName: kName,
          killerTeam: kTeam,
          victimName: vName,
          victimTeam: vTeam,
          streak: 0,
          firstBlood: false,
          isLocalInvolved: ev.who === ctrl.localId,
        });
        ctrl.killFeed.push({
          id: ev.id,
          killer: -1,
          victim: 'bot',
          combo: 0,
          time: performance.now(),
          color: teamPalette(kTeam, local?.team).light,
          msg: `${teamPalette(kTeam, local?.team).orb}${kName} 击败 ${vName}`,
        });
        if (ctrl.killFeed.length > 4) ctrl.killFeed.shift();
      } else if (ev.fx === 'warp') {
        w.shockwaves.push({ x: ev.x, y: ev.y, radius: 18, maxRadius: 120, color: '#f59e0b', alpha: 0.95 });
        w.spawnBurst(ev.x, ev.y, RAINBOW, 14);
        if (ev.who === ctrl.localId) {
          ctrl.onSound('warp');
          ctrl.onVibrate(18);
          const exit = w.portals?.find(p => Math.hypot(p.x - ev.x, p.y - ev.y) < 180);
          if (exit) w.addPopup(ev.x, ev.y, exit.lair + '岸', exit.color, .8, 1);
        }
      } else if (ev.fx === 'barrage' && ev.who === ctrl.localId) {
        ctrl.onSound('arrow');
      } else if (ev.fx === 'sniper' && (ev.who === ctrl.localId || Math.hypot(ev.x - lx, ev.y - ly) < 850)) {
        ctrl.onSound('sniper');
      } else if (ev.fx === 'streak' && ev.who === ctrl.localId) {
        ctrl.onSound('streak', ev.c || 3);
        w.showBanner(streakLabel(ev.c || 3), '#fde047', 2.2);
      } else if (ev.fx === 'phase' && ev.who === ctrl.localId) {
        ctrl.onSound('phase');
        ctrl.onVibrate(20);
        w.pushShake(4.5, 0.14);
      } else if ((ev.fx === 'slashHit' || ev.fx === 'slashCut') && ev.who === ctrl.localId) {
        ctrl.onSound('slashCut');
        ctrl.onVibrate([22, 15, 28]);
        w.pushShake(7, 0.2);
        w.addPopup(ev.x, ev.y, `经验 −${ev.c || 0}`, '#fda4af', 1.15, 1.3);
      } else if (ev.fx === 'phaseReady' && ev.who === ctrl.localId && local) {
        local.skillReadyTimers[2] = 1.1;
      } else if (ev.fx === 'graze' && ev.who === ctrl.localId) {
        ctrl.onSound('graze');
        w.addPopup(ev.x, ev.y, '擦身', '#7dd3fc', 0.95, 0.78);
      } else if (ev.fx === 'aaSlash') {
        replaySwing(w, ev.x, ev.y, ev.c);
      }
    }
  }
}

export { rnd };
