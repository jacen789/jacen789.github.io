import { DUEL_CODE_ALPHABET, DUEL_PROTOCOL, MAX_ARENA_MECHS } from '../core/constants.js';
import {
  MSG_BIN_INPUT,
  MSG_BIN_STEER,
  MSG_BIN_PING,
  MSG_BIN_PONG,
  MSG_BIN_STATE,
  decodeInputBin,
  decodePingBin,
  decodeStateBin,
  encodeInputBin,
  encodePingBin,
  encodeStateBin,
  isArrayBuf,
} from './codec.js';

export const PEER_PREFIX = 'battle-of-kunlun-';
export const STUN_SERVERS = Object.freeze([
  Object.freeze({ urls: 'stun:stun.miwifi.com:3478' }),
  Object.freeze({ urls: 'stun:stun.qq.com:3478' }),
  Object.freeze({ urls: 'stun:stun.cloudflare.com:3478' }),
  Object.freeze({ urls: 'stun:stun.l.google.com:19302' }),
]);

const JOIN_TIMEOUT = 15000;
const SIGNAL_ERROR = '无法连接房间服务。请检查网络，稍后重试。';
const DIRECT_ERROR = '已找到房间，但双方无法直连。请一方切换网络或手机热点后重试。';

function watchIce(conn, fail) {
  const pc = conn.peerConnection;
  if (!pc?.addEventListener) return;
  // Capture first. PeerJS removes the peer connection during its own error handler.
  const stop = () => pc.removeEventListener('iceconnectionstatechange', changed, true);
  const changed = () => {
    if (pc.iceConnectionState !== 'failed') return;
    stop();
    fail();
  };
  pc.addEventListener('iceconnectionstatechange', changed, true);
  conn.on('close', stop);
  changed();
}

function rejectClient(conn, message) {
  const reject = () => {
    try { conn.send({ type: 'reject', message }); } catch {}
    setTimeout(() => { try { conn.close(); } catch {} }, 300);
  };
  if (conn.open) reject();
  else conn.on('open', reject);
}

export function peerIdFor(code) {
  return PEER_PREFIX + String(code || '').toLowerCase();
}

export function randomCode() {
  const alphabet = DUEL_CODE_ALPHABET || 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const cryptoObj = globalThis.crypto;
  if (cryptoObj?.getRandomValues) {
    return Array.from(cryptoObj.getRandomValues(new Uint8Array(6)), (x) => alphabet[x & 31]).join('');
  }
  return Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
}

let sdkPromise = null;
export function loadPeer() {
  if (typeof globalThis.Peer === 'function') return Promise.resolve();
  if (typeof document === 'undefined') {
    return Promise.reject(new Error('联机组件仅支持浏览器环境。'));
  }
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'vendor/peerjs-1.5.5.min.js';
      const timer = setTimeout(() => script.onerror(), 15000);
      script.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      script.onerror = () => {
        clearTimeout(timer);
        script.remove();
        sdkPromise = null;
        reject(new Error('联机组件加载失败，请刷新重试。'));
      };
      document.head.appendChild(script);
    });
  }
  return sdkPromise;
}

export class PeerTransport {
  constructor(handlers = {}) {
    this.protocol = handlers.protocol || DUEL_PROTOCOL;
    this.PeerCtor = handlers.PeerCtor || null;
    this.onMessage = handlers.onMessage || (() => {});
    this.onHostOpen = handlers.onHostOpen || (() => {});
    this.onIncomingClient = handlers.onIncomingClient || (() => null);
    this.onRejoined = handlers.onRejoined || (() => {});
    this.getRejoin = handlers.getRejoin;
    this.onClientDropped = handlers.onClientDropped || (() => {});
    this.onStatus = handlers.onStatus || (() => {});
    this.onFail = handlers.onFail || (() => {});
    this.onRoleSwitch = handlers.onRoleSwitch || (() => {});
    this.onPacketBytes = handlers.onPacketBytes || (() => {});
    this.onSlowSnapshot = handlers.onSlowSnapshot || (() => {});
    this.getLastBinSlow = handlers.getLastBinSlow || (() => null);
    this.isActive = handlers.isActive || (() => true);
    this.isHost = handlers.isHost || (() => false);
    this.isConnected = handlers.isConnected || (() => false);
    this.getJoinProfile = handlers.getJoinProfile || (() => null);
    this.canAcceptClient = handlers.canAcceptClient || (() => ({ ok: true, msg: '' }));

    this.generation = 0;
    this.peer = null;
    this.conn = null;
    this.fastConn = null;
    this.clients = new Map();
    this.pending = new Map();
    this.deadline = null;
    this.retryTimer = null;
    this.lastHeard = 0;
  }

