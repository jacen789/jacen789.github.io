import { castPose, flightPose, wingStroke } from './beast-poses.js';
import { clamp, normalizeAngle } from './math.js';

// Distances and collisions stay on the valley floor. The figure, its
// afterimages and its shadow sample one trajectory above that surface.
const flying = new Set(['frost', 'sniper', 'frenzy', 'barrage', 'blaze', 'stone', 'dance']);
// The same wings that lift the sprite keep it from splashing on a walk.
export function isAirborne(unit) {
  return flying.has(unit.ownSkill) || unit.dashTimer > 0;
}

const lift = { pulse: 132, barrage: 94, frenzy: 56, shield: 6, ghost: 23, decoy: 38,
  stone: 89, quill: 11, flood: 7, coil: 12, hunt: 15, dance: 68, longevity: 58 };
const neck = Math.PI / 4;

// Model-space travel between consecutive grounded poses. The two
// serpents get a longer wave, independent of the wings' flight rhythm.
const strideLength = {
  shield: 7.82, ghost: 8.5, pulse: 8, decoy: 8.5, greed: 9.6,
  quill: 7.7, venom: 13, drought: 13, warden: 8.5, flood: 9.6,
  coil: 8.5, hunt: 9.6, longevity: 8.5,
};

function approach(angle, goal, step) {
  return normalizeAngle(angle + clamp(normalizeAngle(goal - angle), -step, step));
}

// Aiming over the shoulder never turns the walk cycle around. Keep the
// same shoulder if a target weaves across the line directly behind us.
function shoulder(delta, previous) {
  if (Math.abs(delta) > Math.PI - .28) return previous || 1;
  return Math.sign(delta);
}

function track(state, movement, gaze, walking, time, now, striking) {
  const fresh = state.body == null || time < state.time || time - state.time > .6;
  const dt = fresh ? 0 : clamp(time - state.time || now - state.now, 0, .1);
  if (fresh) {
    state.body = movement;
    state.focus = state.rest = state.followThrough = null;
    state.hold = state.turn = 0;
  }
  state.dt = dt;
  state.time = time;
  state.now = now;
  if (walking || state.move !== movement) state.rest = null;
  if (Number.isFinite(gaze)) {
    if (striking && !walking) state.rest = gaze;
    state.focus = gaze;
    state.hold = walking ? .055 : striking ? .45 : .055;
  } else {
    state.hold -= dt;
    if (state.hold <= 0 || (walking && !state.walking)) state.focus = state.rest;
  }
  state.move = movement;
  state.walking = walking;
  const delta = normalizeAngle((state.focus ?? movement) - movement);
  const bearing = Math.abs(delta);
  const side = walking && bearing > (state.turn ? .44 : .57) ? shoulder(delta, state.turn) : 0;
  const aim = side ? normalizeAngle(movement + side * Math.min(bearing, 2 * neck)) : state.focus ?? movement;
  const goal = normalizeAngle(aim - side * neck);
  const speed = state.focus != null ? 15 : 10;
  // An abrupt change of course (including landing a dash) can put the
  // old shoulders behind the new stride before easing has caught up.
  const reverse = walking && state.focus == null && Math.cos(movement - state.body) < -.86;
  const previous = reverse ? movement : walking ? approach(movement, state.body, neck) : state.body;
  state.body = approach(previous, goal, speed * dt);
  const gap = normalizeAngle(aim - state.body);
  let next = Math.abs(gap) > (state.turn ? .32 : .47) ? Math.sign(gap) : 0;
  if (!striking && next !== state.turn) {
    // Cross the neutral pose before turning the other way.
    if (next && state.turn) next = 0;
    if ((next - state.turn) * normalizeAngle(state.body - previous) > 0) state.body = previous;
  }
  state.turn = next;
}

// Sixteen body headings are drawn from nine rows and a reflection.
// Keep the last row within a small angular margin of a seam. In the
// vertical row there is only one pose, so do not flip a leading paw or
// a wing whenever horizontal motion crosses zero. Never round game aim.
export function spriteBearing(motion, state, reset = false) {
  const step = Math.PI / 8;
  const previous = state?.sprite;
  const angle = motion.angle;
  const gap = !reset && previous != null ? Math.abs(normalizeAngle(angle - previous)) : Math.PI / 2;
  const margin = step * .5 + .067;
  const result = gap <= margin ? previous
    : gap >= Math.PI - margin ? normalizeAngle(previous + Math.PI)
    : Math.round(angle / step) * step;
  if (state) state.sprite = result;
  return result;
}

// The simulation may have taken several steps since the last paint.
// When two beasts brush past each other the last substep alone can be
// almost opposite the displacement the player actually sees.
function travelBearing(unit, state, time, walking, step) {
  let bearing = walking ? unit.strideAngle : null;
  if (state) {
    const dt = time - state.time;
    state.stride ??= 0;
    // Ignore pauses, long gaps off camera, respawns and portal jumps.
    if (walking && dt > 0 && dt <= .125) {
      const dx = unit.x - state.x, dy = unit.y - state.y;
      const travel = Math.sqrt(dx * dx + dy * dy);
      if (travel > .01 && travel < 64) {
        bearing = Math.atan2(dy, dx);
        // Keep at least three samples per cycle even at low frame rates.
        if (step) state.stride += Math.min(2, travel / (step * (state.scale || 1)));
      }
    }
    state.x = unit.x;
    state.y = unit.y;
  }
  return bearing ?? (unit.angle || 0);
}

