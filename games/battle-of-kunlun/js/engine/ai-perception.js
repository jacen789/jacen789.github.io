import { atRiskFromWind } from '../core/world-reactions.js';
import { leafCover, THICKET } from '../core/reeds.js';
import { sealsWater } from '../core/water-surface.js';
import { visibleTrail, visibleWarning, visibleZone } from '../core/observations.js';
import { hiddenFrom } from '../core/team-sight.js';
import { alertRadius, waveConnected, WILD_SHOCK_WINDUP, WILD_STRIKES } from '../core/wild-strike.js';
import { protectsJade } from '../core/battle-guide.js';
import { hasSiegeWave, lockHeat } from '../core/siege.js';
import { holdsGround, submergedEmber } from '../core/valley.js';
import {
  AI_READY_HP_RATIO,
  STONE_SOURCE,
  ARENA_FOUNTAINS,
  BEAST_SPACING,
  MECH_BASE_SPEED,
  HEAD_R,
  SKILL_CONFIG,
} from '../core/constants.js';
import { clamp, lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { blastWarning, getSkillAimSpec, isMechIntangible, shotEnd, swoopProgress } from '../core/skill-targeting.js';
import { getMechTier } from './unit.js';

// Read the same marker as a player. Do not take the first dodge
// step on the simulation tick that secretly selected the target.
const REACTION_SECONDS = .16;
// Cover is the furthest place tested by local steering. Include
// the gun's exit margin as well as the actual step and body radii.
const COVER_REACH = 320;
const HAZARD_REACH = COVER_REACH + 64;

// A visibly resting tail can threaten a channel even after the pursuer
// stops. Its rounded tip extends past the aimed line, including at a wall.
function hookReach(world, enemy, x, y, dist) {
  if (enemy.ownSkill !== 'coil' || !(enemy.tailReadyTimer > 0 || enemy.coilRest >= REACTION_SECONDS)) return 0;
  const hook = getSkillAimSpec(enemy, 0).art;
  if (!hook?.coiledRange || dist > hook.coiledRange + hook.radius) return 0;
  const aim = Math.atan2(y - enemy.y, x - enemy.x);
  const end = shotEnd(world, enemy, aim, hook.coiledRange, hook.radius, false);
  return dist <= end.dist + hook.radius ? hook.coiledRange + hook.radius : 0;
}

export function isAllyTeam(aTeam, bTeam) {
  return aTeam !== undefined && bTeam !== undefined && aTeam === bTeam;
}

// Read a few strides of visible ground along the existing route.
// Never infer an invisible trip from a den or a target position. An
// animal bending over a visible crown will finish before most escapes.
export function reliableCover(world, root, team) {
  if (leafCover(world, root, team) < THICKET) return false;
  if (!root.wood) return true;
  for (const c of world.neutrals || []) {
    if (c.hasYoung && c.alive && c.habit === 'eat' &&
        (c.x - root.x) ** 2 + (c.y - root.y) ** 2 <= root.r ** 2 &&
        world.hasSight?.(team, c) !== false && world.hasSight?.(team, root) !== false) return false;
  }
  return true;
}

// Don't turn back or approach known pursuers to reach a stand of reeds.
export function shelterAhead(world, unit, enemies, bearing) {
  if (!world.bushes?.length) return null;
  const ux = Math.cos(bearing), uy = Math.sin(bearing);
  let best = null, farthest = 0;
  for (const b of world.bushes) {
    const dx = b.x - unit.x, dy = b.y - unit.y;
    const along = dx * ux + dy * uy;
    if (along < 34 || along > 208 || along <= farthest ||
        Math.abs(dy * ux - dx * uy) > Math.min(b.r + 18, along * .72)) continue;
    if (world.hasSight?.(unit.team, b) === false || !reliableCover(world, b, unit.team) ||
        lineBlockedByWalls(unit.x, unit.y, b.x, b.y, world.obstacles, HEAD_R) ||
        atRiskFromWind(world, b, unit.team)) continue;
    let open = true;
    for (const e of enemies) {
      if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 < 185 ** 2) { open = false; break; }
    }
    if (open) { best = b; farthest = along; }
  }
  return best;
}

export function createThreatScratch() {
  return {
    cover: null,
    water: { zones: [], streams: [], mechs: [] },
    ground: {},
    enemies: [],
    allies: [],
    blockers: [],
    headPreds: [],
    echoes: [],
    mineZones: [],
    frostZones: [],
    arrows: [],
    sniperRays: [],
    bossAoes: [],
    nests: [],
    avoidNests: false,
    fountainHazards: [],
    structureHazards: [],
  };
}

