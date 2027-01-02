import { lerp } from '../../../../shared/app-kit.js';
import { MAX_MINIONS } from '../engine/minions.js';
import {
  ARENA_WILDLIFE,
  HERO_ROSTER,
  MAX_MECH_LENGTH,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import {
  MSG_BIN_STATE,
  clampI16,
  num,
  r2,
  rnd,
  txEnsure,
  txSlice,
  txView,
} from './codec-input.js';
import {
  AREA_TYPES,
  MAX_AREAS,
  ARROW_STYLES,
  BUILDINGS,
  EXT_MAGIC,
  STAT_STRIDE,
  HUNT_PHASES,
  campAlive,
  OWNER_CODE,
  OWNER_NAME,
  PHASE_CODE,
  PHASE_NAME,
  STATUS_FIELDS,
  TOWER_SHOT_DUE,
  TOWER_TANKING,
  TOWER_WAVE,
  decodeStateBin,
  expandBodyFlat,
  validEvent,
  validHistory,
  validMeta,
  validOver,
  validSummary,
  validWorld,
} from './snapshot-decode.js';

export {
  ARROW_STYLES,
  OWNER_CODE,
  OWNER_NAME,
  PHASE_CODE,
  PHASE_NAME,
  TOWER_SHOT_DUE,
  TOWER_TANKING,
  TOWER_WAVE,
  decodeStateBin,
  expandBodyFlat,
  lerp,
  validEvent,
  validHistory,
  validMeta,
  validOver,
  validSummary,
  validWorld,
};

export function styleToCode(style) {
  // The lane source already identifies the stone. Keep its three style bits clear.
  if (style === 'stone') return 0;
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
    (a.empowered ? 8192 : 0) | (a.spellblade ? 16384 : 0) | (a.wallPierce ? 32768 : 0);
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
  // Never wrap a one-byte count or send a partial terrain snapshot.
  if (w.areas?.length > MAX_AREAS) return null;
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

  // Integer power tops out at 200. Use the other byte of that field for
  // the fraction, keeping both fast and full packets the same size.
  const writeProgress = (length, remainder) => {
    u8(clamp(length, 0, MAX_MECH_LENGTH));
    u8(clamp(remainder || 0, 0, 99));
  };

  const writeHuman = (snk) => {
    const b = snk?.b || [];
    const origLen = snk?._origLen ?? Math.floor(b.length / 2);
    const stride = clamp(snk?._stride || 1, 1, 4);
    const deltaI8 = canDeltaI8(b);
    const isDead = Boolean(snk?.dead);
    const sFlags = (snk?.ex ? 1 : 0) | (snk?.masked ? 2 : 0) | (deltaI8 ? 4 : 0) | (((stride - 1) & 3) << 3) | ((snk?.tm ? 1 : 0) << 5) | ((snk?.ai ? 1 : 0) << 6) | (isDead ? 128 : 0);
    i16(snk?.x);
    i16(snk?.y);
    i16(normalizeAngle(snk?.a || 0) * 10000);
    u16(clamp(snk?.hp ?? 0, 0, 65535));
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
    writeProgress(origLen, snk?.xpRemainder);
    writeBodyPts(b, deltaI8);
  };

  const hasMoba = !!w.cues?.length || !!w.leaves?.length || !!w.openPasses || !!w.dryBanks || (Array.isArray(w.stH) && w.stH.length > 0) || (Array.isArray(w.nu) && w.nu.length > 0);
  const areas = w.areas || [];
  const nuP = Array.isArray(w.nuP) && w.nuP.length >= 2 ? w.nuP : null;
  const owner = meta.paused && Number.isInteger(meta.pausedBy);
  const flags = (owner ? 4 : 0) | (nuP ? 128 : 0) | (areas.length ? 64 : 0) | (hasSlow ? 1 : 0) | (meta.paused ? 2 : 0) | (hasPortals ? 8 : 0) | (hasMoba ? 16 : 0) | (meta.waitingForScreen ? 32 : 0);
  u8(MSG_BIN_STATE);
  u8(flags);
  u16(meta.round || 0);
  u32(meta.tick || 0);
  u32(meta.simTime || 0);
  u16(meta.inputEpoch || 0);
  if (owner) u8(meta.pausedBy);
  u8(PHASE_CODE[meta.phase] ?? 1);
  u8(clamp(Math.round((meta.countdown || 0) * 10), 0, 255));
  u16(wins[0] || 0);
  u16(wins[1] || 0);
  u16(slowSeq);

  writeHuman(w.h);
  writeHuman(w.r);
  u16(w.r?.beat || 0);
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
      (e.masked ? 1 : 0) | (e.ex ? 2 : 0) |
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
    writeProgress(e.len ?? origLen, e.xpRemainder);
    u16(clamp(e.hp ?? 0, 0, 65535));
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
    u8((OWNER_CODE[z.o] ?? 2) | (z.tm ? 16 : 0) | (z.submerged ? 32 : 0));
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
    const stCount = Math.min(20, Math.floor(stArr.length / STAT_STRIDE));
    u8(stCount);
    for (let i = 0; i < stCount; i++) {
      const k = i * STAT_STRIDE;
      u16(clamp(stArr[k] || 0, 0, 65535));
      u8(clamp(stArr[k + 1] || 0, 0, 255));
      u16(clamp(stArr[k + 2] || 0, 0, 65535));
      u16(clamp(stArr[k + 3] || 0, 0, 65535));
      u16(clamp(stArr[k + 4] || 0, 0, 65535));
      u16(clamp(stArr[k + 5] || 0, 0, 65535));
      u16(clamp(stArr[k + 6] || 0, 0, 65535));
      u8(clamp(stArr[k + 7] || 0, 0, 255));
      u8(clamp(stArr[k + 8] || 0, 0, 255));
      u16(clamp(stArr[k + 9] || 0, 0, 65535));
    }
  }

  if (hasMoba) {
    const stH = Array.isArray(w.stH) ? w.stH.slice(0, BUILDINGS) : [];
    u8(w.openPasses ?? 0);
    // The upper two bits report the exposed bed, never the builder.
    u8(stH.length | ((w.dryBanks ?? 0) << 6));
    for (let i = 0; i < stH.length; i++) u16(clamp(stH[i] || 0, 0, 65535));
    const nu = Array.isArray(w.nu) ? w.nu : [];
    const nuCount = Math.min(ARENA_WILDLIFE.length, Math.floor(nu.length / 4));
    // Two optional lists. The other six bits hold the camp count.
    u8(nuCount | (w.leaves?.length ? 128 : 0) | (w.cues?.length ? 64 : 0));
    if (w.leaves?.length) {
      u8(w.leaves.length / 2);
      for (const value of w.leaves) u8(value);
    }
    if (w.cues?.length) {
      u8(w.cues.length / 6);
      for (let i = 0; i < w.cues.length; i += 6) {
        u8(w.cues[i]);
        u8(w.cues[i + 1]);
        for (let j = 2; j < 6; j++) u16(w.cues[i + j]);
      }
    }
    for (let i = 0; i < nuCount; i++) {
      const k = i * 4;
      u16(clamp(nu[k] || 0, 0, 65535));
      u8(clamp(nu[k + 1] || 0, 0, 255));
      u8(clamp(Math.round((nu[k + 2] || 0) * 10), 0, 255));
      u8(nu[k + 3] || 0);
      if (campAlive(nu[k + 3])) {
        const hunt = w.hunts?.[i];
        u8(HUNT_PHASES.indexOf(hunt?.phase ?? null));
        if (hunt?.phase === 'strike') {
          u16(hunt.x);
          u16(hunt.y);
          u8(32 + Math.round(hunt.remaining * 100));
        }
      }
    }
  }

  const hasOverdrive = Boolean(w.od);
  const enHasMod = ens.some((e) => (e.cm || 0) > 0);
  const hasCoreMods = (w.h?.cm || 0) > 0 || (w.r?.cm || 0) > 0 || enHasMod;
  const stM = Array.isArray(w.stM) ? w.stM : [];
  const stMCount = Math.min(BUILDINGS, Math.floor(stM.length / 5));
  const units = w.minions || [];
  const { streams = [], groundMarks = [], heights = [] } = w;
  const actors = [w.h, w.r, ...ens];
  const moving = actors.reduce((count, mActor) => count + Number(!!mActor.motion), 0);
  const extFlags = (hasOverdrive ? 1 : 0) | (hasCoreMods ? 2 : 0) | (stMCount ? 4 : 0) |
    (units.length ? 8 : 0) | (streams.length ? 16 : 0) | (groundMarks.length ? 32 : 0) | (heights.length ? 64 : 0) | (moving ? 128 : 0);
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
    if (units.length) {
      const count = Math.min(MAX_MINIONS, units.length);
      u8(count);
      for (let i = 0; i < count; i++) {
        const unit = units[i];
        const firing = unit.hitX !== undefined;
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
    if (groundMarks.length) {
      u8(groundMarks.length);
      for (const mark of groundMarks) {
        u8(mark.team | (mark.source ? 2 : 0));
        u16(mark.x); u16(mark.y);
        u8(mark.radius);
        u8(Math.round(mark.life * 100));
        if (mark.source) { u16(mark.source.x); u16(mark.source.y); }
      }
    }
    if (heights.length) for (let i = 0; i < arCount; i++) u8(heights[i]);
    if (moving) {
      u8(moving);
      actors.forEach((actor, index) => {
        const mActor = actor.motion;
        if (!mActor) return;
        const action = mActor.action === 'attack' ? 1 : mActor.action === 'dash' ? 2 : mActor.aim != null ? 3 : 0;
        u8((index << 4) | action | (mActor.landing ? 4 : 0) | (mActor.short ? 8 : 0));
        u8(Math.round(mActor.time * 100));
        if (action & 1) i16(normalizeAngle(mActor.aim) * 10000);
        if (mActor.landing) {
          u16(mActor.landing.x); u16(mActor.landing.y);
          const slot = (mActor.landing.slot ?? -1) + 1;
          u16(mActor.landing.radius | (slot << 12) | (mActor.landing.charged ? 0x8000 : 0));
        }
      });
    }
  }

  if (areas.length) {
    u8(areas.length);
    for (const z of areas) {
      u8(AREA_TYPES.indexOf(z.artId) | ((z.team === -1 ? 2 : z.team) << 5) | (z.twig ? 128 : 0));
      u16(z.x); u16(z.y); u16(z.radius);
      u8(Math.round(z.delay * 100));
      u16(Math.round(z.life * 100)); u16(Math.round(z.maxLife * 100));
    }
  }
  if (nuP) {
    const count = Math.min(ARENA_WILDLIFE.length, Math.floor(nuP.length / 2));
    u8(count);
    for (let i = 0; i < count; i++) {
      u16(clamp(Math.round(nuP[i * 2]), 0, WORLD_W));
      u16(clamp(Math.round(nuP[i * 2 + 1]), 0, WORLD_H));
    }
  }
  return txSlice(off);
}