  _getPeerCtor() {
    return this.PeerCtor || globalThis.Peer;
  }

  supportsBinaryFast(ch) {
    if (!ch || !ch.open) return false;
    if (ch.serialization === 'raw' || ch.metadata?.serialization === 'raw') return true;
    return Boolean(ch.dataChannel && typeof ch.dataChannel.send === 'function' && ch.serialization !== 'json');
  }

  _decodePayload(raw) {
    if (isArrayBuf(raw) || ArrayBuffer.isView(raw)) {
      const view = ArrayBuffer.isView(raw)
        ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
        : new Uint8Array(raw);
      const tag = view.length > 0 ? view[0] : 0;
      let message = null;
      if (tag === MSG_BIN_INPUT || tag === MSG_BIN_STEER) message = decodeInputBin(raw);
      else if (tag === MSG_BIN_STATE) message = decodeStateBin(raw, this.getLastBinSlow());
      else if (tag === MSG_BIN_PING || tag === MSG_BIN_PONG) message = decodePingBin(raw);
      if (message?.type === 'state' && message.world?._hasSlow) {
        this.onSlowSnapshot(message.world);
      }
      return message;
    }
    return raw;
  }

  openPeer(attemptRole, code, generation, mode, retriesLeft = 1) {
    if (!this.isActive() || this.generation !== generation) return;
    const isHost = attemptRole === 'host';
    const resume = mode === 'resume' && !isHost;
    if (!resume) this.onRoleSwitch(isHost);
    clearTimeout(this.deadline);
    this.deadline = setTimeout(
      () => this.onFail('等待房间服务超时。请检查网络，稍后重试。'),
      25000
    );
    const PeerCtor = this._getPeerCtor();
    const peerId = isHost ? peerIdFor(code) : PEER_PREFIX + 'guest-' + randomCode();
    const peer = (this.peer = new PeerCtor(peerId, {
      debug: 0,
      config: { iceServers: STUN_SERVERS },
    }));

    peer.on('open', () => {
      if (this.peer !== peer) return;
      if (isHost) {
        clearTimeout(this.deadline);
        if (!this.isConnected()) this.onHostOpen(code, mode);
      } else {
        const conn = peer.connect(peerIdFor(code), {
          reliable: true,
          serialization: 'json',
          metadata: { protocol: this.protocol, resume },
        });
        this.bindConnection(conn, resume);
      }
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) {
        try { conn.close(); } catch {}
        return;
      }
      if (conn.metadata?.channel === 'fast' && conn.metadata?.protocol === this.protocol) {
        if (this.isHost()) {
          // A delayed channel from a departed device must never steer
          // the next friend who happened to take its seat.
          const target = this.clients.get(conn.metadata.slotId);
          if (target && conn.peer && target.peerId === conn.peer) {
            this.bindFastConnection(conn, target);
            return;
          }
        } else if (this.conn && !this.fastConn && (!this.conn.peer || !conn.peer || conn.peer === this.conn.peer)) {
          this.bindFastConnection(conn);
          return;
        }
        try { conn.close(); } catch {}
        return;
      }

      const check = this.canAcceptClient(conn);
      if (!this.isHost() || conn.metadata?.protocol !== this.protocol || !check.ok) {
        const msg = conn.metadata?.protocol !== this.protocol
          ? '版本不一致或无法加入该房间，请刷新重试。'
          : (check.msg || '无法加入该房间。');
        rejectClient(conn, msg);
        return;
      }

      this.acceptClientConnection(conn);
    });

