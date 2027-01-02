import { directorView, screenSubject } from '../core/director.js';
import { publishField } from '../core/field-events.js';
import { MOUNTAIN_PASSES, blocksRepair, seamAt, setOpenPasses } from '../core/mountain-passes.js';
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

// Check sight while the gap is open. The restored wall itself would
// otherwise hide its centre from the very player who mended it.
export function updatePasses(world, mask, live = true) {
  const changed = (world.openPasses || 0) ^ mask;
  if (!changed) return;
  const team = live && world.state === 'playing' ? screenSubject(world)?.team : null;
  const announce = (pass, open) => {
    if (team == null) return;
    if (!world.hasSight?.(team, pass)) {
      // Only the cinema can hear the distant breach. Never leave a
      // full-field minimap ping behind for a subsequent takeover.
      if (open && directorView(world)) world.pushSound?.('mountainBreak', { x: pass.x, y: pass.y });
      return;
    }
    if (open) world.pushSound?.('mountainBreak', { x: pass.x, y: pass.y });
    const color = open ? '#ffcd71' : '#9be3ed';
    world.addMinimapPing?.(pass.x, pass.y, color, 14, .85);
    const normal = Math.atan2(pass.dy, pass.dx) + Math.PI / 2;
    for (const side of [0, Math.PI]) {
      world.addSlashArc?.(pass.x, pass.y, normal + side, open ? 68 : 48, .88, color, false, .35);
    }
  };
  for (const p of MOUNTAIN_PASSES) if (changed & p.bit & ~mask) announce(p, false);
  setOpenPasses(world, mask);
  for (const p of MOUNTAIN_PASSES) if (changed & p.bit & mask) announce(p, true);
}

function changePass(world, pass, opening, caption) {
  if (!pass || world.state !== 'playing' || !!(world.openPasses & pass.bit) === opening) return false;
  updatePasses(world, world.openPasses ^ pass.bit);
  if (opening) publishField(world, 'fracture', pass);
  if (opening) world.cinema?.mark(pass, caption, 42, true, '破山开道');
  const trip = world.practice?.roam;
  if (trip) trip.pass = { slot: pass.slot, opening, at: world.simTime };
  return true;
}

export function breakRidge(world, foot) {
  return changePass(world, seamAt(world, foot, false), true, '夔鼓裂山 · 两岸开道');
}

export function erodeRidge(world, wave) {
  const { contact } = wave;
  if (!contact || !wetSeam(world, contact, wave.seen)) return false;
  return changePass(world, contact.pass, true, '洪涛裂石 · 山路初通');
}

export function strikeRidge(world, pass) {
  return changePass(world, pass, true, '水击石裂 · 山口洞开');
}

export function mendRidge(world, stone) {
  const pass = seamAt(world, stone, true);
  if (!pass || occupied(world, pass) || !changePass(world, pass, false)) return false;
  stone.caster.lastRiverStone = stone.caster.otherRiverStone = null;
  return true;
}
