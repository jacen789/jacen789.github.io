// Use the same information a pilot has: the line-up, the tide, the
// exposed bed and visible stones. No private span, owner or dam lookup.
import {
  ENEMY_ABILITY_TIMING, HERO_KITS, HERO_ROSTER, MECH_BASE_SPEED,
  RIVER_STEPS, WORLD_W, favorsWater, riverPoint, riverWidth,
} from '../core/constants.js';
import { visibleApproachingWave } from '../core/battle-guide.js';
import { planArt } from '../core/art-targets.js';
import { lineBlockedByWalls } from '../core/math.js';
import { inTowerRing } from '../core/lanes.js';
import { visibleZone } from '../core/observations.js';
import { riverReach } from '../core/river-current.js';
import { forecastLevel } from '../core/river-weather.js';
import { JOINT_REACH, LOW_WATER, SCOUR_LEVEL, nearbyStone } from '../core/riverbed.js';
import { dashEnd, riverUnderfoot } from '../core/valley.js';
import { crossingRoute } from './crossings.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const aim = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const along = p => (p.x + p.y - WORLD_W) * Math.SQRT1_2;
const [stone, , bridge] = HERO_KITS.stone;
const settle = bridge.duration + bridge.windup + bridge.step * 2;
const bank = (u, team) => riverPoint(u, (team ? -1 : 1) * (riverWidth(u) + 43));

// A mage's ordinary attacks care about every step. A leap, shot or
// shock only needs water for one turn. Never score hidden positions.
export function waterValue(hero) {
  if (!hero) return 0;
  if (hero.role === 'mage') return favorsWater(hero.skill) ? 2 : -2;
  const kit = HERO_KITS[hero.skill];
  if (kit[0].wetHeal) return 1.5;
  if (kit[0].landingPush) return 1;
  return kit[0].waterPierce || kit[1].waterDashDist ? .75 : 0;
}

export function wantsRiver(world, team) {
  let net = 0;
  for (const u of world.mechs || []) {
    net += waterValue(HERO_ROSTER[u.heroIdx]) * (u.team === team ? 1 : -1);
  }
  return net;
}

function exposed(world, me, p) {
  return world.structures?.some(s => !s.destroyed && s.team !== me.team && inTowerRing(s, p));
}

// Sample from the ledge and the two banks of the side ford. The actor
// chooses a shore, not a recipe: an old stone or a gap wins over a new site.
const shores = [RIVER_STEPS[0] + 146, RIVER_STEPS[2] - 350, RIVER_STEPS[2] - 108];
const labels = { lay: '衔石垒洲', stage: '候洲就岸', close: '填海筑堤', mend: '补堤截流', open: '破堤引水', scout: '循岸寻堤' };
const urgent = new Set(['defend_base', 'defend_tower', 'fountain', 'withdraw', 'siege_base', 'drop']);

function settling(world, me, point) {
  for (const z of world.zones) {
    if (z.life <= 0) continue;
    if (z.artId === 'sandbar' && gap(z, point) <= stone.radius && visibleZone(world, me.team, z)) return true;
    if (z.caster !== me) continue;
    if ((z.sharedTwig != null || z.twig) && gap(z, point) <= stone.radius) return true;
    if (z.crossing && gap(point, z.crossing.anchor) <= stone.radius) return true;
  }
  return false;
}