    peer.on('error', (error) => {
      if (this.peer !== peer) return;
      if (this.isConnected() && ['network', 'server-error', 'socket-error', 'socket-closed', 'peer-unavailable', 'webrtc'].includes(error.type)) {
        return;
      }
      if (isHost && mode === 'auto' && error.type === 'unavailable-id') {
        this.peer = null;
        try { peer.destroy(); } catch {}
        this.onStatus(`发现房间 ${code}，正在与好友握手连接…`);
        this.openPeer('guest', code, generation, mode, retriesLeft);
        return;
      }
      if (!isHost && mode === 'auto' && error.type === 'peer-unavailable' && retriesLeft > 0) {
        this.peer = null;
        try { peer.destroy(); } catch {}
        this.onStatus(`正在重试配对房间 ${code}…`);
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          this.openPeer('host', code, generation, mode, retriesLeft - 1);
        }, 150 + Math.floor(Math.random() * 250));
        return;
      }
      const messages = {
        'network': SIGNAL_ERROR,
        'server-error': SIGNAL_ERROR,
        'socket-error': SIGNAL_ERROR,
        'socket-closed': SIGNAL_ERROR,
        'webrtc': DIRECT_ERROR,
        'peer-unavailable': `找不到房间 ${code}。请确认双方输入的房间号完全一致。`,
        'unavailable-id': '房间号已被占用，请换一个房间号或直接输入同号加入。',
        'browser-incompatible': '当前浏览器不支持联机，请使用新版 Chrome、Edge 或 Safari。',
      };
      this.onFail(messages[error.type] || '联机连接失败。请重试或换一个网络；公共服务可能暂时不可用。');
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer) return;
      if (!this.isConnected()) {
        this.onFail('房间服务连接已断开，请重新进入房间。');
      } else if (isHost && !this.retryTimer) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          if (this.peer === peer && peer.disconnected && !peer.destroyed) {
            try { peer.reconnect(); } catch {}
          }
        }, 1200);
      }
    });
  }

  acceptClientConnection(conn) {
    if (this.pending.size >= MAX_ARENA_MECHS - 1) {
      rejectClient(conn, '正在连接的好友较多，请稍后重试。');
      return;
    }
    // A signalling offer may never open a data channel. It must not occupy
    // a team slot, block ready players, or close the host's room on timeout.
    let client = null;
    const releasePending = () => {
      const timer = this.pending.get(conn);
      if (!this.pending.delete(conn)) return false;
      clearTimeout(timer);
      return true;
    };
    const isCurrent = () => this.isHost() && this.isActive() && client && this.clients.get(client.id) === client;
    const onDrop = reason => {
      if (releasePending()) {
        if (!this.clients.size && !this.pending.size && this.isHost() && this.isActive()) {
          this.onStatus('好友未能直连。房号不变，请一方切换网络或手机热点后重试。', true);
        }
        return;
      }
      if (!isCurrent()) return;
      this.clients.delete(client.id);
      if (client.fastConn) {
        try { client.fastConn.close(); } catch {}
      }
      const first = this.clients.values().next().value;
      this.conn = first?.conn ?? null;
      this.fastConn = first?.fastConn ?? null;
      this.onClientDropped(client.id, reason);
    };
    this.pending.set(conn, setTimeout(() => {
      if (!this.pending.has(conn)) return;
      onDrop();
      try { conn.close(); } catch {}
    }, JOIN_TIMEOUT));

    conn.on('data', message => {
      if (!message || typeof message !== 'object') return;
      if (!client) {
        if (message.type !== 'hello' || !releasePending()) return;
        // A countdown may have started since the invitation was opened.
        const check = this.canAcceptClient(conn, message);
        if (message.protocol !== this.protocol || !this.isHost() || !this.isActive() || !check.ok) {
          rejectClient(conn, check.msg || '房间已变化，请刷新后重新加入。');
          return;
        }
        let id = check.slotId ?? 1;
        if (check.slotId == null) while (this.clients.has(id)) id++;
        const old = this.clients.get(id);
        const resume = Boolean(conn.metadata?.resume && check.slotId && message.resume);
        if (!Number.isInteger(id) || id < 1 || id >= MAX_ARENA_MECHS || (old && !resume)) {
          rejectClient(conn, '房间已满，请换一个房间号。');
          return;
        }
        client = {
          id, peerId: conn.peer || '', conn, fastConn: null, connected: false,
          lastHeard: performance.now(), lastInput: performance.now(), ping: null, pingToken: null,
          remotePhase: 0, remoteS1: 0, remoteS2: 0, remoteRec: 0, overAcked: false, _drop: onDrop,
        };
        this.clients.set(id, client);
        if (this.clients.size === 1 || old?.conn === this.conn) this.conn = conn;
        const hello = { type: 'hello', protocol: this.protocol, assignedId: id };
        if (resume) {
          // Bind the new owner first. A late close or buffered input from the
          // superseded connection can no longer reach this seat.
          if (old) {
            if (this.fastConn === old.fastConn) this.fastConn = null;
            try { old.fastConn?.close(); } catch {}
            try { old.conn?.close(); } catch {}
          }
          this.lastHeard = client.lastHeard;
          this.sendOnChannel(client, { ...hello, resumed: true, round: message.resume.round }, true);
          if (isCurrent()) this.onRejoined(client, message.resume.cursor);
          return;
        }
        hello.key = this.onIncomingClient(id, message.profile);
        this.sendOnChannel(client, hello, true);
      } else if (message.type === 'hello') return;

      if (!isCurrent()) return;
      this.lastHeard = client.lastHeard = performance.now();
      message._fromId = client.id;
      this.onMessage(message);
    });
    conn.on('close', () => onDrop('好友已离开或连接中断。'));
    conn.on('error', () => onDrop('对战连接发生错误，请重新连接。'));
    watchIce(conn, () => {
      onDrop(DIRECT_ERROR);
      try { conn.close(); } catch {}
    });
  }

  forceDropClient(slotId, reasonMsg = '好友超时未响应，连接已断开。') {
    const client = this.clients.get(slotId);
    if (!client) return false;
    try { client.conn?.close(); } catch {}
    if (typeof client._drop === 'function') {
      client._drop(reasonMsg);
      return true;
    }
    this.clients.delete(slotId);
    if (client.fastConn) {
      try { client.fastConn.close(); } catch {}
    }
    const first = [...this.clients.values()][0] || null;
    this.conn = first ? first.conn : null;
    this.fastConn = first ? first.fastConn : null;
    this.onClientDropped(slotId, reasonMsg);
    return true;
  }

  bindConnection(conn, resume = false) {
    clearTimeout(this.deadline);
    this.conn = conn;
    const current = () => this.conn === conn && !this.isHost() && this.isActive();
    this.deadline = setTimeout(() => {
      if (current() && !this.isConnected()) {
        this.onFail(conn.open ? '房间握手超时，请用原房号重试。' : DIRECT_ERROR);
      }
    }, JOIN_TIMEOUT);

    conn.on('open', () => {
      if (!current()) return;
      const detail = resume ? { resume: this.getRejoin() } : { profile: this.getJoinProfile() };
      this.send({ type: 'hello', protocol: this.protocol, ...detail }, true);
    });
    conn.on('data', (message) => {
      if (!current() || !message || typeof message !== 'object') return;
      const now = performance.now();
      this.lastHeard = now;
      this.onMessage(message);
    });
    let failed = false;
    const handleCloseOrErr = (msg) => {
      if (!current() || failed) return;
      failed = true;
      clearTimeout(this.deadline);
      this.onFail(conn.peerConnection?.iceConnectionState === 'failed' ? DIRECT_ERROR : msg);
    };
    conn.on('close', () => handleCloseOrErr('房主离开或连接中断，请重新进入房间。'));
    conn.on('error', () => handleCloseOrErr('对战连接发生错误，请重新连接。'));
    watchIce(conn, () => handleCloseOrErr(DIRECT_ERROR));
  }

  openFastChannel(code, slotId) {
    this._fastTargetCode = code || this._fastTargetCode || '';
    this._fastTargetSlotId = Number.isInteger(slotId) ? slotId : this._fastTargetSlotId;
    if (!this.peer || this.fastConn || !this._fastTargetCode) return;
    try {
      const fast = this.peer.connect(peerIdFor(this._fastTargetCode), {
        reliable: false,
        serialization: 'raw',
        metadata: {
          protocol: this.protocol,
          channel: 'fast',
          serialization: 'raw',
          slotId: this._fastTargetSlotId,
        },
      });
      if (fast) this.bindFastConnection(fast);
    } catch {}
  }

  bindFastConnection(conn, client = null) {
    if (client) {
      client.fastConn = conn;
      if (this.clients.size === 1) this.fastConn = conn;
    } else {
      this.fastConn = conn;
    }
    const resolveClient = () => {
      if (!this.isHost()) return null;
      if (client && this.clients.get(client.id) === client && client.fastConn === conn) return client;
      for (const c of this.clients.values()) {
        if (c.fastConn === conn) return c;
      }
      return null;
    };
    const current = () => (Boolean(resolveClient()) || (!this.isHost() && this.fastConn === conn)) && this.isActive();

    const handlePayload = (raw) => {
      if (!current()) return;
      if (typeof Blob !== 'undefined' && raw instanceof Blob && typeof raw.arrayBuffer === 'function') {
        raw.arrayBuffer().then((buf) => handlePayload(buf)).catch(() => {});
        return;
      }
      const message = this._decodePayload(raw);
      if (!message || typeof message !== 'object') return;
      const now = performance.now();
      const activeClient = resolveClient();
      if (activeClient) activeClient.lastHeard = now;
      this.lastHeard = now;
      if (activeClient) message._fromId = activeClient.id;
      this.onMessage(message);
    };

    conn.on('data', handlePayload);
    const gen = this.generation;
    const drop = () => {
      const activeClient = resolveClient();
      if (activeClient) {
        if (activeClient.fastConn === conn) activeClient.fastConn = null;
        if (this.fastConn === conn) this.fastConn = null;
      } else if (this.fastConn === conn) {
        this.fastConn = null;
        // Auto-recover dropped UDP fast channel while reliable connection remains open
        if (!this.isHost() && this.conn?.open && this._fastTargetCode && !this._fastRecoverTimer) {
          this._fastRecoverTimer = setTimeout(() => {
            this._fastRecoverTimer = null;
            if (this.generation === gen && this.isActive() && !this.isHost() && this.conn?.open && !this.fastConn) {
              this.openFastChannel(this._fastTargetCode, this._fastTargetSlotId);
            }
          }, 2000);
        }
      }
    };
    conn.on('close', drop);
    conn.on('error', drop);
    watchIce(conn, drop);
  }

  sendOnChannel(target, message, urgent = false, encodeOpts = null) {
    const conn = target?.conn || this.conn;
    const fastConn = target ? target.fastConn : this.fastConn;
    const isStream = !urgent && ((message.type === 'state' && message.meta?.phase === 'playing') || message.type === 'input');
    const isPingPong = !urgent && (message.type === 'ping' || message.type === 'pong');
    const useFast = (isStream || isPingPong) && Boolean(fastConn?.open);
    const ch = useFast ? fastConn : conn;
    if (!ch?.open) return;
    if (isStream && (ch.dataChannel?.bufferedAmount || 0) > 8192) return;

    let payload = message;
    if (useFast && this.supportsBinaryFast(ch)) {
      if (message.type === 'input') payload = encodeInputBin(message);
      else if (message.type === 'state') payload = encodeStateBin(message, encodeOpts || {});
      else if (message.type === 'ping' || message.type === 'pong') payload = encodePingBin(message.type, message.time);
      if (payload == null) return;
      if (isArrayBuf(payload)) this.onPacketBytes(payload.byteLength);
    }

    try {
      ch.send(payload);
    } catch {
      if (target && ch === target.conn) this.forceDropClient(target.id);
      else if (!target && ch === this.conn) this.onFail('连接已中断，请重新创建或加入房间。');
      else if (target && ch === target.fastConn) target.fastConn = null;
      else if (!target && ch === this.fastConn) this.fastConn = null;
    }
  }

  sendAll(message, urgent = false, encodeOpts = null) {
    if (this.isHost() && this.clients.size > 0) {
      for (const c of this.clients.values()) {
        this.sendOnChannel(c, message, urgent, encodeOpts);
      }
      return;
    }
    this.sendOnChannel(null, message, urgent, encodeOpts);
  }

  send(message, urgent = false, encodeOpts = null) {
    if (this.isHost() && this.clients.size > 0) {
      this.sendAll(message, urgent, encodeOpts);
      return;
    }
    this.sendOnChannel(null, message, urgent, encodeOpts);
  }

  cleanup(drain = false) {
    this.generation++;
    clearTimeout(this.deadline);
    clearTimeout(this.retryTimer);
    clearTimeout(this._fastRecoverTimer);
    this.deadline = null;
    this.retryTimer = null;
    this._fastRecoverTimer = null;
    this._fastTargetCode = '';
    this._fastTargetSlotId = null;

    const peer = this.peer;
    const conn = this.conn;
    const fast = this.fastConn;
    const pending = [...this.pending];
    this.pending.clear();
    for (const [waiting, timer] of pending) {
      clearTimeout(timer);
      try { waiting.close(); } catch {}
    }
    const clients = [...this.clients.values()];
    this.clients.clear();
    this.peer = null;
    this.conn = null;
    this.fastConn = null;

    // Detach immediately, then give PeerJS time to flush the reliable
    // host_left packet. This closure only touches the detached generation.
    const close = () => {
      for (const c of clients) {
        if (c.fastConn && c.fastConn !== fast) {
          try { c.fastConn.close(); } catch {}
        }
        if (c.conn && c.conn !== conn) {
          try { c.conn.close(); } catch {}
        }
      }
      if (fast) {
        try { fast.close(); } catch {}
      }
      if (conn) {
        try { conn.close(); } catch {}
      }
      if (peer) {
        try { peer.destroy(); } catch {}
      }
    };
    if (drain && clients.length) setTimeout(close, 250);
    else close();
  }
}
