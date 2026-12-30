import { lineBlockedByWalls } from '../core/math.js';
import { WORLD_W } from '../core/constants.js';
import { publishField } from '../core/field-events.js';
import { RIPE, leafCover } from '../core/reeds.js';
import { dailyActivity, feedingGrounds, feedingSite, resting } from '../core/wild-habits.js';
import { reactToValley } from './wild-reflexes.js';
import { nestKeeper } from '../core/wild-strike.js';
import { changeBank, moveAnimal } from './wild-hunt.js';

function begin(animal, habit) {
  if (animal.habit === habit) return;
  animal.habit = habit;
  animal.habitTime = 0;
}

// The same sweep as a chase checks rock, other animals, structures and
// heroes. A blocked route never counts as a visit to a food or work site.
function walk(world, animal, x, y, speed, dt) {
  const dx = x - animal.x, dy = y - animal.y;
  const d = Math.hypot(dx, dy);
  if (d <= .25) return true;
  const k = Math.min(1, speed * dt / d);
  moveAnimal(world, animal, dx * k, dy * k, true, d);
  return false;
}

function nearYoung(world, keeper) {
  return world.neutrals.some(n => n.alive && n.parentId === keeper.id && !n.returning &&
    !n.aggroTargetId && Math.hypot(n.x - keeper.x, n.y - keeper.y) < 72 &&
    !lineBlockedByWalls(n.x, n.y, keeper.x, keeper.y, world.obstacles));
}

// Nothing here acquires, drops or resets a combat target. Arriving late
// cannot spare a hunter a strike that was already being aimed.
export function hearSong(world, caster, radius, kind) {
  for (const camp of world.neutrals || []) {
    if (!camp.alive || camp.parentId || camp.isBoss || camp.returning || camp.settleTimer > 0 ||
        camp.aggroTargetId || camp.strike || camp.combatDelay > 0 || camp.pushTime > 0 ||
        !camp.habit || dailyActivity(camp.kind, world.weather, camp) !== 'seek' ||
        Math.hypot(camp.x - caster.x, camp.y - caster.y) > radius ||
        lineBlockedByWalls(caster.x, caster.y, camp.x, camp.y, world.obstacles)) continue;
    if (kind === 'frenzy_e') {
      if (camp.habit === 'home' || camp.habit === 'seek' || camp.habit === 'listen') begin(camp, 'calm');
    } else if (kind === 'greed_e' && camp.hasYoung && ['seek', 'eat', 'carry'].includes(camp.habit)) {
      // A call cannot conjure a meal. It lasts for this trip only.
      camp.songUntil = world.simTime + 5;
    }
  }
}

// 青丘's bird keeps foraging. Curious walkers investigate the voice of
// a moving fox shadow only when they can see a way towards it. Never
// divert a meal, a young animal or a sleeping family.
function followCall(world, camp, dt) {
  if (!world.decoys?.length || camp.kind === 'blue_buff' ||
      !['seek', 'home', 'listen'].includes(camp.habit)) return false;
  let nearest, best = 210;
  for (const echo of world.decoys) {
    const d = Math.hypot(echo.x - camp.x, echo.y - camp.y);
    if (!(echo.life > 0) || d >= best ||
        lineBlockedByWalls(camp.x, camp.y, echo.x, echo.y, world.obstacles)) continue;
    nearest = echo;
    best = d;
  }
  if (!nearest) return false;
  const dx = nearest.x - camp.homeX, dy = nearest.y - camp.homeY;
  const k = Math.min(1, 98 / Math.max(1, Math.hypot(dx, dy)));
  const x = camp.homeX + k * dx, y = camp.homeY + k * dy;
  begin(camp, 'listen');
  if (best > camp.r + 20) walk(world, camp, x, y, 77, dt);
  return true;
}

function followParent(world, child, dt) {
  const parent = nestKeeper(world, child);
  if (parent === child || !parent.alive || !parent.habit) return false;
  const bird = child.kind === 'fledgling';
  const flank = bird ? Math.sign(child.homeX - parent.homeX) : Math.sign(child.homeY - parent.homeY);
  const sign = parent.homeX < WORLD_W / 2 ? 1 : -1;
  const tucked = resting(parent);
  const across = flank * (tucked ? 48 : 56);
  // The apes travel in echelon. They stay in sight of one another
  // and neither juvenile hides directly behind the other.
  const behind = sign * (tucked ? -16 : -24) - (bird ? 0 : flank * 18);
  const x = parent.x + (bird ? across : behind);
  const y = parent.y + (bird ? behind : across);
  const reached = walk(world, child, x, y, tucked ? 90 : 63, dt);
  const close = Math.hypot(child.x - parent.x, child.y - parent.y) < 72;
  if (parent.habit === 'scatter') {
    begin(child, 'scatter');
    child.reactingUntil = parent.reactingUntil;
  } else if (reached && tucked) begin(child, parent.habit);
  else if (parent.habit === 'share' && close) begin(child, 'share');
  else if (parent.habit === 'eat' && close) begin(child, 'eat');
  else begin(child, tucked || parent.habit === 'home' ? 'home' : 'seek');
  return true;
}

