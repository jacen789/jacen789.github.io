export const FIVE_STONES_KEY = 'five_stones_v1';
export const SIGNAL_LOOP_KEY = 'signal_loop_v1';
export const SKY_STACK_KEY = 'sky_stack_v1';
export const PRISM_POP_KEY = 'prism_pop_v1';

export const stageCounts = new Map([
  [FIVE_STONES_KEY, 12], [SIGNAL_LOOP_KEY, 24], [SKY_STACK_KEY, 12], [PRISM_POP_KEY, 18]
]);

export function validCampaign(key, record) {
  if (!stageCounts.has(key) || !Number.isSafeInteger(record?.bestScore) || record.bestScore < 0) return false;
  if (record.stars === undefined) return true;
  const ratings = record.stars;
  if (!ratings || typeof ratings !== 'object' || Array.isArray(ratings)) return false;
  return Object.entries(ratings).every(([stage, stars]) =>
    /^[1-9]\d*$/.test(stage) && Number(stage) <= stageCounts.get(key) &&
    Number.isInteger(stars) && stars > 0 && stars <= 3);
}
