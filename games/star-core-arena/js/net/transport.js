import { DUEL_CODE_ALPHABET, DUEL_PROTOCOL, MAX_ARENA_SNAKES } from '../core/constants.js';
import {
  MSG_BIN_INPUT,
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

export const PEER_PREFIX = 'starcore-';
export const STUN_SERVERS = Object.freeze([
  Object.freeze({ urls: 'stun:stun.miwifi.com:3478' }),
  Object.freeze({ urls: 'stun:stun.qq.com:3478' }),
  Object.freeze({ urls: 'stun:stun.cloudflare.com:3478' }),
  Object.freeze({ urls: 'stun:stun.l.google.com:19302' }),
  Object.freeze({ urls: 'stun:stun1.l.google.com:19302' }),
]);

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

export function computeHostScore() {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const isTouch = Boolean(nav && nav.maxTouchPoints > 0);
  const conn = nav ? (nav.connection || nav.mozConnection || nav.webkitConnection) : null;
  const netType = String(conn?.type || '').toLowerCase();
  const eff = String(conn?.effectiveType || '').toLowerCase();
  const cores = nav?.hardwareConcurrency || 4;
  let score = 50;
  if (!isTouch) score += 30;
  if (netType === 'ethernet' || netType === 'wifi') score += 20;
  else if (netType === 'cellular' || eff === '3g' || eff === '2g' || eff === 'slow-2g') score -= 20;
  if (cores >= 6) score += 5;
  const devLabel = isTouch ? '手机' : '电脑';
  const netLabel = netType === 'ethernet'
    ? '有线'
    : netType === 'wifi'
      ? 'Wi-Fi'
      : netType === 'cellular'
        ? '蜂窝'
        : isTouch
          ? '移动网'
          : '宽带';
  return { score, label: `${devLabel}·${netLabel}` };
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
    this.getLocalId = handlers.getLocalId || (() => 0);
    this.canAcceptClient = handlers.canAcceptClient || (() => ({ ok: true, msg: '' }));

    this.generation = 0;
    this.peer = null;
    this.conn = null;
    this.fastConn = null;
    this.clients = new Map();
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
      if (tag === MSG_BIN_INPUT) message = decodeInputBin(raw);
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
    this.onRoleSwitch(isHost);
    clearTimeout(this.deadline);
    this.deadline = setTimeout(
      () => this.onFail('连接超时。请确认好友也输入了相同房间号，或换网络后重试。'),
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
        this.onHostOpen(code, mode);
      } else {
        const conn = peer.connect(peerIdFor(code), {
          reliable: true,
          serialization: 'json',
          metadata: { protocol: this.protocol },
        });
        this.bindConnection(conn);
      }
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) {
        try { conn.close(); } catch {}
        return;
      }
      if (conn.metadata?.channel === 'fast' && conn.metadata?.protocol === this.protocol) {
        if (this.isHost()) {
          const slotId = conn.metadata?.slotId;
          let target = Number.isInteger(slotId) ? this.clients.get(slotId) : null;
          if (!target && conn.peer) {
            for (const c of this.clients.values()) {
              if (c.peerId === conn.peer && !c.fastConn) {
                target = c;
                break;
              }
            }
          }
          if (!target && this.clients.size === 1) {
            const only = [...this.clients.values()][0];
            if (only && !only.fastConn) target = only;
          }
          if (target) {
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
        conn.on('open', () => {
          try { conn.send({ type: 'reject', message: msg }); } catch {}
          setTimeout(() => { try { conn.close(); } catch {} }, 300);
        });
        return;
      }

      this.acceptClientConnection(conn);
    });

    peer.on('error', (error) => {
      if (this.peer !== peer) return;
      if (this.isConnected() && ['network', 'server-error', 'socket-error', 'peer-unavailable'].includes(error.type)) {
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
        'peer-unavailable': `找不到房间 ${code}。请确认双方输入的房间号完全一致。`,
        'unavailable-id': '房间号已被占用，请换一个房间号或直接输入同号加入。',
        'browser-incompatible': '当前浏览器不支持联机，请使用新版 Chrome、Edge 或 Safari。',
      };
      this.onFail(messages[error.type] || '联机连接失败。请重试或换一个网络；公共服务可能暂时不可用。');
    });

    peer.on('disconnected', () => {
      if (this.peer === peer && !this.isConnected()) {
        this.onFail('房间服务连接已断开，请重新进入房间。');
      }
    });
  }

  acceptClientConnection(conn) {
    clearTimeout(this.deadline);
    let slotId = 1;
    while (slotId < MAX_ARENA_SNAKES && this.clients.has(slotId)) slotId++;
    if (slotId >= MAX_ARENA_SNAKES) {
      conn.on('open', () => {
        try { conn.send({ type: 'reject', message: `该房间已满（${MAX_ARENA_SNAKES}/${MAX_ARENA_SNAKES}）。` }); } catch {}
        setTimeout(() => { try { conn.close(); } catch {} }, 300);
      });
      return;
    }

    const client = {
      id: slotId,
      peerId: conn.peer || '',
      conn,
      fastConn: null,
      connected: false,
      lastHeard: performance.now(),
      lastInput: performance.now(),
      ping: null,
      pingToken: null,
      remotePhase: 0,
      remoteS1: 0,
      remoteS2: 0,
      remoteRec: 0,
      overAcked: false,
      device: null,
      handshakeTimer: null,
      _drop: null,
    };
    this.clients.set(slotId, client);
    if (this.clients.size === 1) this.conn = conn;
    this.onIncomingClient(slotId, client);

    const isCurrent = () => (this.clients.get(slotId) === client || (!this.isHost() && this.conn === conn)) && this.isActive();

    const onDrop = (reasonMsg) => {
      clearTimeout(client.handshakeTimer);
      client.handshakeTimer = null;
      if (!isCurrent()) return;
      if (!this.isHost()) {
        this.onFail('房主已离开或连接中断。本局已结束，可重新创建或加入房间。');
        return;
      }
      this.clients.delete(slotId);
      if (client.fastConn) {
        try { client.fastConn.close(); } catch {}
      }
      const first = [...this.clients.values()][0] || null;
      this.conn = first ? first.conn : null;
      this.fastConn = first ? first.fastConn : null;
      this.onClientDropped(slotId, reasonMsg);
    };
    client._drop = onDrop;

    // Guard against half-open incoming connections that never complete hello handshake
    client.handshakeTimer = setTimeout(() => {
      if (isCurrent() && this.isHost() && !client.connected) {
        try { conn.close(); } catch {}
        onDrop('新加入玩家握手超时，已自动清理席位。');
      }
    }, 15000);

    conn.on('open', () => {
      if (!isCurrent() || !this.isHost()) return;
      this.sendOnChannel(client, { type: 'hello', protocol: this.protocol, assignedId: slotId }, true);
    });

    conn.on('data', (message) => {
      if (!isCurrent() || !message || typeof message !== 'object') return;
      if (client.handshakeTimer) {
        clearTimeout(client.handshakeTimer);
        client.handshakeTimer = null;
      }
      const now = performance.now();
      this.lastHeard = now;
      if (this.isHost()) {
        client.lastHeard = now;
        message._fromId = slotId;
      }
      this.onMessage(message);
    });

    conn.on('close', () => onDrop('好友已离开或连接中断。本局已结束，可重新创建或加入房间。'));
    conn.on('error', () => onDrop('对战连接发生错误，请重新连接。'));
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

  bindConnection(conn) {
    clearTimeout(this.deadline);
    this.conn = conn;
    const findHostedClient = () => {
      for (const c of this.clients.values()) {
        if (c.conn === conn) return c;
      }
      return null;
    };
    const current = () => (this.conn === conn || Boolean(findHostedClient())) && this.isActive();
    this.deadline = setTimeout(() => {
      if (current() && !this.isConnected()) {
        this.onFail('双方未能建立直连。请换网络后重试，或重新创建房间。');
      }
    }, 20000);

    conn.on('open', () => {
      if (current() && !this.isHost()) this.send({ type: 'hello', protocol: this.protocol }, true);
    });
    conn.on('data', (message) => {
      if (!current() || !message || typeof message !== 'object') return;
      const now = performance.now();
      this.lastHeard = now;
      if (this.isHost()) {
        const cl = findHostedClient();
        if (cl) {
          cl.lastHeard = now;
          message._fromId = cl.id;
        }
      }
      this.onMessage(message);
    });
    const handleCloseOrErr = (msg) => {
      if (!current()) return;
      if (this.isHost()) {
        const cl = findHostedClient();
        if (cl) {
          this.clients.delete(cl.id);
          if (cl.fastConn) {
            try { cl.fastConn.close(); } catch {}
          }
          const first = [...this.clients.values()][0] || null;
          this.conn = first ? first.conn : null;
          this.fastConn = first ? first.fastConn : null;
          this.onClientDropped(cl.id, '好友已离开或连接中断。本局已结束，可重新创建或加入房间。');
          return;
        }
      }
      this.onFail(msg);
    };
    conn.on('close', () => handleCloseOrErr('房主已离开或连接中断。本局已结束，可重新创建或加入房间。'));
    conn.on('error', () => handleCloseOrErr('对战连接发生错误，请重新连接。'));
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
      if (isArrayBuf(payload)) this.onPacketBytes(payload.byteLength);
    }

    try {
      ch.send(payload);
    } catch {
      if (!target && ch === this.conn) this.onFail('连接已中断，请重新创建或加入房间。');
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

  cleanup() {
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
    const clients = [...this.clients.values()];
    this.clients.clear();
    this.peer = null;
    this.conn = null;
    this.fastConn = null;

    for (const c of clients) {
      clearTimeout(c.handshakeTimer);
      c.handshakeTimer = null;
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
  }
}