export function foxMotion(echo, time, state) {
  const angle = travelBearing(echo, state, time, true, strideLength.decoy);
  if (state) state.time = time;
  return { angle, pose: time ? 1 + Math.floor(state?.stride ?? 0) % 6 : 0 };
}

// A basic attack can follow a landing before its recovery ends.
// Keep both simulation timers intact, but never replay the stale turn.
export function startCastMotion(unit, duration) {
  unit.castDuration = duration;
  unit.castAnimTimer = duration;
  unit.basicAfterCast = false;
}

export function visibleCastTime(unit) {
  const remaining = unit?.castAnimTimer || 0;
  // A held J can land on the exact same tick as an ability. Save its
  // first few frames for the ability. A .14 s landing has no wind-up,
  // and an attack after the release must never replay the old turn.
  if (!unit?.basicAfterCast || (unit.castDuration >= .17 && unit.castDuration - remaining < .056)) return remaining;
  return 0;
}

export function beastMotion(unit, time = 0, flight = null, state = null, preview = null, now = time, charging = false, reduced = false) {
  const { ownSkill, heroIdx, attackAnimTimer: attack } = unit;
  const cast = visibleCastTime(unit);
  const wing = flying.has(ownSkill);
  const phase = flight ? flight.life / flight.maxLife : unit.dashTimer > 0 ? unit.dashTimer / unit.dashMaxTimer : 0;
  const pushed = unit.pulsePushTime > 0 && !(phase > 0);
  const walking = unit.lastSpeed > 8 && !(phase > 0) && !pushed;
  const movement = travelBearing(unit, state, time, walking, strideLength[ownSkill]);
  const spell = cast > 0 && Number.isFinite(unit.castAimAngle);
  const release = spell ? unit.castAimAngle : attack > 0 ? unit.attackAimAngle : null;
  // On the release beat only, tuck the feet and turn all the way to
  // the shot. During a long charge the reticle still tracks the target.
  const striking = Number.isFinite(release) && !charging &&
    (spell ? cast > .067 : attack > (preview == null ? .04 : .065));
  const gaze = striking || charging ? release : preview;
  let angle = movement, turn = 0, recovering = false;
  if (state && (!striking || phase > 0)) state.released = null;
  if (phase > 0) {
    if (state) {
      // The next landing still needs the last airborne position and
      // timestamp, even though its shoulders begin a fresh stride.
      state.time = time;
      state.body = null;
    }
  } else {
    if (state) {
      track(state, movement, gaze, walking, time, now, striking);
      turn = state.turn;
      angle = state.body;
    } else if (Number.isFinite(gaze)) {
      angle = walking ? approach(movement, gaze, neck) : gaze;
    }
    if (striking) {
      const delta = normalizeAngle(release - movement);
      if (walking && Math.abs(delta) > neck) turn = shoulder(delta, turn);
      // The feet can change course mid-swing. The attacking shoulder
      // stays planted until the release ends or the next shot starts.
      if (state) {
        if (state.released === release) turn = state.strikeTurn;
        state.released = release;
        state.strikeTurn = turn;
      }
      angle = normalizeAngle(release - turn * neck);
      if (state) state.followThrough = walking && Math.abs(delta) > 2 * neck ? angle : null;
    } else if (state?.followThrough != null) {
      // Unwind over the same shoulder before the next paw touches down.
      const finish = approach(state.followThrough, angle, state.dt * 24);
      recovering = walking && Math.abs(normalizeAngle(finish - angle)) > .01;
      state.followThrough = recovering ? finish : null;
      if (recovering) angle = finish;
    }
  }
  const gait = (wing ? time * 9 : state?.stride ?? time * 13) + heroIdx * .63;
  const flutter = wing && time ? 4 * Math.sin(gait * Math.PI / 3) : 0;
  let height = wing ? 14 + flutter : 0, stroke = 0;
  let pose = (wing || walking) && time ? 1 + (Math.floor(gait) % 6) : 0;
  if (phase > 0) {
    const short = ownSkill === 'barrage' && unit.shortGlide;
    const highPounce = ownSkill === 'hunt' && (unit.overfly || flight?.slot === 2);
    const apex = highPounce ? 114 : short ? 55 : lift[ownSkill] || 20;
    height += 4 * phase * (1 - phase) * apex;
    pose = flightPose(ownSkill, phase);
  } else if (recovering) {
    pose = 8;
  } else if (striking && !spell) {
    // A prior non-directional spell can still have a few frames left.
    pose = 7;
  } else if (cast > 0 && !(charging && walking)) {
    pose = castPose(ownSkill, cast, walking && pose);
    if (wing && !reduced) stroke = wingStroke(ownSkill, cast);
  } else if (unit.abilityWindup > 0) {
    pose = 8;
  } else if (attack > 0) {
    pose = attack > .04 ? 7 : walking ? pose : 11;
  }
  if (ownSkill === 'coil' && !walking && !pushed && !pose && unit.coilRest > .12) pose = 8;
  if (pushed && pose < 7) pose = 10;
  return { angle, pose, height: height + stroke, nameHeight: height - flutter, turn, movement };
}
