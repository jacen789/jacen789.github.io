// Evidence left by an actual contact, in the short-lived stroke list.
// The renderer, clients and replay can paint it but never simulate it.
export const CUE_STYLES = Object.freeze([
  'slide', 'sink', 'trample', 'transfer', 'lostLock', 'spread', 'retaliation', 'reversal',
]);
export const CUE_LIMIT = 4;
export const CUE_LIFE = .82;
export const isFieldCue = arc => CUE_STYLES.includes(arc.style);

// Visibility at contact is irreversible. Recheck both ends on subsequent
// frames: a nearby effect or a later scout must not lift the first mask.
export function visibleCue(world, team, arc) {
  if (team !== 0 && team !== 1) return false;
  if (!(arc.witnesses & (1 << team))) return false;
  if (!world.hasSight) return true;
  return world.hasSight(team, { x: arc.x1, y: arc.y1 }) &&
    world.hasSight(team, { x: arc.x2, y: arc.y2 });
}

export function appendCue(arcs, style, x1, y1, x2, y2, witnesses, life = CUE_LIFE) {
  arcs.push({ style, x1, y1, x2, y2, witnesses, life, maxLife: CUE_LIFE });
}
