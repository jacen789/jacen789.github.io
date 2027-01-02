import { exposedReach } from './river-current.js';
import { hasWaterPath, isOnWater } from './valley.js';
import { GULLY, POOL, isNight, isRaining, rainfall } from './river-weather.js';
import { ARENA_BUSHES, ARENA_WILDLIFE, WORLD_H, WORLD_W } from './constants.js';

// An action is visible only on a visible animal. No separate day clock,
// random spawn, team bonus or tracked target is needed on the client.
export const WILD_HABITS = Object.freeze([
  'home', 'sleep', 'shelter', 'seek', 'eat', 'carry', 'share', 'work', 'prowl', 'vigil',
]);

// The daily schedule can run without any hero being present. Short
// interruptions have the same visibility rules as the regular poses.
export const WILD_ACTIONS = Object.freeze([...WILD_HABITS, 'listen', 'calm', 'scatter']);

// A phase received over the network can only describe this species.
// The river shoal already has its own flood-following movement.
export function validHabit(animal, phase) {
  if (animal.kind === 'heluo') return false;
  if (animal.isBoss) {
    const still = animal.kind === 'tyrant' ? 'vigil' : 'sleep';
    return phase === still || phase === 'home' || phase === 'prowl';
  }
  switch (phase) {
    case 'scatter': return Boolean(animal.hasYoung || animal.parentId);
    case 'listen': return ['red_buff', 'earth_boar', 'flood_ape'].includes(animal.kind);
    case 'calm': return ['blue_buff', 'red_buff', 'earth_boar', 'flood_ape'].includes(animal.kind);
    case 'prowl': return false;
    case 'carry': return Boolean(animal.hasYoung);
    case 'eat': case 'share': return Boolean(animal.hasYoung || animal.parentId);
    case 'work': return animal.kind === 'flood_ape' || animal.kind === 'earth_boar';
    case 'shelter': return animal.kind !== 'flood_ape';
    default: return phase === 'seek' || phase === 'home' || phase === 'sleep';
  }
}

export function resting(camp) {
  return camp.habit === 'sleep' || camp.habit === 'shelter' || camp.habit === 'vigil';
}

export function dailyActivity(kind, sky, den) {
  if (!sky) return null;
  const night = isNight(sky);
  const rain = den ? rainfall(sky, den.homeX, den.homeY) >= .25 : isRaining(sky);
  switch (kind) {
    case 'blue_buff': return night ? 'sleep' : rain ? 'shelter' : 'seek';
    case 'red_buff': return !night ? 'sleep' : rain || (sky.condition === 'snow' && (sky.strength ?? 1) >= .48) ? 'shelter' : 'seek';
    case 'flood_ape': return rain ? 'seek' : night ? 'sleep' : 'home';
    case 'earth_boar': return rain ? 'shelter' : night ? 'sleep' : 'seek';
    case 'tyrant': return night ? 'vigil' : 'prowl';
    case 'overlord': return night ? 'prowl' : 'sleep';
    default: return null;
  }
}

const opposite = point => ({ x: WORLD_W - point.x, y: WORLD_H - point.y });
const upperBend = { pool: opposite(POOL), mouth: opposite(GULLY) };
const lowerBend = { pool: POOL, mouth: GULLY };

// The two outer shoals have no tributary within their territory. Always
// use the den, even when the fish has moved up to the mouth of the run.
export function feedingChannel(camp) {
  if (camp.kind !== 'heluo') return null;
  const bend = camp.homeX < WORLD_W / 2 ? upperBend : lowerBend;
  const gap = Math.hypot(bend.pool.x - camp.homeX, bend.pool.y - camp.homeY);
  return gap > 0 && gap <= camp.leashDist ? bend : null;
}

