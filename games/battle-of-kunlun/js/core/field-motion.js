import { MINION_STRIKE_SECONDS, WORLD_W, WORLD_H } from './constants.js';
import { closestLane, lanePoint, laneProjection } from './lanes.js';
import { normalizeAngle } from './math.js';
import { RUN } from './river-weather.js';
import { feedingChannel, feedingSite, resting, shareMoment, shoalActivity } from './wild-habits.js';
import { wildLaunch, WILD_IMPACT_SECONDS, WILD_SHOCK_SECONDS, WILD_SHOCK_WINDUP, WILD_STRIKES } from './wild-strike.js';
import { teamAngle } from './valley.js';

// A guest gets new minion objects on each snapshot. Keep the stride on
// the renderer, keyed by the wave serial or the original camp, never by x.
function sample(unit, view, key) {
  const time = view.world?.elapsed ?? view.time ?? 0;
  let state = view.march?.get(key);
  if (!state || time < state.time || time - state.time > .25) {
    // A stalled frame can outlast the pulse itself. Keep its origin
    // through that gap, not through a replay seek or a new encounter.
    const shockAt = unit.aoeFlashTimer > 0 && state && time > state.time && time - state.time < 1
      ? state.shockAt : null;
    state = { time, x: unit.x, y: unit.y, step: (unit.serial || 0) % 4, walking: false, shockAt };
    view.march?.set(key, state);
  }
  state.stamp = view.now;
  state.dx = unit.x - state.x;
  state.dy = unit.y - state.y;
  state.distance = Math.hypot(state.dx, state.dy);
  state.dt = time - state.time;
  state.time = time;
  state.x = unit.x;
  state.y = unit.y;
  return state;
}

// Between packets hold the last contact for at most a short network gap.
// Advancing on time alone would move the feet while the body is still.
function waitingForPosition(state) {
  return state.walking && state.distance <= .01 && state.time - state.lastStep < .09;
}

function advance(state, length, poses) {
  state.walking = true;
  state.lastStep = state.time;
  // Never skip half a cycle when a frame is late.
  state.step = (state.step + Math.min(poses / 2 - 1, state.distance / length)) % poses;
}

function laneHeading(unit, team) {
  const actor = unit.worldActor ?? unit;
  if (actor.dirX || actor.dirY) return teamAngle(Math.atan2(actor.dirY, actor.dirX), team);
  // On first appearance a snapshot has no velocity. Use the local road.
  const lane = actor.lane ?? closestLane(actor);
  const along = laneProjection(actor, lane, actor.team).along;
  const a = lanePoint(lane, actor.team, along - 8);
  const b = lanePoint(lane, actor.team, along + 8);
  return teamAngle(Math.atan2(b.y - a.y, b.x - a.x), team);
}

export function minionMotion(unit, view) {
  const s = sample(unit, view, unit.serial);
  const striking = unit.flash > 0 && Number.isFinite(unit.hitX) && Number.isFinite(unit.hitY);
  const elapsed = striking ? 1 - unit.flash / MINION_STRIKE_SECONDS : 0;
  const marching = (unit.moving ?? unit.lastSpeed > 0) && !(unit.pushTime > 0);
  if (!marching) {
    s.walking = false;
    if (striking) s.angle = Math.atan2(unit.hitY - unit.y, unit.hitX - unit.x);
  } else if (s.dt > 0 && s.distance > .01 && s.distance < 64) {
    s.angle = Math.atan2(s.dy, s.dx);
    advance(s, 6, 4);
  } else if (s.dt > 0) {
    s.walking = unit.moving === true && waitingForPosition(s);
  }
  s.angle ??= laneHeading(unit, view.team);
  const pose = s.walking && !view.reduced ? Math.floor(s.step) : !marching && striking && elapsed < .72 ? 5 : 4;
  // Learn a hit from the last visible health sample, also on a guest
  // where there is no local damage pass. A fresh sighting never flinches.
  if (unit.hp < s.hp) s.hurtAt = s.time;
  s.hp = unit.hp;
  const recoil = view.reduced || s.hurtAt == null ? 0 : Math.max(0, 1 - (s.time - s.hurtAt) / .15);
  return { angle: s.angle, pose, striking, elapsed, recoil };
}

export const GUARDIAN_SCALE = 1.48;

// Eight mesh poses per heading. Breath, peck, carry/offer or work.
// The first seen frame on a guest can be halfway through a trip.
function habitPose(camp, view, state, phase, offer) {
  if (camp.habit !== state.habit) {
    state.habit = camp.habit;
    state.since = state.time;
  }
  const age = state.time - state.since;
  const beat = view.reduced ? 0 : view.time;
  if (resting(camp)) return !view.reduced && Math.sin(beat * 2.3 + phase) > .45 ? 1 : 0;
  switch (camp.habit) {
    case 'calm': return view.reduced || Math.sin(beat * 2.2 + phase) < 0 ? 0 : 1;
    case 'eat': return (view.reduced || Math.sin(beat * 6 + phase) < 0) ? 2 : 3;
    case 'carry': return view.reduced ? 4 : 4 + Math.floor(state.step);
    case 'share':
      if (offer == null) return 2;
      if (camp.parentId) {
        if (offer < -.22) return 4;
        if (offer < 0) return 5;
        return offer < .25 ? 6 : offer < .63 ? 7 : 2;
      }
      if (offer < -.52 || offer > .55) return 2;
      return offer < -.07 ? 4 : offer < .25 ? 2 : 3;
    case 'work': return age < .3 ? 4 : age < .62 ? 5 : age < .82 ? 6 : 7;
    default: return null;
  }
}

