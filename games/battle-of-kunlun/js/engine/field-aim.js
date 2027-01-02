// A second purpose for the same cast. Retain confirmed hits, then
// compare the ground it will leave behind. Never cast at an unseen unit.
import { HERO_ROSTER, HERO_KITS } from '../core/constants.js';
import { planArt } from '../core/art-targets.js';
import { currentEnd, shotEnd } from '../core/skill-targeting.js';
import { pointToSegmentDistSq } from '../core/math.js';
import { visibleZone } from '../core/observations.js';
import { getMechTier } from '../core/roster.js';
import { isOnWater, rainAt, waterSealed } from '../core/water-surface.js';
import { waterValue, wantsRiver } from './river-tactics.js';
import { fedByWater } from './sediment.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const aim = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);

function opportunity(world, me, sk, point, allies) {
  const team = me.team, drought = sk.field === 'dry', spring = sk.field === 'flood';
  let value = 0;
  if (drought) {
    if (isOnWater(world, point, null, team)) value = rainAt(world, point, team) ? 1 : 3;
  } else if (!spring) {
    if (waterSealed(world, point, team)) return -1;
    if (fedByWater(world, point, team)) value = 3;
  }
  // A pull may reach a dry companion too. Do not sacrifice a real
  // source or a counter-cast for a marginal change in coverage.
  if (spring && allies) {
    for (const u of allies) {
      if (!u.resting && gap(point, u) < sk.radius - 10 && !isOnWater(world, u, null, team) &&
          !waterSealed(world, u, team)) value += .25 * waterValue(HERO_ROSTER[u.heroIdx]);
    }
  }
  for (const z of world.zones || []) {
    if (z.life <= 0 || gap(z, point) > sk.radius || !visibleZone(world, team, z)) continue;
    // Break the other surface before looking for a second patch.
    if ((drought && z.artId === 'backwater') || (spring && z.artId === 'parched')) value += 4;
    if (drought ? z.kind === 'dry' : z.artId === 'backwater' || z.artId === 'flood_e') {
      if (gap(z, point) < z.radius * .88) value -= 2;
    }
  }
  return value;
}

function shapeField(world, me, foe, threats, plan, slot) {
  const initial = slot === 0 ? plan.skillAim1 : slot === 1 ? plan.skillAim2 : plan.ultAim;
  if (!Number.isFinite(initial)) return;
  const dist = slot === 0 ? plan.skillDistance1 : slot === 1 ? plan.skillDistance2 : plan.ultDistance;
  const original = planArt(world, me, slot, initial, true, dist);
  const sk = original.sk, centre = original.points[0];
  if (!centre || gap(centre, foe) > sk.radius) return;
  const spring = sk.id === 'flood_e';
  let score = opportunity(world, me, sk, centre, threats.allies);
  if (!spring && score >= 3) return;
  const turn = aim(me, foe), r = sk.radius * .63;
  let place;
  for (let i = 0; i < 8; i++) {
    const a = spring ? turn + Math.PI + (i - 4) * Math.PI / 15 : turn + i * Math.PI / 4;
    const p = { x: foe.x + r * Math.cos(a), y: foe.y + r * Math.sin(a) };
    if (gap(me, p) > original.range || gap(me, p) < 8 || world.hasSight?.(me.team, p) === false) continue;
    // Preserve the pull towards the horns, especially on a retreat.
    if (spring && gap(me, p) > gap(me, centre) + 22) continue;
    if (threats.enemies.some(u => !u.intangible && gap(centre, u) <= sk.radius && gap(p, u) > sk.radius - 10)) continue;
    const value = opportunity(world, me, sk, p, threats.allies);
    if (value <= score || gap(shotEnd(world, me, aim(me, p), gap(me, p), 22, false), p) > 4) continue;
    score = value;
    place = p;
  }
  if (!place) return;
  const angle = aim(me, place), d = gap(me, place);
  if (slot === 0) {
    plan.skillAim1 = angle;
    plan.skillDistance1 = d;
    plan.reason = score > 0 ? '借水留泽' : '错开旧泽';
  } else if (slot === 1) {
    plan.skillAim2 = angle;
    plan.skillDistance2 = d;
    plan.reason = spring ? (score > 0 ? '引水复湿' : '错开旧泉') : '蒸泽截流';
  } else {
    plan.ultAim = angle;
    plan.ultDistance = d;
    plan.reason = score > 0 ? '旱断水路' : '错开旱痕';
  }
}