export function nearGateFire(hazards, x, y) {
  return hazards.some(g => g.laserR > 0 && (x - g.x) ** 2 + (y - g.y) ** 2 < (g.laserR + BEAST_SPACING) ** 2);
}

export function collectLocalThreats(out, snapshot, self, hx, hy, maxRange, expert = false) {
  out.expert = expert;
  out.cover = null;
  out.ride = false;
  out.ground.active = false;
  out.ground.foe = null;
  const water = out.water;
  water.weather = snapshot.weather;
  water.openPasses = snapshot.openPasses;
  water.dryBanks = snapshot.dryBanks;
  water.zones.length = water.mechs.length = water.streams.length = 0;
  if (self.frostTimer > 0) water.mechs.push(self);
  const selfTeam = self.team;
  const selfId = self.id;
  const enemies = out.enemies; enemies.length = 0;
  const allies = out.allies; allies.length = 0;
  const blockers = out.blockers; blockers.length = 0;
  const headPreds = out.headPreds; headPreds.length = 0;
  const echoes = out.echoes; echoes.length = 0;
  const mineZones = out.mineZones; mineZones.length = 0;
  const frostZones = out.frostZones; frostZones.length = 0;
  const arrows = out.arrows; arrows.length = 0;
  const sniperRays = out.sniperRays; sniperRays.length = 0;
  const bossAoes = out.bossAoes; bossAoes.length = 0;
  const nests = out.nests; nests.length = 0;
  out.avoidNests = false;
  const fountainHazards = out.fountainHazards; fountainHazards.length = 0;
  const structureHazards = out.structureHazards; structureHazards.length = 0;

  const mechList = snapshot.mechs || snapshot.enemies || snapshot.ghosts || [];

  const pushMech = (sn, isPlayerHead = false) => {
    if (!sn || sn.dead) return;
    const snX = isPlayerHead ? sn.head.x : sn.x;
    const snY = isPlayerHead ? sn.head.y : sn.y;
    const snA = isPlayerHead ? (sn.headAngle ?? sn.angle ?? 0) : (sn.angle ?? 0);
    const snTeam = sn.team;
    if (selfId !== undefined && sn.id === selfId) return;

    const teammate = isAllyTeam(selfTeam, snTeam);
    if (!teammate && hiddenFrom(snapshot, sn, selfTeam)) return;
    if (sn.frostTimer > 0) water.mechs.push(sn);
    const dHead = Math.hypot(snX - hx, snY - hy);
    const maxHp = sn.maxHp || 100;
    const hpPct = Number.isFinite(sn.hp) ? clamp(sn.hp / Math.max(1, maxHp), 0, 1) : 1;

    if (dHead < 205 && holdsGround(self) && holdsGround(sn)) blockers.push(isPlayerHead ? sn.head : sn);

    if (teammate) {
      allies.push({
        id: sn.id, team: snTeam, heroIdx: sn.heroIdx,
        role: sn.role,
        x: snX,
        y: snY,
        angle: snA,
        dist: dHead,
        hpPct,
        shield: (sn.shieldTimer || 0) > 0,
        frosted: (sn.voltStunTimer || 0) > 0,
      });
      return;
    }

    if (sn.landing && sn.dashTimer > 0) {
      const { x, y, radius } = sn.landing;
      if (Math.hypot(x - hx, y - hy) < radius + 185) bossAoes.push({ x, y, r: radius });
    }

    const intangible = isMechIntangible(sn);
    const knownSpd = Number.isFinite(sn.lastSpeed) ? sn.lastSpeed : null;
    const recFrosted = (sn.voltStunTimer || 0) > 0 || (sn.pulsePushTime || 0) > 0;
    const recFrenzy = (sn.frenzyTimer || 0) > 0;
    const estSpeed = knownSpd !== null && knownSpd < 10 ? 0 : (recFrosted ? 160 : recFrenzy ? 300 : 250);
    const rec = {
      id: sn.id, heroIdx: sn.heroIdx,
      role: sn.role,
      x: snX,
      y: snY,
      angle: snA,
      dirX: Number.isFinite(sn.dirX) ? sn.dirX : Math.cos(snA),
      dirY: Number.isFinite(sn.dirY) ? sn.dirY : Math.sin(snA),
      dist: dHead,
      hpPct,
      intangible,
      blast: expert && dHead < 580 ? blastWarning(sn) : null,
      hook: intangible ? 0 : hookReach(snapshot, sn, hx, hy, dHead),
      // The coil animation is public. The intended aim and cooldown aren't.
      winding: expert && sn.ownSkill === 'coil' ? sn.coilRest : 0,
      shield: (sn.shieldTimer || 0) > 0,
      frenzy: recFrenzy,
      frost: (sn.frostTimer || 0) > 0,
      frosted: recFrosted,
      speed: knownSpd !== null ? knownSpd : estSpeed,
    };
    enemies.push(rec);

    if (!intangible && dHead < maxRange + 140) {
      const ca = Math.cos(snA);
      const sa = Math.sin(snA);
      headPreds.push({
        x: snX,
        y: snY,
        px1: snX + ca * estSpeed * 0.24,
        py1: snY + sa * estSpeed * 0.24,
        px2: snX + ca * estSpeed * 0.48,
        py2: snY + sa * estSpeed * 0.48,
        dangerous: !rec.shield && !rec.frosted,
      });
    }

    if (rec.frost && dHead < maxRange + 420) {
      const tier = getMechTier(sn);
      const fR = sn.frostRadius || Math.round(SKILL_CONFIG.frostRadius * tier.scale);
      frostZones.push({ x: snX, y: snY, r: fR });
    }
  };

  if (snapshot.playerHead && selfId !== 'player') {
    pushMech(snapshot.playerHead, true);
  }
  for (let i = 0; i < mechList.length; i++) {
    pushMech(mechList[i], false);
  }

  allies.sort((a, b) => (a.hpPct - b.hpPct) * 260 + (a.dist - b.dist));

  for (let i = 0; i < (ARENA_FOUNTAINS || []).length; i++) {
    const f = ARENA_FOUNTAINS[i];
    if (f && f.team !== selfTeam) {
      fountainHazards.push({ x: f.x, y: f.y, r: (f.r ?? 140) + 52 });
    }
  }

  const hpRatio = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;
  const escaping = self.returningToSpring || self.breakAwayUntil > snapshot.simTime;
  const structs = snapshot.structures || [];
  for (let i = 0; i < structs.length; i++) {
    const st = structs[i];
    if (!st || st.destroyed) continue;
    const bodyR = (st.r || 36) + HEAD_R + 10;
    const range = st.attackRange || 280;
    const distanceSq = (hx - st.x) ** 2 + (hy - st.y) ** 2;
    if (distanceSq > (Math.max(bodyR, range) + HAZARD_REACH) ** 2) continue;
    let laserDanger = false;
    if (st.team !== selfTeam) {
      const lockedSelf = st.lockedTargetId === self.id;
      const heatDanger = lockedSelf && (lockHeat(st) >= 1 || hpRatio < 0.58);
      // During an escape a ground warning can force another sidestep.
      // Treat the tower as live on both sides of the lock boundary.
      // A bend behind a high gate can lead past the tree before the
      // last gate has fallen. There is no reason to volunteer a hit there.
      const protectedTree = st.kind === 'base' && distanceSq < (st.attackRange + 220) ** 2 &&
        protectsJade(structs, st.team);
      // The wave query can raycast every soldier. Only ask if its
      // answer changes this decision, never for a distant gate.
      laserDanger = heatDanger || (escaping && st.kind === 'turret') ||
        ((hpRatio < AI_READY_HP_RATIO || protectedTree) && !hasSiegeWave(snapshot, st) &&
          !allies.some(a => Math.hypot(a.x - st.x, a.y - st.y) <= range));
    }
    structureHazards.push({
      x: st.x,
      y: st.y,
      bodyR,
      hostileRange: st.team !== selfTeam ? range : 0,
      laserR: laserDanger ? range : 0,
    });
  }

  // Read the same warning footprints as a player. A dried-out water
  // channel or the wake behind the front is not an incoming attack.
  for (const mark of snapshot.groundMarks || []) {
    if (mark.team !== selfTeam && Math.hypot(mark.x - hx, mark.y - hy) < mark.radius + 185 &&
        visibleWarning(snapshot, selfTeam, mark)) {
      bossAoes.push({ x: mark.x, y: mark.y, r: mark.radius });
    }
  }
  // The tide and breaches are public. Never infer an unseen dam or
  // drought by testing the authoritative zone list while planning.
  for (const zone of snapshot.zones || []) {
    if (zone.artId === 'notch' && snapshot.hasSight?.(selfTeam, zone) !== false) water.zones.push(zone);
    else if ((sealsWater(zone) || zone.kind === 'flood' || zone.kind === 'marsh') &&
        (zone.x - hx) ** 2 + (zone.y - hy) ** 2 < (zone.radius + 200) ** 2 &&
        snapshot.hasSight?.(selfTeam, zone) !== false) water.zones.push(zone);
    if (zone.team === selfTeam) continue;
    if (zone.kind === 'steam') {
      const d = Math.hypot(zone.x - hx, zone.y - hy);
      if (d >= COVER_REACH || zone.life < .35 + Math.max(0, d - zone.radius) / 185 ||
          snapshot.hasSight?.(selfTeam, zone) === false ||
          lineBlockedByWalls(hx, hy, zone.x, zone.y, snapshot.obstacles, HEAD_R)) continue;
      let occupied = false;
      for (let i = 0; i < enemies.length; i++) {
        if ((enemies[i].x - zone.x) ** 2 + (enemies[i].y - zone.y) ** 2 < (zone.radius + 100) ** 2) {
          occupied = true;
          break;
        }
      }
      if (occupied) continue;
      if (!out.cover || d < Math.hypot(out.cover.x - hx, out.cover.y - hy)) out.cover = zone;
      continue;
    }
    const warning = zone.delay > 0 && zone.delay <= .55;
    const heat = zone.kind === 'dry' && zone.sk?.id === 'drought' && zone.beats < 2;
    if (!warning && !heat) continue;
    const gap = Math.hypot(zone.x - hx, zone.y - hy) - zone.radius;
    if (gap < 185 && visibleZone(snapshot, selfTeam, zone)) {
      const path = expert && warning && (zone.artId === 'venom' || zone.artId === 'flood') &&
        !zone.seen?.has(selfId) && snapshot.hasSight?.(selfTeam, zone) !== false;
      // Don't trade a live tower lock for an impossible dodge. A deep
      // pulse still matters as soon as a step could clear its footprint.
      const left = heat ? (zone.beats + 1) * zone.sk.step - zone.elapsed : zone.delay;
      if (escaping && gap + Math.max(MECH_BASE_SPEED, self.lastSpeed || 0) * left < 0 &&
          nearGateFire(structureHazards, hx, hy)) continue;
      bossAoes.push({ x: zone.x, y: zone.y, r: zone.radius, tell: path ? zone : null });
    }
  }
  for (const stream of snapshot.streams || []) {
    if (!visibleTrail(snapshot, selfTeam, stream)) continue;
    if (stream.life > 0) water.streams.push(stream);
    if (stream.team === selfTeam || !(stream.remaining > 0)) continue;
    const d = Math.min(stream.remaining, stream.skill.speed * .17);
    arrows.push({ x: stream.x2, y: stream.y2, nx1: stream.x2 + stream.dx * d, ny1: stream.y2 + stream.dy * d,
      nx2: stream.x2 + stream.dx * stream.remaining, ny2: stream.y2 + stream.dy * stream.remaining, r: stream.radius,
      stream: expert && !stream.hits?.has(selfId) ? stream : null });
  }
  const neutrals = snapshot.neutrals || [];
  for (let i = 0; i < neutrals.length; i++) {
    const camp = neutrals[i];
    if (!camp?.alive) continue;
    // Avoid the heart of a visible, quiet nest while passing through.
    // Cull before checking team sight. Only the keeper starts a hunt.
    if (camp.habit && !camp.parentId) {
      const x = camp.homeX, y = camp.homeY, r = alertRadius(camp);
      if ((hx - x) ** 2 + (hy - y) ** 2 < (r + maxRange + 20) ** 2 &&
          snapshot.hasSight?.(selfTeam, camp) !== false) nests.push({ x, y, r, awake: alertRadius(camp, true) });
      continue;
    }
    if (!(camp.strike?.remaining > 0 || camp.aoeWindup > 0) ||
        snapshot.hasSight?.(selfTeam, camp) === false) continue;
    if (camp.strike?.remaining > 0 &&
        camp.strike.remaining <= WILD_STRIKES[camp.kind].windup - REACTION_SECONDS) {
      if (camp.kind === 'heluo' && !waveConnected(snapshot, camp)) continue;
      const { x, y } = camp.strike;
      const { line, radius } = WILD_STRIKES[camp.kind];
      if (line && pointToSegmentDistSq(hx, hy, camp.x, camp.y, x, y) < (radius + 185) ** 2) {
        sniperRays.push({ x1: camp.x, y1: camp.y, x2: x, y2: y, w: radius + 8, locked: true });
      } else if (!line && Math.hypot(x - hx, y - hy) < radius + 185) {
        bossAoes.push({ x, y, r: radius + 8, wild: camp });
      }
    }
    if (!(camp.aoeWindup > 0) || camp.aoeWindup > (camp.aoeWindupDur || WILD_SHOCK_WINDUP) - REACTION_SECONDS ||
        Math.hypot(camp.x - hx, camp.y - hy) > (camp.aoeRadius || 185) + 185) continue;
    bossAoes.push({
      x: camp.x,
      y: camp.y,
      r: (camp.aoeRadius || 185) + HEAD_R + 16,
      source: camp,
    });
  }

  const decoys = snapshot.decoys || [];
  for (let i = 0; i < decoys.length; i++) {
    const dc = decoys[i];
    if (selfId !== undefined && dc.owner === selfId) continue;
    if (isAllyTeam(selfTeam, dc.team) || snapshot.hasSight?.(selfTeam, dc) === false) continue;
    if (Math.abs(dc.x - hx) <= maxRange && Math.abs(dc.y - hy) <= maxRange) {
      echoes.push(dc);
    }
  }

  const zones = snapshot.blazeZones || [];
  const armTime = SKILL_CONFIG.blazeArmTime || 0.25;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (selfId !== undefined && z.owner === selfId) continue;
    if (isAllyTeam(selfTeam, z.ownerTeam)) continue;
    const r = z.r || 96;
    if (Math.abs(z.x - hx) <= maxRange + r && Math.abs(z.y - hy) <= maxRange + r &&
        visibleWarning(snapshot, selfTeam, z) && !submergedEmber(snapshot, z)) {
      const maxFuse = z.maxFuse || SKILL_CONFIG.blazeFuse || 1.1;
      const remaining = z.fuse ?? 1;
      const armedAge = maxFuse - remaining;
      mineZones.push({
        x: z.x,
        y: z.y,
        r,
        urgent: remaining <= 0.65 || armedAge >= armTime,
      });
    }
  }

  const rawArrows = snapshot.barrageArrows || [];
  for (let i = 0; i < rawArrows.length; i++) {
    const ar = rawArrows[i];
    if (selfId !== undefined && ar.owner === selfId) continue;
    if (isAllyTeam(selfTeam, ar.ownerTeam)) continue;
    if (Math.abs(ar.x - hx) > maxRange + 260 || Math.abs(ar.y - hy) > maxRange + 260) continue;
    const speed = ar.speed || SKILL_CONFIG.barrageSpeed || 740;
    const stone = ar.ownerIdx === STONE_SOURCE;
    if (stone && ar.dist < speed * REACTION_SECONDS) continue;
    const seconds = stone ? Math.max(0, ((ar.stopDist ?? ar.maxRange) - ar.dist) / speed) : .34;
    const short = Math.min(.16, seconds), long = Math.min(.34, seconds);
    const vx = Number.isFinite(ar.vx) ? ar.vx : (ar.dirX ?? Math.cos(ar.angle || 0)) * speed;
    const vy = Number.isFinite(ar.vy) ? ar.vy : (ar.dirY ?? Math.sin(ar.angle || 0)) * speed;
    const arRadius = ar.radius || ar.r || SKILL_CONFIG.barrageRadius || 11;
    arrows.push({
      x: ar.x,
      y: ar.y,
      stone,
      shot: expert && !stone ? ar : null,
      blockable: true,
      nx1: ar.x + vx * short,
      ny1: ar.y + vy * short,
      nx2: ar.x + vx * long,
      ny2: ar.y + vy * long,
      r: arRadius + HEAD_R + 18,
    });
  }

  for (const attack of snapshot.swoops || []) {
    if (selfId !== undefined && attack.owner === selfId || isAllyTeam(selfTeam, attack.ownerTeam)) continue;
    const { x1, y1, x2, y2 } = attack;
    const progress = swoopProgress(attack);
    const end = attack.fired && attack.maxLife > 0 ? Math.min(1, progress + .25 / attack.maxLife) : 1;
    const startX = x1 + (x2 - x1) * progress, startY = y1 + (y2 - y1) * progress;
    const endX = x1 + (x2 - x1) * end, endY = y1 + (y2 - y1) * end;
    const width = (attack.width || SKILL_CONFIG.sniperWidth) + HEAD_R + 24;
    if (pointToSegmentDistSq(hx, hy, startX, startY, endX, endY) > (width + maxRange) ** 2) continue;
    sniperRays.push({
      x1: startX, y1: startY, x2: endX, y2: endY,
      owner: attack.owner, time: attack.windup,
      w: width, active: true, locked: attack.fired || attack.windup <= SKILL_CONFIG.sniperLockTail,
    });
  }

  return out;
}
