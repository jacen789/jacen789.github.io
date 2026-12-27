import { zoneContains } from './valley.js';
import { MATCH_DAY_SECONDS } from './config.js';

// Inert terrain uses the existing surface types. The original spell's
// team, damage, target list and cooldown never transfer to its remains.
export const RIVERBED = Object.freeze({
  sandbar: { field: 'bank', radius: 80, duration: MATCH_DAY_SECONDS, name: '沙洲', change: '涨水冲开' },
  backwater: { field: 'flood', radius: 106, duration: MATCH_DAY_SECONDS / 2, name: '余泽', change: '清水无毒' },
  parched: { field: 'dry', radius: 145, duration: MATCH_DAY_SECONDS / 2, name: '旱痕', change: '雨来复湿' },
});

// Prefer the dry footprint when a fresh source runs into a bank.
export function bedUnderfoot(world, pilot) {
  let wet = null;
  for (const z of world.zones || []) {
    if (!zoneContains(z, pilot)) continue;
    if (z.kind === 'bank' || z.kind === 'dry') return RIVERBED[z.artId] ? z : null;
    if (z.artId === 'backwater') wet = z;
  }
  return wet;
}