function course(world, me) {
  const build = me.ownSkill === 'stone';
  const wet = wantsRiver(world, me.team);
  if (build ? wet > -1 : wet < .5) return;
  const [q, e, f] = me.skillCooldowns;
  const now = world.simTime, dry = world.dryBanks || 0;
  const drum = me.ownSkill === 'pulse';
  const low = world.weather.level <= LOW_WATER;
  if (world.weather.level < SCOUR_LEVEL && forecastLevel(now + 1) > Math.max(LOW_WATER, world.weather.level)) return;
  let closed = dry, broken = 0, pending = 0, best, cost = Infinity;
  // A distant scout trip needs a useful low-water interval left at
  // arrival. A bar made *after* high water can survive into the ebb.
  function consider(point, intent, credit) {
    const reach = riverReach(point.x, point.y);
    if (!reach) return;
    if (build && intent !== 'mend' && (closed & reach)) return;
    if (!build && !(dry & reach) && (low || (broken & reach))) return;
    const fix = intent === 'mend', stage = intent === 'stage', finish = stage || intent === 'close';
    const ready = build ? (finish ? f : q) : drum ? Math.max(q, e) : f;
    const dist = gap(me, point);
    const travel = Math.max(0, dist - (drum ? 190 : 345)) / MECH_BASE_SPEED;
    // Rejoin the team between casts. Do not march out to wait for a cooldown.
    const prepare = stage ? Math.max(travel, point.life) : travel;
    if (ready > prepare + .65) return;
    let delay = Math.max(prepare + .4, ready);
    if (build && !fix) {
      if (!finish) delay += (nearbyStone(me, point, stone.radius) ? 0 : stone.cd) + stone.duration;
      delay = Math.max(delay, f) + (me.abilityWindup || ENEMY_ABILITY_TIMING.windup) + settle;
    }
    // Ebb can be anticipated, even before any exposed bed is visible.
    // Reject a crossing that would wash out before buying a useful turn.
    const horizon = now + delay;
    if (low || forecastLevel(horizon) <= LOW_WATER) {
      if (forecastLevel(horizon + 6) > LOW_WATER) return;
    } else if (forecastLevel(horizon + (build && !fix ? 52 : 16)) > LOW_WATER) return;
    if (!stage && (finish || fix || intent === 'open') && point.life <= delay) return;
    if (exposed(world, me, point)) return;
    const score = dist - credit;
    if (score >= cost) return;
    const u = along(point);
    const feet = build && !fix ? bank(u, me.team) : point;
    if (exposed(world, me, feet)) return;
    cost = score;
    best = { x: feet.x, y: feet.y, point: { x: point.x, y: point.y }, intent, reach, kind: 'river',
      label: labels[intent] };
  }

  for (const z of world.zones) {
    if (z.life <= 0) continue;
    if ((z.artId === 'causeway' || z.artId === 'breach') && visibleZone(world, me.team, z)) {
      const reach = riverReach(z.x, z.y);
      closed |= reach;
      if (z.artId === 'breach') broken |= reach;
    }
    // The last step is still falling. No need to build a second dam
    // at this end while the first one is settling.
    if (build && z.caster === me && z.crossing) {
      const middle = z.crossing.stones[1];
      closed |= riverReach(middle.x, middle.y);
    }
  }
  if (!build && !closed) return;
  for (const z of world.zones) {
    if (z.life <= 0 || (build ? z.artId !== 'sandbar' && z.artId !== 'breach' :
        z.artId !== 'causeway') || !visibleZone(world, me.team, z)) continue;
    if (!build) {
      consider(z, 'open', 1500);
    } else if (z.artId === 'breach') {
      if (dry & riverReach(z.x, z.y)) continue;
      consider(z, 'mend', 1400);
    } else {
      consider(z, 'close', 1080);
      pending |= riverReach(z.x, z.y);
    }
  }
  if (build) {
    closed |= pending;
    for (const z of world.zones) {
      if (z.artId === 'stone_q' && z.life > 0 && z.team === me.team && (z.twig || z.sharedTwig != null)) {
        // A second stone takes a few seconds to settle. Move to the
        // bank while it sinks, without treating it as a finished bar.
        if (gap(me, z) < 620 && world.hasSight?.(me.team, z) !== false) consider(z, 'stage', 820);
        closed |= riverReach(z.x, z.y);
      }
    }
    for (const pt of [me.lastRiverStone, me.otherRiverStone]) {
      if (pt && world.hasSight?.(me.team, pt) !== false && riverUnderfoot(world, pt)) consider(pt, 'lay', 640);
    }
  }
  for (const sign of [-1, 1]) {
    const reach = sign < 0 ? 1 : 2;
    if (build ? closed & reach : !(dry & reach) || best?.intent === 'open') continue;
    for (const offset of shores) {
      const point = riverPoint(sign * offset);
      if (build) {
        const foot = bank(sign * offset, me.team);
        if (riverUnderfoot(world, point) &&
            !lineBlockedByWalls(point.x, point.y, foot.x, foot.y, world.obstacles, 24)) {
          consider(point, 'lay', 0);
        }
      } else if (world.hasSight?.(me.team, point) === false) {
        consider(point, 'scout', 0);
      }
    }
  }
  return best;
}

