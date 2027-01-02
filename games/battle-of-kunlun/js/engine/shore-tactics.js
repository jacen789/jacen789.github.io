import { AI_READY_HP_RATIO, BEAST_SPACING, favorsWater, HEAD_R, MECH_BASE_SPEED } from '../core/constants.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { isOnWater, waterSealed } from '../core/water-surface.js';
import { campGround, WILD_STRIKES } from '../core/wild-strike.js';
import { nearGateFire } from './ai-perception.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const towards = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);

// A second strike replaces this den's first one. Read the ground that
// will be underneath, not the colour of the old footprint. Other banks,
// even a rival's, still seal water. Include visible streams and auras.
function changesGround(world, point, field, previous, team) {
  return field === 'bank' ? isOnWater(world, point, previous, team)
    : !waterSealed(world, point, team) && !isOnWater(world, point, previous, team);
}

function clearStep(world, me, camp, p, threats) {
  return (p.x - camp.homeX) ** 2 + (p.y - camp.homeY) ** 2 < (camp.leashDist - 6) ** 2 &&
    pointToSegmentDistSq(camp.x, camp.y, me.x, me.y, p.x, p.y) >= (camp.r + HEAD_R - .1) ** 2 &&
    !lineBlockedByWalls(camp.x, camp.y, p.x, p.y, world.obstacles) &&
    !lineBlockedByWalls(me.x, me.y, p.x, p.y, world.obstacles, HEAD_R - .01) &&
    !nearGateFire(threats.structureHazards, p.x, p.y) &&
    !threats.blockers.some(b => gap(b, p) < BEAST_SPACING);
}

// Before the tell, bring the animal to a useful side of the shore. Once
// its feet plant, aim for the strip outside the hit but inside the patch.
// Sample only the selected hunt, never every animal or every frame.
function chooseStep(world, me, camp, skill, threats, reach, tell, previous) {
  const center = tell || camp;
  const heading = tell ? (gap(me, tell) > 6 ? towards(tell, me) : me.angle) : towards(camp, me);
  const p = { x: 0, y: 0 };
  let lowest = Infinity, best;
  for (let ring = 0; ring < (tell ? 1 : 2); ring++) {
    const radius = tell ? tell.r + 10 : ring ? Math.min(164, reach - 10) : skill.groundRadius - 21;
    for (let n = 0; n < 12; n++) {
      const angle = heading + n * Math.PI / 6;
      p.x = center.x + radius * Math.cos(angle);
      p.y = center.y + radius * Math.sin(angle);
      const travel = gap(me, p);
      if (travel > (tell ? 115 : 177) || !clearStep(world, me, camp, p, threats)) continue;
      const useful = changesGround(world, p, skill.field, previous, me.team);
      if (!tell && !useful) continue;
      // Leave an escape on the near shoulder. When the footing permits,
      // keep the quarry in reach while the hunter turns aside.
      let cost = travel + (gap(camp, p) > reach ? 46 : 0);
      if (tell) cost += (useful ? 0 : 12) + 25 * (1 - Math.cos(towards(me, p) - me.angle));
      else if (!ring) cost -= 22;
      if (cost >= lowest) continue;
      lowest = cost;
      best ??= {};
      best.x = p.x;
      best.y = p.y;
    }
  }
  return best;
}

