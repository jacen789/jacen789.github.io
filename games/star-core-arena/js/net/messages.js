import {
  CORE_MODULES,
  DEFAULT_HERO_SKIN,
  DUEL_EMOTES,
  HERO_ROSTER,
  MAX_ARENA_SNAKES,
  TEAM_BLUE,
  TEAM_RED,
  WIN_KILLS,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { findFreeHeroForTeam } from '../core/roster.js';
import {
  num,
  validEvent,
  validHistory,
  validMeta,
  validOver,
  validWorld,
} from './codec.js';
import { cleanName } from './room-view.js';
import { computeHostScore } from './transport.js';

function cleanCoreMod(raw) {
  const modCount = CORE_MODULES?.length || 3;
  return Number.isInteger(raw) && raw >= 0 && raw < modCount ? raw : 0;
}

export function handleNetMessage(ctrl, m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'reject') {
    ctrl.fail(typeof m.message === 'string' && m.message ? m.message : '该房间已满或版本不一致，请换一个房间号。');
    return;
  }
  if (m.type === 'notice' && typeof m.message === 'string') {
    ctrl.status(m.message, Boolean(m.error));
    return;
  }
  if (m.type === 'hello') {
    if (m.protocol !== ctrl.transport.protocol) {
      ctrl.fail('游戏版本不一致，请双方刷新网页后重新连接。');
      return;
    }
    const senderId = Number.isInteger(m._fromId) ? m._fromId : 1;
    if (!ctrl.host && Number.isInteger(m.assignedId) && m.assignedId >= 1 && m.assignedId < MAX_ARENA_SNAKES) {
      ctrl.localId = m.assignedId;
      ctrl.profiles[ctrl.localId] = {
        name: cleanName(ctrl.localProfile.name, `玩家 ${ctrl.localId + 1}`),
        color: ctrl.localProfile.color ?? (ctrl.localId % HERO_ROSTER.length),
        team: ctrl.localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE,
        coreMod: cleanCoreMod(ctrl.localProfile.coreMod),
      };
    }
    const firstConnect = !ctrl.connected;
    ctrl.connected = true;
    clearTimeout(ctrl.transport.deadline);
    ctrl.transport.lastHeard = performance.now();
    ctrl.lastInput = ctrl.transport.lastHeard;
    ctrl.ping = null;
    ctrl.pingToken = null;
    if (ctrl.host) {
      const cl = ctrl.transport.clients.get(senderId);
      if (cl) {
        cl.connected = true;
        cl.lastHeard = ctrl.transport.lastHeard;
      }
    }
    ctrl.localDevice = computeHostScore();
    ctrl.sync._lastBinSlowWorld = null;
    if (ctrl.lobby.$('duel-connect')) ctrl.lobby.$('duel-connect').hidden = true;
    if (ctrl.lobby.$('duel-invite')) ctrl.lobby.$('duel-invite').hidden = !ctrl.host;
    if (ctrl.lobby.$('duel-players')) ctrl.lobby.$('duel-players').hidden = false;
    if (ctrl.lobby.$('duel-teams-board')) ctrl.lobby.$('duel-teams-board').hidden = false;
    if (ctrl.lobby.$('duel-ready')) ctrl.lobby.$('duel-ready').hidden = false;

    ctrl.status(
      ctrl.host
        ? `已有 ${ctrl.players.length} 人进入房间（${ctrl.code}），支持 2–10 人随时加入，全员准备即可开战。`
        : '已连接房间！选择蓝/红阵营与英雄后点击“准备对战”。'
    );

    if (!ctrl.host) {
      ctrl.transport.openFastChannel(ctrl.code, ctrl.localId);
      ctrl.sendProfile();
    } else {
      ctrl._hostBroadcastLobby();
    }
    ctrl.transport.send({ type: 'device', score: ctrl.localDevice.score, label: ctrl.localDevice.label }, true);
    ctrl.showReady();
    if (firstConnect && !ctrl.watchdog) {
      ctrl.watchdog = setInterval(() => ctrl.heartbeat(), 1000);
    }
    return;
  }

  if (!ctrl.connected) return;
  const fromId = Number.isInteger(m._fromId) ? m._fromId : 1;

  if (m.type === 'device' && num(m.score) && typeof m.label === 'string') {
    const dev = { score: m.score, label: m.label.slice(0, 20) };
    ctrl.remoteDevice = dev;
    if (ctrl.host) {
      const cl = ctrl.transport.clients.get(fromId);
      if (cl) cl.device = dev;
    }
    if (
      ctrl.host &&
      ctrl.players.length === 2 &&
      !ctrl.match &&
      ctrl.round === 0 &&
      !ctrl._autoSwapped &&
      ctrl.lastAction?.mode === 'auto' &&
      dev.score - (ctrl.localDevice?.score || 50) >= 30
    ) {
      ctrl._autoSwapped = true;
      ctrl._initiateHostSwap(true);
      return;
    }
    ctrl.showReady();
    return;
  }

  if (m.type === 'swap_host_req' && ctrl.host && ctrl.players.length === 2 && (!ctrl.match || ctrl.match.phase === 'over')) {
    ctrl._initiateHostSwap(false);
    return;
  }
  if (m.type === 'swap_host' && !ctrl.host && (!ctrl.match || ctrl.match.phase === 'over')) {
    ctrl._applyHostSwap(Boolean(m.auto));
    return;
  }

  if (m.type === 'team' && ctrl.host && (m.team === TEAM_BLUE || m.team === TEAM_RED)) {
    if (ctrl.match && ctrl.match.phase !== 'over') return;
    const p = ctrl.players.find((x) => x.id === fromId);
    const cl = ctrl.transport.clients.get(fromId);
    if (!p || p.team === m.team) return;
    if (ctrl._teamPlayers(m.team).length >= 5) {
      if (cl) {
        ctrl.transport.sendOnChannel(cl, { type: 'notice', message: `${m.team === TEAM_BLUE ? '🔵 蓝队' : '🔴 红队'}已满（5/5），请选择另一阵营。`, error: true }, true);
      }
      return;
    }
    const { heroIdx, switched } = findFreeHeroForTeam(m.team, ctrl.players, fromId, p.color);
    p.team = m.team;
    p.color = heroIdx;
    p.ready = false;
    if (switched && cl) {
      const hero = HERO_ROSTER[heroIdx] || DEFAULT_HERO_SKIN;
      ctrl.transport.sendOnChannel(cl, { type: 'notice', message: `目标阵营已有相同职业，已自动切换为：${hero.roleIcon}${hero.name}` }, true);
    }
    ctrl._hostBroadcastLobby();
    ctrl.showReady();
    return;
  }

  if (m.type === 'profile' && typeof m.name === 'string' && Number.isInteger(m.color) && m.color >= 0 && m.color < HERO_ROSTER.length) {
    const mod = cleanCoreMod(m.coreMod);
    if (ctrl.host) {
      const p = ctrl.players.find((x) => x.id === fromId);
      const cl = ctrl.transport.clients.get(fromId);
      let targetTeam = (m.team === TEAM_BLUE || m.team === TEAM_RED) ? m.team : (p?.team ?? TEAM_RED);
      if (ctrl.players.length === 2 && m.explicitCoop === true && typeof m.coop === 'boolean') {
        ctrl.duelCoop = m.coop;
        const hostTeam = ctrl.players.find((x) => x.id === 0)?.team ?? TEAM_BLUE;
        targetTeam = m.coop ? hostTeam : (1 - hostTeam);
      }
      if (p && p.team !== targetTeam && ctrl._teamPlayers(targetTeam).length >= 5) {
        targetTeam = p.team;
      }
      const { heroIdx, switched } = findFreeHeroForTeam(targetTeam, ctrl.players, fromId, m.color);
      const nextName = cleanName(m.name, `玩家 ${fromId + 1}`);
      if (p) {
        p.name = nextName;
        p.team = targetTeam;
        p.color = heroIdx;
        p.coreMod = mod;
      } else {
        ctrl.players.push({ id: fromId, name: nextName, team: targetTeam, color: heroIdx, coreMod: mod, ready: false, isHost: false });
      }
      if (switched && cl) {
        const hero = HERO_ROSTER[heroIdx] || DEFAULT_HERO_SKIN;
        ctrl.transport.sendOnChannel(cl, { type: 'notice', message: `同阵营已有相同职业队友，已自动调整为：${hero.roleIcon}${hero.name}` }, true);
      }
      ctrl._hostBroadcastLobby();
    } else {
      const otherId = fromId === ctrl.localId ? 0 : fromId;
      ctrl.profiles[otherId] = {
        name: cleanName(m.name, otherId === 0 ? '玩家 1' : `玩家 ${otherId + 1}`),
        color: m.color,
        team: m.team ?? (1 - ctrl.localProfile.team),
        coreMod: mod,
      };
      if (typeof m.coop === 'boolean') {
        ctrl.duelCoop = m.coop;
        ctrl.refreshDuelModeUI();
      }
    }
    if (ctrl.match?.phase === 'over') ctrl.renderScoreboard();
    ctrl.showReady();
    return;
  }

  if (m.type === 'ev' && !ctrl.host && m.round === ctrl.round && Array.isArray(m.events) && m.events.every(validEvent)) {
    ctrl.processEvents(m.events);
    return;
  }

  if (m.type === 'ping' && Number.isFinite(m.time)) {
    if (ctrl.host) {
      const cl = ctrl.transport.clients.get(fromId);
      if (cl) ctrl.transport.sendOnChannel(cl, { type: 'pong', time: m.time });
    } else {
      ctrl.transport.send({ type: 'pong', time: m.time });
    }
    return;
  }

  if (m.type === 'pong' && Number.isFinite(m.time)) {
    if (ctrl.host) {
      const cl = ctrl.transport.clients.get(fromId);
      if (cl && m.time === cl.pingToken) {
        cl.ping = Math.max(0, Math.round(performance.now() - m.time));
        const vals = [...ctrl.transport.clients.values()].map((c) => c.ping).filter((v) => Number.isFinite(v));
        ctrl.ping = vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : cl.ping;
      }
    } else if (m.time === ctrl.pingToken) {
      ctrl.ping = Math.max(0, Math.round(performance.now() - m.time));
    }
    return;
  }

  if (m.type === 'over_ack' && ctrl.host && Number.isSafeInteger(m.round) && m.round === ctrl.round) {
    const cl = ctrl.transport.clients.get(fromId);
    if (cl) cl.overAcked = true;
    ctrl.overAcked = ctrl.transport.clients.size === 0
      ? true
      : [...ctrl.transport.clients.values()].every((c) => c.overAcked);
    ctrl.showReady();
    return;
  }

  if (m.type === 'over' && !ctrl.host && validOver(m)) {
    if (m.round < ctrl.round) return;
    ctrl.round = m.round;
    const base = ctrl.match && ctrl.match.round === m.round ? ctrl.match : ctrl.newMeta(m.round);
    ctrl.match = {
      ...base,
      round: m.round,
      phase: 'over',
      winner: m.winner,
      winnerTeam: m.winnerTeam,
      isTeamWin: m.isTeamWin,
      reason: m.reason,
      summary: m.summary,
    };
    ctrl.wins = m.wins;
    if (Array.isArray(m.players) && m.players.length >= 2) {
      const prevReady = new Map((ctrl.players || []).map((p) => [p.id, Boolean(p.ready)]));
      ctrl.players = m.players.map((pr) => ({
        ...pr,
        coreMod: cleanCoreMod(pr.coreMod),
        ready: Boolean(pr.ready || prevReady.get(pr.id)),
      }));
      ctrl._syncLegacyArraysFromPlayers();
    }
    if (validHistory(m.history)) ctrl.history = m.history;
    if (m.summary?.players?.length >= 2) {
      ctrl.hostKills = m.summary.players[0].kills;
    }
    ctrl.overAcked = true;
    ctrl.syncState();
    ctrl.showReady();
    ctrl.transport.send({ type: 'over_ack', round: m.round }, true);
    return;
  }

  if (m.type === 'ready' && ctrl.host && m.round === ctrl.round && typeof m.ready === 'boolean') {
    if (ctrl.match && ctrl.match.phase !== 'over') return;
    const p = ctrl.players.find((x) => x.id === fromId);
    if (p) p.ready = m.ready;
    if (fromId === 1 || !p) ctrl.readyFlags[1] = m.ready;
    ctrl.readyChanged();
    return;
  }

  if (m.type === 'lobby' && !ctrl.host && Number.isSafeInteger(m.round) && (m.round === ctrl.round || (m.round > ctrl.round && (!ctrl.match || ctrl.match.phase === 'over')))) {
    if (m.round > ctrl.round) ctrl.round = m.round;
    if (Array.isArray(m.players) && m.players.length >= 1) {
      ctrl.players = m.players.map((pr) => ({
        id: pr.id,
        name: cleanName(pr.name, `玩家 ${pr.id + 1}`),
        color: Number.isInteger(pr.color) ? pr.color : 0,
        coreMod: cleanCoreMod(pr.coreMod),
        team: pr.team === TEAM_RED ? TEAM_RED : TEAM_BLUE,
        ready: Boolean(pr.ready),
        isHost: Boolean(pr.isHost),
      }));
      const me = ctrl.players.find((p) => p.id === ctrl.localId);
      if (me) {
        ctrl.localProfile.color = me.color;
        ctrl.localProfile.team = me.team;
        ctrl.localProfile.coreMod = me.coreMod;
        ctrl.refreshSwatches();
      }
      ctrl._syncLegacyArraysFromPlayers();
    }
    if (typeof m.coop === 'boolean') {
      ctrl.duelCoop = m.coop;
    }
    if (m.rules && typeof m.rules === 'object') {
      ctrl.roomRules = {
        winKills: Math.max(5, Math.min(50, Math.round(Number(m.rules.winKills) || WIN_KILLS))),
        allowAI: m.rules.allowAI !== false,
      };
    }
    ctrl.refreshDuelModeUI();
    ctrl._syncRoomRulesUI();
    if (ctrl.match?.phase === 'over') ctrl.renderScoreboard();
    ctrl.showReady();
    return;
  }

  if (m.type === 'emote') {
    const sender = ctrl.host ? fromId : (Number.isInteger(m.from) ? m.from : fromId);
    const maxIdx = Math.max(0, DUEL_EMOTES.length - 1);
    const idx = Math.max(0, Math.min(maxIdx, Math.round(Number(m.idx) || 0)));
    if (ctrl.host && sender !== ctrl.localId) {
      const relay = { type: 'emote', from: sender, idx };
      for (const c of ctrl.transport.clients.values()) {
        if (c.id !== sender) ctrl.transport.sendOnChannel(c, relay, true);
      }
    }
    ctrl._showEmote(sender, idx);
    return;
  }

  if (
    m.type === 'input' &&
    ctrl.host &&
    ctrl.match?.phase === 'playing' &&
    m.round === ctrl.round &&
    m.epoch === ctrl.match.inputEpoch &&
    !ctrl.match.paused
  ) {
    if (
      !num(m.angle) ||
      Math.abs(m.angle) > Math.PI * 2 ||
      (m.move !== undefined && (!num(m.move) || m.move < 0 || m.move > 1)) ||
      typeof m.boost !== 'boolean' ||
      !Number.isSafeInteger(m.phase) ||
      m.phase < 0 ||
      m.phase > 1e9
    ) {
      return;
    }
    const cl = ctrl.transport.clients.get(fromId);
    const rival = ctrl.world?.getHumanSnake?.(fromId);
    if (rival) {
      rival.input.angle = m.angle;
      rival.input.moveThrottle = num(m.move) ? clamp(m.move, 0, 1) : 0;
      rival.input.attackHeld = Boolean(m.attack);
      const atkAim = num(m.attackAim) && Math.abs(m.attackAim) <= Math.PI * 2 ? m.attackAim : null;
      if (atkAim !== null) {
        rival.input.attackAimAngle = atkAim;
      }
      if (typeof m.aiAuto === 'boolean') {
        rival.aiAuto = ctrl.roomRules?.allowAI === false ? false : m.aiAuto;
      }
      const rPhase = cl ? cl.remotePhase : ctrl.remotePhase;
      const rS1 = cl ? cl.remoteS1 : ctrl.remoteS1;
      const rS2 = cl ? cl.remoteS2 : ctrl.remoteS2;
      const rRec = cl ? (cl.remoteRec || 0) : (ctrl.remoteRec || 0);
      const aim = num(m.aim) && Math.abs(m.aim) <= Math.PI * 2 ? m.aim : null;
      if (m.phase > rPhase) {
        rival.input.fQueued = true;
        rival.input.fAimAngle = aim;
        rival.input.aimAngle = aim;
        if (cl) cl.remotePhase = m.phase;
        else ctrl.remotePhase = m.phase;
      }
      if (Number.isSafeInteger(m.s1) && m.s1 > rS1) {
        rival.input.s1Queued = true;
        rival.input.s1AimAngle = aim;
        rival.input.aimAngle = aim;
        if (cl) cl.remoteS1 = m.s1;
        else ctrl.remoteS1 = m.s1;
      }
      if (Number.isSafeInteger(m.s2) && m.s2 > rS2) {
        rival.input.s2Queued = true;
        rival.input.s2AimAngle = aim;
        rival.input.aimAngle = aim;
        if (cl) cl.remoteS2 = m.s2;
        else ctrl.remoteS2 = m.s2;
      }
      if (Number.isSafeInteger(m.rec) && m.rec > 0) {
        const recDelta = (m.rec - rRec + 256) % 256;
        if (recDelta > 0 && recDelta < 128) {
          rival.input.recQueued = true;
          if (cl) cl.remoteRec = m.rec;
          else ctrl.remoteRec = m.rec;
        }
      }
    }
    if (cl) cl.lastInput = performance.now();
    ctrl.lastInput = performance.now();
    return;
  }

  if (m.type === 'pause' && ctrl.host && m.round === ctrl.round && typeof m.paused === 'boolean') {
    ctrl.setPaused(m.paused);
    return;
  }

  if (m.type === 'state' && !ctrl.host && validMeta(m.meta) && validWorld(m.world)) {
    const meta = m.meta;
    if (meta.round < ctrl.round || (meta.round === ctrl.round && ctrl.match && meta.tick < ctrl.match.tick && meta.phase !== 'over')) {
      return;
    }
    if (ctrl.match && meta.round === ctrl.round && ctrl.match.phase === 'over' && meta.phase !== 'over') {
      return;
    }
    if (meta.round > ctrl.round) ctrl.begin(meta);
    const pauseChanged = ctrl.match?.paused !== meta.paused || ctrl.match?.inputEpoch !== meta.inputEpoch;
    if (pauseChanged) {
      ctrl.phaseSequence = 0;
      ctrl.s1Seq = 0;
      ctrl.s2Seq = 0;
      ctrl.recSeq = 0;
    }
    ctrl.match = meta;
    if (Array.isArray(m.wins) && m.wins.length === 2 && m.wins.every((n) => Number.isSafeInteger(n) && n >= 0)) {
      ctrl.wins = m.wins;
    }
    if (validHistory(m.history)) ctrl.history = m.history;
    if (pauseChanged) {
      ctrl.onResetInputs();
      if (meta.paused || meta.phase === 'over') ctrl.onStopBGM();
      else if (meta.phase === 'playing') ctrl.onStartBGM();
    } else if (meta.phase === 'over') {
      ctrl.onStopBGM();
    }

    const now = performance.now();
    ctrl.sync.recordStateFrame(meta, m.world, now);
    if (meta.phase === 'over') {
      ctrl._applySnapshotToWorld(m.world);
      ctrl.overAcked = true;
      ctrl.transport.send({ type: 'over_ack', round: meta.round }, true);
    }
    if (m.world.h && Number.isFinite(m.world.h.k)) ctrl.hostKills = m.world.h.k;
    ctrl.processEvents(meta.events);
    ctrl.syncState();
  }
}