// At first sight show a settled guardian immediately. If we watched it
// come home, fold in stages. An attack always takes priority over rising.
function guardianRest(camp, view, state, phase) {
  const still = resting(camp);
  if (!still && camp.habit !== 'prowl') {
    state.fold = 0;
    return null;
  }
  const goal = Number(still);
  if (state.fold == null || view.reduced) state.fold = goal;
  else if (state.fold !== goal) {
    const step = state.dt / .44;
    state.fold = still ? Math.min(1, state.fold + step) : Math.max(0, state.fold - step);
  }
  if (!state.fold) return null;
  if (state.fold < .37) return 8;
  if (state.fold < .78) return 9;
  // Only the crown fire flickers on the closed-eyed serpent.
  const rate = camp.kind === 'tyrant' ? 4.1 : 2;
  return !view.reduced && Math.sin(view.time * rate + phase) > .33 ? 11 : 10;
}

// Fruit rides every third leaf. Movements and shadows meet the same
// current without a timer or any new per-entity state on the wire.
export const DRIFT_SLOTS = 6;
const DRIFT_LENGTH = RUN + 40;
const DRIFT_SPEED = 39;
export const FEED_AT = RUN - 31;

export function driftDistance(time, slot) {
  return (slot * DRIFT_LENGTH / DRIFT_SLOTS + time * DRIFT_SPEED) % DRIFT_LENGTH - 22;
}

function feedingPose(time) {
  const distance = (driftDistance(time, 0) + DRIFT_LENGTH - FEED_AT + 5) % (DRIFT_LENGTH / 2);
  if (distance < 8) return 7;    // Open the mouth as the leaves arrive.
  if (distance < 19) return 8;   // Raise the tails and take the fruit.
  if (distance < 27) return 9;   // Swallow.
  if (distance < 37 || distance > DRIFT_LENGTH / 2 - 8) return 6;
  return Math.floor(time * 4) % 4;
}

// The host counts down the shock. A guest only receives its presence,
// so remember the first visible beat on the same clock as the feet.
// A held packet (or a paused replay) must not restart the burst.
function shockAge(camp, state) {
  if (!(camp.aoeFlashTimer > 0)) {
    state.shockAt = null;
    return null;
  }
  const seen = Math.max(0, WILD_SHOCK_SECONDS - camp.aoeFlashTimer);
  state.shockAt ??= state.time - seen;
  return Math.min(1, Math.max(seen, state.time - state.shockAt) / WILD_SHOCK_SECONDS);
}

