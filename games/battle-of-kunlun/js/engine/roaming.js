import { ease, flowers, sunrise } from '../core/valley-shots.js';
import { stepNeutrals } from './neutrals.js';
import { HERO_ROSTER, MATCH_DAY_SECONDS, TEAM_BLUE } from '../core/constants.js';
import { acrossPass, MOUNTAIN_PASSES } from '../core/mountain-passes.js';
import { LANDMARKS } from '../core/landmarks.js';
import { trialBank } from '../core/riverbed.js';
import { followTide } from './sediment.js';
import { FORD } from '../core/stone-ford.js';
import { teamPoint } from '../core/valley.js';
import { WEATHER_PERIOD, updateMatchWeather } from '../core/river-weather.js';
import { restoreAt } from './death-respawn.js';
import { createMech } from './unit.js';

// Familiar ground for the chosen animal. Walking away never triggers a scene change.
const home = {
  frost: 'grove', frenzy: 'jade', dance: 'grove', greed: 'jade',
  decoy: 'jade', coil: 'jade', longevity: 'jade',
  ghost: 'crag', quill: 'crag', warden: 'crag', hunt: 'crag',
  blaze: 'ford', barrage: 'mulberry', shield: 'ford', flood: 'ford',
  pulse: 'mulberry', stone: 'ford', drought: 'bend', venom: 'bend', sniper: 'bend',
};

// The usual grove path passes right by a sleeping family. Start the
// dance on the grass slope where a full step cannot hit the young.
function entrance(key, heroIdx) {
  const skill = HERO_ROSTER[heroIdx].skill;
  if (key === 'grove' && skill === 'dance') return { x: 2050, y: 521, bearing: 2.5 };
  // The outer left ember lands on the reeds, the other two on water.
  if (key === 'ford' && skill === 'blaze') return { ...LANDMARKS.ford, bearing: -Math.PI / 2 };
  // Face the shoulder where a single spread can straddle the rain line.
  if (key === 'jade' && skill === 'blaze') return { x: 319, y: 1431, bearing: -2.54 };
  if (key === 'mulberry' && skill === 'pulse') return { x: FORD.x - 143, y: FORD.y - 118, bearing: Math.atan2(118, 143) };
  // Each ground shaper can visit the head of the pass or its dry inland twin.
  if ((key === 'crag' || key === 'jade') && ['pulse', 'flood', 'stone'].includes(skill)) {
    const pass = MOUNTAIN_PASSES[key === 'jade' ? 0 : 4];
    return { ...acrossPass(pass, skill === 'pulse' ? -126 : -206), bearing: Math.atan2(pass.dx, -pass.dy) };
  }
  return LANDMARKS[key];
}

export function beginRoam(world, addUnit, team, heroIdx) {
  const key = home[HERO_ROSTER[heroIdx].skill];
  const site = entrance(key, heroIdx);
  // Visit the valley before the armies arrive. The bare plinths remain on the paths.
  world.structures = [];
  world.practice.roam = { site: key, hour: 4, hold: false };
  world.weather = updateMatchWeather({}, world.practice.roam.hour);
  addUnit(heroIdx, false, site.x, site.y, site.bearing);
}

export function stepRoamSky(world, dt) {
  const visit = world.practice.roam;
  if (!visit.hold) visit.hour = (visit.hour + dt) % WEATHER_PERIOD;
  updateMatchWeather(world.weather, visit.hour);
  if (world.dams) followTide(world);
}

// Skip the sky, never the simulation. A burning feather keeps the same
// fuse, a fish still has to swim and a stone bank stays underfoot.
const watches = [
  [4, '候晴'], [29, '候雨'], [46, '入夜'], [64, '雨歇'], [89, '退水'], [111, '破晓'],
];

// A direct visit picks the same time as a match, including the river
// level and light. Changing skies never fast-forwards projectiles.
export const SKY_STOPS = Object.freeze([
  ['clear', '晴', 4], ['wind', '谷风', 11], ['rain', '涨水', 29],
  ['storm', '雷雨', 45], ['night-rain', '夜雨', 56], ['break', '雨歇', 64],
  ['mist', '河雾', 73], ['ebb', '退水', 86],
  ['night', '夜', 90], ['snow', '飞雪', 98], ['dawn', '黎明', 113],
]);

export function visitWeather(world, key, hold = false) {
  const stop = SKY_STOPS.find(([id]) => id === key);
  const trip = world.practice?.roam;
  if (!stop || !trip) return false;
  trip.hour = stop[2];
  if (hold) trip.hold = true;
  stepRoamSky(world, 0);
  return true;
}

