import { readPilotBeat } from '../core/pilot-impact.js';
import { appendCue, CUE_STYLES } from '../core/field-cues.js';
import { updatePasses } from '../engine/mountain-work.js';
import { campAlive, ENRAGED_BOSS, STAT_STRIDE } from './snapshot-decode.js';
import { setWildVitality } from '../engine/neutrals.js';
import { WILD_ACTIONS } from '../core/wild-habits.js';
import { settleFooting } from '../core/footing.js';
import { minionHealth } from '../engine/minions.js';
import {
  ARENA_PORTALS,
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  ENEMY_SKILL_MAP,
  HERO_ROSTER,
  MECH_BASE_SPEED,
  MINION_STRIKE_SECONDS,
  STONE_SOURCE,
  SKILL_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  attackColor,
  getHeroMaxHp,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { skinFromPalette, teamPalette } from '../core/roster.js';
import {
  announceClosingPhase,
  initArenaNeutrals,
  initArenaStructures,
  showWildReward,
  syncLockWarning,
  updateStructureCue,
} from '../engine/objectives.js';
import { checkLocalTierPopup } from '../engine/progression.js';
import { createMech } from '../engine/unit.js';
import {
  TOWER_SHOT_DUE,
  TOWER_TANKING,
  TOWER_WAVE,
  applyTimers,
  codeToStyle,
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
  mech.basicAfterCast = false;
  mech.attackAnimTimer = motion?.action === 'attack' ? motion.time : 0;
  mech.attackAimAngle = motion?.action === 'attack' ? motion.aim : mech.angle;
  mech.castAimAngle = motion?.action === 'cast' ? motion.aim ?? null : null;
  mech.castAnimTimer = motion?.action === 'cast' ? motion.time : 0;
  const kit = HERO_ROSTER[mech.heroIdx]?.skills;
  const dash = motion?.action === 'dash' && (kit?.[motion.landing?.slot] || kit?.find((s) => s.dashDist));
  mech.dashMaxTimer = dash ? dash.dashDur : 0;
  mech.dashTimer = dash ? Math.min(motion.time, mech.dashMaxTimer) : 0;
  mech.dashWallPass = !!dash?.wallPass;
  mech.overfly = !!dash?.overfly;
  mech.shortGlide = !!motion?.short;
  mech.landing = dash && motion.landing ? { ...motion.landing, skill: dash } : null;
}

function acquireGuestMech(syncState, id, opts) {
  let sn = syncState._mechPool.get(id);
  if (!sn) {
    sn = createMech({ id, ...opts });
    syncState._mechPool.set(id, sn);
  }
  return sn;
}

export function applySnapshotWorldToSimulation(syncState, world, w, {
  localId = 1,
  getPlayerProfile = null,
  playerName = null,
  localAimAngle = null,
  localMoveThrottle = null,
  dt = 0.04,
} = {}) {
  const raw = w._raw || w;
  const previous = syncState._lastAppliedRaw;
  const staticChanged = raw !== previous;
  syncState._lastAppliedRaw = raw;
  const decayDt = num(dt) && dt > 0 ? Math.min(0.25, dt) : 0.04;
  const modCount = CORE_MODULES?.length || 3;
  const resolveMod = (profMod, wireMod) => {
    const rawMod = Number.isInteger(wireMod) ? wireMod : profMod;
    return Number.isInteger(rawMod) && rawMod >= 0 && rawMod < modCount ? rawMod : 0;
  };

  const statMap = syncState._statMapScratch;
  statMap.clear();
  if (Array.isArray(w.st) && w.st.length >= STAT_STRIDE) {
    for (let i = 0; i + STAT_STRIDE <= w.st.length; i += STAT_STRIDE) {
      statMap.set(w.st[i], i);
    }
  }
  const applyLiveStats = (sn, statKey) => {
    const idx = statMap.get(statKey);
    if (idx === undefined) return;
    sn.assists = w.st[idx + 1] || 0;
    sn.damageDealt = w.st[idx + 2] || 0;
    sn.healingDone = w.st[idx + 3] || 0;
    const contributions = {
      allyHealing: w.st[idx + 4], siegeDamage: w.st[idx + 5], wildDamage: w.st[idx + 6],
      bossClaims: w.st[idx + 7], fangClaims: w.st[idx + 8], mitigatedDamage: w.st[idx + 9],
    };
    Object.assign(sn, contributions);
    if (sn.playerId >= 0 && world.duelStats?.[sn.playerId]) {
      const ds = world.duelStats[sn.playerId];
      ds.assists = sn.assists;
      ds.damageDealt = sn.damageDealt;
      ds.healingDone = sn.healingDone;
      Object.assign(ds, contributions);
    }
    const hst = world.getHeroStat?.(sn.team, sn.heroIdx) || world.heroStats?.[sn.heroIdx];
    if (hst) {
      hst.assists = sn.assists;
      hst.damageDealt = sn.damageDealt;
      hst.healingDone = sn.healingDone;
      Object.assign(hst, contributions);
    }
  };

  const ownerNameToId = (o) => (o === 'r' ? `player_${localId}` : o === 'h' ? 'player_0' : 'ai');
  const r = w.r;
  const localProf = getPlayerProfile ? getPlayerProfile(localId) : null;
  const localHeroIdx = localProf?.color ?? r.rm ?? world.preferredHeroIdx ?? DEFAULT_HERO_IDX;
  const localCoreMod = resolveMod(localProf?.coreMod, r.cm);
  const myId = `player_${localId}`;
  const hadLocal = syncState._mechPool.has(myId);
  const me = acquireGuestMech(syncState, myId, {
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
  me.xpRemainder = r.xpRemainder || 0;
  const prevWing = me.blueBuffTimer || 0;
  const prevStride = me.redBuffTimer || 0;
  applyTimers(me, r.t);
  applyMotion(me, r.motion);
  readPilotBeat(world, me, r.beat, hadLocal);
  me.brushExposed = Boolean(r.ex);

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
  const revived = me.dead && !r.dead;
  if (revived) {
    world.setCameraPeek?.(null);
    me.deathReason = '';
    me.deathBreakdown = null;
    me.respawnMaxTimer = 0;
  }
  me.dead = Boolean(r.dead);
  // A reliable recap and the interpolated death frame can arrive in either order.
  if (syncState.pendingRecap && me.deaths >= syncState.pendingRecap.deaths) {
    if (me.dead && me.deaths === syncState.pendingRecap.deaths) me.deathBreakdown = syncState.pendingRecap.report;
    syncState.pendingRecap = null;
  }
  if (me.dead) me.returningToSpring = false;
  me.respawnTimer = me.dead ? (r.rt || 0) : 0;
  if (me.dead) me.respawnMaxTimer = Math.max(me.respawnMaxTimer || 0, me.respawnTimer || 0.5);
  me.voltStunTimer = r.st || 0;
  me.streak = r.cb || 0;
  me.maxHp = getHeroMaxHp(localHeroIdx, me.netLen, localCoreMod);
  const prevMeHp = me.hp;
  me.hp = me.dead ? 0 : clamp(r.hp, 0, me.maxHp);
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
  if (jumped || revived) {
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
  world.minions = (w.minions || []).map((unit) => ({
    ...unit, kind: 'minion', alive: true, masked: false, maxHp: minionHealth(unit),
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
  const hostMech = acquireGuestMech(syncState, 'player_0', {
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
  hostMech.xpRemainder = h.xpRemainder || 0;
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
  hostMech.hp = hostMech.dead ? 0 : clamp(h.hp, 0, hostMech.maxHp);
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
  hostMech.masked = Boolean(h.masked);
  hostMech.brushExposed = Boolean(h.ex);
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
    const eCoreMod = resolveMod(isRemoteHuman ? rProf?.coreMod : 0, e.cm);
    const heroMeta = HERO_ROSTER[hIdx] || DEFAULT_HERO_SKIN;
    const en = acquireGuestMech(syncState, eid, {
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
    en.xpRemainder = e.xpRemainder || 0;
    en.maxHp = getHeroMaxHp(hIdx, en.netLen, eCoreMod);
    const prevEnHp = en.hp;
    en.hp = en.dead ? 0 : clamp(e.hp, 0, en.maxHp);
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
    en.masked = Boolean(e.masked);
    en.brushExposed = Boolean(e.ex);
    const enHst = world.getHeroStat?.(en.team, hIdx) || world.heroStats?.[hIdx];
    if (enHst) {
      enHst.kills = Math.max(enHst.kills || 0, en.kills);
      enHst.deaths = Math.max(enHst.deaths || 0, en.deaths);
    }
    applyLiveStats(en, 2 + e.i);
    nextMechs.push(en);
  }

  if (syncState._mechPool.size > nextMechs.length + 4) {
    for (const id of syncState._mechPool.keys()) {
      if (!keepPoolIds.has(id)) syncState._mechPool.delete(id);
    }
  }
  world.mechs = nextMechs;
  // The line between two legal positions can cut the inside of a turn.
  // Correct only the displayed actors. Keep the wire samples untouched.
  for (const actor of nextMechs) settleFooting(world, actor);

  const mechByPid = syncState._pidMechScratch;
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
        submerged: z.submerged,
        fuse: z.f,
        life: z.f,
        maxFuse: z.m || 1.1,
        maxLife: z.m || 1.1,
      }))
    : [];

  world.streams = w.streams || [];
  world.groundMarks = w.groundMarks || [];
  world.zones = w.areas || [];
  if (staticChanged && world.vfxArcs) {
    const arcs = world.vfxArcs, cues = raw.cues;
    for (let i = arcs.length - 1; i >= 0; i--) if (arcs[i].witnesses != null) arcs.splice(i, 1);
    for (let i = 0; i < cues?.length; i += 6) {
      appendCue(arcs, CUE_STYLES[cues[i]], cues[i + 2], cues[i + 3], cues[i + 4], cues[i + 5],
        1 << me.team, cues[i + 1] / 100);
    }
  }
  if (world.foliage) {
    world.foliage.fill(255);
    for (let i = 0; i < w.leaves?.length; i += 2) world.foliage[w.leaves[i]] = w.leaves[i + 1];
  }
  world.barrageArrows = [];
  if (Array.isArray(w.ar)) {
    for (let i = 0; i + 3 < w.ar.length; i += 4) {
      const meta = w.ar[i + 3];
      const oi = meta & 0x0f;
      const arTeam = (meta >> 4) & 1;
      const style = oi === STONE_SOURCE ? 'stone' : codeToStyle((meta >> 5) & 7);
      const caster = oi < 15 ? mechByPid.get(oi) : null;
      const beast = HERO_ROSTER[((meta >> 8) & 31) - 1];
      const empowered = Boolean(meta & 8192);
      const spellblade = Boolean(meta & 16384);
      const color = beast && attackColor(beast, empowered, spellblade);
      world.barrageArrows.push({
        x: w.ar[i],
        y: w.ar[i + 1],
        angle: w.ar[i + 2],
        height: w.heights?.[i / 4],
        wallPierce: Boolean(meta & 32768),
        ownerIdx: oi,
        ownerTeam: arTeam,
        // The compact projectile carries style and heading, not the full
        // cast definition. Preserve the two exceptions to reflection.
        pierce: !beast && style === 'javelin',
        explosive: !beast && style === 'fireball',
        style,
        isBasicAttack: Boolean(beast), aaHero: beast?.skill, aaHeroIdx: beast?.idx, empowered, spellblade,
        color: color || ARROW_STYLE_COLORS[style] || caster?.skin?.main || teamPalette(arTeam, me.team).color,
        owner: oi === localId ? myId : oi === 0 ? 'player_0' : 'ai',
      });
    }
  }

  world.swoops = [];
  if (Array.isArray(w.sn)) {
    const maxW = SKILL_CONFIG.sniperWindup;
    for (let i = 0; i + 7 < w.sn.length; i += 8) {
      const packedMeta = w.sn[i + 7] || 0;
      const fired = Boolean(packedMeta & 1);
      const ownerTeam = (packedMeta >> 1) & 1;
      const width = (packedMeta >> 2) || SKILL_CONFIG.sniperWidth || 16;
      const maxL = Math.hypot(w.sn[i + 2] - w.sn[i], w.sn[i + 3] - w.sn[i + 1]) / SKILL_CONFIG.swoopSpeed;
      world.swoops.push({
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

  updatePasses(world, w.openPasses ?? 0, Boolean(previous));
  world.dryBanks = w.dryBanks ?? 0;
  if (Array.isArray(w.stH) && w.stH.length > 0) {
    if (!Array.isArray(world.structures) || world.structures.length === 0) {
      initArenaStructures(world);
    }
    for (let i = 0; i < w.stH.length && i < world.structures.length; i++) {
      const stObj = world.structures[i];
      // A delayed frame can follow a fresher snapshot or a demolition.
      // Only the jade regenerates. Each round creates fresh structures.
      const reported = w.stH[i] ?? 0;
      const nextHp = stObj.kind === 'turret' ? Math.min(stObj.hp, reported) : reported;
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
    let campMoved = false;
    for (let i = 0; i * 4 + 3 < w.nu.length && i < world.neutrals.length; i++) {
      const camp = world.neutrals[i];
      const nextHp = w.nu[i * 4] ?? 0;
      if (nextHp < camp.hp && nextHp > 0) camp.hitFlashTimer = 0.2;
      else if ((camp.hitFlashTimer || 0) > 0) camp.hitFlashTimer = Math.max(0, camp.hitFlashTimer - decayDt);
      camp.hp = nextHp;
      camp.respawnTimer = w.nu[i * 4 + 1] ?? 0;
      camp.aoeWindup = w.nu[i * 4 + 2] ?? 0;
      const status = w.nu[i * 4 + 3];
      camp.alive = campAlive(status);
      if (camp.isBoss) setWildVitality(camp, status === ENRAGED_BOSS);
      const hunt = camp.alive && w.hunts?.[i];
      // Only the visual hand-off needs an age on a guest. Tick it while
      // consecutive rendered snapshots show the very same meal.
      if (hunt?.phase === 'share' && camp.hasYoung) {
        if (camp.habit !== 'share') camp.offeredAt = world.simTime;
        camp.habitTime = Math.max(0, world.simTime - camp.offeredAt);
      }
      camp.habit = WILD_ACTIONS.includes(hunt?.phase) ? hunt.phase : null;
      camp.chasing = hunt?.phase === 'chase';
      camp.alert = hunt?.phase === 'alert';
      camp.pushTime = hunt?.phase === 'push' ? .2 : 0;
      camp.aoeFlashTimer = hunt?.phase === 'shock' ? .28 : 0;
      camp.strike = hunt?.phase === 'strike' ? hunt : null;
      camp.dropTime = !camp.alive && status > 1 ? (status - 1) / 10 : 0;
      const nextX = Array.isArray(w.nuP) && i * 2 + 1 < w.nuP.length ? w.nuP[i * 2] : (camp.homeX ?? camp.x);
      const nextY = Array.isArray(w.nuP) && i * 2 + 1 < w.nuP.length ? w.nuP[i * 2 + 1] : (camp.homeY ?? camp.y);
      camp.masked = nextX === 0 && nextY === 0;
      if (camp.x !== nextX || camp.y !== nextY) {
        camp.x = nextX;
        camp.y = nextY;
        campMoved = true;
      }
    }
    if (campMoved) {
      for (const hero of world.mechs || []) {
        if (hero && !hero.dead) settleFooting(world, hero);
      }
    }
  }

  if (!staticChanged) return me;

  if (hadLocal && !me.dead && (me.blueBuffTimer > prevWing || me.redBuffTimer > prevStride)) {
    showWildReward(world, me, me.blueBuffTimer > prevWing);
  }

  const slowChanged = w._slowSeq === undefined || w._slowSeq !== syncState._lastAppliedSlowSeq;
  if (!slowChanged) return me;
  if (w._slowSeq !== undefined) syncState._lastAppliedSlowSeq = w._slowSeq;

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
