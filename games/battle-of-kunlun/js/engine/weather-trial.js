import { HERO_ROSTER, SKILL_CONFIG, getHeroKit } from '../core/constants.js';
import { hiddenFrom } from '../core/team-sight.js';
import { POOL, updateWeather } from '../core/river-weather.js';
import { hasWaterPath, teamPoint } from '../core/valley.js';
import { activateHeroSkill } from './skills.js';

export function openBend(world, addUnit, team, defending, wetStart) {
  const local = defending ? 'stone' : 'pulse';
  const place = (skill, x, y, bearing) => {
    const at = teamPoint(x, y, Number(defending));
    return addUnit(HERO_ROSTER.findIndex(h => h.skill === skill), skill !== local, at.x, at.y, bearing);
  };
  // Either seat starts below the mark, even in the rotated camera.
  // Out of each other's direct reach, both can target the swimming fish.
  if (defending) place('stone', POOL.x, POOL.y, -1.24);
  place('pulse', 2250, 2546, -1.18);
  if (!defending) place('stone', POOL.x, POOL.y, -1.24);
  const pool = teamPoint(POOL.x, POOL.y, Number(Boolean(team) !== defending));
  const distance = c => Math.hypot(c.x - pool.x, c.y - pool.y);
  const camp = world.neutrals.filter(c => c.kind === 'heluo').sort((a, b) => distance(a) - distance(b))[0];
  world.neutrals = [camp];
  world.practice.camp = camp;
  world.weather = updateWeather({ wetStart, defending, lift: 0 }, 0);
  world.practice.weather = world.weather;
}

export function stepWeatherTrial(world, dt) {
  const { camp, weather } = world.practice;
  updateWeather(weather, world.simTime);
  if (!weather.defending) return;
  const [bird, bull] = world.mechs;
  if (!camp.alive || bull.dead || bird.dead) {
    weather.lift = 0;
    return;
  }
  // Telegraph a real cast. Once the hoof is raised the bird is free to
  // cut the route, leave the pool, or wait and sidestep the landing.
  if (weather.lift > 0) {
    weather.lift = Math.max(0, weather.lift - dt);
    if (weather.lift <= 1e-8) {
      weather.lift = 0;
      activateHeroSkill(world, bull, 0);
    }
  } else if (world.simTime >= 1 && !bull.skillCooldowns[0] &&
      !hiddenFrom(world, bird, bull.team) && world.hasSight(bull.team, camp) &&
      Math.hypot(camp.x - bull.x, camp.y - bull.y) <= getHeroKit(bull.heroIdx)[0].radius + camp.r &&
      Math.hypot(camp.x - bird.x, camp.y - bird.y) <= SKILL_CONFIG.waterEcho.reach &&
      hasWaterPath(world, camp, bird)) {
    weather.lift = 1.25;
  }
}
