import { erodeRidge, mendRidge } from './mountain-work.js';
import { eroded, followTide, mendRiverbed, settleRiverbed, surveyDams, touchRiverbed, washAway } from './sediment.js';
import { heatContact, stepAir } from '../core/world-reactions.js';
import { STUBBLE, regrowthRate } from '../core/reeds.js';
import { RAIN_POOL } from '../core/river-weather.js';
import { rainAt, waterLoss } from '../core/water-surface.js';
import { startCastMotion } from '../core/beast-motion.js';
import { normalizeAngle } from '../core/math.js';
import { recordNote } from '../core/battle-log.js';
import { rivalWitnessed } from '../core/team-sight.js';
import { nearbyStone } from '../core/riverbed.js';
import { planArt, artLine } from '../core/art-targets.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { riverUnderfoot, isOnWater, zoneContains } from '../core/valley.js';
import { strikeLines, strikeArea, blessCircle } from './art-impact.js';
import { fieldTargets } from './objectives.js';
import { queuePulseKnockback, triggerUnitDash } from './unit.js';
import { pushFieldTarget, slowMinion } from './minions.js';
import { growMech } from './progression.js';
import { applyTacticalBuff } from './tactical-buffs.js';
import { emitShockwave, sendArc } from './world-vfx.js';

function wave(world, at, sk, radius = sk.radius || sk.teamRadius, style = sk.id) {
  emitShockwave(world, at.x, at.y, radius, sk.color, style, { team: at.team, radius: 11, alpha: .9 });
}

function place(world, caster, sk, point, seen = null) {
  const life = sk.duration || .18;
  const zone = {
    kind: sk.field, artId: sk.id, x: point.x, y: point.y, team: caster.team, radius: sk.radius,
    delay: point.delay || 0, life, maxLife: life,
    caster, sk, seen, elapsed: 0, beats: 0,
  };
  world.zones.push(zone);
  return zone;
}

// A second landing elsewhere must not cancel a stone about to settle
// or a pool already passed through. Keep a bounded pair per spot skill.
// Repeating the same footprint replaces it, not its neighbour.
function reserveLanding(zones, caster, sk, point) {
  let first = -1, count = 0;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z.caster !== caster || z.artId !== sk.id) continue;
    if (Math.hypot(point.x - z.x, point.y - z.y) <= sk.radius * .5) {
      // With reduced cooldown a stone can still be settling as the
      // next one takes flight. Let the first reach the bed on time.
      if (z.life <= sk.windup && z.delay <= 0) return;
      zones.splice(i, 1);
      return;
    }
    if (first < 0) first = i;
    count++;
  }
  if (count >= 2) zones.splice(first, 1);
}

// Resolve the actual impact first. Even a perfect jump cannot use its
// own future pool to reach another target with the same beat.
export function leaveRainPool(world, caster) {
  if (world.state !== 'playing' || !rainAt(world, caster)) return;
  reserveLanding(world.zones, caster, RAIN_POOL, caster);
  place(world, caster, RAIN_POOL, caster);
}

function returnQuills(world, caster, skill, flight) {
  if (caster.dead || !world.mechs.includes(caster)) return;
  const lines = [], barbs = [];
  for (const z of world.zones) {
    if (z.caster !== caster || !(z.kind === 'pin' || z.kind === 'recall')) continue;
    if (z.kind === 'pin' && z.life <= 0) continue;
    const dest = z.kind === 'pin' ? barbs : lines;
    dest.push(artLine(world, z, caster, skill.radius));
    z.life = 0;
  }
  flight.returned = true;
  if (lines.length) strikeLines(world, caster, { ...skill, dmg: skill.returnDmg, returning: true }, lines, 'spine', flight.origin);
  if (barbs.length && world.state === 'playing') {
    strikeLines(world, caster, { ...skill, dmg: skill.bonus, returning: true }, barbs, 'spine', flight.origin);
  }
}

function intercept(world, zone) {
  const { caster, sk } = zone;
  for (let i = world.barrageArrows.length - 1; i >= 0; i--) {
    const arrow = world.barrageArrows[i];
    if ((arrow.ownerTeam ?? world.getOwnerTeam(arrow.owner)) === zone.team || !zoneContains(zone, arrow)) continue;
    world.barrageArrows.splice(i, 1);
    world.spawnBurst?.(arrow.x, arrow.y, sk.color, 4);
    if (!zone.triggered) {
      zone.triggered = true;
      growMech(world, caster, 1, 2);
      caster.hasteTimer = Math.max(caster.hasteTimer || 0, sk.speedDur);
      caster.skillCooldowns[0] = Math.max(0, caster.skillCooldowns[0] - 2);
      caster.featHits = (caster.featHits || 0) + 1;
      wave(world, zone, sk);
    }
  }
}

