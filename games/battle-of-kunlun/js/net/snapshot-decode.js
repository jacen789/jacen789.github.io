import { CUE_STYLES, CUE_LIFE, CUE_LIMIT } from '../core/field-cues.js';
import { AIR } from '../core/world-reactions.js';
import { STUBBLE } from '../core/reeds.js';
import { FORD } from '../core/stone-ford.js';
import { RIVERBED } from '../core/riverbed.js';
import { isWingfish, FISH_WAKE } from '../core/lanes.js';
import { RAIN_POOL } from '../core/river-weather.js';
import { validHabit, WILD_ACTIONS } from '../core/wild-habits.js';
import { WILD_GROUND_BONUS_SECONDS, WILD_IMPACT_SECONDS, WILD_STRIKES } from '../core/wild-strike.js';
import { FIELD_ARTS } from '../core/beast-arts.js';
import { MAX_MINIONS, minionHealth } from '../engine/minions.js';
import {
  STONE_SOURCE,
  ARENA_BASES,
  ARENA_BUSHES,
  ARENA_WILDLIFE,
  ARENA_TURRETS,
  FANG_DROP_SECONDS,
  HERO_ROSTER,
  MAX_ARENA_MECHS,
  MAX_MECH_LENGTH,
  SKILL_CONFIG,
  SKILL_TIMER_KEYS,
  decodeSwing,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import {
  MSG_BIN_STATE,
  num,
  toDataView,
} from './codec-input.js';

export const PHASE_CODE = Object.freeze({ countdown: 0, playing: 1, over: 2 });
export const PHASE_NAME = Object.freeze(['countdown', 'playing', 'over']);
export const OWNER_CODE = Object.freeze({ h: 0, r: 1, a: 2 });
export const OWNER_NAME = Object.freeze(['h', 'r', 'a']);
export const ARROW_STYLES = Object.freeze(['arrow', 'scute', 'claw', 'fireball', 'javelin', 'aa_bolt', 'aa_heavy', 'aa_orb']);

export const HUNT_PHASES = Object.freeze([null, 'alert', 'chase', 'push', 'shock', 'strike', ...WILD_ACTIONS]);
export const EXT_MAGIC = 0xa5;
// actor, assists, damage, healing, aid, siege, wild, boss participation, fang, mitigation
export const STAT_STRIDE = 10;
function validStats(stats, k) {
  return stats[k + 1] <= 255 && stats[k + 4] <= stats[k + 3] &&
    stats[k + 5] + stats[k + 6] <= stats[k + 2] &&
    stats[k + 7] <= 255 && stats[k + 8] <= 255;
}
// The lower four bits track heat. Actual tanking and a wave inside
// the rim are independent of each other and of the current lock.
export const TOWER_TANKING = 1 << 4;
export const TOWER_WAVE = 1 << 5;
export const TOWER_SHOT_DUE = 1 << 6;
export const BUILDINGS = ARENA_BASES.length + ARENA_TURRETS.length;

// Use the sparse status mask for all teams and kinds. Remaining blocks
// are discrete charges, so keep them out of the simulation timer loop.
// Five bits identify the cast or wild strike. The next two hold
// blue, red, or neutral. Only the exposed offering can set the top bit.
const wildFields = Object.keys(WILD_STRIKES).filter(id => WILD_STRIKES[id].field);
export const AREA_TYPES = [...Object.keys(FIELD_ARTS), ...wildFields, RAIN_POOL.id, ...Object.keys(RIVERBED), STUBBLE.id, ...Object.keys(AIR), FISH_WAKE.id];
function fieldKind(id) {
  if (AIR[id]) return id;
  if (id === STUBBLE.id) return STUBBLE.field;
  if (id === RAIN_POOL.id) return RAIN_POOL.field;
  if (id === FISH_WAKE.id) return FISH_WAKE.field;
  return (FIELD_ARTS[id] ?? WILD_STRIKES[id] ?? RIVERBED[id])?.field;
}
// At most one builder per side can keep 3 spans × 3 stones, two
// bars, two landings and a 3-part wave. Reserve 15 for every other
// seat (no persistent spans) and two independent ford notches.
const seatAreas = 2 * 16 + (MAX_ARENA_MECHS - 2) * 15;
export const MAX_AREAS = seatAreas + 2 + ARENA_BUSHES.length + FISH_WAKE.limit +
  Object.values(AIR).reduce((n, spec) => n + spec.limit, 0) +
  ARENA_WILDLIFE.filter(c => wildFields.includes(c.kind)).length;
export const STATUS_FIELDS = [...SKILL_TIMER_KEYS, 'shieldCharges', 'pulseCd', 'recallTimer', 'coilRest'];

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

const validHero = (id) => Number.isInteger(id) && id >= 0 && id < HERO_ROSTER.length;

function validMinion(unit) {
  return unit && (unit.team === 0 || unit.team === 1) && typeof unit.ranged === 'boolean' &&
    Number.isInteger(unit.serial) && unit.serial >= 0 && unit.serial <= 65535 &&
    num(unit.x) && num(unit.y) && unit.hp > 0 && unit.hp <= minionHealth(unit) &&
    !(unit.ranged && isWingfish(unit)) &&
    typeof unit.moving === 'boolean' && Number.isInteger(unit.hp) &&
    ((unit.hitX === undefined && unit.hitY === undefined && unit.strike === undefined) ||
      (num(unit.hitX) && num(unit.hitY) && Number.isInteger(unit.strike) && unit.strike > 0 && unit.strike <= 15));
}

// The fang uses values 2..121 while down. An awakened boss is alive
// and carries exactly the same hunt payload as its first incarnation.
export const ENRAGED_BOSS = 128;
export const campAlive = status => status === 1 || status === ENRAGED_BOSS;

function validCampStatus(status, index) {
  if (status === ENRAGED_BOSS) return !!ARENA_WILDLIFE[index]?.isBoss;
  if (!Number.isInteger(status) || status < 0 || status > 1 + FANG_DROP_SECONDS * 10) return false;
  return status <= 1 || ARENA_WILDLIFE[index]?.kind === 'overlord';
}

const inArena = (x, y) => num(x) && num(y) && x >= 0 && y >= 0 && x <= WORLD_W && y <= WORLD_H;
function validHunt(hunt, i, nu) {
  if (hunt === null) return true;
  const origin = ARENA_WILDLIFE[i];
  if (!hunt || !origin || !campAlive(nu?.[i * 4 + 3]) || HUNT_PHASES.indexOf(hunt.phase) < 1) return false;
  if (WILD_ACTIONS.includes(hunt.phase) && !validHabit(origin, hunt.phase)) return false;
  if (hunt.phase === 'strike') {
    return nu[i * 4 + 2] === 0 && inArena(hunt.x, hunt.y) && num(hunt.remaining) &&
      hunt.remaining >= -WILD_IMPACT_SECONDS && hunt.remaining <= WILD_STRIKES[origin.kind].windup;
  }
  return (hunt.phase !== 'shock' || origin.isBoss) && hunt.x === undefined &&
    hunt.y === undefined && hunt.remaining === undefined;
}

const validZone = (z) => z && (z.team === 0 || z.team === 1) && num(z.radius) && z.radius > 0 && z.radius <= 255 &&
  num(z.life) && z.life > 0;
function validArrowMeta(n) {
  if (!Number.isInteger(n) || n < 0 || n >= 65536) return false;
  // A thrown stone carries a team and the fang bonus, never a hero's
  // identity, spellblade, skill style or wall clearance.
  if ((n & 15) === STONE_SOURCE) return (n & ~(16 | 8192)) === STONE_SOURCE;
  return ((n >> 8) & 31) <= HERO_ROSTER.length;
}
function validArea(a) {
  if (!a || !AREA_TYPES.includes(a.artId) || fieldKind(a.artId) !== a.kind ||
      !inArena(a.x, a.y) || !num(a.radius) || a.radius <= 0 || a.radius > 400 ||
      !num(a.delay) || a.delay < 0 || a.delay > 2 || !num(a.life) || a.life <= 0 ||
      !num(a.maxLife) || a.maxLife < a.life) return false;
  const air = AIR[a.artId];
  if (air) return a.team === -1 && a.delay === 0 && a.radius === air.radius &&
    a.maxLife === air.duration && a.twig === undefined;
  if (a.artId === STUBBLE.id) return a.team === -1 && a.delay === 0 && a.maxLife === STUBBLE.duration &&
    a.twig === undefined && ARENA_BUSHES.some(b => a.x === b.x && a.y === b.y && a.radius === b.r);
  if (a.artId === 'notch' && !((a.x === FORD.x && a.y === FORD.y) ||
      (a.x === WORLD_W - FORD.x && a.y === WORLD_H - FORD.y))) return false;
  const bed = a.artId === FISH_WAKE.id ? FISH_WAKE : RIVERBED[a.artId];
  if (bed) return a.team === -1 && a.delay === 0 && a.radius === bed.radius &&
    a.maxLife === bed.duration && a.twig === undefined;
  if (a.maxLife > 10) return false;
  if (a.artId === RAIN_POOL.id) return (a.team === 0 || a.team === 1) && a.delay === 0 &&
    a.radius === RAIN_POOL.radius && a.maxLife === RAIN_POOL.duration && a.twig === undefined;
  const wild = WILD_STRIKES[a.artId];
  if (wild) return a.team === -1 && a.delay === 0 && a.radius === wild.groundRadius &&
    (a.maxLife === wild.duration || a.maxLife === wild.duration + WILD_GROUND_BONUS_SECONDS) && a.twig === undefined;
  return (a.team === 0 || a.team === 1) &&
    (a.twig === undefined || (a.twig === true && a.artId === 'stone_q' && a.delay === 0 && a.life <= 2));
}
function validAreas(areas) {
  let notches = 0, wakes = 0;
  let roots, air;
  for (const area of areas) {
    if (!validArea(area)) return false;
    if (area.artId === FISH_WAKE.id && ++wakes > FISH_WAKE.limit) return false;
    if (AIR[area.kind]) {
      air ??= {};
      air[area.kind] = (air[area.kind] || 0) + 1;
      if (air[area.kind] > AIR[area.kind].limit) return false;
    }
    if (area.artId === STUBBLE.id) {
      roots ??= new Set();
      const key = area.y * WORLD_W + area.x;
      if (roots.has(key)) return false;
      roots.add(key);
    }
    if (area.artId === 'notch') {
      const bit = area.x === FORD.x ? 1 : 2;
      if (notches & bit || area.life !== area.maxLife) return false;
      notches |= bit;
    }
  }
  return true;
}
function validGroundMark(mark) {
  if (!validZone(mark) || mark.life > 2 || !inArena(mark.x, mark.y)) return false;
  if (mark.source === undefined) return true;
  const echo = SKILL_CONFIG.waterEcho;
  return inArena(mark.source?.x, mark.source?.y) &&
    mark.life <= echo.windup && mark.radius === echo.radius &&
    Math.hypot(mark.source.x - mark.x, mark.source.y - mark.y) <= echo.reach + echo.stormBonus + 2;
}
const validStream = (s) => validZone(s) && s.life <= 4 && typeof s.moving === 'boolean' &&
  inArena(s.x1, s.y1) && inArena(s.x2, s.y2);

function validMotion(m) {
  if (m === undefined) return true;
  if (!m || !num(m.time) || m.time <= 0 || m.time > 1) return false;
  if (m.action !== 'dash') {
    if (m.short !== undefined || m.landing !== undefined) return false;
    if (m.action === 'cast' && m.aim === undefined) return true;
    return (m.action === 'attack' || m.action === 'cast') && num(m.aim) && Math.abs(m.aim) <= Math.PI + 0.001;
  }
  const land = m.landing;
  return (m.short === undefined || m.short === true) && (land === undefined || (land &&
    inArena(land.x, land.y) && Number.isInteger(land.radius) && land.radius > 0 &&
    (land.slot === undefined || [0, 1, 2].includes(land.slot)) && land.radius <= 1024 && typeof land.charged === 'boolean'));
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
      const hp = u16();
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
      const origLen = u8(), xpRemainder = u8();
      const stride = ((sFlags >> 3) & 3) + 1;
      const tm = (sFlags >> 5) & 1;
      const ai = (sFlags & 64) !== 0;
      const b = readBodyPts(origLen, stride, (sFlags & 4) !== 0);
      return {
        x, y, a, b, t, hp,
        ex: (sFlags & 1) !== 0,
        masked: (sFlags & 2) !== 0,
        tm, ai, dead, rt, d,
        len: origLen, xpRemainder,
        cd, cd1, cd2, rc, k, st, cb,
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
    const pausedBy = flags & 4 ? u8() : null;
    if (pausedBy != null && (!paused || pausedBy >= MAX_ARENA_MECHS)) return null;
    const phase = PHASE_NAME[u8()] || 'playing';
    const countdown = u8() / 10;
    const win0 = u16();
    const win1 = u16();
    const slowSeq = u16();

    const h = readHuman();
    const r = readHuman();
    r.beat = u16();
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
      const lenVal = u8(), xpRemainder = u8();
      const hp = u16();
      const rt = isDead ? u8() / 10 : 0;
      const b = readBodyPts(origLen, stride, (eFlags & 64) !== 0);
      const obj = { i: id, s, p, x, y, a, b, t, tm: (eFlags & 128) ? 1 : 0, k, d, len: lenVal, xpRemainder, hp, cm: 0 };
      if (ai) obj.ai = 1;
      if (isDead) {
        obj.dead = true;
        obj.rt = rt;
      }
      if (eFlags & 1) obj.masked = 1;
      obj.ex = (eFlags & 2) !== 0;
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
      if (oMeta & 192) return null;
      const f = u8() / 100;
      const m = u8() / 100;
      z[i] = { x, y, r: rVal, o: OWNER_NAME[oMeta & 0x0f] || 'a', tm: (oMeta >> 4) & 1, submerged: !!(oMeta & 32), f, m };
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
        st = new Array(stCount * STAT_STRIDE);
        for (let i = 0; i < stCount; i++) {
          const k = i * STAT_STRIDE;
          st[k] = u16();
          st[k + 1] = u8();
          st[k + 2] = u16();
          st[k + 3] = u16();
          st[k + 4] = u16();
          st[k + 5] = u16();
          st[k + 6] = u16();
          st[k + 7] = u8();
          st[k + 8] = u8();
          st[k + 9] = u16();
          if (!validStats(st, k)) return null;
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

    let openPasses = 0, dryBanks = 0;
    let stH = [];
    let nu = [], leaves, cues;
    const hunts = [];
    if (hasMoba) {
      openPasses = u8();
      const terrainAndGates = u8();
      dryBanks = terrainAndGates >>> 6;
      const stHCount = terrainAndGates & 63;
      if (stHCount > BUILDINGS) return null;
      stH = new Array(stHCount);
      for (let i = 0; i < stHCount; i++) stH[i] = u16();
      if (off < len) {
        const header = u8(), nuCount = header & 63;
        if (header & 128) {
          const count = u8();
          if (!count || count > ARENA_BUSHES.length) return null;
          leaves = new Array(count * 2);
          for (let i = 0; i < leaves.length; i++) leaves[i] = u8();
          if (!validLeaves(leaves)) return null;
        }
        if (header & 64) {
          const count = u8();
          if (!count || count > CUE_LIMIT) return null;
          cues = new Array(count * 6);
          for (let i = 0; i < cues.length; i++) cues[i] = i % 6 < 2 ? u8() : u16();
          if (!validCues(cues)) return null;
        }
        if (nuCount > ARENA_WILDLIFE.length) return null;
        nu = new Array(nuCount * 4);
        for (let i = 0; i < nuCount; i++) {
          const k = i * 4;
          nu[k] = u16();
          nu[k + 1] = u8();
          nu[k + 2] = u8() / 10;
          nu[k + 3] = u8();
          if (!validCampStatus(nu[k + 3], i)) return null;
          const phase = campAlive(nu[k + 3]) ? HUNT_PHASES[u8()] : null;
          if (phase === undefined) return null;
          const hunt = phase === 'strike' ? { phase, x: u16(), y: u16(), remaining: (u8() - 32) / 100 }
            : phase ? { phase } : null;
          if (!validHunt(hunt, i, nu)) return null;
          hunts.push(hunt);
        }
      }
    }

    let od = 0;
    let stM = [];
    const minions = [];
    const streams = [];
    const groundMarks = [];
    const heights = [];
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
          const mFlags = u8();
          const unit = {
            team: mFlags & 1, ranged: !!(mFlags & 2), moving: !!(mFlags & 8),
            serial: u16(), x: u16(), y: u16(), hp: u8(),
          };
          if (mFlags & 4) { unit.hitX = u16(); unit.hitY = u16(); unit.strike = mFlags >> 4; }
          if (!validMinion(unit)) return null;
          minions.push(unit);
        }
      }
      if (extFlags & 16) {
        const count = u8();
        if (count > MAX_ARENA_MECHS) return null;
        for (let i = 0; i < count; i++) {
          const sFlags = u8();
          const stream = {
            team: sFlags & 1, moving: !!(sFlags & 2), x1: u16(), y1: u16(), x2: u16(), y2: u16(),
            radius: u8(), life: u16() / 100,
          };
          if (sFlags > 3 || !validStream(stream)) return null;
          streams.push(stream);
        }
      }
      if (extFlags & 32) {
        const count = u8();
        if (count > MAX_ARENA_MECHS) return null;
        for (let i = 0; i < count; i++) {
          const flags = u8();
          if (flags > 3) return null;
          const mark = { team: flags & 1, x: u16(), y: u16(), radius: u8(), life: u8() / 100 };
          if (flags & 2) mark.source = { x: u16(), y: u16() };
          if (!validGroundMark(mark)) return null;
          groundMarks.push(mark);
        }
      }
      if (extFlags & 64) for (let i = 0; i < arCount; i++) heights.push(u8());
      if (extFlags & 128) {
        const actors = [h, r, ...en];
        const count = u8();
        if (count > MAX_ARENA_MECHS || count > actors.length) return null;
        for (let i = 0; i < count; i++) {
          const mFlags = u8();
          const actor = actors[mFlags >> 4];
          if (!actor || actor.motion) return null;
          const motion = { action: ['cast', 'attack', 'dash', 'cast'][mFlags & 3], time: u8() / 100 };
          if (mFlags & 1) motion.aim = i16() / 10000;
          if (mFlags & 4) {
            const x = u16();
            const y = u16();
            const bits = u16();
            motion.landing = { x, y, radius: bits & 0xfff, charged: !!(bits & 0x8000) };
            const slot = ((bits >> 12) & 7) - 1;
            if (slot >= 0) motion.landing.slot = slot;
          }
          if (mFlags & 8) motion.short = true;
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
        const side = (tag >> 5) & 3;
        if (side === 3) return null;
        const artId = AREA_TYPES[tag & 31];
        const area = {
          artId, kind: fieldKind(artId), team: side === 2 ? -1 : side, x: u16(), y: u16(), radius: u16(),
          delay: u8() / 100, life: u16() / 100, maxLife: u16() / 100,
        };
        if (tag & 128) area.twig = true;
        areas.push(area);
      }
      if (!validAreas(areas)) return null;
    }

    let nuP;
    if (flags & 128) {
      const count = u8();
      if (!count || count > ARENA_WILDLIFE.length) return null;
      nuP = new Array(count * 2);
      for (let i = 0; i < count; i++) {
        const nx = u16();
        const ny = u16();
        if (!inArena(nx, ny)) return null;
        nuP[i * 2] = nx;
        nuP[i * 2 + 1] = ny;
      }
    }

    if (!od && nu.some((v, i) => i % 4 === 3 && v === ENRAGED_BOSS)) return null;
    return {
      type: 'state',
      wins: [win0, win1],
      meta: {
        round, tick, simTime, inputEpoch, phase, countdown, paused,
        waitingForScreen: Boolean(flags & 32),
        ...(pausedBy == null ? {} : { pausedBy }),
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
        h, r, tk0, tk1, en, pe, z, d, po, ar, sn, st, stH, openPasses, dryBanks, nu, hunts, od, stM,
        minions, streams, groundMarks, heights, areas,
        ...(nuP ? { nuP } : {}),
        ...(leaves ? { leaves } : {}),
        ...(cues ? { cues } : {}),
      },
    };
  } catch {
    return null;
  }
}

