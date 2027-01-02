import { updateMatchWeather } from '../core/river-weather.js';
import { lessonSubject } from './combo-routes.js';
import { stageExample, stageRoute } from './lesson-scenes.js';
import { beginRoam } from './roaming.js';
import { lessonWeather, openClearing } from './observation.js';
import { openBend } from './weather-trial.js';
import { createMulberry32 } from '../../../../shared/rng.js';
import { BEAST_SPACING, HEAD_R, HERO_ROSTER, LENGTH_TIERS, TEAM_BLUE, WORLD_H, WORLD_W } from '../core/constants.js';
import { isShellGuard, lanePoint, laneProjection } from '../core/lanes.js';
import { clamp } from '../core/math.js';
import { holdsGround, resolveObstacleCollision, resolveStructureCollision, teamPoint } from '../core/valley.js';
import { spawnPortals } from './world-events.js';
import { performBasicAttack } from './basic-attack.js';
import { deployFormation, stepLane } from './minions.js';
import { damageMech } from './damage.js';
import { wildFootprint } from './wild-hunt.js';
import { heatContact } from '../core/world-reactions.js';
import { damageStructure, getTeamTurret, initArenaNeutrals, initArenaStructures, stepStructuresAndNeutrals } from './objectives.js';
import { fireBarrageSalvo } from './projectiles.js';
import { syncMechMaxHp } from './progression.js';
import { activateHeroSkill } from './skills.js';
import { createMech } from './unit.js';
import { SimulationWorld } from './world.js';

// Open flanks with space for a sidestep on the actual map. Start the
// pilot inside the alert ring, facing the chosen camp.
const campApproaches = {
  blue_buff: [71, 117],
  red_buff: [-60, -119],
  flood_ape: [-130, 50],
  earth_boar: [-126, 54],
  heluo: [-83, -75],
  tyrant: [-78, 166],
  overlord: [78, -166],
};

