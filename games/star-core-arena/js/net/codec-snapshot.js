import { FIELD_ARTS } from '../core/beast-arts.js';
import { lerp } from '../../../../shared/app-kit.js';
import { MAX_MINIONS, minionHealth } from '../engine/minions.js';
import {
  ARENA_BASES,
  ARENA_NEUTRAL_CAMPS,
  ARENA_TURRETS,
  HERO_ROSTER,
  MAX_ARENA_MECHS,
  MAX_MECH_LENGTH,
  SKILL_TIMER_KEYS,
  FANG_DROP_SECONDS,
  WORLD_W,
  WORLD_H,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import {
  MSG_BIN_STATE,
  clampI16,
  num,
  r2,
  rnd,
  toDataView,
  txEnsure,
  txSlice,
  txView,
} from './codec-input.js';

export const PHASE_CODE = Object.freeze({ countdown: 0, playing: 1, over: 2 });
export const PHASE_NAME = Object.freeze(['countdown', 'playing', 'over']);
export const OWNER_CODE = Object.freeze({ h: 0, r: 1, a: 2 });
export const OWNER_NAME = Object.freeze(['h', 'r', 'a']);
export const ARROW_STYLES = Object.freeze(['arrow', 'scute', 'claw', 'fireball', 'javelin', 'aa_bolt', 'aa_heavy', 'aa_orb']);

const EXT_MAGIC = 0xa5;
// The lower four bits track heat. Actual tanking and a wave inside
// the rim are independent of each other and of the current lock.
export const TOWER_TANKING = 1 << 4;
export const TOWER_WAVE = 1 << 5;
export const TOWER_SHOT_DUE = 1 << 6;
const BUILDINGS = ARENA_BASES.length + ARENA_TURRETS.length;

export function styleToCode(style) {
  const idx = ARROW_STYLES.indexOf(style);
  return idx >= 0 ? idx : 0;
}

// Seat 15 also covers every bot. Keep the attack identity separate so
// a bot's pebble and a human's feather keep the same shape at both ends.
export function arrowMeta(a) {
  const seat = (a.ownerIdx ?? 2) & 15;
  const team = (a.ownerTeam ?? 1) & 1;
  const beast = a.isBasicAttack && HERO_ROSTER[a.aaHeroIdx] ? a.aaHeroIdx + 1 : 0;
  return seat | (team << 4) | (styleToCode(a.style) << 5) | (beast << 8) |
    (a.empowered ? 8192 : 0) | (a.spellblade ? 16384 : 0);
}

export function codeToStyle(code) {
  return ARROW_STYLES[code] || 'arrow';
}

export function flatPoints(pts) {
  const out = [];
  for (const p of pts || []) out.push(rnd(p.x), rnd(p.y));
  return out;
}

export function unflatPoints(arr) {
  const out = [];
  for (let i = 0; i + 1 < (arr?.length || 0); i += 2) {
    out.push({ x: arr[i], y: arr[i + 1] });
  }
  return out;
}

export function sampleBodyFlat(pts, stride = 1) {
  const list = pts || [];
  const origLen = list.length;
  if (origLen === 0) return [[], 0, 1];
  const effStride = Math.max(stride || 1, origLen > 240 ? Math.ceil(origLen / 240) : 1);
  if (effStride <= 1 || origLen <= 12) return [flatPoints(list), origLen, 1];
  const out = [];
  for (let i = 0; i < origLen; i += effStride) {
    out.push(rnd(list[i].x), rnd(list[i].y));
  }
  if ((origLen - 1) % effStride !== 0) {
    const last = list[origLen - 1];
    out.push(rnd(last.x), rnd(last.y));
  }
  return [out, origLen, effStride];
}

export function expandBodyFlat(sampledFlat, origLen, stride = 1, outArr = null) {
  const out = outArr || [];
  if (!sampledFlat || sampledFlat.length < 2 || origLen <= 0) {
    out.length = 0;
    return out;
  }
  const sentCount = Math.floor(sampledFlat.length / 2);
  if (stride <= 1 || sentCount >= origLen || sentCount === 1) {
    const total = origLen * 2;
    out.length = total;
    for (let i = 0; i < total; i++) {
      out[i] = sampledFlat[i] ?? sampledFlat[sampledFlat.length - 2 + (i & 1)] ?? 0;
    }
    return out;
  }
  out.length = origLen * 2;
  for (let m = 0; m < sentCount - 1; m++) {
    const aIdx = Math.min(origLen - 1, m * stride);
    const bIdx = Math.min(origLen - 1, (m + 1) * stride);
    const span = Math.max(1, bIdx - aIdx);
    const ax = sampledFlat[m * 2];
    const ay = sampledFlat[m * 2 + 1];
    const bx = sampledFlat[(m + 1) * 2];
    const by = sampledFlat[(m + 1) * 2 + 1];
    for (let pos = aIdx; pos < bIdx; pos++) {
      const t = (pos - aIdx) / span;
      out[pos * 2] = Math.round(ax + (bx - ax) * t);
      out[pos * 2 + 1] = Math.round(ay + (by - ay) * t);
    }
  }
  out[(origLen - 1) * 2] = sampledFlat[(sentCount - 1) * 2];
  out[(origLen - 1) * 2 + 1] = sampledFlat[(sentCount - 1) * 2 + 1];
  return out;
}

export function syncPointArray(target, flatArr) {
  const arr = flatArr || [];
  const count = Math.floor(arr.length / 2);
  for (let i = 0; i < count; i++) {
    const x = arr[i * 2];
    const y = arr[i * 2 + 1];
    let pt = target[i];
    if (!pt) {
      pt = { x, y };
      target[i] = pt;
    } else {
      pt.x = x;
      pt.y = y;
    }
  }
  target.length = count;
  return target;
}

// Use the sparse status mask for all teams and kinds. Remaining blocks
// are discrete charges, so keep them out of the simulation timer loop.
const AREA_TYPES = Object.keys(FIELD_ARTS);
// Nine jaws plus one poison pool is the largest possible simultaneous kit.
const MAX_AREAS = MAX_ARENA_MECHS * 10;
const STATUS_FIELDS = [...SKILL_TIMER_KEYS, 'shieldCharges', 'pulseCd'];

export function timersOf(mech) {
  const arr = STATUS_FIELDS.map((k) => r2(mech?.[k]));
  return arr.every((v) => v === 0) ? 0 : arr;
}

export function applyTimers(mech, arr) {
  const hasArr = Array.isArray(arr);
  for (let i = 0; i < STATUS_FIELDS.length; i++) {
    const k = STATUS_FIELDS[i];
    mech[k] = hasArr && num(arr[i]) ? arr[i] : 0;
  }
}

export { lerp };
export const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export function lerpFlat(a, b, t, out = null) {
  if (!a || !b) return b;
  const len = b.length;
  if (!out) {
    if (a.length === len) return b.map((v, i) => lerp(a[i], v, t));
    const shared = Math.min(a.length, len);
    return b.map((v, i) => (i < shared ? lerp(a[i], v, t) : v));
  }
  out.length = len;
  const shared = Math.min(a.length, len);
  for (let i = 0; i < shared; i++) out[i] = lerp(a[i], b[i], t);
  for (let i = shared; i < len; i++) out[i] = b[i];
  return out;
}

function canDeltaI8(flatArr) {
  if (!flatArr || flatArr.length < 4) return false;
  for (let i = 2; i + 1 < flatArr.length; i += 2) {
    const dx = Math.round(flatArr[i]) - Math.round(flatArr[i - 2]);
    const dy = Math.round(flatArr[i + 1]) - Math.round(flatArr[i - 1]);
    if (dx < -127 || dx > 127 || dy < -127 || dy > 127) return false;
  }
  return true;
}

function timerMaskAndVals(tArr) {
  if (!Array.isArray(tArr)) return [0, []];
  let mask = 0;
  const vals = [];
  for (let i = 0; i < STATUS_FIELDS.length; i++) {
    const v = tArr[i] || 0;
    if (v > 0.01) {
      mask = (mask | (1 << i)) >>> 0;
      const code = v <= 20
        ? Math.max(1, Math.min(200, Math.round(v * 10)))
        : Math.min(255, 200 + Math.max(1, Math.round(v - 20)));
      vals.push(code);
    }
  }
  return [mask >>> 0, vals];
}

export function encodeStateBin(m, opts = {}) {
  const meta = m.meta || {};
  const w = m.world || {};
  const wins = Array.isArray(m.wins) ? m.wins : [0, 0];
  const hasSlow = opts.includeSlow !== undefined ? Boolean(opts.includeSlow) : true;
  const slowSeq = Number.isSafeInteger(opts.slowSeq) ? (opts.slowSeq & 0xffff) : (w._slowSeq || 0);
  const hasPortals = hasSlow && Array.isArray(w.po) && w.po.length >= 5;
  let off = 0;

  const u8 = (val) => { txEnsure(off + 1); txView().setUint8(off++, val & 0xff); };
  const i8 = (val) => { txEnsure(off + 1); txView().setInt8(off++, clamp(Math.round(val), -128, 127)); };
  const u16 = (val) => { txEnsure(off + 2); txView().setUint16(off, val & 0xffff, true); off += 2; };
  const i16 = (val) => { txEnsure(off + 2); txView().setInt16(off, clampI16(val), true); off += 2; };
  const u32 = (val) => { txEnsure(off + 4); txView().setUint32(off, val >>> 0, true); off += 4; };

  const writeBodyPts = (flatPts, deltaI8) => {
    const pts = flatPts || [];
    const count = Math.min(255, Math.floor(pts.length / 2));
    u8(count);
    if (count === 0) return;
    let px = Math.round(pts[0]);
    let py = Math.round(pts[1]);
    i16(px);
    i16(py);
    for (let i = 1; i < count; i++) {
      const nx = Math.round(pts[i * 2]);
      const ny = Math.round(pts[i * 2 + 1]);
      if (deltaI8) {
        i8(nx - px);
        i8(ny - py);
      } else {
        i16(nx);
        i16(ny);
      }
      px = nx;
      py = ny;
    }
  };

  const writeHuman = (snk) => {
    const b = snk?.b || [];
    const origLen = snk?._origLen ?? Math.floor(b.length / 2);
    const stride = clamp(snk?._stride || 1, 1, 4);
    const deltaI8 = canDeltaI8(b);
    const isDead = Boolean(snk?.dead);
    const sFlags = (snk?.ex ? 1 : 0) | (snk?.bo ? 2 : 0) | (deltaI8 ? 4 : 0) | (((stride - 1) & 3) << 3) | ((snk?.tm ? 1 : 0) << 5) | ((snk?.ai ? 1 : 0) << 6) | (isDead ? 128 : 0);
    i16(snk?.x);
    i16(snk?.y);
    i16(normalizeAngle(snk?.a || 0) * 10000);
    u8(clamp(Math.round(snk?.en ?? 100), 0, 255));
    u8(sFlags);
    u8(clamp(snk?.d || 0, 0, 255));
    u8(clamp(Math.round((snk?.cd || 0) * 10), 0, 255));
    u8(clamp(Math.round((snk?.cd1 || 0) * 10), 0, 255));
    u8(clamp(Math.round((snk?.cd2 || 0) * 10), 0, 255));
    u8(clamp(Math.round((snk?.rc || 0) * 10), 0, 255));
    u16(clamp(snk?.k || 0, 0, 65535));
    u8(clamp(Math.round((snk?.st || 0) * 10), 0, 255));
    u8(clamp(snk?.cb || 0, 0, 255));
    if (isDead) u8(clamp(Math.round((snk?.rt || 0) * 10), 0, 255));
    const [mask, vals] = timerMaskAndVals(snk?.t);
    u32(mask);
    for (const v of vals) u8(v);
    u16(origLen);
    writeBodyPts(b, deltaI8);
  };

  const hasMoba = (Array.isArray(w.stH) && w.stH.length > 0) || (Array.isArray(w.nu) && w.nu.length > 0);
  const areas = w.areas || [];
  const flags = (areas.length ? 64 : 0) | (hasSlow ? 1 : 0) | (meta.paused ? 2 : 0) | (hasPortals ? 8 : 0) | (hasMoba ? 16 : 0) | (meta.waitingForScreen ? 32 : 0);
  u8(MSG_BIN_STATE);
  u8(flags);
  u16(meta.round || 0);
  u32(meta.tick || 0);
  u32(meta.simTime || 0);
  u16(meta.inputEpoch || 0);
  u8(PHASE_CODE[meta.phase] ?? 1);
  u8(clamp(Math.round((meta.countdown || 0) * 10), 0, 255));
  u16(wins[0] || 0);
  u16(wins[1] || 0);
  u16(slowSeq);

  writeHuman(w.h);
  writeHuman(w.r);
  // The hero catalog is larger than the ten player seats.
  u8(w.h?.rm || 0);
  u8(w.r?.rm || 0);
  u16(w.tk0 || 0);
  u16(w.tk1 || 0);

  const ens = (w.en || []).slice(0, 16);
  u8(ens.length);
  for (const e of ens) {
    const b = e.b || [];
    const origLen = e._origLen ?? Math.floor(b.length / 2);
    const stride = clamp(e._stride || 1, 1, 4);
    const isDead = Boolean(e.dead);
    const deltaI8 = canDeltaI8(b);
    const hasW = (e.w || 0) > 0;
    const hasAc = (e.ac || 0) > 0;
    const hasSt = (e.st || 0) > 0;
    const eFlags =
      (e.bo ? 1 : 0) |
      (hasW ? 4 : 0) |
      (hasAc ? 8 : 0) |
      (hasSt ? 32 : 0) |
      (deltaI8 ? 64 : 0) |
      ((e.tm ? 1 : 0) << 7);
    u16(e.i || 0);
    u8(((e.s || 0) & 0x7f) | (e.ai ? 0x80 : 0));
    u8(e.p || 0);
    i16(e.x);
    i16(e.y);
    i16(normalizeAngle(e.a || 0) * 10000);
    u8(eFlags);
    u8((stride & 0x7f) | (isDead ? 0x80 : 0));
    const [mask, vals] = timerMaskAndVals(e.t);
    u32(mask);
    for (const v of vals) u8(v);
    if (hasW) u8(Math.min(255, Math.round(e.w * 10)));
    if (hasAc) u8(Math.min(255, Math.round(e.ac * 10)));
    if (hasSt) u8(Math.min(255, Math.round(e.st * 10)));
    u16(origLen);
    u8(Math.min(255, e.k || 0));
    u8(Math.min(255, e.d || 0));
    u16(Math.min(MAX_MECH_LENGTH, e.len ?? origLen));
    u8(clamp(Math.round(e.hp ?? 100), 0, 100));
    if (isDead) u8(clamp(Math.round((e.rt || 0) * 10), 0, 255));
    writeBodyPts(b, deltaI8);
  }

  const decoys = (w.d || []).slice(0, 20);
  u8(decoys.length);
  for (const d of decoys) {
    const b = d.b || [];
    const origLen = d._origLen ?? Math.floor(b.length / 2);
    const deltaI8 = canDeltaI8(b);
    u8(OWNER_CODE[d.o] ?? 2);
    i16(d.x);
    i16(d.y);
    i16(normalizeAngle(d.a || 0) * 10000);
    u8(Math.min(255, Math.round((d.l || 0) * 10)));
    u8(Math.min(255, Math.round((d.ml || 5) * 10)));
    u8((deltaI8 ? 1 : 0) | ((d.tm ? 1 : 0) << 1));
    u16(origLen);
    writeBodyPts(b, deltaI8);
  }

  const ars = w.ar || [];
  const arCount = Math.min(64, Math.floor(ars.length / 4));
  u8(arCount);
  for (let i = 0; i < arCount; i++) {
    const k = i * 4;
    i16(ars[k]);
    i16(ars[k + 1]);
    i16(normalizeAngle(ars[k + 2] || 0) * 10000);
    u16(ars[k + 3] ?? 2);
  }

  const sns = w.sn || [];
  const snCount = Math.min(6, Math.floor(sns.length / 8));
  u8(snCount);
  for (let i = 0; i < snCount; i++) {
    const k = i * 8;
    i16(sns[k]);
    i16(sns[k + 1]);
    i16(sns[k + 2]);
    i16(sns[k + 3]);
    u8(sns[k + 4] ?? 2);
    u8(clamp(Math.round((sns[k + 5] || 0) * 100), 0, 255));
    u8(clamp(Math.round((sns[k + 6] || 0) * 100), 0, 255));
    u8(sns[k + 7] || 0);
  }

  const zones = (w.z || []).slice(0, 30);
  u8(zones.length);
  for (const z of zones) {
    i16(z.x);
    i16(z.y);
    u8(Math.min(255, Math.round(z.r || 100)));
    u8((OWNER_CODE[z.o] ?? 2) | ((z.tm ? 1 : 0) << 4));
    u8(clamp(Math.round((z.f || 0) * 100), 0, 255));
    u8(clamp(Math.round((z.m || 1.1) * 100), 0, 255));
  }

  if (hasSlow) {
    const pending = w.pe || [];
    const peCount = Math.min(20, Math.floor(pending.length / 3));
    u8(peCount);
    for (let i = 0; i < peCount; i++) {
      const k = i * 3;
      i16(pending[k]);
      i16(pending[k + 1]);
      u8(pending[k + 2]);
    }

    if (hasPortals) {
      i16(w.po[0]);
      i16(w.po[1]);
      i16(w.po[2]);
      i16(w.po[3]);
      u8(Math.min(255, Math.round((w.po[4] || 0) * 10)));
    }

    const stArr = Array.isArray(w.st) ? w.st : [];
    const stCount = Math.min(20, Math.floor(stArr.length / 4));
    u8(stCount);
    for (let i = 0; i < stCount; i++) {
      const k = i * 4;
      u16(clamp(stArr[k] || 0, 0, 65535));
      u8(clamp(stArr[k + 1] || 0, 0, 255));
      u16(clamp(stArr[k + 2] || 0, 0, 65535));
      u16(clamp(stArr[k + 3] || 0, 0, 65535));
    }
  }

  if (hasMoba) {
    const stH = Array.isArray(w.stH) ? w.stH.slice(0, BUILDINGS) : [];
    u8(stH.length);
    for (let i = 0; i < stH.length; i++) u16(clamp(stH[i] || 0, 0, 65535));
    const nu = Array.isArray(w.nu) ? w.nu : [];
    const nuCount = Math.min(ARENA_NEUTRAL_CAMPS.length, Math.floor(nu.length / 4));
    u8(nuCount);
    for (let i = 0; i < nuCount; i++) {
      const k = i * 4;
      u16(clamp(nu[k] || 0, 0, 65535));
      u8(clamp(nu[k + 1] || 0, 0, 255));
      u8(clamp(Math.round((nu[k + 2] || 0) * 10), 0, 255));
      u8(nu[k + 3] || 0);
    }
  }

  const hasOverdrive = Boolean(w.od);
  const enHasMod = ens.some((e) => (e.cm || 0) > 0);
  const hasCoreMods = (w.h?.cm || 0) > 0 || (w.r?.cm || 0) > 0 || enHasMod;
  const stM = Array.isArray(w.stM) ? w.stM : [];
  const stMCount = Math.min(BUILDINGS, Math.floor(stM.length / 5));
  const units = w.minions || [];
  const { streams = [], dives = [], heights = [] } = w;
  const actors = [w.h, w.r, ...ens];
  const moving = actors.reduce((count, m) => count + Number(!!m.motion), 0);
  const extFlags = (hasOverdrive ? 1 : 0) | (hasCoreMods ? 2 : 0) | (stMCount ? 4 : 0) |
    (units.length ? 8 : 0) | (streams.length ? 16 : 0) | (dives.length ? 32 : 0) | (heights.length ? 64 : 0) | (moving ? 128 : 0);
  if (extFlags) {
    u8(EXT_MAGIC);
    u8(extFlags);
    if (hasCoreMods) {
      u8(((w.h?.cm || 0) & 0x0f) | (((w.r?.cm || 0) & 0x0f) << 4));
      u8(enHasMod ? ens.length : 0);
      if (enHasMod) {
        for (let i = 0; i < ens.length; i++) u8((ens[i].cm || 0) & 0x0f);
      }
    }
    if (stMCount > 0) {
      u8(stMCount);
      for (let i = 0; i < stMCount; i++) {
        const k = i * 5;
        const lockTag = stM[k + 2] ?? 255;
        u8(stM[k] || 0);
        u8(clamp(stM[k + 1] || 0, 0, TOWER_TANKING | TOWER_WAVE | TOWER_SHOT_DUE | 15));
        u8(clamp(lockTag, 0, 255));
        if (lockTag < 255) {
          i16(stM[k + 3] || 0);
          i16(stM[k + 4] || 0);
        }
      }
    }
    // Append-only extension. Older clients can still read the preceding fields.
    if (units.length) {
      const count = Math.min(MAX_MINIONS, units.length);
      u8(count);
      for (let i = 0; i < count; i++) {
        const unit = units[i];
        const firing = unit.hitX !== undefined;
        // The pose and remaining flight time share the existing flag byte.
        u8(unit.team | (unit.ranged ? 2 : 0) | (firing ? 4 : 0) | (unit.moving ? 8 : 0) |
          ((unit.strike || 0) << 4));
        u16(unit.serial);
        u16(unit.x);
        u16(unit.y);
        u8(unit.hp);
        if (firing) { u16(unit.hitX); u16(unit.hitY); }
      }
    }
    if (streams.length) {
      u8(streams.length);
      for (const stream of streams) {
        u8(stream.team | (stream.moving ? 2 : 0));
        u16(stream.x1); u16(stream.y1); u16(stream.x2); u16(stream.y2);
        u8(stream.radius);
        u16(Math.round(stream.life * 100));
      }
    }
    if (dives.length) {
      u8(dives.length);
      for (const dive of dives) {
        u8(dive.team);
        u16(dive.x); u16(dive.y);
        u8(dive.radius);
        u8(Math.round(dive.life * 100));
      }
    }
    if (heights.length) for (let i = 0; i < arCount; i++) u8(heights[i]);
    if (moving) {
      u8(moving);
      actors.forEach((actor, index) => {
        const m = actor.motion;
        if (!m) return;
        // Save the fourth action code for a cast with its own bearing.
        // Neutral auras still need only the timer.
        const action = m.action === 'attack' ? 1 : m.action === 'dash' ? 2 : m.aim != null ? 3 : 0;
        u8((index << 4) | action | (m.landing ? 4 : 0) | (m.short ? 8 : 0));
        u8(Math.round(m.time * 100));
        if (action & 1) i16(normalizeAngle(m.aim) * 10000);
        if (m.landing) {
          u16(m.landing.x); u16(m.landing.y);
          const slot = (m.landing.slot ?? -1) + 1;
          u16(m.landing.radius | (slot << 12) | (m.landing.charged ? 0x8000 : 0));
        }
      });
    }
  }

  if (areas.length) {
    u8(areas.length);
    for (const z of areas) {
      u8(AREA_TYPES.indexOf(z.artId) | (z.team << 4));
      u16(z.x); u16(z.y); u16(z.radius);
      u8(Math.round(z.delay * 100));
      u16(Math.round(z.life * 100)); u16(Math.round(z.maxLife * 100));
    }
  }
  return txSlice(off);
}

export function decodeStateBin(buf, prevSlowWorld = null) {
  try {
    const view = toDataView(buf);
    const len = view.byteLength;
    if (len < 22 || view.getUint8(0) !== MSG_BIN_STATE) return null;
    let off = 1;
    const need = (n) => { if (off + n > len) throw new Error('eof'); };
    const u8 = () => { need(1); return view.getUint8(off++); };
    const u16 = () => { need(2); const v = view.getUint16(off, true); off += 2; return v; };
    const i16 = () => { need(2); const v = view.getInt16(off, true); off += 2; return v; };
    const i8 = () => { need(1); return view.getInt8(off++); };
    const u32 = () => { need(4); const v = view.getUint32(off, true); off += 4; return v; };

    const readBodyPts = (origLen, stride, deltaI8) => {
      if (origLen > MAX_MECH_LENGTH) throw new Error('origLen_oom');
      const sentCount = u8();
      if (sentCount === 0 || origLen === 0) return [];
      const sampled = new Array(sentCount * 2);
      let px = i16();
      let py = i16();
      sampled[0] = px;
      sampled[1] = py;
      for (let i = 1; i < sentCount; i++) {
        if (deltaI8) {
          px += i8();
          py += i8();
        } else {
          px = i16();
          py = i16();
        }
        sampled[i * 2] = px;
        sampled[i * 2 + 1] = py;
      }
      return expandBodyFlat(sampled, origLen, stride);
    };

    const readTimers = (mask) => {
      if (mask === 0) return 0;
      const arr = new Array(STATUS_FIELDS.length).fill(0);
      for (let i = 0; i < STATUS_FIELDS.length; i++) {
        if (((mask >>> i) & 1) !== 0) {
          const raw = u8();
          arr[i] = raw <= 200 ? raw / 10 : 20 + (raw - 200);
        }
      }
      return arr;
    };

    const readHuman = () => {
      const x = i16();
      const y = i16();
      const a = i16() / 10000;
      const en = u8();
      const sFlags = u8();
      const d = u8();
      const cd = u8() / 10;
      const cd1 = u8() / 10;
      const cd2 = u8() / 10;
      const rc = u8() / 10;
      const k = u16();
      const st = u8() / 10;
      const cb = u8();
      const dead = (sFlags & 128) !== 0;
      const rt = dead ? u8() / 10 : 0;
      const mask = u32();
      const t = readTimers(mask);
      const origLen = u16();
      const stride = ((sFlags >> 3) & 3) + 1;
      const tm = (sFlags >> 5) & 1;
      const ai = (sFlags & 64) !== 0;
      const b = readBodyPts(origLen, stride, (sFlags & 4) !== 0);
      return {
        x,
        y,
        a,
        b,
        t,
        en,
        ex: (sFlags & 1) !== 0,
        bo: (sFlags & 2) !== 0,
        tm,
        ai,
        dead,
        rt,
        d,
        len: origLen,
        cd,
        cd1,
        cd2,
        rc,
        k,
        st,
        cb,
        cm: 0,
      };
    };

    const flags = u8();
    const hasSlow = (flags & 1) !== 0;
    const paused = (flags & 2) !== 0;
    const hasPortals = (flags & 8) !== 0;
    const hasMoba = (flags & 16) !== 0;
    const round = u16();
    const tick = u32();
    const simTime = u32();
    const inputEpoch = u16();
    const phase = PHASE_NAME[u8()] || 'playing';
    const countdown = u8() / 10;
    const win0 = u16();
    const win1 = u16();
    const slowSeq = u16();

    const h = readHuman();
    const r = readHuman();
    h.rm = u8();
    r.rm = u8();
    if (!validHero(h.rm) || !validHero(r.rm)) return null;
    const tk0 = u16();
    const tk1 = u16();

    const enCount = u8();
    if (enCount > MAX_ARENA_MECHS - 2) return null;
    const en = new Array(enCount);
    for (let i = 0; i < enCount; i++) {
      const id = u16();
      const sRaw = u8();
      const s = sRaw & 0x7f;
      if (!validHero(s)) return null;
      const ai = (sRaw & 0x80) !== 0;
      const p = u8();
      const x = i16();
      const y = i16();
      const a = i16() / 10000;
      const eFlags = u8();
      const strideRaw = u8();
      const isDead = (strideRaw & 0x80) !== 0;
      const stride = Math.max(1, strideRaw & 0x7f);
      const mask = u32();
      const t = readTimers(mask);
      const w = (eFlags & 4) ? u8() / 10 : 0;
      const ac = (eFlags & 8) ? u8() / 10 : 0;
      const st = (eFlags & 32) ? u8() / 10 : 0;
      const origLen = u16();
      const k = u8();
      const d = u8();
      const lenVal = u16();
      const hp = u8();
      const rt = isDead ? u8() / 10 : 0;
      const b = readBodyPts(origLen, stride, (eFlags & 64) !== 0);
      const obj = { i: id, s, p, x, y, a, b, t, tm: (eFlags & 128) ? 1 : 0, k, d, len: lenVal, hp, cm: 0 };
      if (ai) obj.ai = 1;
      if (isDead) {
        obj.dead = true;
        obj.rt = rt;
      }
      if (eFlags & 1) obj.bo = 1;
      if (w > 0) obj.w = w;
      if (ac > 0) obj.ac = ac;
      if (st > 0) obj.st = st;
      en[i] = obj;
    }

    const dCount = u8();
    if (dCount > 24) return null;
    const d = new Array(dCount);
    for (let i = 0; i < dCount; i++) {
      const o = OWNER_NAME[u8()] || 'a';
      const x = i16();
      const y = i16();
      const a = i16() / 10000;
      const l = u8() / 10;
      const ml = u8() / 10;
      const dMeta = u8();
      const deltaI8 = (dMeta & 1) !== 0;
      const tm = (dMeta >> 1) & 1;
      const origLen = u16();
      const b = readBodyPts(origLen, 1, deltaI8);
      d[i] = { o, tm, x, y, a, b, l, ml };
    }

    const arCount = u8();
    if (arCount > 64) return null;
    const ar = new Array(arCount * 4);
    for (let i = 0; i < arCount; i++) {
      const k = i * 4;
      ar[k] = i16();
      ar[k + 1] = i16();
      ar[k + 2] = i16() / 10000;
      ar[k + 3] = u16();
      if (!validArrowMeta(ar[k + 3])) return null;
    }

    const snCount = u8();
    if (snCount > 8) return null;
    const sn = new Array(snCount * 8);
    for (let i = 0; i < snCount; i++) {
      const k = i * 8;
      sn[k] = i16();
      sn[k + 1] = i16();
      sn[k + 2] = i16();
      sn[k + 3] = i16();
      sn[k + 4] = u8();
      sn[k + 5] = u8() / 100;
      sn[k + 6] = u8() / 100;
      sn[k + 7] = u8();
    }

    const zCount = u8();
    if (zCount > 80) return null;
    const z = new Array(zCount);
    for (let i = 0; i < zCount; i++) {
      const x = i16();
      const y = i16();
      const rVal = u8();
      const oMeta = u8();
      const f = u8() / 100;
      const m = u8() / 100;
      z[i] = { x, y, r: rVal, o: OWNER_NAME[oMeta & 0x0f] || 'a', tm: (oMeta >> 4) & 1, f, m };
    }


    let pe;
    let po;
    let st;
    if (hasSlow) {
      const peCount = u8();
      if (peCount > 24) return null;
      pe = new Array(peCount * 3);
      for (let i = 0; i < peCount; i++) {
        const k = i * 3;
        pe[k] = i16();
        pe[k + 1] = i16();
        pe[k + 2] = u8();
      }
      po = hasPortals ? [i16(), i16(), i16(), i16(), u8() / 10] : [];
      if (off < len) {
        const stCount = u8();
        if (stCount > 20) return null;
        st = new Array(stCount * 4);
        for (let i = 0; i < stCount; i++) {
          const k = i * 4;
          st[k] = u16();
          st[k + 1] = u8();
          st[k + 2] = u16();
          st[k + 3] = u16();
        }
      } else {
        st = [];
      }
    } else {
      const prev = prevSlowWorld || {};
      pe = prev.pe || [];
      po = prev.po || [];
      st = prev.st || [];
    }

    let stH = [];
    let nu = [];
    if (hasMoba && off < len) {
      const stHCount = u8();
      if (stHCount > BUILDINGS) return null;
      stH = new Array(stHCount);
      for (let i = 0; i < stHCount; i++) stH[i] = u16();
      if (off < len) {
        const nuCount = u8();
        if (nuCount > ARENA_NEUTRAL_CAMPS.length) return null;
        nu = new Array(nuCount * 4);
        for (let i = 0; i < nuCount; i++) {
          const k = i * 4;
          nu[k] = u16();
          nu[k + 1] = u8();
          nu[k + 2] = u8() / 10;
          nu[k + 3] = u8();
          if (!validCampStatus(nu[k + 3], i)) return null;
        }
      }
    }

    let od = 0;
    let stM = [];
    const minions = [], streams = [], dives = [], heights = [];
    if (off < len && view.getUint8(off) === EXT_MAGIC) {
      off++;
      const extFlags = u8();
      od = (extFlags & 1) ? 1 : 0;
      if (extFlags & 2) {
        const hm = u8();
        h.cm = hm & 0x0f;
        r.cm = (hm >> 4) & 0x0f;
        const enCmCount = u8();
        if (enCmCount > 16) return null;
        for (let i = 0; i < enCmCount; i++) {
          const cm = u8() & 0x0f;
          if (en[i]) en[i].cm = cm;
        }
      }
      if (extFlags & 4) {
        const stMCount = u8();
        if (stMCount > BUILDINGS) return null;
        stM = new Array(stMCount * 5);
        for (let i = 0; i < stMCount; i++) {
          const k = i * 5;
          const idx = u8();
          if (idx >= BUILDINGS) return null;
          const heat = u8();
          const lockTag = u8();
          stM[k] = idx;
          stM[k + 1] = heat;
          stM[k + 2] = lockTag;
          if (lockTag < 255) {
            stM[k + 3] = i16();
            stM[k + 4] = i16();
          } else {
            stM[k + 3] = 0;
            stM[k + 4] = 0;
          }
        }
      }
      if (extFlags & 8) {
        const count = u8();
        if (count > MAX_MINIONS) return null;
        for (let i = 0; i < count; i++) {
          const flags = u8();
          const unit = { team: flags & 1, ranged: !!(flags & 2), moving: !!(flags & 8),
            serial: u16(), x: u16(), y: u16(), hp: u8() };
          if (flags & 4) { unit.hitX = u16(); unit.hitY = u16(); unit.strike = flags >> 4; }
          if (!validMinion(unit)) return null;
          minions.push(unit);
        }
      }
      if (extFlags & 16) {
        const count = u8();
        if (count > MAX_ARENA_MECHS) return null;
        for (let i = 0; i < count; i++) {
          const flags = u8();
          const stream = { team: flags & 1, moving: !!(flags & 2), x1: u16(), y1: u16(), x2: u16(), y2: u16(),
            radius: u8(), life: u16() / 100 };
          if (flags > 3 || !validStream(stream)) return null;
          streams.push(stream);
        }
      }
      if (extFlags & 32) {
        const count = u8();
        if (count > MAX_ARENA_MECHS) return null;
        for (let i = 0; i < count; i++) {
          const dive = { team: u8(), x: u16(), y: u16(), radius: u8(), life: u8() / 100 };
          if (!validDive(dive)) return null;
          dives.push(dive);
        }
      }
      if (extFlags & 64) for (let i = 0; i < arCount; i++) heights.push(u8());
      if (extFlags & 128) {
        const actors = [h, r, ...en], count = u8();
        if (count > MAX_ARENA_MECHS || count > actors.length) return null;
        for (let i = 0; i < count; i++) {
          const flags = u8(), actor = actors[flags >> 4];
          if (!actor || actor.motion) return null;
          const motion = { action: ['cast', 'attack', 'dash', 'cast'][flags & 3], time: u8() / 100 };
          if (flags & 1) motion.aim = i16() / 10000;
          if (flags & 4) {
            const x = u16(), y = u16(), bits = u16();
            motion.landing = { x, y, radius: bits & 0xfff, charged: !!(bits & 0x8000) };
            const slot = ((bits >> 12) & 7) - 1;
            if (slot >= 0) motion.landing.slot = slot;
          }
          if (flags & 8) motion.short = true;
          if (!validMotion(motion)) return null;
          actor.motion = motion;
        }
      }
    }

    const areas = [];
    if (flags & 64) {
      const count = u8();
      if (!count || count > MAX_AREAS) return null;
      for (let i = 0; i < count; i++) {
        const tag = u8();
        const artId = AREA_TYPES[tag & 15];
        const area = {
          artId, kind: FIELD_ARTS[artId]?.field, team: tag >> 4, x: u16(), y: u16(), radius: u16(),
          delay: u8() / 100, life: u16() / 100, maxLife: u16() / 100,
        };
        if (!validArea(area)) return null;
        areas.push(area);
      }
    }

    return {
      type: 'state',
      wins: [win0, win1],
      meta: {
        round,
        tick,
        simTime,
        inputEpoch,
        phase,
        countdown,
        paused,
        waitingForScreen: Boolean(flags & 32),
        winner: null,
        reason: '',
        events: [],
        summary: null,
      },
      world: {
        _slowSeq: hasSlow
          ? slowSeq
          : (prevSlowWorld && prevSlowWorld._slowSeq !== undefined ? prevSlowWorld._slowSeq : slowSeq),
        _hasSlow: hasSlow,
        h,
        r,
        tk0,
        tk1,
        en,
        pe,
        z,
        d,
        po,
        ar,
        sn,
        st,
        stH,
        nu,
        od,
        stM,
        minions, streams, dives, heights, areas,
      },
    };
  } catch {
    return null;
  }
}

const validHero = id => Number.isInteger(id) && id >= 0 && id < HERO_ROSTER.length;

export function validSummary(s) {
  if (s === null) return true;
  return (
    s &&
    num(s.duration) &&
    (s.teamKills === undefined || (Array.isArray(s.teamKills) && s.teamKills.length === 2 &&
      s.teamKills.every(n => Number.isSafeInteger(n) && n >= 0))) &&
    Array.isArray(s.players) &&
    s.players.length >= 2 &&
    s.players.length <= MAX_ARENA_MECHS &&
    (s.bots === undefined || (Array.isArray(s.bots) && s.bots.length + s.players.length <= MAX_ARENA_MECHS &&
      s.bots.every(p => p && validHero(p.color) && (p.team === 0 || p.team === 1) &&
        [p.kills, p.deaths, p.assists, p.damageDealt, p.healingDone, p.length].every(n => Number.isSafeInteger(n) && n >= 0)))) &&
    s.players.every(
      (p) =>
        p &&
        Number.isSafeInteger(p.kills) &&
        Number.isSafeInteger(p.pvpKills) &&
        Number.isSafeInteger(p.botKills) &&
        Number.isSafeInteger(p.deaths) &&
        Number.isSafeInteger(p.maxLen) &&
        Number.isSafeInteger(p.maxCombo)
    )
  );
}

export function validOver(m) {
  return (
    m &&
    Number.isSafeInteger(m.round) &&
    m.round > 0 &&
    Number.isSafeInteger(m.winner) &&
    m.winner >= -1 &&
    m.winner < MAX_ARENA_MECHS &&
    typeof m.reason === 'string' &&
    m.reason.length < 80 &&
    validSummary(m.summary ?? null) &&
    Array.isArray(m.wins) &&
    m.wins.length === 2 &&
    m.wins.every((n) => Number.isSafeInteger(n) && n >= 0)
  );
}

export function validHistory(h) {
  return (
    Array.isArray(h) &&
    h.length <= 12 &&
    h.every(
      (item) =>
        item &&
        Number.isSafeInteger(item.round) &&
        Number.isSafeInteger(item.winner) &&
        item.winner >= -1 &&
        item.winner < MAX_ARENA_MECHS &&
        Number.isSafeInteger(item.k0) &&
        Number.isSafeInteger(item.k1) &&
        typeof item.reason === 'string' &&
        item.reason.length < 80
    )
  );
}

export function validEvent(e) {
  if (!e || !Number.isSafeInteger(e.id) || !num(e.x) || !num(e.y)) return false;
  const validPid = (v) => Number.isSafeInteger(v) && v >= -1 && v < MAX_ARENA_MECHS;
  if (e.k === 'kill') {
    return (
      Number.isSafeInteger(e.killer) &&
      e.killer >= 0 &&
      e.killer < MAX_ARENA_MECHS &&
      (e.killerTeam === 0 || e.killerTeam === 1) &&
      validPid(e.victimId) &&
      Number.isInteger(e.victimHeroIdx) && e.victimHeroIdx >= 0 && e.victimHeroIdx < HERO_ROSTER.length &&
      Number.isSafeInteger(e.combo) && e.combo >= 1 &&
      Number.isSafeInteger(e.shutdown) && e.shutdown >= 0 &&
      typeof e.firstBlood === 'boolean' &&
      ['opp', 'bot'].includes(e.victim)
    );
  }
  if (e.k === 'die') {
    return (
      Number.isSafeInteger(e.who) &&
      e.who >= 0 &&
      e.who < MAX_ARENA_MECHS &&
      typeof e.reason === 'string' &&
      e.reason.length < 48
    );
  }
  if (e.k === 'fx') {
    if (typeof e.fx !== 'string' || e.fx.length >= 16 || !validPid(e.who)) return false;
    const data = e.c;
    if (e.fx === 'botKill') return validHero(data?.killerHeroIdx) && validHero(data.victimHeroIdx) &&
      (data.killerTeam === 0 || data.killerTeam === 1) && data.victimTeam === 1 - data.killerTeam;
    if (e.fx === 'towerShot' || e.fx === 'siege' || e.fx === 'breach' || e.fx === 'unseal') {
      return Number.isInteger(data) && data >= 0 && data < BUILDINGS;
    }
    if (e.fx === 'boss') {
      if (!Number.isInteger(data?.index) || !ARENA_NEUTRAL_CAMPS[data.index]?.isBoss ||
          typeof data.enraged !== 'boolean') return false;
      if (data.phase === 'fang') return ARENA_NEUTRAL_CAMPS[data.index].kind === 'overlord' &&
        (data.team === 0 || data.team === 1);
      return data.phase === 'claim' ? data.team === 0 || data.team === 1 :
        (data.phase === 'soon' || data.phase === 'spawn') && data.team === null;
    }
    // Zero is the radius-free event sent by previous versions.
    if (e.fx === 'block') return data === 0 && inArena(e.x, e.y);
    if (e.fx === 'mine' || e.fx === 'shield') return num(data) && data >= 0 && data <= 1024;
    if (e.fx === 'wake') return num(data?.angle) && Math.abs(data.angle) <= Math.PI + .001 &&
      num(data.distance) && data.distance >= 0 && data.distance <= 1024;
    if (e.fx === 'contact') return inArena(e.x, e.y) && validHero(data?.heroIdx) &&
      !HERO_ROSTER[data.heroIdx].attack.melee && (data.team === 0 || data.team === 1) &&
      num(data.angle) && Math.abs(data.angle) <= Math.PI + .001 &&
      Number.isInteger(data.distance) && data.distance >= 0 && data.distance <= 180 &&
      typeof data.empowered === 'boolean' && typeof data.spellblade === 'boolean';
    if (e.fx === 'link') return ['feather', 'song', 'blessing', 'spine', 'hook', 'clawhook', 'fork', 'pebble'].includes(data?.style) &&
      inArena(e.x, e.y) && inArena(data.x, data.y) && num(data.life) && data.life > 0 && data.life <= 1 &&
      typeof data.color === 'string' && /^#[0-9a-f]{6}$/i.test(data.color);
    if (e.fx === 'drum') return num(data?.radius) && data.radius > 0 && data.radius <= 400 &&
      (data.team === 0 || data.team === 1) && num(data.life) && data.life > 0 && data.life <= 1 && inArena(e.x, e.y);
    if (e.fx === 'wave' || e.fx === 'takeoff') {
      if (!num(data?.radius) || data.radius <= 0 || data.radius > 1024) return false;
      if (e.fx === 'takeoff') return (data.team === 0 || data.team === 1) &&
        (data.slot === undefined || [0, 1, 2].includes(data.slot)) &&
        Number.isInteger(data.heroIdx) && data.heroIdx >= 0 && data.heroIdx < HERO_ROSTER.length;
      return (data.charged === undefined || typeof data.charged === 'boolean') &&
        typeof data.style === 'string' && data.style.length < 16 &&
        typeof data.color === 'string' && /^#[0-9a-f]{6}$/i.test(data.color);
    }
    return true;
  }
  return false;
}

export function validMeta(m) {
  return (
    m &&
    Number.isSafeInteger(m.round) &&
    Number.isSafeInteger(m.tick) &&
    Number.isSafeInteger(m.simTime) &&
    m.simTime >= 0 &&
    Number.isSafeInteger(m.inputEpoch) &&
    ['countdown', 'playing', 'over'].includes(m.phase) &&
    typeof m.paused === 'boolean' &&
    (m.waitingForScreen === undefined || typeof m.waitingForScreen === 'boolean') &&
    num(m.countdown) &&
    (m.winner === null || (Number.isSafeInteger(m.winner) && m.winner >= -1 && m.winner < MAX_ARENA_MECHS)) &&
    typeof m.reason === 'string' &&
    m.reason.length < 80 &&
    Array.isArray(m.events) &&
    m.events.length <= 16 &&
    m.events.every(validEvent) &&
    validSummary(m.summary ?? null)
  );
}

function validMinion(unit) {
  return unit && (unit.team === 0 || unit.team === 1) && typeof unit.ranged === 'boolean' &&
    Number.isInteger(unit.serial) && unit.serial >= 0 && unit.serial <= 65535 &&
    num(unit.x) && num(unit.y) && unit.hp > 0 && unit.hp <= minionHealth(unit.ranged) &&
    typeof unit.moving === 'boolean' && Number.isInteger(unit.hp) &&
    ((unit.hitX === undefined && unit.hitY === undefined && unit.strike === undefined) ||
      (num(unit.hitX) && num(unit.hitY) && Number.isInteger(unit.strike) && unit.strike > 0 && unit.strike <= 15));
}

function validCampStatus(status, index) {
  if (!Number.isInteger(status) || status < 0 || status > 1 + FANG_DROP_SECONDS * 10) return false;
  return status <= 1 || ARENA_NEUTRAL_CAMPS[index]?.kind === 'overlord';
}

const inArena = (x, y) => num(x) && num(y) && x >= 0 && y >= 0 && x <= WORLD_W && y <= WORLD_H;
const validZone = z => z && (z.team === 0 || z.team === 1) && num(z.radius) && z.radius > 0 && z.radius <= 255 &&
  num(z.life) && z.life > 0;
const validArrowMeta = n => Number.isInteger(n) && n >= 0 && n < 32768 && ((n >> 8) & 31) <= HERO_ROSTER.length;
const validArea = a => a && AREA_TYPES.includes(a.artId) && FIELD_ARTS[a.artId].field === a.kind && (a.team === 0 || a.team === 1) &&
  inArena(a.x, a.y) && num(a.radius) && a.radius > 0 && a.radius <= 400 &&
  num(a.delay) && a.delay >= 0 && a.delay <= 2 && num(a.life) && a.life > 0 &&
  num(a.maxLife) && a.maxLife >= a.life && a.maxLife <= 10;
const validDive = d => validZone(d) && d.life <= 2 && inArena(d.x, d.y);
const validStream = s => validZone(s) && s.life <= 4 && typeof s.moving === 'boolean' &&
  inArena(s.x1, s.y1) && inArena(s.x2, s.y2);

function validMotion(m) {
  if (m === undefined) return true;
  if (!m || !num(m.time) || m.time <= 0 || m.time > 1) return false;
  if (m.action !== 'dash') {
    if (m.short !== undefined || m.landing !== undefined) return false;
    if (m.action === 'cast' && m.aim === undefined) return true;
    return (m.action === 'attack' || m.action === 'cast') && num(m.aim) && Math.abs(m.aim) <= Math.PI + .001;
  }
  const land = m.landing;
  return (m.short === undefined || m.short === true) && (land === undefined || (land &&
    inArena(land.x, land.y) && Number.isInteger(land.radius) && land.radius > 0 &&
    (land.slot === undefined || [0, 1, 2].includes(land.slot)) && land.radius <= 1024 && typeof land.charged === 'boolean'));
}

export function validWorld(w) {
  const nums = (a, max) => Array.isArray(a) && a.length <= max && a.every(num);
  const validTimers = (t) => {
    if (t === 0) return true;
    if (!nums(t, STATUS_FIELDS.length)) return false;
    const blocks = t[SKILL_TIMER_KEYS.length] ?? 0;
    return Number.isInteger(blocks) && blocks >= 0 && blocks <= 3;
  };
  const mech = (o) => o && (o.rm === undefined || validHero(o.rm)) && num(o.x) && num(o.y) && num(o.a) && nums(o.b, 1024) && validTimers(o.t) && num(o.k) && validMotion(o.motion);
  return (
    w &&
    mech(w.h) &&
    mech(w.r) &&
    Array.isArray(w.en) &&
    w.en.length <= MAX_ARENA_MECHS - 2 &&
    w.en.every(
      (e) =>
        e &&
        num(e.i) &&
        validHero(e.s) &&
        num(e.x) &&
        num(e.y) &&
        num(e.a) &&
        nums(e.b, 1024) &&
        validTimers(e.t) && validMotion(e.motion)
    ) &&
    (w.pe === undefined || nums(w.pe, 60)) &&
    Array.isArray(w.z) &&
    w.z.length <= 80 &&
    w.z.every((z) => z && num(z.x) && num(z.y) && num(z.r)) &&
    Array.isArray(w.d) &&
    w.d.length <= 24 &&
    w.d.every((d) => d && num(d.x) && num(d.y) && num(d.a) && nums(d.b, 512)) &&
    (w.po === undefined || nums(w.po, 6)) &&
    (w.ar === undefined || (nums(w.ar, 256) && w.ar.length % 4 === 0 && w.ar.every((n, i) => i % 4 !== 3 || validArrowMeta(n)))) &&
    (w.areas === undefined || (Array.isArray(w.areas) && w.areas.length <= MAX_AREAS && w.areas.every(validArea))) &&
    (w.streams === undefined || (Array.isArray(w.streams) && w.streams.length <= MAX_ARENA_MECHS && w.streams.every(validStream))) &&
    (w.dives === undefined || (Array.isArray(w.dives) && w.dives.length <= MAX_ARENA_MECHS && w.dives.every(validDive))) &&
    (w.heights === undefined || (Array.isArray(w.heights) && (!w.heights.length ||
      (w.heights.length === w.ar?.length / 4 && w.heights.every(h => Number.isInteger(h) && h >= 0 && h <= 255))))) &&
    (w.sn === undefined || nums(w.sn, 64)) &&
    (w.st === undefined || nums(w.st, 80)) &&
    (w.stH === undefined || nums(w.stH, BUILDINGS)) &&
    (w.nu === undefined || (nums(w.nu, 4 * ARENA_NEUTRAL_CAMPS.length) && w.nu.length % 4 === 0 &&
      w.nu.every((v, i) => i % 4 !== 3 || validCampStatus(v, (i - 3) / 4)))) &&
    (w.minions === undefined || (Array.isArray(w.minions) && w.minions.length <= MAX_MINIONS && w.minions.every(validMinion))) &&
    (w.stM === undefined || (nums(w.stM, 5 * BUILDINGS) && w.stM.length % 5 === 0 && w.stM.every((v, i) => i % 5 || (Number.isInteger(v) && v >= 0 && v < BUILDINGS)))) &&
    (w.od === undefined || typeof w.od === 'boolean' || w.od === 0 || w.od === 1)
  );
}
