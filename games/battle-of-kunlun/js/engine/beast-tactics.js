import { crossingAim, quillPlay, stonePlay } from './archer-tactics.js';
import { ARENA_FOUNTAINS, COMBAT_DEPTH_CONFIG, HEAD_R, currentBasicAttack } from '../core/constants.js';
import { evolvedArt } from '../core/beast-arts.js';
import { planArt } from '../core/art-targets.js';
import { inTowerRing } from '../core/lanes.js';
import { needsTowerShield, towerCover } from '../core/siege.js';
import { getMechTier, skillCooldown } from '../core/roster.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { chosenReach, isOnWater } from '../core/valley.js';

// Steering judges a moving path. Coiling exposes a stationary beast instead.
function safeToCoil(me, threats) {
  const covers = zone => Math.hypot(me.x - zone.x, me.y - zone.y) <= zone.r + 42;
  if (threats.bossAoes?.some(covers) || threats.mineZones.some(covers)) return false;
  if (threats.structureHazards?.some(h => h.laserR > 0 && Math.hypot(me.x - h.x, me.y - h.y) <= h.laserR)) return false;
  return !threats.arrows.some(a =>
    pointToSegmentDistSq(me.x, me.y, a.x, a.y, a.nx2, a.ny2) <= (a.r + 16) ** 2);
}

// Test the landing rather than the victim: a body may stop a rush
// outside the circle, while a leap can clear the front line entirely.
function exposedDive(world, me, point) {
  return world.structures?.some(s => s.kind === 'turret' && !s.destroyed && s.team !== me.team &&
    inTowerRing(s, point) && (s.lockedTargetId === me.id || !towerCover(world, s)));
}

// Reuse the same visible target and physical landing at both ends of
// the windup. A defender can break pursuit by reaching cover in time.
export function canFinishHunt(world, me) {
  const { target, end, sk } = planArt(world, me, 2, null, true);
  if (!target || target.hp > target.maxHp * .5 || (me.hp < me.maxHp * .35 && target.hp > sk.dmg)) return false;
  const spring = ARENA_FOUNTAINS[1 - me.team];
  return Math.hypot(end.x - spring.x, end.y - spring.y) > spring.r && !exposedDive(world, me, end);
}

// Only consider a visible opponent already chosen for the bite. A
// mid-air bite can finish the target or set up a half-health landing.
export function waitForPounce(world, me, preyId) {
  if (!me.landing || preyId == null) return false;
  const prey = world.mechs.find(unit => unit.id === preyId);
  if (!prey || me.preyUntil?.get(prey) >= world.simTime) return false;
  const bite = currentBasicAttack(me).dmg * getMechTier(me).basicMult * COMBAT_DEPTH_CONFIG.spellbladeDmgMult;
  const aboveHalf = prey.hp - prey.maxHp / 2;
  return prey.hp > bite && !(aboveHalf > 0 && aboveHalf <= bite);
}

// Retreat only along the route to the spring. A tactical retreat
// must not chase a foe, leap into a tower or dash into a blockade.
export function retreatPounce(world, me, plan, threats, angle) {
  if (me.skillCooldowns[0] > 0 || me.dashTimer > 0 || me.abilityWindup > 0 || plan.nearestOppDist >= 450) return false;
  const { end } = planArt(world, me, 0, angle, true);
  const home = plan.target;
  return Math.hypot(end.x - home.x, end.y - home.y) + 108 < home.dist &&
    !world.structures?.some(s => s.team !== me.team && !s.destroyed && inTowerRing(s, end)) &&
    !threats.enemies.some(t => Math.hypot(t.x - end.x, t.y - end.y) < Math.min(t.dist, 310));
}

// A short pounce can clear a pair without jumping past the front guard.
function pounceWave(world, me, q) {
  if (me.returningToSpring) return null;
  const wave = [];
  for (const u of world.minions || []) {
    if (!u.alive || u.team === me.team || Math.hypot(u.x - me.x, u.y - me.y) > q.dashDist + q.radius ||
        world.hasSight?.(me.team, u) === false || lineBlockedByWalls(me.x, me.y, u.x, u.y, world.obstacles)) continue;
    wave.push(u);
  }
  if (wave.length < 2) return null;
  for (const u of wave) {
    const aim = Math.atan2(u.y - me.y, u.x - me.x);
    const distance = Math.max(8, Math.min(q.dashDist, Math.hypot(u.y - me.y, u.x - me.x) - 42));
    const { end } = planArt(world, me, 0, aim, true, distance);
    if (wave.filter(m => Math.hypot(m.x - end.x, m.y - end.y) <= q.radius).length < 2 ||
        exposedDive(world, me, end) || world.structures?.some(s =>
          s.team !== me.team && s.kind === 'base' && inTowerRing(s, end))) continue;
    return { aim, distance };
  }
  return null;
}