// Damage is once per enemy. A body pushed against a wall must actually
// leave the ring before the same gate can repel it again.
function guardGate(world, gate, opening = false) {
  const { caster, sk, seen } = gate;
  let pushed = false;
  if (opening) gate.departed = new Set();
  else {
    for (const unit of world.mechs) {
      if (unit.team === gate.team || !seen.has(unit.id)) continue;
      if (!zoneContains(gate, unit)) gate.departed.add(unit.id);
      else if (gate.departed.delete(unit.id) && !isMechIntangible(unit) && !(unit.shieldTimer > 0)) {
        if (queuePulseKnockback(unit, gate, sk.push, sk.radius, caster.id, world)) pushed = true;
      }
    }
    for (const m of fieldTargets(world, gate.team)) {
      if (!m || !m.alive || !seen.has(m.id)) continue;
      if (!zoneContains(gate, m)) gate.departed.add(m.id);
      else if (gate.departed.delete(m.id)) {
        if (pushFieldTarget(world, m, gate, sk.push, sk.radius + (m.r || 26))) pushed = true;
      }
    }
  }
  const hits = strikeArea(world, caster, sk, gate, { seen, heroesOnly: !opening });
  if (hits && !gate.triggered) {
    gate.triggered = true;
    if (!caster.dead && world.mechs.includes(caster)) growMech(world, caster, 1, 2);
  }
  if (!opening && (pushed || hits)) wave(world, gate, sk);
}

function impact(world, zone) {
  const { caster, sk, seen } = zone;
  // Water must already be present when a wave pushes. Evaporation reads
  // the previous surface and dries it only after that damage is computed.
  if (sk.id === 'flood') erodeRidge(world, zone);
  const repaired = sk.id === 'stone_q' && (mendRidge(world, zone) || mendRiverbed(world, zone));
  if (!repaired && sk.id === 'stone_q' && riverUnderfoot(world, zone)) {
    const prior = nearbyStone(caster, zone, zone.radius);
    const visible = rivalWitnessed(world, caster, zone);
    if (prior) zone.sharedTwig = visible && prior.visible;
    if (prior !== caster.lastRiverStone) caster.otherRiverStone = caster.lastRiverStone;
    caster.lastRiverStone = { x: zone.x, y: zone.y, visible };
    recordNote(world, caster, 'shore', zone);
  }
  if (sk.id !== 'drought_e') zone.delay = 0;
  const fromCaster = sk.id === 'stone' || sk.id === 'flood';
  strikeArea(world, caster, sk, zone, { seen, origin: zone.origin, forceFrom: fromCaster ? zone.origin : zone });
  zone.delay = 0;
  if (sk.id !== 'venom' || zone.center) wave(world, zone, sk);
  // Repair keeps the ordinary hit but spends the stone on the joint.
  // Do not leave a second, wider dry patch hovering over the surface.
  if (repaired) zone.life = 0;
  return repaired;
}