function validFieldScore(score, teamKills) {
  return Array.isArray(score) && score.length === 2 && score.every((side, team) =>
    side && [side.minionKills, side.defenseKills, side.wildDeaths].every(n => Number.isSafeInteger(n) && n >= 0) &&
    side.minionKills + side.defenseKills <= teamKills?.[team]);
}

function validContributions(p) {
  return [p.allyHealing, p.siegeDamage, p.wildDamage, p.bossClaims, p.fangClaims, p.mitigatedDamage]
    .every(n => n === undefined || (Number.isSafeInteger(n) && n >= 0)) &&
    (p.allyHealing ?? 0) <= (p.healingDone ?? 0) &&
    (p.siegeDamage ?? 0) + (p.wildDamage ?? 0) <= (p.damageDealt ?? 0);
}

export function validSummary(s) {
  if (s === null) return true;
  return (
    s &&
    num(s.duration) &&
    (s.teamKills === undefined || (Array.isArray(s.teamKills) && s.teamKills.length === 2 &&
      s.teamKills.every((n) => Number.isSafeInteger(n) && n >= 0))) &&
    (s.fieldScore === undefined || validFieldScore(s.fieldScore, s.teamKills)) &&
    (s.remainingJadeHp === undefined || (Number.isSafeInteger(s.remainingJadeHp) &&
      s.remainingJadeHp > 0 && s.remainingJadeHp <= ARENA_BASES[0].maxHp)) &&
    Array.isArray(s.players) &&
    s.players.length >= 2 &&
    s.players.length <= MAX_ARENA_MECHS &&
    (s.bots === undefined || (Array.isArray(s.bots) && s.bots.length + s.players.length <= MAX_ARENA_MECHS &&
      s.bots.every((p) => p && validContributions(p) && validHero(p.color) && (p.team === 0 || p.team === 1) &&
        [p.kills, p.deaths, p.assists, p.damageDealt, p.healingDone, p.length].every((n) => Number.isSafeInteger(n) && n >= 0)))) &&
    s.players.every(
      (p) =>
        p && validContributions(p) &&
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
    if (e.fx === 'ultCue') return validHero(data?.heroIdx) && (data.team === 0 || data.team === 1) &&
      inArena(e.x, e.y);
    if (e.fx === 'kit') return [0, 1, 2].includes(data) && inArena(e.x, e.y);
    if (e.fx === 'botKill') return validHero(data?.killerHeroIdx) && validHero(data.victimHeroIdx) &&
      (data.killerTeam === 0 || data.killerTeam === 1) && data.victimTeam === 1 - data.killerTeam;
    if (e.fx === 'towerShot' || e.fx === 'siege' || e.fx === 'breach' || e.fx === 'unseal') {
      return Number.isInteger(data) && data >= 0 && data < BUILDINGS;
    }
    if (e.fx === 'boss') {
      if (!Number.isInteger(data?.index) || !ARENA_WILDLIFE[data.index]?.isBoss ||
          typeof data.enraged !== 'boolean') return false;
      if (data.phase === 'fang') return ARENA_WILDLIFE[data.index].kind === 'overlord' &&
        (data.team === 0 || data.team === 1);
      return data.phase === 'claim' ? data.team === 0 || data.team === 1 :
        (data.phase === 'soon' || data.phase === 'spawn') && data.team === null;
    }
    // Zero is the radius-free event sent by previous versions.
    if (e.fx === 'block') return data === 0 && inArena(e.x, e.y);
    if (e.fx === 'mine') return (data?.team === 0 || data?.team === 1) &&
      num(data.radius) && data.radius > 0 && data.radius <= 1024;
    if ((e.fx === 'wave' || e.fx === 'link') && data?.team !== undefined && data.team !== 0 && data.team !== 1) return false;
    if (e.fx === 'shield') return num(data) && data >= 0 && data <= 1024;
    if (e.fx === 'wake') return num(data?.angle) && Math.abs(data.angle) <= Math.PI + 0.001 &&
      num(data.distance) && data.distance >= 0 && data.distance <= 1024;
    if (e.fx === 'aaSlash') return inArena(e.x, e.y) && decodeSwing(data) != null;
    if (e.fx === 'contact') return inArena(e.x, e.y) && validHero(data?.heroIdx) &&
      !HERO_ROSTER[data.heroIdx].attack.melee && (data.team === 0 || data.team === 1) &&
      num(data.angle) && Math.abs(data.angle) <= Math.PI + 0.001 &&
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
      if (data.hoof !== undefined && ((data.style !== 'hunt' && data.style !== 'hunt_q') ||
          !num(data.hoof?.angle) || (data.hoof.team !== 0 && data.hoof.team !== 1) ||
          Math.abs(data.hoof.angle) > Math.PI || typeof data.hoof.wet !== 'boolean')) return false;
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
    (m.pausedBy == null || (m.paused && Number.isInteger(m.pausedBy) &&
      m.pausedBy >= 0 && m.pausedBy < MAX_ARENA_MECHS)) &&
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

function validCues(items) {
  if (!Array.isArray(items) || !items.length || items.length % 6 || items.length > CUE_LIMIT * 6) return false;
  for (let i = 0; i < items.length; i++) if (!Number.isInteger(items[i])) return false;
  for (let i = 0; i < items.length; i += 6) {
    if (!CUE_STYLES[items[i]] || items[i + 1] < 1 || items[i + 1] > CUE_LIFE * 100 ||
        !inArena(items[i + 2], items[i + 3]) || !inArena(items[i + 4], items[i + 5])) return false;
  }
  return true;
}

function validLeaves(items) {
  if (!Array.isArray(items) || !items.length || items.length % 2 || items.length > 2 * ARENA_BUSHES.length) return false;
  for (let i = 0; i < items.length; i += 2) {
    const id = items[i], amount = items[i + 1];
    if (!Number.isInteger(id) || id < 0 || id >= ARENA_BUSHES.length || (i && id <= items[i - 2]) ||
        !Number.isInteger(amount) || amount < 0 || amount >= 255) return false;
  }
  return true;
}

export function validWorld(w) {
  const nums = (a, max) => Array.isArray(a) && a.length <= max && a.every(num);
  const validTimers = (t) => {
    if (t === 0) return true;
    if (!nums(t, STATUS_FIELDS.length)) return false;
    const blocks = t[SKILL_TIMER_KEYS.length] ?? 0;
    const winding = t[STATUS_FIELDS.length - 1] ?? 0;
    return Number.isInteger(blocks) && blocks >= 0 && blocks <= 3 && winding >= 0 && winding <= .5;
  };
  const validHp = hp => Number.isInteger(hp) && hp >= 0 && hp <= 65535;
  const validProgress = o => (o.len === undefined ||
    (Number.isInteger(o.len) && o.len >= 0 && o.len <= MAX_MECH_LENGTH)) &&
    (o.xpRemainder === undefined ||
      (Number.isInteger(o.xpRemainder) && o.xpRemainder >= 0 && o.xpRemainder < 100));
  const mech = (o) => o && validProgress(o) && validHp(o.hp) && (o.rm === undefined || validHero(o.rm)) && num(o.x) && num(o.y) && num(o.a) && nums(o.b, 1024) && validTimers(o.t) && num(o.k) && validMotion(o.motion);
  return (
    w &&
    mech(w.h) &&
    mech(w.r) &&
    (w.r.beat == null || (Number.isInteger(w.r.beat) && w.r.beat >= 0 && w.r.beat <= 65535 && (w.r.beat & 3) < 3)) &&
    Array.isArray(w.en) &&
    w.en.length <= MAX_ARENA_MECHS - 2 &&
    w.en.every(
      (e) =>
        e &&
        num(e.i) &&
        validHero(e.s) && validHp(e.hp) && validProgress(e) &&
        num(e.x) &&
        num(e.y) &&
        num(e.a) &&
        nums(e.b, 1024) &&
        validTimers(e.t) && validMotion(e.motion)
    ) &&
    (w.pe === undefined || nums(w.pe, 60)) &&
    Array.isArray(w.z) &&
    w.z.length <= 80 &&
    w.z.every((z) => z && num(z.x) && num(z.y) && num(z.r) &&
      (z.submerged === undefined || typeof z.submerged === 'boolean')) &&
    Array.isArray(w.d) &&
    w.d.length <= 24 &&
    w.d.every((d) => d && num(d.x) && num(d.y) && num(d.a) && nums(d.b, 512)) &&
    (w.po === undefined || nums(w.po, 6)) &&
    (w.ar === undefined || (nums(w.ar, 256) && w.ar.length % 4 === 0 && w.ar.every((n, i) => i % 4 !== 3 || validArrowMeta(n)))) &&
    (w.areas === undefined || (Array.isArray(w.areas) && w.areas.length <= MAX_AREAS && validAreas(w.areas))) &&
    (w.streams === undefined || (Array.isArray(w.streams) && w.streams.length <= MAX_ARENA_MECHS && w.streams.every(validStream))) &&
    (w.groundMarks === undefined || (Array.isArray(w.groundMarks) && w.groundMarks.length <= MAX_ARENA_MECHS && w.groundMarks.every(validGroundMark))) &&
    (w.heights === undefined || (Array.isArray(w.heights) && (!w.heights.length ||
      (w.heights.length === w.ar?.length / 4 && w.heights.every((h) => Number.isInteger(h) && h >= 0 && h <= 255))))) &&
    (w.sn === undefined || nums(w.sn, 64)) &&
    (w.st === undefined || (nums(w.st, STAT_STRIDE * 20) && w.st.length % STAT_STRIDE === 0 &&
      w.st.every((v, i) => Number.isSafeInteger(v) && v >= 0 && v <= 65535 &&
        (i % STAT_STRIDE !== 0 || validStats(w.st, i))))) &&
    (w.dryBanks === undefined || (Number.isInteger(w.dryBanks) && w.dryBanks >= 0 && w.dryBanks <= 3)) &&
    (w.openPasses === undefined || (Number.isInteger(w.openPasses) && w.openPasses >= 0 && w.openPasses <= 255)) &&
    (w.stH === undefined || nums(w.stH, BUILDINGS)) &&
    (w.nu === undefined || (nums(w.nu, 4 * ARENA_WILDLIFE.length) && w.nu.length % 4 === 0 &&
      w.nu.every((v, i) => i % 4 !== 3 || (validCampStatus(v, (i - 3) / 4) && (v !== ENRAGED_BOSS || !!w.od))))) &&
    (w.hunts === undefined || (Array.isArray(w.hunts) && w.hunts.length * 4 === w.nu?.length &&
      w.hunts.every((hunt, i) => validHunt(hunt, i, w.nu)))) &&
    (w.leaves === undefined || validLeaves(w.leaves)) &&
    (w.cues === undefined || validCues(w.cues)) &&
    (w.nuP === undefined || (nums(w.nuP, 2 * ARENA_WILDLIFE.length) && w.nuP.length % 2 === 0 &&
      w.nuP.every((v, i) => i % 2 === 0 || inArena(w.nuP[i - 1], v)))) &&
    (w.minions === undefined || (Array.isArray(w.minions) && w.minions.length <= MAX_MINIONS && w.minions.every(validMinion))) &&
    (w.stM === undefined || (nums(w.stM, 5 * BUILDINGS) && w.stM.length % 5 === 0 && w.stM.every((v, i) => i % 5 || (Number.isInteger(v) && v >= 0 && v < BUILDINGS)))) &&
    (w.od === undefined || typeof w.od === 'boolean' || w.od === 0 || w.od === 1)
  );
}
