import { ENEMY_ABILITY_TIMING, HEAD_R, MECH_BASE_SPEED, getHeroKit } from '../core/constants.js';
import { acrossPass, blocksRepair, MOUNTAIN_PASSES, passSide, seamAt } from '../core/mountain-passes.js';
import { lineBlockedByWalls, pointToSegmentDistSq, segmentIntersectsCapsule } from '../core/math.js';
import { planArt, wetSeam } from '../core/art-targets.js';
import { dashEnd, isOnWater } from '../core/valley.js';
import { isRaining, updateMatchWeather } from '../core/river-weather.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angleTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);

// A stone fired at the gate on the far side of the ridge is a reason
// to hurry back. Dodge it only if its actual flight crosses our route.
function unsafeLeg(world, team, from, to, threats) {
  const near = (p, r) => pointToSegmentDistSq(p.x, p.y, from.x, from.y, to.x, to.y) < r * r;
  return world.structures?.some(s => !s.destroyed && s.team !== team && near(s, s.attackRange + 55)) ||
    threats.bossAoes.some(z => near(z, z.r + HEAD_R)) ||
    threats.mineZones.some(z => near(z, z.r + HEAD_R)) ||
    threats.arrows.some(a => segmentIntersectsCapsule(from.x, from.y, to.x, to.y, a.x, a.y, a.nx2, a.ny2, a.r)) ||
    threats.sniperRays.some(a => segmentIntersectsCapsule(from.x, from.y, to.x, to.y, a.x1, a.y1, a.x2, a.y2, a.w));
}

function routeSaving(unit, pass, goal) {
  const edge = Math.hypot(pass.wall.x2 - pass.x, pass.wall.y2 - pass.y) + pass.wall.r + HEAD_R;
  const around = side => {
    const corner = acrossPass(pass, 0, side * edge);
    return distance(unit, corner) + distance(goal, corner);
  };
  return Math.min(around(1), around(-1)) - distance(unit, pass) - distance(pass, goal);
}

const GUARD_SAVING = 56;

function flank(goal, threats) {
  return threats.expert && (goal.kind === 'drop' || goal.kind === 'neutral_boss' ||
    (goal.kind === 'intercept' && goal.foe && threats.allies.some(a => distance(a, goal.foe) < 340)));
}

// Look ahead before a returning guard turns towards the old end of the
// ridge. A routine rotation still requires a much shorter detour.
function usefulCut(world, unit, goal, pass, threats) {
  const defence = goal.kind === 'defend_tower' || goal.kind === 'defend_base';
  const urgent = defence || flank(goal, threats);
  const gap = distance(unit, pass);
  if (world.obstacles?.[pass.wall.id] !== pass.wall || gap > (urgent ? 420 : 270)) return false;
  const near = passSide(pass, unit), far = passSide(pass, goal);
  if (near * far >= 0 || Math.abs(far) < 90 || Math.abs(near) < 48) return false;
  if (routeSaving(unit, pass, goal) <= (urgent ? GUARD_SAVING : 82)) return false;
  const lip = acrossPass(pass, Math.sign(near) * 56);
  const exit = acrossPass(pass, Math.sign(far) * 96);
  if (lineBlockedByWalls(unit.x, unit.y, lip.x, lip.y, world.obstacles, HEAD_R)) return false;
  if (unsafeLeg(world, unit.team, unit, pass, threats) || unsafeLeg(world, unit.team, pass, exit, threats)) return false;
  return !world.mechs.some(m => m.team === unit.team && m !== unit && !m.dead && distance(m, exit) < 85);
}

