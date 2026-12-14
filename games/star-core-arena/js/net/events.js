import {
  HERO_ROSTER,
  RAINBOW,
  SKILL_CONFIG,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
  WIN_KILLS,
} from '../core/constants.js';
import { rnd } from './codec.js';

const PICK_KEYS = Object.keys(SKILL_TYPES);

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
    else if (ev.kind === 'kill') ctrl.pushKill(ev.pid, ev.victim, ev.x, ev.y, ev.streak || 1);
    else if (ev.kind === 'death') ctrl.pushDeath(ev.pid, ev.reason, ev.x, ev.y);
  }
}

export function recordKillFeedEntry(ctrl, ev) {
  const pal = ctrl.playerPalette(ev.killer);
  const kProf = ctrl.players.find((p) => p.id === ev.killer);
  const killerTeam = kProf?.team ?? (ev.killer === 0 ? TEAM_BLUE : TEAM_RED);
  const victimTeam = killerTeam === TEAM_BLUE ? TEAM_RED : TEAM_BLUE;
  const victimName = ev.victim === 'opp' ? '敌方英雄' : '敌方';
  const comboText = ev.combo >= 2 ? ` ×${ev.combo}` : '';
  const killerName = ctrl.playerName(ev.killer);
  ctrl.killFeed.push({
    id: ev.id,
    killer: ev.killer,
    victim: ev.victim,
    combo: ev.combo || 1,
    time: performance.now(),
    color: pal.main,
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
      firstBlood: false,
      isLocalInvolved: ev.killer === ctrl.localId || ev.victim === 'opp',
    });
  }
}

