import { blocksRepair, seamAt, setOpenPasses } from '../core/mountain-passes.js';
import { wetSeam } from '../core/art-targets.js';

// The caster can die after the throw. Actual solid bodies and reserved
// landings at impact (including unseen ones) still take precedence.
function occupied(world, pass) {
  for (const hero of world.mechs) {
    if (hero.dead) continue;
    if (blocksRepair(pass, hero) || (hero.landing && blocksRepair(pass, hero.landing))) return true;
  }
  for (const group of [world.minions, world.neutrals, world.decoys]) {
    for (const unit of group || []) {
      if (unit.alive !== false && !unit.dead && blocksRepair(pass, unit)) return true;
    }
  }
  return false;
}

function changePass(world, pass, opening) {
  if (!pass || world.state !== 'playing' || !!(world.openPasses & pass.bit) === opening) return false;
  setOpenPasses(world, world.openPasses ^ pass.bit);
  const trip = world.practice?.roam;
  if (trip) trip.pass = { slot: pass.slot, opening, at: world.simTime };
  return true;
}

export function breakRidge(world, foot) {
  return changePass(world, seamAt(world, foot, false), true);
}

export function erodeRidge(world, wave) {
  const { contact } = wave;
  if (!contact || !wetSeam(world, contact, wave.seen)) return false;
  return changePass(world, contact.pass, true);
}

export function mendRidge(world, stone) {
  const pass = seamAt(world, stone, true);
  if (!pass || occupied(world, pass) || !changePass(world, pass, false)) return false;
  stone.caster.lastRiverStone = null;
  return true;
}
