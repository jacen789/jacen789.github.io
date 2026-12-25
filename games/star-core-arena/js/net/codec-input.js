import { clamp, normalizeAngle } from '../core/math.js';

export const MSG_BIN_INPUT = 0x01;
export const MSG_BIN_STATE = 0x02;
export const MSG_BIN_PING = 0x03;
export const MSG_BIN_PONG = 0x04;
export const MSG_BIN_STEER = 0x05;

const NO_AIM_SENTINEL = 32767;
const MAX_AIM_QUANT = 32000;

export const num = (v) => Number.isFinite(v);
export const rnd = (v) => Math.round(v || 0);
export const r2 = (v) => Math.round((v || 0) * 100) / 100;
export const clampI16 = (v) => Math.max(-32767, Math.min(32767, Math.round(v || 0)));

const clampAimI16 = (rad) =>
  Math.max(-MAX_AIM_QUANT, Math.min(MAX_AIM_QUANT, Math.round(normalizeAngle(rad) * 10000)));

export function isArrayBuf(x) {
  return (
    x instanceof ArrayBuffer ||
    (typeof x === 'object' && x !== null && Object.prototype.toString.call(x) === '[object ArrayBuffer]')
  );
}

export function toDataView(buf) {
  return ArrayBuffer.isView(buf)
    ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    : new DataView(buf);
}

let _txBuf = new ArrayBuffer(32768);
let _txView = new DataView(_txBuf);
let _txU8 = new Uint8Array(_txBuf);

export function txEnsure(needBytes) {
  if (needBytes <= _txU8.length) return _txView;
  let nextLen = _txU8.length;
  while (nextLen < needBytes) nextLen *= 2;
  const nextBuf = new ArrayBuffer(nextLen);
  new Uint8Array(nextBuf).set(_txU8);
  _txBuf = nextBuf;
  _txView = new DataView(_txBuf);
  _txU8 = new Uint8Array(_txBuf);
  return _txView;
}

export function txView() {
  return _txView;
}

export function txSlice(byteLength) {
  return _txBuf.slice(0, byteLength);
}

export function encodeInputBin(m) {
  const hasAim = Number.isFinite(m.aim);
  const hasAttackAim = Number.isFinite(m.attackAim);
  const moveQ = clamp(Math.round((Number.isFinite(m.move) ? m.move : 0) * 15), 0, 15);
  const steer = m.steerOnly === true;
  const needBytes = steer ? (hasAttackAim ? 14 : 12) : hasAttackAim ? 21 : hasAim ? 19 : 17;
  const v = txEnsure(needBytes);
  let off = 0;
  v.setUint8(off++, steer ? MSG_BIN_STEER : MSG_BIN_INPUT);
  v.setUint8(
    off++,
    (m.boost ? 1 : 0) | (m.aiAuto ? 2 : 0) | ((steer ? hasAttackAim : hasAim) ? 4 : 0) | (m.attack ? 8 : 0) | ((moveQ & 0x0f) << 4)
  );
  v.setUint16(off, clamp(m.round || 0, 0, 65535), true); off += 2;
  v.setUint16(off, clamp(m.epoch || 0, 0, 65535), true); off += 2;
  v.setInt16(off, clampI16(normalizeAngle(m.angle || 0) * 10000), true); off += 2;
  // High-frequency steering never repeats an action counter without
  // its release angle. Button edges travel on the ordered channel.
  if (steer) {
    v.setUint32(off, m.inputSeq, true);
    if (hasAttackAim) v.setInt16(off + 4, clampAimI16(m.attackAim), true);
    return txSlice(needBytes);
  }
  v.setUint32(off, Math.max(0, (m.phase || 0) >>> 0), true); off += 4;
  v.setUint16(off, clamp(m.s1 || 0, 0, 65535), true); off += 2;
  v.setUint16(off, clamp(m.s2 || 0, 0, 65535), true); off += 2;
  v.setUint8(off++, clamp(m.rec || 0, 0, 255));
  if (hasAttackAim) {
    v.setInt16(off, hasAim ? clampAimI16(m.aim) : NO_AIM_SENTINEL, true); off += 2;
    v.setInt16(off, clampAimI16(m.attackAim), true); off += 2;
  } else if (hasAim) {
    v.setInt16(off, clampAimI16(m.aim), true); off += 2;
  }
  return txSlice(off);
}

export function decodeInputBin(buf) {
  const view = toDataView(buf);
  if (view.byteLength < 12) return null;
  const steer = view.getUint8(0) === MSG_BIN_STEER;
  if (!steer && view.getUint8(0) !== MSG_BIN_INPUT) return null;
  const flags = view.getUint8(1);
  const out = {
    type: 'input',
    boost: (flags & 1) !== 0,
    aiAuto: (flags & 2) !== 0,
    attack: (flags & 8) !== 0,
    move: ((flags >> 4) & 0x0f) / 15,
    round: view.getUint16(2, true),
    epoch: view.getUint16(4, true),
    angle: view.getInt16(6, true) / 10000,
  };
  if (steer) {
    const aimed = (flags & 4) !== 0;
    if (view.byteLength !== (aimed ? 14 : 12)) return null;
    out.steerOnly = true;
    out.inputSeq = view.getUint32(8, true);
    if (aimed) out.attackAim = view.getInt16(12, true) / 10000;
    return out;
  }
  out.phase = view.getUint32(8, true);
  out.s1 = view.byteLength >= 14 ? view.getUint16(12, true) : 0;
  out.s2 = view.byteLength >= 16 ? view.getUint16(14, true) : 0;
  out.rec = view.byteLength >= 17 ? view.getUint8(16) : 0;
  if (view.byteLength >= 21) {
    const rawAim = view.getInt16(17, true);
    if ((flags & 4) !== 0 && rawAim !== NO_AIM_SENTINEL) {
      out.aim = rawAim / 10000;
    }
    const rawAtkAim = view.getInt16(19, true);
    if (rawAtkAim !== NO_AIM_SENTINEL) {
      out.attackAim = rawAtkAim / 10000;
    }
  } else if ((flags & 4) !== 0 && view.byteLength >= 19) {
    out.aim = view.getInt16(17, true) / 10000;
  }
  return out;
}

export function encodePingBin(type, time) {
  const v = txEnsure(9);
  v.setUint8(0, type === 'pong' ? MSG_BIN_PONG : MSG_BIN_PING);
  v.setFloat64(1, Number(time) || 0, true);
  return txSlice(9);
}

export function decodePingBin(buf) {
  const view = toDataView(buf);
  if (view.byteLength < 9) return null;
  const tag = view.getUint8(0);
  if (tag !== MSG_BIN_PING && tag !== MSG_BIN_PONG) return null;
  return { type: tag === MSG_BIN_PING ? 'ping' : 'pong', time: view.getFloat64(1, true) };
}
