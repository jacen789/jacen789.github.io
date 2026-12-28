// Authored mesh poses from the creature sheets. The same column tucks
// a turtle's head, lifts a bird's elbows or folds the hind legs of a cat.
const reach = 7, gather = 8, spread = 9, press = 10, settle = 11;

// Remaining cast time at the two changes of weight. A .28 s ultimate
// holds the preparation longer than a .22 s step. Only fliers move up
// or down relative to their normal hover. Feet and nameplates stay put.
const gestures = {
  // A lift to shelter allies, a low hunting dive, a fan of scales.
  frenzy:  [gather, .169, spread, .106, press, 10],
  sniper:  [spread, .184, press, .115, reach, -8],
  barrage: [gather, .182, spread, .137, reach, 5],
  stone:   [gather, .183, reach, .128, press, -7],
  // The rain dragon rises and bows. The crane stamps down on one leg.
  frost:   [spread, .151, reach, .104, press, 8],
  blaze:   [gather, .171, press, .093, settle, -9],
  dance:   [spread, .165, reach, .109, spread, 12],
  // Curl into the shell, pound the ground, brace or dip the antlers.
  shield:  [gather, .126, press, .085, settle],
  pulse:   [gather, .164, press, .082, settle],
  warden:  [gather, .175, reach, .096, gather],
  flood:   [gather, .181, press, .125, reach],
  // Rake forwards, lower into a feint, uncurl a tail, catch a blow.
  ghost:   [gather, .198, reach, .123, press],
  decoy:   [press, .186, reach, .14, gather],
  coil:    [gather, .163, press, .13, reach],
  hunt:    [gather, .174, reach, .092, settle],
  // Hold the note or step into a rescue.
  greed:   [settle, .18, reach, .083, settle],
  longevity: [press, .175, reach, .119, settle],
  // Quills flare along the back. The two serpents strike and recoil
  // on different beats, one with open jaws and one with its necks low.
  quill:   [gather, .169, press, .116, gather],
  venom:   [spread, .155, reach, .113, gather],
  drought: [gather, .163, spread, .121, press],
};

export function castPose(skill, left, stride) {
  if (left <= .067) return stride || settle;
  const [a, first, b, second, c] = gestures[skill] || gestures.ghost;
  return left > first ? a : left > second ? b : c;
}

export function wingStroke(skill, left) {
  const amplitude = gestures[skill]?.[5];
  if (!amplitude || left >= .22 || left <= .025) return 0;
  const u = (left - .025) / .195;
  return 4 * u * (1 - u) * amplitude;
}

// The dash timer counts down. The mesh leads with the part that hits
// the target. The collision path and elevation come from beastMotion.
export function flightPose(skill, left) {
  if (skill === 'shield') return left < .18 ? reach : gather;
  if (skill === 'flood') return left < .24 ? reach : press;
  if (skill === 'quill') return left > .45 ? gather : press;
  if (skill === 'stone' || skill === 'barrage') {
    return left > .8 ? press : left > .32 ? spread : left > .13 ? gather : settle;
  }
  if (skill === 'ghost' || skill === 'coil' || skill === 'hunt') {
    return left > .88 ? gather : left > .46 ? spread : left > .1 ? reach : press;
  }
  return left > .88 ? gather : left > .62 ? reach : left > .22 ? spread : press;
}