// Rehearse a real river fight without a second set of skill/target rules.
// Rotate the whole crossing for red. Use a different default opponent unless the player chose a mirror.
export function createPracticeWorld({ heroIdx, team, coreMod, scene = 'river', teaching = false, subject, skyIndex, campKind = 'blue_buff', bank = false, frontline = false, rivalIdx, duelLevel,
  rivalCoreMod, rivalDifficulty, cover = 'open', defending = false, wetStart = false }) {
  const world = new SimulationWorld({ random: createMulberry32(28) });
  world.practice = { scene, liveCooldowns: ['combo', 'weather', 'roam', 'sight'].includes(scene) };
  world.state = 'playing';
  world.nextWave = Infinity;
  initArenaStructures(world);
  initArenaNeutrals(world);
  spawnPortals(world);
  const flip = team !== TEAM_BLUE;
  const sparring = scene === 'combo' && !teaching;
  const seal = sparring && (rivalCoreMod === 1 || rivalCoreMod === 2) ? rivalCoreMod : 0;
  const difficulty = sparring && rivalDifficulty === 'expert' ? 'expert' : 'standard';
  const tier = LENGTH_TIERS[sparring && [11, 21].includes(duelLevel) ? duelLevel - 1 : 0];
  function addUnit(index, enemy, x, y, bearing = -.36) {
    const playerId = world.mechs.length;
    const angle = (enemy !== flip ? Math.PI : 0) + bearing;
    const unit = createMech({
      id: 'player_' + playerId, kind: playerId ? 'remote' : 'local', playerId,
      name: HERO_ROSTER[index].name, heroIdx: index, coreMod: playerId ? seal : coreMod,
      x: flip ? WORLD_W - x : x, y: flip ? WORLD_H - y : y,
      angle, team: enemy ? 1 - team : team, length: tier.minLen,
    });
    unit.growthTier = tier.tier;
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
  if (scene === 'river' && subject === 'lostLock') {
    // Same gate, same retreat and same rain. Let the actual targeting
    // code acquire the pilot. The warning freezes until the first input.
    const gate = getTeamTurret(world, 1 - team);
    const p = teamPoint(gate.x, gate.y, team);
    const pilot = addUnit(heroIdx, false, p.x - 144, p.y, Math.PI);
    world.practice.study = subject;
    world.practice.openingHp = pilot.hp;
    world.practice.liveCooldowns = true;
    world.structures = [gate];
    world.neutrals = [];
    world.weather = updateMatchWeather({}, 45);
    if (!bank) heatContact(world, { x: pilot.x + (flip ? 124 : -124), y: pilot.y });
    stepStructuresAndNeutrals(world, 1 / 60);
    return world;
  }
  // Return from a report to two arrangements of the same strike.
  // The button changes only the hour or the initial spacing. Every
  // contact, including a miss after dragging, goes through real combat.
  if (scene === 'river' && ['slide', 'sink', 'transfer', 'trample'].includes(subject)) {
    world.structures = [];
    world.neutrals = [];
    world.practice.study = subject;
    const sand = subject === 'sink';
    const tree = subject === 'trample' && world.bushes.find(b => b.wood);
    const x = tree ? tree.x - 119 : sand ? 1687 : subject === 'slide' ? 1656 : 1800;
    const y = tree ? tree.y : sand ? 615 : subject === 'slide' ? 1394 : 1800;
    const afterRain = subject === 'slide' ? !bank : sand && bank;
    world.weather = updateMatchWeather({}, afterRain ? 45 : 4);
    addUnit(heroIdx, false, x - 158, y, 0);
    addUnit(other('frenzy', 'sniper'), true, x, y + (tree && bank ? 117 : 0), 0);
    if (subject === 'transfer') addUnit(other('shield', 'pulse'), false, x + 101, y + (bank ? 121 : 0), 0);
    return world;
  }
  if (scene === 'sight') {
    // A straight stretch of road. No allied scouts and no false targets.
    world.structures = [];
    world.neutrals = [];
    world.fountains = [];
    world.portals = [];
    addUnit(heroIdx, false, 1520, 182, 0);
    world.practice.lookout = addUnit(other('ghost', 'pulse'), true, 2040, 182, 0);
    world.weather = updateMatchWeather({}, skyIndex ? 90 : 4);
    return world;
  }
  if (scene === 'roam') {
    beginRoam(world, addUnit, team, heroIdx);
    return world;
  }
  if (scene === 'observe') {
    openClearing(world, addUnit, team, heroIdx, campKind, skyIndex);
    return world;
  }
  if (scene === 'weather') {
    openBend(world, addUnit, team, defending, wetStart);
    return world;
  }
  if (scene === 'portal') {
    // Both origins can be approached, passed through and used repeatedly.
    const gate = world.portals[0];
    addUnit(heroIdx, false, gate.x - 68, gate.y + 38);
    return world;
  }
  if (scene === 'jungle') {
    const sites = world.neutrals.filter(c => c.kind === campKind);
    const camp = sites[flip ? sites.length - 1 : 0];
    world.practice.camp = camp;
    // Sample the real ford at dawn or under rain. Only the waterline
    // and light are held still. Fish, knockback and spells run normally.
    if (camp.kind === 'heluo') {
      world.practice.ford = true;
      world.weather = updateMatchWeather({ wetStart }, 0);
    }
    // Each boss has one real pit. Rotate its approach with the camera
    // instead of placing the other species in a mirrored pit.
    if (camp.isBoss) Object.assign(camp, { alive: true, hp: camp.maxHp, respawnTimer: 0 });
    const { x, y } = teamPoint(camp.x, camp.y, team);
    const sign = flip && camp.isBoss ? -1 : 1;
    const [dx, dy] = campApproaches[camp.kind];
    addUnit(heroIdx, false, x + sign * dx, y + sign * dy, Math.atan2(-sign * dy, -sign * dx));
    return world;
  }
  // Stage the same damaged wall in all three siege drills. Only the
  // current health changes. The next real wave still needs an escort.
  if (scene === 'siege' || scene === 'defense' || scene === 'fang') {
    const target = scene === 'defense' ? team : 1 - team;
    getTeamTurret(world, target, scene === 'fang' ? 'bottom' : 'mid').hp = 960;
  }
  if (scene === 'fang') {
    // Start at the last few hits. Both seats use the one real lair.
    // The arriving wave and the adjacent tower keep their match stats.
    const beast = world.neutrals.find(c => c.kind === 'overlord');
    world.practice.camp = beast;
    Object.assign(beast, { alive: true, hp: 42, respawnTimer: 0, combatDelay: 10 });
    const x = flip ? WORLD_W - beast.x : beast.x;
    const y = flip ? WORLD_H - beast.y : beast.y;
    addUnit(heroIdx, false, x - 112, y + 88);
    // Keep the path to the wave clear. Drag this rival into the pit
    // before the last hit to try denying a claim with displacement.
    addUnit(other('shield', 'pulse'), true, x + 125, y + 55);
    const tower = getTeamTurret(world, 1 - team, 'bottom');
    world.wave = 1;
    deployFormation(world, team, laneProjection(tower, tower.lane, team).along - tower.attackRange - 1100, tower.lane);
    return world;
  }
  if (scene === 'defense') {
    // The first ray crosses an empty ring. By the second, a guard can
    // be tanking it. Sidestep, draw the aim away, or cut off the wave.
    const tower = getTeamTurret(world, TEAM_BLUE);
    const enemy = 1 - team;
    // Stand behind the eaves so an idle pilot does not soak up the
    // archer's shots. Moving forward to meet the wave is a real choice.
    // Angle both positions across the lane so the archer's body clears
    // the upper controls even at 480 × 270, without moving into range.
    addUnit(heroIdx, false, tower.x - 82, tower.y + 42);
    const eagle = HERO_ROSTER.findIndex(hero => hero.skill === 'sniper');
    const archer = addUnit(eagle, true, tower.x + 315, tower.y - 161);
    const home = getTeamTurret(world, team);
    const along = laneProjection(home, home.lane, enemy).along;
    world.wave = 1;
    deployFormation(world, enemy, along - home.attackRange - 250, home.lane);
    activateHeroSkill(world, archer, 2);
    return world;
  }
  if (scene === 'siege') {
    // Use the normal lane and aggro rules. The pilot has time to go first
    // or to wait for the two front units to enter the firing circle.
    const tower = getTeamTurret(world, 1 - TEAM_BLUE);
    const along = laneProjection(tower, tower.lane, TEAM_BLUE).along;
    addUnit(heroIdx, false, tower.x - 182, tower.y + 302);
    addUnit(other('shield', 'pulse'), true, tower.x + 140, tower.y + 75);
    world.wave = 1;
    deployFormation(world, team, along - tower.attackRange - 250);
    return world;
  }
  const atFord = (index, enemy, dx, dy, bearing) => addUnit(index, enemy, WORLD_W / 2 + dx, WORLD_H / 2 + dy, bearing);
  if (scene === 'combo') {
    // The roster, seal, HP and attack clocks are real. Only the starting
    // gap is fixed, identically for either target and both team views.
    // A short dash past the target would otherwise draw a shot from
    // the opposite outer tower. Keep the crossing, grass and walls.
    for (const s of world.structures) if (s.lane === 'mid' && s.role === 'outer') {
      s.destroyed = true;
      s.hp = 0;
    }
    world.neutrals = [];
    const skill = HERO_ROSTER[heroIdx].skill;
    subject = lessonSubject(skill, subject);
    const trait = teaching && subject === 'trait';
    const drum = trait && skill === 'pulse';
    let comparison = teaching && !subject ? lessonWeather(world, skill, skyIndex) : null;
    if (drum) comparison = lessonWeather(world, skill, skyIndex ? 2 : 1);
    const offset = HERO_ROSTER[heroIdx].role === 'marksman' ? 166 : 105;
    const index = sparring && Number.isInteger(rivalIdx) && HERO_ROSTER[rivalIdx] ? rivalIdx : frontline ? other('shield', 'warden') : other('sniper', 'barrage');
    let rival, rear, lesson;
    const separate = teaching && subject && !drum;
    if (separate) {
      const stage = subject === 'counter' || subject === 'special' ? stageRoute : stageExample;
      ({ rival, comparison, lesson } = stage(world, atFord, HERO_ROSTER[heroIdx], subject, trait && Boolean(skyIndex)));
    } else if (comparison?.sky && skill === 'pulse') {
      // The ward keeps Lu Wu on the dry lip of the river. The first
      // impact breaks his shield, but only a wet landing reaches the
      // river. The archer is beyond both the ward and the direct beat.
      atFord(heroIdx, false, -455, 0, 0);
      rival = atFord(other('warden'), true, -184, 0, 0);
      rear = atFord(other('sniper'), true, 41, 0, 0);
      activateHeroSkill(world, rival, 1);
      if (drum) {
        lesson = { subject, title: '余雷传到后排', condition: skyIndex ? '晴天' : '雨天' };
        comparison.action = skyIndex ? '雨天' : '晴天';
        comparison.title = '同一落点，换成' + comparison.action;
        comparison.next = skyIndex ? 0 : 1;
      }
    } else {
      addUnit(heroIdx, false, WORLD_W / 2 - offset, WORLD_H / 2, 0);
      rival = addUnit(index, true, WORLD_W / 2 + offset, WORLD_H / 2, 0);
    }
    world.soloAssist = false;
    // A support needs someone to protect. Keep the timed free duel one on one.
    if (!separate && teaching && HERO_ROSTER[heroIdx].role === 'support') {
      const patient = atFord(other('shield'), false, 22, 79);
      patient.hp = Math.ceil(patient.maxHp * .3);
    }
    const escorted = !separate && skill === 'hunt' && (cover === 'river' || cover === 'bank');
    if (escorted) {
      world.wave = 1;
      deployFormation(world, rival.team, laneProjection(rival, 'mid', rival.team).along);
      const guard = world.minions.find(isShellGuard);
      world.minions = [guard];
      const sign = flip ? -1 : 1;
      guard.x = rival.x - sign * 54;
      guard.y = rival.y + sign * 30;
      if (cover === 'bank') world.zones.push(wildFootprint('earth_boar', 'practice', guard));
    }
    world.practice.exchange = {
      rival, rear, comparison, lesson, difficulty, level: tier.level, cover: escorted ? cover : 'open',
      hits: 0, basic: 0, skill: 0, firstAt: null, lastAt: null, done: false,
    };
    return world;
  }
  if (scene === 'skip') {
    // One surviving thrower on the normal mid lane. Stop on release so
    // the first step, even on a slow phone, belongs to the player.
    const pilot = addUnit(heroIdx, false, WORLD_W / 2, WORLD_H / 2, -Math.PI / 4);
    const enemy = 1 - team;
    world.wave = 1;
    deployFormation(world, enemy, laneProjection(pilot, 'mid', enemy).along - 121);
    const thrower = world.minions.find(unit => unit.ranged);
    world.minions = [thrower];
    Object.assign(thrower, lanePoint('mid', enemy, thrower.along), { file: 0 });
    atFord(other('shield', 'pulse'), false, -72, 89);
    stepLane(world, 0, damageMech, damageStructure);
    world.practice.firstStone = world.barrageArrows[0];
    // Freeze the same release. Raising the bank now changes only the
    // landing, not the thrower's decision or either defender's position.
    if (bank) world.zones.push(wildFootprint('earth_boar', 'practice', pilot));
    return world;
  }
  const role = HERO_ROSTER[heroIdx].skill;
  // The dragon can push from this bank with or without laying water.
  if (role === 'frost') atFord(heroIdx, false, -6, 20);
  else atFord(heroIdx, false, -118, 42);
  // Keep four bodies and the same controls. Each lesson changes only
  // starting positions, injuries, or a volley already crossing the river.
  // One dry perch under the middle footprint. The other two are in
  // water, ready to compare a footfall with an intentional ignition.
  if (role === 'blaze') {
    world.zones.push(wildFootprint('earth_boar', 'practice', world.getLocalMech()));
  }
  if (role === 'greed') {
    const patient = atFord(other('shield', 'pulse'), false, -530, 205);
    patient.hp = Math.ceil(patient.maxHp * .32);
  } else if (role === 'frost') {
    atFord(other('shield', 'pulse'), true, 174, -50);
  } else if (role === 'drought' || role === 'coil') {
    // Inside the two-body crossing, just beyond the uncoiled hook.
    atFord(other('shield', 'pulse'), true, 139, -55);
  } else if (role === 'pulse' || role === 'barrage') {
    atFord(other('shield', 'pulse'), true, -28, 8);
  } else if (role === 'ghost') {
    atFord(other('shield', 'pulse'), true, 58, -24);
  } else {
    atFord(other('shield', 'pulse'), true, 4, -5);
  }
  // The fox can leave the archer with the echo and take the defender
  // herself. The other lessons keep the first river push clear.
  const archer = role === 'frenzy' || role === 'hunt' ? atFord(other('barrage', 'sniper'), true, 6, -188)
    // Out of both direct beats, but the water under the front unit
    // reaches the archer. Drag it onto the bank to break the link.
    : role === 'pulse' ? atFord(other('sniper', 'barrage'), true, 90, 216)
    : role === 'longevity' ? atFord(other('sniper', 'barrage'), true, 102, 150)
    : role === 'decoy' ? atFord(other('sniper', 'barrage'), true, -133, -148)
    : atFord(other('sniper', 'barrage'), true, 140, -153);
  if (role === 'hunt') archer.hp = Math.ceil(archer.maxHp * .44);
  if (role === 'sniper') archer.hp = Math.ceil(archer.maxHp * .54);
  const ally = atFord(other('blaze', 'frost'), false, role === 'greed' ? -305 : -140, 170);
  ally.hp = Math.ceil(ally.maxHp * .42);
  if (role === 'longevity') {
    ally.hp = 5;
    ally.combatDelay = 4;
  }
  if (role === 'frenzy' || role === 'hunt') fireBarrageSalvo(world, archer);
  return world;
}

// This is a teaching cue only. Slides, a released stick and a wall next
// to an opponent are not attempts to walk through that opponent.
export function stoppedByRival(world, pilot) {
  if (!(pilot.moveThrottle > .25) || pilot.lastSpeed > 6 || !holdsGround(pilot) ||
      pilot.pulsePushTime > 0 || pilot.dashTimer > 0) return false;
  return world.mechs.some(rival => {
    if (rival.team === pilot.team || !holdsGround(rival)) return false;
    const dx = rival.x - pilot.x, dy = rival.y - pilot.y;
    return dx * pilot.dirX + dy * pilot.dirY > BEAST_SPACING * .96 &&
      dx * dx + dy * dy <= (BEAST_SPACING + .1) ** 2 &&
      !world.isMechStealthedFrom(rival, pilot.team);
  });
}

// Position a sparring partner using a ground point, never a screen-space
// sprite centre. Keep the pilot and the other targets independently pickable.
export function placePracticeTarget(world, target, x, y) {
  const margin = HEAD_R + 6;
  const at = { x: clamp(x, margin, WORLD_W - margin), y: clamp(y, margin, WORLD_H - margin) };
  resolveObstacleCollision(at, world.obstacles);
  resolveStructureCollision(at, world.structures);
  for (const camp of world.neutrals || []) {
    if (!camp || !camp.alive) continue;
    const minD = HEAD_R + (camp.r || 26);
    const dx = at.x - camp.x, dy = at.y - camp.y;
    const d = Math.hypot(dx, dy);
    if (d < minD) {
      const towardY = (world.getLocalMech?.()?.y ?? WORLD_H) >= camp.y ? 1 : -1;
      const nx = d >= 8 ? dx / d : 0;
      const ny = d >= 8 ? dy / d : towardY;
      at.x = clamp(camp.x + nx * minD, margin, WORLD_W - margin);
      at.y = clamp(camp.y + ny * minD, margin, WORLD_H - margin);
    }
  }
  if (world.mechs.some(m => m !== target && !m.dead && Math.hypot(m.x - at.x, m.y - at.y) < BEAST_SPACING)) return;
  target.x = at.x;
  target.y = at.y;
  target.combatDelay = 2.5;
}

// Repositioning during the last part of an impact must never get credit
// for water travel. An aborted drag leaves the original motion untouched.
export function stopPracticePush(target) {
  target.pulsePushTime = 0;
  target.wallImpact = null;
  target.impulse = null;
  target.pushSourceId = target.waterThreshold = null;
  target.trail?.clear();
  target.trail?.pushHead(target.x, target.y);
}

export function castPracticeSkill(world, slot, angle = null, aimDistance = null) {
  const pilot = world.getLocalMech();
  if (pilot.dead) return false;
  const round = world.practice?.exchange;
  if (world.practice.liveCooldowns) {
    if (round?.rival.dead) return false;
    return slot === -1 ? world.triggerBasicAttack(pilot, angle) :
      world.requestSkill(pilot, slot, angle, aimDistance);
  }
  let fired;
  if (slot === -1) {
    pilot.attackCd = 0;
    fired = performBasicAttack(world, pilot, angle);
  } else {
    pilot.skillCooldowns[slot] = 0;
    fired = activateHeroSkill(world, pilot, slot, angle, aimDistance);
  }
  // The archer answers. Blocking, dodging and clearing arrows have visible consequences.
  const archer = world.mechs[2];
  if (fired && archer && !archer.dead && !world.practice.study) {
    const patient = world.mechs[3];
    const victim = pilot.ownSkill === 'longevity' && patient?.graceTimer > 0 ? patient : pilot;
    archer.input.attackAimAngle = Math.atan2(victim.y - archer.y, victim.x - archer.x);
    archer.input.attackQueued = true;
  }
  return fired;
}