export function wildMotion(camp, view) {
  const actor = camp.worldActor ?? camp;
  const s = sample(camp, view, actor);
  const bird = camp.kind === 'blue_buff' || camp.kind === 'fledgling';
  const fish = camp.kind === 'heluo';
  const tiger = camp.kind === 'overlord';
  const big = tiger || camp.kind === 'tyrant';
  const x = camp.homeX ?? camp.x, y = camp.homeY ?? camp.y;
  const phase = (actor.homeX ?? x) * .013 + (actor.homeY ?? y) * .017;
  const target = camp.aggroTargetId != null && view.visible.find(m => m.id === camp.aggroTargetId);
  // Compare radial progress, including the very last step onto the altar.
  // A guest can receive several steps together, so instantaneous speed is
  // not a reliable way to distinguish a knockback from a return.
  if (s.dt > 0) {
    const offset = Math.hypot(x - camp.x, y - camp.y);
    const previous = Math.hypot(x - camp.x + s.dx, y - camp.y + s.dy);
    const returning = !target && !camp.alert && !camp.strike && !(camp.aoeWindup > 0);
    const walking = !(camp.pushTime > 0) && (camp.chasing || (returning && (fish || camp.habit || offset < previous)));
    if (walking && s.distance > .01 && s.distance < 64) {
      s.angle = Math.atan2(s.dy, s.dx);
      advance(s, big ? (tiger ? 8.5 : 13) * GUARDIAN_SCALE : 6, big ? 6 : 4);
    } else {
      s.walking = (camp.chasing || (returning && offset > .25)) && !(camp.pushTime > 0) &&
        waitingForPosition(s);
    }
  }
  const shock = big ? shockAge(camp, s) : null;
  const sweeping = camp.aoeWindup > 0 || shock != null;
  const locked = sweeping && s.angle != null;
  let aim = camp.strike ?? (locked ? null : target);
  let offer = null;
  if (!camp.parentId && (camp.habit === 'eat' || camp.habit === 'work' || camp.habit === 'carry')) {
    // Keep looking at the last stalk or the bank even after the last
    // footfall. A viewer arriving midswing must see the same bearing.
    const site = camp.habit === 'eat' ? feedingSite(camp) : camp;
    const direction = camp.habit === 'carry' ? -1 : 1;
    s.angle = Math.atan2(direction * (site.y - y), direction * (site.x - x));
  } else if (camp.habit === 'share') {
    // Both young can be hungry. Face the next recipient while it
    // reaches up. A missing sibling is never a reason to turn away.
    for (const other of view.world?.neutrals ?? []) {
      const beat = camp.parentId ? shareMoment(other, camp) : shareMoment(camp, other);
      if (beat != null && (offer == null || Math.abs(beat) < Math.abs(offer))) {
        offer = beat;
        aim = other;
      }
    }
  }
  if (aim && !s.walking) {
    const bearing = Math.atan2(aim.y - camp.y, aim.x - camp.x);
    if (offer != null && s.angle != null && !view.reduced) {
      const turn = normalizeAngle(bearing - s.angle);
      s.angle += Math.sign(turn) * Math.min(Math.abs(turn), 10 * s.dt);
    } else s.angle = bearing;
  }
  s.angle ??= Math.atan2(WORLD_H / 2 - y, WORLD_W / 2 - x);
  const skill = camp.strike && WILD_STRIKES[camp.kind];
  const release = skill ? wildLaunch(camp) : 1;
  // Seconds to the snap of the wing/arm, not the projectile's landing.
  const lead = skill ? camp.strike.remaining - (1 - release) * skill.windup : 0;
  const striking = skill ? lead < .074 && lead > -.15 :
    sweeping ? !(camp.aoeWindup > .1 || shock > .57) : camp.atkCd > (camp.atkInterval || 1.25) - .18;
  const walking = s.walking && !view.reduced;
  let pose = big ? 0 : 4;
  const activity = fish ? shoalActivity(view.world, camp) : null;
  if (activity === 'stranded') {
    // A short tail flick on the bed, without a swimming cycle.
    pose = !view.reduced && Math.sin(view.time * 3.6 + phase) > .96 ? 5 : 4;
  } else if (activity === 'feed') {
    // Hold the head into the current while the ten tails tread water.
    // Use the bed's axis, so swaying a few pixels cannot flip the head.
    const { mouth, pool } = feedingChannel(camp);
    s.angle = Math.atan2(pool.y - mouth.y, pool.x - mouth.x);
    pose = view.reduced ? 8 : feedingPose(view.time || 0);
  } else if (fish && camp.strike) pose = striking ? 5 : 4;
  else if (fish && walking) pose = Math.floor((view.time || 0) * 6 + phase) % 4;
  else if (walking && !bird) pose = (big ? 1 : 0) + Math.floor(s.step);
  else if (striking || (!big && camp.hitFlashTimer > 0)) pose = big ? 7 : 5;
  else if (bird && !view.reduced) pose = Math.floor(view.time * 5 + phase) % 5;
  if (!view.reduced && sweeping && !striking && camp.aoeWindup > .1) {
    // Fold the wings / coil the tail before the outward beat.
    const t = 1 - camp.aoeWindup / (camp.aoeWindupDur || WILD_SHOCK_WINDUP);
    pose = t < .13 ? 0 : t < .38 || t > .78 ? 8 : 9;
  }
  if (big) pose = guardianRest(camp, view, s, phase) ?? pose;
  const habit = !big && !fish ? habitPose(camp, view, s, phase, offer) : null;
  const flying = bird && (habit === null || camp.habit === 'carry');
  const startled = camp.habit === 'scatter' && !view.reduced;
  let lift = startled ? (bird ? 20 : 6) * Math.sin(Math.PI * Math.min(1, (s.time - s.since) / .84))
    : flying && !view.reduced ? 4 + Math.sin(view.time * 2 + phase) * 2 : 0;
  let lean = 0;
  if (!view.reduced && (skill || sweeping)) {
    const until = sweeping ? camp.aoeWindup || -shock * WILD_SHOCK_SECONDS : lead;
    const time = sweeping ? camp.aoeWindupDur || WILD_SHOCK_WINDUP : skill.windup * release;
    const swing = Math.min(.14, time * .5);
    const brace = until > 0 ? Math.sin(Math.PI * Math.max(0, until - swing * .24) / (time - swing * .24)) : 0;
    const press = until >= 0 ? Math.max(0, 1 - until / swing) : Math.max(0, 1 + until / WILD_IMPACT_SECONDS);
    const beat = press * press * (3 - 2 * press);
    lean = Math.cos(s.angle) * (beat - brace * .72) * (sweeping ? .064 : big ? .085 : .15);
    lift += brace * (sweeping ? 20 : bird || camp.parentId ? 14 : fish ? 2 : 8);
    if (bird && !striking && until > 0) pose = 1;
  }
  return { angle: s.angle, pose, lift, big, bird, habit, activity, lean, shock };
}