// A flock keeps its chosen tree for this trip only. Ripening on the
// opposite bank cannot pull it back mid-step. Losing this tree can.
const foraging = new WeakMap();
function findFruit(world, camp) {
  for (const plot of feedingGrounds(camp) || []) {
    if (leafCover(world, plot.root) === RIPE &&
        !lineBlockedByWalls(camp.homeX, camp.homeY, plot.x, plot.y, world.obstacles, camp.r)) return plot;
  }
  return null;
}

function graze(world, camp, dt) {
  const bird = camp.kind === 'blue_buff';
  if (camp.habit === 'home') {
    // Remain at the nest a few seconds between trips. A survivor that
    // lost its young still feeds, without pretending to feed absent mouths.
    if (walk(world, camp, camp.homeX, camp.homeY, 65, dt) && camp.habitTime > 4) {
      if (camp.hasYoung) {
        const food = findFruit(world, camp);
        if (!food) { camp.habitTime = 3; return; }
        foraging.set(camp, food);
      }
      begin(camp, 'seek');
    }
    return;
  }
  let fruit;
  if (camp.hasYoung && camp.habit !== 'carry' && camp.habit !== 'share') {
    fruit = foraging.get(camp);
    if (!fruit || (camp.habit !== 'seek' && camp.habit !== 'eat') ||
        leafCover(world, fruit.root) !== RIPE) {
      fruit = findFruit(world, camp);
      foraging.set(camp, fruit);
      begin(camp, 'seek');
    }
    if (!fruit || (camp.habit === 'seek' && camp.habitTime > 7)) {
      begin(camp, 'home');
      return;
    }
  }
  if (camp.habit === 'eat') {
    if (camp.habitTime >= 1.8) {
      const root = fruit.root;
      world.foliage[root.id] = 24;
      publishField(world, 'browse', root, 1, camp);
      foraging.delete(camp);
      const young = world.neutrals.some(n => n.alive && n.parentId === camp.id);
      begin(camp, young ? 'carry' : 'home');
    }
    return;
  }
  if (camp.habit === 'carry') {
    if (camp.songUntil > world.simTime && nearYoung(world, camp)) {
      camp.songUntil = 0;
      begin(camp, 'share');
    } else if (walk(world, camp, camp.homeX, camp.homeY, bird ? 61 : 48, dt)) {
      begin(camp, nearYoung(world, camp) ? 'share' : 'home');
    }
    return;
  }
  if (camp.habit === 'share') {
    if (camp.habitTime >= 2.1) begin(camp, 'home');
    return;
  }
  if (camp.habit === 'work') {
    // One wet patch or mound per visit. It has the same lifetime, owner
    // and counterplay as the harmless ground left by a missed strike.
    if (camp.habitTime < .8 && camp.habitTime + dt >= .8) changeBank(world, camp, camp);
    if (camp.habitTime >= 1.5) begin(camp, 'home');
    return;
  }
  begin(camp, 'seek');
  const site = fruit || feedingSite(camp);
  if (walk(world, camp, site.x, site.y, bird ? 45 : 34, dt)) {
    begin(camp, camp.hasYoung ? 'eat' : 'work');
  }
}

export function stepRoutine(world, camp, dt) {
  // Before the match clock starts even a spawned family holds its positions.
  if (!(world.simTime > 0) || !world.weather || (world.practice && !world.practice.observation && !world.practice.roam) || camp.kind === 'heluo' ||
      camp.returning || camp.combatDelay > 0 || camp.settleTimer > 0) return false;
  if (camp.parentId) return followParent(world, camp, dt);
  if (reactToValley(world, camp, dt, begin, walk)) return true;
  const activity = dailyActivity(camp.kind, world.weather, camp);
  if (!activity) return false;
  // Complete a forced return with the normal leash logic first.
  if (!camp.habit && Math.hypot(camp.x - camp.homeX, camp.y - camp.homeY) > .25) return false;
  if (activity !== 'seek') camp.songUntil = 0;
  if (activity === 'seek') {
    if (camp.habit === 'calm' && camp.habitTime + 1e-8 < 3) {
      camp.habitTime += dt;
      return true;
    }
    if (!followCall(world, camp, dt)) graze(world, camp, dt);
  } else if (activity === 'prowl') {
    begin(camp, 'prowl');
    const a = (world.simTime || 0) * .46;
    const sign = camp.homeX < WORLD_W / 2 ? 1 : -1;
    walk(world, camp, camp.homeX + sign * 44 * Math.cos(a), camp.homeY + sign * 34 * Math.sin(a), 28, dt);
  } else {
    const home = walk(world, camp, camp.homeX, camp.homeY, 68, dt);
    begin(camp, home ? activity : 'home');
  }
  camp.habitTime += dt;
  return true;
}
