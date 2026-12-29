import { validDeathRecap } from '../core/death-recap.js';
import { canCoverSeat, roomRules } from './room-rules.js';
import { clearPilot } from './room-recovery.js';
import { switchRoomTeam } from './room-session.js';
import { receiveSignal } from './team-signals.js';
import { updateMatchWeather } from '../core/river-weather.js';
import { receiveBattleUpdates } from './events.js';
import {
  CORE_MODULES,
  DEFAULT_HERO_SKIN,
  DUEL_EMOTES,
  HERO_ROSTER,
  MAX_ARENA_MECHS,
  TEAM_BLUE,
  TEAM_RED,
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

function cleanCoreMod(raw) {
  const modCount = CORE_MODULES?.length || 3;
  return Number.isInteger(raw) && raw >= 0 && raw < modCount ? raw : 0;
}

export function handleNetMessage(ctrl, m) {
  if (!m || typeof m !== 'object') return;
  // A guest cannot reject the host, or use a secondary channel to change seats.
  if (m.type === 'host_left') {
    if (!ctrl.host && ctrl.active && ctrl.connected && Number.isSafeInteger(m.round) && m.round >= ctrl.round) {
      ctrl.fail('房主已退出，房间已关闭。');
    }
    return;
  }
  if (m.type === 'reject' && !ctrl.host) {
    ctrl.fail(typeof m.message === 'string' && m.message ? m.message : '该房间已满或版本不一致，请换一个房间号。');
    return;
  }
  if (m.type === 'notice' && !ctrl.host && typeof m.message === 'string') {
    if (ctrl.match && ctrl.match.phase !== 'over') ctrl.world.showBanner?.(m.message.slice(0, 60), '#fde68a', 1.5);
    else ctrl.status(m.message, Boolean(m.error));
    return;
  }
  if (m.type === 'hello') {
    if (m.protocol !== ctrl.transport.protocol) {
      ctrl.fail('游戏版本不一致，请双方刷新网页后重新连接。');
      return;
    }
    if (!ctrl.host && ctrl.recovery?.hello(m)) return;
    const senderId = Number.isInteger(m._fromId) ? m._fromId : 1;
    if (!ctrl.host && Number.isInteger(m.assignedId) && m.assignedId >= 1 && m.assignedId < MAX_ARENA_MECHS) {
      ctrl.localId = m.assignedId;
      ctrl.profiles[ctrl.localId] = {
        name: cleanName(ctrl.localProfile.name, `玩家 ${ctrl.localId + 1}`),
        color: ctrl.localProfile.color ?? (ctrl.localId % HERO_ROSTER.length),
        team: TEAM_RED,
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
    ctrl.sync._lastBinSlowWorld = null;
    if (ctrl.lobby.$('duel-connect')) ctrl.lobby.$('duel-connect').hidden = true;
    if (ctrl.lobby.$('duel-teams-board')) ctrl.lobby.$('duel-teams-board').hidden = false;
    if (ctrl.lobby.$('duel-ready')) ctrl.lobby.$('duel-ready').hidden = false;

    ctrl.status('');
    if (!ctrl.host) {
      ctrl.transport.openFastChannel(ctrl.code, ctrl.localId);
      ctrl.sendProfile();
    } else {
      ctrl._hostBroadcastLobby();
    }
    ctrl.showReady();
    if (firstConnect && !ctrl.watchdog) {
      ctrl.watchdog = setInterval(() => ctrl.heartbeat(), 1000);
    }
    return;
  }

  if (!ctrl.connected) return;
  if (ctrl.recovery?.pending && (!ctrl.recovery.confirmed || m.type !== 'state' || m.meta?.round !== ctrl.round)) return;
  const fromId = Number.isInteger(m._fromId) ? m._fromId : 1;

  if (m.type === 'guest_left' && ctrl.host && m.round === ctrl.round &&
      (!ctrl.match || ctrl.match.phase === 'over') && Number.isInteger(m._fromId) &&
      m._fromId > 0 && ctrl.transport.clients.has(m._fromId)) {
    ctrl.recovery.seats.delete(m._fromId);
    ctrl.transport.forceDropClient(m._fromId);
    return;
  }

  if (m.type === 'profile' && ctrl.host && typeof m.name === 'string' &&
      Number.isInteger(m.color) && m.color >= 0 && m.color < HERO_ROSTER.length) {
    const seat = ctrl.players.find(p => p.id === fromId);
    const client = ctrl.transport.clients.get(fromId);
    if (!seat || !client || seat.isHost || (ctrl.match && ctrl.match.phase !== 'over')) return;
    // Guests can edit their identity and their hero, never their seat.
    const { heroIdx, switched } = findFreeHeroForTeam(seat.team, ctrl.players, fromId, m.color);
    const name = cleanName(m.name, `玩家 ${fromId + 1}`);
    const coreMod = cleanCoreMod(m.coreMod);
    if (!switched && seat.name === name && seat.color === heroIdx && seat.coreMod === coreMod) return;
    seat.name = name;
    seat.color = heroIdx;
    seat.coreMod = coreMod;
    if (switched) {
      const hero = HERO_ROSTER[heroIdx] || DEFAULT_HERO_SKIN;
      ctrl.transport.sendOnChannel(client, { type: 'notice', message: `同队已有这个职业，已改为${hero.name}。` }, true);
    }
    ctrl._hostBroadcastLobby();
    if (ctrl.match?.phase === 'over') ctrl.renderScoreboard();
    ctrl.showReady();
    return;
  }

  if (m.type === 'recap') {
    if (ctrl.host || !ctrl.match || m.round !== ctrl.round ||
        !Number.isSafeInteger(m.deaths) || !validDeathRecap(m.recap)) return;
    const me = ctrl.world.getLocalMech();
    if (me?.dead && me.deaths === m.deaths) me.deathBreakdown = m.recap;
    // During rejoin the current body may still belong to the old pool.
    if (me && (m.deaths > me.deaths || (me.dead && me.deaths === m.deaths))) {
      ctrl.sync.pendingRecap = { deaths: m.deaths, report: m.recap };
    }
    return;
  }

  if (m.type === 'battle-log') {
    receiveBattleUpdates(ctrl, m);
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
      ctrl._syncRoomProfiles();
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

  if (m.type === 'swap_team') {
    if (ctrl.host && m.round === ctrl.round && m.revision === (ctrl.roomRules?.revision ?? 0) &&
        Number.isInteger(m._fromId) && m._fromId > 0 && ctrl.transport.clients.has(m._fromId)) {
      switchRoomTeam(ctrl, m._fromId);
    }
    return;
  }
  if (m.type === 'ready' && ctrl.host && m.round === ctrl.round && typeof m.ready === 'boolean') {
    if (ctrl.match && ctrl.match.phase !== 'over') return;
    if ((m.revision ?? 0) !== (ctrl.roomRules?.revision ?? 0)) return;
    const p = ctrl.players.find((x) => x.id === fromId);
    if (!p || p.id === 0 || !ctrl.transport.clients.has(fromId)) return;
    p.ready = m.ready;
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
        offline: pr.offline === true,
        isHost: Boolean(pr.isHost),
      }));
      const me = ctrl.players.find((p) => p.id === ctrl.localId);
      if (me) {
        ctrl.localProfile.color = me.color;
        ctrl.localProfile.coreMod = me.coreMod;
        ctrl.refreshSwatches();
      }
      ctrl._syncRoomProfiles();
    }
    if (m.rules && (!ctrl.match || ctrl.match.phase === 'over')) ctrl.roomRules = roomRules(m.rules);
    ctrl._syncRoomRulesUI();
    if (ctrl.match?.phase === 'over') ctrl.renderScoreboard();
    ctrl.showReady();
    return;
  }

  if (m.type === 'signal') {
    receiveSignal(ctrl, m);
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

  if (m.type === 'portal' && ctrl.host) {
    const match = ctrl.match;
    if (match?.phase !== 'playing' || match.paused || m.round !== ctrl.round ||
        m.epoch !== match.inputEpoch || !ctrl.transport.clients.has(fromId) ||
        (m.entryId !== 0 && m.entryId !== 1) || !Number.isSafeInteger(m.at) ||
        m.at < 0 || m.at > match.simTime || match.simTime - m.at > 600) return;
    if (ctrl.transport.clients.get(fromId)?.viewportBlocked) return;
    const pilot = ctrl.world.getHumanMech(fromId);
    if (!pilot || pilot.kind !== 'remote' || pilot.lastPortalTime >= m.at) return;
    // Consume this request even when blocked, not when the ring reopens.
    pilot.lastPortalTime = m.at;
    ctrl.world.requestPortal(pilot, m.entryId);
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
      (m.steerOnly !== true && (!Number.isSafeInteger(m.phase) || m.phase < 0 || m.phase > 1e9)) ||
      ((m.steerOnly === true || m.inputSeq !== undefined) &&
        (!Number.isSafeInteger(m.inputSeq) || m.inputSeq <= 0 || m.inputSeq > 0xffffffff))
    ) {
      return;
    }
    const cl = ctrl.transport.clients.get(fromId);
    if (cl?.viewportBlocked) return;
    const rival = ctrl.world?.getHumanMech?.(fromId);
    if (!rival) return;
    const peer = cl || ctrl;
    const freshMove = m.inputSeq == null || m.inputSeq > (peer.lastMoveSeq || 0);
    // A movement update can overtake a cast sent on the ordered channel.
    // Accept that cast exactly once without rewinding the newer steering.
    if (m.steerOnly === true ? !freshMove : m.inputSeq <= (peer.lastActionSeq || 0)) return;
    const input = rival.input;
    const attackAim = num(m.attackAim) && Math.abs(m.attackAim) <= Math.PI * 2 ? m.attackAim : null;
    if (freshMove) {
      if (m.inputSeq != null) peer.lastMoveSeq = m.inputSeq;
      input.angle = m.angle;
      input.moveThrottle = num(m.move) ? clamp(m.move, 0, 1) : 0;
      if (typeof m.aiAuto === 'boolean') {
        rival.aiAuto = ctrl.roomRules?.allowAI === false ? false : m.aiAuto;
      }
    }
    if (m.steerOnly === true) {
      if (peer.holdingAttack && m.attack) {
        input.attackHeld = true;
        input.attackAimAngle = attackAim;
      }
    } else {
      if (m.inputSeq != null) peer.lastActionSeq = m.inputSeq;
      // Preserve a flick between simulation steps. A tap never relies on
      // an unreliable future frame to lift the button.
      const tap = m.attack && m.tap === true;
      const held = Boolean(m.attack && !tap);
      const pressed = tap || (held && !input.attackHeld);
      if (pressed) input.attackQueued = true;
      peer.holdingAttack = input.attackHeld = held;
      if (pressed || (held && freshMove) || (!held && !input.attackQueued)) {
        input.attackAimAngle = pressed || held ? attackAim : null;
      }
      // Ordered controls are idempotent. Steering may have overtaken
      // a start, so check movement again on the next simulation step.
      if (typeof m.recall === 'boolean' && cl && m.inputSeq != null && !m.attack && rival.kind === 'remote') {
        ctrl.world.requestRecall(rival, m.recall);
      }
      const rPhase = cl ? cl.remotePhase : ctrl.remotePhase;
      const rS1 = cl ? cl.remoteS1 : ctrl.remoteS1;
      const rS2 = cl ? cl.remoteS2 : ctrl.remoteS2;
      const rRec = cl ? (cl.remoteRec || 0) : (ctrl.remoteRec || 0);
      const aim = num(m.aim) && Math.abs(m.aim) <= Math.PI * 2 ? m.aim : null;
      const distance = aim != null && num(m.distance) && m.distance >= 0 ? m.distance : null;
      if (m.phase > rPhase) {
        rival.input.fQueued = true;
        rival.input.fAimAngle = aim;
        rival.input.fDistance = distance;
        if (cl) cl.remotePhase = m.phase;
        else ctrl.remotePhase = m.phase;
      }
      if (Number.isSafeInteger(m.s1) && m.s1 > rS1) {
        rival.input.s1Queued = true;
        rival.input.s1AimAngle = aim;
        rival.input.s1Distance = distance;
        if (cl) cl.remoteS1 = m.s1;
        else ctrl.remoteS1 = m.s1;
      }
      if (Number.isSafeInteger(m.s2) && m.s2 > rS2) {
        rival.input.s2Queued = true;
        rival.input.s2AimAngle = aim;
        rival.input.s2Distance = distance;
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

  if (m.type === 'viewport' && ctrl.host && m.round === ctrl.round && typeof m.blocked === 'boolean') {
    const client = ctrl.transport.clients.get(fromId);
    if (!client || !ctrl.match || ctrl.match.phase === 'over') return;
    if (Boolean(client.viewportBlocked) === m.blocked) return;
    client.viewportBlocked = m.blocked;
    if (canCoverSeat(ctrl)) {
      // The host keeps simulating even if the rotated guest stops sending frames.
      client.holdingAttack = false;
      if (Number.isSafeInteger(m.inputSeq) && m.inputSeq <= 0xffffffff) {
        client.lastMoveSeq = Math.max(m.inputSeq, client.lastMoveSeq || 0);
      }
      const pilot = ctrl.world.getHumanMech(fromId);
      clearPilot(pilot, m.blocked);
      if (pilot) pilot.aiAuto = m.blocked;
      return;
    }
    ctrl.syncViewportPause();
    return;
  }

  if (m.type === 'pause' && ctrl.host && m.round === ctrl.round && typeof m.paused === 'boolean') {
    const id = m._fromId;
    if (Number.isInteger(id) && id > 0 && ctrl.transport.clients.has(id) &&
        ctrl.players.some(p => p.id === id) && ctrl.match && m.epoch === ctrl.match.inputEpoch) {
      ctrl.setPaused(m.paused, id);
    }
    return;
  }

  if (m.type === 'state' && !ctrl.host && validMeta(m.meta) && validWorld(m.world)) {
    const meta = m.meta;
    if (meta.round < ctrl.round || (meta.round === ctrl.round && ctrl.match && meta.tick < ctrl.match.tick && meta.phase !== 'over')) {
      return;
    }
    // A delayed fast snapshot can share the same tick as a pause.
    if (ctrl.match && meta.round === ctrl.round && meta.inputEpoch < ctrl.match.inputEpoch) return;
    if (ctrl.match && meta.round === ctrl.round && ctrl.match.phase === 'over' && meta.phase !== 'over') {
      return;
    }
    if (meta.round > ctrl.round && !ctrl.begin(meta)) return;
    const pauseChanged = ctrl.match?.paused !== meta.paused || ctrl.match?.inputEpoch !== meta.inputEpoch;
    if (pauseChanged) {
      ctrl.phaseSequence = 0;
      ctrl.s1Seq = 0;
      ctrl.s2Seq = 0;
      ctrl.recSeq = 0;
    }
    ctrl.match = meta;
    // The guest never simulates combat, but its AI needs the same
    // opening and objective clock as the host.
    if (ctrl.world) {
      ctrl.world.simTime = meta.simTime / 1000;
      if (ctrl.world.weather) updateMatchWeather(ctrl.world.weather, ctrl.world.simTime);
    }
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
    const returning = ctrl.recovery?.confirmed;
    if (returning || meta.phase === 'over') ctrl._applySnapshotToWorld(m.world);
    if (returning) ctrl.recovery.finish();
    if (meta.phase === 'over') {
      ctrl.overAcked = true;
      ctrl.transport.send({ type: 'over_ack', round: meta.round }, true);
    }
    if (m.world.h && Number.isFinite(m.world.h.k)) ctrl.hostKills = m.world.h.k;
    ctrl.processEvents(meta.events);
    ctrl.syncState();
  }
}
