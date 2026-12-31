import { roomCapacity } from './room-rules.js';
import { clearQueuedActions } from '../engine/unit.js';
import { sendBattleUpdates } from './events.js';

export const REJOIN_MS = 25000;
const TOKEN = /^[a-f0-9]{32}$/;

export function clearPilot(unit, computer) {
  if (!unit) return;
  clearQueuedActions(unit);
  unit.linkPilot = computer;
  unit.moveThrottle = 0;
  if (unit.input) unit.input.angle = unit.angle;
  unit.abilityWindup = 0;
}

// A key belongs to one private reliable channel. Never copy it into the
// public roster, PeerJS metadata, invites, input snapshots or local storage.
export class RoomRecovery {
  constructor(ctrl) {
    this.ctrl = ctrl;
    this.seats = new Map();
    this.clear();
  }

  // Canceling the browser prompt must not send a leave packet. pagehide
  // and the in-game departure action are the two committed exit paths.
  watchHostExit() {
    if (!this.ctrl.host || !globalThis.window?.addEventListener || this.removeExit) return;
    const prompt = event => {
      const { active, host, match } = this.ctrl;
      if (!active || !host || !match || match.phase === 'over') return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', prompt);
    this.removeExit = () => {
      window.removeEventListener('beforeunload', prompt);
      this.removeExit = null;
    };
  }

  clear() {
    this.removeExit?.();
    this.stopRetries();
    this.seats.clear();
    this.key = null;
  }

  issue(id) {
    if (!globalThis.crypto?.getRandomValues) return undefined;
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const key = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    this.seats.set(id, { key, until: 0 });
    return key;
  }

  admit(conn, hello) {
    const ctrl = this.ctrl;
    const playing = ctrl.match && ctrl.match.phase !== 'over';
    if (conn.metadata?.resume) {
      if (!hello) return { ok: true }; // Wait for proof on the data channel.
      const { id, round, key } = hello.resume || {};
      const seat = this.seats.get(id);
      if (round === ctrl.round && seat && key === seat.key &&
          (!seat.until || performance.now() < seat.until) &&
          ctrl.players.some(p => p.id === id) && (seat.until || ctrl.clients.has(id))) {
        return { ok: true, slotId: id };
      }
      return { ok: false, msg: '原席位已失效或本局已结束，无法归队。' };
    }
    if (playing || hello?.resume) return { ok: false, msg: '该房间正在对战，请等待本局结束或换房间号。' };
    const capacity = roomCapacity(ctrl.roomRules?.teamMode);
    if (ctrl.players.length >= capacity) return {
      ok: false,
      msg: ctrl.roomRules?.teamMode === 'coop' ? '同队打电脑已满（5/5），请联系房主。' : '该房间已满（10/10），请换一个房间号。',
    };
    let id = 1;
    while (ctrl.players.some(p => p.id === id)) id++;
    return { ok: true, slotId: id };
  }

  hold(id) {
    const ctrl = this.ctrl;
    const playing = ctrl.match && ctrl.match.phase !== 'over';
    const seat = this.seats.get(id);
    if (!seat) {
      if (playing) ctrl.world?.convertRemoteHumanToBot?.(id);
      return false;
    }
    seat.until = performance.now() + REJOIN_MS;
    const player = ctrl.players.find(p => p.id === id);
    if (player) {
      player.ready = false;
      player.offline = true;
    }
    if (!playing) return true;
    clearPilot(ctrl.world?.getHumanMech(id), true);
    ctrl.world?.showBanner?.(ctrl.playerName(id) + ' 离线 · 电脑接替', '#c7e1f7', 2.2);
    if (ctrl.match.waitingForScreen) ctrl.syncViewportPause();
    return true;
  }

  expire(now) {
    let changed = false;
    for (const [id, seat] of this.seats) {
      if (!seat.until || now < seat.until) continue;
      this.seats.delete(id);
      changed = true;
    }
    // Keep the original player ID for attribution until the result is frozen.
    if (changed && (!this.ctrl.match || this.ctrl.match.phase === 'over')) {
      this.releaseAbsent();
      this.ctrl._hostBroadcastLobby();
      this.ctrl.showReady();
    }
  }

  releaseAbsent() {
    const ctrl = this.ctrl;
    ctrl.players = ctrl.players.filter(p => !p.id || ctrl.clients.has(p.id) || this.seats.has(p.id));
    if (!ctrl.clients.size) {
      ctrl.overAcked = true;
      if (!ctrl.match && ctrl.players.length === 1) ctrl.connected = false;
    }
  }

  restore(client, cursor) {
    const ctrl = this.ctrl;
    this.seats.get(client.id).until = 0;
    ctrl.connected = true;
    const player = ctrl.players.find(p => p.id === client.id);
    if (player) delete player.offline;
    client.connected = true;
    if (!ctrl.match) {
      ctrl._hostBroadcastLobby();
      ctrl.showReady();
      return;
    }
    const unit = ctrl.world.getHumanMech(client.id);
    clearPilot(unit, false);
    client.logCursor = Number.isSafeInteger(cursor) && cursor >= 0 &&
      cursor <= (ctrl.world.battleLogs?.[unit?.team]?.length ?? 0) ? cursor : 0;
    ctrl._slowCounter = 0;
    ctrl.broadcast(true);
    ctrl.sentLogCount = -1;
    sendBattleUpdates(ctrl);
    if (ctrl.match.phase === 'over') {
      ctrl.sendOver();
      ctrl._hostBroadcastLobby();
      ctrl.showReady();
    } else {
      ctrl.syncViewportPause();
      ctrl.world.showBanner?.(ctrl.playerName(client.id) + ' 已归队', '#a4f4dd', 1.6);
    }
  }

  request() {
    const { world, localId, round } = this.ctrl;
    const team = world.getLocalMech()?.team;
    return { id: localId, round, key: this.key, cursor: world.battleLogs?.[team]?.length || 0 };
  }

  refreshPrompt() {
    const { lobby, match } = this.ctrl;
    if (this.pending && (!match || match.phase === 'over')) {
      this.ctrl.status('连接中断，正在返回原席位…');
      return;
    }
    const resume = lobby.$('btn-resume');
    if (resume) {
      resume.hidden = this.pending;
      if (!this.pending) resume.disabled = false;
    }
    const leave = lobby.$('stop-rejoin');
    if (leave) leave.hidden = !this.pending;
    const tip = lobby.$('rejoin-tip');
    if (tip) tip.hidden = !this.pending;
    if (!this.pending) return;
    const text = lobby.qs('.pause-pill-text');
    const seconds = Math.max(0, Math.ceil((this.until - performance.now()) / 1000));
    if (text) text.textContent = '正在归队 · 剩余 ' + seconds + ' 秒';
  }

  stopRetries() {
    const shown = this.pending;
    clearTimeout(this.retry);
    clearTimeout(this.timeout);
    this.pending = this.confirmed = false;
    this.retry = this.timeout = null;
    this.attempt = 0;
    this.until = 0;
    if (shown) this.refreshPrompt();
  }

  lost(reason) {
    const ctrl = this.ctrl;
    if (!ctrl.active || ctrl.host ||
        !TOKEN.test(this.key) || (!ctrl.connected && !this.pending)) {
      ctrl.fail(reason);
      return;
    }
    if (!this.pending) {
      this.pending = true;
      this.until = performance.now() + REJOIN_MS;
      this.timeout = setTimeout(() => ctrl.fail('未能在 25 秒内归队。请确认房主仍在线，或在下局重新加入。'), REJOIN_MS);
    }
    this.confirmed = false;
    ctrl.connected = false;
    ctrl.transport.cleanup();
    if (ctrl.match && ctrl.match.phase !== 'over') {
      ctrl.world.state = 'paused';
      ctrl._stallPaused = true;
      ctrl.onResetInputs();
      ctrl.onSyncPauseUI();
      const overlay = ctrl.lobby.$('overlay-pause');
      overlay?.classList?.add('visible');
      overlay?.setAttribute?.('aria-hidden', 'false');
    }
    this.refreshPrompt();
    clearTimeout(this.retry);
    const generation = ctrl.transport.generation;
    const delay = Math.min(2200, 350 * 2 ** this.attempt++);
    this.retry = setTimeout(() => {
      if (!this.pending || generation !== ctrl.transport.generation || performance.now() >= this.until) return;
      this.retry = setTimeout(() => this.lost(reason), 5600);
      try {
        ctrl.transport.openPeer('guest', ctrl.code, generation, 'resume', 0);
      } catch {
        this.lost(reason);
      }
    }, delay);
  }

  hello(message) {
    const ctrl = this.ctrl;
    if (!this.pending) {
      if (TOKEN.test(message.key)) this.key = message.key;
      return false;
    }
    if (!message.resumed || message.assignedId !== ctrl.localId || message.round !== ctrl.round ||
        performance.now() >= this.until) {
      ctrl.fail('原房间或席位已变化，未能归队。');
      return true;
    }
    this.confirmed = true;
    ctrl.connected = true;
    clearTimeout(ctrl.transport.deadline);
    ctrl.transport.lastHeard = performance.now();
    if (!ctrl.match || ctrl.match.phase === 'over') {
      this.finish();
      ctrl.status('已返回原席位，请重新准备。');
      return true;
    }
    // The host handed this seat to a bot while the link was down.
    // Replayed battle notes must not earn personal field achievements.
    ctrl.world.usedAIThisRun = true;
    ctrl.sync.reset();
    ctrl.pingToken = ctrl.ping = null;
    ctrl.phaseSequence = ctrl.s1Seq = ctrl.s2Seq = ctrl.recSeq = ctrl.inputSeq = 0;
    ctrl._attackHeld = ctrl._attackPulse = false;
    ctrl._pendingAim = ctrl._pendingAttackAim = ctrl._heldAttackAim = ctrl._pendingDistance = null;
    ctrl.onResetInputs();
    return true;
  }

  finish() {
    const ctrl = this.ctrl;
    this.stopRetries();
    ctrl._stallPaused = false;
    ctrl._lastSyncedPaused = null;
    ctrl.blockedRound = null;
    ctrl.transport.openFastChannel(ctrl.code, ctrl.localId);
    if (ctrl.match?.phase === 'playing') ctrl.world.showBanner?.('已归队', '#a4f4dd', 1.4);
  }
}