// Only the host advances timers and deals damage. The network view gets
// the visible area, wind-up and remaining life, never the victim sets.
export function stepBeastSkills(world, dt) {
  const zones = world.zones;
  let prune = false, erosion = false;
  if (world.dams) followTide(world);
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    const { sk, caster, kind } = z;
    let active = dt;
    if (z.delay > 0) {
      if (z.delay > dt + 1e-8) { z.delay -= dt; continue; }
      active = Math.max(0, dt - z.delay);
      const wash = touchRiverbed(world, z);
      if (impact(world, z)) prune = true;
      if (wash && washAway(world, z, wash)) prune = true;
      if (world.state !== 'playing') return;
    }
    if (kind === 'dry' && !z.steamed && !((z.nextProbe || 0) > world.simTime)) {
      heatContact(world, z, z.radius);
      z.nextProbe = world.simTime + .2;
    }
    // A neutral print has no caster, delayed proc or hit ledger.
    if (z.team === -1) {
      if (z.life > 0 && (z.artId === 'notch' ||
          (world.practice?.roam && (z.artId === 'causeway' || z.artId === 'breach')))) continue;
      stepAir(world, z, active);
      z.life -= z.artId === STUBBLE.id ? active * regrowthRate(world, z) : active;
      if (z.life <= 1e-8 || eroded(world, z)) {
        if (z.span) erosion = true;
        zones.splice(i, 1);
      }
      continue;
    }
    z.elapsed += active;
    if (kind === 'dance' || kind === 'intercept') {
      if (caster.dead || !world.mechs.includes(caster)) { zones.splice(i, 1); continue; }
      z.x = caster.x;
      z.y = caster.y;
      if (kind === 'intercept') intercept(world, z);
      else if (z.beats < 3 && z.elapsed + 1e-8 >= (z.beats + 1) * sk.step) {
        z.beats++;
        caster.skillCooldowns[0] = 0;
        blessCircle(world, caster, sk);
        strikeArea(world, caster, sk, z);
        if (caster.id === world.localMechId) world.pushSound?.('danceStep');
        emitShockwave(world, z.x, z.y, sk.radius, sk.color, sk.id, {
          team: caster.team, radius: 11, alpha: .9, beatOwner: caster.kind === 'remote' ? caster.playerId : undefined,
        });
      }
    } else if (kind === 'gate') {
      guardGate(world, z);
    } else if (kind === 'marsh') {
      for (const unit of world.mechs) {
        if (unit.team !== z.team && !(unit.graceTimer > 0) && !isMechIntangible(unit) && zoneContains(z, unit) && isOnWater(world, unit)) {
          unit.woundTimer = Math.max(unit.woundTimer || 0, .35);
        }
      }
      for (const m of world.minions || []) {
        if (m && m.alive && m.team !== z.team && zoneContains(z, m) && isOnWater(world, m)) {
          slowMinion(m, .35);
        }
      }
    } else if (sk.id === 'drought' && z.beats < 2 && z.elapsed + 1e-8 >= (z.beats + 1) * sk.step) {
      z.beats++;
      strikeArea(world, caster, sk, z, { origin: z.origin });
      wave(world, z, sk);
    }
    if (z.sharedTwig !== undefined && z.life > 2 && z.life - active <= 2) {
      z.twig = true;
      recordNote(world, caster, 'twig', z);
    }
    z.life -= kind === 'flood' ? waterLoss(world, z, active) : active;
    if (z.life <= 1e-8) {
      if ((z.twig || z.trace || z.crossing) && settleRiverbed(world, z)) prune = true;
      if (kind === 'recall' && !z.flight.returned) {
        returnQuills(world, caster, sk, z.flight);
        prune = true;
      }
      zones.splice(i, 1);
    }
    if (world.state !== 'playing') return;
  }
  // An expired pin or eroded surface may already have taken its turn.
  if (prune) world.zones = zones.filter(z => z.life > 0);
  if (erosion) surveyDams(world);
}

export function landBeastSkill(world, caster, sk, angle) {
  if (sk.id === 'stone_e') {
    const bank = world.zones.find(z => z.kind === 'bank' && (z.team === caster.team || z.team === -1) &&
      zoneContains(z, caster));
    if (bank) {
      applyTacticalBuff(world, caster, { shieldDur: sk.shieldDur });
      caster.featHits = (caster.featHits || 0) + 1;
      if (bank.team === -1 && bank.artId === 'earth_boar') recordNote(world, caster, 'mound');
    }
  }
  if (sk.id === 'coil_e') {
    caster.tailReadyTimer = sk.speedDur;
    caster.hasteTimer = Math.max(caster.hasteTimer || 0, sk.speedDur);
  }
  if (sk.healHp) blessCircle(world, caster, sk);
  const hits = strikeArea(world, caster, sk, caster, { angle });
  if (sk.id === 'hunt_q' || sk.id === 'hunt') {
    const hoof = { team: caster.team, angle: normalizeAngle(angle ?? caster.angle), wet: isOnWater(world, caster) };
    emitShockwave(world, caster.x, caster.y, sk.radius, sk.color, sk.id, { team: caster.team, radius: 11, alpha: .9, hoof });
  } else wave(world, caster, sk);
  return hits;
}

function castDash(world, me, plan) {
  const { sk, angle, reach } = plan;
  if (sk.id === 'quill_e') {
    strikeArea(world, me, sk, me);
    applyTacticalBuff(world, me, sk);
    wave(world, me, sk);
  }
  triggerUnitDash(world, me, angle, reach, sk.dashDur, sk);
  if (!sk.impact) return;
  const x = me.x + me.dashVx * me.dashTimer;
  const y = me.y + me.dashVy * me.dashTimer;
  me.landing = { skill: sk, radius: sk.radius, x, y, angle };
  if (world.duelMode) world.pushNetFx('takeoff', me.playerId ?? -1, x, y, {
    heroIdx: me.heroIdx, slot: sk.slot, team: me.team, radius: sk.radius,
  });
}

