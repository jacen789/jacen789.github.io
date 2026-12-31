import { isNight } from '../core/river-weather.js';
import { CAST_GAP, CAST_WINDOW } from './cast-history.js';
import { ROUTES } from './combo-routes.js';

// Free practice can recognise another way of playing the same beast.
// This is a comparison of inputs only. A miss is still a miss, and
// demonstrating the combination later gets its own starting positions.
export function practiceVariants(skill, round, main) {
  const selected = round.lesson?.subject ?? 'combo';
  const book = ROUTES[skill];
  if (round.rear || !book?.[selected]) return null;
  const plans = Object.entries(book).map(([subject, { title, steps, night }]) =>
    ({ subject, title, night, steps: steps || main }));
  plans.sort((a, b) => b.steps.length - a.steps.length);
  const limit = plans[0].steps.length;
  const active = plans.find(plan => plan.subject === selected).steps;
  // A singer deliberately waits for a falling leaf between taps.
  const pause = Math.max(CAST_GAP, ...plans.flatMap(p => p.steps.map(step => step.after + .4)));
  const recent = [];
  const endsWith = (steps, size = steps.length) => {
    const offset = recent.length - size;
    if (offset < 0) return false;
    for (let i = 0; i < size; i++) {
      const step = steps[i], press = recent[offset + i];
      if (press.slot !== step.slot || (step.back && !press.back)) return false;
    }
    return true;
  };
  return {
    choice: null,
    recent,
    limit,
    record(slot, at, back, sky) {
      const gap = at - recent.at(-1)?.at;
      if (gap > pause || gap < 0) recent.length = 0;
      recent.push({ slot, at, back });
      while (recent.length > limit || at - recent[0].at > CAST_WINDOW) recent.shift();
      this.choice = null;
      // E Q J is a complete flight at night but is also the beginning
      // of E Q J F J J. Leave the requested longer exercise in place.
      const match = plans.find(plan => (!plan.night || isNight(sky)) && endsWith(plan.steps));
      if (!match || match.subject === selected) return;
      for (let n = match.steps.length; n < active.length; n++) if (endsWith(active, n)) return;
      this.choice = match;
    },
  };
}
