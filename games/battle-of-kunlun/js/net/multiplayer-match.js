import { sendBattleUpdates } from './events.js';
import {
  DEFAULT_HERO_IDX,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { clearQueuedActions } from '../engine/unit.js';
import { lineupChanged } from '../core/roster.js';
import { canCoverSeat } from './room-rules.js';
import { stepGuestAutoAI } from './input-queue.js';
import { computeNetTier } from './sync.js';

const INPUT_INTERVAL = 1 / 30;
const PAUSE_INTERVAL_MS = 15000;

export function runMultiplayerHeartbeat(ctrl) {
  if (ctrl.recovery?.pending) return ctrl.recovery.refreshPrompt();
  if (!ctrl.connected) return;
  const now = performance.now();
  const playing = ctrl.match && ctrl.match.phase !== 'over';
  const limit = playing ? 5000 : 12000;
  if (ctrl.host) {
    ctrl.recovery?.expire(now);
    for (const c of [...ctrl.transport.clients.values()]) {
      const silence = now - (c.lastHeard ?? now);
      if (silence > limit) {
        ctrl.transport.forceDropClient(c.id);
        continue;
      }
      c.pingToken = now;
      ctrl.transport.sendOnChannel(c, { type: 'ping', time: now });
    }
    return;
  }
  const silence = now - ctrl.lastHeard;
  if (silence > limit) {
    ctrl.recovery.lost('未收到房主响应，连接已中断。');
    return;
  }
  if (silence > 3500 && playing) {
    if (ctrl.world) {
      ctrl._stallPaused = true;
      ctrl.world.state = 'paused';
      ctrl.onResetInputs();
      ctrl.onSyncPauseUI();
      ctrl.lobby.$('overlay-pause')?.classList?.add?.('visible');
      const pill = ctrl.lobby.qs('.pause-pill-text');
      if (pill) pill.textContent = '网络无响应 · 等待连接恢复';
    }
  }
  ctrl.pingToken = now;
  ctrl.transport.send({ type: 'ping', time: ctrl.pingToken });
}

export function createMatchMeta(round) {
  return {
    round,
    tick: 0,
    simTime: 0,
    inputEpoch: 0,
    phase: 'countdown',
    countdown: 3,
    paused: false,
    winner: null,
    reason: '',
    events: [],
    eventSeq: 0,
    summary: null,
  };
}

export function beginMultiplayerMatch(ctrl, meta) {
  const myPlayer = ctrl.players.find((p) => p.id === ctrl.localId);
  if (!myPlayer || ctrl.players.length < 2) return false;
  if (ctrl.host && lineupChanged(ctrl.match?.summary?.players, ctrl.players)) {
    ctrl.wins = [0, 0];
  }
  ctrl.pauseTimes = new Map();
  ctrl.round = meta.round;
  ctrl.inputSeq = 0;
  ctrl.match = meta;
  ctrl.recovery?.watchHostExit?.();
  ctrl.finishedRound = 0;
  for (const p of ctrl.players || []) p.ready = false;
  ctrl.phaseSequence = 0;
  ctrl.remotePhase = 0;
  ctrl.s1Seq = 0;
  ctrl.s2Seq = 0;
  ctrl.recSeq = 0;
  ctrl.remoteS1 = 0;
  ctrl.remoteS2 = 0;
  ctrl.remoteRec = 0;
  for (const c of ctrl.transport.clients.values()) {
    c.lastMoveSeq = c.lastActionSeq = 0;
    c.holdingAttack = false;
    c.remotePhase = 0;
    c.remoteS1 = 0;
    c.remoteS2 = 0;
    c.remoteRec = 0;
    c.overAcked = false;
    c.logCursor = 0;
  }
  ctrl.seenEventId = 0;
  ctrl.sentLogCount = 0;
  ctrl.killFeed = [];
  ctrl.sync.reset();
  ctrl.sendClock = 0;
  ctrl.overSyncLeft = 0;
  ctrl.overAcked = false;
  ctrl.overRetries = 0;
  ctrl.lastInput = performance.now();
  ctrl._hudCache = {};
  ctrl._lastSyncedPaused = null;
  ctrl._slowCounter = 0;
  ctrl._slowSeq = 1;
  ctrl.lastSentInput = { angle: 0, move: 0, boost: false, time: 0 };

  ctrl.lobby.setInviteExpanded?.(false);
  ctrl.lobby.setCardView('lobby');
  if (ctrl.lobby.$('duel-emote-toast')) ctrl.lobby.$('duel-emote-toast').hidden = true;
  ctrl._stallPaused = false;
  ctrl.viewportBlocked = false;
  ctrl.screenTakeover = false;
  ctrl.blockedRound = null;
  for (const c of ctrl.transport.clients.values()) c.viewportBlocked = false;
  ctrl.onResetInputs();

  const myHeroIdx = myPlayer.color ?? DEFAULT_HERO_IDX;
  ctrl.onSelectHero(myHeroIdx, false);

  if (ctrl.world) {
    ctrl.world.startMultiplayer({
      rosterSeed: ctrl.code + '/' + meta.round,
      teamMode: ctrl.roomRules?.teamMode,
      difficulty: ctrl.roomRules?.difficulty,
      players: ctrl.players.map((p) => ({
        id: p.id,
        name: p.name,
        heroIdx: p.color,
        coreMod: p.coreMod ?? 0,
        team: p.team,
      })),
      localPlayerId: ctrl.localId,
    });
    if (ctrl.roomRules?.allowAI === false) {
      ctrl.onSetAI?.(false, true);
    }
    ctrl.world.duelMode = true;
    ctrl.world.state = 'countdown';
  }

  const hudName = ctrl.lobby.$('hud-mech-name');
  if (hudName) hudName.textContent = `${ctrl.playerName(ctrl.localId)} · ${ctrl.playerPalette(ctrl.localId).name}`;

  ctrl.lobby.$('overlay-duel')?.classList?.remove?.('visible');
  if (ctrl.lobby.$('duel-ready')) ctrl.lobby.$('duel-ready').disabled = false;
  ctrl.onStartBGM();
  ctrl.syncState();
  return true;
}

export function setMultiplayerViewportBlocked(ctrl, blocked) {
  if (!ctrl.connected || !ctrl.match || ctrl.match.phase === 'over') return;
  if (ctrl.blockedRound === ctrl.round && ctrl.viewportBlocked === blocked) return;
  ctrl.blockedRound = ctrl.round;
  ctrl.viewportBlocked = blocked;
  if (canCoverSeat(ctrl)) {
    if (blocked && !ctrl.isAIEnabled?.()) {
      ctrl.onSetAI?.(true);
      ctrl.screenTakeover = true;
    } else if (!blocked && ctrl.screenTakeover) {
      ctrl.screenTakeover = false;
      ctrl.world.showBanner?.('转屏托管 · 操作即可接管', '#38bdf8', 1.8);
    }
  }
  if (ctrl.host) {
    ctrl.syncViewportPause();
  } else {
    ctrl.transport.send({ type: 'viewport', round: ctrl.round, blocked, inputSeq: ctrl.inputSeq }, true);
  }
}

export function syncMultiplayerViewportPause(ctrl) {
  const m = ctrl.match;
  if (!ctrl.host || !m || m.phase === 'over') return;
  if (canCoverSeat(ctrl)) return;
  let wait = ctrl.viewportBlocked === true;
  for (const client of ctrl.transport.clients.values()) wait ||= client.viewportBlocked === true;
  if (wait === Boolean(m.waitingForScreen)) return;
  m.waitingForScreen = wait;
  if (wait && !m.paused) return ctrl.setPaused(true, null);
  ctrl.syncState();
  ctrl.broadcast(true);
}

export function toggleMultiplayerPause(ctrl) {
  if (ctrl.match?.waitingForScreen || ctrl.recovery?.pending) return;
  if (!ctrl.match || ctrl.match.phase === 'over') return;
  if (!ctrl.host && ctrl._stallPaused && !ctrl.match.paused) {
    if (performance.now() - ctrl.lastHeard <= 3500) {
      ctrl._stallPaused = false;
      if (ctrl.world) ctrl.world.state = ctrl.match.phase === 'countdown' ? 'countdown' : 'playing';
      ctrl.onSyncPauseUI();
    }
    return;
  }
  const paused = (typeof document !== 'undefined' && document.hidden) || !ctrl.match.paused;
  if (ctrl.host) ctrl.setPaused(paused);
  else if (paused || canResume(ctrl)) {
    ctrl.transport.send({ type: 'pause', round: ctrl.round, epoch: ctrl.match.inputEpoch, paused }, true);
  }
}

function canResume(ctrl, id = ctrl.localId) {
  return id === 0 || ctrl.match.pausedBy == null || ctrl.match.pausedBy === id;
}

// The clock here is wall time, including the pause itself. Only a
// successful manual pause spends that seat's cooldown. A screen lock
// has no owner and does not displace a manual pause already in progress.
export function setMultiplayerPaused(ctrl, paused, by = 0) {
  if (!ctrl.match || ctrl.match.phase === 'over' || (!paused && ((typeof document !== 'undefined' && document.hidden) || (!ctrl.host && performance.now() - ctrl.lastHeard > 3500)))) {
    return;
  }
  if (!ctrl.host || ctrl.match.paused === paused) return;
  if (!paused && (ctrl.match.waitingForScreen || !canResume(ctrl, by))) return;
  if (paused && by != null) {
    const times = ctrl.pauseTimes ??= new Map();
    const now = performance.now();
    const left = (times.get(by) ?? -Infinity) + PAUSE_INTERVAL_MS - now;
    if (left > 0) {
      const message = '还要 ' + Math.ceil(left / 1000) + ' 秒才能再次暂停';
      if (by === 0) ctrl.world.showBanner?.(message, '#fde68a', 1.5);
      else ctrl.transport.sendOnChannel(ctrl.transport.clients.get(by), { type: 'notice', message }, true);
      return;
    }
    times.set(by, now);
  }
  ctrl.match.pausedBy = paused ? by : null;
  ctrl.match.paused = paused;
  ctrl.match.inputEpoch++;
  ctrl.phaseSequence = 0;
  ctrl.remotePhase = 0;
  ctrl.s1Seq = 0;
  ctrl.s2Seq = 0;
  ctrl.recSeq = 0;
  ctrl.remoteS1 = 0;
  ctrl.remoteS2 = 0;
  ctrl.remoteRec = 0;
  for (const c of ctrl.transport.clients.values()) {
    c.lastMoveSeq = c.lastActionSeq = 0;
    c.holdingAttack = false;
    c.remotePhase = 0;
    c.remoteS1 = 0;
    c.remoteS2 = 0;
    c.remoteRec = 0;
  }
  for (const sn of ctrl.world?.mechs || []) {
    if (sn.kind !== 'bot') clearQueuedActions(sn);
  }
  ctrl.onResetInputs();
  if (paused) ctrl.onStopBGM();
  else if (ctrl.match.phase === 'playing') ctrl.onStartBGM();
  ctrl.syncState();
  ctrl.broadcast(true);
}

export function renderMultiplayerScoreboard(ctrl) {
  const myTeam = ctrl.match?.summary?.players?.find((p) => p.id === ctrl.localId)?.team ??
    ctrl.players.find((p) => p.id === ctrl.localId)?.team ?? (ctrl.host ? TEAM_BLUE : TEAM_RED);
  ctrl.lobby.renderScoreboard({
    match: ctrl.match,
    wins: ctrl.wins,
    localId: ctrl.localId,
    localTeam: myTeam,
    players: ctrl.players,
    playerName: (i) => ctrl.playerName(i),
  });
}

export function renderMultiplayerSettlement(ctrl, m, skipSound = false) {
  ctrl.lobby.renderSettlement({
    match: m,
    wins: ctrl.wins,
    localId: ctrl.localId,
    host: ctrl.host,
    players: ctrl.players,
    playerName: (i) => ctrl.playerName(i),
    killsTuple: ctrl.kills(),
    skipSound,
    onSound: ctrl.onSound,
    onVibrate: ctrl.onVibrate,
  });
}

export function syncMultiplayerState(ctrl) {
  const m = ctrl.match;
  const w = ctrl.world;
  if (!m || !w) return;
  const prevState = w.state;
  const prevPaused = ctrl._lastSyncedPaused;
  const nextState = m.phase === 'over' ? 'gameover' : m.paused ? 'paused' : m.phase === 'countdown' ? 'countdown' : 'playing';
  w.state = nextState;
  ctrl._lastSyncedPaused = m.paused;
  if (!m.paused || m.phase === 'over') {
    ctrl._stallPaused = false;
  }

  const waiting = Boolean(m.paused && m.waitingForScreen);
  if (nextState !== prevState || m.paused !== prevPaused || m.phase === 'over' || ctrl._waitingForScreen !== waiting) {
    ctrl._waitingForScreen = waiting;
    ctrl.onSyncPauseUI();
    const overlay = ctrl.lobby.$('overlay-pause');
    const visible = m.paused && m.phase !== 'over';
    overlay?.classList?.toggle?.('visible', visible);
    overlay?.setAttribute?.('aria-hidden', String(!visible));
    const resume = ctrl.lobby.$('btn-resume');
    const locked = visible && !canResume(ctrl);
    if (resume) resume.disabled = waiting || locked;
    if (m.paused && m.phase !== 'over') {
      const pillText = ctrl.lobby.qs('.pause-pill-text');
      const title = m.pausedBy == null ? '已暂停' : ctrl.playerName(m.pausedBy) + ' 暂停了对战';
      const action = waiting ? '等待所有人回到横屏' : locked ? '等待发起者或房主继续' : '可以继续';
      if (pillText) pillText.textContent = title + ' · ' + action;
    }
  }

  if (m.phase === 'over' && ctrl.finishedRound !== m.round) {
    ctrl.finishedRound = m.round;
    ctrl.recovery?.removeExit?.();
    ctrl.onResetInputs();
    ctrl.onStopBGM();
    ctrl.renderSettlement(m);
    ctrl.onMatchComplete?.(m);
    ctrl.lobby.$('overlay-duel')?.classList?.add?.('visible');
    if (ctrl.lobby.$('duel-ready')) ctrl.lobby.$('duel-ready').hidden = false;
    ctrl.showReady();
  }
}

export function getMultiplayerKills(ctrl) {
  if (ctrl.match?.phase === 'over' && Array.isArray(ctrl.match.summary?.players) && ctrl.match.summary.players.length >= 2) {
    return [ctrl.match.summary.players[0].kills, ctrl.match.summary.players[1].kills];
  }
  const w = ctrl.world;
  if (!w) return [0, 0];
  if (ctrl.host) {
    const h = w.getHumanMech(0);
    const r = w.getHumanMech(1);
    return [h?.kills || 0, r?.kills || 0];
  }
  return [ctrl.hostKills || 0, w.getLocalMech()?.kills || 0];
}

export function sendMultiplayerOver(ctrl) {
  const m = ctrl.match;
  if (!m || m.phase !== 'over') return;
  ctrl.transport.sendAll(
    {
      type: 'over',
      round: m.round,
      winner: m.winner,
      winnerTeam: m.winnerTeam,
      isTeamWin: Boolean(m.isTeamWin),
      reason: m.reason,
      summary: m.summary,
      wins: ctrl.wins,
      players: ctrl.players,
      history: ctrl.history,
    },
    true
  );
}

export function maxFastBufferedAmount(ctrl) {
  let maxBuf = ctrl.fastConn?.dataChannel?.bufferedAmount || 0;
  for (const c of ctrl.transport.clients.values()) {
    const b = c?.fastConn?.dataChannel?.bufferedAmount || 0;
    if (b > maxBuf) maxBuf = b;
  }
  return maxBuf;
}

export function updateMultiplayerFrame(ctrl, dt, fps = 60) {
  const m = ctrl.match;
  const w = ctrl.world;
  if (!m || !ctrl.connected || !w || ctrl.recovery?.pending) return;

  const local = w.getLocalMech();

  if (ctrl.host) {
    if (m.waitingForScreen) ctrl.syncViewportPause();
    if (m.phase === 'countdown' && !m.paused) {
      m.countdown = Math.max(0, m.countdown - dt);
      if (m.countdown === 0) {
        m.phase = 'playing';
        ctrl.syncState();
        ctrl.broadcast(true);
        ctrl.sendClock = 0;
      }
    }
    if (m.phase === 'playing' && !m.paused) {
      m.tick++;
      w.advanceFrame(dt);
      m.simTime = Math.round(w.simTime * 1000);
      sendBattleUpdates(ctrl);
      ctrl.checkWin();
    } else {
      w.stepVFX(dt);
      w.updateCamera(dt);
    }

    if (m.phase === 'over') {
      if (ctrl.overSyncLeft > 0) {
        ctrl.sendClock += dt;
        if (ctrl.sendClock >= 0.1) {
          ctrl.sendClock = 0;
          ctrl.overSyncLeft--;
          ctrl.broadcast(true);
        }
      }
      if (!ctrl.overAcked && ctrl.overRetries > 0) {
        ctrl.overRetryClock += dt;
        if (ctrl.overRetryClock >= 0.3) {
          ctrl.overRetryClock = 0;
          ctrl.overRetries--;
          ctrl.sendOver();
        }
      }
    } else {
      const tier = computeNetTier(w, {
        ping: ctrl.ping ?? 35,
        jitterMs: ctrl.jitterMs,
        bufferedAmount: ctrl._maxFastBufferedAmount(),
      });
      ctrl.sendClock += dt;
      if (ctrl.sendClock >= tier.interval) {
        ctrl.sendClock = 0;
        ctrl.broadcast(false, tier);
      }
    }
  } else {
    ctrl.sync.ping = ctrl.ping ?? 30;
    const snap = ctrl.sync.interpolatedWorld(dt, m);
    if (snap) {
      ctrl._applySnapshotToWorld(snap, dt);
      if (m.phase === 'playing' && !m.paused && ctrl.sync.frames.length > 0) {
        ctrl.sync.stepGuestPrediction(w, dt, snap.r.x, snap.r.y, snap.r.a, ctrl.ping ?? 30);
      } else {
        ctrl.sync.pred.active = false;
      }
    }
    w.elapsed += dt;
    w.stepVFX(dt);

    const me = ctrl.viewportBlocked ? null : stepGuestAutoAI(ctrl, w, m);
    w.updateCamera(dt);

    if (m.phase === 'playing' && !m.paused && me) {
      const angleDelta = Math.abs(normalizeAngle((me.targetAngle || 0) - ctrl.lastSentInput.angle));
      const curMove = clamp(Number.isFinite(me.moveThrottle) ? me.moveThrottle : 0, 0, 1);
      const prevMove = ctrl.lastSentInput.move ?? 0;
      const startOrStop = (curMove > 0) !== (prevMove > 0);
      const moveChanged = startOrStop || Math.abs(curMove - prevMove) > 0.05;
      const now = performance.now();
      const changed = angleDelta > 0.045 || moveChanged;
      ctrl.sendClock += dt;
      if (startOrStop || (changed && now - ctrl.lastSentInput.time >= 16) || ctrl.sendClock >= INPUT_INTERVAL) {
        ctrl.sendClock = 0;
        ctrl.sendInput(startOrStop);
      }
    }
  }

  if (local) {
    for (let si = 0; si < 3; si++) {
      local.skillDeniedTimers[si] = Math.max(0, (local.skillDeniedTimers[si] || 0) - dt);
      if (!ctrl.host) {
        local.skillReadyTimers[si] = Math.max(0, (local.skillReadyTimers[si] || 0) - dt);
      }
    }
    local.recoverDeniedTimer = Math.max(0, (local.recoverDeniedTimer || 0) - dt);
    if (!ctrl.host) {
      if ((local.recoverCd || 0) > 0) {
        local.recoverCd = Math.max(0, local.recoverCd - dt);
        if (local.recoverCd <= 0) local.recoverReadyTimer = 1.0;
      }
      local.recoverReadyTimer = Math.max(0, (local.recoverReadyTimer || 0) - dt);
    }
  }

  ctrl.onSyncSkillUI();
  ctrl._lbRefreshAcc += dt;
  if (ctrl._lbRefreshAcc >= 0.25) {
    ctrl._lbRefreshAcc = 0;
    ctrl.onSyncLeaderboardUI();
  }

  ctrl._syncMultiplayerHUD(fps);
}