function castLines(world, caster, sk, lines) {
  const pins = sk.aim === 'fan';
  const style = pins ? 'spine' : sk.aim === 'fork' ? 'fork' : sk.id === 'warden_q' ? 'clawhook' : 'hook';
  const hits = strikeLines(world, caster, sk, lines, style);
  if (hits && sk.coiled && !caster.dead) growMech(world, caster, 1, 2);
  if (!pins) return;
  const flight = { origin: { x: caster.x, y: caster.y } };
  for (const line of lines) {
    const z = place(world, caster, sk, { x: line.x2, y: line.y2 });
    if (sk.field === 'recall') z.life = z.maxLife = sk.delay;
    z.flight = flight;
  }
}

export function castBeastSkill(world, me, skill, input, aimDistance = null) {
  const plan = planArt(world, me, skill.slot, input, false, aimDistance);
  const { sk, points, lines, angle, target } = plan;
  if (sk.aim === 'spot' && ['bank', 'dry', 'flood', 'marsh'].includes(sk.field) && points.length) {
    reserveLanding(world.zones, me, sk, points[0]);
  } else {
    // A path shares one hit ledger across its entire wave.
    world.zones = world.zones.filter(z => z.caster !== me || z.sk.id !== sk.id);
  }
  me.castAimAngle = plan.directional || Number.isFinite(input) ? angle : null;
  startCastMotion(me, sk.slot === 2 ? .28 : .22);
  world.addCastFlare?.(me.x, me.y, sk.color, plan.directional ? angle : null, sk.dashDist ? 'dash' : sk.id);
  if (sk.dashDist) {
    castDash(world, me, plan);
  } else if (lines.length) {
    castLines(world, me, sk, lines);
  } else if (sk.id === 'longevity_e') {
    applyTacticalBuff(world, target, sk, me);
    target.graceSource = me.id;
    target.graceTimer = sk.duration;
    target.graceHp = sk.rescueHp;
    target.graceHaste = sk.speedDur;
    target.graceExtended = false;
    if (target !== me) sendArc(world, me, target, sk.color, 'blessing', .33);
    wave(world, target, sk, 85);
  } else if (sk.id === 'longevity' || sk.id === 'dance_e' || sk.id === 'venom_e') {
    if (sk.teamRadius) blessCircle(world, me, sk);
    if (sk.dmg) strikeArea(world, me, sk, me);
    if (sk.slot !== 2) wave(world, me, sk);
  } else {
    const seen = new Set();
    const origin = { x: me.x, y: me.y };
    for (const point of points) {
      const zone = place(world, me, sk, point, seen);
      if (sk.id === 'stone_q') sendArc(world, me, point, sk.color, 'pebble', sk.windup);
      zone.origin = origin;
      if (point.contact) zone.contact = point.contact;
      if (plan.crossing && point === points.at(-1)) zone.crossing = plan.crossing;
      if (sk.id === 'venom') zone.center = point.center;
      if (sk.id === 'warden_e') {
        blessCircle(world, me, sk);
        wave(world, me, sk);
      } else if (sk.id === 'warden') {
        guardGate(world, zone, true);
      } else if (sk.id === 'hunt_e') {
        intercept(world, zone);
      } else if (sk.id === 'coil') {
        for (const other of world.mechs) {
          if (other.team === me.team || isMechIntangible(other) || other.shieldTimer > 0) continue;
          if (Math.hypot(me.x - other.x, me.y - other.y) <= sk.radius) {
            other.voltStunTimer = Math.max(other.voltStunTimer || 0, sk.slowDur);
          }
        }
        for (const m of world.minions || []) {
          if (!m || !m.alive || m.team === me.team) continue;
          if (Math.hypot(me.x - m.x, me.y - m.y) <= sk.radius + (m.r || 16)) {
            slowMinion(m, sk.slowDur);
          }
        }
      }
    }
  }
  if (!world.practice && me.kind === 'remote' && me.playerId >= 0 && me.id !== world.localMechId) {
    world.pushNetFx('kit', me.playerId, me.x, me.y, sk.slot);
  }
  if (sk.slot === 2) {
    const radius = sk.aim === 'aura' && !sk.windup ? (sk.teamRadius || sk.radius) : 88;
    wave(world, me, sk, radius);
    if (me.id === world.localMechId) world.pushVibrate?.(14);
  }
}
