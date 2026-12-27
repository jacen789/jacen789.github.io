import { ARENA_NEUTRAL_CAMPS } from '../core/constants.js';
import { feedingChannel } from '../core/wild-habits.js';
import { updateMatchWeather } from '../core/river-weather.js';
import { teamPoint } from '../core/valley.js';

// Look in from the clearing, outside the largest alert boundary.
// The hero can still step forward, use skills or start a real fight.
const clearings = {
  blue_buff: [137, 165, 0],
  red_buff: [152, 152, 3],
  flood_ape: [152, 152, 1],
  earth_boar: [-186, 108, 0],
  tyrant: [100, 193, 3],
  overlord: [-100, -193, 0],
  heluo: [220, -10, 2],
};

export const viewingOrder = Object.keys(clearings);
export function observationKind(name) {
  if (name === '1') return viewingOrder[0];
  return ARENA_NEUTRAL_CAMPS.find(c => c.name === name && viewingOrder.includes(c.kind))?.kind;
}

const daylight = [
  { title: '晴', action: '候雨', at: 4 },
  { title: '雨', action: '入夜', at: 28 },
  { title: '夜雨', action: '雨歇', at: 50 },
  { title: '夜', action: '天亮', at: 92 },
];

// Each button moves to one more run of the same exercise. Both the
// clearing and the coach sample the match clock at the same instants.
const [sun, rain, shower, night] = daylight;
// In the inner bend, stop once between the last raindrop and the ebb.
// Both sides still use the same terrain and hunting clock as a match.
const riverSkies = [sun, rain, shower, { title: '雨歇', action: '退水', at: 67.9 }, night];
const comparisons = {
  pulse: [
    { action: '雨中练', title: '雨中多接一招 F，试试能否传到后排' },
    { sky: rain, action: '换晴天', title: '换成晴天，比较同一套连招' },
    { sky: sun, action: '回基础', title: '返回基础合鼓教学' },
  ],
  barrage: [
    { sky: sun, action: '入夜', title: '原地入夜，再练一次贴身散射' },
    { sky: night, action: '天亮', title: '回到白天，比较落点与散射' },
  ],
};

export function lessonWeather(world, skill, index = 0) {
  const choices = comparisons[skill];
  if (!choices) return null;
  const choice = choices[index] || choices[0];
  if (choice.sky) world.weather = updateMatchWeather({}, choice.sky.at);
  return { ...choice, next: (choices.indexOf(choice) + 1) % choices.length };
}

export function changeSky(world) {
  const view = world.practice.observation;
  view.index = (view.index + 1) % view.skies.length;
  updateMatchWeather(world.weather, view.skies[view.index].at);
}

export function openClearing(world, addUnit, team, heroIdx, kind, skyIndex) {
  const [dx, dy, start] = clearings[kind];
  const index = skyIndex ?? start;
  const fish = kind === 'heluo';
  const skies = fish ? riverSkies : daylight;
  const sites = world.neutrals.filter(c => c.kind === kind && (!fish || feedingChannel(c)));
  const camp = sites[team] || sites[0];
  // A boss has a single den on the map. This local visit begins after
  // its normal entry. Neither a change of sky nor a defeat respawns it.
  if (camp.isBoss) Object.assign(camp, { alive: true, hp: camp.maxHp, respawnTimer: 0 });
  const { x, y } = teamPoint(camp.homeX, camp.homeY, team);
  const sign = camp.isBoss && team ? -1 : 1;
  world.practice.camp = camp;
  world.practice.observation = { index, skies };
  world.weather = updateMatchWeather({}, skies[index].at);
  world.soloAssist = false;
  addUnit(heroIdx, false, x + sign * dx, y + sign * dy, Math.atan2(-sign * dy, -sign * dx));
}