// Route through the normal lane planner. A signal, a defensive assignment
// or a real siege wins immediately, even midway through a rotation.
export function riverOrder(world, me, state, target, nearest, defend, pressure) {
  if (!state || world.practice || !world.weather || !world.zones || !me.skillCooldowns ||
      !(me.kind === 'bot' || world.aiEnabled || me.linkPilot) || !(world.simTime > 8) ||
      me.hp < me.maxHp * .54 || me.returningToSpring || me.recallTimer > 0 ||
      defend?.underAttackCd > 0 || nearest < 315 || target?.defending ||
      urgent.has(target?.kind)) return;
  const now = world.simTime;
  if (state.bankMask !== world.dryBanks || !(state.surveyAt > now)) {
    state.bankMask = world.dryBanks;
    state.surveyAt = now + .38;
    state.river = course(world, me);
  }
  const job = state.river;
  if (!job) return;
  job.dist = gap(me, job);
  if (job.dist > 400 && defend && visibleApproachingWave(world, defend) &&
      !world.mechs.some(a => a !== me && a.team === me.team && !a.dead && !a.recallTimer &&
        !a.returningToSpring && gap(a, defend) < 460)) return;
  if (job.intent === 'stage' && (pressure || nearest < 480 || target?.kind === 'neutral_boss' ||
      (target?.inPosition && target.kind === 'clear_wave'))) return;
  const local = gap(me, job.point) <= (me.ownSkill === 'pulse' ? 242 : stone.range);
  if (local && job.intent !== 'scout') return job;
  const opening = job.intent === 'open' || job.intent === 'scout';
  if (nearest < 550 || pressure || (target?.inPosition && target.kind !== 'bush' &&
      !(opening && target.kind === 'neutral_buff' && job.dist < 840)) ||
      (target?.kind === 'neutral_boss' && target.dist < 620)) return;
  // A visible stone justifies a longer journey than a scouting run.
  // A safe portal can bring the opposite bank within either budget.
  if (job.dist > 800) {
    if (now < 32 || me.hp < me.maxHp * .72 || (!(state.tourUntil > now) && now < state.restUntil)) return;
    const limit = job.intent === 'scout' ? 1350 : 2750;
    if (job.dist > limit && !(crossingRoute(world, me, job)?.distance <= limit)) return;
    if (job.intent === 'lay' && !world.dryBanks && !me.lastRiverStone && target &&
        gap(job, target) + job.dist > gap(me, target) + 1050) return;
    if (!(state.tourUntil > now)) {
      state.tourUntil = now + (job.dist / MECH_BASE_SPEED) * 1.45 + 3;
      state.restUntil = state.tourUntil + 18;
    }
  }
  // The route may briefly switch to a nearby camp as the last surveyed
  // point comes into view. Carry the reservation across that hand-off.
  if (opening && job.dist < 840) state.saveBreakUntil = now + 1.6;
  return job;
}

export function saveBreakSkill(me, plan) {
  if (me.ownSkill === 'pulse') plan.skill1 = plan.skill2 = false;
  else plan.phase = false;
}