export function lureStep(world, me, state, strat, threats, attack) {
  const goal = strat.target, camp = goal?.campObj;
  const skill = WILD_STRIKES[camp?.kind];
  if (!skill?.field || !camp.alive || camp.returning || goal.dist > 320 ||
      (camp.aggroTargetId != null && camp.aggroTargetId !== me.id) ||
      me.hp < me.maxHp * AI_READY_HP_RATIO || me.returningToSpring || strat.kiting ||
      strat.nearestOppDist < 320 || threats.arrows.length || threats.sniperRays.length ||
      threats.mineZones.length || threats.frostZones.length || nearGateFire(threats.structureHazards, me.x, me.y)) return;
  // Only the observed warning, after the ordinary reaction delay, may
  // change the hunter's heading. An unrelated danger takes precedence.
  const tell = threats.bossAoes[0];
  if (tell && (tell.wild !== camp || threats.bossAoes.length > 1)) return;
  const previous = campGround(threats.water, camp);
  const reach = attack.range + camp.r;
  let step = state.shore;
  const changed = !step || step.camp !== camp || step.tell !== tell?.wild.strike ||
    step.previous !== previous || world.simTime >= step.until;
  if (!changed && step.miss) return;
  if (changed || !clearStep(world, me, camp, step, threats) ||
      (!tell && !changesGround(world, step, skill.field, previous, me.team))) {
    step = chooseStep(world, me, camp, skill, threats, reach, tell, previous) || { miss: true };
    step.camp = camp;
    step.tell = tell?.wild.strike;
    step.previous = previous;
    step.until = world.simTime + (step.miss ? .18 : .48);
    state.shore = step;
    if (step.miss) return;
  }
  const set = tell ? gap(me, tell) >= tell.r : gap(me, step) < 12 &&
    changesGround(world, me, skill.field, previous, me.team);
  goal.inPosition = set && goal.dist <= reach;
  goal.x = step.x;
  goal.y = step.y;
  strat.desiredAngle = towards(me, step);
  strat.waypoint = null;
  strat.reason = tell ? (skill.field === 'bank' ? '让开拱土' : '让开拍水')
    : '引' + camp.name + (skill.field === 'bank' ? '入水' : '上岸');
  return step;
}

// Prefer an actual damage or drain advantage, including natural banks.
// Only use visible surfaces. Never compare two enemies by a hidden patch.
export function shoreShot(world, me, foe, attack) {
  if (foe.shield || foe.dist > attack.range) return false;
  const mage = me.role === 'mage';
  if (!mage && !(attack.prey === 'water' && me.hp < me.maxHp)) return false;
  if (mage && me.skillCooldowns?.every(t => t > .4)) return false;
  const wet = !mage || favorsWater(me.ownSkill);
  // When a pool expires before even the projectile can get there,
  // don't mark the target on the strength of that pool.
  const travel = Math.min(.55, foe.dist / (attack.speed || 760));
  for (const zone of world.zones || []) {
    if (zone.life < travel && (zone.kind === 'flood' || zone.kind === 'marsh' || zone.kind === 'bank' || zone.kind === 'dry') &&
        (zone.x - foe.x) ** 2 + (zone.y - foe.y) ** 2 < zone.radius ** 2 &&
        world.hasSight?.(me.team, zone) !== false &&
        isOnWater(world, foe, zone, me.team) !== wet) return false;
  }
  return isOnWater(world, foe, null, me.team) === wet;
}

// Only bend a route already passing the patch. Do not reverse a retreat
// for a shortcut, step into gate fire, or wait for a vanished surface.
export function shoreRoute(world, me, hero, strat, threats, retreat) {
  if (!strat.target || strat.target.inPosition || strat.blockedByWall || strat.silent ||
      threats.escaping || threats.bossAoes.length || threats.arrows.length || threats.sniperRays.length ||
      threats.mineZones.length || threats.frostZones.length) return;
  const wet = me.ownSkill === 'flood' || (hero.skills[0].waterPierce && me.skillCooldowns?.[0] < 1) ||
    (hero.skills[1].waterDashDist && me.skillCooldowns?.[1] < 1);
  if (!wet && !(retreat || strat.kiting)) return;
  for (const z of threats.water.zones) {
    if (z.team !== -1 || z.kind !== (wet ? 'flood' : 'bank') || z.delay > 0) continue;
    const d = gap(me, z) - z.radius;
    if (d < 0 || d > 145 || z.life < .35 + d / MECH_BASE_SPEED) continue;
    const angle = towards(me, z);
    if (Math.cos(angle - strat.desiredAngle) < .89 || nearGateFire(threats.structureHazards, z.x, z.y) ||
        lineBlockedByWalls(me.x, me.y, z.x, z.y, world.obstacles, HEAD_R) ||
        !changesGround(world, z, z.kind, z, me.team)) continue;
    strat.desiredAngle = angle;
    strat.reason = wet ? '借水转进' : '踏坡避浪';
    return;
  }
}
