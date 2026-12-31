import { HERO_ROSTER } from '../core/constants.js';
import { isOnWater } from '../core/valley.js';
import { getMechTier } from '../core/roster.js';
import { healMech } from './progression.js';

// Reserve the heal chime and caption for the situational bonus.
const bite = { quiet: true };
const hunt = { label: '吸血' };
const unseen = { hidden: true };

// Read at contact, not on launch. A bank can dry out and an echo can be
// spent while a shot travels. A planner may only sample visible water.
export function drainRate(world, hunter, prey, viewer = null) {
  const hero = HERO_ROSTER[hunter?.heroIdx];
  const attack = hero?.attack;
  if (!attack?.drain || hero.role !== hunter.role || hunter.dead) return 0;
  let favored = false;
  if (attack.prey === 'wild') {
    favored = prey.isBoss === false;
  } else if (attack.prey === 'water') {
    favored = isOnWater(world, prey, null, viewer);
  } else if (attack.prey === 'echo' && world.decoys?.length) {
    const radius = Math.round(hero.skills[1].radius * getMechTier(hunter).scale);
    for (const echo of world.decoys) {
      if (echo.owner === hunter.id && echo.life > 0 &&
          (echo.x - prey.x) ** 2 + (echo.y - prey.y) ** 2 <= radius ** 2) {
        favored = true;
        break;
      }
    }
  }
  return attack.drain * (favored ? 2 : 1);
}

// Callers pass only HP lost, never the attack's nominal power or overkill.
export function drainLife(world, hunter, prey, loss, contact) {
  if (!hunter || !(loss > 0) || hunter.hp >= hunter.maxHp || prey.team === hunter.team) return;
  const rate = drainRate(world, hunter, prey);
  if (!rate) return;
  const before = hunter.hp;
  const favored = rate > HERO_ROSTER[hunter.heroIdx].attack.drain;
  // A blind shot still changes the hunter's own HP. Don't announce
  // whether the victim was near an echo or standing in unseen water.
  const feedback = contact ? (favored ? hunt : bite) : unseen;
  healMech(world, hunter, loss * rate, favored ? '#80ffd4' : '#4ade80', hunter, feedback);
  if (hunter.hp > before) world.onLifeDrain?.(hunter, prey, hunter.hp - before, rate);
}
