import { svgEl } from '../../../../shared/app-kit.js';

// Emblems use the same silhouettes as the cast, independent of OS emoji.
const marks = {
  attack: 'M5 27l8-8m-5-2 7 7m-5-5L22 5l6-1-1 6-14 12M7 25l-1-1m11-9 6-6',
  recover: 'M15 4C10 12 6 14 6 20a10 10 0 0020 0C26 14 21 12 17 4M11 20h10m-5-5v10',
  frost_q: 'M3 24l2-15 6 11-8 4m13-21-4 17 4 8 4-8-4-17m13 21-2-15-6 11 8 4',
  frost_e: 'M16 3v26M4 9l24 14M4 23 28 9M12 7l4 4 4-4M12 25l4-4 4 4M6 15l5-3 0-5M21 7v5l5 3M6 17l5 3v5m10 0v-5l5-3',
  frost: 'M6 17a5 5 0 011-10A8 8 0 0122 9c9-1 8 9 2 9M12 14l-4 8m10-7-6 13m10-7-3 6',
  pulse_q: 'M7 11c0-7 18-7 18 0s-18 7-18 0M7 11v8c0 7 18 7 18 0v-8M3 19l-1 4 5 4m22-8 1 4-5 4M10 4l7 7',
  pulse_e: 'M19 3 6 18h9l-2 10 13-16h-9l2-9M4 24l4 3m20-6-5 5',
  pulse: 'M18 3 9 16h7l-2 11 10-14h-7zM7 9C0 18 4 25 10 28m15-5c6-9 2-15-3-18M4 4 2 8m28 16-2 4',
  shield_q: 'M8 15l9-9 11 8-3 11H12l-4-10m8-7 3 10-6 6m6-6 9-3M2 8h7M2 16h3M3 23h5',
  shield_e: 'M16 3C12 7 8 8 5 8v9q2 8 11 12 9-4 11-12V8q-7 0-11-5zM11 16h10m-5-5v10',
  shield: 'M16 3 4 9v14l12 6 12-6V9L16 3m0 6 6 4v6l-6 4-6-4v-6l6-4m0-6v6m-6 4L4 9m18 4 6-4M16 23v6m-6-10-6 4m18-4 6 4',
  frenzy_q: 'M2 11h16c6 0 5-9 0-7q-3 1-2 4M6 16h19c5 0 5-7 1-7M2 21h13c5 0 4 8-1 7q-3-1-2-4',
  frenzy_e: 'M15 26Q4 24 3 6l10 8 3 8 3-8 10-8q-1 17-12 20M6 15l5 3m15-3-5 3M16 4v6',
  frenzy: 'M16 28q-1-11-12-12l7 7M16 28q1-11 12-12l-7 7M9 13 3 4l10 5 3 9 3-9 10-5-6 9M16 6V3',
  sniper_q: 'M3 29 23 9M6 19l1-7 9-8 12-1-1 12-8 9-8 2m10-8 6-6m-13-2-3 5',
  sniper_e: 'M5 26C18 24 24 18 27 5q-4 8-10 6T3 16q9-1 12 3M5 8l3-4m0 5 5-3',
  sniper: 'M3 16h26M16 3v9m0 8v9M7 11Q16 0 25 11M7 21q9 11 18 0M11 16l5-4 5 4-5 4-5-4',
  ghost_q: 'M3 24 14 7l4 9 11-9-10 18-5-8zM2 14l6-8m14 21 6-9',
  ghost_e: 'M5 14 8 5l2 8-5 13v-12m8 1 5-12v10l-7 16 2-14m8 3 7-11-2 13-9 7z',
  ghost: 'M4 20 3 4l10 7h6L29 4l-2 16-11 9zM8 16l4 2m12-2-4 2m-6 4h4',
  blaze_q: 'M3 20q1-8 23-17l-5 10 8-4q-3 17-15 19C4 30 0 22 9 16l3 3 5-7q1 8-4 12',
  blaze_e: 'M4 18q0 9 12 11 13-2 12-13l-6 4Q25 9 14 3q1 11-5 14L7 9q-3 5-3 9M12 25l5-6 2 6',
  blaze: 'M3 22c0-6 6-9 4-14l5 4 5-9 4 11 5-4-1 8 4-1q-2 9-12 12m-1-1L9 23l7-5 5 4',
  decoy_q: 'M3 24Q16 19 18 4 4 7 3 24m9 4Q25 23 29 9 14 11 12 28',
  decoy_e: 'M4 19 3 6l9 8h8l9-8-1 13-12 10zM10 18l3 2m9-2-3 2M16 3l3 4-3 4-3-4z',
  decoy: 'M16 27Q-1 22 3 9q8 3 10 11M16 27Q33 22 29 9q-8 3-10 11M16 27q-9-15 0-24 9 9 0 24M4 24l5 3m19-3-5 3',
  barrage_q: 'M16 3v26M4 6l7 20M28 6l-7 20M10 10l6-7 6 7M3 12l1-6 6 3m12 0 6-3 1 6',
  barrage_e: 'M3 18Q8 5 20 5q11 0 8 11-6-11-12-2T3 24q15 7 25-3M8 25l3-1',
  barrage: 'M8 4 4 20m-2-5 2 5 6-4M19 3l-6 24m-3-7 3 7 7-6M29 8l-4 17m-2-6 2 6 5-4',
  greed_q: 'M10 22V8l14-4v16M10 22c0 6-9 6-7 1q1-3 7-3m14 1c0 6-9 6-7 1q1-3 7-3M11 13l12-4',
  greed_e: 'M3 15q0 9 13 13 13-4 13-13l-13 4zM16 3q-10 8 0 16 10-8 0-16M5 8l4 4m18-4-4 4',
  greed: 'M16 28V12M9 28h14M16 21q-14 0-13-15l10 6m3 9q14 0 13-15l-10 6M16 3l3 4-3 4-3-4z',
};

export function drawEmblem(el, skill) {
  if (!el?.replaceChildren || !marks[skill] || typeof document === 'undefined' || !document.createElementNS) return;
  el.replaceChildren(svgEl('svg', { viewBox: '0 0 32 32', 'aria-hidden': 'true' }, svgEl('path', { d: marks[skill] })));
}
