import { windStride } from '../core/river-weather.js';
import { campAlive } from './snapshot-decode.js';
import { settleFooting, slideStride } from '../core/footing.js';
import {
  ARENA_WILDLIFE,
  CONTROL_TUNING,
  HEAD_R,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { getFrostEffect } from '../engine/skills.js';
import {
  computeMechSpeed,
  computeTurnRate,
  resolveObstacleCollision,
  resolveStructureCollision,
} from '../engine/unit.js';
import {
  lerp,
  lerpAngle,
  lerpFlat,
  num,
} from './codec.js';
import { applySnapshotWorldToSimulation } from './guest-entities.js';

// The wire omits the entire position array while every camp is at
// home. Interpolate both edges of a knockback, never a kill or respawn.
function campPositions(a, b, t, out) {
  if ((!a.nuP && !b.nuP) || t === 1) return b.nuP;
  out.length = Math.max(a.nuP?.length || 0, b.nuP?.length || 0);
  for (let i = 0; i < out.length; i += 2) {
    const home = ARENA_WILDLIFE[i / 2];
    const x = a.nuP?.[i] ?? home.x, y = a.nuP?.[i + 1] ?? home.y;
    const nextX = b.nuP?.[i] ?? home.x, nextY = b.nuP?.[i + 1] ?? home.y;
    const status = i * 2 + 3;
    const moving = campAlive(a.nu?.[status]) && a.nu[status] === b.nu?.[status] &&
      Math.hypot(nextX - x, nextY - y) < 180;
    out[i] = moving ? lerp(x, nextX, t) : nextX;
    out[i + 1] = moving ? lerp(y, nextY, t) : nextY;
  }
  return out;
}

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
    this._mechPool = new Map();
    this._lerpScratch = { h: [], r: [], en: new Map(), d: [], nuP: [] };
    this._prevEnScratch = new Map();
    this._arOutScratch = [];
    this._heightScratch = [];
    this._arrowMatched = new Uint8Array(64);
    this._snOutScratch = [];
    this._statMapScratch = new Map();
    this._pidMechScratch = new Map();
    this.pred = { active: false, x: 0, y: 0, angle: 0, ghostTimer: 0 };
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
    this._mechPool.clear();
    this.pendingRecap = null;
    this._prevEnScratch.clear();
    this._statMapScratch.clear();
    this._pidMechScratch.clear();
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

    const interpMech = (p, q, outFlat) => {
      if (!p || !q || p.masked || q.masked) return q;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      if (dx * dx + dy * dy >= 32400) return { ...q, _spd: 0 };
      const spd = (Math.hypot(dx, dy) / span) * 1000;
      const lx = clampX(lerp(p.x, q.x, t));
      const ly = clampY(lerp(p.y, q.y, t));
      const ex = extT > t ? clampX(lerp(p.x, q.x, extT)) : lx;
      const ey = extT > t ? clampY(lerp(p.y, q.y, extT)) : ly;
      const flat = lerpFlat(p.b, q.b, t, outFlat);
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
        motion: q.motion && p.motion?.action === q.motion.action && p.motion.time >= q.motion.time
          ? { ...q.motion, time: lerp(p.motion.time, q.motion.time, t) } : q.motion,
        x: ex,
        y: ey,
        a: lerpAngle(p.a, q.a, t),
        b: flat,
        _spd: spd,
        _stride: spd > 8 ? Math.atan2(dy, dx) : null,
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
    const heights = this._heightScratch;
    heights.length = 0;
    const used = this._arrowMatched;
    used.fill(0);
    for (let i = 0; i + 3 < arB.length; i += 4) {
      const bx = arB[i];
      const by = arB[i + 1];
      const bang = arB[i + 2];
      const meta = arB[i + 3];
      let matched = -1;
      let closest = 95 * 95 + 1;
      for (let j = 0; j + 3 < arA.length; j += 4) {
        if (used[j / 4] || arA[j + 3] !== meta || Math.abs(normalizeAngle(arA[j + 2] - bang)) > 0.08) continue;
        const dx = bx - arA[j];
        const dy = by - arA[j + 1];
        const distance = dx * dx + dy * dy;
        if (distance < closest) {
          matched = j;
          closest = distance;
        }
      }
      if (matched >= 0) used[matched / 4] = 1;
      const oldHeight = a.world.heights?.[matched / 4];
      const height = b.world.heights?.[i / 4];
      if (height !== undefined) heights.push(oldHeight === undefined ? height : lerp(oldHeight, height, t));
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
      areas: (b.world.areas || []).map((area) => {
        if (area.kind !== 'intercept' && area.kind !== 'dance') return area;
        const prior = a.world.areas?.find((z) => z.kind === area.kind && z.team === area.team && z.life >= area.life);
        return prior ? { ...area, x: lerp(prior.x, area.x, t), y: lerp(prior.y, area.y, t) } : area;
      }),
      streams: (b.world.streams || []).map((stream) => {
        const prior = a.world.streams?.find((s) => s.team === stream.team && s.x1 === stream.x1 &&
          s.y1 === stream.y1 && s.life >= stream.life);
        return prior ? { ...stream, x2: lerp(prior.x2, stream.x2, t), y2: lerp(prior.y2, stream.y2, t) } : stream;
      }),
      nuP: span > 250 ? b.world.nuP : campPositions(a.world, b.world, t, scratch.nuP),
      minions: (b.world.minions || []).map((unit) => {
        const prev = a.world.minions?.find((old) => old.serial === unit.serial);
        if (!prev || span > 250 || prev.team !== unit.team || prev.ranged !== unit.ranged ||
            Math.hypot(unit.x - prev.x, unit.y - prev.y) >= 180) return unit;
        return { ...unit, x: lerp(prev.x, unit.x, t), y: lerp(prev.y, unit.y, t) };
      }),
      h: interpMech(a.world.h, b.world.h, scratch.h),
      r: interpMech(a.world.r, b.world.r, scratch.r),
      en: (b.world.en || []).map((e) => {
        let eOut = scratch.en.get(e.i);
        if (!eOut) {
          eOut = [];
          scratch.en.set(e.i, eOut);
        }
        return interpMech(prevEn.get(e.i), e, eOut);
      }),
      d: decoys,
      ar: arOut,
      heights,
      sn: snOut,
      z: zonesOut,
    };
  }

  applyWorldToSimulation(world, w, opts = {}) {
    return applySnapshotWorldToSimulation(this, world, w, opts);
  }

  stepGuestPrediction(world, dt, authX, authY, authAngle, ping = 30) {
    const me = world.getLocalMech();
    if (!me || me.dead) return;
    const pred = this.pred;
    if (me.dashTimer > 0) {
      pred.active = false;
      return;
    }
    const fromX = me.x;
    const fromY = me.y;
    if (!pred.active || Math.hypot(authX - pred.x, authY - pred.y) > 220) {
      pred.active = true;
      pred.x = authX;
      pred.y = authY;
      pred.angle = authAngle;
      me.lastSpeed = 0;
      me.strideAngle = null;
      return;
    }

    const base = world.getBaseSpeedPx();
    const frostFx = getFrostEffect(world, me);
    const maxSpeed = computeMechSpeed(me, base, frostFx, world);
    const throttle = num(me.moveThrottle) ? clamp(me.moveThrottle, 0, 1) : 0;
    const turnRate =
      computeTurnRate(me, base, maxSpeed, frostFx) *
      (CONTROL_TUNING.humanTurnBoost || 1.8);
    const target = num(me.targetAngle) ? me.targetAngle : pred.angle;
    const moveSpeed = maxSpeed * throttle * windStride(world.weather, me, target);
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

    if (throttle > 0.001) {
      pred.ghostTimer = me.ghostTimer || 0;
      resolveObstacleCollision(pred, world.obstacles);
      if (world.structures) resolveStructureCollision(pred, world.structures);
    }

    slideStride(world, me, fromX, fromY, pred);
    me.x = pred.x;
    me.y = pred.y;
    settleFooting(world, me);
    pred.x = me.x;
    pred.y = me.y;
    me.angle = pred.angle;
    me.lastSpeed = dt > 0 ? Math.min(moveSpeed, Math.hypot(me.x - fromX, me.y - fromY) / dt) : 0;
    me.strideAngle = me.lastSpeed > 8 ? Math.atan2(me.y - fromY, me.x - fromX) : null;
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