// A visual description only, for a visible fish. No hidden creature
// changes the debris floating down the channel or the shape of the river.
export function shoalActivity(world, camp) {
  if (camp.alive === false || camp.strike || camp.aggroTargetId != null || camp.alert || camp.chasing ||
      camp.obscured || camp.pushTime > 0) return null;
  if (exposedReach(world?.dryBanks, camp.x, camp.y) && !isOnWater(world, camp)) return 'stranded';
  if (camp.returning || camp.combatDelay > 0) return 'return';
  const channel = world?.weather?.foraging > 0 && feedingChannel(camp);
  if (!channel || !hasWaterPath(world, camp, channel.pool)) return 'cruise';
  return Math.hypot(camp.x - channel.mouth.x, camp.y - channel.mouth.y) < 28 ? 'feed' : 'seek';
}

// The near edge of a fruiting crown is reachable from the den. Use
// integer feet so a visible animal still faces the right branch on a
// rounded packet or the half-turned map. No route needs to be sent.
export const GRAZE_RADIUS = 156;
const orchards = new Map();
for (const den of ARENA_WILDLIFE) {
  if (!den.hasYoung) continue;
  const plots = [];
  for (const root of ARENA_BUSHES) {
    if (!root.wood) continue;
    const dx = root.x - den.x, dy = root.y - den.y;
    const distance = Math.hypot(dx, dy);
    const reach = distance - Math.min(50, root.r * .81);
    if (reach <= 0 || reach > GRAZE_RADIUS - den.r) continue;
    plots.push({ root, distance, x: den.x + Math.round(dx * reach / distance),
      y: den.y + Math.round(dy * reach / distance) });
  }
  orchards.set(den.x * WORLD_H + den.y, plots.sort((a, b) => a.distance - b.distance));
}

export function feedingGrounds(camp) {
  return orchards.get(camp.homeX * WORLD_H + camp.homeY);
}

export function feedingSite(camp) {
  if (camp.hasYoung) {
    const plots = feedingGrounds(camp);
    if (!plots) return camp;
    if (camp.habit === 'eat') {
      for (const plot of plots) if (Math.abs(camp.x - plot.x) < 2 && Math.abs(camp.y - plot.y) < 2) return plot;
    }
    return plots[0];
  }
  const sign = camp.homeX < WORLD_W / 2 ? 1 : -1;
  const [x, y] = workSites[camp.kind];
  return { x: camp.homeX + sign * x, y: camp.homeY + sign * y };
}
const workSites = { flood_ape: [61, 52], earth_boar: [-20, 75] };

// Signed time from the hand-off. Use the side of the perch, not the
// number or order of visible siblings. Turning the map keeps the same pair.
export function shareMoment(parent, young) {
  if (!parent?.alive || !young?.alive || young.parentId !== parent.id ||
      parent.obscured || young.obscured || parent.habit !== 'share' || young.habit !== 'share') return null;
  const outer = (young.homeX < parent.homeX) === (parent.homeX < WORLD_W / 2);
  return parent.habitTime - (outer ? .4 : 1.44);
}

export function habitText(camp, sky) {
  switch (camp.habit) {
    case 'scatter': return '受惊';
    case 'home': return Math.hypot(camp.x - camp.homeX, camp.y - camp.homeY) < 1 ? '守巢' : '归巢';
    case 'vigil': return '瞑目';
    case 'sleep': return camp.isBoss ? '伏眠' : '酣睡';
    case 'shelter': return sky?.condition === 'snow' ? '避雪' : '避雨';
    case 'seek': return camp.kind === 'flood_ape' ? '寻水' : camp.kind === 'earth_boar' ? '探泥' : '觅食';
    case 'eat': return camp.kind === 'blue_buff' ? '啄食' : '采果';
    case 'carry': return camp.kind === 'blue_buff' ? '衔食' : '携果';
    case 'share': return '喂幼';
    case 'work': return camp.kind === 'flood_ape' ? '拍水' : '拱土';
    case 'listen': return '循声';
    case 'calm': return '安羽';
    case 'prowl': return '巡守';
    default: return '';
  }
}
