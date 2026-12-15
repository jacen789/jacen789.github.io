import {
  CONTROL_TUNING,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  ENEMY_SKILL_MAP,
  ENERGY_ORB_CONFIG,
  HEAD_R,
  HERO_ROSTER,
  MECHA_PICKUP_KIND_ORDER,
  MECHA_PICKUP_TYPES,
  SKILL_CONFIG,
  SKILL_TYPES,
  SNAKE_BASE_SPEED,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
  getHeroMaxHp,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { skinFromPalette } from '../core/roster.js';
import {
  computeSnakeSpeed,
  computeTurnRate,
  createSnake,
  getSnakeLength,
  getSnakeTier,
} from '../engine/unit.js';
import { initArenaNeutrals, initArenaStructures } from '../engine/objectives.js';
import { getFrostEffect } from '../engine/skills.js';
import {
  OWNER_NAME,
  applyTimers,
  codeToStyle,
  flatPoints,
  lerp,
  lerpAngle,
  lerpFlat,
  num,
  r2,
  rnd,
  sampleBodyFlat,
  styleToCode,
  syncPointArray,
  timersOf,
  unflatPoints,
} from './codec.js';

export function encodeOrbsFlat(world) {
  const out = [];
  const list = world?.energyOrbs || [];
  for (let i = 0; i < list.length && i < 24; i++) {
    const o = list[i];
    if (!o) continue;
    const kind = o.kind || (o.isDrop ? 'salvage' : 'repair');
    const idx = MECHA_PICKUP_KIND_ORDER.indexOf(kind);
    out.push(rnd(o.x), rnd(o.y), idx >= 0 ? idx : 0);
  }
  return out;
}

export function computeNetTier(world, { ping = 35, jitterMs = 8, bufferedAmount = 0 } = {}) {
  const humans = (world?.snakes || []).filter((s) => s.kind !== 'bot');
  const len = humans.reduce((acc, s) => acc + (s.body?.length || 4), 0);
  if (ping > 130 || jitterMs > 35 || bufferedAmount >= 6144) {
    return { tier: 2, hz: 15, interval: 1 / 15, viewRadius: 1050, stride: len > 110 ? 4 : 3, slowEvery: 5 };
  }
  if (ping > 65 || jitterMs > 18 || bufferedAmount >= 2560) {
    return { tier: 1, hz: 20, interval: 1 / 20, viewRadius: 1180, stride: len > 90 ? 3 : 2, slowEvery: 4 };
  }
  return { tier: 0, hz: 25, interval: 1 / 25, viewRadius: 1350, stride: len > 40 ? 2 : 1, slowEvery: 4 };
}

function parseBotNumericId(snakeId, fallbackIdx) {
  const digits = String(snakeId || '').replace(/\D+/g, '');
  const n = digits ? parseInt(digits, 10) : 0;
  return n > 0 ? (n & 0xffff) : ((fallbackIdx + 1) & 0xffff);
}

export function prepareBroadcastContext(world, opts = {}) {
  const stride = opts.allowStride ? Math.max(1, opts.stride || 1) : 1;
  const includeSlow = opts.includeSlow !== undefined ? Boolean(opts.includeSlow) : true;
  const bodyCache = new Map();
  const timerCache = new Map();
  const getBody = (s) => {
    if (!s) return [[], 0, 1];
    let cached = bodyCache.get(s.id);
    if (!cached) {
      cached = sampleBodyFlat(s.body, stride);
      bodyCache.set(s.id, cached);
    }
    return cached;
  };
  const getTimers = (s) => {
    if (!s) return 0;
    let cached = timerCache.get(s.id);
    if (cached === undefined) {
      cached = timersOf(s);
      timerCache.set(s.id, cached);
    }
    return cached;
  };
  const rings = includeSlow ? (world.boostRings || []).flatMap((rg) => [rnd(rg.x), rnd(rg.y), rg.r, r2(rg.cd)]) : [];
  const pending = includeSlow
    ? (world.pendingSpawns || []).flatMap((pe) => {
        const hIdx = (pe.heroIdx ?? pe.skinIdx ?? 0) & 0x7f;
        const tmBit = (pe.team === TEAM_RED ? 1 : 0) << 7;
        return [rnd(pe.x), rnd(pe.y), hIdx | tmBit];
      })
    : [];
  const portals = includeSlow && world.portals && world.portals.length === 2
    ? [rnd(world.portals[0].x), rnd(world.portals[0].y), rnd(world.portals[1].x), rnd(world.portals[1].y), r2(world.portals[0].cd)]
    : [];
  const orbs = includeSlow ? encodeOrbsFlat(world) : [];
  const ar = (world.barrageArrows || []).slice(-24).flatMap((a) => {
    const packedMeta = ((a.ownerIdx ?? 2) & 0x0f) | (((a.ownerTeam ?? 1) & 1) << 4) | ((styleToCode(a.style) & 7) << 5);
    return [rnd(a.x), rnd(a.y), r2(a.angle), packedMeta];
  });
  const sn = (world.sniperBeams || []).slice(-6).flatMap((b) => {
    const widthVal = clamp(Math.round(b.width || SKILL_CONFIG.sniperWidth || 16), 1, 63);
    const packedMeta = (b.fired ? 1 : 0) | (((b.ownerTeam ?? 1) & 1) << 1) | ((widthVal & 0x3f) << 2);
    return [rnd(b.x1), rnd(b.y1), rnd(b.x2), rnd(b.y2), b.ownerIdx ?? 1, r2(b.windup), r2(b.life), packedMeta];
  });
  const mt = world.meteorEvent
    ? [rnd(world.meteorEvent.x), rnd(world.meteorEvent.y), r2(world.meteorEvent.timer), world.meteorEvent.maxTimer]
    : 0;
  const decoys = (world.decoys || []).slice(-20).map((dc) => ({
    owner: dc.owner,
    tm: dc.team === TEAM_RED ? 1 : 0,
    x: rnd(dc.x),
    y: rnd(dc.y),
    a: r2(dc.angle),
    b: flatPoints(dc.body),
    l: r2(dc.life),
    ml: dc.maxLife || 5,
  }));
  const stH = (world.structures || []).map((s) => rnd(s.hp));
  const nu = (world.neutrals || []).flatMap((n) => [
    rnd(n.hp),
    Math.ceil(n.respawnTimer || 0),
    r2(n.aoeWindup || 0),
    n.alive ? 1 : 0,
  ]);
  return { stride, includeSlow, getBody, getTimers, rings, pending, portals, orbs, ar, sn, mt, decoys, stH, nu };
}

export function encodeWorldSnapshot(world, opts = {}, targetPlayerId = 1) {
  const shared = opts.sharedCtx && opts.sharedCtx.stride === (opts.allowStride ? Math.max(1, opts.stride || 1) : 1)
    && opts.sharedCtx.includeSlow === (opts.includeSlow !== undefined ? Boolean(opts.includeSlow) : true)
    ? opts.sharedCtx
    : null;
  const hostSnake = world.getHumanSnake(0) || world.getLocalSnake();
  const rival = world.getHumanSnake(targetPlayerId);
  const ownerCode = (ownerId) => {
    if (hostSnake && ownerId === hostSnake.id) return 'h';
    if (rival && ownerId === rival.id) return 'r';
    return 'a';
  };
  const rx = rival ? rival.x : WORLD_W * 0.5;
  const ry = rival ? rival.y : WORLD_H * 0.5;
  const viewR = opts.viewRadius || 1350;
  const viewR2 = viewR * viewR;
  const stride = opts.allowStride ? Math.max(1, opts.stride || 1) : 1;
  const includeSlow = opts.includeSlow !== undefined ? Boolean(opts.includeSlow) : true;
  const getBodySample = (s) => (shared ? shared.getBody(s) : sampleBodyFlat(s.body, stride));
  const nearGuest = (wx, wy) => {
    const dx = wx - rx;
    const dy = wy - ry;
    return dx * dx + dy * dy <= viewR2;
  };

  let hVisible = Boolean(hostSnake);
  if (hostSnake && opts.cullHostBody && rival) {
    const dHead = Math.hypot(hostSnake.x - rx, hostSnake.y - ry);
    if (dHead > viewR + 450) {
      hVisible = false;
      for (let i = 0; i < hostSnake.body.length; i += 6) {
        if (Math.hypot(hostSnake.body[i].x - rx, hostSnake.body[i].y - ry) <= viewR + 120) {
          hVisible = true;
          break;
        }
      }
    }
  }

  const [hb, hOrig, hStride] = hostSnake && hVisible ? getBodySample(hostSnake) : [[], 0, 1];
  const [rb, rOrig, rStride] = rival ? getBodySample(rival) : [[], 0, 1];

  const hpPct = (s) => Math.max(0, Math.min(100, Math.round(((s?.hp ?? s?.maxHp ?? 100) / Math.max(1, s?.maxHp || 100)) * 100)));

  const r4 = (v) => Math.round((v || 0) * 10000) / 10000;
  const statsOf = (s) => {
    if (!s) return [0, 0, 0];
    const dst = s.playerId >= 0 ? world.duelStats?.[s.playerId] : null;
    const hst = s.kind === 'bot' ? (world.getHeroStat?.(s.team, s.heroIdx) || world.heroStats?.[s.heroIdx]) : null;
    const as = Math.min(255, Math.max(0, Math.round(dst?.assists ?? hst?.assists ?? s.assists ?? 0)));
    const dm = Math.min(65535, Math.max(0, Math.round(dst?.damageDealt ?? hst?.damageDealt ?? s.damageDealt ?? 0)));
    const hl = Math.min(65535, Math.max(0, Math.round(dst?.healingDone ?? hst?.healingDone ?? s.healingDone ?? 0)));
    return [as, dm, hl];
  };

  const encodeHuman = (s, flatBody, origLen, bStride, visible) => {
    if (!s) {
      return { x: 0, y: 0, a: 0, b: [], t: 0, en: 100, d: 0, cd: 0, cd1: 0, cd2: 0, rc: 0, tm: 1, ai: false, dead: false, rt: 0, k: 0, st: 0, cb: 0, rm: 0 };
    }
    const st = s.playerId >= 0 ? world.duelStats?.[s.playerId] : null;
    const isAi = Boolean(s.id === world.localSnakeId ? world.aiEnabled : s.aiAuto);
    const effLen = Math.max(0, getSnakeLength(s) - 1);
    const obj = {
      x: rnd(s.x),
      y: rnd(s.y),
      a: r4(s.angle),
      b: flatBody,
      _origLen: visible && flatBody.length > 0 ? Math.max(origLen, effLen) : effLen,
      _stride: bStride,
      t: shared ? shared.getTimers(s) : timersOf(s),
      en: hpPct(s),
      ex: (s.combatDelay || 0) >= 1.5,
      bo: false,
      d: s.deaths || 0,
      cd: r2(s.skillCooldowns?.[2] || 0),
      cd1: r2(s.skillCooldowns?.[0] || 0),
      cd2: r2(s.skillCooldowns?.[1] || 0),
      rc: r2(s.recoverCd || 0),
      tm: s.team === TEAM_RED ? 1 : 0,
      ai: isAi,
      dead: Boolean(s.dead),
      rt: r2(s.respawnTimer || 0),
      k: s.kills || 0,
      st: r2(s.voltStunTimer || 0),
      cb: s.id === world.localSnakeId ? (world.comboCount || 0) : (st?.comboCount || s.streak || 0),
      rm: (s.heroIdx ?? 0) & 0x0f,
    };
    return obj;
  };

  const hObj = encodeHuman(hostSnake, hb, hOrig, hStride, hVisible);
  const rObj = encodeHuman(rival, rb, rOrig, rStride, true);

  const others = world.snakes.filter((s) => s !== hostSnake && s !== rival);
  const stTable = [];
  if (includeSlow) {
    const [ha, hd, hh] = statsOf(hostSnake);
    const [ra, rd, rh] = statsOf(rival);
    stTable.push(0, ha, hd, hh, 1, ra, rd, rh);
  }
  const en = others.map((s, idx) => {
    const near = nearGuest(s.x, s.y);
    const [sb, sOrig, sStride] = near ? getBodySample(s) : [[], 0, 1];
    const isHuman = s.kind !== 'bot';
    const hIdx = s.heroIdx ?? 0;
    const heroSt = world.getHeroStat?.(s.team, hIdx) || world.heroStats?.[hIdx];
    const numId = isHuman ? (1000 + (s.playerId || 1)) : parseBotNumericId(s.id, idx);
    if (includeSlow) {
      const [ea, ed, eh] = statsOf(s);
      stTable.push(2 + numId, ea, ed, eh);
    }
    const item = {
      i: numId,
      s: hIdx,
      p: isHuman ? Math.max(1, s.playerId || 1) : 0,
      tm: s.team === TEAM_RED ? 1 : 0,
      x: rnd(s.x),
      y: rnd(s.y),
      a: r4(s.angle),
      b: sb,
      t: shared ? shared.getTimers(s) : timersOf(s),
      k: isHuman ? (s.kills || 0) : Math.max(s.kills || 0, heroSt?.kills || 0),
      d: isHuman ? (s.deaths || 0) : Math.max(s.deaths || 0, heroSt?.deaths || 0),
      len: Math.max(0, getSnakeLength(s) - 1),
      hp: hpPct(s),
    };
    if (s.dead) {
      item.dead = true;
      item.rt = r2(s.respawnTimer || 0);
    }
    if (isHuman && s.aiAuto) item.ai = 1;
    if (stride > 1 && near) {
      item._origLen = sOrig;
      item._stride = sStride;
    }
    if (s.abilityWindup > 0) item.w = r2(s.abilityWindup);
    if (s.abilityCooldown > 0) item.ac = r2(s.abilityCooldown);
    if (s.pulseCd > 0) item.pc = r2(s.pulseCd);
    if (s.pulsePlayerSafe) item.ps = 1;
    if (s.voltStunTimer > 0) item.st = r2(s.voltStunTimer);
    return item;
  });

  const zones = [];
  for (const z of (world.blazeZones || []).slice(-30)) {
    if (!opts.cullHostBody || Math.hypot(z.x - rx, z.y - ry) <= viewR + 240) {
      zones.push({
        x: rnd(z.x),
        y: rnd(z.y),
        r: z.r || SKILL_CONFIG.blazeRadius,
        o: ownerCode(z.owner),
        tm: z.ownerTeam === TEAM_RED ? 1 : 0,
        f: r2(z.fuse),
        m: z.maxFuse || SKILL_CONFIG.blazeFuse,
      });
    }
  }

  let rings = shared ? shared.rings : [];
  let pending = shared ? shared.pending : [];
  let portals = shared ? shared.portals : [];
  let orbs = shared ? shared.orbs : [];
  if (!shared && includeSlow) {
    rings = (world.boostRings || []).flatMap((rg) => [rnd(rg.x), rnd(rg.y), rg.r, r2(rg.cd)]);
    pending = (world.pendingSpawns || []).flatMap((pe) => {
      const hIdx = (pe.heroIdx ?? pe.skinIdx ?? 0) & 0x7f;
      const tmBit = (pe.team === TEAM_RED ? 1 : 0) << 7;
      return [rnd(pe.x), rnd(pe.y), hIdx | tmBit];
    });
    portals = (world.portals && world.portals.length === 2)
      ? [rnd(world.portals[0].x), rnd(world.portals[0].y), rnd(world.portals[1].x), rnd(world.portals[1].y), r2(world.portals[0].cd)]
      : [];
    orbs = encodeOrbsFlat(world);
  }

  const out = {
    h: hObj,
    r: rObj,
    tk0: world.teamKills?.[0] || 0,
    tk1: world.teamKills?.[1] || 0,
    en,
    z: zones,
    d: shared
      ? shared.decoys.map((dc) => ({
          o: ownerCode(dc.owner),
          tm: dc.tm,
          x: dc.x,
          y: dc.y,
          a: dc.a,
          b: dc.b,
          l: dc.l,
          ml: dc.ml,
        }))
      : (world.decoys || []).slice(-20).map((dc) => ({
          o: ownerCode(dc.owner),
          tm: dc.team === TEAM_RED ? 1 : 0,
          x: rnd(dc.x),
          y: rnd(dc.y),
          a: r4(dc.angle),
          b: flatPoints(dc.body),
          l: r2(dc.life),
          ml: dc.maxLife || 5,
        })),
    ar: shared ? shared.ar : (world.barrageArrows || []).slice(-24).flatMap((a) => {
      const packedMeta = ((a.ownerIdx ?? 2) & 0x0f) | (((a.ownerTeam ?? 1) & 1) << 4) | ((styleToCode(a.style) & 7) << 5);
      return [rnd(a.x), rnd(a.y), r4(a.angle), packedMeta];
    }),
    sn: shared ? shared.sn : (world.sniperBeams || []).slice(-6).flatMap((b) => {
      const widthVal = clamp(Math.round(b.width || SKILL_CONFIG.sniperWidth || 16), 1, 63);
      const packedMeta = (b.fired ? 1 : 0) | (((b.ownerTeam ?? 1) & 1) << 1) | ((widthVal & 0x3f) << 2);
      return [
        rnd(b.x1),
        rnd(b.y1),
        rnd(b.x2),
        rnd(b.y2),
        b.ownerIdx ?? 1,
        r2(b.windup),
        r2(b.life),
        packedMeta,
      ];
    }),
    ri: rings,
    pe: pending,
    po: portals,
    ob: orbs,
    mt: shared ? shared.mt : (world.meteorEvent
      ? [rnd(world.meteorEvent.x), rnd(world.meteorEvent.y), r2(world.meteorEvent.timer), world.meteorEvent.maxTimer]
      : 0),
    st: stTable,
    stH: shared ? shared.stH : (world.structures || []).map((s) => rnd(s.hp)),
    nu: shared ? shared.nu : (world.neutrals || []).flatMap((n) => [
      rnd(n.hp),
      Math.ceil(n.respawnTimer || 0),
      r2(n.aoeWindup || 0),
      n.alive ? 1 : 0,
    ]),
  };
  if (opts.slowSeq !== undefined) out._slowSeq = opts.slowSeq;
  return out;
}

const ARROW_STYLE_COLORS = Object.freeze({
  arrow: '#84cc16',
  ice: '#38bdf8',
  poison: '#34d399',
  fireball: '#f97316',
  javelin: '#3b82f6',
});

export class GuestSyncState {
  constructor() {
    this.frames = [];
    this.renderClock = 0;
    this.jitterMs = 8;
    this._prevFrameRecvMs = 0;
    this._prevFrameHostMs = 0;
    this._lastDelayMs = 45;
    this._lastAppliedRaw = null;
    this._lastAppliedSlowSeq = -1;
    this._lastBinSlowWorld = null;
    this._snakePool = new Map();
    this._lerpScratch = { h: [], r: [], en: new Map(), d: [] };
    this._prevEnScratch = new Map();
    this._arOutScratch = [];
    this._snOutScratch = [];
    this._statMapScratch = new Map();
    this.pred = { active: false, x: 0, y: 0, angle: 0 };
  }

  reset() {
    this.frames = [];
    this.renderClock = 0;
    this.jitterMs = 8;
    this._prevFrameRecvMs = 0;
    this._prevFrameHostMs = 0;
    this._lastAppliedRaw = null;
    this._lastAppliedSlowSeq = -1;
    this._lastBinSlowWorld = null;
    this._snakePool.clear();
    this._prevEnScratch.clear();
    this._statMapScratch.clear();
    this.pred.active = false;
  }

  recordStateFrame(meta, worldData, nowMs = performance.now()) {
    const pauseChanged = this._lastMetaPaused !== undefined &&
      (this._lastMetaPaused !== meta.paused || this._lastMetaEpoch !== meta.inputEpoch);
    this._lastMetaPaused = meta.paused;
    this._lastMetaEpoch = meta.inputEpoch;

    if (pauseChanged) {
      this.frames = [];
      this.renderClock = 0;
      this.pred.active = false;
      this._prevFrameRecvMs = 0;
      this._prevFrameHostMs = 0;
    }

    if (meta.phase === 'playing' && !meta.paused && !pauseChanged && this._prevFrameRecvMs > 0 && meta.simTime > this._prevFrameHostMs) {
      const transitDiff = Math.abs((nowMs - this._prevFrameRecvMs) - (meta.simTime - this._prevFrameHostMs));
      if (transitDiff <= 250) {
        this.jitterMs = (this.jitterMs || 8) * 0.85 + transitDiff * 0.15;
      }
    }
    this._prevFrameRecvMs = nowMs;
    this._prevFrameHostMs = meta.simTime;

    const lastFrame = this.frames[this.frames.length - 1];
    if (!lastFrame || meta.simTime > lastFrame.hostMs || meta.phase !== 'playing') {
      this.frames.push({ hostMs: meta.simTime, recvMs: nowMs, world: worldData });
      if (this.frames.length > 6) this.frames.shift();
    }
  }

  interpolatedWorld(dt, match = null) {
    const f = this.frames;
    if (f.length === 0) return null;
    const latest = f[f.length - 1];
    if (f.length === 1 || match?.paused || match?.phase !== 'playing') {
      this.renderClock = latest.hostMs;
      return { ...latest.world, _raw: latest.world };
    }
    const ping = this.ping ?? 30;
    const delayMs = Math.max(28, Math.min(115, Math.round(22 + (this.jitterMs || 8) * 2.2 + ping * 0.15)));
    this._lastDelayMs = delayMs;
    const targetClock = Math.max(0, latest.hostMs - delayMs);
    if (this.renderClock === 0 || Math.abs(targetClock - this.renderClock) > 300) {
      this.renderClock = targetClock;
    } else {
      this.renderClock += dt * 1000 + (targetClock - this.renderClock) * Math.min(1, dt * 8);
    }

    const sampleTime = Math.min(this.renderClock, latest.hostMs + 75);
    let a = f[0];
    let b = f[1];
    for (let i = 0; i < f.length - 1; i++) {
      a = f[i];
      b = f[i + 1];
      if (b.hostMs >= sampleTime) break;
    }
    const span = Math.max(16, b.hostMs - a.hostMs);
    const rawT = (sampleTime - a.hostMs) / span;
    const t = Math.max(0, Math.min(1, rawT));
    const extT = rawT > 1 ? 1 + Math.min(0.65, (rawT - 1) * 0.85) : t;
    const clampX = (x) => clamp(x, 20, WORLD_W - 20);
    const clampY = (y) => clamp(y, 20, WORLD_H - 20);
    const scratch = this._lerpScratch;

    const interpSnake = (p, q, outFlat) => {
      if (!p || !q) return q;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      if (dx * dx + dy * dy >= 32400) return { ...q, _spd: 0 };
      const spd = (Math.hypot(dx, dy) / span) * 1000;
      const lx = clampX(lerp(p.x, q.x, t));
      const ly = clampY(lerp(p.y, q.y, t));
      const ex = extT > t ? clampX(lerp(p.x, q.x, extT)) : lx;
      const ey = extT > t ? clampY(lerp(p.y, q.y, extT)) : ly;
      const flat = lerpFlat(p.b, q.b, t, outFlat);
      // Smoothly pull the neck segments toward the extrapolated head so high-jitter extrapolation never detaches head from body
      if (extT > t && flat && flat.length >= 2) {
        const ndx = ex - lx;
        const ndy = ey - ly;
        const segCount = Math.min(6, Math.floor(flat.length / 2));
        for (let k = 0; k < segCount; k++) {
          const wgt = 1 - k / segCount;
          flat[k * 2] = clampX(flat[k * 2] + ndx * wgt);
          flat[k * 2 + 1] = clampY(flat[k * 2 + 1] + ndy * wgt);
        }
      }
      return {
        ...q,
        x: ex,
        y: ey,
        a: lerpAngle(p.a, q.a, t),
        b: flat,
        _spd: spd,
      };
    };

    const prevEn = this._prevEnScratch;
    prevEn.clear();
    const aEn = a.world.en || [];
    for (let i = 0; i < aEn.length; i++) {
      prevEn.set(aEn[i].i, aEn[i]);
    }
    const decoys = (b.world.d || []).map((dc, idx) => {
      const pd = a.world.d?.[idx];
      if (!pd || pd.o !== dc.o) return dc;
      const dx = dc.x - pd.x;
      const dy = dc.y - pd.y;
      let dOut = scratch.d[idx];
      if (!dOut) dOut = scratch.d[idx] = [];
      return dx * dx + dy * dy < 14400
        ? { ...dc, x: lerp(pd.x, dc.x, t), y: lerp(pd.y, dc.y, t), a: lerpAngle(pd.a, dc.a, t), b: lerpFlat(pd.b, dc.b, t, dOut) }
        : dc;
    });

    const zA = Array.isArray(a.world.z) ? a.world.z : [];
    const zB = Array.isArray(b.world.z) ? b.world.z : [];
    const zonesOut = zB.map((zb) => {
      const za = zA.find((p) => p && Math.abs(p.x - zb.x) <= 2 && Math.abs(p.y - zb.y) <= 2 && p.o === zb.o);
      return za ? { ...zb, f: lerp(za.f, zb.f, t) } : zb;
    });

    const arA = Array.isArray(a.world.ar) ? a.world.ar : [];
    const arB = Array.isArray(b.world.ar) ? b.world.ar : [];
    const arOut = this._arOutScratch;
    arOut.length = 0;
    for (let i = 0; i + 3 < arB.length; i += 4) {
      const bx = arB[i];
      const by = arB[i + 1];
      const bang = arB[i + 2];
      const meta = arB[i + 3];
      let matched = -1;
      for (let j = 0; j + 3 < arA.length; j += 4) {
        if (arA[j + 3] === meta && Math.abs(normalizeAngle(arA[j + 2] - bang)) <= 0.08) {
          const adx = bx - arA[j];
          const ady = by - arA[j + 1];
          if (adx * adx + ady * ady <= 9025) {
            matched = j;
            break;
          }
        }
      }
      arOut.push(
        matched >= 0 ? lerp(arA[matched], bx, t) : bx,
        matched >= 0 ? lerp(arA[matched + 1], by, t) : by,
        bang,
        meta
      );
    }

    const snA = Array.isArray(a.world.sn) ? a.world.sn : [];
    const snB = Array.isArray(b.world.sn) ? b.world.sn : [];
    const snOut = this._snOutScratch;
    snOut.length = 0;
    for (let i = 0; i + 7 < snB.length; i += 8) {
      const oi = snB[i + 4];
      const meta = snB[i + 7];
      let matched = -1;
      for (let j = 0; j + 7 < snA.length; j += 8) {
        if (snA[j + 4] === oi && Math.abs(snA[j] - snB[i]) <= 60 && Math.abs(snA[j + 1] - snB[i + 1]) <= 60) {
          matched = j;
          break;
        }
      }
      if (matched >= 0 && (snA[matched + 7] & 1) === (meta & 1)) {
        snOut.push(
          lerp(snA[matched], snB[i], t),
          lerp(snA[matched + 1], snB[i + 1], t),
          lerp(snA[matched + 2], snB[i + 2], t),
          lerp(snA[matched + 3], snB[i + 3], t),
          oi,
          lerp(snA[matched + 5], snB[i + 5], t),
          lerp(snA[matched + 6], snB[i + 6], t),
          meta
        );
      } else {
        snOut.push(snB[i], snB[i + 1], snB[i + 2], snB[i + 3], oi, snB[i + 5], snB[i + 6], meta);
      }
    }

    return {
      ...b.world,
      _raw: b.world,
      h: interpSnake(a.world.h, b.world.h, scratch.h),
      r: interpSnake(a.world.r, b.world.r, scratch.r),
      en: (b.world.en || []).map((e) => {
        let eOut = scratch.en.get(e.i);
        if (!eOut) {
          eOut = [];
          scratch.en.set(e.i, eOut);
        }
        return interpSnake(prevEn.get(e.i), e, eOut);
      }),
      d: decoys,
      ar: arOut,
      sn: snOut,
      z: zonesOut,
    };
  }

  _acquireSnake(id, opts) {
    let sn = this._snakePool.get(id);
    if (!sn) {
      sn = createSnake({ id, ...opts });
      this._snakePool.set(id, sn);
    }
    return sn;
  }

  applyWorldToSimulation(world, w, {
    localId = 1,
    getPlayerProfile = null,
    playerName = null,
    localAimAngle = null,
    localMoveThrottle = null,
  } = {}) {
    const raw = w._raw || w;
    const staticChanged = raw !== this._lastAppliedRaw;
    this._lastAppliedRaw = raw;

    const statMap = this._statMapScratch;
    statMap.clear();
    if (Array.isArray(w.st) && w.st.length >= 4) {
      for (let i = 0; i + 3 < w.st.length; i += 4) {
        statMap.set(w.st[i], i);
      }
    }
    const applyLiveStats = (sn, statKey) => {
      const idx = statMap.get(statKey);
      if (idx === undefined) return;
      sn.assists = w.st[idx + 1] || 0;
      sn.damageDealt = w.st[idx + 2] || 0;
      sn.healingDone = w.st[idx + 3] || 0;
      if (sn.playerId >= 0 && world.duelStats?.[sn.playerId]) {
        const ds = world.duelStats[sn.playerId];
        ds.assists = sn.assists;
        ds.damageDealt = sn.damageDealt;
        ds.healingDone = sn.healingDone;
      }
      const hst = world.getHeroStat?.(sn.team, sn.heroIdx) || world.heroStats?.[sn.heroIdx];
      if (hst) {
        hst.assists = sn.assists;
        hst.damageDealt = sn.damageDealt;
        hst.healingDone = sn.healingDone;
      }
    };

    const ownerNameToId = (o) => (o === 'r' ? `player_${localId}` : o === 'h' ? 'player_0' : 'ai');
    const r = w.r;
    const localProf = getPlayerProfile ? getPlayerProfile(localId) : null;
    const localHeroIdx = localProf?.color ?? r.rm ?? world.preferredHeroIdx ?? DEFAULT_HERO_IDX;
    const myId = `player_${localId}`;
    const me = this._acquireSnake(myId, {
      kind: 'local',
      playerId: localId,
      name: playerName ? playerName(localId) : '你',
      team: Number.isInteger(r.tm) ? r.tm : TEAM_RED,
      heroIdx: localHeroIdx,
      x: r.x,
      y: r.y,
      angle: r.a,
    });

    const prevX = me.x;
    const prevY = me.y;
    const prevCds = [...(me.skillCooldowns || [0, 0, 0])];
    me.kind = 'local';
    me.playerId = localId;
    me.name = playerName ? playerName(localId) : me.name;
    me.heroIdx = localHeroIdx;
    me.skin = skinFromPalette(HERO_ROSTER[localHeroIdx] || DEFAULT_HERO_SKIN);
    me.ownSkill = HERO_ROSTER[localHeroIdx]?.skill || 'frost';
    me.team = Number.isInteger(r.tm) ? r.tm : me.team;
    me.x = r.x;
    me.y = r.y;
    me.angle = r.a;
    me.dirX = Math.cos(r.a);
    me.dirY = Math.sin(r.a);
    syncPointArray(me.body, r.b);
    me.netLen = Math.max(me.body.length + 1, (r.len || 0) + 1);
    me.powerLen = me.netLen;
    applyTimers(me, r.t);

    me.aiAuto = Boolean(r.ai);
    me.skillCooldowns[0] = r.cd1 || 0;
    me.skillCooldowns[1] = r.cd2 || 0;
    me.skillCooldowns[2] = r.cd || 0;
    if (num(r.rc)) {
      const prevRec = me.recoverCd || 0;
      if (r.rc > 0 || (me._recPendingUntil || 0) <= Date.now()) {
        me.recoverCd = r.rc;
      }
      if (prevRec > 0 && me.recoverCd === 0) {
        me.recoverReadyTimer = 1.1;
      }
    }
    for (let si = 0; si < 3; si++) {
      if ((prevCds[si] || 0) > 0 && me.skillCooldowns[si] === 0) {
        me.skillReadyTimers[si] = 1.1;
      }
    }
    me.kills = r.k || 0;
    me.deaths = r.d || 0;
    me.dead = Boolean(r.dead);
    me.respawnTimer = me.dead ? (r.rt || 0) : 0;
    if (me.dead) me.respawnMaxTimer = Math.max(me.respawnMaxTimer || 6, me.respawnTimer || 4.5);
    me.voltStunTimer = r.st || 0;
    me.streak = r.cb || 0;
    me.maxHp = getHeroMaxHp(localHeroIdx, me.netLen);
    const prevMeHp = me.hp;
    me.hp = me.dead ? 0 : Math.round((me.maxHp * clamp(r.en ?? 100, 0, 100)) / 100);
    if (Number.isFinite(prevMeHp) && me.hp < prevMeHp && me.hp > 0) {
      me.hitFlashTimer = 0.24;
      me.combatDelay = Math.max(me.combatDelay || 0, 2.5);
    } else if (r.ex) {
      me.combatDelay = Math.max(me.combatDelay || 0, 2.0);
    } else if ((me.combatDelay || 0) > 0) {
      me.combatDelay = Math.max(0, me.combatDelay - 0.04);
    }
    if ((me.hitFlashTimer || 0) > 0) me.hitFlashTimer = Math.max(0, me.hitFlashTimer - 0.04);
    me.maxLen = Math.max(me.maxLen || 5, me.body.length + 1, me.netLen || 0);
    if (num(localMoveThrottle)) {
      me.moveThrottle = clamp(localMoveThrottle, 0, 1);
    }
    const jumped = num(prevX) && num(prevY) && Math.hypot(r.x - prevX, r.y - prevY) > 350;
    if (jumped) {
      me.targetAngle = r.a;
      world.snapCameraToLocal();
    } else if (localAimAngle != null && Number.isFinite(localAimAngle)) {
      me.targetAngle = localAimAngle;
    }

    world.comboCount = r.cb || 0;
    world.maxCombo = Math.max(world.maxCombo || 0, world.comboCount);
    world.teamKills = [w.tk0 || 0, w.tk1 || 0];
    world.localSnakeId = myId;
    if (world.duelStats?.[localId]) {
      world.duelStats[localId].deaths = me.deaths;
    }
    const meHst = world.getHeroStat?.(me.team, localHeroIdx) || world.heroStats?.[localHeroIdx];
    if (meHst) {
      meHst.kills = me.kills;
      meHst.deaths = me.deaths;
    }
    applyLiveStats(me, 1);

    // Host snake (slot 0)
    const h = w.h;
    const hostProf = getPlayerProfile ? getPlayerProfile(0) : null;
    const hostHeroIdx = hostProf?.color ?? h.rm ?? DEFAULT_HERO_IDX;
    const hostSnake = this._acquireSnake('player_0', {
      kind: 'remote',
      playerId: 0,
      name: playerName ? playerName(0) : '房主',
      team: Number.isInteger(h.tm) ? h.tm : TEAM_BLUE,
      heroIdx: hostHeroIdx,
      x: h.x,
      y: h.y,
      angle: h.a,
    });
    hostSnake.kind = 'remote';
    hostSnake.playerId = 0;
    hostSnake.name = playerName ? playerName(0) : hostSnake.name;
    hostSnake.heroIdx = hostHeroIdx;
    hostSnake.skin = skinFromPalette(HERO_ROSTER[hostHeroIdx] || DEFAULT_HERO_SKIN);
    hostSnake.ownSkill = HERO_ROSTER[hostHeroIdx]?.skill || 'frost';
    hostSnake.team = Number.isInteger(h.tm) ? h.tm : TEAM_BLUE;
    hostSnake.x = h.x;
    hostSnake.y = h.y;
    hostSnake.angle = h.a;
    hostSnake.dirX = Math.cos(h.a);
    hostSnake.dirY = Math.sin(h.a);
    syncPointArray(hostSnake.body, h.b);
    hostSnake.netLen = Math.max(hostSnake.body.length + 1, (h.len || hostSnake.body.length) + 1);
    hostSnake.powerLen = hostSnake.netLen;
    hostSnake.kills = h.k || 0;
    hostSnake.deaths = h.d || 0;
    hostSnake.dead = Boolean(h.dead);
    hostSnake.respawnTimer = hostSnake.dead ? (h.rt || 0) : 0;
    hostSnake.aiAuto = Boolean(h.ai);
    hostSnake.lastSpeed = num(h._spd) ? h._spd : 0;
    hostSnake.voltStunTimer = h.st || 0;
    hostSnake.streak = h.cb || 0;
    hostSnake.maxHp = getHeroMaxHp(hostHeroIdx, hostSnake.netLen);
    const prevHostHp = hostSnake.hp;
    hostSnake.hp = hostSnake.dead ? 0 : Math.round((hostSnake.maxHp * clamp(h.en ?? 100, 0, 100)) / 100);
    if (Number.isFinite(prevHostHp) && hostSnake.hp < prevHostHp && hostSnake.hp > 0) {
      hostSnake.hitFlashTimer = 0.24;
      hostSnake.combatDelay = Math.max(hostSnake.combatDelay || 0, 2.5);
    } else if (h.ex) {
      hostSnake.combatDelay = Math.max(hostSnake.combatDelay || 0, 2.0);
    } else if ((hostSnake.combatDelay || 0) > 0) {
      hostSnake.combatDelay = Math.max(0, hostSnake.combatDelay - 0.04);
    }
    if ((hostSnake.hitFlashTimer || 0) > 0) hostSnake.hitFlashTimer = Math.max(0, hostSnake.hitFlashTimer - 0.04);
    applyTimers(hostSnake, h.t);
    const hostHst = world.getHeroStat?.(hostSnake.team, hostHeroIdx) || world.heroStats?.[hostHeroIdx];
    if (hostHst) {
      hostHst.kills = hostSnake.kills;
      hostHst.deaths = hostSnake.deaths;
    }
    applyLiveStats(hostSnake, 0);

    const nextSnakes = [me, hostSnake];
    const keepPoolIds = new Set([myId, 'player_0']);

    for (const e of w.en || []) {
      const isRemoteHuman = Number.isInteger(e.p) && e.p > 0;
      const eid = isRemoteHuman ? `player_${e.p}` : `bot_${e.i}`;
      keepPoolIds.add(eid);
      const rProf = isRemoteHuman && getPlayerProfile ? getPlayerProfile(e.p) : null;
      const hIdx = rProf?.color ?? (e.s % HERO_ROSTER.length);
      const heroMeta = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
      const en = this._acquireSnake(eid, {
        kind: isRemoteHuman ? 'remote' : 'bot',
        playerId: isRemoteHuman ? e.p : -1,
        name: isRemoteHuman && playerName ? playerName(e.p) : heroMeta.name,
        team: Number.isInteger(e.tm) ? e.tm : TEAM_RED,
        heroIdx: hIdx,
        x: e.x,
        y: e.y,
        angle: e.a,
      });
      en.kind = isRemoteHuman ? 'remote' : 'bot';
      en.playerId = isRemoteHuman ? e.p : -1;
      en.heroIdx = hIdx;
      en.skin = skinFromPalette(heroMeta);
      en.name = isRemoteHuman && playerName ? playerName(e.p) : heroMeta.name;
      en.ownSkill = heroMeta.skill || ENEMY_SKILL_MAP[e.s % ENEMY_SKILL_MAP.length];
      en.team = Number.isInteger(e.tm) ? e.tm : TEAM_RED;
      en.x = e.x;
      en.y = e.y;
      en.angle = e.a;
      en.dirX = Math.cos(e.a);
      en.dirY = Math.sin(e.a);
      syncPointArray(en.body, e.b);
      en.kills = e.k || 0;
      en.deaths = e.d || 0;
      en.dead = Boolean(e.dead);
      en.respawnTimer = en.dead ? (e.rt || 0) : 0;
      en.aiAuto = isRemoteHuman ? Boolean(e.ai) : false;
      en.lastSpeed = num(e._spd) ? e._spd : (isRemoteHuman ? 0 : SNAKE_BASE_SPEED);
      en.netLen = Math.max(en.body.length + 1, (e.len ?? en.body.length) + 1);
      en.powerLen = en.netLen;
      en.maxHp = getHeroMaxHp(hIdx, en.netLen);
      const prevEnHp = en.hp;
      en.hp = en.dead ? 0 : Math.round((en.maxHp * clamp(e.hp ?? 100, 0, 100)) / 100);
      if (Number.isFinite(prevEnHp) && en.hp < prevEnHp && en.hp > 0) {
        en.hitFlashTimer = 0.24;
        en.combatDelay = Math.max(en.combatDelay || 0, 2.5);
      } else if ((en.combatDelay || 0) > 0) {
        en.combatDelay = Math.max(0, en.combatDelay - 0.04);
      }
      if ((en.hitFlashTimer || 0) > 0) en.hitFlashTimer = Math.max(0, en.hitFlashTimer - 0.04);
      en.abilityWindup = e.w || 0;
      en.abilityCooldown = e.ac || 0;
      en.pulseCd = e.pc || 0;
      en.pulsePlayerSafe = Boolean(e.ps);
      en.voltStunTimer = e.st || 0;
      applyTimers(en, e.t);
      const enHst = world.getHeroStat?.(en.team, hIdx) || world.heroStats?.[hIdx];
      if (enHst) {
        enHst.kills = Math.max(enHst.kills || 0, en.kills);
        enHst.deaths = Math.max(enHst.deaths || 0, en.deaths);
      }
      applyLiveStats(en, 2 + e.i);
      nextSnakes.push(en);
    }

    if (this._snakePool.size > nextSnakes.length + 4) {
      for (const id of this._snakePool.keys()) {
        if (!keepPoolIds.has(id)) this._snakePool.delete(id);
      }
    }
    world.snakes = nextSnakes;

    const rawDecoys = Array.isArray(w.d) ? w.d : [];
    const prevDecoys = Array.isArray(world.decoys) ? world.decoys : [];
    const nextDecoys = [];
    for (let i = 0; i < rawDecoys.length; i++) {
      const d = rawDecoys[i];
      if (!d || !Array.isArray(d.b)) continue;
      let targetDc = prevDecoys[nextDecoys.length];
      if (!targetDc) {
        targetDc = { owner: 'a', team: 0, x: 0, y: 0, angle: 0, body: [], life: 0, maxLife: 5, solid: true };
      }
      targetDc.owner = ownerNameToId(d.o);
      targetDc.team = d.tm ?? 0;
      targetDc.x = d.x;
      targetDc.y = d.y;
      targetDc.angle = d.a;
      syncPointArray(targetDc.body, d.b);
      targetDc.life = d.l;
      targetDc.maxLife = d.ml || 5;
      targetDc.solid = true;
      nextDecoys.push(targetDc);
    }
    world.decoys = nextDecoys;

    world.blazeZones = Array.isArray(w.z)
      ? w.z.filter((z) => z && num(z.x) && num(z.y)).map((z) => ({
          x: z.x,
          y: z.y,
          r: z.r || 100,
          owner: ownerNameToId(z.o),
          ownerTeam: z.tm ?? 0,
          fuse: z.f,
          life: z.f,
          maxFuse: z.m || 1.1,
          maxLife: z.m || 1.1,
        }))
      : [];

    world.barrageArrows = [];
    if (Array.isArray(w.ar)) {
      for (let i = 0; i + 3 < w.ar.length; i += 4) {
        const meta = w.ar[i + 3];
        const oi = meta & 0x0f;
        const arTeam = (meta >> 4) & 1;
        const style = codeToStyle((meta >> 5) & 7);
        world.barrageArrows.push({
          x: w.ar[i],
          y: w.ar[i + 1],
          angle: w.ar[i + 2],
          ownerIdx: oi,
          ownerTeam: arTeam,
          style,
          color: ARROW_STYLE_COLORS[style] || HERO_ROSTER[oi]?.main || '#84cc16',
          owner: oi === localId ? myId : oi === 0 ? 'player_0' : 'ai',
        });
      }
    }

    world.sniperBeams = [];
    if (Array.isArray(w.sn)) {
      const maxW = SKILL_CONFIG.sniperWindup || 0.45;
      const maxL = SKILL_CONFIG.sniperFlashLife || 0.26;
      for (let i = 0; i + 7 < w.sn.length; i += 8) {
        const packedMeta = w.sn[i + 7] || 0;
        const fired = Boolean(packedMeta & 1);
        const ownerTeam = (packedMeta >> 1) & 1;
        const width = (packedMeta >> 2) || SKILL_CONFIG.sniperWidth || 16;
        world.sniperBeams.push({
          x1: w.sn[i],
          y1: w.sn[i + 1],
          x2: w.sn[i + 2],
          y2: w.sn[i + 3],
          ownerIdx: w.sn[i + 4],
          ownerTeam,
          width,
          windup: w.sn[i + 5],
          maxWindup: maxW,
          life: w.sn[i + 6],
          maxLife: maxL,
          fired,
        });
      }
    }

    if (Array.isArray(w.stH) && w.stH.length > 0) {
      if (!Array.isArray(world.structures) || world.structures.length === 0) {
        initArenaStructures(world);
      }
      for (let i = 0; i < w.stH.length && i < world.structures.length; i++) {
        const stObj = world.structures[i];
        const nextHp = w.stH[i] ?? 0;
        if (nextHp < stObj.hp) stObj.hitFlashTimer = 0.22;
        stObj.hp = nextHp;
        stObj.destroyed = nextHp <= 0;
      }
    }

    if (Array.isArray(w.nu) && w.nu.length >= 4) {
      if (!Array.isArray(world.neutrals) || world.neutrals.length === 0) {
        initArenaNeutrals(world);
      }
      for (let i = 0; i * 4 + 3 < w.nu.length && i < world.neutrals.length; i++) {
        const camp = world.neutrals[i];
        const nextHp = w.nu[i * 4] ?? 0;
        if (nextHp < camp.hp && nextHp > 0) camp.hitFlashTimer = 0.2;
        camp.hp = nextHp;
        camp.respawnTimer = w.nu[i * 4 + 1] ?? 0;
        camp.aoeWindup = w.nu[i * 4 + 2] ?? 0;
        camp.alive = Boolean(w.nu[i * 4 + 3]);
      }
    }

    if (!staticChanged) return me;

    world.meteorEvent = Array.isArray(w.mt) && w.mt.length >= 4
      ? { x: w.mt[0], y: w.mt[1], timer: w.mt[2], maxTimer: w.mt[3] || 3, r: SKILL_CONFIG.meteorRadius }
      : null;

    const slowChanged = w._slowSeq === undefined || w._slowSeq !== this._lastAppliedSlowSeq;
    if (!slowChanged) return me;
    if (w._slowSeq !== undefined) this._lastAppliedSlowSeq = w._slowSeq;

    world.boostRings = [];
    for (let i = 0; i + 3 < (w.ri?.length || 0); i += 4) {
      world.boostRings.push({ x: w.ri[i], y: w.ri[i + 1], r: w.ri[i + 2], cd: w.ri[i + 3] });
    }
    world.pendingSpawns = [];
    for (let i = 0; i + 2 < (w.pe?.length || 0); i += 3) {
      const rawMeta = w.pe[i + 2] || 0;
      const heroIdx = rawMeta & 0x7f;
      const team = (rawMeta >> 7) & 1;
      world.pendingSpawns.push({ x: w.pe[i], y: w.pe[i + 1], heroIdx, skinIdx: heroIdx, team, timer: 1 });
    }
    if (Array.isArray(w.po) && w.po.length >= 5) {
      world.portals = [
        { id: 0, x: w.po[0], y: w.po[1], r: SKILL_CONFIG.portalR, cd: w.po[4] || 0, color: '#22d3ee' },
        { id: 1, x: w.po[2], y: w.po[3], r: SKILL_CONFIG.portalR, cd: w.po[4] || 0, color: '#f59e0b' },
      ];
    } else {
      world.portals = [];
    }

    if (Array.isArray(w.ob)) {
      world.energyOrbs = [];
      for (let i = 0; i + 2 < w.ob.length; i += 3) {
        const ox = w.ob[i];
        const oy = w.ob[i + 1];
        const kIdx = w.ob[i + 2] || 0;
        const kind = MECHA_PICKUP_KIND_ORDER[kIdx] || 'repair';
        const spec = MECHA_PICKUP_TYPES[kind] || MECHA_PICKUP_TYPES.repair;
        world.energyOrbs.push({
          x: ox,
          y: oy,
          r: ENERGY_ORB_CONFIG.pickupRadius || 34,
          kind,
          color: spec.color,
          accent: spec.accent,
          value: spec.value,
          healHp: spec.healHp,
          cdRefund: spec.cdRefund,
          isDrop: Boolean(spec.isDrop),
          life: spec.isDrop ? 18 : 999,
          maxLife: spec.isDrop ? 18 : 999,
          phase: ((ox * 13 + oy * 7) & 255) * 0.05,
        });
      }
    }

    return me;
  }

  stepGuestPrediction(world, dt, authX, authY, authAngle, ping = 30) {
    const me = world.getLocalSnake();
    if (!me || me.dead) return;
    const pred = this.pred;
    if (!pred.active || Math.hypot(authX - pred.x, authY - pred.y) > 220) {
      pred.active = true;
      pred.x = authX;
      pred.y = authY;
      pred.angle = authAngle;
      me.lastSpeed = 0;
      return;
    }

    const base = world.getBaseSpeedPx();
    const frostFx = getFrostEffect(world, me);
    const maxSpeed = computeSnakeSpeed(me, base, frostFx);
    const throttle = num(me.moveThrottle) ? clamp(me.moveThrottle, 0, 1) : 0;
    const moveSpeed = maxSpeed * throttle;
    const turnRate =
      computeTurnRate(me, base, maxSpeed, frostFx) *
      (CONTROL_TUNING.humanTurnBoost || 1.8);
    const target = num(me.targetAngle) ? me.targetAngle : pred.angle;
    const diff = normalizeAngle(target - pred.angle);
    const maxTurn = turnRate * dt;
    pred.angle = Math.abs(diff) <= maxTurn ? target : normalizeAngle(pred.angle + Math.sign(diff) * maxTurn);

    const minX = HEAD_R + 6;
    const maxX = WORLD_W - HEAD_R - 6;
    const minY = HEAD_R + 6;
    const maxY = WORLD_H - HEAD_R - 6;
    if (throttle > 0.001) {
      pred.x = clamp(pred.x + Math.cos(target) * moveSpeed * dt, minX, maxX);
      pred.y = clamp(pred.y + Math.sin(target) * moveSpeed * dt, minY, maxY);
    }

    const leadSec = Math.min(0.16, ((ping || 30) * 0.5 + (this._lastDelayMs || 35)) / 1000);
    const targetX = throttle > 0.001 ? clamp(authX + Math.cos(target) * moveSpeed * leadSec, minX, maxX) : authX;
    const targetY = throttle > 0.001 ? clamp(authY + Math.sin(target) * moveSpeed * leadSec, minY, maxY) : authY;
    const err = Math.hypot(targetX - pred.x, targetY - pred.y);
    if (err > 180) {
      pred.x = authX;
      pred.y = authY;
      pred.angle = authAngle;
    } else {
      const pull = 1 - Math.exp(-dt * 8);
      pred.x += (targetX - pred.x) * pull;
      pred.y += (targetY - pred.y) * pull;
    }

    me.x = pred.x;
    me.y = pred.y;
    me.angle = pred.angle;
    me.lastSpeed = moveSpeed;
    me.dirX = throttle > 0.001 ? Math.cos(target) : Math.cos(pred.angle);
    me.dirY = throttle > 0.001 ? Math.sin(target) : Math.sin(pred.angle);

    const neckDx = pred.x - authX;
    const neckDy = pred.y - authY;
    if (Math.hypot(neckDx, neckDy) <= 160 && Array.isArray(me.body)) {
      const nSeg = Math.min(6, me.body.length);
      for (let k = 0; k < nSeg; k++) {
        const wgt = 1 - k / nSeg;
        me.body[k].x += neckDx * wgt;
        me.body[k].y += neckDy * wgt;
      }
    }
  }
}