// An independent bot may spend movement on a shortcut. Never commit
// a human's abilities, jump into a live tower or set up under attack.
export function openShortcut(world, unit, strategy, threats) {
  const { target: goal, blockedByWall, nearestOppDist } = strategy;
  const drum = unit.ownSkill === 'pulse';
  if (unit.kind !== 'bot' || !(drum || unit.ownSkill === 'flood') || !unit.skillCooldowns) return;
  const [q, e, f] = unit.skillCooldowns;
  if (drum && unit.landing?.skill.id === 'pulse_e' && (unit.landing.charged || q <= 0) &&
      seamAt(world, unit.landing, false)) {
    return { angle: unit.angle, skill1: !unit.landing.charged, throttle: 0, target: goal, reason: '合鼓开山' };
  }
  if (!goal || !blockedByWall || goal.inPosition || goal.kind === 'fountain' ||
      strategy.kiting || unit.dashTimer > 0 || unit.voltStunTimer > 0 ||
      nearestOppDist < 365) return;
  if (!drum && f > 0) {
    const wave = world.zones?.find(z => z.caster === unit && z.contact && z.delay > 0);
    if (wave && usefulCut(world, unit, goal, wave.contact.pass, threats)) {
      return { angle: angleTo(unit, wave.contact.pass), throttle: 0, target: goal, reason: '等水破壁' };
    }
    return;
  }
  if (drum ? q > 0 || e > 0 : goal.kind !== 'defend_tower' && goal.kind !== 'defend_base' && !flank(goal, threats)) return;
  if (drum && unit.combatDelay > 0) return;
  const pass = MOUNTAIN_PASSES.find(p => usefulCut(world, unit, goal, p, threats));
  if (!pass) return;
  const angle = angleTo(unit, pass);
  const plan = { target: goal, angle, throttle: 0 };
  if (drum) {
    const sk = getHeroKit(unit.heroIdx)[1];
    const reach = Math.min(sk.dashDist, distance(unit, pass) + 56);
    const end = dashEnd(world, unit, angle, reach, sk);
    if (seamAt(world, end, false) !== pass) {
      if (distance(unit, pass) > sk.dashDist) {
        return { ...plan, throttle: 1, reason: '靠近石脉' };
      }
      return;
    }
    return { ...plan, skill2: true, skillAim2: angle, skillDistance2: reach, reason: '跃向石脉' };
  }
  // Only spend the stag's long cooldown for urgent defence or a contested objective. A spring
  // needs to hit the bank first. Recheck the water before starting F.
  const spring = world.zones.find(z => z.caster === unit && z.artId === 'flood_e' && distance(z, pass) < 68);
  // E itself starts the combat clock. Don't mistake the spring just
  // placed at the seam for an interruption by an opponent.
  if (unit.combatDelay > 0 && !spring) return;
  const wave = planArt(world, unit, 2, angle);
  const last = wave.points.at(-1);
  const contact = last?.contact;
  if (contact?.pass !== pass) return;
  // Approach during the same windup as any other F. Leave enough room
  // for a perpendicular strike and stop short of the solid face.
  const gap = distance(unit, pass);
  if (gap > 68 && Math.cos(angle - unit.angle) > .9) plan.throttle = 1;
  const ready = unit.abilityWindup || ENEMY_ABILITY_TIMING.windup;
  const rainEnds = !world.practice && isRaining(world.weather) &&
    !isRaining(updateMatchWeather({}, world.simTime + ready + last.delay));
  const wet = rainEnds ? isOnWater(world, contact) : wetSeam(world, contact);
  const springSkill = getHeroKit(unit.heroIdx)[1];
  if (!spring && !unit.abilityWindup) {
    const windup = ready + (wet ? 0 : springSkill.windup);
    const lost = MECH_BASE_SPEED * windup - gap;
    if (lost > 0 && routeSaving(unit, pass, goal) < lost + GUARD_SAVING) return;
  }
  if (wet) return { ...plan, phase: true, ultAim: angle, reason: '冲开山口' };
  if (e <= 0) {
    if (gap > springSkill.range) return { ...plan, reason: '靠近石脉' };
    return { ...plan, skill2: true, skillAim2: angle, skillDistance2: gap, reason: '引泉浸石' };
  }
  if (spring?.delay > 0) {
    return { ...plan, reason: '候涌泉' };
  }
}

// Use only a pursuer already seen by the team. Keep moving to safety
// and don't cut off allies who have yet to complete the same retreat.
export function closeBehind(world, unit, threat) {
  if (!world.openPasses || unit.ownSkill !== 'stone' || unit.kind !== 'bot' ||
      !threat || threat.intangible || threat.dist > 410 || unit.skillCooldowns[0] > 0 ||
      unit.dashTimer > 0 || unit.voltStunTimer > 0) return;
  for (const pass of MOUNTAIN_PASSES) {
    if (!(world.openPasses & pass.bit) || distance(unit, pass) > 215 || distance(threat, pass) > 280) continue;
    const side = passSide(pass, unit);
    if (side * passSide(pass, threat) >= 0 || blocksRepair(pass, unit) || blocksRepair(pass, threat)) continue;
    if (lineBlockedByWalls(unit.x, unit.y, threat.x, threat.y, world.obstacles, HEAD_R)) continue;
    if (world.mechs.some(m => m !== unit && !m.dead && m.team === unit.team && distance(m, pass) < 304 &&
      (blocksRepair(pass, m) || passSide(pass, m) * side < 0))) continue;
    return { skill1: true, skillAim1: angleTo(unit, pass), skillDistance1: distance(unit, pass), reason: '补山断追' };
  }
}