function nextWatch(world) {
  const now = world.practice.roam.hour;
  const day = Math.floor(now / MATCH_DAY_SECONDS) * MATCH_DAY_SECONDS;
  const next = watches.find(([at]) => day + at > now + 2);
  if (next) return [day + next[0], next[1]];
  return [(day + MATCH_DAY_SECONDS + watches[0][0]) % WEATHER_PERIOD, watches[0][1]];
}

export function skyAction(world) {
  return nextWatch(world)[1];
}

export function turnSky(world) {
  world.practice.roam.hour = nextWatch(world)[0];
  stepRoamSky(world, 0);
}

export function visitSite(world, key) {
  if (!world.practice?.roam || !Object.hasOwn(LANDMARKS, key)) return false;
  const pilot = world.getLocalMech();
  const trip = world.practice.roam;
  trip.bank = null;
  if (key === 'bend' && pilot.ownSkill === 'stone') {
    const near = pilot.team === TEAM_BLUE ? 2 : 1;
    trip.bank = trialBank(world.dams === near ? -1 : 1);
  }
  const { x, y, bearing } = trip.bank || entrance(key, pilot.heroIdx);
  const point = teamPoint(x, y, pilot.team);
  point.angle = bearing + (pilot.team === TEAM_BLUE ? 0 : Math.PI);
  restoreAt(world, pilot, point);
  pilot.spawnProtectTimer = 0;
  world.practice.roam.site = key;
  world.practice.roam.mended = null;
  world.practice.roam.placement = null;
  world.practice.opening = null;
  world.practice.frame = null;
  return true;
}

// The same seat owns the controls. Clocks, wildlife and the bed remain
// in place, but no old projectile or unfired technique changes owner.
export function changeTraveller(world, heroIdx) {
  if (!world.practice?.roam || !Number.isInteger(heroIdx) || !HERO_ROSTER[heroIdx]) return false;
  const pilot = world.getLocalMech();
  if (!pilot || pilot.heroIdx === heroIdx) return false;
  const { id, kind, team, playerId, coreMod, x, y, angle } = pilot;
  const next = createMech({ id, kind, team, playerId, coreMod, x, y, angle,
    heroIdx, name: HERO_ROSTER[heroIdx].name });
  for (const key of ['streams', 'blazeZones', 'decoys', 'barrageArrows', 'swoops', 'groundMarks',
                     'afterimages', 'castFlares', 'slashArcs', 'vfxArcs', 'shockwaves']) {
    if (world[key]) world[key].length = 0;
  }
  world.zones = world.zones.filter(z => z.team === -1);
  world.mechs[world.mechs.indexOf(pilot)] = next;
  const target = world.practice.roam.placement;
  if (target && Math.hypot(target.x - x, target.y - y) > 495) world.practice.roam.placement = null;
  restoreAt(world, next, { x, y, angle });
  next.spawnProtectTimer = next.moveThrottle = next.input.moveThrottle = 0;
  next.input.angle = angle;
  world.practice.opening = null;
  world.practice.frame = null;
  return true;
}

// A visit uses a separate roaming valley. Pass through the flowering
// grove just after the rain and reach the ford as the snow begins.
const journey = [
  [0, 111, 'mulberry', sunrise, 1.94],
  [32, 145, 'jade', LANDMARKS.jade, 1.54],
  [75, 192, 'grove', flowers, 1.78],
  [97, 214, 'crag', LANDMARKS.crag, 1.49],
  [116, 226, 'ford', LANDMARKS.ford, 1.62],
  [144, 239, 'mulberry', sunrise, 1.94],
];

export function travelValley(world, dt, reduced) {
  if (!world.practice?.roam || world.duelMode) return;
  const visit = world.practice.roam;
  const time = ((visit.travel || 0) + dt) % 144;
  visit.travel = time;
  let i = 0;
  while (journey[i + 1][0] <= time) i++;
  const at = journey[i], next = journey[i + 1];
  const part = (time - at[0]) / (next[0] - at[0]);
  const t = reduced ? 0 : ease(Math.max(0, Math.min(1, (part - .08) / .84)));
  const x = at[3].x + (next[3].x - at[3].x) * t;
  const y = at[3].y + (next[3].y - at[3].y) * t;
  world.camX = x;
  world.camY = y;
  world.camZoom = at[4] + (next[4] - at[4]) * t;
  visit.site = at[2];
  visit.hour = (at[1] + part * (next[1] - at[1])) % MATCH_DAY_SECONDS;
  visit.hold = true;
  stepRoamSky(world, 0);
  world.simTime += dt;
  world.elapsed += dt;
  if (dt > 0) stepNeutrals(world, dt);
}