// Compare three narrow lines around the predicted contact. A river
// may fork under a teammate without losing its leading edge on the foe.
function branch(world, me, foe, threats, plan) {
  const a = plan.skillAim1;
  if (!Number.isFinite(a)) return;
  const skill = HERO_KITS.frost[0], r = skill.radius;
  const length = Math.round(skill.range * getMechTier(me).scale);
  const bend = Math.min(.28, .86 * r / Math.max(1, foe.dist));
  const original = currentEnd(world, me, a, length);
  let best = 0;
  for (const angle of [a, a - bend, a + bend]) {
    const end = angle === a ? original : currentEnd(world, me, angle, length);
    if (end.dist + r < foe.dist ||
        threats.enemies.some(u => !u.intangible &&
          pointToSegmentDistSq(u.x, u.y, me.x, me.y, original.x, original.y) <= r * r &&
          pointToSegmentDistSq(u.x, u.y, me.x, me.y, end.x, end.y) > r * r)) continue;
    let value = 0;
    for (const u of threats.allies) {
      if (u.dist > end.dist + r || u.resting || u.dist < 50 ||
          pointToSegmentDistSq(u.x, u.y, me.x, me.y, end.x, end.y) > r * r ||
          isOnWater(world, u, null, me.team) || waterSealed(world, u, me.team)) continue;
      value += waterValue(HERO_ROSTER[u.heroIdx]);
    }
    // Split a rain-fed second channel where the front can strike
    // the same target. Recutting a short-lived wake has no such value.
    const second = world.streams?.some(s => s.owner === me.id && s.life > .5 &&
      Math.hypot(me.x - s.x1, me.y - s.y1) < r * .5 && s.dx * Math.cos(angle) + s.dy * Math.sin(angle) > .995);
    if (second) value -= .25;
    if (angle !== a && value > best) {
      plan.skillAim1 = angle;
      plan.reason = value > 0 ? '引水接应' : '引水分流';
    }
    best = angle === a ? value : Math.max(best, value);
  }
}

// The first shot may have been at a soldier and the windup may
// finish after the pilot has moved. Recheck the actual end of the path.
// A lethal hit still takes precedence over conserving friendly water.
function keepChannel(world, me, threats, plan) {
  if (!world.zones?.some(z => z.artId === 'sandbar') || wantsRiver(world, me.team) <= 0) return;
  const cast = planArt(world, me, 2, plan.ultAim, true);
  if (!cast.crossing) return;
  const hit = (line, u) => line.points.some(p => gap(p, u) < line.sk.radius);
  const victims = threats.enemies.filter(u => !u.intangible && hit(cast, u));
  const focus = plan.target?.soldier;
  for (const turn of [-.2, .2, -.37, .37, -.6, .6, -.84, .84]) {
    const angle = cast.angle + turn;
    const next = planArt(world, me, 2, angle, true);
    if (!next.crossing && victims.every(u => hit(next, u)) &&
        (!focus || !hit(cast, focus) || hit(next, focus))) {
      plan.ultAim = angle;
      return;
    }
  }
  if (!me.abilityWindup && !victims.some(u => u.hpPct < .27)) plan.phase = false;
}

export function fieldAim(world, me, foe, threats, plan) {
  if (world.practice || !world.weather) return;
  const skill = me.ownSkill;
  if (skill === 'stone') {
    if ((plan.phase || me.abilityWindup > 0) && !(me.abilityWindup > .06)) keepChannel(world, me, threats, plan);
    return;
  }
  if (!foe || foe.intangible || foe.hpPct < .27) return;
  if (skill === 'frost' && plan.skill1) branch(world, me, foe, threats, plan);
  else if (skill === 'venom' && plan.skill1) shapeField(world, me, foe, threats, plan, 0);
  else if (skill === 'flood' && plan.skill2) shapeField(world, me, foe, threats, plan, 1);
  else if (skill === 'drought') {
    if (plan.skill2) shapeField(world, me, foe, threats, plan, 1);
    if (plan.phase && !(me.abilityWindup > .06)) shapeField(world, me, foe, threats, plan, 2);
  }
}
