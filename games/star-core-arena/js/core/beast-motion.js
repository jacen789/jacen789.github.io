import { clamp, normalizeAngle } from './math.js';

// Distances and collisions stay on the valley floor. The figure, its
// afterimages and its shadow sample one trajectory above that surface.
const flying = new Set(['frost', 'sniper', 'frenzy', 'barrage', 'blaze', 'stone', 'dance']);
const lift = { pulse: 132, barrage: 94, frenzy: 56, shield: 6, ghost: 23, decoy: 38,
  stone: 89, quill: 11, flood: 7, coil: 12, hunt: 15, dance: 68, longevity: 58 };
const neck = Math.PI / 4;

function approach(angle, goal, step) {
  return normalizeAngle(angle + clamp(normalizeAngle(goal - angle), -step, step));
}

// The renderer keeps this short history outside simulation state. A neck
// can lead the shoulders by one sculpted turn. Beyond that the body pivots;
// a withdrawing quadruped steps backwards instead of twisting through 180°.
function track(state, movement, gaze, walking, wing, time, now, striking) {
  const fresh = state.body == null || time < state.time || time - state.time > .6;
  const dt = fresh ? 0 : clamp(time - state.time || now - state.now, 0, .1);
  if (fresh) {
    state.body = movement;
    state.focus = state.rest = null;
    state.hold = state.turn = 0;
    state.reverse = false;
    state.stride = time * 13;
  }
  state.time = time;
  state.now = now;
  if (walking || state.move !== movement) state.rest = null;
  if (Number.isFinite(gaze)) {
    if (striking) state.rest = gaze;
    state.focus = gaze;
    // Keep the head steady through the gaps between consecutive shots.
    state.hold = striking ? .45 : .055;
  } else {
    state.hold -= dt;
    if (state.hold <= 0) state.focus = state.rest;
  }
  state.move = movement;
  const aim = state.focus ?? movement;
  const delta = normalizeAngle(aim - movement);
  const bearing = Math.abs(delta);
  // Don't swap the shoulder on tiny corrections around the backwards
  // bearing. Hold the retreat until the thumb clearly turns sideways.
  state.reverse = bearing > (state.reverse ? 2.49 : 2.69);
  const side = walking && !state.reverse && bearing > (state.turn ? .44 : .57) ? Math.sign(delta) : 0;
  const goal = normalizeAngle(aim - side * neck);
  const speed = state.focus != null ? 15 : 10;
  const previous = state.body;
  state.body = approach(previous, goal, speed * dt);
  // A quick tap can release without a preview. The head must already
  // face the shot even when the feet were moving the opposite way.
  const gap = normalizeAngle(aim - state.body);
  if (striking && Math.abs(gap) > neck) state.body = normalizeAngle(aim - Math.sign(gap) * neck);
  let next = Math.abs(gap) > (state.turn ? .32 : .47) ? Math.sign(gap) : 0;
  if (!striking && next !== state.turn) {
    // Cross the neutral pose before turning the other way. Starting a
    // neck and shoulder step on the same frame made the head jump 100°
    // when the thumb lifted at the end of a strafe.
    if (next && state.turn) next = 0;
    if ((next - state.turn) * normalizeAngle(state.body - previous) > 0) state.body = previous;
  }
  state.turn = next;
  // Keep the continuous shoulder rotation in state. Only the displayed
  // pose snaps to the exact release bearing, so the neck can unwind
  // at the same rate on 30, 60 and 120 Hz screens.
  const retreat = Math.cos(state.body - movement) < 0;
  if (walking && !wing) state.stride += (retreat ? -1 : 1) * dt * 13;
  return state;
}

export function beastMotion(unit, time = 0, flight = null, state = null, preview = null, now = time) {
  const { ownSkill, heroIdx, attackAnimTimer: attack, castAnimTimer: cast } = unit;
  const wing = flying.has(ownSkill);
  const walking = unit.lastSpeed > 8;
  const phase = flight ? flight.life / flight.maxLife : unit.dashTimer > 0 ? unit.dashTimer / unit.dashMaxTimer : 0;
  const movement = unit.angle || 0;
  const release = cast > 0 && Number.isFinite(unit.castAimAngle) ? unit.castAimAngle
    : attack > 0 ? unit.attackAimAngle : null;
  // The actual shot wins on contact, even during a drag. A held basic
  // attack must not steal a spell's windup or its release animation.
  const striking = Number.isFinite(release) && (preview == null || cast > 0 || attack > .08);
  const gaze = striking ? release : preview;
  let angle = movement, turn = 0;
  if (phase > 0) {
    if (state) state.body = null;
  } else if (state) {
    const facing = track(state, movement, gaze, walking, wing, time, now, striking);
    turn = facing.turn;
    angle = striking ? normalizeAngle(gaze - turn * neck) : facing.body;
  } else if (Number.isFinite(gaze)) {
    angle = gaze;
  }
  const gait = (wing ? time * 9 : state?.stride ?? time * 13) + heroIdx * .63;
  let height = wing ? 14 + (time ? 4 * Math.sin(gait * Math.PI / 3) : 0) : 0;
  let pose = (wing || walking) && time ? 1 + ((Math.floor(gait) % 6) + 6) % 6 : 0;
  if (phase > 0) {
    const short = ownSkill === 'barrage' && unit.shortGlide;
    const highPounce = ownSkill === 'hunt' && (unit.overfly || flight?.slot === 2);
    const apex = highPounce ? 114 : short ? 55 : lift[ownSkill] || 20;
    height += 4 * phase * (1 - phase) * apex;
    pose = phase > .88 ? 8 : phase > .62 ? 7 : phase > .22 ? 9 : 10;
  } else if (cast > 0) {
    pose = cast > .193 ? 8 : cast > .145 ? 7 : cast > .067 ? 10 : walking ? pose : 11;
  } else if (unit.abilityWindup > 0) {
    pose = 8;
  } else if (attack > 0) {
    pose = attack > .055 ? 7 : walking ? pose : 11;
  }
  return { angle, pose, height, turn };
}
