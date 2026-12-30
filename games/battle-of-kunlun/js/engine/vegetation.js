import { recordNote } from '../core/battle-log.js';
import { publishField, leaveCue } from '../core/field-events.js';
import { RIPE, THICKET, regrowthRate, stubbleAt, trampleSite } from '../core/reeds.js';
import { valleyWind } from '../core/river-weather.js';
import { soilSlip, zoneContains } from '../core/water-surface.js';

export function flattenUnderfoot(world, body, path, footing) {
  const plant = trampleSite(world, path, body);
  if (!plant) return;
  world.foliage[plant.id] = 28;
  // A slide must have passed its dry landing, or the body must have
  // really inherited an impulse. Nearby impacts are not a chain.
  const turn = path.depth || footing === 'slide' ? 'opening' : 'trample';
  publishField(world, 'trample', plant, 1, body, turn);
  const seen = leaveCue(world, 'trample', body, plant, turn === 'opening' ? path.witnesses : 3, turn);
  if (seen & (1 << body.team)) recordNote(world, body, 'trample');
}

const WILT_RATE = 36;
function plantLoss(world, root) {
  for (let i = 0; i < world.zones?.length; i++) {
    const z = world.zones[i];
    if (z.kind === 'dry' && zoneContains(z, root)) return WILT_RATE;
  }
  // Only airborne loose sand lays the undergrowth flat. Water and
  // raised soil pin it down. Shade and saturation still govern recovery.
  if (world.weather.condition !== 'wind') return 0;
  const loose = -soilSlip(world, root);
  return loose > 0 ? Math.round(25 * loose * Math.abs(valleyWind(world.weather, root.x, root.y))) : 0;
}

// Sample the match clock, not the camera or a practice weather dial.
// Intact stands skip the soil query outside gusts. Scorched roots
// use their own clock until they give cover again.
export function growPlants(world, dt) {
  if (!world?.foliage || !world.weather || !(dt > 0)) return;
  const beats = Math.floor(world.simTime * 2 + 1e-7) - Math.floor((world.simTime - dt) * 2 + 1e-7);
  if (!(beats > 0)) return;
  for (const root of world.bushes) {
    const before = world.foliage[root.id];
    const loss = plantLoss(world, root);
    if ((!loss && before === RIPE) || stubbleAt(world, root)) continue;
    const change = loss ? -loss : Math.min(27, Math.max(1, Math.round(4 * regrowthRate(world, root))));
    const growth = Math.max(0, Math.min(RIPE, before + beats * change));
    world.foliage[root.id] = growth;
    if (before >= THICKET && growth < THICKET) publishField(world, loss === WILT_RATE ? 'wilt' : 'bury', root);
    if (before < THICKET && growth >= THICKET) publishField(world, 'regrow', root);
  }
}
