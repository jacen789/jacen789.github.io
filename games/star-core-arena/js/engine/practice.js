import { createMulberry32 } from '../../../../shared/rng.js';
import { HEAD_R, HERO_ROSTER, TEAM_BLUE, WORLD_H, WORLD_W } from '../core/constants.js';
import { clamp } from '../core/math.js';
import { resolveObstacleCollision, resolveStructureCollision } from '../core/valley.js';
import { performBasicAttack } from './basic-attack.js';
import { syncMechMaxHp } from './progression.js';
import { activateHeroSkill } from './skills.js';
import { createMech } from './unit.js';
import { SimulationWorld } from './world.js';

// Rehearse a real river fight without a second set of skill/target rules.
// Rotate the whole crossing for red. Avoid mirroring the selected beast on a dummy.
export function createPracticeWorld({ heroIdx, team, coreMod }) {
  const world = new SimulationWorld({ random: createMulberry32(28) });
  world.state = 'playing';
  world.nextWave = Infinity;
  world._worldMaintainCd = Infinity;
  world._meteorTimer = Infinity;
  const flip = team !== TEAM_BLUE;
  function addUnit(index, enemy, x, y) {
    const playerId = world.mechs.length;
    const angle = (enemy !== flip ? Math.PI : 0) - .36;
    const unit = createMech({
      id: 'player_' + playerId, kind: playerId ? 'remote' : 'local', playerId,
      name: HERO_ROSTER[index].name, heroIdx: index, coreMod: playerId ? 0 : coreMod,
      x: flip ? WORLD_W - x : x, y: flip ? WORLD_H - y : y,
      angle, team: enemy ? 1 - team : team,
    });
    syncMechMaxHp(unit, true);
    unit.moveThrottle = unit.input.moveThrottle = unit.spawnProtectTimer = 0;
    unit.input.angle = angle;
    world.mechs.push(unit);
    return unit;
  }
  const other = (primary, alternative) => {
    const skill = HERO_ROSTER[heroIdx].skill === primary ? alternative : primary;
    return HERO_ROSTER.findIndex(hero => hero.skill === skill);
  };
  addUnit(heroIdx, false, 1282, 1442);
  addUnit(other('shield', 'pulse'), true, 1404, 1395);
  // Keep the first river push clear. The archer still returns fire, but
  // won't absorb part of the push unless the player moves it into the path.
  addUnit(other('sniper', 'barrage'), true, 1540, 1247);
  const ally = addUnit(other('blaze', 'frost'), false, 1260, 1570);
  ally.hp = Math.ceil(ally.maxHp * .42);
  return world;
}

// Position a sparring partner using a ground point, never a screen-space
// sprite centre. Keep the pilot and the other targets independently pickable.
export function placePracticeTarget(world, target, x, y) {
  const margin = HEAD_R + 6;
  const at = { x: clamp(x, margin, WORLD_W - margin), y: clamp(y, margin, WORLD_H - margin) };
  resolveObstacleCollision(at, world.obstacles);
  resolveStructureCollision(at, world.structures);
  if (world.mechs.some(m => m !== target && !m.dead && Math.hypot(m.x - at.x, m.y - at.y) < 3 * HEAD_R)) return;
  target.x = at.x;
  target.y = at.y;
  target.combatDelay = 2.5;
}

// Repositioning during the last part of an impact must never get credit
// for water travel. An aborted drag leaves the original motion untouched.
export function stopPracticePush(target) {
  target.pulsePushTime = target.pulseContactGrace = 0;
  target.pulsePlayerSafe = false;
  target.pulseSafeOwnerId = target.waterThreshold = null;
  target.trail?.clear();
  target.trail?.pushHead(target.x, target.y);
}

export function castPracticeSkill(world, slot, angle = null) {
  const pilot = world.getLocalMech();
  if (pilot.dead) return;
  if (slot === -1) {
    pilot.attackCd = 0;
    performBasicAttack(world, pilot, angle);
  } else {
    pilot.skillCooldowns[slot] = 0;
    activateHeroSkill(world, pilot, slot, angle);
  }
  // The archer answers. Blocking, dodging and clearing arrows have visible consequences.
  const archer = world.mechs[2];
  if (!archer.dead) {
    archer.input.attackAimAngle = Math.atan2(pilot.y - archer.y, pilot.x - archer.x);
    archer.input.attackQueued = true;
  }
}