// Keep the usual movement, basic attack and collision checks. Only the
// requested cast changes, and it must still be possible on this very tick.
export function playRiver(world, me, plan, threats, warned) {
  const job = plan.target, { intent, point } = job;
  if (me.voltStunTimer > 0 || me.impulse || warned(me, threats)) return;
  // Don't spend the only jump or wave on a passing animal.
  if ((intent === 'scout' || intent === 'open') && job.dist < 840 &&
      !threats.enemies.some(u => !u.intangible && u.dist < 550)) {
    saveBreakSkill(me, plan);
  }
  if (intent === 'scout' || world.hasSight?.(me.team, point) === false) return;
  if (intent === 'stage') {
    plan.phase = plan.skill1 = plan.skill2 = false;
    if (job.dist <= 32) plan.throttle = 0;
    return;
  }
  const d = gap(me, point), angle = aim(me, point);
  const [q, e, f] = me.skillCooldowns;
  if (intent === 'mend' || intent === 'lay') {
    if (q > 0 || d > stone.range || me.abilityWindup > 0) return;
    const cast = planArt(world, me, 0, angle, true, d);
    if (intent === 'mend' ? cast.repair?.artId !== 'breach' :
        cast.repair || settling(world, me, point) || !riverUnderfoot(world, cast.points[0]) || gap(cast.points[0], point) > 10) return;
    plan.skill1 = true;
    plan.skillAim1 = angle;
    plan.skillDistance1 = d;
    plan.reason = job.label;
    return;
  }
  if (intent === 'open' && me.ownSkill === 'pulse') {
    const step = HERO_KITS.pulse[1];
    if (me.landing || q > 0 || e > 0 || d > step.dashDist + 62 || me.abilityWindup > 0) return;
    const reach = Math.min(step.dashDist, Math.max(d, 10));
    const end = dashEnd(world, me, angle, reach, step, true);
    if (!knownStone(world, me, end) || warned(end, threats) || exposed(world, me, end) ||
        threats.enemies.some(u => !u.intangible && gap(u, end) < 235)) return;
    plan.skill1 = false;
    plan.skill2 = true;
    plan.skillAim2 = angle;
    plan.skillDistance2 = reach;
    plan.phase = false;
    plan.reason = '跃向堤缝';
    return;
  }
  const finish = intent === 'close';
  const skill = finish ? bridge : HERO_KITS.flood[2];
  if (f > 0 || d > skill.range + (finish ? 0 : skill.radius - 24)) return;
  const heading = finish ? bridgeHeading(world, me, job) : angle;
  if (!Number.isFinite(heading)) return;
  if (!finish) {
    const cast = planArt(world, me, 2, angle, true);
    if (!knownStone(world, me, point) || !cast.points.some(p => gap(p, point) < cast.sk.radius - 8)) return;
  }
  plan.throttle = 0;
  plan.phase = true;
  plan.skill1 = plan.skill2 = false;
  plan.ultAim = heading;
  plan.reason = job.label;
}

// Sidestepping a warning can spoil a centre shot during the windup.
// Test the two shoulders of the same visible bar against the actual bank.
const offsets = [0, -.12, .12, -.25, .25, -.4, .4];
function bridgeHeading(world, me, job) {
  const angle = aim(me, job.point);
  for (const offset of offsets) {
    const { crossing } = planArt(world, me, 2, angle + offset, true);
    if (!crossing) continue;
    const middle = crossing.stones[1];
    if (riverReach(middle.x, middle.y) === job.reach &&
        crossing.anchor.life > settle + (me.abilityWindup || ENEMY_ABILITY_TIMING.windup)) return angle + offset;
  }
}

function knownStone(world, me, foot) {
  return world.zones.some(z => z.artId === 'causeway' && z.life > 0 &&
    gap(foot, z) <= JOINT_REACH && visibleZone(world, me.team, z));
}

export function chargeJoint(world, me) {
  if (me.landing?.skill.id !== 'pulse_e' || me.landing.charged || me.skillCooldowns[0] > 0 ||
      world.practice || !knownStone(world, me, me.landing)) return false;
  return wantsRiver(world, me.team) > 0;
}
