import { HERO_ROSTER, MATCH_DAY_SECONDS, TEAM_BLUE } from '../core/constants.js';
import { acrossPass, MOUNTAIN_PASSES } from '../core/mountain-passes.js';
import { LANDMARKS } from '../core/landmarks.js';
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
  if (key === 'grove' && skill === 'dance') return { x: 2035, y: 617, bearing: 2.84 };
  // The outer left ember lands on the reeds, the other two on water.
  if (key === 'ford' && skill === 'blaze') return { ...LANDMARKS.ford, bearing: -Math.PI / 2 };
  if (key === 'mulberry' && skill === 'pulse') return { x: 306, y: 260, bearing: Math.atan2(118, 143) };
  if (key === 'crag' && ['pulse', 'flood', 'stone'].includes(skill)) {
    const pass = MOUNTAIN_PASSES[4];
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
  const { x, y, bearing } = entrance(key, pilot.heroIdx);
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