export function processNetEvents(ctrl, events) {
  const w = ctrl.world;
  if (!w) return;
  const local = w.getLocalSnake();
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
        const goalKills = ctrl.roomRules?.winKills || w.winKills || WIN_KILLS;
        const myTeamIdx = local?.team === TEAM_RED ? 1 : 0;
        const scoreVal = (local && Array.isArray(w.teamKills) && w.teamKills[myTeamIdx] > 0) ? w.teamKills[myTeamIdx] : mine;
        const verb = ev.victim === 'opp' ? '💥 击杀对手' : '💥 击杀敌方';
        w.addPopup(ev.x, ev.y - 14, `${verb} ×${ev.combo || 1} (${scoreVal}/${goalKills})`, '#fde047', 1.3, 1.45);
      }
    } else if (ev.k === 'die') {
      w.spawnBurst(ev.x, ev.y, RAINBOW, 18);
      w.shockwaves.push({ x: ev.x, y: ev.y, radius: 10, maxRadius: 110, color: '#94a3b8', alpha: 0.85 });
      if (ev.who === ctrl.localId) {
        ctrl.onSound('gameover');
        ctrl.onVibrate([30, 20, 40]);
        w.pushShake(8, 0.3);
        w.addPopup(ev.x, ev.y - 18, `💥 ${ev.reason} · 复活`, '#fda4af', 1.15, 1.35);
      }
    } else if (ev.k === 'fx') {
      if (ev.fx === 'mine') {
        w.shockwaves.push({ x: ev.x, y: ev.y, radius: 16, maxRadius: 95, color: '#f97316', alpha: 0.92 });
        w.spawnBurst(ev.x, ev.y, 0, 18);
        const intensity = Math.max(0, 1 - Math.hypot(ev.x - lx, ev.y - ly) / 1000);
        if (intensity >= 0.08) ctrl.onSound('explosion', intensity);
        if (intensity > 0.25) w.pushShake(Math.min(3.5, 3.5 * intensity), 0.14);
      } else if (ev.fx === 'pulse') {
        w.shockwaves.push({ x: ev.x, y: ev.y, radius: 18, maxRadius: 240, color: '#fb7185', alpha: 0.88 });
      } else if (ev.fx === 'shield') {
        w.shockwaves.push({ x: ev.x, y: ev.y, radius: 16, maxRadius: 110, color: '#f59e0b', alpha: 0.95 });
        if (ev.who === ctrl.localId) {
          ctrl.onSound('slay');
          ctrl.onVibrate([18, 18, 28]);
          w.pushShake(8, 0.25);
          w.addPopup(ev.x, ev.y - 20, '🛡️ 护盾抵挡致命撞击!', '#fbbf24', 1.25, 1.35);
        }
      } else if (ev.fx === 'ring') {
        w.shockwaves.push({ x: ev.x, y: ev.y, radius: 16, maxRadius: 96, color: '#38bdf8', alpha: 0.9 });
        if (ev.who === ctrl.localId) {
          ctrl.onSound('boostStart');
          ctrl.onVibrate(14);
          w.spawnBurst(ev.x, ev.y, RAINBOW, 12);
          w.addPopup(ev.x, ev.y - 16, '⚡ 星门加速!', '#7dd3fc', 1.18, 1.2);
        }
      } else if (ev.fx === 'skill') {
        const skId = PICK_KEYS[ev.c] || 'shield';
        const meta = SKILL_TYPES[skId];
        if (meta) {
          w.shockwaves.push({ x: ev.x, y: ev.y, radius: 14, maxRadius: 92, color: meta.color, alpha: 0.9 });
          w.spawnBurst(ev.x, ev.y, RAINBOW, 12);
          if (ev.who === ctrl.localId) {
            ctrl.onSound('boostStart');
            ctrl.onVibrate(14);
            w.addPopup(ev.x, ev.y - 18, `${meta.icon} ${meta.name} ${meta.duration || 6}s!`, meta.color, 1.22, 1.35);
          }
        }
      } else if (ev.fx === 'kit') {
        w.spawnBurst(ev.x, ev.y, RAINBOW, 10);
        if (ev.who === ctrl.localId) {
          ctrl.onSound('boostStart');
          ctrl.onVibrate(10);
        }
      } else if (ev.fx === 'firstBlood') {
        ctrl.onSound('streak', 3);
        const fbName = ev.who >= 0 ? ctrl.playerName(ev.who) : (HERO_ROSTER[ev.c]?.name || '英雄');
        w.showBanner(`🩸 第一滴血 · ${fbName} 率先破局！`, '#fde047', 2.4);
      } else if (ev.fx === 'botKill') {
        const kIdx = (ev.c || 0) & 0x0f;
        const kTeam = ((ev.c || 0) >> 4) & 1;
        const vIdx = ((ev.c || 0) >> 5) & 0x0f;
        const vTeam = ((ev.c || 0) >> 9) & 1;
        const kHero = HERO_ROSTER[kIdx];
        const vHero = HERO_ROSTER[vIdx];
        const kName = kHero?.name || '英雄';
        const vName = vHero?.name || '敌方';
        w.pushKillFeed?.({
          killerName: kName,
          killerTeam: kTeam,
          victimName: vName,
          victimTeam: vTeam,
          streak: 0,
          firstBlood: false,
          isLocalInvolved: false,
        });
        ctrl.killFeed.push({
          id: ev.id,
          killer: -1,
          victim: 'bot',
          combo: 0,
          time: performance.now(),
          color: kTeam === 0 ? '#7dd3fc' : '#fda4af',
          msg: `${kTeam === 0 ? '🔵' : '🔴'}${kName} 击败 ${vName}`,
        });
        if (ctrl.killFeed.length > 4) ctrl.killFeed.shift();
      } else if (ev.fx === 'warp') {
        w.shockwaves.push({ x: ev.x, y: ev.y, radius: 18, maxRadius: 120, color: '#e879f9', alpha: 0.95 });
        w.spawnBurst(ev.x, ev.y, RAINBOW, 14);
        if (ev.who === ctrl.localId) {
          ctrl.onSound('warp');
          ctrl.onVibrate(18);
          w.addPopup(ev.x, ev.y - 18, '🌌 空间跃迁!', '#e879f9', 1.2, 1.25);
        }
      } else if (ev.fx === 'barrage' && ev.who === ctrl.localId) {
        ctrl.onSound('arrow');
      } else if (ev.fx === 'sniper' && (ev.who === ctrl.localId || Math.hypot(ev.x - lx, ev.y - ly) < 850)) {
        ctrl.onSound('sniper');
      } else if (ev.fx === 'meteorWarn') {
        ctrl.onSound('warn');
        w.showBanner('☄️ 星核即将在金色信标降临！抢占星圈获强力赐福', '#fde047', 2.8);
      } else if (ev.fx === 'meteor') {
        w.shockwaves.push({ x: ev.x, y: ev.y, radius: 18, maxRadius: 215, color: '#fde047', alpha: 1 });
        w.spawnBurst(ev.x, ev.y, RAINBOW, 28);
        ctrl.onSound('meteor');
        w.pushShake(11, 0.35);
        w.showBanner('✨ 星核赐福降临！星圈内英雄获护盾、加速与强力成长', '#facc15', 2.8);
      } else if (ev.fx === 'streak' && ev.who === ctrl.localId) {
        ctrl.onSound('streak', ev.c || 3);
        w.showBanner(
          ev.c >= 8 ? `🌟 ${ev.c} 连杀 · 超神主宰!` :
          ev.c >= 5 ? '👑 五连绝世 · 势不可挡!' :
          ev.c === 4 ? '⚡ 四连超凡!' :
          '🔥 三连决胜!',
          '#fde047',
          2.2
        );
      } else if (ev.fx === 'phase' && ev.who === ctrl.localId) {
        ctrl.onSound('phase');
        ctrl.onVibrate(20);
        w.pushShake(4.5, 0.14);
      } else if ((ev.fx === 'slashHit' || ev.fx === 'slashCut') && ev.who === ctrl.localId) {
        ctrl.onSound('slashCut');
        ctrl.onVibrate([22, 15, 28]);
        w.pushShake(7, 0.2);
        w.addPopup(ev.x, ev.y - 16, `⚔️ 遭受重击 -${ev.c || 0}节!`, '#fda4af', 1.15, 1.3);
      } else if (ev.fx === 'phaseReady' && ev.who === ctrl.localId && local) {
        local.skillReadyTimers[2] = 1.1;
      } else if (ev.fx === 'graze' && ev.who === ctrl.localId) {
        ctrl.onSound('graze');
        w.addPopup(ev.x, ev.y - 20, `⚡ 闪避 +${SKILL_CONFIG.grazeGrowth || 1}能 · -${SKILL_CONFIG.grazeCdRefund || 0.45}s CD`, '#7dd3fc', 0.95, 0.78);
      } else if (ev.fx === 'aaSlash') {
        const packed = Number(ev.c || 0);
        const emp = (packed & 1) !== 0;
        const ang = Math.floor(packed / 2) / 100;
        w.addSlashArc?.(ev.x, ev.y, ang, emp ? 210 : 175, 1.92, emp ? '#fde047' : '#fb923c', emp, emp ? 0.25 : 0.18);
      }
    }
  }
}

export { rnd };
