import { settleFooting, slideStride } from '../core/footing.js';
import { minionHealth } from '../engine/minions.js';
import {
  attackColor,
  CONTROL_TUNING,
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  ARENA_PORTALS,
  ENEMY_SKILL_MAP,
  HEAD_R,
  HERO_ROSTER,
  MINION_STRIKE_SECONDS,
  SKILL_CONFIG,
  MECH_BASE_SPEED,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
  getHeroMaxHp,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { skinFromPalette, teamPalette } from '../core/roster.js';
import { announceClosingPhase, initArenaNeutrals, initArenaStructures, showWildReward, syncLockWarning, updateStructureCue } from '../engine/objectives.js';
import { checkLocalTierPopup } from '../engine/progression.js';
import { getFrostEffect } from '../engine/skills.js';
import {
  computeMechSpeed,
  computeTurnRate,
  createMech,
  resolveObstacleCollision,
  resolveStructureCollision,
} from '../engine/unit.js';
import {
  applyTimers,
  TOWER_TANKING,
  TOWER_WAVE,
  TOWER_SHOT_DUE,
  codeToStyle,
  lerp,
  lerpAngle,
  lerpFlat,
  num,
  syncPointArray,
} from './codec.js';

const ARROW_STYLE_COLORS = Object.freeze({
  arrow: '#84cc16',
  scute: '#ffc969',
  claw: '#ff8054',
  fireball: '#f97316',
  javelin: '#3b82f6',
});

function applyMotion(mech, motion) {
  // Clear stale cues even when an idle or death packet has no extension.
  mech.motionSynced = true;
  mech.attackAnimTimer = motion?.action === 'attack' ? motion.time : 0;
  mech.attackAimAngle = motion?.action === 'attack' ? motion.aim : mech.angle;
  mech.castAimAngle = motion?.action === 'cast' ? motion.aim ?? null : null;
  mech.castAnimTimer = motion?.action === 'cast' ? motion.time : 0;
  const kit = HERO_ROSTER[mech.heroIdx]?.skills;
  const dash = motion?.action === 'dash' && (kit?.[motion.landing?.slot] || kit?.find(s => s.dashDist));
  mech.dashMaxTimer = dash ? dash.dashDur : 0;
  mech.dashTimer = dash ? Math.min(motion.time, mech.dashMaxTimer) : 0;
  mech.dashWallPass = !!dash?.wallPass;
  mech.overfly = !!dash?.overfly;
  mech.shortGlide = !!motion?.short;
  mech.landing = dash && motion.landing ? { ...motion.landing, skill: dash } : null;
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
    this._lerpScratch = { h: [], r: [], en: new Map(), d: [] };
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
      // Pair once with the closest prior bolt. A shot disappearing from
      // the middle of a volley must not donate its height to its neighbour.
      let matched = -1, closest = 95 * 95 + 1;
      for (let j = 0; j + 3 < arA.length; j += 4) {
        if (used[j / 4] || arA[j + 3] !== meta || Math.abs(normalizeAngle(arA[j + 2] - bang)) > .08) continue;
        const dx = bx - arA[j], dy = by - arA[j + 1];
        const distance = dx * dx + dy * dy;
        if (distance < closest) {
          matched = j;
          closest = distance;
        }
      }
      if (matched >= 0) used[matched / 4] = 1;
      const oldHeight = a.world.heights?.[matched / 4], height = b.world.heights?.[i / 4];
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
      areas: (b.world.areas || []).map(area => {
        if (area.kind !== 'intercept' && area.kind !== 'dance') return area;
        const prior = a.world.areas?.find(z => z.kind === area.kind && z.team === area.team && z.life >= area.life);
        return prior ? { ...area, x: lerp(prior.x, area.x, t), y: lerp(prior.y, area.y, t) } : area;
      }),
      streams: (b.world.streams || []).map(stream => {
        const prior = a.world.streams?.find(s => s.team === stream.team && s.x1 === stream.x1 &&
          s.y1 === stream.y1 && s.life >= stream.life);
        return prior ? { ...stream, x2: lerp(prior.x2, stream.x2, t), y2: lerp(prior.y2, stream.y2, t) } : stream;
      }),
      minions: (b.world.minions || []).map(unit => {
        const prev = a.world.minions?.find(old => old.serial === unit.serial);
        return prev ? { ...unit, x: lerp(prev.x, unit.x, t), y: lerp(prev.y, unit.y, t) } : unit;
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

  _acquireMech(id, opts) {
    let sn = this._mechPool.get(id);
    if (!sn) {
      sn = createMech({ id, ...opts });
      this._mechPool.set(id, sn);
    }
    return sn;
  }

  applyWorldToSimulation(world, w, {
    localId = 1,
    getPlayerProfile = null,
    playerName = null,
    localAimAngle = null,
    localMoveThrottle = null,
    dt = 0.04,
  } = {}) {
    const raw = w._raw || w;
    const staticChanged = raw !== this._lastAppliedRaw;
    this._lastAppliedRaw = raw;
    const decayDt = num(dt) && dt > 0 ? Math.min(0.25, dt) : 0.04;
    const modCount = CORE_MODULES?.length || 3;
    const resolveMod = (profMod, wireMod) => {
      const rawMod = Number.isInteger(wireMod) ? wireMod : profMod;
      return Number.isInteger(rawMod) && rawMod >= 0 && rawMod < modCount ? rawMod : 0;
    };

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
    const localCoreMod = resolveMod(localProf?.coreMod, r.cm);
    const myId = `player_${localId}`;
    const hadLocal = this._mechPool.has(myId);
    const me = this._acquireMech(myId, {
      kind: 'local',
      playerId: localId,
      name: playerName ? playerName(localId) : '你',
      team: Number.isInteger(r.tm) ? r.tm : TEAM_RED,
      heroIdx: localHeroIdx,
      coreMod: localCoreMod,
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
    me.coreMod = localCoreMod;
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
    const prevWing = me.blueBuffTimer || 0;
    const prevStride = me.redBuffTimer || 0;
    applyTimers(me, r.t);
    applyMotion(me, r.motion);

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
    if (me.dead && !r.dead) {
      me.deathReason = '';
      me.respawnMaxTimer = 0;
    }
    me.dead = Boolean(r.dead);
    me.respawnTimer = me.dead ? (r.rt || 0) : 0;
    if (me.dead) me.respawnMaxTimer = Math.max(me.respawnMaxTimer || 0, me.respawnTimer || .5);
    me.voltStunTimer = r.st || 0;
    me.streak = r.cb || 0;
    me.maxHp = getHeroMaxHp(localHeroIdx, me.netLen, localCoreMod);
    const prevMeHp = me.hp;
    me.hp = me.dead ? 0 : Math.round((me.maxHp * clamp(r.en ?? 100, 0, 100)) / 100);
    if (Number.isFinite(prevMeHp) && me.hp < prevMeHp && me.hp > 0) {
      me.hitFlashTimer = 0.24;
      me.combatDelay = Math.max(me.combatDelay || 0, 2.5);
    } else if (r.ex) {
      me.combatDelay = Math.max(me.combatDelay || 0, 2.0);
    } else if ((me.combatDelay || 0) > 0) {
      me.combatDelay = Math.max(0, me.combatDelay - decayDt);
    }
    if ((me.hitFlashTimer || 0) > 0) me.hitFlashTimer = Math.max(0, me.hitFlashTimer - decayDt);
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
    world.localMechId = myId;
    if (staticChanged) checkLocalTierPopup(hadLocal ? world : null, me);
    if (w.od && !world.overdrivePhaseActive && hadLocal) announceClosingPhase(world);
    world.overdrivePhaseActive = Boolean(w.od);
    world.minions = (w.minions || []).map(unit => ({
      ...unit, kind: 'minion', alive: true, maxHp: minionHealth(unit.ranged),
      r: unit.ranged ? 15 : 19, flash: (unit.strike || 0) * MINION_STRIKE_SECONDS / 15,
    }));
    if (world.duelStats?.[localId]) {
      world.duelStats[localId].deaths = me.deaths;
    }
    const meHst = world.getHeroStat?.(me.team, localHeroIdx) || world.heroStats?.[localHeroIdx];
    if (meHst) {
      meHst.kills = me.kills;
      meHst.deaths = me.deaths;
    }
    applyLiveStats(me, 1);

    const h = w.h;
    const hostProf = getPlayerProfile ? getPlayerProfile(0) : null;
    const hostHeroIdx = hostProf?.color ?? h.rm ?? DEFAULT_HERO_IDX;
    const hostCoreMod = resolveMod(hostProf?.coreMod, h.cm);
    const hostMech = this._acquireMech('player_0', {
      kind: 'remote',
      playerId: 0,
      name: playerName ? playerName(0) : '房主',
      team: Number.isInteger(h.tm) ? h.tm : TEAM_BLUE,
      heroIdx: hostHeroIdx,
      coreMod: hostCoreMod,
      x: h.x,
      y: h.y,
      angle: h.a,
    });
    hostMech.kind = 'remote';
    hostMech.playerId = 0;
    hostMech.name = playerName ? playerName(0) : hostMech.name;
    hostMech.heroIdx = hostHeroIdx;
    hostMech.coreMod = hostCoreMod;
    hostMech.skin = skinFromPalette(HERO_ROSTER[hostHeroIdx] || DEFAULT_HERO_SKIN);
    hostMech.ownSkill = HERO_ROSTER[hostHeroIdx]?.skill || 'frost';
    hostMech.team = Number.isInteger(h.tm) ? h.tm : TEAM_BLUE;
    hostMech.x = h.x;
    hostMech.y = h.y;
    hostMech.angle = h.a;
    hostMech.dirX = Math.cos(h.a);
    hostMech.dirY = Math.sin(h.a);
    syncPointArray(hostMech.body, h.b);
    hostMech.netLen = Math.max(hostMech.body.length + 1, (h.len || hostMech.body.length) + 1);
    hostMech.powerLen = hostMech.netLen;
    hostMech.kills = h.k || 0;
    hostMech.deaths = h.d || 0;
    hostMech.dead = Boolean(h.dead);
    hostMech.respawnTimer = hostMech.dead ? (h.rt || 0) : 0;
    hostMech.aiAuto = Boolean(h.ai);
    hostMech.strideAngle = h._stride ?? null;
    hostMech.lastSpeed = num(h._spd) ? h._spd : 0;
    hostMech.voltStunTimer = h.st || 0;
    hostMech.streak = h.cb || 0;
    hostMech.maxHp = getHeroMaxHp(hostHeroIdx, hostMech.netLen, hostCoreMod);
    const prevHostHp = hostMech.hp;
    hostMech.hp = hostMech.dead ? 0 : Math.round((hostMech.maxHp * clamp(h.en ?? 100, 0, 100)) / 100);
    if (Number.isFinite(prevHostHp) && hostMech.hp < prevHostHp && hostMech.hp > 0) {
      hostMech.hitFlashTimer = 0.24;
      hostMech.combatDelay = Math.max(hostMech.combatDelay || 0, 2.5);
    } else if (h.ex) {
      hostMech.combatDelay = Math.max(hostMech.combatDelay || 0, 2.0);
    } else if ((hostMech.combatDelay || 0) > 0) {
      hostMech.combatDelay = Math.max(0, hostMech.combatDelay - decayDt);
    }
    if ((hostMech.hitFlashTimer || 0) > 0) hostMech.hitFlashTimer = Math.max(0, hostMech.hitFlashTimer - decayDt);
    applyTimers(hostMech, h.t);
    applyMotion(hostMech, h.motion);
    const hostHst = world.getHeroStat?.(hostMech.team, hostHeroIdx) || world.heroStats?.[hostHeroIdx];
    if (hostHst) {
      hostHst.kills = hostMech.kills;
      hostHst.deaths = hostMech.deaths;
    }
    applyLiveStats(hostMech, 0);

    const nextMechs = [me, hostMech];
    const keepPoolIds = new Set([myId, 'player_0']);

    for (const e of w.en || []) {
      const isRemoteHuman = Number.isInteger(e.p) && e.p > 0;
      const eid = isRemoteHuman ? `player_${e.p}` : `bot_${e.i}`;
      keepPoolIds.add(eid);
      const rProf = isRemoteHuman && getPlayerProfile ? getPlayerProfile(e.p) : null;
      const hIdx = rProf?.color ?? (e.s % HERO_ROSTER.length);
      const eCoreMod = isRemoteHuman ? resolveMod(rProf?.coreMod, e.cm) : 0;
      const heroMeta = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
      const en = this._acquireMech(eid, {
        kind: isRemoteHuman ? 'remote' : 'bot',
        playerId: isRemoteHuman ? e.p : -1,
        name: isRemoteHuman && playerName ? playerName(e.p) : heroMeta.name,
        team: Number.isInteger(e.tm) ? e.tm : TEAM_RED,
        heroIdx: hIdx,
        coreMod: eCoreMod,
        x: e.x,
        y: e.y,
        angle: e.a,
      });
      en.kind = isRemoteHuman ? 'remote' : 'bot';
      en.playerId = isRemoteHuman ? e.p : -1;
      en.heroIdx = hIdx;
      en.coreMod = eCoreMod;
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
      en.strideAngle = e._stride ?? null;
      en.lastSpeed = num(e._spd) ? e._spd : (isRemoteHuman ? 0 : MECH_BASE_SPEED);
      en.netLen = Math.max(en.body.length + 1, (e.len ?? en.body.length) + 1);
      en.powerLen = en.netLen;
      en.maxHp = getHeroMaxHp(hIdx, en.netLen, eCoreMod);
      const prevEnHp = en.hp;
      en.hp = en.dead ? 0 : Math.round((en.maxHp * clamp(e.hp ?? 100, 0, 100)) / 100);
      if (Number.isFinite(prevEnHp) && en.hp < prevEnHp && en.hp > 0) {
        en.hitFlashTimer = 0.24;
        en.combatDelay = Math.max(en.combatDelay || 0, 2.5);
      } else if ((en.combatDelay || 0) > 0) {
        en.combatDelay = Math.max(0, en.combatDelay - decayDt);
      }
      if ((en.hitFlashTimer || 0) > 0) en.hitFlashTimer = Math.max(0, en.hitFlashTimer - decayDt);
      en.abilityWindup = e.w || 0;
      en.abilityCooldown = e.ac || 0;
      en.voltStunTimer = e.st || 0;
      applyTimers(en, e.t);
      applyMotion(en, e.motion);
      const enHst = world.getHeroStat?.(en.team, hIdx) || world.heroStats?.[hIdx];
      if (enHst) {
        enHst.kills = Math.max(enHst.kills || 0, en.kills);
        enHst.deaths = Math.max(enHst.deaths || 0, en.deaths);
      }
      applyLiveStats(en, 2 + e.i);
      nextMechs.push(en);
    }

    if (this._mechPool.size > nextMechs.length + 4) {
      for (const id of this._mechPool.keys()) {
        if (!keepPoolIds.has(id)) this._mechPool.delete(id);
      }
    }
    world.mechs = nextMechs;
    // The line between two legal positions can cut the inside of a turn.
    // Correct only the displayed actors. Keep the wire samples untouched.
    for (const actor of nextMechs) settleFooting(world, actor);

    const mechByPid = this._pidMechScratch;
    mechByPid.clear();
    for (let i = 0; i < nextMechs.length; i++) {
      const sn = nextMechs[i];
      if (sn.playerId >= 0) mechByPid.set(sn.playerId, sn);
    }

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

    world.streams = w.streams || [];
    world.dives = w.dives || [];
    world.zones = w.areas || [];
    world.barrageArrows = [];
    if (Array.isArray(w.ar)) {
      for (let i = 0; i + 3 < w.ar.length; i += 4) {
        const meta = w.ar[i + 3];
        const oi = meta & 0x0f;
        const arTeam = (meta >> 4) & 1;
        const style = codeToStyle((meta >> 5) & 7);
        const caster = oi < 15 ? mechByPid.get(oi) : null;
        const beast = HERO_ROSTER[((meta >> 8) & 31) - 1];
        const empowered = Boolean(meta & 8192), spellblade = Boolean(meta & 16384);
        const color = beast && attackColor(beast, empowered, spellblade);
        world.barrageArrows.push({
          x: w.ar[i],
          y: w.ar[i + 1],
          angle: w.ar[i + 2],
          height: w.heights?.[i / 4],
          ownerIdx: oi,
          ownerTeam: arTeam,
          style,
          isBasicAttack: Boolean(beast), aaHero: beast?.skill, aaHeroIdx: beast?.idx, empowered, spellblade,
          color: color || ARROW_STYLE_COLORS[style] || caster?.skin?.main || teamPalette(arTeam, me.team).color,
          owner: oi === localId ? myId : oi === 0 ? 'player_0' : 'ai',
        });
      }
    }

    world.sniperBeams = [];
    if (Array.isArray(w.sn)) {
      const maxW = SKILL_CONFIG.sniperWindup;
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
        updateStructureCue(stObj, nextHp < stObj.hp, decayDt);
        stObj.hp = nextHp;
        stObj.destroyed = nextHp <= 0;
        stObj.targetHeatStacks = 0;
        stObj.tankActive = false;
        stObj.shotDue = false;
        if (stObj.kind === 'turret') stObj.waveActive = false;
        stObj.lockedTargetId = null;
      }
      if (Array.isArray(w.stM) && w.stM.length >= 5) {
        for (let i = 0; i + 4 < w.stM.length; i += 5) {
          const sIdx = w.stM[i];
          const stObj = world.structures[sIdx];
          if (!stObj || stObj.destroyed) continue;
          const heat = w.stM[i + 1] || 0;
          stObj.targetHeatStacks = heat & 15;
          stObj.tankActive = (heat & TOWER_TANKING) !== 0;
          stObj.shotDue = (heat & TOWER_SHOT_DUE) !== 0;
          if (stObj.kind === 'turret') stObj.waveActive = (heat & TOWER_WAVE) !== 0;
          const lockTag = w.stM[i + 2];
          if (lockTag < 255) {
            stObj.lockedTargetId = lockTag === 253 ? 'wave_tanking'
              : lockTag < 254 ? `player_${lockTag}` : 'ally_tanking';
            stObj.lockX = w.stM[i + 3] || 0;
            stObj.lockY = w.stM[i + 4] || 0;
          }
        }
      }
      syncLockWarning(world);
    }

    if (Array.isArray(w.nu) && w.nu.length >= 4) {
      if (!Array.isArray(world.neutrals) || world.neutrals.length === 0) {
        initArenaNeutrals(world);
      }
      for (let i = 0; i * 4 + 3 < w.nu.length && i < world.neutrals.length; i++) {
        const camp = world.neutrals[i];
        const nextHp = w.nu[i * 4] ?? 0;
        if (nextHp < camp.hp && nextHp > 0) camp.hitFlashTimer = 0.2;
        else if ((camp.hitFlashTimer || 0) > 0) camp.hitFlashTimer = Math.max(0, camp.hitFlashTimer - decayDt);
        camp.hp = nextHp;
        camp.respawnTimer = w.nu[i * 4 + 1] ?? 0;
        camp.aoeWindup = w.nu[i * 4 + 2] ?? 0;
        const status = w.nu[i * 4 + 3];
        camp.alive = status === 1;
        camp.dropTime = status > 1 ? (status - 1) / 10 : 0;
      }
    }

    if (!staticChanged) return me;

    // Reward at the hunter, including a ranged last hit. Ignore joins
    // and interpolation. The contested fang has its own public event.
    if (hadLocal && !me.dead && (me.blueBuffTimer > prevWing || me.redBuffTimer > prevStride)) {
      showWildReward(world, me, me.blueBuffTimer > prevWing);
    }

    const slowChanged = w._slowSeq === undefined || w._slowSeq !== this._lastAppliedSlowSeq;
    if (!slowChanged) return me;
    if (w._slowSeq !== undefined) this._lastAppliedSlowSeq = w._slowSeq;

    world.pendingSpawns = [];
    for (let i = 0; i + 2 < (w.pe?.length || 0); i += 3) {
      const rawMeta = w.pe[i + 2] || 0;
      const heroIdx = rawMeta & 0x7f;
      const team = (rawMeta >> 7) & 1;
      world.pendingSpawns.push({ x: w.pe[i], y: w.pe[i + 1], heroIdx, skinIdx: heroIdx, team, timer: 1 });
    }
    if (Array.isArray(w.po) && w.po.length >= 5) {
      world.portals = ARENA_PORTALS.map((site, i) => ({
        ...site, x: w.po[2 * i], y: w.po[2 * i + 1], cd: w.po[4] || 0,
      }));
    } else {
      world.portals = [];
    }

    return me;
  }

  stepGuestPrediction(world, dt, authX, authY, authAngle, ping = 30) {
    const me = world.getLocalMech();
    if (!me || me.dead) return;
    const pred = this.pred;
    if (me.dashTimer > 0) {
      pred.active = false;
      return;
    }
    // Start from the positions restored above, including sub-pixel
    // adjustments at contact, never from the prior predicted lead.
    const fromX = me.x, fromY = me.y;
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
    // A held input into a defender is not a running animation.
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