// Bots use the same visible targets and three buttons as a person.
// Reserve the second half of a combo until its field is active.
export function chooseBeastArt(world, me, kit, plan, threats, steering, wall, objective, danger) {
  const tier = getMechTier(me);
  const q = evolvedArt(kit[0], tier), e = evolvedArt(kit[1], tier), f = evolvedArt(kit[2], tier);
  const [first, second, last] = me.skillCooldowns;
  const foe = plan.nearestOpp;
  const d = foe && !foe.intangible ? plan.nearestOppDist : Infinity;
  const target = objective && (wall || d > 480) ? objective : d < 550 ? foe : objective;
  if (target === objective && target) wall = false;
  const range = target ? Math.hypot(me.x - target.x, me.y - target.y) : Infinity;
  const angle = target ? Math.atan2(target.y - me.y, target.x - me.x) : null;
  const building = target?.kind === 'turret' || target?.kind === 'base';
  const hp = me.hp / Math.max(1, me.maxHp);
  const close = d < 220;
  const threatened = danger || (hp < .42 && close);
  const ready = !(me.dashTimer > 0 || me.castAnimTimer > 0);
  const canQ = ready && first <= 0;
  const canE = ready && second <= 0;
  const canF = ready && last <= 0 && !(me.abilityWindup > 0);
  let ally;
  const careReach = Math.max(330, e.teamRadius || 0, f.teamRadius || 0);
  for (const a of threats.allies) {
    if (a.hpPct < (ally?.hpPct ?? .84) && a.dist < careReach && !a.resting) ally = a;
  }
  const reserveAid = building && me.role === 'support' && threats.allies.some(a => a.dist < careReach);
  const disengage = d < 380 && (hp < .35 || (hp < .55 && foe.hpPct > .75 && !ally && danger));
  const areas = world.zones || [];
  const nearTarget = z => z.team === me.team && z.life > 0 && target &&
    Math.hypot(z.x - target.x, z.y - target.y) < z.radius + 52;
  let slot = -1;
  let settle = false;
  let aim = angle, distance = null;

  const canAid = me.ownSkill === 'dance' || me.ownSkill === 'longevity';
  if (me.abilityWindup > 0 && (!canAid || me.abilityWindup <= .32)) {
    slot = 2;
    if (me.ownSkill === 'stone' && !wall && d <= f.range) aim = crossingAim(world, me, foe, f) ?? angle;
  } else if (ready) switch (me.ownSkill) {
    case 'stone':
    case 'quill': {
      const play = me.ownSkill === 'stone' ? stonePlay : quillPlay;
      const action = play(world, me, threats, {
        foe, d, hp, canQ, canE, canF, q, e, f, target, angle, range, wall,
      });
      if (action) ({ slot, aim, distance = null } = action);
      break;
    }
    case 'venom': {
      const exposed = d < e.radius && !wall && (foe.role === 'assassin' || foe.role === 'warrior');
      const pull = canE && d < e.radius && !wall && isOnWater(world, foe, null, me.team) &&
        (!exposed || foe.hpPct < .3 || d < 118);
      const spreading = areas.some(z => z.kind === 'marsh' && z.delay > 0 && nearTarget(z));
      if (pull && !spreading && hp > .48 && !exposed && d > 146) slot = 1;
      else if (canQ && range <= q.range && !wall) slot = 0;
      else if (pull && !spreading) slot = 1;
      else if (canF && d <= f.range && !wall && !spreading) slot = 2;
      else if (canE && !spreading && !wall && d < 130) slot = 1;
      break;
    }
    case 'drought':
      if (canE && d < e.range && isOnWater(world, foe, null, me.team) && !wall) slot = 1;
      else if (canQ && range <= q.range && !wall) {
        slot = 0;
        if (target === foe) aim = null;
      } else if (canF && d <= f.range && !wall) slot = 2;
      else if (canE && range < e.range && !wall) slot = 1;
      break;
    case 'warden': {
      const inReach = canF && d <= f.radius;
      const pressed = inReach && (hp < .43 || (ally?.hpPct < .4 && ally.dist < e.radius) ||
        threats.enemies?.some(u => !u.intangible && u.id !== foe.id && u.dist <= f.radius));
      const finish = inReach && !foe.shield && foe.hpPct <= .16;
      // Give a lone catch time to take a follow-up. Don't send a fleeing
      // opponent to safety or drag fresh attackers onto an injured ally.
      const justHooked = first > skillCooldown(q, me) - 1.65;
      if (finish || pressed) slot = 2;
      else if (canE && (needsTowerShield(world, me, e.teamRadius) ||
        (threatened && d < 340) || (d < 350 && ally && ally.dist < e.radius))) slot = 1;
      else if (canQ && range < q.range && !wall && !areas.some(z => z.kind === 'gate' && nearTarget(z))) slot = 0;
      else if (canE && d < e.radius + 40) slot = 1;
      else if (inReach && !justHooked) slot = 2;
      break;
    }
    case 'flood': {
      const wet = foe && isOnWater(world, foe, null, me.team);
      const spring = areas.some(z => z.artId === 'flood_e' && z.delay > 0 && nearTarget(z));
      if (canE && range <= e.range && !wall && (!wet || !canQ)) slot = 1;
      else if (canQ && !wall && range < q.dashDist + q.radius * .63 && !spring) slot = 0;
      // Do not wash a target out of a spring before the horns connect.
      else if (canF && !spring && range <= f.range && !wall &&
        (!close || threatened || foe.hpPct < .38 || target === objective)) slot = 2;
      break;
    }
    case 'coil':
      if (canE && disengage) { slot = 1; aim = angle + Math.PI; }
      else if (canQ && me.tailReadyTimer > 0 && range <= q.coiledRange && !wall) slot = 0;
      else if (canF && d < f.radius) slot = 2;
      else if (canQ && !wall && range <= q.range) slot = 0;
      else if (canQ && !wall && !threatened && hp > .5 && target === foe &&
        d > q.range && d <= q.coiledRange && safeToCoil(me, threats)) settle = true;
      else if (canE && !wall && !disengage && d < 440 && (d < 279 || canQ) &&
        !exposedDive(world, me, planArt(world, me, 1, angle, true).end)) slot = 1;
      break;
    case 'hunt': {
      const incoming = canE && threats.arrows.some(a =>
        Math.hypot(a.nx1 - me.x, a.ny1 - me.y) < e.radius + 45 || Math.hypot(a.x - me.x, a.y - me.y) <= e.radius);
      // The leap selects the lowest health fraction, even behind a healthy
      // frontliner. Use that exact footprint for both the chase and its risk.
      const chase = canF && plan.nearestOppDist <= f.dashDist && canFinishHunt(world, me);
      const bite = canQ && !wall && range < q.dashDist + q.radius * .6 &&
        !exposedDive(world, me, planArt(world, me, 0, angle, true).end);
      if (canE && (incoming || (threatened && close))) slot = 1;
      else if (bite && target === foe && foe.hpPct <= .5) slot = 0;
      else if (chase) slot = 2;
      else if (canQ && disengage && foe.hpPct > .38) { slot = 0; aim = angle + Math.PI; }
      else if (bite) slot = 0;
      else if (canE && d < 310 && first > 1) slot = 1;
      else if (canQ && d > 475 && !danger && hp > .4 && !world.practice) {
        const gather = pounceWave(world, me, q);
        if (gather) { slot = 0; aim = gather.aim; distance = gather.distance; }
      }
      break;
    }
    case 'dance': {
      const closeToAlly = ally && ally.dist < q.radius * .8;
      const underAttack = needsTowerShield(world, me, e.teamRadius) ||
        (ally && ally.dist < e.teamRadius && (ally.frosted || ally.hpPct < .3 ||
          threats.arrows.some(a => Math.hypot(a.nx1 - ally.x, a.ny1 - ally.y) < 64)));
      const between = ally && d < 435 && (foe.x - me.x) * (ally.x - me.x) + (foe.y - me.y) * (ally.y - me.y) < 0;
      if (canE && (underAttack || (between && !closeToAlly && d < e.radius))) slot = 1;
      else if (canF && closeToAlly && ally.hpPct > .31 && hp > .5) slot = 2;
      else if (canQ && ally && (reserveAid || (closeToAlly && ally.hpPct < .5))) {
        slot = 0;
        aim = Math.atan2(ally.y - me.y, ally.x - me.x);
      } else if (canQ && ally && !closeToAlly) {
        // Land between the two when possible. Jumping all the way
        // through the wounded ally leaves the pursuer a free path.
        const strike = d < 375 && (!between || d < q.radius);
        const x = ally.x - me.x + (strike ? (foe.x - ally.x) * .32 : 0);
        const y = ally.y - me.y + (strike ? (foe.y - ally.y) * .32 : 0);
        const toward = Math.atan2(y, x);
        const step = chosenReach(q.dashDist, Math.hypot(x, y));
        const { end } = planArt(world, me, 0, toward, true, step);
        if (Math.hypot(ally.x - end.x, ally.y - end.y) <= q.teamRadius) {
          slot = 0;
          aim = toward;
          distance = step;
        }
      }
      if (slot !== -1) break;
      if (canE && (d <= e.radius || (ally && ally.dist < e.teamRadius && d < 450))) slot = 1;
      else if (canF && ((ally && ally.dist < f.teamRadius + 20) || d < f.radius)) slot = 2;
      else if (canQ && !reserveAid && !closeToAlly && ((d < 195 && !wall) ||
          (target !== foe && range > 235 && range < q.dashDist + 99 && !wall))) {
        slot = 0;
        if (d < 195) aim = angle + Math.PI;
      }
      break;
    }
    case 'longevity': {
      const reach = ally && ally.dist <= q.dashDist;
      const rush = reach && ally.dist > q.teamRadius && ally.hpPct >= .24 && !threatened;
      if (canQ && (rush || (second > 0 && reach && ally.hpPct < .28)) &&
          !exposedDive(world, me, planArt(world, me, 0, null, true).end)) {
        slot = 0;
        aim = null;
      } else if (canE && Math.min(hp, ally?.hpPct ?? 1) < .51 && (danger || d < 490)) slot = 1;
      else if (canF && ((ally && ally.dist < f.teamRadius && ally.hpPct < .66) || hp < .54)) slot = 2;
      else if (canQ && (ally || d < 210 || (!reserveAid && range > 235 && range < q.dashDist + 40 && !wall &&
        (hp < .76 || target === objective || threats.allies.some(a => a.dist < 260))))) {
        slot = 0;
        if (ally) aim = ally.dist > q.dashDist ? Math.atan2(ally.y - me.y, ally.x - me.x) : null;
        else if (hp < .52 || d < 196) aim = angle + Math.PI;
      }
      break;
    }
  }
  // A held rescue has a purpose as soon as a partner is hurt. If the
  // normal landing is under fire, use the rim of the heal from cover.
  if (canAid && slot === 0 && ally) {
    const safe = end => Math.hypot(ally.x - end.x, ally.y - end.y) <= q.teamRadius && !exposedDive(world, me, end);
    if (!safe(planArt(world, me, 0, aim, true, distance).end)) {
      aim = Math.atan2(ally.y - me.y, ally.x - me.x);
      distance = chosenReach(q.dashDist, ally.dist - q.teamRadius + 26);
      if (!safe(planArt(world, me, 0, aim, true, distance).end)) {
        slot = -1;
        distance = null;
      }
    }
  }
  // Land on the near side of a building, close enough for both the
  // impact and the next swing. Keep rescues and escape bearings intact.
  if (slot === 0 && building && q.dashDist && q.impact && distance == null && aim === angle &&
      !(ally && me.role === 'support')) {
    const reach = Math.min(q.radius, currentBasicAttack(me).range) - HEAD_R;
    distance = chosenReach(q.dashDist, range - (target.r || 36) - reach);
  }
  if (slot === 2 && f.aim === 'prey') aim = null;
  return { sk0: q, sk1: e, wantsS1: slot === 0, wantsS2: slot === 1, wantsUlt: slot === 2, aim, distance, throttle: settle ? 0 : 1 };
}
