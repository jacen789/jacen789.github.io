import { visibleTrail, visibleZone } from '../core/observations.js';
import { pilotBeat } from '../core/pilot-impact.js';
import { CUE_STYLES, visibleCue } from '../core/field-cues.js';
import { ENRAGED_BOSS, STAT_STRIDE } from './snapshot-decode.js';
import { submergedEmber } from '../core/valley.js';
import { visibleCastTime } from '../core/beast-motion.js';
import {
  CORE_MODULES,
  MAX_ARENA_MECHS,
  MINION_STRIKE_SECONDS,
  SKILL_CONFIG,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { threatens } from '../core/observations.js';
import { observedGrowth } from '../core/reeds.js';
import { hasSteam } from '../core/world-reactions.js';
import { isBrushExposed, seesOffering, hiddenInAir } from '../core/team-sight.js';
import { hasSiegeWave, isTankingTower, lockHeat, towerShotDue } from '../core/siege.js';
import { clamp } from '../core/math.js';
import { projectileHeight } from '../core/valley.js';
import { getMechLength } from '../engine/unit.js';
import {
  TOWER_TANKING,
  TOWER_WAVE,
  TOWER_SHOT_DUE,
  r2,
  rnd,
  sampleBodyFlat,
  arrowMeta,
  timersOf,
  flatPoints,
} from './codec.js';

const r4 = v => Math.round((v || 0) * 10000) / 10000;

export function computeNetTier(world, { ping = 35, jitterMs = 8, bufferedAmount = 0 } = {}) {
  const humans = (world?.mechs || []).filter((s) => s.kind !== 'bot');
  const len = humans.reduce((acc, s) => acc + (s.body?.length || 4), 0);
  if (ping > 130 || jitterMs > 35 || bufferedAmount >= 6144) {
    return { tier: 2, hz: 15, interval: 1 / 15, viewRadius: 1050, stride: len > 110 ? 4 : 3, slowEvery: 5 };
  }
  if (ping > 65 || jitterMs > 18 || bufferedAmount >= 2560) {
    return { tier: 1, hz: 20, interval: 1 / 20, viewRadius: 1180, stride: len > 90 ? 3 : 2, slowEvery: 4 };
  }
  return { tier: 0, hz: 25, interval: 1 / 25, viewRadius: 1350, stride: len > 40 ? 2 : 1, slowEvery: 4 };
}

function parseBotNumericId(mechId, fallbackIdx) {
  const digits = String(mechId || '').replace(/\D+/g, '');
  const n = digits ? parseInt(digits, 10) : 0;
  return n > 0 ? (n & 0xffff) : ((fallbackIdx + 1) & 0xffff);
}

// Match the labels on the host. A zero also tells the guest that a
// building is gone, so rounding a surviving fraction down opens a lane.
function displayedHp(unit) {
  if (unit.dead || unit.destroyed || unit.alive === false) return 0;
  return Math.max(0, Math.ceil(unit.hp ?? unit.maxHp ?? 0));
}

function encodeMinions(world, viewer) {
  return (world.minions || []).filter(u => u.alive &&
    (!viewer || viewer.team === u.team || !hiddenInAir(world, u, viewer.team))).map(u => ({
    serial: u.serial, team: u.team, ranged: u.ranged, hp: u.hp, x: rnd(u.x), y: rnd(u.y),
    moving: u.lastSpeed > 0,
    ...(u.flash > 0 ? { hitX: rnd(u.hitX), hitY: rnd(u.hitY),
      strike: Math.ceil(15 * u.flash / MINION_STRIKE_SECONDS) } : {}),
  }));
}

// A live boss can be strengthened independently of its neighbour. Pack a
// fallen boss’s remaining drop time in the same byte on all snapshots.
function encodeCamps(world) {
  return (world.neutrals || []).flatMap(n => [
    displayedHp(n), Math.ceil(n.respawnTimer || 0), r2(n.aoeWindup || 0),
    n.alive ? (n.overdrive ? ENRAGED_BOSS : 1) : n.dropTime > 0 ? 1 + Math.ceil(n.dropTime * 10) : 0,
  ]);
}

// The locked point belongs to a public attack, not a live player. Never
// send a hunter id or the position of a hero that has entered cover.
function encodeHunts(world) {
  return (world.neutrals || []).map(camp => {
    if (!camp.alive) return null;
    if (camp.pushTime > 0) return { phase: 'push' };
    if (camp.strike) {
      const { x, y, remaining } = camp.strike;
      // Round a partial tick up so a visitor never sees an early hit.
      // Compare in seconds: .56 * 100 is just above 56, and a 57-tick
      // opening feather would invalidate the whole snapshot.
      const ticks = Math.round(remaining * 100);
      const extra = ticks / 100 < remaining ? 1 : 0;
      return { phase: 'strike', x: rnd(x), y: rnd(y), remaining: (ticks + extra) / 100 };
    }
    if (camp.aoeFlashTimer > 0) return { phase: 'shock' };
    if (camp.chasing) return { phase: 'chase' };
    if (camp.aggroTargetId != null) return { phase: 'alert' };
    return camp.habit ? { phase: camp.habit } : null;
  });
}

// A squad can hear an animal it sees. Never confirm that an unseen
// guard is peaceful via a response flag in the shared broadcast.
function observedHunts(world, hunts, viewer) {
  if (!viewer) return hunts;
  let visible;
  for (let i = 0; i < hunts.length; ++i) {
    const phase = hunts[i]?.phase;
    if (phase !== 'calm' && phase !== 'listen') continue;
    if (world.hasSight?.(viewer.team, world.neutrals[i]) !== false) continue;
    visible ??= hunts.slice();
    visible[i] = null;
  }
  return visible ?? hunts;
}

function encodeCampPositions(world) {
  const camps = world.neutrals || [];
  const moved = camps.some(n => {
    const hx = Number.isFinite(n.homeX) ? n.homeX : n.x;
    const hy = Number.isFinite(n.homeY) ? n.homeY : n.y;
    return Math.hypot((n.x ?? 0) - hx, (n.y ?? 0) - hy) >= 1;
  });
  return moved ? camps.flatMap(n => [rnd(clamp(n.x, 0, WORLD_W)), rnd(clamp(n.y, 0, WORLD_H))]) : undefined;
}

function encodeStructMeta(world) {
  const structs = world.structures;
  const out = [];
  for (let i = 0; i < (structs?.length || 0); i++) {
    const s = structs[i];
    if (!s || s.destroyed) continue;
    const heat = lockHeat(s);
    const locked = s.lockedTargetId;
    const tank = isTankingTower(world, s) ? TOWER_TANKING : 0;
    const wave = s.kind === 'turret' && hasSiegeWave(world, s) ? TOWER_WAVE : 0;
    if (heat <= 0 && !locked && !tank && !wave) continue;
    let lockTag = 255, shot = 0;
    if (locked) {
      // The host calls a guest remote_N. Every guest calls itself player_N.
      // An AI substitute can retain the old ID, so read the actual occupant.
      const target = world.getMechById?.(locked);
      const pid = target?.playerId;
      if (towerShotDue(s, target, world.stepSeconds)) shot = TOWER_SHOT_DUE;
      lockTag = Number.isInteger(pid) && pid >= 0 && pid < MAX_ARENA_MECHS
        ? pid : String(locked).startsWith('wave_') ? 253 : 254;
    }
    out.push(i, clamp(heat, 0, 15) | tank | wave | shot, lockTag, rnd(s.lockX), rnd(s.lockY));
  }
  return out;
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
  const ar = (world.barrageArrows || []).slice(-64).flatMap((a) => {
    const packedMeta = arrowMeta(a);
    return [rnd(a.x), rnd(a.y), r2(a.angle), packedMeta];
  });
  const sn = (world.swoops || []).slice(-6).flatMap((b) => {
    const widthVal = clamp(Math.round(b.width || SKILL_CONFIG.sniperWidth || 16), 1, 63);
    const packedMeta = (b.fired ? 1 : 0) | (((b.ownerTeam ?? 1) & 1) << 1) | ((widthVal & 0x3f) << 2);
    return [rnd(b.x1), rnd(b.y1), rnd(b.x2), rnd(b.y2), b.ownerIdx ?? 1, r2(b.windup), r2(b.life), packedMeta];
  });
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
  const stH = (world.structures || []).map(displayedHp);
  const stM = encodeStructMeta(world);
  const nu = encodeCamps(world);
  const nuP = encodeCampPositions(world);
  return { stride, includeSlow, getBody, getTimers, pending, portals, ar, sn, decoys, stH, stM, nu, nuP, hunts: encodeHunts(world), minions: encodeMinions(world) };
}

// Only send a motion while one is active. A dash carries its real landing
// so a spectator joining mid-flight need not have received the takeoff.
function motionOf(m) {
  if (m.dead) return;
  if (m.dashTimer > 0) {
    const motion = { action: 'dash', time: Math.max(.01, r2(m.dashTimer)) };
    if (m.landing) {
      const { x, y, radius, charged, skill } = m.landing;
      motion.landing = { x: rnd(clamp(x, 0, WORLD_W)), y: rnd(clamp(y, 0, WORLD_H)), radius, charged: !!charged };
      if (skill?.aim) motion.landing.slot = skill.slot;
    }
    if (m.shortGlide) motion.short = true;
    return motion;
  }
  if (visibleCastTime(m) > 0) {
    const motion = { action: 'cast', time: Math.max(.01, r2(m.castAnimTimer)) };
    if (Number.isFinite(m.castAimAngle)) motion.aim = r4(m.castAimAngle);
    return motion;
  }
  if (m.attackAnimTimer > 0) return { action: 'attack', time: Math.max(.01, r2(m.attackAnimTimer)), aim: r4(m.attackAimAngle) };
}

// A screen can hide a body while its centre is outside a guest's sight.
// Never let interpolation or a rounded zone edge reveal that position.
function maskBody(data) {
  data.masked = true;
  data.x = data.y = data.a = 0;
  data.b = [];
  data.motion = undefined;
}

function maskCamps(world, team, out, screened) {
  let copied = false;
  for (let i = 0; i < world.neutrals?.length; i++) {
    const n = world.neutrals[i];
    if (!n.alive) continue;
    const reacting = n.reactingUntil > world.simTime || n.habit === 'scatter' || n.intrusionUntil > world.simTime;
    // A travelling flock can indirectly disclose an unseen spell.
    // Keep actual incoming attack warnings, never the route to fruit.
    const travelling = (n.hasYoung || n.parentId) && !(n.strike && threatens(world, team, n.strike));
    if (!(screened && hiddenInAir(world, n, team)) &&
        !((reacting || travelling) && world.hasSight?.(team, n) === false)) continue;
    // Make the first edit on private copies, never on shared broadcast data.
    if (!copied) {
      out.nuP = out.nuP ? out.nuP.slice() : world.neutrals.flatMap(c => [rnd(c.x), rnd(c.y)]);
      out.hunts = out.hunts.slice();
      copied = true;
    }
    out.nuP[2 * i] = out.nuP[2 * i + 1] = 0;
    out.hunts[i] = null;
  }
}

export function encodeWorldSnapshot(world, opts = {}, targetPlayerId = 1) {
  const shared = opts.sharedCtx && opts.sharedCtx.stride === (opts.allowStride ? Math.max(1, opts.stride || 1) : 1)
    && opts.sharedCtx.includeSlow === (opts.includeSlow !== undefined ? Boolean(opts.includeSlow) : true)
    ? opts.sharedCtx
    : null;
  const hostMech = world.getHumanMech(0) || world.getLocalMech();
  const rival = world.getHumanMech(targetPlayerId);
  const screened = rival && hasSteam(world);
  const ownerCode = (ownerId) => {
    if (hostMech && ownerId === hostMech.id) return 'h';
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

  let hVisible = Boolean(hostMech);
  if (hostMech && opts.cullHostBody && rival) {
    const dHead = Math.hypot(hostMech.x - rx, hostMech.y - ry);
    if (dHead > viewR + 450) {
      hVisible = false;
      for (let i = 0; i < hostMech.body.length; i += 6) {
        if (Math.hypot(hostMech.body[i].x - rx, hostMech.body[i].y - ry) <= viewR + 120) {
          hVisible = true;
          break;
        }
      }
    }
  }

  const [hb, hOrig, hStride] = hostMech && hVisible ? getBodySample(hostMech) : [[], 0, 1];
  const [rb, rOrig, rStride] = rival ? getBodySample(rival) : [[], 0, 1];

  const statsOf = (s) => {
    if (!s) return new Array(STAT_STRIDE - 1).fill(0);
    const dst = s.playerId >= 0 ? world.duelStats?.[s.playerId] : null;
    const hst = s.kind === 'bot' ? (world.getHeroStat?.(s.team, s.heroIdx) || world.heroStats?.[s.heroIdx]) : null;
    const as = Math.min(255, Math.max(0, Math.round(dst?.assists ?? hst?.assists ?? s.assists ?? 0)));
    const dm = Math.min(65535, Math.max(0, Math.round(dst?.damageDealt ?? hst?.damageDealt ?? s.damageDealt ?? 0)));
    const hl = Math.min(65535, Math.max(0, Math.round(dst?.healingDone ?? hst?.healingDone ?? s.healingDone ?? 0)));
    const ally = Math.min(hl, Math.max(0, Math.round(s.allyHealing ?? hst?.allyHealing ?? 0)));
    const siege = Math.min(dm, Math.max(0, Math.round(s.siegeDamage || 0)));
    const wild = Math.min(dm - siege, Math.max(0, Math.round(s.wildDamage || 0)));
    const guard = Math.min(65535, Math.max(0, Math.round(s.mitigatedDamage ?? hst?.mitigatedDamage ?? 0)));
    return [as, dm, hl, ally, siege, wild, Math.min(255, s.bossClaims || 0), Math.min(255, s.fangClaims || 0), guard];
  };
  const modCount = CORE_MODULES?.length || 3;
  const cleanMod = (v) => (Number.isInteger(v) && v >= 0 && v < modCount ? v : 0);

  const encodeHuman = (s, flatBody, origLen, bStride, visible) => {
    if (!s) {
      return { x: 0, y: 0, a: 0, b: [], t: 0, hp: 100, d: 0, cd: 0, cd1: 0, cd2: 0, rc: 0, tm: 1, ai: false, dead: false, rt: 0, k: 0, st: 0, cb: 0, rm: 0, cm: 0 };
    }
    const st = s.playerId >= 0 ? world.duelStats?.[s.playerId] : null;
    const isAi = Boolean(s.id === world.localMechId ? world.aiEnabled : s.aiAuto);
    const effLen = Math.max(0, getMechLength(s) - 1);
    return {
      x: rnd(s.x),
      y: rnd(s.y),
      a: r4(s.angle),
      b: flatBody,
      xpRemainder: s.xpRemainder || 0,
      _origLen: visible && flatBody.length > 0 ? Math.max(origLen, effLen) : effLen,
      _stride: bStride,
      t: shared ? shared.getTimers(s) : timersOf(s),
      hp: displayedHp(s),
      ex: isBrushExposed(s),
      masked: false,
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
      cb: s.id === world.localMechId ? (world.comboCount || 0) : (st?.comboCount || s.streak || 0),
      rm: s.heroIdx ?? 0,
      cm: cleanMod(s.coreMod),
    };
  };

  const hObj = encodeHuman(hostMech, hb, hOrig, hStride, hVisible);
  const rObj = encodeHuman(rival, rb, rOrig, rStride, true);
  if (hostMech) hObj.motion = motionOf(hostMech);
  if (rival) {
    rObj.motion = motionOf(rival);
    rObj.beat = pilotBeat(world, rival);
  }
  if (screened && hostMech && !hostMech.dead && hostMech.team !== rival.team &&
      hiddenInAir(world, hostMech, rival.team)) maskBody(hObj);

  const others = world.mechs.filter((s) => s !== hostMech && s !== rival);
  const stTable = [];
  if (includeSlow) {
    stTable.push(0, ...statsOf(hostMech), 1, ...statsOf(rival));
  }
  const en = others.map((s, idx) => {
    const near = nearGuest(s.x, s.y);
    const [sb, sOrig, sStride] = near ? getBodySample(s) : [[], 0, 1];
    const isHuman = s.kind !== 'bot';
    const hIdx = s.heroIdx ?? 0;
    const heroSt = world.getHeroStat?.(s.team, hIdx) || world.heroStats?.[hIdx];
    const numId = isHuman ? (1000 + (s.playerId || 1)) : parseBotNumericId(s.id, idx);
    if (includeSlow) stTable.push(2 + numId, ...statsOf(s));
    const item = {
      i: numId,
      ex: isBrushExposed(s),
      motion: motionOf(s),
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
      len: Math.max(0, getMechLength(s) - 1),
      xpRemainder: s.xpRemainder || 0,
      hp: displayedHp(s),
      cm: cleanMod(s.coreMod),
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
    if (s.voltStunTimer > 0) item.st = r2(s.voltStunTimer);
    if (screened && !s.dead && s.team !== rival.team && hiddenInAir(world, s, rival.team)) maskBody(item);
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
        submerged: submergedEmber(world, z),
        f: r2(z.fuse),
        m: z.maxFuse || SKILL_CONFIG.blazeFuse,
      });
    }
  }

  let pending = shared ? shared.pending : [];
  let portals = shared ? shared.portals : [];
  if (!shared && includeSlow) {
    pending = (world.pendingSpawns || []).flatMap((pe) => {
      const hIdx = (pe.heroIdx ?? pe.skinIdx ?? 0) & 0x7f;
      const tmBit = (pe.team === TEAM_RED ? 1 : 0) << 7;
      return [rnd(pe.x), rnd(pe.y), hIdx | tmBit];
    });
    portals = (world.portals && world.portals.length === 2)
      ? [rnd(world.portals[0].x), rnd(world.portals[0].y), rnd(world.portals[1].x), rnd(world.portals[1].y), r2(world.portals[0].cd)]
      : [];
  }

  const out = {
    h: hObj,
    r: rObj,
    tk0: world.teamKills?.[0] || 0,
    tk1: world.teamKills?.[1] || 0,
    en,
    z: zones,
    // Only footprints and time remaining cross the wire. The moving
    // crest's hit ledger and the identity of the prey stay on the host.
    areas: (world.zones || [])
      .filter(z => !rival || visibleZone(world, rival.team, z))
      .map(z => ({
        ...(seesOffering(z, rival?.team) ? { twig: true } : {}),
        artId: z.artId, kind: z.kind, x: rnd(z.x), y: rnd(z.y), team: z.team, radius: z.radius,
        delay: z.delay > 0 ? Math.max(.01, r2(z.delay)) : 0,
        life: Math.max(.01, r2(z.life)), maxLife: r2(z.maxLife),
      })),
    streams: (world.streams || []).filter(s => !rival || visibleTrail(world, rival.team, s)).map(s => ({
      x1: rnd(s.x1), y1: rnd(s.y1), x2: rnd(s.x2), y2: rnd(s.y2),
      life: Math.max(.01, r2(s.life)), radius: s.radius, team: s.team, moving: s.remaining > 0,
    })),
    groundMarks: (world.groundMarks || []).map(d => {
      const mark = { x: rnd(d.x), y: rnd(d.y), life: Math.max(.01, r2(d.life)), radius: d.radius, team: d.team };
      if (d.source) mark.source = { x: rnd(d.source.x), y: rnd(d.source.y) };
      return mark;
    }),
    heights: (world.barrageArrows || []).slice(-64).map(a => Math.round(projectileHeight(a))),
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
    ar: shared ? shared.ar : (world.barrageArrows || []).slice(-64).flatMap((a) => {
      const packedMeta = arrowMeta(a);
      return [rnd(a.x), rnd(a.y), r4(a.angle), packedMeta];
    }),
    sn: shared ? shared.sn : (world.swoops || []).slice(-6).flatMap((b) => {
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
    pe: pending,
    po: portals,
    st: stTable,
    minions: shared && !screened ? shared.minions : encodeMinions(world, screened && rival),
    openPasses: world.openPasses ?? 0,
    dryBanks: world.dryBanks ?? 0,
    stH: shared ? shared.stH : (world.structures || []).map(displayedHp),
    stM: shared ? shared.stM : encodeStructMeta(world),
    od: world.overdrivePhaseActive ? 1 : 0,
    nu: shared ? shared.nu : encodeCamps(world),
    hunts: observedHunts(world, shared ? shared.hunts : encodeHunts(world), rival),
  };
  const nuP = shared ? shared.nuP : encodeCampPositions(world);
  if (nuP) out.nuP = nuP;
  const leaves = observedGrowth(world, rival?.team, true);
  if (leaves) out.leaves = leaves;
  // Never broadcast contact coordinates on the all-player FX channel.
  // Only the viewing side receives both witnessed, still visible ends.
  if (rival) for (const arc of world.vfxArcs || []) {
    if (arc.witnesses == null || !visibleCue(world, rival.team, arc)) continue;
    (out.cues ??= []).push(CUE_STYLES.indexOf(arc.style), Math.max(1, rnd(arc.life * 100)),
      rnd(arc.x1), rnd(arc.y1), rnd(arc.x2), rnd(arc.y2));
  }
  if (rival) maskCamps(world, rival.team, out, screened);
  if (opts.slowSeq !== undefined) out._slowSeq = opts.slowSeq;
  return out;
}
