import { createMulberry32 } from '../../../../shared/rng.js';
import { HERO_ROSTER, ROLE_ORDER } from './constants.js';
import { botCoreMod } from './roster.js';

// Four beasts per role give three ways to split the field in two.
// Shuffle each role independently so teammates change as well as opponents.
function drawCycle(random, last) {
  const rounds = Array.from({ length: 6 }, () => []);
  for (const role of ROLE_ORDER) {
    const group = HERO_ROSTER.filter(h => h.role === role);
    for (let i = group.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [group[i], group[j]] = [group[j], group[i]];
    }
    // Across cycles bring back just one of the last two, as between pairs.
    if (last && last.includes(group[0]) === last.includes(group[1])) {
      [group[1], group[2]] = [group[2], group[1]];
    }
    for (let i = 1; i < group.length; i++) {
      const first = (i - 1) * 2;
      const flip = random() < .5 ? 0 : 1;
      rounds[first + flip].push(group[0], group[i]);
      rounds[first + 1 - flip].push(...group.filter((_, j) => j !== 0 && j !== i));
    }
  }
  return rounds;
}

// Retain only the current pool and the unplayed draws, never live units.
// The takeover seat has the same seal policy as the other nine.
export function drawSpectators(seed, previous) {
  const random = createMulberry32('cinema/' + seed);
  const [pool, ...remaining] = previous?.remaining.length
    ? previous.remaining : drawCycle(random, previous?.pool);
  const choices = pool.filter(h => h.idx !== previous?.heroIdx);
  const heroIdx = choices[Math.floor(random() * choices.length)].idx;
  return { pool, remaining, heroIdx, coreMod: botCoreMod(heroIdx, seed) };
}
